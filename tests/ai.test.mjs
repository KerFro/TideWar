// Computergegner: gültige und wiederholbare Befehle, kein Schummeln, Flut, Hauptquartier, Vorgaben je Einheit,
// Spielstärke der vier Stufen, Rechenzeit.
// Ausführen: node --test tests/ai.test.mjs        (weniger Threads: THREADS=4)
// Genaue Zahlen zu Stärke, Seiten und Kommandeuren druckt tests/balance.mjs; hier reichen kleine Stichproben.
import test from "node:test";
import assert from "node:assert/strict";
import { core } from "./lib/core.mjs";
import { COS, SCRIPTS, board as chart, game, maps, span, tally } from "./lib/league.mjs";
import { pool } from "./lib/pool.mjs";

const C = core(),
  { AI, Hex, Maps, Rules, Sim, UN } = C,
  THREADS = +process.env.THREADS || 6,
  LEAGUE = new URL("./lib/league.mjs", import.meta.url).href,
  OFFICERS = [2, 3, 4]; // Stufe 1 übersieht absichtlich manches

/** Kleines Brett ohne Gebäude außer denen im Text, ruhiges Wetter, stehendes Wasser. */
function board(rows, o = {}) {
  const M = Maps.parse({ n: "Test", rows, flats: false, ...o });
  return Sim.create(M, { wx: 0, drops: 0, tide: 0, fund: [0, 0], ...o });
}
const add = (S, k, p, c, r, more = {}) => {
  const u = { id: S.nid++, k, p, c, r, hp: UN[k].hp, x: 0, dig: 0, f: 0, ...more };
  S.U.push(u);
  Rules.touch(S);
  return u;
};
const get = (S, u) => S.U.find((x) => x.id === u.id);
const at = (S, c, r) => S.G[r * S.W + c];
const pair = (i) => [COS[i % 6], COS[(i * 5 + 1 + ((i / 6) | 0)) % 6]];

// Partien unter Aufsicht: kurze mit allen Stufen, mit und ohne Nebel, und lange, in denen es eng wird
const BOARDS = [...maps().map((m) => m.id), ...["temperate", "arctic", "desert", "tropic"].map((biome, i) => ({ seed: 40 + i, size: "small", biome }))];
let short, long;
const shorts = () =>
    (short ??= pool(
      LEAGUE,
      "audit",
      BOARDS.flatMap((map, i) =>
        [0, 1].map((fog) => ({
          map,
          fog,
          seed: 60 + i * 2 + fog,
          co: pair(i * 2 + fog),
          who: [[1, 3], [2, 4], [3, 2], [4, 1]][(i + 2 * fog) % 4],
          wild: i % 3 == 0,
          max: 18,
          every: 5,
        })),
      ),
      THREADS,
    )),
  longs = () =>
    (long ??= pool(
      LEAGUE,
      "audit",
      BOARDS.map((map, i) => ({ map, fog: i % 2, seed: 900 + i, co: pair(i + 3), who: [[3, 2], [2, 3], [3, 3]][i % 3], max: 40, every: 1e9 })),
      THREADS,
    ));

