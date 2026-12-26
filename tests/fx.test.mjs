// Prüft die Effekte ohne Grafikkarte: Namen, Zeitpunkte der Einschläge, Obergrenzen, Aufräumen, lange Partien.
import test from "node:test";
import assert from "node:assert/strict";
import { chromePath, launch, serve } from "./lib/chrome.mjs";
import { core, rng } from "./lib/core.mjs";

// Gelände: westlich von x = 10 Land, östlich Wasser
globalThis.Terrain = { level: 0, h: (x) => (x < 10 ? 0.4 : -0.7) };
const LAND = [5, 0.6, 5],
  SEA = [15, 0, 5],
  HULL = [15, 0.4, 5],
  AIR = [5, 2.2, 5];
const cam = { eye: [10, 16, 18], at: [10, 0, 5], fov: 0.5 };

/** Frische Effekte; die Lampen gehen ins Leere, weil sie sonst erst GL.frame abräumt. */
function fresh(level) {
  const { Fx, GL } = core(["glsl", "sky", "skin", "gl", "mats", "post", "shape", "fx"], ["Fx", "GL"]);
  GL.lamp = () => {};
  if (level) GL.setLevel(level);
  Fx.seed(7);
  return { Fx, GL, run: (s, dt = 1 / 60, env) => { for (let t = 0; t < s - 1e-9; t += dt) Fx.frame(dt, cam, env); } }; // prettier-ignore
}
const idle = (s) => s.parts + s.flats + s.bodies + s.lights + s.plan + s.fly + s.emits + s.open;

test("alle Namen aus der Architektur sind da", () => {
  const { Fx } = fresh();
  for (const f of "init clear frame cast solid blend burst shot emit weather mark bolt seed".split(" "))
    assert.equal(typeof Fx[f], "function", f);
  assert.equal(typeof Fx.flash, "number");
  assert.equal(typeof Fx.shake, "number");
  const has = (have, want) => {
    for (const k of want.split(" ")) assert.ok(have.includes(k), k);
  };
  has(Fx.kinds.burst, "muzzle blast big fireball splash foam dust smoke sparks debris flak hit heal capture coins cp levelup emp rise box land sonar spray");
  has(Fx.kinds.shot, "mg cannon heavy shell rocket missile flak bomb torpedo depth grenade strike bite");
  has(Fx.kinds.emit, "smoke fire wake dust foam exhaust contrail chimney steam sparks");
  has(Fx.kinds.weather, "rain storm fog snow dust");
  has(Fx.kinds.mark, "crater scorch track wreck");
  for (const [k, ms] of Object.entries(Fx.ms)) assert.ok(ms >= 350 && ms <= 1200, k + " dauert " + ms);
});

test("jede Art läuft an Land, im Wasser, am Schiff und in der Luft und verklingt von selbst", async () => {
  const { Fx, run } = fresh();
  for (const at of [LAND, SEA, HULL, AIR]) {
    for (const k of Fx.kinds.burst) {
      Fx.burst(k, at, { size: 1.2, dir: [1, 0.3, 0], col: [0.4, 1, 2] });
      Fx.frame(1 / 60, cam);
      const s = Fx.stats;
      assert.ok(s.parts + s.flats + s.plan > 0, k + " zeigt nichts");
      run(0.4);
      assert.equal(Fx.stats.bad, 0, k);
      run(9, 1 / 30);
      assert.equal(idle(Fx.stats) - Fx.stats.emits, 0, k + " " + JSON.stringify(Fx.stats));
    }
    for (const k of Fx.kinds.shot) {
      Fx.shot(k, [at[0] - 4, 1, 3], at);
      run(0.3);
      assert.equal(Fx.stats.bad, 0, k);
      run(9, 1 / 30);
      assert.equal(idle(Fx.stats), 0, k + " " + JSON.stringify(Fx.stats));
    }
  }
});

test("ohne Angaben und mit unbekannter Art bleibt alles ruhig", () => {
  const { Fx, run } = fresh();
  Fx.burst("gibtsnicht", [1, 1, 1]);
  Fx.shot("gibtsnicht", [1, 1, 1], [1, 1, 1]);
  Fx.emit("a", "gibtsnicht", [1, 1, 1]);
  Fx.emit("nie", null);
  Fx.emit("nie", "smoke", null);
  Fx.mark("gibtsnicht", 1, 1);
  Fx.weather("clear");
  Fx.frame(0);
  Fx.frame();
  run(0.5);
  assert.equal(Fx.stats.bad, 0);
});

