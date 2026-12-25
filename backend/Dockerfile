FROM node:24-alpine

# Shared package for file: dependency (SF9 topology compare)
COPY packages/shared /app/packages/shared

COPY backend/package.json backend/package-lock.json* /app/backend/

WORKDIR /app/backend
# Install before NODE_ENV=production so prisma (devDependency) is available
# for generate + migrate-on-boot (`npm start` → safe-migrate.js).
# Railway auto-deploys on merge to main; migrations apply at container start.
RUN npm ci

COPY backend/ ./
RUN npx prisma generate

ENV NODE_ENV=production
ENV PORT=3001
USER node
EXPOSE 3001

CMD ["npm", "start"]
