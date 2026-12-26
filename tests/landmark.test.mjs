// Leuchtturm und Torhäuser im Spiel: Ein Trupp nimmt sie ein, danach brennt die Lampe und steht das Tor offen, in 3D wie
// in 2D. Und wo nichts zu verdienen ist, gibt es keinen Bauplatz.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { core } from "./lib/core.mjs";
import { chromePath, launch, serve } from "./lib/chrome.mjs";

const skip = chromePath() ? false : "kein Chrome oder Edge gefunden (CHROME_PATH setzen)";
let srv;
before(async () => (srv = skip ? null : await serve()));
after(() => srv?.close());

/**
 * Läuft in der Seite: beginnt die Karte einer Mission bei Nacht, mit einem Trupp vor dem Bau bei (c, r) und einem
 * untätigen Gegner in der Ecke, ohne Drehbuch.
 */
const SETUP = `(id, c, r) => {
  const { M, opt } = Campaign.list.find((m) => m.id == id).make({}),
    S = Sim.create({ ...M, U: [] }, { ...opt, mis: null, dawn: 10, seed: 3 }),
    put = (k, p, c, r) => S.U.push({ id: S.nid++, k, p, c, r, hp: UN[k].hp, x: 0, dig: 0, f: 0, in: null });
  put("T", 1, c, r - 1);
  put("T", 1, 0, 0);
  put("T", 2, 2, 0);
  Rules.touch(S);
  Game.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
}`;
/** Läuft in der Seite: Der Trupp zieht in den Bau. */
const TAKE = `(c, r) => {
  const t = () => Rules.tile(Game.S, c, r).o, was = t();
  Game.click(c, r - 1);
  Game.click(c, r);
  const n = Game.l.length;
  Game.end();
  return [was, n];
}`;

/** Läuft in der Seite: mittlere Farbe der n hellsten Punkte aus Bilddaten. */
const BRIGHT = `(d, n) => {
  const l = [];
  for (let i = 0; i < d.length; i += 4) l.push([d[i], d[i + 1], d[i + 2]]);
  l.sort((a, b) => b[0] + b[1] + b[2] - a[0] - a[1] - a[2]);
  return [0, 1, 2].map((i) => Math.round(l.slice(0, n).reduce((s, q) => s + q[i], 0) / n));
}`;
const sum = (a) => a.reduce((s, v) => s + v, 0);

/** Öffnet eine Prüfseite; f bekommt sie und besteht auf einer sauberen Konsole. */
async function on(url, o, f) {
  const { page, close } = await launch(o);
  try {
    await page.goto(srv.url + url);
    await f(page);
    assert.deepEqual(page.errors, [], "Fehler in der Konsole");
  } finally {
    await close();
  }
}

