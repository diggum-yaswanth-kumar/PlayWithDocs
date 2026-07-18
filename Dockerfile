# syntax=docker/dockerfile:1
# ---------------------------------------------------------------------------
# PlayWithDocs — production image.
#
# A single image that runs BOTH the Next.js web server and the background job
# worker, and bundles every external binary the tools need (LibreOffice,
# Ghostscript, Tesseract OCR, qpdf). This is what makes all 30 tools work —
# on Render, deploy it as one "Web Service → Docker". No docker-compose needed.
# ---------------------------------------------------------------------------

FROM node:20-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1

# --- External tool binaries -------------------------------------------------
# libreoffice   → Word/Excel/PPT ⇄ PDF          ghostscript → compress, PDF/A, rasterize, PDF→JPG
# tesseract-ocr → OCR (with common languages)   qpdf        → password protect / unlock
# chromium      → HTML → PDF (LibreOffice has no modern CSS/JS, so pages came
#                 out unstyled; only a real browser renders them correctly)
# icc-profiles  → sRGB profile for the PDF/A output intent, without which the
#                 output fails validation despite claiming conformance
RUN apt-get update && apt-get install -y --no-install-recommends \
      libreoffice-writer libreoffice-calc libreoffice-impress libreoffice-draw \
      ghostscript \
      qpdf \
      chromium \
      icc-profiles-free \
      tesseract-ocr \
      tesseract-ocr-eng tesseract-ocr-fra tesseract-ocr-deu tesseract-ocr-spa \
      tesseract-ocr-ita tesseract-ocr-por tesseract-ocr-hin tesseract-ocr-ara \
      tesseract-ocr-chi-sim \
      fonts-liberation fonts-dejavu fonts-noto-cjk fonts-noto-color-emoji \
      libreoffice-java-common default-jre-headless \
    && rm -rf /var/lib/apt/lists/*

# --- Dependencies (cached layer) --------------------------------------------
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: skip the `postinstall: prisma generate` hook here — the
# schema isn't copied into this layer yet. Prisma is generated in the build
# stage, which has the full source. (sharp uses prebuilt binaries, no build.)
RUN npm ci --ignore-scripts

# --- Build ------------------------------------------------------------------
FROM base AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build

# --- Runtime ----------------------------------------------------------------
FROM base AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV STORAGE_DIR=/data/uploads
ENV DATABASE_URL=file:/data/playwithdocs.db

# Bring the built app + all deps (the worker runs from source via tsx).
COPY --from=build /app ./

# Persist DB + uploads to /data (mount a Render disk here for persistence;
# without one it is ephemeral, which is fine — files auto-expire anyway).
RUN mkdir -p /data/uploads

# LibreOffice needs a writable HOME for its per-user profile.
ENV HOME=/tmp

EXPOSE 3000
CMD ["bash", "docker/start.sh"]