test("ein Schuss erfüllt sich genau dann, wenn seine Zeit um ist", async () => {
  // Bildschritte: üblich, Zeitlupe, Vorspulen ×14, großer Sprung
  for (const dt of [1 / 60, 0.3 / 60, 14 / 60, 2.5]) {
    const { Fx } = fresh();
    for (const k of Fx.kinds.shot)
      for (const o of [{}, { ms: 420, n: 1 }, { ms: 900, n: 5, gap: 60 }, { ms: 300, n: 9, gap: 400 }]) {
        const T = (o.ms ?? Fx.ms[k]) / 1000;
        let hit = false,
          t = 0;
        Fx.shot(k, [2, 1, 2], [7, 0.6, 4], o).then(() => (hit = true));
        while (!hit && t < T + 4 * dt + 0.1) {
          Fx.frame(dt, cam);
          t += dt;
          await null;
          await null;
          assert.ok(!hit || t >= T - 1e-4, `${k}: zu früh bei ${t} statt ${T}`);
        }
        assert.ok(hit && t <= T + dt + 1e-4, `${k} mit Schritt ${dt}: ${t} statt ${T}`);
        Fx.clear();
      }
  }
});

test("Pause hält alles an", async () => {
  const { Fx } = fresh();
  let hit = false;
  Fx.shot("cannon", [2, 1, 2], LAND, { ms: 100 }).then(() => (hit = true));
  Fx.burst("blast", LAND);
  Fx.frame(1 / 60, cam);
  const a = Fx.stats;
  for (let i = 0; i < 100; i++) Fx.frame(0, cam);
  await null;
  assert.deepEqual(Fx.stats, a);
  assert.equal(hit, false);
});

test("clear mitten im Geschehen räumt ab und erfüllt offene Versprechen", async () => {
  const { Fx, run } = fresh();
  const all = Fx.kinds.shot.map((k) => Fx.shot(k, [2, 1, 2], LAND, { ms: 2000 }));
  for (const k of Fx.kinds.burst) Fx.burst(k, LAND);
  Fx.emit("a", "fire", LAND);
  Fx.mark("wreck", 5, 5);
  Fx.bolt(4, 4);
  run(0.25);
  assert.ok(Fx.stats.parts > 100 && Fx.stats.plan > 5);
  Fx.clear();
  const s = Fx.stats;
  assert.equal(idle(s) + s.marks, 0, JSON.stringify(s));
  assert.equal(Fx.shake + Fx.flash, 0);
  await Promise.all(all);
  // Danach kommt nichts nach, und Neues läuft wieder
  run(3);
  assert.equal(idle(Fx.stats) + Fx.stats.marks, 0);
  const p = Fx.shot("mg", [2, 1, 2], LAND);
  run(1);
  await p;
});

test("nie mehr Partikel als die Stufe erlaubt", () => {
  for (const level of ["low", "mid", "high", "ultra"]) {
    const { Fx, GL, run } = fresh(level);
    let top = 0;
    for (let i = 0; i < 240; i++) {
      Fx.burst(i % 3 ? "big" : "fireball", [(i * 1.7) % 20, 0.5, (i * 2.3) % 12], { size: 1.4 });
      Fx.frame(1 / 30, cam);
      top = Math.max(top, Fx.count);
      assert.ok(Fx.count <= GL.q.parts, level + " " + Fx.count);
      const s = Fx.stats;
      assert.ok(s.flats <= 512 && s.bodies <= 160 && s.lights <= 60, JSON.stringify(s));
    }
    assert.ok(top > GL.q.parts * 0.9, level + " schöpft den Vorrat nicht aus: " + top);
    run(12, 1 / 20);
    assert.equal(idle(Fx.stats) - Fx.stats.emits, 0);
  }
});

test("wenig Partikel auf der kleinsten Stufe", () => {
  const n = {};
  for (const level of ["low", "high", "ultra"]) {
    const { Fx } = fresh(level);
    Fx.burst("blast", LAND);
    Fx.frame(1 / 60, cam);
    n[level] = Fx.count;
  }
  assert.ok(n.low < n.high * 0.65 && n.low > 25, JSON.stringify(n));
});

test("Dauerquellen: mehrere Arten je Kennung, einzeln und zusammen beendet", () => {
  const { Fx, run } = fresh();
  for (const k of ["dust", "contrail", "smoke"]) Fx.emit("u1", k, LAND);
  Fx.emit("u2", "fire", LAND);
  assert.equal(Fx.stats.emits, 4);
  Fx.emit("u1", "dust", null);
  assert.equal(Fx.stats.emits, 3);
  Fx.emit("u1", null);
  assert.equal(Fx.stats.emits, 1);
  run(2);
  assert.ok(Fx.count > 5);
  Fx.emit("u2", "fire", null);
  run(6);
  assert.equal(idle(Fx.stats), 0);
  // Fahren zieht eine Spur, Versetzen nicht
  Fx.emit("s", "wake", SEA, { size: 0.8 });
  Fx.frame(1 / 60, cam);
  Fx.emit("s", "wake", [40, 0, 5], { size: 0.8 });
  Fx.frame(1 / 60, cam);
  assert.equal(Fx.stats.flats, 0);
  for (let i = 0; i < 60; i++) {
    Fx.emit("s", "wake", [40 + i * 0.04, 0, 5], { size: 0.8 });
    Fx.frame(1 / 60, cam);
  }
  assert.ok(Fx.stats.flats > 8, "Kielwasser " + Fx.stats.flats);
});

