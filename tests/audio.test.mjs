// Tonkern (audio.js): startet auf jeder Kontextrate, regelt, duckt, begrenzt, schweigt auf Wunsch.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launch, ROOT, serve } from "./lib/chrome.mjs";

let srv, page, close;
before(async () => {
  srv = await serve(ROOT);
  ({ page, close } = await launch({ w: 320, h: 240, args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] }));
});
after(async () => {
  await close?.();
  srv?.close();
});
/** Frische Seite mit audio.js; pre läuft vorher und kann AudioContext austauschen. */
async function fresh(pre = "1") {
  page.errors.length = 0;
  await page.goto(srv.url + "tests/dev/blank.html");
  await page.eval(pre);
  await page.eval(`new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = "../../tidewar/js/audio.js";
    s.onload = ok;
    s.onerror = no;
    document.head.append(s);
  })`);
  // Wartet sec Sekunden auf der Uhr des Kontexts
  await page.eval(`window.clock = (ctx) => async (sec) => {
    const t = ctx.currentTime + sec;
    for (let i = 0; i < 900 && ctx.currentTime < t; i++) await new Promise((r) => setTimeout(r, 10));
  }`);
}
/** Spielt 0,25 s einen Ton über Leitung und Hall, liefert { on, rate, hall, peak }. */
const probe = `(async () => {
  const D = Snd.on();
  if (!D) return { on: false };
  const an = D.ctx.createAnalyser(), b = new Float32Array((an.fftSize = 2048));
  D.out.connect(an);
  const o = D.ctx.createOscillator();
  o.frequency.value = 330;
  o.connect(D.sfx);
  o.connect(D.hall);
  o.start();
  o.stop(0.25);
  let peak = 0, tail = 0;
  // Gemessen wird an der Uhr des Kontexts: Auf einem ausgelasteten Rechner läuft er erst später an
  for (let i = 0; i < 400 && D.ctx.currentTime < 0.75; i++) {
    await new Promise((r) => setTimeout(r, 12));
    an.getFloatTimeDomainData(b);
    const p = b.reduce((m, x) => Math.max(m, Math.abs(x)), 0), t = D.ctx.currentTime;
    if (t < 0.3) peak = Math.max(peak, p);
    else if (t > 0.25 + 2048 / D.ctx.sampleRate + 0.05) tail = Math.max(tail, p);
  }
  return { on: true, rate: D.ctx.sampleRate, state: D.ctx.state, peak, tail };
})()`;
const AC = (body) => `{ const AC = window.AudioContext; window.AudioContext = class extends AC { constructor(o) { ${body} } }; }`;

test("startet mit 44,1 kHz, wenn der Browser das zulässt", async () => {
  await fresh();
  const r = await page.eval(probe);
  assert.equal(r.on, true);
  assert.equal(r.rate, 44100);
  assert.ok(r.peak > 0.05, "Ton zu leise: " + r.peak);
  assert.deepEqual(page.errors, []);
});

test("startet auch, wenn der Kontext eine eigene Rate erzwingt: 48, 96, 22,05 kHz", async () => {
  for (const hz of [48000, 96000, 22050]) {
    await fresh(AC(`super({ ...o, sampleRate: ${hz} });`));
    const r = await page.eval(probe);
    assert.equal(r.on, true, hz + " Hz: kein Ton");
    assert.equal(r.rate, hz);
    assert.ok(r.peak > 0.05, `${hz} Hz: Spitze ${r.peak}`);
    assert.ok(r.tail > 0.0004, `${hz} Hz: der Hall fehlt (${r.tail})`);
  }
});

test("startet auch, wenn der Browser die Wunschrate ablehnt; ohne Web Audio bleibt es still ohne Fehler", async () => {
  await fresh(AC(`if (o && o.sampleRate) throw new DOMException("NotSupportedError"); super(o);`));
  assert.equal((await page.eval(probe)).on, true);
  await fresh(`window.AudioContext = undefined; window.webkitAudioContext = undefined;`);
  assert.equal(await page.eval(`Snd.on()`), null);
  assert.equal(await page.eval(`(Snd.duck(), Snd.volume("music", 0.5))`), 0.5);
  assert.deepEqual(page.errors, []);
});

