FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY server.mjs ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8790
EXPOSE 8790
USER node
CMD ["node","server.mjs"]
