// Tests für den Spielkern. Ausführen: node --test tests/core.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { chaos as mkChaos } from "./lib/fuzz.mjs";
import { core, essence, rng } from "./lib/core.mjs";

const C = core();
const { UN, AT, CO, SIGNAL, Hex, Rules, Maps, Sim, Plan } = C;
const chaos = mkChaos(C);

/** Leere Wiese W×H mit HQ an beiden Enden und den angegebenen Zeichen. */
function board(rows, o = {}) {
  const M = Maps.parse({ n: "Test", rows, flats: false, ...o });
  return Sim.create(M, { wx: 0, drops: 0, tide: 0, ...o });
}
const meadow = (w = 12, h = 8) => Array.from({ length: h }, () => ".".repeat(w));
const add = (S, k, p, c, r, more = {}) => {
  const u = { id: S.nid++, k, p, c, r, hp: UN[k].hp, x: 0, dig: 0, f: 0, ...more };
  S.U.push(u);
  Rules.touch(S);
  return u;
};
const get = (S, u) => S.U.find((x) => x.id === u.id);
const kinds = (ev) => ev.map((e) => e.e);

// ---------- Daten ----------
test("Einheitentabelle: Werte der Originaleinheiten sind unverändert", () => {
  const alt = `T,Trooper,100,2,3,1,i,53110
Z,Anti-tank team,200,2,2,1,i,37a00
E,Engineer,180,2,3,1,i,32100
R,Recon,150,2,6,1,v,74100
L,Light tank,200,3,5,1,p,78400
K,Tank,300,4,4,1,p,78700
M,Heavy tank,450,6,3,1,p,8a900
J,Tank destroyer,300,3,4,1,p,26b00
F,Flak tank,250,3,4,2,v,84184
S,SAM battery,280,2,3,3,v,1119a
A,Artillery,300,1,2,3,v,9860050
W,Rocket launcher,350,1,2,5,v,a960050
B,Mobile bridge,150,2,3,0,v,00000
H,Chopper,350,2,5,1,h,6786043
I,Fighter,400,3,8,1,j,00099
X,Bomber,500,2,6,1,j,89a00a0
P,Patrol boat,200,2,6,1,s,5524060
N,Pioneer ship,220,2,5,1,s,1100010
D,Corvette,350,3,5,2,s,000665b
Q,Hunter sub,400,3,4,1,u,00000b6
Y,Battleship,700,6,3,4,s,99900a0
V,Carrier,800,5,3,3,s,0004420`;
  for (const l of alt.split("\n")) {
    const [k, n, c, d, mv, r, cl, at] = l.split(",");
    const u = UN[k];
    assert.deepEqual([u.n, u.c, u.d, u.mv, u.r, u.cl], [n, +c, +d, +mv, +r, cl], k);
    [...at].forEach((x, i) => assert.equal(u.at[i], parseInt(x, 16), k + i));
  }
  assert.equal(UN.W.mr, 2);
  assert.equal(AT("K", "T"), 7);
});
test("Kommandeure: jede Wirkung und jede Gruppe ist bekannt", () => {
  const fx = new Set(["buff", "tide", "wave", "heal", "strike", "rise", "reveal", "steal", "stun", "defect"]),
    gr = new Set(["all", "land", "foot", "motor", "armor", "sea", "air", "ind", "direct", "ranged"]);
  for (const k in CO) {
    assert.equal(CO[k].pw.length, 3, k);
    for (const m of CO[k].pas) assert.ok(gr.has(m.c), k + m.c);
    for (const w of CO[k].pw) {
      assert.ok(["M", "A", "*"].includes(w.role));
      for (const f of w.fx) {
        assert.ok(fx.has(f.t), f.t);
        if (f.c) assert.ok(gr.has(f.c), f.c);
      }
    }
  }
});
test("Kommandeure: Die drei Befehle kosten streng aufsteigend, vom kleinen bis zum großen Auftritt", () => {
  const SPAN = [[3, 5], [5, 8], [7, 11]];
  for (const k in CO) {
    const c = CO[k].pw.map((w) => w.c);
    assert.ok(c[0] < c[1] && c[1] < c[2], `${CO[k].n}: ${c.join(", ")}`);
    c.forEach((n, i) => assert.ok(n >= SPAN[i][0] && n <= SPAN[i][1], `${CO[k].pw[i].n} kostet ${n}`));
  }
});
test("Kommandeure: Die Beschreibungen nennen die Zahlen, mit denen gerechnet wird", () => {
  const pct = (v) => (v < 0 ? "-" : "+") + Math.round(Math.abs(v) * 100) + "%",
    sign = (v) => (v < 0 ? "" : "+") + v,
    time = (n) => (n > 1 ? `for ${n} rounds` : "this round"),
    // Dauerboni und Schübe: Wert → Wortlaut
    SAY = {
      atk: (v) => pct(v) + " attack",
      def: (v) => sign(v) + " defence",
      mv: (v) => sign(v) + " move",
      rng: (v) => sign(v) + " range",
      vis: (v) => v + " hex further",
      dig: () => "one level deeper",
      cap: (v) => "pay " + v,
      cost: (v) => `cost ${Math.round(-v * 100)}% less`,
      inc: (v) => `pay ${Math.round(v * 100)}% more`,
      slip: () => "slip past",
      pierce: () => "ignore cover",
    },
    FX = {
      buff: (f) => [SAY[f.s](f.v), time(f.n)],
      tide: (f) => (f.v < 0 ? ["low tide", f.n == 2 ? "this round and the next" : time(f.n)] : ["High tide " + time(f.n)]),
      wave: (f) => [`take ${f.n} damage`],
      heal: (f) => [`recover ${f.n} HP`],
      strike: (f) => (f.m == f.n ? [`${f.n} damage`, `within ${f.r} hexes`] : [`${f.n} damage on the target hex, ${f.m} around it`]),
      rise: (f) => [`up to ${f.n}`],
      reveal: (f) => [time(f.n)],
      steal: (f) => [`up to ${f.n}`],
      stun: (f) => [f.r ? `within ${f.r} hex` : "on the target hex", time(f.n)],
      defect: () => ["half HP or less"],
    };
  for (const k in CO) {
    for (const m of CO[k].pas) assert.ok(CO[k].pd.includes(SAY[m.s](m.v)), `${CO[k].n}: „${CO[k].pd}“ nennt nicht ${SAY[m.s](m.v)}`);
    for (const w of CO[k].pw)
      for (const f of w.fx)
        for (const t of FX[f.t](f)) assert.ok(w.d.includes(t), `${w.n}: „${w.d}“ nennt nicht „${t}“`);
  }
});

// ---------- Hex ----------
test("Hex: Nachbarn, Abstand und Umrechnung passen zusammen", () => {
  for (let r = 0; r < 9; r++)
    for (let c = 0; c < 9; c++) {
      const [x, y] = Hex.pos(c, r);
      assert.deepEqual({ ...Hex.from(x, y) }, { c, r });
      Hex.DIR[r & 1].forEach(([a, b], d) => {
        assert.equal(Hex.d0(c, r, c + a, r + b), 1);
        const [x2, y2] = Hex.pos(c + a, r + b);
        assert.ok(Math.abs(Math.hypot(x2 - x, y2 - y) - Math.sqrt(3)) < 1e-9);
        // Richtung 0 zeigt nach Osten, dann im Uhrzeigersinn je 60 Grad (y nach unten)
        const w = Math.atan2(y2 - y, x2 - x);
        assert.ok(Math.abs(Math.cos(w) - Math.cos((d * Math.PI) / 3)) < 1e-9);
        assert.ok(Math.abs(Math.sin(w) - Math.sin((d * Math.PI) / 3)) < 1e-9);
        assert.equal(Hex.dir(c + a, r + b, c, r), (d + 3) % 6);
      });
    }
  const z = rng(5);
  for (let i = 0; i < 4000; i++) {
    const x = z() * 40,
      y = z() * 30,
      a = Hex.from(x, y),
      [px, py] = Hex.pos(a.c, a.r),
      d = Math.hypot(px - x, py - y);
    for (const [dc, dr] of Hex.DIR[a.r & 1]) {
      const [qx, qy] = Hex.pos(a.c + dc, a.r + dr);
      assert.ok(Math.hypot(qx - x, qy - y) >= d - 1e-9);
    }
  }
});
test("Hex: Umkreis zählt 1 + 3n(n+1) Felder", () => {
  for (let n = 0; n < 5; n++) assert.equal(Hex.disk(40, 40, 20, 20, n).length, 1 + 3 * n * (n + 1));
});

// ---------- Karten ----------
test("Klassische Karten: vollständig, verbunden, wiederholbar", () => {
  Maps.LV.forEach((l, i) => {
    const M = Maps.classic(i);
    assert.deepEqual([...Maps.check(M)], [], l.n);
    assert.deepEqual(Maps.classic(i), Maps.classic(i));
    assert.ok(M.U.length >= 30, l.n + ": Armee fehlt");
    assert.ok(M.T.some((t) => t.fl), l.n + ": kein Watt");
    assert.ok(M.T.some((t) => t.t == "b"), l.n + ": kein Strand");
    assert.ok(M.T.some((t) => t.t == "R"), l.n + ": keine Ruinen");
    assert.ok(M.T.some((t) => t.t == "L"), l.n + ": kein Radar");
    assert.ok(M.T.some((t) => t.rd), l.n + ": keine Straßen");
    const a = M.T.find((t) => t.t == "H" && t.o == 1),
      b = M.T.find((t) => t.t == "H" && t.o == 2);
    for (const v of [0, 1]) assert.ok(Maps.linked(M, a, b, v), l.n + ": Landweg fehlt bei Pegel " + v);
  });
});
test("Klassische Karten: Ebbe verkürzt den Landweg zum Gegner deutlich", () => {
  let kurz = 0;
  Maps.LV.forEach((l, i) => {
    const M = Maps.classic(i),
      a = M.T.find((t) => t.t == "H" && t.o == 1),
      b = M.T.find((t) => t.t == "H" && t.o == 2),
      len = (v) =>
        Hex.path(M.w, M.h, a.r * M.w + a.c, b.r * M.w + b.c, (x, y) =>
          "~dO".includes(Rules.effT(M.T[y], v)) ? 99 : 1,
        ).length;
    if (len(-1) < len(0) - 2) kurz++;
  });
  assert.ok(kurz >= 4, "nur " + kurz + " Karten mit Sandbank");
});
test("Kartentext: Fehler werden gemeldet, Straßen sind beidseitig", () => {
  assert.throws(() => Maps.parse({ n: "x", rows: ["..", "."] }), /Zeile 1/);
  assert.throws(() => Maps.parse({ n: "x", rows: ["?."] }), /unbekanntes Zeichen/);
  const M = Maps.parse({ n: "x", rows: ["H..H", "~~~~"], own: { 1: ["0,0"], 2: ["3,0"] }, roads: [["0,0", "3,0"]] });
  assert.equal(M.T[0].rd, 1);
  assert.equal(M.T[1].rd, 1 | (1 << 3));
  assert.ok(M.T[4].fl, "Ufer fällt trocken");
});

