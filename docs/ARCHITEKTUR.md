# TideWar – Bauplan

Rundenbasiertes Hex-Strategiespiel im Browser. Reines HTML/CSS/JS: **kein Build-Schritt, keine
Abhängigkeiten, keine fremden Dateien, keine Netzwerkzugriffe** (einzige Ausnahme: der Zähler, §22).
Alles (3D-Modelle, Texturen, Musik, Geräusche, Porträts) entsteht im Code. Das Spiel muss per Doppelklick
(`file://`) und auf GitHub Pages laufen.

Sprache: **Spieltexte Englisch, Kommentare und Doku Deutsch.** Anführungszeichen `"`, 2 Leerzeichen,
Semikolon, Zeilen bis ~115 Zeichen, sprechende kurze Namen, Kommentare nur, wo sie etwas erklären.

## 1. Dateien und Ladereihenfolge

Klassische `<script>`-Dateien ohne `import`/`export`. **Jede Datei definiert genau eine globale Konstante** (IIFE);
Ausnahmen sind `data.js` (lauter Zahlen), `campaign.js` (dazu `CAST`) und `main.js` (dazu `View`). Dateien dürfen erst beim
Aufruf (nicht beim Laden) auf später geladene zugreifen. In `index.html` trägt jede die Nummer der Fassung (`?v=2`), siehe
`tests/pages.test.mjs`; sie steigt mit jeder Veröffentlichung.

| Datei | Global | Aufgabe |
| --- | --- | --- |
| `data.js` | `UN AT TR MC CO …` | alle Zahlen: Einheiten, Gelände, Gezeiten, Wetter, Kommandeure |
| `hex.js` | `Hex` | Hex-Geometrie, Wegsuche, Zufall mit Zustand in `o.rng` |
| `rules.js` | `Rules` | reine Abfragen auf dem Spielstand: Reichweite, Sicht, Kampf, Gezeiten |
| `map.js` | `Maps` | klassische Karten, Textformat, Ausstattung, Prüfung |
| `mapgen.js` | `Gen` | Zufallskarten und handgebaute Gefechtskarten |
| `sim.js` | `Sim` | eine Runde ausrechnen → Ereignisliste |
| `plan.js` | `Plan` | Planungsphase: was darf man befehlen (für Oberfläche und KI) |
| `ai.js` | `AI` | Computergegner |
| `campaign.js` | `Campaign CAST` | Missionen, Dialoge |
| `save.js` | `Save` | Spielstände, Fortschritt, Einstellungen |
| `glsl.js` | `GLSL` | gemeinsame Shader-Bausteine: Block `Env`, Licht, Schatten, Spiegelung, Werkstoffe, Dunst |
| `sky.js` | `Sky` | Shader des Himmels, auch Quelle aller Spiegelungen |
| `skin.js` | `Skin` | Shader der Modelle: Lack, Metall, Ziegel …, gebrochene Kanten, Schmutz, Nässe |
| `gl.js` | `GL` | WebGL2-Grundlage: Gütestufen, Programme, Schatten, Verdeckung, Stapelzeichnen, Ablauf eines Bildes |
| `mats.js` | `Mats` | backt die Werkstoffbilder (Gras, Fels, Beton, Lack …) |
| `post.js` | `Post` | Nachbearbeitung: Lichtstrahlen, Tiefenunschärfe, Überstrahlen, Farbe, Schärfen |
| `shape.js` | `Shape` | Modellbaukasten (Kästen, Zylinder, Rümpfe …) |
| `models.js` | `Models` | 3D-Modelle aller Einheiten |
| `props.js` | `Props` | Gebäude, Bäume, Felsen, Kisten |
| `ground.js` | `Ground` | Shader des Bodens und der Schnittkanten |
| `sea.js` | `Sea` | Shader des Wassers |
| `flora.js` | `Flora` | Shader von Bewuchs und Kleinzeug |
| `terrain.js` | `Terrain` | Landschaft: Höhenmodell, Netze, Bewuchs, Bauten, Kartentisch, Ablauf |
| `fx.js` | `Fx` | Partikel, Geschosse, Explosionen, Wetter |
| `tween.js` | `Tween` | Zeitverläufe; einzige Uhr aller Darstellungen |
| `tags.js` | `Tags` | Schilder über der Karte (HP, Rang, Zustände, steigende Zahlen), Markierungsfarben |
| `army.js` | `Army` | Einheiten in 3D: Haltung, Fahrt, Rückstoß, Dünung, Untergang, freigestellte Bilder |
| `stage.js` | `Stage` | Kamera, Pfade, Zielkreise und Standringe |
| `view3d.js` | `Render` | 3D-Darstellung: führt Ereignisse vor, hält Figuren und Spielstand zusammen |
| `cinema.js` | `Cinema` | Kampfszenen, Auftakt und Schlussbild einer Partie, Regie hinter dem Titelbild |
| `film.js` | `Film` | Vorspann der Kampagne |
| `classic.js` | `Classic` | 2D-Darstellung (Rückfall ohne WebGL2, Ansicht des Originals) |
| `mini.js` | `Mini` | Übersichtskarte im Stil einer Seekarte |
| `audio.js` | `Snd` | Mischpult, Hall, Begrenzer, vorgerechnete Klänge |
| `score.js` | `Score` | Musik |
| `sfx.js` | `Sfx` | Geräusche und Umgebung |
| `play.js` | `Game` | Spielablauf: Auswahl, Befehle, Runden, Abspielen |
| `art.js` | `Art` | Porträts, Wappen, Orden, Symbole (SVG) |
| `net.js` | `Net` | Partien auf zwei Geräten |
| `ui.js` | `UI` | Bedienoberfläche im Spiel |
| `menu.js` | `Menu` | Titel, Kampagne, Gefecht, Einstellungen, Handbuch, Auswertung |
| `input.js` | `Input` | Maus, Touch, Tastatur |
| `tally.js` | `Tally` | Zähler: Starts, Partien, Spielzeit (§22); die Liste darin gilt auch für `stats.html` und `tools/zaehler/` |
| `main.js` | `App View` | Start, Bildschleife, Partien beginnen und beenden, Tonregie |

`data … campaign` sind der **Kern**: ohne DOM, ohne `Math.random`, ohne `Date`. Gleicher Stand + gleiche
Befehle = exakt gleiches Ergebnis (Online-Modus, Wiederholungen, Spielstände).

## 2. Spielidee in Kürze

- Jede Runde plant **eine Seite Züge, die andere Angriffe**, gleichzeitig und verdeckt. Dann werden zuerst
  die Angriffe ausgewertet (alle aus dem Stand zu Beginn, Reihenfolge egal), danach ziehen die Überlebenden.
  Nächste Runde tauschen die Rollen. `S.mp` = ziehende Seite; Rolle: `Plan.role(S, p)` → `"M"` oder `"A"`.
- **Schaden ist ohne Zufall.** Die Vorschau (`Plan.fore`) stimmt genau. Dazwischenkommen kann nur ein Kommandeursbefehl
  des Gegners (in Missionen auch das Drehbuch): Er wirkt vor den Angriffen und bleibt bis dahin geheim.
- **Gezeiten** sind der Kern: Ebbe (−1) legt Watt frei (Landweg!) und lässt Schiffe dort auflaufen, Flut (+1)
  überspült Strände; Landeinheiten im Wasser waten, kämpfen nicht und verlieren 3 HP je eigener Zugrunde.
  Der Fahrplan ist immer bekannt (`Rules.tideAt(S, rd)`, `Rules.tideNext(S)`).
- Kommandeure mit Passivwirkung und drei Befehlen aus Kommandopunkten (CP, höchstens 12).
- HQ-Eroberung: Infanterie muss die nächste eigene Zugrunde noch darauf stehen. Weitere Modi: Domination
  (Radarstationen bringen nach jeder zweiten Runde Punkte), Rundenlimit, Missionen.
- Nebel des Krieges, Hinterhalte, Tag und Nacht, Wetter, Ruinen, Nachschubkisten, Leviathan, Veteranen mit Namen.

## 3. Kern

Kopf von `sim.js` beschreibt Spielstand und Befehle vollständig. Kurzfassung:

- Feld `S.G[r * S.W + c]` = `{ c, r, t, o, fl, rd, q, look }`: Gelände (Schlüssel in `TR`), Besitzer 0/1/2, `fl` = fällt
  bei Ebbe trocken, `rd` = Straßen als Bits je Richtung, `q` = Ruine durchsucht. Wirksames Gelände bei
  aktuellem Pegel: `Rules.eff(S, t)` (`"s"` = Watt).
- `look` = besonderer Bau aus `LOOK` in `data.js` (`lighthouse gatehouse`): eigenes Aussehen und eigener Name, die Regeln
  bleiben die seines Geländes. Den Namen eines Felds liefert deshalb `Rules.called(S, t)`, nicht `TR`.
- Einheit in `S.U` = `{ id, k, p, c, r, c2, r2, hp, x, dig, f, in, st, nm, hero, ai }`. Große Einheiten belegen zwei
  Felder (`c/r` Bug, `c2/r2` Heck). `f` = Blickrichtung 0–5 (0 = Osten, im Uhrzeigersinn), `in` = Transporter.
- Nach jeder direkten Änderung an `S` muss `Rules.touch(S)` folgen (Zwischenspeicher).
- **Eine Runde** (`Sim.step`): Kommandeursbefehle, zuerst die ziehende Seite → Angriffe → Züge, Ein- und Ausladen,
  Eroberungen → Bauten → Rundenende (eingraben, reparieren, Flutschaden, Punkte; in geraden Runden handeln die
  Neutralen) → neue Runde (Einkommen, Pegel, Wetter, Nachschub, Leviathan).
- **Verdeckte Informationen:** Oberfläche, Darstellung und KI dürfen gegnerische Einheiten nur über
  `Rules.foes(S, p)` bzw. `!Rules.hid(S, u, p)` verwenden. Pläne des Gegners sind geheim. Auskünfte über den Gegner
  (Reichweite, Gefahrenkarte, Vorschau) rechnen mit `Rules.known(S, p)`, dem Stand ohne alles Verborgene: Sonst verriete die
  Reichweite eines Panzers den Späher, der ihm im Wald den Weg versperrt.
- **Öffentlich** sind auch im Nebel: wem ein Gebäude gehört, Belagerungen, durchsuchte Ruinen, Nachschubkisten. Welche
  Einheit dahintersteckt, bleibt verborgen (`o.hide`, §16).
- **Beim Planen** gilt `Sim.preview(S, p, Befehle)` (= `Plan.view`): der Stand, in dem der eigene Kommandeursbefehl schon
  gewirkt hat, gerechnet mit demselben Code wie in der Runde, auf Kopien. Nur Aufklärung fehlt darin, sonst wäre sie durch
  Planen und Zurücknehmen umsonst zu haben. `Plan.moves targets fore left unloads` bauen darauf auf. Wer erst durch den
  eigenen Befehl dazukommt, nimmt in dieser Runde noch keine Befehle an. `Plan.dud(S, p, l, i)` nennt den Grund, aus dem der
  Kommandeursbefehl i jetzt verpuffen würde (nach allem, was die Seite sieht), sonst `""`.
- **Von außen** kommt nichts ungeprüft hinein: `Sim.check(S, p, Befehle)` wirft unerlaubte Befehle heraus, `Sim.tame(opt)`
  aus fremden Regeln alles, was unbekannt oder ungültig ist. **Wer `Sim.create` eine neue Regel beibringt, trägt sie auch in
  `tame` ein**; sonst fällt sie in Fernpartien und in Adressen (`?opt=`) stillschweigend weg.
- **Bewegung:** `Rules.reach(S, u)` → `{ D: Kosten je Index, P: Vorgänger, lim }` · `Rules.way(S, R, i)` Weg dorthin ·
  `Rules.stand(S, u, i)` darf sie dort stehen bleiben? · `Rules.tail(S, u, path)` Felder, die sie am Ende belegt (große
  Einheiten zwei).

### Ereignisse (`Sim.step` liefert sie in Reihenfolge, `Sim.apply(V, e)` überträgt eins auf den Anzeigestand)

| `e.e` | Felder |
| --- | --- |
| `phase` | `k`: `attack`/`move`, `p` |
| `power` | `p, co, i` (Nummer des Befehls), `c, r` (Ziel), `cp` |
| `buff` | `b: { p, c, s, v, till }` |
| `tide` | `v` neuer Pegel, `f` erzwungen `{ v, from, till }` oder null, `by` Seite, die ihn erzwingt (0 = Mission, fehlt beim Fahrplan) |
| `fight` | `a, d` ids; `A, D` Zustand davor `{ id,k,p,c,r,c2,r2,hp,mhp,x,dig,nm }`; `n` Schaden, `q` Gegenschlag; `ha, hd` HP und `xa, xd` Erfahrung danach; `ds` Abstand; `fl` Umfasser; `amb` Hinterhalt; `f` Blickrichtung; `cp` Kommandopunkte danach |
| `hit` | `id, n, hp, why` (`flood wave strike mine`), `c, r` |
| `die` | `id, k, p, c, r, load` (ids der Ladung) |
| `gone` | wie `die`, dazu `why` (`rescue arrived away dive`): verlässt die Karte, ohne zu fallen |
| `heal` | `id, n, hp` · `xp`: `id, x` · `name`: `id, nm` · `dig`: `id, v` |
| `move` | `id, path [[c,r]…]`, `f`; mit `on` = steigt in Transporter `on` ein |
| `contact` | `id` läuft in verborgenen Gegner `by` auf `c, r`; danach folgt `fight` mit `amb` |
| `unload` | `v` Transporter, `id, c, r, f` |
| `spawn` | `u` (ganze Einheit), `why` (`build rise join ambush reinforce leviathan …`) |
| `cap` | `c, r, p, was, id` · `siege`: `c, r, p, id` · `relief`: `p` |
| `ruin` | `c, r, id, p, k` (`gold militia cp relic ambush mine`), `n` |
| `box` | `st` `call`/`land`/`open`, `c, r, at`; bei `open` zusätzlich `id, p, k` (`gold vet cp unit intel mine`), `n` |
| `fund` | `p, n, v` (Kontostand), `why` (`income capture build refund find bounty stolen`) · `cp`: `v` · `vp`: `v, n` · `reveal`: `p, till` · `stun`: `id, till` |
| `defect` | `id, p, load`: läuft samt Ladung zur Seite `p` über |
| `fizzle` | gescheiterter Befehl: `id, why` (`range stun aground way unload`), bei einem Bauauftrag statt `id` `c, r, p, k` mit `why` `yard` (Platz besetzt), `lost` (Werft verloren), `fund` (Geld weg) |
| `round` | `rd, mp` · `wx`: `on, k, till, next` · `omen`: `c, r` (Leviathan naht) |
| `say` | `who, t, mood`, im Auftakt auch `at` · `look`: `c, r` · `mis`: `v` (= `S.mis`) · `terrain`: `c, r, t` · `own`: `c, r, p` |
| `win` | `p, why` (`hq wiped points time` oder Missionstext), `rd` Runde der Entscheidung; `p: 3` = unentschieden |

