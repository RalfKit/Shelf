# Shelf

Shelf ist eine selbst gehostete Streaming-Tracker-PWA und eine Alternative zu Trakt TV und Sofa Time.

## Technik

Shelf nutzt SvelteKit, TypeScript, DaisyUI, PNPM und Drizzle ORM mit SQLite. Der Betrieb erfolgt per Docker auf einem NAS, ausschließlich über HTTPS.

## Anbindungen

Shelf vermittelt serverseitig zu Sonarr (Serien), Radarr (Filme), Jellyfin (Wiedergabe und Gesehen-Status) und TMDB (Filminfos). Alle API-Schlüssel bleiben ausschließlich auf dem Server.

## Entwicklung

Node 26 (siehe `.node-version`). Lege eine `.env` aus `.env.example` an. `DATABASE_URL` ist der Pfad zur SQLite-Datei. `BETTER_AUTH_SECRET` ist ein langes Zufallsgeheimnis. `BETTER_AUTH_URL` und `ORIGIN` sind die öffentliche Herkunft, lokal `http://localhost:5173`. Hinter dem Reverse Proxy ist das die HTTPS-Adresse.

```sh
pnpm install
pnpm db:migrate
pnpm dev
```

Solange kein Account existiert, führt Shelf zur Ersteinrichtung. Der erste Account wird Admin und meldet sich mit E-Mail und Passwort an. Die offene Registrierung ist aus, bis ein Admin sie unter Konto, Verwaltung einschaltet. Eine SQLite-Datei aus einer älteren Migration muss vorher gelöscht werden, danach `pnpm db:migrate` erneut ausführen.

Docker-Image bauen (HTTP auf Port 3000, TLS übernimmt der Reverse Proxy):

```sh
docker build -t shelf .
```
