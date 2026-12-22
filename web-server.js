import express from "express";
import { GoogleGenAI } from "@google/genai";
import { randomUUID, randomBytes, timingSafeEqual, createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerGmailRoutes } from "./gmail-server.js";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ALLOWED_ORIGINS = new Set([
  "https://anuveytq-sys.github.io",
  "https://cpdmagazanparagominas.github.io",
  (process.env.RENDER_EXTERNAL_URL || "").trim(),
  (process.env.ALLOWED_ORIGIN || "").trim()
].filter(Boolean));
const MAX_REQUESTS_PER_MINUTE = 20;
const requestCounts = new Map();
const JARVIS_MODEL = String(process.env.GEMINI_MODEL || "gemini-3.8-flash").trim();
const JARVIS_FALLBACK_MODEL = String(process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite").trim();
const JARVIS_ACCESS_PASSWORD = String(process.env.JARVIS_ACCESS_PASSWORD || "");
const SESSION_COOKIE = "jarvis_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const sessions = new Map();
if (!JARVIS_ACCESS_PASSWORD || JARVIS_ACCESS_PASSWORD.length < 16) {
  throw new Error("Set JARVIS_ACCESS_PASSWORD to a private password with at least 16 characters.");
}
const MAX_ACTIVE_AI_REQUESTS = 8;
let activeAiRequests = 0;

let cachedGoogleCloudAccessToken = "";
let googleCloudAccessTokenExpiresAt = 0;

function parseGoogleServiceAccount() {
  const raw = String(process.env.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON || "").trim();
  if (!raw) throw new Error("Google Cloud TTS service account is not configured.");
  let account;
  try { account = JSON.parse(raw); }
  catch (_) { throw new Error("GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON is not valid JSON."); }
  if (!account.client_email || !account.private_key || !account.project_id) {
    throw new Error("Google Cloud service-account JSON is missing client_email, private_key, or project_id.");
  }
  return account;
}

async function getGoogleCloudAccessToken(account) {
  if (cachedGoogleCloudAccessToken && Date.now() < googleCloudAccessTokenExpiresAt - 60000) {
    return cachedGoogleCloudAccessToken;
  }

  const now = Math.floor(Date.now() / 1000);
  const base64url = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsignedJwt = [
    base64url({ alg: "RS256", typ: "JWT" }),
    base64url({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600
    })
  ].join(".");
  const signer = createSign("RSA-SHA256");
  signer.update(unsignedJwt);
  signer.end();
  const assertion = unsignedJwt + "." + signer.sign(account.private_key).toString("base64url");

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  const tokenPayload = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !tokenPayload.access_token) {
    const reason = String(tokenPayload?.error_description || tokenPayload?.error || "OAuth token request failed");
    throw new Error("Google Cloud service account could not obtain an access token: " + reason.slice(0, 240));
  }

  cachedGoogleCloudAccessToken = tokenPayload.access_token;
  googleCloudAccessTokenExpiresAt = Date.now() + Math.max(60, Number(tokenPayload.expires_in || 3600)) * 1000;
  return cachedGoogleCloudAccessToken;
}

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use((req, res, next) => {
  req.jarvisRequestId = randomUUID();
  res.setHeader("X-Request-Id", req.jarvisRequestId);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use("/api/gmail/summarize", express.json({ limit: "48kb", strict: true }));
app.use(express.json({ limit: "16kb", strict: true }));

app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowed = !origin || ALLOWED_ORIGINS.has(origin);
  if (origin && allowed) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  }
  if (req.method === "OPTIONS") return res.sendStatus(allowed ? 204 : 403);
  if (!allowed) return res.status(403).json({ ok: false, error: "Origin not allowed." });
  next();
});

app.use("/api", (req, res, next) => {
  const now = Date.now();
  const key = req.ip || "unknown";
  if (requestCounts.size > 5000) {
    for (const [ip, entry] of requestCounts) if (now - entry.startedAt >= 60_000) requestCounts.delete(ip);
  }
  const current = requestCounts.get(key);
  if (!current || now - current.startedAt >= 60_000) {
    requestCounts.set(key, { startedAt: now, count: 1 });
    return next();
  }
  current.count += 1;
  if (current.count > MAX_REQUESTS_PER_MINUTE) {
    return res.status(429).json({ ok: false, reply: "JARVIS is receiving too many requests. Please wait a minute." });
  }
  next();
});


