# Imagem única: o servidor Node entrega a API e as telas.
FROM node:22-alpine AS web
WORKDIR /w
COPY web/package*.json ./
RUN npm ci
COPY web/ .
RUN npm run build

FROM node:22-alpine AS server
WORKDIR /s
COPY server/package*.json ./
RUN npm ci
COPY server/ .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production TZ=America/Belem
WORKDIR /app
COPY --from=server /s/node_modules node_modules
COPY --from=server /s/dist dist
COPY --from=server /s/package.json package.json
COPY server/migrations migrations
COPY --from=web /w/dist public
USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
