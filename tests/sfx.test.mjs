// Prüft die Geräusche (sfx.js). Hören kann ein Test nicht, also wird gemessen: Chrome rechnet jeden Klang offline
// aus, und das Ergebnis muss physikalisch passen – Anstieg, Bass, Helligkeit, Dauer, Körnung, Eigentöne. Dazu Nähte
// der Schleifen, Stimmenbegrenzung, Live-Betrieb und Vorrechnen mit und ohne Worker.
// Zwei Browser arbeiten nebeneinander ihre Aufträge ab, die Tests warten nur auf die Ergebnisse.
// Langfassung mit vielen Fassungen je Klang und Messtabelle: FULL=1 node --test tests/sfx.test.mjs
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { core } from "./lib/core.mjs";
import { launch, ROOT, serve, sleep } from "./lib/chrome.mjs";

const FULL = !!process.env.FULL;

// ---------- Messwerkzeug, läuft in der Seite ----------
function tools() {
  const RATE = 44100,
    N = 4096,
    win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)),
    cs = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N)),
    sn = Float32Array.from({ length: N / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / N)),
    turn = Uint16Array.from({ length: N }, (_, i) => {
      let r = 0;
      for (let b = 1; b < N; b <<= 1, i >>= 1) r = (r << 1) | (i & 1);
      return r;
    });
  /** Leistungsspektrum von x ab Stelle p (schnelle Fourier-Transformation) */
  function power(x, p) {
    const a = new Float32Array(N),
      b = new Float32Array(N);
    for (let i = 0; i < N; i++) a[turn[i]] = (x[p + i] || 0) * win[i];
    for (let m = 2; m <= N; m <<= 1)
      for (let i = 0, h = m >> 1, s = N / m; i < N; i += m)
        for (let j = 0; j < h; j++) {
          const k = i + j + h,
            u = a[k] * cs[j * s] - b[k] * sn[j * s],
            v = a[k] * sn[j * s] + b[k] * cs[j * s];
          a[k] = a[i + j] - u;
          b[k] = b[i + j] - v;
          a[i + j] += u;
          b[i + j] += v;
        }
    return a.slice(0, N / 2).map((v, i) => v * v + b[i] * b[i]);
  }
  // Empfindlichkeit des Gehörs (A-Kurve): sonst bestimmt allein der Bass die gemessene Helligkeit
  const ear = Float32Array.from({ length: N / 2 }, (_, i) => {
    const f = ((i * RATE) / N) ** 2;
    return (
      ((12194 ** 2 * f * f) /
        ((f + 20.6 ** 2) * (f + 12194 ** 2) * Math.sqrt((f + 107.7 ** 2) * (f + 737.9 ** 2)))) ** 2
    );
  });
  /** Helligkeit: Schwerpunkt des Spektrums in Hz */
  const bright = (P) => {
    let a = 0,
      b = 1e-20;
    for (let i = 1; i < P.length; i++) {
      a += P[i] * ear[i] * i;
      b += P[i] * ear[i];
    }
    return ((a / b) * RATE) / N;
  };
  const sum = (x) => x.reduce((a, b) => a + b, 0);

  /** Kennzahlen eines Klangs */
  function measure(b) {
    const L = b.getChannelData(0),
      R = b.getChannelData(1),
      n = L.length,
      M = L.map((x, i) => (x + R[i]) / 2),
      STEP = 88, // 2 ms
      env = new Float32Array(Math.ceil(n / STEP)),
      loud = new Float32Array(Math.ceil(n / 4410));
    let peak = 0,
      top = 0,
      bad = 0;
    for (let i = 0; i < n; i++) {
      const m = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (!(m < 1000)) bad++;
      if (m > peak) {
        peak = m;
        top = i;
      }
      env[(i / STEP) | 0] = Math.max(env[(i / STEP) | 0], m);
      loud[(i / 4410) | 0] += L[i] * L[i] + R[i] * R[i];
    }
    let first = 0,
      last = env.length - 1;
    while (first < last && env[first] <= peak * 0.05) first++;
    while (last > first && env[last] <= peak * 0.01) last--;
    // Anstieg: vom ersten Hörbaren bis zur halben Spitze der ersten 25 ms
    const i0 = first * STEP,
      i1 = last * STEP,
      hill = M.slice(i0, i0 + 1100).reduce((a, x) => Math.max(a, Math.abs(x)), 0);
    let a = i0;
    while (a < n && Math.abs(M[a]) < hill * 0.05) a++;
    let half = a;
    while (half < n && Math.abs(M[half]) < hill * 0.5) half++;
    // Spektrum im Ganzen, am Anfang und im letzten Drittel
    const all = new Float64Array(N / 2),
      end = new Float64Array(N / 2),
      head = power(M, i0);
    for (let p = i0; p < Math.max(i0 + 1, i1); p += N) {
      const P = power(M, p);
      P.forEach((x, i) => {
        all[i] += x;
        if (p > i0 + (i1 - i0) * 0.65) end[i] += x;
      });
    }
    // Ton: Anteil der elf stärksten Linien an der Energie zwischen 300 und 6000 Hz, kurz nach dem Anschlag
    const band = [...power(M, top + 1300).slice(28, 558)].sort((x, y) => y - x);
    // Körner: Spitzen der Hüllkurve, die sich von ihrer Umgebung abheben
    const G = [];
    for (let i = 4; i < env.length - 1; i++)
      if (env[i] > peak * 0.05 && env[i] >= env[i - 1] && env[i] > env[i + 1])
        if (env[i] > 1.6 * Math.min(env[i - 2], env[i - 4]) && i - (G.at(-1) ?? -9) > 4) G.push(i);
    const gaps = G.slice(1).map((x, i) => x - G[i]),
      mean = sum(gaps) / (gaps.length || 1);
    return {
      bad,
      peak,
      sec: (i1 - i0) / RATE,
      rise: ((half - a) / RATE) * 1000,
      bass: sum(all.slice(1, Math.round((120 * N) / RATE))) / sum(all),
      hz: bright(all),
      head: bright(head),
      tail: bright(end),
      tone: sum(band.slice(0, 11)) / (sum(band) + 1e-20),
      grains: G.length,
      uneven: Math.sqrt(sum(gaps.map((x) => (x - mean) ** 2)) / (gaps.length || 1)) / (mean || 1),
      loud: 10 * Math.log10(Math.max(...loud) / 8820 + 1e-12),
    };
  }
  /** Rechnet sec Sekunden aus, f plant die Klänge. raw: nur die Summe der Gruppen bei vollen Reglern, ohne Hall,
   *  Kompressor und Begrenzer – sonst über das Mischpult des Spiels. */
  async function take(sec, f, raw = true) {
    const X = new OfflineAudioContext(2, Math.round(sec * RATE), RATE),
      to = X.destination,
      bus = () => ({ sfx: X.createGain(), amb: X.createGain(), ui: X.createGain() }),
      D = raw ? { ctx: X, bus: bus(), wet: bus() } : Snd.desk(X);
    if (raw) for (const b in D.bus) (D[b] = D.bus[b]).connect(to);
    await f(D);
    return X.startRendering();
  }
  /** Je Name n Fassungen messen, sec: nur den Anfang. Immer 16 zugleich in fester Reihenfolge, damit jeder Lauf
   *  dieselben würfelt. */
  async function many(names, n, sec) {
    const out = Object.fromEntries(names.map((k) => [k, []])),
      jobs = names.flatMap((k) => Array(n).fill(k));
    for (let i = 0; i < jobs.length; i += 16)
      await Promise.all(
        jobs.slice(i, i + 16).map(async (k) => {
          const b = await take(sec || Sfx.info(k).sec + 0.1, (D) => Sfx.play(k, { D }));
          out[k].push(measure(b));
        }),
      );
    return out;
  }
  /** Lautheit in dB je 50 ms */
  const curve = (b) => {
    const x = b.getChannelData(0),
      y = b.getChannelData(1);
    return Array.from({ length: Math.floor(x.length / 2205) }, (_, j) => {
      let s = 1e-10;
      for (let i = j * 2205; i < (j + 1) * 2205; i++) s += x[i] * x[i] + y[i] * y[i];
      return 10 * Math.log10(s / 4410);
    });
  };
  /** Umgebung in mehreren Lagen, je sec Sekunden: Lautheit, Hub und größte Selbstähnlichkeit des Verlaufs */
  const scenes = async (list, sec) => {
    const out = {};
    for (const [k, x] of Object.entries(list)) {
      const mood = { tide: 0, wx: "clear", night: false, biome: "temperate", zoom: 0.8, ...x };
      out[k] = take(sec, (D) => Sfx.amb(mood, { D, sec }));
    }
    for (const k in out) {
      const b = await out[k],
        c = curve(b).slice(20),
        S = [...c].sort((x, y) => x - y),
        mean = sum(c) / c.length,
        d = c.map((v) => v - mean),
        own = sum(d.map((v) => v * v));
      // Klänge der Verlauf nach 1,5 bis 20 s wieder gleich, würde man die Schleife erkennen
      let echo = 0;
      for (let lag = 30; lag < Math.min(400, d.length / 2); lag++) {
        const x = sum(d.slice(lag).map((v, i) => v * d[i]));
        echo = Math.max(echo, (x / own) * (d.length / (d.length - lag)));
      }
      const { bad, peak, hz } = measure(b);
      const at = (q) => S[Math.floor(S.length * q)];
      out[k] = { bad, peak, hz, echo, mean: at(0.5), swing: at(0.95) - at(0.05) };
    }
    return out;
  };
  window.Lab = { RATE, power, bright, measure, take, many, curve, scenes, sum };
}

