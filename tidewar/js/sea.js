// Wasser: Fläche im Kartenblock, offene See bis zum Horizont und die Seitenwände des Blocks. Reiner Shader-Text;
// gezeichnet wird in terrain.js.
const Sea = (() => {
  const { GRID, COAST, COMMON } = Ground;
  const SWELL = `
    /** Dünung: Höhe der Wasserfläche über dem Pegel; flacht zum Ufer hin ab. */
    float swell(vec2 p, float d) {
      float s = length(wind.xy), a = .005 + .020 * s * s, t = eye.w;
      vec2 w = normalize(wind.xy + vec2(1e-4, 0.));
      float y = sin(dot(p, w) * 1.9 - t * 1.5) + .7 * sin(dot(p, vec2(w.x * .5 - w.y, w.y * .5 + w.x)) * 2.7 - t * 1.9 + 1.3)
        + .5 * sin(dot(p, vec2(w.x * .8 + w.y * .6, w.y * .8 - w.x * .6)) * 3.9 - t * 2.4 + 4.1);
      return y * a * smoothstep(.05, .8, d);
    }
  `;
  // Wasserfläche
  const SEA_VS = `${GRID}${SWELL}
    out vec3 vP;
    void main() {
      vec2 c = cell();
      vec2 p = uG.xy + c * uG.zw;
      float lv = skyC.w;
      vP = vec3(p.x, lv + swell(p, lv - high(c)), p.y);
      gl_Position = VP * vec4(vP, 1.);
    }`;
  // Offene See rund um den Block, bis zum Horizont. Ein Stück weit liegt sie noch unter seinem Wasser, damit keine Naht bleibt
  const WIDE_VS = `${SWELL}${COAST}
    layout(location = 0) in vec3 aP;
    uniform vec4 uX;
    out vec3 vP;
    void main() {
      vec2 p = aP.xz, e = clamp(p, uX.xy, uX.zw);
      float l = length(p - e), d = skyC.w - (l > 0. ? coast(e, p - e, ground(e)) : ground(e));
      vP = vec3(p.x, skyC.w + swell(p, d) * (1. - smoothstep(4., 13., l)), p.y);
      // Unter dem Wasser des Blocks liegt sie tiefer: Sonst sticht bei Sturm ihr Grund durch die Wellen. Gerechnet wird
      // sie weiter wie an der Oberfläche, damit am Rand kein Strich entsteht
      vec2 q = min(p - uX.xy, uX.zw - p);
      gl_Position = VP * vec4(vP - vec3(0., min(max(min(q.x, q.y), 0.) * 2., .5), 0.), 1.);
    }`;
  const SEA_FS = `${COMMON}${Sky.GLSL}${COAST}
    in vec3 vP; out vec4 o;
    vec2 rings(vec2 p) {
      vec2 r = vec2(0.);
      for (int k = 0; k < 2; k++) {
        vec2 q = p * (3.3 + 1.7 * float(k)) + float(k) * 7.3, i = floor(q);
        float h = h21(i + float(k) * 19.), a = fract(eye.w * (.8 + h * .5) + h * 7.);
        vec2 f = fract(q) - .5 - (vec2(h21(i + 3.1), h21(i + 8.7)) - .5) * .4;
        float l = length(f), w = (l - a * .34) * 26.;
        r += f / max(l, .02) * cos(clamp(w, -1.57, 1.57)) * sign(-w) * (1. - a) * smoothstep(0., .1, a);
      }
      return r;
    }
    /** Wellen, kubisch vergrößert: Aus der Nähe zeichnet die einfache Zwischenrechnung sonst ein Gewebe aufs Wasser.
        px: Weite eines Bildpunkts in u, z: um so viele Stufen gröber. */
    vec4 wave(vec2 u, float px, int z) {
      float n = float(textureSize(tWave, z).x), l = log2(max(px * n, 1.));
      if (uS.w < .5 || l > .8) return texture(tWave, u, float(z) * 1.3);
      l += float(z);
      u = u * n - .5;
      vec2 i = floor(u), f = u - i, q = 1. - f;
      vec2 a = q * q * q / 6., b = (4. - 6. * f * f + 3. * f * f * f) / 6., d = f * f * f / 6., c = 1. - a - b - d;
      vec2 g = a + b, h = c + d, r = (i + b / g - .5) / n, s = (i + d / h + 1.5) / n;
      return g.y * (g.x * textureLod(tWave, r, l) + h.x * textureLod(tWave, vec2(s.x, r.y), l))
        + h.y * (g.x * textureLod(tWave, vec2(r.x, s.y), l) + h.x * textureLod(tWave, s, l));
    }
    /** Schaumkronen im Sturm: kurze Kämme auf den Wellenrücken, die aufreißen und in Windrichtung ausziehen. */
    float caps(vec2 a, float t) {
      float o = 0.;
      for (int k = 0; k < 3; k++) {
        float b = float(k);
        vec2 q = (a - vec2(t * (.36 - .06 * b), 0.)) * vec2(.78, 1.30) * (1. + .5 * b) + b * vec2(3.7, 8.1);
        q.x += h21(vec2(floor(q.y), b)) * 7.;
        vec2 i = floor(q), f = fract(q);
        float h = h21(i + b * 17.), l = fract(t * (.12 + .10 * h) + h * 11.), e = h21(i + 5.3);
        vec2 d = f - vec2(.78, .5 + (e - .5) * .34);
        d.x += d.y * d.y * 2.2; // in der Mitte läuft der Kamm voraus
        float m = smoothstep(.030, -.015, d.x) * smoothstep(-mix(.10, .62, l), -.01, d.x) * smoothstep(.10 + .14 * e, .02, abs(d.y));
        o = max(o, m * smoothstep(.0, .10, l) * smoothstep(1., .30, l) * step(.25, h));
      }
      return o;
    }
#ifdef OPEN
    float land(vec2 p) { vec2 e = clamp(p, uX.xy, uX.zw); return coast(e, p - e, ground(e)); }
    /** Grund, den man an der Stelle p durch d tiefes Wasser sieht; gemalt wie im Block (GROUND_FS), damit an seinem Rand keine
        Kante entsteht. mud: Anteil Watt, st: Gefälle, ao: Verschattung. */
    vec3 seabed(vec3 p, vec3 v, float d, float mud, float st, float ao) {
      float l = d / max(v.y, .2), h = p.y - d;
      vec2 q = p.xz - v.xz * l;
      q += (texture(tWave, q * .31 + eye.w * vec2(.021, .017)).rg - .5) * min(d, .5) * .16;
      vec4 b = nz(rot(q) * .17), c = nz(q * .53 + b.rg * .06), gr = texture(tGrain, vec3(q * .83, 0.));
      vec3 sd = SAND * (.80 + .14 * b.g + .22 * gr.b), bd = mix(BED, SILT, smoothstep(-.42, -1., h)) * (.74 + .52 * b.g);
      mud = smoothstep(.36, .60, mud + (c.g - .5) * .4) * smoothstep(.16, .05, h);
      sd = mix(sd, MUD * (.80 + .22 * b.g + .22 * gr.b), mud);
      bd = mix(bd, SILT * vec3(.50, .72, .46), smoothstep(.55, .70, b.r * .6 + c.g * .4) * .80 * smoothstep(-.9, -.4, h));
      sd = mix(sd, mix(DARK * .9, ALGA, .45) * (.45 + .9 * gr.b), smoothstep(.70, 1.05, st + (c.g - .5) * .45) * smoothstep(-.85, -.25, h)); // Fels mit Tang
      vec3 al = mix(sd, bd, smoothstep(-.18, -.36, h)) * mix(.55, .70, mud); // nass
      float k1 = nz(q * .46 + eye.w * vec2(.013, .007)).b, k2 = nz(rot(q) * .55 - eye.w * vec2(.009, .012)).b;
      al *= 1. + pow(min(k1, k2) * 1.55, 4.) * exp(-d * 1.9) * smoothstep(.0, .12, d) * 1.5 * (1. - .7 * sunC.w) * smoothstep(1., .4, st);
      return lit(al * exp(-(l + d * .8) * uK), vec3(0., 1., 0.), vec3(q.x, h, q.y), 1., 0., ao);
    }
#endif
    /** Abstand zum Ufer beim gezeigten Wasserstand. */
    float shore(vec3 r) {
      float k = clamp(skyC.w / .22, -1., 1.);
      return 2.55 * (k < 0. ? mix(r.g, r.r, -k) : mix(r.g, r.b, k));
    }
    void main() {
      vec2 p = vP.xz, uv = mapUV(p);
      float g = texture(tHeight, uv).r, t = eye.w, storm = length(wind.xy);
      vec4 sk = texture(tSkin, uv), s = KIND(uv, 1.), rm = KIND(uv, 2.);
      vec3 v = normalize(eye.xyz - vP);
      float off = 0.; // so weit draußen vor dem Block
#ifdef OPEN
      vec2 pe = clamp(p, uX.xy, uX.zw), in2 = min(p - uX.xy, uX.zw - p);
      off = length(p - pe);
      float edge = off > 0. ? off : -min(in2.x, in2.y), rand = uO.y + (nz(p * .11).r - .5) * min(uO.y * .5, 3.);
      if (edge > rand || h21(gl_FragCoord.xy) > smoothstep(-1.15, -.25, edge)) discard;
      float deep = smoothstep(.0, 3.5, off);
      if (off > 0.) {
        vec2 x = vec2(.06, 0.);
        g = land(p);
        sk.xy = off < 3.5 ? (vec2(land(p + x.xy), land(p + x.yx)) - g) / x.x : vec2(0.);
      }
      s.a = mix(s.a, 1., deep);
      rm = mix(rm, vec4(1., 1., 1., 0.), deep);
#endif
      vec2 w = normalize(wind.xy + vec2(1e-4, 0.)), ex = vec2(.12, 0.);
      float n0 = nz(p * .19 + t * .004).r;
      // Das Wasser leckt am Ufer vor und zurück
      float d = vP.y - g + sin(t * .8 + n0 * 15.) * .008, dd = max(d, 0.);
      float sr = shore(rm.rgb), sd = dd / max(length(sk.xy), .06);
#ifdef OPEN
      if (off > 0.) sr = max(sr, min(sd, 2.55)); // vor dem Block kennt nur die Küste den Abstand
#endif
      sd = min(sr, sd);
      vec2 gs = vec2(shore(KIND(mapUV(p + ex.xy), 2.).rgb), shore(KIND(mapUV(p + ex.yx), 2.).rgb)) - sr;
      gs /= max(length(gs), .02);
#ifdef OPEN
      gs = mix(gs, -sk.xy / max(length(sk.xy), .02), smoothstep(.0, .3, off)) * (1. - deep);
#endif

      // ---- Wellen ----
      float px = length(fwidth(p));
      vec4 w1 = wave(p * .083 - w * t * .021, px * .083, 0), w2 = wave(rot(p) * .19 - rot(w) * t * .034, px * .19, 0), w3 = wave(rot(rot(p)) * .43 + vec2(-.043, .037) * t, px * .43, 1); // eine Stufe gröber: sonst Moiré mit dem Bildraster
      float calm = rm.a * smoothstep(-.10, -.19, skyC.w); // Tümpel im Watt
      float open = s.a * (1. - calm), am = (.09 + .12 * open) * (.55 + .85 * storm) * smoothstep(.0, .25, dd);
      float gale = smoothstep(.55, 1.4, storm), far = 1. - .75 * smoothstep(.03, .16, px);
      vec2 nn = ((w1.rg - .5) * 1.3 + (w2.rg - .5) * 1.1 + (w3.rg - .5) * .8 * far) * am * 2. * far;
      float rain = smoothstep(.6, 1., gndC.w);
      if (rain > 0.) nn += rings(p) * .10 * rain * (1. - smoothstep(.02, .06, px));
      // Brecher: Kämme laufen zum Ufer, je flacher, desto dichter
      float near = smoothstep(1.35, .30, sr) * smoothstep(.0, .06, dd) * smoothstep(.95, .40, dd);
      float ph = sr * 1.65 + t * .17 + n0 * 2.2 + (w2.b - .5) * .25, f = fract(ph), id = floor(ph);
      float seg = smoothstep(.40, .62, nz(p * .085 + id * .37).r) * (.45 + .55 * open);
      nn += gs * near * seg * (.10 + .10 * storm) * (smoothstep(.0, .10, f) * smoothstep(.45, .10, f) - .35 * smoothstep(.80, 1., f));
      vec3 n = normalize(vec3(-nn.x, 1., -nn.y));

      // ---- Farbe nach Tiefe ----
      float pl = dd / max(v.y, .3) + dd * .8, tr = exp(-pl * dot(uK, vec3(.12, .55, .33)) * 1.05);
      float sh = shadow(vP, vec3(0., 1., 0.)) * cloud(p);
      vec3 li = sunC.rgb * max(sun.y, 0.) * (.35 + .65 * sh) + skyC.rgb * 1.15;
      vec3 sc = mix(SEAS, SEAD, 1. - exp(-dd * 2.3));
      sc *= .92 + .22 * (w1.b - .5) + .20 * (n0 - .5);
      // Licht schimmert durch Wellenkämme
      sc += SEAS * (.30 * smoothstep(.55, .95, w1.b * .6 + w2.b * .4) * (.3 + storm * .5) * open + .5 * near * seg * smoothstep(.0, .08, f) * smoothstep(.35, .08, f));
      vec3 c = sc * li * (1. - tr);

      // ---- Spiegelung und Glitzern ----
      float nv = clamp(dot(n, v), 0., 1.), F = .02 + .98 * pow(1. - nv, 5.) * (1. - .35 * open * min(1., storm));
      vec3 r = reflect(-v, n);
      r.y = abs(r.y);
      vec3 sr3 = sky(r) * (.88 + .40 * smoothstep(.45, .75, textureLod(tNoise, r.xz / (r.y + .5) * .13 + t * .002, 3.).r) * (1. - .7 * sunC.w));
      vec3 hv = normalize(v + sun.xyz), n5 = normalize(vec3(-nn * .9 - (texture(tWave, rot(p) * 1.1 + t * .045).rg + texture(tWave, p * 2.7 - t * .06).rg * .8 - .9) * (.26 + .30 * open), 1.).xzy);
      float gl = max(dot(n5, hv), 0.), tw = nz(p * 2.6 + t * vec2(.05, -.03)).g;
      float fern = smoothstep(.018, .07, px);
      float sp = pow(gl, mix(520., 260., fern)) * 2.6 * mix(smoothstep(.36, .62, tw), .22, fern) + pow(max(dot(n, hv), 0.), 90.) * .14;
      vec3 re = sr3 * F + sunC.rgb * sp * (1. - .9 * gale) * sh * smoothstep(.0, .1, dd) * (1. + .3 * sunC.w - .8 * sunC.w * fern);
      float al = (1. - tr) * (1. - F) + F;

      // ---- Schaum: Saum am Ufer, Brecher, Gischt an Klippen, Schaumkronen ----
      vec2 q = p + (w2.rg - .5) * .14 - gs * (.5 - f) * .10 * near;
      float c1 = nz(q * .62 + t * vec2(.008, -.005)).b, c2 = nz(rot(q) * 1.45 - t * vec2(.006, .010)).b, c3 = nz(q * 2.9).g;
      float web = c1 * .58 + c2 * .44 + (c3 - .5) * .45;
      float cliff = smoothstep(.7, 1.6, length(sk.xy)), pul = .5 + .5 * sin(t * .9 + n0 * 22.);
      float f1 = exp(-sd * 17.) * .80 + exp(-sd * 5.) * .22 * (.5 + .5 * pul) + cliff * exp(-sr * 9.) * (.25 + .30 * pul) * (.5 + open);
      float f2 = exp(-f * 4.6) * smoothstep(1., .97, f) * seg * near * smoothstep(.03, .16, sr) * (.60 + .30 * storm);
      f2 += .25 * near * seg * smoothstep(.9, .2, f) * (1. - near * .3);
      f1 *= 1. - .92 * calm;
      float f4 = uS.z * (smoothstep(.045, .0, dd) * .80 + .42 * smoothstep(.17, .03, dd) * smoothstep(.36, .62, nz(p * .23 + t * .01).g));
      float fo = 1. - (1. - clamp(f1, 0., .95)) * (1. - clamp(f2, 0., .9)) * (1. - clamp(f4, 0., .9));
      fo = smoothstep(1.02 - fo, 1.42 - fo, web) * smoothstep(.0, .010, dd);
      if (gale > 0.) {
        // Streifen liegen in Windrichtung, der Schaum darin reißt faserig auf
        vec2 a = vec2(dot(p, w), dot(p, vec2(-w.y, w.x))) + (w2.rg - .5) * .10;
        float fib = nz(a * vec2(.55, 2.6) - vec2(t * .16, 0.)).b, lane = nz(a * vec2(.05, .55) - vec2(t * .012, 0.)).r;
        float cap = caps(a, t) * smoothstep(.20, .62, fib + .10) + .20 * smoothstep(.56, .74, lane) * smoothstep(.40, .75, fib);
        fo = max(fo, cap * gale * (.35 + .65 * open) * smoothstep(.15, .5, dd) * (1. - .5 * smoothstep(.05, .14, px)) * .80);
      }
      vec3 fl = vec3(.74, .79, .80) * (li * .60 + .03);
      vec3 rgb = c * (1. - F) + re;
      rgb = mix(rgb, fl, fo * .90);
      al = mix(al, 1., fo * .90);
      float ed = smoothstep(.0, .014, dd);
      rgb *= ed;
      al *= ed;
#ifdef OPEN
      vec3 bed = vec3(0.);
      if (deep < .98) bed = seabed(vP, v, dd, s.g, length(sk.xy), mix(sk.z, 1., deep));
      rgb = edge < -.06 ? bed : rgb + (1. - al) * bed; // am Rand schon Wasser: Die Flächen liegen nicht genau übereinander
      // Zieht sich die See zurück, läuft ihr Rand als Schaum aus
      rgb = mix(rgb, vec3(.74, .79, .80) * (li * .60 + .03), smoothstep(.9, .0, rand - edge) * smoothstep(.30, .62, web) * .85 * step(uO.x, .999));
      rgb = haze(mix(fow(rgb, p), rgb, smoothstep(0., 5., off)), vP);
      // In der Ferne geht sie in den Dunst über, bleibt aber einen Hauch dunkler als der Himmel: So steht eine Kimm im Bild
      o = vec4(mix(rgb, dome(normalize(vec3(-v.x, .012, -v.z))) * .84, .92 * (1. - exp(-pow(off / 62., 1.35)))), 1.);
      return;
#endif

      // Markierungen decken den Grund mit ab: hexes() ist linear, also getrennt nach Faktor und Zugabe
      rgb = fow(rgb / max(al, .001), p) * al;
      vec3 hb = hexes(vec3(0.), p);
      float ha = hexes(vec3(1.), p).g - hb.g, on = smoothstep(.0, .02, dd);
      ha = mix(1., ha, on);
      rgb = rgb * ha + hb * on;
      al = 1. - ha * (1. - al);
      o = vec4(haze(rgb / max(al, .001), vP) * al, al);
    }`;
  // Seitenwände des Wassers: wie gegossenes Harz
  const SIDE_VS = `${SWELL}
    layout(location = 0) in vec4 aP;
    uniform vec4 uG;
    out vec3 vP; out float vT; flat out vec3 vN;
    void main() {
      vec2 p = uG.xy + aP.xy * uG.zw;
      float h = texelFetch(tHeight, ivec2(aP.xy), 0).r, lv = skyC.w;
      vT = lv + swell(p, lv - h);
      vP = vec3(p.x, aP.z > .5 ? max(vT, h) : h, p.y);
      vN = aP.w < .5 ? vec3(-1., 0., 0.) : aP.w < 1.5 ? vec3(1., 0., 0.) : aP.w < 2.5 ? vec3(0., 0., -1.) : vec3(0., 0., 1.);
      gl_Position = VP * vec4(vP + vN * .002, 1.);
    }`;
  const SIDE_FS = `${COMMON}
    uniform vec4 uO;
    in vec3 vP; in float vT; flat in vec3 vN; out vec4 o;
    void main() {
      vec3 v = normalize(eye.xyz - vP), r = refract(-v, vN, .74), q = vP;
      // Weg im Block bis zum Grund
      float l = 0., st = .10;
      for (int i = 0; i < 12; i++) {
        q += r * st;
        if (q.y < ground(q.xz) || any(lessThan(q.xz, uX.xy)) || any(greaterThan(q.xz, uX.zw))) break;
        l += st; st *= 1.32;
      }
      float d = vT - vP.y, tr = exp(-l * dot(uK, vec3(.12, .5, .38)));
      vec3 li = sunC.rgb * (.22 + .35 * max(dot(vN, sun.xyz), 0.)) + skyC.rgb;
      vec3 c = mix(SEAS * 1.15, SEAD, 1. - exp(-d * 2.0)) * li * exp(-d * .35);
      float F = .04 + .96 * pow(1. - clamp(dot(v, vN), 0., 1.), 5.);
      vec3 rf = reflect(-v, vN);
      vec3 rgb = c * (1. - tr) + mix(skyC.rgb * .35, sky(rf), smoothstep(-.1, .4, rf.y)) * F;
      float al = 1. - tr * (1. - F);
      // Kante oben: heller Meniskus
      float e = smoothstep(.030, .0, d);
      rgb += (SEAS * 1.6 + .12) * li * e * .55;
      al = mix(al, 1., e * .6);
      al *= smoothstep(.0, .01, vT - vP.y + .012) * (1. - smoothstep(.1, 1.4, uO.y)); // liegt See davor, sieht man die Wand nicht
      vec2 p = clamp(vP.xz, uX.xy + .5, uX.zw - .5);
      o = vec4(haze(fow(rgb / max(al, .001), p), vP) * al, al);
    }`;
  return { SWELL, VS: SEA_VS, FS: SEA_FS, WIDE_VS, SIDE_VS, SIDE_FS };
})();
