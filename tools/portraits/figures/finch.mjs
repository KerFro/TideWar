// Ensign Pip Finch: zu große Mütze, Kopfhörer darüber, viel zu weiter Hemdkragen
import { ell, lock, poly, star, smin, smax, clamp } from "../lib/sdf.mjs";
import { torso, collar, patch, crease, FOLDS } from "../lib/body.mjs";
import { peaked } from "../lib/hats.mjs";
import { FACE, NECK, COAT, FELT, PALE, METAL } from "../lib/figure.mjs";

const dims = {
  crW: 0.74, foW: 0.58, foD: 0.5, zyX: 0.42, zyY: -0.2, zyR: [0.2, 0.13, 0.23],
  goX: 0.385, goY: -0.62, jawR: 0.105, chX: 0.07, chY: -0.96, chZ: 0.6, chR: [0.145, 0.12, 0.15],
  muW: 0.285, muD: 0.27, muZ: 0.55, maX: 0.4, cheek: 0.03, fold: 0.008, brR: 0.04, brZ: 0.75, brY: 0.2,
  noW: 0.095, noWing: 0.056, noR: 0.074, noZ: 0.98, noL: -0.3, noUp: 0.03, noB: 0.05,
  eaS: 0, eyX: 0.31, eyR: 0.165, eyZ: 0.565, neR: 0.36,
};

// ---------- Haar, Mütze, Kopfhörer ----------
const hat = peaked({
    at: [-0.02, 0.62, -0.1], pitch: -0.2, roll: 0.14, r: [0.83, 1.02], h: 0.12,
    top: [1.2, 0.24, 1.26], ty: 0.2, dx: -0.06, dz: -0.06, front: 0.18, lean: 0.06, soft: 0.035, sph: 0.6,
    vis: 0.5, vl: 0.3,
  }),
  HAT = ["cap", "band", "visor", "band"], // Stoffe der Mützenteile
  STAR = star(5, 0.2, 0.09),
  hairline = [
    [0.6, 0.74], [0.4, 0.6], [0.3, 0.36], [0.2, 0.06], [0.1, -0.16], [-0.08, -0.04], [-0.22, 0.02], [-0.34, -0.36],
    [-0.72, -0.7], [-1.5, -0.8], [-1.5, 1.7], [0.7, 1.7],
  ],
  tuft = [
    lock([0.05, 0.66, 0.66], [-0.12, 0.62, 0.9], [-0.34, 0.42, 0.82], 0.085),
    lock([0.3, 0.62, 0.62], [0.14, 0.58, 0.88], [-0.06, 0.4, 0.9], 0.08),
    lock([-0.2, 0.64, 0.64], [-0.4, 0.56, 0.76], [-0.52, 0.34, 0.66], 0.08),
    lock([0.48, 0.56, 0.5], [0.5, 0.42, 0.66], [0.4, 0.3, 0.74], 0.06),
    lock([-0.5, 0.5, 0.46], [-0.66, 0.34, 0.46], [-0.66, 0.1, 0.42], 0.07),
  ];

function head(x, y, z, put, skull, shade) {
  put(skull, "skin");
  const wavy = 0.012 * Math.sin(y * 9 + z * 26);
  let h = smax(ell(x, y - 0.3, z + 0.14, 0.785, 0.87, 1.0) + wavy, poly(z, y, hairline), 0.03);
  for (const l of tuft) h = smin(h, l(x, y, z, h), 0.03);
  put(h, "hair");
  // Der Schirm wirft einen kürzeren Schatten, sonst läge das ganze Gesicht im Dunkeln
  const [c, part, u, v, w] = hat(x, y, z, shade ? 0.35 : 1);
  put(c, HAT[part]);
  put(Math.max(poly(u, v - 0.35, STAR), Math.abs(w - 1.19) - 0.16), "brass"); // Abzeichen
  // Kopfhörer: Muscheln über den Ohren, Bügel über der Mütze
  const kx = Math.abs(x) - 0.86,
    ky = y + 0.14,
    kz = z + 0.03,
    r = Math.sqrt(ky * ky + kz * kz),
    arc = Math.sqrt((x / 1.02) ** 2 + ((y + 0.02) / 1.46) ** 2);
  put(smax(r - 0.29, Math.abs(kx + 0.06) - 0.09, 0.06), "band");
  put(smax(r - 0.25, Math.abs(kx - 0.07) - 0.08, 0.07), "shell");
  put(smax(r - 0.09, Math.abs(kx - 0.16) - 0.03, 0.02), "brass");
  put(Math.max(Math.abs(arc - 0.93) * 0.95 - 0.022, Math.abs(z + 0.06 + 0.1 * y) - 0.075, -0.05 - y), "steel");
}

