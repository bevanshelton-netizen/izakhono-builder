FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs ./
COPY storage.mjs ./
COPY revenue.mjs ./
COPY ikhokha.mjs ./
COPY campaigns ./campaigns
COPY db ./db
COPY public ./public
RUN mkdir -p /data && chown -R node:node /app /data
USER node
ENV PORT=8096
ENV GROWTH_DATA_DIR=/data
EXPOSE 8096
CMD ["node","server.mjs"]
