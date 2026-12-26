// Prüft die Rechnung hinter der Wiese aus meadow.js: Die gewählten Kacheln decken alles, was man sieht, und die Trittkarte
// arbeitet nur, wo sich etwas bewegt. Läuft ohne WebGL.
import test from "node:test";
import assert from "node:assert/strict";
import { core, rng } from "./lib/core.mjs";

const { Meadow } = core(["meadow"], ["Meadow"]),
  { GL: G } = core(["glsl", "sky", "skin", "gl"], ["GL"]),
  BOX = [0, 0, 24, 18],
  RING = [[0.5, 290], [1, 96], [2, 44]], // Kachelgröße, Bildpunkte je Einheit am äußeren Rand
  grass = (x, z) => x < 16 && Math.hypot(x - 8, z - 9) > 2; // rechts Strand, in der Mitte ein Teich
globalThis.GL = { q: { grass: 1, scale: 1 }, h: 1080, gl: {} };
const cam = (eye, at, fov = 0.62) => ({ ...G.look(eye, at, fov, 16 / 9), eye, at, fov });
const fresh = () => Meadow.plan("temperate", [24, 18], BOX, grass);

test("Kacheln decken jede sichtbare Grasstelle, auch wenn die Kamera wandert", () => {
  const r = rng(7),
    f = (fov) => 540 / Math.tan(fov / 2);
  let seen = 0,
    kept = 0;
  fresh();
  for (let k = 0; k < 40; k++) {
    const at = [r() * 20, 0.4, r() * 18],
      d = 2 + r() * 14,
      a = r() * 6.3,
      h = 0.12 + r() * 0.8,
      eye = [at[0] + Math.cos(a) * Math.cos(h) * d, 0.4 + Math.sin(h) * d, at[2] + Math.sin(a) * Math.cos(h) * d],
      go = [0, 0, 0, 0, 0, 0].map(() => (r() - 0.5) * 0.05);
    let old = "";
    for (let i = 0; i < 12; i++) {
      for (let e = 0; e < 3; e++) (eye[e] += go[e]), (at[e] += go[e + 3]);
      const c = cam([...eye], [...at], 0.6 - 0.0004 * i),
        m = c.vp;
      Meadow.frame(c);
      const T = Meadow.tiles(),
        has = new Set(T.map(([x, z, s]) => `${x},${z},${s}`)),
        now = [...has].join(";");
      if (now == old) kept++;
      old = now;
      assert.equal(has.size, T.length, "keine Kachel doppelt");
      for (let q = 0; q < 60; q++) {
        const p = [r() * 16, 0.25 + r() * 0.4, r() * 18],
          v = [0, 1, 2, 3].map((e) => m[e] * p[0] + m[4 + e] * p[1] + m[8 + e] * p[2] + m[12 + e]);
        if (!grass(p[0], p[2]) || v[3] < 0.1 || Math.abs(v[0]) > v[3] || Math.abs(v[1]) > v[3]) continue;
        const px = f(c.fov) / Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]);
        for (const [s, from] of RING) {
          if (px < from) continue;
          seen++;
          assert.ok(has.has(`${Math.floor(p[0] / s) * s},${Math.floor(p[2] / s) * s},${s}`), `Lücke bei ${p.map((x) => x.toFixed(2))}, Ring ${s}, ${px.toFixed(0)} px`);
        }
      }
    }
  }
  assert.ok(seen > 3000, `nur ${seen} Stellen geprüft`);
  assert.ok(kept > 40, `Auswahl fast jedes Bild neu (${kept} gespart)`);
});

test("Niedergedrücktes Gras: Spur bleibt, richtet sich auf, und Ruhe kostet nichts", () => {
  fresh();
  Meadow.frame(cam([10, 8, 18], [10, 0.4, 9]));
  const car = { x: 12, y: 0.4, z: 9, alpha: 1, q: { m: { len: 1 } } },
    men = { x: 4, y: 0.4, z: 12, alpha: 1, q: { m: { squad: 1, len: 1 } } },
    dry = { x: 21, y: 0.4, z: 9, alpha: 1, q: { m: { len: 1 } } },
    jet = { x: 12, y: 1.6, z: 13, alpha: 1, q: { m: { len: 1 } } },
    run = (s, L, open = 0) => { for (let t = 0; t < s; t += 0.02) Meadow.tread(0.02, L, open); },
    all = new Map([car, men, dry, jet].map((f, i) => [i, f]));
  run(0.2, all);
  assert.ok(Meadow.trace(12, 9)[0] > 0.95, "unter dem Fahrzeug liegt es flach");
  assert.ok(Meadow.trace(4, 12)[0] > 0.45 && Meadow.trace(4, 12)[0] < 0.55, "unter Fußvolk halb");
  assert.deepEqual(Meadow.trace(12, 13).slice(0, 2).map((v) => +v.toFixed(2)), [0, 0.72], "unter Fliegendem nur der Standring");
  assert.deepEqual(Meadow.trace(21, 9).slice(0, 2), [0, 0], "auf Sand gibt es nichts zu drücken");
  assert.equal(Meadow.trace(0, 0)[2], 0, "wenn alles steht, ruht die Rechnung");
  // Im Film fährt es davon: Die Spur hält sich, ein stehendes Fahrzeug weckt nichts
  for (let i = 0; i < 50; i++) (car.x -= 0.05), run(0.03, all, 1);
  assert.ok(Meadow.trace(12, 9)[0] > 0.5, "Spur hinter dem Fahrzeug");
  assert.ok(Meadow.trace(0, 0)[2] > 0);
  assert.ok(Meadow.trace(9.5, 9)[0] > 0.95);
  // Auf der Karte vergeht sie, danach ruht alles
  run(8, all);
  assert.ok(Meadow.trace(12, 9)[0] < 0.01, "auf der Karte richtet es sich auf");
  assert.equal(Meadow.trace(0, 0)[2], 0);
  // Verschwindet die Figur, steht das Gras wieder
  all.delete(0);
  run(8, all);
  assert.deepEqual(Meadow.trace(9.5, 9), [0, 0, 0]);
});
