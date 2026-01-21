FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY tsconfig.base.json ./
COPY packages/shared/package*.json ./packages/shared/
COPY packages/shared/tsconfig.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src
COPY packages/crawler/package*.json ./packages/crawler/
COPY packages/crawler/tsconfig.json ./packages/crawler/
COPY packages/crawler/src ./packages/crawler/src

RUN npm install
RUN npm run build --workspace=@autotranslateweb/shared
RUN npm run build --workspace=@autotranslateweb/crawler

FROM node:20-alpine
WORKDIR /app
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/crawler/dist ./packages/crawler/dist
COPY --from=builder /app/packages/crawler/package.json ./packages/crawler/

CMD ["node", "packages/crawler/dist/worker.js"]
