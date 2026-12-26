// Effekte: Mündungsfeuer, Geschosse, Explosionen, Wasser, Rauch, Trümmer, Wetter, Bodenspuren.
//
//   Fx.init()                 einmal nach GL.init()
//   Fx.frame(dt, cam, env)    je Bild vor GL.frame(): die einzige Uhr. dt = 0 hält an, großes dt spult vor.
//   Fx.cast() solid() blend() zeichnen im jeweiligen Durchlauf von GL.frame()
//   Fx.clear(keep, drop)      räumt alles ab und erfüllt offene Versprechen (Wetter bleibt, mit keep auch Bodenspuren);
//                             drop: Versprechen vergessen statt erfüllen, wenn niemand mehr auf sie wartet
//   Fx.crush(x, z)            drückt ein Wrack an dieser Stelle platt, weil dort jemand auftaucht
//
//   Fx.burst(art, [x, y, z], { size, dir: [x, y, z], col: [r, g, b] linear, n })
//     muzzle (dir) · blast big fireball (entscheiden nach Untergrund) · splash foam spray (dir) ripple · dust smoke ·
//     sparks (dir) debris hit (dir) flak · heal capture (col) coins cp levelup rise box land · emp sonar
//   Fx.shot(art, von, nach, { ms, n, gap }) → Versprechen, erfüllt beim letzten Einschlag nach ms
//     mg cannon heavy shell rocket missile flak bomb torpedo depth grenade strike bite
//     von = Mündung, nach = getroffener Punkt. Seine Höhe entscheidet über Wasser: mehr als 0,1 über dem Spiegel ist
//     ein Treffer am Schiff (Feuer und Gischt), sonst schlägt es ins Wasser (Fontäne). Mehr als 0,8 über Grund: Luft.
//   Fx.emit(kennung, art, [x, y, z] | null, { size, col, dir, yaw })   Dauerquelle, jedes Bild nachführen; null beendet
//     smoke fire exhaust chimney steam sparks (nach Zeit) · beacon (dir; je Bild) · wake foam dust contrail (nach gefahrenem Weg)
//   Fx.weather(art, 0..1, sofort)   clear rain storm fog snow dust; blendet weich über. Sturm schickt selbst Blitze.
//   Fx.mark(art, x, z, { size, rot })   crater scorch track wreck; über der Obergrenze verblassen die ältesten.
//                             Wer beim Fahren staubt (emit dust), drückt ein Wrack unter sich platt.
//   Fx.bolt(x, z)             Blitz; Fx.onbolt = (x, z) => … meldet jeden Blitz (für den Donner)
//   Fx.flash Fx.shake         0..1 für env.flash und die Kamera
//   Fx.soil = [r, g, b]       Farbe von Staub und Erde (linear), passend zur Landschaft
//
// Rechnen und Zeichnen sind getrennt: frame() läuft ohne WebGL (Tests), nur init/cast/solid/blend brauchen es.
const Fx = (() => {
  const { M4, V3 } = GL;

  // ---------- Zufall, Umgebung ----------
  let rs = 1,
    now = 0,
    clock = 0, // Zeit des gerade laufenden Ereignisses, damit Folgen exakt daran anschließen
    sky = { sun: [0.4, 0.8, 0.3], wind: [0.4, 0.22], water: 0, night: 0 },
    eye = null; // Kamera
  /** Eigener Zufall, mit Fx.seed(n) wiederholbar. */
  const rnd = () => {
      rs = (rs + 0x6d2b79f5) >>> 0;
      let t = Math.imul(rs ^ (rs >>> 15), rs | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    rr = (a, b) => a + (b - a) * rnd(),
    pm = (a) => (rnd() * 2 - 1) * a,
    sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const land = (x, z) => (typeof Terrain != "undefined" && Terrain.h && Terrain.h(x, z)) || 0,
    sea = () => sky.water ?? 0,
    wet = (x, z) => land(x, z) < sea() - 0.03,
    top = (x, z) => Math.max(land(x, z), sea());

  // ---------- Partikel ----------
  // Ein Feldpuffer mit S Werten je Partikel; tote werden durch das letzte ersetzt.
  //  0 Ort · 3 Geschwindigkeit · 6 Alter (negativ: wartet) · 7 Lebensdauer · 8 Größe Anfang, 9 Ende, 10 Verlauf
  // 11 Drehung, 12 Drehgeschwindigkeit · 13 Schwerkraft, 14 Luftwiderstand, 15 Windmitnahme, 16 Unruhe
  // 17 Farbe, 20 Deckkraft · 21 Hitze, 22 Abkühlung · 23 Form · 24 Zufall · 25 additiv · 26 Streckung (s)
  // 27 Einblenden, 28 Ausblenden (Anteil) · 29 Boden: 1 springt, 2 endet dort · 30 Wirbelring (Nummer + 1) · 31 Rang
  // 32 Sonnenseite der Wolke 0..1 · 33 Vorschub zum Auge (Halbmesser) · 34 zusätzliche Streckung nach oben
  // Windmitnahme −1 heißt: steht still, die Geschwindigkeit ist dann nur die Achse (Stichflamme, Blitz, Lichtsäule)
  const S = 35,
    MAX = Math.max(...Object.values(GL.LV).map((l) => l.parts)),
    P = new Float32Array(MAX * S),
    F = { pyro: 0, puff: 1, wisp: 2, spray: 3, flame: 4, flash: 5, spark: 6, glow: 7, jet: 8, beam: 9, glint: 10, plus: 11, shaft: 12, ring: 13, ray: 14 };
  let np = 0;
  const SIN = Float32Array.from({ length: 256 }, (_, i) => Math.sin((i / 256) * 6.283185)),
    wave = (x) => SIN[(x * 40.74) & 255];
  /** Partikel im Stil st: Ort, Geschwindigkeit, Lebensdauer, Größe Anfang und Ende, Wartezeit, Stärke, Farbe. */
  function part(st, x, y, z, vx, vy, vz, life, r0, r1, wait = 0, k = 1, col = st.col) {
    const cap = Math.min(MAX, GL.q.parts),
      pr = st.pr ?? 1;
    let i = np;
    if (np >= cap) {
      // Voll: das entbehrlichste von einigen zufälligen weicht
      let b = 9;
      for (let j = 0; j < 6; j++) {
        const c = (rnd() * np) | 0,
          v = P[c * S + 31] - P[c * S + 6] / P[c * S + 7];
        if (v < b) {
          b = v;
          i = c;
        }
      }
      if (b > pr) return -1;
    } else np++;
    const o = i * S,
      v = 1 + pm(st.var || 0),
      late = now - clock; // so lange ist das auslösende Ereignis schon her
    P[o] = x + vx * late;
    P[o + 1] = y + vy * late;
    P[o + 2] = z + vz * late;
    P[o + 3] = vx;
    P[o + 4] = vy;
    P[o + 5] = vz;
    P[o + 6] = late - wait;
    P[o + 7] = life;
    P[o + 8] = r0;
    P[o + 9] = r1;
    P[o + 10] = st.grow || 1;
    P[o + 11] = st.rot ?? rnd() * 6.283;
    P[o + 12] = pm(st.spin || 0);
    P[o + 13] = st.g || 0;
    P[o + 14] = st.drag || 0;
    P[o + 15] = st.wind || 0;
    P[o + 16] = st.turb || 0;
    P[o + 17] = col[0] * v;
    P[o + 18] = col[1] * v;
    P[o + 19] = col[2] * v;
    P[o + 20] = (st.a ?? 1) * (st.heat ? 1 : k);
    P[o + 21] = (st.heat || 0) * k;
    P[o + 22] = st.cool || 0;
    P[o + 23] = st.f;
    P[o + 24] = rnd();
    P[o + 25] = st.add || 0;
    P[o + 26] = st.len || 0;
    P[o + 27] = st.in ?? 0.08;
    P[o + 28] = st.out ?? 0.5;
    P[o + 29] = st.hit || 0;
    P[o + 30] = 0;
    P[o + 31] = pr;
    P[o + 32] = 0.5; // Sonnenseite der Wolke, siehe cloud()
    P[o + 33] = st.push ?? 0.7;
    P[o + 34] = st.up || 0;
    return o;
  }
  /** Merkt sich, ob das Partikel auf der Sonnenseite seiner Wolke liegt: d = Richtung von der Wolkenmitte. */
  const side = (o, dx, dy, dz) => {
    if (o >= 0) P[o + 32] = sat(0.5 + 0.5 * (dx * sky.sun[0] + dy * sky.sun[1] + dz * sky.sun[2]));
  };
  function move(dt) {
    const wx = sky.wind[0],
      wz = sky.wind[1];
    for (let i = 0; i < np; ) {
      const o = i * S,
        t = (P[o + 6] += dt);
      if (t >= P[o + 7]) {
        if (--np > i) P.copyWithin(o, np * S, np * S + S);
        continue;
      }
      i++;
      if (t < 0) continue;
      const w = P[o + 15];
      if (w < 0) continue;
      const k = 1 / (1 + P[o + 14] * dt),
        tu = P[o + 16];
      let vx = wx * w + (P[o + 3] - wx * w) * k,
        vy = P[o + 4] * k - P[o + 13] * dt,
        vz = wz * w + (P[o + 5] - wz * w) * k;
      if (tu) {
        const s = P[o + 24] * 37 + t * 1.3,
          x = P[o] * 1.9,
          y = P[o + 1] * 2.3,
          z = P[o + 2] * 2.1;
        vx += (wave(y + s + 9) + wave(z * 1.7 - s + 9)) * tu * dt;
        vy += (wave(x + s + 9) + wave(z - s * 1.4 + 9)) * tu * 0.6 * dt;
        vz += (wave(x * 1.6 - s + 9) + wave(y + s * 0.7 + 9)) * tu * dt;
      }
      const f = P[o + 30];
      if (f) {
        // Wirbelring: innen hinauf, außen hinab
        const R = rings[f - 1];
        if (R) {
          const dx = P[o] - R.x,
            dz = P[o + 2] - R.z,
            q = Math.hypot(dx, dz) || 1e-3,
            a = q - R.r,
            b = P[o + 1] - R.y,
            m = R.w / (R.c * R.c + a * a + b * b),
            e = 1 - Math.exp(-dt * 7);
          vx += ((b * m * dx) / q - vx) * e;
          vz += ((b * m * dz) / q - vz) * e;
          vy += (R.v - a * m - vy) * e;
        }
      }
      P[o] += vx * dt;
      P[o + 1] += vy * dt;
      P[o + 2] += vz * dt;
      P[o + 11] += P[o + 12] * dt;
      const h = P[o + 29];
      if (h && vy < 0 && P[o + 1] < 2.4) {
        const g = top(P[o], P[o + 2]);
        if (P[o + 1] < g) {
          if (h == 2 || g <= sea() + 0.001) P[o + 6] = P[o + 7]; // verlischt
          else {
            P[o + 1] = g + 0.005;
            vy *= -0.35;
            vx *= 0.55;
            vz *= 0.55;
          }
        }
      }
      P[o + 3] = vx;
      P[o + 4] = vy;
      P[o + 5] = vz;
    }
  }
  // Wirbelringe treiben die Kappe eines Feuerpilzes: innen steigt es auf, außen rollt es hinab
  const rings = [];
  let nr = 0;
  /** Neuer Ring: Höhe y, Halbmesser r, Kern c, Drehung w, Steigen v. Liefert die Nummer für P[30]. */
  function vortex(x, y, z, r, c, w, v) {
    const i = nr++ % 8;
    rings[i] = { x, y, z, r, c, w, v };
    return i + 1;
  }
  function whirl(dt) {
    for (const R of rings) {
      R.x += sky.wind[0] * 0.5 * dt;
      R.z += sky.wind[1] * 0.5 * dt;
      R.y += R.v * dt;
      R.r += R.r * 0.22 * dt;
      R.v *= Math.exp(-dt * 0.9);
      R.w *= Math.exp(-dt * 0.55);
    }
  }

  // ---------- Reihenfolge und Zeichenpuffer ----------
  const IS = 20,
    I = new Float32Array(MAX * IS),
    DZ = new Float32Array(MAX),
    ID = new Uint16Array(MAX),
    BK = 1024,
    CT = new Uint32Array(BK + 1);
  let ni = 0,
    fresh = false;
  /** Schreibt alle sichtbaren Partikel von hinten nach vorn in den Zeichenpuffer. */
  function sort() {
    const e = eye ? eye.eye : [0, 20, 20],
      a = eye ? eye.at : [0, 0, 0],
      f = V3.norm(V3.sub(a, e));
    let lo = 1e9,
      hi = -1e9;
    ni = 0;
    for (let i = 0; i < np; i++) {
      const o = i * S;
      if (P[o + 6] < 0) continue;
      const d = (P[o] - e[0]) * f[0] + (P[o + 1] - e[1]) * f[1] + (P[o + 2] - e[2]) * f[2];
      DZ[i] = d;
      if (d < lo) lo = d;
      if (d > hi) hi = d;
      ni++;
    }
    const m = (BK - 1) / Math.max(1e-6, hi - lo);
    CT.fill(0);
    for (let i = 0; i < np; i++) if (P[i * S + 6] >= 0) CT[((hi - DZ[i]) * m) | 0]++;
    let s = 0;
    for (let i = 0; i < BK; i++) {
      const c = CT[i];
      CT[i] = s;
      s += c;
    }
    for (let i = 0; i < np; i++) if (P[i * S + 6] >= 0) ID[CT[((hi - DZ[i]) * m) | 0]++] = i;
    for (let j = 0; j < ni; j++) {
      const o = ID[j] * S,
        k = j * IS,
        t = P[o + 6],
        q = t / P[o + 7],
        u = 1 - q,
        g = P[o + 10];
      const fi = P[o + 27],
        fo = P[o + 28],
        b = Math.min(1, fi > 0 ? q / fi : 1, fo > 0 ? u / fo : 1),
        l = P[o + 26];
      let x = P[o],
        y = P[o + 1],
        z = P[o + 2],
        ax = 0,
        ay = 0,
        az = 0;
      if (l) {
        ax = P[o + 3] * l;
        ay = (P[o + 4] + P[o + 34]) * l;
        az = P[o + 5] * l;
        // Striche ziehen nach, anfangs nicht weiter als bis zum Ursprung
        const c = P[o + 15] < 0 ? 1 : Math.min(1, t / l);
        ax *= c;
        ay *= c;
        az *= c;
        x -= ax * 0.5;
        y -= ay * 0.5;
        z -= az * 0.5;
      }
      I[k] = x;
      I[k + 1] = y;
      I[k + 2] = z;
      I[k + 3] = P[o + 8] + (P[o + 9] - P[o + 8]) * (g == 1 ? q : q ** g);
      I[k + 4] = ax;
      I[k + 5] = ay;
      I[k + 6] = az;
      I[k + 7] = P[o + 11];
      I[k + 8] = P[o + 17];
      I[k + 9] = P[o + 18];
      I[k + 10] = P[o + 19];
      I[k + 11] = P[o + 20] * b * b * (3 - 2 * b);
      I[k + 12] = P[o + 23];
      I[k + 13] = q;
      I[k + 14] = P[o + 21] ? P[o + 21] * Math.exp(-P[o + 22] * t) : 0;
      I[k + 15] = P[o + 24];
      I[k + 16] = P[o + 25];
      I[k + 17] = P[o + 32];
      I[k + 18] = P[o + 33];
      I[k + 19] = t;
    }
    fresh = true;
  }

  // ---------- Atlas: Rauchballen, Schwaden, Gischt ----------
  // Je Folge 16 Bilder ihrer Entwicklung. Ebene n: Licht von rechts, oben, vorn und Deckkraft;
  // Ebene n + 64: Licht von links, unten, hinten und Glut im Inneren.
  const SEQ = 16;
  /** Kachelbarer Rauschkörper n³: r weiche Wolke, g große Ballen, b kleine Ballen, a feine Wolke. */
  function volume(n) {
    let s = 4711;
    const R = () => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        return (s >>> 0) / 4294967296;
      },
      N = n * n * n,
      out = new Uint8Array(N * 4),
      soft = (c) => {
        const L = Float32Array.from({ length: c * c * c }, R),
          o = new Float32Array(N),
          f = (x) => {
            const u = (x / n) * c,
              i = u | 0,
              t = u - i;
            return [i, (i + 1) % c, t * t * (3 - 2 * t)];
          };
        for (let z = 0, k = 0; z < n; z++) {
          const [z0, z1, tz] = f(z);
          for (let y = 0; y < n; y++) {
            const [y0, y1, ty] = f(y),
              a = (z0 * c + y0) * c,
              b = (z0 * c + y1) * c,
              d = (z1 * c + y0) * c,
              e = (z1 * c + y1) * c;
            for (let x = 0; x < n; x++, k++) {
              const [x0, x1, tx] = f(x),
                m = (p) => L[p + x0] + (L[p + x1] - L[p + x0]) * tx,
                p = m(a) + (m(b) - m(a)) * ty,
                q = m(d) + (m(e) - m(d)) * ty;
              o[k] = p + (q - p) * tz;
            }
          }
        }
        return o;
      },
      cells = (c) => {
        const L = Float32Array.from({ length: c * c * c * 3 }, () => 0.15 + 0.7 * R()),
          o = new Float32Array(N);
        for (let z = 0, k = 0; z < n; z++)
          for (let y = 0; y < n; y++)
            for (let x = 0; x < n; x++, k++) {
              const u = (x / n) * c,
                v = (y / n) * c,
                w = (z / n) * c,
                i0 = Math.floor(u - 0.5),
                j0 = Math.floor(v - 0.5),
                l0 = Math.floor(w - 0.5);
              let d = 9;
              for (let l = l0; l < l0 + 2; l++)
                for (let j = j0; j < j0 + 2; j++)
                  for (let i = i0; i < i0 + 2; i++) {
                    const p = ((((l + c) % c) * c + ((j + c) % c)) * c + ((i + c) % c)) * 3,
                      e = (i + L[p] - u) ** 2 + (j + L[p + 1] - v) ** 2 + (l + L[p + 2] - w) ** 2;
                    if (e < d) d = e;
                  }
              o[k] = Math.max(0, 1 - Math.sqrt(d));
            }
        return o;
      },
      a4 = soft(4),
      a8 = soft(8),
      a16 = soft(16),
      c4 = cells(4),
      c8 = cells(8);
    for (let k = 0; k < N; k++) {
      out[k * 4] = (a4[k] * 0.55 + a8[k] * 0.3 + a16[k] * 0.15) * 255;
      out[k * 4 + 1] = c4[k] * 255;
      out[k * 4 + 2] = c8[k] * 255;
      out[k * 4 + 3] = (a8[k] * 0.6 + a16[k] * 0.4) * 255;
    }
    return out;
  }
  const pBake = GL.prog(
    "fx-atlas",
    `out vec2 uv; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`,
    `in vec2 uv; layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB;
    uniform highp sampler3D t3;
    uniform vec4 at;       // Folge, Zeit 0..1, Zufall, Dichte
    uniform int nz_, nd, nk; // Schritte längs, Richtungen, Schritte zum Licht (als Uniform, sonst rollt D3D alles aus)
    uniform vec3 dir[6];
    uniform vec2 far[4];
    vec4 v3(vec3 p) { return textureLod(t3, p, 0.); }
    float hot; // Glut am zuletzt befragten Ort
    float dens(vec3 p) {
      hot = 0.;
      float r = length(p), s = at.y;
      if (r > .99) return 0.;
      vec3 n = p / max(r, .001), sd = vec3(at.z, at.z * 1.7, at.z * 2.3), q;
      float w, d;
      if (at.x < .5) {
        // Feuerball: feste Ballen wie Blumenkohl, wandern nach außen, zerfallen zuletzt
        q = n * (.27 - .06 * s) + p * .07 + sd;
        w = v3(q).g * .62 + v3(q * 1.27 + .31).b * .34 + v3(q * 2.7 + .77).b * .16;
        hot = smoothstep(.30, .74, 1. - w) * (1. - smoothstep(.45, 1., r)) * 1.5;
        d = clamp((.70 + .48 * v3(n * .10 + sd.zxy).r - .62 * (1. - w) * (.75 + .3 * s) - r) * mix(9., 4., s), 0., 1.);
        w = v3(p * .34 + sd - vec3(0., s * .1, 0.)).r * .8 + v3(p * .9 + sd).a * .3;
        return d * smoothstep(-.14, .16, w - mix(-.1, .86, smoothstep(.12, 1., s)));
      }
      if (at.x < 1.5) {
        // Qualm, Dampf, Staub: weicher, mehr kleine Ballen
        q = n * (.22 - .05 * s) + p * .12 + sd;
        w = v3(q).g * .54 + v3(q * 1.7 + .4).b * .36 + v3(q * 3.1 + .1).b * .22;
        d = clamp((.75 + .5 * v3(n * .11 + sd.zxy).r - .78 * (1. - w) - r) * mix(4.6, 2.8, s), 0., 1.);
        w = v3(p * .34 + sd + vec3(s * .08)).r * .7 + v3(p * .95 + sd).a * .45;
        return d * smoothstep(-.14, .18, w - mix(.02, .86, smoothstep(.0, 1.05, s)));
      }
      // Schwaden: gezogene, dünne Fetzen
      q = p * vec3(.30, .19, .30) + sd + (v3(p * .16 + sd.yzx).rar - .5) * .22;
      w = v3(q + vec3(0., -s * .1, 0.)).r * .7 + v3(q * 2.3).a * .35;
      return clamp((w - .46 - .16 * s) * 3.4, 0., 1.) * smoothstep(1., .35, r);
    }
    void main() {
      vec2 o = uv * 2. - 1.;
      oA = vec4(1., 1., 1., 0.); oB = vec4(1., 1., 1., 0.);
      if (at.x > 2.5) {
        // Gischt: Fächer aus Fäden, die zu Tropfen zerreißen; Ursprung liegt unterhalb des Bildes
        float s = at.y, v = floor(at.z * 4.);
        vec2 c = o + vec2(0., 1.35);
        float ra = length(c), an = atan(c.x, c.y);
        an += (v3(vec3(o * .16, v * .29)).r - .5) * .34;
        vec3 a = vec3(an * .50 + v * .23, ra * .10 - s * .03, v * .31), b = vec3(an * .95 + v * .17, ra * .33 - s * .06, v * .43);
        float f = v3(a).r * .8 + v3(a * vec3(2.2, 2.6, 1.)).a * .45, d = v3(b).g * .95 + v3(b * 1.3 + .2).b * .5;
        float m = smoothstep(1., .2, length(o * vec2(1.05, .98))) * smoothstep(.66, .2, abs(an) - .16 * f);
        float t = mix(f, d * .92, .25 + .75 * s) * mix(1.15, .95, s) + m * .6 - 1.05;
        float al = clamp(t * mix(3., 5., s), 0., 1.) * smoothstep(0., .12, m);
        vec3 n = normalize(vec3(-dFdx(t), -dFdy(t), .035));
        oA = vec4(n * .5 + .5, al); oB = vec4(.5 - n * .5, clamp(t * 3., 0., 1.));
        oA.rgb = mix(vec3(.75), oA.rgb, .7); oB.rgb = mix(vec3(.75), oB.rgb, .7);
        return;
      }
      if (dot(o, o) > .98) return;
      float k = at.w, T = 1., e = 0., dz = 2. / float(nz_);
      vec3 a = vec3(0.), b = vec3(0.);
      for (int i = 0; i < nz_; i++) {
        vec3 p = vec3(o, 1. - (float(i) + .5) * dz);
        float d = dens(p), w = T * (1. - exp(-d * k * dz)), he = hot;
        if (w > .002) {
          // Wie viel Licht aus sechs Richtungen bis hierher durchkommt
          for (int j = 0; j < nd; j++) {
            float s = 0.;
            for (int h = 0; h < nk; h++) s += dens(p + dir[j] * far[h].x) * far[h].y;
            s = w * (.8 * exp(-k * s) + .2 * exp(-k * .22 * s));
            a += s * max(dir[j], 0.);
            b += s * max(-dir[j], 0.);
          }
          e += w * he;
          T -= w;
        }
        if (T < .015) break;
      }
      float al = 1. - T;
      if (al > .002) { oA = vec4(a / al, al); oB = vec4(b / al, e / al); }
    }`,
  );
  let atlas = null;
  function bake() {
    const gl = GL.gl,
      n = GL.q.detail > 0.9 ? 192 : GL.q.detail > 0.6 ? 128 : 96,
      v = gl.createTexture(),
      nv = 40;
    gl.activeTexture(gl.TEXTURE12);
    gl.bindTexture(gl.TEXTURE_3D, v);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, nv, nv, nv, 0, gl.RGBA, gl.UNSIGNED_BYTE, volume(nv));
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    atlas = gl.createTexture();
    gl.activeTexture(gl.TEXTURE13);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, atlas);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(n) | 0, gl.RGBA8, n, n, SEQ * 8);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.viewport(0, 0, n, n);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(null);
    pBake.use().set({
      t3: 12,
      nz_: n > 100 ? 26 : 18,
      nd: 6,
      nk: 4,
      dir: [1, 0, 0, 0, 1, 0, 0, 0, 1, -1, 0, 0, 0, -1, 0, 0, 0, -1],
      far: [0.07, 0.1, 0.19, 0.15, 0.38, 0.22, 0.66, 0.32],
    });
    for (let i = 0; i < SEQ * 4; i++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, atlas, 0, i);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, atlas, 0, i + SEQ * 4);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      const s = (i / SEQ) | 0,
        k = i % SEQ;
      // Gischt: vier Fassungen mit je vier Stufen, sonst eine Folge
      pBake.set({ at: s == 3 ? [s, (k % 4) / 3, (k >> 2) / 4 + 0.01, 0] : [s, k / (SEQ - 1), 0.13 + s * 0.37, [9, 3.2, 3.4][s]] });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(f);
    gl.deleteTexture(v);
    gl.activeTexture(gl.TEXTURE13);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  }

  // ---------- Partikel zeichnen ----------
  const FORMS = Object.fromEntries(Object.entries(F).map(([k, v]) => ["F_" + k.toUpperCase(), v]));
  // Glut: dunkelrot, orange, gelb, weiß (HDR)
  const GLUT = `vec3 glut(float t) {
      t = clamp(t, 0., 1.15);
      float q = t * t;
      return vec3(15. * pow(t, 2.1), 9.2 * pow(t, 2.95), 4.2 * q * q * q * t) * smoothstep(.06, .36, t);
    }`;
  const pPart = GL.prog(
    "fx",
    `layout(location = 0) in vec2 aQ;
    layout(location = 1) in vec4 i0; // Ort, Halbmesser
    layout(location = 2) in vec4 i1; // Streckung, Drehung
    layout(location = 3) in vec4 i2; // Farbe, Deckkraft
    layout(location = 4) in vec4 i3; // Form, Alter 0..1, Hitze, Zufall
    layout(location = 5) in vec4 i4; // additiv, Sonnenseite, Vorschub, Alter in Sekunden
    uniform highp sampler2DShadow tShadow;
    out vec2 vQ; out vec3 vW;
    flat out vec4 vC, vS, vX; flat out vec2 vR; flat out mat3 vA, vB; // Licht je Achse: rechts, oben, vorn / links, unten, hinten
    mat3 M;
    void add(vec3 l, vec3 c) {
      vec3 d = l * M, q = d * d, u = step(vec3(0.), d);
      vA += mat3(c * q.x * u.x, c * q.y * u.y, c * q.z * u.z);
      u = 1. - u;
      vB += mat3(c * q.x * u.x, c * q.y * u.y, c * q.z * u.z);
    }
    vec3 amb(float y) { return mix(gndC.rgb, skyC.rgb, y * .5 + .5) * .24; }
    void main() {
      vec3 X = normalize(vec3(VP[0][0], VP[1][0], VP[2][0])), Y = normalize(vec3(VP[0][1], VP[1][1], VP[2][1]));
      vec3 c = i0.xyz, e = normalize(eye.xyz - c);
      float r = i0.w, l = length(i1.xyz), h = r, b = r;
      if (l > 1e-4) {
        Y = i1.xyz / l;
        X = normalize(cross(Y, e));
        h = max(r, l * .5);
      } else {
        float k = cos(i1.w), s = sin(i1.w);
        vec3 x = X * k + Y * s;
        Y = Y * k - X * s;
        X = x;
        if (i3.x < 2.5) { k = (fract(i3.w * 13.7) - .5) * .5; b *= 1. + k; h *= 1. - k; } // nie zwei gleich runde Ballen
      }
      if (fract(i3.w * 7.31) < .5) X = -X;
      vec3 w = c + X * aQ.x * b + Y * aQ.y * h;
      vQ = aQ; vW = w; vC = i2; vS = i3;
      vR = vec2(r, i4.w);
      gl_Position = VP * vec4(w + normalize(eye.xyz - w) * min(r * i4.z + .2, 1.), 1.);
      // Dunst und Nebel des Krieges für das ganze Partikel
      float f = 1. - exp(-max(0., length(eye.xyz - c) - wea.z) * fogC.w);
      vX = vec4(grid.y < .5 ? 1. : smoothstep(.05, .95, textureLod(tFow, mapUV(c.xz), 0.).r), f * mix(1., .55, smoothstep(0., 3., c.y)), i4.x, i4.y);
      vA = vB = mat3(0.);
      if (i3.x > 3.5) {
        vA[0] = skyC.rgb + sunC.rgb * .5 + wind.w * .5; // für Tropfen: Licht ohne Richtung
        return;
      }
      M = mat3(X, Y, normalize(cross(X, Y)) * (dot(cross(X, Y), e) < 0. ? -1. : 1.));
      vec3 s = (LP * vec4(c + sun.xyz * (r * .7 + .05), 1.)).xyz * .5 + .5;
      float sh = sun.w > 0. && all(greaterThan(s, vec3(0.))) && all(lessThan(s, vec3(1.))) ? mix(1., texture(tShadow, s), sun.w) : 1.;
      sh *= 1. - wind.z * smoothstep(.42, .66, textureLod(tNoise, c.xz * .011 + eye.w * vec2(.0021, .0009), 0.).r);
      add(sun.xyz, sunC.rgb * sh * mix(.35, 1., i4.y));
      vA += mat3(amb(X.y), amb(Y.y), amb(M[2].y));
      vB += mat3(amb(-X.y), amb(-Y.y), amb(-M[2].y));
      vec3 bl = wind.w * vec3(.8, .9, 1.2) * .3;
      vA += mat3(bl, bl, bl);
      int n = int(wea.w);
      for (int i = 0; i < n; i++) {
        vec3 d = lp[i].xyz - c;
        float q = dot(d, d), R = lp[i].w + r * .5, a = max(0., 1. - q / (R * R)), len = sqrt(q);
        if (a <= 0.) continue;
        vec3 k = lc[i].rgb * a * a * .3;
        k /= 1. + .3 * max(k.r, max(k.g, k.b));
        float in_ = smoothstep(r * 1.2, r * .3, len); // Lampe steckt im Ballen
        add(d / max(len, .01), k * (1. - in_));
        k *= in_ * .3;
        vA += mat3(k, k, k); vB += mat3(k, k, k);
      }
    }`,
    `in vec2 vQ; in vec3 vW; flat in vec4 vC, vS, vX; flat in vec2 vR; flat in mat3 vA, vB; out vec4 o;
    uniform highp sampler2DArray tPuff;
    ${GLUT}
    void main() {
      vec2 q = vQ;
      float age = vS.y, sd = vS.w, a = 0., rr = dot(q, q), op = vC.a;
      int k = int(vS.x + .5);
      vec3 c = vec3(0.), e = vec3(0.);
      if (k < 4) {
        vec2 uv = q * .5 + .5;
        uv += (nz(q * .17 + sd * 7.3 + vR.y * .015).rg - .5) * (.05 + .06 * age) * smoothstep(1., .6, rr);
        float f = k == F_SPRAY ? floor(sd * 3.999) * 4. + min(age * 3., 2.999) : min(age * 15., 14.999), i = floor(f), L = float(k) * 16. + i, m = f - i;
        vec4 A = mix(texture(tPuff, vec3(uv, L)), texture(tPuff, vec3(uv, L + 1.)), m), B = mix(texture(tPuff, vec3(uv, L + 64.)), texture(tPuff, vec3(uv, L + 65.)), m);
        float fine = nz(q * .55 + sd * 3.7 - vec2(0., vR.y * .04)).g - .5;
        a = A.a;
        a = clamp(a + fine * 1.1 * a * (1. - a) * 2., 0., 1.);
        float er = k == F_PYRO ? .65 : k == F_WISP ? .15 : .4; // feste Ballen zerfallen, weiche verblassen
        a = clamp((a - (1. - op) * er) / (1. - (1. - op) * er), 0., 1.);
        a = (k == F_PYRO ? smoothstep(0., 1., a) : a) * mix(op, sqrt(op), er);
        c = vC.rgb * (vA * A.rgb + vB * B.rgb);
        if (vS.z > .01) {
          // Große Flecken über mehrere Ballen hinweg: Hier brennt es noch, dort rußt es schon
          float big = nz(vec2(vW.x + vW.y * .7, vW.z - vW.y * .5) * .17 + vR.y * .05).g;
          e = glut(vS.z * (.26 + .95 * B.a + fine * .5) * (.62 + .8 * smoothstep(.28, .72, big)));
        }
      } else if (k == F_FLASH) {
        // Blitz: unregelmäßige Strahlen um einen gleißenden Kern
        float r = sqrt(rr), w = atan(q.y, q.x) / 6.2832, s = nz(vec2(w * 1., sd * 5.)).g * .6 + nz(vec2(w * 3., sd * 9.)).g * .5;
        a = (exp(-rr * 9.) + .8 * exp(-r * mix(11., 3.2, smoothstep(.3, .8, s)))) * smoothstep(1., .55, r) * op;
        e = vC.rgb;
      } else if (k == F_SPARK) {
        float y = q.y * .5 + .5;
        a = pow(max(0., 1. - abs(q.x)), 2.) * smoothstep(0., .9, y) * smoothstep(1., .93, y) * op;
        e = vS.z > .01 ? glut(vS.z) * 1.6 : vC.rgb * (vX.z > .9 ? vec3(1.6) : vA[0]);
      } else if (k == F_FLAME) {
        // Kleines Feuer: breiter Fuß, mehrere Zungen verschiedener Höhe, an denen das Rauschen nach oben zerrt
        float y = q.y * .5 + .5, T = vR.y + sd * 9., n = nz(vec2(q.x * .16 + sd * 3., y * .17 - T * .50)).g - .5, m = nz(vec2(q.x * .42 + sd * 5., y * .40 - T * 1.05)).g - .5;
        float x = q.x + (n * 1.3 + m * .6) * y, h = (1. - x * x) * (.20 + 1.15 * smoothstep(.30, .72, nz(vec2(x * .30 + sd * 7., T * .13)).g));
        float f = (h - y) / (.22 + .45 * h) + (n * .9 + m * 1.3) * (.25 + y);
        a = smoothstep(0., .38, f) * smoothstep(.02, .30, y - .30 * q.x * q.x + m * .30) * smoothstep(1., .7, abs(q.x)) * op;
        e = glut(vS.z * clamp(.36 + .62 * f - .18 * y, 0., 1.));
      } else if (k == F_JET) {
        // Stichflamme: schmal an der Mündung, bauchig, vorn ausgefranst
        float y = q.y * .5 + .5, n = nz(vec2(q.x * .20 + sd * 4., y * .33 - vR.y * 2.6 + sd)).g - .5, m = nz(vec2(q.x * .6 + sd * 2., y * .9 - vR.y * 4.)).g - .5;
        float w = mix(.07, .80, smoothstep(0., .40, y)) * sqrt(max(0., 1. - y)) * 1.15 + .001, f = 1. - abs(q.x + n * .6 * y) / w + (n * 1.3 + m) * (.2 + .9 * y) - age * .5;
        a = smoothstep(0., .34, f) * smoothstep(0., .09, y) * op;
        e = glut(vS.z * clamp(.44 + .72 * f, 0., 1.));
      } else if (k == F_BEAM) {
        a = exp(-q.x * q.x * 9.) * smoothstep(1., .75, abs(q.x)) * op;
        e = vC.rgb;
      } else if (k == F_GLINT) {
        vec2 g = abs(q);
        a = (exp(-g.x * 15.) * pow(max(0., 1. - g.y), 2.) + exp(-g.y * 15.) * pow(max(0., 1. - g.x), 2.) + .6 * exp(-rr * 26.)) * op;
        e = vC.rgb;
      } else if (k == F_PLUS) {
        float g = min(abs(q.x), abs(q.y)), h = max(abs(q.x), abs(q.y));
        a = (smoothstep(.21, .13, g) * smoothstep(.70, .58, h) + .16 * exp(-rr * 4.5) * smoothstep(1., .7, rr)) * op;
        e = vC.rgb;
      } else if (k == F_SHAFT) {
        // Lichtsäule: wächst auf, Streifen ziehen langsam hinauf
        float y = (q.y * .5 + .5) / smoothstep(-.02, .22, age), x = q.x * 2.2, n = nz(vec2(q.x * .30 + sd, y * .05 - vR.y * .05)).g;
        a = (exp(-x * x * 1.5) * pow(max(0., 1. - y), 1.7) * (.35 + 1.1 * n) + .7 * exp(-x * x * 2.2) * exp(-y * 7.)) * smoothstep(0., .04, y) * op;
        e = vC.rgb;
      } else if (k == F_RAY) {
        // Lichtkegel: am Ursprung schmal und hell, nach außen breit und blass; Dunst zieht hindurch
        float y = q.y * .5 + .5, w = mix(.05, 1., y), x = q.x / w, n = nz(vW.xz * .13 + vR.y * .02).g;
        a = (exp(-x * x * 5.) + .5 * exp(-x * x * 40.)) * pow(max(0., 1. - y), 1.7) * (.55 + .9 * n) * op; // am Rand mit Kantenglättung liegt y auch knapp über 1
        e = vC.rgb;
      } else if (k == F_RING) {
        float r = sqrt(rr) + (nz(q * .12 + sd).g - .5) * .06;
        a = (exp(-(r - .84) * (r - .84) * 260.) + .10 * smoothstep(.3, .84, r) * step(r, .84)) * op;
        e = vC.rgb;
      } else {
        a = smoothstep(1., 0., sqrt(rr));
        a *= a * op;
        e = vC.rgb;
      }
      // Weiche Übergänge an Boden und Wasser: Wie viel vom Ballen liegt vor der Fläche?
      vec3 d = normalize(vW - eye.xyz);
      float g = max(ground(vW.xz), skyC.w), s = (vW.y - g) / max(.25, -d.y), z = vR.x * sqrt(max(.05, 1. - rr));
      a *= smoothstep(0., 1., clamp(.5 + .5 * s / z, 0., 1.));
      a *= smoothstep(.6, 1.6, length(vW - eye.xyz)); // nicht ins Auge
      if (a < .003) discard;
      float l = dot(c, vec3(.3, .55, .15)), v = vX.x;
      c = mix(mix(vec3(l), c, .3) * vec3(.30, .35, .43), c, v);
      c = mix(c, fogC.rgb, vX.y);
      e *= v * (1. - vX.y);
      a *= mix(.4, 1., v);
      o = vec4((c + e) * a, a * (1. - vX.z));
    }`,
    FORMS,
  );
  let vao = null,
    vbuf = null;
  function wire() {
    const gl = GL.gl,
      q = gl.createBuffer(),
      c = [];
    // Achteck statt Viereck: ein Sechstel weniger Fläche
    for (let i = 0; i < 8; i++) c.push(Math.cos(((i + 0.5) * Math.PI) / 4) * 1.0824, Math.sin(((i + 0.5) * Math.PI) / 4) * 1.0824);
    vao = gl.createVertexArray();
    vbuf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, q);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(c), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
    gl.bufferData(gl.ARRAY_BUFFER, I.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 5; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, IS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    fresh = true;
  }
  function drawParts() {
    if (!ni) return;
    const gl = GL.gl;
    gl.bindVertexArray(vao);
    if (fresh) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, I, 0, ni * IS);
      fresh = false;
    }
    gl.activeTexture(gl.TEXTURE13);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, atlas);
    pPart.use().set({ tPuff: 13 });
    gl.disable(gl.CULL_FACE);
    gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 8, ni);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }

  // ---------- Flächen auf Boden und Wasser ----------
  // Dünne Gitter, die der Vertex-Shader auf Höhenkarte und Wasserspiegel legt. Dieselbe Bauart dient für
  // vergängliche Wirkungen (Ringe, Schaum; Durchlauf blend) und für Bodenspuren (beleuchtet; Durchlauf solid).
  const G = { shock: 0, sheet: 1, foam: 2, front: 3, wake: 4, ripple: 5, shade: 6, sonar: 7, halo: 8, deep: 9 },
    K = { crater: 0, scorch: 1, track: 2, wreck: 3 },
    FS = 16,
    FMAX = 512,
    FA = new Float32Array(FMAX * FS);
  const names = (o, p) => Object.fromEntries(Object.entries(o).map(([k, v]) => [p + k.toUpperCase(), v]));
  let flats = [],
    marks = [];
  /** Fläche auflegen: Halbmesser r0 → r1 in life Sekunden. o: { col, a, grow, wait, rot, asp, asp1, in, out, on, ex, y } */
  function lay(form, x, z, r0, r1, life, o = {}) {
    if (flats.length >= FMAX) flats.shift();
    const f = { form, x, z, r0, r1, life, t: -(o.wait || 0), sd: rnd(), rot: o.rot ?? rnd() * 6.283, asp: o.asp || 1, asp1: o.asp1 || o.asp || 1 };
    f.col = o.col || [1, 1, 1];
    f.a = o.a ?? 1;
    f.grow = o.grow || 1; // Halbmesser wächst mit Alter hoch grow
    f.in = o.in ?? 0.04;
    f.out = o.out ?? 0.6;
    f.on = o.on || 0; // 0 überall, 1 nur Land, 2 nur Wasser
    f.ex = o.ex || 0;
    f.y = o.y ?? 0.02;
    flats.push(f);
    return f;
  }
  const VFLAT = `layout(location = 0) in vec2 aQ;
    layout(location = 1) in vec4 i0; // x, z, Höhe über dem Grund, Drehung
    layout(location = 2) in vec4 i1; // Halbmesser längs und quer, Form, Alter 0..1
    layout(location = 3) in vec4 i2; // Farbe, Deckkraft
    layout(location = 4) in vec4 i3; // Zufall, Untergrund, frei, Alter in Sekunden
    out vec2 vQ; out vec3 vW; flat out vec4 vC, vS, vX; flat out float vR;
    void main() {
      float c = cos(i0.w), s = sin(i0.w);
      vec2 p = aQ * i1.xy;
      p = i0.xy + vec2(p.x * c - p.y * s, p.x * s + p.y * c);
      float g = textureLod(tHeight, mapUV(p), 0.).r;
      vW = vec3(p.x, (i3.y > 1.5 ? skyC.w : i3.y > .5 ? g : max(g, skyC.w)) + i0.z, p.y);
      vQ = aQ; vC = i2; vS = i1; vX = i3; vR = i0.w;
      // näher zum Auge, damit die Fläche nicht im Boden flimmert
      gl_Position = VP * vec4(vW + normalize(eye.xyz - vW) * (.05 + .03 * i1.x), 1.);
    }`;
  const pFlat = GL.prog(
      "fx-boden",
      VFLAT,
      `in vec2 vQ; in vec3 vW; flat in vec4 vC, vS, vX; flat in float vR; out vec4 o;
      float ringAt(float r, float m, float w) { return exp(-(r - m) * (r - m) / (w * w)); }
      /** Schaumnetz, e = 0 dicht … 1 zerfallen */
      float lace(vec2 p, float e) {
        vec2 w = (texture(tWave, p * .19 + eye.w * .008).rg - .5) * .16;
        float a = nz(p * .30 + w).b, b = nz(p * .71 - w * 1.4 + .3).b, c = nz(p * .55 + w).g;
        return smoothstep(e * .85, e * .85 + .30, a * .62 + b * .5 + c * .45 - .22);
      }
      void main() {
        vec2 q = vQ, p = vW.xz;
        float r = length(q), t = vS.w, sd = vX.x, a = 0., add = 0., an = atan(q.y, q.x) / 6.283185;
        int k = int(vS.z + .5);
        float d = skyC.w - ground(p);
        vec3 L = skyC.rgb * 1.05 + sunC.rgb * .62 * max(.25, sun.y), c = vC.rgb;
        float sea = smoothstep(0., .06, d); // über Wasser reißt die Druckwelle Gischt hoch, keinen Staub
        if (k == G_SHOCK) {
          // Druckwelle: zerrissener Staubsprung, kein gezeichneter Kreis
          float n = nz(vec2(an * 4. + sd, sd)).g, m = nz(p * .9 + sd).g, f = r + (n - .5) * .12;
          a = ringAt(f, .82, .075) * smoothstep(.30, .75, n * .55 + m * .6) * 1.3 + .10 * ringAt(f, .62, .16);
          a *= 1. - .6 * sea;
          c = mix(c, vec3(.70, .78, .82), sea) * L;
        } else if (k == G_SHEET) {
          // Staub, der flach nach außen schießt: radiale Zungen
          float n = nz(vec2(an * 2. + sd, r * .22 - t * .30 + sd)).g * .65 + nz(p * .9 + sd).g * .5;
          a = smoothstep(.28 + .5 * t, .75 + .35 * t, n + .18) * smoothstep(1., .62, r + (n - .5) * .35) * smoothstep(t * .75 - .15, t * .75 + .25, r);
          a *= 1. - .6 * sea;
          c = mix(c, vec3(.70, .78, .82), sea) * L * (.8 + .4 * n);
        } else if (k == G_FOAM) {
          a = lace(p + sd * 7., clamp(t * 1.05 + smoothstep(.35, 1., r) * .75, 0., 1.2)) * smoothstep(1., .7, r);
          c *= L;
        } else if (k == G_FRONT) {
          // Schaumring: dichte Front, dahinter zerfallendes Netz
          float n = nz(vec2(an * 3. + sd, sd)).g - .5, m = nz(p * .34 + sd * 3.).g, f = r + n * .16 + (m - .5) * .22;
          a = ringAt(f, .80, .08 + .05 * t) * (1. - .6 * t) * (.25 + .85 * lace(p * 1.5 + sd, .30 + .5 * t)) * smoothstep(.12 + .3 * t, .5 + .25 * t, m + .12);
          a = max(a, lace(p + sd * 5., .30 + .8 * t) * smoothstep(.84, .55, f) * smoothstep(t - .5, t + .1, r) * .9);
          c *= L;
        } else if (k == G_WAKE) {
          // Kielwasser: hinter dem Heck milchig aufgewühlt, zerfällt zu Schaumflocken; außen zwei dünne Wellenkämme.
          // Längs weich, damit sich Stücke überlappen
          float y = abs(q.y), e = clamp(t * 1.05, 0., 1.), n = lace(p * 1.7 + 3., .30 + .75 * e);
          float milk = smoothstep(.62, .0, y) * (1. - e) * (1. - e) * (.55 + .5 * nz(p * .8).g);
          float arm = ringAt(y, .80, .06 + .05 * e) * (.12 + .5 * lace(p * 2.3, .35 + .6 * e)) * (1. - .5 * e) * step(0., vX.z);
          float fleck = smoothstep(.72, .15, y) * n * mix(.8, .32, e);
          a = (max(milk * .62, fleck) + arm) * smoothstep(1., 0., abs(q.x)) * smoothstep(1., .9, y);
          c = mix(vec3(.50, .74, .76), c, clamp(max(n, arm * 2.), 0., 1.)) * L;
        } else if (k == G_RIPPLE) {
          // Wellenringe: helle und dunkle Flanken
          float m = nz(p * .30 + sd).g, w = (r + (m - .5) * .10 - t * .15) * 36. / (1. + t);
          float h = cos(w) * smoothstep(1., .72, r) * smoothstep(t * .8 - .25, t * .8 + .1, r);
          vec2 u = vec2(q.x * cos(vR) - q.y * sin(vR), q.x * sin(vR) + q.y * cos(vR)) / max(r, .01);
          float s = .5 + .5 * dot(u, normalize(sun.xz + .001)); // zur Sonne hin glänzen die Kämme
          c = h > 0. ? L * 1.05 : vec3(.01, .035, .05) * L;
          a = abs(h) * (h > 0. ? mix(.07, .40, s * s) : mix(.34, .16, s)) * (.35 + .9 * smoothstep(.3, .7, m));
        } else if (k == G_SHADE) {
          a = exp(-r * r * 3.2) * smoothstep(1., .6, r) * sun.w;
          c = vec3(0.);
        } else if (k == G_SONAR) {
          a = ringAt(r, .93, .022) + .55 * ringAt(r, .74, .02) + .3 * ringAt(r, .55, .02) + .07 * smoothstep(.3, .95, r) * step(r, .95);
          c *= L; add = .5;
        } else if (k == G_DEEP) {
          // Licht aus der Tiefe, von Wellen und Schaum gebrochen
          vec2 w = (texture(tWave, p * .23 + eye.w * .03).rg - .5) * .5;
          float n = nz(p * .55 + w).b * .8 + nz(p * .24 - w).g * .5;
          a = exp(-r * r * 3.4) * smoothstep(1., .55, r + (n - .6) * .3) * (.30 + 1.3 * smoothstep(.35, .95, n));
          add = 1.;
        } else {
          a = ringAt(r, .82, .10) + .35 * exp(-r * r * 4.) * smoothstep(1., .7, r);
          a *= .75 + .5 * nz(vec2(an * 2., sd + t * .2)).g;
          add = 1.;
        }
        a *= vC.a * (vX.y > 1.5 ? smoothstep(.0, .05, d) : vX.y > .5 ? smoothstep(.02, -.02, d) : 1.);
        if (a < .004) discard;
        c = haze(fow(c, p), vW);
        o = vec4(c * a, a * (1. - add));
      }`,
      names(G, "G_"),
    ),
    pMark = GL.prog(
      "fx-spur",
      VFLAT,
      `in vec2 vQ; in vec3 vW; flat in vec4 vC, vS, vX; flat in float vR; out vec4 o;
      vec2 turn(vec2 d) { float c = cos(vR), s = sin(vR); return vec2(d.x * c + d.y * s, d.y * c - d.x * s) / vS.x; } // Welt → Fläche
      float pit(vec2 q, vec2 p, float sd) {
        float r = length(q) + (nz(p * .42 + sd).g - .5) * .34 + (nz(p * 1.3 + sd).g - .5) * .16;
        return smoothstep(.06, .50, r) - smoothstep(.46, .86, r) + (nz(p * 2.1 + sd).b - .5) * .30 * smoothstep(.95, .4, r);
      }
      void main() {
        vec2 q = vQ, p = vW.xz;
        float r = length(q), sd = vX.x, a = 0., an = atan(q.y, q.x) / 6.283185, ro = .95;
        int k = int(vS.z + .5);
        // Neigung des Bodens aus der Höhenkarte
        float h = .06, gx = ground(p + vec2(h, 0.)) - ground(p - vec2(h, 0.)), gz = ground(p + vec2(0., h)) - ground(p - vec2(0., h));
        vec3 n = normalize(vec3(-gx, 2. * h, -gz)), c = vC.rgb;
        float n1 = nz(p * .8 + sd * 3.).g, n2 = nz(p * 2.3 + sd).g, st = nz(vec2(an * 5. + sd, r * .12 + sd)).g;
        if (k == K_CRATER) {
          // Trichter mit krümeligem Rand: Höhe aus Rauschen, daraus Normale und Farbe
          vec2 e = vec2(.022 * vS.x, 0.);
          float H = pit(q, p, sd), w = length(q) + (nz(p * .42 + sd).g - .5) * .42;
          n = normalize(n + vec3(pit(q - turn(e), p - e, sd) - pit(q + turn(e), p + e, sd), 0., pit(q - turn(e.yx), p - e.yx, sd) - pit(q + turn(e.yx), p + e.yx, sd)) * 2.6);
          float soot = smoothstep(.62, .08, w) * .95 + smoothstep(.45, .75, n1) * smoothstep(1., .5, w) * .35;
          c = mix(c * (.55 + .75 * n2) * (.75 + .5 * H), vec3(.014, .012, .011), clamp(soot, 0., .94));
          a = max(smoothstep(.66, .5, w), smoothstep(.98, .5, w) * smoothstep(.40, .62, n1 * .7 + n2 * .4 + .1 * (1. - r)));
        } else if (k == K_SCORCH || k == K_WRECK) {
          // Ruß: innen satt, nach außen in Schleiern auslaufend, ein paar weiche Zungen
          float ray = nz(vec2(an + sd, sd + r * .05)).g, bl = nz(p * .30 + sd).g;
          float w = r * 1.05 + (bl - .5) * .45 + (n1 - .5) * .26 - (ray - .42) * .42 * smoothstep(.12, .6, r);
          a = pow(smoothstep(.95, .02, w), 1.25) * (.72 + .5 * n2) * smoothstep(1., .72, r);
          c = mix(vec3(.075, .062, .050), vec3(.016, .015, .014), smoothstep(.62, .18, w));
        } else {
          // Kettenspur: zwei Bahnen mit Stollen
          float y = abs(abs(q.y) - .68), b = smoothstep(.26, .20, y), g = abs(fract(q.x * vX.z) - .5) * 2.;
          a = b * (.45 + .4 * smoothstep(.35, .65, g)) * smoothstep(1., .8, abs(q.x)) * (.55 + .7 * n1);
          n = normalize(n + vec3((g - .5) * .5, 0., 0.));
        }
        a = clamp(a * vC.a, 0., 1.);
        if (a < .01) discard;
        c *= 1. - .3 * gndC.w;
        c = mix(c, vec3(.8, .85, .9), wea.x * .4);
        c = lit(c, n, vW, mix(ro, .5, gndC.w), 0., 1.);
        c = haze(fow(hexes(c, p), p), vW);
        o = vec4(c * a, a);
      }`,
      names(K, "K_"),
    );
  let fvao = null,
    fbuf = null,
    fn = 0; // Indizes des feinen Gitters; dahinter liegt ein grobes für kleine Flächen
  function wireFlat() {
    const gl = GL.gl,
      n = 14,
      v = [],
      ix = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v.push((i / n) * 2 - 1, (j / n) * 2 - 1);
    for (const k of [1, 7])
      for (let j = 0; j < n; j += k)
        for (let i = 0; i < n; i += k) {
          const a = j * (n + 1) + i,
            b = a + k * (n + 1);
          ix.push(a, b, a + k, a + k, b, b + k);
        }
    fn = n * n * 6;
    fvao = gl.createVertexArray();
    fbuf = gl.createBuffer();
    gl.bindVertexArray(fvao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, fbuf);
    gl.bufferData(gl.ARRAY_BUFFER, FA.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, FS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
  }
  /** Zeichnet eine Liste von Flächen mit dem Programm p; kleine und solche auf Wasser mit dem groben Gitter. */
  function drawFlat(p, l) {
    flatRun(p, l.filter((f) => f.t >= 0 && !coarse(f)), 0);
    flatRun(p, l.filter((f) => f.t >= 0 && coarse(f)), 1);
  }
  const coarse = (f) => f.on == 2 || Math.max(f.r0, f.r1 || 0) < 0.4;
  function flatRun(p, l, rough) {
    const n = Math.min(FMAX, l.length);
    if (!n) return;
    for (let i = 0; i < n; i++) {
      const f = l[l.length - n + i],
        q = Math.min(1, f.t / f.life),
        g = q ** f.grow,
        r = f.r0 + (f.r1 - f.r0) * g,
        b = Math.min(1, f.in > 0 ? q / f.in : 1, f.out > 0 ? (1 - q) / f.out : 1),
        k = i * FS;
      FA[k] = f.x;
      FA[k + 1] = f.z;
      FA[k + 2] = f.y;
      FA[k + 3] = f.rot;
      FA[k + 4] = r;
      FA[k + 5] = r * (f.asp + (f.asp1 - f.asp) * g);
      FA[k + 6] = f.form;
      FA[k + 7] = q;
      FA[k + 8] = f.col[0];
      FA[k + 9] = f.col[1];
      FA[k + 10] = f.col[2];
      FA[k + 11] = (f.f ?? f.a) * b * b * (3 - 2 * b);
      FA[k + 12] = f.sd;
      FA[k + 13] = f.on;
      FA[k + 14] = f.ex;
      FA[k + 15] = f.t;
    }
    const gl = GL.gl;
    gl.bindVertexArray(fvao);
    gl.bindBuffer(gl.ARRAY_BUFFER, fbuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, FA, 0, n * FS);
    p.use();
    gl.disable(gl.CULL_FACE);
    gl.drawElementsInstanced(gl.TRIANGLES, rough ? 24 : fn, gl.UNSIGNED_SHORT, rough ? fn * 2 : 0, n);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }

  // ---------- Körper: Trümmer, Hülsen, Geschosse ----------
  // Vorn ist +x, wie bei den Einheiten.
  const fins = (s, x, l, r) => s.box(x, -r, 0, l, 2 * r, 0.005).box(x, -0.0025, 0, l, 0.005, 2 * r);
  const BODY = {
    plate: (s) => s.col("#3b3835", "metal").plate([[-0.09, 0, -0.05], [0.02, 0.012, -0.06], [0.09, 0.03, 0.02], [-0.02, 0.008, 0.06]], [0, 1, 0], 1),
    rod: (s) => s.col("#46423e", "metal").tube([[-0.09, 0, 0], [0.02, 0.006, 0.01], [0.09, 0.035, 0]], 0.009, 5),
    lump: (s) => s.col("#2b2826", "metal").jitter(0.2).ball(0, 0, 0, 0.045, 6, { rough: 0.7, sx: 1.3 }),
    clod: (s) => s.col("#5a4632").jitter(0.2).ball(0, 0, 0, 0.045, 6, { rough: 0.6 }),
    stone: (s) => s.col("#77716a").jitter(0.15).ball(0, 0, 0, 0.05, 6, { rough: 0.6, sy: 0.8 }),
    plank: (s) => s.col("#6d5236").jitter(0.2).box(0, -0.007, 0, 0.17, 0.014, 0.032),
    wheel: (s) => s.col("#242321", "dark").cyl(0, 0, -0.02, 0.06, 0.04, 9, { ax: "z" }).col("#55514c", "metal").cyl(0, 0, -0.023, 0.03, 0.046, 7, { ax: "z" }),
    case: (s) => s.col("#c99a3c", "metal").cyl(-0.018, 0, 0, 0.0055, 0.036, 6, { ax: "x" }),
    scrap: (s) => s.team(0.8).plate([[-0.06, 0, -0.04], [0.05, 0.015, -0.045], [0.06, -0.008, 0.035], [-0.045, 0.012, 0.045]], [0, 1, 0], 1),
    coin: (s) => s.col("#e0a92e", "metal").cyl(0, -0.007, 0, 0.055, 0.014, 14).col("#a87418", "metal").cyl(0, -0.009, 0, 0.034, 0.018, 10),
    shell: (s) => s.col("#4a4538", "metal").cyl(-0.07, 0, 0, 0.022, 0.08, 8, { ax: "x" }).cyl(0.01, 0, 0, 0.022, 0.07, 8, { ax: "x", r2: 0.003 }),
    rocket: (s) => fins(s.col("#5b6048").cyl(-0.13, 0, 0, 0.02, 0.2, 8, { ax: "x" }).col("#7a3b2a").cyl(0.07, 0, 0, 0.02, 0.06, 8, { ax: "x", r2: 0.004 }).col("#3f4234"), -0.11, 0.04, 0.045),
    missile: (s) => fins(s.col("#c9c8c0").cyl(-0.17, 0, 0, 0.026, 0.27, 10, { ax: "x" }).col("#4c4f4d").cyl(0.1, 0, 0, 0.026, 0.07, 10, { ax: "x", r2: 0.004 }).col("#8f918b"), -0.14, 0.05, 0.065),
    bomb: (s) => fins(s.col("#4c5340").ball(0, 0, 0, 0.05, 10, { sx: 2.1 }).col("#8f7a2e").cyl(0.05, 0, 0, 0.046, 0.012, 10, { ax: "x" }).col("#3b4034"), -0.1, 0.05, 0.06),
    torp: (s) => fins(s.col("#3a4247", "metal").cyl(-0.24, 0, 0, 0.032, 0.42, 10, { ax: "x" }).ball(0.18, 0, 0, 0.032, 10).col("#2b3033", "metal"), -0.22, 0.04, 0.06),
    drum: (s) => s.col("#565b5c", "metal").cyl(-0.055, 0, 0, 0.042, 0.11, 10, { ax: "x" }).col("#3c4041", "metal").cyl(-0.02, 0, 0, 0.045, 0.012, 10, { ax: "x" }),
    grenade: (s) => s.col("#3f4a35").ball(0, 0, 0, 0.026, 8, { sx: 1.25 }),
    // Ausgebranntes Wrack, flach genug, dass später eine Einheit darüber stehen kann
    /** Wrack: ausgebrannte, schief abgesackte Wanne, daneben der abgesprengte Turm, eine Kette und Räder. */
    hulk(s) {
      s.jitter(0.2).at([-0.04, -0.012, -0.05], () => {
        s.turn("x", 0.09).turn("z", -0.06).col("#1d1a18", "dark");
        for (const z of [-0.2, 0.2]) s.side([[-0.36, 0.05], [-0.29, 0], [0.27, 0], [0.37, 0.06], [0.33, 0.13], [-0.34, 0.13]], z - 0.05, z + 0.05);
        s.col("#2e2825", "metal").side([[-0.35, 0.06], [0.3, 0.06], [0.42, 0.13], [0.25, 0.215], [-0.33, 0.215], [-0.38, 0.15]], -0.15, 0.15, { bev: 0.015 });
        s.col("#47301f", "metal").box(0.06, 0.21, 0, 0.27, 0.018, 0.27, { bev: 0.008, top: [0.9, 0.9] });
        s.col("#0d0c0b", "dark").cyl(0.06, 0.226, 0, 0.105, 0.006, 12);
        // Aufgesprengte Motorklappe
        s.col("#3a2a20", "metal").at([-0.3, 0.215, -0.02], () => s.turn("z", 0.75).box(0.09, 0, 0, 0.18, 0.014, 0.22));
        s.col("#110f0e", "dark").box(-0.2, 0.213, 0, 0.17, 0.006, 0.2);
      });
      s.col("#2a2522", "metal").at([0.17, 0.045, 0.4], () => {
        s.turn("x", 0.5).turn("z", 0.12);
        s.ext([[-0.16, -0.08], [-0.05, -0.13], [0.1, -0.12], [0.17, -0.04], [0.17, 0.05], [0.09, 0.12], [-0.06, 0.13], [-0.16, 0.07]], -0.04, 0.08, { top: 0.7, bev: 0.015 });
        s.col("#47301f", "metal").cyl(-0.05, 0.08, 0.03, 0.038, 0.012, 9);
        s.col("#231f1d", "metal").tube([[0.15, 0.025, 0], [0.34, 0.035, 0.005], [0.52, 0.0, 0.02]], 0.02, 7);
      }, 0.35);
      s.col("#1b1918", "dark").tube([[-0.46, 0.012, 0.2], [-0.3, 0.018, 0.29], [-0.12, 0.012, 0.31], [-0.02, 0.016, 0.38]], 0.022, 4);
      for (const [x, z, a] of [[0.47, -0.12, 0.4], [-0.5, -0.16, 1.2], [-0.2, 0.42, 2.2]])
        s.at([x, 0.02, z], () => s.turn("x", 1.35).cyl(0, 0, -0.018, 0.05, 0.036, 9, { ax: "z" }), a);
    },
  };
  const kits = {};
  let bodies = [];
  const kit = (k) => {
    if (!kits[k]) {
      const s = Shape.make(7);
      BODY[k](s);
      kits[k] = GL.batch(GL.mesh(s.done({ ao: k == "hulk" ? 0.6 : 0 })), { max: 24 });
    }
    return kits[k];
  };
  /** Wirft einen Körper. o: { life, s: Größe, g, drag, spin, hot: Ruß, col, trail: Stil der Fahne, loose: flattert, wait } */
  function toss(k, x, y, z, vx, vy, vz, o = {}) {
    if (bodies.length >= 160) bodies.shift();
    const a = V3.norm([pm(1), pm(1), pm(1)]);
    bodies.push({ k, x, y, z, vx, vy, vz, a, w: rnd() * 6, sp: rr(4, 14) * (o.spin ?? 1), s: o.s || 1, g: o.g ?? 8, drag: o.drag || 0, t: -(o.wait || 0), life: o.life || rr(1.6, 2.6), trail: o.trail, hot: o.hot || 0, col: o.col, loose: o.loose, n: 0 });
  }
  function tumble(dt) {
    for (let i = bodies.length; i--; ) {
      const b = bodies[i];
      b.t += dt;
      if (b.t >= b.life) {
        bodies.splice(i, 1);
        continue;
      }
      if (b.t < 0 || b.rest) continue;
      if (b.loose) {
        // Fetzen: segeln pendelnd herab und treiben mit dem Wind
        const e = Math.exp(-dt * 3.4);
        b.vx = b.vx * e + (sky.wind[0] * 0.6 + Math.sin(b.t * 7 + b.w) * 0.7) * (1 - e);
        b.vz = b.vz * e + (sky.wind[1] * 0.6 + Math.cos(b.t * 6 + b.a[0] * 9) * 0.7) * (1 - e);
        b.vy = b.vy * e - 0.42 * (1 - e);
      } else {
        const e = 1 / (1 + b.drag * dt);
        b.vx *= e;
        b.vz *= e;
        b.vy = b.vy * e - b.g * dt;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.w += b.sp * dt;
      if (b.trail && b.t < 0.8) {
        const d = Math.hypot(b.vx, b.vy, b.vz) * dt,
          m = Math.min(6, Math.ceil(d / 0.06));
        for (let j = 0; j < m; j++) {
          const q = j / m;
          part(b.trail, b.x - b.vx * dt * q, b.y - b.vy * dt * q, b.z - b.vz * dt * q, pm(0.12), 0.12, pm(0.12), rr(0.5, 1), 0.05 * b.s, rr(0.12, 0.2) * b.s, 0, 1 - b.t);
        }
      }
      if (b.y > 2.6) continue;
      const g = land(b.x, b.z),
        w = sea();
      if (g < w && b.y < w) {
        if (b.vy < -1) {
          lay(G.ripple, b.x, b.z, 0.04, 0.3, 0.8, { on: 2, a: 0.8 });
          for (let j = 0; j < 3; j++) part(st.tropf, b.x, w + 0.02, b.z, pm(0.5), rr(0.8, 1.8), pm(0.5), 0.4, 0.012, 0.006);
        }
        bodies.splice(i, 1);
      } else if (b.y < g + 0.02 && b.vy < 0) {
        b.y = g + 0.02;
        if (b.loose) {
          b.rest = 1;
          continue;
        }
        if (b.vy < -2 && b.n < 2 && b.s > 0.7) part(st.staub, b.x, g + 0.03, b.z, 0, 0.1, 0, 0.6, 0.04, 0.14, 0, 0.6, dirt());
        b.n++;
        b.vy *= -rr(0.2, 0.42);
        b.vx *= 0.55;
        b.vz *= 0.55;
        b.sp *= 0.5;
        if (b.n > 4 || Math.abs(b.vy) < 0.35) b.rest = 1;
      }
    }
  }

  // Geschosse unterwegs: folgen einer Bahn, statt zu fallen
  let fly = [];
  /** Schickt etwas T Sekunden lang über die Bahn path(u), u = 0..1. o: { kit, s, roll, gap: Abstand der Fahne, trail(x, y, z, f), tick(f), ease } */
  function launch(T, path, o = {}) {
    const p = path(0),
      q = path(0.02),
      f = { t: now - clock, T: Math.max(0.01, T), path, u: 0, p, d: V3.norm([q[0] - p[0], q[1] - p[1] || 1e-6, q[2] - p[2]]), acc: 0, ...o };
    if (fly.length < 200) fly.push(f);
    return f;
  }
  function soar(dt) {
    for (let i = fly.length; i--; ) {
      const f = fly[i];
      f.t += dt;
      const t = Math.min(1, f.t / f.T),
        o = f.p,
        n = f.path((f.u = f.ease ? f.ease(t) : t)),
        d = [n[0] - o[0], n[1] - o[1], n[2] - o[2]],
        l = Math.hypot(...d);
      if (l > 1e-5) f.d = d.map((x) => x / l);
      f.p = n;
      if (f.trail && l) {
        const g = Math.max(f.gap || 0.08, l / 40);
        for (f.acc += l; f.acc >= g; f.acc -= g) {
          const k = 1 - Math.min(1, f.acc / l);
          f.trail(o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k, f);
        }
      }
      if (f.tick) f.tick(f);
      if (f.t >= f.T - 1e-7) fly.splice(i, 1);
    }
  }
  /** Lage eines Geschosses: Nase in Richtung d, w = Drall. */
  function aim(p, d, s, w = 0) {
    const h = Math.hypot(d[0], d[2]),
      y = h < 1e-4 ? [1, 0, 0] : [(-d[0] * d[1]) / h, h, (-d[2] * d[1]) / h],
      z = V3.cross(d, y),
      c = Math.cos(w) * s,
      n = Math.sin(w) * s,
      m = new Float32Array(16);
    for (let i = 0; i < 3; i++) {
      m[i] = d[i] * s;
      m[4 + i] = y[i] * c + z[i] * n;
      m[8 + i] = z[i] * c - y[i] * n;
      m[12 + i] = p[i];
    }
    m[15] = 1;
    return m;
  }
  /** Stellt alle Körper für das Bild auf. */
  function stock() {
    for (const k in kits) kits[k].clear();
    for (const b of bodies) {
      if (b.t < 0) continue;
      const m = M4.axis(b.a, b.w);
      for (let j = 0; j < 11; j++) m[j] *= b.s;
      m[12] = b.x;
      m[13] = b.y;
      m[14] = b.z;
      kit(b.k).put(m, b.col, { alpha: Math.min(1, ((b.life - b.t) / b.life) * 5), hurt: b.hot, ph: b.a[0] });
    }
    for (const f of fly) if (f.kit) kit(f.kit).put(aim(f.p, f.d, f.s || 1, (f.roll || 0) * f.t), null, 0);
    for (const m of marks) if (m.form == K.wreck) kit("hulk").put(m.M, null, { alpha: (1 - m.old / 2) * Math.min(1, m.t * 3) });
  }

  // ---------- Lichter, Blitz, Erschütterung, Zeitplan ----------
  let lights = [],
    plan = [],
    shake = 0,
    flash = 0,
    fade = 6; // wie schnell der Blitz abklingt
  /** Lichtstoß: Reichweite, Farbe, Dauer. */
  const light = (x, y, z, R, c, life, wait = 0) => lights.length < 60 && lights.push({ x, y, z, R, c, life, t: -wait, s: rnd() * 9 });
  /** f nach t Sekunden ausführen. */
  function after(t, f) {
    const e = { t: clock + Math.max(0, t), f };
    let i = plan.length;
    while (i && plan[i - 1].t > e.t) i--;
    plan.splice(i, 0, e);
  }
  function due() {
    while (plan.length && plan[0].t <= now + 1e-6) {
      const e = plan.shift();
      clock = e.t;
      e.f();
    }
    clock = now;
  }
  const quake = (x, z, k) => {
    const d = eye ? Math.hypot(x - eye.at[0], z - eye.at[2]) : 0;
    shake = Math.min(1, Math.max(shake, k / (1 + Math.max(0, d - 5) * 0.1)));
  };
  const glare = (k, f) => {
    flash = Math.max(flash, k);
    fade = f;
  };
  // Tags überstrahlt die Sonne den Lichtstoß, nachts färbt er die Umgebung kräftig
  const dim = () => 0.8 + 1.4 * (sky.night || 0);
  function shine() {
    for (const l of lights) {
      if (l.t < 0) continue;
      const q = l.t / l.life,
        k = (1 - q) ** 1.5 * (0.9 + 0.1 * Math.sin(l.t * 50 + l.s)) * dim();
      GL.lamp(l.x, l.y, l.z, l.R, l.c[0] * k, l.c[1] * k, l.c[2] * k);
    }
    for (const m of emits.values()) {
      const e = m.get("fire");
      if (!e) continue;
      const k = (0.8 + 0.2 * Math.sin(e.t * 17) * Math.sin(e.t * 11.3)) * (0.4 + 0.5 * (sky.night || 0)) * Math.sqrt(e.s);
      GL.lamp(e.x, e.y + 0.35 * e.s, e.z, 1 + 1.1 * e.s, 4 * k, 1.3 * k, 0.32 * k);
    }
  }

  // ---------- Stile ----------
  // f Form · col Farbe (linear), var Streuung · a Deckkraft · heat, cool Glut und Abkühlung · grow Größe nach Alter hoch grow
  // drag g turb wind spin Bewegung · in, out Ein- und Ausblenden · len, up Streckung · hit Boden · add leuchtend · pr Rang
  const NASS = [0.74, 0.83, 0.88];
  const st = {
    blitz: { f: F.flash, col: [15, 10, 5], add: 1, in: 0, out: 0.8, pr: 3, push: 1.2, grow: 0.4 },
    feuer: { f: F.pyro, col: [0.1, 0.085, 0.073], var: 0.25, heat: 1, cool: 4, grow: 0.3, drag: 7, g: -0.9, turb: 1.3, spin: 0.9, in: 0.01, out: 0.65, wind: 0.5, pr: 2.5 },
    russ: { f: F.pyro, col: [0.155, 0.14, 0.127], var: 0.16, a: 0.95, grow: 0.5, drag: 3, g: -0.6, turb: 1.3, spin: 0.7, in: 0.12, out: 0.8, wind: 0.8, pr: 2 },
    rauch: { f: F.puff, col: [0.155, 0.14, 0.127], var: 0.12, a: 0.9, grow: 0.5, drag: 3, g: -0.6, turb: 1.5, spin: 0.9, in: 0.1, out: 0.85, wind: 0.8, pr: 1.8 },
    qualm: { f: F.puff, col: [0.1, 0.092, 0.085], var: 0.18, a: 0.74, grow: 0.6, drag: 0.8, g: -0.1, turb: 0.32, spin: 0.6, in: 0.1, out: 0.8, wind: 1, pr: 1 },
    faden: { f: F.wisp, col: [0.7, 0.68, 0.65], var: 0.08, a: 0.5, grow: 0.6, in: 0.02, out: 0.9, pr: 0.9 },
    fahne: { f: F.wisp, col: [0.16, 0.145, 0.13], var: 0.2, a: 0.8, grow: 0.6, drag: 2, g: -0.1, turb: 0.5, spin: 0.8, in: 0.05, out: 0.85, wind: 0.8, pr: 0.8 },
    band: { f: F.spark, col: [0.6, 0.585, 0.56], a: 0.4, grow: 0.7, in: 0.02, out: 0.95, pr: 0.8, push: 0 },
    schweif: { f: F.puff, col: [0.62, 0.6, 0.57], var: 0.12, a: 0.62, grow: 0.45, drag: 3, g: -0.05, turb: 0.45, spin: 0.9, in: 0.02, out: 0.85, wind: 0.7, pr: 1.2 },
    pulver: { f: F.puff, col: [0.46, 0.43, 0.39], var: 0.1, a: 0.5, grow: 0.4, drag: 6, g: -0.15, turb: 0.8, spin: 0.9, in: 0.03, out: 0.9, wind: 0.8, pr: 1.2 },
    staub: { f: F.puff, col: [0.3, 0.235, 0.165], var: 0.12, a: 0.5, grow: 0.45, drag: 4.5, g: -0.06, turb: 0.6, spin: 0.6, in: 0.06, out: 0.9, wind: 0.6, pr: 1, len: 0.1 },
    erde: { f: F.spray, col: [0.11, 0.08, 0.052], var: 0.3, grow: 0.5, drag: 1.4, g: 6, up: 3.5, len: 0.1, in: 0, out: 0.45, pr: 2 },
    funke: { f: F.spark, heat: 1, cool: 1.6, add: 1, len: 0.045, g: 6.5, drag: 1.2, hit: 1, in: 0, out: 0.35, pr: 1, push: 1, col: [1, 1, 1] },
    asche: { f: F.glow, heat: 0, col: [6, 2.2, 0.4], add: 1, g: -0.5, drag: 0.8, turb: 2.4, wind: 0.8, in: 0, out: 0.6, pr: 0.5 },
    spur: { f: F.spark, heat: 0.95, add: 1, in: 0, out: 0, pr: 2.5, push: 1, col: [1, 1, 1] },
    stich: { f: F.jet, heat: 1.08, cool: 3, add: 0.6, in: 0, out: 0.35, pr: 3, push: 0.6, col: [1, 1, 1] },
    duese: { f: F.spark, heat: 1, add: 0.9, in: 0, out: 0, pr: 3, push: 0.5, col: [1, 1, 1] },
    flamme: { f: F.flame, heat: 0.76, add: 0.45, in: 0.3, out: 0.45, pr: 1.6, push: 0.4, col: [1, 1, 1] },
    tropf: { f: F.spark, col: [0.6, 0.68, 0.72], len: 0.04, g: 7, drag: 0.6, hit: 2, in: 0, out: 0.3, pr: 0.6, push: 1 },
    gischt: { f: F.spray, col: NASS, var: 0.06, a: 0.95, grow: 0.5, drag: 0.5, g: 8, up: 5, len: 0.075, in: 0, out: 0.5, pr: 2 },
    guss: { f: F.spray, col: NASS, var: 0.05, a: 0.95, grow: 0.5, drag: 0.4, g: 8, up: 5, len: 0.17, in: 0, out: 0.55, pr: 2.2 },
    dunst: { f: F.puff, col: NASS, var: 0.05, a: 0.4, grow: 0.5, drag: 2.2, g: 0.12, turb: 0.6, spin: 0.5, in: 0.12, out: 0.85, wind: 0.8, pr: 1 },
    dampf: { f: F.puff, col: [0.78, 0.79, 0.8], var: 0.05, a: 0.42, grow: 0.6, drag: 0.8, g: -0.12, turb: 0.28, spin: 0.5, in: 0.08, out: 0.9, wind: 1, pr: 0.9 },
    strahl: { f: F.beam, add: 1, in: 0, out: 0.85, pr: 3, push: 0, col: [8, 10, 16] },
    saeule: { f: F.shaft, add: 1, in: 0.05, out: 0.6, pr: 2, push: 0.2, col: [1, 1, 1] },
    glanz: { f: F.glint, add: 1, in: 0.2, out: 0.6, pr: 1.5, push: 1, rot: 0, col: [4, 3, 1.4] },
    kreuz: { f: F.plus, add: 0.55, in: 0.15, out: 0.4, pr: 1.5, push: 1, rot: 0, g: -0.1, drag: 1, col: [1, 2.4, 1.4] },
    schein: { f: F.glow, add: 1, in: 0, out: 0.8, pr: 1.5, push: 1, col: [3, 1.6, 0.6] },
    mote: { f: F.glow, add: 1, in: 0.15, out: 0.5, g: -0.35, drag: 0.7, turb: 1.2, pr: 0.9, col: [2, 2, 2] },
    kegel: { f: F.ray, add: 1, in: 0, out: 0, pr: 3, push: 0, col: [1.5, 1.2, 0.72] },
    welle: { f: F.ring, add: 0.5, in: 0, out: 0.9, grow: 0.5, pr: 1.5, push: 0.5, col: [1.6, 1.4, 1.1] },
  };
  /** Farbe des aufgewirbelten Bodens: Fx.soil, bei Schnee fast weiß. */
  const dirt = () => {
    const k = (sky.snow || 0) * 0.85;
    return k ? api.soil.map((x, i) => x + ([0.66, 0.7, 0.76][i] - x) * k) : api.soil;
  };

  /** Derselbe Boden als Staub in der Luft: heller und blasser. */
  const dusty = () => dirt().map((v, i) => v * 1.2 + [0.055, 0.066, 0.05][i]);

  // ---------- Bausteine ----------
  /** Zufällige Richtung: up = kleinste Höhe (0 Halbkugel, −1 Kugel). */
  const dome = (up = 0) => {
    const y = rr(up, 1),
      a = rnd() * 6.283,
      r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  const cone = (d, w) => {
    const e = dome(-1);
    return V3.norm([d[0] + e[0] * w, d[1] + e[1] * w, d[2] + e[2] * w]);
  };
  const toward = (a, b) => V3.norm([b[0] - a[0], b[1] - a[1], b[2] - a[2] || 1e-9]);
  const U = (a, d) => (a == null ? d : a.length ? rr(a[0], a[1]) : a);
  const many = (n) => (n > 3 ? Math.max(3, Math.round(n * GL.q.detail)) : Math.round(n));
  /**
   * n Partikel um einen Punkt. Angaben als Zahl oder [von, bis]: v Tempo, lift Auftrieb, off Abstand vom Punkt,
   * r0 r Größe, life, wait, k Stärke. Richtung: up (Halbkugel ab dieser Höhe), flat (waagerecht) oder dir mit wide.
   */
  function cloud(s, n, x, y, z, o) {
    for (let i = many(n); i-- > 0; ) {
      const d = o.dir ? cone(o.dir, o.wide ?? 0.3) : dome(o.up || 0);
      if (o.flat) {
        const l = Math.hypot(d[0], d[2]) || 1;
        d[0] /= l;
        d[2] /= l;
        d[1] = 0;
      }
      const v = U(o.v, 0),
        f = U(o.off, 0),
        p = part(s, x + d[0] * f, y + d[1] * f, z + d[2] * f, d[0] * v, d[1] * v + U(o.lift, 0), d[2] * v, U(o.life, 1), U(o.r0, 0.05), U(o.r, 0.2), U(o.wait, 0), U(o.k, 1), o.col);
      if (p < 0) continue;
      side(p, ...d);
      if (o.ring) P[p + 30] = o.ring;
    }
  }
  /** Stehender Streifen von (x, y, z) entlang v: Stichflamme, Blitz, Lichtsäule. r = halbe Breite. */
  function strip(s, x, y, z, vx, vy, vz, life, r, wait = 0, k = 1, col) {
    const o = part(s, x, y, z, vx, vy, vz, life, r, r, wait, k, col);
    if (o < 0) return;
    P[o] = x + vx;
    P[o + 1] = y + vy;
    P[o + 2] = z + vz;
    P[o + 15] = -1;
    P[o + 26] = 1;
  }
  /** Leuchtspur von a nach b in T Sekunden, len = Länge des Strichs. */
  function tracer(a, b, T, len, r, k = 1) {
    const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]].map((x) => x / T),
      o = part(st.spur, ...a, ...v, T, r, r, 0, k);
    if (o >= 0) P[o + 26] = len / (Math.hypot(...v) || 1);
  }
  /** Trümmer nach allen Seiten; list = Arten. */
  function scatter(list, n, x, y, z, v, o = {}) {
    for (let i = many(n); i-- > 0; ) {
      const d = dome(o.up ?? 0.35),
        k = v * rr(0.5, 1.15);
      toss(list[(rnd() * list.length) | 0], x + d[0] * 0.1, y + 0.1, z + d[2] * 0.1, d[0] * k, d[1] * k, d[2] * k, { ...o, s: (o.s || 1) * rr(0.6, 1.4) });
    }
  }
  /** Was wird getroffen? "land" "water" "hull" (Schiff) "air". */
  function where(x, y, z) {
    const g = land(x, z),
      w = sea();
    if (g < w - 0.03) return y > w + 0.8 ? "air" : y > w + 0.1 ? "hull" : "water";
    return y > g + 0.8 ? "air" : "land";
  }

  // ---------- Explosionen ----------
  const SHARDS = ["plate", "rod", "lump", "clod", "stone"];
  /**
   * Sprengung der Größe s (1 = ein Panzer fliegt in die Luft). Der Ort entscheidet: über Land Erde, Staub und Trichter,
   * am Schiff Gischt, in der Luft eine freie Wolke, im Wasser eine Fontäne.
   * o: { on: Untergrund, dirt: Erde, shards: Trümmer, soot: Rauch, mark: 0 ohne Bodenspur, shake }
   */
  function boom(x, y, z, s, o = {}) {
    const on = o.on || where(x, y, z);
    if (on == "water") return fount(x, z, s * 1.05, { hot: 1 });
    const q = Math.sqrt(s),
      dry = on == "land",
      up = on == "air" ? -0.9 : 0.05,
      earth = o.dirt ?? 1,
      soot = o.soot ?? 1;
    part(st.blitz, x, y + 0.25 * s, z, 0, 0, 0, 0.07, 0.55 * s, 1.15 * s);
    light(x, y + 0.6 * s, z, 3.4 * s + 0.5, [6.5, 2.3, 0.6], 0.62);
    // Kern: große Ballen, die gemeinsam eine Masse bilden
    cloud(st.feuer, 8, x, y + 0.14 * s, z, { up, off: [0, 0.14 * s], v: [0.4 * s, 1.9 * s], lift: 0.6 * q, life: [0.9, 1.7], r0: 0.13 * s, r: [0.3 * s, 0.55 * s], wait: [0, 0.02], k: [1.1, 1.35] });
    // Arme: in einigen Richtungen schießt das Feuer weiter hinaus
    for (let j = 0; j < 4; j++) {
      const d = dome(up),
        v = rr(2.8, 5.6) * s;
      for (let i = 0; i < 3; i++) {
        const k = v * (0.45 + i * 0.3);
        side(part(st.feuer, x + d[0] * 0.1 * s, y + 0.12 * s, z + d[2] * 0.1 * s, d[0] * k + pm(0.3), d[1] * k, d[2] * k + pm(0.3), rr(0.7, 1.2), 0.07 * s, (0.31 - i * 0.07) * rr(0.8, 1.2) * s, 0, rr(1, 1.25)), ...d);
      }
    }
    // Rauch: quillt aus dem Feuer, steigt und zerfasert
    cloud(st.russ, 9 * soot, x, y + 0.25 * s, z, { up: on == "air" ? -0.8 : 0.2, off: [0, 0.15 * s], v: [0.3 * s, 1.1 * s], lift: [0.3 * q, 1 * q], life: [1, 2], r0: 0.14 * s, r: [0.34 * s, 0.54 * s], wait: [0.05, 0.3] });
    cloud(st.rauch, 14 * soot, x, y + 0.3 * s, z, { up: on == "air" ? -0.8 : 0.1, off: [0.05 * s, 0.25 * s], v: [0.6 * s, 1.9 * s], lift: [0.2 * q, 1.3 * q], life: [0.8, 2.2], r0: 0.08 * s, r: [0.17 * s, 0.36 * s], wait: [0.08, 0.5] });
    cloud(st.fahne, 8 * soot, x, y + 0.55 * s, z, { up: 0.1, off: [0, 0.35 * s], v: [0.1, 0.6], lift: [0.4, 0.9], life: [1.2, 2.3], r0: 0.28 * s, r: [0.5 * s, 0.85 * s], wait: [0.3, 1.1] });
    cloud(st.funke, 28, x, y + 0.2 * s, z, { up: on == "air" ? -1 : 0.1, v: [2.5 * q, 9 * q], life: [0.2, 0.8], r0: [0.008 * s, 0.018 * s], r: 0.005 * s, k: [0.7, 1.1] });
    const n = o.shards ?? 9;
    scatter(on == "land" ? SHARDS : SHARDS.slice(0, 3), n, x, y, z, 4.2 * q, { s });
    scatter(["lump", "plate"], n / 4, x, y, z, 4.7 * q, { s, trail: st.fahne });
    quake(x, z, o.shake ?? 0.42 * s);
    const g = top(x, z);
    if (on == "air") {
      part(st.welle, x, y, z, 0, 0, 0, 0.22, 0.3 * s, 1.5 * s);
      return;
    }
    lay(G.shade, x - sky.sun[0] * 0.5 * s, z - sky.sun[2] * 0.5 * s, 0.4 * s, 1.2 * s, 2.2, { a: 0.5, grow: 0.4, in: 0.1, y: 0.03 });
    if (!dry) {
      cloud(st.gischt, 9, x, g, z, { up: 0.35, off: 0.2 * s, v: [1.5 * q, 3.4 * q], life: [0.45, 0.8], r0: 0.08 * s, r: [0.18 * s, 0.32 * s] });
      cloud(st.tropf, 14, x, g + 0.1, z, { up: 0.3, v: [2 * q, 5 * q], life: [0.5, 1], r0: 0.012 * s, r: 0.008 * s });
      lay(G.front, x, z, 0.3 * s, 1.5 * s, 1.7, { on: 2, a: 0.8, grow: 0.45, out: 0.7 });
      lay(G.ripple, x, z, 0.3 * s, 2.3 * s, 2, { on: 2, a: 0.6, grow: 0.7 });
      return;
    }
    // Erde: dunkle Garben, die aufschießen und zurückfallen; Staub, der flach nach außen läuft
    const c = dirt(),
      near = y - g < 0.5 * s + 0.25;
    if (near && earth) {
      cloud(st.erde, 9 * earth, x, g + 0.05, z, { up: 0.35, off: 0.12 * s, v: [2 * q, 4.4 * q], life: [0.4, 0.8], r0: 0.08 * s, r: [0.2 * s, 0.38 * s], wait: 0.01, col: c.map((v) => v * 0.45) });
      cloud(st.staub, 16 * earth, x, g + 0.08 * s, z, { flat: 1, off: 0.15 * s, v: [0.6 * s, 4.4 * s], lift: [0.05, 0.4], life: [0.9, 2], r0: 0.1 * s, r: [0.3 * s, 0.6 * s], wait: [0, 0.06], col: dusty() });
    }
    lay(G.shock, x, z, 0.3 * s, 2.1 * s, 0.26, { col: c.map((v) => v * 2.2), a: 0.5, grow: 0.7, out: 0.95 });
    lay(G.sheet, x, z, 0.25 * s, 1.5 * s, 1.3, { col: c.map((v) => v * 1.4), a: 0.7, grow: 0.35, on: 1 });
    if (o.mark !== 0 && near) {
      mark("scorch", x, z, { size: s * 1.25 });
      if (s > 0.45) mark("crater", x, z, { size: s * 0.95 });
    }
  }
  /** Rauchsäule, die T Sekunden lang nachquillt. */
  function plume(x, y, z, s, T, style = st.russ) {
    const n = many(T * 9);
    for (let i = 0; i < n; i++)
      after(0.1 + (i / n) * T, () => part(style, x + pm(0.16) * s, y + 0.1 * s, z + pm(0.16) * s, pm(0.25), rr(0.9, 1.7) * Math.sqrt(s) * (1 - 0.4 * (i / n)), pm(0.25), rr(1.7, 3), 0.16 * s, rr(0.4, 0.75) * s));
  }
  /** Große Sprengung: Haupt- und Nebenexplosionen, brennende Brocken mit Fahnen, stehende Rauchsäule. */
  function big(x, y, z, s) {
    const on = where(x, y, z);
    if (on == "water") return fount(x, z, 1.6 * s, { hot: 1 });
    boom(x, y, z, 1.35 * s, { on, shards: 12, shake: 0.62 * s });
    for (let i = 0; i < 3; i++)
      after(0.1 + 0.11 * i, () => {
        const a = rnd() * 6.283,
          d = rr(0.3, 0.65) * s;
        boom(x + Math.cos(a) * d, y + rr(0.05, 0.4) * s, z + Math.sin(a) * d, rr(0.45, 0.75) * s, { on, mark: 0, shards: 3, dirt: 0.3, soot: 0.6, shake: 0.45 * s });
      });
    scatter(["lump", "wheel", "plate", "rod"], 6, x, y, z, 5.4 * Math.sqrt(s), { s: 1.4 * s, trail: st.qualm, life: 3 });
    plume(x, y, z, s, 1.5);
  }
  /** Feuerpilz: ein aufsteigender Wirbelring trägt die Kappe, darunter zieht der Stiel Staub nach. */
  function ball(x, y, z, s) {
    const on = where(x, y, z);
    if (on == "water") return fount(x, z, 2.2 * s, { hot: 1 });
    const g = top(x, z),
      q = Math.sqrt(s),
      c = on == "land" ? dirt() : NASS,
      hot = { ...st.feuer, cool: 1.35, drag: 1.5, g: -0.5, out: 0.6, pr: 3 },
      R = vortex(x, g + 0.55 * s, z, 0.42 * s, 0.3 * s, 1.15 * s * q, 1.75 * q);
    boom(x, y, z, 1.6 * s, { on, shards: 16, soot: 0.5, shake: 1 });
    light(x, y + 1.6 * s, z, 6.5 * s, [6, 2, 0.5], 1.5);
    cloud(hot, 26, x, g + 0.5 * s, z, { up: -0.6, off: [0.1 * s, 0.5 * s], v: [0.5, 1.8 * s], lift: 1.2, life: [2, 3.3], r0: 0.2 * s, r: [0.42 * s, 0.72 * s], wait: [0, 0.12], k: [1, 1.3], ring: R });
    cloud(st.russ, 14, x, g + 0.6 * s, z, { up: -0.2, off: [0.2 * s, 0.5 * s], v: [0.3, 1], lift: 1, life: [2.6, 4], r0: 0.25 * s, r: [0.5 * s, 0.85 * s], wait: [0.35, 1.1], ring: R });
    plume(x, g, z, 1.05 * s, 2.2);
    // Fußwelle
    cloud(on == "land" ? st.staub : st.dunst, 30, x, g + 0.1 * s, z, { flat: 1, off: 0.3 * s, v: [2 * s, 8 * s], lift: [0.05, 0.5], life: [1.4, 3], r0: 0.2 * s, r: [0.5 * s, 0.95 * s], wait: [0, 0.1], col: on == "land" ? dusty() : NASS });
    lay(G.shock, x, z, 0.5 * s, 4.6 * s, 0.5, { col: c.map((v) => v * 2), a: 0.5, grow: 0.7, out: 0.95 });
    quake(x, z, 1);
  }
  /** Wassersäule. s = 1: eine Granate. o: { hot: Sprengblitz am Fuß, y: Höhe, falls nicht aus dem Meer } */
  function fount(x, z, s, o = {}) {
    const y = o.y ?? sea(),
      q = Math.sqrt(s);
    if (o.hot) {
      part(st.schein, x, y + 0.12 * s, z, 0, 0, 0, 0.11, 0.45 * s, 0.75 * s, 0, 1, [5, 2.6, 1]);
      light(x, y + 0.4 * s, z, 2 * s, [4, 2.2, 1], 0.2);
      cloud(st.funke, 8, x, y + 0.1, z, { up: 0.3, v: [2 * q, 6 * q], life: [0.15, 0.4], r0: 0.012 * s, r: 0.005 * s });
    }
    // Säule: schnelle Garben oben, langsame halten den Fuß, damit sie nicht abhebt
    const n = many(16);
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1),
        w = (0.5 - 0.3 * k) * s;
      part(st.guss, x + pm(0.1) * s, y, z + pm(0.1) * s, pm(w), (1.1 + 5.2 * k) * q, pm(w), (0.55 + 0.55 * k) * q * rr(0.9, 1.15), 0.12 * s, rr(0.32, 0.44) * (1 - 0.25 * k) * s, 0.05 * (1 - k));
    }
    cloud(st.gischt, 13, x, y, z, { up: 0.5, off: 0.1 * s, v: [1.7 * q, 3.4 * q], life: [0.4, 0.75], r0: 0.08 * s, r: [0.2 * s, 0.34 * s], k: 0.9 });
    cloud(st.dunst, 13, x, y + 0.25 * s, z, { up: 0.1, v: [0.2 * s, 1.1 * s], lift: [0.4 * q, 2.6 * q], life: [0.8, 1.8], r0: 0.14 * s, r: [0.26 * s, 0.6 * s], wait: [0.06, 0.55] });
    cloud(st.tropf, 24, x, y + 0.1, z, { up: 0.5, v: [2 * q, 6 * q], life: [0.6, 1.2], r0: 0.012 * s, r: 0.007 * s });
    lay(G.front, x, z, 0.16 * s, 1.25 * s, 1.8, { on: 2, a: 0.95, grow: 0.45, out: 0.7 });
    lay(G.foam, x, z, 0.3 * s, 0.72 * s, 3.4, { on: 2, a: 0.85, grow: 0.4, in: 0.03, out: 0.6 });
    lay(G.ripple, x, z, 0.3 * s, 2.5 * s, 2.3, { on: 2, a: 0.6, grow: 0.7 });
    // Die Säule fällt zurück
    after(0.8 * q, () => {
      lay(G.foam, x + pm(0.1) * s, z + pm(0.1) * s, 0.2 * s, 0.6 * s, 2, { on: 2, a: 0.8, grow: 0.5, out: 0.7 });
      cloud(st.gischt, 5, x, y, z, { up: 0.3, off: 0.15 * s, v: [0.8, 1.6 * q], life: [0.3, 0.5], r0: 0.05 * s, r: [0.12 * s, 0.2 * s], k: 0.8 });
    });
    quake(x, z, 0.24 * s);
  }
  /** Mündungsfeuer in Richtung d: Stichflamme, Blitz, Pulverdampf nach vorn und zur Seite, Staubsprung am Boden. */
  function muzzle(x, y, z, d, s, o = {}) {
    const h = Math.hypot(d[0], d[2]) || 1,
      n = [-d[2] / h, 0, d[0] / h],
      q = Math.sqrt(s),
      g = top(x, z),
      e = cone(d, 0.28);
    strip(st.stich, x, y, z, d[0] * s, d[1] * s, d[2] * s, 0.085 + 0.035 * s, 0.2 * s, 0, 1.05);
    strip(st.stich, x, y, z, e[0] * 0.6 * s, e[1] * 0.6 * s, e[2] * 0.6 * s, 0.07 + 0.02 * s, 0.15 * s, 0.012);
    part(st.blitz, x + d[0] * 0.12 * s, y + d[1] * 0.12 * s, z + d[2] * 0.12 * s, 0, 0, 0, 0.05, 0.2 * s, 0.5 * s);
    light(x + d[0] * 0.4 * s, y + d[1] * 0.4 * s + 0.1, z + d[2] * 0.4 * s, 1.1 + 1.4 * s, [5, 2.4, 0.9], 0.08 + 0.07 * s);
    cloud(st.pulver, 6 + 7 * s, x, y, z, { dir: d, wide: 0.26, v: [0.8 * q, 6 * q], life: [0.5 + 0.2 * s, 0.9 + 0.6 * s], r0: 0.07 * s, r: [0.13 * s, 0.3 * s], wait: [0.01, 0.06] });
    cloud(st.fahne, 3 + 2 * s, x, y, z, { dir: d, wide: 0.3, v: [1 * q, 4 * q], life: [0.7, 1.2 + 0.5 * s], r0: 0.12 * s, r: [0.3 * s, 0.45 * s], wait: [0.04, 0.12], col: [0.4, 0.375, 0.345], k: 0.8 });
    if (o.gross) {
      // Schiffsgeschütz: Der Feuerball rollt aus dem Rohr und wird zu braunem Qualm
      cloud({ ...st.feuer, cool: 7 }, 15, x + d[0] * 0.2 * s, y + d[1] * 0.2 * s, z + d[2] * 0.2 * s, { dir: d, wide: 0.4, v: [1.2, 7.5 * q], life: [0.4, 0.9], r0: 0.08 * s, r: [0.12 * s, 0.25 * s], k: [0.95, 1.2] });
      cloud(st.rauch, 13, x, y, z, { dir: d, wide: 0.36, v: [1.2, 6.5 * q], life: [0.7, 1.7], r0: 0.08 * s, r: [0.17 * s, 0.36 * s], wait: [0.03, 0.12], col: [0.27, 0.235, 0.2] });
    } else if (s > 0.5)
      for (const k of [-1, 1]) {
        // Mündungsbremse
        strip(st.stich, x, y, z, (n[0] * k - d[0] * 0.45) * 0.3 * s, 0.03, (n[2] * k - d[2] * 0.45) * 0.3 * s, 0.055, 0.09 * s, 0, 0.95);
        cloud(st.pulver, 3 * s, x, y, z, { dir: [n[0] * k, 0, n[2] * k], wide: 0.35, v: [0.8, 3.4 * q], life: [0.5, 1.1], r0: 0.05 * s, r: [0.13 * s, 0.26 * s], wait: 0.01 });
      }
    if (s > 0.3 && y - g < 0.6 * s + 0.2) {
      const a = x + d[0] * 0.55 * s,
        b = z + d[2] * 0.55 * s;
      if (wet(a, b)) {
        lay(G.ripple, a, b, 0.2 * s, 1.3 * s, 1.2, { on: 2, a: 0.55, grow: 0.7 });
        if (s > 0.7) cloud(st.dunst, 5, a, g + 0.05, b, { flat: 1, v: [0.8, 2.6 * s], life: [0.5, 1], r0: 0.08 * s, r: [0.2 * s, 0.34 * s], k: 0.7 });
      } else {
        lay(G.sheet, a, b, 0.15 * s, 0.85 * s, 0.8, { col: dirt().map((v) => v * 1.4), a: 0.5, grow: 0.4, on: 1 });
        cloud(st.staub, 5 * s, a, g + 0.05, b, { flat: 1, v: [0.8, 2.8 * s], life: [0.6, 1.2], r0: 0.07 * s, r: [0.18 * s, 0.34 * s], col: dusty(), k: 0.8 });
      }
    }
    cloud(st.funke, 6 * s, x, y, z, { dir: d, wide: 0.4, v: [3 * q, 8 * q], life: [0.08, 0.26], r0: 0.01 * s, r: 0.004 });
    quake(x, z, 0.14 * s);
  }
  /** Einschlag einer Kugel: Funken auf Blech, Staub im Boden, Spritzer im Wasser. */
  function ping([x, y, z], d, s = 1) {
    if (where(x, y, z) == "water") {
      const w = sea();
      part(st.gischt, x, w, z, pm(0.1), rr(1.3, 2.1), pm(0.1), 0.36, 0.03, 0.11 * s);
      lay(G.ripple, x, z, 0.03, 0.3 * s, 0.7, { on: 2, a: 0.6 });
      return;
    }
    const metal = y > top(x, z) + 0.08;
    cloud(st.funke, 3, x, y, z, { dir: [-d[0], 0.8, -d[2]], wide: 0.8, v: [1.5, 4.5], life: [0.08, 0.26], r0: 0.007 * s, r: 0.004 });
    part(st.schein, x, y, z, 0, 0, 0, 0.045, 0.1 * s, 0.05 * s, 0, 1, [4, 2.4, 1]);
    if (!metal || rnd() < 0.4) part(st.staub, x, y, z, pm(0.25) - d[0] * 0.3, rr(0.3, 0.8), pm(0.25) - d[2] * 0.3, rr(0.4, 0.8), 0.03 * s, 0.14 * s, 0, 0.9, metal ? [0.3, 0.29, 0.28] : dusty());
  }
  /** Sprengwolke der Flak: harter Blitz, dunkle Wolke, Splitter nach allen Seiten. */
  function puffball(x, y, z, s) {
    part(st.blitz, x, y, z, 0, 0, 0, 0.055, 0.25 * s, 0.6 * s);
    light(x, y, z, 1.6 * s, [4, 2, 0.8], 0.12);
    cloud(st.feuer, 4, x, y, z, { up: -1, v: [0.4, 1.4 * s], life: [0.35, 0.6], r0: 0.06 * s, r: [0.13 * s, 0.22 * s], k: [0.9, 1.1] });
    cloud(st.russ, 5, x, y, z, { up: -1, v: [0.2, 0.7 * s], life: [0.9, 1.5], r0: 0.09 * s, r: [0.24 * s, 0.34 * s], wait: [0.02, 0.06], col: [0.12, 0.113, 0.107] });
    cloud(st.rauch, 10, x, y, z, { up: -1, off: 0.1 * s, v: [0.6 * s, 1.8 * s], life: [0.7, 1.6], r0: 0.06 * s, r: [0.13 * s, 0.24 * s], wait: [0.03, 0.1], col: [0.14, 0.13, 0.122] });
    cloud(st.fahne, 3, x, y, z, { up: -1, v: [0.1, 0.4], life: [1.2, 2], r0: 0.15 * s, r: [0.35 * s, 0.5 * s], wait: [0.2, 0.5], k: 0.8 });
    cloud(st.funke, 12, x, y, z, { up: -1, v: [3, 8], life: [0.08, 0.3], r0: 0.009 * s, r: 0.004 });
    part(st.welle, x, y, z, 0, 0, 0, 0.13, 0.15 * s, 0.75 * s, 0, 0.22);
    quake(x, z, 0.08 * s);
  }

  // ---------- Kleine Wirkungen ----------
  /** Farbe c auf die Helligkeit v gebracht, einen Hauch entsättigt. */
  const tint = (c, v) => {
    const m = Math.max(...c, 1e-3);
    return c.map((x) => ((x / m) * 0.9 + 0.1) * v);
  };
  const foot = (x, y, z) => {
    const g = top(x, z);
    return y - g > 1 ? y - 0.35 : g + 0.02;
  };
  const glow = (x, y, z, r, life, col, wait = 0) => part(st.schein, x, y, z, 0, 0, 0, life, r * 0.6, r, wait, 1, col);
  /** Funkelnde Lichtkreuze, die n-mal um den Punkt aufblitzen. */
  const twinkle = (n, x, y, z, w, h, r, col, T = 0.6) => {
    for (let i = many(n); i-- > 0; ) part(st.glanz, x + pm(w), y + rr(0, h), z + pm(w), 0, rr(0.05, 0.35), 0, rr(0.22, 0.42), r * 0.5, r * rr(0.7, 1.3), rr(0, T), 1, col);
  };
  const BURST = {
    muzzle: (x, y, z, s, o) => muzzle(x, y, z, o.dir ? V3.norm(o.dir) : [1, 0, 0], s),
    blast: (x, y, z, s) => boom(x, y, z, s),
    big,
    fireball: ball,
    splash: (x, y, z, s) => fount(x, z, 0.85 * s),
    /** Aufbrodelndes Wasser. */
    foam(x, y, z, s) {
      lay(G.foam, x, z, 0.35 * s, 0.95 * s, 3.4, { on: 2, a: 0.9, grow: 0.5, in: 0.08 });
      lay(G.ripple, x, z, 0.4 * s, 2 * s, 2.4, { on: 2, a: 0.5, grow: 0.8 });
      for (let i = many(16); i-- > 0; ) {
        const a = rnd() * 6.283,
          r = Math.sqrt(rnd()) * 0.6 * s,
          t = rr(0, 0.9),
          p = [x + Math.cos(a) * r, sea(), z + Math.sin(a) * r];
        part(st.gischt, ...p, pm(0.2), rr(0.8, 1.7), pm(0.2), rr(0.3, 0.55), 0.04, rr(0.1, 0.18) * Math.sqrt(s), t, 0.9);
        if (i % 2) part(st.dunst, ...p, pm(0.3), rr(0.15, 0.5), pm(0.3), rr(0.8, 1.6), 0.1, rr(0.22, 0.4) * Math.sqrt(s), t, 0.7);
        if (i % 3 == 0) lay(G.foam, p[0], p[2], 0.1 * s, 0.35 * s, rr(1.6, 2.8), { on: 2, a: 0.8, wait: t, grow: 0.5 });
      }
    },
    ripple(x, y, z, s) {
      for (const w of [0, 0.35]) lay(G.ripple, x, z, 0.1 * s, 1.1 * s, 1.8, { on: 2, a: 0.7, wait: w, grow: 0.8 });
    },
    spray(x, y, z, s, o) {
      const d = o.dir ? V3.norm([o.dir[0], (o.dir[1] || 0) + 0.7, o.dir[2]]) : [0, 1, 0],
        q = Math.sqrt(s);
      cloud(st.gischt, 7, x, y, z, { dir: d, wide: 0.45, v: [1.4 * q, 3.4 * q], life: [0.35, 0.65], r0: 0.05 * s, r: [0.14 * s, 0.26 * s] });
      cloud(st.tropf, 10, x, y, z, { dir: d, wide: 0.6, v: [1.5 * q, 4 * q], life: [0.4, 0.8], r0: 0.01 * s, r: 0.006 * s });
      cloud(st.dunst, 4, x, y, z, { dir: d, wide: 0.5, v: [0.4, 1.4], life: [0.5, 1.1], r0: 0.08 * s, r: [0.2 * s, 0.36 * s], k: 0.8 });
    },
    dust(x, y, z, s) {
      const g = top(x, z),
        c = wet(x, z) ? NASS : dusty();
      cloud(st.staub, 17, x, g + 0.05, z, { flat: 1, off: [0.1 * s, 0.45 * s], v: [0.6 * s, 2.8 * s], lift: [0.05, 0.4], life: [0.8, 1.8], r0: 0.09 * s, r: [0.25 * s, 0.5 * s], col: c });
      cloud(st.staub, 6, x, g + 0.15 * s, z, { up: 0.3, v: [0.2, 0.9], lift: [0.2, 0.6], life: [0.8, 1.6], r0: 0.1 * s, r: [0.22 * s, 0.4 * s], col: c });
      lay(G.sheet, x, z, 0.2 * s, 1.1 * s, 1.1, { col: c, a: 0.55, grow: 0.4 });
    },
    smoke: (x, y, z, s) => cloud(st.qualm, 10, x, y, z, { up: 0, off: [0, 0.12 * s], v: [0.2, 0.7 * s], lift: [0.4, 1], life: [1.1, 2.3], r0: 0.12 * s, r: [0.26 * s, 0.5 * s], wait: [0, 0.3] }),
    /** Funken; mit o.col elektrisch: Lichtbögen und kalte Funken. */
    sparks(x, y, z, s, o) {
      const q = Math.sqrt(s),
        w = o.dir ? { dir: V3.norm(o.dir), wide: 0.5 } : { up: 0.05 };
      if (!o.col) {
        cloud(st.funke, 24, x, y, z, { ...w, v: [1.5 * q, 6 * q], life: [0.25, 0.8], r0: [0.007 * s, 0.014 * s], r: 0.004 * s, k: [0.7, 1.1] });
        glow(x, y, z, 0.35 * s, 0.12, [4, 2.2, 0.9]);
        light(x, y + 0.1, z, 1.4 * s, [3, 1.5, 0.6], 0.2);
        return;
      }
      const c = tint(o.col, 7);
      for (const t of [0, 0.09, 0.2, 0.33]) {
        for (let i = 0; i < 2; i++) {
          const d = dome(-0.2),
            r = rr(0.25, 0.5) * s;
          trace(jag([x + pm(0.1), y + pm(0.1), z + pm(0.1)], [x + d[0] * r, y + d[1] * r, z + d[2] * r], 3, 0.12 * s), 0.024 * s, rr(0.05, 0.09), t, c);
        }
        light(x, y + 0.2, z, 1.2 * s, tint(o.col, 2.4), 0.07, t);
      }
      cloud({ ...st.funke, heat: 0 }, 14, x, y, z, { ...w, v: [1 * q, 3.6 * q], life: [0.2, 0.6], r0: 0.007 * s, r: 0.003 * s, wait: [0, 0.35], col: c });
    },
    debris(x, y, z, s) {
      scatter(SHARDS, 9, x, y, z, 3.6 * Math.sqrt(s), { s });
      cloud(st.staub, 5, x, y, z, { up: 0.2, v: [0.3, 1.2], life: [0.6, 1.2], r0: 0.08 * s, r: [0.2 * s, 0.35 * s], col: dusty() });
    },
    flak: puffball,
    /** Treffer auf Panzerung: Funkengarbe entgegen der Schussrichtung. */
    hit(x, y, z, s, o) {
      const d = o.dir ? V3.norm([-o.dir[0], Math.abs(o.dir[1] || 0) + 0.45, -o.dir[2]]) : [0, 1, 0],
        q = Math.sqrt(s);
      part(st.blitz, x, y, z, 0, 0, 0, 0.05, 0.16 * s, 0.42 * s);
      light(x, y + 0.15, z, 1.4 * s, [4, 2, 0.8], 0.12);
      cloud(st.funke, 20, x, y, z, { dir: d, wide: 0.6, v: [2 * q, 7 * q], life: [0.15, 0.55], r0: [0.007 * s, 0.015 * s], r: 0.004 * s });
      cloud(st.rauch, 7, x, y, z, { dir: d, wide: 0.7, v: [0.4, 1.8], life: [0.4, 1], r0: 0.04 * s, r: [0.08 * s, 0.17 * s], wait: [0.02, 0.1] });
      cloud(st.fahne, 3, x, y, z, { dir: d, wide: 0.5, v: [0.2, 0.8], life: [0.7, 1.3], r0: 0.08 * s, r: [0.22 * s, 0.32 * s], wait: 0.08, k: 0.8 });
      scatter(["plate", "lump"], 2, x, y, z, 2.6 * q, { s: 0.6 * s });
      quake(x, z, 0.1 * s);
    },
    heal(x, y, z, s) {
      const g = foot(x, y, z);
      lay(G.halo, x, z, 0.25 * s, 0.8 * s, 1, { col: [0.3, 1, 0.5], a: 0.45, grow: 0.5 });
      for (let i = 0; i < 7; i++) part(st.kreuz, x + pm(0.42) * s, g + rr(0.1, 0.5) * s, z + pm(0.32) * s, 0, rr(0.45, 0.9), 0, rr(0.8, 1.2), 0.06 * s, rr(0.09, 0.15) * s, i * 0.07);
      cloud(st.mote, 12, x, g + 0.1, z, { up: 0.1, off: [0.1 * s, 0.5 * s], v: [0, 0.3], lift: [0.2, 0.7], life: [0.7, 1.4], r0: 0.03 * s, r: 0.012 * s, wait: [0, 0.5], col: [0.7, 2.2, 1.1] });
    },
    /** Eroberung: Lichtsäule in Spielerfarbe, Staubring, segelnde Tuchfetzen. */
    capture(x, y, z, s, o) {
      const g = top(x, z) + 0.02,
        c = o.col || [1, 0.8, 0.4];
      strip(st.saeule, x, g, z, 0, 2.4 * s, 0, 1.6, 0.66 * s, 0, 1, tint(c, 1.15));
      strip(st.saeule, x, g, z, 0, 1.6 * s, 0, 1.2, 0.32 * s, 0.05, 1, tint(c, 1.6));
      lay(G.halo, x, z, 0.3 * s, 1.3 * s, 0.7, { col: tint(c, 0.8), a: 0.5, grow: 0.4 });
      lay(G.sheet, x, z, 0.3 * s, 1.5 * s, 1.2, { col: dirt().map((v) => v * 1.4), a: 0.6, grow: 0.4, on: 1 });
      light(x, y + 0.5, z, 2.4 * s, tint(c, 3), 0.8);
      cloud(st.staub, 22, x, g + 0.05, z, { flat: 1, off: [0.35 * s, 0.6 * s], v: [1.6 * s, 3 * s], lift: [0.05, 0.3], life: [0.7, 1.5], r0: 0.1 * s, r: [0.22 * s, 0.4 * s], col: wet(x, z) ? NASS : dusty() });
      for (let i = many(11); i-- > 0; ) {
        const d = dome(0.55),
          v = rr(2.4, 5) * Math.sqrt(s);
        toss("scrap", x + d[0] * 0.15, y + 0.1, z + d[2] * 0.15, d[0] * v, d[1] * v * 1.25, d[2] * v, { loose: 1, life: rr(1.5, 2.6), s: rr(0.6, 1.1) * s, spin: 0.6, col: tint(c, 0.8) });
      }
      cloud(st.mote, 10, x, g + 0.1, z, { up: 0.2, off: [0.1, 0.4 * s], v: [0, 0.4], lift: [0.5, 1.4], life: [0.7, 1.3], r0: 0.025 * s, r: 0.01 * s, wait: [0, 0.5], col: tint(c, 3) });
    },
    coins(x, y, z, s) {
      for (let i = many(9); i-- > 0; ) {
        const d = dome(0.75),
          v = rr(2.6, 4) * Math.sqrt(s);
        toss("coin", x + d[0] * 0.1, y + 0.05, z + d[2] * 0.1, d[0] * v, d[1] * v, d[2] * v, { life: rr(1.1, 1.7), g: 9, s: rr(0.8, 1.15) * s, wait: i * 0.025 });
      }
      glow(x, y + 0.1, z, 0.6 * s, 0.3, [3, 2, 0.6]);
      light(x, y + 0.4, z, 1.6 * s, [2.6, 1.7, 0.5], 0.4);
      twinkle(9, x, y + 0.15, z, 0.45 * s, 0.8 * s, 0.14 * s, [6, 4.4, 1.7], 0.9);
    },
    /** Befehlspunkte: kaltes Licht zieht sich zusammen und steigt. */
    cp(x, y, z, s) {
      lay(G.halo, x, z, 0.9 * s, 0.2 * s, 0.5, { col: [0.5, 1, 1.9], a: 0.7, grow: 0.7 });
      const n = many(14);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + pm(0.2),
          v = rr(1.2, 1.8) * s;
        part({ ...st.mote, drag: 2.2, turb: 0 }, x + Math.cos(a) * 0.65 * s, y + rr(-0.1, 0.1), z + Math.sin(a) * 0.65 * s, -Math.cos(a) * v, rr(0.6, 1.3), -Math.sin(a) * v, rr(0.6, 1), 0.03 * s, 0.012 * s, 0, 1, [1.6, 2.8, 5]);
      }
      glow(x, y + 0.35 * s, z, 0.55 * s, 0.45, [0.8, 1.6, 3.2], 0.3);
      twinkle(5, x, y + 0.3 * s, z, 0.2 * s, 0.6 * s, 0.17 * s, [2.4, 4, 7], 0.6);
      light(x, y + 0.5, z, 1.8 * s, [0.8, 1.6, 3], 0.7);
    },
    levelup(x, y, z, s) {
      const g = foot(x, y, z);
      strip(st.saeule, x, g, z, 0, 1.7 * s, 0, 1.2, 0.5 * s, 0, 1, [1.9, 1.35, 0.5]);
      lay(G.halo, x, z, 0.2 * s, 0.95 * s, 0.8, { col: [1.5, 1, 0.35], a: 0.7, grow: 0.45 });
      const n = many(14);
      for (let i = 0; i < n; i++) {
        const a = i * 2.4;
        part({ ...st.mote, turb: 0.3 }, x + Math.cos(a) * 0.36 * s, g + 0.05, z + Math.sin(a) * 0.36 * s, -Math.sin(a) * 0.7, rr(0.8, 1.5), Math.cos(a) * 0.7, rr(0.6, 1), 0.028 * s, 0.01 * s, i * 0.035, 1, [5, 3.4, 1.1]);
      }
      twinkle(7, x, g + 0.3 * s, z, 0.32 * s, 0.8 * s, 0.16 * s, [6, 4.6, 2], 0.8);
      light(x, y + 0.5, z, 1.8 * s, [2.4, 1.6, 0.5], 0.7);
    },
    /** Aufscheinen: neue Einheit, Verstärkung einer Gruppe. */
    rise(x, y, z, s, o) {
      const g = foot(x, y, z),
        c = o.col || [0.85, 0.95, 1];
      strip(st.saeule, x, g, z, 0, 1.35 * s, 0, 0.95, 0.52 * s, 0, 1, tint(c, 1.15));
      lay(G.halo, x, z, 0.3 * s, 0.85 * s, 0.75, { col: tint(c, 0.9), a: 0.6, grow: 0.5 });
      cloud(st.mote, 9, x, g + 0.05, z, { up: 0, off: [0.15 * s, 0.45 * s], v: [0, 0.2], lift: [0.5, 1.2], life: [0.6, 1.1], r0: 0.026 * s, r: 0.01 * s, wait: [0, 0.4], col: tint(c, 2.6) });
    },
    /** Kiste geöffnet. */
    box(x, y, z, s) {
      scatter(["plank"], 6, x, y, z, 2.8 * Math.sqrt(s), { s: 0.9 * s, life: 1.5 });
      BURST.dust(x, y, z, 0.55 * s);
      glow(x, y + 0.1, z, 0.7 * s, 0.35, [3.2, 2.2, 0.9]);
      light(x, y + 0.4, z, 1.8 * s, [3, 2, 0.8], 0.5);
      twinkle(7, x, y + 0.1, z, 0.35 * s, 0.7 * s, 0.13 * s, [5, 4, 2], 0.7);
    },
    /** Aufsetzen am Boden. */
    land(x, y, z, s) {
      BURST.dust(x, y, z, 0.9 * s);
      scatter(["clod", "stone"], 5, x, y, z, 2 * Math.sqrt(s), { s: 0.7 * s, life: 1 });
      quake(x, z, 0.16 * s);
    },
    /** Störimpuls: kalter Blitz, Lichtbögen über den Boden, Knistern. s = Halbmesser. */
    emp(x, y, z, s) {
      const g = top(x, z),
        c = [3.4, 5.2, 9];
      part(st.blitz, x, y + 0.3, z, 0, 0, 0, 0.1, 0.4 * s, 0.8 * s, 0, 1, [6, 9, 15]);
      light(x, y + 0.6, z, 2.4 * s, [2.4, 4, 7], 0.5);
      for (const w of [0, 0.09]) lay(G.halo, x, z, 0.1 * s, 1.15 * s, 0.55, { col: [0.7, 1.4, 2.8], a: 0.9 - w * 4, grow: 0.6, wait: w, out: 0.8 });
      for (const t of [0, 0.1, 0.24]) {
        const n = many(6);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * 6.283 + rnd(),
            r = rr(0.6, 1.05) * s,
            q = [x + Math.cos(a) * r, 0, z + Math.sin(a) * r];
          q[1] = top(q[0], q[2]) + 0.06;
          trace(jag([x, g + 0.35, z], q, 4, 0.16 * s), 0.034, rr(0.06, 0.1), t, c);
        }
      }
      cloud({ ...st.funke, heat: 0, g: 2 }, 30, x, g + 0.1, z, { up: 0.1, off: [0.2 * s, 0.9 * s], v: [0.2, 1.2], life: [0.15, 0.45], r0: 0.009, r: 0.004, wait: [0, 0.8], col: c });
      quake(x, z, 0.3);
    },
    /** Ortungsringe, die über Wasser oder Boden laufen. */
    sonar(x, y, z, s, o) {
      const c = tint(o.col || [0.4, 0.85, 1], 0.95);
      for (let i = 0; i < 3; i++) lay(G.sonar, x, z, 0.08 * s, 1.5 * s, 1.5, { col: c, a: 0.75 - i * 0.15, wait: i * 0.34, grow: 0.75, in: 0.03, out: 0.75, y: 0.03 });
      glow(x, top(x, z) + 0.05, z, 0.3 * s, 0.5, tint(c, 1.6));
    },
  };
  /** Einmalige Wirkung am Ort p. */
  function burst(kind, p, o = {}) {
    (BURST[kind] || BURST.dust)(p[0], p[1], p[2], (o.size ?? 1) || 0.01, o);
  }

  // ---------- Blitz ----------
  /** Zackenlinie von a nach b: n-mal werden alle Mitten versetzt, jedes Mal halb so weit. */
  function jag(a, b, n, amp) {
    let l = [a, b];
    for (; n--; amp *= 0.54) {
      const o = [l[0]];
      for (let i = 1; i < l.length; i++) {
        const p = l[i - 1],
          q = l[i];
        o.push([(p[0] + q[0]) / 2 + pm(amp), (p[1] + q[1]) / 2 + pm(amp * 0.4), (p[2] + q[2]) / 2 + pm(amp)], q);
      }
      l = o;
    }
    return l;
  }
  /** Zeichnet die Linie l als Strahl der halben Breite r; end = Breite am Ende, fade = Anteil, über den der Anfang aufglimmt. */
  function trace(l, r, life, wait, col, k = 1, end = 0.45, fade = 0) {
    for (let i = 1; i < l.length; i++) {
      const p = l[i - 1],
        q = l[i],
        u = i / l.length;
      strip(st.strahl, ...p, q[0] - p[0], q[1] - p[1], q[2] - p[2], life, r * (1 - (1 - end) * u), wait, k * (fade ? Math.min(1, u / fade) : 1), col);
    }
  }
  /** Blitzschlag bei (x, z): drei Schläge durch denselben Kanal, Seitenäste, Licht. o.far: nur Wetterleuchten ohne Einschlag */
  function bolt(x, z, o = {}) {
    const g = top(x, z),
      c = [9, 11, 17],
      main = jag([x + pm(2.4), g + 11, z - 1 + pm(2)], [x, g, z], 6, 1.4),
      arms = [];
    for (let i = 0; i < 5; i++) {
      const j = 10 + ((rnd() * (main.length - 24)) | 0),
        p = main[j],
        e = [p[0] + pm(2.2), p[1] - rr(1, 3), p[2] + pm(2.2)];
      arms.push(jag(p, e, 3, 0.55));
      if (rnd() < 0.5) arms.push(jag(arms[arms.length - 1][4], [e[0] + pm(1), e[1] - rr(0.3, 1.2), e[2] + pm(1)], 2, 0.3));
    }
    for (const [t, life, k] of [[0, 0.07, 1], [0.1, 0.05, 0.6], [0.17, 0.24, 1]]) {
      trace(main, 0.09, life, t, c, k, 0.9, 0.4);
      for (let i = 12; i < main.length; i += 4) part(st.schein, ...main[i], 0, 0, 0, life, 0.75, 0.75, t, k * Math.min(1, i / 30), [0.3, 0.4, 0.8]);
      for (const l of arms) trace(l, 0.042, life * 0.6, t, c, k * 0.5, 0.3);
      after(t, () => glare(k, t > 0.15 ? 9 : 16));
      light(x, g + 1.4, z, 7, [4 * k, 5.5 * k, 9 * k], life + 0.1, t);
    }
    if (api.onbolt) api.onbolt(x, z);
    if (o.far) return;
    glow(x, g + 0.1, z, 0.8, 0.3, [1.5, 1.9, 3]);
    if (wet(x, z)) fount(x, z, 0.5);
    else {
      cloud(st.funke, 18, x, g + 0.05, z, { up: 0.15, v: [2, 6], life: [0.25, 0.7], r0: 0.011, r: 0.005 });
      cloud(st.staub, 6, x, g + 0.05, z, { flat: 1, v: [0.6, 2], life: [0.7, 1.4], r0: 0.08, r: [0.22, 0.4], col: dusty() });
      cloud(st.fahne, 4, x, g + 0.1, z, { up: 0.5, v: [0.1, 0.4], lift: [0.3, 0.7], life: [1.2, 2.4], r0: 0.08, r: [0.25, 0.4], wait: [0.1, 0.5] });
      mark("scorch", x, z, { size: 0.6 });
    }
    quake(x, z, 0.35);
  }

  // ---------- Geschosse ----------
  const between = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u],
    dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
    line = (a, b) => (u) => between(a, b, u),
    /** Wurfbahn, h = Scheitel über der Sehne. */
    arc = (a, b, h) => (u) => {
      const p = between(a, b, u);
      p[1] += 4 * h * u * (1 - u);
      return p;
    },
    start = (path) => toward(path(0), path(0.03));
  const NU = 1e-3; // lebt genau ein Bild
  /** Glühender Kopf eines Geschosses; jedes Bild erneuert. */
  const ember = (f, r, k = 1) => {
    part(st.schein, ...f.p, 0, 0, 0, NU, r, r, 0, 1, [8 * k, 4.2 * k, 1.5 * k]);
    strip(st.spur, f.p[0] - f.d[0] * r * 2.4, f.p[1] - f.d[1] * r * 2.4, f.p[2] - f.d[2] * r * 2.4, f.d[0] * r * 2.6, f.d[1] * r * 2.6, f.d[2] * r * 2.6, NU, r * 0.4, 0, k);
  };
  /** Dünner Dunstfaden längs der Bahn. */
  const thread = (r, life, k, len) => (x, y, z, f) =>
    strip(st.faden, x - f.d[0] * len, y - f.d[1] * len, z - f.d[2] * len, f.d[0] * len, f.d[1] * len, f.d[2] * len, rr(0.75, 1.2) * life, r * rr(0.8, 1.2), 0, k);
  /** Brennender Schwanz eines Geschosses; jedes Bild erneuert. */
  function burner(f, r) {
    const p = [0, 1, 2].map((i) => f.p[i] - f.d[i] * 0.15 * (f.s || 1));
    part(st.schein, ...p, 0, 0, 0, NU, r, r, 0, 1, [9, 5, 2]);
    const l = r * rr(4.4, 6);
    strip(st.duese, p[0] - f.d[0] * l, p[1] - f.d[1] * l, p[2] - f.d[2] * l, f.d[0] * l, f.d[1] * l, f.d[2] * l, NU, r * 0.62);
    if (sky.night > 0.2) light(...p, 1.6, [2.6, 1.3, 0.5], 0.05);
  }
  /** Rückstrahl beim Start einer Rakete. */
  function backblast(a, d, s) {
    strip(st.stich, ...a, -d[0] * 0.34 * s, -d[1] * 0.34 * s, -d[2] * 0.34 * s, 0.09, 0.11 * s);
    glow(...a, 0.3 * s, 0.12, [6, 3.2, 1.2]);
    light(...a, 1.6 * s, [3.4, 1.7, 0.6], 0.16);
    cloud(st.schweif, 6, ...a, { dir: [-d[0], -d[1] * 0.4, -d[2]], wide: 0.4, v: [0.5, 2.8 * s], life: [0.7, 1.4], r0: 0.08 * s, r: [0.2 * s, 0.38 * s] });
  }
  const puffs = (style, r, life, k = 1) => (x, y, z, f) => {
    const l = r * 2.6;
    strip(st.band, x - f.d[0] * l, y - f.d[1] * l, z - f.d[2] * l, f.d[0] * l * 2, f.d[1] * l * 2, f.d[2] * l * 2, life * 0.6, r * 0.8, 0, k * 0.8);
    part(style, x, y, z, pm(0.12), rr(-0.02, 0.1), pm(0.12), rr(life * 0.6, life * 1.25), r * rr(0.45, 0.7), r * rr(0.8, 1.45), 0, k * rr(0.55, 1));
  };
  // ms Dauer bis zum letzten Einschlag, n Schüsse, gap Abstand in ms, wide Streuung am Ziel. go(a, b, T, s, i) schießt einmal.
  const SHOT = {
    mg: {
      ms: 450,
      n: 6,
      gap: 55,
      wide: 0.14,
      go(a, b, T, s, i) {
        const d = toward(a, b);
        strip(st.stich, ...a, d[0] * 0.26 * s, d[1] * 0.26 * s, d[2] * 0.26 * s, 0.045, 0.055 * s, 0, 0.95);
        glow(...a, 0.13 * s, 0.05, [4, 2.2, 0.9]);
        if (i % 3 == 0) light(...a, 1.1, [2.4, 1.1, 0.4], 0.07);
        if (i % 2 == 0) part(st.pulver, ...a, d[0] * 1.2, 0.15, d[2] * 1.2, rr(0.35, 0.6), 0.03 * s, 0.11 * s, 0, 0.6);
        toss("case", a[0] - d[0] * 0.14, a[1], a[2] - d[2] * 0.14, -d[2] * 0.9 + pm(0.3), rr(1.2, 1.9), d[0] * 0.9 + pm(0.3), { life: 0.9, g: 9, s: 0.9 });
        tracer(a, b, T, 0.55, 0.012 * s, 0.92);
        after(T, () => ping(b, d, s));
      },
    },
    cannon: {
      ms: 350,
      wide: 0.1,
      go(a, b, T, s) {
        const d = toward(a, b);
        muzzle(...a, d, 0.62 * s);
        tracer(a, b, T, 0.75, 0.022 * s, 0.98);
        launch(T, line(a, b), { gap: 0.24, trail: thread(0.055 * s, 0.45, 0.42, 0.4) });
        after(T, () => boom(...b, 0.6 * s, { shards: 5, dirt: 0.7, soot: 0.75 }));
      },
    },
    /** Schiffsgeschütz. */
    heavy: {
      ms: 600,
      wide: 0.2,
      go(a, b, T, s) {
        const path = arc(a, b, 0.05 * dist(a, b));
        muzzle(...a, start(path), 1.2 * s, { gross: 1 });
        launch(T, path, { kit: "shell", s: 1.5 * s, gap: 0.22, trail: thread(0.085 * s, 0.8, 0.6, 0.42), tick: (f) => ember(f, 0.085 * s) });
        after(T, () => boom(...b, 0.92 * s, { shards: 7 }));
      },
    },
    /** Steilfeuer: hoher Bogen, fällt fast senkrecht. */
    shell: {
      ms: 1000,
      wide: 0.3,
      go(a, b, T, s) {
        const path = arc(a, b, Math.min(4.6, 0.9 + 0.36 * dist(a, b)));
        muzzle(...a, start(path), 0.95 * s);
        launch(T, path, { kit: "shell", s: 1.5 * s, gap: 0.24, trail: thread(0.07 * s, 0.65, 0.45, 0.42), tick: (f) => f.u > 0.5 && ember(f, 0.06 * s, 0.7) });
        after(T, () => boom(...b, 0.88 * s, { dirt: 1.4, shards: 7 }));
      },
    },
    rocket: {
      ms: 1100,
      n: 6,
      gap: 90,
      wide: 0.4,
      go(a, b, T, s) {
        const L = dist(a, b),
          low = arc(a, b, 0.3 + 0.17 * L),
          w = [pm(0.09), pm(0.09)],
          ph = rnd() * 6,
          path = (u) => {
            const p = low(u),
              k = Math.sin(u * 3.14) * Math.sin(u * 8 + ph);
            p[0] += w[0] * k * L * 0.4;
            p[2] += w[1] * k * L * 0.4;
            return p;
          };
        backblast(a, start(path), 0.8 * s);
        launch(T, path, { kit: "rocket", s: 1.05 * s, roll: 9, gap: 0.085, ease: (t) => t ** 1.35, trail: puffs(st.schweif, 0.15 * s, 1.2, 0.95), tick: (f) => burner(f, 0.085 * s) });
        after(T, () => boom(...b, 0.52 * s, { shards: 3, soot: 0.6, dirt: 0.7 }));
      },
    },
    /** Lenkflugkörper: steigt, schlängelt sich ein, trifft. */
    missile: {
      ms: 900,
      wide: 0.06,
      go(a, b, T, s) {
        const L = dist(a, b),
          d = toward([a[0], 0, a[2]], [b[0], 0, b[2]]),
          up = 0.1 + 0.14 * L,
          c1 = [a[0] + d[0] * 0.33 * L, Math.max(a[1], b[1]) + up, a[2] + d[2] * 0.33 * L],
          c2 = [b[0] - d[0] * 0.3 * L, b[1] + up * 0.9, b[2] - d[2] * 0.3 * L],
          ph = rnd() * 6,
          k = (rnd() < 0.5 ? -1 : 1) * rr(0.1, 0.17) * Math.sqrt(L),
          path = (u) => {
            const v = 1 - u,
              e = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u],
              q = k * Math.sin(u * 3.14) * Math.sin(u * 10 + ph);
            return [0, 1, 2].map((i) => a[i] * e[0] + c1[i] * e[1] + c2[i] * e[2] + b[i] * e[3] + (i == 0 ? -d[2] * q : i == 2 ? d[0] * q : q * 0.5));
          };
        backblast(a, start(path), 0.9 * s);
        launch(T, path, { kit: "missile", s: 1.05 * s, roll: 3, gap: 0.075, ease: (t) => 0.35 * t + 0.65 * t * t, trail: puffs(st.schweif, 0.17 * s, 1.5, 1), tick: (f) => burner(f, 0.1 * s) });
        after(T, () => boom(...b, 0.8 * s, { shards: 6, dirt: 0.8 }));
      },
    },
    flak: {
      ms: 500,
      n: 3,
      gap: 90,
      wide: 0.38,
      go(a, b, T, s) {
        const d = toward(a, b);
        muzzle(...a, d, 0.34 * s);
        tracer(a, b, T, 0.8, 0.016 * s, 0.95);
        after(T, () => puffball(...b, 0.72 * s));
      },
    },
    bomb: {
      ms: 700,
      wide: 0.25,
      go(a, b, T, s) {
        launch(T, (u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u * u, a[2] + (b[2] - a[2]) * u], { kit: "bomb", s: 1.15 * s });
        after(T, () => boom(...b, 0.98 * s, { dirt: 1.3 }));
      },
    },
    /** Torpedo: läuft dicht unter der Oberfläche, zieht eine Blasenbahn. */
    torpedo: {
      ms: 1200,
      wide: 0.1,
      go(a, b, T, s) {
        const w = sea(),
          p = [a[0], w - 0.014, a[2]],
          q = [b[0], w - 0.014, b[2]],
          d = toward(p, q),
          rot = Math.atan2(d[2], d[0]);
        BURST.spray(a[0], w, a[2], 0.6 * s, { dir: d });
        lay(G.ripple, a[0], a[2], 0.1, 0.9 * s, 1.3, { on: 2, a: 0.7, grow: 0.7 });
        launch(T, line(p, q), {
          kit: "torp",
          s: 1.1 * s,
          gap: 0.2,
          ease: (t) => 0.7 * t + 0.3 * t * t,
          trail: (x, y, z) => lay(G.wake, x - d[0] * 0.3, z - d[2] * 0.3, 0.2, 0.2, rr(1.5, 2.1), { on: 2, rot, asp: 0.32 * s, asp1: 1.15 * s, a: 0.8, ex: -1, grow: 0.7, in: 0.02, out: 0.75, col: [0.85, 1, 1.02] }),
        });
        after(T, () => {
          if (!wet(b[0], b[2])) return boom(...b, 0.9 * s);
          fount(b[0], b[2], 1.5 * s, { hot: 1 });
          if (b[1] > w + 0.1) after(0.05, () => boom(...b, 0.75 * s, { on: "hull", shards: 9, shake: 0.6 }));
          quake(b[0], b[2], 0.55 * s);
        });
      },
    },
    /** Wasserbombe: fliegt, taucht ein, sinkt, dann hebt sich das Wasser. */
    depth: {
      ms: 900,
      n: 2,
      gap: 170,
      wide: 0.4,
      go(a, b, T, s) {
        const w = wet(b[0], b[2]),
          e = [b[0], w ? sea() : b[1], b[2]],
          f = w ? 0.55 : 1;
        part(st.pulver, ...a, pm(0.2), 0.5, pm(0.2), 0.7, 0.06, 0.24 * s, 0, 0.8);
        launch(T * f, arc(a, e, 0.45 + 0.14 * dist(a, e)), { kit: "drum", s: 1.15 * s, roll: 7 });
        if (!w) return after(T, () => boom(...b, 0.6 * s));
        after(T * f, () => {
          BURST.spray(e[0], e[1], e[2], 0.65 * s, {});
          lay(G.ripple, e[0], e[2], 0.05, 0.7 * s, 1.1, { on: 2, a: 0.7, grow: 0.7 });
        });
        after(T, () => {
          lay(G.deep, e[0], e[2], 0.9 * s, 1.5 * s, 0.45, { on: 2, col: [1.1, 2, 2.1], a: 1, grow: 0.5 });
          fount(e[0], e[2], 1.12 * s);
          cloud(st.gischt, 9, e[0], e[1], e[2], { up: 0.35, off: 0.3 * s, v: [1.2, 2.6], life: [0.4, 0.7], r0: 0.1 * s, r: [0.24 * s, 0.4 * s] });
          quake(e[0], e[2], 0.34 * s);
        });
      },
    },
    grenade: {
      ms: 600,
      wide: 0.15,
      go(a, b, T, s) {
        const path = arc(a, b, 0.25 + 0.2 * dist(a, b));
        cloud(st.pulver, 2, ...a, { dir: start(path), wide: 0.3, v: [0.6, 1.8], life: [0.4, 0.7], r0: 0.03, r: [0.09, 0.14], k: 0.7 });
        launch(T, path, { kit: "grenade", s: 1.3 * s, roll: 11, gap: 0.2, trail: thread(0.035 * s, 0.35, 0.45, 0.34) });
        after(T, () => boom(...b, 0.42 * s, { shards: 3, soot: 0.5, dirt: 0.8 }));
      },
    },
    /** Schlag vom Himmel. */
    strike: {
      ms: 1200,
      wide: 0.1,
      go(a, b, T, s) {
        const p = a[1] - b[1] > 4 ? a : [b[0] - 3, b[1] + 12, b[2] - 4],
          d = toward(p, b);
        launch(T, line(p, b), {
          kit: "missile",
          s: 1.6 * s,
          gap: 0.13,
          ease: (t) => 0.6 * t + 0.4 * t * t,
          trail: puffs(st.schweif, 0.24 * s, 1.6, 0.85),
          tick(f) {
            burner(f, 0.17 * s);
            strip(st.duese, f.p[0] - d[0] * 1.5, f.p[1] - d[1] * 1.5, f.p[2] - d[2] * 1.5, d[0] * 1.5, d[1] * 1.5, d[2] * 1.5, NU, 0.09 * s, 0, 0.9);
          },
        });
        after(T, () => {
          boom(...b, 1.3 * s, { shards: 13, shake: 0.8 });
          lay(G.shock, b[0], b[2], 0.4 * s, 3.2 * s, 0.4, { col: dirt().map((v) => v * 2), a: 0.45, grow: 0.7, out: 0.95 });
          plume(...b, 0.8 * s, 1);
        });
      },
    },
    /** Biss des Leviathans: türkises Glühen von unten, eine Wand aus Wasser schließt sich, dann bricht alles zusammen. */
    bite: {
      ms: 900,
      go(a, b, T, s) {
        const [x, , z] = b,
          y = top(x, z),
          c = [0.1, 1.15, 1];
        lay(G.deep, x, z, 2 * s, 1.3 * s, T * 1.35, { col: c.map((v) => v * 1.7), a: 1, grow: 1.4, in: 0.45, out: 0.25 });
        for (const k of [0.25, 0.5, 0.75]) light(x, y + 0.15, z, 2.4 * s, [0.3 * k, 2.8 * k, 2.4 * k], T * 0.6, T * (k - 0.25));
        lay(G.foam, x, z, 1.1 * s, 0.9 * s, T + 1.6, { on: 2, a: 0.9, in: 0.25 });
        const n = many(26);
        for (let i = 0; i < n; i++) {
          const f = i / n,
            w = i * 2.4 + pm(0.2),
            r = (1.02 - 0.3 * f) * s,
            v = 1.7 + 2.3 * f;
          part(st.gischt, x + Math.cos(w) * r, y, z + Math.sin(w) * r, -Math.cos(w) * 0.9 * v * 0.55, v, -Math.sin(w) * 0.9 * v * 0.55, rr(0.45, 0.65), 0.09 * s, rr(0.22, 0.34) * s, T * (0.25 + 0.7 * f), 1);
        }
        after(T, () => {
          fount(x, z, 1.35 * s, { y });
          glow(x, y + 0.2, z, 0.9 * s, 0.35, [0.4, 3.4, 3]);
          light(x, y + 0.5, z, 3 * s, [0.3, 3.2, 2.8], 0.6);
          scatter(["plate", "rod", "lump"], 6, x, y + 0.2, z, 4 * Math.sqrt(s), { s: 0.9 * s });
          cloud(st.tropf, 20, x, y + 0.3, z, { up: 0.2, v: [2, 6], life: [0.6, 1.2], r0: 0.013 * s, r: 0.008 * s });
          quake(x, z, 0.75 * s);
        });
      },
    },
  };
  const open = new Set(); // unerfüllte Versprechen
  /**
   * Schießt von a nach b. o: { ms: Dauer bis zum letzten Einschlag, n: Schüsse, gap: Abstand in ms, size }.
   * Das Versprechen erfüllt sich in dem frame(), in dem ms abgelaufen sind, bei clear() sofort.
   */
  function shot(kind, a, b, o = {}) {
    const w = SHOT[kind] || SHOT.cannon,
      T = Math.max(0.02, (o.ms ?? w.ms) / 1000),
      n = Math.max(1, Math.min(40, Math.round(o.n ?? w.n ?? 1))),
      g = n > 1 ? Math.min((o.gap ?? w.gap ?? 90) / 1000, (T * 0.7) / (n - 1)) : 0,
      F = T - g * (n - 1),
      s = o.size ?? 1;
    a = [...a];
    b = [...b];
    return new Promise((ok) => {
      open.add(ok);
      for (let i = 0; i < n; i++) {
        const k = n > 1 ? w.wide || 0 : 0,
          to = [b[0] + pm(k), b[1] + (kind == "flak" ? pm(k * 0.6) : 0), b[2] + pm(k)],
          go = () => w.go(a, to, F, s, i);
        i ? after(i * g, go) : go();
      }
      after(T, () => {
        open.delete(ok);
        ok();
      });
    });
  }

  // ---------- Dauerquellen ----------
  const emits = new Map(); // Kennung → Map(Art → Quelle)
  // Je Art mehrere Ströme: rate je Sekunde oder gap je Weg (mal Größe). go(e, x, y, z, d): d = Fahrtrichtung
  const EMIT = {
    smoke: [
      { rate: 10, go: (e, x, y, z) => part(st.qualm, x + pm(0.05) * e.s, y, z + pm(0.05) * e.s, pm(0.07), rr(0.65, 0.9), pm(0.07), rr(1.3, 2.3), 0.09 * e.s, rr(0.32, 0.56) * e.s, 0, 1, e.col) },
    ],
    fire: [
      {
        rate: 24,
        go(e, x, y, z) {
          const k = rnd(), // außen klein, in der Mitte hoch
            a = rnd() * 6.283,
            r = k * 0.24 * e.s,
            h = (0.52 - 0.24 * k) * rr(0.75, 1.25) * e.s;
          strip(st.flamme, x + Math.cos(a) * r, y - 0.09 * e.s, z + Math.sin(a) * r, sky.wind[0] * 0.2 * h, h, sky.wind[1] * 0.2 * h, rr(0.28, 0.52), rr(0.19, 0.29) * (1 - 0.3 * k) * e.s, 0, rr(0.86, 1.12));
        },
      },
      { rate: 9, go: (e, x, y, z) => part(st.qualm, x + pm(0.07) * e.s, y + 0.38 * e.s, z + pm(0.07) * e.s, pm(0.08), rr(0.8, 1.15), pm(0.08), rr(1.4, 2.5), 0.12 * e.s, rr(0.4, 0.66) * e.s, 0, 1.2, [0.055, 0.05, 0.046]) },
      { rate: 3.5, go: (e, x, y, z) => part(st.asche, x + pm(0.1) * e.s, y + 0.1, z + pm(0.1) * e.s, pm(0.3), rr(0.5, 1.1), pm(0.3), rr(0.6, 1.3), 0.014 * e.s, 0.005) },
    ],
    /** Leuchtfeuer: zwei umlaufende Lichtkegel längs dir, jedes Bild erneuert. size = Stärke */
    beacon: [
      {
        each: 1,
        go(e, x, y, z) {
          const [a, , b] = e.dir || [1, 0, 0];
          for (const g of [-1, 1]) strip(st.kegel, x, y, z, a * g * 6, -0.45, b * g * 6, NU, 0.85, 0, e.s);
          part(st.schein, x, y, z, 0, 0, 0, NU, 0.34, 0.34, 0, e.s, [3.2, 2.5, 1.4]);
        },
      },
    ],
    exhaust: [{ rate: 9, go: (e, x, y, z) => part(st.qualm, x, y, z, (e.dir ? e.dir[0] : 0) * 0.7 + pm(0.08), 0.35 + (e.dir ? e.dir[1] : 0) * 0.7, (e.dir ? e.dir[2] : 0) * 0.7 + pm(0.08), rr(0.5, 0.9), 0.04 * e.s, rr(0.13, 0.22) * e.s, 0, 0.8, e.col || [0.2, 0.19, 0.18]) }],
    chimney: [{ rate: 4.5, go: (e, x, y, z) => part(st.dampf, x + pm(0.02), y, z + pm(0.02), pm(0.03), rr(0.5, 0.62), pm(0.03), rr(2.6, 4), 0.07 * e.s, rr(0.36, 0.56) * e.s, 0, 1.15, e.col || [0.44, 0.42, 0.4]) }],
    steam: [{ rate: 7, go: (e, x, y, z) => part(st.dampf, x + pm(0.05) * e.s, y, z + pm(0.05) * e.s, pm(0.15), rr(0.5, 1), pm(0.15), rr(0.7, 1.4), 0.05 * e.s, rr(0.22, 0.4) * e.s, 0, 0.9, e.col) }],
    sparks: [
      { rate: 1.7, go: (e, x, y, z) => cloud(st.funke, 7, x, y, z, { up: 0, v: [0.8, 3], life: [0.15, 0.5], r0: 0.007 * e.s, r: 0.003 }) },
      { rate: 1.7, go: (e, x, y, z) => glow(x, y, z, 0.09 * e.s, 0.06, [3.4, 3, 2.6]) },
    ],
    /** Kielwasser: überlappende Stücke, die zurückbleiben und breiter werden; dazu Gischt am Bug. */
    wake: [
      {
        gap: 0.2,
        go(e, x, y, z, d) {
          const s = e.s;
          lay(G.wake, x - d[0] * 0.6 * s, z - d[2] * 0.6 * s, 0.2 * s, 0.2 * s, 2.4 + s, { on: 2, rot: Math.atan2(d[2], d[0]), asp: 0.8, asp1: 3.4, a: 0.85 * Math.min(1, (0.1 + e.way) / s), grow: 0.62, in: 0.04, out: 0.85 });
        },
      },
      {
        gap: 0.07,
        go(e, x, y, z, d) {
          // Bugwelle: weiße Schultern links und rechts, dazu ab und zu Gischt
          const s = e.s,
            w = sea(),
            p = [x + d[0] * 0.78 * s, w, z + d[2] * 0.78 * s];
          for (const k of [-1, 1]) {
            const v = rr(0.4, 0.8) * k;
            part(st.dunst, p[0] - d[2] * k * 0.05 * s, w + 0.02, p[2] + d[0] * k * 0.05 * s, -d[2] * v, rr(0.1, 0.3), d[0] * v, rr(0.35, 0.6), 0.05 * s, rr(0.1, 0.17) * s, 0, 1.3);
            if (rnd() < 0.4) part(st.gischt, ...p, d[0] * 0.5 - d[2] * v * 1.4, rr(0.6, 1.1), d[2] * 0.5 + d[0] * v * 1.4, rr(0.24, 0.4), 0.04 * s, rr(0.08, 0.14) * s, 0, 0.8);
          }
        },
      },
    ],
    foam: [
      {
        rate: 5,
        go(e, x, y, z) {
          const a = rnd() * 6.283,
            r = Math.sqrt(rnd()) * 0.5 * e.s;
          lay(G.foam, x + Math.cos(a) * r, z + Math.sin(a) * r, 0.25 * e.s, rr(0.45, 0.7) * e.s, rr(1.4, 2.6), { on: 2, a: 0.75, grow: 0.5, in: 0.15 });
        },
      },
      {
        rate: 11,
        go(e, x, y, z) {
          const a = rnd() * 6.283,
            r = Math.sqrt(rnd()) * 0.45 * e.s;
          part(st.gischt, x + Math.cos(a) * r, sea(), z + Math.sin(a) * r, pm(0.2), rr(0.6, 1.4), pm(0.2), rr(0.25, 0.45), 0.03, rr(0.07, 0.13) * Math.sqrt(e.s), 0, 0.85);
        },
      },
      { rate: 3, go: (e, x, y, z) => part(st.dunst, x + pm(0.4) * e.s, sea() + 0.05, z + pm(0.4) * e.s, pm(0.2), rr(0.2, 0.5), pm(0.2), rr(0.9, 1.7), 0.1 * e.s, rr(0.24, 0.42) * e.s, 0, 0.8) },
    ],
    dust: [
      {
        gap: 0.09,
        go(e, x, y, z, d) {
          const s = e.s,
            c = e.col || dusty(),
            k = 1 - 0.65 * (sky.wet || 0);
          part(st.staub, x + pm(0.16) * s, y + 0.06, z + pm(0.16) * s, -d[0] * 0.5 + pm(0.35), rr(0.2, 0.7), -d[2] * 0.5 + pm(0.35), rr(0.8, 1.7), 0.1 * s, rr(0.28, 0.54) * s, 0, k, c);
          if (rnd() < 0.12) toss("clod", x + pm(0.15) * s, y + 0.03, z + pm(0.15) * s, -d[0] * rr(0.4, 1.2) + pm(0.4), rr(0.9, 1.7), -d[2] * rr(0.4, 1.2) + pm(0.4), { s: rr(0.25, 0.5) * s, life: 0.6 });
        },
      },
    ],
    contrail: [
      {
        gap: 0.24,
        go(e, x, y, z, d) {
          const l = 0.9 * e.s;
          strip(st.band, x - d[0] * l * 1.4, y - d[1] * l * 1.4, z - d[2] * l * 1.4, d[0] * l, d[1] * l, d[2] * l, rr(1.1, 1.6), rr(0.1, 0.13) * e.s, 0, 0.75, e.col || [0.9, 0.92, 0.95]);
        },
      },
    ],
  };
  /** Dauerquelle anlegen oder nachführen; pos = null beendet sie, ohne Art endet alles unter der Kennung. */
  function emit(id, kind, pos, o) {
    let m = emits.get(id);
    if (kind == null || pos == null) {
      if (m && kind != null) m.delete(kind);
      if (m && (kind == null || !m.size)) emits.delete(id);
      return;
    }
    if (!EMIT[kind]) return;
    if (kind == "dust") crush(pos[0], pos[2]);
    if (!m) emits.set(id, (m = new Map()));
    let e = m.get(kind);
    if (!e) {
      e = { kind, px: pos[0], py: pos[1], pz: pos[2], t: 0, acc: EMIT[kind].map(() => rnd()), d: [1, 0, 0], way: 0 };
      if (o && o.yaw != null) e.d = [Math.cos(o.yaw), 0, Math.sin(o.yaw)];
      m.set(kind, e);
    }
    e.x = pos[0];
    e.y = pos[1];
    e.z = pos[2];
    e.s = (o && o.size) || 1;
    e.col = o && o.col;
    e.dir = o && o.dir;
  }
  function pour(dt) {
    for (const m of emits.values())
      for (const e of m.values()) {
        const dx = e.x - e.px,
          dy = e.y - e.py,
          dz = e.z - e.pz,
          l = Math.hypot(dx, dy, dz);
        e.t += dt;
        if (l > 1e-4 && l < 3) {
          e.d = [dx / l, dy / l, dz / l];
          e.way += l;
        }
        EMIT[e.kind].forEach((w, i) => {
          // Wer weiter als drei Einheiten springt, wurde versetzt und zieht keine Spur
          const n = w.each ? 1 : (e.acc[i] += w.rate ? w.rate * dt * (0.4 + 0.6 * GL.q.detail) : l < 3 ? l / (w.gap * e.s) : 0) | 0;
          if (!w.each) e.acc[i] -= n;
          for (let j = 0; j < Math.min(n, 30); j++) {
            const k = w.rate ? rnd() : (j + 1) / n; // each: am Ziel
            w.go(e, e.px + dx * k, e.py + dy * k, e.pz + dz * k, e.d);
          }
        });
        e.px = e.x;
        e.py = e.y;
        e.pz = e.z;
      }
  }

  // ---------- Bodenspuren ----------
  const MARK = {
    // Halbmesser, Höchstzahl
    crater: [0.62, 44],
    scorch: [0.9, 44],
    track: [0.24, 200],
    wreck: [0.85, 24],
  };
  let wrecks = 0;
  /** Bodenspur; über der Höchstzahl verblassen die ältesten. Auf Wasser geschieht nichts. */
  function mark(kind, x, z, o = {}) {
    if (!MARK[kind] || wet(x, z)) return;
    const s = o.size || 1,
      form = K[kind],
      track = kind == "track",
      rot = o.rot ?? rnd() * 6.283,
      m = { form, x, z, r0: MARK[kind][0] * (track ? 1 : s), asp: track ? 1.05 * s : 1, asp1: track ? 1.05 * s : 1, rot, col: track ? dirt().map((v) => v * 0.28) : dirt(), a: track ? 0.78 : 1, sd: rnd(), ex: 2.5, on: 1, y: 0.012, t: 0, old: 0 };
    m.r1 = m.r0;
    m.life = 1e9;
    m.grow = 1;
    m.in = m.out = 0;
    if (kind == "wreck") {
      m.M = M4.pose(x, land(x, z) + 0.005, z, rot, 0, 0, s);
      // schwelt noch eine Weile
      const id = "\0wrack" + wrecks++ % 40;
      emit(id, "smoke", [x, land(x, z) + 0.1, z], { size: 0.6 * s });
      after(6, () => emit(id, null));
    }
    marks.push(m);
    let n = 0;
    for (let i = marks.length; i--; ) if (marks[i].form == form && ++n > MARK[kind][1] && !marks[i].old) marks[i].old = 1e-3;
  }
  let shelf = {}, // Bodenspuren der Seiten, die gerade nicht zuschauen
    owner = 0;
  /** Zwei an einem Gerät mit Nebel: Jede Seite hat ihre eigenen Bodenspuren, sonst sähe der eine, wo der andere fuhr. */
  function whose(p) {
    if (p == owner) return;
    shelf[owner] = marks;
    marks = shelf[p] || [];
    owner = p;
  }
  /** Wer über ein Wrack fährt, drückt es platt; sonst steckte er mitten darin. */
  function crush(x, z) {
    for (const m of marks) if (m.form == K.wreck && !m.low && Math.hypot(m.x - x, m.z - z) < 0.7) m.low = 1e-3;
  }
  function age(dt) {
    for (let i = marks.length; i--; ) {
      const m = marks[i];
      m.t += dt;
      if (m.low && m.low < 1) {
        const a = 1 - 0.8 * m.low;
        m.low = Math.min(1, m.low + dt * 4);
        for (let j = 4; j < 7; j++) m.M[j] *= (1 - 0.8 * m.low) / a;
      }
      // Die Flut wäscht Spuren weg
      if (m.old) m.old += dt;
      else if (m.form != K.wreck && land(m.x, m.z) < sea() - 0.06) m.old = 1e-3;
      if (m.old > 2) marks.splice(i, 1);
    }
    for (let i = flats.length; i--; ) if ((flats[i].t += dt) >= flats[i].life) flats.splice(i, 1);
    for (let i = lights.length; i--; ) if ((lights[i].t += dt) >= lights[i].life) lights.splice(i, 1);
  }

  // ---------- Wetter ----------
  // Regen, Schnee, Sand und Spritzer rechnet die Grafikkarte aus der laufenden Nummer: Jedes Teilchen fällt durch einen
  // Kasten um den Blickpunkt, der mit dem Kameraabstand wächst. So bleibt die Dichte im Bild bei jeder Entfernung gleich.
  const WX = { rain: [0, 0], storm: [0, 0], fog: [0, 0], snow: [0, 0], dust: [0, 0] }, // Stärke jetzt, Ziel
    OFF = { rain: new Float32Array(12), snow: new Float32Array(12), sand: new Float32Array(12) }, // Versatz je Tempoklasse
    PACE = [0.84, 1, 1.22, 0],
    drift = [0, 0];
  let wt = 0,
    strike = 5, // Sekunden bis zum nächsten Blitz
    was = null;
  /**
   * Wetter der Art kind auf die Stärke k bringen; es blendet in etwa zwei Sekunden über, mit now gilt es sofort (Schnitt im
   * Vorspann; bis zum ersten eigenen Blitz vergehen dann ein paar Sekunden). "clear" beendet alles.
   */
  function weather(kind, k = 1, now) {
    if (!WX[kind] || k > 0) for (const w in WX) if (w != kind) WX[w][1] = 0;
    if (WX[kind]) WX[kind][1] = sat(k);
    if (!now) return;
    for (const w in WX) WX[w][0] = WX[w][1];
    strike = rr(4, 11);
  }
  const reach = () => (eye ? dist(eye.eye, eye.at) : 20);
  const fallOf = (k) => {
    const [x, z] = sky.wind,
      D = Math.sqrt(reach() / 14);
    return k == "rain" ? [x * 1.7 * D, -11 * D, z * 1.7 * D] : k == "snow" ? [x * 0.9, -0.95 * D, z * 0.9] : [x * 4 * D, -0.25, z * 4 * D];
  };
  function climate(dt) {
    let on = 0;
    for (const w in WX) {
      const a = WX[w];
      a[0] += (a[1] - a[0]) * (1 - Math.exp(-dt * 1.6));
      if (Math.abs(a[1] - a[0]) < 0.004) a[0] = a[1];
      on += a[0];
    }
    const at = eye ? eye.at : [0, 0, 0],
      B = reach() * 1.6;
    if (on) {
      wt = (wt + dt) % 3600;
      drift[0] += sky.wind[0] * dt;
      drift[1] += sky.wind[1] * dt;
      const move = was ? [at[0] - was[0], 0, at[2] - was[2]] : [0, 0, 0];
      for (const k in OFF) {
        const v = fallOf(k),
          H = [B, B * BOXH[k], B];
        for (let i = 0; i < 12; i++) {
          const j = i % 3;
          OFF[k][i] = (((OFF[k][i] + (v[j] * PACE[(i / 3) | 0] * dt - move[j]) / H[j]) % 1) + 1) % 1;
        }
      }
    }
    was = [at[0], at[1], at[2]];
    const s = WX.storm[0];
    if (s < 0.3) return;
    // Gewitter: mal ein Einschlag im Bild, mal nur Wetterleuchten
    if ((strike -= dt * s) < 0) {
      strike = rr(4, 11);
      if (rnd() < 0.42) {
        glare(rr(0.35, 0.7), 7);
        after(rr(0.08, 0.16), () => glare(rr(0.3, 0.9), 4));
      } else {
        const D = reach(),
          m = sky.map || [0, 0, 1e3, 1e3],
          x = Math.max(-0.5, Math.min(m[2] - 1, at[0] + pm(0.45) * D)),
          z = Math.max(-0.5, Math.min(m[3] - 1, at[2] - rr(0, 0.5) * D));
        // Nicht dicht vor der Linse: Von nahem ist der Blitz ein weißer Balken
        if (eye && Math.hypot(x - eye.eye[0], z - eye.eye[2]) < 6) glare(rr(0.5, 0.9), 7);
        else bolt(x, z, { far: 1 });
      }
    }
    // Der Sturm reißt Gischt von den Wellen
    if (rnd() < dt * 12 * s * GL.q.detail) {
      const D = reach(),
        x = at[0] + pm(0.55) * D,
        z = at[2] + pm(0.5) * D,
        [u, v] = sky.wind;
      if (wet(x, z)) part(st.dunst, x, sea() + 0.05, z, u * 2.4, 0.1, v * 2.4, rr(0.9, 1.7), 0.25, rr(0.6, 1.1), 0, 0.32);
    }
  }
  const BOXH = { rain: 0.6, snow: 0.6, sand: 0.12 };
  const pDrop = GL.prog(
      "fx-wetter",
      `uniform vec3 off[4];
      uniform vec4 box;   // Blickpunkt, Kantenlänge
      uniform vec4 fall;  // Weg je Sekunde, w Uhr
      uniform vec4 form;  // Art (0 Regen, 1 Schnee, 2 Sand, 3 Spritzer), Strichlänge, halbe Breite, Stärke
      uniform vec4 view;  // Bildpunkt je Entfernung, Kameraabstand, Kastenhöhe, frei
      out vec2 vQ; flat out vec4 vC, vS;
      void main() {
        vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
        float f = float(gl_InstanceID), t = 0.;
        int k = int(form.x + .5);
        vec4 h = vec4(h11(f * .0137 + .11), h11(f * .0211 + .37), h11(f * .0173 + .73), h11(f * .0291 + .19));
        if (k == 3) {
          // Spritzer leben kurz und tauchen dann woanders wieder auf
          t = mod(fall.w * (2.4 + 1.4 * h.w), 1000.) + h.y * 7.;
          float n = floor(t);
          t -= n;
          h.x = h11(f * .0137 + n * .0713 + .11); h.z = h11(f * .0173 + n * .0531 + .73);
        }
        vec3 u = fract(h.xyz + off[k == 3 ? 3 : gl_InstanceID % 3]) - vec3(.5, 0., .5), p = box.xyz + u * box.w * vec3(1., view.z, 1.), X, Y;
        float a = form.w, w = form.z, kind = 0.;
        vec3 L = skyC.rgb * .95 + sunC.rgb * .22 + wind.w * vec3(.8, .9, 1.2);
        if (k == 1) p.xz += vec2(sin(fall.w * (.7 + h.x) + h.y * 6.3), cos(fall.w * (.6 + h.z) + h.w * 6.3)) * .016 * box.w;
        if (k == 3) {
          float g = textureLod(tHeight, mapUV(p.xz), 0.).r;
          kind = g < skyC.w - .02 ? 1. : 0.;
          p.y = max(g, skyC.w) + .015;
          if (p.x < -.8 || p.z < -.9 || p.x > map.z - .9 || p.z > map.w - 1.1) a = 0.;
        }
        vec3 e = eye.xyz - p;
        float D = length(e), px = view.x * D;
        e /= D;
        if (k == 0 || k == 2) {
          Y = normalize(fall.xyz);
          X = normalize(cross(Y, e));
          w *= .7 + .6 * h.w;
          a *= min(1., w / px); // dünner als ein Bildpunkt: dafür blasser
          X *= max(w, px);
          Y *= form.y * (.65 + .7 * h.z);
        } else {
          X = normalize(vec3(VP[0][0], VP[1][0], VP[2][0]));
          Y = normalize(vec3(VP[0][1], VP[1][1], VP[2][1]));
          if (k == 1) { w *= .45 + 1.1 * h.w * h.w; a *= min(1., w * w / (px * px * .8)); w = max(w, px * .9); }
          else if (kind > .5) { X = vec3(1., 0., 0.); Y = vec3(0., 0., 1.); w *= .5 + 1.4 * t; a *= 1. - t; }
          else { p += Y * w * .6; a *= 1. - t * t; }
          X *= w; Y *= w;
        }
        // Nichts dicht vor dem Auge, weiche Ränder des Kastens
        a *= smoothstep(.36, .58, D / view.y) * smoothstep(.5, .42, max(abs(u.x), abs(u.z)));
        vQ = q; vC = vec4(L, a); vS = vec4(form.x, t, kind, h.w);
        gl_Position = a < .002 ? vec4(2., 2., 2., 1.) : VP * vec4(p + X * q.x + Y * q.y + (k == 3 ? e * .06 : vec3(0.)), 1.);
      }`,
      `in vec2 vQ; flat in vec4 vC, vS; out vec4 o;
      uniform vec3 hue;
      void main() {
        float a, r = length(vQ);
        if (vS.x < .5 || (vS.x > 1.5 && vS.x < 2.5)) a = (1. - vQ.x * vQ.x) * smoothstep(-1., .7, vQ.y) * smoothstep(1., .9, vQ.y);
        else if (vS.x < 1.5) a = smoothstep(1., .15, r);
        else if (vS.z > .5) a = smoothstep(.34, .0, abs(r - .66)) * .42;
        else {
          // Krönchen: drei Tropfen, die auseinanderspringen
          vec2 p = vQ + vec2(0., .5 - vS.y * .9 + vS.y * vS.y * 1.1);
          float s = .15 + .55 * vS.y;
          a = max(smoothstep(.26, .05, length(p - vec2(-s, 0.))), max(smoothstep(.26, .05, length(p - vec2(s, .06))), smoothstep(.30, .05, length(p - vec2(.05, .16)))));
          a = max(a, smoothstep(.5, .0, length(vQ * vec2(1., 2.4) + vec2(0., 1.4))) * (1. - vS.y));
        }
        a *= vC.a;
        if (a < .003) discard;
        o = vec4(vC.rgb * hue * a, a);
      }`,
    ),
    // Nebel, Sand und Regenböen: übereinanderliegende Schichten, die sich weich an Boden und Hänge legen
    pMist = GL.prog(
      "fx-dunst",
      `uniform vec4 box; uniform vec4 lay; // Höhe der untersten Schicht, Abstand, Zahl der Schichten, Stärke
      out vec3 vW; flat out float vL;
      void main() {
        vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
        float i = float(gl_InstanceID);
        vL = i / max(1., lay.z - 1.);
        vW = vec3(box.x + q.x * box.w, skyC.w + lay.x + lay.y * i, box.z + q.y * box.w);
        gl_Position = VP * vec4(vW, 1.);
      }`,
      `in vec3 vW; flat in float vL; out vec4 o;
      uniform vec4 lay; uniform vec4 flow; // Weg des Windes xz, Art (0 Nebel, 1 Sand, 2 Regenböe), Kameraabstand
      uniform vec3 hue;
      void main() {
        vec2 b = min(vW.xz + vec2(1.0, 1.1), map.zw - vW.xz - vec2(.8, .9));
        float edge = smoothstep(-.5, 1., min(b.x, b.y));
        if (edge <= 0.) discard;
        float h = vW.y - max(ground(vW.xz), skyC.w), a, n, m;
        vec2 p = vW.xz - flow.xy * (.8 + .5 * vL), w = normalize(wind.xy + 1e-4);
        vec3 L = sun.xyz;
        if (flow.z < .5) {
          vec2 u = (nz(p * .031 + vL * .4).rg - .5) * .9;
          n = nz((p + u) * .021 + vL * .13).r * .62 + nz((p + u * 1.6) * .062 - vL * .21).r * .38;
          m = nz((p + u + L.xz * .5) * .021 + vL * .13).r * .62 + nz((p + u * 1.6 + L.xz * .5) * .062 - vL * .21).r * .38;
          a = smoothstep(.46, .72, n + .05 * (1. - vL)) * .135 + .012;
        } else {
          // Schwaden: längs des Windes gezogen
          vec2 q = vec2(dot(p, w), dot(p, vec2(-w.y, w.x)));
          q.y += (nz(q * vec2(.018, .05)).r - .5) * 2.;
          n = nz(q * vec2(.016, .058) + vL * .37).r * .6 + nz(q * vec2(.05, .16) - vL * .19).r * .4;
          m = nz((q + .35) * vec2(.016, .058) + vL * .37).r * .6 + nz((q + .35) * vec2(.05, .16) - vL * .19).r * .4;
          a = flow.z < 1.5 ? smoothstep(.42, .78, n) * .11 + .008 : smoothstep(.48, .78, n) * .09;
        }
        a *= smoothstep(0., .22, h) * lay.w * edge * mix(1., .55, sunC.w); // nachts dünner, sonst verschwinden die Figuren
        // Kanten zur nahen Kamera weich
        a *= smoothstep(.15, .4, length(eye.xyz - vW) / flow.w);
        if (a < .004) discard;
        float k = clamp(1. + (n - m) * 3.4, .72, 1.35); // Sonnenseite der Schwaden
        vec3 c = hue * (skyC.rgb * .95 + sunC.rgb * .30 * k * mix(.6, 1., sun.w) + wind.w * vec3(.8, .9, 1.2) * .5);
        int nl = int(wea.w);
        vec3 g = vec3(0.);
        for (int i = 0; i < nl; i++) {
          vec3 d = lp[i].xyz - vW;
          float at = max(0., 1. - dot(d, d) / (lp[i].w * lp[i].w));
          g += lc[i].rgb * at * at;
        }
        // Lampen färben den Dunst, überstrahlen ihn aber nicht
        c += hue * g * .09 / (1. + .22 * max(g.r, max(g.g, g.b)));
        c = mix(c, fogC.rgb, .25);
        o = vec4(fow(c, vW.xz) * a, a);
      }`,
    );
  let none = null; // leeres VAO: Ecken kommen aus gl_VertexID
  function bare(n) {
    const gl = GL.gl;
    gl.bindVertexArray(none);
    gl.disable(gl.CULL_FACE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }
  /** Schichten über dem Boden (vor den Partikeln, damit Explosionen durchscheinen). */
  function drawMist() {
    if (!eye) return;
    const D = reach(),
      q = GL.q.detail,
      box = [eye.at[0], 0, eye.at[2], D * 2.2],
      go = (k, kind, hue, lo, gap, n) => {
        if (k < 0.01) return;
        pMist.use().set({ box, lay: [lo, gap, n, k], flow: [drift[0], drift[1], kind, D], hue });
        bare(n);
      };
    go(WX.fog[0], 0, [0.98, 1, 1.02], 0.13, q > 0.9 ? 0.15 : 0.25, q > 0.9 ? 6 : q > 0.6 ? 4 : 3);
    go(WX.dust[0], 1, [0.66, 0.47, 0.27], 0.5, 0.24, q > 0.9 ? 5 : 3);
    go(WX.storm[0], 2, [0.9, 0.95, 1], 0.7, 0.5, q > 0.9 ? 3 : 2);
  }
  /** Tropfen, Flocken, Körner (nach allem anderen). */
  function drawDrops() {
    if (!eye) return;
    const D = reach(),
      q = GL.q.detail,
      view = [(2 * Math.tan(eye.fov / 2)) / Math.max(1, GL.h * GL.q.scale) / 1.6, D, 0, 0],
      box = [eye.at[0], Math.min(eye.at[1], sea()) - 0.1, eye.at[2], D * 1.6],
      go = (k, kind, off, art, len, w, a, n, hue) => {
        if (k < 0.01) return;
        view[2] = BOXH[off];
        pDrop.use().set({ off: OFF[off], box, fall: [...fallOf(off), wt], form: [art, len, w, a], view, hue });
        bare(Math.round(n * q * k));
      },
      r = WX.rain[0],
      s = WX.storm[0],
      R = Math.sqrt(D / 14);
    go(r, "rain", "rain", 0, 0.013 * D, 0.00042 * D, 0.36, 7000, [1, 1.04, 1.1]);
    go(s, "storm", "rain", 0, 0.018 * D, 0.00048 * D, 0.36, 8000, [1, 1.04, 1.1]);
    go(Math.max(r, s), "splash", "rain", 3, 0, 0.042 * R, 0.62, 620 + 500 * s, [1.1, 1.14, 1.2]);
    go(WX.snow[0], "snow", "snow", 1, 0, 0.0017 * D, 0.9, 6500, [1.25, 1.27, 1.3]);
    go(WX.dust[0], "sand", "sand", 2, 0.018 * D, 0.0005 * D, 0.5, 2600, [0.9, 0.66, 0.4]);
  }

  // ---------- Bild für Bild ----------
  const STEP = 1 / 30;
  function frame(dt, cam, env) {
    if (cam) eye = cam;
    if (env) sky = { ...sky, ...env };
    let left = Math.max(0, dt || 0);
    const step = Math.max(STEP, left / 10); // Vorspulen kostet höchstens zehn Teilschritte
    while (left > 1e-7) {
      const h = Math.min(left, step);
      left -= h;
      now += h;
      clock = now;
      move(h);
      whirl(h);
      tumble(h);
      age(h);
      soar(h);
      pour(h);
      climate(h);
      due();
      shake *= Math.exp(-h * 5.5);
      if (shake < 0.004) shake = 0;
      flash *= Math.exp(-h * fade);
      if (flash < 0.004) flash = 0;
    }
    shine();
    sort();
    stock();
  }
  /** Räumt alles ab. Das Wetter bleibt, mit keep auch Krater, Spuren und Wracks. Offene Versprechen erfüllen sich, mit
      drop nie (siehe Tween.drop). */
  function clear(keep, drop) {
    np = ni = 0;
    flats = [];
    if (!keep) (marks = []), (shelf = {});
    bodies = [];
    lights = [];
    plan = [];
    fly = [];
    emits.clear();
    shake = flash = 0;
    const l = drop ? [] : [...open];
    open.clear();
    for (const ok of l) ok();
  }
  function init() {
    for (const k in BODY) kit(k);
    GL.keep(() => {
      none = GL.gl.createVertexArray();
      bake();
      wire();
      wireFlat();
    });
  }

  const api = {
    init,
    clear,
    frame,
    cast() {
      for (const k in kits) kits[k].draw();
    },
    solid() {
      for (const k in kits) kits[k].draw();
      if (!marks.length) return;
      const gl = GL.gl;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (const m of marks) m.f = m.a * Math.min(1, 0.3 + m.t * 8) * (1 - m.old / 2);
      drawFlat(pMark, marks);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    },
    blend() {
      drawFlat(pFlat, flats);
      drawMist();
      drawParts();
      drawDrops();
    },
    burst,
    shot,
    emit,
    weather,
    mark,
    crush,
    whose,
    bolt,
    /** Farbe von Staub und Erde (linear). */
    soil: [0.24, 0.18, 0.12],
    onbolt: null,
    /** Fester Anfang für den Zufall: gleiche Aufrufe ergeben dann gleiche Bilder. */
    seed(n) {
      rs = n >>> 0;
    },
    get flash() {
      return Math.min(1, flash);
    },
    get shake() {
      return shake;
    },
    /** Zahl der lebenden Partikel. */
    get count() {
      return np;
    },
    /** Füllstände für Tests. */
    get stats() {
      let e = 0,
        bad = 0; // kaputte Zahlen
      for (const m of emits.values()) e += m.size;
      for (let i = 0; i < np * S; i++) if (!Number.isFinite(P[i])) bad++;
      return { parts: np, flats: flats.length, marks: marks.length, bodies: bodies.length, lights: lights.length, plan: plan.length, fly: fly.length, emits: e, open: open.size, bad };
    },
    get atlas() {
      return atlas;
    },
    kinds: { burst: Object.keys(BURST), shot: Object.keys(SHOT), emit: Object.keys(EMIT), weather: Object.keys(WX), mark: Object.keys(MARK) },
    /** Vorgabedauer je Schussart in ms. */
    ms: Object.fromEntries(Object.entries(SHOT).map(([k, w]) => [k, w.ms])),
  };
  return api;
})();
