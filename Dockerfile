# syntax=docker/dockerfile:1

FROM node:26-slim AS base
WORKDIR /app
ENV CI=true
RUN npm install -g --allow-scripts=pnpm pnpm@12.26.0
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./

FROM base AS build
RUN pnpm install --frozen-lockfile --prod=false
COPY . .
RUN pnpm build

FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --prod

FROM node:26-slim AS runtime
WORKDIR /app

RUN apt-get update \
	&& apt-get install -y --no-install-recommends curl ca-certificates \
	&& apt-get clean \
	&& rm -rf /var/lib/apt/lists/*

COPY --from=build /app/build build/
COPY --from=prod-deps /app/node_modules node_modules/
COPY --from=build /app/drizzle drizzle/
COPY package.json ./

RUN mkdir -p /data

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DATABASE_URL=/data/shelf.sqlite
ENV BODY_SIZE_LIMIT=8M

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
	CMD curl -fsS http://localhost:3000/api/health || exit 1

CMD ["node", "build"]
