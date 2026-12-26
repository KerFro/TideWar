// Wiese: Halme, Blumen und Ähren rund um den Blickpunkt. Aufgerufen von terrain.js.
//
// Kein Halm liegt im Speicher. Eine Kachel ist nur Ort und Größe; Lage, Höhe, Farbe und Biegung jedes Halms rechnet der
// Vertex-Shader aus seiner Nummer. Was dort wächst, liest er aus denselben Karten wie der Boden: Höhe, Straßen, Gelände, Äcker.
// Drei Ringe liegen ineinander: der innere dicht mit fein gebogenen Halmen, der äußere mit wenigen einfachen. Jeder Ring
// wächst mit der Größe auf dem Schirm heraus, so springt beim Näherkommen nichts.
const Meadow = (() => {
  // Farbe des Bodens am Ort, Schläge und Raine kommen vom Boden selbst (turf() und plot() in Ground.TURF): So wächst auf jedem Acker,
  // was dort gemalt ist. crop(): Frucht 0 Weizen, 1 Raps, 2 nichts Stehendes, 4 Saat, 5 Klee und Weide; l Abstand der Reihen
  const CROPS = () => `${Ground.TURF}
    #define WHEAT uC[CROP]
    #define RAPE uC[CROP + 1]
    #define SEED uC[CROP + 4]
    int crop(Plot q, out float l) {
      l = q.r < .28 ? .040 : q.r < .42 ? .060 : .050;
      return q.r < .28 ? 0 : q.r < .42 ? 1 : q.r < .74 ? 2 : q.r < .88 ? 4 : 5;
    }`;
  const VS = () => `${CROPS()}
    layout(location = 0) in vec3 iT; // Kachel: Ecke x, z, Größe
    uniform sampler2D tSkin, tPress; // Steigung, Straßenabstand · niedergedrückt von Körpern, in Standringen
    uniform float uP;   // wie stark Standringe gelten
    uniform vec4 uR;    // Ring: Halme je Seite, Abschnitte je Halm, Bildpunkte je Einheit, ab denen er wächst, Saat
    uniform vec4 uW[2]; // Höhe, Breite, Deckung, Streuung der Höhe · Anteil Stroh, Anteil Blüten, Neigung, Halme im Wald
    uniform vec3 uY[4]; // Stroh, drei Blütenfarben
    uniform vec4 uX;    // Block: x0, z0, x1, z1
    invariant gl_Position;
    // Ein Halm ist schmaler als ein Bildpunkt: Ohne centroid läge der Messpunkt oft neben ihm und gäbe schwarze Punkte
    centroid out vec3 vP, vN, vC; centroid out vec2 vA; flat out vec2 vO; // vA: Verschattung, Durchlicht · vO: Fuß
    uint mash(uint h) { h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; return h ^ (h >> 16u); }
    vec3 trio(uint h) { return vec3(h & 1023u, (h >> 10u) & 1023u, (h >> 20u) & 1023u) / 1023.; }
    void main() {
      gl_Position = vec4(2., 2., 2., 1.);
      vP = vN = vC = vec3(0.); vA = vO = vec2(0.);
      int S = int(uR.y), V = 2 * S + 1, M = int(uR.x), b = gl_VertexID / V, v = gl_VertexID % V;
      float t = float(v >> 1) / uR.y, side = v == V - 1 ? 0. : float(v & 1) * 2. - 1.;
      ivec2 c = ivec2(floor(iT.xy / iT.z + .5)) + 4096;
      uint h1 = mash((uint(c.x) * 73856093u) ^ (uint(c.y) * 19349663u) ^ (uint(b) * 83492791u) ^ uint(uR.w)), h2 = mash(h1 + 0x9e3779b9u);
      vec3 r = trio(h1), e = trio(h2);
      vec2 xz = iT.xy + iT.z * (vec2(b % M, b / M) + .02 + .96 * r.xy) / uR.x;
      if (min(xz, uX.zw) != xz || max(xz, uX.xy) != xz) return;
      // Größe auf dem Schirm: Der Ring wächst heraus, ein Halm nach dem andern
      float far = distance(eye.xyz, vec3(xz.x, ground(xz), xz.y)), px = 1. / (fwd.w * far);
      float grow = clamp(1.3 * smoothstep(uR.z, uR.z * 1.6, px) - e.x, 0., .3) / .3;
      if (grow <= 0.) return;
      vec2 uv = mapUV(xz);
      vec4 sk = textureLod(tSkin, uv, 0.), m = textureLod(tKind, vec3(uv, 0.), 0.), s = textureLod(tKind, vec3(uv, 1.), 0.);
      float hw = uW[0].x, wd = uW[0].y, up = length(sk.xy), ear = 0., stiff = 1., bloom = 0., cover = uW[0].z, dry = uW[1].x;
      vec4 n = nz(xz * .55), k = nz(xz * 2.3 + .4);
      vec3 col = turf(xz), top = col;
      // Büschel: hohe und niedrige Stellen, dazwischen Lücken, wenn das Land karg ist
      float patchy = n.g * .55 + k.g * .45;
      hw *= 1. + uW[0].w * (patchy - .5) * 3. + .5 * (r.z - .5);
      if (m.a > .16) {
        Plot q = plot(xz);
        if (textureLod(tKind, vec3(mapUV(q.m), 0.), 0.).a > .5) {
          float l, ed = min(q.d, (m.a - .16) * .5);
          int f = crop(q, l);
          if (ed > .014) {
            if (f == 2) return;
            if (f < 5) {
              xz += q.ax * ((floor(q.y / l + .5) + (e.y - .5) * .34) * l - q.y);
              cover = 1.; dry = .15; patchy = .5;
              float even = .86 + .28 * r.z;
              if (f == 0) { hw = .088 * even; wd *= 1.05; ear = 1.; stiff = .55; col = WHEAT * vec3(.80, .92, .75); top = WHEAT * 1.25; dry = 0.; }
              else if (f == 1) { hw = .078 * even; ear = .8; stiff = .5; col = SEED * .9; top = RAPE * 1.35; dry = 0.; }
              else { hw = .030 * even; wd *= 1.3; stiff = .6; col = SEED * .9; top = SEED * 1.25; }
            } else hw *= .72;
          } else hw *= 1.35; // am Rain bleibt es stehen
        }
      }
      // Wo nichts wächst: Straßen, Höfe, Fels, Strand; an der Kante zum Strand steht Strandhafer
      float y = ground(xz), sand = smoothstep(.10, .45, s.r), can = smoothstep(.62, .38, m.g) * smoothstep(.135, .185, sk.w) * smoothstep(.95, .62, up) * smoothstep(.75, .35, m.b * step(.35, up));
      float dune = sand * smoothstep(.12, .21, y) * smoothstep(.50, .60, n.g * .6 + k.g * .4);
      can *= mix(smoothstep(.20, .26, y), dune, sand);
      if (dune > .01) { hw = mix(hw, .105, sand); dry = mix(dry, .75, sand); stiff = mix(stiff, 1.25, sand); cover = 1.; }
      float wood = smoothstep(.35, .60, m.r);
      can *= mix(1., uW[1].w, wood);
      can *= smoothstep(.98 - cover, 1.08 - cover, patchy * 1.25 - .12);
      if (y < skyC.w + .012 || e.z > can) return;
      // Blumen stehen in Gruppen
      float fl = smoothstep(.55, .70, nz(xz * .31 + .7).g) * (1. - wood) * (1. - sand) * step(ear, .01) * step(stiff, 1.);
      vec3 petal = uY[1 + int(min(2.99, 3. * fract(nz(xz * .17 + .2).r * 3. + .25 * e.y)))];
      if (r.z * .37 + e.y * .63 < uW[1].y * (.12 + fl)) { bloom = 1.; hw *= 1.12; dry = 0.; }
      col = mix(col, mix(uY[0], col, .25), dry * smoothstep(.1, .9, e.y + .3 * (patchy - .5)));
      if (ear < .01) top = col * mix(vec3(1.12, 1.18, 1.02), vec3(1.34, 1.24, .92), r.z);
      float near = smoothstep(150., 420., px); // von weitem sieht man fast nur Spitzen
      col *= mix(vec3(.88), vec3(.62, .66, .62), near);
      vec2 pr = textureLod(tPress, uv, 0.).rg;
      float press = max(pr.r, pr.g * uP);
      hw *= grow * (1. - .90 * press) * mix(.80, 1.12, smoothstep(170., 460., px)) * smoothstep(.12, .45, far);
      // Biegung: jeder ein wenig in seine Richtung, alle mit dem Wind, in Böen, die über das Land laufen
      float a = 6.2832 * (nz(xz * .11).r * 1.6 + e.y * .5), w = length(wind.xy);
      float g = nz(xz * .035 - wind.xy * eye.w * .05).r, g2 = nz(xz * .14 - wind.xy * eye.w * .17 + .3).g;
      vec2 bend = vec2(cos(a), sin(a)) * (.18 + .42 * r.z) * uW[1].z * stiff + wind.xy * (.12 + 1.25 * g * g2) * stiff;
      bend += vec2(cos(a * 3.), sin(a * 2.)) * .07 * w * sin(eye.w * (4. + 3. * r.x) + r.y * 6.2832);
      float L = length(bend);
      bend *= min(1., .92 / max(L, .01));
      L = min(L, .92);
      vec2 look = normalize(xz - eye.xz + 1e-4), sd = normalize(mix(vec2(-look.y, look.x), vec2(-sin(a), cos(a)), .45));
      // Umriss: Halm läuft spitz zu; Ähren und Blüten sitzen oben
      float z = t, wide = 1. - .35 * t;
      if (ear > 0.) wide = t < .3 ? .7 : t < .8 ? mix(.8, 1.7, step(.5, t)) : 0.;
      if (bloom > 0.) { z = t <= 0. ? 0. : t < .5 ? .84 : t < 1. ? .93 : 1.; wide = t <= 0. || (t < .5 && uR.y > 2.) ? .6 : 2.6; }
      wd = max(wd * (.8 + .5 * r.y), (ear + bloom > 0. ? 1. : 1.5) / px) * mix(1., .75, press);
      vec3 P = vec3(xz.x, y - .002, xz.y);
      P.xz += bend * hw * z * z;
      P.y += hw * z * (1. - .42 * L * L * z);
      P.xz += sd * side * wd * .5 * wide;
      vec3 n0 = normalize(vec3(-sk.x, 1.15, -sk.y));
      vN = n0 + vec3(bend.x, 0., bend.y) * -.25 + vec3(sd.x, 0., sd.y) * side * .45;
      vP = P;
      vC = mix(col, top, ear > 0. ? smoothstep(.3, .7, z) : z);
      if (bloom > 0.) vC = z > .9 ? petal : vC;
      vC *= 1. + .5 * (g * g2 - .25) * z * min(1., w * 1.5); // Böen schimmern
      vA = vec2(mix(mix(.75, .34, near), 1., smoothstep(0., .75, z)), .25 + .75 * z);
      vO = xz;
      gl_Position = VP * vec4(P, 1.);
    }`;
  const FS = `
    centroid in vec3 vP, vN, vC; centroid in vec2 vA; flat in vec2 vO; out vec4 o;
    void main() {
      vec3 n = normalize(vN), c = vC * (1. - .26 * gndC.w);
      c = mix(c, vec3(.86, .90, .95), wea.x * .75 * smoothstep(.30, .75, nz(vO * .7).g + .3 * vA.y));
      c = mix(c, vec3(.55, .40, .24), wea.y * .40);
      vec3 l = lits(c, n, vP, mix(.78, .5, gndC.w), 0., vA.x, c * vec3(1.05, 1.15, .45) * vA.y * .8, 0.);
      // Marken und Raster liegen auf dem Gras wie auf dem Boden, je Halm nach seinem Fuß
      o = vec4(haze(fow(hexes(l, vO), vP.xz), vP), 1.);
    }`;
  /** Was je Landschaft wächst: Höhe, Breite, Deckung, Streuung · Anteil Stroh, Blüten, Neigung, Halme im Wald · Farben */
  const KIND = {
    temperate: { a: [0.05, 0.0042, 1, 0.55], b: [0.16, 0.05, 1, 0.45], c: ["#a3994f", "#efeada", "#dcb93a", "#b08fc4"] },
    tropic: { a: [0.066, 0.0064, 1, 0.6], b: [0.12, 0.035, 1.1, 0.5], c: ["#93983f", "#efe3cf", "#e0953c", "#d97a9a"] },
    desert: { a: [0.058, 0.0036, 0.36, 0.9], b: [0.85, 0.004, 1.2, 0.3], c: ["#c2a66a", "#efe3cf", "#d9a83c", "#d9a83c"] },
    arctic: { a: [0.05, 0.0034, 0.38, 0.8], b: [0.9, 0, 1, 0.3], c: ["#a58d58", "#f4f4ee", "#f4f4ee", "#f4f4ee"] },
    volcanic: { a: [0.052, 0.004, 0.5, 0.8], b: [0.6, 0.006, 1.1, 0.6], c: ["#8a7a4c", "#d9a83c", "#c9683f", "#c9683f"] },
  };
  // Ringe: Kachelgröße, Abschnitte je Halm, Bildpunkte je Einheit am äußeren Rand
  const RING = [
    { s: 0.5, seg: 3, px: 290 },
    { s: 1, seg: 2, px: 96 },
    { s: 2, seg: 1, px: 44 },
  ];
  const SIDE = 38; // Halme je Kachelseite in ultra
  const CELL = 0.5, // Raster der bewachsenen Stellen
    LAND = 0.45, // Land liegt zwischen 0,2 und 0,7; Berge tragen kein Gras
    SLACK = 0.15; // so weit darf sich das Blickfeld verschieben, bevor neu ausgewählt wird
  let P = null,
    lawn = null, // { nx, nz, on, box, size }: wo überhaupt etwas wächst
    kind = null,
    press = null; // niedergedrücktes Gras, siehe lay()
  const own = { uR: null }, // je Ring neu besetzt statt neu angelegt
    rings = RING.map((r, i) => ({ ...r, seed: i * 7919, u: new Float32Array(4), n: 0, a: new Float32Array(3 * 256), dirty: false, vao: null, vb: null, eb: null, m: 0, i: 0 }));
  const lin = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));
  if (typeof GL != "undefined") {
    P = GL.prog("meadow", VS(), FS, {}, { solid: 1 });
    GL.keep(() => {
      for (const r of rings) r.vao = null;
      if (press) press.t = null;
    });
  }
  /** Neue Karte oder neues Gelände. size: Weite der Karte in Einheiten, box: Block, grows(x, z): Kann am Ort etwas wachsen? */
  function plan(biome, size, box, grows) {
    kind = KIND[biome] || KIND.temperate;
    kind.y = kind.y || new Float32Array(kind.c.flatMap(lin));
    kind.w = kind.w || new Float32Array([...kind.a, ...kind.b]);
    const nx = Math.ceil((box[2] - box[0]) / CELL),
      nz = Math.ceil((box[3] - box[1]) / CELL),
      on = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++)
        for (let k = 0; k < 9 && !on[j * nx + i]; k++) on[j * nx + i] = grows(box[0] + (i + (k % 3) * 0.5) * CELL, box[1] + (j + Math.floor(k / 3) * 0.5) * CELL) ? 1 : 0;
    lawn = { nx, nz, on, box, size };
    spot[3] = 0;
    for (const r of rings) {
      r.i0 = Math.floor(box[0] / r.s);
      r.j0 = Math.floor(box[1] / r.s);
      r.ni = Math.ceil(box[2] / r.s) - r.i0;
      r.nj = Math.ceil(box[3] / r.s) - r.j0;
      r.on = new Uint8Array(r.ni * r.nj);
      for (let q = 0; q < r.on.length; q++) r.on[q] = alive(r.i0 + (q % r.ni), r.j0 + Math.floor(q / r.ni), r.s / CELL) ? 1 : 0;
    }
  }
  /** Wächst in der Kachel i, j mit k Zellen Kantenlänge etwas? */
  const alive = (i, j, k) => {
    const { nx, nz, on, box } = lawn,
      a0 = Math.max(0, Math.floor((i * k * CELL - box[0]) / CELL)),
      a1 = Math.min(nx, a0 + k + 1),
      b0 = Math.max(0, Math.floor((j * k * CELL - box[1]) / CELL)),
      b1 = Math.min(nz, b0 + k + 1);
    for (let b = b0; b < b1; b++) for (let a = a0; a < a1; a++) if (on[b * nx + a]) return true;
    return false;
  };
  const side = new Float32Array(20), // Ebenen des Blickfelds, nach innen zeigend
    next = new Float32Array(20), // dieselben für das laufende Bild
    spot = new Float32Array(4); // Auge, Bildpunkte je Einheit im Abstand 1
  /** Wählt die Kacheln für die Kamera: erst die großen, in jeder sichtbaren die kleineren. */
  function frame(cam) {
    if (!lawn || !cam || !GL.q.grass) return;
    const { eye, vp } = cam,
      { box } = lawn,
      f = (GL.h * GL.q.scale) / (2 * Math.tan(cam.fov / 2));
    // Wie weit hat sich das Blickfeld über der Karte verschoben? Am weitesten an einer ihrer Ecken
    let off = Math.hypot(eye[0] - spot[0], eye[1] - spot[1], eye[2] - spot[2]) + 30 * Math.abs(f / spot[3] - 1);
    for (let k = 0; k < 5; k++) {
      const e = k >> 1,
        s = k & 1 ? -1 : 1,
        o = k * 4,
        l = 1 / Math.hypot(vp[3] + s * vp[e], vp[7] + s * vp[4 + e], vp[11] + s * vp[8 + e]);
      for (let c = 0; c < 4; c++) next[o + c] = (vp[c * 4 + 3] + s * vp[c * 4 + e]) * l;
      for (let q = 0; q < 4; q++)
        off = Math.max(off, Math.abs((next[o] - side[o]) * box[q & 2] + (next[o + 1] - side[o + 1]) * LAND + (next[o + 2] - side[o + 2]) * box[1 + 2 * (q & 1)] + next[o + 3] - side[o + 3]));
    }
    if (off < SLACK) return;
    side.set(next);
    spot.set(eye);
    spot[3] = f;
    for (const r of rings) {
      r.R = f / r.px + r.s * 0.71 + SLACK;
      r.g = r.s * 0.71 + 0.3 + SLACK; // Halme ragen auf, und das Land ist nicht überall gleich hoch
      r.n = 0;
      r.dirty = true;
    }
    const r = rings[2];
    for (let j = Math.max(r.j0, Math.floor((eye[2] - r.R) / r.s)); j < Math.min(r.j0 + r.nj, (eye[2] + r.R) / r.s); j++)
      for (let i = Math.max(r.i0, Math.floor((eye[0] - r.R) / r.s)); i < Math.min(r.i0 + r.ni, (eye[0] + r.R) / r.s); i++) tile(2, i, j);
  }
  /** Nimmt die Kachel i, j des Rings l auf, wenn man sie sieht, und fragt dann ihre vier Teile im nächstfeineren Ring. */
  function tile(l, i, j) {
    const r = rings[l],
      a = i - r.i0,
      b = j - r.j0,
      x = (i + 0.5) * r.s,
      z = (j + 0.5) * r.s,
      d = Math.hypot(x - spot[0], LAND - spot[1], z - spot[2]);
    if (d > r.R || a < 0 || b < 0 || a >= r.ni || b >= r.nj || !r.on[b * r.ni + a]) return;
    for (let k = 0; k < 20; k += 4) if (side[k] * x + side[k + 1] * LAND + side[k + 2] * z + side[k + 3] < -r.g) return;
    if ((r.n + 1) * 3 > r.a.length) {
      const q = new Float32Array(r.a.length * 2);
      q.set(r.a);
      r.a = q;
    }
    r.a[r.n * 3] = i * r.s;
    r.a[r.n * 3 + 1] = j * r.s;
    r.a[r.n * 3 + 2] = r.s;
    r.n++;
    if (l && d < rings[l - 1].R + 0.36 * r.s) for (let q = 0; q < 4; q++) tile(l - 1, 2 * i + (q & 1), 2 * j + (q >> 1));
  }
  // ---------- Niedergedrücktes Gras ----------
  // Zwei Abdrücke je Stelle: Körper hinterlassen eine Spur, die sich langsam aufrichtet; Standringe halten das Gras auf der Karte
  // kurz, damit man sie lesen kann, im Film blendet uP sie aus. Gerechnet wird zwanzigmal in der Sekunde und nur in wachen Blöcken:
  // Wach macht eine Figur, die kommt, geht oder fährt. Wo sich nichts mehr ändert, schläft der Block ein.
  const K = 8, // Kante eines Blocks in Stützstellen, etwa eine Einheit
    CLOSE = 70; // Bildpunkte je Einheit, ab denen man Spuren erkennt
  let wait = 0;
  /** Leere Trittkarte. v: Abdrücke, b: dasselbe als Bytes, on, live, n: wache Blöcke, was: ihre Summen, who: Figur → Abdruck, t: Textur */
  function lay() {
    const HX = Math.sqrt(3),
      W = lawn.size[0] + 2 * HX, // dieselbe Fläche wie mapUV()
      H = lawn.size[1] + 3,
      bx = Math.ceil(W),
      bz = Math.ceil(H),
      m = bx * bz;
    if (press && press.t) GL.gl.deleteTexture(press.t);
    press = { lawn, HX, W, H, bx, bz, nx: bx * K, nz: bz * K, v: new Float32Array(m * K * K * 2), b: new Uint8Array(m * K * K * 2), on: new Uint8Array(m), live: new Int32Array(m), was: new Float32Array(m), n: 0, who: new Map(), beat: 0, ring: 1, t: null };
  }
  /** Erster Wert des Blocks q. */
  const first = (q) => (Math.floor(q / press.bx) * K * press.nx + (q % press.bx) * K) * 2;
  /** Weckt die Blöcke unter dem Abdruck r. */
  function wake(r) {
    const P = press,
      R = Math.max(r.body, r.ring) + 0.14,
      col = (x, o, w, n) => Math.min(n - 1, Math.max(0, Math.floor(((x + o) / w) * n)));
    for (let j = col(r.z - R, 1.5, P.H, P.bz); j <= col(r.z + R, 1.5, P.H, P.bz); j++)
      for (let i = col(r.x - R, P.HX, P.W, P.bx); i <= col(r.x + R, P.HX, P.W, P.bx); i++)
        if (!P.on[j * P.bx + i]) (P.on[j * P.bx + i] = 1), (P.live[P.n++] = j * P.bx + i);
  }
  /** Sieht man die Stelle, und so nah, dass man Halme erkennt? */
  function near(x, z) {
    if (Math.hypot(x - spot[0], LAND - spot[1], z - spot[2]) * CLOSE > spot[3]) return false;
    for (let k = 0; k < 20; k += 4) if (side[k] * x + side[k + 1] * LAND + side[k + 2] * z + side[k + 3] < -1.3 - SLACK) return false;
    return true;
  }
  /** Wächst im Umkreis einer Einheit Gras? */
  function turfy(x, z) {
    const { nx, nz, on, box } = lawn;
    for (let k = 0; k < 9; k++) {
      const i = Math.floor((x + (k % 3) - 1 - box[0]) / CELL),
        j = Math.floor((z + Math.floor(k / 3) - 1 - box[1]) / CELL);
      if (i >= 0 && j >= 0 && i < nx && j < nz && on[j * nx + i]) return true;
    }
    return false;
  }
  /** Vergleicht eine Figur mit ihrem Abdruck und weckt, was sich ändert. */
  function look(f) {
    const P = press;
    if (f.alpha <= 0.4 || f.dead) return;
    let r = P.who.get(f);
    const see = near(f.x, f.z);
    if (!r && !see) return;
    if (!r) P.who.set(f, (r = { x: 1e9, z: 0, body: 0, ring: 0, soft: 1, turf: false, beat: 0 }));
    r.beat = P.beat;
    if (!see) return; // bleibt, wie es war, bis man wieder hinsieht
    const m = f.q.m,
      body = f.y > 0.9 ? 0 : m.squad ? 0.36 : (m.len || 0.8) * 0.4,
      ring = f.u && f.u.c2 != null ? 1.12 : 0.76;
    if (Math.abs(r.x - f.x) + Math.abs(r.z - f.z) < 0.02 && r.body == body && r.ring == ring) return;
    if (r.turf) wake(r);
    r.x = f.x;
    r.z = f.z;
    r.body = body;
    r.ring = ring;
    r.soft = m.squad ? 0.5 : 1;
    r.turf = turfy(f.x, f.z);
    if (r.turf) wake(r);
  }
  /** Trägt den Abdruck r ein; ist die Figur fort, weckt er seine Blöcke ein letztes Mal. */
  function stamp(r, f) {
    const P = press;
    if (r.beat != P.beat) {
      if (r.turf) wake(r);
      return void P.who.delete(f);
    }
    if (!r.turf || !P.n) return;
    const { nx, nz, v } = P,
      R = Math.max(r.body, r.ring) + 0.12,
      sx = P.W / nx,
      sz = P.H / nz,
      i0 = Math.max(0, Math.ceil((r.x - R + P.HX) / sx - 0.5)),
      i1 = Math.min(nx - 1, (r.x + R + P.HX) / sx - 0.5),
      j0 = Math.max(0, Math.ceil((r.z - R + 1.5) / sz - 0.5)),
      j1 = Math.min(nz - 1, (r.z + R + 1.5) / sz - 0.5);
    for (let j = j0; j <= j1; j++) {
      const z = (j + 0.5) * sz - 1.5 - r.z,
        row = Math.floor(j / K) * P.bx;
      for (let i = i0; i <= i1; i++) {
        if (!P.on[row + Math.floor(i / K)]) continue;
        const x = (i + 0.5) * sx - P.HX - r.x,
          d = Math.sqrt(x * x + z * z),
          o = (j * nx + i) * 2,
          a = r.body ? r.soft * Math.min(1, Math.max(0, (r.body - d) / 0.1 + 1)) : 0,
          b = 0.72 * Math.min(1, Math.max(0, (r.ring - d) / 0.12 + 1));
        if (a > v[o]) v[o] = a;
        if (b > v[o + 1]) v[o + 1] = b;
      }
    }
  }
  /** Gras unter Figuren niederdrücken, hinter ihnen richtet es sich wieder auf. units: Map oder Liste von Figuren { x, y, z, q };
      open: 0 Karte … 1 Szene, dort halten sich Spuren länger. */
  function tread(dt, units, open) {
    if (!lawn || !GL.q.grass) return;
    if (!press || press.lawn != lawn) lay();
    const P = press;
    P.ring = 1 - open;
    wait += dt;
    if (wait < 0.05 || !(rings[0].n + rings[1].n + rings[2].n)) return;
    const trail = Math.exp(-wait * (open > 0.5 ? 0.22 : 1.1)),
      ring = Math.exp(-wait * 1.1);
    wait = 0;
    P.beat++;
    if (units) units.forEach(look);
    // Erst sinken lassen, dann eintragen: Unter einer stehenden Figur kommt wieder derselbe Wert heraus
    const { v, b, nx } = P;
    for (let k = 0; k < P.n; k++) {
      let s = 0;
      for (let j = 0, o = first(P.live[k]); j < K; j++, o += nx * 2)
        for (let i = 0; i < K * 2; i++) {
          const x = v[o + i];
          if (x > 0) (s += x), (v[o + i] = x < 0.004 ? 0 : x * (i & 1 ? ring : trail));
        }
      P.was[k] = s;
    }
    const all = P.n; // was stamp() jetzt noch weckt, kommt beim nächsten Mal dran
    P.who.forEach(stamp);
    let n = 0,
      x0 = 1e9,
      x1 = -1,
      z0 = 1e9,
      z1 = -1; // Rechteck um alles Geänderte: ein Auftrag an die Grafikkarte statt vieler kleiner
    for (let k = 0; k < P.n; k++) {
      const q = P.live[k];
      if (k < all) {
        let s = 0,
          d = false;
        for (let j = 0, o = first(q); j < K; j++, o += nx * 2)
          for (let i = 0; i < K * 2; i++) {
            const x = v[o + i],
              y = (x * 255) | 0;
            s += x;
            if (y != b[o + i]) (d = true), (b[o + i] = y);
          }
        if (d) {
          const i = q % P.bx,
            j = Math.floor(q / P.bx);
          x0 = Math.min(x0, i);
          x1 = Math.max(x1, i);
          z0 = Math.min(z0, j);
          z1 = Math.max(z1, j);
        } else if (Math.abs(s - P.was[k]) < 1e-4) {
          P.on[q] = 0;
          continue;
        }
      }
      P.was[n] = P.was[k];
      P.live[n++] = q;
    }
    P.n = n;
    if (x1 < 0 || !P.t) return;
    const gl = GL.gl;
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, P.t);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, nx);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0 * K, z0 * K, (x1 - x0 + 1) * K, (z1 - z0 + 1) * K, gl.RG, gl.UNSIGNED_BYTE, b, (z0 * nx + x0) * K * 2);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
  }
  /** Netz eines Rings: nur Nummern der Ecken, für m x m Halme. */
  function wire(r, m) {
    const gl = GL.gl,
      V = 2 * r.seg + 1,
      I = [];
    for (let b = 0; b < m * m; b++) {
      const o = b * V;
      for (let k = 0; k < r.seg - 1; k++) I.push(o + 2 * k, o + 2 * k + 1, o + 2 * k + 3, o + 2 * k, o + 2 * k + 3, o + 2 * k + 2);
      I.push(o + V - 3, o + V - 2, o + V - 1);
    }
    r.m = m;
    r.i = I.length;
    r.u.set([m, r.seg, r.px, r.seed]);
    if (r.vao) gl.deleteVertexArray(r.vao), gl.deleteBuffer(r.vb), gl.deleteBuffer(r.eb); // andere Güte, andere Zahl der Halme
    r.vao = gl.createVertexArray();
    r.vb = gl.createBuffer();
    r.eb = gl.createBuffer();
    gl.bindVertexArray(r.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.eb);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(I), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, r.vb);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    r.dirty = true;
  }
  /** Zeichnet die Wiese im laufenden Durchgang; o: Uniforms des Bodens. */
  function draw(o) {
    if (!lawn || !GL.q.grass) return;
    const gl = GL.gl,
      m = Math.round(SIDE * Math.sqrt(GL.q.grass));
    let on = false;
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      if (!r.n) continue;
      if (!on) {
        if (!press || press.lawn != lawn) lay();
        if (!press.t) press.t = GL.tex({ w: press.nx, h: press.nz, fmt: "rg8", data: press.b });
        GL.bind(24, press.t);
        P.use().set({ ...o, tPress: 24, uP: press.ring, uW: kind.w, uY: kind.y });
        gl.disable(gl.CULL_FACE);
        on = true;
      }
      if (!r.vao || r.m != m) wire(r, m);
      gl.bindVertexArray(r.vao);
      if (r.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, r.vb);
        gl.bufferData(gl.ARRAY_BUFFER, r.a, gl.DYNAMIC_DRAW, 0, r.n * 3);
        r.dirty = false;
      }
      own.uR = r.u;
      P.set(own);
      gl.drawElementsInstanced(gl.TRIANGLES, r.i, gl.UNSIGNED_SHORT, 0, r.n);
    }
    if (!on) return;
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }
  /** Gezeichnete Dreiecke, für Messungen. */
  const count = () => rings.reduce((n, r) => n + (r.n * r.i) / 3, 0);
  /** Für Prüfungen: gewählte Kacheln [x, z, Größe]; Abdruck am Ort [Spur, Standring, wache Blöcke]. */
  const tiles = () => rings.flatMap((r) => Array.from({ length: r.n }, (_, i) => [...r.a.subarray(i * 3, i * 3 + 3)]));
  const trace = (x, z) => {
    const o = (Math.floor(((z + 1.5) / press.H) * press.nz) * press.nx + Math.floor(((x + press.HX) / press.W) * press.nx)) * 2;
    return [press.v[o], press.v[o + 1], press.n];
  };
  return { plan, frame, tread, draw, count, tiles, trace };
})();
