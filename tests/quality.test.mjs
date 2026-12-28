// Güte und Tempo. Zuerst die Selbsteinstellung (pace.js) mit erfundenen Geräten: Bildschirm, Grafikkarte und Prozessor werden
// nachgerechnet, Bild für Bild. Danach im echten Browser: Jede Stufe übersetzt, wechselt mitten im Spiel, gibt ihren Speicher frei
// und übersteht den Verlust der Grafikkarte.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromePath, launch, serve, sleep } from "./lib/chrome.mjs";
import { core, rng } from "./lib/core.mjs";
import { player } from "./lib/player.mjs";

const { Pace } = core(["pace"], ["Pace"]),
  L = Pace.LEVELS;

/**
 * Lässt die Selbsteinstellung secs Sekunden lang auf einem erfundenen Gerät laufen.
 *   hz Bildschirm (Zahl oder f(s)) · g ms der Grafikkarte je Stufe bei vollem Bild · j ms des Spiels, f(Sparstufe) · drv ms des
 *   Treibers, f(Sparstufe) · clock: Der Browser verrät die Zeit der Karte · load(s) Last der Karte · film(s) 1 Titel, 2 Szene ·
 *   calm(s) nichts bewegt sich · hitch alle 3 s ein Hänger von so vielen ms · other Anteil der Takte, die ein fremdes Programm
 *   stiehlt · busy ms, die das Spiel auch dann rechnet, wenn es nichts zeichnet
 * Liefert den Zustand S, die Änderungen H [s, was], die Abstände der letzten 10 s und was mitten in Szenen geschah.
 */
function run(o) {
  const { hz = 60, g = [2, 3, 5, 9], j = () => 3, drv = () => 0, busy = 0, clock = true, load = () => 1, film = () => 0, calm = () => false, hitch = 0, other = 0, own, secs = 60, start = {}, seed = 7 } = o,
    S = Pace.fresh(start),
    R = rng(seed),
    H = [],
    tail = [],
    mid = [];
  let level = S.l,
    t = 0,
    last = 0,
    js = 0, // Zeiten des letzten Bildes und wann Spiel und Karte damit fertig sind
    ready = 0,
    done = 0,
    ema = 0,
    n = 0,
    trip = 3000,
    shift = 0;
  while (t < secs * 1000) {
    const p = 1000 / (typeof hz == "function" ? hz(t / 1000) : hz);
    t += p;
    // Der Browser ruft erst wieder, wenn das Spiel fertig ist und die Karte höchstens ein Bild hinterherhängt
    if (ready > t + 0.01 || done - t > p || R() < other) continue;
    const s = t / 1000,
      idle = calm(s),
      scene = film(s);
    if (!Pace.beat(S, t, idle)) continue;
    const dt = t - last;
    last = t;
    if (!S.eye) {
      const d = scene ? S.f : S.d,
        ms = g[L.indexOf(level)] * (0.3 + 0.7 * d * d) * load(s) * (scene ? 1.6 : 1) * (S.c ? 0.93 : 1) * (0.95 + R() * 0.1);
      js = j(S.c) * (0.9 + R() * 0.2);
      if (hitch && t > trip) (js += hitch), (trip = t + 3000);
      ready = t + js;
      done = Math.max(done, ready) + Math.max(ms, drv(S.c));
      if (n++ % 4 == 0) ema += (ms - ema) * (ema ? 0.15 : 1);
    } else ready = t + (js = busy);
    if (s > secs - 10) tail.push(dt);
    if (shift) {
      // Die neue Stufe wird nebenher übersetzt
      if (t < shift) continue;
      shift = ema = 0;
      level = S.l;
      Pace.rest(S, 500);
    }
    const ch = Pace.tick(S, { dt, js, gpu: clock ? ema : 0, film: scene, calm: idle, own });
    if (!ch) continue;
    H.push([s, ch]);
    if (scene == 2) mid.push(ch);
    if (ch.flat) break;
    if (ch.l) shift = t + 1500;
    else ema = 0;
  }
  tail.sort((a, b) => a - b);
  const mean = tail.reduce((a, x) => a + x, 0) / tail.length,
    beat = tail[tail.length >> 1];
  return { S, H, mid, fps: 1000 / mean, uneven: tail.filter((x) => Math.abs(x - beat) > S.per / 2).length / tail.length, look: `${S.l} ${S.d} ${S.c}` };
}
const list = (H) => H.map(([s, c]) => s.toFixed(0) + " s " + JSON.stringify(c)).join(", ");

