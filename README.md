# Shelf

Shelf is a self-hosted streaming tracker PWA and an alternative to Trakt TV and Sofa Time.

> **Language:** The Shelf UI is currently available in German only. Multi-language support is planned. TMDB metadata can already be configured for German or English.

## Tech stack

Shelf uses SvelteKit, TypeScript, DaisyUI, PNPM, and Drizzle ORM with SQLite (`node:sqlite`). It runs in Docker on a NAS. TLS is handled by the reverse proxy; inside the container, Shelf listens on HTTP port 3000.

## Integrations

Shelf talks to Sonarr (TV shows), Radarr (movies), Jellyfin (playback and watched status), Trakt (import), and TMDB (movie and TV metadata) from the server. All API keys stay on the server.

On a NAS, Jellyfin, Sonarr, and Radarr can be reached over HTTP by container name on the same Docker network. `*_ALLOW_INSECURE_TLS` is only needed when developing against self-signed HTTPS endpoints.

## Configuration

| Variable                            | Required | Description                                                             |
| ----------------------------------- | -------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`                      | yes      | Path to the SQLite file; in the container, `/data/shelf.sqlite`         |
| `BETTER_AUTH_SECRET`                | yes      | Long random secret for sessions                                         |
| `BETTER_AUTH_URL`                   | yes      | Public origin; locally `http://localhost:5173`                          |
| `ORIGIN`                            | yes      | Same origin as `BETTER_AUTH_URL`, so forms are allowed in production    |
| `TMDB_API_KEY`                      | no       | TMDB v3 API key or v4 Read Access Token for search                      |
| `JELLYFIN_URL` / `JELLYFIN_API_KEY` | no       | Jellyfin URL and API key                                                |
| `JELLYFIN_ALLOW_INSECURE_TLS`       | no       | `true` to allow self-signed Jellyfin certificates                       |
| `SONARR_URL` / `SONARR_API_KEY`     | no       | Sonarr URL and API key                                                  |
| `SONARR_ALLOW_INSECURE_TLS`         | no       | `true` to allow self-signed Sonarr certificates                         |
| `RADARR_URL` / `RADARR_API_KEY`     | no       | Radarr URL and API key                                                  |
| `RADARR_ALLOW_INSECURE_TLS`         | no       | `true` to allow self-signed Radarr certificates                         |
| `TRAKT_CLIENT_ID`                   | no       | Trakt.tv client ID for import                                           |
| `LOG_LEVEL`                         | no       | Console log level: `debug`, `info`, `warn`, or `error` (default `info`) |

For local development, create a `.env` from `.env.example`. Behind the reverse proxy, `BETTER_AUTH_URL` and `ORIGIN` are the HTTPS address.

## Development

Node 26 (see `.node-version`) and pnpm 12.

```sh
pnpm install
pnpm dev
```

Database migrations run when the server starts. `pnpm db:generate` creates new migrations after schema changes.

Until an account exists, Shelf opens the first-run setup. The first account becomes admin and signs in with email and password. Open registration stays off until an admin enables it in the admin area.

Session cookies use the Better Auth prefix `shelf-auth` (for example `shelf-auth.session_token`, or `__Secure-shelf-auth.session_token` over HTTPS). That keeps Shelf sessions separate from other Better Auth apps on the same host. After this change, existing sessions with the default `better-auth.*` cookies are invalid; sign in once again.

Useful commands:

```sh
pnpm lint     # Prettier and ESLint
pnpm check    # svelte-check
pnpm test     # Vitest
pnpm build    # Production build
```

## Docker

After a release, images are published on Docker Hub as `$DOCKERHUB_USERNAME/shelf:<version>` and `latest`.

The `/data` volume stores the SQLite file. Migrations run automatically on startup. The health check is `GET /api/health` and returns `{ "status": "ok" }` once the database is reachable.

```sh
docker build -t shelf .
docker run -d \
  --name shelf \
  -p 3000:3000 \
  -e DATABASE_URL=/data/shelf.sqlite \
  -e BETTER_AUTH_SECRET='long-random-secret' \
  -e BETTER_AUTH_URL=https://shelf.example.com \
  -e ORIGIN=https://shelf.example.com \
  -v /absolute/path/to/shelf-data:/data \
  shelf
```

## CI/CD

- **CI** checks formatting, lint, types, unit tests, and a Docker start against `/api/health`.
- **Dependabot** opens update PRs monthly. Patch and minor updates can be merged automatically after CI is green.
- **Releases** run monthly or on demand via semantic-release and publish the Docker image.

The repository needs the secrets `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, and optionally `DEPENDABOT_FORMAT_TOKEN`.