Entschieden ist eine Partie, sobald `S.over` gesetzt ist: 1 oder 2 = Sieger, **3 = unentschieden** (Rundenlimit bei
gleichem Stand, beide zugleich vernichtet). Wer das Ergebnis auswertet, muss mit allen drei Werten rechnen.
`S.last` ist die Runde, in der die Entscheidung fiel, also die Zahl der gespielten Runden; `S.rd` kann dann schon eins weiter sein.

## 4. Missionen

`Sim.create(M, { mis: { id, flags, … } })` legt `S.mis` an. In jeder Runde ruft `Sim` `Sim.hook(S, wann, X)` auf:
`create` (einmal), `begin` (vor allem), `moved` (nach Zügen und Eroberungen), `end` (nach dem Rundenende der
laufenden Runde), `verdict` (mehrfach; hier Sieg prüfen), `round` (neue Runde hat begonnen).
**Der Haken muss deterministisch sein und darf Zustand nur in `S.mis` ablegen (reines JSON).**

`X` bietet: `S`, `ord[p]` (geprüfte Befehle; in `begin` dürfen sie geändert werden), `spawn({k,p,c,r,…}, why)`, `hurt(u, n, why)`, `pay(p, n, why)`,
`tide(v, n)`, `weather(k, n, next)`, `terrain(c, r, {…})`, `own(c, r, p)`, `turn(u, p)`, `gone(u, why)`,
`say(who, text, mood)` mit `mood` = `neutral smile grim angry shock`, `look(c, r)`, `mis()` (Änderung an `S.mis` melden),
`win(p, why)`, `ev` (Ereignisse der Runde bis hierher).

`S.mis`:

```js
{
  id, own: 1,            // own: Mission entscheidet Sieg und Niederlage selbst
  flags: {},             // aus früheren Missionen
  st: {},                // eigener Zustand der Mission
  obj: [{ id, t: "Retake the lighthouse", d: "wie man es erreicht", main: 1, st: "open" | "done" | "fail" | "hidden", n: 0, of: 3 }],
  zones: [{ id, n: "Evacuation", hex: [[c, r], …], p: 1 }],   // auf der Karte markiert
  clock: { n: "Reinforcements", at: 12 },                      // Countdown bis Runde
  ask: { p: 1, id, who, q: "…", opts: ["…", "…"] },            // Entscheidung; Antwort kommt als { t: "x", i }
  toll: null,                                                  // Nummer des Kommandeursbefehls, der hier alle Punkte kostet
  goal: { 2: [[c, r], …] },                                    // wohin die KI drängt
}
```

`campaign.js` liefert:

```js
Campaign.list = [{
  id, n, place, at: [x, y] /* 0..1 auf der Seekarte */, d, me: 1, co: ["holt", "brandt"], biome,
  brief: [{ who, t, mood }], win: [{…}], lose: [{…}], par: 14, medals: ["…", "…", "…"],
  open: [{ who, t, mood, at: [c, r] }],   // Gespräch auf der Karte vor der ersten Planung, at = Blick dorthin
  lvl: 2,                                 // empfohlene Stufe der KI
  pick: ["holt", …],                      // wenn vorhanden: Kommandeur frei wählbar
  make(flags) → { M, opt }          // opt für Sim.create, opt.mis inklusive
}]
Campaign.hook(S, when, X)           // campaign.js setzt Sim.hook selbst
Campaign.result(S) → { won, medals: [bool, bool, bool], flags }
```

Medaillen sammeln sich über alle Anläufe, im Profil (`Save.win`) wie im Merker `flags.stars` (ein Bit je Medaille), aus dem der
Epilog die Summe zieht. Eine Mission darf also Medaillen haben, die sich in einer einzigen Partie ausschließen.

Das Drehbuch einer Mission (`talk on sum`) beschreibt der Kopf von `campaign.js`. Gespräche kommen immer am Stück, höchstens
`BREATH` Zeilen je Runde; passt eines nicht mehr hinein, wartet es als Ganzes auf die nächste. Ein abgeschnittener Rest fiele erst
nach dem nächsten Abschluss, wenn die Befehle schon stehen, für die er gedacht war. `as` an einer Einheit benennt sie für diese
Mission um (`as: "Supply truck"`), ohne ihre Regeln zu ändern. Besondere Bauten setzt die Textkarte:
`Maps.parse({ …, look: { "13,4": "lighthouse" } })`. Wer weder Geld noch Einkommen hat, bekommt keinen Bauplatz angeboten;
Häfen und Fabriken sind in solchen Missionen nur Ziele.

## 5. KI

`AI.plan(S, p, lvl)` → Befehlsliste, die `Sim.check` unverändert durchlässt. `AI.think(S, p, lvl)` ist dasselbe als
Generator, der spätestens nach wenigen Millisekunden `yield`t (läuft, während der Mensch plant). Stufen 1 Cadet · 2 Officer ·
3 Commander · 4 Admiral. Kein Schummeln: nur `Rules.foes(S, p)`, keine Extra-Einnahmen.
Einheiten mit `ai: "hold"` ziehen nie, `"guard"` erst, wenn ein Gegner auf 4 Felder heran ist oder sie verletzt
wurden, `"rush"` stürmt auf Ziel bzw. HQ. `S.mis.goal[p]` nennt Felder, die die KI erreichen und halten soll.
Einzige Ausnahme für `"hold"`: Käme das Wasser, weicht der Posten auf das nächste trockene Feld aus und hält dort.

- **Gewichte** stehen in `BASE` und `LV` (je Stufe). Wer daran dreht, misst nach: `tests/balance.mjs`.
- **Eigenes HQ:** `dues` schätzt für jeden Gegner die Züge bis dorthin (`e.due`) und was es wert ist, ihn aufzuhalten
  (`e.rush`). Die Nächsten bleiben als Wache zurück, bis sie dem Anmarsch gewachsen sind (`u.home`).
- **Übers Meer:** `u.cut` heißt, zu Fuß führt auch bei Ebbe kein Weg zum gegnerischen HQ. Solche Einheiten gehen ans Ufer,
  steigen ein und landen, wo sie drüben eine Aussicht haben (`ferries`, `haul`, `foothold`). In Missionen gibt es das nicht,
  dort steht im Drehbuch, wer landet.
- **Vorherrschaft** (`opt.mode: "domination"`): Dort gelten zusätzlich die Gewichte `dom` der Stufe. Das gegnerische HQ zieht
  weniger, eine Radarstation zählt `mast`, und eine eigene bleibt besetzt, solange ein sichtbarer Eroberer oder Transporter sie
  bald erreicht (`peril`, `hold`). Cadet spielt auf jeder Karte gleich.
- **Bauplätze:** Wer auf der eigenen Fabrik steht, verhindert das Bauen. Ab `slip` Geld in der Kasse gilt so ein Feld deshalb wie
  steigendes Wasser (`u.trap`), beim Riesenpanzer auch für das Heck.
- **Schiffe** baut sie nur in Häfen, von denen aus sie einen Gegner erreichen, im Nebel gegnerisches Ufer (`share`). Am Binnensee
  also keine.
- **Was sie nicht weiß:** Alles, was ein Mensch an ihrer Stelle nicht sieht: was in fremden Transportern sitzt (sie rechnet mit
  Infanterie), wie voll die gegnerische Kasse ist, wer sich im Nebel versteckt, und wann der Leviathan kommt, bis er sich zwei
  Runden vorher ankündigt (`guess`). Der Test dazu ändert genau das und verlangt denselben Plan.
- **Admiral** spielt vier Pläne in Gedanken vier Runden weiter (`foresee`) und sechs, wenn dann eine Belagerung läuft.

**Der Stab** (Taste T, `Game.advise`) ist dieselbe KI für den Menschen: `AI.plan(T, p, 3, { w, by, hurt })` auf dem Stand `T` aus
`Plan.after(S, p, Befehle)` – alles schon Befohlene ist dort ausgeführt. `by`: Einheiten, die nichts mehr brauchen, `hurt`: schon
verplanter Schaden je Gegner, `w`: abweichende Gewichte (`pow: 0`: keine Kommandeursbefehle, die gibt nur der Mensch; `slip`: Vor
dem Wasser darf man auf die eigene Fabrik; `save`: Wem kein trockenes Feld bleibt, der steigt in einen Transporter daneben;
`stay`: Eine Fabrik, die sonst nächste Runde fällt, bleibt besetzt). `S.open = p` heißt: p sieht in diesem gedachten Stand alles,
was darin steht; mehr als p weiß, steht nicht darin (`Rules.known`). Dasselbe gilt für `Sim.preview`.

## 6. Karten

Aufbau siehe `map.js` (`parse` für Textkarten, `check` meldet Mängel). `Gen.list` = alle 18 Gefechtskarten
`{ id, n, d, biome, size, w, h, opt, make() → M }` (die fünf klassischen zuerst; `opt` = eigene Regeln der Karte, etwa
Startgeld und Fahrplan), `Gen.make({ seed, size, type, biome })` → Zufallskarte, gleicher Code (`KELP-4471`) = gleiche
Karte; `Gen.parse(code)` liefert die Angaben dazu, `Gen.code(Angaben)` den Code.
`Gen.TYPES`, `Gen.SIZES` für die Auswahl. `Gen.paint` malt eine Karte schön und groß (Vorschau im Menü, Lagebesprechung),
`Mini.draw` klein und schnell (Übersicht im Spiel, Auswertung).

**Gleiche Bedingungen:** Handgebaute und Zufallskarten sind punktsymmetrisch. Das geht nur mit gerader Zeilenzahl, sonst
verrutscht die Spiegelung um eine halbe Spalte. Die klassischen haben eine ungerade; dort dreht `even` in `map.js` die Hälfte
von Spieler 1 genau auf die von Spieler 2. Bleibt gemessen ein Vorteil, bekommt die schwächere Seite eine Einheit mehr
(`plus` in `map.js`, `"1:T5,6"` in der Aufstellung in `mapgen.js`). Hängt alles daran, wer zuerst über das Watt kommt,
hilft ein Vorlauf mit ungerader Rundenzahl: Dann betritt Seite 2 es bei jeder Ebbe zuerst (Borrowed Road).

**Ein Ende für jede Karte:** Wo sich die Fronten festfahren, gibt `opt` ein Rundenlimit oder Domination vor. Dort zählt jede
Radarstation `SIGNAL` Punkte, aber erst, wenn beide Seiten gezogen haben; sonst gewänne bei gleich vielen Stationen immer,
wer anfängt. Sind beide zugleich am Ziel und gleichauf, geht es weiter.

## 7. Klang

`audio.js` (`Snd`): `Snd.on()` startet bei einer Eingabe und liefert das Mischpult `D = { ctx, music, sfx, amb, ui, hall }`
(Eingänge zum Anschließen). `Snd.wave/bake` rechnen Klänge vor, `Snd.noise`, `Snd.dice(seed)`,
`Snd.volume(b, v)`, `Snd.duck(to, sec)` (Musik weicht aus), `Snd.dim(v)` (Gefecht hinter dem Titelbild in die Ferne rücken),
`Snd.quiet = true` (Ton ganz aus, Einstellung `quiet`; `Snd.on()` liefert dann null),
`D.wet[gruppe]` = Zugang zum Hall, `Snd.MIX` = Grundmischung der Gruppen, `Snd.bounce(sec, f)` rechnet offline. `Snd.room(sec, dunkel, rate)` rechnet einen
Hallraum; `rate` muss die des Kontexts sein, sonst bleibt das ganze Spiel stumm.
Messen: `node tests/audio.mjs out.wav --sec 20 --load audio,score --js "…" --spec out.png`.

**`Score`** (Musik): `cue(name, { bar })` wechselt taktgenau das Stück:
`title film camp brief plan battle night storm levi siege win lose`. `mood({ role: "M"|"A", heat: 0..1, night, tide, wx, side, danger })`
regelt Schichten des laufenden Stücks. `sting(name)` setzt kurze Akzente passend zur laufenden Tonart:
`round attack move capture lost kill power tide omen siege medal`. `stop(sec)`.
Für Bilder, die auf die Musik geschnitten sind (`film.js`): `soon(name)` zieht die Klänge eines Stücks vor und sagt, ob alle da
sind, `at(name)` ist die Stelle im laufenden Stück in Sekunden, `part(name, s)` der Abschnitt dazu und `cue(name, { at })` der
Einstieg dort.
`fill(D, cue, from, to, mood)` plant alle Noten eines Zeitfensters auf einem beliebigen Mischpult; Live-Betrieb und
Offline-Messung benutzen dieselbe Funktion.

