// Werkstoffe: Gras, Fels, Beton, Holz, Lack … als kachelbare Bilder, beim Start auf der Grafikkarte gebacken.
//
// Zwei Bildstapel mit je einer Schicht je Werkstoff (Reihenfolge: GLSL.MATS, im Shader M_GRASS …):
//   tMatA: rgb Farbe als Faktor (.5 = Grundfarbe unverändert, im Mittel genau .5), a Höhe 0..1
//   tMatN: rg Neigung der Oberfläche (.5 = eben), b Rauheit, a Fugen (0 tief drin … 1 frei)
// Gelesen werden sie mit mat(), mat2x() und tilt() aus glsl.js. In der Güte low gibt es keine: Dort ist jede Schicht glatt.
//
// Ablauf: Zuerst entsteht ein Vorrat: Rauschen in vier Größen, Zellen, Halme, Blätter und Reet, alles kachelbar. Daraus setzt jede
// Schicht mit wenigen Zugriffen ihre Farbe in natürlichen Tönen und ihre Höhe zusammen, doppelt so fein wie nötig. pFin macht die Farbe
// zum Faktor, leitet Neigung und Fugen aus der Höhe ab und schreibt alle Bildstufen einzeln.
// Beim Start entsteht alles in einem Zug. Wechselt die Güte im Spiel, kommen zuerst die kleinen Stufen aller Schichten, die großen folgen
// in Streifen, einer je Bild.
const Mats = (() => {
  const { MATS } = GLSL;
  // Alles, was auch ohne den Vorrat geht. uN hält Schleifen offen: Mit fester Grenze rollt der Übersetzer sie aus und braucht Sekunden
  const KIT = `
    in vec2 uv;
    uniform int uL, uN;     // Schicht · 99
    uniform vec2 uS;        // Streifen: Höhe, Versatz
    uniform sampler2D tRnd; // 256 × 256 Zufallszahlen
    #define S smoothstep
    const float TAU = 6.2831853;
    float sat(float x) { return clamp(x, 0., 1.); }
    /** Zufall je Gitterpunkt c, der sich nach n Punkten wiederholt. */
    vec3 rnd(ivec2 c, ivec2 n, int s) {
      c -= n * ivec2(floor(vec2(c) / vec2(n)));
      return texelFetch(tRnd, (c + ivec2(s * 37, s * 101)) & 255, 0).xyz;
    }`;
  // Vorrat: 0 Rauschen, 1 Zellen (Gleitkomma) · 2 Halme, 3 Blätter, 4 Reet (acht Bit)
  const SEED = `
    out vec4 o;
    /** Gradientenrauschen um 0, n Zellen je Kachel. */
    float gn(vec2 q, ivec2 n, int s) {
      vec2 p = q * vec2(n), i = floor(p), f = p - i, u = f * f * f * (f * (f * 6. - 15.) + 10.);
      ivec2 c = ivec2(i);
      return mix(mix(dot(rnd(c, n, s).xy * 2. - 1., f), dot(rnd(c + ivec2(1, 0), n, s).xy * 2. - 1., f - vec2(1., 0.)), u.x),
        mix(dot(rnd(c + ivec2(0, 1), n, s).xy * 2. - 1., f - vec2(0., 1.)), dot(rnd(c + 1, n, s).xy * 2. - 1., f - 1.), u.x), u.y) * 1.6;
    }
    /** Zelle, in der q liegt: Abstand zum Rand (in Zellen), Nummer. */
    vec2 cell(vec2 q, int n, int s) {
      vec2 p = q * float(n), f = fract(p), v0 = vec2(0.);
      ivec2 c = ivec2(floor(p)), g = ivec2(0);
      float m = 9., e = 9.;
      for (int i = 0; i < min(9, uN); i++) {
        ivec2 k = ivec2(i % 3, i / 3) - 1;
        vec2 v = vec2(k) + rnd(c + k, ivec2(n), s).xy - f;
        if (dot(v, v) < m) m = dot(v, v), v0 = v, g = k;
      }
      for (int i = 0; i < min(25, uN); i++) {
        ivec2 k = g + ivec2(i % 5, i / 5) - 2;
        vec2 v = vec2(k) + rnd(c + k, ivec2(n), s).xy - f, w = v - v0;
        float l = dot(w, w);
        if (l > 1e-5) e = min(e, dot(.5 * (v + v0), w) * inversesqrt(l));
      }
      c = (c + g + n) % n;
      return vec2(e, float(c.y * n + c.x));
    }
    /** Gestreute Halme und Blätter, einer je Zelle: Länge, Breite, Krümmung, Richtung a ± w, fat 0 Halm … 1 Blatt.
        Der oberste gewinnt: x Rang (0: keiner), y quer 0..1, z längs 0..1, w Zufall. */
    vec4 straw(vec2 q, ivec2 n, float len, float wid, float bend, vec2 a, float fat, int s) {
      vec2 p = q * vec2(n);
      ivec2 c = ivec2(floor(p));
      vec4 b = vec4(0.);
      for (int i = 0; i < min(25, uN); i++) {
        ivec2 k = c + ivec2(i % 5, i / 5) - 2;
        vec3 r = rnd(k, n, s), t = rnd(k, n, s + 77);
        float an = a.x + (r.z - .5) * a.y, l = len * (.6 + .6 * t.x);
        vec2 d = p - vec2(k) - r.xy, u = vec2(cos(an), sin(an));
        float z = dot(d, u) / l;
        if (z < 0. || z > 1.) continue;
        float w = wid * (.7 + .6 * t.z) * mix(sqrt(1. - z) * S(-.05, .2, z), pow(sin(z * 3.1416), .75), fat),
          y = dot(d, vec2(-u.y, u.x)) - bend * (t.y - .5) * z * z * l;
        if (abs(y) > w) continue;
        float m = .02 + .58 * t.x + .4 * z;
        if (m > b.x) b = vec4(m, y / w * .5 + .5, z, fract(r.z * 9.7 + t.y));
      }
      return b;
    }
    void main() {
      vec2 q = vec2(uv.x, uv.y * uS.x + uS.y);
      o = vec4(0.);
      if (uL == 0) for (int i = 0; i < min(4, uN); i++) o += gn(q, ivec2(4 << i), 1 + i) * vec4(equal(ivec4(i), ivec4(0, 1, 2, 3)));
      else if (uL == 1) for (int i = 0; i < min(2, uN); i++) { vec2 c = cell(q, i == 0 ? 5 : 16, 5 + i); o += i == 0 ? vec4(c, 0., 0.) : vec4(0., 0., c); }
      else {
        bool lf = uL == 3, re = uL == 4;
        o = straw(q, re ? ivec2(24, 8) : ivec2(12), lf ? .95 : 1.65, lf ? .27 : re ? .22 : .10, lf ? .8 : re ? .1 : 1.6, re ? vec2(-1.5708, .16) : vec2(0., TAU), lf ? 1. : 0., 10 * uL);
      }
    }`;
  // Werkzeug der Schichten. k zählt überall, wie oft der Vorrat in die Kachel passt, und muss ganzzahlig sein
  const USE = `
    out highp uvec4 o;
    uniform sampler2DArray tSt, tBl; // Vorrat
    vec3 C = vec3(.5); // Farbe in natürlichen Tönen
    float H = .5, D = -1., Ro = .8, Ao = 1.; // Höhe, Relief (falls anders als die Höhe), Rauheit, Fugen
    vec3 rgb(int h) { vec3 c = vec3((h >> 16) & 255, (h >> 8) & 255, h & 255) / 255.; return c * c; }
    /** Rauschen um 0 (meist ±.5): 4k, 8k, 16k und 32k Zellen je Kachel. */
    vec4 oct(vec2 q, vec2 k, float s) { return textureLod(tSt, vec3(q * k + s * vec2(.37, .71), 0.), 0.); }
    /** Wolken 0..1 aus acht Lagen, Mittel .5. */
    float fbm(vec2 q, vec2 k, float s) {
      return sat(.5 + dot(oct(q, k, s), vec4(.60, .34, .19, .10)) + dot(oct(q, k * 16., s + .5), vec4(.056, .031, .018, .010)));
    }
    /** Grate 0..1: helle Adern auf dunklem Grund. */
    float ridge(vec2 q, vec2 k, float s) { vec4 r = max(1. - abs(oct(q, k, s)) * 2.4, 0.); return dot(r * r, vec4(.50, .27, .15, .08)); }
    vec2 warp(vec2 q, vec2 k, float a, float s) { return q + a * oct(q, k, s).rg; }
    /** Zelle: d Abstand zur Mitte, e Abstand zum Rand, v Weg zur Mitte (alles in Zellen), r Zufall. 5k oder 16k Zellen je Kachel. */
    struct Cell { float d, e; vec2 v; vec3 r; };
    Cell cells(vec2 q, float k, float n, int s) {
      vec2 p = q * k, f = fract(p);
      bool g = n > 9.;
      int w = textureSize(tSt, 0).x;
      vec4 t = textureLod(tSt, vec3(f, 1.), 0.), u = texelFetch(tSt, ivec3(ivec2(f * float(w)) & (w - 1), 1), 0);
      int id = int(g ? u.w : u.y);
      ivec2 c = ivec2(id % int(n), id / int(n));
      vec2 v = (vec2(c) + rnd(c, ivec2(n), g ? 6 : 5).xy) / n - f;
      v -= floor(v + .5);
      vec2 z = floor(p + v); z -= k * floor(z / k);
      Cell o;
      o.v = v * n; o.d = length(o.v); o.e = g ? t.z : t.x;
      o.r = texelFetch(tRnd, ivec2(id + 19 * s, int(z.x) * 7 + int(z.y) * 31 + s * 13) & 255, 0).xyz;
      return o;
    }
    /** Gewölbter Stein in seiner Zelle: 0 Rand … 1 Mitte. */
    float dome(Cell c, float gap) { float t = 1. - sat((c.e - gap) / (c.e - gap + c.d + 1e-4)); return c.e < gap ? 0. : sqrt(max(0., 1. - t * t)); }
    /** Halm (t 0), Blatt (1) oder Reet (2) an der Stelle q: x Rang (0: keiner), y quer -1..1, z längs 0..1, w Zufall. i: Lage. */
    vec4 blade(int t, vec2 q, float k, int i) {
      vec2 p = q * k + vec2(.377, .713) * float(i);
      if (t < 2 && (i & 1) == 1) p = p.yx;
      int w = textureSize(tBl, 0).x;
      vec4 b = texelFetch(tBl, ivec3(ivec2(fract(p) * float(w)) & (w - 1), t), 0);
      return vec4(b.x, b.y * 2. - 1., b.zw);
    }
    /** Gebrochene Flächen 0..1: verläuft über Dreiecken gerade und knickt dazwischen. n Zellen je Kachel, gerade Zahlen. */
    float facet(vec2 q, ivec2 n, int s) {
      vec2 p = q * vec2(n);
      ivec2 c = ivec2(floor(p)), m = ivec2(((c.x + c.y) & 1) * -2 + 1, 1);
      vec2 f = p - vec2(c);
      if (m.x < 0) f.x = 1. - f.x, c.x++;
      float a = rnd(c, n, s).x, b = rnd(c + m * (f.x > f.y ? ivec2(1, 0) : ivec2(0, 1)), n, s).x, d = rnd(c + m, n, s).x;
      return a + (b - a) * max(f.x, f.y) + (d - b) * min(f.x, f.y);
    }
    /** Schichten in v: x Abstand nach unten, y nach oben (in Schichten), z Zufall, w Nummer. j: wie ungleich hoch. */
    vec4 bands(float y, int n, float j, int s) {
      float p = y * float(n), i = floor(p);
      float a = i + (rnd(ivec2(int(i), 0), ivec2(n, 1), s).x - .5) * j, b = i + 1. + (rnd(ivec2(int(i) + 1, 0), ivec2(n, 1), s).x - .5) * j;
      if (p < a) { b = a; i -= 1.; a = i + (rnd(ivec2(int(i), 0), ivec2(n, 1), s).x - .5) * j; }
      else if (p > b) { a = b; i += 1.; b = i + 1. + (rnd(ivec2(int(i) + 1, 0), ivec2(n, 1), s).x - .5) * j; }
      return vec4(p - a, b - p, rnd(ivec2(int(i), 0), ivec2(n, 1), s + 1).y, i - float(n) * floor(i / float(n)));
    }`;

  // Name: [Relief (Tiefe als Anteil der Kachel), Fugen (wie dunkel es zwischen hohen Stellen wird), Höhe von, bis (auf 0..1 gestreckt), Text]
  const L = {
    // Halme in neun Lagen, jede höher als die vorige; dazwischen sieht man bis auf die Erde
    grass: [0.03, 1, 0.09, 0.77, `
      float cl = fbm(q, vec2(1.), .1), w = fbm(q, vec2(2.), .6);
      C = mix(rgb(0x2a2114), rgb(0x34401a), w) * (.6 + .5 * cl); H = .12 * cl; Ro = .95;
      for (int i = 0; i < min(9, uN); i++) {
        float f = float(i) / 8.;
        vec4 b = blade(0, q, i < 3 ? 3. : 2., i);
        float h = .08 + .42 * f + .34 * b.z + .10 * b.x + .36 * (cl - .5);
        if (b.x <= 0. || h < H) continue;
        H = h;
        vec3 k = mix(rgb(0x3a551e), rgb(0x86a046), sat(b.z * .75 + .4 * b.w - .1));
        k = mix(k, rgb(0xb3a25e), .7 * step(.9, fract(b.w * 7.3))); // dürr
        C = k * (.80 + .40 * fract(b.w * 13.7)) * (1. - .3 * b.y * b.y + .14 * b.y) * (.46 + .54 * S(0., .5, b.z + .7 * f));
        Ro = .72;
      }
      C *= .86 + .28 * w;`],
    // Wiese: dazwischen Kräuter mit breiten Blättern, dürre Stängel, winzige Blüten
    meadow: [0.035, 1, 0.12, 0.85, `
      float cl = fbm(q, vec2(1.), .3), w = fbm(q, vec2(2.), .8);
      C = mix(rgb(0x2c2416), rgb(0x3a451e), w) * (.6 + .5 * cl); H = .12 * cl; Ro = .95;
      for (int i = 0; i < min(10, uN); i++) {
        float f = float(i) / 9.;
        bool lf = i % 4 == 2;
        vec4 b = blade(lf ? 1 : 0, q, lf || i < 3 ? 3. : i == 9 ? 1. : 2., i + 20);
        float h = .08 + .40 * f + .36 * b.z + .10 * b.x + .4 * (cl - .5);
        if (b.x <= 0. || h < H) continue;
        H = h;
        vec3 k = mix(rgb(0x3f5822), rgb(0x8ea34e), sat(b.z * .75 + .4 * b.w - .1));
        k = mix(k, rgb(0xb7a56c), .8 * step(.82, fract(b.w * 7.3)));
        if (lf) k = mix(rgb(0x486c30), rgb(0x86a458), b.w) * (1. - .4 * S(.2, .03, abs(b.y)));
        C = k * (.80 + .40 * fract(b.w * 13.7)) * (1. - .3 * b.y * b.y + .14 * b.y) * (.46 + .54 * S(0., .5, b.z + .7 * f));
        Ro = .74;
      }
      C *= .86 + .28 * w;
      Cell m = cells(q, 1., 16., 3);
      float a = atan(m.v.y, m.v.x), p = (.11 + .09 * m.r.y) * (1. + .2 * cos(a * (m.r.x > .5 ? 8. : 5.) + TAU * m.r.y));
      if (m.r.z > .95 - .28 * S(.5, .7, cl) && m.d < p) {
        C = (m.r.x > .8 ? vec3(.24, .20, .088) : m.r.x > .4 ? vec3(.29, .38, .088) : vec3(.29, .34, .030)) * (.7 + .3 * m.d / p); // heller als doppelt geht nicht
        if (m.d < .32 * p) C = vec3(.27, .22, .02);
        H = .95;
      }`],
    // Erde: Krumen in drei Größen, Steinchen, Wurzelfäden
    soil: [0.045, 1.1, 0.19, 0.71, `
      vec2 w = warp(q, vec2(2.), .02, .2);
      float b = fbm(w, vec2(1.), .3), g = fbm(q, vec2(9.), .7), fa = facet(w, ivec2(18), 4);
      Cell a = cells(w, 1., 16., 1), d = cells(warp(q, vec2(5.), .008, .5), 2., 16., 2), e = cells(q, 5., 16., 3);
      bool st = a.r.z > .94;
      float ka = dome(a, .05) * (st ? 1. : S(.3, .9, a.r.z)), kd = dome(d, .04) * (.25 + .75 * d.r.z), ke = dome(e, .0) * e.r.z;
      H = .34 * b + .16 * fa + .30 * ka + .22 * kd + .10 * ke + .12 * (g - .5);
      C = mix(rgb(0x3a2a1e), rgb(0x86694c), S(.15, .85, H)) * (.80 + .4 * mix(a.r.x, d.r.x, .6)) * (.84 + .32 * g);
      C = mix(C, rgb(0x5a4f42), .45 * S(.55, .75, fbm(q, vec2(1.), .77)));
      if (st) C = mix(rgb(0x6a5e4e), rgb(0x8e7e68), a.r.x) * (.55 + .5 * ka) * (.8 + .4 * g);
      vec4 s = blade(0, q, 1., 3);
      if (s.x > 0. && fract(s.w * 5.3) > .85 && abs(s.y) < .3) { H += .12; C = mix(rgb(0x6f5638), rgb(0x9a7f5c), s.w); }
      Ro = .97 - .12 * S(.7, 1., H);`],
    // Waldboden: Humus, Nadeln, Laub in sechs Lagen, dazwischen Moos aus winzigen Trieben, Zweige
    forest: [0.04, 1.1, 0.13, 0.8, `
      float b = fbm(q, vec2(1.), .2), g = fbm(q, vec2(12.), .4), mo = S(.50, .62, fbm(q, vec2(2.), .83) + .16 * (g - .5));
      C = mix(rgb(0x211910), rgb(0x4c3b29), b) * (.7 + .6 * g); H = .18 * b + .10 * g; Ro = .93;
      for (int i = 0; i < min(13, uN); i++) {
        bool lf = i > 2 && i < 9, ms = i > 8; // Nadeln, Laub, Moos
        float f = float(i) / 8.;
        vec4 s = blade(lf ? 1 : 0, q, !lf ? 5. : i % 2 == 0 ? 2. : 3., i + 40);
        float h = ms ? .34 + .05 * float(i - 9) + .20 * s.z + .18 * mo + .24 * (b - .5) : .12 + .44 * f + (lf ? .14 * s.x + .16 * s.y * s.y + .05 * sin(s.z * 9. + s.w * 6.) : .06 * s.x) + .2 * (b - .5);
        if (s.x <= 0. || (lf && fract(s.w * 5.7) < .35) || (ms && mo < .1 + .8 * fract(s.w * 7.9)) || h < H) continue;
        H = h;
        vec3 k = mix(mix(rgb(0x5a3a1e), rgb(0x946636), s.w), mix(rgb(0x744228), rgb(0xa5844c), fract(s.w * 3.1)), step(.5, fract(s.w * 11.)));
        C = lf ? k * (1. - .35 * S(.16, .03, abs(s.y))) * (.8 + .3 * S(-.6, 1., s.y)) * (.86 + .14 * sin((s.z * 9. - abs(s.y) * 1.6) * 3.)) * (.75 + .5 * fract(s.w * 17.))
          : ms ? mix(rgb(0x33401a), rgb(0x7c8a40), sat(s.z + .3 * s.w - .1)) * (.8 + .4 * g) : mix(rgb(0x5b3d20), rgb(0x9a7444), s.w);
      }
      vec4 z = blade(0, q, 1., 81);
      if (z.x > 0. && fract(z.w * 5.3) > .82) { float t = sqrt(1. - z.y * z.y); H = max(H, .74 + .2 * t); C = mix(rgb(0x4a3a2c), rgb(0x857058), z.w) * (.5 + .6 * t); }`],
    // Sand: lange Windrippel mit steiler Leeseite, Körner, dunkle Schwerminerale in den Tälern
    sand: [0.016, 0.7, 0.09, 0.75, `
      vec4 a = oct(q, vec2(1.), .2), n = oct(q, vec2(12.), .3);
      float am = S(.25, .65, fbm(q, vec2(1.), .53)), b = fbm(q, vec2(1.), .9), g = n.b * .6 + n.a * .6;
      float f = fract(q.y * 12. + .50 * a.r + .22 * a.g + .08 * a.b), r = f < .68 ? f / .68 : (1. - f) / .32;
      r = r * r * (3. - 2. * r);
      H = .50 * r * (.25 + .75 * am) + .42 * b + .10 * g;
      C = mix(rgb(0xbfa579), rgb(0xe0ca9e), S(.15, .8, H)) * (1. + .30 * g) * (.94 + .12 * b);
      C = mix(C, rgb(0x9a7f5c), .30 * S(.35, .0, r) * am);
      Cell p = cells(q, 2., 16., 14);
      float s = .10 + .14 * p.r.y;
      if (p.r.z > .95 && p.d < s) { float t = sqrt(1. - p.d * p.d / s / s); H += .16 * t; C = mix(rgb(0x8d7a5e), rgb(0xe6dcc6), p.r.x) * (.7 + .35 * t); }
      Ro = .92;`],
    // Schlick: flache Rippel, Wasserfilm in den Mulden, Häufchen der Wattwürmer
    mud: [0.02, 0.6, 0.13, 0.77, `
      vec4 a = oct(q, vec2(1.), .7);
      float b = fbm(q, vec2(1.), .4), g = fbm(q, vec2(8.), .2), r = .5 + .5 * sin(TAU * (q.y * 8. + .55 * a.r + .25 * a.g));
      H = .10 + .34 * r * S(.25, .65, b) + .42 * b + .08 * (g - .5);
      Cell p = cells(q, 2., 5., 14);
      vec4 n = oct(q, vec2(3.), .9);
      float s = .12 + .16 * p.r.y, t = sat(1. - (p.d + .10 * n.b + .06 * n.a + .05 * n.g) / s), ka = p.r.z > .74 ? S(.0, .6, t) : 0.;
      float ri = abs(sin(9. * n.b + 7. * n.a + 5. * t)); // geringelte Würstchen
      H += ka * (.05 + .12 * t + .13 * ri * S(.1, .5, t));
      C = mix(rgb(0x524a3f), rgb(0x8b7f6d), S(.15, .85, H)) * (.88 + .24 * g);
      C = mix(C, rgb(0x6a6f6c), .35 * S(.55, .75, fbm(q, vec2(1.), .15)));
      Ro = mix(.16, .74, S(.25, .55, H));`],
    // Fels: Bruchflächen in vier Größen, in Stufen gebrochen, Risse, die sich verlaufen; Eisen, Flechten
    rock: [0.10, 1, 0.3, 0.74, `
      vec2 w = warp(q, vec2(1.), .07, .1) + .012 * oct(q, vec2(4.), .6).gb;
      float c = facet(w, ivec2(26, 22), 3), f = fbm(q, vec2(3.), .3), wo = oct(q, vec2(1.), .4).g;
      float h = .46 * facet(w, ivec2(4, 6), 1) + .26 * facet(w + .13, ivec2(12, 10), 2) + .15 * c + .07 * facet(q, ivec2(58), 4) + .10 * f;
      float t = h * 7. + .9 * wo;
      h = mix(h, (floor(t) + S(.0, .35, fract(t)) - .9 * wo) / 7., .5);
      vec4 a = oct(w, vec2(1.), .9), b = oct(w, vec2(2.), .35);
      float cr = max(S(.030, .004, abs(a.r)) * S(-.1, .15, a.g), .6 * S(.035, .005, abs(b.g)) * S(.0, .25, b.r));
      H = h - .16 * cr;
      C = mix(rgb(0x645e56), rgb(0xa09a8d), S(.2, .8, h)) * (.86 + .28 * c) * (.80 + .40 * f);
      C = mix(C, rgb(0x8f7a5e), .5 * S(.55, .75, fbm(q, vec2(1.), .23)));
      C = mix(C, rgb(0x6b6f72), .4 * S(.55, .75, fbm(q, vec2(1.), .61)));
      Cell l = cells(warp(q, vec2(8.), .012, .3), 1., 16., 9);
      C = mix(C, mix(rgb(0x9c9a7e), rgb(0xbab596), l.r.x), .5 * step(.72, l.r.z) * S(.42, .30, l.d + .3 * (f - .5)) * S(.3, .6, h));
      C *= 1. - .55 * cr;
      Ro = .90 - .12 * f;`],
    // Felswand: Bänke, unten unterhöhlt, von schrägen Klüften in Blöcke zerlegt, manche in dünne Lagen zerfallen; Bruchflächen, Wasserläufer
    cliff: [0.13, 1.1, 0.23, 0.84, `
      vec4 a = oct(q, vec2(1.), .2), j = oct(q, vec2(5., 7.), .3);
      float y = q.y + .044 * a.r + .022 * a.g + .010 * a.b + .006 * j.r + .004 * j.g, f = fbm(q, vec2(3.), .5);
      vec4 b = bands(y, 6, .95, 5), v = bands(q.x + b.z * .73 + .030 * a.b + .05 * a.g + .016 * j.b + (b.x - .5) * (b.z - .5) * .12, 4, .98, 30 + int(b.w));
      vec2 w = q + .016 * vec2(a.a, j.r) + .010 * j.gb;
      float t = b.x / (b.x + b.y), z = fract(v.z * 7.3 + b.z * 3.1), th = S(.50, .62, z + .5 * a.r); // Lage in der Bank, th: dünn geschichtet
      vec4 l = bands(y + .11 * b.z + .004 * j.b, 36, .95, 50);
      float fa = facet(w, ivec2(6, 8), 2), fb = facet(w, ivec2(16, 20), 3), fc = facet(w, ivec2(44, 50), 4), k = S(-.15, .30, a.b + .8 * a.a + .3 * (v.z - .5)); // k: wie offen die Kluft steht
      float ju = k * S(.045 + .06 * a.a, .0, min(v.x, v.y)), bu = S(.12, .0, b.x) + .6 * S(.06, .0, b.y);
      H = .30 * b.z + .14 * v.z * k + .34 * fa + .20 * fb + .07 * fc + .14 * f + .08 * S(.1, .8, t) + th * (.18 * (l.z - .5) - .08 * S(.2, .0, l.x)) - .16 * ju - .18 * bu;
      C = mix(mix(rgb(0x7a6c58), rgb(0xa0927a), b.z), rgb(0x85807a), .5 * step(.6, fract(b.z * 7.)));
      C *= (.68 + .58 * S(.2, 1., H)) * (.94 + .12 * v.z * k) * (.80 + .40 * f) * (.90 + .20 * fb) * (1. + th * .22 * (l.z - .5));
      C *= 1. - .30 * S(.55, .8, fbm(q, vec2(5., 1.), .17));
      C = mix(C, rgb(0x8a7256), .30 * S(.55, .8, fbm(q, vec2(1., 2.), .27)));
      C *= 1. - .35 * ju - .35 * min(bu, 1.);
      Ro = .92;`],
    // Kies: rundliche Steine in vier Lagen, der höchste liegt oben
    gravel: [0.05, 1.2, 0.2, 0.99, `
      float g = fbm(q, vec2(12.), .3), f = fbm(q, vec2(1.), .6);
      C = rgb(0x443b30) * (.7 + .6 * g); H = .10 * g;
      for (int i = 0; i < min(5, uN); i++) {
        float z = float(i);
        Cell c = cells(warp(q + .31 * z, vec2(4.), .008, z * .3), i < 2 ? 3. : i < 4 ? 2. : 1., 16., 11 + i);
        float t = dome(c, i < 2 ? .02 : .04 + .08 * c.r.y), h = .06 + .12 * z + (.24 + .06 * z) * pow(t, .8) + .10 * dot(c.v, c.r.yz - .5) + .06 * (g - .5);
        if (t <= 0. || c.r.z < (i < 2 ? .2 : i < 4 ? .45 : .80) || h < H) continue;
        H = h;
        vec3 k = mix(rgb(0x6e6860), rgb(0xa89e8f), c.r.x);
        k = mix(k, fract(c.r.z * 23.) > .5 ? rgb(0x8f7260) : rgb(0xc2baab), step(.76, fract(c.r.z * 9.)));
        C = k * (.50 + .55 * t) * (.8 + .4 * g);
      }
      C *= .9 + .2 * f;
      Ro = .84;`],
    // Pflaster: gewölbte Steine in versetzten Reihen, Sand und Moos in den Fugen
    cobble: [0.045, 1.3, 0.15, 0.92, `
      vec2 p = (q + .006 * oct(q, vec2(1.), .1).gb) * vec2(9., 10.);
      p.x += .5 * mod(floor(p.y), 2.);
      ivec2 c = ivec2(floor(p)), N = ivec2(9, 10);
      vec3 r = rnd(c, N, 3), r2 = rnd(c, N, 4);
      vec2 f = fract(p) - .5 - (r.xy - .5) * .04, h2 = vec2(.515, .505) - .05 * r2.xy;
      float an = (r.z - .5) * .12, wo = fbm(q, vec2(7.), .8), jo = fbm(q, vec2(12.), .9);
      f = mat2(cos(an), sin(an), -sin(an), cos(an)) * f;
      vec2 a = abs(f) / h2;
      float d = pow(pow(a.x, 3.6) + pow(a.y, 3.6), 1. / 3.6) + .06 * oct(q, vec2(3.), .5).b, t = S(1.0, .80, d);
      H = mix(.10 + .22 * jo, .5 + .34 * sqrt(max(0., 1. - d * d * .85)) + .16 * (r2.z - .5) + .14 * (wo - .5) + .10 * dot(f, r2.xy - .5), t);
      vec3 k = mix(rgb(0x6d6963), rgb(0xa39b8e), r2.z);
      k = mix(k, mix(rgb(0x8c6f5a), rgb(0x5d646c), step(.5, r2.x)), .55 * step(.62, r2.y));
      C = mix(mix(rgb(0x5a4b38), rgb(0x565c34), .8 * S(.50, .70, fbm(q, vec2(1.), .19))) * (.6 + .7 * jo), k * (.7 + .3 * S(1., .5, d)) * (.75 + .5 * wo), t);
      Ro = mix(.95, .60 + .25 * wo, t);`],
    // Schnee: Wehen, körnige Kruste, blaue Mulden
    snow: [0.022, 0.5, 0.14, 0.74, `
      vec2 w = warp(q, vec2(1.), .06, .1);
      vec4 n = oct(q, vec2(12.), .5);
      float a = ridge(w, vec2(1., 2.), .3), b = fbm(w, vec2(1.), .4), g = n.b * .5 + n.a * .6;
      Cell c = cells(q, 4., 16., 8);
      H = .42 * a + .55 * b + .08 * g + .05 * dome(c, .0);
      C = mix(rgb(0xb9cade), rgb(0xffffff), S(.15, .8, H)) * (1. + .08 * g);
      Ro = .74 - .28 * step(.93, c.r.z);`],
    // Lava: erstarrte Schollen mit Seilwülsten; Höhe 0 = Riss, darin glüht es
    lava: [0.09, 1, 0, 0.96, `
      vec2 w = warp(q, vec2(1.), .05, .1) + .012 * oct(q, vec2(4.), .2).rg;
      Cell a = cells(w, 1., 5., 5), b = cells(w, 1., 16., 6);
      float f = fbm(q, vec2(3.), .3), an = a.r.x * TAU, g = fbm(q, vec2(12.), .7);
      float ro = .5 + .5 * sin(dot(a.v, vec2(cos(an), sin(an))) * 30. + 6. * oct(q, vec2(1.), .8).g + 6. * a.r.y);
      float e = min(a.e, b.r.z > .6 ? b.e * .5 + .08 : 9.) / (.35 + 1.4 * fbm(q, vec2(1.), .9));
      H = S(.012, .10, e) * (1. - .30 * S(.035, .0, b.e + .02 * (g - .5))) * (.30 + .28 * S(.05, .4, a.e) + .16 * ro * S(.1, .3, a.e) + .20 * (a.r.z - .5) + .36 * (f - .5) + .10 * (g - .5) + .16);
      C = mix(rgb(0x332c29), rgb(0x6c645f), S(.15, .85, H)) * (.72 + .56 * g);
      C = mix(C, rgb(0x6b3522), .75 * S(.16, .02, e));
      Ro = .88 - .28 * ro * S(.4, .7, f);`],
    // Sichtbeton: Tafeln mit Ankerlöchern, Brettabdruck, Lunker, Läufer unter den Fugen
    concrete: [0.012, 0.9, 0.24, 0.74, `
      vec2 p = q * 2., c = fract(p);
      ivec2 id = ivec2(floor(p));
      vec3 r = rnd(id, ivec2(2), 3);
      vec4 bg = oct(q, vec2(1., 24.), .9), g4 = oct(q, vec2(9.), .4);
      float f = fbm(q, vec2(1.), .2), g = g4.b * .7 + g4.a * .6, j = min(min(c.x, 1. - c.x), min(c.y, 1. - c.y));
      float bo = rnd(ivec2(int(c.y * 6.) + 6 * id.y, id.x), ivec2(12, 2), 7).x, bj = min(fract(c.y * 6.), 1. - fract(c.y * 6.));
      H = .62 + .20 * (f - .5) + .06 * g + .10 * (bo - .5) + .06 * bg.g + .05 * (r.x - .5) - .10 * S(.05, .0, bj) - .45 * S(.014, .006, j);
      float ho = length(abs(abs(c - .5) - vec2(.27, .25)));
      H += .04 * S(.05, .04, ho) * S(.034, .038, ho) - .45 * S(.034, .028, ho);
      Cell lu = cells(q, 2., 16., 11);
      float lr = .06 + .14 * lu.r.y * lu.r.y * lu.r.y, lk = step(.80, lu.r.z) * S(lr, lr - .06, lu.d);
      C = mix(rgb(0x8b8882), rgb(0xbfbbb2), .25 + .5 * f) * (.9 + .2 * bo) * (.94 + .12 * r.y) * (1. + .16 * g + .10 * bg.g);
      C *= 1. - .30 * S(.5, .8, fbm(q, vec2(6., 1.), .21)) * S(.0, .9, c.y);
      C = mix(C, rgb(0x7a6a55), .22 * S(.55, .8, fbm(q, vec2(4., 1.), .31)));
      C *= 1. - .5 * S(.02, .005, j) - .5 * lk - .5 * S(.034, .028, ho);
      H -= .30 * lk;
      Ro = .9 - .14 * f;`],
    // Lack: fast glatt. Die Höhe sagt, wo er zuerst abplatzt; das Relief ist nur eine Spur Orangenhaut
    paint: [0.004, 0, 0.21, 0.79, `
      vec4 n = oct(q, vec2(9.), .6);
      float b = fbm(q, vec2(1.), .2), f = fbm(q, vec2(6.), .5), run = fbm(q, vec2(5., 1.), .11);
      H = .5 * b + .5 * f;
      D = .5 + .02 * n.b + .035 * n.a;
      C = vec3(.5) * (1. + .20 * (b - .5) + .10 * (f - .5)) * (1. - .14 * S(.52, .85, run)) * mix(vec3(1.02, 1., .97), vec3(.98, 1., 1.03), b);
      Ro = .42 + .18 * f + .10 * S(.5, .8, run);`],
    // Stahl: gebürstet, Kratzer in allen Richtungen, Fingerspuren
    steel: [0.004, 0.2, 0.37, 0.62, `
      vec4 n = oct(q, vec2(1., 24.), .2);
      float g = n.r * .4 + n.g * .5 + n.b * .4, b = fbm(q, vec2(1.), .4);
      H = .5 + .24 * g + .24 * (b - .5);
      C = vec3(.5) * (1. + .22 * g) * (.86 + .28 * b);
      for (int i = 0; i < min(4, uN); i++) {
        vec4 s = blade(0, q, float(1 + i / 2), 30 + i);
        if (s.x > 0. && fract(s.w * 5.3) > .7) { float t = S(.12, .0, abs(s.y)) * (1. - s.z); H -= .3 * t; C *= 1. + .6 * t; }
      }
      C = mix(C, C * vec3(1.06, .97, .86), S(.55, .8, fbm(q, vec2(1.), .9)));
      Ro = .28 + .28 * b + .12 * g;`],
    // Plane: Leinenbindung aus Kette und Schuss, darüber Falten
    canvas: [0.02, 0.6, 0.24, 0.68, `
      vec2 w = warp(q, vec2(1.), .010, .1), p = w * 64., f = fract(p) - .5; // Zweierpotenz: sonst flimmert es in der Ferne
      ivec2 c = ivec2(floor(p));
      float ck = mod(float(c.x + c.y), 2.) * 3.1416, a = cos(f.x * 3.) * (.55 + .45 * cos(f.y * 3.14 + 3.14 - ck)), b = cos(f.y * 3.) * (.55 + .45 * cos(f.x * 3.14 + ck)), we = max(a, b);
      float fd = a > b ? rnd(ivec2(c.x, 0), ivec2(64, 1), 3).x : rnd(ivec2(0, c.y), ivec2(1, 64), 4).x;
      float fo = ridge(warp(q, vec2(1.), .08, .5), vec2(1.), .6), s = fbm(q, vec2(1.), .8);
      H = .36 * fo + .20 * we + .40 * s;
      C = mix(rgb(0x877d5f), rgb(0xaca17e), S(.1, .9, fo * .5 + s * .6)) * (.62 + .45 * we) * (.88 + .24 * fd);
      C *= 1. - .25 * S(.55, .8, fbm(q, vec2(1.), .12));
      Ro = .93;`],
    // Bretter waagerecht, Stöße versetzt, Maserung um Äste herum, Nägel an den Enden
    wood: [0.022, 1, 0, 0.81, `
      float y = q.y * 7., t = fract(y);
      int k = int(floor(y));
      vec3 r = rnd(ivec2(0, k), ivec2(1, 7), 2);
      float x = fract(q.x + r.x), jx = min(x, 1. - x), jy = min(t, 1. - t);
      // Äste: verbiegen die Jahrringe
      Cell a = cells(vec2(q.x, q.y), 1., 5., 9);
      vec2 kv = a.v / 5. * vec2(1., 1.7);
      float kd = length(kv), kr = .006 + .018 * a.r.y * a.r.y, kn = step(.72, a.r.z);
      vec2 gq = vec2(q.x, q.y + r.y * .37 + kn * .035 * exp(-kd * kd / .0022) * sign(kv.y));
      vec4 n = oct(gq, vec2(1., 12.), r.z * 9.), m = oct(gq, vec2(3., 48.), .3);
      float ring = n.r * .6 + n.g * .5 + n.b * .4, li = .5 + .5 * sin(TAU * (gq.y * 58. + 2.2 * oct(gq, vec2(1., 5.), .4).r)), fine = m.r * .6 + m.g * .5;
      H = .66 + .12 * ring + .07 * li + .08 * fine + .16 * (r.y - .5);
      C = mix(rgb(0x8a6844), rgb(0xb0906a), r.z) * (.80 + .28 * li + .26 * ring + .16 * fine) * (.76 + .48 * r.y);
      C = mix(C, C * vec3(.86, .93, 1.02), .7 * S(.45, .7, fbm(q, vec2(1., 2.), .19))); // vergraut
      float ks = kn * S(kr + .004, kr - .002, kd);
      C = mix(C, rgb(0x4a3018) * (.8 + .5 * sin(kd * 900.)), ks); H += .06 * ks;
      float gap = sat(S(.07, .02, jy) + S(.006, .002, jx));
      H = H * (1. - .85 * gap) - .12 * S(.16, .05, jy); C *= 1. - .8 * gap;
      float cr = S(.30, .0, abs(t - .5 - .2 * (r.x - .5) - .14 * oct(q, vec2(1., 2.), .23).r) * 14.) * S(.10, .02, jx + .05 * r.z);
      H -= .3 * cr; C *= 1. - .6 * cr;
      float nd = length(vec2(jx - .022, (abs(t - .5) - .25) / 7.)), nl = S(.0062, .0045, nd);
      C = mix(C, rgb(0x4b4038), nl); H = mix(H, .55, nl); C *= 1. - .35 * S(.016, .005, nd) * (1. - nl);
      Ro = .84 - .08 * li - .2 * nl;`],
    // Rinde: senkrechte Borkenrippen, die wandern und quer in Platten reißen, Fasern, Moos
    bark: [0.10, 1.1, 0, 0.83, `
      vec4 a = oct(q, vec2(1.), .1), e = oct(q, vec2(3., 2.), .4), n = oct(q, vec2(14., 2.), .2);
      float x = q.x * 11. + .8 * a.r + .45 * a.g + .32 * e.r + .16 * e.g, i = floor(x), u = abs(2. * (x - i) - 1.); // Rippe i, 0 Mitte … 1 Furche
      vec3 r = rnd(ivec2(int(i), 1), ivec2(11, 4), 3);
      float n0 = 3. + floor(r.x * 3.), y = q.y * n0 + r.y + .30 * e.b + .22 * e.g + .16 * (u - .5) * (r.z - .5), l = floor(y), v = abs(2. * (y - l) - 1.);
      float z = rnd(ivec2(int(i), int(l - n0 * floor(l / n0))), ivec2(11, 12), 7).x, f = fbm(q, vec2(5., 3.), .8), fi = n.g * .6 + n.b * .5;
      float pl = S(1.0, .55, u + .16 * e.a) * S(1.02, .86, v + .05 * e.a); // Platte
      H = pl * (.44 + .22 * z + .10 * (1. - u)) + .30 * (f - .35) + .12 * fi * (.4 + .6 * pl);
      C = mix(rgb(0x3a2e23), rgb(0x8d7b68), S(.05, .8, H)) * (1. + .30 * fi) * (.72 + .56 * f) * (.86 + .28 * z);
      C = mix(C, rgb(0x6d7338), .45 * S(.55, .74, fbm(q, vec2(1.), .13)) * S(.25, .6, H));
      Ro = .95;`],
    // Ziegel im Läuferverband: jeder Stein anders gebrannt, Mörtel ausgewaschen, Kanten bestoßen
    brick: [0.016, 1, 0.25, 0.87, `
      vec2 n = vec2(6., 16.), p = (q + .0014 * oct(q, vec2(2.), .1).gb) * n;
      p.x += .5 * mod(floor(p.y), 2.);
      ivec2 c = ivec2(floor(p)), N = ivec2(6, 16);
      vec3 r = rnd(c, N, 3), s = rnd(c, N, 4);
      vec2 f = fract(p) - .5, a = (.5 - abs(f)) / n; // Abstand zum Rand in Kachelbreiten
      float ro = fbm(q, vec2(10.), .6), fi = fbm(q, vec2(16.), .7), wa = fbm(q, vec2(1.), .9), mj = .0052 + .0044 * (ro - .5);
      vec2 k = max(vec2(mj + .006) - a, 0.);
      float t = S(.0012, -.0022, length(k) - .006); // runde Ecken
      H = mix(.16 + .22 * fi + .10 * (wa - .5), .74 + .16 * (r.z - .5) + .22 * (ro - .5) + .10 * (fi - .5) + dot(f, s.xy - .5) * .10, t);
      vec3 b = mix(rgb(0x8e4a34), rgb(0xb06a4a), r.x);
      b = mix(b, rgb(0x64403a), .8 * step(.84, r.y)); b = mix(b, rgb(0xbf8c66), .6 * step(.86, s.z)); b = mix(b, rgb(0x9c5a42), .5 * step(.6, s.y));
      C = mix(mix(rgb(0x968d7e), rgb(0xb0a797), fi) * (.75 + .3 * wa), b * (.74 + .52 * ro) * (.86 + .28 * s.x), t);
      C = mix(C, rgb(0xb9b0a2), .28 * S(.60, .78, fbm(q, vec2(1.), .15))); // Ausblühung
      C *= 1. - .28 * S(.55, .8, fbm(q, vec2(4., 1.), .21));
      Ro = mix(.96, .86, t);`],
    // Biberschwänze: jede Reihe hängt mit runder Spitze über der nächsten
    roof: [0.035, 1.2, 0.51, 0.97, `
      vec2 p = q * 10., id = vec2(0.);
      float hang = .42, k = floor(p.y + hang), y = p.y + hang - k, h = 0., edge = 0., t0 = 0.; // Reihe, deren Spitze hier liegen könnte
      vec3 r = vec3(0.);
      for (int i = 0; i < min(2, uN); i++) {
        float kk = k - float(i), yy = y + float(i), x = p.x + .5 * mod(kk, 2.), cx = fract(x) - .5;
        vec3 rr = rnd(ivec2(int(floor(x)), int(kk)), ivec2(10), 3);
        yy += .10 * (rr.y - .5) + .03 * oct(q, vec2(3.), .5).b;
        float tip = .30 * (1. - sqrt(max(0., 1. - cx * cx * 3.9))), in_ = min(yy - tip, (.5 - abs(cx)) * 1.2 - .012);
        if (in_ < 0.) continue;
        h = .92 - .52 * yy / (1. + hang) + .10 * (rr.z - .5) + .07 * cos(cx * 3.); edge = in_; id = vec2(floor(x), kk); r = rr; t0 = yy; break;
      }
      float f = fbm(q, vec2(5.), .7), wa = fbm(q, vec2(1.), .9), sd = rnd(ivec2(id), ivec2(10), 8).x;
      H = h - .14 * S(.05, .0, edge) + .14 * (f - .5);
      C = mix(rgb(0x8a4a37), rgb(0xb56c4c), r.x); C = mix(C, rgb(0x6a443c), .7 * step(.8, r.z)); C = mix(C, rgb(0xbd8662), .5 * step(.84, sd));
      C *= (.75 + .5 * f) * (1. - .3 * S(.09, .0, edge)) * (.72 + .28 * S(1.35, .75, t0));
      C = mix(C, mix(rgb(0x4e5a2c), rgb(0x74803f), f), .6 * S(.60, .8, wa + .25 * S(.35, .05, t0) - .05)); // Moos an den Spitzen
      if (h <= 0.) { C = rgb(0x2a1a14); H = .05; }
      Ro = .82 - .12 * f;`],
    // Putz: Kellenstriche, feine Risse, Regenspuren
    plaster: [0.012, 0.8, 0.29, 0.67, `
      vec2 w = warp(q, vec2(1.), .05, .1);
      vec4 n = oct(q, vec2(9.), .4);
      float a = fbm(w, vec2(1., 2.), .2), g = n.b * .7 + n.a * .6, st = ridge(w, vec2(2., 3.), .7);
      vec4 k = oct(warp(q, vec2(3.), .012, .9), vec2(1.), .8);
      float cr = S(.016, .002, abs(k.r)) * S(.12, .28, k.g);
      H = .5 + .40 * (a - .5) + .14 * g + .20 * (st - .4) - .30 * cr;
      C = mix(rgb(0xc2b9a6), rgb(0xe2dacb), .2 + .7 * a) * (1. + .10 * g) * (.94 + .10 * st);
      C *= 1. - .20 * S(.52, .8, fbm(q, vec2(5., 1.), .14)); C = mix(C, rgb(0xa89f8a), .4 * S(.6, .8, fbm(q, vec2(1.), .24)));
      C *= 1. - .5 * cr;
      Ro = .95;`],
    // Mauer aus Quadern in Lagen verschiedener Höhe, grob behauen
    stone: [0.045, 1.1, 0.2, 0.91, `
      vec4 b = bands(q.y, 8, .5, 3);
      int m = 4 + int(b.z * 2.99);
      vec4 v = bands(q.x + b.z, m, .6, 20 + int(b.w));
      vec3 r = rnd(ivec2(int(v.w), int(b.w)), ivec2(m, 8), 5);
      vec2 a = vec2(min(v.x, v.y) / float(m), min(b.x, b.y) / 8.); // Abstand zum Rand in Kachelbreiten
      float f = fbm(q, vec2(3.), .7), g = fbm(q, vec2(12.), .9), jw = .007 + .010 * (f - .5);
      vec2 k = max(vec2(jw + .014) - a, 0.);
      float t = S(.002, -.006, length(k) - .014), fa = facet(q + r.xy, ivec2(34), 13); // grob behauen
      H = mix(.14 + .2 * g, .54 + .22 * (r.z - .5) + .30 * (f - .5) + .16 * fa + .10 * (g - .5) + .16 * S(.0, .035, min(a.x, a.y) - jw), t);
      vec3 c = mix(rgb(0x877f72), rgb(0xb0a693), r.x); c = mix(c, rgb(0x9a8268), .55 * step(.7, r.y)); c = mix(c, rgb(0x757779), .6 * step(.82, r.z));
      C = mix(rgb(0x8a8272) * (.6 + .5 * g), c * (.70 + .4 * f + .16 * fa) * (.8 + .4 * g), t);
      C = mix(C, rgb(0x6c7044), .4 * S(.60, .8, fbm(q, vec2(1.), .15))); C *= 1. - .22 * S(.55, .8, fbm(q, vec2(4., 1.), .21));
      Ro = .92;`],
    // Wellblech: senkrechte Wellen, Tafeln überlappen, Schrauben auf den Kämmen, Rost darunter
    corrugated: [0.03, 0.7, 0.1, 0.86, `
      float x = q.x * 12., wv = .5 + .5 * cos(TAU * x), k = floor(x + .5), y = fract(q.y * 2.), tf = floor(q.y * 2.), f = fbm(q, vec2(1.), .2), g = fbm(q, vec2(11.), .3);
      H = .12 + .72 * wv + .10 * S(.03, .0, y) - .12 * S(.012, .0, abs(y - .035)) + .08 * (g - .5);
      vec2 sc = vec2((fract(x + .5) - .5) / 12., (y - .075) / 2.);
      float sd = length(sc), al = step(.5, fract(k * .5 + .5 * tf)), sr = al * S(.0115, .0095, sd), zr = rnd(ivec2(int(k), int(tf)), ivec2(12, 2), 8).x;
      H = mix(H, .95 + .05 * (1. - sd * 80.), sr);
      Cell sp = cells(warp(q, vec2(3.), .01, .5), 1., 16., 6); // Zinkblumen
      C = vec3(.5) * (.86 + .22 * sp.r.x) * (.85 + .3 * f) * (.86 + .2 * wv);
      float ru = S(.55, .75, fbm(q, vec2(5., 1.), .11) + .16 * S(.6, .0, y * 2.) - .08 + .34 * zr * al * S(.02, .0, abs(sc.x)) * S(.22 * zr, .0, -sc.y) * step(sc.y, 0.));
      C = mix(C, mix(rgb(0x6b3f27), rgb(0x9a6440), g), .85 * ru); C *= 1. - .35 * S(.012, .0, y) - .3 * al * S(.018, .011, sd) * (1. - sr);
      Ro = mix(.42 + .2 * f, .9, ru);`],
    // Rost: Narben, blättrige Ränder, Läufer nach unten
    rust: [0.022, 0.8, 0.2, 0.81, `
      vec2 w = warp(q, vec2(1.), .04, .1);
      float a = fbm(w, vec2(1.), .2), b = fbm(w, vec2(4.), .5), g = fbm(q, vec2(14.), .8), run = fbm(q, vec2(6., 1.), .11);
      float fl = S(.50, .54, a), pit = S(.62, .82, b);
      Cell c = cells(w, 2., 16., 9);
      H = .40 + .26 * fl + .24 * (b - .5) + .24 * (g - .5) - .28 * pit + .12 * dome(c, .0) * fl;
      C = mix(rgb(0x5a3422), rgb(0x9c5c36), S(.25, .75, b)); C = mix(C, rgb(0xb4774a), .7 * S(.55, .8, g) * S(.4, .7, a));
      C = mix(C, rgb(0x5c5049), .55 * fl * S(.35, .6, b)); C *= .75 + .5 * g; C = mix(C, rgb(0xa06238), .5 * S(.52, .78, run)); C *= 1. - .45 * pit;
      Ro = .9 - .15 * fl;`],
    // Kettenglieder: Stege quer, Bolzen dazwischen, Schmutz in den Lücken
    tread: [0.05, 1.2, 0.07, 0.89, `
      float x = q.x * 8., t = fract(x), y = q.y * 3., u = fract(y), g = fbm(q, vec2(6.), .3), f = fbm(q, vec2(1.), .5);
      float bar = S(.10, .17, t) * S(.90, .83, t), sl = S(.02, .07, min(u, 1. - u)), rib = S(.36, .42, t) * S(.64, .58, t);
      float pin = S(.075, .05, min(t, 1. - t)) * step(.18, abs(u - .5));
      H = .10 + .52 * bar * sl + .24 * rib * sl * S(.08, .16, min(u, 1. - u)) + .30 * pin + .06 * (g - .5);
      C = mix(rgb(0x453d35), rgb(0x86827c), S(.15, .9, H)) * (.85 + .3 * g); C = mix(C, rgb(0x7a5e45), .45 * S(.5, .7, f) * S(.8, .3, H));
      Ro = mix(.95, .55, S(.55, .95, H));`],
    // Reet: dichte Halme senkrecht in Lagen, unten ausgefranst
    thatch: [0.05, 1.1, 0.25, 0.84, `
      float f = fbm(q, vec2(1.), .2), k = q.y * 4. + .16 * oct(q, vec2(3., 1.), .4).g, t = fract(k);
      C = rgb(0x4a3a22); H = .06;
      for (int i = 0; i < min(6, uN); i++) {
        float z = float(i) / 5.;
        vec4 s = blade(2, q, i % 2 == 0 ? 2. : 1., i + 60);
        float h = .10 + .34 * z + .26 * s.x + .14 * (1. - s.y * s.y);
        if (s.x <= 0. || h < H) continue;
        H = h; C = mix(rgb(0x917546), rgb(0xcdb27a), s.w) * (.62 + .45 * (1. - s.y * s.y)) * (.78 + .44 * fract(s.w * 7.7));
      }
      H = H * .8 + .30 * (1. - t) * S(.0, .06, t); C *= (.55 + .45 * S(1., .75, t)) * (.8 + .4 * f);
      C = mix(C, rgb(0x7a745a), .4 * S(.55, .75, fbm(q, vec2(1.), .12)));
      Ro = .94;`],
  };
  // In low gibt es nichts zu backen: Dort sind alle Programme leer und in Millisekunden übersetzt
  const prog = (name, fs) => GL.prog("mats-" + name, GL.FULL, `#if TIER > 0\n${fs}\n#else\nout highp uvec4 o; void main() { o = uvec4(0u); }\n#endif`);
  // Einige Schichten je Programm: So bleibt jedes klein, und alle übersetzen gleichzeitig.
  // Ein Programm mit zwei Zielen übersetzt ANGLE beim ersten Zeichnen noch einmal, deshalb packt jedes seine sieben Werte in ein Ziel
  const PROGS = 7;
  const pSeed = prog("seed", KIT + SEED),
    paint = Array.from({ length: PROGS }, (_, i) => {
      const g = MATS.filter((_, k) => k % PROGS == i);
      return prog(
        i,
        KIT +
          USE +
          g.map((n) => `\n    void l_${n}(vec2 q) {${L[n][4]}\n    }`).join("") +
          `\n    void main() { vec2 q = vec2(uv.x, uv.y * uS.x + uS.y);
          ${g.map((n) => `if (uL == M_${n.toUpperCase()}) l_${n}(q);`).join(" else ")}
          o = uvec4(packHalf2x16(max(C.rg, 0.)), packHalf2x16(vec2(max(C.b, 0.), H)), packHalf2x16(vec2(D < 0. ? H : D, clamp(Ro, .04, 1.))), packHalf2x16(vec2(Ao))); }`,
      );
    }),
    // Auspacken: mittelt uQ.x × uQ.x feine Punkte zu einem; uQ.z 0 Farbe und Höhe, 1 Relief, Rauheit, Fugen
    pMix = prog(
      "mix",
      `in vec2 uv; out vec4 o; uniform highp usampler2D uT; uniform vec3 uQ;
      void main() {
        int k = int(uQ.x);
        ivec2 p = ivec2(gl_FragCoord.xy - vec2(0., uQ.y)) * k;
        vec4 s = vec4(0.);
        for (int i = 0; i < k * k; i++) {
          uvec4 t = texelFetch(uT, p + ivec2(i % k, i / k), 0);
          s += uQ.z < .5 ? vec4(unpackHalf2x16(t.r), unpackHalf2x16(t.g)) : vec4(unpackHalf2x16(t.b), unpackHalf2x16(t.a));
        }
        o = s / float(k * k);
      }`,
    ),
    // Fertigstellen: Farbe auf Mittel .5, Höhe gestreckt · Neigung (Sobel) und Fugen aus dem Vergleich der Höhe mit der Umgebung
    pFin = prog(
      "fin",
      `in vec2 uv; out vec4 o; uniform sampler2D tex0, tex1; uniform vec4 uP; uniform vec3 uH; // Bildpunkt des Ziels, Stufe der Quelle, Relief, Fugen · Höhe von, Spanne, Ziel
      float h(float x, float y) { return textureLod(tex1, uv + vec2(x, y) * uP.x, uP.y).r; }
      void main() {
        if (uH.z < .5) {
          vec4 a = textureLod(tex0, uv, uP.y);
          o = vec4(a.rgb * .5 / max(textureLod(tex0, vec2(.5), 20.).rgb, 1e-3), (a.a - uH.x) / uH.y);
          return;
        }
        vec4 b = textureLod(tex1, uv, uP.y);
        float p = h(-1., -1.), q = h(1., -1.), r = h(-1., 1.), s = h(1., 1.), top = log2(float(textureSize(tex1, 0).x));
        vec2 g = vec2(q + s + 2. * h(1., 0.) - p - r - 2. * h(-1., 0.), r + s + 2. * h(0., 1.) - p - q - 2. * h(0., -1.)) * uP.z / (8. * uP.x);
        g /= max(1., length(g));
        float n = textureLod(tex1, uv, max(top - 6., uP.y)).r, w = textureLod(tex1, uv, max(top - 4., uP.y)).r;
        o = vec4(g * .5 + .5, b.g, clamp((1. - uP.w * 1.3 * (max(n - b.r, 0.) + max(w - b.r, 0.))) * b.b, 0., 1.));
      }`,
    );
  let S = null; // Stapel a, b in Größe n · lo: Stufe, ab der sie zu lesen sind · w: Werkbank
  const SMALL = 64; // Kantenlänge der ersten Fassung
  const texture = (kind, fmt, w, h, levels, layers, smooth = levels > 1) => {
    const gl = GL.gl,
      T = kind == "array" ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D,
      t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(T, t);
    layers ? gl.texStorage3D(T, levels, fmt, w, h, layers) : gl.texStorage2D(T, levels, fmt, w, h);
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : smooth ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
    return t;
  };
  const stack = (n) => {
    const gl = GL.gl,
      A = gl.TEXTURE_2D_ARRAY,
      t = texture("array", gl.RGBA8, n, n, Math.log2(n) + 1, MATS.length),
      x = gl.getExtension("EXT_texture_filter_anisotropic");
    if (x) gl.texParameterf(A, x.TEXTURE_MAX_ANISOTROPY_EXT, GL.q.tier > 1 ? 8 : 4);
    return t;
  };
  /** Werkbank für Schichten der Größe n, k-fach überabgetastet: Bilder t, Ziel f und die Arbeitsliste [Schicht (< 0: Vorrat), Streifen, von]. */
  function bench(n, k) {
    const gl = GL.gl,
      half = gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float") ? gl.RGBA16F : gl.RGBA8,
      m = n * k,
      part = (m, cost) => Math.max(1, Math.ceil((m * m * cost) / 1048576)), // so viele, dass keiner die Karte lange aufhält
      z = part(m, 1),
      st = Math.min(m, 1024),
      r = { rng: 4711 }, // eigener Zufall, bei jedem Start derselbe
      w = { n, k, m, st, f: gl.createFramebuffer(), at: 0, jobs: [] };
    w.t = {
      pack: texture("2d", gl.RGBA32UI, m, m / z, 1),
      col: texture("2d", half, n, n, Math.log2(n) + 1),
      rel: texture("2d", half, n, n, Math.log2(n) + 1),
      soft: texture("array", half, st, st, 1, 2, 1),
      hard: texture("array", gl.RGBA8, m, m, 1, 3),
      rnd: texture("2d", gl.RGBA32F, 256, 256, 1),
    };
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 256, gl.RGBA, gl.FLOAT, Float32Array.from({ length: 262144 }, () => Hex.rnd(r)));
    const add = (i, z) => {
      for (let j = 0; j < z; j++) w.jobs.push([i, j, z]);
    };
    for (let i = 0; i < 5; i++) add(i - 5, part(i < 2 ? st : m, i ? 4 : 1));
    MATS.forEach((_, i) => add(i, z));
    return w;
  }
  const scrap = (w) => {
    if (!w) return;
    for (const k in w.t) GL.gl.deleteTexture(w.t[k]);
    GL.gl.deleteFramebuffer(w.f);
  };
  const to = (t, l = 0, layer) => {
    const gl = GL.gl;
    layer == null ? gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, l) : gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, l, layer);
  };
  /** Erledigt die nächste Arbeit; schreibt fertige Schichten in die Stufen von w.n abwärts bis vor end. */
  function work(w, end) {
    const gl = GL.gl,
      [i, j, z] = w.jobs[w.at++],
      { n, k, m, t } = w,
      U = { uL: i < 0 ? i + 5 : i, uN: 99, uS: [1 / z, j / z], tRnd: 11, tSt: 10, tBl: 9 };
    gl.bindFramebuffer(gl.FRAMEBUFFER, w.f);
    GL.bind(11, t.rnd);
    if (i < 0) {
      const s = i < -3,
        h = (s ? w.st : m) / z;
      s ? to(t.soft, 0, i + 5) : to(t.hard, 0, i + 3);
      gl.viewport(0, h * j, h * z, h);
      pSeed.use().set(U);
      GL.quad();
      return;
    }
    // Malen und auspacken
    to(t.pack);
    gl.viewport(0, 0, m, m / z);
    GL.bind(9, t.hard, "array");
    GL.bind(10, t.soft, "array");
    paint[i % PROGS].use().set(U);
    GL.quad();
    GL.bind(9, t.pack);
    gl.viewport(0, (n / z) * j, n, n / z);
    pMix.use().set({ uT: 9 });
    for (const b of [0, 1]) {
      to(b ? t.rel : t.col);
      pMix.set({ uQ: [k, (n / z) * j, b] });
      GL.quad();
    }
    if (j < z - 1) return;
    // Letzter Streifen: alle Bildstufen schreiben
    const [rel, gap, lo, hi] = L[MATS[i]];
    for (const b of [0, 1]) {
      GL.bind(9 + b, b ? t.rel : t.col);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    pFin.use().set({ tex0: 9, tex1: 10 });
    for (let l = Math.log2(S.n / n); l < end; l++) {
      const a = S.n >> l;
      gl.viewport(0, 0, a, a);
      for (const b of [0, 1]) {
        to(b ? S.b : S.a, l, i);
        pFin.set({ uP: [1 / a, Math.log2(n / a), rel, gap], uH: [lo, hi - lo, b] });
        GL.quad();
      }
    }
  }
  /** Gibt die Stapel ab Stufe l zum Lesen frei. */
  function open(l) {
    const gl = GL.gl;
    S.lo = l;
    for (const [u, t] of [[19, S.a], [20, S.b]]) {
      GL.bind(u, t, "array");
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_BASE_LEVEL, l);
    }
  }
  /** Legt die Stapel in der Größe n an und backt sofort die kleinen Stufen aller Schichten. */
  function start(n) {
    S = { n, a: stack(n), b: stack(n), lo: 0, w: null };
    const w = bench(SMALL, 4);
    while (w.at < w.jobs.length) work(w, Math.log2(n) + 1);
    scrap(w);
    open(Math.log2(n / SMALL));
    if (S.lo) S.w = bench(n, 2);
  }
  /** Der nächste Streifen; true, wenn alles fertig ist. */
  function step() {
    if (!S.lo) return true;
    work(S.w, S.lo);
    if (S.w.at < S.w.jobs.length) return false;
    scrap(S.w);
    S.w = null;
    open(0);
    return true;
  }
  /** Güte low: eine einzige glatte Schicht, die nichts verändert. */
  function flat() {
    const gl = GL.gl;
    S = { n: 1, lo: 0, w: null };
    for (const [k, v] of [["a", [128, 128, 128, 128]], ["b", [128, 128, 204, 255]]]) {
      S[k] = stack(1);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, 1, 1, MATS.length, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from({ length: MATS.length * 4 }, (_, i) => v[i % 4]));
    }
  }
  GL.keep(() => (S = null));
  /** Bindet die Werkstoffe für ein Bild. Beim Start (und nach einem Kontextverlust) backt der erste Aufruf gleich alles fertig, das fällt neben
      dem Übersetzen nicht auf. Wechselt die Güte im laufenden Spiel, kommt erst die kleine Fassung und dann je Bild ein Streifen.
      all: jetzt alles fertig machen. */
  function bind(all) {
    const gl = GL.gl,
      n = GL.q.tier ? GL.q.mats : 1;
    all ||= !S;
    if (!S || S.n != n || S.lo) {
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.colorMask(true, true, true, true);
      if (!S || S.n != n) {
        if (S) {
          gl.deleteTexture(S.a);
          gl.deleteTexture(S.b);
          scrap(S.w);
        }
        n > 1 ? start(n) : flat();
      } else step();
      while (all && !step());
      for (const u of [9, 10, 11]) GL.bind(u, null), GL.bind(u, null, "array");
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
    }
    GL.bind(19, S.a, "array");
    GL.bind(20, S.b, "array");
  }
  return {
    bind,
    /** Backt sofort alles fertig. GL.snap ruft es, damit kein Standbild mit der kleinen Fassung entsteht. */
    ready: () => bind(true),
    /** 0..1: wie weit die großen Bilder sind. */
    get done() {
      return !S ? 0 : S.lo ? S.w.at / S.w.jobs.length : 1;
    },
  };
})();
