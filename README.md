# Shelf

Shelf ist eine selbst gehostete Streaming-Tracker-PWA und eine Alternative zu Trakt TV und Sofa Time.

## Technik

Shelf nutzt SvelteKit, TypeScript, DaisyUI, PNPM und Drizzle ORM mit SQLite (`node:sqlite`). Der Betrieb erfolgt per Docker auf einem NAS. TLS übernimmt der Reverse Proxy; im Container lauscht Shelf auf HTTP Port 3000.

## Anbindungen

Shelf vermittelt serverseitig zu Sonarr (Serien), Radarr (Filme), Jellyfin (Wiedergabe und Gesehen-Status), Trakt (Import) und TMDB (Filminfos). Alle API-Schlüssel bleiben ausschließlich auf dem Server.

Im NAS-Betrieb können Jellyfin, Sonarr und Radarr im selben Docker-Netz per HTTP und Containernamen erreicht werden. `*_ALLOW_INSECURE_TLS` ist nur nötig, wenn die Entwicklung gegen selbstsignierte HTTPS-Adressen läuft.

## Konfiguration

| Variable                            | Pflicht | Bedeutung                                                                                   |
| ----------------------------------- | ------- | ------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                      | ja      | Pfad zur SQLite-Datei, im Container `/data/shelf.sqlite`                                    |
| `BETTER_AUTH_SECRET`                | ja      | Langes Zufallsgeheimnis für Sitzungen                                                       |
| `BETTER_AUTH_URL`                   | ja      | Öffentliche Herkunft, lokal `http://localhost:5173`                                         |
| `ORIGIN`                            | ja      | Dieselbe Herkunft wie `BETTER_AUTH_URL`, damit Formulare im Produktionsbetrieb erlaubt sind |
| `TMDB_API_KEY`                      | nein    | TMDB-v3-Schlüssel oder v4 Read Access Token für die Suche                                   |
| `JELLYFIN_URL` / `JELLYFIN_API_KEY` | nein    | Jellyfin-Adresse und API-Schlüssel                                                          |
| `JELLYFIN_ALLOW_INSECURE_TLS`       | nein    | `true`, um selbstsignierte Jellyfin-Zertifikate zu erlauben                                 |
| `SONARR_URL` / `SONARR_API_KEY`     | nein    | Sonarr-Adresse und API-Schlüssel                                                            |
| `SONARR_ALLOW_INSECURE_TLS`         | nein    | `true`, um selbstsignierte Sonarr-Zertifikate zu erlauben                                   |
| `RADARR_URL` / `RADARR_API_KEY`     | nein    | Radarr-Adresse und API-Schlüssel                                                            |
| `RADARR_ALLOW_INSECURE_TLS`         | nein    | `true`, um selbstsignierte Radarr-Zertifikate zu erlauben                                   |
| `TRAKT_CLIENT_ID`                   | nein    | Trakt.tv Client-ID für den Import                                                           |

Lege lokal eine `.env` aus `.env.example` an. Hinter dem Reverse Proxy sind `BETTER_AUTH_URL` und `ORIGIN` die HTTPS-Adresse.

## Entwicklung

Node 26 (siehe `.node-version`) und pnpm 12.

```sh
pnpm install
pnpm dev
```

Die Datenbankmigrationen laufen beim Serverstart. `pnpm db:generate` erzeugt neue Migrationen nach Schemaänderungen.

Solange kein Account existiert, führt Shelf zur Ersteinrichtung. Der erste Account wird Admin und meldet sich mit E-Mail und Passwort an. Die offene Registrierung ist aus, bis ein Admin sie im Admin-Bereich einschaltet.

Nützliche Befehle:

```sh
pnpm lint     # Prettier und ESLint
pnpm check    # svelte-check
pnpm test     # Vitest
pnpm build    # Produktionsbuild
```

## Docker

Images erscheinen nach einem Release auf Docker Hub als `$DOCKERHUB_USERNAME/shelf:<version>` und `latest`.

Volume `/data` speichert die SQLite-Datei. Migrationen laufen automatisch beim Start. Der Healthcheck ist `GET /api/health` und antwortet mit `{ "status": "ok" }`, sobald die Datenbank erreichbar ist.

```sh
docker build -t shelf .
docker run -d \
  --name shelf \
  -p 3000:3000 \
  -e DATABASE_URL=/data/shelf.sqlite \
  -e BETTER_AUTH_SECRET='langes-zufallsgeheimnis' \
  -e BETTER_AUTH_URL=https://shelf.example.com \
  -e ORIGIN=https://shelf.example.com \
  -v /absolute/path/to/shelf-data:/data \
  shelf
```

## CI/CD

- **CI** prüft Format, Lint, Typen, Unit-Tests und einen Docker-Start gegen `/api/health`.
- **Dependabot** öffnet monatlich Update-PRs. Patch- und Minor-Updates können nach grüner CI automatisch gemerged werden.
- **Releases** laufen monatlich oder manuell über semantic-release und veröffentlichen das Docker-Image.

Dafür braucht das Repository die Secrets `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` und optional `DEPENDABOT_FORMAT_TOKEN`.
