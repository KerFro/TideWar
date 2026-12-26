// Schlachtfelder: feste Gefechtskarten, Zufallskarten, Kartencode und Miniatur.
// Ausführen: node --test tests/mapgen.test.mjs
// Großer Dauertest mit 2160 Zufallskarten und längeren Partien: FULL=1 node --test tests/mapgen.test.mjs
// Das Prüfen verteilt sich auf Threads (lib/pool.mjs). Jeder Thread lädt auch diese Datei; Tests meldet sie
// deshalb nur im Hauptthread an, die exportierten Funktionen sind die Aufträge für die Threads.
import test from "node:test";
import assert from "node:assert/strict";
import { isMainThread } from "node:worker_threads";
import { core } from "./lib/core.mjs";
import { sane } from "./lib/fuzz.mjs";
// Im Thread ist pool.mjs selbst das Hauptmodul und wartet auf diese Datei: Dort darf sie es nicht einbinden
const { pool } = isMainThread ? await import("./lib/pool.mjs") : {};

const C = core(["mapgen"], ["Gen"]),
  { Gen, Maps, Hex, Rules, Sim, AI, UN, TR, CO, BIOME } = C,
  ME = import.meta.url,
  FULL = !!process.env.FULL,
  THREADS = 8,
  OTHER = [0, 2, 1],
  TYPES = Object.keys(Gen.TYPES),
  SIZES = Object.keys(Gen.SIZES),
  LANDS = Object.keys(BIOME);

// ---------- Messen ----------
/** Feldindizes, die von den Startfeldern aus über erlaubte Felder erreichbar sind (als 0/1-Liste). */
function flood(M, from, ok) {
  const T = Hex.topo(M.w, M.h),
    D = new Uint8Array(M.T.length),
    q = [...from];
  q.forEach((i) => (D[i] = 1));
  for (const i of q)
    for (let k = 1; k < T[i].length; k += 2)
      if (!D[T[i][k]] && ok(T[i][k])) {
        D[T[i][k]] = 1;
        q.push(T[i][k]);
      }
  return D;
}
/** Bewegungskosten für Einheit k von Feld a zu jedem Feld bei Pegel l (Infinity: kein Weg). */
function costs(S, k, a, l) {
  const T = Hex.topo(S.W, S.H),
    D = new Float64Array(S.G.length).fill(Infinity),
    q = Hex.heap();
  D[a] = 0;
  q.push(a, 0);
  while (q.size()) {
    const [i, d] = q.pop();
    if (d > D[i]) continue;
    for (let n = 0; n < T[i].length; n += 2) {
      const j = T[i][n + 1],
        w = Rules.step(S, k, i, j, T[i][n], l);
      if (w < 90 && d + w < D[j]) {
        D[j] = d + w;
        q.push(j, D[j]);
      }
    }
  }
  return D;
}
/** Ausgleich: diese Karten geben einer Seite (Vorzeichen: Spieler) einen Trupp mehr, weil Gezeiten und Zugfolge der anderen
    helfen. Nachgemessen mit tests/balance.mjs. */
