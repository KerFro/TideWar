// Gebäude, Pflanzen, Felsen und Gegenstände, rein aus Code. Format wie in models.js, siehe docs/ARCHITEKTUR.md,
// Abschnitt 12.
//
//   Props.get("city0", "desert") -> { parts: [{ mesh, at, mv, ax, sp, two, on }], len, h, smoke, lights, ray }
//   Props.set("desert")          -> { trees, rocks, plants, shore, extras }: Namen für get()
//
// Gebaut wird beim ersten Aufruf, danach kommt dasselbe Modell aus dem Zwischenspeicher.
// Freiwillige Zusätze: smoke = [[x, y, z], …] Mündungen für Rauch und Dampf,
//                      lights = [[x, y, z, Reichweite, r, g, b, on], …] Lampen für GL.lamp (nachts),
//                      ray = [x, y, z, Größe] Lampe mit umlaufendem Strahl (Leuchtturm).
// on: Teil oder Lampe gibt es nur, solange der Bau Meridian gehört (1) oder solange nicht (0): Das Leuchtfeuer brennt,
// das Tor steht offen. Ohne Angabe immer.
//
// Aufbau der Datei: Farbe und Kleinteile · Dächer · Bauweisen und Haus · Städte · Werke · Hauptquartiere ·
// Beiwerk · Natur. Maßstab: Stockwerk FL = 0,13. Süden (+z) ist die Schauseite, dort bleibt Platz für die Einheit.
const Props = (() => {
  const TAU = Math.PI * 2,
    FL = 0.13;

  // ---------- Farbe und Kleinteile ----------
  const rgb = (c) => (Array.isArray(c) ? c : [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  const mix = (a, b, t) => ((a = rgb(a)), (b = rgb(b)), a.map((x, i) => x + (b[i] - x) * t));
  const pick = (s, l) => l[(s.rnd() * l.length) | 0];
  /** Farbe setzen: "#rrggbb", [r, g, b] oder Zahl 0..1 = Spielerfarbe. v = Streuung je Fläche, m = Werkstoff. */
  const ink = (s, c, v = 0, m) => {
    const k = 1 + (s.rnd() - 0.5) * 2 * v;
    return typeof c == "number" ? s.team(Math.min(1, c * k)) : s.col(rgb(c).map((x) => Math.min(255, x * k)), m);
  };
  /** Netz fertigstellen. Flächen mit f.o = [Mitte, Stauchung] (Laub) werden wie ein Ellipsoid beleuchtet statt kantig, innen nur mäßig dunkel. */
  const part = (s, o = {}) => {
    const mesh = s.done({ ground: 0, ...o });
    if (s.soft) {
      const N = new Int8Array(mesh.data),
        P = new Float32Array(mesh.data),
        B = Shape.SIZE,
        W = B / 4;
      let v = 0;
      for (const f of s.faces) {
        const [a, b, c] = f.p,
          u = a.map((x, i) => b[i] - x),
          w = a.map((x, i) => c[i] - x);
        if (Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) < 1e-9) continue; // lässt done() aus
        for (let k = 0; k < 3; k++, v++) {
          if (!f.o) continue;
          const d = [P[v * W] - f.o[0], (P[v * W + 1] - f.o[1]) / f.o[3] ** 2, P[v * W + 2] - f.o[2]],
            l = Math.hypot(...d) || 1;
          d.forEach((x, i) => (N[v * B + 12 + i] = (x / l) * 126));
          N[v * B + 15] = Math.max(N[v * B + 15], 82);
        }
      }
    }
    return { mesh };
  };
  /** Punkt in Modellkoordinaten, also nach move/turn. */
  const spot = (s, p) => (s.tri(p, p, p), s.faces.pop().p[0]);

  /** Wand i eines Kastens (0 Süd, 1 Ost, 2 Nord, 3 West): f(Breite, i) mit x entlang der Wand, y hoch, z nach außen. */
  const wall = (s, x, z, w, d, i, f) => {
    s.push()
      .move(x, 0, z)
      .turn("y", (-i * Math.PI) / 2)
      .move(0, 0, i % 2 ? w / 2 : d / 2);
    f(i % 2 ? d : w, i);
    s.pop();
  };
  const walls = (s, x, z, w, d, f) => s.rep(4, (i) => wall(s, x, z, w, d, i, f));
  // Bausteine im Wandsystem: x Mitte, y Unterkante
  const quad = (s, x, y, w, h, z = 0.004) =>
    s.plate([[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z]], [0, 0, 1]);
  /** Leiste auf der Wand (ohne Rückseite), t dick. */
  const bar = (s, x, y, w, h, t = 0.012, z = 0) => {
    const a = x - w / 2,
      b = x + w / 2,
      c = y + h,
      e = z + t;
    quad(s, x, y, w, h, e);
    s.plate([[a, c, z], [b, c, z], [b, c, e], [a, c, e]], [0, 1, 0]);
    s.plate([[a, y, z], [b, y, z], [b, y, e], [a, y, e]], [0, -1, 0]);
    s.plate([[a, y, z], [a, c, z], [a, c, e], [a, y, e]], [-1, 0, 0]);
    return s.plate([[b, y, z], [b, c, z], [b, c, e], [b, y, e]], [1, 0, 0]);
  };
  /** Bogenfläche (Tor, Fenster) mit runder Oberkante. */
  const arch = (s, x, y, w, h, z = 0.004, n = 5) =>
    s.plate(
      [
        [x - w / 2, y, z],
        [x + w / 2, y, z],
        ...Array.from({ length: n + 1 }, (_, i) => {
          const a = (i / n) * Math.PI;
          return [x + (Math.cos(a) * w) / 2, y + h - w / 2 + (Math.sin(a) * w) / 2, z];
        }),
      ],
      [0, 0, 1],
    );
  /** Schräger Strich auf der Wand von (x0, y0) nach (x1, y1). */
  const line = (s, x0, y0, x1, y1, w, z = 0.005) => {
    const l = Math.hypot(x1 - x0, y1 - y0) || 1,
      u = ((y1 - y0) / l) * (w / 2),
      v = ((x1 - x0) / l) * (w / 2);
    return s.plate([[x0 - u, y0 + v, z], [x0 + u, y0 - v, z], [x1 + u, y1 - v, z], [x1 - u, y1 + v, z]], [0, 0, 1]);
  };
  /** Stab von a nach b, n-kantig, ohne Deckel. */
  const beam = (s, a, b, r = 0.01, n = 4) => s.tube([a, b], r, n, { cap: false });
  /** Kasten mit Vertiefung oben: Brüstung, Trog, Becken. t = Wandstärke, k = Tiefe, top = Verjüngung. */
  const tub = (s, x, y, z, w, h, d, t, k, floor, top = 1) => {
    const R = (a, b, y) => [[x - a, y, z - b], [x + a, y, z - b], [x + a, y, z + b], [x - a, y, z + b]],
      A = R(w / 2, d / 2, y),
      B = R((w / 2) * top, (d / 2) * top, y + h),
      C = R((w / 2) * top - t, (d / 2) * top - t, y + h),
      D = R((w / 2) * top - t, (d / 2) * top - t, y + h - k),
      O = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]];
    O.forEach((o, i) => {
      const j = (i + 1) % 4;
      s.plate([A[i], A[j], B[j], B[i]], o)
        .plate([B[i], B[j], C[j], C[i]], [0, 1, 0])
        .plate([C[i], C[j], D[j], D[i]], o.map((v) => -v));
    });
    if (floor) ink(s, floor);
    return s.plate(D, [0, 1, 0]);
  };
  /** Mast mit Knauf. */
  const mast = (s, x, z, h, y = 0, c = "#cfc8b4") => {
    s.col(c).cyl(x, y, z, 0.013, h - y, 5, { r2: 0.008, cap: false });
    return s.col("#d8a54a", "metal").ball(x, h, z, 0.018, 5);
  };
  /**
   * Wehende Fahne: Ecke oben am Mast bei (x, y, z), l lang, h hoch.
   * art 0: Mittelstreifen, 1: Kreis und Welle (Meridian), 2: Raute und Zahnrad (Cinder).
   */
  const flag = (x, y, z, l = 0.44, h = 0.26, art = 0) => {
    const s = Shape.make(),
      n = 7,
      tone = (v) => s.col([v * 255, 0, 0], "flag");
    for (const g of [1, -1]) {
      // Zum freien Ende hin liegt das Tuch schräg im Wind: Die Schauseite sieht zum Himmel und nicht genau in die Sonnenbahn
      const pt = (x, y, e) => [x, y, e * g - ((0.55 * x) / l) * (h + y)];
      // Fläche in Spalten zerlegt, damit sie sich mitbiegt; A..B in Anteilen der Höhe (0 oben)
      const field = (x0, x1, A, B, e, v) => {
          tone(v);
          const k = Math.max(1, Math.round(((x1 - x0) / l) * n)),
            at = (i, f) => pt(x0 + ((x1 - x0) * i) / k, -h * (f.call ? f(x0 + ((x1 - x0) * i) / k) : f), e);
          for (let i = 0; i < k; i++) s.plate([at(i, A), at(i + 1, A), at(i + 1, B), at(i, B)], [0, 0, g]);
        },
        cx = l * 0.42,
        r = h * 0.33,
        blob = (n, f, v, e) => {
          tone(v);
          const P = cyc(n, (a, i) => pt(cx + Math.sin(a) * f(i) * r, -h / 2 + Math.cos(a) * f(i) * r, e));
          P.forEach((p, i) => s.plate([pt(cx, -h / 2, e), p, P[(i + 1) % n]], [0, 0, g]));
        },
        wave = (k) => (x) => k + Math.sin(((x - cx) / r) * 5) * 0.05;
      if (!art) field(0, l, 0, 0.34, 0, 0.3), field(0, l, 0.34, 0.66, 0, 1), field(0, l, 0.66, 1, 0, 0.3);
      else field(0, l, 0, 0.88, 0, 0.25), field(0, l, 0.88, 1, 0, 1);
      if (art == 1) blob(14, () => 1, 1, 0.006), field(cx - r * 0.96, cx + r * 0.96, wave(0.5), wave(0.62), 0.01, 0.1);
      if (art == 2) blob(4, () => 1.42, 1, 0.006), blob(12, (i) => (i % 2 ? 0.8 : 0.58), 0.1, 0.009), blob(4, () => 0.28, 1, 0.012);
    }
    const mesh = s.done({ ao: 0 }),
      N = new Int8Array(mesh.data);
    // Tuch lässt Licht durch: Normalen zum Himmel gekippt, sonst wäre die Fahne im Streiflicht fast schwarz
    for (let i = 12; i < N.length; i += Shape.SIZE) N[i] = 0, (N[i + 1] = 108), (N[i + 2] = Math.sign(N[i + 2]) * 66);
    return { id: "flag", mesh, at: [x, y, z] };
  };
  /** Mast mit Fahne ab Höhe o.y, dann fertig. o: { y, l, h, art, parts, lights, ray, sea: steht im Wasser } */
  const hoist = (s, x, z, h, o = {}) => {
    mast(s, x, z, h, o.y);
    // Flächen, die ganz im Boden liegen, sieht niemand
    if (!o.sea) s.faces.splice(0, 1e6, ...s.faces.filter((f) => f.p.some((q) => q[1] > 0.002)));
    return { parts: [part(s), flag(x + 0.008, h - 0.02, z, o.l, o.h, o.art), ...(o.parts || [])], smoke: s.smoke || [], lights: o.lights, ray: o.ray };
  };
  /** Straßenlaterne. */
  const lantern = (s, x, z, h = 0.2) => {
    s.col("#3b4144", "metal").cyl(x, 0, z, 0.008, h, 4, { cap: false });
    s.box(x, h + 0.026, z, 0.034, 0.008, 0.034);
    return s.col("#b08a4a", "lamp").box(x, h, z, 0.024, 0.026, 0.024);
  };
  const barrel = (s, x, z, c = "#6d4a30", y = 0) => ink(s, c, 0.1).cyl(x, y, z, 0.024, 0.03, 7, { r2: 0.028, cap: false }).cyl(x, y + 0.03, z, 0.028, 0.03, 7, { r2: 0.024 });
  const crate = (s, x, z, k = 0.05, c = "#a07f4e", y = 0) => ink(s, c, 0.12).box(x, y, z, k, k * 0.85, k);

  // ---------- Dächer ----------
  /**
   * Satteldach über w × d mit First entlang z: Traufe y, Firsthöhe r. Reihen mit kleiner Stufe, Ortgang in eigener Farbe.
   * o: { n: Reihen, o: Überstand, th: Dicke, end: Farbe der Stirnseiten, from: Beginn auf der Schräge (Schnee), up: Abstand }
   */
  const gable = (s, w, d, y, r, c, { n = 3, o = 0.03, th = 0.022, st = 0.008, end, from = 0, up = 0 } = {}) => {
    const hw = w / 2,
      l = Math.hypot(hw, r),
      nx = r / l,
      ny = hw / l,
      hz = d / 2 + o,
      ex = hw + o,
      k = r / hw;
    for (const g of [1, -1]) {
      const P = (t, q, z) => (t > 0.999 ? [0, y + r + (q + up) / ny, z] : [g * (ex * (1 - t) + nx * (q + up)), y + r - k * ex * (1 - t) + ny * (q + up), z]);
      for (let i = 0; i < n; i++) {
        const a = from + ((1 - from) * i) / n,
          b = from + ((1 - from) * (i + 1)) / n;
        ink(s, c, 0.09);
        s.plate([P(a, th + st, -hz), P(a, th + st, hz), P(b, th, hz), P(b, th, -hz)], [g * nx, ny, 0]);
        s.plate([P(a, i ? th : 0, -hz), P(a, i ? th : 0, hz), P(a, th + st, hz), P(a, th + st, -hz)], [g * ny, -nx, 0]);
        if (end) ink(s, end);
        for (const e of [-1, 1]) s.plate([P(a, 0, e * hz), P(b, 0, e * hz), P(b, th, e * hz), P(a, th + st, e * hz)], [0, 0, e]);
      }
      s.plate([P(from, 0, -hz), P(from, 0, hz), P(1, 0, hz), P(1, 0, -hz)], [-g * nx, -ny, 0]);
    }
    return s;
  };
  /** Walm-, Zelt- oder Mansarddach: unten w × d plus Überstand o, oben tw × td, Kurve p > 1 schwingt aus. */
  const hip = (s, x, z, w, d, y, r, c, { n = 2, o = 0.03, tw = Math.max(0, w - d), td = Math.max(0, d - w), th = 0.018, st = 0.008, p = 1 } = {}) => {
    const R = (t, q, h) => {
        const a = ((w / 2 + o) * (1 - t) + (tw / 2) * t) + q,
          b = ((d / 2 + o) * (1 - t) + (td / 2) * t) + q,
          v = y + r * t ** p + h;
        return [[x - a, v, z - b], [x + a, v, z - b], [x + a, v, z + b], [x - a, v, z + b]];
      },
      O = [[0, 0.4, -1], [1, 0.4, 0], [0, 0.4, 1], [-1, 0.4, 0]];
    for (let i = 0; i < n; i++) {
      const A = R(i / n, 0, i ? th : 0),
        B = R(i / n, st, th),
        C = R((i + 1) / n, 0, th);
      O.forEach((out, k) => {
        const m = (k + 1) % 4;
        ink(s, c, 0.09);
        s.plate([B[k], B[m], C[m], C[k]], out).plate([A[k], A[m], B[m], B[k]], [out[0], -0.2, out[2]]);
      });
      if (i == n - 1 && tw * td) s.plate(C, [0, 1, 0]);
      if (!i) s.plate(A, [0, -1, 0]);
    }
    return s;
  };
  /** Palmdach: drei überlappende Lagen mit ausgefranstem Rand über w × d. */
  const thatch = (s, x, z, w, d, y, r, c, o = 0.035) => {
    const rx = Math.max(0, w - d) / 2,
      rz = Math.max(0, d - w) / 2,
      m = 12,
      R = (t, rag) =>
        Array.from({ length: m }, (_, i) => {
          const u = ((i + 0.5) / m) * TAU,
            cu = Math.cos(u),
            su = Math.sin(u),
            k = 0.45 + 0.55 / Math.max(Math.abs(cu), Math.abs(su)), // zwischen Kreis und Rechteck
            q = (1 - t) * (rag ? 1 + (i % 2 ? 0.025 : -0.025) + (s.rnd() - 0.5) * 0.04 : 0.97) + 0.02;
          return [
            x + cu * k * (w / 2 + o - rx) * q + Math.max(-1, Math.min(1, cu * 1.6)) * rx,
            y + r * t ** 0.92 + (rag ? (i % 2 ? -0.016 : 0) : 0.012),
            z + su * k * (d / 2 + o - rz) * q + Math.max(-1, Math.min(1, su * 1.6)) * rz,
          ];
        });
    for (const [a, b] of [[0, 0.46], [0.36, 0.78], [0.68, 1]]) {
      const A = R(a, 1),
        B = R(b);
      A.forEach((p, i) => {
        const j = (i + 1) % m,
          u = ((i + 1) / m) * TAU;
        ink(s, c, 0.13);
        s.plate([p, A[j], B[j], B[i]], [Math.cos(u), 0.6, Math.sin(u)]);
      });
      if (!a) {
        ink(s, typeof c == "number" ? 0.1 : mix(c, "#000000", 0.55));
        s.plate(A.map((p) => [p[0], y + 0.003, p[2]]), [0, -1, 0]);
      } else if (b == 1) s.plate(B, [0, 1, 0]);
    }
    return s;
  };
  /** Kuppel mit Knauf. */
  const dome = (s, x, y, z, r, c, sy = 1, top = "#d8a54a") => {
    ink(s, c).ball(x, y, z, r, 10, { half: 1, sy });
    if (top) s.col(top, "metal").cyl(x, y + r * sy - 0.004, z, 0.008, 0.05, 4, { r2: 0.002, cap: false }).ball(x, y + r * sy + 0.016, z, 0.013, 5);
    return s;
  };
  /** Gebauschtes Tuch zwischen vier Ecken (beidseitig), Streifen in zwei Farben. */
  const sail = (s, P, c, c2, n = 4, sag = 0.03) => {
    const at = (u, v) => {
      const k = [0, 1, 2].map((i) => (P[0][i] * (1 - u) + P[1][i] * u) * (1 - v) + (P[3][i] * (1 - u) + P[2][i] * u) * v);
      k[1] -= sag * 4 * u * (1 - u) * (0.4 + 2.4 * v * (1 - v));
      return k;
    };
    for (let i = 0; i < n; i++)
      for (const [v0, v1] of [[0, 0.5], [0.5, 1]]) {
        ink(s, i % 2 && c2 != null ? c2 : c, 0.05);
        s.plate([at(i / n, v0), at((i + 1) / n, v0), at((i + 1) / n, v1), at(i / n, v1)], [0, 1, 0], 1);
      }
    return s;
  };
  /** Markise im Wandsystem: Streifen in Spielerfarbe und Tuchweiß, gezackter Rand. */
  const awning = (s, x, y, w, t = 0.07, c = 0.6, c2 = "#efe6d2") => {
    const n = Math.max(3, Math.round(w / 0.035));
    for (let i = 0; i < n; i++) {
      const a = x - w / 2 + (w * i) / n,
        b = a + w / n;
      ink(s, i % 2 ? c2 : c);
      s.plate([[a, y, 0.004], [b, y, 0.004], [b, y - t * 0.55, t], [a, y - t * 0.55, t]], [0, 1, 0.5], 1);
      s.plate([[a, y - t * 0.55, t], [b, y - t * 0.55, t], [(a + b) / 2, y - t * 0.55 - 0.022, t]], [0, 0, 1], 1);
    }
    return s;
  };

  // ---------- Bausteine der Natur ----------
  /** Baukasten: Fasen von Kästen werden weich schattiert, einzelne Platten und Dreiecke bleiben kantig. */
  const make = (seed = 7) => {
    const s = Shape.make(seed).cyl(0, 0, 0, 1e-6, 1e-6, 3, { cap: false });
    for (const k of ["plate", "tri"]) {
      const f = s[k];
      s[k] = (...a) => {
        const n = s.faces.length;
        f(...a);
        for (let i = n; i < s.faces.length; i++) s.faces[i].g = 0;
        return s;
      };
    }
    return s;
  };
  const DARK = "#1d3a2c",
    LIGHT = "#d9dc7c";
  const cyc = (n, f, a0 = 0) => Array.from({ length: n }, (_, i) => f(a0 + (i / n) * TAU, i));
  /** Laub je Fläche einfärben: oben hell und warm, unten dunkel und kühl; h = -1 … 1. */
  const leafy = (s, c, h) => ink(s, h > 0 ? mix(c, LIGHT, h * 0.24) : mix(c, DARK, -h * 0.45), 0.08, "leaf");
  /**
   * Laubkrone aus Ballen B = [[x, y, z, r, Farbe, Stauchung], …]: weich schattierte Kerne, darauf Blattbüschel,
   * nur wo man sie sieht und mit Abstand zueinander, so dass der Umriss ausfranst. q: Zahl der Büschel;
   * ohne Angabe so viele, bis der ganze Baum 149 Dreiecke hat.
   */
  const crown = (s, B, q, { n = 4, size = 0.56, rough = 0.3 } = {}) => {
    const hid = (p, i, k) => B.some(([x, y, z, r, , sy = 0.8], j) => j != i && Math.hypot(p[0] - x, (p[1] - y) / sy, p[2] - z) < r * k),
      A = B.reduce((a, b) => a + b[3] ** 2, 0),
      L = [];
    s.soft = 1;
    const tufts = B.map(([x, y, z, r, c, sy = 0.8], i) => {
      const o = [...spot(s, [x, y, z]), sy],
        P = (a, e, m) => [x + Math.cos(a) * Math.cos(e) * r * m, y + Math.sin(e) * r * sy * m, z + Math.sin(a) * Math.cos(e) * r * m],
        k = () => 1 + (s.rnd() - 0.5) * rough,
        put = (l, d, v) => {
          const h = (l[0][1] + l[1][1] + l[2][1]) / 3 - y;
          leafy(s, c, Math.max(-1, Math.min(1, (h / (r * sy)) * 1.1 + v)));
          s.tri(...l, d);
          s.faces.at(-1).o = o;
        },
        a0 = s.rnd() * 6,
        T = P(a0, 1.4, 0.94),
        D = P(a0, -1.3, 0.9),
        U = cyc(n, (a) => P(a, 0.5, k() * 0.96), a0),
        W = cyc(n, (a) => P(a, -0.42, k() * 0.96), a0 + Math.PI / n);
      U.forEach((u, j) => {
        const g = (j + 1) % n;
        for (const l of [[T, u, U[g]], [u, U[g], W[j]], [W[j], W[g], U[g]], [W[j], W[g], D]])
          if (!l.every((p) => hid(p, i, 0.95))) put(l, [0, 1, 2].map((v) => l[0][v] + l[1][v] + l[2][v] - 3 * [x, y, z][v]), -0.4);
      });
      return () => {
        // unter acht Würfen der freieste Platz
        let best = -1,
          d;
        for (let j = 0; j < 8; j++) {
          const e = Math.asin(s.rnd() * 1.4 - 0.42),
            a = s.rnd() * TAU,
            p = P(a, e, 1);
          if (hid(p, i, 1.02)) continue;
          const f = L.reduce((v, u) => Math.min(v, Math.hypot(p[0] - u[0], p[1] - u[1], p[2] - u[2])), 9);
          if (f > best) (best = f), (d = [a, e, p]);
        }
        if (!d) return;
        L.push(d[2]);
        const [a, e] = d,
          O = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], // nach außen
          f = (s.rnd() - 0.5) * 2.6, // hängt, seitlich verdreht
          E = [-Math.sin(a), 0, Math.cos(a)],
          V = [O[1] * E[2], O[2] * E[0] - O[0] * E[2], -O[1] * E[0]],
          t = E.map((v, j) => v * Math.sin(f) + V[j] * Math.cos(f) * (V[1] > 0 ? -1 : 1)),
          w = E.map((v, j) => v * Math.cos(f) - V[j] * Math.sin(f) * (V[1] > 0 ? -1 : 1)),
          g = r * size * (0.8 + s.rnd() * 0.45),
          at = (u, v, h) => [0, 1, 2].map((j) => [x, y, z][j] + (O[j] * r * 0.9 + t[j] * u * g + w[j] * v * g + O[j] * h * g) * (j == 1 ? sy : 1));
        put([at(-0.4, 0.46, 0), at(-0.4, -0.46, 0), at(0.75, 0, 0.5)], O, 0.2 + (s.rnd() - 0.5) * 0.7);
      };
    });
    const all = q ?? 149 - s.faces.filter((f) => f.p[0] != f.p[1]).length;
    let sum = 0,
      k = 0;
    B.forEach(([, , , r], i) => {
      for (sum += (all * r * r) / A; k < Math.round(sum); k++) tufts[i]();
    });
    return s;
  };
  /** Einzelner Ballen, z. B. ein Busch. */
  const puff = (s, x, y, z, r, c, { sy, n, q = 5, rough } = {}) => crown(s, [[x, y, z, r, c, sy]], q, { n, rough });
  /** Nadelkranz: gezackter Kegel; snow = Schneefarbe mit unregelmäßiger Grenze, low: auch die Unterseite. */
  const skirt = (s, x, y, z, r, h, c, n = 8, snow, low = 1) => {
    const R = cyc(n, (a, i) => [x + Math.cos(a) * r * (i % 2 ? 0.7 : 1) * (0.92 + s.rnd() * 0.16), y + (i % 2 ? h * 0.13 : -h * 0.06), z + Math.sin(a) * r * (i % 2 ? 0.7 : 1)], s.rnd() * 6),
      E = R.map(() => 0.22 + s.rnd() * 0.42), // Schneegrenze je Zacke
      T = [x, y + h, z],
      m = (p, t) => p.map((v, i) => v + (T[i] - v) * t),
      k0 = s.faces.length,
      o = [...spot(s, [x, y + h * 0.1, z]), 1.5];
    s.soft = 1;
    R.forEach((p, i) => {
      const q = R[(i + 1) % n],
        O = [(p[0] + q[0]) / 2 - x, r * 0.5, (p[2] + q[2]) / 2 - z];
      leafy(s, c, i % 2 ? 0.05 : 0.4);
      if (snow) {
        const u = E[i],
          v = E[(i + 1) % n];
        s.plate([p, q, m(q, v), m(p, u)], O);
        s.col(snow, "leaf").tri(m(p, u), m(q, v), T, O);
      } else s.tri(p, q, T, O);
      if (low) leafy(s, c, -0.9).tri(p, q, [x, y + h * 0.3, z], [0, -1, 0]);
    });
    for (const f of s.faces.slice(k0)) f.o = o;
    return s;
  };
  /** Wedel: gebogenes, in der Mitte gefaltetes Blatt aus m Abschnitten vom Punkt p in Richtung a; up = Anstieg, sag = Durchhang. */
  const frond = (s, p, a, l, w, up, sag, c, m = 3, h = 0.3) => {
    const at = (t) => [p[0] + Math.cos(a) * l * t * (1 - 0.12 * t), p[1] + up * l * t - sag * l * t * t, p[2] + Math.sin(a) * l * t * (1 - 0.12 * t)],
      W = (t) => w * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * 0.94) ** 0.75,
      S = (t, g) => {
        const q = at(t),
          k = t > 0.99 || t < 0.01 ? 0.004 : W(t);
        return [q[0] - Math.sin(a) * k * g, q[1] - k * 0.45, q[2] + Math.cos(a) * k * g];
      };
    for (let i = 0; i < m; i++)
      for (const g of [-1, 1]) {
        leafy(s, c, h - (i / m) * 0.35 + g * 0.12);
        s.plate([at(i / m), at((i + 1) / m), S((i + 1) / m, g), S(i / m, g)], [0, 1, 0]);
      }
    return s;
  };
  /** Büschel aus n Halmen. */
  const blades = (s, x, z, n, h, r, c, w = 0.014, y = 0) => {
    for (let i = 0; i < n; i++) {
      const a = s.rnd() * TAU,
        k = s.rnd() * r * 0.45,
        px = x + Math.cos(a) * k,
        pz = z + Math.sin(a) * k,
        g = h * (0.65 + s.rnd() * 0.5),
        t = r * (0.4 + s.rnd() * 0.7);
      leafy(s, c, s.rnd() * 1.1 - 0.35);
      s.tri([px - Math.sin(a) * w, y, pz + Math.cos(a) * w], [px + Math.sin(a) * w, y, pz - Math.cos(a) * w], [px + Math.cos(a) * t, y + g, pz + Math.sin(a) * t], [Math.cos(a), 0.4, Math.sin(a)]);
    }
    return s;
  };
  /**
   * Fels: Kugelnetz, das von zufälligen Ebenen zugeschnitten wird, dadurch flache Bruchflächen.
   * r Radius, h Höhe über dem Boden, o: { n, m: Teilung, k: Zahl der Schnitte, top: Farbe der Oberseiten, cap: ab dieser Höhe auch steilere Flächen,
   *      steep: 0..1 steile Wände, band: Schichten, pk: > 1 spitz, < 1 bauchig, flat: ebene Kuppe }
   */
  const stone = (s, x, z, r, h, c, { n = 8, m = 4, k = 9, top, cap = 1, steep = 0.3, band, pk = 1, flat, y = 0, mat } = {}) => {
    const C = cyc(k, (a, i) => {
        const e = i % 3 == 2 ? 0.75 + s.rnd() * 0.5 : (s.rnd() - 0.25) * (1 - steep) * 0.9,
          b = a * 2 + s.rnd();
        return [Math.cos(b) * Math.cos(e), Math.sin(e), Math.sin(b) * Math.cos(e), 0.72 + s.rnd() * 0.28];
      }),
      ring = (e) =>
        cyc(n, (a) => {
          const w = Math.cos(e) ** pk * (1 + (s.rnd() - 0.5) * 0.14),
            d = [Math.cos(a) * w, Math.sin(e), Math.sin(a) * w];
          let q = flat ? Math.min(1.12, flat / Math.max(0.01, d[1])) : 1.12;
          for (const [i, j, l, D] of C) {
            const t = d[0] * i + d[1] * j + d[2] * l;
            if (t > 0.05) q = Math.min(q, D / t);
          }
          return [x + d[0] * q * r, y + d[1] * q * h, z + d[2] * q * r];
        }),
      R = Array.from({ length: m + 1 }, (_, j) => ring(-0.22 + (j / m) * 1.79)),
      hi = h / Math.max(...R.flat().map((p) => p[1] - y)), // Gipfel genau bei h
      put = (l) => {
        const u = [0, 1, 2].map((i) => l[1][i] - l[0][i]),
          v = [0, 1, 2].map((i) => l[2][i] - l[0][i]),
          w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
          q = Math.abs(w[1]) / (Math.hypot(...w) || 1),
          e = l.reduce((a, p) => a + p[1], 0) / l.length - y;
        ink(s, top && ((q > 0.62 && e > h * 0.25) || (q > 0.3 && e > h * cap)) ? top : band ? mix(c, band, ((e / h) * 5) % 2 < 1 ? 0.12 : 0.75) : mix(c, "#1c1a1c", 0.28 * (1 - e / h)), 0.07, mat);
        s.tri(...l.slice(0, 3), [l[0][0] + l[1][0] + l[2][0] - 3 * x, e * 3, l[0][2] + l[1][2] + l[2][2] - 3 * z]);
      };
    for (const p of R.flat()) p[1] = y + (p[1] - y) * hi;
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) {
        const g = (i + 1) % n;
        put([R[j][i], R[j][g], R[j + 1][g]]);
        put([R[j][i], R[j + 1][g], R[j + 1][i]]);
      }
    return s;
  };

  // ---------- Bauweisen und Haus ----------
  // top: Dachform, pitch: Firsthöhe je Hausbreite, lit: Anteil Fenster, die nachts leuchten
  const STY = {
    temperate: {
      top: "gable", pitch: 0.52, lit: 0.6,
      wall: ["#e2d5b8", "#a8705a", "#d2b27c", "#e9e0cb", "#9c6552", "#aeb6a2"],
      roof: ["#7f4b3b", "#734539", "#8a573f", "#6a4644"],
      trim: "#f3ecdb", wood: "#574234", stone: "#9a9488", pave: "#a39b8c", slate: "#5b666e", brick: "#96604c",
      door: ["#3f6275", "#6d3a2c", "#4a6a4c"], shut: ["#4a6b52", "#41627a", 0, 0], lamp: "#a08048", glass: "#4b626f", leaf: "#4a6a33",
    },
    tropic: {
      top: "thatch", pitch: 0.55, lit: 0.55,
      wall: ["#6fa89c", "#cf8f78", "#dcc07c", "#efe8d8", "#9cc0ae", "#cf9f98"],
      roof: ["#8d7a54", "#806f4c", "#98855c"],
      trim: "#f6f0e0", wood: "#7a573a", stone: "#a89f88", pave: "#c9b48a", slate: "#8a5a4a", brick: "#b98a68",
      door: ["#8a4a34", "#2f6d74", "#e8dcc0"], shut: ["#2f7d80", "#c9563f", "#f0e4c4"], lamp: "#a8854a", glass: "#46666a", leaf: "#3f7434",
    },
    desert: {
      top: "flat", pitch: 0, lit: 0.5,
      wall: ["#d3b083", "#c59e72", "#dfc79f", "#ece1c8", "#cba67c"],
      roof: ["#bf9d72", "#d0b68c"],
      trim: "#f1e4c6", wood: "#6d4c32", stone: "#b58f62", pave: "#cfae7c", slate: "#4f8688", brick: "#b08a62",
      door: ["#2c7f86", "#6b452e", "#3f6f9a"], shut: [0, 0, "#2f868c"], lamp: "#a57c42", glass: "#4e4a44", leaf: "#667a3c",
    },
    arctic: {
      top: "gable", pitch: 0.78, lit: 0.9,
      wall: ["#74463d", "#5d4a3d", "#4d5c69", "#684239", "#9a7d4c"],
      roof: ["#434c55", "#4c5057", "#554340"],
      trim: "#efeee8", wood: "#4a372a", stone: "#7f858a", pave: "#aab3ba", slate: "#4b5a68", brick: "#7d4a3e",
      door: ["#c9973f", "#3f5f6d", "#e6e2d6"], shut: [0], lamp: "#c08a3c", glass: "#56707e", leaf: "#3f5f4c", snow: "#eef3f7",
    },
    volcanic: {
      top: "hip", pitch: 0.42, lit: 0.8,
      wall: ["#4a474b", "#3f3d42", "#565054"],
      roof: ["#86583f", "#587f73", "#7a4f3a", "#668a7d"],
      trim: "#c4b496", wood: "#4a3830", stone: "#6d6864", pave: "#5d595a", slate: "#587f73", brick: "#5a4c4a",
      door: ["#b0683a", "#7d3a2c"], shut: [0], lamp: "#c07f38", glass: "#4a5a60", leaf: "#7a4a34",
    },
  };
  /** Fenster: Rahmen, Scheibe mit Sprosse, bei b.arch mit Bogen. Ein Teil leuchtet nachts. */
  const win = (s, b, x, y, w = 0.05, h = 0.064) => {
    const on = s.rnd() < b.lit,
      f = b.top == "flat" || b.top == "hip" ? arch : quad;
    ink(s, b.trim, 0.04);
    f(s, x, y - 0.008, w + 0.018, h + 0.017, 0.004, 3);
    on ? ink(s, b.lamp, 0.14, "lamp") : ink(s, b.glass, 0.1, "glass");
    if (f == quad && w > 0.04) quad(s, x - w * 0.27, y, w * 0.46, h, 0.007), quad(s, x + w * 0.27, y, w * 0.46, h, 0.007);
    else f(s, x, y, w, h, 0.007, 3);
  };
  /** Hohes Bogenfenster (Kirche, Halle), immer erleuchtet. */
  const tall = (s, b, x, y, h, w = 0.042) => {
    ink(s, b.trim);
    arch(s, x, y - 0.008, w + 0.02, h + 0.018, 0.004, 4);
    ink(s, b.lamp, 0.1, "lamp");
    arch(s, x, y, w, h, 0.007, 4);
  };
  const door = (s, b, x, w = 0.05, h = 0.09, c = pick(s, b.door)) => {
    ink(s, b.trim);
    bar(s, x, 0, w + 0.022, h + 0.012, 0.007);
    ink(s, c);
    quad(s, x, 0.004, w, h - 0.004, 0.009);
    ink(s, b.stone, 0.05);
    bar(s, x, -0.03, w + 0.05, 0.044, 0.036);
    ink(s, b.wood);
    bar(s, x, h + 0.012, w + 0.05, 0.01, 0.034);
  };
  /** Schaufenster mit Markise in Spielerfarbe. */
  const shop = (s, b, x, w, c = 0.62) => {
    ink(s, b.wood);
    bar(s, x, 0.012, w, 0.1, 0.006);
    ink(s, b.lamp, 0.05, "lamp");
    quad(s, x, 0.036, w - 0.016, 0.066, 0.009);
    awning(s, x, 0.132, w + 0.02, 0.075, c);
  };
  const chim = (s, b, x, z, y, h, t = 0.05) => {
    ink(s, b.brick, 0.06).box(x, y, z, t, h, t);
    ink(s, b.stone).box(x, y + h, z, t + 0.014, 0.012, t + 0.014);
    s.col("#2a2522").box(x, y + h + 0.012, z, t * 0.5, 0.018, t * 0.5);
    if (b.snow) s.col(b.snow).box(x, y + h + 0.012, z, t + 0.008, 0.01, t + 0.008);
    return s.faces.at(-1).p[0].map((v) => +v.toFixed(3)); // Mündung in Modellkoordinaten
  };
  /** Schneelage auf beiden Dachseiten eines Satteldachs mit welliger Unterkante. */
  const snowcap = (s, w, d, y, r, c, from = 0.4, o = 0.03) => {
    const hw = w / 2,
      l = Math.hypot(hw, r),
      nx = r / l,
      ny = hw / l,
      hz = d / 2 + o + 0.004,
      m = 4;
    for (const g of [1, -1]) {
      const P = (t, q, z) => (t > 0.999 ? [0, y + r + q / ny, z] : [g * ((hw + o) * (1 - t) + nx * q), y + r - (r / hw) * (hw + o) * (1 - t) + ny * q, z]),
        T = Array.from({ length: m + 1 }, (_, i) => [from + s.rnd() * 0.26, -hz + (2 * hz * i) / m]);
      ink(s, c, 0.02);
      for (let i = 0; i < m; i++) {
        const [a, u] = T[i],
          [e, v] = T[i + 1];
        s.plate([P(a, 0.046, u), P(e, 0.046, v), P(1, 0.046, v), P(1, 0.046, u)], [g * nx, ny, 0]);
        s.plate([P(a, 0.02, u), P(e, 0.02, v), P(e, 0.046, v), P(a, 0.046, u)], [g * ny, -nx, 0]);
      }
      for (const e of [0, m]) s.plate([P(T[e][0], 0.02, T[e][1]), P(1, 0.02, T[e][1]), P(1, 0.046, T[e][1]), P(T[e][0], 0.046, T[e][1])], [0, 0, e ? 1 : -1]);
    }
    return s;
  };
  /** In den Tropen tragen Häuser ab drei Stockwerken Blech statt Palmstroh. */
  const tin = (b, n) => (b.top == "thatch" && n > 2 ? { ...b, top: "gable", roof: ["#8a5a4a", "#6b7d78", "#96704a"] } : b);
  /** Höhe des Fußbodens: Pfahlbau, Schneesockel, Schwelle. */
  const foot = (b) => (b.top == "thatch" ? 0.045 : b.snow ? 0.04 : 0.02);
  /**
   * Haus in der Bauweise b: Mitte x/z, w breit (x), d tief (z), n Stockwerke. o:
   *   ew: First von West nach Ost · c: Wandfarbe · roof: Dachfarbe (Zahl = Spielerfarbe) · r: Firsthöhe · y: Fuß
   *   door: Seite der Tür (0 Süd, 1 Ost …, -1 keine) · shop: Laden statt Tür · tim: Fachwerk · ch: Schornstein
   *   gem: Gauben nach Süden · skip: Wände ohne Fenster · dome: Kuppel · up: Aufbau auf dem Flachdach
   */
  const house = (s, b, x, z, w, d, n, o = {}) => {
    b = tin(b, n);
    const { ew, c = pick(s, b.wall), roof = pick(s, b.roof), skip = [], tim } = o,
      gab = b.top == "gable",
      thin = b.top == "thatch",
      flat = b.top == "flat",
      y0 = foot(b);
    s.push().move(x, o.y || 0, z);
    if (ew) {
      s.turn("y", -Math.PI / 2);
      [w, d] = [d, w];
    }
    const H = y0 + n * FL,
      side = (i) => (i < 0 ? -1 : ew ? (i + 3) % 4 : i),
      S = side(0),
      D = side(o.door ?? 0),
      r = o.r || b.pitch * w;
    // Sockel oder Pfähle mit Veranda
    if (thin) {
      ink(s, b.wood, 0.1).box(0, y0 - 0.016, 0, w + 0.09, 0.016, d + 0.09);
      for (const i of [-1, 1])
        for (const j of [-1, 1]) {
          s.box(i * (w / 2 + 0.03), -0.05, j * (d / 2 + 0.03), 0.016, y0 + 0.05, 0.016);
          s.box(i * (w / 2 + 0.014), y0, j * (d / 2 + 0.03), 0.012, H - y0 + 0.02, 0.012);
        }
    } else ink(s, b.stone, 0.06).box(0, -0.05, 0, w + 0.018, y0 + 0.055, d + 0.018);
    // Baukörper
    ink(s, c, 0.05);
    if (gab) {
      const body = (a, y, e) => s.side([[-a, y], [a, y], [a, H], [0, H + r], [-a, H]], -e, e);
      if (tim) {
        ink(s, b.brick, 0.05).box(0, y0, 0, w, FL, d);
        ink(s, "#ece2c8", 0.04);
        body(w / 2 + 0.01, y0 + FL, d / 2 + 0.01);
      } else body(w / 2, y0, d / 2);
    } else if (flat) tub(s, 0, y0, 0, w, H - y0 + 0.03, d, 0.016, 0.03, mix(c, "#fff2d8", 0.3), 0.965);
    else s.box(0, y0, 0, w, H - y0, d, flat || thin ? {} : { top: [0.97, 0.97] });
    walls(s, 0, 0, w, d, (W, i) => {
      if (skip.includes(ew ? (i + 1) % 4 : i)) return;
      s.push().move(0, y0, tim ? 0.01 : 0);
      const m = Math.max(1, Math.round((W - 0.01) / 0.1)),
        dx = m > 1 ? Math.min(0.12, (W - 0.03) / m) : 0,
        sh = gab && pick(s, b.shut);
      if (i == D && o.shop) shop(s, b, 0, W * 0.8);
      for (let f = 0; f < n; f++)
        for (let k = 0; k < m; k++) {
          const u = (k - (m - 1) / 2) * dx;
          if (!f && i == D && o.shop) continue;
          if (o.tall && !(i == D && k == m >> 1)) f || tall(s, b, u, 0.05, n * FL - 0.075);
          else if (!f && i == D && k == m >> 1) door(s, b, u);
          else {
            win(s, b, u, f * FL + 0.034);
            if (sh && f && !tim) ink(s, sh, 0.05), quad(s, u - 0.043, f * FL + 0.03, 0.022, 0.072), quad(s, u + 0.043, f * FL + 0.03, 0.022, 0.072);
          }
        }
      if (tim) {
        // Fachwerk: Schwelle, Ständer, Streben
        ink(s, b.wood, 0.08);
        for (let f = 1; f <= n; f++) bar(s, 0, f * FL - 0.007, W + 0.02, 0.014, 0.008, -0.002);
        for (let k = 0; k <= m; k++) quad(s, (k - m / 2) * Math.min(dx || W, W / m) * 0.98, FL, 0.012, (n - 1) * FL, 0.005);
        for (const g of [-1, 1]) line(s, g * (W / 2 - 0.004), FL + 0.012, g * (W / 2 - 0.04), 2 * FL - 0.01, 0.01, 0.0045);
      } else if (gab && b.snow) {
        // Bretterwand mit hellen Eckleisten
        ink(s, mix(c, "#000000", 0.3));
        for (let f = 0; f < n; f++) for (const v of [0.016, 0.116]) quad(s, 0, f * FL + v, W, 0.005, 0.002);
        ink(s, b.trim);
        for (const g of [-1, 1]) quad(s, g * (W / 2 - 0.007), 0, 0.014, n * FL, 0.004);
      } else if (gab && i == S) ink(s, b.trim), bar(s, 0, FL - 0.004, W, 0.01, 0.009);
      else if (b.top == "hip") {
        // Eckquader
        ink(s, b.stone, 0.05);
        for (let f = 0; f < n * 2; f++) for (const g of [-1, 1]) quad(s, g * (W / 2 - (f % 2 ? 0.01 : 0.016)), f * FL * 0.5 + 0.004, f % 2 ? 0.02 : 0.032, FL * 0.5 - 0.008, 0.003);
      } else if (flat && i == S) {
        // Balkenköpfe
        ink(s, b.wood, 0.1);
        for (let k = 0; k < 4; k++) bar(s, (k - 1.5) * W * 0.24, n * FL - 0.022, 0.014, 0.014, 0.02, -0.008);
      }
      if (gab && !(i % 2) && r > 0.1 && !o.tall) win(s, b, 0, n * FL + r * 0.16, 0.036, Math.min(0.06, r * 0.4));
      s.pop();
    });
    // Dach
    if (gab) {
      gable(s, w + (tim ? 0.02 : 0), d + (tim ? 0.02 : 0), H, r, roof, { end: b.trim });
      if (b.snow) snowcap(s, w, d, H, r, b.snow, typeof roof == "number" ? 0.6 : 0.4);
      else ink(s, typeof roof == "number" ? roof * 0.6 : mix(roof, "#000000", 0.25)).box(0, H + r + 0.024, 0, 0.026, 0.014, d + 0.062);
    } else if (thin) thatch(s, 0, 0, w + 0.05, d + 0.05, H + 0.012, r * 0.9 + 0.03, roof);
    else if (b.top == "hip") {
      hip(s, 0, 0, w, d, H - 0.002, r * 0.62, roof, { n: 1, o: 0.026, tw: w * 0.62, td: d * 0.62 });
      hip(s, 0, 0, w * 0.62, d * 0.62, H + r * 0.62 + 0.012, r * 0.45, roof, { n: 1, o: 0.012 });
    } else if (o.dome) dome(s, 0, H - 0.002, 0, Math.min(w, d) * 0.4, o.dome, 0.95);
    if (typeof roof == "number" && flat) ink(s, roof), quadTop(s, 0, H + 0.004, 0, w * 0.86, d * 0.86);
    if (o.ch) (s.smoke ||= []).push(chim(s, b, w * 0.24, (o.ch == 1 ? -1 : 1) * d * 0.27, H + r * 0.2, r * 0.8 + 0.04));
    if (o.gem)
      wall(s, 0, 0, w, d, S, (W) => {
        const m = o.gem;
        for (let k = 0; k < m; k++) {
          s.push().move((k - (m - 1) / 2) * (W / m), H + 0.018, -0.052);
          ink(s, c).box(0, 0, 0, 0.066, 0.062, 0.076);
          gable(s, 0.066, 0.08, 0.062, 0.03, roof, { n: 1, o: 0.012, th: 0.012, end: b.trim });
          s.move(0, 0, 0.038);
          win(s, b, 0, 0.012, 0.036, 0.042);
          s.pop();
        }
      });
    return s.pop();
  };
  /** Waagerechte Fläche. */
  const quadTop = (s, x, y, z, w, d) =>
    s.plate([[x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y, z + d / 2], [x - w / 2, y, z + d / 2]], [0, 1, 0]);

  const DEF = {}; // Name -> (s, Landschaft) => Modell
  const SETS = {}; // Landschaft -> Namen der Naturteile

  // ---------- Städte ----------
  const disc = (s, x, y, r, z = 0.006, n = 10) =>
    s.plate(Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * TAU) * r, y + Math.sin((i / n) * TAU) * r, z]), [0, 0, 1]);
  /** Zifferblatt im Wandsystem, leuchtet nachts. */
  const clock = (s, x, y, r, z = 0.004) => {
    s.col("#4a3b2c");
    disc(s, x, y, r + 0.008, z);
    s.col("#d9c79a", "lamp");
    disc(s, x, y, r, z + 0.003);
    s.col("#2a2420");
    line(s, x, y, x, y + r * 0.8, 0.007, z + 0.006);
    line(s, x, y, x + r * 0.5, y - r * 0.3, 0.008, z + 0.006);
  };
  /** Dach der Landschaft über w × d an der Stelle x, z. */
  const cover = (s, b, x, z, w, d, y, r, c) => {
    if (b.top == "thatch") return thatch(s, x, z, w, d, y, r, c);
    if (b.top != "gable") return hip(s, x, z, w, d, y, r, c, { n: 2 });
    s.push().move(x, 0, z);
    if (w > d) s.turn("y", -Math.PI / 2), ([w, d] = [d, w]);
    gable(s, w, d, y, r, c, { end: b.trim });
    if (b.snow) snowcap(s, w, d, y, r, b.snow, 0.6);
    return s.pop();
  };
  /** Marktstand mit gestreiftem Tuch. */
  const FRUIT = ["#b5533c", "#cf9a3a", "#6f8f45", "#8a4a5a", "#d6b45a"];
  const stall = (s, x, z, a = 0, c = 0.62, w = 0.17) =>
    s.at([x, 0, z], () => {
      ink(s, "#7a5a3c", 0.1).box(0, 0, 0.01, w, 0.044, 0.07);
      s.rep(4, (i) => ink(s, pick(s, FRUIT), 0.1).box((i - 1.5) * w * 0.23, 0.044, 0.012, w * 0.18, 0.014, 0.05));
      s.col("#5d4632");
      for (const i of [-1, 1]) for (const [j, h] of [[-0.045, 0.165], [0.055, 0.13]]) s.box((i * w) / 2, 0, j, 0.009, h, 0.009);
      const u = w / 2 + 0.012;
      sail(s, [[-u, 0.172, -0.055], [u, 0.172, -0.055], [u, 0.128, 0.075], [-u, 0.128, 0.075]], c, "#efe6d2", 5, 0);
    }, a);
  /** Kleiner Wagen der sechziger Jahre. */
  const car = (s, x, z, a, c) =>
    s.at([x, 0, z], () => {
      ink(s, c, 0.05).box(0, 0.014, 0, 0.115, 0.026, 0.05, { bev: 0.006 });
      s.col("#40525c", "glass").box(-0.006, 0.04, 0, 0.062, 0.02, 0.042, { top: [0.72, 0.86] });
      ink(s, c).box(-0.006, 0.06, 0, 0.046, 0.004, 0.037);
      s.col("#232323", "dark");
      for (const i of [-0.034, 0.034]) s.box(i, 0, 0, 0.026, 0.024, 0.056);
    }, a);
  /** Turm der Altstadt: Kirchturm, Glockenturm, Rufturm, Stabkirche oder Uhrturm. */
  const steeple = {
    temperate(s, b) {
      ink(s, b.stone).box(0, -0.05, 0, 0.2, 0.09, 0.2);
      ink(s, "#ddd0b4").box(0, 0.04, 0, 0.17, 0.62, 0.17);
      walls(s, 0, 0, 0.17, 0.17, (W, i) => {
        ink(s, b.stone);
        for (const g of [-1, 1]) for (let k = 0; k < 6; k++) quad(s, g * (W / 2 - (k % 2 ? 0.012 : 0.018)), 0.05 + k * 0.1, k % 2 ? 0.024 : 0.036, 0.085, 0.003);
        s.team(0.6);
        bar(s, 0, 0.405, W + 0.012, 0.024, 0.008);
        clock(s, 0, 0.36 - 0.02, 0.042);
        ink(s, b.trim);
        arch(s, 0, 0.455, 0.09, 0.165, 0.004);
        s.col("#3b322b");
        arch(s, 0, 0.462, 0.07, 0.148, 0.007);
        ink(s, b.stone);
        for (const v of [0.48, 0.515, 0.55]) bar(s, 0, v, 0.07, 0.008, 0.012, 0.004);
        if (i) win(s, b, 0, 0.16, 0.036, 0.07);
        else door(s, b, 0, 0.064, 0.115, "#6d3f2c");
      });
      ink(s, b.trim).box(0, 0.65, 0, 0.205, 0.022, 0.205);
      hip(s, 0, 0, 0.17, 0.17, 0.672, 0.07, b.slate, { n: 1, o: 0.012, tw: 0.09, td: 0.09 });
      s.push().turn("y", Math.PI / 8);
      s.rep(8, (i) => {
        const a = (i / 8) * TAU,
          c = ((i + 1) / 8) * TAU;
        ink(s, b.slate, 0.12).tri([Math.cos(a) * 0.07, 0.74, Math.sin(a) * 0.07], [Math.cos(c) * 0.07, 0.74, Math.sin(c) * 0.07], [0, 1.08, 0], [Math.cos(a + 0.4), 0.2, Math.sin(a + 0.4)]);
      });
      s.pop();
      s.col("#d8a54a", "metal").ball(0, 1.085, 0, 0.018, 5).cyl(0, 1.08, 0, 0.005, 0.1, 4);
      s.plate([[-0.035, 1.15, 0], [0.03, 1.165, 0], [0.03, 1.135, 0]], [0, 0, 1], 1);
      house(s, b, 0.24, 0, 0.32, 0.19, 2, { ew: 1, c: "#ddd0b4", roof: b.slate, tall: 1, r: 0.14, skip: [3], door: -1 });
    },
    tropic(s, b) {
      const c = "#efe4c6";
      ink(s, b.stone).box(0, -0.05, 0, 0.21, 0.075, 0.21);
      ink(s, c).box(0, 0.025, 0, 0.17, 0.43, 0.17);
      walls(s, 0, 0, 0.17, 0.17, (W, i) => {
        s.col("#4f8f8c");
        for (const g of [-1, 1]) quad(s, g * (W / 2 - 0.009), 0.03, 0.018, 0.42, 0.003);
        s.team(0.6);
        bar(s, 0, 0.27, W + 0.01, 0.02, 0.008);
        if (!i) clock(s, 0, 0.36, 0.038);
        else tall(s, b, 0, 0.31, 0.1, 0.05);
        i ? tall(s, b, 0, 0.07, 0.14) : door(s, b, 0, 0.066, 0.13, "#2f6d74");
      });
      ink(s, b.trim).box(0, 0.455, 0, 0.2, 0.02, 0.2);
      for (const i of [-1, 1]) for (const j of [-1, 1]) ink(s, c).box(i * 0.066, 0.475, j * 0.066, 0.028, 0.14, 0.028);
      s.col("#c79a45", "metal").cyl(0, 0.52, 0, 0.034, 0.055, 7, { r2: 0.014 });
      ink(s, "#6b4a34").box(0, 0.575, 0, 0.14, 0.012, 0.014);
      ink(s, b.trim).box(0, 0.612, 0, 0.18, 0.016, 0.18);
      hip(s, 0, 0, 0.17, 0.17, 0.628, 0.2, b.slate, { n: 3, o: 0.025, p: 1.35 });
      s.col("#d8a54a", "metal").cyl(0, 0.82, 0, 0.006, 0.1, 4).ball(0, 0.85, 0, 0.014, 5);
      house(s, { ...b, top: "gable" }, 0.24, 0, 0.32, 0.19, 2, { ew: 1, c, roof: b.slate, tall: 1, r: 0.12, skip: [3], door: -1 });
    },
    desert(s, b) {
      const c = "#e6d5b2";
      ink(s, b.stone).box(0, -0.05, 0, 0.21, 0.09, 0.21);
      ink(s, c).cyl(0, 0.04, 0, 0.085, 0.53, 10, { r2: 0.064, cap: false });
      s.team(0.6).cyl(0, 0.3, 0, 0.079, 0.03, 10);
      ink(s, b.slate).cyl(0, 0.46, 0, 0.073, 0.02, 10);
      ink(s, c).cyl(0, 0.55, 0, 0.066, 0.04, 10, { r2: 0.1 }).cyl(0, 0.59, 0, 0.1, 0.028, 10, { r2: 0.102 });
      s.col("#a98a60").cyl(0, 0.619, 0, 0.088, 0.001, 10);
      ink(s, c).cyl(0, 0.61, 0, 0.05, 0.15, 8);
      s.rep(4, (i) => {
        s.push().turn("y", (i * Math.PI) / 2 + Math.PI / 8).move(0, 0, 0.047);
        ink(s, b.lamp, 0, "lamp");
        arch(s, 0, 0.64, 0.028, 0.08, 0.002, 3);
        s.pop();
      });
      ink(s, c).cyl(0, 0.76, 0, 0.062, 0.016, 10);
      dome(s, 0, 0.776, 0, 0.056, b.slate, 1.25);
      house(s, b, 0.26, 0, 0.34, 0.26, 2, { c, tall: 1, skip: [3] });
      dome(s, 0.26, 0.28, 0, 0.115, 0.6, 1);
    },
    arctic(s, b) {
      const wood = "#4e3b30";
      s.push().move(0.12, 0, 0);
      ink(s, b.stone).box(0, -0.05, 0, 0.46, 0.08, 0.27);
      ink(s, wood).box(0, 0.03, 0, 0.42, 0.1, 0.23);
      walls(s, 0, 0, 0.42, 0.23, (W, i) => {
        ink(s, mix(wood, "#000000", 0.35));
        for (let k = 0; k < 4; k++) quad(s, (k - 1.5) * W * 0.28, 0.03, 0.006, 0.1, 0.003);
        if (!i) door(s, b, 0, 0.056, 0.1, "#b5863c");
        else win(s, b, 0, 0.055, 0.04, 0.05);
      });
      hip(s, 0, 0, 0.42, 0.23, 0.125, 0.1, "#4a4440", { n: 2, o: 0.035, tw: 0.27, td: 0.12 });
      ink(s, wood).box(0, 0.2, 0, 0.27, 0.12, 0.12);
      walls(s, 0, 0, 0.27, 0.12, (W, i) => {
        ink(s, b.lamp, 0.1, "lamp");
        for (let k = 0; k < (i % 2 ? 1 : 3); k++) quad(s, (k - (i % 2 ? 0 : 1)) * 0.075, 0.245, 0.032, 0.05, 0.004);
      });
      s.push().turn("y", -Math.PI / 2);
      gable(s, 0.12, 0.27, 0.32, 0.15, 0.55, { end: b.trim, o: 0.03 });
      snowcap(s, 0.12, 0.27, 0.32, 0.15, b.snow, 0.5);
      s.pop();
      for (const g of [-1, 1]) {
        s.col("#c79a45");
        beam(s, [g * 0.16, 0.48, 0], [g * 0.215, 0.545, 0], 0.01);
        beam(s, [g * 0.215, 0.545, 0], [g * 0.24, 0.53, 0], 0.008);
      }
      ink(s, wood).box(0, 0.44, 0, 0.1, 0.12, 0.1);
      walls(s, 0, 0, 0.1, 0.1, () => (ink(s, b.lamp, 0, "lamp"), quad(s, 0, 0.5, 0.03, 0.04, 0.003)));
      hip(s, 0, 0, 0.1, 0.1, 0.56, 0.1, "#4a4440", { n: 1, o: 0.03, tw: 0.05, td: 0.05 });
      ink(s, wood).box(0, 0.66, 0, 0.05, 0.05, 0.05);
      hip(s, 0, 0, 0.05, 0.05, 0.71, 0.26, 0.6, { n: 2, o: 0.02 });
      s.col("#d8a54a", "metal").ball(0, 0.975, 0, 0.014, 5);
      s.col(b.snow);
      for (const g of [-1, 1]) s.box(g * 0.1, 0.223, 0.075, 0.15, 0.012, 0.05, { lean: [0, 0.01] });
      s.pop();
    },
    volcanic(s, b) {
      ink(s, b.stone).box(0, -0.05, 0, 0.22, 0.09, 0.22);
      ink(s, b.wall[0]).box(0, 0.04, 0, 0.18, 0.6, 0.18, { top: [0.86, 0.86] });
      walls(s, 0, 0, 0.17, 0.17, (W, i) => {
        ink(s, b.stone);
        for (const g of [-1, 1]) for (let k = 0; k < 6; k++) quad(s, g * (W / 2 - (k % 2 ? 0.01 : 0.016)), 0.05 + k * 0.095, k % 2 ? 0.024 : 0.036, 0.08, 0.004);
        s.team(0.6);
        bar(s, 0, 0.36, W + 0.008, 0.024, 0.01, -0.004);
        clock(s, 0, 0.5, 0.052, 0);
        i ? tall(s, b, 0, 0.14, 0.17) : door(s, b, 0, 0.066, 0.12, "#86583f");
      });
      ink(s, b.trim).box(0, 0.63, 0, 0.2, 0.022, 0.2);
      for (const i of [-1, 1]) for (const j of [-1, 1]) ink(s, b.stone).box(i * 0.085, 0.65, j * 0.085, 0.026, 0.07, 0.026, { top: [0.3, 0.3] });
      hip(s, 0, 0, 0.15, 0.15, 0.652, 0.1, b.roof[1], { n: 2, o: 0.008, tw: 0.075, td: 0.075, p: 0.75 });
      ink(s, b.wall[0]).box(0, 0.76, 0, 0.066, 0.05, 0.066);
      walls(s, 0, 0, 0.066, 0.066, () => (ink(s, b.lamp, 0, "lamp"), quad(s, 0, 0.768, 0.036, 0.034, 0.002)));
      hip(s, 0, 0, 0.066, 0.066, 0.81, 0.2, b.roof[1], { n: 2, o: 0.02, p: 1.5 });
      s.col("#d8a54a", "metal").ball(0, 1.02, 0, 0.014, 5).cyl(0, 1.02, 0, 0.004, 0.07, 4);
      house(s, b, 0.26, 0, 0.34, 0.21, 2, { tall: 1, skip: [3], door: -1, roof: b.roof[0] });
    },
  };
  /** Wasserturm: Schaft oder Beine, Behälter mit Band in Spielerfarbe, Haube. */
  const tower = (s, b, x, z) => {
    s.push().move(x, 0, z);
    const legs = b.top == "thatch" || b.top == "hip",
      wood = b.top == "thatch" || b.snow,
      body = { temperate: "#a8705a", tropic: "#8a6848", desert: "#dcc7a0", arctic: "#74463d", volcanic: "#86583f" }[b.id];
    if (legs) {
      ink(s, b.wood, 0.1);
      const P = (i, y) => {
        const a = (i / 4) * TAU + TAU / 8,
          r = 0.15 - y * 0.09;
        return [Math.cos(a) * r, y, Math.sin(a) * r];
      };
      s.rep(4, (i) => {
        beam(s, P(i, -0.03), P(i, 0.5), 0.017);
        for (const y of [0.06, 0.28]) beam(s, P(i, y), P(i + 1, y + 0.2), 0.008, 3), beam(s, P(i + 1, y), P(i, y + 0.2), 0.008, 3);
        beam(s, P(i, 0.27), P(i + 1, 0.27), 0.01);
      });
      s.col("#7d8488", "metal").cyl(0, 0, 0, 0.02, 0.5, 6, { cap: false });
    } else {
      ink(s, b.stone).cyl(0, -0.05, 0, 0.12, 0.09, 10);
      ink(s, b.top == "flat" ? body : mix(body, "#e8dcc0", 0.15)).cyl(0, 0.04, 0, 0.092, 0.46, 10, { r2: 0.076, cap: false });
      s.rep(3, (k) => {
        s.push().turn("y", 0.31 - k * 1.257).move(0, 0, 0.083);
        k ? win(s, b, 0, 0.12 + k * 0.1, 0.034, 0.06) : door(s, b, 0, 0.05, 0.09);
        if (!k) win(s, b, 0, 0.3, 0.034, 0.06);
        s.pop();
      });
      ink(s, b.trim).cyl(0, 0.46, 0, 0.078, 0.045, 10, { r2: 0.125 });
    }
    const n = 12;
    ink(s, b.wood).cyl(0, 0.495, 0, 0.155, 0.014, n);
    ink(s, body, 0.05).cyl(0, 0.509, 0, 0.135, 0.06, n, { cap: false });
    s.team(0.62).cyl(0, 0.569, 0, 0.139, 0.06, n, { cap: false });
    ink(s, body, 0.05).cyl(0, 0.629, 0, 0.135, 0.05, n, { cap: false });
    if (wood) {
      ink(s, "#3f3a36");
      for (const y of [0.53, 0.65]) s.cyl(0, y, 0, 0.139, 0.01, n, { cap: false });
    } else
      s.rep(6, (k) => {
        s.push().turn("y", (k / 6) * TAU + 0.26).move(0, 0, 0.131);
        ink(s, b.lamp, 0.1, "lamp");
        quad(s, 0, 0.64, 0.034, 0.026, 0.003);
        s.pop();
      });
    if (b.top == "thatch") thatch(s, 0, 0, 0.27, 0.27, 0.675, 0.16, b.roof[0]);
    else if (b.top == "flat") dome(s, 0, 0.679, 0, 0.135, b.slate, 0.75);
    else {
      const c = b.snow ? "#4c5057" : b.top == "hip" ? b.roof[1] : b.slate;
      s.rep(n, (i) => {
        const a = (i / n) * TAU,
          e = ((i + 1) / n) * TAU,
          h = b.snow ? 0.3 : 0.2,
          p = (u, r, y) => [Math.cos(u) * r, y, Math.sin(u) * r],
          o = [Math.cos(a + 0.26), 0.5, Math.sin(a + 0.26)];
        ink(s, c, 0.1).tri(p(a, 0.17, 0.672), p(e, 0.17, 0.672), [0, 0.68 + h, 0], o);
        if (b.snow) ink(s, b.snow).tri(p(a, 0.1 - (i % 2) * 0.03, 0.8 + (i % 2) * 0.05), p(e, 0.07 + (i % 2) * 0.03, 0.85 - (i % 2) * 0.05), [0, 0.7 + h, 0], o);
      });
      ink(s, "#2f2c2a").plate(Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU) * 0.17, 0.672, Math.sin((i / n) * TAU) * 0.17]), [0, -1, 0]);
      s.col("#d8a54a", "metal").ball(0, 0.69 + (b.snow ? 0.3 : 0.2), 0, 0.016, 5);
    }
    // Leiter
    ink(s, "#4a4a48", 0, "metal");
    for (const g of [-1, 1]) s.box(0.012 * g + 0.1, 0.05, 0.1, 0.005, 0.46, 0.005);
    s.pop();
  };
  /** Wohnblock: Haus mit vielen Stockwerken, Balkone in Spielerfarbe, Dachaufbauten. */
  const block = (s, b, x, z, w, d, n, o = {}) => {
    house(s, b, x, z, w, d, n, { r: b.pitch * Math.min(w, d) * 0.7, ...o });
    const y0 = foot(tin(b, n));
    wall(s, x, z, w, d, 0, (W) => {
      for (let f = 1; f < n; f++) {
        const u = ((f + (o.odd || 0)) % 2 ? -1 : 1) * W * 0.25 * (o.wide ? 0 : 1),
          l = o.wide ? W * 0.9 : W * 0.42;
        ink(s, b.trim);
        bar(s, u, y0 + f * FL + 0.012, l, 0.008, 0.046);
        s.team(0.62);
        bar(s, u, y0 + f * FL + 0.02, l, 0.03, 0.006, 0.04);
      }
    });
    if (b.top == "flat") {
      // Dachleben: Wassertonne, Wäscheleine
      const h = y0 + n * FL;
      ink(s, "#7f8a8c", 0, "metal").cyl(x - w * 0.25, h, z - d * 0.2, 0.03, 0.05, 8);
      s.col("#5d4632").box(x - 0.02, h, z + d * 0.2, 0.006, 0.07, 0.006).box(x + w * 0.36, h, z + d * 0.2, 0.006, 0.07, 0.006);
      ["#e9e2d0", "#a8604f", "#5f8796", "#e9e2d0"].forEach((c, i) => {
        ink(s, c, 0.05).plate([[x + i * 0.026, h + 0.066, z + d * 0.2], [x + 0.022 + i * 0.026, h + 0.066, z + d * 0.2], [x + 0.022 + i * 0.026, h + 0.03, z + d * 0.2], [x + i * 0.026, h + 0.03, z + d * 0.2]], [0, 0, 1], 1);
      });
    }
  };
  /** Pflaster unter den Häusern, niedrig genug für die südliche Hälfte. */
  const pave = (s, b, P, y = 0.014) => ink(s, b.pave, 0.03).ext(P, -0.05, y, { bev: 0.006 });
  const biomeOf = (id) => ({ ...STY[id], id });
  /** Vorgarten am Feldrand: Büsche hinter einem Zaunstück. */
  const yard = (s, b, x, z) =>
    s.at([x, 0, z], () => {
      const c = mix(b.leaf, "#4a3f2c", 0.3); // gedeckter, denn hier dunkelt die Landschaft das Laub nicht ab
      crown(s, [[0, 0.05, -0.02, 0.065, c], [0.07, 0.035, 0.02, 0.045, c], [-0.06, 0.03, 0.03, 0.04, c]], 12);
      if (b.snow) s.col(b.snow).ball(0, 0.085, -0.02, 0.045, 6, { sy: 0.4, half: 1 });
      ink(s, b.wood, 0.1).box(0, 0.032, 0.075, 0.16, 0.01, 0.006);
      for (const i of [-1, 0, 1]) s.box(i * 0.07, 0, 0.075, 0.01, 0.05, 0.01);
    });
  // Altstadt mit Turm
  DEF.city0 = (s, id) => {
    const b = biomeOf(id),
      t = id == "temperate";
    pave(s, b, [[-0.6, -0.14], [-0.6, -0.5], [-0.2, -0.82], [0.2, -0.82], [0.62, -0.52], [0.62, -0.14], [0.2, 0.02], [-0.2, 0.02]]);
    s.at([0.0, 0, -0.55], () => steeple[id](s, b));
    house(s, b, -0.45, -0.33, 0.23, 0.26, 2, { roof: 0.58, tim: t, ch: 1 });
    house(s, b, -0.2, -0.41, 0.19, 0.22, 3, { skip: [2] });
    house(s, b, -0.27, -0.65, 0.22, 0.16, 2, { ew: 1, door: -1, skip: [0] });
    house(s, b, 0.53, -0.32, 0.21, 0.24, 2, { roof: 0.62, tim: t, ch: 2, skip: [2] });
    house(s, b, 0.27, -0.31, 0.2, 0.17, 1, { ew: 1, shop: 1, skip: [2], gem: t ? 1 : 0 });
    ink(s, b.wood), beam(s, [0.05, 0, -0.78], [0.06, 0.16, -0.77], 0.016), puff(s, 0.06, 0.22, -0.77, 0.1, b.leaf, { q: 4 });
    lantern(s, -0.1, -0.2);
    if (b.top == "flat") sail(s, [[-0.1, 0.36, -0.5], [0.15, 0.3, -0.44], [0.17, 0.22, -0.2], [-0.1, 0.27, -0.22]], 0.62, "#efe0c0");
    yard(s, b, 0.74, 0.44), yard(s, b, -0.74, 0.44);
    return hoist(s, -0.63, -0.16, 0.95);
  };
  // Hafenhäuser
  DEF.city1 = (s, id) => {
    const b = biomeOf(id);
    ink(s, b.wood, 0.08);
    s.rep(8, (i) => ink(s, mix(b.wood, "#b09a78", 0.45), 0.12).box(-0.56 + i * 0.16, -0.04, -0.09, 0.154, 0.066, 0.2));
    s.rep(5, (i) => ink(s, "#3d3a36").cyl(-0.56 + i * 0.28, 0, 0.0, 0.017, 0.056, 5, { r2: 0.014 }));
    [
      [-0.52, 0.18, 2, 0.6],
      [-0.325, 0.19, 3],
      [-0.13, 0.18, 3, 0.55],
      [0.07, 0.2, 2],
      [0.275, 0.19, 3],
      [0.48, 0.2, 3, 0.62],
    ].forEach(([x, w, n, roof], i) =>
      house(s, b, x, -0.35 - (i % 2) * 0.025, w - 0.012, 0.28, n, {
        c: b.wall[i % b.wall.length],
        skip: i == 5 ? [3] : i % 3 == 2 || i == 3 ? [1, 2, 3] : i ? [1, 3] : [1],
        shop: i == 3 || i == 1,
        tim: id == "temperate" && i == 4,
        ch: i % 3 == 1 ? 2 : 0,
        ...(roof ? { roof } : {}),
      }),
    );
    house(s, b, 0, -0.68, 0.5, 0.2, 2, { ew: 1, door: 2, skip: [0], c: b.wall[0] });
    // Ladebaum
    s.at([0.75, 0, 0.44], () => {
      ink(s, b.stone).box(0, -0.04, 0, 0.13, 0.06, 0.18);
      ink(s, b.wood);
      beam(s, [0.02, 0, 0], [0.02, 0.32, 0], 0.014);
      beam(s, [0.02, 0.12, 0], [-0.09, 0.38, 0.02], 0.01);
      s.col("#2c2a28");
      beam(s, [-0.09, 0.38, 0.02], [-0.09, 0.19, 0.02], 0.003, 3), beam(s, [0.02, 0.32, 0], [-0.09, 0.38, 0.02], 0.003, 3);
      crate(s, -0.09, 0.02, 0.06, "#a07f4e", 0.14);
      barrel(s, 0.03, 0.06), crate(s, -0.02, -0.05, 0.055);
    });
    barrel(s, -0.79, 0.42), barrel(s, -0.73, 0.4), barrel(s, -0.76, 0.46), barrel(s, -0.755, 0.425, "#7d5638", 0.06);
    crate(s, -0.68, 0.45, 0.07), crate(s, -0.72, 0.52, 0.05, "#8a6a42");
    lantern(s, 0.65, -0.15, 0.22);
    return hoist(s, -0.64, -0.16, 0.95);
  };
  // Wohnblocks
  DEF.city2 = (s, id) => {
    const b = biomeOf(id);
    pave(s, b, [[-0.6, -0.14], [-0.6, -0.5], [-0.25, -0.78], [0.25, -0.78], [0.6, -0.54], [0.6, -0.14]]);
    block(s, b, -0.06, -0.62, 0.3, 0.2, 5, { ew: 1, wide: 1, roof: tin(b, 5).roof[1], c: b.wall[3 % b.wall.length] });
    block(s, b, -0.43, -0.34, 0.25, 0.3, 3, { roof: 0.6, c: b.wall[0], ch: 1 });
    block(s, b, 0.42, -0.39, 0.25, 0.32, 4, { roof: 0.56, odd: 1, c: b.wall[2] });
    house(s, b, 0.09, -0.27, 0.2, 0.13, 1, { ew: 1, shop: 1, skip: [2], c: b.wall[1] });
    car(s, -0.78, 0.43, 1.5, "#b5533c"), car(s, -0.69, 0.45, 1.6, "#d9cfae"), yard(s, b, 0.74, 0.44);
    lantern(s, -0.22, -0.17, 0.2), lantern(s, 0.24, -0.15, 0.2);
    if (b.top == "flat") sail(s, [[-0.3, 0.33, -0.48], [-0.02, 0.36, -0.5], [-0.02, 0.2, -0.22], [-0.3, 0.26, -0.2]], 0.62, "#efe0c0");
    return hoist(s, -0.64, -0.16, 1);
  };
  // Markt mit Wasserturm
  DEF.city3 = (s, id) => {
    const b = biomeOf(id);
    pave(s, b, [[-0.62, -0.14], [-0.62, -0.5], [-0.2, -0.8], [0.2, -0.8], [0.62, -0.5], [0.62, -0.14], [0.2, 0.04], [-0.2, 0.04]]);
    tower(s, b, 0.02, -0.63);
    // Markthalle
    ink(s, b.stone).box(-0.38, -0.05, -0.36, 0.38, 0.075, 0.3);
    ink(s, b.wood, 0.1);
    for (let i = 0; i < 4; i++) for (const j of [-1, 1]) s.box(-0.545 + i * 0.11, 0.025, -0.36 + j * 0.13, 0.018, 0.15, 0.018);
    ink(s, b.wood).box(-0.38, 0.17, -0.36, 0.37, 0.014, 0.29);
    s.rep(3, (i) => (ink(s, "#7a5a3c", 0.1).box(-0.49 + i * 0.11, 0.025, -0.33, 0.085, 0.04, 0.14), ink(s, FRUIT[i], 0.1).box(-0.49 + i * 0.11, 0.065, -0.33, 0.07, 0.014, 0.12)));
    cover(s, b, -0.38, -0.36, 0.38, 0.3, 0.184, 0.13, 0.6);
    house(s, b, -0.27, -0.64, 0.2, 0.14, 2, { ew: 1, door: 2, skip: [0] });
    house(s, b, 0.36, -0.52, 0.26, 0.2, 2, { ew: 1, skip: [2], ch: 1, gem: b.top == "gable" ? 2 : 0 });
    house(s, b, 0.55, -0.31, 0.19, 0.22, 2, { roof: 0.62, skip: [2, 3], c: b.wall[1] });
    stall(s, 0.08, -0.28, 0), stall(s, 0.29, -0.27, 0, 0.5);
    stall(s, 0.74, 0.44, -1.45, 0.6, 0.15), stall(s, -0.74, 0.44, 1.5, 0.5, 0.15);
    barrel(s, -0.12, -0.22), crate(s, -0.16, -0.17, 0.045), crate(s, 0.41, -0.22, 0.045);
    return hoist(s, -0.64, -0.16, 0.95);
  };

  // ---------- Werke ----------
  const CONC = "#9c978b",
    HAZ = "#c2952f",
    STEEL = "#7d8588",
    PITCH = "#2b2a29",
    IRON = "#5d6568";
  /** Gitterträger von a nach b: halbe Breite r0 bis r1, n Felder, Gurte t stark. */
  const truss = (s, a, b, r0, r1, n, t = 0.009) => {
    const d = a.map((v, i) => b[i] - v),
      l = Math.hypot(d[0], d[2]),
      up = Math.abs(d[1]) > l,
      u = up ? [1, 0, 0] : [0, 1, 0],
      v = up ? [0, 0, 1] : [-d[2] / l, 0, d[0] / l],
      P = (k, i) => {
        const r = r0 + ((r1 - r0) * k) / n;
        return a.map((p, j) => p + (d[j] * k) / n + r * ((i % 4 == 0 || i == 3 ? -1 : 1) * u[j] + (i % 4 < 2 ? -1 : 1) * v[j]));
      };
    return s.rep(4, (i) => {
      beam(s, P(0, i), P(n, i), t);
      for (let k = 0; k < n; k++) beam(s, P(k, i + ((k + i) % 2)), P(k + 1, i + ((k + i + 1) % 2)), t * 0.65, 3);
    });
  };
  /** Schornstein mit zwei Ringen in Spielerfarbe. */
  const stack = (s, x, z, r, h, c) => {
    const k = (t) => r * (1 - 0.34 * t),
      T = [0, 0.6, 0.68, 0.76, 0.84, 0.95, 1];
    ink(s, CONC).box(x, -0.05, z, r * 2.7, 0.12, r * 2.7, { top: [0.9, 0.9] });
    s.rep(6, (i) => {
      const q = i == 5 ? 1.18 : 1;
      ink(s, i == 5 ? PITCH : i % 2 ? 0.62 : c, 0.04).cyl(x, h * T[i], z, k(T[i]) * q, h * (T[i + 1] - T[i]), 10, { r2: k(T[i + 1]) * q, cap: i == 5 });
    });
    (s.smoke ||= []).push([x, h + 0.02, z]);
  };
  // Wandsystem: Stahlfenster mit vier Scheiben, n Stück auf der Breite W
  const panes = (s, b, W, y, h, n, q = 0.76, x0 = 0) =>
    s.rep(n, (k) => {
      const x = x0 + ((k + 0.5) / n - 0.5) * W,
        w = (W / n) * q;
      ink(s, "#3a4144");
      quad(s, x, y, w, h);
      for (const i of [-1, 1])
        for (const j of [0, 1]) {
          s.rnd() < 0.8 ? ink(s, b.lamp, 0.16, "lamp") : ink(s, b.glass, 0.1, "glass");
          quad(s, x + i * w * 0.235, y + h * (0.05 + j * 0.47), w * 0.41, h * 0.42, 0.007);
        }
    });
  /** Warnstreifen. */
  const hazard = (s, x, y, w, h, z = 0.008) => {
    const n = Math.max(2, Math.round(w / h / 1.7)),
      e = w / n;
    ink(s, HAZ);
    quad(s, x, y, w, h, z);
    ink(s, PITCH);
    s.rep(n, (i) => {
      const a = x - w / 2 + (i + 0.1) * e;
      s.plate([[a, y, z + 0.002], [a + e * 0.45, y, z + 0.002], [a + e * 0.85, y + h, z + 0.002], [a + e * 0.4, y + h, z + 0.002]], [0, 0, 1]);
    });
  };
  /** Schiebetor aus vier Bahnen mit Warnstreifen und Lampe. */
  const gate = (s, b, x, w, h, c = 0.55) => {
    ink(s, "#454b4d");
    bar(s, x, 0, w + 0.034, h + 0.02, 0.012);
    s.rep(4, (i) => (ink(s, c, 0.08), quad(s, x + ((i - 1.5) * w) / 4, 0.026, w / 4 - 0.006, h - 0.03, 0.0145)));
    hazard(s, x, 0.003, w, 0.02, 0.0145);
    ink(s, b.lamp, 0, "lamp");
    bar(s, x, h + 0.028, 0.05, 0.014, 0.024);
  };
  const plot = (s, c, P, y = 0.012) => ink(s, c, 0.03).ext(P, -0.05, y, { bev: 0.006 });

  // Fabrik: Halle mit Sägezahndach, Kontor, zwei Schornsteine, Kranbahn mit halbfertigem Panzer
  DEF.factory = (s, id) => {
    const b = biomeOf(id),
      c = { temperate: "#8a5442", tropic: "#a58a68", desert: "#b08a5f", arctic: "#74483e", volcanic: "#4c484a" }[id],
      trim = mix(c, "#e8dcc0", 0.45),
      H = 0.26;
    plot(s, "#8d8778", [[-0.8, -0.08], [-0.8, -0.46], [-0.36, -0.74], [0.36, -0.74], [0.8, -0.46], [0.8, -0.08], [0.45, 0], [-0.45, 0]]);
    ink(s, b.stone, 0.05).box(0.15, -0.05, -0.44, 0.806, 0.09, 0.506);
    ink(s, c, 0.04).box(0.15, 0.04, -0.44, 0.78, H - 0.04, 0.48);
    s.rep(3, (i) => {
      const a = -0.24 + i * 0.26,
        e = a + 0.26,
        y = H + 0.15,
        P = (t, q) => [a - 0.014 + 0.274 * t + 0.5 * q, y + 0.006 - 0.15 * t + 0.866 * q];
      ink(s, c, 0.04).side([[a, H], [e, H], [a, y]], -0.68, -0.2);
      s.team(0.4).side([P(0, 0), P(1, 0), P(1, 0.014), P(0, 0.014)], -0.692, -0.188);
      s.rep(6, (k) => {
        const z = -0.688 + k * 0.0833,
          q = (t, v) => [...P(t, 0.0165), z + v];
        ink(s, 0.62, 0.1).plate([q(0.02, 0.004), q(0.98, 0.004), q(0.98, 0.079), q(0.02, 0.079)], [0.5, 1, 0]);
      });
      // Glasband nach Westen
      s.col("#3a4144").plate([[a - 0.002, H + 0.012, -0.66], [a - 0.002, H + 0.012, -0.22], [a - 0.002, y - 0.01, -0.22], [a - 0.002, y - 0.01, -0.66]], [-1, 0, 0]);
      s.rep(5, (k) => ink(s, b.lamp, 0.14, "lamp").plate([0, 0.074].flatMap((v) => (v ? [y - 0.02, H + 0.024] : [H + 0.024, y - 0.02]).map((h) => [a - 0.005, h, -0.653 + k * 0.087 + v])), [-1, 0, 0]));
    });
    walls(s, 0.15, -0.44, 0.78, 0.48, (W, i) => {
      ink(s, trim, 0.05);
      if (i % 2 == 0) {
        for (const k of [-1.45, -0.5, 0.5, 1.45]) bar(s, k * 0.26, 0.04, 0.03, H - 0.05, 0.013);
        const g = i ? -1 : 1;
        for (let k = 0; k < 3; k++) {
          const a = g * (-0.39 + k * 0.26);
          line(s, a + g * 0.01, H + 0.14, a + g * 0.255, H, 0.016, 0.013);
          ink(s, b.lamp, 0, "lamp"), disc(s, a + g * 0.075, H + 0.045, 0.024, 0.005, 8), ink(s, trim, 0.05);
        }
        if (i) panes(s, b, 0.76, 0.085, 0.14, 3, 0.62);
        else {
          gate(s, b, -0.26, 0.18, 0.18);
          for (const x of [0, 0.26]) panes(s, b, 0.21, 0.085, 0.14, 2, 0.8, x), ink(s, trim), bar(s, x, 0.066, 0.2, 0.012, 0.016);
        }
      } else if (i == 3) gate(s, b, 0, 0.26, 0.2, "#6d5a48");
      else panes(s, b, 0.2, 0.1, 0.12, 1, 0.8, -0.14);
    });
    // Kontor
    tub(ink(s, mix(c, "#e8dcc0", 0.5)), 0.65, -0.05, -0.36, 0.2, 0.36, 0.28, 0.014, 0.03, "#77736a");
    walls(s, 0.65, -0.36, 0.2, 0.28, (W, i) => {
      for (let f = 0; f < 2; f++) f || i ? panes(s, b, W * 0.92, 0.05 + f * 0.125, 0.07, 2) : door(s, b, 0, 0.055, 0.1);
      s.team(0.6);
      bar(s, 0, 0.272, W + 0.014, 0.028, 0.009);
    });
    stack(s, 0.03, -0.765, 0.056, 1, c), stack(s, 0.225, -0.755, 0.052, 0.82, c);
    ink(s, STEEL, 0.05, "metal").tube([[0.13, 0.36, -0.55], [0.13, 0.45, -0.6], [0.05, 0.45, -0.74]], 0.022, 7).tube([[0.62, 0.29, -0.45], [0.62, 0.36, -0.45], [0.5, 0.36, -0.45]], 0.018, 6);
    // Kranbahn
    ink(s, IRON, 0.05, "metal");
    for (const x of [-0.72, -0.33]) {
      for (const z of [-0.52, -0.17]) s.box(x, -0.05, z, 0.024, 0.4, 0.024);
      s.box(x, 0.35, -0.345, 0.03, 0.024, 0.42);
      beam(s, [x, 0.02, -0.51], [x, 0.34, -0.18], 0.007);
    }
    ink(s, HAZ, 0.04).box(-0.525, 0.374, -0.33, 0.45, 0.04, 0.05);
    wall(s, -0.525, -0.33, 0.45, 0.05, 0, () => hazard(s, 0, 0.378, 0.44, 0.032, 0.003));
    ink(s, IRON).box(-0.5, 0.414, -0.33, 0.08, 0.03, 0.07).box(-0.5, 0.23, -0.33, 0.007, 0.16, 0.007);
    // Panzer im Bau: Wanne auf Böcken, Turm am Haken
    ink(s, b.wood).box(-0.6, 0, -0.34, 0.03, 0.05, 0.18).box(-0.43, 0, -0.34, 0.03, 0.05, 0.18);
    ink(s, 0.5).box(-0.515, 0.08, -0.34, 0.29, 0.055, 0.13, { bev: 0.014 });
    s.col(PITCH, "dark").box(-0.515, 0.05, -0.27, 0.27, 0.06, 0.035, { bev: 0.014 }).box(-0.515, 0.05, -0.41, 0.27, 0.06, 0.035, { bev: 0.014 });
    ink(s, 0.68).box(-0.5, 0.19, -0.33, 0.13, 0.045, 0.1, { bev: 0.014 }).cyl(-0.44, 0.212, -0.33, 0.009, 0.13, 5, { ax: "x" });
    // Lager am Rand
    ink(s, STEEL, 0.05, "metal");
    for (const [y, z] of [[0.028, 0.41], [0.028, 0.466], [0.074, 0.438]]) s.cyl(0.63, y, z, 0.027, 0.19, 7, { ax: "x" });
    barrel(s, -0.72, 0.43, "#4f6b74"), barrel(s, -0.67, 0.47, "#8a4a34"), barrel(s, -0.735, 0.49, "#4f6b74");
    return hoist(s, -0.79, -0.13, 0.92);
  };

  // Flugplatz: Rollbahn, Bogenhalle mit Flugzeug, Kontrollturm mit drehendem Radar, Windsack
  DEF.airfield = (s, id) => {
    const b = biomeOf(id),
      c = "#c4bca8";
    s.rep(8, (i) => ink(s, "#54585a", 0.07).box(-0.7 + i * 0.2, -0.05, 0.27, 0.197, 0.062, 0.4));
    plot(s, "#8f8b80", [[-0.66, -0.24], [0.56, -0.24], [0.5, 0.075], [-0.6, 0.075]], 0.008);
    s.col("#d8d2be");
    const mark = (x, z, w, d) => quadTop(s, x, 0.017, z, w, d);
    for (const g of [-1, 1]) {
      s.rep(6, (k) => mark(g * 0.71, 0.12 + k * 0.06, 0.12, 0.03));
      mark(0, 0.27 + g * 0.19, 1.56, 0.012);
    }
    s.rep(5, (k) => mark(-0.44 + k * 0.22, 0.27, 0.12, 0.018));
    s.col("#c9a23c");
    quadTop(s, -0.35, 0.013, -0.07, 0.016, 0.28);
    s.rep(12, (i) => ink(s, i % 6 ? "#dcc890" : "#6fae7c", 0, "lamp").cyl(-0.75 + (i % 6) * 0.3, 0.008, i < 6 ? 0.055 : 0.485, 0.016, 0.03, 4, { r2: 0.004, cap: false }));
    // Bogenhalle
    s.push().move(-0.35, 0, -0.43);
    const A = (i, k, z) => [Math.cos((i / 10) * Math.PI) * 0.27 * k, 0.01 + Math.sin((i / 10) * Math.PI) ** 0.85 * 0.3 * k, z],
      hoop = (f) => s.rep(10, (i) => f(i, [Math.cos(((i + 0.5) / 10) * Math.PI), Math.sin(((i + 0.5) / 10) * Math.PI), 0]));
    s.rep(5, (k) => hoop((i, o) => (ink(s, k % 2 ? 0.66 : 0.54, 0.03), s.plate([A(i, 1, -0.19 + k * 0.076), A(i + 1, 1, -0.19 + k * 0.076), A(i + 1, 1, -0.114 + k * 0.076), A(i, 1, -0.114 + k * 0.076)], o))));
    hoop((i, o) => {
      ink(s, "#4a4640").plate([A(i, 0.95, -0.18), A(i + 1, 0.95, -0.18), A(i + 1, 0.95, 0.19), A(i, 0.95, 0.19)], o.map((v) => -v));
      ink(s, b.trim).plate([A(i, 0.9, 0.195), A(i + 1, 0.9, 0.195), A(i + 1, 1.02, 0.195), A(i, 1.02, 0.195)], [0, 0, 1]);
    });
    const back = cyc(11, (a, i) => A(i, 1, -0.19));
    ink(s, c).plate(back, [0, 0, -1]);
    wall(s, 0, 0, 0.5, 0.38, 2, () => (panes(s, b, 0.36, 0.1, 0.09, 3, 0.7), ink(s, 0.62), bar(s, 0, 0.215, 0.36, 0.02, 0.008)));
    ink(s, "#3c3935").plate(back.map(([x, y]) => [x * 0.95, y * 0.95, -0.18]), [0, 0, 1]);
    ink(s, c, 0.04).plate([[-0.2, 0.2, 0.19], [0.2, 0.2, 0.19], ...[3, 4, 5, 6, 7].map((i) => A(i, 0.95, 0.19))], [0, 0, 1]);
    s.team(0.75), disc(s, 0, 0.245, 0.03, 0.194, 8);
    for (const g of [-1, 1]) {
      ink(s, c, 0.05).plate([[g * 0.13, 0.01, 0.202], [g * 0.24, 0.01, 0.202], [g * 0.24, 0.14, 0.202], [g * 0.205, 0.2, 0.202], [g * 0.13, 0.2, 0.202]], [0, 0, 1]);
      ink(s, b.lamp, 0, "lamp"), quad(s, g * 0.175, 0.12, 0.06, 0.034, 0.205);
      s.col("#d8c48a", "lamp").box(g * 0.09, 0.262, 0, 0.02, 0.01, 0.3);
    }
    ink(s, "#b9bdb8", 0.03, "metal").tube([[0, 0.09, -0.14], [0, 0.095, 0.08], [0, 0.09, 0.2], [0, 0.088, 0.24]], (t) => [0.03, 0.044, 0.036, 0.016][Math.round(t * 3)], 8);
    ink(s, 0.65).box(0, 0.075, 0.06, 0.42, 0.012, 0.09).cyl(0, 0.088, 0.238, 0.016, 0.028, 6, { ax: "z", r2: 0.002 });
    s.push().move(0, 0.088, 0.255).turn("z", 0.6).col("#33383a").box(0, -0.07, 0, 0.01, 0.14, 0.005).pop();
    s.col("#4b626f", "glass").ball(0, 0.132, 0.06, 0.026, 6, { half: 1, sz: 1.5 });
    s.pop();
    // Kontrollturm
    s.push().move(0.29, 0, -0.42);
    ink(s, b.stone).box(0.07, -0.05, 0, 0.42, 0.07, 0.28);
    tub(ink(s, c), 0.07, 0.02, 0, 0.4, 0.16, 0.26, 0.012, 0.02, "#7d786c");
    walls(s, 0.07, 0, 0.4, 0.26, (W, i) => {
      panes(s, b, W * 0.9, 0.075, 0.06, i % 2 ? 2 : 5, 0.72);
      s.team(0.6), bar(s, 0, 0.152, W + 0.012, 0.024, 0.008);
    });
    ink(s, c).box(0, 0.16, 0, 0.15, 0.35, 0.15, { top: [0.84, 0.84] });
    walls(s, 0, 0, 0.135, 0.135, (W, i) => {
      s.team(0.6), bar(s, 0, 0.36, W + 0.012, 0.035, 0.008);
      ink(s, b.lamp, 0, "lamp"), quad(s, 0, 0.22, 0.03, 0.1, 0.006);
    });
    ink(s, "#4a5052").cyl(0, 0.5, 0, 0.09, 0.03, 8, { r2: 0.13 }).cyl(0, 0.53, 0, 0.1, 0.09, 8, { r2: 0.134, cap: false });
    s.rep(8, (i) => {
      s.push().turn("y", ((i + 0.5) / 8) * TAU);
      ink(s, "#7d9a8c", 0.06, "lamp").plate([[-0.034, 0.535, 0.097], [0.034, 0.535, 0.097], [0.046, 0.615, 0.125], [-0.046, 0.615, 0.125]], [0, 0, 1]);
      s.pop();
    });
    ink(s, 0.62).cyl(0, 0.62, 0, 0.148, 0.02, 8).cyl(0, 0.64, 0, 0.135, 0.03, 8, { r2: 0.05 });
    s.col("#cfc8b4").cyl(-0.05, 0.655, 0.03, 0.005, 0.14, 4, { cap: false }).col("#ff4a30", "glow").ball(-0.05, 0.8, 0.03, 0.012, 4);
    s.pop();
    // Tankwagen, Tank, Windsack
    car(s, 0.02, -0.27, 0.5, "#a8443a");
    ink(s, "#d8d0ba", 0.03).cyl(0.6, 0.075, -0.33, 0.05, 0.18, 8, { ax: "x", bev: 0.012 }).col(HAZ).cyl(0.67, 0.075, -0.33, 0.052, 0.03, 8, { ax: "x" });
    ink(s, CONC).box(0.64, -0.03, -0.33, 0.03, 0.06, 0.09).box(0.74, -0.03, -0.33, 0.03, 0.06, 0.09);
    s.col("#d8d2be").cyl(0.6, 0, -0.17, 0.008, 0.33, 4, { cap: false });
    s.rep(4, (i) => s.col(i % 2 ? "#e6dfcc" : "#b8542e", "leaf").tube([[0.605 + i * 0.05, 0.31 - i * i * 0.004, -0.17], [0.655 + i * 0.05, 0.31 - (i + 1) ** 2 * 0.004, -0.17]], (t) => 0.032 - (i + t) * 0.0045, 6, { cap: false }));
    const r = make();
    ink(r, IRON).cyl(0, 0, 0, 0.008, 0.05, 5, { cap: false });
    ink(r, 0.75).side([[-0.08, 0.035], [0.08, 0.035], [0.08, 0.08], [-0.08, 0.08]], -0.007, 0.007);
    return hoist(s, -0.78, -0.14, 0.88, { parts: [{ ...part(r, { ground: false }), at: [0.31, 0.665, -0.42], mv: "spin", ax: [0, 1, 0], sp: 1.3 }] });
  };

  /** Seecontainer mit Rippen, Türen im Osten. */
  const container = (s, x, y, z, a, c, l = 0.27) =>
    s.at([x, y, z], () => {
      ink(s, mix(c, "#000000", 0.35)).box(0, 0, 0, l, 0.1, 0.1);
      walls(s, 0, 0, l, 0.1, (W, i) => {
        const n = i % 2 ? 2 : 6;
        s.rep(n, (k) => (ink(s, c, 0.07), quad(s, ((k + 0.5) / n - 0.5) * (W - 0.016), 0.01, ((W - 0.016) / n) * 0.78, 0.08, 0.003)));
      });
      ink(s, c, 0.05), quadTop(s, 0, 0.103, 0, l - 0.014, 0.086);
    }, a);
  /** Poller. */
  const bollard = (s, x, z, y = 0) => ink(s, PITCH, 0, "metal").cyl(x, y, z, 0.014, 0.02, 6, { r2: 0.011, cap: false }).cyl(x, y + 0.02, z, 0.02, 0.01, 6);

  // Hafen: Kaimauern um das Becken mit Schleusentor, Drehkran, Lagerhaus, Container
  DEF.harbor = (s, id) => {
    const b = biomeOf(id),
      c = b.wall[id == "temperate" ? 1 : 0],
      q = "#a19b8d";
    ink(s, q, 0.03).ext([[-0.73, -0.075], [-0.73, -0.47], [-0.34, -0.77], [0.34, -0.77], [0.73, -0.47], [0.73, -0.075]], -0.56, 0.026, { bev: 0.008 });
    for (const g of [-1, 1]) {
      ink(s, q, 0.05).box(g * 0.665, -0.56, 0.21, 0.13, 0.586, 0.58, { bev: 0.008 }).box(g * 0.43, -0.56, 0.55, 0.36, 0.586, 0.1, { bev: 0.008 });
      ink(s, "#c9c2ae", 0.05), quadTop(s, g * 0.614, 0.029, 0.21, 0.022, 0.56);
      s.rep(3, (i) => bollard(s, g * 0.665, 0.06 + i * 0.16, 0.026));
      // Außenseiten: Algen bis zur Flutmarke, Reibhölzer, Band in Spielerfarbe
      for (const [x, z, w, d, i] of [[g * 0.43, 0.55, 0.36, 0.1, 0], [g * 0.665, 0.21, 0.13, 0.58, 2 - g]])
        wall(s, x, z, w, d, i, (W) => {
          ink(s, mix(q, "#2c382c", 0.6), 0.05), quad(s, 0, -0.56, W, 0.43, 0.003);
          ink(s, 0.6), quad(s, 0, -0.045, W, 0.04, 0.004);
          for (const u of [-0.36, 0, 0.36]) ink(s, "#4d4034", 0.12), bar(s, u * W, -0.54, 0.03, 0.54, 0.022);
        });
    }
    // Schleusentor
    ink(s, IRON).box(0, -0.56, 0.55, 0.52, 0.575, 0.05);
    wall(s, 0, 0.55, 0.52, 0.05, 2, () => (hazard(s, 0, -0.03, 0.5, 0.036), ink(s, "#4a5254"), s.rep(5, (k) => bar(s, -0.2 + k * 0.1, -0.5, 0.018, 0.46, 0.014))));
    wall(s, 0, 0.55, 0.52, 0.05, 0, () => (hazard(s, 0, -0.03, 0.5, 0.036), ink(s, "#4a5254"), s.rep(4, (k) => bar(s, 0, -0.5 + k * 0.12, 0.5, 0.02, 0.014))));
    // Kaikante mit Fendern und Leiter
    wall(s, 0, 0, 1.2, -0.15, 0, () => {
      ink(s, mix(q, "#3b4438", 0.55), 0.05);
      quad(s, 0, -0.56, 1.2, 0.42, 0.003);
      ink(s, "#c9c2ae", 0.05), quadTop(s, 0, 0.029, -0.014, 1.2, 0.022);
      s.rep(6, (k) => s.col("#26282a", "dark").cyl(-0.5 + k * 0.2, -0.045, 0.003, 0.036, 0.022, 8, { ax: "z", r2: 0.03 }));
      s.col(HAZ, "metal");
      for (const x of [-0.12, -0.08]) bar(s, x, -0.3, 0.006, 0.32, 0.012);
      s.rep(6, (k) => bar(s, -0.1, -0.27 + k * 0.05, 0.04, 0.006, 0.01));
    });
    s.rep(4, (k) => bollard(s, -0.39 + k * 0.26, -0.1, 0.026));
    // Kranschienen
    ink(s, "#4b4640");
    for (const z of [-0.18, -0.42]) quadTop(s, 0.2, 0.03, z, 0.86, 0.012);
    // Lagerhaus
    ink(s, b.stone, 0.05).box(-0.4, 0, -0.45, 0.5, 0.05, 0.32);
    ink(s, c, 0.05).box(-0.4, 0.05, -0.45, 0.46, 0.19, 0.28);
    walls(s, -0.4, -0.45, 0.46, 0.28, (W, i) => {
      s.push().move(0, 0.05, 0);
      if (i % 2) panes(s, b, 0.2, 0.09, 0.07, 2);
      else {
        for (const x of [-0.12, 0.12]) gate(s, b, x, 0.12, 0.12, i ? "#6d5a48" : 0.5);
        ink(s, b.trim), bar(s, 0, 0.165, W, 0.014, 0.01);
      }
      s.pop();
    });
    s.push().move(-0.4, 0, -0.45).turn("y", -Math.PI / 2);
    ink(s, c, 0.05).side([[-0.14, 0.24], [0.14, 0.24], [0, 0.35]], -0.23, 0.23);
    gable(s, 0.28, 0.46, 0.24, 0.11, 0.6, { end: b.trim, n: 3 });
    if (b.snow) snowcap(s, 0.28, 0.46, 0.24, 0.11, b.snow, 0.62);
    s.pop();
    // Portaldrehkran
    s.push().move(0.2, 0.03, -0.3);
    ink(s, 0.5);
    for (const x of [-0.1, 0.1]) for (const z of [-0.12, 0.12]) beam(s, [x * 1.15, 0, z], [x * 0.7, 0.26, z * 0.6], 0.016);
    for (const x of [-1, 1]) s.box(x * 0.115, 0, 0, 0.05, 0.035, 0.29, { bev: 0.008 });
    ink(s, 0.62).box(0, 0.25, 0, 0.19, 0.035, 0.19, { bev: 0.006 });
    ink(s, IRON).cyl(0, 0.285, 0, 0.06, 0.03, 10);
    s.turn("y", 0.28);
    ink(s, 0.66).box(-0.03, 0.315, 0, 0.2, 0.12, 0.13, { bev: 0.012 });
    ink(s, CONC).box(-0.16, 0.325, 0, 0.07, 0.085, 0.12, { bev: 0.01 });
    s.col("#a08048", "lamp").box(0.066, 0.36, 0.028, 0.03, 0.055, 0.05);
    ink(s, 0.75);
    truss(s, [0.05, 0.42, -0.02], [0.42, 0.84, -0.02], 0.034, 0.014, 5, 0.01);
    ink(s, 0.8);
    beam(s, [-0.09, 0.43, -0.02], [-0.02, 0.66, -0.02], 0.012), beam(s, [0.02, 0.43, -0.02], [-0.02, 0.66, -0.02], 0.01);
    ink(s, PITCH);
    beam(s, [-0.02, 0.66, -0.02], [0.41, 0.85, -0.02], 0.004, 3), beam(s, [-0.02, 0.66, -0.02], [0.23, 0.63, -0.02], 0.004, 3), beam(s, [0.43, 0.83, -0.02], [0.43, 0.47, -0.02], 0.004, 3);
    ink(s, HAZ).box(0.43, 0.43, -0.02, 0.026, 0.045, 0.026);
    s.pop();
    container(s, 0.58, 0.026, -0.2, 0, "#5f8290"), container(s, 0.585, 0.128, -0.205, 0.06, "#a8563c");
    container(s, 0.5, 0.026, -0.36, 0, "#b88a3a"), container(s, 0.1, 0.026, -0.62, 0, "#6d7f4c"), container(s, 0.11, 0.128, -0.62, 0, "#5f8290"), container(s, 0.38, 0.026, -0.56, 0.12, "#8c4038");
    crate(s, -0.08, -0.22, 0.06, "#a07f4e", 0.026), crate(s, -0.02, -0.17, 0.045, "#8a6a42", 0.026), barrel(s, -0.09, -0.31, "#4f6b74", 0.026);
    lantern(s, 0.69, 0.47, 0.18), lantern(s, -0.69, 0.47, 0.18);
    return hoist(s, -0.68, -0.17, 0.93, { sea: 1 });
  };

  // Radarstation: drehende Schüssel auf Betonturm, Leitstand, Funkmast, Kuppel
  DEF.radar = (s, id) => {
    const b = biomeOf(id),
      c = "#b3ad9c";
    plot(s, "#8f8b80", [[-0.66, -0.13], [-0.66, -0.46], [-0.3, -0.74], [0.3, -0.74], [0.7, -0.46], [0.7, -0.13], [0.2, -0.03], [-0.2, -0.03]]);
    // Turm
    ink(s, CONC, 0.03).cyl(0.1, -0.05, -0.49, 0.19, 0.09, 8, { r2: 0.17 });
    ink(s, c).cyl(0.1, 0.04, -0.49, 0.13, 0.4, 8, { r2: 0.085, cap: false });
    s.team(0.6).cyl(0.1, 0.3, -0.49, 0.108, 0.045, 8, { r2: 0.101, cap: false });
    ink(s, IRON).cyl(0.1, 0.44, -0.49, 0.125, 0.018, 8);
    s.rep(4, (i) => s.at([0.1, 0, -0.49], () => ink(s, c, 0.06).side([[0.1, 0.03], [0.2, 0.03], [0.095, 0.3]], -0.012, 0.012), (i * TAU) / 4 + TAU / 8));
    // Leitstand
    s.push().move(-0.3, 0, -0.32);
    ink(s, b.stone).box(0, -0.05, 0, 0.54, 0.08, 0.3);
    tub(ink(s, c, 0.03), 0, 0.03, 0, 0.5, 0.17, 0.26, 0.016, 0.022, "#77736a", 0.95);
    walls(s, 0, 0, 0.49, 0.25, (W, i) => {
      s.team(0.6), bar(s, 0, 0.166, W + 0.012, 0.028, 0.008);
      if (i == 2) return gate(s, b, 0, 0.14, 0.1, "#5f6d60");
      ink(s, "#3a4144"), quad(s, i ? 0 : 0.06, 0.082, W * (i ? 0.7 : 0.66), 0.05, 0.006);
      const n = i ? 3 : 6;
      s.rep(n, (k) => (ink(s, "#6d9c78", 0.12, "lamp"), quad(s, (i ? 0 : 0.06) + ((k + 0.5) / n - 0.5) * W * (i ? 0.68 : 0.64), 0.087, ((W * 0.64) / n) * 0.82, 0.04, 0.009)));
      if (!i) s.push().move(0, 0.03, 0), door(s, b, -0.175, 0.055, 0.1, "#5f6d60"), s.pop();
    });
    ink(s, "#8a8f90", 0.04, "metal").box(-0.14, 0.18, -0.04, 0.1, 0.05, 0.08, { bev: 0.008 }).cyl(0.02, 0.18, -0.05, 0.03, 0.06, 8);
    s.pop();
    // Funkmast
    truss(s, [-0.24, 0.0, -0.64], [-0.24, 0.9, -0.64], 0.055, 0.014, 7, 0.01);
    s.col("#ff4a30", "glow").ball(-0.24, 0.93, -0.64, 0.016, 5).ball(-0.24, 0.46, -0.6, 0.011, 4);
    ink(s, 0.7);
    for (const y of [0.62, 0.72, 0.8]) s.box(-0.24, y, -0.64, 0.17 - (y - 0.62) * 0.4, 0.01, 0.012);
    // Kuppel mit kleiner Antenne
    s.push().move(0.5, 0, -0.32);
    ink(s, CONC, 0.03).cyl(0, -0.05, 0, 0.15, 0.09, 10);
    ink(s, 0.6).cyl(0, 0.04, 0, 0.128, 0.05, 10);
    for (let j = 0; j < 3; j++) {
      const e = (k) => [Math.cos(k * 0.5236) * 0.128, 0.085 + Math.sin(k * 0.5236) * 0.14];
      cyc(10, (a) => {
        const [r0, y0] = e(j),
          [r1, y1] = e(j + 1),
          p = (r, y, t) => [Math.cos(t) * r, y, Math.sin(t) * r];
        ink(s, "#e2ddcd", 0.035).tri(p(r0, y0, a), p(r0, y0, a + 0.628), p(r1, y1, a + 0.314), [Math.cos(a + 0.3), 0.5, Math.sin(a + 0.3)]);
        if (j < 2) ink(s, "#d3cdbb", 0.035).tri(p(r1, y1, a - 0.314), p(r1, y1, a + 0.314), p(r0, y0, a), [Math.cos(a), 0.5, Math.sin(a)]);
      }, j * 0.314);
    }
    s.pop();
    car(s, 0.36, -0.17, 0.1, "#6d7352");
    s.col("#3f4a44").tube([[-0.04, 0.02, -0.36], [0.02, 0.02, -0.4], [0.05, 0.05, -0.44]], 0.01, 4);
    // Schüssel: Mitte im Drehpunkt, Blick nach +x
    const d = make(),
      R = 0.33,
      N = 14,
      V = (i, r, q = 0) => [0.12 + r * r * 0.95 - q, 0.2 + Math.cos((i / N) * TAU) * r, Math.sin((i / N) * TAU) * r];
    ink(d, IRON).cyl(0, 0, 0, 0.09, 0.04, 10, { r2: 0.075 });
    ink(d, 0.55);
    for (const g of [-1, 1]) d.side([[-0.07, 0.03], [0.07, 0.03], [0.035, 0.235], [-0.035, 0.235]], g * 0.08 - 0.012, g * 0.08 + 0.012);
    ink(d, "#8a9092", 0, "metal").cyl(0, 0.2, -0.1, 0.022, 0.2, 7, { ax: "z" }).box(0.04, 0.17, 0, 0.13, 0.06, 0.1, { bev: 0.01 });
    ink(d, CONC).box(-0.12, 0.155, 0, 0.09, 0.09, 0.12, { bev: 0.012 });
    d.push().move(0, 0.2, 0).turn("z", 0.16).move(0, -0.2, 0);
    for (const [a, e, t] of [[0, 0.12, 0.85], [0.12, 0.23, 0.78], [0.23, R, 0.62]])
      d.rep(N, (i) => {
        const o = [1, 0, 0];
        ink(d, t > 0.7 ? "#dcd6c6" : 0.62, 0.04).plate([V(i, a), V(i + 1, a), V(i + 1, e), V(i, e)], o);
        ink(d, 0.5, 0.05).plate([V(i, a, 0.016), V(i + 1, a, 0.016), V(i + 1, e, 0.016), V(i, e, 0.016)], [-1, 0, 0]);
        if (e == R) ink(d, 0.8).plate([V(i, e), V(i + 1, e), V(i + 1, e, 0.016), V(i, e, 0.016)], [0, V(i, 1)[1] - 0.2, V(i, 1)[2]]);
      });
    ink(d, "#cfc8b4");
    for (const i of [0, 4.67, 9.33]) beam(d, V(i, 0.24), [0.37, 0.2, 0], 0.007, 3);
    ink(d, "#3a4144").cyl(0.33, 0.2, 0, 0.022, 0.06, 7, { ax: "x", r2: 0.03 });
    d.pop();
    return hoist(s, -0.7, -0.15, 0.9, { parts: [{ ...part(d, { ground: false }), at: [0.1, 0.458, -0.49], mv: "spin", ax: [0, 1, 0], sp: 0.65 }] });
  };

  // Bohrinsel: Deck auf vier Beinen, Bohrturm, Wohnblock mit Landedeck, Kran, Fackel
  DEF.rig = (s, id) => {
    const b = biomeOf(id),
      Y = 0.34;
    for (const x of [-0.42, 0.42])
      for (const z of [-0.64, -0.22]) {
        ink(s, HAZ, 0.04).cyl(x, -1.2, z, 0.045, 1.05, 8, { cap: false });
        ink(s, "#4d5a48").cyl(x, -0.3, z, 0.048, 0.34, 8, { cap: false });
        ink(s, HAZ, 0.04).cyl(x, 0.04, z, 0.045, Y - 0.04, 8, { cap: false });
        ink(s, PITCH).cyl(x, 0.12, z, 0.047, 0.05, 8, { cap: false });
      }
    ink(s, "#a8842f", 0.05);
    for (const [a, c] of [[[-0.42, -0.22], [0.42, -0.22]], [[-0.42, -0.64], [0.42, -0.64]], [[-0.42, -0.64], [-0.42, -0.22]], [[0.42, -0.64], [0.42, -0.22]]])
      for (const [y, h] of [[-1.05, -0.35], [-0.35, Y - 0.02]]) beam(s, [a[0], y, a[1]], [c[0], h, c[1]], 0.016), beam(s, [c[0], y, c[1]], [a[0], h, a[1]], 0.016);
    // Deck mit Geländer
    ink(s, "#6b6f6c", 0.03).box(0, Y - 0.05, -0.43, 0.98, 0.05, 0.56);
    ink(s, "#8f8d80", 0.03).box(0, Y, -0.43, 1.02, 0.025, 0.59);
    walls(s, 0, -0.43, 1.02, 0.59, (W) => {
      hazard(s, 0, Y + 0.001, W, 0.022, 0.002);
      ink(s, HAZ);
      bar(s, 0, Y + 0.075, W, 0.007, 0.007, -0.012);
      const n = W > 0.8 ? 7 : 4;
      s.rep(n + 1, (k) => bar(s, (k / n - 0.5) * (W - 0.01), Y + 0.025, 0.007, 0.054, 0.007, -0.012));
    });
    // Bohrturm
    const D = Y + 0.025;
    ink(s, IRON).box(0.1, D, -0.48, 0.3, 0.07, 0.3, { bev: 0.008 });
    ink(s, 0.72);
    truss(s, [0.1, D + 0.07, -0.48], [0.1, 1.16, -0.48], 0.115, 0.032, 6, 0.012);
    ink(s, 0.6).box(0.1, 0.72, -0.48, 0.15, 0.02, 0.15).box(0.1, 1.155, -0.48, 0.1, 0.03, 0.1);
    s.col("#ff4a30", "glow").ball(0.1, 1.21, -0.48, 0.014, 5);
    ink(s, STEEL, 0, "metal").cyl(0.1, D + 0.07, -0.48, 0.013, 0.66, 6, { cap: false });
    ink(s, HAZ).box(0.1, 0.66, -0.48, 0.05, 0.06, 0.05);
    // Wohnblock, darauf das Landedeck
    ink(s, "#d3ccb9", 0.03).box(-0.36, D, -0.44, 0.28, 0.24, 0.38, { bev: 0.008 });
    walls(s, -0.36, -0.44, 0.28, 0.38, (W, i) => {
      for (const y of [0.03, 0.14]) for (let k = 0; k < 3; k++) y > 0.1 || i || k != 1 ? win(s, { ...b, top: "", lit: 0.8 }, (k - 1) * W * 0.29, D + y, 0.045, 0.05) : (ink(s, 0.5), bar(s, 0, D, 0.055, 0.095, 0.006));
      s.team(0.6), bar(s, 0, D + 0.105, W + 0.012, 0.024, 0.008);
    });
    ink(s, IRON).cyl(-0.36, D + 0.24, -0.43, 0.13, 0.03, 8, { r2: 0.2 });
    ink(s, 0.42).cyl(-0.36, D + 0.27, -0.43, 0.225, 0.02, 8);
    const T = D + 0.294;
    s.col("#e6dfcc");
    const ringT = (r0, r1, y) => cyc(16, (a) => s.plate([[a, r0], [a + TAU / 16, r0], [a + TAU / 16, r1], [a, r1]].map(([v, r]) => [-0.36 + Math.cos(v) * r, y, -0.43 + Math.sin(v) * r]), [0, 1, 0]));
    ringT(0.135, 0.16, T);
    quadTop(s, -0.405, T, -0.43, 0.024, 0.13), quadTop(s, -0.315, T, -0.43, 0.024, 0.13), quadTop(s, -0.36, T, -0.43, 0.07, 0.024);
    s.rep(8, (i) => ink(s, "#6fae7c", 0, "lamp").box(-0.36 + Math.cos((i / 8) * TAU) * 0.212, D + 0.29, -0.43 + Math.sin((i / 8) * TAU) * 0.212, 0.016, 0.012, 0.016));
    // Tanks, Rohre, Kran
    ink(s, "#d8d0ba", 0.04).cyl(0.36, D, -0.6, 0.065, 0.15, 10, { bev: 0.012 }).cyl(0.36, D, -0.45, 0.065, 0.15, 10, { bev: 0.012 });
    s.team(0.6);
    for (const z of [-0.6, -0.45]) s.cyl(0.36, D + 0.06, z, 0.067, 0.03, 10, { cap: false });
    ink(s, "#8a5a3c", 0.05, "metal");
    for (const [x, z] of [[-0.12, -0.62], [-0.12, -0.55]]) s.tube([[x, D, z], [x, D + 0.08, z], [x + 0.1, D + 0.08, z]], 0.014, 5);
    container(s, -0.08, D, -0.23, 0, "#a8563c", 0.22), container(s, 0.17, D, -0.23, 0, "#5f8290", 0.2);
    ink(s, HAZ).cyl(0.42, D, -0.24, 0.035, 0.12, 8).box(0.42, D + 0.12, -0.24, 0.08, 0.06, 0.07, { bev: 0.008 });
    truss(s, [0.42, D + 0.16, -0.24], [0.14, 0.72, -0.2], 0.02, 0.01, 4, 0.008);
    s.col(PITCH), beam(s, [0.14, 0.72, -0.2], [0.14, D + 0.12, -0.2], 0.004, 3);
    // Fackel
    ink(s, IRON);
    truss(s, [0.5, D, -0.4], [0.62, 0.78, -0.36], 0.026, 0.012, 4, 0.009);
    const f = make();
    f.col("#ff7a1e", "glow").ball(0, 0.05, 0, 0.035, 6, { sy: 1.8, rough: 0.2 }).col("#ffd070", "glow").ball(0.004, 0.035, 0.004, 0.024, 5, { sy: 1.8 });
    // Treppe zum Anleger
    s.col(HAZ, "metal"), beam(s, [-0.52, Y, -0.2], [-0.52, -0.3, -0.2], 0.007), beam(s, [-0.52, Y, -0.26], [-0.52, -0.3, -0.26], 0.007);
    s.rep(8, (k) => beam(s, [-0.52, 0.28 - k * 0.075, -0.2], [-0.52, 0.28 - k * 0.075, -0.26], 0.005, 3));
    return hoist(s, -0.47, -0.67, 1.08, {
      sea: 1,
      y: D,
      parts: [{ ...part(f, { ao: 0 }), at: [0.62, 0.78, -0.36], mv: "sway", ax: [0.6, 0, 1], sp: 0.12, ph: 1 }],
      lights: [[0.62, 0.86, -0.36, 2.4, 2.6, 1.2, 0.4]],
    });
  };

  // ---------- Hauptquartiere ----------
  const GOLD = "#d8a54a";
  /** Leuchtturm am Ort at mit Ringen in Weiß und c, Umlauf und Laterne. Liefert
   *  [brennende Linse, Licht, Ort der Flamme, dunkle Linse]. ray eines Modells: Ort und Stärke des Leuchtfeuers. */
  const pharos = (s, b, at, c) => {
    s.push().move(...at);
    const R = (y) => 0.125 - 0.045 * (y / 1.14),
      T = [0.1, 0.42, 0.57, 0.72, 0.87, 1.02, 1.14];
    ink(s, "#a39c8c", 0.04).cyl(0, -0.05, 0, 0.155, 0.16, 8, { bev: 0.012 });
    s.rep(6, (i) => ink(s, i % 2 ? c : "#e9e2d0").cyl(0, T[i], 0, R(T[i]), T[i + 1] - T[i], 12, { r2: R(T[i + 1]), cap: false }));
    s.rep(5, (k) => s.push().turn("y", k * 0.9 - 0.7).move(0, 0, R(0.5 + k * 0.13) * 0.985) && (win(s, b, 0, 0.46 + k * 0.13, 0.026, 0.05), s.pop()));
    ink(s, "#a39c8c").cyl(0, 1.12, 0, 0.082, 0.04, 12, { r2: 0.13 }).cyl(0, 1.16, 0, 0.134, 0.014, 12);
    ink(s, "#3f474a", 0, "metal");
    cyc(8, (a) => beam(s, [Math.cos(a) * 0.126, 1.17, Math.sin(a) * 0.126], [Math.cos(a) * 0.126, 1.225, Math.sin(a) * 0.126], 0.004, 3));
    s.tube(cyc(9, (a, i) => [Math.cos(i * 0.7854) * 0.126, 1.225, Math.sin(i * 0.7854) * 0.126]), 0.005, 3, { cap: false });
    ink(s, "#e9e2d0").cyl(0, 1.174, 0, 0.076, 0.03, 8);
    ink(s, "#3f474a", 0, "metal"), cyc(8, (a) => beam(s, [Math.cos(a) * 0.07, 1.2, Math.sin(a) * 0.07], [Math.cos(a) * 0.07, 1.325, Math.sin(a) * 0.07], 0.005, 3));
    ink(s, c).cyl(0, 1.32, 0, 0.1, 0.018, 12).cyl(0, 1.338, 0, 0.094, 0.045, 12, { r2: 0.052, cap: false }).cyl(0, 1.383, 0, 0.052, 0.04, 12, { r2: 0.01, cap: false });
    s.col(GOLD, "metal").ball(0, 1.432, 0, 0.018, 6).cyl(0, 1.44, 0, 0.004, 0.07, 4);
    s.pop();
    const lens = (on) => {
      const l = make();
      ink(l, "#6d6250", 0, "metal").box(0, 0, 0, 0.06, 0.086, 0.034);
      on ? l.col("#ffd98c", "glow") : ink(l, "#7e979c", 0.05, "glass");
      for (const g of [-1, 1]) l.plate(cyc(8, (a) => [Math.cos(a) * 0.026, 0.043 + Math.sin(a) * 0.036, g * 0.019]), [0, 0, g]);
      return { ...part(l, { ao: 0 }), at: [at[0], at[1] + 1.215, at[2]], on, ...(on && { mv: "spin", ax: [0, 1, 0], sp: 1.1 }) };
    };
    return [lens(1), [at[0], at[1] + 1.27, at[2], 3.4, 2.6, 2, 1.1], [at[0], at[1] + 1.26, at[2]], lens(0)];
  };
  // Meridian: Admiralität mit Säulenhalle, Eckbauten, Signalmast und Leuchtturm
  DEF.hq1 = (s, id) => {
    const b = { ...biomeOf(id), top: "", lit: 0.85, lamp: "#a58448" },
      ar = { ...b, top: "hip" }, // mit Bogen
      c = "#d6cbb2",
      st = "#a39c8c",
      W0 = b.trim,
      G = 0.06;
    plot(s, st, [[-0.78, -0.13], [-0.78, -0.44], [-0.38, -0.76], [0.38, -0.76], [0.78, -0.44], [0.78, -0.13], [0.32, 0.02], [-0.32, 0.02]], 0.026);
    plot(s, "#bdb5a2", [[-0.71, -0.15], [-0.71, -0.48], [-0.42, -0.72], [0.42, -0.72], [0.71, -0.48], [0.71, -0.15]], G);
    s.rep(3, (i) => ink(s, "#cbc4b2", 0.03).box(0, 0, -0.16 + i * 0.03, 0.36 + i * 0.05, 0.052 - i * 0.013, 0.06));
    /** Flügel: zwei Stockwerke, Eckquader, Gesimse; n = Fensterachsen [Süd/Nord, Ost/West]. */
    const wing = (x, z, w, d, h, n, skip = []) => {
      ink(s, c, 0.02).box(x, G, z, w, h, d);
      ink(s, st, 0.04).box(x, G, z, w + 0.02, 0.03, d + 0.02);
      ink(s, W0).box(x, G + 0.146, z, w + 0.014, 0.011, d + 0.014).box(x, G + h - 0.026, z, w + 0.036, 0.026, d + 0.036);
      walls(s, x, z, w, d, (W, i) => {
        if (skip.includes(i)) return;
        s.push().move(0, G, 0);
        for (const g of [-1, 1]) for (let k = 0; k < 4; k++) ink(s, W0), quad(s, g * (W / 2 - (k % 2 ? 0.009 : 0.014)), 0.034 + (k * (h - 0.064)) / 4, k % 2 ? 0.018 : 0.028, (h - 0.064) / 4 - 0.008, 0.004);
        const m = n[i % 2];
        for (let k = 0; k < m; k++) {
          const u = ((k + 0.5) / m - 0.5) * (W - 0.05);
          if (i == 0 && m > 5 && Math.abs(u) < 0.17) continue;
          win(s, ar, u, 0.048, 0.042, 0.08), win(s, b, u, 0.178, 0.042, 0.07);
          if (h > 0.34 && i != 2) win(s, b, u, 0.28, 0.034, 0.034);
        }
        s.pop();
      });
    };
    wing(0, -0.44, 0.92, 0.26, 0.29, [9, 2], [1, 3]);
    hip(s, 0, -0.44, 0.92, 0.26, G + 0.29, 0.14, 0.58, { n: 3, o: 0.03, tw: 0.76, td: 0.012 });
    for (const x of [-0.27, 0.27])
      s.at([x, G + 0.305, -0.345], () => {
        ink(s, c).box(0, 0, 0, 0.07, 0.06, 0.09);
        gable(s, 0.07, 0.1, 0.06, 0.034, 0.62, { n: 1, o: 0.012, th: 0.012, end: W0 });
        s.move(0, 0, 0.0455), win(s, ar, 0, 0.01, 0.034, 0.044);
      });
    for (const x of [-0.14, 0.14]) chim(s, { ...b, brick: c }, x, -0.46, 0.43, 0.13, 0.045);
    // Säulenhalle mit Giebel
    ink(s, c).box(0, G, -0.29, 0.3, 0.26, 0.05);
    wall(s, 0, -0.29, 0.3, 0.05, 0, () => {
      ink(s, W0), arch(s, 0, G, 0.1, 0.19, 0.004, 4);
      ink(s, b.lamp, 0, "lamp"), arch(s, 0, G + 0.02, 0.078, 0.16, 0.007, 4);
      ink(s, 0.42), quad(s, -0.0195, G, 0.037, 0.118, 0.01), quad(s, 0.0195, G, 0.037, 0.118, 0.01);
      for (const g of [-1, 1]) win(s, ar, g * 0.09, G + 0.05, 0.036, 0.08), win(s, b, g * 0.09, G + 0.178, 0.036, 0.05);
    });
    for (const x of [-0.145, -0.05, 0.05, 0.145]) {
      ink(s, W0).cyl(x, G, -0.187, 0.0175, 0.212, 8, { r2: 0.014, cap: false });
      s.box(x, G + 0.21, -0.187, 0.042, 0.014, 0.042);
    }
    ink(s, W0).box(0, G + 0.224, -0.225, 0.36, 0.034, 0.12);
    s.push().move(0, 0, -0.225);
    ink(s, c).side([[-0.17, G + 0.258], [0.17, G + 0.258], [0, G + 0.35]], -0.12, 0.056);
    gable(s, 0.34, 0.115, G + 0.258, 0.092, 0.62, { n: 2, o: 0.014, th: 0.016, end: W0 });
    s.col(GOLD, "metal"), disc(s, 0, G + 0.293, 0.026, 0.059, 10);
    ink(s, 0.35), line(s, 0, G + 0.271, 0, G + 0.315, 0.007, 0.062), line(s, -0.02, G + 0.293, 0.02, G + 0.293, 0.007, 0.062);
    s.pop();
    // Eckbauten
    for (const g of [-1, 1]) {
      const x = g * 0.555;
      wing(x, -0.42, 0.23, 0.32, 0.37, [2, 3], [g > 0 ? 3 : 1]);
      hip(s, x, -0.42, 0.23, 0.32, G + 0.37, 0.13, 0.62, { n: 2, o: 0.024, tw: 0.11, td: 0.2, p: 0.72 });
      ink(s, W0).box(x, G + 0.51, -0.42, 0.13, 0.014, 0.22);
      s.col(GOLD, "metal");
      for (const z of [-0.51, -0.33]) s.cyl(x, G + 0.524, z, 0.012, 0.03, 5, { r2: 0.003, cap: false });
      if (b.snow) s.col(b.snow).box(x, G + 0.524, -0.42, 0.12, 0.012, 0.21);
      // Hecke, Kanone, Laterne
      ink(s, b.leaf, 0.05, "leaf").box(g * 0.45, G, -0.17, 0.42, 0.036, 0.034, { top: [0.98, 0.7] });
      ink(s, W0).box(g * 0.225, G, -0.17, 0.036, 0.06, 0.036), s.ball(g * 0.225, G + 0.074, -0.17, 0.017, 5);
      ink(s, PITCH, 0, "metal").cyl(g * 0.33, G + 0.035, -0.255, 0.016, 0.1, 6, { ax: "z", r2: 0.011 });
      ink(s, "#6d4a34").box(g * 0.33, G, -0.245, 0.05, 0.03, 0.05);
    }
    const [{ on, ...lens }, light, ray] = pharos(s, ar, [0.29, 0, -0.63], 0.62); // brennt immer: Fällt das Hauptquartier, ist die Partie vorbei
    // Signalmast mit Flaggen auf dem Ostbau
    ink(s, "#cfc8b4"), beam(s, [0.555, 0.58, -0.42], [0.555, 0.9, -0.42], 0.008), beam(s, [0.46, 0.82, -0.42], [0.65, 0.82, -0.42], 0.006);
    ["#c9a23c", "#b5483a", "#e6dfcc", "#4a6f94", "#c9a23c", "#b5483a"].forEach((q, i) => {
      const g = i < 3 ? -1 : 1,
        y = 0.8 - (i % 3) * 0.055,
        x = 0.555 + g * (0.085 - (i % 3) * 0.018);
      ink(s, q, 0.04).plate([[x, y, -0.415], [x + 0.04, y - 0.008, -0.41], [x + 0.04, y - 0.036, -0.41], [x, y - 0.044, -0.415]], [0, 0, 1], 1);
    });
    // Rand: Ankerdenkmal und Rundbeet
    ink(s, st).box(0.73, -0.04, 0.45, 0.11, 0.075, 0.09, { top: [0.85, 0.85] });
    s.col("#33393c", "metal");
    beam(s, [0.73, 0.03, 0.45], [0.73, 0.17, 0.45], 0.01, 5), beam(s, [0.695, 0.145, 0.45], [0.765, 0.145, 0.45], 0.007, 4);
    s.tube([[0.675, 0.09, 0.45], [0.69, 0.055, 0.45], [0.73, 0.04, 0.45], [0.77, 0.055, 0.45], [0.785, 0.09, 0.45]], 0.009, 4);
    ink(s, st).cyl(-0.73, -0.04, 0.45, 0.075, 0.065, 9);
    puff(s, -0.73, 0.07, 0.45, 0.055, b.leaf, { sy: 1.3, q: 9 });
    return hoist(s, -0.41, -0.43, 1.4, {
      y: 0.42,
      l: 0.58,
      h: 0.33,
      art: 1,
      parts: [lens],
      lights: [light, [0, 0.2, -0.12, 1.2, 1.3, 0.9, 0.45]],
      ray: [...ray, 0.5],
    });
  };

  // Cinder: Hüttenwerk und Festung mit Hochofenschlot, Bergfried, laufendem Zahnrad und Geschütztürmen
  DEF.hq2 = (s, id) => {
    const b = { ...biomeOf(id), top: "", lit: 0.9, lamp: "#b8702c" },
      c = "#6d6864",
      c2 = "#57534f",
      st = "#4c5256",
      HOT = "#ff6a1c";
    plot(s, "#5f5b57", [[-0.79, -0.13], [-0.79, -0.44], [-0.38, -0.75], [0.38, -0.75], [0.79, -0.44], [0.79, -0.13], [0.34, 0.02], [-0.34, 0.02]], 0.03);
    /** Glutspalt im Wandsystem. */
    const slit = (x, y, w, h) => (ink(s, "#2a2523"), quad(s, x, y - 0.008, w + 0.016, h + 0.016, 0.004), s.col(HOT, "glow"), quad(s, x, y, w, h, 0.007));
    // Sockelmassiv mit schrägen Wänden, Strebepfeilern und Brüstung
    ink(s, c, 0.03).box(0, -0.05, -0.44, 1.14, 0.38, 0.46, { top: [0.95, 0.88] });
    ink(s, 0.5).box(0, 0.33, -0.44, 1.11, 0.04, 0.43, { bev: 0.008 });
    tub(ink(s, st, 0.04), 0, 0.37, -0.44, 1.06, 0.05, 0.39, 0.03, 0.035, "#4a4744");
    walls(s, 0, -0.44, 1.14, 0.46, (W, i) => {
      s.push().turn("x", -0.072);
      const n = i % 2 ? 2 : 5;
      for (let k = 0; k <= n; k++) {
        const u = (k / n - 0.5) * (W - 0.12);
        if (i == 0 && Math.abs(u) < 0.15) continue;
        ink(s, c2, 0.05).side([[u - 0.024, -0.03], [u + 0.024, -0.03], [u + 0.018, 0.3], [u - 0.018, 0.3]], -0.02, 0.03);
        ink(s, st, 0, "metal"), bar(s, u, 0.24, 0.03, 0.05, 0.034);
      }
      ink(s, mix(c, "#000000", 0.25));
      for (const y of [0.11, 0.2]) quad(s, 0, y, W * 0.97, 0.007, 0.003);
      if (i == 2) for (const u of [-0.31, 0, 0.31]) slit(u, 0.14, 0.1, 0.022);
      s.pop();
    });
    // Tor, daneben Ofenmäuler
    wall(s, 0, -0.44, 1.14, 0.46, 0, () => {
      ink(s, st, 0.03).side([[-0.16, 0], [0.16, 0], [0.16, 0.2], [0.11, 0.26], [-0.11, 0.26], [-0.16, 0.2]], -0.04, 0.034, { bev: 0.01 });
      ink(s, "#393c3e"), quad(s, 0, 0.0, 0.22, 0.17, 0.0345);
      s.rep(4, (k) => (ink(s, 0.5, 0.08), quad(s, -0.0795 + k * 0.053, 0.03, 0.047, 0.13, 0.037)));
      hazard(s, 0, 0.004, 0.21, 0.022, 0.037);
      s.col(HOT, "glow"), quad(s, 0, 0.19, 0.17, 0.016, 0.0355);
      for (const g of [-1, 1]) s.col("#c9b27a", "lamp").box(g * 0.135, 0.17, 0.04, 0.024, 0.03, 0.02);
      for (const u of [0.255, 0.425, -0.255, -0.425]) {
        ink(s, st), arch(s, u, 0.03, 0.105, 0.14, -0.002, 4);
        s.col(u > 0 ? HOT : "#e2541a", "glow"), arch(s, u, 0.035, 0.08, 0.118, 0.001, 4);
        ink(s, "#2f2a28");
        for (const v of [-0.026, 0, 0.026]) quad(s, u + v, 0.03, 0.008, 0.13, 0.004);
        quad(s, u, 0.085, 0.09, 0.008, 0.004);
      }
    });
    // Eckbastionen mit Zwillingsgeschützen
    for (const g of [-1, 1]) {
      s.push().move(g * 0.62, 0, -0.33);
      ink(s, c, 0.04).cyl(0, -0.05, 0, 0.17, 0.33, 8, { r2: 0.14, cap: false });
      ink(s, st).cyl(0, 0.28, 0, 0.155, 0.035, 8, { bev: 0.008 });
      ink(s, 0.62).cyl(0, 0.1, 0, 0.162, 0.035, 8, { r2: 0.158, cap: false });
      ink(s, st).cyl(0, 0.315, 0, 0.085, 0.02, 8);
      s.turn("y", g > 0 ? 0.75 : 2.4);
      ink(s, 0.62).box(-0.01, 0.335, 0, 0.15, 0.07, 0.13, { bev: 0.018, top: [0.8, 0.84] });
      ink(s, PITCH, 0, "metal");
      for (const z of [-0.03, 0.03]) s.cyl(0.05, 0.368, z, 0.012, 0.15, 6, { ax: "x", r2: 0.01 }).cyl(0.18, 0.368, z, 0.016, 0.025, 6, { ax: "x" });
      s.pop();
    }
    // Bergfried
    s.push().move(-0.17, 0, -0.47);
    ink(s, c, 0.03).box(0, 0.38, 0, 0.46, 0.3, 0.32, { top: [0.88, 0.88] });
    ink(s, 0.55).box(0, 0.66, 0, 0.44, 0.035, 0.31, { bev: 0.01 });
    ink(s, c2, 0.03).box(0, 0.695, 0, 0.4, 0.1, 0.27, { top: [0.9, 0.86] });
    walls(s, 0, 0, 0.385, 0.255, (W, i) => {
      ink(s, "#2f2c2a"), quad(s, 0, 0.72, W * 0.86, 0.04, 0.003);
      const n = i % 2 ? 4 : 6;
      s.rep(n, (k) => (ink(s, "#c98a3a", 0.1, "lamp"), quad(s, ((k + 0.5) / n - 0.5) * W * 0.84, 0.725, ((W * 0.84) / n) * 0.8, 0.03, 0.006)));
    });
    ink(s, 0.62).box(0, 0.795, 0, 0.38, 0.03, 0.25, { bev: 0.012 });
    walls(s, 0, 0, 0.44, 0.3, (W, i) => {
      ink(s, c2, 0.04);
      for (const g of [-1, 1]) s.side([[g * W * 0.42 - 0.025, 0.37], [g * W * 0.42 + 0.025, 0.37], [g * W * 0.42 + 0.025, 0.62], [g * W * 0.42 - 0.025, 0.64]], -0.05, 0.03);
      if (i) for (const y of [0.45, 0.53]) slit(0, y, W * 0.4, 0.022);
      else {
        ink(s, "#2a2523"), disc(s, 0, 0.525, 0.13, 0.004, 12);
        s.col(HOT, "glow"), disc(s, 0, 0.525, 0.098, 0.007, 12);
      }
    });
    ink(s, "#8a9092", 0, "metal").cyl(0.12, 0.825, 0.02, 0.006, 0.16, 4, { cap: false }).cyl(0.15, 0.825, -0.05, 0.005, 0.11, 4, { cap: false });
    s.col("#ff4a30", "glow").ball(0.12, 0.995, 0.02, 0.012, 4);
    s.col("#d8c48a", "lamp").cyl(-0.06, 0.835, 0.1, 0.028, 0.04, 8, { ax: "z", r2: 0.034 });
    ink(s, st).cyl(-0.06, 0.835, 0.06, 0.02, 0.04, 8, { ax: "z", r2: 0.03 });
    s.pop();
    // Schlot: Ringe, Glut in Schlitzen und an der Mündung
    s.push().move(0.29, 0, -0.58);
    const R = (y) => 0.108 + 0.075 * (1 - y / 1.5) ** 1.7,
      T = [0.3, 0.62, 0.7, 0.98, 1.06, 1.34, 1.46];
    ink(s, c2, 0.04).cyl(0, -0.05, 0, 0.19, 0.4, 12, { r2: R(0.35) });
    s.rep(6, (i) => ink(s, i % 2 ? 0.62 : i == 0 ? c : "#625a55", 0.03).cyl(0, T[i], 0, R(T[i]) + (i % 2) * 0.006, T[i + 1] - T[i], 12, { r2: R(T[i + 1]) + (i % 2) * 0.006, cap: false }));
    ink(s, st, 0, "metal");
    for (const y of [0.45, 0.84, 1.2]) s.cyl(0, y, 0, R(y) + 0.009, 0.022, 12, { cap: false });
    ink(s, "#3a3533").cyl(0, 1.44, 0, R(1.44) + 0.004, 0.05, 12, { r2: 0.135, cap: false });
    cyc(12, (a) => {
      const p = (r, y, t) => [Math.cos(t) * r, y, Math.sin(t) * r],
        e = a + TAU / 12;
      ink(s, "#4a423e", 0.05).plate([p(0.135, 1.49, a), p(0.135, 1.49, e), p(0.1, 1.49, e), p(0.1, 1.49, a)], [0, 1, 0]);
      s.col("#ff8a30", "glow").plate([p(0.1, 1.49, a), p(0.1, 1.49, e), p(0.09, 1.44, e), p(0.09, 1.44, a)], [-Math.cos(a), 0.2, -Math.sin(a)]);
    });
    s.col("#ffb050", "glow").plate(cyc(12, (a) => [Math.cos(a) * 0.092, 1.445, Math.sin(a) * 0.092]), [0, 1, 0]);
    s.rep(10, (k) => {
      s.push().turn("y", ((k % 5) - 2) * 0.62).move(0, 0, R(k < 5 ? 0.52 : 0.9) - 0.002);
      s.col(HOT, "glow"), quad(s, 0, k < 5 ? 0.5 : 0.88, 0.022, 0.09, 0.004);
      s.pop();
    });
    s.pop();
    // Rohre
    ink(s, "#7a4f3a", 0.05, "metal").tube([[0.02, 0.5, -0.62], [0.12, 0.5, -0.66], [0.2, 0.5, -0.64]], 0.036, 7).tube([[0.46, 0.4, -0.36], [0.46, 0.5, -0.38], [0.44, 0.55, -0.44], [0.36, 0.55, -0.5]], 0.028, 7).tube([[0.53, 0.4, -0.46], [0.53, 0.46, -0.48], [0.4, 0.46, -0.56]], 0.022, 6);
    ink(s, "#5a4a42", 0.05).cyl(-0.5, 0.38, -0.52, 0.04, 0.2, 8, { r2: 0.03, cap: false }).cyl(-0.5, 0.38, -0.4, 0.04, 0.16, 8, { r2: 0.03, cap: false });
    s.col(HOT, "glow").cyl(-0.5, 0.575, -0.52, 0.026, 0.002, 8).cyl(-0.5, 0.535, -0.4, 0.026, 0.002, 8);
    // Panzersperren am Rand
    ink(s, "#5d4a42", 0.06, "metal");
    for (const x of [-0.73, 0.73]) for (const [u, v] of [[0.06, 0.035], [-0.06, 0.035], [0, -0.065]]) beam(s, [x - u, 0, 0.46 - v], [x + u, 0.12, 0.46 + v], 0.013);
    if (b.snow) s.col(b.snow), quadTop(s, -0.17, 0.827, -0.47, 0.34, 0.21), quadTop(s, 0, 0.388, -0.44, 0.98, 0.31);
    // Zahnrad vor der Glut
    const w = make(),
      N = 24,
      Q = (i, r, z) => [Math.cos((i / N) * TAU) * r, Math.sin((i / N) * TAU) * r, z];
    s.smoke = [[0.29, 1.52, -0.58]];
    w.rep(N, (i) => {
      const r = i % 2 ? 0.155 : 0.125,
        a = Q(i + (i % 2 ? 0.12 : -0.12), r, 0),
        e = Q(i + (i % 2 ? 0.88 : 1.12), r, 0),
        f = (p, z) => [p[0], p[1], z],
        o = Q(i + 0.5, 1, 0);
      ink(w, 0.72, 0.05).plate([Q(i, 0.082, 0.018), Q(i + 1, 0.082, 0.018), f(e, 0.018), f(a, 0.018)], [0, 0, 1]);
      ink(w, 0.42, 0.05).plate([f(a, 0.018), f(e, 0.018), f(e, -0.012), f(a, -0.012)], o).plate([Q(i, 0.082, 0.018), Q(i + 1, 0.082, 0.018), Q(i + 1, 0.082, -0.012), Q(i, 0.082, -0.012)], o.map((v) => -v));
      if (i % 2) w.plate([f(e, 0.018), f(e, -0.012), f(Q(i + 0.88, 0.125, 0), -0.012), f(Q(i + 0.88, 0.125, 0), 0.018)], Q(i + 3, 1, 0)).plate([f(a, 0.018), f(a, -0.012), f(Q(i + 0.12, 0.125, 0), -0.012), f(Q(i + 0.12, 0.125, 0), 0.018)], Q(i - 3, 1, 0));
    });
    w.rep(3, (i) => (w.push().turn("z", (i * Math.PI) / 3), ink(w, 0.6).box(0, -0.0125, 0.003, 0.17, 0.025, 0.022), w.pop()));
    ink(w, GOLD, 0, "metal").cyl(0, 0, 0, 0.034, 0.026, 8, { ax: "z", bev: 0.006 });
    return hoist(s, -0.36, -0.54, 1.42, {
      y: 0.7,
      l: 0.56,
      h: 0.34,
      art: 2,
      parts: [{ ...part(w, { ground: false }), at: [-0.17, 0.525, -0.3], mv: "spin", ax: [0, 0, 1], sp: 0.5 }],
      lights: [[0.29, 1.56, -0.58, 3, 2.8, 1, 0.3], [0.32, 0.14, -0.08, 1.6, 2.2, 0.8, 0.22], [-0.32, 0.14, -0.08, 1.6, 2, 0.7, 0.2]],
    });
  };

  // ---------- Beiwerk ----------
  // Kiste, Mine, Tonne, Kutter, Wrack, Windrad, Leuchtturm und Container stehen um den Ursprung.
  /** Offene Truhe mit Goldschein. */
  const chest = (s, x, y, z, a) =>
    s.at([x, y, z], () => {
      const w = "#6b4630";
      ink(s, w, 0.05).box(0, 0, 0, 0.15, 0.065, 0.095);
      s.col("#ffc04a", "glow").box(0, 0.05, 0, 0.13, 0.022, 0.075, { top: [0.7, 0.6] });
      s.push().move(0, 0.065, -0.047).turn("x", -1.05);
      ink(s, w, 0.05).side([[-0.075, 0], [0.075, 0], [0.075, 0.03], [0.05, 0.045], [-0.05, 0.045], [-0.075, 0.03]], 0, 0.095);
      s.col(GOLD, "metal").box(-0.05, 0, 0.0475, 0.014, 0.049, 0.099).box(0.05, 0, 0.0475, 0.014, 0.049, 0.099).pop();
      s.box(-0.05, 0, 0, 0.014, 0.067, 0.099).box(0.05, 0, 0, 0.014, 0.067, 0.099).box(0, 0.035, 0.048, 0.022, 0.026, 0.006);
      s.rep(5, (i) => s.cyl(-0.08 + i * 0.045, 0, 0.075 + (i % 2) * 0.03, 0.012, 0.006, 6));
    }, a);
  /** Bewuchs einer Ruine nach Landschaft: Ranken, Sand, Schnee oder Moos am Fuß; [x, z, Größe]. */
  const wild = (s, id, l) =>
    l.forEach(([x, z, r]) => {
      if (id == "desert") stone(s, x, z, r * 1.5, r * 0.6, "#cfa869", { n: 7, m: 2, k: 5 });
      else if (id == "arctic") stone(s, x, z, r * 1.5, r * 0.6, "#eef3f7", { n: 7, m: 2, k: 5 });
      else puff(s, x, r * 0.5, z, r, { temperate: "#50693a", tropic: "#3f7a38", volcanic: "#5c5f33" }[id], { q: 14 }), blades(s, x + r, z + r * 0.6, 6, r * 1.3, r, "#7a8a45");
    });
  const rubble = (s, c, l) => l.forEach(([x, z, k, a = 0, y = 0]) => s.at([x, y, z], () => ink(s, c, 0.12).box(0, 0, 0, k, k * 0.6, k * 0.75, { bev: k * 0.12, top: [0.92, 0.9] }), a));

  // Tempelruine: Bogen mit leuchtenden Zeichen, geborstene Säulen, Truhe
  DEF.ruins0 = (s, id) => {
    const c = mix(CLIFF[id][0], "#d8ccb0", id == "volcanic" ? 0.1 : 0.2),
      green = id != "desert" && id != "arctic";
    ink(s, c, 0.05).ext([[-0.62, -0.14], [-0.66, -0.46], [-0.32, -0.74], [0.32, -0.74], [0.66, -0.46], [0.5, -0.14], [0.2, -0.08], [-0.3, -0.08]], -0.05, 0.035, { bev: 0.008 });
    ink(s, mix(c, "#ffffff", 0.08), 0.05).ext([[-0.42, -0.24], [-0.5, -0.48], [-0.26, -0.68], [0.26, -0.68], [0.5, -0.5], [0.4, -0.24]], 0.03, 0.075, { bev: 0.008 });
    const shaft = (x, z, h, whole) => {
      ink(s, c, 0.06).box(x, 0.07, z, 0.12, 0.035, 0.12);
      for (let y = 0; y < h - 0.01; y += 0.13) ink(s, c, 0.09).cyl(x, 0.105 + y, z, 0.046, Math.min(0.13, h - y), 8, { r2: 0.043, cap: h - y < 0.14 });
      if (whole) s.box(x, 0.105 + h, z, 0.115, 0.03, 0.115);
      else ink(s, c, 0.1).cyl(x + 0.008, 0.1 + h, z, 0.04, 0.05, 6, { r2: 0.014 });
    };
    shaft(-0.17, -0.55, 0.42, 1), shaft(0.17, -0.55, 0.42, 1), shaft(-0.42, -0.42, 0.48), shaft(0.42, -0.43, 0.2);
    // Bogen aus Keilsteinen
    s.rep(7, (i) => {
      const p = (k, r, z) => [Math.cos((k / 7) * Math.PI) * r, 0.545 + Math.sin((k / 7) * Math.PI) * r * 1.05, z],
        o = [Math.cos(((i + 0.5) / 7) * Math.PI), Math.sin(((i + 0.5) / 7) * Math.PI), 0],
        q = i == 3 ? 0.245 : 0.225;
      ink(s, c, 0.1).plate([p(i, 0.12, -0.5), p(i + 1, 0.12, -0.5), p(i + 1, q, -0.5), p(i, q, -0.5)], [0, 0, 1]).plate([p(i, 0.12, -0.6), p(i + 1, 0.12, -0.6), p(i + 1, q, -0.6), p(i, q, -0.6)], [0, 0, -1]);
      s.plate([p(i, q, -0.5), p(i + 1, q, -0.5), p(i + 1, q, -0.6), p(i, q, -0.6)], o).plate([p(i, 0.12, -0.5), p(i + 1, 0.12, -0.5), p(i + 1, 0.12, -0.6), p(i, 0.12, -0.6)], o.map((v) => -v));
      s.col("#4fd8c0", "glow"), line(s, o[0] * 0.15, 0.545 + o[1] * 0.158, o[0] * 0.195, 0.545 + o[1] * 0.205, 0.014, -0.496);
    });
    // gestürzte Säule, Trümmer, Truhe
    s.push().move(-0.36, 0.075, -0.22).turn("y", 0.25);
    s.rep(3, (i) => ink(s, c, 0.1).cyl(-0.18 + i * 0.128 + (i > 1 ? 0.03 : 0), 0.0, 0, 0.044, 0.12, 8, { ax: "x" }));
    s.pop();
    rubble(s, c, [[0.38, -0.2, 0.09, 0.4], [0.5, -0.28, 0.07, 1.1, 0.02], [0.28, -0.64, 0.08, 0.7, 0.07], [-0.6, -0.3, 0.07, 0.2, 0.02], [0.7, 0.5, 0.07, 0.5], [-0.72, 0.46, 0.06, 0.9]]);
    chest(s, 0, 0.075, -0.42, 0.12);
    // Moos, Sand oder Schnee auf den Platten
    for (const [x, z, k] of [[-0.45, -0.3, 0.15], [0.3, -0.33, 0.12], [0.14, -0.14, 0.09], [-0.16, -0.62, 0.12], [0.5, -0.42, 0.1]])
      blot(s, x, z, k, k * 0.6, Math.abs(x) < 0.4 && z < -0.24 ? 0.079 : 0.039, { temperate: "#5d6b3c", tropic: "#4a6b36", desert: "#c9a468", arctic: "#e6edf2", volcanic: "#4f4a3a" }[id], "matte", 8, 0.35, 0.03);
    wild(s, id, [[-0.56, -0.48, 0.11], [0.56, -0.4, 0.1], [0.02, -0.7, 0.1], [0.72, 0.44, 0.05]]);
    if (green) for (const [x, y, z, l] of [[-0.19, 0.6, -0.49, 0.26], [-0.1, 0.72, -0.49, 0.2], [0.2, 0.55, -0.49, 0.3], [-0.42, 0.55, -0.37, 0.3], [0.13, 0.7, -0.61, 0.3], [-0.15, 0.68, -0.61, 0.34]]) leafy(s, "#4f7a38", 0.1), s.plate([[x - 0.02, y, z], [x + 0.022, y + 0.01, z], [x + 0.03, y - l * 0.5, z + 0.012], [x + 0.004, y - l, z + 0.004], [x - 0.022, y - l * 0.6, z + 0.01]], [0, 0, 1], 1);
    return { parts: [part(s, { smooth: 32 })], lights: [[0, 0.24, -0.36, 1.5, 2, 1.4, 0.5]] };
  };
  // Verfallener Wachturm über einer erleuchteten Luke
  DEF.ruins1 = (s, id) => {
    const c = mix(CLIFF[id][0], "#8a8074", 0.35),
      N = 14,
      H = [0.24, 0.5, 0.72, 0.8, 0.76, 0.84, 0.66, 0.6, 0.44, 0.3, 0.34, 0.16, 0.1, 0.1],
      p = (i, r, y) => [0.05 + Math.cos((i / N) * TAU + 2.24) * r, y, -0.46 + Math.sin((i / N) * TAU + 2.24) * r];
    ink(s, c, 0.05).cyl(0.05, -0.05, -0.46, 0.33, 0.09, 12, { r2: 0.31 });
    s.rep(N, (i) => {
      const a = H[i],
        e = H[(i + 1) % N],
        m = p(i + 0.5, 1, 0),
        o = [m[0] - 0.05, 0, m[2] + 0.46];
      // Steinlagen, an der Bruchkante abgeschnitten
      const q = (u, h) => p(i, 0.26, h).map((v, k) => v + (p(i + 1, 0.26, h)[k] - v) * u),
        cut = (h) => (h - a) / (e - a || 1e-6),
        top = (u) => a + (e - a) * u;
      for (let y = 0.03; y < Math.max(a, e); y += 0.09) {
        const h = y + 0.09,
          u = a > y ? 0 : cut(y),
          v = e > y ? 1 : cut(y);
        ink(s, c, 0.13).plate([q(u, y), q(v, y), q(v, Math.min(h, top(v))), ...(a > h != e > h ? [q(cut(h), h)] : []), q(u, Math.min(h, top(u)))], o);
      }
      ink(s, mix(c, "#000000", 0.12), 0.12).plate([p(i, 0.2, 0.03), p(i + 1, 0.2, 0.03), p(i + 1, 0.2, e), p(i, 0.2, a)], o.map((v) => -v));
      ink(s, mix(c, "#ffffff", 0.15), 0.1).plate([p(i, 0.26, a), p(i + 1, 0.26, e), p(i + 1, 0.2, e), p(i, 0.2, a)], [0, 1, 0]);
      if (i == 2 || i == 5) s.push().move(...p(i + 0.5, 0.254, 0)).turn("y", ((i + 0.5) / N) * TAU + 2.24 - Math.PI / 2), ink(s, "#241f1d"), arch(s, 0, 0.36, 0.05, 0.12, 0.004, 4), s.pop();
    });
    // Luke mit Schein, aufgeklappter Deckel, Laterne
    s.push().move(0.02, 0.04, -0.33).turn("y", 0.2);
    tub(ink(s, "#6a6258"), 0, 0, 0, 0.18, 0.03, 0.16, 0.018, 0.02);
    s.col("#ffb84a", "glow"), quadTop(s, 0, 0.014, 0, 0.143, 0.123);
    s.push().move(0, 0.03, -0.08).turn("x", -1.2), ink(s, "#6b4e38", 0.05).box(0, 0, 0.075, 0.17, 0.016, 0.15).col(PITCH, "metal").box(-0.05, 0.016, 0.075, 0.014, 0.005, 0.15).box(0.05, 0.016, 0.075, 0.014, 0.005, 0.15), s.pop();
    s.pop();
    ink(s, "#6b4e38"), beam(s, [-0.34, 0, -0.26], [-0.34, 0.3, -0.26], 0.011), beam(s, [-0.34, 0.28, -0.26], [-0.25, 0.31, -0.25], 0.008);
    s.col("#ffc860", "glow").box(-0.255, 0.215, -0.25, 0.034, 0.045, 0.034).col(PITCH, "metal").box(-0.255, 0.26, -0.25, 0.044, 0.012, 0.044).box(-0.255, 0.205, -0.25, 0.044, 0.01, 0.044);
    // Mauerrest, Trümmer
    ink(s, c, 0.08).side([[-0.68, -0.04], [-0.4, -0.04], [-0.4, 0.12], [-0.47, 0.1], [-0.53, 0.24], [-0.6, 0.27], [-0.68, 0.16]], -0.56, -0.49, { bev: 0.008 });
    rubble(s, c, [[0.3, -0.18, 0.1, 0.5], [0.42, -0.26, 0.075, 1.2], [0.4, -0.18, 0.05, 0.1], [-0.3, -0.42, 0.08, 0.8], [0.55, -0.4, 0.09, 0.3], [-0.5, -0.32, 0.07, 1.4], [-0.72, 0.44, 0.08, 0.6], [0.74, 0.46, 0.07, 0.3]]);
    wild(s, id, [[0.45, -0.5, 0.12], [-0.3, -0.62, 0.11], [-0.62, -0.4, 0.09], [-0.74, 0.36, 0.05]]);
    if (id != "desert" && id != "arctic") for (const i of [2, 4, 7, 9]) {
      const [x, y, z] = p(i + 0.3, 0.262, H[i] - 0.02);
      leafy(s, "#4f7a38", 0.1), s.plate([[x - 0.03, y, z], [x + 0.03, y - 0.02, z], [x + 0.025, y - 0.18, z], [x - 0.005, y - 0.3, z], [x - 0.035, y - 0.15, z]], [x - 0.05, 0, z + 0.46], 1);
    }
    return { parts: [part(s, { smooth: 30 })], lights: [[0.02, 0.22, -0.3, 1.4, 2.1, 1.3, 0.45], [-0.25, 0.24, -0.22, 1, 1.5, 0.9, 0.3]] };
  };

  // Nachschubkiste mit Rahmen, Gurten und Leuchtfeuer
  DEF.crate = (s) => {
    const c = "#a07c48";
    s.push().turn("y", 0.22);
    ink(s, "#6d5236", 0.1);
    for (const x of [-0.12, 0, 0.12]) s.box(x, 0, 0, 0.04, 0.035, 0.29);
    ink(s, c).box(0, 0.035, 0, 0.35, 0.23, 0.29);
    walls(s, 0, 0, 0.35, 0.29, (W, i) => {
      s.rep(4, (k) => (ink(s, c, 0.12), quad(s, 0, 0.039 + k * 0.057, W - 0.006, 0.052, 0.003)));
      ink(s, "#7d5f3a", 0.06);
      for (const g of [-1, 1]) bar(s, g * (W / 2 - 0.018), 0.036, 0.036, 0.228, 0.01);
      bar(s, 0, 0.036, W - 0.07, 0.03, 0.009), bar(s, 0, 0.234, W - 0.07, 0.03, 0.009);
      if (i % 2) line(s, -W / 2 + 0.045, 0.075, W / 2 - 0.045, 0.225, 0.028, 0.008);
      else ink(s, "#ece4d0"), disc(s, 0, 0.15, 0.05, 0.0065, 12), ink(s, "#b5402e"), quad(s, 0, 0.115, 0.022, 0.07, 0.0085), quad(s, 0, 0.139, 0.07, 0.022, 0.0085);
    });
    s.rep(5, (k) => (ink(s, c, 0.12), quadTop(s, -0.14 + k * 0.07, 0.267, 0, 0.066, 0.285)));
    ink(s, "#4b5a3e");
    for (const x of [-0.095, 0.095]) s.box(x, 0.034, 0, 0.032, 0.237, 0.316, { bev: 0.004 });
    s.col("#c9ccc8", "metal").box(-0.095, 0.27, 0.06, 0.044, 0.008, 0.03).box(0.095, 0.27, 0.06, 0.044, 0.008, 0.03);
    ink(s, PITCH).cyl(0, 0.267, 0, 0.026, 0.02, 7).col("#ffb040", "glow").ball(0, 0.294, 0, 0.018, 6);
    s.pop();
    return { parts: [part(s)], lights: [[0, 0.36, 0, 1.1, 1.6, 1, 0.3]] };
  };
  // Fallschirm: zwölf Bahnen, Leinen laufen über der Last zusammen
  DEF.chute = (s) => {
    const n = 12,
      p = (i, k, r, y) => [Math.cos(((i + k) / n) * TAU) * r, y, Math.sin(((i + k) / n) * TAU) * r];
    s.rep(n, (i) => {
      const L = [[0.5, 0.74], [0.485, 0.87], [0.36, 1.0], [0.18, 1.07], [0.05, 1.085]];
      for (let j = 1; j < L.length; j++) {
        const [r0, y0] = L[j - 1],
          [r1, y1] = L[j];
        for (const g of [0, 0.5]) {
          const q = (k, r, y) => p(i, k, r * (k == 0.5 ? 1.05 : 1), y + (k == 0.5 ? 0.012 : 0)); // Bahn wölbt sich zwischen den Leinen
          ink(s, i % 3 ? "#e2d8bf" : "#c0662f", 0.03).plate([q(g, r0, y0 + (g && j == 1 ? 0.035 : 0)), q(g + 0.5, r0, y0 + (!g && j == 1 ? 0.035 : 0)), q(g + 0.5, r1, y1), q(g, r1, y1)], [Math.cos(((i + g) / n) * TAU), 0.6, Math.sin(((i + g) / n) * TAU)]);
        }
      }
      ink(s, "#5d584c"), beam(s, p(i, 0, 0.5, 0.74), p(i, 0, 0.03, 0.4), 0.0035, 3);
    });
    ink(s, "#5d584c");
    for (const [x, z] of [[0.13, 0.1], [-0.13, 0.1], [0.13, -0.1], [-0.13, -0.1]]) beam(s, [0, 0.41, 0], [x, 0.26, z], 0.005, 3);
    return { parts: [{ ...part(s, { ground: false }), two: 1 }] };
  };
  // Seemine, halb eingetaucht, mit Hörnern und Ankerkette
  DEF.mine = (s) => {
    ink(s, "#3f474a", 0.05, "metal").ball(0, 0, 0, 0.15, 12).cyl(0, -0.012, 0, 0.156, 0.024, 12, { cap: false });
    s.team(0.6).cyl(0, 0.07, 0, 0.137, 0.02, 12, { r2: 0.127, cap: false });
    for (const [n, e] of [[1, 1.57], [5, 0.72], [6, 0.05], [5, -0.7]])
      cyc(n, (a) => {
        const d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)],
          q = (r) => d.map((v) => v * r);
        s.col("#2b3032", "metal"), beam(s, q(0.14), q(0.172), 0.02, 6);
        s.col("#b58a4a", "metal").tube([q(0.17), q(0.2), q(0.206)], (t) => [0.013, 0.012, 0.002][Math.round(t * 2)], 5);
      }, e);
    s.col("#4a4038", "metal").rep(9, (i) => s.push().move(0, -0.2 - i * 0.045, 0).turn("y", (i % 2) * 1.57).box(0, 0, 0, 0.026, 0.05, 0.009).pop());
    return { parts: [part(s, { ground: false })] };
  };

  // Schanzen: sechs Bögen um die Einheit; 1 Erdwall, 2 Sandsäcke, 3 dazu Stacheldraht und Balken
  const dig = (n) => (s, id) => {
    const earth = { temperate: "#6a5138", tropic: "#7a563a", desert: "#b8935e", arctic: "#cfdae2", volcanic: "#4a4344" }[id],
      sack = id == "arctic" ? "#a8aba0" : "#a8946a",
      bag = (a, r, y) =>
        s.at([Math.cos(a) * r, y, Math.sin(a) * r], () => {
          const w = 0.062 + s.rnd() * 0.006;
          ink(s, sack, 0.13).ext([[-0.024, -w], [0.026, -w * 0.95], [0.04, 0], [0.024, w], [-0.026, w * 0.95], [-0.04, 0]], 0, 0.046, { top: [0.72, 0.86] });
        }, a + (s.rnd() - 0.5) * 0.12);
    s.rep(6, (k) => {
      const m = (k * Math.PI) / 3,
        R = [-0.4, -0.27, -0.09, 0.09, 0.27, 0.4].map((d, i) => {
          const e = i % 5 ? 1 : 0.15,
            a = m + d,
            v = 0.94 + s.rnd() * 0.12;
          return [[0.63, -0.01], [0.68, 0.055 * e * v], [0.755, 0.075 * e * v], [0.85, -0.01]].map(([r, y]) => [Math.cos(a) * r * (i % 5 ? 1 : 0.99), y, Math.sin(a) * r]);
        });
      for (let i = 1; i < 6; i++) for (let j = 0; j < 3; j++) ink(s, earth, 0.09).plate([R[i - 1][j], R[i][j], R[i][j + 1], R[i - 1][j + 1]], [0, 1, 0]);
      if (n == 1) return k % 2 ? bag(m - 0.1, 0.71, 0.06) : bag(m + 0.08, 0.715, 0.062);
      for (let y = 0; y < n - 1; y++) s.rep(4 - (y % 2), (i) => bag(m + (i - 1.5 + (y % 2) / 2) * 0.185, 0.7, 0.056 + y * 0.043));
      ink(s, "#6b4e38", 0.12);
      for (const d of [-0.3, -0.1, 0.1, 0.3]) beam(s, [Math.cos(m + d) * 0.65, -0.02, Math.sin(m + d) * 0.65], [Math.cos(m + d) * 0.657, 0.075 + n * 0.02, Math.sin(m + d) * 0.657], 0.011);
      if (n < 3) return;
      // Stacheldraht: Rolle auf Pfählen am Außenrand
      const w = (d, r = 0.805) => [Math.cos(m + d) * r, 0, Math.sin(m + d) * r];
      for (const d of [-0.34, 0, 0.34]) ink(s, "#4f463e"), beam(s, w(d), [w(d)[0], 0.16, w(d)[2]], 0.009);
      ink(s, "#8a8f90", 0, "metal").tube(Array.from({ length: 22 }, (_, i) => {
        const q = w(-0.36 + i * 0.0343, 0.805 + Math.cos(i * 1.9) * 0.028);
        return [q[0], 0.12 + Math.sin(i * 1.9) * 0.034, q[2]];
      }), 0.0045, 3, { cap: false });
    });
    return { parts: [part(s)] };
  };
  DEF.dig1 = dig(1);
  DEF.dig2 = dig(2);
  DEF.dig3 = dig(3);

  // Leuchtturm auf der Klippe mit Wärterhaus; seine Lampe brennt nur, solange Meridian ihn hält
  DEF.lighthouse = (s, id) => {
    const b = biomeOf(id);
    cliff(s, id, [[0.2, -0.47, 0.27, 0.13], [-0.27, -0.45, 0.3, 0.1], [0.5, -0.36, 0.14, 0.09], [-0.02, -0.24, 0.1, 0.05]], { flat: 0.6, pk: 0.6 });
    s.col(b.pave).ext([[-0.46, -0.3], [-0.46, -0.52], [0.22, -0.62], [0.28, -0.36]], 0.02, 0.085);
    const [lens, light, ray, out] = pharos(s, { ...biomeOf(id), top: "hip" }, [0.2, 0.05, -0.47], 0.62);
    house(s, b, -0.24, -0.43, 0.24, 0.17, 1, { ew: 1, y: 0.075, c: "#e6dfcc", roof: 0.62, ch: 1 });
    // Bruchsteinmauer mit Pforte, Ölfässer für die Lampe, Rettungsring
    ink(s, b.stone, 0.08);
    for (const [x, z, w, a] of [[-0.32, -0.245, 0.2, 0.05], [0.3, -0.255, 0.26, -0.08]]) s.at([x, 0, z], () => ink(s, b.stone, 0.08).box(0, -0.03, 0, w, 0.085, 0.04, { bev: 0.01 }), a);
    for (const x of [-0.19, 0.14]) ink(s, "#e6dfcc", 0.04).box(x, -0.03, -0.24, 0.045, 0.14, 0.045, { bev: 0.008 });
    barrel(s, 0.03, -0.34, "#4f6b74", 0.085), barrel(s, 0.075, -0.31, "#6d4a30", 0.085);
    return hoist(s, -0.53, -0.36, 1, { y: 0.02, l: 0.5, h: 0.3, parts: [lens, out], lights: [[...light, 1], [-0.2, 0.3, -0.2, 1.1, 1.1, 0.7, 0.3]], ray });
  };
  // Torhaus des Gezeitenbrechers: zwei Pfeiler mit Hubtor, darüber das Maschinenhaus, davor das Ventilrad.
  // Das Tor hebt sich, sobald es Meridian gehört.
  DEF.gatehouse = (s, id) => {
    const b = { ...biomeOf(id), lit: 0.9, lamp: "#a58448" },
      c = "#a8a294",
      Z = -0.47,
      X = 0.4;
    plot(s, "#8d8778", [[-0.72, -0.16], [-0.72, -0.46], [-0.34, -0.74], [0.34, -0.74], [0.72, -0.46], [0.72, -0.16], [0.3, -0.04], [-0.3, -0.04]]);
    // Rinne und Schwelle
    ink(s, "#37484b", 0.03), quadTop(s, 0, 0.016, Z + 0.02, 0.58, 0.5);
    ink(s, CONC, 0.03);
    for (const g of [-1, 1]) s.box(g * 0.31, -0.05, -0.33, 0.05, 0.1, 0.28, { bev: 0.008 });
    // Pfeiler mit Laufschienen, Leiter und Band in Spielerfarbe
    for (const g of [-1, 1]) {
      ink(s, c, 0.03).box(g * X, -0.05, Z, 0.2, 0.13, 0.32, { bev: 0.01 });
      ink(s, c, 0.03).box(g * X, 0.08, Z, 0.17, 0.62, 0.27, { bev: 0.012, top: [0.95, 0.92] });
      ink(s, IRON, 0, "metal").box(g * (X - 0.092), 0.02, Z + 0.02, 0.016, 0.7, 0.07);
      s.team(0.62).box(g * X, 0.44, Z, 0.18, 0.07, 0.279);
      wall(s, g * X, Z, 0.17, 0.27, 0, () => {
        ink(s, mix(c, "#2c382c", 0.45), 0.05), quad(s, 0, 0.08, 0.168, 0.07, 0.003);
        s.col(HAZ, "metal");
        for (const x of [0.03, 0.062]) bar(s, x, 0.06, 0.006, 0.64, 0.01);
        s.rep(11, (k) => bar(s, 0.046, 0.1 + k * 0.055, 0.032, 0.006, 0.01));
        win(s, b, -0.035, 0.3, 0.036, 0.06), win(s, b, -0.035, 0.56, 0.036, 0.06);
      });
    }
    // Maschinenhaus
    ink(s, CONC, 0.02).box(0, 0.69, Z, 1.02, 0.04, 0.36, { bev: 0.008 });
    tub(ink(s, c, 0.03), 0, 0.73, Z, 0.9, 0.18, 0.27, 0.018, 0.024, "#77736a", 0.97);
    walls(s, 0, Z, 0.89, 0.27, (W, i) => {
      s.team(0.6), bar(s, 0, 0.88, W, 0.026, 0.008);
      s.push().move(0, 0.73, 0);
      panes(s, b, W * 0.92, 0.055, 0.075, i % 2 ? 2 : 7);
      s.pop();
    });
    for (const x of [-0.17, 0.17]) ink(s, IRON, 0.03, "metal").cyl(x, 0.955, Z - 0.05, 0.062, 0.1, 10, { ax: "z" });
    ink(s, "#8a8f90", 0.04, "metal").box(0, 0.89, Z - 0.02, 0.15, 0.08, 0.13, { bev: 0.01 });
    // Meldelampen: rot, solange das Tor zu ist
    const lamp = (col, on) => {
        const l = make();
        for (const g of [-1, 1]) l.col(col, "glow").ball(g * 0.47, 0.955, Z + 0.09, 0.024, 6);
        return { ...part(l, { ao: 0 }), on };
      },
      // Torblatt: Spundwand mit Riegeln und Warnstreifen an der Unterkante
      leaf = (on) => {
        const l = make();
        ink(l, "#6d777a", 0.04, "metal").box(0, 0, 0, 0.6, 0.36, 0.035);
        wall(l, 0, 0, 0.6, 0.035, 0, (W) => {
          ink(l, "#58646a", 0.05);
          l.rep(9, (k) => bar(l, -0.26 + k * 0.065, 0.05, 0.026, 0.3, 0.016));
          ink(l, IRON), bar(l, 0, 0.185, W, 0.022, 0.024), bar(l, 0, 0.335, W, 0.022, 0.024);
          hazard(l, 0, 0.005, W, 0.045, 0.02);
        });
        ink(l, PITCH);
        for (const x of [-0.17, 0.17]) beam(l, [x, 0.36, 0], [x, on ? 0.34 + 0.012 : 0.69, 0], 0.006, 3);
        return { ...part(l), at: [0, on ? 0.33 : 0.012, Z + 0.02], on };
      },
      // Ventilrad auf seinem Bock
      wheel = (on) => {
        const l = make();
        l.col("#b3402e").tube(cyc(13, (a, i) => [Math.cos((i * TAU) / 12) * 0.095, Math.sin((i * TAU) / 12) * 0.095, 0]), 0.011, 5, { cap: false });
        for (let i = 0; i < 3; i++) beam(l, [Math.cos((i * TAU) / 6) * 0.092, Math.sin((i * TAU) / 6) * 0.092, 0], [-Math.cos((i * TAU) / 6) * 0.092, -Math.sin((i * TAU) / 6) * 0.092, 0], 0.007, 4);
        ink(l, IRON, 0, "metal").cyl(0, 0, -0.02, 0.02, 0.045, 8, { ax: "z" });
        return { ...part(l, { ground: false }), at: [0, 0.205, -0.165], on, ...(on && { mv: "spin", ax: [0, 0, 1], sp: 0.35 }) };
      };
    ink(s, IRON, 0.02, "metal").box(0, 0.0, -0.2, 0.07, 0.17, 0.05, { bev: 0.008, top: [0.8, 0.9] }).box(0, 0.165, -0.2, 0.06, 0.075, 0.055, { bev: 0.01 });
    ink(s, "#8a5a3c", 0.05, "metal").tube([[-0.035, 0.05, -0.2], [-0.2, 0.05, -0.2], [-0.24, 0.05, -0.24], [-0.27, 0.05, -0.33]], 0.018, 6);
    ink(s, "#8a5a3c", 0.05, "metal").tube([[0.035, 0.05, -0.2], [0.2, 0.05, -0.2], [0.24, 0.05, -0.24], [0.27, 0.05, -0.33]], 0.018, 6);
    lantern(s, 0.66, -0.24, 0.19), lantern(s, -0.66, -0.24, 0.19);
    crate(s, 0.57, -0.24, 0.055), barrel(s, -0.57, -0.23, "#4f6b74");
    return hoist(s, -0.62, -0.42, 1.12, {
      l: 0.46,
      parts: [leaf(1), leaf(0), wheel(1), wheel(0), lamp("#ff4a30", 0), lamp("#58e07a", 1)],
      lights: [[0, 0.95, -0.2, 1.5, 0.4, 1.9, 0.8, 1], [0, 0.95, -0.2, 1.5, 2.2, 0.35, 0.2, 0], [0, 0.35, -0.1, 1.3, 1.3, 0.9, 0.45]],
    });
  };
  // Wrack: gebrochener Frachter, Bug und Heck verkantet, dazwischen der Boden mit Spanten
  DEF.wreck = (s) => {
    const c = "#7d5a48",
      o = { paint: "#57352b", stripe: 0.02 },
      half = (x, tilt, roll, f) => (s.push().move(x, 0, 0).turn("z", tilt).turn("x", roll), f(), s.pop());
    s.jitter(0.14);
    half(0.38, 0.2, -0.16, () => {
      ink(s, c).hull([[0.4, 0.012, 0.006, -0.12, 0.27], [0.28, 0.085, 0.045, -0.13, 0.22], [0.06, 0.135, 0.11, -0.13, 0.18], [-0.2, 0.14, 0.125, -0.12, 0.17]], o);
      ink(s, "#4f4038").box(0, 0.175, 0, 0.2, 0.03, 0.15);
      ink(s, "#6d5244"), beam(s, [0.18, 0.2, 0], [0.12, 0.52, 0.03], 0.015, 5), beam(s, [0.15, 0.36, 0.02], [-0.06, 0.44, 0.09], 0.01);
    });
    half(-0.38, -0.13, 0.2, () => {
      ink(s, c).hull([[0.16, 0.14, 0.125, -0.12, 0.15], [-0.12, 0.14, 0.12, -0.12, 0.16], [-0.32, 0.1, 0.06, -0.09, 0.19]], o);
      ink(s, "#a89c86").box(-0.12, 0.16, 0, 0.2, 0.11, 0.17).box(-0.13, 0.27, 0, 0.13, 0.08, 0.2);
      walls(s, -0.13, 0, 0.13, 0.2, (W) => s.rep(3, (k) => (ink(s, "#2a2523"), quad(s, (k - 1) * W * 0.3, 0.295, W * 0.2, 0.034))));
      ink(s, "#7d4436").cyl(-0.23, 0.17, 0, 0.045, 0.24, 9, { r2: 0.042 });
    });
    half(0, 0, 0.05, () => {
      ink(s, "#5d463a").hull([[0.2, 0.125, 0.11, -0.12, 0.03], [0.02, 0.13, 0.12, -0.12, 0.0], [-0.24, 0.125, 0.11, -0.12, 0.035]], o);
      for (const g of [-1, 1]) {
        ink(s, "#6d4c3c", 0.1), beam(s, [-0.23, 0.05, g * 0.13], [0.19, 0.06, g * 0.13], 0.009);
        for (const x of [-0.2, -0.1, 0, 0.1]) s.tube([[x, -0.02, g * 0.12], [x + 0.01, 0.08, g * 0.135], [x + 0.02, 0.13 + s.rnd() * 0.07, g * 0.125]], 0.012, 4);
      }
    });
    s.jitter(0);
    rubble(s, "#6f4636", [[0.05, 0.21, 0.07, 0.4], [-0.1, 0.25, 0.05, 1], [0.2, -0.23, 0.06, 0.6]]);
    return { parts: [part(s, { smooth: 30 })] };
  };
  // Tonne mit Gitterkorb, Glocke und Licht
  DEF.buoy = (s) => {
    ink(s, "#a83c2e").cyl(0, -0.12, 0, 0.085, 0.1, 10, { r2: 0.13 }).cyl(0, -0.02, 0, 0.13, 0.06, 10, { bev: 0.02 });
    ink(s, "#e6dfcc").cyl(0, -0.022, 0, 0.133, 0.022, 10, { cap: false });
    ink(s, HAZ);
    cyc(4, (a) => (beam(s, [Math.cos(a) * 0.085, 0.03, Math.sin(a) * 0.085], [Math.cos(a) * 0.03, 0.32, Math.sin(a) * 0.03], 0.009), beam(s, [Math.cos(a) * 0.066, 0.14, Math.sin(a) * 0.066], [Math.cos(a + 1.57) * 0.066, 0.14, Math.sin(a + 1.57) * 0.066], 0.007)), 0.5);
    s.col(GOLD, "metal").cyl(0, 0.16, 0, 0.042, 0.06, 8, { r2: 0.016 });
    ink(s, "#a83c2e").cyl(0, 0.32, 0, 0.042, 0.018, 8).cyl(0, 0.385, 0, 0.03, 0.016, 8, { r2: 0.01 });
    s.col("#ff5a30", "glow").cyl(0, 0.338, 0, 0.022, 0.047, 7);
    return { parts: [part(s, { ground: false })], lights: [[0, 0.4, 0, 1.4, 2, 0.5, 0.25]] };
  };
  // Fischkutter
  DEF.boat = (s) => {
    ink(s, "#3f6f7a").hull([[0.33, 0.012, 0.006, -0.05, 0.17], [0.22, 0.075, 0.045, -0.06, 0.13], [0.04, 0.105, 0.09, -0.065, 0.1], [-0.18, 0.1, 0.085, -0.06, 0.1], [-0.3, 0.08, 0.06, -0.04, 0.115]], { paint: "#7a3328", stripe: 0.014 });
    s.mir(() => ink(s, "#e6dfcc").tube([[0.33, 0.172, 0.005], [0.22, 0.135, 0.075], [0.04, 0.105, 0.105], [-0.18, 0.105, 0.1], [-0.3, 0.12, 0.08]], 0.009, 4));
    ink(s, "#e6dfcc", 0.03).box(0.06, 0.1, 0, 0.14, 0.11, 0.12, { top: [0.9, 0.95] });
    walls(s, 0.06, 0, 0.132, 0.118, (W, i) => s.rep(2, (k) => (s.col("#a08048", "lamp"), quad(s, (k - 0.5) * W * 0.44, 0.15, W * 0.34, 0.04, 0.003))));
    ink(s, "#b5542e").box(0.055, 0.21, 0, 0.17, 0.014, 0.145);
    ink(s, "#6b4c36"), beam(s, [-0.03, 0.1, 0], [-0.04, 0.46, 0], 0.01, 5), beam(s, [-0.035, 0.2, 0], [-0.27, 0.36, 0], 0.008);
    s.col(PITCH), beam(s, [-0.04, 0.45, 0], [-0.27, 0.36, 0], 0.003, 3), beam(s, [-0.04, 0.45, 0], [0.32, 0.17, 0], 0.003, 3);
    ink(s, "#7d8f6a", 0.1).ball(-0.2, 0.1, 0.02, 0.055, 7, { half: 1, sy: 0.8, rough: 0.3 });
    crate(s, -0.11, -0.04, 0.05, "#a07f4e", 0.1), s.col("#ff9a4a").cyl(-0.012, 0.15, 0.04, 0.02, -0.008, 8, { ax: "x" });
    return { parts: [part(s, { ground: false })] };
  };
  // Windrad auf gelbem Fuß, steht an Land wie im flachen Wasser
  DEF.turbine = (s) => {
    ink(s, CONC, 0.04).cyl(0, -0.7, 0, 0.13, 0.76, 10, { r2: 0.12, bev: 0.012 });
    ink(s, HAZ).cyl(0, 0.06, 0, 0.062, 0.2, 10, { cap: false }).cyl(0, 0.24, 0, 0.1, 0.02, 10);
    ink(s, "#dcd8cc").cyl(0, 0.26, 0, 0.055, 0.76, 10, { r2: 0.034, cap: false });
    ink(s, "#a83c2e").cyl(0, 0.86, 0, 0.04, 0.05, 10, { r2: 0.0385, cap: false });
    s.box(0, 1.0, -0.02, 0.09, 0.085, 0.2, { bev: 0.018 });
    ink(s, "#dcd8cc").box(0, 1.003, -0.03, 0.093, 0.079, 0.1, { bev: 0.016 });
    ink(s, HAZ), cyc(6, (a) => beam(s, [Math.cos(a) * 0.092, 0.26, Math.sin(a) * 0.092], [Math.cos(a) * 0.092, 0.32, Math.sin(a) * 0.092], 0.005, 3));
    s.col("#ff4a30", "glow").ball(0, 1.1, -0.08, 0.013, 4);
    ink(s, "#7d8a80").box(0.27, -0.03, 0.05, 0.14, 0.14, 0.11, { bev: 0.008 });
    ink(s, HAZ), wall(s, 0.27, 0.05, 0.14, 0.11, 0, () => s.plate([[-0.025, 0.03, 0.004], [0.025, 0.03, 0.004], [0, 0.075, 0.004]], [0, 0, 1]));
    const r = make();
    ink(r, "#dcd8cc").cyl(0, 0, -0.03, 0.036, 0.04, 9, { ax: "z" }).cyl(0, 0, 0.01, 0.036, 0.04, 9, { ax: "z", r2: 0.008 });
    r.rep(3, (i) => {
      r.push().turn("z", (i * TAU) / 3);
      for (const [a, e, u, v, c] of [[0.02, 0.12, 0.016, 0.038, 0], [0.12, 0.34, 0.038, 0.022, 0], [0.34, 0.42, 0.022, 0.009, 1]]) {
        const q = (y, w, t) => [[-w * 0.35, y, 0.012 + t], [w, y, 0.012 - t], [w * 0.4, y, -0.004]];
        ink(r, c ? "#a83c2e" : "#e6e2d6", 0.02).loft([q(a, u, 0.012 - a * 0.02), q(e, v, 0.012 - e * 0.02)], { flat: 1 });
      }
      r.pop();
    });
    return { parts: [part(s, { ground: false }), { ...part(r, { ground: false }), at: [0, 1.045, 0.11], mv: "spin", ax: [0, 0, 1], sp: -1.5 }] };
  };
  // Containerstapel mit Plane und Fässern
  DEF.containers = (s) => {
    [[-0.3, 0, 0.12, 0.04, "#5f8290"], [-0.29, 0.1, 0.11, 0.1, "#b88a3a"], [0.02, 0, -0.01, 0, "#a8563c"], [0.03, 0.1, -0.01, -0.04, "#3f6a62"], [0.01, 0.2, -0.01, 0.05, "#8c4038"], [-0.28, 0, -0.11, 0, "#d2c8b0"], [0.36, 0, 0.14, 1.2, "#5f8290"], [0.32, 0, -0.18, 0.1, "#b88a3a"]].forEach(([x, y, z, a, c]) => container(s, x, y * 1.03, z, a, c, 0.29));
    ink(s, "#5d6a4c", 0.05).ext([[0.46, -0.08], [0.6, -0.06], [0.58, 0.08], [0.45, 0.06]], 0, 0.11, { top: [0.8, 0.8], bev: 0.015 });
    barrel(s, -0.1, 0.24, "#4f6b74"), barrel(s, -0.04, 0.21, "#a8443a"), crate(s, 0.1, 0.22, 0.07), crate(s, 0.17, 0.17, 0.05, "#8a6a42");
    return { parts: [part(s)] };
  };

  // ---------- Natur ----------
  const trunk = (s, l, r, c = "#5a4433", n = 5) => ink(s, c, 0.05).tube(l, (t) => r * (1 - t * 0.55), n, { cap: false });
  /** Bäume um den Ursprung; auch verkleinert in den Städten verwendet. */
  const TREE = {
    oak(s, c = "#566f33") {
      trunk(s, [[0, -0.04, 0], [0.01, 0.14, 0], [-0.02, 0.3, 0.01]], 0.045);
      trunk(s, [[0.005, 0.15, 0], [0.13, 0.3, 0.03]], 0.024, "#5a4433", 3);
      crown(s, [[-0.13, 0.37, 0.05, 0.15, c], [0.14, 0.36, 0.05, 0.15, mix(c, "#7f8f3a", 0.3)], [0.01, 0.37, -0.14, 0.14, c], [0, 0.5, 0, 0.17, mix(c, "#8a9a3c", 0.15)]]);
    },
    birch(s, c = "#7a8a42") {
      trunk(s, [[0, -0.04, 0], [0.012, 0.3, 0], [0, 0.62, 0]], 0.026, "#e4e0d2");
      s.col("#3a3732");
      for (const [y, a] of [[0.1, 0.5], [0.19, 2.6], [0.28, 1.2], [0.24, 4.4]]) s.push().move(0.006, y, 0).turn("y", a).move(0, 0, 0.0235), quad(s, 0, 0, 0.026, 0.012, 0.002), s.pop();
      const e = mix(c, "#b0b04a", 0.3);
      crown(s, [[0.05, 0.4, 0.05, 0.095, c, 1], [-0.06, 0.47, -0.03, 0.1, e, 1], [0.04, 0.57, -0.02, 0.095, c, 1.1], [-0.005, 0.69, 0.01, 0.08, e, 1.25]], undefined, { size: 0.6 });
    },
    linden(s, c = "#476437") {
      trunk(s, [[0, -0.04, 0], [0, 0.2, 0], [0.015, 0.45, 0]], 0.04, "#54433a");
      const e = mix(c, "#6f8a3a", 0.35);
      crown(s, [[0.1, 0.34, 0.03, 0.15, c, 0.95], [-0.1, 0.36, 0, 0.15, c, 0.95], [0.01, 0.54, 0.01, 0.165, e, 1], [-0.005, 0.71, 0, 0.115, mix(e, "#8f9f40", 0.3), 1.1]]);
    },
    spruce(s, c = "#4d6b43", snow) {
      trunk(s, [[0, -0.04, 0], [0, 0.2, 0]], 0.03, "#4f3c30");
      const L = snow
        ? [[0.09, 0.21, 0.22, 12], [0.24, 0.175, 0.21, 10], [0.37, 0.14, 0.2, 8], [0.5, 0.105, 0.19, 7], [0.63, 0.066, 0.22, 5]]
        : [[0.09, 0.215, 0.2, 14], [0.2, 0.188, 0.19, 12], [0.3, 0.162, 0.18, 12], [0.4, 0.135, 0.17, 10], [0.5, 0.108, 0.16, 10], [0.59, 0.08, 0.15, 8], [0.68, 0.05, 0.17, 6]];
      L.forEach(([y, r, h, n], i) => skirt(s, 0, y, 0, r, h, mix(c, "#6d8a4a", i * 0.05), n, snow, i < (snow ? 1 : 3)));
    },
    fir2(s, c = "#4d6c58", snow = "#eef3f7") {
      trunk(s, [[0, -0.04, 0], [0.01, 0.16, 0]], 0.026, "#4f3c30");
      [[0.07, 0.18, 0.2], [0.19, 0.145, 0.19], [0.31, 0.1, 0.2]].forEach(([y, r, h], i) => skirt(s, i * 0.008, y, 0, r, h, c, 8, snow));
      stone(s, -0.03, 0.03, 0.17, 0.05, snow, { n: 7, m: 2, k: 5 });
    },
    palm(s, c = "#527c38", h = 0.66, lean = 0.16) {
      const T = [0, 0.4, 0.75, 1].map((t) => [lean * t * t, h * t - (t ? 0 : 0.04), 0.03 * Math.sin(t * 3)]);
      ink(s, "#8a745a", 0.05).tube(T, (t) => 0.034 - 0.016 * t, 5, { cap: false });
      const p = [lean, h, 0.005];
      for (let i = 0; i < 8; i++) frond(s, p, i * 0.785 + s.rnd() * 0.3, 0.3 + s.rnd() * 0.05, 0.044, i % 3 ? 0.35 : 0.8, i % 3 ? 1 : 0.95, c, 3, 0.35);
      ink(s, "#6d4a2c", 0.1).ball(lean + 0.015, h - 0.035, 0.032, 0.03, 4);
    },
    palm2: (s, c = "#66883a") => TREE.palm(s, c, 0.42, -0.08),
    banana(s, c = "#5f8a3c") {
      ink(s, "#8a9a55", 0.05).tube([[0, -0.03, 0], [0.01, 0.16, 0], [0, 0.3, 0]], (t) => 0.034 - 0.014 * t, 5, { cap: false });
      for (let i = 0; i < 8; i++) frond(s, [0, 0.26 + (i % 2) * 0.03, 0], i * 0.785 + s.rnd() * 0.3, 0.3 + (i % 2) * 0.05, 0.064, i % 2 ? 1.4 : 0.85, i % 2 ? 1.05 : 0.95, mix(c, "#98a848", s.rnd() * 0.3), 3, 0.4);
      s.col("#b8963c").cyl(0.05, 0.18, 0.045, 0.022, 0.06, 4, { r2: 0.012, cap: false });
      s.col("#7d3a48").cyl(0.055, 0.135, 0.05, 0.004, 0.045, 4, { r2: 0.015 });
    },
    kapok(s, c = "#3b6a38") {
      ink(s, "#8d8270", 0.05).tube([[0, 0, 0], [0.01, 0.3, 0], [0, 0.66, 0]], (t) => 0.036 - 0.014 * t, 5, { cap: false });
      for (const [a] of cyc(3, (a) => [a + 0.5])) for (const g of [-1, 1]) ink(s, "#857a68", 0.08).tri([Math.cos(a) * 0.11, -0.02, Math.sin(a) * 0.11], [0, -0.02, 0], [0, 0.2, 0], [Math.sin(a) * g, 0, -Math.cos(a) * g]);
      s.col("#4f7a3a", "leaf");
      for (const [x, z] of [[0.17, 0.09], [-0.16, 0.1], [-0.2, 0]]) s.tri([x - 0.008, 0.62, z], [x + 0.008, 0.62, z], [x + 0.01, 0.36, z], [0, 0, 1]);
      crown(s, [[0.13, 0.64, 0.05, 0.15, c, 0.5], [-0.13, 0.67, 0.04, 0.15, mix(c, "#6f9a3c", 0.3), 0.5], [0, 0.66, -0.13, 0.14, c, 0.5], [0.01, 0.76, 0.01, 0.17, mix(c, "#7fa63f", 0.35), 0.55]]);
    },
    acacia(s, c = "#8a9448") {
      trunk(s, [[0, -0.04, 0], [0.015, 0.16, 0], [0.13, 0.42, 0.03]], 0.034, "#6b4c36", 4);
      trunk(s, [[0.012, 0.15, 0], [-0.12, 0.4, -0.02]], 0.022, "#6b4c36", 3);
      trunk(s, [[0.01, 0.2, 0], [0, 0.42, -0.11]], 0.016, "#6b4c36", 3);
      crown(s, [[0.17, 0.46, 0.05, 0.16, c, 0.32], [-0.15, 0.45, 0, 0.16, mix(c, "#a89a48", 0.25), 0.32], [0, 0.49, -0.13, 0.15, c, 0.32], [0.01, 0.52, 0.06, 0.15, mix(c, "#a8a44c", 0.3), 0.3]]);
    },
    datepalm(s, c = "#7a8c4c") {
      ink(s, "#8f6f4c", 0.05).tube([[0, -0.04, 0], [0.01, 0.28, 0], [0, 0.56, 0]], (t) => 0.034 - 0.006 * t, 5, { cap: false });
      for (let i = 0; i < 12; i++) frond(s, [0, 0.55, 0], i * 1.02, 0.27 + s.rnd() * 0.04, 0.026, i % 2 ? 0.55 : 1.3, i % 2 ? 1.25 : 1.35, mix(c, "#8a8a4c", s.rnd() * 0.4), 2, 0.3);
      ink(s, "#b5702c", 0.1);
      for (const a of [0.9, 2.7]) s.cyl(Math.cos(a) * 0.055, 0.51, Math.sin(a) * 0.055, 0.028, -0.09, 4, { r2: 0.008 });
    },
    cypress(s, c = "#566f3e") {
      trunk(s, [[0, -0.04, 0], [0, 0.12, 0]], 0.028, "#6b4c36");
      crown(s, [[0, 0.33, 0, 0.1, c, 2.6], [0.01, 0.55, 0, 0.068, mix(c, "#6f7f42", 0.3), 3.8]], undefined, { rough: 0.15, size: 0.42 });
    },
    saguaro(s, c = "#5f7846") {
      const arm = (l, r) => {
        const [x, y, z] = l[l.length - 1];
        ink(s, c, 0.04, "leaf").tube([...l, [x, y + r * 0.55, z], [x, y + r * 0.9, z]], (t) => (t > 0.99 ? 0.002 : t > (l.length - 0.5) / (l.length + 1) ? r * 0.75 : r), r > 0.03 ? 6 : 5, { cap: false });
      };
      arm([[0, -0.03, 0], [0, 0.3, 0], [0, 0.52, 0]], 0.042);
      arm([[0, 0.2, 0], [0.11, 0.23, 0], [0.12, 0.4, 0]], 0.028);
      arm([[0, 0.27, 0], [-0.09, 0.29, 0.02], [-0.1, 0.42, 0.02]], 0.025);
      s.col("#c9607a").ball(0, 0.56, 0, 0.02, 4);
    },
    fir: (s) => TREE.spruce(s, "#48695a", "#eef3f7"),
    larch(s) {
      trunk(s, [[0, -0.04, 0], [0.01, 0.3, 0], [0, 0.62, 0]], 0.028, "#5d4a3c");
      [[0.2, 0.17, 0.12], [0.32, 0.15, 0.12], [0.44, 0.12, 0.12], [0.56, 0.095, 0.12], [0.68, 0.065, 0.15]].forEach(([y, r, h], i) => skirt(s, 0, y, 0, r, h, mix("#ab8436", "#c4a446", i * 0.2), 7));
    },
    snag(s) {
      const c = "#6b6259",
        B = (l, r, n = 4) => ink(s, c, 0.06).tube(l, (t) => r * (1 - t * 0.8), n, { cap: false });
      B([[0, -0.04, 0], [0.02, 0.26, 0], [-0.01, 0.62, 0.01]], 0.042, 5);
      B([[0.015, 0.2, 0], [0.13, 0.34, 0.03], [0.16, 0.46, 0.02]], 0.022);
      B([[0.01, 0.32, 0], [-0.12, 0.42, -0.03], [-0.17, 0.53, -0.02]], 0.02);
      B([[0.0, 0.42, 0], [0.06, 0.5, -0.09]], 0.014, 3);
      B([[0.12, 0.33, 0.03], [0.22, 0.36, 0.07]], 0.011, 3);
      B([[-0.11, 0.41, -0.03], [-0.2, 0.41, 0.03]], 0.01, 3);
      s.col("#eef3f7");
      for (const [a, b] of [[[0.03, 0.225, 0], [0.13, 0.357, 0.03]], [[-0.02, 0.35, 0], [-0.12, 0.44, -0.03]]]) beam(s, a, b, 0.013, 3);
      stone(s, 0, 0.01, 0.12, 0.05, "#eef3f7", { n: 7, m: 2, k: 5 });
    },
    blackpine(s, c = "#546845") {
      trunk(s, [[0, -0.04, 0], [0.05, 0.2, 0], [0, 0.42, 0.01], [0.05, 0.62, 0]], 0.036, "#2f2826", 4);
      trunk(s, [[0.045, 0.22, 0], [0.17, 0.33, 0.02]], 0.016, "#2f2826", 3);
      trunk(s, [[0.01, 0.38, 0], [-0.12, 0.45, 0.02]], 0.014, "#2f2826", 3);
      crown(s, [[0.18, 0.36, 0.03, 0.12, c, 0.4], [-0.12, 0.48, 0.02, 0.13, c, 0.4], [0.09, 0.55, -0.05, 0.12, c, 0.4], [0.05, 0.66, 0, 0.14, mix(c, "#6f7f42", 0.3), 0.45]], undefined, { size: 0.55 });
    },
    ember(s, c = "#8f4430") {
      trunk(s, [[0, -0.04, 0], [-0.015, 0.16, 0], [0.03, 0.34, 0]], 0.034, "#2b2524", 4);
      trunk(s, [[-0.01, 0.15, 0], [-0.13, 0.3, 0.03]], 0.018, "#2b2524", 3);
      crown(s, [[0.13, 0.36, 0.04, 0.13, c, 0.7], [-0.13, 0.35, 0.04, 0.135, mix(c, "#c9702c", 0.4), 0.7], [0.01, 0.38, -0.12, 0.13, mix(c, "#6b2a28", 0.3), 0.7], [0.01, 0.49, 0.01, 0.14, mix(c, "#cf7a30", 0.35), 0.75]]);
    },
    charred(s) {
      const c = "#2c2828",
        B = (l, r, n = 4) => ink(s, c, 0.1).tube(l, (t) => r * (1 - t * 0.75), n);
      B([[0, -0.04, 0], [-0.02, 0.22, 0], [0.02, 0.46, 0.01], [0.01, 0.58, 0]], 0.048, 5);
      B([[-0.018, 0.2, 0], [0.1, 0.36, 0.03], [0.1, 0.46, 0.05]], 0.022);
      B([[0.0, 0.32, 0], [-0.13, 0.43, 0.02]], 0.017);
      B([[0.01, 0.42, 0], [0.03, 0.52, -0.08]], 0.012, 3);
      s.col("#ff6a20", "glow");
      s.push().move(-0.01, 0, 0.041).turn("x", -0.04);
      line(s, -0.012, 0.05, 0.008, 0.12, 0.007, 0), line(s, 0.008, 0.12, -0.01, 0.19, 0.006, -0.002), line(s, 0.006, 0.115, 0.022, 0.15, 0.005, -0.006);
      s.pop();
      stone(s, 0.03, 0.02, 0.1, 0.04, "#4a4446", { n: 6, m: 2, k: 5 });
    },
    treefern(s, c = "#5c7650") {
      ink(s, "#3a302a", 0.08).tube([[0, -0.04, 0], [0.012, 0.2, 0], [0, 0.39, 0]], (t) => 0.036 - 0.006 * t, 5, { cap: false });
      for (let i = 0; i < 10; i++) frond(s, [0, 0.38, 0], i * 0.98 + s.rnd() * 0.2, 0.29, 0.038, i % 2 ? 0.7 : 1.2, i % 2 ? 1.1 : 1.05, c, 3, 0.3);
    },
  };
  /** Felsfarben je Landschaft: Grundfarbe, Oberseite, Zuschnitt. */
  const CLIFF = {
    temperate: ["#8b887e", "#66703f", { pk: 1.45, k: 11 }],
    tropic: ["#74766a", "#54713c", { steep: 0.8, pk: 0.75 }],
    desert: ["#b98d63", "#cba67a", { steep: 0.85, band: "#8f6448", pk: 0.7, flat: 0.86 }],
    arctic: ["#76818c", "#eef3f7", { pk: 1.6, k: 11, cap: 0.5 }],
    volcanic: ["#454146", "#5b5454", { pk: 1.5, k: 11 }],
  };
  /** Gruppe aus Felsen: [x, z, Radius, Höhe, …] */
  const cliff = (s, b, l, o = {}) => {
    const [c, top, u] = CLIFF[b];
    l.forEach(([x, z, r, h], i) => stone(s, x, z, r, h, mix(c, "#ffffff", (i % 3) * 0.04), { top, n: h > 0.3 ? 9 : 8, m: h > 0.3 ? 5 : 3, ...u, ...o }));
  };
  /** Sechseckige Basaltsäulen. */
  const columns = (s, l, r = 0.055) =>
    l.forEach(([x, z, h]) => {
      ink(s, "#4b474c", 0.12).cyl(x, -0.05, z, r, h + 0.05, 6, { r2: r * 0.97, cap: false });
      ink(s, "#6d6769", 0.1).plate(cyc(6, (a) => [x + Math.cos(a) * r * 0.97, h, z + Math.sin(a) * r * 0.97]), [0, 1, 0]);
    });
  /** Blüten: kleine vierseitige Kelche auf Stielen. */
  const bloom = (s, l, c, r = 0.018) =>
    l.forEach(([x, y, z]) => {
      const R = cyc(4, (a) => [x + Math.cos(a) * r, y + r * 0.5, z + Math.sin(a) * r], x * 9);
      R.forEach((p, i) => ink(s, pick(s, c), 0.08).tri(p, R[(i + 1) % 4], [x, y, z], [0, 1, 0]));
    });
  const spots = (s, n, r, y0, y1) => Array.from({ length: n }, () => [(s.rnd() - 0.5) * 2 * r, y0 + s.rnd() * (y1 - y0), (s.rnd() - 0.5) * 2 * r]);
  /** Unregelmäßige Fläche dicht über dem Boden (Teich, Beet, Eis). */
  const blot = (s, x, z, rx, rz, y, c, m, n = 9, k = 0.2, y0 = -0.04) => ink(s, c, 0, m).ext(cyc(n, (a) => [x + Math.cos(a) * rx * (1 - s.rnd() * k), z + Math.sin(a) * rz * (1 - s.rnd() * k)]), y0, y, { round: 1 });
  /** Vierbeiner: l Länge, h Rückenhöhe, c Fell, c2 Flecken, o: { neck: Hals, hump, horn, head } */
  const beast = (s, x, z, a, l, h, c, c2, o = {}) =>
    s.at([x, 0, z], () => {
      const w = l * 0.36,
        y = h * 0.42;
      ink(s, c, 0.05).box(0, y, 0, l * 0.72, h * 0.58, w, { bev: l * 0.07 });
      for (const i of [-1, 1]) for (const j of [-1, 1]) s.box(i * l * 0.27, 0, j * w * 0.3, l * 0.1, y + 0.01, l * 0.1);
      if (c2) ink(s, c2), s.box(l * 0.1, y + h * 0.16, 0, l * 0.24, h * 0.43, w * 1.03, { bev: l * 0.05 }).box(-l * 0.27, y + h * 0.25, 0, l * 0.16, h * 0.34, w * 1.03, { bev: l * 0.05 });
      if (o.hump) ink(s, c).ball(0, h, 0, l * 0.17, 6, { half: 1, sy: 1.1 });
      const n = o.neck || 0.15;
      ink(s, c, 0.05);
      beam(s, [l * 0.32, h * 0.8, 0], [l * (0.42 + n * 0.3), h * (0.95 + n), 0], l * 0.09);
      ink(s, o.head || c).box(l * (0.52 + n * 0.3), h * (0.86 + n), 0, l * 0.26, h * 0.26, l * 0.15, { bev: l * 0.03, lean: [0.01, 0] });
      // Hörner: [seitlich, hoch, zurück, Dicke, Sprossen]
      if (o.horn) {
        const [q, v, k, t, m = 0] = o.horn.map((a) => a * l),
          x = l * (0.47 + n * 0.3),
          Y = h * (1.08 + n);
        ink(s, "#cfc3a4");
        for (const g of [-1, 1]) {
          s.tube([[x, Y, g * l * 0.05], [x - k, Y + v * 0.45, g * (l * 0.06 + q)], [x - k * 0.7, Y + v, g * (l * 0.06 + q * 0.9)]], (a) => t * (1 - a * 0.7), 3, { cap: false });
          if (m) for (const a of [0.45, 0.75]) beam(s, [x - k, Y + v * a, g * (l * 0.06 + q)], [x - k + m, Y + v * (a + 0.3), g * (l * 0.06 + q)], t * 0.7, 3);
        }
      }
    }, a);
  /** Alte Pfosten im Wasser, [x, z, Höhe, Neigung]. */
  const piles = (s, l, c = "#5d4c3e", cap) =>
    l.forEach(([x, z, h, k = 0]) => {
      ink(s, c, 0.1);
      beam(s, [x, -0.3, z], [x + k, h, z + k * 0.6], 0.024, 6);
      ink(s, cap || mix(c, "#e8dcc0", 0.25)).plate(cyc(6, (a) => [x + k + Math.cos(a) * 0.025, h, z + k * 0.6 + Math.sin(a) * 0.025]), [0, 1, 0]);
    });
  /** Ruderboot mit Sitzbänken; mast = Segel in dieser Farbe. */
  const rowboat = (s, c, l = 0.24, sail_) => {
    const k = l / 0.24,
      S = [[0.26, 0.01, 0.005, 0.0, 0.1], [0.15, 0.065, 0.04, -0.03, 0.078], [0, 0.085, 0.06, -0.035, 0.066], [-0.2, 0.065, 0.045, -0.025, 0.072]].map(([x, a, b, d, e]) => [x * k, a, b, d, e]);
    ink(s, c, 0.03).hull(S, { paint: mix(c, "#2a2420", 0.55), stripe: 0.012 });
    s.col("#3f3127").plate([[0.19 * k, 0.088, 0], [0.13 * k, 0.082, 0.05], [0, 0.071, 0.07], [-0.18 * k, 0.076, 0.052], [-0.18 * k, 0.076, -0.052], [0, 0.071, -0.07], [0.13 * k, 0.082, -0.05]], [0, 1, 0]);
    ink(s, "#a98a62");
    for (const x of [0.08, -0.06]) s.box(x * k, 0.07, 0, 0.026, 0.01, 0.13);
    if (!sail_) return s.push().move(-0.02, 0.084, 0.03).turn("y", 0.12).box(0, 0, 0, 0.3, 0.008, 0.01).box(0.15, -0.002, 0, 0.07, 0.01, 0.026).pop();
    ink(s, "#6b4c36");
    beam(s, [0.04 * k, 0.05, 0], [0.03 * k, 0.5, 0], 0.01);
    beam(s, [0.24 * k, 0.16, 0.012], [-0.12 * k, 0.6, 0.012], 0.008);
    ink(s, sail_);
    return s.plate([[0.23 * k, 0.17, 0.014], [0.05 * k, 0.4, 0.03], [-0.02 * k, 0.2, 0.05]], [0, 0, 1], 1).plate([[0.05 * k, 0.4, 0.03], [-0.12 * k, 0.6, 0.014], [-0.2 * k, 0.19, 0.03], [-0.02 * k, 0.2, 0.05]], [0, 0, 1], 1);
  };
  /** Strandgut: Muscheln, Schnecke, Seestern. */
  const shells = (s, c = ["#e8c9b0", "#d99a86", "#f0e6d2"]) => {
    for (const [x, z, a, r] of [[-0.09, 0.02, 0.4, 0.04], [0.02, -0.06, 2.2, 0.034], [0.1, 0.05, 4, 0.03]])
      for (let i = 0; i < 5; i++) {
        const p = (t, y) => [x + Math.cos(a + t) * r, y, z + Math.sin(a + t) * r];
        ink(s, mix(pick(s, c), "#8a5a4a", (i % 2) * 0.2), 0.05).tri([x, 0.016, z], p(-0.9 + i * 0.36, 0.004), p(-0.54 + i * 0.36, 0.004), [0, 1, 0]);
      }
    ink(s, c[0]).cyl(-0.02, 0.012, 0.07, 0.018, 0.05, 6, { ax: "x", r2: 0.002 });
    s.col("#c9683f");
    const R = cyc(10, (a, i) => [0.05 + Math.cos(a) * (i % 2 ? 0.016 : 0.044), i % 2 ? 0.012 : 0.004, 0.0 + Math.sin(a) * (i % 2 ? 0.016 : 0.044)]);
    R.forEach((p, i) => s.tri([0.05, 0.02, 0], p, R[(i + 1) % 10], [0, 1, 0]));
  };
  const log = (s, c) => {
    ink(s, c, 0.05).tube([[-0.24, 0.03, 0.03], [-0.05, 0.035, -0.01], [0.12, 0.05, 0.0], [0.24, 0.1, 0.03]], (t) => 0.034 - 0.02 * t, 6);
    ink(s, c, 0.05).tube([[0.02, 0.05, 0], [0.08, 0.11, -0.07]], (t) => 0.018 - 0.012 * t, 4).tube([[-0.12, 0.04, 0], [-0.16, 0.08, 0.07]], (t) => 0.015 - 0.01 * t, 4);
  };
  const floes = (s, l) =>
    l.forEach(([x, z, r]) => {
      const q = cyc(7, (a) => [x + Math.cos(a) * r * (0.78 + s.rnd() * 0.3), z + Math.sin(a) * r * (0.7 + s.rnd() * 0.3)]);
      ink(s, "#9fc7d6", 0.04).ext(q, -0.09, 0.03);
      ink(s, "#f2f6f9", 0.02).ext(q.map(([a, b]) => [x + (a - x) * 0.96, z + (b - z) * 0.96]), 0.028, 0.046);
    });
  const pool = (s, c, rim, rx = 0.3, rz = 0.2) => {
    blot(s, 0, 0, rx + 0.05, rz + 0.05, 0.016, rim, "matte", 11, 0.12);
    blot(s, 0, 0, rx, rz, 0.024, c, "wet", 11, 0.12, 0.01);
  };

  // Natur je Landschaft: Name -> Bau. Die Namen landen unter "landschaft_name" in DEF.
  const NATURE = {
    temperate: {
      trees: ["oak", "birch", "linden", "spruce"],
      rocks: {
        rock0: (s) => cliff(s, "temperate", [[0, 0, 0.13, 0.13], [0.13, 0.07, 0.06, 0.06]]),
        rock1: (s) => cliff(s, "temperate", [[-0.05, 0, 0.19, 0.22], [0.16, 0.05, 0.1, 0.13], [0.05, 0.16, 0.06, 0.06]]),
        crag0: (s) => cliff(s, "temperate", [[0, 0, 0.22, 0.52], [0.2, 0.08, 0.15, 0.3], [-0.18, 0.1, 0.12, 0.2]]),
        crag1: (s) => cliff(s, "temperate", [[0, -0.02, 0.24, 0.82], [-0.21, 0.05, 0.17, 0.5], [0.2, 0.1, 0.16, 0.36], [0.02, 0.2, 0.11, 0.18]]),
      },
      plants: {
        bush: (s) => crown(s, [[-0.05, 0.06, 0, 0.1, "#50693a"], [0.08, 0.05, 0.03, 0.08, "#64783c"]], 27),
        grass: (s) => (blades(s, 0, 0, 14, 0.13, 0.07, "#7a8a45"), blades(s, 0.09, 0.05, 8, 0.09, 0.05, "#66793c")),
        flowers: (s) => (blades(s, 0, 0, 14, 0.09, 0.1, "#607a3c"), bloom(s, spots(s, 5, 0.09, 0.09, 0.12), ["#d9b43c", "#cf5a44", "#efe6d2"])),
        poppy: (s) => (blades(s, 0, 0, 12, 0.13, 0.09, "#7d8c4c"), bloom(s, spots(s, 6, 0.1, 0.11, 0.15), ["#c23b2c", "#b03028"], 0.022)),
        reed: (s) => {
          blades(s, 0, 0, 16, 0.24, 0.07, "#7d8a48", 0.009);
          for (const [x, y, z] of spots(s, 4, 0.05, 0.2, 0.27)) ink(s, "#5c3f2c").cyl(x, y, z, 0.01, 0.05, 4, { cap: false }), s.tri([x - 0.004, 0, z], [x + 0.004, 0, z], [x, y, z], [0, 0, 1]);
        },
      },
      shore: {
        pebbles: (s) => cliff(s, "temperate", [[0, 0, 0.08, 0.07], [0.12, 0.04, 0.05, 0.04], [-0.1, 0.07, 0.045, 0.035], [0.04, 0.11, 0.035, 0.03]], { m: 2, n: 7 }),
        shells: (s) => shells(s),
        piles: (s) => (piles(s, [[-0.14, 0, 0.17], [-0.04, 0.03, 0.11, 0.02], [0.07, -0.01, 0.2, -0.015], [0.17, 0.04, 0.08, 0.03]]), s.col("#b09a6c").tube([[-0.14, 0.12, 0], [-0.03, 0.06, 0.03], [0.06, 0.15, 0]], 0.007, 3)),
        driftwood: (s) => log(s, "#a39480"),
        rowboat: (s) => rowboat(s, "#4f7280"),
      },
      extras: {
        fence(s) {
          for (let i = 0; i < 5; i++) ink(s, "#7d6549", 0.1).box(-0.3 + i * 0.15, -0.03, 0, 0.018, 0.13, 0.018, { lean: [(s.rnd() - 0.5) * 0.02, 0] });
          for (const y of [0.04, 0.075]) for (let i = 0; i < 4; i++) ink(s, "#8d7354", 0.1), beam(s, [-0.31 + i * 0.15, y + s.rnd() * 0.008, 0.012], [-0.14 + i * 0.15, i == 2 && y > 0.05 ? 0.02 : y + s.rnd() * 0.008, 0.012], 0.009);
          blades(s, -0.12, 0.02, 7, 0.07, 0.04, "#7a8a45"), blades(s, 0.2, 0.02, 6, 0.08, 0.04, "#7a8a45");
        },
        hay(s) {
          for (const [x, z, a] of [[-0.1, 0, 0.3], [0.11, 0.05, -0.5], [0.02, -0.15, 1.2]])
            s.at([x, 0, z], () => {
              ink(s, "#c2a050", 0.06).cyl(0, 0.07, -0.055, 0.075, 0.11, 10, { ax: "z", bev: 0.012 });
              ink(s, "#9c7c3a");
              for (const g of [0.0565, -0.0565]) s.push().move(0, 0, 0), disc(s, 0, 0.07, 0.04, g, 8), s.pop();
            }, a);
        },
        well(s) {
          ink(s, "#8f8a7e", 0.08).cyl(0, -0.03, 0, 0.085, 0.09, 9);
          s.col("#1c2a30", "wet").cyl(0, 0.06, 0, 0.06, 0.002, 9);
          ink(s, "#6b4e38").box(-0.075, 0.05, 0, 0.014, 0.16, 0.014).box(0.075, 0.05, 0, 0.014, 0.16, 0.014).cyl(-0.08, 0.16, 0, 0.012, 0.16, 6, { ax: "x" });
          gable(s, 0.13, 0.17, 0.2, 0.055, "#7f4b3b", { n: 2, o: 0.015, th: 0.012 });
          s.col("#8a6a48").cyl(0.0, 0.085, 0, 0.018, 0.03, 6, { r2: 0.022 });
        },
        cows: (s) => (beast(s, -0.1, 0.02, 0.5, 0.17, 0.115, "#e9e2d4", "#4a3a32", { head: "#4a3a32", horn: [0.1, 0.1, 0, 0.035] }), beast(s, 0.12, -0.05, 2.7, 0.16, 0.11, "#7d4e34", 0, { head: "#e6dccb", horn: [0.1, 0.1, 0, 0.035] })),
        sheep: (s) => [[-0.1, 0, 0.4], [0.05, 0.08, 2.2], [0.1, -0.08, -0.7]].forEach(([x, z, a]) => beast(s, x, z, a, 0.11, 0.08, "#e9e3d3", 0, { head: "#3f3833", neck: 0.05 })),
        scarecrow(s) {
          ink(s, "#6b4e38").box(0, -0.03, 0, 0.016, 0.27, 0.016).box(0, 0.16, 0, 0.24, 0.014, 0.014);
          ink(s, "#7d6248").box(0, 0.09, 0, 0.08, 0.09, 0.04, { top: [1.15, 1] }).box(-0.08, 0.145, 0, 0.09, 0.036, 0.03).box(0.08, 0.145, 0, 0.09, 0.036, 0.03);
          ink(s, "#d6b878").ball(0, 0.22, 0, 0.03, 6);
          ink(s, "#a5803f").cyl(0, 0.235, 0, 0.055, 0.008, 8).cyl(0, 0.24, 0, 0.03, 0.035, 7, { r2: 0.018 });
          for (let i = 0; i < 4; i++) blades(s, -0.24 + i * 0.16, 0.05, 6, 0.1, 0.05, "#b59a48"), blades(s, -0.2 + i * 0.14, -0.1, 6, 0.1, 0.05, "#b59a48");
        },
        hives: (s) =>
          ["#b8963c", "#5f8796", "#e6dcc0"].forEach((c, i) => {
            ink(s, "#6b4e38").box(-0.12 + i * 0.12, 0, 0, 0.07, 0.03, 0.06);
            ink(s, c).box(-0.12 + i * 0.12, 0.03, 0, 0.078, 0.05, 0.07).box(-0.12 + i * 0.12, 0.083, 0, 0.074, 0.032, 0.066);
            ink(s, "#8a8f90", 0, "metal").box(-0.12 + i * 0.12, 0.115, 0, 0.09, 0.01, 0.08);
          }),
        crops(s) {
          for (let i = 0; i < 5; i++) {
            ink(s, "#6f553c", 0.06).ext([[-0.3, -0.21 + i * 0.09], [0.3, -0.21 + i * 0.09], [0.3, -0.15 + i * 0.09], [-0.3, -0.15 + i * 0.09]], -0.03, 0.014, { top: [0.98, 0.5] });
            for (let k = 0; k < 6; k++) blades(s, -0.26 + k * 0.104, -0.18 + i * 0.09, 3, 0.05, 0.035, i % 2 ? "#7f9a44" : "#5f8440", 0.016, 0.01);
          }
        },
      },
    },
    tropic: {
      trees: ["palm", "palm2", "banana", "kapok"],
      rocks: {
        rock0: (s) => (cliff(s, "tropic", [[0, 0, 0.13, 0.15], [0.12, 0.06, 0.07, 0.07]]), frond(s, [0.05, 0.02, 0.1], 1, 0.13, 0.02, 0.9, 0.9, "#5c8f3a", 2)),
        rock1: (s) => (cliff(s, "tropic", [[-0.04, 0, 0.17, 0.27], [0.14, 0.04, 0.1, 0.15]]), blades(s, 0.05, 0.13, 6, 0.12, 0.06, "#5f8a3c")),
        crag0: (s) => (cliff(s, "tropic", [[0, 0, 0.19, 0.58], [0.18, 0.06, 0.13, 0.36], [-0.17, 0.08, 0.11, 0.24]]), puff(s, 0.01, 0.58, 0, 0.13, "#4a7a38", { q: 4, sy: 0.55 }), puff(s, 0.19, 0.36, 0.06, 0.08, "#5f8a3c", { q: 2, sy: 0.6 })),
        crag1: (s) => (cliff(s, "tropic", [[0, -0.03, 0.2, 0.86], [-0.19, 0.03, 0.15, 0.6], [0.18, 0.08, 0.14, 0.44], [0, 0.18, 0.1, 0.22]]), puff(s, 0, 0.86, -0.03, 0.13, "#4a7a38", { q: 4, sy: 0.5 }), puff(s, -0.19, 0.6, 0.03, 0.1, "#5f8a3c", { q: 3, sy: 0.55 }), puff(s, 0.18, 0.44, 0.08, 0.09, "#4a7a38", { q: 2, sy: 0.55 })),
      },
      plants: {
        fern: (s) => cyc(7, (a, i) => frond(s, [0, 0.01, 0], a, 0.17, 0.026, 1.1 - (i % 2) * 0.35, 1.05, "#4f7f38", 2)),
        hibiscus: (s) => (puff(s, 0, 0.07, 0, 0.11, "#417038", { q: 20 }), bloom(s, [[0.06, 0.13, 0.07], [-0.07, 0.12, 0.06], [0.02, 0.17, 0], [0.09, 0.1, -0.03], [-0.04, 0.08, 0.11]], ["#c9344c", "#e08a5a"], 0.028)),
        taro: (s) => cyc(6, (a, i) => frond(s, [Math.cos(a) * 0.03, 0.05 + (i % 2) * 0.03, Math.sin(a) * 0.03], a, 0.13, 0.055, 0.8, 0.9, mix("#3f7a44", "#7aa04c", (i % 3) * 0.3), 2)),
        bamboo(s) {
          for (const [x, z, h, k] of [[-0.05, 0, 0.42, 0.03], [0.02, 0.05, 0.5, 0.06], [0.06, -0.03, 0.38, -0.02]]) {
            ink(s, "#8a9a4c", 0.08), beam(s, [x, -0.02, z], [x + k, h, z], 0.011, 4);
            for (let i = 0; i < 4; i++) leafy(s, "#6f9440", 0.3), s.tri([x + k * 0.8, h * (0.6 + i * 0.13), z], [x + k + 0.03, h * (0.62 + i * 0.13), z + 0.03], [x + k + (i % 2 ? 0.13 : -0.1), h * (0.55 + i * 0.14), z + (i - 1.5) * 0.04], [0, 1, 0]);
          }
        },
      },
      shore: {
        shells: (s) => shells(s, ["#efd9c0", "#e39a90", "#f4ead8"]),
        coral(s) {
          for (const [x, z, c, n] of [[-0.08, 0, "#d9705f", 5], [0.08, 0.04, "#d8a24c", 4], [0.02, -0.08, "#c9668a", 4]])
            for (let i = 0; i < n; i++) ink(s, c, 0.08).tube([[x, -0.02, z], [x + (s.rnd() - 0.5) * 0.05, 0.05, z + (s.rnd() - 0.5) * 0.05], [x + (s.rnd() - 0.5) * 0.13, 0.09 + s.rnd() * 0.05, z + (s.rnd() - 0.5) * 0.13]], (t) => 0.014 - 0.007 * t, 3);
        },
        canoe(s) {
          rowboat(s, "#9a5c3c", 0.32);
          ink(s, "#c2a06c");
          for (const x of [0.1, -0.1]) beam(s, [x, 0.085, 0], [x, 0.03, 0.19], 0.007, 3);
          s.tube([[-0.18, 0.02, 0.19], [0, 0.012, 0.19], [0.2, 0.035, 0.19]], (t) => 0.014 - 0.006 * t, 5);
        },
        jetty(s) {
          piles(s, [[-0.09, -0.2, 0.1], [0.09, -0.2, 0.1], [-0.09, 0.03, 0.1], [0.09, 0.03, 0.1], [-0.09, 0.26, 0.17], [0.09, 0.26, 0.17]], "#6b523c");
          for (let i = 0; i < 9; i++) ink(s, "#a88b62", 0.12).box((s.rnd() - 0.5) * 0.012, 0.085, -0.24 + i * 0.066, 0.21, 0.014, 0.056);
        },
        palmlog: (s) => log(s, "#8f7d62"),
      },
      extras: {
        hut(s) {
          house(s, STY.tropic, 0, -0.02, 0.22, 0.2, 1, { c: "#a5855a" });
          cliff(s, "tropic", [[0.24, 0.12, 0.025, 0.025], [0.29, 0.13, 0.025, 0.025], [0.265, 0.17, 0.025, 0.025]], { m: 1, n: 5 });
          s.col("#ff8a30", "glow").cyl(0.265, 0.0, 0.14, 0.018, 0.045, 4, { r2: 0 });
        },
        fishrack(s) {
          ink(s, "#7a5d42", 0.08);
          for (const x of [-0.16, 0.16]) beam(s, [x, -0.02, -0.06], [x, 0.19, 0], 0.01), beam(s, [x, -0.02, 0.06], [x, 0.19, 0], 0.01);
          beam(s, [-0.2, 0.18, 0], [0.2, 0.18, 0], 0.009);
          for (let i = 0; i < 8; i++) ink(s, pick(s, ["#8fa0a4", "#b0a08a", "#c98a6a"]), 0.1).plate([[-0.14 + i * 0.04, 0.17, 0.006], [-0.128 + i * 0.04, 0.13, 0.008], [-0.134 + i * 0.04, 0.09, 0.006], [-0.146 + i * 0.04, 0.09, 0.006], [-0.152 + i * 0.04, 0.13, 0.008]], [0, 0, 1], 1);
        },
        hammock(s) {
          s.at([-0.2, 0, 0], () => TREE.palm(s, "#527c38", 0.5, -0.1));
          s.at([0.22, 0, 0], () => TREE.palm(s, "#5c883a", 0.46, 0.1));
          const P = [0, 0.25, 0.5, 0.75, 1].map((t) => [-0.17 + t * 0.36, 0.19 - Math.sin(t * Math.PI) * 0.09, 0.045 * Math.sin(t * Math.PI)]);
          for (let i = 0; i < 4; i++) ink(s, i % 2 ? "#e6dcc0" : "#c9563f").plate([[...P[i].slice(0, 2), -P[i][2]], [...P[i + 1].slice(0, 2), -P[i + 1][2]], P[i + 1], P[i]], [0, 1, 0], 1);
        },
        paddy(s) {
          for (const [x, z, w, d, y] of [[-0.15, -0.07, 0.3, 0.21, 0.03], [0.16, -0.05, 0.3, 0.25, 0.022], [-0.1, 0.14, 0.36, 0.17, 0.012]]) {
            // Damm mit Böschung, innen Wasser
            ink(s, "#6f6a3a", 0.08).box(x, -0.04, z, w, y + 0.054, d, { top: [0.86, 0.82] });
            s.col("#4a7068", "glass"), quadTop(s, x, y + 0.0155, z, w * 0.72, d * 0.64);
            for (let i = 0; i < 10; i++) blades(s, x + ((i % 5) - 2) * w * 0.15, z + (i < 5 ? -0.17 : 0.17) * d, 4, 0.055, 0.035, "#8fae48", 0.011, y + 0.012);
          }
        },
        buffalo: (s) => (beast(s, -0.08, 0, 0.4, 0.2, 0.125, "#4d4744", 0, { horn: [0.24, 0.16, 0.14, 0.05], neck: 0.02 }), beast(s, 0.13, 0.05, 2.4, 0.14, 0.09, "#6a625c", 0, { neck: 0.02 }), blades(s, 0.02, 0.14, 8, 0.07, 0.06, "#6f9a3c")),
      },
    },
    desert: {
      trees: ["acacia", "datepalm", "cypress", "saguaro"],
      rocks: {
        rock0: (s) => cliff(s, "desert", [[0, 0, 0.14, 0.12], [0.13, 0.07, 0.06, 0.05]]),
        rock1: (s) => cliff(s, "desert", [[-0.04, 0, 0.18, 0.24], [0.15, 0.05, 0.1, 0.12], [0.03, 0.16, 0.05, 0.05]]),
        hoodoo: (s) => (cliff(s, "desert", [[0, 0, 0.15, 0.2], [0.01, 0, 0.085, 0.44]]), stone(s, 0.01, 0, 0.14, 0.13, "#a8764f", { y: 0.42, top: "#cba67a", n: 9, m: 4 })),
        crag0: (s) => cliff(s, "desert", [[0, 0, 0.25, 0.5], [0.22, 0.08, 0.15, 0.27], [-0.2, 0.09, 0.13, 0.18]]),
        crag1: (s) => cliff(s, "desert", [[-0.02, -0.03, 0.27, 0.78], [0.21, 0.03, 0.18, 0.52], [-0.2, 0.12, 0.15, 0.3], [0.08, 0.2, 0.1, 0.14]]),
      },
      plants: {
        barrel: (s) => (ink(s, "#6a7f48", 0.12, "leaf").ball(0, 0.05, 0, 0.065, 7, { sy: 1.05 }), bloom(s, [[0, 0.11, 0], [0.025, 0.105, 0.02]], ["#d96a4a", "#e0a03c"], 0.02)),
        opuntia: (s) => [[0, 0.05, 0, 0.055, 0.3], [-0.05, 0.13, 0.01, 0.042, -0.3], [0.05, 0.12, 0, 0.042, 0.9]].forEach(([x, y, z, r, a]) => s.at([x, y, z], () => ink(s, "#71854a", 0.1, "leaf").ball(0, 0, 0, r, 5, { sz: 0.35, sy: 1.25 }), a)),
        agave: (s) => cyc(7, (a, i) => frond(s, [0, 0.01, 0], a, 0.12 + (i % 2) * 0.02, 0.02, 1 + (i % 2) * 0.7, 0.5, "#7d9482", 2)),
        thorn(s) {
          for (let i = 0; i < 9; i++) {
            const a = i * 0.7,
              r = 0.07 + s.rnd() * 0.05;
            ink(s, "#8f7854", 0.12), beam(s, [0, 0, 0], [Math.cos(a) * r, 0.07 + s.rnd() * 0.07, Math.sin(a) * r], 0.005, 3);
          }
        },
        esparto: (s) => blades(s, 0, 0, 22, 0.13, 0.09, "#b59d5c", 0.009),
      },
      shore: {
        pebbles: (s) => cliff(s, "desert", [[0, 0, 0.08, 0.06], [0.11, 0.05, 0.05, 0.04], [-0.1, 0.06, 0.04, 0.03]], { m: 2, n: 7 }),
        shells: (s) => shells(s),
        dhow: (s) => rowboat(s, "#7d5638", 0.3, "#e6d8b8"),
        jars(s) {
          for (const [x, z, k] of [[-0.05, 0, 1], [0.05, 0.03, 0.8], [0.01, -0.07, 0.7]]) ink(s, "#b0694a", 0.1).cyl(x, 0, z, 0.018 * k, 0.05 * k, 7, { r2: 0.036 * k }).cyl(x, 0.05 * k, z, 0.036 * k, 0.035 * k, 7, { r2: 0.014 * k }).cyl(x, 0.085 * k, z, 0.014 * k, 0.016 * k, 7, { r2: 0.022 * k });
        },
        driftwood: (s) => log(s, "#c2b090"),
      },
      extras: {
        oasis(s) {
          pool(s, "#3f8a8f", "#a89a5c", 0.27, 0.18);
          s.at([-0.26, 0, -0.12], () => TREE.datepalm(s));
          s.at([0.25, 0, -0.14], () => TREE.palm(s, "#5f8240", 0.5, 0.12));
          for (const [x, z] of [[-0.26, 0.08], [-0.16, 0.17], [0.27, 0.06], [0.1, -0.2], [0.02, 0.2]]) blades(s, x, z, 9, 0.12, 0.06, "#6f8f42");
        },
        camels: (s) => (beast(s, -0.09, 0, 0.3, 0.17, 0.13, "#b88f5c", 0, { hump: 1, neck: 0.55 }), beast(s, 0.13, 0.07, 2.6, 0.16, 0.12, "#a87f50", "#8c3f34", { hump: 1, neck: 0.55 })),
        tent(s) {
          const H = [[-0.2, 0.0, -0.14], [0.2, 0.0, -0.14], [0.2, 0.0, 0.14], [-0.2, 0.0, 0.14]];
          for (const [i, c] of [[0, "#5a3f36"], [1, "#c2a878"], [2, "#5a3f36"]])
            for (const g of [-1, 1]) {
              const x0 = -0.2 + i * 0.133,
                x1 = x0 + 0.133,
                y = (x) => 0.17 - Math.abs(x) * 0.12;
              ink(s, c, 0.05).plate([[x0, y(x0), 0], [x1, y(x1), 0], [x1, 0.09, g * 0.12], [x0, 0.09, g * 0.12]], [0, 1, g], 1);
              if (g < 0 || i != 1) s.plate([[x0, 0.09, g * 0.12], [x1, 0.09, g * 0.12], [x1, 0, g * 0.15], [x0, 0, g * 0.15]], [0, 0.2, g], 1);
            }
          ink(s, "#6b4c36");
          for (const [x, , z] of H) beam(s, [x * 0.98, 0.1, z * 0.85], [x * 1.35, 0, z * 1.5], 0.004, 3);
          s.box(0.045, 0, 0.12, 0.01, 0.1, 0.01).box(-0.045, 0, 0.12, 0.01, 0.1, 0.01);
          ink(s, "#9c4436").box(0, 0.0, 0.05, 0.12, 0.01, 0.2);
        },
        cairn: (s) => [[0, 0.08, 0.06], [0.01, 0.06, 0.05], [-0.005, 0.045, 0.045], [0.004, 0.03, 0.04]].reduce((y, [x, r, h]) => (stone(s, x, 0, r, h, "#a8825e", { y, n: 7, m: 2, k: 6 }), y + h * 0.85), 0),
        ribs(s) {
          for (let i = 0; i < 5; i++) for (const g of [-1, 1]) ink(s, "#ddd2b8", 0.05).tube([[-0.16 + i * 0.08, -0.02, g * 0.1], [-0.15 + i * 0.08, 0.1 + Math.sin(i * 0.8) * 0.04, g * 0.11], [-0.14 + i * 0.08, 0.15 + Math.sin(i * 0.8) * 0.05, g * 0.03]], (t) => 0.012 - 0.007 * t, 3);
          ink(s, "#d3c6a8").box(0.27, 0, 0, 0.13, 0.055, 0.08, { bev: 0.012, top: [0.7, 0.7] });
          s.col("#4a3f34").box(0.27, 0.03, 0, 0.025, 0.02, 0.083);
        },
      },
    },
    arctic: {
      trees: ["fir", "fir2", "larch", "snag"],
      rocks: {
        rock0: (s) => cliff(s, "arctic", [[0, 0, 0.13, 0.14], [0.12, 0.07, 0.06, 0.06]]),
        rock1: (s) => cliff(s, "arctic", [[-0.04, 0, 0.18, 0.24], [0.15, 0.05, 0.1, 0.13]]),
        ice(s) {
          for (const [x, z, r, h, k] of [[0, 0, 0.09, 0.42, 0.05], [0.1, 0.04, 0.06, 0.26, 0.09], [-0.1, 0.03, 0.065, 0.3, -0.08], [0.02, 0.11, 0.045, 0.17, 0.02]]) {
            const R = cyc(5, (a) => [x + Math.cos(a) * r, -0.03, z + Math.sin(a) * r], x * 20),
              M = R.map(([a, , b]) => [a + k * 0.7, h * 0.72, b]),
              T = [x + k, h, z];
            R.forEach((p, i) => {
              const j = (i + 1) % 5,
                o = [p[0] + R[j][0] - 2 * x, 0.1, p[2] + R[j][2] - 2 * z];
              ink(s, "#8fc0d6", 0.12, "wet").plate([p, R[j], M[j], M[i]], o);
              ink(s, "#d5ebf3", 0.06, "wet").tri(M[i], M[j], T, o);
            });
          }
        },
        crag0: (s) => cliff(s, "arctic", [[0, 0, 0.23, 0.55], [0.2, 0.08, 0.15, 0.32], [-0.19, 0.09, 0.13, 0.2]]),
        crag1: (s) => cliff(s, "arctic", [[0, -0.02, 0.25, 0.86], [-0.21, 0.05, 0.17, 0.54], [0.2, 0.1, 0.16, 0.36], [0.02, 0.2, 0.12, 0.17]]),
      },
      plants: {
        drift: (s) => (stone(s, 0, 0, 0.15, 0.06, "#eef3f7", { n: 8, m: 2, k: 4 }), blades(s, 0.08, 0.06, 7, 0.1, 0.05, "#a8924f")),
        heath: (s) => crown(s, [[0, 0.03, 0, 0.09, "#7d4a48", 0.6], [0.09, 0.025, 0.04, 0.06, "#8f6a44", 0.6]], 25),
        sedge: (s) => (blades(s, 0, 0, 18, 0.12, 0.08, "#b09a58", 0.009), bloom(s, spots(s, 5, 0.06, 0.12, 0.15), ["#f4f4ee"], 0.014)),
        berries: (s) => (puff(s, 0, 0.05, 0, 0.085, "#4a6450", { q: 12 }), bloom(s, [[0.05, 0.09, 0.05], [-0.04, 0.1, 0.05], [0.02, 0.12, 0]], ["#b8322c"], 0.014), s.col("#eef3f7").cyl(-0.02, 0.105, -0.02, 0.045, 0.02, 5, { r2: 0.02 })),
      },
      shore: {
        floes: (s) => floes(s, [[0, 0, 0.19], [0.27, 0.08, 0.1], [-0.2, 0.17, 0.08]]),
        seal(s) {
          floes(s, [[0, 0, 0.22], [0.27, 0.12, 0.08]]);
          ink(s, "#66707a", 0.03, "wet").tube([[-0.15, 0.056, 0.03], [-0.09, 0.07, 0.015], [-0.01, 0.088, 0], [0.055, 0.1, 0], [0.095, 0.128, 0], [0.115, 0.165, 0]], (t) => [0.01, 0.03, 0.044, 0.044, 0.038, 0.026][Math.round(t * 5)], 7);
          s.ball(0.12, 0.176, 0, 0.03, 7).ball(0.145, 0.168, 0, 0.016, 5);
          s.col("#22262a").box(0.157, 0.172, 0, 0.006, 0.007, 0.01);
          ink(s, "#4c555d", 0.03, "wet");
          for (const g of [-1, 1]) s.plate([[-0.14, 0.058, 0.03], [-0.2, 0.054, 0.03 + g * 0.045], [-0.185, 0.054, 0.03 + g * 0.01]], [0, 1, 0], 1).plate([[0.06, 0.078, g * 0.034], [0.03, 0.05, g * 0.1], [-0.005, 0.05, g * 0.075], [0.015, 0.075, g * 0.036]], [0, 1, 0], 1);
        },
        piles: (s) => (piles(s, [[-0.13, 0, 0.16], [0, 0.03, 0.12, 0.015], [0.13, -0.01, 0.19, -0.01]], "#56483e", "#eef3f7"), floes(s, [[0.02, 0.14, 0.09]])),
        bones: (s) => NATURE.desert.extras.ribs(s),
        umiak: (s) => rowboat(s, "#8f3f34"),
      },
      extras: {
        igloo(s) {
          for (let j = 0; j < 4; j++) {
            const e0 = j * 0.36,
              e1 = (j + 1) * 0.36,
              q = (a, e) => [Math.cos(a) * Math.cos(e) * 0.17, Math.sin(e) * 0.165, Math.sin(a) * Math.cos(e) * 0.17];
            cyc(10, (a) => ink(s, "#e6eef4", 0.045).plate([q(a, e0), q(a + TAU / 10, e0), q(a + TAU / 10, e1), q(a, e1)], [Math.cos(a + 0.3), 0.5, Math.sin(a + 0.3)]), j * 0.3);
          }
          ink(s, "#eef3f7").plate(cyc(10, (a) => [Math.cos(a) * 0.024, 0.1635, Math.sin(a) * 0.024]), [0, 1, 0]);
          s.push().move(0.04, 0, 0.15).turn("y", -0.2);
          ink(s, "#dbe6ee").side([[-0.065, -0.02], [0.065, -0.02], [0.065, 0.05], [0.03, 0.09], [-0.03, 0.09], [-0.065, 0.05]], -0.05, 0.07, { bev: 0.006 });
          s.col("#7a5a34", "lamp"), arch(s, 0, 0, 0.076, 0.07, 0.0715, 4);
          s.pop();
        },
        sled(s) {
          ink(s, "#8a6644");
          for (const g of [-1, 1]) s.tube([[-0.13, 0.012, g * 0.04], [0.1, 0.012, g * 0.04], [0.15, 0.05, g * 0.04]], 0.006, 4);
          for (let i = 0; i < 5; i++) s.box(-0.11 + i * 0.05, 0.035, 0, 0.03, 0.01, 0.1);
          crate(s, -0.06, 0, 0.07, "#a07f4e", 0.045), ink(s, "#8f3f34").box(0.02, 0.045, 0, 0.07, 0.035, 0.08, { bev: 0.012 });
          s.col("#5d4632").box(-0.135, 0.02, 0.04, 0.008, 0.12, 0.008).box(-0.135, 0.02, -0.04, 0.008, 0.12, 0.008).box(-0.135, 0.135, 0, 0.01, 0.01, 0.09);
        },
        snowman(s) {
          ink(s, "#f0f4f8", 0.02).ball(0, 0.05, 0, 0.068, 8).ball(0, 0.135, 0, 0.047, 8).ball(0, 0.2, 0, 0.034, 8);
          ink(s, "#2b2b2e").cyl(0, 0.224, 0, 0.036, 0.006, 8).cyl(0, 0.228, 0, 0.023, 0.034, 8);
          for (const g of [-1, 1]) s.box(g * 0.011, 0.205, 0.031, 0.007, 0.007, 0.006), beam(s, [g * 0.04, 0.14, 0], [g * 0.12, 0.18, 0.01], 0.004, 3);
          s.col("#d8742c").cyl(0, 0.196, 0.03, 0.006, 0.035, 4, { ax: "z", r2: 0 });
          s.col("#b03a30").cyl(0, 0.168, 0, 0.036, 0.014, 8).box(0.022, 0.12, 0.036, 0.014, 0.05, 0.008);
        },
        reindeer: (s) => (beast(s, -0.1, 0.02, 0.4, 0.17, 0.13, "#6f5846", 0, { horn: [0.2, 0.62, 0.16, 0.05, 0.16], neck: 0.35, head: "#8a7462" }), beast(s, 0.12, -0.04, 2.8, 0.15, 0.115, "#8a725c", 0, { horn: [0.17, 0.5, 0.14, 0.05, 0.14], neck: 0.3 })),
        woodpile(s) {
          for (let j = 0; j < 3; j++) for (let i = 0; i < 5 - j; i++) ink(s, "#6b4f3a", 0.15).cyl(-0.09 + i * 0.045 + j * 0.022, 0.022 + j * 0.039, -0.07, 0.022, 0.14, 6, { ax: "z" });
          for (let i = 0; i < 2; i++) ink(s, "#eef3f7").box(-0.03 + i * 0.05, 0.12 + i * 0.004, 0, 0.06, 0.012, 0.13, { bev: 0.004 });
          ink(s, "#6b4f3a").cyl(0.18, 0, 0.02, 0.035, 0.05, 8);
          s.col("#5d4632"), beam(s, [0.18, 0.05, 0.02], [0.25, 0.12, 0.04], 0.006, 4);
          s.col("#8a9298", "metal").box(0.188, 0.045, 0.022, 0.035, 0.022, 0.008);
        },
      },
    },
    volcanic: {
      trees: ["blackpine", "ember", "charred", "treefern"],
      rocks: {
        rock0: (s) => cliff(s, "volcanic", [[0, 0, 0.13, 0.13], [0.12, 0.06, 0.06, 0.06]]),
        rock1: (s) => cliff(s, "volcanic", [[-0.04, 0, 0.18, 0.26], [0.15, 0.05, 0.1, 0.12]]),
        basalt: (s) => columns(s, [[0, 0, 0.5], [0.095, 0.055, 0.38], [-0.095, 0.055, 0.42], [0, 0.11, 0.24], [0.095, -0.055, 0.44], [-0.095, -0.055, 0.32], [0.19, 0, 0.17], [-0.19, 0, 0.13]]),
        lavarock(s) {
          cliff(s, "volcanic", [[0, 0, 0.2, 0.36], [0.18, 0.08, 0.1, 0.16]]);
          s.col("#ff5a18", "glow");
          for (const [a, b, c, d] of [[-0.06, 0.02, -0.02, 0.13], [-0.02, 0.13, -0.05, 0.22], [-0.02, 0.13, 0.04, 0.2], [0.04, 0.2, 0.03, 0.27]]) line(s, a, b, c, d, 0.013, 0.2 - Math.abs(b + d) * 0.13);
        },
        crag0: (s) => (cliff(s, "volcanic", [[0, 0, 0.21, 0.55], [-0.18, 0.08, 0.13, 0.24]]), columns(s, [[0.19, 0.05, 0.36], [0.27, 0.0, 0.2], [0.2, 0.15, 0.14]], 0.05)),
        crag1: (s) => cliff(s, "volcanic", [[0, -0.02, 0.23, 0.88], [-0.2, 0.05, 0.16, 0.56], [0.19, 0.1, 0.16, 0.4], [0.02, 0.2, 0.11, 0.17]]),
      },
      plants: {
        fireweed: (s) => {
          blades(s, 0, 0, 12, 0.1, 0.07, "#5f6e44");
          for (const [x, y, z] of spots(s, 6, 0.07, 0.14, 0.2)) ink(s, "#a8406c", 0.12, "leaf").cyl(x, 0.06, z, 0.013, y - 0.04, 3, { r2: 0.002, cap: false });
        },
        ash: (s) => blades(s, 0, 0, 20, 0.12, 0.09, "#8a7f68", 0.009),
        moss: (s) => crown(s, [[0, 0.012, 0, 0.09, "#57602f", 0.4], [0.1, 0.01, 0.04, 0.05, "#6d6c33", 0.4]], 20),
        redfern: (s) => cyc(7, (a, i) => frond(s, [0, 0.01, 0], a, 0.15, 0.024, 1.1 - (i % 2) * 0.35, 1.05, "#8f4a34", 2)),
      },
      shore: {
        stubs: (s) => columns(s, [[0, 0, 0.09], [0.085, 0.05, 0.05], [-0.085, 0.05, 0.12], [0, 0.1, 0.03], [0.085, -0.05, 0.14], [-0.085, -0.05, 0.06], [0.17, 0, 0.02]], 0.05),
        pebbles: (s) => cliff(s, "volcanic", [[0, 0, 0.08, 0.06], [0.11, 0.05, 0.05, 0.04], [-0.1, 0.06, 0.045, 0.03], [0.03, 0.11, 0.03, 0.025]], { m: 2, n: 7 }),
        driftwood: (s) => log(s, "#8f867c"),
        rowboat: (s) => rowboat(s, "#86583f"),
        piles: (s) => piles(s, [[-0.13, 0, 0.16], [0, 0.03, 0.1, 0.015], [0.13, -0.01, 0.2, -0.01]], "#3f3633"),
      },
      extras: {
        vent(s) {
          cliff(s, "volcanic", [[-0.09, 0, 0.09, 0.09], [0.09, 0.02, 0.1, 0.12], [0, -0.1, 0.09, 0.14], [0.01, 0.1, 0.07, 0.05]], { m: 2, n: 7 });
          s.col("#ff5a18", "glow").plate(cyc(6, (a) => [Math.cos(a) * 0.045, 0.03, Math.sin(a) * 0.04]), [0, 1, 0]);
          s.smoke = [[0, 0.08, 0]];
        },
        spring(s) {
          pool(s, "#4fb0ac", "#c9b48a", 0.2, 0.16);
          blot(s, 0, 0, 0.1, 0.08, 0.027, "#2f8490", "wet", 9, 0.1, 0.02);
          cliff(s, "volcanic", [[-0.22, -0.08, 0.06, 0.07], [0.2, -0.11, 0.07, 0.09], [0.24, 0.05, 0.04, 0.04]], { m: 2, n: 7 });
          s.smoke = [[0, 0.05, 0]];
        },
        sulfur(s) {
          for (const [x, z, r, h] of [[0, 0, 0.09, 0.16], [0.12, 0.05, 0.06, 0.09], [-0.1, 0.06, 0.055, 0.07]]) ink(s, "#8f7d36", 0.1).cyl(x, -0.02, z, r, h * 0.6, 7, { r2: r * 0.6, cap: false }), ink(s, "#b5a044", 0.1).cyl(x, h * 0.6 - 0.02, z, r * 0.6, h * 0.4, 7, { r2: r * 0.36, cap: false }), s.col("#3a3020").cyl(x, h - 0.026, z, r * 0.34, 0.001, 7);
          blot(s, 0.01, 0.03, 0.2, 0.15, 0.008, "#75683a", "matte", 9, 0.25);
          s.smoke = [[0, 0.16, 0]];
        },
        lava(s) {
          blot(s, 0, 0, 0.26, 0.17, 0.02, "#2f2a2c", "matte", 11, 0.2);
          blot(s, 0, 0, 0.2, 0.12, 0.026, "#e04a14", "glow", 9, 0.2, 0.01);
          for (const [x, z, r] of [[-0.07, 0.02, 0.05], [0.06, -0.03, 0.06], [0.07, 0.05, 0.035]]) blot(s, x, z, r, r * 0.7, 0.031, "#3a3031", "matte", 6, 0.25, 0.02);
        },
        goats: (s) => [[-0.09, 0, 0.5, "#d9d0c0"], [0.08, 0.05, 2.4, "#5d4a40"], [0.03, -0.1, -0.5, "#9a8570"]].forEach(([x, z, a, c]) => beast(s, x, z, a, 0.115, 0.085, c, 0, { horn: [0.08, 0.3, 0.2, 0.05], neck: 0.25 })),
        station(s) {
          ink(s, "#6d6864").box(0, -0.03, 0, 0.2, 0.05, 0.16);
          ink(s, "#c9803a").box(-0.03, 0.02, 0, 0.11, 0.1, 0.11, { bev: 0.008 });
          s.col("#c07f38", "lamp"), wall(s, -0.03, 0, 0.11, 0.11, 0, () => quad(s, 0.015, 0.06, 0.04, 0.035, 0.002));
          ink(s, "#8a9092", 0, "metal").box(-0.03, 0.12, 0, 0.13, 0.01, 0.13);
          ink(s, "#c9c4b4"), beam(s, [0.06, 0, 0], [0.06, 0.28, 0], 0.008), beam(s, [0.02, 0.24, 0], [0.1, 0.24, 0], 0.005, 3);
          s.col("#e8e2d0").ball(0.06, 0.29, 0, 0.018, 6), s.plate([[0.1, 0.255, 0], [0.15, 0.24, 0], [0.1, 0.225, 0]], [0, 0, 1], 1);
        },
      },
    },
  };
  for (const k in TREE)
    DEF[k] = (s) => {
      TREE[k](s);
      // Die Landschaft dunkelt Laub kräftig ab, deshalb hier heller als im Beet
      for (const f of s.faces) if (f.c[3] == 7) f.c = f.c.map((x, i) => (i < 3 ? Math.min(255, x * 1.22) : x));
      return { parts: [{ ...part(s, { smooth: 50 }), two: 1 }] };
    };
  for (const b in NATURE) {
    SETS[b] = { trees: NATURE[b].trees };
    for (const g of ["rocks", "plants", "shore", "extras"])
      SETS[b][g] = Object.entries(NATURE[b][g]).map(([k, f]) => {
        const n = b + "_" + k;
        DEF[n] = (s) => {
          f(s);
          return { parts: [{ ...part(s, { smooth: g == "rocks" || g == "shore" ? 24 : 50 }), two: 1 }], smoke: s.smoke || [] };
        };
        return n;
      });
  }

  // ---------- Zugriff ----------
  const memo = new Map();
  /** Modell zum Namen in der Bauweise der Landschaft; gebaut wird beim ersten Aufruf. */
  const get = (name, biome = "temperate") => {
    const f = DEF[name],
      b = STY[biome] ? biome : "temperate",
      k = f && f.length > 1 ? name + "/" + b : name;
    if (!f) throw new Error("Props: unbekannter Name " + name);
    if (!memo.has(k)) {
      const m = f(make(), b),
        lo = [9, 9, 9],
        hi = [-9, -9, -9];
      for (const p of m.parts)
        for (let i = 0; i < 3; i++) {
          lo[i] = Math.min(lo[i], p.mesh.box[0][i] + (p.at ? p.at[i] : 0));
          hi[i] = Math.max(hi[i], p.mesh.box[1][i] + (p.at ? p.at[i] : 0));
        }
      memo.set(k, { alt: 0, ...m, len: Math.max(hi[0] - lo[0], hi[2] - lo[2]), h: hi[1] });
    }
    return memo.get(k);
  };
  /** Namen der Naturteile einer Landschaft. */
  const set = (biome) => SETS[biome] || SETS.temperate;
  return { get, set, names: Object.keys(DEF) };
})();
