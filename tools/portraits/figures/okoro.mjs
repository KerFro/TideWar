// Colonel Amara Okoro: geflochtenes Haar unter dem Barett, Schal, schwere Feldjacke
import { ell, box, bez, poly, star, len, smin, smax, sst, rot, turn } from "../lib/sdf.mjs";
import { torso, patch, crease, FOLDS } from "../lib/body.mjs";
import { FACE, NECK, COAT, FELT, PALE, METAL } from "../lib/figure.mjs";

const dims = {
  crW: 0.76, foW: 0.61, foD: 0.5, zyX: 0.46, zyY: -0.18, zyR: [0.22, 0.14, 0.24],
  goX: 0.44, goY: -0.66, jawR: 0.12, chX: 0.1, chY: -0.99, chZ: 0.6, chR: [0.165, 0.14, 0.165],
  muW: 0.32, muD: 0.32, muZ: 0.55, maX: 0.44, cheek: 0.03, fold: 0.012, brR: 0.06, brZ: 0.745,
  naZ: 0.74, noW: 0.13, noWing: 0.08, noR: 0.092, noZ: 0.98, noL: -0.33, noB: 0.068,
  eaS: 0.86, eyX: 0.32, eyR: 0.16, eyZ: 0.57,
};

// ---------- Haar und Barett ----------
const hairline = [
  [0.62, 0.74], [0.4, 0.62], [0.32, 0.36], [0.2, 0.1], [0.1, -0.06], [-0.08, 0.02], [-0.22, 0.04], [-0.34, -0.3],
  [-0.72, -0.7], [-1.5, -0.8], [-1.5, 1.7], [0.7, 1.7],
];
/** Zopf A B C der Dicke r, durch die Flechtung gewellt */
const braid = (A, B, C, r) => {
  const cx = (A[0] + C[0]) / 2,
    cy = (A[1] + C[1]) / 2,
    cz = (A[2] + C[2]) / 2,
    R = Math.hypot(A[0] - C[0], A[1] - C[1], A[2] - C[2]) / 2 + 0.25;
  return (x, y, z, d) => {
    const far = len(x - cx, y - cy, z - cz) - R;
    if (far > d + 0.05) return far;
    const [q, t] = bez(x, y, z, A, B, C, 8);
    return q - r * (1 - 0.35 * t) * (0.8 + 0.3 * Math.abs(Math.sin(t * 13)));
  };
};
// hinter dem zugewandten Ohr und auf der abgewandten Seite: Ansatz x z, Ende x y z
const braids = [
  ...[
    [-0.74, -0.12, -0.95, -1.75, 0.05], [-0.76, -0.26, -1.1, -1.8, -0.1], [-0.74, -0.42, -1.2, -1.7, -0.3],
    [-0.68, -0.58, -1.18, -1.62, -0.5], [-0.62, 0.06, -0.78, -1.8, 0.16],
  ].map(([x, z, ...end]) => braid([x, 0.05, z], [x * 1.25, -0.8, z - 0.02], end, 0.085)),
  ...[[0.76, -0.2, 0.92, -1.5, -0.25], [0.72, -0.4, 1.02, -1.45, -0.45], [0.76, -0.04, 0.84, -1.45, -0.05]].map(
    ([x, z, ...end]) => braid([x, 0.0, z], [x * 1.22, -0.7, z], end, 0.085)
  ),
];
const TILT = rot(0.1, -0.16, 0.3), // Lage des Baretts
  STAR = star(5, 0.17, 0.075);

function head(x, y, z, put, skull) {
  const [u, v, w] = turn(TILT, x, y - 0.6, z + 0.08); // im System des Baretts, v nach oben
  put(smax(skull, v - 0.1, 0.03), "skin");
  // eng anliegendes Haar mit Rillen, unter dem Barett zu Ende
  const groove = 0.014 * Math.cos((y * 0.86 + z * 0.35) * 34) * sst(0.3, 0.6, Math.abs(x));
  let h = smax(ell(x, y - 0.3, z + 0.14, 0.785, 0.86, 0.98) - groove, poly(z, y, hairline), 0.03);
  h = smax(h, v - 0.06, 0.03);
  for (const b of braids) h = Math.min(h, b(x, y, z, h));
  put(h, "hair");
  // Barett: flacher, zur Seite gezogener Teller über einem Bund
  put(smax(Math.abs(ell(u, v + 0.12, w, 0.8, 0.9, 0.985)) - 0.035, Math.abs(v - 0.02) - 0.085, 0.03), "band");
  const r = Math.hypot(u, w);
  let t = ell(u + 0.16, v - 0.22 - 0.06 * (u + 0.2), w + 0.06, 1.0, 0.29, 1.06);
  t = smin(t, ell(u - 0.14, v - 0.22, w - 0.42, 0.5, 0.3, 0.46), 0.2);
  t -= 0.018 * Math.sin(5 * Math.atan2(w - 0.2, u - 0.5) + 2.5 * r) * sst(0.5, 1, r);
  t = smax(t, 0.05 - v, 0.06);
  put(smin(t, smax(ell(u, v + 0.12, w, 0.83, 0.93, 1.01), Math.abs(v - 0.12) - 0.08, 0.05), 0.08), "beret");
  put(Math.max(poly(u - 0.34, v - 0.21, STAR), Math.abs(w - 0.95) - 0.12), "brass"); // Abzeichen
}