function getSessionToken(req) {
  const prefix = SESSION_COOKIE + "=";
  for (const part of String(req.headers.cookie || "").split(";")) {
    const value = part.trim();
    if (value.startsWith(prefix)) {
      try { return decodeURIComponent(value.slice(prefix.length)); }
      catch (_) { return ""; }
    }
  }
  return "";
}

function isAuthenticated(req) {
  const token = getSessionToken(req);
  const expiresAt = token ? sessions.get(token) : 0;
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function passwordsMatch(received, expected) {
  const a = Buffer.from(String(received || ""));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function setSessionCookie(res, token, maxAge) {
  res.setHeader(
    "Set-Cookie",
    SESSION_COOKIE + "=" + encodeURIComponent(token) +
      "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + maxAge + "; Secure"
  );
}

app.get("/api/auth/status", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.json({ passwordRequired: true, authenticated: isAuthenticated(req) });
});

app.post("/api/auth/login", (req, res) => {
  if (!passwordsMatch(req.body?.password, JARVIS_ACCESS_PASSWORD)) {
    return res.status(401).json({ ok: false, message: "Senha incorreta. Tente novamente." });
  }

  const now = Date.now();
  for (const [token, expiresAt] of sessions) {
    if (expiresAt <= now) sessions.delete(token);
  }

  const token = randomBytes(32).toString("hex");
  sessions.set(token, now + SESSION_TTL_MS);
  setSessionCookie(res, token, Math.floor(SESSION_TTL_MS / 1000));
  return res.json({ ok: true, authenticated: true });
});

app.post("/api/auth/logout", (req, res) => {
  const token = getSessionToken(req);
  if (token) sessions.delete(token);
  setSessionCookie(res, "", 0);
  return res.json({ ok: true });
});

app.use("/api", (req, res, next) => {
  if (req.path === "/status" || req.path === "/auth/status" ||
      req.path === "/auth/login" || req.path === "/auth/logout" ||
      req.path === "/gmail/callback") return next();

  if (!isAuthenticated(req)) {
    return res.status(401).json({
      ok: false,
      reply: "Acesso restrito. Entre com sua senha para utilizar o JARVIS."
    });
  }
  return next();
});

app.get("/api/status", (_req, res) => {
  res.json({ online: true, name: "JARVIS", mode: "web-ai", voice: "browser", model: JARVIS_MODEL, fallbackModel: JARVIS_FALLBACK_MODEL, aiConfigured: Boolean(process.env.GEMINI_API_KEY), authRequired: true, speechConfigured: Boolean(process.env.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON), bharatCodeConfigured: Boolean(process.env.BHARATCODE_API_KEY), activeAiRequests, maxActiveAiRequests: MAX_ACTIVE_AI_REQUESTS });
});

const BHARATCODE_BASE_URL = "https://bharatcode.ai/api/model/v1";
const BHARATCODE_MODEL = "qwen-3.8-27b";

app.get("/api/bharatcode/status", (_req, res) => {
  res.json({
    online: true,
    provider: "BharatCode",
    model: BHARATCODE_MODEL,
    configured: Boolean(process.env.BHARATCODE_API_KEY)
  });
});

app.post("/api/bharatcode/command", async (req, res) => {
  const command = String(req.body?.command || "").trim();
  if (!command) return res.status(400).json({ ok: false, reply: "Please enter a message." });
  if (command.length > 4000) return res.status(413).json({ ok: false, reply: "That message is too long. Please keep it under 4,000 characters." });

  const apiKey = process.env.BHARATCODE_API_KEY;
  if (activeAiRequests >= MAX_ACTIVE_AI_REQUESTS) return res.status(503).json({ ok: false, provider: "bharatcode", reply: "JARVIS is at its AI request capacity. Please retry shortly." });
  if (!apiKey) {
    return res.status(503).json({
      ok: false,
      provider: "bharatcode",
      reply: "BharatCode is not configured on the JARVIS backend yet. Add BHARATCODE_API_KEY to the backend host's private environment settings."
    });
  }

  activeAiRequests += 1;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const upstream = await fetch(BHARATCODE_BASE_URL + "/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: BHARATCODE_MODEL,
        messages: [
          {
            role: "system",
            content: "You are JARVIS, a helpful, concise personal AI assistant. Be accurate and clear. Do not claim to control a device, access private files, or perform an action unless a connected tool actually does so. If unsure, say so."
          },
          { role: "user", content: command }
        ],
        temperature: 0.5,
        max_tokens: 1200
      }),
      signal: controller.signal
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const message = data?.error?.message || ("BharatCode returned HTTP " + upstream.status);
      console.error("[JARVIS BharatCode] Upstream request failed:", upstream.status, message);
      return res.status(upstream.status === 429 ? 429 : 502).json({
        ok: false,
        provider: "bharatcode",
        reply: upstream.status === 429
          ? "BharatCode is busy or the account has reached a usage limit. Please wait and try again."
          : "BharatCode could not complete the request. Check the backend key, account access, model availability, and try again."
      });
    }
    const answer = data?.choices?.[0]?.message?.content;
    const reply = Array.isArray(answer)
      ? answer.map(part => typeof part === "string" ? part : (part?.text || "")).join("").trim()
      : String(answer || "").trim();
    if (!reply) {
      return res.status(502).json({ ok: false, provider: "bharatcode", reply: "BharatCode returned no text. Please try again." });
    }
    return res.json({ ok: true, provider: "bharatcode", model: BHARATCODE_MODEL, reply });
  } catch (error) {
    const timedOut = error?.name === "AbortError";
    console.error("[JARVIS BharatCode] Request failed:", error?.message || error);
    return res.status(502).json({
      ok: false,
      provider: "bharatcode",
      reply: timedOut
        ? "BharatCode took too long to respond. Please try again."
        : "Could not connect to BharatCode. Check the backend network and try again."
    });
  } finally {
    clearTimeout(timeout);
    activeAiRequests = Math.max(0, activeAiRequests - 1);
  }
});