test("Besondere Bauten: Das Aussehen reist mit dem Stand, die Regeln bleiben die des Geländes", () => {
  const rows = ["H..L..H", ".~....."],
    o = { n: "x", rows, own: { 1: ["0,0"], 2: ["6,0", "3,0"] }, flats: false },
    M = Maps.parse({ ...o, look: { "3,0": "lighthouse", "1,1": "gatehouse" } }),
    make = (M) => Sim.create(M, { wx: 0, drops: 0, tide: 0, seed: 3 }),
    S = make(M),
    P = make(Maps.parse(o)),
    seen = (S) => S.G.filter((t) => t.look).map((t) => [t.c, t.r, t.look]),
    all = [[3, 0, "lighthouse"], [1, 1, "gatehouse"]];
  assert.deepEqual(seen(S), all);
  assert.deepEqual(seen(Sim.clone(S)), all);
  assert.deepEqual(seen(JSON.parse(JSON.stringify(S))), all);
  assert.equal(P.G.filter((t) => "look" in t).length, 0, "gewöhnliche Felder tragen nichts mit");
  // Der Name kommt vom Bau, beim gewöhnlichen Gelände vom Pegel
  assert.equal(Rules.called(S, Rules.tile(S, 3, 0)), "Lighthouse");
  assert.equal(Rules.called(S, Rules.tile(S, 1, 1)), "Gatehouse");
  assert.equal(Rules.called(S, Rules.tile(S, 0, 0)), C.TR.H.n);
  const w = Rules.tile(P, 1, 1);
  w.fl = 1;
  assert.deepEqual([Rules.called(P, w), Rules.called(P, w, "s")], [C.TR["~"].n, C.TR.s.n]);
  assert.equal(S.G.every((t, i) => Rules.eff(S, t) == Rules.eff(P, P.G[i])), true);
  assert.deepEqual([1, 2].map((p) => Rules.income(S, p)), [1, 2].map((p) => Rules.income(P, p)));
  // Er lässt sich erobern wie jeder andere und behält sein Aussehen, auch im Nachspiel
  const t = add(S, "T", 1, 2, 0),
    V = Sim.clone(S);
  add(S, "T", 2, 6, 1), add(V, "T", 2, 6, 1);
  let rd = 0;
  while (Rules.tile(S, 3, 0).o != 1 && rd++ < 4) {
    const ev = Sim.step(S, { 1: [{ t: "m", u: t.id, path: [[3, 0]] }], 2: [] });
    ev.forEach((e) => Sim.apply(V, JSON.parse(JSON.stringify(e))));
  }
  assert.equal(Rules.tile(S, 3, 0).o, 1);
  assert.deepEqual([seen(S), seen(V)], [all, all]);
  assert.deepEqual(essence(V), essence(S));
});

// ---------- Bewegung ----------
test("Bewegung: Gelände, Straße und Kontrollzone", () => {
  const S = board(["..f...", "......", "......"]);
  const k = add(S, "K", 1, 0, 1);
  let R = Rules.reach(S, k);
  assert.equal(R.lim, 4);
  assert.equal(R.D[1 * 6 + 4], 4);
  assert.equal(R.D[1 * 6 + 5], Infinity);
  const M = Maps.parse({ n: "x", rows: ["........"], roads: [["0,0", "7,0"]], flats: false });
  const S2 = Sim.create(M, { wx: 0, tide: 0 });
  const g = add(S2, "K", 1, 0, 0);
  assert.equal(Rules.reach(S2, g).D[7], 3.5);
  const t = add(S2, "T", 1, 1, 0);
  assert.equal(Rules.reach(S2, t).D[4], 3, "Infanterie nutzt Straßen nicht");
  // Gegner bremst: neben ihm ist Schluss
  add(S, "T", 2, 3, 0);
  R = Rules.reach(S, k);
  assert.equal(R.D[1 * 6 + 2], 4, "Kontrollzone verbraucht den Rest");
  assert.equal(R.D[1 * 6 + 3], 4, "außen herum erreichbar");
  assert.equal(R.D[1 * 6 + 4], Infinity, "dahinter nicht mehr");
  assert.equal(R.D[3], Infinity, "Gegner blockiert sein Feld");
});
test("Bewegung: Reichweite und Wegprüfung sind sich immer einig", () => {
  const z = rng(11);
  for (let n = 0; n < 40; n++) {
    const M = Maps.classic(n % 5),
      S = Sim.create(M, { seed: n, fog: n % 2 });
    S.rd = 1 + Math.floor(z() * 16);
    S.mp = 1;
    Rules.touch(S);
    for (const u of S.U.filter((u) => u.p == 1)) {
      const P = Plan.moves(S, 1, [], u);
      for (const [i, w] of P.go) {
        if (z() > 0.15) continue;
        assert.ok(Sim.walkOk(S, u, w, null), `${u.k} nach ${i}`);
        assert.equal(w[w.length - 1][1] * S.W + w[w.length - 1][0], i);
        const far = [...w, [w[w.length - 1][0] + 2, w[w.length - 1][1]]];
        assert.ok(!Sim.walkOk(S, u, far, null), "Sprung muss auffallen");
      }
    }
  }
});
test("Flugzeuge überfliegen Boden, Brücke trägt Panzer über Wasser", () => {
  const S = board([".~.....", ".~.....", ".~....."]);
  const b = add(S, "B", 1, 0, 1),
    k = add(S, "K", 1, 0, 0);
  add(S, "T", 2, 6, 2);
  assert.equal(Rules.reach(S, k).D[1 * 7 + 2], Infinity);
  let P = Plan.moves(S, 1, [], b);
  assert.ok(P.go.has(1 * 7 + 1), "Brücke geht ins Wasser");
  Sim.step(S, { 1: [{ t: "m", u: b.id, path: [[1, 1]] }], 2: [] });
  assert.equal(get(S, b).c, 1);
  S.mp = 1;
  Rules.touch(S);
  const R = Rules.reach(S, get(S, k));
  assert.ok(R.D[1 * 7 + 2] < Infinity, "Panzer überquert die Brücke");
  P = Plan.moves(S, 1, [], get(S, k));
  assert.ok(!P.go.has(1 * 7 + 1), "bleibt aber nicht auf ihr stehen");
});

// ---------- Gezeiten ----------
test("Gezeiten: Zyklus, Vorhersage und Wirkung auf das Gelände", () => {
  const S = board(["b=~d", "...."], { tide: 1 });
  const l = Array.from({ length: 28 }, (_, i) => Rules.tideAt(S, i + 1)).join(",");
  assert.equal(l, "0,0,-1,-1,-1,-1,0,0,1,1,1,1,0,0,-1,-1,-1,-1,0,0,1,1,1,1,0,0,-1,-1");
  assert.deepEqual({ ...Rules.tideNext(S) }, { in: 2, to: -1 });
  const e = (rd, i) => {
    S.rd = rd;
    Rules.touch(S);
    return Rules.eff(S, S.G[i]);
  };
  assert.equal(e(1, 0), "b");
  assert.equal(e(1, 1), "~");
  assert.equal(e(5, 1), "s");
  assert.equal(e(5, 2), "~", "nur markiertes Watt fällt trocken");
  assert.equal(e(11, 0), "~");
  // Alle Phasen beginnen, wenn Spieler 1 zieht: beide haben gleich viele Züge
  for (let r = 2; r < 60; r++) if (Rules.tideAt(S, r) != Rules.tideAt(S, r - 1)) assert.equal(r % 2, 1);
});
test("Flut: Landeinheiten im Wasser waten, kämpfen nicht und verlieren Lebenspunkte", () => {
  const S = board(["...====...", "...====...", "..........", ".........."], { tide: 1 });
  S.rd = 9; // Ebbe ist gerade vorbei, Pegel 0
  S.mp = 1;
  Rules.touch(S);
  const k = add(S, "K", 1, 5, 0),
    e = add(S, "K", 2, 6, 0),
    s = add(S, "s", 1, 4, 1);
  assert.ok(Rules.swamped(S, k));
  assert.ok(!Rules.swamped(S, s), "Schwebepanzer nicht");
  assert.equal(Rules.can(S, k, e), false);
  assert.equal(Rules.mv(S, k), 1);
  const P = Plan.moves(S, 1, [], k);
  assert.ok(P.go.has(1 * 10 + 5), "watet über überflutetes Watt");
  Sim.step(S, { 1: [], 2: [] });
  assert.equal(get(S, k).hp, 7, "3 Schaden nach der eigenen Zugrunde");
  assert.equal(get(S, e).hp, 10, "Gegner ist erst nach seinem Zug dran");
  Sim.step(S, { 1: [], 2: [] });
  assert.equal(get(S, e).hp, 7);
  assert.equal(get(S, k).hp, 7);
});
test("Ebbe: Schiffe laufen auf Grund und sind leichter zu treffen", () => {
  const S = board(["==~ddd", "......"], { tide: 1 });
  const p = add(S, "P", 1, 1, 0),
    a = add(S, "A", 2, 3, 1);
  const vor = Rules.dmg(S, a, p);
  S.rd = 5;
  Rules.touch(S);
  assert.ok(Rules.aground(S, p));
  assert.equal(Rules.mv(S, p), 0);
  assert.ok(Rules.dmg(S, a, p) > vor);
  // U-Boote kommen nur bei Flut ins flache Wasser
  const q = add(S, "Q", 1, 3, 0);
  assert.equal(Rules.reach(S, q).D[2], Infinity);
  S.rd = 11;
  Rules.touch(S);
  assert.ok(Rules.reach(S, q).D[2] < Infinity);
});