// ---------- Uniform ----------
const TORSO = { w: 1.4, y: -2.5, r: 0.45 },
  COLLAR = {
    r0: 0.56, r1: 0.6, y0: -2.1, y1: -1.6, w: 0.03,
    top: (th) => -1.6 - 0.22 * Math.exp(-(((th - 0.1) / 0.45) ** 2)),
    open: (t) => 0.02 + 0.32 * clamp(t, 0, 1),
  },
  vee = [[-0.62, -1.5], [-0.2, -2.62], [0.02, -3.3], [0.24, -2.6], [0.62, -1.5]],
  tie = [[-0.1, -2.04], [0.1, -2.04], [0.09, -2.22], [0.17, -3.3], [-0.17, -3.3], [-0.09, -2.22]],
  lapL = [
    [-0.42, -1.9], [-0.9, -2.16], [-1.18, -2.42], [-0.98, -2.56], [-1.0, -2.68], [0.02, -3.6], [0.2, -3.6],
    [-0.12, -2.7],
  ], // Revers
  lapR = lapL.map(([a, b]) => [-a, b]);

function body(x, y, z, put) {
  const T = torso(x, y, z, TORSO);
  put(collar(x, y, z, COLLAR), "shirt");
  put(smax(T - 0.03, poly(x, y, vee), 0.02), "shirt");
  put(Math.min(patch(T, x, y, tie, 0.09, 0.03), ell(x, y + 2.02, z - 0.24, 0.13, 0.12, 0.1)), "tie");
  put(smax(T - 0.07 + crease(x, y, FOLDS), -poly(x, y, vee), 0.03), "coat");
  put(Math.min(patch(T, x, y, lapL, 0.15), patch(T, x, y, lapR, 0.125)), "coat");
}

export default {
  dims, head, body,
  pose: { yaw: 0.34, pitch: -0.02, roll: -0.12, S: 62, cx: 122, cy: 134, turn: -0.3, lean: 0.06, up: 0.36 },
  layers: {
    body: {
      skin: NECK,
      coat: { ...COAT, tol: 2.5 },
      tie: { t: [-1, 0.36, 0.36, 0.74], base: 3 },
      shirt: { ...PALE, tol: 2.7, min: 10, tmin: [10, 40, 40, 10, 40] },
    },
    head: {
      skin: { ...FACE, tol: 1.5 },
      hair: { t: [0.16, 0.34, 0.56, 0.8], base: 2, tol: 2.6, min: 4, tmin: [20, 24, 4, 24, 20] },
      cap: { ...FELT, rim: true, under: 4.5 },
      band: { t: [0.14, 0.32, 0.6, 0.6], base: 2, tol: 2.6, min: 10, tmin: [30, 30, 10, 10, 30] },
      visor: { t: [0.24, 0.24, 0.78, 0.93], base: 2, r: 2.4 },
      brass: { ...METAL, tol: 2.6 },
      shell: { t: [0.18, 0.18, 0.44, 0.72], base: 2, r: 1.8 },
      steel: { t: [-1, 0.36, 0.36, 0.74], base: 3, r: 1.2 },
    },
  },
};
