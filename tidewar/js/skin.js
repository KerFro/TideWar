// Oberfläche der Modelle: Lack, Metall, Glas, Holz, Ziegel … samt gebrochenen Kanten, Abrieb, Staub, Nässe und Schnee.
// Reiner Shader-Text für das Programm "mesh" in gl.js. Die Nummern der Werkstoffe stehen in shape.js (Shape.MAT).
//
// Kanten: shape.js gibt jedem Dreieck mit, wie stark es an seinen drei Kanten abknickt (aE) und wie weit jede Ecke von der
// Kante gegenüber entfernt ist (aH). Daraus rundet der Shader jede harte Kante und weiß, wo Lack abplatzt und Schmutz sitzt.
const Skin = (() => {
  const VS = `
    layout(location = 0) in vec3 aP; layout(location = 1) in vec4 aN; layout(location = 2) in vec4 aC;
    layout(location = 3) in vec4 iA; layout(location = 4) in vec4 iB; layout(location = 5) in vec4 iC;
    layout(location = 6) in vec4 iT; layout(location = 7) in vec4 iF;
    layout(location = 8) in vec4 aE; layout(location = 9) in float aH;
    invariant gl_Position;
    out vec3 vP, vN, vL, vD, vB; out vec4 vC; flat out vec4 vT, vF; flat out int vM; flat out vec3 vE; flat out mat3 vR;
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
      float s = length(vec3(iA.x, iB.x, iC.x));
      int v = gl_VertexID % 3;
      vB = vec3(v == 0 ? 1. : 0., v == 1 ? 1. : 0., v == 2 ? 1. : 0.);
      vD = vB * aH * s;
      vE = aE.xyz;
      vR = mat3(iA.xyz, iB.xyz, iC.xyz) / s; // Zeilen: transponiert von Modell nach Welt
      gl_Position = VP * vec4(vP, 1.);
    }`;
  const IN = `in vec3 vP, vN, vL, vD, vB; in vec4 vC; flat in vec4 vT, vF; flat in int vM; flat in vec3 vE; flat in mat3 vR; out vec4 o;`;
  /** Nur Tiefe: Auflösen beim Auftauchen und Verschwinden. */
  const CUT = `${IN}
      void main() { if (vF.y < 1. && nz(vL.xy * .9 + vL.z * .7).g + .02 > vF.y) discard; o = vec4(1.); }`;
  const FS = `${IN}
#if TIER > 0
      /** Bricht die Kanten: neigt die Normale zur Nachbarfläche hin. e: Nähe einer Außenkante schmal, einer Kehle, einer Außenkante breit. */
      vec3 bevel(vec3 n, float px, out vec3 e) {
        e = vec3(0.);
        vec3 dx = dFdx(vP), dy = dFdy(vP), r1 = cross(dy, n), r2 = cross(n, dx), gx = dFdx(vD), gy = dFdy(vD), a = n;
        float k = clamp(.030 / px, 0., 1.), s = -sign(dot(dx, r1));
        for (int i = 0; i < 3; i++) {
          // Ein Dreieck kennt nur seine eigenen Kanten: An schmalen Leisten bräche der Streifen an der Diagonale ab und gäbe Sägezähne.
          // Er bleibt dort schmal (ein Fünftel der Dreieckshöhe H) und verschwindet ganz, bevor die Leiste nur noch aus Kante besteht
          float t = vE[i], H = abs(vD[i] / (vB[i] + 1e-6)), w = max(min(.010, .2 * H), px * 1.25), f = clamp(1. - vD[i] / w, 0., 1.) * smoothstep(2., 5., H / w);
          if (t > 0.) {
            e.z += max(0., 1. - vD[i] / max(min(.024, .2 * H), px)) * smoothstep(.10, .45, t) * smoothstep(.012, .045, H) * smoothstep(3., 8., H / px);
            if (f <= 0.) continue;
            vec3 g = s * (gx[i] * r1 + gy[i] * r2);
            a += normalize(g + 1e-12) * f * min(t / sqrt(max(1. - t * t, .05)), 1.6) * k;
            e.x = max(e.x, f * smoothstep(.12, .5, t));
          } else if (t < 0.) e.y = max(e.y, max(0., 1. - vD[i] / max(min(.018, .25 * H), px * 1.25)) * smoothstep(-.12, -.5, t) * smoothstep(2., 5., H / px));
        }
        return normalize(a);
      }
      /** Neigt die Normale nach einem Höhenfeld h (Weltmaß), das nur im Bild bekannt ist: Tropfen, Abplatzer, Schneerand. */
      vec3 bump(vec3 n, float h) {
        vec3 dx = dFdx(vP), dy = dFdy(vP), a = cross(dy, n), b = cross(n, dx);
        float d = dot(dx, a);
        return normalize(abs(d) * n - sign(d) * (dFdx(h) * a + dFdy(h) * b) + 1e-12);
      }
#endif
      void main() {
        if (vF.y < 1. && nz(vL.xy * .9 + vL.z * .7).g + .02 > vF.y) discard;
        float sd = gl_FrontFacing ? 1. : -1.;
        vec3 n = normalize(vN) * sd, c = vC.rgb * vC.rgb, e = vec3(0.), tr = vec3(0.);
        float ro = .82, me = 0., ao = clamp(vC.a, 0., 1.), cc = 0.;
        bool own = vM == 1 || vM == 22 || vM == 23; // Seitenfarbe: Lack, Dachziegel, Tuch
        if (own) c = vT.rgb * mix(.46, 1.14, vC.r);
        // Werkstoff: Schicht, Maßstab, wie viel Farbe und Relief davon ankommt, wie leicht Lack abplatzt, wie schmutzig es wird,
        // wie tief Nässe einzieht
        int L = M_PAINT;
        float sc = 1.3, ck = 1.1, nk = .6, chip = 0., grime = 1., soak = .34;
        if (vM == 1) { ro = .46; cc = .14; chip = 1.; soak = .16; }
        else if (vM == 0) { ro = .68; chip = .4; soak = .2; }
        else if (vM == 2) { ro = .38; me = .85; L = M_STEEL; sc = 1.4; ck = .9; nk = .6; chip = .5; grime = .8; soak = .12; }
        else if (vM == 3) { ro = .86; L = M_TREAD; sc = 2.4; ck = .6; nk = .7; }
        else if (vM == 4) { ro = .05; me = .4; c = c * .10 + vec3(.05, .06, .065); cc = 1.; ck = nk = 0.; grime = .25; }
        else if (vM == 5) {
          // Nachts leuchtet die Lampe, bei Tag ist sie ein Glas mit Spiegel dahinter
          float on = smoothstep(.25, .8, sunC.w);
          e = c * 5. * on * (.8 + .2 * h11(floor(vF.z * 97.) + 1.)); c *= .6; ro = .08; cc = 1. - .7 * on; ck = nk = 0.; grime = .25;
        }
        else if (vM == 6) { e = c * (3. + 2. * vF.w); ck = nk = 0.; grime = 0.; }
        else if (vM == 7) { ro = .9; tr = c * .5; c *= .82 + .36 * nz(vP.xz * .21).r; ck = nk = 0.; grime = 0.; }
        else if (vM == 8) { c = mix(vT.rgb * mix(.6, 1.2, vC.r), vec3(.72), vC.g); ro = .85; tr = c * .5; L = M_CANVAS; sc = 8.; ck = .25; nk = .3; grime = .2; }
        else if (vM == 9) { c = mix(c, vec3(.75), .25); ro = .22; cc = .6; ck = .6; }
        else if (vM == 10) { ro = .92; L = M_CANVAS; sc = 8.; nk = .6; ck = .7; tr = c * .12; }
        else if (vM == 11) { ro = .78; L = M_WOOD; sc = 2.2; nk = 1.; ck = 1.; }
        else if (vM == 12) { ro = .9; L = M_BRICK; sc = 2.6; nk = 1.; ck = 1.; }
        else if (vM == 13) { ro = .72; L = M_ROOF; sc = 2.6; nk = 1.1; ck = 1.; }
        else if (vM == 14) { ro = .93; L = M_PLASTER; sc = 1.4; nk = 1.; ck = 1.; }
        else if (vM == 15) { ro = .88; L = M_CONCRETE; sc = 1.4; nk = 1.; ck = 1.; }
        else if (vM == 16) { ro = .88; L = M_STONE; sc = 1.8; nk = 1.; ck = 1.; }
        else if (vM == 17) { ro = .84; me = .15; L = M_RUST; sc = 1.4; ck = 1.; nk = 1.; }
        else if (vM == 18) { ro = .5; me = .35; L = M_CORRUGATED; sc = 2.2; nk = 1.1; ck = 1.; soak = .15; }
        else if (vM == 19) { ro = .95; L = M_BARK; sc = 2.6; nk = 1.; ck = 1.; }
        else if (vM == 20) { ro = .22; me = 1.; L = M_STEEL; ck = .5; nk = .35; grime = .5; soak = .05; }
        else if (vM == 21) { ro = .96; L = M_THATCH; sc = 1.8; nk = 1.; ck = 1.; }
        else if (vM == 22) { ro = .66; L = M_ROOF; sc = 2.6; nk = 1.1; ck = 1.; }
        else if (vM == 23) { ro = .9; L = M_CANVAS; sc = 8.; nk = .6; ck = .7; tr = c * .3; }
        else if (vM == 24) {
          // Fensterscheibe: Rot Helligkeit, Grün Anteil, Blau Zufall. Die Lichter gehen in der Dämmerung nach und nach an, in jedem Haus andere
          float z = h11(vC.b * 231. + floor(vF.z * 97.));
          e = mix(vec3(1., .36, .10), vec3(1., .62, .30), z) * vC.r * 3.4 * step(z, vC.g) * smoothstep(z * .4 + .1, z * .4 + .3, sunC.w);
          c = vec3(.05, .06, .066) * (.6 + .8 * z); me = .4; ro = .05; cc = 1.; ck = nk = 0.; grime = .25;
        }
        else if (vM == 25) { ro = .9; L = M_COBBLE; sc = 2.6; nk = 1.; ck = 1.; }
        float top = smoothstep(.45, .85, n.y);
#if TIER > 0
        // gh: Höhe über Boden oder Wasser · sea: steht im Wasser · los: Ohne Karte (Einheitenbilder, Werkstattseiten) bleibt unten alles sauber
        float px = max(length(dFdx(vP)), length(dFdy(vP))), nah = smoothstep(.010, .0025, px), bed = ground(vP.xz), sea = smoothstep(.0, .03, skyC.w - bed),
          gh = vP.y - max(bed, skyC.w), los = skyC.w < -5. || (bed == 0. && skyC.w == 0.) ? 0. : 1.;
        vec3 ed, nb = bevel(n, px, ed), fa = normalize(cross(dFdx(vL), dFdy(vL)) + 1e-9);
        // Auf jeder Fläche liegt das Bild mit der Oberkante nach oben: Reihen laufen waagerecht. Die Himmelsrichtung rastet auf
        // Achtelkreise ein, damit es auf runden Körpern nicht an jeder Kante neu beginnt; Lack und Blech rasten auch in der
        // Neigung ein, sonst hätten gewölbte Rümpfe an jedem Dreieck eine Naht
        bool pl = L == M_PAINT || L == M_STEEL, flat_ = abs(fa.y) > (pl ? .76 : .97);
        float az = floor(atan(fa.z, fa.x) * 1.2732395 + .47) * .7853982;
        vec3 T = flat_ ? vec3(1., 0., 0.) : vec3(sin(az), 0., -cos(az)), B = pl ? (flat_ ? vec3(0., 0., 1.) : vec3(0., 1., 0.)) : normalize(cross(fa, T));
        if (B.y < 0.) { B = -B; T = -T; }
        vec2 uv = vec2(dot(vL, T), dot(vL, B));
        float up = max(n.y, 0.), wall = 1. - smoothstep(.3, .8, abs(fa.y)), seed = vF.z * .37,
          fine = nz(uv * 2.3 + seed).g, grit = nz(uv * 5.3 - seed).g, big = nz(vL.xz * .43 + vL.y * .37 + seed).r;
        if (ck + nk > 0.) {
          if (vM == 3) nk *= 1. - abs(fa.z), ck *= 1. - .6 * abs(fa.z); // Reifen haben nur auf der Lauffläche Profil
          if (pl && flat_) ck *= .4; // Läufer gibt es nur an Wänden
          Mat m = mat(L, uv * sc + seed);
          c *= max(vec3(0.), mix(vec3(1.), own && vM > 21 ? vec3(dot(m.c, vec3(.33))) : m.c, ck));
          ro = clamp(mix(ro, m.ro, L == M_PAINT ? .35 : .6), .04, 1.);
          ao *= mix(1., m.ao, min(nk, 1.));
          nb = normalize(nb - (T * m.n.x + B * m.n.y) * nk * vR * sd);
        } else if (cc > .9) {
          // Scheiben sind nie ganz eben, und in ihnen steht der Himmel, auch bei steilem Blick
          nb = normalize(nb + (vec3(fine, big, grit) - .5) * .06);
          e += env(reflect(normalize(vP - eye.xyz), nb), .03) * vec3(.15, .17, .19) * ao;
        }
        if (pl || vM == 9) {
          // Jede ebene Tafel hat ihren eigenen Ton, dazu wolkige Filter, warm und kühl. Oben bleicht die Sonne, unten bleibt es satt
          float fl = smoothstep(3., .5, length(fwidth(vN)) / max(px, 1e-5)), id = sin(dot(fa, vL) * 43. + dot(fa, vec3(7., 5., 11.)) + seed * 9.);
          c *= (1. + .06 * id * fl) * mix(vec3(1.), mix(vec3(.90, .975, 1.05), vec3(1.08, 1.01, .93), smoothstep(.25, .75, big)), own ? .5 : 1.);
          c = mix(c, vec3(dot(c, vec3(.3, .55, .15))) * vec3(1.06, 1.02, .94), nah * .05) * (.96 + .12 * up * up);
          // Läufer: Wo etwas vorsteht (die Verschattung sagt es), zieht der Regen den Staub in Bahnen die Wand hinab
          float st = nz(vec2(uv.x * 2.9, uv.y * .36) + seed).g;
          c *= 1. - wall * (.04 + .22 * smoothstep(.92, .60, ao)) * smoothstep(.60, .84, st);
        }
        // Waschung: dünne dunkle Farbe sammelt sich in Kehlen und Winkeln
        float wa = grime * clamp(.9 * smoothstep(.85, .25, ao) + .85 * ed.y * (.4 + fine), 0., 1.);
        c = mix(c, c * (own ? vec3(.36, .33, .32) : vec3(.36, .30, .25)), wa * .85);
        float hi = min(ed.z, 1.6) * (.5 + .5 * up) * smoothstep(.25, .8, ao);
        if (chip > 0.) {
          c += (c * .5 + .015) * hi * hi * (.2 + .8 * fine) * smoothstep(.02, .004, px) * .8; // trocken gebürstet
          // Wenige Abplatzer, fast nur an vorstehenden Ecken: heller Rand vom Decklack, darin der braune Grund, ganz innen blankes Blech
          float q = grit * .45 + fine * .55 + .30 * min(hi, 1.5) - 1.01 + .10 * chip, a = max(.012, fwidth(q) * .75), rim = smoothstep(-a, a, q + .035), k = smoothstep(-a, a, q),
            bl = smoothstep(-a, a, q - .10);
          c = mix(c, c * 1.3 + .02, rim * (1. - k) * .6);
          c = mix(c, mix(vec3(.052, .040, .032), vec3(.30), bl), k); ro = mix(ro, mix(.72, .36, bl), k); me = mix(me, bl * .8, k); cc *= 1. - k;
        } else if (vM > 9) c *= 1. + .16 * hi; // Kanten von Putz, Stein und Holz sind heller gestoßen
        // Erde und Spritzer nur an Land und nur unten, wo das Fahrwerk sie hinwirft, Staub oben in den Winkeln
        float low = smoothstep(.15, .0, gh + (big - .5) * .14) * step(-.05, gh), sp = smoothstep(.58, .64, grit * .7 + fine * .3 + .30 * smoothstep(.22, .02, gh) - .08),
          du = (1. - sea) * los * grime * clamp(low * (.30 + .8 * smoothstep(.35, .65, fine)) + sp * smoothstep(.24, .08, gh) * .75, 0., 1.) * (1. - gndC.w * .4) * (own || vM > 9 ? .45 : .8) * (1. - .85 * top);
        c = mix(c, mix(vec3(.105, .076, .050), vec3(.26, .205, .14), fine), du); ro = mix(ro, .95, du); cc *= 1. - du; me *= 1. - du;
        du = (1. - sea) * grime * up * up * (own ? .07 : .22) * smoothstep(.25, .85, big * .5 + .3 * fine + .2 * grit + .3 * wa);
        c = mix(c, vec3(.36, .31, .24), du); ro = mix(ro, .92, du); cc *= 1. - du;
        if (own) c = max(c + (c - dot(c, vec3(.3, .55, .15))) * .07, 0.); // Waschung und Staub nehmen Buntheit, die Seitenfarbe bekommt sie zurück
        if (sea > 0. && gh < .1) {
          // Im Wasser: ein schmaler nasser Streifen, so hoch die Wellen lecken, an der Linie Bewuchs, darüber ein Hauch Salz
          float na = sea * los * smoothstep(.024, .012, gh + (fine - .5) * .014), al = na * smoothstep(.018, .004, gh + (grit - .5) * .024) * smoothstep(.38, .60, big * .4 + fine * .6);
          c = mix(c, vec3(.62, .64, .62), sea * los * wall * .08 * smoothstep(.065, .03, gh) * smoothstep(.45, .7, fine));
          c = mix(c, vec3(.075, .10, .040), al * .8) * (1. - .42 * na); ro = mix(ro, .06 + .4 * al, na); cc = max(cc * (1. - al), .6 * (na - al));
        }
#else
        vec3 nb = n;
        c = mix(c, c * vec3(.52, .47, .44), (1. - ao) * .7) * (.95 + .09 * n.y); // ohne Werkstoffbilder: Waschung nur nach Verschattung
#endif
        // Schmutz und Brandspuren
        if (vF.x > 0.) {
          float d = nz(vL.xz * .7 + vL.y * .5).g, b = smoothstep(1. - vF.x, 1.25 - vF.x, d + .15);
          c *= mix(1., .16, b); ro = mix(ro, .95, b); cc *= 1. - b; me *= 1. - .6 * b;
        }
        // Wetter: Nässe dunkelt ab und glänzt, Schnee und Staub liegen oben auf
        if (vM < 5 || vM == 7 || vM > 9) {
#if TIER > 0
          if (gndC.w > .01 && vM != 7) {
            // Auf ebenen Flächen stehen Tropfen, an Wänden laufen Rinnsale: gewölbt, glatt, ringsum etwas dunkler
            vec2 q = uv * 3.4 + seed, w = vec2(uv.x * 5.3, uv.y * .5 + eye.w * .10) + seed, d = vec2(1. / 256., 0.);
            float a = nz(q).b, R = .34 * smoothstep(.36, .58, fine) + 1e-3, y = nz(w).g,
              dr = smoothstep(R, R * .75, a) * (1. - wall), ri = smoothstep(.60, .70, y) * wall, k = gndC.w * nah;
            vec2 g = normalize(vec2(nz(q + d.xy).b, nz(q + d.yx).b) - a + 1e-5) * a / R * dr;
            g.x -= clamp((nz(w + d.xy).g - y) * 30., -1., 1.) * ri;
            nb = normalize(nb + (T * g.x + B * g.y) * vR * sd * .8 * k);
            c *= 1. - gndC.w * .30 * max(ri, .5 * dr); ro = mix(ro, .07, max(ri, dr) * k);
          }
#endif
          c *= 1. - soak * gndC.w; ro = mix(ro, ro * .34, gndC.w * (.4 + .6 * top)); cc = max(cc, .5 * gndC.w * top);
          // Die Seitenfarbe bleibt frei bis auf ein paar Flecken: Freund und Feind muss man auch im Schneetreiben unterscheiden
          float k = nz(vL.xz * .4 + vL.y * .3).g, on = own ? .85 * smoothstep(.56, .66, k) : smoothstep(.25, .6, k + top * .35), sn = wea.x * top * on;
#if TIER > 0
          if (wea.x > 0.) nb = normalize(mix(nb, bump(n, .010 * sn), min(1., sn * 1.5)));
#endif
          c = mix(c, vec3(.86, .90, .95), sn); ro = mix(ro, .7, sn); me *= 1. - sn; cc *= 1. - sn;
          c = mix(c, vec3(.55, .40, .24), wea.y * top * (own ? .06 : .45));
        }
        n = nb;
        vec3 l = lits(c, n, vP, ro, me, ao, tr, cc) + e;
        // Figuren auf der Karte: nachts ein Hauch mehr Licht als ihre Umgebung, im Nebel weniger Dunst. Szenen bleiben, wie sie sind
        float fig = step(1.5, vF.y) * grid.z;
        l += fig * sunC.w * c * (1. - me) * mix(.5, 1., ao) * (ambient(n) * 1.9 + skyC.rgb * 1.4 * pow(1. - abs(dot(n, normalize(eye.xyz - vP))), 2.)) / (1. + 5. * dot(l, vec3(.33)));
        // Treffer: warmes Aufleuchten, das die Form behält, an den Rändern stärker
        l = fow(l + vT.a * vec3(1., .72, .4) * (c * 2.6 + .1) * (.5 + 1.8 * pow(1. - abs(dot(n, normalize(eye.xyz - vP))), 2.)), vP.xz);
        vec3 h = haze(l, vP);
        o = vec4(mix(h, l, max(own ? .25 + .35 * wea.y : 0., .6 * fig)), 1.); // Nebel und Sandsturm verschlucken die Seitenfarbe nur zum Teil
      }`;
  return { VS, FS, CUT };
})();
