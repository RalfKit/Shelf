# Shelf

Shelf ist eine selbst gehostete Streaming-Tracker-PWA und eine Alternative zu Trakt TV und Sofa Time.

## Technik

Shelf nutzt SvelteKit, TypeScript, DaisyUI, PNPM und Drizzle ORM mit SQLite. Der Betrieb erfolgt per Docker auf einem NAS, ausschließlich über HTTPS.

## Anbindungen

Shelf vermittelt serverseitig zu Sonarr (Serien), Radarr (Filme), Jellyfin (Wiedergabe und Gesehen-Status) und TMDB (Filminfos). Alle API-Schlüssel bleiben ausschließlich auf dem Server.
