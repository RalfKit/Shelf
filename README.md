# Shelf

Shelf ist eine selbst gehostete Streaming-Tracker-PWA und eine Alternative zu Trakt TV und Sofa Time.

## Technik

Shelf nutzt SvelteKit, TypeScript, DaisyUI, PNPM und Drizzle ORM mit SQLite. Der Betrieb erfolgt per Docker auf einem NAS, ausschließlich über HTTPS.

## Anbindungen

Shelf vermittelt serverseitig zu Sonarr (Serien), Radarr (Filme), Jellyfin (Wiedergabe und Gesehen-Status) und TMDB (Filminfos). Alle API-Schlüssel bleiben ausschließlich auf dem Server.

## Entwicklung

Node 26 (siehe `.node-version`). `DATABASE_URL` steht in `.env`; die Vorlage ist `.env.example`.

```sh
pnpm install
pnpm dev
```

Docker-Image bauen (HTTP auf Port 3000, TLS übernimmt der Reverse Proxy):

```sh
docker build -t shelf .
```