app.post("/api/command", async (req, res) => {
  const command = String(req.body?.command || "").trim();
  if (!command) return res.status(400).json({ ok: false, reply: "Please enter a message." });
  if (command.length > 4000) return res.status(413).json({ ok: false, reply: "That message is too long. Please keep it under 4,000 characters." });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(503).json({ ok: false, reply: "JARVIS AI is not configured yet. The backend owner must add GEMINI_API_KEY in the host's private environment settings." });

  if (activeAiRequests >= MAX_ACTIVE_AI_REQUESTS) return res.status(503).json({ ok: false, reply: "JARVIS is at its AI request capacity. Please retry shortly." });
  activeAiRequests += 1;
  try {
    const ai = new GoogleGenAI({ apiKey });
    const config = {
      systemInstruction: "You are JARVIS, a helpful, concise and respectful personal AI assistant. Interpret ordinary requests flexibly, including minor spelling mistakes, omitted words, and alternate phrasing. If two interpretations could materially change the result, ask one concise clarification. Keep answers accurate and clearly label assumptions. Never bypass safety rules. This hosted web version cannot access the visitor device, run commands, open apps, inspect files, or perform actions unless a specific connected tool is available. Never claim an action occurred unless a connected tool confirms it.",
      temperature: 0.5,
      maxOutputTokens: 1800
    };
    let usedModel = JARVIS_MODEL;
    let response;
    try {
      response = await ai.models.generateContent({ model: usedModel, contents: command, config });
    } catch (primaryError) {
      const status = Number(primaryError?.status || primaryError?.statusCode || 0);
      const message = String(primaryError?.message || "").toLowerCase();
      const modelUnavailable = status === 404 ||
        /model.*(not found|not available|unsupported)|models\/[^ ]+ is not found/.test(message);
      if (!modelUnavailable || !JARVIS_FALLBACK_MODEL || JARVIS_FALLBACK_MODEL === JARVIS_MODEL) {
        throw primaryError;
      }
      console.warn("[JARVIS AI] Primary model unavailable; trying fallback model.");
      usedModel = JARVIS_FALLBACK_MODEL;
      response = await ai.models.generateContent({ model: usedModel, contents: command, config });
    }
    return res.json({ ok: true, reply: response.text || "I couldn't generate a response. Please try again.", model: usedModel });
  } catch (error) {
    const providerStatus = Number(error?.status || error?.statusCode || error?.response?.status || 0);
    const providerMessage = String(error?.message || "");
    const normalizedMessage = providerMessage.toLowerCase();
    let reply = "O núcleo Gemini não conseguiu responder. Confira a configuração da IA e tente novamente.";

    if (providerStatus === 401 || providerStatus === 403 ||
        /api key|permission|access denied|unauthorized|forbidden/.test(normalizedMessage)) {
      reply = "A chave do Gemini foi recusada ou não tem permissão para este projeto. Confira a chave e o acesso no Google AI Studio.";
    } else if (providerStatus === 404 ||
        /model.*(not found|not available|unsupported)|not found/.test(normalizedMessage)) {
      reply = "O modelo Gemini configurado não está disponível para esta chave. Confira GEMINI_MODEL nas configurações privadas da hospedagem.";
    } else if (providerStatus === 429 ||
        /quota|rate limit|resource_exhausted/.test(normalizedMessage)) {
      reply = "O limite de uso do Gemini foi atingido. Confira a cota do projeto e tente novamente depois.";
    } else if (providerStatus >= 500 ||
        /timeout|temporarily unavailable|network/.test(normalizedMessage)) {
      reply = "O serviço Gemini está temporariamente indisponível. Aguarde um pouco e tente novamente.";
    }

    console.error("[JARVIS AI] Request failed:", req.jarvisRequestId, {
      status: providerStatus || "unknown",
      type: error?.name || "Error",
      message: providerMessage.slice(0, 240)
    });
    return res.status(502).json({
      ok: false,
      reply,
      requestId: req.jarvisRequestId,
      providerStatus: providerStatus || null
    });
  } finally {
    activeAiRequests = Math.max(0, activeAiRequests - 1);
  }
});