test("Lautstärken: begrenzt, gespeichert, wirken sofort auf das laufende Mischpult", async () => {
  await fresh(`localStorage.removeItem("tidewar-sound")`);
  const r = await page.eval(`(async () => {
    const D = Snd.on(), wait = clock(D.ctx);
    await wait(0.02);
    const a = Snd.volume("music", 7), b = Snd.volume("sfx", -3);
    Snd.volume("master", 0.5);
    await wait(0.4);
    return { a, b, music: D.bus.music.gain.value / Snd.MIX.music, sfx: D.bus.sfx.gain.value, sum: D.sum.gain.value, kept: JSON.parse(localStorage.getItem("tidewar-sound")) };
  })()`);
  assert.equal(r.a, 1);
  assert.equal(r.b, 0);
  assert.ok(Math.abs(r.music - 1) < 0.02 && r.sfx < 0.01 && Math.abs(r.sum - 0.25) < 0.02, JSON.stringify(r));
  await fresh();
  assert.deepEqual(await page.eval(`["master", "music", "sfx"].map((k) => Snd.volume(k))`), [0.5, 1, 0]);
  await page.eval(`localStorage.setItem("tidewar-sound", "{kaputt")`);
  await fresh();
  assert.equal(await page.eval(`Snd.volume("master")`), 0.85, "kaputter Speicher: Vorgaben");
  await page.eval(`localStorage.removeItem("tidewar-sound")`);
});

test("laute Effekte drücken die Musik kurz weg, danach kommt sie zurück", async () => {
  await fresh();
  const r = await page.eval(`(async () => {
    const D = Snd.on(), wait = clock(D.ctx);
    await wait(0.05);
    Snd.duck(0.4, 0.3);
    await wait(0.26);
    const low = D.duck.gain.value;
    await wait(1.7);
    return { low, back: D.duck.gain.value };
  })()`);
  assert.ok(r.low < 0.5, "duckt nicht: " + r.low);
  assert.ok(r.back > 0.93, "kommt nicht zurück: " + r.back);
});

test("Mischpult übersteuert nie, auch nicht bei zwanzig lauten Quellen zugleich", async () => {
  await fresh();
  const r = await page.eval(`(async () => {
    const b = await Snd.bounce(1.5, (D) => {
      for (let i = 0; i < 20; i++) {
        const o = D.ctx.createOscillator();
        o.type = "square";
        o.frequency.value = 60 + i * 37;
        o.connect(i % 2 ? D.sfx : D.music);
        if (i % 3 == 0) o.connect(D.hall);
        o.start(0);
      }
    });
    let peak = 0, bad = 0;
    for (let c = 0; c < 2; c++) for (const x of b.getChannelData(c)) (Number.isFinite(x) || bad++, (peak = Math.max(peak, Math.abs(x))));
    return { peak, bad };
  })()`);
  assert.equal(r.bad, 0);
  assert.ok(r.peak > 0.5 && r.peak < 1, "Spitze " + r.peak);
});

test("Regler auf null heißt still: Auch der Hall einer Gruppe folgt ihrem Regler", async () => {
  await fresh();
  const r = await page.eval(`(async () => {
    const loud = async (v) => {
      const b = await Snd.bounce(1, (D) => {
        const o = D.ctx.createOscillator();
        o.connect(D.sfx);
        o.connect(D.wet.sfx);
        o.start(0);
        o.stop(0.4);
      }, { master: 1, music: 1, sfx: v, amb: 1, ui: 1 });
      const d = b.getChannelData(0), top = (a, z) => d.slice(a * 44100, z * 44100).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
      return [top(0, 0.4), top(0.5, 1)];
    };
    const D = Snd.on(), all = await loud(1), none = await loud(0);
    for (const b of Snd.BUS) Snd.volume(b, 0);
    await clock(D.ctx)(0.5);
    const at = (f) => Snd.BUS.map((b) => f(...D.vol[b].map((n) => n.gain.value))), off = at(Math.max);
    for (const b of Snd.BUS) Snd.volume(b, 0.8);
    await clock(D.ctx)(0.5);
    return { all, none, off, on: at(Math.min) };
  })()`);
  assert.ok(r.all[0] > 0.3 && r.all[1] > 0.003, "Ton und Nachhall sind da: " + r.all);
  assert.deepEqual(r.none, [0, 0], "Regler zu: völlige Stille");
  assert.ok(Math.max(...r.off) < 0.001, "alle Wege zu: " + r.off);
  assert.ok(Math.min(...r.on) > 0.5, "alle Wege wieder offen: " + r.on);
});

