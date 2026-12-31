FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS dependencies
WORKDIR /app
COPY package*.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --workspace server --omit=dev --no-audit --no-fund && mkdir -p server/node_modules

FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
RUN apk upgrade --no-cache && apk add --no-cache libstdc++ ca-certificates \
    && addgroup -g 1000 node && adduser -D -u 1000 -G node node
COPY --from=dependencies /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=dependencies /app/server/node_modules ./server/node_modules
COPY server/package.json ./server/
COPY server/src ./server/src
USER node
EXPOSE 3000
CMD ["node", "server/src/server.js"]
