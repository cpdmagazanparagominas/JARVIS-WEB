# JARVIS-WEB Security Review — Cloud Branch

**Scope:** Static review of the hosted branch `jarvis-ajustes-nuvem`. This is not a penetration test, a full dependency audit, or a certification. Live-provider and browser tests still require a deployed service and private credentials.

## Hosted backend protections added

### 1. Private application access

The hosted service now requires `JARVIS_ACCESS_PASSWORD` with at least 16 characters. It exposes login, logout, and session-status routes. Successful login issues an opaque server-side session token in a cookie marked `HttpOnly`, `Secure`, and `SameSite=Lax`, with a 12-hour lifetime.

The API command routes reject requests without a valid session. The status and login routes remain reachable so the browser can display and submit the login screen. The Gmail OAuth callback remains reachable for the provider redirect flow.

Sessions are kept in process memory. A service restart or redeploy invalidates existing sessions; the user must sign in again. This design is suitable for a first private deployment, not a multi-instance persistent identity system.

### 2. Provider credentials

`GEMINI_API_KEY`, `JARVIS_ACCESS_PASSWORD`, and `GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON` are configured as private Render environment variables with `sync: false`. Neither value belongs in frontend JavaScript, a URL, a committed YAML file, screenshots, or Git history.

A repository code search of the current branch found no matches for common Gemini API-key and OpenRouter-key prefixes. This does not scan every commit in repository history or external logs. If a credential was ever committed or shared, rotate it with its provider.

### 3. Request limits and input validation

The hosted backend keeps a 16 KB JSON body limit, 4,000-character command limit, 20-request-per-minute per-process limiter, and an eight-request concurrency cap for AI calls. It adds request IDs and avoids returning raw provider error details to the browser.

The current rate limiter is process-local: it resets on restart and does not coordinate multiple service instances. Configure provider quota limits and usage alerts; consider a shared gateway/rate-limit store before broad public access.

### 4. CORS and origin handling

The service checks browser Origin headers against the configured allowlist and the Render-provided external URL. Requests with no Origin header are still allowed through the CORS layer, so CORS is not authentication. The application session is the access control for API routes.


### 5. Google Cloud TTS credentials

The optional high-quality Brazilian voice uses Vertex AI Gemini 3.8 Flash TTS, not the Gemini Interactions API. It authenticates from the backend with a dedicated Google Cloud service-account JSON key and a short-lived OAuth access token. The JSON key is read only from the private `GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON` variable. It is never returned to the browser or included in repository files.

The service account should receive only the `roles/aiplatform.user` role in the dedicated project, and the Vertex AI API and billing must be configured for that project. The Google Cloud key JSON is a powerful secret: rotate it if exposed, keep audit/usage alerts enabled, and do not store it in GitHub.

The browser falls back to the locally available Portuguese voice if the optional Cloud TTS credentials are not configured or the provider is unavailable.

## Existing local-backend warning

### 5. Local command execution remains separate

The original `server.js` imports shell execution functionality for local-machine features. It is not used by the hosted deployment, which starts `web-server.js`. Do not expose the local backend to the public internet or change its bind address without a separate threat review and command allowlist.

The hosted web version does not run commands on a visitor's computer, open their local apps, or inspect local files.

## Remaining limitations and verification

### 6. Browser permissions and privacy

Camera, microphone, and notifications depend on explicit browser permissions and browser compatibility. Use those features only when needed and review permission prompts.

### 7. Tests

The cloud branch adds regression tests for access control, the original HUD asset loading, same-origin API selection, private Render settings, and deployment documentation. The Render build command runs `npm ci`, `npm test`, and JavaScript syntax checks before starting the service.

Passing these tests does not prove the live Gemini key works. After deployment, test a login, a normal AI prompt, an incorrect password, and a direct unauthenticated API request. Confirm that a valid key has model access and available quota.

### 8. Optional integrations

Gmail and BharatCode remain optional integrations. They require separate credentials and provider setup; the Gemini configuration alone does not activate them.

## Deployment checklist

1. Set a private `GEMINI_API_KEY` in the Render dashboard.
2. Set a unique `JARVIS_ACCESS_PASSWORD` with at least 16 characters.
3. Keep the app on HTTPS and enable provider quota monitoring.
4. Confirm the Render build passes all tests and syntax checks.
5. Verify login, chat, logout/re-login, and unauthorized API rejection.
6. Review provider logs and costs before sharing the address with others.
