FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node server.js ./
COPY --chown=node:node outbound-agent.js ./
COPY --chown=node:node scoped-token.js ./
RUN mkdir -p /data/node01 /app/node01-data && chown -R node:node /data/node01 /app/node01-data
ENV NODE01_HOST=0.0.0.0
ENV NODE01_PORT=8940
ENV NODE01_ROOT=/data/node01
EXPOSE 8940
VOLUME ["/data/node01"]
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:8940/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