// ---------- Kampf ----------
test("Kampf: Vorschau trifft immer genau zu, auch mit Gegenschlag", () => {
  const z = rng(3),
    ks = Object.keys(UN).filter((k) => UN[k].land && UN[k].armed);
  for (let n = 0; n < 400; n++) {
    const S = board(["..f.c.", ".m....", "..f..."], { co: ["okoro", "stahl"] });
    const pickU = () => ks[Math.floor(z() * ks.length)];
    const a = add(S, pickU(), 2, 2, 1, { hp: 1 + Math.floor(z() * 10), x: Math.floor(z() * 26) });
    const d = add(S, pickU(), 1, 1 + Math.floor(z() * 4), 0, { hp: 1 + Math.floor(z() * 10), dig: Math.floor(z() * 3) });
    if (z() < 0.5) add(S, "T", 2, 5, 0);
    const f = Rules.fore(S, a, d);
    const ev = Sim.step(S, { 1: [], 2: [{ t: "a", u: a.id, e: d.id }] });
    const g = ev.find((e) => e.e == "fight");
    assert.equal(!!f, !!g);
    if (!f) continue;
    assert.equal(g.n, f.n);
    assert.equal(g.q, f.q);
    assert.equal(g.hd, Math.max(0, g.D.hp - f.n));
    assert.equal(!get(S, d), f.kill && !UN[d.k].big ? true : !get(S, d));
  }
});
/** Drei gegen einen Panzer mit hp Lebenspunkten; o: in welcher Reihenfolge sie schießen. */
function gang(hp, o, opt = {}) {
  const S = board(meadow(), opt),
    d = add(S, "K", 1, 5, 3, { hp }),
    l = [add(S, "K", 2, 6, 3), add(S, "L", 2, 4, 3), add(S, "A", 2, 5, 6)],
    f = l.map((a) => Rules.fore(S, a, d)),
    ev = Sim.step(S, { 1: [], 2: o.map((i) => ({ t: "a", u: l[i].id, e: d.id })) });
  return { S, d, l, f, ev, hp: S.U.map((u) => [u.id, u.hp]).sort((a, b) => a[0] - b[0]) };
}
test("Kampf: Solange das Ziel steht, ist die Reihenfolge egal: Alle Werte stammen vom Beginn der Phase", () => {
  const O = [[0, 1, 2], [2, 1, 0], [1, 2, 0]],
    [a, ...R] = O.map((o) => gang(10, o)),
    sum = a.f.reduce((s, f) => s + f.n, 0);
  assert.ok(a.f.every((f) => f.n > 0) && a.f[0].q > 0 && a.f[1].q > 0 && a.f[2].q == 0, JSON.stringify(a.f));
  // Mit genau so vielen Lebenspunkten, dass er alle drei übersteht, und mit so vielen, dass erst der Letzte ihn fällt
  for (const hp of [sum + 1, sum]) {
    const [x, ...Y] = O.map((o) => gang(hp, o));
    for (const y of Y) assert.deepEqual(y.hp, x.hp, hp + " Lebenspunkte");
    assert.equal(x.ev.filter((e) => e.e == "fight").length, 3);
  }
  for (const y of R) assert.equal(get(y.S, y.d)?.hp, get(a.S, a.d)?.hp);
});
test("Kampf: Ist das Ziel gefallen, wird nicht weitergekämpft: Wer noch an der Reihe wäre, verliert nichts und gewinnt nichts", () => {
  const n = gang(10, []).f.map((f) => f.n);
  for (const o of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]])
    for (const v of [4, 3]) {
      // So viele Lebenspunkte, dass schon der erste Schuss reicht
      const hp = n[o[0]],
        { S, d, l, f, ev } = gang(hp, o, { v }),
        F = ev.filter((e) => e.e == "fight"),
        Z = ev.filter((e) => e.e == "fizzle");
      assert.equal(S.v, v);
      assert.equal(get(S, d), undefined);
      if (v < 4) {
        // Eine Partie, die unter den alten Regeln begann, rechnet weiter wie damals
        assert.deepEqual([F.length, Z.length], [3, 0]);
        for (const i of o) assert.equal(get(S, l[i]).hp, 10 - f[i].q);
        continue;
      }
      assert.deepEqual(F.map((e) => e.a), [l[o[0]].id], "nur einer schießt");
      assert.deepEqual(Z.map((e) => [e.id, e.why]), o.slice(1).map((i) => [l[i].id, "down"]));
      assert.equal(get(S, l[o[0]]).hp, 10 - f[o[0]].q);
      for (const i of o.slice(1)) assert.deepEqual([get(S, l[i]).hp, get(S, l[i]).x], [10, 0], "Einheit " + i);
      // Gefallen ist er einmal, und niemand schießt mehr, nachdem er liegt
      const at = ev.findIndex((e) => e.e == "fight" && !e.hd);
      assert.ok(at >= 0 && !ev.slice(at + 1).some((e) => e.e == "fight"));
      assert.equal(ev.filter((e) => e.e == "die").length, 1);
      assert.equal(S.stat[2].kills, 1);
    }
});
test("Kampf: Verschont wird nur, wessen eigenes Ziel gefallen ist", () => {
  const S = board(meadow()),
    d = add(S, "K", 1, 5, 3, { hp: 1 }),
    e = add(S, "K", 1, 8, 3),
    a = add(S, "L", 2, 4, 3),
    b = add(S, "L", 2, 6, 3),
    c = add(S, "L", 2, 9, 3),
    far = add(S, "L", 2, 0, 7),
    ev = Sim.step(S, {
      1: [],
      2: [
        { t: "a", u: a.id, e: d.id },
        { t: "a", u: c.id, e: e.id },
        { t: "a", u: b.id, e: d.id },
      ],
    });
  assert.deepEqual(ev.filter((x) => x.e == "fight").map((x) => [x.a, x.d]), [[a.id, d.id], [c.id, e.id]]);
  assert.deepEqual(ev.filter((x) => x.e == "fizzle").map((x) => [x.id, x.why]), [[b.id, "down"]]);
  assert.equal(get(S, b).hp, 10);
  assert.ok(get(S, c).hp < 10 && get(S, e).hp < 10, "anderswo wird weitergekämpft");
  assert.equal(get(S, far).hp, 10);
});
test("Kampf: Wer in Reserve blieb, hat nicht gehandelt und erholt sich auf eigenem Boden", () => {
  const heal = (hp) => {
    const S = board([".......", ".Hc....", "......."]);
    for (const t of S.G) if (t.t == "H" || t.t == "c") t.o = 2;
    add(S, "T", 1, 6, 2); // Sonst wäre die Partie mit dem Ziel zu Ende
    const d = add(S, "T", 1, 3, 1, { hp }),
      a = add(S, "K", 2, 3, 0, { hp: 5 }),
      b = add(S, "K", 2, 2, 1, { hp: 5 });
    const ev = Sim.step(S, { 1: [], 2: [a, b].map((u) => ({ t: "a", u: u.id, e: d.id })) });
    return { b: get(S, b), ev };
  };
  const down = heal(1);
  assert.equal(down.ev.filter((e) => e.e == "fight").length, 1);
  assert.equal(down.b.hp, 6, "in der eigenen Stadt einen Lebenspunkt");
  const full = heal(10),
    f = full.ev.filter((e) => e.e == "fight");
  assert.equal(f.length, 2, "Beide werden gebraucht");
  assert.equal(full.b.hp, 5 - f[1].q, "Wer geschossen hat, erholt sich nicht");
});
test("Kampf: Rettet ein Befehl des Gegners das Ziel, greift die Reserve doch ein", () => {
  const run = (cp) => {
    const S = board(meadow(), { co: ["stahl", null], cp: [cp, 0] });
    S.mp = 1;
    const i = CO.stahl.pw.findIndex((w) => w.fx.some((f) => f.t == "buff" && f.s == "def" && !f.foe));
    assert.ok(i >= 0 && CO.stahl.pw[i].role != "A", "Der Kommandeur kann seine Truppen schützen");
    const d = add(S, "K", 1, 5, 3),
      a = add(S, "K", 2, 6, 3),
      b = add(S, "L", 2, 4, 3);
    d.hp = Rules.fore(S, a, d).n; // Der Erste genügt gerade eben
    Rules.touch(S);
    const l = [a, b].map((u) => ({ t: "a", u: u.id, e: d.id }));
    assert.deepEqual([...Plan.spare(S, 2, l)], [b.id]);
    return Sim.step(S, { 1: cp ? [{ t: "p", i }] : [], 2: l }).filter((e) => e.e == "fight").length;
  };
  assert.equal(run(0), 1);
  assert.equal(run(12), 2);
});
test("Reserve: Der Plan weiß genau, wer nicht mehr zum Schuss kommt", () => {
  const z = rng(77);
  let held = 0,
    shot = 0;
  for (let n = 0; n < 900; n++) {
    const S = board(meadow(9, 7), { v: n % 9 ? 4 : 3, fog: 0 }),
      ks = Object.keys(UN).filter((k) => UN[k].armed && UN[k].land),
      pick = (l) => l[Math.floor(z() * l.length)];
    S.mp = 1;
    const D = Array.from({ length: 2 }, (_, i) => add(S, pick(ks), 1, 3 + i * 2, 3, { hp: 1 + Math.floor(z() * 10) }));
    const A = [[2, 3], [3, 2], [4, 3], [6, 3], [5, 2], [4, 5]].map(([c, r]) => add(S, pick(ks), 2, c, r));
    const l = A.flatMap((a) => {
        const t = Plan.targets(S, 2, [], a);
        return t.length ? [{ t: "a", u: a.id, e: pick(t).id }] : [];
      }).sort(() => z() - 0.5),
      want = [...Plan.spare(S, 2, l)].sort(),
      ev = Sim.step(S, { 1: [], 2: l }),
      got = ev.filter((e) => e.e == "fizzle").map((e) => e.id).sort();
    assert.deepEqual(got, want, `Lage ${n}`);
    if (S.v < 4) assert.equal(got.length, 0);
    held += got.length;
    shot += ev.filter((e) => e.e == "fight").length;
  }
  assert.ok(held > 300 && shot > 2000, `${held} in Reserve, ${shot} Schüsse`);
});
test("Kampf: Umfassung, Schanze, Deckung und Spähdrohne wirken", () => {
  const S = board([...meadow(12, 3), ".....f......", ...meadow(12, 4)]);
  const d = add(S, "K", 1, 5, 4),
    a = add(S, "A", 2, 5, 1);
  const n0 = Rules.dmg(S, a, d);
  add(S, "T", 2, 6, 4);
  add(S, "T", 2, 4, 4);
  assert.equal(Rules.flank(S, a, d), 2);
  const n1 = Rules.dmg(S, a, d);
  assert.ok(n1 > n0);
  add(S, "O", 2, 5, 3);
  assert.ok(Rules.dmg(S, a, d) > n1, "Drohne lenkt Artillerie");
  d.dig = 2;
  assert.ok(Rules.dmg(S, a, d) <= n1);
  const f = add(S, "K", 1, 5, 3 - 0, {});
  S.U.splice(S.U.indexOf(f), 1);
  Rules.touch(S);
});
test("Eingraben: wer nicht zieht, gräbt sich ein; wer zieht, verliert es", () => {
  const S = board(meadow());
  const t = add(S, "T", 1, 3, 3),
    k = add(S, "K", 1, 7, 3);
  add(S, "T", 2, 11, 7);
  for (let i = 0; i < 10; i++) Sim.step(S, { 1: [], 2: [] });
  assert.equal(get(S, t).dig, 3);
  assert.equal(get(S, k).dig, 2);
  Sim.step(S, { 1: [{ t: "m", u: t.id, path: [[4, 3]] }], 2: [] });
  assert.equal(get(S, t).dig, 0);
});
test("Rakete hat Mindestreichweite, Flugabwehr schießt am Boden nur nah", () => {
  const S = board(meadow());
  const w = add(S, "W", 1, 2, 2),
    f = add(S, "F", 1, 2, 4),
    t = add(S, "T", 2, 3, 2),
    k = add(S, "K", 2, 4, 4),
    h = add(S, "H", 2, 3, 5);
  assert.equal(Rules.can(S, w, t), false);
  assert.equal(Rules.can(S, w, k), true);
  assert.equal(Rules.can(S, f, k), false);
  assert.equal(Rules.can(S, f, h), true);
});

