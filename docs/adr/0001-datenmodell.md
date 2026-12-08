# ADR 0001: Datenmodell

## Kontext

Shelf merkt sich pro Haushaltsmitglied, was gesehen, bewertet und gewünscht ist. Filme und Serien kommen von TMDB. Der Verlauf muss stehen bleiben, auch wenn die Dateien vom NAS verschwinden. Stunden, Genres und die Zeitachse sollen sich aus Verlauf und gespeicherten Metadaten rechnen lassen, ohne eine zweite Statistik-Tabelle.

## Entscheidung

SQLite hält den Katalog und die Personen-Daten. Der natürliche Schlüssel eines Titels ist die TMDB-ID zusammen mit der Art (`movie` oder `series`), weil dieselben Zahlen bei Filmen und Serien vorkommen. Eine interne ID dient als Fremdschlüssel.

Metadaten (Titel, Beschreibung, Laufzeit, Genres, Bilder, Erstausstrahlung) liegen lokal, ohne parallele Übersetzungen. Maßgeblich ist die Sprache der Person, die sucht oder ansieht. Sobald TMDB angebunden ist, werden die Texte in der Sprache dieses Benutzers geladen. Das Feld `metadata_language` am Titel merkt sich nur die Sprache des vorhandenen Textes und wird nicht zu einer Übersetzungstabelle ausgebaut. Genres sind ein JSON-Array. Die Filmlaufzeit liegt am Titel, die Folgenlaufzeit an der Episode.

Pro Person gibt es eine Watchlist: ein Status je Titel, auch für schon Gesehene. Die Werte sind `wanted`, `watching`, `watched`, `paused` und `dropped`. Eine neu veröffentlichte Folge oder Staffel setzt eine Serie nur von `watched` auf `watching`. Das macht die Anwendung beim Einspielen, kein Trigger, damit ein nachgezogener Altbestand den Status nicht zurücksetzt.

Jede Sichtung ist eine eigene Zeile, für Filme am Titel und für Serien an der Episode. Zeitpunkt und Art (`now`, `release`, `custom`, `unknown`) sind getrennt; bei `unknown` bleibt der Zeitpunkt leer. Die Quelle ist `jellyfin` oder `manual`. `reported_to_jellyfin` merkt, ob Shelf die Sichtung schon zurückgemeldet hat. Bewertungen gelten pro Account und Titel, als ganze Zahl von 1 bis 10, nicht pro Episode.

`settings` ist eine einzelne Zeile: Dienst-Adressen, Standard-Qualitätsprofil und Zielordner für Sonarr und Radarr. API-Schlüssel stehen nicht in der Datenbank. Eine Kopie der SQLite-Datei soll keine Schlüssel enthalten, und die Schlüssel ändern sich nicht über die Oberfläche. Vorgesehen sind `JELLYFIN_API_KEY`, `SONARR_API_KEY`, `RADARR_API_KEY` und `TMDB_API_KEY`.

Personen, Sitzungen und Zugangsdaten liegen in den Tabellen von Better Auth (`user`, `session`, `account`, `verification`). Fremdschlüssel sind eingeschaltet. Verlauf, Watchlist und Bewertungen sperren das Löschen eines Titels. Staffeln und Episoden hängen am Titel und fallen mit ihm weg. Sitzungen und die personenbezogenen Zeilen fallen mit der Person weg.

## Konsequenzen

Statistiken lesen `viewings` und verbinden Laufzeit und Genres über Titel bzw. Episode, Staffel und Serie. Ein späterer TMDB-Abruf ersetzt den gespeicherten Text in der Sprache des anfragenden Benutzers, statt eine zweite Fassung zu speichern. Zurückmelden an Jellyfin nutzt den API-Schlüssel aus der Umgebung. Die Anmeldung steht in ADR 0005 und ADR 0006, der Jellyfin-Verlauf in ADR 0004.
