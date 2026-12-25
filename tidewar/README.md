# Tidewar – Hex Tactics

Rundenbasiertes Hex-Strategiespiel im Browser (Land, Luft, See). Reines HTML, CSS und JavaScript, ohne Build-Schritt.

## Starten
`index.html` im Browser öffnen. Online spielen über GitHub: *Settings → Pages → Deploy from a branch → main / (root)*.

## Aufbau
| Datei | Inhalt |
|---|---|
| js/data.js | Einheiten, Werte, Gelände – hier wird ausbalanciert |
| js/map.js | Karten und Startaufstellung |
| js/rules.js | Bewegung, Kampf, Reparatur, Sonar |
| js/ai.js | Computergegner |
| js/render.js | Grafik und Gefechtsfenster |
| js/audio.js | Musik und Effekte |
| js/ui.js | Menüs, Eingabe, Zoom |
| js/net.js | Online-Modus und Spielstand |
| js/main.js | Zustand und Start (wird zuletzt geladen) |

Einheitenzeile in data.js: Kürzel, Name, Kosten, Verteidigung, Bewegung, Reichweite, Klasse, Angriff gegen Infanterie, Fahrzeuge, Panzer, Helis, Jets, Schiffe, U-Boote (a = 10, b = 11).

## Zusammen entwickeln
1. Pro Änderung ein eigener Branch: `git checkout -b neue-einheit`
2. Committen, pushen, Pull Request öffnen.
3. Vor dem Merge kurz gegen die KI spielen.

Neue Funktionen dürfen in jede Datei. Code, der beim Laden sofort ausgeführt wird, gehört in main.js.

## Offen
- Der Online-Modus läuft nur in der Claude-Version; auf GitHub braucht er ein eigenes Backend.
- Transporter, Flugplätze, Hauptquartier, filmreifere Musik.
