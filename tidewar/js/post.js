// Nachbearbeitung: aus dem HDR-Bild von gl.js wird das, was auf den Schirm kommt.
//
//   ab Güte high   Lichtstrahlen und Lichthöfe im Dunst, Tiefenunschärfe, Bewegungsunschärfe der Kamera
//   immer          Überstrahlen, Farbabstimmung (Filmkurve, Belichtung, Farbstich, Vignette, Körnung)
//   zuletzt        Glättung (nur low), Schärfen, Hochrechnen auf die Größe der Leinwand
//
// Was die Umgebung env dazu sagen kann (alles freiwillig):
//   exp Belichtung · sat Sättigung · vig Vignette · bloom Überstrahlen · tint [r, g, b] Farbstich · veil [r, g, b, a] Schleier
//   dof 0..1 Tiefenunschärfe, focus Entfernung der scharfen Ebene (Vorgabe: Blickziel) · tilt 0..1 billige Unschärfe oben und
//   unten für low und mid · blur 0..1 Bewegungsunschärfe · rays Faktor der Lichtstrahlen · lens 0..1 Linsenfehler und Lichtreflexe
//   shade, light [r, g, b] Farbstich der Schatten und Lichter
const Post = (() => {
  const { prog, FULL, bind } = GL;
  let S = {}, // Zwischenbilder
    shocks = []; // Druckwellen für dieses Bild
  GL.keep(() => (S = {}));

  // ---------- Lichtstrahlen ----------
  // Weg vom Auge bis zur ersten Fläche: Wo Sonne in den Dunst fällt, leuchtet er. Lampen bekommen Höfe, Scheinwerfer Kegel
  const pRays = prog(
      "rays",
      FULL,
      `in vec2 uv; out vec4 o; uniform mat4 iVP; uniform vec4 uV; // Dichte, größte Weite, Höhe der Schicht, Stärke der Lampen
      void main() {
        vec4 q = iVP * vec4(uv * 2. - 1., 1., 1.);
        vec3 r = q.xyz / q.w - eye.xyz;
        r /= dot(r, fwd.xyz);
        float L = length(r), z0 = scr.z, z1 = min(halfZ(uv), uV.y), zl = z1, j = ign(gl_FragCoord.xy);
        vec3 v = r / L, c = vec3(0.);
        if (eye.y > uV.z) { if (r.y >= 0.) z1 = 0.; else z0 = max(z0, (uV.z - eye.y) / r.y); }
        else if (r.y > 0.) z1 = min(z1, (uV.z - eye.y) / r.y);
        const int N = TIER > 2 ? 28 : 14;
        if (z1 > z0) {
          float cs = dot(v, sun.xyz), ph = .0796 * .3 + .7 * .0796 * .4816 / pow(1.5184 - 1.44 * cs, 1.5), dt = (z1 - z0) / float(N), s = 0.;
          for (int i = 0; i < N; i++) {
            vec3 p = eye.xyz + r * (z0 + (float(i) + j) * dt);
            float d = exp(-max(p.y - skyC.w, 0.) * 1.1 / max(uV.z, .1) * 2.) * (.45 + 1.1 * textureLod(tNoise, p.xz * .045 + p.y * .06 + eye.w * vec2(.006, .003), 1.).r);
            s += d * sunAt(p);
          }
          c += sunC.rgb * ph * s * dt * L * uV.x;
        }
        int k = int(wea.w);
        for (int i = 0; i < k; i++) {
          vec3 d = eye.xyz - lp[i].xyz;
          float R = lp[i].w, b = dot(v, d), h2 = dot(d, d) - b * b, e2 = R * R - h2;
          if (e2 <= 0.) continue;
          float e = sqrt(e2), a0 = max(-b - e, scr.z), a1 = min(-b + e, zl * L);
          if (a1 <= a0) continue;
          if (lc[i].w < -1.5) {
            float h = sqrt(h2 + .012 * R * R), w = (atan((a1 + b) / h) - atan((a0 + b) / h)) / h;
            c += lc[i].rgb * w * e2 * e2 / (R * R * R) * min(.03, .4 / (R * R * R * R)) * uV.w; // weite Lichter (Einschläge) tauchen sonst das ganze Bild in Orange
          } else {
            float st = (a1 - a0) / 8.;
            for (int m = 0; m < 8; m++) {
              vec3 p = d + v * (a0 + (float(m) + j) * st);
              float l = length(p) + 1e-3, at = max(0., 1. - l * l / (R * R));
              c += lc[i].rgb * smoothstep(lc[i].w, mix(lc[i].w, 1., .35), dot(p / l, ld[i].xyz)) * at * at * st * .16 * uV.w;
            }
          }
        }
        o = vec4(min(c, vec3(20.)), 1.);
      }`,
    ),
    pSoft = prog(
      "rays-soft",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tex0; uniform vec2 px;
      void main() {
        float z0 = halfZ(uv), w = 0.; vec3 a = vec3(0.);
        for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
          vec2 u = uv + (vec2(x, y) - 1.5) * px;
          float k = max(.02, 1. - abs(halfZ(u) - z0) * 2. / (1. + z0 * .2));
          a += textureLod(tex0, u, 0.).rgb * k; w += k;
        }
        o = vec4(a / w, 1.);
      }`,
    ),
    // ---------- Tiefenunschärfe ----------
    // Halbe Größe: erst Farbe und Zerstreuungskreis, dann eine Spirale darüber (nach Dennis Gustafsson)
    pCoc = prog(
      "dof-coc",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tex0; uniform vec4 uD; // scharfe Entfernung, Stärke, größter Kreis in Punkten
      float coc(vec2 u) { float z = sceneZ(u); return clamp((z - uD.x) / z * uD.y, -uD.z, uD.z); }
      void main() {
        vec2 h = scr.xy * .5;
        vec4 s = vec4(0.);
        float w = 0., m = 0.;
        for (int i = 0; i < 4; i++) {
          vec2 u = uv + (vec2(i & 1, i >> 1) * 2. - 1.) * h;
          vec3 c = min(textureLod(tex0, u, 0.).rgb, vec3(30.));
          float k = 1. / (1. + max(c.r, max(c.g, c.b))), r = coc(u);
          s += vec4(c, 0.) * k; w += k;
          if (abs(r) > abs(m)) m = r;
        }
        o = vec4(s.rgb / w, m);
      }`,
    ),
    pBokeh = prog(
      "dof-bokeh",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tex0; uniform vec2 px; uniform vec4 uD;
      void main() {
        vec4 c = textureLod(tex0, uv, 0.);
        float r0 = abs(c.a), n = 1., big = r0, a = 0., st = TIER > 2 ? .7 : 1.1, r = st; // ohne Zufall: Rauschen sieht man an Kanten als Zacken
        vec3 s = c.rgb;
        for (int i = 0; i < 100; i++) {
          if (r > uD.z) break;
          vec4 t = textureLod(tex0, uv + vec2(cos(a), sin(a)) * px * r, 0.);
          float q = abs(t.a);
          if (t.a > c.a) q = clamp(q, 0., r0 * 2.); // Hintergrund läuft nicht über scharfe Dinge davor
          float m = smoothstep(r - .5, r + .5, q);
          s += mix(s / n, t.rgb, m);
          big = max(big, m * q);
          n += 1.; a += 2.39996; r += st / r;
        }
        o = vec4(s / n, big);
      }`,
    ),
    // Setzt zusammen: scharfes Bild, Unschärfe, Bewegung, Lichtstrahlen
    pMix = prog(
      "mix",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tex0, tex1, tex2; uniform mat4 iVP, pVP; uniform vec4 uD; // Unschärfe an, Strahlen an, Bewegung
      vec3 rays(float z0) {
        ivec2 n = textureSize(tex2, 0), i = ivec2(floor(uv * vec2(n) - .5));
        vec2 f = fract(uv * vec2(n) - .5);
        vec3 a = vec3(0.); float w = 0.;
        for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
          ivec2 q = clamp(i + ivec2(x, y), ivec2(0), n - 1);
          float k = ((x == 0 ? 1. - f.x : f.x) * (y == 0 ? 1. - f.y : f.y) + .01) * max(.004, 1. - abs(halfZ((vec2(q) + .5) / vec2(n)) - z0) * 3. / (1. + z0 * .2));
          a += texelFetch(tex2, q, 0).rgb * k; w += k;
        }
        return a / w;
      }
      vec3 at(vec2 u) {
        vec3 c = textureLod(tex0, u, 0.).rgb;
        if (uD.x > 0.) { vec4 b = textureLod(tex1, u, 0.); c = mix(c, b.rgb, smoothstep(.45, 1.4, b.a)); }
        return c;
      }
      void main() {
        float d = textureLod(tDepth, uv, 0.).r;
        vec3 c = at(uv);
        if (uD.z > 0.) {
          vec4 q = iVP * vec4(vec3(uv, d) * 2. - 1., 1.), p = pVP * vec4(q.xyz / q.w, 1.);
          vec2 v = p.w > .05 ? (uv - (p.xy / p.w * .5 + .5)) * uD.z : vec2(0.), s = v / scr.xy;
          float l = length(s);
          if (l > 1.) {
            v *= min(1., 26. / l);
            float j = ign(gl_FragCoord.xy + 5.) - .5;
            for (int i = 1; i < 9; i++) c += at(uv + v * ((float(i) + j) / 8. - .5));
            c /= 9.;
          }
        }
        if (uD.y > 0.) c += rays(lineZ(d));
        o = vec4(c, 1.);
      }`,
    );

  // ---------- Überstrahlen ----------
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
    // ---------- Farbabstimmung ----------
    pGrade = prog(
      "grade",
      FULL,
      `in vec2 uv; out vec4 o;
      uniform sampler2D tex0, tBloom;
      uniform vec4 look;   // Belichtung, Sättigung, Vignette, Überstrahlen
      uniform vec4 tint;   // rgb Farbstich, a Körnung
      uniform vec4 veil;   // rgb Schleier, a Stärke
      uniform vec3 uShade, uLight; // Farbstich der Schatten und der Lichter
      uniform vec4 uW[4];  // Druckwellen: Bildort, Halbmesser, Stärke
      uniform float keepA, uTilt, lens, uN; uniform vec2 px;
      /** Filmkurve nach Stephen Hill (ACES): Glanzlichter laufen ins Weiße aus statt in grelle Farben. */
      vec3 film(vec3 x) {
        x = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * (x * .8);
        vec3 a = x * (x + .0245786) - .000090537, b = x * (.983729 * x + .4329510) + .238081;
        return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.);
      }
      vec3 flare(vec2 u) { vec2 e = smoothstep(vec2(0.), vec2(.2), u) * smoothstep(vec2(0.), vec2(.2), 1. - u); return textureLod(tBloom, u, 2.).rgb * e.x * e.y; }
      void main() {
        vec2 u = uv, q = uv - .5;
        float asp = px.y / px.x;
        for (int i = 0; i < int(uN); i++) {
          vec2 d = (uv - uW[i].xy) * vec2(asp, 1.);
          float l = length(d) + 1e-4, w = (l - uW[i].z) / max(.04, uW[i].z * .28);
          u -= d / l / vec2(asp, 1.) * uW[i].w * exp(-w * w * 3.) * w;
        }
        vec4 t = texture(tex0, u);
        vec3 c = t.rgb;
        if (lens > 0.) {
          vec2 e = q * dot(q, q) * .010 * lens;
          c.r = texture(tex0, u - e).r;
          c.b = texture(tex0, u + e).b;
        }
        if (uTilt > 0.) {
          // Modell-Unschärfe oben und unten im Bild
          float b = smoothstep(.16, .55, abs(uv.y - .47)) * uTilt;
          if (b > .01) {
            vec3 s = c; float w = 1.;
            for (int i = 0; i < 10; i++) { float a = float(i) * 2.39996, r = sqrt((float(i) + .5) / 10.) * b * 7.; s += min(textureLod(tex0, uv + vec2(cos(a), sin(a)) * r * px, 0.).rgb, vec3(12.)); w += 1.; }
            c = s / w;
          }
        }
        c += texture(tBloom, u).rgb * look.w;
        if (lens > 0.) {
          // Lichtreflexe in der Linse: gespiegelte, verkleinerte Bilder heller Stellen
          vec2 g = -q;
          c += (flare(.5 + g * .62) * vec3(.9, .7, .5) + flare(.5 + g * 1.35) * vec3(.5, .7, 1.) + flare(.5 + normalize(g + 1e-4) * .42) * vec3(.6, .5, .9) * .6) * .035 * lens;
        }
        // Randabfall wie bei einer Linse: im Licht gerechnet, nicht im fertigen Bild. So bleibt heller Himmel hell statt grau
        c *= look.x * tint.rgb * (1. - look.z * smoothstep(.10, .62, dot(q, q) * 1.25));
        float l0 = dot(c, vec3(.27, .67, .06));
        c *= mix(uShade, uLight, smoothstep(.02, .9, l0));
        c = pow(film(c), vec3(1. / 2.2));
        float l = dot(c, vec3(.3, .59, .11)), mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
        c = max(mix(vec3(l), c, look.y + .16 * (1. - mx + mn)), 0.); // blasse Farben gewinnen, satte bleiben
        c = c * c * (3. - 2. * c) * .24 + c * .76;                     // leichte S-Kurve
        c = mix(c, veil.rgb, veil.a);
        c += (h21(gl_FragCoord.xy + fract(eye.w) * 61.) - .5) * tint.a;
        // Filmschwarz ist nie ganz schwarz. Reines Schwarz heißt: Ein Shader hat sich verrechnet (danach suchen die Tests)
        o = keepA > .5 ? vec4(c * t.a, t.a) : vec4(t.r + t.g + t.b < 1e9 ? c * .99 + .01 : vec3(0.), 1.);
      }`,
    ),
    // ---------- Schluss ----------
    pLast = prog(
      "last",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tex0; uniform vec2 px; uniform vec4 uF; // Glättung, Schärfe, Körnung
      vec3 g(vec2 d) { return textureLod(tex0, uv + d * px, 0.).rgb; }
      void main() {
        vec3 c = g(vec2(0.));
#if TIER == 0
        // Glättung im fertigen Bild (FXAA)
        const vec3 W = vec3(.299, .587, .114);
        float a = dot(g(vec2(-1, -1)), W), b = dot(g(vec2(1, -1)), W), d = dot(g(vec2(-1, 1)), W), e = dot(g(vec2(1, 1)), W), m = dot(c, W);
        float lo = min(m, min(min(a, b), min(d, e))), hi = max(m, max(max(a, b), max(d, e)));
        if (hi - lo > max(.03, hi * .10)) {
          vec2 r = vec2(-((a + b) - (d + e)), (a + d) - (b + e));
          float k = 1. / (min(abs(r.x), abs(r.y)) + max((a + b + d + e) * .03125, .0078));
          r = clamp(r * k, -8., 8.);
          vec3 A = .5 * (g(r * (1. / 3. - .5)) + g(r * (2. / 3. - .5))), B = A * .5 + .25 * (g(r * -.5) + g(r * .5));
          float l = dot(B, W);
          c = l < lo || l > hi ? A : B;
        }
#endif
        if (uF.y > 0.) {
          // Schärfen nach Kontrast: Kanten gewinnen, glatte Flächen und harte Lichter bleiben
          vec3 n = g(vec2(0, -1)), s = g(vec2(0, 1)), w = g(vec2(-1, 0)), e = g(vec2(1, 0));
          vec3 lo = min(c, min(min(n, s), min(w, e))), hi = max(c, max(max(n, s), max(w, e)));
          vec3 k = sqrt(clamp(min(lo, 1. - hi) / max(hi, 1e-3), 0., 1.)) * -uF.y;
          c = clamp((c + (n + s + w + e) * k) / (1. + 4. * k), 0., 1.);
        }
        c = max(c + (h21(gl_FragCoord.xy + fract(eye.w) * 61.) - .5) * uF.z, .004);
        o = vec4(dot(g(vec2(0.)), vec3(1.)) > 0. ? c : vec3(0.), 1.);
      }`,
    );

  // ---------- Ziele ----------
  const half = (n, k) => Math.max(1, Math.round(n / k));
  function targets(w, h) {
    const q = GL.q,
      key = [w, h, q.tier, q.bloom, q.vol, q.dof, q.fxaa].join();
    if (S.key == key) return S;
    drop();
    const all = [],
      T = (a, b, f) => {
        const t = GL.target(a, b, f);
        all.push(t);
        return t;
      },
      o = { key, all, bl: [] };
    let a = w,
      b = h;
    for (let i = 0; i < q.bloom; i++) {
      a = a >> 1;
      b = b >> 1;
      if (a < 4 || b < 4) break;
      o.bl.push([T(a, b, "rgb11f"), i < q.bloom - 1 ? T(a, b, "rgb11f") : null]);
    }
    if (q.vol) {
      const k = q.vol > 1 ? 2 : 4;
      o.r1 = T(half(w, k), half(h, k), "rgb11f");
      o.r2 = T(half(w, k), half(h, k), "rgb11f");
    }
    if (q.dof) {
      o.d1 = T(half(w, 2), half(h, 2), "rgba16f");
      o.d2 = T(half(w, 2), half(h, 2), "rgba16f");
    }
    if (q.vol || q.dof) o.mix = T(w, h, "rgb11f");
    o.ldr = T(w, h, "rgba8");
    return (S = o);
  }
  function drop() {
    const gl = GL.gl;
    for (const t of S.all || []) {
      gl.deleteTexture(t.t);
      gl.deleteFramebuffer(t.f);
    }
    S = {};
  }

  // ---------- Ablauf ----------
  const to = (t) => {
    const gl = GL.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null);
    gl.viewport(0, 0, t ? t.w : GL.w, t ? t.h : GL.h);
  };
  /** Braucht dieses Bild die Tiefe? */
  const deep = () => !!(GL.q.vol || GL.q.dof);
  /** Druckwelle für dieses Bild: Ort in der Welt, Halbmesser und Stärke (0..1). */
  const shock = (x, y, z, r, k) => k > 0.01 && shocks.push([x, y, z, r, k]);
  /** Druckwellen im Bild: [u, v, Halbmesser, Stärke] je Welle, die stärksten vier. */
  function waves(cam) {
    const o = new Float32Array(16);
    let n = 0;
    for (const [x, y, z, r, k] of shocks.sort((a, b) => b[4] - a[4])) {
      const p = GL.project(cam, x, y, z);
      if (p[2] < 0.2 || n > 3) continue;
      const s = r / (2 * Math.tan(cam.fov / 2) * p[2]);
      if (s > 1.6 || p[0] < -s - 0.3 || p[0] > 1.3 + s || p[1] < -s - 0.3 || p[1] > 1.3 + s) continue;
      o.set([p[0], 1 - p[1], s, Math.min(0.05, k * 0.03 * Math.min(1, s * 4))], n++ * 4);
    }
    shocks = [];
    return { uW: o, uN: n };
  }
  /** o: { R Ziele aus gl.js, cam, env, w, h, out, alpha, prev Kamera des vorigen Bildes, dt } */
  function run(o) {
    const { R, cam, env, w, h } = o,
      q = GL.q,
      px = [1 / w, 1 / h],
      grade = (src, bloom, lo) => {
        bind(9, src.t);
        bind(10, bloom ? bloom.t : R.black);
        pGrade.use().set({
          tex0: 9,
          tBloom: 10,
          look: [env.exp ?? 1, env.sat ?? 1.02, env.vig ?? 0.42, bloom ? (env.bloom ?? 1) * 0.06 : 0],
          tint: [...(env.tint || [1, 1, 1]), o.alpha || lo ? 0 : grain],
          veil: env.veil || [0, 0, 0, 0],
          uShade: env.shade || [0.97, 1, 1.05],
          uLight: env.light || [1.02, 1, 0.97],
          keepA: o.alpha ? 1 : 0,
          uTilt: o.alpha || q.dof || Post.plain ? 0 : env.tilt || 0,
          lens: o.alpha || !q.tier || Post.plain ? 0 : env.lens || 0,
          px,
          ...wv,
        });
        GL.quad();
      },
      grain = Post.plain ? 0 : 0.012,
      wv = o.alpha ? { uN: 0 } : waves(cam);
    if (o.alpha) {
      to(o.out);
      return grade(R.col, null);
    }
    const Z = targets(w, h);
    let src = R.col;
    if (deep()) {
      const rays = q.vol ? env.rays ?? 1 : 0,
        dof = q.dof && !still() ? env.dof ?? (env.tilt || 0) * 0.8 : 0,
        blur = o.prev && !still() ? env.blur || 0 : 0;
      if (rays > 0) {
        to(Z.r1);
        const dens = (env.dens || 0.0035) * 0.9 + 0.004,
          lit = (0.25 + 0.75 * (env.night || 0)) * (0.1 + 16 * Math.min(0.02, env.dens || 0)); // im Sturm sonst ein einziger Schein
        pRays.use().set({ iVP: cam.ivp, uV: [dens * rays * 6, 60, (env.water || 0) + 3.2, lit * rays] });
        GL.quad();
        to(Z.r2);
        bind(9, Z.r1.t);
        pSoft.use().set({ tex0: 9, px: [1 / Z.r1.w, 1 / Z.r1.h] });
        GL.quad();
      }
      if (dof > 0.01) {
        const V = GL.V3,
          at = env.focus || V.len(V.sub(cam.at, cam.eye)),
          uD = [at, dof * Z.d1.h * 0.055, Math.max(2, Z.d1.h * 0.014 * (0.5 + dof)), 0];
        to(Z.d1);
        bind(9, src.t);
        pCoc.use().set({ tex0: 9, uD });
        GL.quad();
        to(Z.d2);
        bind(9, Z.d1.t);
        pBokeh.use().set({ tex0: 9, uD, px: [1 / Z.d1.w, 1 / Z.d1.h] });
        GL.quad();
      }
      if (rays > 0 || dof > 0.01 || blur > 0) {
        to(Z.mix);
        bind(9, src.t);
        bind(10, dof > 0.01 ? Z.d2.t : R.black);
        bind(11, rays > 0 ? Z.r2.t : R.black);
        pMix.use().set({ tex0: 9, tex1: 10, tex2: 11, iVP: cam.ivp, pVP: o.prev || cam.vp, uD: [dof > 0.01 ? 1 : 0, rays > 0 ? 1 : 0, blur, 0] });
        GL.quad();
        src = Z.mix;
      }
    }
    // Überstrahlen
    let s = src;
    Z.bl.forEach(([d], i) => {
      to(d);
      bind(9, s.t);
      pDown.use().set({ tex0: 9, px: [1 / s.w, 1 / s.h], cut: i ? 0 : 1 });
      GL.quad();
      s = d;
    });
    for (let i = Z.bl.length - 2; i >= 0; i--) {
      const [d, u] = Z.bl[i],
        lo = i == Z.bl.length - 2 ? Z.bl[i + 1][0] : Z.bl[i + 1][1];
      to(u);
      bind(9, lo.t);
      bind(10, d.t);
      pUp.use().set({ tex0: 9, tex1: 10, px: [1 / lo.w, 1 / lo.h], k: 0.85 });
      GL.quad();
    }
    const bloom = Z.bl.length > 1 ? Z.bl[0][1] : null,
      small = !o.out && w < GL.w * 0.98,
      sharp = (q.tier > 1 ? 0.12 : 0) + (small ? 0.06 : 0);
    if (!q.fxaa && !sharp) {
      to(o.out);
      return grade(src, bloom);
    }
    to(Z.ldr);
    grade(src, bloom, true);
    to(o.out);
    bind(9, Z.ldr.t);
    pLast.use().set({ tex0: 9, px, uF: [q.fxaa, sharp, grain, 0] });
    GL.quad();
  }
  /** Wer weniger Bewegung wünscht, bekommt auch keine Unschärfe. */
  const still = () => Post.plain || (typeof Tween != "undefined" && Tween.calm());
  const Post = {
    run,
    deep,
    shock,
    plain: false, // Einstellung „Film effects“ aus: weder Unschärfe noch Farbsäume noch Korn
  };
  return Post;
})();