describe("Selbsteinstellung", () => {
  test("Ein schnelles Gerät behält alles, im gleichmäßigen Takt seines Bildschirms", () => {
    for (const [hz, g, fps] of [
      [60, [2, 3, 5, 9], 60],
      [99, [2, 3, 5, 9], 99],
      [120, [2, 3, 5, 9], 60], // 9 ms passen nicht in 8,3
      [120, [1, 2, 3, 5], 120],
      [144, [2, 3, 5, 9], 72],
      [144, [1, 1.5, 2.2, 4], 144],
      [240, [2, 3, 5, 9], 80],
      [50, [2, 3, 5, 9], 50],
    ])
      for (const clock of [true, false]) {
        const r = run({ hz, g, clock, start: { l: "ultra" }, secs: 90 });
        assert.deepEqual([r.look, r.H], ["ultra 1 0", []], `${hz} Hz, Uhr ${clock}`);
        if (clock) assert.ok(Math.abs(r.fps - fps) < 1.5, `${hz} Hz: ${r.fps.toFixed(1)} statt ${fps} Bilder je Sekunde`);
        assert.ok(r.uneven < 0.03, `${hz} Hz: ${(r.uneven * 100).toFixed(0)} % der Bilder kommen aus dem Takt`);
      }
  });

  test("Eine langsame Karte bekommt erst ein kleineres Bild, Schritt für Schritt, dann eine tiefere Stufe", () => {
    for (const clock of [true, false]) {
      const a = run({ g: [6, 9, 13, 22], clock, start: { l: "ultra" }, secs: 30 });
      assert.equal(a.look, "ultra 0.8 0", list(a.H));
      assert.ok(a.fps > 58, a.fps + " fps");
      a.H.slice(0, 2).forEach(([s, c], i) => {
        assert.ok(Math.abs(1 - (i + 1) * 0.1 - c.d) < 1e-9, "Schritte von 0,1: " + list(a.H));
        if (i) assert.ok(s - a.H[i - 1][0] > 0.99, "höchstens einer je Sekunde: " + list(a.H));
      });
      const b = run({ g: [14, 26, 45, 90], clock, start: { l: "high" }, secs: 24 });
      assert.ok(b.S.l == "mid" && b.S.d < 0.8 && b.fps > 57, `${b.look}, ${b.fps} fps, ${list(b.H)}`);
      assert.ok(b.H.length < 4, "ohne Umwege: " + list(b.H));
    }
  });

  test("Auf 99 Hz zählt der Takt des Bildschirms: lieber etwas kleiner als ungleichmäßig", () => {
    const r = run({ hz: 99, g: [3, 5, 8, 14], start: { l: "ultra" }, secs: 60 });
    assert.ok(r.S.l == "ultra" && r.fps > 97 && r.uneven < 0.03, `${r.look}, ${r.fps} fps, ${r.uneven}`);
  });

  test("Einzelne Hänger, Ladepausen, ein verdecktes Fenster und fremde Programme ändern nichts", () => {
    const quiet = { start: { l: "ultra" }, secs: 200 };
    for (const [name, o] of [
      ["alle drei Sekunden ein Hänger", { hitch: 200 }],
      ["fünf Minuten im Hintergrund", { hz: (s) => (s > 60 && s < 61 ? 1 / 300 : 60) }],
      ["Stromsparmodus", { hz: (s) => (s > 40 && s < 120 ? 30 : 60) }],
      ["von Anfang an 30 Hz", { hz: 30 }],
      ["von Anfang an 30 Hz, ohne Uhr", { hz: 30, clock: false }],
      ["ein anderes Programm stiehlt jeden zehnten Takt", { other: 0.1 }],
    ]) {
      const r = run({ ...quiet, ...o });
      assert.deepEqual([r.look, r.H], ["ultra 1 0", []], name);
    }
    // Ohne Uhr probiert es aus, was hilft, und nimmt danach alles zurück
    const r = run({ ...quiet, clock: false, other: 0.1 });
    assert.equal(r.look, "ultra 1 0", list(r.H));
    // Ladezeit zählt nicht, auch wenn sie lange dauert
    const S = Pace.fresh({ l: "ultra" });
    for (let t = 0; t < 5000; t += 150) (t % 900 == 0 && Pace.rest(S, 1000)), assert.equal(Pace.tick(S, { dt: 150, js: 140, gpu: 9 }), null);
  });

  test("Kein Hin und Her: Wechselnde Blicke, Hitze und knappe Fälle beruhigen sich", () => {
    const a = run({ g: [6, 9, 12, 21], load: (s) => ((s / 7) & 1 ? 1.6 : 1), start: { l: "high" }, secs: 900 });
    assert.ok(a.H.length < 4 && a.fps > 58, `wechselnder Blick: ${list(a.H)}`);
    const b = run({ g: [4, 6, 8, 13], load: (s) => (s > 100 && s < 300 ? 2 : 1), start: { l: "ultra" }, secs: 900 });
    assert.equal(b.look, "ultra 1 0", "abgekühlt: " + list(b.H));
    assert.ok(b.H.length < 9, "Hitze: " + list(b.H));
    // Ohne Uhr bleibt nur der Versuch. Misslingt er, dauert es bis zum nächsten doppelt so lange
    const c = run({ g: [6, 9, 13, 22], clock: false, start: { l: "ultra" }, secs: 1200 }),
      up = c.H.filter(([s, x], i) => i > 1 && x.d == 0.9).map(([s]) => s);
    assert.ok(c.fps > 58 && up.length > 2 && up.length < 7, list(c.H));
    up.slice(1).forEach((s, i) => i && assert.ok(s - up[i] > (up[i] - up[i - 1]) * 1.6, "Pausen wachsen: " + up.map(Math.round)));
  });

  test("Läuft es lange mit viel Luft, kommt die Güte zurück, eine Stufe nach der anderen", () => {
    const a = run({ start: { l: "low", d: 0.6 }, secs: 150 });
    assert.equal(a.look, "ultra 1 0", list(a.H));
    assert.deepEqual(a.H.filter(([, c]) => c.l).map(([, c]) => c.l), ["mid", "high", "ultra"]);
    const b = run({ clock: false, start: { l: "mid" }, secs: 200 });
    assert.equal(b.look, "ultra 1 0", "ohne Uhr: " + list(b.H));
    const c = run({ start: { l: "mid", top: "high" }, secs: 150 });
    assert.equal(c.look, "high 1 0", "nicht über das hinaus, was der Speicher trägt");
  });

  test("Eine kurze Überlastung wirkt nicht minutenlang nach", () => {
    for (const hz of [60, 144]) {
      const r = run({ hz, g: [2, 3, 4, 7], load: (s) => (s < 12 ? 8 : 1), start: { l: "ultra" }, secs: 100 });
      assert.equal(r.look, "ultra 1 0", `${hz} Hz: ` + list(r.H));
      assert.ok(r.H.length < 9, `${hz} Hz, in wenigen Schritten: ` + list(r.H));
    }
  });

  test("Bremst der Prozessor, fallen Schatten und Beiwerk weg, nicht die Bildgröße", () => {
    const j = (c) => [26, 17, 12][c],
      a = run({ j, start: { l: "high" }, secs: 60 });
    assert.equal(a.look, "high 1 2", list(a.H));
    assert.ok(a.H.every(([, c]) => !c.d && !c.l) && a.fps > 58, list(a.H));
    for (const o of [{ j }, { drv: (c) => [28, 20, 13][c], clock: true }]) {
      const b = run({ clock: false, ...o, start: { l: "high" }, secs: 24 });
      assert.equal(b.look, "high 1 2", "ohne Uhr herausgefunden: " + list(b.H));
    }
    // Auch wenn es schon ohne Bild zu lange rechnet, hält es den Bildschirm nicht für langsam
    const b = run({ j, busy: 24, start: { l: "high" }, secs: 60 });
    assert.ok(b.S.c == 2 && b.S.per < 17, `${b.look}, Takt ${b.S.per}`);
  });

  test("Mitten in einer Kampfszene ändert sich nichts, erst danach", () => {
    const film = (s) => (s % 20 > 15 ? 2 : 0);
    for (const clock of [true, false]) {
      const r = run({ g: [8, 11, 15, 28], clock, film, start: { l: "high" }, secs: 200 });
      assert.deepEqual(r.mid, [], "mittendrin");
      assert.ok(r.S.f < 0.8 && r.S.l == "high", `Szenen werden kleiner gezeichnet als die Karte: ${r.S.f}, ${list(r.H)}`);
    }
    const S = Pace.fresh({ l: "high" });
    let o = null;
    const go = (n, m) => { for (let i = 0; i < n; i++) o = Pace.tick(S, { dt: 40, js: 3, gpu: 38, ...m }) || o; };
    go(80, { film: 2 });
    assert.equal(o, null);
    go(1, { film: 2, cut: true });
    assert.ok(o && o.f < 1, "im Vorspann verdeckt ein Schnitt den Wechsel: " + JSON.stringify(o));
  });

  test("Selbst gewählte Güte bleibt; nur der Takt wird gleichmäßig", () => {
    const r = run({ g: [6, 9, 14, 25], own: true, start: { l: "ultra" }, secs: 60 });
    assert.deepEqual([r.look, r.H], ["ultra 1 0", []]);
    assert.ok(Math.abs(r.fps - 30) < 1 && r.uneven < 0.03, `${r.fps} fps, ${r.uneven}`);
  });

  test("In Ruhe genügen gut 30 Bilder je Sekunde, gleichmäßig, und die erste Regung weckt sofort", () => {
    for (const hz of [60, 75, 90, 99, 120, 144, 165, 240]) {
      const r = run({ hz, calm: () => true, start: { l: "ultra" }, secs: 30 });
      assert.ok(r.fps > 29 && r.fps < 42 && r.uneven < 0.01, `${hz} Hz: ${r.fps.toFixed(1)} fps, uneben ${r.uneven}`);
      const S = Pace.fresh({ per: 1000 / hz });
      let t = 0;
      for (let i = 0; i < 200; i++) Pace.beat(S, (t += 1000 / hz), true);
      while (Pace.beat(S, (t += 1000 / hz), true));
      assert.ok(Pace.beat(S, t + 1000 / hz, false), hz + " Hz: wach beim nächsten Takt");
    }
    // Karte und Prozessor takten dabei herunter. Was dann länger dauert, sagt nichts
    const r = run({ g: [15, 20, 30, 40], calm: () => true, start: { l: "ultra" }, secs: 60 });
    assert.deepEqual(r.H, []);
  });

  test("Was gar nicht geht, bekommt die flache Karte, aber erst, wenn nichts mehr hilft", () => {
    // auch dann, wenn niemand etwas anrührt
    for (const o of [{}, { film: () => 1 }, { calm: () => true }])
      for (const clock of [true, false]) {
        const r = run({ g: [150, 200, 300, 500], clock, ...o, start: { l: "mid" }, secs: 60 }),
          [s, c] = r.H.at(-1);
        assert.ok(c.flat && s < 30, list(r.H));
        assert.ok(r.S.l == "low" && (o.film ? r.S.f : r.S.d) == 0.6, r.look);
      }
    const r = run({ g: [60, 90, 150, 300], start: { l: "mid" }, secs: 60 });
    assert.ok(!r.H.some(([, c]) => c.flat) && Math.abs(r.fps - 30) < 1, `gut 25 Bilder sind noch kein Grund: ${r.fps}, ${list(r.H)}`);
  });

  test("Dreihundert zufällige Geräte laufen flüssig und kommen zur Ruhe", () => {
    const R = rng(99);
    let slow = 0,
      restless = 0;
    for (let k = 0; k < 300; k++) {
      const p = 0.5 * 40 ** R(),
        g = [2.4, 3.3, 5, 9].map((x) => x * p * (0.8 + R() * 0.4)),
        j0 = 2 + 10 * R() ** 2,
        r = run({ g, j: (c) => j0 * [1, 0.75, 0.6][c], hz: [60, 60, 60, 90, 99, 120, 144][(R() * 7) | 0], clock: R() < 0.6, start: { l: L[(R() * 4) | 0] }, secs: 150, seed: k + 1 }),
        // Mehr als das kleinste Bild der kleinsten Stufe hergibt, kann niemand verlangen
        can = g[0] * 0.55 < 14;
      if (can && r.fps < 54) slow++;
      if (r.H.filter(([s]) => s > 90).length > 5) restless++;
    }
    assert.ok(slow <= 4 && restless <= 4, `${slow} ruckeln, ${restless} finden keine Ruhe`);
  });

  test("Ein gespeicherter Stand gilt, Unsinn darin nicht", () => {
    const s = (o) => (({ l, d, f, c, top }) => [l, d, f, c, top])(Pace.fresh(o));
    assert.deepEqual(s({ l: "mid", d: 0.8, f: 0.7, c: 1, top: "high" }), ["mid", 0.8, 0.7, 1, "high"]);
    assert.deepEqual(s({ l: "mid", d: 0.7, f: 1 }), ["mid", 0.7, 0.7, 0, "ultra"], "Szenen nie größer als die Karte");
    assert.deepEqual(s({ l: "super", d: -3, f: "x", c: 9, top: 0 }), ["high", 1, 1, 0, "ultra"]);
    assert.deepEqual(s({ l: "__proto__", d: NaN, f: null, c: "1" }), ["high", 1, 1, 0, "ultra"]);
    assert.deepEqual(s(), ["high", 1, 1, 0, "ultra"]);
    const r = run({ g: [6, 9, 13, 22], start: { l: "ultra", d: 0.8, f: 0.8 }, secs: 60 });
    assert.deepEqual(r.H, [], "Was sich bewährt hat, bleibt beim nächsten Mal von Anfang an");
  });

  test("Der Anfang passt zur Grafikkarte: im Zweifel eine Stufe zu tief", () => {
    // Bildpunkte je Stufe wie GL.dots auf einem gewöhnlichen Bildschirm
    const px = (w, h, dpr) => [1.3e6, 2.6e6, 5.2e6, 8.4e6].map((max, i) => w * h * Math.max(0.6, Math.min(dpr, i ? 2 : 1, Math.sqrt(max / (w * h)))) ** 2),
      at = (card, w = 1920, h = 1080, dpr = 1, o = {}) => Pace.guess({ card, px: px(w, h, dpr), dpr, mem: 8, cores: 8, ...o }).l,
      win = (s) => `ANGLE (${s} Direct3D11 vs_5_0 ps_5_0, D3D11)`,
      mac = (s) => `ANGLE (Apple, ANGLE Metal Renderer: ${s}, Unspecified Version)`,
      phone = { touch: true };
    for (const [card, want, ...o] of [
      [win("NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786)"), "ultra"],
      [win("NVIDIA, NVIDIA GeForce RTX 5090 (0x00002B85)"), "ultra", 3840, 2160],
      [win("AMD, AMD Radeon RX 6800 XT (0x000073BF)"), "ultra"],
      [win("NVIDIA, NVIDIA GeForce RTX 3060 (0x00002503)"), "high"],
      [win("NVIDIA, NVIDIA GeForce GTX 1060 6GB (0x00001C03)"), "mid"],
      [win("Intel, Intel(R) UHD Graphics 620 (0x00005917)"), "low"],
      [win("Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6)"), "low"],
      [win("Microsoft, Microsoft Basic Render Driver (0x0000008C)"), "low"],
      ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)", "low"],
      ["llvmpipe (LLVM 15.0.7, 256 bits)", "low"],
      [mac("Apple M1"), "mid", 1440, 900, 2],
      [mac("Apple M3 Max"), "high", 1728, 1117, 2],
      ["Apple GPU", "mid", 390, 844, 3, phone],
      ["Adreno (TM) 740", "mid", 412, 915, 2.6, phone],
      ["Adreno (TM) 610", "low", 393, 851, 2.75, phone],
      ["Mali-G52", "low", 393, 851, 2.75, phone],
      // Wenig Speicher oder Kerne ziehen auch eine starke Karte hinunter
      [win("NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786)"), "low", 1920, 1080, 1, { mem: 2 }],
      [win("NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786)"), "mid", 1920, 1080, 1, { cores: 2 }],
    ])
      assert.equal(at(card, ...o), want, card);
    // Unbekannte und namenlose Karten beginnen in der Mitte, niemals oben
    for (const c of ["", "Zufall 9000", "WebKit WebGL"]) assert.ok(["mid", "high"].includes(at(c)), c);
    for (const l of L) assert.ok(Pace.might(l) >= 0);
  });
});

