// Fertige Lagen für die Tests beider Darstellungen: alle Einheiten, alle Geländearten, jedes Ereignis einmal.
// Benutzt von classic-page.js (2D) und play3d.js (3D).
const Situ = (() => {
  /** Pegel, Tageszeit und Wetter eines Stands festlegen. */
  function air(S, { lvl, day, wx } = {}) {
    if (lvl != null) S.tide = { ...S.tide, on: 1, f: { v: lvl, from: 1, till: 999 } };
    if (day != null) S.dawn = (((day - (S.rd - 1)) % 16) + 16) % 16;
    if (wx) S.wx = { ...S.wx, k: wx, till: 999 };
    Rules.touch(S);
    return S;
  }
  /** Karte aus Zeilen; Zeichen wie in TR, "w" = trockenfallendes Wasser. own(c, r) → Besitzer. */
  function chart(rows, biome, own = () => 0) {
    const w = rows[0].length,
      T = [];
    rows.forEach((l, r) => {
      for (let c = 0; c < w; c++) T.push({ c, r, t: l[c] == "w" ? "~" : l[c], fl: l[c] == "w" ? 1 : 0, o: "cFAPHLO".includes(l[c]) ? own(c, r) : 0, rd: 0 });
    });
    return { n: "Lab " + biome + rows.length, biome, w, h: rows.length, T, U: [] };
  }
  const ROWS = [
    "d~w..ff.mm.c.~~d",
    "dd~w.f.mm.cc.b~d",
    "~~ww..F..A..bb~~",
    "~wwb.R..H...P~w~",
    "~~b..L.f.H.bww~d",
    "d~~P...m.c.b~~~O",
    "dO~~bb.ff..~~ddd",
  ];
  /** Alle Geländearten einer Landschaft. */
  function land(biome, o = {}) {
    const M = chart(ROWS, biome, (c, r) => (c * 3 + r) % 3),
      S = Sim.create(M, { fog: 0, tide: 1, ...o.opt });
    // Straßen und ein Damm durchs Watt
    for (const l of [[[4, 2], [5, 2], [6, 3], [7, 3], [8, 3]], [[1, 3], [2, 3], [3, 3], [4, 3]]])
      for (let i = 0; i + 1 < l.length; i++) {
        const d = Hex.dir(...l[i], ...l[i + 1]);
        Rules.tile(S, ...l[i]).rd |= 1 << d;
        Rules.tile(S, ...l[i + 1]).rd |= 1 << ((d + 3) % 6);
      }
    Rules.tile(S, 5, 3).q = o.q ? 1 : 0;
    return air(S, o);
  }
  /** Alle Einheiten beider Seiten auf passendem Untergrund. */
  function army(biome = "temperate", o = {}) {
    const L = Object.keys(UN),
      ground = L.filter((k) => !UN[k].sea),
      sea = L.filter((k) => UN[k].sea && !UN[k].big && k != "k"),
      rows = [];
    for (let i = 0; i < 6; i++) rows.push(".".repeat(16));
    for (let i = 0; i < 6; i++) rows.push("~".repeat(16));
    const M = chart(rows, biome),
      S = Sim.create(M, { fog: 0, wx: 0, tide: 0 });
    let id = 1;
    const put = (k, p, c, r, more = {}) => S.U.push({ id: id++, k, p, c, r, hp: UN[k].hp, x: 0, dig: 0, f: p == 2 ? 3 : 0, in: null, st: 0, ...more });
    for (const p of [1, 2]) {
      ground.filter((k) => !UN[k].big).forEach((k, i) => put(k, p, i % 13, (p - 1) * 2 + ((i / 13) | 0)));
      sea.forEach((k, i) => put(k, p, i * 2, 6 + (p - 1)));
      put("B", p, 13, 5 + p);
      put("r", p, 14, 5 + p);
      put("T", p, 15, 5 + p);
      put("b", p, 2 + (p - 1) * 5, 4, { c2: 1 + (p - 1) * 5, r2: 4 });
      put("Y", p, 2 + (p - 1) * 5, 9, { c2: 1 + (p - 1) * 5, r2: 9 });
      put("V", p, 2 + (p - 1) * 5, 11, { c2: 1 + (p - 1) * 5, r2: 11 });
    }
    put("k", 0, 12, 9);
    S.nid = id;
    return air(S, o);
  }
  /** Zu einem Stand aus army(): jede Waffe einmal (shots) und jedes andere Ereignis in allen Spielarten (rest). */
  function events(V) {
    const id = (k, p) => V.U.find((u) => u.k == k && u.p == p).id,
      by = (i) => Rules.byId(V, i),
      snap = (i) => ({ ...by(i), mhp: Rules.mhp(by(i)) }),
      T = id("T", 1),
      E = id("E", 2),
      duel = (a, d, o = {}) => ({ e: "fight", a, d, A: snap(a), D: snap(d), n: 4, q: 2, ha: by(a).hp - 2, hd: by(d).hp - 4, ds: 1, fl: 1, amb: 1, ...o }),
      born = (id, k, p, c, r) => ({ id, k, p, c, r, hp: UN[k].hp, x: 0, dig: 0, f: 0, in: null });
    return {
      shots: V.U.filter((u) => u.p == 1).map((u) => duel(u.id, E)),
      rest: [
        duel(id("k", 0), T, { hd: 0, n: 12 }),
        ...["flood", "wave", "strike", "mine"].map((why) => ({ e: "hit", id: T, n: 3, hp: 5, why, c: 6, r: 0 })),
        { e: "move", id: T, path: [[7, 1], [8, 2], [9, 2]], f: 0 },
        { e: "move", id: id("Y", 1), path: [[3, 9], [4, 9]], f: 0 },
        { e: "move", id: id("m", 1), path: [[1, 1]], f: 0, on: id("U", 1) },
        { e: "unload", v: id("U", 1), id: T, c: 9, r: 4, f: 0 },
        { e: "spawn", why: "build", u: born(900, "Z", 1, 12, 4) },
        { e: "spawn", why: "leviathan", u: born(901, "k", 0, 9, 9) },
        { e: "spawn", why: "join", u: born(902, "m", 2, 13, 4) },
        ...["call", "land", "open"].map((st) => ({ e: "box", st, c: 11, r: 5, at: 1, k: "gold", n: 100, p: 1, id: T })),
        ...["gold", "militia", "cp", "relic", "ambush", "mine"].map((k) => ({ e: "ruin", c: 9, r: 4, id: T, p: 1, k, n: 2 })),
        ...Object.keys(CO).flatMap((co) => CO[co].pw.map((_, i) => ({ e: "power", p: 1, co, i, c: 6, r: 3, cp: 0 }))),
        { e: "cap", c: 9, r: 4, p: 1, was: 0, id: T },
        { e: "siege", c: 9, r: 4, p: 1, id: T },
        { e: "relief", p: 1 },
        { e: "heal", id: T, n: 2, hp: 10 },
        { e: "xp", id: T, x: 9 },
        { e: "name", id: T, nm: "Old Tin" },
        { e: "dig", id: T, v: 2 },
        { e: "stun", id: T, till: 3 },
        { e: "defect", id: E, p: 1 },
        { e: "omen", c: 9, r: 9 },
        { e: "look", c: 3, r: 3 },
        ...["range", "stun", "aground", "unload"].map((why) => ({ e: "fizzle", id: T, why })),
        { e: "contact", id: T, by: E, c: 6, r: 0 },
        ...[-1, 1].map((v) => ({ e: "tide", v })),
        { e: "round", rd: 3 },
        { e: "terrain", c: 4, r: 4, t: { t: "R" } },
        { e: "own", c: 4, r: 4, p: 1 },
        { e: "reveal", p: 1, till: 3 },
        ...[1, 2, 3].flatMap((p) => ["hq", "wiped", "time"].map((why) => ({ e: "win", p, why }))),
        ...V.U.slice(-12).map((u) => ({ e: "die", id: u.id, k: u.k, p: u.p, c: u.c, r: u.r })),
        { e: "gone", id: id("m", 1), k: "m", p: 1, c: 0, r: 0 },
        { e: "unbekannt" },
      ],
    };
  }
  return { air, chart, land, army, events };
})();
