// Klassische 2D-Darstellung der Partie (Bauplan §17): Rückfall ohne WebGL2 und Verbeugung vor dem Original.
// Felder, Küsten, Fahrzeuge und Schiffe folgen den Zeichnungen der ersten Fassung; Neues ist im selben Stil ergänzt.
//
// Aufbau eines Bildes:
//   Boden      Felder, Küsten, Bauten, Schraffur im Nebel. Liegt fertig in Kacheln (Leinwände), wird nur bei
//              Änderungen neu gezeichnet und dann überblendet – so bleibt das einzelne Bild billig.
//   Leben      Wellen, Brandung, Rauch, Fahnen (nur wo man hinsieht)
//   Zeichen    Flächen, Befehlslinien, Schemen, Auswahl
//   Einheiten  zwischengespeicherte Bilder je Art, Seite, Richtung und Maßstab
//   Effekte    Geschosse, Partikel, Wetter · zuletzt die Schilder (Tags)
//
// Maße überall in Feldradien (Hex.pos), Farben als Tagesfarben; ink() rechnet Tageszeit und Wetter hinein.
const Classic = (() => {
  const { PI, sin, cos, abs, min, max, hypot, atan2, exp, log, floor, ceil, round, sqrt } = Math,
    TAU = 2 * PI,
    X = Hex.X,
    clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x),
    lerp = (a, b, t) => a + (b - a) * t,
    soft = (k) => k * k * (3 - 2 * k),
    now = () => performance.now(),
    WET = "~dO",
    canvas = (w, h, o) => {
      const c = document.createElement("canvas");
      c.width = max(1, ceil(w));
      c.height = max(1, ceil(h));
      return [c, c.getContext("2d", o)];
    };
  /** Fester Zufallswert 0..1 zu einem Feld; k unterscheidet mehrere Werte am selben Ort. */
  const rnd = (c, r, k = 0) => {
    let h = Math.imul(c + 101, 374761393) ^ Math.imul(r + 57, 668265263) ^ Math.imul(k + 7, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  /** Farbwürfel des Originals: gleiche Karte, gleiche Wiese wie damals. */
  const dye = (c, r) => (((c * 73) ^ (r * 151)) % 17) / 17;

  let cv = null, // Leinwand
    G = null, // ihr Zeichenstift
    g = null, // Zeichenstift, in den gerade gezeichnet wird (Kachel, Bild einer Einheit oder Leinwand)
    W = 1, // Größe in CSS-Punkten
    H = 1,
    ratio = 1, // Bildpunkte je CSS-Punkt laut Gerät
    D = 1, // … tatsächlich benutzt (sinkt auf langsamen Rechnern)
    V = null, // gezeigter Stand
    who = 1, // wessen Sicht, 0 = Zuschauer
    time = 0, // Spielzeit in Sekunden, treibt alle Bewegungen
    calm = false;

  // ---------- Kamera ----------
  // k = CSS-Punkte je Feldradius. A = Ziel, B = gerade gezeigt.
  const A = { x: 10, z: 8, k: 50 },
    B = { ...A },
    box = { x0: -X / 2, z0: -1, x1: 20, z1: 20 },
    pad = { l: 0, t: 0, r: 0, b: 0 }, // von der Oberfläche verdeckte Ränder
    RIM = 0.95; // Kartenrand mit Gradeinteilung
  let glide = null, // laufende Kamerafahrt
    grip = null, // Zoom um den Zeiger: { px, py, x, z }
    free = false, // Spieler hat beim Abspielen selbst geschwenkt
    slack = 0, // So viele Punkte darf es rechts über den Kartenrand hinausgehen
    shake = 0,
    q = 50, // Bildpunkte je Feldradius
    ox = 0, // Bildpunkt des Weltursprungs
    oy = 0;
  const wide = () => max(60, W - pad.l - pad.r),
    high = () => max(60, H - pad.t - pad.b),
    midX = () => pad.l + wide() / 2,
    midY = () => pad.t + high() / 2,
    kFit = () => min(wide() / (box.x1 - box.x0 + 2 * RIM), high() / (box.z1 - box.z0 + 2 * RIM)),
    kNear = () => max(kFit(), clamp(min(W, H) / 7, 62, 150)),
    /** Üblicher Maßstab: rund ein Dutzend Reihen im Bild. */
    kHome = () => clamp(max(kFit(), 25 + min(W, H) * 0.03), kFit(), kNear());
  function hold() {
    A.k = clamp(A.k, kFit(), kNear());
    const f = (v, a, b, half, more = 0) => {
      const m = min(2.4, half * 0.3) + RIM;
      return b - a + 2 * m <= 2 * half ? clamp(v, (a + b) / 2, (a + b) / 2 + more) : clamp(v, a - m + half, b + m - half + more);
    };
    A.x = f(A.x, box.x0, box.x1, wide() / 2 / A.k, slack / A.k);
    A.z = f(A.z, box.z0, box.z1, high() / 2 / A.k);
  }
  /** Fährt zu einem Weltort; o: { ms, k }. Ohne ms gleitet sie weich hinterher, ms = 0 springt. */
  function go(x, z, o = {}) {
    const s = { ...B },
      ms = o.ms && Tween.calm() ? 0 : o.ms; // „Weniger Bewegung“: Schnitt statt Fahrt
    Object.assign(A, { x: x ?? A.x, z: z ?? A.z, k: o.k ?? A.k });
    hold();
    grip = null;
    if (glide) glide.ok();
    glide = null;
    if (ms === 0) Object.assign(B, A);
    if (!ms) return Promise.resolve();
    return new Promise((ok) => (glide = { s, e: { ...A }, t: 0, ms, ok }));
  }
  function halt() {
    if (!glide) return;
    Object.assign(A, B);
    glide.ok();
    glide = null;
  }
  /** Kamera weiterführen, in echter Zeit. pace: So viel schneller laufen Fahrten (Abspieltempo). */
  function step(rt, pace = 1) {
    if (glide) {
      glide.t += rt * 1000 * pace;
      const k = min(1, glide.t / glide.ms),
        e = k * k * k * (k * (k * 6 - 15) + 10),
        { s, e: z } = glide,
        far = hypot(z.x - s.x, z.z - s.z);
      B.x = lerp(s.x, z.x, e);
      B.z = lerp(s.z, z.z, e);
      // Bei weiten Fahrten unterwegs etwas aufsteigen
      B.k = exp(lerp(log(s.k), log(z.k), e)) * (1 - sin(k * PI) * min(0.16, max(0, far - 4) * 0.012));
      if (k >= 1) {
        const f = glide;
        glide = null;
        f.ok();
      }
    } else {
      const k = 1 - exp(-rt * 14);
      B.k = abs(A.k / B.k - 1) < 0.0008 ? A.k : B.k * exp(log(A.k / B.k) * k);
      if (grip) {
        // Der Weltpunkt unter dem Zeiger bleibt beim Zoomen stehen
        B.x = A.x + (grip.px - midX()) / A.k - (grip.px - midX()) / B.k;
        B.z = A.z + (grip.py - midY()) / A.k - (grip.py - midY()) / B.k;
        if (B.k == A.k) grip = null;
      } else {
        B.x = abs(A.x - B.x) * B.k < 0.3 ? A.x : lerp(B.x, A.x, k);
        B.z = abs(A.z - B.z) * B.k < 0.3 ? A.z : lerp(B.z, A.z, k);
      }
    }
    shake *= exp(-rt * 6);
    if (shake < 0.01) shake = 0;
    const j = shake * min(9, B.k * 0.13),
      t = now() / 1000;
    q = B.k * D;
    ox = round((midX() + j * (sin(t * 61) + sin(t * 37 + 1))) * D - B.x * q);
    oy = round((midY() + j * (sin(t * 53 + 2) + sin(t * 71))) * D - B.z * q);
  }
  const jolt = (k) => !calm && Save.get("shake") && (shake = max(shake, k)),
    /** Weltpunkt → CSS-Punkte. */
    toX = (x) => (x * q + ox) / D,
    toY = (z) => (z * q + oy) / D;
  /** Bringt Punkte [[x, z], …] ins ruhige Bildfeld; nichts zu tun, wenn sie schon darin liegen. */
  function focus(l, o = {}) {
    if ((free && !o.force) || !l.length) return Promise.resolve();
    const mx = wide() * 0.13,
      my = high() * 0.15;
    if (
      !(o.k && B.k < o.k * 0.8) &&
      l.every(([x, z]) => {
        const a = toX(x),
          b = toY(z);
        return a > pad.l + mx && a < W - pad.r - mx && b > pad.t + my && b < H - pad.b - my;
      })
    )
      return Promise.resolve();
    const xs = l.map((p) => p[0]),
      zs = l.map((p) => p[1]),
      x0 = min(...xs),
      x1 = max(...xs),
      z0 = min(...zs),
      z1 = max(...zs),
      fit = min(wide() / (x1 - x0 + 5), high() / (z1 - z0 + 5)),
      least = max(kFit(), kHome() * 0.56), // auf kleinen Schirmen lieber nicht alles als alles winzig
      k = clamp(min(fit, o.k || max(A.k, kHome() * 0.8)), least, kNear()),
      mid = (l, a, b) => (fit < least ? l.reduce((s, v) => s + v, 0) / l.length : (a + b) / 2),
      x = mid(xs, x0, x1),
      z = mid(zs, z0, z1);
    return go(x, z, { k, ms: o.ms || clamp(240 + hypot(x - B.x, z - B.z) * 24, 260, 800) });
  }

  // ---------- Licht und Farben ----------
  // Tageszeit je Runde des Tages: [Nacht 0..1, Farbstich]. Nachts gelten die dunklen Farben des Originals.
  const HOURS = [
      [0, [1.02, 0.97, 0.93]],
      ...Array(7).fill([0, [1, 1, 1]]),
      [0, [1.04, 0.98, 0.88]],
      [0.3, [1.12, 0.86, 0.74]],
      [0.86, [0.96, 0.92, 1.04]],
      [1, [1, 1, 1]],
      [1, [1, 1, 1]],
      [0.92, [1, 0.98, 1.02]],
      [0.46, [1.1, 0.88, 0.92]],
      [0.12, [1.08, 0.94, 0.9]],
    ],
    // Wetter: [Sättigung, Helligkeit, Beimischung, Anteil]
    SKY = {
      clear: [1, 1, "#ffffff", 0],
      rain: [0.8, 0.9, "#6f8698", 0.08],
      storm: [0.68, 0.76, "#4b5f74", 0.14],
      fog: [0.72, 0.99, "#c9d5da", 0.2],
      snow: [0.82, 1, "#e6eef4", 0.12],
      dust: [0.85, 0.97, "#d9b06a", 0.2],
    };
  const rgbs = new Map();
  /** "#rrggbb" oder "#rrggbbaa" → [r, g, b, a]; Listen gehen unverändert durch. */
  const rgb = (c) => {
    if (typeof c != "string") return c;
    let v = rgbs.get(c);
    if (!v) {
      const p = (i) => parseInt(c.slice(i, i + 2), 16);
      rgbs.set(c, (v = [p(1), p(3), p(5), c.length > 7 ? p(7) / 255 : 1]));
    }
    return v;
  };
  const hsl = (h, s, l, a = 1) => {
    const f = (n) => {
      const k = (n + h / 30) % 12;
      return 255 * (l - s * min(l, 1 - l) * max(-1, min(k - 3, 9 - k, 1)));
    };
    return [f(0), f(8), f(4), a];
  };
  const blend = (a, b, t) => {
    const u = rgb(a),
      v = rgb(b);
    return [0, 1, 2, 3].map((i) => lerp(u[i] ?? 1, v[i] ?? 1, t));
  };
  const css = ([r, h, b, a = 1]) => `rgba(${r | 0},${h | 0},${b | 0},${a.toFixed(3)})`;
  /** Nachtfarbe, wenn keine eigene angegeben ist: dunkel, etwas entsättigt, ins Blaue. */
  const dusk = (c) => {
    const [r, h, b, a] = rgb(c),
      y = r * 0.3 + h * 0.59 + b * 0.11,
      f = (v, k, z) => lerp(v, y, 0.25) * k + z;
    return [f(r, 0.34, 8), f(h, 0.38, 14), f(b, 0.46, 26), a];
  };
  /** Ein Licht: rechnet Farben um und merkt sich die Ergebnisse. deep = wie stark die Nacht durchschlägt. */
  function lamp(h, wx, deep = 1) {
    const [n0, tint] = HOURS[((h % 16) + 16) % 16],
      [sat, lum, mist, k] = SKY[wx] || SKY.clear,
      n = n0 * deep,
      M = rgb(mist),
      mem = new Map();
    const calc = (c, night) => {
      const a = rgb(c),
        b = n ? rgb(night || dusk(a)) : a,
        v = [0, 1, 2].map((i) => lerp(a[i], b[i], n)),
        y = v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11,
        dim = lerp(1, 0.4, n);
      return css([
        ...v.map((x, i) => clamp(lerp(lerp(y, x, sat) * lum * lerp(1, tint[i], deep), M[i] * dim, k), 0, 255)),
        lerp(a[3] ?? 1, b[3] ?? 1, n),
      ]);
    };
    return {
      n,
      key: [h, wx, deep].join(),
      ink(c, night) {
        if (typeof c != "string") return calc(c, night);
        const id = night ? c + night : c;
        let v = mem.get(id);
        if (!v) mem.set(id, (v = calc(c, night)));
        return v;
      },
    };
  }
  let lit = lamp(2, "clear"); // Licht, in dem gerade gezeichnet wird
  /** Farbe im jetzigen Licht; c auch als Paar [Tag, Nacht]. */
  const ink = (c, night) => (typeof c != "string" && typeof c[0] != "number" ? lit.ink(c[0], c[1]) : lit.ink(c, night));

  // ---------- Zeichenstift: kurze Formen in Feldradien ----------
  const R = (c, x, y, w, h) => {
      g.fillStyle = ink(c);
      g.fillRect(x, y, w, h);
    },
    RR = (c, x, y, w, h, r) => {
      g.fillStyle = ink(c);
      g.beginPath();
      g.roundRect(x, y, w, h, r);
      g.fill();
    },
    O = (c, x, y, a, b = a, w = 0) => {
      g.fillStyle = ink(c);
      g.beginPath();
      g.ellipse(x, y, a, b, w, 0, TAU);
      g.fill();
    },
    line = (l, shut) => {
      g.beginPath();
      for (let i = 0; i < l.length; i += 2) i ? g.lineTo(l[i], l[i + 1]) : g.moveTo(l[i], l[i + 1]);
      if (shut) g.closePath();
    },
    P = (c, l) => {
      g.fillStyle = ink(c);
      line(l);
      g.fill();
    },
    S = (c, w, l, shut) => {
      g.strokeStyle = ink(c);
      g.lineWidth = w;
      line(l, shut);
      g.stroke();
    },
    /** Bogen als Strich. */
    C = (c, w, x, y, r, a, b) => {
      g.strokeStyle = ink(c);
      g.lineWidth = w;
      g.beginPath();
      g.arc(x, y, r, a, b);
      g.stroke();
    },
    /** Weicher Lichtschein. */
    glow = (c, x, y, r) => {
      const f = g.createRadialGradient(x, y, 0, x, y, r),
        v = rgb(c);
      f.addColorStop(0, css(v));
      f.addColorStop(0.5, css([v[0], v[1], v[2], v[3] * 0.36]));
      f.addColorStop(1, css([v[0], v[1], v[2], 0]));
      g.fillStyle = f;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    },
    /** Zeichnet f um den Punkt x, y, gedreht um a, vergrößert um s. */
    at = (x, y, a, s, f) => {
      g.save();
      g.translate(x, y);
      if (a) g.rotate(a);
      if (s != 1) g.scale(s, abs(s));
      f();
      g.restore();
    };
  const CORNER = [0, 1, 2, 3, 4, 5].map((i) => [cos((PI / 180) * (60 * i - 30)), sin((PI / 180) * (60 * i - 30))]);
  /** Hängt ein Sechseck an den Pfad p. */
  const hexTo = (p, x, y, s = 1) => {
    for (let i = 0; i < 6; i++) p[i ? "lineTo" : "moveTo"](x + s * CORNER[i][0], y + s * CORNER[i][1]);
    p.closePath();
  };

  // Spielerfarben des Originals (Rumpf hell, dunkel) und die der Oberfläche für Ringe und Fahnen
  const TEAM = [
      ["#8f7ea6", "#4d3f63", "#cbbfdc"],
      ["#3b82f6", "#1e40af", "#93c0ff"],
      ["#ef4444", "#991b1b", "#ffa29a"],
    ],
    AMBER = ["#f0a030", "#8a5200", "#ffd592"], // statt Rot bei Rot-Grün-Schwäche
    team = (p) => (p == 2 && Save.get("cb") ? AMBER : TEAM[p] || TEAM[0]);

  // ---------- Umrisse ----------
  const VX = [1, 1, 0, -1, -1, 0], // Ecken eines Feldes in halben Schritten
    VY = [-1, 1, 2, 1, -1, -2];
  /**
   * Umriss einer Feldmenge als geschlossene Linienzüge [[x, y], …]. win = [c0, r0, c1, r1] begrenzt die Suche,
   * has(c, r) entscheidet; grow schiebt die Linie nach außen, wild lässt sie etwas von den Ecken abweichen.
   */
  function rim([c0, r0, c1, r1], has, grow = 0, wild = 0) {
    const E = new Map(),
      w = c1 - c0 + 1,
      on = new Uint8Array(w * (r1 - r0 + 1)),
      hit = (c, r) => c >= c0 && r >= r0 && c <= c1 && r <= r1 && on[(r - r0) * w + c - c0],
      key = (x, y) => (x + 64) * 8192 + y + 64;
    for (let r = r0, i = 0; r <= r1; r++) for (let c = c0; c <= c1; c++) on[i++] = has(c, r) ? 1 : 0;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        if (!hit(c, r)) continue;
        const x = 2 * c + (r & 1),
          y = 3 * r;
        for (let d = 0; d < 6; d++) {
          const [a, b] = Hex.DIR[r & 1][d];
          if (hit(c + a, r + b)) continue;
          const e = (d + 1) % 6;
          E.set(key(x + VX[d], y + VY[d]), [x + VX[e], y + VY[e]]);
        }
      }
    const L = [];
    for (let k of [...E.keys()]) {
      const l = [];
      while (E.has(k)) {
        const p = E.get(k);
        E.delete(k);
        l.push(p);
        k = key(...p);
      }
      if (l.length) L.push(l);
    }
    return L.map((l) => {
      const p = l.map(([x, y]) => [
        (x * X) / 2 + (wild ? (rnd(x, y, 3) - 0.5) * wild : 0),
        y / 2 + (wild ? (rnd(x, y, 4) - 0.5) * wild : 0),
      ]);
      if (!grow) return p;
      return p.map(([x, y], i) => {
        // Umlauf im Uhrzeigersinn: außen liegt links der Laufrichtung
        const a = p[(i || p.length) - 1],
          b = p[(i + 1) % p.length],
          n = hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [x + ((b[1] - a[1]) / n) * grow, y - ((b[0] - a[0]) / n) * grow];
      });
    });
  }
  /** Linienzüge als Pfad; Ecken werden zu Bögen von Kantenmitte zu Kantenmitte. */
  function trace(L, p = new Path2D()) {
    for (const l of L) {
      const n = l.length,
        z = l[n - 1];
      p.moveTo((z[0] + l[0][0]) / 2, (z[1] + l[0][1]) / 2);
      for (let i = 0; i < n; i++) {
        const [x, y] = l[i],
          b = l[(i + 1) % n];
        p.quadraticCurveTo(x, y, (x + b[0]) / 2, (y + b[1]) / 2);
      }
      p.closePath();
    }
    return p;
  }
  /** Strichelung längs der Umrisse: n Striche je Feldkante, k = Anteil des Strichs (0 = Punkte). Ohne Naht zwischen Kacheln. */
  function stitch(L, n, k, p = new Path2D()) {
    for (const l of L)
      l.forEach(([x, y], i) => {
        const a = l[(i || l.length) - 1],
          b = l[(i + 1) % l.length],
          f = (t, u, v, w) => ((1 - t) * (1 - t) * (u + v) + t * t * (v + w)) / 2 + 2 * t * (1 - t) * v,
          q = (t) => [f(t, a[0], x, b[0]), f(t, a[1], y, b[1])];
        for (let j = 0; j < n; j++) {
          p.moveTo(...q((j + 0.5 - k / 2) / n));
          p.lineTo(...q((j + 0.5 + k / 2) / n + 0.001));
        }
      });
    return p;
  }

  // ---------- Landschaften ----------
  // Je Farbe [Tag, Nacht]; ohne Nachtfarbe rechnet dusk() eine aus. lawn/hill bekommen den Farbwürfel 0..1.
  const LAND = {
    temperate: {
      lawn: (v) => [hsl(84 + v * 14, 0.48, 0.53 + v * 0.09), hsl(150, 0.24, 0.16 + v * 0.06)],
      hill: (v) => [hsl(32, 0.22, 0.6 + v * 0.08), hsl(220, 0.14, 0.24 + v * 0.06)],
      tuft: ["#4d7c2a88", "#4f8a6a66"],
      sea: [["#35a0da", "#17466f"], ["#2079b3", "#0d2947"]],
      deep: [["#1a5a8a", "#0a1d33"], ["#0d3d63", "#051224"]],
      sand: ["#ead79c", "#6b6247"],
      beach: "#f0dfa9",
      mud: "#cbb688",
      tree: "fir",
      leaf: [["#2e7d32", "#143d2c"], ["#43a047", "#1f5a40"]],
      rock: "#78808a",
      cap: "#f4f7fa",
      road: "#d8c596",
    },
    tropic: {
      lawn: (v) => [hsl(98 + v * 18, 0.5, 0.47 + v * 0.09), hsl(156, 0.3, 0.15 + v * 0.06)],
      hill: (v) => [hsl(74, 0.24, 0.5 + v * 0.07), hsl(180, 0.14, 0.2 + v * 0.05)],
      tuft: ["#2f7a3a99", "#3f8a6a66"],
      sea: [["#3cc6d2", "#17566f"], ["#1f9dbb", "#0d3549"]],
      deep: [["#17709f", "#0a2338"], ["#0c4c78", "#051626"]],
      sand: ["#f7e8b8", "#756b50"],
      beach: "#fbeec6",
      mud: "#d8c795",
      tree: "palm",
      leaf: [["#2f8f43", "#144532"], ["#5fbf52", "#256a48"]],
      rock: "#6f7f62",
      cap: "#8fae6c",
      road: "#e0cd9b",
    },
    desert: {
      lawn: (v) => [hsl(37 + v * 7, 0.58, 0.67 + v * 0.07), hsl(232, 0.14, 0.24 + v * 0.05)],
      hill: (v) => [hsl(25, 0.44, 0.58 + v * 0.07), hsl(238, 0.13, 0.2 + v * 0.05)],
      tuft: ["#a9854599", "#6a688066"],
      sea: [["#3fb0cb", "#174a66"], ["#2585a8", "#0d2c42"]],
      deep: [["#1c6890", "#0a2035"], ["#104868", "#051424"]],
      sand: ["#fbeab8", "#74694f"],
      beach: "#f9e8b6",
      mud: "#b39a72",
      tree: "date",
      leaf: [["#5f7f35", "#2a3f33"], ["#8aa648", "#3f5a44"]],
      rock: "#b8794c",
      cap: "#dca06a",
      road: "#c9a669",
    },
    arctic: {
      lawn: (v) => [hsl(204 - v * 10, 0.36, 0.885 + v * 0.055), hsl(216, 0.26, 0.31 + v * 0.06)],
      hill: (v) => [hsl(212, 0.2, 0.78 + v * 0.07), hsl(218, 0.2, 0.26 + v * 0.05)],
      tuft: ["#8fa9bd88", "#7f98b066"],
      sea: [["#62a9cb", "#1d4866"], ["#3d83aa", "#112c44"]],
      deep: [["#2c678e", "#0c2136"], ["#1a476a", "#061526"]],
      sand: ["#d5dfe2", "#5a6a78"],
      beach: "#dcdccf",
      mud: "#a9aea6",
      tree: "snow",
      leaf: [["#2f6b57", "#163a38"], ["#4b8c74", "#24524c"]],
      rock: "#6f8092",
      cap: "#ffffff",
      road: "#b7b3a8",
    },
    volcanic: {
      lawn: (v) => [hsl(38 + v * 26, 0.17, 0.43 + v * 0.075), hsl(260, 0.1, 0.15 + v * 0.045)],
      hill: (v) => [hsl(14, 0.16, 0.36 + v * 0.06), hsl(320, 0.1, 0.13 + v * 0.04)],
      tuft: ["#2f2b2588", "#7a6a7055"],
      sea: [["#3f93a6", "#17404f"], ["#2a6f84", "#0d2632"]],
      deep: [["#1f546c", "#0a1b28"], ["#133a4e", "#05101a"]],
      sand: ["#8d8279", "#3c3840"],
      beach: "#7b7169",
      mud: "#6d655c",
      tree: "burnt",
      leaf: [["#46583f", "#1d2c27"], ["#62784f", "#2b4038"]],
      rock: "#4b4240",
      cap: "#ff7a2e",
      road: "#a08f7a",
    },
  };
  let land = LAND.temperate;

  // ---------- Bäume und Berge ----------
  const TREE = {
    /** Die Tanne des Originals: zwei Dreiecke, dazu Stamm und Schattenseite. */
    fir(x, y, s, v, i, snow) {
      R("#5d4037", x - 0.03 * s, y + 0.04 * s, 0.06 * s, 0.12 * s);
      const w = 0.21 * s;
      P(land.leaf[0], [x, y - 0.36 * s, x + w, y + 0.1 * s, x - w, y + 0.1 * s]);
      P("#0a1f1430", [x, y - 0.3 * s, x + w, y + 0.1 * s, x + 0.02 * s, y + 0.1 * s]);
      P(land.leaf[1], [x, y - 0.46 * s, x + w * 0.76, y - 0.05 * s, x - w * 0.76, y - 0.05 * s]);
      P("#0a1f1426", [x, y - 0.46 * s, x + w * 0.76, y - 0.05 * s, x + 0.03 * s, y - 0.05 * s]);
      if (snow) {
        P("#f7fbff", [x, y - 0.46 * s, x + 0.085 * s, y - 0.24 * s, x + 0.02 * s, y - 0.28 * s, x - 0.04 * s, y - 0.22 * s, x - 0.09 * s, y - 0.23 * s]);
        P("#f7fbffcc", [x - w * 0.76, y - 0.05 * s, x - w * 0.42, y - 0.14 * s, x + w * 0.1, y - 0.05 * s]);
      }
    },
    snow: (x, y, s, v) => TREE.fir(x, y, s, v, 0, 1),
    palm(x, y, s, v) {
      const b = (v - 0.5) * 0.22 * s,
        t = y - 0.32 * s;
      g.lineCap = "round";
      for (const [c, w, d] of [["#7a5638", 0.07, 0], ["#a97f55", 0.032, -0.012]]) {
        g.strokeStyle = ink(c);
        g.lineWidth = w * s;
        g.beginPath();
        g.moveTo(x + d * s, y + 0.13 * s);
        g.quadraticCurveTo(x - b * 0.7 + d * s, y - 0.08 * s, x + b + d * s, t);
        g.stroke();
      }
      for (let i = 0; i < 7; i++) {
        // Wedel: hinten dunkel, vorn hell
        const a = [-2.75, -0.35, -2.1, -1.05, 2.75, 0.4, -1.55][i],
          l = 0.27 * s,
          tx = x + b + cos(a) * l,
          ty = t + sin(a) * l * 0.72 + 0.05 * s;
        g.fillStyle = ink(land.leaf[i > 3 ? 1 : 0]);
        g.beginPath();
        g.moveTo(x + b, t);
        g.quadraticCurveTo(x + b + cos(a) * l * 0.6, t + sin(a) * l * 0.7 - 0.11 * s, tx, ty);
        g.quadraticCurveTo(x + b + cos(a) * l * 0.5, t + sin(a) * l * 0.5 + 0.015 * s, x + b, t + 0.03 * s);
        g.fill();
      }
      O("#6b4a2f", x + b - 0.02 * s, t + 0.025 * s, 0.03 * s);
      O("#6b4a2f", x + b + 0.035 * s, t + 0.02 * s, 0.026 * s);
    },
    date(x, y, s, v, i) {
      if (i % 2) {
        // Dornbusch
        O(land.leaf[0], x, y + 0.03 * s, 0.17 * s, 0.11 * s);
        O(land.leaf[1], x - 0.05 * s, y - 0.01 * s, 0.1 * s, 0.07 * s);
        O(land.leaf[1], x + 0.08 * s, y + 0.01 * s, 0.07 * s, 0.05 * s);
      } else TREE.palm(x, y, s * 1.05, v);
    },
    burnt(x, y, s, v, i) {
      if (i % 2 == 0) return TREE.fir(x, y, s * 0.95, v);
      g.lineCap = "round";
      S("#2b2422", 0.055 * s, [x, y + 0.12 * s, x + 0.01 * s, y - 0.36 * s]);
      S("#2b2422", 0.03 * s, [x, y - 0.02 * s, x - 0.13 * s, y - 0.17 * s]);
      S("#2b2422", 0.03 * s, [x + 0.01 * s, y - 0.12 * s, x + 0.12 * s, y - 0.27 * s]);
      O("#ff8a3d99", x + 0.01 * s, y + 0.07 * s, 0.03 * s, 0.018 * s);
    },
  };
  // Standorte im Feld wie im Original, hinten zuerst
  const GROVE = [
    [0.05, -0.4],
    [-0.42, -0.17],
    [0.45, -0.1],
    [-0.2, 0.23],
    [0.28, 0.34],
  ];
  function forest(v) {
    GROVE.forEach(([a, b], i) => O("#0b1c1040", a + (v - 0.5) * 0.1 + 0.1, b + 0.14, 0.2, 0.075));
    GROVE.forEach(([a, b], i) => TREE[land.tree](a + (v - 0.5) * 0.1, b, 0.94 + ((v * 7 + i * 0.37) % 1) * 0.18, (v * 5 + i * 0.31) % 1, i));
  }
  /** Der Gipfel des Originals: Dreieck mit gezackter Schneekappe, dazu eine Schattenseite. */
  function peak(x, y, w, h) {
    P(land.rock, [x - w, y, x, y - h, x + w, y]);
    P("#0f172238", [x, y - h, x + w, y, x + 0.1 * w, y, x - 0.08 * w, y - 0.3 * h, x + 0.1 * w, y - 0.55 * h]);
    P("#ffffff1c", [x, y - h, x - w, y, x - 0.62 * w, y, x - 0.2 * w, y - 0.42 * h]);
    P(land.cap, [x - 0.33 * w, y - 0.67 * h, x, y - h, x + 0.33 * w, y - 0.67 * h, x + 0.17 * w, y - 0.6 * h, x + 0.05 * w, y - 0.7 * h, x - 0.13 * w, y - 0.58 * h]);
    P("#33445522", [x, y - h, x + 0.33 * w, y - 0.67 * h, x + 0.17 * w, y - 0.6 * h, x + 0.05 * w, y - 0.7 * h]);
  }
  const mesa = (x, y, w, h) => {
    P(land.rock, [x - w, y, x - 0.62 * w, y - 0.86 * h, x - 0.4 * w, y - h, x + 0.44 * w, y - h, x + 0.6 * w, y - 0.8 * h, x + w, y]);
    P(land.cap, [x - 0.62 * w, y - 0.86 * h, x - 0.4 * w, y - h, x + 0.44 * w, y - h, x + 0.6 * w, y - 0.8 * h]);
    P("#3a160a30", [x + 0.44 * w, y - h, x + 0.6 * w, y - 0.8 * h, x + w, y, x + 0.25 * w, y, x + 0.12 * w, y - 0.8 * h]);
    for (const k of [0.3, 0.55]) S("#5e2f1a55", 0.022, [x - w * (1 - k * 0.42), y - k * h, x + w * (1 - k * 0.44), y - k * h]);
  };
  const cone = (x, y, w, h, hot) => {
    P(land.rock, [x - w, y, x - 0.2 * w, y - h, x + 0.2 * w, y - h, x + w, y]);
    P("#0a060838", [x + 0.2 * w, y - h, x + w, y, x + 0.12 * w, y, x + 0.02 * w, y - 0.5 * h]);
    if (!hot) return P("#00000040", [x - 0.2 * w, y - h, x + 0.2 * w, y - h, x, y - 0.88 * h]);
    glow("#ff7a2e88", x, y - h, 0.36);
    P("#ff7a2e", [x - 0.2 * w, y - h, x + 0.2 * w, y - h, x + 0.06 * w, y - 0.86 * h, x + 0.12 * w, y - 0.5 * h, x - 0.02 * w, y - 0.72 * h, x - 0.1 * w, y - 0.84 * h]);
    P("#ffd36a", [x - 0.12 * w, y - h, x + 0.12 * w, y - h, x, y - 0.92 * h]);
  };
  function mountain(v, t) {
    O("#0a121a44", 0.12, 0.4, 0.68, 0.16);
    const f = v < 0.5 ? 1 : -1;
    if (V.biome == "desert") {
      mesa(-0.24 * f, 0.32, 0.5, 0.62);
      mesa(0.26 * f, 0.42, 0.42, 0.42);
    } else if (V.biome == "volcanic") {
      cone(0.2 * f, 0.3, 0.46, 0.55, 0);
      cone(-0.2 * f, 0.4, 0.56, 0.78, v > 0.35);
    } else {
      peak(-0.25 * f, 0.35, 0.5, 0.78 + v * 0.1);
      peak(0.22 * f, 0.42, 0.45, 0.55);
      O("#5a626b", -0.55 * f, 0.4, 0.07, 0.045);
      O("#6d757e", 0.6 * f, 0.42, 0.06, 0.04);
    }
  }

  // ---------- Bauten ----------
  /** Fenster: tagsüber blaugrau, nachts zum Teil erleuchtet. */
  const pane = (x, y, w, h, on) => {
    R("#546e7a99", x, y, w, h);
    if (on && lit.n > 0.05) {
      g.fillStyle = css([255, 213, 79, min(1, lit.n * 1.2)]);
      g.fillRect(x, y, w, h);
    }
  };
  const lampAt = (c, x, y, r) => lit.n > 0.05 && glow(css8(c, lit.n), x, y, r),
    css8 = (c, k) => {
      const v = rgb(c);
      return [v[0], v[1], v[2], v[3] * k];
    };
  /** Haus des Originals: heller Kasten, Dachkante, vier Fenster, Schatten nach rechts unten. */
  function house(x, y, w, h, wall, roof, k, gable) {
    P("#0a121a40", [x + w, y - h + 0.08, x + w + 0.08, y - h + 0.16, x + w + 0.08, y + 0.05, x + 0.05, y + 0.05, x, y, x + w, y]);
    R(wall, x, y - h, w, h);
    R("#0a182414", x + w * 0.72, y - h, w * 0.28, h);
    if (gable) {
      P(roof, [x - 0.03, y - h, x + w / 2, y - h - w * 0.55, x + w + 0.03, y - h]);
      P("#00000022", [x + w / 2, y - h - w * 0.55, x + w + 0.03, y - h, x + w / 2, y - h]);
    } else {
      R(roof, x - 0.03, y - h - 0.05, w + 0.06, 0.075);
      R("#ffffff2a", x - 0.03, y - h - 0.05, w + 0.06, 0.02);
    }
    const n = max(1, floor((h - 0.12) / 0.145));
    for (let i = 0; i < n; i++)
      for (let j = 0; j < 2; j++) pane(x + w * (0.17 + j * 0.42), y - h + 0.08 + i * 0.145, w * 0.24, 0.085, (i * 2 + j + k) % 4);
  }
  const WALL = ["#e8edf0", "#e9e0cf", "#dfe6ea", "#efe6da"],
    ROOF = ["#a1665a", "#b3674f", "#7b8c9a", "#a1665a", "#c08a4e"];
  /** Grauer Sockel unter Bauten: nur ein Hauch, die Wiese bleibt sichtbar. */
  const plate = (c = "#b9b6a8", s = 0.8) => {
    g.fillStyle = ink(c);
    g.globalAlpha = 0.42;
    g.beginPath();
    g.ellipse(0, 0.1, s, s * 0.74, 0, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  };
  const BUILD = {
    c(t, v) {
      plate();
      lampAt("#ffca2877", 0, 0, 1);
      const k = floor(rnd(t.c, t.r, 9) * 4),
        l = [
          [[-0.44, 0.5], [-0.1, 0.78], [0.22, 0.45]],
          [[-0.45, 0.72], [-0.1, 0.46], [0.2, 0.62]],
          [[-0.44, 0.44], [-0.12, 0.58], [0.2, 0.82]],
          [[-0.46, 0.56], [-0.1, 0.84], [0.24, 0.4]],
        ][k];
      // hintere Zeile
      house(-0.27, -0.1, 0.24, 0.3, WALL[(k + 2) % 4], ROOF[(k + 3) % 5], k + 1, 1);
      house(0.08, -0.12, 0.24, 0.26, WALL[(k + 1) % 4], ROOF[(k + 1) % 5], k + 2, 1);
      l.forEach(([x, h], i) => house(x, 0.24, 0.28, h * 0.86, WALL[(i + k) % 4], ROOF[(i * 2 + k) % 5], i + t.c, h < 0.47));
    },
    F(t) {
      plate("#a9a698", 0.84);
      lampAt("#ff8a3d77", 0, 0.05, 1);
      P("#0a121a40", [0.5, -0.2, 0.6, -0.12, 0.6, 0.33, -0.42, 0.33, -0.5, 0.26, 0.5, 0.26]);
      // Schornstein, Halle, Sheddach wie im Original
      R("#546e7a", 0.3, -0.62, 0.14, 0.46);
      R("#c4574a", 0.3, -0.55, 0.14, 0.05);
      R("#ffffff22", 0.3, -0.62, 0.04, 0.46);
      R("#b0bec5", -0.5, -0.22, 1, 0.48);
      for (let i = 0; i < 3; i++) {
        P("#78909c", [-0.5 + i * 0.333, -0.21, -0.5 + i * 0.333, -0.42, -0.167 + i * 0.333, -0.21]);
        P(lit.n > 0.4 ? "#ffd54f" : "#d5e6ee", [-0.48 + i * 0.333, -0.23, -0.48 + i * 0.333, -0.37, -0.42 + i * 0.333, -0.333, -0.42 + i * 0.333, -0.23]);
      }
      R("#ffffff30", -0.5, -0.22, 1, 0.03);
      R("#90a4ae", -0.5, 0.18, 1, 0.08);
      R("#37474f", -0.13, 0, 0.26, 0.26);
      for (let i = 0; i < 4; i++) R("#546e7a", -0.13, 0.03 + i * 0.06, 0.26, 0.015);
      pane(-0.42, -0.08, 0.2, 0.09, 1);
      pane(0.22, -0.08, 0.2, 0.09, 1);
    },
    P(t) {
      // Steg auf Pfählen, Lagerhaus und gelber Kran wie im Original
      const c = t.o ? team(t.o)[0] : "#cfd8dc";
      lampAt("#ffca2855", 0, -0.1, 0.9);
      O("#0a121a30", 0.03, 0.4, 0.62, 0.14);
      for (let i = -2; i < 3; i++) R("#5d4037", i * 0.22 - 0.03, 0.2, 0.06, 0.26);
      R("#8d6e63", -0.56, 0.08, 1.12, 0.16);
      for (let i = 0; i < 8; i++) R("#5d403755", -0.5 + i * 0.14, 0.08, 0.018, 0.16);
      R("#a98875", -0.56, 0.08, 1.12, 0.03);
      house(-0.36, 0.1, 0.42, 0.42, "#eceff1", "#eceff1", t.c, 0);
      R(c, -0.4, -0.44, 0.5, 0.14);
      R("#ffffff33", -0.4, -0.44, 0.5, 0.035);
      R("#37474f", -0.2, -0.06, 0.12, 0.16);
      // Kran
      R("#ffb300", 0.26, -0.58, 0.075, 0.68);
      R("#ffb300", -0.04, -0.58, 0.58, 0.07);
      S("#c78400", 0.02, [0.27, -0.42, 0.33, -0.3, 0.27, -0.18, 0.33, -0.06, 0.27, 0.06]);
      S("#37474f", 0.018, [0.48, -0.52, 0.48, -0.16]);
      R("#b5533c", 0.4, -0.16, 0.17, 0.13);
      R("#8b3a28", 0.4, -0.16, 0.04, 0.13);
    },
    A(t) {
      const c = t.o ? team(t.o)[0] : "#cfd8dc";
      plate("#a9b08f", 0.86);
      // Piste quer durchs Feld
      P("#5f6a72", [-0.76, 0.22, 0.62, -0.02, 0.8, 0.14, -0.58, 0.46]);
      P("#747f87", [-0.72, 0.23, 0.62, 0, 0.75, 0.13, -0.57, 0.42]);
      for (let i = 0; i < 5; i++) {
        const x = -0.5 + i * 0.25,
          y = 0.3 - i * 0.045;
        P("#f4f7fa", [x, y, x + 0.12, y - 0.021, x + 0.14, y + 0.004, x + 0.02, y + 0.026]);
      }
      if (lit.n > 0.05)
        for (let i = 0; i < 5; i++) {
          O(css8("#ffe9a0", lit.n), -0.6 + i * 0.3, 0.2 - i * 0.053, 0.022);
          O(css8("#ffe9a0", lit.n), -0.5 + i * 0.3, 0.42 - i * 0.056, 0.022);
        }
      // Halle mit Tonnendach
      P("#0a121a38", [0.16, -0.3, 0.26, -0.22, 0.26, 0.06, -0.38, 0.12, -0.42, 0.04, 0.16, 0]);
      g.fillStyle = ink("#90a4ae");
      g.beginPath();
      g.moveTo(-0.42, 0.04);
      g.lineTo(-0.42, -0.18);
      g.quadraticCurveTo(-0.13, -0.5, 0.16, -0.18);
      g.lineTo(0.16, 0.04);
      g.fill();
      g.strokeStyle = ink(c);
      g.lineWidth = 0.05;
      g.beginPath();
      g.moveTo(-0.43, -0.18);
      g.quadraticCurveTo(-0.13, -0.51, 0.17, -0.18);
      g.stroke();
      R("#37474f", -0.32, -0.16, 0.38, 0.2);
      R("#546e7a", -0.14, -0.16, 0.02, 0.2);
      // Turm
      R("#e8edf0", 0.35, -0.44, 0.14, 0.4);
      R("#cfd8dc", 0.44, -0.44, 0.05, 0.4);
      P("#37474f", [0.28, -0.56, 0.56, -0.56, 0.52, -0.42, 0.32, -0.42]);
      P(lit.n > 0.4 ? "#ffe082" : "#b3e5fc", [0.31, -0.54, 0.53, -0.54, 0.5, -0.45, 0.34, -0.45]);
      R(c, 0.27, -0.61, 0.3, 0.05);
    },
    L(t) {
      const c = t.o ? team(t.o)[0] : "#cfd8dc";
      plate("#a9a698", 0.72);
      O("#0a121a40", 0.08, 0.28, 0.52, 0.12);
      // Sockel mit Gittermast, die Schüssel dreht sich (life)
      S("#546e7a", 0.045, [-0.2, 0.12, -0.05, -0.36]);
      S("#546e7a", 0.045, [0.2, 0.12, 0.05, -0.36]);
      S("#78909c", 0.025, [-0.16, 0, 0.11, -0.16, -0.09, -0.24, 0.05, -0.34]);
      S("#78909c", 0.025, [0.16, 0, -0.11, -0.16, 0.09, -0.24]);
      RR("#eceff1", -0.42, 0.04, 0.84, 0.24, 0.04);
      R(c, -0.42, 0.04, 0.84, 0.06);
      R("#0a182418", 0.2, 0.04, 0.22, 0.24);
      pane(-0.33, 0.13, 0.13, 0.08, 1);
      pane(0.2, 0.13, 0.13, 0.08, 1);
      R("#37474f", -0.07, 0.12, 0.14, 0.16);
    },
    /** Leuchtturm von Keeper's Point mit Wärterhaus; das Licht dazu kommt in life. */
    lighthouse(t) {
      const [c, d] = t.o ? team(t.o) : ["#b0bec5", "#78909c"];
      O("#0a121a40", 0.06, 0.26, 0.56, 0.13);
      P("#8d8a7c", [-0.56, 0.22, -0.46, 0.04, -0.12, -0.04, 0.36, -0.06, 0.56, 0.1, 0.5, 0.26, 0.1, 0.32, -0.4, 0.31]);
      P("#a9a698", [-0.46, 0.04, -0.12, -0.04, 0.36, -0.06, 0.44, 0.02, 0.1, 0.1, -0.3, 0.12]);
      // Wärterhaus
      R("#eceff1", -0.44, -0.1, 0.36, 0.22);
      R("#cfd8dc", -0.16, -0.1, 0.08, 0.22);
      P(d, [-0.49, -0.09, -0.38, -0.26, -0.13, -0.26, -0.03, -0.09]);
      R("#5d4037", -0.19, -0.33, 0.055, 0.11);
      pane(-0.36, -0.01, 0.075, 0.09, 1);
      R("#5d4037", -0.23, 0, 0.075, 0.12);
      // Turm mit Ringen in Spielerfarbe
      P("#f7fafc", [0.08, 0.1, 0.14, -0.78, 0.32, -0.78, 0.38, 0.1]);
      for (const [a, b] of [[-0.02, -0.22], [-0.4, -0.58]]) {
        const l = (y) => 0.08 + ((0.1 - y) / 0.88) * 0.06,
          r = (y) => 0.46 - l(y);
        P(c, [l(a), a, l(b), b, r(b), b, r(a), a]);
      }
      P("#0a182420", [0.29, 0.1, 0.27, -0.78, 0.32, -0.78, 0.38, 0.1]);
      R("#37474f", 0.09, -0.82, 0.28, 0.05);
      R(t.o == 1 ? "#fff3b0" : "#546e7a", 0.15, -0.96, 0.16, 0.14);
      P(d, [0.11, -0.96, 0.23, -1.09, 0.35, -0.96]);
    },
    /** Torhaus des Gezeitenbrechers: Das Tor steht offen, sobald es Meridian gehört. */
    gatehouse(t) {
      const c = t.o ? team(t.o)[0] : "#b0bec5",
        up = t.o == 1 ? 0.3 : 0;
      plate("#a39c8a", 0.86);
      O("#0a121a40", 0.06, 0.26, 0.6, 0.12);
      R("#26474f", -0.3, -0.5, 0.6, 0.72);
      if (up) R("#4d8fa3", -0.3, 0.02, 0.6, 0.2);
      // Torblatt mit Warnstreifen
      R("#6d7f86", -0.3, -0.2 - up, 0.6, 0.4);
      for (let i = 0; i < 6; i++) R("#546e7a", -0.26 + i * 0.095, -0.17 - up, 0.03, 0.29);
      R("#fbc02d", -0.3, 0.13 - up, 0.6, 0.07);
      for (let i = 0; i < 5; i++) P("#37474f", [-0.28 + i * 0.12, 0.2 - up, -0.23 + i * 0.12, 0.13 - up, -0.18 + i * 0.12, 0.13 - up, -0.23 + i * 0.12, 0.2 - up]);
      // Pfeiler und Maschinenhaus
      for (const x of [-0.52, 0.3]) {
        R("#bdb7a7", x, -0.6, 0.22, 0.86);
        R("#0a182420", x + 0.15, -0.6, 0.07, 0.86);
        R(c, x, -0.36, 0.22, 0.08);
        pane(x + 0.05, -0.18, 0.07, 0.1, x > 0);
      }
      R("#cfc9ba", -0.6, -0.82, 1.2, 0.26);
      R(c, -0.6, -0.86, 1.2, 0.06);
      for (let i = 0; i < 6; i++) pane(-0.52 + i * 0.18, -0.74, 0.11, 0.1, i % 2);
      for (const x of [-0.53, 0.53]) O(t.o == 1 ? "#69f0ae" : "#ff5252", x, -0.91, 0.045);
      // Ventilrad
      g.strokeStyle = ink("#c62828");
      g.lineWidth = 0.035;
      g.beginPath();
      g.ellipse(0, 0.12, 0.11, 0.11, 0, 0, TAU);
      for (let i = 0; i < 3; i++) g.moveTo(cos(i * 1.047) * 0.11, 0.12 + sin(i * 1.047) * 0.11), g.lineTo(-cos(i * 1.047) * 0.11, 0.12 - sin(i * 1.047) * 0.11);
      g.stroke();
    },
    H(t) {
      const p = t.o || 1;
      plate("#b9b6a8", 0.92);
      lampAt("#ffca2877", 0, -0.1, 1.05);
      BUILD["H" + p](t, team(t.o)[0], team(t.o)[1]);
    },
    /** Meridian: weiße Admiralität mit Leuchtturm. */
    H1(t, c, d) {
      P("#0a121a40", [0.5, -0.2, 0.62, -0.1, 0.62, 0.36, -0.5, 0.36, -0.58, 0.28, 0.5, 0.28]);
      // Leuchtturm
      P("#f7fafc", [-0.52, 0.2, -0.46, -0.66, -0.28, -0.66, -0.22, 0.2]);
      P(c, [-0.505, 0, -0.49, -0.2, -0.25, -0.2, -0.235, 0]);
      P(c, [-0.48, -0.38, -0.47, -0.52, -0.27, -0.52, -0.26, -0.38]);
      P("#0a182420", [-0.34, 0.2, -0.32, -0.66, -0.28, -0.66, -0.22, 0.2]);
      R("#37474f", -0.51, -0.7, 0.28, 0.05);
      R(lit.n > 0.3 ? "#fff3b0" : "#b3e5fc", -0.45, -0.84, 0.16, 0.14);
      P(d, [-0.49, -0.84, -0.37, -0.97, -0.25, -0.84]);
      // Flügel und Mittelbau
      R("#eceff1", -0.2, -0.16, 0.74, 0.44);
      R("#cfd8dc", 0.4, -0.16, 0.14, 0.44);
      P(d, [-0.24, -0.16, -0.14, -0.32, 0.48, -0.32, 0.58, -0.16]);
      P(c, [-0.14, -0.32, 0.48, -0.32, 0.5, -0.29, -0.16, -0.29]);
      P("#f7fafc", [0.02, -0.16, 0.17, -0.44, 0.32, -0.16]);
      O(c, 0.17, -0.25, 0.05);
      for (let i = 0; i < 4; i++) {
        pane(-0.14 + i * 0.165, -0.08, 0.075, 0.1, i % 3);
        if (i != 2 && i != 1) pane(-0.14 + i * 0.165, 0.09, 0.075, 0.1, i % 2);
      }
      R("#37474f", 0.09, 0.06, 0.16, 0.22);
      R("#b0bec5", 0.04, 0.26, 0.26, 0.05);
    },
    /** Cinder: Ziegelfestung mit Zinnen und Schloten. */
    H2(t, c, d) {
      P("#0a121a40", [0.54, -0.2, 0.66, -0.1, 0.66, 0.36, -0.46, 0.36, -0.54, 0.28, 0.54, 0.28]);
      for (const [x, h] of [[-0.44, 0.92], [-0.24, 0.8]]) {
        P("#5d4a47", [x, -0.1, x + 0.02, -h, x + 0.13, -h, x + 0.15, -0.1]);
        R(c, x + 0.015, -h + 0.07, 0.12, 0.06);
        R("#37302f", x + 0.005, -h - 0.03, 0.14, 0.05);
      }
      R("#8d5548", -0.54, -0.22, 1.08, 0.5);
      R("#6f4037", 0.3, -0.22, 0.24, 0.5);
      for (let i = 0; i < 6; i++) R("#8d5548", -0.54 + i * 0.19, -0.3, 0.12, 0.09);
      R("#6f4037", -0.54, -0.2, 1.08, 0.035);
      // Torturm mit Raute
      R("#a3675a", -0.16, -0.5, 0.36, 0.78);
      R("#7d4a40", 0.1, -0.5, 0.1, 0.78);
      for (let i = 0; i < 3; i++) R("#a3675a", -0.18 + i * 0.15, -0.58, 0.1, 0.09);
      P("#f3e3c8", [0.02, -0.42, 0.14, -0.28, 0.02, -0.14, -0.1, -0.28]);
      P(c, [0.02, -0.37, 0.1, -0.28, 0.02, -0.19, -0.06, -0.28]);
      R("#2f2625", -0.08, 0, 0.2, 0.28);
      for (let i = 0; i < 3; i++) R("#5d4a47", -0.06 + i * 0.065, 0, 0.02, 0.28);
      for (const x of [-0.46, -0.31, 0.26, 0.41]) pane(x, -0.08, 0.075, 0.13, 1);
      R(d, -0.54, 0.24, 1.08, 0.045);
    },
    R(t, v) {
      // Mauerreste; sind sie durchsucht, liegt nur noch Schutt da
      plate("#a39c8a", 0.74);
      O("#0a121a30", 0.06, 0.24, 0.56, 0.13);
      const w = t.q ? "#8f8a80" : "#a9a294",
        s = t.q ? "#6f6b63" : "#837c70",
        h = t.q ? 0.6 : 1;
      P(w, [-0.5, 0.14, -0.5, -0.42 * h, -0.4, -0.5 * h, -0.34, -0.3 * h, -0.22, -0.34 * h, -0.2, -0.1 * h, -0.08, -0.06 * h, -0.08, 0.14]);
      P(s, [-0.5, 0.14, -0.5, -0.42 * h, -0.44, -0.46 * h, -0.42, 0.14]);
      R("#4a463f", -0.34, -0.12 * h, 0.09, 0.16 * h);
      P(w, [0.14, 0.18, 0.16, -0.22 * h, 0.26, -0.28 * h, 0.3, -0.08 * h, 0.44, -0.16 * h, 0.5, 0.18]);
      P(s, [0.4, 0.18, 0.4, -0.14 * h, 0.44, -0.16 * h, 0.5, 0.18]);
      // Säule
      if (!t.q) {
        R("#c4bdae", -0.02, -0.36, 0.11, 0.48);
        R("#948d80", 0.05, -0.36, 0.04, 0.48);
        R("#d4cdbf", -0.05, -0.41, 0.17, 0.06);
      }
      for (const [x, y, r] of [[-0.24, 0.22, 0.07], [0.02, 0.26, 0.09], [0.3, 0.27, 0.06], [-0.46, 0.24, 0.05], [0.14, 0.2, 0.05]]) {
        P(s, [x - r, y + r * 0.5, x - r * 0.7, y - r * 0.6, x + r * 0.4, y - r * 0.8, x + r, y + r * 0.5]);
        P(w, [x - r * 0.7, y - r * 0.6, x + r * 0.4, y - r * 0.8, x + r * 0.2, y - r * 0.1, x - r * 0.5, y]);
      }
      if (V.biome != "arctic" && V.biome != "desert") {
        O("#5e8a3e99", -0.36, 0.13, 0.1, 0.035);
        O("#5e8a3e99", 0.4, 0.17, 0.09, 0.03);
      }
    },
    O(t) {
      // Bohrinsel des Originals: Beine, Deck, gelber Bohrturm, Aufbau in Spielerfarbe
      const c = t.o ? team(t.o)[0] : "#cfd8dc";
      lampAt("#ff9a3d66", 0, -0.2, 1);
      O("#04162444", 0.05, 0.42, 0.66, 0.15);
      O("#ffffff26", 0, 0.38, 0.58, 0.1);
      for (const a of [-0.48, -0.14, 0.2, 0.42]) {
        R("#5d4037", a, -0.02, 0.1, 0.42);
        R("#ffffff18", a, -0.02, 0.03, 0.42);
      }
      S("#5d4037", 0.03, [-0.43, 0.05, -0.09, 0.26, 0.25, 0.05, 0.47, 0.26]);
      R("#90a4ae", -0.62, -0.18, 1.24, 0.18);
      R("#b0bec5", -0.62, -0.18, 1.24, 0.045);
      R("#546e7a", -0.62, -0.02, 1.24, 0.03);
      for (let i = 0; i < 9; i++) S("#546e7a", 0.012, [-0.6 + i * 0.15, -0.18, -0.6 + i * 0.15, -0.25]);
      S("#546e7a", 0.012, [-0.62, -0.25, 0.62, -0.25]);
      P("#ffb300", [-0.32, -0.18, -0.1, -0.8, -0.04, -0.8, 0.18, -0.18, 0.11, -0.18, -0.07, -0.68, -0.25, -0.18]);
      S("#c78400", 0.025, [-0.26, -0.32, 0.1, -0.32, -0.2, -0.46, 0.04, -0.46, -0.14, -0.6, 0, -0.6]);
      R(c, 0.24, -0.47, 0.3, 0.29);
      R("#ffffff33", 0.24, -0.47, 0.3, 0.05);
      R("#0a182422", 0.44, -0.47, 0.1, 0.29);
      pane(0.29, -0.37, 0.07, 0.08, 1);
      pane(0.4, -0.37, 0.07, 0.08, 1);
      R("#37474f", 0.2, -0.52, 0.38, 0.05);
    },
  };

  // ---------- Boden zeichnen ----------
  let fog = null; // Sicht der gezeigten Seite (Uint8Array) oder null
  const ix = (c, r) => r * V.W + c,
    tileAt = (c, r) => V.G[clamp(r, 0, V.H - 1) * V.W + clamp(c, 0, V.W - 1)],
    dark = (c, r) => !!fog && !fog[clamp(r, 0, V.H - 1) * V.W + clamp(c, 0, V.W - 1)],
    dry = (t) => !WET.includes(t.t),
    WILD = 0.12; // so weit weichen Küsten von den Feldecken ab
  // Trockenes Land bei Ebbe, Mittelwasser, Flut
  const COAST = { "-1": (t) => dry(t) || t.fl, 0: dry, 1: (t) => dry(t) && t.t != "b" };
  let field = null, // Rand der Felder
    off = null; // alles außerhalb
  function border() {
    field = new Path2D();
    off = new Path2D();
    for (const l of rim([0, 0, V.W - 1, V.H - 1], () => true)) {
      l.forEach(([x, y], i) => field[i ? "lineTo" : "moveTo"](x, y));
      field.closePath();
    }
    off.rect(box.x0 - 1, box.z0 - 1, box.x1 - box.x0 + 2, box.z1 - box.z0 + 2);
    off.addPath(field);
  }

  /** Wellenrand einer Sandbank: wächst mit k = 0..1 aus der Feldmitte und fließt mit den Nachbarn zusammen. */
  function bank(p, x, y, t, k) {
    const n = 9,
      l = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU,
        r = k * (1.02 + 0.3 * k) * (1 + (rnd(t.c, t.r, 30 + i) - 0.5) * 0.62 * (1 - k * 0.6));
      l.push([x + cos(a) * r, y + sin(a) * r * 0.92]);
    }
    trace([l], p);
  }
  const LETTER = (n) => (n > 25 ? String.fromCharCode(64 + floor(n / 26)) : "") + String.fromCharCode(65 + (n % 26));
  /** Kartentisch, Blattrand und Gradeinteilung außerhalb der Felder. */
  function table(a, b, c, d, s) {
    const x0 = box.x0,
      z0 = box.z0,
      w = box.x1 - x0,
      h = box.z1 - z0;
    g.fillStyle = TABLE;
    g.fillRect(a, b, c - a, d - b);
    for (let i = 5; i > 0; i--) {
      g.fillStyle = "rgba(2,8,14,.07)";
      g.beginPath();
      g.roundRect(x0 - RIM - i * 0.07, z0 - RIM - i * 0.07 + 0.1, w + 2 * RIM + i * 0.14, h + 2 * RIM + i * 0.14, 0.1 + i * 0.07);
      g.fill();
    }
    const paper = ["#e9dfc6", "#77797c"],
      dye = ["#22333c", "#141d27"];
    g.fillStyle = ink(paper);
    g.fillRect(x0 - RIM, z0 - RIM, w + 2 * RIM, h + 2 * RIM);
    g.fillStyle = g.strokeStyle = ink(dye);
    g.lineWidth = 0.05;
    g.strokeRect(x0 - 0.04, z0 - 0.04, w + 0.08, h + 0.08);
    g.lineWidth = 0.022;
    g.strokeRect(x0 - 0.24, z0 - 0.24, w + 0.48, h + 0.48);
    g.strokeRect(x0 - RIM + 0.12, z0 - RIM + 0.12, w + 2 * RIM - 0.24, h + 2 * RIM - 0.24);
    // Teilstriche: eine Spalte bzw. eine Reihe je Balken
    for (let i = 0; i * X < w; i += 2) for (const y of [z0 - 0.21, z0 + h + 0.07]) g.fillRect(x0 + i * X, y, min(X, w - i * X), 0.14);
    for (let i = 0; i * 1.5 < h; i += 2) for (const x of [x0 - 0.21, x0 + w + 0.07]) g.fillRect(x, z0 + i * 1.5, 0.14, min(1.5, h - i * 1.5));
    if (s < 22) return;
    // Schrift in Bildpunkten, damit sie sauber gerastert wird
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.font = Tags.FONT(0.33 * s, 600);
    g.textAlign = "center";
    g.textBaseline = "middle";
    const put = (t, x, y) => x > a - 1 && x < c + 1 && y > b - 1 && y < d + 1 && g.fillText(t, (x - a) * s, (y - b) * s);
    for (let i = 0; i < V.W; i++) for (const y of [z0 - 0.52, z0 + h + 0.54]) put(i + 1, x0 + (i + 0.5) * X, y);
    for (let i = 0; i < V.H; i++) for (const x of [x0 - 0.53, x0 + w + 0.53]) put(LETTER(i), x, z0 + (i + 0.62) * 1.5);
    g.restore();
  }
  const TABLE = "#0b2131";

  /** Zeichnet den Ausschnitt a, b … c, d (Welt) im Maßstab s; lv = Pegel −1 … 1, auch Zwischenstände. */
  function ground(a, b, c, d, s, lv) {
    const px = 1 / s,
      ebb = max(0, -lv),
      flo = max(0, lv),
      fine = s > 15,
      put = (x, y) => g.setTransform(s, 0, 0, s, (x - a) * s, (y - b) * s),
      home = () => put(0, 0),
      cells = [],
      hexa = new Path2D(),
      // Umrisse nur für diesen Ausschnitt; zwei Felder Zugabe, damit der Schnittrand draußen liegt
      win = [
        max(-2, floor(a / X - 2.5)),
        max(-2, floor((b - 1) / 1.5) - 2),
        min(V.W + 1, ceil(c / X) + 2),
        min(V.H + 1, ceil((d + 1) / 1.5) + 2),
      ],
      edge = (has, grow = 0) => rim(win, (i, r) => has(tileAt(i, r)), grow, WILD),
      out = (has, grow) => trace(edge(has, grow));
    hexTo(hexa, 0, 0, 1.012);
    home();
    g.globalAlpha = 1;
    g.lineJoin = g.lineCap = "round";
    if (a < box.x0 || b < box.z0 || c > box.x1 || d > box.z1) table(a, b, c, d, s);
    if (a > box.x1 || b > box.z1 || c < box.x0 || d < box.z0) return;
    const some = { deep: 0, flat: 0, land: 0, sand: 0, fog: 0 };
    for (let r = max(-1, floor((b - 1.2) / 1.5)); r <= min(V.H, ceil((d + 1.2) / 1.5)); r++)
      for (let i = max(-1, floor(a / X - 1.2)); i <= min(V.W, ceil(c / X + 0.7)); i++) {
        const t = tileAt(i, r),
          [x, y] = Hex.pos(i, r),
          wet = !dry(t);
        cells.push({ t, x, y, v: dye(i, r), on: i >= 0 && r >= 0 && i < V.W && r < V.H, wet, i, r });
        if ("dO".includes(t.t)) some.deep++;
        if (t.fl) some.flat++;
        if (!wet) some[t.t == "b" ? "sand" : "land"]++;
        if (dark(i, r)) some.fog++;
      }
    g.save();
    g.beginPath();
    g.rect(box.x0, box.z0, box.x1 - box.x0, box.z1 - box.z0);
    g.clip();

    // Meer: Verlauf je Feld wie im Original, das ergibt die Schuppen
    const scale = (l) => {
      const f = g.createLinearGradient(0, -1, 0, 1);
      f.addColorStop(0, ink(l[0]));
      f.addColorStop(1, ink(l[1]));
      return f;
    };
    const waters = (l, has) => {
      const f = scale(l);
      for (const z of cells) {
        if (!has(z)) continue;
        put(z.x, z.y);
        g.fillStyle = f;
        g.fill(hexa);
        if (z.wet && (z.v > 0.74 || z.v < 0.16)) {
          g.fillStyle = z.v > 0.5 ? "#ffffff0a" : "#0010200c";
          g.fill(hexa);
        }
      }
      home();
    };
    // Tiefe auch unter den Nachbarn: Die gerundete Flachwasserkante lässt deren Ecken frei
    if (some.deep) waters(land.deep, () => true);
    if (some.deep < cells.length) {
      const shoal = some.deep ? out((t) => t.t != "d" && t.t != "O") : null;
      g.save();
      if (shoal) {
        g.strokeStyle = ink(land.sea[1]);
        for (const [w, k] of [[0.62, 0.16], [0.4, 0.22], [0.2, 0.3]]) {
          g.globalAlpha = k;
          g.lineWidth = w;
          g.stroke(shoal);
        }
        g.globalAlpha = 1;
        g.clip(shoal);
      }
      waters(land.sea, () => true);
      g.restore();
    }
    // Schatten der Küste liegen im Wasser, nie auf Watt oder Strand
    const sand = some.sand ? out((t) => t.t == "b", 0.04) : null,
      firm = some.land ? out(COAST[1], 0.03) : null;
    g.strokeStyle = ink(["#0a263a", "#02070d"]);
    g.lineWidth = 0.45;
    for (const [p, k] of [[sand, 0.13 * (1 - flo)], [firm, 0.13]])
      if (p) {
        g.globalAlpha = k;
        g.stroke(p);
      }
    g.globalAlpha = 1;
    if (some.flat) shoals(cells, edge, ebb, flo, px, fine);
    if (V.biome == "arctic" && fine)
      for (const z of cells) if (z.on && "~d".includes(z.t.t) && !z.t.fl && rnd(z.i, z.r, 12) < 0.3) floe(z);
    if (fine && Save.get("grid")) {
      g.strokeStyle = ink(["#ffffff20", "#bcd8ff14"]);
      g.lineWidth = max(0.012, px);
      const p = new Path2D();
      for (const z of cells) if (z.on && z.wet) hexTo(p, z.x, z.y);
      g.stroke(p);
    }
    if (sand) beaches(cells, sand, flo, fine);
    if (firm) lands(cells, firm, px, fine, put, home, hexa);
    ways(cells, ebb);
    // Halbe Felder am Rand gehören nicht zum Spielfeld
    g.fillStyle = "rgba(10,23,34,.34)";
    g.fill(off, "evenodd");
    for (const z of cells) if (z.on && z.t.o) mine(z, fine);
    for (const z of cells) {
      const k = z.t.t;
      if (!z.on || (k != "f" && k != "m" && !BUILD[k])) continue;
      put(z.x, z.y - (BUILD[k] ? NORTH : 0));
      if (k == "f") forest(z.v);
      else if (k == "m") mountain(z.v);
      else (BUILD[z.t.look] || BUILD[k])(z.t, z.v);
    }
    home();
    if (some.fog) hatch(a, b, c, d, px, s, win);
    g.restore();
  }
  const NORTH = 0.13; // Bauten rücken etwas nach Norden, davor ist Platz für die Einheit

  /** Watt: unter Wasser eine helle, gepunktet umrandete Fläche, bei Ebbe nasser Sand mit Rippeln und Prielen. */
  function shoals(cells, edge, ebb, flo, px, fine) {
    const L = edge((t) => t.fl, -0.06),
      flat = trace(L);
    g.fillStyle = ink(land.mud);
    g.globalAlpha = 0.3 - flo * 0.17;
    g.fill(flat);
    const k0 = (0.62 - flo * 0.3) * (1 - ebb);
    if (k0 > 0.02) {
      g.globalAlpha = k0;
      g.strokeStyle = ink(["#f6ecca", "#9aa3a0"]);
      g.lineWidth = max(0.055, 1.4 * px);
      if (fine) g.stroke(stitch(L, 5, 0));
    }
    g.globalAlpha = 1;
    if (ebb < 0.02) return;
    const low = trace(edge(COAST[-1], 0.03)),
      p = new Path2D(),
      w = new Path2D(),
      k = ebb ** 0.8;
    for (const z of cells)
      if (z.t.fl) {
        bank(p, z.x, z.y, z.t, k);
        bank(w, z.x, z.y, z.t, k * 1.08 + 0.05);
      }
    g.save();
    g.clip(low);
    g.fillStyle = ink(["#5d5338", "#1c2026"]);
    g.globalAlpha = 0.34 * min(1, ebb * 2);
    g.fill(w);
    g.globalAlpha = min(1, ebb * 1.8);
    g.fillStyle = ink(land.mud);
    g.fill(p);
    if (fine && ebb > 0.4) {
      g.globalAlpha = (ebb - 0.4) / 0.6;
      const rip = new Path2D(),
        pool = new Path2D(),
        dots = new Path2D();
      for (const z of cells) {
        if (!z.t.fl) continue;
        const { x, y, i, r } = z;
        for (let n = 0; n < 4; n++) {
          const u = x + (rnd(i, r, n) - 0.5) * 1.1,
            v = y + (rnd(i, r, n + 5) - 0.5) * 1.2,
            l = 0.2 + rnd(i, r, n + 9) * 0.16;
          rip.moveTo(u - l, v);
          rip.quadraticCurveTo(u - l / 2, v - 0.09, u, v);
          rip.quadraticCurveTo(u + l / 2, v + 0.09, u + l, v);
          dots.rect(x + (rnd(i, r, n + 13) - 0.5) * 1.3, y + (rnd(i, r, n + 17) - 0.5) * 1.3, 0.035, 0.035);
        }
        if (rnd(i, r, 22) < 0.6 && !z.t.rd) {
          const u = x + (rnd(i, r, 23) - 0.5) * 0.8,
            v = y + (rnd(i, r, 24) - 0.5) * 0.9;
          const w = 0.2 + rnd(i, r, 25) * 0.14,
            t = (rnd(i, r, 26) - 0.5) * 0.7;
          pool.moveTo(u + cos(t) * w, v + sin(t) * w);
          pool.ellipse(u, v, w, 0.075, t, 0, TAU);
        }
      }
      g.strokeStyle = ink(["#8f774b66", "#0d141c66"]);
      g.lineWidth = 0.03;
      g.stroke(rip);
      g.fillStyle = ink(land.sea[0]);
      g.fill(pool);
      g.strokeStyle = ink(["#ffffff66", "#b9d6ff33"]);
      g.lineWidth = 0.018;
      g.stroke(pool);
      g.fillStyle = ink(["#fff8e4", "#aab4bb"]);
      g.fill(dots);
    }
    // nasser Rand zum Wasser
    g.globalAlpha = 0.4 * max(0, ebb * 2 - 1);
    g.strokeStyle = ink(["#7b6a42", "#10161c"]);
    g.lineWidth = 0.13;
    g.stroke(low);
    g.restore();
    g.globalAlpha = 1;
  }
  const floe = ({ x, y, i, r }) => {
    const u = x + (rnd(i, r, 40) - 0.5) * 0.7,
      v = y + (rnd(i, r, 41) - 0.5) * 0.7,
      s = 0.16 + rnd(i, r, 42) * 0.2,
      l = [];
    for (let n = 0; n < 6; n++) {
      const a = (n / 6) * TAU,
        d = s * (0.75 + rnd(i, r, 43 + n) * 0.5);
      l.push(u + cos(a) * d * 1.3, v + sin(a) * d * 0.75);
    }
    g.save();
    g.translate(0, 0.045);
    P(["#7fb3cc", "#2c4d63"][lit.n > 0.5 ? 1 : 0], l);
    g.restore();
    P("#f4fafd", l);
  };

  /** Strände; bei Flut schimmert der Sand noch durchs Wasser. */
  function beaches(cells, p, flo, fine) {
    const sea = blend(land.sea[0][0], land.sea[1][0], 0.35),
      seaN = blend(land.sea[0][1], land.sea[1][1], 0.35),
      sunk = (c, k) => ink([blend(c, sea, flo * k), blend(dusk(c), seaN, flo * k)]);
    g.strokeStyle = sunk(land.sand[0], 0.84);
    g.lineWidth = 0.26 - flo * 0.1;
    g.stroke(p);
    g.save();
    g.clip(p);
    g.fillStyle = sunk(land.beach, 0.72);
    g.fill(p);
    if (fine) {
      // Muscheln, Kiesel und die Linien der letzten Wellen
      const l = new Path2D();
      g.globalAlpha = 1 - flo * 0.75;
      for (const { t, x, y, i, r } of cells) {
        if (t.t != "b") continue;
        for (let n = 0; n < 6; n++)
          O(n % 2 ? "#b99a5c" : "#fffdf2", x + (rnd(i, r, n) - 0.5) * 1.3, y + (rnd(i, r, n + 6) - 0.5) * 1.3, 0.022);
        for (let n = 0; n < 2; n++) {
          const u = x + (rnd(i, r, n + 14) - 0.5) * 0.8,
            v = y + (rnd(i, r, n + 16) - 0.5) * 1.1;
          l.moveTo(u - 0.28, v);
          l.quadraticCurveTo(u - 0.13, v - 0.08, u, v);
          l.quadraticCurveTo(u + 0.13, v + 0.08, u + 0.28, v);
        }
      }
      g.strokeStyle = ink(["#c9ab6c77", "#1c1f2866"]);
      g.lineWidth = 0.03;
      g.stroke(l);
      g.globalAlpha = 1;
    }
    g.restore();
  }
  /** Alles, was immer trocken liegt: Sandsaum, Wiesen, Bergböden. */
  function lands(cells, p, px, fine, put, home, hexa) {
    const L = land;
    g.strokeStyle = g.fillStyle = ink(L.sand);
    g.lineWidth = 0.24;
    g.stroke(p);
    g.fill(p); // gerundete Buchten reichen etwas über die Felder hinaus
    g.save();
    g.clip(p);
    const hue = new Map();
    for (const z of cells) {
      if (z.wet || z.t.t == "b") continue;
      const id = (z.t.t == "m" ? 100 : 0) + ((z.v * 17) | 0);
      let f = hue.get(id);
      if (!f) hue.set(id, (f = ink(z.t.t == "m" ? L.hill(z.v) : L.lawn(z.v))));
      put(z.x, z.y);
      g.fillStyle = f;
      g.fill(hexa);
    }
    home();
    // Kanten: oben ein Hauch Licht, unten Schatten, dazwischen die feine Linie des Originals
    const up = new Path2D(),
      lo = new Path2D(),
      hx = new Path2D(),
      E = (p, x, y, l, s) => l.forEach((n, i) => p[i ? "lineTo" : "moveTo"](x + CORNER[n][0] * s, y + CORNER[n][1] * s));
    for (const z of cells) {
      if (z.wet || z.t.t == "b") continue;
      if (fine) {
        E(up, z.x, z.y, [4, 5, 0], 0.95);
        E(lo, z.x, z.y, [1, 2, 3], 0.95);
      }
      if (z.on) hexTo(hx, z.x, z.y);
    }
    if (fine) {
      g.lineWidth = 0.055;
      g.strokeStyle = ink(["#ffffff26", "#ffffff0a"]);
      g.stroke(up);
      g.strokeStyle = ink(["#00000012", "#00000024"]);
      g.stroke(lo);
      tufts(cells);
    }
    g.strokeStyle = ink(Save.get("grid") ? ["#0000002e", "#ffffff1e"] : ["#00000016", "#ffffff10"]);
    g.lineWidth = max(0.018, px);
    g.stroke(hx);
    g.restore();
  }
  /** Grasbüschel des Originals, dazu je nach Landschaft Kleinkram. */
  function tufts(cells) {
    const p = new Path2D(),
      B = V.biome,
      h = 0.075;
    for (const { t, x, y, v, wet, i, r } of cells) {
      if (wet) continue;
      if (t.t != "." && t.t != "R") continue;
      for (let n = 0; n < 3; n++) {
        const a = x + (((v * 7 + n * 0.37) % 1) - 0.5) * 1.1,
          b = y + (((v * 13 + n * 0.61) % 1) - 0.5) * 1.1;
        if (B == "desert") {
          p.moveTo(a - 0.13, b);
          p.quadraticCurveTo(a, b - 0.07, a + 0.13, b);
        } else if (B == "arctic") {
          p.moveTo(a - 0.09, b);
          p.lineTo(a + 0.05, b);
        } else {
          p.moveTo(a - h * 0.7, b - h);
          p.lineTo(a, b);
          p.lineTo(a + h * 0.7, b - h);
        }
      }
      const k = rnd(i, r, 50),
        u = x + (rnd(i, r, 51) - 0.5) * 0.9,
        w = y + (rnd(i, r, 52) - 0.5) * 0.9;
      if (k > 0.2 || t.rd) continue;
      if (B == "temperate" || B == "tropic") {
        // ein paar Blüten
        const c = ["#fff3b8", "#ffffff", "#ffd1dc"][floor(k * 14.9)];
        for (let n = 0; n < 4; n++) O(c, u + (rnd(i, r, 53 + n) - 0.5) * 0.4, w + (rnd(i, r, 57 + n) - 0.5) * 0.3, 0.026);
      } else if (B == "desert") {
        // Kaktus
        O("#0a121a30", u + 0.06, w + 0.02, 0.12, 0.04);
        g.lineCap = "round";
        S("#4f8a4c", 0.085, [u, w, u, w - 0.3]);
        S("#4f8a4c", 0.06, [u, w - 0.1, u - 0.1, w - 0.12, u - 0.1, w - 0.22]);
        S("#4f8a4c", 0.06, [u, w - 0.15, u + 0.1, w - 0.17, u + 0.1, w - 0.25]);
        S("#86b878", 0.02, [u - 0.015, w - 0.02, u - 0.015, w - 0.29]);
      } else if (B == "volcanic") {
        S("#1c1716aa", 0.035, [u - 0.22, w - 0.06, u - 0.05, w + 0.03, u + 0.06, w - 0.04, u + 0.24, w + 0.05]);
        if (k < 0.08) S("#ff7a2ecc", 0.018, [u - 0.12, w - 0.005, u - 0.05, w + 0.03, u + 0.06, w - 0.04]);
      } else {
        P("#b9cbd8", [u - 0.1, w + 0.02, u - 0.04, w - 0.08, u + 0.07, w - 0.06, u + 0.11, w + 0.02]);
        P("#ffffff", [u - 0.04, w - 0.08, u + 0.07, w - 0.06, u + 0.04, w - 0.03, u - 0.06, w - 0.035]);
      }
    }
    g.strokeStyle = ink(land.tuft);
    g.lineWidth = 0.034;
    g.stroke(p);
  }
  /** Straßen; über Watt ein Damm aus Steinen, der bei höherem Wasser verschwindet. */
  function ways(cells, ebb) {
    const p = new Path2D(),
      w = new Path2D(),
      stones = [];
    for (const z of cells) {
      if (!z.t.rd || !z.on) continue;
      const o = z.t.fl ? w : p,
        l = [];
      for (let d = 0; d < 6; d++) if ((z.t.rd >> d) & 1) l.push([z.x + cos((d * PI) / 3) * 0.866, z.y + sin((d * PI) / 3) * 0.866]);
      if (l.length == 2) {
        o.moveTo(...l[0]);
        o.quadraticCurveTo(z.x, z.y, ...l[1]);
      } else
        for (const m of l) {
          o.moveTo(z.x, z.y);
          o.lineTo(...m);
        }
      if (z.t.fl) stones.push(z);
    }
    const pass = (o, k) => {
      for (const [c, n, a] of [["#6e5a38", 0.3, 0.5], [land.road, 0.215, 1], ["#ffffff", 0.05, 0.14]]) {
        g.strokeStyle = ink(c);
        g.lineWidth = n;
        g.globalAlpha = a * k;
        g.stroke(o);
      }
      g.globalAlpha = 1;
    };
    if (stones.length) {
      const k = 0.3 + 0.7 * ebb;
      g.strokeStyle = ink("#6f6a5f");
      g.globalAlpha = k * 0.85;
      g.lineWidth = 0.46;
      g.stroke(w);
      g.strokeStyle = ink("#b3aa98");
      g.globalAlpha = k;
      g.lineWidth = 0.42;
      g.setLineDash([0.001, 0.13]);
      g.lineWidth = 0.1;
      g.stroke(w);
      g.setLineDash([]);
      pass(w, k);
    }
    pass(p, 1);
  }
  /** Besitz: farbiger Rand wie im Original. Cinder zusätzlich mit offenen Ecken und Rauten. */
  function mine({ t, x, y }, fine) {
    const [c] = team(t.o),
      s = 0.9;
    g.fillStyle = css8a(c, 0.13);
    g.beginPath();
    hexTo(g, x, y, s);
    g.fill();
    g.strokeStyle = ink(c, c);
    g.lineWidth = 0.075;
    g.beginPath();
    if (t.o == 1) hexTo(g, x, y, s);
    else
      for (let i = 0; i < 6; i++) {
        const [a, b] = CORNER[i],
          [u, v] = CORNER[(i + 1) % 6];
        g.moveTo(x + s * lerp(a, u, 0.17), y + s * lerp(b, v, 0.17));
        g.lineTo(x + s * lerp(a, u, 0.83), y + s * lerp(b, v, 0.83));
      }
    g.stroke();
    if (t.o == 2 && fine) {
      g.fillStyle = ink(c, c);
      for (const [a, b] of CORNER) {
        const u = x + a * s,
          v = y + b * s;
        line([u, v - 0.085, u + 0.085, v, u, v + 0.085, u - 0.085, v]);
        g.fill();
      }
    }
  }
  const css8a = (c, a) => {
    const v = rgb(c);
    return css([v[0], v[1], v[2], a]);
  };
  /** Nebel des Krieges: Wo niemand hinsieht, liegt nur die Seekarte – Papier mit Schraffur. */
  function hatch(a, b, c, d, px, s, win) {
    const p = new Path2D(),
      n = 0.27,
      L = rim(win, dark, 0, 0.06),
      veil = trace(L);
    g.save();
    g.fillStyle = ink(["#e8dcb9", "#5b6470"]);
    g.globalAlpha = lerp(0.56, 0.5, lit.n);
    g.fill(veil);
    g.clip(veil);
    g.globalAlpha = 1;
    // Schräge Striche; feste Lage in der Welt, damit Kacheln nahtlos passen
    for (let i = floor((a - d) / n); i * n < c - b; i++) {
      p.moveTo(i * n + b, b);
      p.lineTo(i * n + d, d);
    }
    g.strokeStyle = ink(["#2b3a4033", "#0a121b5c"]);
    g.lineWidth = max(0.03, 0.7 * px);
    if (s > 9) g.stroke(p);
    // Rand der Vermessung
    g.strokeStyle = ink(["#2b3a40", "#0a121b"]);
    g.globalAlpha = 0.24;
    g.lineWidth = 0.34;
    g.stroke(veil);
    g.globalAlpha = 0.8;
    g.lineWidth = max(0.075, 1.6 * px);
    g.stroke(stitch(L, 2, 0.44));
    g.restore();
  }

  // ---------- Kacheln: der fertige Boden ----------
  // Ein Blatt ist die Karte in einem Maßstab, zerlegt in Kacheln. Gezeigt wird cur; nach dem Zoomen entsteht im
  // Hintergrund nxt, bis alles Sichtbare fertig ist. low ist die ganze Karte klein und füllt Lücken.
  const TS = 512,
    pool = []; // freie Leinwände
  let cur = null,
    nxt = null,
    low = null,
    calmAt = 0, // seit wann steht der Maßstab still
    fadeMs = 420,
    level = 0, // Pegel, mit dem gezeichnet wird
    painted = 0, // Kacheln, die in diesem Bild entstanden sind
    tide = null; // { a, b, t } laufender Wechsel
  const sheet = (s, w = TS, h = TS) => ({ s, w, h, T: new Map() }),
    blank = (w, h) => {
      const i = pool.findIndex((c) => c[0].width == w && c[0].height == h);
      return i < 0 ? canvas(w, h, { alpha: false }) : pool.splice(i, 1)[0];
    },
    drop = (c) => c && pool.length < 28 && pool.push(c);
  function scrap(L) {
    if (L) for (const t of L.T.values()) (drop(t.a), drop(t.b));
  }
  /** Kacheln eines Blatts im Weltausschnitt, die Mitte zuerst. */
  function tiles(L, a, b, c, d) {
    const l = [],
      w = L.w / L.s,
      h = L.h / L.s,
      mx = (a + c) / 2 / w - 0.5,
      my = (b + d) / 2 / h - 0.5;
    for (let j = floor(b / h); j * h < d; j++)
      for (let i = floor(a / w); i * w < c; i++) {
        const k = i * 4096 + j;
        let t = L.T.get(k);
        if (!t) L.T.set(k, (t = { i, j, a: null, b: null, t0: 0, old: 1 }));
        t.d = hypot(i - mx, j - my);
        l.push(t);
      }
    return l.sort((p, q) => p.d - q.d);
  }
  function paint(L, t) {
    const c = blank(L.w, L.h),
      x = (t.i * L.w) / L.s,
      y = (t.j * L.h) / L.s;
    g = c[1];
    g.save();
    ground(x, y, x + L.w / L.s, y + L.h / L.s, L.s, level);
    g.restore();
    g = G;
    if (t.b) drop(t.b);
    if (t.a) {
      t.b = c;
      t.t0 = 0;
    } else t.a = c;
    t.old = 0;
  }
  /** Boden hat sich geändert: Kacheln um die Felder (Indizes) neu zeichnen, ohne Angabe alle. ms = Überblendung. */
  function dirty(cells, ms = 420) {
    fadeMs = ms;
    for (const L of [cur, nxt, low]) {
      if (!L) continue;
      if (!cells) for (const t of L.T.values()) t.old = 1;
      else
        for (const i of cells) {
          const [x, y] = Hex.pos(i % V.W, (i / V.W) | 0);
          for (const [u, v] of [[-1.6, -1.7], [1.6, -1.7], [-1.6, 1.7], [1.6, 1.7]]) {
            const t = L.T.get(floor(((x + u) * L.s) / L.w) * 4096 + floor(((y + v) * L.s) / L.h));
            if (t) t.old = 1;
          }
        }
    }
  }
  /** Sofort gültig, ohne Übergang (neue Karte, andere Sicht). */
  function wipe() {
    for (const L of [cur, nxt, low]) scrap(L);
    cur = nxt = low = null;
  }
  const VIEW = (m) => [-ox / q - m, -oy / q - m, (cv.width - ox) / q + m, (cv.height - oy) / q + m];
  /** Arbeitet Veraltetes ab, höchstens ms Millisekunden je Bild. */
  function work(ms) {
    const t0 = now(),
      still = !glide && A.k == B.k;
    if (!still) calmAt = t0;
    if (tide) {
      const k = min(1, tide.t / 2.4),
        to = lerp(tide.a, tide.b, soft(k));
      // Zwischenstand erst zeichnen, wenn der vorige ganz zu sehen ist
      if (abs(to - level) > (k < 1 ? 0.12 : 0) && !busy()) {
        level = to;
        dirty(null, 300);
      }
      if (k >= 1 && level == tide.b) tide = null;
    }
    if (!low) {
      const w = box.x1 - box.x0 + 2 * RIM + 0.6,
        h = box.z1 - box.z0 + 2 * RIM + 0.6;
      low = sheet(min(26, 1500 / w, 1000 / h), 256, 256);
    }
    const see = VIEW(0),
      near = VIEW(min(2.4, 300 / q));
    if (!cur) cur = sheet(q);
    if (cur.s != q) {
      if (!nxt || nxt.s != q) {
        scrap(nxt);
        nxt = still && t0 - calmAt > 60 ? sheet(q) : null;
      }
    } else if (nxt) {
      scrap(nxt);
      nxt = null;
    }
    const jobs = [],
      add = (L, r) => {
        for (const t of tiles(L, ...r)) if (!t.a || t.old) jobs.push([L, t]);
      },
      M = [box.x0 - RIM, box.z0 - RIM, box.x1 + RIM, box.z1 + RIM];
    if (nxt) add(nxt, see);
    else if (cur.s == q) add(cur, see);
    let must = jobs.length;
    if (!must && !nxt && cur.s == q) add(cur, near);
    add(low, M);
    let n = 0;
    for (const [L, t] of jobs) {
      if (n && now() - t0 > ms) break;
      paint(L, t);
      n++;
      must--;
    }
    painted = n;
    if (must <= 0) {
      if (nxt) {
        scrap(cur);
        cur = nxt;
        nxt = null;
      }
      // Alles beisammen: gemeinsam überblenden
      for (const L of [cur, low]) for (const t of L.T.values()) if (t.b && !t.t0 && !t.old) t.t0 = t0;
    }
    // Weit entfernte Kacheln wieder freigeben
    if (cur.T.size > 40) {
      const [a, b, c, d] = VIEW(TS / q),
        w = TS / cur.s;
      for (const [k, t] of cur.T)
        if ((t.i + 1) * w < a || t.i * w > c || (t.j + 1) * w < b || t.j * w > d) {
          drop(t.a);
          drop(t.b);
          cur.T.delete(k);
        }
    }
  }
  const busy = () => {
    if (!cur) return true;
    for (const t of tiles(cur, ...VIEW(0))) if (!t.a || t.old || t.b) return true;
    return !!nxt;
  };
  /** Legt ein Blatt auf die Leinwand; Kachelkanten auf ganzen Bildpunkten, damit keine Fugen entstehen. */
  function lay(L, r, all) {
    const k = q / L.s,
      t1 = now();
    let gap = 0;
    for (const t of tiles(L, ...r)) {
      if (t.b && t.t0 && t1 - t.t0 >= fadeMs) {
        drop(t.a);
        t.a = t.b;
        t.b = null;
      }
      const x = round(t.i * L.w * k + ox),
        y = round(t.j * L.h * k + oy),
        w = round((t.i + 1) * L.w * k + ox) - x,
        h = round((t.j + 1) * L.h * k + oy) - y,
        put = (c) => (w == L.w && h == L.h ? G.drawImage(c, x, y) : G.drawImage(c, x, y, w, h));
      if (!t.a) {
        gap++;
        continue;
      }
      if (all && t.b && t.t0) {
        put(t.a[0]);
        G.globalAlpha = (t1 - t.t0) / fadeMs;
        put(t.b[0]);
        G.globalAlpha = 1;
      } else put(t.a[0]);
    }
    return gap;
  }
  function floorshow() {
    G.setTransform(1, 0, 0, 1, 0, 0);
    const see = VIEW(0),
      M = [box.x0 - RIM - 0.3, box.z0 - RIM - 0.3, box.x1 + RIM + 0.3, box.z1 + RIM + 0.3],
      inner = [max(see[0], M[0]), max(see[1], M[1]), min(see[2], M[2]), min(see[3], M[3])];
    let holes = !cur;
    if (cur) for (const t of tiles(cur, ...see)) if (!t.a) holes = true;
    if (holes || cur.s != q) {
      G.fillStyle = TABLE;
      G.fillRect(0, 0, cv.width, cv.height);
      lay(low, inner, false);
    }
    lay(cur, see, true);
  }

  // ---------- Leben: Wellen, Brandung, Rauch, Fahnen ----------
  /** Felder im Bild: f(Feld, x, y, Index), mit Zugabe m. */
  function each(m, f) {
    const [a, b, c, d] = VIEW(m);
    for (let r = max(0, floor((b - 1) / 1.5)); r <= min(V.H - 1, ceil((d + 1) / 1.5)); r++)
      for (let i = max(0, floor(a / X - 0.6)); i <= min(V.W - 1, ceil(c / X + 0.6)); i++) {
        const n = r * V.W + i,
          [x, y] = Hex.pos(i, r);
        f(V.G[n], x, y, n);
      }
  }
  let arcs = null; // Wellenbogen des Originals als Bild
  function waves() {
    if (q < 11) return;
    if (!arcs || arcs.q != q || arcs.key != lit.key) {
      const [c, x] = canvas(0.62 * q, 0.34 * q);
      x.strokeStyle = lit.n > 0.5 ? "#9fd0ff" : "#ffffff";
      x.lineWidth = max(1, 0.034 * q);
      x.lineCap = "round";
      x.beginPath();
      x.arc(0.31 * q, 0.06 * q, 0.22 * q, 0.35, PI - 0.35);
      x.stroke();
      arcs = { c, q, key: lit.key };
    }
    const n = q < 20 ? 1 : 2,
      wild = V.wx && V.wx.k == "storm" ? 1.9 : 1,
      t = time * wild;
    each(0, (z, x, y, k) => {
      if (z.t != "~" && z.t != "d" && !(z.t == "b" && level > 0.6)) return;
      if ((z.fl && level < -0.3) || (fog && !fog[k])) return;
      const v = dye(z.c, z.r);
      for (let i = 0; i < n; i++) {
        const a = (z.t == "d" ? 0.2 : 0.3) + 0.2 * sin(t * 1.1 + v * 19 + i * 2.4);
        if (a < 0.05) continue;
        G.globalAlpha = min(0.6, a * (wild > 1 ? 1.4 : 1));
        G.drawImage(
          arcs.c,
          (x + (v - 0.5) * 0.6 + sin(t * 1.1 + v * 9 + i * 3) * 0.15 - 0.31) * q + ox,
          (y + (i - (n - 1) / 2) * 0.62 + (v - 0.5) * 0.2 - 0.1) * q + oy,
        );
      }
    });
    G.globalAlpha = 1;
  }
  let foam = null; // Küstenlinie eines Pegels mit Richtungen nach außen
  function shore(lv) {
    const L = rim([-1, -1, V.W, V.H], (c, r) => COAST[lv](tileAt(c, r)), 0.03, WILD);
    return {
      lv,
      parts: L.flatMap((l) => {
        const n = l.length,
          P = l.map(([x, y], i) => {
            const a = l[(i || n) - 1],
              b = l[(i + 1) % n],
              w = hypot(b[0] - a[0], b[1] - a[1]) || 1,
              u = (b[1] - a[1]) / w,
              v = -(b[0] - a[0]) / w,
              h = Hex.from(x + u * 0.5, y + v * 0.5),
              on = h.c >= 0 && h.r >= 0 && h.c < V.W && h.r < V.H;
            return [x, y, u, v, x * 1.3 + y * 0.9, on ? h.r * V.W + h.c : -1];
          }),
          out = [];
        for (let i = 0; i < n; i += 10) {
          const p = [];
          for (let j = i - 1; j <= min(n, i + 10) + 1; j++) p.push(P[(j + n) % n]);
          const xs = p.map((z) => z[0]),
            ys = p.map((z) => z[1]);
          out.push({ p, x0: min(...xs), x1: max(...xs), y0: min(...ys), y1: max(...ys) });
        }
        return out;
      }),
    };
  }
  /** Schaum vor der Küste: atmet vor und zurück wie im Original. */
  function surf() {
    if (q < 9) return;
    const lv = round(level),
      a = 1 - 2 * abs(level - lv);
    if (a <= 0.02) return;
    if (!foam || foam.lv != lv) foam = shore(lv);
    const [x0, y0, x1, y1] = VIEW(0.5);
    for (const [w, off, wave, sp, k] of q > 26 ? [[0.13, 0.3, 0.05, 1.1, 0.2], [0.05, 0.2, 0.04, 1.6, 0.72]] : [[0.06, 0.2, 0.04, 1.6, 0.7]]) {
      G.beginPath();
      for (const c of foam.parts) {
        if (c.x1 < x0 || c.x0 > x1 || c.y1 < y0 || c.y0 > y1) continue;
        let px = 0,
          py = 0,
          on = false,
          pen = false;
        c.p.forEach((z, i) => {
          const o = off + sin(time * sp + z[4]) * wave,
            x = z[0] + z[2] * o,
            y = z[1] + z[3] * o,
            see = z[5] >= 0 && (!fog || fog[z[5]]);
          if (i && on && see) {
            const mx = (px + x) / 2,
              my = (py + y) / 2;
            if (!pen) G.moveTo(mx, my);
            else G.quadraticCurveTo(px, py, mx, my);
            pen = true;
          } else pen = false;
          px = x;
          py = y;
          on = see;
        });
      }
      G.strokeStyle = lit.n > 0.5 ? `rgba(159,212,255,${k * 0.5 * a})` : `rgba(255,255,255,${k * a})`;
      G.lineWidth = max(w, 1 / q);
      G.stroke();
    }
  }
  /** Rauch, Fahnen, Radar: kleine Bewegungen auf Bauten, die gerade jemand sieht. */
  function bustle() {
    if (q < 16) return;
    g = G;
    const t = time;
    each(1, (z, x, y, k) => {
      if (fog && !fog[k]) return;
      const by = y - NORTH,
        H2 = z.t == "H" && z.o == 2;
      if ((z.t == "F" && !z.look) || H2)
        for (let i = 0; i < 3; i++) {
          const a = (t / 2.4 + i / 3 + rnd(z.c, z.r)) % 1;
          puff(x + (H2 ? -0.36 : 0.37) + a * 0.22, by - (H2 ? 0.95 : 0.66) - a * 0.5, 0.07 + a * 0.13, 0.55 * (1 - a), H2 ? 1 : 0);
        }
      if (z.t == "O") {
        // Fackel der Bohrinsel
        const f = 0.09 + 0.025 * sin(t * 17) + 0.02 * sin(t * 11);
        P("#ff8f00", [x - 0.12, by - 0.8, x - 0.07 + sin(t * 9) * 0.03, by - 0.8 - f * 2.2, x - 0.02, by - 0.8]);
        P("#ffe082", [x - 0.1, by - 0.8, x - 0.07 + sin(t * 9) * 0.02, by - 0.8 - f * 1.2, x - 0.04, by - 0.8]);
      }
      if (z.t == "L" && !z.look) dish(x, by - 0.42, t * 0.8 + z.c, z.o);
      if (z.o == 1 && z.t == "H" && lit.n > 0.35) ray(x - 0.37, by - 0.77, t, lit.n);
      if (z.o == 1 && z.look == "lighthouse") ray(x + 0.23, by - 0.89, t, max(0.3, lit.n));
      if (z.o) flag(x + (z.t == "H" ? 0.52 : z.t == "O" ? 0.52 : -0.52), by - (z.t == "O" ? 0.5 : 0.18), z.o, t + z.c);
    });
  }
  /** Leuchtfeuer: ein umlaufender Lichtkegel der Stärke s, der nach außen verblasst. */
  function ray(x, y, t, s) {
    if (calm) return;
    const w = cos(t * 0.9) * 3.4,
      f = G.createLinearGradient(x, 0, x + (w || 0.01), 0);
    f.addColorStop(0, "rgba(255,243,176,.75)");
    f.addColorStop(0.35, "rgba(255,243,176,.3)");
    f.addColorStop(1, "rgba(255,243,176,0)");
    G.globalAlpha = s * min(1, abs(w) * 0.6);
    G.fillStyle = f;
    line([x, y - 0.04, x + w, y - 0.5, x + w, y + 0.42, x, y + 0.04]);
    G.fill();
    G.globalAlpha = 1;
  }
  function dish(x, y, a, o) {
    const w = cos(a),
      c = o ? team(o)[0] : "#cfd8dc";
    G.save();
    G.translate(x, y);
    G.scale(max(0.18, abs(w)), 1);
    O("#eceff1", 0, -0.12, 0.3, 0.26);
    O(w > 0 ? "#b0bec5" : "#dfe6ea", 0, -0.12, 0.25, 0.21);
    if (w > 0) {
      S("#546e7a", 0.03, [-0.16, 0.02, 0, -0.14, 0.16, 0.02]);
      O(c, 0, -0.14, 0.055);
    }
    G.restore();
  }
  /** Das wehende Fähnchen des Originals; Meridian spitz, Cinder als Banner mit zwei Zipfeln. */
  function flag(x, y, p, t) {
    const [c, d] = team(p),
      w = sin(t * 5) * 0.05,
      h = 0.5;
    G.fillStyle = ink("#263238");
    G.fillRect(x - 0.018, y - h, 0.036, h);
    G.fillStyle = c;
    G.beginPath();
    G.moveTo(x + 0.018, y - h);
    if (p == 2) {
      G.quadraticCurveTo(x + 0.15, y - h + w - 0.02, x + 0.31, y - h + 0.02 - w);
      G.lineTo(x + 0.23, y - h + 0.1 - w * 0.5);
      G.lineTo(x + 0.31, y - h + 0.18 - w);
      G.quadraticCurveTo(x + 0.15, y - h + 0.17 + w, x + 0.018, y - h + 0.18);
    } else {
      G.quadraticCurveTo(x + 0.16, y - h + w - 0.05, x + 0.33, y - h + 0.08 - w * 0.5);
      G.lineTo(x + 0.018, y - h + 0.18);
    }
    G.fill();
    G.strokeStyle = d;
    G.lineWidth = 0.018;
    G.stroke();
  }
  const clouds = {}; // weiche Rauchballen, hell und dunkel
  function puff(x, y, r, a, k = 0) {
    if (a <= 0.01) return;
    let c = clouds[k];
    if (!c) {
      const [cv, x] = canvas(64, 64),
        f = x.createRadialGradient(28, 26, 3, 32, 32, 31),
        [u, v, w] = [["#ffffff", "#e8ecef", "#cfd6da"], ["#8a8580", "#6d6865", "#565250"], ["#fff3d6", "#e6cf9f", "#cdb27c"], ["#4b4643", "#35312f", "#262322"]][k];
      f.addColorStop(0, u);
      f.addColorStop(0.55, css8a(v, 0.85));
      f.addColorStop(1, css8a(w, 0));
      x.fillStyle = f;
      x.fillRect(0, 0, 64, 64);
      clouds[k] = c = cv;
    }
    G.globalAlpha = a * lerp(1, 0.55, lit.n);
    G.drawImage(c, x - r, y - r, 2 * r, 2 * r);
    G.globalAlpha = 1;
  }

  // ---------- Einheiten: Zeichnungen ----------
  // Seitenansicht nach rechts wie im Original; Flugzeuge, Drohne und die Zweifeld-Riesen von oben, Nase nach rechts.
  // c Rumpffarbe, d dunkel, h hell. Boden bei y = 0.4, davor Faktor 1.15 wie damals.
  const D0 = "#37474f",
    L0 = "#cfd8dc",
    DK = "#263238",
    SKIN = "#ffe0b2",
    half = (c, x, y, r) => {
      g.fillStyle = ink(c);
      g.beginPath();
      g.arc(x, y, r, PI, 0);
      g.fill();
    },
    /** Rad mit Nabe. */
    wheel = (x, y, r) => {
      O(DK, x, y, r);
      O("#78909c", x, y, r * 0.5);
      O(D0, x, y, r * 0.2);
    },
    /** Gleiskette mit Laufrollen. */
    track = (x, y, w, h, n) => {
      RR(D0, x, y, w, h, h * 0.46);
      R("#ffffff1c", x + h * 0.4, y + 0.012, w - h * 0.8, 0.018);
      const r = h * 0.3;
      for (let i = 0; i < n; i++) {
        const u = x + h * 0.5 + (i * (w - h)) / (n - 1);
        O("#90a4ae", u, y + h * 0.52, r);
        O("#546e7a", u, y + h * 0.52, r * 0.42);
      }
    },
    /** Lichtkante oben auf einem Rumpf. */
    shine = (x, y, w, h = 0.04) => R("#ffffff55", x, y, w, h),
    /** Schaumkante am Rumpf eines Schiffs. */
    keel = (x, y, w) => {
      g.strokeStyle = ink("#ffffffcc", "#bfe0ffaa");
      g.lineWidth = 0.035;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x, y);
      const n = 5;
      for (let i = 0; i < n; i++) g.quadraticCurveTo(x + ((i + 0.5) * w) / n, y + (i % 2 ? -0.035 : 0.045), x + ((i + 1) * w) / n, y);
      g.stroke();
    };
  /** Der Soldat des Originals mit Stiefeln, Rucksack und Arm. */
  function man(c, d, gear) {
    R(d, -0.14, 0.1, 0.105, 0.26);
    R(d, 0.04, 0.1, 0.105, 0.26);
    RR("#37302c", -0.155, 0.32, 0.155, 0.08, 0.03);
    RR("#37302c", 0.03, 0.32, 0.155, 0.08, 0.03);
    RR("#6d5d46", -0.28, -0.18, 0.15, 0.27, 0.05);
    O(c, 0, -0.02, 0.2, 0.26);
    O("#ffffff30", -0.04, -0.11, 0.1, 0.12);
    R("#0a182444", -0.175, 0.07, 0.35, 0.045);
    O(SKIN, 0.01, -0.36, 0.13);
    O("#37302c", 0.075, -0.35, 0.016);
    if (!gear) {
      half(d, 0, -0.39, 0.155);
      RR(d, -0.165, -0.415, 0.36, 0.05, 0.02);
      g.fillStyle = ink("#ffffff33");
      g.beginPath();
      g.arc(-0.04, -0.44, 0.06, PI, 0);
      g.fill();
    }
  }
  const arm = (c, l) => {
    g.lineCap = g.lineJoin = "round";
    S(c, 0.085, l);
    O(SKIN, l[l.length - 2], l[l.length - 1], 0.045);
  };
  const DRAW = {
    T(c, d) {
      man(c, d);
      R("#6d4c41", -0.05, -0.09, 0.14, 0.075);
      R(D0, 0.05, -0.085, 0.42, 0.055);
      R(D0, 0.12, -0.04, 0.05, 0.1);
      arm(d, [-0.06, -0.12, 0.07, 0.01, 0.23, -0.04]);
    },
    Z(c, d) {
      man(c, d);
      RR("#556b2f", -0.32, -0.3, 0.8, 0.14, 0.03);
      R("#ffffff26", -0.32, -0.29, 0.8, 0.03);
      R("#3b4b20", -0.24, -0.3, 0.05, 0.14);
      R("#3b4b20", 0.2, -0.3, 0.05, 0.14);
      P("#ef6c00", [0.48, -0.32, 0.64, -0.23, 0.48, -0.14]);
      arm(d, [-0.02, -0.08, 0.1, -0.02, 0.17, -0.16]);
    },
    E(c, d) {
      man(c, d, 1);
      P("#ffca28", [-0.18, -0.38, -0.11, -0.55, 0.11, -0.55, 0.18, -0.38]);
      RR("#e0a800", -0.19, -0.41, 0.41, 0.05, 0.02);
      R("#8d6e63", 0.2, -0.27, 0.075, 0.54);
      R(L0, 0.1, -0.39, 0.27, 0.13);
      R("#90a4ae", 0.1, -0.3, 0.27, 0.04);
      arm(d, [-0.06, -0.12, 0.07, 0.03, 0.23, -0.02]);
    },
    r(c, d) {
      // Taucher: Neopren, Flaschen, Maske mit Schnorchel, Harpune
      const n = "#2f3f49";
      R(n, -0.14, 0.1, 0.105, 0.24);
      R(n, 0.04, 0.1, 0.105, 0.24);
      P(c, [-0.17, 0.4, -0.13, 0.31, -0.03, 0.31, 0.08, 0.4]);
      P(c, [0.02, 0.4, 0.05, 0.31, 0.15, 0.31, 0.27, 0.4]);
      RR(L0, -0.33, -0.25, 0.11, 0.36, 0.05);
      RR(c, -0.25, -0.25, 0.11, 0.36, 0.05);
      R(D0, -0.34, -0.12, 0.2, 0.04);
      O(n, 0, -0.02, 0.2, 0.26);
      R(c, -0.19, -0.06, 0.38, 0.09);
      O(n, 0, -0.38, 0.155);
      O(SKIN, 0.07, -0.33, 0.08);
      RR("#b3e5fc", 0, -0.44, 0.17, 0.11, 0.04);
      S(DK, 0.025, [0, -0.44, 0.17, -0.44, 0.17, -0.33, 0, -0.33], 1);
      S("#ffca28", 0.045, [-0.13, -0.28, -0.13, -0.6]);
      O("#ef6c00", -0.13, -0.61, 0.035);
      R(D0, 0.02, -0.1, 0.5, 0.045);
      P("#ef6c00", [0.52, -0.14, 0.66, -0.08, 0.52, -0.02]);
      arm(n, [-0.05, -0.12, 0.08, 0.02, 0.24, -0.05]);
    },
    m(c, d) {
      // Miliz: Umhang in Spielerfarbe, breiter Hut, Jagdgewehr
      R("#6d5d46", -0.13, 0.12, 0.1, 0.22);
      R("#6d5d46", 0.04, 0.12, 0.1, 0.22);
      RR("#3e2f27", -0.15, 0.32, 0.15, 0.08, 0.03);
      RR("#3e2f27", 0.03, 0.32, 0.15, 0.08, 0.03);
      P(c, [-0.09, -0.29, 0.09, -0.29, 0.26, 0.17, -0.27, 0.17]);
      P(d, [-0.27, 0.17, -0.245, 0.1, 0.235, 0.1, 0.26, 0.17]);
      P("#ffffff22", [-0.09, -0.29, -0.01, -0.29, -0.13, 0.1, -0.245, 0.1]);
      O(SKIN, 0.01, -0.36, 0.12);
      O("#37302c", 0.07, -0.35, 0.016);
      O("#d9b36a", 0, -0.42, 0.27, 0.06);
      half("#e6c684", 0, -0.42, 0.14);
      R(d, -0.14, -0.455, 0.28, 0.035);
      R("#6d4c41", -0.03, -0.1, 0.2, 0.07);
      R("#455a64", 0.17, -0.095, 0.36, 0.035);
      arm(d, [-0.06, -0.12, 0.06, 0.02, 0.22, -0.05]);
    },
    R(c, d) {
      S(D0, 0.022, [-0.4, -0.02, -0.44, -0.62]);
      P(d, [-0.27, -0.02, -0.16, -0.27, 0.13, -0.27, 0.27, -0.02]);
      P("#b3e5fc", [0.04, -0.23, 0.115, -0.23, 0.215, -0.04, 0.04, -0.04]);
      P("#b3e5fc", [-0.15, -0.21, -0.01, -0.21, -0.01, -0.04, -0.21, -0.04]);
      R(D0, -0.03, -0.35, 0.35, 0.045);
      R(D0, 0, -0.32, 0.07, 0.06);
      RR(c, -0.47, -0.04, 0.95, 0.23, 0.05);
      shine(-0.44, -0.025, 0.88);
      R("#0a182430", -0.47, 0.13, 0.95, 0.05);
      O("#fff59d", 0.45, 0.04, 0.035);
      O(DK, -0.44, 0.02, 0.09);
      wheel(-0.27, 0.25, 0.15);
      wheel(0.28, 0.25, 0.15);
    },
    G(c, d) {
      // Achtrad-Transporter mit Bootsbug
      P(c, [-0.58, -0.02, -0.52, -0.22, 0.3, -0.22, 0.62, 0.02, 0.48, 0.2, -0.52, 0.2]);
      P(d, [-0.55, 0.08, 0.57, 0.08, 0.48, 0.2, -0.52, 0.2]);
      P("#ffffff44", [-0.52, -0.22, 0.3, -0.22, 0.35, -0.18, -0.53, -0.18]);
      R("#f7fafc", -0.55, 0, 1.12, 0.055);
      RR(d, -0.4, -0.3, 0.2, 0.08, 0.02);
      RR(d, 0.02, -0.29, 0.16, 0.07, 0.02);
      R(D0, 0.12, -0.27, 0.32, 0.035);
      for (const x of [-0.42, -0.24, -0.06]) R(DK, x, -0.12, 0.1, 0.05);
      P("#b3e5fc", [0.24, -0.16, 0.34, -0.16, 0.42, -0.08, 0.24, -0.08]);
      for (const x of [-0.42, -0.15, 0.12, 0.38]) wheel(x, 0.27, 0.125);
    },
    L(c, d) {
      track(-0.42, 0.13, 0.86, 0.23, 5);
      P(c, [-0.44, 0.15, -0.3, -0.04, 0.3, -0.04, 0.48, 0.15]);
      P("#ffffff44", [-0.3, -0.04, 0.3, -0.04, 0.34, 0, -0.33, 0]);
      R(L0, 0.05, -0.13, 0.46, 0.055);
      R(D0, 0.47, -0.145, 0.07, 0.085);
      O(d, -0.05, -0.09, 0.165, 0.14);
      half("#ffffff2a", -0.07, -0.12, 0.09);
      S(D0, 0.016, [-0.17, -0.16, -0.22, -0.46]);
    },
    K(c, d) {
      track(-0.51, 0.11, 1.02, 0.26, 5);
      RR(c, -0.42, -0.1, 0.84, 0.27, 0.07);
      P(c, [0.36, -0.09, 0.53, 0.07, 0.4, 0.16, 0.3, 0.1]);
      shine(-0.37, -0.085, 0.72);
      R("#0a182430", -0.42, 0.1, 0.84, 0.05);
      R("#455a64", 0.1, -0.19, 0.53, 0.09);
      R(DK, 0.58, -0.205, 0.08, 0.12);
      O(d, 0, -0.14, 0.23, 0.17);
      half("#ffffff2a", -0.03, -0.18, 0.12);
      RR(D0, -0.09, -0.34, 0.14, 0.06, 0.02);
      R(h1(c), -0.3, 0, 0.16, 0.05);
    },
    M(c, d) {
      track(-0.56, 0.1, 1.13, 0.28, 6);
      RR(c, -0.48, -0.13, 0.94, 0.29, 0.06);
      P(c, [0.4, -0.12, 0.6, 0.06, 0.46, 0.16, 0.34, 0.1]);
      R(d, -0.55, 0.05, 1.12, 0.12);
      for (let i = 0; i < 5; i++) R("#ffffff22", -0.5 + i * 0.22, 0.065, 0.17, 0.085);
      shine(-0.43, -0.115, 0.82);
      R("#455a64", 0.12, -0.33, 0.6, 0.075);
      R("#455a64", 0.12, -0.21, 0.6, 0.075);
      R(DK, 0.68, -0.345, 0.075, 0.1);
      R(DK, 0.68, -0.225, 0.075, 0.1);
      P(d, [-0.3, -0.12, -0.26, -0.36, 0.2, -0.36, 0.3, -0.14]);
      P("#ffffff2a", [-0.26, -0.36, 0.2, -0.36, 0.22, -0.32, -0.27, -0.32]);
      RR(D0, -0.16, -0.43, 0.17, 0.07, 0.02);
      S(D0, 0.018, [-0.22, -0.36, -0.28, -0.64]);
    },
    J(c, d) {
      track(-0.51, 0.13, 1.02, 0.24, 6);
      P(c, [-0.5, 0.16, -0.4, -0.18, 0.02, -0.18, 0.54, 0.16]);
      P("#ffffff44", [-0.4, -0.18, 0.02, -0.18, 0.08, -0.14, -0.41, -0.14]);
      P("#0a182430", [-0.48, 0.1, 0.45, 0.1, 0.54, 0.16, -0.5, 0.16]);
      R(d, -0.05, -0.1, 0.77, 0.095);
      RR(d, -0.08, -0.13, 0.2, 0.16, 0.04);
      R(DK, 0.68, -0.125, 0.1, 0.145);
      RR(D0, -0.33, -0.25, 0.16, 0.08, 0.02);
      R("#f7fafc", -0.36, 0, 0.18, 0.04);
    },
    s(c, d) {
      // Luftkissenboot: Schürze, zwei Mantelpropeller am Heck, Kanone am Bug
      RR(DK, -0.58, 0.13, 1.16, 0.22, 0.11);
      for (let i = 0; i < 8; i++) R("#546e7a", -0.48 + i * 0.13, 0.15, 0.02, 0.18);
      R("#ffffff22", -0.5, 0.14, 1, 0.025);
      P(c, [-0.55, 0.14, -0.55, 0, 0.36, 0, 0.6, 0.14]);
      P("#ffffff55", [-0.55, 0, 0.36, 0, 0.42, 0.035, -0.55, 0.035]);
      P(d, [-0.12, 0, -0.06, -0.2, 0.18, -0.2, 0.3, 0]);
      P("#b3e5fc", [0.05, -0.16, 0.15, -0.16, 0.23, -0.03, 0.05, -0.03]);
      for (const x of [-0.46, -0.25]) {
        O(D0, x, -0.16, 0.085, 0.2);
        O(L0, x, -0.16, 0.05, 0.155);
        S(DK, 0.025, [x, -0.3, x, -0.02]);
      }
      R(D0, 0.34, -0.07, 0.34, 0.05);
      O(D0, 0.36, -0.03, 0.07);
    },
    F(c, d) {
      track(-0.46, 0.12, 0.92, 0.25, 5);
      RR(c, -0.4, -0.05, 0.8, 0.21, 0.05);
      shine(-0.36, -0.035, 0.7);
      at(0, -0.1, -0.78, 1, () => {
        for (const y of [-0.12, 0.03]) {
          R(L0, 0.05, y, 0.6, 0.06);
          R(D0, 0.58, y - 0.012, 0.1, 0.084);
          R("#90a4ae", 0.05, y + 0.04, 0.6, 0.02);
        }
      });
      O(d, 0, -0.09, 0.19);
      half("#ffffff2a", -0.03, -0.13, 0.1);
      S(D0, 0.02, [-0.3, -0.05, -0.3, -0.26]);
      O(L0, -0.3, -0.29, 0.1, 0.06, -0.5);
    },
    S(c, d) {
      RR(D0, -0.48, 0.13, 0.96, 0.16, 0.05);
      RR(c, 0.14, -0.13, 0.34, 0.3, 0.05);
      P("#b3e5fc", [0.3, -0.09, 0.43, -0.09, 0.46, 0.03, 0.3, 0.03]);
      RR(c, -0.46, 0.02, 0.6, 0.15, 0.03);
      shine(-0.43, 0.03, 0.54, 0.03);
      at(-0.12, 0.02, -0.86, 1, () => {
        R(d, -0.06, -0.15, 0.5, 0.3);
        for (const y of [-0.11, 0.03]) {
          R("#eceff1", 0, y, 0.6, 0.085);
          R("#90a4ae", 0, y + 0.06, 0.6, 0.025);
          P("#ef6c00", [0.6, y, 0.74, y + 0.042, 0.6, y + 0.085]);
          R(D0, 0.02, y - 0.03, 0.07, 0.145);
        }
      });
      for (const x of [-0.33, -0.06, 0.32]) wheel(x, 0.29, 0.12);
    },
    A(c, d) {
      at(-0.03, -0.02, -0.6, 1, () => {
        R("#455a64", 0, -0.055, 0.72, 0.11);
        R(DK, 0.66, -0.08, 0.1, 0.16);
        R(d, -0.1, -0.09, 0.42, 0.18);
        R("#ffffff2a", -0.1, -0.09, 0.42, 0.04);
      });
      P(c, [-0.02, -0.26, 0.1, -0.3, 0.2, 0.16, 0.06, 0.2]);
      P("#ffffff3a", [-0.02, -0.26, 0.03, -0.275, 0.11, 0.185, 0.06, 0.2]);
      RR(c, -0.42, 0.02, 0.6, 0.18, 0.04);
      shine(-0.39, 0.035, 0.42, 0.03);
      S(D0, 0.075, [-0.3, 0.18, -0.6, 0.35]);
      R(D0, -0.68, 0.3, 0.12, 0.09);
      wheel(0.06, 0.24, 0.17);
    },
    W(c, d) {
      RR(D0, -0.5, 0.15, 1, 0.12, 0.04);
      RR(d, 0.17, -0.12, 0.31, 0.32, 0.05);
      P("#b3e5fc", [0.31, -0.08, 0.43, -0.08, 0.46, 0.04, 0.31, 0.04]);
      RR(c, -0.5, 0.06, 0.92, 0.13, 0.03);
      at(-0.12, -0.06, -0.42, 1, () => {
        R("#455a64", -0.38, -0.21, 0.74, 0.36);
        R("#ffffff22", -0.38, -0.21, 0.74, 0.04);
        for (let i = 0; i < 3; i++) R("#37474f", -0.38 + i * 0.25, -0.21, 0.03, 0.36);
        for (let i = 0; i < 4; i++) O("#ff7043", 0.36, -0.165 + i * 0.09, 0.03, 0.04);
      });
      S(D0, 0.05, [-0.2, 0.1, -0.08, -0.06]);
      for (const x of [-0.36, -0.1, 0.32]) wheel(x, 0.29, 0.12);
    },
    B(c, d) {
      // Brückenleger wie im Original, Brücke auf dem Rücken
      track(-0.5, 0.13, 1, 0.23, 5);
      RR(c, -0.47, -0.05, 0.92, 0.21, 0.05);
      shine(-0.44, -0.035, 0.86);
      RR(d, 0.16, -0.17, 0.22, 0.14, 0.03);
      R("#b3e5fc", 0.27, -0.14, 0.08, 0.06);
      P("#8d6e63", [-0.64, -0.2, 0.66, -0.2, 0.52, -0.1, -0.5, -0.1]);
      R("#a98875", -0.64, -0.215, 1.3, 0.035);
      for (let i = 0; i < 8; i++) R("#5d4037", -0.5 + i * 0.14, -0.2, 0.03, 0.1);
      S("#5d4037", 0.035, [-0.6, -0.21, -0.3, -0.36, 0.32, -0.36, 0.62, -0.21]);
      for (const x of [-0.3, 0, 0.32]) S("#5d4037", 0.025, [x, -0.36, x, -0.2]);
      S(D0, 0.05, [-0.26, -0.04, -0.2, -0.12]);
    },
    B2() {},
    u(c, d) {
      // Bunker: achteckiger Beton, Panzerkuppel, Sandsäcke
      P("#a7a9a1", [-0.6, 0.34, -0.52, -0.02, -0.32, -0.17, 0.32, -0.17, 0.52, -0.02, 0.6, 0.34]);
      P("#c6c8bf", [-0.52, -0.02, -0.32, -0.17, 0.32, -0.17, 0.52, -0.02]);
      P("#8b8d86", [0.3, -0.02, 0.52, -0.02, 0.6, 0.34, 0.34, 0.34]);
      R(DK, -0.34, 0.04, 0.68, 0.085);
      R("#0a1824", -0.3, 0.055, 0.6, 0.04);
      R(D0, 0.1, 0.055, 0.56, 0.055);
      R(DK, 0.6, 0.04, 0.08, 0.085);
      half(d, 0, -0.16, 0.2);
      half(c, 0, -0.17, 0.165);
      R(c, -0.5, 0.17, 0.98, 0.05);
      R("#455a64", 0.1, -0.29, 0.28, 0.04);
      for (let i = 0; i < 5; i++) RR(i % 2 ? "#c4a872" : "#b3965f", -0.6 + i * 0.15, 0.29, 0.17, 0.1, 0.045);
      for (let i = 0; i < 4; i++) RR(i % 2 ? "#b3965f" : "#cfb47e", -0.53 + i * 0.15, 0.22, 0.17, 0.09, 0.04);
    },
    H(c, d) {
      // Kufen, Heckausleger, Kanzel; den Rotor zeichnet rotor()
      S(DK, 0.035, [-0.25, 0.26, 0.29, 0.26, 0.34, 0.22]);
      S(DK, 0.026, [-0.12, 0.14, -0.15, 0.26, 0.12, 0.26, 0.1, 0.14]);
      P(d, [-0.6, -0.1, -0.2, -0.1, -0.12, 0.08, -0.6, -0.02]);
      P(d, [-0.68, -0.26, -0.58, -0.26, -0.52, -0.04, -0.62, -0.02]);
      O(L0, -0.62, -0.12, 0.09);
      O(d, -0.62, -0.12, 0.03);
      O(c, 0, 0, 0.32, 0.19);
      O("#ffffff33", -0.04, -0.09, 0.2, 0.06);
      O("#b3e5fc", 0.16, -0.04, 0.14, 0.105);
      O("#ffffff88", 0.19, -0.08, 0.05, 0.03);
      RR(D0, -0.12, 0.08, 0.28, 0.07, 0.03);
      O("#ef6c00", 0.17, 0.115, 0.03);
      RR(d, -0.1, -0.24, 0.22, 0.07, 0.03);
      R(DK, -0.012, -0.31, 0.035, 0.08);
    },
    U(c, d) {
      // Lastenhubschrauber mit zwei Rotoren
      P(c, [-0.62, -0.1, -0.5, -0.17, 0.44, -0.17, 0.64, 0, 0.58, 0.14, -0.44, 0.14]);
      P(d, [-0.6, 0, 0.64, 0, 0.58, 0.14, -0.44, 0.14]);
      P("#ffffff44", [-0.5, -0.17, 0.44, -0.17, 0.49, -0.13, -0.56, -0.13]);
      P(d, [-0.62, -0.1, -0.56, -0.36, -0.36, -0.36, -0.3, -0.16]);
      P(d, [0.3, -0.17, 0.34, -0.27, 0.48, -0.27, 0.52, -0.1]);
      P("#b3e5fc", [0.42, -0.13, 0.49, -0.13, 0.61, -0.01, 0.42, -0.01]);
      for (const x of [-0.34, -0.17, 0, 0.17]) O("#b3e5fc", x, -0.06, 0.04);
      R(DK, -0.475, -0.42, 0.035, 0.08);
      R(DK, 0.395, -0.33, 0.035, 0.08);
      wheel(-0.4, 0.19, 0.075);
      wheel(0.38, 0.19, 0.075);
    },
    O(c, d) {
      // Drohne von oben: Ring mit Rotor, Kameraauge vorn
      S(D0, 0.07, [-0.34, 0, -0.52, 0]);
      P(d, [-0.5, -0.16, -0.42, -0.16, -0.4, 0.16, -0.48, 0.16]);
      O(DK, 0, 0, 0.35);
      O(c, 0, 0, 0.32);
      O("#1b2a33", 0, 0, 0.22);
      S(D0, 0.05, [-0.22, 0, 0.22, 0]);
      S(D0, 0.05, [0, -0.22, 0, 0.22]);
      O(d, 0, 0, 0.09);
      O("#ffffff44", 0, -0.27, 0.12, 0.025);
      RR(D0, 0.28, -0.1, 0.16, 0.2, 0.05);
      O("#ef5350", 0.42, 0, 0.055);
      O("#ffffffaa", 0.43, -0.02, 0.018);
    },
    I(c, d) {
      // Der Jäger des Originals, von oben
      P("#ff8f00", [-0.5, -0.05, -0.62, 0, -0.5, 0.05]);
      P(c, [0.62, 0, 0.12, -0.08, -0.22, -0.46, -0.33, -0.44, -0.18, -0.08, -0.42, -0.07, -0.55, -0.23, -0.5, 0, -0.55, 0.23, -0.42, 0.07, -0.18, 0.08, -0.33, 0.44, -0.22, 0.46, 0.12, 0.08]);
      P(d, [0.12, 0.08, -0.22, 0.46, -0.33, 0.44, -0.18, 0.08, -0.42, 0.07, -0.55, 0.23, -0.5, 0, 0.62, 0]);
      P("#ffffff3c", [0.5, -0.012, 0.12, -0.06, -0.4, -0.05, -0.4, -0.015]);
      for (const y of [-0.3, 0.3]) {
        O("#f7fafc", -0.14, y, 0.05);
        O(d, -0.14, y, 0.028);
      }
      R(L0, -0.18, -0.36, 0.2, 0.03);
      R(L0, -0.18, 0.33, 0.2, 0.03);
      O("#b3e5fc", 0.2, 0, 0.13, 0.05);
      O("#ffffffaa", 0.24, -0.015, 0.045, 0.015);
    },
    X(c, d) {
      // Nurflügel-Bomber des Originals
      P(d, [0.5, 0, -0.1, -0.68, -0.33, -0.66, -0.2, -0.12, -0.52, -0.09, -0.44, 0, -0.52, 0.09, -0.2, 0.12, -0.33, 0.66, -0.1, 0.68]);
      P("#ffffff26", [0.5, 0, -0.1, -0.68, -0.18, -0.67, 0.36, -0.01]);
      P(c, [0.42, 0, 0.1, -0.17, -0.34, -0.1, -0.4, 0, -0.34, 0.1, 0.1, 0.17]);
      P("#ffffff3c", [0.42, 0, 0.1, -0.17, -0.34, -0.1, 0.05, -0.1]);
      for (const y of [-0.46, -0.27, 0.27, 0.46]) {
        const x = 0.03 - abs(y) * 0.5;
        RR(D0, x - 0.16, y - 0.05, 0.2, 0.1, 0.04);
        O(DK, x + 0.05, y, 0.03, 0.05);
      }
      for (const y of [-0.58, 0.58]) R("#f7fafc", -0.27, y - 0.02, 0.15, 0.04);
      O("#b3e5fc", 0.28, 0, 0.09, 0.055);
      O("#ffffffaa", 0.31, -0.015, 0.03, 0.012);
    },
    P(c, d) {
      hullside(c, d);
      R(L0, -0.22, -0.18, 0.34, 0.22);
      R("#90a4ae", 0.05, -0.18, 0.07, 0.22);
      P("#b3e5fc", [-0.02, -0.14, 0.1, -0.14, 0.1, -0.06, -0.02, -0.06]);
      R(d, -0.24, -0.22, 0.38, 0.05);
      S(D0, 0.022, [-0.12, -0.22, -0.12, -0.5]);
      R(D0, -0.18, -0.44, 0.12, 0.03);
      O(D0, 0.24, -0.02, 0.08);
      R(D0, 0.22, -0.09, 0.32, 0.05);
      keel(-0.5, 0.31, 0.96);
    },
    N(c, d) {
      // Pionierschiff mit Kran
      hullside(c, d);
      R(L0, -0.44, -0.18, 0.28, 0.22);
      R("#546e7a", -0.38, -0.12, 0.07, 0.07);
      R("#546e7a", -0.27, -0.12, 0.07, 0.07);
      R(d, -0.46, -0.22, 0.32, 0.05);
      R("#ffca28", 0.03, -0.5, 0.075, 0.55);
      R("#ffca28", 0.03, -0.5, 0.48, 0.065);
      S("#c78400", 0.022, [0.07, -0.26, 0.3, -0.45]);
      S(D0, 0.02, [0.45, -0.44, 0.45, -0.22]);
      R("#8d6e63", 0.36, -0.23, 0.18, 0.1);
      R("#8d6e63", -0.1, -0.04, 0.12, 0.08);
      R("#a98875", 0.14, -0.05, 0.16, 0.09);
      keel(-0.5, 0.31, 0.96);
    },
    C(c, d) {
      // Landungsschiff: offener Laderaum, Brücke am Heck, Bugklappe
      P(c, [-0.62, -0.02, 0.5, -0.02, 0.66, -0.16, 0.7, -0.14, 0.52, 0.3, -0.52, 0.3]);
      P(d, [-0.59, 0.14, 0.59, 0.14, 0.52, 0.3, -0.52, 0.3]);
      R("#ffffff55", -0.61, -0.02, 1.1, 0.035);
      P("#546e7a", [0.48, -0.02, 0.66, -0.16, 0.7, -0.14, 0.54, 0.1]);
      R("#0a182455", -0.2, -0.06, 0.66, 0.05);
      RR("#8d6e63", -0.12, -0.14, 0.17, 0.12, 0.02);
      RR("#6b8e4e", 0.1, -0.16, 0.24, 0.14, 0.03);
      R(L0, -0.56, -0.34, 0.27, 0.32);
      R("#b3e5fc", -0.47, -0.3, 0.16, 0.07);
      R(d, -0.58, -0.38, 0.31, 0.05);
      S(D0, 0.022, [-0.5, -0.38, -0.5, -0.62]);
      R("#ffca28", -0.6, 0.06, 1.16, 0.03);
      keel(-0.56, 0.31, 1.08);
    },
    D(c, d) {
      // U-Jäger: Horchkuppel am Mast, Wasserbombenwerfer am Heck
      hullside(c, d);
      R(L0, -0.27, -0.16, 0.5, 0.2);
      R("#90a4ae", 0.14, -0.16, 0.09, 0.2);
      for (const x of [-0.2, -0.08, 0.04]) R("#546e7a", x, -0.1, 0.07, 0.06);
      R(d, -0.29, -0.2, 0.54, 0.05);
      R(D0, -0.05, -0.52, 0.05, 0.34);
      O(L0, -0.025, -0.54, 0.1);
      O("#ffffff88", -0.05, -0.57, 0.035);
      O(D0, -0.42, -0.04, 0.085);
      O("#ffca28", -0.42, -0.04, 0.04);
      R(D0, 0.24, -0.08, 0.32, 0.055);
      O(D0, 0.28, -0.02, 0.07);
      keel(-0.5, 0.31, 0.96);
    },
    Q(c, d) {
      // Jagd-U-Boot: Rumpf halb unter Wasser
      O(D0, 0, 0.12, 0.62, 0.17);
      O("#ffffff1c", -0.05, 0.05, 0.48, 0.06);
      P(D0, [-0.6, 0.12, -0.7, -0.06, -0.6, -0.06, -0.48, 0.1]);
      P(D0, [-0.18, 0.02, -0.14, -0.23, 0.12, -0.23, 0.17, 0.02]);
      P("#ffffff22", [-0.14, -0.23, 0.12, -0.23, 0.13, -0.19, -0.145, -0.19]);
      R(L0, 0.02, -0.46, 0.035, 0.24);
      R(L0, 0.02, -0.46, 0.1, 0.035);
      R(D0, -0.07, -0.37, 0.03, 0.15);
      R(c, -0.36, 0.07, 0.68, 0.06);
      R(c, -0.12, -0.12, 0.22, 0.05);
      O("#fff59d", 0.42, 0.08, 0.03);
      g.fillStyle = ink(land.sea[0][0], land.sea[0][1]);
      g.globalAlpha = 0.6;
      g.beginPath();
      g.moveTo(-0.68, 0.17);
      for (let i = 0; i < 6; i++) g.quadraticCurveTo(-0.68 + (i + 0.5) * 0.227, 0.17 + (i % 2 ? -0.05 : 0.05), -0.68 + (i + 1) * 0.227, 0.17);
      g.lineTo(0.6, 0.34);
      g.lineTo(-0.6, 0.34);
      g.fill();
      g.globalAlpha = 1;
      keel(-0.66, 0.17, 1.32);
    },
    k() {
      // Leviathan: Panzerfisch mit Knochenhelm, Klingenkiefer und Rückenschilden
      const s = "#35545f",
        s2 = "#23404b",
        b = "#e2d6b8",
        b2 = "#b8a882";
      g.lineCap = "round";
      P(s2, [-0.86, 0.3, -1.08, -0.32, -0.86, -0.22, -0.76, -0.42, -0.62, 0.02, -0.5, 0.3]);
      g.fillStyle = ink(s);
      g.beginPath();
      g.moveTo(-0.72, 0.34);
      g.quadraticCurveTo(-0.62, -0.34, 0, -0.42);
      g.quadraticCurveTo(0.6, -0.46, 0.86, -0.08);
      g.lineTo(0.7, 0.34);
      g.fill();
      for (const [x, y, k] of [[-0.5, -0.16, 0.8], [-0.24, -0.34, 1], [0.05, -0.42, 1.1]]) {
        P(b2, [x - 0.15 * k, y + 0.1, x - 0.05 * k, y - 0.3 * k, x + 0.17 * k, y + 0.03]);
        P(b, [x - 0.15 * k, y + 0.1, x - 0.05 * k, y - 0.3 * k, x + 0.03 * k, y + 0.05]);
      }
      // Helm
      P(b, [0.1, -0.44, 0.44, -0.5, 0.8, -0.28, 0.98, -0.02, 0.72, 0.03, 0.4, -0.02, 0.18, -0.12]);
      P(b2, [0.18, -0.12, 0.4, -0.02, 0.72, 0.03, 0.98, -0.02, 0.92, -0.1, 0.62, -0.08, 0.3, -0.2]);
      P(s2, [0.42, -0.28, 0.62, -0.26, 0.58, -0.15, 0.46, -0.16]);
      O("#ffd54f", 0.54, -0.21, 0.05);
      O("#7a1f10", 0.555, -0.21, 0.02);
      // Kiefer mit Klingen
      P("#7a1f10", [0.36, 0.02, 0.92, 0.02, 0.76, 0.24, 0.4, 0.2]);
      P("#fffaf0", [0.92, -0.02, 0.98, 0.0, 0.88, 0.2, 0.8, 0.02]);
      P("#fffaf0", [0.68, 0.02, 0.78, 0.02, 0.71, 0.13]);
      P(b, [0.3, 0.12, 0.5, 0.2, 0.82, 0.16, 0.9, 0.06, 0.86, 0.3, 0.4, 0.34]);
      for (const [x, y] of [[-0.3, 0.04], [-0.12, -0.1], [-0.08, 0.14], [0.1, 0.06]]) O("#5f8791", x, y, 0.05, 0.03);
      g.strokeStyle = ink("#ffffffdd", "#bfe0ffbb");
      g.lineWidth = 0.05;
      g.beginPath();
      g.moveTo(-1, 0.32);
      for (let i = 0; i < 8; i++) g.quadraticCurveTo(-1 + (i + 0.5) * 0.25, 0.32 + (i % 2 ? -0.08 : 0.07), -1 + (i + 1) * 0.25, 0.32);
      g.stroke();
    },
    Y(c, d, h) {
      // Schlachtschiff von oben: Kapsel des Originals mit Bug
      deck(c, d, "#90a4ae", 1.36, 0.42);
      S("#546e7a", 0.03, [-1.1, 0, 1.12, 0]);
      for (let i = -9; i < 10; i++) S("#546e7a44", 0.012, [i * 0.11, -0.3, i * 0.11, 0.3]);
      RR(D0, -0.36, -0.2, 0.62, 0.4, 0.08);
      RR(L0, -0.34, -0.17, 0.56, 0.34, 0.06);
      RR("#eceff1", -0.02, -0.12, 0.2, 0.24, 0.04);
      RR(c, 0.02, -0.08, 0.1, 0.16, 0.03);
      for (const x of [-0.24, -0.12]) {
        O(DK, x, 0, 0.055);
        O("#0a1824", x, 0, 0.03);
      }
      for (const y of [-0.27, 0.27]) for (const x of [-0.2, 0.06]) O(D0, x, y, 0.045);
      for (const x of [0.86, 0.45, -0.72]) O("#0a182444", x, 0.02, 0.19);
    },
    V(c, d) {
      // Träger von oben: Flugdeck mit Mittellinie, Insel, Maschinen
      deck(c, d, "#455a64", 1.36, 0.46, 1);
      P("#546e7a", [-1.2, -0.3, 1.02, -0.3, 1.1, -0.26, 1.1, 0.08, -1.2, 0.08]);
      g.setLineDash([0.13, 0.09]);
      S("#f7fafc", 0.03, [-1.12, -0.11, 1.06, -0.11]);
      g.setLineDash([]);
      S("#ffca28", 0.02, [-1.18, 0.09, 1.08, 0.09]);
      for (let i = 0; i < 3; i++) S("#cfd8dc88", 0.014, [-0.86 + i * 0.12, -0.27, -0.86 + i * 0.12, 0.05]);
      RR(DK, -0.05, 0.16, 0.5, 0.2, 0.04);
      RR(L0, -0.03, 0.17, 0.44, 0.15, 0.03);
      RR(c, 0.2, 0.19, 0.12, 0.1, 0.02);
      O(D0, 0.06, 0.245, 0.045);
      for (const [x, y, a] of [[-0.9, 0.23, 0.35], [-0.62, 0.23, 0.35], [-0.34, 0.23, 0.35], [0.66, 0.24, -0.3]]) at(x, y, a, 0.27, () => DRAW.I(c, d));
      at(0.4, -0.11, 0, 0.3, () => DRAW.I(c, d));
    },
    b(c, d) {
      // Landschiff von oben: vier Laufwerke, Rumpf, Schlote; der Turm dreht sich
      for (const x of [-0.84, 0.3])
        for (const y of [-0.46, 0.22]) {
          RR(DK, x, y, 0.74, 0.24, 0.07);
          for (let i = 0; i < 8; i++) R("#546e7a", x + 0.045 + i * 0.086, y + 0.02, 0.03, 0.2);
        }
      P(d, [-1.02, -0.26, -0.9, -0.34, 0.9, -0.34, 1.14, -0.14, 1.14, 0.14, 0.9, 0.34, -0.9, 0.34, -1.02, 0.26]);
      P(c, [-0.95, -0.22, -0.86, -0.28, 0.86, -0.28, 1.06, -0.1, 1.06, 0.1, 0.86, 0.28, -0.86, 0.28, -0.95, 0.22]);
      P("#ffffff30", [-0.95, -0.22, -0.86, -0.28, 0.86, -0.28, 0.92, -0.22]);
      for (let i = 0; i < 5; i++) P("#ffca28", [0.86 + i * 0.001, -0.22 + i * 0.1, 0.93, -0.22 + i * 0.1, 0.89, -0.17 + i * 0.1, 0.82, -0.17 + i * 0.1]);
      RR(d, -0.84, -0.19, 0.4, 0.38, 0.05);
      for (const y of [-0.1, 0.1]) for (const x of [-0.74, -0.58]) {
        O(DK, x, y, 0.065);
        O("#0a1824", x, y, 0.038);
      }
      for (const x of [-0.28, 0.62]) for (const y of [-0.17, 0.17]) O(D0, x, y, 0.055);
      O("#0a182444", 0.18, 0.02, 0.31);
    },
    // Drehbare Türme, Rohre nach rechts
    turY(c, d) {
      for (const y of [-0.09, 0, 0.09]) {
        R("#455a64", 0.1, y - 0.022, 0.34, 0.044);
        R(DK, 0.4, y - 0.028, 0.05, 0.056);
      }
      P(D0, [-0.18, -0.12, -0.08, -0.17, 0.13, -0.15, 0.19, -0.08, 0.19, 0.08, 0.13, 0.15, -0.08, 0.17, -0.18, 0.12]);
      P("#607d8b", [-0.13, -0.09, -0.06, -0.12, 0.1, -0.105, 0.1, 0.105, -0.06, 0.12, -0.13, 0.09]);
      R(c, -0.1, -0.03, 0.12, 0.06);
    },
    turb(c, d) {
      for (const y of [-0.12, 0.05]) {
        R("#455a64", 0.16, y, 0.66, 0.075);
        R(DK, 0.76, y - 0.02, 0.1, 0.115);
      }
      P(d, [-0.32, -0.18, -0.16, -0.28, 0.16, -0.26, 0.28, -0.13, 0.28, 0.13, 0.16, 0.26, -0.16, 0.28, -0.32, 0.18]);
      P(c, [-0.26, -0.14, -0.13, -0.22, 0.13, -0.2, 0.22, -0.1, 0.22, 0.1, 0.13, 0.2, -0.13, 0.22, -0.26, 0.14]);
      O(d, -0.06, 0, 0.1);
      O("#ffffff33", -0.08, -0.03, 0.05);
      RR(D0, -0.24, -0.06, 0.08, 0.12, 0.02);
    },
  };
  const h1 = (c) => blend(c, "#ffffff", 0.75);
  /** Der Schiffsrumpf des Originals mit Wasserpass und Reling. */
  function hullside(c, d) {
    P(c, [-0.58, 0.04, 0.6, 0.02, 0.68, -0.02, 0.4, 0.31, -0.46, 0.31]);
    P(d, [-0.51, 0.18, 0.52, 0.18, 0.4, 0.31, -0.46, 0.31]);
    P("#ffffff66", [-0.58, 0.035, 0.6, 0.015, 0.68, -0.02, 0.65, 0.05, -0.56, 0.075]);
  }
  /** Rumpf eines Riesen von oben: farbiger Rand, Deck, vorn spitz (blunt = Flugdeck). */
  function deck(c, d, top, l, w, blunt) {
    const f = (l, w) => {
      g.beginPath();
      if (blunt) g.roundRect(-l, -w, 2 * l, 2 * w, [w * 0.35, w * 0.6, w * 0.6, w * 0.35]);
      else {
        g.moveTo(-l, -w * 0.55);
        g.quadraticCurveTo(-l * 0.97, -w, -l * 0.7, -w);
        g.lineTo(l * 0.36, -w);
        g.quadraticCurveTo(l * 0.82, -w * 0.74, l, 0);
        g.quadraticCurveTo(l * 0.82, w * 0.74, l * 0.36, w);
        g.lineTo(-l * 0.7, w);
        g.quadraticCurveTo(-l * 0.97, w, -l, w * 0.55);
        g.closePath();
      }
      g.fill();
    };
    g.fillStyle = ink(d);
    f(l, w);
    g.fillStyle = ink(c);
    f(l - 0.03, w - 0.03);
    g.fillStyle = ink(top);
    f(l - 0.13, w - 0.11);
  }

  // ---------- Bilder der Einheiten ----------
  const FLAT = "IXO", // von oben gezeichnete Flieger
    GIANT = "YVb",
    turns = (k) => FLAT.includes(k) || GIANT.includes(k),
    // Halbe Breite, Höhe über und unter der Mitte (Feldradien)
    ROOM = { X: [0.95, 0.88, 0.88], I: [0.95, 0.88, 0.88], O: [0.95, 0.88, 0.88], k: [1.6, 1.15, 0.65], Y: [1.62, 0.7, 0.7], V: [1.62, 0.7, 0.7], b: [1.4, 0.72, 0.72], turY: [0.6, 0.35, 0.35], turb: [1.1, 0.45, 0.45] },
    SIZE = (k) => (k == "k" ? 1.32 : GIANT.includes(k) || k == "turY" || k == "turb" ? 1.06 : k == "crate" || k == "chute" ? 1 : 1.15),
    // Mündung in Zeichenmaßen
    MUZZLE = {
      T: [0.5, -0.06], Z: [0.66, -0.23], E: [0.4, -0.1], r: [0.68, -0.08], m: [0.55, -0.08], R: [0.34, -0.33], G: [0.46, -0.25], L: [0.56, -0.1],
      K: [0.68, -0.14], M: [0.78, -0.25], J: [0.8, -0.05], s: [0.7, -0.04], F: [0.46, -0.6], S: [0.36, -0.52], A: [0.58, -0.48], W: [0.3, -0.24],
      B: [0.4, -0.1], H: [0.22, 0.12], U: [0.5, 0], O: [0.4, 0], I: [0.6, 0], X: [0, 0.1], P: [0.58, -0.07], N: [0.5, -0.1], C: [0.5, -0.1],
      D: [0.6, -0.05], Q: [0.6, 0.16], Y: [1.1, 0], V: [0.4, -0.1], b: [0.95, 0], u: [0.7, 0.08], k: [0.95, 0],
    },
    // Höhe des Kopfs über der Mitte, für die Schilder
    HEAD = { T: 0.6, Z: 0.6, E: 0.62, r: 0.7, m: 0.62, R: 0.6, G: 0.36, L: 0.42, K: 0.4, M: 0.52, J: 0.34, s: 0.42, F: 0.66, S: 0.62, A: 0.6, W: 0.5, B: 0.44, B2: 0.55, u: 0.42, H: 0.44, U: 0.5, O: 0.42, I: 0.5, X: 0.64, P: 0.56, N: 0.58, C: 0.62, D: 0.66, Q: 0.52, k: 0.78, Y: 0.5, V: 0.52, b: 0.58 };
  let bank2 = new Map(), // Kennung -> { c, x, y, s }
    fresh = 0; // so viele neue Bilder in diesem Einzelbild
  /**
   * Bild einer Einheit im Maßstab s (Bildpunkte je Feldradius) mit dünnem Umriss, nachts hell wie im Original.
   * Beim Zoomen und wenn vieles auf einmal neu wäre, springt kurz das alte Bild in anderem Maßstab ein.
   */
  function pic(k, p, s) {
    const id = k + p + (p == 2 && Save.get("cb") ? "o" : ""),
      key = round(s * 20) + "|" + mood.key;
    let e = bank2.get(id);
    if (e && (e.key == key || fresh > 5 || (A.k != B.k && s < e.s * 1.3 && s > e.s * 0.6))) return e;
    fresh++;
    e = render(k, p, s, mood);
    e.key = key;
    bank2.set(id, e);
    return e;
  }
  function render(k, p, s, lt) {
    const [w, up, dn] = ROOM[k] || [0.95, 0.88, 0.62],
      pad = ceil(max(2, s * 0.06)),
      x = ceil(w * s) + pad,
      y = ceil(up * s) + pad,
      [a, ga] = canvas(2 * x, y + ceil(dn * s) + pad),
      [b, gb] = canvas(a.width, a.height),
      l0 = lit,
      g0 = g,
      z = SIZE(k),
      [c, d, h] = team(p);
    lit = lt;
    g = ga;
    ga.setTransform(s * z, 0, 0, s * z, x, y);
    ga.lineJoin = ga.lineCap = "round";
    (DRAW[k] || crateArt[k])(c, d, h);
    // Licht von oben, Schatten unten: gibt den flachen Formen Körper
    ga.setTransform(1, 0, 0, 1, 0, 0);
    ga.globalCompositeOperation = "source-atop";
    const f = ga.createLinearGradient(0, y - 0.6 * s, 0, y + 0.45 * s);
    f.addColorStop(0, "rgba(255,255,255,.16)");
    f.addColorStop(0.5, "rgba(255,255,255,0)");
    f.addColorStop(1, "rgba(4,14,26,.24)");
    ga.fillStyle = f;
    ga.fillRect(0, 0, a.width, a.height);
    // Umriss
    const o = clamp(s * 0.03, 0.8, 3);
    for (let i = 0; i < 8; i++) gb.drawImage(a, cos((i * PI) / 4) * o, sin((i * PI) / 4) * o);
    gb.globalCompositeOperation = "source-in";
    gb.fillStyle = lt.n > 0.5 ? "rgba(214,232,250,.8)" : "rgba(9,20,30,.86)";
    gb.fillRect(0, 0, b.width, b.height);
    gb.globalCompositeOperation = "source-over";
    gb.drawImage(a, 0, 0);
    lit = l0;
    g = g0;
    return { c: b, x, y, s };
  }
  /** Weißes Schattenbild für Treffer. */
  function white(e) {
    if (e.w) return e.w;
    const [c, x] = canvas(e.c.width, e.c.height);
    x.drawImage(e.c, 0, 0);
    x.globalCompositeOperation = "source-in";
    x.fillStyle = "#fff";
    x.fillRect(0, 0, c.width, c.height);
    return (e.w = c);
  }
  let mood = lamp(2, "clear", 0.45); // Licht auf den Einheiten: nachts gedämpft, nie so dunkel wie das Land
  const icons = new Map();
  /** Freigestelltes Bild für die Oberfläche, size × size Bildpunkte, immer bei Tageslicht. */
  function icon(k, p, size) {
    size = max(8, round(size));
    const id = [k, p, size, p == 2 && Save.get("cb") ? 1 : 0].join();
    let c = icons.get(id);
    if (c) return c;
    const day = lamp(2, "clear"),
      draw = (s) => {
        const e = render(k, p, s, day);
        if (GIANT.includes(k)) {
          const G0 = e.c.getContext("2d");
          for (const [x, a] of TUR[k] || []) {
            const t = render("tur" + k, p, s, day);
            G0.setTransform(cos(a), sin(a), -sin(a), cos(a), e.x + x * SIZE(k) * s, e.y);
            G0.drawImage(t.c, -t.x, -t.y);
          }
          G0.setTransform(1, 0, 0, 1, 0, 0);
        }
        if (k == "H" || k == "U") {
          const g0 = g;
          g = e.c.getContext("2d");
          g.save();
          g.setTransform(s, 0, 0, s, e.x, e.y);
          rotor(k, 0.9);
          g.restore();
          g = g0;
        }
        return e;
      };
    // Einmal klein zeichnen, den belegten Ausschnitt suchen, dann passend groß
    let q0 = box0.get(k);
    if (!q0) {
      const e = draw(60),
        w = e.c.width,
        h = e.c.height,
        d = e.c.getContext("2d").getImageData(0, 0, w, h).data;
      let x0 = w,
        x1 = 0,
        y0 = h,
        y1 = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (d[(y * w + x) * 4 + 3] > 40) {
            x0 = min(x0, x);
            x1 = max(x1, x + 1);
            y0 = min(y0, y);
            y1 = max(y1, y + 1);
          }
      box0.set(k, (q0 = [(x0 - e.x) / 60, (x1 - e.x) / 60, (y0 - e.y) / 60, (y1 - e.y) / 60]));
    }
    const s = (size * 0.96) / max(q0[1] - q0[0], q0[3] - q0[2]),
      e = draw(s),
      g1 = ((c = canvas(size, size)), c[1]);
    g1.drawImage(e.c, size / 2 - e.x - ((q0[0] + q0[1]) / 2) * s, size / 2 - e.y - ((q0[2] + q0[3]) / 2) * s);
    icons.set(id, c[0]);
    if (icons.size > 400) icons.delete(icons.keys().next().value);
    return c[0];
  }
  const box0 = new Map(), // belegter Ausschnitt je Einheit
    // Türme der Riesen: Lage längs des Rumpfs, Ruhewinkel
    TUR = { Y: [[0.86, 0], [0.45, 0], [-0.72, PI]], b: [[0.18, 0]] };
  /** Rotoren in Bewegung (wie im Original ein Strich, dessen Länge pendelt, dazu die Rotorscheibe). */
  function rotor(k, t) {
    const l = k == "U" ? [[-0.53, -0.49, 0.5], [0.475, -0.39, 0.5]] : [[0.006, -0.36, 0.68]];
    for (const [x, y, r] of l) {
      g.fillStyle = "rgba(38,50,56,.2)";
      g.beginPath();
      g.ellipse(x, y, r, r * 0.13, 0, 0, TAU);
      g.fill();
      const w = cos(t) * r;
      g.strokeStyle = "#263238";
      g.lineWidth = 0.05;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x - w, y - sin(t) * r * 0.1);
      g.lineTo(x + w, y + sin(t) * r * 0.1);
      g.stroke();
    }
    if (k == "H") {
      g.strokeStyle = "#263238";
      g.lineWidth = 0.03;
      g.beginPath();
      g.moveTo(-0.71 + cos(t * 1.4) * 0.12, -0.14 + sin(t * 1.4) * 0.12);
      g.lineTo(-0.71 - cos(t * 1.4) * 0.12, -0.14 - sin(t * 1.4) * 0.12);
      g.stroke();
    }
  }

  // ---------- Figuren auf dem Feld ----------
  const figs = new Map(), // Kennung -> Figur
    crates = new Map(), // Feld -> { x, y, up, chute, a }
    SOUTH = "fmcFAPHLRO"; // vor Bauten und Bäumen steht die Einheit etwas tiefer
  let fallen = [], // Gefallene, die noch verblassen
    idle = new Set(); // eigene Einheiten ohne Befehl
  const shown = (u) => u.in == null && !Game.veiled(u),
    south = (c, r, k) => (SOUTH.includes((Rules.tile(V, c, r) || {}).t) ? (UN[k].fly ? 0.1 : 0.19) : 0.03),
    /** Mobile Brücke im Wasser liegt ausgelegt. */
    form = (u) => (UN[u.k].bridge && u.in == null && Rules.eff(V, Rules.tile(V, u.c, u.r)) == "~" ? "B2" : u.k),
    sideOf = (f) => (f == null ? 1 : (f % 6) > 1 && (f % 6) < 5 ? -1 : 1),
    hover = (k) => (UN[k].fly ? (k == "O" ? 0.36 : 0.3) : 0), // Flughöhe
    /** Landeinheiten im Wasser stehen bis zur Hüfte darin: 0 oder 1. */
    wades = (u) => {
      const d = UN[u.k],
        e = u.in == null && Rules.eff(V, Rules.tile(V, u.c, u.r));
      return (e == "~" || e == "d") && d.land && d.mc != "hover" && !d.bridge && u.k != "u" ? 1 : 0;
    };
  /** Standort einer Einheit: Mitte des Felds, Riesen zwischen ihren beiden Feldern. */
  function stand(u) {
    const [x, y] = Hex.pos(u.c, u.r);
    if (u.c2 != null) {
      const [a, b] = Hex.pos(u.c2, u.r2);
      return { x: (x + a) / 2, y: (y + b) / 2, a: atan2(y - b, x - a) };
    }
    return { x, y: y + south(u.c, u.r, u.k), a: ((u.f || 0) * PI) / 3 };
  }
  function figure(u, alpha) {
    const q = stand(u);
    return { id: u.id, k: form(u), p: u.p, u, ...q, face: sideOf(u.f), alpha, want: 1, s: 1, up: hover(u.k), hp: u.hp / Rules.mhp(u), num: u.hp, fl: 0, kx: 0, ky: 0, aim: null, go: 0, ph: rnd(u.id, 3) * 9, smoke: 0, wade: wades(u), wet: wades(u) };
  }
  function seat(f, u, now) {
    const moved = f.c !== u.c || f.r !== u.r || f.c2 !== u.c2 || f.r2 !== u.r2;
    f.u = u;
    f.p = u.p;
    f.k = form(u);
    Object.assign(f, { c: u.c, r: u.r, c2: u.c2, r2: u.r2 });
    if (u.in == null && !f.busy) {
      const q = stand(u);
      if (moved || now) Object.assign(f, q, { face: sideOf(u.f) });
      else f.y = q.y;
    }
    f.want = shown(u) ? 1 : 0;
    if (now) f.alpha = f.want;
    f.num = u.hp;
    f.hp = u.hp / Rules.mhp(u);
    f.aground = Rules.aground(V, u);
    f.stun = Rules.stunned(V, u);
    f.wade = wades(u);
    if (now) f.wet = f.wade;
  }
  function stepFig(f, dt) {
    const d = clamp(f.want - f.alpha, -dt * 4.5, dt * 4.5);
    f.alpha += d;
    f.fl = max(0, f.fl - dt * 4);
    f.glow = max(0, (f.glow || 0) - dt * 1.1);
    const k = exp(-dt * 9);
    f.kx *= k;
    f.ky *= k;
    f.wet += (f.wade - f.wet) * (1 - exp(-dt * 6));
    // Beschädigte Fahrzeuge und Schiffe qualmen
    if (f.alpha > 0.5 && !f.dead && f.hp <= 0.5 && !UN[f.u.k].foot && f.u.k != "k" && f.u.k != "u" && !calm) {
      f.smoke += dt * (f.hp <= 0.3 ? 7 : 3.5);
      if (f.smoke > 1) {
        f.smoke = min(1, f.smoke - 1);
        const [x, y] = tipOf(f, -0.1, -0.18);
        add({ k: "puff", c: f.hp <= 0.3 ? 3 : 1, x, y, vx: 0.12, vy: -0.42, r0: 0.07, r1: 0.24, a: 0.6, ms: 1100 });
        if (f.hp <= 0.3) add({ k: "ball", x: x + jit(0.08), y: y + 0.03, vx: 0.02, vy: -0.3, r0: 0.075, r1: 0.01, h: 38, ms: 420 });
      }
    }
  }
  /** Weltort eines Punkts der Zeichnung (Nase rechts), mit Blickrichtung und Flughöhe. */
  function tipOf(f, x, y) {
    const z = SIZE(f.k) * f.s;
    if (turns(f.k)) {
      const a = f.a;
      return [f.x + (x * cos(a) - y * sin(a)) * z, f.y - f.up + (x * sin(a) + y * cos(a)) * z];
    }
    return [f.x + x * z * f.face, f.y - f.up + y * z];
  }
  const muzzle = (f, i = 0) => {
      const T = TUR[f.k];
      if (!T) return tipOf(f, ...(MUZZLE[f.k] || [0.5, 0]));
      const [x, a0] = T[i % T.length],
        [u, v] = tipOf(f, x, 0),
        a = f.aim ?? f.a + a0,
        l = f.k == "b" ? 0.9 : 0.5;
      return [u + cos(a) * l, v + sin(a) * l];
    },
    heart = (f) => [f.x, f.y - f.up - (turns(f.k) || f.k == "B2" ? 0 : 0.05)],
    crown = (f) => f.y - f.up - (HEAD[f.k] || 0.5) * (f.k == "k" ? 1.3 : 1.12) * f.s;

  /** Standfläche: Ellipse Meridian, Raute Cinder, Rechteck neutral. */
  function plinth(x, y, p, s = 1) {
    const a = 0.6 * s,
      b = 0.225 * s;
    G.beginPath();
    if (p == 2) {
      G.moveTo(x - a * 1.12, y);
      G.lineTo(x, y - b * 1.2);
      G.lineTo(x + a * 1.12, y);
      G.lineTo(x, y + b * 1.2);
      G.closePath();
    } else if (p == 1) G.ellipse(x, y, a, b, 0, 0, TAU);
    else G.roundRect(x - a * 0.9, y - b * 0.85, a * 1.8, b * 1.7, 0.05);
  }
  /** Umriss um einen Riesen (Kapsel wie im Original, bei Cinder kantig). */
  function capsule(f, w) {
    const l = Hex.X / 2;
    G.save();
    G.translate(f.x, f.y);
    G.rotate(f.a);
    G.beginPath();
    if (f.p == 2) {
      G.moveTo(-l - w, 0);
      G.lineTo(-l - w * 0.35, -w);
      G.lineTo(l + w * 0.35, -w);
      G.lineTo(l + w, 0);
      G.lineTo(l + w * 0.35, w);
      G.lineTo(-l - w * 0.35, w);
      G.closePath();
    } else G.roundRect(-l - w, -w, 2 * (l + w), 2 * w, w);
    G.restore();
  }
  let light1 = null; // Lichthof der Einheiten bei Nacht
  function halo(x, y, r, c, a) {
    const id = c + "";
    if (!light1) light1 = new Map();
    let e = light1.get(id);
    if (!e) {
      const [cv, z] = canvas(64, 64),
        f = z.createRadialGradient(32, 32, 0, 32, 32, 32);
      f.addColorStop(0, css8a(c, 0.75));
      f.addColorStop(0.5, css8a(c, 0.26));
      f.addColorStop(1, css8a(c, 0));
      z.fillStyle = f;
      z.fillRect(0, 0, 64, 64);
      light1.set(id, (e = cv));
    }
    G.globalAlpha = a;
    G.drawImage(e, x - r, y - r, 2 * r, 2 * r);
    G.globalAlpha = 1;
  }
  /** Schatten und Standfläche. st: 0 normal, 1 ohne Befehl (pulsiert), 2 hat Befehl. */
  function under(f, st) {
    const col = team(f.p),
      a = f.alpha * (f.dead ? 0 : 1),
      pulse = 0.5 + 0.5 * sin(time * 4.2);
    if (a <= 0.01) return;
    if (lit.n > 0.1) halo(f.x, f.y - f.up, turns(f.k) && UN[f.u.k].big ? 1.7 : 1, col[0], 0.75 * lit.n * a);
    if (UN[f.u.k].big) {
      // Bugwelle und Schattensaum
      G.globalAlpha = 0.3 * a;
      G.fillStyle = "#04121c";
      capsule({ ...f, y: f.y + 0.09 }, 0.42);
      G.fill();
      G.globalAlpha = a * (st == 1 ? 0.55 + 0.45 * pulse : 0.7);
      G.strokeStyle = st == 1 ? "#ffd54f" : col[0];
      G.lineWidth = st == 1 ? 0.07 : 0.05;
      capsule(f, st == 1 ? 0.55 + 0.03 * pulse : 0.53);
      G.stroke();
      G.globalAlpha = 1;
      return;
    }
    const y = f.y + 0.42;
    if (f.k != "k") {
      G.globalAlpha = a * (st == 2 ? 0.55 : 1);
      plinth(f.x, y, f.p);
      G.fillStyle = css8a(col[0], 0.42);
      G.fill();
      G.strokeStyle = col[0];
      G.lineWidth = max(0.045, 1.5 / q);
      G.stroke();
      if (st == 1) {
        G.globalAlpha = a * (0.45 + 0.55 * pulse);
        plinth(f.x, y, f.p, 1.16 + 0.05 * pulse);
        G.strokeStyle = "#ffd54f";
        G.lineWidth = max(0.05, 2 / q);
        G.stroke();
      }
    }
    // Schlagschatten, bei Fliegern kleiner und tiefer
    G.globalAlpha = a * 0.4;
    G.fillStyle = "#02080e";
    G.beginPath();
    G.ellipse(f.x + 0.05, y + 0.01, (f.k == "k" ? 1 : 0.44) * f.s, 0.12 * f.s, 0, 0, TAU);
    G.fill();
    G.globalAlpha = 1;
  }
  /** Zeichnet das Bild e mit Mittelpunkt x, y (Welt), Richtung und Spiegelung. */
  function stamp(e, x, y, o = {}) {
    const k = (q / e.s) * (o.s || 1),
      px = x * q + ox,
      py = y * q + oy;
    if (!(k * (px + py) < 1e9)) return; // NaN ließe die alte Matrix stehen und das Bild füllte alles
    G.globalAlpha = o.a ?? 1;
    if (!o.r && k == 1 && (o.flip || 1) == 1) {
      // Genau auf Bildpunkte gelegt bleibt das Bild scharf
      G.setTransform(1, 0, 0, 1, 0, 0);
      const h = o.cut ? round(e.y + o.cut * q) : e.c.height;
      G.drawImage(e.c, 0, 0, e.c.width, h, round(px - e.x), round(py - e.y), e.c.width, h);
      if (o.fl) {
        G.globalAlpha = (o.a ?? 1) * o.fl;
        G.drawImage(white(e), 0, 0, e.c.width, h, round(px - e.x), round(py - e.y), e.c.width, h);
      }
    } else {
      const c = cos(o.r || 0) * k,
        s = sin(o.r || 0) * k,
        m = o.flip || 1,
        h = o.cut ? round(e.y + (o.cut * q) / k) : e.c.height;
      G.setTransform(c * m, s * m, -s, c, o.r ? px : round(px), o.r ? py : round(py));
      G.drawImage(e.c, 0, 0, e.c.width, h, -e.x, -e.y, e.c.width, h);
      if (o.fl) {
        G.globalAlpha = (o.a ?? 1) * o.fl;
        G.drawImage(white(e), 0, 0, e.c.width, h, -e.x, -e.y, e.c.width, h);
      }
    }
    G.setTransform(q, 0, 0, q, ox, oy);
    G.globalAlpha = 1;
  }
  function body(f) {
    if (f.alpha <= 0.01) return;
    const d = UN[f.u.k],
      t = time + f.ph,
      a = f.alpha,
      go = f.go; // fährt gerade: 0..1
    let y = f.y - f.up,
      r = f.roll || 0;
    const x = f.x + f.kx;
    y += f.ky;
    if (f.k == "B2") return planks(f, a);
    if (d.fly) y += sin(t * 2.6) * 0.045;
    else if (d.foot) y -= go * abs(sin(t * 11)) * 0.06;
    else if (d.sea) {
      if (!f.aground && !turns(f.k)) (r += sin(t * 1.3) * 0.022 - go * 0.03), (y += sin(t * 1.7) * 0.012);
      else if (f.aground) r += 0.1 * f.face;
    } else y -= go * abs(sin(t * 23)) * 0.018;
    if (f.k == "k") y += sin(t * 1.1) * 0.05;
    if (f.u.dig && !f.dead) trench(f, a);
    if (f.glow) halo(f.x, y, 1.1, f.glowC || "#ffe082", f.glow * a);
    const e = pic(f.k, f.p, q);
    if (turns(f.k)) {
      stamp(e, x, y, { r: f.a + r, a, s: f.s, fl: f.fl });
      for (const [i, [u, a0]] of (TUR[f.k] || []).entries()) {
        const [tx, ty] = tipOf(f, u, 0);
        stamp(pic("tur" + f.k, f.p, q), tx + f.kx * 0.6, ty + f.ky * 0.6, { r: f.aim ?? f.a + a0, a, s: f.s, fl: f.fl });
      }
    } else {
      const cut = f.wet > 0.02 ? lerp(0.5, d.foot ? 0.12 : 0.17, f.wet) : 0;
      stamp(e, x, y + f.wet * 0.1, { r, a, s: f.s * (f.squash || 1), flip: f.face, fl: f.fl, cut });
      if (f.wet > 0.3) ripple(x, y + f.wet * 0.1 + (d.foot ? 0.13 : 0.18), a * f.wet, d.foot ? 0.26 : 0.56);
    }
    if (f.k == "H" || f.k == "U") {
      g = G;
      G.save();
      G.globalAlpha = a;
      G.translate(x, y);
      G.rotate(r);
      G.scale(f.face * 1.15 * f.s, 1.15 * f.s);
      rotor(f.k, t * 26);
      G.restore();
    } else if (f.k == "O") {
      G.save();
      G.globalAlpha = 0.55 * a;
      G.translate(x, y);
      G.rotate(t * 24);
      G.fillStyle = "#cfd8dc";
      G.fillRect(-0.23, -0.022, 0.46, 0.044);
      G.restore();
    }
    if (f.stun && !f.dead) spark2(x, y - 0.1, t, a);
  }
  /** Wasserlinie um etwas, das im Wasser steht. */
  function ripple(x, y, a, w) {
    G.globalAlpha = a * 0.85;
    G.strokeStyle = lit.n > 0.5 ? "#a9d2f5" : "#ffffff";
    G.lineWidth = 0.035;
    G.lineCap = "round";
    G.beginPath();
    for (const k of [1, 1.5]) {
      const s = w * k + 0.03 * sin(time * 3);
      G.moveTo(x - s, y);
      G.quadraticCurveTo(x - s * 0.5, y + 0.07 * k, x, y + 0.045 * k);
      G.quadraticCurveTo(x + s * 0.5, y + 0.02, x + s, y);
    }
    G.stroke();
    G.globalAlpha = 1;
  }
  /** Funken über einer betäubten Einheit. */
  function spark2(x, y, t, a) {
    if (floor(t * 9) % 3) return;
    G.globalAlpha = a;
    G.strokeStyle = "#8fe9ff";
    G.lineWidth = 0.035;
    G.beginPath();
    let u = x + sin(t * 31) * 0.35,
      v = y + cos(t * 23) * 0.2 - 0.1;
    G.moveTo(u, v);
    for (let i = 0; i < 4; i++) G.lineTo((u += sin(t * 57 + i * 2.1) * 0.13), (v += 0.06));
    G.stroke();
    G.globalAlpha = 1;
  }
  /** Schanzwerk vor einer eingegrabenen Einheit; je Stufe eine Lage Sandsäcke mehr. */
  function trench(f, a) {
    const n = min(3, f.u.dig | 0);
    g = G;
    G.globalAlpha = a;
    O("#5b46307a", f.x, f.y + 0.47, 0.66, 0.2);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < 7 - j; i++) {
        const w = ((i - (6 - j) / 2) / 3.6) * 1.05,
          x = f.x + sin(w) * 0.68,
          y = f.y + 0.38 + cos(w) * 0.2 - j * 0.075;
        O("#6b5534", x, y + 0.02, 0.095, 0.055);
        O((i + j) % 2 ? "#cdb583" : "#bda271", x, y, 0.088, 0.048);
      }
    G.globalAlpha = 1;
  }
  /** Ausgelegte Brücke: Bohlen wie im Original, dazu Geländer und der Leger am Rand. */
  function planks(f, a) {
    const y0 = f.y;
    g = G;
    G.save();
    G.globalAlpha = a;
    G.translate(f.x, y0);
    G.beginPath();
    hexTo(G, 0, 0.05, 0.93);
    G.fillStyle = ink("#3e2b23");
    G.fill();
    G.beginPath();
    hexTo(G, 0, 0, 0.92);
    G.fillStyle = ink("#a1887f");
    G.fill();
    G.save();
    G.clip();
    G.strokeStyle = ink("#5d4037");
    G.lineWidth = 0.035;
    G.beginPath();
    for (let i = -4; i <= 4; i++) {
      G.moveTo(i * 0.2, -1);
      G.lineTo(i * 0.2, 1);
    }
    G.stroke();
    R("#ffffff1c", -1, -0.62, 2, 0.05);
    R("#5d4037", -1, -0.56, 2, 0.07);
    R("#5d4037", -1, 0.52, 2, 0.07);
    G.restore();
    G.strokeStyle = team(f.p)[0];
    G.lineWidth = 0.07;
    G.beginPath();
    hexTo(G, 0, 0, 0.92);
    G.stroke();
    if (f.fl) {
      G.globalAlpha = a * f.fl;
      G.fillStyle = "#fff";
      G.fill();
    }
    G.restore();
  }

  // ---------- Kisten ----------
  const crateArt = {
    crate() {
      O("#02080e55", 0.04, 0.2, 0.32, 0.1);
      P("#a9713d", [-0.26, -0.12, 0.1, -0.12, 0.1, 0.2, -0.26, 0.2]);
      P("#7d4f28", [0.1, -0.12, 0.28, -0.2, 0.28, 0.1, 0.1, 0.2]);
      P("#c98f55", [-0.26, -0.12, -0.08, -0.2, 0.28, -0.2, 0.1, -0.12]);
      S("#6b431f", 0.035, [-0.26, -0.12, 0.1, 0.2]);
      S("#6b431f", 0.035, [0.1, -0.12, -0.26, 0.2]);
      S("#e0ae73", 0.03, [-0.26, -0.12, 0.1, -0.12, 0.1, 0.2, -0.26, 0.2], 1);
      O("#ffd54f", -0.08, 0.04, 0.085);
      P("#7d4f28", [-0.08, -0.02, -0.03, 0.04, -0.08, 0.1, -0.13, 0.04]);
    },
    chute() {
      g.fillStyle = ink("#f7f3e6");
      g.beginPath();
      g.moveTo(-0.6, -0.75);
      g.quadraticCurveTo(-0.56, -1.3, 0, -1.3);
      g.quadraticCurveTo(0.56, -1.3, 0.6, -0.75);
      for (let i = 0; i < 4; i++) g.quadraticCurveTo(0.45 - i * 0.3, -0.88, 0.3 - i * 0.3, -0.75);
      g.fill();
      for (const x of [-0.3, 0.3]) {
        g.fillStyle = ink("#ff8f3a");
        g.beginPath();
        g.moveTo(x, -0.75);
        g.quadraticCurveTo(x * 0.9, -1.25, 0, -1.3);
        g.quadraticCurveTo(x * 0.1, -1.2, 0, -0.75);
        g.quadraticCurveTo(x * 0.5, -0.88, x, -0.75);
        g.fill();
      }
      for (const x of [-0.6, -0.3, 0, 0.3, 0.6]) S("#37474f", 0.018, [x, -0.75, 0, -0.18]);
    },
  };
  ROOM.crate = [0.5, 0.4, 0.4];
  ROOM.chute = [0.8, 1.45, 0.1];
  function crate(b) {
    const y = b.y - b.up,
      sw = b.chute ? sin(time * 2.2) * 0.12 : 0;
    G.globalAlpha = 0.35 * b.a;
    G.fillStyle = "#02080e";
    G.beginPath();
    G.ellipse(b.x, b.y + 0.2, 0.3 / (1 + b.up * 0.2), 0.1 / (1 + b.up * 0.2), 0, 0, TAU);
    G.fill();
    G.globalAlpha = 1;
    stamp(pic("crate", 0, q), b.x + sw, y + (b.wet ? sin(time * 1.8 + b.x) * 0.03 : 0), { a: b.a });
    if (b.chute > 0.02) stamp(pic("chute", 0, q), b.x + sw, y, { a: b.chute, r: sw * 0.4 });
    if (b.wet && !b.up) ripple(b.x, b.y + 0.2, 0.8 * b.a, 0.24);
  }

  // ---------- Markierungen ----------
  // Farben des Originals: Zug hellblau gestrichelt, Angriff rot mit Fadenkreuz, Auswahl gelb
  const LINE = { move: "#4fc3f7", board: "#7fe0a0", unload: "#7fe0a0", attack: "#ff5252" },
    HOV = ["#ffffff", "#8ff0ff", "#ff6b5e", "#9aa7b0"];
  let mk = null; // vorbereitete Markierungen
  /** Bahn durch Punkte [[x, y], …] mit runden Ecken: { len, at(s) → [x, y, dx, dy], path }. */
  function curve(P) {
    const L = [];
    P = P.filter((p, i) => !i || hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 1e-4);
    if (P.length < 2) P = [P[0], [P[0][0] + 1e-3, P[0][1]]];
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      path = new Path2D();
    let s = 0;
    const put = (x, y) => {
      const z = L[L.length - 1];
      if (z) s += hypot(x - z[0], y - z[1]);
      L.push([x, y, s]);
    };
    put(...P[0]);
    path.moveTo(...P[0]);
    for (let i = 1; i < P.length - 1; i++) {
      const a = i == 1 ? P[0] : mid(P[i - 1], P[i]),
        b = P[i],
        c = i == P.length - 2 ? P[i + 1] : mid(P[i], P[i + 1]);
      // Ecke als Bogen; die Enden bleiben gerade
      const a1 = i == 1 ? mid(P[0], b) : a,
        c1 = i == P.length - 2 ? mid(b, P[i + 1]) : c;
      if (i == 1) {
        put(...a1);
        path.lineTo(...a1);
      }
      for (let j = 1; j <= 8; j++) {
        const t = j / 8,
          u = 1 - t;
        put(u * u * a1[0] + 2 * u * t * b[0] + t * t * c1[0], u * u * a1[1] + 2 * u * t * b[1] + t * t * c1[1]);
      }
      path.quadraticCurveTo(...b, ...c1);
    }
    put(...P[P.length - 1]);
    path.lineTo(...P[P.length - 1]);
    return {
      len: s,
      path,
      at(d) {
        d = clamp(d, 0, s);
        let i = 1;
        while (i < L.length - 1 && L[i][2] < d) i++;
        const a = L[i - 1],
          b = L[i],
          w = b[2] - a[2] || 1,
          k = clamp((d - a[2]) / w);
        return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), (b[0] - a[0]) / w, (b[1] - a[1]) / w];
      },
    };
  }
  const figAt = (c, r) => {
      for (const f of figs.values()) if (f.want && f.u.in == null && ((f.c == c && f.r == r) || (f.c2 == c && f.r2 == r))) return f;
      return null;
    },
    spotOf = (c, r) => {
      const f = figAt(c, r);
      return f ? [f.x, f.y - f.up] : Hex.pos(c, r);
    };
  function marks(o) {
    if (!V || !o) return (mk = null);
    const areas = o.areas.map((a) => {
      const S = new Set(a.hex);
      return { kind: a.kind, t: Tags.AREA[a.kind], p: trace(rim([0, 0, V.W - 1, V.H - 1], (c, r) => S.has(r * V.W + c), -0.05)) };
    });
    const aims = new Map(),
      lines = o.lines.map((l) => {
        const u = Rules.byId(V, l.id),
          e = l.path[l.path.length - 1];
        if (l.kind == "attack") {
          const a = spotOf(...l.path[0]),
            b = spotOf(...e),
            d = hypot(b[0] - a[0], b[1] - a[1]) || 1,
            // leicht gebogen, damit sich Linien nicht decken
            w = 0.1 * d * (b[0] >= a[0] ? -1 : 1),
            m = [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / d) * w * -1, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / d) * w],
            p = new Path2D();
          p.moveTo(lerp(a[0], b[0], 0.28 / d), lerp(a[1], b[1], 0.28 / d));
          p.quadraticCurveTo(...m, b[0], b[1]);
          const i = e[1] * V.W + e[0];
          if (!aims.has(i) || l.sel) aims.set(i, { x: b[0], y: b[1], sel: l.sel });
          return { ...l, p };
        }
        const P = l.path.map(([c, r]) => {
            const [x, y] = Hex.pos(c, r);
            return [x, y + (u ? south(c, r, u.k) + 0.2 : 0.2)];
          }),
          c = curve(P);
        return { ...l, p: c.path, end: c.at(c.len), len: c.len };
      });
    mk = {
      areas,
      lines,
      aims: [...aims.values()],
      ghosts: o.ghosts.map((z) => Object.assign(figure({ ...z, hp: UN[z.k].hp, id: z.id ?? 0, in: null }, 1), { build: z.build })),
      sel: o.sel,
      hov: o.hov,
      kind: o.hovKind || 0,
    };
    idle = new Set(Game.idle().map((u) => u.id));
  }
  /** Unter den Einheiten: Flächen, Wege, Auswahl. */
  function marksLow() {
    if (!mk) return;
    const pulse = 0.5 + 0.5 * sin(time * 5);
    G.lineJoin = G.lineCap = "round";
    for (const a of mk.areas) {
      const { fill, a: al, edge } = a.t;
      // Ziele pulsieren wie im Original
      G.globalAlpha = min(1, al * (a.kind == "hit" ? 0.8 + 0.45 * pulse : 1.15));
      G.fillStyle = fill;
      G.fill(a.p);
      if (!edge) continue;
      G.globalAlpha = 0.85;
      G.strokeStyle = edge;
      G.lineWidth = max(0.045, 1.5 / q);
      if (a.kind == "range" || a.t.dash) G.setLineDash([0.16, 0.14]);
      G.stroke(a.p);
      G.setLineDash([]);
    }
    G.globalAlpha = 1;
    if (Game.laid())
      for (const l of mk.lines) {
        if (l.kind == "attack") continue;
        way(l);
      }
    if (mk.sel) {
      const [x, y] = Hex.pos(mk.sel.c, mk.sel.r);
      frame6(x, y, 0.95 - 0.025 * pulse, "#ffd54f", 0.075);
    }
    if (mk.hov && !Seat.on) {
      const [x, y] = Hex.pos(mk.hov.c, mk.hov.r);
      G.setLineDash([0.13, 0.1]);
      G.lineDashOffset = -time * 0.25;
      frame6(x, y, 0.84, HOV[mk.kind], 0.055);
      G.setLineDash([]);
      G.lineDashOffset = 0;
    }
  }
  function frame6(x, y, s, c, w) {
    G.beginPath();
    hexTo(G, x, y, s);
    G.strokeStyle = "rgba(9,20,30,.5)";
    G.lineWidth = max(w * 1.9, 3.2 / q);
    G.stroke();
    G.strokeStyle = c;
    G.lineWidth = max(w, 1.6 / q);
    G.stroke();
  }
  function way(l) {
    const c = LINE[l.kind],
      a = l.sel || l.hint ? 1 : 0.88;
    G.globalAlpha = a * 0.5;
    G.strokeStyle = "#0a1822";
    G.lineWidth = max(0.13, 4.4 / q);
    G.stroke(l.p);
    G.globalAlpha = a;
    G.strokeStyle = c;
    G.lineWidth = max(0.08, 2.6 / q);
    // wandernde Striche: zeigen die Richtung
    G.setLineDash([0.2, 0.15]);
    G.lineDashOffset = -time * 0.75;
    G.stroke(l.p);
    G.setLineDash([]);
    G.lineDashOffset = 0;
    if (l.kind != "board") {
      const [x, y, u, v] = l.end;
      G.globalAlpha = a * 0.85;
      G.fillStyle = c;
      G.beginPath();
      G.arc(x, y, 0.17, 0, TAU);
      G.fill();
      G.strokeStyle = "#0a1822aa";
      G.lineWidth = 0.035;
      G.stroke();
      G.fillStyle = "#0a1822";
      G.beginPath();
      G.moveTo(x + u * 0.1, y + v * 0.1);
      G.lineTo(x - u * 0.05 - v * 0.08, y - v * 0.05 + u * 0.08);
      G.lineTo(x - u * 0.05 + v * 0.08, y - v * 0.05 - u * 0.08);
      G.fill();
    }
    G.globalAlpha = 1;
  }
  /** Über den Einheiten: Schüsse, Fadenkreuze, Schemen. */
  function marksHigh() {
    if (!mk || !Game.laid()) return;
    for (const f of mk.ghosts) {
      f.alpha = f.build ? 0.8 : 0.62;
      G.globalAlpha = 0.9;
      if (UN[f.u.k].big) capsule(f, 0.53);
      else plinth(f.x, f.y + 0.42, f.p);
      G.strokeStyle = team(f.p)[2];
      G.lineWidth = max(0.045, 1.5 / q);
      G.setLineDash([0.11, 0.09]);
      G.stroke();
      G.setLineDash([]);
      G.globalAlpha = 1;
      body(f);
      if (f.build) plus(f.x + 0.52, f.y - 0.52);
    }
    G.lineCap = "round";
    for (const l of mk.lines) {
      if (l.kind != "attack") continue;
      const a = l.sel || l.hint ? 1 : l.spare ? 0.36 : 0.78; // blass: nur Reserve
      G.globalAlpha = a * 0.5;
      G.strokeStyle = "#0a1822";
      G.lineWidth = max(0.13, 4.4 / q);
      G.stroke(l.p);
      G.globalAlpha = a;
      G.strokeStyle = LINE.attack;
      G.lineWidth = max(0.065, 2.4 / q);
      G.setLineDash([0.34, 0.12]);
      G.lineDashOffset = -time * 1.4;
      G.stroke(l.p);
      G.setLineDash([]);
      G.lineDashOffset = 0;
    }
    G.globalAlpha = 1;
    for (const z of mk.aims) cross(z.x, z.y, z.sel);
  }
  /** Das Fadenkreuz des Originals, langsam drehend. */
  function cross(x, y, sel) {
    G.save();
    G.translate(x, y);
    G.rotate(calm ? 0 : time * 0.5);
    for (const [c, w] of [["rgba(10,24,34,.55)", 0.13], [LINE.attack, 0.065]]) {
      G.strokeStyle = c;
      G.lineWidth = max(w, (w * 34) / q);
      G.globalAlpha = sel ? 1 : 0.85;
      G.beginPath();
      G.arc(0, 0, 0.42, 0, TAU);
      for (let i = 0; i < 4; i++) {
        const a = (i * PI) / 2;
        G.moveTo(cos(a) * 0.26, sin(a) * 0.26);
        G.lineTo(cos(a) * 0.6, sin(a) * 0.6);
      }
      G.stroke();
    }
    G.restore();
    G.globalAlpha = 1;
  }
  /** Der runde gelbe „+“-Knopf des Originals: hier wird gebaut. */
  function plus(x, y) {
    G.fillStyle = "#ffd54f";
    G.strokeStyle = "#1a1408";
    G.lineWidth = 0.035;
    G.beginPath();
    G.arc(x, y, 0.2, 0, TAU);
    G.fill();
    G.stroke();
    G.lineWidth = 0.065;
    G.beginPath();
    G.moveTo(x - 0.1, y);
    G.lineTo(x + 0.1, y);
    G.moveTo(x, y - 0.1);
    G.lineTo(x, y + 0.1);
    G.stroke();
  }

  // ---------- Effekte ----------
  // Teilchen rechnen ihren Ort aus dem Alter aus; deshalb verträgt alles auch große Zeitschritte beim Vorspulen.
  let parts = [],
    shots = [],
    flash = 0; // Blitz über dem ganzen Bild
  const jit = (w) => (Math.random() - 0.5) * 2 * w;
  function add(p) {
    if (parts.length > 420) parts.splice(0, 60);
    p.t = -(p.wait || 0) / 1000;
    p.ms = (p.ms || 600) / 1000;
    parts.push(p);
  }
  const many = (n, f) => {
    for (let i = 0; i < (calm ? ceil(n / 2) : n); i++) add(f(i, (i / n) * TAU + jit(0.4)));
  };
  const BURST = {
    muzzle: (x, y, s, o) => {
      add({ k: "flash", x, y, r0: 0.34 * s, r1: 0.12 * s, ms: 110 });
      add({ k: "ball", x, y, vx: cos(o.dir) * 1.4, vy: sin(o.dir) * 1.4, r0: 0.13 * s, r1: 0.03, h: 46, ms: 130 });
      if (s > 0.9) many(2, () => ({ k: "puff", c: 0, x, y, vx: cos(o.dir) * 0.7 + jit(0.2), vy: sin(o.dir) * 0.7 - 0.15, r0: 0.08 * s, r1: 0.2 * s, a: 0.55, ms: 480 }));
    },
    /** Der Knall des Originals: Feuerbälle von gelb nach rot, dazu Rauch und Splitter. */
    blast: (x, y, s) => {
      add({ k: "flash", x, y, r0: 0.95 * s, r1: 0.4 * s, ms: 170 });
      many(9, (i, a) => {
        const v = (0.7 + Math.random() * 0.9) * s;
        return { k: "ball", x, y, vx: cos(a) * v, vy: sin(a) * v * 0.8 - 0.25, drag: 3, r0: (0.2 + Math.random() * 0.1) * s, r1: 0.02, h: 45, ms: 420 + Math.random() * 240 };
      });
      many(5, (i, a) => ({ k: "puff", c: 1, x: x + jit(0.15), y: y + jit(0.1), vx: cos(a) * 0.35 * s, vy: -0.35 - Math.random() * 0.35, r0: 0.12 * s, r1: 0.42 * s, a: 0.6, ms: 900 + Math.random() * 500, wait: 90 }));
      many(6, (i, a) => ({ k: "bit", x, y, vx: cos(a) * 1.8 * s, vy: sin(a) * 1.1 * s - 1.5, g: 5.5, r0: 0.05 * s, c: "#2b3238", ms: 620 }));
    },
    big: (x, y, s) => {
      add({ k: "ring", x, y, r0: 0.2, r1: 2 * s, c: "#fff3d0", w: 0.14, ms: 520 });
      BURST.blast(x, y, 1.45 * s);
      for (let i = 0; i < 4; i++)
        many(4, (j, a) => ({ k: "ball", x: x + cos(a) * 0.4 * s, y: y + sin(a) * 0.3 * s, vx: cos(a) * 0.7, vy: sin(a) * 0.5 - 0.5, drag: 2, r0: 0.24 * s, r1: 0.02, h: 42, ms: 560, wait: 70 * i }));
      many(7, (i, a) => ({ k: "puff", c: 3, x: x + cos(a) * 0.3, y: y + sin(a) * 0.2, vx: cos(a) * 0.3, vy: -0.6, r0: 0.2 * s, r1: 0.7 * s, a: 0.65, ms: 1500, wait: 160 }));
    },
    hit: (x, y, s) => {
      add({ k: "flash", x, y, r0: 0.42 * s, r1: 0.15, ms: 110 });
      many(5, (i, a) => ({ k: "spark", x, y, vx: cos(a) * 2.2 * s, vy: sin(a) * 1.7 * s - 0.5, g: 3, r0: 0.03, c: "#ffd98a", ms: 260 }));
      add({ k: "puff", c: 0, x, y, vx: jit(0.2), vy: -0.3, r0: 0.07 * s, r1: 0.2 * s, a: 0.45, ms: 420 });
    },
    flak: (x, y, s) => {
      add({ k: "ball", x, y, vx: 0, vy: 0, r0: 0.17 * s, r1: 0.05, h: 40, ms: 160 });
      many(3, (i, a) => ({ k: "puff", c: 1, x: x + cos(a) * 0.06, y: y + sin(a) * 0.06, vx: cos(a) * 0.15, vy: sin(a) * 0.1, r0: 0.1 * s, r1: 0.24 * s, a: 0.7, ms: 620 }));
    },
    sparks: (x, y, s, o) => many(9, (i, a) => ({ k: "spark", x, y, vx: cos(a) * 2 * s, vy: sin(a) * 1.6 * s - 0.8, g: 4, r0: 0.03, c: o.col || "#ffd98a", ms: 420 })),
    dust: (x, y, s) => many(6, (i, a) => ({ k: "puff", c: V.biome == "arctic" ? 0 : 2, x: x + cos(a) * 0.2 * s, y: y + 0.25 + sin(a) * 0.08, vx: cos(a) * 0.55 * s, vy: sin(a) * 0.2 - 0.12, drag: 2.5, r0: 0.1 * s, r1: 0.32 * s, a: 0.5, ms: 640 })),
    splash: (x, y, s) => {
      add({ k: "ring", x, y: y + 0.1, r0: 0.1, r1: 0.75 * s, c: "#ffffff", w: 0.07, ms: 560 });
      many(9, (i, a) => ({ k: "drop", x: x + cos(a) * 0.12, y, vx: cos(a) * 0.8 * s, vy: -1.7 * s - Math.random() * 1.1, g: 6, r0: 0.06 * s, c: "#e8f7ff", ms: 560 }));
      many(3, () => ({ k: "puff", c: 0, x: x + jit(0.15), y: y - 0.1, vx: jit(0.2), vy: -0.5, r0: 0.12 * s, r1: 0.34 * s, a: 0.6, ms: 520 }));
    },
    foam: (x, y, s) => {
      for (let i = 0; i < 3; i++) add({ k: "ring", x, y, r0: 0.1, r1: (0.7 + i * 0.35) * s, c: "#e8f7ff", w: 0.06, ms: 900, wait: i * 170 });
      many(8, (i, a) => ({ k: "puff", c: 0, x: x + cos(a) * 0.35 * s, y: y + sin(a) * 0.16 * s, vx: cos(a) * 0.3, vy: -0.1, r0: 0.12, r1: 0.34 * s, a: 0.55, ms: 1000 }));
    },
    rise: (x, y, s, o) => many(9, (i, a) => ({ k: "glint", x: x + cos(a) * 0.42 * s, y: y + 0.35 + sin(a) * 0.12, vx: 0, vy: -0.75 - Math.random() * 0.5, r0: 0.055, c: o.col || "#dff3ff", ms: 760, wait: i * 25 })),
    heal: (x, y, s) => many(5, (i, a) => ({ k: "plus", x: x + cos(a) * 0.34 * s, y: y + 0.15 + sin(a) * 0.15, vx: 0, vy: -0.7, r0: 0.1, c: "#7ff09a", ms: 820, wait: i * 70 })),
    capture: (x, y, s, o) => {
      add({ k: "ring", x, y: y + 0.2, r0: 0.2, r1: 1.05 * s, c: o.col, w: 0.11, ms: 620, flat: 1 });
      many(12, (i, a) => ({ k: "bit", x, y: y - 0.2, vx: cos(a) * 1.3, vy: -1.9 - Math.random(), g: 4.2, r0: 0.055, c: i % 3 ? o.col : "#ffffff", ms: 900 }));
    },
    coins: (x, y) => many(8, (i, a) => ({ k: "coin", x, y, vx: cos(a) * 0.9, vy: -1.9 - Math.random() * 0.9, g: 5, r0: 0.085, c: "#ffd54f", ms: 800, wait: i * 22 })),
    cp: (x, y) => many(6, (i, a) => ({ k: "star", x, y, vx: cos(a) * 0.8, vy: -1.4 - Math.random() * 0.5, g: 2.6, r0: 0.13, c: "#ffe9a8", ms: 900, wait: i * 30 })),
    levelup: (x, y) => many(7, (i, a) => ({ k: "star", x, y, vx: cos(a) * 1.1, vy: sin(a) * 1.1, drag: 2.2, r0: 0.12, c: "#ffd54f", ms: 800 })),
    emp: (x, y, s) => {
      flash = max(flash, 0.35);
      for (let i = 0; i < 3; i++) add({ k: "ring", x, y, r0: 0.2, r1: 1.6 * s, c: "#8fe9ff", w: 0.1, ms: 620, wait: i * 120 });
      many(12, (i, a) => ({ k: "spark", x: x + cos(a) * s * 0.6, y: y + sin(a) * s * 0.5, vx: cos(a) * 1.4, vy: sin(a) * 1.4, r0: 0.035, c: "#b8f4ff", ms: 480 }));
    },
    sonar: (x, y, s, o) => {
      for (let i = 0; i < 3; i++) add({ k: "ring", x, y, r0: 0.1, r1: 1.3 * s, c: o.col || "#8fe9ff", w: 0.06, ms: 900, wait: i * 200, flat: 1 });
    },
    box: (x, y) => {
      many(8, (i, a) => ({ k: "bit", x, y, vx: cos(a) * 1.6, vy: sin(a) - 1.6, g: 5, r0: 0.09, c: i % 2 ? "#a9713d" : "#c98f55", ms: 620 }));
      BURST.dust(x, y, 0.8, {});
    },
  };
  const burst = (k, x, y, o = {}) => BURST[k] && Game.rush < 2 && BURST[k](x, y, o.size || 1, { dir: 0, ...o });

  function drawParts(dt) {
    let n = 0;
    for (const p of parts) {
      p.t += dt;
      if (p.t < p.ms) parts[n++] = p;
    }
    parts.length = n;
    const [x0, y0, x1, y1] = VIEW(1);
    G.lineCap = "round";
    for (const p of parts) {
      if (p.t < 0) continue;
      const k = p.t / p.ms,
        // Weg mit Luftwiderstand, dazu Schwerkraft
        e = p.drag ? (1 - exp(-p.drag * p.t)) / p.drag : p.t,
        x = p.x + (p.vx || 0) * e,
        y = p.y + (p.vy || 0) * e + ((p.g || 0) * p.t * p.t) / 2,
        r = p.r1 == null ? p.r0 : lerp(p.r0, p.r1, p.k == "ring" ? 1 - (1 - k) ** 3 : k);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      switch (p.k) {
        case "puff":
          puff(x, y, r, (p.a || 0.6) * (k < 0.15 ? k / 0.15 : (1 - k) / 0.85), p.c);
          break;
        case "ball":
          G.fillStyle = `hsla(${max(0, p.h - k * 45)},96%,${62 - k * 26}%,${1 - k * k})`;
          G.beginPath();
          G.arc(x, y, max(0.005, r), 0, TAU);
          G.fill();
          break;
        case "flash":
          halo(x, y, r, "#fff1b8", 1 - k);
          break;
        case "ring":
          G.globalAlpha = 1 - k;
          G.strokeStyle = p.c;
          G.lineWidth = p.w * (1 - k * 0.6);
          G.beginPath();
          G.ellipse(x, y, r, r * (p.flat ? 0.5 : 0.62), 0, 0, TAU);
          G.stroke();
          break;
        case "spark": {
          const vy = (p.vy || 0) + (p.g || 0) * p.t;
          G.globalAlpha = 1 - k;
          G.strokeStyle = p.c;
          G.lineWidth = p.r0;
          G.beginPath();
          G.moveTo(x, y);
          G.lineTo(x - p.vx * 0.06, y - vy * 0.06);
          G.stroke();
          break;
        }
        case "bit":
          G.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
          G.fillStyle = p.c;
          G.save();
          G.translate(x, y);
          G.rotate(p.t * 9 + p.vx);
          G.fillRect(-r, -r * 0.6, 2 * r, 1.2 * r);
          G.restore();
          break;
        case "drop":
        case "glint":
          G.globalAlpha = 1 - k;
          G.fillStyle = p.c;
          G.beginPath();
          if (p.k == "drop") G.arc(x, y, r * (1 - k * 0.5), 0, TAU);
          else G.ellipse(x, y, r * 0.5, r * 2, 0, 0, TAU);
          G.fill();
          break;
        case "coin":
          G.globalAlpha = k > 0.8 ? (1 - k) / 0.2 : 1;
          G.fillStyle = "#a87a12";
          G.beginPath();
          G.ellipse(x, y, r * max(0.2, abs(cos(p.t * 11))), r, 0, 0, TAU);
          G.fill();
          G.fillStyle = p.c;
          G.beginPath();
          G.ellipse(x, y, r * 0.8 * max(0.15, abs(cos(p.t * 11))), r * 0.8, 0, 0, TAU);
          G.fill();
          break;
        case "plus":
          G.globalAlpha = 1 - k;
          G.fillStyle = p.c;
          G.fillRect(x - r, y - r * 0.35, 2 * r, r * 0.7);
          G.fillRect(x - r * 0.35, y - r, r * 0.7, 2 * r);
          break;
        case "star":
          G.globalAlpha = k > 0.6 ? (1 - k) / 0.4 : 1;
          G.fillStyle = p.c;
          G.beginPath();
          for (let i = 0; i < 10; i++) {
            const a = (i * PI) / 5 - PI / 2 + p.t * 2,
              w = r * (i % 2 ? 0.45 : 1);
            G[i ? "lineTo" : "moveTo"](x + cos(a) * w, y + sin(a) * w);
          }
          G.fill();
          break;
      }
      G.globalAlpha = 1;
    }
  }

  // ---------- Geschosse ----------
  const FLY = { mg: 90, cannon: 130, heavy: 150, flak: 160, missile: 420, rocket: 460, shell: 700, bomb: 520, torpedo: 900, depth: 620, grenade: 520, strike: 420 },
    // Waffe je Einheit und Zielklasse: [Art, Schüsse, Abstand ms]; _ = alles andere
    GUN = {
      T: { _: ["mg", 5, 60] },
      m: { _: ["mg", 4, 80] },
      E: { _: ["mg", 4, 70] },
      Z: { _: ["mg", 3, 70], v: ["missile", 1], p: ["missile", 1], h: ["missile", 1] },
      r: { _: ["mg", 5, 60], v: ["rocket", 1], p: ["rocket", 1], s: ["rocket", 1], u: ["grenade", 1] },
      R: { _: ["mg", 9, 48] },
      L: { _: ["cannon", 2, 260], i: ["mg", 10, 45] },
      K: { _: ["cannon", 2, 300], i: ["mg", 10, 45] },
      M: { _: ["heavy", 2, 340] },
      J: { _: ["heavy", 1], i: ["mg", 8, 50] },
      s: { _: ["cannon", 3, 150], i: ["mg", 10, 45] },
      F: { _: ["mg", 10, 45], h: ["flak", 6, 70], j: ["flak", 6, 70] },
      S: { _: ["missile", 2, 200] },
      A: { _: ["shell", 2, 320] },
      W: { _: ["rocket", 8, 85] },
      b: { _: ["heavy", 4, 210] },
      H: { _: ["rocket", 4, 110], i: ["mg", 12, 40], h: ["missile", 1], j: ["missile", 1] },
      I: { _: ["missile", 2, 160] },
      X: { _: ["bomb", 5, 110] },
      P: { _: ["cannon", 3, 170], i: ["mg", 10, 45], h: ["mg", 10, 45], u: ["depth", 2, 180] },
      N: { _: ["mg", 6, 60] },
      D: { _: ["cannon", 3, 200], u: ["depth", 5, 130], h: ["flak", 5, 80], j: ["missile", 1] },
      Q: { _: ["torpedo", 2, 220] },
      Y: { _: ["heavy", 6, 130], u: ["depth", 2, 200] },
      V: { _: ["missile", 3, 180] },
      u: { _: ["heavy", 2, 260], i: ["mg", 12, 40] },
      k: { _: ["bite", 1] },
    },
    gunOf = (k, cl) => (GUN[k] && (GUN[k][cl] || GUN[k]._)) || ["mg", 3, 60],
    ARC = { shell: 0.42, rocket: 0.2, grenade: 0.4, depth: 0.42 };
  /** Ein Geschoss von a nach b; erfüllt sich beim Einschlag. o: { ms, wet, quiet } */
  function shot(kind, a, b, o = {}) {
    const d = hypot(b[0] - a[0], b[1] - a[1]) || 0.01,
      z = { kind, a, b, d, k: 0, dir: atan2(b[1] - a[1], b[0] - a[0]), up: (ARC[kind] || 0) * d + (kind == "bomb" ? 0 : 0) },
      heavy = "heavy shell bomb strike missile".includes(kind);
    shots.push(z);
    return run(o.ms || 300, (k) => (z.k = k)).then(() => {
      const i = shots.indexOf(z);
      if (i >= 0) shots.splice(i, 1);
      if (o.gen != null && o.gen != gen) return;
      const [x, y] = b;
      if (kind == "flak") burst("flak", x, y);
      else if (o.wet && kind != "mg") burst("splash", x, y + 0.1, { size: heavy ? 1.1 : 0.8 }), burst("hit", x, y);
      else if (kind == "strike") burst("big", x, y, { size: 0.7 });
      else if (kind == "mg") burst("hit", x, y, { size: 0.5 });
      else burst("blast", x, y, { size: heavy ? 0.72 : 0.5 });
    });
  }
  function drawShots() {
    G.lineCap = "round";
    for (const z of shots) {
      const { kind, a, b, k, dir } = z,
        pos = (k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k) - z.up * 4 * k * (1 - k)],
        [x, y] = pos(k);
      if (kind == "mg") {
        const [u, v] = pos(max(0, k - 0.45 / max(1, z.d)));
        G.strokeStyle = "#ffe082";
        G.lineWidth = 0.05;
        G.beginPath();
        G.moveTo(u, v);
        G.lineTo(x, y);
        G.stroke();
        continue;
      }
      if (z.up) {
        // Schatten am Boden zeigt die Flugbahn
        G.fillStyle = "rgba(2,8,14,.3)";
        G.beginPath();
        G.ellipse(lerp(a[0], b[0], k), lerp(a[1], b[1], k) + 0.35, 0.1, 0.045, 0, 0, TAU);
        G.fill();
      }
      if (kind == "torpedo") {
        // Blasenspur unter Wasser
        for (let i = 0; i < 7; i++) {
          const [u, v] = pos(max(0, k - i * 0.035));
          G.fillStyle = `rgba(255,255,255,${0.75 - i * 0.1})`;
          G.beginPath();
          G.arc(u + sin(i * 5 + time * 20) * 0.03, v + 0.2, 0.05 + i * 0.008, 0, TAU);
          G.fill();
        }
        continue;
      }
      const [u, v] = pos(min(1, k + 0.02)),
        w = atan2(v - y, u - x) || dir;
      if (kind == "missile" || kind == "rocket" || kind == "strike") {
        if (Game.rush < 1 && Math.random() < 0.8) add({ k: "puff", c: 0, x, y, vx: 0, vy: -0.05, r0: 0.05, r1: 0.16, a: 0.6, ms: 420 });
        G.save();
        G.translate(x, y);
        G.rotate(w);
        const s = kind == "rocket" ? 0.75 : kind == "strike" ? 1.6 : 1;
        G.scale(s, s);
        G.fillStyle = "#ffb74d";
        G.beginPath();
        G.moveTo(-0.13, -0.035);
        G.lineTo(-0.3 - Math.random() * 0.08, 0);
        G.lineTo(-0.13, 0.035);
        G.fill();
        G.fillStyle = "#eceff1";
        G.fillRect(-0.13, -0.038, 0.24, 0.076);
        G.fillStyle = "#ef6c00";
        G.beginPath();
        G.moveTo(0.11, -0.038);
        G.lineTo(0.2, 0);
        G.lineTo(0.11, 0.038);
        G.fill();
        G.restore();
        continue;
      }
      if (kind == "bomb" || kind == "depth" || kind == "grenade") {
        const s = kind == "grenade" ? 0.6 : 1;
        G.fillStyle = "#1f2a30";
        G.beginPath();
        G.ellipse(x, y, 0.1 * s, 0.065 * s, w, 0, TAU);
        G.fill();
        G.fillStyle = "#ffca28";
        G.beginPath();
        G.arc(x, y, 0.03 * s, 0, TAU);
        G.fill();
        continue;
      }
      // Kugel mit Leuchtspur wie im Gefechtsfenster des Originals
      const s = kind == "heavy" || kind == "shell" ? 1.35 : kind == "flak" ? 0.7 : 1,
        [m, n] = pos(max(0, k - (0.5 * s) / max(1, z.d)));
      G.strokeStyle = "rgba(255,143,0,.75)";
      G.lineWidth = 0.055 * s;
      G.beginPath();
      G.moveTo(x, y);
      G.lineTo(m, n);
      G.stroke();
      G.fillStyle = "#ffe082";
      G.beginPath();
      G.arc(x, y, 0.075 * s, 0, TAU);
      G.fill();
    }
  }

  // ---------- Wetter ----------
  // Sparsam: ein paar Striche oder Flocken im Bild, der Rest steckt schon in den Farben des Lichts
  let bolt = 0, // Abklingen des Blitzes
    nextBolt = 6;
  function weather(rt) {
    const k = V.wx && V.wx.k;
    G.setTransform(D, 0, 0, D, 0, 0);
    if (k && k != "clear" && !calm) {
      const n = round(((W * H) / 1e6) * (k == "storm" ? 110 : k == "rain" ? 80 : k == "snow" ? 75 : 40)) + 14,
        t = time,
        // Teilchen hängen an der Karte, sonst kleben sie beim Schwenken am Bildschirm
        sx = ((ox / D) % W) + W,
        sy = ((oy / D) % H) + H;
      G.lineCap = "round";
      if (k == "rain" || k == "storm") {
        const sl = k == "storm" ? 0.42 : 0.2,
          L = k == "storm" ? 26 : 17;
        G.strokeStyle = lit.n > 0.5 ? "rgba(170,205,235,.34)" : "rgba(226,240,250,.5)";
        G.lineWidth = 1.2;
        G.beginPath();
        for (let i = 0; i < n; i++) {
          const v = 620 + (i % 7) * 60,
            y = (i * 197.3 + t * v + sy) % (H + 60),
            x = (i * 331.7 - t * v * sl + sx + 1e5 * W) % W;
          G.moveTo(x, y - 30);
          G.lineTo(x - L * sl, y - 30 + L);
        }
        G.stroke();
      } else if (k == "snow") {
        G.fillStyle = lit.n > 0.5 ? "rgba(200,220,240,.7)" : "rgba(255,255,255,.92)";
        G.beginPath();
        for (let i = 0; i < n; i++) {
          const v = 46 + (i % 9) * 9,
            y = (i * 197.3 + t * v + sy) % (H + 20),
            x = (i * 331.7 + sin(t * 0.8 + i) * 18 - t * 16 + sx + 1e4 * W) % W,
            r = 1.2 + (i % 4) * 0.55;
          G.moveTo(x + r, y - 10);
          G.arc(x, y - 10, r, 0, TAU);
        }
        G.fill();
      } else if (k == "dust") {
        G.strokeStyle = "rgba(244,214,150,.42)";
        G.lineWidth = 1.4;
        G.beginPath();
        for (let i = 0; i < n; i++) {
          const v = 300 + (i % 6) * 70,
            x = (i * 331.7 + t * v + sx) % (W + 80),
            y = (i * 197.3 + sin(t * 1.4 + i) * 14 + sy) % H;
          G.moveTo(x - 60, y);
          G.quadraticCurveTo(x - 44, y - 3, x - 26, y);
        }
        G.stroke();
      }
      if (k == "fog" || k == "dust")
        for (let i = 0; i < 5; i++) {
          // Schwaden ziehen langsam über die Karte
          const w = W * 0.55,
            x = ((i * 0.37 * W + t * (k == "dust" ? 42 : 11) * (1 + i * 0.13) + sx) % (W + 2 * w)) - w,
            y = ((i * 0.29 + 0.1) % 1) * H,
            c = k == "dust" ? 2 : 0;
          G.setTransform(D, 0, 0, D * 0.4, 0, y * D * 0.6);
          puff(x, y, w * 0.62, k == "dust" ? 0.2 : 0.3, c);
        }
      if (k == "storm" && (nextBolt -= rt) < 0) {
        nextBolt = 7 + Math.random() * 9;
        bolt = 1;
        thunder();
      }
    }
    G.setTransform(1, 0, 0, 1, 0, 0);
    bolt = max(0, bolt - rt * 3.4);
    flash = max(0, flash - rt * 3);
    const f = max(calm ? 0 : bolt * 0.32, flash);
    if (f > 0.01) {
      G.fillStyle = `rgba(232,244,255,${f})`;
      G.fillRect(0, 0, cv.width, cv.height);
    }
  }
  const thunder = () => {
    const [a, b, c, d] = VIEW(0),
      h = Hex.from(lerp(a, c, Math.random()), lerp(b, d, Math.random()));
    if (Game.mode != "demo") Tween.wait(300).then(() => snd("thunder-near", h.c, h.r));
  };

  // ---------- Gefechtsfenster ----------
  // Das Duell aus der ersten Fassung: oben und unten stehen sich beide Seiten gegenüber, je Lebenspunkt ein kleines
  // Bild, dazwischen fliegen die Salven. Wann es aufgeht, bestimmt die Einstellung für Kampfszenen (all key off).
  let duel = null,
    tremor = [0, 0],
    seen = { rd: -1, n: 0, id: -1 };
  const LONG = 2700;
  function dramatic(e, o) {
    const m = Save.get("scenes"),
      a = Rules.byId(V, e.a),
      d = Rules.byId(V, e.d);
    if (m == "off" || Game.rush || Game.mode == "demo" || o.hA || o.hD || !a || !d || W < 300 || H < 300) return false;
    if (m == "all") return true;
    if (seen.id != Game.id || seen.rd != V.rd) seen = { id: Game.id, rd: V.rd, n: 0 };
    const c = (u) => UN[u.k].c;
    let s = 0;
    if (e.hd <= 0) s += c(d) / 520 + 0.12 * Rules.stars(d) + (d.hero ? 1 : 0) + (d.nm ? 0.35 : 0) + (c(a) * 1.8 < c(d) ? 0.35 : 0);
    if (e.ha <= 0) s += c(a) / 620 + (a.hero ? 1 : 0) + (a.nm ? 0.35 : 0);
    if (a.k == "k" || d.k == "k") s += 0.75;
    if (UN[a.k].big || UN[d.k].big) s += 0.4;
    if (e.amb) s += 0.35;
    if (e.n >= 7) s += 0.3;
    if (seen.n >= 2 || s < 1 + seen.n * 0.5) return false;
    seen.n++;
    return true;
  }
  /** Landschaft einer Hälfte in Bildpunkten, w × h, im Maßstab s. */
  function scenery(t, w, h, s) {
    const [c, x] = canvas(w, h, { alpha: false }),
      g0 = g,
      l0 = lit,
      wet = "~dOsP".includes(t) && t != "s",
      two = (a, b) => {
        const f = x.createLinearGradient(0, 0, 0, h);
        f.addColorStop(0, ink(a));
        f.addColorStop(1, ink(b));
        x.fillStyle = f;
        x.fillRect(0, 0, w, h);
      };
    g = x;
    if (wet) two(...(t == "d" || t == "O" ? land.deep : land.sea));
    else if (t == "s") two([land.mud, dusk(land.mud)], [blend(land.mud, "#6d5a3a", 0.35), dusk(blend(land.mud, "#6d5a3a", 0.35))]);
    else if (t == "b") two([land.beach, dusk(land.beach)], [land.sand[0], land.sand[1]]);
    else {
      const f = t == "m" ? land.hill : land.lawn;
      two(f(1), f(-0.6));
    }
    const l = [];
    for (let i = 0; i < 14; i++) l.push([((i * 0.618) % 1) * w, (((i * 5) % 14) + 0.6) * (h / 15), i]);
    l.sort((a, b) => a[1] - b[1]);
    for (const [a, b, i] of l)
      at(a, b, 0, s, () => {
        if (t == "f" || (t == "R" && i % 3 == 0)) {
          O("#0b1c1040", 0.1, 0.13, 0.22, 0.07);
          TREE[land.tree](0, 0, 1.15, rnd(i, 3), i);
        } else if (t == "m") i % 2 ? mountain(rnd(i, 5)) : peak(0, 0.3, 0.42, 0.5);
        else if (wet) C(["#ffffff70", "#9fd0ff50"][+(lit.n > 0.5)], 0.045, 0, 0, 0.22, 0.35, PI - 0.35);
        else if ("cHAFL".includes(t) && i < 8) house(-0.16, 0.2, 0.32, 0.4 + rnd(i, 7) * 0.25, WALL[i % 4], ROOF[i % 5], i, i % 2);
        else if (t == "s" || t == "b") {
          g.strokeStyle = ink(["#8f774b88", "#0d141c88"]);
          g.lineWidth = 0.035;
          g.beginPath();
          g.moveTo(-0.24, 0);
          g.quadraticCurveTo(-0.12, -0.09, 0, 0);
          g.quadraticCurveTo(0.12, 0.09, 0.24, 0);
          g.stroke();
        } else {
          g.strokeStyle = ink(land.tuft);
          g.lineWidth = 0.05;
          g.beginPath();
          g.moveTo(-0.09, -0.14);
          g.lineTo(0, 0);
          g.lineTo(0.09, -0.14);
          g.stroke();
        }
      });
    if (t == "P" || t == "O") {
      x.fillStyle = ink(t == "P" ? "#8d6e63" : "#90a4ae");
      x.fillRect(0, h * 0.8, w, h * 0.09);
      x.fillStyle = ink("#5d4037");
      for (let i = 0; i < 9; i++) x.fillRect((w * (i + 0.4)) / 9, h * 0.89, s * 0.12, h * 0.11);
    }
    // Rand etwas dunkler, damit die Reihen hervortreten
    const f = x.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.62);
    f.addColorStop(0, "rgba(4,14,24,0)");
    f.addColorStop(1, "rgba(4,14,24,.34)");
    x.fillStyle = f;
    x.fillRect(0, 0, w, h);
    g = g0;
    lit = l0;
    return c;
  }
  function openDuel(e) {
    const a = Rules.byId(V, e.a),
      d = Rules.byId(V, e.d),
      side = (u, S, hp, n) => {
        const big = UN[u.k].big || u.k == "k" || (S.mhp || 10) > 12,
          mh = S.mhp || Rules.mhp(u),
          cnt = big ? 1 : clamp(ceil((S.hp / mh) * 10), 1, 10),
          end = big ? (hp > 0 ? 1 : 0) : clamp(ceil((hp / mh) * 10), 0, 10);
        return { u, k: u.k, p: u.p, big, cnt, end, lost: cnt - end, hp, was: S.hp, mh, n, t: Rules.eff(V, Rules.tile(V, u.c, u.r)), st: Rules.stars(u) };
      },
      A1 = side(a, e.A, e.ha, e.q),
      B1 = side(d, e.D, e.hd, e.n),
      low = a.p == 1 || (d.p != 1 && d.p == 2);
    return { top: low ? B1 : A1, bot: low ? A1 : B1, att: A1, def: B1, e, k: 0, sc: null };
  }
  const NAMES = { ".": "Plains", f: "Forest", m: "Mountains", c: "City", F: "Factory", P: "Harbour", "~": "Shallow water", d: "Deep water", O: "Oil rig", b: "Beach", s: "Tidal flat", A: "Airfield", H: "Headquarters", L: "Radar station", R: "Ruins" };
  function drawDuel() {
    const z = duel,
      T = z.k * LONG,
      pw = min(wide() * 0.94, 600),
      ph = min(high() * 0.9, 560),
      x0 = midX() - pw / 2,
      y0 = midY() - ph / 2,
      cx = midX(),
      ds = z.e.ds || 1,
      gap = ph * (ds > 1 ? 0.27 : 0.21),
      cell = min((pw * 0.84) / 5.2, (ph * 0.235) / 2.05),
      slide = max(0, 1 - T / 340) ** 2,
      fade = min(1, T / 180, (LONG - T) / 200),
      hitAt = 760,
      kick = T > hitAt && T < hitAt + 420 && !calm ? (z.e.n + (z.e.q || 0)) * (1 - (T - hitAt) / 420) : 0,
      Y = (b) => y0 + ph / 2 + (b ? 1 : -1) * (gap + slide * ph * 0.3),
      row = (b, i, s) => (s.big ? [cx, Y(b)] : [cx + ((i % 5) - 2) * cell * 1.05, Y(b) + (b ? 1 : -1) * (((i / 5) | 0) - 0.5) * cell * 1.04]);
    if (!z.sc || z.sc.w != pw) {
      const w = pw * D,
        h = (ph / 2) * D;
      z.sc = { w: pw, a: scenery(z.top.t, w, h, cell * D * 0.62), b: scenery(z.bot.t, w, h, cell * D * 0.62) };
    }
    G.setTransform(D, 0, 0, D, 0, 0);
    G.globalAlpha = fade;
    G.fillStyle = "rgba(2,8,14,.72)";
    G.fillRect(0, 0, W, H);
    G.save();
    // Wackeln bei schweren Treffern wie im Original
    const kx = sin(T * 0.9) * kick * 0.7,
      ky = cos(T * 1.3) * kick * 0.5;
    if (kick) G.translate(kx, ky);
    tremor = [kx * D, ky * D];
    G.beginPath();
    G.roundRect(x0 - 3, y0 - 3, pw + 6, ph + 6, 5);
    G.fillStyle = "#e9dfc6";
    G.fill();
    G.beginPath();
    G.roundRect(x0, y0, pw, ph, 3);
    G.clip();
    G.drawImage(z.sc.a, x0, y0, pw, ph / 2);
    G.drawImage(z.sc.b, x0, y0 + ph / 2, pw, ph / 2);
    // Trennlinie, bei Fernkampf der gezackte Entfernungsbalken
    const my = y0 + ph / 2,
      bh = ds > 1 ? ph * 0.02 + ds * 3 : 2.5;
    G.fillStyle = "#16242e";
    G.beginPath();
    G.moveTo(x0 - 4, my - bh);
    if (ds > 1) for (let i = 1; i <= 30; i++) G.lineTo(x0 + (pw * i) / 30, my - bh - (i % 2 ? bh * 0.55 : 0));
    else G.lineTo(x0 + pw + 4, my - bh);
    G.lineTo(x0 + pw + 4, my + bh);
    if (ds > 1) for (let i = 29; i >= 0; i--) G.lineTo(x0 + (pw * i) / 30, my + bh + (i % 2 ? bh * 0.55 : 0));
    G.lineTo(x0 - 4, my + bh);
    G.fill();
    G.textAlign = "center";
    G.textBaseline = "middle";
    if (ds > 1) {
      G.fillStyle = "#e9dfc6";
      G.font = Tags.FONT(13, 600);
      G.fillText("RANGE " + ds, cx, my + 0.5);
    }
    const gone = (s) => (T < hitAt ? 0 : min(s.lost, floor((T - hitAt) / 60) + 1)),
      troop = (s, b, fires) => {
        const n = s.big ? s.cnt : s.cnt - gone(s),
          px = cell * D * (s.big ? 1.42 : 0.84),
          wreck = s.big && !s.end ? clamp((T - hitAt) / 700) : 0;
        for (let i = 0; i < n; i++) {
          const t0 = 380 + i * 60,
            [x, y] = row(b, i, s),
            rec = fires && T > t0 && T < t0 + 150 ? (b ? 1 : -1) * cell * 0.1 : 0,
            bob = sin(T / 130 + i * 1.7) * cell * 0.022;
          if (!s.big) {
            G.globalAlpha = fade * 0.32;
            G.fillStyle = "#02080e";
            G.beginPath();
            G.ellipse(x + 2, y + cell * 0.36, cell * 0.36, cell * 0.1, 0, 0, TAU);
            G.fill();
          }
          token(s, x, y + rec + bob, b ? 1 : -1, px, fade * (1 - wreck), T);
        }
      },
      volley = (s, o, b) => {
        const n = s.big ? 5 : s.cnt,
          lob = "AWYbX".includes(s.k);
        for (let i = 0; i < n; i++) {
          const t0 = 380 + i * 60,
            [a, c] = row(b, s.big ? 0 : i, s),
            [u, v] = row(!b, o.big ? 0 : (i * 3) % o.cnt, o),
            x1 = a + (s.big ? (i - 2) * cell * 0.35 : 0);
          if (T > t0 && T < t0 + 300) {
            const k = (T - t0) / 300,
              x = lerp(x1, u, k),
              y = lerp(c, v, k) - (lob ? sin(k * PI) * cell * 1.5 : 0);
            G.strokeStyle = "rgba(255,143,0,.7)";
            G.lineWidth = 2.4;
            G.beginPath();
            G.moveTo(x, y);
            G.lineTo(x - (u - x1) * 0.09, y - (v - c) * 0.09);
            G.stroke();
            G.fillStyle = "#ffe082";
            G.beginPath();
            G.arc(x, y, cell * 0.06 + 1.6, 0, TAU);
            G.fill();
          }
          if (T > t0 && T < t0 + 90) {
            G.fillStyle = "#fff59d";
            G.beginPath();
            G.arc(x1, c + (b ? -1 : 1) * cell * 0.42, cell * 0.13, 0, TAU);
            G.fill();
          }
        }
      },
      boom = (s, b) => {
        const n = s.big ? (s.end ? 2 : 6) : s.lost;
        if (s.big && s.was == s.hp) return;
        for (let i = 0; i < n; i++) {
          const t0 = hitAt + i * 60,
            [x0, y0] = s.big ? row(b, 0, s) : row(b, s.cnt - 1 - i, s),
            x = x0 + (s.big ? sin(i * 2.4) * cell * 0.9 : 0),
            y = y0 + (s.big ? cos(i * 3.1) * cell * 0.3 : 0),
            k = (T - t0) / 380,
            w = (T - t0 - 150) / 900;
          if (w > 0 && w < 1) puff(x + w * cell * 0.2, y - w * cell * 0.8, cell * (0.2 + w * 0.32), 0.7 * (1 - w) * fade, 1);
          if (k > 0 && k < 1)
            for (let j = 0; j < 7; j++) {
              G.fillStyle = `hsla(${45 - k * 45},95%,${62 - k * 30}%,${(1 - k) * fade})`;
              G.beginPath();
              G.arc(x + cos(j * 0.9) * k * cell * 0.5, y + sin(j * 0.9) * k * cell * 0.5, cell * 0.16 * (1 - k) + 2, 0, TAU);
              G.fill();
            }
        }
      },
      sign = (s, b) => {
        const dead = s.hp <= 0 && T > hitAt + 200,
          hp = T < hitAt ? s.was : max(0, s.hp),
          t = UN[s.k].n.toUpperCase() + "  " + (dead ? "DESTROYED" : hp + "/" + s.mh) + (s.st ? "  " + "★".repeat(s.st) : ""),
          y = b ? y0 + ph - 17 : y0 + 17;
        G.globalAlpha = fade;
        G.font = Tags.FONT(14, 700);
        const w = G.measureText(t).width + 22;
        G.fillStyle = "rgba(10,23,34,.86)";
        G.fillRect(cx - w / 2, y - 12, w, 24);
        G.fillStyle = team(s.p)[0];
        G.fillRect(cx - w / 2, b ? y - 12 : y + 9, w, 3);
        G.fillStyle = dead ? "#ff9a85" : "#efe5cf";
        G.fillText(t, cx, y + 0.5);
        G.font = Tags.FONT(11, 500);
        G.fillStyle = "rgba(10,23,34,.62)";
        const nm = NAMES[s.t] || "";
        G.textAlign = "left";
        G.fillText(nm, x0 + 10, y + 1);
        G.fillStyle = "#fffaf0";
        G.fillText(nm, x0 + 9, y);
        G.textAlign = "center";
      },
      num = (s, b) => {
        const t = T - hitAt - 60;
        if (!s.n || t < 0 || t > 900) return;
        G.globalAlpha = fade * (t > 600 ? (900 - t) / 300 : 1);
        G.font = Tags.FONT(t < 90 ? 24 + t / 5 : 42 - min(6, (t - 90) / 20), 700);
        G.lineWidth = 7;
        G.strokeStyle = "rgba(10,23,34,.88)";
        const y = Y(b) - t / 22;
        G.lineJoin = "round";
        G.strokeText("−" + s.n, cx, y);
        G.fillStyle = s.hp <= 0 ? "#ff9a85" : "#fff4e6";
        G.fillText("−" + s.n, cx, y);
      };
    troop(z.top, false, z.top == z.att || z.e.q);
    troop(z.bot, true, z.bot == z.att || z.e.q);
    G.globalAlpha = fade;
    volley(z.att, z.def, z.att == z.bot);
    if (z.e.q) volley(z.def, z.att, z.def == z.bot);
    boom(z.top, false);
    boom(z.bot, true);
    sign(z.top, false);
    sign(z.bot, true);
    num(z.top, false);
    num(z.bot, true);
    G.restore();
    G.globalAlpha = 1;
  }
  /** Eine Einheit im Gefechtsfenster, in CSS-Punkten; px = Bildpunkte je Feldradius. */
  function token(s, x, y, face, px, a, t) {
    const k = s.k,
      e = pic2(k, s.p, px),
      put = (e, x, y, r, m) => {
        const c = cos(r),
          n = sin(r);
        G.setTransform(c * m, n * m, -n, c, x * D + tremor[0], y * D + tremor[1]);
        G.drawImage(e.c, -e.x, -e.y);
      };
    G.save();
    G.globalAlpha = a;
    if (turns(k)) {
      const r = GIANT.includes(k) ? (face > 0 ? 0 : PI) : face > 0 ? -PI / 2 : PI / 2;
      put(e, x, y, r, 1);
      for (const [u] of TUR[k] || []) {
        const w = (u * SIZE(k) * px) / D;
        put(pic2("tur" + k, s.p, px), x + cos(r) * w, y + sin(r) * w, face > 0 ? -PI / 2 : PI / 2, 1);
      }
    } else put(e, x, y, 0, face);
    if (k == "H" || k == "U") {
      const g0 = g;
      g = G;
      G.setTransform(px * 1.15 * face, 0, 0, px * 1.15, x * D + tremor[0], y * D + tremor[1]);
      rotor(k, t / 38);
      g = g0;
    }
    G.restore();
  }
  const small = new Map();
  function pic2(k, p, px) {
    const id = [k, p, round(px), mood.key, Save.get("cb")].join();
    let e = small.get(id);
    if (!e) {
      if (small.size > 12) small.clear();
      small.set(id, (e = render(k, p, px, mood)));
    }
    return e;
  }

  // ---------- Vorführen ----------
  let gen = 0, // zählt Partien: Abläufe einer alten Partie dürfen die neue nicht anfassen
    going = null; // laufende Kamerafahrt dieses Takts
  const told = new Set(), // gemeldete Fehler, damit derselbe nicht in jedem Bild erscheint
    oops = (x) => {
      const t = String((x && x.stack) || x);
      if (told.has(t)) return;
      told.add(t);
      console.error(x);
    },
    /** f mit Netz: Ein Bild- oder Tonfehler wird gemeldet und hält nichts auf. */
    safe = (f) => (...a) => {
      try {
        return f(...a);
      } catch (x) {
        oops(x);
        return null;
      }
    },
    // Ohne das Netz bräche ein Fehler in f Tween.step ab und risse alle anderen Verläufe mit: Die Partie stünde still
    run = (ms, f, o) => Tween.run(ms, safe(f), o),
    wait = (ms) => Tween.wait(ms),
    has = (n) => typeof Sfx != "undefined" && typeof Sfx[n] == "function",
    snd = safe((n, c, r, o) => n && has("at") && Sfx.at(n, c, r, o)),
    say = safe((n, o) => has("play") && Sfx.play(n, o)),
    voice = safe((kind, k) => (has(kind) ? Sfx[kind](k) : "")),
    /** Ort für aufsteigende Texte über einer Figur bzw. einem Feld. */
    over = (f, up = 0) => () => (f.alpha > 0.05 || f.dead ? [toX(f.x), toY(crown(f) - up), B.k] : null),
    above = (c, r, up = 0.5) => {
      const [x, y] = Hex.pos(c, r);
      return () => [toX(x), toY(y - up), B.k];
    },
    huge = (f) => UN[f.u.k].big || f.u.k == "k",
    wetAt = (x, y) => {
      const h = Hex.from(x, y),
        t = Rules.tile(V, h.c, h.r),
        e = t && Rules.eff(V, t);
      return e == "~" || e == "d";
    };

  /** Takt beginnt: Kamera dorthin, wo gleich etwas passiert. O: je Ereignis, was davon zu sehen ist (play.js, seen). */
  function beat(l, _, O = []) {
    going = null;
    if (!V || Game.rush > 1) return null;
    const L = [],
      add = (c, r) => c >= 0 && L.push(Hex.pos(c, r)),
      vis = who ? Rules.vision(V, who) : null,
      sees = (c, r) => !vis || vis[ix(c, r)];
    let o = {};
    for (const [i, e] of l.entries()) {
      const u = e.id != null ? Rules.byId(V, e.id) : null,
        { on, hide } = O[i] || {};
      switch (e.e) {
        case "fight": {
          const a = Rules.byId(V, e.a),
            d = Rules.byId(V, e.d);
          for (const z of [a, d]) if (z && shown(z)) add(z.c, z.r);
          break;
        }
        case "move":
          if (!u || hide) break;
          if (u.in == null && (on ? on[0] : shown(u) || u.p == who)) add(u.c, u.r);
          e.path.forEach(([c, r], k) => (on ? on[k + 1] : u.p == who || (who ? sees(c, r) : !Game.veiled(u))) && add(c, r));
          break;
        case "spawn":
          add(e.u.c, e.u.r);
          if (e.why == "leviathan") o = { k: kHome() * 1.35, ms: 900 };
          break;
        case "box":
        case "cap":
        case "ruin":
        case "contact":
        case "unload":
        case "omen":
        case "look":
        case "siege":
          add(e.c, e.r);
          break;
        case "hit":
        case "die":
        case "heal":
        case "stun":
        case "defect":
          if (u && shown(u)) add(u.c, u.r);
          break;
        case "power":
          if (e.c != null) add(e.c, e.r);
          break;
      }
    }
    going = L.length ? focus(L, o) : null;
    // Die Kamera fährt nach echter Zeit; vorgespult wird trotzdem nicht auf sie gewartet
    return going && Promise.race([going, wait(900)]);
  }

  /** f wendet sich g zu. */
  function face(f, x, y) {
    if (TUR[f.k]) {
      // Türme drehen auf dem kürzesten Weg
      const a = atan2(y - f.y, x - f.x),
        a0 = f.aim ?? f.a,
        w = atan2(sin(a - a0), cos(a - a0));
      return run(260, (k) => (f.aim = a0 + w * k), { ease: "io" });
    }
    if (FLAT.includes(f.k)) {
      const a = atan2(y - f.y, x - f.x),
        a0 = f.a,
        w = atan2(sin(a - a0), cos(a - a0));
      return run(200, (k) => (f.a = a0 + w * k), { ease: "io" });
    }
    if (abs(x - f.x) > 0.05 && !GIANT.includes(f.k)) f.face = x > f.x ? 1 : -1;
    return null;
  }
  function settle(f, hp, S) {
    f.num = max(0, hp);
    f.hp = max(0, hp) / ((S && S.mhp) || Rules.mhp(f.u));
  }
  function jolt1(f, k, dir) {
    f.fl = max(f.fl, 0.35 + k * 0.5);
    f.kx += cos(dir) * k * 0.2;
    f.ky += sin(dir) * k * 0.14;
  }
  /**
   * f feuert auf d. o: { n Schaden, hp danach, S Zustand davor, ds Abstand, hide: Schütze verborgen }.
   * Verspricht sich mit dem letzten Einschlag; die Zahl steigt beim ersten.
   */
  function volley(f, d, o) {
    const [w, n = 1, gap = 0] = gunOf(f.u.k, UN[d.u.k].cl),
      my = gen,
      dir = atan2(d.y - f.y, d.x - f.x),
      ms = (FLY[w] || 200) * (0.55 + 0.45 * max(1, o.ds || 1)),
      h = Hex.from(f.x, f.y),
      foot = UN[f.u.k].foot;
    let first = true;
    const strike = () => {
      if (!first || my != gen) return;
      first = false;
      if (o.n) Tags.pop(over(d), "−" + o.n, o.hp <= 0 ? "bad" : "hit", { big: o.n >= 5 || o.hp <= 0 });
      settle(d, o.hp, o.S);
    };
    if (w == "bite") {
      // Der Leviathan stößt vor
      snd(voice("gun", f.u.k), h.c, h.r);
      const x = f.x,
        y = f.y,
        s = 0.42;
      return run(420, (k) => {
        const e = k < 0.5 ? soft(k * 2) : 1 - soft((k - 0.5) * 2);
        f.x = lerp(x, d.x, e * s);
        f.y = lerp(y, d.y, e * s);
        if (k > 0.45 && first && my == gen) {
          jolt1(d, 0.9, dir);
          burst("splash", d.x, d.y, { size: 1.2 });
          burst("hit", d.x, d.y, { size: 1.4 });
          strike();
        }
      }).then(strike);
    }
    const all = [];
    for (let i = 0; i < n; i++)
      all.push(
        wait(i * gap).then(() => {
          if (my != gen) return;
          const m = o.hide ? [d.x - cos(dir) * 3.2, d.y - sin(dir) * 3.2 - 0.6] : muzzle(f, i),
            [hx, hy] = heart(d),
            r = huge(d) ? 0.34 : 0.16,
            to = [hx + jit(r), hy + jit(r * 0.7)];
          if (!o.hide) {
            const rec = w == "mg" ? 0.02 : w == "heavy" || w == "shell" ? 0.12 : 0.07;
            f.kx -= cos(dir) * rec;
            f.ky -= sin(dir) * rec * 0.6;
            if (w != "bomb" && w != "torpedo") burst("muzzle", m[0], m[1], { dir, size: w == "mg" ? 0.45 : w == "heavy" || w == "shell" ? 1.2 : 0.85 });
            if (i == 0 || w != "mg") snd(voice("gun", f.u.k), h.c, h.r);
          }
          return shot(w, m, to, { ms, wet: wetAt(hx, d.y) && !UN[d.u.k].fly, gen: my }).then(() => {
            if (my != gen) return;
            jolt1(d, min(1, 0.2 + o.n / 10) * (w == "mg" ? 0.35 : 1), dir);
            strike();
          });
        }),
      );
    if (foot) f.ky -= 0.02;
    return Promise.all(all).then(strike);
  }
  async function fight(e, o) {
    const a = figs.get(e.a),
      d = figs.get(e.d),
      my = gen;
    if (!a || !d) return;
    if (dramatic(e, o)) {
      const z = (duel = openDuel(e)),
        c = d.c,
        r = d.r;
      wait(380).then(() => my == gen && snd(voice("gun", a.u.k), c, r));
      if (e.q) wait(430).then(() => my == gen && snd(voice("gun", d.u.k), c, r));
      wait(780).then(() => my == gen && snd("boom-m", c, r));
      await run(LONG, (k) => (z.k = k));
      if (duel == z) duel = null;
      if (my != gen) return;
      settle(a, e.ha, e.A);
      settle(d, e.hd, e.D);
      return;
    }
    if (e.amb) Tags.pop(over(d, 0.35), "AMBUSH", "bad", { ms: 1.5 });
    else if (e.fl) Tags.pop(over(d, 0.35), e.fl > 1 ? "FLANKED ×" + e.fl : "FLANKED", "info", { ms: 1.3 });
    a.want = o.hA ? 0 : 1;
    await Promise.all([o.hA ? null : face(a, d.x, d.y), e.q && !o.hD ? face(d, a.x, a.y) : null]);
    if (my != gen) return;
    if (!o.hA && (huge(a) || UN[a.u.k].c >= 300)) jolt(0.22);
    await Promise.all([
      volley(a, d, { n: e.n, hp: e.hd, S: e.D, ds: e.ds, hide: o.hA }),
      e.q ? wait(130 + 40 * (e.ds || 1)).then(() => my == gen && volley(d, a, { n: e.q, hp: e.ha, S: e.A, ds: e.ds, hide: o.hD })) : null,
    ]);
    if (my != gen) return;
    await wait(170);
    for (const f of [a, d])
      if (TUR[f.k] && f.aim != null) {
        // Türme gehen in Ruhe zurück
        const a0 = f.aim;
        run(500, (k) => (f.aim = k < 1 ? a0 + atan2(sin(f.a - a0), cos(f.a - a0)) * soft(k) : null));
      }
  }
  /** Untergang einer Figur, mit Klang und Erschütterung. Läuft je Figur nur einmal. */
  function fall(f, c, r) {
    if (f.fell) return f.fell;
    const d = UN[f.u.k],
      [x, y] = heart(f),
      my = gen;
    snd(voice("boom", f.u.k), c, r);
    f.dead = 1;
    f.busy = 2;
    const go = async () => {
      if (d.foot) {
        burst("dust", f.x, f.y, { size: 0.6 });
        await run(420, (k) => {
          f.roll = -k * 1.35 * f.face;
          f.y += 0.004;
          f.want = f.alpha = 1 - max(0, k - 0.45) / 0.55;
        });
      } else if (d.fly) {
        burst("blast", x, y, { size: 0.8 });
        const up = f.up,
          a0 = f.a;
        await run(620, (k) => {
          f.up = up * (1 - k * k);
          f.roll = k * k * (turns(f.k) ? 0 : 0.7) * f.face;
          f.a = a0 + k * k * 3.4;
          f.s = 1 - k * 0.3;
          if (Math.random() < 0.5) add({ k: "puff", c: 3, x: f.x, y: f.y - f.up, vx: 0, vy: -0.3, r0: 0.12, r1: 0.35, a: 0.6, ms: 700 });
        });
        if (my != gen) return;
        burst(wetAt(f.x, f.y) ? "splash" : "blast", f.x, f.y + 0.1, { size: 1 });
        f.want = f.alpha = 0;
      } else if (d.sea) {
        burst(huge(f) ? "big" : "blast", x, y, { size: huge(f) ? 1 : 1.1 });
        if (huge(f)) jolt(0.8);
        await run(huge(f) ? 1100 : 700, (k) => {
          f.roll = (turns(f.k) ? 0.08 : 0.5) * k * f.face;
          f.y += 0.0035;
          f.s = 1 - 0.12 * k;
          f.want = f.alpha = 1 - k * k;
          if (Math.random() < 0.3) add({ k: "puff", c: 0, x: f.x + jit(0.4), y: f.y + 0.2, vx: 0, vy: -0.15, r0: 0.05, r1: 0.18, a: 0.6, ms: 500 });
        });
      } else {
        burst(huge(f) ? "big" : "blast", x, y, { size: huge(f) ? 1 : 1.2 });
        if (huge(f)) jolt(0.8);
        await run(420, (k) => {
          f.fl = k < 0.3 ? 0.8 : 0;
          f.want = f.alpha = 1 - soft(k);
        });
      }
      f.gone = 1;
      f.alpha = f.want = 0;
    };
    return (f.fell = go());
  }

  // Tempo in Feldern je Sekunde
  const PACE = { foot: 2.4, swim: 2.6, wheel: 5, track: 4, hover: 5.2, sea: 3.6, sub: 3, deep: 2.8, air: 5, none: 1 };
  /** Fährt eine Figur eine Bahn entlang. o: { wait, from, to, see(x, y), step(k), long } */
  async function drive(f, P, o = {}) {
    const C = curve(P),
      d = UN[f.u.k],
      s0 = o.from || 0,
      s1 = o.to ?? C.len,
      v = (PACE[d.mc] || 4) * (f.u.k == "I" ? 2 : f.u.k == "X" ? 1.4 : 1) * Hex.X,
      ms = clamp(((s1 - s0) / v) * 1000 + 160, 260, 2600),
      my = gen;
    let trail = 0;
    f.busy = 1;
    await wait(o.wait || 0);
    if (my != gen) return;
    const a0 = f.a;
    await run(
      ms,
      (k) => {
        if (my != gen) return;
        // sanft anfahren und bremsen
        const e = k < 0.15 ? (k * k) / 0.255 : k > 0.85 ? 1 - ((1 - k) * (1 - k)) / 0.255 : (k - 0.075) / 0.85,
          s = lerp(s0, s1, clamp(e)),
          [x, y, u, w] = C.at(s);
        f.go = k < 1 ? min(1, k * 6, (1 - k) * 6) : 0;
        f.x = x;
        f.y = y;
        if (o.long) {
          // Riesen: Bug und Heck laufen auf derselben Bahn
          const A = C.at(min(C.len, s + o.long)),
            B = C.at(max(0, s - o.long)),
            w = atan2(A[1] - B[1], A[0] - B[0]) + (o.back ? PI : 0);
          f.x = (A[0] + B[0]) / 2;
          f.y = (A[1] + B[1]) / 2;
          f.a = w;
        } else if (u || w) {
          const w1 = atan2(w, u),
            t = atan2(sin(w1 - f.a), cos(w1 - f.a));
          if (FLAT.includes(f.k)) f.a += t * (k < 1 ? 0.25 : 1);
          if (abs(u) > 0.25) f.face = u > 0 ? 1 : -1;
        }
        if (o.see) f.want = o.see(f.x, f.y) ? 1 : 0;
        if (o.step) o.step(k);
        // Kielwasser, Staub, Kondensstreifen
        if (f.alpha > 0.4 && s - trail > 0.2 && k < 0.97 && Game.rush < 1) {
          trail = s;
          const l = huge(f) ? 1.3 : 0.4,
            bx = f.x - u * l,
            by = f.y - w * l;
          if (d.fly) {
            if (f.k == "I" || f.k == "X") add({ k: "puff", c: 0, x: bx, y: by - f.up, vx: 0, vy: 0, r0: 0.05, r1: 0.12, a: 0.4, ms: 700 });
          } else if (d.sea || d.mc == "hover" || (f.wade && wetAt(f.x, f.y))) {
            // zwei Schaumspuren laufen vom Heck auseinander
            const m = huge(f) ? 0.34 : 0.13,
              lo = turns(f.k) ? 0 : 0.3;
            for (const z of [-1, 1])
              add({ k: "puff", c: 0, x: bx - w * z * m, y: by + lo + u * z * m * 0.6, vx: -w * z * 0.3, vy: u * z * 0.18, drag: 1.2, r0: m * 0.4, r1: m * 0.8 + 0.06, a: 0.5, ms: 1000 });
          } else add({ k: "puff", c: V.biome == "arctic" ? 0 : 2, x: bx, y: by + 0.36, vx: -u * 0.2, vy: -0.12, r0: 0.05, r1: d.foot ? 0.13 : 0.25, a: d.foot ? 0.3 : 0.5, ms: 560 });
        }
      },
      { ease: "lin" },
    );
    if (my != gen) return;
    f.go = 0;
    f.busy = 0;
    if (!o.long && FLAT.includes(f.k)) f.a = a0 + atan2(sin(f.a - a0), cos(f.a - a0));
  }
  async function moveUnit(e, o) {
    const f = figs.get(e.id),
      u = Rules.byId(V, e.id);
    if (!f || !u || !e.path.length) return;
    const my = gen,
      node = ([c, r]) => {
        const [x, y] = Hex.pos(c, r);
        return [x, y + south(c, r, u.k)];
      },
      p = { wait: (o.n || 0) * 90 };
    if (o.hide) p.see = () => false;
    else if (o.on) p.see = Hex.along([[u.c, u.r], ...e.path], o.on);
    let P;
    if (u.c2 != null) {
      const [c, r] = e.path[0],
        fwd = Hex.adj(u.c, u.r, c, r);
      P = [fwd ? [u.c2, u.r2] : [u.c, u.r], fwd ? [u.c, u.r] : [u.c2, u.r2], ...e.path].map(([c, r]) => Hex.pos(c, r));
      p.long = Hex.X / 2;
      p.from = p.long;
      p.to = curve(P).len - p.long;
    } else if (u.in != null) {
      const v = figs.get(u.in);
      P = [[v ? v.x : f.x, v ? v.y : f.y], ...e.path.map(node)];
      f.want = p.see ? 0 : 1;
    } else P = [[f.x, f.y], ...e.path.map(node)];
    // Zu hören ist nur, was zu sehen ist, und von dort, wo es zuerst auftaucht
    const heard = p.see ? P.find((z) => p.see(z[0], z[1])) : P[min(1, P.length - 1)];
    if (heard) {
      const h = Hex.from(...heard);
      wait(p.wait).then(() => my == gen && snd(voice("motor", u.k), h.c, h.r));
    }
    if (e.on != null) {
      // an Bord: das letzte Stück in den Transporter hinein
      const t = figs.get(e.on);
      if (t) P[P.length - 1] = [t.x, t.y];
      p.step = (k) => k > 0.78 && ((f.s = lerp(1, 0.4, (k - 0.78) / 0.22)), (f.want = 0));
    }
    await drive(f, P, p);
    if (my != gen) return;
    f.s = 1;
    if (e.on == null) {
      const [c, r] = e.path[e.path.length - 1];
      Object.assign(f, { c, r });
      if (u.c2 != null) {
        const b = e.path.length > 1 ? e.path[e.path.length - 2] : Hex.adj(u.c, u.r, c, r) ? [u.c, u.r] : [u.c2, u.r2];
        Object.assign(f, { c2: b[0], r2: b[1] });
      }
    }
  }
  const rumble = (o, ms) => wait((o.n || 0) * ms);

  const ACT = {
    fight,
    move: moveUnit,
    async unload(e, o) {
      const f = figs.get(e.id),
        v = figs.get(e.v),
        my = gen;
      if (!f || !v) return;
      f.x = v.x;
      f.y = v.y;
      f.want = 1;
      f.alpha = 0;
      const [x, y] = Hex.pos(e.c, e.r);
      rumble(o, 120).then(() => my == gen && snd(voice("motor", f.u.k), e.c, e.r));
      await drive(f, [[v.x, v.y], [x, y + south(e.c, e.r, f.u.k)]], { wait: (o.n || 0) * 120 });
      if (my == gen) Object.assign(f, { c: e.c, r: e.r });
    },
    async hit(e, o) {
      const f = figs.get(e.id),
        my = gen;
      if (!f) return;
      await rumble(o, e.why == "strike" ? 120 : 45);
      if (my != gen) return;
      const [x, y] = heart(f);
      if (e.why == "strike") {
        await shot("strike", [x - 2.2, y - 6], [x, y], { ms: 420, gen: my });
        if (my != gen) return;
        snd("boom-l", f.c, f.r);
        jolt(0.5);
      } else if (e.why == "mine") {
        burst("blast", x, y + 0.2);
        snd("boom-m", f.c, f.r);
        jolt(0.3);
      } else {
        burst("splash", f.x, f.y + 0.1, { size: e.why == "wave" ? 1.3 : 0.7 });
        if (!o.n) snd(e.why == "wave" ? "wave" : "splash-s", f.c, f.r);
      }
      Tags.pop(over(f), "−" + e.n, e.hp <= 0 ? "bad" : "hit", { big: e.n >= 5 });
      settle(f, e.hp, {});
      jolt1(f, 0.4, PI / 2);
      await wait(e.why == "flood" ? 260 : 340);
    },
    async die(e, o) {
      const f = figs.get(e.id);
      if (!f) return;
      if (f.want || f.fell || f.alpha > 0.1) {
        if (!f.fell) await rumble(o, 60);
        await fall(f, e.c >= 0 ? e.c : f.c, e.c >= 0 ? e.r : f.r);
      } else f.gone = f.dead = 1;
    },
    async gone(e) {
      const f = figs.get(e.id);
      if (!f) return;
      burst("rise", f.x, f.y, { size: 0.9, col: "#a5e6ff" });
      f.dead = 1;
      const up = f.up;
      await run(500, (k) => {
        f.up = up + k * 0.8;
        f.want = f.alpha = 1 - k;
      });
      f.gone = 1;
    },
    async heal(e, o) {
      const f = figs.get(e.id);
      if (!f) return;
      burst("heal", f.x, f.y);
      Tags.pop(over(f), "+" + e.n, "heal");
      f.num = e.hp;
      f.hp = e.hp / Rules.mhp(f.u);
      if (!o.n) snd("heal", f.c, f.r);
      await wait(o.n ? 0 : 260);
    },
    async spawn(e, o) {
      // Die Einheit steht erst nach dem Ereignis in V: hier schon aufstellen, damit sie auftreten kann
      const u = e.u,
        my = gen;
      if (u.in != null || figs.has(u.id)) return;
      const f = Object.assign(figure(u, 0), { c: u.c, r: u.r, c2: u.c2, r2: u.r2, busy: 1 });
      figs.set(u.id, f);
      const { x, y } = f;
      if (e.why == "leviathan" || u.k == "k") {
        burst("foam", x, y, { size: 1.8 });
        snd("roar", u.c, u.r);
        jolt(1);
        f.want = 1;
        await run(
          1500,
          (k) => {
            f.alpha = min(1, k * 1.6);
            f.s = 0.55 + 0.45 * k;
            f.y = y + 0.5 * (1 - k);
          },
          { ease: "back" },
        );
        if (my != gen) return;
        burst("splash", x, y, { size: 2.2 });
        await wait(500);
      } else if (e.why == "build") {
        await rumble(o, 110);
        if (my != gen) return;
        snd("build", u.c, u.r);
        burst("dust", x, y);
        f.want = 1;
        await run(
          460,
          (k) => {
            f.alpha = min(1, k * 2.4);
            f.s = 0.55 + 0.45 * k;
            f.y = y - 0.4 * (1 - k);
          },
          { ease: "out3" },
        );
      } else {
        await rumble(o, 110);
        if (my != gen) return;
        burst("rise", x, y);
        if (!o.n) snd("flag", u.c, u.r);
        f.want = 1;
        await run(420, (k) => (f.alpha = k));
      }
      if (my != gen) return;
      Object.assign(f, { busy: 0, s: 1, y });
    },
    async cap(e, o) {
      const [x, y] = Hex.pos(e.c, e.r),
        my = gen;
      await rumble(o, 140);
      if (my != gen) return;
      burst("capture", x, y, { col: team(e.p)[0] });
      snd("capture", e.c, e.r);
      later.add(ix(e.c, e.r));
      await wait(o.n ? 120 : 420);
    },
    async siege(e) {
      const [x, y] = Hex.pos(e.c, e.r);
      burst("sparks", x, y - 0.4, { size: 1.2 });
      snd("siege", e.c, e.r);
      Tags.pop(above(e.c, e.r, 1), "HQ UNDER SIEGE", "bad", { big: 1, ms: 1.8 });
      await wait(900);
    },
    relief() {
      say("relief");
      return wait(300);
    },
    async ruin(e, o) {
      const [x, y] = Hex.pos(e.c, e.r),
        my = gen;
      snd("ruin", e.c, e.r);
      burst("dust", x, y, { size: 1.2 });
      await wait(260);
      if (my != gen) return;
      if (o.hide) return void later.add(ix(e.c, e.r)); // was drin war, weiß nur, wer drin war
      if (e.k == "gold" || e.k == "relic") burst("coins", x, y);
      if (e.k == "cp") burst("cp", x, y);
      const t = { gold: "+" + e.n, cp: "+" + e.n + " CP", relic: "RELIC", militia: "SURVIVORS", ambush: "IT'S A TRAP", mine: "MINES" }[e.k];
      if (t) Tags.pop(above(e.c, e.r), t, e.k == "gold" || e.k == "relic" ? "gold" : e.k == "cp" ? "cp" : e.k == "militia" ? "info" : "bad", { ms: 1.6 });
      later.add(ix(e.c, e.r));
      await wait(480);
    },
    async box(e, o) {
      const i = ix(e.c, e.r),
        [x, y] = Hex.pos(e.c, e.r),
        my = gen;
      if (e.st == "call") {
        burst("sonar", x, y, { col: "#ffd54f" });
        snd("signal", e.c, e.r);
        Tags.pop(above(e.c, e.r), "SUPPLY DROP IN 2", "gold", { ms: 1.6 });
        return wait(420);
      }
      if (e.st == "land") {
        const b = { x, y, up: 6, chute: 1, a: 1, drop: 1, wet: wetAt(x, y) };
        crates.set(i, b);
        snd("crate-fall", e.c, e.r);
        await run(1500, (k) => (b.up = 6 * (1 - k)));
        if (my != gen) return;
        snd("crate-land", e.c, e.r);
        burst(b.wet ? "splash" : "dust", x, y, { size: 0.9 });
        run(500, (k) => (b.chute = 1 - k));
        b.drop = 0;
        return wait(200);
      }
      crates.delete(i);
      snd("crate-open", e.c, e.r);
      burst("box", x, y);
      if (o.hide) return wait(300);
      if (e.k == "gold") burst("coins", x, y);
      if (e.k == "mine") burst("blast", x, y);
      const t = { gold: "+" + e.n, vet: "VETERAN CREW", cp: "+" + e.n + " CP", unit: "REINFORCEMENT", intel: "INTEL", mine: "BOOBY TRAP" }[e.k];
      if (t) Tags.pop(above(e.c, e.r), t, e.k == "gold" ? "gold" : e.k == "cp" ? "cp" : e.k == "mine" ? "bad" : "info", { ms: 1.6 });
      return wait(520);
    },
    async power(e) {
      const co = CO[e.co],
        fx = co ? co.pw[e.i].fx : [];
      if (e.c != null) {
        const [x, y] = Hex.pos(e.c, e.r);
        for (const f of fx) {
          if (f.t == "stun") burst("emp", x, y, { size: 1.4 });
          else if (f.t == "defect") burst("sonar", x, y, { size: 1.4 });
        }
      }
      for (const f of fx) {
        if (f.t != "buff" && f.t != "heal") continue;
        const col = f.t == "heal" ? "#7ff09a" : team(e.p)[2];
        for (const z of figs.values())
          if (z.want && (f.foe ? z.p == 3 - e.p : z.p == e.p) && Rules.inG(z.u.k, f.c)) {
            z.glow = 1;
            z.glowC = col;
            burst("rise", z.x, z.y, { size: 0.8, col });
          }
      }
      await wait(500);
    },
    async tide(e) {
      const v = e.v ?? 0;
      say("bell");
      say(v < Rules.lvl(V) ? "ebb" : "flood", { delay: 0.25 });
      flow(v);
      if (!free && !calm && Game.rush < 1) go(null, null, { k: max(kFit(), A.k * 0.82), ms: 900 });
      await wait(1500);
    },
    async omen(e) {
      const [x, y] = Hex.pos(e.c, e.r);
      snd("omen", e.c, e.r);
      burst("foam", x, y, { size: 1.5 });
      burst("sonar", x, y, { size: 1.9, col: "#9fe8f0" });
      jolt(0.4);
      await wait(1100);
    },
    look: () => wait(500),
    stun(e, o) {
      const f = figs.get(e.id);
      if (!f) return;
      burst("sparks", ...heart(f), { size: 0.8, col: "#8fe9ff" });
      Tags.pop(over(f), "STUNNED", "info");
      if (!o.n) snd("stun", f.c, f.r);
      return wait(320);
    },
    async defect(e) {
      const f = figs.get(e.id);
      if (!f) return;
      snd("defect", f.c, f.r);
      burst("capture", f.x, f.y, { col: team(e.p)[0] });
      Tags.pop(over(f), "CHANGED SIDES", "info", { ms: 1.7 });
      f.fl = 1;
      f.p = e.p;
      await wait(800);
    },
    xp(e) {
      const f = figs.get(e.id),
        u = Rules.byId(V, e.id),
        n = Rules.stars({ x: e.x }),
        my = gen;
      if (!f || !u || n <= Rules.stars(u)) return;
      Tags.pop(over(f, 0.25), ["", "SEASONED", "VETERAN", "ELITE", "ACE", "LEGEND"][n], "gold", { wait: 420, ms: 1.6 });
      wait(420).then(() => {
        if (my != gen) return;
        burst("levelup", ...heart(f));
        snd("star", f.c, f.r);
      });
    },
    name(e) {
      const f = figs.get(e.id);
      if (f) Tags.pop(over(f, 0.55), "“" + e.nm + "”", "gold", { wait: 700, ms: 2 });
    },
    dig(e) {
      const f = figs.get(e.id);
      if (f && e.v > (f.u.dig || 0)) burst("dust", f.x, f.y, { size: 0.7 });
    },
    fizzle(e) {
      const f = figs.get(e.id);
      if (e.k) {
        Tags.pop(above(e.c, e.r), { yard: "YARD BLOCKED", fund: "NO FUNDS", lost: "YARD LOST" }[e.why], "bad", { ms: 1.6 });
        return wait(300);
      }
      if (!f) return;
      Tags.pop(over(f), { down: "TARGET DOWN", range: "OUT OF RANGE", stun: "STUNNED", aground: "AGROUND", unload: "NO ROOM", way: "NO WAY" }[e.why] || "NO EFFECT", "info", { ms: 1.4 });
      return wait(300);
    },
    contact(e) {
      const f = figs.get(e.id);
      if (f) Tags.pop(over(f, 0.3), "CONTACT", "bad", { big: 1 });
      snd("ambush", e.c, e.r);
      return wait(420);
    },
    terrain(e) {
      later.add(ix(e.c, e.r));
    },
    own(e) {
      later.add(ix(e.c, e.r));
    },
    reveal(e) {
      if (!who || e.p == who) say("reveal");
      return wait(200);
    },
    round: () => wait(120),
    async win(e) {
      // p = 3 heißt unentschieden: Dann hat niemand ein Hauptquartier verloren
      const h = e.why == "hq" && e.p < 3 && V.G.find((t) => t.t == "H" && t.o == 3 - e.p),
        my = gen;
      if (!h) return wait(500);
      const [x, y] = Hex.pos(h.c, h.r);
      await Promise.race([focus([[x, y]], { k: kHome() * 1.3, ms: 900, force: 1 }), wait(1000)]);
      for (let i = 0; i < 5 && my == gen; i++) {
        burst(i == 4 ? "big" : "blast", x + sin(i * 2.4) * 0.5, y - 0.2 + cos(i * 2.4) * 0.35, { size: i == 4 ? 1.5 : 1 });
        jolt(i == 4 ? 1 : 0.35);
        snd(i == 4 ? "boom-l" : "boom-m", h.c, h.r);
        await wait(i == 4 ? 900 : 230);
      }
    },
  };
  const stage = new Set(), // laufende Auftritte { e, t, ok }
    PATIENCE = 20; // Sekunden Spielzeit; der längste Auftritt braucht rund 6
  /** Geht ein Auftritt verloren, etwa weil ein fremder Fehler die Uhr geleert hat, läuft die Partie trotzdem weiter. */
  function usher(dt) {
    for (const z of stage) {
      if ((z.t += dt) < PATIENCE) continue;
      console.error("Classic: Auftritt endet nicht: " + JSON.stringify(z.e).slice(0, 200));
      z.ok();
    }
  }
  /** Zwischen den Takten läuft nichts: beseitigt, was ein verlorener Auftritt stehen ließ. */
  function tidy() {
    if (stage.size) return;
    duel = null;
    shots.length = 0;
    // c = null: Die Figur gilt als versetzt und wird neu auf ihr Feld gestellt
    for (const f of figs.values()) if (f.busy && !f.dead) Object.assign(f, { busy: 0, go: 0, s: 1, c: null });
    for (const b of crates.values()) if (b.drop) Object.assign(b, { drop: 0, up: 0, chute: 0 });
  }
  async function act(e, o) {
    const my = gen;
    // Erst ankommen, dann zuschlagen; Züge beginnen schon während der Fahrt
    if (going && !"move xp name dig".includes(e.e)) await Promise.race([going, wait(900)]);
    if (my == gen) await ACT[e.e](e, o);
  }
  /** Führt ein Ereignis vor. v ist der Stand davor. Erfüllt sich immer, spätestens mit der nächsten Partie. */
  function play(e, v, o) {
    if (!V || !v || !ACT[e.e]) return Promise.resolve();
    V = v;
    return new Promise((done) => {
      const z = { e, t: 0, ok: () => (stage.delete(z), done()) };
      stage.add(z);
      act(e, o || {}).catch(oops).then(z.ok);
    });
  }

  // ---------- Stand übernehmen ----------
  const later = new Set(); // Felder, die nach dem Ereignis neu zu zeichnen sind
  let look = ""; // Licht, in dem der Boden zuletzt gezeichnet wurde
  /** Wasser steigt oder fällt auf v. */
  function flow(v) {
    if (tide ? tide.b == v : level == v) return;
    if (Game.rush > 1) {
      level = v;
      tide = null;
      dirty(null, 200);
    } else tide = { a: level, b: v, t: 0 };
  }
  const airOf = () => (V.wx && V.wx.k) || "clear";
  function sky(now) {
    const h = Rules.dayRound(V),
      wx = airOf(),
      k = h + wx;
    if (k == look) return;
    look = k;
    lit = lamp(h, wx);
    mood = lamp(h, wx, 0.42);
    if (!now) dirty(null, 900);
  }
  function sync(v, p) {
    if (!v) return;
    if (!V || (v !== V && (v.W != V.W || v.H != V.H || v.n != V.n || v.biome != V.biome))) return load(v, p);
    const other = p !== who;
    V = v;
    who = p;
    tidy();
    const ids = new Set();
    for (const u of V.U) {
      ids.add(u.id);
      const f = figs.get(u.id);
      if (f) seat(f, u, other);
      else {
        const z = figure(u, 0);
        figs.set(u.id, z);
        seat(z, u, true);
        if (!other && !z.want) z.alpha = 0;
      }
    }
    for (const [id, f] of figs)
      if (!ids.has(id)) {
        figs.delete(id);
        if (f.dead && !f.gone) fallen.push(f);
      }
    // Sicht: nur Felder neu zeichnen, deren Nebel sich geändert hat (mit Nachbarn, der Rand ist weich)
    const was = fog;
    fog = who ? Rules.vision(V, who) : null;
    if (fog) fog = Uint8Array.from(fog);
    if (other || !was != !fog) (wipe(), (foam = null));
    else if (fog) for (let i = 0; i < fog.length; i++) if (!fog[i] != !was[i]) later.add(i);
    // Gelände und Besitz
    V.G.forEach((t, i) => {
      const k = t.t + t.o + (t.fl | 0) + (t.rd | 0) + (t.q ? 1 : 0);
      if (soil[i] === k) return;
      if (soil[i] && soil[i][0] != t.t) foam = null;
      soil[i] = k;
      later.add(i);
    });
    if (later.size) dirty(later, 420);
    later.clear();
    flow(Rules.lvl(V));
    sky();
    // Kisten, die schon gelandet sind
    for (const b of V.box) {
      const i = ix(b.c, b.r);
      if (b.st && !crates.has(i)) {
        const [x, y] = Hex.pos(b.c, b.r);
        crates.set(i, { x, y, up: 0, chute: 0, a: 1, wet: wetAt(x, y) });
      }
    }
    for (const [i, b] of crates) if (!b.drop && !V.box.some((z) => ix(z.c, z.r) == i)) crates.delete(i);
  }
  let soil = []; // Kurzform jedes Felds, um Änderungen zu bemerken
  /** Beendet alles, was gerade vorgeführt wird: Seine Abläufe gehen nicht weiter, und wer darauf wartet, ist frei. */
  function cease() {
    gen++;
    if (glide) glide.ok();
    glide = null;
    for (const z of stage) z.ok();
    Tween.drop();
  }
  function load(v, p) {
    if (!v) return;
    cease();
    told.clear();
    Tags.clear();
    V = v;
    who = p;
    figs.clear();
    crates.clear();
    later.clear();
    fallen = [];
    parts = [];
    shots = [];
    mk = duel = tide = glide = going = foam = null;
    shake = flash = bolt = 0;
    free = false;
    pace.skip = 90;
    land = LAND[V.biome] || LAND.temperate;
    box.x1 = X * (V.W + 0.5) - X / 2;
    box.z1 = 1.5 * (V.H - 1) + 1;
    level = Rules.lvl(V);
    fog = who ? Uint8Array.from(Rules.vision(V, who) || []) : null;
    if (fog && !fog.length) fog = null;
    look = "";
    sky(true);
    wipe();
    border();
    soil = V.G.map((t) => t.t + t.o + (t.fl | 0) + (t.rd | 0) + (t.q ? 1 : 0));
    sync(V, p);
    for (const f of figs.values()) f.alpha = f.want;
    home(p || 1, 0);
  }

  // ---------- Ein Bild ----------
  let cb = false,
    grid0 = null;
  function frame(dt, rt = dt) {
    if (!V || !G) return;
    calm = Tween.calm();
    tune(rt);
    fresh = 0;
    time += calm ? dt * 0.25 : dt;
    usher(dt);
    if (tide) tide.t += dt;
    // Einstellungen, die den Boden betreffen
    const c = !!Save.get("cb"),
      gr = !!Save.get("grid");
    if (c != cb || gr !== grid0) {
      if (grid0 !== null) dirty(null, 200);
      cb = c;
      grid0 = gr;
    }
    step(min(0.1, rt), Game.phase == "play" && Game.mode != "demo" ? (Game.rush ? 14 : max(1, Game.rate)) : 1);
    g = G;
    work(Game.rush ? 3 : 6);
    G.globalAlpha = 1;
    floorshow();
    G.setTransform(q, 0, 0, q, ox, oy);
    waves();
    surf();
    bustle();
    trouble();
    marksLow();
    G.setTransform(q, 0, 0, q, ox, oy);
    // Einheiten von hinten nach vorn, Flieger zuletzt
    fallen = fallen.filter((f) => !f.gone);
    const plan = Game.phase == "plan",
      [x0, y0, x1, y1] = VIEW(1.8),
      l = [];
    for (const f of figs.values()) {
      stepFig(f, dt);
      if (f.gone || f.alpha <= 0.01 || (f.u.in != null && !f.busy)) continue;
      if (f.x > x0 && f.x < x1 && f.y > y0 && f.y < y1) l.push(f);
    }
    for (const f of fallen) (stepFig(f, dt), l.push(f));
    const rank = (f) => (UN[f.u.k].fly ? 100 : f.k == "B2" ? -100 : 0) + f.y;
    l.sort((a, b) => rank(a) - rank(b));
    for (const f of l) if (f.k == "B2") body(f);
    for (const f of l) if (f.k != "B2") under(f, plan && f.p == Game.p ? (idle.has(f.id) ? 1 : 2) : 0);
    for (const b of crates.values()) if (!b.up) crate(b);
    for (const f of l) if (f.k != "B2") body(f);
    for (const b of crates.values()) if (b.up) crate(b);
    marksHigh();
    G.setTransform(q, 0, 0, q, ox, oy);
    drawShots();
    drawParts(dt);
    weather(rt);
    if (duel) drawDuel();
    G.setTransform(1, 0, 0, 1, 0, 0);
    // Schilder
    const s = B.k,
      tags = [];
    if (!duel)
      for (const f of l) {
        if (f.dead || f.alpha < 0.4 || f.num <= 0 || f.u.in != null) continue;
        const o = Object.create(f.u);
        o.hp = f.num;
        o.p = f.p;
        o.fig = f;
        tags.push(o);
      }
    Tags.draw(dt, V, tags, ({ fig: f }) => {
      const x = toX(f.x),
        y = toY(crown(f)) - 5;
      return x < -40 || y < -40 || x > W + 40 || y > H + 40 ? null : [x, y, s];
    }, Seat.on && mk && mk.hov && !duel && Game.phase != "play" ? { ...mk.hov, kind: mk.kind, dim: Seat.aside, at: (x, z) => [toX(x), toY(z)] } : null);
  }
  /** Belagertes Hauptquartier: gestrichelter roter Rand wie im Original, dazu Rauch. */
  function trouble() {
    for (const p of [1, 2]) {
      if (!V.siege || !V.siege[p]) continue;
      const t = V.G.find((t) => t.t == "H" && t.o == p);
      if (!t) continue;
      const [x, y] = Hex.pos(t.c, t.r);
      G.setLineDash([0.2, 0.13]);
      G.lineDashOffset = -time * 0.4;
      G.strokeStyle = "#ff1744";
      G.lineWidth = max(0.09, 3 / q);
      G.beginPath();
      hexTo(G, x, y, 0.92);
      G.stroke();
      G.setLineDash([]);
      G.lineDashOffset = 0;
      for (let i = 0; i < 4; i++) {
        const a = (time / 2 + i / 4) % 1;
        puff(x + (i % 2 ? 0.25 : -0.2) + a * 0.2, y - 0.5 - a * 0.8, 0.1 + a * 0.22, 0.6 * (1 - a), 3);
      }
    }
  }

  // ---------- Güte ----------
  // Kommt ein Rechner nicht nach, sinkt die innere Auflösung stufenweise – aber nur, wenn das wirklich hilft.
  // Gemessen wird in ruhigen Bildern, also nicht beim Laden oder während Kacheln entstehen.
  const pace = {},
    full = () => min(ratio, 2, sqrt(4.2e6 / (W * H))), // mehr Bildpunkte lohnen bei flachen Zeichnungen nicht
    rested = () => Object.assign(pace, { t: 0, n: 0, was: 0, stop: false, skip: 90, good: 0, tries: 0 });
  function tune(rt) {
    if (pace.stop || !(rt > 0) || rt > 0.25 || Game.rush) return;
    if (painted || fresh) pace.skip = max(pace.skip, 3);
    if (pace.skip > 0) return void pace.skip--;
    pace.t += rt;
    if (++pace.n < 60) return;
    const avg = pace.t / pace.n;
    pace.t = pace.n = 0;
    if (pace.was) {
      // Hat die letzte Senkung nichts gebracht, liegt es nicht am Malen: zurück, und dabei bleibt es
      if (avg > pace.was * 0.93) {
        pace.stop = true;
        sizeTo(pace.D);
      }
      pace.was = 0;
    } else if (avg > 0.024 && D > 0.62) {
      pace.was = avg;
      pace.D = D;
      sizeTo(max(0.6, D * 0.78));
    } else if (D < full() && avg < 0.0175 && ++pace.good > 6 && pace.tries < 2) {
      // Es läuft längst wieder flüssig: höchstens zweimal versuchen, schärfer zu werden
      pace.good = 0;
      pace.tries++;
      sizeTo(min(full(), D / 0.78));
    }
  }
  function sizeTo(d) {
    D = d;
    cv.width = max(1, round(W * D));
    cv.height = max(1, round(H * D));
    // Bilder in alter Auflösung bleiben als Platzhalter brauchbar, die Kacheln entstehen neu
    if (V) step(0);
  }

  // ---------- Schnittstelle ----------
  function home(p, ms = 700) {
    const k = kHome(),
      at = Rules.heart(V, p, wide() / 2 / k, high() / 2 / k);
    return at ? go(...at, { k, ms }) : cam.all(ms);
  }
  const cam = {
    to(c, r, o = {}) {
      const [x, z] = Hex.pos(c, r);
      return go(x, z, { ms: o.ms ?? 420, k: o.zoom ? kHome() * o.zoom : undefined });
    },
    /** Verschiebt die Karte um Bildpunkte; sie bleibt am Finger. */
    pan(dx, dy) {
      halt();
      grip = null;
      free = true;
      const x = A.x,
        z = A.z;
      A.x -= dx / B.k;
      A.z -= dy / B.k;
      hold();
      B.x += A.x - x;
      B.z += A.z - z;
    },
    /** f > 1 näher heran; x, y = Punkt, der stehen bleibt. */
    zoom(f, x = midX(), y = midY()) {
      halt();
      free = true;
      const k = clamp(A.k * f, kFit(), kNear()),
        // Weltpunkt unter dem Zeiger, gemessen am Ziel der Kamera
        wx = A.x + (x - midX()) / A.k,
        wz = A.z + (y - midY()) / A.k;
      A.k = k;
      A.x = wx - (x - midX()) / k;
      A.z = wz - (y - midY()) / k;
      const ax = A.x,
        az = A.z;
      hold();
      grip = abs(ax - A.x) + abs(az - A.z) < 1e-6 ? { px: x, py: y } : null;
    },
    /** Wie pan, aber als ruhige Fahrt. */
    shift: (dx, dy, ms) => go(A.x - dx / B.k, A.z - dy / B.k, { ms }),
    slack: (px) => (slack = px),
    get busy() {
      return !!glide;
    },
    turn() {},
    tilt() {},
    home: (p, ms) => V && home(p, ms),
    all: (ms = 700) => go((box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, { k: kFit(), ms }),
    state: () => ({ x: A.x, z: A.z, k: A.k }),
    restore: (s, ms = 0) => (s && Number.isFinite(s.k) ? go(s.x, s.z, { k: s.k, ms }) : Promise.resolve()),
    yaw: 0,
  };
  function pick(x, y) {
    if (!V) return null;
    const wx = (x * D - ox) / q,
      wy = (y * D - oy) / q,
      h = Hex.from(wx, wy);
    return h.c >= 0 && h.r >= 0 && h.c < V.W && h.r < V.H ? { c: h.c, r: h.r } : null;
  }
  function project(c, r, up = 0) {
    if (!V) return null;
    const [x, z] = Hex.pos(c, r),
      a = toX(x),
      b = toY(z - up);
    return a > -80 && b > -80 && a < W + 80 && b < H + 80 ? [a, b] : null;
  }
  /** Woher ein Geräusch kommt: links/rechts nach Bildlage, leiser außerhalb und aus der Höhe. */
  function ear(c, r) {
    const [x, z] = Hex.pos(c, r),
      u = (toX(x) / W) * 2 - 1,
      v = (toY(z) / H) * 2 - 1,
      off = max(0, hypot(u, v) - 1);
    return { pan: clamp(u * 0.75, -0.85, 0.85), gain: (1 / (1 + off * 1.6)) * lerp(0.6, 1, near()) };
  }
  const near = () => clamp((B.k - 16) / 74);

  return {
    kind: "2d",
    init(c) {
      cv = c;
      G = c.getContext("2d", { alpha: false }) || c.getContext("2d");
      g = G;
      return !!G;
    },
    /** Bilder der Einheiten vorbereiten; tick(Anteil 0..1). */
    async warm(tick = () => {}) {
      tick(1);
    },
    resize(w, h, dpr) {
      W = max(1, w);
      H = max(1, h);
      ratio = dpr || 1;
      rested();
      const s = V && { ...A };
      sizeTo(full());
      if (s) go(s.x, s.z, { k: s.k, ms: 0 });
    },
    load,
    // Ein Bildfehler darf die Partie auch hier nicht anhalten
    sync: safe(sync),
    frame,
    marks: safe(marks),
    beat: safe(beat),
    play,
    pick,
    project,
    icon,
    ear,
    cam,
    /** Sichtbarer Ausschnitt als vier Ecken [x, z] in Weltmaßen, auf die Karte begrenzt. */
    rect() {
      const x0 = clamp(-ox / q, box.x0, box.x1),
        y0 = clamp(-oy / q, box.z0, box.z1),
        x1 = clamp((W * D - ox) / q, box.x0, box.x1),
        y1 = clamp((H * D - oy) / q, box.z0, box.z1);
      return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    },
    /** Von der Oberfläche verdeckte Ränder in CSS-Punkten; ohne p nur lesen. */
    pad(p) {
      Object.assign(pad, p);
      if (V && !glide) hold();
      return { ...pad };
    },
    /** Eine andere Darstellung übernimmt: Hier läuft nichts weiter, und niemand wartet mehr darauf. */
    leave: () => cease(),
    /** Neue Phase: Der Spieler hat die Kamera noch nicht selbst angefasst. */
    phase: () => (free = false),
    get free() {
      return free;
    },
    get near() {
      return near();
    },
    /** Figuren je Kennung, für Tests: Ort x, y in Weltmaßen, Deckkraft alpha, Seite p. */
    get units() {
      return figs;
    },
    /** Für Tests und Messungen. seen = Kennungen der gezeigten Einheiten. */
    get stat() {
      const seen = [...figs.values()].filter((f) => f.want && f.u.in == null).map((f) => f.id);
      return { busy: busy() || cur.s != q, D, level, parts: parts.length, acts: stage.size, seen, k: B.k, tide: !!tide, duel: !!duel };
    },
  };
})();