**`Sfx`** (Geräusche): `play(name, { gain, pan, rate, delay })`, `at(name, c, r, o)` (Lautstärke und Richtung nach
Kamera, Position über `View.ear(c, r)` → `{ pan, gain }`), `loop(id, name, on, o)`, `amb({ tide, wx, night, biome, zoom })`
für die Umgebung, `gun(k)`/`motor(k)`/`boom(k)` → Name des passenden Klangs einer Einheit, `stopAll()`.
Namen: siehe Kopf von `sfx.js`.

`Score.ready()` und `Sfx.ready()` rechnen ihre Klänge im Hintergrund vor; `main.js` stößt das an, solange das Titelbild steht.

## 8. Tests

- `node --test --test-concurrency=4 "tests/*.test.mjs"` – alles (Anführungszeichen nötig). Einzeln: `node --test tests/core.test.mjs`.
  Ohne die Begrenzung startet Node so viele Dateien zugleich, wie der Rechner Kerne hat, jede mit mehreren Browsern; dann
  stocken die Bilder, und Messungen von Zeit und Ton schlagen fehl.
  Jede Reihe bleibt unter etwa einer Minute. Lange Prüfungen auf Threads verteilen
  (`tests/lib/pool.mjs`; Funktionen dafür liegen in Modulen ohne Tests, z. B. `tests/lib/games.mjs`), die ganz großen
  laufen nur mit `FULL=1`.
- Mehrere Reihen gleichzeitig laufen zu lassen ist in Ordnung (sie teilen nichts), Messungen von Bildraten nicht.
- `tests/e2e.test.mjs` spielt das fertige Spiel in echten Browsern durch: Menüs, Gefecht, Mission, ein Gerät für zwei,
  Fernpartie zwischen zwei Browsern, Speichern, zwei Fenster, Zurück-Taste, fremde Adressen, Handy, `file://`, ohne WebGL,
  nach Verlust der Grafikkarte. Schlägt ein Szenario fehl, nennt die Meldung ein Bild davon.
- `tests/net.test.mjs` und `tests/save.test.mjs` schicken Briefe, Einladungen und Spielstände, wie sie kein Spiel erzeugt:
  verstümmelt, falsch adressiert, mit gültiger Prüfsumme und unsinnigem Inhalt, dazu mehrere Fenster und gesperrten Speicher.
- `tests/resume.test.mjs` schließt das Fenster in ungünstigen Augenblicken (mitten in der entscheidenden Runde, zu zweit im Nebel,
  nach versiegeltem Brief) und prüft, dass danach jede Seite genau das weiß und sieht, was sie vorher wusste und sah.
- `tests/zaehler.test.mjs` prüft den Zähler von der Liste bis zur Auswertung gegen ein nachgestelltes GitHub (`tests/lib/github.mjs`), das
  ablehnt, was das echte ablehnt, und auf Wunsch bei jeder Anfrage ausfällt. `tests/lib/online.mjs` zeigt das Spiel im Browser unter
  seiner echten Adresse, ohne dass etwas ins Netz geht. Neue fremde Adressen verbietet `tests/pages.test.mjs`.
- `tests/mats.test.mjs` misst die Werkstoffbilder nach (Farbmittel, Höhen, Nähte, Relief), dass nie ein Bild ohne sie entsteht,
  und wie viel von der Seitenfarbe auf gealtertem Lack übrig bleibt.
- `tests/pages.test.mjs` lädt eine neue Fassung unter derselben Adresse nach, während der Browser die vorige noch im Speicher
  hat, wie es auf GitHub Pages vorkommt.
- `tests/fuzz.test.mjs` spielt Zufallspartien und prüft nach jeder Runde, was immer gelten muss (`sane` in
  `tests/lib/fuzz.mjs`); mehr kleine Bretter mit `BRETTER=5000`. Darin auch `clickGame`: Jemand bedient `Game` in jedem Augenblick
  irgendwie, beim Planen, beim Zusehen, beim Laden. Danach müssen Planung, Karte und Befehlsprotokoll stimmen; mehr davon mit
  `KLICKS=500`.
- `tests/ai.test.mjs` stellt die KI vor Lagen, in denen die richtige Antwort feststeht (HQ schützen, übers Meer landen, vor der
  Flut weichen), lässt die Stufen gegeneinander antreten und gegen Gegner mit nur einer Idee (`SCRIPTS` in
  `tests/lib/league.mjs`: lauter Panzer, Flotte, Flugzeuge, Eingraben, Handstreich per Transporter) und misst ihre Rechenzeit.
- `tests/campaign.test.mjs` spielt jede Mission mit einem Autopiloten (`BOOK` in `tests/lib/missions.mjs`), fehlerfrei und mit
  Fehlern, bei jeder Antwort auf jede Frage. Jede Medaille muss zu holen sein und jeder Dialog einmal fallen; mit `FULL=1` sind es
  je Mission 180 Partien. Nach Änderungen an KI, Zahlen oder Kampagne laufen lassen.
- `tests/film.test.mjs` sieht sich den Vorspann an: ganz, übersprungen in jeder Einstellung und auf jedem Weg, mit später Musik,
  bei verlorener Grafikkarte. Jede Einstellung wird in allen drei Güten vermessen (Helligkeit, schwarze Punkte, Kamera über
  Grund, Figuren auf dem Boden).
- `tests/landmark.test.mjs` nimmt Leuchtturm und Torhaus in 3D und 2D ein, mit `SHOT=pfad/anfang` legt es Bilder davon ab.
- `node tests/affe.mjs` lässt neun Zufallsspieler 45 s lang wild durchs Spiel klicken und meldet Fehler in der Konsole, hängende
  Phasen und eingefrorene Bilder (`--dauer 120 --saat 40 --n 4 --nur "mission=below"`). Er spielt in Echtzeit, also nie zweimal
  gleich: ein Werkzeug vor größeren Änderungen, kein Testlauf mit festem Ergebnis.
- `node tests/feldzug.mjs` spielt die ganze Kampagne im Browser durch, vom ersten Vorspann bis zum Epilog, und meldet Fehler,
  hängende Phasen und wachsenden Speicher; `--bilder ordner` legt von jeder Station ein Bild ab, `--handy` spielt mit Fingern auf
  390×844, `--ab ironclad` beginnt später. Dauert knapp drei Minuten.
- `tests/input.test.mjs` bedient das Spiel mit echten Ereignissen: Tastatur, Maus, Finger, Gamepad. `tests/view3d.test.mjs` prüft
  Kamera, freie Sicht der Kampfszenen, die offene See in jeder Güte und bei jedem Licht, die Küste am Kartenrand, ob die
  Seitenfarbe jeder Einheit bei jedem Wetter zu erkennen bleibt, und ganze Partien in 3D: Nach jeder Runde muss zu jeder Einheit
  genau eine Figur am richtigen Ort stehen. `tests/classic.test.mjs` leistet das für die 2D-Karte und zeichnet alle Einheiten,
  Gelände und Pegel. Fertige Lagen für beide (jede Einheit, jedes Gelände, jedes Ereignis einmal) stehen in `tests/dev/situ.js`.
  `tests/audio.test.mjs` misst Pegel, Stille und Knackser am Ausgang.
- `tests/lib/player.mjs`: `scene(name, opt, f)` startet Server und Browser für ein Szenario, `MOVER` rechnet im Browser gute
  Befehle aus. Auf Bilder warten, nicht auf Zeit: Unter Last vergehen zwischen zwei Bildern leicht 100 ms.
- Die Seiten in `tests/dev/` nehmen Schalter und sogar Code (`?js=…`) aus ihrer Adresse. Weil sie mit dem Repository im Netz stehen,
  gilt das nur am eigenen Rechner; neue Seiten lesen `location.search` genauso ein, sonst schlägt `tests/pages.test.mjs` an.
- `tests/dev/play3d.html?map=k1&…` zeigt die 3D-Darstellung ohne Oberfläche. Mit `hand=1` läuft keine eigene Uhr: `tick_(dt)`
  rückt vor, damit lassen sich ganze Partien in Sekunden durchrechnen.
- `tests/balance.mjs` lässt die KI gegen sich selbst antreten und zeigt Siege je Seite, Karte und Kommandeur. Unter 100 Partien
  je Karte ist ein Unterschied von 10 Punkten Zufall.
- `tests/lib/core.mjs`: `core(["mapgen"], ["Gen"])` lädt den Kern (plus weitere Dateien) in Node.
- `tests/lib/chrome.mjs`: steuert den installierten Chrome ohne Abhängigkeiten; `Page.front()` holt eine Seite nach vorn (nur
  dort gilt `document.hasFocus()`).
  `node tests/shot.mjs out.png --url tidewar/index.html …` macht Bildschirmfotos (Optionen im Kopf der Datei).
- Bilder immer selbst ansehen. Grafikfehler findet kein Test.

## 9. Geschichte und Figuren

**Welt.** Vor vierzig Jahren rückte der Mond näher. Seither laufen Ebbe und Flut in Stunden statt halben Tagen,
Küsten verschwinden und tauchen wieder auf, und wer den Gezeitenkalender liest, gewinnt Kriege. Im Süden die
**Meridian League** (blau): Hafenstädte, Fischer, Leuchtturmwärter; zerstritten, stur, frei. Im Norden der
**Cinder Pact** (rot): Industriestaaten über dem Wasser, Kohle, Stahl, Ordnung. Der Pakt baut den **Tidebreaker**,
eine Maschine, die die Gezeiten anhalten soll.

**Bogen.** Der Krieg beginnt mit dem Angriff auf den Leuchtturm Keeper's Point. Holt schlägt zurück, Okoro hält
Saltgate neunzehn Tage, Reyes wird hinter den Linien abgeschossen und findet heraus: Der Angriff war
inszeniert, von **Doctor Nyx**, die den Krieg braucht, um den Tidebreaker zu Ende zu bauen. Der hält die Flut
nicht an, er sammelt sie, für eine einzige Welle. Die Versuche haben etwas geweckt: den **Leviathan**. Stahl, der
an Ordnung glaubt und nicht an Massenmord, meutert; eine Mission spielt man auf seiner Seite, in Rot. Am
Ende stehen Liga und Meuterer gemeinsam vor der Maschine.

**Ton.** Trocken, menschlich, knapp. Kurze Sätze, etwas Galgenhumor, keine Phrasen, kein Pathos um seiner
selbst willen. Niemand erklärt, was man sieht.

| Kürzel | Figur | Stimme |
| --- | --- | --- |
| `holt` | Admiral Maren Holt, League | ruhig, Seemannssprache, trocken |
| `okoro` | Colonel Amara Okoro, League | warm, unbeugsam, spricht von ihren Leuten, nie von „Truppen“ |
| `reyes` | Captain Juno Reyes, League | schnell, frech, Pilotenfunk |
| `finch` | Ensign Pip Finch, League | junger Funker, führt durchs Spiel, nervös, klug, oft recht |
| `stahl` | General Viktor Stahl, Pact | förmlich, pünktlich, ehrenhaft; später Verbündeter |
| `brandt` | Marshal Oksana Brandt, Pact | präzise, zählt mit, loyal bis zuletzt |
| `nyx` | Doctor Selene Nyx, Pact | höflich, leise, erschreckend vernünftig |
| `pell` | Orrin Pell, Leuchtturmwärter | alt, eigensinnig, kennt jede Sandbank |

Geschlechter nur dort festlegen, wo es der Text oben tut (Okoro, Holt, Nyx: sie); sonst neutral schreiben.

## 10. Gestaltung

**Leitbild: Seekarte trifft Lagezimmer.** Das Schlachtfeld ist ein lebendes Modell auf dem Kartentisch der
Admiralität, die Oberfläche besteht aus Instrumenten: Gezeitenpegel, Kompass, Maßstabsleisten, Stempel.
Nicht: Neon-Science-Fiction, Glas-Kacheln, runde Pillen, Emoji, Verlaufstext.

Farben (CSS-Variablen in `style.css`): Tinte `#0a1722`, Tiefsee `#10293a`, Fahrwasser `#1d4a5f`, Papier `#efe5cf`,
Messing `#d8a54a`, Signalrot `#e24b38`, Grün `#6fb27a`; Meridian `#3e9bdc` (`--p1`), Cinder `#e2523a` (`--p2`), neutral
`#a9a08c` (`--p0`). Auf Papier gelten die dunkleren Fassungen `--q1` und `--q2`. Mit der Einstellung *Red-green colours*
(`html.cb`) wird Cinder bernsteinfarben, auch auf der Karte (`Army.team`, `classic.js`) und in der Übersicht (`Mini`).
Schrift: schmale serifenlose Systemschriften
`"Bahnschrift","DIN Alternate","DIN Condensed","Roboto Condensed","Arial Narrow",sans-serif`, Zahlen
`font-variant-numeric: tabular-nums`. Ecken 2 px, feine Linien 1 px, Skalenstriche wie auf Seekarten.
Kontrast mindestens 4,5:1 für Text, Bedienflächen mindestens 40 px auf Touch, `prefers-reduced-motion` beachten,
alles auch mit Tastatur. Spielerfarbe nie als einziges Merkmal (Seiten zusätzlich durch Form unterscheiden:
Meridian Kreis/Welle, Cinder Raute/Zahnrad).

## 11. 3D-Grundlage (`glsl.js`, `gl.js`, `mats.js`, `post.js`, `skin.js`, `shape.js`)

**Welt.** x Osten, y oben, z Süden; ein Hexfeld hat den Radius 1 (Breite 1,73), `Hex.pos(c, r)` liefert `[x, z]` der
Feldmitte. Höhen, abgestimmt auf die Regeln:

| | y |
| --- | --- |
| Wasserstand Ebbe / Mittel / Flut | −0,22 / 0 / +0,22 (gleitet beim Wechsel) |
| Grund: tief / flach / Watt (`fl`) | −1,2 / −0,42 / −0,10 |
| Strand (Feldmitte) | +0,10, also bei Flut unter Wasser |
| Land / Wald / Gebäude | +0,36 … +0,5, Bauplätze eben |
| Berge | bis +1,7 |

### Ein Bild (`GL.frame`)

