FROM node:22-alpine

ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0
WORKDIR /app

COPY products/i-bank/index.html ./index.html
COPY products/i-bank/runtime/server.mjs ./runtime/server.mjs

USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "runtime/server.mjs"]
