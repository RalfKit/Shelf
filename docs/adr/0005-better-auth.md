# ADR 0005: Eigene Accounts mit Better Auth

## Kontext

ADR 0003 hat die Anmeldung an Jellyfin gebunden. Shelf soll den Tracker auch ohne Jellyfin benutzen können. Watchlist und Verlauf gehören zur Person in Shelf, nicht zum Benutzerkonto in Jellyfin.

## Entscheidung

Die Anmeldung macht Better Auth mit dem Drizzle-Adapter auf SQLite. Personen melden sich mit Benutzername und Passwort an. Better Auth verlangt zusätzlich eine E-Mail-Adresse; Shelf speichert dafür nur eine interne Adresse aus dem Benutzernamen (`name@users.shelf.example`) und zeigt sie nicht an.

Das Admin-Plugin führt die Rollen `admin` und `user`. Es gibt keine offene Registrierung. Solange noch niemand existiert, legt die Ersteinrichtung den ersten Account an, und der wird Admin. Danach legt nur ein Admin weitere Haushaltsmitglieder an.

Die Jellyfin-Benutzer-ID am Account ist optional. Die Metadaten-Sprache steht pro Person, Standard Deutsch. `BETTER_AUTH_SECRET` und `BETTER_AUTH_URL` kommen aus der Umgebung.

## Konsequenzen

Passwörter liegen gehasht in der Tabelle `account`, nicht in `user`. Sitzungen gehören Better Auth. Watchlist, Verlauf und Bewertungen verweisen auf `user` und bleiben erhalten, wenn die optionale Jellyfin-Verknüpfung wegfällt. Die alte Entscheidung steht in ADR 0003 und gilt nicht mehr.
