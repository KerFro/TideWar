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
    out vec3 vP, vN, vL, vD; out vec4 vC; flat out vec4 vT, vF; flat out int vM; flat out vec3 vE; flat out mat3 vR;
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
      vD = vec3(v == 0 ? 1. : 0., v == 1 ? 1. : 0., v == 2 ? 1. : 0.) * aH * s;
      vE = aE.xyz;
      vR = mat3(iA.xyz, iB.xyz, iC.xyz) / s; // Zeilen: transponiert von Modell nach Welt
      gl_Position = VP * vec4(vP, 1.);
    }`;
  const IN = `in vec3 vP, vN, vL, vD; in vec4 vC; flat in vec4 vT, vF; flat in int vM; flat in vec3 vE; flat in mat3 vR; out vec4 o;`;
  /** Nur Tiefe: Auflösen beim Auftauchen und Verschwinden. */
  const CUT = `${IN}
      void main() { if (vF.y < 1. && nz(vL.xy * .9 + vL.z * .7).g + .02 > vF.y) discard; o = vec4(1.); }`;
  const FS = `${IN}
#if TIER > 0
      /** Bricht die Kanten: neigt die Normale zur Nachbarfläche hin. e.x Nähe einer Außenkante, e.y Nähe einer Kehle. */
      vec3 bevel(vec3 n, out vec2 e) {
        e = vec2(0.);
        vec3 dx = dFdx(vP), dy = dFdy(vP), r1 = cross(dy, n), r2 = cross(n, dx), gx = dFdx(vD), gy = dFdy(vD), a = n;
        float px = max(length(dx), length(dy)), w = max(.010, px * 1.25), k = clamp(.030 / px, 0., 1.), s = -sign(dot(dx, r1));
        for (int i = 0; i < 3; i++) {
          float t = vE[i], f = clamp(1. - vD[i] / w, 0., 1.);
          if (t == 0. || f <= 0.) continue;
          if (t > 0.) {
            vec3 g = s * (gx[i] * r1 + gy[i] * r2);
            a += normalize(g + 1e-12) * f * min(t / sqrt(max(1. - t * t, .05)), 1.6) * k;
            e.x = max(e.x, f * smoothstep(.12, .5, t));
          } else e.y = max(e.y, f * smoothstep(-.12, -.5, t));
        }
        return normalize(a);
      }
