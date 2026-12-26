// Boden: Wiese, Acker, Wald, Wüste, Stadt, Fels, Strand, Watt, Straßen, Pfützen, Schnee und Lava, dazu die Schnittkanten des
// Kartenblocks. Reiner Shader-Text; gezeichnet wird in terrain.js. GRID, COAST und COMMON braucht auch das Wasser (sea.js).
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
  const COMMON = `
    uniform sampler2DArray tKind;  // 0: Wald, bebaut, Gebirge, Acker · 1: Strand, Watt, Werksgelände, offene See · 2: Uferabstände, stiller Tümpel
    uniform sampler2DArray tGrain; // Kleinrelief: Steigung x, y · Höhe · Körnung; Bild 1: Gestein mit Klüften
    uniform vec3 uC[20];
    uniform vec4 uF;     // Landschaft: Schneegrenze, Grundschnee, Lava, Dünen
    uniform vec4 uS;     // Wasserstand: nasse Marke, Rest der Pfützen, Andrang 0..1, Richtung -1 | 1
    uniform vec4 uX;     // Block: x0, z0, x1, z1
    uniform vec3 uK;     // Dämpfung im Wasser je Längeneinheit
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
    #define CROP 12
    #define CAP uC[15]
    #define SEAS uC[16]
    #define SEAD uC[17]
    #define ALGA uC[18]
    #define LAWN uC[19]
    vec2 rot(vec2 p) { return vec2(p.x * .8 - p.y * .6, p.x * .6 + p.y * .8); }
    /** Weg des Lichts durch den Wasserblock vom Punkt p zum Auge: bis zur Oberfläche oder zur Schnittkante. */
    float path(vec3 p, vec3 v, float lv) {
      vec3 t = (mix(vec3(uX.x, -9., uX.y), vec3(uX.z, lv, uX.w), step(0., v)) - p) / (v + vec3(1e-5));
      return max(0., min(t.y, min(t.x > 0. ? t.x : 99., t.z > 0. ? t.z : 99.)));
    }
    /** Wie bumped, aber für h = f(v) mit glattem v und bekannter Steigung k = f'(v): ohne Bildpunktstufen. */
    vec3 bent(vec3 p, vec3 n, float v, float k) {
      vec3 a = dFdx(p), b = dFdy(p), r1 = cross(b, n), r2 = cross(n, a);
      float det = dot(a, r1);
      vec3 g = sign(det) * (dFdx(v) * r1 + dFdy(v) * r2) * k;
      float l = length(g), m = abs(det) * 1.2;
      return normalize(abs(det) * n - g * min(1., m / max(l, 1e-9)));
    }
    /** Normale n am Ort p, verbogen durch die Kleinhöhe h (in Welteinheiten). */
    vec3 bumped(vec3 p, vec3 n, float h) {
      vec3 a = dFdx(p), b = dFdy(p), r1 = cross(b, n), r2 = cross(n, a);
      float det = dot(a, r1), hx = dFdx(h), hy = dFdy(h);
      vec3 g = sign(det) * (hx * r1 + hy * r2);
      float l = length(g), m = abs(det) * 1.6;
      return normalize(abs(det) * n - g * min(1., m / max(l, 1e-9)));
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
  const GROUND_FS = `${COMMON}
    uniform sampler2D tSkin;
    in vec3 vP; in vec3 vS; out vec4 o;
    #define GR(q) texture(tGrain, vec3(q, 0.))
    #define CR(q) texture(tGrain, vec3(q, 1.))
    vec2 slope(vec4 g) { return (g.rg - .5) * 2.; }
    /** Fels von allen Seiten aufgetragen: Schichten, Klüfte, grobe Blöcke. b: Verbiegung der Normale. */
    vec3 rock(vec3 p, vec3 n, vec3 dx, vec3 dy, out vec3 b) {
      vec3 w = pow(abs(n), vec3(5.)); w /= w.x + w.y + w.z;
      #define SIDES(k) vec4 a = textureGrad(tGrain, vec3(p.zy * k, 1.), dx.zy * k, dy.zy * k), c = textureGrad(tGrain, vec3(p.xy * k + .37, 1.), dx.xy * k, dy.xy * k), e = textureGrad(tGrain, vec3(p.xz * k, 1.), dx.xz * k, dy.xz * k)
      vec4 m, l;
      { SIDES(.42); m = a * w.x + c * w.z + e * w.y; vec2 f = slope(a) * w.x, g = slope(c) * w.z, h = slope(e) * w.y; b = vec3(g.x + h.x, f.y + g.y, f.x + h.y) * 1.5; }
      { SIDES(1.5); l = a * w.x + c * w.z + e * w.y; vec2 f = slope(a) * w.x, g = slope(c) * w.z, h = slope(e) * w.y; b += vec3(g.x + h.x, f.y + g.y, f.x + h.y) * .8; }
      float s = texture(tNoise, vec2(p.y * 1.3 + m.b * .13, .31), 1.6).r, t = smoothstep(.36, .60, s);
      vec3 c = mix(DARK, ROCK, clamp(m.b * .75 + t * .35 + l.b * .5 - .42, 0., 1.));
      return c * (.55 + .30 * m.a + .22 * l.a);
    }
    void main() {
      float lv = skyC.w, d = lv - vP.y;
      vec3 v = normalize(eye.xyz - vP), dx = dFdx(vP), dy = dFdy(vP);
      vec2 p = vP.xz, uv = mapUV(p);
      // Unter Wasser zittert das Bild des Grundes mit den Wellen
      if (d > 0.) p += (texture(tWave, p * .31 + eye.w * vec2(.021, .017)).rg - .5) * min(d, .5) * .16;
      vec4 sk = texture(tSkin, uv), m = KIND(uv, 0.), s = KIND(uv, 1.);
      sk.xy = mix(sk.xy, vS.xy, smoothstep(0., .12, vS.z));
      sk.w += vS.z * 4.; // Straßen enden am Rand
      float h = vP.y, st = length(sk.xy), rd = sk.w, px = length(abs(dx.xz) + abs(dy.xz));
      vec4 a = nz(p * .043 + .17), b = nz(rot(p) * .17), c = nz(p * .53 + b.rg * .06), e = nz(rot(p) * 1.9);
      float n2 = b.g, n3 = c.g, n4 = e.g, j = n3 - .5, mh = 0., ro = .92, ao = sk.z;
      vec4 gr = GR(p * .83), gs = GR(rot(p) * .31);
      vec2 bp = slope(gr) * .30 + slope(gs) * .30; // Kleinrelief der ebenen Böden
      vec3 n0 = normalize(vec3(-sk.x, 1., -sk.y));

      // ---- Wiese: große, mittlere, kleine Flecken ----
      vec3 al = mix(GRASS, PALE, smoothstep(.30, .74, a.g * .45 + b.r * .35 + n2 * .20));
      al = mix(al, DRY, smoothstep(.56, .80, a.r * .30 + b.r * .30 + n3 * .40) * .60);
      al *= (.66 + .30 * n3 + .40 * gr.b) * (.90 + .20 * n2);
      vec3 turf = al;
      float fv = 0., fk = 0.; // Furchen: Lage und Steigung

      // ---- Äcker um Städte: ganze Schläge mit Hecken, je Schlag eine Frucht oder Weide ----
      if (m.a > .02) {
        vec2 S = vec2(.98, .66), f = vec2(p.x * .94 + p.y * .34, p.y * .94 - p.x * .34) / S;
        float sh = .5 * mod(floor(f.y), 2.);
        f.x += sh;
        vec2 id = floor(f), q = fract(f), k0 = (id + .5 - vec2(sh, 0.)) * S;
        float r = h21(id);
        // Gehört die Mitte des Schlags zum Ackerland?
        if (KIND(mapUV(vec2(k0.x * .94 - k0.y * .34, k0.x * .34 + k0.y * .94)), 0.).a > .52 && r < .80) {
          float w = h21(id + 1.7) > .45 ? q.y * S.y : q.x * S.x, k = 13. + 8. * h21(id + 7.);
          vec3 cr = r < .20 ? uC[CROP] : r < .42 ? uC[CROP + 1] : r < .54 ? uC[CROP + 2] : al * 1.12;
          float fu = sin(w * k * 6.283) * .5 + .5, fd = (1. - smoothstep(.25, .6, px * k)) * step(r, .54);
          float ed = min(min(q.x, 1. - q.x) * S.x, min(q.y, 1. - q.y) * S.y) + j * .025;
          cr *= (.82 + .20 * mix(.5, fu, fd)) * (.52 + .34 * n3 + .56 * gr.b) * (.88 + .24 * h21(id + 3.)) * (.92 + .16 * b.r);
          float he = smoothstep(.052, .010, ed + (n4 - .5) * .03) * step(r, .60) * (.55 + .45 * smoothstep(.3, .6, b.g));
          cr = mix(cr, FLOOR * (.9 + 1.2 * n4), he * .8);
          float in_ = smoothstep(.0, .012, ed) * smoothstep(.30, .55, m.a + .2);
          mh = mix(mh, he * .014, in_);
          fv = w * k; fk = cos(fv * 6.283) * .030 * fd * in_ * smoothstep(.0, .03, ed - px * 2.);
          al = mix(al, cr, in_ * .94);
        }
      }

      // ---- Waldboden ----
      float fo = smoothstep(.34, .60, m.r + j * .5);
      if (fo > 0.) {
        // unter den Bäumen Laub und Nadeln, auf der Lichtung im Süden des Felds dunkles Gras
        vec2 q; hexAt(p + (b.rg - .5) * .5, q);
        float cl = (1. - smoothstep(.48, .80, abs(q.x))) * smoothstep(-.34, .0, q.y) * (1. - smoothstep(.56, .98, q.y));
        vec3 k = mix(FLOOR * (.45 + .5 * n4 + .6 * gr.b) * (.8 + .5 * b.r), turf * (.56 + .2 * n4), cl * .72);
        al = mix(al, k, fo * .92);
      }
      // ---- Wüste: Dünenkämme, ausgetrocknete Wasserläufe ----
      if (uF.w > 0.) {
        float op = (1. - fo) * (1. - smoothstep(.2, .5, m.g)) * (1. - smoothstep(.3, .6, m.a)) * (1. - smoothstep(.2, .5, m.b));
        float wd = abs(a.g * .85 + b.r * .15 - .5), wa = smoothstep(.040, .012, wd) * op * .55 * smoothstep(.45, .60, nz(p * .017 + .3).r);
        al *= 1. + .16 * op * clamp(dot(sk.xy, vec2(-.9, -.4)) * 3., -1., 1.);
        al = mix(al, mix(MUD, DRY, .5) * (.62 + .5 * CR(p * .75).a) * (.8 + .3 * gr.b), wa);
      }

      // ---- Stadt: Höfe, Pflaster, Gärten · Werke: Betonplatten ----
      float tw = smoothstep(.44, .60, m.g + j * .30) * smoothstep(.27, .33, h);
      if (tw > 0.) {
        float wk = smoothstep(.40, .60, s.b), cb = CR(p * 1.9).a, cf = 1. - smoothstep(.012, .035, px);
        vec3 t = TOWN * (.66 + .22 * n2 + .36 * gr.b) * (1. - .22 * (1. - cb) * cf);
        float ga = smoothstep(.54, .60, b.r * .6 + a.g * .4 + j * .16) * (1. - wk);
        t = mix(t, mix(LAWN, turf, .4) * (.62 + .3 * n3 + .4 * gr.b), ga * .9);
        vec2 q = abs(fract(p * vec2(2.9, 3.4)) - .5);
        float jo = smoothstep(.5 - .012 - px * 1.2, .5, max(q.x, q.y)) * (1. - smoothstep(.02, .05, px));
        vec3 k = TOWN * (.72 + .18 * n2 + .22 * gr.b) * (.93 + .14 * h21(floor(p * vec2(2.9, 3.4)))) * (1. - .35 * jo);
        k *= 1. - .26 * smoothstep(.60, .78, b.r * .5 + n3 * .5); // Ölflecken
        t = mix(t, k, wk);
        mh = mix(mh, mix(cb * .010 * (1. - ga), -jo * .008, wk), tw);
        bp *= 1. - .6 * tw;
        al = mix(al, t, tw * .95);
      }

      // ---- Fels an steilen Stellen und im Gebirge ----
      float rk = smoothstep(mix(.70, .34, m.b), mix(1.05, .74, m.b), st + j * .45);
      rk *= smoothstep(-.85, -.25, h);
      if (rk > .004) {
        vec3 rb, r = rock(vP, n0, dx, dy, rb);
        // Bauplätze am Wasser haben Ufermauern aus Quadern
        float ma = smoothstep(.45, .6, m.g) * step(m.b, .5) * smoothstep(-.35, -.2, h);
        if (ma > 0.) {
          vec2 q = vec2(abs(n0.x) > abs(n0.z) ? p.y : p.x, h) * vec2(5.6, 13.);
          q.x += .5 * mod(floor(q.y), 2.);
          vec2 e2 = min(fract(q), 1. - fract(q)) / vec2(5.6, 13.);
          float jo = mix(1., smoothstep(.002, .010 + px, min(e2.x, e2.y)), 1. - smoothstep(.012, .04, px));
          vec3 w = mix(TOWN, ROCK, .45) * (.70 + .16 * h21(floor(q)) + .30 * gr.b) * mix(.66, 1., jo);
          r = mix(r, w, ma);
          rb *= 1. - .7 * ma;
          mh = mix(mh, jo * .005, ma * rk);
        }
        // Gezeitenzone: Tang bis zur Hochwasserlinie, darüber ein heller Salzrand
        float z = smoothstep(.27, .17, h + j * .06) * (1. - m.b);
        r = mix(r, mix(DARK * .7, ALGA, .55) * (.35 + 1.1 * gr.b), z * .72);
        r += ROCK * .22 * smoothstep(.045, .0, abs(h - .275 - j * .05)) * (1. - m.b);
        r = mix(r, turf * 1.05, .75 * smoothstep(.80, .45, st) * smoothstep(.46, .60, n3) * (1. - ma)); // Bewuchs auf Absätzen
        al = mix(al, r, rk);
        mh *= 1. - rk * (1. - ma);
        n0 = normalize(n0 - rb * .55 * rk);
        bp *= 1. - rk;
      }
      // Geröll auf dem Absatz am Berg
      float scr = smoothstep(.45, .8, m.b + j * .35) * (1. - rk);
      if (scr > 0.) {
        float cs = CR(p * 2.3).a * .55 + CR(rot(p) * 1.1).a * .45;
        al = mix(al, mix(ROCK, DRY, .35) * (.50 + .8 * gr.b) * (.78 + .30 * cs), scr * mix(.38, .82, smoothstep(.36, .60, n3 * .7 + n4 * .3)));
      }

      // ---- Ufer: Sand am Strand, Schlick im Watt, Grund im Meer ----
      float be = smoothstep(-.18, -.36, h), low = smoothstep(.30, .20, h + j * .08);
      float du = smoothstep(.17, .34, h) * (1. - low); // zum Land hin wächst Dünengras hinein
      float sa = max(smoothstep(.36, .56, s.r + j * .34 + (n4 - .5) * .28 - du * .34), low) * (1. - rk * smoothstep(-.35, .0, h));
      float dg = smoothstep(.02, .30, s.r) * smoothstep(1., .55, sa) * smoothstep(.20, .30, h) * (1. - rk);
      al = mix(al, mix(DRY, SAND, .35) * (.55 + .8 * gr.b) * (.8 + .4 * n4), dg * .75);
      vec3 sd = SAND * (.80 + .14 * n2 + .22 * gr.b) * (1. - .10 * smoothstep(.55, .75, b.r));
      float mu = smoothstep(.36, .60, s.g + j * .4) * smoothstep(.16, .05, h);
      vec3 mc = MUD * (.80 + .22 * n2 + .22 * gr.b);
      mc = mix(mc, SAND * .62, smoothstep(.50, .75, b.r * .6 + n3 * .4) * .55); // sandige Rücken
      mc = mix(mc, ALGA * (.6 + .6 * n4), smoothstep(.58, .72, a.g * .5 + n3 * .5) * .55); // Grünalgen
      float ms = smoothstep(.60, .68, nz(p * .11 + 3.7).g) * smoothstep(.35, .7, c.b + n4 * .3); // Muschelbänke
      ms *= 1. - .75 * smoothstep(.012, .04, px);
      mc = mix(mc, DARK * (.35 + .7 * n4), ms * .8);
      sd = mix(sd, mc, mu);
      vec3 bd = mix(BED, SILT, smoothstep(-.42, -1.0, h)) * (.74 + .52 * n2);
      bd = mix(bd, SILT * vec3(.50, .72, .46), smoothstep(.55, .70, b.r * .6 + n3 * .4) * .80 * smoothstep(-.9, -.4, h)); // Seegras
      sd = mix(sd, bd, be);
      al = mix(al, sd, sa);
      mh *= 1. - sa;
      bp *= 1. - mix(.55, .80, mu) * sa * (1. - ms * mu);

      // Rippeln im Watt und am Strand
      float hw = smoothstep(.10, .30, s.r) * smoothstep(.12, .26, h);
      sa = max(sa * (1. - .55 * hw * smoothstep(.52, .60, n4 * .6 + c.b * .4)), be); // Grasbüschel im Sand
      float rp = dot(p, vec2(1.9, 6.1)) + (b.r - .5) * 9. + n2 * 2.4, rf = (1. - smoothstep(.20, .50, fwidth(rp))) * sa * (1. - be);
      float ra = sin(rp * 6.283) * .5 + .5, ri = rf * mix(.13, 1., mu) * smoothstep(.28, .50, c.r + .1);
      float rk2 = cos(rp * 6.283) * mix(.026, .013, mu) * ri; // Steigung der Rippeln
      al *= 1. - .10 * ri * (1. - ra);

      // ---- Straßen ----
      float ww = mix(.105, .130, max(tw, mu)), rw = smoothstep(ww + .030, ww - .015, rd + j * .05);
      if (rw > 0.) {
        float dam = max(mu, smoothstep(.45, .65, s.r)), cb = CR(p * 1.6).a, ru = smoothstep(.030, .0, abs(rd - .052));
        vec3 r = ROAD * (.68 + .22 * n2 + .40 * gr.b) * (1. - .22 * ru * (1. - tw));
        vec3 q = mix(TOWN, ROCK, .5) * (.60 + .5 * gr.b) * (.62 + .38 * cb);
        float pv = max(dam, tw * .8);
        r = mix(r, q, pv);
        al = mix(al, r, rw);
        fk *= 1. - rw;
        rk2 *= 1. - rw;
        mh = mix(mh, mix(-ru * .008, cb * .014, pv), rw);
        bp *= 1. - .5 * rw;
      }
      al *= 1. - .25 * smoothstep(ww + .10, ww + .01, rd) * (1. - rw) * (1. - mu) * step(rd, .4);

      // ---- Nässe: folgt dem Wasserstand und trocknet langsam ----
      al *= 1. - .26 * sa * (1. - mu) * smoothstep(.16, .0, h - lv + (n2 - .5) * .06) * smoothstep(-.02, .0, h - lv); // feuchter Sand
      float wl = uS.x + (n2 - .5) * .035, wet = smoothstep(wl + .028, wl - .012, h) * max(sa, rk);
      wet = max(wet, mu * .8);
      float rain = gndC.w * (1. - smoothstep(.0, .02, d));
      al *= mix(1., mix(.55, .70, mu), wet) * (1. - .30 * rain * (1. - wet));
      ro = mix(ro, .40, wet);
      ro = mix(ro, .45, rain * (.4 + .6 * max(rw, tw)));
      // Tang und Schaumreste an der letzten Hochwasserlinie
      float rim = smoothstep(.016, .0, abs(h - wl + .010 + (n3 - .5) * .035)) * sa * (1. - rk) * smoothstep(.015, .05, h - lv);
      al = mix(al, vec3(.60, .58, .52), rim * smoothstep(.50, .75, e.b) * .55);
      al = mix(al, DARK * .5, smoothstep(.012, .0, abs(h - .172 + j * .05)) * smoothstep(.42, .6, n4) * smoothstep(.5, .8, s.r) * step(lv, h) * .7);

      // ---- Pfützen, die nach dem Ablaufen stehen bleiben ----
      float hol = smoothstep(.995, .93, sk.z) * .10; // in Mulden eher
      float pu = mu * (1. - rw) * smoothstep(.56 - .05 * uS.y, .585, 1. - (c.r * .55 + b.r * .45) + hol - .030 * ra * rf) * step(lv, h) * smoothstep(.50, .22, st) * (1. - ms);
      pu = max(pu, rain * smoothstep(.60, .68, n2 * .6 + c.r * .4) * (1. - smoothstep(.12, .3, st)) * (.25 + .75 * max(rw, tw)));
      float film = mu * wet * (1. - pu) * (1. - rw) * step(lv, h) * smoothstep(.75, .25, ra) * rf * smoothstep(.36, .56, 1. - c.r + .06 * uS.y);
      mh *= 1. - pu;
      bp *= 1. - .9 * pu;
      rk2 *= 1. - pu;
      al = mix(al, al * mix(.30, .55, smoothstep(.4, 1., pu)) + SEAS * .04, pu);
      ro = mix(ro, .09, pu);

      // ---- Schnee: Gipfel, Arktis, Wetter ----
      float up = n0.y, sn = smoothstep(uF.x - .10, uF.x + .16, h + (n3 - .5) * .42 + (a.r - .5) * .1) * smoothstep(.40, .62, up + j * .22) * (1. - .85 * uF.y * rw) * (1. - .55 * uF.y * tw);
      sn = max(sn, uF.y * smoothstep(.52, .74, up + j * .3) * smoothstep(.24, .36, h + j * .06) * (1. - .85 * rw) * (1. - .55 * tw));
      sn = max(sn, wea.x * smoothstep(.45, .85, up) * smoothstep(.24, .58, n3 + up * .32) * smoothstep(-.02, .06, h - lv) * (1. - .5 * rw) * (1. - .62 * sa * (1. - .6 * smoothstep(.45, .65, n2 * .5 + b.r * .5))));
      float dr = b.g * .5 + n2 * .3 + gs.b * .5; // Verwehungen
      sn *= 1. - uF.y * .75 * smoothstep(.60, .74, a.g * .45 + n3 * .35 + (1. - dr) * .30) * (1. - smoothstep(.5, .9, wea.x));
      vec3 sw = CAP * mix(vec3(.50, .58, .70), vec3(.74, .75, .76), smoothstep(.35, .85, dr)) * (.90 + .16 * gr.b) * mix(.86, 1., ao);
      al = mix(al, sw, sn);
      ro = mix(ro, .62, sn);
      mh *= 1. - sn;
      fk *= 1. - .8 * sn;
      rk2 *= 1. - .8 * sn;
      bp *= 1. - .45 * sn;
      al = mix(al, vec3(.40, .27, .14), wea.y * .42 * up * (1. - sn));

      vec3 n = n0;
#if TIER > 0
      n = bumped(vP, normalize(n0 - vec3(bp.x, 0., bp.y)), mh);
      n = bent(vP, bent(vP, n, rp, rk2), fv, fk);
#endif

      // ---- Unter Wasser: Farbe schluckt der Weg durchs Wasser, darüber tanzt das Lichtnetz ----
      float sub = smoothstep(.0, .012, d);
      if (d > 0.) {
        float k1 = nz(p * .46 + eye.w * vec2(.013, .007)).b, k2 = nz(rot(p) * .55 - eye.w * vec2(.009, .012)).b;
        float ca = pow(min(k1, k2) * 1.55, 4.) * exp(-d * 1.9) * smoothstep(.0, .12, d);
        al *= 1. + ca * 1.5 * (1. - .7 * sunC.w);
        al *= exp(-(path(vP, v, lv) + d * .8) * uK);
        ro = 1.;
      }
      vec3 glow = vec3(0.);
      if (uF.z > 0. && h > .2) {
        // Risse in der Kruste: meist nur dunkle Glut, an wenigen Stellen fließt es hell
        float cr = CR(p * .50 + (b.rg - .5) * .12).a, hot = a.r * .55 + b.r * .25 + n3 * .20;
        float ma = max(smoothstep(.55, .72, hot) * smoothstep(.35, .7, m.b), smoothstep(.70, .80, hot) * .8) * (1. - tw) * (1. - fo) * (1. - rw) * (1. - smoothstep(.1, .3, m.a));
        float be2 = .72 + .28 * sin(eye.w * .9 + n2 * 9.), la = smoothstep(.42, .04, cr) * smoothstep(.35, .9, ma), ember = smoothstep(.85, .2, cr) * ma;
        al *= 1. - .6 * ember;
        glow = (vec3(1., .15, .02) * ember * .16 + mix(vec3(1., .16, .015), vec3(1., .46, .10), smoothstep(.5, 1., la)) * la * 1.7) * be2 * uF.z;
      }
      vec3 col = lit(al, n, vP, ro, 0., ao) + glow;
      // Himmel in Pfützen und auf nassem Schlick
      float nv = max(v.y, .05);
      vec2 zi = (texture(tWave, p * .42 + eye.w * .012).rg - .5) * (.10 + .10 * length(wind.xy));
      vec3 rf3 = reflect(-v, normalize(vec3(-sk.x * .3 + zi.x, 1., -sk.y * .3 + zi.y)));
      vec3 sp = sky(rf3);
      float wo = smoothstep(.42, .70, textureLod(tNoise, rf3.xz / (rf3.y + .4) * .16 + p * .012, 2.).r);
      sp = mix(sp * vec3(.72, .86, 1.), vec3(dot(sp, vec3(.40))) * 1.35, wo * (1. - .6 * sunC.w));
      col += sp * (pu * (.17 + .8 * pow(1. - nv, 4.)) + wet * mu * .05 + film * .13) * (1. - sub);
      float gz = pow(max(dot(normalize(v + sun.xyz), normalize(vec3(zi.x * 1.6, 1., zi.y * 1.6))), 0.), 400.);
      col += sunC.rgb * gz * pu * .5 * shadow(vP, vec3(0., 1., 0.)) * (1. - sub);
      // Fensterlicht auf dem Pflaster
      col += vec3(1., .55, .22) * .16 * tw * sunC.w * smoothstep(.35, .75, b.g) * (1. - sub);
      col = mix(hexes(col, vP.xz), col, sub);
      o = vec4(haze(fow(col, vP.xz), vP), 1.);
    }`;
  // Schatten und Tiefendurchlauf
  const CAST_FS = `out vec4 o; void main() { o = vec4(1.); }`;

  // Schnittkanten: Erdschichten und Gestein. Das Licht des Kartenzimmers fällt von vorn darauf.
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
  const CUT_FS = `${COMMON}${ROOM}
    uniform vec3 uE[4]; // Mutterboden, Erde, Lehm, Fels
    in vec3 vP; in float vT; flat in vec3 vN; out vec4 o;
    void main() {
      vec2 q = vec2(abs(vN.x) > .5 ? vP.z : vP.x, vP.y);
      vec4 a = nz(q * vec2(.11, .5)), b = nz(q * vec2(.6, .9)), c = nz(q * 1.9), g = nz(q * vec2(.05, .02) + .5);
      float t = vT - vP.y, land = smoothstep(.18, .30, vT), w = (g.r - .5) * .34 + (a.r - .5) * .14, k = w - vP.y, mh;
      // Mutterboden mit Wurzeln, darunter Erde
      vec3 al = uE[1] * (.70 + .55 * b.g) * (.85 + .3 * c.g);
      al = mix(al, uE[0] * (.65 + .7 * c.g), smoothstep(.095, .055, t + (b.g - .5) * .07) * land);
      al = mix(SAND * .82 * (.8 + .3 * c.g), al, max(land, smoothstep(.06, .11, t + (b.g - .5) * .06)));
      mh = b.g * .02 + c.g * .012;
      // Lehm, Kiesband, Mergel
      al = mix(al, uE[2] * (.74 + .45 * b.g) * (.9 + .2 * sin((k + b.r * .05) * 90.)), smoothstep(.10, .15, k));
      float px = length(fwidth(q)), kb = smoothstep(.36, .39, k) * smoothstep(.52, .48, k), pe = mix(smoothstep(.75, .20, c.b), .45, smoothstep(.006, .022, px));
      al = mix(al, mix(uE[2] * .45, uE[3] * 1.35, pe) * (.75 + .5 * b.g), kb);
      mh = mix(mh, pe * .006, kb);
      // Fels in gebrochenen Bänken
      float rk = smoothstep(.66, .72, k + (b.r - .5) * .16), y = k * 5.2 + (a.g - .5) * .9, f = fract(y), id = floor(y);
      float aa = px * 5., jo = smoothstep(.10 + aa, .0, min(f, 1. - f)), cr = smoothstep(.035 + px * .6, .0, abs(fract(q.x * (.55 + .3 * h11(id)) + h11(id + 5.) + (b.g - .5) * .12) - .5));
      vec3 r = uE[3] * (.62 + .55 * h11(id + 2.)) * (.70 + .55 * b.g) * (1. - .62 * max(jo, cr * .8)) * (1. + .22 * smoothstep(.62, .92, f)); // Oberkanten fangen Licht
      r = mix(r, uE[2] * .8, .35 * smoothstep(.6, .8, h11(id + 9.)));
      al = mix(al, r, rk);
      mh = mix(mh, b.g * .035, rk);
      al = mix(al, uE[1] * .62, smoothstep(.028, .0, abs(k - .69 + (b.r - .5) * .16))); // Fuge zwischen Lehm und Fels
      vec3 n = vN;
#if TIER > 0
      n = bumped(vP, vN, mh);
#endif
      vec3 v = normalize(eye.xyz - vP);
      float dep = smoothstep(${BASE.toFixed(2)}, ${(BASE + 1.2).toFixed(2)}, vP.y), under = smoothstep(.0, .05, skyC.w - vP.y) * step(vT, skyC.w);
      vec3 col = al * room(n) * mix(.42, 1., dep);
      col += pow(max(dot(n, normalize(v + vec3(.35, .55, .76))), 0.), 24.) * .05 * sunC.rgb * rk;
      vec2 p = clamp(vP.xz, uX.xy + .5, uX.zw - .5);
      o = vec4(fow(col, p), 1.);
    }`;
  return { BASE, GRID, COAST, COMMON, ROOM, VS: GROUND_VS, FS: GROUND_FS, CAST_FS, CUT_VS, CUT_FS };
})();
