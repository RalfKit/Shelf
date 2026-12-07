# ADR 0004: Jellyfin-Verlauf

## Kontext

Gesehene Filme und Folgen entstehen in Jellyfin. Shelf soll sie übernehmen, auch wenn ein einzelnes Ereignis verloren geht, und manuelle Sichtungen zusätzlich erlauben.

## Entscheidung

Der laufende Weg ist ein Jellyfin-Webhook-Plugin. Ein periodischer Abgleich holt nach, was der Webhook verpasst hat, zum Beispiel weil Shelf aus war. Beides schreibt Sichtungen mit der Quelle `jellyfin`. Manuelle Einträge haben die Quelle `manual`. `jellyfin_event_id` nimmt, sobald das Plugin-Format feststeht, eine stabile Kennung auf, damit derselbe Jellyfin-Vorgang nicht doppelt landet. Ob eine Sichtung an Jellyfin zurückgemeldet wurde, steht in `reported_to_jellyfin`.

## Konsequenzen

Der Abgleich muss bereits übernommene Vorgänge erkennen. Solange die Ereignis-Kennung nicht festliegt, darf der Abgleich nicht blind jede Sichtung neu anlegen. Manuelle Einträge ohne Jellyfin-Kennung bleiben davon unberührt.