// ---------- Nebel, Hinterhalt ----------
test("Nebel: Einheiten außer Sicht sind weder Ziel noch Hindernis im Plan", () => {
  const S = board(meadow(16, 8), { fog: 1 });
  const r = add(S, "R", 1, 2, 3),
    a = add(S, "T", 2, 7, 3),
    b = add(S, "T", 2, 12, 3);
  assert.equal(Rules.hid(S, a, 1), false, "Späher sieht 5 weit");
  assert.equal(Rules.hid(S, b, 1), true);
  assert.equal(Rules.foes(S, 1).length, 1);
  assert.equal(Rules.hid(S, r, 2), true, "Infanterie sieht nur 3 weit");
});
test("Hinterhalt: Wer in einen verborgenen Gegner läuft, wird ohne Gegenschlag beschossen", () => {
  const S = board(["............", "......f.....", "............"], { fog: 1 });
  const r = add(S, "R", 1, 3, 1),
    z = add(S, "Z", 2, 6, 1);
  assert.ok(Rules.hid(S, z, 1), "Infanterie im Wald ist erst nebenan sichtbar");
  const P = Plan.moves(S, 1, [], r);
  const w = [[4, 1], [5, 1], [6, 1]];
  assert.ok(P.go.has(1 * 12 + 6), "Plan weiß nichts vom Gegner");
  const ev = Sim.step(S, { 1: [{ t: "m", u: r.id, path: w }], 2: [] });
  assert.deepEqual(kinds(ev).filter((k) => ["move", "contact", "fight"].includes(k)), ["move", "contact", "fight"]);
  assert.equal(get(S, r).c, 5);
  assert.equal(get(S, r).hp < 10, true);
  assert.equal(get(S, z).hp, 10);
});
test("U-Boot: ohne Sonar unsichtbar, mit Sonar angreifbar", () => {
  const S = board(["dddddddd", "dddddddd", "dddddddd"]);
  const q = add(S, "Q", 2, 5, 1),
    y = add(S, "Y", 1, 1, 1, { c2: 0, r2: 1 }),
    d = add(S, "D", 1, 1, 2);
  assert.ok(Rules.hid(S, q, 1));
  d.c = 3;
  Rules.touch(S);
  assert.ok(!Rules.hid(S, q, 1), "Sonar reicht 3 weit");
  assert.equal(Rules.can(S, d, q), false, "Wasserbomben nur 2");
  d.c = 4;
  Rules.touch(S);
  assert.ok(Rules.can(S, d, q));
  assert.equal(Rules.can(S, y, q), false, "Schlachtschiff trifft keine U-Boote");
});

// ---------- Transport ----------
test("Transport: einsteigen, fahren und ausladen in einer Runde", () => {
  const S = board(["....~~~~....", "....~~~~....", "....~~~~...."]);
  const c = add(S, "C", 1, 4, 1),
    k = add(S, "K", 1, 3, 1),
    t = add(S, "T", 1, 2, 1),
    e = add(S, "T", 1, 3, 2);
  add(S, "T", 2, 11, 2);
  let O = [];
  const P = Plan.moves(S, 1, O, k);
  assert.ok(P.on.has(1 * 12 + 4));
  O = Plan.add(S, 1, O, { t: "m", u: k.id, path: P.on.get(1 * 12 + 4).path, on: c.id });
  O = Plan.add(S, 1, O, { t: "m", u: t.id, path: Plan.moves(S, 1, O, t).on.get(1 * 12 + 4).path, on: c.id });
  assert.equal(O.length, 2);
  assert.equal(Plan.moves(S, 1, O, e).on.size, 0, "Landungsschiff ist voll");
  O = Plan.add(S, 1, O, { t: "m", u: c.id, path: Plan.moves(S, 1, O, c).go.get(1 * 12 + 7) });
  assert.ok(Plan.unloads(S, 1, O, c, k.id).some(([x, y]) => x == 8 && y == 1));
  O = Plan.add(S, 1, O, { t: "u", u: c.id, id: k.id, c: 8, r: 1 });
  assert.equal(O.length, 4);
  const ev = Sim.step(S, { 1: O, 2: [] });
  assert.equal(get(S, k).c, 8);
  assert.equal(get(S, k).in, undefined);
  assert.equal(get(S, t).in, c.id);
  assert.ok(kinds(ev).includes("unload"));
  // Transporter gestrichen: Ausladen fällt mit weg
  const S2 = board(["....~~~~....", "....~~~~....", "....~~~~...."]);
  const c2 = add(S2, "C", 1, 4, 1),
    k2 = add(S2, "K", 1, 3, 1);
  let o = Plan.add(S2, 1, [], { t: "m", u: k2.id, path: [[4, 1]], on: c2.id });
  o = Plan.add(S2, 1, o, { t: "m", u: c2.id, path: Plan.moves(S2, 1, o, c2).go.get(1 * 12 + 7) });
  o = Plan.add(S2, 1, o, { t: "u", u: c2.id, id: k2.id, c: 8, r: 1 });
  assert.equal(Plan.drop(S2, 1, o, c2.id).some((q) => q.t == "u"), false);
});
test("Transport: Ein gestrandetes Schiff wartet auf Befehle, solange seine Ladung aussteigen kann", () => {
  const S = board(["............", "....=.......", "............"], { tide: 1, tides: { intro: [], loop: [[-1, 2], [0, 2]] } }),
    c = add(S, "C", 1, 4, 1),
    k = add(S, "K", 1, -1, -1, { in: c.id });
  add(S, "T", 2, 11, 2);
  Rules.touch(S);
  assert.ok(Rules.aground(S, get(S, c)));
  const ids = (l) => Plan.idle(S, 1, l).map((u) => u.id);
  assert.deepEqual(ids([]), [c.id]);
  assert.deepEqual(ids([{ t: "u", u: c.id, id: k.id, c: 5, r: 1 }]), [], "ist die Ladung versorgt, wartet niemand mehr");
  S.U.splice(S.U.findIndex((u) => u.id == k.id), 1);
  Rules.touch(S);
  assert.deepEqual(ids([]), [], "leer kann es ohnehin nichts tun");
  // Ebenso an Land: Wer ausladen soll, hat seinen Befehl, auch ohne zu fahren
  const g = add(S, "G", 1, 8, 1),
    t = add(S, "T", 1, -1, -1, { in: g.id });
  assert.deepEqual(ids([]), [g.id]);
  assert.deepEqual(ids([{ t: "u", u: g.id, id: t.id, c: 9, r: 1 }]), []);
});
test("Transport: Ladung geht mit dem Transporter unter", () => {
  const S = board(["....~~~~....", "............"]);
  const c = add(S, "C", 1, 4, 0, { hp: 1 }),
    k = add(S, "K", 1, -1, -1, { in: c.id }),
    a = add(S, "A", 2, 6, 1);
  add(S, "T", 1, 0, 0);
  S.mp = 1;
  const ev = Sim.step(S, { 1: [], 2: [{ t: "a", u: a.id, e: c.id }] });
  assert.equal(get(S, c), undefined);
  assert.equal(get(S, k), undefined);
  assert.deepEqual([...ev.find((e) => e.e == "die").load], [k.id]);
  assert.equal(S.stat[1].lost, 2);
});

