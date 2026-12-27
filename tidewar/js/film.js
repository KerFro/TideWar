// Vorspann der Kampagne: Was in der Nacht vor der ersten Mission am Keeper's Point geschah. Gedreht mit der Grafik des
// Spiels auf der Karte dieser Mission, geschnitten auf die Takte des Stücks „film“ (score.js). Die Partie muss vorher
// beendet sein; Karte und Bildschleife gehören solange dem Vorspann (main.js, film).
//
//   Film.able()        läuft nur in der 3D-Darstellung
//   Film.play()        → Versprechen: true am Ende und nach dem Überspringen, false nach Film.stop()
//   Film.skip()        überspringen: Bild und Musik blenden kurz aus
//   Film.stop()        sofort Schluss, weil etwas anderes auf den Tisch kommt (Einladung, flache Karte)
//   Film.frame(rt)     je Bild statt Cinema.frame und View.frame
//   Film.active        läuft gerade
//   Film.t  Film.len   Stelle und Länge in s
//   Film.go(t)         spult ohne Musik an die Stelle t (Tests, Standbilder) → Versprechen
//
// Escape und der Knopf überspringen sofort. Jede andere Taste und jeder Klick zeigt erst den Knopf, der zweite gilt.
const Film = (() => {
  const BAR = 240 / 72, // s je Takt: 72 Schläge in der Minute, vier je Takt
    { PI, min, max, hypot, atan2 } = Math,
    clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x),
    lerp = (a, b, k) => a + (b - a) * k,
    soft = (k) => k * k * (3 - 2 * k);

  // ---------- Drehbuch ----------
  // Weltpunkte [x, z] auf der Karte der ersten Mission: x nach Osten, z nach Süden, ein Feld ist 1,73 breit. Der Leuchtturm
  // steht bei (22.7, 5.5), der Strand der Liga bei x = 7, dazwischen liegt bei x 8.7 bis 16.4 die Sandbank. Der Pakt landet
  // am Südstrand der Insel um (20, 9.5).
  //   n     Länge in Takten                      h      Stunde oder [von, bis] (16 je Tag, Nacht 10 bis 14)
  //   wx    Wetter                               tide   Pegel −1, 0, 1 · to: Pegel, auf den er in der Einstellung läuft
  //   dark  Die Lampe im Turm ist aus            own    wem der Turm gehört (sonst der Liga)
  //   cam   [[Takt, Auge, Blickpunkt, Bildwinkel, open], …], dazwischen gleitet die Kamera · tall: Blickpunkt im Hochformat
  //   lens  [[Takt, scharfer Punkt, Unschärfe 0..1], …]: Ab dem Takt zieht die Schärfe dorthin; statt eines Punktes die Nummer
  //         einer Einheit aus U, dann geht sie mit · hand: Unruhe der Handkamera
  //   U     [Einheit, Seite, Weg, { yaw, s: Sekunden für den Weg, wait }]; ein Weg aus einem Punkt heißt: steht dort
  //   say   [ab Takt, bis Takt, Zeile]           on     [[Takt, Funktion], …]
  const L = 1,
    PACT = 2;
  const SHOTS = [
    // Das Licht: flach über die dunkle See, der Strahl streicht über das Wasser
    {
      n: 2,
      h: 12.1,
      cam: [[0, [30.6, 0.62, 15.2], [22.9, 1.25, 5.5], 0.52], [2, [27.4, 0.86, 13.4], [22.7, 1.35, 5.5], 0.5]],
      lens: [[0, [22.7, 1.3, 5.5], 0.34]],
      U: [["P", L, [[25.2, -0.3], [22, 0.6], [19, 1.4]], { s: 13 }]],
      say: [0.35, 1.9, "For forty years there was a light on Keeper’s Point."],
      on: [[0.12, () => say("foghorn", 0.5)]],
    },
    // Ebbe im Zeitraffer: Aus dem Wasser steigt der Weg
    {
      n: 2,
      h: [1.2, 4.6],
      tide: 0,
      to: -1,
      cam: [[0, [7.6, 1.25, 8.2], [20, 0.95, 5.9], 0.6], [2, [9.6, 0.95, 7.5], [21.5, 1.05, 5.8], 0.56]],
      lens: [[0, [16, 0.4, 6.5], 0.14], [1.35, [12.5, 0.2, 6.8], 0.24]],
      U: [["m", L, [[8.4, 6.9], [11.5, 6.8], [15, 7]], { s: 6.6, wait: 1.1 }], ["R", L, [[7.4, 5.6], [11, 5.7], [18, 5.9]], { s: 5, wait: 2.5 }]],
      say: [0.2, 1.85, "Twice a day the sea goes out, and you can walk to it."],
      on: [[0, () => say("ebb", 0.8)], [0.5, () => say("gull", 0.6)], [1.3, () => say("gull", 0.4)]],
    },
    // Flut in der Dämmerung, die Lampe geht an
    {
      n: 2,
      h: [8.7, 10],
      tide: -1,
      to: 1,
      dark: 1,
      cam: [[0, [33.4, 0.85, 8.4], [22.7, 1.15, 5.6], 0.56], [2, [32.2, 0.95, 8.1], [22.7, 1.2, 5.6], 0.52]],
      lens: [[0, [22.7, 1.2, 5.6], 0.3]],
      say: [0.2, 1.85, "Twice a day it comes back. The times hang in every kitchen."],
      on: [[0, () => say("flood", 0.8)], [0.75, () => (S.dark = 0)]],
    },
    // Letzte Nacht: Die Lampe stirbt, mit ihr die Musik
    {
      n: 2,
      h: 12.4,
      cam: [[0, [25.4, 1.6, 8.6], [22.66, 1.92, 5.5], 0.42], [2, [24.8, 1.66, 8], [22.68, 1.95, 5.5], 0.38]],
      lens: [[0, [22.7, 1.9, 5.5], 0.42]],
      say: [1.05, 1.95, "Last night, the light went out."],
      on: [[0.75, () => ((S.dark = 1), say("stun", 0.5))]],
    },
    // Drei Uhr früh: Blitze zeigen, was im Dunkeln herankommt
    {
      n: 1,
      h: 12.7,
      wx: "storm",
      dark: 1,
      cam: [[0, [32.5, 0.62, 14.6], [23.2, 0.9, 6.5], 0.6], [1, [31.6, 0.62, 14.2], [22.9, 0.9, 6.5], 0.6]],
      lens: [[0, [22.7, 1, 6.5], 0.4], [0.3, 3, 0.3]],
      hand: 0.7,
      U: [
        ["C", PACT, [[28.6, 12.7], [24, 11.4]], { s: 9 }],
        ["C", PACT, [[26.4, 14.4], [21.4, 12.2]], { s: 9 }],
        ["Y", PACT, [[33, 9.6], [28.8, 9.9]], { s: 12 }],
        ["C", PACT, [[31.4, 13.4], [27, 12.2]], { s: 10 }],
      ],
      on: [[0.25, () => bolt(17.6, 1.5)], [0.75, () => bolt(29.5, 2.5)]],
    },
    {
      n: 1,
      h: 12.7,
      wx: "storm",
      dark: 1,
      cam: [[0, [20.5, 0.4, 12.6], [22.8, 0.75, 6.5], 0.74], [1, [20.75, 0.42, 12.2], [22.8, 0.8, 6.5], 0.74]],
      lens: [[0, 0, 0.24]],
      hand: 0.8,
      tall: [22.5, 0.9, 6],
      U: [
        ["T", PACT, [[21.75, 10.9], [22.1, 8.9]], { s: 4.6 }],
        ["T", PACT, [[21.4, 11.5], [21.3, 9.6]], { s: 4.6, wait: 0.15 }],
        ["C", PACT, [[24.4, 10.6], [23.5, 10.1]], { s: 4 }],
      ],
      say: [0.01, 0.99, "At three in the morning, the Cinder Pact came ashore."],
      on: [[0.25, () => bolt(26.5, 0.5)], [0.8, () => bolt(19.5, -1)]],
    },
    // Vier Schläge, vier Bilder
    {
      n: 0.25,
      h: 12.8,
      wx: "storm",
      dark: 1,
      cam: [[0, [19.2, 0.4, 8.3], [21, 0.52, 10.2], 0.8], [0.25, [19.1, 0.42, 8.2], [20.9, 0.52, 10.1], 0.8]],
      lens: [[0, [20.6, 0.4, 9.8], 0.4]],
      hand: 1,
      U: [["M", PACT, [[21, 10.2], [18.9, 8.2]], { s: 2.6 }], ["T", PACT, [[21.9, 9.6], [20.2, 8.2]], { s: 2.4 }]],
      on: [[0.02, () => boom([21.6, 10.8], 1.1)]],
    },
    {
      n: 0.25,
      h: 12.8,
      wx: "storm",
      dark: 1,
      cam: [[0, [31.2, 0.55, 14.2], [28.2, 0.62, 11.4], 0.66], [0.25, [31.1, 0.55, 14.1], [28.1, 0.62, 11.4], 0.66]],
      lens: [[0, [29, 0.5, 11.6], 0.36]],
      hand: 1,
      U: [["Y", PACT, [[29.4, 11.7], [27.6, 11.3]], { s: 6 }], ["K", L, [[19.5, 9]], {}]],
      on: [[0.01, () => shoot(0, 1)]],
    },
    {
      n: 0.25,
      h: 12.8,
      wx: "storm",
      dark: 1,
      cam: [[0, [13.4, 0.5, 12.6], [17.4, 0.62, 9.6], 0.6], [0.25, [13.5, 0.5, 12.5], [17.4, 0.62, 9.6], 0.6]],
      lens: [[0, [17, 0.4, 11.3], 0.36]],
      hand: 1,
      tall: [17, 0.75, 11],
      U: [["P", L, [[17.6, 11.3], [15.4, 11.2]], { s: 2.4 }]],
      on: [[0.03, () => lose(0)]],
    },
    {
      n: 0.25,
      h: 12.8,
      wx: "storm",
      dark: 1,
      cam: [[0, [25.6, 0.5, 8.7], [23, 1, 5.9], 0.8], [0.25, [25.5, 0.5, 8.6], [23, 1, 5.9], 0.8]],
      lens: [[0, [24, 0.7, 7.1], 0.4]],
      hand: 1,
      U: [["b", PACT, [[24.6, 6.6], [23.4, 7.6]], { s: 3 }]],
      on: [[0.02, () => bolt(23.6, 3)]],
    },
    // Morgen: Die Liga steht am Strand, das Licht ist aus. Dann hebt die Kamera ab, und die Welt wird zum Modell auf dem Tisch
    {
      n: 4,
      h: [14.75, 15.35],
      dark: 1,
      own: PACT,
      cam: [
        [0, [4.1, 0.78, 8.3], [19, 0.95, 5.9], 0.6, 1],
        [1, [3.7, 0.92, 8.6], [19, 0.95, 5.9], 0.6, 1],
        [2.1, [6.5, 7, 20.5], [19.4, 0.3, 6.2], 0.6, 0.94],
        [3.1, [18.8, 20, 33.4], [19.5, 0, 0.8], 0.6, 0],
        [4, [19.5, 20.6, 34], [19.5, 0, 0.6], 0.6, 0],
      ],
      // Erst die Leute am Strand, dann das Ziel am Horizont, zuletzt das Modell auf dem Tisch
      lens: [[0, [6.2, 0.5, 7.4], 0.5], [0.42, [22.7, 1.2, 5.5], 0.42], [1.3, [20, 0.6, 6], 0.16]],
      U: [
        ["K", L, [[6.4, 6.2]], { yaw: -0.05 }],
        ["T", L, [[5.7, 7.2]], { yaw: -0.1 }],
        ["L", L, [[6.9, 9.4]], { yaw: -0.25 }],
        ["T", L, [[5.5, 9]], { yaw: -0.15 }],
        ["E", L, [[7, 5.2]], { yaw: 0.1 }],
      ],
      say: [0.15, 0.95, "Somebody has to go and light it again."],
      on: [[0.1, () => say("gull", 0.5)], [1.7, () => title(1)]],
    },
  ];
  let sum = 0;
  for (const s of SHOTS) (s.at = sum), (sum += s.n);
  const LEN = sum * BAR,
    IN = 1.1, // s Aufblende
    OUT = 0.9; // s Abblende

  // ---------- Zustand ----------
  let S = null, // Stand der Karte
    t = 0,
    cur = -1, // laufende Einstellung
    fresh = false, // erstes Bild nach einem Schnitt: Schärfe steht sofort
    next = 0, // nächster Eintrag in on
    figs = [], // Figuren der Einstellung in der Reihenfolge von U
    done = null, // erfüllt das Versprechen von play
    out = 0, // > 0: blendet nach dem Überspringen aus, s bis zum Ende
    warned = -9, // Zeitpunkt des ersten Tastendrucks
    born = 0, // ms, seit wann der Vorspann läuft
    hold = 0, // s, die das Bild noch schwarz bleibt, weil die Musik nicht fertig ist
    pads = "", // zuletzt gedrückte Knöpfe des Gamepads
    box = null;
  const $ = (q) => box.querySelector(q),
    calm = () => Tween.calm();

  // ---------- Handwerk ----------
  const say = (n, gain = 1, pan = 0) => Sfx.play && Sfx.play(n, { gain, pan }),
    ground = (k, x, z) => (UN[k].sea ? Terrain.level : Terrain.h(x, z)),
    top = (x, z) => max(Terrain.h(x, z), Terrain.level),
    bolt = (x, z) => Fx.bolt(x, z);
  /** Einschlag bei [x, z], mit Klang. */
  function boom([x, z], size) {
    const h = Hex.from(x, z);
    Fx.burst("big", [x, top(x, z) + 0.1, z], { size });
    Sfx.at("boom-l", h.c, h.r);
  }
  /** Figur i feuert auf Figur j. */
  const shoot = (i, j) => View.volley(figs[i], figs[j], { n: 5, hp: 5, S, ds: 4 });
  /** Figur i geht verloren. */
  const lose = (i) => {
    boom([figs[i].x, figs[i].z], 1.2);
    View.fall(figs[i]);
  };
  const title = (on) => box.classList.toggle("in-title", !!on);
  /** Wert der Kamera zwischen den Stützpunkten i und i + 1: läuft glatt durch alle Punkte und schwingt nicht über. */
  function path(K, i, k, f) {
    const n = K.length - 1,
      rise = (j) => (f(K[j + 1]) - f(K[j])) / (K[j + 1][0] - K[j][0]),
      slope = (j) => {
        if (!j || j == n) return j ? 0 : rise(0); // am Ende sanft zum Stehen
        const a = rise(j - 1),
          b = rise(j);
        return a * b > 0 ? (2 * a * b) / (a + b) : 0;
      },
      h = K[i + 1][0] - K[i][0],
      q = k * k,
      c = q * k;
    return (2 * c - 3 * q + 1) * f(K[i]) + (c - 2 * q + k) * h * slope(i) + (3 * q - 2 * c) * f(K[i + 1]) + (c - q) * h * slope(i + 1);
  }
  function aim(s, b) {
    const K = s.cam,
      // „Weniger Bewegung“: Jede Einstellung ist ein Standbild
      at = calm() ? (s.n > 2 ? (b < 1 ? 0.5 : s.n) : s.n / 2) : b;
    let i = 0;
    while (i < K.length - 2 && at >= K[i + 1][0]) i++;
    const k = clamp((at - K[i][0]) / (K[i + 1][0] - K[i][0])),
      v = (n) => [0, 1, 2].map((j) => (K.length > 2 ? path(K, i, k, (q) => q[n][j]) : lerp(K[0][n][j], K[1][n][j], k))),
      one = (n, d) => lerp(K[i][n] ?? d, K[i + 1][n] ?? d, soft(k)),
      eye = v(1);
    eye[1] = max(eye[1], top(eye[0], eye[2]) + 0.16);
    const see = (innerWidth < innerHeight && s.tall) || v(2),
      [, spot = see, dof = 0.3] = s.lens.findLast((l) => at >= l[0]) || [],
      f = figs[spot],
      focus = f ? [f.x, f.y + 0.2, f.z] : spot;
    Stage.film({ eye, at: see, fov: one(3, 0.6), open: clamp(one(4, 1)), focus, dof, hand: s.hand || 0.12 }, fresh);
    fresh = false;
  }
  const tide = (v) => {
    S.tide = { on: 1, intro: [], loop: [[v, 99]] };
    Rules.touch(S);
  };
  /** Weg über Land mit der Höhe alle paar Schritte: Sonst schweben die Figuren über Mulden. */
  function way(k, P) {
    const o = [];
    P.forEach(([x, z], i) => {
      const [a, b] = P[i - 1] || [x, z],
        n = UN[k].sea || !i ? 1 : Math.ceil(hypot(x - a, z - b) / 0.4);
      for (let j = 1; j <= n; j++) o.push([lerp(a, x, j / n), lerp(b, z, j / n)]);
    });
    return o.map(([x, z]) => [x, z, ground(k, x, z)]);
  }
  /** Schnitt: Licht, Wetter, Wasser und Figuren der Einstellung i stehen ab dem nächsten Bild. */
  function cut(i) {
    const s = SHOTS[i];
    cur = i;
    next = 0;
    fresh = true;
    S.hour = [].concat(s.h)[0];
    S.wx = { k: s.wx || "clear" };
    S.dark = s.dark ? 1 : 0;
    for (const g of S.G) if (g.look) g.o = s.own || 1;
    tide(s.tide || 0);
    S.U = (s.U || []).map(([k, p, P]) => {
      const { c, r } = Hex.from(...P[0]);
      return Sim.unit(S, { k, p, c: clamp(c, 0, S.W - 1), r: clamp(r, 0, S.H - 1) });
    });
    View.cut();
    figs = S.U.map((u, n) => {
      const [k, , P, o = {}] = s.U[n],
        f = View.units.get(u.id),
        [a, b = a] = P;
      Object.assign(f, { x: a[0], z: a[1], base: null, yaw: o.yaw ?? atan2(b[1] - a[1], b[0] - a[0]), smoke: 0 });
      f.y = ground(k, ...a);
      if (P.length > 1)
        Army.drive(f, way(k, P), { ms: (o.s || s.n * BAR + 1) * 1000, wait: (o.wait || 0) * 1000 });
      return f;
    });
    if (s.to != null) tide(s.to);
    Sfx.amb && Sfx.amb({ tide: s.to ?? s.tide ?? 0, wx: S.wx.k, night: s.h > 10 && s.h < 14, biome: S.biome, zoom: 0.8 });
    // Kommt die Musik erst jetzt in Gang, steigt sie mit dem passenden Abschnitt ein
    if (Score.at("film") == null) {
      const n = Score.part("film", s.at * BAR);
      if (n >= 0) Score.cue("film", { at: n });
    }
  }

  // ---------- Oberfläche ----------
  function dress() {
    if (box) return;
    box = document.createElement("div");
    box.id = "film";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Opening film");
    box.innerHTML =
      `<div class="f-bar"></div><div class="f-bar f-low"></div>` +
      `<div class="f-title"><div class="m-logo" role="img" aria-label="TideWar">${Art.logo()}</div><p>Twice a day the sea leaves the door open.</p></div>` +
      `<p class="f-say" aria-live="polite"></p>` +
      `<div class="f-black"></div>` +
      `<button type="button" class="f-skip"><span>Skip</span><kbd>Esc</kbd></button>`;
    document.body.append(box);
  }
  let line = "";
  function speak(b) {
    const s = SHOTS[cur],
      w = s && s.say && b >= s.say[0] && b < s.say[1] ? s.say[2] : "";
    if (w == line) return;
    line = w;
    const p = $(".f-say");
    p.classList.toggle("on", !!w);
    if (w) p.textContent = w;
  }
  const dim = (k) => ($(".f-black").style.opacity = k.toFixed(3));

  // ---------- Ablauf ----------
  const able = () => typeof View != "undefined" && !!View && View.kind == "3d" && !GL.lost;
  function play() {
    if (done || !able()) return Promise.resolve(false);
    dress();
    const m = Campaign.list[0].make({});
    S = Sim.create(m.M, { fog: 0, wx: 0, drops: 0, seed: 3 });
    S.U = [];
    S.dark = 0;
    S.hour = 12;
    tide(0);
    Snd.dim(1);
    Score.stop(0.6);
    View.load(S, 0);
    t = out = 0;
    hold = 4;
    cur = -1;
    warned = -9;
    born = performance.now();
    line = "";
    title(0);
    box.classList.remove("warned");
    $(".f-say").classList.remove("on");
    dim(1);
    box.classList.add("on");
    $(".f-skip").focus({ preventScroll: true });
    return new Promise((ok) => (done = ok));
  }
  function end(v) {
    if (!done) return;
    const ok = done;
    done = null;
    box.classList.remove("on", "in-title", "warned");
    Stage.film(null);
    S = null;
    figs = [];
    ok(v);
  }
  function skip() {
    if (!done || out) return;
    out = 0.35;
    Score.stop(0.5);
  }
  const stop = () => {
    if (done) Score.stop(0.3);
    end(false);
  };
  /** Erster Druck zeigt den Knopf, der zweite überspringt. Kurz nach dem Start zählt nichts: Das war noch der Klick davor. */
  function press(now) {
    const ms = performance.now();
    if (ms - born < 700) return;
    if (now || ms - warned < 3500) return skip();
    warned = ms;
    box.classList.add("warned");
  }
  async function go(s, dt = 0.05) {
    t = clamp(s, 0, LEN - 0.01);
    const b = t / BAR,
      i = SHOTS.findIndex((x) => b < x.at + x.n);
    cut(i);
    for (let a = SHOTS[i].at * BAR; done && a < t; a += dt) {
      beat(a, dt);
      for (let n = 0; n < 6; n++) await 0; // Figuren warten mit Versprechen aufeinander
    }
  }
  /** Alles, was zur Stelle s gehört, und dt Sekunden Bewegung. */
  function beat(s, dt) {
    const b = s / BAR,
      x = SHOTS[cur],
      in_ = b - x.at;
    if (x.h.length) S.hour = lerp(x.h[0], x.h[1], clamp(in_ / x.n));
    View.light();
    for (; x.on && next < x.on.length && in_ >= x.on[next][0]; next++) x.on[next][1]();
    aim(x, in_);
    Tween.step(dt);
    View.frame(dt, dt);
    speak(in_);
  }
  function frame(rt) {
    if (!done) return;
    if (!able()) return stop();
    if (cur < 0 && !out && Snd.live && hold > 0 && !Score.soon("film")) return void (hold -= rt);
    // Die Musik gibt die Zeit vor; kleine Abweichungen gleitend, große mit einem Sprung
    const m = Score.at("film");
    let dt = rt;
    if (m != null && !out) {
      const d = m - (t + rt);
      dt = Math.abs(d) > 0.4 ? max(0, rt + d) : rt * (1 + clamp(d * 1.5, -0.25, 0.25));
    }
    if (out) {
      out -= rt;
      dim(clamp(1 - out / 0.35));
      if (out <= 0) return end(true);
    }
    t += dt;
    if (t >= LEN) return end(true);
    const b = t / BAR;
    let i = max(cur, 0);
    while (b >= SHOTS[i].at + SHOTS[i].n) i++;
    if (i != cur) cut(i);
    beat(t, min(dt, 0.1));
    if (!out) dim(max(0, 1 - t / IN, 1 - (LEN - t) / OUT));
    if (warned > 0 && performance.now() - warned > 3500) {
      warned = -9;
      box.classList.remove("warned");
    }
    pad();
  }
  function pad() {
    const l = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [],
      now = l.map((p) => p.buttons.map((b) => (b.pressed ? 1 : 0)).join("")).join("|");
    if (now != pads && now.split("").some((c, i) => c == "1" && pads[i] != "1")) press();
    pads = now;
  }
  // Solange der Vorspann läuft, kommt keine Eingabe bei Karte und Menü an. Diese Datei meldet sich vor allen anderen an.
  const ALONE = /^(Shift|Control|Alt|AltGraph|Meta|CapsLock|Fn|F\d+|Audio.*|Volume.*|Media.*|Dead|Unidentified)$/;
  function grab(e) {
    if (!done) return;
    if (e.type == "keydown" || e.type == "pointerdown") Snd.on();
    if (/^key/.test(e.type) && (e.ctrlKey || e.metaKey || e.altKey || ALONE.test(e.key))) return;
    e.stopImmediatePropagation();
    if (e.type != "pointerdown") e.preventDefault();
    if (e.type == "keydown" && !e.repeat) press(e.key == "Escape" || (document.activeElement === $(".f-skip") && box.classList.contains("warned")));
    if (e.type == "click") press(!!(e.target.closest && e.target.closest(".f-skip")));
  }
  if (typeof document != "undefined")
    for (const n of ["keydown", "keyup", "pointerdown", "pointerup", "pointermove", "click", "wheel", "contextmenu"])
      addEventListener(n, grab, { capture: true, passive: false });

  return {
    able,
    play,
    skip,
    stop,
    frame,
    go,
    SHOTS,
    BAR,
    get active() {
      return !!done;
    },
    get t() {
      return t;
    },
    get len() {
      return LEN;
    },
  };
})();
