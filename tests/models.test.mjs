// Prüft die Armee aus models.js: vollständig, im Haushalt, passt ins Feld, Mündungen und Bewegungen stimmen.
import test from "node:test";
import assert from "node:assert/strict";
import { core } from "./lib/core.mjs";

const load = () => core(["shape", "models"], ["Shape", "Models"]);
const { UN, Models, Shape } = load();
const KEYS = [...Object.keys(UN), "B2"],
  MOVES = ["spin", "aim", "recoil", "roll", "leg", "sway", "wave", "jaw", "burn"],
  FOOT = ["T", "Z", "E", "r", "m"];
const many = (p) => Array.isArray(p.at && p.at[0]),
  spots = (p) => (many(p) ? p.at : [p.at || [0, 0, 0]]),
  tris = (m) => m.parts.reduce((s, p) => s + (p.mesh.n / 3) * spots(p).length, 0);

/** Alle Dreiecke eines Modells in Ruhelage: { p: [a, b, c], c: [r, g, b, Werkstoff], n: Normale } */
function faces(m) {
  const O = [],
    out = [];
  m.parts.forEach((p, i) => {
    const o = p.par == null ? [0, 0, 0] : O[p.par],
      f = new Float32Array(p.mesh.data),
      u = new Uint8Array(p.mesh.data);
    O[i] = spots(p)[0].map((v, j) => v + o[j]);
    for (const at of spots(p))
      for (let v = 0; v < p.mesh.n; v += 3)
        out.push({
          p: [0, 1, 2].map((k) => [0, 1, 2].map((j) => f[(v + k) * 7 + j] + at[j] + o[j])),
          c: [...u.subarray(v * 28 + 16, v * 28 + 20)],
        });
  });
  return out;
}
const memo = new Map(),
  /** faces() je Einheit, erst bei Bedarf: fehlt ein Modell, meldet das der erste Test mit Namen. */
  all = { get: (k) => memo.get(k) || memo.set(k, faces(Models.unit(k))).get(k) };
/** Prüfung f für jede Einheit; meldet alle Verstöße auf einmal. */
const each = (name, f, keys = KEYS) =>
  test(name, () => {
    const bad = [];
    for (const k of keys)
      try {
        f(Models.unit(k), k, UN[k] || {});
      } catch (e) {
        bad.push(e.message);
      }
    assert.ok(!bad.length, "\n  " + bad.join("\n  "));
  });

test("Zu jedem Kürzel aus UN und zu B2 gibt es ein Modell", () => {
  const has = (k) => {
    try {
      return Models.unit(k).parts.every((p) => p.mesh.n > 0);
    } catch {
      return false;
    }
  };
  assert.deepEqual(KEYS.filter((k) => !has(k)), [], "ohne Modell");
  assert.deepEqual(Models.keys.filter((k) => !KEYS.includes(k)), [], "Modell ohne Einheit");
});

each("Maße vorhanden, jedes Modell nur einmal gebaut", (m, k) => {
  assert.equal(Models.unit(k), m, k + ": nicht zwischengespeichert");
  assert.ok(m.len > 0 && m.h > 0, k + ": Maße fehlen");
});

each("Netze ohne kaputte Zahlen, Normalen und Farben gültig", (m, k) => {
  for (const p of m.parts) {
    const f = new Float32Array(p.mesh.data),
      b = new Int8Array(p.mesh.data),
      u = new Uint8Array(p.mesh.data);
    assert.ok(p.mesh.n > 0 && p.mesh.n % 3 == 0 && p.mesh.data.byteLength == p.mesh.n * 28, `${k} ${p.id}: Netzgröße`);
    for (let v = 0; v < p.mesh.n; v++) {
      const [x, y, z] = f.subarray(v * 7, v * 7 + 3);
      assert.ok([x, y, z].every((q) => Number.isFinite(q) && Math.abs(q) < 2), `${k} ${p.id}: Ecke ${v} ${[x, y, z]}`);
      assert.ok(Math.hypot(b[v * 28 + 12], b[v * 28 + 13], b[v * 28 + 14]) > 100, `${k} ${p.id}: Normale ${v}`);
      assert.ok(u[v * 28 + 19] <= Shape.MAT.thatch, `${k} ${p.id}: Werkstoff ${u[v * 28 + 19]}`);
    }
  }
});

/** Erlaubte Dreiecke je Modell: Fahrzeug, große Einheit, Infanteriefigur. */
const limit = (k, [a, big, foot]) => (FOOT.includes(k) ? foot : (UN[k] || {}).big ? big : a);
each("Haushalt: höchstens 5000 Dreiecke (große 8000, Infanteriefigur 800) und 10 Teile", (m, k) => {
  const n = tris(m);
  assert.ok(n <= limit(k, [5000, 8000, 800]), `${k}: ${n} Dreiecke`);
  assert.ok(m.parts.length <= 10, `${k}: ${m.parts.length} Teile`);
});