Umgebungsbild aus `sky.js` (nur wenn sich das Licht geändert hat) → `cast()` je Schattenstufe → `solid()` nur in die Tiefe →
Verdeckung und Kontaktschatten daraus → `solid()` in Farbe → Kopie von Bild und Tiefe → `water()` → `blend()` → `dense()` →
`Post.run`. `GL.pass` heißt dabei `cast`, `depth`, `solid`, `water`, `blend`, `dense`, in der Nachbearbeitung leer. `dense()` gibt es
nur in Szenen: Dichter Rauch schreibt dort nachträglich seine Tiefe, damit Schärfe und Bewegung stimmen, wo er etwas verdeckt.

**Regeln für eigene Zeichner**

- Was in `solid()` gezeichnet wird, läuft zweimal: erst `depth`, dann `solid`. Beide Male muss **dieselbe Tiefe auf den Punkt
  genau** herauskommen, sonst fehlen Bildpunkte. Deshalb steht in jedem Vertex-Shader dafür `invariant gl_Position;`, und das
  Programm entsteht mit `GL.prog(name, vs, fs, defs, { solid: 1 })`: Dann gibt es dazu von selbst ein Programm, das nur die Tiefe
  schreibt. Wer Bildpunkte wegwirft (`discard`), gibt statt `solid: 1` den passenden Fragment-Quelltext an: `{ cut: "…" }`.
  Himmel und offene See überspringen den Tiefendurchlauf (`GL.pass == "depth"` → nichts zeichnen).
- Im Schattendurchlauf ist `VP` die Sonne und `GL.casc` die Stufe (0 nah, 1 fern). Kleinkram darf in der fernen Stufe fehlen.
- `blend`: vormultipliziertes Alpha (`vec4(rgb * a, a)`, additiv `vec4(rgb, 0.)`), Tiefe wird nicht geschrieben. Partikel
  blenden mit `soft(p, r)` weich ins Gelände.
- Ausgabe ist lineares HDR, Albedo also `pow(sRGB, 2.2)`. Reihenfolge am Ende eines Shaders:
  `c = lit(…); c = hexes(c, p.xz) /* nur Boden und Wasser */; o = vec4(haze(fow(c, p.xz), p), 1.)`.

**Gütestufen** (`GL.LV`, aktuell `GL.level`, Werte in `GL.q`): `low mid high ultra`. Im Shader steht dafür `TIER` 0 bis 3; jedes
Programm wird je Stufe eigens übersetzt. Teures gehört hinter `#if TIER > …`, damit schwache Karten es nie sehen.
`GL.setLevel(l)` stellt sofort um (und kann dabei stocken), `GL.shift(l)` übersetzt erst nebenher und stellt dann um. `GL.dyn` 0,4–1
verkleinert das Bild, `GL.gpu` nennt die gemessene Zeit der Grafikkarte je Bild in ms (0: keine Stoppuhr vorhanden).

| `GL.q` | Bedeutung |
| --- | --- |
| `tier` | 0 low … 3 ultra |
| `scale msaa` | Anteil der Bildgröße, Kantenglättung |
| `shadow casc` | Kantenlänge der Schattenkarte, Schattenstufen |
| `pre scene` | Tiefendurchlauf samt Verdeckung; Bild und Tiefe für Wasser und Partikel |
| `env mats` | Kantenlänge von Umgebungsbild und Werkstoffen |
| `bloom vol dof fxaa` | Nachbearbeitung |
| `parts detail fine grass lamps` | Partikelzahl, Beiwerk 0,5–1, Rundungen der Modelle, Halme 0–1, Punktlichter |

### Shader (`glsl.js`)

Jedes Programm bekommt denselben Kopf: Block `Env` (Kamera, Sonne, Wind, Wasserstand `skyC.w`, Nässe `gndC.w`, Nacht `sunC.w`,
Zeit `eye.w`, Schnee `wea.x`, Bildgröße `scr`, Blickrichtung `fwd` …, dort kommentiert), die Texturen und die Bausteine:

| überall | |
| --- | --- |
| `nz(p) h11 h21 ign(px)` | Rauschen (r Wolken, g fein, b Zellen, a weiß), Zufall, gleichmäßiges Bildrauschen |
| `mapUV(xz) ground(xz) hexAt(xz, q)` | Lage auf der Karte, Bodenhöhe, Feld |
| `sunAt(p)` | Sonne am Ort, eine Stichprobe; für Partikel, auch im Vertex-Shader |

| nur im Fragment-Shader | |
| --- | --- |
| `lit(alb, n, p, ro, me, ao)` | Licht: Sonne, Schatten, Himmel, Spiegelung, Lampen, Verdeckung |
| `lits(… , tr, cc)` | dazu Durchlicht `tr` (Laub, Tuch, Eis) und Klarlack `cc` |
| `shadow(p, n) cloud(xz) ambient(n) occ()` | Schatten, Wolkenschatten, Umgebungslicht, Verdeckung und Kontaktschatten |
| `env(d, ro) sky(d)` | Umgebung in Richtung d: rau, scharf |
| `haze(c, p) fow(c, xz) hexes(c, xz)` | Dunst, Nebel des Krieges, Feldmarken |
| `mat(M_ROCK, uv) mat2x(…) tilt(n, t, b, g)` | Werkstoff lesen (`struct Mat { c h n ro ao }`), ohne sichtbare Kacheln, Neigung auf die Normale legen |
| `sceneZ(uv) viewZ(p) soft(p, r) ssr(p, r, weite)` | nur in `water` und `blend` ab high (`cfg.y > .5`): Bild und Tiefe dahinter, weiche Kante, Spiegelung im Bild |

Texturplätze stehen in `GLSL.UNIT`: 0–8 und 16–20 gehören dem Kopf, 9–11 der Nachbearbeitung, 15 dem Hochladen; eigene
nehmen 12–14 und 22–31. Kein Programm darf mehr als 16 Texturen lesen.

**Werkstoffe (`mats.js`).** Zwei Bildstapel mit einer Schicht je Namen in `GLSL.MATS`. `m.c` ist ein Farbfaktor um 1: Die
Grundfarbe bleibt beim Zeichner, der Werkstoff gibt ihr Struktur. `m.h` Höhe 0–1 (zum Überblenden zweier Werkstoffe nach Höhe),
`m.n` Neigung, `m.ro` Rauheit, `m.ao` Fugen. Übliche Kacheln je Feldmaß: Gras, Wiese, Erde, Sand, Schlick, Schnee 1 · Waldboden
1,3 · Beton 1,2 · Pflaster 1,6 · Kies 2 · Fels, Felswand 0,6 (v nach oben) · Lava 0,5 (Höhe 0 = Riss).

Gebacken wird auf der Grafikkarte. Zuerst entsteht ein Vorrat (Rauschen in vier Größen, Zellen, Halme, Blätter, Reet), daraus
setzt jede Schicht mit wenigen Zugriffen Farbe `C`, Höhe `H`, Rauheit `Ro` zusammen; so übersetzen alle zusammen in gut einer
Sekunde. Eine Schicht steht in `L`: `[Relief, Fugen, Höhe von, Höhe bis, GLSL]`. Alles darin muss sich mit der Kachel wiederholen,
die Faktoren von `oct fbm ridge cells blade` sind deshalb ganze Zahlen. Farbmittel, Neigung und Fugen rechnet `pFin` selbst aus.
Beim Start backt das erste Bild alles in einem Zug, nach einem Wechsel der Güte kommt sofort eine kleine Fassung und dann je Bild
ein Streifen; `Mats.done` sagt, wie weit es ist, `Mats.ready()` macht sofort fertig (`GL.snap` tut das). In low gibt es keine
Bilder, jede Schicht ist glatt. Beide Stapel brauchen 17 MB in mid, 69 in high, 277 in ultra.

**Modelle (`skin.js`).** `Shape.MAT` nennt den Werkstoff eines Dreiecks, `skin.js` übersetzt ihn in Schicht, Maßstab, Rauheit und
Metall. Jede harte Kante wird im Shader gerundet (Knick und Abstand stecken in den Eckdaten), dort platzt auch der Lack ab. Ein
Dreieck kennt nur seine eigenen Kanten: An schmalen Leisten wird der Streifen schmaler und verschwindet, sonst bräche er an der
Diagonale ab. Darüber liegt das Alter wie auf einem bemalten Modell: Waschung in den Kehlen, gebürstete Kanten, Läufer unter
Vorsprüngen, unten Erde (nur an Land), im Wasser ein nasser Streifen mit Bewuchs; dazu Tropfen und Rinnsale im Regen, Schnee und
Staub. Die Seitenfarbe (Werkstoffe 1, 22 Ziegel, 23 Tuch) behält dabei mindestens 80 % ihrer Helligkeit und Buntheit, das prüft
`tests/mats.test.mjs`. Bei der Scheibe (24) sind die Eckfarben Helligkeit, Anteil der erleuchteten Fenster und Zufall. Ohne Karte
(`GL.snap`, Werkstattseiten) bleiben Modelle unten sauber.

**Nachbearbeitung (`post.js`).** Was eine Szene steuern kann, steht im Kopf der Datei: `env.exp sat vig bloom tint veil dof focus tilt
blur rays lens shade light`. `Post.shock(x, y, z, r, k)` meldet für dieses Bild eine Druckwelle an, die das Bild verzerrt.

### Bausteine

**`Shape.make(seed)`** baut Netze ohne WebGL (in Node testbar): `col(farbe, werkstoff) team(v) jitter(v)` ·
`push pop move turn size at(p, f, yaw) mir(f) rep(n, f)` · `box cyl ball tube ext side loft hull plate tri add` ·
`done({ smooth, ao, ground })` → `{ data, n, box }`. Vorne = +x, rechts = +z. Werkstoffe `Shape.MAT`:
`matte team metal dark glass lamp` (leuchtet nachts) `glow` (immer) `leaf` (wiegt sich) `flag` (weht) `wet canvas wood brick roof
plaster concrete stone rust tin bark chrome thatch`. Verschattung wird eingebacken. Alle Körper sind dicht und zeigen nach außen
(`tests/shape.test.mjs`; `check(m)` daraus taugt auch für eigene Modelle). Eine Ecke hat `Shape.SIZE` = 28 Byte. `Shape.fine` macht
Rundungen ab 8 Ecken feiner; `gl.js` setzt es je Güte, es gilt für Modelle, die danach entstehen.

**`GL`** – Kopf von `gl.js` lesen. Das Wichtigste:

- `GL.mesh(shape)` → Netz, `GL.batch(mesh, { max, cast, two })` → Stapel: je Bild `clear()`, dann
  `put(matrix, [r,g,b] linear, { flash 0..1, hurt 0..1, alpha 0..1 (löst sich auf), ph, glow })`, dann `draw()`. Unbewegtes nur
  einmal befüllen und jedes Bild nur `draw()`.
- `GL.prog(name, vs, fs, defs, { solid | cut })` → eigenes Programm; `.use().set({ name: wert })`.
- `GL.keep(f)`: `f` legt GL-Dinge an, läuft sofort und nach einem Kontextverlust erneut. Netze und Stapel tun das selbst.
- `GL.day(h, wx)` → Lichtstimmung zur Tagesrunde h (0–16, Nacht 10–14) und Wetter; `GL.mixEnv(a, b, t)`.
- `GL.lamp(x, y, z, reichweite, r, g, b, [dx, dy, dz, kosinus])` meldet ein Punktlicht für dieses Bild an, mit Kegel einen
  Scheinwerfer; die `GL.q.lamps` wichtigsten zählen. Ab high bekommt jede Lampe einen Lichthof im Dunst.
- `GL.guess()` nennt die Stufe, mit der es auf diesem Gerät losgeht.
- `GL.lost`: Die Grafikkarte ist weg (Treiber abgestürzt, Speicher voll). Kommt sie wieder, laufen alle `keep`-Funktionen
  noch einmal, danach `GL.onback`: `view3d.js` baut die Karte mit Blick, Markierungen und Bodenspuren wieder auf und meldet das
  Fensterereignis `pictures`, damit die Oberfläche leer gebliebene Einheitenbilder neu holen kann. Dauert es länger als 4 s,
  spielt `main.js` in 2D weiter.
- `GL.snap(w, h, { cam, env, cast, solid })` rechnet ein Bild mit durchsichtigem Grund in eine 2D-Leinwand.

**Ansehen:** `tests/dev/view.html?src=models&list=K,M,T&h=2.5&wx=clear` (Schalter im Kopf der Datei) mit
`node tests/shot.mjs bild.png --url tests/dev/view.html --query "…" --until "window.frames_>10" --logs`. Ein Bild dauert zwei
Sekunden, mehrere parallel sind in Ordnung. Fehler im Shader erscheinen mit Zeile und Quelltext in der Konsole.

**Haushalt** (Karte 30 × 20, 1920 × 1080, RTX 4070): ultra ≤ 9 ms, high ≤ 5 ms, mid ≤ 3,3 ms, low ≤ 2,4 ms. Einheit ≤ 5000
Dreiecke bei `fine` 1 und ≤ 9000 darüber, Infanteriefigur ≤ 800 und ≤ 1600, Gebäude ≤ 4500, Baum ≤ 700, Boden ≤ 160 000. Aufbau
einer Karte < 400 ms, aller Modelle < 900 ms.

## 12. Modelle (`models.js`, `props.js`)

`Models.unit(k)` und `Props.get(name)` liefern (zwischengespeichert, beim ersten Aufruf gebaut):

