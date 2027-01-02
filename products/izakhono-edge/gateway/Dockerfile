FROM node:22-alpine
WORKDIR /app
COPY gateway/server.mjs ./gateway/server.mjs
COPY gateway/waf-engine.mjs ./gateway/waf-engine.mjs
COPY gateway/valkey-cache.mjs ./gateway/valkey-cache.mjs
COPY src/config-contract.mjs ./src/config-contract.mjs
ENV NODE_ENV=production PORT=8188
USER node
EXPOSE 8188
CMD ["node", "gateway/server.mjs"]
