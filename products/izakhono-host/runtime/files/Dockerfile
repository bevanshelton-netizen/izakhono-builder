FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.mjs ./
USER node
ENV NODE_ENV=production PORT=8092
EXPOSE 8092
CMD ["node", "server.mjs"]
