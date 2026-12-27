// Prüft die Filmmusik (score.js). Hören kann ein Test nicht, also wird gerechnet und gemessen: die Noten jedes Stücks
// (Leiter, Tonumfang, Lücken, Leitmotiv), der Klang (Pegel, Übersteuerung, Bandverteilung, gemessene Tonhöhen) und der
// Live-Betrieb (taktgenaue Wechsel, Stimmungsschichten, Akzente, zehn Minuten ohne Stimmenleck).
// Zwei Browser rechnen nebeneinander: einer misst Klang, der andere Noten und Live-Betrieb.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { launch, serve } from "./lib/chrome.mjs";

const CUES = ["title", "film", "camp", "brief", "plan", "battle", "night", "storm", "levi", "siege", "win", "lose"],
  STINGS = ["round", "attack", "move", "capture", "lost", "kill", "power", "tide", "omen", "siege", "medal"],
  IDS = [...CUES.filter((c) => c != "plan" && c != "battle"), "plan1", "plan2", "battle1", "battle2"];

// ---------- Werkzeug, läuft in der Seite ----------
function tools() {
  const lufs = (x) => -0.691 + 10 * Math.log10(x + 1e-12);
  /** Energie nach Gehör (K-Kurve) in Schritten von 0,1 s */
  function energy(d, sr) {
    const a = Math.tan((Math.PI * 1681.97) / sr),
      b = Math.tan((Math.PI * 38.135) / sr),
      n = 1 + a / 0.7072 + a * a,
      m = 1 + b / 0.5003 + b * b,
      p0 = (1.5849 + (1.2587 * a) / 0.7072 + a * a) / n,
      p1 = (2 * (a * a - 1.5849)) / n,
      p2 = (1.5849 - (1.2587 * a) / 0.7072 + a * a) / n,
      p3 = (2 * (a * a - 1)) / n,
      p4 = (1 - a / 0.7072 + a * a) / n,
      q1 = (2 * (b * b - 1)) / m,
      q2 = (1 - b / 0.5003 + b * b) / m,
      w = sr / 10,
      e = new Float32Array(Math.floor(d.length / w));
    let x1 = 0,
      x2 = 0,
      y1 = 0,
      y2 = 0,
      z1 = 0,
      z2 = 0;
    for (let i = 0; i < e.length * w; i++) {
      const y = p0 * d[i] + p1 * x1 + p2 * x2 - p3 * y1 - p4 * y2,
        z = y - 2 * y1 + y2 - q1 * z1 - q2 * z2;
      x2 = x1;
      x1 = d[i];
      y2 = y1;
      y1 = y;
      z2 = z1;
      z1 = z;
      e[(i / w) | 0] += (z * z) / w;
    }
    return e;
  }
  /** Lautheit in LUFS über n Zehntelsekunden, alle s Zehntel ein Wert */
  function loud(b, n, s) {
    const L = energy(b.getChannelData(0), b.sampleRate),
      R = energy(b.getChannelData(1), b.sampleRate),
      out = [];
    for (let i = 0; i + n <= L.length; i += s) {
      let x = 0;
      for (let k = i; k < i + n; k++) x += L[k] + R[k];
      out.push(+lufs(x / n).toFixed(1));
    }
    return out;
  }
  /** Stärke der Frequenz f in d zwischen t0 und t1 (Goertzel mit Hann-Fenster) */
  function tone(d, sr, f, t0, t1) {
    const a = Math.round(t0 * sr),
      n = Math.round((t1 - t0) * sr),
      w = (2 * Math.PI * f) / sr,
      k = 2 * Math.cos(w);
    let s1 = 0,
      s2 = 0;
    for (let i = 0; i < n; i++) {
      const s = d[a + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)) + k * s1 - s2;
      s2 = s1;
      s1 = s;
    }
    return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2)) / n;
  }
  function peak(b) {
    let p = 0,
      bad = 0;
    for (let c = 0; c < b.numberOfChannels; c++)
      for (const x of b.getChannelData(c)) {
        if (!Number.isFinite(x)) bad++;
        else if (Math.abs(x) > p) p = Math.abs(x);
      }
    return { p, bad };
  }
  window.T = { lufs, loud, tone, peak };
}

