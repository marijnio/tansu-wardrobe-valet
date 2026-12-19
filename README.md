# Tansu (箪笥) — Custom AI Wardrobe Valet

A private, single-container capsule wardrobe manager. Instead of a generic assistant, **Tansu** is staffed by a quartet of manga-styled, fabric-named wardrobe valets (**Chino**, **Linen**, **Poplin**, and **Mohair**) defined in [`config/valets.json`](config/valets.json).

<p align="center">
  <img src="docs/images/daily-pull-chino.png" alt="Tansu Today's Pull featuring Chino and weather-aware outfit recommendations" width="100%" />
</p>

---

## Meet Your Valets

Each valet brings a distinct aesthetic lens, voice, microcopy, and UI theme palette (`bg`, `surface`, `ink`, `accent`):

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/valet-chino-full.webp" alt="Chino — Street, Workwear & Utilitarian Valet" width="200" />
      <br />
      <strong>Chino</strong>
      <br />
      <em>Street, Workwear &amp; Utilitarian</em>
      <br />
      <sub>Stoic, dry, proportion-focused craftsman. Prioritizes boxy tees, cropped jackets, raw denim, wide trousers, and durable fabrics.</sub>
      <br />
      <code>#F4F3EF</code> · <code>#EAE8E1</code> · <code>#C83E2B</code>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/valet-linen-full.webp" alt="Linen — Cozy Earth-Tone Minimalist Valet" width="200" />
      <br />
      <strong>Linen</strong>
      <br />
      <em>Cozy Earth-Tone Minimalist</em>
      <br />
      <sub>Warm, unhurried, tactile minimalist. Prioritizes tonal monochrome layering, relaxed knitwear, soft neutrals, and effortless drape.</sub>
      <br />
      <code>#F6F2EB</code> · <code>#EBE3D5</code> · <code>#C97A4B</code>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="client/public/assets/valets/poplin/default.webp" alt="Poplin — Tailored Precision & Quiet Polish Valet" width="200" />
      <br />
      <strong>Poplin</strong>
      <br />
      <em>Tailored Precision &amp; Quiet Polish</em>
      <br />
      <sub>Sharp, dry-witted sartorialist. Prioritizes crisp shirts, structured coats and blazers, clean trouser lines, and refined footwear.</sub>
      <br />
      <code>#F2F4F7</code> · <code>#E4E8EE</code> · <code>#244A73</code>
    </td>
    <td align="center" width="50%">
      <img src="client/public/assets/valets/mohair/default.webp" alt="Mohair — Playful Contrast & Creative Remix Valet" width="200" />
      <br />
      <strong>Mohair</strong>
      <br />
      <em>Playful Contrast &amp; Creative Remix</em>
      <br />
      <sub>Lively, observant creative director. Prioritizes high-low pairings, texture and color contrast, and spotlighting under-worn pieces.</sub>
      <br />
      <code>#F6F3F6</code> · <code>#EBE4EC</code> · <code>#7A3B69</code>
    </td>
  </tr>
</table>

### Dynamic Valet Reactions

Valet portraits shift automatically with context—reacting to rainy forecasts, overflowing laundry baskets, outfit approvals, and purchase checks:

<table>
  <tr>
    <td align="center"><img src="client/public/assets/valets/chino/weather_rain.webp" alt="Chino in rainy weather" width="135" /><br /><sub><strong>Chino</strong> · Rainy forecast</sub></td>
    <td align="center"><img src="client/public/assets/valets/chino/laundry_alert.webp" alt="Chino laundry alert" width="135" /><br /><sub><strong>Chino</strong> · Laundry alert</sub></td>
    <td align="center"><img src="client/public/assets/valets/chino/approved.webp" alt="Chino approved look" width="135" /><br /><sub><strong>Chino</strong> · Approved</sub></td>
    <td align="center"><img src="client/public/assets/valets/chino/judging.webp" alt="Chino evaluating a piece" width="135" /><br /><sub><strong>Chino</strong> · Reviewing</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="client/public/assets/valets/linen/weather_rain.webp" alt="Linen in rainy weather" width="135" /><br /><sub><strong>Linen</strong> · Rainy forecast</sub></td>
    <td align="center"><img src="client/public/assets/valets/linen/laundry_alert.webp" alt="Linen laundry alert" width="135" /><br /><sub><strong>Linen</strong> · Laundry alert</sub></td>
    <td align="center"><img src="client/public/assets/valets/linen/approved.webp" alt="Linen approved look" width="135" /><br /><sub><strong>Linen</strong> · Approved</sub></td>
    <td align="center"><img src="client/public/assets/valets/linen/judging.webp" alt="Linen evaluating a piece" width="135" /><br /><sub><strong>Linen</strong> · Reviewing</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="client/public/assets/valets/poplin/weather_rain.webp" alt="Poplin in rainy weather" width="135" /><br /><sub><strong>Poplin</strong> · Rainy forecast</sub></td>
    <td align="center"><img src="client/public/assets/valets/poplin/laundry_alert.webp" alt="Poplin laundry alert" width="135" /><br /><sub><strong>Poplin</strong> · Laundry alert</sub></td>
    <td align="center"><img src="client/public/assets/valets/poplin/approved.webp" alt="Poplin approved look" width="135" /><br /><sub><strong>Poplin</strong> · Approved</sub></td>
    <td align="center"><img src="client/public/assets/valets/poplin/judging.webp" alt="Poplin evaluating a piece" width="135" /><br /><sub><strong>Poplin</strong> · Reviewing</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="client/public/assets/valets/mohair/weather_rain.webp" alt="Mohair in rainy weather" width="135" /><br /><sub><strong>Mohair</strong> · Rainy forecast</sub></td>
    <td align="center"><img src="client/public/assets/valets/mohair/laundry_alert.webp" alt="Mohair laundry alert" width="135" /><br /><sub><strong>Mohair</strong> · Laundry alert</sub></td>
    <td align="center"><img src="client/public/assets/valets/mohair/approved.webp" alt="Mohair approved look" width="135" /><br /><sub><strong>Mohair</strong> · Approved</sub></td>
    <td align="center"><img src="client/public/assets/valets/mohair/judging.webp" alt="Mohair evaluating a piece" width="135" /><br /><sub><strong>Mohair</strong> · Reviewing</sub></td>
  </tr>
</table>

---

## App Tour

### The Closet Ledger

Browse and filter your entire wardrobe by category or care status (`Ready to wear`, `Needs refreshing`, `In laundry`). Photos are locally optimized to WebP via `sharp`, and adding pieces supports file upload, drag-and-drop, and clipboard image paste (`⌘V` / `Ctrl+V`).

<p align="center">
  <img src="docs/images/closet-ledger.png" alt="Closet Ledger grid showing garment cards and care status" width="100%" />
</p>

### Valet Drawer — Chat, Gap Analysis, Packing & Buy Check

Slide open the drawer from anywhere to consult your active valet—grounded strictly in your logged database:

- **Chat & Gap Analysis:** Ask styling, fabric care, or wardrobe-expansion questions. Your valet clearly separates pieces you already own (linked as status chips) from concrete gap-filling suggestions.
- **Packing Mode:** Build minimal, multi-combination capsule packing lists calibrated to your destination's Open-Meteo forecast with interactive check-off tracking.
- **Buy Check?:** Screen a prospective purchase against existing inventory (`Skip — duplicate`, `Consider carefully`, or `Genuine gap`).

<p align="center">
  <img src="docs/images/valet-drawer-chat.png" alt="Valet Drawer showing Chino wardrobe gap analysis with referenced garment chips" width="100%" />
</p>

### Laundry & Care

Manage two lightweight care queues without tedious wear counting: move unavailable items **In laundry**, or mark items **Needs refreshing** (e.g. steaming or airing out) while keeping them available to wear right away.