// ---------- Grundregeln ----------
test("Alle Karten, alle Stufen: gültige, wiederholbare Befehle ohne Blick hinter den Nebel", async (t) => {
  const R = await shorts();
  assert.deepEqual(R.flatMap((r) => r.bad).slice(0, 5), []);
  const sum = (k) => R.reduce((s, r) => s + r[k], 0);
  t.diagnostic(`${R.length} Partien, ${sum("plans")} Pläne; Flut kostete ${sum("drown")} von ${sum("fleet")} Lebenspunkten`);
  // Waten kommt vor (Tide Ranger schwimmen, andere müssen hindurch), Ertrinken aus Versehen nicht
  assert.ok(sum("drown") < 0.004 * sum("fleet"), "zu viele Einheiten im Wasser");
});
test("Wasser: Niemand endet, wo es ihn vor dem nächsten Zug erwischt, solange ein Ausweg frei ist", async (t) => {
  // Schiffe laufen bei Ebbe auf Grund, Landeinheiten stehen bei Flut im Wasser. Das gilt für jede Einheit, die zieht,
  // stehen bleibt oder aussteigt, auf allen Stufen, und kein eigener Gezeitenbefehl darf es auslösen
  const R = [...(await shorts()), ...(await longs())],
    sum = (k) => R.reduce((s, r) => s + r[k], 0);
  t.diagnostic(`${R.length} Partien, ${sum("rd")} Runden: ${sum("saved")}-mal rechtzeitig weg, ${sum("stuck")}-mal kein Ausweg`);
  assert.deepEqual(R.flatMap((r) => r.wet).slice(0, 5), []);
  assert.ok(sum("saved") > 500, "Es war kaum jemand in Gefahr");
});
test("Opfergänge: Ab Stufe 2 fällt kein Angreifer, ohne dass sein Ziel dadurch fällt", async (t) => {
  const R = [...(await shorts()), ...(await longs())],
    shots = R.reduce((s, r) => s + r.shots, 0);
  t.diagnostic(`${shots} Angriffe`);
  assert.deepEqual(R.flatMap((r) => r.vain).slice(0, 5), []);
  assert.ok(shots > 3000, "Es wurde kaum gekämpft");
});
test("Überläufer: Was erst er sehen wird, kennt der Plan noch nicht", () => {
  // Der angeschlagene Panzer steht neben Infanterie im Wald, die Seite 2 von ihren Feldern aus nicht bemerkt
  const scene = (own, rd, more) => {
    const S = board(["..............", ".....fff......", ".....fff......", ".....fff......", ".............."], {
      fog: 1,
      co: ["okoro", "nyx"],
      cp: [0, 12],
    });
    for (const [k, c, r] of own) add(S, k, 2, c, r);
    const m = add(S, "M", 1, 8, 2, { hp: 5 });
    if (more) for (const r of [1, 2, 3]) add(S, "Z", 1, 7, r);
    S.rd = rd;
    S.mp = 2 - (rd & 1);
    Rules.touch(S);
    assert.deepEqual(Rules.foes(S, 2).map((u) => u.id), [m.id]);
    return S;
  };
  let used = 0;
  for (const own of [
    [["K", 10, 1], ["L", 10, 3], ["A", 12, 2]],
    [["R", 12, 2], ["K", 11, 1], ["L", 11, 3]],
  ])
    for (const lvl of [1, 2, 3, 4])
      for (const rd of [2, 3]) {
        const S = scene(own, rd, 1),
          O = AI.plan(S, 2, lvl),
          text = `Stufe ${lvl}, Runde ${rd}`;
        assert.deepEqual(O, AI.plan(scene(own, rd, 0), 2, lvl), text);
        // Und der Kern nimmt den Plan an, obwohl seine Vorschau mehr sieht
        assert.deepEqual(Sim.check(S, 2, O), O, text);
        used += O.some((q) => q.t == "p" && q.i == 2);
      }
  assert.ok(used > 4, "Der Befehl kam kaum vor");
});
test("Überläufer: Was in einem gegnerischen Transporter sitzt, erfährt man erst, wenn er da ist", async (t) => {
  // Zwei Lagen, die sich nur in der Ladung eines angeschlagenen Transporters unterscheiden: leer oder zwei Einheiten an Bord.
  // Weder die KI noch der Stab, dem der Überläufer schon befohlen ist, darf anders planen
  const { Plan } = C;
  let pairs = 0,
    asked = 0;
  for (let n = 0; n < 160; n++) {
    const o = { rng: n + 7 },
      z = (k) => Math.floor(Hex.rnd(o) * k),
      S = board(
        Array.from({ length: 8 }, (_, r) => Array.from({ length: 12 }, (_, c) => ({ "0,3": "H", "11,4": "H", "1,5": "F", "10,2": "F" })[c + "," + r] || "......ffbm"[z(10)]).join("")),
        { co: ["nyx", null], cp: [12, 0], fund: [600, 600], fog: 0 },
      );
    for (const [c, r, p] of [[0, 3, 1], [1, 5, 1], [11, 4, 2], [10, 2, 2]]) at(S, c, r).o = p;
    S.rd = 1 + (n % 2);
    S.mp = 2 - (S.rd & 1);
    const put = (k, p, more) => {
      for (;;) {
        const c = z(12),
          r = z(8);
        if (!Rules.at(S, c, r) && !"mHF".includes(at(S, c, r).t)) return add(S, k, p, c, r, more);
      }
    };
    for (let i = 0; i < 11; i++) put("TKLRAJ"[z(6)], i < 6 ? 1 : 2);
    const g = put(n % 3 ? "G" : "U", 2, { hp: 2 + z(4) }),
      V = Sim.clone(S);
    for (const k of ["Z", "r"]) add(V, k, 2, -1, -1, { in: g.id });
    for (const lvl of [2, 3]) {
      pairs++;
      assert.deepEqual(AI.plan(V, 1, lvl), AI.plan(S, 1, lvl), `Lage ${n}, Stufe ${lvl}`);
    }
    if (!Sim.defectable(S, 1, get(S, g))) continue;
    asked++;
    const staff = (S) => {
      const { S: T, by, hurt } = Plan.after(S, 1, [{ t: "p", i: 2, c: g.c, r: g.r }]);
      return AI.plan(T, 1, 3, { w: { pow: 0 }, by, hurt });
    };
    assert.deepEqual(staff(V), staff(S), `Lage ${n}, Stab`);
  }
  t.diagnostic(`${pairs} Paare, ${asked} davon auch mit dem Stab`);
  assert.ok(asked > 60);
});