// ---------- Klang ----------
/** Rechnet Ausschnitte aller Stücke: den lautesten und den leisesten Abschnitt (nach Partitur), je 7 s */
async function sound(ids) {
  await Score.ready();
  const { PIECES, outline, comp, stage } = Score.lab,
    jobs = [];
  for (const id of ids) {
    const P = PIECES[id],
      O = outline(P),
      // Die Partitur nennt je Abschnitt die Dynamik; der Pegelausgleich g ist ihr genaues Gegenstück
      mark = (s) => comp(P, s.id).g / (id.startsWith("plan") ? 1 : comp(P, s.id).dyn(s.n * 0.7)),
      l = O.l.filter((s) => s.t > 0 && s.t + 7 < O.end).sort((a, b) => mark(a) - mark(b));
    jobs.push([id, "laut", l[0]], [id, "leise", l[l.length - 1]]);
  }
  const out = {},
    t0 = performance.now(),
    one = async ([id, kind, s]) => {
      const pre = Math.min(3, s.t);
      let D0;
      const b = await Snd.bounce(7 + pre, (D) => Score.fill((D0 = D), id, s.t - pre, s.t + 7, {}, 0)),
        l = T.loud(b, 10, 5).slice(pre * 2),
        q = T.loud(b, 70, 1).at(-1),
        { p, bad } = T.peak(b),
        d = b.getChannelData(0).map((x, i) => x + b.getChannelData(1)[i]),
        band = (f0, f1) => {
          let e = 0;
          for (let t = pre; t + 0.2 < pre + 7; t += 0.7)
            for (let f = f0; f < f1; f *= 1.03) e += T.tone(d, b.sampleRate, f, t, t + 0.1) ** 2 * f;
          return e;
        },
        sum = band(30, 12000),
        db = (x) => +(10 * Math.log10(x / sum + 1e-9)).toFixed(1);
      (out[id] ||= {})[kind] = {
        sec: s.id,
        lufs: q,
        low: Math.min(...l),
        peak: +p.toFixed(3),
        bad,
        voices: stage(D0).peak,
        deep: db(band(30, 90)),
        mid: db(band(250, 2500)),
        high: db(band(6000, 12000)),
      };
    };
  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await one(jobs.shift()); }));
  return { out, ms: performance.now() - t0 };
}
/** Leitmotiv im Klang: Tonhöhe der langen Hornnoten im Titel */
async function horn() {
  await Score.ready();
  const A = Score.lab.outline(Score.lab.PIECES.title).l.find((s) => s.id == "A").t,
    N = Score.notes("title", A - 0.1, A + 15).filter((n) => n.l == "mel" && n.d > 0.8),
    b = await Snd.bounce(16.5, (D) => Score.fill(D, "title", A - 1, A + 15.5, {}, 0)),
    d = b.getChannelData(0).map((x, i) => x + b.getChannelData(1)[i]);
  return N.map((n) => {
    const t = n.t - A + 1,
      f = 440 * 2 ** ((n.m - 69) / 12),
      at = (c) => T.tone(d, b.sampleRate, f * 2 ** (c / 1200), t + 0.15, t + n.d);
    let best = -60;
    for (let c = -60; c <= 60; c += 5) if (at(c) > at(best)) best = c;
    return { m: n.m, cent: best, over: +(20 * Math.log10(at(best) / Math.max(at(-150), at(150)))).toFixed(1) };
  });
}

