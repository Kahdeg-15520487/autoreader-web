FROM node:20-alpine AS builder

WORKDIR /app

# Copy root package files
COPY package*.json ./
COPY tsconfig.base.json ./

# Copy shared package
COPY packages/shared/package*.json ./packages/shared/
COPY packages/shared/tsconfig.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src

# Copy gateway package
COPY packages/gateway/package*.json ./packages/gateway/
COPY packages/gateway/tsconfig.json ./packages/gateway/
COPY packages/gateway/src ./packages/gateway/src
COPY packages/gateway/public ./packages/gateway/public

# Install dependencies
RUN npm install

# Build shared first, then gateway
RUN npm run build --workspace=@autotranslateweb/shared
RUN npm run build --workspace=@autotranslateweb/gateway

# Production image
FROM node:20-alpine

WORKDIR /app

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/gateway/dist ./packages/gateway/dist
COPY --from=builder /app/packages/gateway/public ./packages/gateway/public
COPY --from=builder /app/packages/gateway/package.json ./packages/gateway/

EXPOSE 3000

CMD ["node", "packages/gateway/dist/server.js"]
