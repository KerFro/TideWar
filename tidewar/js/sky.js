// Himmel über der offenen See: Dunst am Horizont, Sonne oder Mond, nachts Sterne, Wolken je nach Wetter.
// Reiner Shader-Text. heaven(d) ist der Himmel ohne Sonnenscheibe (daraus backt gl.js das Umgebungsbild für alle
// Spiegelungen), dome(d) der sichtbare Himmel mit Scheibe.
const Sky = (() => {
  const GLSL = `
    float billow(vec2 u) { return nz(u).r * .60 + nz(u * 2.3 + .37).r * .26 + nz(u * 6.1 + .11).g * .14; }
    /** Himmel in Richtung d ohne Scheibe; a: wie dicht dort Wolken stehen. */
    vec4 skies(vec3 d) {
      float h = max(d.y, 0.), n = sunC.w, wet = gndC.w, s = max(dot(d, sun.xyz), 0.), fair = (1. - n) * (1. - wet);
      vec3 low = fogC.rgb * mix(1.02, .80, n), c = mix(low, skyC.rgb * mix(mix(vec3(1.2), vec3(.52, .92, 1.42), fair), vec3(.16), n), 1. - exp(-h * mix(3.4, 4.6, fair)));
      c += sunC.rgb * (pow(s, 5.) * .055 + pow(s, 48.) * .12) * (1. - .85 * wet);
      vec2 u = d.xz / (h + .17) * .050 + eye.w * vec2(.0011, .0006);
      float k = billow(u), th = mix(.53, .34, wet), cl = smoothstep(th, th + .15, k) * smoothstep(.005, .12, h), thick = smoothstep(th + .02, th + .26, k);
      if (n > .02) {
        // Sterne: je Zelle höchstens einer, manche hell, sie flimmern leicht
        vec3 g = d * 74., i = floor(g), f = fract(g) - .5;
        float a = h21(i.xy + i.z * 7.31), b = h21(i.yz + i.x * 3.17), l = length(f - (vec3(a, b, fract(a * 17.)) - .5) * .5);
        c += vec3(.75, .85, 1.) * smoothstep(.13, .0, l) * step(.86, b) * (.25 + 1.5 * a * a * a) * (.75 + .25 * sin(eye.w * (2. + 3. * a) + b * 40.)) * n * smoothstep(.02, .22, h) * (1. - cl);
      }
      // Wolken: zur Sonne hin hell, im Kern dunkel
      float side = clamp((k - billow(u + sun.xz * .010)) * 5., -1., 1.);
      vec3 cc = mix(low * 1.10 + sunC.rgb * .10, skyC.rgb * .50 + low * .18, thick) * mix(1., .55, wet) + sunC.rgb * max(side, 0.) * .10 * (1. - .7 * wet);
      c = mix(c, cc * mix(1., .55, n), cl * .92);
      // Wetterleuchten hinter den Wolken
      return vec4(c + wind.w * vec3(.62, .72, 1.) * (.20 + .9 * k * smoothstep(.0, .3, h)), cl);
    }
    vec3 heaven(vec3 d) { return skies(d).rgb; }
    vec3 dome(vec3 d) {
      vec4 c = skies(d);
      float disc = smoothstep(.99950, .99968, dot(d, sun.xyz)) * (1. - c.a) * (1. - gndC.w);
      return c.rgb + mix(sunC.rgb * 4., vec3(.95, .97, 1.) * (.75 + .5 * nz(d.xy * 9.).r), sunC.w) * disc;
    }
  `;
  const VS = `
    out vec2 vQ;
    void main() { vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; gl_Position = vec4(vQ, .999999, 1.); }`;
  const FS = `${GLSL}
    uniform mat4 uI; // Bild -> Welt
    uniform vec4 uO; // offene See: Anteil, Umkreis um den Block, Dunkel des Zimmers
    in vec2 vQ; out vec4 o;
    void main() {
      vec4 q = uI * vec4(vQ, 1., 1.);
      vec3 d = normalize(q.xyz / q.w - eye.xyz);
      o = vec4(mix(vec3(uO.z), dome(d), uO.x), 1.);
    }`;
  return { GLSL, VS, FS };
})();
