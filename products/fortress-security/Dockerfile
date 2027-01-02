FROM node:22-bookworm-slim AS build
WORKDIR /build
RUN npm install --no-save typescript@5.8.3 @types/node@22
COPY products/fortress-security/src/ed25519-signing.ts ./src/ed25519-signing.ts
COPY products/fortress-security/src/signing-api.ts ./src/signing-api.ts
RUN ./node_modules/.bin/tsc --target ES2022 --module commonjs --moduleResolution node --esModuleInterop --types node --skipLibCheck --rootDir src --outDir /out src/ed25519-signing.ts src/signing-api.ts

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build /out/ed25519-signing.js ./ed25519-signing.js
COPY --from=build /out/signing-api.js ./signing-api.js
ENV NODE_ENV=production PORT=8290
EXPOSE 8290
USER node
CMD ["node","signing-api.js"]