// ---------- Im Browser ----------
const skip = chromePath() ? false : "kein Chrome oder Edge gefunden (CHROME_PATH setzen)";

/** Läuft vor den Skripten der Seite: sammelt, was der Übersetzer zu sagen hat, und zählt, was auf der Grafikkarte liegt. */
const LEDGER = `{
  const G = WebGL2RenderingContext.prototype;
  window.SAID = [];
  window.HELD = {};
  window.BYTES = 0;
  const size = new WeakMap(), bound = {}, hook = (n, f) => { const g = G[n]; G[n] = function (...a) { return f.call(this, g, a); }; };
  for (const k of ["Texture", "Buffer", "Framebuffer", "Renderbuffer", "VertexArray", "Program", "Shader"]) {
    HELD[k] = 0;
    hook("create" + k, function (g, a) { const o = g.apply(this, a); if (o) HELD[k]++, size.set(o, 0); return o; });
    hook("delete" + k, function (g, a) {
      const o = a[0], l = o && (k == "Shader" ? this.getShaderInfoLog(o) : k == "Program" ? this.getProgramInfoLog(o) : "");
      if (l && l.replace(/\\0/g, "").trim()) SAID.push(l.slice(0, 300));
      if (o && size.has(o)) HELD[k]--, BYTES -= size.get(o), size.delete(o);
      return g.apply(this, a);
    });
  }
  const put = (o, n) => { if (o && size.has(o)) BYTES += n - size.get(o), size.set(o, n); }, PX = { 0x8058: 4, 0x881a: 8, 0x8c3a: 4, 0x8229: 1, 0x822b: 2, 0x822d: 2, 0x822f: 4, 0x81a6: 4, 0x8cac: 4, 0x81a5: 2 };
  hook("bindRenderbuffer", function (g, a) { bound.rb = a[1]; return g.apply(this, a); });
  hook("bindBuffer", function (g, a) { bound[a[0]] = a[1]; return g.apply(this, a); });
  hook("bufferData", function (g, a) { put(bound[a[0]], a[1]?.byteLength ?? a[1]); return g.apply(this, a); });
  hook("renderbufferStorageMultisample", function (g, a) { put(bound.rb, Math.max(1, a[1]) * (PX[a[2]] || 4) * a[3] * a[4]); return g.apply(this, a); });
  const NOW = { 0x0de1: 0x8069, 0x8513: 0x8514, 0x806f: 0x806a, 0x8c1a: 0x8c1d };
  hook("texStorage2D", function (g, a) { put(this.getParameter(NOW[a[0]]), (PX[a[2]] || 4) * a[3] * a[4] * (a[1] > 1 ? 4 / 3 : 1) * (a[0] == 0x8513 ? 6 : 1)); return g.apply(this, a); });
  hook("texStorage3D", function (g, a) { put(this.getParameter(NOW[a[0]]), (PX[a[2]] || 4) * a[3] * a[4] * a[5] * (a[1] > 1 ? 4 / 3 : 1)); return g.apply(this, a); });
}`;
/** Karte mit Einheiten, von Hand getaktet. see(): Helligkeit und Streuung des nächsten Bildes und Fehler von WebGL. */
const TABLE = `
  window.see = (n = 3) => {
    for (let i = 0; i < n; i++) tick_(0.05);
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = 64; c.height = 40;
    g.drawImage(document.querySelector("#c"), 0, 0, 64, 40);
    const d = g.getImageData(0, 0, 64, 40).data, l = [];
    for (let i = 0; i < d.length; i += 4) l.push((d[i] + d[i + 1] + d[i + 2]) / 3);
    const m = l.reduce((a, b) => a + b) / l.length, s = Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / l.length);
    return { ok: m > 20 && s > 8, m, s, gl: GL.gl.getError(), level: GL.level };
  };
  // Was verlangt ein Programm über das hinaus, was WebGL2 jedem Gerät verspricht? Starke Karten übersetzen es klaglos, Handys nicht
  const SAMPLER = [0x8b5e, 0x8b5f, 0x8b60, 0x8b62, 0x8dc1, 0x8dc4, 0x8dc5, 0x8dca, 0x8dcb, 0x8dcc, 0x8dcf, 0x8dd2, 0x8dd3, 0x8dd4, 0x8dd7];
  window.greedy = (p, id) => {
    const g = GL.gl, U = [...Array(g.getProgramParameter(id, g.ACTIVE_UNIFORMS)).keys()], block = g.getActiveUniforms(id, U, g.UNIFORM_BLOCK_INDEX);
    let tex = 0, uni = 0, out = 0;
    for (const i of U) {
      const u = g.getActiveUniform(id, i);
      if (SAMPLER.includes(u.type)) tex += u.size;
      else if (block[i] < 0) uni += u.size * ({ [g.FLOAT_MAT3]: 3, [g.FLOAT_MAT4]: 4 }[u.type] || 1);
    }
    for (const [, t, n] of p.vs.matchAll(/^\\s*(?:flat )?out (\\w+) ([^;]+);/gm)) out += n.split(",").length * ({ mat3: 3, mat4: 4 }[t] || 1);
    return [[tex, 16, "Texturen"], [uni, 224, "Uniforms"], [out, 15, "Übergaben"], [g.getProgramParameter(id, g.ACTIVE_ATTRIBUTES), 16, "Attribute"]]
      .filter(([n, max]) => n > max).map(([n, max, what]) => p.name + " braucht " + n + " " + what + ", sicher sind " + max);
  }; 0`;