test("Trümmer fliegen, bleiben kurz liegen und verschwinden", () => {
  for (const [at, least] of [
    [LAND, 12],
    [HULL, 6],
  ]) {
    const { Fx, run } = fresh();
    Fx.burst("blast", at);
    run(0.1);
    const n = Fx.stats.bodies;
    assert.ok(n >= least && n < 40, "Trümmer " + n);
    run(8, 1 / 30);
    assert.equal(Fx.stats.bodies, 0);
  }
});

test("ein Schornstein bleibt ein dünner Faden: wenige Partikel, die im Wind vergehen", () => {
  const { Fx, run } = fresh();
  for (let t = 0; t < 8; t += 1 / 30) {
    Fx.emit("esse", "chimney", LAND, { size: 0.55 });
    Fx.frame(1 / 30, cam);
  }
  assert.ok(Fx.count > 8 && Fx.count < 20, "Partikel " + Fx.count);
  Fx.emit("esse", null);
  run(4);
  assert.equal(idle(Fx.stats), 0);
});

test("Bodenspuren: begrenzt, nur an Land, von der Flut verwischt", () => {
  const { Fx, run } = fresh();
  Fx.mark("crater", 15, 5);
  assert.equal(Fx.stats.marks, 0);
  for (let i = 0; i < 900; i++) {
    Fx.mark(Fx.kinds.mark[i % 4], (i % 90) / 10, (i % 13) + 1, { size: 1, rot: i });
    Fx.frame(1 / 30, cam);
  }
  run(3);
  // Wer über ein Wrack fährt, drückt es platt
  for (let i = 0; i < 40; i++) {
    Fx.emit("f", "dust", [i * 0.2, 0.4, 5], { size: 0.8 });
    Fx.frame(1 / 30, cam);
  }
  Fx.emit("f", null);
  const n = Fx.stats.marks;
  assert.ok(n > 150 && n <= 320, "Spuren " + n);
  assert.ok(Fx.stats.emits <= 24, "Wracks schwelen " + Fx.stats.emits);
  run(4, 1 / 60, { water: 1 });
  assert.ok(Fx.stats.marks <= 24, "nach der Flut " + Fx.stats.marks); // nur Wracks bleiben
});

test("Blitz und Gewitter", () => {
  const { Fx, run } = fresh();
  let n = 0;
  Fx.onbolt = (x, z) => {
    assert.ok(Number.isFinite(x + z));
    n++;
  };
  Fx.bolt(5, 5);
  Fx.frame(1 / 60, cam);
  assert.equal(n, 1);
  assert.ok(Fx.flash > 0.5 && Fx.flash <= 1);
  run(3);
  assert.equal(Fx.flash, 0);
  Fx.weather("storm", 1);
  run(90, 1 / 30);
  assert.ok(n > 4 && n < 40, "Einschläge in 90 s: " + (n - 1));
  Fx.weather("clear", 0);
  run(6);
  const m = n;
  run(60, 1 / 30);
  assert.equal(n, m);
  assert.equal(idle(Fx.stats), 0);
});

test("gleicher Anfang, gleicher Ablauf", () => {
  const go = () => {
    const { Fx, run } = fresh();
    Fx.shot("rocket", [2, 1, 2], LAND);
    Fx.burst("big", LAND);
    run(0.7);
    return JSON.stringify([Fx.stats, Fx.shake]);
  };
  assert.equal(go(), go());
});