test("Leviathan: Wann er kommt, weiß auch der Admiral erst, wenn das Spiel es ansagt", async (t) => {
  const R = await pool(LEAGUE, "lurk", ["k2", "k3", "k4", "neigh"].flatMap((map, i) => [0, 1, 2].map((n) => ({ map, seed: 500 + i * 3 + n, co: pair(i + n) }))), THREADS),
    n = R.reduce((a, r) => a + r.n, 0);
  t.diagnostic(n + " Paare");
  assert.ok(n > 20, "zu wenige Paare: " + n);
  assert.deepEqual(R.flatMap((r) => r.bad), []);
});

test("Nach dem Ende und ohne Einheiten gibt es nichts zu befehlen", () => {
  const S = board(["H.......H", "........."], { own: { 1: ["0,0"], 2: ["8,0"] } });
  for (const lvl of [1, 2, 3, 4]) assert.deepEqual(AI.plan(S, 1, lvl), []);
  add(S, "K", 1, 2, 0);
  add(S, "K", 2, 6, 0);
  assert.ok(AI.plan(S, 1, 3).length);
  for (const over of [1, 2, 3]) assert.deepEqual(AI.plan({ ...S, over }, 1, 3), []);
});

// ---------- Verhalten ----------
test("Flut: Wer rechtzeitig aus dem Watt herauskommt, verliert keine Lebenspunkte", () => {
  // Ebbe bis Runde 6; Seite 1 zieht in Runde 5 zum letzten Mal trockenen Fußes, das Wasser kommt in Runde 7
  const row = "...=======...",
    shore = (c) => Math.min(c - 2, 10 - c); // Schritte bis zum Ufer
  let saved = 0;
  for (const lvl of OFFICERS)
    for (const k of ["K", "R", "T", "A"])
      for (let c = 3; c < 10; c++) {
        const S = board([row, row, row, row, row], { tide: 1 });
        S.rd = 5;
        S.mp = 1;
        const x = add(S, k, 1, c, 2);
        add(S, "O", 2, 12, 0);
        assert.deepEqual([Rules.tideAt(S, 5), Rules.tideAt(S, 7)], [-1, 0]);
        const R = Rules.reach(S, x),
          dry = S.G.some((t, i) => !t.fl && R.D[i] <= R.lim),
          text = `Stufe ${lvl}: ${UN[k].n} von Spalte ${c}`,
          ev = Sim.step(S, { 1: AI.plan(S, 1, lvl), 2: [] });
        if (!dry) assert.ok(shore(get(S, x).c) < shore(c), text + " kommt dem Ufer nicht näher");
        for (let i = 0; i < 3; i++) ev.push(...Sim.step(S, { 1: AI.plan(S, 1, lvl), 2: [] }));
        if (dry) assert.ok(!ev.some((e) => e.e == "hit" && e.why == "flood"), text + " steht im Wasser");
        saved += dry;
      }
  assert.ok(saved > 40, "zu wenige Fälle, in denen das Ufer erreichbar war");
});
test("Hauptquartier: Ein Belagerer wird rechtzeitig beseitigt", () => {
  for (const lvl of OFFICERS) {
    const S = board(["H.........", "..........", "..........", "........f.", ".........H"], { own: { 1: ["0,0"], 2: ["9,4"] } });
    const t = add(S, "T", 1, 8, 4);
    // Lohnendere Ziele als der Infanterist, aber sie entscheiden nichts
    add(S, "A", 1, 3, 1);
    add(S, "K", 1, 4, 3);
    add(S, "K", 2, 5, 1);
    add(S, "R", 2, 4, 0);
    add(S, "L", 2, 6, 4);
    Sim.step(S, { 1: [{ t: "m", u: t.id, path: [[9, 4]] }], 2: [] });
    assert.ok(S.siege[2], "Belagerung hat begonnen");
    for (let i = 0; i < 2 && S.siege[2]; i++) Sim.step(S, { 1: [], 2: AI.plan(S, 2, lvl) });
    assert.equal(S.over, 0, `Stufe ${lvl} verliert das Hauptquartier`);
    assert.equal(S.siege[2], 0, `Stufe ${lvl} vertreibt den Belagerer nicht`);
  }
});
test("Hauptquartier: Eine offene Tür wird genutzt, auf jeder Stufe", () => {
  for (const lvl of [1, 2, 3, 4]) {
    const S = board(["H...........", "............", "...........H"], { own: { 1: ["0,0"], 2: ["11,2"] } });
    add(S, "T", 1, 3, 1);
    add(S, "T", 1, 4, 0);
    add(S, "K", 1, 4, 2);
    add(S, "O", 2, 2, 2);
    while (!S.over && S.rd < 24) Sim.step(S, { 1: AI.plan(S, 1, lvl), 2: [] });
    assert.equal(S.over, 1, `Stufe ${lvl} nimmt das leere Hauptquartier nicht`);
  }
});
test("Hauptquartier: Wer im Transporter hinter die Front will, wird unterwegs abgefangen", () => {
  // Weites Feld, vorn wird gekämpft, hinten steht niemand: Ein Transporter mit zwei Trupps rollt auf das eigene HQ zu.
  // Bauen kann hier keiner; wer weiterstürmt, hat verloren.
  const W = 20,
    CASES = [
      { own: ["K5,2", "L6,3", "K6,1"], g: 14, foe: [] },
      { own: ["K5,2", "L6,3", "K6,1", "T5,3"], g: 13, foe: ["L12,4"] },
      { own: ["K8,1", "L8,0", "K7,1", "T7,0"], g: 13, foe: ["L13,4", "T18,2"] },
      { own: ["K4,1", "L4,2", "T3,2", "A3,1"], g: 11, foe: ["K11,4", "K12,4"] },
    ];
  for (const lvl of OFFICERS) {
    const lost = CASES.filter(({ own, g, foe }) => {
      const S = board(Array.from({ length: 6 }, (_, r) => (r == 2 ? "H" + ".".repeat(W - 2) + "H" : ".".repeat(W))), { own: { 1: ["0,2"], 2: [W - 1 + ",2"] } }),
        put = (s, p) => add(S, s[0], p, ...s.slice(1).split(",").map(Number));
      for (const s of own) put(s, 1);
      const v = add(S, "G", 2, g, 5);
      for (const c of [1, 2]) add(S, "T", 2, 0, 0, { in: v.id });
      for (const s of foe) put(s, 2);
      while (!S.over && S.rd < 16) Sim.step(S, { 1: AI.plan(S, 1, lvl), 2: AI.plan(S, 2, 2, { w: { watch: 0 } }) });
      return S.over == 2;
    });
    assert.ok(lost.length <= (lvl == 4 ? 1 : 0), `Stufe ${lvl} verliert das Hauptquartier in ${lost.length} von ${CASES.length} Lagen`);
  }
});
test("Landung: Führt kein Weg übers Land, holt ein Transporter die Leute ab und bringt sie hinüber", () => {
  const sea = "~" + "d".repeat(10) + "~",
    rows = Array.from({ length: 6 }, (_, r) => (r == 2 ? "H..." : "....") + "b" + sea + "b" + (r == 3 ? "...H" : "....")),
    W = rows[0].length;
  for (const lvl of [1, 2, 3, 4])
    for (const [k, c, r] of [["C", 5, 2], ["U", 2, 4]]) {
      const S = board(rows, { own: { 1: ["0,2"], 2: [W - 1 + ",3"] } });
      add(S, k, 1, c, r);
      add(S, "T", 1, 2, 2);
      add(S, "T", 1, 2, 3);
      add(S, "L", 1, 1, 1);
      add(S, "O", 2, W - 2, 0);
      while (!S.over && S.rd < 30) Sim.step(S, { 1: AI.plan(S, 1, lvl), 2: [] });
      assert.deepEqual([S.over, S.why], [1, "hq"], `Stufe ${lvl} landet nicht mit ${UN[k].n}`);
    }
});
test("Bauen auf einer Insel: Schiffe, Flugzeuge und Geschütze statt eines Heers, das nicht hinüberkommt", () => {
  const rows = Array.from({ length: 6 }, (_, r) => (r == 2 ? "HF.." : "....") + (r == 3 ? "P" : "b") + "~" + "d".repeat(10) + "~" + (r == 2 ? "P" : "b") + (r == 3 ? "..FH" : "....")),
    W = rows[0].length;
  for (const lvl of [1, 2, 3]) {
    const S = board(rows, { own: { 1: ["0,2", "1,2", "4,3"], 2: [W - 1 + ",3", W - 2 + ",3", W - 5 + ",2"] }, fund: [600, 600] }),
      got = [];
    while (!S.over && S.rd < 30) {
      const O = { 1: AI.plan(S, 1, lvl), 2: AI.plan(S, 2, lvl) };
      for (const p of [1, 2]) got.push(...O[p].filter((q) => q.t == "b").map((q) => q.k));
      for (const p of [1, 2]) S.fund[p] += 60;
      Sim.step(S, O);
    }
    const good = got.filter((k) => UN[k].sea || UN[k].fly || UN[k].ind).length;
    assert.ok(got.length >= 12 && good >= 0.55 * got.length, `Stufe ${lvl}: nur ${good} von ${got.length} Käufen nützen (${got.join("")})`);
  }
});
test("Bauen am Binnensee: Kein Kriegsschiff, das von seinem Hafen aus niemanden erreicht", () => {
  // Links ein See mit eigenem Hafen, rechts der Gegner. Reicht der See bis hinüber, sind Schiffe eine gute Wahl
  const lake = [
      "................",
      ".~~~~...........",
      ".~dd~...........",
      ".~~P~...........",
      ".F..............",
      "................",
    ],
    strait = lake.map((r, i) => (i == 1 || i == 2 ? "." + "~".repeat(12) + "..." : r));
  for (const lvl of OFFICERS)
    for (const [rows, some] of [[lake, 0], [strait, 1]]) {
      const S = board(rows, { fund: [9000, 0] });
      at(S, 3, 3).o = at(S, 1, 4).o = 1;
      add(S, "K", 1, 5, 4);
      for (const r of [1, 2, 4]) add(S, "K", 2, 13, r, { ai: "hold" });
      let n = 0;
      for (let i = 0; i < 5; i++) {
        S.mp = S.rd = 1;
        S.fund[1] = 1500;
        const l = AI.plan(S, 1, lvl).filter((q) => q.t == "b");
        n += l.filter((q) => UN[q.k].sea && UN[q.k].armed).length;
        for (const q of l) add(S, q.k, 1, ...S.G.map((t) => [t.c, t.r]).find(([c, r]) => !Rules.at(S, c, r) && Rules.step(S, q.k, Rules.ix(S, c, r), Rules.ix(S, c, r), 0) < 90));
      }
      assert.ok(some ? n > 0 : n == 0, `Stufe ${lvl}, ${some ? "Meerenge" : "Binnensee"}: ${n} Kriegsschiffe`);
    }
});

