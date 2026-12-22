import test from "node:test";
import assert from "node:assert/strict";
import { requestOpenRouter } from "../ai-provider.js";

function fakeResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload
  };
}

test("OpenRouter uses the free model router by default and returns the response text", async () => {
  let request;
  const answer = await requestOpenRouter({
    apiKey: "test-key",
    command: "Olá, Jarvis",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return fakeResponse({ choices: [{ message: { content: "Olá! Estou funcionando." } }] });
    }
  });

  assert.equal(answer, "Olá! Estou funcionando.");
  assert.equal(request.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, "Bearer test-key");
  assert.equal(JSON.parse(request.options.body).model, "openrouter/free");
});

test("OpenRouter accepts structured text content", async () => {
  const answer = await requestOpenRouter({
    apiKey: "test-key",
    command: "Resuma",
    model: "openrouter/free",
    fetchImpl: async () => fakeResponse({
      choices: [{ message: { content: [{ type: "text", text: "Parte 1" }, { type: "text", text: "Parte 2" }] } }]
    })
  });
  assert.equal(answer, "Parte 1Parte 2");
});

test("OpenRouter rejects a missing key without making a network request", async () => {
  let called = false;
  await assert.rejects(
    () => requestOpenRouter({
      apiKey: "",
      command: "Teste",
      fetchImpl: async () => { called = true; return fakeResponse({}); }
    }),
    error => error.status === 503 && /OPENROUTER_API_KEY/.test(error.message)
  );
  assert.equal(called, false);
});

test("OpenRouter preserves upstream rate-limit status for fallback handling", async () => {
  await assert.rejects(
    () => requestOpenRouter({
      apiKey: "test-key",
      command: "Teste",
      fetchImpl: async () => fakeResponse({ error: { message: "Rate limit reached" } }, 429)
    }),
    error => error.status === 429 && /Rate limit reached/.test(error.message)
  );
});

test("OpenRouter rejects successful responses that contain no answer", async () => {
  await assert.rejects(
    () => requestOpenRouter({
      apiKey: "test-key",
      command: "Teste",
      fetchImpl: async () => fakeResponse({ choices: [{ message: { content: "" } }] })
    }),
    error => error.status === 502 && /empty response/.test(error.message)
  );
});
