# gbp-mcp ? Google Business Profile MCP (stdio) + supergateway HTTP/SSE
FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build \
  && npm install -g supergateway@4.2.0 \
  && npm cache clean --force

ENV NODE_ENV=production
EXPOSE 8000

CMD ["supergateway", "--stdio", "node dist/index.js", "--port", "8000", "--host", "0.0.0.0"]