// ---------- Zwei Browser ----------
const srv = await serve(ROOT),
  open = [];
after(async () => {
  await Promise.all(open.map((b) => b.then((x) => x.close(), () => {})));
  srv.close();
});
/** Ein Browser, der seine Aufträge nacheinander erledigt. Schlägt einer fehl, laufen die übrigen trotzdem. */
function lane() {
  const b = launch({ w: 1200, h: 800 });
  open.push(b);
  let last = b;
  return (f) => {
    const p = last.then(async () => f((await b).page));
    last = p.catch(() => {});
    return p;
  };
}
const still = lane(), // rechnet offline
  loud = lane(); // echter Ton, Klangtafel, Rückfall
/** Leere Seite mit den Klangdateien. before läuft, bevor sie geladen werden. */
async function lab(page, before = "1") {
  page.errors.length = 0;
  await page.goto(srv.url + "tests/dev/blank.html");
  await page.eval(before);
  for (const f of ["data", "audio", "sfx"])
    await page.eval(`new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = "../../tidewar/js/${f}.js";
      s.onload = () => ok();
      s.onerror = () => no(new Error("${f}.js fehlt"));
      document.head.append(s);
    })`);
  await page.eval(`(${tools})()`);
}
const made = still(async (page) => {
    await lab(page);
    return page.eval(`Sfx.ready().then(() => Sfx.stats())`);
  }),
  sound = still((page) => page.eval(`Lab.many(Sfx.names, ${FULL ? 10 : 1})`));
