export default async function handler(req, res) {
  // CORS
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-gateway-secret");

  if (req.method === "OPTIONS") return res.status(204).end();

  // MCP Streamable HTTP: no SSE stream on GET, so 405 is valid
  if (req.method === "GET") {
    return res.status(405).json({ error: "Use POST for MCP JSON-RPC" });
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST only" });
  }

  // Auth: accept Bearer token OR x-gateway-secret
  const secret = process.env.GATEWAY_SECRET;
  const auth = req.headers["authorization"] || "";
  const headerSecret = req.headers["x-gateway-secret"] || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";

  if (!secret || (headerSecret !== secret && bearer !== secret)) {
    return res.status(401).json({ error: "unauthorized" });
  }

  const body = req.body || {};
  const { id, method, params } = body;

  // MCP notifications have no id and expect 202/empty response
  if (method && method.startsWith("notifications/")) {
    return res.status(202).end();
  }

  // 1. initialize
  if (method === "initialize") {
    return res.status(200).json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: params?.protocolVersion || "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "alohi-haiku-gateway", version: "1.0.0" }
      }
    });
  }

  // 2. tools/list
  if (method === "tools/list") {
    return res.status(200).json({
      jsonrpc: "2.0",
      id,
      result: {
        tools: [
          {
            name: "ask_haiku",
            description: "Delegate a short routine task to Claude Haiku and return the concise answer.",
            inputSchema: {
              type: "object",
              properties: {
                task: {
                  type: "string",
                  description: "The routine task or question for Haiku (max 8000 chars)"
                }
              },
              required: ["task"]
            }
          }
        ]
      }
    });
  }

  // 3. tools/call
  if (method === "tools/call") {
    const name = params?.name;
    const task = params?.arguments?.task;

    if (name !== "ask_haiku") {
      return res.status(200).json({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unknown tool: ${name}` }
      });
    }
    if (!task || typeof task !== "string" || task.length > 8000) {
      return res.status(200).json({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: "Invalid or missing task (max 8000 chars)." }]
        }
      });
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return res.status(200).json({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: "ANTHROPIC_API_KEY is missing in Vercel." }]
        }
      });
    }

    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model: process.env.HAIKU_MODEL || "claude-haiku-5-5",
          max_tokens: 1000,
          system: "You are a routine-task agent for Pratham. Reply concisely.",
          messages: [{ role: "user", content: task }]
        })
      });

      const data = await r.json();
      if (!r.ok) {
        return res.status(200).json({
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: data.error?.message || "Anthropic API error" }]
          }
        });
      }

      const text = (data.content || [])
        .filter(b => b.type === "text")
        .map(b => b.text)
        .join("");

      return res.status(200).json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text }]
        }
      });
    } catch (e) {
      return res.status(200).json({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: "Gateway failed: " + e.message }]
        }
      });
    }
  }

  return res.status(200).json({
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code: -32601, message: "Method not found" }
  });
}
