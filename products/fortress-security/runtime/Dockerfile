FROM node:22-alpine AS build
WORKDIR /app
COPY products/fortress-security/runtime/package.json ./package.json
COPY products/fortress-security/runtime/tsconfig.json ./tsconfig.json
RUN npm install --no-audit --no-fund
COPY products/fortress-security/src ./src
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production PORT=8092
WORKDIR /app
COPY products/fortress-security/runtime/package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund
COPY --from=build /app/dist ./dist
COPY products/fortress-security/runtime/server.mjs ./server.mjs
COPY products/fortress-security/runtime/session.mjs ./session.mjs
COPY products/fortress-security/runtime/approval.mjs ./approval.mjs
COPY products/fortress-security/runtime/guardian.mjs ./guardian.mjs
USER node
EXPOSE 8092
CMD ["node","server.mjs"]
