// Doctor Selene Nyx: glattes kinnlanges Haar, hochgeschlossener dunkler Kittel, Licht von unten
import { ell, poly, noise, smin, smax, clamp, sst } from "../lib/sdf.mjs";
import { torso, collar, crease, FOLDS } from "../lib/body.mjs";
import { FACE, NECK, COAT, METAL } from "../lib/figure.mjs";

const dims = {
  crW: 0.72, crH: 0.86, foW: 0.56, foD: 0.51, zyX: 0.43, zyY: -0.17, zyR: [0.19, 0.12, 0.23],
  goX: 0.385, goY: -0.66, jawR: 0.115, chX: 0.125, chY: -1.02, chZ: 0.62, chR: [0.145, 0.13, 0.155],
  muW: 0.28, muD: 0.28, muZ: 0.55, maX: 0.38, cheek: 0, fold: 0.006, brR: 0.04, brZ: 0.755, brY: 0.19,
  naZ: 0.775, noW: 0.084, noWing: 0.05, noR: 0.064, noZ: 1.02, noL: -0.33, noB: 0.048,
  eaS: 0, eyX: 0.31, eyR: 0.16, eyZ: 0.575, neR: 0.38, neZ: -0.24,
};

// ---------- Haar ----------
const opening = [
  [0.17, 0.83], [0.4, 0.62], [0.53, 0.32], [0.575, 0], [0.54, -0.4], [0.46, -0.74], [0.4, -1.4], [-0.38, -1.4],
  [-0.43, -0.74], [-0.52, -0.4], [-0.57, 0], [-0.555, 0.2], [-0.42, 0.44], [-0.16, 0.66],
]; // was das Haar vom Gesicht frei lässt, von vorn: [x, y]

function head(x, y, z, put, skull) {
  put(skull, "skin");
  // Scheitel rechts; die Strähnen laufen vom Wirbel nach außen und fallen dann senkrecht
  const ax = Math.abs(x),
    st = (Math.atan2(x - 0.17, z + 0.3) + 0.06 * noise(x * 1.5, y * 1.4, z * 1.5)) * 4.3,
    k = Math.floor(st),
    s = st - k,
    low = -0.98 + 0.09 * noise(k * 3.7, 1.3, 2.1) + 0.2 * sst(0, -0.8, z), // Unterkante, je Strähne anders
    part = Math.exp(-(((x - 0.17) / 0.03) ** 2)) * sst(0.1, 0.5, z) * sst(0.6, 0.9, y);
  let h = ell(x, y - 0.33, z + 0.15, 0.79, 0.94, 1.04);
  h = smin(h, ell(ax - 0.62 + 0.09 * sst(-0.4, -1.0, y), y + 0.16, z + 0.12, 0.19, 1.15, 0.56), 0.14);
  h = smin(h, ell(x, y + 0.1, z + 0.62, 0.74, 0.95, 0.5), 0.12);
  h += 0.045 * s * s * sst(1.2, 0.75, y) + 0.05 * part;
  h = smax(h, low - y, 0.025);
  put(smax(h, -Math.max(poly(x, y, opening), 0.02 - z), 0.035), "hair");
}

// ---------- Kittel ----------
const TORSO = { w: 1.46, y: -2.52, r: 0.4, chest: -0.05 },
  COLLAR = {
    r0: 0.58, r1: 0.52, y0: -2.2, y1: -1.3, w: 0.045,
    top: (th) => -1.32 + 0.1 * sst(1.2, 3, th) - 0.1 * Math.exp(-((th / 0.45) ** 2)),
    open: (t) => 0.015 + 0.05 * clamp(t, 0, 1) ** 2,
  },
  flap = [[-0.62, -2.02], [0.2, -1.98], [0.34, -2.4], [0.3, -4], [-0.9, -4], [-0.98, -2.4]], // seitliche Blende
  buttons = [[-0.72, -2.32, 0.34], [-0.78, -2.62, 0.44], [-0.8, -2.92, 0.5]];

function body(x, y, z, put) {
  const T = torso(x, y, z, TORSO);
  put(collar(x, y, z, COLLAR), "coat");
  put(T - 0.05 + crease(x, y, FOLDS), "coat");
  put(smax(T - 0.1, poly(x, y, flap), 0.025), "coat");
  for (const [bx, by, bz] of buttons) put(ell(x - bx, y - by, z - bz, 0.055, 0.055, 0.1), "steel");
}

export default {
  dims, head, body,
  pose: { yaw: -0.26, pitch: 0.05, roll: 0.07, S: 62, cx: 120, cy: 116, turn: 0.12, lean: -0.03, up: 0.2 },
  light: { head: [-0.5, -0.36, 0.78], body: [-0.6, -0.42, 0.68], soft: 5 },
  rimX: 145,
  layers: {
    body: { skin: NECK, coat: { ...COAT, base: 2 }, steel: METAL },
    head: {
      // fall: Die Helligkeit nimmt von Bildhöhe 150 bis 48 um 46 % ab, das Licht kommt ja von unten
      skin: { ...FACE, t: [0.11, 0.26, 0.48, 0.76], amb: 0.26, fall: [150, 48, 0.46] },
      hair: { t: [0.14, 0.3, 0.52, 0.76], base: 1, r: 1.8, rim: true, under: 4.5, min: 8, fall: [130, 20, 0.5] },
    },
  },
};