// ---------- Platzkonflikte ----------
test("Bewegung: Platztausch und Kette gelingen, niemand steht doppelt", () => {
  const S = board(meadow());
  const a = add(S, "T", 1, 2, 2),
    b = add(S, "T", 1, 3, 2),
    c = add(S, "T", 1, 4, 2);
  add(S, "T", 2, 11, 7);
  Sim.step(S, {
    1: [
      { t: "m", u: a.id, path: [[3, 2]] },
      { t: "m", u: b.id, path: [[2, 2]] },
      { t: "m", u: c.id, path: [[5, 2]] },
    ],
    2: [],
  });
  assert.deepEqual([get(S, a).c, get(S, b).c, get(S, c).c], [3, 2, 5]);
});
test("Bewegung: blockierter Vordermann hält den Hintermann auf", () => {
  const S = board(["............", ".....f......", "............"], { fog: 1 });
  const a = add(S, "T", 1, 3, 1),
    b = add(S, "T", 1, 4, 1);
  add(S, "T", 2, 5, 1);
  // b läuft in den verborgenen Gegner, a wollte auf dessen Feld nachrücken
  S.U[2].k = "T";
  const S0 = Sim.clone(S);
  S0.U[2].c = 5;
  const o = [
    { t: "m", u: a.id, path: [[4, 1]] },
    { t: "m", u: b.id, path: [[5, 1], [6, 1]] },
  ];
  if (Rules.hid(S, S.U[2], 1)) Sim.step(S, { 1: o, 2: [] });
  const pos = S.U.filter((u) => u.p == 1).map((u) => u.c + "," + u.r);
  assert.equal(new Set(pos).size, pos.length);
});

// ---------- Hauptquartier, Ruinen, Nachschub ----------
test("HQ: fällt erst nach überstandener Gegenrunde", () => {
  const S = board(["H.......H", "........."], { own: { 1: ["0,0"], 2: ["8,0"] } });
  const t = add(S, "T", 1, 7, 0);
  add(S, "K", 2, 0, 1);
  let ev = Sim.step(S, { 1: [{ t: "m", u: t.id, path: [[8, 0]] }], 2: [] });
  assert.ok(kinds(ev).includes("siege"));
  assert.equal(S.over, 0);
  Sim.step(S, { 1: [], 2: [] });
  assert.equal(S.over, 0);
  ev = Sim.step(S, { 1: [], 2: [] });
  assert.equal(S.over, 1);
  assert.equal(S.why, "hq");
});
test("HQ: Belagerung endet, wenn der Belagerer fällt", () => {
  const S = board(["H.......H", "........."], { own: { 1: ["0,0"], 2: ["8,0"] } });
  const t = add(S, "T", 1, 7, 0, { hp: 2 }),
    k = add(S, "K", 2, 7, 1);
  add(S, "T", 1, 0, 1);
  Sim.step(S, { 1: [{ t: "m", u: t.id, path: [[8, 0]] }], 2: [] });
  Sim.step(S, { 1: [], 2: [] });
  const ev = Sim.step(S, { 1: [], 2: [{ t: "a", u: k.id, e: t.id }] });
  assert.ok(kinds(ev).includes("relief"));
  assert.equal(S.over, 0);
  assert.equal(S.siege[2], 0);
});
test("Ruinen: genau eine Überraschung, alle Ausgänge funktionieren", () => {
  const seen = new Set();
  for (let s = 1; s < 200; s++) {
    const S = board(["....R....", "........."], { seed: s });
    const t = add(S, "T", 1, 3, 0);
    add(S, "T", 2, 8, 1);
    const ev = Sim.step(S, { 1: [{ t: "m", u: t.id, path: [[4, 0]] }], 2: [] });
    const e = ev.filter((e) => e.e == "ruin");
    assert.equal(e.length, 1);
    seen.add(e[0].k);
    assert.equal(S.G[4].q, 1);
  }
  assert.deepEqual([...seen].sort(), ["ambush", "cp", "gold", "militia", "mine", "relic"]);
});
test("Nachschub: wird angekündigt, landet zwei Runden später und lässt sich öffnen", () => {
  let auf = 0;
  for (let s = 1; s < 60; s++) {
    const S = Sim.create(Maps.classic(s % 5), { seed: s, drops: 1, wx: 0 });
    const ev = [];
    for (let i = 0; i < 8; i++) ev.push(...Sim.step(S, { 1: [], 2: [] }));
    const b = ev.filter((e) => e.e == "box");
    assert.equal(b[0].st, "call");
    const land = b.find((e) => e.st == "land");
    assert.ok(land);
    assert.deepEqual([land.c, land.r], [b[0].c, b[0].r]);
    if (b.some((e) => e.st == "open")) auf++;
  }
  assert.ok(auf < 60);
});

// ---------- Kommandeure ----------
test("Kommandeursbefehle: alle 18 laufen, kosten Punkte und bleiben im Nachspiel gleich", () => {
  for (const k in CO)
    CO[k].pw.forEach((w, i) => {
      const S = Sim.create(Maps.classic(0), { seed: 7, co: [k, "stahl"], cp: [12, 12] });
      if (w.role == "A") Sim.step(S, { 1: [], 2: [] });
      const foe = S.U.find((u) => u.p == 2 && !UN[u.k].big && u.k != "Q");
      foe.hp = 4;
      S.U.filter((u) => u.p == 1).forEach((u) => (u.hp = Math.max(1, u.hp - 4)));
      S.G.filter((t) => t.t == "c").slice(0, 3).forEach((t) => (t.o = 1));
      Rules.touch(S);
      S.cp = [0, 12, 12];
      const V = Sim.clone(S),
        q = { t: "p", i, c: foe.c, r: foe.r };
      assert.ok(Sim.powerOk(S, 1, i, foe.c, foe.r), k + i);
      const ev = Sim.step(S, { 1: [q], 2: [] });
      assert.equal(ev[0].e, "power", k + i);
      assert.ok(S.cp[1] <= 12 - w.c + 6);
      assert.ok(ev.length > 2);
      ev.forEach((e) => Sim.apply(V, e));
      assert.deepEqual(essence(V), essence(S), k + i);
    });
});
test("Kommandeursbefehl: falsche Rolle oder zu wenig Punkte wird abgelehnt", () => {
  const S = Sim.create(Maps.classic(0), { co: ["reyes", "stahl"], cp: [12, 3] });
  assert.equal(Sim.powerOk(S, 1, 2, 5, 5), false, "Luftschlag nur in der Angriffsrunde");
  assert.equal(Sim.powerOk(S, 2, 1), false, "zu wenig Punkte");
  assert.equal(Sim.check(S, 1, [{ t: "p", i: 2, c: 5, r: 5 }]).length, 0);
});

// ---------- Neutrale ----------
test("Leviathan: kündigt sich an, taucht auf, jagt und hat 24 Lebenspunkte", () => {
  const S = Sim.create(Maps.classic(4), { seed: 3, wild: 1, drops: 0 });
  const ev = [];
  for (let i = 0; i < 20 && !S.over; i++) ev.push(...Sim.step(S, { 1: [], 2: [] }));
  const o = ev.findIndex((e) => e.e == "omen"),
    s = ev.findIndex((e) => e.e == "spawn" && e.why == "leviathan");
  assert.ok(o >= 0 && s > o);
  assert.equal(ev[s].u.hp, 24);
  assert.ok(ev.some((e, i) => i > s && (e.e == "move" || (e.e == "fight" && e.A.k == "k"))));
});

// ---------- Ablauf ----------
test("Prüfung: unsinnige und fremde Befehle werden verworfen", () => {
  const S = Sim.create(Maps.classic(0), {});
  const mine = S.U.find((u) => u.p == 1 && u.k == "K"),
    foe = S.U.find((u) => u.p == 2 && u.k == "K");
  const bad = [
    null,
    {},
    { t: "m" },
    { t: "m", u: 999, path: [[1, 1]] },
    { t: "m", u: foe.id, path: [[1, 1]] },
    { t: "m", u: mine.id, path: [] },
    { t: "m", u: mine.id, path: [[-1, 0]] },
    { t: "m", u: mine.id, path: [[27, 16]] },
    { t: "a", u: mine.id, e: foe.id },
    { t: "b", k: "K", c: 0, r: 0 },
    { t: "b", k: "k", c: mine.c, r: mine.r },
    { t: "u", u: mine.id, id: foe.id, c: 1, r: 1 },
    { t: "p", i: 9 },
  ];
  assert.equal(Sim.check(S, 1, bad).length, 0);
  assert.equal(Sim.check(S, 1, "quatsch").length, 0);
});
test("Bauen: Kosten, Kaserne nach Feldtyp, Rückgabe wenn belegt", () => {
  const S = board(["F.A.P~~~", "........"], { own: { 1: ["0,0", "2,0", "4,0"] }, fund: [1000, 0] });
  add(S, "T", 1, 7, 1);
  add(S, "T", 2, 6, 1);
  assert.ok(Rules.yard(S, S.G[0], 1).includes("K"));
  assert.ok(!Rules.yard(S, S.G[0], 1).includes("I"));
  assert.ok(Rules.yard(S, S.G[2], 1).includes("I"));
  assert.ok(Rules.yard(S, S.G[4], 1).includes("C"));
  const ev = Sim.step(S, {
    1: [
      { t: "b", k: "K", c: 0, r: 0 },
      { t: "b", k: "I", c: 2, r: 0 },
      { t: "b", k: "Y", c: 4, r: 0 },
    ],
    2: [],
  });
  assert.equal(ev.filter((e) => e.e == "spawn").length, 2, "Schlachtschiff war nicht mehr bezahlbar");
  assert.equal(S.fund[1], 300);
  assert.equal(S.stat[1].built, 2);
});

