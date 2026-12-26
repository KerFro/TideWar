// WebGL2-Grundlage für die 3D-Darstellung, ohne fremde Bibliothek.
//
// Welt: x nach Osten, y nach oben, z nach Süden. Ein Hexfeld hat den Radius 1 (Hex.pos liefert x und z).
// Mittleres Wasser liegt bei y = 0.
//
// Ein Bild entsteht in GL.frame({ cam, env, cast, solid, water, blend }):
//   1. cast()   zeichnet alles, was Schatten wirft, aus Sicht der Sonne
//   2. solid()  undurchsichtige Dinge in ein HDR-Ziel mit Kantenglättung
//   3. water()  Wasser (Mischen an, Tiefe wird geschrieben)
//   4. blend()  Partikel (vormultipliziertes Alpha, Tiefe wird nur geprüft)
//   5. Umgebungsverdeckung, Überstrahlen, Farbabstimmung
//
// Alle Programme (GL.prog) kennen denselben Kopf: Uniform-Block Env, die Texturen tNoise, tWave, tShadow,
// tFow, tOver, tEdge, tHeight und die Funktionen lit(), haze(), fow(), hexes(), nz() …
const GL = (() => {
  let gl = null,
    cv = null,
    ubo = null,
    W = 0,
    H = 0,
    pass = "",
    hdr = true,
    now = 0;
  const keep = [], // Aufbaufunktionen; laufen nach einem Kontextverlust erneut
    progs = [],
    LV = {
      low: { scale: 0.75, msaa: 0, shadow: 1024, ao: 0, bloom: 4, parts: 1200, detail: 0.5 },
      mid: { scale: 1, msaa: 2, shadow: 2048, ao: 0, bloom: 5, parts: 2500, detail: 0.8 },
      high: { scale: 1, msaa: 4, shadow: 3072, ao: 1, bloom: 6, parts: 5000, detail: 1 },
    };
  let Q = { ...LV.high };

  // ---------- Matrizen (spaltenweise, Float32Array(16)) ----------
  const M4 = {
    id: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    mul(a, b, o = new Float32Array(16)) {
      for (let c = 0; c < 4; c++)
        for (let r = 0; r < 4; r++)
          o[c * 4 + r] =
            a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o;
    },
    persp(fov, asp, n, f) {
      const t = 1 / Math.tan(fov / 2);
      return new Float32Array([
        t / asp, 0, 0, 0,
        0, t, 0, 0,
        0, 0, (f + n) / (n - f), -1,
        0, 0, (2 * f * n) / (n - f), 0,
      ]); // prettier-ignore
    },
    ortho(l, r, b, t, n, f) {
      return new Float32Array([
        2 / (r - l), 0, 0, 0,
        0, 2 / (t - b), 0, 0,
        0, 0, -2 / (f - n), 0,
        -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1,
      ]); // prettier-ignore
    },
    look(e, t, up = [0, 1, 0]) {
      const z = V3.norm(V3.sub(e, t)),
        x = V3.norm(V3.cross(up, z)),
        y = V3.cross(z, x);
      return new Float32Array([
        x[0], y[0], z[0], 0,
        x[1], y[1], z[1], 0,
        x[2], y[2], z[2], 0,
        -V3.dot(x, e), -V3.dot(y, e), -V3.dot(z, e), 1,
      ]); // prettier-ignore
    },
    inv(m) {
      const o = new Float32Array(16),
        b = [];
      const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
      b[0] = a00 * a11 - a01 * a10;
      b[1] = a00 * a12 - a02 * a10;
      b[2] = a00 * a13 - a03 * a10;
      b[3] = a01 * a12 - a02 * a11;
      b[4] = a01 * a13 - a03 * a11;
      b[5] = a02 * a13 - a03 * a12;
      b[6] = a20 * a31 - a21 * a30;
      b[7] = a20 * a32 - a22 * a30;
      b[8] = a20 * a33 - a23 * a30;
      b[9] = a21 * a32 - a22 * a31;
      b[10] = a21 * a33 - a23 * a31;
      b[11] = a22 * a33 - a23 * a32;
      const d = 1 / (b[0] * b[11] - b[1] * b[10] + b[2] * b[9] + b[3] * b[8] - b[4] * b[7] + b[5] * b[6]);
      o[0] = (a11 * b[11] - a12 * b[10] + a13 * b[9]) * d;
      o[1] = (a02 * b[10] - a01 * b[11] - a03 * b[9]) * d;
      o[2] = (a31 * b[5] - a32 * b[4] + a33 * b[3]) * d;
      o[3] = (a22 * b[4] - a21 * b[5] - a23 * b[3]) * d;
      o[4] = (a12 * b[8] - a10 * b[11] - a13 * b[7]) * d;
      o[5] = (a00 * b[11] - a02 * b[8] + a03 * b[7]) * d;
      o[6] = (a32 * b[2] - a30 * b[5] - a33 * b[1]) * d;
      o[7] = (a20 * b[5] - a22 * b[2] + a23 * b[1]) * d;
      o[8] = (a10 * b[10] - a11 * b[8] + a13 * b[6]) * d;
      o[9] = (a01 * b[8] - a00 * b[10] - a03 * b[6]) * d;
      o[10] = (a30 * b[4] - a31 * b[2] + a33 * b[0]) * d;
      o[11] = (a21 * b[2] - a20 * b[4] - a23 * b[0]) * d;
      o[12] = (a11 * b[7] - a10 * b[9] - a12 * b[6]) * d;
      o[13] = (a00 * b[9] - a01 * b[7] + a02 * b[6]) * d;
      o[14] = (a31 * b[1] - a30 * b[3] - a32 * b[0]) * d;
      o[15] = (a20 * b[3] - a21 * b[1] + a22 * b[0]) * d;
      return o;
    },
    /** Punkt durch die Matrix, mit Division durch w. */
    pt(m, x, y, z) {
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [
        (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
        (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
        (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
        w,
      ];
    },
    /** Lage: Ort, Drehung um y (yaw), z (pitch, Nase hoch) und x (roll), Maßstab. */
    pose(x, y, z, yaw = 0, pitch = 0, roll = 0, s = 1) {
      const cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        cp = Math.cos(pitch),
        sp = Math.sin(pitch),
        cr = Math.cos(roll),
        sr = Math.sin(roll);
      // R = Ry(-yaw) * Rz(pitch) * Rx(roll); yaw dreht von oben gesehen im Uhrzeigersinn (Osten -> Süden)
      return new Float32Array([
        cy * cp * s, sp * s, sy * cp * s, 0,
        (-cy * sp * cr - sy * sr) * s, cp * cr * s, (-sy * sp * cr + cy * sr) * s, 0,
        (cy * sp * sr - sy * cr) * s, -cp * sr * s, (sy * sp * sr + cy * cr) * s, 0,
        x, y, z, 1,
      ]); // prettier-ignore
    },
    move(x, y, z) {
      const m = M4.id();
      m[12] = x;
      m[13] = y;
      m[14] = z;
      return m;
    },
    scale(x, y = x, z = x) {
      const m = M4.id();
      m[0] = x;
      m[5] = y;
      m[10] = z;
      return m;
    },
    /** Drehung um eine beliebige Achse durch den Ursprung. */
    axis([x, y, z], a) {
      const c = Math.cos(a),
        s = Math.sin(a),
        t = 1 - c;
      return new Float32Array([
        t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0,
        t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
        t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0,
        0, 0, 0, 1,
      ]); // prettier-ignore
    },
  };
  const V3 = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm(a) {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    mix: (a, b, t) => a.map((x, i) => x + (b[i] - x) * t),
  };

  // ---------- Gemeinsamer Shader-Kopf ----------
  const NL = 12; // Punktlichter
  const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
layout(std140) uniform Env {
  mat4 VP;      // Kamera (im Schattendurchlauf: Sonne)
  mat4 LP;      // Sonne
  vec4 eye;     // xyz Kamera, w Zeit in Sekunden
  vec4 sun;     // xyz Richtung zur Sonne, w Stärke der Schatten
  vec4 sunC;    // rgb Licht, w Nacht 0..1
  vec4 skyC;    // rgb Umgebungslicht von oben, w Wasserstand y
  vec4 gndC;    // rgb Umgebungslicht von unten, w Nässe 0..1
  vec4 fogC;    // rgb Dunst, w Dichte
  vec4 wind;    // xy Richtung mal Stärke, z Stärke der Wolkenschatten, w Blitz 0..1
  vec4 map;     // xy Felder (W, H), zw Größe in der Welt
  vec4 wea;     // x Schnee, y Staub, z Dunst ab dieser Entfernung, w Zahl der Punktlichter
  vec4 hov;     // Zeiger: Feld c, r, Stärke, Art (0 neutral, 1 erlaubt, 2 Angriff, 3 gesperrt)
  vec4 sel;     // Auswahl: Feld c, r, Stärke, frei
  vec4 grid;    // x Gitterlinien, y Nebel des Krieges an, z Stärke der Flächen, w frei
  vec4 lp[${NL}]; // Punktlichter: xyz Ort, w Reichweite
  vec4 lc[${NL}]; // rgb
};
uniform sampler2D tNoise;       // kachelbar: r Wolken, g fein, b Zellen, a weißes Rauschen
uniform sampler2D tWave;        // kachelbar: rg Wellennormale, b Höhe
uniform sampler2D tFow;         // r Sicht 0..1 über die Karte
uniform sampler2D tOver;        // je Feld: rgb Farbe, a Stärke der Fläche
uniform sampler2D tEdge;        // je Feld: r Bits der Außenkanten, gba Farbe
uniform sampler2D tHeight;      // r Bodenhöhe über die Karte (von terrain.js)
const float PI = 3.14159265, HX = 1.7320508, HI = .8660254;
vec4 nz(vec2 p) { return texture(tNoise, p); }
float h11(float p) { return fract(sin(p * 91.3458) * 47453.5453); }
float h21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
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
`;
  const FLIB = `
uniform highp sampler2DShadow tShadow;
float cloud(vec2 p) {
  float n = nz(p * .011 + eye.w * vec2(.0021, .0009)).r;
  return 1. - wind.z * smoothstep(.42, .66, n);
}
float shadow(vec3 p, vec3 n) {
  if (sun.w <= 0.) return 1.;
  vec4 q = LP * vec4(p + n * .035 + sun.xyz * .02, 1.);
  vec3 s = q.xyz * .5 + .5;
  if (s.x < 0. || s.y < 0. || s.x > 1. || s.y > 1. || s.z > 1.) return 1.;
  float t = 1. / float(textureSize(tShadow, 0).x), a = 0., r = h21(gl_FragCoord.xy) * 6.283;
  vec2 u = vec2(cos(r), sin(r)) * t;
  mat2 m = mat2(u.x, u.y, -u.y, u.x);
  a += texture(tShadow, vec3(s.xy + m * vec2(.35, .1), s.z));
  a += texture(tShadow, vec3(s.xy + m * vec2(-1.1, .6), s.z));
  a += texture(tShadow, vec3(s.xy + m * vec2(.6, 1.3), s.z));
  a += texture(tShadow, vec3(s.xy + m * vec2(1.5, -.7), s.z));
  a += texture(tShadow, vec3(s.xy + m * vec2(-.5, -1.5), s.z));
  a += texture(tShadow, vec3(s.xy + m * vec2(-1.7, -.6), s.z));
  vec2 f = smoothstep(vec2(0.), vec2(.06), s.xy) * smoothstep(vec2(0.), vec2(.06), 1. - s.xy);
  return mix(1., a / 6., sun.w * f.x * f.y);
}
/** Himmel in Richtung d (für Spiegelungen). */
vec3 sky(vec3 d) {
  float h = clamp(d.y, -.2, 1.);
  vec3 c = mix(fogC.rgb * 1.05, skyC.rgb * 1.5, smoothstep(-.02, .55, h));
  return mix(gndC.rgb, c, smoothstep(-.12, .04, d.y));
}
/** Beleuchtung: Farbe, Normale, Ort, Rauheit, Metall, Verdeckung -> Licht (linear, HDR). */
vec3 lit(vec3 alb, vec3 n, vec3 p, float ro, float me, float ao) {
  vec3 v = normalize(eye.xyz - p), l = sun.xyz, h = normalize(v + l);
  float nl = max(dot(n, l), 0.), nh = max(dot(n, h), 0.), nv = clamp(dot(n, v), 1e-3, 1.), lh = max(dot(l, h), 0.);
  float sh = nl > 0. ? shadow(p, n) * cloud(p.xz) : 0.;
  float a = max(ro * ro, .003), a2 = a * a, dn = nh * nh * (a2 - 1.) + 1.;
  float sp = min(a2 / (4. * dn * dn * max(.1, lh * lh) * (ro + .5)), 24.);
  vec3 f0 = mix(vec3(.04), alb, me), dif = alb * (1. - me);
  vec3 c = (dif + f0 * sp) * sunC.rgb * nl * sh;
  // Umgebung: Himmel oben, Boden unten, dazu ein Hauch Gegenlicht für lesbare Kanten
  vec3 amb = mix(gndC.rgb, skyC.rgb, n.y * .5 + .5);
  vec3 F = f0 + (max(vec3(1. - ro), f0) - f0) * pow(1. - nv, 5.);
  c += (dif * amb + sky(reflect(-v, n)) * F * (1. - ro * .55)) * ao;
  int k = int(wea.w);
  for (int i = 0; i < k; i++) {
    vec3 d = lp[i].xyz - p;
    float q = dot(d, d), R = lp[i].w, at = max(0., 1. - q / (R * R));
    c += (dif + .3 * f0) * lc[i].rgb * at * at * (.25 + .75 * max(dot(n, d * inversesqrt(q + 1e-4)), 0.));
  }
  return c + dif * wind.w * vec3(.8, .9, 1.2) * (n.y * .5 + .5);
}
vec3 haze(vec3 c, vec3 p) {
  float d = max(0., length(eye.xyz - p) - wea.z), f = 1. - exp(-d * fogC.w);
  f *= mix(1., .55, smoothstep(0., 3., p.y));
  return mix(c, fogC.rgb, clamp(f, 0., 1.));
}
/** Nebel des Krieges: Was niemand sieht, liegt grau im Dunst. */
vec3 fow(vec3 c, vec2 p) {
  if (grid.y < .5) return c;
  float v = texture(tFow, mapUV(p)).r, l = dot(c, vec3(.3, .55, .15));
  float n = nz(p * .035 + eye.w * vec2(.004, .002)).r;
  vec3 d = mix(vec3(l), c, .3) * vec3(.30, .35, .43) + skyC.rgb * .10 * smoothstep(.3, .8, n);
  return mix(d, c, smoothstep(.05, .95, v));
}
/** Gitter, Reichweiten, Auswahl und Zeiger auf Boden und Wasser. */
vec3 hexes(vec3 col, vec2 p) {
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
    float k = ov.a * grid.z;
    col = mix(col, ov.rgb * lum * 1.15, k * (.62 + .38 * smoothstep(.30, 0., g)));
  }
  if (e < 8.) {
    // Gestrichelt: zwei Striche je Kante, die an den Ecken zusammenlaufen; dafür breiter und ohne viel Schein
    bool da = (m & 64) != 0;
    float w = max(.022, px * 1.2) * (da ? 1.6 : 1.), c = smoothstep(w + px, w, e) * .92, b = exp(-e * 8.) * (da ? .16 : .34);
    if (da) c *= smoothstep(-.15, .2, cos(t * PI * 4.));
    col = mix(col, ed.gba * lum * 1.35, max(c, b) * grid.z);
  }
  if (h == ivec2(sel.xy) && sel.z > 0.) {
    float pu = .5 + .5 * sin(eye.w * 4.), w = max(.022, px) + .008 * pu, c = smoothstep(w + px, w, abs(g - .06));
    col = mix(col, vec3(1., .74, .34) * lum * (1.3 + .3 * pu), c * sel.z);
  }
  if (h == ivec2(hov.xy) && hov.z > 0.) {
    vec3 k = hov.w < .5 ? vec3(1., .97, .9) : hov.w < 1.5 ? vec3(.55, .95, 1.) : hov.w < 2.5 ? vec3(1., .35, .22) : vec3(.6);
    // Klammern in den Ecken statt eines ganzen Rings
    float an = abs(fract((atan(q.y, q.x) / PI) * 3.) - .5) * 2., c = smoothstep(.034 + px, .034, abs(g - .05)) * smoothstep(.42, .30, an);
    col = mix(col, k * lum * 1.6, max(c, .10 * smoothstep(.6, 0., g)) * hov.z);
  }
  return col;
}
`;

  // ---------- Programme ----------
  const UNIT = { tNoise: 0, tWave: 1, tShadow: 2, tFow: 3, tOver: 4, tEdge: 5, tHeight: 6 };
  /** Programm aus Vertex- und Fragment-Quelltext (ohne Kopf). defs: { NAME: Wert }. */
  function prog(name, vs, fs, defs = {}) {
    const p = { name, vs, fs, defs, id: null, job: null, u: {}, use, set };
    progs.push(p);
    if (gl) build(p);
    return p;
    function use() {
      if (!p.id) build(p);
      gl.useProgram(p.id);
      return p;
    }
    /** Setzt Uniforms nach Namen; unbekannte Namen werden übergangen. */
    function set(o) {
      for (const k in o) {
        const u = p.u[k];
        if (!u) continue;
        const v = o[k];
        switch (u.type) {
          case gl.FLOAT:
            v.length != null ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v);
            break;
          case gl.FLOAT_VEC2:
            gl.uniform2fv(u.loc, v);
            break;
          case gl.FLOAT_VEC3:
            gl.uniform3fv(u.loc, v);
            break;
          case gl.FLOAT_VEC4:
            gl.uniform4fv(u.loc, v);
            break;
          case gl.FLOAT_MAT4:
            gl.uniformMatrix4fv(u.loc, false, v);
            break;
          default:
            gl.uniform1i(u.loc, v);
        }
      }
      return p;
    }
  }
  /** Gibt ein Programm zum Übersetzen auf, ohne auf das Ergebnis zu warten. */
  function kick(p) {
    if (p.id || p.job) return;
    const d = Object.entries(p.defs)
      .map(([k, v]) => `#define ${k} ${v}\n`)
      .join("");
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return [s, src];
    };
    const [v, vsrc] = sh(gl.VERTEX_SHADER, HEAD + d + p.vs),
      [f, fsrc] = sh(gl.FRAGMENT_SHADER, HEAD + d + FLIB + p.fs);
    const id = gl.createProgram();
    gl.attachShader(id, v);
    gl.attachShader(id, f);
    gl.linkProgram(id);
    p.job = { id, v, vsrc, f, fsrc };
  }
  /** Übersetzt, prüft und verdrahtet ein Programm; blockiert, bis es fertig ist. */
  function build(p) {
    kick(p);
    const { id, v, vsrc, f, fsrc } = p.job;
    p.job = null;
    p.id = id;
    if (!gl.getProgramParameter(p.id, gl.LINK_STATUS) && !gl.isContextLost()) {
      for (const [s, src] of [
        [v, vsrc],
        [f, fsrc],
      ]) {
        const l = gl.getShaderInfoLog(s);
        if (l && !gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          const n = +(/ERROR: \d+:(\d+)/.exec(l) || [])[1],
            t = src.split("\n");
          throw new Error(
            `Shader ${p.name}: ${l}\n` +
              t.slice(Math.max(0, n - 4), n + 3).map((x, i) => `${Math.max(1, n - 3) + i}: ${x}`).join("\n"),
          );
        }
      }
      throw new Error(`Shader ${p.name}: ${gl.getProgramInfoLog(p.id)}`);
    }
    p.u = {};
    gl.useProgram(p.id);
    const b = gl.getUniformBlockIndex(p.id, "Env");
    if (b != gl.INVALID_INDEX) gl.uniformBlockBinding(p.id, b, 0);
    for (let i = gl.getProgramParameter(p.id, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
      const a = gl.getActiveUniform(p.id, i),
        n = a.name.replace(/\[0\]$/, ""),
        loc = gl.getUniformLocation(p.id, a.name);
      if (!loc) continue;
      p.u[n] = { loc, type: a.type };
      if (UNIT[n] != null) gl.uniform1i(loc, UNIT[n]);
    }
    gl.deleteShader(v);
    gl.deleteShader(f);
  }

  // ---------- Texturen ----------
  /** Textur anlegen. o: { w, h, data, fmt: "rgba8" | "r8" | "rgba16f" | "r32f" | "r16f" | "depth", near, clamp, mip } */
  function tex(o) {
    const t = o.id || gl.createTexture(),
      [i, f, y] = {
        rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
        r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
        rgba16f: hdr ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
        r32f: [gl.R32F, gl.RED, gl.FLOAT],
        r16f: [gl.R16F, gl.RED, gl.FLOAT],
        depth: [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT],
      }[o.fmt || "rgba8"];
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (o.src) gl.texImage2D(gl.TEXTURE_2D, 0, i, f, y, o.src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, i, o.w, o.h, 0, f, y, o.data || null);
    const near = o.near || o.fmt == "r32f" || (o.fmt == "depth" && !o.cmp);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      o.mip ? gl.LINEAR_MIPMAP_LINEAR : near ? gl.NEAREST : gl.LINEAR,
    );
    const wr = o.clamp === false || o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
    if (o.cmp) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    }
    if (o.mip) {
      gl.generateMipmap(gl.TEXTURE_2D);
      const x = gl.getExtension("EXT_texture_filter_anisotropic");
      if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    }
    return t;
  }
  function bind(unit, t) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
  }
  /** Kachelbares Rauschen: Gitterwerte weich überblendet, mehrere Oktaven. */
  function noiseData(n = 256) {
    let s = 1234567;
    const rnd = () => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        return (s >>> 0) / 4294967296;
      },
      layer = (cells) => {
        const L = Float32Array.from({ length: cells * cells }, rnd),
          o = new Float32Array(n * n);
        for (let y = 0; y < n; y++) {
          const v = (y / n) * cells,
            y0 = v | 0,
            fy = v - y0,
            sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10),
            a = (y0 % cells) * cells,
            b = ((y0 + 1) % cells) * cells;
          for (let x = 0; x < n; x++) {
            const u = (x / n) * cells,
              x0 = u | 0,
              fx = u - x0,
              sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10),
              x1 = (x0 + 1) % cells,
              p = L[a + x0] + (L[a + x1] - L[a + x0]) * sx,
              q = L[b + x0] + (L[b + x1] - L[b + x0]) * sx;
            o[y * n + x] = p + (q - p) * sy;
          }
        }
        return o;
      },
      fbm = (c0, oct) => {
        const o = new Float32Array(n * n);
        let a = 1,
          t = 0;
        for (let i = 0, c = c0; i < oct; i++, c *= 2, a *= 0.5) {
          const l = layer(c);
          for (let k = 0; k < o.length; k++) o[k] += l[k] * a;
          t += a;
        }
        let lo = 9,
          hi = -9;
        for (const v of o) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
        for (let k = 0; k < o.length; k++) o[k] = (o[k] - lo) / (hi - lo);
        return o;
      },
      A = fbm(4, 5),
      B = fbm(16, 4),
      // Zellen: Abstand zum nächsten Punkt
      G = 14,
      P = Array.from({ length: G * G }, () => [rnd(), rnd()]),
      out = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const k = y * n + x,
          u = (x / n) * G,
          v = (y / n) * G,
          cx = u | 0,
          cy = v | 0;
        let d = 9;
        for (let j = -1; j < 2; j++)
          for (let i = -1; i < 2; i++) {
            const q = P[((cy + j + G) % G) * G + ((cx + i + G) % G)];
            d = Math.min(d, (cx + i + q[0] - u) ** 2 + (cy + j + q[1] - v) ** 2);
          }
        out[k * 4] = A[k] * 255;
        out[k * 4 + 1] = B[k] * 255;
        out[k * 4 + 2] = Math.min(1, Math.sqrt(d)) * 255;
        out[k * 4 + 3] = rnd() * 255;
      }
    return out;
  }
  /** Kachelbare Wellen aus vielen gerichteten Sinuswellen: Normale in rg, Höhe in b. */
  function waveData(n = 256) {
    let s = 777;
    const rnd = () => {
        s = (s * 16807) % 2147483647;
        return s / 2147483647;
      },
      L = [];
    for (let i = 0; i < 34; i++) {
      const k = 2 + rnd() ** 1.6 * 22,
        a = (rnd() - 0.5) * 2.6 + 0.6,
        kx = Math.round(Math.cos(a) * k),
        ky = Math.round(Math.sin(a) * k),
        q = Math.hypot(kx, ky) || 1;
      L.push([kx, ky, rnd() * 6.283, 1 / Math.pow(q, 1.15)]);
    }
    const out = new Uint8Array(n * n * 4),
      T = Float32Array.from({ length: n * 2 }, (_, i) => Math.sin((i / n) * 6.283185)),
      hs = new Float32Array(n * n);
    let m = 0;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let h = 0;
        for (const [kx, ky, ph, a] of L) {
          const t = (((kx * x + ky * y + (ph / 6.283185) * n) % n) + n) % n;
          // spitze Kämme, breite Täler
          const w = T[t | 0] * 0.5 + 0.5;
          h += w * w * a;
        }
        hs[y * n + x] = h;
        m = Math.max(m, h);
      }
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const k = y * n + x,
          g = (a, b) => (hs[((b + n) % n) * n + ((a + n) % n)] / m) * 14,
          dx = g(x + 1, y) - g(x - 1, y),
          dy = g(x, y + 1) - g(x, y - 1);
        out[k * 4] = Math.max(0, Math.min(255, 127.5 - dx * 110));
        out[k * 4 + 1] = Math.max(0, Math.min(255, 127.5 - dy * 110));
        out[k * 4 + 2] = (hs[k] / m) * 255;
        out[k * 4 + 3] = 255;
      }
    return out;
  }

  // ---------- Zwischenbilder ----------
  let T = {}; // alle Ziele der aktuellen Größe
  const status = (n) => {
    const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (s != gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error(`Zwischenbild ${n}: ${s}`);
  };
  function target(w, h, fmt = "rgba16f") {
    const t = tex({ w, h, fmt }),
      f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    status("Farbe");
    return { t, f, w, h };
  }
  function drop(o) {
    for (const x of o.rb || []) gl.deleteRenderbuffer(x);
    for (const x of o.tx || []) gl.deleteTexture(x);
    for (const x of o.fb || []) gl.deleteFramebuffer(x);
  }
  /** Legt alle Ziele für w × h Bildpunkte an. */
  function targets(w, h) {
    if (T.w == w && T.h == h && T.msaa == Q.msaa && T.ao == Q.ao && T.nb == Q.bloom) return T;
    drop(T);
    const o = { w, h, msaa: Q.msaa, ao: Q.ao, nb: Q.bloom, rb: [], tx: [], fb: [] };
    const col = target(w, h),
      dep = tex({ w, h, fmt: "depth" });
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dep, 0);
    status("Szene");
    o.col = col;
    o.dep = dep;
    o.tx.push(col.t, dep);
    o.fb.push(col.f);
    const n = Math.min(Q.msaa, gl.getParameter(gl.MAX_SAMPLES));
    if (n > 1) {
      const c = gl.createRenderbuffer(),
        d = gl.createRenderbuffer(),
        f = gl.createFramebuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, c);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, hdr ? gl.RGBA16F : gl.RGBA8, w, h);
      gl.bindRenderbuffer(gl.RENDERBUFFER, d);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
      status("Kantenglättung");
      o.ms = f;
      o.rb.push(c, d);
      o.fb.push(f);
    }
    o.bl = [];
    for (let i = 0, a = w >> 1, b = h >> 1; i < Q.bloom && a > 4 && b > 4; i++, a >>= 1, b >>= 1) {
      const d = target(a, b),
        u = target(a, b);
      o.bl.push([d, u]);
      o.tx.push(d.t, u.t);
      o.fb.push(d.f, u.f);
    }
    if (Q.ao) {
      o.a1 = target(w >> 1, h >> 1, "r8");
      o.a2 = target(w >> 1, h >> 1, "r8");
      o.tx.push(o.a1.t, o.a2.t);
      o.fb.push(o.a1.f, o.a2.f);
    }
    return (T = o);
  }
  let SH = null; // Schattenkarte
  function shadowMap() {
    if (SH && SH.n == Q.shadow) return SH;
    if (SH) drop({ tx: [SH.t], fb: [SH.f] });
    const t = tex({ w: Q.shadow, h: Q.shadow, fmt: "depth", cmp: 1 }),
      f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    status("Schatten");
    return (SH = { t, f, n: Q.shadow });
  }

  // ---------- Nachbearbeitung ----------
  const FULL = `out vec2 uv; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
  const pDown = prog(
      "bloom-down",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tex0; uniform vec2 px; uniform float cut;
      vec3 s(vec2 d) { vec3 c = min(texture(tex0, uv + d * px).rgb, vec3(40.)); return c / (1. + cut * max(c.r, max(c.g, c.b))); }
      void main() {
        vec3 a = s(vec2(0.)) * .125 + (s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1))) * .125
          + (s(vec2(-2, 0)) + s(vec2(2, 0)) + s(vec2(0, -2)) + s(vec2(0, 2))) * .0625
          + (s(vec2(-2, -2)) + s(vec2(2, -2)) + s(vec2(-2, 2)) + s(vec2(2, 2))) * .03125;
        if (cut > 0.) { float l = max(a.r, max(a.g, a.b)); a *= smoothstep(.35, .95, l); a = a / max(.02, 1. - .9 * l); }
        o = vec4(a, 1.);
      }`,
    ),
    pUp = prog(
      "bloom-up",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tex0, tex1; uniform vec2 px; uniform float k;
      vec3 s(vec2 d) { return texture(tex0, uv + d * px).rgb; }
      void main() {
        vec3 a = s(vec2(0.)) * 4. + (s(vec2(-1, 0)) + s(vec2(1, 0)) + s(vec2(0, -1)) + s(vec2(0, 1))) * 2.
          + s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1));
        o = vec4(a / 16. * k + texture(tex1, uv).rgb, 1.);
      }`,
    ),
    pAO = prog(
      "ao",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tDepth; uniform mat4 iP, P; uniform vec2 px;
      vec3 at(vec2 u) { float d = texture(tDepth, u).r; vec4 q = iP * vec4(vec3(u, d) * 2. - 1., 1.); return q.xyz / q.w; }
      void main() {
        float d0 = texture(tDepth, uv).r;
        if (d0 >= 1.) { o = vec4(1.); return; }
        vec3 p = at(uv), l = at(uv - vec2(px.x, 0.)), r = at(uv + vec2(px.x, 0.)), t = at(uv - vec2(0., px.y)), b = at(uv + vec2(0., px.y));
        vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p, dy = abs(t.z - p.z) < abs(b.z - p.z) ? p - t : b - p;
        vec3 n = normalize(cross(dx, dy));
        float R = .42, a = 0., w = 0., j = h21(gl_FragCoord.xy) * 6.283;
        for (int i = 0; i < 12; i++) {
          float f = (float(i) + .6) / 12., g = j + float(i) * 2.39996;
          vec2 s = vec2(cos(g), sin(g)) * f * R * P[1][1] * .5 / -p.z;
          vec3 q = at(uv + s * vec2(px.x / px.y, 1.)) - p;
          float m = dot(q, q), v = dot(q, n) - .012 * -p.z * .12;
          a += max(0., v) / (m + .02) * smoothstep(R * R, 0., m) * R;
          w += 1.;
        }
        o = vec4(clamp(1. - a / w * 2.3, 0., 1.));
      }`,
    ),
    pBlur = prog(
      "ao-blur",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tex0, tDepth; uniform vec2 px; uniform vec2 zn;
      float z(vec2 u) { float d = texture(tDepth, u).r * 2. - 1.; return 2. * zn.x * zn.y / (zn.y + zn.x - d * (zn.y - zn.x)); }
      void main() {
        float z0 = z(uv), a = 0., w = 0.;
        for (int i = -2; i <= 2; i++) { vec2 u = uv + px * float(i) * 1.2; float k = exp(-float(i * i) * .25) * max(0., 1. - abs(z(u) - z0) * 2.5); a += texture(tex0, u).r * k; w += k; }
        o = vec4(a / max(w, .001));
      }`,
    ),
    pEnd = prog(
      "final",
      FULL,
      `in vec2 uv; out vec4 o;
      uniform sampler2D tex0, tBloom, tAO; uniform vec4 look; // Belichtung, Sättigung, Vignette, Überstrahlen
      uniform vec4 tint; // rgb Farbstich, a Körnung
      uniform vec4 veil; // rgb Schleier, a Stärke
      uniform float useAO, keepA, tilt; uniform vec2 px;
      vec3 aces(vec3 x) { x *= .40; return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
      void main() {
        vec4 t = texture(tex0, uv);
        vec3 c = t.rgb;
        if (tilt > 0.) {
          // Modell-Unschärfe oben und unten im Bild
          float b = smoothstep(.16, .55, abs(uv.y - .47)) * tilt;
          if (b > .01) {
            vec3 s = c; float w = 1.;
            for (int i = 0; i < 10; i++) { float a = float(i) * 2.39996, r = sqrt((float(i) + .5) / 10.) * b * 7.; s += min(texture(tex0, uv + vec2(cos(a), sin(a)) * r * px).rgb, vec3(12.)); w += 1.; }
            c = s / w;
          }
        }
        if (useAO > 0.) c *= mix(vec3(1.), mix(vec3(.10, .11, .17), vec3(1.), texture(tAO, uv).r), useAO);
        c += texture(tBloom, uv).rgb * look.w;
        c *= look.x * tint.rgb;
        c = aces(c);
        c = pow(c, vec3(1. / 2.2));
        float l = dot(c, vec3(.3, .59, .11));
        c = mix(vec3(l), c, look.y);
        c = c * c * (3. - 2. * c) * .22 + c * .78; // leichte S-Kurve
        vec2 q = uv - .5;
        c *= 1. - look.z * smoothstep(.16, .62, dot(q, q) * 1.25);
        c = mix(c, veil.rgb, veil.a);
        c += (h21(gl_FragCoord.xy + fract(eye.w) * 61.) - .5) * tint.a;
        o = keepA > .5 ? vec4(c * t.a, t.a) : vec4(c, 1.);
      }`,
    );

  // ---------- Netze und Stapel ----------
  /** Netz aus dem Ergebnis von Shape.done(): { data, n }. 20 Byte je Ecke: Ort 3f, Normale 4b, Farbe 4ub. */
  function mesh(s) {
    const m = { s, n: s.n, vb: null, box: s.box };
    m.make = () => {
      m.vb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, m.vb);
      gl.bufferData(gl.ARRAY_BUFFER, s.data, gl.STATIC_DRAW);
    };
    keep.push(m.make);
    if (gl) m.make();
    return m;
  }
  const IS = 20; // Werte je Exemplar: Matrix 3x4, Farbe+Blitz, Zustand
  const VM = `
    layout(location = 0) in vec3 aP; layout(location = 1) in vec4 aN; layout(location = 2) in vec4 aC;
    layout(location = 3) in vec4 iA; layout(location = 4) in vec4 iB; layout(location = 5) in vec4 iC;
    layout(location = 6) in vec4 iT; layout(location = 7) in vec4 iF;
    out vec3 vP, vN, vL; out vec4 vC; flat out vec4 vT, vF; flat out int vM;
    void main() {
      int m = int(aC.a * 255. + .5);
      vec4 p = vec4(aP, 1.);
      vec3 n = aN.xyz;
      vec3 o = vec3(iA.w, iB.w, iC.w);
      if (m == 8) { // Fahne: weht vom Mast weg
        float k = p.x * 5. + eye.w * 7. + iF.z * 6.;
        p.z += sin(k) * .10 * smoothstep(0., .5, abs(p.x)); n.x += cos(k) * .45; n = normalize(n);
      }
      vL = p.xyz;
      vP = vec3(dot(iA, p), dot(iB, p), dot(iC, p));
      if (m == 7) { // Laub wiegt sich, oben mehr als unten
        float h = max(0., vP.y - o.y), k = eye.w * 1.7 + o.x * .9 + o.z * 1.3;
        vP.xz += wind.xy * h * h * (.10 + .07 * sin(k) + .04 * sin(k * 2.7 + p.x * 3.));
      }
      vN = normalize(vec3(dot(iA.xyz, n), dot(iB.xyz, n), dot(iC.xyz, n)));
      vC = vec4(aC.rgb, aN.w); vT = iT; vF = iF; vM = m;
      gl_Position = VP * vec4(vP, 1.);
    }`;
  const pMesh = prog(
      "mesh",
      VM,
      `in vec3 vP, vN, vL; in vec4 vC; flat in vec4 vT, vF; flat in int vM; out vec4 o;
      void main() {
        if (vF.y < 1. && nz(vL.xy * .9 + vL.z * .7).g + .02 > vF.y) discard;
        vec3 n = normalize(gl_FrontFacing ? vN : -vN), c = vC.rgb * vC.rgb, e = vec3(0.);
        float ro = .82, me = 0., ao = clamp(vC.a, 0., 1.);
        if (vM == 1) { c = vT.rgb * mix(.55, 1.25, vC.r); ro = .55; }
        else if (vM == 2) { ro = .38; me = .75; }
        else if (vM == 3) { ro = .92; }
        else if (vM == 4) { ro = .10; me = .25; }
        else if (vM == 5) { ro = .4; e = c * 5. * smoothstep(.25, .8, sunC.w) * (.8 + .2 * h11(floor(vF.z * 97.) + 1.)); }
        else if (vM == 6) { e = c * (3. + 2. * vF.w); }
        else if (vM == 7) { ro = .9; float s = max(0., dot(-n, sun.xyz)); e = c * sunC.rgb * s * .18; c *= .82 + .36 * nz(vP.xz * .21).r; }
        else if (vM == 8) { c = vT.rgb * mix(.6, 1.2, vC.r); ro = .85; }
        else if (vM == 9) { c = mix(c, vec3(.75), .25); ro = .22; }
        bool own = vM == 1;
        // Schmutz und Brandspuren
        if (vF.x > 0.) { float d = nz(vL.xz * .7 + vL.y * .5).g; c *= mix(1., .22, smoothstep(1. - vF.x, 1.25 - vF.x, d + .15)); }
        // Wetter: Nässe dunkelt ab und glänzt, Schnee und Staub liegen oben auf
        float up = smoothstep(.45, .85, n.y);
        if (vM < 5 || vM == 7) {
          c *= 1. - .28 * gndC.w; ro = mix(ro, ro * .45, gndC.w * up);
          // Die Seitenfarbe bleibt frei bis auf ein paar Flecken: Freund und Feind muss man auch im Schneetreiben unterscheiden
          float k = nz(vL.xz * .4 + vL.y * .3).g, on = own ? .85 * smoothstep(.56, .66, k) : smoothstep(.25, .6, k + up * .35);
          c = mix(c, vec3(.86, .90, .95), wea.x * up * on);
          c = mix(c, vec3(.55, .40, .24), wea.y * up * (own ? .06 : .45));
        }
        vec3 l = lit(c, n, vP, ro, me, ao) + e;
        l = fow(mix(l, vec3(2.4), vT.a), vP.xz);
        vec3 h = haze(l, vP);
        o = vec4(own ? mix(h, l, .6 * wea.y) : h, 1.); // auch der Sandsturm verschluckt die Seitenfarbe nur halb
      }`,
    ),
    pCast = prog(
      "mesh-cast",
      VM,
      `in vec3 vP, vN, vL; in vec4 vC; flat in vec4 vT, vF; flat in int vM; out vec4 o;
      void main() { if (vF.y < 1. && nz(vL.xy * .9 + vL.z * .7).g + .02 > vF.y) discard; o = vec4(1.); }`,
    );
  /** Stapel gleicher Netze. o: { max, cast: wirft Schatten, two: beidseitig } */
  function batch(m, o = {}) {
    const B = { m, n: 0, cast: o.cast !== false, two: !!o.two, a: new Float32Array((o.max || 16) * IS), dirty: true };
    let vao = null,
      ib = null,
      cap = 0;
    const make = () => {
      vao = null;
      B.dirty = true;
    };
    keep.push(make);
    const wire = () => {
      vao = gl.createVertexArray();
      ib = gl.createBuffer();
      cap = 0;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.vb);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.BYTE, true, 20, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 20, 16);
      gl.bindBuffer(gl.ARRAY_BUFFER, ib);
      for (let i = 0; i < 5; i++) {
        gl.enableVertexAttribArray(3 + i);
        gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, IS * 4, i * 16);
        gl.vertexAttribDivisor(3 + i, 1);
      }
    };
    /** Exemplar hinzufügen: Matrix, Farbe [r,g,b] (linear), o: { flash, hurt, alpha, ph, glow } */
    B.put = (M, t, x) => {
      if ((B.n + 1) * IS > B.a.length) {
        const a = new Float32Array(B.a.length * 2);
        a.set(B.a);
        B.a = a;
      }
      const a = B.a,
        k = B.n++ * IS;
      a[k] = M[0];
      a[k + 1] = M[4];
      a[k + 2] = M[8];
      a[k + 3] = M[12];
      a[k + 4] = M[1];
      a[k + 5] = M[5];
      a[k + 6] = M[9];
      a[k + 7] = M[13];
      a[k + 8] = M[2];
      a[k + 9] = M[6];
      a[k + 10] = M[10];
      a[k + 11] = M[14];
      a[k + 12] = t ? t[0] : 1;
      a[k + 13] = t ? t[1] : 1;
      a[k + 14] = t ? t[2] : 1;
      a[k + 15] = (x && x.flash) || 0;
      a[k + 16] = (x && x.hurt) || 0;
      a[k + 17] = x && x.alpha != null ? x.alpha : 1;
      a[k + 18] = (x && x.ph) || 0;
      a[k + 19] = (x && x.glow) || 0;
      B.dirty = true;
      return B.n - 1;
    };
    B.clear = () => {
      B.n = 0;
      B.dirty = true;
    };
    B.draw = (P) => {
      if (!B.n || !m.n || (pass == "cast" && !B.cast)) return;
      if (!vao) wire();
      gl.bindVertexArray(vao);
      if (B.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, ib);
        if (B.n > cap) {
          cap = B.a.length / IS;
          gl.bufferData(gl.ARRAY_BUFFER, B.a, gl.DYNAMIC_DRAW);
        } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, B.a, 0, B.n * IS);
        B.dirty = false;
      }
      (P || (pass == "cast" ? pCast : pMesh)).use();
      if (B.two) gl.disable(gl.CULL_FACE);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, m.n, B.n);
      if (B.two) gl.enable(gl.CULL_FACE);
    };
    B.free = () => {
      if (vao) {
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(ib);
      }
      vao = null;
      keep.splice(keep.indexOf(make), 1);
    };
    return B;
  }

  // ---------- Felder einfärben, Nebel des Krieges ----------
  const over = { w: 0, h: 0, t: null, e: null, a: null, b: null };
  /** Flächen und Kanten: list = [{ hex: Set | Array von Indizes, fill: [r,g,b], a, edge: [r,g,b] }], spätere oben. */
  function areas(w, h, list) {
    const n = w * h;
    if (over.w != w || over.h != h || !over.t) {
      over.w = w;
      over.h = h;
      over.a = new Uint8Array(n * 4);
      over.b = new Uint8Array(n * 4);
      if (over.t) gl.deleteTexture(over.t);
      if (over.e) gl.deleteTexture(over.e);
      over.t = tex({ w, h, near: 1, data: over.a });
      over.e = tex({ w, h, near: 1, data: over.b });
    }
    over.a.fill(0);
    over.b.fill(0);
    const N = Hex.topo(w, h);
    for (const l of list || []) {
      const S = l.hex instanceof Set ? l.hex : new Set(l.hex);
      for (const i of S) {
        if (l.fill) {
          over.a[i * 4] = l.fill[0] * 255;
          over.a[i * 4 + 1] = l.fill[1] * 255;
          over.a[i * 4 + 2] = l.fill[2] * 255;
          over.a[i * 4 + 3] = (l.a ?? 0.3) * 255;
        }
        if (l.edge) {
          let m = 63;
          for (let k = 0; k < N[i].length; k += 2) if (S.has(N[i][k + 1])) m &= ~(1 << N[i][k]);
          if (m) {
            over.b[i * 4] = l.dash ? m | 64 : m;
            for (let k = 0; k < 3; k++) over.b[i * 4 + 1 + k] = l.edge[k] * 255;
          }
        }
      }
    }
    for (const [t, d] of [
      [over.t, over.a],
      [over.e, over.b],
    ]) {
      gl.activeTexture(gl.TEXTURE15);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d);
    }
  }
  const mist = { w: 0, h: 0, t: null, on: 0, cur: null, goal: null, out: null, near: null, busy: 0 };
  /** Sichtbare Felder (Uint8Array oder null = alles sichtbar). Der Übergang läuft weich in frame(). */
  function sight(w, h, V, snap) {
    const R = 5,
      gx = (w + 2) * R,
      gy = (h + 2) * R;
    if (mist.w != w || mist.h != h || !mist.t) {
      Object.assign(mist, { w, h, cur: new Float32Array(gx * gy).fill(1), goal: new Float32Array(gx * gy), out: new Uint8Array(gx * gy) });
      if (mist.t) gl.deleteTexture(mist.t);
      mist.t = tex({ w: gx, h: gy, fmt: "r8", data: mist.out });
      // je Bildpunkt die Felder der Umgebung mit Gewicht
      const ww = Hex.X * (w + 0.5),
        wh = 1.5 * (h - 1) + 2;
      mist.near = [];
      for (let y = 0; y < gy; y++)
        for (let x = 0; x < gx; x++) {
          const px = ((x + 0.5) / gx) * (ww + 2 * Hex.X) - Hex.X,
            pz = ((y + 0.5) / gy) * (wh + 3) - 1.5,
            a = Hex.from(px, pz),
            l = [];
          let s = 0;
          for (const [c, r] of [[a.c, a.r], ...Hex.DIR[a.r & 1].map(([i, j]) => [a.c + i, a.r + j])]) {
            const [qx, qz] = Hex.pos(c, r),
              d = Math.hypot(qx - px, qz - pz),
              g = Math.max(0, 1.35 - d) ** 2;
            if (!g) continue;
            s += g;
            const cc = Math.max(0, Math.min(w - 1, c)),
              rr = Math.max(0, Math.min(h - 1, r));
            l.push(rr * w + cc, g);
          }
          for (let i = 1; i < l.length; i += 2) l[i] /= s || 1;
          mist.near.push(l);
        }
      snap = true;
    }
    mist.on = V ? 1 : 0;
    for (let i = 0; i < mist.goal.length; i++) {
      let s = V ? 0 : 1;
      if (V) for (let k = 0, l = mist.near[i]; k < l.length; k += 2) if (V[l[k]]) s += l[k + 1];
      mist.goal[i] = s;
    }
    if (snap) mist.cur.set(mist.goal);
    mist.busy = 1;
  }
  function mistStep(dt) {
    if (!mist.t || !mist.busy) return;
    const k = 1 - Math.exp(-dt * 5);
    let m = 0;
    for (let i = 0; i < mist.cur.length; i++) {
      const d = mist.goal[i] - mist.cur[i];
      mist.cur[i] += d * k;
      m = Math.max(m, Math.abs(d));
      mist.out[i] = mist.cur[i] * 255;
    }
    if (m < 0.004) mist.busy = 0;
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, mist.t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, (mist.w + 2) * 5, (mist.h + 2) * 5, gl.RED, gl.UNSIGNED_BYTE, mist.out);
  }

  // ---------- Kamera ----------
  /** Kamera: Augpunkt, Ziel, Öffnungswinkel (rad), Seitenverhältnis. */
  function look(eye, at, fov = 0.55, asp = W / H || 1, near = 0.5, far = 260) {
    const P = M4.persp(fov, asp, near, far),
      V = M4.look(eye, at),
      vp = M4.mul(P, V);
    return { eye, at, fov, asp, near, far, P, V, vp, ivp: M4.inv(vp), iP: M4.inv(P) };
  }
  /** Weltpunkt -> Bild (0..1, y nach unten), dazu Tiefe w (<= 0: hinter der Kamera). */
  const project = (cam, x, y, z) => {
    const p = M4.pt(cam.vp, x, y, z);
    return [p[0] * 0.5 + 0.5, 0.5 - p[1] * 0.5, p[3]];
  };
  /** Sehstrahl durch den Bildpunkt (0..1): { o, d }. */
  const ray = (cam, u, v) => {
    const a = M4.pt(cam.ivp, u * 2 - 1, 1 - v * 2, -1),
      b = M4.pt(cam.ivp, u * 2 - 1, 1 - v * 2, 1);
    return { o: [a[0], a[1], a[2]], d: V3.norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]) };
  };

  // ---------- Tageslicht ----------
  // Stützstellen je Runde im Tag (0..16): Sonnenrichtung (Azimut 0 = Osten, im Uhrzeigersinn; Höhe), Farben
  const DAYS = [
    // h, Azimut, Höhe, Sonne, Himmel, Boden, Dunst, Nacht, Belichtung
    [0, 0.35, 0.5, [3.3, 2.5, 1.7], [0.42, 0.52, 0.72], [0.3, 0.25, 0.2], [0.8, 0.7, 0.6], 0, 1],
    [2.5, 0.75, 0.82, [3.4, 3.0, 2.45], [0.46, 0.58, 0.78], [0.3, 0.27, 0.22], [0.66, 0.74, 0.82], 0, 0.95],
    [5, 1.35, 1.05, [3.3, 3.1, 2.75], [0.48, 0.6, 0.8], [0.3, 0.28, 0.24], [0.62, 0.74, 0.86], 0, 0.93],
    [7.5, 2.1, 0.72, [3.5, 2.75, 1.95], [0.44, 0.54, 0.74], [0.32, 0.27, 0.21], [0.76, 0.72, 0.68], 0, 0.97],
    [9.2, 2.6, 0.36, [3.4, 1.75, 0.85], [0.42, 0.4, 0.58], [0.3, 0.2, 0.17], [0.86, 0.5, 0.34], 0.25, 1.02],
    [10.2, 2.8, 0.3, [0.9, 0.55, 0.6], [0.26, 0.29, 0.5], [0.13, 0.11, 0.17], [0.3, 0.26, 0.42], 0.75, 1.15],
    [11, 0.5, 0.75, [0.62, 0.82, 1.35], [0.17, 0.24, 0.46], [0.08, 0.1, 0.18], [0.1, 0.15, 0.3], 1, 1.3],
    [13.2, 1.5, 0.95, [0.62, 0.84, 1.4], [0.17, 0.25, 0.47], [0.08, 0.1, 0.18], [0.1, 0.16, 0.32], 1, 1.3],
    [14.2, 0.2, 0.28, [0.95, 0.6, 0.72], [0.3, 0.32, 0.54], [0.16, 0.14, 0.2], [0.44, 0.36, 0.5], 0.6, 1.12],
    [15, 0.25, 0.34, [2.7, 1.55, 0.95], [0.4, 0.43, 0.62], [0.27, 0.2, 0.18], [0.84, 0.58, 0.46], 0.15, 1.02],
    [16, 0.35, 0.5, [3.3, 2.5, 1.7], [0.42, 0.52, 0.72], [0.3, 0.25, 0.2], [0.8, 0.7, 0.6], 0, 1],
  ];
  const SKYW = {
    //        Sonne Himmel  Dunst  Dunstfarbe (Anteil, Farbe)     nass schnee staub Wolken Wind
    clear: [1, 1, 1, [0, 1, 1, 1], 0, 0, 0, 0.35, 0.5],
    rain: [0.34, 1.05, 2.2, [0.6, 0.42, 0.48, 0.54], 1, 0, 0, 0.1, 0.9],
    storm: [0.18, 0.86, 3, [0.7, 0.26, 0.31, 0.38], 1, 0, 0, 0, 1.8],
    fog: [0.42, 1.2, 9, [0.75, 0.72, 0.76, 0.78], 0.35, 0, 0, 0, 0.25],
    snow: [0.5, 1.3, 4, [0.7, 0.78, 0.83, 0.9], 0.1, 1, 0, 0.1, 0.6],
    dust: [0.55, 0.95, 7, [0.8, 0.72, 0.5, 0.28], 0, 0, 1, 0, 1.6],
  };
  /** Licht zur Tagesrunde h (0..16) bei Wetter wx. Liefert ein Umgebungsobjekt für frame(). */
  function day(h, wx = "clear") {
    h = ((h % 16) + 16) % 16;
    let i = 0;
    while (DAYS[i + 1][0] < h) i++;
    const a = DAYS[i],
      b = DAYS[i + 1],
      t = (h - a[0]) / (b[0] - a[0]),
      s = t * t * (3 - 2 * t),
      l = (k) => (a[k].length ? V3.mix(a[k], b[k], s) : a[k] + (b[k] - a[k]) * s),
      w = SKYW[wx] || SKYW.clear,
      az = l(1),
      el = l(2),
      dim = 1 - 0.55 * l(7), // nachts ist Wetterdunst dunkler
      // Nachts nimmt das Wetter dem Mond weniger Licht als bei Tag der Sonne, sonst sieht man die eigenen Leute nicht
      sf = w[0] + (1 - w[0]) * 0.6 * l(7),
      lift = 1 + (1 - w[0]) * 0.42 * l(7),
      fc = l(6).map((x, k) => x + (w[3][k + 1] * dim * (l(7) > 0.5 ? 0.45 : 1) - x) * w[3][0]);
    return {
      sun: V3.norm([Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el) * -0.55 + 0.25]),
      sunC: l(3).map((x) => x * sf),
      sky: l(4).map((x) => x * w[1] * lift),
      gnd: l(5).map((x) => x * w[1] * lift),
      fog: fc,
      dens: 0.0035 * w[2],
      night: l(7),
      exp: l(8),
      wet: w[4],
      snow: w[5],
      dust: w[6],
      cloud: w[7] * (1 - l(7) * 0.6),
      wind: [0.8 * w[8], 0.45 * w[8]],
      sh: 0.55 + 0.45 * Math.min(1, w[0] * 1.6),
    };
  }
  const mixEnv = (a, b, t) => {
    const o = {};
    for (const k in b) o[k] = b[k].length ? V3.mix(a[k] || b[k], b[k], t).concat() : (a[k] ?? b[k]) + (b[k] - (a[k] ?? b[k])) * t;
    if (a.sun && b.sun) o.sun = V3.norm(b.sun.map((x, i) => a.sun[i] + (x - a.sun[i]) * t));
    return o;
  };

  // ---------- Punktlichter ----------
  let lamps = [];
  /** Punktlicht für dieses Bild: Ort, Reichweite, Farbe (HDR). */
  const lamp = (x, y, z, R, r, g, b) => lamps.push([x, y, z, R, r, g, b]);

  // ---------- Ein Bild ----------
  const E = new Float32Array(80 + NL * 8);
  function putEnv(cam, env, o) {
    E.set(cam.vp, 0);
    E.set(o.LP || cam.vp, 16);
    E.set([...cam.eye, now], 32);
    E.set([...env.sun, Q.shadow ? (env.sh ?? 1) : 0], 36);
    E.set([...env.sunC, env.night || 0], 40);
    E.set([...env.sky, env.water || 0], 44);
    E.set([...env.gnd, env.wet || 0], 48);
    E.set([...env.fog, env.dens || 0], 52);
    E.set([...(env.wind || [0, 0]), env.cloud || 0, env.flash || 0], 56);
    E.set(env.map || [1, 1, 1, 1], 60);
    const n = Math.min(NL, lamps.length);
    if (lamps.length > NL) {
      const d = (l) => Math.hypot(l[0] - cam.at[0], l[1] - cam.at[1], l[2] - cam.at[2]) / (l[3] + l[4] + l[5]);
      lamps.sort((a, b) => d(a) - d(b));
    }
    E.set([env.snow || 0, env.dust || 0, env.fogAt || 0, n], 64);
    E.set(env.hov || [-9, -9, 0, 0], 68);
    E.set(env.sel || [-9, -9, 0, 0], 72);
    E.set([env.grid ?? 0.3, mist.on && !env.noFow ? 1 : 0, env.over ?? 1, 0], 76);
    for (let i = 0; i < n; i++) {
      E.set(lamps[i].slice(0, 4), 80 + i * 4);
      E.set([...lamps[i].slice(4), 0], 80 + NL * 4 + i * 4);
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, E);
  }
  const putVP = (m) => {
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, m);
  };
  /** Sonnenkamera, die den sichtbaren Ausschnitt möglichst eng umschließt. */
  function sunCam(cam, env, o) {
    const s = env.sun,
      up = Math.abs(s[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0],
      L = M4.look(V3.mul(s, 60), [0, 0, 0], up),
      lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9],
      top = o.top ?? 3,
      bot = o.bot ?? -1.5;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1]]) {
      const r = ray(cam, u, v);
      for (const y of [top, bot]) {
        let t = r.d[1] < -0.02 ? (y - r.o[1]) / r.d[1] : 90;
        t = Math.max(0, Math.min(t, o.far || 90));
        const q = [r.o[0] + r.d[0] * t, Math.max(bot, Math.min(top, r.o[1] + r.d[1] * t)), r.o[2] + r.d[2] * t];
        if (o.box) {
          q[0] = Math.max(o.box[0], Math.min(o.box[2], q[0]));
          q[2] = Math.max(o.box[1], Math.min(o.box[3], q[2]));
        }
        const p = M4.pt(L, ...q);
        for (let i = 0; i < 3; i++) {
          lo[i] = Math.min(lo[i], p[i]);
          hi[i] = Math.max(hi[i], p[i]);
        }
      }
    }
    // Auf Schritte runden, damit Schattenkanten beim Schwenken nicht flimmern
    const size = Math.ceil(Math.max(hi[0] - lo[0], hi[1] - lo[1]) * 1.06 / 2) * 2 + 1,
      st = size / Q.shadow,
      cx = Math.round((lo[0] + hi[0]) / 2 / st) * st,
      cy = Math.round((lo[1] + hi[1]) / 2 / st) * st;
    return M4.mul(M4.ortho(cx - size / 2, cx + size / 2, cy - size / 2, cy + size / 2, -hi[2] - 12, -lo[2] + 4), L);
  }
  const quad = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  let vaoFull = null;

  /**
   * Zeichnet ein Bild. o: { cam, env, dt, cast, solid, water, blend, box: [x0,z0,x1,z1] der Karte,
   *   out: { f, w, h } Ziel statt Leinwand, alpha: durchsichtiger Hintergrund, clear: [r,g,b] }
   */
  function frame(o) {
    if (!gl || gl.isContextLost()) return;
    const cam = o.cam,
      env = o.env,
      w = o.out ? o.out.w : Math.max(16, Math.round(W * Q.scale)),
      h = o.out ? o.out.h : Math.max(16, Math.round(H * Q.scale));
    now += o.dt || 0;
    mistStep(o.dt || 0);
    const R = targets(w, h),
      LP = Q.shadow ? sunCam(cam, env, o) : cam.vp;
    putEnv(cam, env, { LP });
    lamps = [];
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    bind(0, NOISE);
    bind(1, WAVE);
    bind(3, mist.t || BLACK);
    bind(4, over.t || BLACK);
    bind(5, over.e || BLACK);
    if (Q.shadow) {
      const s = shadowMap();
      bind(2, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.f);
      gl.viewport(0, 0, s.n, s.n);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      putVP(LP);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.6, 3);
      pass = "cast";
      o.cast && o.cast();
      gl.disable(gl.POLYGON_OFFSET_FILL);
      putVP(cam.vp);
    }
    bind(2, shadowMap().t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.ms || R.col.f);
    gl.viewport(0, 0, w, h);
    const cc = o.clear || env.fog;
    gl.clearColor(cc[0], cc[1], cc[2], o.alpha ? 0 : 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    pass = "solid";
    o.solid && o.solid();
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    pass = "water";
    o.water && o.water();
    gl.depthMask(false);
    pass = "blend";
    o.blend && o.blend();
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    pass = "";
    if (R.ms) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, R.ms);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, R.col.f);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | (Q.ao ? gl.DEPTH_BUFFER_BIT : 0), gl.NEAREST);
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(vaoFull);
    // Umgebungsverdeckung in halber Auflösung
    if (Q.ao) {
      bind(8, R.dep);
      gl.viewport(0, 0, w >> 1, h >> 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.a1.f);
      pAO.use().set({ tDepth: 8, iP: cam.iP, P: cam.P, px: [2 / w, 2 / h] });
      quad();
      for (const [s, d, px] of [
        [R.a1, R.a2, [2 / w, 0]],
        [R.a2, R.a1, [0, 2 / h]],
      ]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, d.f);
        bind(9, s.t);
        pBlur.use().set({ tex0: 9, tDepth: 8, px, zn: [cam.near, cam.far] });
        quad();
      }
    }
    // Überstrahlen
    let src = R.col;
    R.bl.forEach(([d], i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, d.f);
      gl.viewport(0, 0, d.w, d.h);
      bind(9, src.t);
      pDown.use().set({ tex0: 9, px: [1 / src.w, 1 / src.h], cut: i ? 0 : 1 });
      quad();
      src = d;
    });
    for (let i = R.bl.length - 2; i >= 0; i--) {
      const [d, u] = R.bl[i],
        lo = i == R.bl.length - 2 ? R.bl[i + 1][0] : R.bl[i + 1][1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, u.f);
      gl.viewport(0, 0, u.w, u.h);
      bind(9, lo.t);
      bind(10, d.t);
      pUp.use().set({ tex0: 9, tex1: 10, px: [1 / lo.w, 1 / lo.h], k: 0.85 });
      quad();
    }
    // Ausgabe
    gl.bindFramebuffer(gl.FRAMEBUFFER, o.out ? o.out.f : null);
    gl.viewport(0, 0, o.out ? w : W, o.out ? h : H);
    bind(9, R.col.t);
    bind(10, R.bl.length > 1 ? R.bl[0][1].t : BLACK);
    bind(11, Q.ao ? R.a1.t : BLACK);
    pEnd.use().set({
      tex0: 9,
      tBloom: 10,
      tAO: 11,
      look: [env.exp ?? 1, env.sat ?? 1.08, env.vig ?? 0.42, (env.bloom ?? 1) * 0.06],
      tint: [...(env.tint || [1, 1, 1]), o.alpha ? 0 : 0.012],
      veil: env.veil || [0, 0, 0, 0],
      useAO: Q.ao ? 0.9 : 0,
      keepA: o.alpha ? 1 : 0,
      tilt: o.alpha ? 0 : env.tilt || 0,
      px: [1 / w, 1 / h],
    });
    quad();
    gl.bindVertexArray(null);
  }

  /** Rechnet ein kleines Bild in eine eigene 2D-Leinwand (z. B. Einheitenbilder), Hintergrund durchsichtig. */
  function snap(w, h, o) {
    const q = { ...Q },
      out = target(w, h, "rgba8"),
      old = T;
    T = {};
    Q = { ...Q, msaa: 4, scale: 1, bloom: 3 };
    try {
      frame({ ...o, out, alpha: o.alpha !== false, dt: 0 });
      const a = new Uint8Array(w * h * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.f);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
      const c = document.createElement("canvas"),
        x = c.getContext("2d");
      c.width = w;
      c.height = h;
      const d = x.createImageData(w, h);
      // Zeilen umdrehen, vormultipliziertes Alpha zurückrechnen
      for (let y = 0; y < h; y++)
        for (let i = 0; i < w; i++) {
          const s = ((h - 1 - y) * w + i) * 4,
            t = (y * w + i) * 4,
            k = a[s + 3] ? 255 / a[s + 3] : 0;
          d.data[t] = a[s] * k;
          d.data[t + 1] = a[s + 1] * k;
          d.data[t + 2] = a[s + 2] * k;
          d.data[t + 3] = a[s + 3];
        }
      x.putImageData(d, 0, 0);
      return c;
    } finally {
      drop(T);
      drop({ tx: [out.t], fb: [out.f] });
      T = old;
      Q = q;
    }
  }

  // ---------- Start ----------
  let NOISE = null,
    WAVE = null,
    BLACK = null;
  /** Güte, mit der es auf dieser Grafikkarte losgeht. */
  const guess = () =>
    /swiftshader|llvmpipe|software|basic render/i.test(GL.card)
      ? "low"
      : /mali|adreno|powervr|apple gpu|videocore/i.test(GL.card) || Math.min(screen.width, screen.height) < 600
        ? "mid"
        : "high";
  /** Richtet WebGL2 auf der Leinwand ein. false, wenn es nicht verfügbar ist. */
  function init(canvas, level = "auto") {
    cv = canvas;
    try {
      gl = cv.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "high-performance",
        preserveDrawingBuffer: false,
      });
    } catch (x) {
      gl = null;
    }
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info"),
      name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    GL.card = name;
    hdr = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
    gl.getExtension("OES_texture_float_linear");
    if (level == "auto") level = guess();
    GL.level = level;
    Q = { ...LV[level] };
    cv.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      GL.lost = true;
    });
    cv.addEventListener("webglcontextrestored", () => {
      GL.lost = false;
      over.t = over.e = mist.t = null;
      T = {};
      SH = null;
      setup();
      if (GL.onback) GL.onback();
    });
    setup();
    return true;
  }
  function setup() {
    gl.getExtension("EXT_color_buffer_float");
    gl.getExtension("EXT_color_buffer_half_float");
    gl.getExtension("OES_texture_float_linear");
    ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, E.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
    vaoFull = gl.createVertexArray();
    NOISE = tex({ w: 256, h: 256, data: noiseData(), repeat: 1, mip: 1 });
    WAVE = tex({ w: 256, h: 256, data: waveData(), repeat: 1, mip: 1 });
    BLACK = tex({ w: 1, h: 1, data: new Uint8Array([0, 0, 0, 0]) });
    bind(6, BLACK);
    const again = progs.some((p) => p.id);
    progs.forEach((p) => (p.id = p.job = null));
    if (again) progs.forEach(kick); // nach einem Kontextverlust alles auf einmal neu aufgeben
    keep.forEach((f) => f());
  }
  /** Alle Programme übersetzen. Erst werden sie gemeinsam aufgegeben, dann eins nach dem anderen abgeholt:
      So arbeitet der Treiber auf allen Kernen, und das Ladebild bleibt beweglich. */
  async function warm(tick) {
    const x = gl.getExtension("KHR_parallel_shader_compile"),
      nap = (ms) => new Promise((r) => setTimeout(r, ms));
    let n = 0,
      t = performance.now();
    for (const p of progs) {
      kick(p);
      if (performance.now() - t < 14) continue;
      await nap(0);
      t = performance.now();
    }
    for (let l = progs.filter((p) => !p.id); l.length && !gl.isContextLost(); ) {
      const go = x ? l.filter((p) => !p.job || gl.getProgramParameter(p.job.id, x.COMPLETION_STATUS_KHR)) : [l[0]];
      for (const p of go) if (!p.id) build(p);
      l = l.filter((p) => !p.id);
      n = progs.length - l.length;
      tick && tick(n / progs.length);
      await nap(go.length ? 0 : 12);
    }
    tick && tick(1);
  }
  /** Größe der Leinwand in CSS-Punkten; dpr = Bildpunkte je CSS-Punkt. */
  function size(w, h, dpr = 1) {
    W = Math.max(1, Math.round(w * dpr));
    H = Math.max(1, Math.round(h * dpr));
    if (cv.width != W || cv.height != H) {
      cv.width = W;
      cv.height = H;
    }
  }
  function level(l) {
    if (!LV[l]) return;
    GL.level = l;
    Q = { ...LV[l] };
  }

  const GL = {
    M4,
    V3,
    LV,
    init,
    warm,
    size,
    setLevel: level,
    guess,
    prog,
    tex,
    bind,
    target,
    mesh,
    batch,
    areas,
    sight,
    look,
    project,
    ray,
    day,
    mixEnv,
    lamp,
    frame,
    snap,
    card: "",
    level: "high",
    lost: false,
    onback: null,
    /** Funktion, die GL-Dinge anlegt: läuft sofort (falls bereit) und nach jedem Kontextverlust. */
    keep(f) {
      keep.push(f);
      if (gl) f();
    },
    get gl() {
      return gl;
    },
    get q() {
      return Q;
    },
    get pass() {
      return pass;
    },
    get time() {
      return now;
    },
    get w() {
      return W;
    },
    get h() {
      return H;
    },
  };
  return GL;
})();
