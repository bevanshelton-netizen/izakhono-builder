FROM node:22-alpine
WORKDIR /app
COPY server.mjs ./server.mjs
ENV NODE_ENV=production PORT=8188
USER node
EXPOSE 8188
CMD ["node", "server.mjs"]
