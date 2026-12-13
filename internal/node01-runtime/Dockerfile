FROM node:22-alpine
WORKDIR /app
COPY package.json server.mjs test.mjs docker-compose.yml ./
RUN node test.mjs
ENV NODE_ID=NODE01 PORT=8090
EXPOSE 8090
CMD ["node", "server.mjs"]
