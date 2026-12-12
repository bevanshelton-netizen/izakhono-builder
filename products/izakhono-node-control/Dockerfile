FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY server.mjs ./
RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8790 NODE_CONTROL_STORE=/data/control-plane.json
EXPOSE 8790
VOLUME ["/data"]
USER node
CMD ["node","server.mjs"]