test("Bauen: Die eigenen Leute verstellen selten die einzige Fabrik, solange Geld da ist", async (t) => {
  // Eine Fabrik je Seite und viel Betrieb davor: Früher stand dort in jeder dritten Runde jemand im Weg, oft ein Behemoth mit dem Heck
  const R = await pool(
      LEAGUE,
      "audit",
      OFFICERS.slice(0, 2).flatMap((lvl) => [0, 1, 2, 3, 4, 5].map((i) => ({ map: "door", fog: 0, seed: 900 + i, co: pair(i + 3), who: [lvl, lvl], max: 50, every: 1e9 }))),
      THREADS,
    ),
    rich = R.reduce((a, r) => a + r.rich, 0),
    jam = R.flatMap((r) => r.jam);
  t.diagnostic(`${rich} Zugrunden mit mindestens 400 übrig, ${jam.length} davon verstellt`);
  assert.ok(rich > 150, "zu wenige reiche Runden für ein Urteil: " + rich);
  assert.ok(jam.length < rich * 0.24, `${jam.length} von ${rich}: ${jam.slice(0, 3).join("; ")}`);
});

test("Feuer bündeln: Lieber ein Abschuss als drei Kratzer", () => {
  for (const lvl of OFFICERS) {
    const S = board(["..........", "..........", ".........."]);
    S.mp = 2;
    // Zwei Panzer reichen gerade für einen der beiden Gegner, wenn sie zusammen schießen
    const a = add(S, "K", 1, 4, 0),
      b = add(S, "K", 1, 4, 1),
      e = add(S, "R", 2, 5, 0);
    add(S, "M", 2, 5, 1);
    const n = Rules.fore(S, a, e).n;
    e.hp = Math.min(UN.R.hp, n + 1);
    Rules.touch(S);
    const O = AI.plan(S, 1, lvl).filter((q) => q.t == "a");
    assert.equal(O.filter((q) => q.e == e.id).length, 2, `Stufe ${lvl}`);
    Sim.step(S, { 1: O, 2: [] });
    assert.ok(!get(S, e));
    assert.ok(get(S, b));
  }
});
test("Vorgaben: hold bleibt stehen und schießt, guard wartet, rush stürmt", () => {
  const field = () => board(["H.............H", "...............", "..............."], { own: { 1: ["0,0"], 2: ["14,0"] } });
  for (const lvl of [1, 2, 3, 4]) {
    let S = field();
    const h = add(S, "K", 2, 9, 1, { ai: "hold" }),
      foe = add(S, "T", 1, 8, 1);
    let shot = 0;
    for (let i = 0; i < 6; i++) {
      const O = AI.plan(S, 2, lvl);
      shot += O.some((q) => q.t == "a" && q.u == h.id);
      Sim.step(S, { 1: [], 2: O });
      assert.deepEqual([get(S, h).c, get(S, h).r], [9, 1], `Stufe ${lvl}: hold zieht`);
    }
    assert.ok(shot || lvl == 1, `Stufe ${lvl}: hold schießt nicht`);
    assert.ok(!get(S, foe) || lvl == 1);

    S = field();
    const g = add(S, "K", 2, 9, 1, { ai: "guard" }),
      far = add(S, "T", 1, 3, 1);
    for (let i = 0; i < 4; i++) Sim.step(S, { 1: [], 2: AI.plan(S, 2, lvl) });
    assert.deepEqual([get(S, g).c, get(S, g).r], [9, 1], `Stufe ${lvl}: guard zieht ohne Anlass`);
    Object.assign(get(S, far), { c: 6 });
    Rules.touch(S);
    for (let i = 0; i < 6 && get(S, far); i++) Sim.step(S, { 1: [], 2: AI.plan(S, 2, lvl) });
    assert.ok(get(S, g).c != 9 || !get(S, far), `Stufe ${lvl}: guard rührt sich nicht`);

    // Der Kadett vergisst manchmal eine Einheit; er bekommt doppelt so viele Runden
    S = field();
    const r = add(S, "L", 2, 12, 1, { ai: "rush" });
    add(S, "O", 1, 0, 2);
    for (let i = 0; i < (lvl == 1 ? 12 : 6); i++) Sim.step(S, { 1: [], 2: AI.plan(S, 2, lvl) });
    const e = Hex.dist(get(S, r), { c: 0, r: 0 });
    assert.ok(e <= 5, `Stufe ${lvl}: rush kommt nur auf ${e} Felder heran`);
  }
});
test("Vorgaben: Ein Posten weicht nur dem Wasser aus, auf das nächste trockene Feld", () => {
  // Ab Runde 5 steht der Strand unter Wasser. Der Feind am Ufer soll den Posten nicht weiter fortlocken als nötig.
  for (const lvl of [1, 2, 3, 4]) {
    const S = board(["~~~~~~~~~", "bbbbbbbbb", "bbbbbbbbb", ".........", ".........", "........."], {
        tide: 1,
        tides: { intro: [[0, 4]], loop: [[1, 6], [0, 6]] },
      }),
      h = add(S, "T", 2, 4, 1, { ai: "hold" }),
      d = add(S, "K", 2, 7, 4, { ai: "hold" });
    add(S, "T", 1, 0, 5);
    const spot = [];
    while (S.rd < 14) {
      Sim.step(S, { 1: [], 2: AI.plan(S, 2, lvl) });
      spot.push(get(S, h).c + "," + get(S, h).r);
      assert.equal(get(S, h).hp, UN.T.hp, `Stufe ${lvl}, Runde ${S.rd}: Der Posten steht im Wasser`);
    }
    assert.equal(spot[0], "4,1", `Stufe ${lvl}: Bei Ebbe bleibt er`);
    assert.equal(spot.at(-1).split(",")[1], "3", `Stufe ${lvl}: ${spot.join(" ")}`);
    assert.equal(new Set(spot).size, 2, `Stufe ${lvl}: Er zieht genau einmal, ${spot.join(" ")}`);
    assert.deepEqual([get(S, d).c, get(S, d).r], [7, 4]);
  }
});
test("Missionsziele ziehen die Einheiten an", () => {
  for (const lvl of [1, 2, 3, 4]) {
    const S = board(["...............", "...............", "...............", "..............."]),
      k = add(S, "K", 1, 7, 1),
      to = { c: 1, r: 1 };
    add(S, "O", 2, 14, 3);
    let near = 99;
    for (let i = 0; i < 10; i++) {
      S.mis = { goal: [0, [[to.c, to.r]], []] };
      const O = AI.plan(S, 1, lvl);
      S.mis = null;
      Sim.step(S, { 1: O, 2: [] });
      near = Math.min(near, Hex.dist(get(S, k), to));
    }
    assert.ok(near <= 1, `Stufe ${lvl} kommt nur auf ${near} Felder an das Ziel heran`);
  }
});
test("Bauen: Wer Geld und eine freie Fabrik hat, baut etwas", () => {
  for (const lvl of [1, 2, 3, 4]) {
    const S = board(["HF.........FH", "..c.......c..", "............."], { own: { 1: ["0,0", "1,0"], 2: ["12,0", "11,0"] }, fund: [900, 900] });
    add(S, "K", 2, 9, 1);
    const O = AI.plan(S, 1, lvl).filter((q) => q.t == "b");
    assert.equal(O.length, 1, `Stufe ${lvl}`);
    assert.ok(Rules.price(S, 1, O[0].k) <= 900);
  }
});

