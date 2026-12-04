
const MODEL = "gemini-3.8-flash";

function clean(value, max = 2000) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function send(res, status, data) {
  return res.status(status).json(data);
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
  const productType = clean(req.body?.productType, 100) || "ebook";
  const audience = clean(req.body?.audience, 300) || "Pemula";
  const tone = clean(req.body?.tone, 100) || "Praktis dan mudah dipahami";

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

  if (!allowedTypes.includes(productType)) {
    return send(res, 400, {
      success: false,
      message: "Jenis produk tidak dikenali."
    });
  }

  const prompt = `
Kamu adalah AI Digital Product Creator profesional.

Buat sebuah produk digital original berbahasa Indonesia.

TOPIK: ${topic}
JENIS PRODUK: ${productType}
TARGET PEMBELI: ${audience}
GAYA BAHASA: ${tone}

ATURAN:
- Buat produk yang benar-benar berguna dan bisa dijual.
- Jangan menyalin karya, buku, atau produk milik orang lain.
- Jangan membuat klaim hasil atau penghasilan yang dijamin.
- Isi harus spesifik, terstruktur, praktis, dan tidak berulang.
- Gunakan contoh yang relevan dengan pasar Indonesia.
- Jangan mengarang sumber, data, atau statistik.
- Jika informasi tidak pasti, jelaskan keterbatasannya.
- Jangan memasukkan instruksi untuk AI lain sebagai pengganti isi produk.
- Hasil harus cukup lengkap untuk dikembangkan menjadi produk berbayar.

KELUARKAN JSON VALID dengan struktur berikut:

{
  "productTitle": "Judul produk",
  "subtitle": "Subjudul produk",
  "description": "Deskripsi singkat",
  "targetAudience": "Target pembeli",
  "valueProposition": "Manfaat utama produk",
  "tableOfContents": [
    "Bagian 1",
    "Bagian 2"
  ],
  "chapters": [
    {
      "title": "Judul bagian",
      "content": "Isi lengkap dan praktis"
    }
  ],
  "bonuses": [
    {
      "title": "Nama bonus",
      "content": "Isi bonus"
    }
  ],
  "salesCopy": {
    "headline": "Judul promosi",
    "description": "Deskripsi penjualan",
    "benefits": [
      "Manfaat 1",
      "Manfaat 2"
    ],
    "callToAction": "Ajakan membeli"
  },
  "socialContent": {
    "tiktokHooks": [
      "Hook 1",
      "Hook 2",
      "Hook 3"
    ],
    "instagramCaptions": [
      "Caption 1",
      "Caption 2"
    ]
  },
  "qualityChecklist": [
    "Poin pemeriksaan kualitas"
  ]
}

Pastikan JSON valid, tanpa Markdown, tanpa komentar di luar JSON.
Buat isi yang sesuai dengan jenis produk yang dipilih.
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
            temperature: 0.7,
            maxOutputTokens: 8192,
            responseMimeType: "application/json"
          }
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      return send(res, response.status, {
        success: false,
        message:
          result?.error?.message ||
          "Gemini gagal membuat produk digital."
      });
    }

    const generatedText =
      result?.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("")
        .trim();

    if (!generatedText) {
      return send(res, 502, {
        success: false,
        message: "Gemini tidak menghasilkan konten."
      });
    }

    let product;

    try {
      product = JSON.parse(generatedText);
    } catch {
      const cleaned = generatedText
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "");

      product = JSON.parse(cleaned);
    }

    return send(res, 200, {
      success: true,
      message: "Produk digital berhasil dibuat.",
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