```js
{
  parts: [{
    id, mesh,                 // mesh = Shape….done()
    at: [x, y, z],            // Lage im Elternteil; [[x, y, z, w, a], …] = mehrere Exemplare (Räder, Kettenglieder),
                              // w = 1: für die andere Seite gewendet, a = Winkel um z
    to: [[x, y, z, w, a], …], // nur belt: Lage des nächsten Glieds, dorthin wandert jedes beim Fahren
    par: 0,                   // Nummer des Elternteils (kleiner als die eigene), fehlt = Wurzel
    mv, ax, sp, ph,           // Bewegung, siehe unten
    two: 1,                   // beidseitig zeichnen (Blätter, Tücher)
    steer: 1,                 // roll: gelenktes Rad
    elev: [lo, hi, ruhe],     // recoil: Rohr richtet sich zum Feuern auf, Neigungen im Bogenmaß
    live: 1,                  // Besatzung: fehlt im Wrack
    bone, who, when,          // Infanterie: Glied, an dem das Teil sitzt; Nummern der Männer; nur "calm" oder "fight"
    on: 1,                    // nur Props: 1 = nur zu sehen, solange Meridian den Bau hält, 0 = nur sonst; fehlt = immer
  }],
  len, h,                     // Länge und Höhe
  alt: 0,                     // Flughöhe über Grund
  muzzle: [[x, y, z], …],     // Mündungen in Ruhelage
  squad: [[x, z, ruhe, gefecht], …], // Infanterie: Aufstellung und Haltungen; parts beschreiben EINE Figur
  men: { hold, hold2, tip, run }, // Infanterie: linke Hand an der Waffe (Ruhe, Gefecht), Mündung, Haltung im Lauf
  smoke: [[x, y, z], …],      // nur Props: Mündungen für Rauch und Dampf
  lights: [[x, y, z, R, r, g, b, on], …], // nur Props: Lampen (Reichweite, Farbe), nachts an; on wie bei parts
  ray: [x, y, z, stärke],     // nur Props: Linse eines Leuchtfeuers; der Kegel kreist, solange Meridian den Bau hält
}
```

Bewegungen, die der Renderer ausführt: `spin` (dreht um `ax` mit `sp` rad/s: Rotor, Radar, Schraube) · `aim` (Turm, dreht um y zum
Ziel) · `recoil` (Rohr, stößt beim Schuss entlang −x oder gegen `ax` zurück) · `roll` (Rad, dreht beim Fahren um z, `sp` = Radius)
· `belt` (Kettenglied, wandert von `at` nach `to`, `sp` = Teilung) · `hull` (Aufbau, nickt und wankt auf seiner Federung, `sp` =
Federweg, das Laufwerk bleibt am Boden) · `whip` (Antenne, biegt sich im Fahrtwind und schlägt nach) · `sway` (pendelt um `ax`:
Ausschlag `sp`, Phase `ph`) · `wave` (hebt und neigt sich wellenförmig, Phase `ph`: Leviathan) · `jaw` (öffnet sich beim Angriff
um z) · `burn` (Triebwerksflamme, wächst mit der Fahrt).

**Landfahrzeuge** entstehen aus einem Baukasten am Anfang der Datei (`kit`): Luken, Winkelspiegel, Haken, Werkzeug, Kisten,
Scheiben, Räder, dazu `running` (ganzes Kettenlaufwerk) und `wheels`. `s.at` stellt ein Kleinteil auf ebenen Grund, `s.on` auf
jede schon gebaute Fläche. Was man nur aus der Nähe sieht, hängt an `fein()` (`fine` über 1). Ist die Bauanweisung eines Teils die
Nummer eines früheren, teilen sich beide das Netz. Flächen mit `x: 1` (`s.veil`) zeichnet niemand: Sie werfen nur Verschattung, so
liegt die Wanne hinter Rädern und Ketten dunkel, obwohl das eigene Teile sind. Beim Drehen laufen die Ketten gegeneinander.

**Infanterie** hat ein Gerippe aus Rumpf, Kopf, Waffe und je zwei Oberschenkeln, Unterschenkeln, Füßen, Ober- und Unterarmen. Eine
Haltung (`STANCE` in `army.js`) sind 32 Zahlen: Hüfte, Füße, Neigung, Waffe, Blick, freie Hände; Knie und Ellbogen rechnet `joint`
aus. `squad` nennt je Mann mehrere Haltungen für die Ruhe und eine fürs Gefecht (`f.alert`), der Wechsel wird überblendet. Laufen,
Atmen, Umsehen, Rückstoß und Ducken kommen in `limbs` dazu.

Große Einheiten (`big`: Behemoth, Schlachtschiff, Träger) sind etwa 2,9 lang und haben ihren Mittelpunkt zwischen zwei Feldern.
Schiffe: y = 0 ist die Wasserlinie. `Models.unit("B2")` ist die ausgelegte mobile Brücke auf Wasser.
Beide Seiten fahren dieselben Modelle in Spielerfarbe (`team`).

**Werft und Hangar** (`models.js`, eigener Block mit eigenen Namen): Schiffe, Flugzeuge, Riesen, Stellung und Brücke teilen
sich Bausteine, die den Baukasten `s` als Erstes nehmen. Rümpfe entstehen aus Wasserlinien: `lines({…})` liefert Punkte und
Rahmen auf der Bordwand (`at side on`), darauf bauen `shell floor planks wale strake`. Zellen und Leiber sind Funktionen einer
Fläche: `cell` mit `skin strap foil`, `leib` mit `hide scales scutes sail`. Dazu Aufbauten (`pile house bridge funnel turret`)
und Ausrüstung (`fence ladder davits cowl` und andere). Maßstab: Ein Mann an Deck ist 0,05 hoch.
Kleinteile entstehen erst ab Güte high: `hq(ab high, darunter)`, `fein()`. Haushalt in Dreiecken bei `Shape.fine` 1 und
darüber: Einheit 5000 / 9000, große 8000 / 14 000, höchstens 10 Teile (`tests/models.test.mjs`). Dünne Drähte und Rohre
bekommen matte Farben (`rail dull`); blankes Metall blitzt an ihnen in tiefer Sonne als weißer Balken auf.

**Platz für die Einheit:** Auf jedem Feld bleibt die südliche Hälfte frei. Bauten, Bäume und Gipfel stehen im Norden und am
Rand; im Bereich |x| < 0,62, −0,12 < z < 0,72 ist nichts höher als 0,06. Der Renderer stellt Einheiten auf solchen Feldern
bei z = +0,26 auf.

`Props.get(name, biome)` – Namen:

- Besitztümer (mit `team`-Teilen, ohne Besitzer grau gefärbt): `city0 … city3 factory airfield harbor hq1 hq2 radar rig
  lighthouse gatehouse`; `hq1` Meridian (Admiralität mit Leuchtturm), `hq2` Cinder (Stahlwerk-Festung).
- `ruins0 ruins1`, `crate` (Kiste), `chute` (Fallschirm), `mine`, `dig1 dig2 dig3` (Schanzstufen um die Einheit herum),
  `wreck buoy boat turbine containers`.
- Natur: `Props.set(biome)` → `{ trees, rocks, plants, shore, extras }`, jeweils Listen von Namen für `get`.

**Besondere Bauten** (`LOOK` in `data.js`, §3) heißen wie ihr Modell: `terrain.js` stellt es aus `Props` auf, `classic.js`
zeichnet es selbst (`BUILD`). Wer einen neuen einführt, braucht also drei Einträge. Leuchtturm und Torhaus gehorchen Meridian:
Unter blauer Flagge brennt die Lampe und steht das Tor offen, sonst ist es dunkel und zu. Wechselt der Besitzer, gleitet die
Farbe in 0,9 s hinüber, Teile mit `on` schalten in der Mitte, die Lampe glimmt in 2,2 s auf und erlischt in 0,5 s.

## 13. Landschaft (`terrain.js`)

```js
Terrain.load(V)            // baut alles für die Karte V (Boden, Schnittkanten, Wasser, Bauten, Bewuchs, Tisch)
Terrain.sync(V)            // Besitz, Gelände, Straßen, Pegel, Ruinen haben sich geändert; baut nur Betroffenes neu
Terrain.frame(dt, env, cam) // Bewegung: Wasserstand gleitet nach env.water, Lichter, Rauch, Leben
Terrain.h(x, z)            // Höhe des Bodens · Terrain.y(c, r, k) Standhöhe der Einheit k im Feld (Brücke, Wasser, Berg)
Terrain.at(c, r, k)        // dasselbe mit Ort: [x, y, z]
Terrain.map · box · dark   // Werte für env.map sowie box und clear in GL.frame
Terrain.level              // gerade gezeigter Wasserstand
Terrain.cast() solid() water()   // zeichnen im jeweiligen Durchlauf
Terrain.tint(t, biome)     // CSS-Farbe eines Geländes (Übersichtskarte)
Terrain.sight(x, z, r)     // see(p, q): Ist die Strecke frei? Prüft Boden, Bäume und Bauten im Umkreis r um x, z
Terrain.model(V)           // wie load, aber ohne WebGL (Tests); recast() rechnet danach Änderungen nach
Terrain.stats              // Zeiten und Mengen
Terrain.free()
```

`h`, `y` und `at` rechnen mit dem Ziel einer Änderung, nicht mit dem Zwischenstand: Boden (Brücke, Krater, Damm) gleitet in
1,8 s an seinen neuen Platz, das Wasser nach `env.water`.

`tHeight` (Platz 6) mit der Bodenhöhe über `mapUV` setzt terrain.js selbst (`GL.bind(6, tex)`, Format `r16f`).

**Offene See und Himmel.** Auf dem Kartentisch endet das Modell an seinen Schnittkanten. In Kampfszenen, hinter dem Titelbild und im
Vorspann wird es zur Welt: `Stage.open` (0 Modell … 1 Welt) lässt ringsum das Meer auslaufen und zieht einen Himmel darüber.
Gezeichnet wird beides nur bei `open > 0`: `sea-open` ist `SEA_FS` mit `#define OPEN` auf einem Ring um den Block, `sky` eine
Kuppel ohne Netz, die für jeden Bildpunkt die Blickrichtung ausrechnet; `uO` reicht `open` und die Reichweite in die Shader.
Drei Dinge halten den Rand unsichtbar, und wer dort etwas ändert, prüft sie mit `tests/view3d.test.mjs`: Der Ring (`rings`) teilt
seine Punkte mit der Wasserfläche des Blocks (`RIPPLE` = deren Raster), sonst reißt bei Seegang eine schwarze Naht auf. Unter dem
Block wird nur `gl_Position` abgesenkt, nicht die Stelle, an der Licht und Wellen gerechnet werden. Und der Grund draußen
(`seabed`) wird gemalt wie der Boden im Block (`GROUND_FS`); ändert sich der eine, ändert sich der andere mit.
Allgemein: `pow` nie mit einer Basis unter 0 aufrufen (`max(0., …)`), an den Rändern der Dreiecke entstehen sonst schwarze Punkte.

**Küste am Kartenrand.** Reicht Land bis an den Rand, stünde es in der offenen See als gerade Schnittwand da. Stattdessen wächst mit
`open` eine Küste aus dem Block: ein Ring zusätzlicher Bodenkacheln (`fringe`), gezeichnet mit demselben Programm wie der übrige Boden.
Ihre Form steht an einer einzigen Stelle, der GLSL-Funktion `coast(e, d, h)`: Höhe des Landes im Abstand `d` vom Randpunkt `e`, an dem es
`h` hoch ist. Boden, Dünung und Wassertiefe rufen alle dieselbe Funktion auf, deshalb liegen Fels, Schaum und Flachwasser von selbst
richtig. Damit zwischen den Kacheln nichts klafft, übernimmt jede an ihren Kanten die Schrittweite des gröberen Nachbarn (`follow`).

## 14. Effekte (`fx.js`)

```js
Fx.init() · Fx.frame(dt, cam, env)
Fx.clear(keep, drop)                                // räumt ab. keep: Bodenspuren bleiben. Offene Versprechen erfüllen sich,
                                                    // mit drop nie (§17, Wer wartet)
Fx.cast() · Fx.solid() · Fx.blend()                 // zeichnen: Trümmer, Geschosse, Partikel
Fx.burst(kind, [x, y, z], { size, dir, col, n })    // einmalige Wirkung
Fx.shot(kind, from, to, { ms, n, gap }) → Promise   // Mündungsfeuer, Flug, Einschlag; erfüllt beim (letzten) Einschlag
Fx.emit(id, kind, pos | null, o)                    // Dauerquelle anlegen, nachführen, mit null beenden
Fx.weather(kind, 0..1)                              // rain storm fog snow dust clear
Fx.mark(kind, x, z, { size, rot })                  // Bodenspuren: crater scorch track wreck
Fx.crush(x, z)                                      // Wrack plattdrücken, weil dort jemand auftaucht
Fx.soil = [r, g, b]                                 // Farbe von Staub und Erde (linear)
Fx.seed(n) · Fx.stats · Fx.count                    // wiederholbarer Zufall, Füllstände (Tests)
Fx.bolt(x, z) · Fx.onbolt = (x, z) => …             // Blitz mit Licht · meldet jeden Blitz (view3d.js: Donner)
Fx.flash · Fx.shake                                 // 0..1, liest der Renderer (env.flash) und die Kamera
```

- `burst`: `muzzle blast big fireball splash foam ripple spray dust smoke sparks debris flak hit heal capture coins cp levelup rise
  box land emp sonar`.
- `shot`: `mg cannon heavy shell` (Bogen) `rocket` (Salve, Bogen) `missile` (Rauchspur, lenkt nach) `flak bomb torpedo depth grenade
  strike` (vom Himmel) `bite`; Flugzeit ohne `ms`: mg 450 · cannon 350 · heavy 600 · shell 1000 · rocket 1100 · missile 900 ·
  flak 500 · bomb 700 · torpedo 1200 · depth 900 · grenade 600 · strike 1200 · bite 900.
- `emit`: `smoke fire exhaust chimney steam sparks` (nach Zeit) · `beacon` (Lichtkegel, `o.dir`; je Bild) · `wake foam dust contrail`
  (nach gefahrenem Weg, `o.yaw` = Fahrtrichtung für das Kielwasser).

Partikel blenden weich in Boden und Wasser aus (`ground()` und `skyC.w` im Shader), nie harte Schnittkanten.
Alles läuft über `dt`: Vorspulen und Pause müssen funktionieren, auch die Versprechen von `shot`.