// ---------- Noten ----------
/** Prüft zwei Durchläufe jedes Stücks auf dem Papier, m: Stimmung */
function sheet({ ids, m }) {
  const { PIECES, INS, SET, outline } = Score.lab,
    // Tonumfang der Instrumente (klingend, MIDI)
    RANGE = {
      v1: [55, 96], v2: [55, 96], va: [48, 84], vc: [36, 76], cb: [24, 50], sol: [36, 79],
      hn: [41, 79], hns: [41, 79], tpt: [54, 86], tbn: [34, 72], tub: [22, 53],
      chm: [40, 69], chw: [55, 84], oom: [38, 71], oow: [55, 84],
      fl: [60, 96], cl: [48, 91], eh: [52, 83], hrp: [24, 102], pno: [21, 108], cel: [57, 108], glo: [70, 108], tim: [
        35,
        58,
      ],
    },
    // Bis hierher klingt ein gezupfter oder geschlagener Ton noch hörbar nach
    RING = { hrp: 1.6, cel: 1.2, glo: 1.5, bel: 3, pno: 2, tam: 3 },
    pitched = (n) => {
      const s = INS[n.i].s;
      return n.i != "wal" && !!SET[typeof s == "string" ? s : s(n.m)].r;
    };
  return Object.fromEntries(
    ids.map((id) => {
      const end = outline(PIECES[id]).end,
        N = Score.notes(id, 0, end * 2, m),
        off = [],
        far = [];
      let gap = 0,
        till = 0.5;
      for (const n of N) {
        if (n.t > till + 0.05 && n.t - till > gap) gap = n.t - till;
        till = Math.max(till, n.t + Math.max(n.d, RING[n.i] || 0));
        if (!pitched(n)) continue;
        const pc = (((Math.round(n.m) - n.up) % 12) + 12) % 12,
          r = RANGE[n.i] || RANGE[n.i.replace(/[stp]$/, "")];
        if (!n.c.sc.includes(pc) && !n.c.pcs.includes(pc)) off.push(
          `${n.t.toFixed(1)} s ${n.i} ${n.m} über ${n.c.n}`,
        );
        if (r && (n.m < r[0] || n.m > r[1])) far.push(`${n.t.toFixed(1)} s ${n.i} ${n.m}`);
      }
      // Lange Töne zwischen Begleitstimmen dürfen sich nicht mit kleinen Sekunden reiben
      const bed = N.filter((n) => pitched(n) && n.d > 1.5 && (n.l == "bed" || n.l == "choir")),
        rub = bed.flatMap((a, i) =>
          bed
            .slice(i + 1)
            .filter((b) => b.t < a.t + a.d - 1.5 && Math.abs(a.m - b.m) == 1 && a.t < b.t + b.d - 1.5)
            .map((b) => `${b.t.toFixed(0)} s ${a.i} ${a.m} / ${b.i} ${b.m}`),
        );
      const hash = (a, b) => N.filter((n) => n.t >= a && n.t < b).map((n) => n.i + n.m).join();
      return [
        id,
        { n: N.length, end, off, far, gap, rub, same: hash(0, end - 0.1) == hash(end - 0.02, end * 2 - 0.12) },
      ];
    }),
  );
}
/** Alle Stellen, an denen eine Stimme den Kopf des Leitmotivs spielt: d–a–d', b–d–f (in jeder Lage) oder d–a–d', h–d–fis */
function theme(ids) {
  const HEAD = [
    [7, 5, -4, 4, 3],
    [7, 5, -3, 3, 4],
  ];
  return Object.fromEntries(
    ids.map((id) => {
      const by = {},
        P = Score.lab.PIECES[id],
        O = Score.lab.outline(P),
        hit = new Set();
      for (const n of Score.notes(id, 0, O.end)) if (n.l == "mel") (by[n.i] ||= []).push(n);
      for (const [i, l] of Object.entries(by))
        for (let k = 0; k + 5 < l.length; k++)
          if (HEAD.some((h) => h.every((x, j) => l[k + j + 1].m - l[k + j].m == x)))
            hit.add(O.l.filter((s) => s.t <= l[k].t + 0.1).pop().id + ":" + i);
      return [id, [...hit]];
    }),
  );
}
/** Welche Schichten klingen bei dieser Stimmung? */
const layers = ([id, m]) => [...new Set(Score.notes(id, 0, 60, m).map((n) => n.l))].sort();