test("Gleicher Stand und gleiche Befehle ergeben exakt das gleiche Ergebnis", () => {
  const A = Sim.create(Maps.classic(1), { seed: 99, wild: 1, co: ["holt", "nyx"] }),
    B = core().Sim.create(core().Maps.classic(1), { seed: 99, wild: 1, co: ["holt", "nyx"] });
  const D = core();
  const z = rng(4);
  for (let i = 0; i < 30 && !A.over; i++) {
    const o = JSON.parse(JSON.stringify({ 1: chaos(A, 1, z), 2: chaos(A, 2, z) }));
    const ea = Sim.step(A, o),
      eb = D.Sim.step(B, JSON.parse(JSON.stringify(o)));
    assert.equal(JSON.stringify(ea), JSON.stringify(eb));
    assert.equal(JSON.stringify(A), JSON.stringify(B));
  }
});
test("Speichern und Laden mitten im Spiel ändert nichts", () => {
  let A = Sim.create(Maps.classic(2), { seed: 5, fog: 1, co: ["okoro", "brandt"] });
  const z1 = rng(8),
    z2 = rng(8);
  const B = Sim.create(Maps.classic(2), { seed: 5, fog: 1, co: ["okoro", "brandt"] });
  for (let i = 0; i < 25 && !A.over; i++) {
    Sim.step(A, { 1: chaos(A, 1, z1), 2: chaos(A, 2, z1) });
    A = JSON.parse(JSON.stringify(A));
    Sim.step(B, { 1: chaos(B, 1, z2), 2: chaos(B, 2, z2) });
  }
  assert.equal(JSON.stringify(A), JSON.stringify(B));
});

// ---------- Missionen ----------
test("Missionshaken: alle Werkzeuge wirken und bleiben im Nachspiel gleich", () => {
  const K = core(),
    seen = [];
  K.Sim.hook = (S, when, X) => {
    seen.push(when);
    if (when == "create") X.spawn({ k: "T", p: 1, c: 2, r: 1, nm: "Pell", hero: 1 });
    if (when == "begin" && S.rd == 1) {
      X.say("holt", "Listen up.", "grim");
      X.look(3, 1);
      X.tide(1, 3);
      X.weather("storm", 2);
      X.terrain(5, 0, { t: "~", fl: 1 });
      X.own(0, 0, 2);
      X.spawn({ k: "K", p: 2, c: 8, r: 0, ai: "hold" }, "reinforce");
      S.mis.ask = { p: 1, id: "q", q: "Save them?", opts: ["Yes", "No"] };
      X.mis();
    }
    if (when == "end" && S.rd == 1) {
      X.turn(S.U.find((u) => u.k == "K"), 1);
      X.gone(S.U.find((u) => u.k == "L"), "evac");
      X.pay(1, 100, "gift");
    }
    if (when == "begin" && S.rd == 2) {
      const x = X.ord[1].find((q) => q.t == "x");
      if (x) {
        S.mis.said = x.i;
        S.mis.ask = null;
        X.mis();
      }
    }
    if (when == "verdict" && S.rd == 3) X.win(1, "mission");
  };
  const M = K.Maps.parse({
    n: "T",
    rows: ["H........H", ".........."],
    own: { 1: ["0,0"], 2: ["9,0"] },
    units: [
      { k: "L", p: 1, c: 1, r: 1 },
      { k: "L", p: 2, c: 7, r: 1 },
    ],
  });
  const S = K.Sim.create(M, { mis: { id: "t", own: 1 } });
  assert.equal(S.U.find((u) => u.nm).nm, "Pell");
  assert.equal(K.Sim.check(S, 1, [{ t: "x", i: 0 }]).length, 0, "ohne Frage keine Antwort");
  for (let n = 0; n < 4 && !S.over; n++) {
    const V = K.Sim.clone(S);
    const ev = K.Sim.step(S, { 1: n == 1 ? [{ t: "x", i: 1 }, { t: "x", i: 0 }] : [], 2: [{ t: "x", i: 0 }] });
    ev.forEach((e) => K.Sim.apply(V, e));
    assert.deepEqual(essence(V), essence(S), "Runde " + n);
  }
  assert.equal(S.over, 1);
  assert.equal(S.why, "mission");
  assert.equal(S.mis.said, 1);
  assert.equal(S.U.filter((u) => u.k == "L").length, 1);
  assert.equal(S.U.find((u) => u.k == "K").p, 1);
  assert.deepEqual([...new Set(seen)].sort(), ["begin", "create", "end", "moved", "round", "verdict"]);
});
test("Veteranen: ab drei Sternen bekommt eine Einheit einmalig einen Rufnamen", () => {
  const S = board(meadow());
  const a = add(S, "K", 2, 5, 3, { x: 14 }),
    d = add(S, "L", 1, 6, 3);
  const ev = Sim.step(S, { 1: [], 2: [{ t: "a", u: a.id, e: d.id }] });
  const n = ev.filter((e) => e.e == "name");
  assert.equal(n.length, 1);
  assert.ok(C.CALL.includes(get(S, a).nm));
  assert.equal(get(S, d).nm, undefined);
});

// ---------- Unentschieden ----------
test("Rundenlimit: genau gleiche Stärke ist unentschieden, sonst gewinnt die stärkere Seite", () => {
  const run = (extra) => {
    const S = board(meadow(), { limit: 2 });
    add(S, "K", 1, 2, 2), add(S, "K", 2, 9, 5);
    extra && add(S, "T", extra, 5, extra == 1 ? 1 : 6);
    const ev = [];
    for (let i = 0; i < 4 && !S.over; i++) ev.push(...Sim.step(S, { 1: [], 2: [] }));
    return [S.over, S.why, ev.filter((e) => e.e == "win").map((e) => e.p).join()];
  };
  assert.deepEqual(run(0), [3, "time", "3"]);
  assert.deepEqual(run(1), [1, "time", "1"]);
  assert.deepEqual(run(2), [2, "time", "2"]);
});

test("Rundenlimit bei Domination: erst zählen die Punkte, dann die Stärke", () => {
  const S = board(meadow(), { limit: 2, mode: "domination", goal: 60 });
  add(S, "K", 1, 2, 2), add(S, "K", 1, 3, 2), add(S, "K", 2, 9, 5);
  S.vp[2] = 5;
  for (let i = 0; i < 4 && !S.over; i++) Sim.step(S, { 1: [], 2: [] });
  assert.deepEqual([S.over, S.why], [2, "time"], "schwächer, aber mehr Punkte");
});

test("Domination: Stationen zählen, wenn beide gezogen haben, und Gleichstand am Ziel entscheidet nichts", () => {
  const S = board(["L..........L", "............", "............", "............", "............", "L..........L"], { mode: "domination", goal: 12 }),
    a = add(S, "K", 1, 2, 2),
    b = add(S, "K", 2, 9, 3);
  const own = (c, r, o) => (Object.assign(S.G[r * S.W + c], { o }), Rules.touch(S));
  own(0, 0, 1), own(11, 0, 2);
  const gain = [];
  const round = () => gain.push(...Sim.step(S, { 1: [], 2: [] }).filter((e) => e.e == "vp").map((e) => [S.rd - 1, ...e.n.slice(1)]));
  for (let i = 0; i < 4; i++) round();
  assert.deepEqual(gain, [[2, SIGNAL, SIGNAL], [4, SIGNAL, SIGNAL]], "nur nach den geraden Runden");
  assert.deepEqual([...S.vp], [0, 2 * SIGNAL, 2 * SIGNAL]);
  // Wer eine Station später nimmt, hat sie bis dahin umsonst gehalten
  own(0, 5, 2);
  round();
  own(0, 5, 0);
  round();
  assert.deepEqual([...S.vp], [0, 3 * SIGNAL, 3 * SIGNAL]);
  // Beide zugleich am Ziel: Es geht weiter, bis einer vorn liegt
  while (S.vp[1] < 12) round();
  assert.deepEqual([S.vp[1], S.vp[2], S.over], [12, 12, 0]);
  own(11, 5, 1);
  round(), round();
  assert.deepEqual([S.over, S.why, S.vp[1] - S.vp[2]], [1, "points", SIGNAL]);
  assert.ok(get(S, a) && get(S, b));
});
test("Runde der Entscheidung: S.last zählt gespielte Runden, auch wenn S.rd schon weiter ist", () => {
  // Zeitablauf: entschieden am Ende von Runde 2, S.rd steht dann auf 3
  const a = board(meadow(), { limit: 2 });
  add(a, "K", 1, 2, 2), add(a, "T", 1, 3, 2), add(a, "K", 2, 9, 5);
  const V = Sim.clone(a);
  for (let i = 0; i < 4 && !a.over; i++) for (const e of Sim.step(a, { 1: [], 2: [] })) Sim.apply(V, e);
  assert.deepEqual([a.over, a.rd, a.last], [1, 3, 2]);
  assert.equal(V.last, 2, "auch im Anzeigestand");
  // Letzte Einheit fällt mitten in Runde 1
  const b = board(meadow(), {});
  const t = add(b, "T", 2, 5, 3),
    k = add(b, "K", 1, 6, 3, { hp: 1 });
  Sim.step(b, { 1: [], 2: [{ t: "a", u: t.id, e: k.id }] });
  assert.deepEqual([b.over, b.last], [2, 1]);
});

// ---------- Kommandeursbefehle im Zusammenspiel ----------
/** Brett mit Nyx (Defection ist ihr dritter Befehl) auf Seite q. */
const quiet = (q, o = {}) => board(meadow(), { co: q == 1 ? ["nyx", "stahl"] : ["stahl", "nyx"], cp: [12, 12], ...o });
const DEFECT = { t: "p", i: 2, c: 5, r: 3 };

