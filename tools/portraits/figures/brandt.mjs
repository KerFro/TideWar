// Marshal Oksana Brandt: straff zurückgekämmtes Haar mit grauer Strähne und Knoten, hoher Kragen, Taschenuhr.
// Das Monokel zeichnet die Vorlage (monocle in art.src.js), weil es der Stimmung folgt.
import { ell, box, disc, poly, noise, smin, smax, clamp, sst } from "../lib/sdf.mjs";
import { torso, collar, crease, FOLDS } from "../lib/body.mjs";
import { FACE, NECK, COAT, PALE, METAL } from "../lib/figure.mjs";

const dims = {
  crW: 0.715, crH: 0.88, foW: 0.55, foH: 0.52, foD: 0.52, zyX: 0.455, zyY: -0.17, zyR: [0.19, 0.105, 0.23],
  goX: 0.405, goY: -0.7, jawR: 0.095, chX: 0.09, chY: -1.05, chZ: 0.64, chR: [0.135, 0.13, 0.145],
  muW: 0.27, muD: 0.28, muZ: 0.55, maX: 0.35, cheek: -0.02, hollow: 0.03, fold: 0.03, brR: 0.07, brZ: 0.775, brY: 0.17,
  naZ: 0.79, noW: 0.092, noWing: 0.056, noR: 0.07, noZ: 1.12, noL: -0.36, noB: 0.054, noH: 0.055,
  eaX: 0.72, eaS: 0.92, eaOut: 0.25, eyX: 0.305, eyR: 0.15, eyZ: 0.575, neR: 0.4, neZ: -0.24,
};

// ---------- Haar ----------
const hairline = [
  [0.62, 0.82], [0.46, 0.7], [0.24, 0.62], [0.27, 0.36], [0.17, 0.1], [0.09, -0.16], [-0.05, 0.02], [-0.2, 0.08],
  [-0.34, -0.3], [-0.72, -0.62], [-1.6, -0.8], [-1.6, 1.7], [0.7, 1.7],
];

function head(x, y, z, put, skull) {
  put(skull, "skin");
  // Rillen laufen von der Stirn zum Knoten; in der Mitte ein spitzer Ansatz
  const a = Math.atan2(x, y - 0.1 - 0.25 * z),
    groove = Math.sin(a * 21 + 1.5 * noise(a * 3, z * 1.2, 3)),
    peak = 0.1 * Math.exp(-((x / 0.16) ** 2)) * sst(0.5, 0.8, y),
    shell = ell(x, y - 0.33, z + 0.15, 0.755, 0.9, 1.0) + 0.013 * groove * sst(0.75, 0.3, z),
    ky = y - 0.28,
    twist = 0.014 * Math.sin(Math.atan2(ky, x) * 5 + Math.hypot(x, ky) * 24),
    bun = ell(x, ky, z + 1.3, 0.34, 0.34, 0.26) + twist;
  const streak = a > 0.5 && a < 0.82 && z > -0.95;
  put(smin(smax(shell, poly(z + peak, y, hairline), 0.04), bun, 0.06), streak ? "grey" : "hair");
}

// ---------- Rock ----------
const TORSO = { w: 1.5, y: -2.5, r: 0.42, chest: -0.04 },
  COLLAR = {
    r0: 0.62, r1: 0.56, y0: -2.2, y1: -1.35, w: 0.045,
    top: (th) => -1.4 + 0.16 * sst(1.2, 3, th) - 0.1 * Math.exp(-((th / 0.5) ** 2)),
    open: (t) => 0.02 + 0.1 * clamp(t, 0, 1) ** 2,
  },
  flap = [[-0.5, -2.0], [0.42, -2.0], [1.05, -2.5], [0.62, -4], [-0.6, -4], [-0.62, -2.6]], // schräger Verschluss
  buttons = [[0.78, -2.5, 0.38], [0.76, -2.82, 0.5], [0.7, -3.14, 0.55]];

function body(x, y, z, put) {
  const T = torso(x, y, z, TORSO),
    edge = COLLAR.top(Math.atan2(Math.abs(x), z + 0.38)); // knapp darunter läuft eine Messinglitze
  put(collar(x, y, z, COLLAR), Math.abs(y - edge + 0.05) < 0.03 ? "brass" : "red");
  put(T - 0.05 + crease(x, y, FOLDS), "coat");
  const p = poly(x, y, flap);
  put(smax(T - 0.09, p, 0.02), "coat");
  put(Math.max(Math.abs(T - 0.075) - 0.03, Math.abs(p) - 0.02, 0 - x), "red");
  for (const [bx, by, bz] of buttons) put(ell(x - bx, y - by, z - bz, 0.07, 0.07, 0.09), "brass");
  // Taschenuhr an der Brust: Gehäuse, Zifferblatt, Bügel
  const ux = x + 0.62,
    uy = y + 2.56;
  put(disc(T, ux, uy, 0.23, 0.17, 0.04), "brass");
  put(smax(T - 0.185, Math.hypot(ux, uy) - 0.175, 0.01), "dial");
  put(disc(T, ux, uy - 0.26, 0.05, 0.13, 0.03), "brass");
  // Schulterstücke mit Litze
  const strap = smax(T - 0.12, box(Math.abs(x) - 1.14, 0, z + 0.44, 0.36, 9, 0.17, 0.05), 0.02);
  put(smax(strap, -2.55 - y, 0.05), Math.abs(z + 0.44) < 0.05 ? "brass" : "red");
}

export default {
  dims, head, body,
  pose: { yaw: -0.62, pitch: -0.05, roll: 0, S: 63, cx: 116, cy: 118, turn: 0.12, lean: -0.02, up: 0.2 },
  layers: {
    body: { skin: NECK, coat: { ...COAT, base: 2 }, red: { ...PALE, min: 8 }, dial: METAL, brass: METAL },
    head: {
      skin: FACE,
      hair: { t: [0.18, 0.4, 0.62, 0.86], base: 2, rim: true, under: 4.5, min: 6 },
      grey: { ...PALE, min: 6 },
    },
  },
};