// ---------- Live-Betrieb ----------
/** Ohne freigegebenen Ton darf nichts passieren, auch nicht bei unbekannten Namen */
function silent({ CUES, STINGS }) {
  const now = [];
  for (const c of CUES) {
    Score.cue(c);
    Score.tick();
    now.push(Score.now);
  }
  for (const s of [...STINGS, "nix", "toString", undefined]) Score.sting(s);
  for (const c of ["nix", "toString", "", undefined, null]) Score.cue(c);
  Score.cue("plan", null);
  Score.mood({ role: "X", heat: NaN, night: true, tide: 7, wx: undefined, side: 3, danger: -1, foo: 1 });
  Score.mood(null);
  const mood = Score.mood();
  Score.tick();
  Score.stop();
  Score.stop(0);
  Score.tick();
  return { now, mood, after: Score.now, live: Snd.live, info: Score.info, title: Score.title };
}
/** Weitere Ausgaben von score.js mit gestörtem Umfeld: das Vorrechnen scheitert ganz, oder Worker sind verboten */
async function broken() {
  const src = await (await fetch("../../tidewar/js/score.js")).text(),
    make = (o) => new Function("Snd", "Worker", src + "\nreturn Score;")({ ...Snd, ...o }, o.Worker || Worker),
    warn = console.warn,
    said = [],
    live = Snd.desk(new OfflineAudioContext(2, 100, 44100)),
    S = make({ live, dice: () => { throw new Error("kaputt"); } });
  console.warn = (...a) => said.push(a.join(" "));
  S.cue("title");
  await S.ready();
  await S.fill(live, "title", 0, 5);
  S.tick();
  S.cue("battle");
  S.sting("attack");
  S.mood({ heat: 1, side: 2 });
  S.tick();
  S.stop();
  await new Promise((r) => setTimeout(r, 250));
  console.warn = warn;
  // Ohne Worker rechnet das Spiel selbst; ein paar Klänge genügen als Probe
  const A = make({ Worker: class { constructor() { throw new Error("verboten"); } } }),
    { jobs } = A.lab;
  jobs.splice(0, jobs.length, ...jobs.filter(([k, , m]) => ["hn", "vnS", "cel", "sn"].includes(k) && m % 3 == 0));
  await A.ready();
  const same = jobs.every(([k, x, , i]) => {
    const z = A.lab.Z[k][x][i];
    return z.b.length > 1000 && z.b.getChannelData(0).some((v) => Math.abs(v) > 0.01) && z.g > 0;
  });
  return { said, now: S.now, alone: { n: jobs.length, same, own: A.lab.longest } };
}
/** Lädt die Instrumente und misst dabei, wie lange der Hauptthread am Stück belegt ist */
async function load() {
  let last = performance.now(),
    run = true;
  const t0 = last,
    gaps = [],
    c = new MessageChannel();
  c.port1.onmessage = () => {
    const t = performance.now();
    if (t - last > 15) gaps.push(t - last);
    last = t;
    if (run) c.port2.postMessage(0);
  };
  c.port2.postMessage(0);
  // Schon mitten im Laden verlangt: erst ein Klangteppich, dann das Stück, sobald seine Klänge da sind
  const D = Snd.desk(new OfflineAudioContext(2, 44100, 44100)),
    was = Object.getOwnPropertyDescriptor(Snd, "live");
  Object.defineProperty(Snd, "live", { get: () => D, configurable: true });
  Score.cue("title");
  const early = Score.title;
  let at = 0;
  const spy = setInterval(() => (at ||= Score.title && !Score.lab.loaded ? performance.now() - t0 : 0), 20);
  await Score.ready();
  clearInterval(spy);
  run = false;
  Score.stop(0);
  Object.defineProperty(Snd, "live", was);
  let size = 0;
  for (const L of Object.values(Score.lab.Z)) for (const l of L) for (const z of l) size += z.b.length * z.b.numberOfChannels * 4;
  // Die fünftgrößte Lücke: Rechnen nebenan andere Programme, hält auch der Rechner selbst das Bild ein paar Mal an
  const worst = gaps.sort((a, b) => b - a)[4] || 0;
  return { ms: performance.now() - t0, worst, own: Score.lab.longest, mb: size / 1e6, early, at };
}
/**
 * Spielt live auf einem Offline-Kontext: alle 0,1 s hält er an, und der Planer läuft einmal, wie sonst über den Timer.
 * acts: [[Sekunde, Funktion, …Werte]] · lean: ohne Hall und Begrenzer mit 8 kHz, für lange Strecken
 */
async function play({ sec, acts, lean, every = 5 }) {
  await Score.ready();
  const L = Score.lab,
    c = new OfflineAudioContext(2, sec * (lean ? 8000 : 44100), lean ? 8000 : 44100),
    g = () => {
      const x = c.createGain();
      x.connect(c.destination);
      return x;
    },
    D = lean ? { ctx: c, music: g(), hall: c.createGain() } : Snd.desk(
      c,
      { master: 1, music: 1, sfx: 1, amb: 1, ui: 1 },
    ),
    log = [],
    seen = [],
    made = new Set(),
    was = Object.getOwnPropertyDescriptor(Snd, "live"),
    { setInterval: si, clearInterval: ci } = window;
  let timer = 0,
    cur = null,
    slow = 0,
    most = 0;
  // Jeder erzeugte Knoten muss irgendwann wieder abgehängt werden
  for (const f of ["createGain", "createBufferSource", "createBiquadFilter", "createStereoPanner"]) {
    const make = c[f].bind(c);
    c[f] = () => {
      const x = make(),
        cut = x.disconnect.bind(x);
      made.add(x);
      x.disconnect = (...a) => (made.delete(x), cut(...a));
      return x;
    };
  }
  Object.defineProperty(Snd, "live", { get: () => D, configurable: true });
  window.setInterval = () => (timer = 1);
  window.clearInterval = () => (timer = 0);
  const todo = [...acts],
    step = (t) => {
      const a = performance.now();
      while (todo.length && todo[0][0] <= t + 1e-6) {
        const [, f, ...v] = todo.shift();
        Score[f](...v);
      }
      Score.tick();
      slow = Math.max(slow, performance.now() - a);
      const k = L.cur;
      if (k && k != cur) {
        const old = L.ending[L.ending.length - 1],
          e = { t: k.T0, id: k.P.id, sec: k.P.form[k.fi], cyc: k.cyc, now: t };
        if (cur && old && old.bars.length) {
          const B = old.bars.find((b) => old.end >= b.t - 1e-6 && old.end < b.e - 1e-6) || old.bars.at(-1);
          e.beat = ((old.end - B.t) / (B.e - B.t)) * B.bt;
          e.bar = B.e - B.t;
          e.seam = k.T0 - old.T0 - old.end;
        }
        log.push(e);
      }
      cur = k;
      most = Math.max(most, L.stage(D).act.length);
      if (Math.round(t * 10) % (every * 10) == 0)
        seen.push({
          t: Math.round(t),
          act: L.stage(D).act.length,
          made: made.size,
          bars: k ? k.bars.length : 0,
          q: k ? k.q.length : 0,
          w: k ? Object.fromEntries([...k.ch.values()].map((x) => [x.l, +x.in.gain.value.toFixed(2)])) : {},
        });
    };
  step(0);
  for (let i = 1; i < sec * 10; i++) c.suspend(i / 10).then(() => (step(i / 10), c.resume()));
  const b = await c.startRendering(),
    r = {
      log,
      seen,
      slow,
      most,
      timer,
      peak: L.stage(D).peak,
      rest: made.size,
      left: L.stage(D).act.length,
      dying: L.ending.length,
    };
  Object.defineProperty(Snd, "live", was);
  Object.assign(window, { setInterval: si, clearInterval: ci });
  return { ...r, loud: lean ? [] : T.loud(b, 4, 2), top: T.peak(b) };
}

