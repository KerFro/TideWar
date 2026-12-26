// Prüft Bauten, Natur und Gegenstände aus props.js in allen fünf Landschaften: vollständig, ohne kaputte Zahlen,
// im Haushalt, im Hexfeld, südliche Hälfte frei, Besitz erkennbar, schnell gebaut.
import test from "node:test";
import assert from "node:assert/strict";
import { core } from "./lib/core.mjs";

const load = () => core(["shape", "nature", "props"], ["Shape", "Nature", "Props"]);
const { Props, BIOME } = load();
const OWN = "city0 city1 city2 city3 factory airfield harbor hq1 hq2 radar rig lighthouse gatehouse".split(" "),
  RUIN = ["ruins0", "ruins1"],
  DIG = ["dig1", "dig2", "dig3"],
  THING = "crate chute mine wreck buoy boat turbine containers".split(" "),
  FIX = [...OWN, ...RUIN, ...DIG, ...THING],
  LANDS = Object.keys(BIOME),
  KINDS = ["trees", "rocks", "plants", "shore", "extras"];
const M = { team: 1, glow: 6, lamp: 5, leaf: 7, flag: 8, tiles: 22, cloth: 23, pane: 24 };

/** Das Modell in einer Fassung: 1 nah, 2 mittel, 4 fern (lod). */
const views = new Map();
const view = (m, lod = 2) => {
  if (!m.parts.some((q) => q.lod)) return m;
  const l = views.get(m) || views.set(m, {}).get(m);
  return (l[lod] ||= { ...m, parts: m.parts.filter((q) => !q.lod || q.lod & lod) });
};
const count = (m) => m.parts.reduce((s, q) => s + q.mesh.n / 3, 0);
/** Alle Dreiecke eines Modells in Ruhelage: { p: [a, b, c], m: Werkstoff, a: Fläche, n: Normale } */
const cache = new Map();
function faces(m) {
  if (cache.has(m)) return cache.get(m);
  const out = [];
  for (const q of m.parts) {
    const f = new Float32Array(q.mesh.data),
      u = new Uint8Array(q.mesh.data),
      o = q.at || [0, 0, 0];
    for (let v = 0; v < q.mesh.n; v += 3) {
      const p = [0, 1, 2].map((k) => [0, 1, 2].map((j) => f[(v + k) * 7 + j] + o[j])),
        d = p[1].map((x, j) => x - p[0][j]),
        e = p[2].map((x, j) => x - p[0][j]),
        n = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]],
        a = Math.hypot(...n);
      out.push({ p, m: u[v * 28 + 19], a: a / 2, n: n.map((x) => x / (a || 1)) });
    }
  }
  cache.set(m, out);
  return out;
}
/** Jedes Modell jeder Landschaft in der mittleren Fassung: f(Modell, Name, Landschaft, Art) */
const each = (f, kinds = KINDS, fix = FIX) => {
  for (const b of LANDS) {
    for (const n of fix) f(view(Props.get(n, b)), n, b, "fix");
    for (const k of kinds) for (const n of Props.set(b)[k]) f(Props.get(n, b), n, b, k);
  }
};
/** Abstand vom Feldmittelpunkt als Anteil des Hexfelds (1 = Rand). */
const hex = ([x, , z]) => Math.max(Math.abs(x) / 0.866, Math.abs(x) * 0.577 + Math.abs(z));
/** Punkte auf einem Dreieck, höchstens etwa 0,04 auseinander. */
function* dots([a, b, c]) {
  const l = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]),
    n = Math.max(1, Math.ceil(Math.max(l(a, b), l(b, c), l(c, a)) / 0.04));
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) yield a.map((x, k) => x + ((b[k] - x) * i + (c[k] - x) * j) / n);
}