app.post("/api/speech", async (req, res) => {
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ ok: false, message: "Não há texto para narrar." });
  if (text.length > 2500) return res.status(413).json({ ok: false, message: "A resposta é longa demais para uma única narração." });

  if (activeAiRequests >= MAX_ACTIVE_AI_REQUESTS) {
    return res.status(503).json({ ok: false, message: "O JARVIS está ocupado. Tente a narração novamente em instantes." });
  }

  activeAiRequests += 1;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const serviceAccount = parseGoogleServiceAccount();
    const projectId = String(process.env.GOOGLE_CLOUD_PROJECT_ID || serviceAccount.project_id).trim();
    if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) {
      throw new Error("GOOGLE_CLOUD_PROJECT_ID is not a valid Google Cloud project ID.");
    }
    const accessToken = await getGoogleCloudAccessToken(serviceAccount);
    const endpoint = "https://aiplatform.googleapis.com/v1/projects/" +
      encodeURIComponent(projectId) +
      "/locations/global/publishers/google/models/gemini-3.8-flash-tts:generateContent";

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + accessToken,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [{
            text,
            speechMetadata: {
              style: "Speak in natural Brazilian Portuguese (pt-BR). Use an original, mature, low-register assistant voice: calm, confident, precise and composed, with clear diction, measured pace and short natural pauses. Sound like a polished futuristic AI assistant; do not imitate any actor or existing character performance."
            }
          }]
        }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: { voice: "Algenib" }
          }
        }
      }),
      signal: controller.signal
    });

    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const providerMessage = String(payload?.error?.message || "");
      console.error("[JARVIS TTS] Vertex AI request failed:", req.jarvisRequestId, upstream.status, providerMessage.slice(0, 240));
      const status = upstream.status === 429 ? 429 : (upstream.status === 401 || upstream.status === 403 ? 503 : 502);
      return res.status(status).json({
        ok: false,
        message: upstream.status === 429
          ? "O limite de uso da voz Gemini foi atingido. Tente novamente mais tarde."
          : upstream.status === 403
            ? "A credencial do Google Cloud não tem acesso ao Vertex AI ou a API não está habilitada."
            : "A voz brasileira do JARVIS está indisponível. Confira o projeto, a credencial e o acesso ao Gemini TTS."
      });
    }

    const audioPart = (payload?.candidates?.[0]?.content?.parts || [])
      .find(part => part?.inlineData?.data);
    const audioData = audioPart?.inlineData?.data;
    if (!audioData || typeof audioData !== "string") {
      console.error("[JARVIS TTS] No audio data returned:", req.jarvisRequestId);
      return res.status(502).json({ ok: false, message: "O Gemini não retornou o áudio desta resposta." });
    }

    const audio = Buffer.from(audioData, "base64");
    if (!audio.length || audio.length > 15 * 1024 * 1024) {
      return res.status(502).json({ ok: false, message: "O áudio gerado está vazio ou excede o limite permitido." });
    }

    res.setHeader("Content-Type", audioPart?.inlineData?.mimeType || "audio/wav");
    res.setHeader("Content-Length", String(audio.length));
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(audio);
  } catch (error) {
    const timedOut = error?.name === "AbortError";
    console.error("[JARVIS TTS] Request failed:", req.jarvisRequestId, error?.message || error);
    return res.status(502).json({
      ok: false,
      message: timedOut
        ? "A voz brasileira demorou demais para responder. Tente novamente."
        : "A voz avançada do Google Cloud não está configurada ou não conseguiu responder."
    });
  } finally {
    clearTimeout(timeout);
    activeAiRequests = Math.max(0, activeAiRequests - 1);
  }
});

