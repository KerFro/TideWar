# Porträts und Zeichen bauen

`tidewar/js/art.js` ist erzeugt, die Quelle ist dieser Ordner. Das Spiel selbst braucht ihn nicht. Zum Bauen genügt Node ab Version 22.

```
node tools/portraits/build.mjs              alle Figuren rechnen (rund 40 s auf 32 Kernen)
node tools/portraits/build.mjs nyx pell     nur diese, der Rest bleibt (je Figur 5 bis 10 s)
node tools/portraits/build.mjs --template   nichts rechnen, nur art.src.js übernehmen (sofort)
```

Jede Figur ist eine Skulptur aus Abstandsformeln. Der Bau beleuchtet sie, teilt das Licht je Stoff in fünf Töne und zeichnet deren Ränder als Kurven nach. Augen, Brauen, Mund und Falten zeichnet erst `art.js`, für jede Stimmung neu. Ein Bau ohne Änderung ergibt dieselbe Datei (geprüft mit Node 24.13; andere Versionen könnten in der letzten Stelle anders runden).

| Datei | Inhalt |
| --- | --- |
| `art.src.js` | Vorlage von `art.js`: `CAST` Farben und Stimmungen, `SCENE` Hintergründe, `ICON` Symbole, `CREST` Wappen, `ORDER` Orden, `WORD` Schriftzug. Marken wie `/*@nyx.head*/` füllt der Bau. |
| `figures/` | je Figur Kopfmaße, Haltung, Haar, Kleidung und Tonstufen |
| `lib/figure.mjs` | setzt eine Figur zusammen und erklärt, was ihre Datei enthält |
| `lib/head.mjs`, `body.mjs`, `hats.mjs` | Kopf mit allen Maßen, Rumpf mit Kragen und Falten, Schirmmütze |
| `lib/sdf.mjs` | Grundformen, Verschmelzen, Schneiden |
| `lib/march.mjs`, `tones.mjs`, `trace.mjs` | Strahlrechner, Tonstufen, Nachzeichnen |
| `build.mjs`, `pack.mjs`, `lib/worker.mjs` | Ablauf, Packen und Einsetzen, Verteilen auf die Kerne |

## Ändern

- **Stimmung:** `CAST.<figur>.mood` in `art.src.js`, dann `--template`. Die Kürzel (`up`, `bi`, `mc` …) stehen dort unter „Gesichtszüge“.
- **Farbe:** `CAST.<figur>.pal`, je Stoff von dunkel nach hell, dann `--template`.
- **Hintergrund, Symbol, Wappen, Orden:** `SCENE`, `ICON`, `CREST`, `ORDER`, dann `--template`.
- **Gesicht, Haar, Kleidung, Licht:** `figures/<figur>.mjs`, dann diese Figur bauen. Eine Einheit sind 10 cm, `y = 0` ist die Augenlinie, `z` die Blickrichtung. Bei den Kopfmaßen (`dims`) sind 0,02 schon viel.
- **Neue Figur:** eine ähnliche Datei in `figures/` kopieren und umbauen, in `art.src.js` unter demselben Namen je einen Eintrag in `CAST` (mit ihren Marken) und `SCENE` anlegen, bauen. Danach in `CO` (`tidewar/js/data.js`) und in `WHO` (`tests/art.test.mjs`) eintragen.

## Ansehen und prüfen

`tests/dev/art.html` im Browser öffnen, zum Beispiel mit `?show=faces&who=nyx&h=480,72`; alle Filter stehen oben in der Datei. Immer auch bei 72 Pixel Höhe ansehen.

`node --test tests/art.test.mjs` prüft unter anderem, dass ein Porträt unter 14 KB und `art.js` unter 110 KB bleibt und dass `art.js` zur Vorlage passt. Wird eine Figur zu groß, helfen in ihrer Datei höhere Werte für `tol`, `min` und `tmin` (erklärt in `lib/tones.mjs`).
