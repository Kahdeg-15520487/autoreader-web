# Scout Service Dockerfile
FROM node:20-alpine

# Install Chromium and dependencies for Puppeteer
RUN apk add --no-cache \
    chromium \
    nss \
    freetype \
    freetype-dev \
    harfbuzz \
    ca-certificates \
    ttf-freefont

# Tell Puppeteer to skip installing Chrome
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser

WORKDIR /app

# Copy package files
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/scout/package.json ./packages/scout/

# Install dependencies
RUN npm ci --workspace=@autotranslateweb/shared --workspace=@autotranslateweb/scout

# Copy source
COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/scout ./packages/scout

# Build
RUN npm run build --workspace=@autotranslateweb/shared
RUN npm run build --workspace=@autotranslateweb/scout

WORKDIR /app/packages/scout

CMD ["node", "dist/worker.js"]
