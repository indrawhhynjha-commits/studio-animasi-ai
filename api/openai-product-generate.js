
const OPENAI_API_URL = "https://api.openai.com/v1/responses";
const MODEL = process.env.OPENAI_MODEL || "gpt-4.1-mini";

function send(res, status, data) {
  return res.status(status).json(data);
}

function clean(value, max = 3000) {
  return typeof value === "string"
    ? value.trim().slice(0, max)
    : "";
}

function extractText(data) {
  if (typeof data.output_text === "string" && data.output_text.trim()) {
    return data.output_text.trim();
  }

  const parts = [];

  for (const item of data.output || []) {
    for (const content of item.content || []) {
      if (
        content.type === "output_text" &&
        typeof content.text === "string"
      ) {
        parts.push(content.text);
      }
    }
  }

  return parts.join("\n").trim();
}

function parseJSON(text) {
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");

    if (start === -1 || end <= start) {
      throw new Error("Respons AI tidak mengandung JSON lengkap.");
    }

    return JSON.parse(cleaned.slice(start, end + 1));
  }
}

function productInstructions(type) {
  const instructions = {
    ebook: `
BUAT EBOOK KOMERSIAL YANG LENGKAP.
- Minimal 7 bab dan maksimal 10 bab.
- Setiap bab memiliki isi substantif sekitar 450–700 kata.
- Setiap bab memiliki judul, penjelasan, langkah praktis, dan contoh.
- Sertakan studi kasus realistis yang diberi label sebagai ilustrasi.
- Sertakan latihan atau tugas yang dapat dikerjakan pembaca.
- Sertakan kesimpulan dan rencana tindakan 7 hari serta 30 hari.
- Buat worksheet, checklist, dan lembar kerja yang benar-benar bisa digunakan.
- Hindari bab pendek, pengulangan, dan nasihat umum tanpa penerapan.
- Pastikan pembaca memperoleh hasil nyata dari materi.
`,

    prompt_pack: `
BUAT PRODUK PROMPT PACK SIAP PAKAI.
- Minimal 25 prompt berkualitas tinggi.
- Setiap prompt harus memiliki nama, tujuan, konteks penggunaan,
  instruksi lengkap, variabel yang dapat diganti, dan contoh input.
- Sertakan contoh output yang diharapkan.
- Berikan petunjuk penggunaan dan modifikasi prompt.
- Kelompokkan prompt berdasarkan kebutuhan.
- Jangan membuat prompt yang hanya berbeda beberapa kata.
- Semua prompt harus bisa langsung disalin dan digunakan.
`,

    template: `
BUAT BUNDLE TEMPLATE PROFESIONAL.
- Minimal 10 template yang benar-benar berbeda.
- Setiap template memiliki tujuan, petunjuk penggunaan,
  bagian yang harus diisi, contoh pengisian, dan hasil yang diharapkan.
- Gunakan placeholder yang jelas.
- Sertakan contoh penggunaan realistis.
- Tambahkan checklist untuk memastikan hasil benar.
- Jangan hanya memberikan daftar ide template.
- Setiap template harus siap disalin dan digunakan.
`,

    video_assets: `
BUAT PAKET KONTEN VIDEO SIAP PRODUKSI.
- Minimal 10 konsep video yang berbeda.
- Setiap konsep berisi judul, target penonton, durasi,
  hook, naskah lengkap, storyboard per adegan,
  deskripsi visual, arahan kamera, teks layar,
  voice-over, dan prompt AI visual.
- Sertakan musik atau suasana audio yang disarankan,
  caption, dan call to action.
- Naskah harus sesuai durasi yang ditentukan.
- Jangan hanya memberikan ide video tanpa materi produksi.
`,

    printable: `
BUAT BUNDLE PRINTABLE PROFESIONAL.
- Minimal 15 lembar kerja berbeda.
- Setiap lembar memiliki judul, tujuan, instruksi,
  kolom isian, tabel atau area menulis yang relevan.
- Sertakan contoh pengisian pada bagian yang sesuai.
- Buat tracker, checklist, planner, dan worksheet
  sesuai topik produk.
- Setiap halaman harus memiliki kegunaan yang jelas.
- Jangan hanya menjelaskan desain halaman.
- Tampilkan struktur halaman yang dapat langsung ditata
  menjadi printable siap cetak.
`
  };

  return instructions[type] || instructions.ebook;
}

