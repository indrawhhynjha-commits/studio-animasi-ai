
const MODEL = process.env.OPENAI_MODEL || "gpt-6-luna";

function clean(value, max = 2000) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function send(res, status, data) {
  return res.status(status).json(data);
}

function extractOutput(result) {
  if (typeof result.output_text === "string" && result.output_text.trim()) {
    return result.output_text.trim();
  }

  const parts = [];

  for (const item of result.output || []) {
    if (item.type !== "message") continue;

    for (const content of item.content || []) {
      if (content.type === "output_text" && content.text) {
        parts.push(content.text);
      }
    }
  }

  return parts.join("\n").trim();
}

function parseProduct(raw) {
  let text = raw.trim();

  text = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(text);
  } catch (_) {
    const first = text.indexOf("{");
    const last = text.lastIndexOf("}");

    if (first !== -1 && last > first) {
      return JSON.parse(text.slice(first, last + 1));
    }

    throw new Error("Respons tidak mengandung objek JSON lengkap.");
  }
}

module.exports = async function handler(req, res) {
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
      message: "OPENAI_API_KEY belum tersedia di Vercel."
    });
  }

  const topic = clean(req.body?.topic, 500);
  const productType = clean(req.body?.productType, 100)
    .toLowerCase()
    .replace(/[\s-]+/g, "_") || "ebook";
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

Buat produk digital original berbahasa Indonesia.

TOPIK: ${topic}
JENIS PRODUK: ${productType}
TARGET PEMBELI: ${audience}
GAYA BAHASA: ${tone}

ATURAN:
- Buat produk yang berguna dan layak dijual.
- Jangan menyalin karya orang lain.
- Jangan menjamin hasil atau penghasilan.
- Isi harus spesifik, lengkap, praktis, dan tidak berulang.
- Gunakan contoh relevan dengan pasar Indonesia.
- Jangan mengarang sumber, data, atau statistik.
- Sesuaikan isi dengan jenis produk yang dipilih.
- Isi setiap bagian dengan konten substantif.

Keluarkan hanya satu objek JSON dengan struktur berikut:

{
  "productTitle": "Judul produk",
  "subtitle": "Subjudul produk",
  "description": "Deskripsi singkat",
  "targetAudience": "Target pembeli",
  "valueProposition": "Manfaat utama produk",
  "tableOfContents": ["Bagian 1", "Bagian 2"],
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
    "benefits": ["Manfaat 1", "Manfaat 2"],
    "callToAction": "Ajakan membeli"
  },
  "socialContent": {
    "tiktokHooks": ["Hook 1", "Hook 2", "Hook 3"],
    "instagramCaptions": ["Caption 1", "Caption 2"]
  },
  "qualityChecklist": ["Poin pemeriksaan kualitas"]
}

Jangan gunakan Markdown, code fence, atau teks di luar JSON.
`;

  try {
    const response = await fetch(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: MODEL,
          input: prompt,
          text: {
            format: {
              type: "json_object"
            }
          },
          max_output_tokens: 12000
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      return send(res, response.status, {
        success: false,
        message: result?.error?.message ||
          "OpenAI gagal membuat produk digital."
      });
    }

    if (result.status === "incomplete") {
      return send(res, 502, {
        success: false,
        message: "Respons OpenAI terpotong. Coba gunakan topik yang lebih singkat."
      });
    }

    const generatedText = extractOutput(result);

    if (!generatedText) {
      return send(res, 502, {
        success: false,
        message: "OpenAI tidak menghasilkan teks.",
        detail: result.incomplete_details?.reason || result.status || "Output kosong"
      });
    }

    let product;

    try {
      product = parseProduct(generatedText);
    } catch (error) {
      return send(res, 502, {
        success: false,
        message: "OpenAI memberikan format yang belum bisa dibaca sebagai JSON.",
        detail: error.message,
        preview: generatedText.slice(0, 500)
      });
    }

    if (!product.productTitle) {
      return send(res, 502, {
        success: false,
        message: "Hasil AI tidak memiliki judul produk."
      });
    }

    return send(res, 200, {
      success: true,
      message: "Produk digital berhasil dibuat dengan OpenAI.",
      provider: "OpenAI",
      model: MODEL,
      product
    });

  } catch (error) {
    return send(res, 500, {
      success: false,
      message: "Terjadi kesalahan saat menghubungi OpenAI.",
      detail: error.message
    });
  }
};
