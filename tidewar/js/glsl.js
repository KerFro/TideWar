// Gemeinsame Shader-Bausteine: der Kopf, den jedes Programm bekommt, und die Bibliothek für Licht, Schatten, Spiegelung,
// Dunst, Werkstoffe und Feldmarken. Reiner Text; übersetzt wird in gl.js. Beschreibung: docs/ARCHITEKTUR.md, Abschnitt 11.
//
// #define TIER 0 low · 1 mid · 2 high · 3 ultra: Teures steht hinter #if TIER > …, schwache Karten sehen es nie.
const GLSL = (() => {
  const NL = 24; // Punktlichter
  /** Schichten der Werkstoffbilder (mats.js), im Shader M_GRASS, M_MEADOW … Neue nur hinten anhängen. */
  const MATS = "grass meadow soil forest sand mud rock cliff gravel cobble snow lava concrete paint steel canvas wood bark brick roof plaster stone corrugated rust tread thatch".split(" ");
  /** Feste Textureinheiten. 9 bis 11 gehören der Nachbearbeitung, 12 bis 14 und 22 bis 31 den Zeichnern, 15 lädt hoch. */
  const UNIT = {
    tNoise: 0,
    tWave: 1,
    tShadow: 2,
    tFow: 3,
    tOver: 4,
    tEdge: 5,
    tHeight: 6,
    tEnv: 7,
    tOcc: 8,
    tShadowRaw: 16,
    tScene: 17,
    tDepth: 18,
    tMatA: 19,
    tMatN: 20,
  };

  const HEAD = `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp sampler2DShadow;
precision highp sampler2DArrayShadow;
precision highp samplerCube;
layout(std140) uniform Env {
  mat4 VP;      // Kamera (im Schattendurchlauf: Sonne)
  mat4 LP;      // Sonne, nahe Stufe
  mat4 LQ;      // Sonne, ferne Stufe
  vec4 eye;     // xyz Kamera, w Zeit in Sekunden
  vec4 sun;     // xyz Richtung zur Sonne, w Stärke der Schatten
  vec4 sunC;    // rgb Licht, w Nacht 0..1
  vec4 skyC;    // rgb Umgebungslicht von oben, w Wasserstand y
  vec4 gndC;    // rgb Umgebungslicht von unten, w Nässe 0..1
  vec4 fogC;    // rgb Dunst, w Dichte
  vec4 wind;    // xy Richtung mal Stärke, z Stärke der Wolkenschatten, w Blitz 0..1
  vec4 map;     // xy Felder (W, H), zw Größe in der Welt
  vec4 wea;     // x Schnee, y Staub, z Dunst ab dieser Entfernung, w Zahl der Punktlichter
  vec4 hov;     // Zeiger: Feld c, r, Stärke, Art (0 neutral, 1 erlaubt, 2 Angriff, 3 gesperrt); unter 0 ohne Klammern
  vec4 sel;     // Auswahl: Feld c, r, Stärke, frei
  vec4 grid;    // x Gitterlinien, y Nebel des Krieges an, z Stärke der Flächen, w 1: Der Boden der Karte ist weiß
  vec4 cfg;     // x Verdeckung lesbar (tOcc), y Szene und Tiefe lesbar (tScene, tDepth), z Anteil offene Welt 0..1, w Schattenstufen
  vec4 scr;     // xy 1 / Bildgröße, z Nah-, w Fernebene
  vec4 fwd;     // xyz Blickrichtung, w Bildpunkt in der Entfernung 1
  vec4 shd;     // Schattenkarte: x, y Weite eines Punkts in der Welt (nah, fern), z Weichheit in Punkten, w 1 / Kantenlänge
  vec4 mistC;   // rgb Leuchten des Dunsts zur Sonne hin, w Nebelbänke 0..1
  vec4 lp[${NL}]; // Punktlichter: xyz Ort, w Reichweite
  vec4 lc[${NL}]; // rgb Farbe, w Kosinus des Kegels (−2: rundum)
  vec4 ld[${NL}]; // xyz Richtung des Kegels
};
uniform sampler2D tNoise;       // kachelbar: r Wolken, g fein, b Zellen, a weißes Rauschen
uniform sampler2D tWave;        // kachelbar: rg Wellennormale, b Höhe
uniform sampler2D tFow;         // über die Karte: r Sicht 0..1, g wo Figuren stehen 0..1
uniform sampler2D tOver;        // je Feld: rgb Farbe, a Stärke der Fläche
uniform sampler2D tEdge;        // je Feld: r Bits der Außenkanten, gba Farbe
uniform sampler2D tHeight;      // r Bodenhöhe über die Karte (von terrain.js)
uniform sampler2DArrayShadow tShadow; // Sonne: Schicht 0 nah, 1 fern
const float PI = 3.14159265, HX = 1.7320508, HI = .8660254;
vec4 nz(vec2 p) { return texture(tNoise, p); }
float h11(float p) { return fract(sin(p * 91.3458) * 47453.5453); }
float h21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
/** Gleichmäßiges Bildrauschen für Stichproben: nebeneinander nie ähnlich, gemittelt glatt. */
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
/** Weltort (x, z) -> 0..1 über die Karte samt einem Feld Rand. */
vec2 mapUV(vec2 p) { return (p + vec2(HX, 1.5)) / (map.zw + vec2(2. * HX, 3.)); }
/** Höhe des Bodens (ohne Wasser) am Ort p; 0, solange terrain.js nichts geladen hat. */
float ground(vec2 p) { return texture(tHeight, mapUV(p)).r; }
/** Hexfeld am Ort p, q = Lage im Feld. */
ivec2 hexAt(vec2 p, out vec2 q) {
  vec3 a = vec3(p.x / HX - p.y / 3., 0., p.y * 2. / 3.);
  a.y = -a.x - a.z;
  vec3 b = floor(a + .5), d = abs(b - a);
  if (d.x > d.y && d.x > d.z) b.x = -b.y - b.z;
  else if (d.z >= d.y) b.z = -b.x - b.y;
  int r = int(b.z), c = int(b.x) + (r - (r & 1)) / 2;
  q = p - vec2(HX * (float(c) + .5 * float(r & 1)), 1.5 * float(r));
  return ivec2(c, r);
}
/** Sonne am Ort p mit einer einzigen Stichprobe: für Rauch, Gischt, Halme. Geht auch im Vertex-Shader. */
float sunAt(vec3 p) {
  if (sun.w <= 0.) return 1.;
  vec3 s = (LP * vec4(p, 1.)).xyz * .5 + .5;
  float L = 0.;
  if (cfg.w > 1.5 && (any(lessThan(s, vec3(.02))) || any(greaterThan(s, vec3(.98))))) { s = (LQ * vec4(p, 1.)).xyz * .5 + .5; L = 1.; }
  if (any(lessThan(s, vec3(0.))) || any(greaterThan(s, vec3(1.)))) return 1.;
  return mix(1., texture(tShadow, vec4(s.xy, L, s.z)), sun.w);
}
`;

  const FLIB = `
uniform samplerCube tEnv;            // Umgebung: Himmel und Boden, je Stufe rauer
uniform sampler2D tOcc;              // r Umgebungsverdeckung, g Kontaktschatten, in Bildgröße
uniform sampler2D tScene, tDepth;    // Bild und Tiefe hinter Wasser und Partikeln
uniform sampler2DArray tShadowRaw;   // Schattenkarte als Tiefe, für die Weite des Halbschattens
uniform sampler2DArray tMatA, tMatN; // Werkstoffe: rgb Farbe (Mittel .5), a Höhe · rg Normale, b Rauheit, a Fugen
const float ENVL = 5.;               // raueste Stufe von tEnv

// ---- Schatten ----
float cloud(vec2 p) {
  float n = nz(p * .011 + eye.w * vec2(.0021, .0009)).r;
  return 1. - wind.z * smoothstep(.42, .66, n);
}
const vec2 VG[16] = vec2[16](vec2(.177, .0), vec2(-.226, .207), vec2(.035, -.394), vec2(.284, .371), vec2(-.522, -.092), vec2(.494, -.314), vec2(-.165, .615), vec2(-.315, -.607),
  vec2(.684, .250), vec2(-.711, .293), vec2(.343, -.733), vec2(.253, .809), vec2(-.764, -.443), vec2(.897, -.197), vec2(-.547, .778), vec2(-.126, -.976));
float pcf(vec3 s, float L, float R) {
  float r = ign(gl_FragCoord.xy) * 6.2832, a = 0.;
  mat2 m = mat2(cos(r), sin(r), -sin(r), cos(r)) * R;
#if TIER == 0
  for (int i = 0; i < 4; i++) a += texture(tShadow, vec4(s.xy + m * VG[i * 2] * 1.3, L, s.z));
  return a / 4.;
#elif TIER == 1
  for (int i = 0; i < 7; i++) a += texture(tShadow, vec4(s.xy + m * VG[i] * 1.5, L, s.z));
  return a / 7.;
#elif TIER == 2
  for (int i = 0; i < 12; i++) a += texture(tShadow, vec4(s.xy + m * VG[i] * 1.15, L, s.z));
  return a / 12.;
#else
  for (int i = 0; i < 16; i++) a += texture(tShadow, vec4(s.xy + m * VG[i], L, s.z));
  return a / 16.;
#endif
}
float layer(vec3 s, float L) {
  float R = shd.z * shd.w;
#if TIER > 2
  // Halbschatten: je weiter der Schattenwerfer weg ist, desto weicher
  float r = ign(gl_FragCoord.xy + 17.) * 6.2832, z = 0., k = 0., sc = L < .5 ? shd.x : shd.y;
  mat2 m = mat2(cos(r), sin(r), -sin(r), cos(r)) * min(.16 / sc, 14.) * shd.w;
  for (int i = 0; i < 8; i++) {
    float d = textureLod(tShadowRaw, vec3(s.xy + m * VG[i * 2 + 1], L), 0.).r;
    if (d < s.z) z += d, k += 1.;
  }
  if (k < .5) return 1.;
  R = clamp((s.z - z / k) * fwd.w, 1., 16.) * shd.w;
#endif
  return pcf(s, L, R);
}
/** Sonnenlicht am Ort p mit Normale n: 0 Schatten … 1 frei. */
float shadow(vec3 p, vec3 n) {
  if (sun.w <= 0.) return 1.;
  float L = 0., k = 1. - max(dot(n, sun.xyz), 0.);
  vec3 q = p + n * shd.x * (1.2 + 2.2 * k) + sun.xyz * .012, s = (LP * vec4(q, 1.)).xyz * .5 + .5;
  vec2 f = smoothstep(vec2(0.), vec2(.05), s.xy) * smoothstep(vec2(0.), vec2(.05), 1. - s.xy);
  float w = s.z > 1. ? 0. : f.x * f.y, a = 1.;
  if (cfg.w < 1.5) return w <= 0. ? 1. : mix(1., layer(s, 0.), sun.w * w);
  if (w > 0.) a = layer(s, 0.);
  if (w < 1.) {
    q = p + n * shd.y * (1.2 + 2.2 * k) + sun.xyz * .02;
    s = (LQ * vec4(q, 1.)).xyz * .5 + .5;
    f = smoothstep(vec2(0.), vec2(.05), s.xy) * smoothstep(vec2(0.), vec2(.05), 1. - s.xy);
    float g = s.z > 1. ? 0. : f.x * f.y;
    a = mix(g <= 0. ? 1. : mix(1., layer(s, 1.), g), a, w);
  }
  return mix(1., a, sun.w);
}

// ---- Umgebung ----
/** Umgebung in Richtung d, ro: Rauheit der Fläche, die sie spiegelt. */
vec3 env(vec3 d, float ro) { return textureLod(tEnv, d, ENVL * sqrt(clamp(ro, 0., 1.))).rgb; }
/** Himmel in Richtung d, scharf. */
vec3 sky(vec3 d) { return textureLod(tEnv, d, 0.).rgb; }
/** Diffuses Umgebungslicht für die Normale n: Himmel oben, Boden unten, zur Sonne hin heller. */
vec3 ambient(vec3 n) {
  vec3 a = mix(gndC.rgb, skyC.rgb, n.y * .5 + .5);
  return a * (1. + .22 * dot(n.xz, normalize(sun.xz + 1e-4))) + sunC.rgb * .018 * max(0., dot(n, vec3(sun.x, .15, sun.z)));
}
/** Verdeckung und Kontaktschatten aus dem Bild; 1, wo es keine gibt. */
vec2 occ() {
#if TIER > 0
  if (cfg.x > .5) return texelFetch(tOcc, ivec2(gl_FragCoord.xy), 0).rg;
#endif
  return vec2(1.);
}

// ---- Licht ----
/** Beleuchtung mit Extras. alb Farbe, n Normale, p Ort, ro Rauheit, me Metall, ao Verdeckung,
    tr Durchlicht (Laub, Tuch, Eis: Farbe des Lichts, das von hinten durchscheint), cc Klarlack 0..1. Ergebnis linear, HDR. */
vec3 lits(vec3 alb, vec3 n, vec3 p, float ro, float me, float ao, vec3 tr, float cc) {
  vec3 v = normalize(eye.xyz - p), l = sun.xyz, h = normalize(v + l), r = reflect(-v, n);
  float nl = dot(n, l), nh = max(dot(n, h), 0.), nv = clamp(dot(n, v), 1e-3, 1.), lh = max(dot(l, h), 0.);
  float a2 = ro * ro;
#if TIER > 1
  // Glanzlichter auf kleinen, stark gekrümmten Flächen flimmern sonst
  vec3 du = dFdx(n), dv = dFdy(n);
  a2 = sqrt(min(1., a2 * a2 + min(.18, .5 * (dot(du, du) + dot(dv, dv)))));
#endif
  a2 = max(a2 * a2, 1e-5);
  bool back = tr.r + tr.g + tr.b > 0.;
  vec2 oc = occ();
  float sh = nl > 0. || back ? shadow(p, nl > 0. ? n : -n) * cloud(p.xz) * mix(1., oc.y, sun.w) : 0.;
  nl = max(nl, 0.);
  vec3 f0 = mix(vec3(.04), alb, me), dif = alb * (1. - me);
  float dn = nh * nh * (a2 - 1.) + 1., f5 = pow(1. - lh, 5.);
  float sp = min(a2 / (4. * dn * dn * max(.1, lh * lh) * (ro + .5)), 40.);
  vec3 c = (dif + (f0 + (1. - f0) * f5) * sp) * sunC.rgb * nl * sh;
  if (back) c += tr * sunC.rgb * sh * (.35 * max(0., dot(-n, l)) + .65 * pow(max(0., dot(-v, l)), 5.));
  // Umgebung: diffus nach Normale, gespiegelt aus tEnv
  float o = min(ao, 1.) * oc.x, so = clamp(pow(nv + o, exp2(-16. * ro - 1.)) - 1. + o, 0., 1.);
  vec3 om = max(vec3(o), ((o * (2.0404 * alb - .3324) + (.6417 - 4.7951 * alb)) * o + (2.7552 * alb + .6903)) * o); // helle Flächen werfen sich Licht zu
  vec4 k4 = ro * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
  vec2 ab = vec2(-1.04, 1.04) * (min(k4.x * k4.x, exp2(-9.28 * nv)) * k4.x + k4.y) + k4.zw;
  c += dif * ambient(n) * om + env(r, ro) * (f0 * ab.x + ab.y) * so;
  if (cc > 0.) {
    float F = .04 + .96 * pow(1. - nv, 5.), d2 = nh * nh * (.0009 - 1.) + 1.;
    c = c * (1. - F * cc) + (env(r, .08) * so + sunC.rgb * min(.0009 / (d2 * d2 * max(.1, lh * lh) * 2.4), 60.) * nl * sh * .25) * F * cc;
  }
  int k = int(wea.w);
  for (int i = 0; i < k; i++) {
    vec3 d = lp[i].xyz - p;
    float q = dot(d, d), R = lp[i].w, at = max(0., 1. - q / (R * R));
    if (at <= 0.) continue;
    d *= inversesqrt(q + 1e-4);
    float cone = lc[i].w < -1.5 ? 1. : smoothstep(lc[i].w, mix(lc[i].w, 1., .35), dot(-d, ld[i].xyz));
    vec3 e = lc[i].rgb * at * at * cone;
    float dl = dot(n, d), hl = max(dot(n, normalize(d + v)), 0.), g = hl * hl * (a2 - 1.) + 1.;
    c += e * (dif * (.18 + .82 * max(dl, 0.)) * mix(1., o, .5) + tr * max(0., -dl) + f0 * min(a2 / (g * g * (ro + .5) * 2.), 12.) * max(dl, 0.));
  }
  return c + dif * wind.w * vec3(.8, .9, 1.2) * (n.y * .5 + .5) * o;
}
/** Beleuchtung: Farbe, Normale, Ort, Rauheit, Metall, Verdeckung -> Licht (linear, HDR). */
vec3 lit(vec3 alb, vec3 n, vec3 p, float ro, float me, float ao) { return lits(alb, n, p, ro, me, ao, vec3(0.), 0.); }

// ---- Dunst ----
/** Leuchten des Dunsts zur Sonne hin. */
vec3 glow(vec3 d) {
  float s = max(0., .5 + .5 * dot(d.xz, normalize(sun.xz + 1e-4)));
  s *= s;
  return mistC.rgb * s * s * (.35 + .65 * s * s);
}
/** Farbe des Dunsts in der Ferne. In genau diese Farbe geht der Himmel (sky.js) am Horizont über. */
vec3 mist(vec3 d) { return fogC.rgb + glow(d); }
vec3 haze(vec3 c, vec3 p) {
  vec3 d = p - eye.xyz;
  float l = length(d), f = 1. - exp(-max(0., l - wea.z) * fogC.w);
  f *= mix(1., .55, smoothstep(0., 3., p.y));
#if TIER > 0
  if (mistC.w > 0.) {
    // Nebelbänke: liegen flach auf Wasser und Senken und ziehen langsam; von oben schaut man hindurch
    float n = nz(p.xz * .027 + eye.w * vec2(.0021, .0012)).r * .66 + nz(p.xz * .083 - eye.w * vec2(.0017, .0026)).r * .34;
    f = max(f, mistC.w * smoothstep(.44, .66, n) * exp(-max(p.y - skyC.w, 0.) * 2.4) * (1. - exp(-l * .14)) * .32 / (abs(d.y / l) + .32));
  }
  f = clamp(f, 0., 1.);
  return mix(c, fogC.rgb + glow(d / l) * f, f); // was nah ist, soll das Leuchten nicht verschlucken
#else
  return mix(c, fogC.rgb, clamp(f, 0., 1.));
#endif
}
/** Nebel des Krieges: Was niemand sieht, liegt grau im Dunst. */
vec3 fow(vec3 c, vec2 p) {
  if (grid.y < .5) return c;
  float v = texture(tFow, mapUV(p)).r, l = dot(c, vec3(.3, .55, .15));
  float n = nz(p * .035 + eye.w * vec2(.004, .002)).r;
  vec3 d = mix(vec3(l), c, .3) * vec3(.30, .35, .43) + skyC.rgb * .10 * smoothstep(.3, .8, n);
  return mix(d, c, smoothstep(.05, .95, v));
}

// ---- Bild hinter Wasser und Partikeln (nur wenn cfg.y > .5) ----
/** Entfernung längs der Blickachse aus einem Tiefenwert. */
float lineZ(float d) { return scr.z * scr.w / (scr.w - d * (scr.w - scr.z)); }
float sceneZ(vec2 uv) { return lineZ(textureLod(tDepth, uv, 0.).r); }
/** Dasselbe für Bilder in halber oder viertel Größe: Deren Mitten liegen genau zwischen zwei Punkten der Tiefe. */
float halfZ(vec2 uv) { return sceneZ(uv - .5 * scr.xy); }
/** Entfernung des Orts p längs der Blickachse. */
float viewZ(vec3 p) { return dot(p - eye.xyz, fwd.xyz); }
/** Weicher Übergang von Partikeln: 0, wo p im Gelände steckt, 1 ab r davor. */
float soft(vec3 p, float r) {
  if (cfg.y < .5) return 1.;
  return clamp((sceneZ(gl_FragCoord.xy * scr.xy) - viewZ(p)) / r, 0., 1.);
}
/** Spiegelung im Bild: vom Ort p in Richtung r. rgb Farbe, a wie sicher (0: nichts getroffen). */
vec4 ssr(vec3 p, vec3 r, float far) {
#if TIER > 1
  if (cfg.y < .5) return vec4(0.);
  const int N = TIER > 2 ? 32 : 18;
  float j = ign(gl_FragCoord.xy), t0 = 0., t = 0., st = far / float(N);
  vec4 a = VP * vec4(p, 1.), b = VP * vec4(r, 0.);
  for (int i = 0; i < N; i++) {
    t0 = t;
    t = far * pow((float(i) + .3 + j) / float(N), 1.7);
    vec4 q = a + b * t;
    if (q.w < .05) break;
    vec2 u = q.xy / q.w * .5 + .5;
    if (any(lessThan(u, vec2(0.))) || any(greaterThan(u, vec2(1.)))) break;
    float z = lineZ(textureLod(tDepth, u, 0.).r), d = q.w - z;
    if (d > 0. && d < max(.35, (t - t0) * 1.8)) {
      for (int k = 0; k < 4; k++) {
        float m = .5 * (t0 + t);
        q = a + b * m;
        u = q.xy / q.w * .5 + .5;
        if (q.w > lineZ(textureLod(tDepth, u, 0.).r)) t = m; else t0 = m;
      }
      vec2 e = smoothstep(vec2(0.), vec2(.12), u) * smoothstep(vec2(0.), vec2(.12), 1. - u);
      return vec4(min(textureLod(tScene, u, 0.).rgb, vec3(12.)), e.x * e.y * smoothstep(1., .7, t / far));
    }
  }
#endif
  return vec4(0.);
}

// ---- Werkstoffe ----
/** Probe eines Werkstoffs: c Farbe um 1 (mit der Grundfarbe malnehmen), h Höhe, n Neigung x, y, ro Rauheit, ao Fugen. */
struct Mat { vec3 c; float h; vec2 n; float ro, ao; };
Mat unpack(vec4 a, vec4 b) { return Mat(a.rgb * 2., a.a, (b.rg - .5) * 2., b.b, b.a); }
Mat mat(int l, vec2 uv) { return unpack(texture(tMatA, vec3(uv, float(l))), texture(tMatN, vec3(uv, float(l)))); }
/** Ohne sichtbare Kacheln: zwei gedrehte Lagen, nach Höhe ineinander geblendet. */
Mat mat2x(int l, vec2 uv) {
  float w = nz(uv * .13 + float(l) * .31).r;
  vec2 q = vec2(uv.x * .809 - uv.y * .588, uv.x * .588 + uv.y * .809) * .83 + .37;
  Mat a = mat(l, uv), b = mat(l, q);
  float k = smoothstep(-.12, .12, (w - .5) * 1.6 + (b.h - a.h) * .5);
  vec2 bn = vec2(b.n.x * .809 + b.n.y * .588, -b.n.x * .588 + b.n.y * .809);
  return Mat(mix(a.c, b.c, k), mix(a.h, b.h, k), mix(a.n, bn, k), mix(a.ro, b.ro, k), mix(a.ao, b.ao, k));
}
/** Neigung g eines Werkstoffs auf die Normale legen: t, b Richtungen von u und v. */
vec3 tilt(vec3 n, vec3 t, vec3 b, vec2 g) { return normalize(n - (t * g.x + b * g.y)); }

/** Farbe eines Zeichens auf weißem Grund: Licht bliche dort aus, deshalb mit w = 1 derselbe Ton als Tinte, dunkel und satt. */
vec3 ink(vec3 c, float w) { return w > 0. ? mix(c, pow(c / max(max(c.r, max(c.g, c.b)), .01), vec3(4.)) * .42, w) : c; }

/** Gitter, Reichweiten, Auswahl und Zeiger auf Boden und Wasser. w: Anteil Schnee, über Wasser 0. */
vec3 hexes(vec3 col, vec2 p, float w) {
  vec2 q;
  ivec2 h = hexAt(p, q);
  if (h.x < 0 || h.y < 0 || h.x >= int(map.x) || h.y >= int(map.y)) return col;
  float px = max(length(fwidth(p)) * .75, .004), g = 9., e = 9., t = 0.;
  vec4 ov = texelFetch(tOver, h, 0), ed = texelFetch(tEdge, h, 0);
  int m = int(ed.r * 255. + .5);
  for (int d = 0; d < 6; d++) {
    float a = float(d) * PI / 3., s = HI - dot(q, vec2(cos(a), sin(a)));
    g = min(g, s);
    if (((m >> d) & 1) == 1 && s < e) e = s, t = dot(q, vec2(-sin(a), cos(a)));
  }
  float lum = max(.35, dot(skyC.rgb + sunC.rgb * .35, vec3(.4)));
  col = mix(col, col * .55 + .02 * lum, (1. - smoothstep(px * .4, px * 1.9, g)) * grid.x);
  if (ov.a > 0.) {
    // Farbiges Licht statt Farbe: Der Boden bleibt, was er ist, sonst sähe erreichbares Land überflutet aus. Eine feine Linie
    // trennt die Felder
    float k = ov.a * grid.z;
    vec3 t = ov.rgb / max(max(ov.r, max(ov.g, ov.b)), .01);
    col = mix(col, (col * mix(1.3, .85, w) + dot(col, vec3(.3, .5, .2)) * .25 * (1. - w)) * mix(vec3(1.), t, clamp(k * 1.9 - .16 + .5 * w, .10, .9)) + ov.rgb * lum * .07, min(1., k * (2.6 + 1.2 * w)));
    col = mix(col, ink(ov.rgb, w) * lum * 1.25, k * (.08 + .55 * smoothstep(.22, 0., g) + 1.1 * (1. - smoothstep(px * .5, px * 1.7, g))));
  }
  if (e < 8.) {
    // Gestrichelt: zwei Striche je Kante, die an den Ecken zusammenlaufen; dafür breiter und ohne viel Schein
    bool da = (m & 64) != 0;
    float l = max(.018, px * 1.1) * (da ? 1.8 : 1.) * (1. + .4 * w), c = smoothstep(l + px, l, e) * mix(.92, 1., w), b = exp(-e * 9.) * (da ? .16 : .42);
    if (da) c *= smoothstep(-.15, .2, cos(t * PI * 4.));
    col = mix(col, ink(ed.gba, w) * lum * 1.35, max(c, b) * grid.z);
  }
  if (h == ivec2(sel.xy) && sel.z > 0.) {
    float pu = .5 + .5 * sin(eye.w * 3.), l = max(.013, px * .9) * (1. + .4 * w), c = smoothstep(l + px, l, abs(g - .055)), b = exp(-abs(g - .055) * 14.) * (.26 + .14 * pu);
    col = mix(col, ink(vec3(1., .74, .34), w) * lum * (1.3 + .25 * pu), max(c, b) * sel.z);
  }
  if (h == ivec2(hov.xy) && hov.z != 0.) {
    vec3 k = hov.w < .5 ? mix(vec3(1., .97, .9), vec3(.6, .7, 1.), w) : hov.w < 1.5 ? vec3(.55, .95, 1.) : hov.w < 2.5 ? vec3(1., .35, .22) : vec3(.6);
    // Klammern in den Ecken statt eines ganzen Rings
    float an = abs(fract((atan(q.y, q.x) / PI) * 3.) - .5) * 2., c = smoothstep(.034 + px, .034, abs(g - .05)) * smoothstep(.42, .30, an) * step(0., hov.z);
    col = mix(col, ink(k, w) * lum * 1.6, max(c, .10 * smoothstep(.6, 0., g)) * abs(hov.z));
  }
  return col;
}
vec3 hexes(vec3 col, vec2 p) { return hexes(col, p, grid.w); }
`;
  const defs = MATS.map((n, i) => `#define M_${n.toUpperCase()} ${i}\n`).join("");
  /** Kopf eines Programms für die Gütestufe tier. */
  const head = (tier) => `#version 300 es\n#define TIER ${tier}\n${defs}${HEAD}`;
  return { NL, MATS, UNIT, head, FLIB };
})();
