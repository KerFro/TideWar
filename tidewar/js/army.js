// Einheiten als bewegte Figuren: Modelle stapelweise zeichnen, fahren, zielen, feuern, fallen.
// Kennt weder Hexfelder noch Spielregeln; view3d.js, cinema.js und film.js stellen die Figuren auf und führen Regie.
//
//   const f = Army.figure("K", 1, x, z, yaw)   Figur anlegen; Felder unten in figure()
//   Army.step(f, dt)                           Uhr der Figur: Zielen, Rückstoß, Schaukeln, Einblenden
//   Army.clear() · Army.put(f) · Army.draw()   je Bild: leeren, alle Figuren einreihen, in cast und solid zeichnen
//   Army.turn(f, yaw) drive(f, Punkte) fire(f, g, o) die(f)   Versprechen, laufen über Tween
//                                              die(f) ist früh fertig; Gefallene und Wrack bleiben, bis f.gone gesetzt ist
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
      sprung: P.some((p) => p.mv == "hull"),
      limbs: P.some((p) => p.bone),
      pivot: [0, 0, 0],
      raise: P.findIndex((p) => p.elev), // Rohr, das sich aufrichtet
      hinge: [0, 0, 0],
    };
    // Drehpunkte von Turm und Rohr im Modell, für die Lage der Mündungen
    for (const [k, o] of [[q.turret, q.pivot], [q.raise, q.hinge]])
      for (let i = k; i >= 0; i = up(i)) if (P[i].at && !q.many[i]) for (let n = 0; n < 3; n++) o[n] += P[i].at[n];
    kinds.set(k, q);
    return q;
  }
  let made = 0; // Feinheit, in der die Modelle hier gebaut sind
  /** Nach einem Wechsel der Güte entstehen die Modelle neu, in deren Feinheit. Nur rufen, wenn keine Figur mehr an den alten hängt. */
  function renew() {
    if (made && made != Shape.fine) {
      const old = new Set();
      for (const q of kinds.values())
        for (const b of q.b.concat(q.g || [])) if (b) old.add(b.m), b.free();
      for (const m of old) m.free(), meshes.delete(m.s);
      kinds.clear();
    }
    made = Shape.fine;
  }
  /** Alle Modelle vorab bauen, damit im Spiel nichts stockt. tick(Anteil), mit Pausen dazwischen. */
  async function warm(tick) {
    const l = [...Object.keys(UN), "B2"];
    renew();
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
        elev: 0, // Rohr über seiner Ruhelage
        elevTo: 0,
        rec: 0, // Rückstoß
        jaw: 0,
        kick: [0, 0, 0, 0], // Stoß auf den Aufbau: Nick- und Rollwinkel mit Geschwindigkeit
        push: 0, // Anfahren (+) und Bremsen (−) drücken den gefederten Aufbau
        steer: 0, // Einschlag der Vorderräder
        was: [yaw, 0], // Kurs und Weg im Bild davor
        from: yaw + PI, // Flugrichtung des letzten Treffers: dorthin fällt, wer getroffen ist
        go: 0, // zurückgelegter Weg
        fast: 0, // Fahrt 0..1
        busy: 0, // läuft gerade eine Bewegung?
        dead: 0,
        stun: 0,
        alert: 0, // so lange bleiben Leute im Anschlag und Rohre gerichtet (s)
        duck: 0, // Leute zucken zusammen 0..1
        ground: 0, // aufgelaufen
        hp: 1, // Anteil
        men: null,
        wreck: null, // ausgebrannt, siehe burn()
        rush: 0, // Gefallene und Wrack schnell wegräumen: Jemand fährt darüber
        ...o,
      };
    if (q.m.squad)
      f.men = q.m.squad.map(([a, b, idle = "guard", act = "aim"], i) => {
        const l = idle.split(" ");
        return { x: a, z: b, i, fall: 0, down: 0, yaw: (rnd() - 0.5) * 0.5, ph: rnd() * 6.28, late: 0, ms: 0.5, lie: 0, sink: 0, dir: 0, limp: 0, y: 0, rec: 0, idle: l, act, P: STANCE[l[0]].slice() };
      });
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
    f.fl *= exp(-dt * (f.dead ? 110 : 38)); // nach 90 ms ist das Aufleuchten vorbei, auch in der Zeitlupe beim Untergang
    f.rec *= exp(-dt * 6.5);
    f.jaw *= exp(-dt * 4);
    if (!f.busy) f.fast *= exp(-dt * 5);
    const a = ang(f.aimTo - f.aim);
    f.aim += clamp(a, -dt * 4.2, dt * 4.2) * (abs(a) < 0.25 ? 0.6 : 1);
    f.alert = max(0, f.alert - dt);
    f.elev += f.alert > 0 ? clamp(f.elevTo - f.elev, -dt * 6, dt * 6) : clamp(-f.elev, -dt * 0.9, dt * 0.9);
    // gedämpfte Feder: Aufbau federt nach Schuss und Treffer nach
    const K = f.kick,
      go = f.q.sprung && !f.dead ? f.fast : 0; // unterwegs rüttelt der Boden an der Federung
    for (let i = 0; i < 4; i += 2) {
      const n = max(1, Math.ceil(dt / 0.012)),
        h = dt / n,
        p = i ? go * 1.5 * sin(f.go * 17 + 2) : go * 2.4 * (sin(f.go * 21) + sin(f.go * 34 + 1)) + f.push;
      for (let j = 0; j < min(n, 12); j++) {
        K[i + 1] += (-170 * K[i] - 15 * K[i + 1] + p) * h;
        K[i] += K[i + 1] * h;
      }
    }
    if (dt > 0) {
      // Einschlag aus Drehung und Weg; wer auf der Stelle dreht, schlägt voll ein
      const w = ang(f.yaw - f.was[0]),
        v = f.go - f.was[1],
        to = f.busy == 2 && abs(w) > 1e-5 ? clamp(Math.atan2(w * 0.7, abs(v) + 1e-4), -0.5, 0.5) : 0;
      f.steer += (to - f.steer) * min(1, dt * 10);
      f.was[0] = f.yaw;
      f.was[1] = f.go;
    }
    if (f.men) {
      f.duck *= exp(-dt * 2.6);
      for (const m of f.men) {
        topple(f, m, f.rush ? dt * 5 : dt);
        stand(f, m, dt);
      }
    }
    if (f.wreck) burn(f, dt);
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

  // ---------- Leute ----------
  // Ein Mann ist ein Gerippe aus starren Gliedern (models.js, Feld bone). Seine Haltung sind 32 Zahlen, zwischen denen weich
  // überblendet wird; Arme und Beine ergeben sich daraus über je zwei Gelenke.
  const THIGH = 0.079,
    SHIN = 0.0765,
    ANKLE = 0.0165,
    UPPER = 0.051,
    FORE = 0.0555;
  /**
   * Haltung: Becken [x, y] · Rumpf [Neigung, Drehung nach rechts, Kippen] · Fuß links, rechts [x, über dem Boden, z, Spitze nach unten]
   * Waffe im Rumpf [x, y, z, Drehung, Neigung, Rolle] · Kopf [Drehung, nach unten, Kippen] · Knie [links, rechts]: −1 = am Boden
   * freie Hände links, rechts [x, y, z] im Rumpf; fehlen sie, halten sie die Waffe
   */
  const pose = (hip, torso, l, r, gun, head = [0, 0, 0], knee = [0.2, 0.2], a, b) =>
    Float32Array.of(...hip, ...torso, ...l, ...r, ...gun, ...head, ...knee, ...(a || [0.05, 0.03, -0.03]), a ? 1 : 0, ...(b || [0.04, 0.03, 0.03]), b ? 1 : 0);
  const STANCE = {
    ready: pose([0, 0.166], [0.06, 0.14, 0], [0.018, 0, -0.028, 0], [-0.016, 0, 0.029, 0], [0.036, 0.038, 0.026, -0.75, -0.42, 0], [-0.05, 0.04, 0]),
    guard: pose([0, 0.168], [0.02, 0.1, 0], [0.008, 0, -0.026, 0], [-0.01, 0, 0.03, 0], [0.038, 0.036, 0.024, -0.72, 0.5, 0], [0.06, 0, 0]),
    back: pose([0, 0.167], [0.03, 0.55, 0], [0.016, 0, -0.027, 0], [-0.014, 0, 0.03, 0], [0.036, 0.038, 0.026, -0.72, -0.3, 0], [0.8, 0, 0]),
    lean: pose([-0.004, 0.166], [0.1, -0.1, 0.05], [0.02, 0, -0.03, 0], [-0.012, 0, 0.026, 0], [0.056, -0.094, 0.046, 0, 1.62, 0], [0.15, -0.02, -0.04], [0.2, 0.2], [0.012, 0.006, -0.05], [0.048, 0.026, 0.046]),
    aim: pose([-0.002, 0.16], [0.16, 0.48, 0], [0.05, 0, -0.026, 0], [-0.046, 0, 0.032, 0.3], [0.055, 0.1, 0.017, -0.48, 0.16, 0], [-0.48, 0.18, 0.18]),
    kneel: pose([-0.016, 0.1], [0.1, 0.12, 0], [0.066, 0, -0.026, 0], [-0.084, 0, 0.022, 1.05], [0.044, 0.044, 0.022, -0.66, 0.05, 0], [-0.05, 0, 0], [0.5, -1]),
    kaim: pose([-0.018, 0.097], [0.13, 0.45, 0], [0.066, 0, -0.026, 0], [-0.084, 0, 0.024, 1.05], [0.055, 0.1, 0.017, -0.45, 0.13, 0], [-0.45, 0.18, 0.18], [0.5, -1]),
    port: pose([0.006, 0.162], [0.3, 0.05, 0], [0.018, 0, -0.018, 0], [-0.016, 0, 0.018, 0], [0.042, 0.04, 0.022, -0.8, 0.42, 0], [0, -0.22, 0]),
    // Truppführer: Fernglas an den Augen, dann vor der Brust, der Arm weist voraus
    scan: pose([0, 0.168], [-0.03, 0, 0], [0.006, 0, -0.031, 0], [-0.008, 0, 0.032, 0], [0.027, 0.1285, 0, 0, 0, 0], [0, 0, 0], [0.2, 0.2], [0.039, 0.1225, -0.0165], [0.039, 0.1225, 0.0165]),
    point: pose([0.003, 0.167], [0.05, -0.2, 0], [0.024, 0, -0.027, 0], [-0.014, 0, 0.029, 0], [0.0295, 0.066, 0, 0, -1.4, 0], [0.2, 0, 0], [0.2, 0.2], [0.034, 0.05, -0.012], [0.1, 0.1, 0.045]),
    // Rohr auf der Schulter
    carry: pose([0, 0.167], [0.05, 0.05, 0], [0.012, 0, -0.027, 0], [-0.012, 0, 0.029, 0], [0.03, 0.0885, 0.04, 0, 0.16, 0], [-0.1, 0.02, -0.06], [0.2, 0.2], [0.014, 0.0, -0.05]),
    kcarry: pose([-0.016, 0.1], [0.1, 0.05, 0], [0.066, 0, -0.026, 0], [-0.084, 0, 0.022, 1.05], [0.03, 0.0885, 0.04, 0, 0.16, 0], [-0.15, 0.02, -0.06], [0.5, -1], [0.058, 0.0, -0.034]),
    launch: pose([0, 0.16], [0.08, 0.3, 0], [0.05, 0, -0.026, 0], [-0.044, 0, 0.032, 0.2], [0.034, 0.0885, 0.036, -0.3, 0.12, 0], [-0.3, 0.05, 0.05]),
    klaunch: pose([-0.018, 0.098], [0.08, 0.3, 0], [0.066, 0, -0.026, 0], [-0.084, 0, 0.024, 1.05], [0.034, 0.0885, 0.036, -0.3, 0.12, 0], [-0.3, 0.05, 0.05], [0.5, -1]),
    // Pioniere: Spürgerät schwenken, Werkzeug tragen
    sweep: pose([0, 0.164], [0.16, 0, 0], [0.028, 0, -0.027, 0], [-0.018, 0, 0.028, 0], [0.034, 0.012, 0.03, -0.1, -0.5, 0], [0, 0.32, 0]),
    trail: pose([0.004, 0.163], [0.24, 0, 0], [0.018, 0, -0.018, 0], [-0.016, 0, 0.018, 0], [0.03, 0.022, 0.036, -0.35, 0.3, 0], [0, -0.18, 0]),
    tote: pose([0, 0.168], [0.02, 0, 0], [0.012, 0, -0.026, 0], [-0.01, 0, 0.028, 0], [0.04, 0.04, 0.02, -0.6, 0, 0], [0, 0, 0], [0.2, 0.2], [0.002, -0.013, -0.0535], [0.054, 0.066, 0.0385]),
    fallen: pose([0, 0.165], [0.05, 0.25, 0.1], [0.026, 0, -0.045, 0.5], [-0.012, 0, 0.034, 0.7], [-0.01, 0.03, 0.085, 0, 1.25, 1.5], [0.5, 0.15, 0.1], [0.4, 0.1], [0.006, 0.075, -0.115], [0.016, 0.145, 0.075]),
  };
  /** Führt einen Mann an seine Haltung heran und stellt ihn auf den Boden unter seinen Füßen. */
  function stand(f, m, dt) {
    const l = m.idle,
      n = f.dead || m.down ? "fallen" : f.fast > 0.12 ? (m.act && l[0] == "tote" ? "tote" : f.q.m.men.run) : f.alert > 0 ? m.act : l[Math.floor((f.t + m.ph * 9) / (6 + m.ph)) % l.length],
      T = STANCE[n],
      P = m.P,
      k = 1 - exp(-dt * (n == "fallen" ? 9 : f.fast > 0.12 || f.alert > 0 ? 15 : 4.5));
    for (let i = 0; i < P.length; i++) P[i] += (T[i] - P[i]) * k;
    if (n == "fallen") P[13] = 0.042 * cos(m.dir - f.yaw - m.yaw); // die Waffe liegt am Boden, je nach Fall vor oder hinter dem Rücken
    m.at = n;
    m.rec *= exp(-dt * 11);
    const c = cos(f.yaw),
      s = sin(f.yaw),
      h = clamp(f.w.h(f.x + m.x * c - m.z * s, f.z + m.x * s + m.z * c) - f.w.h(f.x, f.z), -0.1, 0.1);
    m.y += (h - m.y) * min(1, dt * 12);
  }
  /** Knochen mit Gelenk bei (x, y, z); u zeigt zurück zum Körper, p ungefähr nach vorn. */
  function bone(o, x, y, z, ux, uy, uz, px, py, pz) {
    let l = 1 / (hypot(ux, uy, uz) || 1);
    ux *= l;
    uy *= l;
    uz *= l;
    const c = px * ux + py * uy + pz * uz;
    px -= ux * c;
    py -= uy * c;
    pz -= uz * c;
    l = 1 / (hypot(px, py, pz) || 1);
    px *= l;
    py *= l;
    pz *= l;
    o[0] = px;
    o[1] = py;
    o[2] = pz;
    o[4] = ux;
    o[5] = uy;
    o[6] = uz;
    o[8] = py * uz - pz * uy;
    o[9] = pz * ux - px * uz;
    o[10] = px * uy - py * ux;
    o[12] = x;
    o[13] = y;
    o[14] = z;
    o[3] = o[7] = o[11] = 0;
    o[15] = 1;
  }
  const LA = new Float32Array(16),
    LB = new Float32Array(16),
    GRIP = [-0.003, -0.01, 0], // rechte Hand am Griff der Waffe
    // Glieder in Weltlage: Rumpf, Kopf, dann je links und rechts Oberschenkel, Unterschenkel, Fuß, Oberarm, Unterarm; zuletzt die Waffe
    BONE = { torso: 0, head: 1, thigh: 2, shin: 4, foot: 6, arm: 8, fore: 10, gun: 12 },
    B = [];
  /** Zwei Knochen der Längen a, b von x nach y (im Raum von R), Knick in Richtung p; e = −1: Vorderseite liegt innen am Knick. */
  function joint(R, i, x0, x1, x2, y0, y1, y2, a, b, p0, p1, p2, e) {
    let d0 = y0 - x0,
      d1 = y1 - x1,
      d2 = y2 - x2,
      L = hypot(d0, d1, d2) || 1e-6;
    d0 /= L;
    d1 /= L;
    d2 /= L;
    L = min(L, (a + b) * 0.998);
    const x = (a * a - b * b + L * L) / (2 * L),
      h = Math.sqrt(max(0, a * a - x * x)),
      c = p0 * d0 + p1 * d1 + p2 * d2;
    p0 -= d0 * c;
    p1 -= d1 * c;
    p2 -= d2 * c;
    const l = 1 / (hypot(p0, p1, p2) || 1);
    p0 *= l;
    p1 *= l;
    p2 *= l;
    const k0 = x0 + d0 * x + p0 * h,
      k1 = x1 + d1 * x + p1 * h,
      k2 = x2 + d2 * x + p2 * h;
    bone(LA, x0, x1, x2, x0 - k0, x1 - k1, x2 - k2, p0 * e, p1 * e, p2 * e);
    bone(LB, k0, k1, k2, k0 - x0 - d0 * L, k1 - x1 - d1 * L, k2 - x2 - d2 * L, p0 * e, p1 * e, p2 * e);
    B[i] = M4.mul(R, LA, get());
    B[i + 2] = M4.mul(R, LB, get());
  }
  const ONE = M4.move(0, 0, 0);
  /** Rechnet die Haltung eines Manns in die Lagen seiner Glieder um (B); R = Boden zwischen seinen Füßen. */
  function limbs(R, f, m) {
    const P = m.P,
      up = m.down ? 0 : 1,
      run = up * min(1, f.fast * 1.4),
      t = f.t + m.ph * 7,
      calm = up * (1 - run) * (f.alert > 0 ? 0.15 : 1),
      at = m.at,
      duck = up * f.duck * (0.6 + 0.4 * sin(m.ph * 5)),
      c = f.go * 0.85 + m.ph * 0.16,
      sway = sin(c * 2 * PI),
      // Atmen, Gewicht verlagern, Umsehen
      hy = P[1] - duck * 0.03 - run * 0.006 + run * 0.011 * abs(cos(c * 2 * PI)) + calm * 0.0008 * sin(t * 1.7),
      hz = calm * 0.005 * sin(t * 0.37) + run * 0.004 * sway,
      lean = P[2] + duck * 0.34 + calm * 0.012 * sin(t * 1.7) - m.rec * 0.07 + (f.kick ? f.kick[0] * -0.8 : 0) * up,
      twist = P[3] + run * 0.16 * sway + (at == "scan" ? 0.6 * sin(t * 0.33) : at == "sweep" ? 0.2 * sin(t * 1.5) : calm * 0.07 * sin(t * 0.29));
    // Beine: Stand und Lauf überblendet
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1,
        o = 5 + i * 4;
      let x = P[o],
        y = P[o + 1],
        z = P[o + 2],
        a = P[o + 3];
      if (run > 0.01) {
        const u = c + i * 0.5 - Math.floor(c + i * 0.5),
          g = u < 0.42,
          k = g ? u / 0.42 : (u - 0.42) / 0.58,
          w = k * k * (3 - 2 * k);
        x = lerp(x, g ? lerp(0.07, -0.078, k) : lerp(-0.078, 0.07, w), run);
        y = lerp(y, g ? 0 : 0.062 * sin(PI * k) * (1 - 0.25 * k), run);
        z = lerp(z, s * 0.015, run);
        a = lerp(a, g ? lerp(-0.1, 0.55, k * k) : lerp(1.1, -0.2, w), run);
      }
      const h = ANKLE + y + (a > 0 ? 0.03 * sin(a) : 0.016 * sin(-a)),
        q = twist * 0.4;
      joint(R, 2 + i, P[0] - s * sin(q) * 0.0185, hy, hz + s * cos(q) * 0.0185, x, h, z, THIGH, SHIN, 1, P[22 + i], s * 0.14, 1);
      B[6 + i] = rot(rot(tr(R, x, h, z), 1, -s * 0.16 - q * 0.6), 2, -a);
    }
    const T = rot(rot(rot(tr(R, P[0], hy, hz), 1, -twist), 2, -lean), 0, P[4] + run * 0.05 * sway);
    B[0] = T;
    // Kopf gleicht die Drehung des Rumpfs aus
    const look = P[19] + calm * (at == "scan" ? 0 : 0.42 * sin(t * 0.41) * sin(t * 0.17 + 1)) - run * 0.16 * sway;
    B[1] = rot(rot(rot(tr(T, 0.002, 0.0955, 0), 1, -look), 2, -(P[20] + duck * 0.25)), 0, P[21]);
    // Waffe im Rumpf, dann die Hände an ihre Griffe
    const kick = m.rec * 0.014,
      yaw = P[16] + (at == "sweep" ? 0.5 * sin(t * 1.5) : 0),
      G = rot(rot(rot(tr(ONE, P[13] - kick * cos(P[16]), P[14] + run * 0.003 * sin(c * 4 * PI), P[15] - kick * sin(P[16])), 1, -yaw), 2, P[17] + m.rec * 0.05), 0, P[18]),
      H = f.alert > 0 ? f.q.m.men.hold2 : f.q.m.men.hold;
    B[12] = M4.mul(T, G, get());
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1,
        o = 24 + i * 4,
        g = i ? GRIP : H,
        gx = g[0],
        gy = g[1],
        gz = g[2],
        w = P[o + 3],
        e = i ? 0 : 1,
        swing = run * w * 0.03 * sway * s; // freie Arme schwingen gegen die Beine
      joint(T, 8 + i, 0, 0.0895, s * 0.0405,
        lerp(G[0] * gx + G[4] * gy + G[8] * gz + G[12], P[o] - swing * e, w),
        lerp(G[1] * gx + G[5] * gy + G[9] * gz + G[13], P[o + 1], w),
        lerp(G[2] * gx + G[6] * gy + G[10] * gz + G[14], P[o + 2], w),
        UPPER, FORE, -0.35, -1, s * 0.55, -1);
    }
  }
  /** Reiht die Glieder eines Manns ein. */
  function man(q, b, R, f, m) {
    limbs(R, f, m);
    const P = q.m.parts,
      now = f.alert > 0 && !m.down ? "fight" : "calm";
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (!b[i] || (p.who && !p.who.includes(m.i)) || (p.when && p.when != now)) continue;
      const k = BONE[p.bone];
      b[i].put(B[k], col, X);
      if (k > 1 && k < 12) b[i].put(B[k + 1], col, X);
    }
  }
  /** Boden zwischen den Füßen eines Manns. */
  const footing = (f, m, root) => {
    const R = tr(root, m.x, m.y, m.z);
    return rot(m.fall > 0 ? fallen(R, f, m) : R, 1, -m.yaw);
  };
  /** Weltort der Mündung eines Manns. */
  function tip(f, m) {
    limbs(footing(f, m, poseOf(f)), f, m);
    const M = B[12],
      [x, y, z] = f.q.m.men.tip;
    return [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
  }

  // ---------- Gefallene und Wracks ----------
  const LIE = 1.6, // so lange bleibt liegen, wer gefallen ist (s)
    BURN = 2.6, // so lange steht das eigene Wrack, bevor es die Bodenspur von fx.js ablöst
    lying = new Set(),
    /** Fester Zufall 0..1 je Figur und Nummer: Jeder Untergang läuft bei jeder Wiederholung gleich ab. */
    luck = (f, i) => {
      const v = sin(f.ph * 91.7 + i * 37.31) * 43758.5;
      return v - Math.floor(v);
    };
  /** Wer heranfährt, räumt Gefallene und Wracks beiseite. */
  const sweep = (x, z) => {
    for (const f of lying) if (hypot(f.x - x, f.z - z) < 0.85) f.rush = 1;
  };
  const gone = (f) => {
    f.gone = 1;
    lying.delete(f);
  };
  /** Ein Mann fällt: kurz zögern, stürzen, liegen bleiben, einsinken. Ist er wieder wohlauf, geht alles rückwärts. */
  function topple(f, m, dt) {
    if (!m.down) {
      m.lie = 0;
      if (m.sink > 0) m.sink = max(0, m.sink - dt * 3);
      else if (m.fall > 0) m.fall = max(0, m.fall - dt * 2.4);
      return;
    }
    if (m.late > 0) m.late -= dt;
    else if (m.fall < 1) {
      m.fall = min(1, m.fall + dt / m.ms);
      if (m.fall < 1) return;
      const M = poseOf(f),
        x = m.x + cos(m.dir - f.yaw) * 0.2,
        z = m.z + sin(m.dir - f.yaw) * 0.2;
      if (f.alpha > 0.5) Fx.burst("dust", [M[0] * x + M[8] * z + M[12], f.y + 0.02, M[2] * x + M[10] * z + M[14]], { size: 0.22 });
    } else if (m.lie < LIE) m.lie += dt;
    else if (m.sink < 1) m.sink = min(1, m.sink + dt * 1.3);
    else if (f.dead && f.men.every((q) => q.sink >= 1)) gone(f);
  }
  /** Lage eines Fallenden: Um die Füße kippen, geworfene mit einem Satz, wer zusammensackt, knickt erst ein. */
  function fallen(R, f, m) {
    const k = m.fall,
      a = m.limp ? k * k * (3 - 2 * k) : k * k,
      over = k < 1 ? 0 : 0.09 * exp(-m.lie * 9) * abs(cos(m.lie * 21)), // schlägt auf und federt kurz nach
      d = m.dir - f.yaw,
      far = m.limp ? 0.03 : 0.13,
      thick = 0.03 + 0.024 * max(0, -cos(d - m.yaw)); // auf dem Rücken liegt das Gepäck unten
    R = tr(R, cos(d) * far * k, thick * a + (m.limp ? 0 : 0.22 * k * (1 - k)) - 0.16 * m.sink * m.sink, sin(d) * far * k);
    return rot(rot(rot(R, 1, -d), 2, -(1.5 * a - over)), 1, d);
  }
  /** Fahrzeug nach dem Volltreffer: im hellsten Moment des Blitzes schlagartig ausgebrannt, der Turm fliegt davon. */
  function burn(f, dt) {
    const w = f.wreck,
      big = D(f).big,
      id = "wrack" + f.ph;
    w.t += f.rush && w.t > w.at ? dt * 8 : dt;
    if (w.t < w.at) return;
    if (!w.on) {
      w.on = 1;
      f.hurt = 1;
      f.fl = f.aimTo = 0;
      if (f.smoke) Fx.emit("dmg" + f.id, f.smoke == 2 ? "fire" : "smoke", null);
      f.smoke = 0;
    }
    const s = min(1, (w.t - w.at) * 5);
    f.roll = w.roll * s;
    f.pitch = w.pitch * s;
    f.sag = w.sink ? -0.5 * (w.t - w.at) ** 2 : -0.018 * s;
    if (w.fly) {
      // Wurfbahn mit Drehung bis in die Endlage, danach schaukelt der Turm aus
      const q = w.fly,
        k = min(1, (w.t - w.at) / q.ms),
        e = max(0, w.t - w.at - q.ms),
        a = q.turns * k + 0.16 * sin(e * 17) * exp(-e * 6);
      if (k == 1 && !q.hit) {
        q.hit = 1;
        Fx.burst("dust", q.b, { size: 0.55 });
        Fx.burst("debris", q.b, { size: 0.4 });
      }
      q.M = M4.mul(M4.move(lerp(q.a[0], q.b[0], k), lerp(q.a[1], q.b[1], k) + q.up * 4 * k * (1 - k), lerp(q.a[2], q.b[2], k)),
        M4.mul(M4.axis(q.ax, a), q.R));
    }
    if (w.t < BURN + (big ? 1.5 : 0)) return Fx.emit(id, w.t < 1.5 ? "fire" : "smoke", [f.x, f.y + 0.2, f.z], { size: big ? 1.1 : 0.6 });
    if (w.t < 90) {
      // Übergabe an die Bodenspur: erst taucht sie im Wrack auf, dann verschwindet es ohne Übergang
      for (const e of ["fire", "smoke"]) Fx.emit(id, e, null);
      if (!w.sink) Fx.mark("wreck", f.x, f.z, { size: big ? 1.6 : 1, rot: f.yaw });
      w.t = 90;
    } else if (w.t > 90.35) gone(f);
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
  /** Exemplar einer Reihe: Ort, Drehung a um z; turned: um y gewendet, für die linke Fahrzeugseite. */
  const seat = (R, x, y, z, a, turned) => {
    const o = get(),
      c = cos(a),
      s = sin(a),
      e = turned ? -1 : 1;
    for (let n = 0; n < 3; n++) {
      o[n] = (R[n] * c + R[4 + n] * s) * e;
      o[4 + n] = R[4 + n] * c - R[n] * s;
      o[8 + n] = R[8 + n] * e;
      o[12 + n] = R[n] * x + R[4 + n] * y + R[8 + n] * z + R[12 + n];
    }
    o[3] = o[7] = o[11] = 0;
    o[15] = 1;
    return o;
  };
  /** Weg, den Kette oder Rad auf der Seite z gelaufen ist: Beim Drehen laufen die Seiten gegeneinander. */
  const way = (f, z) => f.go - z * (f.yaw || 0);
  function row(b, R, p, f, man) {
    p.at.forEach((c, i) => {
      if (p.mv == "belt") {
        const d = p.to[i],
          w = -way(f, c[2]) / p.sp,
          k = w - Math.floor(w);
        b.put(seat(R, lerp(c[0], d[0], k), lerp(c[1], d[1], k), c[2], lerp(c[4], d[4], k), c[3]), col, X);
      } else if (p.mv == "roll") {
        const a = (c[4] || 0) - way(f, c[2]) / p.sp;
        // Vorderräder schlagen ein: erst um die Hochachse, dann rollen
        b.put(p.steer ? seat(rot(tr(R, c[0], c[1], c[2]), 1, -f.steer), 0, 0, 0, a, c[3]) : seat(R, c[0], c[1], c[2], a, c[3]), col, X);
      }
      else b.put(move(tr(R, c[0], c[1], c[2]), p, f, man), col, X);
    });
  }
  function move(M, p, f, man) {
    switch (p.mv) {
      case "spin":
        return axis(M, p.ax, f.t * (p.sp || 6));
      case "hull":
        // sp: Federweg, bei Rädern kürzer, sonst kämen sie durch die Radkästen
        return f.kick ? rot(rot(M, 2, f.kick[0] * (p.sp || 1)), 0, f.kick[2] * (p.sp || 1)) : M;
      case "aim":
        return rot(M, 1, -f.aim);
      case "recoil":
        if (p.elev) M = rot(M, 2, f.elev);
        // Rohre laufen in ihrer eigenen Richtung zurück, auch steil aufgerichtete
        return p.ax ? tr(M, ...p.ax.map((x) => -x * f.rec * (p.sp || 0.09))) : tr(M, -f.rec * (p.sp || 0.09), 0, 0);
      case "roll":
        return rot(M, 2, -f.go / (p.sp || 0.1));
      case "whip":
        // Antenne: biegt sich im Fahrtwind zurück und schlägt nach, wenn der Aufbau nickt
        return rot(rot(M, 2, f.fast * 0.16 - f.kick[0] * 3.5 + 0.02 * sin(f.t * 2.3 + f.ph)), 0, -f.kick[2] * 3.5 + 0.016 * sin(f.t * 1.7));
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
      if (p.live && f.wreck && f.wreck.on) continue; // Besatzung
      if (q.many[i]) {
        W[i] = R;
        if (b[i]) row(b[i], R, p, f, man);
      } else {
        const M = i == q.turret && f.wreck && f.wreck.fly && f.wreck.fly.M ? f.wreck.fly.M : move(p.at ? tr(R, p.at[0], p.at[1], p.at[2]) : R, p, f, man);
        W[i] = M;
        if (b[i]) b[i].put(M, col, X);
      }
    }
  }
  /** Lage der Figur. Wer eine gefederte Wanne hat (Teil "hull"), nickt nur mit ihr, das Laufwerk bleibt am Boden; Leute wanken einzeln. */
  const poseOf = (f) => (f.q.sprung || f.men ? M4.pose(f.x, f.y + (f.sag || 0), f.z, f.yaw, f.pitch, f.roll, f.s) : M4.pose(f.x, f.y + (f.sag || 0), f.z, f.yaw, f.pitch + f.kick[0], f.roll + f.kick[2], f.s));
  /** Reiht eine Figur für dieses Bild ein. */
  function put(f, b = f.q.b) {
    if (f.alpha <= 0.01 || f.s <= 0.01) return;
    col = team(f.p);
    X.flash = min(1, f.fl);
    X.hurt = f.men ? f.hurt * 0.25 : f.hurt; // Leute verrußen nicht
    X.alpha = f.alpha >= 1 && b == f.q.b ? 2 : f.alpha; // 2: ganz da und eine Figur, siehe fig in skin.js
    X.ph = f.ph;
    X.glow = f.glow;
    const root = poseOf(f);
    if (!f.men) return parts(f.q, b, root, f, null);
    for (const m of f.men) {
      if (m.sink >= 1) continue;
      const R = footing(f, m, root);
      f.q.limbs ? man(f.q, b, R, f, m) : parts(f.q, b, R, f, m);
    }
  }
  const draw = () => {
    for (const q of kinds.values()) for (const b of q.b) b && b.n && b.draw();
  };
  const STILL = { t: 0, aim: 0, elev: 0, rec: 0, go: 0, fast: 0, jaw: 0 };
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
      // glow: steht auf Schnee, dort als dunkle Tinte
      c = mix(c, vT.rgb * mix(vec3(1.15), vT.rgb * 1.2, max(h * .55, f)) * (l * l * 1.5 - .1) * (.5 + vL) * lum, vF.w); a = mix(a, .94, vF.w);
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
    f.alert = 2.4;
    elevate(f, hypot(x - f.x, z - f.z), 0, gun(f.k)[0]);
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
        f.push = o.ms ? 0 : k < 0.18 ? 7 : k > 0.82 ? -7 : 0;
        f.fast = lerp(f.fast, e, 0.3);
        f.x = x;
        f.z = z;
        if (lying.size && !air) sweep(x + cos(f.yaw) * 0.5, z + sin(f.yaw) * 0.5);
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
    f.busy = f.push = 0;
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
  /** Richtet das Rohr auf ein Ziel in der Entfernung d, das um h höher liegt; Steilfeuer wie der Bogen in fx.js. */
  function elevate(f, d, h, w) {
    if (f.q.raise < 0) return;
    const [lo, hi, rest] = f.q.m.parts[f.q.raise].elev;
    f.elevTo = clamp(atan2(w == "shell" ? h + 4 * min(4.6, 0.9 + 0.36 * d) : h, d), lo, hi) - rest;
  }
  /** Weltort eines Modellpunkts, der sich mit Rohr und Turm dreht. */
  function spot(f, [x, y, z], man) {
    const q = f.q;
    if (f.elev && q.raise >= 0) {
      const [px, py] = q.hinge,
        c = cos(f.elev),
        s = sin(f.elev),
        a = x - px,
        b = y - py;
      x = px + a * c - b * s;
      y = py + a * s + b * c;
    }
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
    f.alert = max(f.alert, 2.4);
    elevate(f, hypot(g.x - f.x, g.z - f.z), g.y - f.y - 0.1, w);
    if (abs(f.elevTo - f.elev) < 0.25) f.elev = f.elevTo; // beim ersten Schuss steht das Rohr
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
            const from = o.from || (m && f.q.limbs ? tip(f, m) : spot(f, mz[(j + i) % mz.length], m)),
              to = body(g, i + j);
            f.rec = 1;
            if (m) m.rec = 1;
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
        const d = i >= n ? 1 : 0;
        if (d && !m.down) {
          // Von der Trefferrichtung weg, jeder etwas anders: die einen wirft es um, die anderen sacken zusammen
          m.dir = f.from + (luck(f, i) - 0.5) * 1.5;
          m.limp = luck(f, i + 9) < 0.4 ? 1 : 0;
          m.late = luck(f, i + 17) * 0.3;
          m.ms = m.limp ? 0.55 : 0.34 + 0.12 * luck(f, i + 5);
        }
        m.down = d;
        if (now) m.fall = m.sink = d;
      });
    }
    return k < old;
  }
  /** Treffer: aufblitzen, zurückfedern. dir = Flugrichtung des Geschosses. */
  function jolt(f, k = 0.5, dir = 0) {
    const a = ang(dir - f.yaw);
    f.from = dir;
    f.duck = min(1, f.duck + 0.4 + k * 0.6);
    f.fl = max(f.fl, 0.1 + k * 0.22);
    f.kick[1] += cos(a) * k * 2.2;
    f.kick[3] += sin(a) * k * 2.2;
  }
  /** Untergang. Erfüllt sich, sobald es weitergehen darf; was noch zu sehen ist, räumt step() ab und setzt dann f.gone. */
  async function die(f, o = {}) {
    const d = D(f),
      big = d.big || f.k == "k",
      P = () => [f.x, f.y + (f.q.m.h || 0.5) * 0.35, f.z];
    f.dead = 1;
    f.busy = 2;
    if (d.foot) {
      health(f, 0);
      lying.add(f);
      return Tween.wait(300);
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
    f.kick[1] += 2.5;
    lying.add(f);
    const l = (i) => luck(f, i);
    f.wreck = { t: 0, at: 0.09, on: 0, roll: (l(1) - 0.5) * 0.12, pitch: (l(2) - 0.5) * 0.09, sink: d.mc != "none" && f.w.h(f.x, f.z) < f.w.level - 0.06, fly: null };
    // Der Turm hebt meistens ab, überschlägt sich und landet neben dem Wrack
    if (f.q.turret >= 0 && !big && d.mc != "none" && !f.wreck.sink && l(3) < (d.cl == "p" ? 0.85 : 0.5)) {
      const a = f.from + (l(4) - 0.5) * 1.8,
        w = f.yaw + f.aim,
        r = 0.62 + 0.2 * l(5),
        x = f.x + cos(a) * r,
        z = f.z + sin(a) * r,
        flip = l(6) < 0.6; // kommt auf dem Dach zu liegen
      f.wreck.fly = {
        a: spot(f, f.q.pivot),
        b: [x, f.w.h(x, z) + (flip ? 0.13 : 0.02), z],
        up: 0.45 + 0.5 * l(7),
        ms: 0.62 + 0.2 * l(7),
        ax: [sin(a), 0, -cos(a)],
        turns: (flip ? 3 : 2) * PI + (l(8) - 0.5) * 0.5,
        R: M4.axis([0, 1, 0], -w),
        M: null,
        hit: 0,
      };
    }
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
      len = m.len || 1,
      h = m.h || 0.5,
      // Ein Trupp rückt fürs Bild zusammen; Kettenfahrzeuge füllen ihren Kasten bis in die Ecken aus
      R = f.men ? 0.31 : max(len * 0.47, h * 0.62, 0.36, D(f).mc == "track" ? (len + m.box[1][2] - m.box[0][2]) * 0.322 : 0),
      dist = R / Math.tan(0.21),
      pit = 0.5,
      at = [0, h * 0.42, 0],
      eye = [at[0] + sin(yaw) * cos(pit) * dist, at[1] + sin(pit) * dist, at[2] + cos(yaw) * cos(pit) * dist],
      sea = floats(f);
    f.y = sea ? 0 : 0;
    f.t = 1;
    if (f.men)
      for (const m of f.men) {
        m.x *= 0.62;
        m.z *= 0.62;
      }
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
    renew,
    ang,
  };
})();
