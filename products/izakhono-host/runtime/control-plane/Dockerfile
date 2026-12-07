FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs ./
COPY postgres-store.mjs ./
COPY migrate.mjs ./
COPY migrations ./migrations
RUN mkdir -p /data && chown -R node:node /data
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data HOST_STORAGE_DRIVER=filesystem
EXPOSE 8080
USER node
CMD ["node","server.mjs"]
