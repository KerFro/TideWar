// Kartentisch: Holz, Seekarte und Gegenstände um den Block, im Licht des Kartenzimmers. Gehört zu terrain.js.
//
//   Table.load({ box, paper, img, seed })   Block [x0, z0, x1, z1], Karte { w, h, c, s } samt Bild, Würfel der Anordnung
//   Table.frame()     vor GL.frame(): erneuert bei Bedarf das Höhenbild für die Schatten
//   Table.solid(uO)   zeichnet; uO: offene See wie in ground.js (bei 1 gibt es keinen Tisch)
//   Table.lay(box, paper, seed)   nur die Anordnung [{ k, x, z, a }], Table.build(k) nur das Netz: laufen auch in Node
//
// Die Gegenstände liegen außerhalb der Schattenkarten der Sonne. Ihre Schatten kommen aus einem Höhenbild der Tischplatte,
// das je Karte einmal entsteht. Güte low zeichnet nur Holz und Karte.
const Table = (() => {
  const FLOOR = (typeof Ground != "undefined" ? Ground.BASE : -1.9) - 0.42, // Tischplatte unter der Unterkante des Blocks
    PAD = 18, // so weit um den Block reicht das Höhenbild
    TOP = 8, // größte Höhe darin
    TAU = Math.PI * 2;

  // ---------- Licht im Kartenzimmer ----------
  const ROOM = `
    const float FLOOR = ${FLOOR.toFixed(3)};
    const vec3 WARM = vec3(1., .55, .23);
    uniform sampler2D tChart, tTop; // Seekarte · Höhen über der Tischplatte
    uniform vec4 uT; // Ausschnitt von tTop: x0 z0, 1 / Weite
    uniform vec4 uX, uP; // Block x0 z0 x1 z1 · Karte: Mitte, halbe Größe
    uniform vec4 uO;     // offene See: Anteil, Umkreis um den Block
    uniform vec4 uL;     // Lampe
    uniform vec2 uR;     // Drehung der Karte
    float box(vec2 p, vec2 a, vec2 b, float w) {
      vec2 l = smoothstep(a - w, a + w, p) * (1. - smoothstep(b - w, b + w, p));
      return l.x * l.y;
    }
    float high(vec2 p, float lod) { return textureLod(tTop, (p - uT.xy) * uT.zw, lod).r * ${TOP}.; }
    /** Sonne oder Mond am Ort p: Block und Gegenstände werfen weiche Schatten, je höher, desto weicher. */
    float beam(vec3 p) {
      vec2 s = sun.xz / max(sun.y, .3);
      float y = p.y - FLOOR, sh = 0.;
      for (int i = 0; i < 6; i++) { float h = (float(i) + .4) * .46; sh = max(sh, box(p.xz + s * h, uX.xy, uX.zw, .10 + .30 * h) * step(y + h, 2.8)); }
#if TIER > 0
      float h = .07 + .012 * ign(gl_FragCoord.xy);
      for (int i = 0; i < 9; i++, h *= 1.6) sh = max(sh, smoothstep(-.02, .12 + .3 * h, high(p.xz + s * h, clamp(log2(h * 11.), 0., 5.)) - y - h));
#endif
      return 1. - sh;
    }
    /** Fensterlicht: hell um den Block, nach außen läuft es ins dunkle Zimmer aus. */
    float pane(vec2 p) {
      vec2 q = p - (uX.xy + uX.zw) * .5, e = smoothstep(17., 4., abs(vec2(q.x + q.y * .3, q.y)) - (uX.zw - uX.xy) * .5);
      return e.x * e.y * (1. - .35 * sunC.w);
    }
    /** Licht am Ort p auf die Normale n; ao: Verdeckung. */
    vec3 light(vec3 p, vec3 n, float ao) {
      vec3 d = uL.xyz - p;
      float q = dot(d, d), k = inversesqrt(q);
      vec3 l = sunC.rgb * max(dot(n, sun.xyz), 0.) * beam(p + vec3(n.x * .24, .06, n.z * .24)) * pane(p.xz) * .42 + mix(gndC.rgb * .5 + skyC.rgb * .2, skyC.rgb, n.y * .5 + .5) * ao * .8;
      // Die Lampe malt unter ihrem Schirm einen warmen Kreis, bei Tag kaum zu sehen
      return l + WARM * (.05 + .95 * sunC.w) * (max(dot(n, d) * k, 0.) * smoothstep(.34, .80, d.y * k) * 150. / (18. + q) + .16) * ao;
    }
    /** Was Politur, Messing und Glas in Richtung r spiegeln: das Fenster, nachts die Lampe, sonst ein dunkles Zimmer. */
    vec3 room(vec3 p, vec3 r, float ro) {
      vec3 c = mix(vec3(.13, .070, .036), vec3(.19, .18, .17), smoothstep(-.35, .7, r.y)) * (skyC.rgb + .08);
      vec2 q = r.xy / max(-r.z, .04), g = abs(fract(vec2(q.x * 1.155 + .96, q.y * .93 + .58)) - .5);
      float f = r.z < 0. ? box(q, vec2(-1.7, .45), vec2(.9, 2.6), .04 + ro * .9) : 0.;
      f *= 1. - .8 * (1. - smoothstep(.0, .06 + ro * .4, .5 - max(g.x, g.y)));
      c += mix(vec3(dot(skyC.rgb, vec3(.3, .5, .2))), skyC.rgb, .55) * 1.7 * f;
      return c + WARM * (.06 + sunC.w) * pow(max(dot(r, normalize(uL.xyz - p)), 0.), mix(260., 9., sqrt(ro))) * mix(9., 1.1, sqrt(ro));
    }
    /** Seekarte am Ort u, vom Alter vergilbt und verblichen, damit sie dem Block nicht die Schau stiehlt. */
    vec3 chart(vec2 u, float lod) {
      vec3 c = texture(tChart, u / uP.zw * .5 + .5, lod).rgb;
      c *= c;
      c = mix(c, vec3(.86, .76, .56) * (.25 + .85 * dot(c, vec3(.3, .55, .15))), .42);
      return c * (.84 + .24 * nz(u * .035).r) * (.90 + .13 * nz(u * .6).g) * .47;
    }
    vec2 turn(vec2 p) { p -= uP.xy; return vec2(p.x * uR.x + p.y * uR.y, p.y * uR.x - p.x * uR.y); }
    /** Zum Rand hin ins Dunkel. Zieht sich die See vom Horizont zurück, stünde dort sonst ein schwarzer Strich. */
    vec3 seat(vec3 c, vec3 p) {
      vec2 m = (p.xz - (uX.xy + uX.zw) * .5) / (uX.zw - uX.xy);
      c *= mix(1., .22, smoothstep(.6, 1.7, length(m)));
      return mix(c, fogC.rgb * mix(.88, .68, sunC.w), smoothstep(.5, .95, uO.x) * smoothstep(40., 110., length(eye.xyz - p)));
    }`;

  // ---------- Platte und Karte ----------
  const DESK_VS = `
    invariant gl_Position;
    out vec3 vP;
    void main() {
      vP = vec3(gl_VertexID >> 1, .5, gl_VertexID & 1) * 520. - 260.;
      vP.y = ${FLOOR.toFixed(3)};
      gl_Position = VP * vec4(vP, 1.);
    }`;
  const DESK_FS = `
    in vec3 vP; out vec4 o;
    void main() {
      vec2 p = vP.xz;
      vec3 v = normalize(eye.xyz - vP);
      // Mahagoni: breite Bohlen mit Fladern, feinen Poren und Politur
      float k = floor(p.y / 7.2), y = p.y - k * 7.2;
      vec2 q = vec2(p.x + h11(k + 3.) * 90., y + k * 3.7);
      vec4 a = nz(q * vec2(.0045, .045)), b = nz(q * vec2(.013, .31) + .5), c = nz(q * vec2(.06, 2.3));
      float f = smoothstep(.08, .95, abs(fract(q.y * .55 + a.r * 5. + b.r * .7) - .5) * 2.);
      vec3 al = mix(vec3(.060, .027, .013), vec3(.180, .083, .037), f * .5 + b.g * .5);
      al *= (.82 + .34 * h11(k * 1.7 + 8.)) * mix(.74, 1.08, c.g) * mix(.35, 1., smoothstep(0., .06, min(y, 7.2 - y)));
      vec3 n = normalize(vec3((a.g - .5) * .02, 1., (a.b - .5) * .03));
      // Papier: Rand leicht gewellt, darunter ein Schatten
      vec2 u = turn(p), e = uP.zw - abs(u), g = e + vec2(-.12, .16) * sign(u);
      float ed = min(e.x, e.y) + (nz(u * .06).r - .5) * .30 + (nz(u * .5).g - .5) * .03, pa = smoothstep(-.015, .03, ed), fl = 0.;
      al *= 1. - .6 * smoothstep(-.45, .15, min(g.x, g.y)) * (1. - pa);
      if (pa > 0.) {
        vec3 ch = chart(u, .4);
        // Eselsohr an der Ecke rechts oben: dort das Holz, darüber die umgeschlagene Rückseite
        vec2 t = vec2(uP.z - u.x, u.y + uP.w);
        float s = t.x + t.y - 2.3, w = max(t.x, t.y) - 2.3;
        fl = step(0., s) * step(w, 0.);
        ch *= 1. - .5 * smoothstep(.45, 0., w) * step(0., w) * step(0., s);
        ch = mix(ch, vec3(.80, .70, .50) * .38 * (.72 + .28 * smoothstep(0., .5, s)), fl);
        pa *= smoothstep(-.02, .02, s);
        // Falze: Kanten abgerieben, die Felder dazwischen stehen eine Spur schräg
        vec2 z = vec2(abs(abs(u.x) - uP.z * .5) < abs(u.x) ? (abs(u.x) - uP.z * .5) * sign(u.x) : u.x, u.y), r = exp(-abs(z) * 2.4) * sign(z), x = exp(-z * z * 160.);
        ch *= 1. + (1. - fl) * (.07 * r.x + .07 * r.y + .16 * max(x.x, x.y));
        // Ränder dunkler, abgegriffen
        ch *= mix(vec3(.80, .72, .60), vec3(1.), smoothstep(-.1, 1.1 + nz(u * .07 + .3).r, ed));
        al = mix(al, ch, pa);
      }
      vec2 d = max(max(uX.xy - p, p - uX.zw), 0.);
      float ao = 1. - .72 * exp(-length(d) * .95);
#if TIER > 0
      ao *= 1. - .5 * smoothstep(0., 1.5, high(p, 4.));
#endif
      vec3 col = al * light(vP, vec3(0., 1., 0.), ao);
      col += room(vP, reflect(-v, n), .3) * (.035 + .965 * pow(1. - max(dot(n, v), 0.), 5.)) * (1. - pa) * ao;
      o = vec4(seat(col, vP), 1.);
    }`;

  // ---------- Gegenstände ----------
  const ITEM_VS = `
    layout(location = 0) in vec3 aP;
    layout(location = 1) in vec4 aN; // w: Verschattung
    layout(location = 2) in vec4 aC; // w: Werkstoff aus Shape
    layout(location = 3) in vec4 a0;
    layout(location = 4) in vec4 a1;
    layout(location = 5) in vec4 a2;
    uniform vec4 uO, uX, uT;
    invariant gl_Position;
    out vec3 vP, vN, vL; out vec4 vC; flat out vec3 vO; flat out int vM;
    void main() {
      vec4 q = vec4(aP, 1.);
      vP = vec3(dot(a0, q), dot(a1, q), dot(a2, q));
      vN = vec3(dot(a0.xyz, aN.xyz), dot(a1.xyz, aN.xyz), dot(a2.xyz, aN.xyz));
      vL = aP;
      vC = vec4(aC.rgb, max(aN.w, 0.));
      vM = int(aC.w * 255. + .5);
      vO = vec3(a0.w, a1.w, a2.w);
#ifdef VON_OBEN
      gl_Position = vec4((vP.xz - uT.xy) * uT.zw * 2. - 1., 0., 1.);
#else
      // Kommt die offene See, taucht unter, was sie erreicht
      vP.y -= 9. * smoothstep(-1.5, 0., uO.y - length(max(max(uX.xy - vO.xz, vO.xz - uX.zw), 0.)));
      gl_Position = VP * vec4(vP, 1.);
#endif
    }`;
  const TOP_FS = `
    in vec3 vP; out vec4 o;
    void main() { o = vec4((vP.y - (${FLOOR.toFixed(3)})) / ${TOP}.); }`;
  const ITEM_FS = `
    in vec3 vP, vN, vL; in vec4 vC; flat in vec3 vO; flat in int vM; out vec4 o;
    void main() {
      vec3 v = normalize(eye.xyz - vP), n = normalize(vN), al = vC.rgb * vC.rgb;
      float me = 0., ro = .75, ao = vC.a, w = nz(vL.xz * .21 + vL.y * .13).r;
      if (vM == chrome) me = 1., ro = .10 + .22 * smoothstep(.35, .75, w), al *= mix(vec3(1.), vec3(.74, .62, .48), smoothstep(.45, .8, w)); // Messing, fleckig angelaufen
      else if (vM == metal) me = 1., ro = .30;
      else if (vM == wet || vM == glass || vM == lamp) ro = .06;
      else if (vM == wood) ro = .22, al *= .66 + .62 * nz(vec2(vL.x * .05, (vL.z + vL.y) * .8)).g;
      else al *= .86 + .28 * nz(vL.xz * .9 + vL.y * .7).g;
      if (vM == glass) { vec2 c = turn(vO.xz), d = turn(vP.xz) - c; al = chart(c + d * .56, 0.) * 1.5 * (1. - .45 * smoothstep(1.1, 1.7, length(d))); } // Lupe
      vec3 f0 = mix(vec3(.045), al, me), h = normalize(v + sun.xyz), r = reflect(-v, n);
      float a = max(ro * ro, .012), nh = max(dot(n, h), 0.), dn = nh * nh * (a * a - 1.) + 1., nv = max(dot(n, v), 0.);
      vec3 F = f0 + (1. - f0) * pow(1. - nv, 5.) * (1. - ro);
      vec3 c = al * (1. - me) * light(vP, n, ao) + F * room(vP, r, ro) * mix(ao, 1., .3);
      if (dot(n, sun.xyz) > 0.) c += F * sunC.rgb * min(a * a / (dn * dn * 4.), 9.) * beam(vP + vec3(n.x * .24, .06, n.z * .24)) * pane(vP.xz) * .3;
      if (vM == lamp) c += WARM * (.10 + 2.6 * sunC.w) * al;
      o = vec4(seat(c, vP), 1.);
    }`.replace(/vM == (\w+)/g, (_, k) => "vM == " + Shape.MAT[k]);

  const BRASS = "#e2b765",
    WOOD = "#5a3520",
    PAPER = "#e4d8ba";
  /** Drehkörper um die y-Achse. Umriss [[Radius, Höhe], …]: außen von unten nach oben, innen wieder hinunter. */
  function lathe(s, l, n = 32) {
    for (let i = 1; i < l.length; i++) {
      const [r, y] = l[i - 1],
        [q, h] = l[i];
      for (let j = 0; j < n; j++) {
        const at = (r, y, k) => [Math.cos((k * TAU) / n) * r, y, Math.sin((k * TAU) / n) * r],
          p = [at(r, y, j), at(r, y, j + 1), at(q, h, j + 1), at(q, h, j)],
          m = at(h - y, r - q, j + 0.5);
        s.plate(r < 1e-4 ? p.slice(1) : q < 1e-4 ? p.slice(0, 3) : p, m);
      }
    }
    return s;
  }
  function book(s, w, h, d, c) {
    s.col(c).box(0, 0, 0, w, 0.12, d, { bev: 0.03 }).box(0, h - 0.12, 0, w, 0.12, d, { bev: 0.03 });
    s.col("#d9cba6").box(0.06, 0.1, 0, w - 0.34, h - 0.2, d - 0.32);
    s.push().move(-w / 2 + 0.06, h / 2, 0).size(0.4, 1, 1);
    s.col(c).cyl(0, 0, -d / 2, h / 2, d, 20, { ax: "z" });
    s.col("#c29a4c", "chrome");
    for (const z of [-0.36, -0.18, 0.18, 0.36]) s.cyl(0, 0, z * d - 0.05, h / 2 + 0.02, 0.1, 20, { ax: "z" });
    s.pop();
    for (const k of [-1, 1]) s.box(0.1, h, k * (d / 2 - 0.35), w - 0.8, 0.012, 0.06).box(0.1 + k * (w / 2 - 0.4), h, 0, 0.06, 0.012, d - 0.76);
  }
  /** Netze der Gegenstände. Maßstab etwa 1 = 2,5 cm; Ursprung auf der Tischplatte. */
  const KIT = {
    /** Kompass im Holzkasten, Karte unter Glas */
    compass(s) {
      s.col(WOOD, "wood").box(0, 0, 0, 4.2, 1, 4.2, { bev: 0.1 });
      s.col(BRASS, "chrome");
      for (const x of [-1, 1]) for (const z of [-1, 1]) s.box(x * 1.86, 0.98, z * 1.86, 0.5, 0.05, 0.5, { bev: 0.02 });
      lathe(s, [[1.86, 0.98], [1.86, 1.12], [1.74, 1.22], [1.58, 1.22], [1.5, 1.08]], 44);
      lathe(s.col("#b9ab86", "wet"), [[1.52, 1.08], [0, 1.09]], 44);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU,
          l = i % 4 == 0 ? 1.16 : i % 2 == 0 ? 0.78 : 0.5,
          p = (r, b) => [Math.cos(a + b) * r, 1.105, Math.sin(a + b) * r];
        s.col("#2b251d", "wet").tri([0, 1.105, 0], p(0.24, 0.3), p(l, 0), [0, 1, 0]);
        s.col("#a4906a", "wet").tri([0, 1.105, 0], p(0.24, -0.3), p(l, 0), [0, 1, 0]);
      }
      s.col("#2b251d", "wet");
      for (let i = 0; i < 36; i++) s.push().turn("y", (i / 36) * TAU).plate([[i % 3 ? 1.32 : 1.24, 1.1, -0.015], [1.42, 1.1, -0.015], [1.42, 1.1, 0.015], [i % 3 ? 1.32 : 1.24, 1.1, 0.015]], [0, 1, 0]).pop();
      s.col(BRASS, "chrome").cyl(0, 1.1, 0, 0.11, 0.05, 12);
    },
    /** Stechzirkel, leicht geöffnet */
    dividers(s) {
      s.col(BRASS, "chrome");
      s.mir(() =>
        s.at([0, 0.05, 0], () => {
          s.col(BRASS, "chrome").ext([[0.2, -0.2], [3, -0.16], [3.3, -0.09], [3.3, 0.09], [3, 0.16], [0.2, 0.2]], 0, 0.27, { bev: 0.06 });
          s.col("#aab0b2", "metal").cyl(3.2, 0.135, 0, 0.1, 3.1, 10, { ax: "x", r2: 0.012 });
        }, 0.17),
      );
      lathe(s.col(BRASS, "chrome"), [[0.46, 0], [0.46, 0.36], [0.36, 0.46], [0.17, 0.46], [0.17, 0.54], [0, 0.56]], 22);
      s.tube(Array.from({ length: 23 }, (_, i) => [Math.cos((i / 22) * TAU) * 0.4 - 0.8, 0.2, Math.sin((i / 22) * TAU) * 0.4]), 0.07, 8, { cap: false });
    },
    pencil(s) {
      s.col("#36442f", "wet").cyl(0, 0.17, 0, 0.17, 5.2, 6, { ax: "x" });
      s.col("#d8b78a").cyl(5.2, 0.17, 0, 0.16, 0.76, 12, { ax: "x", r2: 0.05 });
      s.col("#2c2c2e").cyl(5.94, 0.17, 0, 0.052, 0.2, 8, { ax: "x", r2: 0.008 });
      s.col(BRASS, "chrome").cyl(-0.3, 0.17, 0, 0.178, 0.34, 16, { ax: "x" });
    },
    /** Parallellineal aus Ebenholz */
    ruler(s) {
      for (const k of [-1, 1]) {
        s.col("#33241a", "wood").box(k * 0.4, 0, k * 0.74, 11, 0.2, 1.08, { bev: 0.05 });
        s.col("#b9a57c");
        for (let i = 0; i <= 40; i++) s.box(k * 0.4 + (i - 20) * 0.26, 0.2, k * (1.16 - (i % 5 ? 0 : 0.06)), 0.025, 0.004, i % 5 ? 0.12 : 0.24);
        s.col(BRASS, "chrome").at([k * 3.6, 0.2, 0], () => {
          s.box(0, 0, 0, 0.3, 0.06, 1.7, { bev: 0.02 });
          for (const z of [-0.7, 0.7]) lathe(s.push().move(0, 0.05, z), [[0.15, 0], [0.15, 0.08], [0, 0.12]], 14).pop();
        }, 0.35);
      }
    },
    /** Fernrohr: Leder und drei Auszüge */
    telescope(s) {
      const y = 0.96,
        o = { ax: "x" };
      s.col("#4a2c1b").cyl(-5.4, y, 0, 0.86, 4.9, 34, o);
      s.col(BRASS, "chrome").cyl(-5.8, y, 0, 0.96, 0.5, 34, { ax: "x", bev: 0.07 }).cyl(-0.6, y, 0, 0.94, 0.42, 34, { ax: "x", bev: 0.07 });
      s.col("#0d151b", "wet").cyl(-5.82, y, 0, 0.74, 0.04, 28, o);
      s.col(BRASS, "chrome").cyl(-0.3, y, 0, 0.7, 2.9, 32, o).cyl(2.4, y, 0, 0.77, 0.3, 32, { ax: "x", bev: 0.05 });
      s.cyl(2.6, y, 0, 0.55, 2.5, 30, o).cyl(4.9, y, 0, 0.62, 0.3, 30, { ax: "x", bev: 0.05 }).cyl(5.2, y, 0, 0.44, 0.4, 26, { ax: "x", r2: 0.6 });
      s.col("#1d1712").cyl(5.6, y, 0, 0.6, 0.24, 26, { ax: "x", bev: 0.06 });
    },
    books(s) {
      book(s, 6.6, 1.15, 8.4, "#2c3f33");
      s.at([0.3, 1.15, -0.4], () => book(s, 5.2, 0.9, 7, "#5b3a24"), 0.24);
    },
    /** Gerollte Karten mit Band */
    rolls(s) {
      for (const [x, y, z, r, l] of [[0, 0.72, -0.8, 0.72, 17], [0.9, 0.62, 0.72, 0.62, 15.5], [-0.6, 1.68, 0, 0.55, 14]]) {
        s.col(PAPER).cyl(x - l / 2, y, z, r, l, 26, { ax: "x" });
        for (const k of [-1, 1]) {
          s.col("#8f7c58").cyl(x + (k * l) / 2, y, z, r * 0.8, k * 0.012, 22, { ax: "x" });
          s.col(PAPER).cyl(x + (k * l) / 2, y, z, r * 0.64, k * 0.02, 20, { ax: "x" });
          s.col("#2a2015").cyl(x + (k * l) / 2, y, z, r * 0.48, k * 0.028, 18, { ax: "x" });
        }
        s.col("#4d5a44").cyl(x - 0.3 + l * 0.12, y, z, r + 0.02, 0.6, 26, { ax: "x", cap: false });
      }
    },
    /** Becher Kaffee */
    mug(s) {
      lathe(s.col("#5d4a35", "wet"), [[1.12, 0], [1.3, 0.1], [1.36, 0.45], [1.36, 2.5]], 36);
      lathe(s.col("#8a7350", "wet"), [[1.36, 2.5], [1.41, 2.6], [1.34, 2.68], [1.25, 2.6], [1.24, 2.1]], 36);
      lathe(s.col("#6b4022", "wet"), [[1.25, 2.13], [1.1, 2.125]], 36);
      lathe(s.col("#33190b", "wet"), [[1.1, 2.125], [0, 2.12]], 36);
      s.col("#5d4a35", "wet").tube([[1.28, 2.15, 0], [1.75, 2.2, 0], [2.12, 1.9, 0], [2.18, 1.4, 0], [1.95, 0.85, 0], [1.3, 0.6, 0]], 0.16, 12);
    },
    /** Lupe: zeigt die Karte unter sich vergrößert */
    lens(s) {
      lathe(s.col(BRASS, "chrome"), [[1.7, 0.1], [1.86, 0.1], [1.96, 0.28], [1.86, 0.46], [1.72, 0.46], [1.66, 0.3]], 44);
      lathe(s.col("#ffffff", "glass"), [[1.68, 0.3], [1, 0.36], [0, 0.38]], 44);
      s.col(BRASS, "chrome").cyl(1.9, 0.3, 0, 0.17, 0.7, 16, { ax: "x", r2: 0.24 });
      s.col(WOOD, "wood").cyl(2.6, 0.34, 0, 0.24, 1.2, 20, { ax: "x", r2: 0.34 }).cyl(3.8, 0.34, 0, 0.34, 2.1, 20, { ax: "x", r2: 0.27, bev: 0.14 });
    },
    /** Messinggewicht auf der Kartenecke */
    weight(s) {
      lathe(s.col(BRASS, "chrome"), [[0.95, 0], [0.95, 0.34], [0.84, 0.46], [0.3, 0.52], [0.21, 0.66], [0.33, 0.82], [0.3, 0.97], [0, 1.03]], 32);
    },
    /** Tischlampe mit grünem Schirm; das Licht sitzt über [-2.6, 5.9, 0] */
    lamp(s) {
      lathe(s.col(BRASS, "chrome"), [[2.4, 0], [2.4, 0.18], [2.2, 0.34], [1, 0.5], [0.5, 0.72], [0.3, 1.1], [0.2, 1.5]], 36);
      s.tube([[0, 1.4, 0], [0, 3.6, 0], [0, 5.7, 0], [-0.25, 6.5, 0], [-0.9, 7.05, 0], [-1.8, 7.05, 0], [-2.6, 6.8, 0]], 0.17, 12);
      s.at([-2.6, 5.6, 0], () => {
        lathe(s.col("#24402f", "wet"), [[2.5, 0], [2.4, 0.26], [1.9, 0.86], [1.05, 1.22], [0.3, 1.36], [0, 1.38]], 36);
        lathe(s.col("#fff0d0", "lamp"), [[0, 1.26], [1, 1.1], [1.82, 0.76], [2.32, 0.2], [2.48, 0]], 36);
        s.ball(0, 0.55, 0, 0.42, 16);
      });
    },
  };
  /** Netz eines Gegenstands. */
  function build(k) {
    const s = Shape.make();
    KIT[k](s);
    return s.done({ ao: 0.8 });
  }

  /** Verteilt die Gegenstände um den Block: Flaches auf die Kartenränder, Hohes hinten und seitlich aufs Holz und so weit
      weg, dass es aus keiner Richtung das Spielfeld verdeckt. Der Würfel verrückt sie, damit keine zwei Karten gleich aussehen. */
  function lay([x0, z0, x1, z1], paper, seed = 1) {
    const dice = Shape.make(seed).rnd,
      w = x1 - x0,
      d = z1 - z0,
      mx = (paper.w - w) / 2, // Rand der Karte
      mz = (paper.h - d) / 2,
      l = [],
      put = (k, x, z, a, v = 0.1) => l.push({ k, x: x + (dice() - 0.5) * 0.7, z: z + (dice() - 0.5) * 0.4, a: a + (dice() - 0.5) * 2 * v });
    dice();
    put("dividers", x0 + w * 0.2, z0 - 2.6, 0.1);
    put("compass", x1 - 3.4, z0 - 3.4, 0.1, 0.25);
    put("books", x0 - 7, z0 - 6.6, 1.25);
    put("telescope", x0 + w * 0.6, z0 - mz - 2.2, 0.05, 0.06);
    put("lamp", x1 + 8, z0 - 8, -0.8);
    put("mug", x1 + mx + 2.6, z0 + d * 0.36, 0.9, 0.5);
    put("lens", x1 + 2.7, z0 + d * 0.66, 0.75, 0.2);
    put("rolls", x0 - mx - 2.4, z0 + d * 0.62, 1.62, 0.04);
    put("ruler", x0 + w * 0.62, z1 + 2.3, -0.05, 0.05);
    put("pencil", x0 + w * 0.3, z1 + 2, 2.95, 0.12);
    put("weight", x1 + 3.6, z1 + 3, 0);
    return l;
  }

  // ---------- Darstellung ----------
  let P = null, // Programme
    S = null, // geladener Tisch
    U = null, // seine Uniforms
    chart = null, // Bild der Karte als Textur
    top = null, // Höhenbild { t, f, w, h, tier }
    stale = true; // das Höhenbild passt nicht mehr
  const stock = {}; // Stapel je Gegenstand
  if (typeof GL != "undefined") {
    P = {
      desk: GL.prog("table", DESK_VS, ROOM + DESK_FS, {}, { solid: 1 }),
      item: GL.prog("table-item", ITEM_VS, ROOM + ITEM_FS, {}, { solid: 1 }),
      top: GL.prog("table-top", ITEM_VS, TOP_FS, { VON_OBEN: 1 }),
    };
    GL.keep(() => {
      chart = top = null;
      stale = true;
      if (S) chart = GL.tex({ src: S.img, mip: 1 });
    });
  }
  const place = ({ x, z, a }) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, x, FLOOR, z, 1];
  };
  function load(o) {
    const [x0, z0, x1, z1] = o.box,
      w = x1 - x0 + 2 * PAD,
      h = z1 - z0 + 2 * PAD;
    S = o;
    S.items = lay(o.box, o.paper, o.seed);
    const l = S.items.find((i) => i.k == "lamp");
    U = {
      tChart: 12,
      tTop: 28,
      uT: [x0 - PAD, z0 - PAD, 1 / w, 1 / h],
      uX: o.box,
      uP: [(x0 + x1) / 2, (z0 + z1) / 2, o.paper.w / 2, o.paper.h / 2],
      uR: [o.paper.c, o.paper.s],
      uL: [l.x - 2.6 * Math.cos(l.a), FLOOR + 5.9, l.z - 2.6 * Math.sin(l.a), 0],
      uO: null,
    };
    if (GL.gl) {
      GL.gl.deleteTexture(chart);
      chart = GL.tex({ src: o.img, mip: 1 });
    }
    stale = true;
  }
  /** Stellt die Gegenstände auf und sieht einmal von oben auf den Tisch. */
  function frame() {
    const tier = GL.q.tier;
    if (!S || !tier || (!stale && top && top.tier == tier)) return;
    const gl = GL.gl,
      w = tier > 1 ? 2048 : 1024,
      h = Math.round((w * U.uT[2]) / U.uT[3]);
    for (const k in stock) stock[k].clear();
    for (const i of S.items) (stock[i.k] ||= GL.batch(GL.mesh(build(i.k)), { max: 2, cast: false })).put(place(i));
    if (!top || top.w != w || top.h != h) {
      if (top) gl.deleteTexture(top.t), gl.deleteFramebuffer(top.f);
      top = { t: GL.tex({ w, h, fmt: "r8", mip: 1 }), f: gl.createFramebuffer(), w, h };
      gl.bindFramebuffer(gl.FRAMEBUFFER, top.f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, top.t, 0);
    }
    top.tier = tier;
    stale = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, top.f);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    P.top.use().set(U);
    for (const k in stock) stock[k].draw(P.top);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    GL.bind(28, top.t);
    gl.activeTexture(gl.TEXTURE28);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  function solid(uO) {
    if (!S || uO[0] > 0.999) return;
    const gl = GL.gl;
    U.uO = uO;
    GL.bind(12, chart);
    if (top) GL.bind(28, top.t);
    P.desk.use().set(U);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!GL.q.tier || !top) return;
    P.item.use().set(U);
    for (const k in stock) stock[k].draw(P.item);
  }

  return { FLOOR, KIT, build, lay, load, frame, solid };
})();
