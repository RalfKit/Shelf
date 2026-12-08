FROM node:26-slim AS build
WORKDIR /app

# Node-26-Images liefern kein Corepack. Dieselbe pnpm-Version wie in package.json.
RUN npm install -g --allow-scripts=pnpm pnpm@12.26.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
# Der Build wertet die Servermodule aus. Die Werte gelten nur für diese Stufe.
ENV DATABASE_URL=/tmp/shelf-build.sqlite \
	BETTER_AUTH_SECRET=build-placeholder-secret-not-used-at-runtime \
	BETTER_AUTH_URL=http://localhost:3000 \
	ORIGIN=http://localhost:3000
RUN pnpm build

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
COPY --from=build /app/build ./build
COPY --from=build /app/package.json ./package.json
EXPOSE 3000
CMD ["node", "build"]