// ---------- Spielstärke ----------
const KLASSISCH = ["k1", "k2", "k3", "k4", "k5"];
/** a gegen b auf den klassischen Karten, jede Partie auch mit getauschten Seiten. */
const versus = (a, b, n) =>
  Array.from({ length: n }, (_, i) => {
    const k = i >> 1;
    return { map: KLASSISCH[k % 5], seed: 300 + k, fog: k % 3 == 2 ? 1 : 0, co: pair(k), who: i & 1 ? [b, a] : [a, b] };
  });
test("Vorherrschaft: Ab Stufe 2 geht es von Anfang an um die Radarstationen", (t) => {
  // Gehaltene Stationen beider Seiten nach acht Runden. Mit den Gewichten für Eroberungskarten lief Stufe 2 an ihnen vorbei
  // zum gegnerischen HQ: auf Six Lamps hielt nach acht Runden kaum jemand eine
  for (const lvl of [2, 3]) {
    const held = {};
    for (const m of maps().filter((m) => chart(m.id).opt.mode == "domination")) {
      let n = 0;
      for (let i = 0; i < 4; i++) {
        const { M, opt } = chart(m.id),
          S = Sim.create(M, { ...opt, seed: 900 + i, co: pair(i) });
        while (!S.over && S.rd <= 8) Sim.step(S, { 1: AI.plan(S, 1, lvl), 2: AI.plan(S, 2, lvl) });
        n += S.G.filter((x) => x.t == "L" && x.o).length;
      }
      held[m.id] = n / 4;
    }
    const l = Object.values(held);
    t.diagnostic(`Stufe ${lvl}: nach acht Runden besetzt ${JSON.stringify(held).replace(/"/g, "")}`);
    assert.ok(held.lamp >= 3, `Six Lamps, Stufe ${lvl}: nur ${held.lamp} von 6 Stationen besetzt`);
    assert.ok(l.reduce((a, b) => a + b, 0) / l.length >= 2.4, `Stufe ${lvl}: ${JSON.stringify(held)}`);
  }
});