// ---------- Ablauf ----------
const srv = await serve(),
  open = [];
/** Browser mit Klanggrundlage und Musik; f bekommt run(Funktion, Wert) */
async function lab(f) {
  const { page, close } = await launch({ w: 400, h: 300, webgl: false });
  open.push(close);
  await page.goto(srv.url + "tests/dev/blank.html");
  for (const s of ["audio", "score"])
    await page.eval(`new Promise((ok, no) => {
      const s = document.createElement("script");
      Object.assign(
        s,
        { src: "../../tidewar/js/${s}.js", onload: ok, onerror: () => no(new Error("${s}.js fehlt")) },
      );
      document.head.append(s);
    })`);
  const run = (g, v) => page.eval(`(${g})(${v === undefined ? "" : JSON.stringify(v)})`);
  await run(tools);
  const r = await f(run);
  r.errors = page.errors;
  await close();
  return r;
}
/** Rechnen nebenan andere Programme, dauert jeder Block länger, nie kürzer. Liegt die Messung m daneben, zählt deshalb der beste von
    drei Versuchen; ein Block, der wirklich zu lang ist, fällt trotzdem jedes Mal auf. f misst in einem frischen Browser noch einmal. */
async function best(m, max, f) {
  for (let i = 0; i < 2 && m.own >= max; i++) {
    const n = (await lab(async (run) => ({ m: await f(run) }))).m;
    if (n.own < m.own) m = n;
  }
  return m;
}
const DARK = { role: "A", heat: 1, night: 1, tide: 1, wx: "storm", danger: 1 },
  // Zwölf Runden: planen, auswerten, Akzente, wechselnde Lage. Ergibt zehn Minuten.
  LONG = Array.from({ length: 12 }, (_, k) => [
    [
      k * 48,
      "mood",
      { heat: 0.2, side: k % 6 == 5 ? 2 : 1, role: k % 2 ? "A" : "M", danger: 0, night: k % 4 == 3 },
    ],
    [k * 48, "cue", k % 4 == 3 ? "night" : k % 5 == 4 ? "storm" : "plan"],
    [k * 48 + 9, "sting", "tide"],
    [k * 48 + 25, "cue", k == 7 ? "levi" : k == 9 ? "siege" : "battle"],
    [k * 48 + 26, "sting", "round"],
    ...[28, 30, 31, 33, 36, 40, 43].map((t, i) => [k * 48 + t, "sting", STINGS[(i + k) % STINGS.length]]),
    [k * 48 + 32, "mood", { heat: 0.9, danger: 0.7 }],
  ]).flat();
