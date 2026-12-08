# ADR 0004: Jellyfin-Verlauf

## Kontext

Gesehene Filme und Folgen entstehen in Jellyfin. Shelf soll sie übernehmen, auch wenn ein einzelnes Ereignis verloren geht, und manuelle Sichtungen zusätzlich erlauben.

## Entscheidung

Zuerst übernimmt ein regelmäßiger Abruf der Jellyfin-API den Verlauf. Ein Webhook-Plugin kommt erst danach dazu. Beides schreibt Sichtungen mit der Quelle `jellyfin`. Manuelle Einträge haben die Quelle `manual`. `jellyfin_event_id` nimmt eine stabile Kennung auf, sobald der Abruf ein solches Feld liefert, damit derselbe Vorgang nicht doppelt landet. Ob eine Sichtung an Jellyfin zurückgemeldet wurde, steht in `reported_to_jellyfin`. Die Zuordnung läuft über die optionale Jellyfin-Benutzer-ID an der Person.

## Konsequenzen

Der Abgleich muss bereits übernommene Vorgänge erkennen. Solange die Ereignis-Kennung nicht festliegt, darf der Abgleich nicht blind jede Sichtung neu anlegen. Manuelle Einträge ohne Jellyfin-Kennung bleiben davon unberührt.
