FROM node:22.14.0-alpine3.21
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0
WORKDIR /app
COPY --chown=node:node package.json server.mjs auth.mjs tenant-access.mjs tenant-repository.mjs audit-writer.mjs runtime-adapter.mjs ./
COPY --chown=node:node tests ./tests
COPY --chown=node:node migrations ./migrations
USER node
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=3s --start-period=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server.mjs"]