// ---------- Jacke und Schal ----------
const TORSO = { w: 1.72, y: -2.45, r: 0.5, fat: 0.05 },
  colL = [[-0.4, -1.86], [-0.98, -2.2], [-1.02, -2.62], [-0.62, -2.7], [-0.2, -2.34]], // Umlegekragen
  colR = colL.map(([a, b]) => [-a, b]),
  flap = [[-0.34, -2.9], [0.34, -2.9], [0.34, -3.12], [0, -3.24], [-0.34, -3.12]], // Taschenklappe
  tail = [[0.05, -2.0], [0.5, -2.05], [0.62, -3.6], [0.12, -3.6]], // herabhängendes Ende des Schals
  wraps = [[-1.62, 0.52, 0.13, 0.13, 0.4], [-1.84, 0.6, 0.16, 0.15, -0.5], [-2.06, 0.7, 0.17, 0.15, 0.9]];

function body(x, y, z, put) {
  const T = torso(x, y, z, TORSO),
    ax = Math.abs(x);
  put(T - 0.06 + crease(x, y, FOLDS), "coat");
  put(Math.min(patch(T, x, y, colL, 0.16, 0.03), patch(T, x, y, colR, 0.15, 0.03)), "coat");
  // Schulterklappen und Brusttaschen, je mit Knopf
  put(smax(smax(T - 0.12, box(ax - 1.3, 0, z + 0.42, 0.42, 9, 0.17, 0.04), 0.02), -2.55 - y, 0.05), "coat");
  put(patch(T, ax - 0.92, y, flap, 0.13), "coat");
  put(ell(ax - 0.92, y + 3.1, z - 0.44, 0.06, 0.06, 0.06), "brass");
  put(ell(ax - 1.02, y + 2.12, z + 0.42, 0.07, 0.05, 0.07), "brass");
  // Schal: drei Lagen um den Hals [Höhe, Halbmesser, Dicke, halbe Höhe, Versatz], vorn übergeschlagen
  const zr = z + 0.36 - (y + 1.7) * 0.12,
    a = Math.atan2(x, zr),
    r = Math.sqrt(x * x + zr * zr);
  let s = 9;
  for (const [yy, rad, th, ty, ph] of wraps) {
    const yc = yy - 0.1 * Math.cos(a) + 0.05 * Math.sin(a * 2 + ph),
      rc = rad + 0.03 * Math.sin(a * 3 + ph * 3);
    s = smin(s, ell(r - rc, y - yc, 0, th, ty, 1) + 0.014 * Math.sin((y - yc) * 26 + a * 4 + ph * 4), 0.04);
  }
  s = Math.min(s, smax(T - 0.2 + 0.02 * Math.sin(x * 22 + y * 4), poly(x, y, tail), 0.05));
  put(s * 0.8, "scarf");
}

export default {
  dims, head, body,
  pose: { yaw: 0.36, pitch: -0.03, roll: 0.03, S: 62, cx: 122, cy: 124, turn: -0.2, lean: -0.05, up: 0.24 },
  layers: {
    body: { skin: NECK, coat: COAT, scarf: { ...PALE, min: 16 }, brass: { ...METAL, r: 1 } },
    head: {
      skin: FACE,
      hair: { t: [0.2, 0.42, 0.66, 0.92], base: 2, r: 1.7, rim: true, under: 4.5, min: 5 },
      beret: { ...FELT, rim: true, under: 4.5 },
      band: { t: [0.14, 0.32, 0.56, 0.56], base: 2, min: 12 },
      brass: { ...METAL, r: 1 },
    },
  },
};
