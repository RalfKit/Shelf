# ADR 0003: Anmeldung über Jellyfin

Status: überholt durch ADR 0005 am 08.12.2026.

## Kontext

Shelf läuft im Haushalt neben Jellyfin. Eigene Passwörter würden einen zweiten Benutzerbestand bedeuten.

## Entscheidung

Ein Shelf-Account ist ein Jellyfin-Benutzer. Die Anmeldung prüft die Zugangsdaten bei Jellyfin und legt danach nur eine Shelf-Sitzung an. Das Passwort wird nicht gespeichert. Der Account verweist auf die Jellyfin-Benutzer-ID. Die Sitzungs-ID ist das Geheimnis im Cookie.

## Warum überholt

Shelf soll auch ohne Jellyfin funktionieren. Wird ein Jellyfin-Benutzer gelöscht, bleiben Shelf-Account, Watchlist und Verlauf erhalten. Die Anmeldung liegt deshalb bei Shelf selbst, siehe ADR 0005.