const klang = lab(async (run) => ({ horn: await run(horn), ...(await run(sound, IDS)) })),
  noten = lab(async (run) => {
    const r = { silent: await run(silent, { CUES, STINGS }), broken: await run(broken), load: await run(load) };
    r.sheet = await run(sheet, { ids: IDS, m: {} });
    r.dark = await run(sheet, { ids: IDS, m: DARK });
    r.theme = await run(theme, IDS);
    r.lay = {};
    for (const [k, id, m] of [
      ["zug", "plan", { role: "M", heat: 0 }],
      ["angriff", "plan", { role: "A", heat: 0 }],
      ["ruhig", "battle", { heat: 0 }],
      ["heiß", "battle", { heat: 1 }],
      ["gefahr", "plan", { danger: 1 }],
      ["sturm", "plan", { wx: "storm" }],
      ["nebel", "plan", { wx: "fog" }],
      ["nacht", "battle", { night: 1 }],
      ["flut", "plan", { tide: 1 }],
      ["ebbe", "plan", { tide: -1 }],
    ])
      r.lay[k] = await run(layers, [id, m]);
    r.live = await run(play, {
      sec: 56,
      every: 1,
      acts: [
        [0, "cue", "title"],
        [6, "cue", "plan"],
        // Runde ohne Ereignisse: das Spiel überlegt es sich sofort anders
        [11, "cue", "battle"],
        [11, "sting", "round"],
        [11.2, "cue", "plan"],
        [14, "mood", { role: "A", heat: 0.9, danger: 1 }],
        [19, "cue", "battle"],
        [23, "sting", "attack"],
        [26, "sting", "power"],
        [30, "mood", { side: 2 }],
        [37, "cue", "win", { bar: 0 }],
        [44, "cue", "nix"],
        [44, "sting", "nix"],
        [45, "stop", 1],
      ],
    });
    r.long = await run(play, { sec: 588, lean: 1, acts: [...LONG, [578, "stop", 1]] });
    return r;
  });
after(async () => {
  srv.close();
  await Promise.all(open.map((f) => f().catch(() => {})));
});
// Fehler erst im Test melden, nicht als unbehandelt
klang.catch(() => {});
noten.catch(() => {});

// ---------- Prüfungen ----------
test("ohne freigegebenen Ton bleibt alles still und fehlerfrei", async () => {
  const { silent: s, errors } = await noten;
  assert.deepEqual(s.now, CUES);
  assert.equal(s.live, null);
  assert.equal(s.after, null, "stop() vergisst den Wunsch");
  assert.deepEqual(s.mood, { role: "M", heat: 0, night: 1, tide: 1, wx: "clear", side: 1, danger: 0 });
  assert.deepEqual(errors, []);
  assert.deepEqual(new Set(s.info.map((x) => x.cue)), new Set(CUES));
  assert.ok(s.info.every((x) => x.n && x.sec > (x.cue == "film" ? 50 : 60) && [0, 1, 2].includes(x.side)));
  assert.equal(new Set(s.info.map((x) => x.n)).size, 14);
});

test("scheitert das Vorrechnen, läuft das Spiel ohne Musik weiter", async () => {
  const { broken: b } = await noten;
  assert.deepEqual(b.said, ["Musik fällt aus: Error: kaputt"]);
  assert.equal(b.now, null);
});

test("ohne Worker rechnet das Spiel die Klänge selbst, in Scheiben", async (t) => {
  const a = await best((await noten).broken.alone, 30, async (run) => (await run(broken)).alone);
  assert.ok(a.n >= 5 && a.same, `${a.n} Klänge`);
  t.diagnostic(`${a.n} Klänge, längster Block ${a.own.toFixed(1)} ms`);
  assert.ok(a.own < 30, `${a.own} ms am Stück`);
});

test("Instrumente laden im Hintergrund, ohne das Bild anzuhalten", async (t) => {
  const l = await best((await noten).load, 25, (run) => run(load));
  t.diagnostic(
    `${l.ms.toFixed(0)} ms, längster Block ${l.own.toFixed(1)} ms (Lücke von außen gemessen ${l.worst.toFixed(1)} ms), ` +
      `Titel spielt nach ${l.at.toFixed(0)} ms, ${l.mb.toFixed(0)} MB`,
  );
  // Ziel sind 12 ms
  assert.ok(l.own < 25, `${l.own} ms am Stück`);
  assert.ok(l.worst < 80, `${l.worst} ms Lücke`);
  assert.ok(l.ms < 15000 && l.mb < 110);
  assert.equal(l.early, "", "vor den Klängen läuft noch kein Stück");
  assert.ok(l.at > 0 && l.at < l.ms, "Titel wartet, bis alles geladen ist");
});