test("lange Partie wächst nicht an", () => {
  const { Fx, run } = fresh();
  const r = rng(11),
    pick = (l) => l[(r() * l.length) | 0],
    peak = {};
  let open = 0;
  Fx.weather("storm", 1);
  // 240 Züge zu je 3 s, dazwischen mal Vorspulen, mal Zeitlupe
  for (let z = 0; z < 240; z++) {
    const dt = pick([1 / 30, 1 / 30, 0.3 / 30, 14 / 60]),
      id = "u" + (z % 37),
      sea = r() < 0.5,
      x = sea ? 11 + r() * 8 : r() * 9;
    for (let i = 0; i < 3; i++) {
      open++;
      Fx.shot(pick(Fx.kinds.shot), [x - 3, 1, r() * 9], [x, sea ? 0.2 : 0.6, r() * 9], { ms: 200 + r() * 900, n: 1 }).then(() => open--);
    }
    Fx.burst(pick(Fx.kinds.burst), [x, 0.5, r() * 9], { size: 0.5 + r() });
    for (let t = 0; t < 3; t += dt) {
      if (t < 1.5) Fx.emit(id, sea ? "wake" : "dust", [x + t, sea ? 0 : 0.4, 5], { size: 0.8, yaw: 0 });
      Fx.emit("dmg" + (z % 12), "fire", [x, 0.6, 3], { size: 0.55 });
      Fx.frame(dt, cam);
    }
    Fx.emit(id, null);
    if (z > 6) Fx.emit("dmg" + ((z + 5) % 12), "fire", null);
    const s = Fx.stats;
    assert.equal(s.bad, 0);
    for (const k in s) peak[k] = Math.max(peak[k] || 0, s[k]);
  }
  assert.ok(peak.parts <= 5000 && peak.flats <= 512 && peak.marks <= 320 && peak.plan < 400 && peak.emits < 60, JSON.stringify(peak));
  for (let i = 0; i < 12; i++) Fx.emit("dmg" + i, null);
  Fx.weather("clear");
  run(12, 1 / 30);
  assert.equal(idle(Fx.stats), 0, JSON.stringify(Fx.stats));
});

// Der Umriss in BOOKS (box) ist gemessen, damit leerer Rand keine Füllrate kostet. Ändert sich eine Folge, muss er mit:
// Sonst schneidet er Rauch und Wasser sichtbar ab.
const skip = chromePath() ? false : "kein Chrome oder Edge gefunden (CHROME_PATH setzen)";
test("Bildstapel: jede Phase ist gebacken und liegt in ihrem Umriss", { skip, timeout: 60000 }, async () => {
  const srv = await serve(),
    { page, close } = await launch({ w: 640, h: 300 });
  try {
    await page.goto(srv.url + "tests/dev/fx.html?fx=blast,splash@sea&t=0.1,0.6&q=high"); // die Kante trifft der Qualm erst bei feinerer Rechnung
    await page.waitFor("window.frames_", 40000);
    const l = await page.eval(`(() => {
      const gl = GL.gl, S = Fx.stack, out = [];
      gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
      for (const k in Fx.books) {
        const B = Fx.books[k], i = B.big ? 0 : 1, N = S.n[i], d = new Uint8Array(N * N * 4), [first, n] = S.at[k],
          c = { ball: 1.42, puff: 1.42, gush: 2 }[k] || 1.71; // so weit reichen die Ecken des gezeichneten Achtecks
        for (let j = 0; j < n; j++) {
          gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, S.a[i], 0, first + j);
          gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, d);
          const w = (j / (n - 1)) * 7.999, a = (w | 0) * 3, b = B.box || Array.from({ length: 27 }, (_, q) => (q % 3 == 1 ? -1.05 : 1.05)),
            [X, Y0, Y1] = [0, 1, 2].map((q) => b[a + q] + (b[a + 3 + q] - b[a + q]) * (w % 1));
          let most = 0, lost = 0, wall = 0;
          for (let y = 0; y < N; y++)
            for (let x = 0; x < N; x++) {
              const v = d[(y * N + x) * 4 + 3], u = Math.abs((2 * x + 1) / N - 1) / X, h = Math.abs(((2 * y + 1) / N - 1 - Y0) / (Y1 - Y0) - 0.5) * 2;
              most = Math.max(most, v);
              if (Math.max(Math.abs((2 * x + 1) / N - 1), Math.abs((2 * y + 1) / N - 1)) > 0.92) wall = Math.max(wall, v);
              if (v > 24 && (u > 1.03 || h > 1.03 || u + h > c + 0.04)) lost++;
            }
          out.push([k, j, n, most, lost / N / N, wall]);
        }
      }
      return out;
    })()`);
    assert.ok(l.length > 60, "Phasen " + l.length);
    const say = (f) => l.filter(f).map(([k, j, , most, lost, wall]) => `${k} ${j}: ${most}, ${(lost * 100).toFixed(2)} %, ${wall}`);
    assert.deepEqual(say(([, j, n, most]) => j < n * 0.75 && most < 100), [], "leere Phasen");
    assert.deepEqual(say(([, , , , lost]) => lost > 0.0005), [], "ragt aus dem Umriss");
    // Qualm liegt in jeder Drehung im Bild: Staut er sich beim Backen an der Wand, sieht man eine gerade Kante
    assert.deepEqual(say(([k, , , , , wall]) => k == "puff" && wall > 60), [], "stößt an die Kachelkante");
    assert.deepEqual(page.errors, [], "Fehler in der Konsole");
  } finally {
    await close();
    srv.close();
  }
});
