# Tidewar

Rundenbasiertes Hex-Strategiespiel im Browser. Reines HTML, CSS und JavaScript: kein Build-Schritt, keine Abhängigkeiten.

- Vor einer Änderung `docs/ARCHITEKTUR.md` lesen: Dateien, Schnittstellen, Spielregeln, Geschichte und Ton.
- Spieltexte sind Englisch, Kommentare, Doku und Commits Deutsch.
- Das Spiel läuft per Doppelklick auf `tidewar/index.html` und auf GitHub Pages: klassische `<script>`-Dateien, keine Module,
  nichts aus dem Netz.
- Zahlen zum Ausbalancieren stehen in `tidewar/js/data.js`. `tidewar/js/art.js` ist erzeugt, geändert wird in `tools/portraits/`.
- Vor dem Commit alles testen: `node --test --test-concurrency=4 "tests/*.test.mjs"` (Node ab 22, Chrome oder Edge, gut vier
  Minuten). Zwischendurch genügt die passende Reihe, etwa `node --test tests/core.test.mjs`.
- Nach Änderungen an Zahlen, KI oder Kampagne zusätzlich `node tests/balance.mjs` und `node tests/feldzug.mjs`.
- Grafikfehler findet kein Test. Bilder machen und ansehen: `node tests/shot.mjs bild.png --query "quick=k1"`.
- Geht eine Änderung online, in `tidewar/index.html` jedes `?v=` um eins erhöhen. Sonst mischen Browser alte und neue Dateien,
  und das Spiel startet nicht.
