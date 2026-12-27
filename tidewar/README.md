# Tidewar – Hex Tactics

Rundenbasiertes Hex-Strategiespiel im Browser (Land, Luft, See). Reines HTML, CSS und JavaScript: kein Build-Schritt,
keine Abhängigkeiten, keine fremden Dateien. 3D-Modelle, Werkstoffe, Landschaft, Wolken, Explosionen, Musik, Geräusche und
Porträts entstehen im Code.

Tidewar is free and open source, released under the [MIT License](../LICENSE).

![Mission „Nineteen Days“: Saltgate vor dem Angriff, oben der Fahrplan des Meeres](../docs/bilder/karte.jpg)
![Kampfszene: Ein Panzer hat einen Spähwagen in Brand geschossen](../docs/bilder/kampf.jpg)

## Starten
`index.html` im Browser öffnen, ein Doppelklick genügt. Ins Netz stellen über GitHub:
*Settings → Pages → Deploy from a branch → main / (root)*.

Am schönsten in Chrome oder Edge mit Grafikkarte. Das Spiel misst mit und stellt sich selbst ein: Wird es zäh, rechnet es erst
etwas kleinere Bilder, dann geht es eine der vier Stufen (*Low* bis *Ultra*) zurück, und notfalls übernimmt eine 2D-Karte, ebenso ohne
WebGL 2. Beides lässt sich unter *Settings → Picture* auch fest wählen; *Frame rate* zeigt dort, wie flüssig es läuft.

## Das Spiel in fünf Sätzen
Jede Runde plant eine Seite ihre **Züge**, die andere ihre **Angriffe**, gleichzeitig und verdeckt; danach tauschen die Rollen.
Schaden ist nie Zufall: Was die Vorschau zeigt, passiert auch, solange der gegnerische Kommandeur nicht dazwischenfunkt. Fällt
ein Ziel, halten alle übrigen Schützen das Feuer. Das Meer hält sich an einen **Fahrplan**: Bei Ebbe wird die Bucht zur Straße
und Schiffe sitzen fest, bei Flut verschwinden die Strände, und wer noch darauf steht, geht langsam unter. Kommandeure geben
aus Kommandopunkten Befehle, die ein Gefecht drehen können. Gewonnen hat, wer das Hauptquartier nimmt oder als Letzter steht.

- **Kampagne**: acht Missionen mit eigener Geschichte, Vorspann, Entscheidungen und je drei Orden
- **Gefecht** gegen vier Stufen der KI auf 18 Karten oder auf Zufallskarten (gleicher Code = gleiche Karte)
- **Zu zweit an einer Tastatur**: Der Bildschirm ist geteilt, jeder hat seine Hälfte und seine Tasten, beide planen gleichzeitig.
  Auch mit Nebel des Krieges
- **Fernpartie per Brief**: Jede Runde wird ein kurzer Text, den man sich per Messenger schickt. Dafür braucht es keinen
  Server, es läuft also auch auf GitHub Pages
- Kampagne, Gefecht und Zweierpartie merken sich je einen eigenen Spielstand, Fernpartien laufen beliebig viele nebeneinander
- Fünf Landschaften, Wetter, Tag und Nacht, Ruinen, Nachschubkisten und etwas, das unter der Bucht wohnt

## Bedienung
Maus, Finger, Tastatur und Gamepad. Alle Tasten stehen im Spiel unter *Manual → Controls*, die wichtigsten:

| Taste | Wirkung |
| --- | --- |
| Linksklick · Rechtsklick | auswählen und befehlen · abwählen |
| Ziehen · Mausrad · `,` `.` | Karte schieben · zoomen · drehen |
| `Leertaste` | Planung abschließen, weiter, vorspulen |
| `Tab` | nächste Einheit ohne Befehl |
| `S` | die gewählte Einheit bleibt mit Absicht stehen oder hält ihr Feuer |
| `T` | der Stab füllt fehlende Befehle auf |
| `1` `2` `3` | Befehle des Kommandeurs |
| `G` | Gefahrenbereich der Gegner |
| `Strg Z` `Strg Y` | zurück, wiederholen |

**Zu zweit** gilt nur die Tastatur. Jeder hat vier Richtungen und eine Aktionstaste. Was sie gerade bewirkt, steht in jeder Hälfte
unten; wer sie hält, sieht es rund um den Cursor.

![Geteilter Bildschirm: Links zeigt das Rad um den Cursor, was Leertaste und Richtung gerade bewirken, rechts zielt Cinder auf ein Jagdflugzeug](../docs/bilder/zu-zweit.jpg)

