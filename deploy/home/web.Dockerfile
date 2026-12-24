# Static sites for the home copy: marketing, dashboard and docs in one nginx.
# Build context: repo root. Public URLs are baked in at build time from HOME_DOMAIN.
FROM node:24-alpine AS marketing
ARG HOME_DOMAIN=apiglimpse.jantz.me
WORKDIR /src/marketing
COPY marketing/package.json marketing/package-lock.json ./
RUN npm ci
COPY marketing/ ./
ENV VITE_API_URL=https://api.${HOME_DOMAIN} \
    VITE_APP_URL=https://app.${HOME_DOMAIN} \
    VITE_DOCS_URL=https://docs.${HOME_DOMAIN} \
    VITE_COLLECT_URL=https://collect.${HOME_DOMAIN}
RUN npm run build

FROM node:24-alpine AS dashboard
ARG HOME_DOMAIN=apiglimpse.jantz.me
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
ENV VITE_API_URL=https://api.${HOME_DOMAIN} \
    VITE_MARKETING_URL=https://${HOME_DOMAIN} \
    VITE_APP_URL=https://app.${HOME_DOMAIN} \
    VITE_DOCS_URL=https://docs.${HOME_DOMAIN} \
    VITE_COLLECT_URL=https://collect.${HOME_DOMAIN}
RUN npm run build

FROM node:24-alpine AS docs
ARG HOME_DOMAIN=apiglimpse.jantz.me
WORKDIR /src/docs-site
COPY docs-site/package.json docs-site/package-lock.json ./
RUN npm ci
COPY docs-site/ ./
ENV DOCS_APP_URL=https://app.${HOME_DOMAIN} \
    DOCS_MARKETING_URL=https://${HOME_DOMAIN} \
    DOCS_LAST_UPDATED=false
RUN npm run build

FROM nginx:1.29-alpine
COPY deploy/home/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=marketing /src/marketing/dist /srv/marketing
COPY --from=dashboard /src/frontend/dist /srv/app
COPY --from=docs /src/docs-site/docs/.vitepress/dist /srv/docs
EXPOSE 80
