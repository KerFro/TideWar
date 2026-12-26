// Landschaft: Das Höhenmodell passt zu den Regeln, Einheiten stehen überall richtig. Läuft ohne WebGL.
// Ausführen: node --test tests/terrain.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { core } from "./lib/core.mjs";

const C = core(["mapgen", "terrain"], ["Gen", "Terrain"]),
  { Gen, Hex, Sim, Terrain, UN, TR, BIOME } = C,
  LOW = -0.22,
  HIGH = 0.22;
/** Partie auf der Karte M, die dauerhaft bei Pegel v steht. */
const game = (M, v = 0) => Sim.create(M, { tides: { intro: [[v, 99]], loop: [[v, 1]] } });
const list = Gen.list.map((m) => [m.id, m.make()]);
// dazu Zufallskarten jeder Art, reihum in anderer Größe und Landschaft
Object.keys(Gen.TYPES).forEach((type, i) => {
  const sizes = Object.keys(Gen.SIZES),
    lands = Object.keys(BIOME);
  list.push([type, Gen.make({ seed: 100 + i, type, size: sizes[i % sizes.length], biome: lands[i % lands.length] })]);
});
const maps = list.map(([id, M]) => {
  const S = game(M);
  return { id, M, S, R: Terrain.relief(S) };
});
const name = (m, t) => `${m.id} (${t.c},${t.r}) ${t.t}`;
const ground = (m, t) => {
  const [x, z] = Hex.pos(t.c, t.r);
  return (dx, dz) => Terrain.height(m.R, x + dx, z + dz);
};
// Stichproben im Feld: Standplatz der Einheiten und ganze Fläche bis kurz vor den Rand (dort beginnt der Hang)
const STAND = [],
  AREA = [];
for (let x = -0.8; x < 0.81; x += 0.1)
  for (let z = -0.9; z < 0.91; z += 0.1) {
    if (Math.hypot(x, z - 0.26) < 0.41) STAND.push([x, z]);
    if (Math.abs(x) < 0.78 && Math.abs(z) + Math.abs(x) * 0.577 < 0.91) AREA.push([x, z]);
  }
const lo = (l) => Math.min(...l),
  hi = (l) => Math.max(...l),
  part = (l, f) => l.filter(f).length / l.length;
/** Ruft f(Name, Höhen im Standplatz, Höhen der Fläche, Höhe an Stelle) für alle Felder auf, auf die ok zutrifft. */
const every = (ok, f) => {
  let n = 0;
  for (const m of maps)
    for (const t of m.S.G)
      if (ok(t)) {
        const h = ground(m, t);
        f(name(m, t), STAND.map((p) => h(...p)), AREA.map((p) => h(...p)), h);
        n++;
      }
  assert.ok(n > 0, "kein Feld geprüft");
  return n;
};
/** Anteile a: Jedes Feld erreicht mindestens one, der Durchschnitt mindestens all. */
const share = (wo, a, one, all) => {
  const [v, n] = a.reduce((m, x) => (x[0] < m[0] ? x : m));
  assert.ok(v >= one, `${n} ${wo}: nur ${(v * 100).toFixed(0)} %`);
  const d = a.reduce((s, x) => s + x[0], 0) / a.length;
  assert.ok(d >= all, `im Schnitt ${wo}: nur ${(d * 100).toFixed(0)} %`);
};

test("alle Höhen sind endlich und bleiben im Block", () => {
  for (const { id, R } of maps) {
    assert.ok(R.h.every(Number.isFinite) && R.skin.every(Number.isFinite), id);
    assert.ok(R.h.every((v) => v > -1.6 && v < 2.1), id + " " + R.h.reduce((a, v) => Math.max(a, v), -9));
  }
});