/** Auswertung im Offline-Browser, r sammelt das Ergebnis */
const run = (code) => still((page) => page.eval(`(async () => { const r = {}; ${code}; return r; })()`));

/** Klangtafel ohne Browser: Bausteine, Zuordnung, Verhalten ohne Ton */
globalThis.AudioBuffer ??= class {
  constructor({ length, sampleRate }) {
    Object.assign(this, { length, sampleRate, duration: length / sampleRate, d: new Float32Array(length) });
  }
  getChannelData() {
    return this.d;
  }
};
const fresh = () => core(["audio", "sfx"], ["Sfx"]),
  { Sfx, UN } = fresh(),
  took = new Map(); // Rechenzeit je Baustein in ms

// ---------- Ohne Browser ----------
test("Jede Einheit hat Klänge für Waffe, Bewegung und Zerstörung", () => {
  for (const k of [...Object.keys(UN), "gibt es nicht"]) {
    for (const f of ["gun", "motor", "boom"]) assert.ok(Sfx.names.includes(Sfx[f](k)), `${f}(${k}) = ${Sfx[f](k)}`);
    assert.ok(Sfx.info(Sfx.motor(k)).loop, `${Sfx.motor(k)} gibt es auch als Schleife`);
  }
});

test("Der Kopf der Datei erklärt genau die vorhandenen Namen", () => {
  const src = readFileSync(join(ROOT, "tidewar/js/sfx.js"), "utf8"),
    head = src.slice(0, src.indexOf("const Sfx")),
    told = [...head.matchAll(/^\/\/   ([a-z][a-z-]*) +\S/gm)].map((m) => m[1]);
  assert.deepEqual([...told].sort(), [...Sfx.names].sort());
});

test("Ohne freigegebenen Ton passiert still nichts", () => {
  for (const n of Sfx.names) assert.equal(Sfx.play(n), null);
  assert.equal(Sfx.at("rifle", 3, 4), null);
  assert.equal(Sfx.loop("a", "tracks", true), null);
  assert.equal(Sfx.loop("a", "tracks", false), null);
  Sfx.amb({ tide: 1, wx: "storm", night: true, biome: "tropic", zoom: 1 });
  Sfx.amb(null);
  Sfx.stopAll();
  assert.equal(Sfx.voices(), 0);
  assert.equal(Sfx.play("gibt es nicht"), null);
});

test("Bausteine: ausgesteuert, mehrere Fassungen, sauberes Ende", async () => {
  for (const [k, n] of Object.entries(Sfx.list)) {
    const ring = Sfx.rings.includes(k);
    // Schleifen und Flächen starten an zufälliger Stelle und brauchen deshalb weniger Fassungen
    assert.ok(n >= (ring ? 1 : 3), `${k} hat nur ${n} Fassungen`);
    await new Promise(setImmediate); // zwischendurch die beiden Browser bedienen
    const V = Array.from({ length: n }, (_, v) => {
      const t = performance.now(),
        b = Sfx.part(k, v);
      took.set(k + "#" + v, performance.now() - t);
      return b.getChannelData(0);
    });
    V.forEach((d, v) => {
      const peak = d.reduce((a, x) => Math.max(a, Math.abs(x)), 0);
      assert.ok(peak > 0.98 && peak <= 1, `${k}#${v}: Spitze ${peak}`);
      if (!ring) assert.ok(Math.abs(d.at(-1)) < 0.002, `${k}#${v} bricht ab: ${d.at(-1)}`);
      if (v) assert.ok(d.length != V[0].length || d.some((x, i) => x != V[0][i]), `${k}#${v} gleicht #0`);
    });
  }
});

