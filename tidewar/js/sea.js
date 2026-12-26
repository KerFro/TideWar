// Wasser: Seegang (je Bild auf der Grafikkarte summiert), Fläche im Kartenblock, offene See bis zum Horizont und die
// Seitenwände des Blocks. Gezeichnet wird in terrain.js; das ruft je Bild frame(). Beschreibung: docs/ARCHITEKTUR.md, Abschnitt 13.
const Sea = (() => {
  const { GRID, COAST, COMMON } = Ground;
  const { sin, cos, sqrt, exp, log, max, min, PI } = Math,
    TAU = PI * 2;

  // ---------- Seegang ----------
  // Drei kachelbare Bilder verschiedener Größe, jedes die Summe einiger Dutzend Wellen. Ihre Kanten passen nicht zueinander,
  // deshalb wiederholt sich das Meer nirgends sichtbar. Ein Punkt hält die Neigung x, z, deren Quadrat und die Höhe. Das
  // Quadrat überlebt die Verkleinerung: Was die Stufen an Neigung wegmitteln, kommt im Shader als Rauheit wieder heraus.
  const TILES = [
      { L: 13.7, a: 2, b: 21, turn: 0.42 }, // Kantenlänge, Wellen je Kante von … bis, Drehung gegen die Weltachsen
      { L: 3.13, a: 4.9, b: 40, turn: -0.61 },
      { L: 0.79, a: 10, b: 44, turn: 1.07 },
    ],
    MANY = 40, // Wellen je Kachel; low und mid: FEW
    FEW = 24,
    GRAV = 0.9, // Schwere der kleinen Welt: bestimmt, wie schnell die Wellen laufen
    BLOW = Math.atan2(0.45, 0.8), // Windrichtung aller Wetterlagen, siehe GL.day
    EDGE = 1.25; // Zuspitzung der Kämme
  /** Neigungsquadrat je Einheit von ln k bei der Wellenzahl k und Windstärke s: unten schneidet der längste Seegang ab. */
  function power(k, s) {
    const q = TAU / (0.55 + 1.15 * s) / k,
      p = log(q);
    return (0.0015 + 0.0095 * s + 0.002 * s * s) * exp(-1.25 * q * q) * (1 + (0.6 + 1.3 * s) * exp(-p * p * 7));
  }
  /** Wellen der Kachel c: Wellenzahlen sind ganz, sonst passen die Kanten nicht. */
  function spread(c, n, size) {
    const T = TILES[c],
      z = { rng: 977 + c * 131 },
      used = new Set(),
      b = min(T.b, size / 9 + (size > 128 ? 20 : 0)), // auf kleinen Bildern nur, was mit neun Punkten je Welle noch rund ist
      o = [];
    for (let i = 0; i < n; i++) {
      const r = T.a * (b / T.a) ** ((i + Hex.rnd(z)) / n);
      for (let j = 0; ; j++) {
        // Lange Wellen laufen mit dem Wind, kurze auch quer, einige zurück
        const u = 0.02 + 0.96 * ((i * 0.618034 + 0.31 + Hex.rnd(z) * 0.1 + j * 0.137) % 1),
          w = BLOW + T.turn + max(0.3, min(1.15, 0.32 + 0.24 * log((TAU * r) / T.L / 5))) * 0.55 * log(u / (1 - u)) + (i % 9 == 8 ? PI : 0),
          x = Math.round(r * cos(w)),
          y = Math.round(r * sin(w));
        if ((!x && !y) || (used.has(x + "," + y) && j < 40)) continue;
        used.add(x + "," + y);
        const k = (TAU * Math.hypot(x, y)) / T.L,
          e = Math.atan2(y, x) - T.turn;
        o.push({ x, y, k, kx: k * cos(e), kz: k * sin(e), w: sqrt(GRAV * k), p: Hex.rnd(z) * TAU, d: log(b / T.a) / n, a: 0, f: 0 });
        break;
      }
    }
    return o;
  }
  let S = null, // Wellen, Bilder und Programme der laufenden Gütestufe
    P = null,
    now = 0,
    blow = -1, // Windstärke, für die die Höhen gelten
    look = [0.001, 0.01, 0, 0], // Neigungsquadrat je Achse von allem, was feiner ist als die feinste Kachel; mittlere Höhe des Seegangs
    tall = 0.01, // mittlere Höhe des Seegangs
    fresh = false, // Bilder für diese Zeit noch rechnen
    disc = [0, 1, 0, 0]; // Richtung der sichtbaren Scheibe, dorthin läuft die Lichtbahn; Stärke
  /** Zeit und Wind des nächsten Bilds. */
  function frame(dt, env) {
    if (!S || S.tier != GL.q.tier) alloc(), (blow = -1), (H.t = 1e9);
    const s = env.wind ? Math.hypot(env.wind[0], env.wind[1]) : max(blow, 0.4);
    now = GL.time + dt;
    let h = 0;
    for (let c = 0; c < S.waves.length; c++) {
      const L = S.waves[c],
        U = S.data[c];
      let fold = 0;
      for (let i = 0; i < L.length; i++) {
        const w = L[i];
        if (s != blow) w.a = sqrt(2 * power(w.k, s) * w.d) / w.k;
        w.f = (w.p - w.w * now) % TAU;
        U[i * 4 + 2] = w.f;
        U[i * 4 + 3] = w.a;
        if (!c) h += w.a * w.a;
        fold += (w.a * w.k) ** 2;
      }
      S.steep[c] = sqrt(fold / 2);
    }
    tall = sqrt(h / 2);
    blow = s;
    look[0] = (0.0008 + 0.0011 * s) * (S.few ? 3.2 : 1);
    look[1] = tall;
    heave(s);
    // Das Licht der Karte steht höher als Sonne und Mond am Himmel; spiegeln soll sich, was man sieht. Beim Wechsel erlischt die Bahn
    if (env.sun) {
      const up = (d) => max(0, min(1, (d[1] + 0.03) / 0.08)),
        a = env.orb ? up(env.orb) : 1,
        b = env.moon ? up(env.moon) * env.night : 0,
        l = a >= b ? env.orb || env.sun : env.moon;
      for (let i = 0; i < 3; i++) disc[i] = l[i];
      disc[3] = Math.abs(a - b);
    }
    S.dt += dt;
    fresh = true;
  }
  /** Im Flachen laufen die Wellen niedriger: ihr Anteil bei der Wassertiefe d. */
  const deep = (d) => {
    const k = max(0, min(1, (d - 0.05) / 0.75));
    return k * k * (3 - 2 * k);
  };
  /** So hoch schlagen die Wellen bei der Wassertiefe d höchstens. */
  const crest = (d) => (S ? 2.7 * tall * deep(d) : 0);

  // ---------- Dünung für Schiffe und Ringe ----------
  // Jeder Punkt der Ringe und jedes Schiff fragt je Bild nach der Höhe der Wellen. Sie liegen deshalb fertig als Kachel bereit, dieselben
  // wie in Bild 0, für zwei Zeitpunkte im Abstand STEP; dazwischen wird gemischt. Die nächste entsteht nebenbei, je Bild ein paar Wellen.
  const G = 64, // Punkte je Kante, Zweierpotenz
    STEP = 0.16,
    grid = () => new Float32Array(G * G),
    TC = (cos(TILES[0].turn) * G) / TILES[0].L,
    TS = (sin(TILES[0].turn) * G) / TILES[0].L,
    H = { on: grid(), a: grid(), b: grid(), c: grid(), y: grid(), u: grid(), v: grid(), cos: new Float32Array(G), sin: new Float32Array(G), t: 1e9, s: 0, i: 0 };
  /** Wert der Kachel m an der Stelle x, z, gezählt in ihren Punkten. */
  function at(m, x, z) {
    const i = Math.floor(x),
      j = Math.floor(z),
      f = x - i,
      p = (j & (G - 1)) * G,
      q = ((j + 1) & (G - 1)) * G,
      l = i & (G - 1),
      r = (i + 1) & (G - 1),
      o = m[p + l] + (m[p + r] - m[p + l]) * f;
    return o + (m[q + l] + (m[q + r] - m[q + l]) * f - o) * (z - j);
  }
  /** Legt die Welle i zum Zeitpunkt t auf den Stapel: Höhe y, Auslenkung u, v. Ihre Wellenzahlen sind ganz, also reicht eine Tabelle. */
  function pile(i, t) {
    const w = S.waves[0][i];
    if (w.a < tall * 0.12) return; // Schiffe und Ringe tragen nur die höchsten
    const { y, u, v, cos: C, sin: D } = H,
      q = (w.a * EDGE * G) / TILES[0].L / Math.hypot(w.x, w.y),
      f = (w.p - w.w * t) % TAU;
    for (let n = 0; n < G; n++) (C[n] = w.a * cos(f + (TAU * n) / G)), (D[n] = q * sin(f + (TAU * n) / G));
    for (let j = 0, o = 0; j < G; j++)
      for (let k = 0, n = (w.y * j) & (G - 1); k < G; k++, o++, n = (n + w.x) & (G - 1)) {
        y[o] += C[n];
        u[o] += w.x * D[n];
        v[o] += w.y * D[n];
      }
  }
  /** Nimmt den Stapel als Kachel m ab; das Wasser weicht dabei zu den Kämmen hin aus wie in FOLD_FS. */
  function lift(m) {
    for (let j = 0, o = 0; j < G; j++) for (let k = 0; k < G; k++, o++) m[o] = at(H.y, k + H.u[o], j + H.v[o]);
    H.y.fill(0);
    H.u.fill(0);
    H.v.fill(0);
    H.i = 0;
  }
  /** Bringt die Kacheln auf den Stand des Bilds; s: Windstärke. */
  function heave(s) {
    const n = S.waves[0].length;
    if (now < H.t || now > H.t + 2 * STEP || Math.abs(s - H.s) > 0.25) {
      // Zeitsprung oder anderes Wetter
      H.y.fill(0), H.u.fill(0), H.v.fill(0);
      for (let i = 0; i < n; i++) pile(i, now);
      lift(H.a);
      for (let i = 0; i < n; i++) pile(i, now + STEP);
      lift(H.b);
      H.t = now;
      H.s = s;
    } else if (now >= H.t + STEP) {
      while (H.i < n) pile(H.i++, H.t + 2 * STEP);
      lift(H.c);
      const a = H.a;
      (H.a = H.b), (H.b = H.c), (H.c = a);
      H.t += STEP;
      H.s = s;
    }
    const k = min(1, (now - H.t) / STEP),
      { on, a, b } = H;
    while (H.i < n * k) pile(H.i++, H.t + 2 * STEP);
    for (let i = 0; i < G * G; i++) on[i] = a[i] + (b[i] - a[i]) * k;
  }
  /** Höhe der Dünung am Ort (x, z) über dem Pegel bei der Wassertiefe d; dieselben Wellen wie im Shader. */
  const swell = (x, z, d) => (!S || d < 0.06 ? 0 : at(H.on, TC * x - TS * z, TS * x + TC * z) * deep(d));

  // ---------- Bilder ----------
  const SUM_FS = `in vec2 uv;
    const int N = TIER > 1 ? ${MANY} : ${FEW};
    uniform vec4 uW[N]; // Wellen je Kante x, y · Phase · Höhe
    uniform float uL;   // Kantenlänge
    layout(location = 0) out vec4 a; layout(location = 1) out vec4 b;
    void main() {
      a = b = vec4(0.);
      for (int i = 0; i < N; i++) {
        vec4 w = uW[i];
        float f = 6.2831853 * dot(w.xy, uv) + w.z, c = cos(f) * w.w, s = sin(f) * w.w;
        vec2 e = normalize(w.xy), k = w.xy * 6.2831853 / uL;
        a += vec4(-e * s, c, -k.x * e.y * c); // Auslenkung x, z · Höhe · Ableitung xz
        b += vec4(-k * s, -k * e * c);        // Neigung x, z · Ableitungen xx, zz
      }
    }`;
  // Wasser weicht zu den Kämmen hin aus: Sie werden spitz, die Täler breit. Wo es sich staut, bricht die Welle und lässt Schaum zurück
  const FOLD_FS = `in vec2 uv;
    uniform sampler2D tA, tB, tOld;
    uniform vec4 uL; // Kantenlänge, Drehung (Kosinus, Sinus), Zuspitzung
    uniform vec4 uF; // Schaum: ab dieser Stauung, darunter weich, Zerfall, Drift
    layout(location = 0) out vec4 o; layout(location = 1) out vec4 f; layout(location = 2) out vec4 g;
    void main() {
      vec2 q = uv;
      for (int i = 0; i < 4; i++) q = uv - texture(tA, q).xy * uL.w / uL.x;
      vec4 a = texture(tA, q), b = texture(tB, q);
      vec3 D = vec3(b.zw, a.w) * uL.w;
      float J = (1. + D.x) * (1. + D.y) - D.z * D.z;
      vec2 s = vec2((1. + D.y) * b.x - D.z * b.y, (1. + D.x) * b.y - D.z * b.x) / max(J, .35);
      o = vec4(uL.y * s.x + uL.z * s.y, uL.y * s.y - uL.z * s.x, dot(s, s), a.z);
      vec2 e = vec2(.8, -.8) / float(textureSize(tOld, 0).x), u = uv - uF.w * vec2(uL.y * .87 - uL.z * .49, uL.z * .87 + uL.y * .49);
      float old = .25 * (texture(tOld, u + e.xx).r + texture(tOld, u + e.xy).r + texture(tOld, u + e.yx).r + texture(tOld, u + e.yy).r);
      f = g = vec4(max(smoothstep(uF.x, uF.x - uF.y, J), old * uF.z), J, 0., 1.);
    }`;
  // Schaum als zerrissenes Netz: Blasen verschieden großer Zellen. r Netz (hell: hält am längsten), g feine Blasen
  const LACE_FS = `in vec2 uv; out vec4 o;
    vec2 cells(vec2 p, float n, float z) {
      vec2 q = p * n, i = floor(q), f = q - i;
      float a = 9., b = 9.;
      for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
        vec2 c = vec2(x, y), h = mod(i + c, n) + z;
        float d = length(c + vec2(h21(h), h21(h + 41.7)) - f) * (.75 + .5 * h21(h + 17.3));
        if (d < a) b = a, a = d; else b = min(b, d);
      }
      return vec2(a, b - a);
    }
    void main() {
      vec2 p = uv + (nz(uv).rg - .5) * .16 + (nz(uv * 3.).rg - .5) * .05;
      vec2 a = cells(p, 6., 3.), b = cells(p, 13., 19.), c = cells(p, 29., 47.);
      float w = .50 * (1. - smoothstep(.0, .42, a.y)) + .32 * (1. - smoothstep(.0, .50, b.y)) + .18 * (1. - smoothstep(.0, .6, c.y));
      w += (nz(uv * 2.).r - .5) * .30;
      o = vec4(clamp(w * 1.15, 0., 1.), smoothstep(.45, .10, c.x) * (.4 + .6 * h21(floor(p * 29.))), nz(uv * 4. + .3).g, 1.);
    }`;
  // Die mittlere Kachel für alle: rg Normale, b Höhe um .5, dazu in a das Lichtnetz auf dem Grund
  const MAP_FS = `in vec2 uv; uniform vec2 uQ; out vec4 o;
    uniform sampler2DArray tSea;
    void main() { vec4 a = textureLod(tSea, vec3(uv, 1.), 0.); o = vec4(.5 - a.xy * uQ.x, .5 + a.w * uQ.y, 0.); }`;
  // Lichtnetz: Ein Gitter von Sonnenstrahlen, an den Wellen gebrochen. Wo es sich drängt, wird es hell
  const NET_VS = `uniform sampler2DArray tSea; uniform vec4 uL; // Zellen je Kante, Brechweite je Kante, Drehung (Kosinus, Sinus)
    out vec2 vU;
    void main() {
      int n = int(uL.x), c = gl_VertexID / 6;
      vec2 e = vec2[6](vec2(0.), vec2(1., 0.), vec2(0., 1.), vec2(0., 1.), vec2(1., 0.), vec2(1.))[gl_VertexID % 6];
      vU = (vec2(c % n, c / n) + e) / uL.x * 1.4 - .2;
      vec2 s = textureLod(tSea, vec3(vU, 1.), 1.5).xy;
      gl_Position = vec4((vU + vec2(uL.z * s.x - uL.w * s.y, uL.w * s.x + uL.z * s.y) * uL.y) * 2. - 1., 0., 1.);
    }`;
  const NET_FS = `in vec2 vU; out vec4 o;
    void main() { vec2 a = dFdx(vU), b = dFdy(vU); o = vec4(0., 0., 0., min(abs(a.x * b.y - a.y * b.x) * 65536., 6.) * .2); }`;
  if (typeof GL != "undefined") {
    P = {
      sum: GL.prog("sea-sum", GL.FULL, SUM_FS),
      fold: GL.prog("sea-fold", GL.FULL, FOLD_FS),
      lace: GL.prog("sea-lace", GL.FULL, LACE_FS),
      map: GL.prog("sea-map", GL.FULL, MAP_FS),
      net: GL.prog("sea-net", NET_VS, NET_FS),
    };
    GL.keep(() => (S = null));
    GL.wave = draw;
  }
  function alloc() {
    const gl = GL.gl,
      A = gl.TEXTURE_2D_ARRAY,
      tier = GL.q.tier,
      few = tier < 2,
      can = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")), // sonst: stille See
      n = !can ? 1 : tier ? 256 : 128,
      aniso = gl.getExtension("EXT_texture_filter_anisotropic"),
      waves = TILES.slice(0, few ? 2 : 3).map((_, c) => spread(c, few ? FEW : MANY, tier ? 256 : 128)),
      tiles = gl.createTexture(),
      soft = () => GL.tex({ w: n, h: n, fmt: "rgba16f", repeat: 1 }),
      into = (...L) => {
        const f = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        L.forEach((t, i) =>
          typeof t == "number"
            ? gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, tiles, 0, t)
            : gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0),
        );
        gl.drawBuffers(L.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
        return f;
      };
    if (S) S.free();
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(A, tiles);
    gl.texStorage3D(A, Math.log2(n) + 1, can ? gl.RGBA16F : gl.RGBA8, n, n, 5);
    gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(A, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (aniso) gl.texParameterf(A, aniso.TEXTURE_MAX_ANISOTROPY_EXT, tier ? 4 : 2);
    gl.bindTexture(A, null);
    const a = soft(),
      b = soft(),
      foam = [soft(), soft()],
      map = GL.tex({ w: 256, h: 256, repeat: 1, mip: 1, data: new Uint8Array(262144).fill(128) }),
      sum = into(a, b),
      fold = waves.map((_, c) => (c ? into(c) : foam.map((f) => into(0, f, 3)))),
      lace = into(4),
      net = into(map);
    S = { tier, few, can, n, waves, tiles, a, b, foam, map, sum, fold, lace, net, i: 0, dt: 0, skip: 1, steep: waves.map(() => 0), data: waves.map((L) => Float32Array.from(L.flatMap((w) => [w.x, w.y, 0, 0]))) };
    // Werte für die Programme, damit je Bild nichts neu angelegt wird
    const T1 = TILES[1];
    S.heap = waves.map((_, c) => ({ uW: S.data[c], uL: TILES[c].L }));
    S.bend = waves.map((_, c) => ({ tA: 12, tB: 13, tOld: 14, uL: [TILES[c].L, cos(TILES[c].turn), sin(TILES[c].turn), EDGE], uF: [0, 0, 0, 0] }));
    S.flat = { tSea: 22, uQ: [1, 1] };
    S.rays = { tSea: 22, uL: [tier > 1 ? 128 : 64, 0.36 / T1.L, cos(T1.turn), sin(T1.turn)] };
    S.free = () => {
      for (const t of [tiles, a, b, map, ...foam]) gl.deleteTexture(t);
      for (const f of [sum, lace, net, ...fold.flat()]) gl.deleteFramebuffer(f);
    };
    if (!can) return;
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.viewport(0, 0, n, n);
    gl.bindFramebuffer(gl.FRAMEBUFFER, lace);
    P.lace.use();
    GL.quad();
  }
  function full(f, p, u, w) {
    const gl = GL.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.viewport(0, 0, w, w);
    p.use().set(u);
    GL.quad();
  }
  /** Rechnet den Seegang des Bilds aus und gibt die Wellenkarte tWave zurück; gl.js ruft das zu Beginn jedes Bilds. */
  function draw() {
    if (!S) return null;
    if (!fresh || !S.can) return S.map;
    fresh = false;
    const gl = GL.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    for (let c = 0; c < S.waves.length; c++) {
      if (!S.tier && c == S.skip) continue; // low rechnet je Bild nur eine der beiden Kacheln, abwechselnd
      const T = TILES[c],
        st = S.steep[c] * EDGE,
        u = S.bend[c],
        F = u.uF;
      full(S.sum, P.sum, S.heap[c], S.n);
      GL.bind(12, S.a);
      GL.bind(13, S.b);
      GL.bind(14, S.foam[S.i]);
      // Schaum bleibt liegen, wo die Welle brach, und vergeht; bei Sturm bricht jede dritte
      F[0] = 1 - st * max(1.15, 3 - 1.25 * blow);
      F[1] = st * 0.9;
      F[2] = exp(-S.dt / (0.7 + 0.9 * blow));
      F[3] = (S.dt * blow * 0.05) / T.L;
      if (!c) (S.i ^= 1), (S.dt = 0);
      full(c ? S.fold[c] : S.fold[0][S.i], P.fold, u, S.n);
    }
    S.skip ^= 1;
    GL.bind(22, S.tiles, "array");
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    S.flat.uQ[0] = 0.13 / (S.steep[1] / Math.SQRT2 + 1e-4);
    full(S.net, P.map, S.flat, 256);
    if (S.tier) {
      const m = S.rays.uL[0];
      gl.colorMask(false, false, false, true);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      P.net.use().set(S.rays);
      gl.drawArrays(gl.TRIANGLES, 0, m * m * 6);
      gl.disable(gl.BLEND);
      gl.colorMask(true, true, true, true);
    }
    GL.bind(15, S.map);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    return S.map;
  }

  // ---------- Wasser zeichnen ----------
  const mat = (T) => `mat2(${[cos(T.turn), sin(T.turn), -sin(T.turn), cos(T.turn)].map((x) => (x / T.L).toFixed(6)).join()})`;
  const SEAWAY = `
    uniform sampler2DArray tSea; // Seegang: Lagen 0 bis 2 große, mittlere, feine Wellen: Neigung x, z · Quadrat · Höhe; 3 Schaum; 4 Schaumnetz
    uniform vec4 uW;             // Streuung der Neigung unterhalb der feinsten Lage, mittlere Höhe des Seegangs
    uniform vec4 uD;             // Richtung der sichtbaren Sonne oder des Monds, Stärke ihrer Lichtbahn
    const mat2 T0 = ${mat(TILES[0])}, T1 = ${mat(TILES[1])}, T2 = ${mat(TILES[2])};
    /** Dünung: Höhe der Wasserfläche über dem Pegel; flacht zum Ufer hin ab. Fern vom Auge glatter, dort ist das Netz gröber. */
    float swell(vec2 p, float d) {
      return textureLod(tSea, vec3(T0 * p, 0.), clamp(log2(max(distance(p, eye.xz), 1.) * .22), 0., 4.)).a * smoothstep(.05, .8, d);
    }
  `;
  // Wasserfläche
  const SEA_VS = `${GRID}${SEAWAY}
    out vec3 vP;
    void main() {
      vec2 c = cell();
      vec2 p = uG.xy + c * uG.zw;
      float lv = skyC.w;
      vP = vec3(p.x, lv + swell(p, lv - high(c)), p.y);
      gl_Position = VP * vec4(vP, 1.);
    }`;
  // Offene See rund um den Block, bis zum Horizont. Ein Stück weit liegt sie noch unter seinem Wasser, damit keine Naht bleibt
  const WIDE_VS = `${SEAWAY}${COAST}
    layout(location = 0) in vec3 aP;
    uniform vec4 uX;
    out vec3 vP;
    void main() {
      vec2 p = aP.xz, e = clamp(p, uX.xy, uX.zw);
      float l = length(p - e), d = skyC.w - (l > 0. ? coast(e, p - e, ground(e)) : ground(e));
      vP = vec3(p.x, skyC.w + swell(p, d) * (1. - smoothstep(2.7, 7., l)), p.y);
      // Unter dem Wasser des Blocks liegt sie tiefer: Sonst sticht bei Sturm ihr Grund durch die Wellen. Gerechnet wird
      // sie weiter wie an der Oberfläche, damit am Rand kein Strich entsteht
      vec2 q = min(p - uX.xy, uX.zw - p);
      gl_Position = VP * vec4(vP - vec3(0., min(max(min(q.x, q.y), 0.) * 2., .5), 0.), 1.);
    }`;
  const SEA_FS = `${COMMON}${SEAWAY}${Sky.GLSL}${COAST}
    in vec3 vP; out vec4 o;
    vec2 rings(vec2 p) {
      vec2 r = vec2(0.);
      for (int k = 0; k < 2; k++) {
        vec2 q = p * (3.3 + 1.7 * float(k)) + float(k) * 7.3, i = floor(q);
        float h = h21(i + float(k) * 19.), a = fract(eye.w * (.8 + h * .5) + h * 7.);
        vec2 f = fract(q) - .5 - (vec2(h21(i + 3.1), h21(i + 8.7)) - .5) * .4;
        float l = length(f), w = (l - a * .34) * 26.;
        r += f / max(l, .02) * cos(clamp(w, -1.57, 1.57)) * sign(-w) * (1. - a) * smoothstep(0., .1, a);
      }
      return r;
    }
    /** Glanz des Lichts aus Richtung l: Die Neigungen des Wassers streuen um nn, s2 Quadrat je Achse. */
    float glint(vec3 v, vec3 l, vec2 nn, float s2) {
      vec3 h = normalize(v + l);
      vec2 z = h.xz / max(h.y, .05) + nn;
      float y2 = h.y * h.y, F = .02 + .98 * pow(1. - clamp(dot(v, h), 0., 1.), 5.);
      return l.y <= 0. ? 0. : min(F * exp(-dot(z, z) / (2. * s2)) / (8. * s2 * y2 * y2 * max(max(v.y, l.y), .1)), 30.);
    }
#if TIER > 1
    /** Spiegelbild im Bild gesucht, wie ssr(), aber ohne Rauschen: Die Wellen verstecken die Schritte. Nur was über Wasser liegt. */
    vec4 mirror(vec3 p, vec3 r) {
      const int N = TIER > 2 ? 34 : 22;
      const float far = 16.;
      vec4 a = VP * vec4(p, 1.), b = VP * vec4(r, 0.);
      float t0 = 0., t = 0.;
      for (int i = 0; i < N; i++) {
        t0 = t;
        t = far * pow((float(i) + 1.) / float(N), 2.);
        vec4 q = a + b * t;
        if (q.w < .05) break;
        vec2 u = q.xy / q.w * .5 + .5;
        if (any(lessThan(u, vec2(0.))) || any(greaterThan(u, vec2(1.)))) break;
        float d = q.w - sceneZ(u);
        if (d > 0. && d < .15 + (t - t0) * 2.) {
          for (int k = 0; k < 5; k++) {
            float m = .5 * (t0 + t);
            q = a + b * m;
            if (q.w > sceneZ(q.xy / q.w * .5 + .5)) t = m; else t0 = m;
          }
          q = a + b * t;
          u = q.xy / q.w * .5 + .5;
          vec2 e = smoothstep(vec2(0.), vec2(.10), u) * smoothstep(vec2(0.), vec2(.10), 1. - u);
          return vec4(min(textureLod(tScene, u, 0.).rgb, vec3(12.)), e.x * e.y * smoothstep(1., .7, t / far) * smoothstep(.5, .1, abs(q.w - sceneZ(u))));
        }
      }
      return vec4(0.);
    }
    /** Was unter dem Wasser liegt, durch die Wellen verzerrt. l: Weg des Lichts im Wasser, b: Ort am Grund. */
    vec3 below(vec3 v, vec2 nn, out float l, out vec3 b) {
      vec2 u = gl_FragCoord.xy * scr.xy;
      float c = max(dot(-v, fwd.xyz), .05), z = viewZ(vP), f = sceneZ(u);
      l = max(f - z, 0.) / c;
      vec4 q = VP * vec4(vP - v * l + vec3(nn.x, 0., nn.y) * min(l, 1.) * mix(.32, .14, smoothstep(4., 14., length(eye.xyz - vP))), 1.);
      vec2 e = q.xy / q.w * .5 + .5;
      float k = sceneZ(e);
      if (k > z + .02 && all(lessThan(abs(e - .5), vec2(.5)))) u = e, l = (k - z) / c;
      b = vP - v * l;
      vec4 rim = uX + vec4(.08, .08, -.08, -.08);
      if (uO.y < 1. && any(notEqual(b.xz, clamp(b.xz, rim.xy, rim.zw)))) {
        // Der Blick verlässt den Block durch die hintere Wand: Der Grund geht gespiegelt weiter, sonst steht dort ein heller Streifen
        l = max(vP.y - ground(vP.xz), 0.) / max(v.y, .1);
        b = vP - v * l;
        b.xz = 2. * clamp(b.xz, rim.xy, rim.zw) - b.xz;
        b.y = ground(b.xz);
        q = VP * vec4(b, 1.);
        u = q.xy / q.w * .5 + .5;
        if (sceneZ(u) < q.w - .4) return mix(BED, SILT, smoothstep(-.42, -1., b.y)) * (sunC.rgb * max(sun.y, 0.) * .6 + skyC.rgb); // davor steht ein Schiff
      }
      return textureLod(tScene, u, 0.).rgb;
    }
#endif
#ifdef OPEN
    float land(vec2 p) { vec2 e = clamp(p, uX.xy, uX.zw); return coast(e, p - e, ground(e)); }
#if TIER < 2
    /** Grund, den man an der Stelle p durch d tiefes Wasser sieht; gemalt wie im Block (GROUND_FS), damit an seinem Rand keine
        Kante entsteht. mud: Anteil Watt, st: Gefälle, ao: Verschattung. */
    vec3 seabed(vec3 p, vec3 v, float d, float mud, float st, float ao) {
      float l = d / max(v.y, .2), h = p.y - d;
      vec2 q = p.xz - v.xz * l;
      q += (texture(tWave, q * .31 + eye.w * vec2(.021, .017)).rg - .5) * min(d, .5) * .16;
      vec4 b = nz(rot(q) * .17), c = nz(q * .53 + b.rg * .06), gr = texture(tGrain, vec3(q * .83, 0.));
      vec3 sd = SAND * (.80 + .14 * b.g + .22 * gr.b), bd = mix(BED, SILT, smoothstep(-.42, -1., h)) * (.74 + .52 * b.g);
      mud = smoothstep(.36, .60, mud + (c.g - .5) * .4) * smoothstep(.16, .05, h);
      sd = mix(sd, MUD * (.80 + .22 * b.g + .22 * gr.b), mud);
      bd = mix(bd, SILT * vec3(.50, .72, .46), smoothstep(.50, .74, b.r * .6 + c.g * .4) * .70 * smoothstep(-.9, -.4, h));
      sd = mix(sd, mix(DARK * .9, ALGA, .45) * (.45 + .9 * gr.b), smoothstep(.70, 1.05, st + (c.g - .5) * .45) * smoothstep(-.60, -.12, h)); // Fels mit Tang
      vec3 al = mix(sd, bd, smoothstep(-.18, -.36, h)) * mix(.55, .70, mud); // nass
      al *= exp(-(l + d * .8) * uK);
      vec3 b3 = vec3(q.x, h, q.y), up = vec3(0., 1., 0.), col = lit(al, up, b3, 1., 0., mix(ao, 1., smoothstep(.05, .50, d) * .9));
      float ca = net(q, d) * smoothstep(1., .4, st);
      return ca == 0. ? col : col + al * sunC.rgb * max(sun.y, 0.) * shadow(b3, up) * cloud(q) * ca;
    }
#endif
#endif
    /** Abstand zum Ufer beim gezeigten Wasserstand. */
    float shore(vec3 r) {
      float k = clamp(skyC.w / .22, -1., 1.);
      return 2.55 * (k < 0. ? mix(r.g, r.r, -k) : mix(r.g, r.b, k));
    }
    void main() {
      vec2 p = vP.xz, uv = mapUV(p);
      float g = texture(tHeight, uv).r, t = eye.w, storm = length(wind.xy);
      vec4 sk = texture(tSkin, uv), s = KIND(uv, 1.), rm = KIND(uv, 2.);
      vec3 v = normalize(eye.xyz - vP);
      float off = 0.; // so weit draußen vor dem Block
#ifdef OPEN
      vec2 pe = clamp(p, uX.xy, uX.zw), in2 = min(p - uX.xy, uX.zw - p);
      off = length(p - pe);
      float edge = off > 0. ? off : -min(in2.x, in2.y), rand = uO.y + (nz(p * .11).r - .5) * min(uO.y * .5, 3.);
      if (edge > rand || h21(gl_FragCoord.xy) > smoothstep(-1.15, -.25, edge)) discard;
      float deep = smoothstep(.0, 3.5, off);
      if (off > 0.) {
        vec2 x = vec2(.06, 0.);
        g = land(p);
        sk.xy = off < 3.5 ? (vec2(land(p + x.xy), land(p + x.yx)) - g) / x.x : vec2(0.);
      }
      s.a = mix(s.a, 1., deep);
      rm = mix(rm, vec4(1., 1., 1., 0.), deep);
#endif
      vec2 w = normalize(wind.xy + vec2(1e-4, 0.)), ex = vec2(.12, 0.);
      float n0 = nz(p * .19 + t * .004).r;
      float d = vP.y - g, dd = max(d, 0.), sr = shore(rm.rgb), sd = dd / max(length(sk.xy), .06), dm = dd;
#if TIER > 1 && !defined(OPEN)
      // Für die Farbe zählt auch die Tiefe ringsum: So läuft die Kante zwischen flach und tief weich aus. Am Rand des Blocks nicht, dort schließt die See an
      vec2 e4 = vec2(.34, 0.), in4 = min(p - uX.xy, uX.zw - p);
      vec4 g4 = min(vec4(ground(p + e4.xy), ground(p - e4.xy), ground(p + e4.yx), ground(p - e4.yx)), skyC.w);
      dm = max(dd + (min(g, skyC.w) - dot(g4, vec4(.25))) * .7 * smoothstep(.1, .8, min(in4.x, in4.y)), 0.);
#endif
#ifdef OPEN
      if (off > 0.) sr = max(sr, min(sd, 2.55)); // vor dem Block kennt nur die Küste den Abstand
#endif
      sd = min(sr, sd);
      vec2 gs = vec2(shore(KIND(mapUV(p + ex.xy), 2.).rgb), shore(KIND(mapUV(p + ex.yx), 2.).rgb)) - sr;
      gs /= max(length(gs), .02);
#ifdef OPEN
      gs = mix(gs, -sk.xy / max(length(sk.xy), .02), smoothstep(.0, .3, off)) * (1. - deep);
#endif

      // ---- Wellen ----
      float px = length(fwidth(p));
      float calm = rm.a * smoothstep(-.10, -.19, skyC.w); // Tümpel im Watt
      float open = s.a * (1. - calm), gale = smoothstep(.55, 1.4, storm);
      // Böen streichen übers Wasser: Darunter kräuselt es sich, daneben liegt es glatt
      float gu = .55 + .9 * smoothstep(.32, .68, nz((p - w * t * .30) * .034).r);
      vec3 am = vec3(mix(.55, 1., open), vec2(mix(.5, 1., open) * gu)) * (.35 + .65 * smoothstep(.0, .30, dd)) * smoothstep(.0, .05, dd) * (1. - .8 * calm);
      vec4 a0 = texture(tSea, vec3(T0 * p, 0.)), a1 = texture(tSea, vec3(T1 * p, 1.), .6);
      vec2 nn = a0.xy * am.x + a1.xy * am.y;
      vec3 va = vec3(a0.z - dot(a0.xy, a0.xy), a1.z - dot(a1.xy, a1.xy), 0.);
#if TIER > 1
      vec4 a2 = texture(tSea, vec3(T2 * p, 2.), .8);
      nn += a2.xy * am.z;
      va.z = a2.z - dot(a2.xy, a2.xy);
#endif
      float rain = smoothstep(.6, 1., gndC.w);
      if (rain > 0.) nn += rings(p) * .10 * rain * (1. - smoothstep(.02, .06, px));
      // Brecher: Kämme laufen zum Ufer, drängen sich, werden steil und brechen; hohe schon weiter draußen
      float ph = surf(p, sr + (a1.a * 1.6 + a0.a * .5) * smoothstep(.0, .3, sr)), id = floor(ph + .13), f = ph - id; // ab -.13 die steile Vorderseite
      float hi = comber(p, id) * (.40 + .60 * open) * (1. - calm), reach = (.36 + .34 * hi) * (.75 + .45 * storm);
      float near = smoothstep(2.4 * reach, .9 * reach, sr) * smoothstep(1.05, .45, dd) * smoothstep(.0, .05, dd);
      float face = smoothstep(-.13, -.03, f) * smoothstep(.02, -.02, f), back = smoothstep(.0, .05, f) * smoothstep(.55, .05, f);
      vec4 rag = nz(p * .37 + id * .31), rug = nz(p * .53 + 7.1); // reißt Kämme und Säume in Stücke, sonst laufen sie als Linie ums Ufer
      float crown = .12 + .88 * smoothstep(.32, .60, rag.g);
      nn += gs * near * (.25 + .75 * hi) * (.17 * face * crown - .10 * back) * (1. + .4 * storm);
      // Was die Stufen der Bilder an Neigung verschluckt haben, macht das Wasser rau
      float s2 = .5 * dot(max(va, 0.), am * am) + uW.x * (.3 + .7 * am.y * am.y), sg = sqrt(s2);
      vec3 n = normalize(vec3(-nn.x, 1., -nn.y));
      vec2 nb = a0.xy * am.x + a1.xy * am.y * .5;

      // ---- Licht im Wasser ----
      float sh = shadow(vP, vec3(0., 1., 0.)) * cloud(p), tall = a0.a * am.x / uW.y;
      float la = mix(.60, .28, smoothstep(.2, 1., dm)); // im Flachen fällt der Schatten auf den Grund, auf dem Wasser liegt nur sein Hauch
      vec3 so = sunC.rgb * max(sun.y, 0.), am3 = skyC.rgb * 1.15 + wind.w * vec3(.6, .7, .9);
      // Wasser schluckt das Rot der tiefen Sonne: Es bleibt kühl, wenn das Land schon glüht
      vec3 li = mix(so, vec3(dot(so, vec3(.25, .45, .30))), .5) * (la + (1. - la) * sh) + am3;
      vec3 sc = mix(SEAS, SEAD, 1. - exp(-dm * 2.3));
      // Schlieren ziehen mit dem Wind durch die Farbe
      float zug = nz((p - w * t * .10) * .050 + nz(p * .021 + t * .003).rg * .35).r;
      sc *= (.70 + .60 * zug) * (1. + clamp(dot(nn, sun.xz) * 1.5, -.35, .5) + .07 * tall);
      // Gegen die Sonne leuchten die dünnen Kämme von innen
      float thin = pow(max(dot(-v.xz, normalize(sun.xz + 1e-4)), 0.), 3.) * (1. - v.y);
      sc += SEAS * (smoothstep(.6, 2.4, tall) * (.12 + .75 * thin * sh) * open + near * hi * crown * smoothstep(-.13, -.04, f) * smoothstep(.12, .0, f) * (.7 + thin));

      // ---- Spiegelung ----
      float nv = max(dot(n, v), .02), F = .02 + .98 * pow(1. - nv, 5. * exp(-2.69 * sg)) / (1. + 22.7 * pow(sg, 1.5));
      vec3 r = reflect(-v, n);
      r.y = abs(r.y);
      vec3 re = env(r, sqrt(sg * 1.414));
#if TIER > 1
      if (F > .03) {
        // Spiegelbilder folgen nur den großen Wellen, in der Ferne immer weniger: Dort wäre jede Welle schmaler als ein Bildpunkt, und es flimmerte
        vec2 nm = nb / (1. + px * 22.);
        vec3 m = reflect(-v, normalize(vec3(-nm.x, 1., -nm.y)));
        m.y = abs(m.y) + sg * .3 + .01;
        vec4 q = mirror(vP, normalize(m));
        re = mix(re, q.rgb, q.a * smoothstep(.45, .15, sg) * mix(.9, .5, smoothstep(.02, .10, px)));
      }
#endif
      // Von oben gesehen ruht das Glitzern: ein breiter, gedämpfter Schimmer, in dem Schiffe und Ringe klar zu sehen bleiben
      float fern = smoothstep(3., 12., length(eye.xyz - vP)) * smoothstep(.15, .45, v.y);
      // Wechselt die Neigung von Bildpunkt zu Bildpunkt, streut der Glanz breiter: So bleibt kein Funke kleiner als ein Punkt, und nichts flimmert
      vec2 wk = fwidth(nn);
      float gl = glint(v, uD.xyz, nn, s2 * (1. + fern) + mix(.0014, .006, fern) + min(dot(wk, wk) * .4, .03)) * uD.w * sh * smoothstep(.0, .1, dd);
      // Der Mond zieht nur eine schmale Bahn, an den Rändern von den Wellen zerrissen
      vec2 zu = normalize(uD.xz + 1e-4), rv = normalize(v.xz + 1e-4);
      float quer = rv.x * zu.y - rv.y * zu.x + (nb.x * zu.y - nb.y * zu.x) * .5;
      gl *= mix(1., .45 * exp(-quer * quer * 75.), sunC.w);
      re = re * F + sunC.rgb * gl / (1. + gl * mix(mix(.3, 1.3, sunC.w), 7., fern));
      if (fern > 0.) {
        // Senkrecht gesehen spiegelt Wasser fast nichts, und dunkles sähe aus wie Schlamm. Deshalb schimmern die Flanken der Wellen:
        // zum Licht hin im Schein des Horizonts, abgewandt im kühlen Himmel gegenüber. Hoch am Tag und auf hellem Wasser reicht ein Hauch
        vec2 hl = uD.xz / max(length(uD.xz), .05);
        float hang = dot(a0.xy * .8 + a1.xy * .6, -hl) / (.05 + .11 * storm), hin = smoothstep(-.2, 1.9, hang), weg = smoothstep(-.2, 1.9, -hang);
        vec3 schein = env(normalize(vec3(hl.x, .42, hl.y)), .25) * (.03 + .30 * hin * hin) + env(normalize(vec3(-hl.x, .50, -hl.y)), .25) * (.04 + .22 * weg * weg);
        re += schein * fern * (.5 + zug) * smoothstep(.0, .06, dd) * mix(1., .55, smoothstep(.10, .45, uD.y) * (1. - sunC.w))
          / ((1. + 9. * dot(sc * li, vec3(.33))) * (1. + 6. * dot(schein, vec3(.33))));
      }
      int K = int(wea.w);
      for (int i = 0; i < K; i++) {
        vec3 e = lp[i].xyz - vP;
        float q = dot(e, e), R = lp[i].w * 1.6, at = max(0., 1. - q / (R * R));
        if (at > 0.) re += lc[i].rgb * at * at * (glint(v, e * inversesqrt(q + 1e-4), mix(nb, nn, .4), s2 * 1.5 + .007) + .10 * sc);
      }

      // ---- Schaum: Brecher und ihr Nachlauf, Saum am Ufer, Gischt an Klippen, Schaumkronen ----
      vec2 q = p + a1.xy * .10 + gs * (f * .16 - .06) * near;
      vec4 lace = texture(tSea, vec3(q * .86 + t * vec2(.008, -.005), 4.)), l2 = texture(tSea, vec3(rot(q) * 2.05 - t * vec2(.006, .010), 4.));
      float web = lace.r * .62 + l2.r * .38;
      float cliff = smoothstep(.7, 1.6, length(sk.xy)), age = max(f, 0.), brk = smoothstep(1.25 * reach, .85 * reach, sr) * near;
      float f2 = brk * (.55 + .45 * hi) * smoothstep(-.035, .0, f + (web - .5) * .03) * (.80 * exp(-age * 5.) + .55 * exp(-age * 1.7)) * smoothstep(.87, .55, f) * (.30 + .85 * smoothstep(.30, .54, rag.g));
      // Am Ufer selbst schwappt es mit jeder Welle: Der Schaum kommt mit ihr und zerreißt, bis die nächste da ist
      float p0 = surf(p, 0.), i0 = floor(p0), hit = exp((i0 - p0) * 3.2) * (.35 + .65 * comber(p, i0)) * (.5 + .5 * open);
      float f1 = (smoothstep(.095, .025, sd) * (.40 + .62 * hit) + exp(-sd * 4.5) * .38 * hit) * (.10 + 1.10 * smoothstep(.33, .56, rug.g)); // breite Stücke statt eines Haarstrichs
      // An Klippen schlägt sie hoch und wirft einen Ring aus Schaum zurück
      f1 = max(f1, cliff * (exp(-sr * 11.) * (.28 + .7 * hit) + .75 * hit * smoothstep(.10, .0, abs(sr - .04 - (p0 - i0) * .34)) * (.6 + .3 * storm)));
      f1 *= 1. - .92 * calm;
      float f4 = uS.z * (smoothstep(.045, .0, dd) * .80 + .42 * smoothstep(.17, .03, dd) * smoothstep(.36, .62, nz(p * .23 + t * .01).g));
      // Schaumkronen: durchscheinende Fahnen, die der Wind lang zieht
      float f3 = texture(tSea, vec3(T0 * p, 3.), 1.).r;
#if TIER > 0
      f3 = .50 * f3 + .27 * texture(tSea, vec3(T0 * (p + w * .15), 3.), 1.5).r + .18 * texture(tSea, vec3(T0 * (p + w * .32), 3.), 2.).r;
#endif
      f3 *= (1. + 1.1 * gale) * open * smoothstep(.15, .5, dd);
      float fahne = mix(web, texture(tSea, vec3(dot(p, w) * .37 - t * .012, (p.y * w.x - p.x * w.y) * .92, 4.)).r, .6);
      f3 = smoothstep(.14, 1.05, f3) * smoothstep(.22, .86, fahne + f3 * .38) * .72;
      // Aus der Nähe Fetzen, dazwischen ein milchiger Rest; aus der Ferne wird beides weich, sonst liegt es da wie Schnipsel
      float weit = smoothstep(.004, .013, px), fo = 1. - (1. - clamp(f1, 0., .95)) * (1. - clamp(f2, 0., .9)) * (1. - clamp(f4, 0., .9));
      fo = max(smoothstep(1.02 - fo - .12 * weit, 1.42 - fo + .40 * weit, web) * mix(.90, .74, weit), fo * fo * (.25 + .75 * web) * mix(.30, .50, weit));
      fo = (1. - (1. - fo) * (1. - f3)) * smoothstep(.0, .010, dd);
      vec3 fl = vec3(.74, .79, .80) * ((so * (.12 + .88 * sh) + am3) * .60 + .03);
      float ed = smoothstep(.0, .014, dd);

#if TIER > 1
      // ---- Durchsicht: der Grund, gebrochen und vom Weg durchs Wasser gefärbt ----
      float l;
      vec3 b, bed = below(v, nn, l, b), T = exp(-max(l + max(vP.y - b.y, 0.) * .8 + (dm - dd) * 1.6, 0.) * uK);
      T *= 1. - smoothstep(.8, 1.4, length(b.xz - clamp(b.xz, uX.xy, uX.zw)));
      vec3 rgb = mix(bed, mix((bed * T + sc * li * (1. - T)) * (1. - F) + re, fl, fo), ed);
#ifdef OPEN
      rgb = mix(rgb, fl, smoothstep(.9, .0, rand - edge) * smoothstep(.30, .62, web) * .85 * step(uO.x, .999));
      rgb = haze(mix(fow(rgb, p), rgb, smoothstep(0., 5., off)), vP);
      o = vec4(mix(rgb, dome(normalize(vec3(-v.x, .012, -v.z))) * .84, .92 * (1. - exp(-pow(off / 62., 1.35)))), 1.);
#else
      rgb = fow(rgb, p);
      o = vec4(haze(mix(rgb, hexes(rgb, p, 0.), smoothstep(.0, .02, dd)), vP), 1.);
#endif
#else
      float pl = dd / max(v.y, .3) + dd * .8, tr = exp(-pl * dot(uK, vec3(.12, .55, .33)) * 1.05);
      float al = (1. - tr) * (1. - F) + F;
      vec3 rgb = mix(sc * li * (1. - tr) * (1. - F) + re, fl, fo) * ed;
      al = mix(al, 1., fo) * ed;
#ifdef OPEN
      vec3 bed = vec3(0.);
      if (deep < .98) bed = seabed(vP, v, dd, s.g, length(sk.xy), mix(sk.z, 1., deep));
      rgb = edge < -.06 ? bed : rgb + (1. - al) * bed; // am Rand schon Wasser: Die Flächen liegen nicht genau übereinander
      // Zieht sich die See zurück, läuft ihr Rand als Schaum aus
      rgb = mix(rgb, fl, smoothstep(.9, .0, rand - edge) * smoothstep(.30, .62, web) * .85 * step(uO.x, .999));
      rgb = haze(mix(fow(rgb, p), rgb, smoothstep(0., 5., off)), vP);
      // In der Ferne geht sie in den Dunst über, bleibt aber einen Hauch dunkler als der Himmel: So steht eine Kimm im Bild
      o = vec4(mix(rgb, dome(normalize(vec3(-v.x, .012, -v.z))) * .84, .92 * (1. - exp(-pow(off / 62., 1.35)))), 1.);
#else
      // Markierungen decken den Grund mit ab: hexes() ist linear, also getrennt nach Faktor und Zugabe
      rgb = fow(rgb / max(al, .001), p) * al;
      vec3 hb = hexes(vec3(0.), p, 0.);
      float ha = hexes(vec3(1.), p, 0.).g - hb.g, on = smoothstep(.0, .02, dd);
      ha = mix(1., ha, on);
      rgb = rgb * ha + hb * on;
      al = 1. - ha * (1. - al);
      o = vec4(haze(rgb / max(al, .001), vP) * al, al);
#endif
#endif
    }`;
  // Seitenwände des Wassers: wie klar gegossenes Harz mit polierter Kante
  const SIDE_VS = `${SEAWAY}
    layout(location = 0) in vec4 aP;
    uniform vec4 uG;
    out vec3 vP; out float vT; flat out vec3 vN;
    void main() {
      vec2 p = uG.xy + aP.xy * uG.zw;
      float h = texelFetch(tHeight, ivec2(aP.xy), 0).r, lv = skyC.w;
      vT = lv + swell(p, lv - h);
      vP = vec3(p.x, aP.z > .5 ? max(vT, h) : h, p.y);
      vN = aP.w < .5 ? vec3(-1., 0., 0.) : aP.w < 1.5 ? vec3(1., 0., 0.) : aP.w < 2.5 ? vec3(0., 0., -1.) : vec3(0., 0., 1.);
      gl_Position = VP * vec4(vP + vN * .002, 1.);
    }`;
  const SIDE_FS = `${COMMON}
    uniform vec4 uO;
    in vec3 vP; in float vT; flat in vec3 vN; out vec4 o;
    /** Wasserfarbe in d Tiefe; darin stehen Lichtbündel, wie sie die Wellen oben hereinlassen. */
    vec3 glass(vec3 p, float d, float k) {
      float n = k > .01 ? beams(p.xz + sun.xz / sqrt(1. + 1.3 * sun.y * sun.y) * d, 1. + d * 2.5) * k : 0.;
      return mix(SEAS * 1.15, SEAD, 1. - exp(-d * 2.3)) * (sunC.rgb * max(sun.y, 0.) * .95 * exp(-d * .5) * (1. + .8 * n) + skyC.rgb * 1.05 * exp(-d * .3));
    }
    void main() {
      vec3 v = normalize(eye.xyz - vP), r = refract(-v, vN, .75);
      float d = vT - vP.y;
      // Weg im Block bis zum Grund
#if TIER > 1
      vec2 u = gl_FragCoord.xy * scr.xy;
      float l = max(sceneZ(u) - viewZ(vP), 0.) / max(dot(-v, fwd.xyz), .05), e0 = l * .16;
#else
      float l = 0., st = .10, e0 = .05;
      vec3 q = vP;
      for (int i = 0; i < 12; i++) {
        q += r * st;
        if (q.y < ground(q.xz) || any(lessThan(q.xz, uX.xy)) || any(greaterThan(q.xz, uX.zw))) break;
        l += st; st *= 1.32;
      }
#endif
      // Unterwegs wird es tiefer und dunkler: drei Proben
      vec3 c = vec3(0.), T = vec3(1.), p = vP;
      float w = min(l, 2.4) / 3., k = blaze();
      for (int i = 0; i < 3; i++) {
        vec3 a = exp(-w * uK * (i < 1 ? 1. : 1.15));
        c += glass(p, max(vT - p.y, 0.), k) * T * (1. - a);
        T *= a;
        p += r * w;
        if (p.y > vT) break;
      }
      T *= exp(-max(l - 2.4, 0.) * uK - max(vT - (vP - v * l).y, 0.) * .8 * uK);
      float F = .04 + .96 * pow(1. - clamp(dot(v, vN), 0., 1.), 5.);
      vec3 rf = reflect(-v, vN), re = mix(skyC.rgb * .30, env(rf, .12), smoothstep(-.1, .5, rf.y)) * F;
      // Oben läuft das Licht in der polierten Kante zusammen, darunter liegt ein dunkler Saum
      float px = length(fwidth(vP)) * .6, e = smoothstep(.022 + px, .004, d), s = smoothstep(.022, .05, d) * smoothstep(.13, .05, d);
      vec3 li = sunC.rgb * .5 * max(sun.y, 0.) + skyC.rgb;
      float on = smoothstep(.0, .01, d + .012) * (1. - smoothstep(.1, 1.4, uO.y)); // liegt See davor, sieht man die Wand nicht
      vec2 pe = clamp(vP.xz, uX.xy + .5, uX.zw - .5);
#if TIER > 1
      vec3 bed = textureLod(tScene, u, 0.).rgb, rgb = (bed * T + c * (1. - .22 * s)) * (1. - F) + re + (SEAS * 1.7 + .16) * li * e * .8;
      o = vec4(haze(fow(rgb, pe), vP), 1.) * on;
#else
      float tr = dot(T, vec3(.2, .45, .35)), al = mix(1. - tr * (1. - F), 1., e * .6);
      vec3 rgb = c * (1. - .22 * s) + re + (SEAS * 1.7 + .16) * li * e * .8;
      o = vec4(haze(fow(rgb / max(al, .001), pe), vP) * al, al) * on;
#endif
    }`;
  return {
    VS: SEA_VS,
    FS: SEA_FS,
    WIDE_VS,
    SIDE_VS,
    SIDE_FS,
    frame,
    swell,
    crest,
    bind() {
      if (S) GL.bind(22, S.tiles, "array");
    },
    /** Werte für die Shader, siehe SEAWAY. */
    look,
    disc,
  };
})();
