# ---- Build stage ----
FROM node:20-slim AS build

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/
RUN npx tsc

# ---- Runtime stage ----
FROM node:20-slim

# Install Chromium shared library dependencies (required for Puppeteer's bundled Chromium).
# We do NOT install the system 'chromium' package — instead we let Puppeteer download
# its own compatible version, avoiding DevTools protocol version mismatches that cause
# "Target closed" crashes on Cloud Run.
RUN apt-get update && apt-get install -y --no-install-recommends \
    fonts-ipafont-gothic fonts-wqy-zenhei fonts-thai-tlwg fonts-kacst fonts-freefont-ttf \
    libxss1 libx11-xcb1 libxcomposite1 libxcursor1 libxdamage1 libxfixes3 \
    libxi6 libxrandr2 libxrender1 libxtst6 libnss3 libatk1.0-0 libatk-bridge2.0-0 \
    libcups2 libdrm2 libgbm1 libpango-1.0-0 libpangocairo-1.0-0 libasound2 \
    libxkbcommon0 libvulkan1 libxdamage1 \
    ca-certificates wget gnupg \
    && rm -rf /var/lib/apt/lists/*

# Let Puppeteer download its own compatible Chromium (no version mismatch)
# Do NOT set PUPPETEER_SKIP_CHROMIUM_DOWNLOAD or PUPPETEER_EXECUTABLE_PATH

# Increase Node.js memory for Puppeteer + WhatsApp
ENV NODE_OPTIONS="--max-old-space-size=768"

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY --from=build /app/dist ./dist

# WhatsApp session will be stored in /app/whatsapp-session
# On Cloud Run with min-instances=1, this persists within the same instance
RUN mkdir -p whatsapp-session

# Cloud Run sets PORT env var
ENV PORT=8080
EXPOSE 8080

CMD ["node", "dist/index.js"]