test("Schleifen haben keine hörbare Naht", () => {
  const turned = [], // Rang der Naht unter allen Stellen der Schleife, 0 … 1: Pegelwechsel …
    sunk = []; // … und kurzes Loch oder Buckel
  for (const k of Sfx.rings)
    for (let v = 0; v < Sfx.list[k]; v++) {
      const b = Sfx.part(k, v),
        d = b.getChannelData(0),
        n = d.length,
        at = (i) => d[((i % n) + n) % n],
        // Knick an einer Stelle: zweite Differenz. An der Naht darf sie nicht größer sein als mitten im Klang.
        kink = (i) => Math.abs(at(i + 1) - 2 * at(i) + at(i - 1));
      let most = 0,
        step = 0;
      for (let i = 2; i < n - 2; i++) {
        most = Math.max(most, kink(i));
        step += (d[i] - d[i - 1]) ** 2;
      }
      assert.ok(Math.max(kink(-1), kink(0)) <= most, `${k}#${v}: Knick an der Naht`);
      assert.ok(Math.abs(d[0] - d[n - 1]) < 4 * Math.sqrt(step / n) + 1e-4, `${k}#${v}: Sprung an der Naht`);
      // Pegel in dB: Wechsel zwischen zwei Fenstern von 60 ms, dazu 25 ms gegen beide Nachbarn
      const w = Math.round(b.sampleRate * 0.06),
        h = Math.round(b.sampleRate * 0.0125),
        q = 2 * h,
        level = (a, len) => {
          let s = 1e-9;
          for (let i = 0; i < len; i++) s += at(a + i) ** 2;
          return 10 * Math.log10(s / len);
        },
        turn = (a) => Math.abs(level(a, w) - level(a - w, w)),
        hole = (a) => (level(a - h - q, q) + level(a + h, q)) / 2 - level(a - h, q),
        rank = (f, step) => {
          const all = [];
          for (let a = 2 * step; a + 2 * step < n; a += step) all.push(f(a));
          assert.ok(all.every(Number.isFinite));
          return all.filter((x) => x < f(0)).length / all.length;
        };
      turned.push(rank(turn, w));
      sunk.push(rank(hole, q));
    }
  // Einzeln trifft die Naht zufällig auch einmal die unruhigste Stelle. Über alle Schleifen gemittelt läge der Rang
  // bei Zufall um 0,5; schon 2 dB Pegelunterschied heben den ersten auf 0,8, ein Loch von 20 ms den zweiten auf 0,9.
  const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
  assert.ok(turned.length > 40);
  assert.ok(mean(turned) < 0.66, `Pegelsprünge an den Nähten: Rang ${mean(turned).toFixed(2)}`);
  const dip = mean(sunk);
  assert.ok(dip > 0.34 && dip < 0.66, `Löcher oder Buckel an den Nähten: Rang ${dip.toFixed(2)}`);
});

test("Rückfall ohne Worker: kein Baustein hält das Spiel länger als 40 ms auf", async () => {
  // Andere Programme verfälschen die Uhr, deshalb zählt der Anteil an der Gesamtzeit: Auf einem freien Rechner sind
  // das rund 1,7 s, 40 ms entsprechen also 2,4 % (der langsamste Baustein braucht 21 ms). Ausreißer werden mit einem
  // frischen Kern nachgemessen, mit Pausen, damit nicht eine einzige Störung alle Messungen trifft.
  const all = [...took.values()].reduce((a, b) => a + b, 0);
  for (let [id, ms] of took) {
    const [k, v] = id.split("#");
    for (let i = 0; i < 15 && ms > all * 0.024; i++) {
      await sleep(i * 20);
      const F = fresh().Sfx,
        t = performance.now();
      F.part(k, +v);
      ms = Math.min(ms, performance.now() - t);
    }
    assert.ok(ms <= all * 0.024, `${id}: ${ms.toFixed(0)} von ${all.toFixed(0)} ms`);
  }
});

// ---------- Jeder Klang ----------
// Erwartete Dauer in Sekunden
const SEC = [
  [0.01, 0.16, "hover select order tab tick type"],
  [0.01, 0.16, "blip-holt blip-okoro blip-reyes blip-finch blip-stahl blip-brandt blip-nyx blip-pell"],
  [0.1, 0.35, "undo deny confirm open close stamp"],
  [0.25, 0.85, "page radio coin clang airburst dirt crate-land shells ambush reload"],
  [0.6, 1.4, "rifle launcher cannon-s pods splash-s heal star medal name dig crate-open stun defect flag"],
  [0.6, 1.4, "lap end ruin steps"],
  [0.25, 2, "gull"],
  [1, 2.3, "mg autocannon cannon-m flak bomb jetgun boom-s debris build capture signal crate-fall sam torpedo"],
  [1, 2.3, "crash siege reveal"],
  [1.2, 2.3, "wheels tracks heavy hovercraft boat drone sub rotor prop ship power-league power-pact"],
  [1.8, 3.1, "cannon-l behemoth howitzer rockets beast boom-m splash-l collapse dive swim jet bomber"],
  [2.6, 5.2, "naval charge boom-l sink relief roar siren ebb flood wave omen foghorn surf"],
  [4.6, 7.4, "bigsink bell thunder-near thunder-far"],
].flatMap(([a, b, l]) => l.split(" ").map((n) => [n, a, b]));

test("Jeder Klang ist hörbar, sauber und so lang wie erwartet", async (t) => {
  const S = await sound,
    mid = (n, k, d) => (S[n].reduce((a, m) => a + m[k], 0) / S[n].length).toFixed(d);
  if (FULL)
    for (const n of Sfx.names)
      t.diagnostic(
        `${n.padEnd(13)} ${mid(n, "sec", 2)} s · Spitze ${mid(n, "peak", 2)} · ` +
          `${mid(n, "hz", 0)} Hz · ${mid(n, "loud", 0)} dB`,
      );
  assert.deepEqual(Object.keys(S).sort(), SEC.map((x) => x[0]).sort(), "SEC nennt jeden Namen genau einmal");
  for (const [n, a, b] of SEC)
    for (const m of S[n]) {
      assert.equal(m.bad, 0, `${n}: ungültige Werte`);
      assert.ok(m.peak > 0.04 && m.loud > -50, `${n} ist fast stumm: ${m.peak.toFixed(3)}, ${m.loud.toFixed(1)} dB`);
      assert.ok(m.peak < 2, `${n} ist viel zu laut: ${m.peak.toFixed(2)}`);
      assert.ok(m.sec >= a && m.sec <= b, `${n} dauert ${m.sec.toFixed(2)} s, erwartet ${a}–${b}`);
    }
});

