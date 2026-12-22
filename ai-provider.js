const DEFAULT_MODEL = "openrouter/free";
const DEFAULT_TIMEOUT_MS = 25000;

export async function requestOpenRouter({
  command,
  apiKey,
  model = DEFAULT_MODEL,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS
} = {}) {
  const key = String(apiKey || "").trim();
  const prompt = String(command || "").trim();

  if (!key) {
    const error = new Error("OPENROUTER_API_KEY is not configured.");
    error.status = 503;
    throw error;
  }
  if (!prompt) {
    const error = new Error("The command is empty.");
    error.status = 400;
    throw error;
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("This Node.js runtime does not provide fetch().");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://anuveytq-sys.github.io/JARVIS-WEB/",
        "X-OpenRouter-Title": "JARVIS-WEB"
      },
      body: JSON.stringify({
        model: String(model || DEFAULT_MODEL),
        messages: [
          {
            role: "system",
            content: "You are JARVIS, a helpful, concise and respectful personal AI assistant. Interpret ordinary requests flexibly, ask one concise clarification when needed, and clearly label uncertainty. Never claim to control a device, run a command, open an app, inspect a file, or perform an action unless a connected tool actually confirms it. This hosted web version cannot control the visitor's device."
          },
          { role: "user", content: prompt }
        ],
        temperature: 0.5,
        max_tokens: 1800
      }),
      signal: controller.signal
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const upstreamMessage = data?.error?.message || data?.message || `HTTP ${response.status}`;
      const error = new Error(`OpenRouter request failed: ${upstreamMessage}`);
      error.status = response.status;
      throw error;
    }

    const content = data?.choices?.[0]?.message?.content;
    const answer = Array.isArray(content)
      ? content.map(part => typeof part === "string" ? part : (part?.text || "")).join("").trim()
      : String(content || "").trim();

    if (!answer) {
      const error = new Error("OpenRouter returned an empty response.");
      error.status = 502;
      throw error;
    }
    return answer;
  } catch (error) {
    if (error?.name === "AbortError") {
      const timeoutError = new Error("OpenRouter took too long to respond.");
      timeoutError.status = 504;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export { DEFAULT_MODEL as DEFAULT_OPENROUTER_MODEL };
