// Klang-Grundlage: AudioContext, Mischpult, Hall, Begrenzer und vorgerechnete Klänge.
// Musik (score.js) und Geräusche (sfx.js) bauen darauf auf. Alles entsteht im Browser, es gibt keine
// Audiodateien. Dasselbe Mischpult läuft live und offline (Snd.bounce), damit Tests messen können.
//
//   music ─ duck ─┐
//   sfx ─── dim ──┤
//   amb ──────────┼─► Regler je Gruppe ─► sum ─► glue (Kompressor) ─► lim (Begrenzer) ─► clip ─► out
//   ui ───────────┘                        ▲
//   wet.music, wet.sfx … ─► Regler ─► hall ┘   (Faltungshall, je Gruppe ein eigener Zugang)
const Snd = (() => {
  const KEY = "tidewar-sound",
    BUS = ["music", "sfx", "amb", "ui"];
  let live = null, // Mischpult des laufenden AudioContext
    vol = { master: 0.85, music: 0.7, sfx: 0.85, amb: 0.6, ui: 0.7 },
    far = 1, // wie laut das Gefecht zu hören ist, siehe dim()
    quiet = false;
  try {
    vol = { ...vol, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch (x) {}
  // Grundmischung im Spiel, gemessen in echten Gefechten: Bei gleichen Reglern liegt die Musik etwa 5 dB unter den
  // Einschlägen und in Planungsphasen vorn. Offline (bounce) gelten nur die angegebenen Regler.
  const MIX = { master: 1, music: 1.3, sfx: 0.85, amb: 1.15, ui: 1 },
    lev = (b) => vol[b] ** 2 * MIX[b];

  // ---------- Zufall: gleiche Klänge bei jedem Start ----------
  const dice = (s) => () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ---------- Vorgerechnete Klänge ----------
  const bufs = new Map();
  /** AudioBuffer aus einer Funktion f(i, t, kanal) => Wert. key: zum Wiederverwenden. */
  function wave(key, sec, f, ch = 1, rate = 44100) {
    if (bufs.has(key)) return bufs.get(key);
    const n = Math.max(1, Math.round(sec * rate)),
      b = new AudioBuffer({ length: n, numberOfChannels: ch, sampleRate: rate });
    for (let c = 0; c < ch; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = f(i, i / rate, c);
    }
    bufs.set(key, b);
    return b;
  }
  /** Rechnet einen Klang mit Web-Audio-Knoten vor: f(ctx, ziel) baut den Graphen auf. */
  function bake(key, sec, f, ch = 1, rate = 44100) {
    if (!bufs.has(key)) {
      const o = new OfflineAudioContext(ch, Math.max(1, Math.round(sec * rate)), rate);
      f(o, o.destination);
      bufs.set(
        key,
        o.startRendering().then((b) => (bufs.set(key, b), b)),
      );
    }
    return Promise.resolve(bufs.get(key));
  }
  /** Rauschen: "white", "pink" oder "brown", 4 s, nahtlos genug zum Schleifen. */
  function noise(type = "white") {
    const r = dice(type.length * 7919),
      s = [0, 0, 0, 0, 0, 0, 0];
    let l = 0;
    return wave("noise-" + type, 4, () => {
      const w = r() * 2 - 1;
      if (type == "white") return w;
      if (type == "brown") {
        l = (l + 0.02 * w) / 1.02;
        return l * 3.5;
      }
      s[0] = 0.99886 * s[0] + w * 0.0555179;
      s[1] = 0.99332 * s[1] + w * 0.0750759;
      s[2] = 0.969 * s[2] + w * 0.153852;
      s[3] = 0.8665 * s[3] + w * 0.3104856;
      s[4] = 0.55 * s[4] + w * 0.5329522;
      s[5] = -0.7616 * s[5] - w * 0.016898;
      const v = s[0] + s[1] + s[2] + s[3] + s[4] + s[5] + s[6] + w * 0.5362;
      s[6] = w * 0.115926;
      return v * 0.11;
    });
  }
  /** Raumantwort: frühe Reflexionen, dann dichter Nachhall, der oben schneller verklingt.
      rate: ein Faltungshall nimmt nur Klänge mit der Rate seines Kontexts an. */
  function room(sec = 2.8, dark = 0.55, rate = 44100) {
    const r = dice(4242),
      lp = [0, 0],
      early = [];
    for (let i = 0; i < 14; i++) early.push([0.008 + r() * 0.07, (r() * 2 - 1) * 0.7, i & 1]);
    return wave(
      "room-" + sec + dark + "-" + rate,
      sec,
      (i, t, c) => {
        const a = Math.min(0.985, dark + (t / sec) * (0.97 - dark)),
          w = (r() * 2 - 1) * Math.pow(10, (-3 * t) / sec) * Math.min(1, t / 0.02);
        lp[c] = lp[c] * a + w * (1 - a);
        let v = lp[c] * 2.2;
        for (const [et, ev, ec] of early) if (ec == c && Math.abs(t - et) < 0.00004) v += ev;
        return v;
      },
      2,
      rate,
    );
  }

  // ---------- Mischpult ----------
  function desk(ctx, lv) {
    const l = (b) => (lv ? lv[b] ** 2 : lev(b)),
      g = (v = 1, to) => {
        const n = ctx.createGain();
        n.gain.value = v;
        if (to) n.connect(to);
        return n;
      },
      clip = ctx.createWaveShaper(),
      lim = ctx.createDynamicsCompressor(),
      glue = ctx.createDynamicsCompressor(),
      out = g(1, ctx.destination);
    // Weicher Anschlag kurz vor Vollaussteuerung: Spitzen über 1 sind damit unmöglich
    const N = 2048,
      cv = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1)) * 2 - 1,
        a = Math.abs(x);
      cv[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.17 * Math.tanh((a - 0.8) / 0.17));
    }
    clip.curve = cv;
    clip.connect(out);
    Object.entries({ threshold: -4, knee: 2, ratio: 20, attack: 0.002, release: 0.09 }).forEach(
      ([k, v]) => (lim[k].value = v),
    );
    Object.entries({ threshold: -20, knee: 16, ratio: 2.2, attack: 0.02, release: 0.22 }).forEach(
      ([k, v]) => (glue[k].value = v),
    );
    glue.connect(lim);
    lim.connect(clip);
    const sum = g(l("master"), glue),
      conv = ctx.createConvolver(),
      D = { ctx, out, sum, bus: {}, wet: {}, vol: {}, hall: g(1, conv), duck: null, dim: null };
    conv.normalize = true;
    conv.buffer = room(undefined, undefined, ctx.sampleRate);
    conv.connect(g(0.9, sum));
    // Jede Gruppe hat ihren eigenen Weg in den Hall (D.wet), damit er dem Lautstärkeregler folgt (beide in D.vol)
    for (const b of BUS) {
      D.bus[b] = g(l(b), sum);
      D.wet[b] = g(l(b), D.hall);
      D.vol[b] = [D.bus[b], D.wet[b]];
    }
    // Zwei Blenden davor: duck zieht die Musik unter laute Effekte, dim rückt das Gefecht in die Ferne (Titelbild)
    D.duck = g(1, D.bus.music);
    D.dim = [g(1, D.bus.sfx), g(1, D.wet.sfx)];
    D.music = D.duck;
    D.sfx = D.dim[0];
    D.wet.sfx = D.dim[1];
    D.amb = D.bus.amb;
    D.ui = D.bus.ui;
    return D;
  }

  // ---------- Live ----------
  /** Startet den Ton. Browser erlauben das erst nach einer Eingabe – deshalb bei jedem Klick aufrufen. */
  function on() {
    if (quiet) return null;
    if (!live) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      // Alle Klänge sind mit 44,1 kHz gerechnet: Läuft der Kontext genauso, wandelt der Browser nur einmal am Ende
      for (const o of [{ latencyHint: "interactive", sampleRate: 44100 }, { latencyHint: "interactive" }, {}])
        try {
          live = desk(new AC(o));
          for (const n of live.dim) n.gain.value = far;
          break;
        } catch (x) {}
      if (!live) return null;
    }
    if (live.ctx.state == "suspended" && !document.hidden) live.ctx.resume();
    return live;
  }
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(vol));
    } catch (x) {}
  };
  /** Lautstärke lesen oder setzen: volume("music", 0.5). b = master · music · sfx · amb · ui. */
  function volume(b, v) {
    if (v == null) return vol[b];
    vol[b] = Math.max(0, Math.min(1, v));
    if (live)
      for (const n of b == "master" ? [live.sum] : live.vol[b])
        n.gain.setTargetAtTime(lev(b), live.ctx.currentTime, 0.04);
    save();
    return vol[b];
  }
  /** Zieht die Musik für sec Sekunden auf den Anteil to herunter, damit Effekte durchkommen. */
  function duck(to = 0.45, sec = 0.6) {
    if (!live) return;
    const p = live.duck.gain,
      t = live.ctx.currentTime;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(to, t, 0.03);
    p.setTargetAtTime(1, t + sec, 0.35);
  }
  /** Rückt die Geräusche des Gefechts auf den Anteil v zurück; gilt auch, wenn der Ton erst später angeht. */
  function dim(v, sec = 1) {
    far = v;
    if (live) for (const n of live.dim) n.gain.setTargetAtTime(v, live.ctx.currentTime, sec / 3);
  }
  if (typeof document != "undefined")
    document.addEventListener("visibilitychange", () => {
      if (!live) return;
      if (document.hidden) live.ctx.suspend();
      else if (!quiet) live.ctx.resume();
    });

  // ---------- Messen ----------
  /** Rechnet sec Sekunden offline aus: f(mischpult) plant die Klänge. Liefert den AudioBuffer. */
  async function bounce(sec, f, lv) {
    const o = new OfflineAudioContext(2, Math.round(sec * 44100), 44100),
      D = desk(o, lv || { master: 1, music: 1, sfx: 1, amb: 1, ui: 1 });
    await f(D);
    return o.startRendering();
  }

  return {
    BUS,
    MIX,
    dice,
    wave,
    bake,
    noise,
    room,
    desk,
    on,
    volume,
    duck,
    dim,
    bounce,
    get live() {
      return live;
    },
    get ctx() {
      return live && live.ctx;
    },
    /** Stummschaltung, solange true (z. B. in Tests). */
    set quiet(v) {
      if (quiet == v) return;
      quiet = v;
      if (v && live) live.ctx.suspend();
      if (!v) on();
    },
    get quiet() {
      return quiet;
    },
  };
})();