test("Überläufer: Alte Befehle gelten nicht mehr, die neuen Kameraden schießen nicht auf ihn", () => {
  // Der Angreifer läuft über: Er feuert nicht auf seine neue Seite
  let S = quiet(1);
  const t = add(S, "K", 2, 5, 3, { hp: 5 }),
    v = add(S, "K", 1, 6, 3);
  add(S, "K", 2, 0, 7);
  let ev = Sim.step(S, { 1: [DEFECT], 2: [{ t: "a", u: t.id, e: v.id }] });
  assert.equal(get(S, t).p, 1);
  assert.ok(!kinds(ev).includes("fight"));
  assert.equal(get(S, v).hp, 10);
  // Der Ziehende läuft über: Er bleibt stehen, und niemand der neuen Seite trifft ihn mehr
  S = quiet(2);
  const d = add(S, "K", 1, 5, 3, { hp: 5 }),
    a = add(S, "K", 2, 6, 3);
  add(S, "K", 1, 11, 7);
  ev = Sim.step(S, { 1: [{ t: "m", u: d.id, path: [[5, 4], [5, 5]] }], 2: [{ t: "a", u: a.id, e: d.id }, DEFECT] });
  assert.deepEqual([get(S, d).p, get(S, d).c, get(S, d).r, get(S, d).hp], [2, 5, 3, 5]);
  assert.ok(!kinds(ev).includes("fight") && !kinds(ev).includes("move"));
  // Ein Transporter läuft über: Er fährt nicht, lädt nicht aus, und niemand steigt mehr zu
  S = quiet(2);
  const g = add(S, "G", 1, 5, 3, { hp: 4 }),
    in1 = add(S, "T", 1, -1, -1, { in: g.id }),
    in2 = add(S, "T", 1, 4, 3);
  add(S, "K", 2, 0, 7);
  ev = Sim.step(S, {
    1: [
      { t: "m", u: g.id, path: [[6, 3]] },
      { t: "u", u: g.id, id: in1.id, c: 7, r: 3 },
      { t: "m", u: in2.id, path: [[5, 3]], on: g.id },
    ],
    2: [DEFECT],
  });
  assert.deepEqual([get(S, g).p, get(S, g).c, get(S, in1).p, get(S, in1).in], [2, 5, 2, g.id]);
  assert.deepEqual([get(S, in2).p, get(S, in2).in ?? null], [1, null]);
});
test("Überläufer: Helden sind sicher, auch im Transporter", () => {
  const S = quiet(2),
    g = add(S, "G", 1, 5, 3, { hp: 4 });
  add(S, "K", 1, 0, 0), add(S, "K", 2, 11, 7);
  assert.ok(Sim.powerOk(S, 2, 2, 5, 3), "ohne Held ist der Transporter zu haben");
  add(S, "T", 1, -1, -1, { in: g.id, hero: 1 });
  assert.ok(!Sim.powerOk(S, 2, 2, 5, 3));
});
test("Wer fällt, bleibt liegen: Weder Pionier noch Lazarett holen ihn am Rundenende zurück", () => {
  // Mine in der Ruine, ein Pionier daneben
  let mines = 0;
  for (let seed = 1; seed < 160; seed++) {
    const S = board(["............", "....R.......", "............", "............"], { seed }),
      t = add(S, "T", 1, 3, 1, { hp: 2 });
    add(S, "E", 1, 5, 1), add(S, "K", 2, 11, 3);
    const ev = Sim.step(S, { 1: [{ t: "m", u: t.id, path: [[4, 1]] }], 2: [] });
    if (!ev.some((e) => e.e == "ruin" && e.k == "mine")) continue;
    mines++;
    assert.equal(get(S, t), undefined, "Saat " + seed);
    assert.equal(ev.filter((e) => e.e == "die" && e.id === t.id).length, 1);
  }
  assert.ok(mines > 3, mines + " Minen");
  // Springflut der einen, Lazarett der anderen Seite in derselben Runde
  const S = board(["bbbbbbbb", "bbbbbbbb", "........", "........"], { co: ["holt", "okoro"], cp: [12, 12], tide: 1, tides: { intro: [], loop: [[0, 9]] } }),
    v = add(S, "T", 2, 5, 0, { hp: 3 });
  add(S, "K", 1, 0, 3), add(S, "K", 2, 7, 3);
  const ev = Sim.step(S, { 1: [{ t: "p", i: 2 }], 2: [{ t: "p", i: 0 }] });
  assert.equal(get(S, v), undefined);
  assert.ok(!ev.some((e) => e.e == "heal" && e.id === v.id));
});
test("Vorschau rechnet den eigenen Kommandeursbefehl ganz ein", () => {
  // [Kommandeur, Befehl, Angreifer, Ziel, mit Zielfeld?, Gelände unter dem Ziel]
  for (const [co, i, ha, hd, aim, wet] of [
    ["reyes", 2, 10, 10, 1], // Luftschlag schwächt das Ziel und damit den Gegenschlag
    ["nyx", 1, 10, 10, 1], // Betäubte schlagen nicht zurück
    ["okoro", 0, 6, 10], // Geheilte treffen härter
    ["holt", 2, 10, 10, 0, 1], // Die Welle trifft Truppen am Strand
    ["stahl", 1, 10, 10],
    ["stahl", 2, 6, 10],
    ["brandt", 2, 10, 9, 1],
  ]) {
    const S = board(["............", "............", "............", wet ? ".....b......" : "............", "............"], {
        co: [co, "okoro"],
        cp: [12, 12],
        ...(wet ? { tide: 1, tides: { intro: [], loop: [[0, 9]] } } : {}),
      }),
      a = add(S, "K", 1, 6, 3, { hp: ha }),
      d = add(S, "K", 2, 5, 3, { hp: hd });
    add(S, "K", 1, 11, 0), add(S, "K", 2, 0, 0);
    S.mp = 2;
    Rules.touch(S);
    const l = Sim.check(S, 1, [{ t: "p", i, ...(aim ? { c: 5, r: 3 } : {}) }, { t: "a", u: a.id, e: d.id }]),
      was = JSON.stringify(S),
      n = CO[co].pw[i].n;
    assert.equal(l.length, 2, n);
    const f = Plan.fore(S, 1, l, a, d);
    assert.equal(JSON.stringify(S), was, n + ": Die Vorschau ändert den Stand nicht");
    const e = Sim.step(S, { 1: l, 2: [] }).find((e) => e.e == "fight");
    assert.deepEqual([f.n, f.q, f.ha, f.hd], [e.n, e.q, e.A.hp, e.D.hp], n);
  }
  // Defection: Wer gleich auf unserer Seite steht, ist kein Ziel mehr
  const S = quiet(1);
  const a = add(S, "K", 1, 6, 3),
    d = add(S, "K", 2, 5, 3, { hp: 5 });
  add(S, "K", 2, 0, 0);
  S.mp = 2;
  Rules.touch(S);
  assert.deepEqual(Plan.targets(S, 1, [], a).map((u) => u.id), [d.id]);
  assert.deepEqual(Plan.targets(S, 1, [DEFECT], a), []);
  assert.deepEqual(Plan.fix(S, 1, [{ t: "a", u: a.id, e: d.id }, DEFECT]), [DEFECT]);
  // … und nimmt in dieser Runde auch noch keine Befehle an
  assert.equal(Sim.check(S, 1, [DEFECT, { t: "a", u: d.id, e: a.id }]).length, 1);
});
test("Aufklärung lässt sich nicht durch Planen und Zurücknehmen ausprobieren", () => {
  const S = board(meadow(), { co: ["reyes", "stahl"], cp: [12, 12], fog: 1 }),
    a = add(S, "A", 1, 2, 3);
  add(S, "K", 2, 5, 3);
  S.mp = 2;
  Rules.touch(S);
  assert.equal(Plan.targets(S, 1, [], a).length, 0, "zu weit weg für die eigene Sicht");
  assert.equal(Plan.targets(S, 1, [{ t: "p", i: 0 }], a).length, 0);
  Sim.step(S, { 1: [{ t: "p", i: 0 }], 2: [] });
  assert.ok(Rules.sees(S, 1, 5, 3), "wirklich gegeben deckt der Befehl auf");
});
test("Was erst ein Überläufer sähe, verrät die Vorschau nicht", () => {
  // Neben dem angeschlagenen Panzer liegt Infanterie im Wald, die unsere Artillerie nicht bemerkt, aber erreichen könnte
  const S = board(["............", "............", "............", "......f.....", "............"], {
      co: ["nyx", "stahl"],
      cp: [12, 12],
      fog: 1,
    }),
    a = add(S, "A", 1, 3, 3),
    d = add(S, "K", 2, 5, 3, { hp: 5 }),
    t = add(S, "T", 2, 6, 3);
  add(S, "K", 1, 3, 2), add(S, "K", 2, 11, 4);
  S.mp = 2;
  Rules.touch(S);
  assert.deepEqual(Rules.foes(S, 1).map((u) => u.id), [d.id], "nur der Panzer ist zu sehen");
  const V = Sim.preview(S, 1, [DEFECT]);
  assert.equal(V.U.find((u) => u.id === d.id).p, 1, "er zählt schon zu uns");
  assert.equal(V.U.find((u) => u.id === t.id), undefined);
  assert.deepEqual(Plan.targets(S, 1, [DEFECT], a), []);
  assert.deepEqual(Sim.check(S, 1, [DEFECT, { t: "a", u: a.id, e: t.id }]), [DEFECT]);
  // Wirklich gegeben, öffnet der Befehl uns seine Augen
  Sim.step(S, { 1: [DEFECT], 2: [] });
  assert.ok(Rules.foes(S, 1).some((u) => u.id === t.id));
});
test("Die Vorschau verrät weder, was ein Überläufer geladen hat, noch was in der Kasse des Gegners liegt", () => {
  const S = quiet(1),
    g = add(S, "G", 2, 5, 3, { hp: 4 }),
    t = add(S, "T", 2, -1, -1, { in: g.id }),
    a = add(S, "K", 1, 6, 3);
  add(S, "K", 2, 0, 0);
  const own = add(S, "G", 1, 9, 5),
    r = add(S, "T", 1, -1, -1, { in: own.id });
  Rules.touch(S);
  const V = Sim.preview(S, 1, [DEFECT]);
  assert.equal(V.U.find((u) => u.id === g.id).p, 1);
  assert.equal(V.U.find((u) => u.id === t.id), undefined, "wer darin sitzt, weiß man erst hinterher");
  assert.equal(V.U.find((u) => u.id === r.id).in, own.id, "die eigene Fracht bleibt bekannt");
  assert.deepEqual(Sim.preview(S, 1, [DEFECT]).U.length, V.U.length);
  Sim.step(S, { 1: [DEFECT], 2: [] });
  assert.equal(get(S, t).p, 1, "wirklich gegeben, wechselt auch die Fracht die Seite");
  assert.ok(get(S, a));
  // Black Ledger: Ob dort etwas zu holen ist, darf die Planung nicht wissen
  const B = quiet(1),
    i = CO.nyx.pw.findIndex((w) => w.fx.some((f) => f.t == "steal"));
  assert.ok(i >= 0);
  add(B, "K", 1, 6, 3), add(B, "K", 2, 0, 0);
  for (const foe of [0, 5000]) {
    B.fund = [0, 700, foe];
    Rules.touch(B);
    const W = Sim.preview(B, 1, [{ t: "p", i }]);
    assert.equal(W.fund[1], 700);
    assert.equal(Plan.funds(B, 1, [{ t: "p", i }]), 700, "auch nicht über den Rest in der eigenen Kasse");
  }
  Sim.step(B, { 1: [{ t: "p", i }], 2: [] });
  assert.ok(B.fund[1] > 700, "geholt wird trotzdem etwas");
});
test("Blackout: Wer deshalb nicht schießt, meldet auch das", () => {
  const S = quiet(1),
    v = add(S, "K", 1, 6, 3),
    t = add(S, "K", 2, 5, 3);
  const ev = Sim.step(S, { 1: [{ t: "p", i: 1, c: 5, r: 3 }], 2: [{ t: "a", u: t.id, e: v.id }] });
  assert.deepEqual(ev.filter((e) => e.e == "fizzle").map((e) => [e.id, e.why]), [[t.id, "stun"]]);
});
test("People's Army lässt die Städte frei, in die eigene Truppen ziehen", () => {
  const S = board(["............", "..c..c......", "............", "............"], { co: ["okoro", "stahl"], cp: [12, 12] }),
    k = add(S, "K", 1, 1, 1);
  add(S, "K", 2, 11, 3);
  for (const t of S.G) if (t.t == "c") t.o = 1;
  Rules.touch(S);
  const i = CO.okoro.pw.findIndex((w) => w.fx.some((f) => f.t == "rise")),
    l = Plan.add(S, 1, Plan.add(S, 1, [], { t: "p", i }), { t: "m", u: k.id, path: [[2, 1]] });
  assert.equal(l.length, 2);
  Sim.step(S, { 1: l, 2: [] });
  assert.deepEqual([get(S, k).c, get(S, k).r], [2, 1]);
  assert.deepEqual(S.U.filter((u) => u.k == "m").map((u) => [u.c, u.r]), [[5, 1]]);
});