test("alle Namen gibt es in allen fünf Landschaften", () => {
  assert.equal(LANDS.length, 5);
  each((m, n, b) => {
    assert.ok(m.parts.length >= 1 && m.parts.length <= 8, `${n}/${b}: ${m.parts.length} Teile`);
    assert.ok(m.len > 0.03 && m.h > 0.005 && m.h < 2, `${n}/${b}: Länge ${m.len}, Höhe ${m.h}`);
    assert.equal(m.alt, 0);
    assert.equal(Props.get(n, b), Props.get(n, b), `${n}/${b}: nicht zwischengespeichert`);
  });
  assert.throws(() => Props.get("gibtsnicht"), /unbekannt/);
  assert.equal(Props.get("city0").h, Props.get("city0", "temperate").h);
});

test("jede Landschaft hat einen eigenen, vollständigen Satz Natur", () => {
  const all = [];
  for (const b of LANDS) {
    const S = Props.set(b);
    assert.deepEqual(Object.keys(S).sort(), [...KINDS, "yard"].sort());
    assert.ok(S.trees.length >= 3 && S.trees.length <= 6, `${b}: ${S.trees.length} Bäume`);
    for (const n of S.yard) assert.ok(Props.get(n, b).h > 0.3, `${n}: Baum für den Stadtrand fehlt`);
    for (const [k, n] of [["rocks", 3], ["plants", 4], ["shore", 4], ["extras", 5]]) assert.ok(S[k].length >= n, `${b}: nur ${S[k].length} ${k}`);
    // Daran sucht terrain.js Gipfelfelsen, Büsche und Boote heraus
    assert.ok(S.rocks.some((n) => /crag|hoodoo|basalt/.test(n)) && S.rocks.some((n) => !/crag|hoodoo|basalt/.test(n)), `${b}: Felsen`);
    assert.ok(S.plants.some((n) => /bush|opuntia|agave|fern|heath/.test(n)), `${b}: Büsche`);
    assert.ok(S.shore.some((n) => /boat|canoe|dhow|umiak/.test(n)), `${b}: Boote`);
    all.push(...KINDS.flatMap((k) => [...new Set(S[k])])); // was zweimal in der Liste steht, wächst doppelt so oft
  }
  assert.equal(new Set(all).size, all.length, "Name doppelt vergeben");
  // Dasselbe Stadtviertel sieht überall anders aus
  assert.equal(new Set(LANDS.map((b) => Buffer.from(Props.get("city0", b).parts[0].mesh.data).toString("base64"))).size, 5);
});

test("keine kaputten Zahlen", () => {
  each((m, n, b) => {
    for (const q of m.parts) {
      const f = new Float32Array(q.mesh.data),
        i8 = new Int8Array(q.mesh.data),
        u8 = new Uint8Array(q.mesh.data);
      assert.equal(q.mesh.data.byteLength, q.mesh.n * 28);
      assert.ok((q.at || []).every(Number.isFinite));
      let bad = 0;
      for (let v = 0; v < q.mesh.n; v++) {
        if (!(Math.abs(f[v * 7]) < 2 && Math.abs(f[v * 7 + 1]) < 2 && Math.abs(f[v * 7 + 2]) < 2)) bad++;
        const l = Math.hypot(i8[v * 28 + 12], i8[v * 28 + 13], i8[v * 28 + 14]);
        if (l < 120 || l > 130 || i8[v * 28 + 15] <= 0 || u8[v * 28 + 19] > 25) bad++;
      }
      assert.equal(bad, 0, `${n}/${b}: ${bad} kaputte Ecken`);
    }
    for (const l of [...(m.smoke || []), ...(m.lights || [])]) assert.ok(l.every(Number.isFinite), `${n}/${b}: Rauch oder Licht`);
  });
});

test("Dreiecke im Haushalt", () => {
  const max = { fix: 5500, trees: 150, plants: 60, rocks: 420, shore: 260, extras: 520 };
  each((m, n, b, k) => {
    const t = count(m),
      top = max[k] * (/^hq/.test(n) ? 2 : 1);
    assert.ok(t <= top, `${n}/${b}: ${t} Dreiecke, erlaubt ${top}`);
    assert.ok(!m.parts.some((q) => q.lod == 1), `${n}/${b}: nahe Fassung ohne Bedarf`);
  });
});