function validateProduct(product, type) {
  const errors = [];

  if (!product || typeof product !== "object" || Array.isArray(product)) {
    return ["Format produk tidak valid."];
  }

  const requiredStrings = [
    "productTitle",
    "subtitle",
    "description",
    "targetAudience",
    "valueProposition",
    "salesCopy"
  ];

  for (const field of requiredStrings) {
    if (
      typeof product[field] !== "string" ||
      product[field].trim().length < 20
    ) {
      errors.push(`Bagian ${field} kosong atau terlalu pendek.`);
    }
  }

  if (
    !Array.isArray(product.tableOfContents) ||
    product.tableOfContents.length < 5
  ) {
    errors.push("Daftar isi minimal harus memiliki 5 bagian.");
  }

  if (!Array.isArray(product.chapters)) {
    errors.push("Konten utama harus berupa array.");
  } else {
    const minimum = type === "ebook" ? 7 : 5;

    if (product.chapters.length < minimum) {
      errors.push(`Konten utama minimal ${minimum} bagian.`);
    }

    product.chapters.forEach((chapter, index) => {
      if (!chapter || typeof chapter !== "object") {
        errors.push(`Bagian ${index + 1} tidak valid.`);
        return;
      }

      const title = chapter.title || chapter.heading || "";
      const content =
        chapter.content ||
        chapter.body ||
        chapter.description ||
        "";

      if (String(title).trim().length < 3) {
        errors.push(`Judul bagian ${index + 1} tidak valid.`);
      }

      if (String(content).trim().length < 150) {
        errors.push(`Isi bagian ${index + 1} terlalu pendek.`);
      }
    });
  }

  if (
    !Array.isArray(product.bonuses) ||
    product.bonuses.length < 1
  ) {
    errors.push("Produk harus memiliki minimal satu bonus.");
  }

  if (
    !Array.isArray(product.socialContent) ||
    product.socialContent.length < 2
  ) {
    errors.push("Minimal harus tersedia dua konten promosi.");
  }

  if (
    !Array.isArray(product.qualityChecklist) ||
    product.qualityChecklist.length < 3
  ) {
    errors.push("Checklist kualitas produk belum lengkap.");
  }

  return errors;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return send(res, 405, {
      success: false,
      message: "Gunakan metode POST."
    });
  }

  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    return send(res, 500, {
      success: false,
      message: "OPENAI_API_KEY belum dikonfigurasi di Vercel."
    });
  }

  const topic = clean(req.body?.topic, 500);
  const type = clean(req.body?.type || "ebook", 50);
  const audience = clean(req.body?.audience, 500);
  const tone = clean(req.body?.tone || "Profesional", 100);

  if (!topic) {
    return send(res, 400, {
      success: false,
      message: "Topik produk wajib diisi."
    });
  }

  const allowedTypes = [
    "ebook",
    "prompt_pack",
    "template",
    "video_assets",
    "printable"
  ];

  if (!allowedTypes.includes(type)) {
    return send(res, 400, {
      success: false,
      message: "Jenis produk tidak dikenali."
    });
  }

  const prompt = `
Anda adalah tim profesional yang terdiri dari:
penulis, editor, instructional designer, product strategist,
dan pengembang produk digital komersial.

TUGAS:
Buat produk digital lengkap berdasarkan informasi berikut.

Topik: ${topic}
Jenis produk: ${type}
Target pembeli: ${audience || "Tentukan target yang paling relevan"}
Gaya bahasa: ${tone}

STANDAR MUTU:
1. Buat produk yang memberikan manfaat nyata dan spesifik.
2. Isi harus mendalam, praktis, dan dapat langsung diterapkan.
3. Hindari pengulangan, kalimat pengisi, dan konten generik.
4. Gunakan contoh realistis dan langkah kerja yang jelas.
5. Jangan mengarang penelitian, statistik, kutipan, atau sumber.
6. Jika menggunakan studi kasus ilustratif, nyatakan bahwa itu ilustrasi.
7. Gunakan bahasa Indonesia yang profesional dan mudah dipahami.
8. Pastikan seluruh materi relevan dengan target pembeli.
9. Jangan mengklaim produk telah diuji atau terbukti jika tidak ada bukti.
10. Jangan mengganti isi produk dengan ringkasan atau sekadar kerangka.

KETENTUAN KHUSUS JENIS PRODUK:
${productInstructions(type)}

FORMAT OUTPUT:
Kembalikan SATU objek JSON valid, tanpa markdown,
tanpa code fence, dan tanpa teks di luar JSON.

Gunakan struktur berikut:

{
  "productTitle": "Judul produk",
  "subtitle": "Subjudul produk",
  "description": "Deskripsi lengkap produk",
  "targetAudience": "Target pembeli",
  "valueProposition": "Manfaat utama produk",
  "tableOfContents": [
    "Bagian 1",
    "Bagian 2"
  ],
  "chapters": [
    {
      "title": "Judul bagian",
      "content": "Isi lengkap dan mendalam",
      "examples": ["Contoh penerapan"],
      "actionSteps": ["Langkah praktis"],
      "worksheet": {
        "title": "Judul lembar kerja",
        "instructions": "Petunjuk",
        "fields": ["Kolom isian"]
      }
    }
  ],
  "bonuses": [
    {
      "title": "Nama bonus",
      "description": "Penjelasan bonus",
      "content": "Materi bonus yang benar-benar dapat digunakan"
    }
  ],
  "salesCopy": "Naskah penjualan lengkap",
  "socialContent": [
    {
      "platform": "Instagram",
      "caption": "Caption lengkap",
      "hook": "Kalimat pembuka",
      "callToAction": "Ajakan"
    }
  ],
  "qualityChecklist": [
    "Pemeriksaan kualitas"
  ]
}

PENTING:
- Isi setiap bagian dengan materi nyata, bukan placeholder.
- Pastikan jumlah dan kedalaman konten sesuai instruksi jenis produk.
- Jangan memotong isi hanya agar respons lebih singkat.
- Semua properti harus sesuai struktur JSON.
`;

  try {
    const response = await fetch(OPENAI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: MODEL,
        input: [
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text: prompt
              }
            ]
          }
        ],
        max_output_tokens: 16000,
        text: {
          format: {
            type: "json_object"
          }
        }
      })
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("OpenAI API error:", data);

      return send(res, response.status, {
        success: false,
        message:
          data.error?.message ||
          "OpenAI gagal menghasilkan produk.",
        code: data.error?.code || null
      });
    }

    const outputText = extractText(data);

    if (!outputText) {
      return send(res, 502, {
        success: false,
        message: "OpenAI tidak mengembalikan konten produk."
      });
    }

    if (data.status === "incomplete") {
      return send(res, 502, {
        success: false,
        message:
          "Konten terpotong karena batas output. Coba ulangi atau gunakan topik yang lebih spesifik."
      });
    }

    let product;

    try {
      product = parseJSON(outputText);
    } catch (error) {
      console.error("OpenAI JSON parse error:", error);

      return send(res, 502, {
        success: false,
        message: "Hasil OpenAI bukan JSON yang valid."
      });
    }

    const validationErrors = validateProduct(product, type);

    if (validationErrors.length > 0) {
      console.error("Product validation failed:", validationErrors);

      return send(res, 422, {
        success: false,
        message: "Produk belum memenuhi standar kualitas.",
        errors: validationErrors
      });
    }

    return send(res, 200, {
      success: true,
      provider: "openai",
      model: MODEL,
      product
    });
  } catch (error) {
    console.error("OpenAI product generation error:", error);

    return send(res, 500, {
      success: false,
      message: "Terjadi kesalahan saat menghubungi OpenAI.",
      detail: error.message
    });
  }
}
