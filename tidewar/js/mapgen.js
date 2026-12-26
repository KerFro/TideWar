// Schlachtfelder: handgebaute Gefechtskarten, Zufallskarten mit Kartencode und die Miniatur im Stil einer Seekarte.
//
//   Gen.list                      alle festen Karten { id, n, d, biome, size, w, h, opt, make() → M }, zuerst k1 … k5
//   Gen.make({ seed, size, type, biome })   Zufallskarte; Größen in Gen.SIZES, Arten in Gen.TYPES
//   Gen.code(o) / Gen.parse(code)           kurzer Kartencode zum Weitergeben, z. B. "KELP-4471"
//   Gen.paint(g, M, x, y, w, h, o)          Miniatur auf einen 2D-Kontext zeichnen
//
// Alle Karten hier haben eine gerade Zeilenzahl. Nur dann ist (c, r) → (W-1-c, H-1-r) eine echte Symmetrie des
// Hexfelds; der Spiegel des Feldes mit Index i ist dann schlicht W*H-1-i, und Straßenbits drehen sich um 3.
const Gen = (() => {
  const wet = (t) => WETS.includes(t);
  /** Gespiegeltes Feld. */
  const twin = (M, t) => M.T[M.T.length - 1 - (t.r * M.w + t.c)];
  const near = (M, t) => Hex.nb(M.w, M.h, t.c, t.r).map(([c, r]) => M.T[r * M.w + c]);

  // ---------- Textformat für symmetrische Karten ----------
  // Aufgeschrieben wird nur die obere Hälfte, so versetzt, wie sie auf dem Hexfeld liegt; die untere entsteht durch
  // Punktspiegelung. Zeichen wie in TR, "=" ist Watt. Gebäude mit Besitzer (ungerade: Spieler 1, gerade: Spieler 2):
  //   1/2 Fabrik · 3/4 Hafen · 5/6 Flugplatz · 7/8 Stadt · 9/0 Hauptquartier
  // roads: "c,r c,r …; …" Straßen auf dem billigsten Weg über die Punkte, "!" davor: auch über Watt
  // army: "K5,4 Y8,3/7,3 C9,5+TT *u12,8" Einheit, Feld, Heck großer Schiffe, Ladung – der Gegner bekommt das
  // Spiegelbild; mit Stern gehört beides niemandem. "1:T5,6" bekommt nur Spieler 1, "2:T5,6" nur das Spiegelbild für
  // Spieler 2: ein Ausgleich, wo Gezeiten und Zugfolge einer Seite mehr helfen (gemessen mit tests/balance.mjs)
  const OWN = { 1: "F", 2: "F", 3: "P", 4: "P", 5: "A", 6: "A", 7: "c", 8: "c", 9: "H", 0: "H" };
  function chart(o) {
    const top = o.map.trim().split("\n").map((l) => [...l.replace(/\s/g, "")]),
      swap = (ch) => (OWN[ch] ? "2143658709"["1234567890".indexOf(ch)] : ch),
      all = [...top, ...top.map((l) => l.map(swap).reverse()).reverse()],
      own = { 1: [], 2: [] },
      rows = all.map((l, r) =>
        l
          .map((ch, c) => {
            if (!OWN[ch]) return ch;
            own[+ch % 2 ? 1 : 2].push(c + "," + r);
            return OWN[ch];
          })
          .join(""),
      ),
      M = Maps.parse({ n: o.n, biome: o.biome, rows, own, flats: false, seed: Hex.hash(o.id) }),
      T = (s) => {
        const [c, r] = s.split(",").map(Number);
        return M.T[r * M.w + c];
      };
    for (const l of (o.roads || "").split(";")) {
      const p = l.replace("!", "").trim().split(/\s+/).filter(Boolean).map(T);
      for (let i = 1; i < p.length; i++)
        if (!pave(M, p[i - 1], p[i], l.includes("!"))) throw new Error(`Karte ${o.n}: kein Weg für ${l}`);
    }
    for (const s of (o.army || "").split(/\s+/).filter(Boolean)) {
      const [, who, k, a, , b, , load] = s.match(/^(\*|[12]:)?(\w)(\d+,\d+)(\/(\d+,\d+))?(\+(\w+))?$/) || [];
      if (!k) throw new Error(`Karte ${o.n}: "${s}"?`);
      both(M, k, T(a), b && T(b), { ...(load ? { load: [...load] } : {}), ...(who == "*" ? { p: 0 } : {}) }, who && +who[0]);
    }
    return M;
  }
  /** Stellt k für Spieler 1 auf Feld t (Heck auf e) und gespiegelt für Spieler 2 auf; only: nur für diesen. */
  function both(M, k, t, e, more = {}, only) {
    for (const p of only ? [only] : [1, 2]) {
      const a = p == 1 ? t : twin(M, t),
        b = e && (p == 1 ? e : twin(M, e));
      const u = { k, p, c: a.c, r: a.r, ...(b ? { c2: b.c, r2: b.r } : {}), ...more };
      if (u.load) u.load = [...u.load];
      M.U.push(u);
    }
  }
  /** Straße auf dem billigsten Weg von a nach b samt Spiegelbild; liefert die Feldindizes. wade: auch über Watt. */
  const PAVE = { ".": 1, b: 1.8, f: 1.7, m: 3.4, c: 1, F: 1, A: 1, H: 1, L: 1, R: 1.5, P: 1 };
  function pave(M, a, b, wade) {
    const p = Hex.path(M.w, M.h, a.r * M.w + a.c, b.r * M.w + b.c, (i, j, d) =>
      (M.T[i].rd >> d) & 1 ? 0.3 : (PAVE[M.T[j].t] ?? (wade && M.T[j].fl ? 1.2 : 99)),
    );
    if (!p) return null;
    for (let i = 1; i < p.length; i++) {
      const s = M.T[p[i - 1]],
        t = M.T[p[i]],
        d = Hex.dir(s.c, s.r, t.c, t.r);
      for (const [x, e] of [
        [s, d],
        [t, (d + 3) % 6],
      ]) {
        x.rd |= 1 << e;
        twin(M, x).rd |= 1 << (e + 3) % 6;
      }
    }
    return p;
  }

  // ---------- Handgebaute Karten ----------
  const CHARTS = [
    {
      id: "tea",
      n: "Tea Break",
      d: "A war the size of a tea break. Six hexes wide at low tide, two at half, none at high.",
      biome: "temperate",
      map: `
f f . . . b = ~ d d d ~ = b . f
 f . 7 . . b = ~ d d ~ = b . R f
. . . . m b = = ~ ~ ~ = b . . .
 . 9 . . m . b = = = = b . . c .
. . . . . c . b = = = b . . f .
 . . . f . . b L b b . . f . 2 .`,
      roads: "1,3 5,4 7,5 8,6; 1,3 2,1; 1,3 1,6",
      army: "T4,4 T3,6 Z3,3 R2,5 L3,4 A2,4 s4,7 1:T3,2",
      opt: { fund: [300, 300], limit: 24, tides: { intro: [[0, 2]], loop: [[-1, 4], [0, 2], [1, 2], [0, 2]] } },
    },
    {
      id: "door",
      n: "Ten Doorsteps",
      d: "Low sand, lower sand, ten mounds with a house on each. At high tide there are not enough doorsteps.",
      biome: "temperate",
      map: `
d d ~ ~ = = = = ~ ~ ~ ~ ~ = = = ~ ~ d d
 d ~ ~ = = b b b = ~ ~ ~ = = b b b = ~ ~
~ ~ = = b c b b = = ~ = = b b L b b = ~
 ~ = = = b b b = = = ~ R = = b b b = = ~
~ = = = = = = = = = ~ = = = = = = b c =
 = = b b . = = = = = = = b b = = = b b =
= b 9 . b b = = = = b = b 2 . b = = = =`,
      army: "T4,5 T5,7 T6,8 r7,7 R4,6 s6,6 A3,5 O3,6 P0,3",
      opt: { fund: [300, 300], limit: 32 },
    },
    {
      id: "lamp",
      n: "Six Lamps",
      d: "Six lamps on six rocks. Whoever keeps more of them lit wins the argument.",
      biome: "arctic",
      map: `
f f . . . b ~ ~ ~ d d d d d ~ ~ ~ ~ . . m m
 . . . . b ~ ~ d d ~ L ~ d ~ ~ b L b ~ . . m
. . c . . b ~ ~ d d ~ ~ d ~ ~ ~ b ~ ~ . . .
 . . . . 3 ~ ~ ~ d d d d ~ ~ ~ ~ ~ ~ . . c .
. m . . . . ~ ~ ~ d d ~ ~ = = ~ ~ b . . . .
 . 9 . 1 . . b = = ~ ~ ~ = R b = = b . . f .
. . . . . . b = = L = = = ~ = = = b . . . .
 . . 7 . f . b b = = b ~ ~ ~ ~ = = b . 8 . .`,
      roads: "1,5 3,5 4,3 2,2; 1,5 2,7",
      army: "T4,5 T4,6 T5,6 r5,5 Z3,6 R3,7 A2,6 H2,4 C5,3+TT P6,2 P7,3",
      opt: { fund: [400, 400], mode: "domination", goal: 60, limit: 64 },
    },
    {
      id: "plug",
      n: "Plughole",
      d: "An atoll whose lagoon empties twice a day. Do not park the fleet inside.",
      biome: "tropic",
      map: `
d d d d d d d d ~ ~ ~ ~ ~ ~ d d d d d d d d d d
 d d d d ~ ~ = = ~ = b . . ~ ~ d d ~ ~ ~ ~ d d d
d d d ~ ~ = b . b = = L f P ~ d ~ ~ = = ~ ~ d d
 d d ~ ~ = b . c . = = b b ~ ~ d ~ = b b = ~ ~ d
d ~ ~ = b . f . b = = = = = ~ ~ ~ = b . b = ~ d
 d ~ = b . m f b = = = = = = = = = = b . . b = ~
~ ~ b . f m . b = = R = = = b = = = b . . . b ~
 ~ 3 . . 7 . b = = = = = = d d = = = = b . f 2 ~
~ ~ . 9 . . . b = = = d O d = = = = b 8 . . . ~`,
      roads: "3,8 1,7; 3,8 4,7 6,3 7,3; 3,8 1,10; 3,8 4,9",
      army: "T5,8 T6,7 r6,8 r6,6 R4,8 A3,7 F3,9 H2,8 s7,8 C1,6+TT P0,7 N1,5 P0,6",
      opt: { fund: [500, 500], limit: 40, tides: { intro: [[0, 2], [1, 2]], loop: [[-1, 4], [0, 2], [1, 2]] } },
    },
    {
      id: "road",
      n: "Borrowed Road",
      d: "The sea lends you a road for four rounds. It wants it back.",
      biome: "temperate",
      map: `
m m f . . . b = ~ d d d d d ~ ~ = b L . f f . . . .
 m . . c . . b ~ ~ d O d d ~ ~ = b . c . f . . m . .
. . f . . 3 ~ ~ d d d d ~ ~ = = b . . . . . m m . .
 . f . . . . ~ ~ ~ d d ~ ~ = R = = b . F . . m . . .
. . . . . . b = ~ ~ ~ ~ = = . = = = . f . . . . 2 .
 . 9 . . f . . b = = = = = = = = ~ = b . f . . . . .
. . . . . . . . = = ~ ~ ~ L = = = = . . . 6 . . . .`,
      roads: "!7,7 12,7 13,6; 1,5 7,7; 1,5 5,2 3,1; 1,5 1,9; 7,7 4,7; 7,7 7,12; 1,9 6,10",
      army: "T6,6 T6,8 Z5,6 L6,7 K5,7 A4,6 R7,6 G7,7+TT H3,6 P7,2 P8,3 N6,3",
      // Ausgleich hier über das Wasser: Es geht eine Runde früher als sonst, so betritt Seite 2 die Straße zuerst.
      // Mit dem üblichen Fahrplan nimmt Seite 1 beide Stationen in der Mitte, bevor Seite 2 einen Zug hat.
      opt: {
        fund: [500, 500],
        mode: "domination",
        goal: 60,
        limit: 64,
        tides: { intro: [[0, 1]], loop: [[-1, 4], [0, 2], [1, 4], [0, 2]] },
      },
    },
    {
      id: "wreck",
      n: "Skeleton Crew",
      d: "Eight dead ships on a dry seabed. Some still have crew.",
      biome: "desert",
      map: `
. . f . . . b = = = R = = ~ ~ ~ = = b . . . c . . m
 . . . . c . b = = = = = ~ ~ d ~ ~ = = b . . . m m .
m . . . . b = = = = = ~ ~ d d ~ = = R = b . . m . .
 m m . . . b = = R = = ~ ~ d ~ = = = = = b . . . . 8
. m . . . . b = = = = = ~ ~ = = = = = b . . . . . .
 . . 9 . . . b = = = b b = = = = = = b . . . 2 . . .
. . . . . . . b = = = b = = = R = = = b . . . . . .
 . . . f . . . b = = = b L b = = = = b . . f . . . .`,
      roads: "2,5 4,1; 2,5 3,10 0,12; 3,10 3,15",
      army: "T5,5 T6,6 T6,8 r6,5 R5,6 s6,7 L5,7 A4,7 O3,6",
      opt: { fund: [150, 150], mode: "domination", goal: 30, limit: 48, tides: { intro: [], loop: [[-1, 6], [0, 2], [1, 2], [0, 2]] } },
    },
    {
      id: "chim",
      n: "The Chimney",
      d: "One volcano, one way through it, two old bunkers who disagree. The shore road is for swimmers.",
      biome: "volcanic",
      map: `
d d d ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ d d d d
 d d ~ ~ ~ = b b b b R b b b = = ~ ~ ~ ~ ~ d d d
d ~ ~ = b b . f m m m m m f b b b = ~ ~ ~ ~ d d
 ~ ~ = b . . . f m m m m m m L . F b = ~ ~ ~ ~ d
~ ~ b . 9 . . m m m m m m m m . . . b = = ~ ~ ~
 ~ ~ . . . . f m m m f f m m m f . . c . b = ~ ~
~ ~ . . . 1 . f m m . . . . . . . . . . . b ~ ~
 ~ . . . . . f m m . . c . . . . . . f . 8 . ~ ~
~ 3 . . 7 . m m m . . . L . m m m . . . . . . ~`,
      roads: "4,4 6,2 7,1 10,1 13,1 16,3 18,5; 4,4 5,6 4,8 1,8; 4,8 5,11 9,10 11,9 12,8",
      army: "T6,4 T5,5 T4,6 Z5,7 R6,3 L6,5 K5,4 A3,6 H3,5 P0,8 P0,7 *u12,8",
      opt: { fund: [500, 500] },
    },
    {
      id: "neigh",
      n: "Bad Neighbours",
      d: "Two fortress islands that have not spoken in years. There is a sandbar, two rounds a day. Bring boats.",
      biome: "volcanic",
      map: `
d d d ~ ~ ~ ~ ~ ~ d d d d d d d d d d ~ ~ ~ ~ ~ d d d d
 d d ~ ~ m m f R ~ ~ d d O d d d d d ~ ~ m m m . ~ ~ d d
d ~ ~ m . . c . b ~ ~ d d d b c ~ d ~ b . . . m m ~ ~ d
 d ~ m . . f . . b ~ d d ~ ~ L ~ d d ~ b . 8 . . m ~ ~ d
~ ~ m . 9 . . m m ~ ~ d d ~ ~ ~ d d ~ m m . . 6 . m ~ d
 ~ m m . . . . . m ~ ~ d d ~ ~ d d ~ ~ m m . f . . m ~ ~
~ m . . f . . . . m ~ ~ d d ~ d d ~ ~ 4 . . . 2 . m ~ ~
 ~ m . 7 . . c . . b = = = b ~ ~ ~ ~ b . . . . . . m ~ ~`,
      roads: "4,4 3,7 4,9 4,11 6,12; 4,9 8,9; 4,4 6,2; 3,7 6,7",
      army: "T7,7 T6,8 Z7,8 r7,6 E5,8 A6,6 F5,7 u8,7 H5,10 I5,11 C9,9+TT C10,9+TZ P11,10 D10,8 P10,11",
      opt: { fund: [600, 600], limit: 48, tides: { intro: [], loop: [[0, 6], [1, 4], [0, 4], [-1, 2]] } },
    },
    {
      id: "mile",
      n: "Nothing for Miles",
      d: "One road, four houses, no trees. Whoever stops gets shot.",
      biome: "arctic",
      map: `
. . . . ~ d d d d ~ ~ . . . . . . ~ d d d ~ ~ . . . . . m m . . . .
 . . . . ~ ~ d d d ~ . c . . . . . ~ d d d ~ . . . . . m m m . . . .
. . 7 . . . ~ d d ~ . . . . . . . . ~ d d d ~ . . . . . . . . . . .
 . . . . . . ~ d ~ b . . . . . . . . b ~ d ~ . . . . . c . . . . 8 .
. . . 1 . . = ~ ~ = b . . . . . . . b = R ~ = b . . . . . . . . . .
 . 9 . . . b = = = b . b = = b . . . . = = = = b . . = = b . . 6 . .
. . . . . . = = = b . b = = = = . L . . = = = . . b = = = . . 2 . .`,
      roads: "1,5 3,4; 1,5 2,7 7,10 13,3 16,7 17,6; 13,3 11,1; 3,4 2,2; 7,10 6,10; 2,7 1,10",
      army: "R4,6 R5,9 L4,5 L4,7 K3,6 G3,7+TT S2,6 A3,8 W1,8 T4,8 T5,6 H1,7 2:T4,9",
      opt: { fund: [600, 600], limit: 64 },
    },
    {
      id: "ford",
      n: "Yesterday's Ford",
      d: "The ford is where it was yesterday. Which is to say: not here.",
      biome: "tropic",
      map: `
f f . . . . f . ~ d d d d ~ . . . f . ~ d ~ . . . m m f
 f . c . . . . . ~ d d d d ~ . R f f . ~ d d ~ . . . m .
. . . . f . . ~ d ~ . ~ d d ~ . . f . ~ d d ~ . . A . .
 . . . f f . . ~ d ~ . . b b b b . . . b ~ d ~ . . . . .
. . 7 . . . ~ d ~ . f . . ~ d ~ . c . b b b b . . . f .
 . . . . . . = = = . f . . ~ d ~ . . . ~ d ~ . . 8 . f .
. . 1 . . . = = = . . . . ~ d ~ . . ~ d ~ . . . . . . .
 . . . . . f . ~ d ~ . c . = = = . L ~ d ~ . f . . . . .
. . . . 9 . . 3 d ~ . f . = = = = . ~ d ~ . f . . . . .`,
      roads: "4,8 2,6 2,4 2,1; 4,8 7,8; 4,8 3,12 2,15; 3,12 10,13 10,10 11,7; 10,13 16,10",
      army: "T5,6 T5,7 T5,9 r6,7 Z5,8 E5,10 L4,7 K5,11 A3,8 B4,10 H3,9 P8,8 C8,9+TT 1:T6,8",
      opt: { fund: [500, 500], mode: "domination", goal: 30, limit: 48 },
    },
    {
      id: "turn",
      n: "The Turnstile",
      d: "High tide: open to shipping. Low tide: open to traffic. Mind the changeover.",
      biome: "desert",
      map: `
. . m . . f . ~ ~ ~ d d d d d d d d d d d ~ ~ ~ . . . . . .
 . m m . . . . ~ ~ d d d d d O d d d d d ~ ~ . . . c . f . .
. . m . . c . . 3 ~ d d d d d d d d d d ~ P . . . . f f . .
 . . . . . . . . b ~ ~ d d d d d d d ~ ~ ~ b . . m . . . . .
. 7 . . . f . . b b ~ ~ ~ d d d d ~ ~ = = b b . m m . . 8 .
 . . . . . f f . . b = = ~ ~ ~ ~ ~ ~ = = b . . . . m . . . .
. . 9 . 1 . . . . b b = = ~ ~ ~ ~ = = = b b . . . . . . . .
 . . . . . . . . L . b b = = = = = = b b b . R . . . . 2 . .
. . . 5 . . F . . . . b b L b b b b b b . . . . c . . . . .`,
      roads: "2,6 4,6 6,8 11,8 15,8 14,9; 4,6 5,2 8,2; 2,6 3,8 2,10; 2,6 1,4; 2,10 5,9; 2,10 4,16; 4,16 8,15",
      army: "T7,6 T7,8 T6,7 Z6,6 R8,8 L7,7 K6,9 K5,7 A4,7 F3,7 H3,6 I3,9 P9,1 D9,2 N8,1 Y11,2/10,2 C9,3+TT 2:A8,6",
      opt: { fund: [700, 700], mode: "domination", goal: 80, limit: 64 },
    },
    {
      id: "cold",
      n: "Cold Fingers",
      d: "Everyone here lives across the water from someone they dislike.",
      biome: "arctic",
      map: `
. . ~ ~ d d d d d ~ ~ d d d d d d d d d d d d ~ ~ . . .
 . . . f ~ ~ ~ ~ . . . ~ ~ ~ ~ d d d d d d ~ ~ . . m m R
. . 7 . . f . . . c . m m . . ~ ~ ~ ~ d d ~ b . . . f .
 . m . . . f f . . . . . f F . . L b = ~ d ~ . . . c . .
. m m . . . ~ ~ . . . = f f . b b = ~ d d ~ . f . . . .
 . . f . ~ ~ d d ~ = = = ~ ~ ~ ~ ~ ~ d d ~ ~ . . . 6 . .
. . . . ~ d d d ~ ~ = b . ~ ~ ~ . . f . ~ . . . . 2 . .
 . . . ~ ~ d d ~ b R . . . . . . . c . . f f . . . . . .
. . . . ~ d d ~ ~ b . . m m . f . ~ ~ . . . . m . 0 . .
 . . . . ~ ~ d d ~ ~ b . = = = ~ ~ ~ d ~ ~ ~ 4 . . . . .`,
      roads: "2,11 5,10; 2,11 2,13 2,14 2,16; 2,13 10,12; 2,11 1,8 2,2 9,2 13,3 16,3",
      army: "r6,12 r7,11 T5,12 T5,11 E4,11 L6,11 K4,12 A5,13 W3,12 H3,11 P6,10 C6,9+Tr N7,10 T3,2 L4,3",
      opt: { fund: [600, 600], limit: 48 },
    },
    {
      id: "long",
      n: "A Long Evening",
      d: "Three fronts, two fleets, one budget. Put the kettle on.",
      biome: "temperate",
      map: `
. f f . . m . . . ~ ~ ~ d d d d d d d d d d d d d ~ ~ . . . . . f . . .
 . . c . m m . . . ~ ~ d d d d d d O d d d d d ~ ~ ~ . . . . f f . . c .
. . . . m . . f . b = ~ ~ d d d d d ~ ~ ~ ~ = = b P . . . . . f . . . .
 . f . . . . f f . . b b = = ~ ~ ~ ~ ~ = = b b . . . . . c . . R . . . .
. . . . F . . . . . . . b b c . m m . . R . . . . . f f . . . . m . . .
 . . . . . . . . . . f f . . . m m m . L . . A . . . . f . . . m m . . .
. . 7 . . . . . . f f f . . . . m . . . . b b = = b b . . . . . . . . .
 . . . . 5 . . . . . . . . b b b . . b b = = ~ ~ ~ = b . . . 8 . . . . .
. . . . . . . . . . . b b = = = = b = ~ ~ ~ ~ ~ ~ ~ = b . F . . . . 2 .
 . . 9 . . 1 . . . . b ~ ~ ~ ~ ~ ~ ~ ~ ~ d d O d d ~ ~ b . . . . . . . .
. . . . . . . . . . 3 ~ ~ ~ d d d d ~ ~ ~ d d d d ~ ~ . . f . . . . . .
 . . . . . . f . . . b = = = = = b L c . = ~ ~ d d ~ ~ . f . . . 8 . . .`,
      roads: "2,9 5,9 10,10; 5,9 4,7 2,6 4,4 14,4 19,5 22,5 28,3; 4,4 2,1; 2,9 3,12 1,15 5,16 6,15; 5,16 10,21",
      army:
        "T8,9 T8,7 T7,12 T6,14 Z7,9 E6,10 r9,11 R8,6 L7,8 K8,8 K7,10 A6,8 W5,10 F6,9 G6,11+TT H4,8 I3,7 " +
        "P12,9 P12,10 D13,9 N11,10 C11,9+TT Y14,10/13,10 S3,8 2:T3,10", // ohne Flugabwehr am HQ gewinnt der erste Hubschrauber
      opt: { fund: [900, 900], limit: 64 },
    },
  ];

  // ---------- Zufallskarten: Handwerkszeug ----------
  const SIZES = {
    small: { n: "Small", w: 18, h: 12, d: "One front, one coffee.", opt: { fund: [400, 400] } },
    medium: { n: "Medium", w: 24, h: 16, d: "Room for one good idea.", opt: { fund: [500, 500] } },
    large: { n: "Large", w: 30, h: 20, d: "Room for two, and somewhere to hide the third.", opt: { fund: [700, 700] } },
    huge: { n: "Huge", w: 36, h: 24, d: "Bring sandwiches.", opt: { fund: [900, 900] } },
  };
  const span = (R, a, b) => a + Hex.rnd(R) * (b - a);
  const odds = (R, p) => Hex.rnd(R) < p;
  /** Weiches Rauschen mit Wellenlänge s (in Feldern); even/odd machen daraus punkt- bzw. drehsymmetrische Felder. */
  const noise = (R, s) => {
    const V = Array.from({ length: 361 }, () => Hex.rnd(R) * 2 - 1),
      m = (i) => ((i % 19) + 19) % 19,
      at = (i, j) => V[m(i) * 19 + m(j)],
      e = (t) => t * t * (3 - 2 * t);
    return (x, y) => {
      const i = Math.floor(x / s),
        j = Math.floor(y / s),
        u = e(x / s - i),
        v = e(y / s - j);
      return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
    };
  };
  const even = (f) => (x, y) => (f(x, y) + f(-x, -y)) * 0.7;
  const odd = (f) => (x, y) => (f(x, y) - f(-x, -y)) * 0.7;
  // Grundformen: Abstand zur Kante in Feldern, innen positiv
  const blob = (x, y, r, k = 1, w = 0) => {
    const c = Math.cos(w),
      s = Math.sin(w);
    return (a, b) => {
      const u = (a - x) * c + (b - y) * s,
        v = (b - y) * c - (a - x) * s;
      return r - Math.hypot(u, v * k);
    };
  };
  const bar = (x0, y0, x1, y1, r0, r1 = r0) => {
    const dx = x1 - x0,
      dy = y1 - y0,
      l = dx * dx + dy * dy || 1;
    return (a, b) => {
      const t = Math.max(0, Math.min(1, ((a - x0) * dx + (b - y0) * dy) / l));
      return r0 + (r1 - r0) * t - Math.hypot(a - x0 - t * dx, b - y0 - t * dy);
    };
  };
  const pair = (f) => (x, y) => Math.max(f(x, y), f(-x, -y));
  const join = (...l) => (x, y) => Math.max(...l.map((f) => f(x, y)));
  const cut = (f, ...l) => (x, y) => Math.min(f(x, y), ...l.map((g) => -g(x, y)));

  // ---------- Zufallskarten: Grundrisse ----------
  // Ursprung ist die Kartenmitte, A und B sind halbe Breite und Höhe in Feldern. f liefert den Entwurf:
  //   f      Landhöhe an der Stelle (x, y); positiv ist Land. Muss wie low und drain punktsymmetrisch sein.
  //   base   Lage des Hauptquartiers von Spieler 1 (Westen)
  //   fords  Übergänge [wo, wie] in der Reihenfolge, in der sie gebaut werden. wo: "mid" durch die Kartenmitte ·
  //          "isle" ebenso, mit Insel in der Mitte · "off" gespiegeltes Paar abseits der Mitte · "net" verbindet
  //          abgelegene Inseln; wie: "=" Watt, nur bei Ebbe · "b" Sandbank, außer bei Flut · "." fester Damm
  //   low    positiv, wo das Land so niedrig liegt, dass die Flut es überspült
  //   drain  positiv, wo das Meer bei Ebbe ganz ausläuft
  // sea: Größe der Flotte zu Beginn, 0 klein · 1 üblich · 2 groß
  const home = (A) => -A + 2.7 + Math.max(0, A - 12) * 0.35;
  const TYPES = {
    lake: {
      n: "Lake",
      d: "An inland sea. Low tide puts a road through the middle.",
      sea: 1,
      f(A, B, R) {
        const a = A * span(R, 0.44, 0.52),
          b = B * span(R, 0.5, 0.6),
          sea = odds(R, 0.5)
            ? blob(0, 0, a, a / b, span(R, -0.4, 0.4))
            : join(pair(blob(a * 0.5, b * span(R, -0.35, 0.35), b * 0.9, 0.85)), blob(0, 0, b * 0.7)),
          tarn = pair(blob(-A * span(R, 0.3, 0.7), -B * span(R, 1, 1.12), span(R, 1.6, 2.4)));
        return { f: cut(() => 9, sea, tarn), base: [home(A), B * span(R, -0.35, 0.35)], fords: [["isle", "="]] };
      },
    },
    strait: {
      n: "Strait",
      d: "Two shores and a channel. The channel is not always there.",
      sea: 2,
      f(A, B, R) {
        const s = odds(R, 0.5) ? 1 : -1,
          m = s * span(R, 1.2, 2.6),
          k = s * span(R, -0.1, 0.35),
          w0 = span(R, 2, 2.5) + A * 0.045,
          g = (y) => m * Math.sin((y / B) * Math.PI * 0.95) + k * y,
          y1 = B * span(R, 0.62, 0.82),
          kind = Hex.rnd(R) * (B > 6 ? 3 : 2);
        return {
          f: join(
            (x, y) => Math.abs(x - g(y)) * 0.88 - w0 - 1.6 * (y / B) ** 2,
            pair(blob(g(y1) + span(R, -0.8, 0.8), y1, span(R, 1.2, 1.7), 1.2, span(R, 0, 3))),
          ),
          base: [home(A), B * span(R, -0.4, 0.4)],
          // eine Furt mit Insel, dazu ein Paar Sandbänke oder ein Paar weiterer Furten
          fords: kind < 1 ? [["isle", "="]] : [["off", kind < 2 ? "b" : "="], ["isle", "="]],
        };
      },
    },
    river: {
      n: "River",
      d: "One long bend after another. Cross early or cross wet.",
      sea: 0,
      f(A, B, R) {
        const s = odds(R, 0.5) ? 1 : -1,
          m = s * A * span(R, 0.18, 0.28),
          k = odds(R, 0.6) ? 1 : 1.45,
          g = (y) => m * Math.sin((y / B) * Math.PI * k),
          e = (y) => (m * Math.PI * k * Math.cos((y / B) * Math.PI * k)) / B,
          w = span(R, 1.1, 1.3) + A * 0.025;
        return {
          f: (x, y) => Math.abs(x - g(y)) / Math.hypot(1, e(y)) - w - 2.2 * Math.max(0, Math.abs(y / B) - 0.62),
          base: [home(A), B * span(R, -0.45, 0.45)],
          fords: [["off", odds(R, 0.6) ? "." : "b"], ["mid", "="]],
        };
      },
    },
    coast: {
      n: "Coast",
      d: "One road along the shore. The shore keeps moving.",
      sea: 1,
      f(A, B, R) {
        const s = odds(R, 0.5) ? 1 : -1,
          k = s * span(R, 0.05, 0.2),
          m = s * span(R, 0.4, 1.4),
          t = B * span(R, 0.42, 0.52),
          g = (x) => k * x + m * Math.sin((x / A) * Math.PI),
          u = odds(R, 0.5) ? 1 : -1,
          x1 = A * span(R, 0.14, 0.34) * u,
          x2 = -A * span(R, 0.35, 0.7) * u,
          bay = (r) => pair(blob(x1, g(x1) - t - 0.1, r, 0.8)),
          r1 = span(R, 2.1, 2.7) + B * 0.06,
          x3 = odds(R, 0.4) ? 0 : x1 * span(R, 0.9, 1.1);
        return {
          f: join(
            cut((x, y) => t + B * 0.34 * (x / A) ** 2 - Math.abs(y - g(x)), bay(r1)),
            pair(blob(x2, g(x2) - t - span(R, 2.6, 3.4), span(R, 1.2, 1.8), 1.3)),
          ),
          base: [home(A), g(home(A)) + span(R, -0.8, 0.8)],
          fords: [],
          low: (x) => 1.15 - Math.min(Math.abs(x - x3), Math.abs(x + x3)),
          drain: bay(r1 + 0.4),
        };
      },
    },
    archipelago: {
      n: "Archipelago",
      d: "Every island is somebody's flank.",
      sea: 2,
      f(A, B, R) {
        const y0 = B * span(R, -0.4, 0.4),
          x0 = -A * 0.72,
          L = [[x0, y0, B * 0.36 + 0.9]],
          far = (x, y, r) =>
            L.every(([a, b, q]) => Math.min(Math.hypot(a - x, b - y), Math.hypot(a + x, b + y)) > r + q + 1.5);
        for (let i = 0; i < 160 && L.length < 3 + A / 2.6; i++) {
          const x = span(R, -A * 0.95, A * 0.2),
            y = span(R, -B * 0.92, B * 0.92),
            r = span(R, 1.25, 1.6 + B * 0.13);
          if (far(x, y, r) && Math.hypot(x, y) > r + 1.2) L.push([x, y, r]);
        }
        const isle = ([x, y, r], i) => pair(blob(x, y, r, i ? span(R, 1, 1.5) : 0.86, i ? span(R, 0, 3) : 1.57));
        return {
          f: join(...L.map(isle)),
          base: [x0 - 0.6, y0],
          fords: [[odds(R, 0.5) ? "isle" : "off", "="], ["net", odds(R, 0.5) ? "b" : "="]],
        };
      },
    },
    atoll: {
      n: "Atoll",
      d: "A ring of islets around a lagoon that does not hold water.",
      sea: 2,
      f(A, B, R) {
        const a = A * 0.7,
          b = B * 0.68,
          t = span(R, 1.2, 1.45) + B * 0.04,
          gap = (w, r) => pair(bar(0, 0, Math.cos(w) * A * 1.4, -Math.sin(w) * A * 1.4, r)),
          far = (x, y) => Math.hypot(x / a, y / b),
          ring = (x, y) => t - Math.hypot(x, y) * Math.abs(1 - 1 / (far(x, y) || 1e-9));
        return {
          f: join(
            cut(ring, gap(span(R, 1, 1.25), 1.25), gap(Math.PI - span(R, 0.95, 1.3), 1)),
            pair(blob(-a, 0, B * 0.24 + 1.1, 0.72)),
            blob(0, 0, 1.1, 1.3, 1),
          ),
          base: [-a - 0.4, span(R, -0.6, 0.6)],
          fords: [["isle", "="], ["net", "b"]],
          drain: (x, y) => (0.62 - far(x, y)) * 4,
        };
      },
    },
    delta: {
      n: "Delta",
      d: "Three arms, a dozen fords, no agreement on which is which.",
      sea: 0,
      f(A, B, R) {
        const s = odds(R, 0.5) ? 1 : -1,
          S = Math.max(A * span(R, 0.36, 0.42), 4.2),
          m = s * span(R, 0.4, 1.2),
          w = span(R, 1.05, 1.2) + A * 0.018,
          y1 = s * B * span(R, 0.3, 0.45),
          k = (y) => S * (0.72 + 0.28 * Math.cos((y / B) * 2.6)),
          g = (y) => m * Math.sin((y / B) * Math.PI),
          x1 = g(y1) - k(y1);
        // zwei Hauptarme, dazwischen ein schräger Verbindungsarm
        return {
          f: cut(
            (x, y) => Math.min(Math.abs(x + k(y) - g(y)), Math.abs(x - k(y) - g(y))) * 0.92 - w,
            bar(x1, y1, -x1, -y1, w),
          ),
          base: [home(A) - 0.2, B * span(R, -0.4, 0.4)],
          fords: [["off", "b"], ["mid", "="]],
        };
      },
    },
    fjord: {
      n: "Fjords",
      d: "The far shore is a stone's throw away, or two days on foot.",
      sea: 1,
      f(A, B, R) {
        const s = odds(R, 0.5) ? 1 : -1,
          x1 = Math.max(3.2, A * span(R, 0.18, 0.24)),
          x2 = x1 + Math.max(4.8, A * span(R, 0.32, 0.38)),
          // Arm von oben (e = 1) oder unten (e = -1); jeder Arm bekommt durch pair sein Gegenstück
          arm = (x, e, l) =>
            pair(bar(s * x - span(R, -1.5, 1.5), -e * (B + 2), s * x, e * B * l, span(R, 1.9, 2.3), 0.9));
        return {
          f: cut(() => 9, arm(x1, 1, span(R, 0.15, 0.4)), x2 < A - 4.5 ? arm(x2, -1, span(R, -0.2, 0.2)) : () => -9),
          base: [home(A), B * span(R, -0.3, 0.5) * -s],
          fords: [["mid", "="]],
        };
      },
    },
    isthmus: {
      n: "Isthmus",
      d: "A neck of sand between two seas. At high tide the seas shake hands.",
      sea: 1,
      f(A, B, R) {
        const s = odds(R, 0.5) ? 1 : -1,
          x = s * A * span(R, 0, 0.16),
          r = B * span(R, 0.72, 0.84),
          y = B * 1.02 - r,
          sand = span(R, 1.4, 2.1);
        return {
          f: cut(
            () => 9,
            pair(blob(x, -B * 1.02, r, span(R, 0.8, 1), 1.57)),
            pair(blob(-A * span(R, 0.55, 0.75) * s, -B * 1.05, 2.2)),
          ),
          base: [home(A), B * span(R, -0.4, 0.4)],
          fords: [],
          low: (x) => sand - Math.abs(x),
          drain: (u, v) => 2.6 + B * 0.1 - Math.hypot(u * 0.8, Math.max(0, Math.abs(v) - y)),
        };
      },
    },
  };

  // ---------- Zufallskarten: Zeichenblatt ----------
  /** Leere Karte mit den Hilfen für den Aufbau. Was schreibt (put, mark), schreibt in beide Hälften. */
  function sheet(o, R) {
    const { w, h } = SIZES[o.size],
      N = w * h,
      Z = Hex.topo(w, h),
      T = [],
      list = () => new Float64Array(N),
      X = list(),
      Y = list(),
      grain = list(),
      ids = [...Array(N).keys()];
    for (let i = 0; i < N; i++) {
      const c = i % w,
        r = (i / w) | 0;
      T.push({ c, r, t: "~", o: 0, fl: 0, rd: 0 });
      X[i] = c + (r & 1) / 2 - (w - 0.5) / 2;
      Y[i] = (r - (h - 1) / 2) * 0.8660254;
    }
    for (let i = 0; i < N / 2; i++) grain[i] = grain[N - 1 - i] = Hex.rnd(R);
    const S = {
      o,
      R,
      w,
      h,
      N,
      T,
      X,
      Y,
      Z,
      ids,
      grain,
      M: { n: "", biome: o.biome, w, h, T, U: [], seed: o.seed },
      look: LOOK[o.biome],
      stock: STOCK[o.size],
      built: [], // Felder mit Gebäuden, beide Hälften
      near: list().fill(99),
      keep: new Uint8Array(N), // Übergänge: hier weder Strand noch Gebirge
      fair: new Uint8Array(N), // Fahrrinne: fällt nie trocken
      list,
      put(i, v) {
        Object.assign(T[i], v);
        Object.assign(T[N - 1 - i], v, v.o ? { o: 3 - v.o } : {});
      },
      mark: (a, i, v = 1) => (a[i] = a[N - 1 - i] = v),
      each(i, f) {
        for (let k = 1; k < Z[i].length; k += 2) f(Z[i][k]);
      },
      num(i, f) {
        let n = 0;
        for (let k = 1; k < Z[i].length; k += 2) if (f(Z[i][k])) n++;
        return n;
      },
      wet: (i) => wet(T[i].t),
      land: (i) => !wet(T[i].t),
      open: (i) => wet(T[i].t) && !T[i].fl && T[i].t != "O", // immer schiffbar
      foot: (i) => !wet(T[i].t) || !!T[i].fl, // bei Ebbe zu Fuß
      dist: (i, j) => Hex.d0(T[i].c, T[i].r, T[j].c, T[j].r),
      gap: (i) => S.near[i], // Abstand zum nächsten Gebäude, siehe raise
      rim: (i) => Math.min(T[i].c, T[i].r, w - 1 - T[i].c, h - 1 - T[i].r),
      /** Nachbarfeld in Richtung d oder -1. */
      turn(i, d) {
        const k = Z[i].findIndex((x, k) => k % 2 == 0 && x == (d + 6) % 6);
        return k < 0 ? -1 : Z[i][k + 1];
      },
      /** Schrittweite Entfernung von den Startfeldern über Felder, auf denen ok gilt. */
      walk(src, ok) {
        const D = list().fill(Infinity),
          q = [...src];
        q.forEach((i) => (D[i] = 0));
        for (let k = 0; k < q.length; k++)
          S.each(q[k], (j) => {
            if (D[j] < Infinity || !ok(j)) return;
            D[j] = D[q[k]] + 1;
            q.push(j);
          });
        return D;
      },
      /** Zusammenhängende Gebiete, das größte zuerst. */
      parts(ok) {
        const seen = new Uint8Array(N),
          L = [];
        for (const i of ids) {
          if (seen[i] || !ok(i)) continue;
          const l = [i];
          seen[i] = 1;
          for (let k = 0; k < l.length; k++)
            S.each(l[k], (j) => {
              if (seen[j] || !ok(j)) return;
              seen[j] = 1;
              l.push(j);
            });
          L.push(l);
        }
        return L.sort((a, b) => b.length - a.length);
      },
      /** Feld mit der höchsten Wertung f unter allen, für die ok gilt; -1, wenn es keines gibt. */
      best(ok, f) {
        let b = -1,
          s = -Infinity;
        for (const i of ids) {
          if (S.dist(i, N - 1 - i) < 2 || !ok(i)) continue;
          const v = f(i) + grain[i] * 0.6;
          if (v > s) {
            s = v;
            b = i;
          }
        }
        return b;
      },
    };
    return S;
  }

  // ---------- Zufallskarten: Aufbau ----------
  // Bewuchs je Landschaft: Anteil Wald und Gebirge an der Landfläche, Neigung zu flachen Küsten
  const LOOK = {
    temperate: { f: 0.17, m: 0.08, low: 0.05 },
    tropic: { f: 0.24, m: 0.06, low: 0.25 },
    desert: { f: 0.05, m: 0.11, low: 0.15 },
    arctic: { f: 0.1, m: 0.09, low: -0.05 },
    volcanic: { f: 0.1, m: 0.15, low: -0.1 },
  };
  // Gebäude je Hälfte: own = Besitz zu Beginn, free = neutral in der Reihenfolge ihrer Wichtigkeit; rigs = Bohrinseln,
  // bars = Sandbänke. Truppen: men an Land und in der Luft, ships die Flotte für wenig, übliche und viel See
  const STOCK = {
    small: { own: "FPc", free: "LcRc", rigs: 0, bars: 0, men: "TTZRLA", ships: ["P", "PC", "PC"] },
    medium: { own: "FAPc", free: "LcRFcPcA", rigs: 1, bars: 1, men: "TTTZRLKAH", ships: ["PN", "PCND", "PCCND"] },
    large: { own: "FFAPc", free: "LcRFcPcLcARc", rigs: 1, bars: 2, men: "TTTZERLKAFHI", ships: ["PCN", "PCNDY", "PCCNDQY"] },
    huge: {
      own: "FFAPcc",
      free: "LcRFcPcLcARcFcc",
      rigs: 2,
      bars: 2,
      men: "TTTTZERLKKAFGHI",
      ships: ["PCND", "PCNDQYV", "PPCCNDQYV"],
    },
  };
  /** 1. Land und Meer nach dem Entwurf, dazu Platz fürs Hauptquartier. */
  function shape(S, P) {
    const { R, N, X, Y, ids, put, mark, dist, parts } = S,
      n1 = odd(noise(R, 5.5)),
      n2 = odd(noise(R, 5.5)),
      n3 = even(noise(R, 2.7)),
      n4 = even(noise(R, 6)),
      n5 = even(noise(R, 4));
    S.fine = S.list(); // Kleinteiliges
    S.slope = S.list(); // Küste: hoch = flach und schlickig, niedrig = steil
    S.lush = S.list(); // Bewuchs
    for (let i = 0; i < N / 2; i++) {
      const x = X[i],
        y = Y[i];
      mark(S.fine, i, n3(x, y));
      mark(S.slope, i, n4(x, y) + S.look.low);
      mark(S.lush, i, n5(x, y));
      if (P.f(x + n1(x, y) * 1.5, y + n2(x, y) * 1.2) + S.fine[i] * 0.55 > 0) put(i, { t: "." });
    }
    const d = (i) => Math.hypot(X[i] - P.base[0], Y[i] - P.base[1]);
    S.hq = ids.reduce((a, i) => (d(i) < d(a) ? i : a));
    S.foe = N - 1 - S.hq;
    for (const i of ids) if (dist(i, S.hq) <= 2) put(i, { t: "." });
    // Krümel aufräumen: einzelne Landfelder werden Sandbänke, kleine Tümpel verschwinden
    for (const l of parts(S.land)) if (l.length < 3) l.forEach((i) => put(i, { t: "~", fl: 1 }));
    for (const l of parts(S.wet)) if (l.length < 4) l.forEach((i) => put(i, { t: ".", fl: 0 }));
    if (P.low)
      for (const i of ids) if (S.land(i) && dist(i, S.hq) > 3 && P.low(X[i], Y[i]) + S.fine[i] * 0.5 > 0) put(i, { t: "b" });
  }
  /** 2. Übergänge über das Wasser. */
  function fords(S, P) {
    const { R, w, h, N, B, grain, keep, hq, foe, put, mark, each, dist, wet, land, foot } = S,
      m = (h / 2 - 1) * w + ((h / 2) & 1 ? w >> 1 : (w - 1) >> 1),
      mid = dist(m, hq) <= dist(m, foe) ? m : N - 1 - m, // das Feld der Mitte, das Spieler 1 näher liegt
      core = (i) => Math.min(dist(i, mid), dist(i, N - 1 - mid));
    Object.assign(S, { mid, core });
    const cost = (k, more = () => 0) => (_, j) => (foot(j) ? 1 : k) + grain[j] * 0.7 + more(j);
    /** Übergang auf dem billigsten Weg von a zum Ziel; lange Furten bekommen alle vier Felder einen Rastplatz. */
    const ford = (a, goal, how, f) => {
      const p = Hex.path(w, h, a, goal, f);
      let run = [];
      const lay = () => {
        const n = run.length,
          k = Math.ceil(n / 4);
        run.forEach((i, z) => {
          const rest = [...Array(k).keys()].some((q) => q && z == Math.round((q * n) / k - 0.5));
          put(i, how == "=" && !rest ? { t: "~", fl: 1 } : { t: how == "." ? "." : "b", fl: 0 });
          mark(keep, i);
          if (how != ".") each(i, (j) => wet(j) && grain[j] < (how == "=" ? 0.65 : 0.45) && put(j, { t: "~", fl: 1 }));
        });
        run = [];
      };
      for (const i of p) foot(i) ? lay() : run.push(i);
      lay();
      p.forEach((i) => mark(keep, i));
    };
    for (const [where, how] of P.fords) {
      if (where == "isle") {
        // Mittelinsel: ein Feldpaar für Gebäude, daneben Platz für Nachschub; mal ein Riegel, mal rundlich
        const slim = Hex.rnd(R) < 0.45;
        put(mid, { t: ".", fl: 0 });
        each(mid, (j) => {
          if (j == N - 1 - mid) return;
          const half = Math.abs(dist(j, hq) - dist(j, foe)) < 2;
          if (half || (!slim && grain[j] > 0.3)) put(j, { t: grain[j] < 0.5 ? "." : "b", fl: 0 });
        });
      }
      if (where == "mid" && wet(mid)) put(mid, { t: "~", fl: 1 });
      if (where == "isle" || where == "mid") ford(hq, (i) => i == mid || i == N - 1 - mid, how, cost(1.4));
      const shy = (j) => (keep[j] ? 3 : 0) + (core(j) < 2 + B * 0.3 ? 8 : 0); // macht einen Bogen um die Mitte
      if (where == "off") ford(hq, (i) => i == foe, how, cost(1.6, shy));
      if (where == "net")
        // Inseln, die niemand zu Fuß erreicht, hängen sich an den nächsten Nachbarn; ferne bleiben Schiffen vorbehalten
        for (let n = 0; n < 8; n++) {
          const D = S.walk([hq, foe], foot),
            l = S.parts(land).find((l) => l.length > 2 && D[l[0]] == Infinity && !S.lone?.has(l[0])),
            p = l && Hex.path(w, h, l[0], (i) => D[i] < Infinity, cost(2));
          if (!l) break;
          if (p.filter((i) => !foot(i)).length > 6) l.forEach((i) => (S.lone ||= new Set()).add(i).add(N - 1 - i));
          else ford(p[0], (i) => D[i] < Infinity, n % 2 ? "=" : how, cost(2));
        }
    }
  }
  /** Tiefe: tief ist, was nicht am Land oder am Watt liegt. */
  function depth(S) {
    const { T, ids, fine, num, open } = S,
      D = S.walk(ids.filter(S.land), S.wet);
    for (const i of ids) if (open(i)) T[i].t = D[i] + fine[i] > 1.6 && !num(i, (j) => T[j].fl) ? "d" : "~";
    for (const i of ids) if (T[i].t == "d" && !num(i, (j) => T[j].t == "d")) T[i].t = "~";
  }
  /** 3. Hauptquartier und eigene Gebäude. */
  function base(S) {
    const { w, h, N, T, A, ids, built, fair, keep, hq, foe, put, mark, each, num, dist, gap, wet, land, open } = S;
    depth(S);
    S.raise = (i, t, o = 0) => {
      put(i, { t, o });
      built.push(i, N - 1 - i);
      for (const j of ids) S.near[j] = Math.min(S.near[j], dist(i, j), dist(N - 1 - i, j));
    };
    S.firm = (i) => T[i].t == "." && !keep[i];
    // Offenes Meer: das Gewässer, das spätestens die Flut mit seinem Spiegelbild verbindet. Gibt es keines, haben beide
    // Seiten ihr eigenes Meer; dann liegt an jedem Meer auch ein freier Hafen für die andere Seite (siehe towns)
    S.sea = new Int32Array(N); // Nummer des Meeres
    const pools = S.parts((i) => wet(i) || T[i].t == "b").filter((l) => l.length > 11),
      main = pools.find((l) => l.includes(N - 1 - l[0]));
    S.twins = !main;
    (main ? [main] : pools.slice(0, 2)).forEach((l, k) => {
      const all = new Set(l);
      for (const q of S.parts(open)) if (q.length > 5 && all.has(q[0])) q.forEach((i) => (S.sea[i] = k + 1));
    });
    /** Hafen auf Feld i: Das Becken davor bleibt immer schiffbar, samt Rinne ins tiefe Wasser. */
    S.port = (i, o) => {
      S.raise(i, "P", o);
      each(i, (j) => {
        if (!wet(j)) return;
        put(j, { t: "~", fl: 0 });
        mark(fair, j);
      });
      let a = -1;
      each(i, (j) => S.sea[j] && (a = j));
      const p = Hex.path(w, h, a, (j) => T[j].t == "d", (_, j) => (S.sea[j] ? 1 : 99)),
        D = S.walk([a], (j) => S.sea[j] && open(j)),
        pool = ids.filter((j) => D[j] < 5).sort((x, y) => D[x] - D[y] || x - y);
      for (const j of [...(p || []), ...pool.slice(0, 12)]) mark(fair, j);
    };
    S.quay = (i) => S.firm(i) && num(i, (j) => S.sea[j]) > 0 && num(i, land) > 1 && !num(i, (j) => keep[j] && T[j].fl);
    S.raise(hq, "H", 1);
    const D = (S.back = S.walk([hq], (i) => land(i) && T[i].t != "b")), // trockenen Fußes ab Hauptquartier
      E = (S.ahead = S.walk([foe], S.foot)); // bei Ebbe bis zum Gegner
    for (const k of S.stock.own) {
      const near = { F: 2.4, A: 3, c: 3.4, P: 3.5 }[k],
        side = { F: -0.2, A: 0.15 }[k] || 0, // Fabriken nach vorn, Flugplätze nach hinten
        fit = (g) =>
          S.best(
            k == "P"
              ? (i) => S.quay(i) && D[i] >= 2 && D[i] <= Math.max(6, A * 0.75) && gap(i) >= g
              : (i) => S.firm(i) && D[i] >= g && D[i] <= 6 && gap(i) >= g && num(i, land) > 2,
            (i) =>
              side * Math.min(20, E[i] - E[hq] || 0) - Math.abs(D[i] - near) + (k == "P" ? num(i, (j) => S.sea[j]) * 0.3 : 0),
          ),
        i = Math.max(fit(2), -1) < 0 ? fit(1) : fit(2);
      if (i >= 0) k == "P" ? S.port(i, 1) : S.raise(i, k, 1);
    }
  }
  /** 4. Küsten: in zusammenhängenden Abschnitten flach mit Strand und Watt oder steil. */
  function shores(S, P) {
    const { w, T, X, Y, ids, grain, fine, slope, keep, fair, put, num, gap, wet, land, open } = S,
      off = (S.off = S.walk(ids.filter(land), wet)),
      quiet = (i) => open(i) && !fair[i] && !num(i, (j) => T[j].t == "P"),
      // Schmale Fahrwasser bleiben offen: Watt gibt es nur, wo daneben freies Meer liegt
      wide = (i) =>
        Hex.disk(w, S.h, T[i].c, T[i].r, 2).reduce((m, [c, r]) => Math.max(m, wet(r * w + c) ? off[r * w + c] : 0), 0),
      mud = (l) => l.forEach((i) => put(i, { t: "~", fl: 1 })),
      flat = (i) => !!T[i].fl;
    mud(ids.filter((i) => quiet(i) && (num(i, land) > 3 || (num(i, land) && slope[i] > 0.1 && wide(i) > 2))));
    const next = (i) => off[i] == 2 && slope[i] > 0.32 && num(i, flat) > 1 && grain[i] < 0.7; // zweite Reihe
    mud(ids.filter((i) => quiet(i) && next(i) && wide(i) > 3));
    if (P.drain) mud(ids.filter((i) => quiet(i) && P.drain(X[i], Y[i]) + fine[i] > 0));
    for (const l of S.parts(open)) if (l.length < 4 && l.every(quiet)) mud(l);
    // Sandbänke draußen im Meer
    for (let n = 0; n < S.stock.bars; n++) {
      const a = S.best(
        (i) => quiet(i) && off[i] > 2 && S.rim(i) > 0 && num(i, flat) == 0,
        (i) => Math.min(off[i], 4) + grain[i] * 3,
      );
      if (a < 0) break;
      mud([a]);
      S.each(a, (j) => quiet(j) && off[j] > 2 && grain[j] < 0.45 && mud([j]));
    }
    for (const i of ids) if (S.firm(i) && gap(i) > 1 && slope[i] > 0.04 && num(i, flat)) put(i, { t: "b" });
    for (const l of S.parts((i) => T[i].t == "b")) if (l.length < 2 && !keep[l[0]]) put(l[0], { t: "." });
    depth(S);
  }
  /** 5. Neutrale Gebäude: erst die Inseln, dann gleichmäßig übers Land; Ruinen und Bohrinseln abseits. */
  function towns(S) {
    const { o, N, T, keep, built, hq, foe, mid, fair, num, dist, gap, land, best } = S,
      free = [...(S.twins ? "P" : ""), ...(S.twins ? S.stock.free.replace("P", "") : S.stock.free)],
      D = S.walk([hq], S.foot),
      E = (i) => D[N - 1 - i],
      front = (S.front = (i) => D[i] / (D[i] + E(i))), // 0 am eigenen, 1 am gegnerischen Hauptquartier
      set = (i, k) => (k == "P" ? S.port(i, 0) : S.raise(i, k)),
      // Meer, an dem das Feld liegt, und das Meer, an dem Spieler 1 keinen eigenen Hafen hat
      at = (i) => S.Z[i].reduce((m, j, k) => (k % 2 && S.sea[j]) || m, 0),
      other = S.twins && 3 - at(S.ids.find((i) => T[i].t == "P" && T[i].o == 1) ?? 0),
      shared = (i) => !S.twins || at(D[i] < E(i) ? i : N - 1 - i) == other,
      site = (i, k) =>
        k == "P" ? S.quay(i) && shared(i) : T[i].t == "." || (T[i].t == "b" && k == "R" && !keep[i]),
      take = (l) => {
        const k = free.findIndex((x) => l.includes(x));
        return k < 0 ? null : free.splice(k, 1)[0];
      };
    for (const l of S.parts((i) => land(i) && T[i].t != "b")) {
      if (l.length < 2 || l.includes(hq) || l.includes(foe)) continue;
      const own = new Set(l);
      for (let n = 0; n < (l.length > 8 ? 2 : 1); n++) {
        if (!n && l.some((i) => built.includes(i))) break;
        const k = take(n ? "cLR" : l.length < 4 ? "LcR" : l.length < 9 ? "cLRFP" : "FcAPL");
        if (!k) break;
        let i = best((i) => own.has(i) && site(i, k) && gap(i) > 2 * n, (i) => (n ? gap(i) : num(i, land)));
        // Die Kartenmitte ist ein Feldpaar: Dort bekommt jede Hälfte ihr Gebäude
        if (i < 0 && !n && k != "P" && l.includes(mid)) i = mid;
        i < 0 ? free.unshift(k) : set(i, k);
      }
    }
    const calm = (i) => D[i] < Infinity && dist(i, hq) > 3 && dist(i, foe) > 3 && num(i, land) > 2;
    for (const k of free) {
      const want = { F: 0.36, A: 0.3, P: 0.4, L: 0.45, c: 0.32, R: 0.4 }[k],
        go = (far) =>
          best(
            (i) => site(i, k) && gap(i) >= far && calm(i),
            (i) =>
              Math.min(6, gap(i)) * (k == "c" ? 1.1 : 0.7) -
              Math.abs(front(i) - want) * 14 +
              (S.rim(i) ? 0 : -2.5) +
              (k == "L" ? num(i, S.wet) * 0.8 : 0) +
              (k == "R" ? Math.min(6, D[i] + E(i) - D[foe]) * 0.6 : 0),
          ),
        i = [o.size == "small" ? 2 : 3, 2, 1].reduce((a, g) => (a < 0 ? go(g) : a), -1);
      if (i >= 0) set(i, k);
    }
    for (let n = 0; n < S.stock.rigs; n++) {
      const deep = (i) => T[i].t == "d" && S.sea[i] && num(i, (j) => S.wet(j) && !T[j].fl) == S.Z[i].length / 2,
        i = best(
          (i) => !fair[i] && gap(i) > 2 && deep(i),
          (i) => Math.min(4, S.off[i]) - Math.abs(dist(i, hq) - dist(i, foe)) * 0.4,
        );
      if (i >= 0) S.raise(i, "O");
    }
  }
  /** 6. Gebirge in Ketten quer zum Vormarsch, Wald in Gruppen. */
  function relief(S) {
    const { R, T, B, Y, ids, keep, hq, foe, lush, put, each, num, gap, dist, turn } = S,
      room = ids.filter((i) => T[i].t == ".").length,
      bare = (i, d = 0) => T[i].t == "." && !keep[i] && gap(i) > d && dist(i, hq) > 2 && dist(i, foe) > 2,
      count = (t) => ids.filter((i) => T[i].t == t).length,
      is = (t) => (j) => T[j].t == t,
      swing = (d) => d + (odds(R, 0.5) ? 1 : 5);
    for (let n = 0; n < 40 && count("m") < room * S.look.m * 0.9; n++) {
      let i = S.best(
          (i) => bare(i, 1) && !num(i, is("m")),
          (i) => 3 * Math.abs(lush[i]) - Math.abs(S.front(i) - 0.3) * 6 - Math.min(3, S.rim(i)) * 0.5 + Hex.rnd(R) * 4,
        ),
        d = (odds(R, 0.5) ? 1 : 2) + (i >= 0 && Y[i] > 0 ? 3 : 0);
      if (i < 0) break;
      for (let l = 3 + Math.floor(Hex.rnd(R) * (2 + B / 2.5)); l > 0 && i >= 0 && bare(i); l--) {
        put(i, { t: "m" });
        const e = turn(i, swing(d));
        if (e >= 0 && bare(e, 1) && odds(R, 0.45)) put(e, { t: "m" });
        i = turn(i, odds(R, 0.62) ? d : swing(d));
      }
    }
    for (const l of S.parts(is("m"))) if (l.length < 2) l.forEach((i) => put(i, { t: "f" }));
    for (let n = 0; n < 60 && count("f") < room * S.look.f; n++) {
      const a = S.best((i) => bare(i) && !num(i, is("f")), (i) => lush[i] * 4 + num(i, is("m")) + Hex.rnd(R) * 4),
        l = [a];
      if (a < 0) break;
      for (let k = 3 + Math.floor(Hex.rnd(R) * 5); k > 0 && l.length; k--) {
        const i = l.splice(Math.floor(Hex.rnd(R) * Math.min(3, l.length)), 1)[0];
        if (!bare(i)) continue;
        put(i, { t: "f" });
        each(i, (j) => bare(j) && l.push(j));
      }
    }
  }
  /** 7. Straßen: erst die Hauptstraße, dann Anschlüsse auf dem kürzesten Weg zum Netz. */
  function roads(S) {
    const { M, w, h, N, T, A, hq, foe, mid, built } = S,
      net = new Set([hq, foe]),
      step = (i, j, d) => ((T[i].rd >> d) & 1 ? 0.3 : (PAVE[T[j].t] ?? 99)),
      len = (p) => (p ? p.slice(1).reduce((s, j) => s + PAVE[T[j].t], 0) : Infinity),
      lay = (a, b) => pave(M, T[a], T[b]).forEach((j) => net.add(j).add(N - 1 - j)),
      half = Hex.path(w, h, hq, mid, step),
      full = Hex.path(w, h, hq, foe, step);
    // Führt der Weg ungefähr durch die Kartenmitte, gibt es eine Straße; sonst ein gespiegeltes Paar
    if (full) len(half) * 2 < len(full) * 1.2 + 2 ? (lay(hq, mid), lay(mid, N - 1 - mid)) : lay(hq, foe);
    const link = (i, max) => {
      const p = Hex.path(w, h, i, (j) => j != i && net.has(j), step, max);
      if (p) lay(i, p[p.length - 1]);
    };
    const near = (l) => l.sort((a, b) => S.dist(a, hq) - S.dist(b, hq));
    for (const i of near(built.filter((i) => T[i].o == 1 && i != hq))) link(i, 8 + A / 2);
    const free = built.filter((i) => !T[i].o && !"RO".includes(T[i].t) && S.front(i) <= 0.5);
    for (const i of near(free)) link(i, 9 + A / 2);
  }
  /** 8. Nachschub: Kisten fallen auf halbem Weg zwischen den Hauptquartieren: Fehlt dort Land, kommt eine Sandbank hin. */
  function crates(S) {
    const { T, ids, hq, foe, fair, put, num, dist } = S,
      half = (i) => Math.abs(dist(i, hq) - dist(i, foe)) < 2,
      dry = (j) => T[j].fl || !wet(T[j].t);
    if (ids.some((i) => half(i) && ".fb".includes(T[i].t))) return;
    const i = S.best(
      (i) => half(i) && T[i].t == "~" && !fair[i] && !num(i, (j) => T[j].t == "P"),
      (i) => num(i, dry) + (T[i].fl ? 2 : 0) + Math.min(2, S.rim(i)),
    );
    if (i >= 0) put(i, { t: "b", fl: 0 });
  }
  /** 9. Truppen beider Seiten. */
  function troops(S) {
    const { o, M, N, T, Z, ids, built, hq, num, dist, back, ahead } = S,
      used = new Set(built),
      dock = ids.find((i) => T[i].t == "P" && T[i].o == 1),
      sail = dock == null ? S.list().fill(Infinity) : S.walk([dock], (i) => S.sea[i] && S.open(i)),
      fleet = TYPES[o.type].sea,
      crew = [], // [Feld, Reichweite] der schon aufgestellten Einheiten
      // Niemand steht so, dass in der ersten Runde geschossen werden kann, auch nicht mit dem Kommandeur, der weiter trifft
      calm = (i, r) => [...crew, [i, r]].every(([j, q]) => dist(i, N - 1 - j) > Math.max(q, r) + 1),
      post = (k, ok, f, more) => {
        const { r, big } = UN[k],
          i = S.best((i) => !used.has(i) && ok(i) && calm(i, r), f),
          e = big && i >= 0 ? Z[i].find((j, q) => q % 2 && T[j].t == "d" && !used.has(j) && calm(j, r)) : i;
        if (i < 0 || e == null) return false;
        for (const j of new Set([i, e])) {
          used.add(j).add(N - 1 - j);
          crew.push([j, r]);
        }
        both(M, k, T[i], e != i && T[e], more);
        return true;
      };
    for (const k of S.stock.men) {
      const rear = "AWSFEG".includes(k) ? 1 : -1;
      post(
        k,
        (i) => ".f".includes(T[i].t) && back[i] <= 5,
        (i) =>
          -Math.abs(ahead[i] - ahead[hq] + 2 - rear * 1.5) * 0.8 -
          back[i] * 0.5 +
          (UN[k].foot && T[i].t == "f" ? 0.5 : 0) +
          (T[i].rd ? 0.4 : 0),
      ) || post(k, (i) => ".fb".includes(T[i].t) && S.front(i) < 0.35, (i) => -dist(i, hq) - (T[i].t == "b" ? 1 : 0));
    }
    for (const k of S.stock.ships[fleet]) {
      const want = { C: 1, N: 1, P: 3, D: 3, Q: 4, Y: 4, V: 4 }[k],
        blue = UN[k].big || k == "Q";
      post(
        k,
        (i) => sail[i] > 0 && sail[i] < 9 && (!blue || (T[i].t == "d" && num(i, (j) => T[j].t == "d") > 1)),
        // mit Abstand zum gegnerischen Hafen, damit nicht schon die erste Runde Schiffe kostet
        (i) => -Math.abs(sail[i] - want) * 0.7 + Math.min(11, dist(i, N - 1 - dock)) * 0.4,
        k == "C" && fleet == 2 ? { load: ["T", "T"] } : {},
      );
    }
  }
  function build(o, R) {
    const S = sheet(o, R),
      A = (S.A = S.w / 2),
      B = (S.B = S.h * 0.433),
      P = TYPES[o.type].f(A, B, R);
    for (const f of [shape, fords, base, shores, towns, relief, roads, crates, troops]) f(S, P);
    return S.M;
  }
  /** Laufkosten vom Hauptquartier des ersten Spielers zu jedem Feld, je eine Liste für Ebbe, halbes Wasser und Flut. */
  function walks(M) {
    const S = { W: M.w, H: M.h, G: M.T },
      Z = Hex.topo(M.w, M.h),
      a = M.T.findIndex((t) => t.t == "H" && t.o == 1);
    return [-1, 0, 1].map((l) => {
      const D = new Float64Array(M.T.length).fill(Infinity),
        q = Hex.heap();
      D[a] = 0;
      q.push(a, 0);
      while (q.size()) {
        const [i, d] = q.pop();
        if (d > D[i]) continue;
        for (let k = 0; k < Z[i].length; k += 2) {
          const j = Z[i][k + 1],
            w = Rules.step(S, "T", i, j, Z[i][k], l);
          if (w >= 90 || d + w >= D[j]) continue;
          D[j] = d + w;
          q.push(j, D[j]);
        }
      }
      return D;
    });
  }
  /** Mängel einer Zufallskarte. Leer heißt spielbar; note() bewertet dann, wie gut sie ist. */
  function flaws(M, D, W) {
    const e = [...Maps.check(M)],
      n = (t, o) => M.T.filter((x) => x.t == t && (o == null || x.o == o)).length,
      S = { W: M.w, H: M.h, G: M.T },
      T = Hex.topo(M.w, M.h),
      N = M.T.length,
      fill = (src, ok) => {
        const D = new Uint8Array(N),
          q = [...src];
        q.forEach((i) => (D[i] = 1));
        for (let k = 0; k < q.length; k++)
          for (let z = 1; z < T[q[k]].length; z += 2) {
            const j = T[q[k]][z];
            if (!D[j] && ok(j)) {
              D[j] = 1;
              q.push(j);
            }
          }
        return D;
      },
      all = M.T.map((_, i) => i),
      by = (i, f) => T[i].some((j, k) => k % 2 && f(j)),
      room = (i, l) => fill([i], (j) => Rules.step(S, "P", j, j, 0, l) < 90).reduce((a, b) => a + b, 0),
      hq = M.T.findIndex((t) => t.t == "H" && t.o == 1),
      foe = N - 1 - hq,
      d = Hex.dist(M.T[hq], M.T[foe]);
    if (!n("P", 1)) e.push("kein eigener Hafen");
    if (n("L") < 2 || n("L") > 4) e.push(n("L") + " Radarstationen");
    if (n("R") < 2 || n("R") > 4) e.push(n("R") + " Ruinen");
    if (!n("c", 0)) e.push("keine freie Stadt");
    if (W[0] > 2 * d + 4) e.push("Weg zu lang");
    const late = all.filter((i) => "cFAHLR".includes(M.T[i].t) && Math.min(D[2][i], 99) - D[0][i] >= 2);
    if (W[2] - W[0] < 3 || late.length < 3) e.push("Gezeiten ändern nichts");
    // Erreichbar: bei Ebbe zu Fuß oder mit dem Schiff an eine Küste. Beide Flotten müssen sich begegnen können: im selben
    // Meer (spätestens bei Flut), oder jede Seite findet am Meer der anderen einen freien Hafen
    const swim = (j) => Rules.step(S, "P", j, j, 0, 1) < 90,
      sail = (o) => fill(all.filter((i) => M.T[i].t == "P" && o.includes(M.T[i].o)), swim),
      own = sail([1]),
      ship = sail([0, 1, 2]);
    if (!all.some((i) => M.T[i].t == "P" && M.T[i].o != 1 && own[i])) e.push("Flotten ohne Gegner");
    const foot = fill([hq, foe], (j) => Rules.step(S, "T", j, j, 0, -1) < 90),
      dry = all.filter((i) => !wet(M.T[i].t) && (foot[i] || by(i, (j) => ship[j]))),
      shore = fill(dry, (j) => !wet(M.T[j].t) || M.T[j].fl);
    all.forEach((i) => {
      const t = M.T[i];
      if ("cFAHLR".includes(t.t) && !shore[i]) e.push(`${t.t} unerreichbar (${t.c},${t.r})`);
      if ("PO".includes(t.t) && !by(i, (j) => ship[j])) e.push(`${t.t} ohne Seeweg (${t.c},${t.r})`);
      if (t.t == "P" && by(i, (j) => M.T[j].fl)) e.push(`Hafen am Watt (${t.c},${t.r})`);
      if (t.t == "P" && i < N / 2 && room(i, -1) < 6) e.push(`Hafenbecken zu klein (${t.c},${t.r})`);
    });
    const crew = M.U.filter((u) => u.p == 1);
    if (crew.filter((u) => UN[u.k].cap).length < 3) e.push("zu wenig Infanterie");
    if (crew.some((u) => UN[u.k].sea && room(u.r * M.w + u.c, 0) < 12)) e.push("Flotte im Tümpel");
    const half = (t) => Math.abs(Hex.dist(t, M.T[hq]) - Hex.dist(t, M.T[foe])) < 2;
    if (!M.T.some((t) => ".fb".includes(t.t) && half(t))) e.push("kein Platz für Nachschub");
    return e;
  }
  const note = (M, W) => {
    const f = (a, b) => (b == Infinity ? 2 : Math.min(2, b / a)),
      land = M.T.filter((t) => !wet(t.t)).length / M.T.length;
    return f(W[0], W[1]) + 0.5 * f(W[1] == Infinity ? W[0] : W[1], W[2]) - Math.max(0, 0.3 - land) * 4;
  };
  /** Zufallskarte. Aus mehreren Entwürfen gewinnt der, auf dem die Gezeiten am meisten bewegen. */
  function make(o) {
    const q = full(o),
      best = { s: -Infinity };
    for (let k = 0; k < 10 && !(k > 1 && best.ok); k++) {
      const M = build(q, { rng: Hex.hash("tidewar", q.type, q.size, q.biome, q.seed, k) }),
        foe = M.T.findIndex((t) => t.t == "H" && t.o == 2),
        D = walks(M),
        W = D.map((d) => d[foe]),
        bad = flaws(M, D, W).length,
        s = note(M, W) - bad * 9;
      if (s > best.s) Object.assign(best, { M, s, ok: !bad });
    }
    return Object.assign(best.M, { n: title(q), d: TYPES[q.type].d, code: code(q), opt: SIZES[q.size].opt });
  }

  // ---------- Kartencode und Namen ----------
  // Das Wort steht für Art und Landschaft, die Zahl für Seed und Größe: Zahl = 4 × Seed + Größe
  const WORDS = {
    lake: "HERON LOTUS SALT TERN KETTLE",
    strait: "SKATE MANTA COBRA ORCA FLINT",
    river: "OTTER MANGO CAMEL SLED LAVA",
    coast: "GULL PALM DUNE SEAL BASALT",
    archipelago: "KELP CORAL SCARAB FLOE EMBER",
    atoll: "WHELK CONCH AGAVE AUK CRATER",
    delta: "EEL PRAWN JACKAL GOOSE SOOT",
    fjord: "COD PARROT CACTUS PUFFIN PUMICE",
    isthmus: "CRAB TURTLE AMBER WALRUS ASH",
  };
  const LANDS = ["temperate", "tropic", "desert", "arctic", "volcanic"],
    BIG = Object.keys(SIZES),
    SEEDS = 2500;
  /** Vollständige Angaben: Seed im erlaubten Bereich, Fehlendes nach dem Seed gewählt. */
  function full(o = {}) {
    const seed = Math.abs(Math.trunc(+o.seed || 0)) % SEEDS,
      any = (l, v) => (l.includes(v) ? v : l[Hex.hash(l.length, seed) % l.length]);
    return { type: any(Object.keys(TYPES), o.type), size: any(BIG, o.size), biome: any(LANDS, o.biome), seed };
  }
  /** Kurzer Kartencode, z. B. "KELP-4471". */
  function code(o) {
    const q = full(o),
      word = WORDS[q.type].split(" ")[LANDS.indexOf(q.biome)];
    return word + "-" + String(q.seed * 4 + BIG.indexOf(q.size)).padStart(4, "0");
  }
  /** Angaben zu einem Kartencode oder null. Groß- und Kleinschreibung, Leerzeichen und Strich sind egal. */
  function parse(s) {
    const [, word, n] = String(s).trim().toUpperCase().match(/^([A-Z]+)[\s\-–_]*(\d{1,4})$/) || [],
      type = word && Object.keys(WORDS).find((k) => WORDS[k].split(" ").includes(word));
    if (!type) return null;
    return { type, size: BIG[n % 4], biome: LANDS[WORDS[type].split(" ").indexOf(word)], seed: n >> 2 };
  }
  // Namen: "Widow's Narrows"
  const WHOSE = (
    "Widow's Tanner's Pilot's Nobody's Paymaster's Bishop's Cousin's Drummer's Cooper's Gunner's Borrowed Second-Best Sorry " +
    "Long Little Cold Crooked Lower Old Wrong Spare Quiet Late Thin Middling Unlucky Half Patient Damp Lesser Mutton Gallows"
  ).split(" ");
  const WHAT = {
    lake: "Mere Water Basin Pond Broad",
    strait: "Narrows Sound Gut Race Passage",
    river: "Bend Reach Crossing Elbow Water",
    coast: "Strand Shore Links Mile Road",
    archipelago: "Stones Skerries Crumbs Cays Dozen",
    atoll: "Ring Collar Saucer Necklace Horseshoe",
    delta: "Fork Fingers Braid Ditches Sluice",
    fjord: "Arm Deep Cut Firth Sleeve",
    isthmus: "Neck Bar Doorstep Spit Handshake",
  };
  const title = (q) => {
    const R = { rng: Hex.hash("name", q.type, q.size, q.biome, q.seed) };
    return Hex.pick(R, WHOSE) + " " + Hex.pick(R, WHAT[q.type].split(" "));
  };

  // ---------- Verzeichnis ----------
  const grade = (n) => (n < 300 ? "small" : n < 480 ? "medium" : n < 720 ? "large" : "huge");
  const list = [
    ...Maps.LV.map((l, i) => ({
      id: "k" + (i + 1),
      n: l.n,
      d: l.d,
      biome: "temperate",
      w: l.g.w,
      h: l.g.h,
      opt: {},
      make: () => Maps.classic(i),
    })),
    ...CHARTS.map((o) => {
      const { id, n, d, biome, opt, map } = o,
        l = map.trim().split("\n");
      return { id, n, d, biome, w: l[0].split(" ").length, h: l.length * 2, opt, make: () => chart(o) };
    }),
  ].map((m) => ({ ...m, size: grade(m.w * m.h) }));

  // ---------- Miniatur ----------
  // Gezeichnet wird in Feldkoordinaten (Radius 1, siehe Hex.pos); der Kontext ist entsprechend skaliert.
  const INK = "#0a1722",
    SIDE = ["#a9a08c", "#3e9bdc", "#e2523a"],
    // Land, Wald, Baum, Berg hell, Berg dunkel, Strand
    TINT = {
      temperate: ["#dedbae", "#b0c28d", "#567850", "#cdbf98", "#85725a", "#f4e7bd"],
      tropic: ["#e6dfae", "#a6c58a", "#3f7a4f", "#cdbf95", "#80714f", "#f6e8b9"],
      desert: ["#efdcab", "#cbc48f", "#80824a", "#dcb988", "#9a6f47", "#f7e9c0"],
      arctic: ["#eef0ec", "#c3d3cf", "#55757a", "#d5dde0", "#76888f", "#dfe3dc"],
      volcanic: ["#d5c7ae", "#aeb08c", "#5b6b49", "#a8978a", "#5b4a47", "#b9ab98"],
    };
  const CX = [1, 1, 0, -1, -1, 0],
    CY = [-1, 1, 2, 1, -1, -2];
  /** Umriss einer Feldmenge als geschlossene, geglättete Linienzüge. Der Rand der Karte läuft nach außen weiter. */
  function outline(M, has, soft = 2) {
    const E = new Map(),
      n = 3,
      key = (x, y) => (x + 64) * 8192 + y + 64,
      clamp = (v, m) => Math.max(0, Math.min(m - 1, v)),
      inn = (c, r) =>
        c >= -n && r >= -n && c < M.w + n && r < M.h + n && has(M.T[clamp(r, M.h) * M.w + clamp(c, M.w)]);
    for (let r = -n; r < M.h + n; r++)
      for (let c = -n; c < M.w + n; c++) {
        if (!inn(c, r)) continue;
        const x = 2 * c + (r & 1),
          y = 3 * r;
        Hex.DIR[r & 1].forEach(([a, b], d) => {
          if (inn(c + a, r + b)) return;
          const e = (d + 1) % 6;
          E.set(key(x + CX[d], y + CY[d]), [x + CX[e], y + CY[e]]);
        });
      }
    const L = [];
    for (let k of [...E.keys()]) {
      let l = [];
      while (E.has(k)) {
        const p = E.get(k);
        E.delete(k);
        l.push(p);
        k = key(...p);
      }
      if (!l.length) continue;
      for (let i = 0; i < soft; i++)
        l = l.map(([x, y], j) => {
          const a = l[(j || l.length) - 1],
            b = l[(j + 1) % l.length];
          return [(a[0] + 2 * x + b[0]) / 4, (a[1] + 2 * y + b[1]) / 4];
        });
      L.push(l.map(([x, y]) => [(x * Hex.X) / 2, y / 2]));
    }
    return L;
  }
  function trace(g, L) {
    g.beginPath();
    for (const l of L) {
      const z = l[l.length - 1];
      g.moveTo((z[0] + l[0][0]) / 2, (z[1] + l[0][1]) / 2);
      l.forEach(([x, y], i) => {
        const b = l[(i + 1) % l.length];
        g.quadraticCurveTo(x, y, (x + b[0]) / 2, (y + b[1]) / 2);
      });
      g.closePath();
    }
  }
  const poly = (g, l) => {
    g.beginPath();
    l.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  };
  const disc = (g, x, y, r) => {
    g.beginPath();
    g.arc(x, y, r, 0, 7);
  };
  /** Gebäudezeichen um den Nullpunkt, etwa im Kreis mit Radius 1. */
  const SIGN = {
    H(g) {
      poly(g, [...Array(10).keys()].map((i) => {
        const a = (i * Math.PI) / 5 - Math.PI / 2,
          r = i % 2 ? 0.34 : 0.8;
        return [Math.cos(a) * r, Math.sin(a) * r];
      }));
      g.fill();
    },
    F(g) {
      poly(g, [[-0.62, 0.48], [-0.62, -0.1], [-0.2, -0.42], [-0.2, -0.1], [0.22, -0.42], [0.22, -0.1], [0.62, -0.42], [0.62, 0.48]]);
      g.fill();
    },
    A(g) {
      poly(g, [[0, -0.72], [0.13, -0.2], [0.72, 0.14], [0.72, 0.32], [0.12, 0.16], [0.09, 0.46], [0.28, 0.64], [0, 0.6]]);
      g.fill();
      poly(g, [[0, -0.72], [-0.13, -0.2], [-0.72, 0.14], [-0.72, 0.32], [-0.12, 0.16], [-0.09, 0.46], [-0.28, 0.64], [0, 0.6]]);
      g.fill();
    },
    P(g) {
      g.lineWidth = 0.2;
      disc(g, 0, -0.5, 0.17);
      g.stroke();
      g.beginPath();
      g.moveTo(0, -0.32);
      g.lineTo(0, 0.6);
      g.moveTo(-0.3, -0.12);
      g.lineTo(0.3, -0.12);
      g.moveTo(-0.58, 0.16);
      g.quadraticCurveTo(-0.45, 0.6, 0, 0.6);
      g.quadraticCurveTo(0.45, 0.6, 0.58, 0.16);
      g.stroke();
    },
    L(g) {
      disc(g, 0, 0.42, 0.17);
      g.fill();
      g.lineWidth = 0.19;
      for (const r of [0.5, 0.92]) {
        g.beginPath();
        g.arc(0, 0.42, r, -Math.PI * 0.8, -Math.PI * 0.2);
        g.stroke();
      }
    },
    c(g) {
      poly(g, [[-0.62, 0.5], [-0.62, 0], [-0.3, -0.3], [0.02, 0], [0.02, -0.55], [0.6, -0.55], [0.6, 0.5]]);
      g.fill();
    },
  };
  /**
   * Zeichnet die Karte in das Rechteck x, y, w, h und liefert { s, at(c, r) → [px, py] } für eigene Einträge.
   * o: tide -1 | 0 | 1 zeigt den Pegel statt der Seekarte, units: Startaufstellung, frame: 0 = ohne Rand
   */
  function paint(g, M, x, y, w, h, o = {}) {
    const W = Hex.X * (M.w + 0.5),
      H = 1.5 * M.h + 0.5,
      b = o.frame === 0 ? 0 : Math.max(2, Math.min(w, h) * 0.018),
      s = Math.min((w - 2 * b) / W, (h - 2 * b) / H),
      ox = x + (w - s * W) / 2,
      oy = y + (h - s * H) / 2,
      px = 1 / s,
      C = TINT[M.biome] || TINT.temperate,
      fein = s > 7,
      v = o.tide,
      rnd = (t, n) => ((Math.imul(t.c * 73 + t.r * 151 + n * 37 + 11, 2654435761) >>> 0) % 1000) / 1000,
      ctr = (t) => Hex.pos(t.c, t.r),
      dry = (t) => !wet(t.t) || (v < 0 && !!t.fl),
      land = outline(M, (t) => dry(t) && !(v > 0 && t.t == "b")),
      paint = (L, f) => {
        trace(g, L);
        g.fillStyle = f;
        g.fill();
      },
      line = (L, c, n) => {
        trace(g, L);
        g.strokeStyle = c;
        g.lineWidth = n;
        g.stroke();
      };
    g.save();
    g.beginPath();
    g.rect(ox, oy, s * W, s * H);
    g.clip();
    g.translate(ox + (s * Hex.X) / 2, oy + s);
    g.scale(s, s);
    g.lineJoin = g.lineCap = "round";

    // Wasser: Tiefe in drei Stufen
    g.fillStyle = "#143648";
    g.fillRect(-2, -2, W + 4, H + 4);
    const shoal = outline(M, (t) => t.t != "d" && t.t != "O");
    paint(shoal, "#1f5468");
    line(shoal, "#3a7487", Math.max(0.05, 0.6 * px));

    // Watt: gepunktet, mit gestricheltem Rand
    if (!(v < 0)) {
      const flat = outline(M, (t) => t.fl || !wet(t.t));
      paint(flat, "#47787a");
      g.setLineDash([0.34, 0.3]);
      line(flat, "#d8c691", Math.max(0.1, 0.9 * px));
      g.setLineDash([]);
      g.fillStyle = "#d8c691";
      for (const t of M.T)
        if (t.fl) {
          const [a, c] = ctr(t);
          for (let i = 0; i < (fein ? 6 : 3); i++) {
            const e = i * 1.05 + rnd(t, 1) * 6,
              d = 0.28 + rnd(t, i + 2) * 0.42;
            disc(g, a + Math.cos(e) * d, c + Math.sin(e) * d, Math.max(0.06, 0.45 * px));
            g.fill();
          }
        }
    }
    // Küste
    line(land, "#bfe0dc30", 1);
    line(land, "#bfe0dc40", 0.5);
    paint(land, C[0]);
    g.save();
    trace(g, land);
    g.clip();
    if (v < 0) paint(outline(M, (t) => t.fl), "#cdbb8c");
    if (!(v > 0)) {
      paint(outline(M, (t) => t.t == "b"), C[5]);
      g.fillStyle = "#b99a5c";
      for (const t of M.T)
        if (t.t == "b" || (v < 0 && t.fl)) {
          const [a, c] = ctr(t);
          for (let i = 0; i < 4; i++) {
            disc(g, a + (rnd(t, i) - 0.5) * 1.3, c + (rnd(t, i + 5) - 0.5) * 1.2, Math.max(0.05, 0.35 * px));
            g.fill();
          }
        }
    }
    paint(outline(M, (t) => t.t == "f"), C[1]);
    paint(outline(M, (t) => t.t == "m"), C[3]);
    // Hochwasserlinie: Was innerhalb liegt, bleibt auch bei Flut trocken
    if (!(v > 0)) line(outline(M, (t) => !wet(t.t) && t.t != "b"), "#7d623a66", Math.max(0.07, 0.6 * px));
    g.restore();
    line(land, INK, Math.max(0.09, 0.8 * px));

    // Straßen; über Watt gestrichelt
    for (const [col, n] of [
      [C[0], 0.36],
      ["#6d4c33", 0.17],
    ]) {
      g.strokeStyle = col;
      g.lineWidth = Math.max(n, n * 6 * px);
      for (const t of M.T) {
        if (!t.rd) continue;
        const [a, c] = ctr(t),
          D = [0, 1, 2, 3, 4, 5].filter((d) => (t.rd >> d) & 1),
          mid = (d) => [a + Math.cos((d * Math.PI) / 3) * 0.866, c + Math.sin((d * Math.PI) / 3) * 0.866];
        g.setLineDash(t.fl && !(v < 0) ? [0.2, 0.32] : []);
        g.beginPath();
        if (D.length == 2) {
          g.moveTo(...mid(D[0]));
          g.quadraticCurveTo(a, c, ...mid(D[1]));
        } else
          for (const d of D) {
            g.moveTo(a, c);
            g.lineTo(...mid(d));
          }
        g.stroke();
      }
    }
    g.setLineDash([]);

    // Wald und Gebirge, von hinten nach vorn
    for (const t of M.T) {
      const [a, c] = ctr(t);
      if (t.t == "f")
        for (let i = 0; i < (fein ? 4 : 2); i++) {
          const e = a + [-0.42, 0.34, -0.05, 0.5][i] + (rnd(t, i) - 0.5) * 0.25,
            f = c + [-0.2, -0.38, 0.28, 0.3][i] + (rnd(t, i + 4) - 0.5) * 0.2,
            n = 0.24 + rnd(t, i + 8) * 0.08;
          g.fillStyle = C[2];
          poly(g, [[e, f - n * 1.5], [e + n, f + n * 0.7], [e - n, f + n * 0.7]]);
          g.fill();
        }
      if (t.t == "m")
        for (const [i, e, f, n] of [
          [0, a + 0.3, c + 0.05, 0.5],
          [1, a - 0.18, c + 0.42, 0.68],
        ]) {
          const q = n * (0.92 + rnd(t, i) * 0.25);
          poly(g, [[e - q, f + q * 0.35], [e - q * 0.08, f - q], [e + q, f + q * 0.35]]);
          g.fillStyle = C[4];
          g.fill();
          poly(g, [[e - q, f + q * 0.35], [e - q * 0.08, f - q], [e + q * 0.12, f - q * 0.2], [e - q * 0.12, f + q * 0.35]]);
          g.fillStyle = "#fbf6e6";
          g.fill();
        }
    }

    // Gebäude: Meridian rund, Cinder als Raute, neutral eckig
    const R = Math.max(0.62, Math.min(1.05, 3.4 * px));
    for (const t of M.T) {
      const [a, c] = ctr(t);
      if (!"HFAPLcRO".includes(t.t)) continue;
      g.save();
      g.translate(a, c);
      g.scale(R, R);
      if (t.t == "O") {
        g.strokeStyle = "#efe5cf";
        g.lineWidth = 0.17;
        g.beginPath();
        g.moveTo(-0.5, 0.6);
        g.lineTo(0, -0.7);
        g.lineTo(0.5, 0.6);
        g.moveTo(-0.32, 0.1);
        g.lineTo(0.32, 0.1);
        g.moveTo(-0.7, 0.6);
        g.lineTo(0.7, 0.6);
        g.stroke();
      } else if (t.t == "R") {
        g.strokeStyle = "#4a4038";
        g.lineWidth = 0.2;
        g.beginPath();
        g.moveTo(-0.7, 0.55);
        g.lineTo(0.7, 0.55);
        g.moveTo(-0.45, 0.5);
        g.lineTo(-0.45, -0.45);
        g.moveTo(0, 0.5);
        g.lineTo(0, -0.1);
        g.moveTo(0.45, 0.5);
        g.lineTo(0.45, -0.6);
        g.stroke();
      } else {
        const hq = t.t == "H" ? 1.35 : 1;
        g.scale(hq, hq);
        const box = () => {
          if (t.o == 1) disc(g, 0, 0, 0.98);
          else if (t.o == 2) poly(g, [[0, -1.22], [1.22, 0], [0, 1.22], [-1.22, 0]]);
          else poly(g, [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]);
        };
        box();
        g.fillStyle = SIDE[t.o];
        g.strokeStyle = INK;
        g.lineWidth = 0.22;
        g.stroke();
        g.fill();
        g.fillStyle = g.strokeStyle = t.o ? "#fffaf0" : INK;
        if (s * R > 4 || t.t == "H") {
          g.scale(0.82, 0.82);
          SIGN[t.t](g);
        }
      }
      g.restore();
    }
    if (o.units)
      for (const u of M.U) {
        const [a, c] = ctr(u);
        g.lineWidth = 0.12;
        g.strokeStyle = INK;
        g.fillStyle = SIDE[u.p];
        if (u.c2 != null) {
          const [e, f] = Hex.pos(u.c2, u.r2);
          g.lineWidth = 0.9;
          g.strokeStyle = SIDE[u.p];
          g.beginPath();
          g.moveTo(a, c);
          g.lineTo(e, f);
          g.stroke();
        }
        disc(g, a, c, 0.55);
        g.fill();
        g.lineWidth = 0.1;
        g.strokeStyle = "#fffaf0";
        g.stroke();
      }
    g.restore();

    // Kartenrahmen mit Gradeinteilung
    if (b) {
      g.save();
      g.lineWidth = 1;
      g.strokeStyle = "#efe5cf";
      g.strokeRect(ox - b, oy - b, s * W + 2 * b, s * H + 2 * b);
      g.strokeRect(ox - 0.5, oy - 0.5, s * W + 1, s * H + 1);
      g.fillStyle = "#efe5cf";
      const n = 2 * Math.round(M.w / 4),
        m = 2 * Math.round(M.h / 4);
      for (let i = 0; i < n; i += 2) {
        g.fillRect(ox + (s * W * i) / n, oy - b, (s * W) / n, b);
        g.fillRect(ox + (s * W * (i + 1)) / n, oy + s * H, (s * W) / n, b);
      }
      for (let i = 0; i < m; i += 2) {
        g.fillRect(ox - b, oy + (s * H * i) / m, b, (s * H) / m);
        g.fillRect(ox + s * W, oy + (s * H * (i + 1)) / m, b, (s * H) / m);
      }
      g.restore();
    }
    return {
      s,
      at(c, r) {
        const [a, e] = Hex.pos(c, r);
        return [ox + (a + Hex.X / 2) * s, oy + (e + 1) * s];
      },
    };
  }
  return { list, make, code, parse, paint, SIZES, TYPES };
})();
