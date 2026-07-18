<div align="center">

# PlayWithDocs

**Every PDF tool. One place. Just ask.**

30 PDF tools + an autonomous AI assistant that turns plain English into chained
tool workflows. No accounts, no logins, no billing. Free and open source.

</div>

---

## What it does

**30 tools**, grouped into Organize · Optimize · Edit · Security · Convert:

| | | | |
|---|---|---|---|
| Merge | Split | Organize pages | Rotate |
| Delete pages | Extract pages | Crop | Compress |
| Repair | OCR | PDF/A | Edit PDF (live editor) |
| Add page numbers | Watermark | Fill forms | Compare |
| Protect | Unlock | Sign | Redact |
| JPG→PDF | Scan→PDF | Word→PDF | Excel→PDF |
| PowerPoint→PDF | HTML→PDF | PDF→Word | PDF→Excel |
| PDF→PowerPoint | PDF→JPG | | |

**An AI assistant** (floating chat on every page). Attach files and say what you
want — it picks the tools, runs them in order, and hands you the results:

> *"Rotate every page 90° then add page numbers"* → runs Rotate, then Add Page Numbers on the result
> *"Convert this to Word and export every page as JPG"* → runs both
> *"Summarize this document"* · *"Compress to under 5 MB"* · *"Remove the password"*

## How it's built

The **executable tool registry** (`src/lib/tools/`) is the single source of
truth. Each tool is registered once with a name, a Zod parameter schema, and a
handler. Everything else is *derived* from it:

- the tool catalogue and pages (UI)
- the job queue's dispatch table (worker)
- the AI's function-calling schema — **only tools whose engine is installed are
  exposed to the model**, so it can never plan around a missing binary

Adding a 31st tool is one registry entry — no AI logic changes, no new routes.

**Graceful degradation:** tools needing external binaries (LibreOffice,
Ghostscript, Tesseract, qpdf) are auto-detected at boot. Missing one disables
exactly the tools that need it (shown in the UI, hidden from the AI) instead of
failing at runtime. The Docker image bundles all of them, so all 30 tools work.

## Stack

Next.js 15 · React 19 · TypeScript · Tailwind + shadcn/ui · Framer Motion ·
Zustand · Prisma + SQLite · pdf-lib · PDF.js · Sharp · a Node background worker ·
OpenRouter for the AI (any tool-calling model, chosen at runtime).

## Run locally

```bash
cp .env.example .env          # add OPENROUTER_API_KEY to enable the assistant
npm install
npm run db:push               # create the SQLite schema
npm run dev                   # web  → http://localhost:3000
npm run worker                # background job worker (separate terminal)
```

Without external binaries installed, **17 pure-JS tools work immediately**
(including PDF→Word and PDF→Excel); the other 13 show a "needs setup" note. To
get **all 30**, use Docker:

```bash
docker compose up --build     # bundles LibreOffice, Ghostscript, Tesseract, qpdf
```

## Deploy to Render

Render runs the `Dockerfile` directly (one service = web + worker + all
binaries). No docker-compose needed.

1. Push this repo to GitHub.
2. In Render: **New → Blueprint**, pick the repo (it reads `render.yaml`).
3. Set `OPENROUTER_API_KEY` when prompted. Done.

### Choosing a plan

The image bundles LibreOffice, Ghostscript, Tesseract and Chromium, so it is
large (~4 GB) and the heavy tools are memory-hungry — a LibreOffice conversion
or a Chromium render can each want 300–500 MB on its own.

| Plan | RAM | What to expect |
|---|---|---|
| **free** | 512 MB | Boots fine; the ~20 pure-JS tools work well. Office conversions, HTML→PDF and OCR on big files may be OOM-killed. Spins down after ~15 min idle, and the large image makes that first cold request slow. |
| **starter** | 512 MB | Same ceiling, but always on — no cold starts. |
| **standard** | 2 GB | Recommended if every tool must be reliable under real use. |

A silent failure with nothing in the logs is almost always the OOM killer —
that is the signal to move up a plan.

### Persistence

Without a disk, `/data` is ephemeral: the SQLite DB and uploads are wiped on
every deploy and restart. That is acceptable here — uploads auto-expire after
`FILE_RETENTION_HOURS` and there are no accounts to lose. To keep job history,
uncomment the `disk` block in `render.yaml` (requires a paid instance).

### Before you push

- **Never commit `.env`** — it is gitignored. Set secrets in Render's dashboard.
- If an API key has ever been pasted into a chat, an issue, or a commit, **rotate
  it** before deploying.

> **Note:** LibreOffice is memory-hungry. On Render's free 512 MB instance,
> keep `WORKER_CONCURRENCY=1` (the default in `render.yaml`); heavy Office
> conversions may still be tight on RAM.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `OPENROUTER_API_KEY` | — | Enables the AI assistant. Unset ⇒ assistant hidden, all tools still work. |
| `OPENROUTER_DEFAULT_MODEL` | `cohere/north-mini-code:free` | Default model. Never hardcoded — switchable at runtime in **Settings**. |
| `SESSION_SECRET` | — | Signs the anonymous session cookie (32-byte random). |
| `MAX_UPLOAD_MB` / `MAX_JOB_MB` | 100 / 300 | Upload limits. |
| `FILE_RETENTION_HOURS` | 24 | When uploads/results are swept. |
| `WORKER_CONCURRENCY` | 2 | Parallel jobs. |

See `.env.example` for the full list.

## Privacy

No accounts. Files are processed on your own server, scoped to an anonymous
session cookie, and deleted after 24 hours. Document text is sent to OpenRouter
**only** when you explicitly ask the assistant to read, summarize, or translate a
file. The 30 tools themselves run entirely locally and never call any AI.

## License

MIT. All branding, icons, copy, and layouts are original.
