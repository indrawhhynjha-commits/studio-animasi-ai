
const MODEL = "gemini-3.8-flash";

function clean(value, max = 2000) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function send(res, status, data) {
  return res.status(status).json(data);
}

function parseJSON(raw) {
  const text = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) {
      throw new Error("Respons AI bukan JSON lengkap.");
    }
    return JSON.parse(text.slice(start, end + 1));
  }
}

function productInstructions(type) {
  const instructions = {
    ebook: `
JENIS: EBOOK KOMERSIAL PROFESIONAL.

Buat ebook seperti buku panduan berbayar yang benar-benar ditulis
untuk pembaca, bukan ringkasan artikel.

Persyaratan:
- 7 sampai 10 bab yang tersusun logis.
- Setiap bab memiliki minimal 4 subbagian yang substantif.
- Setiap bab idealnya 450-700 kata.
- Berikan penjelasan mendalam, langkah penerapan, contoh nyata,
  studi kasus ilustratif, kesalahan umum, dan solusi.
- Sertakan contoh angka atau simulasi bila relevan.
- Tambahkan latihan atau tugas pada bab yang sesuai.
- Hindari pengulangan dan paragraf pengisi.
- Buat kesimpulan dan rencana tindakan 7 atau 30 hari.
- Lampiran harus berisi worksheet, checklist, tracker,
  dan template yang bisa langsung digunakan.
- Buat bonus yang benar-benar menambah nilai.
`,
    prompt_pack: `
JENIS: PRODUK PROMPT PACK KOMERSIAL.

Buat koleksi minimal 25 prompt original dan siap digunakan.

Setiap prompt wajib mempunyai:
- Nama prompt.
- Tujuan penggunaan.
- Situasi penggunaan.
- Prompt lengkap yang siap disalin.
- Variabel atau bagian yang dapat diganti.
- Contoh input.
- Contoh output yang diharapkan.
- Tips mendapatkan hasil lebih baik.

Kelompokkan prompt berdasarkan kategori dan tingkat kesulitan.
Sertakan panduan penggunaan dari awal sampai akhir.
Jangan hanya membuat daftar instruksi pendek.
`,
    template: `
JENIS: TEMPLATE DIGITAL KOMERSIAL.

Buat paket template yang dapat langsung digunakan pembeli.

Persyaratan:
- Minimal 10 template atau komponen kerja yang relevan.
- Setiap template mempunyai tujuan dan petunjuk penggunaan.
- Berikan struktur kolom, tabel, formulir, atau format isian.
- Berikan contoh pengisian yang realistis.
- Jelaskan cara menyesuaikan template.
- Sertakan checklist pemeriksaan hasil.
- Format harus mudah dipindahkan ke dokumen atau spreadsheet.
Jangan hanya menjelaskan ide template. Buat isi template sebenarnya.
`,
    video_assets: `
JENIS: PAKET ASET PRODUKSI VIDEO.

Buat paket produksi video yang bisa langsung dipakai kreator.

Persyaratan:
- Minimal 10 konsep video.
- Setiap konsep memiliki judul dan tujuan.
- Naskah narasi lengkap.
- Storyboard per adegan.
- Deskripsi visual setiap adegan.
- Arahan kamera dan gerakan.
- Teks layar.
- Dialog atau voice-over.
- Prompt visual AI yang siap disalin.
- Estimasi durasi setiap adegan.
- Arahan musik dan efek suara.
- Caption dan CTA.
Jangan hanya memberikan ide video tanpa materi produksi.
`,
    printable: `
JENIS: PRINTABLE DIGITAL KOMERSIAL.

Buat paket lembar cetak yang benar-benar bisa dipakai.

Persyaratan:
- Minimal 15 halaman atau lembar berbeda.
- Setiap lembar mempunyai judul dan tujuan.
- Sediakan ruang isian yang cukup.
- Buat tabel, checklist, tracker, worksheet,
  kalender, dan lembar evaluasi sesuai topik.
- Berikan petunjuk singkat pada setiap lembar.
- Sertakan contoh pengisian untuk beberapa lembar.
- Tata isi agar cocok dicetak pada kertas A4.
Jangan hanya mendeskripsikan lembar kerja. Buat kontennya.
`
  };

  return instructions[type];
}

