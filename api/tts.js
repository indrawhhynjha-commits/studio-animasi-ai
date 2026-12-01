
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
    const { text, voiceId } = req.body || {};

    if (!text || typeof text !== "string") {
      return res.status(400).json({
        error: "Teks narasi wajib diisi."
      });
    }

    if (text.length > 5000) {
      return res.status(400).json({
        error: "Teks terlalu panjang. Maksimal 5000 karakter."
      });
    }

    const selectedVoice =
      voiceId || "21m00Tcm4TlvDq8ikWAM";

    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(selectedVoice)}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          "Accept": "audio/mpeg"
        },
        body: JSON.stringify({
          text,
          model_id: "eleven_multilingual_v2",
          voice_settings: {
            stability: 0.45,
            similarity_boost: 0.8,
            style: 0.2,
            use_speaker_boost: true
          }
        })
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error("ElevenLabs error:", errorText);

      return res.status(response.status).json({
        error: "ElevenLabs gagal membuat suara. Periksa kuota dan pengaturan API."
      });
    }

    const audio = Buffer.from(
      await response.arrayBuffer()
    );

    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Length", audio.length);
    res.setHeader("Cache-Control", "no-store");

    return res.status(200).send(audio);

  } catch (error) {
    console.error("TTS error:", error);

    return res.status(500).json({
      error: "Terjadi kesalahan saat membuat suara."
    });
  }
}