test("Noten: alle Töne in Akkord oder Leiter, im Tonumfang, ohne Lücken und ohne reibende Begleitung", async () => {
  const r = await noten;
  for (const [name, S] of [["klar", r.sheet], ["dunkel", r.dark]])
    for (const [id, s] of Object.entries(S)) {
      assert.ok(s.n > 200, `${id}: nur ${s.n} Noten`);
      assert.deepEqual(s.off, [], `${id} (${name}): leiterfremd`);
      assert.deepEqual(s.far, [], `${id} (${name}): außerhalb des Tonumfangs`);
      assert.ok(s.gap < 0.4, `${id} (${name}): ${s.gap.toFixed(2)} s Stille`);
      // Der Leviathan darf und soll reiben
      if (id != "levi") assert.ok(s.rub.length <= 2, `${id} (${name}): ${s.rub.slice(0, 5)}`);
    }
});

test("Form: keine kurzen Schleifen, Wiederholungen sind verändert", async () => {
  const { sheet: S } = await noten;
  for (const [id, s] of Object.entries(S)) {
    // Der Vorspann dauert 50 s, danach klingt nur noch der Schlussakkord nach
    assert.ok(s.end >= ({ siege: 75, film: 50 }[id] || 105), `${id}: ${s.end.toFixed(0)} s`);
    assert.equal(s.same, false, `${id} wiederholt sich Note für Note`);
  }
  assert.ok(S.plan1.end + S.plan2.end > 600);
});

test("Leitmotiv erklingt in Titel, Schlacht, Sieg und Niederlage", async () => {
  const { theme: t } = await noten;
  assert.ok(t.title.includes("A:hn"), "Horn eröffnet: " + t.title);
  assert.ok(t.title.some((x) => x.startsWith("A3:")));
  for (const id of ["battle1", "win", "siege"]) assert.ok(t[id].length > 1, `${id}: ${t[id]}`);
  for (const id of ["battle2", "lose"]) assert.ok(t[id].length, id);
});

test("Leitmotiv im Klang: das Horn im Titel trifft die Töne", async () => {
  const { horn: h } = await klang;
  assert.deepEqual(h.map((x) => x.m).slice(0, 6), [50, 57, 62, 58, 62, 65]);
  for (const x of h) {
    assert.ok(Math.abs(x.cent) <= 25, `Ton ${x.m}: ${x.cent} Cent daneben`);
    assert.ok(x.over > 6, `Ton ${x.m} nur ${x.over} dB über den Nachbarn`);
  }
});

test("Klang: Pegel, Übersteuerung, Lücken, Bandverteilung", async (t) => {
  const { out, ms, errors } = await klang;
  assert.deepEqual(errors, []);
  for (const [id, r] of Object.entries(out)) {
    const q = (x) => `${x.sec} ${x.lufs} LUFS (${x.low}), Spitze ${x.peak}, ${x.voices} Stimmen, tief ${x.deep} mitte ${x.mid} hoch ${x.high}`;
    t.diagnostic(`${id}: laut ${q(r.laut)} · leise ${q(r.leise)}`);
    for (const x of [r.laut, r.leise]) {
      assert.equal(x.bad, 0, id + ": ungültige Werte");
      assert.ok(x.peak < 0.97, `${id} übersteuert: ${x.peak}`);
      // Im Vorspann erstirbt die Musik mit der Lampe
      assert.ok(x.lufs > (id == "film" ? -28 : -26) && x.lufs < -11, `${id} ${x.sec}: ${x.lufs} LUFS`);
      assert.ok(x.low > -45, `${id} ${x.sec}: Loch mit ${x.low} LUFS`);
      assert.ok(x.voices <= 66, `${id}: ${x.voices} Stimmen`);
      assert.ok(x.mid > -7, `${id} ${x.sec}: Mitte ${x.mid} dB`);
      assert.ok(x.deep < -3, `${id} ${x.sec}: Matsch ${x.deep} dB`);
      assert.ok(x.high < -15, `${id} ${x.sec}: schrill ${x.high} dB`);
    }
  }
  for (const s of [1, 2]) assert.ok(
    out["battle" + s].laut.lufs > out["plan" + s].laut.lufs + 2.5,
    "Schlacht lauter als Planung",
  );
  t.diagnostic(`${IDS.length * 2} Ausschnitte in ${(ms / 1000).toFixed(1)} s`);
});

