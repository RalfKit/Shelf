# ADR 0006: Anmeldung per E-Mail

## Kontext

ADR 0005 hat zur Anmeldung einen Benutzernamen und eine erfundene E-Mail-Adresse benutzt, weil Better Auth eine E-Mail-Spalte erwartet. Die Adresse wurde nicht vom Benutzer vergeben und war nur ein Platzhalter.

## Entscheidung

Die Anmeldung ist E-Mail und Passwort. Die E-Mail gibt die Person selbst an. Sie dient nur zum Anmelden, Shelf verschickt keine Mails. Das Username-Plugin entfällt. Der Anzeigename bleibt der Name, falls einer angegeben wurde.

Die offene Registrierung ist eine Einstellung, Standard aus, nur ein Admin schaltet sie um. Ist sie an, gibt es eine Registrierungsseite. Neue Konten bekommen die Rolle `user`. Die Metadaten-Sprache kommt bei der Selbstregistrierung aus `Accept-Language`: `de` oder `en`, sonst Deutsch. Der erste Account der Ersteinrichtung bleibt Admin.

Das eigene Konto zeigt E-Mail und Sprache und erlaubt das eigene Passwort zu ändern. Die Verwaltung (Liste, Anlegen, Passwort setzen, Rolle, Registrierungsschalter) ist eine eigene Seite und nur für Admins verlinkt.

## Konsequenzen

Eine bestehende lokale Datenbank aus der Benutzername-Migration passt nicht mehr und muss gelöscht werden. Die E-Mail ist der Login und wird im Konto angezeigt, aber nicht geändert. TMDB-Texte folgen später der Sprache der anfragenden Person, ohne zweite Übersetzung am Titel.
