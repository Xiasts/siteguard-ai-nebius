# SiteGuard AI — Construction Site Safety Inspection Assistant

**Live demo:** https://topo.evv.me

SiteGuard AI （筑盾智巡） inspects construction-site photos with a vision LLM and
produces a standards-referenced hazard report: detected hazards are listed up
front (hazard summary), each finding is matched to the relevant Chinese
construction-safety standard clause, and the app can draft a rectification
notice. A built-in demo scenario is shown by default and clearly labeled as a
demo; uploading your own photo runs a real inspection.

## Model providers

The app has no backend and ships with **no API key**. The user picks a
provider in the in-app model-settings dialog (top-right), pastes their own
key, and the key is stored only in the browser's `localStorage`. All calls are
OpenAI-compatible `POST /chat/completions` requests (photos are sent as
`image_url` data URIs).

| Provider | Base URL | Default vision model | Default text model |
| --- | --- | --- | --- |
| **Nebius Token Factory** | `https://api.tokenfactory.nebius.com/v1` | `moonshotai/Kimi-K2.6` (multimodal) | `Qwen/Qwen3-235B-A22B-Instruct-2507` |
| Zhipu BigModel (default) | `https://open.bigmodel.cn/api/paas/v4` | `glm-4.6v` | `glm-4.5-air` |
| Alibaba Bailian / any OpenAI-compatible endpoint | user-configured | user-configured | user-configured |

Model names are editable in the settings dialog, so any Token Factory model
ID (`org/model` form) can be used.

### Where Nebius Token Factory is used

- `src/utils/aiClient.ts` — `NEBIUS_TOKEN_FACTORY` holds the Token Factory
  base URL and default models; `isNebiusEndpoint()` / `resolveChatEndpoint()`
  route Nebius calls to the same-origin proxy path
  `/api/nebius/v1/chat/completions`, which forwards to
  `https://api.tokenfactory.nebius.com/v1/chat/completions` with
  `Authorization: Bearer <user key>`. The vision inspection, standards Q&A,
  rectification-notice drafting, and connection test all share this path.
- `src/components/AiConfigModal.tsx` — the "Nebius Token Factory" provider
  preset in the model-settings dialog.
- `netlify.toml` / `vercel.json` / `vite.config.ts` — the `/api/nebius/*`
  same-origin proxy rules that avoid browser CORS restrictions.

Get a Token Factory key at https://tokenfactory.nebius.com , then open the
live site, click the model-settings button, choose **Nebius Token Factory**,
paste the key, and upload a site photo.

### Model selection via `NEBIUS_MODEL_ID`

The default Nebius vision model is selected at build/deploy time through the
**`NEBIUS_MODEL_ID`** environment variable (e.g. in Netlify: Site settings →
Environment variables → `NEBIUS_MODEL_ID=moonshotai/Kimi-K2.6`, then redeploy;
see the commented `[build.environment]` example in `netlify.toml`). Vite only
exposes `VITE_`-prefixed variables to client code, so `vite.config.ts` reads
`NEBIUS_MODEL_ID` (taking precedence) or `VITE_NEBIUS_MODEL_ID` at build time
and injects it as a constant consumed by `NEBIUS_TOKEN_FACTORY.visionModel`
in `src/utils/aiClient.ts`. Unset, it defaults to `moonshotai/Kimi-K2.6`.
Users can still override the model name in the in-app settings dialog.

### Usage / timing evidence

Every real model call records the provider-reported `usage`
(`prompt_tokens` / `completion_tokens` / `total_tokens`), the actual model id
from the response, and wall-clock latency (`ModelUsage` in `src/types.ts`,
populated in `src/utils/aiClient.ts`). The inspection report displays one
evidence line — model · provider · latency · token usage — under the report
summary. Demo mode is labeled as having no real model call or token
consumption, and consistency-cache hits are marked as such.

## Develop

```bash
npm install
npm run dev     # Vite dev server (includes /api/bigmodel and /api/nebius proxies)
npm run build   # tsc + vite build -> dist/
```

## Deploy

Static SPA; `netlify.toml` (build `npm run build`, publish `dist`) and
`vercel.json` both define the model-API proxy rewrites plus the SPA fallback.
Keys stay in each user's browser; the only optional environment variable is
`NEBIUS_MODEL_ID` (see above).
