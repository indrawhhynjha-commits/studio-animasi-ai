
const LYNK_API_URL = "https://api.lynk.id/v1/blocks";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Gunakan metode GET."
    });
  }

  const apiKey = process.env.LYNK_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      success: false,
      error: "LYNK_API_KEY belum terpasang di Vercel."
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(
      `${LYNK_API_URL}?limit=100`,
      {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Accept": "application/json"
        },
        signal: controller.signal
      }
    );

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      console.error("Lynk API error:", response.status, result?.code);

      return res.status(response.status).json({
        success: false,
        error: result?.message || "Gagal mengambil katalog Lynk.id.",
        code: result?.code || "LYNK_API_ERROR",
        request_id: result?.request_id || null
      });
    }

    const products = Array.isArray(result?.data?.items)
      ? result.data.items
      : [];

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Koneksi Lynk.id berhasil.",
      store: "https://lynk.id/idrkosong",
      total: products.length,
      products,
      next_cursor: result?.data?.next_cursor || null
    });

  } catch (error) {
    console.error("Lynk connection error:", error);

    return res.status(error?.name === "AbortError" ? 504 : 502).json({
      success: false,
      error: error?.name === "AbortError"
        ? "Koneksi Lynk.id melewati batas waktu."
        : "Tidak dapat menghubungi Lynk.id."
    });

  } finally {
    clearTimeout(timeout);
  }
}
