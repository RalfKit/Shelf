# ADR 0005: Eigene Accounts mit Better Auth

Die Anmeldung per Benutzername ist durch ADR 0006 ersetzt. Der Rest gilt weiter.

## Kontext

ADR 0003 hat die Anmeldung an Jellyfin gebunden. Shelf soll den Tracker auch ohne Jellyfin benutzen können. Watchlist und Verlauf gehören zur Person in Shelf, nicht zum Benutzerkonto in Jellyfin.

## Entscheidung

Die Anmeldung macht Better Auth mit dem Drizzle-Adapter auf SQLite. Die erste Fassung nutzte einen Benutzernamen und eine interne Platzhalter-Adresse. Das ist überholt, siehe ADR 0006.

Das Admin-Plugin führt die Rollen `admin` und `user`. Solange noch niemand existiert, legt die Ersteinrichtung den ersten Account an, und der wird Admin.

Die Jellyfin-Benutzer-ID am Account ist optional. Die Metadaten-Sprache steht pro Person, Standard Deutsch. `BETTER_AUTH_SECRET` und `BETTER_AUTH_URL` kommen aus der Umgebung.

Die Auth-Cookies tragen den Präfix `shelf-auth`, damit sie sich auf demselben Host nicht mit anderen Better-Auth-Apps überschreiben.

## Konsequenzen

Passwörter liegen gehasht in der Tabelle `account`, nicht in `user`. Sitzungen gehören Better Auth. Watchlist, Verlauf und Bewertungen verweisen auf `user` und bleiben erhalten, wenn die optionale Jellyfin-Verknüpfung wegfällt. Die alte Entscheidung steht in ADR 0003 und gilt nicht mehr.
