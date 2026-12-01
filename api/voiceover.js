
const DEFAULT_VOICE_ID = "D8uJ2aa7JvCYpVjrasfr";

function sanitizeText(value, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value.replace(/\s+/g, " ").trim();
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Gunakan metode POST."
    });
  }

  try {
    const body =
      typeof req.body === "string"
        ? JSON.parse(req.body || "{}")
        : (req.body || {});

    const scriptText = sanitizeText(body.text);
    const voiceStyle = sanitizeText(body.voiceStyle, "hangat");

    // Gunakan Voice Design yang baru dibuat.
    const voiceId = DEFAULT_VOICE_ID;

    if (!scriptText) {
      return res.status(400).json({
        error: "Teks narasi wajib diisi."
      });
    }

    if (scriptText.length > 2500) {
      return res.status(400).json({
        error: "Teks narasi terlalu panjang (maksimal 2500 karakter)."
      });
    }

    const apiKey = process.env.ELEVENLABS_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        error: "ELEVENLABS_API_KEY belum terpasang di Vercel."
      });
    }

    const stability =
      voiceStyle === "tenang" ? 0.52 :
      voiceStyle === "bersemangat" ? 0.35 : 0.42;

    const style =
      voiceStyle === "bersemangat" ? 0.45 : 0.25;

    const endpoint =
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": apiKey,
        "Accept": "audio/mpeg"
      },
      body: JSON.stringify({
        text: scriptText,
        model_id: "eleven_multilingual_v2",
        voice_settings: {
          stability,
          similarity_boost: 0.82,
          style,
          use_speaker_boost: true
        }
      })
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");

      console.error("ElevenLabs API error:", response.status, detail);

      return res.status(response.status).json({
        error: "ElevenLabs gagal membuat suara.",
        detail: detail.slice(0, 1200),
        status: response.status
      });
    }

    const audioBuffer = Buffer.from(
      await response.arrayBuffer()
    );

    if (!audioBuffer.length) {
      return res.status(502).json({
        error: "ElevenLabs mengembalikan audio kosong."
      });
    }

    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Length", audioBuffer.length);
    res.setHeader("Cache-Control", "no-store");

    return res.status(200).send(audioBuffer);

  } catch (error) {
    console.error("Voiceover API error:", error);

    return res.status(500).json({
      error: error?.message ||
        "Terjadi kesalahan saat membuat voice-over."
    });
  }
}