#endif
      void main() {
        if (vF.y < 1. && nz(vL.xy * .9 + vL.z * .7).g + .02 > vF.y) discard;
        float sd = gl_FrontFacing ? 1. : -1.;
        vec3 n = normalize(vN) * sd, c = vC.rgb * vC.rgb, e = vec3(0.), tr = vec3(0.);
        float ro = .82, me = 0., ao = clamp(vC.a, 0., 1.), cc = 0.;
        bool own = vM == 1;
        // Werkstoff: Schicht, Maßstab, wie viel Farbe und Relief davon ankommt, wie leicht Lack abplatzt
        int L = M_PAINT;
        float sc = 1.1, ck = .55, nk = .35, chip = .55, grime = 1.;
        if (vM == 1) { c = vT.rgb * mix(.50, 1.18, vC.r); ro = .46; cc = .35; }
        else if (vM == 0) { ro = .74; chip = .25; }
        else if (vM == 2) { ro = .36; me = .85; L = M_STEEL; ck = .8; nk = .5; chip = .2; }
        else if (vM == 3) { ro = .88; L = M_TREAD; sc = 2.4; ck = .7; nk = .8; chip = 0.; }
        else if (vM == 4) { ro = .06; me = .0; c *= .55; cc = 1.; ck = .1; nk = 0.; chip = 0.; grime = .3; }
        else if (vM == 5) { ro = .4; e = c * 5. * smoothstep(.25, .8, sunC.w) * (.8 + .2 * h11(floor(vF.z * 97.) + 1.)); chip = 0.; ck = nk = 0.; }
        else if (vM == 6) { e = c * (3. + 2. * vF.w); chip = 0.; ck = nk = 0.; grime = 0.; }
        else if (vM == 7) { ro = .9; tr = c * .5; c *= .82 + .36 * nz(vP.xz * .21).r; chip = 0.; ck = nk = 0.; grime = 0.; }
        else if (vM == 8) { c = vT.rgb * mix(.6, 1.2, vC.r); ro = .85; tr = c * .5; L = M_CANVAS; sc = 2.; chip = 0.; grime = .3; }
        else if (vM == 9) { c = mix(c, vec3(.75), .25); ro = .22; cc = .6; chip = 0.; }
        else if (vM == 10) { ro = .92; L = M_CANVAS; sc = 1.8; nk = .7; ck = .8; chip = 0.; tr = c * .12; }
        else if (vM == 11) { ro = .78; L = M_WOOD; sc = 1.6; nk = .8; ck = 1.; chip = 0.; }
        else if (vM == 12) { ro = .9; L = M_BRICK; sc = 2.6; nk = 1.; ck = 1.; chip = 0.; }
        else if (vM == 13) { ro = .72; L = M_ROOF; sc = 2.6; nk = 1.1; ck = 1.; chip = 0.; }
        else if (vM == 14) { ro = .93; L = M_PLASTER; sc = 1.4; nk = .6; ck = 1.; chip = 0.; }
        else if (vM == 15) { ro = .88; L = M_CONCRETE; sc = 1.2; nk = .7; ck = 1.; chip = 0.; }
        else if (vM == 16) { ro = .88; L = M_STONE; sc = 1.8; nk = 1.; ck = 1.; chip = 0.; }
        else if (vM == 17) { ro = .84; me = .25; L = M_RUST; ck = 1.; nk = .8; chip = 0.; }
        else if (vM == 18) { ro = .5; me = .35; L = M_CORRUGATED; sc = 2.2; nk = 1.1; ck = .8; chip = .3; }
        else if (vM == 19) { ro = .95; L = M_BARK; sc = 1.6; nk = 1.; ck = 1.; chip = 0.; }
        else if (vM == 20) { ro = .24; me = 1.; L = M_STEEL; ck = .35; nk = .25; chip = 0.; grime = .5; }
        else if (vM == 21) { ro = .96; L = M_THATCH; sc = 1.8; nk = 1.; ck = 1.; chip = 0.; }
#if TIER > 0
        vec2 ed;
        vec3 nb = bevel(n, ed), fa = normalize(cross(dFdx(vL), dFdy(vL)) + 1e-9);
        float gh = vP.y - max(ground(vP.xz), skyC.w); // Höhe über Boden oder Wasser
        if (ck + nk > 0.) {
          // Auf jeder ebenen Fläche liegt das Bild mit der Oberkante nach oben, bei Mauern und Dächern laufen die Reihen waagerecht
          vec3 T = abs(fa.y) > .97 ? vec3(1., 0., 0.) : normalize(vec3(fa.z, 0., -fa.x)), B = cross(fa, T);
          if (B.y < 0.) { B = -B; T = -T; }
          Mat m = mat(L, vec2(dot(vL, T), dot(vL, B)) * sc);
          c *= mix(vec3(1.), m.c, ck);
          ro = clamp(mix(ro, m.ro, .6 * max(ck, nk)), .04, 1.);
          ao *= mix(1., m.ao, nk);
          nb = normalize(nb - (T * m.n.x + B * m.n.y) * nk * vR * sd);
          if (chip > 0.) {
            // An den Kanten ist der Lack abgestoßen, darunter kommt Grundierung und blankes Blech hervor
            float w = smoothstep(.62, .80, m.h * .55 + ed.x * .55 + nz(vL.xz * .9 + vL.y * .6).g * .25) * chip;
            c = mix(c, me > .5 ? vec3(.55) : vec3(.30, .29, .28), w * .85);
            ro = mix(ro, .38, w); me = mix(me, .75, w); cc *= 1. - w;
          }
        }
        // Ruß und Öl sitzen in den Kehlen, Staub auf allem, was dem Boden nah ist
        float dirt = nz(vL.xy * .37 + vL.z * .29).g;
        c *= 1. - grime * (.45 * ed.y + .30 * smoothstep(.75, .25, ao)) * (.5 + dirt);
        float du = grime * smoothstep(.20, -.02, gh) * smoothstep(.30, .62, dirt + .12) * (1. - gndC.w * .5) * (own ? .55 : .7);
        c = mix(c, vec3(.23, .175, .115), du); ro = mix(ro, .95, du); cc *= 1. - du; me *= 1. - du;
        n = nb;
#endif
        // Schmutz und Brandspuren
        if (vF.x > 0.) {
          float d = nz(vL.xz * .7 + vL.y * .5).g, b = smoothstep(1. - vF.x, 1.25 - vF.x, d + .15);
          c *= mix(1., .16, b); ro = mix(ro, .95, b); cc *= 1. - b; me *= 1. - .6 * b;
        }
        // Wetter: Nässe dunkelt ab und glänzt, Schnee und Staub liegen oben auf
        float up = smoothstep(.45, .85, n.y);
        if (vM < 4 || vM == 7 || vM > 9) {
          c *= 1. - .28 * gndC.w; ro = mix(ro, ro * .40, gndC.w * (.35 + .65 * up)); cc = max(cc, .5 * gndC.w * up);
          // Die Seitenfarbe bleibt frei bis auf ein paar Flecken: Freund und Feind muss man auch im Schneetreiben unterscheiden
          float k = nz(vL.xz * .4 + vL.y * .3).g, on = own ? .85 * smoothstep(.56, .66, k) : smoothstep(.25, .6, k + up * .35);
          float sn = wea.x * up * on;
          c = mix(c, vec3(.86, .90, .95), sn); ro = mix(ro, .7, sn); me *= 1. - sn; cc *= 1. - sn;
          c = mix(c, vec3(.55, .40, .24), wea.y * up * (own ? .06 : .45));
        }
        vec3 l = lits(c, n, vP, ro, me, ao, tr, cc) + e;
        l = fow(mix(l, vec3(2.4), vT.a), vP.xz);
        vec3 h = haze(l, vP);
        o = vec4(own ? mix(h, l, .25 + .35 * wea.y) : h, 1.); // Nebel und Sandsturm verschlucken die Seitenfarbe nur zum Teil
      }`;
  return { VS, FS, CUT };
})();