test("für die Gesamtansicht gibt es sparsame Fassungen", () => {
  for (const b of LANDS) {
    let all = 0;
    for (const n of OWN) {
      const A = Props.get(n, b),
        m = view(A),
        f = view(A, 4),
        own = (v) => faces(v).reduce((s, q) => s + ([M.team, M.tiles, M.cloth, M.flag].includes(q.m) ? q.a : 0), 0),
        lit = (v) => faces(v).reduce((s, q) => s + (q.m == M.pane ? q.a : 0), 0);
      all += count(f);
      assert.ok(count(f) < count(m) * 0.85, `${n}/${b}: fern ${count(f)} von ${count(m)} Dreiecken`);
      assert.equal(m.parts.length, f.parts.length, `${n}/${b}`);
      // Besitz und Fensterlicht bleiben, sonst fiele der Wechsel auf
      assert.ok(own(f) > own(m) * 0.85, `${n}/${b}: Spielerfarbe ${own(f).toFixed(3)} statt ${own(m).toFixed(3)}`);
      assert.ok(lit(f) >= lit(m) * 0.99 && lit(f) < lit(m) * 1.6 + 0.001, `${n}/${b}: Scheiben ${lit(f).toFixed(4)} statt ${lit(m).toFixed(4)}`);
    }
    assert.ok(all / OWN.length < 2700, `${b}: im Mittel ${(all / OWN.length).toFixed(0)} Dreiecke`);
  }
});

test("ab der Güte high gibt es Bauten in einer reichen Fassung für die Nähe", () => {
  const { Props: P, Shape } = load();
  Shape.fine = 2;
  for (const b of LANDS)
    for (const n of FIX) {
      const m = P.get(n, b),
        t = count(view(m, 1)),
        top = (/^hq/.test(n) ? 2 : 1) * (DIG.includes(n) || THING.includes(n) ? 7000 : 9000);
      assert.ok(t <= top, `${n}/${b}: nah ${t} Dreiecke, erlaubt ${top}`);
      const near = view(m, 1).parts.filter((q) => q.lod == 1),
        far = view(m, 2).parts.filter((q) => q.lod && !(q.lod & 1));
      assert.equal(near.length, far.length, `${n}/${b}`);
      // Beide Fassungen stehen am selben Ort und sind gleich groß, sonst springt das Bild beim Wechsel
      near.forEach((q, i) => {
        assert.deepEqual(q.at, far[i].at, `${n}/${b}`);
        for (const e of [0, 1]) for (const a of [0, 1, 2]) assert.ok(Math.abs(q.mesh.box[e][a] - far[i].mesh.box[e][a]) < 0.04, `${n}/${b}: ${"xyz"[a]} ${q.mesh.box[e][a].toFixed(3)} gegen ${far[i].mesh.box[e][a].toFixed(3)}`);
      });
      assert.equal(near.length > 0, OWN.includes(n) || RUIN.includes(n), `${n}/${b}: reiche Fassung`);
    }
  Shape.fine = 1;
});

test("alles passt ins Hexfeld", () => {
  each((m, n, b, k) => {
    let far = 0,
      low = 9;
    for (const { p } of faces(m)) for (const q of p) (far = Math.max(far, hex(q))), (low = Math.min(low, q[1]));
    assert.ok(far <= (k == "fix" ? 1.03 : 0.8), `${n}/${b}: reicht bis ${far.toFixed(2)}`);
    if (n != "rig" && n != "harbor" && k == "fix" && !THING.includes(n)) assert.ok(low >= -0.36, `${n}/${b}: ${low.toFixed(2)} tief`);
  });
  for (const b of LANDS) {
    assert.ok(Props.get("rig", b).parts[0].mesh.box[0][1] <= -1.1, "Bohrinsel steht nicht auf dem Grund");
    for (const n of Props.set(b).trees) {
      const m = Props.get(n, b);
      assert.ok(m.h >= 0.45 && m.h <= 1, `${n}: ${m.h.toFixed(2)} hoch`);
      assert.ok(faces(m).some((f) => f.p.some((q) => q[1] <= 0)), `${n} schwebt`);
    }
  }
});

