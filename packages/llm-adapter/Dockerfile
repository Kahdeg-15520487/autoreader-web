FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY tsconfig.base.json ./
COPY packages/shared/package*.json ./packages/shared/
COPY packages/shared/tsconfig.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src
COPY packages/llm-adapter/package*.json ./packages/llm-adapter/
COPY packages/llm-adapter/tsconfig.json ./packages/llm-adapter/
COPY packages/llm-adapter/src ./packages/llm-adapter/src

RUN npm install
RUN npm run build --workspace=@autotranslateweb/shared
RUN npm run build --workspace=@autotranslateweb/llm-adapter

FROM node:20-alpine
WORKDIR /app
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/llm-adapter/dist ./packages/llm-adapter/dist
COPY --from=builder /app/packages/llm-adapter/package.json ./packages/llm-adapter/

EXPOSE 3004
CMD ["node", "packages/llm-adapter/dist/server.js"]