test("Bedienung liegt deutlich unter den Waffen", async () => {
  const S = await sound,
    ui = Sfx.names.filter((n) => Sfx.info(n).bus == "ui"),
    guns = [...new Set(Object.keys(UN).map(Sfx.gun))],
    db = (L) => L.flatMap((n) => S[n].map((m) => m.loud)),
    mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
  assert.ok(ui.length > 20 && guns.length > 15);
  assert.ok(Math.max(...db(ui)) < Math.min(...db(guns)) - 5, "der lauteste Knopf bleibt unter der leisesten Waffe");
  assert.ok(mean(db(guns)) - mean(db(ui)) > 18, "im Mittel liegen Welten dazwischen");
});

const SNAP = (
    "rifle mg autocannon launcher cannon-s cannon-m cannon-l behemoth flak sam howitzer rockets pods naval " +
    "charge jetgun boom-s boom-m boom-l airburst clang dirt splash-s thunder-near"
  ).split(" "),
  snap = still((page) => page.eval(`Lab.many(${JSON.stringify(SNAP)}, ${FULL ? 40 : 10}, 0.2)`));
test("Schüsse und Explosionen knallen in unter 5 ms", async () => {
  // Viele Fassungen: Einzelne Schichten können den Knall überholen und den Schlag verwischen
  for (const [n, L] of Object.entries(await snap)) {
    const slow = Math.max(...L.map((m) => m.rise));
    assert.ok(slow < 5, `${n}: ${slow.toFixed(1)} ms`);
  }
});

test("Je größer das Kaliber, desto mehr Druck und desto dunkler", async () => {
  const S = await sound,
    mid = (n, k) => S[n].reduce((a, m) => a + m[k], 0) / S[n].length;
  for (const n of ["cannon-l", "behemoth", "howitzer", "naval", "boom-m", "boom-l", "bigsink", "thunder-near"])
    assert.ok(mid(n, "bass") > 0.5, `${n}: nur ${mid(n, "bass").toFixed(2)} der Energie unter 120 Hz`);
  for (const n of ["hover", "select", "coin", "shells", "flag", "gull", "page"])
    assert.ok(mid(n, "bass") < 0.1, `${n} dröhnt: ${mid(n, "bass").toFixed(2)}`);
  assert.ok(mid("rifle", "hz") > mid("cannon-s", "hz") && mid("cannon-s", "hz") > mid("cannon-l", "hz"));
  assert.ok(mid("cannon-s", "sec") < mid("cannon-m", "sec") && mid("cannon-m", "sec") < mid("cannon-l", "sec"));
  assert.ok(mid("boom-s", "sec") < mid("boom-m", "sec") && mid("boom-m", "sec") < mid("boom-l", "sec"));
});

test("Im Ausklang schluckt die Luft die Höhen", async () => {
  const S = await sound;
  for (const n of "launcher sam howitzer rockets pods naval torpedo jetgun airburst bigsink thunder-near".split(" "))
    for (const m of S[n])
      assert.ok(m.tail < m.head * 0.85, `${n}: ${Math.round(m.head)} → ${Math.round(m.tail)} Hz`);
});

test("Metall klingt nach, Erde und Wasser rauschen", async () => {
  const S = await sound,
    tone = (n) => S[n].map((m) => m.tone);
  for (const n of ["clang", "bell", "shells", "reload", "name", "build"])
    assert.ok(Math.min(...tone(n)) > 0.6, `${n}: ${tone(n)}`);
  for (const n of ["dirt", "splash-l", "page", "ambush", "surf", "dig"])
    assert.ok(Math.max(...tone(n)) < 0.5, `${n}: ${tone(n)}`);
});

test("Trümmer prasseln unregelmäßig", async () => {
  const S = await sound;
  for (const n of ["debris", "collapse", "ruin"])
    for (const m of S[n]) {
      assert.ok(m.grains > 20, `${n}: nur ${m.grains} Körner`);
      assert.ok(m.uneven > 0.35, `${n} rattert gleichmäßig: ${m.uneven.toFixed(2)}`);
    }
});

// Unter diesen Klängen muss man jeden wiedererkennen
const BLIND = "mg cannon-m howitzer naval flak sam rockets torpedo charge jetgun boom-l splash-l".split(" "),
  blind = still((page) => page.eval(`Lab.many(${JSON.stringify(BLIND)}, ${FULL ? 12 : 4})`));
test("Mit geschlossenen Augen: jede Waffe steht ihren eigenen Fassungen am nächsten", async () => {
  const S = await blind,
    know = FULL ? 6 : 3, // so viele Fassungen sind bekannt, die übrigen werden zugeordnet
    // Merkmale auf vergleichbare Größe gebracht: Verdopplungen der Dauer, Oktaven, Anteile, Dezibel
    mark = ({ sec, hz, tail, bass, tone, loud }) =>
      [2 * Math.log2(sec), 3 * Math.log2(hz), 2 * Math.log2(tail), 6 * bass, 3 * tone, loud / 4],
    mean = (L) => L[0].map((_, i) => L.reduce((a, x) => a + x[i], 0) / L.length),
    known = BLIND.map((n) => [n, mean(S[n].slice(0, know).map(mark))]),
    wrong = [];
  let all = 0;
  for (const n of BLIND)
    for (const m of S[n].slice(know).map(mark)) {
      const far = ([, x]) => Math.hypot(...x.map((v, i) => v - m[i])),
        best = known.reduce((a, b) => (far(b) < far(a) ? b : a))[0];
      all++;
      if (best != n) wrong.push(`${n} → ${best}`);
    }
  // Panzer, Batterie und Schlachtschiff dürfen nie verwechselt werden
  assert.deepEqual(wrong.filter((x) => /^(cannon-m|howitzer|naval) /.test(x)), []);
  assert.ok(wrong.length <= all * 0.05, wrong.join(", "));
});

