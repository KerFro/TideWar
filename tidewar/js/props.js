// Gebäude, Pflanzen, Felsen und Gegenstände, rein aus Code. Format wie in models.js, siehe docs/ARCHITEKTUR.md,
// Abschnitt 12.
//
//   Props.get("city0", "desert") -> { parts: [{ mesh, at, mv, ax, sp, hz, two, on, lod }], len, h, smoke, lights, ray }
//   Props.set("desert")          -> { trees, rocks, plants, shore, extras }: Namen für get()
//
// Gebaut wird beim ersten Aufruf, danach kommt dasselbe Modell aus dem Zwischenspeicher.
// Freiwillige Zusätze: smoke = [[x, y, z], …] Mündungen für Rauch und Dampf,
//                      lights = [[x, y, z, Reichweite, r, g, b, on], …] Lampen für GL.lamp (nachts),
//                      ray = [x, y, z, Größe] Lampe mit umlaufendem Strahl (Leuchtturm).
// on: Teil oder Lampe gibt es nur, solange der Bau Meridian gehört (1) oder solange nicht (0): Das Leuchtfeuer brennt,
// das Tor steht offen. Ohne Angabe immer.
// lod: Große Bauten gibt es in bis zu drei Fassungen, terrain.js zeigt je nach Abstand eine davon: nah (1) mit echten
// Fensterlaibungen, Rinnen, Blumenkästen, nur ab der Güte high (Shape.fine > 1) · mittel (2) · fern (4) ohne alles Haarfeine.
//
// Aufbau der Datei: Farbe · Kleinteile (einmal gebacken, oft gesetzt) · Wände · Dächer · Kleinkram · Bäume in der Stadt ·
// Bausteine der Natur · Bauweisen je Landschaft · Fenster · Häuser · Türme · Stadtteile · große Häuser · Städte · Werke ·
// Hauptquartiere · Beiwerk · Natur. Maßstab: Stockwerk FL = 0,13. Süden (+z) ist die Schauseite, dort bleibt Platz für die Einheit.
const Props = (() => {
  const TAU = Math.PI * 2,
    FL = 0.13;

  // ---------- Farbe ----------
  const rgb = (c) => (Array.isArray(c) ? c : [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  const mix = (a, b, t) => ((a = rgb(a)), (b = rgb(b)), a.map((x, i) => x + (b[i] - x) * t));
  const pick = (s, l) => l[(s.rnd() * l.length) | 0];
  /** Farbe setzen: "#rrggbb", [r, g, b] oder Zahl 0..1 = Spielerfarbe. v = Streuung je Fläche, m = Werkstoff. */
  const ink = (s, c, v = 0, m) => {
    const k = 1 + (s.rnd() - 0.5) * 2 * v;
    if (c.slot != null) return slot(s, c.slot, k);
    if (typeof c == "number") return m ? s.col([Math.min(255, c * k * 255), 0, 0], m) : s.team(Math.min(1, c * k));
    return s.col(rgb(c).map((x) => Math.min(255, x * k)), m);
  };
  /** Dachfarbe: Zahl = Ziegel in Spielerfarbe. */
  const roofing = (c, m = "roof") => (typeof c == "number" ? "tiles" : m);

  // ---------- Kleinteile ----------
  // Fenster, Türen, Fässer, Laubballen kehren hundertfach wieder. Sie werden einmal gebaut und für sich gebacken, also mit feiner
  // Verschattung, danach nur noch kopiert: Das spart Zeit für Einzelheiten. Farben kommen beim Setzen dazu, siehe slot().
  const dies = new Map();
  let rich = false; // Entsteht gerade die reiche Fassung für die Nähe?
  /** Platzhalter für die i-te Farbe eines Kleinteils, v = Helligkeit 0 … 2. */
  const slot = (s, i, v = 1) => s.col([v * 127, 0, 0], 200 + i);
  /** Farbe für ein Kleinteil: wie ink, aber als Wert [r, g, b, Werkstoff]. */
  const tone = (s, c, v = 0, m) => (ink(s, c, v, m), s.tri([0, 0, 0], [0, 0, 0], [0, 0, 0]), s.faces.pop().c);
  /** Scheibe: k Helligkeit nachts, p Anteil der Fenster, in denen Licht brennt. */
  const glow = (s, k = 0.7, p = 0.55) => [k * 255 * (0.75 + s.rnd() * 0.25), p * 255, s.rnd() * 255, Shape.MAT.pane];
  /** Punkt in Modellkoordinaten, also nach move/turn. */
  const spot = (s, p) => (s.tri(p, p, p), s.faces.pop().p[0]);
  /**
   * Setzt das Kleinteil key an die aktuelle Stelle; f(q) baut es beim ersten Mal. tint[i] füllt slot i.
   * out: wohin es frei steht (Wand: z nach außen), dort wird die Verschattung durch die Umgebung gemessen.
   */
  const die = (s, key, f, tint = [], out = [0, 1, 0]) => {
    const k = key + "/" + Shape.fine + rich;
    let m = dies.get(k);
    if (!m) {
      const q = make();
      f(q);
      m = part(q, { ground: false }).mesh;
      Object.assign(m, { f: new Float32Array(m.data), i8: new Int8Array(m.data), u8: new Uint8Array(m.data) });
      dies.set(k, m), (m.key = key);
    }
    const o = spot(s, [0, 0, 0]),
      ax = (p) => spot(s, p).map((v, i) => v - o[i]);
    (s.dies ||= []).push({ m, o, x: ax([1, 0, 0]), y: ax([0, 1, 0]), z: ax([0, 0, 1]), tint, out: ax(out) });
    return s;
  };
  /** An der Wand: x Mitte, y Unterkante. */
  const stick = (s, x, y, key, f, tint) => {
    s.push().move(x, y, 0);
    return die(s, key, f, tint, [0, 0, 1]).pop();
  };
  /** Kleinkram nur für die reiche Fassung. Eigener Zufall, damit sonst alles gleich bleibt und der Wechsel nicht auffällt. */
  const fein = (s, f) => {
    if (!rich) return s;
    const r = s.rnd;
    let k = (s.faces.length * 7919 + (s.dies || []).length) >>> 0;
    s.rnd = () => (k = (Math.imul(k, 1664525) + 1013904223) >>> 0) / 4294967296;
    f(s);
    s.rnd = r;
    return s;
  };
  /** f läuft schlicht, wenn on zutrifft: für Rückseiten und Wände, die man kaum sieht. */
  const plain = (on, f) => {
    const r = rich;
    if (on) rich = false;
    f();
    rich = r;
  };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    unit = (a) => {
      const l = Math.hypot(...a) || 1;
      return a.map((v) => v / l);
    };
  /** Kopiert die ersten n0 Ecken des Netzes und setzt dahinter die Kleinteile L ein; ao(i) = Verschattung am Ort des i-ten. */
  const weld = (mesh, n0, L, ao) => {
    const B = Shape.SIZE,
      W = B / 4,
      n = n0 + L.reduce((a, d) => a + d.m.n, 0),
      u8 = new Uint8Array(n * B),
      f = new Float32Array(u8.buffer),
      i8 = new Int8Array(u8.buffer),
      lo = [9, 9, 9],
      hi = [-9, -9, -9];
    u8.set(new Uint8Array(mesh.data, 0, n0 * B));
    for (let v = 0; v < n0; v++) for (let i = 0; i < 3; i++) (lo[i] = Math.min(lo[i], f[v * W + i])), (hi[i] = Math.max(hi[i], f[v * W + i]));
    let v = n0;
    L.forEach(({ m, o, x, y, z, tint }, j) => {
      const cx = cross(y, z),
        cy = cross(z, x),
        cz = cross(x, y),
        det = x[0] * cx[0] + x[1] * cx[1] + x[2] * cx[2],
        g = Math.sign(det),
        k = Math.cbrt(Math.abs(det)), // Maßstab
        k0 = ao(j);
      for (let i = 0; i < m.n; i++, v++) {
        // Gespiegelt: zweite und dritte Ecke tauschen, sonst zeigt das Dreieck nach innen
        const r = g < 0 && i % 3 ? i + (i % 3 == 1 ? 1 : -1) : i,
          a = r * W,
          b = r * B,
          e = v * B,
          px = m.f[a],
          py = m.f[a + 1],
          pz = m.f[a + 2],
          nx = m.i8[b + 12],
          ny = m.i8[b + 13],
          nz = m.i8[b + 14];
        let l = 0;
        const N = [0, 0, 0];
        for (let c = 0; c < 3; c++) {
          const p = o[c] + x[c] * px + y[c] * py + z[c] * pz;
          f[v * W + c] = p;
          if (p < lo[c]) lo[c] = p;
          if (p > hi[c]) hi[c] = p;
          N[c] = (cx[c] * nx + cy[c] * ny + cz[c] * nz) * g;
          l += N[c] * N[c];
        }
        l = 127 / Math.sqrt(l || 1);
        for (let c = 0; c < 3; c++) i8[e + 12 + c] = Math.round(N[c] * l);
        i8[e + 15] = Math.max(8, m.i8[b + 15] * k0);
        const M = m.u8[b + 19],
          q = M >= 200 ? tint[M - 200] : null,
          h = m.u8[b + 16] / 127;
        if (q) for (let c = 0; c < 4; c++) u8[e + 16 + c] = c == 3 ? q[3] : Math.min(255, q[c] * (c && q[3] == Shape.MAT.pane ? 1 : h));
        else for (let c = 0; c < 4; c++) u8[e + 16 + c] = m.u8[b + 16 + c];
        i8[e + 20] = m.i8[b + 20];
        i8[e + 21] = m.i8[b + (g < 0 ? 22 : 21)];
        i8[e + 22] = m.i8[b + (g < 0 ? 21 : 22)];
        f[v * W + 6] = m.f[a + 6] * k;
      }
    });
    return { data: u8.buffer, n, box: [lo, hi] };
  };
  /** Netz fertigstellen. Flächen mit f.o = [Mitte, Stauchung] (Laub) werden wie ein Ellipsoid beleuchtet statt kantig, innen nur mäßig dunkel. */
  const part = (s, o = {}) => {
    const F = s.faces,
      D = s.dies || [],
      n0 = F.length;
    // Je Kleinteil hängt hinten ein winziges Dreieck dran: Dort misst done() die Verschattung durch die Umgebung
    for (const d of D) {
      const n = unit(d.out),
        a = unit(cross(n, Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])),
        b = cross(n, a),
        at = (u, v) => d.o.map((x, i) => x + n[i] * 0.004 + (a[i] * u + b[i] * v) * 0.003);
      F.push({ p: [at(0, 0), at(1, 0), at(0, 1)], c: [0, 0, 0, 0], g: 0 });
    }
    const mesh = s.done({ ground: 0, ...o }),
      N = new Int8Array(mesh.data),
      P = new Float32Array(mesh.data),
      B = Shape.SIZE,
      W = B / 4;
    F.length = n0;
    if (s.soft) {
      let v = 0;
      for (const f of F) {
        const [a, b, c] = f.p,
          u = a.map((x, i) => b[i] - x),
          w = a.map((x, i) => c[i] - x);
        if (Math.hypot(...cross(u, w)) < 1e-9) continue; // lässt done() aus
        for (let k = 0; k < 3; k++, v++) {
          if (!f.o) continue;
          const d = [P[v * W] - f.o[0], (P[v * W + 1] - f.o[1]) / f.o[3] ** 2, P[v * W + 2] - f.o[2]],
            l = Math.hypot(...d) || 1;
          d.forEach((x, i) => (N[v * B + 12 + i] = (x / l) * 126));
          N[v * B + 15] = Math.max(N[v * B + 15], 82);
          N[v * B + 20] = N[v * B + 21] = N[v * B + 22] = 0; // Laub hat keine Kanten
        }
      }
    }
    if (!D.length) return { mesh };
    const v0 = mesh.n - D.length * 3;
    return { mesh: weld(mesh, v0, D, (i) => N[(v0 + i * 3) * B + 15] / 127) };
  };

  // ---------- Wände ----------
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
  /** Scheibe auf der Wand. */
  const disc = (s, x, y, r, z = 0.006, n = 10) =>
    s.plate(Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * TAU) * r, y + Math.sin((i / n) * TAU) * r, z]), [0, 0, 1]);
  /** Waagerechte Fläche in Modellkoordinaten. */
  const quadTop = (s, x, y, z, w, d) =>
    s.plate([[x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y, z + d / 2], [x - w / 2, y, z + d / 2]], [0, 1, 0]);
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
  /** Flacher Balken: nur die Vorderseite, die langen Kanten erst in der Nähe. Für Fachwerk, Lisenen, Gesimse. */
  const stab = (s, x, y, w, h, t = 0.006, z = 0) => {
    const a = x - w / 2,
      b = x + w / 2,
      c = y + h,
      e = z + t;
    quad(s, x, y, w, h, e);
    return fein(s, () =>
      w > h
        ? s.plate([[a, c, z], [b, c, z], [b, c, e], [a, c, e]], [0, 1, 0]).plate([[a, y, z], [b, y, z], [b, y, e], [a, y, e]], [0, -1, 0])
        : s.plate([[a, y, z], [a, c, z], [a, c, e], [a, y, e]], [-1, 0, 0]).plate([[b, y, z], [b, c, z], [b, c, e], [b, y, e]], [1, 0, 0]),
    );
  };
  /** Teilung eines Bogens der Breite w. */
  const seg = (w) => (w < 0.05 ? 4 : 6);
  /** Bogenfläche (Tor, Fenster) mit runder Oberkante; pt > 1: spitz. */
  const arch = (s, x, y, w, h, z = 0.004, n = 5, pt = 1) => s.plate([[x - w / 2, y, z], [x + w / 2, y, z], ...bow(x, y + h, w, n, pt).map(([a, b]) => [a, b, z])], [0, 0, 1]);
  /** Punkte eines Bogens von rechts nach links, Scheitel bei y; pt = Höhe zu halber Breite, über 1 als Spitzbogen. */
  const bow = (x, y, w, n, pt = 1) => {
    const r = w / 2,
      H = r * pt,
      c = pt > 1 ? (H * H - r * r) / (2 * r) : 0, // Spitzbogen: Mittelpunkt des Kreises jenseits der Achse
      m = Math.atan2(H, c);
    return Array.from({ length: n + 1 }, (_, i) => {
      const u = (2 * i) / n;
      if (pt <= 1) return [x + Math.cos((u * Math.PI) / 2) * r, y - H + Math.sin((u * Math.PI) / 2) * H];
      const a = m * Math.min(u, 2 - u);
      return [x + (u > 1 ? -1 : 1) * ((r + c) * Math.cos(a) - c), y - H + (r + c) * Math.sin(a)];
    });
  };
  /** Schräger Strich auf der Wand von (x0, y0) nach (x1, y1). */
  const line = (s, x0, y0, x1, y1, w, z = 0.005) => {
    const l = Math.hypot(x1 - x0, y1 - y0) || 1,
      u = ((y1 - y0) / l) * (w / 2),
      v = ((x1 - x0) / l) * (w / 2);
    return s.plate([[x0 - u, y0 + v, z], [x0 + u, y0 - v, z], [x1 + u, y1 - v, z], [x1 - u, y1 + v, z]], [0, 0, 1]);
  };
  /** Schräger Balken auf der Wand; wie stab. */
  const brace = (s, x0, y0, x1, y1, w, t = 0.006) => {
    line(s, x0, y0, x1, y1, w, t);
    return fein(s, () => {
      const l = Math.hypot(x1 - x0, y1 - y0) || 1,
        u = (y1 - y0) / l,
        v = (x1 - x0) / l;
      for (const g of [-1, 1]) {
        const a = [x0 + (g * u * w) / 2, y0 - (g * v * w) / 2],
          b = [x1 + (g * u * w) / 2, y1 - (g * v * w) / 2];
        s.plate([[...a, 0], [...b, 0], [...b, t], [...a, t]], [g * u, -g * v, 0]);
      }
    });
  };
  /**
   * Wand mit echten Öffnungen: W breit von y0 bis y1, darüber ein Giebel der Höhe g (oben um den Anteil kw gekappt).
   * O = [{ x, y, w, h, pt }]: x Mitte, y Unterkante, pt: Bogen wie bei bow. Laibung und Füllung bringt das Kleinteil mit.
   * Die schlichte Fassung bleibt geschlossen, dort liegen die Fenster auf der Wand.
   */
  const pierce = (s, W, y0, y1, O = [], { g = 0, kw = 0 } = {}) => {
    if (!rich) O = [];
    const top = y1 + g * (1 - kw),
      half = (y) => (y <= y1 + 1e-6 ? W / 2 : (W / 2) * (1 - (y - y1) / g)),
      Y = [...new Set([y0, y1, top, ...O.flatMap((o) => [o.y, o.y + o.h])].map((v) => +v.toFixed(5)))].filter((v) => v >= y0 - 1e-6 && v <= top + 1e-6).sort((a, b) => a - b);
    for (let k = 1; k < Y.length; k++) {
      const a = Y[k - 1],
        e = Y[k];
      let l = [-half(a), -half(e)];
      for (const o of [...O.filter((o) => o.y < e - 1e-5 && o.y + o.h > a + 1e-5).sort((p, q) => p.x - q.x), null]) {
        const r = o ? [o.x - o.w / 2, o.x - o.w / 2] : [half(a), half(e)];
        s.plate([[l[0], a, 0], [r[0], a, 0], [r[1], e, 0], [l[1], e, 0]], [0, 0, 1]);
        if (o) l = [o.x + o.w / 2, o.x + o.w / 2];
      }
    }
    for (const { x, y, w, h, pt } of O) {
      if (!pt) continue;
      const k = seg(w),
        P = bow(x, y + h, w, k, pt); // Zwickel über dem Bogen
      for (let i = 0; i < k; i++) s.plate([[x + (i < k / 2 ? w : -w) / 2, y + h, 0], [...P[i], 0], [...P[i + 1], 0]], [0, 0, 1]);
    }
    return s;
  };
  /** Laibung einer Öffnung w × h, t tief, in der gesetzten Farbe; Unterkante y = 0, pt: Bogen. */
  const reveal = (s, w, h, t, pt) => {
    const L = [[w / 2, 0], ...(pt ? bow(0, h, w, seg(w), pt) : [[w / 2, h], [-w / 2, h]]), [-w / 2, 0]];
    for (let i = 1; i < L.length; i++) {
      const [p, q] = [L[i - 1], L[i]];
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4) s.plate([[...p, 0], [...q, 0], [...q, -t], [...p, -t]], [-(p[0] + q[0]) / 2, h / 2 - (p[1] + q[1]) / 2, 0]);
    }
    return s;
  };
  /** Stab von a nach b, n-kantig, ohne Deckel. */
  const beam = (s, a, b, r = 0.01, n = 4) => s.tube([a, b], r, n, { cap: false });
  /** Seil oder Kabel zwischen zwei Punkten, hängt um sag durch. */
  const rope = (s, a, b, sag = 0.03, r = 0.0018, n = 6) => s.tube(Array.from({ length: n + 1 }, (_, i) => a.map((v, k) => v + ((b[k] - v) * i) / n - (k == 1 ? sag * 4 * (i / n) * (1 - i / n) : 0))), r, 3, { cap: false });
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

  // ---------- Dächer ----------
  /**
   * Satteldach über w × d mit First entlang z: Traufe y, Firsthöhe r. Reihen mit kleiner Stufe, Ortgang in eigener Farbe.
   * o: { n: Reihen, o: Überstand, th: Dicke, end: Farbe der Stirnseiten, from: Beginn auf der Schräge (Schnee), up: Abstand,
   *      m: Werkstoff, kw: Krüppelwalm, Anteil der Firsthöhe, oz: Überstand am Giebel, sag: First hängt durch }
   */
  const gable = (s, w, d, y, r, c, { n = 3, o = 0.03, th = 0.022, st = 0.008, end, from = 0, up = 0, m = roofing(c), kw = 0, oz = o } = {}) => {
    const hw = w / 2,
      l = Math.hypot(hw, r),
      nx = r / l,
      ny = hw / l,
      hz = d / 2 + oz,
      ex = hw + o,
      k = r / hw,
      t1 = 1 - (kw * hw) / ex, // hier beginnt der Walm
      run = kw * hw * 0.9, // so weit springt der First zurück
      T = [...new Set([...Array.from({ length: n + 1 }, (_, i) => from + ((1 - from) * i) / n), ...(kw ? [t1] : [])])].sort((a, b) => a - b),
      Z = (t) => (kw && t > t1 ? hz - (run * (t - t1)) / (1 - t1) : hz);
    for (const g of [1, -1]) {
      const P = (t, q, z) => (t > 0.999 ? [0, y + r + (q + up) / ny, z] : [g * (ex * (1 - t) + nx * (q + up)), y + r - k * ex * (1 - t) + ny * (q + up), z]);
      for (let i = 1; i < T.length; i++) {
        const [a, b] = [T[i - 1], T[i]],
          [za, zb] = [Z(a), Z(b)],
          u = i > 1 && Math.abs(a - t1) < 1e-6 && kw ? 0 : st; // am Walm keine Stufe
        ink(s, c, 0.05, m);
        s.plate([P(a, th + u, -za), P(a, th + u, za), P(b, th, zb), P(b, th, -zb)], [g * nx, ny, 0]);
        if (u) s.plate([P(a, i > 1 ? th : 0, -za), P(a, i > 1 ? th : 0, za), P(a, th + st, za), P(a, th + st, -za)], [g * ny, -nx, 0]);
        if (b > t1 + 1e-6 && kw) continue;
        if (end) ink(s, end);
        for (const e of [-1, 1]) s.plate([P(a, 0, e * hz), P(b, 0, e * hz), P(b, th, e * hz), P(a, th + u, e * hz)], [0, 0, e]);
      }
      s.plate([P(from, 0, -hz), P(from, 0, hz), P(t1, 0, hz), P(1, 0, Z(1)), P(1, 0, -Z(1)), P(t1, 0, -hz)], [-g * nx, -ny, 0]);
      if (kw && g > 0)
        for (const e of [-1, 1]) {
          const a = P(t1, 0, e * hz),
            q = [-a[0], a[1], a[2]],
            A = P(t1, th, e * hz),
            Q = [-A[0], A[1], A[2]],
            F = [0, P(1, th, 0)[1], e * Z(1)];
          ink(s, c, 0.05, m).plate([A, Q, F], [0, 0.6, e]);
          if (end) ink(s, end);
          s.plate([a, q, Q, A], [0, 0, e]);
        }
    }
    return s;
  };
  /** Walm-, Zelt- oder Mansarddach: unten w × d plus Überstand o, oben tw × td, Kurve p > 1 schwingt aus. m Werkstoff. */
  const hip = (s, x, z, w, d, y, r, c, { n = 2, o = 0.03, tw = Math.max(0, w - d), td = Math.max(0, d - w), th = 0.018, st = 0.008, p = 1, m = roofing(c) } = {}) => {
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
        const e = (k + 1) % 4;
        ink(s, c, 0.05, m);
        s.plate([B[k], B[e], C[e], C[k]], out).plate([A[k], A[e], B[e], B[k]], [out[0], -0.2, out[2]]);
      });
      if (i == n - 1 && tw * td) s.plate(C, [0, 1, 0]);
      if (!i) s.plate(A, [0, -1, 0]);
    }
    return s;
  };
  /** Spitze über einem n-Eck: Ringe [[Radius, Höhe], …] von unten nach oben, kantig; e0 dreht. */
  const spire = (s, x, z, R, n, c, { m, e0 = Math.PI / n, v = 0.05 } = {}) => {
    const P = (r, y, i) => [x + Math.cos((i / n) * TAU + e0) * r, y, z + Math.sin((i / n) * TAU + e0) * r];
    for (let j = 1; j < R.length; j++)
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n) * TAU + e0,
          k = (R[j - 1][0] - R[j][0]) / (R[j][1] - R[j - 1][1] || 1e-6);
        ink(s, c, v, m).plate([P(...R[j - 1], i), P(...R[j - 1], i + 1), P(...R[j], i + 1), P(...R[j], i)], [Math.cos(a), Math.max(-9, Math.min(9, k)), Math.sin(a)]);
      }
    return s;
  };
  /** Palmdach: überlappende Lagen mit ausgefranstem Rand über w × d. */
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
        ink(s, c, 0.1, typeof c == "number" ? undefined : "thatch");
        s.plate([p, A[j], B[j], B[i]], [Math.cos(u), 0.6, Math.sin(u)]);
      });
      if (!a) {
        ink(s, typeof c == "number" ? 0.1 : mix(c, "#000000", 0.55));
        s.plate(A.map((p) => [p[0], y + 0.003, p[2]]), [0, -1, 0]);
      } else if (b == 1) s.plate(B, [0, 1, 0]);
    }
    return s;
  };

  // ---------- Kleinkram für Höfe und Straßen ----------
  /** Fahne am Mast; art 0: Stadt mit Turm im Schild, 1: Kreis und Welle (Meridian), 2: Raute und Zahnrad (Cinder). Ecke oben am Mast bei (x, y, z), l lang, h hoch. */
  const flag = (x, y, z, l = 0.44, h = 0.26, art = 0) => {
    const s = Shape.make(),
      n = 8,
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
        cx = l * 0.4,
        r = h * 0.33,
        blob = (n, f, v, e, x = cx) => {
          tone(v);
          const P = cyc(n, (a, i) => pt(x + Math.sin(a) * f(i) * r, -h / 2 + Math.cos(a) * f(i) * r, e));
          P.forEach((p, i) => s.plate([pt(x, -h / 2, e), p, P[(i + 1) % n]], [0, 0, g]));
        },
        wave = (k) => (x) => k + Math.sin(((x - cx) / r) * 5) * 0.05;
      if (!art) {
        // Stadtfahne: dunkles Feld, helle Säume, heller Schild mit Turm
        field(0, l, 0.12, 0.88, 0, 0.22), field(0, l, 0, 0.12, 0, 1), field(0, l, 0.88, 1, 0, 1);
        blob(8, (i) => (i % 2 ? 1.02 : 1.06), 1, 0.006);
        const u = r * 0.17,
          Z = (a, b, c, d) => (tone(0.12), s.plate([pt(cx + a * u, -h / 2 + b * u, 0.01), pt(cx + c * u, -h / 2 + b * u, 0.01), pt(cx + c * u, -h / 2 + d * u, 0.01), pt(cx + a * u, -h / 2 + d * u, 0.01)], [0, 0, g]));
        Z(-2, -4, 2, 1.4), Z(-2.8, 1.4, 2.8, 2.4), Z(-2.8, 2.4, -1.5, 3.9), Z(-0.65, 2.4, 0.65, 3.9), Z(1.5, 2.4, 2.8, 3.9);
      } else field(0, l, 0, 0.88, 0, 0.25), field(0, l, 0.88, 1, 0, 1);
      if (art == 1) blob(14, () => 1, 1, 0.006), field(cx - r * 0.96, cx + r * 0.96, wave(0.5), wave(0.62), 0.01, 0.1);
      if (art == 2) blob(4, () => 1.42, 1, 0.006), blob(12, (i) => (i % 2 ? 0.8 : 0.58), 0.1, 0.009), blob(4, () => 0.28, 1, 0.012);
    }
    const mesh = s.done({ ao: 0 }),
      N = new Int8Array(mesh.data);
    // Tuch lässt Licht durch: Normalen zum Himmel gekippt, sonst wäre die Fahne im Streiflicht fast schwarz
    for (let i = 12; i < N.length; i += Shape.SIZE) (N[i] = 0), (N[i + 1] = 108), (N[i + 2] = Math.sign(N[i + 2]) * 66);
    return { id: "flag", mesh, at: [x, y, z] };
  };
  /** Mast mit Sockel, Klampe und Knauf. */
  const mast = (s, x, z, h, y = 0, c = "#cfc8b4") => {
    ink(s, "#8f897c", 0, "stone").cyl(x, y - 0.03, z, 0.034, 0.05, 8, { r2: 0.028 });
    ink(s, c, 0, "wood").cyl(x, y, z, 0.013, h - y, 6, { r2: 0.008, cap: false });
    return s.col("#d8a54a", "chrome").ball(x, h, z, 0.018, 6);
  };
  /** Mast mit Fahne ab Höhe o.y, dann fertig. o: { y, l, h, art, parts, lights, ray, sea: steht im Wasser } */
  const hoist = (s, x, z, h, o = {}) => {
    mast(s, x, z, h, o.y);
    // Flächen, die ganz im Boden liegen, sieht niemand
    if (!o.sea) s.faces.splice(0, 1e6, ...s.faces.filter((f) => f.p.some((q) => q[1] > 0.002)));
    return { parts: [part(s), flag(x + 0.008, h - 0.02, z, o.l, o.h, o.art), ...(o.parts || [])], smoke: s.smoke || [], lights: o.lights, ray: o.ray };
  };
  /** Kleinteil am Boden: Mitte x/z, Höhe y, gedreht um a, k-fach groß. */
  const lay = (s, x, z, a, key, f, tint, y = 0, k = 1) => {
    s.push().move(x, y, z);
    if (a) s.turn("y", a);
    if (k != 1) s.size(...[k].flat());
    return die(s, key, f, tint).pop();
  };
  const barrel = (s, x, z, c = "#6d4a30", y = 0) =>
    lay(s, x, z, s.rnd() * 6, "fass", (q) => {
      const n = rich ? 7 : 6;
      slot(q, 0).cyl(0, 0, 0, 0.022, 0.03, n, { r2: 0.027, cap: false }).cyl(0, 0.03, 0, 0.027, 0.03, n, { r2: 0.022, cap: false });
      slot(q, 0, 0.8), quadTop(q, 0, 0.055, 0, 0.032, 0.032);
      if (!rich) return;
      ink(q, "#4b4a47", 0, "metal");
      for (const v of [0.008, 0.044]) q.cyl(0, v, 0, 0.0265, 0.007, 7, { cap: false });
    }, [tone(s, c, 0.1, "wood")], y);
  const crate = (s, x, z, k = 0.05, c = "#a07f4e", y = 0) =>
    lay(s, x, z, 0, "kiste", (q) => {
      if (!rich) return slot(q, 0).box(0, 0, 0, 1, 0.84, 1);
      slot(q, 0, 0.9).box(0, 0, 0, 0.92, 0.8, 0.92);
      slot(q, 0, 1.08), quadTop(q, 0, 0.84, 0, 1, 1);
      walls(q, 0, 0, 0.92, 0.92, () => {
        for (const v of [0, 0.7]) quad(q, 0, v, 1, 0.14, 0.04);
        for (const u of [-1, 1]) quad(q, u * 0.43, 0.14, 0.14, 0.56, 0.04);
        line(q, -0.34, 0.16, 0.34, 0.68, 0.12, 0.025);
      });
    }, [tone(s, c, 0.12, "wood")], y, k);
  /** Pralle Säcke, n Stück. */
  const sacks = (s, x, z, a = 0, n = 3, c = "#b9a27a") =>
    s.at([x, 0, z], () => {
      s.rep(n, (i) =>
        lay(s, i > 1 ? 0 : (i - 0.5) * 0.045, i > 1 ? 0 : 0.004 * i, i * 1.3, "sack", (q) => {
          slot(q, 0).ball(0, 0.016, 0, 0.026, rich ? 7 : 5, { sy: 0.72, sx: 1.15 });
          if (rich) slot(q, 0, 0.85).cyl(0.026, 0.02, 0, 0.007, 0.016, 5, { ax: "x", r2: 0.012, cap: false });
        }, [tone(s, c, 0.1, "canvas")], i > 1 ? 0.03 : 0),
      );
    }, a);
  /** Straßenlaterne: gusseiserner Mast, verglaster Kopf. */
  const lantern = (s, x, z, h = 0.2) => {
    lay(s, x, z, 0, "laterne" + h, (q) => {
      if (!rich) {
        ink(q, "#2f3638", 0, "metal").tube([[0, 0, 0], [0, h, 0]], 0.007, 3, { cap: false }), spire(q, 0, 0, [[0.021, h + 0.028], [0.001, h + 0.045]], 4, "#2f3638", { m: "metal" });
        return slot(q, 0).cyl(0, h, 0, 0.011, 0.028, 4, { r2: 0.017, cap: false });
      }
      ink(q, "#2f3638", 0, "metal").cyl(0, 0, 0, 0.014, 0.03, 5, { r2: 0.009, cap: false }).cyl(0, 0.03, 0, 0.0065, h - 0.03, 4, { r2: 0.005, cap: false });
      q.box(0, h - 0.028, 0, 0.05, 0.004, 0.004).cyl(0, h - 0.006, 0, 0.012, 0.006, 5);
      slot(q, 0).cyl(0, h, 0, 0.011, 0.028, 6, { r2: 0.017, cap: false });
      ink(q, "#2f3638", 0, "metal").cyl(0, h + 0.028, 0, 0.021, 0.013, 6, { r2: 0.006 }).cyl(0, h + 0.041, 0, 0.003, 0.012, 3, { cap: false });
    }, [glow(s, 1, 1)]);
    return s;
  };
  /** Tuch zwischen vier Ecken, hängt durch (beidseitig); n Streifen, jeder alt-te hell. */
  const sail = (s, P, c, c2, n = 4, sag = 0.03, alt = 2) => {
    const at = (u, v) => {
      const k = [0, 1, 2].map((i) => (P[0][i] * (1 - u) + P[1][i] * u) * (1 - v) + (P[3][i] * (1 - u) + P[2][i] * u) * v);
      k[1] -= sag * 4 * u * (1 - u) * (0.4 + 2.4 * v * (1 - v));
      return k;
    };
    for (let i = 0; i < n; i++)
      for (const [v0, v1] of [[0, 0.5], [0.5, 1]]) {
        const k = i % alt == 1 && c2 != null ? c2 : c;
        ink(s, k, 0.05, cloth(k));
        s.plate([at(i / n, v0), at((i + 1) / n, v0), at((i + 1) / n, v1), at(i / n, v1)], [0, 1, 0], 1);
      }
    return s;
  };
  /** Tuch: Zahl = Spielerfarbe. */
  const cloth = (c) => (typeof c == "number" ? "cloth" : "canvas");
  /** Markise im Wandsystem: Streifen in Spielerfarbe und Tuchweiß, bogiger Rand, zwei Stützen. */
  const awning = (s, x, y, w, t = 0.07, c = 0.6, c2 = "#e6dcc4") => {
    const n = Math.max(3, Math.round(w / 0.03)) | 1;
    for (let i = 0; i < n; i++) {
      const a = x - w / 2 + (w * i) / n,
        b = a + w / n,
        k = i % 2 ? c2 : c,
        v = y - t * 0.5;
      ink(s, k, 0.03, cloth(k));
      s.plate([[a, y, 0.002], [b, y, 0.002], [b, v, t], [a, v, t]], [0, 1, 0.5], 1);
      s.plate([[a, v, t], [b, v, t], [b, v - 0.012, t], [(a + b) / 2, v - 0.018, t], [a, v - 0.012, t]], [0, 0, 1], 1);
    }
    return fein(s, () => {
      ink(s, "#3a3a38", 0, "metal");
      for (const g of [-1, 1]) beam(s, [x + g * (w / 2 - 0.006), y - 0.045, 0.002], [x + g * (w / 2 - 0.006), y - t * 0.5, t - 0.003], 0.0018, 3);
    });
  };
  /** Hängebanner in Spielerfarbe im Wandsystem: Stange, Bahn mit hellem Saum und Zipfel. */
  const banner = (s, x, y, w, h, z = 0.012, c = 0.5) => {
    ink(s, "#b98f45", 0, "chrome").tube([[x - w * 0.6, y, z], [x + w * 0.6, y, z]], 0.0035, 4);
    const T = [0, 0.1, 0.55, 0.86],
      X = (t) => [-w / 2, w / 2].map((u) => x + u),
      Z = (t) => z + 0.003 + Math.sin(t * 5) * 0.004;
    for (let i = 1; i < 4; i++) {
      const [a, b] = [T[i - 1], T[i]];
      if (i == 1) ink(s, "#e2d3aa", 0, "canvas");
      else ink(s, c, 0.05, cloth(c));
      const [l, r] = X();
      s.plate([[l, y - a * h, Z(a)], [r, y - a * h, Z(a)], [r, y - b * h, Z(b)], [l, y - b * h, Z(b)]], [0, 0, 1], 1);
    }
    s.plate([[x - w / 2, y - 0.86 * h, Z(0.86)], [x + w / 2, y - 0.86 * h, Z(0.86)], [x, y - h, Z(1)]], [0, 0, 1], 1);
    // Schild
    ink(s, "#e2d3aa", 0, "canvas");
    return s.plate([[x - w * 0.24, y - 0.26 * h, Z(0.26) + 0.003], [x + w * 0.24, y - 0.26 * h, Z(0.26) + 0.003], [x + w * 0.24, y - 0.44 * h, Z(0.44) + 0.003], [x, y - 0.56 * h, Z(0.5) + 0.003], [x - w * 0.24, y - 0.44 * h, Z(0.44) + 0.003]], [0, 0, 1]);
  };
  const FRUIT = ["#b5533c", "#cf9a3a", "#6f8f45", "#8a4a5a", "#d6b45a"];
  /** Marktstand: Bock mit Auslage, vier Stangen, gestreiftes Tuch in Spielerfarbe. */
  const stall = (s, x, z, a = 0, c = 0.62, w = 0.17) =>
    s.at([x, 0, z], () => {
      s.push().size(w / 0.17, 1, 1);
      die(s, "stand", (q) => {
        ink(q, "#7a5a3c", 0.05, "wood").box(0, 0.036, 0.012, 0.17, 0.007, 0.08);
        for (const i of [-1, 1]) for (const j of [-0.018, 0.042]) q.box(i * 0.07, 0, j, 0.008, 0.036, 0.008);
        slot(q, 5);
        quad(q, 0, 0.012, 0.166, 0.028, 0.053);
        // Kisten mit Obst
        for (let i = 0; i < 4; i++) {
          const u = (i - 1.5) * 0.041;
          ink(q, "#8f7048", 0.08, "wood");
          tub(q, u, 0.043, 0.012, 0.036, 0.014, 0.062, 0.003, 0.006, "#5d4632");
          slot(q, i);
          if (rich) for (let k = 0; k < 6; k++) q.ball(u + (k % 2 ? 0.008 : -0.008), 0.053, 0.012 + ((k >> 1) - 1) * 0.018, 0.0088, 3, { rough: 0.1 });
          else q.box(u, 0.05, 0.012, 0.03, 0.01, 0.054, { top: [0.7, 0.8] });
        }
        ink(q, "#5d4632", 0, "wood");
        for (const i of [-1, 1]) for (const [j, h] of [[-0.045, 0.172], [0.062, 0.135]]) q.box(i * 0.083, 0, j, 0.007, h, 0.007);
      }, [...FRUIT.slice(0, 4).map((f) => tone(s, f, 0.12)), 0, tone(s, "#d9ccae", 0.05, "canvas")]);
      s.pop();
      const u = w / 2 + 0.014;
      sail(s, [[-u, 0.176, -0.058], [u, 0.176, -0.058], [u, 0.136, 0.078], [-u, 0.136, 0.078]], c, "#e6dcc4", 5, 0.004);
      for (let i = 0; i < 5; i++) {
        const l = -u + (i * 2 * u) / 5,
          r = l + (2 * u) / 5,
          k = i % 2 ? "#e6dcc4" : c;
        ink(s, k, 0.04, cloth(k)).plate([[l, 0.136, 0.078], [r, 0.136, 0.078], [r, 0.122, 0.079], [(l + r) / 2, 0.114, 0.079], [l, 0.122, 0.079]], [0, 0, 1], 1);
      }
    }, a);
  /** Kleiner Wagen der vierziger Jahre: Kotflügel, runde Haube, Trittbrett. */
  const car = (s, x, z, a, c) =>
    lay(s, x, z, a, "wagen", (q) => {
      slot(q, 0).side([[-0.056, 0.012], [0.056, 0.012], [0.058, 0.028], [0.05, 0.036], [0.016, 0.039], [-0.05, 0.038], [-0.058, 0.026]], -0.019, 0.019, { bev: 0.003 });
      q.side([[-0.042, 0.038], [0.014, 0.038], [0.002, 0.058], [-0.03, 0.059]], -0.0165, 0.0165, { bev: 0.003 });
      ink(q, "#1d2529", 0, "glass");
      for (const g of [-1, 1]) q.plate([[-0.036, 0.041, g * 0.0168], [0.009, 0.041, g * 0.0168], [0, 0.055, g * 0.0168], [-0.028, 0.056, g * 0.0168]], [0, 0, g]);
      q.plate([[0.0145, 0.041, -0.013], [0.0145, 0.041, 0.013], [0.0045, 0.056, 0.012], [0.0045, 0.056, -0.012]], [1, 0.5, 0]);
      slot(q, 0, 0.92);
      for (const g of [-1, 1]) for (const u of [-0.036, 0.036]) q.cyl(u, 0.014, g * 0.0215 - 0.0065, 0.0175, 0.013, 7, { ax: "z" });
      ink(q, "#191919", 0, "dark");
      for (const g of [-1, 1]) for (const u of [-0.036, 0.036]) q.cyl(u, 0.012, g * 0.0235 - 0.006, 0.0125, 0.012, 7, { ax: "z" });
      ink(q, "#c9c4b4", 0, "chrome").box(0.0585, 0.013, 0, 0.004, 0.005, 0.044).box(-0.0585, 0.013, 0, 0.004, 0.005, 0.044);
      for (const g of [-1, 1]) q.ball(0.055, 0.031, g * 0.014, 0.0045, 5);
    }, [tone(s, c, 0.05)]);
  /** Handkarren mit Heu, Fässern oder leer. */
  const cart = (s, x, z, a, load = "#b99b52") =>
    lay(s, x, z, a, "karren" + (load ? 1 : 0), (q) => {
      ink(q, "#6d4e34", 0.06, "wood");
      tub(q, 0, 0.026, 0, 0.12, 0.026, 0.066, 0.005, 0.02, "#54402e");
      for (const g of [-1, 1]) {
        ink(q, "#6d4e34", 0.06, "wood"), beam(q, [0.055, 0.032, g * 0.024], [0.135, 0.03, g * 0.02], 0.003, 3);
        ink(q, "#5a412c", 0.05, "wood").cyl(-0.008, 0.024, g * 0.039 - 0.003, 0.025, 0.006, 7, { ax: "z" });
        if (rich) ink(q, "#3a3733", 0, "metal").cyl(-0.008, 0.024, g * 0.0405 - 0.004, 0.007, 0.008, 5, { ax: "z" });
      }
      if (load) slot(q, 0).ball(-0.004, 0.036, 0, 0.05, 7, { sy: 0.62, sz: 0.62, rough: 0.16 });
    }, [tone(s, load || "#b99b52", 0.05, "thatch")]);
  /** Bank. */
  const bench = (s, x, z, a) =>
    lay(s, x, z, a, "bank", (q) => {
      ink(q, "#6b4d33", 0.05, "wood").box(0, 0.018, 0, 0.07, 0.004, 0.02).box(0, 0.026, -0.012, 0.07, 0.014, 0.003);
      ink(q, "#2f3638", 0, "metal");
      for (const g of [-1, 1]) q.box(g * 0.028, 0, -0.002, 0.004, 0.04, 0.02);
    });
  /** Holzstapel: Scheite mit hellem Hirnholz, d lang. */
  const logs = (s, x, z, a = 0, y = 0, snow) =>
    lay(s, x, z, a, "scheite" + (snow ? 1 : 0), (q) => {
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 6 - (j % 2); i++) {
          const u = (i - 2.5 + (j % 2) / 2) * 0.021;
          ink(q, "#6a4d36", 0.12, "bark").cyl(u, 0.01 + j * 0.0185, 0, 0.0104, 0.05, 5, { ax: "z", cap: false });
          ink(q, "#c79f6c", 0.1), disc(q, u, 0.01 + j * 0.0185, 0.0098, 0.0252, 5);
        }
      if (snow) ink(q, snow, 0.02).box(0, 0.055, 0, 0.124, 0.012, 0.054, { top: [0.9, 0.7] });
    }, [], y);
  /** Wäscheleine von a nach b mit Tüchern in gebrochenen Farben. */
  const linen = (s, a, b, C = ["#e9e2d0", "#a8604f", "#e4dcc6", "#5f8796", "#d9b46a"]) =>
    fein(s, () => {
      ink(s, "#6f6a5e"), rope(s, a, b, 0.012, 0.0012, 5);
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]),
        n = Math.max(2, Math.floor(l / 0.036)),
        at = (t, v) => a.map((p, k) => p + (b[k] - p) * t - (k == 1 ? 0.048 * t * (1 - t) + v : 0));
      s.rep(n, (i) => {
        const t = (i + 0.5) / n,
          w = (0.009 + s.rnd() * 0.005) / l,
          h = 0.022 + s.rnd() * 0.02,
          c = pick(s, C);
        ink(s, c, 0.05, "canvas").plate([at(t - w, 0), at(t + w, 0), at(t + w * 0.9, h), at(t - w * 0.9, h)], [0, 0, 1], 1);
      });
    });
  /** Wimpelkette über die Gasse, jeder zweite Wimpel in Spielerfarbe. */
  const bunting = (s, a, b, sag = 0.03, n = Math.round(Math.hypot(...a.map((v, i) => v - b[i])) / 0.034)) =>
    fein(s, () => {
      ink(s, "#7a7466"), rope(s, a, b, sag, 0.0012, 6);
      const at = (t, v) => a.map((p, k) => p + (b[k] - p) * t - (k == 1 ? sag * 4 * t * (1 - t) + v : 0));
      s.rep(n, (i) => {
        const t = (i + 0.5) / n,
          c = i % 2 ? "#e6dcc4" : 0.7;
        ink(s, c, 0.05, cloth(c)).plate([at(t - 0.36 / n, 0), at(t + 0.36 / n, 0), at(t, 0.026)], [0, 0, 1], 1);
      });
    });
  /** Mauer entlang der Punkte P mit Abdeckplatte, h hoch. */
  const fence = (s, P, h, c, { m = "stone", cap = mix(c, "#efe6d2", 0.25), t = 0.022 } = {}) => {
    for (let i = 1; i < P.length; i++) {
      const [a, b] = [P[i - 1], P[i]],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      s.push().move((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2).turn("y", Math.atan2(b[1] - a[1], b[0] - a[0]));
      ink(s, c, 0.05, m).box(0, -0.03, 0, l, h + 0.03, t);
      ink(s, cap, 0.04, m).box(0, h, 0, l + 0.008, 0.008, t + 0.01);
      s.pop();
    }
    return s;
  };
  /** Lattenzaun entlang der Punkte P. */
  const pales = (s, P, c = "#cfc4ab", h = 0.045) => {
    for (let i = 1; i < P.length; i++) {
      const [a, b] = [P[i - 1], P[i]],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]),
        n = Math.round(l / 0.023);
      s.push().move((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2).turn("y", Math.atan2(b[1] - a[1], b[0] - a[0]));
      ink(s, c, 0.04, "wood");
      for (const y of [0.012, 0.032]) s.plate([[-l / 2, y, 0], [l / 2, y, 0], [l / 2, y + 0.006, 0], [-l / 2, y + 0.006, 0]], [0, 0, 1], 1);
      for (let k = 0; k < n; k++) {
        const u = ((k + 0.5) / n - 0.5) * l;
        ink(s, c, 0.08, "wood").plate([[u - 0.005, 0, 0.003], [u + 0.005, 0, 0.003], [u + 0.005, h - 0.006, 0.003], [u, h, 0.003], [u - 0.005, h - 0.006, 0.003]], [0, 0, 1], 1);
      }
      s.pop();
    }
    return s;
  };
  /** Pflasterfläche mit Randsteinen, niedrig genug für die südliche Hälfte. */
  const pave = (s, b, P, y = 0.014, m = b.cob || "cobble") => ink(s, b.pave, 0.03, m).ext(P, -0.05, y, { bev: 0.006 });

  // ---------- Bäume und Büsche in der Stadt ----------
  /** Laubballen: dunkler Kern, darum Blattbüschel aus einzelnen Dreiecken. Wird wie ein Ellipsoid beleuchtet (f.o). i = Farbplatz, j zweite Farbe. */
  const tuft = (s, x, y, z, r, i, { sy = 0.85, n = rich ? 21 : 7, j = i } = {}) => {
    const a = s.faces.length,
      o = [x, y, z];
    slot(s, i, 0.74).ball(x, y, z, r * 0.88, rich ? 5 : 4, { sy, rough: 0.2 });
    for (let k = 0; k < n; k++) {
      const u = k * 2.4 + s.rnd() * 0.8,
        v = 1 - (1.7 * (k + 0.5)) / n,
        e = Math.sqrt(Math.max(0, 1 - v * v)),
        d = [Math.cos(u) * e, v, Math.sin(u) * e],
        p = d.map((c, m) => o[m] + c * r * (m == 1 ? sy : 1) * (0.86 + s.rnd() * 0.16)),
        w = s.rnd() * TAU,
        t0 = unit(cross(d, Math.abs(v) > 0.9 ? [1, 0, 0] : [0, 1, 0])),
        t1 = cross(d, t0),
        l = (rich ? 0.25 : 0.46) * r * (0.8 + s.rnd() * 0.5);
      slot(s, s.rnd() < 0.3 ? j : i, 0.8 + s.rnd() * 0.36 + v * 0.18);
      s.plate([0, 2.3, 4].map((g, m) => {
        const q = l * (m ? 0.8 : 1.15),
          h = m ? -0.2 : 0.25; // Die Spitze steht ab
        return p.map((c, b) => c + (t0[b] * Math.cos(w + g) + t1[b] * Math.sin(w + g)) * q + d[b] * h * q);
      }), d);
    }
    const c = [...spot(s, o), sy];
    for (let k = a; k < s.faces.length; k++) s.faces[k].o = c;
    s.soft = 1;
    return s;
  };
  /** Stadtbaum der Höhe 1, wird beim Setzen skaliert. */
  const TREES = {
    linde(q) {
      ink(q, "#5b4634", 0.05, "bark").tube([[0, -0.05, 0], [0.012, 0.2, 0.01], [-0.006, 0.42, 0]], (t) => 0.042 - t * 0.018, rich ? 6 : 4, { cap: false });
      if (rich) beam(q, [0.004, 0.26, 0], [0.17, 0.5, 0.05], 0.014), beam(q, [0, 0.3, 0], [-0.15, 0.5, -0.06], 0.013), beam(q, [0, 0.36, 0], [0.02, 0.55, 0.14], 0.012);
      for (const [x, y, z, r] of [[0, 0.79, 0, 0.21], [0.17, 0.6, 0.06, 0.17], [-0.17, 0.59, -0.04, 0.175], [0.03, 0.56, 0.17, 0.165], [-0.02, 0.58, -0.17, 0.17], [0, 0.5, 0.02, 0.17]]) tuft(q, x, y, z, r, 0);
    },
    obst(q) {
      ink(q, "#5b4634", 0.05, "bark").tube([[0, -0.05, 0], [0.03, 0.16, 0], [0.01, 0.42, 0.02]], (t) => 0.05 - t * 0.02, rich ? 5 : 3, { cap: false });
      beam(q, [0.02, 0.22, 0], [-0.18, 0.5, 0.06], 0.018), beam(q, [0.02, 0.24, 0], [0.2, 0.48, -0.03], 0.018);
      for (const [x, y, z, r] of [[-0.17, 0.62, 0.05, 0.2], [0.18, 0.6, -0.03, 0.2], [0.02, 0.75, 0.05, 0.21], [0, 0.6, -0.16, 0.18]]) tuft(q, x, y, z, r, 0, { sy: 0.78 });
      slot(q, 1);
      if (rich) for (let i = 0; i < 9; i++) q.ball(Math.cos(i * 2.4) * (0.2 + (i % 3) * 0.06), 0.52 + (i % 4) * 0.08, Math.sin(i * 2.4) * (0.17 + (i % 2) * 0.05), 0.026, 3);
    },
    pappel(q) {
      ink(q, "#5b4634", 0.05, "bark").tube([[0, -0.05, 0], [0, 0.3, 0]], 0.026, 5, { cap: false });
      for (const [y, r] of [[0.24, 0.1], [0.4, 0.125], [0.58, 0.11], [0.74, 0.085], [0.88, 0.055]]) tuft(q, (q.rnd() - 0.5) * 0.02, y, (q.rnd() - 0.5) * 0.02, r, 0, { sy: 1.3 });
    },
    // Palme: geringelter Stamm, gefiederte Wedel, Kokosnüsse (Farbplatz 1)
    palme(q) {
      const S = [[0, -0.04, 0], [0.05, 0.22, 0], [0.075, 0.48, 0.01], [0.06, 0.74, 0]];
      if (rich) for (let i = 1; i < 7; i++) {
        const f = (v) => [0.05 * Math.sin(v * 2.6) + 0.02 * v, -0.04 + v * 0.78, 0],
          [a, b] = [f((i - 1) / 6), f(i / 6)];
        ink(q, "#86694a", 0.08, "bark").tube([a, b], (t) => 0.034 - i * 0.0021 - (t ? -0.004 : 0), 5, { cap: false });
      }
      else ink(q, "#86694a", 0, "bark").tube(S, (t) => 0.034 - t * 0.014, 4, { cap: false });
      const [X, Y] = rich ? [0.055, 0.74] : [0.06, 0.74],
        n = rich ? 9 : 7,
        m = rich ? 4 : 2;
      for (let k = 0; k < n; k++) {
        const u = k * 2.4 + 0.3,
          l = 0.36 + (k % 3) * 0.05,
          up = 0.17 - (k / n) * 0.2,
          c = [Math.cos(u), Math.sin(u)],
          P = (t) => [X + c[0] * l * t, Y + up * Math.sin(Math.min(1, t * 1.5) * 1.6) * 1.1 - 0.34 * t ** 2.4 * (0.6 + (k / n) * 0.7), c[1] * l * t],
          W = (t) => 0.078 * Math.sin(Math.min(1, 0.12 + t * 0.95) * 2.9) ** 0.7 + 0.004;
        for (let i = 0; i < m; i++) {
          const [a, b] = [P(i / m), P((i + 1) / m)];
          for (const g of [-1, 1]) {
            // Blatthälfte hängt, Fiedern stehen an der hinteren Kante über
            const e = (p, t, k) => [p[0] - c[1] * g * W(t) * k, p[1] - W(t) * 0.5 * k, p[2] + c[0] * g * W(t) * k],
              s0 = i / m,
              s1 = (i + 1) / m;
            slot(q, 0, (g > 0 ? 1.06 : 0.86) * (0.9 + q.rnd() * 0.2));
            rich ? q.plate([a, b, e(b, s1, 0.82), e(P(s0 + 0.06), s0, 1.12)], [0, 1, 0], 1) : q.plate([a, b, e(b, s1, 1), e(a, s0, 1)], [0, 1, 0], 1);
          }
        }
      }
      slot(q, 1);
      for (let i = 0; i < (rich ? 4 : 2); i++) q.ball(X + Math.cos(i * 1.7) * 0.036, Y - 0.026, Math.sin(i * 1.7) * 0.036, 0.024, rich ? 4 : 3);
    },
    // Tanne: Astkränze mit Schnee darauf (Farbplatz 1)
    tanne(q) {
      ink(q, "#4b382b", 0.05, "bark").tube([[0, -0.05, 0], [0, 0.3, 0]], 0.03, 5, { cap: false });
      const m = rich ? 6 : 4,
        n = rich ? 9 : 7;
      for (let j = 0; j < m; j++) {
        const t = j / m,
          r = 0.3 * (1 - t) ** 0.85 + 0.035,
          y = 0.13 + 0.72 * t,
          h = 0.3 - t * 0.08,
          e = j * 0.7,
          P = (i, k, v) => [Math.cos((i / n) * TAU + e) * r * k, v, Math.sin((i / n) * TAU + e) * r * k];
        for (let i = 0; i < n; i++) {
          const k = 0.92 + q.rnd() * 0.22,
            top = [0, y + h, 0];
          slot(q, 0, 0.72 + t * 0.4 + q.rnd() * 0.16).plate([P(i, 0.74, y + 0.035), P(i + 0.5, k, y - 0.02), P(i + 1, 0.74, y + 0.035), top], [Math.cos(((i + 0.5) / n) * TAU + e), 0.7, Math.sin(((i + 0.5) / n) * TAU + e)]);
          if (rich ? i % 4 != 3 : i % 2) slot(q, 1, 0.94 + q.rnd() * 0.1).plate([P(i + 0.14, 0.62, y + 0.067), P(i + 0.5, k * 0.86, y + 0.024), P(i + 0.86, 0.62, y + 0.067), P(i + 0.5, 0.2, y + h * 0.82)], [Math.cos(((i + 0.5) / n) * TAU + e), 0.8, Math.sin(((i + 0.5) / n) * TAU + e)]);
        }
      }
    },
    // Säulenkaktus mit Blüten (Farbplatz 1)
    kaktus(q) {
      const n = rich ? 7 : 5,
        arm = (P, r) => slot(q, 0).tube(P, (t) => r * (1 - 0.18 * t), n);
      arm([[0, -0.04, 0], [0, 0.5, 0], [0, 0.94, 0]], 0.095), q.ball(0, 0.94, 0, 0.078, n);
      arm([[0.06, 0.36, 0], [0.24, 0.4, 0], [0.27, 0.7, 0]], 0.062), arm([[-0.06, 0.5, 0], [-0.21, 0.53, 0.02], [-0.23, 0.76, 0.02]], 0.055);
      q.ball(0.27, 0.7, 0, 0.05, n - 1), q.ball(-0.23, 0.76, 0.02, 0.045, n - 1);
      slot(q, 1);
      for (const [x, y] of [[0, 1.03], [0.27, 0.76], [-0.23, 0.82]]) q.ball(x, y, 0, 0.028, 4, { sy: 0.7 });
    },
    // Kahler, verkohlter Baum
    kahl(q) {
      const B = (a, b, r, k) => {
        ink(q, "#4a403c", 0.08, "bark").tube([a, b], (t) => r * (1 - 0.42 * t), rich && k < 8 ? 5 : 3, { cap: false });
        if (k >= (rich ? 16 : 8)) return;
        const l = Math.hypot(...b.map((v, i) => v - a[i]));
        for (const g of [0, 1]) {
          const i = k * 2 + g, // Ast i, in beiden Fassungen am selben Ort
            u = i * 2.4;
          B(b, [b[0] + Math.cos(u) * l * 0.55, b[1] + l * (0.46 + (i % 3) * 0.1), b[2] + Math.sin(u) * l * 0.55], r * 0.58, i);
        }
      };
      B([0, -0.05, 0], [0.04, 0.4, 0.02], 0.058, 1);
    },
    busch(q) {
      for (const [x, y, z, r] of [[0, 0.42, 0, 0.42], [0.42, 0.28, 0.12, 0.32], [-0.38, 0.26, -0.06, 0.34]]) tuft(q, x, y, z, r, 0, { sy: 0.9 });
    },
  };
  const WIDE = { linde: 0.38, obst: 0.42, pappel: 0.15, palme: 0.6, tanne: 0.41, kaktus: 0.33, kahl: 0.75, busch: 0.8 };
  /** Baum oder Busch einer Art, h hoch; c Laubfarbe, c2 Früchte oder Schnee. */
  const tree = (s, x, z, h, art = "linde", c = "#4a6a33", c2 = "#a8402e", y = 0) => {
    // Kronen bleiben im Feld und ragen nicht über den Platz der Einheit
    const [X, , Z] = spot(s, [x, y, z]);
    let u = X,
      v = Z;
    for (let i = 0; i < 40; i++) {
      const r = WIDE[art] * h,
        g = Math.sign(u) || 1,
        a = Math.abs(u) + r,
        b = Math.abs(v) + r;
      if (v + r > -0.135 && Math.abs(u) - r < 0.625) v < 0.05 && Math.abs(u) < 0.62 ? (v -= 0.012) : a < 0.88 ? (u += g * 0.01) : (h *= 0.97);
      else if (a / 0.866 > 1.02 || Math.abs(u) * 0.577 + b > 1.02) (v *= 0.985), v < -0.12 ? (u *= 0.985) : (h *= 0.98);
      else break;
    }
    return lay(s, x + u - X, z + v - Z, s.rnd() * TAU, "baum:" + art, TREES[art], [tone(s, c, 0.1, "leaf"), tone(s, c2, 0.06, art == "linde" ? "leaf" : undefined)], y, h);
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

  // ---------- Bauweisen ----------
  const STY = {
    temperate: {
      top: "gable", pitch: 0.52, lit: 0.6,
      wall: ["#e2d5b8", "#c98f72", "#d2b27c", "#e9e0cb", "#c9a08a", "#b9c0a8"],
      roof: ["#7d5b47", "#6c5446", "#87694f", "#66605a"],
      trim: "#efe7d4", wood: "#4b382b", stone: "#9a9488", pave: "#a39b8c", slate: "#6a6b69", brick: "#8f6a54",
      door: ["#3f6275", "#6d3a2c", "#4a6a4c"], shut: ["#4a6b52", "#4f6a78", "#7d4a38", "#e4dac2"], lamp: "#a08048", glass: "#4b626f", leaf: "#4a6a33",
    },
    tropic: {
      top: "thatch", pitch: 0.55, lit: 0.55,
      wall: ["#6fa89c", "#cf8f78", "#dcc07c", "#efe8d8", "#9cc0ae", "#cf9f98"],
      roof: ["#8d7a54", "#806f4c", "#98855c"],
      trim: "#f6f0e0", wood: "#7a573a", stone: "#a89f88", pave: "#c9b48a", slate: "#7d8a82", brick: "#b98a68",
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

  // ---------- Fenster, Türen, Dachaufbauten ----------
  /**
   * Fenster in der Öffnung o = { x, y, w, h, pt }: Laibung in Wandfarbe c, Rahmen f, Scheibe, Sohlbank. nx × ny Felder.
   * e: { t: Tiefe, nx, ny, sill: Farbe der Sohlbank, ring: Farbe der Einfassung, lit: Anteil Licht, k: Helligkeit, f: Rahmenstärke }
   */
  const sash = (s, o, c, frame, { t = 0.014, nx = 2, ny = 2, sill, ring, lit = 0.6, k = 0.7, f = 0.0045, fm = "wood" } = {}) => {
    const { w, h, pt = 0 } = o,
      id = [w, h, pt, t, nx, ny, sill ? 1 : 0, ring ? 1 : 0, f].map((v) => +(+v).toFixed(4)).join("|");
    return stick(s, o.x, o.y, "fenster" + id, (q) => {
      if (!rich) {
        // Aus der Ferne genügen Einfassung und Scheiben auf der Wand
        const g = ring || !sill ? 0.0065 : 0.0045;
        slot(q, ring ? 4 : 1), pt ? arch(q, 0, -g, w + 2 * g, h + 2 * g, 0.0025, 4, pt) : quad(q, 0, -g, w + 2 * g, h + 2 * g, 0.0025);
        slot(q, 2);
        if (pt) return arch(q, 0, 0, w - f, h - f, 0.004, 4, pt), slot(q, 1), quad(q, 0, 0, f, h * 0.9, 0.005);
        const u = w / nx,
          V = ny > 1 ? [0, h * 0.6, h] : [0, h];
        for (let i = 0; i < nx; i++) for (let j = 1; j < V.length; j++) quad(q, (i - (nx - 1) / 2) * u, V[j - 1] + f * 0.4, u - f, V[j] - V[j - 1] - f * 0.8, 0.004);
        return;
      }
      slot(q, 0), reveal(q, w, h, t, pt);
      const strip = (P, Q, z) => P.slice(1).forEach((p, i) => q.plate([[...P[i], z], [...p, z], [...Q[i + 1], z], [...Q[i], z]], [0, 0, 1])),
        rim = (g) => [[w / 2 + g, -g * 0.2], ...(pt ? bow(0, h + g, w + 2 * g, seg(w), pt) : [[w / 2 + g, h + g], [-w / 2 - g, h + g]]), [-w / 2 - g, -g * 0.2]],
        m = f * 0.8;
      if (pt) {
        slot(q, 2), arch(q, 0, 0, w, h, -t, seg(w), pt);
        slot(q, 1), strip(rim(0), rim(-f), -t + 0.004);
        for (let i = 1; i < nx; i++) quad(q, -w / 2 + (w * i) / nx, 0, m, h * 0.96, -t + 0.004);
        for (let j = 1; j < ny; j++) quad(q, 0, (h * 0.86 * j) / ny, w - f, m, -t + 0.0035);
      } else {
        // Rahmenfläche, die Scheiben liegen als Felder darauf
        slot(q, 1), quad(q, 0, 0, w, h, -t);
        slot(q, 2);
        const V = [0, ...Array.from({ length: ny - 1 }, (_, j) => (h * (j + 1 + (ny == 2 ? 0.22 : 0))) / ny), h],
          u = (w - f) / nx;
        for (let i = 0; i < nx; i++) for (let j = 1; j <= ny; j++) quad(q, (i - (nx - 1) / 2) * u, V[j - 1] + (j > 1 ? m / 2 : f), u - m, V[j] - V[j - 1] - (j > 1 ? m / 2 : f) - (j < ny ? m / 2 : f), -t + 0.0008);
      }
      if (ring) slot(q, 4), strip(rim(0.007), rim(0), 0.0025);
      if (sill) {
        const a = w / 2 + (ring ? 0.011 : 0.006);
        slot(q, 3), quad(q, 0, -0.0075, 2 * a, 0.0075, 0.01), q.plate([[-a, 0, -t], [a, 0, -t], [a, 0, 0.01], [-a, 0, 0.01]], [0, 1, 0]);
        q.plate([[-a, -0.0075, 0], [a, -0.0075, 0], [a, -0.0075, 0.01], [-a, -0.0075, 0.01]], [0, -1, 0]);
      }
    }, [tone(s, c, 0, o.m), tone(s, frame, 0.03, fm), glow(s, k, lit), tone(s, sill || "#888888", 0.04, "stone"), tone(s, ring || "#888888", 0.03, "plaster")]);
  };
  /** Bohlentür in der Öffnung o: Laibung c, Blatt leaf, Stufe step, Vordach roof (Farbe oder 0). */
  const port = (s, o, c, leaf, { t = 0.012, step = "#9a9488", roof = 0, trim, two = 0, light = 1 } = {}) => {
    const { w, h, pt = 0 } = o,
      id = [w, h, pt, t, roof ? 1 : 0, trim ? 1 : 0, two, light].map((v) => +(+v).toFixed(4)).join("|");
    return stick(s, o.x, o.y, "tuer" + id, (q) => {
      if (!rich) {
        slot(q, trim ? 5 : 3), pt ? arch(q, 0, 0, w + 0.014, h + 0.009, 0.0025, 4, pt) : quad(q, 0, 0, w + 0.014, h + 0.009, 0.0025);
        slot(q, 1, 0.9), pt ? arch(q, 0, 0, w, h, 0.004, 4, pt) : quad(q, 0, 0, w, light ? h * 0.8 : h, 0.004);
        if (light && !pt) slot(q, 2), quad(q, 0, h * 0.83, w - 0.006, h * 0.17, 0.004);
        slot(q, 3), quad(q, 0, -0.03, w + 0.04, 0.026, 0.03), q.plate([[-w / 2 - 0.02, -0.004, 0], [w / 2 + 0.02, -0.004, 0], [w / 2 + 0.02, -0.004, 0.03], [-w / 2 - 0.02, -0.004, 0.03]], [0, 1, 0]);
        const u = w / 2 + 0.016;
        if (roof) slot(q, 4), q.plate([[-u, h + 0.034, 0.001], [u, h + 0.034, 0.001], [u, h + 0.012, 0.042], [-u, h + 0.012, 0.042]], [0, 1, 0.4], 1);
        return;
      }
      slot(q, 0), reveal(q, w, h, t, pt);
      const k = light && !pt ? h * 0.8 : h,
        n = two ? 6 : 4;
      if (pt) slot(q, 1, 0.9), arch(q, 0, 0, w, h, -t, seg(w), pt);
      else {
        for (let i = 0; i < n; i++) slot(q, 1, 0.86 + ((i * 7) % 4) * 0.08), quad(q, -w / 2 + (w * (i + 0.5)) / n, 0, w / n - 0.0008, k, -t + (i % 2) * 0.0012);
        slot(q, 1, 0.7);
        for (const v of [0.12, 0.72]) quad(q, 0, k * v, w * 0.96, 0.007, -t + 0.003);
      }
      if (light && !pt) {
        slot(q, 2), quad(q, 0, k, w, h - k, -t);
        slot(q, 5), quad(q, 0, k - 0.002, w, 0.005, -t + 0.003), quad(q, 0, k, 0.0035, h - k, -t + 0.003);
      }
      ink(q, "#c9a24a", 0, "chrome").ball(w * (two ? 0.06 : 0.32), h * 0.42, -t + 0.004, 0.0032, 4);
      if (trim) slot(q, 5), quad(q, -w / 2 - 0.005, 0, 0.01, h + 0.01, 0.003), quad(q, w / 2 + 0.005, 0, 0.01, h + 0.01, 0.003), quad(q, 0, h, w, 0.01, 0.003);
      slot(q, 3), bar(q, 0, -0.03, w + 0.03, 0.03, 0.022), bar(q, 0, -0.04, w + 0.046, 0.028, 0.038);
      if (roof) {
        slot(q, 4);
        const u = w / 2 + 0.016;
        q.plate([[-u, h + 0.034, 0.001], [u, h + 0.034, 0.001], [u, h + 0.014, 0.042], [-u, h + 0.014, 0.042]], [0, 1, 0.4]).plate([[-u, h + 0.014, 0.042], [u, h + 0.014, 0.042], [u, h + 0.008, 0.042], [-u, h + 0.008, 0.042]], [0, 0, 1]);
        q.plate([[-u, h + 0.028, 0.001], [u, h + 0.028, 0.001], [u, h + 0.008, 0.042], [-u, h + 0.008, 0.042]], [0, -1, -0.4]);
        slot(q, 5, 0.6);
        for (const g of [-1, 1]) beam(q, [g * (u - 0.006), h - 0.022, 0.002], [g * (u - 0.006), h + 0.01, 0.034], 0.003, 4);
      }
    }, [tone(s, c, 0, o.m), tone(s, leaf, 0.06, "wood"), glow(s, 0.7, 0.8), tone(s, step, 0.04, "stone"), tone(s, roof || "#888888", 0.04, roofing(roof)), tone(s, trim || "#888888", 0.03, "wood")]);
  };
  /** Fensterläden links und rechts der Öffnung o, offen, mit Lamellen. */
  const blinds = (s, o, c) =>
    stick(s, o.x, o.y, `laden${o.w}|${o.h}`, (q) => {
      const { w, h } = o,
        u = w * 0.46;
      for (const g of [-1, 1]) {
        if (!rich) {
          slot(q, 0), quad(q, g * (w / 2 + u / 2 + 0.006), -0.001, u, h + 0.002, 0.004);
          continue;
        }
        slot(q, 0), bar(q, g * (w / 2 + u / 2 + 0.006), -0.001, u, h + 0.002, 0.005);
        slot(q, 0, 0.7);
        for (const v of [0.1, 0.24, 0.55, 0.69]) quad(q, g * (w / 2 + u / 2 + 0.006), h * v, u * 0.72, h * 0.07, 0.0056);
      }
    }, [tone(s, c, 0.05, "wood")]);
  /** Blumenkasten unter der Öffnung o. */
  const flowers = (s, o, c = "#5a7a3a", c2 = "#b5463a") =>
    fein(s, () =>
      stick(s, o.x, o.y - 0.004, `blumen${o.w}`, (q) => {
        ink(q, "#6d4c34", 0, "wood"), bar(q, 0, -0.012, o.w + 0.008, 0.012, 0.014, 0.002);
        for (let i = 0; i < 7; i++) {
          const u = (i / 6 - 0.5) * o.w,
            v = (i % 3) * 0.003;
          slot(q, 0, 0.7 + (i % 3) * 0.25).plate([[u - 0.008, -0.004, 0.012], [u + 0.007, -0.006, 0.017], [u + 0.002, 0.009 + v, 0.01]], [0, 0.6, 1], 1);
          slot(q, 1, 0.9 + (i % 2) * 0.3).plate([[u - 0.0035, 0.002 + v, 0.0165], [u + 0.001, -0.002 + v, 0.0175], [u + 0.005, 0.003 + v, 0.016], [u + 0.001, 0.0075 + v, 0.0145]], [0, 0.6, 1]);
        }
      }, [tone(s, c, 0.08, "leaf"), tone(s, c2, 0.1, "leaf")]),
    );
  /** Schornstein: Mauerwerk mit Kragen und zwei Tonröhren. y ist der Fuß im Dach. Gibt die Mündung zurück. */
  const chim = (s, b, x, z, y, h = 0.17, k = 1) => {
    s.push().move(x, y + h, z).size(k);
    die(s, "kamin" + (b.snow ? 1 : 0), (q) => {
      slot(q, 0).box(0, -0.17, 0, 0.044, 0.158, 0.036);
      if (rich) slot(q, 0, 0.86).box(0, -0.034, 0, 0.051, 0.01, 0.043);
      slot(q, 0, 0.86).box(0, -0.012, 0, 0.056, 0.012, 0.048);
      slot(q, 1).box(0, 0, 0, 0.06, 0.006, 0.052);
      const n = rich ? 7 : 4;
      for (const g of [-1, 1]) ink(q, "#a5644a", 0.06, "roof").cyl(g * 0.013, 0.006, 0, 0.0095, 0.022, n, { r2: 0.0085, cap: false }), ink(q, "#1b1715"), quadTop(q, g * 0.013, rich ? 0.024 : 0.028, 0, 0.012, 0.012);
      if (b.snow) ink(q, b.snow).box(0, 0.005, 0.018, 0.058, 0.011, 0.02, { bev: 0.004 });
    }, [tone(s, b.brick, 0.08, "brick"), tone(s, b.stone, 0.05, "stone")]);
    const p = spot(s, [0, 0.034, 0]).map((v) => +v.toFixed(3));
    s.pop();
    return p;
  };
  /** Dachgaube mit Satteldächlein, Blick nach +z; Fußpunkt auf der Dachhaut unter dem Fenster. */
  const dormer = (s, b, x, y, z, a, c, roof, k = 1) => {
    s.push().move(x, y, z).turn("y", a).size(k);
    die(s, "gaube" + (b.snow ? 1 : 0), (q) => {
      const w = 0.034,
        h = 0.04;
      slot(q, 0);
      q.push().move(0, 0, 0.004);
      pierce(q, 0.062, -0.01, 0.05, [{ x: 0, y: 0.006, w, h }], { g: 0.03 });
      q.pop();
      for (const g of [-1, 1]) q.plate([[g * 0.031, -0.01, 0.004], [g * 0.031, 0.05, 0.004], [g * 0.031, 0.05, -0.12], [g * 0.031, -0.01, -0.02]], [g, 0, 0]);
      q.push().move(0, 0.006, 0.004);
      if (rich) {
        slot(q, 3), reveal(q, w, h, 0.009);
        slot(q, 2), quad(q, 0, 0, w, h, -0.009);
        slot(q, 3);
        for (const [u, v, a, e] of [[-w / 2 + 0.002, 0, 0.004, h], [w / 2 - 0.002, 0, 0.004, h], [0, 0, w, 0.004], [0, h - 0.004, w, 0.004], [0, 0, 0.0034, h], [0, h * 0.58, w, 0.0034]]) quad(q, u, v, a, e, -0.005);
        bar(q, 0, -0.006, w + 0.012, 0.006, 0.007);
      } else {
        slot(q, 3), quad(q, 0, -0.004, w + 0.009, h + 0.008, 0.002);
        slot(q, 2), quad(q, -w / 4, 0, w / 2 - 0.004, h, 0.0035), quad(q, w / 4, 0, w / 2 - 0.004, h, 0.0035);
      }
      q.pop();
      q.push().move(0, 0, -0.056);
      gable(q, 0.062, 0.12, 0.05, 0.03, { slot: 1 }, { n: 1, o: 0.011, oz: 0.012, th: 0.009, st: 0 });
      if (b.snow) ink(q, b.snow), gable(q, 0.05, 0.12, 0.056, 0.026, b.snow, { n: 1, o: 0.004, oz: 0.008, th: 0.014, st: 0 });
      q.pop();
    }, [tone(s, c, 0.04, "plaster"), tone(s, roof, 0.05, roofing(roof)), glow(s, 0.7, 0.6), tone(s, b.trim, 0.03, "wood")], [0, 0, 1]);
    return s.pop();
  };

  // ---------- Häuser ----------
  /** Achsen einer Hauswand der Breite W: n Stockwerke ab y. door: Tür in der Mitte oder Achse door, w × h Fenster, sill Brüstung, k Achsen. */
  const bays = (W, y, n, { door = -1, w = 0.04, h = 0.062, sill = 0.036, k = Math.max(1, Math.round((W - 0.02) / 0.082)), dw = 0.046, dh = 0.094, pt, dpt, from = 0 } = {}) => {
    const dx = k > 1 ? Math.min(0.095, (W - 0.04 - w) / (k - 1)) : 0,
      L = [];
    for (let f = from; f < n; f++)
      for (let i = 0; i < k; i++) {
        const x = (i - (k - 1) / 2) * dx;
        if (!f && door == i) L.push({ x, y, w: dw, h: dh, pt: dpt, door: 1 });
        else L.push({ x, y: y + f * FL + sill, w, h, pt, f });
      }
    return L;
  };
  /** Fachwerk auf einer Wand W von y0 bis y1 um die Öffnungen O: Schwelle, Ständer, Riegel, Streben; g: Giebel darüber, back: Rückseite, sparsam. */
  const fach = (s, W, y0, y1, O, c, g = 0, kw = 0, back = 0, front = 1) => {
    const p = 0.0105,
      t = 0.005,
      f = Math.max(1, Math.round((y1 - y0) / FL)),
      wood = () => ink(s, c, 0.09, "wood");
    for (let i = 0; i < f; i++) {
      const a = y0 + i * FL,
        e = a + FL,
        Q = back ? [] : O.filter((o) => o.y >= a && o.y < e).sort((u, v) => u.x - v.x),
        X = [-W / 2 + p / 2];
      wood(), stab(s, 0, a, W + 0.006, 0.014, t + 0.003);
      for (const o of Q) X.push(o.x - (o.w + p) / 2, o.x + (o.w + p) / 2);
      X.push(W / 2 - p / 2);
      for (let k = 0; k < X.length; k++) if (!k || X[k] - X[k - 1] > p * 0.7) wood(), stab(s, X[k], a + 0.014, p, FL - 0.014, t);
      for (const o of Q) wood(), stab(s, o.x, o.y - 0.0085, o.w, 0.0085, t), stab(s, o.x, o.y + o.h, o.w, 0.008, t);
      // Gefache ohne Fenster: Strebe, zu zweit gespiegelt
      const gap = [];
      for (let k = 0; k < X.length; k += 2) gap.push([X[k] + p / 2, X[k + 1] - p / 2]);
      if (!Q.length) gap[0] = [X[0] + p / 2, X.at(-1) - p / 2];
      gap.forEach(([l, r], k) => {
        const w = r - l;
        if (w < 0.012) return;
        wood();
        if (w > 0.09) {
          const m = (l + r) / 2;
          stab(s, m, a + 0.014, p, FL - 0.014, t), brace(s, l + 0.004, a + 0.02, m - 0.012, e - 0.006, p * 0.9, t * 0.8), brace(s, r - 0.004, a + 0.02, m + 0.012, e - 0.006, p * 0.9, t * 0.8);
        } else {
          const up = k * 2 < gap.length - 1 ? 1 : k * 2 > gap.length - 1 ? -1 : 0;
          if (up) brace(s, up > 0 ? l + 0.003 : r - 0.003, a + 0.018, up > 0 ? r - 0.003 : l + 0.003, e - 0.012, p * 0.85, t * 0.8);
          else brace(s, l + 0.003, a + 0.018, r - 0.003, e - 0.012, p * 0.85, t * 0.8), brace(s, r - 0.003, a + 0.018, l + 0.003, e - 0.012, p * 0.85, t * 0.7);
        }
      });
      // Brüstung: Andreaskreuz unter jedem Fenster
      if (front) for (const o of Q) if (o.y - a > 0.03) wood(), brace(s, o.x - o.w / 2, a + 0.014, o.x + o.w / 2, o.y - 0.008, p * 0.62, t * 0.7), brace(s, o.x + o.w / 2, a + 0.014, o.x - o.w / 2, o.y - 0.008, p * 0.62, t * 0.6);
    }
    wood(), stab(s, 0, y1 - 0.008, W + 0.004, 0.012, t + 0.002);
    if (g > 0.06) {
      const q = O.find((o) => o.y > y1),
        v = y1 + (q ? q.y - y1 + q.h + 0.004 : g * 0.45),
        half = (W / 2) * (1 - (v - y1) / g);
      wood(), stab(s, 0, v, half * 2, 0.009, t);
      if (!q) stab(s, 0, y1 + 0.004, p, g * (1 - kw) - 0.012, t);
      else for (const e of [-1, 1]) stab(s, q.x + (e * (q.w + p)) / 2, y1 + 0.004, p, v - y1 - 0.004, t), kw || stab(s, 0, v + 0.009, p * 0.8, g - (v - y1) - 0.022, t);
      for (const e of [-1, 1]) brace(s, e * (W / 2 - 0.03), y1 + 0.006, e * (half - 0.012 > (q ? q.w / 2 + p : 0) ? half - 0.012 : (q ? q.w / 2 + p : 0) + 0.004), v, p * 0.8, t * 0.8);
    }
  };
  /** First, Dachrinnen und Fallrohre für ein Satteldach wie bei gable. */
  const ridge = (s, w, d, y, r, c, { o = 0.03, oz = o, th = 0.012, kw = 0, zinc = "#8d9696", drop = y } = {}) => {
    const z = d / 2 + oz - (kw * w) / 2 * 0.9,
      e = y + r + (th * Math.hypot(w / 2, r)) / (w / 2) - 0.004,
      hx = 0.013;
    ink(s, typeof c == "number" ? c * 0.72 : mix(c, "#000000", 0.14), 0.03, roofing(c));
    for (const g of [-1, 1]) s.plate([[0, e + 0.011, -z], [0, e + 0.011, z], [g * hx, e - (hx * r) / (w / 2) + 0.009, z], [g * hx, e - (hx * r) / (w / 2) + 0.009, -z]], [g, 1, 0]);
    for (const g of [-1, 1]) s.plate([[0, e + 0.011, g * z], [hx, e - (hx * r) / (w / 2) + 0.009, g * z], [0, e - 0.004, g * z], [-hx, e - (hx * r) / (w / 2) + 0.009, g * z]], [0, 0, g]);
    // Wulst jedes Firstziegels
    fein(s, () =>
      s.rep(Math.round((2 * z) / 0.046), (i) => {
        const u = -z + 0.023 + i * 0.046;
        for (const g of [-1, 1]) s.plate([[0, e + 0.014, u - 0.004], [0, e + 0.014, u + 0.004], [g * hx * 1.1, e - (hx * r) / (w / 2) + 0.012, u + 0.004], [g * hx * 1.1, e - (hx * r) / (w / 2) + 0.012, u - 0.004]], [g, 1, 0]);
      }),
    );
    if (!zinc) return s;
    const X = w / 2 + o,
      Y = y - (o * r) / (w / 2),
      Z = d / 2 + oz - 0.004;
    ink(s, zinc, 0.02, "metal");
    for (const g of [-1, 1]) {
      const P = [[X - 0.002, Y - 0.002], [X + 0.003, Y - 0.0085], [X + 0.0095, Y - 0.0085], [X + 0.0125, Y - 0.0005]].map(([a, b]) => [g * a, b]);
      for (let i = 1; i < 4; i++) s.plate([[...P[i - 1], -Z], [...P[i], -Z], [...P[i], Z], [...P[i - 1], Z]], [g * (i - 1.4), i > 2 ? 0 : -1, 0]);
      s.plate([[...P[0], -Z], [...P[3], -Z], [...P[3], Z], [...P[0], Z]].map(([a, b, c]) => [a, b - 0.0025, c]), [0, 1, 0]);
    }
    return fein(s, () => {
      for (const g of [-1, 1]) s.tube([[g * (X + 0.006), Y - 0.006, Z - 0.012], [g * (w / 2 + 0.008), Y - 0.03, Z - 0.02 - oz + 0.004], [g * (w / 2 + 0.008), Y - drop + 0.012, Z - 0.02 - oz + 0.004]], 0.0032, 4, { cap: false });
    });
  };
  /** Getreppter Giebel vor dem Dach: Wandsystem, W breit, ab y, Höhe g, n Stufen; Backstein mit Decksteinen. */
  const steps = (s, W, y, g, c, cap, n = 4, m = "brick", t = 0.026) => {
    for (let i = 0; i < n; i++) {
      const w = W * (1 - i / n) + 0.004,
        a = y + (g * i) / n,
        h = g / n + (i == n - 1 ? 0.03 : 0.012);
      ink(s, c, 0.03, m).box(0, a, -t / 2 + 0.004, w - (i ? 0.004 : 0), h, t);
      ink(s, cap, 0.03, "stone");
      for (const e of i == n - 1 ? [0] : [-1, 1]) s.box(e * (w / 2 - W / n / 4 + 0.001), a + h, -t / 2 + 0.004, i == n - 1 ? w + 0.01 : W / n / 2 + 0.012, 0.007, t + 0.01);
    }
  };
  /** Eckquader einer Wand. */
  const quoins = (s, W, y0, y1, c, k = 0.043) => {
    const n = Math.round((y1 - y0) / k);
    for (let i = 0; i < n; i++) for (const g of [-1, 1]) ink(s, c, 0.07, "stone"), (rich ? stab : quad)(s, g * (W / 2 - (i % 2 ? 0.0075 : 0.0115)), y0 + ((y1 - y0) * i) / n + 0.001, i % 2 ? 0.017 : 0.025, (y1 - y0) / n - 0.002, 0.0035);
  };
  /** Wandlampe neben der Tür, nur aus der Nähe. */
  const sconce = (s, x, y) =>
    fein(s, () =>
      stick(s, x, y, "wandlampe", (q) => {
        ink(q, "#2f3230", 0, "metal"), beam(q, [0, 0.012, 0], [0, 0.016, 0.014], 0.0014, 3), q.cyl(0, 0.012, 0.014, 0.007, 0.004, 6, { r2: 0.002 });
        slot(q, 0).cyl(0, 0, 0.014, 0.0035, 0.012, 6, { r2: 0.0055 });
      }, [glow(s, 1, 1)]),
    );

  /**
   * Haus der Landschaft b: Mitte x/z, w breit (x), d tief (z), n Stockwerke. o:
   *   ew: First von West nach Ost · a: leicht gedreht · c: Wandfarbe · roof: Dachfarbe (Zahl = Spielerfarbe) · r: Firsthöhe
   *   door: Seite der Tür (0 Süd, 1 Ost …, -1 keine) · shop: Laden statt Tür · art: Bauweise (tim, back, putz, …) · ch: Schornstein
   *   gem: Gauben je Dachseite · skip: Wände ohne Fenster · y: Fuß
   */
  const house = (s, b, x, z, w, d, n, o = {}) => {
    const { ew, a = 0 } = o,
      side = (i) => (i < 0 ? -1 : ew ? (i + 3) % 4 : i);
    s.push().move(x, o.y || 0, z);
    if (a) s.turn("y", a);
    if (ew) s.turn("y", -Math.PI / 2), ([w, d] = [d, w]);
    const q = { roof: pick(s, b.roof), door: 0, r: b.pitch * w, ...o };
    HAUS[b.id || "tropic"](s, b, w, d, n, { ...q, c: o.c || pick(s, b.wall), door: side(q.door), skip: (o.skip || []).map(side), front: side(0) });
    return s.pop();
  };
  const HAUS = {
    // Fachwerk, Backstein mit Treppengiebel, Putz mit Läden
    temperate(s, b, w, d, n, { c, roof, r, door, skip, front, art = pick(s, ["tim", "putz"]), shop, ch, gem = 0, kw = art == "putz" ? 0.32 : 0, giebel }) {
      const y0 = 0.02,
        H = y0 + n * FL,
        tim = art == "tim",
        y1 = tim && n > 1 ? y0 + FL : y0, // hier beginnt das Fachwerk
        back = art == "back",
        step = back && giebel !== 0,
        j = tim ? 0.011 : 0,
        m = back ? "brick" : "plaster",
        low = tim ? pick(s, [b.brick, b.stone, b.stone]) : c, // Erdgeschoss
        lm = tim ? (low == b.stone ? "stone" : "brick") : m,
        frame = back || tim ? b.trim : pick(s, [b.trim, "#d9d2c0"]),
        shut = !tim && !back && pick(s, b.shut),
        leaf = pick(s, b.door),
        beam2 = mix(b.wood, "#2a201a", s.rnd() * 0.5);
      ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, w + 0.016, y0 + 0.055, d + 0.016);
      // Echte Öffnungen bekommt nur die Schauseite, alle anderen Wände bleiben schlicht
      walls(s, 0, 0, w, d, (W, i) => plain(i != front, () => {
        const face = (i - front + 4) % 4, // 0 Süd, 1 Ost, 2 Nord, 3 West
          ax = face ? 0.105 : 0.078, // Abstand der Fensterachsen
          g = i % 2 ? 0 : r,
          blind = skip.includes(i),
          k = Math.max(1, Math.round((W - 0.03) / ax)),
          D = i == door ? (shop ? -2 : (k - 1) >> 1) : -1,
          O = blind || (tim && n < 2) ? [] : bays(W, y0, tim ? 1 : n, { k, door: D, from: D == -2 ? 1 : 0, dpt: back ? 1 : 0 });
        // Erdgeschoss, bei Putz und Backstein die ganze Wand
        const top = tim ? y1 : H,
          att = !blind && g > 0.09 ? { x: 0, y: H + 0.016, w: 0.032, h: Math.min(0.048, g * 0.4), pt: back ? 0.4 : 0 } : null;
        if (D == -2) O.push({ x: 0, y: y0 + 0.006, w: W * 0.82, h: 0.084, shop: 1 });
        if (att && !tim) O.push(att);
        if (top > y0) ink(s, low, 0.03, lm), pierce(s, W, y0, top, O, tim ? {} : { g, kw });
        const fill = (o) => {
          if (o.shop) return shopfront(s, b, o, leaf);
          if (o.door) return port(s, o, low, leaf, { step: b.stone, roof: back ? 0 : tim ? "#66544a" : roof, trim: back ? 0 : b.trim, light: back ? 0 : 1 }), sconce(s, o.x + 0.036, y0 + 0.07);
          const up = tim && o.y > y1;
          sash(s, o, up ? c : low, frame, { sill: tim ? 0 : b.stone, ring: art == "putz" ? b.trim : 0, lit: b.lit });
          if (shut && o.w > 0.035) blinds(s, o, shut);
          if (o.f && i == front && s.rnd() < 0.5) flowers(s, o, "#5a7a3a", pick(s, ["#b5463a", "#d08a9a", "#d9b44a", "#e4dac8"]));
          if (back) ink(s, mix(c, "#5a2a1c", 0.35), 0.08, "brick"), stab(s, o.x, o.y + o.h + 0.001, o.w + 0.012, 0.012, 0.0025);
        };
        O.forEach(fill);
        if (back) for (let f = 1; f <= n; f++) ink(s, b.trim, 0.04, "stone"), stab(s, 0, y0 + f * FL - 0.006, W + 0.006, 0.009, 0.005);
        else if (!tim) quoins(s, W, y0, H, b.stone, face ? 0.086 : 0.043), ink(s, b.trim, 0.03, "plaster"), stab(s, 0, H - 0.009, W + 0.004, 0.01, 0.005);
        if (step && !(i % 2)) steps(s, W + 0.006, H, r + 0.012, c, b.trim, 4);
        if (tim) {
          s.push().move(0, 0, j);
          const V = W + 2 * j,
            U = blind ? [] : bays(V, y1, Math.max(1, n - 1), { k: Math.max(1, Math.round((V - 0.03) / ax)), sill: 0.042, h: 0.058, w: 0.036, door: n < 2 ? D : -1 });
          if (att) U.push(att);
          ink(s, c, 0.03, "plaster"), pierce(s, V, y1, H, U, { g, kw });
          U.forEach(fill);
          fach(s, V, y1, H, U.filter((o) => !o.door), beam2, g, kw, face == 2, !face);
          // Unterseite des Überstands und Balkenköpfe
          if (n > 1) {
            ink(s, mix(b.wood, "#000000", 0.3)).plate([[-V / 2, y1, 0], [V / 2, y1, 0], [W / 2, y1, -j], [-W / 2, y1, -j]], [0, -1, 0]);
            fein(s, () => s.rep(Math.round(V / 0.034), (q) => (ink(s, beam2, 0.1, "wood"), bar(s, (q + 0.5) * 0.034 - V / 2, y1 - 0.011, 0.01, 0.011, j + 0.004, -j))));
          }
          s.pop();
        }
      }));
      const W = w + 2 * j,
        L = d + 2 * j,
        oz = step ? -0.012 : 0.026;
      gable(s, W, L, H, r, roof, { n: 2, o: 0.026, oz, th: 0.013, st: 0.0035, end: tim ? beam2 : b.trim, kw, m: roofing(roof) });
      ridge(s, W, L, H, r, roof, { o: 0.026, oz, th: 0.013, kw, drop: H - 0.03 });
      const slope = (g, t, z) => [g * (W / 2) * (1 - t), H + r * t + 0.013, z];
      if (ch) {
        const [x, y, z] = slope(ch == 1 ? -1 : 1, 0.62, (ch == 1 ? -1 : 1) * L * 0.24);
        (s.smoke ||= []).push(chim(s, b, x, z, H + r * 0.42, r * 0.58 + 0.055));
      }
      for (let i = 0; i < gem * 2; i++) {
        const g = i % 2 ? 1 : -1,
          [x, y] = slope(g, 0.2, 0);
        dormer(s, b, x, y, (((i >> 1) + 0.5) / gem - 0.5) * L * 0.86, (-g * Math.PI) / 2, c, roof, Math.min(1, r / 0.115));
      }
    },
  };
  /** Ladenfront in der Öffnung o: Schaufenster, Tür, Schild; darüber eine Markise in Spielerfarbe. */
  const shopfront = (s, b, o, leaf, team = 0.6) => {
    const { x, y, w, h } = o;
    stick(s, x, y, `front${w.toFixed(3)}|${h.toFixed(3)}`, (q) => {
      if (!rich) {
        const n = Math.max(3, Math.round(w / 0.05));
        slot(q, 1), quad(q, 0, 0, w, h, 0.003), slot(q, 2);
        for (let i = 0; i < n; i++) quad(q, ((i + 0.5) / n - 0.5) * w, 0.02, w / n - 0.007, h - 0.026, 0.0045);
        return;
      }
      slot(q, 0), reveal(q, w, h, 0.012);
      slot(q, 2), quad(q, 0, 0.018, w, h - 0.018, -0.012);
      slot(q, 1), quad(q, 0, 0, w, 0.02, -0.006), quad(q, 0, h - 0.008, w, 0.008, -0.005);
      const n = Math.max(3, Math.round(w / 0.036));
      for (let i = 0; i <= n; i++) quad(q, -w / 2 + (w * i) / n + (i ? (i == n ? -0.003 : 0) : 0.003), 0.018, 0.005, h - 0.018, -0.005);
      // Tür in der Mitte, Waren hinter dem Glas
      slot(q, 1, 1.12), quad(q, 0, 0, w / n, h * 0.42, -0.0045);
      slot(q, 3), bar(q, 0, -0.03, w, 0.024, 0.014);
    }, [tone(s, b.trim, 0, "plaster"), tone(s, leaf, 0.05, "wood"), glow(s, 0.85, 0.9), tone(s, b.stone, 0.04, "stone")]);
    awning(s, x, y + h + 0.022, w + 0.024, 0.07, team);
    ink(s, leaf, 0.04, "wood"), bar(s, x, y + h + 0.024, w * 0.9, 0.018, 0.006);
    fein(s, () => (ink(s, "#d9c08a"), s.rep(7, (i) => quad(s, x + (i - 3) * w * 0.1, y + h + 0.0295, 0.007, 0.007, 0.0065))));
  };
  /** Brüstung um ein Flachdach: Kasten w × d, Dachhaut bei H, Brüstung h hoch und t dick. Die Außenwände stehen schon. */
  const parapet = (s, w, d, H, h, t, c, floor, m = "plaster") => {
    const R = (a, b, y) => [[-a, y, -b], [a, y, -b], [a, y, b], [-a, y, b]],
      B = R(w / 2, d / 2, H + h),
      C = R(w / 2 - t, d / 2 - t, H + h),
      D = R(w / 2 - t, d / 2 - t, H);
    [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([u, v], i) => {
      const j = (i + 1) % 4;
      ink(s, mix(c, "#fff6e4", 0.12), 0.03, m).plate([B[i], B[j], C[j], C[i]], [0, 1, 0]);
      ink(s, mix(c, "#5a4030", 0.12), 0.03, m).plate([C[i], C[j], D[j], D[i]], [-u, 0, -v]);
    });
    return ink(s, floor, 0.03, m).plate(D, [0, 1, 0]);
  };
  /** Holzerker mit Gitterwerk, wie in den Gassen am Nil. */
  const oriel = (s, x, y, c, k = 1) => {
    s.push().move(x, y, 0).size(k);
    die(s, "erker", (q) => {
      slot(q, 0, 0.9).box(0, 0, 0.018, 0.066, 0.058, 0.036);
      slot(q, 0, 1.1).box(0, 0.056, 0.018, 0.076, 0.006, 0.046).box(0, -0.006, 0.018, 0.074, 0.008, 0.044);
      for (const g of [-1, 1]) slot(q, 0, 0.7), beam(q, [g * 0.026, -0.034, 0.001], [g * 0.026, -0.004, 0.032], 0.0045, 4);
      slot(q, 1), quad(q, 0, 0.012, 0.054, 0.036, 0.0365);
      slot(q, 0, 1.25);
      if (rich) {
        for (let i = 0; i < 6; i++) quad(q, (i - 2.5) * 0.0098, 0.01, 0.0026, 0.04, 0.0375);
        for (let j = 0; j < 4; j++) quad(q, 0, 0.013 + j * 0.0105, 0.056, 0.0026, 0.0372);
      } else for (let i = 0; i < 3; i++) quad(q, (i - 1) * 0.018, 0.01, 0.005, 0.04, 0.0375);
    }, [tone(s, c, 0.06, "wood"), glow(s, 0.8, 0.8)], [0, 0, 1]);
    return s.pop();
  };
  /** Tuchdach auf vier Stangen über der Fläche x0..x1, z0..z1 ab Höhe y. */
  const tent = (s, x0, x1, z0, z1, y, h, c, c2 = "#e6dcc4", n = 5) => {
    ink(s, "#6d4c32", 0.1, "wood");
    const P = [[x0, z0, h], [x1, z0, h * 0.92], [x1, z1, h * 0.7], [x0, z1, h * 0.76]];
    for (const [x, z, k] of P) beam(s, [x, y, z], [x, y + k + 0.008, z], 0.0035, rich ? 4 : 3);
    return sail(s, P.map(([x, z, k]) => [x, y + k, z]), c, c2, n, 0.012, typeof c == "number" ? 3 : 2);
  };
  /** Tonkrüge, n Stück um x/z. */
  const pots = (s, x, z, y = 0, n = 3, c = "#a8704a") =>
    s.rep(n, (i) =>
      lay(s, x + Math.cos(i * 2.1) * 0.024 * (n > 1), z + Math.sin(i * 2.1) * 0.024 * (n > 1), i, "krug", (q) => {
        const m = rich ? 6 : 4;
        slot(q, 0).cyl(0, 0, 0, 0.009, 0.016, m, { r2: 0.0165, cap: false }).cyl(0, 0.016, 0, 0.0165, 0.014, m, { r2: 0.007, cap: false }).cyl(0, 0.03, 0, 0.007, 0.006, m, { r2: 0.0105, cap: false });
        ink(q, "#2a1c14"), quadTop(q, 0, 0.0315, 0, 0.011, 0.011);
      }, [tone(s, c, 0.16, "plaster")], y, 0.85 + (i % 3) * 0.2),
    );
  /** Leiter von a nach b, w breit, Sprossen nur nah. */
  const ladder = (s, a, b, w = 0.022, c = "#7a5a3c") => {
    const l = unit(cross(b.map((v, i) => v - a[i]), [0, 1, 0])),
      P = (t, g) => a.map((v, i) => v + (b[i] - v) * t + l[i] * g * w);
    ink(s, c, 0.05, "wood");
    for (const g of [-1, 1]) beam(s, P(0, g / 2), P(1, g / 2), 0.0028, 3);
    const n = Math.round(Math.hypot(...a.map((v, i) => v - b[i])) / (rich ? 0.017 : 0.034));
    s.rep(n - 1, (i) => beam(s, P((i + 1) / n, -0.5), P((i + 1) / n, 0.5), 0.0018, 3));
    return s;
  };
  // Lehmbau: Brüstung, Balkenköpfe, Tuchdächer und Kuppeln
  HAUS.desert = (s, b, w, d, n, { c, roof, door, skip, front, shop, art = pick(s, ["zelt", "kammer"]), gem }) => {
    const y0 = 0.018,
      H = y0 + n * FL,
      h = 0.024,
      team = typeof roof == "number",
      lime = mix(c, "#fff4de", 0.55),
      leaf = pick(s, b.door),
      flach = mix(c, "#8a6a48", 0.18);
    ink(s, mix(c, "#6d5238", 0.28), 0.04, "plaster").box(0, -0.05, 0, w + 0.024, 0.085, d + 0.024, { top: [(w - 0.004) / (w + 0.024), (d - 0.004) / (d + 0.024)] });
    walls(s, 0, 0, w, d, (W, i) => plain(i != front, () => {
      const face = (i - front + 4) % 4,
        k = Math.max(1, Math.round((W - 0.02) / (face ? 0.115 : 0.085))),
        D = i == door ? (shop ? -2 : (k - 1) >> 1) : -1,
        O = skip.includes(i) ? [] : bays(W, y0, n, { k, door: D, from: D == -2 ? 1 : 0, w: 0.027, h: 0.046, sill: 0.052, pt: 1, dpt: 1, dw: 0.046, dh: 0.094 });
      if (D == -2) O.push({ x: 0, y: y0 + 0.004, w: W * 0.8, h: 0.086, shop: 1 });
      // Ein Fenster der Schauseite wird zum Holzerker
      const bay = !face && n > 1 ? O.filter((o) => !o.door && !o.shop && o.f == n - 1)[(s.rnd() * k) | 0] : null;
      ink(s, c, 0.03, "plaster"), pierce(s, W, y0, H + h, O.filter((o) => o != bay));
      for (const o of O) {
        if (o == bay) oriel(s, o.x, o.y - 0.008, b.wood);
        else if (o.shop) shopfront(s, b, o, leaf);
        else if (o.door) port(s, o, c, leaf, { step: b.stone, light: 0, trim: 0, t: 0.018 }), sconce(s, o.x + 0.036, y0 + 0.072);
        else sash(s, o, c, face ? b.wood : leaf, { t: 0.02, nx: 2, ny: 2, ring: lime, lit: b.lit, k: 0.8 });
      }
      // Balkenköpfe unter der Brüstung, gekalkte Kante
      if (face != 2) {
        ink(s, b.wood, 0.08, "wood");
        const m = Math.round(W / 0.045);
        for (let q = 0; q < m; q++) rich && !face ? bar(s, ((q + 0.5) / m - 0.5) * W, H - 0.018, 0.0105, 0.0105, 0.02) : quad(s, ((q + 0.5) / m - 0.5) * W, H - 0.018, 0.012, 0.011, 0.009);
      }
      ink(s, lime, 0.03, "plaster"), quad(s, 0, H + h - 0.009, W, 0.009, 0.0015);
    }));
    parapet(s, w, d, H, h, 0.013, c, flach);
    // Hörner an den Ecken
    ink(s, mix(c, "#fff4de", 0.25), 0.03, "plaster");
    for (const g of [-1, 1]) for (const e of [-1, 1]) spire(s, g * (w / 2 - 0.01), e * (d / 2 - 0.01), [[0.0145, H + h - 0.002], [0.012, H + h + 0.012], [0.002, H + h + 0.024]], 4, mix(c, "#fff4de", 0.25), { m: "plaster" });
    if (art == "kuppel") {
      const r = Math.min(w, d) * 0.36;
      ink(s, c, 0.02, "plaster").cyl(0, H - 0.002, 0, r * 1.06, 0.03, rich ? 10 : 8, { r2: r, cap: false });
      cupola(s, 0, H + 0.028, 0, r, team ? roof : lime, { sy: 0.92, n: rich ? 12 : 8, k: rich ? 4 : 3, rib: team ? 0 : mix(lime, "#b08a5a", 0.4) });
    } else if (art == "zelt" || team) {
      const u = w / 2 - 0.024,
        v = d / 2 - 0.024;
      tent(s, -u, u * 0.7, -v, v, H, 0.082, team ? roof : "#c98f5a", "#e6dcc4", Math.max(4, Math.round(w / 0.045)));
      fein(s, () => (ink(s, team ? 0.4 : "#9a4a3a", 0.05, team ? "cloth" : "canvas"), quadTop(s, -u * 0.1, H + 0.002, 0, w * 0.4, d * 0.42), ink(s, "#d9b46a", 0, "canvas"), quadTop(s, -u * 0.1, H + 0.0035, 0, w * 0.3, d * 0.3)));
      pots(s, u * 0.86, v * 0.5, H, rich ? 3 : 1);
    } else if (art == "kammer") {
      // Dachkammer mit Kuppel, davor eine Leiter
      const u = w * 0.42,
        v = d * 0.5,
        x = -w * 0.2,
        z = -d * 0.16;
      ink(s, c, 0.03, "plaster").box(x, H - 0.002, z, u, 0.084, v);
      wall(s, x, z, u, v, front, () => sash(s, { x: 0, y: H + 0.022, w: 0.024, h: 0.04, pt: 1 }, c, leaf, { t: -0.003, ring: lime, lit: b.lit }));
      cupola(s, x, H + 0.08, z, Math.min(u, v) * 0.44, pick(s, [b.slate, lime]), { sy: 0.95, n: rich ? 10 : 7, k: rich ? 4 : 2 });
      pots(s, w * 0.3, d * 0.28, H, rich ? 3 : 1, "#a8603c");
      linen(s, [w * 0.05, H + 0.07, -d * 0.3], [w * 0.42, H + 0.066, d * 0.05]);
      fein(s, () => ladder(s, [x + u * 0.5 + 0.03, H, z + v * 0.2], [x + u * 0.5, H + 0.09, z + v * 0.2]));
    } else if (art == "turm") {
      // Windfänger
      const u = 0.066;
      ink(s, c, 0.03, "plaster").box(-w * 0.18, H - 0.002, -d * 0.18, u, 0.17, u);
      walls(s, -w * 0.18, -d * 0.18, u, u, () => {
        ink(s, "#2a1f16"), quad(s, 0, H + 0.075, u * 0.72, 0.066, 0.0012);
        ink(s, c, 0.03, "plaster");
        for (const q of [-1, 0, 1]) (rich ? bar : quad)(s, q * u * 0.24, H + 0.075, 0.0055, 0.066, 0.004);
        ink(s, lime, 0, "plaster"), stab(s, 0, H + 0.148, u + 0.004, 0.012, 0.005);
      });
      pots(s, w * 0.28, d * 0.25, H, 2);
    }
  };

  // Blockhaus: liegende Stämme, verkämmte Ecken, steiles Dach unter Schnee
  /** Blockwand aus runden Stämmen von y0 bis y1 mit Öffnungen O und Giebel g. */
  const logwall = (s, W, y0, y1, O, c, g = 0) => {
    const e = rich ? 0.0217 : 0.0325,
      R = Math.round((y1 - y0) / e),
      q = (y1 - y0) / R,
      up = Math.max(0, Math.floor((g - 0.012) / q)),
      half = (y) => (y <= y1 + 1e-6 ? W / 2 : (W / 2) * (1 - (y - y1) / g)),
      z = rich ? 0.006 : 0.005;
    ink(s, mix(c, "#1c130d", 0.6), 0, "wood"), s.push().move(0, 0, -0.0006), pierce(s, W, y0, y1, O, { g }), s.pop();
    if (!rich) O = [];
    for (let k = 0; k < R + up; k++) {
      const a = y0 + k * q,
        m = a + q / 2,
        t = a + q;
      ink(s, mix(c, "#2a1c14", (k * 0.37) % 0.24), 0.05, "wood");
      let l = [-half(a), -half(t)];
      for (const o of [...O.filter((o) => o.y < m && o.y + o.h > m).sort((u, v) => u.x - v.x), null]) {
        const r = o ? [o.x - o.w / 2, o.x - o.w / 2] : [half(a), half(t)],
          L = (l[0] + l[1]) / 2,
          M = (r[0] + r[1]) / 2;
        s.plate([[l[0], a, 0], [r[0], a, 0], [M, m, z], [L, m, z]], [0, -0.5, 1]).plate([[L, m, z], [M, m, z], [r[1], t, 0], [l[1], t, 0]], [0, 0.5, 1]);
        if (o) l = [o.x + o.w / 2, o.x + o.w / 2];
      }
    }
    // Rest des Giebels
    const v = y1 + up * q;
    if (g) s.plate([[-half(v), v, 0], [half(v), v, 0], [0, y1 + g, 0]], [0, 0, 1]);
    return s;
  };
  /** Schneelage auf beiden Dachseiten eines Satteldachs: welliger Rand, dicke Kante. from: Beginn auf der Schräge. */
  const snowcap = (s, w, d, y, r, c, from = 0.4, o = 0.03, th = 0.044) => {
    const hw = w / 2,
      l = Math.hypot(hw, r),
      nx = r / l,
      ny = hw / l,
      hz = d / 2 + o + 0.003,
      m = Math.max(4, Math.round(d / (rich ? 0.03 : 0.055)));
    for (const g of [1, -1]) {
      const P = (t, q, z) => (t > 0.999 ? [0, y + r + q / ny, z] : [g * ((hw + o) * (1 - t) + nx * q), y + r - (r / hw) * (hw + o) * (1 - t) + ny * q, z]),
        T = Array.from({ length: m + 1 }, (_, i) => [from + (Math.sin((i / m) * d * 34 + g * 2 + d * 40) * 0.5 + 0.5) * 0.13, -hz + (2 * hz * i) / m]);
      ink(s, c, 0.015);
      for (let i = 0; i < m; i++) {
        const [a, u] = T[i],
          [e, v] = T[i + 1];
        s.plate([P(a + 0.035, th, u), P(e + 0.035, th, v), P(1, th, v), P(1, th, u)], [g * nx, ny, 0]);
        s.plate([P(a, 0.014, u), P(e, 0.014, v), P(e + 0.035, th, v), P(a + 0.035, th, u)], [g * ny, -nx * 0.2, 0]);
      }
      for (const e of [0, m]) s.plate([P(T[e][0], 0.014, T[e][1]), P(1, 0.014, T[e][1]), P(1, th, T[e][1]), P(T[e][0] + 0.035, th, T[e][1])], [0, 0, e ? 1 : -1]);
    }
    return s;
  };
  /** Eiszapfen an der Traufe von a nach b. */
  const icicles = (s, a, b, n) =>
    fein(s, () => {
      s.col("#cfe2ee", "wet");
      s.rep(n, (i) => {
        const t = (i + 0.2 + s.rnd() * 0.6) / n,
          p = a.map((v, k) => v + (b[k] - v) * t),
          h = 0.012 + s.rnd() * 0.026,
          r = 0.0026;
        s.plate([[p[0] - r, p[1], p[2]], [p[0] + r, p[1], p[2]], [p[0], p[1] - h, p[2]]], [0, 0, 1], 1).plate([[p[0], p[1], p[2] - r], [p[0], p[1], p[2] + r], [p[0], p[1] - h, p[2]]], [1, 0, 0], 1);
      });
    });
  /** Schneewehe: flacher Buckel, l lang, w tief, h hoch. */
  const drift = (s, x, z, l, w, h, a = 0, c = "#eef3f7") =>
    lay(s, x, z, a, "wehe", (q) => slot(q, 0).ball(0, 0, 0, 1, rich ? 8 : 6, { half: 1, rough: 0.12 }), [tone(s, c, 0.015)], -0.004, [l / 2, h, w / 2]);
  HAUS.arctic = (s, b, w, d, n, { c, roof, r, door, skip, front, shop, ch, gem = 0, art }) => {
    const y0 = 0.034,
      H = y0 + n * FL,
      team = typeof roof == "number",
      leaf = pick(s, b.door),
      trim = pick(s, ["#e6e2d6", "#c9973f", "#b5533c", "#e6e2d6"]),
      stone = art == "stein"; // Erdgeschoss aus Feldstein
    ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, w + 0.014, y0 + 0.052, d + 0.014);
    walls(s, 0, 0, w, d, (W, i) => plain(i != front, () => {
      const face = (i - front + 4) % 4,
        g = i % 2 ? 0 : r,
        k = Math.max(1, Math.round((W - 0.03) / (face ? 0.115 : 0.088))),
        D = i == door ? (shop ? -2 : (k - 1) >> 1) : -1,
        O = skip.includes(i) ? [] : bays(W, y0, n, { k, door: D, from: D == -2 ? 1 : 0, w: 0.038, h: 0.044, sill: 0.044, dw: 0.046, dh: 0.088 });
      if (D == -2) O.push({ x: 0, y: y0 + 0.004, w: W * 0.78, h: 0.084, shop: 1 });
      if (g > 0.1 && !skip.includes(i)) O.push({ x: 0, y: H + 0.022, w: 0.03, h: 0.036 });
      logwall(s, W, y0, H, O, c, g);
      s.push().move(0, 0, 0.0045);
      for (const o of O) {
        if (o.shop) shopfront(s, b, o, leaf);
        else if (o.door) port(s, o, mix(c, "#2a1c14", 0.4), leaf, { step: b.stone, roof: team ? roof : "#54493f", trim, light: 0 }), sconce(s, o.x + 0.038, y0 + 0.07);
        else {
          sash(s, o, mix(c, "#2a1c14", 0.4), "#efeee8", { nx: 2, ny: 2, ring: trim, lit: b.lit, k: 0.95, t: 0.01 });
          // Schnee auf der Sohlbank
          s.col(b.snow), rich ? bar(s, o.x, o.y - 0.009, o.w + 0.02, 0.009, 0.012) : quad(s, o.x, o.y - 0.01, o.w + 0.018, 0.009, 0.004);
        }
      }
      s.pop();
    }));
    // Verkämmte Ecken: Stammenden stehen über
    const e = 0.0217,
      R = Math.round((n * FL) / e);
    for (const g of [-1, 1])
      for (const h of [-1, 1]) {
        if (rich) {
          for (let k = 0; k < R; k++) {
            const y = y0 + (k + 0.08) * e,
              u = k % 2;
            ink(s, mix(c, "#d0a878", 0.35), 0.1, "wood").plate([[g * (w / 2 - (u ? 0.018 : -0.012)), y, h * (d / 2 + (u ? 0.014 : 0.0065))], [g * (w / 2 + (u ? 0.0065 : 0.012)), y, h * (d / 2 + (u ? 0.014 : 0.0065))], [g * (w / 2 + (u ? 0.0065 : 0.012)), y + e * 0.84, h * (d / 2 + (u ? 0.014 : 0.0065))], [g * (w / 2 - (u ? 0.018 : -0.012)), y + e * 0.84, h * (d / 2 + (u ? 0.014 : 0.0065))]], [0, 0, h]);
          }
        }
        ink(s, mix(c, "#2a1c14", 0.25), 0.04, "wood").box(g * (w / 2 - 0.002), y0, h * (d / 2 - 0.002), 0.024, n * FL, 0.024);
      }
    gable(s, w, d, H, r, roof, { n: 1, o: 0.034, oz: 0.036, th: 0.014, st: 0, end: b.wood });
    // Geschnitzte, gekreuzte Windbretter
    for (const g of [-1, 1]) {
      const z = g * (d / 2 + 0.038),
        k = r / (w / 2);
      ink(s, b.trim, 0.04, "wood");
      for (const h of [-1, 1]) beam(s, [h * (w / 2 + 0.036), H - 0.036 * k + 0.012, z], [-h * 0.022, H + r + 0.022 * k + 0.012, z], 0.0062, rich ? 4 : 3);
    }
    snowcap(s, w, d, H, r, b.snow, team ? 0.56 : 0.34, 0.036, 0.034);
    const X = w / 2 + 0.034,
      Y = H - (0.034 * r) / (w / 2);
    for (const g of [-1, 1]) icicles(s, [g * X, Y + 0.004, -d / 2], [g * X, Y + 0.004, d / 2], Math.round(d / 0.04));
    if (ch) {
      const g = ch == 1 ? -1 : 1;
      (s.smoke ||= []).push(chim(s, b, g * w * 0.2, g * d * 0.22, H + r * 0.42, r * 0.58 + 0.06, 1.1));
    }
    for (let i = 0; i < gem * 2; i++) {
      const g = i % 2 ? 1 : -1;
      dormer(s, b, g * (w / 2) * 0.72, H + r * 0.28 + 0.013, (((i >> 1) + 0.5) / gem - 0.5) * d * 0.86, (-g * Math.PI) / 2, c, roof, 1);
    }
  };

  // Tropen: Pfahlhütte mit Palmdach oder Kolonialhaus mit Veranda, Läden und Walmdach
  /** Geländer im Wandsystem von x0 bis x1, Fuß y, Höhe h, Abstand z. */
  const railing = (s, x0, x1, y, h, z, c, n = Math.round((x1 - x0) / (rich ? 0.013 : 0.03))) => {
    ink(s, c, 0.03, "wood");
    const m = (x0 + x1) / 2,
      w = x1 - x0;
    stab(s, m, y + h - 0.006, w, 0.006, 0.004, z), quad(s, m, y + 0.004, w, 0.004, z + 0.002);
    for (let i = 0; i <= n; i++) quad(s, x0 + (w * i) / n, y, 0.0032, h - 0.004, z + 0.0015);
    return s;
  };
  HAUS.tropic = (s, b, w, d, n, { c, roof, r, door, skip, front, shop, art = n > 2 || typeof roof == "number" ? "kolonial" : pick(s, ["kolonial", "pfahl"]), gem = 0 }) => {
    const leaf = pick(s, b.door),
      shut = pick(s, b.shut),
      team = typeof roof == "number";
    if (art == "pfahl") {
      const y0 = 0.05,
        H = y0 + n * FL * 0.86,
        cane = pick(s, ["#b08c58", "#a5855a", "#9a7a4e", "#b89a68"]);
      ink(s, b.wood, 0.08, "wood");
      for (const g of [-1, 0, 1]) for (const e of [-1, 1]) beam(s, [g * (w / 2 + 0.02), -0.05, e * (d / 2 + 0.026)], [g * (w / 2 + 0.016), g && e ? H + 0.012 : y0, e * (d / 2 + 0.022)], 0.0065, rich ? 5 : 4);
      s.box(0, y0 - 0.01, 0, w + 0.06, 0.01, d + 0.07);
      walls(s, 0, 0, w, d, (W, i) => plain(i != front, () => {
        const face = (i - front + 4) % 4,
          O = skip.includes(i) ? [] : bays(W, y0, n, { k: Math.max(1, Math.round((W - 0.02) / 0.1)), door: i == door ? 0 : -1, w: 0.036, h: 0.04, sill: 0.04, dw: 0.044, dh: 0.084 });
        // Bambuswand: senkrechte Halme
        const m = Math.round(W / (rich && !face ? 0.0125 : 0.028));
        ink(s, cane, 0.03, "wood"), pierce(s, W, y0, H, O);
        ink(s, mix(cane, "#4a3420", 0.55), 0.06);
        for (let q = 1; q < m; q++) {
          const x = (q / m - 0.5) * W;
          if (!rich || !O.some((o) => Math.abs(o.x - x) < o.w / 2 + 0.004)) quad(s, x, y0, 0.0022, H - y0, 0.0012);
        }
        for (const o of O) {
          if (o.door) port(s, o, c, leaf, { step: b.wood, light: 0, trim: b.wood });
          else {
            sash(s, o, c, b.wood, { nx: 2, ny: 1, lit: b.lit, ring: b.wood, t: 0.01 });
            // Ausgestellter Mattenladen
            ink(s, "#a88a58", 0.08, "thatch").plate([[o.x - o.w / 2 - 0.004, o.y + o.h + 0.006, 0.003], [o.x + o.w / 2 + 0.004, o.y + o.h + 0.006, 0.003], [o.x + o.w / 2 + 0.004, o.y + o.h * 0.45, 0.034], [o.x - o.w / 2 - 0.004, o.y + o.h * 0.45, 0.034]], [0, 1, 1], 1);
          }
        }
        if (!(face % 2)) railing(s, -W / 2 - 0.02, face ? W / 2 + 0.02 : -0.032, y0, 0.034, 0.026, b.wood), face || railing(s, 0.032, W / 2 + 0.02, y0, 0.034, 0.026, b.wood);
      }));
      wall(s, 0, 0, w, d, front, () => ladder(s, [0, -0.01, 0.086], [0, y0, 0.036], 0.034));
      ink(s, b.wood, 0.05, "wood").box(0, H + 0.004, 0, w + 0.05, 0.01, d + 0.05);
      thatch(s, 0, 0, w + 0.06, d + 0.06, H + 0.012, r * 0.9 + 0.03, team ? "#98855c" : roof);
      return;
    }
    const y0 = 0.028,
      H = y0 + n * FL,
      tile = team ? roof : pick(s, ["#a88660", "#8f9a8e", "#9a7a56", "#7f8c84"]);
    ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, w + 0.014, y0 + 0.052, d + 0.014);
    walls(s, 0, 0, w, d, (W, i) => plain(i != front, () => {
      const face = (i - front + 4) % 4,
        k = Math.max(1, Math.round((W - 0.03) / (face ? 0.105 : 0.076))),
        D = i == door ? (shop ? -2 : (k - 1) >> 1) : -1,
        O = skip.includes(i) ? [] : bays(W, y0, n, { k, door: D, from: D == -2 ? 1 : 0, w: 0.032, h: 0.076, sill: 0.02, pt: 0.4, dw: 0.044, dh: 0.098, dpt: 0.4 });
      if (D == -2) O.push({ x: 0, y: y0 + 0.004, w: W * 0.8, h: 0.086, shop: 1 });
      ink(s, c, 0.03, "plaster"), pierce(s, W, y0, H, O);
      for (const o of O) {
        if (o.shop) shopfront(s, b, o, leaf);
        else if (o.door) port(s, o, b.trim, leaf, { step: b.stone, light: 0, two: 1 }), sconce(s, o.x + 0.034, y0 + 0.074);
        else sash(s, o, b.trim, b.trim, { nx: 2, ny: 3, ring: b.trim, lit: b.lit, sill: face ? 0 : b.trim }), k * 0.05 < W && blinds(s, { ...o, w: 0.032, h: 0.07 }, shut);
      }
      // Weiße Ecken und Gurte
      ink(s, b.trim, 0.02, "plaster");
      for (const g of [-1, 1]) quad(s, g * (W / 2 - 0.006), y0, 0.012, H - y0, 0.002);
      for (let f = 1; f <= n; f++) stab(s, 0, y0 + f * FL - 0.009, W + 0.006, 0.01, 0.007);
      // Balkon auf Säulen vor der Schauseite
      if (!face && n > 1 && !shop) {
        const t = 0.05,
          y = y0 + (n - 1) * FL;
        ink(s, b.trim, 0.03, "wood").box(0, y - 0.008, t / 2, W + 0.012, 0.008, t);
        for (const g of [-1, -0.34, 0.34, 1]) ink(s, b.trim, 0.02, "wood"), beam(s, [g * (W / 2 - 0.004), 0, t - 0.005], [g * (W / 2 - 0.004), H - 0.006, t - 0.005], 0.0042, rich ? 5 : 3);
        railing(s, -W / 2, W / 2, y, 0.036, t - 0.004, b.trim);
        ink(s, tile, 0.04, roofing(tile)).plate([[-W / 2 - 0.014, H + 0.008, 0], [W / 2 + 0.014, H + 0.008, 0], [W / 2 + 0.014, H - 0.012, t + 0.014], [-W / 2 - 0.014, H - 0.012, t + 0.014]], [0, 1, 0.4], 1);
      }
    }));
    hip(s, 0, 0, w, d, H, r * 0.86, tile, { n: 1, o: 0.036, th: 0.012, st: 0, tw: Math.max(0.03, w - d), td: Math.max(0.03, d - w) });
    // Laterne auf dem First: Dachreiter mit Lamellen lässt die Hitze hinaus
    const u = Math.max(0.03, w - d) + 0.018,
      v = Math.max(0.03, d - w) + 0.018;
    ink(s, b.trim, 0.03, "wood").box(0, H + r * 0.8, 0, u, 0.03, v);
    hip(s, 0, 0, u, v, H + r * 0.8 + 0.03, 0.022, tile, { n: 1, o: 0.012, th: 0.005, st: 0 });
    for (let i = 0; i < gem; i++) wall(s, 0, 0, w, d, front, (W) => dormer(s, b, ((i + 0.5) / gem - 0.5) * W * 0.8, H + r * 0.2, -0.016, 0, c, tile, 0.9));
  };

  // Vulkan: Basaltquader, Bogenfenster mit Glut, gestufte Kupferdächer
  HAUS.volcanic = (s, b, w, d, n, { c, roof, r, door, skip, front, shop, ch, gem = 0, art }) => {
    const y0 = 0.024,
      H = y0 + n * FL,
      team = typeof roof == "number",
      leaf = pick(s, b.door),
      edge = mix(b.stone, "#c8b89a", 0.25);
    ink(s, mix(c, "#000000", 0.2), 0.05, "stone").box(0, -0.05, 0, w + 0.03, 0.1, d + 0.03, { top: [w / (w + 0.03), d / (d + 0.03)] });
    walls(s, 0, 0, w, d, (W, i) => plain(i != front, () => {
      const face = (i - front + 4) % 4,
        k = Math.max(1, Math.round((W - 0.03) / (face ? 0.11 : 0.082))),
        D = i == door ? (shop ? -2 : (k - 1) >> 1) : -1,
        O = skip.includes(i) ? [] : bays(W, y0, n, { k, door: D, from: D == -2 ? 1 : 0, w: 0.034, h: 0.074, sill: 0.03, pt: 1, dw: 0.05, dh: 0.1, dpt: 1 });
      if (D == -2) O.push({ x: 0, y: y0 + 0.004, w: W * 0.8, h: 0.088, shop: 1 });
      ink(s, c, 0.04, "stone"), pierce(s, W, y0, H, O);
      for (const o of O) {
        if (o.shop) shopfront(s, b, o, leaf);
        else if (o.door) port(s, o, c, leaf, { step: b.stone, light: 0, two: 1 }), sconce(s, o.x + 0.04, y0 + 0.076);
        else sash(s, o, c, "#2c2a2b", { nx: 2, ny: 3, ring: edge, sill: edge, lit: b.lit, k: 1, fm: "metal", t: 0.016 });
      }
      quoins(s, W, y0 + 0.02, H, edge, face ? 0.09 : 0.045);
      // Kupferband und Kragsteine unter der Traufe
      ink(s, "#7d5a42", 0.05, "metal"), stab(s, 0, H - 0.012, W + 0.01, 0.014, 0.009);
      if (!face) for (let f = 1; f < n; f++) ink(s, edge, 0.04, "stone"), stab(s, 0, y0 + f * FL - 0.006, W + 0.006, 0.009, 0.006);
      if (!face) fein(s, () => s.rep(Math.round(W / 0.034), (q) => (ink(s, edge, 0.06, "stone"), bar(s, (q + 0.5) * 0.034 - W / 2, H - 0.026, 0.011, 0.014, 0.014))));
    }));
    // Mansarddach: steiler Teil mit Stehfalzen, flacher Teil darüber
    const q = Math.min(w, d) * 0.2,
      h1 = r * 0.74 + 0.02,
      w2 = w - 2 * q,
      d2 = d - 2 * q,
      metal = team ? "tiles" : "metal",
      patina = (k) => (team ? roof * (0.92 + k * 0.1) : mix(roof, "#6fa08f", k * 0.5));
    hip(s, 0, 0, w, d, H - 0.002, h1, patina(0.2), { n: 1, o: 0.022, tw: w2, td: d2, th: 0.012, st: 0, m: metal });
    hip(s, 0, 0, w2, d2, H + h1 + 0.006, r * 0.3, patina(0.8), { n: 1, o: 0.014, th: 0.01, st: 0, m: metal });
    // Stehfalze
    for (let i = 0; i < 4; i++) {
      const [W, L] = i % 2 ? [d, d2] : [w, w2],
        m = Math.round(W / (rich ? 0.036 : 0.07));
      s.push().turn("y", (-i * Math.PI) / 2);
      const z0 = (i % 2 ? w : d) / 2 + 0.022,
        z1 = (i % 2 ? w2 : d2) / 2;
      ink(s, team ? roof * 0.72 : mix(roof, "#2c211c", 0.35), 0.05, metal);
      for (let k = 1; k < m; k++) {
        const u = (k / m - 0.5) * (W + 0.03),
          v = (k / m - 0.5) * L;
        s.plate([[u - 0.0022, H + 0.0125, z0], [u + 0.0022, H + 0.0125, z0], [v + 0.0022, H + h1 + 0.0135, z1 + 0.002], [v - 0.0022, H + h1 + 0.0135, z1 + 0.002]], [0, 0.6, 1]);
      }
      s.pop();
    }
    if (ch) {
      const g = ch == 1 ? -1 : 1;
      (s.smoke ||= []).push(chim(s, { ...b, brick: "#4a4446" }, g * w * 0.3, -d * 0.16, H + h1 * 0.3, h1 * 0.7 + r * 0.3 + 0.05, 1.15));
    }
    for (let i = 0; i < gem; i++)
      wall(s, 0, 0, w, d, front, (W) => dormer(s, { ...b, trim: "#3a3536" }, ((i + 0.5) / gem - 0.5) * W * 0.78, H + 0.022, -q * 0.12, 0, c, team ? roof : mix(roof, "#6fa08f", 0.3), 0.95));
  };

  const DEF = {}; // Name -> (s, Landschaft) => Modell
  const SETS = {}; // Landschaft -> Namen der Naturteile

  // ---------- Türme, Brunnen, Marktstände ----------
  const biomeOf = (id) => ({ ...STY[id], id });
  /** Turmuhr im Wandsystem: Zifferblatt mit Goldrand, Stundenstrichen und Zeigern, leuchtet nachts. */
  const clock = (s, x, y, r) =>
    stick(s, x, y, "uhr" + r, (q) => {
      ink(q, "#b98f45", 0, "chrome").cyl(0, 0, 0.002, r * 1.16, 0.007, 14, { ax: "z", r2: r * 1.08, cap: false });
      ink(q, "#d9c79a", 0, "lamp"), disc(q, 0, 0, r * 1.09, 0.005, 14);
      ink(q, "#2a2420");
      for (let i = 0; i < 12; i += rich ? 1 : 3) {
        const a = (i / 12) * TAU;
        line(q, Math.sin(a) * r * 0.76, Math.cos(a) * r * 0.76, Math.sin(a) * r * 0.98, Math.cos(a) * r * 0.98, i % 3 ? r * 0.06 : r * 0.12, 0.0066);
      }
      line(q, 0, -r * 0.12, r * 0.22, r * 0.78, r * 0.09, 0.0075), line(q, -r * 0.1, 0.0, r * 0.5, -r * 0.22, r * 0.12, 0.0082);
    });
  /** Wetterhahn auf goldener Kugel. */
  const cock = (s, x, y, z, k = 1) => {
    s.push().move(x, y, z).size(k);
    s.col("#d8a54a", "chrome").ball(0, 0.012, 0, 0.016, rich ? 6 : 4), beam(s, [0, 0.02, 0], [0, 0.1, 0], 0.0035, 3);
    s.plate([[-0.036, 0.098, 0], [-0.02, 0.076, 0], [0.012, 0.074, 0], [0.034, 0.1, 0], [0.02, 0.098, 0], [0.004, 0.09, 0], [-0.012, 0.092, 0], [-0.026, 0.12, 0]], [0, 0, 1], 1);
    if (rich) s.box(0, 0.05, 0, 0.044, 0.0035, 0.0035).box(0, 0.05, 0, 0.0035, 0.0035, 0.044);
    return s.pop();
  };
  /** Turm der Altstadt: Kirchturm, Glockenturm, Rufturm, Stabkirche oder Uhrturm. Ursprung in der Turmachse, das Schiff liegt östlich. */
  const steeple = {
    temperate(s, b) {
      const c = "#d8ccb0",
        W = 0.17;
      ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, 0.198, 0.085, 0.198).box(0, 0.035, 0, 0.184, 0.012, 0.184);
      walls(s, 0, 0, W, W, (_, i) => plain(i, () => {
        const bell = [-1, 1].map((g) => ({ x: g * 0.031, y: 0.475, w: 0.034, h: 0.115, pt: 1.5 })),
          gate = { x: 0, y: 0.04, w: 0.062, h: 0.125, pt: 1.5 },
          slit = { x: 0, y: 0.225, w: 0.03, h: 0.075, pt: 1.5 },
          O = [...bell, slit, ...(i ? [] : [gate])];
        ink(s, c, 0.03, "plaster"), pierce(s, W, 0.04, 0.63, O);
        // Schallöffnungen mit Lamellen
        for (const o of bell)
          stick(s, o.x, o.y, "schall", (q) => {
            if (!rich) {
              slot(q, 1), arch(q, 0, -0.006, o.w + 0.011, o.h + 0.012, 0.0025, 4, 1.5);
              ink(q, "#2a231c"), arch(q, 0, 0, o.w, o.h, 0.004, 4, 1.5);
              ink(q, "#6b5a48", 0, "wood");
              for (let k = 0; k < 4; k++) quad(q, 0, 0.012 + k * 0.022, o.w, 0.008, 0.005);
              return;
            }
            slot(q, 0), reveal(q, o.w, o.h, 0.016, 1.5);
            ink(q, "#17130f"), arch(q, 0, 0, o.w, o.h, -0.016, 6, 1.5);
            ink(q, "#6b5a48", 0, "wood");
            for (let k = 0; k < 6; k++) q.plate([[-o.w / 2, 0.006 + k * 0.016, -0.004], [o.w / 2, 0.006 + k * 0.016, -0.004], [o.w / 2, 0.016 + k * 0.016, -0.014], [-o.w / 2, 0.016 + k * 0.016, -0.014]], [0, 1, 1]);
            slot(q, 1), quad(q, 0, -0.007, o.w + 0.012, 0.007, 0.006);
          }, [tone(s, b.stone, 0, "stone"), tone(s, b.stone, 0, "stone")]);
        sash(s, slit, b.stone, "#6d675c", { nx: 2, ny: 3, sill: b.stone, lit: 1, fm: "stone" });
        if (!i) {
          port(s, gate, b.stone, "#6d3f2c", { two: 1, light: 0, step: b.stone });
          ink(s, b.stone, 0.05, "stone");
          for (const g of [-1, 1]) stab(s, g * 0.0375, 0.04, 0.013, 0.09, 0.009);
          for (const g of [-1, 1]) brace(s, g * 0.041, 0.126, 0, 0.182, 0.013, 0.009);
        }
        clock(s, 0, 0.385, 0.04);
        plain(1, () => quoins(s, W, 0.047, 0.62, b.stone, i ? 0.104 : 0.052));
        ink(s, b.stone, 0.04, "stone");
        for (const v of [0.2, 0.318, 0.448]) stab(s, 0, v, W + 0.01, 0.011, 0.007);
      }));
      // Strebepfeiler
      ink(s, b.stone, 0.05, "stone");
      for (const g of [-1, 1]) for (const h of [-1, 1]) (rich || h > 0) && s.box(g * 0.092, -0.02, h * 0.074, 0.03, 0.2, 0.022, { top: [0.4, 1], lean: [-g * 0.009, 0] }).box(g * 0.074, -0.02, h * 0.092, 0.022, 0.2, 0.03, { top: [1, 0.4], lean: [0, -h * 0.009] });
      ink(s, b.trim, 0.03, "stone").box(0, 0.624, 0, 0.196, 0.012, 0.196).box(0, 0.636, 0, 0.21, 0.01, 0.21);
      // Helm: vom Quadrat ins Achteck, geschweift
      const q8 = (r, y) => [r, y];
      spire(s, 0, 0, [q8(0.118, 0.644), q8(0.086, 0.694), q8(0.064, 0.752), q8(0.03, 0.93), q8(0.004, 1.09)], 8, b.slate, { m: "roof", v: 0.08 });
      for (const g of [-1, 1]) for (const h of [-1, 1]) spire(s, g * 0.09, h * 0.09, [[0.015, 0.645], [0.015, 0.676], [0.001, 0.75]], 4, b.slate, { m: "roof" }), fein(s, () => s.col("#d8a54a", "chrome").ball(g * 0.09, 0.752, h * 0.09, 0.006, 4));
      if (rich) for (let i = 0; i < 4; i++) s.push().turn("y", (i * Math.PI) / 2), plain(1, () => dormer(s, b, 0, 0.71, 0.072, 0, b.slate, b.slate, 0.62)), s.pop();
      cock(s, 0, 1.08, 0);
      // Banner in Spielerfarbe über dem Portal
      wall(s, 0, 0, W, W, 0, () => banner(s, 0, 0.312, 0.066, 0.125, 0.012, 0.55));
      // Schiff mit Strebepfeilern, Chor im Osten
      const L = 0.3,
        D = 0.19,
        H = 0.25,
        r = 0.17,
        X = 0.085 + L / 2;
      ink(s, b.stone, 0.05, "stone").box(X, -0.05, 0, L, 0.085, D + 0.014);
      for (const i of [0, 2])
        wall(s, X, 0, L, D, i, () => plain(i, () => {
          const O = [-1, 0, 1].map((k) => ({ x: k * 0.092, y: 0.085, w: 0.042, h: 0.125, pt: 1.5 }));
          ink(s, c, 0.03, "plaster"), pierce(s, L, 0.035, H, O);
          O.forEach((o) => sash(s, o, b.stone, "#7b7468", { nx: 2, ny: 3, sill: b.stone, lit: 1, k: 0.9, fm: "stone" }));
          ink(s, b.stone, 0.05, "stone");
          if (rich || !i) for (const k of [-1.5, -0.5, 0.5, 1.5]) s.box(k * 0.092, -0.02, 0.012, 0.02, 0.2, 0.034, { top: [1, 0.35], lean: [0, -0.011] });
          stab(s, 0, H - 0.012, L, 0.012, 0.009);
        }));
      s.push().move(X, 0, 0).turn("y", -Math.PI / 2);
      gable(s, D, L, H, r, b.slate, { n: 2, o: 0.022, oz: 0.004, th: 0.013, st: 0.0035, end: b.stone });
      ridge(s, D, L, H, r, b.slate, { o: 0.022, oz: 0.004, zinc: 0 });
      for (const g of rich ? [-1, 1] : [1]) for (const z of [-0.075, 0.075]) plain(1, () => dormer(s, b, g * 0.062, H + 0.074, z, (-g * Math.PI) / 2, b.slate, b.slate, 0.55));
      s.pop();
      // Chor: halbes Achteck
      const E = X + L / 2,
        P = [[0, -0.08], [0.05, -0.08], [0.09, -0.034], [0.09, 0.034], [0.05, 0.08], [0, 0.08]].map(([x, z]) => [E + x, z]);
      ink(s, b.stone, 0.04, "stone").ext(P.map(([x, z]) => [x + (x > E + 0.01 ? 0.007 : 0), z * 1.07]), -0.05, 0.035);
      for (let i = 1; i < 6; i++) {
        const [a, e] = [P[i - 1], P[i]],
          l = Math.hypot(e[0] - a[0], e[1] - a[1]);
        s.push().move((a[0] + e[0]) / 2, 0, (a[1] + e[1]) / 2).turn("y", Math.atan2(a[1] - e[1], a[0] - e[0]));
        const o = { x: 0, y: 0.08, w: 0.026, h: 0.095, pt: 1.5 },
          win = i > 1 && i < 5;
        ink(s, c, 0.03, "plaster"), pierce(s, l, 0.035, 0.205, win ? [o] : []);
        if (win) sash(s, o, b.stone, "#7b7468", { nx: 1, ny: 3, sill: b.stone, lit: 1, k: 0.9, fm: "stone" });
        s.pop();
      }
      for (let i = 1; i < 6; i++) {
        const k = ([x, z]) => [E + (x - E) * 1.14, 0.202, z * 1.14];
        ink(s, b.slate, 0.08, "roof").plate([k(P[i - 1]), k(P[i]), [E, 0.33, 0]], [P[i][0] - E, 0.6, (P[i][1] + P[i - 1][1]) / 2]);
      }
    },
  };
  /** Ziehbrunnen: runder Steinkranz, Kurbel, Dächlein. */
  const well = (s, x, z, a, b, roof = 0.5) =>
    s.at([x, 0, z], () => {
      die(s, "brunnen", (q) => {
        const n = rich ? 8 : 7;
        slot(q, 0).cyl(0, -0.02, 0, 0.042, 0.052, n, { r2: 0.04, cap: false });
        ink(q, "#1c2225", 0, "wet"), quadTop(q, 0, 0.014, 0, 0.05, 0.05);
        for (let i = 0; i < n; i++) {
          const u = (i / n) * TAU,
            v = ((i + 1) / n) * TAU,
            p = (r, y, t) => [Math.cos(t) * r, y, Math.sin(t) * r];
          slot(q, 0, 1.05 + (i % 2) * 0.12).plate([p(0.044, 0.034, u), p(0.044, 0.034, v), p(0.03, 0.034, v), p(0.03, 0.034, u)], [0, 1, 0]);
          if (rich) slot(q, 0, 0.6).plate([p(0.03, 0.034, u), p(0.03, 0.034, v), p(0.03, 0.014, v), p(0.03, 0.014, u)], [-Math.cos(u), 0, -Math.sin(u)]);
        }
        ink(q, "#5a412c", 0.05, "wood");
        for (const g of [-1, 1]) q.box(g * 0.036, 0, 0, 0.007, 0.115, 0.007);
        if (rich) q.cyl(-0.036, 0.074, 0, 0.007, 0.072, 6, { ax: "x", cap: false });
        if (rich) ink(q, "#6d6a62", 0, "metal"), beam(q, [0.002, 0.07, 0], [0.002, 0.046, 0], 0.0012, 3), q.cyl(0.002, 0.036, 0, 0.007, 0.011, 7, { r2: 0.0085 });
        q.push().turn("y", -Math.PI / 2);
        gable(q, 0.074, 0.09, 0.112, 0.03, { slot: 1 }, { n: 1, o: 0.012, oz: 0.008, th: 0.006, st: 0 });
        q.pop();
      }, [tone(s, b.stone, 0.05, "stone"), tone(s, roof, 0.05, roofing(roof))]);
    }, a);
  // ---------- Stadtteile ----------
  /** Platz aus Pflaster, nach vorn mit einzelnen Bordsteinen eingefasst. */
  const plaza = (s, b, P) => {
    pave(s, b, P);
    fein(s, () =>
      P.forEach((p, i) => {
        const q = P[(i + 1) % P.length],
          l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (Math.min(p[1], q[1]) < -0.25) return;
        const n = Math.round(l / 0.042);
        s.push().move(p[0], 0, p[1]).turn("y", Math.atan2(q[1] - p[1], q[0] - p[0]));
        const g = q[0] > p[0] ? 1 : -1;
        for (let k = 0; k < n; k++) {
          const [u, v] = [(l * k) / n + 0.0014, (l * (k + 1)) / n - 0.0014],
            y = 0.0175 + s.rnd() * 0.002;
          ink(s, mix(b.pave, b.stone, 0.4 + s.rnd() * 0.4), 0.08, "stone").plate([[u, y, -0.011 * g], [v, y, -0.011 * g], [v, y, 0.006 * g], [u, y, 0.006 * g]], [0, 1, 0]).plate([[u, y, 0.006 * g], [v, y, 0.006 * g], [v, -0.01, 0.009 * g], [u, -0.01, 0.009 * g]], [0, 0, g]);
        }
        s.pop();
      }),
    );
  };
  /** Häuserliste [[x, z, w, d, n, o], …] */
  const row = (s, b, L) => L.forEach(([x, z, w, d, n, o]) => house(s, b, x, z, w, d, n, o));
  /** Balkon im Wandsystem: Platte auf Konsolen, Geländer; w breit, Austritt auf Höhe y. */
  const balcony = (s, x, y, w, c = "#2f3638", floor = "#b8ad98", t = 0.034) =>
    stick(s, x, y, "balkon" + w.toFixed(3) + t, (q) => {
      slot(q, 1).box(0, -0.007, t / 2, w, 0.007, t);
      slot(q, 0);
      const n = Math.max(3, Math.round(w / (rich ? 0.0125 : 0.024)));
      quad(q, 0, 0.032, w, 0.0035, t), quad(q, 0, 0.002, w, 0.0025, t);
      for (let i = 0; i <= n; i++) quad(q, (i / n - 0.5) * (w - 0.002), 0, 0.002, 0.033, t - 0.0004);
      for (const g of [-1, 1]) {
        q.plate([[g * w / 2, 0.032, 0], [g * w / 2, 0.032, t], [g * w / 2, 0.0355, t], [g * w / 2, 0.0355, 0]], [g, 0, 0], 1);
        if (rich) for (let i = 1; i < 4; i++) q.plate([[g * w / 2, 0, (t * i) / 4], [g * w / 2, 0, (t * i) / 4 + 0.002], [g * w / 2, 0.032, (t * i) / 4 + 0.002], [g * w / 2, 0.032, (t * i) / 4]], [g, 0, 0], 1);
        slot(q, 1, 0.85).plate([[g * w * 0.36, -0.007, 0], [g * w * 0.36, -0.007, t * 0.8], [g * w * 0.36, -0.024, 0]], [g, 0, 0], 1), slot(q, 0);
      }
    }, [tone(s, c, 0.03, "metal"), tone(s, floor, 0.04, "stone")]);
  /** Kleines Boot, Bug nach +x; c Rumpffarbe. */
  const skiff = (s, x, z, a, c = "#7a5a3c", y = 0, k = 1) =>
    lay(s, x, z, a, "kahn", (q) => {
      const n = rich ? 6 : 3,
        F = (t) => [(t - 0.45) * 0.24, 0.034 * Math.sin(Math.min(1, 0.32 + (1 - t) * 1.1) * 1.5708) * (t > 0.98 ? 0.05 : 1), 0.034 + 0.02 * t ** 3];
      for (let i = 0; i < n; i++) {
        const [a, b] = [F(i / n), F((i + 1) / n)];
        for (const g of [-1, 1]) {
          slot(q, 0).plate([[a[0], a[2], g * a[1]], [b[0], b[2], g * b[1]], [b[0], 0, g * b[1] * 0.5], [a[0], 0, g * a[1] * 0.5]], [0, 0, g]);
          slot(q, 0, 0.6).plate([[a[0], a[2], g * a[1] * 0.94], [b[0], b[2], g * b[1] * 0.94], [b[0], 0.008, g * b[1] * 0.45], [a[0], 0.008, g * a[1] * 0.45]], [0, 0.4, -g]);
          slot(q, 1).plate([[a[0], a[2] + 0.0015, g * a[1] * 0.86], [b[0], b[2] + 0.0015, g * b[1] * 0.86], [b[0], b[2] + 0.0015, g * b[1] * 1.08], [a[0], a[2] + 0.0015, g * a[1] * 1.08]], [0, 1, 0]);
        }
        slot(q, 0, 0.7).plate([[a[0], 0.008, -a[1] * 0.45], [b[0], 0.008, -b[1] * 0.45], [b[0], 0.008, b[1] * 0.45], [a[0], 0.008, a[1] * 0.45]], [0, 1, 0]);
      }
      const h = F(0);
      slot(q, 0).plate([[h[0], h[2], -h[1]], [h[0], h[2], h[1]], [h[0], 0, h[1] * 0.5], [h[0], 0, -h[1] * 0.5]], [-1, 0, 0]);
      slot(q, 1);
      for (const t of rich ? [0.2, 0.5, 0.74] : [0.4]) q.box((t - 0.45) * 0.24, 0.026, 0, 0.018, 0.004, F(t)[1] * 1.8);
      if (rich) beam(q, [-0.08, 0.034, 0.012], [0.09, 0.044, 0.006], 0.0025, 4), beam(q, [-0.08, 0.034, -0.01], [0.08, 0.044, -0.014], 0.0025, 4);
    }, [tone(s, c, 0.06, "wood"), tone(s, mix(c, "#efe2c4", 0.45), 0.05, "wood")], y, k);
  /** Litfaßsäule mit bunten Anschlägen. */
  const poster = (s, x, z) =>
    lay(s, x, z, s.rnd() * 6, "saeule", (q) => {
      const n = 8;
      ink(q, "#8f897c", 0, "stone").cyl(0, 0, 0, 0.03, 0.016, n, { r2: 0.027 });
      const C = ["#e4dac0", "#c96f4a", "#d9b46a", "#6f8f86", "#efe6d0", "#a8604f", "#dccfae", "#7d8a5c"];
      for (let j = 0; j < 2; j++) for (let i = 0; i < n; i++) q.push().turn("y", (i / n) * TAU), ink(q, C[(i * 3 + j * 5) % 8], 0.05, "canvas"), quad(q, 0, 0.016 + j * 0.046, 0.0205, 0.0455, 0.0246), q.pop();
      ink(q, "#4a6a5c", 0.04, "metal").cyl(0, 0.108, 0, 0.032, 0.01, n), spire(q, 0, 0, [[0.03, 0.118], [0.012, 0.132], [0.003, 0.15]], n, "#4a6a5c", { m: "metal" });
    });
  /** Bohlensteg von x0 bis x1, z0 bis z1 mit Pollern; ragt nicht höher als 0,06. */
  const deck = (s, x0, x1, z0, z1, c, n = 9) => {
    const w = (x1 - x0) / n;
    s.rep(n, (i) => ink(s, mix(c, "#b09a78", 0.35), 0.1, "wood").box(x0 + (i + 0.5) * w, -0.04, (z0 + z1) / 2, w - 0.004, 0.062 + (i % 3) * 0.0015, z1 - z0));
    ink(s, mix(c, "#000000", 0.3), 0.05, "wood").box((x0 + x1) / 2, -0.04, z1 + 0.006, x1 - x0, 0.055, 0.012);
    return s.rep(Math.round(n / 2), (i) => lay(s, x0 + ((i + 0.5) * (x1 - x0)) / Math.round(n / 2), z1 - 0.022, 0, "poller", (q) => ink(q, "#2f3230", 0, "metal").cyl(0, 0, 0, 0.0145, 0.022, 6, { r2: 0.0115, cap: false }).cyl(0, 0.021, 0, 0.0185, 0.009, 7), [], 0.022));
  };
  /** Ladebaum mit Kiste am Haken. */
  const derrick = (s, x, z, a, c = "#5d4632", h = 0.36) =>
    s.at([x, 0, z], () => {
      ink(s, "#8f897c", 0.04, "stone").box(0, -0.04, 0, 0.1, 0.06, 0.1, { top: [0.9, 0.9] });
      ink(s, c, 0.05, "wood"), beam(s, [0, 0, 0], [0, h, 0], 0.011), beam(s, [0, h * 0.36, 0], [0.125, h * 1.12, 0], 0.0075), beam(s, [0, h * 0.62, 0], [0.056, h * 0.72, 0], 0.005, 3);
      for (const g of [-1, 1]) beam(s, [g * 0.04, 0.02, 0.0], [0, 0.11, 0], 0.005, 3), beam(s, [0, 0.02, g * 0.04], [0, 0.11, 0], 0.005, 3);
      ink(s, "#3a352e");
      rope(s, [0, h, 0], [0.125, h * 1.12, 0], 0, 0.0014, 1), rope(s, [0.125, h * 1.11, 0], [0.125, h * 0.52, 0], 0, 0.0014, 1);
      crate(s, 0.125, 0, 0.05, "#a07f4e", h * 0.52 - 0.052);
      ink(s, "#5f6466", 0.03, "metal").cyl(-0.016, 0.075, 0, 0.012, 0.032, 6, { ax: "z" });
    }, a);
  /** Schneemann mit Hut und Möhre. */
  const snowman = (s, x, z, a = 0) =>
    lay(s, x, z, a, "schneemann", (q) => {
      const n = rich ? 7 : 5;
      ink(q, "#eef3f7", 0.01).ball(0, 0.024, 0, 0.032, n, { sy: 0.9 }).ball(0, 0.064, 0, 0.0225, n).ball(0, 0.093, 0, 0.0155, n);
      ink(q, "#2b2725").cyl(0, 0.104, 0, 0.017, 0.003, 7).cyl(0, 0.106, 0, 0.011, 0.016, 7);
      ink(q, "#d9803a").cyl(0, 0.093, 0.022, 0.0032, 0.018, 4, { ax: "z", r2: 0.0004, cap: false });
      ink(q, "#2b2725");
      for (const [u, v, w] of [[-0.0055, 0.0975, 0.0148], [0.0055, 0.0975, 0.0148], [0, 0.07, 0.0225], [0, 0.058, 0.0225]]) q.ball(u, v, w, 0.0022, 3);
      ink(q, "#5a4030", 0, "bark"), beam(q, [0.018, 0.068, 0], [0.05, 0.088, 0.004], 0.0016, 3), beam(q, [-0.018, 0.068, 0], [-0.05, 0.08, 0.008], 0.0016, 3);
    });
  /** Kamel, liegend oder stehend, mit Sattel in gebrochenen Farben. */
  const camel = (s, x, z, a = 0) =>
    lay(s, x, z, a, "kamel", (q) => {
      const n = rich ? 5 : 4;
      ink(q, "#b98f5c", 0.04).ball(0, 0.083, 0, 0.034, n, { sx: 1.45, sy: 0.72, sz: 0.68 }).ball(-0.004, 0.107, 0, 0.019, n, { sy: 1.05, sz: 0.8 });
      q.tube([[0.038, 0.086, 0], [0.064, 0.084, 0], [0.075, 0.118, 0]], (t) => 0.0105 - t * 0.004, n).ball(0.084, 0.123, 0, 0.0105, n, { sx: 1.5, sy: 0.75, sz: 0.7 });
      for (const [u, v] of [[-0.034, 1], [-0.03, -1], [0.03, 1], [0.034, -1]]) q.tube([[u, 0.075, v * 0.014], [u + 0.004, 0.036, v * 0.014], [u - 0.001, 0, v * 0.014]], (t) => 0.0078 - t * 0.0042, rich ? 5 : 3);
      ink(q, "#a8604f", 0.04, "canvas").box(-0.004, 0.09, 0, 0.034, 0.018, 0.053, { top: [0.7, 0.62] });
      ink(q, "#d9b46a", 0.04, "canvas");
      for (const g of [-1, 1]) q.ball(-0.004, 0.082, g * 0.029, 0.0125, n, { sz: 0.7 });
      ink(q, "#8a6844"), beam(q, [-0.048, 0.088, 0], [-0.058, 0.056, 0], 0.0025, 3);
    });
  /** Feuerkorb. */
  const brazier = (s, x, z) =>
    lay(s, x, z, 0, "feuerkorb", (q) => {
      ink(q, "#2c2a2b", 0, "metal");
      for (let i = 0; i < 3; i++) beam(q, [Math.cos(i * 2.1) * 0.02, 0, Math.sin(i * 2.1) * 0.02], [Math.cos(i * 2.1) * 0.012, 0.045, Math.sin(i * 2.1) * 0.012], 0.0022, 3);
      q.cyl(0, 0.036, 0, 0.012, 0.02, 7, { r2: 0.021, cap: false });
      ink(q, "#3a2a22", 0, "rock").ball(0, 0.052, 0, 0.018, 5, { sy: 0.5, rough: 0.3 });
      q.col("#ff8a34", "glow").ball(0.002, 0.056, 0.002, 0.0125, 4, { sy: 0.6, rough: 0.3 });
    });
  /** Glutrinne im Pflaster entlang der Punkte P. */
  const embers = (s, P, w = 0.02) => {
    for (let i = 1; i < P.length; i++) {
      const [a, b] = [P[i - 1], P[i]],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      s.push().move((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2).turn("y", Math.atan2(b[1] - a[1], b[0] - a[0]));
      ink(s, "#2a2627", 0.05, "stone").box(0, 0, 0, l + w, 0.021, w * 2);
      s.col("#a8380f", "glow"), quadTop(s, 0, 0.0217, 0, l + w * 0.7, w * 0.5);
      s.pop();
    }
    return s;
  };

  /** Wasserturm: gemauerter Schaft mit Kopf (temperate, desert) oder Bottich auf Gerüst. */
  const tower = (s, b, x, z) => {
    s.push().move(x, 0, z);
    const n = rich ? 12 : 9,
      ring = (r, y, h, c, m, r2 = r) => (ink(s, c, 0.02, m).cyl(0, y, 0, r, h, n, { r2, cap: false }), s);
    if (b.id == "temperate" || b.id == "desert") {
      const T = b.id == "temperate",
        c = T ? "#a27a5a" : "#d8b588",
        m = T ? "brick" : "plaster",
        light = T ? b.trim : "#f3e6c8";
      ring(0.135, -0.05, 0.09, b.stone, "stone", 0.128), ring(0.112, 0.04, 0.5, c, m, T ? 0.1 : 0.082);
      const R = (y) => 0.112 + ((T ? 0.1 : 0.082) - 0.112) * ((y - 0.04) / 0.5);
      s.rep(T ? 6 : 5, (i) => {
        s.push().turn("y", (i / (T ? 6 : 5)) * TAU);
        s.push().move(0, 0, R(0.2) * 0.985);
        if (!i) port(s, { x: 0, y: 0.035, w: 0.052, h: 0.1, pt: 1 }, c, pick(s, b.door), { step: b.stone, light: 0, two: 1, t: -0.004 });
        for (const y of i ? [0.13, 0.33] : [0.22, 0.38]) plain(1, () => sash(s, { x: 0, y, w: 0.026, h: 0.056, pt: 1 }, light, "#5d4a3c", { nx: 2, ny: 2, lit: 0.7, ring: light }));
        s.pop(), s.pop();
      });
      if (T) {
        ink(s, mix(c, "#4a3022", 0.3), 0.05, "brick");
        s.rep(6, (i) => (s.push().turn("y", ((i + 0.5) / 6) * TAU), bar(s, 0, 0.04, 0.02, 0.5, 0.009, 0.1), s.pop()));
        ring(0.104, 0.52, 0.02, light, "stone", 0.11), ring(0.1, 0.54, 0.07, c, m, 0.152);
        s.rep(n, (i) => (s.push().turn("y", ((i + 0.5) / n) * TAU), ink(s, light, 0.04, "stone"), rich && s.box(0, 0.575, 0.128, 0.02, 0.036, 0.03, { top: [1, 1.2] }), s.pop()));
        ring(0.156, 0.61, 0.014, light, "stone"), ring(0.148, 0.624, 0.06, c, m), ring(0.151, 0.684, 0.05, 0.6, "tiles"), ring(0.148, 0.734, 0.07, c, m), ring(0.158, 0.804, 0.014, light, "stone");
        s.rep(8, (i) => (s.push().turn("y", ((i + 0.25) / 8) * TAU).move(0, 0, 0.1445), plain(1, () => sash(s, { x: 0, y: 0.742, w: 0.032, h: 0.046, pt: 0.6 }, light, "#5d4a3c", { ring: light, lit: 0.7 })), s.pop()));
        spire(s, 0, 0, [[0.178, 0.81], [0.12, 0.88], [0.04, 0.985]], n, b.slate, { m: "roof", v: 0.06 });
        ring(0.034, 0.972, 0.046, b.trim, "wood"), spire(s, 0, 0, [[0.05, 1.014], [0.022, 1.045], [0.002, 1.09]], 8, b.slate, { m: "roof" });
      } else {
        // Balken stehen aus der Lehmwand, daran klettern die Maurer
        ink(s, b.wood, 0.08, "wood");
        for (const [j, y] of [0.15, 0.27, 0.39, 0.5].entries()) for (let i = 0; i < 5; i++) {
          const a = ((i + j * 0.5) / 5) * TAU;
          (rich || i < 4) && beam(s, [Math.cos(a) * 0.07, y, Math.sin(a) * 0.07], [Math.cos(a) * 0.136, y + 0.004, Math.sin(a) * 0.136], 0.0062, rich ? 5 : 3);
        }
        ring(0.082, 0.54, 0.05, c, m, 0.118), ring(0.12, 0.59, 0.012, light, m), ring(0.116, 0.602, 0.03, c, m), ring(0.118, 0.632, 0.05, 0.6, "tiles"), ring(0.116, 0.682, 0.05, c, m), ring(0.124, 0.732, 0.014, light, m);
        s.rep(8, (i) => (s.push().turn("y", ((i + 0.5) / 8) * TAU), ink(s, "#33261a"), arch(s, 0, 0.69, 0.018, 0.034, 0.1125, 4, 1.2), s.pop()));
        cupola(s, 0, 0.744, 0, 0.108, b.slate, { sy: 0.95, rib: "#d8c48a", bulb: 0.12 });
      }
    } else {
      // Gerüst mit gekreuzten Streben, Bottich aus Dauben oder genieteten Platten
      const V = b.id == "volcanic",
        c = V ? "#3f4042" : b.wood,
        m = V ? "metal" : "wood",
        P = (i, y) => [Math.cos((i / 4) * TAU + TAU / 8) * (0.17 - y * 0.075), y, Math.sin((i / 4) * TAU + TAU / 8) * (0.17 - y * 0.075)],
        vat = V ? "#7a4f3a" : b.id == "tropic" ? "#8a6a48" : "#6f4a36";
      for (let i = 0; i < 4; i++) {
        ink(s, b.stone, 0.05, "stone").box(P(i, 0)[0], -0.05, P(i, 0)[2], 0.05, 0.075, 0.05, { top: [0.8, 0.8] });
        ink(s, c, 0.05, m), beam(s, P(i, 0.02), P(i, 0.5), 0.0125);
        for (const [a, e] of [[0.05, 0.27], [0.27, 0.48]]) (rich || i != 3) && (beam(s, P(i, a), P(i + 1, e), 0.0055, 3), beam(s, P(i + 1, a), P(i, e), 0.0055, 3)), beam(s, P(i, a + 0.22), P(i + 1, a + 0.22), 0.0075, 3);
      }
      ink(s, c, 0.06, m).cyl(0, 0.495, 0, 0.176, 0.016, n);
      s.rep(n, (i) => {
        const [a, e] = [(i / n) * TAU, ((i + 1) / n) * TAU],
          q = (r, y, t) => [Math.cos(t) * r, y, Math.sin(t) * r];
        ink(s, vat, 0.1, m).plate([q(0.146, 0.511, a), q(0.146, 0.511, e), q(0.14, 0.73, e), q(0.14, 0.73, a)], [Math.cos((a + e) / 2), 0, Math.sin((a + e) / 2)]);
      });
      ring(0.1475, 0.525, 0.011, V ? "#8d6a4e" : "#4b4a47", "metal"), ring(0.1465, 0.58, 0.066, 0.6, V ? undefined : "cloth", 0.1455), ring(0.1435, 0.7, 0.011, V ? "#8d6a4e" : "#4b4a47", "metal");
      if (V) spire(s, 0, 0, [[0.162, 0.728], [0.1, 0.77], [0.03, 0.8]], n, "#5f9284", { m: "metal" }), ring(0.03, 0.795, 0.05, "#7f5239", "metal"), spire(s, 0, 0, [[0.044, 0.845], [0.002, 0.88]], 8, "#7f5239", { m: "metal" });
      else if (b.snow) spire(s, 0, 0, [[0.17, 0.728], [0.008, 0.88]], n, b.slate, { m: "roof" }), spire(s, 0, 0, [[0.166, 0.742], [0.15, 0.768], [0.06, 0.856], [0.006, 0.9]], n, b.snow, { v: 0.01 });
      else spire(s, 0, 0, [[0.172, 0.728], [0.09, 0.79], [0.008, 0.87]], n, "#8c978c", { m: "metal", v: 0.08 });
      // Steigrohr, Leiter
      ink(s, V ? "#7f5239" : "#6d7072", 0, "metal").cyl(0, 0, 0, 0.014, 0.5, 6, { cap: false });
      ladder(s, [0.03, 0, 0.185], [0.02, 0.7, 0.15], 0.034, V ? "#55585a" : "#7a5a3c");
      s.col("#d8a54a", "chrome").ball(0, b.snow ? 0.905 : V ? 0.885 : 0.876, 0, 0.012, 5);
    }
    if (b.id == "temperate") cock(s, 0, 1.085, 0, 0.6);
    return s.pop();
  };
  /** Markthalle: offener Ständerbau, Auslagen darunter, Dach in Spielerfarbe mit Lichtband. */
  const hall = (s, b, x, z, w, d) => {
    s.push().move(x, 0, z);
    const V = b.id == "volcanic",
      S = b.id == "desert",
      c = V ? "#4a4c4e" : b.wood,
      m = V ? "metal" : "wood",
      n = Math.round(w / 0.11),
      H = 0.17;
    ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, w, 0.072, d).box(0, -0.05, d / 2 + 0.012, w * 0.94, 0.061, 0.028);
    // Auslagen
    s.rep(n, (i) => {
      const u = ((i + 0.5) / n - 0.5) * w;
      lay(s, u, 0.02, 0, "auslage", (q) => {
        ink(q, "#7a5a3c", 0.06, "wood").box(0, 0, 0, 0.082, 0.032, 0.13);
        for (let k = 0; k < 2; k++) slot(q, k), rich ? [0, 1, 2, 3, 4, 5, 6, 7].forEach((j) => q.ball((j % 4 - 1.5) * 0.018, 0.037, (k - 0.5) * 0.062 + (j >> 2) * 0.02 - 0.01, 0.0105, 3, { rough: 0.1 })) : q.box(0, 0.032, (k - 0.5) * 0.062, 0.074, 0.012, 0.052, { top: [0.86, 0.7] });
      }, [tone(s, FRUIT[i % 5], 0.1), tone(s, FRUIT[(i + 2) % 5], 0.1)], 0.022);
    });
    if (S) {
      // Basar: Arkaden mit Kuppelreihe
      const k = Math.max(2, Math.round(w / 0.13));
      walls(s, 0, 0, w, d, (W, i) => plain(i, () => {
        const N = i % 2 ? Math.max(1, Math.round(W / 0.13)) : k,
          O = Array.from({ length: N }, (_, j) => ({ x: ((j + 0.5) / N - 0.5) * W, y: 0.022, w: (W / N) * 0.7, h: 0.122, pt: 1.3 }));
        ink(s, "#d8b588", 0.03, "plaster");
        if (rich) pierce(s, W, 0.022, 0.2, O), O.forEach((o) => stick(s, o.x, o.y, "arkade" + o.w.toFixed(3), (q) => (slot(q, 0), reveal(q, o.w, o.h, 0.022, 1.3)), [tone(s, "#d8b588", 0, "plaster")]));
        else {
          for (let j = 0; j <= N; j++) bar(s, Math.max(-W / 2 + 0.012, Math.min(W / 2 - 0.012, (j / N - 0.5) * W)), 0.022, 0.026, 0.11, 0.001, -0.02);
          quad(s, 0, 0.128, W, 0.072, 0);
        }
        ink(s, "#3f8d8f", 0.05, "plaster"), quad(s, 0, 0.17, W, 0.012, 0.0015);
      }));
      parapet(s, w, d, 0.186, 0.02, 0.012, "#d8b588", "#cda878");
      for (let j = 0; j < k; j++) cupola(s, ((j + 0.5) / k - 0.5) * w, 0.188, 0, Math.min(w / k, d) * 0.4, 0.58, { sy: 0.9, top: 0.7, n: rich ? 10 : 8, k: rich ? 4 : 3 });
      return s.pop();
    }
    ink(s, c, 0.06, m);
    for (let i = 0; i <= n; i++) for (const j of [-1, 1]) {
      const u = (i / n - 0.5) * (w - 0.03),
        v = j * (d / 2 - 0.02);
      s.box(u, 0.02, v, 0.015, H - 0.02, 0.015);
      if (j > 0 || rich) for (const g of [-1, 1]) (g < 0 ? i : i < n) && beam(s, [u, H - 0.045, v], [u + g * 0.034, H - 0.004, v], 0.0045, 3);
    }
    for (const j of [-1, 1]) s.box(0, H - 0.006, j * (d / 2 - 0.02), w, 0.016, 0.02);
    s.push().turn("y", -Math.PI / 2);
    const r = d * 0.34;
    gable(s, d, w, H + 0.008, r, 0.6, { n: 2, o: 0.034, oz: 0.02, th: 0.013, st: 0.0035, end: V ? "#7f5239" : b.trim });
    if (b.snow) snowcap(s, d, w, H + 0.008, r, b.snow, 0.62, 0.02, 0.026);
    else {
      // Lichtband auf dem First
      const e = H + 0.008 + r * 0.78;
      ink(s, b.trim, 0.03, m).box(0, e, 0, d * 0.24, 0.04, w * 0.72);
      for (const g of [-1, 1]) for (let i = 0; i < 5; i++) s.push().move(0, 0, (i - 2) * w * 0.135).turn("y", (g * Math.PI) / 2), s.col(glow(s, 0.8, 0.9), "pane"), quad(s, 0, e + 0.017, w * 0.1, 0.018, d * 0.12 + 0.0015), s.pop();
      gable(s, d * 0.24, w * 0.72, e + 0.038, r * 0.26, 0.6, { n: 1, o: 0.018, oz: 0.014, th: 0.01, st: 0, end: V ? "#7f5239" : b.trim });
    }
    s.pop();
    // Giebeldreiecke mit Bretterschalung
    for (const g of [-1, 1]) ink(s, V ? "#7f5239" : mix(b.wood, "#c9a77a", 0.35), 0.04, m).plate([[g * (w / 2 - 0.006), H + 0.012, -d / 2], [g * (w / 2 - 0.006), H + 0.012, d / 2], [g * (w / 2 - 0.006), H + r, 0]], [g, 0, 0], 1);
    fein(s, () => s.rep(n, (i) => (ink(s, "#2f3638", 0, "metal"), beam(s, [((i + 0.5) / n - 0.5) * w, H, d / 2 - 0.02], [((i + 0.5) / n - 0.5) * w, H - 0.026, d / 2 - 0.02], 0.001, 3), s.col("#d9b46a", "lamp").ball(((i + 0.5) / n - 0.5) * w, H - 0.03, d / 2 - 0.02, 0.0055, 5))));
    return s.pop();
  };
  /** Halbrunde Kuppel mit Rippen auf Tambour: r Radius, Fuß y; helle Rippen, vergoldeter Knauf. */
  const cupola = (s, x, y, z, r, c, { sy = 1.12, rib, m = "plaster", n = rich ? 14 : 8, k = rich ? 5 : 3, top = 1, bulb = 0 } = {}) => {
    const R = (j) => {
        const a = (j / k) * (Math.PI / 2);
        return [Math.max(0.001, (Math.cos(a) + bulb * Math.sin(a * 2) * 0.32) * r), y + Math.sin(a) ** (1 + bulb * 0.5) * r * sy];
      },
      P = (j, i, g = 1) => [x + Math.cos((i / n) * TAU) * R(j)[0] * g, R(j)[1] + (g - 1) * r * 0.5, z + Math.sin((i / n) * TAU) * R(j)[0] * g];
    for (let j = 0; j < k; j++)
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n) * TAU;
        ink(s, c, 0.04, typeof c == "number" ? "tiles" : m).plate([P(j, i), P(j, i + 1), P(j + 1, i + 1), P(j + 1, i)], [Math.cos(a), 0.3 + j * 0.5, Math.sin(a)]);
        if (rib && rich && i % 2) ink(s, rib, 0.03, "metal").plate([P(j, i - 0.08, 1.02), P(j, i + 0.08, 1.02), P(j + 1, i + 0.08, 1.02), P(j + 1, i - 0.08, 1.02)], [Math.cos((i / n) * TAU), 0.3 + j * 0.5, Math.sin((i / n) * TAU)]);
      }
    if (top) {
      const e = y + r * sy,
        q = Math.max(0.5, r / 0.1) * top;
      s.col("#d8a54a", "chrome").cyl(x, e - 0.004, z, 0.006 * q, 0.056 * q, 4, { r2: 0.0015, cap: false }).ball(x, e + 0.012 * q, z, 0.011 * q, 5), fein(s, () => s.ball(x, e + 0.032 * q, z, 0.007 * q, 5));
    }
    return s;
  };
  /** Bogenöffnungen auf allen vier Seiten eines Turmgeschosses W breit von y0 bis y1, innen dunkel; darin hängt eine Glocke. */
  const belfry = (s, W, y0, y1, c, { n = 1, pt = 1, m = "plaster", trim, bell = 1 } = {}) => {
    const h = y1 - y0,
      w = (W * 0.6) / n;
    walls(s, 0, 0, W, W, (_, i) => plain(i && i != 1, () => {
      const O = Array.from({ length: n }, (_, k) => ({ x: (k - (n - 1) / 2) * w * 1.3, y: y0 + h * 0.12, w, h: h * 0.72, pt }));
      ink(s, c, 0.03, m), pierce(s, W, y0, y1, O);
      for (const o of O)
        stick(s, o.x, o.y, `glocke${w.toFixed(3)}|${h.toFixed(3)}|${pt}|${bell}`, (q) => {
          if (rich) slot(q, 0), reveal(q, o.w, o.h, 0.018, pt);
          else slot(q, 1), arch(q, 0, -0.005, o.w + 0.012, o.h + 0.012, 0.0022, 4, pt);
          ink(q, "#1b1612"), arch(q, 0, 0, o.w, o.h, rich ? -0.018 : 0.0035, rich ? seg(o.w) : 4, pt);
          if (bell) ink(q, "#a8803c", 0, "chrome").plate([[-0.3, 0.3], [0.3, 0.3], [0.2, 0.42], [0.14, 0.74], [-0.14, 0.74], [-0.2, 0.42]].map(([a, b]) => [a * o.w, b * o.h, rich ? -0.012 : 0.0045]), [0, 0, 1]);
          slot(q, 1), stab(q, 0, -0.007, o.w + 0.014, 0.007, 0.007);
        }, [tone(s, c, 0, m), tone(s, trim || c, 0.02, m)]);
    }));
    return s;
  };
  // Rufturm mit Umgang neben der Kuppelhalle
  steeple.desert = (s, b) => {
    const c = "#ead9b8",
      blue = "#3f8d8f",
      lime = "#f6ecd6",
      W = 0.128;
    ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, W + 0.03, 0.08, W + 0.03);
    walls(s, 0, 0, W, W, (_, i) => plain(i > 1, () => {
      const o = { x: 0, y: 0.05, w: 0.046, h: 0.09, pt: 1.4 },
        O = [{ x: 0, y: 0.22, w: 0.026, h: 0.07, pt: 1.4 }, ...(i ? [] : [o])];
      ink(s, c, 0.03, "plaster"), pierce(s, W, 0.03, 0.36, O);
      sash(s, O[0], c, "#6d4c32", { nx: 2, ny: 3, ring: lime, lit: 0.9 });
      if (!i) port(s, o, c, "#2c7f86", { two: 1, light: 0, step: b.stone, t: 0.018 });
      ink(s, blue, 0.06, "plaster"), quad(s, 0, 0.312, W, 0.026, 0.0015);
      ink(s, lime, 0, "plaster"), stab(s, 0, 0.352, W + 0.012, 0.012, 0.008), stab(s, 0, 0.3, W + 0.004, 0.006, 0.003);
      fein(s, () => s.rep(6, (k) => (ink(s, lime, 0, "plaster"), line(s, (k - 2.8) * 0.02, 0.314, (k - 2.3) * 0.02, 0.336, 0.004, 0.0024), line(s, (k - 2.3) * 0.02, 0.336, (k - 1.8) * 0.02, 0.314, 0.004, 0.0024))));
    }));
    // Achteckiger Schaft, Umgang auf Kragsteinen, Laterne
    spire(s, 0, 0, [[0.066, 0.364], [0.054, 0.385], [0.048, 0.66]], 8, c, { m: "plaster", v: 0.03 });
    spire(s, 0, 0, [[0.0495, 0.6], [0.0492, 0.622]], 8, blue, { m: "plaster", v: 0.08 });
    spire(s, 0, 0, [[0.048, 0.64], [0.075, 0.672], [0.075, 0.682]], 8, lime, { m: "plaster" });
    ink(s, lime, 0, "plaster").cyl(0, 0.681, 0, 0.074, 0.002, 7);
    s.rep(8, (i) => s.push().turn("y", ((i + 0.5) / 8) * TAU) && (railing(s, -0.027, 0.027, 0.682, 0.03, 0.068, "#6d4c32", rich ? 3 : 2), s.pop()));
    spire(s, 0, 0, [[0.036, 0.682], [0.034, 0.79]], 8, c, { m: "plaster", v: 0.03 });
    s.rep(8, (i) => {
      s.push().turn("y", (i / 8) * TAU + TAU / 16);
      if (i % 2) ink(s, "#2a2018"), arch(s, 0, 0.7, 0.018, 0.06, 0.0338, rich ? 5 : 4, 1.3);
      s.pop();
    });
    spire(s, 0, 0, [[0.034, 0.79], [0.044, 0.797], [0.044, 0.805]], 8, lime, { m: "plaster" });
    cupola(s, 0, 0.805, 0, 0.037, blue, { sy: 1.5, bulb: 0.5, m: "plaster", rib: "#d8a54a", n: rich ? 10 : 7, k: rich ? 5 : 3 });
    wall(s, 0, 0, W, W, 0, () => banner(s, 0, 0.298, 0.05, 0.1, 0.012, 0.55));
    // Kuppelhalle
    const X = 0.235,
      w = 0.32,
      d = 0.25,
      H = 0.2;
    ink(s, b.stone, 0.05, "stone").box(X, -0.05, 0, w + 0.02, 0.08, d + 0.02);
    walls(s, X, 0, w, d, (V, i) => plain(i, () => {
      if (i == 3) return ink(s, c, 0.03, "plaster"), quad(s, 0, 0.03, V, H, 0);
      const O = [-1, 1].map((g) => ({ x: g * V * 0.35, y: 0.075, w: 0.034, h: 0.082, pt: 1.4 }));
      ink(s, c, 0.03, "plaster"), pierce(s, V, 0.03, H + 0.026, O);
      for (const o of O) sash(s, o, c, "#6d4c32", { nx: 3, ny: 4, ring: lime, lit: 1 });
      ink(s, blue, 0.05, "plaster"), quad(s, 0, H - 0.006, V, 0.014, 0.0015);
      if (i) return;
      // Hohes Portal mit gekacheltem Rahmen
      ink(s, c, 0.02, "plaster"), bar(s, 0, 0.0, 0.128, 0.275, 0.022);
      ink(s, blue, 0.05, "plaster");
      for (const g of [-1, 1]) quad(s, g * 0.054, 0.04, 0.012, 0.222, 0.0235);
      quad(s, 0, 0.25, 0.12, 0.012, 0.0235);
      s.push().move(0, 0, 0.0225), ink(s, "#d9c49a", 0, "plaster"), arch(s, 0, 0.03, 0.082, 0.2, 0.0008, rich ? 6 : 4, 1.5);
      ink(s, "#2b6f75", 0.05, "plaster"), arch(s, 0, 0.03, 0.07, 0.186, 0.0014, rich ? 6 : 4, 1.5);
      port(s, { x: 0, y: 0.034, w: 0.05, h: 0.1, pt: 1.4 }, c, "#6b452e", { two: 1, light: 0, step: b.stone, t: -0.004 }), s.pop();
      fein(s, () => s.rep(5, (k) => (ink(s, "#e8d9b0", 0, "plaster"), disc(s, (k - 2) * 0.012, 0.165 + (k == 2 ? 0.018 : 0) + (k % 2) * 0.008, 0.0036, 0.0246, 6))));
    }));
    s.push().move(X, 0, 0), parapet(s, w, d, H, 0.026, 0.012, c, "#d9c49a"), s.pop();
    for (const g of [-1, 1]) for (const e of [-1, 1]) cupola(s, X + g * (w / 2 - 0.036), H + 0.012, e * (d / 2 - 0.036), 0.03, e > 0 ? 0.6 : lime, { sy: 1.2, n: rich ? 8 : 6, k: rich ? 3 : 2, top: 0.6 });
    spire(s, X, 0, [[0.108, H], [0.108, H + 0.05], [0.114, H + 0.054], [0.112, H + 0.062]], 8, c, { m: "plaster", v: 0.03 });
    s.rep(8, (i) => {
      s.push().move(X, 0, 0).turn("y", (i / 8) * TAU);
      ink(s, "#3a2c20"), arch(s, 0, H + 0.012, 0.03, 0.032, 0.1004, 4, 1.3);
      s.pop();
    });
    cupola(s, X, H + 0.06, 0, 0.104, blue, { sy: 1.15, bulb: 0.18, rib: "#d8c48a", n: rich ? 12 : 10 });
  };
  // Stabkirche: gestufte Steildächer mit Schindeln und Schnee, Drachenköpfe am First
  steeple.arctic = (s, b) => {
    const c = "#5b3b2a",
      sh = "#4a4a4d",
      gold = "#c9973f";
    // Dachstufe entlang x: Fläche L × D, Traufe y, First r, Schnee
    const tier = (x, L, D, y, r, dragon) => {
      s.push().move(x, 0, 0).turn("y", -Math.PI / 2);
      gable(s, D, L, y, r, sh, { n: rich ? 3 : 2, o: 0.022, oz: 0.014, th: 0.012, st: 0.005, end: "#7a4a30" });
      snowcap(s, D, L, y, r, b.snow, 0.42, 0.02, 0.03);
      if (dragon)
        for (const g of [-1, 1]) {
          const z = g * (L / 2 + 0.012),
            Y = y + r + 0.012;
          ink(s, "#7a4a30", 0.04, "wood").tube([[0, Y - 0.006, z - g * 0.02], [0, Y + 0.012, z + g * 0.014], [0, Y + 0.044, z + g * 0.022], [0, Y + 0.056, z + g * 0.044]], (t) => 0.0062 - t * 0.003, rich ? 5 : 3);
        }
      s.pop();
    };
    const X = 0.21,
      L = 0.36,
      D = 0.24;
    ink(s, b.stone, 0.05, "stone").box(X, -0.05, 0, L + 0.03, 0.08, D + 0.03);
    // Umgang mit Arkaden
    walls(s, X, 0, L, D, (W, i) => plain(i, () => {
      const n = Math.round(W / 0.045),
        O = i == 3 ? [] : Array.from({ length: n }, (_, k) => ({ x: ((k + 0.5) / n - 0.5) * W, y: 0.055, w: 0.028, h: 0.052, pt: 1 }));
      ink(s, c, 0.04, "wood"), pierce(s, W, 0.03, 0.125, O);
      for (const o of O) sash(s, o, c, "#8a5a36", { nx: 1, ny: 1, lit: 0.8, ring: "#8a5a36", f: 0.003 });
      ink(s, "#8a5a36", 0.05, "wood"), stab(s, 0, 0.034, W + 0.004, 0.009, 0.005), stab(s, 0, 0.114, W + 0.004, 0.01, 0.006);
    }));
    hip(s, X, 0, L, D, 0.122, 0.085, sh, { n: 1, o: 0.024, tw: L - 0.1, td: D - 0.1, th: 0.011, st: 0 });
    hip(s, X, 0, L - 0.05, D - 0.05, 0.16, 0.052, b.snow, { n: 1, o: 0.0, tw: L - 0.09, td: D - 0.09, th: 0.012, st: 0, m: undefined });
    // Hochschiff
    walls(s, X, 0, L - 0.1, D - 0.1, (W, i) => plain(i, () => {
      const n = Math.round(W / 0.06);
      ink(s, mix(c, "#8a5a36", 0.2), 0.04, "wood"), pierce(s, W, 0.19, 0.3, []);
      if (i % 2) s.plate([[-W / 2, 0.3, 0], [W / 2, 0.3, 0], [0, 0.45, 0]], [0, 0, 1]);
      else for (let k = 0; k < n; k++) sash(s, { x: ((k + 0.5) / n - 0.5) * W, y: 0.232, w: 0.02, h: 0.036, pt: 1 }, c, "#8a5a36", { nx: 1, ny: 1, lit: 0.9, f: 0.003, t: -0.003 });
      ink(s, "#8a5a36", 0.05, "wood");
      for (let k = 0; k <= n; k++) stab(s, (k / n - 0.5) * (W - 0.008), 0.19, 0.007, 0.11, 0.005);
    }));
    tier(X, L - 0.1, D - 0.1, 0.296, 0.16, 1);
    // Dachreiter mit Spitze
    ink(s, c, 0.04, "wood").box(X, 0.4, 0, 0.07, 0.1, 0.07);
    hip(s, X, 0, 0.07, 0.07, 0.498, 0.05, sh, { n: 1, o: 0.014, tw: 0.04, td: 0.04, th: 0.008, st: 0 });
    ink(s, c, 0.04, "wood").box(X, 0.55, 0, 0.04, 0.04, 0.04);
    spire(s, X, 0, [[0.042, 0.588], [0.018, 0.655], [0.002, 0.77]], 4, sh, { m: "roof" });
    fein(s, () => spire(s, X, 0, [[0.033, 0.622], [0.0215, 0.656], [0.004, 0.776]], 4, b.snow));
    s.col(gold, "chrome").ball(X, 0.775, 0, 0.007, 4);
    // Turm mit Glockenstube
    const W = 0.15;
    ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, W + 0.02, 0.08, W + 0.02);
    walls(s, 0, 0, W, W, (_, i) => plain(i, () => {
      const g = { x: 0, y: 0.036, w: 0.052, h: 0.11, pt: 1 },
        o = { x: 0, y: 0.25, w: 0.03, h: 0.05, pt: 1 };
      ink(s, c, 0.04, "wood"), pierce(s, W, 0.03, 0.46, i ? [o] : [g, o]);
      sash(s, o, c, "#8a5a36", { nx: 2, ny: 2, ring: "#8a5a36", lit: 0.9 });
      if (!i) port(s, g, "#8a5a36", "#6b452e", { two: 1, light: 0, step: b.stone, trim: "#8a5a36" }), sconce(s, 0.046, 0.12);
      ink(s, "#8a5a36", 0.06, "wood");
      for (const u of [-1, 1]) stab(s, u * (W / 2 - 0.006), 0.03, 0.012, 0.43, 0.006);
      for (const v of [0.2, 0.33, 0.45]) stab(s, 0, v, W, 0.01, 0.006);
      fein(s, () => (ink(s, "#8a5a36", 0.05, "wood"), brace(s, -0.06, 0.345, 0, 0.445, 0.007, 0.004), brace(s, 0.06, 0.345, 0, 0.445, 0.007, 0.004)));
    }));
    // Vordach über dem Portal
    s.push().move(0, 0, 0.09), gable(s, 0.1, 0.05, 0.158, 0.07, sh, { n: 1, o: 0.014, oz: 0.004, th: 0.009, st: 0, end: "#8a5a36" }), snowcap(s, 0.1, 0.05, 0.158, 0.07, b.snow, 0.35, 0.01, 0.02);
    ink(s, "#8a5a36", 0.05, "wood");
    for (const g of [-1, 1]) beam(s, [g * 0.05, 0, 0.022], [g * 0.05, 0.162, 0.022], 0.005);
    s.pop();
    hip(s, 0, 0, W, W, 0.46, 0.07, sh, { n: 1, o: 0.022, tw: 0.1, td: 0.1, th: 0.01, st: 0 });
    hip(s, 0, 0, W - 0.026, W - 0.026, 0.488, 0.04, b.snow, { n: 1, o: 0, tw: 0.102, td: 0.102, th: 0.012, st: 0, m: undefined });
    belfry(s, 0.106, 0.525, 0.615, c, { n: 2, m: "wood", trim: "#8a5a36" });
    hip(s, 0, 0, 0.106, 0.106, 0.614, 0.1, sh, { n: rich ? 2 : 1, o: 0.024, tw: 0.044, td: 0.044, th: 0.01, st: 0.004 });
    spire(s, 0, 0, [[0.031, 0.72], [0.018, 0.82], [0.002, 0.985]], 4, sh, { m: "roof" });
    spire(s, 0, 0, [[0.068, 0.668], [0.036, 0.728], [0.02, 0.822], [0.004, 0.94]], 4, b.snow);
    cock(s, 0, 0.98, 0, 0.8);
    wall(s, 0, 0, W, W, 0, () => banner(s, 0, 0.436, 0.05, 0.1, 0.012, 0.55));
  };
  // Missionskirche: weißer Putz, geschweifter Giebel, Glockenstube mit Kuppel
  steeple.tropic = (s, b) => {
    const c = "#f0e6cf",
      t = "#a07450",
      trim = "#d9b46a",
      W = 0.155;
    ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, W + 0.024, 0.085, W + 0.024);
    walls(s, 0, 0, W, W, (_, i) => plain(i > 1, () => {
      const g = { x: 0, y: 0.038, w: 0.058, h: 0.12, pt: 1 },
        o = { x: 0, y: 0.225, w: 0.034, h: 0.07, pt: 1 };
      ink(s, c, 0.02, "plaster"), pierce(s, W, 0.035, 0.47, i ? [o] : [g, o]);
      sash(s, o, c, "#7a573a", { nx: 2, ny: 3, ring: trim, sill: trim, lit: 0.9 });
      if (!i) port(s, g, c, "#8a4a34", { two: 1, light: 0, step: b.stone }), ink(s, trim, 0, "plaster"), [-1, 1].forEach((u) => stab(s, u * 0.039, 0.036, 0.012, 0.1, 0.008)), stab(s, 0, 0.172, 0.1, 0.012, 0.012);
      ink(s, "#ffffff", 0.02, "plaster");
      for (const u of [-1, 1]) stab(s, u * (W / 2 - 0.009), 0.035, 0.018, 0.435, 0.005);
      for (const v of [0.195, 0.33, 0.456]) stab(s, 0, v, W + 0.014, 0.012, 0.01);
      if (!i) clock(s, 0, 0.392, 0.034);
    }));
    belfry(s, 0.132, 0.47, 0.6, c, { trim, n: 1 });
    ink(s, "#ffffff", 0.02, "plaster").box(0, 0.598, 0, 0.16, 0.013, 0.16);
    for (const g of [-1, 1]) for (const e of [-1, 1]) spire(s, g * 0.066, e * 0.066, [[0.012, 0.61], [0.013, 0.625], [0.001, 0.66]], 4, "#ffffff", { m: "plaster" });
    spire(s, 0, 0, [[0.064, 0.61], [0.062, 0.634]], 8, c, { m: "plaster", v: 0.02 });
    cupola(s, 0, 0.633, 0, 0.062, t, { m: "roof", sy: 1.1, rib: "#f0e6cf", n: rich ? 16 : 8, top: 0 });
    spire(s, 0, 0, [[0.018, 0.694], [0.017, 0.73], [0.022, 0.733], [0.001, 0.765]], 6, "#f6f0e0", { m: "plaster" });
    cock(s, 0, 0.752, 0, 0.75);
    wall(s, 0, 0, W, W, 0, () => banner(s, 0, 0.322, 0.056, 0.11, 0.014, 0.55));
    // Schiff mit Strebepfeilern und Schweifgiebel im Osten
    const L = 0.34,
      D = 0.21,
      H = 0.22,
      r = 0.1,
      X = W / 2 + L / 2;
    ink(s, b.stone, 0.05, "stone").box(X, -0.05, 0, L, 0.085, D + 0.016);
    for (const i of [0, 1, 2])
      wall(s, X, 0, L, D, i, (V) => plain(i, () => {
        const O = i == 1 ? [{ x: 0, y: 0.12, w: 0.05, h: 0.07, pt: 1 }] : [-1, 0, 1].map((k) => ({ x: k * 0.105, y: 0.09, w: 0.04, h: 0.1, pt: 1 }));
        ink(s, c, 0.02, "plaster"), pierce(s, V, 0.035, H, O);
        for (const o of O) sash(s, o, c, "#7a573a", { nx: 2, ny: 3, ring: trim, sill: trim, lit: 0.9 });
        ink(s, "#ffffff", 0.03, "plaster"), stab(s, 0, H - 0.01, V + 0.008, 0.012, 0.009);
        if (i == 1) {
          // geschweifter Giebel
          const P = [[-1, 0], [1, 0], [1, 0.16], [0.86, 0.3], [0.6, 0.42], [0.52, 0.72], [0.3, 0.96], [0, 1.08], [-0.3, 0.96], [-0.52, 0.72], [-0.6, 0.42], [-0.86, 0.3], [-1, 0.16]].map(([u, v]) => [u * (V / 2 + 0.006), H + v * (r + 0.05)]);
          ink(s, c, 0.02, "plaster").side(P, -0.012, 0.008);
        } else for (const k of [-1.5, -0.5, 0.5, 1.5]) if (rich || !i) ink(s, c, 0.04, "plaster").box(k * 0.105, -0.02, 0.013, 0.022, 0.19, 0.036, { top: [1, 0.35], lean: [0, -0.012] });
      }));
    s.push().move(X - 0.004, 0, 0).turn("y", -Math.PI / 2);
    gable(s, D, L - 0.012, H, r, t, { n: 2, o: 0.024, oz: 0.0, th: 0.013, st: 0.0035, end: c });
    ridge(s, D, L - 0.012, H, r, t, { o: 0.024, oz: 0.0, zinc: 0 });
    s.pop();
  };
  // Uhrturm aus Basalt mit steilem Kupferhelm, daneben die Halle der Gießer
  steeple.volcanic = (s, b) => {
    const c = "#4b484c",
      edge = "#8d8478",
      cu = "#7f5239",
      pat = "#5f9284",
      W = 0.17;
    ink(s, "#3a383b", 0.05, "stone").box(0, -0.05, 0, W + 0.05, 0.1, W + 0.05, { top: [0.9, 0.9] });
    // Strebepfeiler an den Ecken, nach oben verjüngt
    for (const g of [-1, 1]) for (const e of [-1, 1]) ink(s, edge, 0.06, "stone").box(g * (W / 2 - 0.004), 0, e * (W / 2 - 0.004), 0.05, 0.36, 0.05, { top: [0.5, 0.5], lean: [-g * 0.012, -e * 0.012] });
    walls(s, 0, 0, W, W, (_, i) => plain(i > 1, () => {
      const g = { x: 0, y: 0.04, w: 0.064, h: 0.13, pt: 1.2 },
        O = [...(i ? [] : [g]), { x: -0.024, y: 0.24, w: 0.024, h: 0.09, pt: 1.2 }, { x: 0.024, y: 0.24, w: 0.024, h: 0.09, pt: 1.2 }];
      ink(s, c, 0.04, "stone"), pierce(s, W, 0.04, 0.58, O);
      for (const o of O) o == g ? port(s, g, edge, "#7d3a2c", { two: 1, light: 0, step: b.stone }) : sash(s, o, edge, "#2c2a2b", { nx: 1, ny: 3, sill: edge, ring: edge, lit: 1, k: 1, fm: "metal" });
      ink(s, cu, 0.05, "metal"), stab(s, 0, 0.2, W + 0.006, 0.012, 0.008), stab(s, 0, 0.36, W + 0.006, 0.012, 0.008);
      ink(s, edge, 0.05, "stone"), stab(s, 0, 0.555, W + 0.02, 0.014, 0.012), stab(s, 0, 0.569, W + 0.036, 0.013, 0.02);
      clock(s, 0, 0.462, 0.056);
      quoins(s, W, 0.38, 0.55, edge, i > 1 ? 0.08 : 0.043);
      if (!i) for (const u of [-1, 1]) sconce(s, u * 0.05, 0.14);
    }));
    // Helm: steil, geschweift, Kupfer mit Grünspan nach unten; vier Gauben
    hip(s, 0, 0, W, W, 0.58, 0.05, pat, { n: 1, o: 0.026, tw: 0.13, td: 0.13, th: 0.012, st: 0, m: "metal" });
    spire(s, 0, 0, [[0.1, 0.638], [0.076, 0.72], [0.056, 0.8]], 4, mix(cu, pat, 0.4), { m: "metal", v: 0.06 });
    spire(s, 0, 0, [[0.07, 0.8], [0.07, 0.81], [0.045, 0.83], [0.014, 0.96], [0.002, 1.08]], 4, cu, { m: "metal", v: 0.06 });
    s.rep(4, (i) => (s.push().turn("y", (i * Math.PI) / 2), plain(i, () => dormer(s, { ...b, trim: edge }, 0, 0.665, 0.052, 0, cu, pat, 0.72)), s.pop()));
    s.col("#d8a54a", "chrome").ball(0, 1.08, 0, 0.012, 5), beam(s, [0, 1.08, 0], [0, 1.15, 0], 0.0022, 3);
    // Wasserspeier
    for (const g of [-1, 1]) for (const e of [-1, 1]) ink(s, edge, 0.04, "stone"), beam(s, [g * 0.09, 0.57, e * 0.09], [g * 0.122, 0.585, e * 0.122], 0.008, rich ? 5 : 4), fein(s, () => s.ball(g * 0.124, 0.589, e * 0.124, 0.011, 5));
    wall(s, 0, 0, W, W, 0, () => banner(s, 0, 0.352, 0.06, 0.12, 0.018, 0.55));
    // Gießerhalle: hohe Glutfenster, Kupferdach, Esse
    const L = 0.31,
      D = 0.21,
      H = 0.21,
      r = 0.12,
      X = W / 2 + L / 2;
    ink(s, "#3a383b", 0.05, "stone").box(X, -0.05, 0, L + 0.01, 0.09, D + 0.024);
    for (const i of [0, 1, 2])
      wall(s, X, 0, L, D, i, (V) => plain(i, () => {
        const O = i == 1 ? [] : [-1, 0, 1].map((k) => ({ x: k * 0.096, y: 0.07, w: 0.048, h: 0.115, pt: 1.2 }));
        ink(s, c, 0.04, "stone"), pierce(s, V, 0.04, H, O, { g: i == 1 ? r : 0 });
        for (const o of O) sash(s, o, edge, "#2c2a2b", { nx: 2, ny: 3, sill: edge, ring: edge, lit: 1, k: 1, fm: "metal" });
        ink(s, edge, 0.05, "stone"), stab(s, 0, H - 0.012, V, 0.012, 0.01);
        if (i != 1) for (const k of [-1.5, -0.5, 0.5, 1.5]) if (rich || !i) s.box(k * 0.096, -0.02, 0.013, 0.02, 0.21, 0.034, { top: [1, 0.4], lean: [0, -0.01] });
      }));
    s.push().move(X, 0, 0).turn("y", -Math.PI / 2);
    gable(s, D, L, H, r, mix(cu, pat, 0.75), { n: 2, o: 0.022, oz: 0.01, th: 0.013, st: 0.005, end: edge, m: "metal" });
    ridge(s, D, L, H, r, cu, { o: 0.022, oz: 0.01, zinc: 0 });
    s.pop();
    // Esse mit Glutrand
    const ex = X + 0.1;
    ink(s, "#4a4446", 0.05, "brick").cyl(ex, 0.2, -0.045, 0.036, 0.34, rich ? 10 : 7, { r2: 0.025, cap: false });
    ink(s, cu, 0.05, "metal").cyl(ex, 0.52, -0.045, 0.031, 0.022, rich ? 10 : 7, { r2: 0.033 });
    s.col("#ff7a2c", "glow").cyl(ex, 0.5425, -0.045, 0.019, 0.001, 7);
    (s.smoke ||= []).push([ex, 0.57, -0.045]);
  };
  // ---------- Große Häuser ----------
  /** Dreiseitiger Erker im Wandsystem: Mitte x, Fuß y, w breit, n Stockwerke; Dach roof. */
  const bay = (s, b, x, y, w, n, c, roof, m = "plaster") => {
    const t = w * 0.36,
      P = [[-w / 2, 0], [-w * 0.26, t], [w * 0.26, t], [w / 2, 0]],
      H = y + n * FL * 0.94,
      up = (q, v, k) => [x + q[0] * k, v, q[1] * k];
    for (let i = 1; i < 4; i++) {
      const [a, e] = [P[i - 1], P[i]],
        l = Math.hypot(e[0] - a[0], e[1] - a[1]);
      s.push().move(x + (a[0] + e[0]) / 2, 0, (a[1] + e[1]) / 2).turn("y", Math.atan2(a[1] - e[1], e[0] - a[0]) * -1);
      const O = Array.from({ length: n }, (_, k) => ({ x: 0, y: y + k * FL * 0.94 + 0.034, w: l * 0.62, h: 0.066 }));
      ink(s, c, 0.03, m), pierce(s, l, y, H, O);
      for (const o of O) sash(s, o, c, b.trim, { nx: i == 2 ? 2 : 1, ny: 2, sill: b.stone, lit: b.lit, t: 0.008 });
      ink(s, b.trim, 0.03, "plaster");
      for (let k = 0; k <= n; k++) stab(s, 0, y + k * FL * 0.94 - 0.004, l + 0.006, 0.009, 0.005);
      s.pop();
      // Konsole darunter, Dach darüber
      ink(s, b.trim, 0.05, "plaster").plate([up(a, y, 1), up(e, y, 1), up(e, y - 0.05, 0.12), up(a, y - 0.05, 0.12)], [a[0] + e[0], -0.5, 1]);
      ink(s, roof, 0.05, roofing(roof)).plate([up(a, H, 1.14), up(e, H, 1.14), [x, H + w * 0.42, 0]], [(a[0] + e[0]) * 4, 1, 1]);
    }
    return s;
  };
  /** Goldene Buchstaben für das Dachschild, nur aus der Nähe lesbar: 3 × 5 Felder je Zeichen. */
  const GLYPH = { H: "101101111101101", O: "111101101101111", T: "111010010010010", E: "111100110100111", L: "100100100100111" };
  const sign2 = (s, x, y, z, text, k = 0.0062) =>
    fein(s, () => {
      s.col("#e0b85a", "chrome");
      [...text].forEach((c, i) => [...GLYPH[c]].forEach((v, j) => v > 0 && s.plate([[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, w]) => [x + ((i - (text.length - 1) / 2) * 4.2 + (j % 3) - 1.5 + u) * k, y + (4 - ((j / 3) | 0) + w) * k, z]), [0, 0, 1], 1)));
      ink(s, "#3a3f42", 0, "metal");
      for (let i = 0; i < text.length; i++) beam(s, [x + (i - (text.length - 1) / 2) * 4.2 * k, y - 0.03, z - 0.004], [x + (i - (text.length - 1) / 2) * 4.2 * k, y + 4 * k, z - 0.002], 0.0013, 3);
    });
  /** Grandhotel: Arkaden, Balkone, Mansarddach, runder Eckturm mit Kupferhaube. */
  const grand = (s, b, x, z, w, d, n) => {
    const c = "#e4d3ae",
      stone = "#b9ab90",
      y0 = 0.03,
      H = y0 + n * FL,
      r = 0.115,
      slate = "#66686a";
    s.push().move(x, 0, z);
    ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, w + 0.02, y0 + 0.05, d + 0.02);
    walls(s, 0, 0, w, d, (W, i) => plain(i, () => {
      const k = Math.round((W - 0.02) / 0.064),
        G = i == 2 ? [] : Array.from({ length: k }, (_, j) => ({ x: ((j + 0.5) / k - 0.5) * (W - 0.02), y: y0 + 0.004, w: 0.042, h: 0.098, pt: 1, gate: !i && j == k >> 1 })),
        O = [1, 2, 3].slice(0, n - 1).flatMap((f) => Array.from({ length: k }, (_, j) => ({ x: ((j + 0.5) / k - 0.5) * (W - 0.02), y: y0 + f * FL + 0.026, w: 0.03, h: f == 1 ? 0.082 : 0.07, pt: f == 1 ? 0.5 : 0, f, j })));
      ink(s, stone, 0.03, "stone"), pierce(s, W, y0, y0 + FL, G), ink(s, c, 0.02, "plaster"), pierce(s, W, y0 + FL, H, O);
      for (const o of G) o.gate ? port(s, o, stone, "#6d3a2c", { two: 1, light: 0, step: b.stone }) : sash(s, o, stone, "#4b382b", { nx: 2, ny: 2, lit: 0.95, k: 0.95 });
      for (const o of O) sash(s, o, c, "#efe7d4", { nx: 2, ny: o.f == 1 ? 3 : 2, ring: "#f3ead4", sill: stone, lit: b.lit });
      ink(s, "#f3ead4", 0.02, "stone");
      stab(s, 0, y0 + FL - 0.006, W + 0.012, 0.012, 0.012), stab(s, 0, y0 + 2 * FL - 0.004, W + 0.006, 0.007, 0.005), stab(s, 0, H - 0.016, W + 0.016, 0.017, 0.016);
      if (rich) for (let j = 0; j <= k; j++) stab(s, (j / k - 0.5) * (W - 0.02), y0 + FL + 0.008, 0.007, H - y0 - FL - 0.022, 0.003);
      if (!i) {
        for (const f of [1, 2]) for (const u of f == 1 ? [0, 2, 4] : [1, 3]) balcony(s, ((u + 0.5) / k - 0.5) * (W - 0.02), y0 + f * FL + 0.022, 0.054, "#2f3638", "#c9bda2", 0.026);
        // Vordach und Banner in Spielerfarbe
        const g = ((k >> 1) + 0.5) / k - 0.5;
        awning(s, g * (W - 0.02), y0 + 0.118, 0.085, 0.07, 0.6);
        for (const u of [1.5, 4.5]) banner(s, ((u + 0.5) / k - 0.5) * (W - 0.02), y0 + FL * 3.75, 0.034, 0.17, 0.018, 0.58);
      }
    }));
    // Mansarddach mit Gauben
    hip(s, 0, 0, w, d, H, r, slate, { n: 1, o: 0.014, tw: w - 0.1, td: d - 0.1, th: 0.012, st: 0, m: "roof" });
    hip(s, 0, 0, w - 0.1, d - 0.1, H + r + 0.008, 0.026, "#7d8a86", { n: 1, o: 0.008, th: 0.008, st: 0, m: "metal" });
    for (const i of [0, 1, 3]) wall(s, 0, 0, w, d, i, (W) => { const k = i ? 1 : 4; for (let j = 0; j < k; j++) plain(i, () => dormer(s, { ...b, trim: "#efe7d4" }, ((j + 0.5) / k - 0.5) * (W - 0.03) - (i ? 0 : 0.016), H + 0.012, -0.012, 0, c, slate, 0.95)); });
    for (const g of [-1, 1]) (s.smoke ||= []).push(chim(s, b, g * w * 0.28, -d * 0.2, H + r * 0.6, 0.12, 0.95));
    sign2(s, -0.02, H + r + 0.052, 0.04, "HOTEL");
    // Eckturm
    const X = w / 2 - 0.01,
      Z = d / 2 - 0.012,
      R = 0.056,
      m = 10;
    ink(s, stone, 0.03, "stone").cyl(X, -0.05, Z, R + 0.006, y0 + 0.055, m, { cap: false }).cyl(X, y0, Z, R, FL, m, { cap: false });
    ink(s, c, 0.02, "plaster").cyl(X, y0 + FL, Z, R, (n - 0.45) * FL, m, { cap: false });
    ink(s, "#f3ead4", 0.02, "stone");
    for (const v of [FL - 0.006, 2 * FL - 0.004, 3 * FL - 0.004, (n + 0.55) * FL - 0.01]) s.cyl(X, y0 + v, Z, R + 0.006, 0.011, m);
    for (const a of [-1, 0, 1, 2]) for (let f = 0; f <= n; f++) {
      s.push().move(X, 0, Z).turn("y", a * 0.63 + 0.63);
      s.push().move(0, 0, R * Math.cos(Math.PI / m) + 0.0006), plain(1, () => sash(s, { x: 0, y: y0 + f * FL + 0.03, w: 0.022, h: 0.066, pt: f ? 0.5 : 1 }, c, "#efe7d4", { nx: 1, ny: 2, ring: "#f3ead4", lit: 0.8, t: 0.003 })), s.pop();
      s.pop();
    }
    const T = y0 + (n + 0.55) * FL;
    cupola(s, X, T, Z, R + 0.006, "#5f8f7e", { m: "metal", sy: 1.35, bulb: 0.32, rib: "#4d7a6a", n: rich ? 12 : 8, top: 0.9 });
    return s.pop();
  };
  /** Karawanserei: Hof zwischen vier Flügeln, hohes Tor, Ecktürme mit Kuppeln. */
  const khan = (s, b, x, z) => {
    const c = "#d9bb8c",
      lime = "#f3e6c8",
      blue = "#3f8d8f",
      // Flügel mit Arkaden auf den Seiten A, k Bögen je Meter
      wing = (X, Z, w, d, H, A, fl = 1) => {
        s.push().move(X, 0, Z);
        ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, w + 0.008, 0.075, d + 0.008);
        walls(s, 0, 0, w, d, (W, i) => plain(i || H > 0.26, () => {
          const k = Math.max(1, Math.round(W / 0.066)),
            O = A.includes(i) ? Array.from({ length: k * fl }, (_, j) => ({ x: (((j % k) + 0.5) / k - 0.5) * W, y: 0.036 + ((j / k) | 0) * 0.13, w: (W / k) * 0.62, h: 0.092, pt: 1.3 })) : [];
          ink(s, c, 0.03, "plaster"), pierce(s, W, 0.022, H + 0.022, O);
          for (const o of O) sash(s, o, c, "#6d4c32", { nx: 2, ny: 3, ring: lime, lit: 0.8, t: 0.016 });
          ink(s, blue, 0.05, "plaster"), quad(s, 0, H - 0.008, W, 0.011, 0.0015);
        }));
        parapet(s, w, d, H, 0.022, 0.011, c, "#cda878");
        s.pop();
      };
    s.push().move(x, 0, z);
    wing(0, -0.115, 0.5, 0.1, 0.29, [0, 2], 2), wing(-0.205, 0.01, 0.09, 0.15, 0.2, [1, 3]), wing(0.205, 0.01, 0.09, 0.15, 0.2, [1, 3]), wing(0, 0.115, 0.5, 0.085, 0.17, [0]);
    // Tor
    s.push().move(0, 0, 0.12);
    ink(s, c, 0.02, "plaster").box(0, -0.02, 0, 0.17, 0.31, 0.115);
    wall(s, 0, 0, 0.17, 0.115, 0, () => {
      ink(s, blue, 0.05, "plaster"), quad(s, 0, 0.03, 0.148, 0.24, 0.0012);
      ink(s, c, 0.03, "plaster"), quad(s, 0, 0.03, 0.12, 0.215, 0.002);
      ink(s, "#2b6f75", 0.05, "plaster"), arch(s, 0, 0.022, 0.1, 0.2, 0.0028, rich ? 7 : 5, 1.4);
      s.push().move(0, 0, 0.003), port(s, { x: 0, y: 0.022, w: 0.068, h: 0.13, pt: 1.4 }, c, "#6b452e", { two: 1, light: 0, step: b.stone, t: 0.002 }), s.pop();
      ink(s, lime, 0.02, "plaster"), stab(s, 0, 0.282, 0.18, 0.012, 0.008);
      for (const g of [-1, 1]) banner(s, g * 0.112, 0.196, 0.034, 0.12, 0.014, 0.58), sconce(s, g * 0.045, 0.1);
    });
    for (let i = 0; i < 5; i++) ink(s, lime, 0.03, "plaster").box((i - 2) * 0.037, 0.288, 0.045, 0.021, 0.022, 0.018);
    cupola(s, 0, 0.29, -0.01, 0.046, blue, { sy: 1, rib: "#d8c48a" });
    s.pop();
    for (const g of [-1, 1]) for (const e of [-1, 1]) {
      const H = e < 0 ? 0.36 : 0.25;
      ink(s, c, 0.03, "plaster").cyl(g * 0.245, -0.03, e * 0.145, 0.043, H + 0.03, 8, { r2: 0.037, cap: false }), ink(s, lime, 0.02, "plaster").cyl(g * 0.245, H, e * 0.145, 0.043, 0.012, 8);
      cupola(s, g * 0.245, H + 0.01, e * 0.145, 0.036, e > 0 ? 0.6 : blue, { sy: 1.15, top: 0.7, n: rich ? 10 : 7, k: rich ? 4 : 3 });
    }
    // Hof: Brunnen und Palme
    ink(s, "#cda878", 0.03, "plaster").box(0, 0, 0.01, 0.33, 0.016, 0.15);
    ink(s, b.stone, 0.05, "stone").cyl(0.03, 0.014, 0.0, 0.03, 0.022, 8), ink(s, "#4e7f7c", 0, "wet"), quadTop(s, 0.03, 0.0365, 0, 0.034, 0.034);
    tree(s, -0.07, 0.01, 0.42, "palme", "#5f7f3c", "#a8753a"), tree(s, 0.11, -0.01, 0.36, "palme", "#66843e", "#a8753a");
    return s.pop();
  };
  /** Holzpalast des Nordens: langes Blockhaus, Mittelturm mit Zwiebelhaube, überdachte Treppe. */
  const lodge = (s, b, x, z) => {
    house(s, b, x, z, 0.44, 0.2, 2, { ew: 1, c: "#7d4a32", door: -1, ch: 1, gem: 0, r: 0.17 });
    s.push().move(x, 0, z + 0.05);
    const W = 0.15,
      c = "#8a5636",
      trim = "#e6e2d6";
    walls(s, 0, 0, W, W, (_, i) => plain(i, () => {
      const O = i == 2 ? [] : [0, 1, 2, 3].filter((f) => f || !1).map((f) => ({ x: 0, y: 0.034 + f * FL + 0.03, w: 0.044, h: 0.062, f }));
      logwall(s, W, 0.034, 0.56, O, c);
      s.push().move(0, 0, 0.005);
      for (const o of O) sash(s, o, "#4a2f20", "#efeee8", { nx: 2, ny: 2, ring: o.f == 2 ? "#c9973f" : trim, lit: 1, k: 0.95, t: 0.01 });
      ink(s, trim, 0.04, "wood");
      for (const g of [-1, 1]) stab(s, g * (W / 2 - 0.004), 0.034, 0.014, 0.53, 0.007);
      for (const v of [0.29, 0.42, 0.55]) stab(s, 0, v, W + 0.016, 0.01, 0.01);
      s.pop();
    }));
    hip(s, 0, 0, W, W, 0.562, 0.07, b.slate, { n: 1, o: 0.026, tw: 0.08, td: 0.08, th: 0.012, st: 0 });
    hip(s, 0, 0, W - 0.02, W - 0.02, 0.588, 0.05, b.snow, { n: 1, o: 0, tw: 0.082, td: 0.082, th: 0.014, st: 0, m: undefined });
    spire(s, 0, 0, [[0.046, 0.63], [0.044, 0.68], [0.05, 0.684]], 8, trim, { m: "wood" });
    s.rep(4, (i) => (s.push().turn("y", (i * TAU) / 4 + TAU / 16).move(0, 0, 0.0425), plain(1, () => sash(s, { x: 0, y: 0.64, w: 0.018, h: 0.032, pt: 1 }, c, trim, { nx: 1, ny: 2, lit: 1 })), s.pop()));
    // Zwiebel: aus Ringen
    const Z = [[0.044, 0.684], [0.064, 0.712], [0.07, 0.74], [0.058, 0.775], [0.03, 0.81], [0.012, 0.845], [0.003, 0.88]];
    spire(s, 0, 0, Z, rich ? 12 : 8, "#5f8f7e", { m: "metal", v: 0.08 });
    spire(s, 0, 0, Z.slice(3).map(([r, y]) => [r * 1.05, y + 0.004]), rich ? 12 : 8, b.snow, { v: 0.02 });
    s.col("#d8a54a", "chrome").ball(0, 0.885, 0, 0.011, 5), beam(s, [0, 0.89, 0], [0, 0.94, 0], 0.0022, 3);
    // Treppe mit Vordach in Spielerfarbe, Banner
    s.push().move(0, 0, W / 2 + 0.045);
    ink(s, "#6b4a33", 0.06, "wood");
    for (let i = 0; i < 3; i++) s.box(0, -0.02, -0.012 + i * 0.02, 0.09, 0.05 - i * 0.013, 0.022);
    for (const g of [-1, 1]) beam(s, [g * 0.05, 0, 0.03], [g * 0.05, 0.15, 0.03], 0.0055);
    gable(s, 0.1, 0.09, 0.148, 0.055, 0.58, { n: 1, o: 0.016, oz: 0.006, th: 0.01, st: 0, end: trim }), snowcap(s, 0.1, 0.09, 0.148, 0.055, b.snow, 0.6, 0.012, 0.018);
    s.pop();
    wall(s, 0, 0, W, W, 0, () => (s.push().move(0, 0, 0.004), port(s, { x: 0, y: 0.036, w: 0.048, h: 0.09 }, "#4a2f20", "#b5533c", { two: 1, light: 0, step: b.stone, trim }), [-1, 1].forEach((g) => banner(s, g * 0.05, 0.4, 0.03, 0.105, 0.014, 0.58)), s.pop()));
    return s.pop();
  };
  /** Strandhotel: drei Geschosse Veranda, Walmdach mit Belvedere. */
  const villa = (s, b, x, z) => {
    const w = 0.4,
      d = 0.19,
      n = 3,
      c = "#f0dcc0",
      y0 = 0.03,
      H = y0 + n * FL,
      t = 0.052,
      tile = "#8c978c";
    s.push().move(x, 0, z);
    ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0.02, w + 0.03, y0 + 0.05, d + 0.09);
    walls(s, 0, 0, w, d, (W, i) => plain(i, () => {
      const k = Math.round((W - 0.02) / 0.066),
        O = [0, 1, 2].flatMap((f) => Array.from({ length: k }, (_, j) => ({ x: ((j + 0.5) / k - 0.5) * (W - 0.02), y: y0 + f * FL + 0.006, w: 0.034, h: 0.094, pt: 0.5, f, door: !i && !f && j == k >> 1 })));
      ink(s, c, 0.02, "plaster"), pierce(s, W, y0, H, O);
      for (const o of O) o.door ? port(s, o, b.trim, "#2f6d74", { two: 1, light: 0, step: b.stone }) : (sash(s, o, b.trim, b.trim, { nx: 2, ny: 3, ring: b.trim, lit: 0.7 }), !i && blinds(s, { ...o, w: 0.036, h: 0.09 }, pick(s, ["#2f7d80", "#2f7d80", "#3f8a7a"])));
      ink(s, b.trim, 0.02, "plaster");
      for (const g of [-1, 1]) stab(s, g * (W / 2 - 0.006), y0, 0.014, H - y0, 0.004);
      if (i == 2) return;
      // Veranden mit Säulen, Brüstung und Sonnentuch
      const N = Math.round(W / 0.1);
      for (let f = 1; f <= n; f++) ink(s, b.trim, 0.03, "wood").box(0, y0 + f * FL - 0.01, t / 2, W + (i ? 0.0 : 2 * t), 0.01, t);
      for (let f = 0; f < n; f++) {
        ink(s, b.trim, 0.02, "wood");
        for (let j = 0; j <= N; j++) beam(s, [(j / N - 0.5) * (W + (i ? 0 : 2 * t - 0.012)), y0 + f * FL, t - 0.006], [(j / N - 0.5) * (W + (i ? 0 : 2 * t - 0.012)), y0 + (f + 1) * FL - 0.008, t - 0.006], 0.0046, rich && !i ? 5 : 3);
        if (f) railing(s, -(W / 2 + (i ? 0 : t - 0.006)), W / 2 + (i ? 0 : t - 0.006), y0 + f * FL, 0.036, t - 0.004, b.trim);
        fein(s, () => !i && s.rep(N, (j) => { const u = ((j + 0.5) / N - 0.5) * (W + 2 * t - 0.012), q = (W + 2 * t) / N / 2 - 0.006; for (const g of [-1, 1]) ink(s, b.trim, 0, "wood").plate([[u + g * q, y0 + (f + 1) * FL - 0.01, t - 0.004], [u + g * q, y0 + (f + 1) * FL - 0.034, t - 0.004], [u + g * (q - 0.022), y0 + (f + 1) * FL - 0.01, t - 0.004]], [0, 0, 1], 1); }));
      }
      if (!i) for (const j of [0, N - 1]) awning(s, ((j + 0.5) / N - 0.5) * (W + 2 * t - 0.012), y0 + 2 * FL + 0.112, 0.09, 0.04 + t * 0.6, 0.6);
    }));
    hip(s, 0, 0.004, w + 2 * t, d + 2 * t, H, 0.085, tile, { n: 1, o: 0.02, tw: w - 0.09, td: d - 0.13, th: 0.012, st: 0 });
    // Belvedere mit eigenem Dach in Spielerfarbe
    ink(s, b.trim, 0.02, "plaster").box(0, H + 0.06, 0, 0.15, 0.085, 0.09);
    walls(s, 0, 0, 0.15, 0.09, (W, i) => plain(i, () => [-1, 0, 1].slice(i % 2, i % 2 ? 2 : 3).forEach((g) => sash(s, { x: g * 0.044, y: H + 0.086, w: 0.028, h: 0.044, pt: 0.6 }, b.trim, "#2f7d80", { lit: 1, t: -0.003 }))));
    hip(s, 0, 0, 0.15, 0.09, H + 0.144, 0.055, 0.6, { n: 1, o: 0.024, th: 0.01, st: 0 });
    beam(ink(s, "#d8a54a", 0, "chrome"), [0, H + 0.2, 0], [0, H + 0.25, 0], 0.003, 4), s.ball(0, H + 0.25, 0, 0.009, 5);
    sign2(s, 0, H + 0.03, d / 2 + t + 0.012, "HOTEL", 0.0056);
    return s.pop();
  };
  /** Hüttenhaus: hohe Glutfenster zwischen Pfeilern, Kupferdach, zwei Essen, Rohre. */
  const works = (s, b, x, z) => {
    const w = 0.4,
      d = 0.2,
      c = "#454347",
      edge = "#8d8478",
      cu = "#7f5239",
      pat = "#5f9284",
      H = 0.36,
      r = 0.13;
    s.push().move(x, 0, z);
    ink(s, "#3a383b", 0.05, "stone").box(0, -0.05, 0, w + 0.03, 0.1, d + 0.03);
    walls(s, 0, 0, w, d, (W, i) => plain(i, () => {
      const k = i % 2 ? 2 : 5,
        O = Array.from({ length: k }, (_, j) => ({ x: ((j + 0.5) / k - 0.5) * (W - 0.02), y: j == 2 && !i ? 0.044 : 0.08, w: 0.046, h: j == 2 && !i ? 0.13 : 0.2, pt: 1.2, gate: j == 2 && !i }));
      ink(s, c, 0.04, "stone"), pierce(s, W, 0.04, H, O);
      for (const o of O) o.gate ? port(s, o, edge, "#7d3a2c", { two: 1, light: 0, step: b.stone }) : sash(s, o, edge, "#2c2a2b", { nx: 2, ny: 5, sill: edge, ring: edge, lit: 1, k: 1, fm: "metal", t: 0.018 });
      if (!i) sash(s, { x: 0, y: 0.215, w: 0.046, h: 0.066, pt: 1.2 }, edge, "#2c2a2b", { nx: 2, ny: 2, sill: edge, ring: edge, lit: 1, k: 1, fm: "metal", t: -0.003 });
      ink(s, edge, 0.05, "stone");
      for (let j = 0; j <= k; j++) (rich || i != 2) && s.box((j / k - 0.5) * (W - 0.02), -0.02, 0.012, 0.022, 0.36, 0.036, { top: [1, 0.5], lean: [0, -0.008] });
      stab(s, 0, H - 0.014, W + 0.016, 0.014, 0.014);
      if (!i) for (const u of [-0.3, 0.3]) banner(s, u * w * 0.67, 0.325, 0.034, 0.15, 0.03, 0.58);
    }));
    s.push().turn("y", -Math.PI / 2);
    gable(s, d, w, H, r, pat, { n: 2, o: 0.024, oz: 0.012, th: 0.014, st: 0.005, end: edge, m: "metal" }), ridge(s, d, w, H, r, cu, { o: 0.024, oz: 0.012, zinc: 0 });
    for (const g of [-1, 1]) ink(s, c, 0.04, "stone").plate([[-d / 2, H, g * w / 2], [d / 2, H, g * w / 2], [0, H + r, g * w / 2]], [0, 0, g]);
    s.pop();
    for (const u of [-0.12, 0, 0.12]) wall(s, 0, 0, w, d, 0, () => dormer(s, { ...b, trim: edge }, u, H + 0.028, -0.02, 0, cu, 0.6, 1.05));
    // Essen mit Glutrand
    for (const g of [-1, 1]) {
      const X = g * 0.145,
        Z = -0.055,
        n = rich ? 12 : 8;
      ink(s, "#4a4446", 0.05, "brick").cyl(X, 0.36, Z, 0.044, 0.38, n, { r2: 0.03, cap: false });
      ink(s, 0.6, 0.02, "tiles").cyl(X, 0.62, Z, 0.0365, 0.05, n, { r2: 0.0345, cap: false });
      ink(s, cu, 0.05, "metal").cyl(X, 0.735, Z, 0.036, 0.026, n, { r2: 0.039 }).cyl(X, 0.5, Z, 0.0415, 0.012, n, { cap: false });
      s.col("#ff7a2c", "glow").cyl(X, 0.7615, Z, 0.024, 0.001, 7);
      (s.smoke ||= []).push([X, 0.79, Z]);
    }
    // Dampfrohr auf der Westseite
    ink(s, cu, 0.04, "metal").tube([[-0.225, 0, 0.05], [-0.225, 0.24, 0.05], [-0.2, 0.27, 0.05]], 0.014, rich ? 7 : 5, { cap: false }).tube([[0.225, 0, 0.02], [0.225, 0.3, 0.02], [0.2, 0.33, 0.02]], 0.014, rich ? 7 : 5, { cap: false });
    fein(s, () => (ink(s, "#d8a54a", 0, "chrome"), [0.08, 0.17].forEach((y) => (s.cyl(-0.225, y, 0.05, 0.0175, 0.007, 7), s.cyl(0.225, y + 0.03, 0.02, 0.0175, 0.007, 7)))));
    return s.pop();
  };
  /** Schlitten mit Säcken. */
  const sledge = (s, x, z, a = 0) =>
    lay(s, x, z, a, "schlitten", (q) => {
      ink(q, "#8a4a34", 0.05, "wood");
      for (const g of [-1, 1]) q.tube([[-0.05, 0.004, g * 0.018], [0.04, 0.004, g * 0.018], [0.058, 0.012, g * 0.018], [0.06, 0.03, g * 0.018]], 0.0024, 4, { cap: false }), beam(q, [-0.035, 0.004, g * 0.018], [-0.035, 0.022, g * 0.016], 0.002, 3), beam(q, [0.03, 0.004, g * 0.018], [0.03, 0.022, g * 0.016], 0.002, 3);
      ink(q, "#a07a50", 0.06, "wood").box(0, 0.022, 0, 0.1, 0.004, 0.044);
      ink(q, "#b9a27a", 0.05, "canvas").ball(-0.02, 0.038, 0, 0.02, rich ? 7 : 5, { sy: 0.7, sx: 1.2 }).ball(0.018, 0.036, 0.004, 0.017, rich ? 7 : 5, { sy: 0.7 });
    });
  /** Amboss auf Klotz. */
  const anvil = (s, x, z, a = 0) =>
    lay(s, x, z, a, "amboss", (q) => {
      ink(q, "#5a412c", 0.05, "bark").cyl(0, 0, 0, 0.022, 0.028, 7, { r2: 0.02 });
      ink(q, "#55585a", 0.03, "metal").box(0, 0.028, 0, 0.026, 0.008, 0.018).box(0, 0.036, 0, 0.012, 0.01, 0.01).box(0.002, 0.046, 0, 0.038, 0.011, 0.016).cyl(0.021, 0.0525, 0, 0.0055, 0.022, 6, { ax: "x", r2: 0.001 });
      if (rich) ink(q, "#7a5a3c", 0, "wood"), beam(q, [-0.012, 0.059, 0.006], [0.02, 0.0595, -0.012], 0.0018, 4), ink(q, "#3f4143", 0, "metal").box(0.021, 0.056, -0.0125, 0.008, 0.008, 0.014);
    });
  // ---------- Städte ----------
  // Je Landschaft vier Orte: Altstadt mit Turm, Häuserzeile am Steg, große Häuser um einen Hof, Markt mit Wasserturm.
  const PLATZ = [
    [[-0.66, -0.1], [-0.68, -0.44], [-0.36, -0.78], [0.34, -0.8], [0.66, -0.52], [0.66, -0.1], [0.36, 0.1], [-0.34, 0.12]],
    [[-0.66, -0.16], [-0.66, -0.46], [-0.34, -0.8], [0.34, -0.8], [0.66, -0.46], [0.66, -0.16]],
    [[-0.62, -0.08], [-0.66, -0.46], [-0.3, -0.8], [0.3, -0.8], [0.66, -0.46], [0.64, -0.08], [0.2, 0.08], [-0.2, 0.08]],
    [[-0.64, -0.1], [-0.66, -0.46], [-0.24, -0.82], [0.24, -0.82], [0.66, -0.46], [0.64, -0.1], [0.24, 0.1], [-0.24, 0.1]],
  ];
  const CITY = {
    temperate: [
      (s, b) => {
        s.at([-0.03, 0, -0.58], () => steeple.temperate(s, b));
        row(s, b, [
          [-0.48, -0.3, 0.23, 0.25, 2, { art: "tim", roof: 0.62, ch: 1, gem: 1, a: 0.04, skip: [1, 2] }],
          [-0.245, -0.345, 0.165, 0.24, 3, { art: "back", c: "#9a6e54", door: 0, skip: [1, 3] }],
          [-0.345, -0.62, 0.26, 0.15, 2, { ew: 1, art: "putz", c: "#dfc994", door: 0, ch: 2 }],
          [0.26, -0.3, 0.2, 0.15, 1, { ew: 1, art: "putz", c: "#d9a78c", shop: 1, gem: 1, skip: [2], kw: 0 }],
          [0.525, -0.33, 0.215, 0.24, 2, { art: "tim", roof: 0.6, c: "#e8d2a2", ch: 2, a: -0.05, skip: [2, 3] }],
          [0.51, -0.555, 0.15, 0.11, 1, { ew: 1, art: "tim", door: 0, skip: [2] }],
        ]);
        tree(s, 0.1, -0.36, 0.33, "linde", b.leaf);
        lantern(s, -0.12, -0.17), lantern(s, 0.4, -0.16), bunting(s, [-0.37, 0.3, -0.19], [-0.16, 0.33, -0.24]);
        bench(s, 0.1, -0.28, 0), cart(s, -0.1, -0.24, 0.5), barrel(s, 0.38, -0.21), barrel(s, 0.41, -0.235), crate(s, 0.15, -0.21, 0.045);
        well(s, -0.74, 0.4, 0.4, b), tree(s, -0.78, 0.2, 0.26, "obst", "#5d7a3c"), sacks(s, -0.68, 0.52, 0.5);
        tree(s, 0.77, 0.3, 0.34, "linde", "#567538"), pales(s, [[0.66, 0.2], [0.66, 0.54], [0.8, 0.54]]), tree(s, 0.72, 0.47, 0.075, "busch", "#54783a");
      },
      (s, b) => {
        row(s, b, [
          [-0.515, -0.345, 0.178, 0.27, 2, { art: "tim", roof: 0.62, c: "#e9dcc0", skip: [1], ch: 1 }],
          [-0.33, -0.37, 0.172, 0.27, 3, { art: "back", c: "#a07c5c", skip: [1, 3] }],
          [-0.147, -0.345, 0.176, 0.27, 3, { art: "putz", c: "#d9b46a", roof: 0.56, kw: 0, r: 0.12, skip: [1, 3], shop: 1 }],
          [0.047, -0.37, 0.19, 0.27, 2, { art: "back", c: "#855c4a", skip: [1, 3], ch: 2 }],
          [0.245, -0.345, 0.186, 0.27, 3, { art: "tim", c: "#e6d3b6", skip: [3], shop: 1 }],
          [0.475, -0.365, 0.2, 0.28, 3, { art: "back", c: "#a8805e", roof: 0.6, ch: 2 }],
          [-0.02, -0.68, 0.52, 0.18, 2, { ew: 1, art: "putz", c: "#cfc3a4", door: 2, skip: [0], ch: 1, gem: 2 }],
        ]);
        deck(s, -0.6, 0.6, -0.185, 0.0, b.wood);
        skiff(s, -0.75, 0.42, 1.3, "#4f7a6a"), derrick(s, 0.76, 0.4, 2.05), crate(s, 0.7, 0.3, 0.055), crate(s, 0.69, 0.27, 0.045, "#8a6a42", 0.046), sacks(s, 0.72, 0.53, 1);
        barrel(s, -0.62, 0.52), barrel(s, -0.66, 0.55), barrel(s, 0.33, -0.158, "#7d5638", 0.02), barrel(s, 0.37, -0.155, "#6d4a30", 0.02), crate(s, -0.24, -0.15, 0.045, "#a07f4e", 0.02);
        lantern(s, 0.6, -0.14, 0.2), tree(s, 0.62, -0.62, 0.32, "linde", b.leaf), tree(s, -0.55, -0.62, 0.28, "obst", "#5a7a3a");
        linen(s, [-0.43, 0.2, -0.56], [-0.3, 0.21, -0.6]);
      },
      (s, b) => {
        // Grandhotel mit Eckturm, links Mietshaus aus Backstein, rechts Bürgerhaus mit Erker
        grand(s, b, -0.01, -0.62, 0.4, 0.21, 4);
        row(s, b, [
          [-0.47, -0.36, 0.25, 0.26, 3, { art: "back", c: "#9a7054", roof: 0.6, ch: 1, shop: 1, skip: [2] }],
          [0.47, -0.36, 0.25, 0.26, 3, { art: "putz", c: "#d6b77c", roof: 0.56, ch: 2, gem: 1, r: 0.13, skip: [2] }],
          [0.12, -0.27, 0.2, 0.12, 1, { ew: 1, art: "putz", c: "#c9a08a", shop: 1, skip: [2], kw: 0 }],
        ]);
        wall(s, -0.47, -0.36, 0.25, 0.26, 0, () => [0.158, 0.288].forEach((y) => balcony(s, 0, y + 0.0, 0.1)));
        wall(s, 0.47, -0.36, 0.25, 0.26, 0, () => bay(s, b, 0, 0.15, 0.09, 2, "#d6b77c", 0.56));
        car(s, -0.72, 0.43, 1.5, "#b98a3f"), poster(s, -0.22, -0.2), tree(s, -0.13, -0.33, 0.28, "obst", b.leaf);
        lantern(s, -0.29, -0.15), lantern(s, 0.29, -0.14);
        tree(s, 0.76, 0.36, 0.32, "linde", "#567538"), bench(s, 0.68, 0.46, -1.57), tree(s, -0.7, -0.05, 0.27, "pappel", "#456534");
      },
      (s, b) => {
        tower(s, b, 0.0, -0.65), hall(s, b, -0.42, -0.34, 0.38, 0.26);
        row(s, b, [
          [-0.34, -0.61, 0.24, 0.13, 2, { ew: 1, art: "tim", door: 2, skip: [0], ch: 1 }],
          [0.34, -0.58, 0.28, 0.2, 2, { ew: 1, art: "putz", c: "#d9a78c", door: 0, ch: 2, gem: 1 }],
          [0.55, -0.34, 0.19, 0.22, 2, { art: "tim", roof: 0.62, c: "#e8d2a2", skip: [2] }],
        ]);
        stall(s, 0.02, -0.29, 0), stall(s, 0.27, -0.27, 0.08, 0.5), stall(s, 0.77, 0.4, -1.45, 0.6, 0.15), stall(s, -0.77, 0.42, 1.5, 0.52, 0.15);
        cart(s, -0.14, -0.18, 0.4, "#c98a3a"), barrel(s, 0.15, -0.32), sacks(s, 0.4, -0.2, 0.6), crate(s, 0.42, -0.26, 0.045), crate(s, -0.19, -0.24, 0.04);
        lantern(s, -0.18, -0.38), tree(s, 0.17, -0.46, 0.27, "obst", "#5a7a3a"), bunting(s, [-0.24, 0.28, -0.2], [0.46, 0.27, -0.24], 0.05), tree(s, 0.62, -0.61, 0.3, "linde", b.leaf);
        cart(s, 0.7, 0.2, 1.3, 0), sacks(s, -0.7, 0.24, 1);
      },
    ],
    desert: [
      (s, b) => {
        s.at([-0.13, 0, -0.62], () => steeple.desert(s, b));
        row(s, b, [
          [-0.5, -0.34, 0.24, 0.24, 2, { art: "zelt", roof: 0.6, door: 0, skip: [1, 2] }],
          [-0.42, -0.63, 0.2, 0.16, 2, { art: "turm", door: 0, skip: [1] }],
          [-0.27, -0.33, 0.17, 0.17, 1, { shop: 1, art: "zelt", skip: [1, 2, 3] }],
          [0.28, -0.29, 0.19, 0.16, 1, { shop: 1, art: "zelt", roof: 0.56 }],
          [0.52, -0.36, 0.23, 0.25, 2, { art: "kuppel", roof: 0.6, skip: [2, 3] }],
          [0.5, -0.6, 0.16, 0.13, 2, { art: "kammer", skip: [1, 2] }],
        ]);
        tree(s, -0.12, -0.37, 0.42, "palme", "#5f7f3c", "#a8753a"), tree(s, 0.14, -0.36, 0.34, "palme", "#6a883f", "#a8753a"), tree(s, 0.72, -0.1, 0.4, "palme", "#5f7f3c", "#a8753a");
        camel(s, 0.02, -0.21, 0.3), sail(s, [[-0.4, 0.2, -0.28], [-0.16, 0.24, -0.3], [-0.17, 0.2, -0.17], [-0.39, 0.17, -0.16]], 0.56, "#e6dcc4", 5);
        well(s, -0.74, 0.42, 0.4, b, 0.55), tree(s, -0.77, 0.22, 0.17, "kaktus", "#6f8a52", "#d07a6a"), tree(s, 0.76, 0.4, 0.38, "palme", "#66843e", "#a8753a"), camel(s, 0.72, 0.28, 1.9);
      },
      (s, b) => {
        row(s, b, [
          [-0.52, -0.345, 0.18, 0.26, 2, { art: "zelt", roof: 0.6, skip: [1] }],
          [-0.33, -0.37, 0.19, 0.28, 3, { art: "turm", skip: [1, 3] }],
          [-0.135, -0.345, 0.19, 0.26, 2, { art: "kuppel", roof: 0.56, skip: [1, 3], shop: 1 }],
          [0.06, -0.37, 0.19, 0.28, 3, { art: "kammer", skip: [1, 3] }],
          [0.255, -0.345, 0.19, 0.26, 2, { art: "zelt", roof: 0.62, skip: [1, 3], shop: 1 }],
          [0.47, -0.365, 0.22, 0.28, 3, { art: "kuppel", roof: 0.6, skip: [3] }],
          [-0.22, -0.67, 0.3, 0.18, 2, { art: "kammer", door: 2, skip: [0] }],
          [0.2, -0.67, 0.3, 0.18, 1, { art: "zelt", door: 2, skip: [0] }],
        ]);
        deck(s, -0.6, 0.6, -0.185, 0.0, b.wood);
        skiff(s, -0.75, 0.42, 1.3, "#7a5a3c"), sail(s, [[-0.42, 0.2, -0.24], [-0.24, 0.2, -0.24], [-0.24, 0.16, -0.16], [-0.42, 0.16, -0.16]], 0.56, "#e6dcc4", 5), derrick(s, 0.76, 0.4, 2.05, b.wood), pots(s, 0.68, 0.32), crate(s, 0.72, 0.27, 0.05), sacks(s, 0.7, 0.53, 1), pots(s, -0.63, 0.52);
        pots(s, 0.34, -0.14, 0.02), crate(s, -0.24, -0.15, 0.045, "#a07f4e", 0.02), tree(s, 0.62, -0.6, 0.4, "palme", "#5f7f3c", "#a8753a"), tree(s, -0.56, -0.6, 0.36, "palme", "#66843e", "#a8753a"), camel(s, 0.48, -0.16, 0.2), linen(s, [-0.42, 0.24, -0.58], [-0.3, 0.26, -0.6]);
      },
      (s, b) => {
        // Karawanserei: Arkadenhof mit hohem Tor
        khan(s, b, 0, -0.6);
        row(s, b, [
          [-0.49, -0.35, 0.23, 0.27, 3, { art: "kuppel", roof: 0.6, door: 0 }],
          [0.49, -0.35, 0.23, 0.27, 3, { art: "zelt", roof: 0.6 }],
          [0.24, -0.27, 0.17, 0.14, 1, { art: "zelt", roof: 0.56, shop: 1, skip: [1, 2] }],
        ]);
        wall(s, -0.49, -0.35, 0.23, 0.27, 0, () => balcony(s, 0, 0.29, 0.09, b.wood, "#d3b083"));
        camel(s, -0.2, -0.2, 0.4), camel(s, -0.08, -0.26, 2.6), pots(s, 0.08, -0.22), tree(s, -0.3, -0.24, 0.42, "palme", "#5f7f3c", "#a8753a");
        car(s, -0.76, 0.42, 1.5, "#cfc3a0"), tree(s, -0.72, 0.2, 0.17, "kaktus", "#6f8a52", "#d07a6a"), tree(s, 0.77, 0.38, 0.4, "palme", "#66843e", "#a8753a"), pots(s, 0.7, 0.52);
        sail(s, [[-0.37, 0.27, -0.24], [-0.02, 0.3, -0.42], [0.06, 0.2, -0.17], [-0.36, 0.2, -0.15]], 0.56, "#e6dcc4", 7, 0.03, 3);
      },
      (s, b) => {
        tower(s, b, 0.02, -0.65), hall(s, b, -0.42, -0.35, 0.4, 0.26);
        row(s, b, [
          [-0.33, -0.63, 0.25, 0.13, 2, { art: "kammer", door: 2, skip: [0] }],
          [0.34, -0.59, 0.26, 0.2, 2, { art: "kuppel" }],
          [0.55, -0.33, 0.19, 0.23, 2, { art: "zelt", roof: 0.62, skip: [2, 3] }],
        ]);
        stall(s, 0.02, -0.29, 0), stall(s, 0.27, -0.27, 0.08, 0.5), stall(s, 0.77, 0.4, -1.45, 0.6, 0.15), stall(s, -0.77, 0.42, 1.5, 0.52, 0.15);
        camel(s, -0.12, -0.18, 0.4), sacks(s, 0.4, -0.2, 0.6), pots(s, 0.43, -0.28), tree(s, 0.18, -0.45, 0.4, "palme", "#5f7f3c", "#a8753a"), tree(s, 0.66, -0.6, 0.38, "palme", "#66843e", "#a8753a");
        sail(s, [[0.13, 0.22, -0.4], [0.45, 0.24, -0.4], [0.45, 0.19, -0.2], [0.13, 0.17, -0.18]], 0.52, "#e6dcc4", 7), cart(s, 0.7, 0.2, 1.3, "#c98a3a");
      },
    ],
    arctic: [
      (s, b) => {
        s.at([-0.12, 0, -0.6], () => steeple.arctic(s, b));
        row(s, b, [
          [-0.5, -0.33, 0.22, 0.24, 2, { roof: 0.6, ch: 1, a: 0.04, c: "#7a4a38" }],
          [-0.39, -0.6, 0.21, 0.13, 1, { ew: 1, c: "#6a4a36", ch: 1 }],
          [0.28, -0.28, 0.2, 0.15, 1, { ew: 1, shop: 1, skip: [2], c: "#8a5a3c", gem: 1 }],
          [0.53, -0.34, 0.22, 0.24, 2, { roof: 0.62, ch: 2, a: -0.05, c: "#8a6a44" }],
          [0.5, -0.56, 0.15, 0.11, 1, { ew: 1, c: "#5d4a3d" }],
        ]);
        tree(s, 0.34, -0.79, 0.42, "tanne", "#3f5f4c", b.snow), tree(s, -0.64, -0.52, 0.36, "tanne", "#3a5846", b.snow), tree(s, -0.26, -0.38, 0.32, "tanne", "#456652", b.snow);
        logs(s, -0.33, -0.2, 0.1, 0, b.snow), lantern(s, -0.13, -0.2), lantern(s, 0.41, -0.15), sledge(s, 0.06, -0.21, 0.4);
        for (const [x, z, l, w, h, a] of [[-0.5, -0.19, 0.2, 0.08, 0.03, 0.1], [0.62, -0.2, 0.17, 0.09, 0.035, -0.2], [0.14, -0.38, 0.2, 0.09, 0.03, 0.3], [0.78, 0.18, 0.16, 0.12, 0.05, 1.2], [-0.8, 0.12, 0.14, 0.12, 0.05, 1.7]]) drift(s, x, z, l, w, h, a);
        snowman(s, 0.73, 0.44, -0.5), tree(s, 0.78, 0.3, 0.3, "tanne", "#3f5f4c", b.snow), tree(s, -0.78, 0.38, 0.36, "tanne", "#3a5846", b.snow), logs(s, -0.72, 0.52, 1.2, 0, b.snow), tree(s, -0.7, 0.24, 0.24, "tanne", "#456652", b.snow);
      },
      (s, b) => {
        row(s, b, [
          [-0.52, -0.345, 0.17, 0.27, 2, { roof: 0.62, c: "#8a3f32", skip: [1], ch: 1 }],
          [-0.335, -0.37, 0.172, 0.27, 3, { c: "#a07c44", skip: [1, 3] }],
          [-0.15, -0.345, 0.172, 0.27, 2, { c: "#c9bfa6", roof: 0.56, skip: [1, 3], shop: 1 }],
          [0.04, -0.37, 0.18, 0.27, 3, { c: "#7d4433", skip: [1, 3], ch: 2 }],
          [0.232, -0.345, 0.178, 0.27, 2, { c: "#5f6b62", skip: [3], shop: 1 }],
          [0.47, -0.365, 0.2, 0.28, 3, { c: "#a8763c", roof: 0.6, ch: 2 }],
          [0.02, -0.69, 0.4, 0.15, 1, { ew: 1, c: "#6a4a36", door: 2, skip: [0], ch: 1 }],
        ]);
        deck(s, -0.6, 0.6, -0.185, 0.0, b.wood);
        skiff(s, -0.75, 0.42, 1.3, "#7d4433"), derrick(s, 0.76, 0.4, 2.05, b.wood), logs(s, 0.71, 0.3, 0.2, 0, b.snow), barrel(s, 0.7, 0.53), barrel(s, -0.64, 0.53);
        barrel(s, 0.33, -0.158, "#7d5638", 0.02), crate(s, -0.24, -0.15, 0.045, "#a07f4e", 0.02), lantern(s, 0.6, -0.14), tree(s, 0.54, -0.58, 0.33, "tanne", "#3f5f4c", b.snow), tree(s, -0.5, -0.61, 0.38, "tanne", "#3a5846", b.snow);
        for (const [x, z, l, w, h, a] of [[-0.4, -0.025, 0.24, 0.05, 0.022, 0], [0.18, -0.02, 0.2, 0.045, 0.02, 0], [0.8, 0.22, 0.12, 0.12, 0.04, 1], [-0.8, 0.2, 0.14, 0.1, 0.04, 1.4]]) drift(s, x, z, l, w, h, a);
      },
      (s, b) => {
        lodge(s, b, 0, -0.62);
        row(s, b, [
          [-0.49, -0.35, 0.22, 0.26, 2, { roof: 0.6, ch: 1, c: "#7a4a38" }],
          [0.49, -0.35, 0.22, 0.26, 2, { roof: 0.58, ch: 2, c: "#8a6a44" }],
          [0.22, -0.27, 0.17, 0.12, 1, { ew: 1, shop: 1, c: "#5d6a62", skip: [2] }],
        ]);
        for (const g of [-1, 1]) wall(s, g * 0.49, -0.35, 0.22, 0.26, 0, () => balcony(s, 0, 0.162, 0.14, "#e6e2d6", "#7a5a3c"));
        car(s, -0.76, 0.42, 1.5, "#b98a3f"), car(s, -0.67, 0.44, 1.65, "#cfd3cf"), tree(s, -0.2, -0.3, 0.34, "tanne", "#3f5f4c", b.snow), tree(s, 0.76, 0.36, 0.4, "tanne", "#3a5846", b.snow), tree(s, 0.69, 0.47, 0.24, "tanne", "#456652", b.snow);
        lantern(s, -0.29, -0.15), lantern(s, 0.33, -0.14), logs(s, 0.04, -0.27, 0, 0, b.snow), snowman(s, -0.1, -0.24, 0.3), sledge(s, 0.66, 0.24, 1.2);
        for (const [x, z, l, w, h, a] of [[-0.33, -0.23, 0.14, 0.08, 0.03, 0.4], [0.64, -0.2, 0.15, 0.09, 0.035, 0], [0.78, 0.2, 0.16, 0.11, 0.05, 1.2], [-0.8, 0.14, 0.14, 0.12, 0.05, 1.7]]) drift(s, x, z, l, w, h, a);
      },
      (s, b) => {
        tower(s, b, 0.0, -0.62), hall(s, b, -0.42, -0.34, 0.38, 0.25);
        row(s, b, [
          [-0.34, -0.61, 0.23, 0.12, 1, { ew: 1, c: "#6a4a36", door: 2, skip: [0], ch: 1 }],
          [0.35, -0.565, 0.25, 0.18, 2, { ew: 1, c: "#a07c44", ch: 2 }],
          [0.55, -0.33, 0.19, 0.22, 2, { roof: 0.62, c: "#8a3f32", skip: [2] }],
        ]);
        stall(s, 0.02, -0.27, 0), stall(s, 0.27, -0.26, 0.08, 0.5), stall(s, 0.77, 0.4, -1.45, 0.6, 0.15), stall(s, -0.77, 0.42, 1.5, 0.52, 0.15);
        sledge(s, -0.13, -0.18, 0.4), barrel(s, 0.15, -0.3), sacks(s, 0.4, -0.2, 0.6), logs(s, 0.4, -0.38, 0.2, 0, b.snow), tree(s, 0.17, -0.44, 0.32, "tanne", "#3f5f4c", b.snow), tree(s, 0.64, -0.6, 0.4, "tanne", "#3a5846", b.snow), brazier(s, -0.17, -0.31);
        lantern(s, -0.18, -0.4), snowman(s, 0.7, 0.2, -0.4);
        for (const [x, z, l, w, h, a] of [[-0.6, -0.17, 0.12, 0.07, 0.025, 0.4], [0.16, -0.62, 0.15, 0.09, 0.035, 0], [0.8, 0.2, 0.12, 0.11, 0.04, 1.2], [-0.8, 0.2, 0.14, 0.1, 0.05, 1.7]]) drift(s, x, z, l, w, h, a);
      },
    ],
    tropic: [
      (s, b) => {
        s.at([-0.08, 0, -0.6], () => steeple.tropic(s, b));
        row(s, b, [
          [-0.49, -0.33, 0.23, 0.23, 2, { roof: 0.62, c: "#cf8f78", gem: 1 }],
          [-0.37, -0.61, 0.19, 0.13, 1, { art: "pfahl" }],
          [0.27, -0.27, 0.19, 0.15, 1, { art: "kolonial", shop: 1, c: "#dcc07c", skip: [2] }],
          [0.53, -0.33, 0.22, 0.23, 2, { roof: 0.6, c: "#8fb8a4" }],
          [0.49, -0.55, 0.13, 0.12, 1, { art: "pfahl" }],
        ]);
        tree(s, -0.23, -0.36, 0.44, "palme", "#4f8a3a", "#7a5634"), tree(s, 0.09, -0.36, 0.38, "palme", "#5a943e", "#7a5634"), tree(s, 0.38, -0.79, 0.46, "palme", "#4f8a3a", "#7a5634"), tree(s, 0.7, -0.13, 0.4, "palme", "#5a943e", "#7a5634");
        lantern(s, 0.41, -0.15), cart(s, -0.02, -0.21, 0.4, "#d2a83e"), barrel(s, 0.15, -0.21), tree(s, -0.33, -0.2, 0.07, "busch", "#4f8a3a"), tree(s, 0.15, -0.43, 0.08, "busch", "#c9567a");
        well(s, -0.74, 0.42, 0.4, b, "#8d7a54"), tree(s, -0.77, 0.22, 0.4, "palme", "#4f8a3a", "#7a5634"), tree(s, -0.7, 0.29, 0.075, "busch", "#d07a4a"), skiff(s, 0.74, 0.43, 1.2, "#2f7d80"), tree(s, 0.79, 0.2, 0.42, "palme", "#5a943e", "#7a5634");
      },
      (s, b) => {
        row(s, b, [
          [-0.52, -0.34, 0.172, 0.24, 2, { roof: 0.62, c: "#cf8f78", skip: [1] }],
          [-0.335, -0.36, 0.176, 0.25, 3, { c: "#dcc07c", skip: [1, 3], art: "kolonial" }],
          [-0.147, -0.34, 0.176, 0.24, 2, { roof: 0.56, c: "#6fa89c", skip: [1, 3], shop: 1 }],
          [0.045, -0.36, 0.184, 0.25, 3, { c: "#efe8d8", skip: [1, 3] }],
          [0.24, -0.34, 0.184, 0.24, 2, { c: "#c98a9a", skip: [3], shop: 1, art: "kolonial" }],
          [0.475, -0.36, 0.2, 0.25, 3, { roof: 0.6, c: "#9cc0ae" }],
          [-0.2, -0.655, 0.24, 0.15, 1, { art: "pfahl", door: 2 }],
          [0.17, -0.67, 0.19, 0.14, 1, { art: "pfahl", door: 2 }],
        ]);
        deck(s, -0.6, 0.6, -0.195, 0.0, b.wood);
        skiff(s, -0.75, 0.4, 1.3, "#c98a3a"), skiff(s, -0.64, 0.47, 1.45, "#2f7d80"), derrick(s, 0.76, 0.4, 2.05, b.wood), crate(s, 0.69, 0.3, 0.055), sacks(s, 0.72, 0.53, 1), barrel(s, 0.74, 0.27);
        barrel(s, 0.33, -0.15, "#7d5638", 0.02), crate(s, -0.24, -0.15, 0.045, "#a07f4e", 0.02), tree(s, 0.6, -0.62, 0.46, "palme", "#4f8a3a", "#7a5634"), tree(s, -0.52, -0.64, 0.44, "palme", "#5a943e", "#7a5634"), tree(s, 0.38, -0.66, 0.4, "palme", "#4f8a3a", "#7a5634"), linen(s, [-0.07, 0.16, -0.62], [0.07, 0.17, -0.64]);
      },
      (s, b) => {
        // Strandhotel mit umlaufenden Veranden
        villa(s, b, 0, -0.61);
        row(s, b, [
          [-0.49, -0.34, 0.22, 0.24, 2, { roof: 0.6, c: "#dcc07c" }],
          [0.49, -0.34, 0.22, 0.24, 2, { roof: 0.58, c: "#cf8f78", gem: 1 }],
          [0.23, -0.26, 0.17, 0.13, 1, { art: "kolonial", shop: 1, c: "#8fb8a4", skip: [2] }],
        ]);
        car(s, -0.76, 0.42, 1.5, "#d9cfae"), car(s, -0.67, 0.44, 1.6, "#6fa89c"), tree(s, -0.27, -0.28, 0.44, "palme", "#4f8a3a", "#7a5634"), tree(s, 0.77, 0.36, 0.46, "palme", "#5a943e", "#7a5634"), tree(s, 0.7, 0.5, 0.075, "busch", "#c9567a"), tree(s, 0.72, 0.24, 0.07, "busch", "#4f8a3a");
        lantern(s, -0.29, -0.15), lantern(s, 0.35, -0.15), poster(s, -0.17, -0.22), bench(s, -0.05, -0.24, 0), tree(s, -0.6, -0.6, 0.44, "palme", "#4f8a3a", "#7a5634"), tree(s, 0.6, -0.6, 0.46, "palme", "#5a943e", "#7a5634");
      },
      (s, b) => {
        tower(s, b, 0.0, -0.62), hall(s, b, -0.42, -0.34, 0.38, 0.25);
        row(s, b, [
          [-0.32, -0.6, 0.19, 0.11, 1, { art: "pfahl", door: 2 }],
          [0.35, -0.56, 0.23, 0.18, 2, { c: "#cf9f98", art: "kolonial" }],
          [0.55, -0.32, 0.19, 0.21, 2, { roof: 0.62, c: "#dcc07c", skip: [2] }],
        ]);
        stall(s, 0.02, -0.27, 0), stall(s, 0.27, -0.26, 0.08, 0.5), stall(s, 0.77, 0.4, -1.45, 0.6, 0.15), stall(s, -0.77, 0.42, 1.5, 0.52, 0.15);
        cart(s, -0.13, -0.18, 0.4, "#d2a83e"), barrel(s, 0.15, -0.31), sacks(s, 0.4, -0.2, 0.6), tree(s, 0.17, -0.45, 0.42, "palme", "#4f8a3a", "#7a5634"), tree(s, 0.66, -0.6, 0.46, "palme", "#5a943e", "#7a5634"), tree(s, -0.16, -0.4, 0.075, "busch", "#c9567a"), tree(s, -0.68, -0.05, 0.42, "palme", "#4f8a3a", "#7a5634");
        bunting(s, [-0.24, 0.28, -0.2], [0.46, 0.27, -0.24], 0.05), pots(s, 0.7, 0.22), crate(s, -0.7, 0.24, 0.05);
      },
    ],
    volcanic: [
      (s, b) => {
        s.at([-0.08, 0, -0.6], () => steeple.volcanic(s, b));
        row(s, b, [
          [-0.49, -0.33, 0.23, 0.24, 2, { roof: 0.6, ch: 1 }],
          [-0.4, -0.62, 0.2, 0.14, 2, { ch: 1, skip: [0] }],
          [0.27, -0.28, 0.19, 0.15, 1, { shop: 1, skip: [2], c: "#565054" }],
          [0.53, -0.34, 0.22, 0.24, 2, { roof: 0.62, ch: 2, gem: 1 }],
          [0.51, -0.58, 0.15, 0.13, 1, { ch: 2 }],
        ]);
        embers(s, [[-0.3, -0.13], [0.12, -0.13], [0.2, -0.05]]), brazier(s, -0.23, -0.21), brazier(s, 0.13, -0.24), lantern(s, 0.4, -0.15), anvil(s, 0.02, -0.24, 0.4);
        tree(s, 0.12, -0.37, 0.32, "kahl", "#8a5a3a"), tree(s, -0.28, -0.38, 0.3, "kahl", "#7a4a34"), tree(s, 0.36, -0.7, 0.32, "kahl", "#8a5a3a");
        well(s, -0.74, 0.42, 0.4, b, "#7f5239"), tree(s, -0.77, 0.22, 0.34, "kahl", "#7a4a34"), cart(s, 0.73, 0.44, 1.2, "#2b2928"), tree(s, 0.78, 0.24, 0.36, "kahl", "#8a5a3a"), brazier(s, 0.67, 0.27), barrel(s, 0.68, 0.55);
      },
      (s, b) => {
        row(s, b, [
          [-0.52, -0.345, 0.18, 0.26, 2, { roof: 0.62, skip: [1], ch: 1 }],
          [-0.333, -0.365, 0.178, 0.27, 3, { skip: [1, 3], c: "#565054" }],
          [-0.147, -0.345, 0.178, 0.26, 2, { roof: 0.56, skip: [1, 3], shop: 1 }],
          [0.045, -0.365, 0.186, 0.27, 3, { skip: [1, 3], ch: 2 }],
          [0.24, -0.345, 0.184, 0.26, 2, { skip: [3], shop: 1, c: "#565054" }],
          [0.475, -0.365, 0.2, 0.27, 3, { roof: 0.6, ch: 2 }],
          [0, -0.69, 0.46, 0.17, 1, { door: 2, skip: [0], ch: 1 }],
        ]);
        deck(s, -0.6, 0.6, -0.185, 0.0, "#54463e");
        skiff(s, -0.75, 0.42, 1.3, "#7f5239"), derrick(s, 0.76, 0.4, 2.05, "#4a3830"), crate(s, 0.7, 0.3, 0.055, "#7a5a40"), crate(s, 0.7, 0.25, 0.045, "#7a5a40"), barrel(s, 0.72, 0.53, "#3f4042"), barrel(s, -0.62, 0.52, "#3f4042"), barrel(s, -0.66, 0.55, "#7f5239");
        barrel(s, 0.33, -0.158, "#3f4042", 0.02), crate(s, -0.24, -0.15, 0.045, "#7a5a40", 0.02), brazier(s, 0.62, -0.13), brazier(s, -0.64, -0.13), tree(s, 0.62, -0.62, 0.36, "kahl", "#8a5a3a"), tree(s, -0.56, -0.62, 0.34, "kahl", "#7a4a34");
      },
      (s, b) => {
        works(s, b, 0, -0.62);
        row(s, b, [
          [-0.49, -0.35, 0.22, 0.26, 3, { roof: 0.58, ch: 1, r: 0.12 }],
          [0.49, -0.35, 0.22, 0.26, 3, { roof: 0.56, ch: 2, r: 0.12, c: "#565054" }],
          [0.23, -0.27, 0.17, 0.13, 1, { shop: 1, skip: [2] }],
        ]);
        for (const g of [-1, 1]) wall(s, g * 0.49, -0.35, 0.22, 0.26, 0, () => balcony(s, 0, 0.292, 0.13, "#2c2a2b", "#6d6864"));
        embers(s, [[-0.2, -0.36], [-0.2, -0.16], [-0.02, -0.08]]), brazier(s, -0.3, -0.18), brazier(s, 0.35, -0.16), anvil(s, 0.03, -0.24, 0.4);
        car(s, -0.76, 0.42, 1.5, "#7f5239"), car(s, -0.67, 0.44, 1.6, "#6f7472"), tree(s, 0.77, 0.36, 0.36, "kahl", "#8a5a3a"), cart(s, 0.7, 0.44, 1.4, "#2b2928"), tree(s, -0.6, -0.61, 0.34, "kahl", "#7a4a34"), brazier(s, 0.67, 0.27);
      },
      (s, b) => {
        tower(s, b, 0.0, -0.62), hall(s, b, -0.42, -0.34, 0.38, 0.25);
        row(s, b, [
          [-0.35, -0.62, 0.24, 0.13, 1, { door: 2, skip: [0], ch: 1 }],
          [0.36, -0.59, 0.26, 0.2, 2, { ch: 2, gem: 1 }],
          [0.55, -0.33, 0.19, 0.22, 2, { roof: 0.62, skip: [2], c: "#565054" }],
        ]);
        stall(s, 0.02, -0.27, 0), stall(s, 0.27, -0.26, 0.08, 0.5), stall(s, 0.77, 0.4, -1.45, 0.6, 0.15), stall(s, -0.77, 0.42, 1.5, 0.52, 0.15);
        cart(s, -0.13, -0.18, 0.4, "#2b2928"), barrel(s, 0.15, -0.31, "#3f4042"), sacks(s, 0.4, -0.2, 0.6, 3, "#8a7a64"), brazier(s, -0.17, -0.34), brazier(s, 0.42, -0.38), tree(s, 0.18, -0.45, 0.32, "kahl", "#8a5a3a"), tree(s, 0.66, -0.6, 0.36, "kahl", "#7a4a34"), anvil(s, 0.7, 0.2, 1);
        embers(s, [[-0.18, -0.08], [0.2, -0.08]]);
      },
    ],
  };
  [0, 1, 2, 3].forEach((i) => {
    DEF["city" + i] = (s, id) => {
      const b = biomeOf(id);
      plaza(s, b, PLATZ[i]);
      CITY[id][i](s, b);
      return hoist(s, -0.64, -0.12, [0.95, 0.95, 1, 0.95][i]);
    };
  });
  // ---------- Werke ----------
  const CONC = "#9c978b",
    HAZ = "#c2952f",
    STEEL = "#7d8588",
    PITCH = "#2b2a29",
    IRON = "#5d6568",
    GOLD = "#d8a54a",
    FRAME = "#6b7672";
  /** Zweckbauten je Landschaft: Wandfarbe, Werkstoff, Zierfarbe. */
  const SHED = {
    temperate: ["#8f5a44", "brick", "#d8cbb0"],
    tropic: ["#b9925f", "wood", "#efe6d0"],
    desert: ["#cda77b", "plaster", "#efe0c0"],
    arctic: ["#7d473b", "wood", "#e9e6dc"],
    volcanic: ["#514d50", "stone", "#a8937a"],
  };
  /** Fabrikfenster: kleine Felder in Eisenrahmen. */
  const PANE = { nx: 4, ny: 4, fm: "metal", lit: 0.9, k: 0.85, f: 0.0035 };
  /** Baum oder Strauch, wie er in die Landschaft passt; k wählt die Art. */
  const flora = (s, b, x, z, h, k = 0) => {
    const [art, c, c2] = {
      temperate: [["linde", "pappel", "busch"][k], b.leaf],
      tropic: [k > 1 ? "busch" : "palme", "#4c7a35"],
      desert: [["palme", "kaktus", "busch"][k], "#6f7d42", "#d9845a"],
      arctic: ["tanne", "#3f5f4c", b.snow],
      volcanic: ["kahl", "#8a5a3a"],
    }[b.id];
    return tree(s, x, z, h, art, c, c2);
  };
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
  /** Achtkantiger Körper aus Ringen [[Radius, Höhe], …] um die Mitte; top: oben geschlossen. */
  const oct = (s, R, top = 0, n = 8) => {
    const P = (r, y, i) => [Math.cos((i / n) * TAU) * r, y, Math.sin((i / n) * TAU) * r];
    for (let j = 1; j < R.length; j++)
      for (let i = 0; i < n; i++) {
        const [[r0, y0], [r1, y1]] = [R[j - 1], R[j]],
          a = ((i + 0.5) / n) * TAU;
        s.plate([P(r0, y0, i), P(r0, y0, i + 1), P(r1, y1, i + 1), P(r1, y1, i)], [Math.cos(a) * (y1 - y0), r0 - r1, Math.sin(a) * (y1 - y0)]);
      }
    const [r, y] = R[R.length - 1];
    return top ? s.plate(Array.from({ length: n }, (_, i) => P(r, y, i)), [0, 1, 0]) : s;
  };
  /** Warnstreifen im Wandsystem. */
  const hazard = (s, x, y, w, h, z = 0.008) => {
    const n = Math.max(2, Math.round(w / h / 1.7)),
      e = w / n;
    ink(s, HAZ), quad(s, x, y, w, h, z), ink(s, PITCH);
    return s.rep(n, (i) => {
      const a = x - w / 2 + (i + 0.1) * e;
      s.plate([[a, y, z + 0.002], [a + e * 0.45, y, z + 0.002], [a + e * 0.85, y + h, z + 0.002], [a + e * 0.4, y + h, z + 0.002]], [0, 0, 1]);
    });
  };
  /** Betonhof aus Platten: P im Uhrzeigersinn, Fugen erst in der Nähe. */
  const yard = (s, P, c = "#8f8a7d", y = 0.012) => {
    ink(s, c, 0.03, "concrete").ext(P, -0.05, y, { bev: 0.006 });
    const cut = (k, v) =>
      P.flatMap((p, i) => {
        const q = P[(i + 1) % P.length];
        return (p[k] - v) * (q[k] - v) < 0 ? [p[1 - k] + ((q[1 - k] - p[1 - k]) * (v - p[k])) / (q[k] - p[k])] : [];
      }).sort((a, b) => a - b);
    return fein(s, () => {
      ink(s, mix(c, "#2a2622", 0.5), 0.03);
      for (const k of [0, 1])
        for (let v = -0.77; v < 0.85; v += 0.155) {
          const [a, e] = cut(k, v);
          if (e - a > 0.05) k ? quadTop(s, (a + e) / 2, y + 0.0008, v, e - a - 0.012, 0.0035) : quadTop(s, v, y + 0.0008, (a + e) / 2, 0.0035, e - a - 0.012);
        }
    });
  };
  /** Schiebetor in der Öffnung o, halb offen: zwei Flügel in Farbe leaf auf der Laufschiene, drinnen brennt Licht. c, m: Wand. */
  const gate = (s, o, leaf, c, m) => {
    stick(s, o.x, o.y, `tor${o.w.toFixed(3)}|${o.h.toFixed(3)}`, (q) => {
      const { w, h } = o,
        t = rich ? 0.024 : -0.0015;
      if (rich) slot(q, 2), reveal(q, w, h, t);
      ink(q, "#241f1b"), quad(q, 0, 0, w, h, -t);
      slot(q, 1), quad(q, 0, h * 0.5, w * 0.94, h * 0.4, 0.001 - t);
      ink(q, "#3c4143", 0, "metal"), (rich ? bar : quad)(q, 0, h + 0.006, w * 1.54, 0.008, 0.014);
      for (const g of [-1, 1]) {
        const x = g * w * 0.5;
        for (let i = 0; i < 4; i++) (rich || !i) && (slot(q, 0, rich ? 0.9 + (i % 2) * 0.16 : 1), quad(q, x + (rich ? ((i + 0.5) / 4 - 0.5) * w * 0.5 : 0), 0.004, (w * 0.5) / (rich ? 4 : 1) - 0.0012, h, 0.0095));
        if (rich) {
          slot(q, 0, 0.72), q.plate([[x - w * 0.25, 0.004, 0], [x - w * 0.25, h, 0], [x - w * 0.25, h, 0.0095], [x - w * 0.25, 0.004, 0.0095]], [-1, 0, 0]).plate([[x + w * 0.25, 0.004, 0], [x + w * 0.25, h, 0], [x + w * 0.25, h, 0.0095], [x + w * 0.25, 0.004, 0.0095]], [1, 0, 0]);
          for (const v of [0.024, h * 0.52, h - 0.008]) stab(q, x, v, w * 0.5, 0.008, 0.004, 0.0095);
          brace(q, x - g * w * 0.23, 0.03, x + g * w * 0.23, h * 0.52, 0.007, 0.0125);
        }
        hazard(q, x, 0.004, w * 0.5, 0.018, 0.0105);
      }
    }, [tone(s, leaf, 0.04, typeof leaf == "number" ? undefined : "tin"), glow(s, 0.75, 1), tone(s, c, 0, m)]);
    sconce(s, o.x, o.y + o.h + 0.02);
  };
  /** Schornstein aus Mauerwerk mit zwei Ringen in Spielerfarbe, Eisenbändern, Steigleiter und rußiger Krone. */
  const stack = (s, x, z, r, h, c, m = "brick") => {
    const N = rich ? 8 : 9, // ab acht Ecken rundet Shape.fine
      R = (t) => r * (1 - 0.36 * t);
    ink(s, CONC, 0.03, "concrete").box(x, -0.05, z, r * 2.9, 0.12, r * 2.9, { top: [0.9, 0.9] });
    for (const [a, e, k] of [[0.02, 0.6, c], [0.6, 0.68, 0.62], [0.68, 0.76, c], [0.76, 0.84, 0.62], [0.84, 0.94, mix(c, "#2a2220", 0.45)]])
      ink(s, k, 0.03, typeof k == "number" ? undefined : m).cyl(x, h * a, z, R(a), h * (e - a), N, { r2: R(e), cap: false });
    ink(s, mix(c, "#1d1a19", 0.68), 0.03, m).cyl(x, h * 0.94, z, R(0.94), h * 0.022, N, { r2: R(1) * 1.26, cap: false }).cyl(x, h * 0.962, z, R(1) * 1.26, h * 0.038, N, { r2: R(1) * 1.2, cap: false });
    ink(s, "#0f0d0c").cyl(x, h * 0.985, z, R(1) * 1.21, 0.0005, N);
    fein(s, () => {
      ink(s, "#4a4644", 0.04, "metal");
      for (const t of [0.12, 0.24, 0.36, 0.48, 0.72, 0.89]) s.cyl(x, h * t, z, R(t) * 1.035, 0.008, 8, { cap: false });
      ladder(s, [x + 0.004, 0.07, z + R(0.07) + 0.006], [x + 0.004, h * 0.95, z + R(0.95) + 0.008], 0.018, "#55585a");
    });
    return (s.smoke ||= []).push([x, h + 0.02, z]);
  };
  /** Rohr entlang der Punkte P mit Flanschen. */
  const pipe = (s, P, r, c = "#8a5a3c", m = "metal") => {
    ink(s, c, 0.04, m).tube(P, r, rich ? 7 : 5, { cap: false });
    return fein(s, () => {
      ink(s, mix(c, "#2a2622", 0.35), 0.04, "metal");
      for (let i = 1; i < P.length; i++) {
        const [a, b] = [P[i - 1], P[i]],
          l = Math.hypot(...a.map((v, k) => b[k] - v));
        if (l < r * 5) continue;
        for (const t of [r * 1.6, l - r * 1.6]) s.tube([t - 0.004, t + 0.004].map((v) => a.map((p, k) => p + ((b[k] - p) * v) / l)), r * 1.35, 7);
      }
    });
  };
  /** Gleis entlang z bei x, von z0 (Norden) bis zum Prellbock bei z1. */
  const track = (s, x, z0, z1) => {
    const n = Math.round((z1 - z0) / 0.044);
    ink(s, "#6a6256", 0.04, "concrete").box(x, -0.04, (z0 + z1) / 2, 0.13, 0.05, z1 - z0, { top: [0.86, 1] });
    fein(s, () => s.rep(n, (i) => (ink(s, "#54402e", 0.16, "wood"), s.box(x, 0, z0 + ((i + 0.5) * (z1 - z0)) / n, 0.092, 0.0145, 0.018))));
    for (const g of [-1, 1]) ink(s, "#8f8a84", 0, "metal").box(x + g * 0.028, 0.01, (z0 + z1) / 2, 0.006, 0.013, z1 - z0);
    ink(s, "#8a3b2c", 0.04, "wood").box(x, 0.036, z1 - 0.012, 0.096, 0.02, 0.012);
    ink(s, "#3c4143", 0, "metal");
    for (const g of [-1, 1]) beam(s, [x + g * 0.03, 0, z1 - 0.012], [x + g * 0.03, 0.058, z1 - 0.014], 0.005), beam(s, [x + g * 0.03, 0, z1 - 0.06], [x + g * 0.03, 0.05, z1 - 0.018], 0.004, 3);
    return s;
  };
  /** Offener Güterwagen mit Ladung, längs x. */
  const wagon = (s, x, z, a, c = "#6d4436", load = "#26241f", y = 0.022) =>
    lay(s, x, z, a, "wagon", (q) => {
      ink(q, "#2f2d2b", 0, "metal").box(0, 0.014, 0, 0.206, 0.009, 0.05);
      for (const u of [-0.07, 0.07]) for (const g of [-1, 1]) q.cyl(u, 0.012, g * 0.028 - 0.003, 0.013, 0.006, rich ? 7 : 5, { ax: "z" });
      slot(q, 0), tub(q, 0, 0.022, 0, 0.196, 0.044, 0.082, 0.005, 0.02, "#2b2826");
      if (rich) {
        slot(q, 0, 0.75);
        walls(q, 0, 0, 0.196, 0.082, (W, i) => { for (const u of i % 2 ? [-0.036, 0.036] : [-0.094, -0.048, 0, 0.048, 0.094]) bar(q, u, 0.022, 0.006, 0.045, 0.0035); });
        ink(q, "#3a3836", 0, "metal");
        for (const g of [-1, 1]) for (const v of [-1, 1]) q.cyl(g > 0 ? 0.1 : -0.113, 0.019, v * 0.026, 0.0045, 0.013, 5, { ax: "x" });
      }
      slot(q, 1).ball(0, 0.052, 0, 0.094, 7, { sy: 0.32, sz: 0.4, rough: 0.16 });
    }, [tone(s, c, 0.05, "wood"), tone(s, load, 0.05, "stone")], y);
  /** Halde: Kohle, Erz, Schutt; r breit. */
  const heap = (s, x, z, r, c = "#26241f", k = 1) =>
    lay(s, x, z, s.rnd() * 6, "halde", (q) => {
      slot(q, 0).ball(0, -0.05, 0, 1, rich ? 9 : 7, { sy: 0.66, rough: 0.2 });
      if (rich) for (const [u, v, w] of [[0.9, 0.5, 0.16], [-0.8, 0.7, 0.12], [0.3, -1.02, 0.14], [1.1, -0.3, 0.1], [-1.05, -0.2, 0.13]]) q.ball(u, 0.03, v, w, 4, { rough: 0.3 });
    }, [tone(s, c, 0.05, "stone")], 0, [r, r * k, r]);
  /** Ölfass. */
  const drum = (s, x, z, c = "#4f6b74", y = 0) =>
    lay(s, x, z, s.rnd() * 6, "oelfass", (q) => {
      slot(q, 0).cyl(0, 0, 0, 0.0205, 0.056, rich ? 7 : 6, { cap: false });
      slot(q, 0, 0.8), quadTop(q, 0, 0.0535, 0, 0.029, 0.029);
      if (rich) slot(q, 0, 0.86), [0.001, 0.018, 0.036, 0.0515].forEach((v) => q.cyl(0, v, 0, 0.0222, 0.0045, 7, { cap: false }));
    }, [tone(s, c, 0.08, "tin")], y);
  /** Lastwagen mit Plane, Haube nach +x; c Fahrerhaus (Zahl: Spielerfarbe), p Plane. */
  const lorry = (s, x, z, a, c = "#6d7352", p = "#8d8261", y = 0) =>
    lay(s, x, z, a, "laster", (q) => {
      const v = rich ? { bev: 0.003 } : {};
      ink(q, "#2b2a29", 0, "dark").box(0, 0.016, 0, 0.15, 0.009, 0.034);
      slot(q, 0).side([[0.012, 0.022], [0.078, 0.022], [0.08, 0.037], [0.074, 0.045], [0.047, 0.049], [0.04, 0.073], [0.014, 0.074]], -0.021, 0.021, v);
      ink(q, "#1d2529", 0, "glass").plate([[0.0478, 0.05, -0.017], [0.0478, 0.05, 0.017], [0.0418, 0.07, 0.016], [0.0418, 0.07, -0.016]], [1, 0.3, 0]);
      for (const g of [-1, 1]) q.plate([[0.018, 0.05, g * 0.0214], [0.041, 0.05, g * 0.0214], [0.036, 0.068, g * 0.0214], [0.018, 0.068, g * 0.0214]], [0, 0, g]);
      ink(q, "#5a4632", 0, "wood").box(-0.034, 0.025, 0, 0.086, 0.008, 0.05);
      slot(q, 1), q.push().turn("y", Math.PI / 2).side([[-0.024, 0.033], [0.024, 0.033], [0.024, 0.058], [0.018, 0.074], [0, 0.08], [-0.018, 0.074], [-0.024, 0.058]], -0.007, 0.076, v), q.pop();
      ink(q, "#191919", 0, "dark");
      for (const g of [-1, 1]) for (const u of [-0.056, -0.028, 0.056]) q.cyl(u, 0.0145, g * 0.02 - 0.005, 0.0145, 0.01, rich ? 7 : 5, { ax: "z" });
      if (!rich) return;
      slot(q, 0, 0.86);
      for (const g of [-1, 1]) q.box(0.056, 0.028, g * 0.021, 0.036, 0.004, 0.012);
      ink(q, "#c9c4b4", 0, "chrome").box(0.082, 0.02, 0, 0.003, 0.005, 0.044);
      for (const g of [-1, 1]) q.ball(0.08, 0.036, g * 0.015, 0.0045, 5);
    }, [tone(s, c, 0.04, typeof c == "number" ? undefined : "matte"), tone(s, p, 0.05, "canvas")], y);
  /** Flutlichtmast mit zwei Strahlern, Blick in Richtung a. */
  const flood = (s, x, z, h = 0.46, a = 0) =>
    lay(s, x, z, a, "strahler" + h, (q) => {
      ink(q, "#4a5052", 0, "metal").tube([[0, 0, 0], [0, h, 0]], (t) => 0.0085 - t * 0.003, 4, { cap: false }).box(0, h - 0.006, 0, 0.1, 0.007, 0.007);
      for (const g of [-1, 1]) ink(q, "#3a4042", 0, "metal").box(g * 0.036, h, 0.004, 0.034, 0.026, 0.016), slot(q, 0), quad(q, g * 0.036, h + 0.003, 0.028, 0.02, 0.0125);
    }, [glow(s, 0.9, 1)]);

  // Fabrik: Halle mit Sheddach, Kontor, Kesselhaus mit zwei Schloten, Kranbahn mit halbfertigem Panzer, Werksgleis
  DEF.factory = (s, id) => {
    const b = biomeOf(id),
      [c, m, trim] = SHED[id],
      [X, Z, W, D, H, R, N] = [0.14, -0.43, 0.8, 0.46, 0.25, 0.14, 4],
      w = W / N;
    yard(s, [[-0.84, -0.07], [-0.84, -0.46], [-0.38, -0.79], [0.38, -0.79], [0.8, -0.5], [0.8, -0.07], [0.5, 0.03], [-0.5, 0.03]]);
    // Halle: Backstein zwischen Pfeilern, große Eisenfenster, Tor
    ink(s, b.stone, 0.05, "stone").box(X, -0.05, Z, W + 0.026, 0.078, D + 0.026);
    walls(s, X, Z, W, D, (B, i) => plain(i, () => {
      const g = i ? -1 : 1,
        A = (x) => ({ x, y: 0.072, w: 0.12, h: 0.142, pt: 0.28, m }),
        O = i == 0 ? [{ x: -0.3, y: 0.028, w: 0.13, h: 0.165, gate: 1 }, A(-0.1), A(0.1), A(0.3)] : i == 2 ? [-0.3, -0.1, 0.1, 0.3].map(A) : i == 3 ? [{ x: 0, y: 0.028, w: 0.2, h: 0.17, gate: 1 }] : [];
      ink(s, c, 0.04, m), pierce(s, B, 0.028, H, O);
      for (const o of O) o.gate ? gate(s, o, i ? "#6d5a48" : 0.55, c, m) : sash(s, o, c, FRAME, { ...PANE, sill: trim, ring: trim, t: 0.016 });
      ink(s, mix(c, trim, 0.18), 0.05, m);
      for (let k = 0; k <= (i % 2 ? 3 : N); k++) bar(s, Math.max(0.014 - B / 2, Math.min(B / 2 - 0.014, (k / (i % 2 ? 3 : N) - 0.5) * B)), 0.026, 0.028, H - 0.03, 0.013);
      ink(s, trim, 0.04, "stone"), stab(s, 0, H - 0.008, B + 0.026, 0.014, 0.018);
      if (i % 2) return;
      for (let k = 0; k < N; k++) {
        const a = g * (k * w - W / 2); // Fuß der Glasseite
        ink(s, c, 0.04, m).plate([[a, H, 0], [a + g * w, H, 0], [a, H + R, 0]], [0, 0, 1]);
        sash(s, { x: a + g * 0.06, y: H + 0.026, w: 0.044, h: 0.05, pt: 1 }, c, FRAME, { nx: 2, ny: 2, ring: trim, lit: 0.9, k: 0.9, fm: "metal", t: -0.003 });
      }
    }));
    s.rep(N, (k) => {
      const a = X - W / 2 + k * w,
        l = Math.hypot(w, R),
        [nx, ny] = [R / l, w / l],
        z0 = Z - D / 2 - 0.018,
        P = (t, q) => [a - 0.014 + (w + 0.016) * t + nx * q, H + R + 0.012 - (R + 0.008) * t + ny * q],
        B = 7;
      // Blechbahnen in Spielerfarbe mit Stehfalzen, Ortgang aus Zink
      ink(s, "#8d9696", 0.03, "metal").side([P(0, 0), P(1, 0), P(1, 0.012), P(0, 0.012)], z0, z0 + D + 0.036);
      for (let j = 0; j < B; j++) {
        const q = (t, z, v = 0.0134) => [...P(t, v), z0 + 0.008 + z * (D + 0.02)];
        ink(s, 0.56, 0.1).plate([q(0.015, j / B), q(0.985, j / B), q(0.985, (j + 1) / B), q(0.015, (j + 1) / B)], [nx, ny, 0]);
        if (j) fein(s, () => (ink(s, 0.42), s.plate([q(0.015, j / B - 0.006), q(0.985, j / B - 0.006), q(0.985, j / B, 0.02), q(0.015, j / B, 0.02)], [nx, ny, -1]).plate([q(0.015, j / B + 0.006), q(0.985, j / B + 0.006), q(0.985, j / B, 0.02), q(0.015, j / B, 0.02)], [nx, ny, 1])));
      }
      ink(s, "#8d9696", 0.03, "metal").box(a - 0.006, H + R + 0.006, Z, 0.022, 0.014, D + 0.036);
      // Glasband nach Westen
      wall(s, a + w / 2, Z, w, D, 3, () => {
        ink(s, FRAME, 0, "metal"), quad(s, 0, H, D, R, 0.0005);
        for (let j = 0; j < 5; j++) sash(s, { x: (j - 2) * D * 0.198, y: H + 0.024, w: D * 0.18, h: R - 0.042 }, FRAME, FRAME, { nx: 3, ny: 2, lit: 0.95, k: 0.8, fm: "metal", t: -0.003, f: 0.003 });
      });
      lay(s, a + w * 0.42, Z + (k % 2 ? 0.1 : -0.08), 0, "luefter", (q) => {
        ink(q, "#8d9696", 0.03, "metal").cyl(0, -0.02, 0, 0.018, 0.034, rich ? 7 : 5, { cap: false }).cyl(0, 0.012, 0, 0.026, 0.016, rich ? 7 : 5, { r2: 0.008 });
      }, [], H + R * 0.62);
      // Schnee sammelt sich in den Kehlen
      if (b.snow) ink(s, b.snow, 0.01).side([P(0.42, 0.012), P(1, 0.012), P(1, 0.05), P(0.8, 0.04), P(0.55, 0.026)], z0 + 0.004, z0 + D + 0.032);
    });
    // Kontor
    const [ox, oz, ow, od] = [0.665, -0.36, 0.19, 0.28];
    s.push().move(ox, 0, oz);
    ink(s, b.stone, 0.05, "stone").box(0, -0.05, 0, ow + 0.024, 0.074, od + 0.024);
    walls(s, 0, 0, ow, od, (B, i) => plain(i > 1, () => {
      const O = i == 3 ? [] : bays(B, 0.024, 2, { w: 0.04, h: 0.068, pt: 0.28, door: i ? -1 : 1, k: i % 2 ? 3 : 2 });
      ink(s, trim, 0.03, "plaster"), pierce(s, B, 0.024, 0.29, O);
      for (const o of O) o.door ? port(s, o, trim, b.door[0], { step: b.stone, roof: 0.6, trim: b.trim }) : sash(s, o, trim, FRAME, { nx: 2, ny: 3, sill: c, ring: c, lit: 0.7 });
      quoins(s, B, 0.024, 0.28, c, 0.044);
      ink(s, c, 0.04, "stone"), stab(s, 0, 0.152, B + 0.004, 0.01, 0.007);
      ink(s, 0.58), bar(s, 0, 0.284, B + 0.02, 0.026, 0.011);
    }));
    parapet(s, ow, od, 0.298, 0.022, 0.012, trim, "#6d6a62");
    ink(s, "#8d9696", 0.04, "metal").box(-0.035, 0.298, -0.05, 0.06, 0.04, 0.05), s.col(glow(s, 0.8, 1), "pane"), quadTop(s, 0.045, 0.302, 0.04, 0.06, 0.09);
    if (b.snow) ink(s, b.snow, 0.01).box(0, 0.299, -0.06, ow - 0.03, 0.02, od - 0.16, { top: [0.9, 0.7] });
    s.pop();
    // Kesselhaus und Schlote
    ink(s, c, 0.05, m).box(0.1, -0.05, -0.735, 0.5, 0.25, 0.11), ink(s, "#6f7678", 0.04, "tin").box(0.1, 0.2, -0.735, 0.53, 0.014, 0.135);
    stack(s, 0, -0.762, 0.056, 1, c, m == "wood" ? "brick" : m), stack(s, 0.2, -0.755, 0.05, 0.83, c, m == "wood" ? "brick" : m);
    pipe(s, [[0.09, 0.2, -0.7], [0.09, 0.44, -0.7], [0.02, 0.44, -0.75]], 0.02, "#7d6a58"), pipe(s, [[0.56, 0.31, -0.36], [0.5, 0.36, -0.42], [0.5, 0.36, -0.56]], 0.014);
    // Kranbahn über dem Werksgleis
    const kx = [-0.8, -0.335];
    track(s, -0.735, -0.55, 0.46);
    ink(s, "#4f5a5e", 0.05, "metal");
    for (const x of kx) {
      for (const z of [-0.5, -0.17]) s.box(x, -0.05, z, 0.024, 0.42, 0.024), s.box(x, -0.05, z, 0.046, 0.075, 0.046);
      s.box(x, 0.37, -0.335, 0.032, 0.026, 0.42), beam(s, [x, 0.02, -0.49], [x, 0.36, -0.18], 0.006), beam(s, [x, 0.36, -0.49], [x, 0.02, -0.18], 0.006);
    }
    const mid = (kx[0] + kx[1]) / 2;
    for (const z of [-0.36, -0.3]) ink(s, HAZ, 0.04).box(mid, 0.396, z, 0.5, 0.034, 0.014);
    fein(s, () => { ink(s, HAZ, 0.04); for (let i = 0; i < 8; i++) s.box(mid + (i - 3.5) * 0.062, 0.414, -0.33, 0.006, 0.006, 0.06); });
    wall(s, mid, -0.33, 0.5, 0.074, 0, () => hazard(s, 0, 0.4, 0.48, 0.026, 0.001));
    ink(s, IRON, 0.03, "metal").box(-0.5, 0.43, -0.33, 0.09, 0.034, 0.085).box(-0.5, 0.464, -0.33, 0.05, 0.012, 0.05);
    // Panzer im Bau: Wanne auf Böcken, der Turm hängt am Haken
    ink(s, "#6d4e34", 0.1, "wood").box(-0.59, 0, -0.33, 0.03, 0.042, 0.2).box(-0.43, 0, -0.33, 0.03, 0.042, 0.2);
    ink(s, 0.5).side([[-0.645, 0.075], [-0.38, 0.075], [-0.352, 0.1], [-0.39, 0.13], [-0.6, 0.134], [-0.655, 0.115]], -0.395, -0.265, { bev: 0.004 });
    ink(s, "#23211f").cyl(-0.5, 0.133, -0.33, 0.045, 0.002, 7);
    s.col(PITCH, "dark");
    for (const z of [-0.418, -0.268]) s.side([[-0.635, 0.056], [-0.375, 0.056], [-0.35, 0.082], [-0.37, 0.106], [-0.635, 0.106], [-0.66, 0.082]], z, z + 0.026);
    fein(s, () => { ink(s, 0.42); for (let i = 0; i < 5; i++) s.cyl(-0.615 + i * 0.056, 0.076, -0.243, 0.019, 0.006, 7, { ax: "z" }); });
    s.col("#cfe6ff", "glow").ball(-0.37, 0.128, -0.262, 0.006, 4);
    const t = make();
    ink(t, "#26282a", 0, "metal"), beam(t, [-0.012, 0, 0], [-0.03, -0.17, 0.03], 0.0022, 3), beam(t, [0.012, 0, 0], [0.03, -0.17, -0.03], 0.0022, 3), t.box(0, -0.02, 0, 0.03, 0.026, 0.024);
    ink(t, 0.66).box(0, -0.215, 0, 0.125, 0.045, 0.1, { bev: 0.012 }).cyl(0.06, -0.193, 0, 0.0085, 0.13, 6, { ax: "x" }).cyl(-0.02, -0.17, 0.018, 0.02, 0.012, 7);
    // Lager am Rand
    wagon(s, -0.735, 0.2, Math.PI / 2), heap(s, -0.755, -0.02, 0.05);
    ink(s, STEEL, 0.05, "metal");
    for (const [y, z] of [[0.028, 0.38], [0.028, 0.436], [0.074, 0.408]]) s.cyl(0.64, y, z, 0.027, 0.2, 7, { ax: "x" });
    lorry(s, 0.7, 0.13, -1.75, 0.55), drum(s, 0.7, -0.13), drum(s, 0.745, -0.15, "#8a4a34"), drum(s, 0.735, -0.1, "#4f6b74"), crate(s, 0.63, -0.17, 0.05);
    flood(s, 0.56, -0.17, 0.42, 0);
    if (b.snow) drift(s, 0.3, -0.18, 0.2, 0.06, 0.03);
    else flora(s, b, 0.76, 0.5, 0.2, id == "desert" ? 1 : 2);
    return hoist(s, -0.84, -0.13, 0.95, { l: 0.4, parts: [{ ...part(t, { ground: false }), at: [-0.5, 0.432, -0.33], mv: "sway", ax: [0.4, 0, 1], sp: 0.045 }], lights: [[-0.16, 0.2, -0.1, 0.9, 1.5, 0.85, 0.35], [0.45, 0.4, -0.12, 1.1, 0.9, 0.62, 0.34]] });
  };
  /** Jagdflugzeug mit Kolbenmotor, Nase nach +x, 0,3 lang; Haube und Leitwerk in Spielerfarbe. */
  const fighter = (s, x, z, a, k = 1, c = "#a7a99c") =>
    lay(s, x, z, a, "jaeger", (q) => {
      const n = rich ? 7 : 6;
      slot(q, 0).tube([[-0.15, 0.066, 0], [-0.09, 0.062, 0], [0, 0.06, 0], [0.05, 0.06, 0], [0.09, 0.058, 0]], (t) => [0.007, 0.019, 0.029, 0.029, 0.026][Math.round(t * 4)], n, { cap: false });
      slot(q, 1).cyl(0.088, 0.058, 0, 0.027, 0.034, n, { ax: "x", r2: 0.021 });
      ink(q, "#c9c4b4", 0, "chrome").cyl(0.122, 0.058, 0, 0.012, 0.022, 6, { ax: "x", r2: 0.002, cap: false });
      ink(q, "#2b2a29");
      for (let i = 0; i < 3; i++) q.push().move(0.128, 0.058, 0).turn("x", (i * TAU) / 3 + 0.4).box(0, 0, 0, 0.004, 0.056, 0.01, { top: [0.6, 0.6] }), q.pop();
      for (const g of [-1, 1]) {
        slot(q, 0).ext([[0.062, g * 0.014], [0.05, g * 0.175], [0.026, g * 0.188], [0.002, g * 0.18], [-0.02, g * 0.014]], 0.04, 0.047);
        slot(q, 1), quadTop(q, 0.028, 0.0478, g * 0.135, 0.044, 0.03);
        if (rich) slot(q, 2), q.plate(Array.from({ length: 8 }, (_, i) => [0.026 + Math.cos((i / 8) * TAU) * 0.014, 0.0484, g * 0.1 + Math.sin((i / 8) * TAU) * 0.014]), [0, 1, 0]);
        slot(q, 0).ext([[-0.118, g * 0.004], [-0.124, g * 0.056], [-0.146, g * 0.056], [-0.152, g * 0.004]], 0.066, 0.071);
        ink(q, "#3a3a38", 0, "metal"), beam(q, [0.046, 0.044, g * 0.05], [0.052, 0.014, g * 0.058], 0.003, 3);
        ink(q, "#191919", 0, "dark").cyl(0.052, 0.0135, g * 0.058 - 0.004, 0.0135, 0.008, rich ? 7 : 5, { ax: "z" });
      }
      slot(q, 1).side([[-0.153, 0.066], [-0.108, 0.072], [-0.13, 0.112], [-0.143, 0.12], [-0.158, 0.114]], -0.003, 0.003);
      ink(q, "#3d5560", 0, "glass").ball(0.004, 0.082, 0, 0.021, rich ? 7 : 5, { sx: 1.7, sy: 0.9, sz: 0.76 });
    }, [tone(s, c, 0.03, "metal"), tone(s, 0.62), tone(s, 0.98)], 0, k);

  // Flugplatz: Rollbahn, Bogenhalle, Kontrollturm mit drehendem Radar, Tanklager, Windsack, Jäger auf dem Vorfeld
  DEF.airfield = (s, id) => {
    const b = biomeOf(id),
      [c, m, trim] = SHED[id],
      wh = "#cfc8b6";
    // Rollbahn aus Platten mit Mittellinie, Schwellen und Gummiabrieb
    s.rep(8, (i) => ink(s, "#53575a", 0.06, "concrete").box(-0.7 + i * 0.2, -0.05, 0.27, 0.197, 0.062, 0.4));
    s.col("#d8d2be");
    const mark = (x, z, w, d, y = 0.0135) => quadTop(s, x, y, z, w, d);
    for (const g of [-1, 1]) {
      s.rep(6, (k) => mark(g * 0.71, 0.12 + k * 0.06, 0.12, 0.03));
      mark(0, 0.27 + g * 0.19, 1.56, 0.01), mark(g * 0.56, 0.2, 0.05, 0.016), mark(g * 0.56, 0.34, 0.05, 0.016);
    }
    s.rep(5, (k) => mark(-0.44 + k * 0.22, 0.27, 0.12, 0.018));
    fein(s, () => {
      ink(s, "#34373a", 0.1);
      s.rep(9, (i) => mark((i % 2 ? 1 : -1) * (0.3 + s.rnd() * 0.2), 0.17 + s.rnd() * 0.2, 0.16 + s.rnd() * 0.14, 0.006, 0.0128));
    });
    // Vorfeld mit gelber Rollspur
    yard(s, [[-0.8, -0.075], [-0.76, -0.5], [-0.4, -0.78], [0.42, -0.78], [0.8, -0.5], [0.8, -0.075], [0.72, 0.066], [-0.72, 0.066]], "#989384", 0.008);
    s.col("#c9a23c"), mark(-0.36, -0.06, 0.012, 0.24, 0.0105), mark(-0.13, -0.05, 0.46, 0.012, 0.0105), mark(0.1, 0.0, 0.012, 0.1, 0.0105);
    s.rep(14, (i) =>
      lay(s, -0.78 + (i % 7) * 0.26, i < 7 ? 0.055 : 0.485, 0, "landefeuer", (q) => (ink(q, "#3a3d3e", 0, "metal").cyl(0, 0, 0, 0.012, 0.008, 5, { r2: 0.01, cap: false }), slot(q, 0).cyl(0, 0.008, 0, 0.0085, 0.008, 5, { r2: 0.005 })), [tone(s, i % 7 == 0 || i % 7 == 6 ? "#5fae74" : "#e2cf96", 0, "lamp")]),
    );
    // Bogenhalle: Blechbahnen in Spielerfarbe, Spanten, Stirnwand mit Schiebetoren
    const hx = -0.38,
      hz = -0.43,
      A = (i, k, z) => [Math.cos((i / 10) * Math.PI) * 0.28 * k, 0.01 + Math.sin((i / 10) * Math.PI) ** 0.85 * 0.31 * k, z],
      hoop = (f) => s.rep(10, (i) => f(i, [Math.cos(((i + 0.5) / 10) * Math.PI), Math.sin(((i + 0.5) / 10) * Math.PI), 0])),
      L = 0.42;
    s.push().move(hx, 0, hz);
    s.rep(5, (k) => hoop((i, o) => (ink(s, k % 2 ? 0.62 : 0.54, 0.05), s.plate([A(i, 1, (k / 5 - 0.5) * L), A(i + 1, 1, (k / 5 - 0.5) * L), A(i + 1, 1, ((k + 1) / 5 - 0.5) * L), A(i, 1, ((k + 1) / 5 - 0.5) * L)], o))));
    fein(s, () => {
      ink(s, 0.42);
      for (let k = 1; k < 5; k++) for (let i = 0; i < 10; i++) {
        const z = (k / 5 - 0.5) * L,
          o = [Math.cos(((i + 0.5) / 10) * Math.PI), Math.sin(((i + 0.5) / 10) * Math.PI), 0];
        s.plate([A(i, 1.02, z - 0.006), A(i + 1, 1.02, z - 0.006), A(i + 1, 1.02, z + 0.006), A(i, 1.02, z + 0.006)], o);
        for (const g of [-1, 1]) s.plate([A(i, 1, z + g * 0.009), A(i + 1, 1, z + g * 0.009), A(i + 1, 1.02, z + g * 0.006), A(i, 1.02, z + g * 0.006)], [0, 0, g]);
      }
    });
    hoop((i, o) => {
      ink(s, "#4a4640").plate([A(i, 0.95, -L / 2 + 0.01), A(i + 1, 0.95, -L / 2 + 0.01), A(i + 1, 0.95, L / 2), A(i, 0.95, L / 2)], o.map((v) => -v));
      ink(s, trim, 0.02).plate([A(i, 0.93, L / 2 + 0.006), A(i + 1, 0.93, L / 2 + 0.006), A(i + 1, 1.035, L / 2 + 0.006), A(i, 1.035, L / 2 + 0.006)], [0, 0, 1]);
    });
    const back = Array.from({ length: 11 }, (_, i) => A(i, 1, -L / 2));
    ink(s, c, 0.03, m).plate(back, [0, 0, -1]);
    wall(s, 0, 0, 0.5, L, 2, () => plain(1, () => { for (const u of [-0.12, 0, 0.12]) sash(s, { x: u, y: 0.09, w: 0.09, h: 0.09 }, c, FRAME, { ...PANE, sill: trim, t: -0.003 }); }));
    ink(s, "#38342f").plate(back.map(([x, y]) => [x * 0.95, y * 0.95, -L / 2 + 0.012]), [0, 0, 1]);
    s.col(glow(s, 0.5, 1), "pane").plate(back.slice(2, 9).map(([x, y]) => [x * 0.9, y * 0.9, -L / 2 + 0.014]), [0, 0, 1]);
    // Stirnwand über dem Tor, Fensterband, Emblem
    ink(s, c, 0.04, m).plate([[-0.215, 0.2, L / 2], [0.215, 0.2, L / 2], ...[3, 4, 5, 6, 7].map((i) => A(i, 0.95, L / 2))], [0, 0, 1]);
    wall(s, 0, 0, 0.5, L, 0, () => {
      for (const u of [-0.066, 0.066]) sash(s, { x: u * 1.5, y: 0.212, w: 0.09, h: 0.036 }, c, FRAME, { nx: 3, ny: 1, lit: 1, k: 0.9, fm: "metal", t: -0.003 });
      s.team(0.5), disc(s, 0, 0.262, 0.034, 0.006, 10), s.team(1), disc(s, 0, 0.262, 0.02, 0.0075, 8);
      ink(s, "#3c4143", 0, "metal"), bar(s, 0, 0.196, 0.5, 0.009, 0.02);
      for (const g of [-1, 1]) {
        const x = g * 0.2;
        ink(s, g > 0 ? c : mix(c, "#efe6d2", 0.12), 0.03, m), bar(s, x, 0.01, 0.105, 0.186, 0.01, 0.004);
        ink(s, trim, 0.03, "wood"), brace(s, x - g * 0.045, 0.02, x + g * 0.045, 0.1, 0.008, 0.017), stab(s, x, 0.104, 0.1, 0.008, 0.004, 0.014);
        sash(s, { x, y: 0.122, w: 0.07, h: 0.05 }, c, FRAME, { nx: 3, ny: 2, lit: 1, k: 0.8, fm: "metal", t: -0.017 });
        hazard(s, x, 0.012, 0.104, 0.018, 0.0155);
      }
    });
    fein(s, () => { for (const g of [-1, 1]) s.col("#e8cf90", "lamp").box(g * 0.09, 0.272, 0, 0.02, 0.008, 0.3); });
    s.pop();
    if (b.snow) for (const i of [3, 4, 5, 6]) ink(s, b.snow, 0.015).plate([A(i, 1.03, -L / 2), A(i + 1, 1.03, -L / 2), A(i + 1, 1.03, L / 2 - 0.02 - (i % 2) * 0.03), A(i, 1.03, L / 2 - 0.02 - (i % 2 ? 0 : 0.03))].map(([x, y, z]) => [x + hx, y, z + hz]), [Math.cos(((i + 0.5) / 10) * Math.PI), 1, 0]);
    fighter(s, hx, hz + 0.17, Math.PI / 2, 0.96), fighter(s, 0.05, -0.285, 0.5, 0.86);
    // Kontrollturm: achteckiger Schaft, verglaste Kanzel, Umlauf
    const tx = 0.4,
      tz = -0.43;
    s.push().move(tx, 0, tz);
    ink(s, b.stone, 0.05, "stone").box(0.02, -0.05, 0, 0.42, 0.07, 0.28);
    s.push().move(0.02, 0, 0);
    walls(s, 0, 0, 0.4, 0.26, (B, i) => plain(i > 1, () => {
      const O = [{ x: i ? 0 : -0.15, y: 0.02, w: 0.046, h: 0.094, door: i == 0 }, ...(i % 2 ? [-0.075, 0.075] : [-0.068, 0.012, 0.092, 0.16]).map((x) => ({ x, y: 0.066, w: 0.058, h: 0.062 }))].filter((o) => o.door || o.w > 0.05);
      ink(s, wh, 0.03, "plaster"), pierce(s, B, 0.02, 0.17, O);
      for (const o of O) o.door ? port(s, o, wh, 0.5, { step: b.stone, trim: b.trim }) : sash(s, o, wh, FRAME, { nx: 3, ny: 2, sill: trim, lit: 0.9, fm: "metal" });
      ink(s, 0.58), bar(s, 0, 0.158, B + 0.018, 0.026, 0.01);
    }));
    parapet(s, 0.4, 0.26, 0.176, 0.02, 0.012, wh, "#74706a");
    if (b.snow) ink(s, b.snow, 0.01).box(0.1, 0.177, 0, 0.16, 0.018, 0.22, { top: [0.92, 0.8] });
    s.pop();
    s.push().turn("y", TAU / 16);
    ink(s, wh, 0.02, "concrete"), oct(s, [[0.082, 0.17], [0.066, 0.5]]), s.team(0.6), oct(s, [[0.0755, 0.36], [0.0735, 0.4]]);
    ink(s, "#5d6568", 0.02, "metal"), oct(s, [[0.066, 0.49], [0.132, 0.53], [0.132, 0.542]], 1);
    ink(s, wh, 0.02, "plaster"), oct(s, [[0.092, 0.542], [0.096, 0.566]]), s.team(0.5), oct(s, [[0.0975, 0.556], [0.0985, 0.568]]);
    s.rep(8, (i) => {
      const P = (r, y, k) => [Math.cos(((i + k) / 8) * TAU) * r, y, Math.sin(((i + k) / 8) * TAU) * r],
        o = [Math.cos(((i + 0.5) / 8) * TAU), -0.3, Math.sin(((i + 0.5) / 8) * TAU)];
      s.col(glow(s, 0.8, 1), "pane").plate([P(0.097, 0.568, 0.04), P(0.097, 0.568, 0.96), P(0.124, 0.644, 0.96), P(0.124, 0.644, 0.04)], o);
      ink(s, FRAME, 0, "metal"), beam(s, P(0.0985, 0.566, 0), P(0.1265, 0.646, 0), 0.0042, 4);
      ink(s, "#7d8588", 0, "metal"), beam(s, P(0.127, 0.542, 0), P(0.127, 0.572, 0), 0.0028, 3), fein(s, () => beam(s, P(0.127, 0.556, 0), P(0.127, 0.556, 1), 0.0018, 3)), beam(s, P(0.127, 0.572, 0), P(0.127, 0.572, 1), 0.0024, 3);
    });
    s.team(0.6), oct(s, [[0.144, 0.646], [0.144, 0.66], [0.05, 0.694]], 1), ink(s, "#5d6568", 0, "metal"), oct(s, [[0.126, 0.645], [0.144, 0.646]]);
    s.pop();
    ladder(s, [0.0, 0.18, 0.078], [0.0, 0.5, 0.066], 0.024, "#55585a");
    ink(s, "#cfc8b4", 0, "metal"), beam(s, [-0.07, 0.68, 0.03], [-0.07, 0.86, 0.03], 0.004, 4), beam(s, [0.075, 0.68, 0.02], [0.075, 0.78, 0.02], 0.003, 3), s.col("#ff4a30", "glow").ball(-0.07, 0.865, 0.03, 0.01, 4);
    s.pop();
    // Tanklager, Tankwagen, Kisten
    ink(s, CONC, 0.03, "concrete").box(0.7, -0.03, -0.34, 0.03, 0.062, 0.1).box(0.7, -0.03, -0.22, 0.03, 0.062, 0.1);
    s.push().move(0.7, 0.085, -0.28).turn("y", Math.PI / 2);
    ink(s, "#d3ccb8", 0.03, "metal").cyl(-0.1, 0, 0, 0.055, 0.2, 8, { ax: "x", bev: 0.012 }), ink(s, 0.62).cyl(-0.018, 0, 0, 0.0562, 0.036, 8, { ax: "x", cap: false });
    s.pop();
    fein(s, () => (ink(s, "#8a9092", 0, "metal"), s.cyl(0.7, 0.136, -0.28, 0.016, 0.014, 7), pipe(s, [[0.7, 0.05, -0.17], [0.7, 0.03, -0.14], [0.65, 0.02, -0.14]], 0.006, "#8a9092")));
    lorry(s, 0.7, 0.53, 0.05, 0.55, "#7d8a6a"), drum(s, -0.74, -0.2), drum(s, -0.7, -0.22, "#b98a3f"), drum(s, -0.745, -0.25, "#8a4a34"), crate(s, -0.71, -0.29, 0.05);
    flood(s, 0.155, -0.56, 0.5, 0), flora(s, b, 0.12, -0.74, 0.24, id == "desert" ? 1 : 0), flora(s, b, -0.05, -0.78, 0.18, 2);
    // Windsack
    ink(s, "#d8d2be", 0, "metal"), beam(s, [0.6, 0, -0.18], [0.6, 0.36, -0.18], 0.007, 4), ink(s, CONC, 0, "concrete").box(0.6, -0.04, -0.18, 0.05, 0.05, 0.05);
    const w = make();
    ink(w, "#3a3d3e", 0, "metal"), w.tube(cyc(7, (a, i) => [0, Math.cos((i / 6) * TAU) * 0.034, Math.sin((i / 6) * TAU) * 0.034]), 0.0022, 3, { cap: false });
    w.rep(4, (i) => ink(w, i % 2 ? "#ece4d0" : "#c46a32", 0.03, "canvas").tube([[i * 0.05, -(i * i) * 0.0045, 0], [(i + 1) * 0.05, -((i + 1) ** 2) * 0.0045, 0]], (t) => 0.034 - (i + t) * 0.0045, 7, { cap: false }));
    const r = make();
    ink(r, IRON, 0, "metal").cyl(0, 0, 0, 0.009, 0.04, 5, { cap: false });
    ink(r, "#cfc8b4", 0, "metal"), beam(r, [0, 0.055, -0.01], [0.04, 0.055, 0], 0.003, 3);
    for (let i = 0; i < 6; i++) {
      const u = (i - 2.5) * 0.03,
        Y = (v) => 0.012 - Math.abs(v) ** 2 * 1.6;
      ink(r, 0.75, 0.03).plate([[Y(u - 0.015), 0.028, u - 0.015], [Y(u + 0.015), 0.028, u + 0.015], [Y(u + 0.015), 0.082, u + 0.015], [Y(u - 0.015), 0.082, u - 0.015]], [1, 0, 0], 1);
    }
    return hoist(s, -0.8, -0.14, 0.9, {
      l: 0.4,
      parts: [
        { ...part(r, { ground: false }), at: [tx, 0.69, tz], mv: "spin", ax: [0, 1, 0], sp: 1.3 },
        { ...part(w, { ground: false }), at: [0.605, 0.33, -0.18], mv: "sway", ax: [0, 1, 0.3], sp: 0.16 },
      ],
      lights: [[tx, 0.62, tz + 0.16, 0.9, 1.1, 0.75, 0.4], [hx, 0.16, -0.16, 0.9, 1.3, 0.8, 0.38]],
    });
  };
  /** Seecontainer mit Sicken, Türen im Osten. */
  const container = (s, x, y, z, a, c, l = 0.27) =>
    lay(s, x, z, a, "container" + l, (q) => {
      slot(q, 0, 0.7).box(0, 0, 0, l, 0.1, 0.1);
      walls(q, 0, 0, l, 0.1, (W, i) => {
        const n = i % 2 ? 2 : rich ? 11 : 5;
        for (let k = 0; k < n; k++) slot(q, 0, 0.92 + (k % 2) * 0.14), quad(q, ((k + 0.5) / n - 0.5) * (W - 0.014), 0.008, ((W - 0.014) / n) * (rich ? 0.62 : 0.86), 0.084, 0.003);
        slot(q, 0, 0.82);
        if (rich) for (const v of [0, 0.092]) stab(q, 0, v, W, 0.008, 0.004);
      });
      slot(q, 0, 1.04), quadTop(q, 0, 0.1025, 0, l - 0.01, 0.09);
      if (rich) ink(q, "#8a9092", 0, "metal"), [-0.018, 0.018].forEach((v) => beam(q, [l / 2 + 0.005, 0.008, v], [l / 2 + 0.005, 0.092, v], 0.0016, 3));
    }, [tone(s, c, 0.05, "tin")], y);
  /** Poller mit Tau. */
  const bollard = (s, x, z, y = 0) =>
    lay(s, x, z, s.rnd() * 6, "kaipoller", (q) => {
      ink(q, "#2f3230", 0, "metal").cyl(0, 0, 0, 0.0155, 0.02, 6, { r2: 0.011, cap: false }).cyl(0, 0.02, 0, 0.0195, 0.009, 6, { r2: 0.016 });
      if (rich) ink(q, "#b39a6a", 0, "canvas"), [0.004, 0.0095].forEach((v, i) => q.tube(cyc(8, (a, k) => [Math.cos((k / 7) * TAU) * (0.0195 - i * 0.002), v, Math.sin((k / 7) * TAU) * (0.0195 - i * 0.002)]), 0.0034, 3, { cap: false }));
    }, [], y);
  /** Aufgeschossenes Tau oder Netzhaufen. */
  const coil = (s, x, z, y = 0, c = "#b39a6a") =>
    fein(s, () => lay(s, x, z, s.rnd() * 6, "tau", (q) => { for (let i = 0; i < 3; i++) slot(q, 0, 0.85 + i * 0.12).tube(cyc(9, (a, k) => [Math.cos((k / 8) * TAU) * (0.026 - i * 0.004), 0.005 + i * 0.008, Math.sin((k / 8) * TAU) * (0.026 - i * 0.004)]), 0.0048, 4, { cap: false }); }, [tone(s, c, 0.06, "canvas")], y));

  // Hafen: Kaimauern um das Becken mit Schleusentor, Drehkran, Speicher, Hafenmeisterei mit Laterne
  DEF.harbor = (s, id) => {
    const b = biomeOf(id),
      [c, m, trim] = SHED[id],
      q = "#a19b8d",
      Y = 0.026;
    ink(s, q, 0.03, "stone").ext([[-0.73, -0.075], [-0.73, -0.47], [-0.34, -0.77], [0.34, -0.77], [0.73, -0.47], [0.73, -0.075]], -0.56, Y, { bev: 0.008 });
    ink(s, "#8f897b", 0.03, b.cob || "cobble").ext([[-0.69, -0.12], [-0.69, -0.455], [-0.325, -0.735], [0.325, -0.735], [0.69, -0.455], [0.69, -0.12]], Y - 0.01, Y + 0.0015);
    // Deckplatten der Kaikante
    s.rep(12, (i) => ink(s, "#bdb5a2", 0.07, "stone").box(-0.55 + i * 0.1, Y - 0.01, -0.0945, 0.0965, 0.0125, 0.04));
    for (const g of [-1, 1]) {
      ink(s, q, 0.05, "stone").box(g * 0.665, -0.56, 0.21, 0.13, 0.586, 0.58, { bev: 0.008 }).box(g * 0.43, -0.56, 0.55, 0.36, 0.586, 0.1, { bev: 0.008 });
      s.rep(6, (i) => (ink(s, "#c9c2ae", 0.07, "stone"), quadTop(s, g * 0.618, 0.0285, -0.023 + i * 0.0933, 0.034, 0.09)));
      s.rep(3, (i) => bollard(s, g * 0.672, 0.04 + i * 0.18, Y));
      // Außenseiten: Algen bis zur Flutmarke, Reibhölzer, Band in Spielerfarbe
      for (const [x, z, w, d, i] of [[g * 0.43, 0.55, 0.36, 0.1, 0], [g * 0.665, 0.21, 0.13, 0.58, 2 - g]])
        wall(s, x, z, w, d, i, (W) => {
          ink(s, mix(q, "#2c382c", 0.6), 0.05, "stone"), quad(s, 0, -0.56, W, 0.43, 0.003);
          ink(s, 0.62), bar(s, 0, -0.046, W, 0.042, 0.005);
          for (const u of [-0.36, 0, 0.36]) ink(s, "#4d4034", 0.12, "wood"), bar(s, u * W, -0.54, 0.03, 0.55, 0.022);
        });
    }
    // Schleusentor
    ink(s, IRON, 0.02, "metal").box(0, -0.56, 0.55, 0.52, 0.575, 0.05);
    wall(s, 0, 0.55, 0.52, 0.05, 2, () => (hazard(s, 0, -0.03, 0.5, 0.036), ink(s, "#4a5254", 0.03, "metal"), s.rep(5, (k) => bar(s, -0.2 + k * 0.1, -0.5, 0.018, 0.46, 0.014))));
    wall(s, 0, 0.55, 0.52, 0.05, 0, () => (hazard(s, 0, -0.03, 0.5, 0.036), ink(s, "#4a5254", 0.03, "metal"), s.rep(4, (k) => bar(s, 0, -0.5 + k * 0.12, 0.5, 0.02, 0.014)), s.rep(5, (k) => bar(s, -0.2 + k * 0.1, -0.5, 0.014, 0.46, 0.011))));
    ink(s, "#6f7678", 0.04, "metal").box(0, 0.015, 0.55, 0.5, 0.006, 0.044);
    // Kaimauer mit Reifen, Leiter, Steinfugen
    wall(s, 0, 0, 1.2, -0.15, 0, () => {
      ink(s, mix(q, "#3b4438", 0.55), 0.05, "stone"), quad(s, 0, -0.56, 1.2, 0.42, 0.003);
      s.rep(6, (k) =>
        stick(s, -0.5 + k * 0.2, -0.045, "reifen", (q) => (ink(q, "#26282a", 0, "dark").cyl(0, 0, 0.003, 0.037, 0.022, rich ? 7 : 6, { ax: "z", r2: 0.031 }), ink(q, "#121313"), disc(q, 0, 0, 0.017, 0.026, 6), fein(q, () => (ink(q, "#6d6250", 0, "metal"), beam(q, [0, 0.034, 0.012], [0, 0.068, 0.002], 0.0024, 3))))),
      );
      ink(s, HAZ, 0, "metal");
      for (const x of [-0.12, -0.08]) bar(s, x, -0.3, 0.006, 0.32, 0.012);
      s.rep(6, (k) => bar(s, -0.1, -0.27 + k * 0.05, 0.04, 0.006, 0.01));
    });
    s.rep(4, (k) => bollard(s, -0.39 + k * 0.26, -0.098, Y + 0.002));
    // Kranschienen
    for (const z of [-0.17, -0.4]) ink(s, "#6f6a63", 0.03, "metal").box(0.13, Y - 0.004, z, 0.66, 0.01, 0.008);
    // Speicher: zwei Böden, Tore zum Kai, Aufzugsbalken im Giebel
    const [w, d, H, r] = [0.27, 0.48, 0.285, 0.12];
    s.push().move(-0.41, Y, -0.45).turn("y", -Math.PI / 2);
    ink(s, b.stone, 0.05, "stone").box(0, -0.04, 0, w + 0.028, 0.068, d + 0.028);
    walls(s, 0, 0, w, d, (B, i) => plain(i == 1 || i == 0, () => {
      const kai = i == 3, // nach dem Drehen schaut die Westwand zum Kai
        A = (x, y = 0.165) => ({ x, y, w: 0.05, h: 0.062, pt: 0.35, m }),
        O = kai ? [{ x: -0.15, y: 0.028, w: 0.092, h: 0.105, gate: 1 }, { x: 0.05, y: 0.028, w: 0.092, h: 0.105, gate: 1 }, A(-0.15), A(-0.05), A(0.05), A(0.17), A(0.17, 0.06)] : i % 2 ? [-0.18, -0.06, 0.06, 0.18].map((x) => A(x)) : [A(-0.06), A(0.06)];
      if (i % 2 == 0) O.push({ x: 0, y: H + 0.022, w: 0.044, h: 0.056, pt: 1, m });
      ink(s, c, 0.04, m), pierce(s, B, 0.026, H, O, i % 2 ? {} : { g: r });
      for (const o of O) o.gate ? gate(s, o, 0.52, c, m) : sash(s, o, c, FRAME, { nx: 2, ny: 3, sill: trim, ring: trim, lit: 0.6, k: 0.7, fm: "metal" });
      ink(s, trim, 0.04, m == "wood" ? "wood" : "stone"), stab(s, 0, 0.147, B + 0.004, 0.01, 0.007), stab(s, 0, H - 0.01, B + 0.006, 0.011, 0.009);
      if (m == "wood") ink(s, trim, 0.03, "wood"), [-1, 1].forEach((g) => stab(s, g * (B / 2 - 0.007), 0.026, 0.014, H - 0.03, 0.005));
      else quoins(s, B, 0.026, H - 0.01, trim, 0.052);
    }));
    gable(s, w, d, H, r, 0.6, { n: 3, o: 0.03, oz: 0.02, th: 0.014, st: 0.0045, end: trim }), ridge(s, w, d, H, r, 0.6, { o: 0.03, oz: 0.02, th: 0.014, drop: H - 0.03 });
    if (b.snow) snowcap(s, w, d, H, r, b.snow, 0.55);
    for (const v of [-0.13, 0.05]) dormer(s, { ...b, trim }, -w / 2 + 0.03, H + 0.05, v, Math.PI / 2, c, 0.6, 1);
    (s.smoke ||= []).push(chim(s, b, 0.05, -0.16, H + 0.05, 0.12));
    s.pop();
    // Hafenmeisterei: schlanker Bau mit verglaster Laterne
    s.push().move(0.55, Y, -0.36);
    ink(s, b.stone, 0.05, "stone").box(0, -0.04, 0, 0.2, 0.064, 0.2);
    walls(s, 0, 0, 0.17, 0.17, (B, i) => plain(i > 1, () => {
      const O = bays(B, 0.024, 3, { w: 0.036, h: 0.062, pt: 0.35, k: 2, door: i ? -1 : 0 }).filter((o) => o.door || o.f || i);
      ink(s, b.trim, 0.03, "plaster"), pierce(s, B, 0.024, 0.41, O);
      for (const o of O) o.door ? port(s, o, b.trim, b.door[0], { step: b.stone, roof: 0.6, trim: b.trim }) : sash(s, o, b.trim, FRAME, { nx: 2, ny: 2, sill: trim, ring: c, lit: 0.8 });
      quoins(s, B, 0.024, 0.4, c, 0.044), ink(s, trim, 0.03, "stone"), stab(s, 0, 0.4, B + 0.012, 0.012, 0.01);
      if (!i) banner(s, 0.036, 0.142 + FL, 0.034, 0.1, 0.012, 0.58);
    }));
    ink(s, trim, 0.03, "stone").box(0, 0.41, 0, 0.2, 0.014, 0.2);
    walls(s, 0, 0, 0.19, 0.19, (B) => railing(s, -B / 2, B / 2, 0.424, 0.034, -0.002, "#3c4143"));
    ink(s, b.trim, 0.02, "plaster"), oct(s, [[0.062, 0.424], [0.062, 0.45]]);
    s.rep(8, (i) => {
      const P = (r, y, k) => [Math.cos(((i + k) / 8) * TAU) * r, y, Math.sin(((i + k) / 8) * TAU) * r];
      s.col(glow(s, 1, 1), "pane").plate([P(0.057, 0.45, 0.05), P(0.057, 0.45, 0.95), P(0.057, 0.508, 0.95), P(0.057, 0.508, 0.05)], [Math.cos(((i + 0.5) / 8) * TAU), 0, Math.sin(((i + 0.5) / 8) * TAU)]);
      ink(s, "#3c4143", 0, "metal"), beam(s, P(0.058, 0.448, 0), P(0.058, 0.51, 0), 0.0036, 4);
    });
    ink(s, 0.6, 0.02, "tiles"), oct(s, [[0.078, 0.506], [0.05, 0.55], [0.008, 0.576]]);
    s.col(GOLD, "chrome").ball(0, 0.582, 0, 0.011, 5), beam(s, [0, 0.58, 0], [0, 0.63, 0], 0.0026, 3);
    s.pop();
    // Ladung auf dem Kai
    container(s, 0.27, Y, -0.6, 0.05, "#6d8571", 0.24), container(s, 0.275, Y + 0.103, -0.602, 0.0, "#cfc4a8", 0.24), container(s, 0.0, Y, -0.66, 0, "#b88a3a", 0.24);
    crate(s, -0.085, -0.2, 0.06, "#a07f4e", Y), crate(s, -0.02, -0.175, 0.045, "#8a6a42", Y), crate(s, -0.082, -0.198, 0.046, "#8f7044", Y + 0.05), barrel(s, -0.095, -0.28, "#7d5638", Y), barrel(s, -0.05, -0.3, "#6d4a30", Y);
    coil(s, -0.6, -0.13, Y), coil(s, 0.44, -0.135, Y), drum(s, 0.64, -0.17, "#4f6b74", Y), drum(s, 0.6, -0.185, "#8a4a34", Y);
    lorry(s, 0.36, -0.215, 0.12, 0.55, "#8d8261", Y);
    lantern(s, 0.685, 0.5, 0.19), lantern(s, -0.685, 0.5, 0.19), flood(s, -0.12, -0.5, 0.44, 0);
    // Portaldrehkran: Das Haus mit dem Ausleger dreht sich langsam
    const kx = 0.13,
      kz = -0.285;
    s.push().move(kx, Y + 0.004, kz);
    ink(s, 0.46);
    for (const x of [-0.1, 0.1]) for (const z of [-0.115, 0.115]) beam(s, [x * 1.15, 0.03, z], [x * 0.66, 0.25, z * 0.6], 0.014), fein(s, () => beam(s, [x * 1.1, 0.06, z], [x * 0.7, 0.2, -z * 0.7], 0.005, 3));
    for (const x of [-1, 1]) s.box(x * 0.115, 0.012, 0, 0.034, 0.03, 0.28, { bev: 0.006 });
    ink(s, "#2b2a29", 0, "metal");
    for (const x of [-0.115, 0.115]) for (const z of [-0.115, 0.115]) s.cyl(x - 0.012, 0.012, z, 0.014, 0.024, 6, { ax: "x" });
    ink(s, 0.58).box(0, 0.245, 0, 0.18, 0.03, 0.18, { bev: 0.006 }), ink(s, "#3c4143", 0, "metal").cyl(0, 0.275, 0, 0.062, 0.022, 8);
    s.pop();
    const k = make();
    ink(k, 0.62).box(-0.03, 0, 0, 0.2, 0.115, 0.125, { bev: 0.01 }), ink(k, "#8d9696", 0.03, "metal").box(-0.03, 0.115, 0, 0.215, 0.012, 0.14);
    ink(k, CONC, 0.03, "concrete").box(-0.155, 0.01, 0, 0.066, 0.08, 0.115, { bev: 0.008 });
    for (const g of [-1, 1]) k.col(glow(k, 0.8, 1), "pane").plate([[-0.06, 0.05, g * 0.0635], [-0.01, 0.05, g * 0.0635], [-0.01, 0.095, g * 0.0635], [-0.06, 0.095, g * 0.0635]], [0, 0, g]);
    ink(k, 0.8).box(0.075, 0.03, 0.034, 0.045, 0.062, 0.05), k.col(glow(k, 0.8, 1), "pane").plate([[0.0982, 0.045, 0.014], [0.0982, 0.045, 0.054], [0.0982, 0.086, 0.054], [0.0982, 0.086, 0.014]], [1, 0, 0]);
    ink(k, 0.72), truss(k, [0.05, 0.11, -0.02], [0.36, 0.5, -0.02], 0.032, 0.012, 5, 0.009);
    ink(k, 0.5), beam(k, [-0.1, 0.115, -0.02], [-0.02, 0.35, -0.02], 0.011), beam(k, [0.02, 0.115, -0.02], [-0.02, 0.35, -0.02], 0.009);
    ink(k, PITCH), rope(k, [-0.02, 0.35, -0.02], [0.355, 0.512, -0.02], 0, 0.003, 1), rope(k, [-0.02, 0.35, -0.02], [0.19, 0.3, -0.02], 0, 0.003, 1), rope(k, [0.37, 0.49, -0.02], [0.37, 0.2, -0.02], 0, 0.003, 1);
    ink(k, HAZ).box(0.37, 0.165, -0.02, 0.026, 0.038, 0.026), ink(k, "#a07f4e", 0, "wood").box(0.37, 0.088, -0.02, 0.07, 0.05, 0.07), ink(k, PITCH), [-1, 1].forEach((g) => beam(k, [0.37, 0.165, -0.02], [0.37 + g * 0.033, 0.138, -0.02], 0.002, 3));
    k.col("#ff4a30", "glow").ball(0.362, 0.522, -0.02, 0.009, 4);
    return hoist(s, -0.68, -0.135, 0.93, {
      sea: 1, l: 0.4,
      parts: [{ ...part(k, { ground: false }), at: [kx, Y + 0.3, kz], mv: "sway", ax: [0, 1, 0], sp: 0.5, hz: 0.12, ph: -0.35 }],
      lights: [[-0.41, 0.26, -0.13, 0.9, 1.3, 0.8, 0.36], [0.55, 0.55, -0.2, 0.9, 1.2, 0.85, 0.45]],
    });
  };

  /** Geländer im Wandsystem: Pfosten, zwei Holme; aus der Ferne nur Holm und wenige Pfosten. */
  const rail = (s, x0, x1, y, h, z, c = HAZ, m = "metal") => {
    const W = x1 - x0,
      n = Math.max(1, Math.round(W / (rich ? 0.07 : 0.15)));
    ink(s, c, 0, m);
    (rich ? bar : quad)(s, (x0 + x1) / 2, y + h - 0.006, W, 0.006, rich ? 0.006 : z, z);
    fein(s, () => (ink(s, c, 0, m), quad(s, (x0 + x1) / 2, y + h * 0.48, W, 0.0035, z + 0.003), quad(s, (x0 + x1) / 2, y, W, 0.008, z + 0.003)));
    for (let i = 0; i <= n; i++) (rich ? bar : quad)(s, x0 + 0.003 + ((W - 0.006) * i) / n, y, 0.006, h, rich ? 0.006 : z, z);
    return s;
  };
  /** Rundes Geländer mit Radius r auf Höhe y. */
  const rail2 = (s, r, y, h, c = "#4d5356", n = rich ? 14 : 8) => {
    const P = (i, v) => [Math.cos((i / n) * TAU) * r, y + v, Math.sin((i / n) * TAU) * r];
    ink(s, c, 0, "metal");
    for (let i = 0; i < n; i++) beam(s, P(i, 0), P(i, h), 0.0026, 3), beam(s, P(i, h), P(i + 1, h), 0.0036, 3), rich && beam(s, P(i, h * 0.5), P(i + 1, h * 0.5), 0.0018, 3);
    return s;
  };

  // Funkmessstation: Betonturm mit umlaufender Gitterschüssel, Leitstand, Gittermast mit Richtantennen, Kuppel
  DEF.radar = (s, id) => {
    const b = biomeOf(id),
      [c, m, trim] = { temperate: ["#b8b1a0", "concrete", "#e2dac6"], tropic: ["#c9bd9f", "plaster", "#efe6d0"], desert: ["#d0ac7c", "plaster", "#efe0c0"], arctic: ["#a7adae", "concrete", "#e9e6dc"], volcanic: ["#6b6562", "concrete", "#a8937a"] }[id],
      [tx, tz] = [0.12, -0.5],
      dark = "#3c4446",
      R = (y) => 0.142 - ((y - 0.06) / 0.36) * 0.042;
    yard(s, [[-0.68, -0.12], [-0.68, -0.46], [-0.32, -0.75], [0.32, -0.75], [0.7, -0.46], [0.7, -0.12], [0.24, -0.02], [-0.24, -0.02]], id == "volcanic" ? "#6f6965" : "#8f8a7d");
    // Turm: achteckiger Schaft auf Strebepfeilern, Band in Spielerfarbe, Umlauf
    s.push().move(tx, 0, tz).turn("y", TAU / 16);
    ink(s, CONC, 0.04, "concrete"), oct(s, [[0.205, -0.05], [0.2, 0.046], [0.17, 0.06]]);
    ink(s, c, 0.03, m), oct(s, [[R(0.055), 0.055], [R(0.42), 0.42]]);
    ink(s, 0.62), oct(s, [[R(0.27), 0.27], [R(0.27) + 0.004, 0.27], [R(0.325) + 0.004, 0.325], [R(0.325), 0.325]]);
    ink(s, trim, 0.02, m), oct(s, [[R(0.38), 0.38], [0.125, 0.425], [0.152, 0.43], [0.152, 0.448]], 1);
    rail2(s, 0.146, 0.448, 0.046, HAZ, rich ? 16 : 8);
    s.pop();
    s.push().move(tx, 0, tz);
    s.rep(8, (i) => {
      s.push().turn("y", (i * TAU) / 8);
      if (i % 2) ink(s, c, 0.05, m).side([[0.09, 0.03], [0.19, 0.03], [0.186, 0.09], [0.098, 0.32]], -0.011, 0.011);
      else if (i != 6) {
        s.turn("y", -Math.PI / 2).move(0, 0, R(0.2) * Math.cos(TAU / 16) + 0.001).turn("x", -0.115);
        if (i != 2) sash(s, { x: 0, y: 0.17, w: 0.032, h: 0.05 }, c, FRAME, { nx: 2, ny: 2, ring: trim, sill: trim, lit: 1, k: 0.8, t: -0.003, fm: "metal" });
        else port(s, { x: 0, y: 0.05, w: 0.052, h: 0.098 }, c, "#5d6b5c", { step: "#8f8a7d", trim, light: 0, t: -0.003 }), sash(s, { x: 0, y: 0.19, w: 0.032, h: 0.045 }, c, FRAME, { nx: 2, ny: 2, ring: trim, sill: trim, lit: 1, k: 0.8, t: -0.003, fm: "metal" }), sconce(s, 0, 0.158);
      }
      s.pop();
    });
    fein(s, () => ladder(s, [0.142, 0.06, 0.02], [0.112, 0.43, 0.02], 0.022, "#6d7274"));
    s.pop();
    // Leitstand: flacher Bau mit Fensterband, Dach mit Lüftern und Antennen
    const [w, d, h] = [0.5, 0.24, 0.155],
      [x, z] = [-0.33, -0.33];
    ink(s, b.stone, 0.05, "stone").box(x, -0.05, z, w + 0.02, 0.082, d + 0.02);
    walls(s, x, z, w, d, (W, i) => plain(i == 2, () => {
      const O = i == 2 ? [] : i ? [-0.06, 0.06].map((u) => ({ x: u, y: 0.082, w: 0.062, h: 0.056 })) : Array.from({ length: 5 }, (_, k) => ({ x: -0.075 + k * 0.071, y: 0.082, w: 0.06, h: 0.056 })),
        D = { x: -0.187, y: 0.034, w: 0.054, h: 0.104, m };
      ink(s, c, 0.03, m), pierce(s, W, 0.03, h, i ? O : [D, ...O]);
      for (const o of O) sash(s, { ...o, m }, c, FRAME, { nx: 2, ny: 1, ring: trim, sill: trim, lit: 0.95, k: 0.8, fm: "metal", t: 0.012 });
      if (!i) port(s, D, c, "#5d6b5c", { step: "#8f8a7d", roof: 0.6, trim }), sconce(s, -0.144, 0.13);
      ink(s, 0.62), bar(s, 0, h - 0.004, W + 0.014, 0.03, 0.009);
    }));
    s.push().move(x, 0, z), parapet(s, w, d, h + 0.004, 0.028, 0.016, c, id == "arctic" ? "#e6edf2" : "#77736a", "concrete");
    ink(s, "#8d9496", 0.03, "metal").box(-0.15, h, -0.03, 0.1, 0.05, 0.08, { bev: 0.006 });
    fein(s, () => { ink(s, "#2b2f31", 0, "metal"); for (let i = 0; i < 5; i++) quad(s, -0.15, h + 0.01 + i * 0.007, 0.08, 0.003, 0.011); });
    ink(s, "#9aa1a2", 0.03, "tin").cyl(-0.03, h, -0.05, 0.02, 0.05, 7, { cap: false }).cyl(-0.03, h + 0.05, -0.05, 0.03, 0.02, 7, { r2: 0.012 });
    ink(s, "#6d7274", 0, "metal"), beam(s, [0.06, h, 0.03], [0.06, h + 0.2, 0.03], 0.0032, 3), beam(s, [0.09, h, -0.05], [0.09, h + 0.26, -0.05], 0.0032, 3), beam(s, [0.045, h + 0.15, 0.03], [0.075, h + 0.15, 0.03], 0.0024, 3);
    ink(s, "#dcd6c6", 0.02, "metal").cyl(0.18, h + 0.07, 0, 0.012, 0.016, 7, { ax: "z", r2: 0.045 }), ink(s, dark, 0, "metal"), beam(s, [0.18, h, -0.01], [0.18, h + 0.07, 0.002], 0.006, 4);
    s.pop();
    // Gittermast mit Abspannung, Richtantennen, Querstreben in Spielerfarbe
    const [mx, mz] = [-0.22, -0.62];
    ink(s, CONC, 0.04, "concrete").box(mx, -0.05, mz, 0.17, 0.08, 0.15, { top: [0.9, 0.9] });
    ink(s, "#c9c3b2", 0.02, "metal"), truss(s, [mx, 0.03, mz], [mx, 0.46, mz], 0.05, 0.033, 4, 0.0085), ink(s, 0.62), truss(s, [mx, 0.46, mz], [mx, 0.72, mz], 0.033, 0.022, 3, 0.0085), ink(s, "#c9c3b2", 0.02, "metal"), truss(s, [mx, 0.72, mz], [mx, 0.96, mz], 0.022, 0.012, 3, 0.0075);
    ink(s, dark, 0, "metal"), beam(s, [mx, 0.95, mz], [mx, 1.07, mz], 0.0045, 4), s.col("#ff4a30", "glow").ball(mx, 1.08, mz, 0.0135, 5).ball(mx, 0.72, mz + 0.03, 0.009, 4);
    for (const [y, a, r] of [[0.6, 0.3, 0.05], [0.79, -0.5, 0.04], [0.5, -0.9, 0.04]]) s.push().move(mx, y, mz).turn("y", a), ink(s, "#dcd6c6", 0.03, "metal").cyl(0, 0, 0.034, r, 0.03, 8, { ax: "z", r2: r * 0.96 }), ink(s, 0.62), disc(s, 0, 0, r * 0.5, 0.065, 8), s.pop();
    fein(s, () => { for (const [u, v] of [[0.62, -0.42], [-0.62, -0.5], [-0.05, -0.76]]) ink(s, "#4a4e50", 0, "metal"), beam(s, [mx, 0.9, mz], [u * 0.98, 0.02, v], 0.0014, 3); });
    // Kuppel aus Dreiecksfeldern auf gemauertem Ring
    s.push().move(0.53, 0, -0.34);
    ink(s, CONC, 0.04, "concrete").cyl(0, -0.05, 0, 0.152, 0.085, 10, { cap: false }), oct(s, [[0.152, 0.035], [0.128, 0.036]], 0, 10);
    ink(s, 0.62).cyl(0, 0.034, 0, 0.132, 0.048, 10, { cap: false });
    const N = 10,
      E = (k) => [Math.cos(k * 0.392) * 0.13, 0.08 + Math.sin(k * 0.392) * 0.136],
      G = (j, i) => { const [r, y] = E(j), a = ((i + j / 2) / N) * TAU; return [Math.cos(a) * r, y, Math.sin(a) * r]; };
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < N; i++) {
        const o = G(j, i + 0.5).map((v, k) => v - (k == 1 ? 0.08 : 0));
        ink(s, "#e4dfd0", 0.05, "canvas").tri(G(j, i), G(j, i + 1), G(j + 1, i), o);
        if (j < 3) ink(s, "#d6d0be", 0.05, "canvas").tri(G(j + 1, i), G(j + 1, i + 1), G(j, i + 1), o);
        fein(s, () => (ink(s, "#a39c88", 0, "metal"), beam(s, G(j, i), G(j, i + 1), 0.0022, 3), j < 3 && (beam(s, G(j, i), G(j + 1, i), 0.0018, 3), beam(s, G(j, i + 1), G(j + 1, i), 0.0018, 3))));
      }
    wall(s, 0, 0, 0.26, 0.262, 0, () => (ink(s, CONC, 0, "concrete").box(0, 0.0, -0.016, 0.064, 0.112, 0.05), port(s.push().move(0, 0, 0.01), { x: 0, y: 0.03, w: 0.042, h: 0.074 }, CONC, 0.5, { step: "#8f8a7d", light: 0, t: -0.003 }), s.pop()));
    s.pop();
    // Kabel, Stromwagen, Kleinkram
    pipe(s, [[-0.09, 0.1, -0.36], [-0.05, 0.1, -0.38], [-0.02, 0.07, -0.44]], 0.012, "#3f4a44");
    lorry(s, 0.3, -0.165, Math.PI + 0.06, "#6d7352"), drum(s, 0.7, -0.05), drum(s, 0.74, -0.02, HAZ), crate(s, -0.7, -0.02, 0.05, "#7d8261"), sacks(s, -0.71, 0.08, 0.4, 4), flood(s, 0.67, -0.17, 0.4, 0.5);
    flora(s, b, 0.76, 0.3, 0.27), flora(s, b, -0.77, 0.32, 0.2, 2);
    if (b.snow) for (const [u, v, l, q] of [[-0.2, -0.205, 0.24, 0.07], [0.12, -0.305, 0.26, 0.09], [0.6, -0.215, 0.18, 0.08]]) drift(s, u, v, l, q, 0.045, 0, b.snow);
    // Schüssel: gewölbtes Gitter, Blick nach +x, dreht sich mit Joch, Gegengewicht und Speisehorn
    const q = make(),
      Y = 0.19,
      P = (u, v, t = 0) => {
        const k = v * 0.155 * Math.sqrt(1 - 0.6 * u * u),
          e = u * 0.33 * (1 - 0.08 * v * v);
        return [0.03 + (e * e + k * k) * 0.95 - t, Y + k, e];
      },
      n = Shape.fine > 1 ? 10 : 6,
      K = Shape.fine > 1 ? 10 : 7;
    ink(q, IRON, 0, "metal").cyl(0, 0, 0, 0.086, 0.034, 10, { r2: 0.07 });
    ink(q, 0.5);
    for (const g of [-1, 1]) q.side([[-0.075, 0.03], [0.055, 0.03], [0.022, Y + 0.02], [-0.04, Y + 0.02]], g * 0.068 - 0.009, g * 0.068 + 0.009);
    ink(q, "#8a9092", 0, "metal").cyl(-0.008, Y, -0.09, 0.02, 0.18, 7, { ax: "z" }), ink(q, CONC, 0.03, "concrete").box(-0.115, Y - 0.05, 0, 0.07, 0.09, 0.16, { bev: 0.01 }), ink(q, dark, 0, "metal").box(-0.05, Y - 0.016, 0, 0.09, 0.032, 0.1);
    q.push().move(0, Y, 0).turn("z", 0.13).move(0, -Y, 0);
    for (let j = 0; j < n; j++) for (let i = 0; i < K; i++) {
      const [a, e] = [(i / K) * 2 - 1, ((i + 1) / K) * 2 - 1],
        [f, g] = [(j + 0.16) / n, (j + 0.8) / n].map((v) => v * 2 - 1);
      Math.abs(a + e) > 1.05 ? ink(q, 0.66, 0.05) : ink(q, "#e2dccb", 0.05, "metal");
      q.plate([P(a, f), P(e, f), P(e, g), P(a, g)], [1, 0, 0], 1);
    }
    ink(q, 0.5);
    const M = Shape.fine > 1 ? 9 : 5;
    for (let i = 0; i < M; i++) q.tube([-1, -0.5, 0, 0.5, 1].map((v) => P((i / (M - 1)) * 2 - 1, v, 0.006)), i % (M - 1) ? 0.004 : 0.007, 4, { cap: false });
    for (const v of [-1, 1]) q.tube(Array.from({ length: 11 }, (_, i) => P(i / 5 - 1, v, 0.004)), 0.007, 4, { cap: false });
    ink(q, "#6d7274", 0, "metal");
    for (const u of [-0.62, 0.62]) for (const v of [-0.55, 0.55]) beam(q, [-0.03, Y + v * 0.03, u * 0.09], P(u, v, 0.006), 0.006, 4);
    beam(q, P(-0.62, 0.55, 0.01), P(-0.62, -0.55, 0.01), 0.005, 3), beam(q, P(0.62, 0.55, 0.01), P(0.62, -0.55, 0.01), 0.005, 3);
    for (const p of [P(0, -1), P(-0.5, 0.8), P(0.5, 0.8)]) beam(q, p, [0.3, Y, 0], 0.0042, 3);
    ink(q, dark, 0, "metal").cyl(0.325, Y, 0, 0.014, -0.05, 7, { ax: "x", r2: 0.028 });
    q.pop();
    return hoist(s, -0.69, -0.17, 0.92, { parts: [{ ...part(q, { ground: false }), at: [tx, 0.45, tz], mv: "spin", ax: [0, 1, 0], sp: 0.65 }], lights: [[-0.42, 0.2, -0.13, 1.1, 1.3, 0.85, 0.42], [0.62, 0.36, -0.1, 1.3, 1.2, 1, 0.65]] });
  };

  // Bohrinsel: Deck auf vier Beinen, Bohrturm mit Windschutz, Wohnblock mit Landedeck, Drehkran, Fackel, Rettungsboot
  DEF.rig = (s, id) => {
    const b = biomeOf(id),
      Y = 0.34,
      D = Y + 0.025,
      Z = -0.43,
      dark = "#3c4446";
    // Beine: Tang bis zur Flutmarke, darüber Warngelb, Streben im Kreuz
    for (const x of [-0.42, 0.42])
      for (const z of [-0.64, -0.22]) {
        ink(s, "#4b5142", 0.05, "rust").cyl(x, -1.2, z, 0.046, 1.13, 8, { cap: false });
        ink(s, "#59633f", 0.06, "rust").cyl(x, -0.07, z, 0.05, 0.12, 8, { cap: false });
        ink(s, HAZ, 0.03).cyl(x, 0.05, z, 0.044, Y - 0.06, 8, { cap: false });
        ink(s, PITCH).cyl(x, 0.12, z, 0.0452, 0.04, 8, { cap: false }).cyl(x, 0.2, z, 0.0452, 0.04, 8, { cap: false });
        ink(s, STEEL, 0, "metal").cyl(x, Y - 0.05, z, 0.06, 0.05, 8, { r2: 0.075, cap: false });
      }
    ink(s, "#8f7a3c", 0.05, "metal");
    for (const [a, c] of [[[-0.42, -0.22], [0.42, -0.22]], [[-0.42, -0.64], [0.42, -0.64]], [[-0.42, -0.64], [-0.42, -0.22]], [[0.42, -0.64], [0.42, -0.22]]])
      for (const [y, h] of [[-1.05, -0.35], [-0.35, Y - 0.03]]) beam(s, [a[0], y, a[1]], [c[0], h, c[1]], 0.0145, rich ? 6 : 4), beam(s, [c[0], y, c[1]], [a[0], h, a[1]], 0.0145, rich ? 6 : 4), h > 0 && beam(s, [a[0], 0.07, a[1]], [c[0], 0.07, c[1]], 0.011, 4);
    // Deck: Träger, Platten, Warnkante, Geländer
    ink(s, "#565c5b", 0.03, "metal").box(0, Y - 0.05, Z, 0.98, 0.05, 0.56);
    ink(s, "#7f817a", 0.03, "metal").box(0, Y, Z, 1.02, 0.025, 0.59);
    fein(s, () => { for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) ink(s, "#84867e", 0.12, "metal"), quadTop(s, -0.44 + i * 0.126, D + 0.0008, Z - 0.23 + j * 0.115, 0.121, 0.11); });
    walls(s, 0, Z, 1.02, 0.59, (W, i) => (hazard(s, 0, Y + 0.001, W, 0.022, 0.002), rail(s, -W / 2, W / 2, D, 0.052, -0.012), fein(s, () => { ink(s, "#3c4446", 0, "metal"); const n = Math.round(W * 12); for (let k = 0; k < n; k++) quad(s, ((k + 0.5) / n - 0.5) * W, Y - 0.046, 0.012, 0.04, -0.012); })));
    // Bohrturm: Unterbau, Windschutz in Spielerfarbe, Gitter bis zur Krone, Gestänge
    const [tx, tz] = [0.1, -0.47];
    ink(s, IRON, 0.03, "metal").box(tx, D, tz, 0.32, 0.075, 0.3, { bev: 0.006 });
    walls(s, tx, tz, 0.32, 0.3, (W, i) => (ink(s, dark, 0, "metal"), [-0.3, 0, 0.3].forEach((u) => (rich ? bar : quad)(s, u * W, D, 0.012, 0.075, 0.006)), rail(s, -W / 2, W / 2, D + 0.075, 0.04, -0.008)));
    const T = D + 0.075;
    walls(s, tx, tz, 0.23, 0.23, (W, i) => {
      const [y, h] = i ? [T + 0.03, 0.16] : [T + 0.1, 0.09]; // vorn bleibt der Bohrboden offen
      ink(s, 0.62), quad(s, 0, y, W * 0.97, h, 0.001), s.plate([[-W * 0.485, y, -0.002], [W * 0.485, y, -0.002], [W * 0.485, y + h, -0.002], [-W * 0.485, y + h, -0.002]], [0, 0, -1]);
      ink(s, 0.42), (rich ? bar : quad)(s, 0, y + h - 0.006, W, 0.012, 0.004, -0.001);
      fein(s, () => { ink(s, 0.5); for (let k = 0; k < 9; k++) quad(s, ((k + 0.5) / 9 - 0.5) * W * 0.95, y, 0.006, h, 0.004); });
    });
    ink(s, "#d9d2be", 0.02, "metal"), truss(s, [tx, T, tz], [tx, 0.82, tz], 0.118, 0.068, 4, 0.0115);
    ink(s, 0.66), truss(s, [tx, 0.82, tz], [tx, 1.0, tz], 0.068, 0.048, 2, 0.011);
    ink(s, "#d9d2be", 0.02, "metal"), truss(s, [tx, 1.0, tz], [tx, 1.17, tz], 0.048, 0.034, 2, 0.01);
    ink(s, dark, 0.02, "metal").box(tx, 0.81, tz, 0.17, 0.012, 0.17).box(tx, 1.165, tz, 0.1, 0.024, 0.1), ink(s, HAZ, 0, "metal").cyl(tx - 0.012, 1.21, tz, 0.022, 0.024, 7, { ax: "x" });
    walls(s, tx, tz, 0.17, 0.17, (W) => rail(s, -W / 2, W / 2, 0.822, 0.036, -0.005, "#c9c3b2"));
    beam(s, [tx, 1.18, tz], [tx, 1.26, tz], 0.003, 3), s.col("#ff4a30", "glow").ball(tx, 1.265, tz, 0.0135, 5);
    ink(s, STEEL, 0, "metal").cyl(tx, T, tz, 0.0115, 0.5, 6, { cap: false }), ink(s, HAZ, 0, "metal").box(tx, 0.72, tz, 0.05, 0.065, 0.05, { bev: 0.006 }), beam(s, [tx, 0.78, tz], [tx, 1.17, tz], 0.0032, 3);
    fein(s, () => { ink(s, "#8a8f90", 0, "metal"); for (let i = 0; i < 6; i++) beam(s, [tx + 0.05 + (i % 3) * 0.012, T, tz + 0.05 - (i >> 1) * 0.01], [tx + 0.045 + (i % 3) * 0.01, 0.8, tz + 0.045 - (i >> 1) * 0.008], 0.0042, 4); });
    // Wohnblock, darauf das Landedeck
    const [hx, hz, w, d, h] = [-0.355, -0.45, 0.27, 0.36, 0.25],
      wc = "#ddd6c4";
    walls(s, hx, hz, w, d, (W, i) => plain(i == 2, () => {
      const O = [];
      for (const y of [0.03, 0.142]) for (let k = 0; k < (i % 2 ? 4 : 3); k++) (i || y > 0.1 || k) && O.push({ x: ((k + 0.5) / (i % 2 ? 4 : 3) - 0.5) * (W - 0.03), y: D + y + 0.012, w: 0.042, h: 0.05 });
      const A = { x: -0.08, y: D + 0.004, w: 0.046, h: 0.09 };
      ink(s, wc, 0.03, "tin"), pierce(s, W, D, D + h, i ? O : [A, ...O]);
      for (const o of O) sash(s, o, wc, FRAME, { nx: 2, ny: 1, sill: "#b7b1a0", ring: "#efe9da", lit: 0.85, k: 0.85, fm: "metal", t: 0.01 });
      if (!i) port(s, A, wc, 0.5, { step: IRON, light: 0, trim: "#efe9da", t: 0.008 }), sconce(s, -0.045, D + 0.08);
      ink(s, 0.62), bar(s, 0, D + 0.108, W + 0.012, 0.024, 0.007), ink(s, "#b7b1a0", 0.02, "metal"), bar(s, 0, D + h - 0.012, W + 0.014, 0.014, 0.01);
      fein(s, () => { ink(s, mix(wc, "#6a665c", 0.35)); for (let k = 1; k < W / 0.045; k++) quad(s, k * 0.045 - W / 2, D + 0.002, 0.0022, h - 0.02, 0.0008); });
    }));
    ink(s, "#a8a392", 0.03, "metal"), quadTop(s, hx, D + h, hz, w, d);
    const V = D + h + 0.05;
    ink(s, STEEL, 0.02, "metal");
    for (const [u, v] of [[-0.1, -0.13], [0.1, -0.13], [-0.1, 0.13], [0.1, 0.13]]) beam(s, [hx + u, D + h, hz + v], [hx + u * 1.35, V, hz + v * 1.1], 0.008, 4);
    s.push().move(hx, 0, hz + 0.01).turn("y", TAU / 16);
    ink(s, 0.36), oct(s, [[0.2, V - 0.004], [0.224, V], [0.224, V + 0.014], [0.2, V + 0.0145]]), ink(s, "#4c5552", 0.03, "concrete"), oct(s, [[0.204, V + 0.0145], [0.001, V + 0.0146]]);
    s.pop();
    const y0 = V + 0.0156,
      ring = (r0, r1) => cyc(16, (a) => s.plate([[a, r0], [a + TAU / 16, r0], [a + TAU / 16, r1], [a, r1]].map(([v, r]) => [hx + Math.cos(v) * r, y0, hz + 0.01 + Math.sin(v) * r]), [0, 1, 0]));
    s.col("#e9e2cf"), ring(0.128, 0.146), quadTop(s, hx - 0.043, y0, hz + 0.01, 0.022, 0.125), quadTop(s, hx + 0.043, y0, hz + 0.01, 0.022, 0.125), quadTop(s, hx, y0, hz + 0.01, 0.066, 0.022), ink(s, HAZ), ring(0.19, 0.198);
    s.rep(8, (i) => { const a = ((i + 0.5) / 8) * TAU, p = (r, y) => [hx + Math.cos(a) * r, y, hz + 0.01 + Math.sin(a) * r]; ink(s, "#6fae7c", 0, "lamp").box(...p(0.206, V + 0.014), 0.012, 0.01, 0.012); });
    // Fangnetz am Rand
    fein(s, () => { for (let i = 0; i < 16; i++) { const p = (k, r, y) => [hx + Math.cos((k / 16) * TAU) * r, y, hz + 0.01 + Math.sin((k / 16) * TAU) * r]; ink(s, "#8a8f86", 0, "metal"), beam(s, p(i, 0.21, V + 0.006), p(i, 0.242, V + 0.016), 0.0018, 3), beam(s, p(i, 0.242, V + 0.016), p(i + 1, 0.242, V + 0.016), 0.0022, 3), beam(s, p(i, 0.226, V + 0.011), p(i + 1, 0.226, V + 0.011), 0.0012, 3); } });
    // Außentreppe, Tanks, Rohre, Kompressor, Container
    ladder(s, [hx + 0.145, D, hz + 0.13], [hx + 0.145, D + h, hz - 0.05], 0.03, "#c2952f");
    for (const z of [-0.6, -0.45]) {
      ink(s, "#dcd6c6", 0.03, "tin").cyl(0.37, D, z, 0.062, 0.14, rich ? 8 : 10, { cap: false }), ink(s, 0.62).cyl(0.37, D + 0.06, z, 0.0638, 0.032, rich ? 8 : 10, { cap: false });
      s.push().move(0.37, D + 0.14, z), ink(s, "#cfc8b6", 0.02, "tin"), oct(s, [[0.062, 0], [0.044, 0.02], [0.012, 0.028]], 1), s.pop();
      fein(s, () => (ladder(s, [0.302, D, z], [0.302, D + 0.16, z], 0.016, "#6d7274"), rail2(s.push().move(0.37, 0, z), 0.05, D + 0.148, 0.02, HAZ, 8), s.pop()));
    }
    pipe(s, [[0.37, D + 0.03, -0.52], [0.27, D + 0.03, -0.52], [0.25, D + 0.09, -0.52]], 0.012), pipe(s, [[-0.17, D, -0.64], [-0.17, D + 0.09, -0.64], [-0.06, D + 0.09, -0.64], [-0.06, D + 0.04, -0.6]], 0.014, "#4f7f86"), pipe(s, [[-0.17, D, -0.59], [-0.17, D + 0.06, -0.59], [-0.06, D + 0.06, -0.56]], 0.012, "#a8563c");
    container(s, -0.07, D, -0.215, 0.02, "#b98a35", 0.2), container(s, 0.15, D, -0.21, -0.03, "#6d8571", 0.2), drum(s, 0.29, -0.2, HAZ, D), drum(s, 0.32, -0.25, "#4f6b74", D), crate(s, -0.14, -0.31, 0.045, "#a07f4e", D);
    // Rettungsboot an Davits vor der Westseite
    ink(s, "#d67a2e", 0.03, "tin").ball(-0.565, Y - 0.012, -0.42, 0.042, rich ? 8 : 6, { sz: 2.5, sy: 0.85 }), ink(s, "#e8dfca", 0.02, "tin").box(-0.565, Y + 0.012, -0.42, 0.034, 0.022, 0.11, { top: [0.7, 0.8] });
    ink(s, HAZ, 0, "metal");
    for (const z of [-0.5, -0.34]) s.tube([[-0.5, D, z], [-0.51, D + 0.075, z], [-0.56, D + 0.08, z]], 0.0055, 4, { cap: false }), beam(s, [-0.562, D + 0.08, z], [-0.565, Y - 0.02, z], 0.0018, 3);
    // Leiter und Anleger
    ladder(s, [-0.3, -0.25, -0.15], [-0.3, Y, -0.13], 0.034, HAZ), ink(s, "#6b5a44", 0.06, "wood").box(-0.3, 0.02, -0.175, 0.2, 0.014, 0.07);
    // Fackel
    ink(s, IRON, 0, "metal"), truss(s, [0.5, D, -0.42], [0.63, 0.78, -0.38], 0.028, 0.012, 5, 0.0085), beam(s, [0.51, D, -0.42], [0.635, 0.8, -0.38], 0.006, 4), ink(s, "#2b2624", 0, "metal").cyl(0.635, 0.775, -0.38, 0.011, 0.035, 6, { r2: 0.017, cap: false });
    const f = make();
    f.col("#ff6a18", "glow").ball(0, 0.052, 0, 0.034, 7, { sy: 2, rough: 0.22 }).ball(0.012, 0.115, -0.006, 0.015, 5, { sy: 2.2, rough: 0.2 }).col("#ffc458", "glow").ball(0.004, 0.036, 0.012, 0.026, 6, { sy: 1.8, rough: 0.12 });
    // Kran: Säule fest, Führerhaus und Ausleger schwenken langsam
    const [kx, kz] = [0.43, -0.23];
    ink(s, HAZ, 0.02, "metal").cyl(kx, D, kz, 0.034, 0.13, 8, { cap: false }), ink(s, dark, 0, "metal").cyl(kx, D + 0.13, kz, 0.045, 0.012, 8);
    const k = make();
    ink(k, 0.62).box(0.012, 0, 0, 0.1, 0.07, 0.075, { bev: 0.007 }), ink(k, "#26343a", 0, "glass").box(-0.04, 0.02, 0.016, 0.012, 0.038, 0.036), ink(k, dark, 0.02, "metal").box(0.07, 0.006, 0, 0.04, 0.05, 0.07);
    ink(k, HAZ, 0.02, "metal"), truss(k, [-0.02, 0.05, 0], [-0.3, 0.27, -0.02], 0.02, 0.009, 6, 0.0068), beam(k, [0.03, 0.07, 0.024], [0.02, 0.2, 0], 0.005, 4), beam(k, [0.03, 0.07, -0.024], [0.02, 0.2, 0], 0.005, 4);
    ink(k, "#2b2d2f", 0, "metal"), beam(k, [0.02, 0.2, 0], [-0.3, 0.275, -0.02], 0.0022, 3), beam(k, [0.02, 0.2, 0], [0.08, 0.05, 0], 0.0022, 3), beam(k, [-0.3, 0.27, -0.02], [-0.3, 0.06, -0.02], 0.002, 3), k.box(-0.3, 0.035, -0.02, 0.016, 0.026, 0.012), ink(k, "#a07f4e", 0.05, "wood").box(-0.3, -0.012, -0.02, 0.06, 0.036, 0.05);
    if (b.snow) for (const [u, v, l, q, y] of [[0.02, -0.19, 0.2, 0.06, D + 0.102], [-0.2, -0.36, 0.09, 0.16, D], [0.37, -0.52, 0.12, 0.05, D]]) ink(s, b.snow, 0.01).box(u, y, v, l, 0.016, q, { top: [0.86, 0.8] });
    return hoist(s, -0.47, -0.67, 1.12, {
      sea: 1,
      y: D,
      parts: [
        { ...part(f, { ao: 0 }), at: [0.635, 0.8, -0.38], mv: "sway", ax: [0.6, 0, 1], sp: 0.12, ph: 1 },
        { ...part(k, { ground: false }), at: [kx, D + 0.142, kz], mv: "sway", ax: [0, 1, 0], sp: 0.3, hz: 0.13 },
      ],
      lights: [[0.635, 0.9, -0.38, 2.2, 2.2, 1, 0.34], [hx + 0.02, D + 0.14, -0.14, 0.9, 1.1, 0.75, 0.4]],
    });
  };

  // ---------- Hauptquartiere ----------
  /** Säule mit Basis und Kapitell, Fuß bei y; steht frei. */
  const column = (s, x, y, z, r, h, c = "#f1ead9") =>
    lay(s, x, z, 0, `saeulen${r}|${h}`, (q) => {
      const n = rich ? 8 : 6;
      slot(q, 0).cyl(0, 0.008, 0, r, h - 0.03, n, { r2: r * 0.84, cap: false });
      slot(q, 0, 0.94).box(0, 0, 0, r * 2.7, 0.009, r * 2.7).box(0, h - 0.007, 0, r * 2.9, 0.007, r * 2.9);
      slot(q, 0, 1.04).cyl(0, h - 0.024, 0, r * 0.86, 0.018, rich ? 7 : 4, { r2: r * 1.42, cap: false });
      if (rich) q.cyl(0, 0.009, 0, r * 1.26, 0.006, 7, { r2: r * 1.05, cap: false }), slot(q, 0, 0.8).cyl(0, h - 0.0275, 0, r * 0.96, 0.004, 7, { cap: false });
    }, [tone(s, c, 0.02, "matte")], y);
  /** Balustrade im Wandsystem von x0 bis x1, Fuß y; Docken aus der Ferne nur als Streifen. */
  const balus = (s, x0, x1, y, h, z, c = "#efe8d6") => {
    const W = x1 - x0,
      x = (x0 + x1) / 2,
      n = Math.max(2, Math.round(W / (rich ? 0.0185 : 0.03)));
    ink(s, c, 0.02, "plaster"), bar(s, x, y, W, h * 0.2, 0.014, z - 0.007), bar(s, x, y + h * 0.8, W + 0.004, h * 0.22, 0.018, z - 0.009);
    ink(s, mix(c, "#5a5448", 0.55), 0, "plaster"), quad(s, x, y + h * 0.2, W, h * 0.6, z - 0.004);
    ink(s, c, 0, "plaster");
    for (let i = 0; i < n; i++) (i % 9 == 0 ? quad(s, x0 + ((i + 0.5) * W) / n, y + h * 0.2, W / n, h * 0.6, z + 0.006) : quad(s, x0 + ((i + 0.5) * W) / n, y + h * 0.2, (W / n) * 0.52, h * 0.6, z + 0.003));
    return s;
  };
  /** Standbild auf Sockel, Arm erhoben; c vergoldet oder Stein. */
  const statue = (s, x, y, z, k = 1, c = "#d8a54a", a = 0) =>
    lay(s, x, z, a, "standbild", (q) => {
      slot(q, 1).box(0, 0, 0, 0.024, 0.016, 0.024, { top: [0.86, 0.86] });
      slot(q, 0).cyl(0, 0.016, 0, 0.0105, 0.03, rich ? 7 : 5, { r2: 0.0058, cap: false }).ball(0, 0.053, 0, 0.0058, rich ? 6 : 4);
      beam(q, [0.004, 0.042, 0], [0.017, 0.062, 0.003], 0.0026, 3), beam(q, [-0.004, 0.042, 0], [-0.013, 0.028, 0.006], 0.0026, 3);
      if (rich) beam(q, [0.017, 0.03, 0.003], [0.017, 0.078, 0.003], 0.0013, 3), q.ball(0.017, 0.079, 0.003, 0.0034, 4);
    }, [tone(s, c, 0, "chrome"), tone(s, "#e8e0cd", 0.02, "plaster")], y, k);
  /** Schneelage auf dem oberen Teil eines Walmdachs wie hip. */
  const hipcap = (s, x, z, w, d, y, r, c, { o = 0.03, tw = Math.max(0, w - d), td = Math.max(0, d - w), p = 1 } = {}, t = 0.5) =>
    hip(s, x, z, (w + 2 * o) * (1 - t) + tw * t, (d + 2 * o) * (1 - t) + td * t, y + r * t ** p + 0.006, r * (1 - t ** p), c, { n: 1, o: 0.006, tw, td, th: 0.03, st: 0, m: "matte" });
  /** Windrose aus farbigem Stein im Pflaster, Spitze nach Norden. */
  const compass = (s, x, z, r, y, dark = "#5b6f69", light = "#e4dbc4", gold = "#c39a4a") => {
    const P = (a, q) => [x + Math.sin(a) * q * r, y, z - Math.cos(a) * q * r];
    for (let i = 0; i < 24; i++) ink(s, i % 2 ? dark : light, 0.05, "stone").plate([P((i / 24) * TAU, 0.9), P(((i + 1) / 24) * TAU, 0.9), P(((i + 1) / 24) * TAU, 1), P((i / 24) * TAU, 1)], [0, 1, 0]);
    y += 0.0006;
    for (const [n, off, q, k] of [[4, 0.5, 0.6, 0.17], [4, 0, 0.86, 0.2]])
      for (let i = 0; i < n; i++) {
        const a = ((i + off) / 4) * TAU;
        for (const g of [-1, 1]) ink(s, g > 0 ? (off ? gold : dark) : light, 0.03, "stone").plate([P(a, q), P(a + (g * TAU) / 8, k), P(a, 0)], [0, 1, 0]);
        y += 0.0002;
      }
    return s;
  };
  /** Springbrunnen: Becken, Schale, Wasserglocke. */
  const fountain = (s, x, z, r, c = "#d9d0bc") =>
    lay(s, x, z, 0, "springbrunnen", (q) => {
      const n = 8;
      slot(q, 0).cyl(0, -0.04, 0, 1, 0.5, n, { cap: false }), oct(q, [[1.08, 0.36], [1.08, 0.48], [0.86, 0.48], [0.86, 0.3]], 0);
      ink(q, "#5f8f8c", 0.04, "wet"), q.cyl(0, 0.35, 0, 0.88, 0.01, n);
      slot(q, 0).cyl(0, 0.3, 0, 0.16, 0.5, 6, { r2: 0.1, cap: false }).cyl(0, 0.8, 0, 0.12, 0.14, n, { r2: 0.46, cap: false }).cyl(0, 0.92, 0, 0.09, 0.3, 6, { r2: 0.06, cap: false }).cyl(0, 1.2, 0, 0.06, 0.08, n, { r2: 0.24, cap: false });
      ink(q, "#8fb5b0", 0.04, "wet").cyl(0, 0.925, 0, 0.44, 0.01, n).cyl(0, 1.27, 0, 0.225, 0.008, n).cyl(0, 1.27, 0, 0.03, 0.2, 5, { r2: 0.012 });
    }, [tone(s, c, 0.02, "stone")], 0, r);
  /** Buchsbaum im Kübel. */
  const box2 = (s, b, x, z, y, k = 1) =>
    lay(s, x, z, 0, "kuebel", (q) => {
      slot(q, 0).box(0, 0, 0, 0.026, 0.02, 0.026, { top: [1.15, 1.15] });
      slot(q, 1).ball(0, 0.036, 0, 0.0185, rich ? 7 : 5, { rough: 0.08 });
      if (rich) q.ball(0, 0.058, 0, 0.0125, 6, { rough: 0.08 });
    }, [tone(s, "#d9cfb8", 0.03, "stone"), tone(s, b.leaf, 0.06, "leaf")], y, k);
  /**
   * Leuchtturm am Ort at mit Ringen in Weiß und c, Umlauf und Laterne. Liefert [brennende Linse, Licht, Ort der Flamme, dunkle Linse].
   * ray eines Modells: Ort und Stärke des Leuchtfeuers.
   */
  const pharos = (s, b, at, c) => {
    s.push().move(...at);
    const R = (y) => 0.128 - 0.05 * Math.min(1, y / 1.14) ** 0.85,
      n = rich ? 10 : 12,
      T = [0.1, 0.42, 0.57, 0.72, 0.87, 1.02, 1.12],
      w = "#ebe5d5";
    ink(s, "#a39c8c", 0.04, "stone").cyl(0, -0.05, 0, 0.165, 0.13, 8, { r2: 0.158, cap: false }), oct(s, [[0.17, 0.08], [0.17, 0.096], [0.126, 0.1]]);
    s.rep(6, (i) => ink(s, i % 2 ? c : w, 0.02, i % 2 ? undefined : "concrete").cyl(0, T[i], 0, R(T[i]), T[i + 1] - T[i], n, { r2: R(T[i + 1]), cap: false }));
    ink(s, "#d3c9b3", 0.03, "stone");
    for (const y of T.slice(1, 6)) s.cyl(0, y - 0.004, 0, R(y) + 0.0035, 0.008, n, { cap: false });
    port(s.push().move(0, 0, R(0.12) * 0.965), { x: 0, y: 0.1, w: 0.05, h: 0.1, pt: 1 }, w, 0.5, { step: "#a39c8c", light: 0, t: -0.004 }), s.pop();
    s.rep(5, (k) => {
      const y = 0.3 + k * 0.155;
      s.push().turn("y", k * 1.05 - 0.8).move(0, 0, R(y + 0.02) * 0.965);
      sash(s, { x: 0, y, w: 0.026, h: 0.05, pt: 1 }, w, "#5d4a3c", { nx: 1, ny: 2, ring: "#d3c9b3", sill: "#d3c9b3", lit: 0.9, t: -0.003 }), s.pop();
    });
    // Umlauf auf Konsolen
    ink(s, "#c9bfa8", 0.02, "stone").cyl(0, 1.1, 0, R(1.1), 0.045, n, { r2: 0.134, cap: false }), oct(s, [[0.14, 1.143], [0.14, 1.162]], 1, 12);
    fein(s, () => s.rep(12, (i) => { const a = (i / 12) * TAU; ink(s, "#b9ae96", 0.03, "stone"), beam(s, [Math.cos(a) * 0.09, 1.09, Math.sin(a) * 0.09], [Math.cos(a) * 0.13, 1.142, Math.sin(a) * 0.13], 0.007, 4); }));
    ink(s, "#39413f", 0, "metal");
    const N = rich ? 16 : 8,
      P = (r, y, i, m = N) => [Math.cos((i / m) * TAU) * r, y, Math.sin((i / m) * TAU) * r];
    for (let i = 0; i < N; i++) beam(s, P(0.132, 1.16, i), P(0.132, 1.216, i), 0.0024, 3), beam(s, P(0.132, 1.216, i), P(0.132, 1.216, i + 1), 0.0034, 3), rich && beam(s, P(0.132, 1.188, i), P(0.132, 1.188, i + 1), 0.0016, 3);
    // Laterne
    ink(s, w, 0.02, "plaster"), oct(s, [[0.078, 1.16], [0.078, 1.205]]), ink(s, "#39413f", 0, "metal"), oct(s, [[0.082, 1.203], [0.082, 1.212], [0.05, 1.213]]);
    for (let i = 0; i < 8; i++) {
      beam(s, P(0.074, 1.206, i, 8), P(0.074, 1.328, i, 8), 0.004, 4);
      fein(s, () => (beam(s, P(0.074, 1.208, i, 8), P(0.074, 1.268, i + 1, 8), 0.0014, 3), beam(s, P(0.074, 1.268, i, 8), P(0.074, 1.326, i + 1, 8), 0.0014, 3), beam(s, P(0.074, 1.268, i, 8), P(0.074, 1.268, i + 1, 8), 0.0016, 3)));
    }
    oct(s, [[0.106, 1.322], [0.108, 1.334]], 1), ink(s, c, 0.02, "tiles"), oct(s, [[0.108, 1.334], [0.084, 1.372], [0.046, 1.402], [0.02, 1.412]]);
    s.col(GOLD, "chrome"), oct(s, [[0.02, 1.408], [0.017, 1.432]], 1), s.ball(0, 1.444, 0, 0.017, 6), beam(s, [0, 1.45, 0], [0, 1.53, 0], 0.0034, 4);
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

  // Meridian: Admiralität aus hellem Stein. Säulenhalle, Kuppel aus Grünspan und Gold, Eckbauten, Leuchtturm
  DEF.hq1 = (s, id) => {
    const b = biomeOf(id),
      c = "#dcd2bb",
      w0 = "#efe8d6",
      st = "#a8a08f",
      cu = "#6ba08c",
      fr = "#44585a",
      G = 0.06,
      Z = -0.45;
    // Vorplatz mit Windrose, Terrasse, Freitreppe
    ink(s, "#b9b09c", 0.03, "stone").ext([[-0.8, -0.1], [-0.8, -0.44], [-0.4, -0.78], [0.4, -0.78], [0.8, -0.44], [0.8, -0.1], [0.4, 0.4], [0.24, 0.47], [-0.24, 0.47], [-0.4, 0.4]], -0.05, 0.014, { bev: 0.006 });
    ink(s, "#8f8778", 0.03, b.cob || "cobble").ext([[-0.68, -0.06], [0.68, -0.06], [0.355, 0.365], [0.22, 0.43], [-0.22, 0.43], [-0.355, 0.365]], 0.01, 0.0152);
    compass(s, 0, 0.19, 0.2, 0.0162);
    ink(s, st, 0.03, "stone").ext([[-0.74, -0.145], [-0.74, -0.47], [-0.42, -0.745], [0.42, -0.745], [0.74, -0.47], [0.74, -0.145]], -0.02, G, { bev: 0.006 });
    s.rep(4, (i) => ink(s, "#cfc6b2", 0.03, "stone").box(0, 0, -0.165 + i * 0.03, 0.38 + i * 0.04, 0.058 - i * 0.0125, 0.034));
    for (const g of [-1, 1]) {
      wall(s, g * 0.475, -0.16, 0.5, 0.02, 0, (W) => balus(s, -W / 2, W / 2, G, 0.042, 0));
      ink(s, w0, 0.02, "stone").box(g * 0.226, G, -0.155, 0.034, 0.05, 0.034), statue(s, g * 0.226, G + 0.05, -0.155, 0.9, "#e8e0cd", g > 0 ? Math.PI : 0);
      s.rep(4, (k) => box2(s, b, g * (0.32 + k * 0.12), -0.2, G));
    }
    /** Fassade im Wandsystem: Bogenfenster unten, Hauptgeschoss mit Giebeln, Eckquader, Kranzgesims. gap: Mitte bleibt frei. */
    const facade = (W, h, n, i, { gap = 0, mezz = 0 } = {}) =>
      plain(i == 2, () => {
        const O = [];
        for (let k = 0; k < n; k++) {
          const x = ((k + 0.5) / n - 0.5) * (W - 0.036);
          if (Math.abs(x) < gap) continue;
          O.push({ x, y: G + 0.036, w: 0.042, h: 0.084, pt: 1 }, { x, y: G + 0.172, w: 0.04, h: 0.076, t: 1 });
          if (mezz) O.push({ x, y: G + 0.294, w: 0.036, h: 0.038 });
        }
        ink(s, c, 0.02, "concrete"), pierce(s, W, G, G + h, O);
        for (const o of O) {
          sash(s, o, c, fr, { nx: 2, ny: o.pt ? 3 : 2, ring: w0, sill: w0, lit: 0.75, k: 0.75, t: 0.013 });
          if (o.t) fein(s, () => {
            const y = o.y + o.h + 0.009,
              u = o.w / 2 + 0.012;
            ink(s, w0, 0.02, "concrete").plate([[o.x - u, y, 0.008], [o.x + u, y, 0.008], [o.x, y + 0.017, 0.008]], [0, 0, 1]).plate([[o.x - u, y, 0], [o.x, y + 0.017, 0], [o.x, y + 0.017, 0.008], [o.x - u, y, 0.008]], [-0.6, 1, 0]).plate([[o.x + u, y, 0], [o.x, y + 0.017, 0], [o.x, y + 0.017, 0.008], [o.x + u, y, 0.008]], [0.6, 1, 0]).plate([[o.x - u, y, 0], [o.x + u, y, 0], [o.x + u, y, 0.008], [o.x - u, y, 0.008]], [0, -1, 0]);
          });
        }
        // Fugen im Sockelgeschoss, Pilaster darüber
        fein(s, () => { ink(s, mix(c, "#6a6252", 0.4)); for (const y of [0.028, 0.132]) quad(s, 0, G + y, W, 0.003, 0.0012); });
        ink(s, w0, 0.03, "concrete"), stab(s, 0, G + 0.144, W + 0.01, 0.012, 0.009);
        for (let k = 0; k <= n; k++) {
          const x = (k / n - 0.5) * (W - 0.036);
          if (Math.abs(x) >= gap - 0.03 && k && k < n) stab(s, x, G + 0.156, 0.013, h - 0.19, 0.006), fein(s, () => stab(s, x, G + h - 0.044, 0.019, 0.01, 0.008));
        }
        quoins(s, W, G + 0.004, G + h - 0.03, w0, 0.04);
        ink(s, w0, 0.02, "concrete"), stab(s, 0, G + h - 0.032, W + 0.012, 0.012, 0.007), bar(s, 0, G + h - 0.013, W + 0.036, 0.014, 0.019);
        fein(s, () => { ink(s, w0, 0.02, "concrete"); const m = Math.round(W / 0.024); for (let k = 0; k < m; k++) quad(s, ((k + 0.5) / m - 0.5) * W, G + h - 0.0205, 0.011, 0.0075, 0.0125); });
      });
    // Hauptbau
    const W = 0.94,
      D = 0.26,
      H = 0.29;
    ink(s, st, 0.04, "stone").box(0, G - 0.01, Z, W + 0.02, 0.03, D + 0.02);
    walls(s, 0, Z, W, D, (B, i) => {
      if (i % 2) return;
      facade(B, H, 10, i, { gap: i ? 0 : 0.17 });
      balus(s, -B / 2 + 0.1, B / 2 - 0.1, G + H + 0.001, 0.036, 0.012);
    });
    hip(s, 0, Z, W, D, G + H, 0.13, 0.56, { n: 3, o: 0.002, tw: 0.78, td: 0.05 });
    if (b.snow) hipcap(s, 0, Z, W, D, G + H, 0.13, b.snow, { o: 0.002, tw: 0.78, td: 0.05 }, 0.45);
    for (const x of [-0.33, -0.22, 0.22, 0.33]) dormer(s, { ...b, trim: w0 }, x, G + H + 0.032, Z + D / 2 - 0.012, 0, c, 0.56, 0.95);
    for (const x of [-0.38, 0.38]) (s.smoke ||= []).push(chim(s, { ...b, brick: c, stone: w0 }, x, Z - 0.03, G + H + 0.08, 0.13));
    s.smoke.pop(); // ein rauchender Kamin genügt
    // Säulenhalle
    const zp = -0.215;
    ink(s, c, 0.02, "concrete").box(0, G, Z + D / 2 + 0.02, 0.32, 0.27, 0.05);
    wall(s, 0, Z + D / 2 + 0.02, 0.32, 0.05, 0, () => {
      for (const u of [-0.1, 0.1]) sash(s, { x: u, y: G + 0.036, w: 0.042, h: 0.1, pt: 1 }, c, fr, { nx: 2, ny: 3, ring: w0, sill: w0, lit: 1, k: 0.9, t: -0.003 });
      for (const u of [-0.1, 0, 0.1]) sash(s, { x: u, y: G + 0.182, w: 0.04, h: 0.056 }, c, fr, { nx: 2, ny: 2, ring: w0, sill: w0, lit: 1, k: 0.9, t: -0.003 });
      port(s, { x: 0, y: G + 0.004, w: 0.072, h: 0.14, pt: 1 }, w0, 0.42, { two: 1, light: 0, step: w0, trim: w0, t: -0.004 });
      s.col(glow(s, 1, 1), "pane"), arch(s, 0, G + 0.108, 0.06, 0.033, 0.0062, 5);
    });
    for (let i = 0; i < 6; i++) column(s, (i - 2.5) * 0.063, G, zp + 0.035, 0.0135, 0.218, w0);
    for (const x of [-0.157, 0.157]) column(s, x, G, zp - 0.02, 0.0135, 0.218, w0);
    ink(s, w0, 0.02, "concrete").box(0, G + 0.218, zp - 0.006, 0.36, 0.022, 0.13).box(0, G + 0.24, zp - 0.006, 0.38, 0.012, 0.146);
    s.push().move(0, 0, zp - 0.006);
    ink(s, c, 0.02, "concrete").plate([[-0.176, G + 0.252, 0.064], [0.176, G + 0.252, 0.064], [0, G + 0.338, 0.064]], [0, 0, 1]);
    gable(s, 0.36, 0.13, G + 0.252, 0.088, 0.6, { n: 2, o: 0.012, oz: 0.012, th: 0.014, st: 0.004, end: w0 });
    s.col(GOLD, "chrome"), disc(s, 0, G + 0.283, 0.024, 0.066, 10), ink(s, 0.3), line(s, 0, G + 0.265, 0, G + 0.302, 0.006, 0.0675), line(s, -0.013, G + 0.294, 0.013, G + 0.294, 0.005, 0.0675), line(s, -0.017, G + 0.275, 0, G + 0.266, 0.005, 0.0675), line(s, 0.017, G + 0.275, 0, G + 0.266, 0.005, 0.0675);
    s.pop(), statue(s, 0, G + 0.35, zp + 0.05, 1.1);
    // Kuppel: Tambour mit Säulenkranz, Grünspan mit Goldrippen, Laterne
    const y0 = G + H + 0.05,
      kz = Z;
    ink(s, c, 0.02, "concrete").box(0, y0 - 0.08, kz, 0.33, 0.1, 0.25), ink(s, w0, 0.02, "concrete").box(0, y0 + 0.02, kz, 0.345, 0.012, 0.265);
    s.push().move(0, y0 + 0.032, kz);
    ink(s, c, 0.02, "concrete"), oct(s, [[0.108, 0], [0.108, 0.112]], 0, 12);
    s.rep(12, (i) => {
      const a = (i / 12) * TAU;
      column(s, Math.cos(a) * 0.121, 0.004, Math.sin(a) * 0.121, 0.0085, 0.1, w0);
      s.push().turn("y", (i + 0.5) * (TAU / 12)).move(0, 0, 0.108 * Math.cos(TAU / 24));
      sash(s, { x: 0, y: 0.022, w: 0.026, h: 0.062, pt: 1 }, c, fr, { nx: 2, ny: 2, lit: 1, k: 0.9, t: -0.002 }), s.pop();
    });
    ink(s, w0, 0.02, "concrete"), oct(s, [[0.132, 0.104], [0.138, 0.112], [0.138, 0.124], [0.122, 0.128], [0.122, 0.146]], 0, 12);
    cupola(s, 0, 0.146, 0, 0.124, cu, { sy: 1.14, rib: GOLD, m: "metal", n: 12, k: rich ? 6 : 4, top: 0 });
    ink(s, w0, 0.02, "concrete"), oct(s, [[0.034, 0.278], [0.036, 0.292], [0.026, 0.294]]);
    s.rep(8, (i) => { const a = (i / 8) * TAU; ink(s, w0, 0, "concrete"), beam(s, [Math.cos(a) * 0.025, 0.29, Math.sin(a) * 0.025], [Math.cos(a) * 0.025, 0.336, Math.sin(a) * 0.025], 0.0036, 4); });
    s.col("#ffd694", "lamp"), oct(s, [[0.015, 0.292], [0.015, 0.334]]);
    ink(s, cu, 0.02, "metal"), oct(s, [[0.034, 0.334], [0.032, 0.342], [0.02, 0.362], [0.006, 0.376]]), s.col(GOLD, "chrome").ball(0, 0.386, 0, 0.012, 6), beam(s, [0, 0.39, 0], [0, 0.45, 0], 0.003, 4);
    if (b.snow) for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, e = ((i + 1) / 12) * TAU, q = (r, y, t) => [Math.cos(t) * r, y, Math.sin(t) * r]; ink(s, b.snow, 0.01).plate([q(0.09 - (i % 3) * 0.008, 0.252 - (i % 3) * -0.006, a), q(0.09 - ((i + 1) % 3) * 0.008, 0.252 - ((i + 1) % 3) * -0.006, e), q(0.03, 0.292, e), q(0.03, 0.292, a)], [Math.cos(a), 2, Math.sin(a)]); }
    s.pop();
    // Eckbauten mit geschwungenen Hauben
    for (const g of [-1, 1]) {
      const x = g * 0.575,
        [w, d, h] = [0.22, 0.32, 0.37],
        z = -0.42;
      ink(s, st, 0.04, "stone").box(x, G - 0.01, z, w + 0.02, 0.03, d + 0.02);
      walls(s, x, z, w, d, (B, i) => {
        if (i == (g > 0 ? 3 : 1)) return ink(s, c, 0.02, "concrete"), quad(s, 0, G, B, h, 0);
        facade(B, h, i % 2 ? 3 : 2, i, { mezz: 1 });
        if (!i) banner(s, 0, G + 0.3, 0.05, 0.17, 0.014, 0.55);
      });
      hip(s, x, z, w, d, G + h, 0.13, 0.58, { n: 3, o: 0.02, tw: 0.11, td: 0.2, p: 0.72 });
      if (b.snow) hipcap(s, x, z, w, d, G + h, 0.13, b.snow, { o: 0.02, tw: 0.11, td: 0.2, p: 0.72 }, 0.62);
      dormer(s, { ...b, trim: w0 }, x, G + h + 0.03, z + d / 2 + 0.008, 0, c, 0.58, 1);
      ink(s, w0, 0.02, "concrete").box(x, G + h + 0.132, z, 0.13, 0.012, 0.22);
      walls(s, x, z, 0.118, 0.208, (B) => { ink(s, GOLD, 0, "chrome"), bar(s, 0, G + h + 0.144, B, 0.003, 0.002), fein(s, () => { ink(s, GOLD, 0, "chrome"); const n = Math.round(B / 0.014); for (let k = 0; k <= n; k++) quad(s, (k / n - 0.5) * B, G + h + 0.147, 0.0028, k % 2 ? 0.012 : 0.02, 0.001); }); });
      s.col(GOLD, "chrome");
      for (const v of [-0.095, 0.095]) s.ball(x, G + h + 0.166, z + v, 0.0095, 5), beam(s, [x, G + h + 0.17, z + v], [x, G + h + 0.21, z + v], 0.0024, 3);
      // Kanone auf der Terrasse
      lay(s, g * 0.27, -0.185, Math.PI / 2, "kanone", (q) => {
        ink(q, "#33383a", 0, "metal").cyl(-0.045, 0.034, 0, 0.0125, 0.1, 6, { ax: "x", r2: 0.0085 }), ink(q, "#6d4a34", 0, "wood").box(-0.014, 0.008, 0, 0.056, 0.018, 0.024);
        for (const u of [-1, 1]) q.cyl(-0.004, 0.0175, u * 0.017 - 0.002, 0.0175, 0.004, 7, { ax: "z" });
      }, [], G);
    }
    const [{ on, ...lens }, light, ray] = pharos(s, b, [0.3, 0, -0.655], 0.6); // brennt immer: Fällt das Hauptquartier, ist die Partie vorbei
    // Signalmast mit Flaggen auf dem Ostbau
    ink(s, "#cfc8b4", 0, "wood"), beam(s, [0.575, 0.57, -0.42], [0.575, 0.92, -0.42], 0.007), beam(s, [0.48, 0.83, -0.42], [0.67, 0.83, -0.42], 0.005);
    ["#c9a23c", "#e6dfcc", "#3c4143", "#e6dfcc", "#c9a23c", "#b8683a"].forEach((q, i) => {
      const g = i < 3 ? -1 : 1,
        y = 0.81 - (i % 3) * 0.055,
        x = 0.575 + g * (0.085 - (i % 3) * 0.018);
      ink(s, q, 0.04, "canvas").plate([[x, y, -0.415], [x + 0.04, y - 0.008, -0.41], [x + 0.04, y - 0.036, -0.41], [x, y - 0.044, -0.415]], [0, 0, 1], 1);
    });
    // Rand: Ankerdenkmal, Brunnen, Laternen, Bäume
    ink(s, st, 0.03, "stone").box(0.735, -0.04, 0.42, 0.11, 0.075, 0.09, { top: [0.85, 0.85] }).box(0.735, 0.035, 0.42, 0.08, 0.012, 0.064);
    s.col("#33393c", "metal");
    beam(s, [0.735, 0.04, 0.42], [0.735, 0.19, 0.42], 0.0095, 5), beam(s, [0.7, 0.165, 0.42], [0.77, 0.165, 0.42], 0.007, 4);
    s.tube([[0.68, 0.1, 0.42], [0.695, 0.066, 0.42], [0.735, 0.05, 0.42], [0.775, 0.066, 0.42], [0.79, 0.1, 0.42]], 0.0085, 4), s.tube(cyc(8, (a, i) => [0.735 + Math.cos((i / 7) * TAU) * 0.013, 0.203 + Math.sin((i / 7) * TAU) * 0.013, 0.42]), 0.003, 3, { cap: false });
    fountain(s, -0.74, 0.42, 0.075);
    for (const g of [-1, 1]) lantern(s, g * 0.655, 0.02, 0.2), flora(s, b, g * 0.75, 0.2, 0.24, id == "temperate" ? 1 : 0), flora(s, b, g * 0.745, 0.03, 0.2, id == "temperate" ? 1 : 0);
    return hoist(s, -0.38, -0.5, 1.42, {
      y: 0.42,
      l: 0.58,
      h: 0.33,
      art: 1,
      parts: [lens],
      lights: [light.map((v, i) => (i > 3 ? v * 0.55 : v)), [0, 0.22, -0.12, 1.2, 1.1, 0.75, 0.38], [0, 0.62, -0.2, 0.8, 0.9, 0.65, 0.35]],
      ray: [...ray, 0.5],
    });
  };

  /** Kette von a nach b, hängt um sag durch; Glieder erst in der Nähe. */
  const chain = (s, a, b, sag = 0.05, r = 0.007, c = "#33363a") => {
    const at = (t) => a.map((v, k) => v + (b[k] - v) * t - (k == 1 ? sag * 4 * t * (1 - t) : 0)),
      l = Math.hypot(...a.map((v, k) => b[k] - v)) + sag,
      n = Math.round(l / (r * 2.6));
    ink(s, c, 0.03, "metal");
    if (!rich) return s.tube(Array.from({ length: 7 }, (_, i) => at(i / 6)), r * 0.6, 3, { cap: false });
    return fein(s, () => {
      for (let i = 0; i < n; i++) {
        const [p, q] = [at(i / n), at((i + 1.35) / n)],
          d = unit(q.map((v, k) => v - p[k])),
          u = unit(cross(d, i % 2 ? [0, 1, 0] : [1, 0.2, 0.3])),
          o = (v, g) => v.map((x, k) => x + u[k] * g * r * 0.62);
        for (const g of [-1, 1]) s.tube([o(p, g * 0.4), o(p.map((v, k) => v + (q[k] - v) * 0.25), g), o(p.map((v, k) => v + (q[k] - v) * 0.75), g), o(q, g * 0.4)], r * 0.3, 3, { cap: false });
      }
    });
  };
  /** Nietenreihe im Wandsystem. */
  const rivets = (s, x0, x1, y, z, n = Math.round((x1 - x0) / 0.024)) =>
    fein(s, () => { ink(s, "#2b2d2f", 0, "metal"); for (let i = 0; i < n; i++) { const x = x0 + ((i + 0.5) * (x1 - x0)) / n; s.tri([x - 0.0032, y - 0.0024, z], [x + 0.0032, y - 0.0024, z], [x, y, z + 0.003], [0, -0.4, 1]).tri([x - 0.0032, y - 0.0024, z], [x, y, z + 0.003], [x, y + 0.0036, z], [-0.6, 0.4, 1]).tri([x + 0.0032, y - 0.0024, z], [x, y, z + 0.003], [x, y + 0.0036, z], [0.6, 0.4, 1]); } });
  /** Ofenmaul im Wandsystem: gemauerter Bogen, Glut, Rost aus Eisenstäben. */
  const maw = (s, x, y, w, h, hot = "#ff6a1c") =>
    stick(s, x, y, `ofen${w}|${h}`, (q) => {
      ink(q, "#3a3634", 0.04, "stone");
      for (let i = 0; i < 7; i++) {
        const [a, e] = [(i / 7) * Math.PI, ((i + 1) / 7) * Math.PI],
          p = (t, r) => [Math.cos(t) * (w / 2 + r), h - w / 2 + Math.sin(t) * (w / 2 + r), 0.007];
        ink(q, "#4a4441", 0.14, "stone").plate([p(a + 0.02, 0), p(e - 0.02, 0), p(e - 0.02, 0.02), p(a + 0.02, 0.02)], [0, 0, 1]);
      }
      for (const g of [-1, 1]) for (let i = 0; i < 3; i++) ink(q, "#4a4441", 0.14, "stone"), quad(q, g * (w / 2 + 0.01), ((h - w / 2) * i) / 3, 0.02, (h - w / 2) / 3 - 0.002, 0.007);
      slot(q, 0), arch(q, 0, 0, w, h, 0.0015, 7);
      slot(q, 1), quad(q, 0, 0, w * 0.9, h * 0.3, 0.0022);
      ink(q, "#1f1c1b", 0, "metal");
      const n = rich ? 5 : 3;
      for (let i = 0; i < n; i++) { const u = ((i + 0.5) / n - 0.5) * w; (rich ? bar : quad)(q, u, 0, w * 0.075, h - w * 0.5 + Math.sqrt(Math.max(0, w * w * 0.25 - u * u)), 0.005, 0.003); }
      quad(q, 0, h * 0.42, w, w * 0.07, 0.0085);
    }, [tone(s, hot, 0, "glow"), tone(s, "#ffb050", 0, "glow")]);

  // Cinder: Hütte und Festung aus schwarzem Stahl. Hochofen mit Gicht und Winderhitzern, Bergfried mit laufendem Zahnrad, Geschütztürme
  DEF.hq2 = (s, id) => {
    const b = biomeOf(id),
      c = "#565250",
      c2 = "#454140",
      st = "#3f4548",
      cu = "#8a5638",
      HOT = "#ff6a1c",
      Z = -0.44;
    // Hof aus Eisenplatten, Glutrinnen vom Abstich zur Schlackengrube
    ink(s, "#4d4a47", 0.03, "stone").ext([[-0.82, -0.1], [-0.82, -0.44], [-0.4, -0.77], [0.4, -0.77], [0.82, -0.44], [0.82, -0.1], [0.42, 0.38], [0.24, 0.46], [-0.24, 0.46], [-0.42, 0.38]], -0.05, 0.014, { bev: 0.006 });
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) ink(s, "#5b5a58", 0.12, "metal"), quadTop(s, (i - 2) * 0.13, 0.0152 + ((i + j) % 2) * 0.0008, 0.02 + j * 0.13, 0.126, 0.126);
    fein(s, () => { ink(s, "#2b2d2f", 0, "metal"); for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) for (const u of [-1, 1]) for (const v of [-1, 1]) quadTop(s, (i - 2) * 0.13 + u * 0.052, 0.0168, 0.02 + j * 0.13 + v * 0.052, 0.008, 0.008); });
    embers(s, [[0.29, -0.2], [0.36, -0.08], [0.375, 0.1], [0.36, 0.26]], 0.024), embers(s, [[-0.29, -0.2], [-0.36, -0.08], [-0.375, 0.1], [-0.36, 0.26]], 0.024);
    // Sockelmassiv: schräge Panzerwände, Strebepfeiler, Wehrgang
    ink(s, c, 0.03, "concrete").box(0, -0.05, Z, 1.14, 0.38, 0.46, { top: [0.95, 0.88] });
    ink(s, 0.5).box(0, 0.33, Z, 1.11, 0.036, 0.43, { bev: 0.006 });
    ink(s, st, 0.04, "metal"), tub(s, 0, 0.366, Z, 1.06, 0.05, 0.39, 0.03, 0.035, "#3f3c3a");
    walls(s, 0, Z, 1.14, 0.46, (W, i) => {
      s.push().turn("x", -0.072);
      const n = i % 2 ? 2 : 6;
      for (let k = 0; k <= n; k++) {
        const u = (k / n - 0.5) * (W - 0.12);
        if (i == 0 && Math.abs(u) < 0.15) continue;
        ink(s, c2, 0.05, "concrete").side([[u - 0.024, -0.03], [u + 0.024, -0.03], [u + 0.016, 0.31], [u - 0.016, 0.31]], -0.02, 0.032);
        ink(s, st, 0, "metal"), bar(s, u, 0.236, 0.036, 0.05, 0.036), rivets(s, u - 0.016, u + 0.016, 0.248, 0.036, 2), rivets(s, u - 0.016, u + 0.016, 0.272, 0.036, 2);
      }
      ink(s, st, 0.02, "metal"), stab(s, 0, 0.2, W * 0.97, 0.016, 0.004), stab(s, 0, 0.03, W, 0.03, 0.006), rivets(s, -W / 2 + 0.05, W / 2 - 0.05, 0.208, 0.004);
      if (i == 2) for (const u of [-0.31, 0, 0.31]) maw(s, u, 0.06, 0.09, 0.1);
      s.pop();
    });
    // Zinnen auf dem Wehrgang
    walls(s, 0, Z, 1.06, 0.39, (W, i) => plain(i == 2, () => { const n = i % 2 ? 4 : 10; ink(s, st, 0.05, "metal"); for (let k = 0; k < n; k++) (rich || i != 2) && s.box(((k + 0.5) / n - 0.5) * W, 0.414, -0.014, (W / n) * 0.56, 0.026, 0.03); }));
    // Tor aus Panzerplatten, daneben Ofenmäuler
    wall(s, 0, Z, 1.14, 0.46, 0, () => {
      ink(s, st, 0.03, "metal").side([[-0.165, -0.02], [0.165, -0.02], [0.165, 0.2], [0.11, 0.27], [-0.11, 0.27], [-0.165, 0.2]], -0.04, 0.034, { bev: 0.008 });
      ink(s, "#1b1918"), quad(s, 0, 0.0, 0.226, 0.182, 0.0345);
      s.rep(4, (k) => (ink(s, 0.46, 0.06), bar(s, -0.081 + k * 0.054, 0.012, 0.05, 0.148, 0.006, 0.035)));
      fein(s, () => { for (let k = 0; k < 4; k++) for (const y of [0.05, 0.125]) ink(s, "#33383a", 0, "metal"), stab(s, -0.081 + k * 0.054, y, 0.05, 0.012, 0.003, 0.041); });
      hazard(s, 0, 0.004, 0.216, 0.024, 0.0425);
      s.col(HOT, "glow"), quad(s, 0, 0.17, 0.2, 0.01, 0.036);
      ink(s, 0.62), bar(s, 0, 0.198, 0.24, 0.03, 0.004, 0.034), ink(s, GOLD, 0, "chrome"), oct(s.push().move(0, 0.213, 0.042).turn("x", Math.PI / 2), [[0.022, 0], [0.018, 0.004]], 1), s.pop();
      for (const g of [-1, 1]) {
        s.col(glow(s, 1, 1), "pane"), s.box(g * 0.139, 0.12, 0.04, 0.02, 0.036, 0.014), ink(s, "#2b2d2f", 0, "metal").box(g * 0.139, 0.156, 0.042, 0.028, 0.006, 0.022).box(g * 0.139, 0.114, 0.042, 0.028, 0.006, 0.022);
        rivets(s, g * 0.139 - 0.02, g * 0.139 + 0.02, 0.18, 0.034, 2), rivets(s, g * 0.139 - 0.02, g * 0.139 + 0.02, 0.05, 0.034, 2);
        for (const u of [0.262, 0.43]) maw(s, g * u, 0.034, 0.1, 0.13, u > 0.3 ? "#f05a18" : HOT);
        banner(s, g * 0.346, 0.33, 0.05, 0.2, 0.034, 0.55);
      }
    });
    // Eckbastionen mit Zwillingsgeschützen
    for (const g of [-1, 1]) {
      s.push().move(g * 0.63, 0, -0.33);
      s.push().turn("y", TAU / 16);
      ink(s, c, 0.04, "concrete"), oct(s, [[0.175, -0.05], [0.145, 0.28]]), ink(s, st, 0.03, "metal"), oct(s, [[0.158, 0.28], [0.16, 0.316], [0.15, 0.32]], 1), ink(s, 0.6), oct(s, [[0.1665, 0.1], [0.163, 0.14]]);
      s.rep(8, (i) => {
        s.push().turn("y", ((i + 0.5) / 8) * TAU).move(0, 0, 0.15 * Math.cos(TAU / 16));
        ink(s, "#141211"), quad(s, 0, 0.196, 0.06, 0.018, 0.0125), s.col(HOT, "glow"), i % 2 || quad(s, 0, 0.2, 0.03, 0.007, 0.0135);
        ink(s, st, 0.03, "metal"), rich && (stab(s, 0, 0.216, 0.076, 0.008, 0.016), rivets(s, -0.05, 0.05, 0.3, 0.006, 4)), s.pop();
      });
      s.pop();
      ink(s, "#33383a", 0, "metal").cyl(0, 0.318, 0, 0.09, 0.018, 8);
      s.turn("y", g > 0 ? 0.75 : 2.4);
      ink(s, 0.62).side([[-0.085, 0.336], [0.06, 0.336], [0.075, 0.362], [0.045, 0.4], [-0.075, 0.404], [-0.092, 0.38]], -0.064, 0.064, { bev: 0.012 });
      ink(s, "#26282a", 0, "metal");
      for (const z of [-0.03, 0.03]) s.cyl(0.05, 0.37, z, 0.0165, 0.05, 6, { ax: "x", r2: 0.013 }).cyl(0.09, 0.37, z, 0.0105, 0.12, 6, { ax: "x", r2: 0.0095 }).cyl(0.2, 0.37, z, 0.0155, 0.024, 6, { ax: "x" });
      ink(s, 0.5).cyl(-0.03, 0.4, 0.024, 0.022, 0.014, 7), ink(s, "#26282a", 0, "metal"), beam(s, [-0.06, 0.4, -0.03], [-0.06, 0.5, -0.03], 0.002, 3);
      s.pop();
    }
    // Bergfried
    const [bx, bz] = [-0.2, -0.47];
    s.push().move(bx, 0, bz);
    ink(s, c, 0.03, "concrete").box(0, 0.36, 0, 0.44, 0.31, 0.31, { top: [0.88, 0.88] });
    ink(s, 0.55).box(0, 0.66, 0, 0.42, 0.032, 0.3, { bev: 0.008 }), ink(s, st, 0.03, "metal").box(0, 0.69, 0, 0.45, 0.014, 0.33);
    ink(s, c2, 0.03, "concrete").box(0, 0.704, 0, 0.37, 0.1, 0.25, { top: [0.9, 0.86] });
    walls(s, 0, 0, 0.355, 0.236, (W, i) => plain(i == 2, () => {
      ink(s, "#1b1918"), quad(s, 0, 0.728, W * 0.86, 0.042, 0.003);
      const n = i % 2 ? 4 : 6;
      s.rep(n, (k) => (s.col(glow(s, 1, 0.9), "pane"), quad(s, ((k + 0.5) / n - 0.5) * W * 0.84, 0.733, ((W * 0.84) / n) * 0.8, 0.032, 0.006)));
      ink(s, st, 0, "metal"), bar(s, 0, 0.77, W * 0.94, 0.012, 0.024);
    }));
    ink(s, 0.6).box(0, 0.8, 0, 0.36, 0.026, 0.24, { bev: 0.01 });
    walls(s, 0, 0, 0.425, 0.295, (W, i) => plain(i == 2, () => {
      for (const g of [-1, 1]) ink(s, c2, 0.04, "concrete").side([[g * W * 0.42 - 0.026, 0.36], [g * W * 0.42 + 0.026, 0.36], [g * W * 0.42 + 0.02, 0.64], [g * W * 0.42 - 0.02, 0.655]], -0.05, 0.032), rivets(s, g * W * 0.42 - 0.02, g * W * 0.42 + 0.02, 0.6, 0.032, 2);
      if (i) for (const y of [0.45, 0.54]) ink(s, "#1b1918"), quad(s, 0, y - 0.006, W * 0.44, 0.034, -0.006), s.col(HOT, "glow"), quad(s, 0, y, W * 0.4, 0.02, -0.004);
      else {
        // Feuerraum hinter dem Zahnrad
        ink(s, st, 0.03, "metal").cyl(0, 0.525, -0.012, 0.142, 0.018, 8, { ax: "z", r2: 0.136 }), s.col("#e2541a", "glow"), disc(s, 0, 0.525, 0.112, 0.0075, 12), s.col("#ffb050", "glow"), disc(s, 0, 0.525, 0.05, 0.0085, 10);
        fein(s, () => { ink(s, "#2b2d2f", 0, "metal"); for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; s.box(Math.cos(a) * 0.127, 0.525 + Math.sin(a) * 0.127 - 0.004, 0.007, 0.008, 0.008, 0.006); } });
      }
    }));
    // Antennen, Scheinwerfer
    ink(s, "#6d7274", 0, "metal"), beam(s, [0.12, 0.82, 0.02], [0.12, 0.99, 0.02], 0.005), beam(s, [0.15, 0.82, -0.05], [0.15, 0.94, -0.05], 0.004), beam(s, [0.09, 0.93, 0.02], [0.15, 0.93, 0.02], 0.003, 3), s.col("#ff4a30", "glow").ball(0.12, 0.995, 0.02, 0.01, 4);
    ink(s, st, 0, "metal").cyl(-0.07, 0.84, 0.05, 0.02, 0.05, 7, { ax: "z", r2: 0.032 }).box(-0.07, 0.82, 0.08, 0.012, 0.02, 0.012), s.col(glow(s, 1, 1), "pane"), disc(s.push().move(-0.07, 0.84, 0.1005), 0, 0, 0.028, 0, 10), s.pop();
    s.pop();
    // Hochofen: Gestell mit Windformen, Ringleitung, Schacht mit Bändern, Gicht mit Glut
    const [fx, fz] = [0.21, -0.5],
      N = rich ? 10 : 12,
      ring = (y, h, r, r2, k, m) => ink(s, k, 0.03, m).cyl(0, y, 0, r, h, N, { r2, cap: false });
    s.push().move(fx, 0, fz);
    ring(0.36, 0.12, 0.17, 0.165, "#5a4038", "brick"), ring(0.48, 0.07, 0.165, 0.188, c2, "metal"), ring(0.55, 0.3, 0.188, 0.142, "#4a4644", "metal"), ring(0.85, 0.07, 0.146, 0.138, 0.62), ring(0.92, 0.16, 0.136, 0.112, "#4a4644", "metal"), ring(1.08, 0.06, 0.117, 0.113, 0.62), ring(1.14, 0.08, 0.11, 0.104, "#3a3634", "metal"), ring(1.22, 0.05, 0.106, 0.148, st, "metal");
    for (const [y, r] of [[0.545, 0.193], [0.65, 0.176], [0.75, 0.161], [1.0, 0.128]]) ink(s, st, 0.02, "metal").cyl(0, y, 0, r, 0.014, N, { r2: r - 0.002, cap: false });
    s.tube(cyc(13, (a, i) => [Math.cos((i / 12) * TAU) * 0.212, 0.475, Math.sin((i / 12) * TAU) * 0.212]), 0.0175, rich ? 7 : 5, { cap: false });
    s.rep(8, (i) => {
      const a = ((i + 0.5) / 8) * TAU,
        p = (r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
      ink(s, st, 0.02, "metal"), beam(s, p(0.212, 0.466), p(0.166, 0.42), 0.009, rich ? 5 : 3), ink(s, c2, 0.04, "metal"), beam(s, p(0.215, 0.36), p(0.196, 0.55), 0.011);
      s.push().turn("y", (i / 8) * TAU).move(0, 0, 0.1695), s.col(i % 2 ? HOT : "#ff8a30", "glow"), quad(s, 0, 0.388, 0.03, 0.022, 0), ink(s, "#2b2523", 0, "metal"), rich && stab(s, 0, 0.412, 0.044, 0.008, 0.008), s.pop();
    });
    for (let i = 0; i < 12; i++) {
      const [a, e] = [(i / 12) * TAU, ((i + 1) / 12) * TAU],
        p = (r, y, t) => [Math.cos(t) * r, y, Math.sin(t) * r];
      ink(s, "#3a3533", 0.05, "metal").plate([p(0.148, 1.27, a), p(0.148, 1.27, e), p(0.112, 1.274, e), p(0.112, 1.274, a)], [0, 1, 0]);
      s.col("#ff8330", "glow").plate([p(0.112, 1.274, a), p(0.112, 1.274, e), p(0.098, 1.232, e), p(0.098, 1.232, a)], [-Math.cos(a), 0.2, -Math.sin(a)]);
    }
    s.col("#ffa648", "glow").plate(cyc(12, (a) => [Math.cos(a) * 0.1, 1.236, Math.sin(a) * 0.1]), [0, 1, 0]);
    // Glutschlitze im Schacht, Laufstege mit Geländer
    s.rep(7, (k) => { s.push().turn("y", (k - 3) * 0.52).move(0, 0, 0.1675), ink(s, "#1f1c1b"), quad(s, 0, 0.592, 0.032, 0.1, 0.006), s.col(HOT, "glow"), quad(s, 0, 0.6, 0.018, 0.084, 0.009), s.pop(); });
    for (const [y, r] of [[0.84, 0.176], [1.14, 0.146]]) {
      ink(s, "#4d5356", 0.02, "metal"), oct(s, [[r - 0.03, y], [r, y], [r, y + 0.006], [r - 0.04, y + 0.006]], 0, 12);
      for (let i = 0; i < 12; i++) { const p = (k, v) => [Math.cos((k / 12) * TAU) * r, v, Math.sin((k / 12) * TAU) * r]; beam(s, p(i, y), p(i, y + 0.036), 0.0024, 3), beam(s, p(i, y + 0.036), p(i + 1, y + 0.036), 0.0024, 3); }
    }
    s.pop();
    // Schrägaufzug mit Hund, Fallrohr zum Staubsack
    ink(s, "#6b4a3a", 0.05, "metal"), truss(s, [0.62, 0.4, -0.6], [0.3, 1.24, -0.53], 0.026, 0.022, 7, 0.0075);
    s.push().move(0.47, 0.83, -0.567).turn("z", 1.21), ink(s, 0.6).box(0, -0.012, 0, 0.06, 0.04, 0.05), s.col("#ff8330", "glow").box(0, 0.026, 0, 0.044, 0.008, 0.036), s.pop();
    pipe(s, [[0.13, 1.18, -0.5], [0.06, 1.3, -0.56], [0.0, 1.24, -0.62], [0.0, 0.92, -0.66]], 0.026, cu);
    // Winderhitzer: drei Türme mit Hauben
    for (const [x, z, h, r] of [[-0.06, -0.7, 0.94, 0.062], [0.09, -0.725, 0.84, 0.058], [-0.42, -0.66, 0.6, 0.05]]) {
      ink(s, "#4f4b49", 0.04, "metal").cyl(x, 0.3, z, r, h - 0.3, N, { cap: false }), ink(s, 0.6).cyl(x, h - 0.16, z, r + 0.002, 0.05, N, { cap: false });
      ink(s, st, 0.02, "metal").cyl(x, h - 0.02, z, r + 0.006, 0.02, N, { cap: false }).cyl(x, h * 0.62, z, r + 0.004, 0.012, N, { cap: false });
      s.push().move(x, h, z), ink(s, "#5d5855", 0.03, "metal"), oct(s, [[r + 0.004, 0], [r * 0.82, r * 0.5], [r * 0.4, r * 0.78], [r * 0.16, r * 0.84], [r * 0.16, r * 1.3]], 1, 10), s.pop();
    }
    // Schlote mit Glutrand auf der Westseite
    for (const [x, z, h] of [[-0.49, -0.55, 0.98], [-0.49, -0.4, 0.82]]) {
      ink(s, "#4a4240", 0.05, "brick").cyl(x, 0.36, z, 0.05, h - 0.36, N, { r2: 0.034, cap: false }), ink(s, 0.62).cyl(x, h - 0.2, z, 0.0425, 0.05, N, { r2: 0.0405, cap: false });
      ink(s, "#2b2624", 0.02, "metal").cyl(x, h - 0.03, z, 0.036, 0.034, N, { r2: 0.044, cap: false }), s.col("#ff7a28", "glow").cyl(x, h - 0.006, z, 0.036, 0.001, 7);
      (s.smoke ||= []).push([x, h + 0.02, z]);
    }
    s.smoke.unshift([fx, 1.3, fz]);
    pipe(s, [[0.47, 0.4, -0.34], [0.47, 0.5, -0.36], [0.44, 0.55, -0.42], [0.38, 0.55, -0.46]], 0.024, cu), pipe(s, [[0.02, 0.44, -0.3], [0.02, 0.44, -0.24], [0.02, 0.34, -0.235]], 0.018, cu);
    // Ketten vom Bergfried zu den Bastionen
    chain(s, [bx - 0.2, 0.66, -0.36], [-0.62, 0.4, -0.27], 0.05, 0.0085), chain(s, [bx + 0.2, 0.62, -0.32], [0.6, 0.4, -0.25], 0.08, 0.0085);
    // Rand: Panzersperren, Erz und Kohle, Feuerkörbe
    ink(s, "#4d413b", 0.06, "rust");
    for (const x of [-0.74, 0.74]) for (const [u, v] of [[0.06, 0.035], [-0.06, 0.035], [0, -0.065]]) beam(s, [x - u, 0, 0.42 - v], [x + u, 0.12, 0.42 + v], 0.012);
    heap(s, 0.75, 0.16, 0.05, "#26241f"), heap(s, -0.75, 0.16, 0.055, "#6d4436"), brazier(s, -0.69, -0.03), brazier(s, 0.69, -0.03);
    if (b.snow) for (const [x, z, w, d, y] of [[bx, bz, 0.32, 0.2, 0.827], [0.45, -0.3, 0.16, 0.08, 0.382], [-0.02, -0.29, 0.3, 0.05, 0.382]]) ink(s, b.snow, 0.01).box(x, y, z, w, 0.018, d, { top: [0.92, 0.86] });
    // Zahnrad vor der Glut
    const w = make(),
      K = 24,
      Q = (i, r, z) => [Math.cos((i / K) * TAU) * r, Math.sin((i / K) * TAU) * r, z];
    w.rep(K, (i) => {
      const r = i % 2 ? 0.155 : 0.125,
        a = Q(i + (i % 2 ? 0.12 : -0.12), r, 0),
        e = Q(i + (i % 2 ? 0.88 : 1.12), r, 0),
        f = (p, z) => [p[0], p[1], z],
        o = Q(i + 0.5, 1, 0);
      ink(w, 0.68, 0.05).plate([Q(i, 0.084, 0.018), Q(i + 1, 0.084, 0.018), f(e, 0.018), f(a, 0.018)], [0, 0, 1]);
      ink(w, 0.42, 0.05).plate([f(a, 0.018), f(e, 0.018), f(e, -0.012), f(a, -0.012)], o).plate([Q(i, 0.084, 0.018), Q(i + 1, 0.084, 0.018), Q(i + 1, 0.084, -0.012), Q(i, 0.084, -0.012)], o.map((v) => -v));
      if (i % 2) for (const [u, g] of [[0.88, 3], [0.12, -3]]) w.plate([f(u > 0.5 ? e : a, 0.018), f(u > 0.5 ? e : a, -0.012), f(Q(i + u, 0.125, 0), -0.012), f(Q(i + u, 0.125, 0), 0.018)], Q(i + 0.5 + g, 1, 0));
    });
    w.rep(3, (i) => (w.push().turn("z", (i * Math.PI) / 3), ink(w, 0.58).box(0, -0.0125, 0.003, 0.17, 0.025, 0.022), w.pop()));
    ink(w, GOLD, 0, "chrome").cyl(0, 0, 0, 0.034, 0.026, 7, { ax: "z", bev: 0.006 });
    if (rich) ink(w, "#2b2d2f", 0, "metal"), w.rep(8, (i) => { const a = (i / 8) * TAU; w.cyl(Math.cos(a) * 0.104, Math.sin(a) * 0.104, 0.016, 0.0065, 0.006, 5, { ax: "z" }); });
    return hoist(s, -0.33, -0.55, 1.42, {
      y: 0.7,
      l: 0.5,
      h: 0.32,
      art: 2,
      parts: [{ ...part(w, { ground: false }), at: [bx, 0.525, bz + 0.166], mv: "spin", ax: [0, 0, 1], sp: 0.5 }],
      lights: [[fx, 1.36, fz, 2.4, 2.4, 0.9, 0.28], [0.34, 0.16, -0.08, 1.3, 1.9, 0.7, 0.2], [-0.34, 0.16, -0.08, 1.3, 1.8, 0.65, 0.18]],
    });
  };

  // Leuchtturm auf der Klippe mit Wärterhaus; seine Lampe brennt nur, solange Meridian ihn hält
  DEF.lighthouse = (s, id) => {
    const b = biomeOf(id);
    cliff(s, id, [[0.2, -0.47, 0.27, 0.13], [-0.27, -0.45, 0.3, 0.1], [0.5, -0.36, 0.14, 0.09], [-0.02, -0.24, 0.1, 0.05]], { flat: 0.6, pk: 0.6 });
    ink(s, b.pave, 0.03, b.cob || "cobble").ext([[-0.46, -0.3], [-0.46, -0.54], [0.22, -0.64], [0.3, -0.36]], 0.02, 0.085);
    const [lens, light, ray, out] = pharos(s, b, [0.2, 0.05, -0.47], 0.62);
    house(s, b, -0.24, -0.44, 0.25, 0.17, 1, { ew: 1, y: 0.075, roof: 0.62, ch: 1 });
    // Mauer mit Pforte, Stufen, Tonnen mit Lampenöl, Bank, Ruderboot am Ufer
    fence(s, [[-0.43, -0.262], [-0.2, -0.242]], 0.06, b.stone), fence(s, [[0.15, -0.242], [0.43, -0.262]], 0.06, b.stone);
    for (const x of [-0.19, 0.14]) ink(s, mix(b.stone, "#efe6d2", 0.35), 0.04, "stone").box(x, -0.03, -0.24, 0.044, 0.125, 0.044), s.box(x, 0.095, -0.24, 0.054, 0.01, 0.054).box(x, 0.105, -0.24, 0.03, 0.018, 0.03, { top: [0.4, 0.4] });
    s.rep(3, (i) => ink(s, b.stone, 0.05, "stone").box(-0.025, 0, -0.235 - i * 0.028, 0.22 - i * 0.02, 0.026 + i * 0.026, 0.03));
    drum(s, 0.04, -0.34, "#4f6b5a", 0.085), drum(s, 0.09, -0.325, HAZ, 0.085), crate(s, -0.05, -0.55, 0.05, "#a07f4e", 0.085);
    lantern(s, -0.42, -0.2, 0.19), skiff(s, -0.76, 0.16, 1.2, "#6f8a72"), coil(s, -0.7, 0.24), flora(s, b, 0.77, 0.1, 0.22, 2);
    return hoist(s, -0.53, -0.36, 1, { y: 0.02, l: 0.5, h: 0.3, parts: [lens, out], lights: [[...light, 1], [-0.2, 0.3, -0.2, 1.1, 1.1, 0.7, 0.3]], ray });
  };

  // Torhaus des Gezeitenbrechers: zwei Pfeiler mit Hubtor, darüber das Maschinenhaus, davor das Ventilrad.
  // Das Tor hebt sich, sobald es Meridian gehört.
  DEF.gatehouse = (s, id) => {
    const b = biomeOf(id),
      [c, trim] = { temperate: ["#a9a292", "#d9d0ba"], tropic: ["#a89f88", "#e0d6bc"], desert: ["#bf9d72", "#e6d3ae"], arctic: ["#98a0a4", "#dfe2de"], volcanic: ["#67615f", "#a8937a"] }[id],
      dark = "#3c4446",
      Z = -0.47,
      X = 0.4;
    ink(s, "#8d8778", 0.03, "stone").ext([[-0.72, -0.16], [-0.72, -0.46], [-0.34, -0.74], [0.34, -0.74], [0.72, -0.46], [0.72, -0.16], [0.3, -0.04], [-0.3, -0.04]], -0.05, 0.014, { bev: 0.006 });
    // Rinne mit Wasser, Schwelle, Leitmauern
    ink(s, "#3d5a5c", 0.02, "wet"), quadTop(s, 0, 0.0165, Z + 0.03, 0.56, 0.5);
    for (const g of [-1, 1]) ink(s, c, 0.04, "stone").box(g * 0.31, -0.05, -0.33, 0.052, 0.102, 0.28), ink(s, trim, 0.05, "stone").box(g * 0.31, 0.05, -0.33, 0.06, 0.01, 0.286);
    ink(s, HAZ, 0, "metal").box(0, 0.0, Z + 0.02, 0.58, 0.012, 0.05);
    // Pfeiler aus Quadern: Sockel, Eckquader, Band in Spielerfarbe, Leiter, Laufschienen
    for (const g of [-1, 1]) {
      ink(s, mix(c, "#3b4438", 0.35), 0.04, "stone").box(g * X, -0.05, Z, 0.206, 0.14, 0.326, { bev: 0.008 });
      ink(s, c, 0.03, "stone").box(g * X, 0.09, Z, 0.172, 0.6, 0.27);
      ink(s, IRON, 0, "metal").box(g * (X - 0.094), 0.02, Z + 0.02, 0.018, 0.68, 0.07);
      walls(s, g * X, Z, 0.172, 0.27, (W, i) => plain(i == 2, () => {
        if (i == (g > 0 ? 3 : 1)) return;
        quoins(s, W, 0.09, 0.69, trim, 0.05);
        ink(s, 0.62), bar(s, 0, 0.42, W + 0.012, 0.075, 0.007), ink(s, trim, 0.03, "stone"), stab(s, 0, 0.408, W + 0.014, 0.012, 0.009), stab(s, 0, 0.495, W + 0.014, 0.012, 0.009);
        if (i) return i % 2 ? sash(s, { x: 0.02, y: 0.56, w: 0.04, h: 0.066, pt: 1 }, c, dark, { nx: 2, ny: 2, ring: trim, sill: trim, lit: 1, k: 0.85, t: -0.003 }) : 0;
        for (const y of [0.25, 0.555]) sash(s, { x: -0.03, y, w: 0.04, h: 0.066, pt: 1 }, c, dark, { nx: 2, ny: 2, ring: trim, sill: trim, lit: 1, k: 0.85, t: -0.003 });
        ink(s, HAZ, 0, "metal");
        for (const x of [0.03, 0.062]) bar(s, x, 0.06, 0.0055, 0.63, 0.013);
        s.rep(rich ? 18 : 10, (k) => quad(s, 0.046, 0.1 + (k * 0.57) / (rich ? 17 : 9), 0.032, 0.005, 0.012));
      }));
    }
    // Maschinenhaus: Fensterband, Seiltrommeln, Dach in Spielerfarbe
    ink(s, trim, 0.02, "concrete").box(0, 0.69, Z, 1.02, 0.03, 0.36, { bev: 0.006 });
    walls(s, 0, Z, 1.02, 0.36, (W) => rail(s, -W / 2, W / 2, 0.72, 0.042, -0.012, dark));
    walls(s, 0, Z, 0.88, 0.26, (W, i) => plain(i == 2, () => {
      const n = i % 2 ? 2 : 8,
        O = Array.from({ length: n }, (_, k) => ({ x: ((k + 0.5) / n - 0.5) * (W - 0.05), y: 0.782, w: 0.064, h: 0.07 })).filter((o) => i || Math.abs(Math.abs(o.x) - 0.156) > 0.06);
      ink(s, c, 0.03, "stone"), pierce(s, W, 0.72, 0.89, O);
      for (const o of O) sash(s, { ...o, m: "stone" }, c, dark, { nx: 2, ny: 2, ring: trim, sill: trim, lit: 1, k: 0.85, fm: "metal", t: 0.012 });
      ink(s, trim, 0.03, "stone"), bar(s, 0, 0.872, W + 0.02, 0.018, 0.012);
    }));
    hip(s, 0, Z, 0.88, 0.26, 0.89, 0.085, 0.6, { n: 2, o: 0.034, tw: 0.66, td: 0.03 });
    if (b.snow) hipcap(s, 0, Z, 0.88, 0.26, 0.89, 0.085, b.snow, { o: 0.034, tw: 0.66, td: 0.03 }, 0.5);
    // Zahnräder der Winden, Seile laufen in den Schacht
    for (const x of [-0.156, 0.156]) {
      s.push().move(x, 0.806, Z + 0.136);
      ink(s, "#6d6250", 0.03, "metal");
      for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU, e = ((k + 0.55) / 14) * TAU, p = (t, r, z) => [Math.cos(t) * r, Math.sin(t) * r, z]; s.plate([p(a, 0.03, 0.014), p(e, 0.03, 0.014), p(e, 0.066, 0.014), p(a, 0.066, 0.014)], [0, 0, 1]); fein(s, () => s.plate([p(a, 0.066, 0), p(e, 0.066, 0), p(e, 0.066, 0.014), p(a, 0.066, 0.014)], p((a + e) / 2, 1, 0))); }
      ink(s, "#565c5b", 0.03, "metal").cyl(0, 0, 0, 0.056, 0.012, 10, { ax: "z" }), s.col(GOLD, "chrome").cyl(0, 0, 0.01, 0.014, 0.014, 7, { ax: "z" });
      s.pop();
    }
    for (const g of [-1, 1]) ink(s, dark, 0, "metal"), beam(s, [g * 0.47, 0.885, Z + 0.1], [g * 0.47, 0.945, Z + 0.09], 0.006, 4), beam(s, [g * 0.4, 0.89, Z + 0.1], [g * 0.47, 0.91, Z + 0.095], 0.005, 3);
    // Meldelampen: rot, solange das Tor zu ist
    const lamp = (col, on) => {
        const l = make();
        for (const g of [-1, 1]) l.col(col, "glow").ball(g * 0.47, 0.955, Z + 0.09, 0.024, 6);
        return { ...part(l, { ao: 0 }), on };
      },
      // Torblatt: Spundwand mit Riegeln und Warnstreifen an der Unterkante
      leaf = (on) => {
        const l = make();
        ink(l, "#66716f", 0.04, "metal").box(0, 0, 0, 0.6, 0.36, 0.035);
        for (const i of [0, 2]) wall(l, 0, 0, 0.6, 0.035, i, (W) => {
          l.rep(11, (k) => (ink(l, k % 2 ? "#59645f" : "#727d78", 0.05, "metal"), bar(l, -0.265 + k * 0.053, 0.05, 0.036, 0.3, 0.012 + (k % 2) * 0.005)));
          ink(l, IRON, 0, "metal"), bar(l, 0, 0.185, W, 0.022, 0.024), bar(l, 0, 0.335, W, 0.022, 0.024);
          hazard(l, 0, 0.005, W, 0.045, 0.02);
        });
        ink(l, PITCH, 0, "metal");
        for (const x of [-0.156, 0.156]) beam(l, [x, 0.36, 0], [x, on ? 0.352 : 0.69, 0], 0.006, 3);
        return { ...part(l), at: [0, on ? 0.33 : 0.012, Z + 0.02], on };
      },
      // Ventilrad auf seinem Bock
      wheel = (on) => {
        const l = make();
        l.col("#c2702c", "metal").tube(cyc(13, (a, i) => [Math.cos((i * TAU) / 12) * 0.095, Math.sin((i * TAU) / 12) * 0.095, 0]), 0.011, 6, { cap: false });
        for (let i = 0; i < 3; i++) beam(l, [Math.cos((i * TAU) / 6) * 0.092, Math.sin((i * TAU) / 6) * 0.092, 0], [-Math.cos((i * TAU) / 6) * 0.092, -Math.sin((i * TAU) / 6) * 0.092, 0], 0.0075, 4);
        l.col(GOLD, "chrome").cyl(0, 0, -0.02, 0.02, 0.045, 7, { ax: "z", bev: 0.006 });
        return { ...part(l, { ground: false }), at: [0, 0.205, -0.165], on, ...(on && { mv: "spin", ax: [0, 0, 1], sp: 0.35 }) };
      };
    ink(s, IRON, 0.02, "metal").box(0, 0, -0.2, 0.074, 0.17, 0.05, { bev: 0.006, top: [0.8, 0.9] }).box(0, 0.165, -0.2, 0.06, 0.075, 0.055, { bev: 0.008 });
    for (const g of [-1, 1]) pipe(s, [[g * 0.035, 0.055, -0.2], [g * 0.2, 0.055, -0.2], [g * 0.25, 0.055, -0.25], [g * 0.27, 0.055, -0.33]], 0.018), lantern(s, g * 0.66, -0.24, 0.19);
    crate(s, 0.57, -0.24, 0.055), drum(s, -0.57, -0.23, "#5f7a62"), drum(s, -0.61, -0.26, HAZ), coil(s, 0.5, -0.2);
    return hoist(s, -0.62, -0.42, 1.12, {
      l: 0.46,
      parts: [leaf(1), leaf(0), wheel(1), wheel(0), lamp("#ff4a30", 0), lamp("#58e07a", 1)],
      lights: [[0, 0.95, -0.2, 1.4, 0.35, 1.6, 0.7, 1], [0, 0.95, -0.2, 1.4, 1.9, 0.32, 0.18, 0], [0, 0.35, -0.1, 1.2, 1.2, 0.8, 0.4]],
    });
  };

  // ---------- Beiwerk ----------
  // Kiste, Mine, Tonne, Kutter, Wrack, Windrad und Container stehen um den Ursprung.
  /** Offene Truhe mit Goldschein. */
  const chest = (s, x, y, z, a) =>
    s.at([x, y, z], () => {
      const w = "#6b4630";
      ink(s, w, 0.05, "wood").box(0, 0, 0, 0.15, 0.065, 0.095);
      s.col("#ffc04a", "glow").box(0, 0.05, 0, 0.13, 0.022, 0.075, { top: [0.7, 0.6] });
      s.push().move(0, 0.065, -0.047).turn("x", -1.05);
      ink(s, w, 0.05, "wood").side([[-0.075, 0], [0.075, 0], [0.075, 0.03], [0.05, 0.045], [-0.05, 0.045], [-0.075, 0.03]], 0, 0.095);
      s.col(GOLD, "chrome").box(-0.05, 0, 0.0475, 0.014, 0.049, 0.099).box(0.05, 0, 0.0475, 0.014, 0.049, 0.099).pop();
      s.box(-0.05, 0, 0, 0.014, 0.067, 0.099).box(0.05, 0, 0, 0.014, 0.067, 0.099).box(0, 0.035, 0.048, 0.022, 0.026, 0.006);
      s.rep(7, (i) => s.cyl(-0.09 + i * 0.032, 0, 0.072 + (i % 3) * 0.02, 0.011, 0.005, 6));
    }, a);
  /** Bewuchs einer Ruine nach Landschaft: Ranken, Sand, Schnee oder Moos am Fuß; [x, z, Größe]. */
  const wild = (s, id, l) =>
    l.forEach(([x, z, r]) => {
      if (id == "desert") stone(s, x, z, r * 1.5, r * 0.6, "#cfa869", { n: 7, m: 2, k: 5 });
      else if (id == "arctic") stone(s, x, z, r * 1.5, r * 0.6, "#eef3f7", { n: 7, m: 2, k: 5 });
      else puff(s, x, r * 0.5, z, r, { temperate: "#50693a", tropic: "#3f7a38", volcanic: "#5c5f33" }[id], { q: 14 }), blades(s, x + r, z + r * 0.6, 6, r * 1.3, r, "#7a8a45");
    });
  const rubble = (s, c, l, m = "stone") => l.forEach(([x, z, k, a = 0, y = 0]) => s.at([x, y, z], () => ink(s, c, 0.12, m).box(0, 0, 0, k, k * 0.6, k * 0.75, { bev: k * 0.12, top: [0.92, 0.9] }), a));
  /** Schutt um x/z: n kleine Brocken, erst in der Nähe. */
  const crumbs = (s, x, z, r, n, c, y = 0) => fein(s, () => s.rep(n, () => { const a = s.rnd() * TAU, q = r * Math.sqrt(s.rnd()), k = 0.008 + s.rnd() * 0.014; ink(s, c, 0.16, "stone").box(x + Math.cos(a) * q, y - 0.002, z + Math.sin(a) * q * 0.7, k, k * 0.7, k * 0.8, { lean: [k * 0.2, 0], top: [0.7, 0.8] }); }));

  // Tempelruine: Bogen mit leuchtenden Zeichen, geborstene Säulen, Truhe
  DEF.ruins0 = (s, id) => {
    const c = mix(CLIFF[id][0], "#d8ccb0", id == "volcanic" ? 0.12 : 0.24),
      lit = mix(c, "#ffffff", 0.1),
      green = id != "desert" && id != "arctic";
    ink(s, c, 0.05, "stone").ext([[-0.62, -0.14], [-0.66, -0.46], [-0.32, -0.74], [0.32, -0.74], [0.66, -0.46], [0.5, -0.14], [0.2, -0.08], [-0.3, -0.08]], -0.05, 0.035, { bev: 0.008 });
    ink(s, lit, 0.05, "stone").ext([[-0.42, -0.24], [-0.5, -0.48], [-0.26, -0.68], [0.26, -0.68], [0.5, -0.5], [0.4, -0.24]], 0.03, 0.075, { bev: 0.008 });
    // Plattenbelag, einzelne Platten fehlen
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) if ((i * 5 + j * 3) % 7 && Math.abs(i - 2.5) * 0.14 + (j ? 0 : 0.1) < 0.36) ink(s, mix(lit, "#5a5448", 0.1), 0.1, "stone"), quadTop(s, (i - 2.5) * 0.135, 0.0762, -0.3 - j * 0.1, 0.129, 0.094);
    /** Säule mit Kannelüren, an der Bruchstelle schräg abgeschlagen. */
    const shaft = (x, z, h, whole) => {
      ink(s, lit, 0.06, "stone").box(x, 0.07, z, 0.12, 0.024, 0.12).cyl(x, 0.094, z, 0.055, 0.014, 8, { r2: 0.048, cap: false });
      for (let y = 0; y < h - 0.01; y += 0.13) {
        const e = Math.min(0.13, h - y);
        ink(s, c, 0.09, "stone").cyl(x, 0.105 + y, z, 0.046, e, 8, { r2: 0.043, cap: h - y < 0.14 });
        fein(s, () => { ink(s, mix(c, "#3a342c", 0.45), 0.06, "stone"); s.push().move(x, 0, z); for (let k = 0; k < 11; k++) s.push().turn("y", (k / 11) * TAU), quad(s, 0, 0.109 + y, 0.009, e - 0.008, 0.0468), s.pop(); s.pop(); });
      }
      if (whole) ink(s, lit, 0.05, "stone").cyl(x, 0.085 + h, z, 0.044, 0.024, 8, { r2: 0.06, cap: false }).box(x, 0.107 + h, z, 0.128, 0.026, 0.128);
      else ink(s, c, 0.1, "stone").cyl(x + 0.008, 0.1 + h, z, 0.04, 0.05, 6, { r2: 0.014 });
    };
    shaft(-0.17, -0.55, 0.42, 1), shaft(0.17, -0.55, 0.42, 1), shaft(-0.42, -0.42, 0.48), shaft(0.42, -0.43, 0.2);
    // Bogen aus Keilsteinen
    s.rep(7, (i) => {
      const p = (k, r, z) => [Math.cos((k / 7) * Math.PI) * r, 0.545 + Math.sin((k / 7) * Math.PI) * r * 1.05, z],
        o = [Math.cos(((i + 0.5) / 7) * Math.PI), Math.sin(((i + 0.5) / 7) * Math.PI), 0],
        q = i == 3 ? 0.25 : 0.225,
        [a, e] = [i + 0.03, i + 0.97];
      ink(s, i == 3 ? lit : c, 0.1, "stone").plate([p(a, 0.12, -0.5), p(e, 0.12, -0.5), p(e, q, -0.5), p(a, q, -0.5)], [0, 0, 1]).plate([p(a, 0.12, -0.6), p(e, 0.12, -0.6), p(e, q, -0.6), p(a, q, -0.6)], [0, 0, -1]);
      s.plate([p(i, q, -0.5), p(i + 1, q, -0.5), p(i + 1, q, -0.6), p(i, q, -0.6)], o).plate([p(i, 0.12, -0.5), p(i + 1, 0.12, -0.5), p(i + 1, 0.12, -0.6), p(i, 0.12, -0.6)], o.map((v) => -v));
      fein(s, () => (ink(s, mix(c, "#3a342c", 0.5), 0.05), s.plate([p(i + 0.95, 0.12, -0.4995), p(i + 1.05, 0.12, -0.4995), p(i + 1.05, 0.225, -0.4995), p(i + 0.95, 0.225, -0.4995)], [0, 0, 1])));
      s.col("#4fd8c0", "glow"), line(s, o[0] * 0.15, 0.545 + o[1] * 0.158, o[0] * 0.195, 0.545 + o[1] * 0.205, 0.012, -0.496);
      fein(s, () => (s.col("#4fd8c0", "glow"), line(s, o[0] * 0.166 - o[1] * 0.012, 0.545 + o[1] * 0.176 + o[0] * 0.012, o[0] * 0.182 + o[1] * 0.012, 0.545 + o[1] * 0.19 - o[0] * 0.012, 0.007, -0.4955)));
    });
    // gestürzte Säule, Trümmer, Truhe
    s.push().move(-0.36, 0.075, -0.22).turn("y", 0.25);
    s.rep(3, (i) => ink(s, c, 0.1, "stone").cyl(-0.18 + i * 0.128 + (i > 1 ? 0.03 : 0), 0, 0, 0.044, 0.12, 8, { ax: "x" }));
    s.pop();
    rubble(s, c, [[0.38, -0.2, 0.09, 0.4], [0.5, -0.28, 0.07, 1.1, 0.02], [0.28, -0.64, 0.08, 0.7, 0.07], [-0.6, -0.3, 0.07, 0.2, 0.02], [0.7, 0.5, 0.07, 0.5], [-0.72, 0.46, 0.06, 0.9]]);
    crumbs(s, 0.4, -0.22, 0.16, 16, c, 0.036), crumbs(s, -0.42, -0.4, 0.15, 14, c, 0.076), crumbs(s, 0.1, -0.12, 0.2, 10, c, 0.0);
    chest(s, 0, 0.076, -0.42, 0.12);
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
    ink(s, c, 0.05, "stone").cyl(0.05, -0.05, -0.46, 0.33, 0.09, 12, { r2: 0.31 });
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
        ink(s, c, 0.13, "stone").plate([q(u, y), q(v, y), q(v, Math.min(h, top(v))), ...(a > h != e > h ? [q(cut(h), h)] : []), q(u, Math.min(h, top(u)))], o);
      }
      ink(s, mix(c, "#000000", 0.12), 0.12, "stone").plate([p(i, 0.2, 0.03), p(i + 1, 0.2, 0.03), p(i + 1, 0.2, e), p(i, 0.2, a)], o.map((v) => -v));
      ink(s, mix(c, "#ffffff", 0.15), 0.1, "stone").plate([p(i, 0.26, a), p(i + 1, 0.26, e), p(i + 1, 0.2, e), p(i, 0.2, a)], [0, 1, 0]);
      // einzelne Steine stehen auf der Bruchkante und aus der Wand vor
      fein(s, () => { for (let k = 0; k < 3; k++) { const t = (k + 0.5) / 3, r = 0.232, y = top(t) - 0.006; ink(s, c, 0.16, "stone"), s.at(p(i + t, r, y), () => s.box(0, 0, 0, 0.05, 0.02 + s.rnd() * 0.03, 0.034, { top: [0.86, 0.86] }), -(((i + t) / N) * TAU + 2.24) + Math.PI / 2); } });
      if (i == 2 || i == 5) s.push().move(...p(i + 0.5, 0.254, 0)).turn("y", ((i + 0.5) / N) * TAU + 2.24 - Math.PI / 2), ink(s, mix(c, "#ffffff", 0.2), 0.05, "stone"), arch(s, 0, 0.35, 0.07, 0.14, 0.003, 4), ink(s, "#241f1d"), arch(s, 0, 0.36, 0.05, 0.12, 0.0045, 4), s.pop();
    });
    // Luke mit Schein, aufgeklappter Deckel, Laterne
    s.push().move(0.02, 0.04, -0.33).turn("y", 0.2);
    tub(ink(s, "#6a6258", 0, "stone"), 0, 0, 0, 0.18, 0.03, 0.16, 0.018, 0.02);
    s.col("#ffb84a", "glow"), quadTop(s, 0, 0.014, 0, 0.143, 0.123);
    s.push().move(0, 0.03, -0.08).turn("x", -1.2), ink(s, "#6b4e38", 0.05, "wood").box(0, 0, 0.075, 0.17, 0.016, 0.15).col(PITCH, "metal").box(-0.05, 0.016, 0.075, 0.014, 0.005, 0.15).box(0.05, 0.016, 0.075, 0.014, 0.005, 0.15), s.pop();
    s.pop();
    ink(s, "#6b4e38", 0, "wood"), beam(s, [-0.34, 0, -0.26], [-0.34, 0.3, -0.26], 0.011), beam(s, [-0.34, 0.28, -0.26], [-0.25, 0.31, -0.25], 0.008);
    s.col("#ffc860", "glow").box(-0.255, 0.215, -0.25, 0.034, 0.045, 0.034).col(PITCH, "metal").box(-0.255, 0.26, -0.25, 0.044, 0.012, 0.044).box(-0.255, 0.205, -0.25, 0.044, 0.01, 0.044);
    // Mauerrest, gestürztes Gebälk, Trümmer
    ink(s, c, 0.08, "stone").side([[-0.68, -0.04], [-0.4, -0.04], [-0.4, 0.12], [-0.47, 0.1], [-0.53, 0.24], [-0.6, 0.27], [-0.68, 0.16]], -0.56, -0.49, { bev: 0.008 });
    ink(s, "#54402f", 0.12, "wood"), beam(s, [0.0, 0.5, -0.5], [0.26, 0.06, -0.25], 0.014), beam(s, [0.12, 0.62, -0.56], [-0.12, 0.05, -0.38], 0.012), beam(s, [0.4, 0.02, -0.52], [0.62, 0.03, -0.3], 0.013);
    rubble(s, c, [[0.3, -0.18, 0.1, 0.5], [0.42, -0.26, 0.075, 1.2], [0.4, -0.18, 0.05, 0.1], [-0.3, -0.42, 0.08, 0.8], [0.55, -0.4, 0.09, 0.3], [-0.5, -0.32, 0.07, 1.4], [-0.72, 0.44, 0.08, 0.6], [0.74, 0.46, 0.07, 0.3]]);
    crumbs(s, 0.36, -0.24, 0.17, 18, c), crumbs(s, -0.42, -0.4, 0.17, 14, c), crumbs(s, 0.05, -0.46, 0.17, 14, c, 0.04);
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
    ink(s, "#6d5236", 0.1, "wood");
    for (const x of [-0.12, 0, 0.12]) s.box(x, 0, 0, 0.04, 0.035, 0.29);
    ink(s, c, 0, "wood").box(0, 0.035, 0, 0.35, 0.23, 0.29);
    walls(s, 0, 0, 0.35, 0.29, (W, i) => {
      s.rep(4, (k) => (ink(s, c, 0.12, "wood"), quad(s, 0, 0.039 + k * 0.057, W - 0.006, 0.052, 0.003)));
      ink(s, "#7d5f3a", 0.06, "wood");
      for (const g of [-1, 1]) bar(s, g * (W / 2 - 0.018), 0.036, 0.036, 0.228, 0.01);
      bar(s, 0, 0.036, W - 0.07, 0.03, 0.009), bar(s, 0, 0.234, W - 0.07, 0.03, 0.009);
      s.col("#4b4a47", "metal");
      for (const g of [-1, 1]) for (const y of [0.05, 0.248]) disc(s, g * (W / 2 - 0.018), y, 0.0055, 0.0112, 6);
      if (i % 2) line(s, -W / 2 + 0.045, 0.075, W / 2 - 0.045, 0.225, 0.028, 0.008);
      else {
        // Heller Kreis mit Stern
        ink(s, "#ece4d0"), disc(s, 0, 0.15, 0.05, 0.0065, 14), ink(s, "#4b5a3e"), disc(s, 0, 0.15, 0.0175, 0.0085, 5);
        cyc(5, (a) => s.plate([[Math.cos(a) * 0.042, 0.15 + Math.sin(a) * 0.042, 0.0085], [Math.cos(a + 0.628) * 0.0175, 0.15 + Math.sin(a + 0.628) * 0.0175, 0.0085], [Math.cos(a - 0.628) * 0.0175, 0.15 + Math.sin(a - 0.628) * 0.0175, 0.0085]], [0, 0, 1]), Math.PI / 2);
      }
    });
    s.rep(5, (k) => (ink(s, c, 0.12, "wood"), quadTop(s, -0.14 + k * 0.07, 0.267, 0, 0.066, 0.285)));
    ink(s, "#4b5a3e", 0, "canvas");
    for (const x of [-0.095, 0.095]) s.box(x, 0.034, 0, 0.032, 0.237, 0.316, { bev: 0.004 });
    s.col("#c9ccc8", "chrome").box(-0.095, 0.27, 0.06, 0.044, 0.008, 0.03).box(0.095, 0.27, 0.06, 0.044, 0.008, 0.03);
    ink(s, PITCH, 0, "metal").cyl(0, 0.267, 0, 0.026, 0.02, 7).col("#ffb040", "glow").ball(0, 0.294, 0, 0.018, 6);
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
          ink(s, i % 3 ? "#e2d8bf" : "#c98a3a", 0.03, "canvas").plate([q(g, r0, y0 + (g && j == 1 ? 0.035 : 0)), q(g + 0.5, r0, y0 + (!g && j == 1 ? 0.035 : 0)), q(g + 0.5, r1, y1), q(g, r1, y1)], [Math.cos(((i + g) / n) * TAU), 0.6, Math.sin(((i + g) / n) * TAU)]);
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
    ink(s, "#3f474a", 0.05, "rust").ball(0, 0, 0, 0.15, 12), ink(s, "#565e60", 0.03, "metal").cyl(0, -0.012, 0, 0.156, 0.024, 12, { cap: false });
    s.team(0.6).cyl(0, 0.07, 0, 0.137, 0.02, 12, { r2: 0.127, cap: false });
    for (const [n, e] of [[1, 1.57], [5, 0.72], [6, 0.05], [5, -0.7]])
      cyc(n, (a) => {
        const d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)],
          q = (r) => d.map((v) => v * r);
        s.col("#2b3032", "metal"), beam(s, q(0.14), q(0.172), 0.02, 6);
        s.col("#b58a4a", "chrome").tube([q(0.17), q(0.2), q(0.206)], (t) => [0.013, 0.012, 0.002][Math.round(t * 2)], 5);
      }, e);
    s.col("#4a4038", "rust").rep(9, (i) => s.push().move(0, -0.2 - i * 0.045, 0).turn("y", (i % 2) * 1.57).box(0, 0, 0, 0.026, 0.05, 0.009).pop());
    return { parts: [part(s, { ground: false })] };
  };

  // Schanzen: sechs Bögen um die Einheit; 1 Erdwall, 2 Sandsäcke, 3 dazu Stacheldraht und Balken
  const dig = (n) => (s, id) => {
    const earth = { temperate: "#6a5138", tropic: "#7a563a", desert: "#b8935e", arctic: "#cfdae2", volcanic: "#4a4344" }[id],
      sack = id == "arctic" ? "#a8aba0" : "#a8946a",
      bag = (a, r, y) =>
        s.at([Math.cos(a) * r, y, Math.sin(a) * r], () => {
          const w = 0.062 + s.rnd() * 0.006,
            O = [[-0.022, -w], [0.024, -w * 0.95], [0.04, 0], [0.022, w], [-0.024, w * 0.95], [-0.04, 0]],
            R = (k, y) => O.map(([x, z]) => [x * k, y, z * (k * 0.5 + 0.5)]);
          // prall: in der Mitte am breitesten
          const [A, B, C] = [R(0.8, 0), R(1.04, 0.021), R(0.66, 0.044)];
          ink(s, sack, 0.13, "canvas");
          for (let i = 0; i < 6; i++) { const j = (i + 1) % 6, o = [A[i][0] + A[j][0], 0.02, A[i][2] + A[j][2]]; s.plate([A[i], A[j], B[j], B[i]], [o[0], -0.03, o[2]]).plate([B[i], B[j], C[j], C[i]], [o[0], 0.05, o[2]]); }
          s.plate(C, [0, 1, 0]);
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
      ink(s, "#6b4e38", 0.12, "wood");
      for (const d of [-0.3, -0.1, 0.1, 0.3]) beam(s, [Math.cos(m + d) * 0.65, -0.02, Math.sin(m + d) * 0.65], [Math.cos(m + d) * 0.657, 0.075 + n * 0.02, Math.sin(m + d) * 0.657], 0.011);
      if (n < 3) return;
      // Stacheldraht: Rolle auf Pfählen am Außenrand
      const w = (d, r = 0.805) => [Math.cos(m + d) * r, 0, Math.sin(m + d) * r];
      for (const d of [-0.34, 0, 0.34]) ink(s, "#4f463e", 0, "wood"), beam(s, w(d), [w(d)[0], 0.16, w(d)[2]], 0.009);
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

  // Wrack: gebrochener Frachter, Bug und Heck verkantet, dazwischen der Boden mit Spanten
  DEF.wreck = (s) => {
    const c = "#7d5a48",
      o = { paint: "#57352b", stripe: 0.02 },
      half = (x, tilt, roll, f) => (s.push().move(x, 0, 0).turn("z", tilt).turn("x", roll), f(), s.pop());
    s.jitter(0.14);
    half(0.38, 0.2, -0.16, () => {
      ink(s, c, 0, "rust").hull([[0.4, 0.012, 0.006, -0.12, 0.27], [0.28, 0.085, 0.045, -0.13, 0.22], [0.06, 0.135, 0.11, -0.13, 0.18], [-0.2, 0.14, 0.125, -0.12, 0.17]], o);
      ink(s, "#4f4038", 0, "rust").box(0, 0.175, 0, 0.2, 0.03, 0.15);
      ink(s, "#2a2523"), quadTop(s, -0.02, 0.2052, 0, 0.12, 0.09);
      ink(s, "#6d5244", 0, "rust"), beam(s, [0.18, 0.2, 0], [0.12, 0.52, 0.03], 0.015, 5), beam(s, [0.15, 0.36, 0.02], [-0.06, 0.44, 0.09], 0.01), beam(s, [0.12, 0.5, 0.03], [0.34, 0.26, 0], 0.0028, 3), beam(s, [0.12, 0.5, 0.03], [-0.14, 0.18, -0.1], 0.0028, 3);
      for (const x of [-0.1, 0.02, 0.14]) for (const g of [-1, 1]) ink(s, "#5a463a", 0, "rust"), beam(s, [x, 0.18, g * 0.115], [x, 0.23, g * 0.115], 0.004, 3);
    });
    half(-0.38, -0.13, 0.2, () => {
      ink(s, c, 0, "rust").hull([[0.16, 0.14, 0.125, -0.12, 0.15], [-0.12, 0.14, 0.12, -0.12, 0.16], [-0.32, 0.1, 0.06, -0.09, 0.19]], o);
      ink(s, "#a89c86", 0.04, "rust").box(-0.12, 0.16, 0, 0.2, 0.11, 0.17).box(-0.13, 0.27, 0, 0.13, 0.08, 0.2).box(-0.13, 0.35, 0, 0.15, 0.01, 0.22);
      walls(s, -0.13, 0, 0.13, 0.2, (W) => s.rep(3, (k) => (ink(s, "#1f1b1a"), quad(s, (k - 1) * W * 0.3, 0.295, W * 0.2, 0.034))));
      walls(s, -0.12, 0, 0.2, 0.17, (W) => s.rep(3, (k) => (ink(s, "#1f1b1a"), disc(s, (k - 1) * W * 0.3, 0.215, 0.0115, 0.003, 7))));
      ink(s, "#7d4436", 0, "rust").cyl(-0.23, 0.17, 0, 0.045, 0.24, 9, { r2: 0.042, cap: false }), ink(s, "#2b2422", 0, "rust").cyl(-0.23, 0.36, 0, 0.0455, 0.05, 9, { r2: 0.044 });
    });
    half(0, 0, 0.05, () => {
      ink(s, "#5d463a", 0, "rust").hull([[0.2, 0.125, 0.11, -0.12, 0.03], [0.02, 0.13, 0.12, -0.12, 0.0], [-0.24, 0.125, 0.11, -0.12, 0.035]], o);
      for (const g of [-1, 1]) {
        ink(s, "#6d4c3c", 0.1, "rust"), beam(s, [-0.23, 0.05, g * 0.13], [0.19, 0.06, g * 0.13], 0.009);
        for (const x of [-0.2, -0.1, 0, 0.1]) s.tube([[x, -0.02, g * 0.12], [x + 0.01, 0.08, g * 0.135], [x + 0.02, 0.13 + s.rnd() * 0.07, g * 0.125]], 0.012, 4);
      }
    });
    s.jitter(0);
    rubble(s, "#6f4636", [[0.05, 0.21, 0.07, 0.4], [-0.1, 0.25, 0.05, 1], [0.2, -0.23, 0.06, 0.6]], "rust");
    return { parts: [part(s, { smooth: 30 })] };
  };
  // Tonne mit Gitterkorb, Glocke und Licht
  DEF.buoy = (s) => {
    const c = "#c2702c";
    ink(s, "#5a4a3a", 0.05, "rust").cyl(0, -0.12, 0, 0.085, 0.1, 10, { r2: 0.13 }), ink(s, c, 0, "tin").cyl(0, -0.02, 0, 0.13, 0.06, 10, { bev: 0.02 });
    ink(s, "#e6dfcc", 0, "tin").cyl(0, -0.004, 0, 0.133, 0.022, 10, { cap: false });
    ink(s, HAZ, 0, "metal");
    cyc(4, (a) => (beam(s, [Math.cos(a) * 0.085, 0.03, Math.sin(a) * 0.085], [Math.cos(a) * 0.03, 0.32, Math.sin(a) * 0.03], 0.009), beam(s, [Math.cos(a) * 0.066, 0.14, Math.sin(a) * 0.066], [Math.cos(a + 1.57) * 0.066, 0.14, Math.sin(a + 1.57) * 0.066], 0.007)), 0.5);
    cyc(8, (a) => beam(s, [Math.cos(a) * 0.112, 0.04, Math.sin(a) * 0.112], [Math.cos(a + 0.785) * 0.112, 0.055, Math.sin(a + 0.785) * 0.112], 0.003, 3));
    s.col(GOLD, "chrome").cyl(0, 0.16, 0, 0.042, 0.06, 8, { r2: 0.016 });
    ink(s, c, 0, "tin").cyl(0, 0.32, 0, 0.042, 0.018, 8).cyl(0, 0.385, 0, 0.03, 0.016, 8, { r2: 0.01 });
    s.col("#ff8a30", "glow").cyl(0, 0.338, 0, 0.022, 0.047, 7);
    return { parts: [part(s, { ground: false })], lights: [[0, 0.4, 0, 1.4, 1.8, 0.8, 0.25]] };
  };
  // Fischkutter
  DEF.boat = (s) => {
    ink(s, "#4f7a68", 0, "wood").hull([[0.33, 0.012, 0.006, -0.05, 0.17], [0.22, 0.075, 0.045, -0.06, 0.13], [0.04, 0.105, 0.09, -0.065, 0.1], [-0.18, 0.1, 0.085, -0.06, 0.1], [-0.3, 0.08, 0.06, -0.04, 0.115]], { paint: "#6a4030", stripe: 0.014 });
    s.mir(() => ink(s, "#e6dfcc", 0, "wood").tube([[0.33, 0.172, 0.005], [0.22, 0.135, 0.075], [0.04, 0.105, 0.105], [-0.18, 0.105, 0.1], [-0.3, 0.12, 0.08]], 0.009, 4));
    ink(s, "#8a6a48", 0.05, "wood"), quadTop(s, -0.12, 0.1, 0, 0.3, 0.15);
    ink(s, "#e6dfcc", 0.03, "wood").box(0.06, 0.1, 0, 0.14, 0.11, 0.12, { top: [0.9, 0.95] });
    walls(s, 0.06, 0, 0.132, 0.118, (W, i) => s.rep(2, (k) => (ink(s, "#6a4a34", 0, "wood"), quad(s, (k - 0.5) * W * 0.44, 0.146, W * 0.4, 0.048, 0.002), s.col(glow(s, 0.9, 1), "pane"), quad(s, (k - 0.5) * W * 0.44, 0.15, W * 0.34, 0.04, 0.003))));
    ink(s, "#b07a3a", 0, "wood").box(0.055, 0.21, 0, 0.17, 0.014, 0.145);
    ink(s, "#6b4c36", 0, "wood"), beam(s, [-0.03, 0.1, 0], [-0.04, 0.46, 0], 0.01, 5), beam(s, [-0.035, 0.2, 0], [-0.27, 0.36, 0], 0.008);
    s.col(PITCH), beam(s, [-0.04, 0.45, 0], [-0.27, 0.36, 0], 0.003, 3), beam(s, [-0.04, 0.45, 0], [0.32, 0.17, 0], 0.003, 3), beam(s, [-0.04, 0.44, 0], [0.0, 0.11, 0.1], 0.002, 3), beam(s, [-0.04, 0.44, 0], [0.0, 0.11, -0.1], 0.002, 3);
    ink(s, "#7d8f6a", 0.1, "canvas").ball(-0.2, 0.1, 0.02, 0.055, 7, { half: 1, sy: 0.8, rough: 0.3 });
    crate(s, -0.11, -0.04, 0.05, "#a07f4e", 0.1), barrel(s, -0.12, 0.05, "#6d4a30", 0.1), s.col("#e0913a").cyl(-0.012, 0.15, 0.04, 0.02, -0.008, 8, { ax: "x" });
    return { parts: [part(s, { ground: false })] };
  };
  // Windrad auf gelbem Fuß, steht an Land wie im flachen Wasser
  DEF.turbine = (s) => {
    ink(s, CONC, 0.04, "concrete").cyl(0, -0.7, 0, 0.13, 0.76, 10, { r2: 0.12, bev: 0.012 });
    ink(s, HAZ, 0, "tin").cyl(0, 0.06, 0, 0.062, 0.2, 10, { cap: false }).cyl(0, 0.24, 0, 0.1, 0.02, 10);
    ink(s, "#e0dccf").cyl(0, 0.26, 0, 0.055, 0.76, 10, { r2: 0.034, cap: false });
    ink(s, HAZ, 0, "metal").cyl(0, 0.86, 0, 0.04, 0.05, 10, { r2: 0.0385, cap: false });
    s.box(0, 1.0, -0.02, 0.09, 0.085, 0.2, { bev: 0.018 });
    ink(s, "#e0dccf").box(0, 1.003, -0.03, 0.093, 0.079, 0.1, { bev: 0.016 });
    ink(s, HAZ, 0, "metal"), cyc(6, (a) => (beam(s, [Math.cos(a) * 0.092, 0.26, Math.sin(a) * 0.092], [Math.cos(a) * 0.092, 0.32, Math.sin(a) * 0.092], 0.005, 3), beam(s, [Math.cos(a) * 0.092, 0.32, Math.sin(a) * 0.092], [Math.cos(a + TAU / 6) * 0.092, 0.32, Math.sin(a + TAU / 6) * 0.092], 0.004, 3)));
    s.col("#ff4a30", "glow").ball(0, 1.1, -0.08, 0.013, 4);
    ink(s, "#7d8a80", 0, "tin").box(0.27, -0.03, 0.05, 0.14, 0.14, 0.11, { bev: 0.008 });
    wall(s, 0.27, 0.05, 0.14, 0.11, 0, () => (ink(s, "#5f6b62"), [-0.032, 0.032].forEach((x) => quad(s, x, 0.012, 0.056, 0.084, 0.002)), ink(s, HAZ), s.plate([[-0.025, 0.03, 0.004], [0.025, 0.03, 0.004], [0, 0.075, 0.004]], [0, 0, 1])));
    ink(s, "#3f4a44", 0, "metal").tube([[0.2, 0.02, 0.04], [0.14, 0.012, 0.03], [0.1, 0.03, 0.01]], 0.01, 4);
    const r = make();
    ink(r, "#e0dccf").cyl(0, 0, -0.03, 0.036, 0.04, 9, { ax: "z" }).cyl(0, 0, 0.01, 0.036, 0.04, 9, { ax: "z", r2: 0.008 });
    r.rep(3, (i) => {
      r.push().turn("z", (i * TAU) / 3);
      for (const [a, e, u, v, c] of [[0.02, 0.12, 0.016, 0.038, 0], [0.12, 0.34, 0.038, 0.022, 0], [0.34, 0.42, 0.022, 0.009, 1]]) {
        const q = (y, w, t) => [[-w * 0.35, y, 0.012 + t], [w, y, 0.012 - t], [w * 0.4, y, -0.004]];
        ink(r, c ? "#c98a3a" : "#e6e2d6", 0.02).loft([q(a, u, 0.012 - a * 0.02), q(e, v, 0.012 - e * 0.02)], { flat: 1 });
      }
      r.pop();
    });
    return { parts: [part(s, { ground: false }), { ...part(r, { ground: false }), at: [0, 1.045, 0.11], mv: "spin", ax: [0, 0, 1], sp: -1.5 }] };
  };
  // Containerstapel mit Plane und Fässern
  DEF.containers = (s) => {
    [[-0.3, 0, 0.12, 0.04, "#6d8571"], [-0.29, 0.1, 0.11, 0.1, "#b88a3a"], [0.02, 0, -0.01, 0, "#8a6a52"], [0.03, 0.1, -0.01, -0.04, "#5a7a6a"], [0.01, 0.2, -0.01, 0.05, "#a8743c"], [-0.28, 0, -0.11, 0, "#d2c8b0"], [0.36, 0, 0.14, 1.2, "#7d8a90"], [0.32, 0, -0.18, 0.1, "#b88a3a"]].forEach(([x, y, z, a, c]) => container(s, x, y * 1.03, z, a, c, 0.29));
    ink(s, "#5d6a4c", 0.05, "canvas").ext([[0.46, -0.08], [0.6, -0.06], [0.58, 0.08], [0.45, 0.06]], 0, 0.11, { top: [0.8, 0.8], bev: 0.015 });
    drum(s, -0.1, 0.24, "#5f7a62"), drum(s, -0.05, 0.22, HAZ), drum(s, -0.075, 0.275, "#7d8a90"), crate(s, 0.1, 0.22, 0.07), crate(s, 0.17, 0.17, 0.05, "#8a6a42");
    return { parts: [part(s)] };
  };

  // ---------- Natur ----------
  const trunk = (s, l, r, c = "#5a4433", n = 5) => ink(s, c, 0.05).tube(l, (t) => r * (1 - t * 0.55), n, { cap: false });
  /** Pflanzen zeichnet nature.js. Hier stehen Bäume nur als grobe Körper: für Sichtprüfung und Umriss, höchstens 150 Dreiecke. */
  const TREE = Object.fromEntries(
    Nature.TREES.map((k) => [
      k,
      (s) => {
        const B = Nature.body(k);
        for (const [l, r] of B.limbs) trunk(s, l, r, B.bark, B.limbs.length > 2 ? 3 : 5);
        for (const [x, y, z, r, sy] of B.balls) ink(s, "#6f8a3a", 0, "leaf").ball(x, y, z, r, B.balls.length > 1 ? 6 : 8, { sy });
        if (B.cone) ink(s, "#4d6b43", 0, "leaf").cyl(0, B.cone[0], 0, B.cone[1], B.cone[2] - B.cone[0], 8, { r2: 0.01 });
      },
    ]),
  );
  /** Stellt eine echte Pflanze aus nature.js in das Modell: terrain.js pflanzt sie dort, wo das Modell steht. */
  const plant = (s, name, x, z, size, a = 0, y = 0) => (s.plants = s.plants || []).push([name, x, y, z, size, a]);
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
  /** Die Gruppen, die nature.js zeichnet, als grobe Körper. */
  const rocks = (b, l) => Object.fromEntries(l.map((k) => [k, (s) => Nature.ROCKS[b + "_" + k].forEach(([x, z, r, h, y = 0], i) => stone(s, x, z, r, h, CLIFF[b][0], { y, n: 7, m: i ? 2 : 3 }))]));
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
      trees: ["oak", "linden", "birch", "pine", "spruce"],
      yard: ["apple", "birch", "apple", "linden"],
      rocks: rocks("temperate", ["rock0", "rock1", "crag0", "crag1"]),
      plants: {
        bush: (s) => crown(s, [[-0.05, 0.06, 0, 0.1, "#50693a"], [0.08, 0.05, 0.03, 0.08, "#64783c"]], 27),
        grass: (s) => (blades(s, 0, 0, 14, 0.13, 0.07, "#7a8a45"), blades(s, 0.09, 0.05, 8, 0.09, 0.05, "#66793c")),
        flowers: (s) => (blades(s, 0, 0, 14, 0.09, 0.1, "#607a3c"), bloom(s, spots(s, 5, 0.09, 0.09, 0.12), ["#d9b43c", "#cf5a44", "#efe6d2"])),
        poppy: (s) => (blades(s, 0, 0, 12, 0.13, 0.09, "#7d8c4c"), bloom(s, spots(s, 6, 0.1, 0.11, 0.15), ["#c23b2c", "#b03028"], 0.022)),
        fern: (s) => crown(s, [[0, 0.04, 0, 0.12, "#5a7a38", 0.5]], 20),
        shrooms: (s) => ink(s, "#8f5c34").ball(0, 0.02, 0, 0.05, 5, { sy: 0.6 }),
        stump: (s) => ink(s, "#6b5a48").cyl(0, -0.03, 0, 0.05, 0.1, 7),
        reed: (s) => {
          blades(s, 0, 0, 16, 0.24, 0.07, "#7d8a48", 0.009);
          for (const [x, y, z] of spots(s, 4, 0.05, 0.2, 0.27)) ink(s, "#5c3f2c").cyl(x, y, z, 0.01, 0.05, 4, { cap: false }), s.tri([x - 0.004, 0, z], [x + 0.004, 0, z], [x, y, z], [0, 0, 1]);
        },
      },
      shore: {
        ...rocks("temperate", ["pebbles"]),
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
      trees: ["banana", "palm", "palm2", "palm", "kapok"],
      yard: ["palm2", "banana", "palm"],
      rocks: rocks("tropic", ["rock0", "rock1", "crag0", "crag1"]),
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
          plant(s, "palm", -0.21, 0, 0.74), plant(s, "palm", 0.23, 0, 0.68, 2);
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
      yard: ["datepalm", "cypress", "datepalm", "acacia"],
      rocks: rocks("desert", ["rock0", "rock1", "hoodoo", "crag0", "crag1"]),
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
        ...rocks("desert", ["pebbles"]),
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
          plant(s, "datepalm", -0.27, -0.13, 1), plant(s, "palm", 0.27, -0.14, 0.75, 1), plant(s, "datepalm", 0.08, -0.25, 0.7, 2);
          for (const [x, z, k] of [[-0.29, 0.08, 1], [-0.17, 0.2, 0.8], [0.31, 0.06, 0.9], [0.14, 0.2, 0.7]]) plant(s, "desert_esparto", x, z, k, x * 20);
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
      trees: ["fir", "fir2", "fir", "larch", "fir", "snag"],
      yard: ["fir", "fir2", "snag"],
      rocks: {
        ...rocks("arctic", ["rock0", "rock1", "crag0", "crag1"]),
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
      yard: ["treefern", "ember", "blackpine"],
      rocks: {
        ...rocks("volcanic", ["rock0", "rock1", "crag0", "crag1"]),
        basalt: (s) => columns(s, [[0, 0, 0.5], [0.095, 0.055, 0.38], [-0.095, 0.055, 0.42], [0, 0.11, 0.24], [0.095, -0.055, 0.44], [-0.095, -0.055, 0.32], [0.19, 0, 0.17], [-0.19, 0, 0.13]]),
        lavarock(s) {
          cliff(s, "volcanic", [[0, 0, 0.2, 0.36], [0.18, 0.08, 0.1, 0.16]]);
          s.col("#ff5a18", "glow");
          for (const [a, b, c, d] of [[-0.06, 0.02, -0.02, 0.13], [-0.02, 0.13, -0.05, 0.22], [-0.02, 0.13, 0.04, 0.2], [0.04, 0.2, 0.03, 0.27]]) line(s, a, b, c, d, 0.013, 0.2 - Math.abs(b + d) * 0.13);
        },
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
        ...rocks("volcanic", ["pebbles"]),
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
    // yard: Bäume, die an Städten und Gehöften stehen
    SETS[b] = { trees: NATURE[b].trees, yard: NATURE[b].yard || NATURE[b].trees };
    for (const g of ["rocks", "plants", "shore", "extras"])
      SETS[b][g] = Object.entries(NATURE[b][g]).map(([k, f]) => {
        const n = b + "_" + k;
        DEF[n] = (s) => {
          f(s);
          return { parts: [{ ...part(s, { smooth: g == "rocks" || g == "shore" ? 24 : 50 }), two: 1 }], smoke: s.smoke || [], plants: s.plants || [] };
        };
        return n;
      });
  }

  // ---------- Zugriff ----------
  const memo = new Map();
  /**
   * Netz für die Gesamtansicht: ohne alle Körper, die dort dünner als ein Bildpunkt oder nur ein paar Punkte groß sind (Balken,
   * Sprossen, Krüge). Zu einem Körper gehören Dreiecke, die sich eine Ecke teilen. Was leuchtet, bleibt, und aus den Scheiben
   * eines Fensters wird eine.
   */
  const sparse = ({ data, n, box }) => {
    const B = Shape.SIZE,
      f = new Float32Array(data),
      u8 = new Uint8Array(data),
      i8 = new Int8Array(data),
      i32 = new Int32Array(data),
      T = n / 3,
      up = new Int32Array(T),
      q = new Int32Array(n * 3),
      mask = (1 << (33 - Math.clz32(n))) - 1,
      tab = new Int32Array(mask + 1).fill(-1),
      root = (x) => {
        while (up[x] != x) x = up[x] = up[up[x]];
        return x;
      };
    for (let v = 0; v < n; v++) {
      const t = (v / 3) | 0;
      if (v % 3 == 0) up[t] = t;
      const [x, y, z] = [0, 1, 2].map((a) => (q[v * 3 + a] = Math.round(f[(v * B) / 4 + a] * 4096)));
      let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask,
        o;
      while ((o = tab[h]) >= 0 && (q[o * 3] != x || q[o * 3 + 1] != y || q[o * 3 + 2] != z)) h = (h + 1) & mask;
      if (o < 0) tab[h] = v;
      else up[root(t)] = root((o / 3) | 0);
    }
    const S = new Map();
    for (let v = 0; v < n; v++) {
      const r = root((v / 3) | 0),
        m = u8[v * B + 19];
      let s = S.get(r);
      if (!s) S.set(r, (s = { lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], lit: 0 }));
      if (m == Shape.MAT.pane || m == Shape.MAT.lamp || m == Shape.MAT.glow) s.lit = 1;
      for (let a = 0; a < 3; a++) {
        const x = q[v * 3 + a];
        if (x < s.lo[a]) s.lo[a] = x;
        if (x > s.hi[a]) s.hi[a] = x;
      }
    }
    for (const s of S.values()) {
      const e = s.hi.map((x, i) => (x - s.lo[i]) / 4096),
        level = e[1] < 0.002, // gemalte Striche: Piste, Landekreis
        [a, b] = e.sort((x, y) => y - x);
      s.big = s.lit || (a > 0.07 && b > 0.02) || (a > 0.16 && b > 0.0125) || (level && a > 0.03 && b > 0.006);
    }
    const out = new Uint8Array(data.byteLength),
      F = new Float32Array(out.buffer),
      W = B / 4;
    let k = 0;
    for (let v = 0; v < n; ) {
      if (u8[v * B + 19] != Shape.MAT.pane) {
        if (S.get(root(v / 3)).big) out.set(u8.subarray(v * B, (v + 3) * B), k * B), (k += 3);
        v += 3;
        continue;
      }
      // Die Scheiben eines Fensters stehen hintereinander und haben dieselbe Farbe. a … d: Grenzen in der Ebene der Wand
      const v0 = v,
        N = unit([0, 1, 2].map((i) => i8[v * B + 12 + i])),
        x = unit(Math.abs(N[1]) > 0.95 ? [1, 0, 0] : cross([0, 1, 0], N)),
        y = cross(N, x),
        dot = (p, e) => f[p * W] * e[0] + f[p * W + 1] * e[1] + f[p * W + 2] * e[2],
        z = dot(v, N),
        flat = (v) => v < n && i32[v * W + 4] == i32[v0 * W + 4] && [v, v + 1, v + 2].every((i) => Math.abs(dot(i, N) - z) < 0.002);
      let [a, b, c, d] = [9, -9, 9, -9];
      do
        for (let i = 0; i < 3; i++, v++) {
          const p = dot(v, x),
            q = dot(v, y);
          (a = Math.min(a, p)), (b = Math.max(b, p)), (c = Math.min(c, q)), (d = Math.max(d, q));
        }
      while (flat(v));
      if (v - v0 < 7) {
        out.set(u8.subarray(v0 * B, v * B), k * B), (k += v - v0);
        continue;
      }
      for (const [p, q] of [[a, c], [b, c], [b, d], [a, c], [b, d], [a, d]]) {
        out.set(u8.subarray(v0 * B, v0 * B + B), k * B);
        for (let i = 0; i < 3; i++) F[k * W + i] = x[i] * p + y[i] * q + N[i] * z;
        out.fill(0, k * B + 20, k * B + 23); // keine gebrochenen Kanten
        k++;
      }
    }
    return { data: out.slice(0, k * B).buffer, n: k, box };
  };
  /**
   * Baut große Bauten in bis zu drei Fassungen. lod nennt die Abstände, auf die ein Teil gilt: 1 nah, 2 mittel, 4 fern; ohne
   * Angabe alle. Die nahe gibt es ab der Güte high. Lohnt eine Fassung nicht, steht die nächstfeinere dafür.
   */
  const stages = (name, f, b) => {
    if (!LOD.test(name)) return f(make(), b);
    const q = Shape.fine;
    let N = null;
    if (q > 1) {
      rich = true;
      N = f(make(), b).parts;
      rich = false;
      Shape.fine = 1;
    }
    const m = f(make(), b);
    Shape.fine = q;
    m.parts = m.parts.flatMap((p, i) => {
      const near = N && N[i].mesh.n > p.mesh.n * 1.15,
        far = sparse(p.mesh),
        save = far.n < p.mesh.n * 0.85,
        L = [{ ...p, lod: (near ? 0 : 1) + 2 + (save ? 0 : 4) }];
      if (near) L.unshift({ ...N[i], lod: 1 });
      if (save) L.push({ ...p, mesh: far, lod: 4 });
      return L.length > 1 ? L : [p];
    });
    return m;
  };
  const LOD = /^(city|factory|airfield|harbor|radar|rig|hq|lighthouse|gatehouse|ruins)/;
  /** Modell zum Namen in der Bauweise der Landschaft; gebaut wird beim ersten Aufruf. */
  const get = (name, biome = "temperate") => {
    const f = DEF[name],
      b = STY[biome] ? biome : "temperate",
      k = (f && f.length > 1 ? name + "/" + b : name) + (Shape.fine > 1 ? "+" : "");
    if (!f) throw new Error("Props: unbekannter Name " + name);
    if (!memo.has(k)) {
      const m = stages(name, f, b),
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
