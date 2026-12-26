// Werkstoffe: Gras, Fels, Beton, Holz, Lack … als kachelbare Bilder, beim Start auf der Grafikkarte gebacken.
//
// Zwei Bildstapel mit je einer Schicht je Werkstoff (Reihenfolge: GLSL.MATS, im Shader M_GRASS …):
//   tMatA: rgb Farbe als Faktor (.5 = Grundfarbe unverändert), a Höhe (Mittel .5)
//   tMatN: rg Neigung der Oberfläche (.5 = eben), b Rauheit, a Fugen (0 tief drin … 1 frei)
// Gelesen werden sie mit mat(), mat2x() und tilt() aus glsl.js.
const Mats = (() => {
  const { MATS } = GLSL;
  // Erste Lage: Farbe und Höhe. Jede Schicht füllt c (Farbe um .5) und h (Höhe 0..1) am Ort q in 0..1, kachelbar.
  const pA = GL.prog(
      "mats-a",
      GL.FULL,
      `in vec2 uv; out vec4 o; uniform int uL;
      void main() {
        vec4 a = nz(uv * 2.), b = nz(uv * 5.), d = nz(uv * 11.);
        float h = a.g * .45 + b.g * .35 + d.g * .2;
        o = vec4(vec3(.5 + (h - .5) * .5), h);
      }`,
    ),
    // Zweite Lage: Neigung, Rauheit und Fugen aus der Höhe
    pN = GL.prog(
      "mats-n",
      GL.FULL,
      `in vec2 uv; out vec4 o; uniform int uL; uniform sampler2DArray tA; uniform vec2 px;
      float h(vec2 d) { return texture(tA, vec3(uv + d * px, float(uL))).a; }
      void main() {
        vec2 g = vec2(h(vec2(1., 0.)) - h(vec2(-1., 0.)), h(vec2(0., 1.)) - h(vec2(0., -1.))) * (1.6 * float(textureSize(tA, 0).x) / 128.);
        float m = textureLod(tA, vec3(uv, float(uL)), 4.).a;
        o = vec4(clamp(g * .5 + .5, 0., 1.), .7, clamp(1. + (h(vec2(0.)) - m) * 2.5, 0., 1.));
      }`,
    );
  let S = null; // { n, a, b }
  const array = (n) => {
    const gl = GL.gl,
      A = gl.TEXTURE_2D_ARRAY,
      t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(A, t);
    gl.texStorage3D(A, Math.floor(Math.log2(n)) + 1, gl.RGBA8, n, n, MATS.length);
    gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(A, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(A, k, gl.REPEAT);
    const x = gl.getExtension("EXT_texture_filter_anisotropic");
    if (x) gl.texParameterf(A, x.TEXTURE_MAX_ANISOTROPY_EXT, GL.q.tier ? 8 : 2);
    return t;
  };
  /** Backt alle Schichten in der Größe n. */
  function bake(n) {
    const gl = GL.gl,
      A = gl.TEXTURE_2D_ARRAY,
      f = gl.createFramebuffer(),
      s = { n, a: array(n), b: array(n) };
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.viewport(0, 0, n, n);
    for (const [p, t] of [
      [pA, s.a],
      [pN, s.b],
    ]) {
      p.use().set({ tA: 9, px: [1 / n, 1 / n] });
      MATS.forEach((_, i) => {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, 0, i);
        p.set({ uL: i });
        GL.quad();
      });
      GL.bind(9, t, "array");
      gl.generateMipmap(A);
    }
    GL.bind(9, null, "array");
    gl.deleteFramebuffer(f);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    return s;
  }
  GL.keep(() => (S = null));
  /** Bindet die Werkstoffe für ein Bild; backt sie, wenn es sie in dieser Güte noch nicht gibt. */
  function bind() {
    const n = GL.q.mats;
    if (!S || S.n != n) {
      if (S) for (const t of [S.a, S.b]) GL.gl.deleteTexture(t);
      S = bake(n);
    }
    GL.bind(19, S.a, "array");
    GL.bind(20, S.b, "array");
  }
  return { bind };
})();
