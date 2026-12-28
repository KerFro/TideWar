// Kamera und Kartenzeichen der 3D-Darstellung: Schwenk, Zoom, Drehung, Blickführung beim Abspielen,
// dazu Bänder für Wege, Bögen für Angriffe, Fadenkreuze und Standringe. Benutzt von view3d.js.
const Stage = (() => {
  const { M4 } = GL,
    { PI, sin, cos, tan, min, max, abs, hypot, exp } = Math,
    clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
    lerp = (a, b, t) => a + (b - a) * t;

  // ---------- Kamera ----------
  const FOV = 0.5,
    A = { x: 10, z: 8, d: 20, yaw: 0, tilt: 0 }, // Ziel
    B = { ...A }, // gerade gezeigt
    box = { x0: 0, z0: 0, x1: 20, z1: 20 },
    pad = { l: 0, t: 0, r: 0, b: 0 }; // von der Oberfläche verdeckte Ränder in CSS-Punkten
  let glide = null, // laufende Kamerafahrt
    W = 1,
    H = 1,
    cam = null,
    far = 40,
    free = false, // Spieler hat während des Abspielens selbst geschwenkt
    slack = 0, // So viele Bildpunkte darf es rechts über den Kartenrand hinausgehen
    shake = 0,
    time = 0,
    film = null, // freie Kamera der Filmszenen, siehe film()
    snap = false; // Schnitt: Das nächste Bild gleitet nicht aus dem vorigen
  const lens = { focus: 8, dof: 0, blur: 0, lens: 0, cut: false }; // Objektiv der freien Kamera, so wie es gerade steht
  const wide = () => (W / H < 1.25 ? Math.pow(1.25 / (W / H), 0.62) : 1),
    near = 3.4;
  /** Neigung: ganz nah fast auf Augenhöhe der Fahrzeuge, dann Modellbau, aus der Höhe steil auf die Karte. */
  const pitch = (d, t) => clamp(0.7 + clamp((d - 7) / 30, 0, 1) * 0.36 - clamp((7 - d) / 3.6, 0, 1) * 0.26 + t, 0.34, 1.32);
  /** Halbe Breite und Tiefe des Bodens, den das Bild beim Abstand d frei von der Oberfläche zeigt (gerader Blick). */
  const span = (d) => {
    const t = tan(FOV / 2) * d * wide();
    return [(t * max(60, W - pad.l - pad.r)) / H, (t * max(60, H - pad.t - pad.b)) / H / sin(pitch(d, 0))];
  };
  /** Hält den Blickpunkt so, dass der Kartenrand am Bildrand bleibt; je Himmelsrichtung nach Blickwinkel verschieden. */
  const hold = () => {
    A.d = clamp(A.d, near, far);
    const d = A.d * wide(),
      side = 0.3 * d * min(1, W / H / 1.6),
      m = (dx, dz) => {
        const away = -dx * sin(A.yaw) - dz * cos(A.yaw),
          right = dx * cos(A.yaw) - dz * sin(A.yaw);
        return abs(right) * side + (away > 0 ? away * 0.26 : -away * 0.19) * d - 0.9;
      },
      // Passt die Karte in dieser Richtung ganz ins Bild, liegt sie darin mittig. k: wie weit die Richtung zum Betrachter weist;
      // die nahe Hälfte wirkt größer, dafür rückt der Blickpunkt zu ihm hin
      c = cos(pitch(A.d, A.tilt)) / d,
      mid = (a, b, k) => (a + b) / 2 + k * ((b - a) / 2) ** 2 * c,
      fitIn = (v, a, b, l, r, k, more = 0) => (b - a <= l + r ? clamp(v, mid(a, b, k), mid(a, b, k) + more) : clamp(v, a + l, b - r + more));
    A.x = fitIn(A.x, box.x0, box.x1, m(-1, 0), m(1, 0), sin(A.yaw), (slack * 2 * tan(FOV / 2) * d) / H);
    A.z = fitIn(A.z, box.z0, box.z1, m(0, -1), m(0, 1), cos(A.yaw));
    A.yaw = A.yaw - 2 * PI * Math.round(A.yaw / (2 * PI));
    A.tilt = clamp(A.tilt, -0.3, 0.3);
  };
  function bounds(w, h) {
    Object.assign(box, { x0: -0.9, z0: -1, x1: Hex.X * (w + 0.5) - 0.8, z1: 1.5 * (h - 1) + 1 });
    fit();
  }
  /** Größter Abstand: Die ganze Karte passt ins Bild, auch mit ihrer nahen Kante, die am breitesten wirkt. */
  function fit() {
    const t = 2 * tan(FOV / 2),
      w = box.x1 - box.x0,
      h = box.z1 - box.z0;
    far = clamp(max((w * H) / W / t + h * 0.25, (h * 1.05) / t) / wide(), 16, 130);
  }
  function size(w, h) {
    W = w;
    H = h;
    if (box.x1 > box.x0) fit();
  }
  /** Fährt zu einem Weltort. o: { ms, d, yaw, tilt }; ohne ms gleitet sie weich hinterher, ms = 0 springt. Eine laufende
      Fahrt ist damit zu Ende, auch für den, der auf sie wartet. */
  function go(x, z, o = {}) {
    const g = { x: x ?? A.x, z: z ?? A.z, d: o.d ?? A.d, yaw: o.yaw ?? A.yaw, tilt: o.tilt ?? A.tilt },
      ms = o.ms && Tween.calm() ? 0 : o.ms,
      s = { ...B };
    Object.assign(A, g);
    hold();
    if (glide) glide.ok();
    glide = null;
    if (ms === 0) Object.assign(B, A);
    if (!ms) return Promise.resolve();
    if (abs(A.yaw - s.yaw) > PI) s.yaw += A.yaw > s.yaw ? 2 * PI : -2 * PI;
    return new Promise((ok) => (glide = { s, e: { ...A }, t: 0, ms, ok }));
  }
  /** Fährt zur Übersicht. Ist das Bild schmal, bleibt in der Höhe viel frei: Von weiter oben gesehen, füllt die Karte mehr davon. */
  const all = (ms) => go((box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, { d: far, yaw: 0, tilt: W / H < 1.25 ? 0.2 : 0, ms });
  /** Vergisst eine laufende Fahrt samt ihrem Versprechen (siehe Tween.drop). */
  const drop = () => void (glide = null);
  const stop = () => {
    if (glide) {
      Object.assign(A, B);
      glide.ok();
      glide = null;
    }
  };
  /** Kamera weiterführen; dt in echter Zeit. pace: So viel schneller laufen Fahrten (Abspieltempo). */
  function step(dt, tremble, pace = 1) {
    time += dt;
    if (glide) {
      glide.t += dt * 1000 * pace;
      const k = min(1, glide.t / glide.ms),
        e = k * k * k * (k * (k * 6 - 15) + 10);
      for (const n in B) B[n] = lerp(glide.s[n], glide.e[n], e);
      // Bei weiten Fahrten unterwegs etwas Höhe gewinnen
      B.d += sin(k * PI) * min(6, hypot(glide.e.x - glide.s.x, glide.e.z - glide.s.z) * 0.12);
      if (k >= 1) {
        const g = glide;
        glide = null;
        g.ok();
      }
    } else {
      const k = 1 - exp(-dt * 11);
      let y = A.yaw - B.yaw;
      if (abs(y) > PI) B.yaw += y > 0 ? 2 * PI : -2 * PI;
      for (const n in B) B[n] += (A[n] - B[n]) * k;
    }
    shake = max(shake * exp(-dt * 5), tremble || 0);
    if (film) pull(dt);
    build();
  }
  /** Zieht die Schärfe nach. Gerechnet wird im Kehrwert der Entfernung: So fühlt sich der Weg nah und fern gleich schnell an. */
  function pull(dt) {
    const { eye: e, at: a, focus: p = a } = film,
      d = [a[0] - e[0], a[1] - e[1], a[2] - e[2]],
      f = max(0.5, p.length ? ((p[0] - e[0]) * d[0] + (p[1] - e[1]) * d[1] + (p[2] - e[2]) * d[2]) / (hypot(...d) || 1) : p),
      k = snap ? 1 : 1 - exp(-dt * 6.5);
    lens.focus = 1 / lerp(1 / lens.focus, 1 / f, k);
    lens.dof = lerp(lens.dof, film.dof ?? min(0.3, 0.55 / f), k);
    // Verschluss wie im Kino: halbe Öffnung bei 24 Bildern je Sekunde, egal wie schnell das Spiel läuft
    lens.blur = (film.blur ?? 1) * 0.5 * min(4, 1 / 24 / max(dt, 0.004));
    lens.lens = film.lens ?? 0.5;
    lens.cut = snap;
    snap = false;
  }
  const tremor = () => (Tween.calm() || (typeof Save != "undefined" && !Save.get("shake")) ? 0 : shake);
  function build() {
    if (film) return still();
    const d = B.d * wide(),
      p = pitch(B.d, B.tilt),
      s = tremor(),
      jx = s * 0.22 * (sin(time * 61) + sin(time * 37 + 1)),
      jy = s * 0.18 * (sin(time * 53 + 2) + sin(time * 71)),
      at = [B.x + jx, 0.25, B.z + jy],
      eye = [at[0] + sin(B.yaw) * cos(p) * d, at[1] + sin(p) * d, at[2] + cos(B.yaw) * cos(p) * d];
    if (B.d < 9) {
      // Dicht am Boden weicht sie Bergen nach oben aus, ohne Knick
      const g = Terrain.h(eye[0], eye[2]) + 0.75 - eye[1];
      eye[1] += g > 0.5 ? g : g > -0.5 ? (g + 0.5) ** 2 / 2 : 0;
    }
    cam = GL.look(eye, at, FOV, W / H, max(0.4, d * 0.08), d * 3 + 60);
    cam.eye = eye;
    cam.at = at;
    clear();
    cam.pitch = p;
    cam.dist = d;
    return cam;
  }
  /** Rückt die Bildmitte in den freien Teil neben der Oberfläche, zum Anteil k. */
  function clear(k = 1) {
    const ox = (k * (pad.l - pad.r)) / W,
      oy = (k * (pad.b - pad.t)) / H;
    if (!ox && !oy) return;
    cam.P[8] -= ox;
    cam.P[9] -= oy;
    cam.vp = M4.mul(cam.P, cam.V);
    cam.ivp = M4.inv(cam.vp);
    cam.iP = M4.inv(cam.P);
  }
  /** Bild der freien Kamera; sie wackelt leicht, wie aus der Hand geführt (hand: 0 Stativ … 1). */
  function still() {
    const { eye: e, at: a, fov = 0.62, roll = 0, hand = 1, map = 0 } = film,
      s = tremor(),
      h = Tween.calm() ? 0 : hand * 0.012 + s * 0.12,
      j = [
        (sin(time * 1.7) * 0.7 + sin(time * 0.83 + 1) * 0.5) * h + sin(time * 57) * s * 0.05,
        (cos(time * 1.3) * 0.7 + sin(time * 2.9 + 4) * 0.25) * h + sin(time * 63 + 1) * s * 0.05,
        (sin(time * 1.1 + 2) * 0.7 + sin(time * 2.3) * 0.3) * h,
      ],
      tip = roll + (Tween.calm() ? 0 : sin(time * 0.9 + 3) * 0.004 * hand + sin(time * 49) * s * 0.02);
    cam = GL.look([e[0] + j[0], e[1] + j[1], e[2] + j[2]], [a[0] - j[1], a[1] + j[2], a[2] + j[0]], fov * (W < H ? 1.35 - 0.35 * map : 1), W / H, 0.06, film.open ? 420 : 160);
    clear(map);
    if (tip) {
      const c = cos(tip),
        n = sin(tip);
      cam.V = M4.mul(new Float32Array([c, n, 0, 0, -n, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), cam.V);
      cam.vp = M4.mul(cam.P, cam.V);
      cam.ivp = M4.inv(cam.vp);
    }
    cam.eye = e;
    cam.at = a;
    cam.dist = hypot(e[0] - a[0], e[1] - a[1], e[2] - a[2]);
    cam.pitch = Math.atan2(e[1] - a[1], hypot(e[0] - a[0], e[2] - a[2]));
    return cam;
  }
  /** Weltpunkt -> [x, y, Bildpunkte je Einheit] in CSS-Punkten oder null, wenn er hinter der Kamera liegt. */
  function toScreen(x, y, z) {
    if (!cam) return null;
    const p = GL.project(cam, x, y, z);
    return p[2] > 0.1 ? [p[0] * W, p[1] * H, H / 2 / tan(FOV / 2) / p[2]] : null;
  }
  /** Schnitt des Sehstrahls mit dem Gelände: [x, z] oder null. */
  function toGround(px, py, h = () => 0.2) {
    if (!cam) return null;
    const { o, d } = GL.ray(cam, px / W, py / H);
    if (d[1] > -0.03) return null;
    let y = 0.2,
      x = 0,
      z = 0;
    // Von oben her annähern: höchste Berge zuerst, dann schrittweise auf die Oberfläche
    let t = (1.9 - o[1]) / d[1];
    const end = (-0.4 - o[1]) / d[1],
      n = 14,
      s = (end - t) / n;
    for (let i = 0; i <= n; i++, t += s) {
      x = o[0] + d[0] * t;
      z = o[2] + d[2] * t;
      y = o[1] + d[1] * t;
      if (y <= h(x, z)) break;
    }
    for (let i = 0; i < 4; i++) {
      const u = (h(x, z) - o[1]) / d[1];
      t = (t + u) / 2;
      x = o[0] + d[0] * t;
      z = o[2] + d[2] * t;
    }
    return [x, z];
  }
  /** Verschiebt um Bildpunkte (Ziehen mit Maus oder Finger). */
  function pan(dx, dy) {
    stop();
    free = true;
    const [x, z] = slide(dx, dy);
    A.x += x;
    A.z += z;
    hold();
    B.x = A.x;
    B.z = A.z;
  }
  /** Weg am Boden, der das Bild um dx, dy Punkte verschiebt. */
  function slide(dx, dy) {
    const k = (2 * tan(FOV / 2) * B.d * wide()) / H,
      c = cos(B.yaw),
      s = sin(B.yaw),
      a = -dx * k,
      b = (-dy * k) / max(0.5, sin(cam ? cam.pitch : 0.9));
    return [a * c + b * s, -a * s + b * c];
  }
  /** Wie pan, aber als ruhige Fahrt. */
  function shift(dx, dy, ms) {
    const [x, z] = slide(dx, dy);
    return go(A.x + x, A.z + z, { ms });
  }
  /** Zoomt um den Bildpunkt (px, py). f > 1 = näher. */
  function zoom(f, px, py) {
    stop();
    free = true;
    const d0 = A.d;
    A.d = clamp(A.d / f, near, far);
    if (px != null && cam) {
      const g = toGround(px, py);
      if (g) {
        const k = 1 - A.d / d0;
        A.x += (g[0] - B.x) * k;
        A.z += (g[1] - B.z) * k;
      }
    }
    hold();
  }
  /** Bringt Punkte [[x, z], …] ins ruhige Bildfeld. Liefert sofort, wenn sie schon darin liegen. */
  function focus(P, o = {}) {
    if ((free && !o.force) || !P.length || !cam) return Promise.resolve();
    const l = pad.l + W * 0.13,
      r = W - pad.r - W * 0.13,
      t = pad.t + H * 0.17,
      b = H - pad.b - H * 0.2,
      inside = P.every(([x, z]) => {
        const s = toScreen(x, 0.3, z);
        return s && s[0] > l && s[0] < r && s[1] > t && s[1] < b;
      });
    if (inside && !(o.d && B.d > o.d * 1.25)) return Promise.resolve();
    let x0 = 1e9,
      x1 = -1e9,
      z0 = 1e9,
      z1 = -1e9;
    for (const [x, z] of P) {
      x0 = min(x0, x);
      x1 = max(x1, x);
      z0 = min(z0, z);
      z1 = max(z1, z);
    }
    const need = (max(((x1 - x0 + 3) / (W / H)) * 1.35, (z1 - z0 + 3) * 1.25) / 2 / tan(FOV / 2)) / wide(),
      d = clamp(max(need, min(o.d || A.d, A.d)), near, min(far, 28)),
      x = (x0 + x1) / 2,
      z = (z0 + z1) / 2,
      way = hypot(x - B.x, z - B.z) + abs(d - B.d) * 0.4;
    return go(x, z, { d, ms: o.ms || clamp(220 + way * 26, 260, 850) });
  }
  const state = () => ({ ...A }),
    restore = (s, ms) => s && go(s.x, s.z, { ...s, ms });
  /** Ecken des sichtbaren Ausschnitts auf Meereshöhe, für die Übersichtskarte. */
  const rect = () =>
    [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => {
      const { o, d } = GL.ray(cam, u, v),
        t = d[1] < -0.02 ? -o[1] / d[1] : 200;
      return [clamp(o[0] + d[0] * t, box.x0, box.x1), clamp(o[2] + d[2] * t, box.z0, box.z1)];
    });

  // ---------- Bänder und Zeichen ----------
  // Ecke: Ort 3, Richtung 3, (Länge, Seite, Art, Breite) 4, Farbe 4
  const N = 14,
    KIND = { way: 0, arc: 1, aim: 2, goal: 3, ring1: 4, ring2: 5, ring0: 6, pulse: 7, plumb: 8 };
  const prog = GL.prog(
    "marks",
    `layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aD; layout(location = 2) in vec4 aQ; layout(location = 3) in vec4 aC;
    out vec2 q; out vec4 c; out vec3 p; flat out float kd, snow;
    void main() {
      p = aP; kd = aQ.z; snow = aQ.w; q = aQ.xy; c = aC;
      if (kd == 1. || kd == 8.) { p += normalize(cross(aD, eye.xyz - aP)) * aQ.y * aQ.w; snow = kd < 2. ? grid.w : 0.; }
      gl_Position = VP * vec4(p, 1.);
      gl_Position.z -= .0006 * gl_Position.w;
    }`,
    `in vec2 q; in vec4 c; in vec3 p; flat in float kd, snow; out vec4 o;
    void main() {
      // Licht auf dem Boden: feine helle Linie, dazu ein weicher Schein. glow ist der Anteil, der den Boden aufhellt statt
      // ihn zu verdecken; hot macht die Linie in der Mitte fast weiß.
      float lum = max(.42, dot(skyC.rgb + sunC.rgb * .35, vec3(.42))), a = 0., r = length(q), rim = 0., glow = 0., hot = 0., gain = 1.35, sn = min(snow * 4., 1.);
      vec3 k = c.rgb;
      if (kd < .5) { // Weg: zwei feine Kanten, dazwischen wandern Winkel
        float y = abs(q.y), f = fwidth(q.y), s = fract(q.x * 2.2 - eye.w * .8 + y * .30), w = smoothstep(0., .08, s) * smoothstep(.50, .42, s) * smoothstep(.72, .60, y);
        float l = smoothstep(.10 + f, .04, abs(y - .84));
        a = max(l, max(w, .16 * (1. - sn) * smoothstep(.9, .7, y)));
        hot = .25 * w;
        rim = .55 * smoothstep(1., .82, y);
      } else if (kd < 1.5) { // Angriff: Leuchtspuren fliegen den Bogen entlang, vorn hell, hinten verglühend
        float s = fract(q.x * 1.3 - eye.w * 1.5), w = pow(s, 2.2) * smoothstep(1., .94, s), y = abs(q.y);
        a = max(smoothstep(.55, .25, y) * mix(.34, 1., w), .30 * smoothstep(1., .2, y));
        glow = .8 * w * (1. - sn); hot = .8 * w * smoothstep(.5, .0, y);
        rim = .55 * sn * smoothstep(1., .6, y);
      } else if (kd < 2.5) { // Fadenkreuz
        float f = fwidth(r), an = atan(q.y, q.x) / PI * 2. + eye.w * .12, g = smoothstep(.045 + f, .03, abs(r - .76)) * smoothstep(.13, .15 + f, abs(fract(an) - .5));
        float t = smoothstep(.030 + f, .018, min(abs(q.x), abs(q.y))) * smoothstep(.46, .50, r) * smoothstep(1., .96, r), in_ = step(r, .76) * pow(smoothstep(.2, .76, r), 3.) * .30;
        a = max(max(g, t), in_);
        glow = in_; hot = .1 * max(g, t);
        rim = .6 * max(smoothstep(.16, .05, abs(r - .76)), smoothstep(.085, .03, min(abs(q.x), abs(q.y))) * smoothstep(.40, .48, r) * smoothstep(1., .96, r));
      } else if (kd < 3.5) { // Ziel eines Zugs
        float f = fwidth(r), p = fract(eye.w * .55), w = smoothstep(.09, .0, abs(r - .30 - p * .62)) * (1. - p);
        a = max(max(smoothstep(.055 + f, .04, abs(r - .66)), smoothstep(.22 + f, .20, r)), w * .5);
        hot = .3; glow = .3;
        rim = .6 * max(smoothstep(.22, .06, abs(r - .66)), smoothstep(.36, .20, r));
      } else if (kd < 6.5) { // Standring: Kreis (Meridian), Raute (Cinder), Quadrat (neutral)
        vec2 b = abs(q);
        float e = kd < 4.5 ? r : kd < 5.5 ? (b.x + b.y) * .91 : max(b.x, b.y) * 1.14, w = fwidth(e), d = abs(e - .90), h = clamp(w * .8, .007, .018) * (1. + .5 * snow);
        float l = smoothstep(h + w, h, d), in_ = step(e, .90) * pow(smoothstep(.40, .90, e), 4.) * .24, out_ = step(.90, e) * exp(-(e - .90) * 40.) * .20;
        // Kerben an den sechs Kanten des Feldes, bei der Raute verstärkte Ecken
        float an = atan(q.y, q.x), t = kd < 4.5 ? smoothstep(.10, .06, abs(fract(an * 3. / PI + .5) - .5)) : kd < 5.5 ? smoothstep(.72, .80, max(b.x, b.y)) : smoothstep(.62, .80, min(b.x, b.y) * 1.14);
        l = max(l, t * smoothstep(h * 1.5 + .016 + w, h * 1.5 + .016, abs(e - .880)));
        // Nachts steht jeder in einem Lichtkreis: Sonst wäre das Innere dunkler als der helle Rand und verschluckte die Leute darin.
        // Wo schon Laternen brennen, braucht es ihn nicht
        float lamps = 0.;
        for (int i = 0; i < int(wea.w); i++) { vec3 d = lp[i].xyz - p; float at = max(0., 1. - dot(d, d) / (lp[i].w * lp[i].w)); lamps += dot(lc[i].rgb, vec3(.33)) * at * at; }
        float pool = sunC.w * .22 * smoothstep(.94, .20, e) / (1. + 3. * lamps), lit = step(max(l, in_), pool);
        k = mix(k, vec3(.72, .80, 1.) * max(k.r, max(k.g, k.b)), .5 * lit);
        in_ = max(in_, pool);
        a = max(l, max(in_, out_));
        // Ein Lichtschein läuft langsam um
        hot = l * .5 * pow(.5 + .5 * cos(an - eye.w * .7 + c.r * 3.), 10.);
        glow = max(max(in_, out_), .85 * lit);
        gain = .92;
        rim = .80 * smoothstep(h * 4. + w * 1.5, h, d);
        glow *= 1. - sn * max(l, rim); hot *= 1. - .6 * sn;
      } else if (kd > 7.5) { // Lot vom Flugzeug auf sein Feld
        a = smoothstep(1., .35, abs(q.y)) * smoothstep(.42, .5, abs(fract(q.x * 5.) - .5) + .18);
      } else { // ohne Befehl: umlaufende Teilstriche
        float an = atan(q.y, q.x) / (2. * PI), w = fwidth(r), h = clamp(w, .008, .02), s = abs(fract(an * 3. + eye.w * .10) - .5), t = smoothstep(.34, .37, s);
        a = smoothstep(h + w, h, abs(r - .95)) * t;
        gain = 1.05;
        rim = .5 * smoothstep(h * 3. + w, h, abs(r - .95)) * smoothstep(.31, .37, s);
      }
      // rim: feiner dunkler Saum, damit helle Zeichen auch auf Sand stehen. Schnee ist so hell, dass schon ein Zehntel davon jede
      // Farbe ausbleicht: Dort deckt der Saum und trägt die Farbe des Zeichens, Schwarz sähe nur grau aus
      rim = min(1., rim * (1. + sn));
      float t = a + rim * (1. - a);
      k = (mix(k, vec3(max(k.r, max(k.g, k.b))) * 1.25, min(hot, 1.) * .75) * a + ink(c.rgb, 1.) * .7 * sn * rim * (1. - a)) / max(t, 1e-3);
      a = t * min(1., c.a * mix(1., 1.6, sn));
      if (a < .004) discard;
      o = vec4(haze(k * lum * gain, p) * a, a * (1. - min(glow, .85)));
    }`,
  );
  /** Puffer für Zeichen; einmal für Befehle (selten neu), einmal für Standringe (jedes Bild). */
  function sheet() {
    const S = { n: 0, a: new Float32Array(4096 * N), dirty: true };
    let vao = null,
      vb = null,
      cap = 0;
    GL.keep(() => {
      vao = null;
      S.dirty = true;
    });
    const put = (x, y, z, dx, dy, dz, u, v, kd, w, c, al) => {
      if ((S.n + 1) * N > S.a.length) {
        const b = new Float32Array(S.a.length * 2);
        b.set(S.a);
        S.a = b;
      }
      const a = S.a,
        i = S.n++ * N;
      a[i] = x;
      a[i + 1] = y;
      a[i + 2] = z;
      a[i + 3] = dx;
      a[i + 4] = dy;
      a[i + 5] = dz;
      a[i + 6] = u;
      a[i + 7] = v;
      a[i + 8] = kd;
      a[i + 9] = w;
      a[i + 10] = c[0];
      a[i + 11] = c[1];
      a[i + 12] = c[2];
      a[i + 13] = al;
      S.dirty = true;
    };
    S.clear = () => {
      S.n = 0;
      S.dirty = true;
    };
    /** Band entlang L = [[x, y, z, Länge, snow], …]; am Boden liegend (way) oder zur Kamera gedreht (arc). */
    S.band = (L, w, c, a, kd) => {
      let p = null;
      L.forEach((q, i) => {
        const m = L[max(0, i - 1)],
          n = L[min(L.length - 1, i + 1)],
          d = [n[0] - m[0], n[1] - m[1], n[2] - m[2]],
          l = hypot(d[0], d[2]) || 1,
          sx = kd ? 0 : (-d[2] / l) * w,
          sz = kd ? 0 : (d[0] / l) * w,
          f = a * min(1, i / 2) * (kd ? min(1, (L.length - 1 - i) / 2 + 0.2) : 1);
        if (p) {
          const o = p;
          for (const [e, s] of [[o, -1], [o, 1], [{ q, d, sx, sz, f }, -1], [{ q, d, sx, sz, f }, -1], [o, 1], [{ q, d, sx, sz, f }, 1]])
            put(e.q[0] + e.sx * s, e.q[1], e.q[2] + e.sz * s, ...e.d, e.q[3], s, kd, kd ? w : e.q[4] || 0, c, e.f);
        }
        p = { q, d, sx, sz, f };
      });
    };
    /** Zeichen auf dem Boden, folgt dem Gelände: h(x, z) = Höhe. snow 0..1: liegt auf Schnee. */
    S.disc = (x, z, r, h, c, a, kd, n = 4, snow = 0) => {
      const at = (i, j) => {
          const u = (i / n) * 2 - 1,
            v = (j / n) * 2 - 1;
          return [x + u * r, h(x + u * r, z + v * r), z + v * r, u, v];
        },
        g = [];
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) g.push(at(i, j));
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const k = j * (n + 1) + i;
          for (const q of [g[k], g[k + n + 1], g[k + 1], g[k + 1], g[k + n + 1], g[k + n + 2]]) put(q[0], q[1], q[2], 0, 1, 0, q[3], q[4], kd, snow, c, a);
        }
    };
    S.draw = () => {
      if (!S.n) return;
      const gl = GL.gl;
      if (!vao) {
        vao = gl.createVertexArray();
        vb = gl.createBuffer();
        cap = 0;
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        [[3, 0], [3, 12], [4, 24], [4, 40]].forEach(([n, o], i) => {
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, n, gl.FLOAT, false, N * 4, o);
        });
        S.dirty = true;
      }
      gl.bindVertexArray(vao);
      if (S.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        if (S.n * N > cap) {
          cap = S.a.length;
          gl.bufferData(gl.ARRAY_BUFFER, S.a, gl.DYNAMIC_DRAW);
        } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, S.a, 0, S.n * N);
        S.dirty = false;
      }
      prog.use();
      gl.disable(gl.CULL_FACE);
      gl.drawArrays(gl.TRIANGLES, 0, S.n);
      gl.enable(gl.CULL_FACE);
    };
    return S;
  }
  /** Bogen von a nach b ([x, y, z]) mit Scheitelhöhe up. */
  const arc = (a, b, up, n = 22) => {
    const L = [];
    let len = 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        q = [lerp(a[0], b[0], t), lerp(a[1], b[1], t) + 4 * up * t * (1 - t), lerp(a[2], b[2], t)],
        p = L[i - 1];
      if (p) len += hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      L.push([...q, len]);
    }
    return L;
  };

  return {
    KIND,
    box,
    pad,
    bounds,
    size,
    go,
    stop,
    step,
    toScreen,
    toGround,
    pan,
    shift,
    slack: (px) => (slack = px),
    zoom,
    turn: (a) => {
      stop();
      A.yaw += a;
      hold();
    },
    tilt: (t) => {
      stop();
      A.tilt += t;
      hold();
    },
    focus,
    span,
    drop,
    all,
    state,
    restore,
    rect,
    sheet,
    arc,
    jolt: (k) => (shake = max(shake, k)),
    /** Fährt die Kamera gerade? */
    get busy() {
      return !!glide;
    },
    /** Freie Kamera setzen oder mit null zur Karte zurück. { eye, at, fov } · open 0..1: Ringsum liegt statt des Kartentischs
        offene See unter freiem Himmel · focus: was scharf ist, Ort [x, y, z] oder Entfernung (sonst at) · dof 0..1 Unschärfe
        davor und dahinter · blur Faktor der Bewegungsunschärfe · lens Farbsäume und Lichtreflexe · roll Neigung ·
        hand 0 Stativ … 1 aus der Hand · map 0..1: wie weit der Ausschnitt schon der der Karte ist (Bildmitte neben der
        Oberfläche, hochkant ohne Weitung); bei 1 geht der Wechsel zur Kartenkamera ohne Ruck.
        cut: harter Schnitt, das Objektiv springt mit. */
    film(o, cut) {
      if (cut || !film || !o) snap = true;
      film = o;
    },
    get lens() {
      return lens;
    },
    /** Die Kartenkamera, auch wenn gerade eine freie Kamera läuft (Ziel der Rückfahrt). */
    map() {
      const f = film,
        c = cam;
      film = null;
      const m = build();
      film = f;
      cam = c;
      return m;
    },
    get filming() {
      return !!film;
    },
    get open() {
      return (film && film.open) || 0;
    },
    get cam() {
      return cam || build();
    },
    get now() {
      return B;
    },
    get far() {
      return far;
    },
    get free() {
      return free;
    },
    set free(v) {
      free = v;
    },
  };
})();