test("südliche Hälfte bleibt frei für die Einheit", () => {
  const south = ([x, y, z], dz = 0) => Math.abs(x) < 0.62 && z + dz > -0.12 && z + dz < 0.72 && y > 0.0605;
  for (const b of LANDS) {
    for (const n of [...OWN, ...RUIN])
      for (const { p } of faces(view(Props.get(n, b))))
        for (const q of dots(p)) if (south(q)) assert.fail(`${n}/${b}: zu hoch bei ${q.map((v) => v.toFixed(2))}`);
    // Bäume stehen um den Ursprung: Am Nordrand (z = −0,6) gesetzt ragen sie nicht in den Platz der Einheit
    for (const n of Props.set(b).trees)
      for (const { p } of faces(Props.get(n, b))) for (const q of p) assert.ok(!south(q, -0.6), `${n}: zu breit bei ${q.map((v) => v.toFixed(2))}`);
  }
});

test("Schanzen umschließen die Einheit", () => {
  let last = 0;
  for (const n of DIG) {
    const F = faces(Props.get(n, "temperate")),
      P = F.flatMap((f) => f.p);
    assert.ok(P.every(([x, y, z]) => y <= 0.24 && Math.hypot(x, z) <= 0.9), `${n}: zu hoch oder zu weit`);
    assert.ok(P.every(([x, y, z]) => y < 0.06 || Math.hypot(x, z) > 0.55), `${n}: Mitte nicht frei`);
    assert.ok(F.length > last, `${n} ist nicht aufwendiger als die Stufe davor`);
    last = F.length;
  }
});

test("Besitz ist zu sehen, nachts leuchtet es", () => {
  for (const b of LANDS) {
    for (const n of OWN) {
      const m = view(Props.get(n, b)),
        F = faces(m),
        sum = (k, f = () => 1) => F.reduce((s, q) => s + (q.m == k && f(q) ? q.a : 0), 0);
      assert.ok(m.parts.some((q) => q.id == "flag"), `${n}/${b}: keine Fahne`);
      assert.ok(sum(M.flag, (q) => q.n[2] > 0) > 0.08, `${n}/${b}: Fahne zu klein`);
      // von Süden und oben sichtbare Flächen in Spielerfarbe
      const own = [M.team, M.tiles, M.cloth].reduce((a, k) => a + sum(k, (q) => q.n[1] + q.n[2] > 0.3), 0);
      assert.ok(own > 0.1, `${n}/${b}: nur ${own.toFixed(3)} in Spielerfarbe`);
      assert.ok(sum(M.lamp) + sum(M.glow) + sum(M.pane) > 0.003, `${n}/${b}: kein Licht`);
    }
    for (const n of ["hq1", "hq2"]) {
      const m = Props.get(n, b);
      assert.ok(m.h > 1.3, `${n}: nur ${m.h} hoch`);
      assert.ok(m.parts.some((q) => q.mv == "spin"), `${n}: nichts dreht sich`);
    }
    assert.ok(Props.get("radar", b).parts.some((q) => q.mv == "spin" && q.sp && q.ax));
    assert.ok(Props.get("turbine", b).parts.some((q) => q.mv == "spin" && q.sp && q.ax));
  }
});

