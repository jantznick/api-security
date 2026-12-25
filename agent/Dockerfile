FROM node:24-alpine

WORKDIR /app

# Shared package first so file: dependency resolves
COPY packages/shared /app/packages/shared
COPY agent/package.json agent/package-lock.json /app/agent/

WORKDIR /app/agent
RUN npm ci --omit=dev

COPY agent/src /app/agent/src

ENV NODE_ENV=production
ENV PORT=8080
USER node
EXPOSE 8080

CMD ["node", "src/server.js"]
