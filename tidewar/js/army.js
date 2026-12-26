// Einheiten als bewegte Figuren: Modelle stapelweise zeichnen, fahren, zielen, feuern, fallen.
// Kennt weder Hexfelder noch Spielregeln; view3d.js, cinema.js und film.js stellen die Figuren auf und führen Regie.
//
//   const f = Army.figure("K", 1, x, z, yaw)   Figur anlegen; Felder unten in figure()
//   Army.step(f, dt)                           Uhr der Figur: Zielen, Rückstoß, Schaukeln, Einblenden
//   Army.clear() · Army.put(f) · Army.draw()   je Bild: leeren, alle Figuren einreihen, in cast und solid zeichnen
//   Army.turn(f, yaw) drive(f, Punkte) fire(f, g, o) die(f)   Versprechen, laufen über Tween
//   Army.icon(k, p, Größe)                     freigestelltes Bild
//
// Welt (Bodenhöhe und Wasserstand) steckt in f.w = { h(x, z), level, swell(x, z) }; Vorgabe ist die Landschaft der Karte.
const Army = (() => {
  const { M4 } = GL,
    { PI, sin, cos, abs, min, max, hypot, atan2, exp } = Math,
    clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
    lerp = (a, b, t) => a + (b - a) * t,
    ang = (a) => a - 2 * PI * Math.round(a / (2 * PI)); // auf -PI … PI
  // Seitenfarben linear: neutral, Meridian, Cinder; zweite Liste für Rot-Grün-Schwäche
  const TEAM = [[0.36, 0.34, 0.29], [0.06, 0.27, 0.58], [0.62, 0.085, 0.045]],
    TEAMB = [[0.36, 0.34, 0.29], [0.05, 0.26, 0.62], [0.78, 0.33, 0.03]],
    team = (p) => (typeof Save != "undefined" && Save.get("cb") ? TEAMB : TEAM)[p] || TEAM[0];
  const world = {
    h: (x, z) => Terrain.h(x, z),
    get level() {
      return Terrain.level;
    },
    // Dünung über dem Pegel; die Darstellung trägt hier dieselbe Funktion ein wie im Wasser-Shader
    swell: null,
  };
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  // ---------- Modelle ----------
  const kinds = new Map(),
    meshes = new WeakMap(),
    mesh = (s) => {
      let m = meshes.get(s);
      if (!m) meshes.set(s, (m = GL.mesh(s)));
      return m;
    };
  const kind = (k) => kinds.get(k) || model(k, Models.unit(k));
  /** Gegenstände aus props.js (Kiste, Fallschirm, Schanzen …) laufen über dieselben Stapel. */
  const thing = (n, biome) => kinds.get("*" + n + biome) || model("*" + n + biome, Props.get(n, biome));
  function model(k, m) {
    const P = m.parts,
      up = (i) => (P[i].par == null || P[i].par < 0 ? -1 : P[i].par);
    const q = {
      k,
      m,
      b: P.map((p) => (p.mesh ? GL.batch(mesh(p.mesh), { max: 8, two: p.two }) : null)),
      g: null, // Stapel für Schemen, erst bei Bedarf
      many: P.map((p) => !!(p.at && p.at.length && p.at[0].length)),
      up: P.map((_, i) => up(i)),
      turret: P.findIndex((p) => p.mv == "aim"),
      pivot: [0, 0, 0],
    };
    // Drehpunkt des Turms im Modell, für die Lage der Mündungen
    for (let i = q.turret; i >= 0; i = up(i)) if (P[i].at && !q.many[i]) for (let n = 0; n < 3; n++) q.pivot[n] += P[i].at[n];
    kinds.set(k, q);
    return q;
  }
  /** Alle Modelle vorab bauen, damit im Spiel nichts stockt. tick(Anteil), mit Pausen dazwischen. */
  async function warm(tick) {
    const l = [...Object.keys(UN), "B2"];
    let t = performance.now();
    for (let i = 0; i < l.length; i++) {
      kind(l[i]);
      tick && tick((i + 1) / l.length);
      // Nur etwa einmal je Bild Luft holen: Jede Pause kostet mindestens 4 ms
      if (performance.now() - t < 14) continue;
      await new Promise((r) => setTimeout(r));
      t = performance.now();
    }
  }

  // ---------- Matrizen aus einem Vorrat, damit je Bild kein Müll entsteht ----------
  const pool = [];
  let pi = 0;
  const get = () => pool[pi++] || (pool[pi - 1] = new Float32Array(16));
  const tr = (m, x, y, z) => {
    const o = get();
    o.set(m);
    o[12] += m[0] * x + m[4] * y + m[8] * z;
    o[13] += m[1] * x + m[5] * y + m[9] * z;
    o[14] += m[2] * x + m[6] * y + m[10] * z;
    return o;
  };
  /** Drehung um eine Hauptachse (0 x, 1 y, 2 z). */
  const rot = (m, ax, a) => {
    const o = get(),
      c = cos(a),
      s = sin(a),
      i = ((ax + 1) % 3) * 4,
      j = ((ax + 2) % 3) * 4;
    o.set(m);
    for (let n = 0; n < 3; n++) {
      o[i + n] = m[i + n] * c + m[j + n] * s;
      o[j + n] = m[j + n] * c - m[i + n] * s;
    }
    return o;
  };
  const axis = (m, a, w) => {
    if (!a || (a[1] == 1 && !a[0] && !a[2])) return rot(m, 1, w);
    if (a[0] == 1 && !a[1] && !a[2]) return rot(m, 0, w);
    if (a[2] == 1 && !a[0] && !a[1]) return rot(m, 2, w);
    return M4.mul(m, M4.axis(a, w), get());
  };
  const sc = (m, x, y, z) => {
    const o = get();
    o.set(m);
    for (let n = 0; n < 3; n++) {
      o[n] *= x;
      o[4 + n] *= y;
      o[8 + n] *= z;
    }
    return o;
  };

  // ---------- Figur ----------
  function figure(k, p, x = 0, z = 0, yaw = 0, o = {}) {
    const q = kind(k),
      ph = rnd() * 6.28,
      f = {
        k,
        p,
        q,
        x,
        z,
        y: 0,
        yaw,
        pitch: 0,
        roll: 0,
        s: 1,
        w: world,
        base: null, // feste Standhöhe (Feldmitte); null = Boden unter der Figur
        lift: 0, // zusätzliche Höhe, z. B. beim Absetzen
        ph,
        t: ph * 3, // eigene Zeit für Rotoren und Schaukeln
        alpha: 1,
        want: 1, // Ziel der Einblendung
        fl: 0, // Aufblitzen bei Treffern
        hurt: 0, // Ruß und Schäden 0..1
        glow: 0,
        aim: 0, // Turm relativ zum Rumpf
        aimTo: 0,
        rec: 0, // Rückstoß
        jaw: 0,
        kick: [0, 0, 0, 0], // Stoß auf den Aufbau: Nick- und Rollwinkel mit Geschwindigkeit
        go: 0, // zurückgelegter Weg
        fast: 0, // Fahrt 0..1
        busy: 0, // läuft gerade eine Bewegung?
        dead: 0,
        stun: 0,
        ground: 0, // aufgelaufen
        hp: 1, // Anteil
        men: null,
        ...o,
      };
    if (q.m.squad)
      f.men = q.m.squad.map(([a, b], i) => ({ x: a, z: b, i, fall: 0, down: 0, yaw: (rnd() - 0.5) * 0.5, ph: rnd() * 6.28 }));
    f.y = rest(f);
    return f;
  }
  const D = (f) => UN[f.k == "B2" ? "B" : f.k];
  const floats = (f) => D(f).sea;
  /** Höhe, auf der die Figur gerade steht, schwimmt oder fliegt. */
  function rest(f) {
    const d = D(f),
      l = f.w.level;
    if (d.fly) {
      const g = max(f.base ?? f.w.h(f.x, f.z), l);
      return g + f.q.m.alt + sin(f.t * 1.3) * 0.035 + f.lift;
    }
    if (d.sea) return (f.ground ? max(l, f.w.h(f.x, f.z) + 0.05) : l) + (f.w.swell ? f.w.swell(f.x, f.z) * (d.big ? 0.5 : 0.85) : 0) + sin(f.t * 1.15) * 0.016 + f.lift;
    if (d.mc == "hover") return max(f.base ?? f.w.h(f.x, f.z), l) + 0.02 + sin(f.t * 2.1) * 0.012 + f.lift;
    if (d.mc == "swim") return max(f.base ?? f.w.h(f.x, f.z), l - 0.13) + f.lift;
    return (f.base ?? f.w.h(f.x, f.z)) + f.lift;
  }
  function step(f, dt) {
    const d = D(f);
    dt = max(0, dt);
    f.t += dt * (f.stun || f.dead ? 0.12 : 1);
    f.alpha += clamp(f.want - f.alpha, -dt * 4, dt * 4);
    f.fl *= exp(-dt * (f.dead ? 22 : 9));
    f.rec *= exp(-dt * 6.5);
    f.jaw *= exp(-dt * 4);
    if (!f.busy) f.fast *= exp(-dt * 5);
    const a = ang(f.aimTo - f.aim);
    f.aim += clamp(a, -dt * 4.2, dt * 4.2) * (abs(a) < 0.25 ? 0.6 : 1);
    // gedämpfte Feder: Aufbau federt nach Schuss und Treffer nach
    const K = f.kick;
    for (const i of [0, 2]) {
      const n = max(1, Math.ceil(dt / 0.012)),
        h = dt / n;
      for (let j = 0; j < min(n, 12); j++) {
        K[i + 1] += (-170 * K[i] - 15 * K[i + 1]) * h;
        K[i] += K[i + 1] * h;
      }
    }
    if (f.men)
      for (const m of f.men) {
        m.fall += clamp((m.down ? 1 : 0) - m.fall, -dt * 2.5, dt * 3.2);
      }
    if (f.busy != 2) f.y = rest(f);
    if (floats(f) && !f.dead) {
      // Auf der Dünung liegen Bug und Heck, Back- und Steuerbord auf verschiedenen Wellen
      const w = !f.ground && f.w.swell,
        e = d.big ? 0.95 : 0.4,
        c = cos(f.yaw) * e,
        n = sin(f.yaw) * e,
        up = w ? (w(f.x + c, f.z + n) - w(f.x - c, f.z - n)) / (2 * e) : 0,
        side = w ? (w(f.x - n * 0.5, f.z + c * 0.5) - w(f.x + n * 0.5, f.z - c * 0.5)) / e : 0;
      f.roll = f.ground ? lerp(f.roll, 0.15 * (f.ph > 3.14 ? 1 : -1), min(1, dt * 2)) : lerp(f.roll, sin(f.t * 0.9) * 0.028 - side, min(1, dt * 4));
      if (!f.busy) f.pitch = lerp(f.pitch, sin(f.t * 0.7 + 1) * 0.014 + up, min(1, dt * 5));
    } else if (d.fly && !f.busy && !f.dead) {
      f.roll = lerp(f.roll, sin(f.t * 0.8) * 0.03, min(1, dt * 4));
      f.pitch = lerp(f.pitch, 0, min(1, dt * 4));
    }
  }

  // ---------- Zeichnen ----------
  const clear = () => {
    for (const q of kinds.values()) {
      for (const b of q.b) b && b.n && b.clear();
      if (q.g) for (const b of q.g) b && b.n && b.clear();
    }
    pi = 0;
  };
  const X = { flash: 0, hurt: 0, alpha: 1, ph: 0, glow: 0 },
    W = [];
  let col = null;
  function move(M, p, f, man) {
    switch (p.mv) {
      case "spin":
        return axis(M, p.ax, f.t * (p.sp || 6));
      case "aim":
        return rot(M, 1, -f.aim);
      case "recoil":
        // Rohre laufen in ihrer eigenen Richtung zurück, auch steil aufgerichtete
        return p.ax ? tr(M, ...p.ax.map((x) => -x * f.rec * (p.sp || 0.09))) : tr(M, -f.rec * (p.sp || 0.09), 0, 0);
      case "roll":
        return rot(M, 2, -f.go / (p.sp || 0.1));
      case "leg":
        return rot(M, 2, sin(f.go * 9 + (p.ph || 0) * PI + (man ? man.ph : 0)) * 0.62 * f.fast);
      case "sway":
        return axis(M, p.ax || [0, 0, 1], sin(f.t * 1.4 + (p.ph || 0)) * (p.sp || 0.1));
      case "wave":
        return rot(tr(M, 0, sin(f.t * 1.7 + (p.ph || 0)) * 0.05, 0), 2, cos(f.t * 1.7 + (p.ph || 0)) * 0.1);
      case "jaw":
        return rot(M, 2, f.jaw * 0.7);
      case "burn": {
        const k = 0.35 + f.fast * 1.1 + 0.12 * sin(f.t * 47);
        return sc(M, k, 0.8 + 0.2 * f.fast, 0.8 + 0.2 * f.fast);
      }
    }
    return M;
  }
  function parts(q, b, root, f, man) {
    const P = q.m.parts;
    for (let i = 0; i < P.length; i++) {
      const p = P[i],
        R = q.up[i] < 0 ? root : W[q.up[i]];
      if (q.many[i]) {
        W[i] = R;
        if (b[i]) for (const c of p.at) b[i].put(move(tr(R, c[0], c[1], c[2]), p, f, man), col, X);
      } else {
        const M = move(p.at ? tr(R, p.at[0], p.at[1], p.at[2]) : R, p, f, man);
        W[i] = M;
        if (b[i]) b[i].put(M, col, X);
      }
    }
  }
  const poseOf = (f) => M4.pose(f.x, f.y, f.z, f.yaw, f.pitch + f.kick[0], f.roll + f.kick[2], f.s);
  /** Reiht eine Figur für dieses Bild ein. */
  function put(f, b = f.q.b) {
    if (f.alpha <= 0.01 || f.s <= 0.01) return;
    col = team(f.p);
    X.flash = min(0.85, f.fl);
    X.hurt = f.hurt;
    X.alpha = f.alpha;
    X.ph = f.ph;
    X.glow = f.glow;
    const root = poseOf(f);
    if (!f.men) return parts(f.q, b, root, f, null);
    const a0 = X.alpha;
    for (const m of f.men) {
      if (m.fall >= 1) continue;
      let R = rot(tr(root, m.x, 0, m.z), 1, -m.yaw);
      if (m.fall > 0) {
        R = rot(R, 2, m.fall * 1.45);
        X.alpha = a0 * (1 - max(0, m.fall - 0.6) / 0.4);
      } else X.alpha = a0;
      parts(f.q, b, R, f, m);
    }
  }
  const draw = () => {
    for (const q of kinds.values()) for (const b of q.b) b && b.n && b.draw();
  };
  const STILL = { t: 0, aim: 0, rec: 0, go: 0, fast: 0, jaw: 0 };
  /** Reiht einen Gegenstand ein: Matrix, Seite, { alpha, flash, t }. */
  function putThing(q, M, p = 0, o = {}) {
    col = team(p);
    X.flash = o.flash || 0;
    X.hurt = 0;
    X.alpha = o.alpha ?? 1;
    X.ph = X.glow = 0;
    STILL.t = o.t ?? GL.time;
    parts(q, q.b, M, STILL, null);
  }

  // ---------- Schemen: geplante Plätze, schraffiert wie auf einer Lagekarte ----------
  const pGhost = GL.prog(
    "ghost",
    `layout(location = 0) in vec3 aP; layout(location = 1) in vec4 aN; layout(location = 2) in vec4 aC;
    layout(location = 3) in vec4 iA; layout(location = 4) in vec4 iB; layout(location = 5) in vec4 iC;
    layout(location = 6) in vec4 iT; layout(location = 7) in vec4 iF;
    out vec3 vP, vN; out vec4 vT; flat out vec4 vF; out float vL;
    void main() {
      vec4 p = vec4(aP, 1.);
      vP = vec3(dot(iA, p), dot(iB, p), dot(iC, p));
      vN = vec3(dot(iA.xyz, aN.xyz), dot(iB.xyz, aN.xyz), dot(iC.xyz, aN.xyz));
      vL = dot(aC.rgb, vec3(.33)); vT = iT; vF = iF;
      gl_Position = VP * vec4(vP, 1.);
    }`,
    `in vec3 vP, vN; in vec4 vT; flat in vec4 vF; in float vL; out vec4 o;
    void main() {
      vec3 n = normalize(vN), v = normalize(eye.xyz - vP);
      float f = pow(max(0., 1. - abs(dot(n, v))), 1.6), l = .55 + .45 * max(0., dot(n, normalize(sun.xyz + vec3(0., .6, 0.)))),
        lum = max(.45, dot(skyC.rgb + sunC.rgb * .35, vec3(.45)));
      vec2 s = gl_FragCoord.xy;
      float h = smoothstep(.30, .42, abs(fract((s.x + s.y) / 9.) - .5));
      vec3 c = mix(vT.rgb * 2.2 + .10, vec3(1., .93, .78), .25 + .5 * f) * l * lum;
      float a = vF.y * mix(.50, .82, max(h * .6, f));
      o = vec4(haze(c, vP) * a, a);
    }`,
  );
  let ghostN = 0;
  function ghost(f) {
    const q = f.q;
    if (!q.g) q.g = q.m.parts.map((p) => (p.mesh ? GL.batch(mesh(p.mesh), { max: 4, two: p.two, cast: false }) : null));
    ghostN++;
    put(f, q.g);
  }
  /** Im Mischdurchlauf aufrufen: erst nur Tiefe, dann Farbe, damit sich Innenflächen nicht überlagern. */
  function ghosts() {
    if (!ghostN) return;
    ghostN = 0;
    const gl = GL.gl;
    gl.colorMask(false, false, false, false);
    gl.depthMask(true);
    for (const q of kinds.values()) if (q.g) for (const b of q.g) b && b.n && b.draw(pGhost);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.depthFunc(gl.LEQUAL);
    for (const q of kinds.values()) if (q.g) for (const b of q.g) b && b.n && b.draw(pGhost);
    gl.depthFunc(gl.LESS);
  }

  // ---------- Bewegung ----------
  // Felder je Sekunde
  const PACE = { foot: 2.4, swim: 2.6, wheel: 5, track: 4, hover: 5.2, sea: 3.6, sub: 3, deep: 2.8, air: 5, none: 1 },
    pace = (f) => (D(f).cl == "j" ? (f.k == "I" ? 10 : 7) : PACE[D(f).mc]) * Hex.X;
  /** Weite Wege werden schneller gefahren, damit niemand auf einen Nachzügler warten muss. */
  const haste = (ms) => (ms < 1200 ? ms : 1200 + (ms - 1200) * 0.4);
  const face = (f, x, z) => atan2(z - f.z, x - f.x);
  /** Dreht den Rumpf. */
  function turn(f, to, ms) {
    const a = f.yaw,
      d = ang(to - a);
    if (abs(d) < 0.02) return Promise.resolve();
    return Tween.run(ms ?? 90 + abs(d) * 130, (k) => (f.yaw = a + d * k), { ease: "io" });
  }
  /** Richtet Turm oder Rumpf auf einen Ort. */
  function aim(f, x, z) {
    const a = ang(face(f, x, z) - f.yaw);
    if (f.q.turret >= 0) {
      f.aimTo = a;
      return Tween.wait(60 + abs(ang(a - f.aim)) * 190);
    }
    return D(f).big || D(f).mc == "none" || floats(f) ? Promise.resolve() : turn(f, f.yaw + a);
  }
  /** Weiche Kurve durch die Punkte [x, z, y]: at(s) → [x, z, y, dx, dz], len. */
  function curve(P) {
    const L = [],
      n = P.length,
      N = 8;
    let len = 0;
    for (let i = 0; i < n - 1; i++) {
      const a = P[max(0, i - 1)],
        b = P[i],
        c = P[i + 1],
        d = P[min(n - 1, i + 2)];
      for (let j = i ? 1 : 0; j <= N; j++) {
        const t = j / N,
          q = [0, 1, 2].map((k) => {
            const p = b[k] ?? 0,
              r = c[k] ?? 0;
            if (k == 2) return lerp(p, r, t * t * (3 - 2 * t));
            const m0 = (r - (i ? a[k] : p)) * (i ? 0.5 : 1),
              m1 = ((i < n - 2 ? d[k] : r) - p) * (i < n - 2 ? 0.5 : 1),
              t2 = t * t,
              t3 = t2 * t;
            return (2 * t3 - 3 * t2 + 1) * p + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * r + (t3 - t2) * m1;
          }),
          z = L[L.length - 1];
        if (z) len += hypot(q[0] - z[0], q[1] - z[1]);
        q.push(len);
        L.push(q);
      }
    }
    const at = (s) => {
      s = clamp(s, 0, len);
      let lo = 0,
        hi = L.length - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        L[m][3] <= s ? (lo = m) : (hi = m);
      }
      const a = L[lo],
        b = L[hi],
        t = b[3] > a[3] ? (s - a[3]) / (b[3] - a[3]) : 0;
      return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), b[0] - a[0], b[1] - a[1]];
    };
    return { at, len };
  }
  /** Trapezförmiger Verlauf: anfahren, gleiten, bremsen. r = Anteil der Rampen. */
  const ramp = (k, r = 0.18) => {
    const v = 1 / (1 - r);
    return k < r ? (v * k * k) / (2 * r) : k > 1 - r ? 1 - (v * (1 - k) * (1 - k)) / (2 * r) : v * (k - r / 2);
  };
  /**
   * Fährt durch die Punkte [x, z, Standhöhe]. o: { from, to: Teilstrecke (lange Schiffe), wait, seen(x, z), step(f, s),
   * ms: feste Dauer bei gleichmäßiger Fahrt, ohne Anfahren und Bremsen (Vorspann) }
   * Staub, Kielwasser und Kettenspuren entstehen unterwegs.
   */
  async function drive(f, pts, o = {}) {
    const d = D(f),
      C = curve(pts),
      s0 = o.from || 0,
      s1 = o.to ?? C.len,
      len = max(0.01, s1 - s0),
      air = d.fly,
      sea = floats(f),
      T = o.ms || haste(max(280, (len / pace(f)) * 1000 + 160)),
      id = "go" + (f.id ?? f.ph);
    if (o.wait) await Tween.wait(o.wait);
    f.busy = 2;
    f.ground = 0;
    const q0 = C.at(s0 + 0.25),
      first = atan2(q0[4], q0[3]),
      off = ang(first - f.yaw);
    if (abs(off) > 0.5 && !air) await turn(f, f.yaw + off, 70 + abs(off) * (d.big ? 260 : 95));
    f.aimTo = 0;
    let last = 0,
      mark = 0,
      yv = 0;
    const y0 = f.y,
      wetAt = (x, z) => f.w.h(x, z) < f.w.level - 0.04;
    await Tween.run(
      T,
      (k) => {
        const s = s0 + (o.ms ? k : ramp(k)) * len,
          [x, z, h, dx, dz] = C.at(s),
          ds = max(0, s - s0 - last),
          to = atan2(dz, dx),
          dy = ang(to - f.yaw),
          e = o.ms ? 1 : min(1, k * 5, (1 - k) * 5);
        last = s - s0;
        f.go += ds;
        f.fast = lerp(f.fast, e, 0.3);
        f.x = x;
        f.z = z;
        f.yaw += dy * min(1, ds * (d.big ? 1.6 : 4.5) + 0.02);
        yv = lerp(yv, dy, 0.25);
        f.base = h;
        const g = f.w.h(x, z);
        if (air || sea || d.mc == "hover" || d.mc == "swim") f.y = lerp(y0, rest(f), min(1, k * 6));
        else {
          // Boden unter dem Fahrzeug, über Brücken und Dämmen die Standhöhe der Felder
          const c = cos(f.yaw) * 0.24,
            n = sin(f.yaw) * 0.24,
            a = max(f.w.h(x + c, z + n), h - 0.12),
            b = max(f.w.h(x - c, z - n), h - 0.12);
          f.y = lerp(y0, max(g, h - 0.1, (a + b) / 2), min(1, k * 8));
          f.pitch = lerp(f.pitch, d.foot ? 0 : clamp(atan2(a - b, 0.48), -0.6, 0.6) * e, 0.35);
        }
        if (air) {
          f.roll = lerp(f.roll, clamp(yv * (d.cl == "j" ? 1.6 : 0.6), -0.9, 0.9), 0.2);
          f.pitch = lerp(f.pitch, d.cl == "j" ? 0 : -0.16 * e, 0.12);
        }
        if (sea) f.pitch = 0.035 * f.fast;
        const vis = !o.seen || o.seen(x, z);
        if (o.seen) f.want = vis ? 1 : 0;
        if (vis) {
          const wet = wetAt(x, z);
          if (air) d.cl == "j" && Fx.emit(id, "contrail", [x - cos(f.yaw) * 0.4, f.y, z - sin(f.yaw) * 0.4], { size: 0.5 });
          else if (sea || wet) Fx.emit(id, "wake", [x, f.w.level, z], { size: d.big ? 1.5 : d.foot ? 0.4 : 0.8, yaw: f.yaw });
          else Fx.emit(id, "dust", [x - cos(f.yaw) * 0.35, f.y, z - sin(f.yaw) * 0.35], { size: d.foot ? 0.35 : 0.8 });
          if (!wet && (d.mc == "track" || d.mc == "wheel") && last - mark > 0.32) {
            mark = last;
            Fx.mark("track", x, z, { rot: f.yaw, size: d.mc == "track" ? 1 : 0.7 });
          }
        } else Fx.emit(id, null);
        o.step && o.step(f, k);
      },
      { ease: "lin" },
    );
    for (const e of ["dust", "wake", "contrail"]) Fx.emit(id, e, null);
    Fx.emit(id, null);
    f.busy = 0;
    if (!floats(f)) f.pitch = 0;
  }

  // ---------- Kampf ----------
  // Waffe je Einheit und Zielklasse: [Fx.shot, Schüsse, Abstand ms]; "_" = alles andere
  const GUN = {
    T: { _: ["mg", 5, 60] },
    m: { _: ["mg", 4, 80] },
    E: { _: ["mg", 4, 70] },
    Z: { _: ["mg", 3, 70], v: ["missile", 1], p: ["missile", 1], h: ["missile", 1] },
    r: { _: ["mg", 5, 60], v: ["rocket", 1], p: ["rocket", 1], s: ["rocket", 1], u: ["grenade", 1], h: ["mg", 5, 60] },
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
  };
  const FLY = { mg: 90, cannon: 130, heavy: 150, flak: 160, missile: 420, rocket: 460, shell: 700, bomb: 520, torpedo: 900, depth: 620, grenade: 520, bite: 420 };
  const gun = (k, cl) => (GUN[k] && (GUN[k][cl] || GUN[k]._)) || ["mg", 3, 60];
  /** Weltort eines Modellpunkts, der sich mit dem Turm dreht. */
  function spot(f, [x, y, z], man) {
    const q = f.q;
    if (q.turret >= 0) {
      const [px, , pz] = q.pivot,
        c = cos(f.aim),
        s = sin(f.aim),
        a = x - px,
        b = z - pz;
      x = px + a * c - b * s;
      z = pz + a * s + b * c;
    }
    if (man) {
      x += man.x;
      z += man.z;
    }
    const M = poseOf(f);
    return [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
  }
  const alive = (f) => (f.men ? f.men.filter((m) => !m.down) : null);
  /** Zufälliger Trefferpunkt an der Figur. */
  function body(f, i = 0) {
    const l = alive(f),
      m = l && l.length ? l[i % l.length] : null;
    if (m) return spot(f, [0, 0.14, 0], m);
    const L = f.q.m.len || 1;
    return [f.x + cos(f.yaw) * (rnd() - 0.5) * L * 0.5 + (rnd() - 0.5) * 0.2, f.y + (f.q.m.h || 0.5) * (0.3 + rnd() * 0.3), f.z + sin(f.yaw) * (rnd() - 0.5) * L * 0.5 + (rnd() - 0.5) * 0.2];
  }
  /**
   * Feuert auf die Figur g. o: { far: Abstand in Feldern, from: Ort statt der Mündung, hit(i) bei jedem Einschlag, miss }
   * Erfüllt sich beim letzten Einschlag.
   */
  function fire(f, g, o = {}) {
    let [w, n = 1, gap = 0] = gun(f.k, D(g).cl);
    // Lange Schiffe schießen nach achtern im Bogen über die eigenen Aufbauten hinweg
    if (w == "heavy" && D(f).big && abs(ang(face(f, g.x, g.z) - f.yaw)) > 1.9) w = "shell";
    const men = alive(f),
      l = men ? men.slice(0, 6) : [null],
      mz = f.q.m.muzzle && f.q.m.muzzle.length ? f.q.m.muzzle : [[0.4, 0.3, 0]],
      ms = (FLY[w] || 200) * (0.55 + 0.45 * max(1, o.far || 1)),
      out = [];
    // Viele Schützen teilen sich die Schüsse, damit es nicht in Lärm ausartet
    const each = men ? max(1, Math.round(n / Math.sqrt(l.length))) : n;
    l.forEach((m, i) => {
      for (let j = 0; j < (gap ? each : 1); j++) {
        const at = (m ? i * 55 + rnd() * 40 : 0) + j * gap * (men ? 1.6 : 1);
        out.push(
          Tween.wait(at).then(() => {
            const from = o.from || spot(f, mz[(j + i) % mz.length], m),
              to = body(g, i + j);
            f.rec = 1;
            if (w == "bite") f.jaw = 1.2;
            if (!men && !D(f).fly && w != "mg") f.kick[1] += w == "heavy" ? 1.5 : 0.9;
            if (!o.from && (j == 0 || w != "mg")) o.sound && o.sound(j);
            return Fx.shot(w, from, to, { ms, n: 1 }).then(() => o.hit && o.hit(out.length ? (i * each + j) / out.length : 1, to));
          }),
        );
      }
    });
    return Promise.all(out);
  }
  /** Neue Lebenspunkte (Anteil 0..1): Figuren fallen oder stehen auf, Ruß wächst. */
  function health(f, k, now) {
    const old = f.hp;
    f.hp = k;
    f.hurt = clamp((0.8 - k) * 1.05, 0, 0.8);
    if (f.men) {
      const n = Math.ceil(k * f.men.length - 1e-6);
      f.men.forEach((m, i) => {
        m.down = i >= n ? 1 : 0;
        if (now) m.fall = m.down;
      });
    }
    return k < old;
  }
  /** Treffer: aufblitzen, zurückfedern. dir = Richtung, aus der es kommt. */
  function jolt(f, k = 0.5, dir = 0) {
    const a = ang(dir - f.yaw);
    f.fl = max(f.fl, 0.1 + k * 0.22);
    f.kick[1] += cos(a) * k * 2.2;
    f.kick[3] += sin(a) * k * 2.2;
  }
  /** Untergang. Erfüllt sich, sobald es weitergehen darf; die Figur ist danach f.gone. */
  async function die(f, o = {}) {
    const d = D(f),
      big = d.big || f.k == "k",
      P = () => [f.x, f.y + (f.q.m.h || 0.5) * 0.35, f.z];
    f.dead = 1;
    f.busy = 2;
    if (d.foot) {
      health(f, 0);
      await Tween.wait(260);
      Tween.run(500, (k) => (f.want = f.alpha = 1 - k)).then(() => (f.gone = 1));
      return;
    }
    if (d.fly) {
      const y0 = f.y,
        r0 = f.roll,
        a = f.yaw,
        x0 = f.x,
        z0 = f.z,
        q = max(f.w.h(f.x + cos(a) * 0.8, f.z + sin(a) * 0.8), f.w.level),
        wet = f.w.h(f.x + cos(a) * 0.8, f.z + sin(a) * 0.8) < f.w.level;
      Fx.burst("blast", P(), { size: 0.7 });
      await Tween.run(
        720,
        (k) => {
          f.y = lerp(y0, q + 0.05, k * k);
          f.roll = r0 + k * k * 4;
          f.pitch = -k * 0.9;
          f.x = x0 + cos(a) * 0.8 * k;
          f.z = z0 + sin(a) * 0.8 * k;
          Fx.emit("fall" + f.ph, "fire", [f.x, f.y, f.z], { size: 0.5 });
        },
        {},
      );
      Fx.emit("fall" + f.ph, "fire", null);
      Fx.emit("fall" + f.ph, null);
      if (wet) Fx.burst("splash", [f.x, f.w.level, f.z], { size: 1.3 });
      else {
        Fx.burst("blast", [f.x, f.y, f.z], { size: 1 });
        Fx.mark("scorch", f.x, f.z, { size: 0.8 });
      }
      f.gone = 1;
      return;
    }
    if (floats(f)) {
      Fx.burst(big ? "big" : "blast", P(), { size: big ? 1.4 : 0.9 });
      if (big) Tween.wait(260).then(() => Fx.burst("blast", [f.x + cos(f.yaw) * 0.7, f.y + 0.3, f.z + sin(f.yaw) * 0.7], { size: 1 }));
      const y0 = f.y,
        r0 = f.roll,
        sd = f.ph > 3.14 ? 1 : -1,
        dn = (f.q.m.h || 0.8) + 0.5;
      Fx.emit("sink" + f.ph, "foam", [f.x, f.w.level, f.z], { size: big ? 1.6 : 0.9 });
      Tween.run(big ? 3200 : 1700, (k) => {
        f.y = y0 - dn * k * k;
        f.roll = r0 + sd * 0.75 * k;
        f.pitch = 0.3 * k * k;
        if (k > 0.8) f.want = f.alpha = (1 - k) * 5;
      }).then(() => {
        Fx.emit("sink" + f.ph, "foam", null);
        Fx.emit("sink" + f.ph, null);
        f.gone = 1;
      });
      await Tween.wait(big ? 1100 : 650);
      return;
    }
    Fx.burst(big ? "big" : "blast", P(), { size: big ? 1.5 : 1 });
    f.hurt = 1;
    f.kick[1] += 2.5;
    Fx.mark("wreck", f.x, f.z, { size: big ? 1.6 : 1, rot: f.yaw });
    Tween.run(420, (k) => (f.want = f.alpha = 1 - k), { wait: 60 }).then(() => (f.gone = 1));
    await Tween.wait(big ? 700 : 300);
  }

  // ---------- Bilder für die Oberfläche ----------
  const icons = new Map();
  function icon(k, p = 1, size = 128, o = {}) {
    const id = [k, p, size, o.yaw || 0, typeof Save != "undefined" && Save.get("cb")].join();
    if (icons.has(id)) return icons.get(id);
    const f = figure(k, p, 0, 0, 0, { w: { h: () => 0, level: 0 } }),
      m = f.q.m,
      yaw = 2.35 + (o.yaw || 0),
      len = m.men || m.squad ? 1.05 : m.len || 1,
      h = m.h || 0.5,
      R = max(len * 0.47, h * 0.62, 0.36) * (m.squad ? 1.02 : 1),
      dist = R / Math.tan(0.21),
      pit = 0.5,
      at = [0, h * 0.42, 0],
      eye = [at[0] + sin(yaw) * cos(pit) * dist, at[1] + sin(pit) * dist, at[2] + cos(yaw) * cos(pit) * dist],
      sea = floats(f);
    f.y = sea ? 0 : 0;
    f.t = 1;
    clear();
    put(f);
    const c = GL.snap(size, size, {
      cam: GL.look(eye, at, 0.46, 1, 0.1, 60),
      env: { ...GL.day(2.4, "clear"), map: [1, 1, 2, 2], grid: 0, over: 0, noFow: 1, water: -9, cloud: 0, dens: 0, vig: 0, exp: 1.12, sun: [0.25, 0.75, 0.62] },
      top: h + 0.4,
      bot: -0.5,
      cast: draw,
      solid: draw,
    });
    clear();
    if (!GL.lost) icons.set(id, c); // ohne Grafikkarte bleibt das Bild leer: beim nächsten Mal neu
    return c;
  }

  return {
    TEAM,
    team,
    world,
    kind,
    thing,
    putThing,
    warm,
    figure,
    rest,
    step,
    clear,
    put,
    draw,
    ghost,
    ghosts,
    face,
    turn,
    aim,
    curve,
    drive,
    gun,
    spot,
    body,
    fire,
    health,
    jolt,
    die,
    icon,
    forget: () => icons.clear(),
    ang,
  };
})();