describe("Bauten, die auf ihren Besitzer hören", { concurrency: 2 }, () => {
  test("3D: Die Lampe brennt erst nach der Einnahme, am Torhaus wechselt Rot zu Grün", { skip, timeout: 60000 }, () =>
    on("tests/dev/play3d.html?hand=1&gfx=low&map=k1", { w: 900, h: 600 }, async (page) => {
      await page.waitFor("window.tick_", 40000);
      /** Farbe der Stelle at am Modell: vor der Einnahme, danach und wenn der Pakt den Bau zurückholt; dazu die Dauereffekte. */
      const run = (id, c, r, at) =>
        page.eval(`(async () => {
          (${SETUP})("${id}", ${c}, ${r});
          const cv = document.getElementById("c"),
            g = document.createElement("canvas").getContext("2d", { willReadFrequently: true }),
            n = 21,
            [x, z] = Hex.pos(${c}, ${r}),
            [px, py, pz] = ${JSON.stringify(at)},
            go = async (stop) => {
              for (let i = 0; i < 4000 && !stop(i); i++) {
                tick_(0.05);
                if (i % 8 == 0) await new Promise((r) => setTimeout(r));
              }
            },
            see = async () => {
              Stage.go(x, z, { ms: 0, d: 7 });
              await go((i) => i > 80);
              tick_(0.02); // Die Leinwand behält ihr Bild nur bis zum Ende dieses Zugs
              const s = Stage.toScreen(x + px, Terrain.y(${c}, ${r}, "T") + py, z + pz),
                k = cv.width / innerWidth;
              g.drawImage(cv, s[0] * k - n / 2, s[1] * k - n / 2, n, n, 0, 0, n, n);
              return { rgb: (${BRIGHT})(g.getImageData(0, 0, n, n).data, 12), fx: Fx.stats.emits };
            },
            out = [];
          await go((i) => Game.phase == "plan" && i > 20);
          out.push(await see());
          const take = (${TAKE})(${c}, ${r});
          await go(() => Game.phase == "plan");
          out.push(await see());
          const own = Rules.tile(Game.S, ${c}, ${r}).o;
          // Der Pakt holt sich den Bau zurück
          for (const V of new Set([Game.S, Game.V])) Rules.tile(V, ${c}, ${r}).o = 2;
          Terrain.sync(Game.V);
          out.push(await see());
          return { take, own, out };
        })()`);
      const L = await run("light", 13, 4, [0.2, 1.31, -0.47]);
      if (process.env.SHOT) await page.shot(process.env.SHOT + "-3d-light.png");
      assert.deepEqual([L.take, L.own], [[2, 1], 1]);
      const [a, b, c] = L.out;
      assert.ok(sum(b.rgb) > sum(a.rgb) + 200, "Lampe geht nicht an: " + JSON.stringify(L.out));
      assert.ok(sum(b.rgb) > sum(c.rgb) + 200, "Lampe geht nicht aus: " + JSON.stringify(L.out));
      assert.deepEqual([b.fx - a.fx, c.fx - a.fx], [1, 0], "Lichtkegel");
      const G = await run("slack", 18, 7, [0.47, 0.955, -0.38]);
      if (process.env.SHOT) await page.shot(process.env.SHOT + "-3d-gate.png");
      assert.deepEqual([G.take, G.own], [[2, 1], 1]);
      const red = G.out.map(({ rgb: [r, g] }) => r > g);
      assert.deepEqual(red, [true, false, true], "Meldelampen: " + JSON.stringify(G.out));
    }));

  test("2D: Die Lampe brennt erst nach der Einnahme, am Torhaus wechselt Rot zu Grün", { skip, timeout: 60000 }, () =>
    on("tests/dev/classic.html?blank=1", { w: 900, h: 600, webgl: false }, async (page) => {
      await page.waitFor("window.Lab && window.frames_ > 1", 40000);
      const run = (id, c, r, [dx, dy]) =>
        page.eval(`(async () => {
          (${SETUP})("${id}", ${c}, ${r});
          const g = document.getElementById("c").getContext("2d"),
            see = async () => {
              Classic.cam.to(${c}, ${r}, { ms: 0, zoom: 1.6 });
              await Lab.run(null, { steps: 20, dt: 0.1 });
              await Lab.settle();
              const k = Classic.cam.state().k, [x, y] = Classic.project(${c}, ${r}), n = Math.max(2, Math.round(k * 0.05)), d = g.canvas.width / innerWidth;
              return (${BRIGHT})(g.getImageData((x + ${dx} * k) * d - n / 2, (y + ${dy} * k) * d - n / 2, n, n).data, n);
            },
            out = [];
          await Lab.run(() => Game.phase == "plan");
          out.push(await see());
          const take = (${TAKE})(${c}, ${r});
          await Lab.run(() => Game.phase == "plan");
          out.push(await see());
          const own = Rules.tile(Game.S, ${c}, ${r}).o;
          for (const V of new Set([Game.S, Game.V])) Rules.tile(V, ${c}, ${r}).o = 2;
          Classic.sync(Game.V, Game.viewer);
          out.push(await see());
          return { take, own, out };
        })()`);
      // Bauten stehen im Bild 0,13 weiter nördlich als die Feldmitte
      const L = await run("light", 13, 4, [0.23, -0.89 - 0.13]);
      if (process.env.SHOT) await page.shot(process.env.SHOT + "-2d-light.png");
      const G = await run("slack", 18, 7, [0.53, -0.91 - 0.13]);
      if (process.env.SHOT) await page.shot(process.env.SHOT + "-2d-gate.png");
      assert.deepEqual([L.take, L.own, G.take, G.own], [[2, 1], 1, [2, 1], 1]);
      const warm = L.out.map(([r, , b]) => r > b + 20);
      assert.deepEqual(warm, [false, true, false], "Lampe: " + JSON.stringify(L.out));
      const [dark, lit, back] = L.out.map(sum);
      assert.ok(lit > 2.2 * Math.max(dark, back), "Das Glas ist auch ohne Licht hell: " + JSON.stringify(L.out));
      assert.deepEqual(G.out.map(([r, g]) => r > g), [true, false, true], "Meldelampen: " + JSON.stringify(G.out));
    }));
});

