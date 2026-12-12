FROM node:22-alpine
ENV NODE_ENV=production PORT=8787
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY src ./src
COPY public ./public
COPY migrations ./migrations
USER node
EXPOSE 8787
CMD ["sh","-c","node src/migrate.mjs && node src/server.mjs"]