test("Watt steht bei Mittelwasser unter Wasser und fällt bei Ebbe trocken", (t) => {
  const wet = [],
    dry = [];
  const n = every((q) => q.fl && !q.rd, (wo, l, a, h) => {
    assert.ok(h(0, 0.26) < 0.02 && h(0, 0.26) > LOW + 0.02, wo + " Mitte " + h(0, 0.26).toFixed(3));
    wet.push([part(a, (v) => v < 0), wo]);
    dry.push([part(a, (v) => v > LOW), wo]);
  });
  share("bei Mittelwasser nass", wet, 0.6, 0.95);
  share("bei Ebbe trocken", dry, 0.7, 0.9);
  t.diagnostic(n + " Felder");
});
test("Dämme im Watt werden bei Mittelwasser überspült und liegen bei Ebbe trocken", () => {
  every((q) => q.fl && q.rd, (wo, l, a, h) => assert.ok(h(0, 0) < 0.02 && h(0, 0) > LOW + 0.03, wo + " " + h(0, 0).toFixed(3)));
});
test("Strand ist bei Mittelwasser trocken und verschwindet bei Flut", (t) => {
  const dry = [],
    wet = [];
  const n = every((q) => q.t == "b", (wo, l, a, h) => {
    assert.ok(h(0, 0.26) > 0.03 && h(0, 0.26) < HIGH, wo + " Mitte " + h(0, 0.26).toFixed(3));
    dry.push([part(a, (v) => v > 0), wo]);
    wet.push([part(a, (v) => v < HIGH), wo]);
  });
  share("bei Mittelwasser trocken", dry, 0.7, 0.93);
  share("bei Flut nass", wet, 0.65, 0.9);
  t.diagnostic(n + " Felder");
});
test("Land bleibt bei Flut trocken, der Standplatz ist fast eben", () => {
  const dry = [];
  every((q) => ".fL".includes(q.t), (wo, l, a) => {
    assert.ok(lo(l) > HIGH + 0.02, wo + " " + lo(l).toFixed(3));
    assert.ok(hi(l) - lo(l) < 0.13, wo + " schief: " + (hi(l) - lo(l)).toFixed(3));
    dry.push([part(a, (v) => v > HIGH), wo]);
  });
  share("bei Flut trocken", dry, 0.85, 0.98);
});
test("Bauplätze sind eben, Kaimauern über Hochwasser", () => {
  every((q) => "cFAHR".includes(q.t), (wo, l, a, h) => {
    // Vorplatz und Mitte des Gebäudes; an Küstenecken rundet sich das Land weiter außen ab, dort gründet der Sockel tiefer
    for (const x of [-0.3, 0, 0.3]) for (const z of [-0.3, -0.1]) l.push(h(x, z));
    assert.ok(lo(l) > HIGH + 0.05, wo + " " + lo(l).toFixed(3));
    assert.ok(hi(l) - lo(l) < (wo.endsWith("R") ? 0.09 : 0.05), wo + " uneben: " + (hi(l) - lo(l)).toFixed(3));
  });
  every((q) => q.t == "P", (wo, l, a, h) => assert.ok(h(0, -0.45) > HIGH + 0.05 && h(0, 0.25) < LOW - 0.15, wo));
});
test("Gebirge: Absatz im Süden, Gipfel im Norden", () => {
  every((q) => q.t == "m", (wo, l, a, h) => {
    assert.ok(hi(l) - lo(l) < 0.16 && lo(l) > 0.45, wo + " Absatz " + lo(l).toFixed(2) + " … " + hi(l).toFixed(2));
    const p = [];
    for (let x = -0.6; x < 0.61; x += 0.1) for (let z = -0.95; z < -0.29; z += 0.1) p.push(h(x, z));
    assert.ok(hi(p) > lo(l) + 0.35, wo + " ohne Gipfel: " + hi(p).toFixed(2));
  });
});
test("Flaches Wasser ist überall nass, tiefes deutlich tiefer", () => {
  const wet = [];
  every((q) => q.t == "~" && !q.fl && !q.rd, (wo, l, a, h) => {
    assert.ok(h(0, 0.26) < LOW - 0.03 && h(0, 0.26) > -0.8, wo + " " + h(0, 0.26).toFixed(2));
    wet.push([part(a, (v) => v < LOW), wo]);
  });
  share("auch bei Ebbe nass", wet, 0.55, 0.9);
  every((q) => "dO".includes(q.t), (wo, l, a, h) => assert.ok(h(0, 0) < -0.75, wo + " " + h(0, 0).toFixed(2)));
});

test("Straßen stoßen an den Feldgrenzen lückenlos aneinander", () => {
  for (const m of maps) {
    const ends = m.R.ways.filter((w) => m.S.G[w.i].t != "P").flatMap((w) => [w.p[0], w.p[2]].map((p) => [w.i, p]));
    for (const [i, p] of ends) {
      const [x, z] = Hex.pos(m.S.G[i].c, m.S.G[i].r);
      if (Math.hypot(p[0] - x, p[1] - z) < 0.5) continue; // Ende in der Feldmitte
      const other = m.R.ways.some((w) => w.i != i && [w.p[0], w.p[2]].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.02));
      assert.ok(other, name(m, m.S.G[i]) + " endet im Nichts");
    }
  }
});