function validateProduct(product, type) {
  if (!product || typeof product !== "object" || Array.isArray(product)) {
    throw new Error("Format produk tidak valid.");
  }

  if (!clean(product.productTitle, 200)) {
    throw new Error("Judul produk tidak tersedia.");
  }

  if (!Array.isArray(product.chapters) || product.chapters.length < 4) {
    throw new Error("Isi produk belum memiliki bagian yang cukup.");
  }

  const validChapters = product.chapters.filter(item =>
    item &&
    typeof item.title === "string" &&
    typeof item.content === "string" &&
    item.title.trim().length >= 3 &&
    item.content.trim().length >= 150
  );

  if (validChapters.length < 4) {
    throw new Error("Beberapa bagian produk masih terlalu pendek.");
  }

  if (!Array.isArray(product.bonuses) || product.bonuses.length < 1) {
    throw new Error("Produk belum memiliki materi bonus.");
  }

  if (!product.salesCopy || !product.salesCopy.headline ||
      !product.salesCopy.description) {
    throw new Error("Materi penjualan belum lengkap.");
  }

  if (type === "ebook" && product.chapters.length < 7) {
    throw new Error("Ebook harus memiliki minimal 7 bab.");
  }

  if (type === "prompt_pack" && product.chapters.length < 5) {
    throw new Error("Prompt pack membutuhkan lebih banyak kategori.");
  }

  if (type === "template" && product.chapters.length < 5) {
    throw new Error("Paket template belum cukup lengkap.");
  }

  if (type === "video_assets" && product.chapters.length < 5) {
    throw new Error("Paket aset video belum cukup lengkap.");
  }

  if (type === "printable" && product.chapters.length < 5) {
    throw new Error("Paket printable belum cukup lengkap.");
  }

  product.chapters = validChapters;

  return product;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return send(res, 405, {
      success: false,
      message: "Gunakan metode POST."
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return send(res, 500, {
      success: false,
      message: "GEMINI_API_KEY belum tersedia di Vercel."
    });
  }

  const topic = clean(req.body?.topic, 500);
  const productType = clean(req.body?.productType, 100)
    .toLowerCase()
    .replace(/[\s-]+/g, "_") || "ebook";

  const audience = clean(req.body?.audience, 300) || "Pemula";
  const tone = clean(req.body?.tone, 100) || "Profesional dan praktis";

  const allowedTypes = [
    "ebook",
    "prompt_pack",
    "template",
    "video_assets",
    "printable"
  ];

  if (!topic) {
    return send(res, 400, {
      success: false,
      message: "Topik produk wajib diisi."
    });
  }

  if (!allowedTypes.includes(productType)) {
    return send(res, 400, {
      success: false,
      message: "Jenis produk tidak dikenali."
    });
  }

  const prompt = `
Kamu adalah direktur editorial, penulis profesional,
desainer produk digital, dan product developer komersial.

TUGAS:
Ciptakan satu produk digital original dengan kualitas editorial
tinggi dan nilai praktis yang pantas ditawarkan sebagai produk berbayar.

INFORMASI PRODUK:
Topik: ${topic}
Jenis: ${productType}
Target pembeli: ${audience}
Gaya bahasa: ${tone}
Bahasa: Indonesia.

STANDAR MUTU WAJIB:
1. Produk harus menyelesaikan masalah yang jelas.
2. Isi harus spesifik terhadap topik, bukan tulisan generik.
3. Setiap bagian harus memberikan informasi atau alat yang berguna.
4. Berikan contoh penerapan yang masuk akal.
5. Hindari pengulangan dan kalimat pengisi.
6. Jangan membuat statistik, kutipan, atau sumber palsu.
7. Jangan menjanjikan hasil atau penghasilan tertentu.
8. Gunakan bahasa yang alami, profesional, dan mudah dipahami.
9. Buat materi yang dapat langsung digunakan pembeli.
10. Jangan mengganti isi produk dengan penjelasan tentang
    bagaimana AI seharusnya membuat produk.

${productInstructions(productType)}

STRUKTUR OUTPUT WAJIB:

{
  "productTitle": "Judul produk",
  "subtitle": "Subjudul yang menjelaskan manfaat",
  "description": "Deskripsi produk yang jelas",
  "targetAudience": "Target pembeli secara spesifik",
  "valueProposition": "Nilai utama produk",
  "tableOfContents": [
    "Daftar bagian produk"
  ],
  "chapters": [
    {
      "title": "Judul bagian",
      "content": "Isi produk yang lengkap, terstruktur, dan siap dibaca"
    }
  ],
  "bonuses": [
    {
      "title": "Nama bonus",
      "content": "Materi bonus yang benar-benar dapat digunakan"
    }
  ],
  "salesCopy": {
    "headline": "Headline penjualan",
    "description": "Deskripsi penjualan",
    "benefits": [
      "Manfaat konkret"
    ],
    "callToAction": "Ajakan membeli"
  },
  "socialContent": {
    "tiktokHooks": [
      "Hook video"
    ],
    "instagramCaptions": [
      "Caption promosi"
    ]
  },
  "qualityChecklist": [
    "Poin pemeriksaan kualitas"
  ]
}

PENTING:
- Isi chapters adalah ISI PRODUK SEBENARNYA.
- Jangan menulis placeholder.
- Jangan menulis instruksi kepada pembuat produk.
- Jangan mengurangi isi hanya demi jawaban singkat.
- Pastikan setiap bagian memiliki judul dan isi yang bermakna.
- Gunakan contoh dan tabel tekstual jika relevan.
- Pastikan bonus berisi materi tambahan yang nyata.
- Semua materi pemasaran harus sesuai isi produk.
- Keluarkan satu objek JSON valid saja.
- Jangan gunakan Markdown atau code fence di luar JSON.
`;

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [{ text: prompt }]
            }
          ],
          generationConfig: {
            temperature: 0.75,
            maxOutputTokens: 16000,
            responseMimeType: "application/json"
          }
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      return send(res, response.status, {
        success: false,
        message: result?.error?.message ||
          "Gemini gagal membuat produk digital."
      });
    }

    const candidate = result?.candidates?.[0];

    if (candidate?.finishReason === "MAX_TOKENS") {
      return send(res, 502, {
        success: false,
        message: "Konten produk terpotong karena batas output AI. Coba ulangi atau gunakan topik yang lebih terfokus."
      });
    }

    const generatedText = candidate?.content?.parts
      ?.map(part => part.text || "")
      .join("")
      .trim();

    if (!generatedText) {
      return send(res, 502, {
        success: false,
        message: "Gemini tidak menghasilkan konten produk."
      });
    }

    let product;

    try {
      product = parseJSON(generatedText);
      product = validateProduct(product, productType);
    } catch (error) {
      return send(res, 502, {
        success: false,
        message: "Produk belum lolos pemeriksaan kualitas.",
        detail: error.message
      });
    }

    return send(res, 200, {
      success: true,
      message: "Produk berhasil dibuat dan lolos pemeriksaan struktur dasar.",
      provider: "Gemini",
      model: MODEL,
      product
    });

  } catch (error) {
    return send(res, 500, {
      success: false,
      message: "Terjadi kesalahan saat membuat produk.",
      detail: error.message
    });
  }
};