test("Ohne Einkommen kein Bauplatz: Torhäuser sind Ziele und keine Fabriken", () => {
  const { Game: G, Campaign, Gen, Sim, Rules, UN } = core(["mapgen", "play"], ["Game", "Gen"]),
    begin = (M, opt, f) => {
      const S = Sim.create({ ...M, U: [] }, { ...opt, mis: null, wx: 0, drops: 0 }),
        put = (k, p, c, r) => S.U.push({ id: S.nid++, k, p, c, r, hp: UN[k].hp, x: 0, dig: 0, f: 0, in: null });
      put("T", 2, S.W - 1, S.H - 1);
      f(S, put);
      Rules.touch(S);
      G.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
      assert.equal(G.phase, "plan");
    },
    { M, opt } = Campaign.list.find((m) => m.id == "slack").make({}),
    gates = [[18, 1], [18, 7], [18, 12]],
    held = (S, put) => (gates.forEach(([c, r]) => (Rules.tile(S, c, r).o = 1)), put("T", 1, 18, 7));
  begin(M, opt, held);
  for (const [c, r] of gates) {
    // Auf dem mittleren Tor steht ein Trupp: Der erste Klick wählt ihn, ein zweiter dürfte einen Bauplatz öffnen
    for (let i = 0; i < 2; i++) {
      G.click(c, r);
      assert.ok(!G.sel || !G.sel.site, `Bauplatz am Tor ${c},${r}`);
      assert.equal(!!G.build("T"), false);
    }
    G.cancel();
  }
  assert.deepEqual(G.l, []);
  // Zieht er ab, wird das Feld frei, aber nicht zur Fabrik
  G.click(18, 7);
  G.click(18, 8);
  assert.equal(G.l.length, 1);
  G.click(18, 7);
  G.click(18, 7);
  assert.ok(!G.sel || !G.sel.site);
  // Mit Geld in der Kasse lässt sich dort bauen: Es liegt am Einkommen und nicht am Aussehen
  begin(M, { ...opt, fund: [500, 0] }, held);
  G.click(18, 1);
  assert.ok(G.sel.site && G.sel.list.includes("T"));
  assert.ok(G.build("T"));
  // Leere Kasse, aber Einkommen: Die Fabrik zeigt, worauf man spart
  let F;
  begin(Gen.list.find((m) => m.id == "k1").make(), { fund: [0, 0] }, (S, put) => {
    F = S.G.find((t) => t.t == "F" && t.o == 1);
    put("T", 1, F.c, F.r + 1);
  });
  G.click(F.c, F.r);
  assert.ok(G.sel.site);
  assert.equal(G.build("T"), false);
});