test("Haushalt ab high: höchstens 9000 Dreiecke, große 14 000, Infanteriefigur 1600", () => {
  const bad = [];
  for (const f of [1.5, 2]) {
    const { Models, Shape } = load();
    Shape.fine = f;
    for (const k of KEYS) {
      const n = tris(Models.unit(k));
      if (n > limit(k, [9000, 14000, 1600])) bad.push(`${k} bei ${f}: ${n}`);
    }
  }
  assert.deepEqual(bad, []);
});

each("Passt ins Feld und steht richtig", (m, k, u) => {
  const [lo, hi] = m.box,
    len = hi[0] - lo[0],
    wide = hi[2] - lo[2];
  // Kästen aus den Dreiecken nachgerechnet
  for (let j = 0; j < 3; j++) {
    assert.ok(Math.abs(Math.min(...all.get(k).map((f) => Math.min(f.p[0][j], f.p[1][j], f.p[2][j]))) - lo[j]) < 1e-3, k + ": box unten " + j);
    assert.ok(Math.abs(Math.max(...all.get(k).map((f) => Math.max(f.p[0][j], f.p[1][j], f.p[2][j]))) - hi[j]) < 1e-3, k + ": box oben " + j);
  }
  if (k == "B2") {
    assert.ok(len > 1.72 && len < 1.8 && wide < 1.4, `B2: ${len} × ${wide}`);
    return;
  }
  if (u.big) assert.ok(len >= 2.7 && len <= 3, `${k}: Länge ${len}`);
  else assert.ok(len <= (k == "k" ? 2.2 : 1.25), `${k}: Länge ${len}`);
  assert.ok(wide <= 0.95, `${k}: Breite ${wide}`);
  if (!u.foot) assert.ok(Math.abs(lo[0] + hi[0]) < len * 0.2, `${k}: sitzt nicht in der Mitte (${lo[0]} … ${hi[0]})`);
  if (u.fly) assert.ok(m.alt >= 0.95 && m.alt <= 1.25 && lo[1] > -0.01, `${k}: Flughöhe ${m.alt}`);
  else assert.ok(!m.alt, `${k}: alt ${m.alt}`);
  if (u.sea) assert.ok(lo[1] < -0.05 && lo[1] > -0.35, `${k}: Tiefgang ${lo[1]}`);
  else assert.ok(Math.abs(lo[1]) < 0.012 || u.fly, `${k}: Unterkante ${lo[1]}`);
});

each("Teile: Elternnummern, Bewegungen, Drehachsen", (m, k) => {
  const ids = new Set();
  m.parts.forEach((p, i) => {
    const at = `${k} ${p.id}`;
    assert.ok(p.id, `${k}: Teil ${i} ohne Namen`);
    ids.add(p.id);
    if (p.par != null) {
      assert.ok(Number.isInteger(p.par) && p.par >= 0 && p.par < i, `${at}: Elternteil ${p.par}`);
      assert.ok(!many(m.parts[p.par]), `${at}: Elternteil hat mehrere Orte`);
    }
    if (p.mv) assert.ok(MOVES.includes(p.mv), `${at}: Bewegung ${p.mv}`);
    if (p.ax) assert.ok(Math.abs(Math.hypot(...p.ax) - 1) < 1e-6, `${at}: Achse ${p.ax}`);
    if (p.mv == "spin" || p.mv == "roll") assert.ok(Number.isFinite(p.sp) && p.sp, `${at}: sp fehlt`);
    // Ein Rad rollt sauber, wenn es sp hoch über dem Boden sitzt
    if (p.mv == "roll") for (const c of spots(p)) assert.ok(Math.abs(c[1] - p.sp) < 0.01, `${at}: Achshöhe ${c[1]}, Radius ${p.sp}`);
    // Türme drehen um ihre eigene Mitte
    if (p.mv == "aim") assert.ok(Math.hypot((p.mesh.box[0][0] + p.mesh.box[1][0]) / 2, (p.mesh.box[0][2] + p.mesh.box[1][2]) / 2) < 0.2, `${at}: Drehpunkt`);
  });
  if (!FOOT.includes(k)) assert.ok(!m.squad, k + ": squad");
});

each(
  "Infanterie: zwei Beine, vier bis fünf Mann in lockerer Aufstellung",
  (m, k) => {
    assert.deepEqual(m.parts.filter((p) => p.mv == "leg").map((p) => p.ph), [0, 1], k + ": Beine");
    assert.ok(m.squad.length >= 4 && m.squad.length <= 5, `${k}: ${m.squad.length} Mann`);
    assert.ok(m.h > 0.32 && m.h < 0.42, `${k}: ${m.h} hoch`);
    m.squad.forEach((a, i) => {
      assert.ok(Math.hypot(...a) < 0.45, `${k}: Mann ${i} steht zu weit außen`);
      for (const b of m.squad.slice(i + 1)) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.14, `${k}: Mann ${i} steht im Nachbarn`);
    });
  },
  FOOT,
);