test("Leuchtturm und Torhaus gehorchen Meridian: dunkel und zu, hell und offen", () => {
  const area = (m, q, k) => faces({ parts: [q] }).reduce((s, f) => s + (f.m == k ? f.a : 0), 0);
  for (const b of LANDS) {
    const L = view(Props.get("lighthouse", b)),
      G = view(Props.get("gatehouse", b)),
      H = Props.get("hq1", b),
      two = (m) => [0, 1].map((on) => m.parts.filter((q) => q.on === on));
    // Lampe: dieselbe Linse einmal stumpf und still, einmal glühend und in Drehung
    const [[dark, ...d], [lit, ...l]] = two(L);
    assert.deepEqual([d.length, l.length], [0, 0], b);
    assert.deepEqual(dark.at, lit.at, b);
    assert.equal(area(L, dark, M.glow), 0, b);
    assert.ok(area(L, lit, M.glow) > 0.003, b);
    assert.deepEqual([dark.mv, lit.mv], [undefined, "spin"], b);
    assert.ok(lit.at[1] > 0.7, `${b}: Linse nur ${lit.at[1]} hoch`);
    // Der Lichtkegel geht von der Linse aus, ihr Licht brennt nur mit ihr
    assert.ok(Math.hypot(...[0, 1, 2].map((i) => L.ray[i] - lit.at[i])) < 0.1, b);
    assert.deepEqual(L.lights.map((l) => l[7]), [1, undefined], b);
    // Tor: zu steht es auf der Schwelle, offen hängt es höher; dazu Ventilrad und Meldelampen
    const [zu, auf] = two(G);
    assert.deepEqual([zu.length, auf.length], [3, 3], b);
    const low = (l) => Math.min(...l.filter((q) => !q.mv && area(G, q, M.glow) == 0).flatMap((q) => faces({ parts: [q] }).flatMap((f) => f.p.map((p) => p[1]))));
    assert.ok(low(zu) < 0.06 && low(auf) > 0.3, `${b}: Tor zu bei ${low(zu)}, offen bei ${low(auf)}`);
    assert.deepEqual([zu.some((q) => q.mv), auf.some((q) => q.mv == "spin")], [false, true], b);
    const lamps = [zu, auf].map((l) => l.find((q) => area(G, q, M.glow) > 0).mesh.data);
    assert.ok(Buffer.compare(...lamps.map((d) => Buffer.from(d))), `${b}: Meldelampen gleich`);
    assert.deepEqual(G.lights.map((l) => l[7]), [1, 0, undefined], b);
    // Der Leuchtturm der Admiralität brennt immer, aber schwächer
    assert.ok(H.parts.every((q) => q.on == null) && H.ray[3] < 1, b);
  }
  // Sonst schaltet nichts
  each((m, n, b) => {
    if (n == "lighthouse" || n == "gatehouse") return;
    assert.ok(m.parts.every((q) => q.on == null) && (m.lights || []).every((l) => l[7] == null), `${n}/${b}`);
    assert.ok(!m.ray || n == "hq1", `${n}/${b}: Lichtkegel`);
  });
});

test("vollständiger Satz einer Landschaft in unter 500 ms", (t) => {
  // Rechenzeit dieses Threads statt Wanduhr, damit fremde Last auf dem Rechner das Ergebnis nicht verfälscht
  const clock = () => {
    const u = process.threadCpuUsage?.();
    return u ? (u.user + u.system) / 1000 : performance.now();
  };
  let best = 1e9,
    wall = 1e9;
  for (let i = 0; i < 3; i++) {
    const { Props } = load(),
      t0 = clock(),
      w0 = performance.now();
    for (const n of [...FIX, ...KINDS.flatMap((k) => Props.set("temperate")[k])]) Props.get(n, "temperate");
    best = Math.min(best, clock() - t0);
    wall = Math.min(wall, performance.now() - w0);
  }
  t.diagnostic(`${best.toFixed(0)} ms Rechenzeit, ${wall.toFixed(0)} ms nach der Uhr`);
  assert.ok(best < 500, `${best.toFixed(0)} ms`);
});
