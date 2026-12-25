FROM node:24-alpine

WORKDIR /app

# Prisma schema + migrations live in backend/; ingest generates client from them
# and runs the same migrate-on-boot path as core (idempotent / advisory-locked).
COPY backend/prisma /app/backend/prisma
COPY backend/scripts/safe-migrate.js /app/backend/scripts/safe-migrate.js
# file: dependency of ingest
COPY packages/shared /app/packages/shared
COPY ingest/package.json ingest/package-lock.json* /app/ingest/

WORKDIR /app/ingest
# All deps: prisma (a devDependency) migrates at start. npm's postinstall generates the client; the
# link lets it find @prisma/client from the schema's folder instead of downloading a second copy,
# which failed now and then.
RUN mkdir node_modules && ln -s ingest/node_modules /app/node_modules && npm ci

COPY ingest/ /app/ingest/

ENV NODE_ENV=production
ENV PORT=3002
ENV PRISMA_SCHEMA=/app/backend/prisma/schema.prisma
USER node
EXPOSE 3002

# Migrate then serve — Railway auto-deploys on merge to main; no manual migrate.
CMD ["npm", "start"]
