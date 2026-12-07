# ADR 0003: Anmeldung über Jellyfin

## Kontext

Shelf läuft im Haushalt neben Jellyfin. Eigene Passwörter würden einen zweiten Benutzerbestand bedeuten.

## Entscheidung

Ein Shelf-Account ist ein Jellyfin-Benutzer. Die Anmeldung prüft die Zugangsdaten bei Jellyfin und legt danach nur eine Shelf-Sitzung an. Das Passwort wird nicht gespeichert. Der Account verweist auf die Jellyfin-Benutzer-ID. Die Sitzungs-ID ist das Geheimnis im Cookie.

## Konsequenzen

Ohne erreichbares Jellyfin gibt es keine Anmeldung. Wer bei Jellyfin gelöscht wird, behält den Shelf-Verlauf, bis der Account in Shelf entfernt wird. Serveraufrufe Richtung Jellyfin nutzen `JELLYFIN_API_KEY` aus der Umgebung.
