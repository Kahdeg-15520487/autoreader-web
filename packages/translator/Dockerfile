FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY tsconfig.base.json ./
COPY packages/shared/package*.json ./packages/shared/
COPY packages/shared/tsconfig.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src
COPY packages/translator/package*.json ./packages/translator/
COPY packages/translator/tsconfig.json ./packages/translator/
COPY packages/translator/src ./packages/translator/src

RUN npm install
RUN npm run build --workspace=@autotranslateweb/shared
RUN npm run build --workspace=@autotranslateweb/translator

FROM node:20-alpine
WORKDIR /app
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/translator/dist ./packages/translator/dist
COPY --from=builder /app/packages/translator/package.json ./packages/translator/

CMD ["node", "packages/translator/dist/worker.js"]
