# API Glimpse as one image: core API, ingest, collector and the three sites in one process
# (server/index.js). Railway and the home staging copy both build this file.
# Build context: repo root. The public URLs are baked in from SITE_DOMAIN and MARKETING_HOST.

FROM node:24-alpine AS sites
ARG SITE_DOMAIN=apiglimpse.com
ARG MARKETING_HOST=www.apiglimpse.com
# yes once the owner has approved the Privacy and Terms text
ARG LEGAL_REVIEWED=no
WORKDIR /src
COPY marketing/package.json marketing/package-lock.json marketing/
COPY frontend/package.json frontend/package-lock.json frontend/
COPY docs-site/package.json docs-site/package-lock.json docs-site/
RUN for d in marketing frontend docs-site; do (cd $d && npm ci --no-audit --no-fund) || exit 1; done
COPY marketing/ marketing/
COPY frontend/ frontend/
COPY docs-site/ docs-site/
COPY server/precompress.js server/package.json server/
ENV VITE_LEGAL_REVIEWED=${LEGAL_REVIEWED} \
    VITE_API_URL=https://api.${SITE_DOMAIN} \
    VITE_APP_URL=https://app.${SITE_DOMAIN} \
    VITE_DOCS_URL=https://docs.${SITE_DOMAIN} \
    VITE_COLLECT_URL=https://collect.${SITE_DOMAIN} \
    VITE_MARKETING_URL=https://${MARKETING_HOST} \
    DOCS_APP_URL=https://app.${SITE_DOMAIN} \
    DOCS_MARKETING_URL=https://${MARKETING_HOST} \
    DOCS_LAST_UPDATED=false
RUN for d in marketing frontend docs-site; do (cd $d && npm run build) || exit 1; done \
  && mkdir -p /out \
  && mv marketing/dist /out/marketing \
  && mv frontend/dist /out/app \
  && mv docs-site/docs/.vitepress/dist /out/docs \
  && cp marketing/src/lib/pageMeta.json /out/ \
  && node server/precompress.js /out/marketing /out/app /out/docs

FROM node:24-alpine
WORKDIR /app
COPY packages/shared packages/shared
COPY backend/package.json backend/package-lock.json backend/
# Dev dependencies too: the prisma CLI applies migrations at release time.
RUN cd backend && npm ci --no-audit --no-fund && npm cache clean --force
COPY backend/ backend/
RUN cd backend && npx prisma generate --generator client
COPY ingest/ ingest/
COPY agent/ agent/
COPY server/ server/
# Ingest and the collector need nothing core doesn't have; one set of packages, one Prisma client.
RUN ln -s /app/backend/node_modules /app/node_modules && rm -rf ingest/node_modules agent/node_modules
COPY --from=sites /out sites
ENV NODE_ENV=production PORT=8080
USER node
EXPOSE 8080
# The app idles around 100 MB; a small heap limit keeps a leak from becoming a bill.
CMD ["node", "--max-old-space-size=192", "server/index.js"]