test("Vorherrschaft: Eine eigene Station bleibt besetzt, solange ein Eroberer danebensteht", () => {
  // Rechts lockt eine freie Stadt, links kommt gegnerische Infanterie auf die Station zu
  for (const lvl of OFFICERS) {
    const S = board(["..........", "...L....c.", "..........", ".........."], { mode: "domination", goal: 60 });
    at(S, 3, 1).o = 1;
    const u = add(S, "T", 1, 3, 1);
    add(S, "T", 2, 0, 1);
    const o = AI.plan(S, 1, lvl).find((q) => q.t == "m" && q.u === u.id);
    assert.ok(!o, `Stufe ${lvl}: Die Besatzung geht nach ${o && o.path.at(-1)}`);
  }
});

test("Stab: Er rettet, wer sonst im Wasser stünde, und räumt keine bedrohte Station", async () => {
  const K = core(["mapgen", "play"], ["Gen", "Game"]),
    G = K.Game,
    /** Fragt den Stab in Lage S für Seite 1 und liefert seine Befehle. */
    ask = async (S) => {
      G.start({ mode: "net", S, me: 1, link: { swap: () => new Promise(() => {}) }, l: [] });
      for (let i = 0; i < 99 && G.phase != "plan"; i++) await new Promise((r) => setTimeout(r));
      G.advise(true);
      const l = JSON.parse(JSON.stringify(G.l));
      G.quit(1);
      return l;
    },
    rising = { tide: 1, tides: { intro: [[0, 1]], loop: [[1, 8]] } };
  // Die Flut kommt, trocken bleibt nur die eigene Fabrik: Dort steht der Trupp besser als im Wasser, auch wenn Geld da ist
  let S = board(["~~~~~~~~", "~bbF~~~~", "~~bb~~~~", "~~~~~~~~"], { ...rising, fund: [2000, 0] });
  at(S, 3, 1).o = 1;
  let u = add(S, "T", 1, 3, 2);
  add(S, "O", 2, 7, 0);
  let o = (await ask(S)).find((q) => q.t == "m" && q.u === u.id);
  assert.deepEqual(o && o.path.at(-1), [3, 1], "Der Trupp geht vor der Flut auf die Fabrik");
  // Kein trockenes Feld weit und breit, aber ein Landungsschiff liegt daneben: einsteigen
  S = board(["~~~~~~~~", "~bbb~~~~", "~~bb~~~~", "~~~~~~~~"], rising);
  u = add(S, "T", 1, 2, 2);
  const v = add(S, "C", 1, 4, 2);
  o = (await ask(S)).find((q) => q.t == "m" && q.u === u.id);
  assert.equal(o && o.on, v.id, "Der Trupp geht an Bord");
  // Die Station bleibt besetzt
  S = board(["..........", "...L....c.", "..........", ".........."], { mode: "domination", goal: 60 });
  at(S, 3, 1).o = 1;
  u = add(S, "T", 1, 3, 1);
  add(S, "T", 2, 0, 1);
  o = (await ask(S)).find((q) => q.t == "m" && q.u === u.id);
  assert.ok(!o, `Die Besatzung geht nach ${o && o.path && o.path.at(-1)}`);
});