each("Bewaffnete Einheiten haben Mündungen dicht am Modell", (m, k, u) => {
  assert.ok(Array.isArray(m.muzzle), k + ": muzzle fehlt");
  if (u.armed) assert.ok(m.muzzle.length, k + ": keine Mündung");
  for (const q of m.muzzle) {
    let d = 9;
    for (const f of all.get(k)) for (const p of f.p) d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    assert.ok(d < 0.08, `${k}: Mündung ${q.map((x) => x.toFixed(2))} ist ${d.toFixed(2)} vom Modell entfernt`);
  }
  // Der Turm dreht alle Mündungen um den ersten aim-Teil mit: sie müssen vor ihm liegen
  const t = m.parts.find((p) => p.mv == "aim");
  if (t && u.armed && k != "u") for (const q of m.muzzle) assert.ok(q[0] > t.at[0] - 0.2, `${k}: Mündung hinter dem Turm`);
});

/** Bild aus der Spielansicht (50 Grad von oben) mit Tiefenpuffer: je Punkt die Farbe des vordersten Dreiecks. */
function look(k, yaw, N = 90) {
  const [c, s, up, ov] = [Math.cos(yaw), Math.sin(yaw), Math.sin(0.87), Math.cos(0.87)],
    size = Math.max(1.3, Models.unit(k).len * 1.05),
    Z = new Float32Array(N * N).fill(-9),
    C = new Array(N * N).fill(null);
  for (const f of all.get(k)) {
    const q = f.p.map(([x, y, z]) => {
      const u = x * c - z * s,
        w = x * s + z * c;
      return [(u / size + 0.5) * N, (0.5 + (w * up - y * ov) / size) * N, w * ov + y * up];
    });
    const [a, b, d] = q,
      area = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]))); y < Math.min(N, Math.max(a[1], b[1], d[1])); y++)
      for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0]))); x < Math.min(N, Math.max(a[0], b[0], d[0])); x++) {
        const px = x + 0.5,
          py = y + 0.5,
          v = ((px - a[0]) * (d[1] - a[1]) - (py - a[1]) * (d[0] - a[0])) / area,
          w = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / area;
        if (v < 0 || w < 0 || v + w > 1) continue;
        const z = a[2] + (b[2] - a[2]) * v + (d[2] - a[2]) * w;
        if (z > Z[y * N + x]) {
          Z[y * N + x] = z;
          C[y * N + x] = f.c;
        }
      }
  }
  return C;
}
each("Seiten lesbar: Spielerfarbe in zwei Helligkeiten auf einem guten Teil der sichtbaren Fläche", (m, k) => {
  const px = [0.5, 2.6, 4.7].flatMap((a) => look(k, a)).filter(Boolean),
    own = px.filter((c) => c[3] == Shape.MAT.team || c[3] == Shape.MAT.flag),
    part = own.length / px.length;
  if (k == "k") return assert.equal(all.get(k).filter((f) => f.c[3] == Shape.MAT.team || f.c[3] == Shape.MAT.flag).length, 0, "Leviathan trägt Spielerfarbe");
  // B2 ist fast nur Fahrbahn, Miliz und Taucher tragen gedeckt
  assert.ok(part > (k == "B2" ? 0.08 : 0.25), `${k}: nur ${(part * 100).toFixed(0)} % Spielerfarbe`);
  assert.ok(part < 0.8, `${k}: ${(part * 100).toFixed(0)} % Spielerfarbe, zu einfarbig`);
  const v = own.map((c) => c[0]);
  assert.ok(Math.max(...v) - Math.min(...v) > 50, `${k}: Spielerfarbe nur in einer Helligkeit`);
});

/** Feste Rechenaufgabe (ms): misst, wie schnell der Rechner gerade ist. Auf dem freien Entwicklungsrechner rund 20 ms. */
function pace() {
  const t = performance.now(),
    l = [];
  for (let i = 0; i < 120000; i++) l.push([i, i + 1, i + 2].map((v) => Math.hypot(v, i % 7)));
  return l.length && performance.now() - t;
}
test("Aufbau aller Modelle unter 700 ms", () => {
  // Läuft nebenher anderes, zählt die Zeit im Verhältnis zur festen Aufgabe; mehrere Anläufe, frisch geladen
  pace();
  let best = 1e9;
  for (let i = 0; i < 4 && best >= 700; i++) {
    const { Models } = load(),
      a = pace(),
      t = performance.now();
    for (const k of KEYS) Models.unit(k);
    const ms = performance.now() - t;
    best = Math.min(best, ms / Math.max(1, (a + pace()) / 2 / 20));
  }
  assert.ok(best < 700, `${best.toFixed(0)} ms`);
});
