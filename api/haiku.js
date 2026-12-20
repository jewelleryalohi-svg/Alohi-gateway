export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST only" });
  }

  // Shared-secret check: blocks anyone without the secret from spending credits
  const secret = process.env.GATEWAY_SECRET;
  if (!secret || req.headers["x-gateway-secret"] !== secret) {
    return res.status(401).json({ error: "unauthorized" });
  }

  const { task } = req.body || {};
  if (!task || typeof task !== "string") {
    return res.status(400).json({ error: "task required" });
  }
  if (task.length > 8000) {
    return res.status(413).json({ error: "task too long" });
  }

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: "claude-haiku-5-5",
        max_tokens: 1000,
        system: "You are a routine-task agent for Alohi, a jewellery brand. Reply concisely.",
        messages: [{ role: "user", content: task }]
      })
    });

    const data = await r.json();
    if (!r.ok) {
      return res.status(r.status).json({ error: data.error?.message || "upstream error" });
    }
    const text = (data.content || [])
      .filter(b => b.type === "text")
      .map(b => b.text)
      .join("");
    return res.status(200).json({ text });
  } catch (e) {
    return res.status(502).json({ error: "gateway failed" });
  }
}
