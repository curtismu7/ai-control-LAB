FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY web ./web
COPY vite.config.js ./
COPY docs ./docs
RUN npm run build

FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV BIND_ALL=1
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
# The evidence adapter reuses this pinned token-discovery module at runtime.
COPY web/src/agent-run/tokenChain.js ./web/src/agent-run/tokenChain.js
# /api/story uses the browser-safe presentation adapter, never backend server data.
COPY web/src/storySite.js ./web/src/storySite.js
COPY --from=build /app/dist ./dist
USER node
EXPOSE 7854
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:7854/api/health').then(r=>r.ok?process.exit(0):process.exit(1)).catch(()=>process.exit(1))"
CMD ["node", "server/src/index.js"]
