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

## Develop

```bash
npm install
npm run dev     # Vite dev server (includes /api/bigmodel and /api/nebius proxies)
npm run build   # tsc + vite build -> dist/
```

## Deploy

Static SPA; `netlify.toml` (build `npm run build`, publish `dist`) and
`vercel.json` both define the model-API proxy rewrites plus the SPA fallback.
No environment variables are required — keys stay in each user's browser.
