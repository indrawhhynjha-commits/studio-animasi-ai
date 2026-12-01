const AUDIO_MODELS = [
  "gemini-2.5-flash",
  "gemini-3.8-flash"
];

function sanitizeText(value, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value.replace(/\s+/g, " ").trim();
}

function pcm16ToWavBuffer(pcmBase64, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
  const pcmBytes = Buffer.from(pcmBase64, "base64");
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmBytes.length;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBytes]);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Gunakan metode POST." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY belum terpasang di Vercel." });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const scriptText = sanitizeText(body.text);
    const voiceStyle = sanitizeText(body.voiceStyle, "hangat");

    if (!scriptText) {
      return res.status(400).json({ error: "Teks narasi wajib diisi." });
    }

    if (scriptText.length > 2500) {
      return res.status(400).json({ error: "Teks narasi terlalu panjang (maksimal 2500 karakter)." });
    }

    const toneInstruction =
      voiceStyle === "tenang"
        ? "Bicara dengan nada tenang, terstruktur, jelas, dan bersahabat seperti mentor edukasi."
        : voiceStyle === "bersemangat"
        ? "Bicara dengan nada hidup, antusias, alami, dan menarik seperti kreator edukasi manusia."
        : "Bicara dengan nada hangat, natural, ekspresif, dan seperti manusia berbicara langsung kepada penonton.";

    const prompt = `Bacakan naskah bahasa Indonesia berikut dengan suara manusia yang alami, penuh penekanan kata yang wajar, dan jeda kalimat yang nyaman didengar. ${toneInstruction} Jangan tambahkan kata pembuka atau penutup di luar naskah:\n\n${scriptText}`;

    const voiceName =
      voiceStyle === "tenang" ? "Charon" : voiceStyle === "bersemangat" ? "Puck" : "Aoede";

    let audioPart = null;
    let lastErrorMessage = "Gagal membuat voice-over AI.";
    let lastStatus = 502;

    for (const model of AUDIO_MODELS) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName
                }
              }
            }
          }
        })
      });

      const data = await response.json().catch(() => null);

      if (response.ok) {
        const parts = data?.candidates?.[0]?.content?.parts || [];
        audioPart = parts.find((p) => p?.inlineData?.data && String(p.inlineData.mimeType || "").startsWith("audio/"));
        if (audioPart) break;
        lastErrorMessage = "Model tidak mengembalikan data audio.";
      } else {
        lastStatus = response.status;
        lastErrorMessage = data?.error?.message || lastErrorMessage;
      }
    }

    if (!audioPart?.inlineData?.data) {
      return res.status(lastStatus >= 400 && lastStatus < 600 ? lastStatus : 502).json({
        error: lastErrorMessage
      });
    }

    const mimeType = String(audioPart.inlineData.mimeType || "audio/pcm");
    const rawData = audioPart.inlineData.data;

    let outputBuffer;
    let contentType = "audio/wav";

    if (mimeType.includes("wav")) {
      outputBuffer = Buffer.from(rawData, "base64");
      contentType = "audio/wav";
    } else if (mimeType.includes("mp3") || mimeType.includes("mpeg")) {
      outputBuffer = Buffer.from(rawData, "base64");
      contentType = "audio/mpeg";
    } else {
      const rateMatch = /rate=(\d+)/i.exec(mimeType);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      outputBuffer = pcm16ToWavBuffer(rawData, sampleRate, 1, 16);
      contentType = "audio/wav";
    }

    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(outputBuffer);
  } catch (error) {
    console.error("Voiceover API error:", error);
    return res.status(500).json({ error: "Terjadi kesalahan saat membuat voice-over AI." });
  }
}
