# syntax=docker/dockerfile:1

FROM node:22.14.0-alpine3.21 AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

RUN npm run build && npm prune --omit=dev

FROM node:22.14.0-alpine3.21 AS runtime

WORKDIR /app

# Upgrade base OS packages, install CA certificates, bundle AWS RDS us-west-2 CA PEM, and remove unused npm/corepack
RUN apk upgrade --no-cache \
  && apk add --no-cache ca-certificates \
  && node -e "fetch('https://truststore.pki.rds.amazonaws.com/us-west-2/us-west-2-bundle.pem').then(async (res) => { if (!res.ok) throw new Error('Failed to fetch RDS CA bundle: ' + res.status); const pem = await res.text(); if (!pem.includes('BEGIN CERTIFICATE')) throw new Error('Invalid RDS CA PEM response'); require('node:fs').writeFileSync('/etc/ssl/certs/rds-us-west-2-bundle.pem', pem, { mode: 0o644 }); }).catch((err) => { console.error(err); process.exit(1); })" \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /usr/local/lib/node_modules/corepack /usr/local/bin/corepack

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

ENV NODE_ENV=production \
    PORT=3001 \
    MCP_TRANSPORT=http \
    MSSQL_CA_CERT_PATH=/etc/ssl/certs/rds-us-west-2-bundle.pem

USER node

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/src/index.js", "--http"]
