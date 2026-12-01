
const GEMINI_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite"
];

function sanitizeText(value, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value.replace(/\s+/g, " ").trim();
}

function normalizeScenes(rawScenes) {
  if (!Array.isArray(rawScenes)) return [];

  return rawScenes.slice(0, 12).map((scene) => {
    const objects = Array.isArray(scene?.objects)
      ? scene.objects
          .map((item) => {
            if (typeof item === "string") return sanitizeText(item);
            return sanitizeText(item?.name || "");
          })
          .filter(Boolean)
          .slice(0, 6)
      : [];

    return {
      text: sanitizeText(scene?.text || scene?.narration || ""),
      emoji: sanitizeText(scene?.emoji || "✨") || "✨",
      actor: sanitizeText(scene?.actor || "Tidak ada aktor"),
      action: sanitizeText(scene?.action || "Bergerak secara alami"),
      expression: sanitizeText(scene?.expression || "Ekspresi natural"),
      objects,
      visual: sanitizeText(scene?.visual || ""),
      camera: sanitizeText(scene?.camera || "Slow zoom"),
      mood: sanitizeText(scene?.mood || "Edukasi"),
      duration: Number.isFinite(Number(scene?.duration))
        ? Math.max(1, Number(scene.duration))
        : 0
    };
  }).filter((scene) => scene.text.length > 0);
}

