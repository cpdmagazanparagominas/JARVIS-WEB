import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("cloud backend requires a private password and protects API routes", async () => {
  const backend = await read("web-server.js");
  assert.match(backend, /JARVIS_ACCESS_PASSWORD/);
  assert.match(backend, /JARVIS_ACCESS_PASSWORD\.length < 16/);
  assert.match(backend, /\/api\/auth\/login/);
  assert.match(backend, /HttpOnly; SameSite=Lax; Max-Age=/);
  assert.match(backend, /if \(!isAuthenticated\(req\)\)/);
  assert.match(backend, /timingSafeEqual/);
});

test("cloud backend serves the original HUD and its existing modules", async () => {
  const backend = await read("web-server.js");
  const html = await read("public/index.html");
  const bridge = await read("docs/jarvis-web.js");
  assert.match(backend, /readFile\(path\.join\(ROOT_DIR, "public", "index\.html"\)/);
  assert.match(backend, /const SCRIPT_ASSETS =/);
  assert.match(backend, /jarvis-ultron/);
  assert.match(backend, /express\.static\(path\.join\(ROOT_DIR, "docs"\)/);
  assert.match(html, /<html lang="pt-BR">/);
  assert.match(bridge, /isHostedOnRender \? location\.origin/);
});

test("Render Blueprint targets our JARVIS branch and keeps secrets private", async () => {
  const blueprint = await read("render.yaml");
  assert.match(blueprint, /name: jarvis-nossa-ia/);
  assert.match(blueprint, /branch: jarvis-ajustes-nuvem/);
  assert.match(blueprint, /key: GEMINI_API_KEY\s+sync: false/);
  assert.match(blueprint, /key: JARVIS_ACCESS_PASSWORD\s+sync: false/);
  assert.match(blueprint, /key: GEMINI_MODEL\s+value: gemini-3\.8-flash/);
  assert.match(blueprint, /key: GEMINI_FALLBACK_MODEL\s+value: gemini-3\.5-flash-lite/);
  assert.doesNotMatch(blueprint, /AIza[0-9A-Za-z_-]{20,}/);
});

test("deployment instructions explain cloud-only launch and no local installation", async () => {
  const guide = await read("WEB_DEPLOYMENT.md");
  assert.match(guide, /Configurar o JARVIS no Render/);
  assert.match(guide, /dashboard\.render\.com\/blueprint\/new/);
  assert.match(guide, /JARVIS_ACCESS_PASSWORD/);
  assert.match(guide, /GEMINI_API_KEY/);
  assert.match(guide, /não precisa instalar|não precisa instalar/i);
  assert.match(guide, /jarvis-ajustes-nuvem/);
});


test("Brazilian JARVIS voice uses authenticated Vertex AI GenerateContent", async () => {
  const backend = await read("web-server.js");
  const bridge = await read("docs/jarvis-web.js");
  const blueprint = await read("render.yaml");
  const html = await read("public/index.html");
  assert.match(backend, /app\.post\("\/api\/speech"/);
  assert.match(backend, /aiplatform\.googleapis\.com\/v1\/projects/);
  assert.match(backend, /gemini-3\.8-flash-tts:generateContent/);
  assert.match(backend, /Authorization": "Bearer "/);
  assert.match(backend, /GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON/);
  assert.match(backend, /createSign\("RSA-SHA256"\)/);
  assert.match(backend, /voice: "Algenib"/);
  assert.match(backend, /responseModalities: \["AUDIO"\]/);
  assert.match(backend, /inlineData\?\.data/);
  assert.doesNotMatch(backend, /generativelanguage\.googleapis\.com\/v1beta\/interactions/);
  assert.match(backend, /GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON/);
  assert.match(await read("WEB_DEPLOYMENT.md"), /GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON/);
  assert.doesNotMatch(blueprint, /key: GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON/);
  assert.match(bridge, /API_BASE \+ "\/api\/speech"/);
  assert.match(bridge, /credentials: "include"/);
  assert.match(bridge, /pt-BR/);
  assert.match(bridge, /__jarvisCloudVoiceStop/);
  assert.match(html, /current\.lang = "pt-BR"/);
  assert.match(html, /u\.lang\s+= "pt-BR"/);
});
