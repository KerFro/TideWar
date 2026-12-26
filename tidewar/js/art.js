// Erzeugt mit node tools/portraits/build.mjs aus tools/portraits/art.src.js. Bitte dort ändern, nicht hier.
// Alle 2D-Bilder als SVG im Code: Porträts, Wappen, Orden, Symbole und Schriftzug. Keine Dateien, keine Schriften.
//   Art.face(who, mood)   Porträt 240 × 280, mood: calm grin angry worried grim hurt
//   Art.emblem(p)         1 Meridian League, 2 Cinder Pact, sonst neutral
//   Art.medal(kind, on)   win fast clean secret iron (im Menü auch gold silver bronze)
//   Art.icon(name)        einfarbig in der Schriftfarbe, 24 × 24
//   Art.logo()            Schriftzug; oben die Schriftfarbe, unter der Wasserlinie Fahrwasserblau
// Unbekannte Namen liefern ein leeres, gültiges Bild. Der Wurzelknoten trägt nie Größe oder Lage.
//
// So entstehen die Porträts: Körper, Kopf, Haar und Kleidung liegen als gepackte Tonflächen vor (CAST, je Stoff
// 4 bis 5 Töne, Schlüssellicht links oben, kühles Gegenlicht rechts). Augen, Brauen, Mund und Falten zeichnet der
// Code für jede Stimmung neu, mit derselben Kamera, unter der die Flächen des Kopfes entstanden sind.
const Art = (() => {
  let uid = 0; // laufende Nummer, damit Bezeichner auf einer Seite eindeutig bleiben
  const mix = (a, b, t) => a + (b - a) * t,
    num = (l) => l.map((v, i) => (i && v >= 0 ? " " : "") + v).join("");
  // ---------- Werkzeug ----------
  /** Kamera der Figur: Punkt am Kopf (10 cm = 1, Augenlinie y = 0, Blick +z) → Bildpunkt */
  const lens = ([yaw, pitch, roll, S, cx, cy]) => {
    const [a, b, c] = [yaw, pitch, roll].map(Math.cos),
      [d, e, f] = [yaw, pitch, roll].map(Math.sin);
    return (x, y, z) => {
      y += 0.5;
      z += 0.15;
      const p = a * x + d * z,
        q = a * z - d * x,
        r = b * y - e * q,
        k = (S * 16) / (16.15 - e * y - b * q);
      return [cx + k * (c * p - f * r), cy - k * (f * p + c * r - 0.5)];
    };
  };
  /** Geschlossene weiche Linie (B-Spline) um Stützpunkte, Ausgabe in Fünfteln; doppelte Punkte ergeben Ecken */
  const soft = (P) => {
    const E = P.map((p) => p.map((v) => Math.round(v * 2.5) * 2)),
      n = E.length,
      M = E.map((p, i) => p.map((v, k) => (v + E[(i + 1) % n][k]) / 2)),
      s = M[n - 1];
    let d = "M" + num(s) + "q" + num([E[0][0] - s[0], E[0][1] - s[1], M[0][0] - s[0], M[0][1] - s[1]]) + "t";
    for (let i = 1; i < n; i++) {
      const v = num([M[i][0] - M[i - 1][0], M[i][1] - M[i - 1][1]]);
      d += (i > 1 && v[0] != "-" ? " " : "") + v;
    }
    return d + "z";
  };
  /** Band längs der Bildkurve f(0..1) mit Breite w(t), an den Enden spitz oder stumpf */
  const band = (f, w, n = 3) => {
    const a = [],
      b = [],
      tip = [w(0) < 0.5, w(1) < 0.5]; // spitze Enden brauchen nur einen Punkt
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        [x, y] = f(t),
        q = f(Math.min(1, t + 0.03)),
        o = f(Math.max(0, t - 0.03)),
        l = (Math.hypot(q[0] - o[0], q[1] - o[1]) || 1) * 2,
        k = w(t) / l,
        u = (q[1] - o[1]) * k,
        v = (o[0] - q[0]) * k;
      a.push([x + u, y + v]);
      b.unshift([x - u, y - v]);
    }
    if (tip[1]) b.shift();
    else b.unshift(b[0]);
    if (tip[0]) b.pop();
    else b.push(b[b.length - 1]);
    return soft([a[0], ...a, a[n], ...b]);
  };
  /** Sichelförmiger Stichelstrich von a über b nach c, in der Mitte w breit */
  const cut = (a, b, c, w) => {
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1,
      u = ((c[1] - a[1]) / l) * w,
      v = ((a[0] - c[0]) / l) * w,
      R = (x) => Math.round(x * 5),
      [X, Y, x, y] = [a[0], a[1], c[0] - a[0], c[1] - a[1]].map(R),
      m = (k) => [R(b[0] + u * k - a[0]), R(b[1] + v * k - a[1])],
      [p, q] = m(-1);
    return `M${num([X, Y])}q${num([...m(1), x, y])}q${num([p - x, q - y, -x, -y])}`;
  };
  const el = (d, c, o) => (d ? `<path d="${d}" fill="${c}"${o ? ` opacity="${o}"` : ""}/>` : "");

  // ---------- Gesichtszüge ----------
  // Augen, Brauen, Mund und Falten entstehen aus wenigen Maßen am Kopf der Figur und den Werten der Stimmung:
  //   up/lo Ober-/Unterlid offen (1 = normal) · gx/gy Blick · bi/bo Braue innen/außen angehoben · ba mehr Bogen
  //   mc Mundwinkel hoch · mk schief · mw Breite · mo offen · teeth Zahnreihe · mp Lippenfülle
  //   mb Mitte gehoben · dull ohne Augenglanz · tash [tiefer, breiter, höher] Schnurrbart
  //   pose [x, y, Drehung] des Kopfes. Paare [links, rechts] gelten je Auge im Bild.
  const two = (v, i) => (Array.isArray(v) ? v[i] : v);
  const bell = (t) => Math.sin(Math.PI * t);
  /** Augen, Brauen und Falten */
  function eyes(F, m, p3) {
    const S = F.cam[3],
      sk = F.pal.skin,
      E = F.eye,
      B = F.brow;
    let s = "";
    for (const sd of [-1, 1]) {
      const i = sd < 0 ? 0 : 1,
        up = two(m.up ?? 1, i),
        lo = two(m.lo ?? 1, i),
        far = sd * F.cam[0] > 0 ? 0.86 : 1,
        at = (u, v) => {
          if (u > 0) u *= far;
          const y = v + E.tilt * u,
            k = 1 - ((u * E.w) / (1.12 * E.r)) ** 2 - (y / (0.95 * E.r)) ** 2;
          return p3(sd * (E.x + u * E.w), E.y + y, E.z + E.r * Math.sqrt(Math.max(0.03, k)) + 0.004);
        },
        arc = (u, q) => Math.max(0, 1 - u * u) ** q,
        U = (u) => up * E.h * arc(u, 0.75) * (1 - (E.skew ?? 0.18) * u) - (1 - Math.min(1, up)) * 0.014,
        L = (u) => -lo * E.h * 0.62 * arc(u, 0.85) * (1 + 0.22 * u) - (1 - Math.min(1, lo)) * 0.004,
        dim = F.dim[i];
      if (up > 0.15) {
        const rim = [-1, -1, -0.72, -0.3, 0.2, 0.68, 1, 1].map((u) => at(u, U(u) * 1.06)),
          white = soft([...rim, ...[0.7, 0.25, -0.25, -0.7].map((u) => at(u, L(u) * 1.06))]),
          [gx, gy] = at((m.gx ?? 0) * 0.42 * sd, ((m.gy ?? 0) * 0.6 + 0.12) * E.h),
          r = E.ir * S,
          id = "e" + ++uid,
          R = (v) => Math.round(v * 5),
          disc = (x, y, q, f) => `<circle cx="${R(x)}" cy="${R(y)}" r="${Math.round(q * 50) / 10}" fill="${f}"/>`;
        s +=
          `<clipPath id="${id}"><path d="${white}"/></clipPath><g clip-path="url(#${id})">` +
          el("M0 0h999v999H0z", F.white[i]) +
          disc(gx, gy, r, F.iris[0]) +
          disc(gx + r * 0.1, gy + r * 0.16, r * 0.74, F.iris[1 + dim]) +
          disc(gx, gy, r * (m.pupil ?? 0.42), "#0c0f14") +
          el(soft([...rim, ...[0.68, 0.1, -0.68].map((u) => at(u, U(u) - 0.034))]), sk[0], 0.5) +
          (m.dull ? "" : disc(gx - r * 0.38, gy - r * 0.42, r * 0.26, dim ? "#c9d3d6" : "#fffaf0")) +
          "</g>";
      }
      // Wimpernlinie, Unterlid, Lidfalte
      const along = (a, b, y) => (t) => at(mix(a, b, t), y(Math.min(1, mix(a, b, t)), t)), // Kurve am Lid
        fold = (u, t) => Math.max(U(u), 0) + E.fold * (1.25 - 0.3 * up) * (0.55 + 0.75 * t),
        lash = (t) => S * E.lash * (0.35 + 1.1 * t - 0.75 * t ** 4);
      s +=
        el(band(along(-1, 1.1, (u) => U(u) + 0.006), lash, 4), F.lash) +
        el(band(along(1, -0.5, (u) => L(u) - 0.004), (t) => S * 0.018 * (1 - 0.8 * t), 2), sk[1 - dim]) +
        el(band(along(-0.9, 1.05, fold), (t) => S * 0.024 * bell(t * 0.95 + 0.03)), sk[1 - dim]);
      // Braue
      const q = two(m.bi ?? 0, i),
        o = two(m.bo ?? 0, i),
        h = B.arch + two(m.ba ?? 0, i),
        f = (t) => {
          const x = B.a + (q < 0 ? q * 0.25 : 0) * (1 - t) + (B.b - B.a) * t;
          return p3(sd * x, B.y + mix(q, o, t) + h * 4 * t * (1 - t) * (0.55 + 0.9 * t), B.z - B.k * x * x);
        },
        w = (t) => S * mix(mix(B.w[0], B.w[1], Math.min(1, t * 2.2)), B.w[2], Math.max(0, t * 2 - 1));
      if (B.edge) s += el(band((t) => [f(t)[0], f(t)[1] + w(t) * 0.55], w, 2), sk[1]); // Schatten unter hellen Brauen
      let d = band(f, w, 3);
      if (B.tuft)
        for (let k = 0; k < 5; k++) {
          const t = 0.08 + k * 0.19,
            a = f(t),
            c = f(Math.min(1, t + 0.22)),
            e = w(t) * B.tuft,
            mid = [(a[0] + c[0]) / 2, a[1] - e * 0.5];
          d += cut([a[0], a[1] + w(t) * 0.2], mid, [c[0] + sd * 1.5, c[1] - e], w(t) * 0.55);
        }
      s += el(d, F.browc[i]);
    }
    return s;
  }
  /** Mund mit Lippen, Öffnung und Zähnen */
  function mouth(F, m, p3) {
    const S = F.cam[3],
      Q = F.mouth,
      sk = F.pal.skin,
      op = m.mo ?? 0,
      full = m.mp ?? 1,
      arc = (t, q) => Math.max(0, 1 - t * t) ** q,
      base = (t) => ((m.mc ?? 0) + (m.mk ?? 0) * t) * Math.abs(t) ** 1.7 + (m.mb ?? 0) * (1 - t * t),
      up = (t) => base(t) + op * 0.018 * (1 - t * t) + 0.006 * Math.cos(t * 9) * (1 - t * t),
      dn = (t) => base(t) - op * 0.1 * arc(t, 0.7),
      bow = (t) => up(t) + Q.up * full * arc(t, 0.55) * (1 - 0.28 * Math.exp(-((t / 0.16) ** 2))),
      und = (t) => dn(t) - Q.lo * full * arc(t, 0.6),
      P = (t, y) => p3(t * Q.w * (m.mw ?? 1), Q.y + y, Q.z - Q.k * t * t),
      run = (f, ...l) => l.map((t) => P(t, f(t)));
    const along = (a, b, y) => (t) => P(mix(a, b, t), y(mix(a, b, t))),
      thin = S * (Q.line ?? 0.026);
    let s =
      el(soft([...run(up, -1, -1), ...run(bow, -0.8, -0.42, -0.18, 0, 0.18, 0.42, 0.8), ...run(up, 1, 1, 0.4, -0.4)]), F.lip[0]) +
      el(soft([...run(dn, -0.93, -0.93), ...run(und, -0.6, -0.2, 0.2, 0.6), ...run(dn, 0.93, 0.93, 0.4, -0.4)]), F.lip[1]);
    if (F.lip[2]) {
      const mid = (u) => mix(dn(u), und(u), 0.42); // Licht auf der Unterlippe
      s += el(band(along(-0.62, 0.18, mid), (t) => S * Q.lo * 0.36 * full * bell(t), 2), F.lip[2]);
    }
    if (op) {
      s += el(soft([...run(up, -1, -1, -0.5, 0, 0.5, 1, 1), ...run(dn, 0.55, 0, -0.55)]), "#2a1218");
      const half = (t) => mix(up(t), dn(t), m.teeth);
      if (m.teeth) s += el(soft([...run(up, -0.78, -0.78, 0, 0.78, 0.78), ...run(half, 0.5, -0.5)]), "#d9cdb8");
    }
    return (
      s +
      el(band(along(-1.04, 1.04, up), (t) => thin * (0.55 + 0.75 * bell(t) + 0.3 * Math.cos(2 * Math.PI * t)), 4), sk[0]) +
      el(band(along(-0.55, 0.6, (u) => und(u) - 0.035), (t) => S * 0.035 * bell(t), 2), sk[1], 0.8)
    );
  }
  /** Falten: feste der Figur (F.lines), dazu die der Stimmung, stärker mit dem Alter */
  function folds(F, m, p3) {
    const age = F.age,
      M = F.mouth,
      E = F.eye,
      bi = (two(m.bi ?? 0, 0) + two(m.bi ?? 0, 1)) / 2,
      l = [...(F.lines || [])],
      add = (...v) => l.push(v), // von, über, nach (Punkte am Kopf), Breite, Hautton
      z = F.brow.z,
      [nw, nl, nz] = F.nose,
      c = m.mc ?? 0,
      w = M.w * (m.mw ?? 1);
    for (const s of [-1, 1]) {
      // Nasenloch, auf der nahen Seite auch der Nasenflügel
      const near = s * F.cam[0] < 0,
        nose = [s * nw * 0.35, nl - 0.075, nz - 0.07];
      add(nose, [s * nw * 0.75, nl - 0.055, nz - 0.1], [s * nw * 1.05, nl - 0.085, nz - 0.16], near ? 3 : 2, 0);
      if (near)
        add(
          [s * (nw + 0.035), nl + 0.045, nz - 0.2],
          [s * (nw + 0.085), nl - 0.02, nz - 0.2],
          [s * (nw + 0.03), nl - 0.085, nz - 0.18],
          1.3,
          1
        );
    }
    // Zornfalten zwischen den Brauen, Sorgenfalten auf der Stirn
    if (bi < -0.03) for (const s of [-1, 1]) add([s * 0.05, 0.05, z], [s * 0.075, 0.14, z + 0.02], [s * 0.04, 0.27, z], 1 - bi * 9, 1);
    if (bi > 0.04 && F.fore)
      for (let k = 0; k <= Math.round(age * 2) && k < 3; k++) {
        const y = 0.37 + k * 0.1;
        add([-0.36, y, z - 0.14], [0, y + 0.07, z + 0.02], [0.3, y + 0.01, z - 0.1], 0.7 + bi * 5, 2);
      }
    for (const s of [-1, 1]) {
      const cx = s * (w + 0.05),
        cy = M.y + c + (m.mk ?? 0) * s,
        near = s * F.cam[0] < 0;
      // Nasolabialfalte, Mundwinkel, Krähenfüße, Tränensack
      if (c > 0.03 || age > 0.4) {
        const tone = 1 + (s < 0 && !F.dim[0] ? 1 : 0),
          from = [s * 0.19, -0.33, 0.84];
        add(from, [s * 0.33, -0.42, 0.78], [cx * 1.06, cy + 0.02, 0.68], (c > 0.03 ? 1.4 : 0.7) + age * 0.7, tone);
      }
      if (c < -0.03 || (m.mo && c < 0))
        add([cx * 0.98, cy, 0.68], [cx * 1.08, cy - 0.08, 0.66], [cx * 1.02, cy - 0.17, 0.62], 0.9 + age * 0.6, 1);
      if (near && (age > 0.4 || c > 0.04))
        for (const k of [-1, 0, 1]) {
          const x = E.x + E.w;
          add(
            [s * (x + 0.035), E.y + k * 0.03, 0.55],
            [s * (x + 0.09), E.y + k * 0.06 + 0.005, 0.5],
            [s * (x + 0.15), E.y + k * 0.095, 0.4],
            0.5 + age * 0.5,
            2
          );
        }
      if (age > 0.4) {
        const y = E.y - 0.1;
        add([s * (E.x - 0.13), y, 0.72], [s * E.x, E.y - 0.165, 0.73], [s * (E.x + 0.15), y, 0.62], 0.6 + age * 0.6, 2);
      }
    }
    const d = ["", "", ""];
    for (const [a, b, c, w, k = 1] of l) d[k] += cut(p3(...a), p3(...b), p3(...c), w);
    return d.map((v, k) => el(v, F.pal.skin[k])).reverse().join("");
  }
  /** Einzelne Haarstriche [von, über, nach, Breite, Farbe] */
  const strands = (F, p3) => F.comb.map(([a, b, c, w, f]) => el(cut(p3(...a), p3(...b), p3(...c), w), f)).join("");
  const SMUT = [[-1.3, 0.3], [-0.9, -0.35], [0, -0.3], [0.4, -0.95], [1.4, -1], [0.9, -0.5], [1.5, -0.2], [0.7, 0.4], [-0.1, 0.35],
    [-0.5, 0.8]]; // Umriss eines Rußflecks
  /** Spuren des Gefechts: Ruß, Verband um die Stirn, Schrammen, Pflaster */
  function wounds(F, p3) {
    const S = F.cam[3],
      H = F.hurt,
      R = (v) => Math.round(v * 5);
    let s = "";
    // Ruß: ein mit der Hand verwischter Fleck, darin ein dunklerer Kern
    for (const [x, y, z, r] of H.soot || []) {
      const [X, Y] = p3(x, y, z),
        at = (l, k) => soft(l.map(([u, v]) => [X + u * r * k, Y + v * r * k]));
      s += el(at(SMUT, 1) + (r > 8 ? at(SMUT, 0.55) : ""), "#1d1517", 0.36);
    }
    if (H.band) {
      const [y, t, w] = H.band,
        f = (u) => {
          const a = mix(-1.75, 1.75, u);
          return p3(0.78 * Math.sin(a), y + t * Math.sin(a), Math.cos(a) - 0.13);
        },
        low = (u) => [f(u)[0], f(u)[1] + S * w * 0.26],
        [X, Y] = p3(...(H.spot || [-0.3, y + 0.02, 0.8]));
      s +=
        el(band(f, () => S * w, 5), "#efe5cf") +
        el(band((u) => low(mix(F.cam[0] > 0 ? 0.52 : 0.6, 1, u)), () => S * w * 0.5, 2), "#a99a8c", 0.8) +
        el(band((u) => f(mix(0.12, 0.7, u)), () => 0.7, 2), "#c3b49c") +
        `<ellipse cx="${R(X)}" cy="${R(Y)}" rx="22" ry="17" fill="#9c2f26" opacity=".9"/>`;
    }
    for (const [a, b, c, w] of H.cuts || []) s += el(cut(p3(...a), p3(...b), p3(...c), w), "#8e2a24");
    if (H.tape) {
      const [x, y, z, a] = H.tape,
        [X, Y] = p3(x, y, z);
      s +=
        `<g transform="translate(${R(X)} ${R(Y)}) rotate(${a})">` +
        el("M-40-14q0-6 6-6h68q6 0 6 6v28q0 6-6 6h-68q-6 0-6-6z", "#efe0c4") +
        el("M-13-20h26v40h-26z", "#cdb797") +
        "</g>";
    }
    return s;
  }

  // ---------- Hintergründe ----------
  // Je Eintrag: Pfad, Farbe, Deckkraft, Linienbreite (ohne Breite: Fläche). Zahl statt Pfad: Fläche ab dieser Höhe.
  // Linien enden rund, kurze dicke Striche geben also Punkte und Scheiben.
  const paint = ([d, c, o, w]) => {
    if (d >= 0) d = `M0 ${d}h240v280H0z`;
    return w ? `<path d="${d}" stroke="${c}" stroke-width="${w}"${o < 1 ? ` opacity="${o}"` : ""}/>` : el(d, c, o);
  };
  const scene = (l) => `<g fill="none" stroke-linecap="round">${l.map(paint).join("")}</g>`;
  const SCENE = {
    // Leuchtturm bei Nacht, der Strahl streicht hinter dem Kopf vorbei
    holt: [
      [0, "#143346"],
      [58, "#1a4359"],
      [108, "#255b73"],
      [146, "#4c8a97"],
      [172, "#113043"],
      ["M204 74 0 6v100z", "#f3dfa6", 0.14],
      ["M204 74 0 34v42z", "#f3dfa6", 0.2],
      ["M204 74l36-9v18z", "#f3dfa6", 0.35],
      ["M4 180h34M50 180h16M0 188h18M28 188h40M12 197h24", "#4c8a97", 0.6, 1.2],
      ["M164 190l12-13 9-8 12 2 18-3 25 10v30h-76z", "#0b1e2b"],
      ["M197 88h14l6 82h-26z", "#ece2cb"],
      ["M195.7 105h16.6l1.3 17h-19.2zM193.2 139h21.6l1.1 16h-23.8z", "#a13a2e"],
      ["M205 88h6l6 82h-10z", "#0f2c3d", 0.42],
      ["M191 84h26v4.5h-26zM203.3 57h1.4v7h-1.4z", "#0b1e2b"],
      ["M197.5 71h13v13h-13z", "#fbe6a4"],
      ["M195 71q9-14 18 0z", "#a13a2e"],
      ["M202 72v11M206 72v11", "#0b1e2b", 1, 1],
    ],
    // Die Mauer von Saltgate mit dem Wassertor
    okoro: [
      [0, "#36616e"],
      [44, "#4d7c84"],
      [88, "#769a94"],
      [124, "#a7ae90"],
      ["M58 78V34", "#2b4047", 1, 1.6],
      ["M59 35l22 6-22 7z", "#3e9bdc"],
      ["M0 90h8V78h14v12h11V78h14v12h11V78h14v12h12v190H0z", "#5d7070"],
      [
        "M0 104h84M0 120h84M0 136h84M0 152h84M0 168h84M0 184h84M28 90v14M58 90v14M14 104v16M44 104v16M28 120v16M58 120v16" +
          "M14 136v16M44 136v16M28 152v16M14 168v16M44 168v16",
        "#41565a",
        1,
        1.1,
      ],
      ["M172 60h7V46h14v14h10V46h14v14h10V46h13v234h-68z", "#495e62"],
      ["M172 60h6v220h-6z", "#8d9c8e"],
      ["M179 76h61M179 92h14M179 108h10M179 124h7", "#34484d", 1, 1.1],
      ["M187 210v-76a25 25 0 0 1 50 0v76z", "#162a33"],
      ["M196 113v90M206 110v90M216 110v90M226 113v90M188 126h48M188 146h48M188 166h48M188 186h48", "#6d817f", 0.8, 1.5],
    ],
    // Wolkentürme und ein Doppeldecker
    reyes: [
      [0, "#1c5571"],
      [46, "#296f8e"],
      [98, "#4a94ab"],
      [150, "#7fb7c0"],
      ["M124 210a22 22 0 0 1 22-34 25 25 0 0 1 32-39 27 27 0 0 1 43-19 24 24 0 0 1 19 0v120z", "#a9cbcc"],
      ["M140 214a18 18 0 0 1 20-24 21 21 0 0 1 28-26 25 25 0 0 1 44-12l8-1v80z", "#e8e4d2"],
      ["M164 214a16 16 0 0 1 20-14 17 17 0 0 1 24-12 20 20 0 0 1 32-6v50z", "#bcd2cd"],
      ["M0 112a21 21 0 0 1 28 10 19 19 0 0 1 24 16 17 17 0 0 1 21 17 14 14 0 0 1 16 15v50H0z", "#a9cbcc"],
      ["M0 136a19 19 0 0 1 24 10 16 16 0 0 1 22 13 14 14 0 0 1 18 14 13 13 0 0 1 16 15v30H0z", "#e8e4d2"],
      ["M0 164a18 18 0 0 1 22 8 16 16 0 0 1 20 12 12 12 0 0 1 16 14 9 9 0 0 1 10 10v8H0z", "#bcd2cd"],
      ["M12 46l8-1 4-9 6-.8-1 8.6 20-3.6 10 .2 4 3.8-3 4.7-13 3-26 1zM27 26l35-6 .7 3.3-35 6zM30 52l30-5.3.6 3.2-30 5.3z", "#0f2f40"],
      ["M36 28l3 22M42 27l3 22M56 24l3 22M65 34l3 19M53 52l1 5", "#0f2f40", 1, 1.2],
      ["M54.5 58h.1", "#0f2f40", 1, 5.5],
    ],
    // Der Funkraum: Skalen, Knöpfe, Lautsprecher
    finch: [
      [0, "#122a34"],
      ["M0 22h80v190H0zM166 40h74v170h-74z", "#1f4650"],
      ["M0 24h80M166 42h74", "#4f7f84", 1, 3],
      ["M32 62h.1", "#0c1d25", 1, 45],
      ["M32 62h.1", "#d9cfae", 1, 37],
      ["M18 66a14.5 14.5 0 0 1 28 0M32 64l8-13", "#27383b", 1, 1.4],
      ["M8 98h52v46H8z", "#0c1d25"],
      ["M13 104h42M13 111h42M13 118h42M13 125h42M13 132h42M13 139h42M191 164h44M191 171h44M191 178h44", "#3c6a70", 1, 2],
      ["M214 112h.1", "#0c1d25", 1, 32],
      ["M214 112h.1", "#b98838", 1, 24],
      ["M15 160h.1M36 160h.1M57 160h.1", "#b98838", 1, 14],
      ["M15 160l-3-5M36 160l4-4.5M57 160v-6M214 112l7-8", "#33230f", 1, 1.8],
      ["M184 58h50v22h-50z", "#e2aa48"],
      ["M190 59v6M198 59v4M206 59v4M214 59v6M222 59v4M230 59v4", "#4b3112", 1, 1],
      ["M211 61v18", "#a3301f", 1, 1.6],
    ],
    // Schornsteine von Emberfall, Rauch zieht nach rechts ab
    stahl: [
      [0, "#40262a"],
      [40, "#5b3230"],
      [84, "#7d4336"],
      [122, "#a35d3f"],
      [150, "#c98850"],
      [
        "M20 40a14 14 0 0 1 18-16 18 18 0 0 1 32-8 16 16 0 0 1 26-6 20 20 0 0 1 34-6l14-9h96v60a18 18 0 0 1-26 4 14 14 0 0 1-18-14 14 14 0 0 1 " +
          "8-18 26 26 0 0 1-50 5 24 24 0 0 1-40 4 22 22 0 0 1-38 2 18 18 0 0 1-30 8z",
        "#2f2024",
      ],
      ["M14 46h16l4 150H10zM47 70h12l3 126H44zM193 62h17l5 134h-27z", "#231a20"],
      ["M14 46h4l-1 150h-7zM47 70h3.5l-.5 126h-6zM193 62h4.5l-1 134h-8.5z", "#7a4a3b"],
      ["M13 56h18v5H13zM192 74h19v5.5h-19z", "#8e2f28"],
      ["M0 176l18-14v14l18-14v14l18-14v14l18-14v60H0zM168 180l18-14v14l18-14v14l18-14v14l18-14v60h-72z", "#1b151b"],
      ["M7 189h.1M25 189h.1M43 189h.1M211 193h.1M229 193h.1", "#e8a24a", 1, 6],
    ],
    // Drei Geschützrohre vor dem Abendhimmel
    brandt: [
      [0, "#3a262c"],
      [50, "#553031"],
      [100, "#7a4238"],
      [146, "#a65f43"],
      ["M8 79.9 30 68.1 36.1 79.6 14.1 91.3zM16.7 89.9 33.5 81 58.8 127.6 41.2 137zM37.6 138.8 62.3 125.7 114.8 221.2 87.5 235.8zM65 25.9 87 14.1 93.1 25.6 71.1 37.3zM73.7 35.9 90.5 27 115.8 73.6 98.2 83zM94.6 84.8 119.3 71.7 124.9 78.9 97.5 93.5zM161 35.9 183 24.1 189.1 35.6 167.1 47.3zM169.7 45.9 186.5 37 211.8 83.6 194.2 93zM190.6 94.8 215.3 81.7 265.5 172.8 238.1 187.4z", "#1d171d"],
      ["M8 79.9 16.2 75.5 22.3 86.9 14.1 91.3zM16.7 89.9 23.4 86.4 48.2 133.2 41.2 137zM37.6 138.8 46.3 134.2 97.1 230.7 87.5 235.8zM65 25.9 73.2 21.5 79.3 32.9 71.1 37.3zM73.7 35.9 80.4 32.4 105.2 79.2 98.2 83zM94.6 84.8 103.3 80.2 107.1 88.4 97.5 93.5zM161 35.9 169.2 31.5 175.3 42.9 167.1 47.3zM169.7 45.9 176.4 42.4 201.2 89.2 194.2 93zM190.6 94.8 199.3 90.2 247.7 182.3 238.1 187.4z", "#5a4443"],
      ["M10.9 79.5 13.7 77.9 18.9 87.6 16 89.2zM18.8 88.8 20.9 87.7 45.6 134.6 43.4 135.8zM40.8 138.3 43.7 136.8 93.6 232.5 90.5 234.2zM67.9 25.5 70.7 23.9 75.9 33.6 73 35.2zM75.8 34.8 77.9 33.7 102.6 80.6 100.4 81.8zM97.8 84.3 100.7 82.8 103.7 90.2 100.5 91.9zM163.9 35.5 166.7 33.9 171.9 43.6 169 45.2zM171.8 44.8 173.9 43.7 198.6 90.6 196.4 91.8zM193.8 94.3 196.7 92.8 244.3 184.1 241.1 185.8z", "#a3806a"],
      ["M8 79.9a12.5 5 -28 1 1 22.1-11.7a12.5 5 -28 1 1 -22.1 11.7zM65 25.9a12.5 5 -28 1 1 22.1-11.7a12.5 5 -28 1 1 -22.1 11.7zM161 35.9a12.5 5 -28 1 1 22.1-11.7a12.5 5 -28 1 1 -22.1 11.7z", "#8d6a5c"],
      ["M11.4 78a8.6 3.2 -28 1 1 15.2-8.1a8.6 3.2 -28 1 1 -15.2 8.1zM68.4 24a8.6 3.2 -28 1 1 15.2-8.1a8.6 3.2 -28 1 1 -15.2 8.1zM164.4 34a8.6 3.2 -28 1 1 15.2-8.1a8.6 3.2 -28 1 1 -15.2 8.1z", "#0d0a0f"],
    ],
    // Bleicher Mond im Ring der Maschine
    nyx: [
      [0, "#141224"],
      [70, "#1a172e"],
      [140, "#221d3a"],
      ["M128 96h.1", "#2c2747", 1, 208],
      ["M128 96h.1", "#3f3860", 1, 184],
      ["M128 96h.1", "#15132a", 1, 172],
      ["M128 96h.1", "#aeb6b0", 1, 160],
      ["M128 16a80 80 0 0 1 0 160 88 88 0 0 0 0-160z", "#7d8794"],
      ["M66 90h.1M198 110h.1M84 50h.1M190 64h.1", "#939d9f", 1, 13],
      ["M174 40h.1M180 88h.1M58 116h.1", "#939d9f", 1, 7],
      ["M128-8v14M128 186v14M26 96h12M218 96h12M54 22l7 7M195 29l7-7", "#7466a0", 1, 7],
      ["M8 0v280M16 0v280M232 0v280M224 0v280", "#3f3860", 1, 1.6],
      ["M4 60h16v14H4zM4 150h16v14H4zM220 60h16v14h-16zM220 150h16v14h-16z", "#574c7e"],
    ],
    // Brandung am Leuchtturmfelsen
    pell: [
      [0, "#1f414d"],
      [40, "#2b5561"],
      [92, "#417077"],
      [128, "#6f989a"],
      [150, "#1d4a5a"],
      ["M14 40q7-7 12 1 6-7 13-2-8 0-12 6-5-6-13-5zM40 66q5-5 9 1 5-5 10-1-6 0-9 4.5-4-4.5-10-4.5zM196 34q7-7 12 1 6-7 13-2-8 0-12 6-5-6-13-5z", "#e6e2d2"],
      ["M160 210l12-34 12-20 10-4 8-22 13-6 9 12 16-4v78z", "#13242c"],
      ["M184 156l10-4 8-22 13-6-6 22-12 12-8 20-9 8z", "#34505a"],
      ["M150 206a12 12 0 0 1 12-20 10 10 0 0 1 14-16 9 9 0 0 1 14-6 8 8 0 0 1 12 6 12 12 0 0 1 16 8 12 12 0 0 1 22 2v32h-90z", "#dfe2d6"],
      ["M160 210a12 12 0 0 1 18-18 11 11 0 0 1 20-2 12 12 0 0 1 22 4 14 14 0 0 1 20 0v18h-80z", "#9fbdbb"],
      ["M0 126q22 2 36 18 16 18 44 22v50H0z", "#2f6878"],
      ["M0 134q20 3 33 18 16 18 42 22l5-8q-26-6-42-22-14-14-38-16z", "#9fbdbb"],
      ["M0 116a10 10 0 0 1 14 3 9 9 0 0 1 13 8 9 9 0 0 1 11 10 8 8 0 0 1 11 9 8 8 0 0 1 12 8 8 8 0 0 1 12 6l3 8q-28-4-44-22-14-14-32-14z", "#dfe2d6"],
      ["M0 154q16 3 28 16M0 170q12 2 20 12M36 172q10 8 22 10M88 160h12M150 160h12", "#6f989a", 0.8, 1.3],
      ["M20 106h.1M40 122h.1M58 136h.1M186 146h.1M208 150h.1M174 158h.1", "#dfe2d6", 1, 3],
    ],
  };

  // ---------- Figuren ----------
  /**
   * Packt Flächen aus: je Zahl ein oder zwei Zeichen, "~" beginnt eine neue Linie, "|" eine neue Fläche.
   * Zahlen einer Linie: Anfang x y, erster Bogen (vier Werte), danach Punkt für Punkt je zwei Werte.
   */
  const unpack = (s) =>
    s.split("|").map((part) =>
      part
        .split("~")
        .map((line) => {
          const v = [],
            l = line.replace(/\s/g, "");
          let i = 0;
          const next = () => {
            const c = l.charCodeAt(i++);
            return c - 37 - (c > 92) - (c > 96);
          };
          while (i < l.length) {
            let u = next();
            if (u > 61) u = 62 + (u - 62) * 85 + next();
            v.push(u & 1 ? -(u + 1) / 2 : u / 2);
          }
          return `M${num(v.slice(0, 2))}q${num(v.slice(2, 6))}t${num(v.slice(6))}z`;
        })
        .join("")
    );
  /**
   * Eine Lage: [Stoff, Grundton, Töne der Flächen, gepackte Linien, Gegenlicht ab x]. Zuerst kommt der Umriss.
   * Das Gegenlicht ist der Rand, der frei wird, wenn man die Lage ein Stück nach links rückt.
   * ins: Züge, die auf dieser Lage liegen
   */
  function sheet(F, l, ins = "") {
    const [mat, base, tones, , rim] = l,
      [sil, ...areas] = (l.d ||= unpack(l[3])),
      c = F.pal[mat],
      id = "a" + ++uid,
      cl = `clip-path="url(#${id})"`,
      [dx, dy] = F.shift || [-5, 1],
      ink = el("M0 0h999v999H0z", c[base]) + areas.map((d, i) => el(d, c[+tones[i]])).join("") + ins;
    return (
      `<clipPath id="${id}"><path d="${sil}"/></clipPath><g ${cl}>` +
      (rim
        ? el("M0 0h999v999H0z", c[base]) +
          el(`M${rim} 0h999v999H${rim}z`, F.rim || "#8db8cc") +
          `<g transform="translate(${dx} ${dy})" ${cl}><g transform="translate(${-dx} ${-dy})">${ink}</g></g>`
        : ink) +
      "</g>"
    );
  }
  const ALIAS = { neutral: "calm", smile: "grin", shock: "worried" }; // Stimmungen der Drehbücher
  function face(who, mood) {
    if (!known(CAST, who)) return none(240, 280);
    mood = ALIAS[mood] || mood;
    const F = CAST[who],
      m = { ...F.mood.calm, ...(known(F.mood, mood) ? F.mood[mood] : null) },
      p3 = lens(F.cam),
      [dx, dy, da] = m.pose || [0, 0, 0],
      [px, py] = p3(0, -0.9, -0.3).map(Math.round),
      fine = (t) => `<g transform="scale(.32)">${t}</g>`,
      lips = F.lips ?? 0,
      head = F.head.map((l, i) => {
        const t =
          (i ? "" : folds(F, m, p3) + eyes(F, m, p3) + (F.skin ? F.skin(p3) : "")) +
          (i == lips ? mouth(F, m, p3) : "") +
          (i == 1 && F.comb ? strands(F, p3) : "") +
          (!i && mood == "hurt" ? wounds(F, p3) : "");
        const o = sheet(F, l, t && fine(t));
        if (i != F.tash || !m.tash) return o;
        const [y, sx, sy] = m.tash,
          [X, Y] = p3(0, F.mouth.y + 0.12, F.mouth.z).map((v) => v * 1.6);
        return `<g transform="matrix(${sx} 0 0 ${sy} ${num([X * (1 - sx), Y * (1 - sy) + y].map(Math.round))})">${o}</g>`;
      });
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 280">${scene(SCENE[who])}` +
      `<g transform="scale(.625)">${F.body.map((l) => sheet(F, l)).join("")}</g>${F.near ? F.near(p3) : ""}` +
      `<g transform="translate(${dx} ${dy}) rotate(${da} ${px} ${py})"><g transform="scale(.625)">${head.join("")}</g>` +
      `${F.over ? F.over(p3, m, mood) : ""}</g>` +
      `${F.front ? `<g transform="scale(.625)">${F.front.map((l) => sheet(F, l)).join("")}</g>` : ""}</svg>`
    );
  }
  /** Brandts Monokel: Fassung, Glanz und Schnur zum Rock; nach einem Treffer hat das Glas einen Sprung */
  const monocle = (p3, m, mood) => {
    const at = (r, i) => p3(0.335 + r * Math.cos(i), r * Math.sin(i) - 0.015, 0.86 - 0.6 * r * Math.cos(i)),
      line = (...l) => "M" + l.map((p) => num(p.map((v) => Math.round(v * 5)))).join("L"),
      draw = (d, c, w, more = "") => `<path d="${d}" stroke="${c}" stroke-width="${w}"${more}/>`,
      ring = soft([0, 1, 2, 3, 4, 5, 6, 7].map((i) => at(0.215, i * 0.785))),
      star = at(0.05, 2.6);
    return (
      '<g transform="scale(.2)" fill="none" stroke-linecap="round">' +
      draw(line(at(0.2, -0.6)) + "c70 90 10 230 190 560", "#120d13", 6) +
      draw(ring, "#5a3a18", 13, ' fill="#dfeef0" fill-opacity=".16"') +
      draw(ring, "#e0ab4b", 7) +
      draw(line(at(0.16, 2.5), at(0.12, 1.5)), "#fffaf0", 9, ' opacity=".75"') +
      (mood == "hurt"
        ? draw(line(at(0.2, 1.9), star, at(0.07, 5.6), at(0.2, 5)) + line(star, at(0.2, 3.6)), "#f4f1e6", 4)
        : "") +
      "</g>"
    );
  };
  // Sommersprossen für Finch
  const SPOTS = [[-0.42, -0.17, 0.7], [-0.36, -0.24, 0.76], [-0.3, -0.16, 0.77], [-0.25, -0.25, 0.79],
    [-0.47, -0.26, 0.64], [-0.4, -0.31, 0.72], [-0.2, -0.17, 0.8], [-0.31, -0.33, 0.76], [-0.05, -0.12, 0.92],
    [0.05, -0.17, 0.94], [0, -0.07, 0.88], [0.3, -0.2, 0.76], [0.24, -0.27, 0.78], [0.36, -0.27, 0.7],
    [-0.53, -0.18, 0.56], [-0.16, -0.3, 0.84]];
  const BRASS = ["#4a2c18", "#80521f", "#bb8330", "#e6b654", "#fff0b4"];
  const CAST = {
    holt: {
      cam: [0.46, -0.03, -0.06, 62, 114, 116],
      nose: [0.095, -0.32, 1],
      age: 0.7,
      fore: 1,
      pal: {
        skin: ["#3d2430", "#80473c", "#bd7a58", "#e3ab80", "#f9dcb4"],
        hair: ["#34414d", "#5f6e79", "#93a0a6", "#c6cbc7", "#f1eee2"],
        coat: ["#081019", "#0f1f30", "#17314b", "#22496c", "#376b94"],
        lining: ["#070d15", "#0c1826", "#122638", "#1a344d", "#264a69"],
        wool: ["#5b4a44", "#947e6c", "#c4b196", "#e6d9bd", "#faf3df"],
        black: ["#07090d", "#10141b", "#1e242d", "#39424d", "#7c8790"],
        brass: BRASS,
      },
      eye: { x: 0.315, y: 0, z: 0.575, r: 0.16, w: 0.17, h: 0.078, tilt: -0.002, ir: 0.068, lash: 0.04, fold: 0.045 },
      dim: [0, 1],
      white: ["#e9dfcd", "#a8938c"],
      iris: ["#22323e", "#8fb4bd", "#5d7f8c"],
      lash: "#2a1a22",
      brow: { y: 0.175, z: 0.84, k: 0.95, a: 0.1, b: 0.55, arch: 0.05, w: [0.056, 0.07, 0.02] },
      browc: ["#47535f", "#2c3640"],
      mouth: { y: -0.665, z: 0.862, k: 0.17, w: 0.235, up: 0.046, lo: 0.066 },
      lip: ["#9c5648", "#c07c66", "#dd9f82"],
      hurt: {
        band: [0.53, 0.12, 0.25],
        spot: [-0.34, 0.5, 0.7],
        soot: [[-0.5, -0.45, 0.5, 11]],
        cuts: [[[-0.5, -0.12, 0.55], [-0.4, -0.2, 0.68], [-0.32, -0.32, 0.72], 1.8]],
      },
      mood: {
        calm: { up: 0.86, lo: 0.8, gx: 0.3, mc: -0.004 },
        grin: {
          up: 0.7, lo: 0.32, gx: 0.3, bi: 0.03, bo: 0.03, mc: 0.085, mk: -0.03, mw: 1.2, mo: 0.32,
          teeth: 0.95, pose: [-2, -2, -4],
        },
        angry: {
          up: 0.8, lo: 0.72, gx: 0.35, bi: -0.14, bo: 0.07, mc: -0.06, mw: 0.98, mo: 0.8, teeth: 0.5,
          pose: [5, 4, 4],
        },
        worried: {
          up: 1.2, lo: 1, gx: -0.1, gy: 0.2, bi: 0.15, bo: -0.04, mc: -0.04, mo: 0.5, mw: 0.85,
          pose: [-4, 2, -5],
        },
        grim: { up: 0.56, lo: 0.48, gx: 0.3, bi: -0.09, bo: -0.01, mc: -0.07, mp: 0.7, pose: [1, 6, 3] },
        hurt: {
          up: [0.1, 0.6], lo: [0.2, 0.6], gx: 0.1, gy: -0.3, bi: [-0.03, 0.05], bo: -0.05, mc: -0.02,
          mo: 0.7, teeth: 0.6, pose: [-3, 10, -8],
        },
      },
      body: [
        ["skin", 2, "134", `
          g9jJ(H(He7*eI&-e;eDe7e:N(e4|gej>*8*8e=:e/e+LeK420DVFFR~g?kI&@56=G47<F|g^j2)-)-D.76A'67~gojv0R0R57AC-G)C<+B@F
          @.6S5-2~hXkW1>1>)30?(2|g=i{E+E+-E=O%e%4)@XLX9N
        `],
        ["coat", 3, "2104", `
          ffjbS.S.'1H3:WGM79?[Ee-,e%8(B:6K)Oej)eh%%e&-e:cVeA@[2-F6N2FO8~jFjh9-9-0W0W/(++A9K'E(G-O7UC=G/e9%e'f%%fM&e,%8
          e,(e63e0UeZWLW7|jBlf]=]=16eWHe))]1e43~m/o)@(@(2F+eF*e*>*?8UeQ*ec~j>m)97972%8e)7S7@*,1Qb+e.J;+OdMV~eenL,C,C+)
          +)*+*+<%<%)>.R285/O+7?|j(jJa4Wc/eE)7T9eFQN'3@;eJe=eT~gMm740401U%A:b.L4D+JaeC7eA4H2L~kAl:(6K,A1J-@0~mOn,8e98e
          94L(e6(e,=&9eU~jfms7272*^*^eL'eJ<9JK(K3C;G*9H5@|i1jx;HI0%GH1%F~f@k%*@1,9U0-8T~fpl858aU1Q_T0P~jdn,-:-:)=%S(;,
          <%R|frld'S'S1';I0I,OBIP('2*:,,+P+P50504%<3,3(6(6(-L+e(W:e3-=458eFQeRe1&?*0,0,c2e%E
        `, 192],
        ["lining", 1, "02", `
          iCjd%,%,-%-%,-,-%,~g)j_9(9(1Y>e1H(6e()PQ,~j>jj(*(*1+1+,%0*~htkc/0/0.K:e-/C(-.]?e4~i)m3'(+%&/*%'.|fDk76V'%e+I
          /AV3Be4~i+k-58=((=<))<~hxm%+&+&----0-0-2%2%1212+&|iIj_3434252534~g+jN?4C3*5B2+4~hbl*=dM_6eELa7eD~fRl((4-,3=,
          -2<
        `],
        ["wool", 3, "204", `
          g=kc1,1,-)e)%a(6e+6e+3%3%0IRMJRFe*<V7L|gckg0909<*18=+~hXl0%@%@7C%A6&%@~h<lP)D)D-?-?-.-.+O8;>8%5%5,%,%2D2D-)1
          &)*/1/1)D|g{lv=I=I:)0OLe,<eT?&)41EEe;~hXlZ)J)J31(K6?)J|h:k{*Y*Y.@.@*A*A2B;XCC~hHky(B(B33)C.5(B~hrm5A:4We&75V
          e'6
        `],
        ["brass", 3, "204", `
          jFl2)6)6Q1Q1&3&3R,N>~f6l6Q2Q2%+,7V=N1+4WB~kal@/,/,(9(9*0)8~k{lN)2)29)9)*3</6()2~e%lR3&3&(1(10'0''052~g;mwK'K
          ''/'/%.%.O(S9e:?e<:M:~icn630=&&=<''<|l:l_+:+:6&P=e6@e1@eCYB)~f]l:*.*.5*+/4+~fNlF)6)61+(70*~hTmy=,)=]7.0E.C8~
          gEnHL*L*5%7.965&)=F1~i[n*94I&0IH'1H|jVky,7,79-%;H4-L5-~fTl8+090%981%8~lHlH1,5',;4&-:~hVn(/*/*)?F740=012~gSn.
          /8/8-C<;D,3&=:~isn46C6C3&7B2'|fPl,+1+1J5e29D94(9<e=@W0~fjm{?+?+*5>*+4~gin6.0.07&7&,3,3.0
        `],
        ["black", 1, "24", `
          i+m/E]E]%))-<aJe/.7%C%Ce0%e0%&B&B9%K&M'K&5*'8Ge2~fTlZ+*+*)/5c1W,','2],d|iKlP(5(5.*)4/+~flmS(4(4)5)5(4~g-nN<X
          <XA==Y(A<X~hDnX%K%KB%B%%JCJCK|iAlP706e'Nc7e&Ob~g5n])G)G:%LeL*eV?Y=e53W~h4nj(;(;0%0%&R5:3S~ganh&<&<'='=&<
        `],
      ],
      head: [
        ["skin", 3, "2104", `
          h]ffe':eU*U=+e-&e-&='G4cBa6I:?L&804,X>PL.J*L4-8)0F'T;N;-ARe=e6|j&hF8383(.6*2)(.(.1%3*?R5Z:>?-?e1Fe+~hnh6-&-&
          31%C270(0(52)<0.-&~i'i?1,1,%30;0-%21:~fpiU1&7(%16)%0~iGkE<(<(=4%F(D;>'0(,5++I2a<E~h2jJ7878(;/G31H,]D-*S&|iwf
          jB2;.Qf.LfFNe'eB&eFd;([AE;Q)?@2>3:*L->7T+d9<+F-JF@~hzfp8585&494'5~gggO1.1%.30%/2~g^gw----0-,,1,~i-h4?%?%)-)-
          0+27654)),14-,0202?%~fziY3232--23,,|g+iQ3636+127*0~iujZ-0;,(9:-)8~hVk7/*/*+/.+*.|hHh2T3T3/1?'=.-%'-21)?.?V&@
          484.:=@?8&4+2+<+4E:?4-5'-)'96?0-?>M6GN?~fzh2C6='4;<G2(CZ~iWiOD%D%),&<&B?8CK<Q~g)i+1(1(.5.5&0/4~i1jp+-+-,-4%'
          45%
        `, 192],
        ["hair", 3, "2104", `
          jZg1,9,9.:F@L,P-D+0+,/6)6)'7.7.3&94A0;24<&.3:.D<P6](:%=*e'%M+.4.42-2-3>3>*.*.4&N&>%=*Q(9'36I:Q.;*<&V)>+34G>O
          .e%.M.4(4(?,Q(E3G9SO?Q/?'G~fRg3,+,+5%5%,*4%|hnf_%8%84.J2:(&*&*B'H&*(C&C&S5c)?.70+27=7=)68L;?%U<;B9X:~h6fV?)?
          )/9DK>;4Y>?'@(*3434>.>.C%O(':22C&G*B4B4?)|iafH)N)N5;5;/<Me'BQ]e<~g5fF=)=)(/&'',<-R):(=.U*~h0fVQ1Q1/./.3'3'*3
          F7@)'*'*6.F.6*&*Q1~e/fjA&A&*1@'+0~f0g/.6.65)5)*3*3.6~gYg'%*%*3%=///<(<(%*~fLgs64649(9('&'&e%,S32786X1T/~e+gk
          M%M%45L%54~gGgw?(?(%1>/>&%*%*?(~fBhD%49,G78-F6~g5i;-,-,////,-,-....-,|g)eq9-9-V-8,W,~gcfJ1111<%<%10=%~hPft=@
          =@91<A80~e7fn-.C.A/B/@.~gUfx=-=-e*5e.%(4U,e/%~flg[='='67<&*8='~gYh.,2,29*-38+~e9gs/,U%=5T%<4|ime[1=1=@8F.L'F
          ,%-;5;-@+V%:*/./.8%]/X94/c*e1'O/A'>3b'eF-eN=<.c2GDe^e4eo0CCG9~hjfD-+-+0101(&(&-45.~gyfZ;-;-8+e<3e..*6A'e-(e'
          '~eCgKe'Je'J%/%/;-e).e%&B;e.3N*6269D5L'KD~gQgW9+9+43H/8(54I.~f:h.8:8:I'Q749P6
        `, 192],
        ["brass", 3, "204", `g'iW/(/(%-%-.(%,|g/iS/05%0;4%1:|g+ia+,5,&34-'2|g+iQ'/'/0%&.1%`],
      ],
      front: [
        ["coat", 2, "103", `
          ewjZ.418e3eEe+ee@=R@JeLPeB|f]k3FVFV3(OS9[NR~fjll/+/+(+.*)*~g'm'3%3%352%24~gam='.1,)-0-(,|flm%(>-0A?,1@>|fvk[
          e-eke-ek6'>,,.6*deP>eZe?eY
        `],
        ["lining", 1, "0", `ftkK,6,6/5Qe;Ge+(%He(Le:|gCm5K&K&6L.LAS@O.*`],
      ],
    },
    okoro: {
      cam: [0.36, -0.03, 0.03, 62, 122, 124],
      nose: [0.13, -0.33, 0.98],
      age: 0.3,
      pal: {
        skin: ["#1e1016", "#43241f", "#6e3f2c", "#9c6040", "#cf935f", "#7fa3b8"],
        hair: ["#0c0a10", "#1b161c", "#2e262b", "#4b3d3c", "#7a665a"],
        coat: ["#1b1d14", "#34372a", "#535640", "#78795a", "#a3a07a"],
        scarf: ["#5a1f14", "#8f3a1c", "#c2632a", "#e39444", "#f7c878"],
        beret: ["#0a1826", "#12304a", "#1f4d72", "#33719c", "#5c9cc2"],
        band: ["#0a1016", "#141e28", "#22303c", "#354854", "#566c78"],
        brass: BRASS,
      },
      eye: { x: 0.32, y: 0, z: 0.57, r: 0.16, w: 0.172, h: 0.08, tilt: 0.006, ir: 0.07, lash: 0.046, fold: 0.045 },
      dim: [0, 1],
      white: ["#eadfcf", "#a58c80"],
      iris: ["#160c0c", "#5e3620", "#3f2417"],
      lash: "#12090c",
      brow: { y: 0.175, z: 0.835, k: 0.95, a: 0.095, b: 0.56, arch: 0.05, w: [0.06, 0.068, 0.02] },
      browc: ["#1d1214", "#140c10"],
      mouth: { y: -0.665, z: 0.89, k: 0.18, w: 0.255, up: 0.066, lo: 0.092, line: 0.026 },
      lip: ["#5a2c26", "#8d4c3e", "#b96f58"],
      hurt: {
        band: [0.42, 0.1, 0.17],
        spot: [-0.3, 0.36, 0.74],
        soot: [[-0.52, -0.4, 0.5, 11], [0.2, -0.9, 0.7, 7]],
        cuts: [[[-0.48, -0.16, 0.6], [-0.38, -0.24, 0.7], [-0.3, -0.35, 0.74], 1.6]],
      },
      mood: {
        calm: { up: 0.92, lo: 0.85, gx: 0.2, mc: 0.012 },
        grin: {
          up: 0.76, lo: 0.4, gx: 0.2, bi: 0.03, bo: 0.02, mc: 0.075, mw: 1.18, mo: 0.55, teeth: 0.85,
          pose: [-1, -3, -4],
        },
        angry: {
          up: 0.85, lo: 0.75, gx: 0.3, bi: -0.12, bo: 0.05, mc: -0.05, mo: 0.75, teeth: 0.45,
          pose: [4, 3, 4],
        },
        worried: {
          up: 1.12, lo: 1, gx: 0.4, gy: 0.1, bi: 0.12, bo: -0.03, mc: -0.035, mw: 0.9, mo: 0.25,
          pose: [-3, 3, -5],
        },
        grim: { up: 0.66, lo: 0.55, gx: 0.25, bi: -0.07, bo: 0, mc: -0.05, mp: 0.8, pose: [0, 5, 3] },
        hurt: {
          up: [0.55, 0.1], lo: [0.6, 0.2], gx: 0.1, gy: -0.3, bi: [0.05, -0.03], bo: -0.05,
          mc: -0.02, mo: 0.7, teeth: 0.6, pose: [-2, 9, -7],
        },
      },
      body: [
        ["skin", 2, "13", `
          gejX.RMLeS)W^%e9e2AeR'2P%e>|hvk{((((+48>>.+K(M2*(R,P,*';-a<5@N5(37%@%@2+0B+beO6eQ5-e9Fe;N66.45|g^j8-2-2,3,3-
          2~h*k?&6&6-)-O&M*<*P~gikA/)/)*/*/(2+.~hJkW&:&:7-+M43*L
        `],
        ["coat", 3, "210", `
          f&o)f9%f9%%eJ%eJ90O4;(+*I,e70Y('+;*=-6G&A%E1Ee--G^0cB)fQ%~jZl49)9))(e%5e7=;)%+%+C/C/%e;%e;f9%f=%%P%_Gd7]&@9.
          ;3|m?o/8.8.)89e0.e,B00(,,,-R+e>BT*';4Be9&f(;WeQ:eM~^m{-6-6-/=%;C(O23(1B%B%+H3Z~l<m{-&-&<S<SJ8BH-4/9/9/,/,'-'
          -=@EB|lzlp8/8/%2%24%:5e&.e<F03&Q6;,2-6(Xec(ec[~g-l6M:K22-HQFO&BUV~jvma3,3,'G-Y+71616%9+?++eF)e@:/,S1W0)N/P~e
          +m{0:0:33GI3E*/4<@R~h4mo1'1'XM_G**SHaF~f,n]'>'>-/)?(5*%*%'>|g'kw+)+),),)',-(~jnl2.+.+,./*-/~f,me'T'T-='U%E';
          (3*:(e,~h*n&6-6-/<S,-5R-~jzn6/8/8)=&S*;*%*%&>-R~eUnR',',+-+-,%*,~iYnd+)+)(+*()*~jHnl3(3(%-%-2(2(3(
        `, 192],
        ["scarf", 3, "214", `
          gUkc5050%?;9e7*e5.9.3/3/01017-%A69-1-14*4*%5.;.+&M%c'9X%X%)Z)ZR%e&4*J1:.'.'%61@1.&63B|gIke9*9*;7+A4/*..'(1'2
          '20707)4)4.0/6~i+lVe&3e&3:3:3%H-8/+'.91E(E6S@=-e(U~iUo'2'2'&b&b:+:+'['[*%*%%Z%ZX&X&3(3((*(*+,-&'+O&e%,9*.,.,
          72I>70.&.&M(*;&K15Le3:e1~g-lZ5656----</,,~gCm5././,:/.-;~g3mW'4'4/-/-0-.,|h@lR1313.+0723,9)7.&48*6%9%9**,:&4
          ,;?CW(c2e).;,(e36e32%-e&6]eV7e4F.N%87:-)56-:,+,+%*%*6&'.9,525/G113.M~imm-<'<'38I@;,.(e.-d194Q:=**:K4Ee;:^F8~
          gkl(0%0%/+/+'*.*~gylH'1'1-<&0,=~gOlp&;&;+*)6)2/:)8,507*=|gYkQ149*(38+)2~hVl,7)7):/:/)2;.~g?l@&-&-*%',+%~h_lh
          G.G.43F/6(G.~h8m11/1/8'8'-09&~gAm7-,-,%9%9,0%8~i+mc1*1*'c'c.&.&(X-_~hRmu3030([([0&.N5X
        `],
      ],
      head: [
        ["skin", 3, "2104", `
          htg9eg]eq%5e7'O-I)eADe-FALEP.e,DXX().%2P()0&*R.:(HKD18eae@|j*hR0.0.+,,2&8/8&*00E';^FE~hbhP1(1(9-9-096;4%.&56
          (<8*1(~j6i[(<(</+3*)0,(,(='&GB-~i'i[1(1(,7,7(2-6~i^kUN%N%;.A<24>2A<;H0<==)G*W@M~h:jd3838)-'93A55Z2T<+.5-C0|g
          Sjr7&7&-+7+I1I;E-M03<@:3:5BF44.C.7L0_A<96&BH:eH-e.IB/eae:f4e%<g9f3e%eFb~i;hJ5+5+.16-<.4*7,G&~i'hv1)1)0-0-%01
          ,~j<iQ////-4-42*6++;|j6fr(*)(1-()0,~i/g1=,5+854*94~g3iw7*;'*5:&+4~gMjZ)<5%3A776(BN~hjkM-(-()+,)(*|hfg[=&=&.5
          (=+-%)2+P7J%)HE@Q.~hXhb)-)-411;^<S14[F-(>>*_3V2>@08(E<'ARc+I)A.~i+j2-<-<37,=:+-<
        `, 192],
        ["hair", 2, "1034", `
          jRg-(5(5,0861(97~j]ga&.&.')'/%+&.~gMhr,%,%(.(.0+29&3),-.)&-7'K(O(Q(O%M%eA'e%0(2F&J(7*M0=.,%J%@*?2?,%&,*0((-H
          3Z5b1e&-H+L/P/6&4)42*M<W06U4O~j_h.%.%.)+%/()%.~jhi/(4(4)5)5(4~gAiM%>%>/;3c%a&M&M%M'e%&O%(.&,.(H(N%J%b%d'L)P~
          jfii+H+H+I)S'9'e;0e1.%.b2d'01D1_~fjl('4'4&5&5'4|jRgC9'9'&G&G6H6H9'~g[hl6&6&-8-82)23%/@1=HY(6O~jZhj-,-,3C3C4&
          4&*8*8-,~g/j*+e&+e&+'%eE0eQ*3%P+eR~jliS5,5,+C+C::*B~gOkM&ed1e]1G(f,6eS*8-6(et~jtjH5.5.';';60605.~fdl*)N)N)=%
          Q'Y37+b&R-5+cT[>'=P-e4~fJl*)6)6%90e+6G'83H/T|j4fx&<;&9M:'8L~jJge%63.932/82~geh<2,2,21:CB)EZa,.=~jPh2*:527943
          68~k+i^>+>+;?'I8/A32e[Re:Kf/5G~g3j4+:+:';(f.8ec&2/d%e_-e8~gUjT):):1em2es0*/eZ%ef~ffk{'8'8'9%e-4a*.1_+b~f:lr5
          P5P%?4Q%>|gIhJ1*1*&30+.,1*~gWi9*W*W1'%)0'(e9&ey'e%.%0eB)fK(e44ea(f8'e%,&.e>&e<(=*e'(e+2A&V-e.&:,Q0e%85&,3*8(
          'LGf7e%etQM~fnjh*,*,%7%7+.%6|fphr=%=%*7*7((,)(-.:3:~fZii9)9)*=*=*%*%,@1<~fviu/,/,*9*9(0+8~gCiu+,+,&7&7(.'6~f
          Jjp1(1(,G,G(B-F~fpjv-.-.&9&9*.'8~fZk%-0-0*A*A&4+@~g?k)'4'4'/&5(+'4~f>l40Q0Q%,%,09*F=]+O~fnk{+,+,&9&9(0'8~fRl
          .-2-2(C(C(4)B
        `, 192],
        ["beret", 3, "2104", `
          hbgAf%e/f%e/%)H/J@ecePe{e0[&?77?%6(8=Q*9f/[~j:fr-.-.+-+-()().&.&-.|j@eu+,+,/3/3,+,+,0,0+,~iyf:A4;1>7e&CV=eDG
          eZ[OFf6e6ec_|jLf0/*/*++++(+(+-/-/,-,-0&0&%2%2+'+'*.*./*~hzfj9*9*BCeTYe6;50eAReEL~f6h45,5%.74%/6|j*fD0.1*9=0+
          8<~j:fp-,-,+-+-*-*-,,,,-,~hTg)9,9,:CeRe-eD;e?de[X|hdf(ecFeG(fAeOf+e/[e,fFeL
        `, 192],
        ["band", 2, "104", `
          j_f]1;1;2121....e6AeHMJ9D58),(-.e[e&eg_G0A3|jlfxX)X)-*&<.6[9'=~hTg;0/0/,,1.--~gsgi9:9:(-(--%-%<3(,|jNfR,5,54
          .-45/~h8gSD?D?9,e3DeIF[&,9J)erUerQKVe5L.=|h<g[8+8+SLeCbM%0EB7b;];
        `],
        ["brass", 3, "204", `
          j,eq/,/,-/7-/&(/(/+/+/*+2),&,),)&..4,*+(+((,(,/,|j_f60%0%-61%,7~i{f6;);)*1:(+0~jPfB/%/%%(7&@?@'A:|j,f:3)3)21
          2(%43)~jBfP)29,-78-,6|j6eg)7)7.&.&%/%/+>/,
        `],
      ],
    },
    reyes: {
      cam: [0.5, -0.1, 0.1, 63, 112, 120],
      nose: [0.095, -0.33, 1.03],
      age: 0,
      pal: {
        skin: ["#36201c", "#74432d", "#b0714a", "#d89e6c", "#f4cf9c"],
        hair: ["#140f12", "#291c1a", "#43302a", "#664a3c", "#94705a"],
        coat: ["#1c0f0c", "#3a1f15", "#5f3520", "#8a5230", "#bb7c4a"],
        fleece: ["#5a4a40", "#927d68", "#c3b093", "#e5d7b8", "#faf1dc"],
        scarf: ["#0c2a3a", "#174a60", "#2a7288", "#58a3ae", "#a5d3cf"],
        cap: ["#180d0b", "#341b13", "#56301e", "#7d4a2c", "#ab7143"],
        strap: ["#0f0b0c", "#1f1614", "#35251f", "#523b30", "#7c5f4c"],
        glass: ["#0a1c26", "#12384a", "#24647a", "#5fa3b0", "#d5efe8"],
        brass: BRASS,
      },
      eye: { x: 0.3, y: 0, z: 0.57, r: 0.155, w: 0.165, h: 0.078, tilt: 0.012, ir: 0.066, lash: 0.042, fold: 0.045 },
      dim: [0, 1],
      white: ["#eee3d0", "#ab958a"],
      iris: ["#241510", "#8a5526", "#5d3a20"],
      lash: "#1e1214",
      brow: { y: 0.18, z: 0.83, k: 0.95, a: 0.1, b: 0.54, arch: 0.06, w: [0.045, 0.056, 0.014] },
      browc: ["#33231f", "#221718"],
      mouth: { y: -0.67, z: 0.85, k: 0.17, w: 0.235, up: 0.042, lo: 0.062 },
      lip: ["#98523e", "#bd7a5c", "#dda27c"],
      hurt: {
        soot: [[-0.55, -0.5, 0.5, 12], [0.3, -0.45, 0.72, 8]],
        tape: [-0.3, -0.25, 0.76, -24],
        cuts: [[[-0.2, -0.95, 0.72], [-0.12, -0.9, 0.78], [-0.05, -0.8, 0.8], 1.5]],
      },
      mood: {
        calm: { up: 0.85, lo: 0.75, gx: 0.25, bi: [0, 0.01], bo: [0.03, 0], mc: 0.03, mk: -0.02 },
        grin: {
          up: [0.78, 0.7], lo: 0.4, gx: 0.2, bi: [0.05, -0.01], bo: [0.06, 0], mc: 0.08, mk: -0.045,
          mw: 1.16, mo: 0.4, teeth: 0.9, pose: [-2, -3, -5],
        },
        angry: { up: 0.82, lo: 0.7, gx: 0.3, bi: -0.12, bo: 0.05, mc: -0.045, mo: 0.8, teeth: 0.5, pose: [5, 3, 5] },
        worried: {
          up: 1.2, lo: 1.05, gx: -0.2, gy: 0.2, bi: 0.12, bo: -0.02, mc: -0.03, mw: 0.85, mo: 0.45,
          pose: [-4, 3, -6],
        },
        grim: { up: 0.64, lo: 0.5, gx: 0.3, bi: -0.07, bo: 0, mc: -0.045, mp: 0.7, pose: [2, 6, 4] },
        hurt: {
          up: [0.5, 0.1], lo: [0.55, 0.2], gx: 0.1, gy: -0.2, bi: [0.02, -0.04], bo: -0.03, mc: 0.01,
          mk: -0.03, mo: 0.6, teeth: 0.7, pose: [-3, 9, -9],
        },
      },
      body: [
        ["skin", 2, "134", `
          gWj>2<eC4eQ34e+)e=eBEeFe2'eR~h.m3+(+(O)O)6;T%B:+(|i-lF'6'66'6'/@+HRB]6:PeMJe[5,eGNeM>*~gYl8,,),51(-40~hLm[0<
          0</.<&4(e+,7KP/|gik^.e&.e&1%O5KC*I<A+;4+Ne0|gKkI+XAP=Y+e+2'F<.Z
        `],
        ["coat", 3, "210", `
          emo)f)%f)%%eH%eH9,eK8eYLaM0YLJ<+EeW[e?f')~m;nT%O%Oed%ex%7e,EeRe(5@D^Xeaae[e'9e9~h(n_1<A&+A@'*@~i'nd5<=&&?<''
          >|lnmoLe-Le-JBJBNdNdea;e7eC~eumC),),/;%a.I,&01(3*B8+NG@&+<1R54/++@G>E*~kmmQ*;*;3-3-1*1*,/&9+/+P6PB;|iYlb3b3b
          C5C5eO7eieW=eEf''f''EeJEeJZCZC3b~k^m[5858(I99=4,;/AEZe2e8eJ*)-MKO?~ewmI&>&>)'3^'e),16262)A)AD%D%+8+8224J&<3=
          AC3+)8;(75'<%V~h2nh+<+</=/=4%4%+<|iKm%525%(A4%)@~fNmU,*,*/*-+.+~jdmU)+)+.'(*/&~jvnD3Z3Z'7(K*K%7.&.&3Z~eynF%]
          %]/7/^%K.%.%%]~fln.<=<=-8=<,9~jNn])+)+4*(*5+~h&nf'./&'9.'&8
        `, 192],
        ["fleece", 3, "214", `
          g3kWK6K6%7DED3))&-*);?a7We9&e90-)5J%J%(66<,<:H<D(B&</<18-(4(4(54[F~iWku%2%25'I;?;+/%-/7-^BeA@Y6%P%>%-*,6&e0A
          b3'3,9.=8-<..%(>.><|gMka).7,)16-(0~fxl64242;453:5~h0m--3-30*D+40-:.)F486W7aE~iOnF8=8=-@/d=8;3&6&61/1/%4/>/.2
          &2&C./e5FU@6FS~h&me/1/1/6*U<e),%)684%NGD~fdmo1+1+*-0*+,~iun<1616.O.O&</N|j4o+>&>&)LGe09P&@-6F/6114L_U.Yf(_e^
          ~g)kw1,;,*9:-+8~g1lf0,0,+01-*1~gclp(.+(11*)00~h0o+4&4&0X/L;1'6*Z1&1eG<c~iam^9/9/8181%:90~hzms5:9&&[8''Z~fbmu
          /(/()/.)(.|fZkwe+eBe=e(FOPG%=+3+1=;3A:KZ27en~iQm-C+C+614G,M.7(_?X~fxn.=4G+%AF*%@~i^nf&?&?H*'>I+~gYnp)1)1>&(0
          ?'
        `],
        ["scarf", 3, "214", `
          gAke9.9.%;AES-I)M*;0&,&,5&7C6W6;07:a%U'9*5D%D%(2%:),(0&F&P(:77I'740&:'>%D2<0:60<*B1D|gQkc1@3*?O2+>N~gmm9.>.>
          9)?(+,7%E28B/'Q(;(_e'e@9~i%mKK)A?F+@>G*~hxmM2'2'/-3&).2'~i-nv3.3.%/%/2%2%3.|g^ks0,0,-01-,1~i/lh=J=J*(1FU7%SV
          eMe*eWTe22eDE&e-B~gal0+-+-*,*,+-~hrmK4-4-?/5,>.|g[l4C=C=>)D/:65d7.5Y~hXl@-1-1.',0/&~gKlj7%7%*/6%+.
        `],
      ],
      head: [
        ["skin", 3, "2104", `
          gIh2=eLe-eB3O'-eODaY&e7&e7<e3*7'=@?J*J0X:B.0L>e,-eb|ish*:':'),66:.7,M5%?~hPga)+)+.)(*/(~i3h.1'1'*+*+*,*,1'~h
          Lh61*1*;+;+*/,;816%3636.(:(0%1*~iyhn10=&);<'(:~ikjZ/5/5D0&L/J1&1G.O~hDj<-&-&(;1I53T.L:-07)90/6~imjx)0)0+969<
          %3,78|gwg3I6Q&85N94'GH~g[jf7676)/I9W=G3I4&J%L%D>>A6'V,_;280_%T&e3JeIe5*f*>eQe]5eB_~hfhB@.@.;,K*+7J+~hrhT1)1)
          0/0/%21.|ggjF1=1=2-0<3,~hrkI1%1%0%0%1%|hLgk5%5%*1>3H5:<IZE/+?~i5hN?6G(9G0IF):D3J~hLhD-)-)2323=1)AJ/P.8R58?9C
          4;.~i)jp30E*);D+(:
        `, 192],
        ["hair", 2, "1034", `
          j2ga(>(>>/>/)0)04+N;@/&*@=@=5J=Ze-Re;A1e/20|j2gkL8L8/2/20+0+H/H/3.aNe'A8M~h_fz+/+/6'*.7&~hJga/*/*++++4%4%/*~
          h*h.3636--27,,|hlg+:':'C<;&B=~j8g'2&2&'.3'&/~iCg?I6I6*7*7A.=3'AB,D8),dEb93<9,9*U@|i?g3XOXO(%(%%.%.<A<A-NSNe+
          HG6Tc~iMgW/*/*(-.+),~gsh(1-1-.10,/0|hhgW6767/>QbK:>OTU~hNg/7&7&H^FA7ZG@
        `],
        ["cap", 3, "2104", `
          gejV3A3A2,F.<F2L2>>e.3e>)*28We4e/LeA'OK:E06DD]A7I?3F1F72e12a-O3W+M~j:g;)3)3****',++~j<gk+,+,%9%9*0%8~j>hH)()
          ((1(1%,)0|i+f])2-,+5,-*4~hNg+'./('3.)&2~gsgG,.,.7&-/6'~gYhX4545*B*B;B;34c~fNhv1515,-04-,~g5iS-@-@'?6GD0/*C2~
          g)j],21,M+0-L*|j0g//2/2-?-?,^,^&]&],0,0/2~gAg9A%,5dU-4e%T~gKg[7676*Q67+P~j,j</6/6(=(=****/6~g3jX7&7&%56'%4|i
          1f_/)/)'/.(&.~j&gA(05.=/4/<.~gYg[0*0*12S2%9R3~j2gq-+-+(/,*).~g;jl.8.8G)/9F(|gCgs*I*I<'L4MVE>e.;Ie<f&Z8M<U;Md
          (BU~i5ey*-*-.,+,/-~i=fJ',+%)1*%(0~fbhX/8E*+aD+*_~g?iY/>;2%Q:3%P
        `, 192],
        ["strap", 2, "034", `
          h(g-8,8,0/B7VEDS%;*:'LMLYBE4A3(3~gQj,1&1&/^9e5,7De2&e0|j.fx-,-,';';.2.2-,~g)gIM4M4JMe*a&<e+_~gaj>+45)'G4(&F~
          gckW5.7&,/6'-.~h(ki1&1)230(32|gwg34>4>(+(+/1(-2(('('/<A/'-~f>g^51514;405:~gUj,)3)3,*(2-+~g?jN&P=57e1<46e0|fh
          g[D;D;2,e+_e7D.12/>=XC~gajV+e++e+:P*e*;Q
        `],
        ["brass", 3, "204", `
          jBfp09090..R20>A.)*,*,'7REe*,-ZY@I9159>^-=[~hBfH*7*7A&A&:4@'~gkkK5*5*)+)+6-6-&,&,5*|j:fR,0,0D)D)7>e'5.W<,=@~
          i3f<(/(/06).17~hPfF,<,<?+-=>*~h:fD+.+.%3*/*(+.~i3fX%:%:1Ee.Ib,=0U&U<~gykG&:3*8;2+9:|ikfB>)>)+2?(*3~hVf23)3)<
          -<-/0=,~i+fl5050(+(+(7X7@2M0I.~j*g1(8(8=,)9<-|iGf2A4A443&O0''N~h6fV3131C0C0%/050+6)H*6.63&@WP+72E~gokI,1,12(
          -03)
        `],
        ["glass", 3, "214", `
          h>f@7:Q&/GP'.F~j.fP-;-;@.@.&&%2;.A=|hhf4;C;C(+(+0>L(*.Q&~iyf_4H4H,%01(14%AHQ=4=|iwf:6,6,477-56~hBf07.1%230%3
          2|h@fF54541K45@:54
        `],
      ],
    },
    finch: {
      cam: [0.34, -0.02, -0.12, 62, 122, 134],
      nose: [0.095, -0.3, 0.98],
      age: 0,
      pal: {
        skin: ["#4a2630", "#944f45", "#d08a6c", "#f2bf9a", "#fde6cb"],
        hair: ["#3a150e", "#6d2a14", "#a84a1e", "#d8762f", "#f4ad62"],
        coat: ["#0c1722", "#182c3e", "#27465e", "#3a6482", "#5a8aa8"],
        tie: ["#14202a", "#22343f", "#33505e", "#4b7080", "#7197a5"],
        shirt: ["#4b5560", "#7d8a92", "#acb8ba", "#d9dfd9", "#f7f4e8"],
        cap: ["#56616a", "#86929a", "#b7bfc0", "#e2e2d8", "#fbf6e6"],
        band: ["#0a121a", "#142230", "#203546", "#304c62", "#4d6f88"],
        visor: ["#07080a", "#121418", "#23272d", "#454b53", "#a8b0b6"],
        shell: ["#1a1210", "#33241e", "#533c30", "#7a5a46", "#a98566"],
        steel: ["#22282c", "#454e54", "#707b80", "#a0aaac", "#d8dcd6"],
        brass: BRASS,
      },
      eye: { x: 0.31, y: 0, z: 0.565, r: 0.165, w: 0.176, h: 0.092, tilt: 0.004, ir: 0.074, lash: 0.038, fold: 0.042 },
      dim: [0, 1],
      white: ["#f1e9db", "#b39d96"],
      iris: ["#1e3434", "#6a9a8c", "#47695f"],
      lash: "#3a1d1c",
      brow: { y: 0.21, z: 0.825, k: 0.95, a: 0.1, b: 0.53, arch: 0.05, w: [0.045, 0.052, 0.016] },
      browc: ["#a34c22", "#6a2f1a"],
      mouth: { y: -0.62, z: 0.83, k: 0.17, w: 0.215, up: 0.04, lo: 0.062 },
      lip: ["#b06352", "#d08874", "#eeb09a"],
      skin: (p3) =>
        [3, 5, 6]
          .map((r, k) => {
            const at = (p) => num(p3(...p).map((v) => Math.round(v * 5))),
              d = SPOTS.filter((_, i) => i % 3 == k).map((p) => `M${at(p)}h1`).join("");
            return `<path d="${d}" stroke="#b9653f" stroke-width="${r}" stroke-linecap="round"/>`;
          })
          .join(""),
      hurt: {
        band: [0.42, 0.1, 0.16],
        soot: [[-0.5, -0.45, 0.5, 11]],
        cuts: [[[-0.5, -0.1, 0.56], [-0.42, -0.2, 0.66], [-0.36, -0.36, 0.7], 1.5]],
      },
      mood: {
        calm: { up: 1, lo: 0.95, gx: 0.15, bi: 0.03, mc: 0.012 },
        grin: {
          up: 0.9, lo: 0.5, gx: 0.15, bi: 0.05, bo: 0.03, mc: 0.075, mw: 1.2, mo: 0.6, teeth: 0.8,
          pose: [-1, -2, 4],
        },
        angry: { up: 0.9, lo: 0.8, gx: 0.25, bi: -0.11, bo: 0.05, mc: -0.045, mo: 0.35, teeth: 0.7, pose: [3, 3, 7] },
        worried: {
          up: 1.2, lo: 1.1, gx: 0.45, gy: 0.2, bi: 0.14, bo: -0.02, mc: -0.03, mw: 0.8, mo: 0.55,
          pose: [-3, 3, -3],
        },
        grim: { up: 0.74, lo: 0.65, gx: 0.2, bi: -0.05, bo: -0.01, mc: -0.045, mp: 0.75, pose: [1, 5, 5] },
        hurt: {
          up: [0.1, 0.7], lo: [0.25, 0.7], gx: 0.1, gy: 0.1, bi: [-0.02, 0.08], bo: -0.05, mc: -0.02,
          mo: 0.6, teeth: 0.65, pose: [-3, 8, -5],
        },
      },
      // Kabel des Kopfhörers, gewendelt
      near: () => {
        const d = "M80 146c4 26-15 32-18 54s6 44-2 82";
        return (
          `<g fill="none"><path d="${d}" stroke="#0b1217" stroke-width="4.4"/>` +
          `<path d="${d}" stroke="#56666e" stroke-width="2.6" stroke-dasharray="1.6 2"/></g>`
        );
      },
      body: [
        ["skin", 2, "134", `
          g^kA8e28e2eK0e?=,e31YDCVST(BR0e@|hnj0eC.e7K%eEFe+D.6PVN@de9N~gsld,B-2IE,3HD|gQj8=.A/&=@.'<~h4ko)D)D5/3;;+/O@
          W0(00F><R7&?,|h.lH&9&9*..:He<'e0OK7Q3=,E2G~hblD1,1,.U2E&L3D
        `],
        ["coat", 3, "2104", `
          mQn@'e%'e%f%%fg%e0(cefe=eXe1AeK?e3IIeC~fLo)f/%f/%%N;e4ONeGDeER5-03AeIGe[f3)|lno58484.03eFe(e*eN*H:(%eu%eYe^@
          eM~l,mm9494<a<a,,)NEV|j(lbF=F=;NeM2eEET5e82Z&~m?o+<&<&,:'e84e01%UeI2e9~h,n@0;0;0]1:1^~jbnn3232/123<'32|gUl<-
          ,-,----,-,-,,,,-,~gkma4L4L5'Ae5(e%0J0e&~f6mm%,%,)+%-('%,~jvnF3030%G%G,%,%*:-F~fDnd/A/A,%,%(0&@'4/A|gemQ?ek?e
          ke(&e(&*.)J(L2>%26/JCD50()5%M(=J(%eFe)e0eKFeIe5
        `, 192],
        ["tie", 3, "14", `hnn*8e;8e;:%:%)_,e@K>CeA|hPm^4.4.32)F5'5eI6e)(Z0Z~h*np/1/10).01(|h0lx9:?%.E>%/D~hZnT&O&O8%8%*e(;bA=&c`],
        ["shirt", 3, "214", `
          i[l.%*%*=%=%'+:M<G,&D[Fe3.9'H+Z)6*%*%'.(8*.+0A@K:5*%*~gWl4;(;();1?33+/.3'?11(=.W*?(:.].J.802*'*F*F;(|gsl6,;,
          ;-/-/646474/+~hplbODOD3^NE2]|i?lB1*1*GBAKRc,G6?TS*Q4eD?RE6/Z~gYlD0000C*11B+~h2lv:D:D5%;E4%~h@mS@)@)-Y%c>e60e
          *S=1-|gulr.A.AHV/@IW~i3l8A)&;LO':MN~h(n&,T7F5O6G4N
        `],
      ],
      head: [
        ["skin", 3, "2104", `
          i;go%47*e9&[eQ8ec>QFUB?B7_6e,R@e00F;eNe;e@U/~jxi-%3%3%2%2%3|jBi)L;L;',40@3.7,)8'0&76&@8.[+[+)((2*4.46.*%+0[;
          -^~jZis(C(C@0)BA1~i+j.1,1,(129.-'038~i=l&:*:*?2+D)B?>'2,&7'-G@e%D?~h6k)7878'-&91A55T6VH5'I%|i^kE.8.89218@:84
          )'+(?*1V9];:>44%&2@*D*:%43%2646&/,e3*eS*MeQ]fZe]e)eB]=,e'KM(7F~iUhz'-'-0)@,40?%A-~i7iA1+1+2-2-'23,~jBiw)3)31
          ,(20-~gOj&3%3%(;2%):|i1gk',=(31<)20~j,go6,+0[-/1H%F,~h,gs18Y.+3X/*2~gUi;583=2^2<3]|hfh6%/%//(/(/7/7<+V->'+3E
          )A&'-&)633=0MZ%6@(>(8)RUVK/~iQj4:':')0&<%>?8?=&OB3
        `, 192],
        ["hair", 2, "1034", `
          hzh2H;H;7FI:6G~iYh.N3N3?BO2>C~j(hB6+6+=DI6*?H7~jliE->->%6%6.-.-1H*P+0=e+4e;,2~h0h00E0E),5<14'34Q6C%6%60G>/<<
          &@(+,%YVI5|h&hJ2K2K&8+F-2.2.2U/7/PK~hhh*+/+/+*+*0(*+~iAh.++++),),.'.'++~j6h.<;<;-*-*>&547-~jvh,7)7)*[*[8B8B-
          @-@7)~g9h<5%5%()()0()(|iuhBI:I:@'e:9>*C<>&eG0eQ;B1d+0)~gkh(0)0)G&1(F'~i5h.*/*/9,9,2&8-~gIhF,3,3*>-2+?~h0hT-8
          ;20K:31J~jti3(](]9=0;4E1:~gQi5(2/,71.-60|gKh>+:+:9%9%0YX96L;,)/)/+:~hPh(I(I(6;>)<=6E+NQH~iwh6++++4)**5(|gah.
          ?*?*,50K(;2D1J~h_h&3+3+272*36~h6h03(3(2;2;%63:
        `],
        ["cap", 3, "2104", `
          j8f&eE-eWA1K:K])f-%elQ:9V4>Pe;e.eYNew'~j:f6,,,,././7373%4%4,,|k/f<e1&M3V9L2W8~g=fde/De[6c)W1eX[eD,5HeB[F/eCe
          .|jFfN)4)47171).S,ICe*1_D~h&f_?)?)<3PY2.R&]I-<C>^Be'2~icfb+*+*'/E;05B216,&,&+*|kKfZ'0'099<SeH,>RO8-)G9O(~gQf
          n9&9&29.[e*7.Xe9J|h*e{e5:es&H=f+Ae>[:-S]e[]
        `, 192],
        ["band", 2, "104", `
          ggh,H1H1,7(Jeee.fD*KK_7f%(T+C-e*9~jrgu*.12+703*6~g-i74L9NAe'N[0<+X~jvjP:+:++:)J)H+85'1Y>^|j,g52020[.e/C23e6;
          >--X~g;gw?L?L09+K29*J~h*h&****5.++4/~k;is:e%:e%:e,;d;e-~gGie;4;4:I:5%8;4|jJgI)8)88*8*['^YJ=HR~g7gY+03(&32)'2
          ~gAgy1/1/W2%7d)%6~fxis53537.;V3*<e)T''4~jtic%a%a944;F*5e63;|iSg)<-<-%5L?e0=F3&6->/,(6eA:e-)~gIh_9?9?@[8>AZ
        `],
        ["visor", 2, "034", `
          kYgi)+)+<'f%'ex&8&:-,&E8eu.ew%E+51|kCgk?,?,R*D8e)7HKeN*O.e;*~hLh(%4%4K'%5J&~g9h*,.+.=%*/<%|j8g[;+;+:+eh+e<:e
          '.e=/e')|hvgg9)9)8)J'H*6(I&^'
        `],
        ["brass", 3, "204", `
          j,es/*/*)3935%././)3)3,+,+.,.,2-2-+4+40.0.1*1*'*10~fbi5+:9,%K8-%J|j<f('+'+&*&*'+~jPfT*.*.38+/29~isf</3/3:'.2
          ;&~i{fb3:M*:5L+;4~fdiQ1212/'03.&|j]f0'./&*5.'+4~imf>1-1-2-0,'41-~j*fb5252;543:4~fdi[)0)0--(1,,|j4es.;.;8(/:9
          )~fli7(=(=6&)<7'~fxi7,%,%&.-%'/
        `],
        ["shell", 2, "034", `
          fbik*:*:/)16*8,'/:;03?&Q:G<4~k3jH2/2/-<-L(@%433+S6K|k3iQ/;/;=22^J(5e2)(&9~fliwA6A635@724|fthz=bK.&WB=:/5e0|f
          _i+9LG<(aF=)_~g?i)*.*.-*+/,+
        `],
        ["steel", 3, "14", `g=ga-'-'%+0S0M.%.%3T;R~k'h*+*+*+a+a,&0*(()F%R'6|gAhH4E4E-N-N8/)6A%0c~jphN=d=d3e53e5J42e4|frh8?<?<,O,O66-N`],
      ],
    },
    stahl: {
      cam: [-0.44, 0, 0.03, 60, 122, 130],
      nose: [0.125, -0.35, 1.04],
      age: 0.8,
      rim: "#c98a72",
      pal: {
        skin: ["#3a1c1e", "#7d3f38", "#bd7159", "#e3a585", "#f8d6b8"],
        hair: ["#2c2d30", "#55565a", "#85858a", "#b3b1b0", "#dcd8d0"],
        beard: ["#3b3a3c", "#6f6c6d", "#a39e9a", "#d3cdc3", "#f6f0e2"],
        coat: ["#16181c", "#2c3036", "#4a5058", "#6d747b", "#979c9f"],
        cap: ["#14161a", "#292d33", "#454b53", "#666d75", "#92989c"],
        red: ["#2e0b0c", "#5f1514", "#96281f", "#c9402d", "#ea7355"],
        visor: ["#07080a", "#121418", "#23272d", "#454b53", "#a8b0b6"],
        brass: BRASS,
      },
      eye: { x: 0.325, y: 0, z: 0.575, r: 0.155, w: 0.156, h: 0.066, tilt: -0.012, ir: 0.062, lash: 0.04, fold: 0.036 },
      dim: [0, 0],
      white: ["#eadfce", "#d9c9b8"],
      iris: ["#232c33", "#7d929b", "#7d929b"],
      lash: "#2a1618",
      brow: { y: 0.165, z: 0.865, k: 0.95, a: 0.1, b: 0.58, arch: 0.03, w: [0.08, 0.1, 0.034], tuft: 0.5 },
      browc: ["#5a5757", "#3d3a3d"],
      mouth: { y: -0.74, z: 0.86, k: 0.15, w: 0.2, up: 0.03, lo: 0.06 },
      lip: ["#8d4a40", "#b56a58", "#d59478"],
      hurt: {
        soot: [[0.5, -0.78, 0.45, 11], [-0.33, -0.3, 0.74, 8]],
        tape: [0.42, -0.2, 0.7, 18],
        cuts: [[[0.3, -0.42, 0.76], [0.4, -0.5, 0.7], [0.5, -0.62, 0.55], 1.8]],
      },
      tash: 2,
      mood: {
        calm: { up: 0.85, lo: 0.75, gx: -0.25, mc: -0.01 },
        grin: {
          up: 0.7, lo: 0.3, gx: -0.2, bi: 0.05, bo: 0.05, mc: 0.07, mw: 1.35, mo: 0.75, teeth: 0.55,
          tash: [-4, 1.07, 0.94], pose: [1, -3, 4],
        },
        angry: {
          up: 0.85, lo: 0.68, gx: -0.3, bi: -0.14, bo: 0.06, mc: -0.04, mw: 1.1, mo: 1.3, teeth: 0.3,
          tash: [1, 0.97, 1.05], pose: [-4, 3, -3],
        },
        worried: {
          up: 1.18, lo: 1, gx: 0.1, bi: 0.15, bo: -0.06, mc: -0.04, mo: 0.6, tash: [2, 0.95, 1.05],
          pose: [3, 2, 5],
        },
        grim: {
          up: 0.52, lo: 0.45, gx: -0.25, bi: -0.09, bo: -0.02, mc: -0.06, tash: [4, 0.97, 1.1],
          pose: [0, 6, -3],
        },
        hurt: {
          up: [0.6, 0.1], lo: [0.6, 0.2], gx: -0.1, gy: -0.3, bi: [0.03, -0.04], bo: -0.05,
          mc: -0.02, mo: 0.6, teeth: 0.5, pose: [2, 8, 6],
        },
      },
      body: [
        ["skin", 2, "134", `
          hHj6e7-e[)K+'e3+e7ef1e]6-eBe1e*~i'mME.E.+3+3J(J(E.|hbj(eS'eg)?eIe:eKeX>RV8e0eWX~i/mIQ&Q&:=P'::Q&|gsl,1010150
          104|gEk^-DM)1SL(0R
        `],
        ["coat", 3, "210", `
          m?lZ9+9+%eK%eKeR%gP%gN%eh%:%%eD%eD9*G*3*eE8ec@5)5e+eWQeE<1]-F9%E)eG;eI9~i'mU0'&)9%'(8%|mQma6ea6ea2:-e*6XL*%9
          _e+P&0.L>M]eoJe%e/~jFo)L(L('4.H+J766&6&I:Wc>e5~f4n<2K2K>BJ3LQ@%/PSe*e-,9[|mSlh%;%;8(b)PCB7>('Q'Q5:;6+)?@?@:Y
          0e'/1F%F%P)H62F,83,&D&D87e81e44e-,eEZ5e(eq5eiU~fPmO'8'8+7+K%9,6*J~jrmk/S/S5H.R4I~eGm{%.%.A?CU';0.0.(/(/F'F'%
          :9L9@~h:n>*492C783B6|i5mEW'K1B/J%80W.~kAn*-8-8'M'M.8&L~fVn.%<%</9-Q&=,8,P~hBn<&/&/*('.+)~l&nV/4/4)3.52'/4~ew
          nd.0.01'/1&/.0
        `, 192],
        ["red", 3, "214", `
          jJll(7(7+)1e;+e7('(',e4,e4*%*%*3e@3e@***2%2%/a1e+(3*)0e20e2/&/&4J<Ve-'ey%e%-,M|iAmMR+R++*-P4P'8^Q.e'~jPmy&L&
          L>%5:AM4;~gmmU*2*2+'+3*&~h>mU3&3&*-2'+,~gwn@,R,R-S-S,R~jRnT%B36/M27.L|iel4e34e7Q2[>3eD;e40c,WH@XW>~jLn0;2A-.
          =@,/<|g?lr:e.?e.Ua@S>38R~jLmi'E'E2,&D3-~gcn>1e'1e'8d0e&9e%~jRnf%:%:%;%;%:
        `],
        ["brass", 3, "204", `
          gEku1*1*%/%/e%-e7-^,K,&,/&13%-_1er%e60&./4~jbl&'.'./-7)=)G+;+7)='7)-&%3%3e20e@:2.'.~f_l(5,5,+7<=e*5b1:'(694C
          (=*7&9,=(9*~j&m{-2=*+;<+*:~g{n(-2=,-;<-,:~jJnv-+-+4%4%-*5%~h2nz+'+'0%0%+&1%|jZkm-*-*eIEeIEeJ6eJ6.-.-6060/./.
          1+1+-*~gOl*****1(++0)~fLl,.-.-*./,+/~fxl(0%0%+*1%*+~i/lHT%T%@6U%A7~eylde:'e:';2;2)-5&C,G.9&=2-3eFM~e;l<)1)16
          +6+367*~j:mu(<7&4A6'5@~h8n&)8?&:E>';D~jTo)2%2%(03%)1~h<o)0%0%%.1%%/|h_l>N.N.e92eI(5/-.9'e3?e;1;3f+&f34T,~frl
          :'.3,)52-(4~j2nL(2(294)385~h8n610=*2;<+3:|gGks.5.5E)E)'5R&<H3&~fFl:0+0+;81*:9~f*l60/0/&01.'1~eOl>0/0/(,1.)-~
          IlJ5&5&)?4'(>~iumo129%&98%'8~gumu349&*;8'+:~j<nv+/+/4&*.5'
        `],
      ],
      head: [
        ["skin", 3, "2104", `
          jNj80*0*%SPae0Ie29X@:H@e0(e4)J%J*8eG.ew@KE;GGA-c.C41~h>jHN*N*9;O+;4N*~g;jT'7'730304*4*'7|h<h<51518)P%)4Q%~hr
          iC(,(,')/0,64&&&(,&*1%A(5(2*B.4(I0aC)C7)3U8E,e%J?P:(8G@=0;J&@N)<)~g1hp-*-*)/,+0(-*~h,i15&5&.5.5*2/4~jNi^1J1J
          ;;0KF51J~gOjp.-.-,*/,-+~gok-8%8%/:K%/;J%~g+k)79790+681*~hdk?22229(G9dWe<))4K+Y43B|hbk^E<E<(*:&R:@>,5,58*%BS*
          c%U/3A+(/V5]3D46<&**/66BN,T%e'DeAG)CU+1eADe;ePe7eh;/8e/6~hphr+%+%J3NY(K-&/0'.-;@CP(/692-]=TG&7)-+~gQhp1/1/0)
          <&0*1,='~jNik%3%31./<&2./.=~g)kA,,).5/(/4.|gUjL9>9>-50C@/1B|gghVM'M'*-214^>S<%RL'>^79>4DD*,45,[1~hXi%1&1&(/0
          ',,1&~g-i-).).-'-'&-0-*.~hriI1&1&)+>AJ,3>G'~gIkK(6U2E9B1@&:4
        `, 192],
        ["hair", 2, "10", `jdh@%Y%Y4,4,(5450%(N.ZI6OS|jNgm=*=*-[-[H/H/<P<P;.;.+(+(=*|jHh2*;*;(,(,.(.(:-%:O63G~jDhf3,3,)5>A2(54((((3,`],
        ["beard", 3, "214", `
          hdjBK5K5@5N5F4842727:6&F945-;'7*7&Q3|i3jH-.H;e(5)6O,E(=,~g=jd1(1(,9@0(4A1|gej,;*;)47:(56~g+jf7+7+545477e1(37
          e0/L&F),6|g-j2A8I'.CH&/B~hBj631316-F)4(94G(
        `],
        ["cap", 3, "2104", `
          gCf2e=0f&%e77e+A1UX;ef,f%+P,>F,JeGF~gWfv&F&F65659797&F|hlfr;*;*<(Z%N(eG0f&%e';e&+ev9e:)3<e)&~fXfn:&:&)+e'/-G
          e4,.Re%.9-T-|gogC%>%>9/9/'2'27&Q*?(H(H(=*eO&eQG.'f11ed3~f6g)08+0=C*1<B|hxgA3030*.*.=&M2e9'GOeX;e*6~gUfzA*A*/
          E@+.D|hpf,[7[7>-ez3eb+E@eEDeY3~h:fj3+3+<'<'/,=&~ftft@%@%1,A%0-
        `, 192],
        ["red", 3, "2104", `
          jRgC9'9'(/*=H3F.eh+ep4,D9%E%*B5B5C-Aeg%ea)|gUg),(,(&0&0/5'1~i)g9?4MAT?e0+@0&<9*I.^,~fXgG+'+'(-*&),|gMg-(,(,1
          ,)-0-~g?g3'.'.-)&/,(~gig?36?2'K>3&J~i/gO(2(2e?0^UN14>N3L:|gmg97-7-(;(;BB2N5%79~iqguHRHRe+&^-<'8KP%|gEfd-5-5*
          +*+20&:9+~gWgo*%*%+%+%*%
        `],
        ["visor", 2, "1034", `
          j(g[K'K'&)8'6&(/H?ed=el&2H?>9/eM)eO0c(|imgo-0-0>(3'752&~g{gi,/,/..-.//~iCh,=0=-e47eN+[*eO>~f<hJ26).S1(/R0|ik
          gs34348,G&)KeXI'2e7F~g^hT%,%,+)%-*(|fhgge'1e'1S&e'-7/<-e*1P)B:R(472@W4|ftgqM+M+%35+A%1-<+e8%P>[2
        `],
        ["brass", 3, "204", `g5f]1:1:+'+'79)M29,%,%28281:~gIff,.,.*/*/+1+1-0-0,.|gSfZ2828I7,[:';F28|gWg)38C06KB17J|gCfH+7+7*+%C+=8:*T9,`],
      ],
    },
    brandt: {
      cam: [-0.62, -0.05, 0, 63, 116, 118],
      nose: [0.092, -0.36, 1.12],
      age: 0.5,
      fore: 1,
      rim: "#c98a72",
      pal: {
        skin: ["#36202a", "#70434a", "#a97a72", "#d8ac98", "#f5dcc6"],
        hair: ["#0c0a0e", "#19161b", "#2b262d", "#473f48", "#746b74"],
        grey: ["#3a3a42", "#68686f", "#9b9a9e", "#cbc8c6", "#f1ede4"],
        coat: ["#08090c", "#13151a", "#22252c", "#383c44", "#5b6068"],
        red: ["#240809", "#4a1012", "#7a1f1c", "#ae3529", "#d9604a"],
        dial: ["#6a5f55", "#9a8d7c", "#c4b8a2", "#e4dac5", "#f8f2e2"],
        brass: BRASS,
      },
      eye: { x: 0.305, y: 0, z: 0.575, r: 0.15, w: 0.156, h: 0.064, tilt: 0.006, ir: 0.062, lash: 0.04, fold: 0.04 },
      dim: [0, 0],
      white: ["#e9dfd2", "#ddd0c4"],
      iris: ["#20242a", "#8a8f86", "#8a8f86"],
      lash: "#22161e",
      brow: { y: 0.175, z: 0.86, k: 0.95, a: 0.1, b: 0.55, arch: 0.045, w: [0.05, 0.066, 0.016] },
      browc: ["#2a2228", "#241d23"],
      mouth: { y: -0.69, z: 0.85, k: 0.17, w: 0.215, up: 0.028, lo: 0.046, line: 0.032 },
      lip: ["#84454a", "#ab6b66", "#cb9284"],
      hurt: {
        soot: [[0.4, -0.5, 0.6, 11], [-0.3, 0.45, 0.72, 9]],
        cuts: [[[-0.1, 0.5, 0.82], [-0.02, 0.42, 0.86], [0, 0.3, 0.86], 1.7], [[0.3, -0.3, 0.76], [0.36, -0.42, 0.72], [0.34, -0.55, 0.7], 1.4]],
      },
      mood: {
        calm: { up: 0.8, lo: 0.7, gx: -0.25, mc: -0.008 },
        grin: { up: 0.72, lo: 0.4, gx: -0.2, bi: 0.02, bo: 0.06, mc: 0.075, mk: 0.03, mw: 1.18, pose: [1, -2, 4] },
        angry: {
          up: 0.82, lo: 0.65, gx: -0.3, bi: -0.13, bo: 0.08, mc: -0.05, mo: 0.75, teeth: 0.55,
          pose: [-4, 3, -3],
        },
        worried: { up: 1.18, lo: 0.95, gx: 0.2, bi: 0.14, bo: -0.03, mc: -0.04, mw: 0.9, mo: 0.4, pose: [3, 2, 5] },
        grim: { up: 0.56, lo: 0.48, gx: -0.25, bi: -0.08, bo: 0.02, mc: -0.065, mp: 0.6, pose: [0, 6, -3] },
        hurt: {
          up: [0.6, 0.35], lo: [0.6, 0.4], gx: -0.1, gy: -0.2, bi: [0.02, -0.04], bo: -0.02,
          mc: -0.02, mo: 0.45, teeth: 0.7, pose: [3, 8, 6],
        },
      },
      over: monocle,
      near: () => '<path d="M79 270l-3.5-7M79 270l5-3" stroke="#2a2228" stroke-width="1.2"/>',
      body: [
        ["skin", 2, "134", `h_j,eQ+eQ+,M*e+BENe;4*]e:HL&e0eA>|hZiqf(,e^e=Xe7He;@)0e0e,e2e7eN|g^kM9,9,358-24|gSk;'F529K438J`],
        ["coat", 2, "103", `
          m?n@)e%)e%eL%g6%gb%ex%&e.)e6A8eoLeUF7U[[Q,^+WT9R7)/%eAGeIEEA9e7~g^n<HRHR<SIS=R|m9o+J&J&,:)b+e&XBe(+J+D3-E;31
          >1>%K%KRHe.4e(5L(+,c4Qdeq.f8em6e=~f*mE)6)6-M-M,*,*(4%F~hLmG)5)5>((4?)~l:mm7474(74G05&65F~gQo-@,@,A45R121[LC~
          k5n:-8-8/5/5/./.(;)?+3&/J)B@)&JAF&)(&JI@M5+.~e1nB2<2<97I(A''C*;)5B&B&'40L|hRm;?4W+6=V*7<~gCmi+(+(%1*)%0~f0nF
          &X&X151Y%I.%.%&X~k-my)()(-')U(S2%%D+P,0)(~fpn_0%0%-(1%,)|hNmWeI1eI1,[,[e*'e*'16'PB@6@BAD[9+0'D(2e&2e&(-&7'/F
          -F=,3,&.M.MP&%e8;eJe?6ek]7EeGeM~lRmc.?.?%4%4BGBG'.'..+.+24.H)8O8a(+O
        `, 192],
        ["red", 3, "214", `
          gak='9'9;+Q3;-'e/'e/P%V8.4()4H0e2;Z9+~iakC)*)*7-5I%U(O*;[S[S,G2I*'-H-HXNXN,3R3J%%<)e,1VE0=,&,'2~eIlp:':'&0e3
          Be+<%/&;Z7e&3~jJlF02023&O3c7G5'3:(e&4Z>|guk[>.>./0?/.1~htm^:2:2','L%D%0<><2^3Qe7FY~eClz(4(4M0c4C83+e(Ue0/~hp
          lt'3'3'@'@(3&A~kalP;);)././0202;)~i{m936e1CGe12)T]RX~gqmS+(+())*)((|kAnZ@I@I':5JHXVHe2?eR)72QP(bD84J(*416.<&
          -4e99eE:I)eOe9e=Ye:(eB,ae1Me9~fjlB'.3,'92-&8~i+lF0202([([3&5L.X|gOk76;6;?)E;+e7>e)TeD1eT5/~f4lRd3d3+6aD^)_E~
          e)lV3.5)%A4(%@~jzn>3%3%,A2%-@
        `],
        ["dial", 3, "24", `ftn,AJe)&'e'e('&e&|gGnB'Y'Y96&X87|fjn,O2O28787O.CEe&+.V`],
        ["brass", 3, "204", `
          gWkG/./.%-./.'/.~iakO%*%*-+-+,%,*~g9kY%,%,e'5e'=%-R2e&46.~iUkeW2W2&-X9V1'*'*W2~fFl@I0I0H1H1I0~gEma)1)17/;G,M
          N7PJ/]=4&&+,1+~g^n4<FX.*[Y/+Z~jTn:+07,-76-,6~jhnz-+-+2&2&+(3'|gOkK+*+*++++0%0%+*~gwka,6-09E,18D~jBl,-,-,e3Ee
          3Ee2.e2.,2,2-,~fnl<',',+&&-*'~gAmW,<QC6e+F9U@.VBL~jhn6%8=+@;<*A:~jto)0%0%(.1%)/|gQk?52521/43@)52~iSkO%BK%VWe
          V6W8e10~j<l2/23')=2&(<~gOma3939.(.((4/)~gonfP?P?7*?@%L,6?96S~jhnD1.;*09:+18|g+kQ'4O'CEN&BD~f>l.Q2O-ZIN,[H~e'
          lX-43%)=2%(<~ftmw=J=J)1)12%%)3)2-2-+%+%)K)K.*<<26=J~j_n0)7)78'(69&~jZnv)/)/2%(.3%
        `],
      ],
      head: [
        ["skin", 3, "2104", `
          g%f]EZeg.e?eQ7OS+5G,G0U>'<5.UNK_?L9V)6F*X4V0<*:'2%:(J&L+PEe0|iMhP.9.9;'?,).-8??)C248AB1T4PM37a/Xe5e@S342B'FE
          F/P?DI6746(D'2+&4:48%',',Q-O*8>)N)L1,Me%%e7~i1h8&1&1'0'0&1~fVh@5,5,)-)-*%*%,32%/:~gch@)-)-,/*C(A*6%>:+:+C>G6
          ~j2iG1,1,&;836,/'-*/4~f]iW3%3%'-'-4,&,~fljN(8-.5?,/4>~g1kG9+9+,/8*-.|i+fz(.-(71,)60~i1gq+.+.-7'?*;81,B7J~h8h
          D-(-(F-L12C4K&5%1*-5:;J+4)/)7%K6M@.>:&05>9]ALE%;/-+~fxh<----4)4)&*&*/*7'~iei'-5-5)B)BE&7e-N^<=eHeAeXE-8a<SFQ
          @=JV(DBATW,I-~j>hp,:,:(?8K(=9(5@%F|gMiE)6)6+)'?(;.-6+,&125D~h:k;3.C*&3B+'2|h<g;@G@G1313@+J/B[F^8%-6&8),=*)*0
          ,0,',',1'5()*8.@%&J[eDe-BME.W~h&hH3(3('-.14((,3(~h4hv9%9%@MFI,%&)):'P-<3)=+~g5i9-6-6'1,7.+-6~fzj*',',+/+/,&*
          .~g+jv;2M&&=L''<
        `, 192],
        ["hair", 2, "1034", `
          g'fh212116=D;4;2e10eGIIMD4eD&e0&H(HA~jXhh:/:/(88<4((/(/,','062d&P<04<e5'e-S/E3O6Y|ief8461*CK0+BJ~iSh&-2-2263
          <A*80L%F8&,c)eOe%<e/T.(?>'%D&:~j<hp+*+*----,+,+*,*,+*|hxftC1C1.1B0/0~jph04141514MV*FV44;'Q3;1<@<@3%9/E1/3~iY
          h]'0'0-+&1,*~i^iW3434-/-/4343*,*,34|h,f*(HAJe-E@Ke,D~h*fX/./.----6'6'/.~i-fj.+.+*,/*+-~flff5.='(1<&)0~iKgG%K
          %K>2%J?3|h0eiA1A1,1,1=(=(*=J9eF7*Le=V~i;g95,5,&3&32*'2~i3g[1&1&%+0'%*
        `, 192],
        ["grey", 3, "214", `jJg+););24X<_&8+>0>070c8e39KW|iWfp9,9,8.8.96UC8I@8|j.g)-,-,04-<K^4E>L|hff4A&&;V=':W<~hnff5&5&,-4',*5&`],
      ],
    },
    nyx: {
      cam: [-0.26, 0.05, 0.07, 62, 120, 116],
      nose: [0.084, -0.33, 1.02],
      age: 0,
      rim: "#c9573f",
      shift: [-7, 2],
      comb: [
        [[0.24, 1.2, 0.1], [0.78, 1.05, 0.2], [0.8, 0.1, 0.25], 2.6, "#2f3650"],
        [[0.3, 1.2, -0.2], [0.98, 0.95, 0], [0.8, -0.3, 0.02], 2.2, "#2f3650"],
        [[0.4, 1.12, -0.5], [1.12, 0.8, -0.3], [0.8, -0.5, -0.2], 2.6, "#7c3436"],
        [[0.62, 0.95, -0.7], [1.1, 0.5, -0.6], [0.72, -0.7, -0.4], 2, "#9c4038"],
        [[0.05, 1.18, 0.2], [-0.62, 1.1, 0.3], [-0.78, 0.2, 0.2], 2, "#59648a"],
        [[0.08, 1.05, 0.55], [-0.4, 0.96, 0.7], [-0.68, 0.35, 0.5], 1.7, "#59648a"],
      ],
      pal: {
        skin: ["#171a2e", "#3f4566", "#7f86a3", "#bcc3cf", "#ecefe8"],
        hair: ["#05060c", "#0d0f1a", "#1a1e2f", "#2f3650", "#59648a"],
        coat: ["#07070f", "#10111d", "#1c1e30", "#2f334c", "#4a5070"],
        steel: ["#2a2d3a", "#4d5264", "#7c8296", "#b1b7c4", "#eef0ec"],
      },
      eye: { x: 0.31, y: 0, z: 0.575, r: 0.16, w: 0.178, h: 0.074, tilt: 0.022, ir: 0.068, lash: 0.05, fold: 0.045 },
      dim: [0, 0],
      white: ["#eef0ea", "#dfe3e2"],
      iris: ["#1c2436", "#a9b8bd", "#9aa9b2"],
      lash: "#0d0f1a",
      brow: { y: 0.19, z: 0.825, k: 0.95, a: 0.1, b: 0.55, arch: 0.075, w: [0.032, 0.036, 0.01] },
      browc: ["#1a1e2f", "#141726"],
      mouth: { y: -0.665, z: 0.84, k: 0.17, w: 0.225, up: 0.044, lo: 0.062 },
      lip: ["#4d3350", "#74506b", "#a5849a"],
      hurt: {
        soot: [[0.42, -0.4, 0.6, 11]],
        cuts: [[[-0.4, -0.2, 0.68], [-0.32, -0.34, 0.74], [-0.34, -0.5, 0.7], 1.8]],
      },
      mood: {
        calm: { up: 0.88, lo: 0.85, gx: -0.05, pupil: 0.34, mc: 0.03, mw: 1.04 },
        grin: { up: 0.9, lo: 0.85, gx: 0, pupil: 0.3, ba: 0.02, mc: 0.075, mw: 1.24, pose: [0, 0, 3] },
        angry: { up: 0.72, lo: 0.6, gx: 0, pupil: 0.26, bi: -0.1, bo: 0.06, mc: -0.02, mp: 0.7, pose: [0, 5, -2] },
        worried: { up: 1.12, lo: 1, gx: -0.4, bi: 0.09, bo: -0.01, mc: -0.02, mw: 0.9, mo: 0.2, pose: [2, 1, 4] },
        grim: { up: 0.6, lo: 0.6, gx: 0, bi: -0.05, bo: 0.01, mc: -0.04, mp: 0.7, pose: [0, 5, 0] },
        hurt: {
          up: [0.7, 0.4], lo: [0.7, 0.45], gx: 0.1, bi: [0.03, -0.03], mc: 0.02, mk: -0.03, mo: 0.25,
          teeth: 0.8, pose: [3, 8, 8],
        },
      },
      body: [
        ["skin", 2, "13", `hviwe['eEU0e'>3ReC2&VeDHB,e&eI@|hniiey(e[e/Ze/LeI:(NeFVH;)6@e?e8~hvk14-4-3+9&9&;860N;|gkjt,,-&95,'84`],
        ["coat", 2, "103", `
          gek%7(7(%/%/O3O3%K'['5%6)Z)HC.C.),),3)3U%Qe1?eKC[AEeA)e)e8%g4%gv%ez%'8)N/_O_a:eK<e3<'R9V|gijn3*3*112+>*3*~m5
          o36262&L0b:DeHHeF:<C%KUMK(5X16(A(e)5W51T'T'8B@+,I(*(*%N,e,'D/e8(e8D+@/&=&=&@0B.&cBe+Ce{eKemeo<e7~gGl.+3+3b7e
          2E]/X(eUNei@~f:mC%D%D-5+I&9*(*H~eAn**4*4/3GO=A6(@>4J|h>k3WCWCe(4VBe)5~iqk3)+)+.'(*/&~f>n:(b(b+)1c+^,%,%(b~k+
          nJ+8+8/;%K.5*6%J|hxkw/D/D5&5&%e7%e78&V(e&9LQ71MHC0CCMY=Ie>'e>'/0/84,<E,E+4<2B',e*0e@(:5&G.I.7&&/&/3&3&4C+?E6
          2B>BK1KB<e0=,KQ''~f,mW/@/@)9-e3)^4&4&(4:D@D.4+75E5C+5Z'HD'Z<56e%,]?e@M%YGS&~k;mw'_'_O1QA'5/././^/^R'R'.686,_
        `, 232],
        ["steel", 3, "204", `
          g3mY+.3()52)(4~g%nD).3(+52)*4|fxmQ<&9*C;8+B:~fnn<:&9*A;8+@:|gGmk&.&./&'/.'~g9n@0&0&&01''1~g;nT&.&./&'/.'|g/m
          ^3'3'(32&)2~g%nJ1%1%(10%)0
        `],
      ],
      head: [
        ["skin", 3, "214", `
          gufnSReQ?e+fHFeqXQX5N@F@Tf/3f'e1L|hDf]1>e/^Ce9D>6PLB0J~i?hb%4%4A/?e%0e3.=*J'_%D60.4~hVi^*3*34,6,'V;D3C'?%A~i
          Qjh3434-/NWNA-D9:G6|iSgy).1&)50'(4|hLh*17176/<C(G*;'3-97-;:/D*<.:76?3-A-S(S<-,&*K)^HEe@e>Beb%B%D)D5<O2I/EA
        `, 232],
        ["hair", 1, "0234", `
          j<jp.).)(+<),e:'eF.L,JBR:F8080J9ZM49(.(.&;.Q%G'E5e7Ie1338+@:6N8e_*e_-PWe&e+Lc&^9I;GQ;eK+eQ0eC:Y|jJg)0505;*'/
          855(+-.1%/)5)+,+,+%8*L*8'9)^%^&9&<&R,e(:e&28)=+Q'9.82P6P28+?-U';*4*H,H,410e'OMe-~fPgw'0/,+3.-*2~jFhB).).'5'5
          **&4~jbiy.(.()*/)(+|hDfL(C(C4+F;.,Z+0BeC_KE~hTfD-6-6+I+I-.-.;U;UPJP]-H~iSga%:%:)7395e)+e'-(%e/2e?8en2ez%:~fT
          hF&6&61/1/.-.-&6~fZi/%8%81/1/0/0/%8~g;k1+1Be.K;Ce/J:|g^fd-)-)3+3+4/4/DUVeA,8*b'F7H/&70-.))3&7&~hRft'0'075&16
          4~hvg?):):3=3=6&2<~iwie&eO&eO'&+0).(?@1,R(ej(e@1;173eS~gSjh*%*%(;DT*e4KU/^|fzgk+0+0)3-e9*e1.+9^5e%JV>er-e8+%
          +%+0~i[hP-9-9.),8/(~isj(*e9*e9280d9d1e%
        `, 232],
      ],
    },
    pell: {
      cam: [0.46, 0.02, 0.05, 61, 116, 116],
      nose: [0.135, -0.36, 1.08],
      age: 1,
      lips: 1,
      pal: {
        skin: ["#43201c", "#8a4838", "#c27a5a", "#e6ab84", "#fad9b2"],
        beard: ["#4a525a", "#7c868b", "#b0b6b4", "#dcdcd2", "#faf6ea"],
        lining: ["#2e1c0c", "#543510", "#7f5418", "#a87726", "#d0a040"],
        coat: ["#4a2c0c", "#8a5813", "#c4871d", "#e8b23a", "#fbdf83"],
        cap: ["#0b1d26", "#153541", "#22525f", "#3a7782", "#6aa5a8"],
        wood: ["#2a1a10", "#4d3420", "#7a5634", "#a98052", "#d6b382"],
      },
      eye: { x: 0.315, y: 0, z: 0.565, r: 0.15, w: 0.152, h: 0.06, tilt: -0.014, ir: 0.06, lash: 0.036, fold: 0.036 },
      dim: [0, 1],
      white: ["#ece1cf", "#ad968a"],
      iris: ["#1f3440", "#7fb0bf", "#557d8a"],
      lash: "#3a1c1a",
      brow: { y: 0.165, z: 0.87, k: 0.95, a: 0.09, b: 0.56, arch: 0.035, w: [0.075, 0.095, 0.04], tuft: 0.7, edge: 1 },
      browc: ["#eeeade", "#a9aeac"],
      mouth: { y: -0.77, z: 0.95, k: 0.16, w: 0.16, up: 0.02, lo: 0.06 },
      lip: ["#8d4a3c", "#b86e58", "#d89a7c"],
      hurt: {
        band: [0.36, 0.08, 0.16],
        soot: [[-0.45, -0.25, 0.6, 9]],
        cuts: [[[-0.46, -0.06, 0.62], [-0.38, -0.16, 0.7], [-0.32, -0.28, 0.74], 1.6]],
      },
      tash: 4,
      mood: {
        calm: { up: 0.78, lo: 0.65, gx: 0.25, mc: 0 },
        grin: {
          up: 0.6, lo: 0.25, gx: 0.2, bi: 0.05, bo: 0.04, mc: 0.05, mw: 1.45, mo: 1.2, teeth: 0.4,
          tash: [-3, 1.05, 0.96], pose: [-1, -3, -5],
        },
        angry: {
          up: 0.84, lo: 0.62, gx: 0.3, bi: -0.14, bo: 0.06, mc: -0.03, mw: 1.2, mo: 1.6, teeth: 0.22,
          tash: [-1, 0.98, 1.02], pose: [4, 3, 4],
        },
        worried: { up: 1.15, lo: 0.9, gx: -0.1, bi: 0.15, bo: -0.06, mc: -0.02, mo: 0.9, pose: [-3, 2, -6] },
        grim: {
          up: 0.5, lo: 0.42, gx: 0.25, bi: -0.08, bo: -0.03, mc: -0.05, tash: [3, 0.97, 1.08],
          pose: [0, 6, 3],
        },
        hurt: {
          up: [0.1, 0.5], lo: [0.2, 0.5], gx: 0, gy: -0.3, bi: [-0.03, 0.04], bo: -0.06, mc: -0.02,
          mo: 0.6, teeth: 0.4, pose: [-2, 8, -7],
        },
      },
      body: [
        ["skin", 2, "134", `
          g?j@*J*JeO.eI5/e-2K@e+e2e'e6e@,e]|gmkiO/O/0<4N4D6P=PeE0e)O-e+4GFe%Fe-b%TH4NI.|gOia?(?(0/0/%-%-2222?(~ggk)(@(
          @+%;S5ST*66?L|g1ik-2;)?Y5e)*GF(@e.)e6
        `],
        ["lining", 1, "024", `
          i^jt&D&DY3Y3V7V7&D~fdjx^4^4%;)G]*(F~gmlz6e.6e.?e)?e),+,+6e.~hvlb5P3%.e/2%/e.~gcms)*)*++++*)*)(((()*|h,mS503&
          .;2'/:|i^jP7*7*6+6+7*~fNjx----01,,10|g3jbO'+1_9*0a8~hxlB+*+*++++0c0c%b%b+*~gamq+,+,----,+,+****+,
        `],
        ["coat", 3, "210", `
          jXjn....5)1I(EM/e91e%/I;53%eY%eYeR%g:%gf%f'%%eJ%eJ74a<e9:O2*>*>5.5.,/,/9)O)EM7[-3A1W%;0+_e/e*e)...~h&m?*@*@+
          A+A*@|mKo1<0<0&8<])e<:e*e.KNe+61<+e=eZeqe%'f>~hzm7-X-X-e)-e)&6&62)*T~jlm%(O(O,4,4878733?-1*&e%3K30)1+%+0+J%>
          YbYb<e+Ne32I)A_&_&&86]:H*%WVS,~e[mU9'9'(.)?-I*(6105/1)=*1B%B%'J&V(03&;2A.|mOnJ)1)14J0b1P8_V6N9FQ@Y2/%cFe'J.5
          81:,4-'-',4)J-PB)<I'/B+B+31314'4''M'M,%,%%N(b&J(L(J*2&0O7Me0Ue<IaeWMeUeY*ec~gYlHHeN:eHIccY'WJSJeT~eklp':':5c
          7eE,M.+.e4,eJ~Smi.<.<EGQY17:.F@:N~kCn(3232*I*I,:+H|igk'e%*e%*2+*7<e5TGB8,Re+e&~e{mq&H&H3G/[(9,6.Z~k'mi+8+8);
          %M(7*8%L~ftmo5252*7:E43+6;D
        `, 192],
        ["wood", 3, "204", `
          ggms8&8&),9*e3'e%-%/d%e6(~gann+*+*'-'-,&,&+*|g^m{(.(.e1'e1''43+e.=e>,|i+n2,4,45%C.,5B/~gmn,2222I%I%:3H%~hjmy
          -%-%,%,%-%|g[m['1'10)&01(~gWnb3.1'*90&+8
        `],
      ],
      head: [
        ["skin", 3, "2104", `
          hPgYfF4f<'%E)E%I'=%Me(Ae:7B)e&ZDe.)3D18_4Bf6@~iSj<16161515<'<'16|icge37372%>(0(12?)~h>hP7070)+)+,%.+2+0%70~h
          zhX(A(A2&2&10+4+2-7~fhhp(B/2C?.3B>~i'iI)6)6--&9*907*.3J~hFj&&0-*19,+08|iqh<14140*82:%J,e%<eCeEPeW]*/0C,)D8N'
          J~hdgc*5*5:*+4;+~h*ga+3+3J1e01E>e10~i/h:='='%16?@7.)+8288%%(70O*~g'i1....////..|gQgm4/4/.,5./-~iqiq-,5*)/4+(
          .~iSj<16161515<'<'16|hjgu5/5/F3Z98+)3=3A+-+*+6+R+6F(>4(=09+)6167*;&5%9+~iYhP/(3-5M4MD(4L'@7,3,
        `, 192],
        ["beard", 3, "2104", `
          iylD<E<E.%.%(0(0,','6(H6LR@_4B8B4b&N%8)F-:7)9=.A3MC?5'7;119=O)K2K13e-JeI~jNiO)8)8)I25,434~iej>((.)%+/(%*|h_j
          N:1:1'J;0&K~gQj_,0,04:)*=G(+~iwl(JYJY)8=d8N2:?:.%.%5,KE4eC~h&kO?C?C-(-(-----&-&+3+3V,b]*JCM~i7l81,1,,E2)*@')
          3(|jBi=5>5>'S'S68&R~hVj>&0&0-1'1,0~igk/>&>&;4;4>&>&e%.?eGe(eM+ZGe.@<~htjf/+/+.).)%./(~hHl*1&1&;);)2;T>8<?;~i
          %lR/*/*-&-&6-,'|i=jfF3F3(,<28*e/6eE1+7D*8%J-~hrl6-.-.-7-7+(+(&+&+L*8.A2~iMlh/./.-1./,0|h4jj%C%C,@&D(8.4*)*)8
          2LV-6A746Db-.KK3+B>%FK[Ie%5M0e-~g'ig/'/'&-.&',~hTjx%D%D11%E09%D~hzkE%D%D53%E47%D
        `, 192],
        ["cap", 2, "134", `
          gmeA;*Q*e1Ee)W=K1?eh3f=5&bWe<E<|i'eQ0&0&&21''3~hBeI/*/*&-+-)/(/(,(,(-(-(0(0/*~iSfn(B(B-1)C,0~j>fx0808101901~
          iyft(8(8/-)9.,|h*e5G+G+4'2-(3*-'1'1+*+*%3%3/:/:'1'1,','+)+)+;+;'6'611111G_Ee>1+e<aeD~hRe=+&+&'/11/'2/2/(8':~
          j&fh4@4@-A(=<J8H,&5I%Q<<&D%H*H+'+'C9OW1O44|gUf8,7,734340W4U.2*0&;T3;eJe1e,,G.7(=~hbeU%*%*?-O=55*)%//=)726<B.
          0-71S,76D6N08+;/S.E66,e&(J-%-*~h>eq/4/4'e'0a0T1_~g{f,1616*W8e%*D9d
        `, 192],
        ["cap", 2, "1034", `
          jbgY&1&1B(f%+ex7>-,,*JUFe?.e;,e?(Y=)K|j>gkb,b,-0)<'<+0)A5K1:%D1717->;9RK~i3gA%D%D+;1E+/R'R'/(G&=B~h(gi5&5&4'
          4'5&~gQgm9&9&X7d/E4e%.|h_gcfL4fF&H3ex/f'7H,fLD|jPfx2929,0,0'C,?<L2H)K0O68.D,,%E6I:B(F*1(C2;:0*4(783e,1X81<U6
          ^2/'M8Y/&%e34e+9|iWg3,7,72B-63C~i{fj+7+70%*61%~hfff129+'Y8*&X~hJg/&O&O.%.%*<1N5=~gsg3,K,K&2&2(/(/*8*8*;*;.6.
          6*9*9(2(2*3*3.).)2:e%Ne+7
        `, 192],
        ["beard", 3, "214", `
          j0ig3.3.733E(7()*9&5(.(.&+*%(*****.360,>2929*&21,3%0&0&%0303)>)>:1:11:ORM47'9)?%|iej_b%b%)1,%00-.70?452-7-71
          6-N3?NW~h<jZ1,1,-/0-,.|ikiQFBK%Ue5ZK>25J:e&~iAjJC@C@'9>MD-?L~hJjP?6?6'7>7&6~hfjj5:5:)+)+85(*|iqik););2,8'J1Z
          C+@e-ZS=~h]jT1&1&(50')4
        `],
      ],
    },
  };
  // ---------- Symbole ----------
  // 24er-Raster, Strich 1,75. Vor dem | stehen Linien, dahinter gefüllte Flächen (Überlappung wird ausgespart).
  const dot = (x, y, r) => `M${x + r} ${y}a${r} ${r} 0 1 1${-2 * r} 0 ${r} ${r} 0 0 1${" " + 2 * r} 0z`,
    CLOUD = "M7.2 14.5a3.9 3.9 0 0 1-.5-7.8 5.6 5.6 0 0 1 10.7 1.2 3.4 3.4 0 0 1-.3 6.6z",
    HORN = "M3 9h4l5.5-5v16L7 15H3z",
    // Pegellatte links, daneben das Wasser: Oberfläche als Linie, darunter der Wasserkörper
    tide = (y) =>
      `M5.25 2.9v19.7M2 3.75h3M2 9.75h3M2 15.75h3M2 21.75h3` +
      `M8.5 ${y}q1.75-2.7 3.5 0t3.5 0 3.5 0 3.5 0|M8.5 ${y + 3.4}q1.75-2.7 3.5 0t3.5 0 3.5 0 3.5 0V22.6h-14z`;
  /** Zahnrad mit n Zähnen um (x, y): R Zahnkopf, r Zahnfuß */
  const cog = (x, y, n, R, r, a0 = 0) => {
    let d = "";
    for (let i = 0; i < n; i++)
      for (const [f, q] of [[-0.3, r], [-0.19, R], [0.19, R], [0.3, r]]) {
        const a = a0 + ((i + f) * 2 * Math.PI) / n;
        d += (d ? "L" : "M") + num([x + q * Math.sin(a), y - q * Math.cos(a)].map((v) => Math.round(v * 100) / 100));
      }
    return d + "z";
  };
  const ICON = {
    attack: `M12 1.5v6.5M12 16v6.5M1.5 12H8M16 12h6.5${dot(12, 12, 6)}|${dot(12, 12, 1.5)}`,
    move: "M2.5 12h17M12 4.5l7.5 7.5-7.5 7.5",
    build: "|M12.1 10l1.9 1.9-9.2 9.2-1.9-1.9zM13 3.2 20.8 11l-3.6 3.6-7.8-7.8z",
    end: "M2.5 12h12M9 6l6 6-6 6M20 4v16",
    undo: "M8.5 3 3.25 8.25 8.5 13.5M3.75 8.25h10.25a6 6 0 0 1 0 12H7",
    redo: "M15.5 3l5.25 5.25-5.25 5.25M20.25 8.25H10a6 6 0 0 0 0 12h7",
    "tide-low": tide(16.5),
    "tide-mid": tide(10.5),
    "tide-high": tide(4),
    "wx-clear": `M12 1v3.2M12 19.8V23M1 12h3.2M19.8 12H23M4.2 4.2l2.3 2.3M17.5 17.5l2.3 2.3M4.2 19.8l2.3-2.3M17.5 6.5l2.3-2.3|${dot(12, 12, 5)}`,
    "wx-rain": CLOUD + "M8.7 17.3 7 22M13.2 17.3 11.5 22M17.7 17.3 16 22",
    "wx-storm": `|${CLOUD}M13.8 7.5 7.5 15.7h4.2L9.7 23l7.3-9.3h-4.3l2-6.2z`,
    "wx-fog": "M4.3 12a4.2 4.2 0 0 1 2.3-6.4A5.7 5.7 0 0 1 17.5 7a3.7 3.7 0 0 1 2.2 5M1.5 15.75h15.5M20 15.75h2.5M5 18.75h17.5M1.5 21.75h12.5",
    "wx-snow":
      "M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9 4l3 2.6L15 4M9 20l3-2.6 3 2.6M4 11l3.7-1.4L7 5.6M20 13l-3.7 1.4.7 4M4 13l3.7 1.4-.7 4M20 11l-3.7-1.4.7-4",
    "wx-dust": `M2 8.5h11.5a2.8 2.8 0 1 0-2.6-3.9M2 12.5h16.5a2.9 2.9 0 1 1-2.7 4M4.5 16.5H11|${dot(5, 20.5, 1.2)}${dot(10.5, 20.5, 1.2)}${dot(20, 6.5, 1.2)}`,
    day: "M1.5 20.25h21M12 2.5V6.5M4 7l2.3 2.3M20 7l-2.3 2.3M1.5 15h3M19.5 15h3|M6.3 17.7a5.7 5.7 0 0 1 11.4 0z",
    night: "|M21 14.9A9.5 9.5 0 1 1 9.1 3a7.6 7.6 0 0 0 11.9 11.9z",
    coin: `M9 6.4a6.2 6.2 0 1 1 9.3 7.7${dot(9, 14.5, 6.25)}|M8 11.3h2v6.4H8z`,
    cp: "M4 11.5 12 4.5l8 7M4 19l8-7 8 7",
    star: "|M12 1.8l3.1 6.7 7.3.9-5.4 5 1.4 7.2L12 18l-6.4 3.6L7 14.4l-5.4-5 7.3-.9z",
    capture: "M5.25 22V2.5M1.5 21.75h9|M5.25 3h15.5l-4 4.75 4 4.75H5.25z",
    dig: "M12 12l7-7M16 2.2 21.8 8|M9.3 9.3l5.4 5.4-4.5 4.5c-2.2 2.2-4.8 2.7-7.4 2.1-.6-2.6-.1-5.2 2-7.4z",
    eye: `M1.5 12C4 7.5 7.8 5 12 5s8 2.5 10.5 7C20 16.5 16.2 19 12 19S4 16.5 1.5 12z|${dot(12, 12, 3.2)}`,
    "eye-off": `M7.2 17.7C4.9 16.6 3 14.7 1.5 12 4 7.5 7.8 5 12 5c1.2 0 2.3.2 3.4.6M18.3 7.3c1.6 1.2 3 2.7 4.2 4.7-2.5 4.5-6.3 7-10.5 7-.8 0-1.6-.1-2.3-.3M4 22 20 2`,
    heal: "|M9 2.5h6V9h6.5v6H15v6.5H9V15H2.5V9H9z",
    supply: "M5.25 8.5 9 2.25h7.75a2 2 0 0 1 2 2v17.5H5.25zM8.7 11.7l6.6 6M15.3 11.7l-6.6 6|M11.3 4.7h5v2.2h-5z",
    flag: "M5.25 22V2.5M5.25 4c3.1-1.7 5.7 1.6 8.8.5 2-.7 3.5-1 5.7-1v10c-2.2 0-3.7.3-5.7 1-3.1 1.1-5.7-2.2-8.8-.5",
    lock: "M7.5 11V7.3a4.5 4.5 0 0 1 9 0V11|M4 10.5h16V22H4zM10.9 14v4.5h2.2V14z",
    check: "M3 12.5l6 6L21 5.5",
    cross: "M4.5 4.5l15 15M19.5 4.5l-15 15",
    plus: "M12 3.5v17M3.5 12h17",
    minus: "M3.5 12h17",
    play: "|M6 3v18l15-9z",
    pause: "|M5.5 3.5H10v17H5.5zM14 3.5h4.5v17H14z",
    fast: "|M2 4.5v15l9.5-7.5zM12 4.5v15l10-7.5z",
    skip: "|M3.5 4v16l12-8zM16.5 4H20v16h-3.5z",
    back: "M15.5 4 7.5 12l8 8",
    next: "M8.5 4l8 8-8 8",
    menu: "M3 6h18M3 12h18M3 18h18",
    settings: `|${cog(12, 12, 8, 10.8, 7.8)}${dot(12, 12, 3.6)}`,
    sound: `M16 8.3a5.2 5.2 0 0 1 0 7.4M18.9 5.2a9.6 9.6 0 0 1 0 13.6|${HORN}`,
    mute: `M16 9l6 6M22 9l-6 6|${HORN}`,
    music: `M9 17.5V6M20 15.5V4|M8.1 4.5 20.9 2v4L8.1 8.5z${dot(6.3, 18, 2.7)}${dot(17.3, 16, 2.7)}`,
    help: `${dot(12, 12, 9.5)}M9 9.5a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4|M10.8 16h2.4v2.3h-2.4z`,
    link: "M10 14a4.3 4.3 0 0 0 6.1 0l3.4-3.4a4.3 4.3 0 0 0-6.1-6.1L12 5.9M14 10a4.3 4.3 0 0 0-6.1 0l-3.4 3.4a4.3 4.3 0 0 0 6.1 6.1l1.4-1.4",
    copy: "M8.25 8.25h13.5v13.5H8.25zM15.75 8.25v-6H2.25v13.5h6",
    share: "M12 16V3M6.8 8.2 12 3l5.2 5.2M3.75 12.5v8.5h16.5v-8.5",
    trophy: "M6.5 5H3c0 4 1.5 6 4.5 6.5M17.5 5H21c0 4-1.5 6-4.5 6.5|M6 2.5h12v7a6 6 0 0 1-4.7 5.8V18H17v3.5H7V18h3.7v-2.7A6 6 0 0 1 6 9.5z",
    skull: `|M12 2c-5.5 0-9 3.7-9 8.3 0 3 1.4 5.3 3.5 6.6V22h11v-5.1c2.1-1.3 3.5-3.6 3.5-6.6C21 5.7 17.5 2 12 2z${dot(8.5, 11, 2.2)}${dot(15.5, 11, 2.2)}M12 13.5l1.5 3h-3zM9.7 19h1.5v3H9.7zM12.8 19h1.5v3h-1.5z`,
    clock: `${dot(12, 12, 9.5)}M12 6v6.2l4.2 2.6`,
    target: `${dot(12, 12, 9.5)}${dot(12, 12, 5.25)}|${dot(12, 12, 1.9)}`,
    anchor: `${dot(12, 4.7, 2.5)}M12 7.2V21M7.5 10.5h9M2.8 17.2l.9-4.2 3.9 1.9M21.2 17.2l-.9-4.2-3.9 1.9M3.7 13.3C4.3 18 7.6 21 12 21s7.7-3 8.3-7.7`,
    boat: "M12 7V2.5M16.5 11.8h5.5|M1 14.5h22L19.5 21H4.5zM6.5 13.5V10h3V6.5h5V10h2.5v3.5z",
    plane: "|M1.5 7.5 3.8 4h2.7l2.7 5.5H16c3 0 5.2 1.2 6.8 3-1.6 1.5-3.8 2.2-6.8 2.2H5.3C3.2 14.7 2 11.5 1.5 7.5zM9.3 13.2h7L10.5 20H7z",
    heli: "M4.5 3.5h18M13.5 3.5V8M8 21h13M11.3 17v4M17.3 17v4|M9.5 8h6.3c3.7 0 6.2 2.5 6.2 5.5 0 2.3-1.7 3.7-4 3.7h-6.7c-2.3 0-3.7-1.6-4-3.9L1.5 12V7.5h1.9l1 2.5 3.2-.2z",
    tank: `|M4.7 14h14.6a3.7 3.7 0 0 1 0 7.4H4.7a3.7 3.7 0 0 1 0-7.4z${dot(5.5, 17.7, 1.3)}${dot(9.8, 17.7, 1.3)}${dot(14.2, 17.7, 1.3)}${dot(18.5, 17.7, 1.3)}M3 13l1.8-3h14.4l1.8 3zM6.5 9.2 8 4.7h7l.5 1.1H23v2.1h-7l.4 1.3z`,
    soldier: "|M4 11.5a8 8 0 0 1 16 0l1.7 1.7H2.3zM7.3 14.5h9.4v.9a4.7 4.7 0 0 1-9.4 0zM2.3 22.5c.5-3 2.7-4.2 5.2-4.5a7 7 0 0 0 9 0c2.5.3 4.7 1.5 5.2 4.5z",
    truck: `|M1 5h12.7v10.5H1zM14.9 8.5H19l4 4v3h-8.1zM16.7 10.2v2.3h3.7l-2.2-2.3z${dot(6, 18.7, 2.5)}${dot(18, 18.7, 2.5)}`,
    sub: "M12.7 7V2.8h3.5|M1 9.5h2l1.5 2.7C5.8 11.7 7.3 11.5 9 11.5V7h6.2l1 4.5c3.3 0 5.6 1.3 6.8 3.5-1.2 3-3.5 4.5-6.8 4.5H8.5c-2.7 0-4.8-1-6-3L1 18z",
    cannon: `${dot(9, 16.5, 4.7)}M9 16.5 1.5 21.5|M4.3 11.5 19.5 3l2 3.6L6.3 15.1z${dot(9, 16.5, 1.5)}`,
    sat: "M7.8 14L13.4 8.4M12.7 13.3L14.6 15.2M20.9 14.8a7 7 0 0 1-6.2 6.3|M6.4 11.2L10.6 7 14.8 11.2 10.6 15.4zM11.7 5.8L13.6 4 17.8 8.2 16 10.1zM14.4 3.1L16.3 1.3 20.5 5.5 18.7 7.4zM3.4 14.2L5.2 12.3 9.5 16.6 7.6 18.4zM0.7 16.9L2.5 15 6.8 19.3 4.9 21.1z",
    map: "M2.25 5.5l6-2.5 7.5 2.5 6-2.5v15.5l-6 2.5-7.5-2.5-6 2.5zM8.25 3v15.5M15.75 5.5V21",
    camera: `M2.5 7h4.8l1.5-3h6.4l1.5 3h4.8v13h-19z${dot(12, 13.3, 3.9)}`,
    rotate: "M20 13.5a8 8 0 1 1-2.7-7.3|M21.5 1.5v7.8h-7.8z",
    zoom: `${dot(10, 10, 7.25)}M15.3 15.3l6.2 6.2M6.5 10h7M10 6.5v7`,
    save: "M3.75 3.75H17l3.25 3.25v13.25H3.75z|M7 3.75h8.5V9H7zM6.5 13h11v7.25h-11z",
    load: "M2.25 20.25V3.75H9.5l2 3h10.25v13.5zM12 17.5V11M8.9 13.6 12 10.5l3.1 3.1",
    book: "M12 6C9.9 4.3 6.3 3.8 2.25 4.3v14.5c4.2-.5 7.6 0 9.75 1.7 2.15-1.7 5.55-2.2 9.75-1.7V4.3C17.7 3.8 14.1 4.3 12 6zM12 6v14.5",
    chat: "M2.25 3.75h19.5v13.5H12.5L7 21.5v-4.25H2.25zM7 8.25h10M7 12.75h6.5",
    log: `M9 5.25h13M9 12h13M9 18.75h13|${dot(4, 5.25, 1.9)}${dot(4, 12, 1.9)}${dot(4, 18.75, 1.9)}`,
    signal: `M12 12v10M8 22h8M8.2 14.5a5.5 5.5 0 0 1 0-7.8M15.8 6.7a5.5 5.5 0 0 1 0 7.8M5 17.7a10 10 0 0 1 0-14.2M19 3.5a10 10 0 0 1 0 14.2|${dot(12, 10.6, 2.2)}`,
    warn: "M12 3 22.5 21h-21z|M10.9 9h2.2v6h-2.2zM10.9 16.5h2.2v2.2h-2.2z",
    drop: "|M12 1.8c4 5 7 8.5 7 12.7a7 7 0 0 1-14 0c0-4.2 3-7.7 7-12.7zM8 14.5a4 4 0 0 0 4 4v-1.8a2.2 2.2 0 0 1-2.2-2.2z",
    crate: "M12 2 21 7v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5v4.5",
  };
  // Ersatz für unbekannte Namen: gültig, aber leer
  const none = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"></svg>`;
  const known = (t, k) => Object.prototype.hasOwnProperty.call(t, k);
  const THICK = ["move", "check", "cross", "back", "next", "cp"]; // wenig Form, mehr Strich
  const BOLD = ["plus", "minus", "menu"]; // nur waagerecht und senkrecht: bei 16 Pixeln genau zwei Pixel stark
  /** Einfarbiges Symbol in der Farbe der umgebenden Schrift */
  function icon(name) {
    if (!known(ICON, name)) return none(24, 24);
    const [line, area] = ICON[name].split("|");
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" ` +
      `stroke-width="${BOLD.includes(name) ? 3 : THICK.includes(name) ? 2.4 : 1.75}" stroke-linejoin="round">` +
      (line ? `<path d="${line}" stroke="currentColor"/>` : "") +
      (area ? `<path d="${area}" fill="currentColor" fill-rule="evenodd"/>` : "") +
      "</svg>"
    );
  }

  // ---------- Wappen ----------
  const star = (x, y, n, R, r) => {
    let d = "";
    for (let i = 0; i < n * 2; i++) {
      const q = i % 2 ? r : R,
        a = (i * Math.PI) / n;
      d += (i ? "L" : "M") + num([x + q * Math.sin(a), y - q * Math.cos(a)].map((v) => Math.round(v * 100) / 100));
    }
    return d + "z";
  };
  const FLAME = "M24 13.5c1 3.6 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2.5 1.3-3.8 2-5.3.6 1 1 1.6 1.9 2C22 18.5 22.5 16 24 13.5z";
  const CREST = [
    // neutral: Sechseck mit leerem Ring
    [
      ["M24 1.5 43.5 12.75v22.5L24 46.5 4.5 35.25v-22.5z", "#a9a08c"],
      ["M24 6.7 39 15.35v17.3L24 41.3 9 32.65v-17.3z", "#3a3f3e"],
      [dot(24, 24, 8.5) + dot(24, 24, 4.5), "#d8cfb8"],
    ],
    // Meridian League: Kreis, Kompassstern über zwei Wellen
    [
      [dot(24, 24, 21), "#2f83c0"],
      ["M3 25a21 21 0 0 0 42 0z", "#143a56"],
      [star(24, 15.5, 4, 11.5, 3), "#efe5cf"],
      ["M4.2 30.5q3.3-3.8 6.6 0t6.6 0 6.6 0 6.6 0 6.6 0 6.6 0", "#efe5cf", 3.4],
      ["M7.5 38q3.3-3.8 6.6 0t6.6 0 6.6 0 6.6 0 6.6 0", "#efe5cf", 2.8],
      [dot(24, 24, 21), "#efe5cf", 3],
    ],
    // Cinder Pact: Raute, Zahnrad mit Flamme
    [
      ["M24 .5 47.5 24 24 47.5.5 24z", "#efe5cf"],
      ["M24 4.8 43.2 24 24 43.2 4.8 24z", "#c63f2b"],
      [cog(24, 24, 8, 14.5, 11), "#efe5cf"],
      [dot(24, 24, 8.7), "#4a1512"],
      [FLAME, "#f0a03c"],
    ],
  ];
  /** Wappen: 1 Meridian League, 2 Cinder Pact, sonst neutral; Einträge mit drittem Wert sind Linien dieser Breite */
  function emblem(p) {
    const part = ([d, c, w]) => (w ? `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}"/>` : el(d, c));
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><g fill-rule="evenodd">` +
      (CREST[+p] || CREST[0]).map(part).join("") +
      "</g></svg>"
    );
  }

  // ---------- Orden ----------
  const METAL = {
    gold: ["#7a4d18", "#d8a54a", "#f6dc93"],
    silver: ["#4f5a63", "#a9b5ba", "#eef2ee"],
    bronze: ["#5c2f1c", "#b3713f", "#e6b184"],
    iron: ["#1f262c", "#5d6a73", "#a7b2b7"],
  };
  // [Metall, Band, Streifen, Umriss der Scheibe, Zeichen darauf]
  const EYE = "M7.8 27.5c2.2-3.5 5-5.2 8.2-5.2s6 1.7 8.2 5.2c-2.2 3.5-5 5.2-8.2 5.2s-6-1.7-8.2-5.2z",
    BOLT = "M18.2 20l-7.4 8.7h4.3L13.3 35l7.7-9h-4.5z",
    TICK = "M10.7 27l3.8 4 7-8.3-2-1.7-5.2 6.2-1.9-2z",
    ANVIL = "M9.5 23h13.2c0 2.3-1.9 3.7-4.7 4v2.2l2.5 2.8h-9l2.5-2.8V27c-2.5-.3-4.5-1.7-4.5-4z",
    SHIELD = "M16 16.5l10 3.5v6.5c0 6-4 10.2-10 12.5-6-2.3-10-6.5-10-12.5V20z";
  const ORDER = {
    win: ["gold", "#1d4a5f", "#efe5cf", star(16, 27.5, 8, 12, 9), star(16, 27.5, 5, 6.8, 2.9)],
    fast: ["silver", "#2b7a86", "#d8a54a", dot(16, 27.5, 11), BOLT],
    clean: ["silver", "#efe5cf", "#6fb27a", SHIELD, TICK],
    secret: ["bronze", "#4a2530", "#d8a54a", "M16 15.5 28 27.5 16 39.5 4 27.5z", EYE + dot(16, 27.5, 2.6)],
    iron: ["iron", "#8e2a24", "#1b2025", cog(16, 27.5, 10, 12, 9.6), ANVIL],
  };
  const SAME = { gold: "win", silver: "fast", bronze: "secret" }; // Rangfolge im Menü: Auftrag, Tempo, Zusatz
  /** Orden mit Band; on = false: nur der geprägte Umriss */
  function medal(kind, on) {
    const k = SAME[kind] || kind;
    if (!known(ORDER, k)) return none(32, 40);
    const [metal, band, line, disc, mark] = ORDER[k],
      [dark, mid, lite] = METAL[metal],
      id = "m" + ++uid,
      open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 40">`,
      cloth = "M7 .8h18l-4 17.5H11z";
    if (!on)
      return (
        `${open}<g fill="none" stroke="#8c8472" stroke-width="1.1" stroke-linejoin="round">` +
        `<path d="${cloth}" stroke-dasharray="2 1.4"/><path d="${disc}" fill="#8c8472" fill-opacity=".16"/>` +
        `<path d="${mark}" stroke-width=".8" opacity=".75"/></g></svg>`
      );
    return (
      `${open}<g stroke="none" fill-rule="evenodd">` +
      // Band mit zwei Streifen und Schatten über der Scheibe
      el(cloth, band) +
      el("M11.5.8h2.3l2.2 17.5h-2.3zM20.5.8h-2.3L16 18.3h2.3z", line) +
      el("M11 18.3 10 14h12l-1 4.3z", "#0a1722", 0.35) +
      // Scheibe: Licht von links oben, Schatten rechts unten
      `<clipPath id="${id}"><path d="${disc}"/></clipPath><g clip-path="url(#${id})">` +
      el("M0 10h32v30H0z", mid) +
      el("M0 10h30L6 40H0z", lite) +
      el("M32 18v22H9z", dark, 0.55) +
      `</g><path d="${disc}" fill="none" stroke="${dark}" stroke-width="1.1" stroke-linejoin="round"/>` +
      `${el(mark, dark)}</g></svg>`
    );
  }

  // ---------- Schriftzug ----------
  // Buchstaben wie mit der Schablone auf den Rumpf gemalt: Höhe 100, gebrochene Ecken, schmale Stege in D, A und R
  const WORD = [
    [54, "M0 0h54v20H38v80H16V20H0z"],
    [22, "M0 0h22v100H0z"],
    [58, "M0 0h27v20h-5v60h5v20H0zM31 0h13l14 14v72L44 100H31V80h2l3-3V23l-3-3h-2z"],
    [45, "M0 0h45v20H22v18h18v18H22v24h23v20H0z"],
    [80, "M0 0h21l6.5 58L34 20h12l6.5 38L59 0h21L68 100H47l-7-42-7 42H12z"],
    [62, "M19 0h10v30l-3.5 42h11L33 30V0h10l19 100H40l-2.3-13H24.3L22 100H0z"],
    [58, "M0 0h27v20h-5v22h5v18h-5v40H0zM31 0h13l13 13v35l-9 9 10 43H36.5L31 73V42h2l3-3V23l-3-3h-2z"],
  ];
  function logo() {
    const id = "w" + ++uid,
      gap = 9,
      W = WORD.reduce((n, l) => n + l[0] + gap, -gap),
      wave = (y) => {
        let d = `M-6 ${y}q8-5 16 0t`;
        for (let x = 10; x < W + 6; x += 16) d += "16 0 ";
        return d;
      };
    let x = 0;
    const glyphs = WORD.map(([w, d]) => {
      const g = `<path transform="translate(${x})" d="${d}"/>`;
      x += w + gap;
      return g;
    }).join("");
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 100" fill="currentColor"><defs>` +
      `<clipPath id="${id}a"><path d="${wave(63.5)}V-9H-6z"/></clipPath>` +
      `<clipPath id="${id}b"><path d="${wave(68.5)}V109H-6z"/></clipPath><g id="${id}">${glyphs}</g></defs>` +
      `<g clip-path="url(#${id}a)"><use href="#${id}"/></g>` +
      `<g clip-path="url(#${id}b)" fill="#3a87a3"><use href="#${id}"/></g></svg>`
    );
  }

  return {
    face,
    emblem,
    medal,
    icon,
    logo,
    FACES: Object.keys(CAST),
    MOODS: ["calm", "grin", "angry", "worried", "grim", "hurt"],
    MEDALS: Object.keys(ORDER),
    ICONS: Object.keys(ICON),
  };
})();
