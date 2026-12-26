// Pflanzen: wie Bäume, Büsche, Gras und Steine gezeichnet werden. Aufgestellt werden sie in terrain.js.
const Flora = (() => {
  // Pflanzen, Steine, Kleinzeug: wie die Modelle in skin.js, aber mit eigenem Laub. Kronen sind unten dunkler, leuchten
  // gegen die Sonne und unterscheiden sich von Baum zu Baum.
  const FLORA_VS = `
    layout(location = 0) in vec3 aP; layout(location = 1) in vec4 aN; layout(location = 2) in vec4 aC;
    layout(location = 3) in vec4 iA; layout(location = 4) in vec4 iB; layout(location = 5) in vec4 iC;
    layout(location = 6) in vec4 iT; layout(location = 7) in vec4 iF;
    invariant gl_Position;
    out vec3 vP, vN; out vec4 vC; out float vH; flat out vec4 vT; flat out int vM; flat out float vF;
    void main() {
      int m = int(aC.a * 255. + .5);
      vec4 p = vec4(aP, 1.);
      vec3 o = vec3(iA.w, iB.w, iC.w);
      vP = vec3(dot(iA, p), dot(iB, p), dot(iC, p));
      vH = aP.y / max(iF.w, .02);
      vF = mix(1.9, 1., smoothstep(.15, .5, iF.w)); // Kräuter und Schilf heller als Kronen
      if (m == 7) {
        float h = max(0., vP.y - o.y), k = eye.w * 1.7 + o.x * .9 + o.z * 1.3;
        vP.xz += wind.xy * h * h * (.10 + .07 * sin(k) + .04 * sin(k * 2.7 + p.x * 3.));
      }
      vN = normalize(vec3(dot(iA.xyz, aN.xyz), dot(iB.xyz, aN.xyz), dot(iC.xyz, aN.xyz)));
      vC = vec4(aC.rgb, aN.w); vT = iT; vM = m;
      gl_Position = VP * vec4(vP, 1.);
    }`;
  const FLORA_FS = `
    uniform vec4 uL; // Laub: Farbton rgb, Sättigung
    in vec3 vP, vN; in vec4 vC; in float vH; flat in vec4 vT; flat in int vM; flat in float vF; out vec4 o;
    void main() {
      vec3 n = normalize(gl_FrontFacing ? vN : -vN), c = vC.rgb * vC.rgb, e = vec3(0.);
      float ro = .88, me = 0., ao = clamp(vC.a, 0., 1.), up = smoothstep(.45, .85, n.y);
      if (vM == 2) { ro = .4; me = .7; }
      else if (vM == 4) { ro = .12; me = .25; }
      else if (vM == 5) e = c * 5. * smoothstep(.25, .8, sunC.w);
      else if (vM == 6) e = c * 3.;
      else if (vM == 9) { c = mix(c, vec3(.75), .25); ro = .22; }
      else if (vM == 7) {
        float l = dot(c, vec3(.3, .55, .15));
        c = mix(vec3(l), c, uL.w) * uL.rgb * vT.rgb;
        c *= .80 + .40 * nz(vP.xz * .16 + .4).r;
        ao *= mix(.55, 1.08, smoothstep(.12, .85, vH));
        c *= mix(.86, 1.12, smoothstep(.4, 1., vH)) * vF;
        e = c * sunC.rgb * pow(max(0., dot(-n, sun.xyz) * .5 + .3), 2.) * .22 * shadow(vP, -n);
      }
      if (vM < 5 || vM == 7) {
        c *= 1. - .28 * gndC.w; ro = mix(ro, ro * .45, gndC.w * up);
        c = mix(c, vec3(.86, .90, .95), wea.x * up * smoothstep(.25, .6, nz(vP.xz * .4).g + up * .35));
        c = mix(c, vec3(.55, .40, .24), wea.y * .45 * up);
        // Was im Wasser gestanden hat, ist noch dunkel und nass
        float wet = smoothstep(.02, -.01, vP.y - skyC.w) * step(vP.y, .2);
        c *= 1. - .35 * wet;
      }
      vec3 l = lit(c, n, vP, ro, me, ao) + e;
      o = vec4(haze(fow(l, vP.xz), vP), 1.);
    }`;

  // ---------- Bäume, Büsche, Kräuter aus nature.js ----------
  // iP: Ort, Größe · iQ: Drehung (cos, sin), Neigung, Takt · iC: Farbton, frei
  const WIND = `
    /** Auslenkung im Wind: h Höhe über dem Fuß bei o, k Ausschlag des Zweigs, ph sein Takt. Böen wandern über das Land. */
    vec3 sway(vec3 o, float h, float k, float ph) {
      float s = length(wind.xy), g = nz(o.xz * .035 - wind.xy * eye.w * .05).r, t = eye.w * (1.1 + .5 * s) + o.x * .9 + o.z * 1.3;
      vec2 b = wind.xy * h * h * (.04 + .17 * g + .045 * sin(t) + .02 * sin(t * 2.7));
      float a = eye.w * (2.2 + 2. * s) + ph * 6.2832 + dot(o.xz, vec2(1.7, 2.3));
      return vec3(b.x, 0., b.y) + vec3(sin(a), .6 * sin(a * 1.31 + 1.), cos(a * .87)) * k * s * min(h, .8) * (.012 + .022 * g);
    }`;
  const PLANT_VS = `
    layout(location = 0) in vec3 aP; layout(location = 1) in vec4 aN; layout(location = 2) in vec2 aU;
    layout(location = 3) in vec4 aQ; layout(location = 4) in vec4 aT;
    layout(location = 5) in vec4 iP; layout(location = 6) in vec4 iQ; layout(location = 7) in vec4 iC;
    uniform vec2 uD; // Entfernung (geteilt durch die Größe), ab der diese Fassung gilt, und bis zu der sie gilt
    invariant gl_Position;
    out vec3 vP, vN, vT, vU; out float vA; flat out vec4 vQ; flat out vec3 vC; flat out vec2 vL;
    ${WIND}
    vec3 spin(vec3 p) { return vec3(p.x * iQ.x - p.z * iQ.y, p.y, p.x * iQ.y + p.z * iQ.x); }
    void main() {
      vec3 p = spin(aP) * iP.w;
      p.xz += vec2(-iQ.y, iQ.x) * iQ.z * p.y;
      bool leaf = aQ.x < .9;
      vP = iP.xyz + p;
      if (leaf || aQ.x < .982 || aQ.x > .991) vP += sway(iP.xyz, max(0., p.y), leaf ? aT.w : 0., leaf ? aQ.w : 0.); // Stein und Totholz liegen still
      vN = spin(aN.xyz); vT = spin(aT.xyz); vA = aN.w;
      vU = vec3(aU * 16., aQ.x * 255.); vQ = aQ; vC = iC.rgb;
      // Übergang zur nächsten Fassung: Erst erscheint die gröbere, dann vergeht die feinere. So ist nie ein Loch in der Krone
      float d = distance(eye.xyz, iP.xyz) / iP.w;
      vL = vec2(uD.x > 0. ? smoothstep(.94, 1., d / uD.x) : 1., smoothstep(1., 1.06, d / uD.y));
      gl_Position = vL.x <= 0. || vL.y >= 1. ? vec4(2., 2., 2., 1.) : VP * vec4(vP, 1.);
    }`;
  const PLANT_IN = `
    uniform sampler2DArray tLeafA, tLeafB; // Blattbilder: Farbe (Wurzel), Deckung · Neigung, Durchlicht, Verschattung
    in vec3 vP, vN, vT, vU; in float vA; flat in vec4 vQ; flat in vec3 vC; flat in vec2 vL; out vec4 o;
    /** Deckung am Bildpunkt. In kleinen Stufen verlieren Blätter Deckung, das gleicht der Zuschlag aus. */
    float cover() {
      vec2 n = vec2(textureSize(tLeafA, 0).xy), x = dFdx(vU.xy) * n, y = dFdy(vU.xy) * n;
      float l = max(0., .5 * log2(max(dot(x, x), dot(y, y))));
      return texture(tLeafA, vU).a * (1. + .22 * l);
    }`;
  /** Tiefendurchlauf: Die Deckung wählt die Proben der Kantenglättung aus. Der Farbdurchlauf trifft danach genau dieselben. */
  const PLANT_CUT = `${PLANT_IN}
    void main() {
      float t = ign(gl_FragCoord.xy), a = 1.;
      if (vQ.x < .9) {
        a = cover();
        a = (a - .5) / max(fwidth(a), .05) + .5;
        // Karten, die man fast von der Kante sieht, wären nur Striche
        a *= smoothstep(.08, .34, abs(dot(normalize(cross(dFdx(vP), dFdy(vP))), normalize(eye.xyz - vP))));
        if (a < .1) discard;
      }
      if (vL.x < 1. || vL.y > 0.) a = min(a, 1.) * vL.x * (1. - vL.y) + (t - .5) * .24; // die Proben je Bildpunkt geben die Zwischenstufen
      o = vec4(1., 1., 1., a);
    }`;
  const PLANT_CAST = `${PLANT_IN}
    void main() { if (vQ.x < .9 && cover() < .42) discard; o = vec4(1.); }`;
  const PLANT_FS = `${PLANT_IN}
    uniform vec4 uL; // x Schnee, der im Land immer liegt, y Moos auf Steinen
    void main() {
      vec3 v = normalize(eye.xyz - vP), g = normalize(cross(dFdx(vP), dFdy(vP))), n = normalize(vN), c, tr = vec3(0.);
      if (dot(g, v) < 0.) g = -g;
      float ro = .62, ao = clamp(vA, 0., 1.), snow = max(wea.x, uL.x);
      bool leaf = vQ.x < .9;
#if TIER == 0
      float t = ign(gl_FragCoord.xy);
      if (t < vL.y || t >= vL.x || leaf && cover() < .5) discard;
#endif
      if (leaf) {
        vec4 a = texture(tLeafA, vU, -.6), b = texture(tLeafB, vU);
        vec3 T = normalize(vT - g * dot(vT, g) + 1e-5), B = cross(gl_FrontFacing ? g : -g, T);
        n = normalize(n + (T * (b.r * 2. - 1.) + B * (b.g * 2. - 1.)) * .7);
        c = a.rgb * a.rgb * mix(.55, 1.45, vQ.y) * mix(vec3(.92, .98, 1.08), vec3(1.06, 1.02, .82), vQ.z) * vC;
        ao = mix(.25, 1., ao) * mix(.45, 1., b.a);
        tr = c * vec3(1.25, 1.35, .60) * b.b * (.35 + .65 * vA);
        snow = max(wea.x * mix(.8, .4, uL.x), uL.x * .3);
        if (snow > 0.) snow *= smoothstep(.50, .66, nz(vP.xz * 3.1 + vP.y * 2.1).g + (n.y - .7) * .5); // in Placken, darunter bleibt Laub zu sehen
      } else {
        // Ohne Bild: Rinde, Haut, Kaktus, Stein, Totholz (KIND in nature.js)
        int k = int(vQ.x * 255. + .5);
        c = vQ.yzw * vQ.yzw; ro = .92;
        if (k == 253) { // Rippen, auf den Graten Stachelpolster
          float f = abs(fract(vU.x) - .5) * 2.;
          c *= mix(1.20, .45, f * f); ao *= 1. - .4 * f * f; ro = .6;
          c = mix(c, vec3(.60, .54, .40), .8 * smoothstep(.34, .14, length(vec2(f * 1.5, fract(vU.y * 9.) - .5))));
        } else if (k == 250) { // Palmenstamm: Ringe der alten Blattansätze, dazwischen Fasern
          float f = fract(vU.x * 9. + .5 * nz(vec2(vU.y * .3, vU.x * .4) + vQ.w).r), e = nz(vec2(vU.x * .7, vU.y * 1.7)).g;
          c *= mix(.50, 1.12, smoothstep(0., .35, f)) * (.72 + .56 * e); ao *= mix(.6, 1., smoothstep(0., .25, f));
          n = normalize(n + normalize(vT) * (f - .55) * .7);
        } else if (k == 254) { ro = .5; c *= .82 + .36 * nz(vP.xz * 3. + vP.y * 4.).g; }
        else if (k == 252) {
          c *= dot(vC, vec3(.3333)); // Steine wechseln in der Helligkeit, nicht im Farbton wie das Laub
          n = normalize(mix(n, g, .6)); // Bruchflächen
#if TIER > 0
          // Werkstoff von drei Seiten, so klein, dass auch ein Findling Risse und Körnung zeigt
          vec3 w = pow(abs(n), vec3(5.)), p = vP * 2.3; w /= w.x + w.y + w.z;
          Mat a = mat(M_ROCK, p.zy), b = mat(M_ROCK, p.xz), d = mat(M_ROCK, p.xy);
          c *= a.c * w.x + b.c * w.y + d.c * w.z;
          ao *= a.ao * w.x + b.ao * w.y + d.ao * w.z;
          ro = a.ro * w.x + b.ro * w.y + d.ro * w.z;
          float m = nz(vP.xz * .55 + vP.y * .3).g, h = a.h * w.x + b.h * w.y + d.h * w.z;
          c *= .66 + .60 * h;
          vec3 q = normalize(n - vec3(b.n.x * w.y + d.n.x * w.z, a.n.y * w.x + d.n.y * w.z, a.n.x * w.x + b.n.y * w.y) * .9);
#else
          float m = nz(vP.xz * .55 + vP.y * .3).g, h = .5;
          c *= .7 + .6 * nz(vP.xz * 1.4 + vP.y * 1.9).g;
          vec3 q = n;
#endif
          // Moos liegt oben und in den Mulden, der Rand franst aus
          float moss = uL.y * smoothstep(.42, .72, n.y * .75 + (m - .5) * 1.1 + (.5 - h) * .5);
          c = mix(c, vec3(.075, .105, .026) * (.55 + 1.1 * nz(vP.xz * 2.7).g), moss);
          ro = mix(ro, .95, moss); n = normalize(mix(q, n, moss * .6));
        }
#if TIER > 0
        else { // Rinde und Totholz
          Mat m = mat(M_BARK, vU.xy);
          c *= m.c; ao *= m.ao; ro = m.ro;
          // Helle Rinde ist Birke: dunkle Querrisse, unten borkig
          float pale = k == 255 ? smoothstep(.40, .55, vQ.y * vQ.y) : 0.;
          if (pale > 0.) c *= 1. - pale * .86 * smoothstep(.56, .66, nz(vec2(vU.x * .16 + vQ.w, vU.y * 1.9)).g + .25 * smoothstep(.35, .0, vU.y));
          n = normalize(n - normalize(vT) * m.n.x - cross(n, normalize(vT)) * m.n.y);
        }
#endif
      }
      // Regen, und am Ufer die Linie, bis zu der das Wasser reicht
      float up = smoothstep(.45, .85, n.y), wet = leaf ? gndC.w : max(gndC.w, smoothstep(.09, .03, vP.y - skyC.w));
      c *= 1. - (leaf ? .28 : .42) * wet; ro = mix(ro, ro * .45, wet * up);
      if (snow > 0.) c = mix(c, vec3(.86, .90, .95), snow * up * smoothstep(.25, .6, nz(vP.xz * .4).g + up * .35));
      c = mix(c, vec3(.55, .40, .24), wea.y * .45 * up);
      vec3 l = lits(c, n, vP, ro, 0., ao, tr, 0.);
      // Licht, das von Blatt zu Blatt springt, hellt die Schattenseite der Krone auf, ebenso der Schnee ringsum
      if (leaf) l += c * (sunC.rgb * (.045 + .035 * dot(n, sun.xyz)) * vA + .55 * max(wea.x, uL.x) * ambient(vec3(0., 1., 0.)) * ao);
      o = vec4(haze(fow(l, vP.xz), vP), 1.);
    }`;

  // ---------- Stapel nach Entfernung ----------
  const IS = 12;
  const P =
    typeof GL == "undefined"
      ? null
      : {
          plant: GL.prog("plant", PLANT_VS, PLANT_FS, {}, { cut: PLANT_CUT }),
          cast: GL.prog("plant-cast", PLANT_VS, PLANT_CAST),
        };
  /** Exemplare eines Netzes: view für das Bild, sun für den Schatten. */
  function store(mesh) {
    const S = { n: 0, a: new Float32Array(16 * IS), dirty: true, vao: null, ib: null, cap: 0 };
    S.put = (x, y, z, s, c, sn, lean, ph, r, g, b) => {
      if ((S.n + 1) * IS > S.a.length) {
        const q = new Float32Array(S.a.length * 2);
        q.set(S.a);
        S.a = q;
      }
      const a = S.a;
      let k = S.n++ * IS;
      a[k++] = x;
      a[k++] = y;
      a[k++] = z;
      a[k++] = s;
      a[k++] = c;
      a[k++] = sn;
      a[k++] = lean;
      a[k++] = ph;
      a[k++] = r;
      a[k++] = g;
      a[k++] = b;
      S.dirty = true;
    };
    S.draw = () => {
      const gl = GL.gl;
      if (!S.vao) {
        S.vao = gl.createVertexArray();
        S.ib = gl.createBuffer();
        S.cap = 0;
        gl.bindVertexArray(S.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vb);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.eb);
        [[3, gl.FLOAT, false, 0], [4, gl.BYTE, true, 12], [2, gl.UNSIGNED_SHORT, true, 16], [4, gl.UNSIGNED_BYTE, true, 20], [4, gl.BYTE, true, 24]].forEach(([n, type, unit, at], i) => {
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, n, type, unit, Nature.SIZE, at);
        });
        gl.bindBuffer(gl.ARRAY_BUFFER, S.ib);
        for (let i = 0; i < 3; i++) {
          gl.enableVertexAttribArray(5 + i);
          gl.vertexAttribPointer(5 + i, 4, gl.FLOAT, false, IS * 4, i * 16);
          gl.vertexAttribDivisor(5 + i, 1);
        }
      }
      gl.bindVertexArray(S.vao);
      if (S.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, S.ib);
        if (S.n > S.cap) {
          S.cap = S.a.length / IS;
          gl.bufferData(gl.ARRAY_BUFFER, S.a, gl.DYNAMIC_DRAW);
        } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, S.a, 0, S.n * IS);
        S.dirty = false;
      }
      gl.drawElementsInstanced(gl.TRIANGLES, mesh.n, mesh.type, 0, S.n);
    };
    return S;
  }
  let plants = new Map(), // Name/Landschaft -> { name, forms: [{ lods: [{ n, view, sun }] }], h, r }
    land = "temperate";
  /** Pflanze der Landschaft, beim ersten Mal gebaut; null, wenn nature.js sie nicht kennt. */
  function plant(name, biome) {
    if (!Nature.has(name)) return null;
    const key = name + "/" + biome;
    let p = plants.get(key);
    if (p) return p;
    p = { name, forms: [], h: 0, r: 0, D: [0, 0], U: [0, 1, 2].map(() => ({ uD: new Float32Array([0, 1e9]) })) }; // D: Grenzen, U: je Fassung
    for (let i = 0; i < (p.few ? 1 : Nature.FORMS); i++) {
      const g = Nature.grow(name, biome, i);
      p.few = g.lods[0].n < 300; // Kräuter unter 100 Dreiecken: Jede Gestalt und jede Fassung kostet einen Zeichenauftrag, Drehung und Größe genügen
      p.h = Math.max(p.h, g.h, 0.16); // Kleines zählt größer, sonst sähe man es nie in der feinen Fassung
      p.r = Math.max(p.r, g.r);
      p.forms.push(
        g.lods.map((m, l) => {
          const M = { n: m.n, s: m };
          M.view = store(M);
          M.sun = store(M);
          M.view.U = p.U[l];
          return M;
        }),
      );
    }
    plants.set(key, p);
    wire(p);
    return p;
  }
  /** Netze in die Grafikkarte; nach einem Kontextverlust noch einmal. */
  function wire(p) {
    const gl = GL.gl;
    for (const f of p.forms)
      for (const M of f) {
        gl.bindVertexArray(null);
        M.vb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, M.vb);
        gl.bufferData(gl.ARRAY_BUFFER, M.s.data, gl.STATIC_DRAW);
        M.eb = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.eb);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M.s.index, gl.STATIC_DRAW);
        M.type = M.s.index.BYTES_PER_ELEMENT > 2 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        for (const S of [M.view, M.sun]) (S.vao = null), (S.dirty = true);
      }
  }
  if (P) GL.keep(() => plants.forEach(wire));
  // Größe auf dem Schirm in Bildpunkten, ab der die feinere Fassung gilt: nah, Karte
  const STEP = [[1e9, 150], [190, 62], [105, 44], [80, 34]];
  const EVER = { uD: new Float32Array([0, 1e9]) };
  let eye = [0, 0, 0],
    fix = -1,
    last = null, // Kamera der letzten Aufstellung
    fresh = true; // neu aufgestellt, die Listen stimmen nicht mehr
  const seen = [], // was im Bild und was im Schatten zu zeichnen ist
    cast = [];
  const view = new Float32Array(20); // fünf Ebenen des Blickfelds, nach innen zeigend
  /** Hat sich die Kamera so weit bewegt, dass andere Fassungen oder andere Bäume dran sind? */
  function moved(cam) {
    if (!last || last.fov != cam.fov || last.h != GL.h * GL.q.scale || last.tier != GL.q.tier) return true;
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    return d(cam.eye, last.eye) + d(cam.at, last.at) > 0.02 * d(last.eye, last.at);
  }
  /** Beginnt die Aufstellung für die Kamera cam neu. lod: feste Fassung, für Prüfbilder. */
  function begin(biome, cam, lod = -1) {
    land = biome;
    fresh = true;
    eye = cam.eye;
    fix = lod;
    last = { eye: [...cam.eye], at: [...cam.at], fov: cam.fov, h: GL.h * GL.q.scale, tier: GL.q.tier };
    const m = cam.vp;
    for (let i = 0; i < 5; i++) {
      const r = i >> 1,
        s = i & 1 ? -1 : 1,
        a = m[3] + s * m[r],
        b = m[7] + s * m[4 + r],
        c = m[11] + s * m[8 + r],
        l = Math.hypot(a, b, c) || 1;
      view[i * 4] = a / l;
      view[i * 4 + 1] = b / l;
      view[i * 4 + 2] = c / l;
      view[i * 4 + 3] = (m[15] + s * m[12 + r]) / l;
    }
    const px = (2 * Math.tan(cam.fov / 2)) / Math.max(400, GL.h * GL.q.scale);
    for (const p of plants.values()) {
      const [a, b] = STEP[GL.q.tier],
        h = p.few ? 1e9 : p.h / px;
      p.D[0] = h / a;
      p.D[1] = h / b;
      p.U[0].uD[1] = p.U[1].uD[0] = p.D[0];
      p.U[1].uD[1] = p.U[2].uD[0] = p.D[1];
      for (const f of p.forms) for (const M of f) M.view.n = M.sun.n = 0;
    }
  }
  /** Stellt ein Exemplar auf: Ort, Größe, Drehung (cos, sin), Neigung, Takt, Farbton. */
  function put(p, form, x, y, z, s, c, sn, lean, ph, r, g, b) {
    // Abstand zum Blickfeld: Was knapp daneben steht, wirft noch Schatten hinein
    let out = 9;
    for (let i = 0; i < 20; i += 4) out = Math.min(out, view[i] * x + view[i + 1] * (y + 0.4 * s) + view[i + 2] * z + view[i + 3]);
    if (out < -2.6) return;
    const d = Math.hypot(x - eye[0], y - eye[1], z - eye[2]) / s,
      F = p.forms[form % p.forms.length],
      [A, B] = p.D;
    let near = d < A ? 0 : d < B ? 1 : 2;
    if (fix >= 0) near = fix;
    F[Math.min(2, near + 1)].sun.put(x, y, z, s, c, sn, lean, ph, r, g, b);
    if (out < -0.9) return;
    F[near].view.put(x, y, z, s, c, sn, lean, ph, r, g, b);
    // Im Übergang stehen beide Fassungen da; das Band ist breiter als im Shader, weil die Aufstellung der Kamera nachhinkt
    if (fix < 0) {
      if (d > A * 0.88 && d < A * 1.12) F[near ? 0 : 1].view.put(x, y, z, s, c, sn, lean, ph, r, g, b);
      else if (d > B * 0.88 && d < B * 1.12) F[near == 2 ? 1 : 2].view.put(x, y, z, s, c, sn, lean, ph, r, g, b);
    }
  }
  /** Zeichnet alles Aufgestellte im laufenden Durchgang. */
  function draw(o) {
    const gl = GL.gl,
      dark = GL.pass == "cast",
      deep = GL.pass == "depth",
      once = GL.pass == "solid" && GL.q.pre; // nach dem Tiefendurchlauf wird nur noch gefärbt, was dort gewonnen hat
    Nature.sheets(land);
    const Q = (dark ? P.cast : P.plant).use().set({ tLeafA: 22, tLeafB: 23, ...o });
    gl.disable(gl.CULL_FACE);
    if (deep) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE), gl.colorMask(false, false, false, true);
    if (once) gl.depthFunc(gl.EQUAL), gl.depthMask(false);
    if (fresh) {
      fresh = false;
      seen.length = cast.length = 0;
      for (const p of plants.values())
        for (let l = 0; l < 3; l++)
          for (const f of p.forms) {
            if (f[l].view.n) seen.push(f[l].view);
            if (f[l].sun.n) cast.push(f[l].sun);
          }
    }
    let U = null;
    for (const S of dark ? cast : seen) {
      const u = dark || fix >= 0 ? EVER : S.U; // Grenzen dieser Fassung
      if (u != U) Q.set((U = u));
      S.draw();
    }
    if (once) gl.depthFunc(gl.LEQUAL), gl.depthMask(true);
    if (deep) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE), gl.colorMask(false, false, false, false);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }
  /** Dreiecke im Bild und im Schatten, für Messungen. */
  const count = () => {
    let a = 0,
      b = 0;
    for (const p of plants.values()) for (const f of p.forms) for (const M of f) (a += (M.view.n * M.n) / 3), (b += (M.sun.n * M.n) / 3);
    return [a, b];
  };
  return { VS: FLORA_VS, FS: FLORA_FS, plant, moved, begin, put, draw, count };
})();
