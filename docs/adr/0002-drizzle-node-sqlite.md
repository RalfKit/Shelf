# ADR 0002: Drizzle 1.0 RC mit node:sqlite

## Kontext

Shelf läuft unter Node 26, lokal mit fnm und im Container ohne Compiler-Werkzeuge. Der SQLite-Zugriff soll an beiden Stellen derselbe sein.

## Entscheidung

Die Datenbank ist das in Node eingebaute `node:sqlite`. Drizzle spricht es über `drizzle-orm/node-sqlite` an. `drizzle-orm` und `drizzle-kit` sind auf `1.0.0-rc.6` gepinnt. Die stabile Linie 0.45.4 exportiert diesen Treiber nicht.

## Konsequenzen

Es gibt kein natives Addon und damit keinen Build-Schritt im Image. Bis zur stabilen 1.0 bleiben die beiden Pakete auf dieser RC. Ein Wechsel des Treibers wäre eine neue Migration der Anbindung, nicht des Tabellenmodells.
