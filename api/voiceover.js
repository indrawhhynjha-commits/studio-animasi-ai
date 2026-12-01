const GEMINI_AUDIO_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite"
];

function sanitizeText(value, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value.replace(/\s+/g, " ").trim();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

function extractAudioFromCandidates(data) {
  const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
  for (const cand of candidates) {
    const parts = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
    for (const part of parts) {
      const inline = part?.inlineData || part?.inline_data;
      const mimeType = String(inline?.mimeType || inline?.mime_type || "");
      const base64Data = inline?.data;
      if (base64Data && mimeType.startsWith("audio/")) {
        return { mimeType, base64Data };
      }
    }
  }
  return null;
}

async function tryElevenLabs(scriptText, voiceId, voiceStyle) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return null;

  const targetVoiceId = sanitizeText(voiceId, "21m00Tcm4TlvDq8ikWAM") || "21m00Tcm4TlvDq8ikWAM";
  const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(targetVoiceId)}`;

  const stability = voiceStyle === "tenang" ? 0.52 : voiceStyle === "bersemangat" ? 0.35 : 0.42;
  const similarityBoost = 0.82;
  const style = voiceStyle === "bersemangat" ? 0.45 : 0.25;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "xi-api-key": apiKey,
      Accept: "audio/mpeg"
    },
    body: JSON.stringify({
      text: scriptText,
      model_id: "eleven_multilingual_v2",
      voice_settings: {
        stability,
        similarity_boost: similarityBoost,
        style,
        use_speaker_boost: true
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(errText || `ElevenLabs error ${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: "audio/mpeg"
  };
}

async function trySingleGeminiAudioModel(model, apiKey, prompt, voiceName) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const maxAttempts = 2;
  let lastError = "Model tidak mengembalikan data audio.";
  let lastStatus = 502;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        signal: controller.signal,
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
        const audioFound = extractAudioFromCandidates(data);
        if (audioFound) {
          const { mimeType, base64Data } = audioFound;
          if (mimeType.includes("wav")) {
            return { ok: true, buffer: Buffer.from(base64Data, "base64"), contentType: "audio/wav" };
          }
          if (mimeType.includes("mp3") || mimeType.includes("mpeg")) {
            return { ok: true, buffer: Buffer.from(base64Data, "base64"), contentType: "audio/mpeg" };
          }
          const rateMatch = /rate=(\d+)/i.exec(mimeType);
          const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
          return {
            ok: true,
            buffer: pcm16ToWavBuffer(base64Data, sampleRate, 1, 16),
            contentType: "audio/wav"
          };
        }
        lastError = "Model tidak mengembalikan data audio.";
      } else {
        lastStatus = response.status;
        lastError = data?.error?.message || lastError;
        const isHighDemand =
          response.status === 429 ||
          response.status === 503 ||
          /high demand|overloaded|unavailable|quota/i.test(lastError);

        if (isHighDemand && attempt < maxAttempts) {
          await sleep(1100 * attempt);
          continue;
        }
      }

      return { ok: false, error: lastError, status: lastStatus };
    } catch (err) {
      if (err?.name === "AbortError") {
        lastStatus = 504;
        lastError = "Permintaan voice-over melewati batas waktu.";
      } else {
        lastError = err?.message || lastError;
      }
      if (attempt < maxAttempts) {
        await sleep(1000 * attempt);
        continue;
      }
      return { ok: false, error: lastError, status: lastStatus };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return { ok: false, error: lastError, status: lastStatus };
}

async function tryGeminiHumanAudio(scriptText, voiceStyle) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY belum terpasang di Vercel.");
  }

  const deliveryGuide =
    voiceStyle === "tenang"
      ? "Ucapkan dengan nada kalem, hangat, berwibawa, dan terukur seperti pembawa acara dokumenter edukasi manusia. Beri jeda singkat di setiap koma dan titik."
      : voiceStyle === "bersemangat"
      ? "Ucapkan dengan nada hidup, penuh antusiasme wajar, ekspresif, dan bersahabat seperti kreator edukasi manusia yang sedang bercerita langsung."
      : "Ucapkan dengan nada hangat, natural, mengalir, dan penuh empati seperti manusia bercerita kepada teman belajar. Hindari nada datar atau membacakan kaku.";

  const prompt = [
    "Kamu adalah pengisi suara manusia profesional untuk video edukasi berbahasa Indonesia.",
    deliveryGuide,
    "Baca naskah berikut secara natural dengan intonasi manusia nyata tanpa menambahkan kata lain:",
    "",
    scriptText
  ].join("\n");

  const voiceName =
    voiceStyle === "tenang" ? "Charon" : voiceStyle === "bersemangat" ? "Puck" : "Aoede";

  let lastFailure = { error: "Model tidak mengembalikan data audio.", status: 502 };

  for (const model of GEMINI_AUDIO_MODELS) {
    const attemptResult = await trySingleGeminiAudioModel(model, apiKey, prompt, voiceName);
    if (attemptResult.ok) {
      return {
        buffer: attemptResult.buffer,
        contentType: attemptResult.contentType
      };
    }
    lastFailure = attemptResult;
  }

  const err = new Error(lastFailure.error);
  err.status = lastFailure.status;
  throw err;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Gunakan metode POST." });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const scriptText = sanitizeText(body.text);
    const voiceStyle = sanitizeText(body.voiceStyle, "hangat");
    const voiceId = sanitizeText(body.voiceId, "21m00Tcm4TlvDq8ikWAM");

    if (!scriptText) {
      return res.status(400).json({ error: "Teks narasi wajib diisi." });
    }

    if (scriptText.length > 2500) {
      return res.status(400).json({ error: "Teks narasi terlalu panjang (maksimal 2500 karakter)." });
    }

    let result = null;
    try {
      result = await tryElevenLabs(scriptText, voiceId, voiceStyle);
    } catch (elErr) {
      console.warn("ElevenLabs fallback ke Gemini Audio:", elErr?.message);
    }

    if (!result) {
      result = await tryGeminiHumanAudio(scriptText, voiceStyle);
    }

    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(result.buffer);
  } catch (error) {
    console.error("Voiceover API error:", error);
    const statusCode = error?.status >= 400 && error?.status < 600 ? error.status : 500;
    return res.status(statusCode).json({
      error: error?.message || "Terjadi kesalahan saat membuat voice-over AI."
    });
  }
}