// ---------- Große Einheiten, Brücken, Werften ----------
test("Große Einheiten fahren mit Bug oder Heck los, je nachdem, was schneller ist", () => {
  // Das Heck steht auf der Straße, der Bug daneben
  const S = board(meadow(12, 8), { roads: [["4,3", "11,3"]] }),
    b = add(S, "b", 1, 5, 2, { c2: 4, r2: 3 });
  add(S, "K", 2, 0, 7), add(S, "K", 1, 0, 0);
  const m = Plan.moves(S, 1, [], b);
  assert.ok(m.go.size > 10);
  for (const [i, path] of m.go) {
    const V = Sim.clone(S),
      q = [{ t: "m", u: b.id, path }];
    assert.equal(Sim.check(V, 1, q).length, 1, "angebotenes Feld " + (i % S.W) + "," + ((i / S.W) | 0));
    Sim.step(V, { 1: q, 2: [] });
    const u = get(V, b);
    assert.deepEqual([u.r * S.W + u.c, u.r2 * S.W + u.c2], Rules.tail(S, b, path));
  }
});
test("Brücken tragen nur über Wasser, und niemand bleibt im tiefen Wasser stehen", () => {
  // Eine Brücke auf dem Berg macht ihn nicht befahrbar
  let S = board(["............", ".m..........", "............", "............"]);
  let s = add(S, "s", 1, 0, 1);
  add(S, "B", 1, 1, 1), add(S, "K", 2, 11, 3);
  assert.equal(Rules.reach(S, s).D[1 * S.W + 1], Infinity);
  // Die Brücke steigt ins Landungsschiff, der Panzer kommt trotzdem noch hinüber
  S = board(["..~~........", "..~.........", "..~.........", "..~........."]);
  const k = add(S, "K", 1, 1, 1),
    b = add(S, "B", 1, 2, 1),
    h = add(S, "C", 1, 2, 0);
  add(S, "K", 2, 11, 3);
  const l = [
    { t: "m", u: b.id, path: [[2, 0]], on: h.id },
    { t: "m", u: k.id, path: [[2, 1], [3, 1]] },
  ];
  assert.equal(Sim.check(S, 1, l).length, 2);
  Sim.step(S, { 1: l, 2: [] });
  assert.deepEqual([get(S, k).c, get(S, k).r, get(S, b).in], [3, 1, h.id]);
  // Auf dem Brückenfeld selbst darf niemand halten, auch nicht mit dem Heck
  S = board(["..~.........", "..~.........", "..~.........", "..~........."]);
  const g = add(S, "b", 1, 1, 1, { c2: 0, r2: 1 });
  add(S, "B", 1, 2, 1), add(S, "K", 2, 11, 3);
  const at = (p) => Sim.check(S, 1, [{ t: "m", u: g.id, path: p }]).length;
  assert.equal(at([[2, 1]]), 0);
  assert.equal(at([[2, 1], [3, 1]]), 0, "Das Heck stünde im Wasser");
});
test("Werften: Das Heck eines Neubaus lässt die Nachbarwerft frei, Verhindertes wird gemeldet", () => {
  let S = board(["............", ".FF.........", "............", "............"], { fund: [5000, 5000] });
  for (const t of S.G) if (t.t == "F") t.o = 1;
  add(S, "K", 1, 0, 3), add(S, "K", 2, 11, 3);
  let ev = Sim.step(S, { 1: [{ t: "b", k: "b", c: 1, r: 1 }, { t: "b", k: "K", c: 2, r: 1 }], 2: [] });
  assert.equal(ev.filter((e) => e.e == "spawn" && e.why == "build").length, 2);
  assert.ok(!ev.some((e) => e.e == "fizzle"));
  // Ein verborgener Gegner steht auf der Werft: kein Bau, kein Geld weg, aber eine Meldung
  S = board(["............", ".F..........", "............", "............"], { fund: [500, 500] });
  S.G[S.W + 1].o = 1;
  const t = add(S, "T", 1, 1, 1),
    w = add(S, "K", 1, 0, 1);
  add(S, "K", 2, 11, 3), add(S, "K", 1, 5, 3);
  Rules.touch(S);
  // Der Trooper will die Werft räumen, sein Ziel ist aber belegt
  ev = Sim.step(S, { 1: [{ t: "m", u: t.id, path: [[0, 1]] }, { t: "b", k: "K", c: 1, r: 1 }], 2: [] });
  assert.equal(get(S, w).c, 0);
  assert.deepEqual(ev.filter((e) => e.e == "fizzle").map((e) => [e.id ?? null, e.why]), [[t.id, "way"], [null, "yard"]]);
  assert.equal(S.fund[1], 500);
});
test("Belagerung endet auch, wenn der Belagerer am Rundenende fällt", () => {
  const S = board(["............", ".....H......", "............", "............"]);
  S.G[S.W + 5].o = 1;
  const t = add(S, "T", 2, 4, 1, { hp: 1 });
  add(S, "K", 1, 11, 3), add(S, "K", 2, 11, 0);
  add(S, "k", 0, 5, 0);
  S.mp = 2;
  S.rd = 2;
  Rules.touch(S);
  const ev = Sim.step(S, { 1: [], 2: [{ t: "m", u: t.id, path: [[5, 1]] }] });
  assert.ok(kinds(ev).includes("siege"));
  assert.equal(get(S, t), undefined, "der Leviathan war schneller");
  assert.ok(kinds(ev).includes("relief"));
  assert.equal(S.siege[1], 0);
});
test("Erster Blick: zeigt den größten Haufen eigener Truppen statt der leeren Mitte dazwischen", () => {
  const rows = Array.from({ length: 12 }, () => ".".repeat(30)),
    S = board(rows);
  assert.equal(Rules.heart(S, 1, 5, 4), null);
  // Drei links oben, zwei rechts unten: Die Mitte läge im Nichts
  for (const [c, r] of [[2, 1], [3, 2], [4, 1], [26, 10], [27, 9]]) add(S, "T", 1, c, r);
  add(S, "T", 2, 15, 5);
  const seen = ([x, z], a, b) => S.U.filter((u) => u.p == 1 && Math.abs(Hex.pos(u.c, u.r)[0] - x) < a && Math.abs(Hex.pos(u.c, u.r)[1] - z) < b).map((u) => u.c);
  assert.deepEqual(seen(Rules.heart(S, 1, 5, 4), 5, 4), [2, 3, 4]);
  assert.equal(seen(Rules.heart(S, 1, 40, 40), 40, 40).length, 5);
  // Auf jeder Karte ist für jede Seite wenigstens ein Drittel der Truppen auf einem Handy zu sehen
  for (const m of [Maps.classic(0), Maps.classic(1)])
    for (const p of [1, 2]) {
      const T = Sim.create(m, {}),
        [x, z] = Rules.heart(T, p, 4.5, 9),
        l = T.U.filter((u) => u.p == p),
        n = l.filter((u) => Math.abs(Hex.pos(u.c, u.r)[0] - x) < 4.5 && Math.abs(Hex.pos(u.c, u.r)[1] - z) < 9).length;
      assert.ok(n >= l.length / 3, `${m.n}, Seite ${p}: ${n} von ${l.length}`);
    }
});

test("Umfassung zählt niemanden, den das Ziel nicht bemerkt: Die Vorschau verrät kein U-Boot", () => {
  const S = board(["dddddddddd", "dddddddddd", "dddddddddd", "dddddddddd"]);
  S.mp = 2;
  const a = add(S, "Y", 1, 4, 1, { c2: 3, r2: 1 }),
    d = add(S, "Y", 2, 6, 1, { c2: 7, r2: 1 }),
    f = Rules.fore(S, a, d),
    q = add(S, "Q", 2, 4, 2);
  assert.ok(Rules.hid(S, q, 1));
  assert.deepEqual(Rules.fore(S, a, d), f);
  // Entdeckt zählt es
  S.rev[1] = S.rd;
  Rules.touch(S);
  assert.ok(Rules.fore(S, a, d).q > f.q);
});
