FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY tsconfig.base.json ./
COPY packages/shared/package*.json ./packages/shared/
COPY packages/shared/tsconfig.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src
COPY packages/admin/package*.json ./packages/admin/
COPY packages/admin/tsconfig.json ./packages/admin/
COPY packages/admin/src ./packages/admin/src

RUN npm install
RUN npm run build --workspace=@autotranslateweb/shared
RUN npm run build --workspace=@autotranslateweb/admin

FROM node:20-alpine
WORKDIR /app
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/admin/dist ./packages/admin/dist
COPY --from=builder /app/packages/admin/package.json ./packages/admin/

EXPOSE 3001
CMD ["node", "packages/admin/dist/server.js"]