app.get("/api/timers", (_req, res) => {
  res.json({ ok: true, timers: [], note: "Web timers are not synchronized in this safe web backend yet." });
});

app.post("/api/voice", (_req, res) => {
  res.json({ ok: true, reply: "Voice recognition runs in your browser when supported." });

});

registerGmailRoutes(app);


const CSS_ASSETS = ["jarvis-command-center","jarvis-velve","terranexus","jarvis-neon-nexus","jarvis-core-3d","jarvis-vision-intelligence","jarvis-vision-intelligence-enhancement"];
const SCRIPT_ASSETS = ["jarvis-popup-fix","jarvis-omni-skills","jarvis-advanced-modules","jarvis-power-modules","jarvis-share","jarvis-calling","jarvis-beacon","jarvis-universal-service-router","jarvis-camera-fix","jarvis-video-audio-fix","jarvis-github-access","jarvis-platform-search","jarvis-ui-patch","jarvis-clap-snap-wake","jarvis-hand-gestures","jarvis-web","jarvis-gmail-intelligence","jarvis-parallel-swarm","jarvis-advanced-capabilities","jarvis-youtube-upload","jarvis-music","jarvis-focus-detector","jarvis-superpowers","jarvis-velve-stability","velve-static-satellite-feed","velve-countries","jarvis-velve","jarvis-velve-fix","velve-satellite-upgrade","velve-voice-fix","terranexus","terranexus-ui-fix","jarvis-neon-nexus","jarvis-neon-nexus-launcher-fix","jarvis-neon-nexus-command-fix","jarvis-core-3d","jarvis-vision-intelligence","jarvis-vision-intelligence-enhancement","jarvis-ultron","jarvis-ultron-commands","jarvis-environment-shortcuts","jarvis-mission-control","ultron-world-feed-v2"];