test("Stufen: Keine übersieht mehr Bedrohungen als die darunter", () => {
  for (const l of OFFICERS) assert.ok(AI.LV[l].blind <= AI.LV[l - 1].blind, `Stufe ${l}: ${AI.LV[l].blind} nach ${AI.LV[l - 1].blind}`);
});

test("Stufen: Jede schlägt die vorige, und Partien enden", async (t) => {
  const duels = [
      [2, 1, 20, 0.6],
      [3, 2, 20, 0.6],
      [4, 3, 10, 0.6],
      [4, 1, 6, 0.9],
      ...SCRIPTS.map((s) => [2, s, 4, 0.5]),
    ],
    own = Array.from({ length: 20 }, (_, k) => ({ map: KLASSISCH[k % 5], seed: 700 + k, fog: k % 3 == 2 ? 1 : 0, co: pair(k), who: [2, 2] })),
    R = await pool(LEAGUE, "game", [...duels.flatMap(([a, b, n]) => versus(a, b, n)), ...own], THREADS);
  assert.equal(R.reduce((s, r) => s + r.bad, 0), 0, "ungültige Befehle");
  let i = 0,
    easy = 0;
  const weak = [];
  for (const [a, b, n, least] of duels) {
    const x = tally(R.slice(i, (i += n)), (k) => 1 + (k & 1));
    if (SCRIPTS.includes(b)) easy += x.q / SCRIPTS.length;
    t.diagnostic(`Stufe ${a} gegen ${b}: ${x.win}:${x.loss}, offen ${x.open + x.draw}`);
    if (x.q < least) weak.push(`${a} gegen ${b}: ${(100 * x.q).toFixed(0)} %`);
  }
  assert.deepEqual(weak, []);
  assert.ok(easy >= 0.8, `Einfache Strategien schlägt Stufe 2 nur zu ${(100 * easy).toFixed(0)} %`);
  const l = R.slice(i),
    [mid, late] = span(l, [0.5, 0.9]);
  t.diagnostic(`Stufe 2 unter sich: Hälfte der Partien nach Runde ${mid}, 90 % nach Runde ${late}`);
  // Über viele Partien gemittelt sind es gut 30 Runden; bei zwanzig schwankt die Mitte um etwa sechs
  assert.ok(l.filter((r) => !r.over).length <= 2, "Partien ohne Ende");
  assert.ok(mid <= 45, "Partien dauern zu lange");
});

