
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
    const { topic, style, duration } = req.body || {};

    if (!topic || typeof topic !== "string") {
      return res.status(400).json({
        error: "Topik video wajib diisi."
      });
    }

    const prompt = `
Buat storyboard video pendek berbahasa Indonesia.

Topik: ${topic}
Gaya: ${style || "facts"}
Durasi: ${duration || 30} detik.

Buat 3 sampai 6 adegan.
Setiap adegan memiliki:
- text: narasi singkat
- emoji: satu emoji yang sesuai

Jawab HANYA JSON valid dengan format:
{
  "title": "Judul video",
  "scenes": [
    {"text": "Narasi adegan", "emoji": "✨"}
  ]
}
Jangan gunakan markdown atau teks di luar JSON.
`;

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          contents: [{
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            responseMimeType: "application/json"
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Gemini API error:", data);
      return res.status(response.status).json({
        error: data.error?.message || "Gemini gagal membuat naskah."
      });
    }

    const output =
      data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!output) {
      return res.status(502).json({
        error: "Gemini tidak memberikan hasil."
      });
    }

    return res.status(200).json(JSON.parse(output));

  } catch (error) {
    console.error("Generate error:", error);

    return res.status(500).json({
      error: "Terjadi kesalahan pada server."
    });
  }
}