app.get("/", async (_req, res, next) => {
  try {
    let html = await readFile(path.join(ROOT_DIR, "public", "index.html"), "utf8");
    const version = String(process.env.RENDER_GIT_COMMIT || "cloud").slice(0, 12);
    const css = CSS_ASSETS.map(name =>
      '<link rel="stylesheet" href="/' + name + '.css?v=' + version + '">'
    ).join("\n");
    const js = SCRIPT_ASSETS.map(name =>
      '<script src="/' + name + '.js?v=' + version + '"></script>'
    ).join("\n");

    html = html.replace(/<link[^>]+(?:jarvis-command-center|jarvis-velve|terranexus|jarvis-neon-nexus|jarvis-core-3d|jarvis-vision-intelligence|jarvis-vision-intelligence-enhancement)\.css[^>]*>\s*/gi, "");
    html = html.replace(/<script[^>]+(?:jarvis-popup-fix|jarvis-omni-skills|jarvis-advanced-modules|jarvis-power-modules|jarvis-share|jarvis-calling|jarvis-beacon|jarvis-universal-service-router|jarvis-camera-fix|jarvis-video-audio-fix|jarvis-github-access|jarvis-platform-search|jarvis-ui-patch|jarvis-clap-snap-wake|jarvis-hand-gestures|jarvis-web|jarvis-gmail-intelligence|jarvis-parallel-swarm|jarvis-advanced-capabilities|jarvis-youtube-upload|jarvis-music|jarvis-focus-detector|jarvis-superpowers|jarvis-velve-stability|velve-static-satellite-feed|velve-countries|jarvis-velve|jarvis-velve-fix|velve-satellite-upgrade|velve-voice-fix|terranexus|terranexus-ui-fix|jarvis-neon-nexus|jarvis-neon-nexus-launcher-fix|jarvis-neon-nexus-command-fix|jarvis-core-3d|jarvis-vision-intelligence|jarvis-vision-intelligence-enhancement|jarvis-ultron|jarvis-ultron-commands|jarvis-environment-shortcuts|jarvis-mission-control|ultron-world-feed-v2)\.js[^>]*><\/script>\s*/gi, "");
    html = html.replace("</head>", css + "\n</head>");
    html = html.replace("</body>", js + "\n</body>");

    const loginOverlay = `<style>
#jarvis-auth-overlay{position:fixed;inset:0;z-index:2147483647;display:none;align-items:center;justify-content:center;padding:22px;background:rgba(0,4,12,.94);backdrop-filter:blur(18px);font-family:Segoe UI,Arial,sans-serif;color:#d8fbff}
#jarvis-auth-card{width:min(92vw,420px);padding:28px;border:1px solid rgba(0,234,255,.55);border-radius:18px;background:linear-gradient(145deg,rgba(2,32,58,.98),rgba(0,9,20,.98));box-shadow:0 0 45px rgba(0,180,255,.18);text-align:center}
#jarvis-auth-card h2{letter-spacing:5px;margin:0 0 8px;font-size:21px}
#jarvis-auth-card p{color:#83b8c9;font-size:13px;line-height:1.5;margin:0 0 20px}
#jarvis-auth-card input{display:block;width:100%;padding:14px;border:1px solid rgba(0,234,255,.35);border-radius:9px;background:#020d1b;color:#fff;font-size:15px;outline:none}
#jarvis-auth-card button{width:100%;padding:13px;margin-top:12px;border:0;border-radius:9px;background:linear-gradient(90deg,#007caa,#00b9d5);color:#00121d;font-weight:700;letter-spacing:2px;cursor:pointer}
#jarvis-auth-error{min-height:20px;margin-top:10px;color:#ff9a9a;font-size:12px}
</style>
<div id="jarvis-auth-overlay" role="dialog" aria-modal="true" aria-labelledby="jarvis-auth-title">
  <form id="jarvis-auth-card">
    <h2 id="jarvis-auth-title">JARVIS</h2>
    <p>Acesso privado. Informe a senha para iniciar sua sessão.</p>
    <input id="jarvis-auth-password" type="password" autocomplete="current-password" placeholder="Sua senha de acesso" required>
    <button type="submit">ACESSAR SISTEMA</button>
    <div id="jarvis-auth-error" aria-live="polite"></div>
  </form>
</div>
<script>
(function(){
  var overlay=document.getElementById("jarvis-auth-overlay");
  var form=document.getElementById("jarvis-auth-card");
  var input=document.getElementById("jarvis-auth-password");
  var error=document.getElementById("jarvis-auth-error");
  if(!overlay||!form||!input)return;
  function show(){overlay.style.display="flex";setTimeout(function(){input.focus()},50);}
  fetch("/api/auth/status",{credentials:"same-origin",cache:"no-store"})
    .then(function(r){if(!r.ok)throw new Error("Não foi possível verificar a sessão.");return r.json()})
    .then(function(data){if(data.passwordRequired&&!data.authenticated)show();})
    .catch(function(){show();error.textContent="Falha ao verificar o acesso. Atualize a página e tente novamente.";});
  form.addEventListener("submit",function(e){
    e.preventDefault();error.textContent="";
    fetch("/api/auth/login",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:input.value})})
      .then(function(r){return r.json().then(function(data){return {ok:r.ok,data:data}})})
      .then(function(result){
        if(!result.ok)throw new Error(result.data.message||"Não foi possível entrar.");
        overlay.style.display="none";input.value="";location.reload();
      })
      .catch(function(err){error.textContent=err.message||"Falha no acesso.";input.select();});
  });
})();
</script>`;
    html = html.replace("</body>", loginOverlay + "\n</body>");
    res.type("html").send(html);
  } catch (error) {
    next(error);
  }
});

app.use(express.static(path.join(ROOT_DIR, "public"), { index: false }));
app.use(express.static(path.join(ROOT_DIR, "docs"), { index: false }));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`JARVIS web AI backend listening on port ${PORT} using ${JARVIS_MODEL}`);
});
