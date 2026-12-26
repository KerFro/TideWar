// Der Kopf ohne Haar: ein Durchschnittskopf aus Maßen, von denen jede Figur abweicht.
// Ursprung in der Mitte zwischen den Augen, x zur Seite, y nach oben, z in Blickrichtung; 1 = 10 cm.
import { ell, cap, bez, len, smin, smax, mix } from "./sdf.mjs";

export const BASE = {
  // Schädel: Breite, Höhe, Länge, Höhe der Mitte. Stirn: Breite, Höhe, Tiefe, Lage
  crW: 0.74, crH: 0.85, crL: 0.96, crY: 0.3,
  foW: 0.6, foH: 0.5, foD: 0.5, foY: 0.36, foZ: 0.3,
  // Jochbein: Lage und Größe. Brauenwulst: Dicke, Lage
  zyX: 0.45, zyY: -0.2, zyZ: 0.4, zyR: [0.2, 0.13, 0.24],
  brR: 0.08, brY: 0.18, brZ: 0.75,
  // Kieferwinkel, Dicke des Kiefers, Kinn: Breite, Lage, Größe
  goX: 0.46, goY: -0.68, goZ: 0.02, jawR: 0.13,
  chX: 0.12, chY: -1.02, chZ: 0.62, chR: [0.19, 0.15, 0.17],
  // Backen voller, Wangen hohler, Kaumuskel weiter außen, Falte von der Nase zum Mund tiefer
  cheek: 0.02, hollow: 0, maX: 0.43, fold: 0.02,
  // Wölbung um den Mund: Breite, Tiefe, Lage
  muW: 0.31, muD: 0.3, muZ: 0.54,
  // Augen: Abstand zur Mitte, Lage, Größe
  eyX: 0.315, eyY: 0, eyZ: 0.575, eyR: 0.15,
  // Nase: Wurzel naZ, Spitze noL (Höhe) noZ (Vorsprung) noR (Dicke) noUp (Stups), Breite noW, Flügel noWing,
  // Rücken noB (Dicke) noH (Höcker)
  naZ: 0.76, noL: -0.33, noZ: 1.02, noR: 0.09, noUp: 0, noW: 0.11, noWing: 0.065, noB: 0.066, noH: 0,
  // Ohr: Lage, Größe (0 = verdeckt), Abstehen
  eaX: 0.735, eaY: -0.17, eaZ: -0.1, eaS: 0.92, eaOut: 0.3,
  // Hals: Dicke, Lage oben und unten
  neR: 0.47, neZ: -0.22, neB: -0.42,
};

