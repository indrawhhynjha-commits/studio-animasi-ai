const DEFAULT_VOICE_ID = "21m00Tcm4TlvDq8ikWAM";
const ELEVENLABS_MODEL_ID = "eleven_multilingual_v2";
const MAX_TEXT_LENGTH = 4500;

function sanitizeText(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim();
}

function sanitizeVoiceId(voiceId) {
  if (typeof voiceId !== "string") return DEFAULT_VOICE_ID;
  const cleaned = voiceId.trim();
  if (/^[a-zA-Z0-9_-]{8,64}$/.test(cleaned)) {
    return cleaned;
  }
  return DEFAULT_VOICE_ID;
}

function getVoiceSettings(style = "") {
  const normalized = String(style).toLowerCase();

  if (normalized.includes("tegas") || normalized.includes("dominan")) {
    return {
      stability: 0.6,
      similarity_boost: 0.82,
      style: 0.25,
      use_speaker_boost: true
    };
  }

  if (normalized.includes("tenang") || normalized.includes("misteri")) {
    return {
      stability: 0.65,
      similarity_boost: 0.78,
      style: 0.1,
      use_speaker_boost: true
    };
  }

  if (normalized.includes("ceria") || normalized.includes("komedi") || normalized.includes("motivasi")) {
    return {
      stability: 0.38,
      similarity_boost: 0.8,
      style: 0.35,
      use_speaker_boost: true
    };
  }

  return {
    stability: 0.45,
    similarity_boost: 0.8,
    style: 0.2,
    use_speaker_boost: true
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Gunakan metode POST."
    });
  }

  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "ELEVENLABS_API_KEY belum terpasang di Vercel."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const text = sanitizeText(body.text);
    const selectedVoice = sanitizeVoiceId(body.voiceId);
    const voiceSettings = getVoiceSettings(body.style);

    if (!text) {
      return res.status(400).json({
        error: "Teks narasi wajib diisi."
      });
    }

    if (text.length > MAX_TEXT_LENGTH) {
      return res.status(400).json({
        error: `Teks terlalu panjang. Maksimal ${MAX_TEXT_LENGTH} karakter.`
      });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    let response;
    try {
      response = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(selectedVoice)}?output_format=mp3_44100_128`,
        {
          method: "POST",
          headers: {
            "xi-api-key": apiKey,
            "Content-Type": "application/json",
            "Accept": "audio/mpeg"
          },
          signal: controller.signal,
          body: JSON.stringify({
            text,
            model_id: ELEVENLABS_MODEL_ID,
            voice_settings: voiceSettings
          })
        }
      );
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      const rawError = await response.text().catch(() => "");
      let detailMessage = "";
      try {
        const parsedError = JSON.parse(rawError);
        detailMessage = parsedError?.detail?.message || parsedError?.message || "";
      } catch {
        detailMessage = rawError.slice(0, 200);
      }

      console.error("ElevenLabs error:", response.status, detailMessage);

      return res.status(response.status >= 400 && response.status < 600 ? response.status : 502).json({
        error: detailMessage
          ? `ElevenLabs gagal membuat suara: ${detailMessage}`
          : "ElevenLabs gagal membuat suara. Periksa kuota dan pengaturan API."
      });
    }

    const audioBuffer = Buffer.from(await response.arrayBuffer());

    if (!audioBuffer.length) {
      return res.status(502).json({
        error: "ElevenLabs mengembalikan audio kosong."
      });
    }

    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Length", audioBuffer.length);
    res.setHeader("X-Voice-Id", selectedVoice);
    res.setHeader("Cache-Control", "no-store");

    return res.status(200).send(audioBuffer);
  } catch (error) {
    if (error?.name === "AbortError") {
      console.error("ElevenLabs TTS timeout");
      return res.status(504).json({
        error: "Permintaan suara ke ElevenLabs melewati batas waktu. Coba lagi."
      });
    }

    console.error("TTS error:", error);
    return res.status(500).json({
      error: "Terjadi kesalahan saat membuat suara."
    });
  }
}
