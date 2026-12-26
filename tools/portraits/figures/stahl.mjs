// General Viktor Stahl: breites Gesicht, gebürsteter Schnurrbart, Schirmmütze, zweireihiger Rock mit rotem Kragen
import { ell, box, lock, poly, smin, smax, sst } from "../lib/sdf.mjs";
import { torso, collar, crease, FOLDS } from "../lib/body.mjs";
import { peaked } from "../lib/hats.mjs";
import { FACE, NECK, COAT, FELT, PALE, METAL } from "../lib/figure.mjs";

const dims = {
  crW: 0.8, foW: 0.65, foD: 0.5, zyX: 0.49, zyY: -0.2, zyR: [0.23, 0.15, 0.25],
  goX: 0.55, goY: -0.72, goZ: 0.05, jawR: 0.16, chX: 0.17, chY: -1.02, chZ: 0.6, chR: [0.24, 0.17, 0.18],
  muW: 0.36, muD: 0.31, muZ: 0.55, maX: 0.52, cheek: 0.05, fold: 0.03, brR: 0.095, brZ: 0.76, brY: 0.17,
  noW: 0.125, noWing: 0.078, noR: 0.098, noZ: 1.04, noL: -0.35, noB: 0.076, noH: 0.02,
  eaX: 0.79, eaS: 0.95, eaOut: 0.35, eyX: 0.325, eyR: 0.155, eyZ: 0.575, neR: 0.58, neB: -0.4,
};

// ---------- Haar, Schnurrbart, Mütze ----------
const hat = peaked({
    at: [0, 0.66, -0.08], pitch: 0, roll: -0.03, r: [0.835, 1.0], h: 0.125,
    top: [1.1, 0.19, 1.16], ty: 0.18, dz: 0.02, front: 0.26, vis: 0.62, vl: 0.3,
  }),
  HAT = ["cap", "red", "visor", "red"], // Stoffe der Mützenteile
  hairline = [
    [0.3, 0.7], [0.24, 0.3], [0.2, 0.0], [0.14, -0.34], [0.02, -0.36], [-0.06, 0.02], [-0.2, 0.06], [-0.34, -0.32],
    [-0.72, -0.66], [-1.5, -0.8], [-1.5, 1.7], [0.3, 1.7],
  ];
// Schnurrbart: dicht, nach außen gebürstet, die Spitzen leicht gehoben
const beard = [-1, 1].flatMap((s) =>
  [0, 1, 2, 3, 4, 5].map((i) => {
    const t = i / 5;
    return lock(
      [s * (0.03 + 0.2 * t), -0.47 + 0.01 * t, 0.96 - 0.1 * t],
      [s * (0.16 + 0.2 * t), -0.6 + 0.02 * t, 1.0 - 0.14 * t],
      [s * (0.26 + 0.22 * t), -0.7 + 0.13 * t, 0.82 - 0.14 * t],
      0.095 - 0.02 * t,
      0.025
    );
  })
);

function head(x, y, z, put, skull, shade) {
  put(skull, "skin");
  // kurz geschorenes Haar, Koteletten
  const side = ell(Math.abs(x) - 0.66, y + 0.1, z - 0.02, 0.09, 0.34, 0.2),
    crop = smin(ell(x, y - 0.3, z + 0.14, 0.825, 0.87, 0.99), side, 0.05);
  put(smax(crop, poly(z, y, hairline), 0.02) + 0.006 * Math.sin(y * 60 + z * 20), "hair");
  let b = 9;
  for (const l of beard) b = smin(b, l(x, y, z, b), 0.035);
  put(b, "beard");
  // Der Schirm wirft einen kürzeren Schatten, sonst läge das ganze Gesicht im Dunkeln
  const [c, part, u, v, w] = hat(x, y, z, shade ? 0.4 : 1);
  put(c, HAT[part]);
  // Raute vorn auf Bund und Deckel, rot in Messing gefasst
  const a = Math.abs(u),
    k = Math.abs(v - 0.3),
    mount = Math.max((a / 0.15 + k / 0.2 - 1) * 0.1, Math.abs(w - 1.2 + 0.18 * u * u * 4) - 0.1),
    stone = Math.max((a / 0.075 + k / 0.1 - 1) * 0.06, Math.abs(w - 1.2) - 0.13);
  put(Math.min(mount, stone), stone < mount ? "red" : "brass");
}

// ---------- Rock ----------
const TORSO = { w: 1.86, y: -2.5, r: 0.54, chest: 0.1, fat: 0.1 },
  COLLAR = {
    r0: 0.72, r1: 0.67, y0: -2.2, y1: -1.45, w: 0.05,
    top: (th) => -1.6 + 0.12 * sst(1.4, 3, th) - 0.05 * Math.exp(-((th / 0.4) ** 2)),
    open: () => -0.1,
  },
  flap = [[-0.66, -2.12], [0.62, -2.05], [0.56, -4], [-0.5, -4]], // Brustklappe des Zweireihers
  buttons = [-2.42, -2.86, -3.3].flatMap((y) => [[-0.46 + (y + 2.42) * 0.1, y], [0.42 - (y + 2.42) * 0.1, y]]);

function body(x, y, z, put) {
  const T = torso(x, y, z, TORSO),
    edge = COLLAR.top(Math.atan2(Math.abs(x), z + 0.38)) - 0.07; // darüber die Messingborte
  put(collar(x, y, z, COLLAR), y > edge ? "brass" : "red");
  put(T - 0.05 + crease(x, y, FOLDS), "coat");
  const p = poly(x, y, flap);
  put(smax(T - 0.1, p, 0.02), "coat");
  put(Math.max(Math.abs(T - 0.085) - 0.03, Math.abs(p) - 0.022), "red");
  for (const [bx, by] of buttons) put(ell(x - bx, y - by, z - 0.47 - 0.12 * (-2.2 - by), 0.085, 0.085, 0.09), "brass");
  // Schulterstücke, geflochten
  const cord = T - 0.14 - 0.02 * Math.sin(x * 24 + z * 14);
  put(smax(smax(cord, box(Math.abs(x) - 1.35, 0, z + 0.44, 0.46, 9, 0.2, 0.06), 0.02), -2.5 - y, 0.05), "brass");
}

export default {
  dims, head, body,
  pose: { yaw: -0.44, pitch: 0, roll: 0.03, S: 60, cx: 122, cy: 130, turn: 0.18, lean: 0, up: 0.3 },
  layers: {
    body: {
      skin: NECK,
      coat: { ...COAT, tol: 2.4 },
      red: { ...PALE, tol: 2.5, min: 8 },
      brass: { ...METAL, tol: 2.8 },
    },
    head: {
      skin: FACE,
      hair: { t: [0.16, 0.34, 0.56, 0.8], base: 2, min: 5 },
      beard: { ...PALE, min: 6 },
      cap: { ...FELT, tol: 2.3, rim: true, under: 4.5 },
      red: FELT,
      visor: { t: [0.3, 0.62, 0.9, 0.968], base: 2, r: 2, tol: 2.4 },
      brass: METAL,
    },
  },
};