const EVEN = { tea: [1, "T"], ford: [1, "T"], turn: [2, "A"], long: [2, "T"], mile: [2, "T"] };
/** Nimmt den Ausgleichstrupp heraus; liefert die Karte und was herausgenommen wurde. */
function level(M, id) {
  const [p, k] = EVEN[id] || [],
    N = M.T.length,
    at = (u) => u.r * M.w + u.c,
    x = M.U.filter((u) => u.p == p && u.k == k && !M.U.some((v) => v.p == OTHER[p] && v.k == k && at(v) == N - 1 - at(u)));
  return [{ ...M, U: M.U.filter((u) => !x.includes(u)) }, x];
}
/** Abweichungen von der Punktsymmetrie in Gelände, Watt, Besitz, Straßen und Aufstellung. */
function skew(M) {
  const N = M.T.length,
    e = [];
  M.T.forEach((t, i) => {
    const q = M.T[N - 1 - i],
      at = ` ${t.c},${t.r}`;
    if (t.c != i % M.w || t.r != ((i / M.w) | 0)) e.push("Feld an falscher Stelle" + at);
    if (t.t != q.t || !!t.fl != !!q.fl) e.push("Gelände ungleich" + at);
    if ((t.o || 0) != OTHER[q.o || 0]) e.push("Besitz ungleich" + at);
    for (let d = 0; d < 6; d++)
      if (((t.rd >> d) & 1) != ((q.rd >> ((d + 3) % 6)) & 1)) e.push("Straße ungleich" + at);
  });
  const sig = (u, turn) => {
    const f = (c, r) => (c == null ? "" : turn ? N - 1 - (r * M.w + c) : r * M.w + c);
    return [u.k, turn ? OTHER[u.p] : u.p, f(u.c, u.r), f(u.c2, u.r2), (u.load || []).join("")].join();
  };
  const [a, b] = [0, 1].map((turn) => M.U.map((u) => sig(u, turn)).sort().join(" "));
  if (a != b) e.push("Aufstellung ungleich");
  return e;
}
/**
 * Prüft, ob eine Karte fair und spielbar ist. Liefert Kennzahlen und in e alle Mängel als Text.
 * L und R: erlaubte Zahl der Radarstationen und Ruinen, falls die Idee der Karte mehr verlangt.
 */