/** Kopf nach den vollständigen Maßen P als Form (x, y, z) → Abstand */
export function makeHead(P) {
  const eC = Math.cos(P.eaOut),
    eS = Math.sin(P.eaOut);
  // Linien von Braue und Nase
  const brow = [
      [0.07, P.brY - 0.05, P.brZ + 0.02],
      [0.32, P.brY + 0.07, P.brZ + 0.03],
      [0.55, P.brY - 0.05, P.brZ - 0.3],
    ],
    ridge = [
      [0, 0.1, P.naZ],
      [0, -0.1, mix(P.naZ, P.noZ, 0.5) + P.noH],
      [0, P.noL, P.noZ],
    ],
    smile = [
      [P.noW + 0.07, P.noL, P.noZ - 0.2],
      [0.3, -0.48, 0.82],
      [0.33, -0.74, 0.7],
    ];
  return (x0, y, z) => {
    const x = Math.sqrt(x0 * x0 + 0.0006); // beide Hälften gleich, in der Mitte ohne Knick
    // Schädel, Stirn, Schläfen
    let d = ell(x0, y - P.crY, z + 0.14, P.crW, P.crH, P.crL);
    d = smin(d, ell(x0, y - P.foY, z - P.foZ, P.foW, P.foH, P.foD), 0.2);
    d = smax(d, x * 0.97 + z * 0.16 - P.crW * 0.97, 0.18);
    // Mittelgesicht mit Jochbein und Jochbogen
    let f = ell(x0, y + 0.24, z - 0.2, 0.58, 0.52, 0.53);
    f = smin(f, ell(x - P.zyX, y - P.zyY + (x - P.zyX) * 0.12, z - P.zyZ + (x - P.zyX) * 0.5, ...P.zyR), 0.16);
    f = smin(f, cap(x, y, z, P.zyX + 0.05, P.zyY + 0.04, P.zyZ - 0.04, 0.665, -0.06, -0.02, 0.06, 0.05), 0.2);
    // Kiefer und Kinn
    let j = cap(x, y, z, P.goX, P.goY, P.goZ, P.chX, P.chY, P.chZ - 0.02, P.jawR, P.jawR);
    j = smin(j, cap(x, y, z, 0.57, -0.12, -0.02, P.goX, P.goY, P.goZ, 0.1, P.jawR), 0.12);
    j = smin(j, ell(x0, y + 0.62, z - 0.2, P.goX + 0.06, 0.46, 0.5), 0.14);
    j = smin(j, ell(x0, y - P.chY, z - P.chZ, ...P.chR), 0.16);
    f = smin(f, j, 0.18);
    // Backen: vorn neben der Nase, seitlich der Kaumuskel
    f = smin(f, ell(x - 0.27, y + 0.36, z - 0.5, 0.2, 0.24, 0.22) - P.cheek, 0.16);
    f = smin(f, ell(x - P.maX, y + 0.46, z - 0.18, 0.15, 0.36, 0.3) - P.cheek, 0.24);
    if (P.hollow) f = smax(f, P.hollow - ell(x - 0.74, y + 0.5, z - 0.5, 0.2, 0.24, 0.3), 0.25);
    f = smin(f, ell(x0, y + 0.64, z - P.muZ, P.muW, 0.27, P.muD), 0.16);
    d = smin(d, f, 0.16);
    // Brauenwulst, Augenhöhlen, Augäpfel
    d = smin(d, bez(x, y, z, ...brow, 6)[0] - P.brR, 0.13);
    d = smax(d, -ell(x - P.eyX, y - P.eyY + 0.015, z - (P.eyZ + 0.2 + 0.08), 0.2, 0.13, 0.19), 0.14);
    d = smax(d, -ell(x - 0.15, y - P.eyY - 0.02, z - (P.eyZ + 0.2 + 0.1), 0.06, 0.09, 0.12), 0.09);
    d = smin(d, ell(x - P.eyX, y - P.eyY, z - P.eyZ, P.eyR * 1.12, P.eyR * 0.95, P.eyR), 0.05);
    // Nase: Rücken, Flanken, Spitze, Flügel, Steg, Löcher
    const [away, t] = bez(x0, y, z, ...ridge, 8);
    let n = away - mix(P.noB, P.noR * 0.86, t);
    n = smin(n, cap(x, y, z, 0.02, 0.02, P.naZ - 0.07, P.noW * 0.75, P.noL - 0.01, P.noZ - 0.2, 0.06, 0.085), 0.09);
    n = smin(n, len(x0, y - P.noL - P.noUp, z - P.noZ) - P.noR, 0.06);
    n = smin(n, ell(x - P.noW, y - P.noL + 0.03, z - (P.noZ - 0.15), P.noWing, 0.07, 0.095), 0.05);
    n = smin(n, cap(x0, y, z, 0, P.noL - 0.05 + P.noUp, P.noZ - 0.04, 0, P.noL - 0.1, P.noZ - 0.17, 0.04, 0.05), 0.04);
    n = smax(n, -ell(x - P.noW * 0.55, y - P.noL + 0.1, z - (P.noZ - 0.09), 0.036, 0.03, 0.06), 0.025);
    d = smin(d, n, 0.07);
    // Falte zum Mundwinkel, Grube unter der Unterlippe
    if (P.fold) d = smax(d, -(bez(x, y, z, ...smile, 6)[0] - P.fold), 0.09);
    d = smax(d, -ell(x0, y - mix(P.chY, -0.64, 0.45), z - P.chZ - 0.33, 0.17, 0.05, 0.11), 0.12);
    return P.eaS > 0 ? ear(d, x - P.eaX, (y - P.eaY) / P.eaS, (z - P.eaZ) / P.eaS) : d;
  };
  /** Setzt an den Kopf d das Ohr: Scheibe mit Rand, Mulde, Gegenleiste, Tragus und Läppchen */
  function ear(d, ex, ey, ez) {
    if (!(ex > -0.4 && ey > -0.7 && ey < 0.7 && Math.abs(ez) < 0.7)) return d;
    const u = ex * eC + ez * eS, // nach außen
      w = -ex * eS + ez * eC - ey * 0.16, // nach vorn
      wide = Math.max(0.08, 0.175 + ey * 0.13),
      plate = ell(u, ey, w, 0.06, 0.32, wide),
      q = Math.sqrt((ey / 0.27) ** 2 + (w / (wide * 0.8)) ** 2) - 1,
      ring = Math.sqrt((q * 0.16) ** 2 + (u - 0.045) ** 2) - 0.034;
    let e = smax(plate, -ell(u - 0.075, ey - 0.02, w, 0.07, 0.22, wide * 0.72), 0.03);
    e = smin(e, smax(smax(ring, w - 0.09, 0.05), -ey - 0.19, 0.1), 0.03);
    e = smin(e, cap(u, ey, w, 0.03, 0.12, -0.03, 0.035, -0.12, -0.06, 0.022, 0.03), 0.03);
    e = smin(e, ell(u - 0.02, ey + 0.05, w - 0.13, 0.04, 0.055, 0.035), 0.03);
    e = smin(e, ell(u - 0.015, ey + 0.24, w - 0.02, 0.05, 0.1, 0.075), 0.06);
    return smin(d, e * Math.min(1, P.eaS), 0.05);
  }
}

/** Hals mit Kopfwender und Kehlkopf */
export function neckOf(x0, y, z, P) {
  const x = Math.sqrt(x0 * x0 + 0.0006);
  let n = cap(x0, y, z, 0, -0.5, P.neZ, 0, -2.4, P.neB, P.neR, P.neR * 1.1);
  n = smin(n, cap(x, y, z, 0.54, -0.35, -0.25, 0.1, -1.95, P.neB + 0.46, 0.09, 0.08), 0.14);
  return smin(n, ell(x0, y + 1.42, z - (P.neB + 0.1 + P.neR - 0.06), 0.1, 0.18, 0.1), 0.14);
}