// ---------- Rechenzeit ----------
test("Rechenzeit: schnell genug und in kleinen Stücken", (t) => {
  const S = Sim.create(Maps.classic(4), { seed: 5, co: ["holt", "brandt"] }),
    cut = []; // Dauer jedes Stücks zwischen zwei yields
  let ms;
  while (!S.over && S.rd <= 16) Sim.step(S, { 1: AI.plan(S, 1, 3), 2: AI.plan(S, 2, 3) });
  // Grenzen mit viel Luft, etwa das Zehnfache eines schnellen freien Rechners: Nebenher laufen andere Tests
  for (const [lvl, most] of [
    [1, 200],
    [2, 200],
    [3, 200],
    [4, 1800],
  ]) {
    let sum = 0,
      n = 0;
    const V = Sim.clone(S);
    for (; n < 8 && !V.over; n++) {
      const o = {};
      for (const p of [1, 2]) {
        const G = AI.think(V, p, lvl);
        for (;;) {
          const a = performance.now(),
            r = G.next(),
            d = performance.now() - a;
          cut.push(d);
          sum += d;
          if (!r.done) continue;
          o[p] = r.value;
          break;
        }
      }
      Sim.step(V, o);
    }
    ms = sum / n / 2;
    t.diagnostic(`Stufe ${lvl}: ${ms.toFixed(0)} ms je Zug bei ${V.U.length} Einheiten`);
    assert.ok(ms < most, `Stufe ${lvl}: ${ms.toFixed(0)} ms je Zug`);
  }
  cut.sort((a, b) => a - b);
  const q = (x) => cut[Math.floor(cut.length * x)];
  t.diagnostic(`Stücke: 99 % unter ${q(0.99).toFixed(1)} ms, längstes ${cut[cut.length - 1].toFixed(1)} ms`);
  // Auf einem vollen oder langsamen Rechner dauert auch gut Geteiltes länger. Dort zählt das Verhältnis zum ganzen Zug der höchsten
  // Stufe, üblich ist ein Dreißigstel
  assert.ok(q(0.99) < Math.max(16, ms / 15), "Stücke zu lang für ein flüssiges Bild");
});