export function inspect(M, opt = {}, { L = 4, R = 5 } = {}) {
  const S = Sim.create(M, { ...opt, seed: 1 }),
    e = [...skew(M), ...Maps.check(M)],
    N = M.T.length,
    T = Hex.topo(M.w, M.h),
    all = M.T.map((_, i) => i),
    ix = (x) => x.r * M.w + x.c,
    by = (i, f) => T[i].some((j, k) => k % 2 && f(j)),
    num = (t, o) => M.T.filter((x) => t.includes(x.t) && (o == null || x.o == o)).length,
    name = (i) => `${M.T[i].t} ${M.T[i].c},${M.T[i].r}`,
    hq = all.find((i) => M.T[i].t == "H" && M.T[i].o == 1),
    foe = N - 1 - hq,
    far = Hex.dist(M.T[hq], M.T[foe]);
  if (M.h % 2) e.push("ungerade Höhe");

  // Wege: bei Ebbe verbunden und nicht endlos, und der Wasserstand muss etwas ausmachen
  const D = [-1, 0, 1].map((l) => costs(S, "T", hq, l)),
    walk = D.map((d) => d[foe]),
    house = all.filter((i) => "cFAHLR".includes(M.T[i].t)),
    moved = house.filter((i) => Math.abs(Math.min(D[0][i], 99) - Math.min(D[2][i], 99)) >= 2).length;
  if (far < 10) e.push("Hauptquartiere zu nah");
  if (!(walk[0] <= 2 * far + 4)) e.push(`Weg zu lang: ${walk[0]} bei Abstand ${far}`);
  if (moved < 3) e.push(`Gezeiten ändern nur ${moved} Wege`);

  // Erreichbar: bei Ebbe zu Fuß oder nach einer Landung; Häfen und Plattformen mit dem Schiff
  const sail = (from, l) => flood(M, from, (j) => Rules.step(S, "P", j, j, 0, l) < 90),
    docks = all.filter((i) => M.T[i].t == "P"),
    boats = S.U.filter((u) => u.p && UN[u.k].sea),
    sea = sail([...docks, ...boats.map(ix)], 1),
    shore = flood(M, [hq, foe, ...all.filter((i) => Rules.step(S, "T", i, i, 0, -1) < 90 && by(i, (j) => sea[j]))], (j) =>
      Rules.step(S, "T", j, j, 0, -1) < 90,
    );
  for (const i of house) if (!shore[i]) e.push("unerreichbar: " + name(i));
  for (const i of all) if ("PO".includes(M.T[i].t) && !by(i, (j) => sea[j])) e.push("ohne Seeweg: " + name(i));

  // Häfen liegen an tiefem Wasser, nie am Watt
  for (const i of docks) {
    if (by(i, (j) => M.T[j].fl)) e.push("Hafen am Watt: " + name(i));
    if (sail([i], -1).reduce((a, b) => a + b, 0) < 6) e.push("Hafen ohne Fahrwasser bei Ebbe: " + name(i));
  }
  // Schiffe liegen auch bei Ebbe nicht auf Grund, haben offene See vor sich und spätestens bei Flut einen Gegner
  for (const u of boats) {
    const at = `${u.k} ${u.c},${u.r}`,
      free = sail([ix(u)], 1);
    if (Rules.cells(S, u).some((i) => Rules.step(S, u.k, i, i, 0, -1) > 90)) e.push("Schiff auf Grund: " + at);
    if (sail([ix(u)], 0).reduce((a, b) => a + b, 0) < 12) e.push("Schiff in einem Tümpel: " + at);
    if (!boats.some((v) => v.p != u.p && free[ix(v)]) && !docks.some((i) => M.T[i].o != u.p && by(i, (j) => free[j])))
      e.push("Schiff ohne Gegner: " + at);
  }

  // Start: niemand schießt in Runde 1, und die Werften sind frei
  for (const u of S.U)
    if (u.in == null) {
      if (S.U.some((v) => v.p != u.p && v.in == null && Rules.fore(S, u, v))) e.push(`${u.k} ${u.c},${u.r} kann sofort schießen`);
      if ("FPA".includes(M.T[ix(u)].t)) e.push(`${u.k} blockiert ${name(ix(u))}`);
    }
  if (S.U.filter((u) => u.p == 1 && UN[u.k].cap).length < 3) e.push("zu wenig Infanterie");

  // Ausstattung
  const n = { L: num("L"), R: num("R"), c: num("c", 0), O: num("O") },
    inc = [0, 1].map((o) => M.T.reduce((s, t) => s + (t.o == o ? TR[t.t].inc || 0 : 0), 0)),
    rich = (inc[1] + inc[0] / 2) / N,
    drops = all.filter((i) => ".fb".includes(M.T[i].t) && Math.abs(Hex.dist(M.T[i], M.T[hq]) - Hex.dist(M.T[i], M.T[foe])) <= 1);
  if (n.L < 2 || n.L > L) e.push(n.L + " Radarstationen");
  if (n.R < 2 || n.R > R) e.push(n.R + " Ruinen");
  if (n.c < 2) e.push("keine freien Städte");
  if (inc[1] < 160 || rich < 1.1 || rich > 3.6) e.push(`Einkommen ${inc[1]} + ${inc[0]} frei auf ${N} Feldern`);
  if (!drops.length) e.push("keine Stelle für Nachschub");
  return { n: M.n, code: M.code, e, far, walk, moved, rich, drops: drops.length, ...n };
}
/** Wie gezeichnet wirkt das Gelände? Anteile zusammenhängender Berge und Wälder und der Häuser an Straßen. */
function drawn(M) {
  const T = Hex.topo(M.w, M.h),
    by = (i, f) => T[i].some((j, k) => k % 2 && f(M.T[j])),
    o = { m: [0, 0], f: [0, 0], road: [0, 0], hole: 0 };
  M.T.forEach((t, i) => {
    if (t.t == "m" || t.t == "f") o[t.t][by(i, (x) => x.t == t.t) ? 0 : 1]++;
    if ("cFA".includes(t.t)) o.road[t.rd || by(i, (x) => x.rd) ? 0 : 1]++;
    // Pfützen: Wasser ohne Wasser daneben
    if ("~d".includes(t.t) && !by(i, (x) => "~dOPb".includes(x.t))) o.hole++;
  });
  return o;
}

