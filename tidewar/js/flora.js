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
  return { VS: FLORA_VS, FS: FLORA_FS };
})();