describe("Gütestufen", { skip, concurrency: 3 }, () => {
  let srv;
  before(async () => (srv = await serve()));
  after(() => srv?.close());
  /** Eigener Browser je Test; besteht auf einer sauberen Konsole. */
  const table = (name, f, pre = "") =>
    test(name, { timeout: 90000 }, async () => {
      const { page, close } = await launch({ w: 640, h: 400 });
      try {
        await page.before(LEDGER + pre);
        await page.goto(srv.url + "tests/dev/play3d.html?hand=1&gfx=low&map=k1");
        await page.waitFor("window.tick_", 40000);
        await page.eval(TABLE);
        await f(page);
        assert.deepEqual(page.errors, [], "Fehler in der Konsole");
      } finally {
        await close();
      }
    });
  const fine = (r, what) => assert.ok(r.ok && !r.gl, `${what}: ${JSON.stringify(r)}`);

  table("Jede Stufe übersetzt alle Programme ohne Fehler und Warnung und zeigt ein Bild", async (page) => {
    for (const l of L) {
      const r = await page.eval(`(async () => {
        const t = performance.now();
        await GL.shift("${l}");
        const ms = performance.now() - t, tier = GL.LV["${l}"].tier;
        // Was beim Tiefendurchlauf fehlt, kommt in dieser Stufe nicht vor
        const all = GL.progs.filter((p) => !p.z || GL.q.pre), miss = all.filter((p) => !p.v[tier] || !p.v[tier].u).map((p) => p.name);
        for (const p of all) { const s = GL.gl.getProgramInfoLog(p.v[tier].id); if (s) SAID.push(p.name + ": " + s); SAID.push(...greedy(p, p.v[tier].id)); }
        // Drei Hinweise zählen nicht: An einem vorzeitigen return stört sich nur Direct3D, und zu Unrecht (X4000 mit f_…, der
        // Funktion selbst). v[i] in einer Schleife mit festem Ende rollt der Treiber aus. Und die Schattenkarte, in Schleifen
        // gelesen (X3595), hat keine kleineren Stufen, zwischen denen die Steigung wählen müsste
        const said = SAID.splice(0).join("\\n").split("\\n").filter((s) => s.trim() && !/X4000.*\\(f_\\w+\\)|Performance: dynamic index|X3595/.test(s));
        return { ...see(), n: all.length, miss, said, ms };
      })()`);
      fine(r, l);
      assert.ok(r.level == l && r.n > 20, JSON.stringify(r));
      assert.deepEqual([r.miss, r.said], [[], []], l);
    }
  });

  // Handys können oft weniger als jeder Rechner. Was fehlt, muss ein anderes Format ersetzen
  for (const [chip, no] of [
    ["ohne Zwischenbilder heller als Weiß", "EXT_color_buffer_float EXT_color_buffer_half_float OES_texture_float_linear EXT_texture_filter_anisotropic KHR_parallel_shader_compile"],
    ["nur mit halber Genauigkeit", "EXT_color_buffer_float OES_texture_float_linear"],
  ])
    table(
      `Schwacher Grafikchip, ${chip}: Jede Stufe zeigt ihr Bild`,
      async (page) => {
        for (const l of L) {
          fine(await page.eval(`(async () => { await GL.shift("${l}"); return see(); })()`), l);
          await page.eval("Mats.ready(); 0");
          fine(await page.eval("see()"), l + " mit fertigen Werkstoffen");
        }
      },
      `{ const P = WebGL2RenderingContext.prototype, f = P.getExtension; P.getExtension = function (n) { return "${no}".split(" ").includes(n) ? null : f.call(this, n); }; }`,
    );

  table("Zwanzig Wechsel lassen nichts auf der Grafikkarte liegen", async (page) => {
    const seen = {};
    for (let i = 0; i < 20; i++) {
      const l = L[[0, 2, 1, 3][i % 4]],
        r = await page.eval(`(async () => { await GL.shift("${l}"); GL.trim(); Mats.ready(); const a = see(8); return { ...a, held: { ...HELD }, mb: +(BYTES / 1e6).toFixed(1) }; })()`);
      fine(r, l);
      // Die erste Runde legt noch manches an, das für alle Stufen gilt
      if (i >= 4 && i < 8) seen[l] = r;
      if (i >= 8) assert.deepEqual([r.held, r.mb], [seen[l].held, seen[l].mb], `Wechsel ${i} nach ${l}`);
    }
  });

  table("Nach einem Wechsel stehen auch die Einheiten in der Feinheit der neuen Stufe, hin und zurück", async (page) => {
    const n = {};
    for (const l of ["low", "high", "ultra", "high", "low"]) {
      const r = await page.eval(`(async () => {
        await GL.shift("${l}");
        View.load(Game.V, Game.viewer);
        const l = [...View.units.values()].filter((f) => f.q);
        return { ...see(), units: l.length, n: l.reduce((s, f) => s + f.q.b.reduce((a, b) => a + (b ? b.m.n : 0), 0), 0) };
      })()`);
      fine(r, l);
      assert.ok(r.units > 1, JSON.stringify(r));
      if (n[l]) assert.equal(r.n, n[l], l + " noch einmal: dieselben Modelle");
      n[l] = r.n;
    }
    assert.ok(n.high > n.low * 1.2 && n.ultra >= n.high, JSON.stringify(n));
  });

  table("Verliert der Browser die Grafikkarte, steht das Bild in jeder Stufe wieder da", async (page) => {
    for (const l of L) {
      const r = await page.eval(`(async () => {
        await GL.shift("${l}");
        const a = see(), x = GL.gl.getExtension("WEBGL_lose_context"), wait = (f) => new Promise((ok) => { const go = () => (f() ? ok() : setTimeout(go, 20)); go(); });
        x.loseContext();
        await wait(() => GL.lost);
        tick_(0.05); // ohne Karte zeichnet niemand, es darf nur nichts abstürzen
        x.restoreContext();
        await wait(() => !GL.lost);
        await GL.warm();
        Mats.ready();
        return [a, see()];
      })()`);
      fine(r[0], l + " vorher");
      fine(r[1], l + " nachher");
      assert.ok(Math.abs(r[0].m - r[1].m) < 12, `${l}: ${r[0].m.toFixed(0)} und ${r[1].m.toFixed(0)}`);
    }
  });

  /** Das ganze Spiel. */
  const game = (name, f) =>
    test(name, { timeout: 120000 }, async () => {
      const { page, close } = await launch({ w: 900, h: 600 });
      try {
        await f(player(page, srv.url + "tidewar/index.html"));
        assert.deepEqual(page.errors, [], "Fehler in der Konsole");
      } finally {
        await close();
      }
    });
  const good = async (P, what) => {
    const [m, s] = await P.bright();
    assert.ok(m > 12 && s > 6, `${what}: Helligkeit ${m.toFixed(0)}, Streuung ${s.toFixed(0)}`);
    assert.equal(await P.eval("GL.gl.getError()"), 0, what);
  };

  game("Einstellungen: Güte mitten in der Runde wechseln, Filmeffekte, Bildrate", async (P) => {
    await P.open("quick=k1");
    await P.eval(`Save.set("gfx", "low"); 0`);
    await P.until(`GL.level == "low"`, 20000);
    await P.eval("Game.advise(1); Game.end(); 0");
    await P.until(`Game.phase == "play"`, 8000);
    for (const l of ["high", "mid", "ultra"]) {
      await P.eval(`Save.set("gfx", "${l}"); 0`);
      await P.until(`GL.level == "${l}"`, 30000);
      await good(P, l + " im Gefecht");
    }
    assert.deepEqual(await P.eval("[GL.dyn, GL.less, App.look().name]"), [1, 0, "Ultra"], "selbst gewählt: volles Bild");
    await P.eval("Game.skip(2); 0");
    await P.plan();
    await good(P, "nächste Runde");
    // Filmeffekte und Bildrate
    assert.deepEqual(await P.eval(`(() => { const o = [!Post.plain, rate.hidden]; Save.set("lens", false); Save.set("fps", true); return [...o, !Post.plain, rate.hidden]; })()`), [true, true, false, false]);
    await P.until(`/^\\d+ fps.* Ultra$/.test(rate.textContent)`, 5000);
    await P.eval(`Save.set("gfx", "auto"); Menu.open("settings"); 0`);
    await P.until(`/^Right now: (Low|Medium|High|Ultra)/.test(document.querySelector("[data-now]")?.textContent)`, 20000);
  });

  game("Ruckelt es, stellt sich das Spiel um, merkt es sich und fängt beim nächsten Mal so an", async (P) => {
    // Eine erfundene Karte: Sie bremst jedes Bild, das wirklich gezeichnet wird, und ihre Stoppuhr sagt, wie sehr
    const weak = `{
      const ms = () => ({ low: 9, mid: 20, high: 34, ultra: 60 })[GL.level] * (0.3 + 0.7 * GL.dyn ** 2);
      Object.defineProperty(GL, "gpu", { get: ms });
      const f = Tags.draw;
      Tags.draw = (...a) => { const t = performance.now(); f(...a); while (!GL.blind && performance.now() - t < ms() * 0.9); };
      clearInterval(window.stir_);
      window.stir_ = setInterval(() => dispatchEvent(new PointerEvent("pointermove")), 300);
      0;
    }`;
    await P.open("quick=k1");
    await P.eval(`Save.prof.tune = {}; Save.set("gfx", "high"); 0`);
    await P.until(`GL.level == "high"`, 30000);
    await P.eval(weak);
    await P.eval(`Save.prof.tune[GL.card] = { l: "high", d: 1, f: 1, c: 0, px: 1e9, at: 1 }; Save.set("gfx", "auto"); 0`);
    await P.until(`GL.level != "high" || GL.dyn < 0.95`, 15000);
    await P.until(`GL.level == "mid" || GL.level == "low"`, 40000);
    await good(P, "nach dem Umstellen");
    await sleep(2500);
    const r = await P.eval(`(() => { dispatchEvent(new Event("pagehide")); const o = App.look(), t = Save.prof.tune[GL.card]; return { o, t }; })()`);
    assert.equal(r.t.l, r.o.level, JSON.stringify(r));
    // Neuer Besuch: gleich mit der gefundenen Stufe
    await P.open("quick=k1", { keep: true });
    assert.equal(await P.eval("GL.level"), r.t.l);
  });

  game("Ruht die Karte, zeichnet das Spiel seltener, und eine Bewegung weckt es sofort", async (P) => {
    await P.open("quick=k1");
    await P.eval(`Save.set("gfx", "low"); 0`);
    await P.until(`GL.level == "low" && !Tween.n`, 20000);
    const rate = (stir) =>
      P.eval(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms)), beat = ${stir} && setInterval(() => dispatchEvent(new PointerEvent("pointermove")), 200);
        await wait(${stir} ? 600 : 4200);
        const n = frames_, t = performance.now();
        await wait(1500);
        clearInterval(beat);
        return ((frames_ - n) * 1000) / (performance.now() - t);
      })()`);
    const busy = await rate(true),
      rest = await rate(false);
    // Auf einem überlasteten Rechner sagt der Vergleich nichts
    if (busy > 50) assert.ok(rest < 46 && rest > 20, `${busy.toFixed(0)} und ${rest.toFixed(0)} Bilder je Sekunde`);
    const ms = await P.eval(`(async () => { const n = frames_, t = performance.now(); dispatchEvent(new PointerEvent("pointermove")); while (frames_ == n) await new Promise((r) => requestAnimationFrame(r)); return performance.now() - t; })()`);
    if (busy > 50) assert.ok(ms < 60, ms + " ms bis zum nächsten Bild");
  });
});
