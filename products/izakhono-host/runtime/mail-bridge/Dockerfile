FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs security.mjs ./
RUN mkdir -p /var/lib/izakhono-mail-bridge/idempotency && chown -R node:node /app /var/lib/izakhono-mail-bridge
USER node
EXPOSE 8091
CMD ["node", "server.mjs"]