<p align="center">
  <img src="docs/images/care-rotation.png" alt="Garment care view with in-laundry and needs-refreshing queues" width="100%" />
</p>

### Valet Staff Tuning, Theme Swapping & Settings

Set your primary valet, temporarily **Call In** another valet for a specific occasion (dynamically swapping palette colors, microcopy, avatar panels, and LLM persona), or **Tune** custom styling direction notes per valet. Includes Open-Meteo city search, live LLM connection testing, sample capsule seeding, and full JSON + photo backup/restore.

<p align="center">
  <img src="docs/images/settings-valets-linen.png" alt="Settings page with Linen active theme, valet tuning controls, weather rules, and backup options" width="100%" />
</p>

---

## Features

- **Today's Pull (AI or Local Rules):** Fetches local weather via Open-Meteo (no API key needed), supports 5 occasion presets (`Everyday`, `Dinner / Date`, `Meeting / Office`, `Rainy Commute`, `Gym / Errands`), caches pulls per day/valet/occasion, and asks for confirmation before spending AI tokens (`Confirm & generate with AI` vs. `Use local rules (0 tokens)`).
- **The Closet Ledger:** Grid wardrobe catalog with local WebP photo optimization (`sharp`), drag-and-drop and clipboard-paste photo upload, silhouette/fabric/warmth/weather-sensitivity metadata, color swatches, and quick care status toggling (`ready` / `needs_refresh` / `in_laundry`).
- **Laundry & Care:** Separates unavailable pieces (**In laundry**) from garments that just need steaming or airing out (**Needs refreshing** — still viable to wear right away) with one-tap updates.
- **Valet Drawer (Chat, Packing Mode, Buy Check):**
  - Grounded chat & wardrobe gap analysis with referenced owned garment chips.
  - **Packing Mode:** Destination-forecast capsule lists with interactive checklist state.
  - **Purchase Check (`Buy check?`):** Duplicate and gap evaluation before buying new pieces.
- **Valet Call-Ins & Direction Tuning:** Pick a primary valet in Onboarding or Settings, temporarily **Call In** another valet for an occasion, bench valets you rarely use, or add persistent custom styling direction notes (with quick inspiration chips) per valet.
- **Wardrobe Backup & Restore:** Export and import portable JSON wardrobe backups (optionally embedding garment photos) with merge or replace modes, plus a 13-piece sample capsule seeder.

---

## Architecture

- **Frontend:** Vite + React 19 + TypeScript + Tailwind CSS v4 (`client/`)
- **Backend:** Node.js (`>=22.13`, Docker `node:24-slim`) + Hono + TypeScript (`server/`), with native `.env` loading (`process.loadEnvFile`)
- **Shared Types & Schemas:** Zod schemas & TypeScript contracts (`shared/`)
- **Database:** Built-in `node:sqlite` (WAL mode, single file at `/data/tansu.db`)
- **Persistence:** `/data/tansu.db`, `/data/uploads/` (WebP garment photos & thumbnails), `/data/valets/` (optional custom avatar drop-ins)

---

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

- Frontend dev server: `http://localhost:5173` (proxies `/api` to `:3000`)
- Backend API server: `http://localhost:3000` (loads `.env` automatically from the repository root)

Production build & run:

```bash
npm run typecheck
npm run build
npm start
```

---

## Synology NAS (Container Manager) Deployment

Tansu publishes a prebuilt multi-arch (`linux/amd64` and `linux/arm64`) image to GitHub Container Registry (`ghcr.io/marijnio/tansu-wardrobe-valet`), so you only need [`docker-compose.yml`](docker-compose.yml) and `.env` on your NAS—no source copy or NAS build required:

