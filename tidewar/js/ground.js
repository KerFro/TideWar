// Boden: Wiese, Acker, Wald, Wüste, Stadt, Fels, Strand, Watt, Straßen, Pfützen, Schnee und Lava, dazu die Schnittkanten des
// Kartenblocks. Reiner Shader-Text; gezeichnet wird in terrain.js. GRID, COAST und COMMON braucht auch das Wasser (sea.js),
// TURF mit der Farbe der Wiese jeder, der etwas darauf wachsen lässt.
//
// Aufbau: Jeder Untergrund ist eine Lage (struct Soil: Farbe, Höhe, Neigung, Rauheit, Fugen). Lagen liegen übereinander, und wo zwei
// sich treffen, gewinnt, was höher steht (over): Gras wächst in Pflasterfugen, Sand läuft in Mulden, Schnee bleibt in Rinnen
// liegen. So entstehen gebrochene Ränder statt weicher Verläufe. In Zweigen liest man Bilder nur mit eigener Ableitung (probe):
// Sonst entstehen Säume an ihren Rändern, und manche Treiber rechnen jeden Zweig immer mit.
const Ground = (() => {
  const BASE = -1.9; // Unterkante des Blocks
  // Gemeinsam: Gitterpunkt aus Kachel und Eckennummer. Höhe kommt aus der Textur, das Netz selbst ist leer.
  const GRID = `
    layout(location = 0) in vec4 iK;  // Kachel: Spalte, Zeile, Schrittweite, Schrittweiten der Nachbarn (je 2 Bit)
    uniform vec4 uG;                  // Ort = xy + Gitterpunkt * zw
    uniform vec4 uB;                  // Block in Gitterpunkten: Spalte, Zeile von … bis
    vec2 cell() {
      ivec2 v = ivec2(gl_VertexID % 17, gl_VertexID / 17);
      int e = int(iK.w);
      // An gröberen Nachbarn rasten die Ecken ein, sonst entstehen Risse
      if (v.x == 0) { int s = 1 << (e & 3); v.y = v.y / s * s; }
      if (v.x == 16) { int s = 1 << ((e >> 2) & 3); v.y = v.y / s * s; }
      if (v.y == 0) { int s = 1 << ((e >> 4) & 3); v.x = v.x / s * s; }
      if (v.y == 16) { int s = 1 << ((e >> 6) & 3); v.x = v.x / s * s; }
      // Kacheln im Block enden an seinem Rand, die der Küste davor beginnen dort
      vec2 c = iK.xy + vec2(v);
      return vec2(iK.x < uB.z ? min(c.x, uB.z) : c.x, iK.y < uB.w ? min(c.y, uB.w) : c.y);
    }
    float high(vec2 c) { return texelFetch(tHeight, ivec2(c), 0).r; }
  `;
  const COAST = `
    uniform sampler2D tSkin; // Steigung x, z · Verschattung · Abstand zur Straßenmitte
    uniform vec4 uO; // offene See: Anteil, Umkreis um den Block, Dunkel des Zimmers
    /** Küste vor dem Block, solange die See offen ist: Höhe des Landes im Abstand d vom Punkt e am Rand, wo es h hoch ist.
        Es reicht ungleich weit hinaus und fällt dann schroff ab, Strand und Watt laufen flach aus. Mit der See wächst sie heraus. */
    float coast(vec2 e, vec2 d, float h) {
      d *= max(1., 1.6 / max(uO.y, .01));
      vec2 p = e + d;
      float l = length(d), a = textureLod(tNoise, p * .071 + .13, 0.).r, b = textureLod(tNoise, p * .23, 0.).r;
      float k = smoothstep(.17, .31, h), w = .35 + 1.10 * smoothstep(.30, .70, a * .6 + b * .4);
      float y = h + (b - .5) * .30 * k * smoothstep(0., .5, l) - (h + 1.2) * mix(smoothstep(0., 2.4, l), smoothstep(.22, 1.2, l / w), k);
      // Wo am Rand gerade ein Hang ins Wasser läuft, wüchse sonst eine schmale Landzunge hinaus
      return y - clamp(h + .15, 0., .35) * (1. - k) * smoothstep(0., .2, l) * smoothstep(.6, 1.1, length(textureLod(tSkin, mapUV(e), 0.).xy));
    }
  `;
  // Farben der Landschaft, Wiese und Schläge: geht auch im Vertex-Shader
  const LOT = 2.2; // Weite einer Flur; sie zerfällt in acht Schläge
  const TURF = `
    uniform sampler2DArray tKind;  // 0: Wald, bebaut, Gebirge, Acker · 1: Strand, Watt, Werksgelände, offene See · 2: Uferabstände, stiller Tümpel · 3: Weg zur Straßenmitte, Rinnen und Priele, Höhe überm Bergfuß oder sandiges Ufer
    uniform vec3 uC[24];
    uniform vec4 uF;     // Landschaft: Schneegrenze, Grundschnee, Lava, Dünen
    uniform vec4 uN;     // 3, 9: Schleifengrenzen von außen, sonst rollt der Übersetzer alles aus und braucht Sekunden
    #define KIND(uv, l) texture(tKind, vec3(uv, l))
    #define GRASS uC[0]
    #define PALE uC[1]
    #define DRY uC[2]
    #define FLOOR uC[3]
    #define ROCK uC[4]
    #define DARK uC[5]
    #define SAND uC[6]
    #define MUD uC[7]
    #define BED uC[8]
    #define SILT uC[9]
    #define ROAD uC[10]
    #define TOWN uC[11]
    #define CAP uC[12]
    #define SEAS uC[13]
    #define SEAD uC[14]
    #define ALGA uC[15]
    #define LAWN uC[16]
    #define CROP 17 // Weizen, Raps, Kohl, gepflügt, Saat
    vec2 rot(vec2 p) { return vec2(p.x * .8 - p.y * .6, p.x * .6 + p.y * .8); }
    vec2 unrot(vec2 p) { return vec2(p.x * .8 + p.y * .6, p.y * .8 - p.x * .6); }
    /** Zufall 0..1 zu ganzen Zahlen, gleich hash() in terrain.js. */
    float dice(ivec2 p, int k) {
      uint h = uint(p.x + 101) * 374761393u ^ uint(p.y + 57) * 668265263u ^ uint(k + 7) * 1274126177u;
      h = (h ^ (h >> 13u)) * 1103515245u;
      return float((h ^ (h >> 16u)) >> 8u) / 16777216.;
    }
    /** Schlag am Ort p, Zwilling von plot() in terrain.js: d Abstand zum Rain, y quer und z längs der Furchen, r Frucht, e Art des nächsten
        Rains, ax Richtung quer zu den Furchen, nx vom nächsten Rain weg, m Mitte. Gepflügt ist er nur, wenn die Mitte im Ackerland liegt. */
    struct Plot { float d, y, z, r, e; vec2 ax, nx, m; };
    #define WARP(p) (.09 * sin((p).yx * vec2(.83, .71) + vec2(1.3, 4.1)))
    Plot plot(vec2 p) {
      p += WARP(p);
      vec2 q = vec2(p.x * .94 + p.y * .34, p.y * .94 - p.x * .34) / ${LOT.toFixed(1)}, c = floor(q), f = q - c, lo = vec2(0.), hi = vec2(1.);
      ivec2 i = ivec2(c);
      float k = .7 + .6 * dice(i, 190);
      int b = 0;
      for (int l = 0; l < int(uN.x); l++) {
        vec2 z = hi - lo, t = lo + z * (.36 + .28 * dice(i, 200 + l * 8 + b));
        bool x = z.x * k > z.y;
        if (x ? f.x < t.x : f.y < t.y) hi = x ? vec2(t.x, hi.y) : vec2(hi.x, t.y);
        else { lo = x ? vec2(t.x, lo.y) : vec2(lo.x, t.y); b |= 1 << l; }
      }
      vec2 z = hi - lo, a = f - lo, e = hi - f, d = min(a, e), n = c + vec2(a.x < e.x ? lo.x : hi.x, a.y < e.y ? lo.y : hi.y);
      bool lx = z.x > z.y, nw = d.x < d.y;
      n = nw ? vec2(n.x, c.y) : vec2(c.x, n.y + 31.); // Lage des nächsten Rains; beide Nachbarn rechnen denselben Wert aus
      q = (c + .5 * (lo + hi)) * ${LOT.toFixed(1)};
      q = vec2(q.x * .94 - q.y * .34, q.x * .34 + q.y * .94);
      return Plot(min(d.x, d.y) * ${LOT.toFixed(1)}, (lx ? a.y : a.x) * ${LOT.toFixed(1)}, (lx ? a.x : a.y) * ${LOT.toFixed(1)}, dice(i, 240 + b), fract(sin(dot(n, vec2(12.99, 78.23))) * 43758.5),
        lx ? vec2(-.34, .94) : vec2(.94, .34), nw ? vec2(.94, .34) * (a.x < e.x ? 1. : -1.) : vec2(-.34, .94) * (a.y < e.y ? 1. : -1.), q - WARP(q));
    }
    /** Wiese aus dem Rauschen a (groß) und b (mittel) und den Anteilen k, s der Gelände. w: x trocken, y karg, z Kräuter, w satt. */
    vec3 sward(vec4 a, vec4 b, vec4 k, vec4 s, out vec4 w) {
      float u = a.g * .45 + b.r * .35 + b.g * .20, v = a.r * .45 + b.r * .30 + b.g * .25;
      w = vec4(smoothstep(.54, .70, v), smoothstep(.60, .72, v * .55 + b.g * .45), smoothstep(.47, .60, a.r * .3 + a.g * .4 + b.g * .3), smoothstep(.56, .36, u));
      vec3 t = mix(GRASS * .92, PALE, smoothstep(.34, .68, u));
      t = mix(t, DRY, w.x * .60);
      t *= vec3(1. + .16 * (b.r - .5), 1., 1. - .22 * (a.g - .5)) * (.86 + .28 * b.g);
      t = mix(t, mix(PALE, ROCK, .28) * .86, .55 * smoothstep(.3, .8, k.b)); // karge Matten im Gebirge
      t = mix(t, mix(DRY, SAND, .30) * .92, .8 * smoothstep(.05, .40, s.r)); // Strandhafer
      return mix(t, mix(FLOOR, GRASS, .55) * .86, .85 * smoothstep(.25, .6, k.r)); // im Wald dunkel
    }
    /** Farbe der Wiese am Ort p (linear, ohne Licht), für Halme und Büschel. */
    vec3 turf(vec2 p) {
      vec4 w;
      vec2 uv = mapUV(p);
      return sward(nz(p * .043 + .17), nz(rot(p) * .17), KIND(uv, 0.), KIND(uv, 1.), w);
    }
  `;
  const COMMON = `${TURF}
    uniform sampler2DArray tGrain; // Kleinrelief für low und das Wasser: Steigung x, y · Höhe · Körnung; Bild 1: Gestein mit Klüften
    uniform vec4 uS;     // Wasserstand: nasse Marke, Rest der Pfützen, Andrang 0..1, Richtung -1 | 1
    uniform vec4 uX;     // Block: x0, z0, x1, z1
    uniform vec3 uK;     // Dämpfung im Wasser je Längeneinheit
    /** Weg des Lichts durch den Wasserblock vom Punkt p zum Auge: bis zur Oberfläche oder zur Schnittkante. */
    float path(vec3 p, vec3 v, float lv) {
      vec3 t = (mix(vec3(uX.x, -9., uX.y), vec3(uX.z, lv, uX.w), step(0., v)) - p) / (v + vec3(1e-5));
      return max(0., min(t.y, min(t.x > 0. ? t.x : 99., t.z > 0. ? t.z : 99.)));
    }
    /** Pralle Sonne 0..1: nachts, im Regen, im Nebel und unter geschlossenen Wolken 0. */
    float blaze() {
      float s = dot(sunC.rgb, vec3(.33)) * max(sun.y, 0.);
      return smoothstep(.60, .82, s / (s + dot(skyC.rgb, vec3(.33)))) * (1. - sunC.w) * (1. - smoothstep(.0, .1, gndC.w));
    }
    /** Sonnenlicht, das die Wellen bündeln, Mittel 0; l: Unschärfe. Zwei Lagen verschiedener Größe und Richtung, damit sich nirgends
        ein Netz aus geschlossenen Zellen zeigt. */
    float beams(vec2 p, float l) {
#if TIER > 0
      float a = texture(tWave, vec2(p.x * .53 + p.y * .37, p.y * .53 - p.x * .37), l).a, b = texture(tWave, vec2(p.x * .31 - p.y * .34, p.y * .31 + p.x * .34) + .37, l).a;
#else
      float a = nz(p * .92 + eye.w * vec2(.026, .014)).b * .42, b = nz(rot(p) * .71 - eye.w * vec2(.018, .024)).b * .42;
#endif
      return sqrt(a * b) * 5. - .9;
    }
    /** Lichtnetz auf flachem Grund in d Tiefe als Zuschlag zum Sonnenlicht: stellenweise kräftig, sonst weich; von der Karte aus nur ein Hauch. */
    float net(vec2 p, float d) {
      float k = smoothstep(.0, .05, d) * smoothstep(.46, .06, d);
      if (k > .0) k *= blaze();
      if (k < .01) return 0.;
      float m = smoothstep(.38, .66, nz(p * .055 + eye.w * vec2(.006, -.004)).g);
      return beams(p + sun.xz / sqrt(1. + 1.3 * sun.y * sun.y) * d, d * 5. + 1.3 * (1. - m)) * k * (.20 + .75 * m) * mix(1.5, .55, smoothstep(4., 12., length(vec3(p, skyC.w).xzy - eye.xyz)));
    }
    /** Brandung: Phase der Wellen am Ort p, sr vor dem Ufer. Bei jeder ganzen Zahl steht dort ein Kamm; er läuft zum Ufer. */
    float surf(vec2 p, float sr) { return 2.1 * sr / (1. + .35 * sr) + eye.w * .19 + nz(p * .19).r * 2.6; }
    /** Höhe 0..1 der Welle Nummer id, längs des Ufers verschieden. */
    float comber(vec2 p, float id) { return smoothstep(.36, .64, nz(p * .085 + id * .37).r); }
  `;
  const PROBE = `
    /** Werkstoff mit eigener Ableitung, darf in Zweigen stehen. In low gibt es keine Werkstoffbilder, dort genügt das Kleinrelief. */
    Mat probe(int l, vec2 uv, vec2 dx, vec2 dy) {
#if TIER > 0
      return unpack(textureGrad(tMatA, vec3(uv, float(l)), dx, dy), textureGrad(tMatN, vec3(uv, float(l)), dx, dy));
#else
      vec4 g = textureGrad(tGrain, vec3(uv * .8, l == M_ROCK || l == M_CLIFF || l == M_COBBLE || l == M_LAVA ? 1. : 0.), dx * .8, dy * .8);
      return Mat(vec3(.55 + .9 * g.b) * mix(1., .55 + .45 * g.a, .6), g.b, vec2(0.), .9, 1.);
#endif
    }
  `;
  const GROUND_VS = `${GRID}${COAST}
    invariant gl_Position;
    out vec3 vP; out vec3 vS; // vS: Küste vor dem Block: Steigung x, z und Abstand zu seinem Rand
    float fall(vec2 c) {
      vec2 i = clamp(c, uB.xy, uB.zw);
      return coast(uG.xy + i * uG.zw, (c - i) * uG.zw / max(1., 1.6 / max(uO.y, .01)), high(i));
    }
    void main() {
      vec2 c = cell(), i = clamp(c, uB.xy, uB.zw), d = (c - i) * uG.zw / max(1., 1.6 / max(uO.y, .01));
      vP = vec3(uG.xy + i * uG.zw + d, high(i)).xzy;
      vS = vec3(0.);
      if (c != i) {
        vP.y = fall(c);
        vS = vec3(vec2(fall(c + vec2(1., 0.)) - fall(c - vec2(1., 0.)), fall(c + vec2(0., 1.)) - fall(c - vec2(0., 1.))) / (2. * uG.zw), length((c - i) * uG.zw));
      }
      gl_Position = VP * vec4(vP, 1.);
    }`;
  const GROUND_FS = `${COMMON}${PROBE}
    uniform sampler2D tSkin;
    uniform sampler2DArray tSea; // Lage 4: Schaumnetz, siehe sea.js
    uniform vec3 uE[4]; // Mutterboden, Erde, Lehm, Fels
    in vec3 vP; in vec3 vS; out vec4 o;
    struct Soil { vec3 c; float h; vec2 g; float ro, ao; };
    // Gerade Rampe statt smoothstep: ein Befehl statt fünf. Hier bricht fast immer Rauschen den Rand, da sieht man den Knick nicht
    #define ramp(a, b, x) clamp(((x) - (a)) / ((b) - (a)), 0., 1.)
    vec2 gX, gY; // Ableitung des Orts in der Ebene
    float con; // Kontrast der Werkstoffe: nah kräftig, aus der Höhe ruhig, sonst verschwinden die Einheiten im Gewimmel
    vec2 lip; // Ränder der Lagen: Steilheit, Einfluss der Höhe; aus der Höhe laufen sie glatt, sonst treppen sie
    vec3 tone(Mat m, float k) { return mix(vec3(1.), m.c, k * con); }
#if TIER > 0
    #define SPARE(a, b) (a)
#else
    #define SPARE(a, b) (b) // low spart das zweite Bild: ohne Werkstoffe sähe man es kaum
#endif
    vec4 fine(vec2 p, float k) { return textureGrad(tNoise, p * k, gX * k, gY * k); } // wie nz(), darf in Zweigen stehen
    /** Werkstoff in k Kacheln je Einheit, gerade und gedreht. */
    Mat plain(int l, vec2 p, float k) { return probe(l, p * k, gX * k, gY * k); }
    Mat turned(int l, vec2 p, float k) {
      Mat m = probe(l, rot(p) * k + .37, rot(gX) * k, rot(gY) * k);
      m.n = unrot(m.n);
      return m;
    }
    /** Wie viel einer neuen Lage oben liegt: w ihr Anteil, b wie weit sie höher steht als die alte. */
    float over(float w, float b) {
      float t = 2. * w - 1.;
      return clamp((t + b * (1. - t * t) * lip.y) * lip.x + .5, 0., 1.);
    }
    void lay(inout Soil s, float k, vec3 c, float h, vec2 g, float ro, float ao) {
      // An der Kante liegt die untere Lage im Schatten der oberen
      s = Soil(mix(s.c, c, k) * (1. - .8 * k * (1. - k)), mix(s.h, h, k), mix(s.g, g, k), mix(s.ro, ro, k), mix(s.ao, ao, k));
    }
    vec2 h22(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
      q += dot(q, q.yzx + 33.33);
      return fract((q.xx + q.yz) * q.zy);
    }
    /** Rinnen, die den Hang hinablaufen (nach Clay John): x −1 in der Rinne … 1 auf der Rippe, yz Steigung. d: Richtung quer zum Hang. */
    vec3 rill(vec2 p, vec2 d) {
      vec2 i = floor(p), f = p - i;
      vec3 s = vec3(0.);
      float t = 0.;
      for (int k = 0; k < int(uN.y); k++) {
        vec2 o = vec2(k % 3, k / 3) - 1., q = f - o - .25 - .5 * h22(i + o);
        float g = max(0., 1. - dot(q, q) * .64), h = dot(q, d) * 6.2832;
        g *= g;
        s += vec3(cos(h), -6.2832 * sin(h) * d) * g;
        t += g;
      }
      return s / t;
    }
    /** Fels: die Wand von der Seite gesehen, der sie sich mehr zuwendet, gebankt; flache Stellen von oben, zerklüftet. Die Bänke
        folgen der Höhe und laufen deshalb um die Ecke. l: Stein der Wand; b: Verbiegung der Normale. */
    Mat crag(int l, vec3 p, vec3 n, vec3 dx, vec3 dy, float k, out vec3 b) {
      bool sx = abs(n.x) > abs(n.z);
      Mat o = probe(l, (sx ? p.zy : p.xy) * k, (sx ? dx.zy : dx.xy) * k, (sx ? dy.zy : dy.xy) * k), m = SPARE(probe(M_ROCK, p.xz * k, dx.xz * k, dy.xz * k), o);
      float u = ramp(.35, .70, n.y * n.y);
      b = mix(sx ? vec3(0., o.n.yx) : vec3(o.n, 0.), vec3(m.n.x, 0., m.n.y), u);
      return Mat(mix(o.c, m.c, u), mix(o.h, m.h, u), o.n, mix(o.ro, m.ro, u), mix(o.ao, m.ao, u));
    }
    void main() {
      float lv = skyC.w, d = lv - vP.y;
      vec3 v = normalize(eye.xyz - vP), dx = dFdx(vP), dy = dFdy(vP);
      vec2 p = vP.xz, uv = mapUV(p);
      gX = dx.xz; gY = dy.xz;
      // Unter Wasser zittert das Bild des Grundes mit den Wellen
      if (d > 0.) p += (textureLod(tWave, p * .31 + eye.w * vec2(.021, .017), 0.).rg - .5) * min(d, .5) * .16;
      vec4 sk = texture(tSkin, uv), m = KIND(uv, 0.), s = KIND(uv, 1.), wy = KIND(uv, 3.);
      sk.xy = mix(sk.xy, vS.xy, ramp(0., .12, vS.z));
      sk.w += vS.z * 4.; // Straßen enden am Rand
      vec2 wv = (wy.xy - .502) * 1.275; // Weg zur Straßenmitte; allein wäre er zwischen zwei Straßen null
      float h = vP.y, st = length(sk.xy), rd = max(length(wv), sk.w - .06), px = max(length(gX), length(gY));
      con = mix(1., .30, smoothstep(.0012, .0075, px));
      lip = vec2(.5 / mix(.30, .15, con), .35 + .85 * con);
      vec4 a = nz(p * .043 + .17), b = nz(rot(p) * .17), c = nz(p * .53 + b.rg * .06), e = nz(rot(p) * 1.9);
      float n2 = b.g, n3 = c.g, n4 = e.g, j = n3 - .5, i4 = n4 - .5;
      vec3 n0 = normalize(vec3(-sk.x, 1., -sk.y)), rb = vec3(0.);

      // ---- Wer hier liegt ----
      float be = ramp(-.198, -.342, h), low = ramp(.29, .21, h + j * .08), bh = wy.a * .5 * step(.02, m.b), bk = ramp(.38, .62, wy.a + j * .2) * step(m.b, .02); // bh: Höhe über dem Fuß des Bergs, bk: sandiges Ufer
      float hb = ramp(.07, .31, bh + j * .10), rk = clamp((st + j * .36 * (.4 + .6 * con) + i4 * .18 * con - mix(.75, .335, hb)) * 3.6, 0., 1.) * ramp(-.55, -.17, h) * (1. - bk);
      float du = ramp(.187, .323, h) * (1. - low); // zum Land hin wächst Dünengras hinein
      float sa = max(ramp(.38, .54, s.r + j * .34 + i4 * .28 - du * .34), low) * (1. - rk * ramp(-.315, -.035, h));
      float wk = step(.5, s.b), tw = ramp(.422, .598, m.g + j * .30 + i4 * .12);
      if (wk > .5) { // Werksgelände endet an den Fugen seiner Platten
        vec2 q = floor(p * 2.1);
        tw = step(.46 + .14 * h22(q).x, textureLod(tKind, vec3(mapUV((q + .5) / 2.1), 0.), 0.).g);
      }
      tw *= ramp(.276, .324, h);
      float fo = ramp(.366, .574, m.r + j * .5), mu = ramp(.384, .576, s.g + j * .4) * ramp(.149, .061, h);
      float ww = mix(.108, .130, max(tw, mu)), rw = ramp(.028, -.020, rd - ww + j * .05 + i4 * .035);

      // ---- Grund: Wiese aus kurzem und hohem Gras · Wüste: Sand mit Rippeln, Kies in den Mulden · Vulkan: Schlacke im Gras ----
      Soil g = Soil(vec3(0.), .5, vec2(0.), .92, 1.);
      vec4 w, hu = vec4(.5);
      Mat hal;
      float q = 0.;
      bool bare = max(max(sa, rk), max(rw, tw * wk)) < .995, dune = uF.w > 0., ash = uF.z > 0.; // bare: Hier deckt nichts anderes alles zu
      if (bare) {
        hal = plain(dune ? M_SAND : M_GRASS, p, dune ? .62 : 2.2);
#if TIER > 0
        if (!dune) hu = textureGrad(tWave, rot(p) * .41, rot(gX) * .41, rot(gY) * .41); // Buckel
#endif
        q = ((hal.h - .32) * .55 + i4 * .25) * .55; // die Halme brechen die Ränder der Flecken
      }
      vec3 tf = sward(a, b + vec4(q, q, 0., 0.), m, s, w);
      if (bare) {
        // Drei Lagen: Decke, zweiter Bewuchs in Flecken, blanke Erde. k Farbe, t Kontrast, z Neigung, y Anteil
        vec3 k0 = tf, k1 = tf * vec3(.92, .96, .88), k2 = mix(uE[1], DRY, .55 + .25 * n2);
        float t0 = .85 * con, z0 = .55 * con, z1 = z0, y1 = .12 + .70 * w.z + j * .6, y2 = max(w.y * .62, ramp(.118, .022, rd - ww + j * .10) * .60) * (1. - fo);
        if (dune) {
          z0 = mix(.22, 1., ramp(.514, .626, b.r * .55 + a.b * .45)) * mix(.55, 1., con); // Rippeln nur stellenweise
          t0 = .60 * z0; z1 = .8 * con;
          k0 = mix(GRASS, PALE, ramp(.38, .62, a.g * .5 + b.r * .5)) * (.92 + .16 * n2) * (1. + .14 * clamp(dot(sk.xy, vec2(-2.7, -1.2)), -1., 1.));
          k1 = mix(mix(DRY, PALE, .3), ROCK, .3); y1 = .75 * ramp(.52, .68, a.r * .5 + b.r * .5 + i4 * .1); // Kies, wo der Wind den Sand fortgeblasen hat
          k2 = mix(MUD, DRY, .6) * (.8 + .4 * n4); y2 = .8 * ramp(.037, .015, abs(a.g * .85 + b.r * .15 - .5)) * ramp(.465, .585, fine(p, .017).r); // ausgetrocknete Wasserläufe
        } else if (ash) {
          k1 = mix(DARK, ROCK, .30 + .5 * n2); z1 = .8 * con; y2 = 0.;
          y1 = .9 * ramp(.328, .552, a.r * .35 + b.r * .35 + n3 * .30 + .20 * st) * (1. - .8 * fo);
        }
#if TIER > 1
        Mat m2 = turned(dune || ash ? M_GRAVEL : M_MEADOW, p, dune || ash ? 2.3 : 1.5);
#else
        Mat m2 = hal;
#endif
        y1 = over(y1, m2.h - hal.h);
        g = Soil(mix(k0 * mix(vec3(1.), hal.c, t0), k1 * tone(m2, .85), y1) * (.86 + .28 * hu.b) * (1. + .20 * j * con), mix(hal.h, m2.h, y1),
          mix(hal.n * z0, m2.n * z1, y1) + (hu.rg - .5) * .30, .92, mix(1., mix(hal.ao, m2.ao, y1), .7 * con));
        if (y2 > .02) {
          Mat m4 = SPARE(turned(M_SOIL, p, 1.7), hal);
          lay(g, over(y2, m4.h - g.h - .12), k2 * tone(m4, .8), m4.h, m4.n * .7 * con, .95, m4.ao);
        }
      }

      // ---- Äcker: Schläge zwischen Rainen, Hecken und Gräben, je Schlag eine Frucht ----
      if (m.a > .08 && rk < .9) {
        Plot q = plot(p);
        float ed = min(min(q.d, (m.a - .16) * .5), rd - ww - .045) + j * .014, r = q.r, in_ = step(.5, textureLod(tKind, vec3(mapUV(q.m), 0.), 0.).a) * step(.012, ed);
        // Weizen, Raps, Kohl, gepflügt, Saat, Klee: Teilung der Reihen, Bewuchs im Mittel, Relief, Glanz
        int fr = r < .28 ? 0 : r < .42 ? 1 : r < .56 ? 2 : r < .74 ? 3 : r < .88 ? 4 : 5;
        vec4 F = fr == 0 ? vec4(.040, 1., .30, .94) : fr == 1 ? vec4(.060, 1., .16, .94) : fr == 2 ? vec4(.074, .62, .06, .80) : fr == 3 ? vec4(.066, 0., .75, .94) : fr == 4 ? vec4(.050, .55, .40, .94) : vec4(.300, 1., .0, .94);
        mat2 lg = 2. * mat2(q.ax, -q.ax.y, q.ax.x); // quer und längs der Reihen
        Mat m1 = plain(M_SOIL, p, 1.6), m2 = SPARE(probe(fr == 0 ? M_THATCH : M_MEADOW, 2. * vec2(q.y, q.z) + 9. * r, gX * lg, gY * lg), m1);
        // Reihen; auf die Entfernung bleibt ihr Mittelwert
        float f = 1. - ramp(.253, .517, px / F.x), u = q.y / F.x, t = cos(u * 6.2832);
        vec2 z = vec2(u, q.z / F.x + .5 * step(1., mod(u, 2.))), y = fract(z) - .5;
        float kop = ramp(.18, .02, dot(y, y) / (.75 + .5 * h22(floor(z)).x)); // Kohlkopf
        float bw = fr == 2 ? ramp(.048, .272, kop) : fr == 4 ? ramp(.21, .69, t * .5 + .5 + i4 * .5) : F.y;
        bw = mix(F.y, bw, f) * (fr == 4 ? ramp(.125, .325, n3 + .1) : 1.);
        vec3 er = uC[CROP + 3] * tone(m1, .9), k = uC[CROP + min(fr, 4)];
        if (fr == 1) k = mix(uC[CROP + 4], k, ramp(.102, .278, m2.h + j * .3)); // grüne Lücken
        if (fr == 5) k = mix(tf, k, .6) * (.92 + .16 * step(.5, fract(u))); // in Bahnen gemäht
        k *= tone(m2, .75) * (.78 + .44 * (fr == 0 ? b.r : n2)) * (fr == 2 ? .72 + .5 * kop : .93 + .12 * t * f);
        k = mix(er * (.90 + .16 * t * f) * (.88 + .24 * n2), k, bw);
        // Fahrgassen: alle paar Reihen zwei Spuren, eine Runde am Rand entlang; dazu heller und dunkler Wuchs
        float ga = min(abs(fract(q.y / .46 + .25) - .5) * .46, abs(ed - .10)), fg = clamp((.0115 + px - abs(ga - .026)) / (.006 + px), 0., 1.) * step(r, .42) * ramp(.335, .615, con), hh = mix(.45 + .2 * t * f, .8, bw);
        k = mix(mix(k, er * .85, fg * .7) * (.88 + .24 * fract(r * 37.)), tf, .38 - .38 * con); // aus der Höhe rücken die Schläge zusammen
        float on = over(ramp(.014, .046, ed), hh - g.h) * in_;
        lay(g, on, k, hh, (q.ax * sin(u * 6.2832) * F.z * f + mix(m1.n, m2.n, bw) * .65 * con + lg * y * (fr == 2 ? 1.1 * bw * f : 0.)) * (1. - .6 * fg), F.w, mix(m1.ao, 1., bw));
        // Rain: hohes Gras; darauf mal eine Hecke, mal ein Graben, am Schlag entlang eine Furche
        float hk = step(q.e, .44) * ramp(.314, .426, m.a) * (1. - rw), so = max(0., dot(q.nx, -sun.xz)) / max(sun.y, .25);
        float rn = ramp(.051, .024, q.d) * ramp(.125, .325, m.a) * (1. - rw), gb = ramp(.02, .008, q.d) * step(.44, q.e) * step(q.e, .60) * ramp(.27, .43, m.a) * (1. - rw);
        g.c = mix(g.c, mix(tf, DRY, .35) * (.55 + .9 * n4), rn * (1. - on) * .7) * (1. - .40 * ramp(.051, .016, ed) * on) * (1. - .55 * gb);
        g.g -= q.nx * ramp(.032, .02, q.d) * step(.44, q.e) * step(q.e, .60) * (1. - gb) * .8;
        g.c *= 1. - .55 * hk * clamp((.033 + .053 * so - q.d) / (.012 + .013 * so), 0., 1.) * step(.01, so) * sun.w; // Schatten der Hecke
        float yh = q.d / .034;
        lay(g, ramp(.03, .27, 1. - yh * yh + (m2.h - .4) * .9 + (n3 - .42) * 1.6) * hk, mix(FLOOR, GRASS, .5) * (.45 + 1.2 * m2.h) * (.8 + .5 * n4), .95, q.nx * min(yh, 1.2) * 1.2 + m2.n * .9, .9, .7 + .3 * m2.h);
      }

      // ---- Waldboden: Laub, Nadeln und Moos, auf der Lichtung im Süden des Felds dunkles Gras ----
      if (fo > .01) {
        vec2 q;
        hexAt(vP.xz, q); // rechnet hexes() am Ende genauso, das kostet also nichts
        q += (b.rg - .5) * .5;
        float cl = (1. - ramp(.512, .768, abs(q.x))) * ramp(-.306, -.034, q.y) * (1. - ramp(.602, .938, q.y));
        Mat m1 = turned(M_FOREST, p, 1.5);
        vec3 k = FLOOR * tone(m1, 1.) * (.85 + .5 * b.r);
        k = mix(k, mix(ALGA, GRASS, .5) * (.55 + .6 * n4), ramp(.572, .668, b.g * .5 + n3 * .5) * .6); // Moos
        lay(g, over(fo * (1. - .80 * cl), m1.h - g.h), k, m1.h, m1.n * .8 * con, .93, m1.ao);
      }

      // ---- Stadt: Pflaster, Höfe, Gärten · Werke: Betonplatten ----
      if (tw > .01) {
        float z = wk > .5 ? 1.05 : 2.5;
        Mat m1 = probe(wk > .5 ? M_CONCRETE : M_COBBLE, p * z, gX * z, gY * z);
        vec3 k = TOWN * tone(m1, 1.1) * (.82 + .30 * n2);
        float hh = m1.h, ro = m1.ro, t = 0.;
        if (wk < .5) t = over(ramp(.51, .59, b.r * .6 + a.g * .4 + j * .16), g.h - hh + .1); // Gärten
        else {
          float oe = ramp(.574, .686, b.r * .5 + n3 * .5);
          k *= (.80 + .34 * h22(floor(p * 2.1)).y) * (1. - .45 * oe); // Platten verschieden alt, Ölflecken
          ro = mix(ro, .5, oe);
          t = ramp(.385, .265, hh) * (1. - ramp(.023, .047, px)) * .8 * ramp(.415, .535, n3 + .2 * i4); // Unkraut in den Fugen
        }
        k = mix(k, mix(LAWN, tf, .4) * (.7 + .6 * n4), t);
        lay(g, wk > .5 ? tw : over(tw, hh - g.h + .15), k, hh, m1.n * (1. - t), ro, mix(m1.ao, 1., t));
      }

      // ---- Fels an steilen Stellen und im Gebirge ----
      float gu = 0.; // Rippe 1 … Rinne −1: dort sammeln sich Schutt und Schnee
      if (rk > .004 || m.b > .05) {
        vec2 cr = vec2(sk.y, -sk.x) / max(st, .05), gs = vec2(0.); // quer zum Hang
#if TIER > 0
        // Rinnen feiner, als das Gitter sie formen kann
        float am = ramp(.315, .835, st) * ramp(-.53, .03, h) * mix(.3, 1., ramp(.075, .275, m.b)); // an der Küste nur angedeutet
        vec3 r = rill(p * 5.6, normalize(cr + (b.rg - .5) * .5));
        am *= 1. - ramp(.037, .093, px);
        gu = r.x * .8 * am;
        gs = r.yz * 5.6 * .019 * am;
#endif
        gu -= (wy.b * 1.2 - .1) * ramp(.24, .56, m.b);
        vec3 nr = normalize(vec3(-sk.x - gs.x, 1., -sk.y - gs.y)), q = vP, b1;
        bool wall = m.g + j * .05 > .52 && m.b < .5 && h > -.28; // Bauplätze am Wasser haben Ufermauern aus Quadern
        if (!wall) {
          q += (c.rgb - .5) * vec3(.10, .07, .10);
          q.y += (b.r - .5) * .16 + dot(p, vec2(.13, -.08)); // die Schichten fallen ein
        }
        Mat m1 = crag(wall ? M_STONE : M_CLIFF, q, n0, dx, dy, wall ? 1.35 : 1.05, b1);
        // Bänke: harte und weiche Schichten wechseln
        float ly = textureLod(tNoise, vec2(q.y * .66, .31), clamp(log2(px * 170.), 0., 6.)).g, t = ramp(.368, .592, ly + (m1.h - .5) * .35);
        vec3 k = mix(DARK, ROCK, clamp(.22 + t * .62 + (m1.h - .5) * .7, 0., 1.));
        k = mix(k, mix(ROCK, SAND, .5) * 1.05, uF.w * ramp(.55, .63, ly) * .8);
        if (wall) k = mix(TOWN, ROCK, .45);
        k *= mix(vec3(1.), m1.c, .75) * (1. + .26 * gu) * (.88 + .24 * n2);
        // Gezeitenzone: Tang bis zur Hochwasserlinie, darüber ein heller Salzrand
        float z = ramp(.222, .078, h + j * .06) * (1. - m.b);
        k = mix(k, mix(DARK * .9, ALGA, .45) * (.55 + 1.0 * m1.h), z * .62);
        k += ROCK * .22 * ramp(.041, .004, abs(h - .275 - j * .05)) * (1. - m.b);
        float kk = over(rk, m1.h - g.h + .15);
        lay(g, kk, k, m1.h, vec2(0.), m1.ro, m1.ao);
        // Schutt: Fächer am Fuß der Wände und in den Rinnen
        float sc = ramp(.021, .065, bh + j * .10) * ramp(.28, .12, bh + j * .22 + gu * .12) * ramp(1.44, .96, st + gu * .4) * ramp(.38, .54, b.b * .5 + n2 * .5), ks = 0.; // lückig, nie ein geschlossener Kranz
        if (sc > .01) {
          Mat m3 = turned(M_GRAVEL, p, 2.1);
          ks = over(sc * .85, m3.h - .55 - gu * .3 - g.h * .3);
          lay(g, ks, mix(mix(ROCK, DRY, .22), tf, .42 * ramp(.146, .034, bh)) * tone(m3, .8) * (.80 + .35 * n2), m3.h, m3.n * .8 * con, .95, m3.ao);
        }
        rb = b1 * .85 * kk * (1. - ks);
        n0 = normalize(mix(n0, nr, max(kk, ks * .6)));
        // Bewuchs auf Absätzen, wo die Wand zurückspringt
        float gr = ramp(.812, .908, n0.y + (n3 - .5) * .22 + i4 * .12) * ramp(.375, .575, m1.h + .2) * (wall ? 0. : 1. - z) * step(.2, h) * (1. - uF.w) * (1. - uF.y);
        lay(g, over(gr * kk, .1), tf * (.55 + .9 * n4), .7, vec2(0.), .92, .9);
      }

      // ---- Ufer: Sand am Strand, Schlick im Watt, Grund im Meer ----
      float dg = ramp(.048, .272, s.r) * ramp(.955, .595, sa) * ramp(.21, .29, h) * (1. - rk);
      float ri = 0., rp = 0., pr = 0.;
      if (sa > .003) {
        Mat m1 = plain(M_SAND, p, 1.3);
        // Rippeln nur stellenweise und zum Wasser hin gar nicht: dort streicht die See den Sand glatt
        float rm = mix(.12, .60, ramp(.512, .608, b.r * .55 + a.b * .45)) * ramp(.034, .146, h - lv);
        vec3 k = SAND * tone(m1, rm + .15) * (.88 + .14 * n2 + .10 * b.r);
        vec2 gn = m1.n * (rm + .15) * con;
        float hh = m1.h * .7, ro = .93, ao = 1.;
        if (mu > .003) {
          Mat m2 = SPARE(turned(M_MUD, p, .80), m1);
          pr = ramp(.193, .777, wy.b + j * .08); // Priel: dunkel und nass; ringsum helle, ruhige Fläche, auf der Einheiten so gut stehen wie auf Sand
          vec3 mc = mix(MUD, SAND * .88, ramp(.428, .652, b.r * .55 + a.b * .45) * .6) * tone(m2, .6) * (.95 + .10 * n2);
          k = mix(k, mc * (1. - .36 * pr), mu); gn = mix(gn, m2.n * con * .6, mu); hh = mix(hh, m2.h, mu); ro = mix(ro, mix(max(m2.ro, .66), .45, pr), mu); ao = mix(ao, m2.ao, mu);
        }
        // Grund im Meer: gemalt wie seabed in sea.js
        vec3 bd = mix(BED, SILT, ramp(-.478, -.942, h)) * (.74 + .52 * n2);
        bd = mix(bd, SILT * vec3(.50, .72, .46), ramp(.52, .72, b.r * .6 + n3 * .4) * .70 * ramp(-.85, -.45, h)); // Seegras
        k = mix(k, bd, be);
        lay(g, over(sa, hh - g.h), k, hh, gn, ro, ao);
        rb *= 1. - sa;
        // Rippeln im Watt und am nassen Strand
        rp = dot(p, vec2(1.9, 6.1)) + (b.r - .5) * 9. + n2 * 2.4;
        ri = (1. - ramp(.23, .47, px * 7.)) * sa * (1. - be) * mix(.5 * ramp(.188, .092, h), 1., mu) * ramp(.302, .478, c.r + .1);
        g.g += vec2(1.9, 6.1) * cos(rp * 6.2832) * .012 * ri * (.4 + .6 * con);
        g.c *= 1. - .10 * ri * (.5 - .5 * sin(rp * 6.2832));
      }
      g.c = mix(g.c, mix(DRY, SAND, .35) * (.60 + .8 * n4), dg * .55);

      // ---- Straßen: Spurrinnen, Grasnarbe in der Mitte, ausgefranster Rand ----
      if (rw > .003) {
        bool pv = max(max(mu, ramp(.47, .63, s.r)), tw * .9) > .5;
        Mat m1 = turned(pv ? M_COBBLE : M_GRAVEL, p, 2.5);
        float ru = ramp(.032, .012, abs(rd - .055)), hh = m1.h, ro = m1.ro, ao = m1.ao;
        vec3 k = mix(TOWN, ROCK, .5) * tone(m1, 1.) * .95 * (.86 + .24 * n2);
        vec2 gn = m1.n * con;
        if (!pv) {
          Mat m2 = SPARE(plain(M_SOIL, p, 1.9), m1);
          float t = over(.42 - .5 * ru + j * .6, m1.h - m2.h);
          k = ROAD * mix(tone(m2, .8), tone(m1, .8), t) * (.88 + .24 * n2) * (1. - .26 * ru);
          hh = mix(m2.h, m1.h, t) - .25 * ru; ao = mix(m2.ao, m1.ao, t); ro = .94;
          gn = mix(m2.n, m1.n, t) * .7 * con - wv / max(length(wv), .01) * sign(rd - .055) * ru * (1. - ru) * 1.6; // Flanken der Rinnen
          float gm = ramp(.033, .013, rd + i4 * .012) * ramp(.295, .655, n3 * .5 + b.r * .5 + i4 * .2) * (1. - uF.w) * (1. - uF.y);
          k = mix(k, mix(tf, ROAD, .25) * (.70 + .5 * n4), gm * .8);
        }
        lay(g, over(rw, hh - g.h + .1), k, hh, gn, ro, ao);
        rb *= 1. - rw;
      }
      g.c *= 1. - .18 * ramp(.091, .019, rd - ww) * (1. - rw) * (1. - mu);

      // ---- Nässe: folgt dem Wasserstand und trocknet langsam ----
      vec3 al = g.c;
      float ro = g.ro, ra = .5 + .5 * sin(rp * 6.2832);
      al *= 1. - .26 * sa * (1. - mu) * ramp(.144, .016, h - lv + (n2 - .5) * .06) * ramp(-.018, -.002, h - lv); // feuchter Sand
      float wl = uS.x + (n2 - .5) * .035, wet = ramp(.024, -.008, h - wl) * max(sa, rk);
      wet = mix(wet, .30 + .55 * pr, mu);
      float rain = gndC.w * (1. - ramp(.002, .018, d));
      al *= mix(1., mix(.55, .70, mu), wet) * (1. - .30 * rain * (1. - wet));
      ro = mix(ro, min(ro, mix(.42, .52, mu)), wet * ramp(.515, .235, st));
      ro = mix(ro, .45, rain * (.4 + .6 * max(rw, tw)));
      // Auslaufende Wellen: Ein dünner Film mit Schaumsaum läuft den Strand hinauf und sickert zurück, siehe surf()
      float fe = h - lv, fh = fwidth(h) + 1e-5, wash = 0., suds = 0.;
      if (fe > -.03 && fe < .24 && rw < .5) {
        float ph = surf(p, 0.), id = floor(ph), f = ph - id, land = max(sa, rk);
        // Höhe des Auflaufs für diese und die vorige Welle; über flachem Land läuft sie sich tot
        float R = (.034 + .030 * length(wind.xy)) * (1. - .70 * mu * smoothstep(.8, .3, st)) * (1. + .9 * smoothstep(.6, 1.4, st)) * (1. + j * .5 + i4 * .24);
        vec2 k = 1. - (fe + max(fe / max(st, .04) - .28, 0.) * .2) / (R * (.10 + .90 * vec2(comber(p, id), comber(p, id - 1.))));
        // Der Lauf ist ein Wurf: zur Zeit t1 ist sie hier, bei 1 - t1 wieder fort
        vec2 t1 = .5 - .5 * sqrt(max(k, 0.)), age = vec2(f, f + 1.) - t1;
        // fein: Wo die Schaumfront schmaler wäre als ein Bildpunkt, verblasst sie
        float fein = clamp(.08 * R * sqrt(max(k.x, fh / R)) / fh, 0., 1.), on = smoothstep(.0, .06, k.x), old = max(age.x, 0.);
        wash = on * smoothstep(.0, .05, age.x) * smoothstep(1. - t1.x, .80 - t1.x, f) * smoothstep(-.03, .0, fe);
        vec2 q = p - sk.xy / max(st, .05) * (.5 - abs(f - .45)) * .22;
        vec4 w1 = texture(tSea, vec3(q * .86, 4.)), w2 = texture(tSea, vec3(rot(q) * 2.05, 4.));
        // Schaum: dicht an der Front, dahinter ein reißendes Netz; am höchsten Punkt bleibt ein Saum liegen
        suds = on * smoothstep(.0, .010, age.x) * (.80 * exp(-old * 22.) + .52 * exp(-old * 3.2)) * smoothstep(1.02, .70, f);
        suds = max(suds, .55 * smoothstep(.20, .04, abs(k.x - .05)) * smoothstep(.40, .55, f) * smoothstep(1., .70, f));
        suds *= .20 + .95 * smoothstep(.36, .62, nz(p * .53 + 7.1).g);
        suds = smoothstep(1.02 - suds, 1.42 - suds, w1.r * .62 + w2.r * .38) * fein;
        // Nass bleibt der Sand bis zur Marke der letzten beiden Wellen und trocknet, bis die nächste kommt
        vec2 wt = smoothstep(vec2(.0), vec2(.22), k) * smoothstep(vec2(2.), vec2(.3), age) * step(vec2(0.), age);
        float damp = max(wt.x, wt.y) * smoothstep(-.03, .0, fe) * land;
        wet = max(wet, damp);
        al *= 1. - .34 * damp * (1. - mu);
        // Am Hang läuft das Wasser ab: Nur flacher Sand spiegelt
        float dry = .26 * land * smoothstep(.18, .60, st);
        ro = mix(mix(ro, .38 + dry, damp), .32 + dry, wash);
        al = mix(al, al * .78 + SEAS * .04, wash);
        al = mix(al, vec3(.70, .75, .76) * (.74 + .34 * w2.g), suds * .9);
        ro = mix(ro, .8, suds);
        g.g *= 1. - .5 * wash;
        rb *= 1. - .5 * wash;
        wash *= (1. - suds) * smoothstep(1.2, .4, st) * (.25 + .75 * smoothstep(.0, .7, k.x)); // oben dünn; an steilem Fels rinnt es nur herab
      }
      // Spülsaum: Schaumreste an der nassen Marke, Tang und Muscheln an der letzten Hochwasserlinie
      float rim = ramp(.014, .002, abs(h - wl + .010 + j * .035)) * sa * (1. - rk) * (1. - mu) * ramp(.018, .046, h - lv);
      al = mix(al, vec3(.60, .58, .52), rim * ramp(.525, .725, e.b) * .55);
      float tg = ramp(.018, .002, abs(h - .172 + j * .06)) * ramp(.53, .77, s.r) * step(lv, h) * (1. - rk) * (1. - rw);
      al = mix(al, DARK * .5, tg * ramp(.418, .562, n4) * .8);
      al = mix(al, vec3(.70, .66, .58), ramp(.075, .040, e.b) * ramp(.092, .028, abs(h - .15)) * ramp(.53, .77, s.r) * step(lv, h) * (1. - ramp(.011, .024, px)));

      // ---- Pfützen, die nach dem Ablaufen stehen bleiben ----
      float hol = ramp(.989, .936, sk.z) * .10; // in Mulden eher
      float pu = mu * (1. - rw) * ramp(.59 - .05 * uS.y, .625, 1. - (c.r * .35 + b.r * .65) + hol + .10 * pr - .030 * ra * ri * con + (.4 - g.h) * .08) * step(lv, h) * ramp(.376, .184, st);
      pu = max(pu, rain * ramp(.588, .652, n2 * .55 + c.r * .45 + (.45 - g.h) * .30) * (1. - ramp(.138, .282, st)) * (.25 + .75 * max(rw, tw)));
      al = mix(al, al * mix(.30, .55, ramp(.46, .94, pu)) + SEAS * .04, pu);
      ro = mix(ro, .06, pu);

      // ---- Schnee: Gipfel, Arktis, Wetter ----
      vec3 n = normalize(n0 - (vec3(g.g.x, 0., g.g.y) * n0.y + rb) * (1. - pu));
      // Auf Gipfeln bleibt er oben auf allem liegen, was nicht senkrecht ist, weiter unten nur in den Rinnen
      float up = n0.y, sl = h - uF.x + (a.r - .5) * .16 + j * .26 + i4 * .24, gm = gu * ramp(.14, .46, m.b);
      float white = grid.w, sn = ramp(-.042, .262, sl - gm * .16) * ramp(.368, .592, up + i4 * .24 - gm * .12 + clamp(sl, 0., .5) * .40);
      sn = max(sn, uF.y * ramp(.542, .718, up + j * .3 - gm * .15) * ramp(.252, .348, h + j * .06)) * (1. - .85 * uF.y * rw) * (1. - .55 * uF.y * tw);
      sn = max(sn, wea.x * ramp(.49, .81, up) * ramp(.274, .546, n3 + up * .32) * ramp(-.012, .052, h - lv) * (1. - .5 * rw) * (1. - .62 * sa * (1. - .6 * ramp(.47, .63, n2 * .5 + b.r * .5))));
      if (sn > .003) {
        Mat m1 = plain(M_SNOW, p, .55);
        vec2 vw = SPARE((textureGrad(tWave, rot(p) * vec2(.055, .15) + .2, rot(gX) * vec2(.055, .15), rot(gY) * vec2(.055, .15)).rg - .5) * (1. - .6 * ramp(.35, .75, st)), vec2(0.)); // Verwehungen, vom Wind gereckt
        float dr = b.g * .45 + n2 * .25 + m1.h * .3 * con + .15 + dot(vw, vec2(.5, .35));
        sn *= 1. - uF.y * .75 * ramp(.614, .726, a.g * .45 + n3 * .35 + (1. - dr) * .30) * (1. - ramp(.54, .86, wea.x));
        sn = over(sn, .25 - g.h * .5);
        vec3 sw = CAP * mix(vec3(.38, .47, .62), vec3(.60, .615, .635), smoothstep(.35, .72, dr)) * tone(m1, .7);
        al = mix(al, sw, sn);
        ro = mix(ro, m1.ro, sn);
        n = normalize(mix(n, normalize(n0 - vec3(m1.n.x * con + vw.x * .62, 0., m1.n.y * con + vw.y * .62)), sn));
        g.ao = mix(g.ao, 1., sn);
        white = max(white, sn);
      }
      al = mix(al, vec3(.40, .27, .14), wea.y * .42 * up * (1. - sn));

      // ---- Unter Wasser: Farbe schluckt der Weg durchs Wasser, darüber tanzt das Lichtnetz ----
      float sub = smoothstep(.0, .012, d), ca = 0., ao = sk.z * mix(1., g.ao, .8);
      if (d > 0.) {
#if TIER < 2
        al *= exp(-(path(vP, v, lv) + d * .8) * uK); // sonst färbt das Wasser selbst, siehe sea.js
#endif
        ro = 1.;
        ca = net(p, d);
        // Kanten im Grund verschwimmen, je tiefer sie liegen
        float mild = smoothstep(.05, .50, d);
        n = normalize(mix(n, vec3(0., 1., 0.), mild * .8));
        ao = mix(ao, 1., mild * .9);
      }
      // ---- Lava: treibt langsam unter der Kruste, die Glut pulst ----
      vec3 glow = vec3(0.);
      if (uF.z > 0. && h > .2) {
        float hot = a.r * .55 + b.r * .25 + n3 * .20;
        float rv = ramp(.758, .902, wy.b + i4 * .20) * ramp(.434, .546, hot) * step(.1, m.b); // Rinnsal in der Kerbe
        float ma = max(max(ramp(.585, .705, hot) * ramp(.385, .665, m.b), ramp(.71, .79, hot) * .8) * mix(1., ramp(-.008, .088, bh + j * .06), .85 * ramp(.34, .66, m.b)), rv) * (1. - tw) * (1. - fo) * (1. - rw) * (1. - ramp(.41, .49, m.a));
        if (ma > .01) {
          Mat m1 = plain(M_LAVA, p + vec2(.004, .002) * eye.w, .62);
#if TIER == 0
          // Das Kleinrelief kennt keine Risse: Sie laufen dort, wo zwei Rauschen ihre Mitte kreuzen
          m1.h = .15 * m1.h + .85 * ramp(.0, .13, min(abs(fine(p + vec2(.004, .002) * eye.w, .34).r - .5), abs(fine(rot(p), .43).g - .5) * 1.2));
#endif
          float pul = .72 + .28 * sin(eye.w * .9 + n2 * 9.), la = max(ramp(.275, .075, m1.h) * ramp(.35, .75, ma), rv * ramp(.71, .39, m1.h)), ember = ramp(.573, .197, m1.h) * ma;
          float k = over(ma, m1.h - .35);
          al = mix(al, DARK * m1.c * .7, k * .9) * (1. - .6 * ember);
          n = normalize(mix(n, normalize(n0 - vec3(m1.n.x, 0., m1.n.y) * .8), k * .8));
          glow = (vec3(1., .15, .02) * ember * .20 + mix(vec3(1., .16, .015), vec3(1., .46, .10), ramp(.55, .95, la)) * la * 1.9) * pul * uF.z;
        }
        glow += g.c * vec3(1., .22, .04) * ramp(.48, .72, hot) * m.b * (.15 + .5 * sunC.w) * uF.z; // Widerschein
      }
      vec3 col = lit(al, n, vP, ro, 0., ao) + glow;
#if TIER > 0
      // Streulicht füllt Schatten im Wasser auf: Sonst stehen dort harte Stufen
      float fill = .5 * smoothstep(.02, .30, d) * smoothstep(1.1, .7, d);
#else
      const float fill = 0.;
#endif
      // Himmel in Pfützen und auf nassem Schlick
      float gz = 0.; // Glitzern
      if (pu + wash + wet * mu > .01) {
        vec2 zi = (textureLod(tNoise, p * .42 + eye.w * .012, 1.).rg - .5) * (.05 + .06 * length(wind.xy));
        vec3 rf = reflect(-v, normalize(vec3(-sk.x * .3 + zi.x, 1., -sk.y * .3 + zi.y)));
        col += env(rf, .10) * (max(pu, wash * .36) * (.17 + .8 * pow(1. - max(v.y, .05), 4.)) + wet * mu * (1. - pu) * .06) * (1. - sub);
        gz = pow(max(dot(normalize(v + sun.xyz), normalize(vec3(zi.x * 3., 1., zi.y * 3.))), 0.), 400.) * pu * .5 * (1. - sub);
      }
      // Glitzern, Lichtnetz und Streulicht teilen sich einen Schatten: Jeder weitere Aufruf macht das Übersetzen spürbar länger
      if (ca != 0. || fill > 0. || gz > .001) {
        float s1 = shadow(vP, vec3(0., 1., 0.)) * cloud(p);
        col += sunC.rgb * (al * max(sun.y, 0.) * (s1 * ca + (1. - s1) * fill) + gz * s1);
      }
      // Fensterlicht auf dem Pflaster
      col += vec3(1., .55, .22) * .16 * tw * sunC.w * ramp(.39, .71, b.g) * (1. - sub);
      col = mix(hexes(col, vP.xz, white), col, sub);
#if TIER > 1
      o = vec4(mix(haze(fow(col, vP.xz), vP), col, sub), 1.); // was unter Wasser liegt, deckt dort das Wasser zu
#else
      o = vec4(haze(fow(col, vP.xz), vP), 1.);
#endif
    }`;
  // Schatten und Tiefendurchlauf
  const CAST_FS = `out vec4 o; void main() { o = vec4(1.); }`;

  // Schnittkanten: Erdschichten wie in einem Lehrmodell, glatt geschnitten und lackiert. Das Licht des Kartenzimmers fällt von vorn darauf.
  const CUT_VS = `
    layout(location = 0) in vec4 aP; // Spalte, Zeile, oben 1 | unten 0, Seite 0 W · 1 O · 2 N · 3 S
    uniform vec4 uG;
    invariant gl_Position;
    out vec3 vP; out float vT; flat out vec3 vN;
    void main() {
      float h = texelFetch(tHeight, ivec2(aP.xy), 0).r;
      vP = vec3(uG.x + aP.x * uG.z, aP.z > .5 ? h : ${BASE.toFixed(2)}, uG.y + aP.y * uG.w);
      vT = h;
      vN = aP.w < .5 ? vec3(-1., 0., 0.) : aP.w < 1.5 ? vec3(1., 0., 0.) : aP.w < 2.5 ? vec3(0., 0., -1.) : vec3(0., 0., 1.);
      gl_Position = VP * vec4(vP, 1.);
    }`;
  const ROOM = `
    /** Weiches Licht des Zimmers auf senkrechten Flächen: Tageslicht von schräg vorn, nachts die Lampe. */
    vec3 room(vec3 n) {
      float f = max(dot(n, normalize(vec3(.35, .55, .76))), 0.), r = max(dot(n, normalize(vec3(.95, .3, -.1))), 0.);
      return skyC.rgb * .55 + sunC.rgb * (.20 * f + .10 * r) + vec3(1., .62, .32) * (.05 + .40 * sunC.w) * (.35 * f + r);
    }
  `;
  const CUT_FS = `${COMMON}${PROBE}${ROOM}
    uniform vec3 uE[4]; // Mutterboden, Erde, Lehm, Fels
    in vec3 vP; in float vT; flat in vec3 vN; out vec4 o;
    void main() {
      bool sx = abs(vN.x) > .5;
      vec2 q = vec2(sx ? vP.z : vP.x, vP.y), dx = dFdx(q), dy = dFdy(q);
      vec4 a = nz(q * vec2(.11, .5)), b = nz(q * vec2(.6, .9)), c = nz(q * 1.9), g = nz(q * vec2(.05, .02) + .5);
      float px = max(length(dx), length(dy)), t = vT - vP.y, land = smoothstep(.18, .30, vT), k = (g.r - .5) * .34 + (a.r - .5) * .14 - vP.y;
      // Erde, darüber Mutterboden mit Wurzeln und Grasnarbe
      Mat m1 = probe(M_SOIL, q * 1.1, dx * 1.1, dy * 1.1);
      vec3 al = uE[1] * m1.c * (.80 + .40 * b.g);
      vec2 gn = m1.n * .5;
      float hu = smoothstep(.105, .070, t + (b.g - .5) * .06) * land, wu = abs(fract(q.x * 7. + b.g * 2.4 + c.g * .5) - .5) * .143;
      al = mix(al, uE[0] * m1.c * (.7 + .5 * c.g), hu);
      al = mix(al, uE[2] * .9, smoothstep(.006 + px, .001, wu) * smoothstep(.26, .10, t + (c.g - .5) * .2) * step(.02, t) * land * .6);
      al = mix(al, mix(GRASS, PALE, c.g) * (.7 + .6 * c.g), smoothstep(.030 + .030 * (c.g - .5), .012, t) * land);
      al = mix(SAND * .82 * (.8 + .3 * c.g), al, max(land, smoothstep(.06, .11, t + (b.g - .5) * .06)));
      // Lehm mit Steinen, Kiesband
      float le = smoothstep(.10, .15, k), kb = smoothstep(.36, .39, k + (c.g - .5) * .03) * smoothstep(.54, .50, k + (b.g - .5) * .05);
      al = mix(al, uE[2] * mix(vec3(1.), m1.c, .6) * (.84 + .30 * b.g) * (.94 + .10 * sin((k + b.r * .05) * 90.)), le);
      Mat m2 = probe(M_GRAVEL, q * 1.5, dx * 1.5, dy * 1.5);
      al = mix(al, mix(uE[2], uE[3], .6) * m2.c, kb);
      gn = mix(gn, m2.n * .5, kb);
      // Fels in gebrochenen Bänken
      float rk = smoothstep(.66, .69, k + (b.r - .5) * .16 + (c.g - .5) * .03);
      vec2 u = vec2(q.x, q.y + (a.g - .5) * .20) * .80;
      Mat m3 = probe(M_CLIFF, u, dx * .8, dy * .8);
      al = mix(al, uE[3] * m3.c * (.78 + .50 * nz(vec2(q.y * .9 + a.g * .3, .7)).g), rk);
      gn = mix(gn, m3.n * .6, rk);
      al = mix(al, uE[1] * .62, smoothstep(.028, .0, abs(k - .69 + (b.r - .5) * .16)) * .8); // Fuge zwischen Lehm und Fels
      // Grundwasser: vom Kiesband an ist alles feucht
      float gw = smoothstep(.42, .47, k + (b.g - .5) * .02);
      al *= mix(vec3(1.), vec3(.66, .74, .80), gw);
      vec3 n = normalize(vN - (sx ? vec3(0., gn.y, gn.x) : vec3(gn, 0.)) * .5), v = normalize(eye.xyz - vP), l1 = vec3(.35, .55, .76);
      float dep = smoothstep(${BASE.toFixed(2)}, ${(BASE + 1.2).toFixed(2)}, vP.y);
      vec3 col = al * room(n) * mix(.42, 1., dep);
      // Lack: glatter Schimmer über dem gemalten Relief
      vec3 w = normalize(vN + vec3((a.g - .5) * .05, (b.r - .5) * .04, (a.r - .5) * .05));
      float hv = max(dot(w, normalize(v + l1)), 0.);
      col += (pow(hv, 60.) * .10 + pow(hv, 12.) * .035) * (sunC.rgb + skyC.rgb) * dep;
      col += env(reflect(-v, w), .35) * (.03 + .25 * pow(1. - max(dot(v, w), 0.), 5.)) * .5;
      vec2 p = clamp(vP.xz, uX.xy + .5, uX.zw - .5);
      o = vec4(fow(col, p), 1.);
    }`;
  return { BASE, GRID, COAST, TURF, COMMON, ROOM, LOT, VS: GROUND_VS, FS: GROUND_FS, CAST_FS, CUT_VS, CUT_FS };
})();
