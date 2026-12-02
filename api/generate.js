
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

  return rawScenes.slice(0, 12).map((scene, index) => {
    const objects = Array.isArray(scene?.objects)
      ? scene.objects.map((item) => {
          if (typeof item === "string") return sanitizeText(item);
          return sanitizeText(item?.name || "");
        }).filter(Boolean).slice(0, 8)
      : [];

    return {
      id: index + 1,
      text: sanitizeText(scene?.text || scene?.narration || ""),
      emoji: sanitizeText(scene?.emoji || "✨"),
      actor: sanitizeText(scene?.actor || "Tidak ada aktor"),
      actorId: sanitizeText(scene?.actorId || "main_character"),
      dialogue: sanitizeText(scene?.dialogue || ""),
      action: sanitizeText(scene?.action || "Bergerak secara alami"),
      expression: sanitizeText(scene?.expression || "Ekspresi natural"),
      gesture: sanitizeText(scene?.gesture || ""),
      objects,
      visual: sanitizeText(scene?.visual || ""),
      background: sanitizeText(scene?.background || ""),
      camera: sanitizeText(scene?.camera || "Slow zoom"),
      shot: sanitizeText(scene?.shot || "Medium shot"),
      movement: sanitizeText(scene?.movement || ""),
      transition: sanitizeText(scene?.transition || "Smooth dissolve"),
      lighting: sanitizeText(scene?.lighting || "Soft cinematic lighting"),
      effects: Array.isArray(scene?.effects)
        ? scene.effects.map(x => sanitizeText(x)).filter(Boolean).slice(0, 5)
        : [],
      mood: sanitizeText(scene?.mood || "Edukasi"),
      duration: Number.isFinite(Number(scene?.duration))
        ? Math.max(1, Math.min(20, Number(scene.duration)))
        : 0
    };
  }).filter(scene => scene.text.length > 0);
}