1. Create a folder on your NAS (e.g., `/volume1/docker/tansu`) containing [`docker-compose.yml`](docker-compose.yml) and a `.env` file (based on [`.env.example`](.env.example)):
   ```env
   # Optional: pin a release tag instead of latest (e.g., v1.0.0)
   TANSU_TAG=latest

   AUTH_MODE=password
   APP_PASSWORD=your-strong-password
   LLM_PROVIDER=gemini
   LLM_API_KEY=your-api-key
   LLM_MODEL=gemini-4-helium
   ```
2. In Synology **Container Manager → Project → Create**, select `/volume1/docker/tansu` so it reads [`docker-compose.yml`](docker-compose.yml), then start the project.
3. Access Tansu at `http://<nas-ip>:3000` or point your reverse proxy at port `3000`.
4. **Updating later:** Run `docker compose pull && docker compose up -d` over SSH (or update/rebuild the project in Container Manager) to pull the newest image.

> **GHCR visibility note:** If the package is private in GitHub Packages, either switch its visibility to **Public** in GitHub → Packages → Package settings, or run `docker login ghcr.io -u <github-username>` on your NAS using a Personal Access Token with `read:packages`.
>
> **Building locally from source (optional):** Run `docker build -t tansu .` or uncomment the `build:` section in [`docker-compose.yml`](docker-compose.yml).

> **No LLM key yet?** Leave `LLM_API_KEY` blank. Tansu automatically runs a deterministic weather + care rule engine so Daily Pull, Packing Mode, Purchase Check, and grounded chat work out of the box with zero token spend.

---

## LLM Provider Configuration

| `LLM_PROVIDER` | Default `LLM_MODEL` | Notes |
| :--- | :--- | :--- |
| `openai` | `gpt-4o-mini` | Set `LLM_API_KEY` |
| `gemini` | `gemini-4-helium` | Uses Google's OpenAI-compatible endpoint; set `LLM_API_KEY` (supports `gemini-4-neon` on paid-tier keys) |
| `anthropic` | `claude-3-5-haiku-latest` | Native Anthropic Messages API; set `LLM_API_KEY` |
| `ollama` | `llama3.1` | Set `LLM_BASE_URL=http://host.docker.internal:11434/v1` (or LAN IP) |
| `openai-compatible` | `gpt-4o-mini` | Set `LLM_BASE_URL` and optional `LLM_API_KEY` |

### Using Gemini 4 Neon (`gemini-4-neon`)

- **Single-provider or hybrid setup**: Set `LLM_PROVIDER=gemini` with `LLM_API_KEY`, or keep another primary provider (`openai`, `anthropic`, `ollama`) and add `GEMINI_API_KEY` (and optional `GEMINI_BASE_URL`) in `.env` so both standard models and **Gemini 4 Neon** are available side by side. Note that `gemini-4-neon` requires a **paid-tier Gemini API key**.
- **Settings controls**: Under **Settings → AI backend**, choose the app-wide default model (`Environment default` vs `✦ Gemini 4 Neon`), configure **Gemini 4 Neon thinking depth** (`Low`, `Medium` default, or `High`), and test connectivity against either configuration.
- **Per-chat and per-request switching**: When a Gemini API key is configured, an inline `Standard` vs `✦ Neon` toggle appears across **Valet Chat**, **Packing**, **Buy check?**, **Today’s pull**, and **Garment URL autofill / Draft with AI**. Temperature is automatically omitted on Gemini 4 requests per Gemini 4 API requirements.

---

## Custom Valet Illustrations

Bundled WebP illustrations live under `client/public/assets/valets/{id}/{state}.webp` across reaction states (`default`, `weather_rain`, `laundry_alert`, `approved`, `judging`), automatically falling back to `default` when a state image isn't present.

To drop in custom portraits without rebuilding the container, place them on your persistent `/data` volume:

```text
/data/valets/
  chino/
    default.png
    weather_rain.png
    laundry_alert.png
    approved.png
    judging.png
```

Tansu checks `/data/valets/{id}/{state}.{png,webp,jpg,jpeg,svg}` first and falls back to the bundled WebP illustrations automatically.