test("mood blendet Schichten ein und aus", async () => {
  const { lay: l } = await noten,
    has = (k, ...x) => assert.ok(x.every((y) => l[k].includes(y)), `${k}: ${l[k]}`),
    not = (k, ...x) => assert.ok(x.every((y) => !l[k].includes(y)), `${k}: ${l[k]}`);
  not("zug", "pulse", "dark", "dread");
  has("angriff", "pulse", "dark");
  assert.ok(l["heiß"].length > l["ruhig"].length, `${l["heiß"]} gegen ${l["ruhig"]}`);
  has("gefahr", "dread");
  has("sturm", "rain");
  has("nebel", "mist");
  has("nacht", "frost");
  has("flut", "flood");
  has("ebbe", "ebb");
  not("flut", "ebb", "rain", "mist", "dread");
});

test("live: Wechsel auf dem Taktstrich, ohne Loch und ohne Übersteuerung", async (t) => {
  const { live: r } = await noten;
  assert.deepEqual(r.log.map((x) => x.id), ["title", "plan1", "battle1", "plan1", "battle1", "battle2", "win"]);
  // Ein widerrufener Wechsel lässt das alte Stück ungestört weiterlaufen, ohne den Schlag zum Beginn der Schlacht
  const [kept] = r.log.splice(3, 1),
    max = (a, b) => Math.max(...r.loud.slice(a * 5, b * 5));
  assert.equal(kept.t, r.log[1].t);
  assert.ok(max(11.6, 14) < max(8, 11) + 4, `Widerruf: ${max(8, 11)} → ${max(11.6, 14)} LUFS`);
  for (const x of r.log.slice(1)) {
    assert.ok(Math.abs(x.seam) < 1e-6, `${x.id}: Naht ${x.seam}`);
    const near = Math.abs(x.beat - Math.round(x.beat));
    assert.ok(near < 1e-3, `${x.id} beginnt auf Schlag ${x.beat}`);
    // Außer bei bar: 0 nur auf der Eins oder der Mitte langer Takte
    if (x.id != "win") assert.ok(
      Math.round(x.beat) == 0 || (Math.round(x.beat) == 2 && x.bar > 3.2),
      `${x.id}: ${x.beat}`,
    );
    assert.ok(x.t - x.now < 3.6, `${x.id} wartet ${(x.t - x.now).toFixed(1)} s`);
  }
  // Lautheit in 0,4-s-Fenstern, alle 0,2 s ein Wert
  const l = r.loud.slice(10, 44 * 5);
  assert.ok(
    Math.min(...l) > -40,
    `Loch: ${Math.min(...l)} LUFS bei ${(l.indexOf(Math.min(...l)) / 5 + 2).toFixed(1)} s`,
  );
  assert.ok(r.loud.at(-1) < -80, "nach stop() nicht still");
  assert.ok(r.top.p < 0.97 && !r.top.bad, "Spitze " + r.top.p);
  // Angriff und Gefahr öffnen die dunklen Schichten des Planungsstücks
  const w = (s) => r.seen.find((x) => x.t == s).w;
  assert.ok(
    w(18).pulse > 0.7 && w(18).dread > 0.7 && w(18).flow < w(13).flow - 0.4,
    JSON.stringify([w(13), w(18)]),
  );
  t.diagnostic(
    `längster Planerschritt ${r.slow.toFixed(1)} ms, höchstens ${r.peak} Stimmen, Widerruf ${max(8, 11)} → ${max(11.6, 14)} LUFS`,
  );
});

test("zehn Minuten Spiel ohne Stimmenleck", async (t) => {
  const { long: r } = await noten,
    half = (a, b, k) => Math.max(...r.seen.filter((x) => x.t >= a && x.t < b).map((x) => x[k]));
  t.diagnostic(
    `${r.log.length} Wechsel, höchstens ${r.peak} Stimmen, ${r.most} Knotengruppen, längster Schritt ${r.slow.toFixed(1)} ms`,
  );
  assert.ok(r.log.length >= 24, `${r.log.length} Wechsel`);
  assert.ok(r.peak <= 72, `${r.peak} Stimmen`);
  assert.ok(half(300, 576, "made") < half(0, 300, "made") * 1.5 + 50, "Knoten häufen sich an");
  assert.ok(half(0, 576, "bars") < 16 && half(0, 576, "q") < 400);
  // Planung setzt nach jeder Runde fort, statt von vorn zu beginnen
  const p = r.log.filter((x) => x.id == "plan1").map((x) => x.cyc + ":" + x.sec);
  assert.equal(new Set(p).size, p.length, "Planung wiederholt " + p);
  assert.equal(r.left, 0, "Stimmen nach stop()");
  assert.equal(r.dying, 0, "Läufe nach stop()");
  assert.equal(r.timer, 0, "Timer läuft nach stop() weiter");
  assert.ok(r.rest < 160, `${r.rest} Knoten bleiben übrig`);
  assert.equal(r.top.bad, 0);
});