// ---------- Abspielen ----------
const takes = run(`
  for (const n of ["cannon-m", "select", "boom-l", "blip-holt"])
    await Lab.take(0.1, (D) => {
      const seen = [], make = D.ctx.createBufferSource.bind(D.ctx);
      r[n] = [];
      for (let i = 0; i < 30; i++) {
        let main;
        D.ctx.createBufferSource = () => { const s = make(); main ||= s; return s; };
        Sfx.play(n, { D, delay: i * 9 });
        if (!seen.includes(main.buffer)) seen.push(main.buffer);
        r[n].push(seen.indexOf(main.buffer));
      }
    })`);
test("Nie zweimal dieselbe Fassung hintereinander", async () => {
  for (const [n, L] of Object.entries(await takes)) {
    assert.ok(L.every((v, i) => !i || v != L[i - 1]), `${n}: ${L}`);
    assert.ok(new Set(L).size >= 3, `${n}: nur ${new Set(L).size} Fassungen`);
  }
});

const crowd = run(`
  await Lab.take(0.1, (D) => {
    const N = Sfx.names;
    r.most = 0;
    for (let i = 0; i < 200; i++) {
      Sfx.play(N[(i * 37) % N.length], { D, delay: ((i * 13) % 50) / 50 });
      r.most = Math.max(r.most, Sfx.voices(D));
    }
  });
  await Lab.take(0.1, (D) => {
    for (let i = 0; i < 24; i++) Sfx.play("debris", { D, delay: i * 0.03 });
    r.full = Sfx.voices(D);
    r.big = !!Sfx.play("naval", { D, delay: 0.75 });
    r.after = Sfx.voices(D);
  });
  await Lab.take(0.1, (D) => {
    for (let i = 0; i < 24; i++) Sfx.play("naval", { D, delay: i * 0.03 });
    r.small = !!Sfx.play("debris", { D, delay: 0.75 });
  });
  const one = Lab.measure(await Lab.take(1, (D) => Sfx.play("cannon-s", { D }))),
    five = Lab.measure(await Lab.take(1, (D) => {
      for (let i = 0; i < 5; i++) Sfx.play("cannon-s", { D, delay: i * 0.004 });
      r.twins = Sfx.voices(D);
    }));
  r.sum = five.loud - one.loud`);
test("Höchstens 24 Stimmen, Wichtiges verdrängt Unwichtiges, Gleichzeitiges verschmilzt", async () => {
  const r = await crowd;
  assert.ok(r.most > 15 && r.most <= 24, `${r.most} Stimmen bei 200 Aufrufen`);
  assert.equal(r.full, 24);
  assert.ok(r.big && r.after <= 24, "die Schiffssalve kommt durch");
  assert.equal(r.small, false, "Trümmer verdrängen keine Schiffssalve");
  assert.equal(r.twins, 1);
  assert.ok(r.sum > 0.5 && r.sum < 7, `fünf auf einmal: ${r.sum.toFixed(1)} dB lauter`);
});

const battle = run(`
  Object.assign(r, Lab.measure(await Lab.take(4, (D) =>
    ["naval", "boom-l", "behemoth", "howitzer", "bigsink", "thunder-near", "roar", "boom-m", "rockets", "wave"]
      .forEach((n, i) => Sfx.play(n, { D, delay: i * 0.11 })), false)))`);
test("Auch das lauteste Gefecht übersteuert nicht", async () => {
  const m = await battle;
  assert.equal(m.bad, 0);
  assert.ok(m.peak > 0.3 && m.peak < 0.99, `Spitze ${m.peak}`);
});

const place = run(`
  const side = async (c, z) => {
    const b = await Lab.take(1.2, (D) => Sfx.at("cannon-s", c, z, { D })),
      e = (i) => Lab.sum(b.getChannelData(i).map((x) => x * x));
    return { l: e(0), r: e(1), hz: Lab.measure(b).head };
  };
  r.free = await side(0, 0);
  window.View = { ear: (c, z) => ({ pan: c, gain: z }) };
  Object.assign(r, { left: await side(-1, 1), right: await side(1, 1), far: await side(0, 0.25) });
  await Lab.take(0.1, (D) => (r.gone = Sfx.at("cannon-s", 0, 0, { D })));
  delete window.View`);
test("Klang auf der Karte: Richtung, Nähe, ferne Klänge dumpfer", async () => {
  const r = await place;
  assert.ok(Math.abs(Math.log2(r.free.l / r.free.r)) < 1, "ohne Kamera mittig");
  assert.ok(r.left.l > 8 * r.left.r && r.right.r > 8 * r.right.l, "links und rechts");
  assert.ok(r.far.l + r.far.r < (r.free.l + r.free.r) / 6, "fern ist leiser");
  assert.ok(r.far.hz < r.free.hz * 0.8, `fern ist dumpfer: ${r.free.hz} → ${r.far.hz}`);
  assert.equal(r.gone, null, "außer Hörweite");
});