## 15. Bilder in 2D (`art.js`)

```js
Art.face(who, mood)      // SVG-Text eines Porträts, viewBox 0 0 240 280; mood: calm grin angry worried grim hurt
Art.emblem(p)            // Wappen: 1 Meridian (Kreis, Welle), 2 Cinder (Raute, Zahnrad), 0 neutral
Art.medal(kind, on)      // Orden: win fast clean secret iron; im Menü nach Rang gold silver bronze (= win fast secret)
Art.icon(name)           // einfarbiges Symbol, viewBox 0 0 24 24, currentColor
Art.logo()               // Schriftzug TIDEWAR
Art.FACES · MOODS · ICONS · MEDALS   // alle gültigen Namen; Unbekanntes ergibt ein leeres, gültiges Bild
```

**`art.js` ist eine erzeugte Datei.** Vorlage ist `tools/portraits/art.src.js`, darin stehen Symbole, Wappen, Orden, Mimik und
Farben; die Köpfe sind kleine 3D-Modelle, die ein Werkzeug in Tonflächen zerlegt. `node tools/portraits/build.mjs` rechnet alles
neu (rund 40 s auf 32 Kernen), mit `--template` nur die Vorlage (sofort). Anleitung in `tools/portraits/README.md`.

Symbole: `attack move build end undo redo tide-low tide-mid tide-high wx-clear wx-rain wx-storm wx-fog wx-snow wx-dust day night coin
cp star capture dig eye eye-off heal supply flag lock check cross plus minus play pause fast skip back next menu settings sound
mute music help link copy share trophy skull clock target anchor boat plane heli tank soldier truck sub cannon sat map camera
rotate zoom save load book chat signal warn drop crate`.

## 16. Ablauf einer Partie (`play.js`, `Game`)

`Game` kennt kein DOM. Darstellung, Oberfläche und Ton hängen sich mit `Game.on("name name", fn)` ein. Liefert ein
Zuhörer ein Versprechen, wartet das Abspielen darauf (Dialoge, Banner, Animationen).

**Zustand** (nur lesen): `S` wahrer Stand · `V` gerade gezeigter Stand (hinkt beim Abspielen hinterher) · `mode`
`ai hot net camp demo replay` · `p` planende Seite · `me` Seite dieses Geräts · `viewer` wessen Sicht gezeigt wird (0 = Zuschauer) ·
`phase` `plan pass wait play over` · `l` Befehle · `sel` Auswahl · `hov` Feld unter dem Zeiger · `danger` Gefahrenkarte an ·
`info` `{ name, mis, map, lvl }` · `log init` für Wiederholungen · `held` versiegelte Befehle von Spieler 1, während Spieler 2
plant (`hot`) · `fresh` die Partie hat gerade begonnen, wurde also nicht fortgesetzt · `pause rate rush` · `tempo` (1 … 1,7:
volle Runden laufen von selbst schneller) · `encore` die letzte Runde läuft noch einmal, geplant wird danach weiter · `hurry` eine
Wiederholung rechnet nur noch zu Ende, ohne etwas zu zeigen.
**Anzeigestand immer als `Game.phase == "plan" ? Game.S : Game.V` lesen.** Für alles Gegnerische gilt §3 (verdeckte Informationen);
`Game.veiled(u)` sagt, ob der Zuschauer eine Einheit nicht sehen darf (in Wiederholung und Vorführung sieht er alle).

| Meldung | wann |
| --- | --- |
| `start (o)` · `quit` · `over (S)` · `crash (e)` | Partie beginnt, wird verlassen, ist entschieden, ist an einem Fehler im Kern gescheitert |
| `error (e)` | ein Zuhörer hat einen Fehler geworfen; die Partie läuft weiter. Hört niemand darauf, fliegt der Fehler durch (Tests) |
| `phase (k)` | `pass` Gerät weitergeben (Hotseat; weiter mit `Game.go()`) · `plan` · `wait` Gegner überlegt · `play` · `over` |
| `sel` · `hover (h)` · `orders` · `order (q)` | Auswahl, Zeiger, Befehlsliste geändert, ein Befehl angenommen |
| `marks` | dieselbe Auswahl, aber andere Markierungen auf der Karte (Reichweite eines Gegners, Gefahrenkarte) |
| `beat (l, i, n, O)` | nächster Takt des Abspielens: gleichzeitige sichtbare Ereignisse `l`, Takt `i` von `n`, `O[k]` = Angaben zu `l[k]` (siehe unten). Bis zu drei benachbarte Gefechte ohne gemeinsame Beteiligte bilden eine Salve |
| `ev (e, o)` · `after (e, o)` | einzelnes sichtbares Ereignis, bevor es in `V` gilt · nachdem es gilt |
| `round (rd)` · `shown (V)` | Runde fertig abgespielt · Anzeigestand hat sich geändert |
| `ask (ask)` · `toast (text, art)` · `skip (n)` | Frage der Mission · kurze Meldung (`info no warn`) · vorgespult |

**Was eine Seite sieht**, entscheidet `seen` in `play.js`; Darstellung und Oberfläche richten sich danach. Ereignisse, von denen
die Seite nichts mitbekommt, werden gar nicht gemeldet, zu den übrigen sagt `o`: `hA hD` Schütze oder Ziel eines
Gefechts bleibt verborgen · `on[i]` bei Zügen, ob die Einheit auf dem i-ten Wegfeld zu sehen ist (0 = Standort; fehlt = überall) ·
`hide` es geschieht vor aller Augen, aber wer dahintersteckt, bleibt verborgen · `vis` Sichtfeld der Seite (null = alles) ·
`n of` Nummer im Takt und Größe des Takts.

**Auswahl** `Game.sel`: `{ u, go, on, tg, c, r, aim }` eigene Einheit (`go/on` = Zielfelder/Transporter beim Ziehen, `tg` = Ziele beim
Angriff, `aim` = am Touchgerät schon anvisiert, `no` = eben vergeblich angeklicktes Feld) · `{ u, foe: 1, go, by }` fremde Einheit,
`by` = eigene, die sie treffen können ·
`{ site, list }` Bauplatz mit baubaren Kürzeln (nur mit Geld oder Einkommen) · `{ v, un, at }` Ausladen, Zielfeld wählen ·
`{ pw, r }` Kommandeursbefehl, Ziel wählen · `{ tile, c, r }` nur ansehen · `null`.

**Handeln:** `click(c, r, { touch })` · `hover(c, r)` · `cancel()` · `pickUnit(u)` · `pickSite(t)` · `unload(v, id)` · `build(k)` (erneut = zurück) ·
`power(i)` (erneut = zurück; ein wirkungsloser Befehl wird mit Begründung abgelehnt, `Plan.dud`) · `answer(i)` · `drop(u)` · `remove(q)` ·
`hold(u)` (bleibt mit Absicht stehen oder hält das Feuer; erneut = zurück) · `clear()` · `undo() redo() canUndo() canRedo()` ·
`advise(all)` (Stab füllt Befehle für Einheiten ohne Befehl auf, liefert Anzahl; wen er stehen lässt, für den gilt `hold`; Geld gibt er
nur mit `all` aus, das brauchen Tests und Vorführung) · `next(back)` nächste Einheit ohne Befehl · `end()` Planung abschließen ·
`go()` · `skip(1|2)` · `quit()`.

`hold` ist kein Befehl für den Spielkern: Er steht nicht in `Game.l`, reist in keinem Brief mit und gilt nur für die laufende Planung.
Er sorgt nur dafür, dass `idle()` und `next()` die Einheit nicht mehr als vergessen behandeln.

**Befehle, die einander ausschließen:** `put` lässt Unvereinbares fallen und sagt es. Bekommt ein Transporter ein neues Ziel, gilt das
Ausladen am alten nicht mehr; er bleibt dann gewählt, damit man gleich neu bestimmt, wer wo aussteigt. Wer ausladen soll, gilt nicht
mehr als Einheit ohne Befehl.

**Knapp daneben:** Ein Klick auf ein Feld, das die gewählte Einheit nicht erreicht, hebt die Auswahl nicht auf, sondern nennt den Grund
(`why(u, c, r)`: zu weit, unter Wasser und wann es trockenfällt, versperrt …). Das gilt bis zwei Felder über die Reichweite hinaus und in
markierten Zielgebieten; der zweite Klick auf dasselbe Feld und jeder weiter entfernte zeigen das Gelände. `why` rechnet mit dem, was die
Seite weiß: Ein verborgener Gegner auf dem Weg bleibt unerwähnt.

**Auskünfte:** `planning()` · `role()` `"M"|"A"` · `thinking()` · `orderOf(u)` · `idle()` Einheiten, die noch auf eine Entscheidung warten ·
`holds(u)` bleibt mit Absicht ohne Befehl · `funds(p)` Rest nach Planung ·
`fore(a, d)` → `{ n, q, kill, dead, fl, ds, had, rest, self }` (Schaden, Gegenschlag, HP danach unter allen bisherigen Befehlen) ·
`alerts(l)` → `[{ k: "flood"|"aground"|"siege", u | c, r, n: Runden }]`, gerechnet von den Plätzen aus, auf denen die Einheiten nach den
Befehlen `l` stehen (Vorgabe: die eigene Planung), samt geplantem Gezeitenbefehl · `risk(i)` → `{ flood, aground }` wie viele eigene
Einheiten der Kommandeursbefehl i zusätzlich in Not brächte · `why(u, c, r)` siehe oben · `look(c, r)` → alles über ein Feld `{ t, eff, name,
def, inc, dries, floods, dark, u, box, zone, move, fore, danger }` · `unitAt(c, r)` · `marks()`.

**Noch einmal ansehen:** `rerun()` zeigt während der Planung die letzte Runde ein zweites Mal, Befehle und Auswahl der Planung bleiben
liegen. `recall(v, f, skip, n)` ruft `f(e, o, V)` für jedes Ereignis der letzten `n` Runden auf, das Seite `v` gesehen hat, in der
Reihenfolge des Abspielens; damit baut die Oberfläche ihr Protokoll nach dem Laden wieder auf. Beides rechnet aus `init` und `log`, es
wird nichts zusätzlich gespeichert, und wegen des Kerns ohne Zufall kommt dasselbe heraus.

**Spielstand:** `save()` → reines JSON `{ v, mode, me, lvl, info, S, l, held, log, init, net }` oder null (Vorführung,
Wiederholung) · `resume(s, link)` · `fold(o)` neue Partie als Spielstand, ohne sie zu beginnen (Einladung zu einer Fernpartie) ·
`replay(s)` spielt `init` und `log` nach, `finish()` bricht das Zusehen ab und springt zum Ende. Läuft gerade die Runde, die alles
entscheidet, liefert `save()` den Stand **davor** samt allen Befehlen: Wer das Fenster dabei schließt, sieht sie noch einmal, und das
Ergebnis zählt genau einmal.

## 17. Darstellung (`View`)

`Render` (3D) und `Classic` (2D) haben dieselbe Schnittstelle; `main.js` legt die gewählte als globales `View` ab.

```js
View.kind                       // "3d" | "2d"
View.init(canvas) → bool · View.resize(w, h, dpr) · View.frame(dt, rt)   // dt Spielzeit (Tempo, Pause), rt echte Zeit
View.warm(f) → Promise          // Shader und Modelle vorbereiten, f(0..1) = Fortschritt
View.load(V, viewer)            // neue Karte · View.sync(V, viewer) Stand hart übernehmen
View.marks(o)                   // Markierungen aus Game.marks()
View.play(e, V, o) → Promise    // Ereignis vorführen, bevor es in V gilt; löst auch die Geräusche aus. o siehe §16
View.beat(l, V, O) → Promise    // vor einem Takt: Kamera auf das Geschehen richten · View.phase() neue Phase
View.leave()                    // eine andere Darstellung übernimmt: alles Laufende endet
View.pad({ l, t, r, b })        // Ränder, die die Oberfläche verdeckt; die Kamera zentriert dazwischen. Liefert sie auch
View.near · View.free           // Nähe 0..1 (für Schilder und Umgebungston) · der Mensch hat die Kamera selbst bewegt
View.pick(x, y) → { c, r } | null          // CSS-Punkte -> Feld
View.project(c, r, up = 0) → [x, y] | null // Feld -> CSS-Punkte, up = Höhe in Feldradien; null = nicht im Bild
View.icon(k, p, size) → canvas  // freigestelltes Bild einer Einheit (zwischengespeichert, nicht verändern: kopieren)
View.ear(c, r) → { pan, gain } · View.rect() → [[x, z] × 4]   // Kameraausschnitt für Mini.draw(…, { frame })
View.cam.to(c, r, { ms, zoom }) · pan(dx, dy) · zoom(f, x, y) · turn(rad) · tilt(d) · home(p, ms) · all(ms) · state() · restore(s, ms) · yaw
View.cam.shift(dx, dy, ms)      // Bild um CSS-Punkte verschieben, als ruhige Fahrt (die Oberfläche gibt damit Verdecktes frei)
View.cam.busy                   // eine Fahrt läuft
```

Felder mit gestricheltem Rand (`zone1` Messing, `zone2` Rot) sind Zielgebiete einer Mission, durchgezogene gehören zur Auswahl: Sonst
hält man ein Ziel für erreichbar. **Schilder** (`tags.js`): Aufsteigende Texte schieben ältere vor sich her, statt sich zu überdecken;
`Tags.avoid([[l, t, r, b], …])` nennt ihnen die Flächen der Oberfläche, denen sie ausweichen, `Tags.shown()` liefert für Tests, was wo steht.