test("Snd.dim rückt Geräusche samt Hall zurück, Musik nicht; gilt auch vor dem ersten Ton", async () => {
  await fresh();
  const r = await page.eval(`(async () => {
    const at = (D) => [D.dim[0].gain.value, D.dim[1].gain.value, D.duck.gain.value];
    Snd.dim(0.25);
    const D = Snd.on(), a = at(D), an = D.ctx.createAnalyser(), b = new Float32Array((an.fftSize = 4096));
    D.out.connect(an);
    const o = D.ctx.createOscillator();
    o.connect(D.sfx);
    o.start();
    const top = async () => (await clock(D.ctx)(0.3), an.getFloatTimeDomainData(b), b.reduce((m, x) => Math.max(m, Math.abs(x)), 0));
    const far = await top();
    Snd.dim(1, 0.1);
    await clock(D.ctx)(0.3);
    return { a, z: at(D), far, near: await top() };
  })()`);
  assert.deepEqual(r.a.map((x) => +x.toFixed(3)), [0.25, 0.25, 1]);
  assert.ok(Math.min(...r.z) > 0.99, "wieder ganz nah: " + r.z);
  assert.ok(r.far > 0.05 && r.near > r.far * 2, `hörbar leiser: ${r.far.toFixed(2)} gegen ${r.near.toFixed(2)}`);
});

test("stumm: kein Kontext vor der ersten Eingabe, Snd.quiet hält an und gibt wieder frei", async () => {
  await fresh();
  const r = await page.eval(`(async () => {
    const out = [Snd.live];
    Snd.quiet = true;
    out.push(Snd.on(), Snd.live);
    Snd.quiet = false;
    out.push(!!Snd.live, Snd.ctx.state);
    Snd.quiet = true;
    await new Promise((r) => setTimeout(r, 150));
    out.push(Snd.ctx.state);
    return out;
  })()`);
  assert.deepEqual([r[0], r[1], r[2], r[3], r[5]], [null, null, null, true, "suspended"]);
});
test("Fenster gewechselt: Der Ton pausiert und kommt wieder, aber nicht, wenn er abgestellt ist", async () => {
  await fresh();
  const r = await page.eval(`(async () => {
    const out = [], wait = (ms) => new Promise((r) => setTimeout(r, ms)),
      // Bis der Ton wieder läuft, vergeht unter Last bis zu einer Sekunde
      back = async () => { for (let i = 0; i < 100 && Snd.ctx.state != "running"; i++) await wait(50); };
    let hid = false;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hid });
    const go = async (h, on) => ((hid = h), document.dispatchEvent(new Event("visibilitychange")), await wait(200), on && (await back()), out.push(Snd.ctx.state));
    Snd.on();
    await back();
    await go(true);
    await go(false, 1);
    Snd.quiet = true;
    await go(true);
    await go(false);
    Snd.quiet = false;
    await back();
    out.push(Snd.ctx.state);
    return out;
  })()`);
  assert.deepEqual(r, ["suspended", "running", "suspended", "suspended", "running"]);
});

test("vorgerechnete Klänge: gleicher Schlüssel, gleicher Klang; Rauschen ist jedes Mal dasselbe", async () => {
  await fresh();
  const sum = `[...Snd.noise("pink").getChannelData(0).subarray(0, 500)].reduce((a, x) => a + Math.abs(x), 0)`;
  const a = await page.eval(sum);
  assert.equal(await page.eval(`Snd.noise("pink") === Snd.noise("pink") && Snd.room() === Snd.room() && Snd.room(2.8, 0.55, 48000) !== Snd.room()`), true);
  await fresh();
  assert.equal(await page.eval(sum), a);
  assert.ok(a > 1);
});