const loops = run(`
  const b = await Lab.take(3, (D) => {
    Sfx.loop("a", "hover", true, { D });
    Sfx.loop("b", "tracks", true, { D, gain: 0.5 });
    D.ctx.suspend(1).then(() => {
      Sfx.loop("b", "tracks", true, { D, gain: 0.2, rate: 1.2, pan: -1 });
      Sfx.loop("a", "hover", false, { D });
      Sfx.loop("b", "tracks", false, { D });
      D.ctx.resume();
    });
  });
  Object.assign(r, { on: Lab.curve(b)[15], off: Lab.curve(b)[55] })`);
test("Schleifen lassen sich an- und abstellen", async () => {
  const r = await loops;
  assert.ok(r.on > -40, `an: ${r.on} dB`);
  assert.ok(r.off < -85, `aus: ${r.off} dB`);
});

// ---------- Umgebung ----------
const SCENES = {
    ebb: { tide: -1 },
    flood: { tide: 1 },
    storm: { tide: 1, wx: "storm" },
    night: { night: true },
    magma: { biome: "volcanic" },
    ...(FULL && {
      rain: { wx: "rain" },
      snow: { wx: "snow", biome: "arctic" },
      dust: { wx: "dust", biome: "desert" },
      fog: { wx: "fog" },
      jungle: { biome: "tropic" },
      frogs: { biome: "tropic", night: true },
      far: { zoom: 0 },
    }),
  },
  air = still((page) => page.eval(`Lab.scenes(${JSON.stringify(SCENES)}, ${FULL ? 45 : 14})`));
test("Umgebung: Ebbe fern, Flut voll, Sturm am lautesten, nichts wiederholt sich", async () => {
  const r = await air;
  for (const [k, m] of Object.entries(r)) {
    assert.equal(m.bad, 0, k);
    assert.ok(m.mean > -56 && m.mean < -10, `${k}: ${m.mean.toFixed(1)} dB`);
    // Mit den voreingestellten Reglern (0,6 und 0,85, beide quadriert) bleibt sie weit unter dem Gefecht
    assert.ok(m.peak * 0.6 ** 2 * 0.85 ** 2 < 0.5, `${k}: Spitze ${m.peak}`);
    assert.ok(m.swing > 2.5, `${k} steht still: ${m.swing.toFixed(1)} dB`);
    if (FULL) assert.ok(m.echo < 0.75, `${k} wiederholt sich: ${m.echo.toFixed(2)}`);
  }
  assert.ok(r.flood.mean > r.ebb.mean + 4, "die Flut ist voller als die Ebbe");
  assert.ok(r.storm.mean > r.flood.mean + 4, "der Sturm übertönt die Flut");
  assert.ok(Object.values(r).every((m) => m.mean <= r.storm.mean), "nichts ist lauter als der Sturm");
});

const load = still((page) => page.eval(`Sfx.stats()`)); // jeder Klang ist gerechnet und war zu hören

// ---------- Echter Ton ----------
const LIVE = "naval boom-l boom-m howitzer cannon-m rockets mg debris shells splash-l clang bell tracks select"
  .split(" ");
const live = loud(async (page) => {
  const out = {};
  await lab(page);
  await page.eval(`(async () => {
    Snd.on();
    await Sfx.ready(${JSON.stringify(LIVE)});
    const A = Snd.live.ctx.createAnalyser(), b = new Float32Array((A.fftSize = 8192));
    Snd.live.out.connect(A);
    window.level = () => {
      A.getFloatTimeDomainData(b);
      return 10 * Math.log10(Lab.sum(b.map((x) => x * x)) / b.length + 1e-14);
    };
  })()`);
  // Die Umgebung holt sich ihre Bausteine selbst und setzt ein, sobald sie da sind
  await page.eval(`Sfx.amb({ tide: 1, wx: "storm", night: false, biome: "temperate", zoom: 1 })`);
  await page.waitFor(`level() > -50`, 10000);
  await sleep(700);
  out.amb = await page.eval(`level()`);
  out.ambMs = await page.eval(`(() => {
    const t = performance.now();
    for (let i = 0; i < 2000; i++) Sfx.amb({ tide: Math.sin(i / 99) });
    return (performance.now() - t) / 2000;
  })()`);
  out.most = await page.eval(`(() => {
    const L = ${JSON.stringify(LIVE)};
    let most = 0;
    for (let i = 0; i < 200; i++) {
      Sfx.play(L[(i * 5) % L.length], { delay: (i % 25) * 0.03 });
      most = Math.max(most, Sfx.voices());
    }
    return most;
  })()`);
  await sleep(400);
  out.fight = await page.eval(`level()`);
  await page.eval(`Sfx.play("boom-l"); Sfx.loop("a", "tracks", true)`);
  await sleep(250);
  out.duck = await page.eval(`Snd.live.duck.gain.value`);
  // Umgebung, Schleife und Gefecht zugleich abstellen: Danach darf nur der Hall verklingen
  await page.eval(`Sfx.stopAll(0.1)`);
  out.left = await page.eval(`Sfx.voices()`);
  const t = performance.now();
  await page.waitFor(`level() < -70`, 8000);
  out.hush = (performance.now() - t) / 1000;
  // Angehaltener Ton: nichts ansammeln
  await page.eval(`Snd.live.ctx.suspend()`);
  out.asleep = await page.eval(`(() => {
    for (let i = 0; i < 50; i++) Sfx.play("cannon-m", { delay: i * 0.05 });
    return Sfx.voices();
  })()`);
  out.quiet = await page.eval(`(Snd.quiet = true, String(Sfx.play("naval")))`);
  return { ...out, errors: [...page.errors] };
});
test("Live: Stimmen begrenzt, Musik weicht aus, alles lässt sich abstellen", async () => {
  const r = await live;
  assert.ok(r.amb > -45, `Umgebung ${r.amb} dB`);
  assert.ok(r.ambMs < 0.3, `amb() kostet ${r.ambMs} ms je Bild`);
  assert.ok(r.most > 15 && r.most <= 24, `${r.most} Stimmen`);
  assert.ok(r.fight > -35, `Gefecht: ${r.fight} dB`);
  assert.ok(r.duck < 0.8, `Musik bei ${r.duck}`);
  assert.equal(r.left, 0, "Stimmen nach stopAll");
  assert.ok(r.hush < 4.5, `${r.hush.toFixed(1)} s bis zur Stille`);
  assert.ok(r.asleep <= 2, `${r.asleep} Stimmen im Schlaf`);
  assert.equal(r.quiet, "null");
  assert.deepEqual(r.errors, []);
});