**Wer wartet, kommt frei.** Die Partie wartet auf jeden Auftritt, also darf keiner hängen bleiben. Ein Fehler beendet nur den
Auftritt, in dem er passiert. Geht einer verloren, gilt er nach 30 s Spielzeit als beendet (2D: 20 s; der längste braucht 9 bzw.
6). `View.load` und `View.leave` brechen alles Laufende ab und geben jeden frei. Dabei dürfen die Abläufe der alten Karte die neue
nicht mehr anfassen; deshalb gibt es zwei Arten aufzuräumen: `Tween.clear()` und `Fx.clear()` erfüllen offene Versprechen,
`Tween.drop()`, `Fx.clear(keep, true)` und `Stage.drop()` vergessen sie, und was darauf wartet, geht nie weiter.
`Cinema.clear()` bricht eine laufende Szene ab.

**Züge im Nebel:** `Hex.along(path, o.on)` liefert zu einem Weltort (x, z) die Angabe des nächsten Wegfelds. Beide Darstellungen
blenden die Einheit damit unterwegs ein und aus.

**Weniger Bewegung:** `Tween.calm()` ist die eine Abfrage dafür, ob im Spiel oder im System eingestellt (`main.js` setzt die Klasse
`calm` an `<html>`): Schnitte statt Fahrten, kein Wackeln, keine Blitze.

**Wechsel der Darstellung** mitten in der Partie (`show` in `main.js`): alte verlassen, ihre Ränder weitergeben
(`neu.pad(alt.pad())`), `Input.bind` auf die neue Leinwand, den gezeigten Stand laden. Beim Schreiben einer Darstellung heißt das:
Alles muss sich aus dem Stand wiederherstellen lassen. 3D braucht zum Laden einige Sekunden; wer währenddessen noch einmal umschaltet,
bekommt die zuletzt gewünschte Darstellung (`wish` zählt die Wünsche), und jede wird nur einmal geladen (`up`).

Dahinter in 3D: `Army.figure(k, p, x, z, yaw)` ist eine Figur, `Army.step(f, dt)` bewegt, `Army.put(f)` zeichnet sie. Schiffe und
Standringe liegen auf der Dünung: `swell()` in `view3d.js` rechnet dasselbe wie `SWELL` im Wasser-Shader von `terrain.js`; wer
das eine ändert, ändert das andere mit. `Stage.film(o, cut)` setzt für Szenen eine freie Kamera, `null` gibt sie zurück;
`Stage.map()` liefert auch währenddessen die Kartenkamera.

| Feld von `o` | Bedeutung |
| --- | --- |
| `eye at fov` | Auge, Blickpunkt, Bildwinkel |
| `open` | 0 Modell auf dem Tisch … 1 Welt (§13) |
| `map` | 0 eigenes Bild … 1 Ausschnitt wie auf der Karte: Mitte und Bildwinkel richten sich dann nach der Oberfläche. So geht eine Fahrt ohne Ruck in die Kartenkamera über |
| `focus` | scharfer Punkt `[x, y, z]` oder Entfernung, sonst der Blickpunkt |
| `dof` | Unschärfe davor und dahinter 0…1; ohne Angabe nah stärker als fern |
| `blur` | Bewegungsunschärfe, 1 = halber Verschluss bei 24 Bildern je Sekunde, gleich bei welchem Tempo |
| `lens` | Farbsäume und Lichtreflexe der Linse |
| `hand roll` | Unruhe der Handkamera 0…1, Schräglage |

Die Schärfe wandert dem neuen Ziel nach, bei `cut` (Schnitt) steht sie sofort, und das vorige Bild verwischt nicht ins neue.

`Cinema.wants(e, V, o)` entscheidet, welche Gefechte eine Szene bekommen (Einstellung `scenes`: `all key off`), `Cinema.battle`
spielt sie. Bei `key` sind es höchstens zwei je Runde: die erste ab einem Wert von 1 nach `Cinema.drama`, die zweite ab 1,5. Keine
Szenen gibt es in 2D, beim Vorspulen, in der Vorführung und wenn Schütze oder Ziel verborgen ist. Beide Kameras einer Szene suchen
sich einen Platz, von dem Schütze und Ziel zu sehen sind: Boden, Bauten und Bäume (`Terrain.sight`) und die übrigen Figuren
verdecken die Sicht, Licht von der Seite oder von hinten zählt extra. Drei Anfänge wechseln sich ab: über die Schulter, der Schütze
von vorn und unten, über die Schulter des Ziels. Beim Volltreffer läuft die Zeit langsamer, und die Kamera kreist um den Einschlag,
so weit der Weg frei ist. `Cinema.shots(a, d)` liefert für Tests beide Einstellungen mit dem sichtbaren Anteil jeder Figur.

**Auftakt und Schlussbild.** `Cinema.intro(p, [groß, Zeile])` beginnt eine Partie: Blende auf, zwei Sekunden vor dem Hauptquartier von Seite
p (oder seiner stärksten Einheit), dann hebt ein Kran die Kamera zur Karte. Die Kartenkamera muss schon stehen, wo er ankommen soll.
`Cinema.finale(p, …)` fährt nach der Entscheidung denselben Weg hinunter, am liebsten zu denen, die auf dem gegnerischen Hauptquartier
stehen; das Bild bleibt, bis `main.js` die Auswertung davorlegt und die gelieferte Funktion aufruft. Solange `Cinema.opening` gilt,
führen jede Taste, jeder Klick und jede Berührung gleich zur Karte. Beides gibt es nur in 3D, nicht bei „weniger Bewegung“ und nicht mit
`scenes: off`; den Auftakt außerdem nur, wenn die Partie frisch ist (nicht bei Revanche, Fortsetzen und den Adressen für Tests), das
Schlussbild nicht vor dem Schlussgespräch einer Mission. `star()` wählt das Motiv, `crane()` rechnet die Fahrt.

**Nähe.** Die Kartenkamera geht bis auf 3,4 Felder heran und senkt sich dabei auf Augenhöhe; in `Stage.build` hebt sich das Auge weich
über jeden Berg, in dem es sonst stünde.

**Titelbild.** `Cinema.title(true)` zeigt die Vorführung als Film: Alle elf Sekunden kommt eine neue Einstellung, abwechselnd eine
Figur oder ein Bau. `cast()` wählt sechs lohnende Motive (große Namen zuerst, nichts zweimal kurz hintereinander), `scout()` sucht zu
jedem den schönsten Standort: ganz zu sehen, Licht von der Seite, Figuren halb von vorn, dahinter viel Landschaft. Gesucht wird in
der letzten Sekunde der alten Einstellung, ein Motiv je Bild (1 bis 3 ms). `spare()` sagt, wo im Bild das Motiv steht, damit
Schriftzug und Menü es frei lassen: rechts, auf dem hochkanten Handy oben, auf dem queren links; die Abdunklung `.m-shade` in
`menu.css` gehört dazu. Überblendet wird mit `canvas#melt`: `Cinema.after()` legt das letzte Bild der alten Einstellung darauf, es
vergeht über der neuen. Beginnt ein Takt mit Gefechten, bekommt das spannendste eine eigene Einstellung (`cover`), auf weite
Entfernung mit Schnitt zum Einschlag (`strike`) und Zeitlupe beim Untergang. „Weniger Bewegung“ heißt: stehende Bilder, harte Schnitte.

`Cinema.title(true, true, [x, z])` umkreist für das Schlussgespräch einer Mission ruhig den Schauplatz (den nächsten besonderen Bau,
sonst das Geschehen) und rückt ihn nach oben, denn unten wird gesprochen.

**Vorspann** (`film.js`). Beim ersten Öffnen der Kampagne erzählt er in 50 s, was in der Nacht vor der ersten Mission geschah: auf der
Karte dieser Mission, mit den Figuren, Effekten und dem Licht des Spiels. `App.film()` räumt den Tisch ab und zeigt ihn, `?film`
startet ihn direkt, `Save.prof.hints.film` merkt sich, dass er gesehen wurde. Von selbst läuft er nur in 3D und nicht bei „weniger
Bewegung“; von Hand gestartet zeigt er dort Standbilder.

- `SHOTS` ist das Drehbuch: je Einstellung Länge in Takten, Stunde, Wetter, Pegel, Kamerafahrt, Schärfe, Truppen mit ihren Wegen,
  Zeile und Handlungen zu festen Takten; die Felder stehen über der Liste. Die Längen passen zu den Abschnitten von `PIECES.film` in `score.js`
  (72 Schläge, 15 Takte); ein Test vergleicht sie.
- Die Musik führt: `Film.frame` holt die Bilduhr gleitend an `Score.at("film")` heran. Sind die Instrumente noch nicht gerechnet,
  bleibt das Bild bis zu 4 s schwarz, dann läuft es stumm los, und die Musik setzt am nächsten Schnitt ein.
- Während des Vorspanns ruft `main.js` je Bild nur `Film.frame`. `View.cut()` ist der harte Schnitt (Stand, Wasser und Licht gelten
  sofort, nichts läuft weiter), `View.light()` richtet nur das Licht neu; `V.hour` stellt dafür die Uhr frei, `V.dark` löscht den
  Leuchtturm, `Fx.weather(art, k, 1)` wechselt das Wetter ohne Übergang, `Army.drive(f, P, { ms })` fährt in fester Zeit.
- `await Film.go(t)` spult an die Stelle t. Danach führt weiter die Musik; `Score.stop(0)` hält sie an, wenn das Bild allein laufen soll.

## 18. Drumherum (`App`, `Save`, `Mini`, `Input`)

```js
App.play({ mode: "ai"|"hot"|"net", map: id | code, opt, me, lvl, name, net })   // Gefecht; opt siehe unten
App.mission(id, { co, lvl }) · App.restart() · App.leave() · App.replay()
App.resume(id)              // "camp" "ai" "hot" oder Kennung einer Fernpartie; ohne Angabe die zuletzt gespielte
App.stash(setup) → id       // gerade eröffnete Fernpartie (Net.last) sofort sichern; App.resume(id) beginnt sie
App.deliver(text)           // Brief zu seiner Partie legen und sie dafür öffnen; wirft, wenn sie nicht auf diesem Gerät ist
App.film()                  // Vorspann der Kampagne (§17)
App.title() · App.wipe()    // zum Titelbild · Fortschritt und alle Partien löschen, auch die auf dem Tisch
App.can() → { resume, restart, replay } · App.setup · App.done    // Angaben der laufenden · Ergebnis der letzten Partie
App.mapOf(id | code) → M
Save.get(k) · Save.set(k, v) · Save.on(f) · Save.SET                        // Einstellungen und ihre Vorgaben (Kopf von save.js)
Save.lend(k, v)                                                             // gilt nur in diesem Fenster, z. B. ?gfx=
Save.prof · Save.store() · Save.sync() · Save.win(id, res, runden) · Save.reset() · Save.ok   // Fortschritt; ok = false: gesperrt
Save.game("camp"|"ai"|"hot") · Save.keep(s) · Save.nets() · Save.keepNet(id, s)   // laufende Partie je Art · Fernpartien nach Kennung
Save.last()                                                                 // die zuletzt gespielte von allen
Save.end(gid, art) · Save.peek(art | id)                                    // Partie ist vorbei · was dort gerade liegt
Mini.draw(canvas, S | Mini.of(M), { viewer, frame, hi, lvl, units }) · Mini.pick(canvas, S, x, y) → { c, r }
Input.KEYS → [[Taste, Bedeutung], …] · Input.bind(canvas) · Input.back()    // back: wie Escape
```

`opt` (Regeln für `Sim.create`): `co: [k, k]` Kommandeure · `fog` · `tide: 0` Gezeiten aus · `tides: { intro, loop }` eigener Fahrplan
aus `[Pegel, Runden]` · `wx: 0` Wetter aus · `wx0` Wetter zu Beginn · `fund: [n, n]` · `first` Zuschlag für Spieler 1 · `cp: [n, n]` ·
`inc: [f, f]` Einnahmenfaktor je Seite · `mode: "conquest"|"domination"`, `goal` Punkte · `limit` Rundenlimit · `drops: 0` ohne Kisten ·
`wild: 1` mit Leviathan · `dawn` Startrunde im Tag (0–15) · `ban` verbotene Kürzel · `seed`. Neue Regeln auch in `Sim.tame` eintragen (§3).

**Adresse:** `?quick=<Karte|Code>` springt ins Gefecht (dazu `mode=hot`, `lvl=1…4`, `me=1|2`, `opt=<JSON>`), `?mission=<id>` in eine
Mission (dazu `lvl`), beides ohne Auftakt, außer mit `intro`; `?film` zeigt den Vorspann; `?view=2d|3d`, `?gfx=low|mid|high`, `?mute` gelten nur für dieses Fenster. Regeln
daraus gehen durch `Sim.tame`, Unsinn führt mit einer Meldung zum Titel. `#TW3…` ist eine Einladung oder ein Brief (§21).

**Spielstände:** Kampagne, Gefecht, zwei an einem Gerät haben je einen eigenen Platz, Fernpartien liegen einzeln nach Kennung. Nur im
eigenen Platz verdrängt eine neue Partie eine angefangene, und davor fragt das Menü (`spare`). *Continue* auf dem Titelbild setzt die
zuletzt gespielte fort, jede Seite dazu die ihrer Art.

**Mehrere Fenster:** Das Spiel darf mehrfach offen sein, jeder Brief einer Fernpartie öffnet ein weiteres Fenster. Deshalb trägt
jeder Spielstand `gid` (welche Partie) und `at` (letzte echte Änderung: Runde, Befehle, Briefe; bloßes Öffnen zählt nicht).
`Save.keep` und `Save.keepNet` lassen einen jüngeren Stand liegen und liefern dann false. Eine beendete Partie hinterlässt den
Grabstein `{ gid, at }`, damit kein altes Fenster sie wieder einträgt (Fernpartien 60 Tage lang). Vom Profil schreibt jedes
Fenster nur, was es selbst geändert hat, Zähler (`stat`) werden addiert. Kehrt man in ein Fenster zurück, holt `main.js` den
jüngeren Stand oder geht zum Titel, wenn die Partie anderswo endete. Beschädigte Stände gelten als nicht vorhanden, unsinnige
Einstellungen als nicht gesetzt (`FIT` in `save.js`: **neue Auswahlwerte dort eintragen**). Schlüssel im `localStorage`:
`tidewar-save3-camp -ai -hot`, `tidewar-net tidewar-prof`, dazu `tidewar-sound` (Lautstärken, `audio.js`); ein Stand unter dem
früheren `tidewar-save3` zieht von selbst um.

