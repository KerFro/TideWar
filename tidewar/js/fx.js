// Effekte: Mündungsfeuer, Geschosse, Explosionen, Wasser, Rauch, Trümmer, Wetter, Bodenspuren.
//
//   Fx.init()                 einmal nach GL.init()
//   Fx.frame(dt, cam, env)    je Bild vor GL.frame(): die einzige Uhr. dt = 0 hält an, großes dt spult vor.
//   Fx.cast() solid() blend() zeichnen im jeweiligen Durchlauf von GL.frame()
//   Fx.dense()                dichter Rauch noch einmal, nur als Tiefe (Filmbilder, siehe GL.frame)
//   Fx.work(ms)               backt etwa ms lang am Bildstapel weiter, 1e9 macht ihn fertig; sonst geschieht das nebenher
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
  // 35, 36 Phase im Bildstapel zu Beginn und am Ende (die Flamme läuft im Kreis: Zahl der Runden)
  // 37 Weichheit: Bildstufe, die mindestens gelesen wird, 2 = glatt (+ 10: Stück eines Bands, + 20: liegt flach am Boden)
  // Windmitnahme −1 heißt: steht still, die Geschwindigkeit ist dann nur die Achse (Stichflamme, Blitz, Lichtsäule)
  const S = 38,
    MAX = Math.max(...Object.values(GL.LV).map((l) => l.parts)),
    P = new Float32Array(MAX * S),
    // Die ersten sechs kommen aus dem Bildstapel, der Rest wird im Shader gemalt
    F = { ball: 0, puff: 1, flame: 2, gush: 3, crown: 4, dirt: 5, flash: 6, spark: 7, glow: 8, jet: 9, beam: 10, glint: 11, plus: 12, shaft: 13, ring: 14, ray: 15 };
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
    P[o + 11] = st.rot ?? (st.tilt ? pm(st.tilt) : rnd() * 6.283);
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
    P[o + 35] = st.ph ? st.ph[0] : 0;
    P[o + 36] = st.ph ? st.ph[1] : 1;
    P[o + 37] = st.soft || 0;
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
          if (h == 2 || g <= sea() + 0.001) {
            P[o + 6] = P[o + 7]; // verlischt
            if (h == 3 && flats.length < 380) lay(G.ripple, P[o], P[o + 2], 0.02, rr(0.08, 0.2), 0.6, { on: 2, a: 0.7, grow: 0.6 });
          } else {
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
  const IS = 24,
    I = new Float32Array(MAX * IS),
    DZ = new Float32Array(MAX),
    ID = new Uint16Array(MAX),
    BK = 1024,
    CT = new Uint32Array(BK + 1);
  let ni = 0,
    fresh = false,
    hungry = false; // braucht dieses Bild den Bildstapel?
  const SHELF = []; // je Form aus dem Stapel: erste Schicht, Zahl der Phasen, Schleife, Umriss (siehe shelve)
  /** Schreibt alle sichtbaren Partikel von hinten nach vorn in den Zeichenpuffer. */
  function sort() {
    const e = eye ? eye.eye : [0, 20, 20],
      a = eye ? eye.at : [0, 0, 0],
      f = V3.norm(V3.sub(a, e)),
      grell = 1 - 0.5 * (sky.night || 0); // nachts ist das Bild heller belichtet: Derselbe Blitz flutete sonst alles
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
    hungry = false;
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
      const f = P[o + 23],
        w = b * b * (3 - 2 * b);
      I[k + 11] = P[o + 20] * (f < 6 ? Math.max(0, w * 1.11 - 0.11) : w);
      if (I[k + 11] <= 0) I[k + 3] = 0; // der kaum sichtbare Rest eines Ballens deckt die größte Fläche: weg damit
      I[k + 12] = f;
      I[k + 13] = q;
      if (f < 6) {
        hungry = true;
        // Stelle im Stapel; die Phase dahinter gibt es immer. Dazu der Umriss des Bilds in dieser Phase
        const M = SHELF[f],
          h = P[o + 35] + (P[o + 36] - P[o + 35]) * q,
          v = M[2] ? h - Math.floor(h) : sat(h),
          B = M[3],
          w = v * 7.999,
          n = (w | 0) * 3,
          c = w - (w | 0);
        I[k + 13] = M[0] + v * (M[2] ? M[1] : M[1] - 1.001);
        for (let i = 0; i < 3; i++) I[k + 20 + i] = B[n + i] + (B[n + 3 + i] - B[n + i]) * c;
      } else if (f == F.flash) for (let i = 8; i < 11; i++) I[k + i] *= grell;
      I[k + 23] = P[o + 37];
      I[k + 14] = P[o + 21] ? P[o + 21] * Math.exp(-P[o + 22] * t) : 0;
      I[k + 15] = P[o + 24];
      I[k + 16] = P[o + 25];
      I[k + 17] = P[o + 32];
      I[k + 18] = P[o + 33];
      I[k + 19] = t;
    }
    fresh = true;
  }

  // ---------- Bildstapel ----------
  // Feuerball, Qualm, Flamme und Mündungsfeuer sind gerechnete Strömungen: Beim Start treibt die Grafikkarte heißes Gas durch
  // n³ Zellen und hält jede Phase als Bild fest. Fontänen sind Zehntausende Tropfen auf Wurfbahnen. Je Bild zwei Schichten:
  //   tA  rgb Richtung, aus der die Stelle Licht bekommt (x rechts, y oben, z vorn) · a Deckkraft
  //   tB  r Licht im Mittel aller Richtungen · g Hitze · ba Bewegung bis zur nächsten Phase
  // Gerechnet wird in kleinen Happen zwischen den Bildern; bis eine Phase fertig ist, bleibt sie durchsichtig.
  const FLAT = `
    uniform vec4 uN; // Kantenlänge, Kacheln je Zeile, Art, Zufall
    ivec3 cell(int n, int k) { ivec2 p = ivec2(gl_FragCoord.xy), t = p / n; return ivec3(p - t * n, t.x + t.y * k); }
    vec4 at(sampler2D t, ivec3 c) {
      int n = int(uN.x), k = int(uN.y);
      c = clamp(c, 0, n - 1);
      return texelFetch(t, c.xy + n * ivec2(c.z % k, c.z / k), 0);
    }
    /** Wert am Ort p (−1 … 1) in einem Würfel aus n Schichten, k nebeneinander. */
    vec4 tri(sampler2D t, vec3 p, float n, float k) {
      vec3 q = clamp((p * .5 + .5) * n, vec3(.5), vec3(n - .5)) - vec3(0., 0., .5);
      float z = floor(q.z), y = min(z + 1., n - 1.);
      vec2 s = 1. / vec2(textureSize(t, 0));
      return mix(textureLod(t, (q.xy + n * vec2(mod(z, k), floor(z / k))) * s, 0.), textureLod(t, (q.xy + n * vec2(mod(y, k), floor(y / k))) * s, 0.), q.z - z);
    }
    vec4 tri(sampler2D t, vec3 p) { return tri(t, p, uN.x, uN.y); }`;
  const pNoise = GL.prog(
      "fx-rauschen",
      GL.FULL,
      // Kachelbarer Rauschkörper: r weiche Wolke, g große Ballen, b kleine Ballen, a feine Wolke
      `out vec4 o; uniform vec4 uN; // Kantenlänge, Schicht
      uvec3 pcg(uvec3 v) {
        v = v * 1664525u + 1013904223u;
        v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
        v ^= v >> 16u;
        v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
        return v;
      }
      vec3 h(ivec3 c, int m, int s) { c = (c % m + m) % m; return vec3(pcg(uvec3(c + s * 71)) >> 8u) / 16777215.; }
      float soft_(vec3 p, int m, int s) {
        p *= float(m);
        ivec3 i = ivec3(floor(p));
        vec3 f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
        float a[8];
        for (int k = 0; k < 8; k++) { ivec3 e = ivec3(k & 1, (k >> 1) & 1, k >> 2); a[k] = dot(h(i + e, m, s) * 2. - 1., f - vec3(e)); }
        return mix(mix(mix(a[0], a[1], u.x), mix(a[2], a[3], u.x), u.y), mix(mix(a[4], a[5], u.x), mix(a[6], a[7], u.x), u.y), u.z);
      }
      float ball(vec3 p, int m, int s) {
        p *= float(m);
        ivec3 i = ivec3(floor(p));
        vec3 f = fract(p);
        float d = 9.;
        for (int z = -1; z < 2; z++) for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
          ivec3 e = ivec3(x, y, z);
          vec3 q = vec3(e) + h(i + e, m, s) - f;
          d = min(d, dot(q, q));
        }
        return max(0., 1. - d); // rund wie ein Blumenkohl, dazwischen Fugen
      }
      void main() {
        vec3 p = vec3(gl_FragCoord.xy, uN.y + .5) / uN.x;
        float a = soft_(p, 4, 1), b = soft_(p, 8, 2), c = soft_(p, 16, 3);
        o = vec4(.5 + a * .62 + b * .31 + c * .16, ball(p, 5, 5), ball(p, 11, 6), .5 + b * .55 + c * .34 + soft_(p, 32, 4) * .2);
      }`,
    ),
    // Wirbelstärke, damit die Strömung sich weiter einrollt, statt zu zerlaufen
    pCurl = GL.prog(
      "fx-wirbel",
      GL.FULL,
      `out vec4 o; uniform sampler2D tU; ${FLAT}
      void main() {
        ivec3 c = cell(int(uN.x), int(uN.y)); ivec2 e = ivec2(1, 0);
        vec3 a = at(tU, c + e.xyy).xyz - at(tU, c - e.xyy).xyz, b = at(tU, c + e.yxy).xyz - at(tU, c - e.yxy).xyz, d = at(tU, c + e.yyx).xyz - at(tU, c - e.yyx).xyz;
        vec3 w = vec3(b.z - d.y, d.x - a.z, a.y - b.x) * uN.x * .25;
        o = vec4(w, length(w));
      }`,
    ),
    // Ein Schritt: alles treibt mit dem Strom, dazu Auftrieb, Unruhe, Abkühlung und Nachschub
    pFlow = GL.prog(
      "fx-strom",
      GL.FULL,
      `layout(location = 0) out vec4 oU; layout(location = 1) out vec4 oC; // Geschwindigkeit, Hitze · Verschiebung gegen den Ursprung, Dichte
      uniform sampler2D tU, tC, tW; uniform highp sampler3D t3; ${FLAT}
      uniform vec4 uT; // Schritt, Zeit, 1 beim ersten Mal (2 … 3: nur wachsen, ohne Strömung), Gedächtnis der Verschiebung
      uniform vec4 uF; // Auftrieb, Gewicht des Qualms, Unruhe, Wirbelverstärkung
      uniform vec4 uD; // Luftwiderstand, Abkühlung, Schwund
      uniform vec4 uE; // gleichmäßige Abkühlung, Halbmesser und Lauf des Nachschubs, Tempo
      vec3 n3(vec3 p) { return vec3(textureLod(t3, p, 0.).r, textureLod(t3, p.yzx + .37, 0.).r, textureLod(t3, p.zxy + .71, 0.).r) - .5; }
      void main() {
        ivec3 c = cell(int(uN.x), int(uN.y)); ivec2 e = ivec2(1, 0);
        vec3 p = (vec3(c) + .5) / uN.x * 2. - 1., sd = vec3(uN.w, uN.w * 1.7, uN.w * 2.3);
        int k = int(uN.z + .5);
        if (uT.z > .5) {
          float still = max(0., uT.z - 2.);
          vec3 q = p - (k == 1 ? vec3(0., -.06, 0.) : vec3(0., -.44 + .3 * still, 0.));
          float r = length(q), R = k == 0 ? .27 : k == 1 ? .41 : .46;
          vec3 d = q / max(r, .001), v = n3(d * .16 + sd), w = n3(p * .42 + sd.zxy);

          R *= (1. + .8 * v.x) * (.62 + .62 * textureLod(t3, d * .17 + sd.yxz, 0.).g); // ein Haufen Ballen
          R *= 1. + .4 * still;
          float s = k == 2 && uT.z < 1.5 ? 0. : smoothstep(R + .06, R - .06, r);
          oU = k == 0 ? vec4(d * (2.6 + 9. * v.y) * smoothstep(0., .2, r) + vec3(0., 1.1, 0.) + w * 3., 1. - still) * s : vec4(w * 5. + d * .5, .5) * s;
          oC = vec4(0., 0., 0., s);
          return;
        }
        float dt = uT.x;
        vec3 q = p - dt * tri(tU, p - .5 * dt * at(tU, c).xyz).xyz;
        vec4 U = tri(tU, q), C = tri(tC, q);
        C.xyz = (C.xyz + q - p) * uT.w;
        // Nachschub der Flamme. Jeder Schub bekommt sein eigenes Stück Rauschen, sonst stünde das Muster still
        if (k > 1) {
          vec3 b = p - vec3(0., -.86, 0.), j = n3(vec3(p.x * .5, uT.y * uE.w * .35, p.z * .5) + sd);
          b.y -= dot(b.xz, b.xz) * .7; // eine Schale: der Fuß ist rund
          float s = smoothstep(uE.y, uE.y * .55, length(b.xz + j.xz * uE.y * 1.6)) * smoothstep(.14, .02, abs(b.y)) * smoothstep(-.24, .06, j.y);
          U.w = max(U.w, s); C.w = max(C.w, s);
          C.xyz = mix(C.xyz, vec3(0., -uT.y * uE.z, 0.), step(.04, s));
          U.xyz = mix(U.xyz, vec3(j.x * 2., 1. + j.y, j.z * 2.) * uE.w, s * .5);
        }
        float m = smoothstep(.02, .35, max(U.w, C.w));
        U.y += dt * (uF.x * U.w - uF.y * C.w);
        U.xyz += dt * uF.z * m * (n3(p * .38 + sd + uT.y * .09) + .6 * n3(p * .93 + sd.yzx - uT.y * .13)) * 2.;
        vec3 g = vec3(at(tW, c + e.xyy).w - at(tW, c - e.xyy).w, at(tW, c + e.yxy).w - at(tW, c - e.yxy).w, at(tW, c + e.yyx).w - at(tW, c - e.yyx).w);
        U.xyz += dt * uF.w * cross(g / (length(g) + 1e-3), at(tW, c).xyz) * m;
        U.xyz *= exp(-dt * uD.x);
        U.w = max(0., U.w - dt * (uE.x + uD.y * U.w * U.w * U.w));
        C.w *= exp(-dt * uD.z);
        vec3 a = abs(p);
        m = smoothstep(1., .9, max(a.x, max(a.y, a.z)));
        U.xyz *= m; U.w *= m; C.w *= m;
        oU = U; oC = C;
      }`,
    ),
    // Quellen des Drucks: Was zusammenströmt, muss ausweichen; heißes Gas dehnt sich
    pDiv = GL.prog(
      "fx-quelle",
      GL.FULL,
      `out vec4 o; uniform sampler2D tU, tP; uniform float uS; ${FLAT}
      void main() {
        ivec3 c = cell(int(uN.x), int(uN.y)); ivec2 e = ivec2(1, 0);
        float d = at(tU, c + e.xyy).x - at(tU, c - e.xyy).x + at(tU, c + e.yxy).y - at(tU, c - e.yxy).y + at(tU, c + e.yyx).z - at(tU, c - e.yyx).z, p = at(tP, c).r * .8;
        o = vec4(p, d * uN.x * .25 - uS * at(tU, c).w, p, 0.);
      }`,
    ),
    // Druckausgleich, beschleunigt nach Tschebyschow: ein Dutzend Runden reichen
    pPress = GL.prog(
      "fx-druck",
      GL.FULL,
      `out vec4 o; uniform sampler2D tP; uniform float uS; ${FLAT}
      float pr(ivec3 c) { return any(lessThan(c, ivec3(0))) || any(greaterThanEqual(c, ivec3(int(uN.x)))) ? 0. : at(tP, c).r; }
      void main() {
        ivec3 c = cell(int(uN.x), int(uN.y)); ivec2 e = ivec2(1, 0);
        vec4 a = at(tP, c);
        float s = pr(c + e.xyy) + pr(c - e.xyy) + pr(c + e.yxy) + pr(c - e.yxy) + pr(c + e.yyx) + pr(c - e.yyx), j = (s - a.g * 4. / (uN.x * uN.x)) / 6.;
        o = vec4(uS * (j - a.b) + a.b, a.g, a.r, 0.);
      }`,
    ),
    pProj = GL.prog(
      "fx-ausgleich",
      GL.FULL,
      `out vec4 o; uniform sampler2D tU, tP; ${FLAT}
      void main() {
        ivec3 c = cell(int(uN.x), int(uN.y)); ivec2 e = ivec2(1, 0);
        o = at(tU, c);
        o.xyz -= vec3(at(tP, c + e.xyy).r - at(tP, c - e.xyy).r, at(tP, c + e.yxy).r - at(tP, c - e.yxy).r, at(tP, c + e.yyx).r - at(tP, c - e.yyx).r) * uN.x * .25;
      }`,
    ),
    // Wie viel Licht kommt aus jeder der sechs Richtungen an? Grob gerastert, Licht ist weich. a: Schein der Glut ringsum
    pGlow = GL.prog(
      "fx-schein",
      GL.FULL,
      `layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB; uniform sampler2D tU, tC; ${FLAT}
      uniform vec4 uM; // Kantenlänge, Kacheln je Zeile, Dichte, Schwelle
      void main() {
        vec3 p = (vec3(cell(int(uM.x), int(uM.y))) + .5) / uM.x * 2. - 1.;
        float T[6], g = 0.;
        for (int d = 0; d < 6; d++) {
          vec3 v = vec3(d % 3 == 0, d % 3 == 1, d % 3 == 2) * (d < 3 ? 1. : -1.);
          float s = 0., a = 0.;
          for (int k = 0; k < 7; k++) {
            float b = .05 + .035 * float(k) + .016 * float(k * k), w = b - a;
            vec3 q = p + v * (a + b) * .5;
            s += w * smoothstep(uM.w, uM.w + .45, tri(tC, q).w);
            float h = tri(tU, q).w;
            g += w * h * h * exp(-uM.z * .35 * s) / (1. + 14. * b * b);
            a = b;
          }
          T[d] = .8 * exp(-uM.z * s) + .2 * exp(-uM.z * .2 * s);
        }
        oA = vec4(T[0], T[1], T[2], min(1., g * 1.3)); oB = vec4(T[3], T[4], T[5], 1.);
      }`,
    ),
    // Ein Bild der Phase: Strahl für Strahl durch den Würfel. Das Rauschen sitzt auf dem Gas (Verschiebung), rollt also mit
    pShot = GL.prog(
      "fx-bild",
      GL.FULL,
      `in vec2 uv; layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB; uniform sampler2D tU, tC, tL, tR; uniform highp sampler3D t3; ${FLAT}
      uniform vec4 uM; // Lichtraster: Kantenlänge, Kacheln je Zeile · Schritte · Feinheit des Bildes
      uniform vec4 uS; // Dichte, Ausfransen, Schwelle, Weichheit
      uniform vec4 uH; // Rauschen je Einheit, Hitze: Faktor, Glut in den Fugen · Bewegung je Phase
      uniform vec4 uC; // Ausschnitt: Mitte, halbe Kante
      float bil; vec4 C;
      /** Saum: Vor der Bildkante dünnt das Gas aus, sonst schneidet sie es gerade ab. Flammen stehen unten auf */
      float hem(vec2 p) {
        vec2 a = (p - uC.xy) / uC.z;
        if (uN.z > 1.5) a.y = max(a.y, 0.);
        a *= a;
        return uN.z == 1. ? smoothstep(1., .45, a.x + a.y) : smoothstep(1., .60, dot(a, a)); // Qualm rund, das andere als rundes Quadrat
      }
      float dens(vec3 p) {
        C = tri(tC, p);
        C.w *= hem(p.xy);
        if (C.w < .03) return 0.;
        vec3 q = (p + C.xyz) * uH.x + uN.w;
        vec4 a = textureLod(t3, q, uM.w), b = textureLod(t3, q * 2.3 + .3, uM.w + 1.2);
        bil = a.g * .5 + a.b * .32 + b.b * .18;
        float w = (a.r - .5) * 1.2 + (b.a - .5) * .7;
        return clamp((C.w + uS.y * (bil - .65) + uS.y * .45 * w - uS.z) / uS.w, 0., 1.);
      }
      void main() {
        vec2 o = uC.xy + (uv * 2. - 1.) * uC.z;
        oA = vec4(.5, .5, .5, 0.); oB = vec4(1., 0., .5, .5);
        float T = 1., e = 0., z = 0., ao = 0., dz = 2. / uM.z;
        vec3 a = vec3(0.), b = vec3(0.); vec2 mv = vec2(0.);
        int N = int(uM.z);
        for (int i = 0; i < N; i++) {
          vec3 p = vec3(o, 1. - (float(i) + .5) * dz);
          float d = dens(p);
          if (d <= 0.) continue;
          float w = T * (1. - exp(-d * uS.x * dz)), f = bil;
          vec4 L = tri(tL, p, uM.x, uM.y), R = tri(tR, p, uM.x, uM.y), U = tri(tU, p);
          a += w * L.rgb; b += w * R.rgb;
          float h = U.w * uH.y * (1. + uH.z * (.65 - f)); // Fugen glühen länger als Kuppen
          h = max(h, .62 * sqrt(L.a) * uH.y); // Schein der Glut auf dem Qualm
          h = clamp(h, 0., 1.15);
          e += w * h * h * h * h;
          mv += w * U.xy; z += w * p.z; ao += w * f;
          T -= w;
          if (T < .02) break;
        }
        float al = 1. - T;
        if (al < .004) return;
        a /= al; b /= al;
        // Kleine Ballen: Neigung der Oberfläche dort, wo der Strahl im Mittel endet
        vec3 p = vec3(o, z / al), g; vec2 s = vec2(.03, 0.);
        g.x = dens(p + s.xyy) - dens(p - s.xyy); g.y = dens(p + s.yxy) - dens(p - s.yxy); g.z = dens(p + s.yyx) - dens(p - s.yyx);
        float gl = length(g);
        g = gl > .01 ? -g / max(gl, .5) : vec3(0.);
        float av = dot(a + b, vec3(1. / 6.));
        vec3 D = (a - b) / max(a + b, .08) + g * .45;
        av *= mix(.5, 1.15, smoothstep(.42, .85, ao / al));
        if (uN.z > 1.5) T = 1. - al * smoothstep(.02, .24, al); // Flammen: Der hauchdünne Schleier ringsum leuchtete als Viereck
        oA = vec4(clamp(D * .5, -.5, .5) + .5, (1. - T) / .98);
        oB = vec4(clamp(av, 0., 1.), pow(e / al, .25) / 1.15, clamp(mv / al * uH.w * .5, -.5, .5) + .5);
      }`,
    );
  // Fontänen: Strahlen aus Tropfen, jeder auf seiner Wurfbahn; schwere fallen zurück, feine bleiben als Nebel hängen
  const pDrops = GL.prog(
      "fx-tropfen",
      `uniform vec4 uJ; // Zahl der Strahlen, Öffnung, Anteil Nebel, Zufall
      uniform vec4 uV; // Zeit, Schwere, Luftwiderstand, Breite zu Höhe
      uniform vec4 uB; // Größe, Streckung, Fußpunkt, Streuung
      uniform vec4 uW; // Tempo, hohl (Krone), Aufreißen, Breite des Fußes
      out vec2 vQ; flat out vec4 vD;
      vec4 h4(uint i) {
        uvec4 v = uvec4(i, i ^ 0x9e3779b9u, i * 3u + 7u, i * 7u + uint(uJ.w)) * 1664525u + 1013904223u;
        v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
        v ^= v >> 16u;
        v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
        return vec4(v >> 8u) / 16777215.;
      }
      void main() {
        vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
        uint i = uint(gl_InstanceID), J = uint(uJ.x);
        vec4 a = h4(i % J + 90001u), b = h4(i), e = h4(i + 50021u);
        float up = mix(sqrt(a.y), 1. - .3 * a.y, uW.y), th = uJ.y * up, ph = 6.2832 * a.x, V = (1. - .5 * up * up * (1. - uW.y)) * mix(.42, 1.06, a.z) * pow(mix(.06, 1., b.x), .62);
        bool fog = b.w < uJ.z;
        if (fog) V *= .78;
        vec3 v = (vec3(sin(th) * cos(ph), cos(th), sin(th) * sin(ph)) * V + (vec3(e.xyz) - .5) * uB.w * (.35 + V)) * uW.x;
        float big = pow(b.z, 12.), t = uV.x - .10 * a.w - .05 * b.y, k = uV.z * (fog ? 3. + 12. * b.z : .4 + 2.2 * b.y * (1. - big)), g = fog ? uV.y * .35 : uV.y, r = uB.x * (fog ? 4. + 15. * max(t, 0.) : .5 + .5 * b.z + 2.2 * big), w = fog ? .022 : 1.;
        float q = (1. - exp(-k * t)) / k;
        vec3 p = vec3(v.x * q, (v.y + g / k) * q - g * t / k, v.z * q), u = v * exp(-k * t) - vec3(0., g / k * (1. - exp(-k * t)), 0.);
        // Fuß: langsame Tropfen quellen breit heraus, schnelle aus der Mitte; unterwegs reißen die Strahlen auf
        p.xz += (e.xz - .5) * (.06 + uW.w * (1. - V) * smoothstep(0., .3, t));
        p += (e.wxy - .5) * uW.z * (fog ? 3. * sqrt(max(t, 0.)) : t);
        if (t < 0. || (p.y < 0. && u.y < 0.)) { gl_Position = vec4(2.); vQ = c; vD = vec4(0.); return; }
        vec2 s = vec2(p.x / uV.w, p.y + uB.z), d = vec2(u.x / uV.w, u.y);
        float l = length(d);
        d = l > .001 ? d / l : vec2(0., 1.);
        vec2 o = vec2(-d.y, d.x) * c.x * r + d * c.y * (r + (fog || big > .3 ? 0. : uB.y * l));
        vQ = c; vD = vec4(w, u.x / uV.w * w, u.y * w, p.z * w);
        gl_Position = vec4(s + vec2(o.x / uV.w, o.y), 0., 1.);
      }`,
      `in vec2 vQ; flat in vec4 vD; out vec4 o;
      void main() { float r = dot(vQ, vQ); if (r > 1.) discard; r = 1. - r; o = vD * r * r; }`,
    ),
    pGush = GL.prog(
      "fx-guss",
      GL.FULL,
      `in vec2 uv; layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB; uniform sampler2D tU;
      uniform vec4 uS; // Deckung, Selbstschatten, Bewegung je Phase, Breite zu Höhe
      float D(vec2 u, float l) { return textureLod(tU, u, l).r; }
      void main() {
        vec4 s = textureLod(tU, uv, 0.);
        float T[4], al = 1. - exp(-s.r * uS.x);
        for (int d = 0; d < 4; d++) {
          vec2 v = vec2(d == 0 ? 1. : d == 2 ? -1. : 0., d == 1 ? 1. : d == 3 ? -1. : 0.) / vec2(uS.w, 1.);
          float a = 0.;
          for (int k = 1; k < 6; k++) a += D(uv + v * .012 * exp2(float(k)) * .8, float(k)) * (.5 + .22 * float(k));
          T[d] = .22 + .78 * exp(-a * uS.y);
        }
        float h = 1.5 / float(textureSize(tU, 0).x), f = 1. - .55 * exp(-s.r * uS.x * .8);
        vec2 g = vec2(D(uv - vec2(h, 0.), 0.) - D(uv + vec2(h, 0.), 0.), D(uv - vec2(0., h), 0.) - D(uv + vec2(0., h), 0.)) * uS.x;
        g /= 1. + length(g);
        vec3 b = vec3((T[0] - T[2]) / (T[0] + T[2]), (T[1] - T[3]) / (T[1] + T[3]), .30 * al) + vec3(g * .55, 0.);
        float av = (T[0] + T[1] + T[2] + T[3]) * .25;
        oA = vec4(clamp(b * .5, -.5, .5) + .5, al);
        oB = vec4(clamp(av * 1.05 * f / .8, 0., 1.), 0., clamp((s.r > .0001 ? s.gb / s.r : vec2(0.)) * uS.z * .5, -.5, .5) + .5);
      }`,
    );
  const MV = 0.1; // größte Bewegung je Phase als Anteil der Bildbreite
  /**
   * Die Folgen. n Phasen (Güte low nimmt jede zweite) · big: feiner aufgelöst · gen Strömung 0 Feuerball, 1 Qualm, 2 Flamme ·
   * dt Schritt am Anfang und Ende · up Auftrieb, load Gewicht, turb Unruhe, curl Wirbelverstärkung, drag Widerstand, cool Abkühlung
   * [gleichmäßig, heiß schneller], fade Schwund, swell Ausdehnung, mem Gedächtnis des Rauschens · feed Nachschub [Halbmesser, Lauf, Tempo] ·
   * dense Dichte, fray Ausfransen, edge Schwelle von … bis, soft Weichheit, freq Feinheit, heat Hitze, seam Glut in den Fugen ·
   * loop: läuft im Kreis · jets …: Fontäne aus Tropfen ·
   * box: gemessener Umriss an neun Stellen der Folge (halbe Breite, unten, oben); leerer Rand kostet sonst Füllrate
   */
  const BOOKS = {
    ball: { box: [0.6, -0.98, 0.21, 0.69, -0.99, 0.31, 0.71, -1, 0.44, 0.74, -1.01, 0.57, 0.82, -0.93, 0.67, 0.92, -0.92, 0.81, 1.05, -1.02, 1.05, 1.05, -1.03, 1.05, 1.05, -1.01, 1.05], n: 40, big: 1, gen: 0, seed: 0.13, dt: [0.02, 0.085], up: 4.5, load: 0.2, turb: 5, curl: 0.3, drag: 1.2, cool: [0.25, 3.5], fade: 0.05, swell: 26, mem: 0.975, dense: 40, fray: 0.8, edge: [0.32, 0.8, 2.6], soft: 0.25, freq: 1.8, heat: 1.15, seam: 1.8 },
    puff: { box: [0.77, -0.84, 0.62, 0.82, -0.9, 0.65, 0.9, -0.9, 0.73, 0.91, -0.88, 0.79, 0.91, -0.88, 0.82, 0.91, -0.88, 0.82, 0.95, -0.85, 0.87, 0.91, -0.84, 0.92, 0.8, -0.74, 0.82], n: 36, gen: 1, seed: 0.57, dt: [0.03, 0.07], up: 1.1, load: 0, turb: 5.4, curl: 0.35, drag: 0.7, cool: [0.05, 0.6], fade: 0.05, swell: 2, mem: 0.95, view: [0, 0, 0.9], dense: 29, fray: 0.95, edge: [0.3, 0.95, 2], soft: 0.35, freq: 1.45, heat: 0, seam: 0 },
    flame: { n: 32, gen: 2, loop: 24, seed: 0.31, dt: [0.045, 0.045], up: 11, load: 0, turb: 16, curl: 0.5, drag: 0.5, cool: [0.95, 0.3], fade: 1.6, swell: 1.5, mem: 1, feed: [0.44, 1.6, 1.4], view: [0, -0.2, 0.76], dense: 9, fray: 1.25, edge: [0.42, 0.42, 1], soft: 0.4, freq: 0.9, heat: 0.98, seam: -0.9 },
    gush: { box: [0.82, -1.05, 0.14, 1.05, -1.05, 0.85, 1.05, -1.05, 1.05, 1.05, -1.05, 1.05, 1.05, -1.05, 1.05, 1.05, -1.05, 1.05, 1.05, -1.05, 1.04, 1.05, -1.05, 0.98, 1.05, -1.05, 0.83], n: 32, jets: [22, 0.26, 0.3, 11], T: 1.9, g: 5.4, v: 4.7, drag: 0.25, asp: 0.5, size: 0.0065, len: 0.014, foot: -0.97, wide: 0.03, tear: 0.1, base: 0.42, cover: 0.62, shade: 0.06 },
    crown: { box: [0.57, -0.82, 0.06, 1.05, -0.87, 0.29, 1.05, -0.86, 0.3, 1.05, -0.85, 0.33, 1.05, -0.86, 0.34, 1.05, -0.86, 0.34, 1.05, -0.86, 0.33, 1.05, -0.86, 0.29, 1.05, -0.82, 0.16], n: 14, jets: [36, 0.62, 0.3, 5], T: 1.15, g: 8, v: 4, hollow: 1, drag: 0.6, asp: 1, size: 0.0075, len: 0.012, foot: -0.6, wide: 0.05, tear: 0.2, base: 0.3, cover: 1.6, shade: 0.14 },
    dirt: { box: [0.68, -1, 0.15, 1.05, -1.05, 0.7, 1.05, -1.05, 0.84, 1.05, -1.05, 0.86, 1.05, -1.05, 0.85, 1.05, -1.05, 0.85, 1.05, -1.05, 0.65, 1.05, -1.05, 0.43, 1.05, -1.05, 0.34], n: 26, jets: [40, 0.72, 0.4, 23], T: 1.7, g: 5, v: 4.1, drag: 0.6, asp: 1, size: 0.0075, len: 0.007, foot: -0.75, wide: 0.06, tear: 0.2, base: 0.4, cover: 2.6, shade: 0.4 },
  };
  // Schaum: r wie lange die Stelle hält (dicke Fladen und Blasenwände zuletzt), g feine Blasen. Kachelbar
  const pFoam = GL.prog(
    "fx-schaum",
    GL.FULL,
    `in vec2 uv; out vec4 o;
      uniform vec4 uK; // 4, 9, 25, 3: Schleifengrenzen von außen, sonst rollt der Übersetzer alles aus
      uvec2 pcg(uvec2 v) {
        v = v * 1664525u + 1013904223u;
        v.x += v.y * 1664525u; v.y += v.x * 1664525u;
        v ^= v >> 16u;
        v.x += v.y * 1664525u; v.y += v.x * 1664525u;
        return v ^ (v >> 16u);
      }
      vec2 h(ivec2 c, int m, int s) { c = (c % m + m) % m; return vec2(pcg(uvec2(c + s * 71)) >> 8u) / 16777215.; }
      float gn(vec2 p, int m, int s) {
        p *= float(m);
        ivec2 i = ivec2(floor(p));
        vec2 f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
        float a = 0.;
        for (int k = 0; k < int(uK.x); k++) { ivec2 e = ivec2(k & 1, k >> 1); vec2 w = mix(1. - u, u, vec2(e)); a += w.x * w.y * dot(h(i + e, m, s) * 2. - 1., f - vec2(e)); }
        return a;
      }
      vec2 curl(vec2 p, int m, int s) {
        vec2 e = vec2(.002, 0.);
        return vec2(gn(p + e.yx, m, s) - gn(p - e.yx, m, s), gn(p - e, m, s) - gn(p + e, m, s)) / (.004 * float(m));
      }
      /** Abstand zur Wand zwischen zwei Blasen */
      float wall(vec2 p, int m, int s) {
        p *= float(m);
        ivec2 i = ivec2(floor(p));
        vec2 f = fract(p), g = vec2(0.);
        float d = 9., w = 9.;
        for (int k = 0; k < int(uK.y); k++) { ivec2 e = ivec2(k % 3, k / 3) - 1; vec2 q = vec2(e) + h(i + e, m, s) - f; if (dot(q, q) < d) { d = dot(q, q); g = q; } }
        for (int k = 0; k < int(uK.z); k++) { ivec2 e = ivec2(k % 5, k / 5) - 2; vec2 q = vec2(e) + h(i + e, m, s) - f, r = q - g; if (dot(r, r) > 1e-5) w = min(w, dot(.5 * (g + q), normalize(r))); }
        return w;
      }
      void main() {
        vec2 p = uv;
        for (int i = 0; i < int(uK.w); i++) p += curl(p, 3 + i * 3, 11 + i) * (.035 / float(1 + i)); // Strömung verzieht das Netz
        float big = gn(p, 3, 1) * .9 + gn(p, 6, 2) * .5 + gn(p, 12, 3) * .3, c = wall(p, 57, 6);
        float net = max(1. - smoothstep(0., .34, wall(p, 9, 4)), .8 - .8 * smoothstep(0., .40, wall(p + curl(p, 9, 21) * .012, 23, 5)));
        net = max(net, .45 - .45 * smoothstep(0., .5, c));
        o = vec4(.42 + .55 * big + .42 * (net - .5), .5 + .5 * gn(p, 40, 8) + .5 * gn(p, 90, 9) - .35 * smoothstep(0., .5, c) + .15, 0., 1.);
      }`,
  );
  let lace = null; // Schaumbild
  let stack = null; // { n Kante je Größe, a, b Texturen je Größe }
  /** Legt fest, wo jede Folge im Stapel liegt; half: nur jede zweite Phase. Liefert die Schichten je Größe. */
  function shelve(half) {
    const cnt = [0, 0];
    for (const k in BOOKS) {
      const b = BOOKS[k],
        i = b.big ? 0 : 1,
        n = half ? Math.ceil(b.n / 2) : b.n;
      SHELF[F[k]] = [cnt[i], n, !!b.loop, b.box || FULL];
      cnt[i] += n + (b.loop ? 1 : 0); // Schleife: hinten noch einmal die erste Phase
    }
    return cnt;
  }
  /** Umriss einer Folge, die ihr Bild immer füllt */
  const FULL = Array.from({ length: 27 }, (_, i) => (i % 3 == 1 ? -1.05 : 1.05));
  shelve();
  function* bake() {
    const gl = GL.gl,
      q = GL.q,
      soft = /swiftshader|llvmpipe|software|basic render/i.test(GL.card),
      half = q.tier < 1, // jede zweite Phase
      flow = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")), // sonst wachsen die Ballen nur
      N = soft ? 24 : [32, 40, 56, 64][q.tier],
      M = soft ? 16 : [16, 24, 32, 32][q.tier],
      size = soft ? [48, 48] : [[96, 80], [144, 112], [192, 128], [256, 128]][q.tier], // groß, klein
      it = soft ? 6 : [8, 10, 12, 14][q.tier],
      K = 8,
      W = N * K,
      H = N * Math.ceil(N / K),
      f16 = { fmt: "rgba16f" },
      mk = (w, h) => GL.tex({ w, h, ...f16 }),
      junk = [], // räumt am Ende alles weg
      fbo = (...t) => {
        const f = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        t.forEach((x, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0));
        gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
        junk.push(() => gl.deleteFramebuffer(f));
        return f;
      },
      tex = (w, h) => {
        const t = mk(w, h);
        junk.push(() => gl.deleteTexture(t));
        return t;
      },
      run = (f, w, h, p, units, u) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.viewport(0, 0, w, h);
        for (const k in units) GL.bind(+k, units[k]);
        p.use().set(u);
        GL.quad();
      };
    // Stapel anlegen
    const cnt = shelve(half);
    const stackTex = (i) => {
      const t = gl.createTexture(),
        n = size[i];
      gl.activeTexture(gl.TEXTURE15);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(n) | 0, gl.RGBA8, n, n, cnt[i]);
      for (const [a, b] of [["MIN_FILTER", "LINEAR"], ["MAG_FILTER", "LINEAR"], ["WRAP_S", "CLAMP_TO_EDGE"], ["WRAP_T", "CLAMP_TO_EDGE"]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl["TEXTURE_" + a], gl[b]);
      return t;
    };
    stack = { n: size, a: [stackTex(0), stackTex(1)], b: [stackTex(0), stackTex(1)], done: 0 };
    const S = stack,
      out = gl.createFramebuffer();
    junk.push(() => gl.deleteFramebuffer(out));
    /** Bild der Phase k auf die Schicht l malen. */
    const page = (i, l, p, units, u) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, out);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, S.a[i], 0, l);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, S.b[i], 0, l);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.viewport(0, 0, size[i], size[i]);
      for (const k in units) GL.bind(+k, units[k]);
      p.use().set(u);
      GL.quad();
    };
    // Schaum
    const fo = fbo(lace),
      X0 = q.tier ? 512 : 256;
    run(fo, X0, X0, pFoam, {}, { uK: [4, 9, 25, 3] });
    GL.bind(12, lace);
    gl.generateMipmap(gl.TEXTURE_2D);
    yield 1;
    // Rauschkörper
    const R = soft ? 32 : 64,
      t3 = gl.createTexture(),
      f3 = gl.createFramebuffer();
    junk.push(() => (gl.deleteTexture(t3), gl.deleteFramebuffer(f3)));
    gl.activeTexture(gl.TEXTURE22);
    gl.bindTexture(gl.TEXTURE_3D, t3);
    gl.texStorage3D(gl.TEXTURE_3D, 5, gl.RGBA8, R, R, R);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f3);
    gl.viewport(0, 0, R, R);
    pNoise.use();
    for (let z = 0; z < R; z++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t3, 0, z);
      pNoise.set({ uN: [R, z, 0, 0] });
      GL.quad();
    }
    gl.generateMipmap(gl.TEXTURE_3D);
    yield 2;
    // ---- Strömungen ----
    const U = [tex(W, H), tex(W, H)],
      C = [tex(W, H), tex(W, H)],
      P = [tex(W, H), tex(W, H)],
      V = tex(W, H),
      LW = M * K,
      LH = M * Math.ceil(M / K),
      L = [tex(LW, LH), tex(LW, LH)],
      fUC = [0, 1].map((u) => [0, 1].map((c) => fbo(U[u], C[c]))),
      fU = U.map((t) => fbo(t)),
      fP = P.map((t) => fbo(t)),
      fV = fbo(V),
      fL = fbo(...L),
      mix = (a, b, t) => a + (b - a) * t;
    for (const k in BOOKS) {
      const b = BOOKS[k];
      if (b.gen == null) continue;
      const [first, n] = SHELF[F[k]],
        i = b.big ? 0 : 1,
        view = b.view || [0, 0, 1],
        jump = half ? 2 : 1, // Schritte je Phase
        warm = b.loop || 0,
        fuse = b.loop ? Math.round(n / 4) : 0, // so viele Phasen blenden in den Anfang der Schleife über
        uN = [N, K, b.gen, b.seed];
      let u = 0,
        c = 0,
        time = 0;
      const step = (dt, x, go) => {
        time += dt;
        if (!flow) {
          run(fUC[1 - u][1 - c], W, H, pFlow, {}, { t3: 22, uN, uT: [0, time, 2 + x, 0] });
          return (u = 1 - u), (c = 1 - c);
        }
        run(fV, W, H, pCurl, { 12: U[u] }, { tU: 12, uN });
        run(fUC[1 - u][1 - c], W, H, pFlow, { 12: U[u], 13: C[c], 14: V }, { tU: 12, tC: 13, tW: 14, t3: 22, uN, uT: [dt, time, go ? 1 : 0, b.mem], uF: [b.up, b.load, b.turb, b.curl], uD: [b.drag, b.cool[1], b.fade, 0], uE: [b.cool[0], ...(b.feed || [1, 0, 0])] });
        u = 1 - u;
        c = 1 - c;
        run(fP[0], W, H, pDiv, { 12: U[u], 13: P[1] }, { tU: 12, tP: 13, uN, uS: b.swell * (b.loop ? 1 : Math.max(0, 1 - x * 7)) });
        let w = 1,
          o = 0;
        for (let j = 0; j < it; j++) {
          run(fP[1 - o], W, H, pPress, { 13: P[o] }, { tP: 13, uN, uS: w });
          o = 1 - o;
          w = j ? 1 / (1 - 0.2450 * w) : 1 / (1 - 0.49); // Spektralradius etwa 0,99
        }
        run(fU[1 - u], W, H, pProj, { 12: U[u], 13: P[o] }, { tU: 12, tP: 13, uN });
        u = 1 - u;
        if (o != 1) run(fP[1], W, H, pPress, { 13: P[0] }, { tP: 13, uN, uS: 1 }); // letzter Druck liegt immer auf Platz 1
      };
      gl.bindFramebuffer(gl.FRAMEBUFFER, fP[1]);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      step(0, 0, 1);
      for (let j = 0; j < warm; j++) {
        step(b.dt[0], 0);
        if (j % 4 == 3) yield 4;
      }
      for (let j = 0; j < n + fuse; j++) {
        const x = Math.min(1, j / (n - 1)),
          dt = mix(...b.dt, x);
        if (j) for (let s = 0; s < jump; s++) step(dt, x);
        const lo = mix(b.edge[0], b.edge[1], x ** b.edge[2]),
          dense = b.dense * mix(1, 0.45, x);
        run(fL, LW, LH, pGlow, { 12: U[u], 13: C[c] }, { tU: 12, tC: 13, uN, uM: [M, K, dense * 0.22, lo - 0.1] });
        const at = b.loop && j >= n ? j - n : j,
          k_ = j >= n ? 1 - (j - n + 1) / (fuse + 1) : 1;
        if (k_ < 1) {
          gl.enable(gl.BLEND);
          gl.blendColor(k_, k_, k_, k_);
          gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
        }
        for (const l of b.loop && !at ? [first, first + n] : [first + at])
          page(i, l, pShot, { 12: U[u], 13: C[c], 14: L[0], 23: L[1] }, { tU: 12, tC: 13, tL: 14, tR: 23, t3: 22, uN, uM: [M, K, soft ? 24 : [28, 36, 52, 64][q.tier], Math.max(0, Math.log2((b.freq * R * 2) / size[i]))], uS: [dense, b.fray, lo, b.soft], uH: [b.freq, b.heat, b.seam, (dt * jump) / 2 / MV / view[2]], uC: [...view, 0] });
        gl.disable(gl.BLEND);
        yield jump;
      }
    }
    // ---- Fontänen ----
    const X = size[1] * 2,
      sp = tex(X, X),
      fs = fbo(sp);
    GL.bind(12, sp);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const k in BOOKS) {
      const b = BOOKS[k];
      if (!b.jets) continue;
      const [first, n] = SHELF[F[k]];
      for (let j = 0; j < n; j++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fs);
        gl.viewport(0, 0, X, X);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.bindVertexArray(none);
        const t = 0.03 + (j / (n - 1)) * b.T;
        pDrops.use().set({ uJ: b.jets, uV: [t, b.g, b.drag, b.asp], uB: [b.size, b.len, b.foot, b.wide], uW: [b.v, b.hollow || 0, b.tear, b.base] });
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, soft ? 3000 : [12000, 24000, 48000, 48000][q.tier]);
        gl.disable(gl.BLEND);
        GL.bind(12, sp);
        gl.generateMipmap(gl.TEXTURE_2D);
        page(1, first + j, pGush, { 12: sp }, { tU: 12, uS: [b.cover, b.shade, b.T / (n - 1) / 2 / MV, b.asp] });
        if (j % 4 == 3) yield 1;
      }
    }
    for (const t of [...S.a, ...S.b]) {
      gl.activeTexture(gl.TEXTURE15);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }
    for (const f of junk) f();
    S.done = 1;
  }
  let job = null, // laufendes Backen
    timer = 0,
    born = 0,
    fence = null; // liegt hinter dem letzten Happen: So lange rechnet die Karte noch daran
  /** Backt weiter, bis ms Millisekunden um sind, mindestens einen Happen. */
  function work(ms) {
    if (!job || GL.gl.isContextLost()) return;
    const gl = GL.gl,
      t = performance.now();
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    do if (job.next().done) job = null;
    while (job && performance.now() - t < ms);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }
  /** Backt im Hintergrund: je ein Happen, sobald die Karte den vorigen hinter sich hat. Das Spiel läuft derweil weiter. */
  function pump() {
    if (!job || GL.gl.isContextLost()) return;
    const gl = GL.gl;
    // GL.warm übersetzt die Programme nebenher; darauf zu warten kostet nichts, selbst zu übersetzen hielte alles an
    if (performance.now() - born > 3000 || [pNoise, pCurl, pFlow, pDiv, pPress, pProj, pGlow, pShot, pDrops, pGush, pFoam].every((p) => p.v[GL.q.tier] && p.v[GL.q.tier].u)) {
      if (!fence || gl.clientWaitSync(fence, 0, 0) != gl.TIMEOUT_EXPIRED) {
        if (fence) gl.deleteSync(fence);
        work(0);
        fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
      }
    }
    timer = setTimeout(pump, 0);
  }
  /** Fängt (nach einem Kontextverlust: noch einmal) zu backen an. */
  function heat() {
    const n = GL.q.tier ? 512 : 256;
    lace = GL.tex({ w: n, h: n, fmt: "rg8", repeat: 1, mip: 1 }); // noch schwarz: kein Schaum
    job = bake();
    fence = null;
    born = performance.now();
    clearTimeout(timer);
    timer = setTimeout(pump, 30);
  }

  // ---------- Partikel zeichnen ----------
  const FORMS = Object.fromEntries(Object.entries(F).map(([k, v]) => ["F_" + k.toUpperCase(), v]));
  // Glut: dunkelrot, orange, gelb, weiß (HDR)
  const GLUT = `vec3 glut(float t) {
      t = clamp(t, 0., 1.15);
      float q = t * t;
      return vec3(15. * pow(t, 2.1), 9.2 * pow(t, 2.95), 4.2 * q * q * q * t) * smoothstep(.06, .36, t);
    }`;
  // Licht je Partikel: Summe aller Quellen (v0) und ihre Richtung im Bild (vL). Der Bildstapel sagt je Bildpunkt, wie viel
  // von wo ankommt; so liegt auf jedem Ballen das Licht der wirklichen Sonne, des Himmels und der Lampen.
  const PV = `layout(location = 0) in vec2 aQ;
    layout(location = 1) in vec4 i0; // Ort, Halbmesser
    layout(location = 2) in vec4 i1; // Streckung, Drehung
    layout(location = 3) in vec4 i2; // Farbe, Deckkraft
    layout(location = 4) in vec4 i3; // Form, Schicht im Stapel oder Alter 0..1, Hitze, Zufall
    layout(location = 5) in vec4 i4; // additiv, Sonnenseite, Vorschub, Alter in Sekunden
    layout(location = 6) in vec4 i5; // Umriss im Bild: halbe Breite, unten, oben · Weichheit (ab 10: Stück eines Bands)
    uniform vec2 uN; // Kantenlängen im Bildstapel: groß, klein
    out vec2 vQ; out vec3 vW;
    flat out vec4 vC, vS, vX, vU; flat out vec2 vR; flat out vec3 v0, vT; flat out mat3 vL; flat out float vE;
    mat3 M;
    void add(vec3 l, vec3 c) { v0 += c; vL += outerProduct(c, l * M); }
    void main() {
      vec3 X = normalize(vec3(VP[0][0], VP[1][0], VP[2][0])), Y = vec3(VP[0][1], VP[1][1], VP[2][1]);
      float zoom = length(Y);
      Y /= zoom;
      int k = int(i3.x + .5);
      vec3 c = i0.xyz, e = normalize(eye.xyz - c);
      vec2 q = aQ;
      float r = i0.w, l = length(i1.xyz), h = r, b = r;
    #ifdef DENSE
      // Nur dichte Ballen, die im Bild auch etwas ausmachen
      gl_Position = vec4(2.);
      if (k > F_PUFF && k != F_DIRT || i2.a < .6 || i4.x > .5 || mod(i5.w, 10.) > .9 || r * zoom < 12. * scr.y * dot(c - eye.xyz, fwd.xyz)) return;
    #endif
      if (l > 1e-4) {
        Y = i1.xyz / l;
        X = normalize(cross(Y, e));
        h = max(r, l * .5);
      } else if (k > F_PUFF && k <= F_DIRT) {
        // Flammen und Fontänen stehen mit dem Fuß auf ihrem Ort, von oben gesehen neigen sie sich etwas zum Auge
        Y = normalize(Y * .55 + vec3(0., 1., 0.));
        X = normalize(cross(Y, e));
        c += Y * r * (k == F_GUSH ? .97 : k == F_CROWN ? .6 : k == F_DIRT ? .75 : .84);
      } else if (k == F_PUFF && i5.w > 19.) {
        // Liegt flach: von der Seite ein Streifen, von oben rund
        b *= 1.25;
        h = b * sqrt(mix(.10, 1., e.y * e.y));
      } else {
        float a = cos(i1.w), s = sin(i1.w);
        vec3 x = X * a + Y * s;
        Y = Y * a - X * s;
        X = x;
        if (k == F_PUFF) { a = (fract(i3.w * 13.7) - .5) * .4; b *= 1. + a; h *= 1. - a; } // nie zwei gleich runde Ballen
      }
      if (k <= F_DIRT) {
        // Was vergeht, wird weich statt löchrig: Dann zählt eine gröbere Stufe des Bilds. Sie reicht über den Umriss hinaus
        float n = k == F_BALL ? uN.x : uN.y, so = mod(i5.w, 10.), m;
        vE = k == F_PUFF ? .45 * max(0., 1. - .5 * so) : k == F_FLAME ? .85 : .25;
        so += (1. - i2.a) * (k == F_FLAME ? .4 : 2.3); // Flammen schrumpfen auf ihren Kern: Grob gelesen stünden sie als leuchtendes Viereck da
        m = 2.4 * exp2(so) / n;
        vU = vec4(max(log2(n * scr.y * max(.01, dot(c - eye.xyz, fwd.xyz)) / (r * zoom)), so), clamp(1.15 - .42 * so, 0., 1.), abs(i5.w - 15.) < 5. ? 1. : 0., k > F_PUFF ? clamp(.09 * exp2(so), .16, .6) : min(.6, .03 * exp2(so)));
        // Ballen sind rund, Flammen und Fontänen füllen ihr Bild fast bis in die Ecken
        if (k > F_PUFF) q = sign(aQ) * mix(abs(aQ), vec2(1.), k == F_GUSH ? 1. : .5);
        q = vec2(q.x * min(1.05, i5.x + m), mix(max(-1.05, i5.y - m), min(1.05, i5.z + m), q.y * .5 + .5));
        if (vU.z > .5) q = sign(aQ);
      }
      if (k == F_GUSH) b *= .5;
      if (fract(i3.w * 7.31) < .5) X = -X;
      vec3 w = c + X * q.x * b + Y * q.y * h;
      vQ = q; vW = w; vC = i2; vS = i3;
      vR = vec2(r, i4.w);
      gl_Position = VP * vec4(w + normalize(eye.xyz - w) * min(r * i4.z + .2, 1.), 1.);
    #ifndef DENSE
      // Dunst und Nebel des Krieges für das ganze Partikel
      float f = 1. - exp(-max(0., length(eye.xyz - c) - wea.z) * fogC.w);
      vX = vec4(grid.y < .5 ? 1. : smoothstep(.05, .95, textureLod(tFow, mapUV(c.xz), 0.).r), f * mix(1., .55, smoothstep(0., 3., c.y)), i4.x, i4.y);
      v0 = vT = vec3(0.); vL = mat3(0.);
      if (k > F_DIRT) {
        v0 = skyC.rgb + sunC.rgb * .5 + wind.w * .5; // für Tropfen: Licht ohne Richtung
        return;
      }
      M = mat3(X, Y, normalize(cross(X, Y)) * (dot(cross(X, Y), e) < 0. ? -1. : 1.));
      float sh = sunAt(c + sun.xyz * (r * .5 + .05));
      sh *= 1. - wind.z * smoothstep(.42, .66, textureLod(tNoise, c.xz * .011 + eye.w * vec2(.0021, .0009), 0.).r);
      add(sun.xyz, sunC.rgb * sh * mix(.22, .62, i4.y));
      vT = sunC.rgb * sh * .9 * pow(max(0., dot(-e, sun.xyz)), 5.); // gegen die Sonne leuchten dünne Ränder
      v0 += (gndC.rgb + skyC.rgb) * .5;
      vL += outerProduct((skyC.rgb - gndC.rgb) * .5, vec3(X.y, Y.y, M[2].y));
      v0 += wind.w * vec3(.8, .9, 1.2);
      int n = int(wea.w);
      for (int i = 0; i < n; i++) {
        vec3 d = lp[i].xyz - c;
        float q = dot(d, d), R = lp[i].w + r * .5, a = max(0., 1. - q / (R * R)), len = sqrt(q);
        if (a <= 0.) continue;
        vec3 k = lc[i].rgb * a * a * .22;
        k /= 1. + .3 * max(k.r, max(k.g, k.b));
        float in_ = smoothstep(r * 1.1, r * .2, len); // Lampe steckt im Ballen
        add(d / max(len, .01), k * (1. - in_));
        v0 += k * in_ * .7;
      }
    #endif
    }`;
  const PF = `in vec2 vQ; in vec3 vW; flat in vec4 vC, vS, vX, vU; flat in vec2 vR; flat in vec3 v0, vT; flat in mat3 vL; flat in float vE; out vec4 o;
    uniform highp sampler2DArray tA0, tB0, tA1, tB1; // Bildstapel: groß (Feuerball) und klein
    ${GLUT}
    vec4 tapA(vec2 u, float i) { return int(vS.x + .5) == F_BALL ? textureLod(tA0, vec3(u, i), vU.x) : textureLod(tA1, vec3(u, i), vU.x); }
    vec4 tapB(vec2 u, float i) { return int(vS.x + .5) == F_BALL ? textureLod(tB0, vec3(u, i), vU.x) : textureLod(tB1, vec3(u, i), vU.x); }
    /** Bildstelle: Bandstücke zeigen nur die Mitte des Bilds, dort ist es überall dicht */
    vec2 spot() { return vec2(vQ.x, vQ.y * (vU.z > .5 ? .42 : 1.)) * .5 + .5; }
    /** Ränder: Bandstücke blenden ineinander, weich gelesene Bilder enden vor ihrer Kante */
    float rim() {
      vec2 q = vec2(abs(vQ.x), int(vS.x + .5) > F_PUFF ? max(vQ.y, 0.) : abs(vQ.y)); // Flammen und Fontänen stehen mit dem Fuß auf der Kante
      float w = 1. - vU.w;
      return vU.z > .5 ? smoothstep(1., .25, q.y) * smoothstep(1., w, q.x) : smoothstep(1., w, mix(max(q.x, q.y), length(q), smoothstep(.2, .4, vU.w)));
    }
    /**
     * Deckkraft: Sinkt op, zerfallen dichte Ballen von den Rändern her und reißen in Schwaden auf, statt nur durchsichtig zu
     * werden. Dünner Rauch (weiche Stile, vE = 0) bleibt glatt, sonst sieht er aus wie Drahtwolle.
     */
    float fade(float a, float op) {
      float t = (1. - op) * vE;
      a = clamp((a - t) / (1. - t), 0., 1.) * mix(op, sqrt(op), vE);
    #ifndef DENSE
      if (int(vS.x + .5) == F_PUFF && op < .92 && vE > .02) a *= 1. + vE * (.27 - 2.2 * (1.1 - op) * smoothstep(.36, .64, nz(vQ * vec2(.24, vU.z > .5 ? .14 : .24) + vS.w * 5.).r));
    #endif
      return min(a, 1.);
    }
    #ifdef DENSE
    void main() {
      vec2 u = spot();
      float i = floor(vS.y);
      if (fade(mix(tapA(u, i).a, tapA(u, i + 1.).a, vS.y - i) * rim(), vC.a) < .42) discard; // meist liegen mehrere übereinander
      o = vec4(1.);
    }
    #else
    void main() {
      vec2 q = vQ;
      float age = vS.y, sd = vS.w, a = 0., rr = dot(q, q), op = vC.a;
      int k = int(vS.x + .5);
      vec3 c = vec3(0.), e = vec3(0.);
      if (k <= F_DIRT) {
        // Zwei Phasen überblenden; jede wird entlang ihrer Bewegung zur anderen hin verschoben
        vec2 u = spot(), u0 = u, u1 = u;
        float i = floor(age), f = age - i;
        vec4 B = tapB(u, i), D = tapB(u, i + 1.);
    #if TIER > 0
        u0 -= (B.ba * 2. - 1.) * f * ${MV.toFixed(3)};
        u1 += (D.ba * 2. - 1.) * (1. - f) * ${MV.toFixed(3)};
        if (vS.z > .01 && k != F_PUFF) { B = tapB(u0, i); D = tapB(u1, i + 1.); } // nur die Glut braucht es genau
    #endif
        vec4 A = tapA(u0, i), C = tapA(u1, i + 1.);
    #if TIER > 2
        float fine = mix(nz(u0 * 1.9 + sd * 7. + i * .37).g, nz(u1 * 1.9 + sd * 7. + (i + 1.) * .37).g, f) - .5;
    #else
        float fine = nz(u * 1.9 + sd * 7.).g - .5;
    #endif
        fine *= vU.y;
        float w0 = A.a * (1. - f), w1 = C.a * f;
        a = w0 + w1;
        if (a < .004) discard;
        w1 /= a;
        A = mix(A, C, w1); B = mix(B, D, w1);
        if (k > F_FLAME && k < F_DIRT) B.r = mix(B.r, 1., .35 * (1. - sunC.w)); // Gischt hellt sich gegenseitig auf
        a = fade(clamp(a + fine * 3. * a * (1. - a), 0., 1.) * rim(), op);
        c = vC.rgb * (B.r * (1. + fine * .7) * max(vec3(0.), v0 + vL * (A.rgb * 2. - 1.)) + vT * (1. - a));
        if (vS.z > .01) e = glut(vS.z * (k == F_PUFF ? clamp((.54 - B.r) * 3., 0., 1.) : B.g * 1.15 * (1. + fine * .5))); // Qualm glüht in den Falten
      } else if (k == F_FLASH) {
        // Blitz: unregelmäßige Strahlen um einen gleißenden Kern
        float r = sqrt(rr), w = atan(q.y, q.x) / 6.2832, s = nz(vec2(w * 1., sd * 5.)).g * .6 + nz(vec2(w * 3., sd * 9.)).g * .5;
        a = (exp(-rr * 9.) + .8 * exp(-r * mix(11., 3.2, smoothstep(.3, .8, s)))) * smoothstep(1., .55, r) * op;
        e = vC.rgb;
      } else if (k == F_SPARK) {
        float y = q.y * .5 + .5;
        a = pow(max(0., 1. - abs(q.x)), 2.) * smoothstep(0., .9, y) * smoothstep(1., .93, y) * op;
        e = vS.z > .01 ? glut(vS.z) * 1.6 : vC.rgb * (vX.z > .9 ? vec3(1.6) : v0);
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
      // Weiche Übergänge an Boden, Wasser und allem, was im Bild steht: Wie viel vom Ballen liegt vor der Fläche?
      vec3 d = normalize(vW - eye.xyz);
      float g = max(ground(vW.xz), skyC.w), s = (vW.y - g) / max(.25, -d.y), z = vR.x * (k > F_PUFF && k <= F_DIRT ? .16 : sqrt(max(.05, 1. - rr)));
    #if TIER > 1
      if (cfg.y > .5) s = min(s, sceneZ(gl_FragCoord.xy * scr.xy) - viewZ(vW));
    #endif
      a *= smoothstep(0., 1., clamp(.5 + .5 * s / z, 0., 1.));
      a *= smoothstep(.6, 1.6, length(vW - eye.xyz)); // nicht ins Auge
      if (a < .003) discard;
      float l = dot(c, vec3(.3, .55, .15)), v = vX.x;
      c = mix(mix(vec3(l), c, .3) * vec3(.30, .35, .43), c, v);
      c = mix(c, fogC.rgb, vX.y);
      e *= v * (1. - vX.y);
      a *= mix(.4, 1., v);
      o = vec4((c + e) * a, a * (1. - vX.z));
    }
    #endif`;
  const pPart = GL.prog("fx", PV, PF, FORMS), // Vorsicht, teuer: Davon liegen Dutzende übereinander, und der Durchlauf hat vier Abtastpunkte je Bildpunkt
    pDense = GL.prog("fx-dicht", PV, PF, { ...FORMS, DENSE: 1 });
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
    for (let i = 0; i < IS / 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, IS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    fresh = true;
  }
  const onPart = { tA0: 12, tB0: 13, tA1: 14, tB1: 22, uN: null }; // Uniforms, jedes Bild dieselben
  function drawParts(p = pPart) {
    if (!ni || !stack) return;
    const gl = GL.gl;
    gl.bindVertexArray(vao);
    if (fresh) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, I, 0, ni * IS);
      fresh = false;
    }
    GL.bind(12, stack.a[0], "array");
    GL.bind(13, stack.b[0], "array");
    GL.bind(14, stack.a[1], "array");
    GL.bind(22, stack.b[1], "array");
    onPart.uN = stack.n;
    p.use().set(onPart);
    gl.disable(gl.CULL_FACE);
    gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 8, ni);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }

  // ---------- Flächen auf Boden und Wasser ----------
  // Dünne Gitter, die der Vertex-Shader auf Höhenkarte und Wasserspiegel legt. Dieselbe Bauart dient für
  // vergängliche Wirkungen (Ringe, Schaum; Durchlauf blend) und für Bodenspuren (beleuchtet; Durchlauf solid).
  const G = { shock: 0, sheet: 1, foam: 2, front: 3, wake: 4, ripple: 5, shade: 6, sonar: 7, halo: 8, deep: 9, bow: 10, slick: 11 },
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
    f.ex = o.ex ?? (form == G.foam || form == G.front ? r1 : 0); // Schaum: Endgröße, an ihr hängt das Muster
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
      uniform sampler2D tFoam;
      /** Schaumdecke, e = 0 geschlossen … 1 vergangen: Deckkraft und Helligkeit. Was zerfällt, wird dünn und durchsichtig,
          sonst blieben weiße Schnipsel übrig */
      vec2 foam(vec2 p, float e) {
        vec2 w = (texture(tWave, p * .19 + eye.w * .008).rg - .5) * .08, a = texture(tFoam, p * .37 + w).rg;
        float b = texture(tFoam, p * 1.43 - w * 1.6).g;
        float k = clamp(e, 0., 1.);
        return vec2(smoothstep(e, e + .19 + .34 * k * k, a.r + (b - .5) * .24), .60 + .3 * a.g + .38 * b);
      }
      void main() {
        vec2 q = vQ, p = vW.xz;
        float r = length(q), t = vS.w, sd = vX.x, a = 0., add = 0., an = atan(q.y, q.x) / 6.283185;
        int k = int(vS.z + .5);
        float d = skyC.w - ground(p);
        vec3 L = skyC.rgb * 1.05 + sunC.rgb * .62 * max(.25, sun.y), c = vC.rgb;
        float sea = smoothstep(0., .06, d); // über Wasser reißt die Druckwelle Gischt hoch, keinen Staub
        vec3 W = vec3(0.); // weißer Schaum im Licht von Sonne, Himmel und Lampen
        if (k >= G_FOAM && k <= G_WAKE || k == G_BOW) W = lit(vec3(.58, .62, .64), normalize(vec3((texture(tWave, p * .5).rg - .5) * .9, 1.).xzy), vW, .95, 0., 1.);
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
          // Schaumdecke: reißt von außen in Zungen auf, treibt auseinander und zerfällt in Fetzen
          float n = nz(vec2(an * 2. + sd, sd + t * .05)).g - .5, m = nz(vec2(an * 7. + sd, r * .3 + sd - t * .2)).g - .5;
          float f = r * (1. + n * .7) + m * .5 * smoothstep(.1, .8, r);
          vec2 z = foam(q * vX.z * 1.2 + sd * 7., mix(-.1, .92, pow(t, .72)) + smoothstep(.30, .95, f) * mix(.75, .25, t));
          float milk = smoothstep(.95, .2, f) * (1. - t) * (1. - t) * .6; // Luft im Wasser macht es hell
          a = max(z.x * .97, milk) * smoothstep(1., .86, r);
          c = mix(vec3(.20, .42, .45) * L, W * z.y, z.x);
        } else if (k == G_FRONT) {
          // Schaumring: dichte, eingerissene Front, dahinter Fetzen
          float n = nz(vec2(an * 2. + sd, sd)).g - .5, m = nz(vec2(an * 6. + sd, r * .4 + sd - t * .2)).g - .5, f = r + n * .26 + m * .2;
          vec2 z = foam(q * vX.z * 1.4 + sd * 5., min(.02 + .85 * t + abs(f - .76) * mix(4.6, 2.6, t), .52 + .62 * t + smoothstep(.7, .9, f)));
          a = z.x * smoothstep(1., .9, r);
          c = W * z.y;
        } else if (k == G_WAKE) {
          // Kielwasser: hinter dem Heck milchig aufgewühlt, zerfällt zu Fetzen; außen zwei dünne Wellenkämme.
          // Längs weich, und das Muster liegt fest im Wasser: So wachsen die Stücke zu einer Bahn zusammen
          float y = abs(q.y), m = nz(p * .9).g;
          float k = texture(tFoam, p * .16 + .3).r;
          vec2 z = foam(p * 1.15 + 3., min(.02 + .86 * pow(t, .55) + y * .85 - (m - .5) * .5 - (k - .4) * .35, vX.z < 0. ? 9. : .36 + 1.3 * t + abs(y - .84) * 3. - (m - .5) * .5) + smoothstep(.35, 1., abs(q.x)) * .3);
          z.x *= 1. - .9 * smoothstep(.12, .7, t); // die Stücke liegen übereinander, einzeln müssen sie früher verblassen
          float milk = smoothstep(.85, .1, y + (m - .5) * (.7 + .8 * t)) * (1. - t) * (1. - t) * (.16 + .7 * k) * smoothstep(1., .3, abs(q.x));
          a = max(milk, z.x * .95) * smoothstep(1., .92, y);
          c = mix(vec3(.20, .42, .45) * L, W * z.y, z.x);
        } else if (k == G_BOW) {
          // Bugwelle: zwei Kämme laufen schräg vom Steven weg, am Rumpf quirlt es, hinter dem Heck kocht das Schraubenwasser
          // x, y in Schiffsgrößen: Steven bei 0, Heck bei 1,74
          float x = .87 - (q.x * 2.1 - .9), y = abs(q.y) * 1.26, m = nz(p * 1.1).g - .5, w = y - x * .345 - m * .12 * smoothstep(0., 1., x);
          float e = .02 + .19 * x + abs(w) * mix(9., 3.2, min(x * .7, 1.)) * (w > 0. ? 2.2 : 1.); // Kamm: außen scharf, innen ausgerissen
          e = min(e, .46 + .1 * x + smoothstep(-.02, .06, w) * 2. + smoothstep(.1, .5, -w) * .25);
          vec2 z = foam(p * 1.6, mix(1.1, e, vX.z) + smoothstep(2., 3., x) * .5 + step(x, -.03) * 2.);
          a = max(z.x, .30 * vX.z * smoothstep(.0, -.14, w) * smoothstep(1.7, .3, x) * step(0., x)) * smoothstep(1., .9, max(abs(q.y), abs(q.x)));
          c = mix(vec3(.20, .42, .45) * L, W * z.y, z.x);
        } else if (k == G_SLICK) {
          // Druckschlag unter der Fläche: glatter dunkler Kreis
          a = smoothstep(1., .72, r) * .62;
          c = mix(vec3(.008, .030, .040), vec3(.12, .24, .27), ringAt(r, .84, .10) * .5) * L;
        } else if (k == G_RIPPLE) {
          // Wellenringe: helle und dunkle Flanken
          float m = nz(p * .30 + sd).g, w = (r + (m - .5) * .10 - t * .15) * 36. / (1. + t);
          float h = cos(w) * smoothstep(1., .72, r) * smoothstep(t * .8 - .25, t * .8 + .1, r);
          vec2 u = vec2(q.x * cos(vR) - q.y * sin(vR), q.x * sin(vR) + q.y * cos(vR)) / max(r, .01);
          float s = .5 + .5 * dot(u, normalize(sun.xz + .001)); // zur Sonne hin glänzen die Kämme
          c = h > 0. ? L * 1.05 : vec3(.01, .035, .05) * L;
          a = abs(h) * (h > 0. ? mix(.05, .32, s * s) : mix(.34, .16, s)) * (.35 + .9 * smoothstep(.3, .7, m));
        } else if (k == G_SHADE) {
          a = exp(-r * r * 3.2) * smoothstep(1., .6, r) * sun.w;
          c = vec3(0.);
        } else if (k == G_SONAR) {
          a = ringAt(r, .93, .022) + .55 * ringAt(r, .74, .02) + .3 * ringAt(r, .55, .02) + .07 * smoothstep(.3, .95, r) * step(r, .95);
          c *= L; add = .5;
        } else if (k == G_DEEP) {
          // Licht aus der Tiefe, von den Wellen verzogen
          vec2 w = (texture(tWave, p * .23 + eye.w * .03).rg - .5) * .5;
          float n = nz(p * .31 + w).g * .8 + nz(p * .13 - w).r * .5;
          a = exp(-r * r * 3.4) * smoothstep(1., .55, r + (n - .6) * .3) * (.45 + .9 * smoothstep(.35, .95, n));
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
      /** Trichter: Höhe über dem Boden in Halbmessern, innen steil hinab, rundum ein Wall; w verbeult den Umriss */
      float pit(vec2 q, float w) {
        float r = length(q) * (1. + w), a = (r - .60) / .14;
        return .12 * exp(-a * a) - .25 * (1. - smoothstep(.0, .54, r));
      }
      /** Glut: einzelne Brocken auf verbranntem Grund, am Anfang hell, nach einer Viertelminute kalt */
      vec3 ember(vec2 p, float w, float sd) {
        float k = nz(p * 2.6 + sd).g * .6 + nz(p * 6.3 - sd).g * .6, x = smoothstep(.68, 1., k + .24 * (.45 - w));
        return vec3(6., 1.1, .12) * x * x * exp(-vX.w * .28) * smoothstep(.62, .25, w) * (.75 + .25 * sin(eye.w * 7. + k * 40.));
      }
      void main() {
        vec2 q = vQ, p = vW.xz;
        float r = length(q), sd = vX.x, a = 0., an = atan(q.y, q.x) / 6.283185, ro = .95;
        int k = int(vS.z + .5);
        if (k != K_TRACK && r > 1.) discard;
        // Neigung des Bodens aus der Höhenkarte
        float h = .06, gx = ground(p + vec2(h, 0.)) - ground(p - vec2(h, 0.)), gz = ground(p + vec2(0., h)) - ground(p - vec2(0., h));
        vec3 n = normalize(vec3(-gx, 2. * h, -gz)), c = vC.rgb, e = vec3(0.);
        float n1 = nz(p * .8 + sd * 3.).g, n2 = nz(p * 2.3 + sd).g, ao = 1.;
        if (k == K_CRATER) {
          float w = (nz(p * .42 + sd).g - .5) * .5 + (nz(p * 1.3 + sd).g - .5) * .16, C = cos(vR), S = sin(vR);
    #if TIER > 0
          // Blick in die Tiefe: am Sehstrahl entlang bis zur Wand oder zum Grund
          vec3 v = vW - eye.xyz;
          v /= max(.2 * length(v), -v.y);
          vec2 s = vec2(v.x * C + v.z * S, v.z * C - v.x * S);
          float t = 0.;
          for (int i = 0; i < 9; i++) { float d = -pit(q + s * t, w) - t; if (d < .004) break; t += min(.05, d * .7); }
          q += s * t; p += v.xz * t * vS.x;
          n1 = nz(p * .8 + sd * 3.).g; n2 = nz(p * 2.3 + sd).g;
    #endif
          vec2 d = vec2(.03, 0.), g = vec2(pit(q + d, w) - pit(q - d, w), pit(q + d.yx, w) - pit(q - d.yx, w)) / .06;
          float H = pit(q, w), R = length(q) * (1. + w);
          n = normalize(n + vec3(g.y * S - g.x * C, 0., -g.x * S - g.y * C));
          // Frische Erde: innen feucht und dunkel, am Wall krümelig; in der Mitte verbrannt
          c *= vec3(1., .92, .84) * mix(.24, .46, smoothstep(.36, .66, R)) * (.6 + .8 * n2);
    #if TIER > 0
          Mat m = mat(M_SOIL, p * 2.3 + sd);
          c *= mix(vec3(dot(m.c, vec3(.33))), m.c, .6) * 1.1; ao = m.ao; n = normalize(n - vec3(m.n.x, 0., m.n.y) * .7);
    #endif
          ao *= mix(.45, 1., smoothstep(-.34, .02, H));
          c = mix(c, vec3(.012, .010, .009), .9 * smoothstep(.52, .05, R + (n1 - .5) * .3));
          // Auswurf: Strahlen und Klumpen, nach außen immer dünner
          float ray = nz(vec2(an * 3. + sd, sd)).g * .6 + nz(vec2(an * 11. + sd, .3)).g * .5;
          a = max(smoothstep(.74, .62, R), smoothstep(.30, .55, n1 * .55 + n2 * .5 + (ray - .5) * .9 + .75 * (.78 - r)) * smoothstep(1., .8, r));
          e = ember(p, R, sd);
        } else if (k == K_SCORCH || k == K_WRECK) {
          // Ruß: innen satt, nach außen in Schleiern auslaufend, ein paar weiche Zungen
          float ray = nz(vec2(an + sd, sd + r * .05)).g, bl = nz(p * .30 + sd).g;
          float w = r * 1.05 + (bl - .5) * .45 + (n1 - .5) * .26 - (ray - .42) * .42 * smoothstep(.12, .6, r);
          a = pow(smoothstep(.95, .02, w), 1.25) * (.72 + .5 * n2) * smoothstep(1., .72, r);
          c = mix(vec3(.075, .062, .050), vec3(.016, .015, .014), smoothstep(.62, .18, w));
          e = ember(p, w * 1.1, sd) * .6;
        } else {
          // Kettenspur: zwei Bahnen mit Stollen
          float y = abs(abs(q.y) - .68), b = smoothstep(.26, .20, y), g = abs(fract(q.x * vX.z) - .5) * 2.;
          a = b * (.45 + .4 * smoothstep(.35, .65, g)) * smoothstep(1., .8, abs(q.x)) * (.55 + .7 * n1);
          n = normalize(n + vec3((g - .5) * .5, 0., 0.));
        }
        a = clamp(a * vC.a, 0., 1.);
        if (a < .01) discard;
        c *= 1. - .3 * gndC.w;
        c = mix(c, vec3(.8, .85, .9), wea.x * (k == K_CRATER ? .12 : .4));
        c = lit(c, n, vW, mix(ro, .5, gndC.w), 0., ao) + e;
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
    if (p == pFlat) GL.bind(12, lace);
    p.use().set({ tFoam: 12 });
    gl.disable(gl.CULL_FACE);
    gl.drawElementsInstanced(gl.TRIANGLES, rough ? 24 : fn, gl.UNSIGNED_SHORT, rough ? fn * 2 : 0, n);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }

  // ---------- Körper: Trümmer, Hülsen, Geschosse ----------
  // Vorn ist +x, wie bei den Einheiten.
  const fins = (s, x, l, r) => s.box(x, -r, 0, l, 2 * r, 0.005).box(x, -0.0025, 0, l, 0.005, 2 * r);
  /** Risskante: glüht nach dem Knall und erkaltet rostbraun, siehe stock(). */
  const torn = (s) => s.col("#7a4420", "glow");
  /** Blech der Dicke d mit dem Umriss l (x, z), up(x, z) = Wölbung: oben Lack oder Stahl, unten Grundierung, rundum Risskante. */
  const shard = (s, l, d, up, ...top) => {
    const n = l.length,
      m = [0, 1].map((i) => l.reduce((a, p) => a + p[i] / n, 0)),
      P = ([x, z], e) => [x, up(x, z) + e * d, z];
    l.forEach((p, i) => {
      const q = l[(i + 1) % n];
      s.col(...top).tri(P(m, 0.5), P(p, 0.5), P(q, 0.5), [0, 1, 0]);
      s.col("#4a3226", "rust").tri(P(m, -0.5), P(p, -0.5), P(q, -0.5), [0, -1, 0]);
      torn(s).plate([P(p, -0.5), P(q, -0.5), P(q, 0.5), P(p, 0.5)], [p[0] + q[0] - 2 * m[0], 0, p[1] + q[1] - 2 * m[1]]);
    });
    return s;
  };
  const BODY = {
    /** Panzerplatte */
    plate: (s) => shard(s, [[-0.085, -0.02], [-0.045, -0.06], [0.02, -0.043], [0.05, -0.06], [0.085, -0.008], [0.055, 0.045], [0.002, 0.034], [-0.04, 0.058]], 0.02, (x, z) => 1.8 * x * x - 1.2 * x * z, "#8a857a", "metal"),
    /** Zerknülltes dünnes Blech */
    panel: (s) => shard(s, [[-0.12, -0.045], [-0.03, -0.075], [0.03, -0.05], [0.1, -0.06], [0.12, 0.025], [0.03, 0.07], [-0.02, 0.045], [-0.1, 0.055]], 0.007, (x, z) => 0.022 * Math.sin(x * 31 + 1) + 4 * z * z, "#6f7566"),
    rod(s) {
      s.col("#77716a", "metal").tube([[-0.1, 0, 0], [-0.02, 0.004, 0.008], [0.05, 0.03, 0.004], [0.09, 0.075, -0.01]], 0.0105, 7);
      torn(s).cyl(-0.106, 0, 0, 0.012, 0.012, 7, { ax: "x" }).ball(0.09, 0.075, -0.01, 0.0125, 6);
    },
    /** Winkelträger */
    beam(s) {
      s.col("#8a857a", "metal").box(0, 0, 0, 0.2, 0.009, 0.04).box(0, 0.009, -0.0155, 0.2, 0.032, 0.009);
      torn(s).box(-0.102, -0.001, 0, 0.007, 0.011, 0.042).box(0.102, -0.001, -0.004, 0.007, 0.03, 0.03);
    },
    /** Brocken vom Motor */
    lump(s) {
      s.col("#6b665e", "metal").box(-0.005, -0.035, 0, 0.085, 0.055, 0.062, { bev: 0.008, top: [0.85, 0.8] }).col("#4d4842", "metal").cyl(0.035, -0.01, 0, 0.02, 0.035, 9, { ax: "x", bev: 0.004 });
      for (const x of [-0.03, 0, 0.026]) s.cyl(x, 0.015, 0.004, 0.0105, 0.024, 7);
      torn(s).box(-0.047, -0.026, 0.006, 0.012, 0.034, 0.04).box(0.004, -0.02, 0.029, 0.04, 0.016, 0.01);
    },
    /** Lukendeckel mit Scharnier und Griff */
    hatch(s) {
      s.col("#8a857a", "metal").cyl(0, -0.009, 0, 0.066, 0.018, 16, { bev: 0.005 }).col("#4d4842", "metal").cyl(0, 0.007, 0, 0.044, 0.006, 14).box(0, 0.012, 0, 0.05, 0.009, 0.011).box(-0.07, -0.007, 0, 0.026, 0.016, 0.05);
      torn(s).box(-0.086, -0.005, 0, 0.007, 0.012, 0.044);
    },
    /** Laufrolle */
    wheel(s) {
      s.col("#242321", "dark").cyl(0, 0, -0.019, 0.06, 0.038, 16, { ax: "z", bev: 0.007 }).col("#7c776d", "metal").cyl(0, 0, -0.0205, 0.041, 0.041, 14, { ax: "z" }).col("#4d4842", "metal").cyl(0, 0, -0.026, 0.014, 0.052, 8, { ax: "z" }).col("#171513", "dark");
      for (let i = 0; i < 5; i++) s.cyl(Math.cos(i * 1.2566) * 0.027, Math.sin(i * 1.2566) * 0.027, -0.0213, 0.0065, 0.0426, 6, { ax: "z" });
    },
    /** Stück Kette */
    link(s) {
      for (let i = 0; i < 5; i++)
        s.push().move((i - 2) * 0.034, 0.011 * (i - 2) ** 2, 0).turn("z", (i - 2) * 0.62).col("#4b463f", "metal").box(0, -0.006, 0, 0.03, 0.012, 0.075, { bev: 0.003 }).col("#8a857a", "metal").box(0, -0.012, 0, 0.008, 0.007, 0.07).box(0, 0.005, 0, 0.012, 0.014, 0.012).pop();
      torn(s).box(-0.078, 0.034, 0, 0.012, 0.012, 0.03);
    },
    clod: (s) => s.col("#4a3626").jitter(0.12).ball(0, 0, 0, 0.045, 8, { rough: 0.55, sy: 0.75 }),
    stone: (s) => s.col("#77716a").jitter(0.06).ball(0, 0, 0, 0.045, 7, { rough: 0.45, sy: 0.75 }),
    plank: (s) => s.col("#8a6a45", "wood").box(0, -0.007, 0, 0.15, 0.014, 0.034).box(0.085, -0.005, 0.006, 0.05, 0.01, 0.014).box(-0.08, -0.004, -0.007, 0.04, 0.008, 0.012),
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
  /** Wirft einen Körper. o: { life, s: Größe, g, drag, spin, hot: Ruß und Glut 0..1, col, trail: Stil der Fahne, loose: flattert, wait } */
  function toss(k, x, y, z, vx, vy, vz, o = {}) {
    if (bodies.length >= 160) bodies.shift();
    const a = V3.norm([pm(1), pm(1), pm(1)]);
    bodies.push({ k, x, y, z, vx, vy, vz, lx: x, ly: y, lz: z, a, w: rnd() * 6, sp: rr(4, 14) * (o.spin ?? 1), s: o.s || 1, g: o.g ?? 8, drag: o.drag || 0, t: -(o.wait || 0), life: o.life || rr(2.6, 4.4), trail: o.trail, hot: o.hot || 0, col: o.col, loose: o.loose, n: 0 });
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
      if (b.trail && b.t < 1.1) {
        // Fahne: ein Band aus Stücken, die sich halb überdecken; vorn sitzt die Glut
        const x = b.x - b.lx,
          y = b.y - b.ly,
          z = b.z - b.lz,
          h = Math.exp(-2.2 * b.t);
        part(st.schein, b.x, b.y, b.z, 0, 0, 0, NU, 0.11 * b.s, 0.11 * b.s, 0, 1, [4 * h, 1.5 * h, 0.35 * h]);
        if (x * x + y * y + z * z > 0.03) {
          strip(b.trail, b.lx - x * 0.5 + pm(0.02), b.ly - y * 0.5 + pm(0.02), b.lz - z * 0.5 + pm(0.02), x * 2, y * 2, z * 2, rr(0.6, 1.4), 0.045 * b.s, 0, 1 - 0.75 * b.t, undefined, rr(0.09, 0.19) * b.s);
          b.lx = b.x;
          b.ly = b.y;
          b.lz = b.z;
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
        // Beim zweiten Aufschlag kippt es auf die flache Seite
        if (++b.n == 2) {
          b.a = V3.norm([pm(0.12), 1, pm(0.12)]);
          b.w = rnd() * 6;
        }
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
  const PUT = { alpha: 1, hurt: 0, ph: 0, glow: 0 }; // Zustand eines Körpers, jedes Mal dasselbe Objekt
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
      PUT.alpha = Math.min(1, (b.life - b.t) * 2.5);
      PUT.hurt = 0.6 * b.hot;
      PUT.ph = b.a[0];
      PUT.glow = 13 * b.hot * Math.exp(-1.2 * b.t) - 1.5; // Risskanten: der Werkstoff glow strahlt mit 3 + 2 · glow
      kit(b.k).put(m, b.col, PUT);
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
  let waves = []; // laufende Druckwellen
  /** Druckwelle, die in T Sekunden bis R läuft und das Bild verzerrt; k = Stärke. */
  const press = (x, y, z, R, T, k) => waves.length < 8 && waves.push({ x, y, z, R, T, k, t: now - clock });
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
  const dim = () => 0.8 + (sky.night || 0);
  function shine() {
    for (const w of waves) if (w.t >= 0) Post.shock(w.x, w.y, w.z, w.R * (w.t / w.T) ** 0.7, w.k * (1 - w.t / w.T));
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
  // drag g turb wind spin Bewegung · tilt höchste Neigung zu Beginn, sonst beliebig gedreht · in, out Ein- und Ausblenden
  // ph Ausschnitt der Bildfolge · len, up Streckung · hit Boden · add leuchtend · pr Rang
  const NASS = [0.74, 0.83, 0.88],
    RUSS = [0.1, 0.09, 0.082];
  const st = {
    blitz: { f: F.flash, col: [24, 16, 8.5], add: 1, in: 0, out: 0.8, pr: 3, push: 1.2, grow: 0.4 },
    // Aus dem Bildstapel: Wachsen, Abkühlen und Zerfallen stecken schon in der Folge
    feuer: { f: F.ball, col: [0.085, 0.074, 0.065], var: 0.2, heat: 1, tilt: 0.6, grow: 0.5, drag: 3, g: -0.3, spin: 0.12, in: 0, out: 0.18, wind: 0.5, pr: 2.6 },
    rohr: { f: F.ball, col: [0.3, 0.27, 0.23], var: 0.1, a: 0.9, heat: 1.1, cool: 0.6, in: 0, out: 0.75, pr: 2.8, ph: [0.03, 0.4] },
    russ: { f: F.puff, col: RUSS, var: 0.25, a: 0.93, grow: 0.62, drag: 1.5, g: -0.32, turb: 0.35, spin: 0.22, in: 0.09, out: 0.6, wind: 1, pr: 2, ph: [0, 0.8] },
    rauch: { f: F.puff, col: [0.2, 0.178, 0.156], var: 0.16, a: 0.86, grow: 0.45, drag: 2.4, g: -0.3, turb: 0.5, spin: 0.35, in: 0.12, out: 0.65, wind: 0.9, pr: 1.8, ph: [0.05, 0.85], soft: 0.3 },
    qualm: { f: F.puff, col: [0.15, 0.137, 0.125], var: 0.14, a: 0.72, grow: 0.6, drag: 0.8, g: -0.1, turb: 0.3, spin: 0.35, in: 0.12, out: 0.75, wind: 1, pr: 1, ph: [0.05, 0.8], soft: 0.5 },
    // Schornstein: Stücke eines Bands, die mit dem Wind ziehen; zusammen ein heller Faden, der oben breit wird und vergeht
    hauch: { f: F.puff, col: [0.86, 0.86, 0.87], var: 0.03, a: 0.36, drag: 0.3, turb: 0.12, len: 0.55, in: 0.08, out: 0.92, wind: 0.6, pr: 0.5, ph: [0.15, 0.55], soft: 12.4 },
    faden: { f: F.puff, col: [0.7, 0.68, 0.65], var: 0.06, a: 0.42, grow: 0.6, in: 0.02, out: 0.95, pr: 0.9, ph: [0.2, 0.9], soft: 1.4 },
    faser: { f: F.puff, col: [0.115, 0.106, 0.096], var: 0.12, a: 0.68, grow: 0.5, in: 0.02, out: 0.95, pr: 0.9, ph: [0.15, 0.85], soft: 0.3 },
    fahne: { f: F.puff, col: [0.13, 0.12, 0.108], var: 0.2, a: 0.7, grow: 0.6, drag: 2, g: -0.1, turb: 0.5, spin: 0.4, in: 0.05, out: 0.8, wind: 0.8, pr: 0.8, ph: [0.1, 0.8], soft: 0.8 },
    band: { f: F.spark, col: [0.6, 0.585, 0.56], a: 0.4, grow: 0.7, in: 0.02, out: 0.95, pr: 0.8, push: 0 },
    schweif: { f: F.puff, col: [0.62, 0.6, 0.57], var: 0.12, a: 0.7, grow: 0.45, drag: 3, g: -0.05, turb: 0.45, spin: 0.5, in: 0.02, out: 0.85, wind: 0.7, pr: 1.2, ph: [0, 0.8], soft: 0.6 },
    pulver: { f: F.puff, col: [0.46, 0.43, 0.39], var: 0.08, a: 0.52, grow: 0.4, drag: 6, g: -0.15, turb: 0.8, spin: 0.6, in: 0.03, out: 0.9, wind: 0.8, pr: 1.2, ph: [0.05, 0.75], soft: 1.2 },
    staub: { f: F.puff, col: [0.3, 0.235, 0.165], var: 0.12, a: 0.62, grow: 0.42, drag: 4, g: -0.05, turb: 0.5, spin: 0.4, in: 0.06, out: 0.85, wind: 0.7, pr: 1, ph: [0.1, 0.85], soft: 0.8 },
    // Staub, der am Boden entlangläuft: flache Schwaden statt Kugeln, schnell vergangen
    schwade: { f: F.puff, col: [0.3, 0.235, 0.165], var: 0.1, a: 0.5, grow: 0.42, drag: 4, g: 0, turb: 0.3, in: 0.05, out: 0.9, wind: 0.7, pr: 1, ph: [0.1, 0.8], soft: 21 },
    // Staubfahne hinter Ketten und Rädern: dünn und weich
    fahrt: { f: F.puff, col: [0.34, 0.28, 0.2], var: 0.08, a: 0.56, grow: 0.5, drag: 2.2, g: -0.05, turb: 0.3, in: 0.08, out: 0.85, wind: 0.8, pr: 0.9, ph: [0.1, 0.75], soft: 21.2 },
    erde: { f: F.dirt, col: [0.11, 0.08, 0.052], var: 0.12, in: 0, out: 0.2, pr: 2.2, wind: -1, push: 0.3 },
    funke: { f: F.spark, heat: 1, cool: 1.4, add: 1, len: 0.045, g: 6.5, drag: 1.1, hit: 1, in: 0, out: 0.35, pr: 1, push: 1, col: [1, 1, 1] },
    asche: { f: F.glow, heat: 0, col: [6, 2.2, 0.4], add: 1, g: -0.5, drag: 0.8, turb: 2.4, wind: 0.8, in: 0, out: 0.6, pr: 0.5 },
    spur: { f: F.spark, heat: 0.95, add: 1, in: 0, out: 0, pr: 2.5, push: 1, col: [1, 1, 1] },
    stich: { f: F.jet, heat: 1.08, cool: 3, add: 0.6, in: 0, out: 0.35, pr: 3, push: 0.6, col: [1, 1, 1] },
    duese: { f: F.spark, heat: 1, add: 0.9, in: 0, out: 0, pr: 3, push: 0.5, col: [1, 1, 1] },
    flamme: { f: F.flame, heat: 0.95, col: [0.1, 0.09, 0.08], add: 0.35, in: 0.3, out: 0.4, pr: 1.6, push: 0.4, wind: -1 },
    tropf: { f: F.spark, col: [0.6, 0.68, 0.72], len: 0.024, g: 7, drag: 0.6, hit: 3, in: 0, out: 0.3, pr: 0.6, push: 1 },
    guss: { f: F.gush, col: NASS, var: 0.04, in: 0, out: 0.22, pr: 2.4, wind: -1, push: 0.3 },
    krone: { f: F.crown, col: NASS, var: 0.05, in: 0, out: 0.35, pr: 2, wind: -1, push: 0.3 },
    gischt: { f: F.puff, col: NASS, var: 0.06, a: 0.85, grow: 0.5, drag: 1.6, g: 3.5, spin: 0.8, in: 0, out: 0.8, pr: 1.6, ph: [0.35, 0.95] },

    schleier: { f: F.puff, col: NASS, var: 0.05, a: 0.4, grow: 0.7, drag: 0.7, g: 4, len: 0.16, in: 0.25, out: 0.7, wind: 0.5, pr: 1.2, ph: [0.4, 1] },
    dunst: { f: F.puff, col: NASS, var: 0.05, a: 0.26, grow: 0.5, drag: 2.2, g: 0.12, turb: 0.5, spin: 0.35, in: 0.12, out: 0.85, wind: 0.8, pr: 1, ph: [0.3, 0.9], soft: 1.4 },
    dampf: { f: F.puff, col: [0.78, 0.79, 0.8], var: 0.05, a: 0.36, grow: 0.6, drag: 0.8, g: -0.12, turb: 0.28, spin: 0.35, in: 0.1, out: 0.9, wind: 1, pr: 0.9, ph: [0.15, 0.8], soft: 1.8 },
    strahl: { f: F.beam, add: 1, in: 0, out: 0.85, pr: 3, push: 0, col: [8, 10, 16] },
    saeule: { f: F.shaft, add: 1, in: 0.05, out: 0.6, pr: 2, push: 0.2, col: [1, 1, 1] },
    glanz: { f: F.glint, add: 1, in: 0.2, out: 0.6, pr: 1.5, push: 1, rot: 0, col: [4, 3, 1.4] },
    kreuz: { f: F.plus, add: 0.55, in: 0.15, out: 0.4, pr: 1.5, push: 1, rot: 0, g: -0.1, drag: 1, col: [1, 2.4, 1.4] },
    schein: { f: F.glow, add: 1, in: 0, out: 0.8, pr: 1.5, push: 1, col: [3, 1.6, 0.6] },
    mote: { f: F.glow, add: 1, in: 0.15, out: 0.5, g: -0.35, drag: 0.7, turb: 1.2, pr: 0.9, col: [2, 2, 2] },
    kegel: { f: F.ray, add: 1, in: 0, out: 0, pr: 3, push: 0, col: [1.5, 1.2, 0.72] },
    welle: { f: F.ring, add: 0.5, in: 0, out: 0.9, grow: 0.5, pr: 1.5, push: 0.5, col: [1.6, 1.4, 1.1] },
  };
  st.glimm = { ...st.russ, heat: 0.9, cool: 1.3 }; // erster Rauch über dem Feuer: In den Falten glüht es nach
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
  /** Stehender Streifen von (x, y, z) entlang v: Stichflamme, Blitz, Lichtsäule, Stück einer Rauchfahne. r = halbe Breite, bis r1. */
  function strip(s, x, y, z, vx, vy, vz, life, r, wait = 0, k = 1, col, r1 = r) {
    const o = part(s, x, y, z, vx, vy, vz, life, r, r1, wait, k, col);
    if (o < 0) return;
    P[o] = x + vx;
    P[o + 1] = y + vy;
    P[o + 2] = z + vz;
    P[o + 15] = -1;
    P[o + 26] = 1;
    if (s.f == F.puff) P[o + 37] += 10;
  }
  /** Leuchtspur von a nach b in T Sekunden, len = Länge des Strichs. */
  function tracer(a, b, T, len, r, k = 1) {
    const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]].map((x) => x / T),
      o = part(st.spur, ...a, ...v, T, r, r, 0, k);
    if (o >= 0) P[o + 26] = len / (Math.hypot(...v) || 1);
  }
  /** Feuerball, dessen Fuß bei (x, y, z) liegt, r = halbe Bildkante (sichtbar werden etwa zwei Drittel); d, v: fliegt dorthin. */
  function fire(x, y, z, r, life, d, v = 0, wait = 0, k = 1) {
    const p = part(st.feuer, x, y + 0.42 * r, z, d ? d[0] * v : 0, d ? d[1] * v : 0, d ? d[2] * v : 0, life, r * 0.92, r * 1.12, wait, k);
    if (d) side(p, ...d);
  }
  /** Flamme mit dem Fuß bei (x, y, z), r = halbe Höhe. Sie beginnt irgendwo in der Schleife; große lodern langsamer. */
  function burn(x, y, z, r, life, wait = 0, k = 1) {
    const p = part(st.flamme, x, y, z, 0, 0, 0, life, r, r * 1.05, wait, k);
    if (p < 0) return;
    P[p + 35] = rnd();
    P[p + 36] = P[p + 35] + (life * 0.62) / Math.sqrt(r + 0.05);
  }
  /** Fontäne aus dem Stapel, r = halbe Höhe: st.guss, st.krone, st.erde. Mehrere Fassungen übereinander wirken wie eine. */
  function spout(s, n, x, y, z, r, life, off = 0, wait = 0, col, k = 1) {
    for (let i = 0; i < n; i++) {
      const f = 1 - (0.42 * i) / n;
      part(s, x + pm(off), y, z + pm(off), 0, 0, 0, life * f * rr(0.92, 1.08), r * f * 0.94, r * f * 1.06, wait + i * 0.025, k, col);
    }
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
  const SHARDS = ["plate", "panel", "rod", "lump", "beam"], // Blech und Eisen
    PARTS = ["wheel", "link", "hatch"], // was man wiedererkennt, wenn ein Fahrzeug zerreißt
    SOIL = ["clod", "clod", "stone"];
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
      air = on == "air",
      earth = o.dirt ?? 1,
      soot = o.soot ?? 1;
    // Blitz: zwei Bilder lang gleißend, dann nur noch das Feuer
    part(st.blitz, x, y + 0.3 * s, z, 0, 0, 0, 0.07, 0.75 * s, 1.4 * s);
    part(st.schein, x, y + 0.3 * s, z, 0, 0, 0, 0.2, 1.5 * s, 1 * s, 0, 1, [1.1, 0.48, 0.15]);
    light(x, y + 0.5 * s, z, 3.6 * s + 0.8, [10, 5.4, 2.1], 0.1);
    light(x, y + 0.7 * s, z, 2.8 * s + 0.5, [4.8, 1.6, 0.4], 2.1 * q + 0.3); // glüht noch im Rauch, wenn der Ball schon dunkel ist
    press(x, y + 0.15 * s, z, 3.6 * s, 0.2 + 0.16 * q, 0.5 + 0.5 * s);
    // Feuer: ein großer Ball, aus dem kleinere seitlich ausbrechen
    fire(x, y, z, 0.95 * s, 1.35 * q + 0.2);
    for (let i = many(5); i-- > 0; ) {
      const d = dome(air ? -0.9 : 0.05),
        k = rr(0.12, 0.38) * s;
      fire(x + d[0] * k, y + (air ? d[1] : 0.5 * d[1]) * k, z + d[2] * k, rr(0.42, 0.72) * s, rr(0.8, 1.25) * q + 0.1, d, rr(0.5, 1.9) * s, rr(0, 0.07));
    }
    // Rauch: quillt aus dem Feuer, steigt und zerfasert im Wind
    cloud(st.glimm, 7 * soot, x, y + 0.4 * s, z, { up: air ? -0.8 : 0.1, off: [0.05 * s, 0.36 * s], v: [0.2, 0.7 * s], lift: [0.3 * q, 0.9 * q], life: [2 * q + 0.5, 3.6 * q + 0.7], r0: 0.28 * s, r: [0.6 * s, 1 * s], wait: [0.22 * q, 1.15 * q] });
    cloud(st.rauch, 5 * soot, x, y + 0.25 * s, z, { up: air ? -0.8 : 0.05, off: [0.2 * s, 0.4 * s], v: [0.6 * s, 1.6 * s], lift: [0.1, 0.5 * q], life: [1.5, 2.6 * q + 0.5], r0: 0.2 * s, r: [0.45 * s, 0.78 * s], wait: [0.1, 0.35] });
    // Funken: ein schneller Regen und einige große Brocken Glut
    cloud(st.funke, 26, x, y + 0.2 * s, z, { up: air ? -1 : 0.05, v: [2.5 * q, 9 * q], life: [0.25, 0.9], r0: [0.007 * s, 0.014 * s], r: 0.004 * s, k: [0.75, 1.1] });
    cloud(st.asche, 8 * soot, x, y + 0.4 * s, z, { up: 0, off: [0.1 * s, 0.5 * s], v: [0.4, 1.6 * q], lift: [0.4, 1.2], life: [0.9, 2.4], r0: 0.011 * q, r: 0.004, wait: [0.1, 0.5] });
    const n = o.shards ?? 10;
    scatter(SHARDS, 0.6 * n, x, y, z, 4.2 * q, { s, hot: 1 });
    if (dry) {
      if (n > 7) scatter(PARTS, 0.3 * n, x, y, z, 3.6 * q, { s, hot: 0.7 });
      scatter(SOIL, 0.7 * n, x, y, z, 3.8 * q, { s: 0.8 * s });
    }
    scatter(SHARDS, n / 4, x, y, z, 4.7 * q, { s, hot: 1, trail: st.faser });
    quake(x, z, o.shake ?? 0.42 * s);
    if (air) return;
    const g = top(x, z);
    lay(G.shade, x - sky.sun[0] * 0.5 * s, z - sky.sun[2] * 0.5 * s, 0.4 * s, 1.2 * s, 2.2, { a: 0.5, grow: 0.4, in: 0.1, y: 0.03 });
    if (!dry) {
      spout(st.krone, 2, x, g, z, 0.75 * s, 0.75 * q + 0.1, 0.2 * s);
      cloud(st.tropf, 14, x, g + 0.1, z, { up: 0.3, v: [2 * q, 5 * q], life: [0.5, 1], r0: 0.009 * s, r: 0.006 * s });
      lay(G.front, x, z, 0.3 * s, 1.5 * s, 1.7, { on: 2, a: 0.8, grow: 0.45, out: 0.7 });
      lay(G.ripple, x, z, 0.3 * s, 2.3 * s, 2, { on: 2, a: 0.6, grow: 0.7 });
      return;
    }
    // Erde: eine dunkle Garbe schießt auf und fällt zurück, Staub läuft flach nach außen
    const c = dirt(),
      near = y - g < 0.5 * s + 0.25;
    if (near && earth) {
      spout(st.erde, earth > 0.5 ? 2 : 1, x, g, z, 1.15 * s, 1.15 * q + 0.15, 0.16 * s, 0, c.map((v) => v * 0.5));
      cloud(st.schwade, 10 * earth, x, g + 0.1 * s, z, { flat: 1, off: 0.2 * s, v: [0.8 * s, 4.8 * s], lift: [0.02, 0.2], life: [1, 2.1], r0: 0.18 * s, r: [0.45 * s, 0.85 * s], wait: [0, 0.06], col: dusty() });
    }
    lay(G.shock, x, z, 0.3 * s, 2.3 * s, 0.3, { col: c.map((v) => v * 2.2), a: 0.5, grow: 0.6, out: 0.95 });
    lay(G.sheet, x, z, 0.25 * s, 1.5 * s, 1.3, { col: c.map((v) => v * 1.4), a: 0.7, grow: 0.35, on: 1 });
    if (o.mark !== 0 && near) {
      mark("scorch", x, z, { size: s * 1.25 });
      if (s > 0.45) mark("crater", x, z, { size: s * 0.95 });
      // Was am Rand noch brennt
      if (s > 0.7) for (let i = 0; i < 3; i++) burn(x + pm(0.45) * s, g - 0.02, z + pm(0.45) * s, rr(0.16, 0.3) * s, rr(0.9, 1.7) * q, rr(0.45, 0.8) * q);
    }
  }
  /** Rauchsäule, die T Sekunden lang nachquillt: wenige große Ballen, die sich im Wind neigen. */
  function plume(x, y, z, s, T, style = st.russ) {
    const n = many(T * 4.5);
    for (let i = 0; i < n; i++)
      after(0.15 + (i / n) * T, () => part(style, x + pm(0.14) * s, y + 0.15 * s, z + pm(0.14) * s, pm(0.12), rr(1.1, 1.7) * Math.sqrt(s) * (1 - 0.35 * (i / n)), pm(0.12), rr(2.6, 4), 0.2 * s, rr(0.65, 1.05) * s));
  }
  /** Große Sprengung: Haupt- und Nebenexplosionen, brennende Brocken mit Fahnen, stehende Rauchsäule. */
  function big(x, y, z, s) {
    const on = where(x, y, z);
    if (on == "water") return fount(x, z, 1.6 * s, { hot: 1 });
    boom(x, y, z, 1.4 * s, { on, shards: 12, soot: 0.8, shake: 0.62 * s });
    for (let i = 0; i < 3; i++)
      after(0.13 + 0.15 * i, () => {
        const a = rnd() * 6.283,
          d = rr(0.3, 0.6) * s;
        boom(x + Math.cos(a) * d, y + rr(0.05, 0.45) * s, z + Math.sin(a) * d, rr(0.5, 0.8) * s, { on, mark: 0, shards: 3, dirt: 0.3, soot: 0.4, shake: 0.45 * s });
      });
    scatter([...SHARDS, "wheel", "hatch"], 6, x, y, z, 5.4 * Math.sqrt(s), { s: 1.3 * s, hot: 1, trail: st.faser, life: 4 });
    plume(x, y, z, 1.1 * s, 3.2);
  }
  /** Feuerpilz: ein aufsteigender Wirbelring trägt die Kappe, darunter zieht der Stiel Staub nach. */
  function ball(x, y, z, s) {
    const on = where(x, y, z);
    if (on == "water") return fount(x, z, 2.2 * s, { hot: 1 });
    const g = top(x, z),
      q = Math.sqrt(s),
      c = on == "land" ? dirt() : NASS,
      R = vortex(x, g + 0.55 * s, z, 0.42 * s, 0.3 * s, 1.15 * s * q, 1.75 * q);
    boom(x, y, z, 1.6 * s, { on, shards: 16, soot: 0.3, shake: 1 });
    light(x, y + 1.6 * s, z, 6.5 * s, [7, 2.4, 0.6], 1.9);
    // Kappe: große Bälle rollen nacheinander hoch, Ruß schließt sich darüber
    fire(x, g + 0.15 * s, z, 1.9 * s, 3 * q, [0, 1, 0], 1.6 * q, 0.02, 1.05);
    for (let i = many(6); i-- > 0; ) {
      const d = dome(0.1),
        k = rr(0.2, 0.55) * s;
      fire(x + d[0] * k, g + 0.3 * s + d[1] * k, z + d[2] * k, rr(0.8, 1.25) * s, rr(1.9, 2.8) * q, [d[0] * 0.7, 1, d[2] * 0.7], rr(1.2, 2.4) * q, rr(0.03, 0.4));
    }
    cloud(st.russ, 14, x, g + 0.7 * s, z, { up: -0.2, off: [0.2 * s, 0.5 * s], v: [0.3, 1], lift: 1, life: [3, 4.8], r0: 0.35 * s, r: [0.75 * s, 1.2 * s], wait: [0.6, 1.6], ring: R });
    plume(x, g, z, 1.25 * s, 3);
    // Fußwelle
    cloud(on == "land" ? st.schwade : st.dunst, 18, x, g + 0.15 * s, z, { flat: 1, off: 0.3 * s, v: [2 * s, 8 * s], lift: [0.05, 0.3], life: [1.6, 3], r0: 0.3 * s, r: [0.7 * s, 1.3 * s], wait: [0, 0.1], col: on == "land" ? dusty() : NASS });
    lay(G.shock, x, z, 0.5 * s, 4.6 * s, 0.5, { col: c.map((v) => v * 2), a: 0.5, grow: 0.7, out: 0.95 });
    press(x, g + 0.5 * s, z, 7 * s, 0.6, 1);
    quake(x, z, 1);
  }
  /** Wassersäule. s = 1: eine Granate. o: { hot: Sprengblitz am Fuß, y: Höhe, falls nicht aus dem Meer } */
  function fount(x, z, s, o = {}) {
    const y = o.y ?? sea(),
      q = Math.sqrt(s);
    if (o.hot) {
      part(st.schein, x, y + 0.12 * s, z, 0, 0, 0, 0.11, 0.45 * s, 0.75 * s, 0, 1, [5, 2.6, 1]);
      light(x, y + 0.4 * s, z, 2 * s, [4, 2.2, 1], 0.2);
      press(x, y, z, 2 * s, 0.22, 0.35 * s);
      cloud(st.funke, 8, x, y + 0.1, z, { up: 0.3, v: [2 * q, 6 * q], life: [0.15, 0.4], r0: 0.012 * s, r: 0.005 * s });
    }
    // Druckschlag unter der Fläche, dann eine Säule: steigt, reißt oben auf; die Krone hält den Fuß breit und dicht
    lay(G.slick, x, z, 0.3 * s, 1.5 * s, 0.13, { on: 2, grow: 0.55, in: 0, out: 0.4 });
    spout(st.guss, 3, x, y, z, 1.25 * s, 1.5 * q + 0.25, 0.12 * s, 0.02);
    spout(st.krone, 2, x, y, z, 0.76 * s, 0.85 * q + 0.1, 0.1 * s);
    cloud(st.dunst, 6, x, y + 0.35 * s, z, { up: 0.1, off: [0, 0.3 * s], v: [0.1 * s, 0.6 * s], lift: [0.2 * q, 1.1 * q], life: [1.4, 2.8], r0: 0.2 * s, r: [0.45 * s, 0.85 * s], wait: [0.25, 0.9 * q] });
    cloud(st.tropf, 26, x, y + 0.2 * s, z, { up: 0.6, v: [2 * q, 5.6 * q], life: 3, r0: 0.01 * s, r: 0.007 * s, wait: [0.02, 0.15] });
    // Schaumdecke: reißt nach außen auf und zerfällt langsam
    lay(G.foam, x, z, 0.3 * s, 1.15 * s, 5 * q + 1, { on: 2, grow: 0.35, in: 0.01, out: 0.15 });
    lay(G.front, x, z, 0.25 * s, 1.75 * s, 2.2 * q, { on: 2, a: 0.9, grow: 0.5, in: 0.03, out: 0.3 });
    lay(G.ripple, x, z, 0.3 * s, 2.7 * s, 2.6, { on: 2, a: 0.6, grow: 0.7 });
    // Oben reißt die Säule ab und fällt in Schleiern und Bögen zurück; am Fuß schlägt es noch einmal weiß auf
    after(0.62 * q, () => {
      cloud(st.schleier, 9, x, y + 1.25 * s, z, { up: -0.6, off: [0.05 * s, 0.42 * s], v: [0.1, 0.5 * s], lift: [-0.5, 0.5], life: [0.7, 1.1], r0: 0.12 * s, r: [0.22 * s, 0.34 * s], wait: [0, 0.35 * q] });
      cloud(st.tropf, 30, x, y + 1.4 * s, z, { up: -0.3, off: [0, 0.35 * s], v: [0.3, 1.9 * q], lift: [0, 1.4], life: 3, r0: 0.011 * s, r: 0.007 * s, wait: [0, 0.4 * q] });
    });
    after(1.2 * q, () => {
      lay(G.foam, x + pm(0.1) * s, z + pm(0.1) * s, 0.3 * s, 1.05 * s, 4.5 * q + 0.5, { on: 2, grow: 0.4, out: 0.2, wait: -0.7 * q });
      lay(G.ripple, x, z, 0.2 * s, 1.9 * s, 2.2, { on: 2, a: 0.5, grow: 0.7 });
      spout(st.krone, 2, x, y, z, 0.42 * s, 0.6 * q, 0.3 * s);
      cloud(st.dunst, 5, x, y + 0.08 * s, z, { flat: 1, off: 0.2 * s, v: [0.4, 1.3 * s], lift: [0.05, 0.3], life: [1, 2], r0: 0.16 * s, r: [0.34 * s, 0.6 * s], k: 1.1 });
    });
    quake(x, z, 0.24 * s);
  }
  /** Schräge Wasserfinger neben einer Säule. */
  function fingers(n, x, y, z, h, life, lean) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + pm(0.4),
        k = rr(0.4, 1) * lean,
        l = h * rr(0.7, 1.1);
      strip(st.guss, x + Math.cos(a) * 0.12 * h, y, z + Math.sin(a) * 0.12 * h, Math.cos(a) * k * l, l, Math.sin(a) * k * l, life * rr(0.85, 1.05), 0.5 * l, rr(0, 0.08));
    }
  }
  /** Mündungsfeuer in Richtung d: Stichflamme, Blitz, Pulverdampf nach vorn und zur Seite, Staubsprung am Boden. */
  function muzzle(x, y, z, d, s, o = {}) {
    const h = Math.hypot(d[0], d[2]) || 1,
      n = [-d[2] / h, 0, d[0] / h],
      q = Math.sqrt(s),
      g = top(x, z),
      e = cone(d, 0.28);
    // Zunge der Länge l aus dem Stapel: beginnt an der Mündung und rollt sich vorn ein
    const tongue = (d, l, r, life, wait, k = 1) => strip(st.rohr, x - d[0] * 0.2 * l, y - d[1] * 0.2 * l, z - d[2] * 0.2 * l, d[0] * l, d[1] * l, d[2] * l, life, r, wait, k);
    strip(st.stich, x, y, z, d[0] * 1.25 * s, d[1] * 1.25 * s, d[2] * 1.25 * s, 0.055 + 0.02 * s, 0.17 * s, 0, 1.05);
    if (s > 0.25) {
      tongue(d, 1.45 * s, 0.34 * s, 0.09 + 0.05 * q, 0.004);
      tongue(e, 0.95 * s, 0.3 * s, 0.07 + 0.05 * q, 0.012);
    } else strip(st.stich, x, y, z, e[0] * 0.6 * s, e[1] * 0.6 * s, e[2] * 0.6 * s, 0.07 + 0.02 * s, 0.15 * s, 0.012);
    part(st.blitz, x + d[0] * 0.12 * s, y + d[1] * 0.12 * s, z + d[2] * 0.12 * s, 0, 0, 0, 0.05, 0.35 * s, 0.85 * s);
    light(x + d[0] * 0.4 * s, y + d[1] * 0.4 * s + 0.1, z + d[2] * 0.4 * s, 1.2 + 1.6 * s, [9, 4.6, 1.7], 0.08 + 0.05 * s);
    if (s > 0.6) press(x + d[0] * 0.3 * s, y, z + d[2] * 0.3 * s, 1.6 * s, 0.16, 0.3 * s);
    // Pulverdampf schießt als heller Kegel voraus, wird gebremst und steht dann im Wind
    cloud(st.pulver, 5 + 5 * s, x, y, z, { dir: d, wide: 0.2, v: [1 * q, 8.5 * q], life: [0.8 + 0.4 * s, 1.3 + 1.1 * s], r0: 0.1 * s, r: [0.24 * s, 0.5 * s], wait: [0.015, 0.07] });
    cloud(st.fahne, 2 + 1.5 * s, x, y, z, { dir: d, wide: 0.3, v: [1 * q, 4.5 * q], life: [1, 1.6 + 0.9 * s], r0: 0.14 * s, r: [0.4 * s, 0.6 * s], wait: [0.04, 0.12], col: [0.42, 0.395, 0.365], k: 0.8 });
    if (o.gross) {
      // Schiffsgeschütz: Der Feuerball rollt aus dem Rohr und wird zu braunem Qualm
      tongue(cone(d, 0.1), 2.3 * s, 0.6 * s, 0.24, 0.012, 1.05);
      for (let i = 0; i < 4; i++) fire(x + d[0] * (0.35 + 0.35 * i) * s, y + d[1] * (0.35 + 0.35 * i) * s - 0.15 * s, z + d[2] * (0.35 + 0.35 * i) * s, rr(0.34, 0.4 + 0.08 * i) * s, rr(0.45, 0.8), cone(d, 0.35), rr(1.5, 3.5) * q, 0.02 + 0.03 * i);
      cloud(st.rauch, 11, x, y, z, { dir: d, wide: 0.36, v: [1.2, 7.5 * q], life: [1.2, 2.8], r0: 0.12 * s, r: [0.32 * s, 0.66 * s], wait: [0.04, 0.2], col: [0.27, 0.235, 0.2] });
    } else if (s > 0.5)
      for (const k of [-1, 1]) {
        // Mündungsbremse
        const b = V3.norm([n[0] * k - d[0] * 0.45, 0.06, n[2] * k - d[2] * 0.45]);
        strip(st.stich, x, y, z, b[0] * 0.6 * s, b[1] * 0.6 * s, b[2] * 0.6 * s, 0.06, 0.13 * s, 0, 1);
        tongue(b, 0.6 * s, 0.17 * s, 0.09 + 0.02 * s, 0.004, 0.95);
        cloud(st.pulver, 3 * s, x, y, z, { dir: [n[0] * k, 0, n[2] * k], wide: 0.35, v: [0.8, 3.4 * q], life: [0.6, 1.4], r0: 0.07 * s, r: [0.2 * s, 0.36 * s], wait: 0.02 });
      }
    if (s > 0.3 && y - g < 0.6 * s + 0.2) {
      const a = x + d[0] * 0.55 * s,
        b = z + d[2] * 0.55 * s;
      if (wet(a, b)) {
        lay(G.ripple, a, b, 0.2 * s, 1.3 * s, 1.2, { on: 2, a: 0.55, grow: 0.7 });
        if (s > 0.7) cloud(st.dunst, 5, a, g + 0.05, b, { flat: 1, v: [0.8, 2.6 * s], life: [0.5, 1], r0: 0.08 * s, r: [0.2 * s, 0.34 * s], k: 0.7 });
      } else {
        lay(G.sheet, a, b, 0.15 * s, 0.85 * s, 0.8, { col: dirt().map((v) => v * 1.4), a: 0.5, grow: 0.4, on: 1 });
        cloud(st.schwade, 4 * s, a, g + 0.06, b, { flat: 1, v: [0.8, 2.8 * s], life: [0.8, 1.7], r0: 0.1 * s, r: [0.28 * s, 0.5 * s], col: dusty(), k: 0.8 });
      }
    }
    cloud(st.funke, 6 * s, x, y, z, { dir: d, wide: 0.4, v: [3 * q, 8 * q], life: [0.08, 0.26], r0: 0.01 * s, r: 0.004 });
    quake(x, z, 0.14 * s);
  }
  /** Einschlag einer Kugel: Funken auf Blech, Staub im Boden, Spritzer im Wasser. */
  function ping([x, y, z], d, s = 1) {
    if (where(x, y, z) == "water") {
      const w = sea();
      part(rnd() < 0.5 ? st.guss : st.krone, x, w, z, 0, 0, 0, rr(0.34, 0.5), 0.12 * s, rr(0.13, 0.2) * s);
      lay(G.ripple, x, z, 0.03, 0.3 * s, 0.7, { on: 2, a: 0.6 });
      return;
    }
    const metal = y > top(x, z) + 0.08;
    cloud(st.funke, 3, x, y, z, { dir: [-d[0], 0.8, -d[2]], wide: 0.8, v: [1.5, 4.5], life: [0.08, 0.26], r0: 0.007 * s, r: 0.004 });
    part(st.schein, x, y, z, 0, 0, 0, 0.045, 0.1 * s, 0.05 * s, 0, 1, [4, 2.4, 1]);
    if (!metal) part(st.erde, x, y, z, 0, 0, 0, rr(0.35, 0.5), 0.11 * s, rr(0.12, 0.2) * s, 0, 1, dirt().map((v) => v * 0.7));
    if (!metal || rnd() < 0.4) part(st.staub, x, y, z, pm(0.25) - d[0] * 0.3, rr(0.3, 0.8), pm(0.25) - d[2] * 0.3, rr(0.5, 1), 0.04 * s, 0.18 * s, 0, 0.9, metal ? [0.3, 0.29, 0.28] : dusty());
  }
  /** Sprengwolke der Flak: harter Blitz, dunkle Wolke, Splitter nach allen Seiten. */
  function puffball(x, y, z, s) {
    part(st.blitz, x, y, z, 0, 0, 0, 0.055, 0.35 * s, 0.8 * s);
    light(x, y, z, 1.8 * s, [8, 4, 1.5], 0.12);
    press(x, y, z, 1.5 * s, 0.2, 0.3);
    for (let i = 0; i < 2; i++) fire(x + pm(0.05) * s, y - 0.16 * s, z + pm(0.05) * s, rr(0.32, 0.42) * s, rr(0.45, 0.6), null, 0, 0.01 * i);
    cloud(st.russ, 4, x, y, z, { up: -1, off: 0.06 * s, v: [0.2, 0.7 * s], life: [1.4, 2.4], r0: 0.18 * s, r: [0.36 * s, 0.52 * s], wait: [0.05, 0.14], col: [0.055, 0.051, 0.048] });
    cloud(st.rauch, 5, x, y, z, { up: -1, off: 0.1 * s, v: [0.6 * s, 1.8 * s], life: [1, 1.9], r0: 0.09 * s, r: [0.2 * s, 0.36 * s], wait: [0.03, 0.1], col: [0.075, 0.07, 0.065] });
    cloud(st.funke, 12, x, y, z, { up: -1, v: [3, 8], life: [0.08, 0.3], r0: 0.008 * s, r: 0.004 });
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
      cloud(st.schwade, s < 0.4 ? 5 : 12, x, g + 0.04, z, { flat: 1, off: [0.05 * s, 0.4 * s], v: [0.8 * s, 3.4 * s], lift: [0, 0.12], life: [0.5, 1.1], r0: 0.12 * s, r: [0.32 * s, 0.6 * s], col: c });
      if (s >= 0.4) cloud(st.staub, 3, x, g + 0.1 * s, z, { up: 0.3, v: [0.2, 0.8], lift: [0.1, 0.4], life: [0.5, 0.9], r0: 0.1 * s, r: [0.24 * s, 0.4 * s], col: c, k: 0.7 });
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
      scatter([...SHARDS, ...SOIL], 9, x, y, z, 3.6 * Math.sqrt(s), { s, hot: 0.5 });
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
      scatter(["plate", "panel"], 2, x, y, z, 2.6 * q, { s: 0.5 * s, hot: 1 });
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
      cloud(st.schwade, 16, x, g + 0.05, z, { flat: 1, off: [0.35 * s, 0.6 * s], v: [1.6 * s, 3.2 * s], lift: [0, 0.12], life: [0.5, 1.1], r0: 0.12 * s, r: [0.28 * s, 0.5 * s], col: wet(x, z) ? NASS : dusty() });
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
      cloud(st.schwade, 6, x, g + 0.05, z, { flat: 1, v: [0.6, 2], life: [0.6, 1.2], r0: 0.08, r: [0.24, 0.42], col: dusty() });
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
    strip(st.faden, x - f.d[0] * len, y - f.d[1] * len, z - f.d[2] * len, f.d[0] * len, f.d[1] * len, f.d[2] * len, life, r * 0.6, 0, k, undefined, r * 1.3);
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
        const path = arc(a, b, 0.05 * dist(a, b)),
          ship = wet(a[0], a[2]);
        muzzle(...a, start(path), (ship ? 1.2 : 0.9) * s, { gross: ship });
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
        // Druckschlag, dann wölbt sich die Fläche zu einem weißen Dom, und aus ihm brechen Säulen in alle Richtungen
        after(T, () => {
          lay(G.slick, e[0], e[2], 0.4 * s, 1.7 * s, 0.16, { on: 2, grow: 0.5, in: 0, out: 0.4 });
          lay(G.foam, e[0], e[2], 0.5 * s, 1.2 * s, 1.6, { on: 2, grow: 0.4, in: 0, out: 0.3 });
          spout(st.krone, 4, e[0], e[1], e[2], 0.95 * s, 0.62, 0.3 * s);
          after(0.08, () => {
            fount(e[0], e[2], 1.12 * s);
            fingers(5, e[0], e[1], e[2], 2 * s, 1.5, 0.42);
          });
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
        // Überschallknall: Ringe aus Dunst reißen unterwegs auf, der letzte fegt über den Boden
        for (const u of [0.45, 0.72]) {
          const t = T * (Math.sqrt(0.36 + 1.6 * u) - 0.6) / 0.8,
            q = between(p, b, u);
          after(t, () => {
            lay(G.shock, q[0], q[2], 0.2 * s, 2 * s, 0.4, { col: [0.8, 0.82, 0.85], a: 0.8, grow: 0.6, in: 0, out: 0.8, y: q[1] - top(q[0], q[2]) });
            press(...q, 2.2 * s, 0.26, 0.6);
            cloud(st.dunst, 12, ...q, { flat: 1, off: 0.2 * s, v: [3 * s, 5 * s], life: [0.35, 0.7], r0: 0.1 * s, r: [0.24 * s, 0.42 * s], k: 1.3 });
          });
        }
        after(T, () => {
          boom(...b, 1.3 * s, { shards: 13, shake: 0.8 });
          press(...b, 6 * s, 0.5, 1);
          lay(G.shock, b[0], b[2], 0.4 * s, 3.2 * s, 0.4, { col: dirt().map((v) => v * 2), a: 0.45, grow: 0.7, out: 0.95 });
          cloud(st.schwade, 14, b[0], top(b[0], b[2]) + 0.08, b[2], { flat: 1, off: 0.6 * s, v: [5 * s, 9 * s], life: [1.2, 2.4], r0: 0.2 * s, r: [0.45 * s, 0.8 * s], col: wet(b[0], b[2]) ? NASS : dusty() });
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
          scatter(SHARDS, 6, x, y + 0.2, z, 4 * Math.sqrt(s), { s: 0.9 * s, hot: 0.4 });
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
      { rate: 5.5, go: (e, x, y, z) => part(st.qualm, x + pm(0.05) * e.s, y + 0.06 * e.s, z + pm(0.05) * e.s, pm(0.06), rr(0.65, 0.85), pm(0.06), rr(1.4, 2.3), 0.12 * e.s, rr(0.36, 0.6) * e.s, 0, 1, e.col) },
    ],
    fire: [
      { rate: 3.2, go: (e, x, y, z) => burn(x + pm(0.13) * e.s, y - 0.05 * e.s, z + pm(0.13) * e.s, rr(0.5, 0.8) * e.s, rr(0.9, 1.5)) },
      { rate: 4.4, go: (e, x, y, z) => part(st.glimm, x + pm(0.09) * e.s, y + 0.34 * e.s, z + pm(0.09) * e.s, pm(0.08), rr(0.95, 1.3), pm(0.08), rr(1.8, 3), 0.13 * e.s, rr(0.55, 0.92) * e.s, 0, 0.9) },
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
    chimney: [{ rate: 5, go: (e, x, y, z) => part(st.hauch, x, y, z, pm(0.015), rr(0.42, 0.48), pm(0.015), rr(2.2, 3), 0.04 * e.s, rr(0.32, 0.42) * e.s, 0, 1, e.col) }],
    steam: [{ rate: 7, go: (e, x, y, z) => part(st.dampf, x + pm(0.05) * e.s, y, z + pm(0.05) * e.s, pm(0.15), rr(0.5, 1), pm(0.15), rr(0.7, 1.4), 0.05 * e.s, rr(0.22, 0.4) * e.s, 0, 0.9, e.col) }],
    sparks: [
      { rate: 1.7, go: (e, x, y, z) => cloud(st.funke, 7, x, y, z, { up: 0, v: [0.8, 3], life: [0.15, 0.5], r0: 0.007 * e.s, r: 0.003 }) },
      { rate: 1.7, go: (e, x, y, z) => glow(x, y, z, 0.09 * e.s, 0.06, [3.4, 3, 2.6]) },
    ],
    /** Kielwasser: überlappende Stücke, die zurückbleiben und breiter werden; die Bugwelle läuft mit dem Schiff mit. */
    wake: [
      {
        gap: 0.24,
        go(e, x, y, z, d) {
          const s = e.s;
          lay(G.wake, x - d[0] * 0.75 * s, z - d[2] * 0.75 * s, 0.36 * s, 0.36 * s, 3.4 + 1.6 * s, { on: 2, rot: Math.atan2(d[2], d[0]), asp: 0.62, asp1: 2.6, a: Math.min(1, (0.1 + e.way) / s), grow: 0.6, in: 0.05, out: 0.35 });
        },
      },
      {
        each: 1,
        go(e, x, y, z, d) {
          const s = e.s,
            k = sat(e.v / 1.4) * sat(e.way / s);
          if (k > 0.05) lay(G.bow, x - d[0] * 0.9 * s, z - d[2] * 0.9 * s, 2.1 * s, 2.1 * s, NU, { on: 2, rot: Math.atan2(d[2], d[0]), asp: 0.6, ex: k, in: 0, out: 0 });
        },
      },
      {
        gap: 0.16,
        go(e, x, y, z, d) {
          // Gischt am Steven, nach beiden Seiten
          const s = e.s,
            k = rnd() < 0.5 ? -1 : 1,
            v = rr(0.5, 0.9) * k,
            p = [x + d[0] * 0.8 * s, sea(), z + d[2] * 0.8 * s];
          part(st.krone, p[0] - d[2] * k * 0.04 * s, p[1] - 0.02 * s, p[2] + d[0] * k * 0.04 * s, 0, 0, 0, rr(0.3, 0.45), 0.13 * s, rr(0.17, 0.24) * s);
          part(st.tropf, ...p, d[0] * 0.7 - d[2] * v, rr(0.7, 1.4), d[2] * 0.7 + d[0] * v, 1, 0.007 * s, 0.005 * s);
          if (s > 0.6) part(st.dunst, ...p, d[0] * 0.3 - d[2] * v * 0.7, rr(0.15, 0.4), d[2] * 0.3 + d[0] * v * 0.7, rr(0.5, 0.9), 0.07 * s, rr(0.18, 0.28) * s, 0, 1.1);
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
        gap: 0.1,
        go(e, x, y, z, d) {
          // Unter beiden Ketten quillt es hervor, flach am Boden, und bleibt als Fahne stehen
          const s = e.s,
            c = e.col || dusty(),
            k = 1 - 0.65 * (sky.wet || 0),
            q = (rnd() < 0.5 ? -1 : 1) * rr(0.12, 0.3) * s;
          part(st.fahrt, x - d[2] * q, y + 0.05 * s, z + d[0] * q, -d[0] * rr(0.1, 0.5) - d[2] * q * 1.6, rr(0.15, 0.5), -d[2] * rr(0.1, 0.5) + d[0] * q * 1.6, rr(1, 2.1), 0.1 * s, rr(0.38, 0.66) * s, 0, k, c);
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
      e = { kind, px: pos[0], py: pos[1], pz: pos[2], t: 0, acc: EMIT[kind].map(() => rnd()), d: [1, 0, 0], way: 0, v: 0 }; // v: geglättetes Tempo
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
        if (l < 3) e.v += (l / Math.max(dt, 1e-3) - e.v) * Math.min(1, dt * 9);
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
      m = { form, x, z, r0: MARK[kind][0] * (track ? 1 : s), asp: track ? 1.05 * s : 1, asp1: track ? 1.05 * s : 1, rot, col: track ? dirt().map((v) => v * 0.28) : api.soil, a: track ? 0.78 : 1, sd: rnd(), ex: 2.5, on: 1, y: 0.012, t: 0, old: 0 };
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
    for (let i = waves.length; i--; ) if ((waves[i].t += dt) >= waves[i].T) waves.splice(i, 1);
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
        // Auf Augenhöhe endete jede Schicht an ihrem Horizont mit einem Strich quer durchs Bild
        vec3 e = vW - eye.xyz;
        a *= smoothstep(.01, .17, abs(e.y) / length(e));
        // Auf der Karte lichtet er sich dort, wo der Blick dahinter auf eine Figur trifft
        a *= 1. - .85 * grid.z * texture(tFow, mapUV(vW.xz + e.xz * (.2 - h) / min(e.y, -.1))).g;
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
    go(Math.max(r, s), "splash", "rain", 3, 0, 0.042 * R, 0.46, 620 + 500 * s, [1.1, 1.14, 1.2]);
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
    if (job && hungry) work(5); // Es brennt schon, und der Bildstapel ist noch nicht fertig: schneller backen
  }
  /** Räumt alles ab. Das Wetter bleibt, mit keep auch Krater, Spuren und Wracks. Offene Versprechen erfüllen sich, mit
      drop nie (siehe Tween.drop). */
  function clear(keep, drop) {
    np = ni = 0;
    flats = [];
    waves = [];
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
      stack = null; // die alten Bilder sind mit der Grafikkarte fort: bis die neuen da sind, zeichnet drawParts nichts
      heat();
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
    /** Dichter Rauch noch einmal, nur als Tiefe: für Tiefen- und Bewegungsunschärfe, die ihn sonst wie den Wald dahinter behandeln. */
    dense() {
      drawParts(pDense);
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
    /** Bildstapel und Folgen, für die Testseite. */
    get stack() {
      return stack && { ...stack, at: Object.fromEntries(Object.keys(BOOKS).map((k) => [k, SHELF[F[k]]])) };
    },
    books: BOOKS,
    work,
    kinds: { burst: Object.keys(BURST), shot: Object.keys(SHOT), emit: Object.keys(EMIT), weather: Object.keys(WX), mark: Object.keys(MARK) },
    /** Vorgabedauer je Schussart in ms. */
    ms: Object.fromEntries(Object.entries(SHOT).map(([k, w]) => [k, w.ms])),
  };
  return api;
})();