// Der Browser rechnet den Ton in Blöcken und schiebt den Grundwert eines Reglers manchmal in den nächsten. Beginnt die Kurve
// einer Fahrt davor, bricht er ab, und die Fahrt bleibt stumm. Erzwingen lässt sich das nicht, also liegt hier an jedem
// Regler von vornherein ein Wert kurz in der Zukunft.
const rides = loud(async (page) => {
  await lab(page);
  return page.eval(`(async () => {
    const l = Sfx.names.filter((n) => Sfx.info(n).loop),
      D = Snd.on(),
      P = BaseAudioContext.prototype,
      mute = [];
    await Sfx.ready();
    while (!(D.ctx.currentTime > 0.1)) await new Promise((ok) => setTimeout(ok, 20));
    for (const [k, p] of [["createGain", "gain"], ["createStereoPanner", "pan"], ["createBufferSource", "playbackRate"]]) {
      const make = P[k];
      P[k] = function () {
        const n = make.call(this);
        n[p].setValueAtTime(n[p].value, this.currentTime + 0.1);
        return n;
      };
    }
    for (const n of l) {
      try {
        if (!Sfx.play(n)) mute.push(n);
      } catch (e) {
        mute.push(n + ": " + e.message);
      }
      Sfx.stopAll(0.01);
    }
    return { n: l.length, mute };
  })()`);
});
test("Jede Fahrt ist zu hören, auch wenn der Browser einen Regler schon weitergeschoben hat", async () => {
  const r = await rides;
  assert.ok(r.n > 10, `${r.n} Fahrten`);
  assert.deepEqual(r.mute, []);
});

// ---------- Vorrechnen ----------
const lone = loud(async (page) => {
  await lab(page, `window.Worker = undefined`);
  const s = await page.eval(`(async () => {
    await Sfx.ready(${FULL ? "" : `["select", "cannon-m"]`});
    let ok;
    await Lab.take(1, (D) => (ok = !!Sfx.play("cannon-m", { D })));
    return { ...Sfx.stats(), ok };
  })()`);
  return { ...s, errors: [...page.errors] };
});
test("Vorrechnen: im Worker ohne Ruckler, zur Not auch ohne Worker, unter 40 MB", async () => {
  const m = await made,
    r = await lone;
  assert.equal(m.count, Object.values(Sfx.list).reduce((a, b) => a + b, 0));
  assert.equal(m.block, 0, "der Hauptthread rechnet nicht mit");
  assert.ok((await load).mb > 20 && (await load).mb < 40, `${(await load).mb} MB`);
  assert.ok(r.ok && r.block > 0, "ohne Worker rechnet der Hauptthread");
  assert.deepEqual(r.errors, []);
});

const board = loud(async (page) => {
  page.errors.length = 0;
  await page.goto(pathToFileURL(join(ROOT, "tests/dev/sfx.html")).href);
  await page.waitFor(`document.body.dataset.ready == "1"`, 20000);
  await page.clickOn("[data-play=select]");
  return { n: await page.eval(`document.querySelectorAll("[data-play]").length`), errors: [...page.errors] };
});
test("Klangtafel läuft per Doppelklick (file://)", async () => {
  assert.deepEqual(await board, { n: Sfx.names.length, errors: [] });
});

// Die meisten Tongeräte laufen mit 48 kHz, die Klänge sind mit 44,1 kHz gerechnet. Verträgt sich das nicht, bleibt
// das ganze Spiel stumm. frei: Der Browser erfüllt den Wunsch von audio.js nach 44,1 kHz, stur: Er bleibt bei 48.
const fast = loud(async (page) => {
  const out = {};
  for (const [k, o] of Object.entries({ frei: "{ sampleRate: 48000, ...o }", stur: "{ ...o, sampleRate: 48000 }" })) {
    await lab(page, `{
      const AC = AudioContext;
      window.AudioContext = class extends AC { constructor(o) { super(${o}); } };
    }`);
    out[k] = await page.eval(`(async () => {
      const D = Snd.on();
      await Sfx.ready("cannon-m");
      return D ? [D.ctx.sampleRate, !!Sfx.play("cannon-m")] : "stumm";
    })()`);
  }
  return out;
});
test("Ton auch auf Geräten mit 48 kHz", async () => {
  assert.deepEqual(await fast, { frei: [44100, true], stur: [48000, true] });
});
