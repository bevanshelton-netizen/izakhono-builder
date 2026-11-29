FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.mjs request-safety.mjs promotion-evidence.mjs fortress-introspection.mjs postgres-store.mjs migrate.mjs ./
COPY migrations ./migrations
RUN addgroup -S izakhono && adduser -S izakhono -G izakhono && mkdir -p /data && chown -R izakhono:izakhono /app /data
USER izakhono
ENV PORT=8180
ENV DATA_DIR=/data
EXPOSE 8180
CMD ["node", "server.mjs"]
