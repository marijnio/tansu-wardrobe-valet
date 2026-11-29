# Tansu (箪笥) — Self-Hosted AI Wardrobe Valet

A private, single-container capsule wardrobe manager built for self-hosting (e.g., Synology NAS Container Manager). Instead of a generic assistant, **Tansu** is staffed by a data-driven cast of six manga-styled, fabric-named wardrobe valets (**Chino**, **Rayon**, **Nylon**, **Linen**, **Serge**, **Poplin**) defined in [`config/valets.json`](config/valets.json).

---

## Features

- **The Daily Pull:** Fetches local weather via Open-Meteo (no API key needed) and curates 1–3 complete outfits using *only* clean items from your logged closet, with one-tap **"Wear This"** logging.
- **The Closet Ledger:** Grid wardrobe catalog with local WebP photo optimization (`sharp`), silhouette/fabric/warmth metadata, color swatches, wear counts, and `clean` / `needs_wash` status.
- **Rotation, Laundry & Care:** Flags overworn garments so fabrics can rest, tracks laundry cycles, rescues dust-collecting pieces, and logs full outfit history.
- **Valet Drawer (Chat, Packing Mode, Purchase Check):**
  - Grounded chat with your active valet.
  - **Packing Mode:** Minimal, multi-combination capsule lists calibrated to destination forecasts.
  - **Purchase Check:** Checks existing inventory to flag redundant buys or confirm real gaps.
- **Valet Selection & Occasion Call-Ins:** Pick a Primary Valet in Onboarding/Settings, or temporarily **Call In** another valet (e.g. **Serge** for a dinner or wedding) — dynamically swapping theme colors, microcopy, avatar panels, and LLM persona.

---

## Architecture

- **Frontend:** Vite + React 19 + TypeScript + Tailwind CSS v4 (`client/`)
- **Backend:** Node.js (`>=22.13`, Docker `node:24-slim`) + Hono + TypeScript (`server/`)
- **Database:** Built-in `node:sqlite` (WAL mode, single file at `/data/tansu.db`)
- **Persistence:** `/data/tansu.db`, `/data/uploads/` (garment photos), `/data/valets/` (optional custom avatar drop-ins)

---

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

- Frontend dev server: `http://localhost:5173` (proxies `/api` to `:3000`)
- Backend API server: `http://localhost:3000`

Production build & run:

```bash
npm run typecheck
npm run build
npm start
```

---

## Synology NAS (Container Manager) Deployment

1. Copy the repository (or `Dockerfile`, `docker-compose.yml`, and source) to your NAS shared folder (e.g., `/volume1/docker/tansu`).
2. Create a `.env` file alongside `docker-compose.yml` (based on `.env.example`):
   ```env
   AUTH_MODE=password
   APP_PASSWORD=your-strong-password
   LLM_PROVIDER=gemini
   LLM_API_KEY=your-api-key
   LLM_MODEL=gemini-2.5-flash
   ```
3. In Synology **Container Manager → Project → Create**, select the folder containing `docker-compose.yml` and build/start the project.
4. Access Tansu at `http://<nas-ip>:3000` or point your reverse proxy at port `3000`.

> **No LLM key yet?** Leave `LLM_API_KEY` blank. Tansu automatically runs a deterministic weather + rotation rule engine so Daily Pull, Packing Mode, and Purchase Check work out of the box.

---

## LLM Provider Configuration

| `LLM_PROVIDER` | Default `LLM_MODEL` | Notes |
| :--- | :--- | :--- |
| `openai` | `gpt-4o-mini` | Set `LLM_API_KEY` |
| `gemini` | `gemini-2.5-flash` | Uses Google's OpenAI-compatible endpoint; set `LLM_API_KEY` |
| `anthropic` | `claude-3-5-haiku-latest` | Native Anthropic Messages API; set `LLM_API_KEY` |
| `ollama` | `llama3.1` | Set `LLM_BASE_URL=http://host.docker.internal:11434/v1` (or LAN IP) |
| `openai-compatible` | `gpt-4o-mini` | Set `LLM_BASE_URL` and optional `LLM_API_KEY` |

---

## Custom Manga Valet Illustrations

Bundled SVG placeholders live under `client/public/assets/valets/{id}/{state}.svg` for all 5 states (`default`, `weather_rain`, `laundry_alert`, `approved`, `judging`).

To drop in custom Gemini-generated PNG/WebP portraits without rebuilding the container, place them on your persistent `/data` volume:

```text
/data/valets/
  chino/
    default.png
    weather_rain.png
    laundry_alert.png
    approved.png
    judging.png
```

Tansu checks `/data/valets/{id}/{state}.{png,webp,jpg,svg}` first and falls back to the bundled SVGs automatically.