function parseJsonSafely(rawText) {
  if (typeof rawText !== "string") return null;

  const cleaned = rawText.trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");

    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function callGeminiModel(model, apiKey, prompt) {
  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  let lastError = "Gemini gagal membuat storyboard.";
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
      lastError = data?.error?.message ||
        "Gemini gagal membuat storyboard.";

      const retryable =
        response.status === 429 ||
        response.status === 503 ||
        /overloaded|unavailable|quota|high demand/i.test(lastError);

      if (retryable && attempt < 2) {
        await sleep(1200 * attempt);
        continue;
      }

      return {
        ok: false,
        error: lastError,
        status: lastStatus
      };

    } catch (error) {
      lastError = error?.name === "AbortError"
        ? "Gemini melewati batas waktu. Coba lagi."
        : error.message;

      lastStatus = error?.name === "AbortError" ? 504 : 502;

      if (attempt < 2) {
        await sleep(1000 * attempt);
        continue;
      }

      return {
        ok: false,
        error: lastError,
        status: lastStatus
      };

    } finally {
      clearTimeout(timeoutId);
    }
  }

  return {
    ok: false,
    error: lastError,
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
    const style = sanitizeText(body.style, "mixed") || "mixed";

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
        error: "Topik video maksimal 300 karakter."
      });
    }

    const recommendedScenes =
      duration <= 15 ? "4 sampai 5" :
      duration <= 35 ? "7 sampai 9" :
      "9 sampai 12";

    const prompt = `
Kamu adalah sutradara film animasi edukasi profesional,
3D animation director, motion designer, dan storyboard artist.

Buat storyboard animasi edukasi berkualitas tinggi dalam bahasa Indonesia.

TOPIK: ${topic}
GAYA VISUAL: ${style}
DURASI VIDEO: ${duration} detik
VARIASI: ${variationSeed}

KONSEP VISUAL:
Gunakan gaya HYBRID MIXED:
- Karakter animasi 3D.
- Objek 3D yang sesuai topik.
- Motion graphics modern.
- Efek visual sinematik.
- Lingkungan dan latar yang detail.
- Perpaduan elemen 2D dan 3D.

JANGAN membuat slideshow.
JANGAN hanya menggunakan emoji.
JANGAN membuat semua adegan terlihat sama.

STRUKTUR CERITA:
Buat ${recommendedScenes} adegan.
Susun alur menjadi:
1. Pembuka yang menarik perhatian.
2. Pengenalan topik.
3. Penjelasan fakta utama.
4. Contoh visual dan interaksi objek.
5. Kesimpulan yang mudah dipahami.
6. Penutup yang berkesan.

KARAKTER:
- Buat karakter utama dengan identitas konsisten.
- Berikan nama dan deskripsi penampilan.
- Gunakan actorId yang sama jika karakter muncul kembali.
- Karakter dapat berupa manusia, hewan, atau makhluk animasi.
- Berikan ekspresi wajah yang spesifik.
- Tentukan gerakan tangan, kepala, tubuh, dan mata.
- Sertakan dialog jika sesuai.
- Karakter yang berbicara harus memiliki arahan gerakan mulut.

OBJEK:
- Gunakan objek nyata yang relevan dengan topik.
- Berikan nama objek secara spesifik.
- Objek harus memiliki fungsi dalam cerita.
- Karakter boleh menyentuh, menunjuk, memegang,
  membuka, atau berinteraksi dengan objek.
- Hindari objek dekoratif yang tidak relevan.

ANIMASI:
Setiap adegan harus memiliki gerakan.
Gunakan gerakan seperti:
- Walk cycle.
- Head turn.
- Hand gestures.
- Jumping.
- Floating.
- Rotation.
- Object interaction.
- Facial expression changes.
- Talking animation.

KAMERA:
Variasikan:
- Wide shot.
- Medium shot.
- Close-up.
- Extreme close-up.
- Tracking shot.
- Dolly zoom.
- Pan.
- Tilt.
- Orbit camera.

TRANSISI:
Gunakan transisi berbeda sesuai kebutuhan:
- Smooth dissolve.
- Camera movement transition.
- Object wipe.
- Zoom transition.
- Motion blur transition.
- Light transition.

PENCAHAYAAN:
Gunakan pencahayaan sinematik yang sesuai suasana.
Deskripsikan warna, arah, dan karakter cahaya.

NARASI:
- Gunakan bahasa Indonesia alami.
- Buat kalimat menarik dan mudah dipahami.
- Jangan mengulang informasi.
- Sesuaikan panjang narasi dengan durasi.
- Narasi setiap adegan harus bisa dibacakan dengan nyaman.
- Total durasi adegan harus mendekati ${duration} detik.

ATURAN PENTING:
Setiap adegan harus memiliki komposisi visual berbeda.
Karakter harus konsisten.
Objek harus relevan.
Gerakan harus spesifik dan dapat diterjemahkan ke animasi.
Jangan hanya menulis "bergerak secara alami".

OUTPUT:
HANYA JSON VALID.
Tanpa markdown.
Tanpa penjelasan tambahan.

FORMAT JSON:

{
  "title": "Judul video",
  "visualStyle": "mixed",
  "characterBible": [
    {
      "id": "main_character",
      "name": "Nama karakter",
      "appearance": "Deskripsi fisik karakter",
      "clothing": "Deskripsi pakaian",
      "personality": "Kepribadian"
    }
  ],
  "scenes": [
    {
      "text": "Narasi adegan",
      "emoji": "🌙",
      "actor": "Deskripsi karakter",
      "actorId": "main_character",
      "dialogue": "Dialog karakter jika ada",
      "action": "Aksi utama karakter",
      "expression": "Ekspresi wajah",
      "gesture": "Gerakan tangan dan tubuh",
      "objects": [
        "Objek pertama",
        "Objek kedua"
      ],
      "visual": "Deskripsi lengkap tampilan adegan",
      "background": "Deskripsi lingkungan",
      "camera": "Gerakan kamera",
      "shot": "Close-up atau medium shot",
      "movement": "Gerakan animasi detail",
      "transition": "Transisi ke adegan berikutnya",
      "lighting": "Pencahayaan",
      "effects": [
        "Efek visual"
      ],
      "mood": "Suasana adegan",
      "duration": 4
    }
  ]
}

Pastikan JSON valid dan seluruh adegan memiliki detail lengkap.
`.trim();

    let result = null;

    for (const modelName of GEMINI_MODELS) {
      result = await callGeminiModel(modelName, apiKey, prompt);
      if (result.ok) break;
    }

    if (!result || !result.ok) {
      return res.status(
        result?.status >= 400 && result.status < 600
          ? result.status
          : 502
      ).json({
        error: result?.error ||
          "Gemini gagal membuat storyboard."
      });
    }

    if (!result.output) {
      return res.status(502).json({
        error: "Gemini tidak mengembalikan storyboard."
      });
    }

    const parsed = parseJsonSafely(result.output);
    const scenes = normalizeScenes(parsed?.scenes);

    if (!parsed || scenes.length === 0) {
      return res.status(502).json({
        error: "Format storyboard AI tidak valid atau kosong."
      });
    }

    const title = sanitizeText(parsed.title, topic) || topic;

    const characterBible = Array.isArray(parsed.characterBible)
      ? parsed.characterBible.slice(0, 8).map(character => ({
          id: sanitizeText(character?.id || "character"),
          name: sanitizeText(character?.name || "Karakter"),
          appearance: sanitizeText(character?.appearance || ""),
          clothing: sanitizeText(character?.clothing || ""),
          personality: sanitizeText(character?.personality || "")
        }))
      : [];

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json({
      title,
      visualStyle: sanitizeText(parsed.visualStyle || "mixed"),
      characterBible,
      scenes,
      duration,
      style
    });

  } catch (error) {
    console.error("Generate error:", error);

    return res.status(500).json({
      error: "Terjadi kesalahan saat membuat storyboard."
    });
  }
}