test("Terrain.y ist für jede Einheit auf jedem Feld und bei jedem Pegel plausibel", (t) => {
  let n = 0;
  for (const { id, M } of maps.slice(0, 8))
    for (const v of [-1, 0, 1]) {
      const S = game(M, v),
        l = v * HIGH;
      Terrain.model(S);
      assert.equal(Terrain.level, l);
      for (const q of S.G)
        for (const k in UN) {
          const u = UN[k],
            y = Terrain.y(q.c, q.r, k),
            [x, , z] = Terrain.at(q.c, q.r, k),
            g = Terrain.h(x, z),
            wo = `${id} (${q.c},${q.r}) ${q.t} ${k} Pegel ${v}: y ${y}, Grund ${g.toFixed(2)}`;
          n++;
          assert.ok(Number.isFinite(y) && y >= g - 1e-6, wo);
          assert.ok(y <= Math.max(g, l) + 0.75, wo);
          if (u.fly) assert.equal(y, Math.max(g, l), wo);
          else if (u.sea) assert.ok(y >= l - 1e-6, wo);
          else assert.ok(y >= l - 0.14, wo + " versinkt");
          if (u.sea && "~d".includes(q.t) && !q.fl) assert.equal(y, l, wo);
        }
    }
  t.diagnostic(n + " Standorte");
});

test("Änderungen in Missionen: Der neu gerechnete Ausschnitt gleicht einem vollen Neubau", (t) => {
  const M = Gen.list.find((m) => m.id == "k3").make(),
    S = game(M);
  Terrain.model(S);
  const at = (c, r) => S.G[r * S.W + c];
  // eine Insel versinkt, ein Berg entsteht, ein Hafen wird zur Ruine; Watt und Strand verlieren ihr Gefälle
  const flat = S.G.find((q) => q.fl && q.c > 2),
    beach = S.G.find((q) => q.t == "b" && Hex.dist(q, flat) > 4);
  assert.ok(flat && beach, "Karte ohne Watt oder Strand");
  Object.assign(flat, { t: "d", rd: 0, fl: 0 });
  Object.assign(beach, { t: "~" });
  Object.assign(at(13, 9), { t: "~" });
  Object.assign(at(14, 9), { t: "d", rd: 0 });
  Object.assign(at(3, 3), { t: "m" });
  Object.assign(at(8, 12), { t: "R" });
  const t0 = performance.now(),
    { w, from, to } = Terrain.recast(),
    ms = performance.now() - t0,
    B = Terrain.relief(S);
  assert.ok(from[0].length == to[0].length && from[0].some((v, i) => Math.abs(v - to[0][i]) > 0.3));
  // Terrain.h liest das nachgerechnete Modell
  let worst = 0;
  for (let j = 0; j < B.ny; j++)
    for (let i = 0; i < B.nx; i++) worst = Math.max(worst, Math.abs(B.h[j * B.nx + i] - Terrain.h(B.x0 + i * B.sx, B.z0 + j * B.sz)));
  assert.ok(worst < 1e-3, "Abweichung " + worst);
  t.diagnostic(`Ausschnitt ${w[1] - w[0]} × ${w[3] - w[2]}, ${ms.toFixed(0)} ms`);
});

test("Aufbauzeit der größten Karte", (t) => {
  const S = game(Gen.make({ seed: 3, size: Object.keys(Gen.SIZES).at(-1), type: Object.keys(Gen.TYPES)[0] })),
    l = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    Terrain.relief(S);
    l.push(performance.now() - t0);
  }
  l.sort((a, b) => a - b);
  t.diagnostic(`${S.W} × ${S.H} Felder: ${l[0].toFixed(0)} … ${l[4].toFixed(0)} ms`);
  assert.ok(l[0] < 900, "langsam: " + l[0]);
});

test("Farben für die Übersichtskarte", () => {
  for (const b in BIOME) {
    const seen = new Set();
    for (const k in TR) {
      const c = Terrain.tint(k, b);
      assert.match(c, /^#[0-9a-f]{6}$/, b + " " + k);
      seen.add(c);
    }
    assert.ok(seen.size >= 6, b);
    assert.notEqual(Terrain.tint({ t: "~", fl: 1 }, b), Terrain.tint({ t: "~" }, b));
  }
});