**Ein Druck gilt dem, was zu sehen war.** Wer schnell weiterdrückt, meint noch die Seite von eben: Sonst würde aus der letzten
Leertaste beim Vorspulen der Abschluss der nächsten Planung. `input.js` fängt `keydown` und `click` deshalb vor allen anderen ab und
verwirft denselben Druck, wenn er nach einem Wechsel (Phase, Rückfrage, Menüblatt) binnen 350 ms auf den vorigen folgt; gehaltene
Tasten zählen einmal. Nach einem Gespräch oder dem Abspielen sind es 900 ms (`TALK`): Wo eben noch „Continue“ stand, steht dann der
Abschluss der Planung. Tests, die nach einem Wechsel dieselbe Taste drücken, warten so lange.

**Zurück-Taste:** Solange mehr als das Titelbild offen ist, hält `main.js` einen eigenen Eintrag im Verlauf. „Zurück“ führt dann wie
Escape eine Ebene hinauf, statt die Seite zu verlassen.

**Güte:** `view: auto` heißt 3D, solange das Gerät mitkommt, `gfx: auto` beginnt mit `GL.guess()`. Brauchen die Bilder 2,5 s lang mehr
als 26 ms, geht es eine Stufe herunter; auf `low` 4 s lang mehr als 85 ms, und das Spiel wechselt auf die 2D-Karte. Das merkt sich
`Save.prof.weak`, bis jemand unter *Map* wieder *Automatic* wählt. Laden und Kartenbau zählen nicht mit (2 s Schonfrist).

**Blick:** Eine neue Partie zeigt erst die ganze Karte und fährt dann zu den eigenen Truppen hinunter (`descend` in `main.js`);
wer etwas anfasst, übernimmt die Kamera sofort. „Hinunter“ heißt dorthin, wo ein Bild die meisten eigenen Einheiten fasst
(`Rules.heart`); nach dem Auftaktgespräch einer Mission kehrt sie ebenfalls dorthin zurück. Zu Beginn jeder weiteren Planung
kehrt sie an die Stelle zurück, die diese Seite zuletzt vor sich hatte, und rückt nach, wenn die Einheiten weitergezogen sind
(`follow`); hat sie inzwischen jemand selbst bewegt, bleibt sie stehen.

Seitenaufbau (`index.html`): `canvas#c` Karte in 3D · `canvas#c2` Karte in 2D (`main.js`, bei Bedarf) · `canvas#melt` Überblendung (`cinema.js`, bei Bedarf) · `canvas#tags` Schilder ·
`#hud` gehört `ui.js` · `#menu` gehört `menu.js` · `#letter` Briefbogen (`net.js`) · `#cine` Bauchbinden der Kampfszenen (`cinema.js`) ·
`#film` Balken, Zeilen und Schriftzug des Vorspanns (`film.js`, bei Bedarf) · `#boot` Ladebild (`main.js`).
`style.css` enthält Farben, Schrift und gemeinsame Bausteine (`.slate .sheet .scale .bt .main .red .icon .ic .cap .num .dim .scroll kbd .sr`);
`hud.css` und `menu.css` bauen darauf auf und definieren keine eigenen Grundfarben. `--u` = Größe der Oberfläche.
`html.calm` = weniger Bewegung, `html.cb` = Farben für Rot-Grün-Schwäche, `html.touch` = zuletzt per Finger bedient; `body.in-menu` =
Menüseite offen, `body.in-tale` = Schlussgespräch, `body.cine` = Kampfszene, `body.in-film` = Vorspann. Klassen in `hud.css` beginnen mit `h-`, in `menu.css`
mit `m-`; Kampfszene (`k-`), Vorspann (`f-`) und Briefbogen (`l-`) stehen in `style.css`.

## 19. Oberfläche im Spiel (`ui.js`, `hud.css`)

```js
UI.init()        // baut das DOM in #hud und hängt sich an Game (einmal)
UI.show(on)      // sichtbar (Partie) oder nicht (Menü, Titel)
UI.frame()       // jedes Bild: Veraltetes einmal neu zeichnen (need("…") merkt es vor), Angeheftetes nachführen (View.project)
UI.back() → bool // Escape: schließt das Oberste, true = hat etwas geschlossen
UI.advance() → bool   // Leertaste/Enter/Klick: Dialog weiter, true = verbraucht
UI.modal         // true: Dialog, Frage oder Übergabe offen, Karte nimmt keine Klicks an
UI.state         // worauf sie eine Antwort erwartet: "say" "ask" "pass" "sure" oder ""
UI.toggle(name)  // "log" "orders" "tide" "goals" "co" "foe" "more" "map" "danger" "commit"
UI.end()         // Planung abschließen, fragt nach, wenn Einheiten ohne Befehl sind
UI.stay()        // der Spieler ist da: Eine leere Runde wartet auf ihn
UI.drift         // true: Diese Runde lief von selbst weiter
UI.stage(on)     // Kampfszene läuft: alles außer Schildern der Szene ausblenden
```

**Leere Runden** (`coast`, Einstellung `flow`): Gibt es nichts zu befehlen, keine Einheit, kein Geld für die Werften und keinen nützlichen
Kommandeursbefehl, läuft die Runde nach 1,8 s von selbst weiter, aber nur allein gegen den Rechner. Jede Eingabe hält sie an.

**Nichts verdeckt, worum es geht.** Wer eine Einheit wählt, deren Ziele unter der Tafel lägen, bekommt die Karte zurechtgeschoben
(`uncover`). Auf dem Handy dockt die Angriffsvorschau unten an (`data-dock`), statt über dem Ziel zu schweben, und nach einem Zugbefehl
nennt ein Streifen für 2,8 s, was am Zielort gilt (`glimpse`). Reicht eine Warnung bis zur Tafel der Auswahl, weicht die Tafel nach unten
aus (`--push`), quer am Handy tritt die Warnung zurück (`data-jam`). `#menu` liegt über der Oberfläche und ist deshalb leer nicht nur
durchsichtig, sondern `display: none`: Sonst zeigte Chrome auf dem Handy darunter veraltete Tafeln.

Ein DOM, drei Anordnungen in `#hud[data-lay]`: `wide` Rechner und Tablet, `tall` Handy hochkant, `flat` Handy quer. Jeder Knopf trägt
`data-a="name:wert"`, ein einziger Zuhörer verteilt die Klicks.

Texte und Zahlen aus `S.opt` und `S.mis` können aus einer Einladung stammen und gehen immer durch `esc()` oder `num()`, bevor sie in
`innerHTML` kommen. Bilder der Einheiten bleiben leer, solange die Grafikkarte weg ist; beim Fensterereignis `pictures` holen `ui.js`
und `menu.js` sie nach.

**Protokoll:** Jede Seite hat ihr eigenes, aus dem, was sie gesehen hat (`chronicle`); am gemeinsamen Gerät wechselt es mit der
Übergabe. Nach dem Laden entsteht es aus `Game.recall` neu. *Watch round N again* im Protokoll ruft `Game.rerun`.

Dialoge: `ev`-Zuhörer für `say` liefert ein Versprechen und erfüllt es beim Weiterklicken. Bei `Game.mode == "demo"` zeigt `UI` nichts.

## 20. Menüs (`menu.js`, `menu.css`)

```js
Menu.init()
Menu.open(page, arg)   // title campaign mission skirmish hotseat online manual settings pause result credits
Menu.close()           // Karte frei
Menu.back() → bool     // Escape
Menu.page              // "" = geschlossen
Menu.frame(dt)         // jedes Bild
Menu.solid             // true: Die Seite verdeckt die Karte, die Darstellung dahinter ruht
Menu.step              // zählt jeden Wechsel des Blatts (Eingaben: gilt ein Doppelklick noch demselben?)
```

`result` bekommt `{ S, mode, mis, won, draw, res, me, net }` (`res` = `Campaign.result(S)`). Nach einer Mission kommt zuerst das
Schlussgespräch, die Karte bleibt dabei frei (`solid` = false, `body.in-tale`), dann der Bericht. `online` mit `{ code, guest: 1 }`
zeigt eine Einladung aus der Adresse: erst ansehen, dann annehmen. Im laufenden Spiel öffnet `pause`; läuft gerade eine Runde, nennt
sie den gezeigten Stand, nicht den schon errechneten, und aus einer Wiederholung führt sie zurück zum Bericht. Was hinter einer Seite
liegt (Karte und Oberfläche), ist `inert`. Eine Seite ist ein Eintrag in `PAGES`; ihre Bedienelemente tragen `data-do="aktion"`.

## 21. Partien auf zwei Geräten (`net.js`)

Übertragen werden nur Befehle; beide Seiten rechnen selbst und kommen wegen des Kerns ohne Zufall zum selben Ergebnis. Jeder
Brief trägt eine Prüfzahl des Spielstands (`Net.print`), Abweichungen fallen sofort auf.

```js
Net.kinds() → [{ id, n, d, ok }]        // letter: kurze Briefe über einen beliebigen Messenger, ohne Server
                                        // direct: gemeinsame Datenbank eines veröffentlichten Artefakts (wie im Original)
Net.host(setup, kind) → Promise { id, code, url }   // einladen, danach App.stash
Net.join(code) → Promise setup          // beitreten; setup für App.play, mode "net"
Net.link(net) → { net, swap, save, sent, close }   // Verbindung, die Game.start bekommt
Net.read(text) → { kind: "invite" | "orders", id, code, … }   // findet den Code auch mitten in einer Nachricht; wirft mit Meldung
Net.arrive(text)                        // Brief der Gegenseite zur laufenden Partie legen
Net.posted() · Net.go()                 // der eigene Brief ist hinaus · beide sind da, die Runde beginnt
Net.mail(net, runde) → [{ n, code, now }]     // Einladung und letzter Brief, falls unterwegs etwas verloren ging
Net.url(code) · Net.id · Net.open       // Link mit Code · Kennung der laufenden Fernpartie · wartet sie auf einen Brief?
Net.on(f) · Net.state · Net.last        // Meldungen, Stand der Verbindung, zuletzt eröffnete oder angenommene Partie
```

**Code:** `TW3`, `I` (Einladung) oder `O` (Befehle), sechs Zeichen Kennung, Punkt, dann Prüfsumme und Text in Base64. Der Text ist
verschleiert, damit man die Befehle des Gegners nicht aus Versehen mitliest; gegen Absicht schützt das nicht.

**Ablauf per Brief:** Der Zustand `{ kind, id, code, sent: { rd, l, code, out }, got }` liegt im Spielstand. `sent` sind die
zuletzt versiegelten Befehle, `out` wird 1, sobald ihr Brief kopiert oder geteilt ist. Versiegelt heißt gesichert: `main.js`
speichert im selben Augenblick, damit niemand nach dem Schließen des Fensters anders plant, als in seinem Brief steht. `got` ist
der Brief der Gegenseite: Er darf früher kommen, bleibt liegen und übersteht Speichern und Neuladen. Sind beide da, beginnt die
Runde. Ist der eigene aber noch nicht hinaus, bleibt der Briefbogen offen, bis jemand *Play round* drückt; sonst säße die andere
Seite in dieser Runde fest.

**Fremder Text:** `Net.read` prüft Prüfsumme, Aufbau, Karte und Regeln. Eine Einladung mit unbekannten oder unmöglichen Regeln wird
abgelehnt statt still geändert, denn sonst liefen die beiden Partien von der ersten Runde an auseinander. `Net.arrive` prüft Partie,
Seite, Runde und Spielstand; unerlaubte Befehle darin wirft `Sim.check` heraus.

## 22. Zähler (`tally.js`, `stats.html`, `tools/zaehler/`)

Was der Besitzer wissen muss, steht in `tidewar/README.md`; hier, woran die Zahlen hängen.

```js
Tally.init()                 // einmal beim Start, von main.js; hängt sich an start, over und crash von Game
Tally.hit(name)              // ein Strich: lädt still die Datei gleichen Namens aus dem Release „zaehler“
Tally.LIST                   // { name: "Gruppe: Eintrag" }, die einzige Liste: Spiel, Workflow und Auswertung lesen sie
```

**Weg einer Zahl:** `hit` → GitHub zählt den Abruf → `zaehler.mjs` (Workflow, nachts und nach jeder Veröffentlichung) hängt den Stand an
`verlauf.csv` auf dem Zweig `stats` → `stats.html` rechnet daraus und aus dem Stand von eben Tage und Summen.

**Summe:** Die Zahl einer Datei steigt nur. Fällt sie, wurde die Datei neu angelegt und zählt wieder von null; die Gesamtzahl ist deshalb
die Summe der Zuwächse. Antwortet GitHub nur veraltet, ist die Datei älter als die letzte Zeile, und es gilt der höhere Wert.
`verlauf.mjs` und `stats.html` rechnen das getrennt, ein Test hält sie gleich.

**Was nie passieren darf:** eine Zähldatei ersetzen (sie zählt dann von null), einen Namen der Liste ändern, aus dem Workflow nach `main`
schreiben, `hit` aus dem Kern rufen. Und das Spiel wartet nie auf eine Antwort: Ohne Netz läuft es genauso.

**Wo nicht gezählt wird:** überall außer auf der echten Adresse (`HOSTS`), im fremden Rahmen, unter Fernsteuerung, bei „Do Not Track“,
„Global Privacy Control“ und abgeschalteter Einstellung `count`. Spielzeit läuft nur bei sichtbarem Fenster, laufender Partie und
Eingaben in den letzten drei Minuten; Darstellung und Bildrate werden einmal nach zwei Minuten Spiel gemessen (`window.frames_`).