// ---------- Aufträge für die Threads ----------
/** Zufallskarten einer Art und Größe durch alle Landschaften. */
export function survey({ type, size, seeds }) {
  return seeds.flatMap((seed) =>
    LANDS.map((biome) => {
      const t = performance.now(),
        M = Gen.make({ type, size, biome, seed }),
        ms = performance.now() - t;
      return { ...inspect(M, M.opt), ...drawn(M), type, size, biome, ms, sig: Hex.hash(JSON.stringify(M.T)) };
    }),
  );
}
/** KI gegen KI. o: Angaben für eine Zufallskarte, id: feste Karte. */
export function duel({ id, o, seed, max = 20 }) {
  const m = id && Gen.list.find((x) => x.id == id),
    M = m ? m.make() : Gen.make(o),
    cos = Object.keys(CO),
    ok = sane(C),
    S = Sim.create(M, { ...(m || M).opt, seed, fog: seed % 2, co: [cos[seed % cos.length], cos[(seed * 7 + 3) % cos.length]] }),
    st = { name: M.n, fights: 0, caps: 0, rd: 0 };
  while (!S.over && S.rd <= max) {
    const q = { 1: AI.plan(S, 1, 2), 2: AI.plan(S, 2, 2) };
    for (const p of [1, 2])
      assert.equal(Sim.check(S, p, q[p]).length, q[p].length, `${M.n}, Runde ${S.rd}: ungültiger Befehl von Seite ${p}`);
    for (const x of Sim.step(S, q)) {
      if (x.e == "fight") st.fights++;
      if (x.e == "cap") st.caps++;
    }
    ok(S, `${M.n} Runde ${S.rd}`);
  }
  return { ...st, rd: S.rd, over: S.over };
}

// ---------- Attrappe für die Miniatur ----------
const PEN = new Set(
  ("save restore beginPath closePath moveTo lineTo quadraticCurveTo bezierCurveTo arc arcTo ellipse rect fill stroke clip " +
    "fillRect strokeRect clearRect translate scale rotate transform setTransform setLineDash fillText strokeText").split(" "),
);
const INKS = new Set(
  "fillStyle strokeStyle lineWidth lineJoin lineCap lineDashOffset globalAlpha globalCompositeOperation font textAlign textBaseline".split(" "),
);
/** 2D-Kontext ohne Bild: kennt nur echte Methoden und Eigenschaften und nimmt nur ordentliche Zahlen an. */
function pen() {
  const n = { calls: 0, depth: 0, deepest: 0, fills: new Set() },
    v = {},
    tools = {};
  const g = new Proxy(v, {
    get(_, k) {
      if (INKS.has(k)) return v[k];
      if (!PEN.has(k)) assert.fail("unbekannte Zeichenfunktion " + String(k));
      return (tools[k] ||= (...a) => {
        // Texte für Fehler entstehen nur im Fehlerfall: Eine Karte hat Zehntausende Striche
        for (const x of k == "setLineDash" ? a[0] : a)
          if (typeof x != "string" && typeof x != "boolean" && !Number.isFinite(x)) assert.fail(`${k}(${a})`);
        if (k == "arc" && a[2] < 0) assert.fail("Radius " + a[2]);
        n.calls++;
        if (k == "save") n.deepest = Math.max(n.deepest, ++n.depth);
        if (k == "restore" && --n.depth < 0) assert.fail("restore ohne save");
        if (k == "fill") n.fills.add(v.fillStyle);
      });
    },
    set(_, k, x) {
      if (!INKS.has(k)) assert.fail("unbekannte Eigenschaft " + String(k));
      if (typeof x == "number" ? !Number.isFinite(x) : typeof x != "string" || /undefined|NaN/.test(x)) assert.fail(`${k} = ${x}`);
      v[k] = x;
      return true;
    },
  });
  return { g, n };
}