| Spieler 1, links | Spieler 2, rechts | Wirkung |
| --- | --- | --- |
| `W` `A` `S` `D` | `↑` `←` `↓` `→` | Cursor bewegen, zwei zugleich: schräg |
| `Leertaste` | `Enter` | auswählen, befehlen |
| `Leertaste` + `W` | `Enter` + `↑` | ziehen oder angreifen, mit dieser Einheit oder der nächsten ohne Befehl |
| `Leertaste` + `A` | `Enter` + `←` | bauen, reparieren, entladen, zurücknehmen; gibt es da nichts: alle Befehle |
| `Leertaste` + `D` | `Enter` + `→` | einen Schritt zurück; ist nichts gewählt: fertig |
| `Leertaste` + `S` | `Enter` + `↓` | ganze Karte und zurück |

Spieler 2 kann auch den Ziffernblock nehmen. Nach jeder Planung läuft die Runde groß für beide, im Nebel sieht sie jeder in seiner
Hälfte (*Settings → Play → Two players watch a round*).

## Aufbau
Zuerst [docs/ARCHITEKTUR.md](../docs/ARCHITEKTUR.md) lesen: Dateien, Schnittstellen und Regeln, an die sich alle halten.

| Dateien in `js/` | Inhalt |
| --- | --- |
| `data.js` | alle Zahlen: Einheiten, Gelände, Gezeiten, Wetter, Kommandeure – **hier wird ausbalanciert** |
| `hex.js rules.js map.js mapgen.js sim.js plan.js` | Spielregeln, Karten, Ablauf einer Runde (läuft auch ohne Browser) |
| `ai.js campaign.js` | Computergegner, Missionen und Dialoge |
| `play.js save.js net.js` | Ablauf einer Partie, Spielstände, Fernpartie |
| `gl.js glsl.js post.js pace.js` | 3D-Grundlage: Ablauf eines Bildes, Licht, Nachbearbeitung, Selbsteinstellung |
| `mats.js skin.js shape.js models.js props.js army.js` | Werkstoffe, Modelle, Einheiten in Bewegung |
| `sky.js terrain.js ground.js sea.js meadow.js nature.js flora.js table.js` | Himmel, Landschaft, Meer, Wiese, Bäume, Kartentisch |
| `fx.js stage.js view3d.js` | Explosionen und Wetter, Kamera, Regie auf der Karte |
| `cinema.js film.js` | Kampfszenen und Titelbild, Vorspann der Kampagne |
| `classic.js` | 2D-Darstellung mit den Zeichnungen der ersten Fassung |
| `tween.js tags.js` | Uhr und Schilder für beide Darstellungen |
| `audio.js score.js sfx.js` | Mischpult, Musik, Geräusche |
| `ui.js menu.js art.js mini.js input.js` | Oberfläche, Menüs, Porträts und Symbole, Übersichtskarte, Eingabe |
| `duo.js split.js seat.js` | zwei an einer Tastatur: Ablauf, geteilter Bildschirm, ein Platz |
| `tally.js` | Zähler, siehe [Wie oft wird gespielt?](#wie-oft-wird-gespielt) |
| `main.js` | Start, Bildschleife, Tonregie (wird zuletzt geladen) |

**Einheit ändern:** eine Zeile in `data.js`: Kürzel, Name, Kosten, Verteidigung, Bewegung, Reichweite, Klasse, Angriff gegen
Infanterie, Fahrzeuge, Panzer, Helis, Jets, Schiffe, U-Boote (a = 10, b = 11), Sicht, Fortbewegung, Merkmale.
**Karte bauen:** Textkarte in `map.js` oder `mapgen.js`, ein Zeichen je Feld; `Maps.check` meldet, was nicht stimmt.
**Porträts und Symbole:** nicht in `art.js` ändern, sondern in `tools/portraits/`, siehe die Anleitung dort.

## Wie oft wird gespielt?
Das steht auf der **[Auswertung](https://kerfro.github.io/TideWar/tidewar/stats.html)**, im Spiel unter *Credits* verlinkt: Starts und
Partien insgesamt, heute, in 7 und in 30 Tagen, dazu Verlauf, Spielarten, Siegquote, Kampagne, Spielzeit, Geräte und Bildrate, auf
Wunsch als CSV. Gezählt wird seit dem 27. Dezember 2026, über alle Fassungen des Spiels hinweg; frühere Starts kennt niemand.
Neue Zahlen erscheinen nach etwa zehn Minuten.

**Nach dem Zusammenführen passiert alles von selbst.** So siehst du in zwei Minuten, ob es läuft:

1. Unter *Actions* hat der Workflow „Zähler“ einen grünen Haken. Ein Klick darauf zeigt, was bisher gezählt ist.
2. Unter *Releases* liegt „Zähler (bitte nicht löschen)“ mit gut fünfzig winzigen Dateien.
3. Das Spiel unter seiner echten Adresse öffnen: Rund zehn Minuten später steht auf der Auswertung ein Start mehr.

| Wenn es nicht läuft | hilft |
| --- | --- |
| *Actions* ist abgeschaltet | *Settings → Actions → General → Allow all actions*, danach *Actions → Zähler → Run workflow* |
| „Der Workflow darf hier nicht schreiben“ | ebendort *Workflow permissions → Read and write permissions*, danach noch einmal starten |
| *Actions* soll abgeschaltet bleiben | `node tools/zaehler/zaehler.mjs --dateien zaehler` legt alle Dateien in einen Ordner. Unter *Releases → Draft a new release* den Tag `zaehler` anlegen, die Dateien hineinziehen, *Set as a pre-release* ankreuzen, veröffentlichen. Gezählt wird dann genauso, nur der Verlauf je Tag fehlt |

**So geht es:** GitHub merkt sich zu jeder Datei eines Releases, wie oft sie geladen wurde. Im Release `zaehler` liegt je Kennzahl eine
Datei; startet jemand das Spiel, lädt es nebenbei `start`. Der Workflow läuft nach jeder Veröffentlichung und jede Nacht, ergänzt
fehlende Dateien und schreibt den Stand auf den Zweig `stats`; an `main` ändert er nichts. Die Zahlen hängen deshalb nicht an der
Fassung des Spiels. Selbst ein gelöschtes Release kostet nur, was seit der letzten Nacht dazukam.

**Was über Spieler bekannt wird:** nur Summen, keine Kennung, keine Cookies. Gezählt werden Starts, Art des Geräts und ob es neu ist,
begonnene Partien nach Art, Schwierigkeit und Landschaft, ihr Ausgang, Anläufe und Siege je Mission, Spielzeit in Schritten von zehn
Minuten, Darstellung, Bildrate, ob jemand den Vorspann zu Ende sieht, und Abstürze. Außer GitHub, wo das Spiel ohnehin liegt, ist
niemand beteiligt; dort ist wie bei jedem Aufruf die IP-Adresse zu sehen. Abschalten lässt es sich im Spiel unter *Settings → Play →
Anonymous play counter*, auch „Do Not Track“ und „Global Privacy Control“ im Browser gelten. In Kopien, beim Entwickeln und in Tests
zählt nichts.

- **Etwas Neues zählen:** eine Zeile in `LIST` am Anfang von `js/tally.js` und an der passenden Stelle im Spiel `Tally.hit("name")`.
  Datei, Verlauf und Auswertung folgen von selbst. Namen danach nie ändern, sonst beginnt die Zahl von vorn.
- **Neue Adresse, neuer Name des Repos:** `HOSTS` und `REPO` in `js/tally.js`, dazu die Zeile mit `if:` in
  `.github/workflows/zaehler.yml`.
- **Ganz abschalten:** `HOSTS = []` in `js/tally.js` und *Actions → Zähler → ⋯ → Disable workflow*.

## Testen
Nötig sind nur Node ab Version 22 und Chrome oder Edge. Alles zusammen dauert auf einem schnellen Rechner sechs bis
sieben Minuten; auf einem langsameren hilft `--test-concurrency=1`:

```
node --test --test-concurrency=4 "tests/*.test.mjs"
```

Einzeln geht es schneller, etwa `node --test tests/core.test.mjs` nach einer Änderung an den Regeln oder
`node --test tests/e2e.test.mjs` für das ganze Spiel im Browser. Ob eine Änderung an den Zahlen fair bleibt, zeigt
`node tests/balance.mjs`: Die KI spielt hunderte Partien gegen sich selbst. `node tests/affe.mjs` lässt zehn Zufallsspieler
wild durchs Spiel klicken und findet Abstürze, an die kein Test gedacht hat, `node tests/feldzug.mjs` spielt die ganze
Kampagne von der ersten bis zur letzten Mission durch. Bildschirmfotos ohne Handarbeit macht
`node tests/shot.mjs bild.png --query "quick=k1"`.

Zum Ausprobieren im Browser: `index.html?quick=k1` springt sofort ins Gefecht (`&lvl=4` gegen den stärksten Gegner,
`&mode=hot` zu zweit, `&intro` mit der Kamerafahrt zu Beginn), `?mission=light` in eine Mission, `?film` zeigt den Vorspann.
`?view=2d` und `?gfx=low|mid|high|ultra` legen die Darstellung fest, `?mute` schaltet den Ton ab.

## Zusammen entwickeln
1. Pro Änderung ein eigener Branch: `git checkout -b neue-einheit`
2. In `index.html` jedes `?v=` um eins erhöhen. GitHub Pages lässt Browser Dateien zehn Minuten lang behalten; ohne neue
   Nummer mischen sie alte mit neuen, und das Spiel startet nicht.
3. Tests laufen lassen, committen, pushen, Pull Request öffnen.
4. Vor dem Merge kurz gegen die KI spielen. Grafikfehler findet kein Test.

Wer mit Claude weiterbaut: `CLAUDE.md` im Hauptordner sagt ihm das Nötigste und wohin er schauen soll.

Spieltexte sind Englisch, Kommentare und Doku Deutsch. Code, der beim Laden sofort ausgeführt wird, gehört in `main.js`.
