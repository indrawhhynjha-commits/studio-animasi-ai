const GEMINI_MODEL = "gemini-3.8-flash";
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

function sanitizeText(value, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value.replace(/\s+/g, " ").trim();
}

function normalizeScenes(rawScenes) {
  if (!Array.isArray(rawScenes)) return [];

  return rawScenes
    .slice(0, 8)
    .map((scene) => {
      const text = sanitizeText(scene?.text || scene?.narration || "");
      const emoji = sanitizeText(scene?.emoji || "✨") || "✨";
      return { text, emoji };
    })
    .filter((scene) => scene.text.length > 0);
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
    if (start !== -1 && end !== -1 && end > start) {
      try {
        return JSON.parse(strippedFence.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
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
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const topic = sanitizeText(body.topic);
    const style = sanitizeText(body.style, "Fakta seru") || "Fakta seru";
    const variationSeed = sanitizeText(body.variationSeed) || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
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

    const recommendedScenes = duration <= 15 ? "3 sampai 4" : duration <= 35 ? "4 sampai 6" : "5 sampai 8";

    const prompt = `
Buat naskah dan storyboard video pendek edukatif/menarik berbahasa Indonesia dengan sudut pandang segar dan berbeda dari percobaan sebelumnya.

Topik: ${topic}
Gaya: ${style}
Target durasi total: ${duration} detik
Kode variasi acak: ${variationSeed}

Aturan:
1. Buat ${recommendedScenes} adegan yang mengalir jelas dari pembuka, isi utama, hingga penutup.
2. Gunakan sudut pandang, contoh, dan urutan fakta yang bervariasi; hindari kalimat pembuka atau penutup yang klise/berulang.
3. Setiap adegan berisi:
   - "text": narasi singkat (1–2 kalimat pendek, jelas untuk diucapkan dan ditampilkan sebagai teks/subtitle).
   - "emoji": satu emoji yang relevan dengan adegan.
4. Jawab HANYA dengan JSON valid sesuai skema berikut tanpa teks tambahan:
{
  "title": "Judul video singkat dan menarik",
  "scenes": [
    { "text": "Narasi adegan", "emoji": "✨" }
  ]
}
`.trim();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    let response;
    try {
      response = await fetch(GEMINI_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              parts: [{ text: prompt }]
            }
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.9
          }
        })
      });
    } finally {
      clearTimeout(timeoutId);
    }

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      console.error("Gemini API error:", response.status, data);
      return res.status(response.status >= 400 && response.status < 600 ? response.status : 502).json({
        error: data?.error?.message || "Gemini gagal membuat naskah."
      });
    }

    const output = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!output) {
      return res.status(502).json({
        error: "Gemini tidak mengembalikan isi naskah."
      });
    }

    const parsed = parseJsonSafely(output);
    const scenes = normalizeScenes(parsed?.scenes);

    if (!parsed || scenes.length === 0) {
      return res.status(502).json({
        error: "Format hasil naskah dari AI tidak valid atau kosong."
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
    if (error?.name === "AbortError") {
      console.error("Gemini API timeout");
      return res.status(504).json({
        error: "Permintaan ke Gemini melewati batas waktu. Coba lagi."
      });
    }

    console.error("Generate error:", error);
    return res.status(500).json({
      error: "Terjadi kesalahan pada server saat membuat naskah."
    });
  }
}