// ---------- Tests ----------
if (isMainThread) {
  // Karten, deren Idee mehr verlangt als üblich
  const MORE = { lamp: { L: 6 }, wreck: { R: 8 } };
  const own = Gen.list.slice(5);

  test("Punktspiegelung ist genau bei gerader Höhe eine Symmetrie des Hexfelds", () => {
    const holds = (W, H) =>
      Hex.topo(W, H).every((l, i, T) => {
        const m = T[W * H - 1 - i];
        for (let k = 0; k < l.length; k += 2) {
          const q = m.findIndex((d, z) => z % 2 == 0 && d == (l[k] + 3) % 6);
          if (q < 0 || m[q + 1] != W * H - 1 - l[k + 1]) return false;
        }
        return m.length == l.length;
      });
    for (const W of [7, 16, 18, 25, 36])
      for (let H = 2; H <= 24; H++) assert.equal(holds(W, H), H % 2 == 0, `${W}×${H}`);
  });

  test("Kartenliste: klassische zuerst, dann neue in allen Größen und Landschaften", () => {
    assert.deepEqual(Gen.list.slice(0, 5).map((m) => [m.id, m.n]), Maps.LV.map((l, i) => ["k" + (i + 1), l.n]));
    Gen.list.slice(0, 5).forEach((m, i) => {
      assert.deepEqual(m.make(), Maps.classic(i));
      assert.deepEqual(Maps.check(m.make()), []);
    });
    assert.ok(own.length >= 9, own.length + " neue Karten");
    for (const k of ["id", "n", "d"]) assert.equal(new Set(Gen.list.map((m) => m[k])).size, Gen.list.length, k + " doppelt");
    assert.deepEqual([...new Set(own.map((m) => m.biome))].sort(), [...LANDS].sort());
    assert.deepEqual([...new Set(own.map((m) => m.size))].sort(), [...SIZES].sort());
    const area = own.map((m) => m.w * m.h);
    assert.ok(Math.min(...area) <= 16 * 12 && Math.max(...area) >= 36 * 24);
    for (const m of Gen.list) {
      const a = m.make();
      assert.deepEqual([a.n, a.w, a.h, a.T.length], [m.n, m.w, m.h, m.w * m.h]);
      assert.equal(a.biome || "temperate", m.biome);
      assert.ok(SIZES.includes(m.size) && m.d.length > 20 && m.d.length <= 130 && /[.!?]$/.test(m.d), m.id + ": Text");
      // jede Partie bekommt ihre eigene Karte
      a.T[0].t = "?";
      a.U.length = 0;
      const b = m.make();
      assert.ok(b.T[0].t != "?" && b.U.length > 0);
    }
  });

  test("Vorschläge für Partien sind gültige Regeln", () => {
    const known = "fund cp co fog dawn tide tides wx wx0 mode goal drops wild limit inc ban".split(" ");
    for (const { id, make, opt } of [...Gen.list, ...Object.entries(Gen.SIZES).map(([id, s]) => ({ id, opt: s.opt, make: () => Gen.make({ size: id }) }))]) {
      for (const k in opt) assert.ok(known.includes(k), `${id}: ${k}`);
      const S = Sim.create(make(), opt);
      if (opt.fund) assert.deepEqual(S.fund, [0, ...opt.fund]);
      if (opt.fund) assert.equal(opt.fund[0], opt.fund[1]);
      if (opt.mode) assert.equal(S.opt.mode, opt.mode);
      if (opt.limit) assert.equal(opt.limit % 2, 0, id + ": beide Seiten gleich viele Züge");
      if (opt.tides) {
        const { intro, loop } = opt.tides;
        assert.deepEqual([S.tide.intro, S.tide.loop], [intro, loop]);
        assert.ok([...intro, ...loop].every(([v, n]) => [-1, 0, 1].includes(v) && n > 0), id + ": Pegel");
        // Der Vorlauf darf ungerade sein: Dann betritt Seite 2 das Watt bei jeder Ebbe zuerst
        assert.ok(loop.every(([, n]) => n % 2 == 0), id + ": Bei jedem Pegel kommen beide Seiten gleich oft zum Zug");
        assert.deepEqual([...new Set(loop.map((x) => x[0]))].sort(), [-1, 0, 1]);
        // Fallen darf das Wasser auf einen Schlag, steigen nur stufenweise: Wer im Watt steht, wird gewarnt
        for (let rd = 1; rd < 60; rd++) assert.ok(Rules.tideAt(S, rd + 1) - Rules.tideAt(S, rd) <= 1, id + " Runde " + rd);
      }
    }
  });

  test("Feste Karten: symmetrisch, erreichbar, von den Gezeiten bewegt, gut ausgestattet", () => {
    for (const m of own) {
      const M = m.make(),
        [bare, extra] = level(M, m.id),
        f = inspect(bare, m.opt, MORE[m.id]);
      assert.deepEqual(f.e, [], `${m.n} (${m.id})`);
      assert.equal(extra.length, EVEN[m.id] ? 1 : 0, m.id + ": genau ein Ausgleichstrupp, wo er hingehört");
      assert.deepEqual(Maps.check(M), [], m.id + " mit Ausgleich");
      console.log(
        `   ${m.id.padEnd(6)}${m.n.padEnd(19)}${m.w}×${m.h}  Fußweg ${f.walk.map((x) => (x == Infinity ? "–" : x)).join("/")}`.padEnd(62) +
          `Gezeiten ändern ${f.moved} Wege`,
      );
    }
  });

  test("Die Prüfung selbst findet eingebaute Fehler", () => {
    const m = own.find((x) => x.id == "road"),
      at = (M, c, r) => M.T[r * M.w + c],
      both = (M, c, r, v) => [at(M, c, r), at(M, M.w - 1 - c, M.h - 1 - r)].forEach((t) => Object.assign(t, v)),
      spot = (M, k) => M.U.filter((u) => u.k == k),
      finds = (what, f) => {
        const M = m.make();
        f(M);
        const { e } = inspect(M, m.opt);
        assert.ok(e.some((x) => x.startsWith(what)), `${what} nicht bemerkt: ${e}`);
      };
    finds("Gelände ungleich", (M) => (at(M, 5, 0).t = "m"));
    finds("Besitz ungleich", (M) => (at(M, 1, 9).o = 2));
    finds("Straße ungleich", (M) => (at(M, 1, 5).rd = 0));
    finds("Straße endet im Nichts", (M) => both(M, 1, 5, { rd: 0 }));
    finds("Aufstellung ungleich", (M) => M.U.pop());
    finds("Hafen am Watt", (M) => both(M, 6, 2, { t: "~", fl: 1 }));
    finds("Schiff auf Grund", (M) => both(M, 7, 2, { t: "~", fl: 1 }));
    finds("unerreichbar: c 3,1", (M) => Hex.nb(M.w, M.h, 3, 1).forEach(([c, r]) => both(M, c, r, { t: "O", rd: 0 })));
    finds("6 Ruinen", (M) => [8, 9, 10, 11].forEach((r) => (at(M, 0, r).t = "R")));
    finds("T 6,6 kann sofort schießen", (M) => Object.assign(spot(M, "T")[1], { c: 7, r: 6 }));
  });

  test("Zufallskarten: dieselben Regeln, organisches Gelände, zügig gebaut", async () => {
    // alle Arten × Größen × Landschaften; die riesigen kosten am meisten Zeit und kommen nur einmal dran
    const jobs = TYPES.flatMap((type) =>
        SIZES.flatMap((size) => {
          const seeds = FULL ? [...Array(12).keys()].map((n) => n * 101 + 9) : size == "huge" ? [1117] : [3, 1117];
          return seeds.map((seed) => ({ type, size, seeds: [seed] }));
        }),
      ),
      l = (await pool(ME, "survey", jobs, THREADS)).flat(),
      sum = (f) => l.reduce((a, x) => a + f(x), 0),
      part = (k) => sum((x) => x[k][0]) / sum((x) => x[k][0] + x[k][1]);
    assert.ok(l.length >= 300 && TYPES.length >= 6 && SIZES.length == 4, l.length + " Karten");
    assert.deepEqual(l.filter((x) => x.e.length).map((x) => [x.code, x.type, x.size, ...x.e]), []);
    assert.equal(new Set(l.map((x) => x.sig)).size, l.length, "keine Karte kommt doppelt vor");
    // Gebirgszüge statt Einzelfelder, Wälder in Gruppen, Städte an Straßen, keine Pfützen
    const look = { Berge: part("m"), Wald: part("f"), Straßen: part("road"), Pfützen: sum((x) => x.hole) };
    console.log(`   ${l.length} Karten, ${(sum((x) => x.ms) / l.length).toFixed(0)} ms je Karte`, JSON.stringify(look));
    assert.ok(look.Berge > 0.85 && look.Wald > 0.85 && look.Straßen > 0.9, JSON.stringify(look));
    assert.ok(look.Pfützen <= l.length * 0.05);
  });

  test("Zufallskarten: gleiche Angaben, gleiche Karte; unter 150 ms", () => {
    const slow = [];
    for (const type of TYPES)
      for (const size of SIZES) {
        const o = { type, size, biome: LANDS[(type.length + size.length) % 5], seed: 77 };
        // Rechenzeit statt Wanduhr und der beste von mehreren Läufen, damit andere Programme auf dem Rechner nicht mitzählen
        let a,
          ms = Infinity;
        for (let i = 0; i < 2 || (ms >= 150 && i < 10); i++) {
          const t = process.cpuUsage(),
            b = Gen.make(o),
            { user, system } = process.cpuUsage(t);
          ms = Math.min(ms, (user + system) / 1000);
          if (a) assert.deepEqual(b, a);
          a = b;
        }
        if (ms >= 150) slow.push(`${type} ${size}: ${ms.toFixed(0)} ms`);
        assert.deepEqual([a.w, a.h, a.biome], [Gen.SIZES[size].w, Gen.SIZES[size].h, o.biome]);
        assert.ok(a.n && a.d && a.opt.fund);
      }
    assert.deepEqual(slow, []);
    // fehlende oder unbekannte Angaben: trotzdem eine Karte, und immer dieselbe
    for (const o of [{}, undefined, { seed: 5 }, { type: "moon", size: "xxl", biome: "cheese", seed: -3.7 }])
      assert.deepEqual(Gen.make(o), Gen.make(o));
  });

  test("Kartencode: hin und zurück, großzügig beim Abtippen, streng bei Unsinn", () => {
    const words = new Set();
    for (const type of TYPES)
      for (const biome of LANDS)
        for (const size of SIZES)
          for (const seed of [0, 1, 1117, 2499]) {
            const o = { type, size, biome, seed },
              s = Gen.code(o);
            assert.match(s, /^[A-Z]{3,7}-\d{4}$/);
            assert.deepEqual(Gen.parse(s), o);
            words.add(s.split("-")[0]);
          }
    assert.equal(words.size, TYPES.length * LANDS.length);
    assert.deepEqual(Gen.parse("KELP-4471"), { type: "archipelago", size: "huge", biome: "temperate", seed: 1117 });
    for (const s of ["kelp-4471", " Kelp 4471 ", "KELP4471", "kelp–4471"]) assert.deepEqual(Gen.parse(s), Gen.parse("KELP-4471"), s);
    for (const s of ["", "KELP", "KELP-", "4471", "KELP-44711", "KELP-44x1", "NOPE-4471", "KELP 4471 1", null, undefined, 4471, {}])
      assert.equal(Gen.parse(s), null, String(s));
    const M = Gen.make(Gen.parse("KELP-4471"));
    assert.equal(M.code, "KELP-4471");
    assert.deepEqual(Gen.make(Gen.parse(M.code)), M);
  });

  test("Miniatur: läuft ohne Browser, in jeder Größe und bei jedem Pegel", () => {
    const maps = [...Gen.list.map((m) => m.make()), ...TYPES.map((type, i) => Gen.make({ type, size: SIZES[i % 4], biome: LANDS[i % 5], seed: i }))];
    const views = [
      [0, 0, 900, 600, undefined],
      [12, 30, 220, 140, { units: 1 }],
      [0, 0, 64, 40, { tide: -1, frame: 0 }],
      [5, 5, 320, 320, { tide: 1 }],
      [0, 0, 300, 90, { tide: 0, units: 1 }],
    ];
    // jede Karte in zwei Ansichten, die ersten in allen
    maps.forEach((M, m) => {
      for (const [x, y, w, h, o] of views.filter((_, i) => FULL || m < 2 || i == m % 5 || i == (m + 2) % 5)) {
        const { g, n } = pen(),
          v = Gen.paint(g, M, x, y, w, h, o),
          at = `${M.n} ${w}×${h}`;
        assert.ok(n.calls > 200 && n.depth == 0 && n.deepest > 0, at);
        for (const t of [M.T[0], M.T[M.w - 1], M.T[M.w * M.h - M.w], M.T[M.w * M.h - 1]]) {
          const [a, b] = v.at(t.c, t.r);
          assert.ok(a > x && a < x + w && b > y && b < y + h, `${at}: Feld ${t.c},${t.r} liegt bei ${a},${b}`);
        }
        // Ausschnitt füllt das Rechteck in einer Richtung aus
        assert.ok(Math.max((v.s * Hex.X * (M.w + 0.5)) / w, (v.s * (1.5 * M.h + 0.5)) / h) > 0.9, at);
      }
    });
    // Farben hängen von Landschaft und Pegel ab
    const inks = (M, o) => {
      const { g, n } = pen();
      Gen.paint(g, M, 0, 0, 400, 300, o);
      return [...n.fills].sort().join();
    };
    assert.equal(new Set(LANDS.map((biome) => inks(Gen.make({ type: "lake", size: "medium", biome, seed: 4 })))).size, 5);
  });

  test("KI gegen KI: 20 Runden auf allen festen und 30 Zufallskarten ohne Regelbruch", async () => {
    // jede Art klein bis groß, dazu drei riesige; im Dauertest alle Größen, mehrere Seeds und 60 Runden
    const rand = TYPES.flatMap((type, i) =>
        SIZES.filter((s) => FULL || s != "huge" || i % 3 == 0).flatMap((size, k) =>
          (FULL ? [1, 2, 3, 4] : [1]).map((n) => ({ o: { type, size, biome: LANDS[(i + k + n) % 5], seed: 40 * n + k }, seed: i * 4 + k + n * 31 })),
        ),
      ),
      fest = Gen.list.flatMap((m, i) => (FULL ? [0, 1, 2, 3] : [0]).map((n) => ({ id: m.id, seed: i + n * 17 }))),
      jobs = [...fest, ...rand].map((j) => (FULL ? { ...j, max: 60 } : j)),
      l = await pool(ME, "duel", jobs, THREADS),
      calm = l.filter((g) => !g.fights || !g.caps);
    assert.ok(rand.length >= 30 && fest.length >= Gen.list.length);
    console.log(`   ${l.length} Partien, ${(l.reduce((a, g) => a + g.fights / g.rd, 0) / l.length).toFixed(1)} Kämpfe je Runde`);
    assert.deepEqual(calm.map((g) => g.name), [], "Auf jeder Karte wird erobert und gekämpft");
  });
}