function parseJsonSafely(rawText) {
  if (typeof rawText !== "string") return null;

  const trimmed = rawText.trim();
  const strippedFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(strippedFence);
  } catch {
    const start = strippedFence.indexOf("{");
    const end = strippedFence.lastIndexOf("}");

    if (start !== -1 && end > start) {
      try {
        return JSON.parse(strippedFence.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGeminiModel(model, apiKey, prompt) {
  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  let lastError = null;
  let lastStatus = 502;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.85
          }
        })
      });

      const data = await response.json().catch(() => null);

      if (response.ok) {
        const output = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        return { ok: true, output, status: 200 };
      }

      lastStatus = response.status;
      const message =
        data?.error?.message || "Gemini gagal membuat storyboard.";

      lastError = new Error(message);

      const retryable =
        response.status === 429 ||
        response.status === 503 ||
        /high demand|overloaded|unavailable|quota/i.test(message);

      if (retryable && attempt < 2) {
        await sleep(1200 * attempt);
        continue;
      }

      return {
        ok: false,
        error: message,
        status: response.status
      };
    } catch (error) {
      lastError = error;

      if (error?.name === "AbortError") {
        lastStatus = 504;
        lastError = new Error("Gemini melewati batas waktu. Coba lagi.");
      }

      if (attempt < 2) {
        await sleep(1000 * attempt);
        continue;
      }

      return {
        ok: false,
        error: lastError.message,
        status: lastStatus
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return {
    ok: false,
    error: lastError?.message || "Gemini gagal membuat storyboard.",
    status: lastStatus
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Gunakan metode POST."
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "GEMINI_API_KEY belum terpasang di Vercel."
    });
  }

  try {
    const body = typeof req.body === "string"
      ? JSON.parse(req.body || "{}")
      : (req.body || {});

    const topic = sanitizeText(body.topic);
    const style = sanitizeText(body.style, "Fakta seru") || "Fakta seru";
    const variationSeed = sanitizeText(body.variationSeed) ||
      `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const parsedDuration = Number(body.duration);
    const duration = Number.isFinite(parsedDuration)
      ? Math.min(120, Math.max(10, Math.round(parsedDuration)))
      : 30;

    if (!topic) {
      return res.status(400).json({
        error: "Topik video wajib diisi."
      });
    }

    if (topic.length > 300) {
      return res.status(400).json({
        error: "Topik video terlalu panjang (maksimal 300 karakter)."
      });
    }

    const recommendedScenes =
      duration <= 15 ? "4 sampai 5" :
      duration <= 35 ? "7 sampai 9" :
      "9 sampai 12";

    const prompt = `
Kamu adalah sutradara animasi edukasi profesional, penulis naskah,
dan storyboard artist.

Buat storyboard animasi edukasi berbahasa Indonesia.

TOPIK: ${topic}
GAYA VISUAL: ${style}
DURASI: ${duration} detik
KODE VARIASI: ${variationSeed}

TUJUAN:
Buat video yang terasa seperti film animasi edukasi profesional.
Bukan slideshow, bukan kumpulan emoji, dan bukan gambar diam.

JUMLAH ADEGAN:
Buat ${recommendedScenes} adegan yang memiliki alur pembuka,
penjelasan, contoh visual, dan penutup.

ATURAN NARASI:
1. Gunakan bahasa Indonesia yang alami dan menarik.
2. Setiap adegan memiliki narasi pendek yang bisa dibacakan.
3. Narasi seluruh adegan harus sesuai durasi video.
4. Jangan mengulang fakta atau kalimat yang sama.

ATURAN AKTOR:
1. Pilih aktor yang cocok dengan topik.
2. Aktor dapat berupa manusia animasi, ilmuwan, guru,
   anak-anak, astronaut, hewan, atau karakter lain yang relevan.
3. Aktor harus memiliki tindakan yang jelas.
4. Berikan ekspresi wajah dan gerakan tubuh yang alami.
5. Jika aktor berbicara, arahkan mulutnya untuk bergerak
   mengikuti dialog atau narasi.
6. Pertahankan identitas dan penampilan aktor secara konsisten
   di seluruh adegan.

ATURAN OBJEK:
1. Tampilkan benda yang benar-benar berkaitan dengan topik.
2. Gunakan objek spesifik, bukan objek generik.
3. Contoh topik Bulan: Bulan, Bumi, Matahari, kawah,
   permukaan Bulan, dan astronaut.
4. Contoh topik cuaca: awan, tetesan hujan, petir,
   matahari, termometer, dan angin.
5. Jangan menampilkan objek yang tidak relevan.
6. Objek harus memiliki fungsi visual dalam menjelaskan fakta.

ATURAN GERAK:
1. Setiap adegan harus memiliki gerakan yang jelas.
2. Gunakan gerakan berjalan, menunjuk, melambaikan tangan,
   menoleh, melompat, berputar, atau gerakan sesuai objek.
3. Objek dapat bergerak secara alami.
4. Gunakan kamera zoom, pan, tracking, atau close-up
   secara bervariasi.
5. Hindari gerakan yang terlalu cepat dan kaku.
6. Hindari komposisi yang sama pada semua adegan.

ATURAN VISUAL:
1. Deskripsikan tampilan adegan secara spesifik.
2. Gunakan objek yang dapat dikenali secara visual.
3. Utamakan gaya animasi 3D berkualitas tinggi.
4. Gunakan pencahayaan dan latar yang sesuai.
5. Jangan hanya mendeskripsikan teks atau simbol.

FORMAT:
Jawab HANYA dengan JSON valid.
Jangan gunakan markdown atau teks tambahan.

Struktur JSON:
{
  "title": "Judul video",
  "scenes": [
    {
      "text": "Narasi adegan",
      "emoji": "🌙",
      "actor": "Deskripsi karakter",
      "action": "Gerakan karakter",
      "expression": "Ekspresi wajah",
      "objects": [
        "Objek visual pertama",
        "Objek visual kedua"
      ],
      "visual": "Deskripsi lengkap tampilan adegan",
      "camera": "Gerakan kamera",
      "mood": "Suasana adegan",
      "duration": 4
    }
  ]
}

Pastikan setiap adegan memiliki detail yang berbeda dan sesuai
dengan perkembangan cerita.
`.trim();

    let result = null;

    for (const modelName of GEMINI_MODELS) {
      result = await callGeminiModel(modelName, apiKey, prompt);
      if (result.ok) break;
    }

    if (!result || !result.ok) {
      const status = result?.status >= 400 && result.status < 600
        ? result.status
        : 502;

      return res.status(status).json({
        error: result?.error || "Gemini gagal membuat storyboard."
      });
    }

    if (!result.output) {
      return res.status(502).json({
        error: "Gemini tidak mengembalikan isi storyboard."
      });
    }

    const parsed = parseJsonSafely(result.output);
    const scenes = normalizeScenes(parsed?.scenes);

    if (!parsed || scenes.length === 0) {
      return res.status(502).json({
        error: "Format storyboard dari AI tidak valid atau kosong."
      });
    }

    const title = sanitizeText(parsed.title, topic) || topic;

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json({
      title,
      scenes,
      duration,
      style
    });

  } catch (error) {
    console.error("Generate error:", error);

    return res.status(500).json({
      error: "Terjadi kesalahan pada server saat membuat storyboard."
    });
  }
}
