// Captain Juno Reyes: Fliegerhaube mit offenem Kinnriemen, Brille auf der Stirn, Lederjacke mit Lammfell
import { ell, cap, bez, lock, poly, noise, smin, smax, clamp, sst, rot } from "../lib/sdf.mjs";
import { torso, crease, FOLDS } from "../lib/body.mjs";
import { FACE, NECK, COAT, FELT, PALE, METAL } from "../lib/figure.mjs";

const dims = {
  crW: 0.71, foW: 0.54, zyX: 0.42, zyY: -0.18, zyR: [0.19, 0.12, 0.23],
  goX: 0.38, goY: -0.68, jawR: 0.1, chX: 0.07, chY: -1.05, chZ: 0.64, chR: [0.135, 0.13, 0.15],
  muW: 0.28, muD: 0.29, maX: 0.385, cheek: 0, fold: 0.01, brR: 0.055,
  noW: 0.095, noR: 0.074, noZ: 1.03, noL: -0.33, noUp: 0.025, noB: 0.054, noWing: 0.058,
  eaS: 0, eyX: 0.3, eyR: 0.155, eyZ: 0.57, neR: 0.41,
};

// ---------- Haube und Brille ----------
const cut = [
    [0.75, 0.58], [0.52, 0.6], [0.36, 0.46], [0.27, 0.2], [0.24, -0.1], [0.24, -0.5], [0.12, -0.84], [-0.1, -0.72],
    [-0.6, -0.86], [-1.6, -0.9], [-1.6, 1.8], [0.8, 1.8],
  ], // Öffnung der Haube von der Seite: [z, y]
  tuft = [
    lock([0.38, 0.6, 0.6], [0.06, 0.74, 1.0], [-0.36, 0.3, 0.8], 0.2, 0.012),
    lock([0.0, 0.64, 0.64], [-0.28, 0.62, 0.9], [-0.55, 0.16, 0.56], 0.15, 0.012),
    lock([0.42, 0.58, 0.56], [0.34, 0.54, 0.86], [0.02, 0.36, 0.9], 0.12, 0.012),
    lock([0.5, 0.52, 0.46], [0.52, 0.42, 0.68], [0.4, 0.26, 0.78], 0.07, 0.012),
  ], // Haar, das unter der Haube hervorschaut
  strap = [[-0.6, -0.56, 0.16], [-0.72, -0.95, 0.34], [-0.62, -1.24, 0.36]],
  G = rot(0, -0.42, 0); // die Brille liegt auf der Stirn zurückgekippt

function head(x, y, z, put, skull) {
  const ax = Math.abs(x);
  put(skull, "skin");
  let t = 9;
  for (const l of tuft) t = smin(t, l(x, y, z, t), 0.05);
  put(t, "hair");
  // Haube: Schale um Schädel und Kiefer mit Hörkapseln, Knitter, Naht und wulstigem Rand
  const dome = ell(x, y - 0.32, z + 0.14, 0.785, 0.915, 1.03),
    rim = poly(z, y, cut);
  let h = smin(dome, ell(ax - 0.4, y + 0.45, z + 0.02, 0.3, 0.52, 0.4), 0.2);
  h = smin(h, ell(ax - 0.71, y + 0.16, z + 0.06, 0.12, 0.3, 0.24), 0.05);
  h += 0.012 * Math.sin(z * 14 + y * 6 + 2 * noise(x * 2, y * 2, z * 2)) * sst(0.2, -0.5, y);
  h = smax(h, rim, 0.03) - 0.014 * Math.exp(-((Math.abs(ax - 0.26) / 0.028) ** 2));
  put(smin(h, Math.max(Math.abs(rim) - 0.045, dome - 0.03, -0.25 - y), 0.03), "cap");
  // Kinnriemen, offen, mit Schnalle
  const [sq, st] = bez(x, y, z, ...strap, 8);
  put(sq - 0.05, "strap");
  put(Math.max(sq - 0.085, Math.abs(st - 0.86) - 0.06), "brass");
  // Brille: Polster, Fassung mit Steg, Gläser, Band
  const gx = ax - 0.29,
    gy = G[4] * (y - 0.78) + G[7] * (z - 0.7),
    gz = G[5] * (y - 0.78) + G[8] * (z - 0.7),
    r = Math.sqrt((gx / 1.12) ** 2 + (gy / 0.92) ** 2),
    wrap = gz + gx * gx * 0.55 + Math.max(0, gx) * 0.28,
    frame = smax(Math.abs(r - 0.2) - 0.045, Math.abs(wrap - 0.06) - 0.09, 0.03),
    bridge = cap(x, gy, gz, -0.08, 0.03, 0.07, 0.08, 0.03, 0.07, 0.028, 0.028);
  put(smax(r - 0.235, Math.abs(wrap + 0.05) - 0.05, 0.05), "strap");
  put(Math.min(frame, bridge), "brass");
  put(Math.max(r - 0.19, Math.abs(wrap - 0.06) - 0.05), "glass");
  put(Math.max(Math.abs(dome - 0.025) - 0.02, Math.abs(y - 0.68 + 0.22 * (0.5 - z)) - 0.07, z - 0.5), "strap");
}

// ---------- Jacke und Halstuch ----------
const TORSO = { w: 1.52, y: -2.5, r: 0.45 },
  vee = [[-0.55, -1.5], [-0.2, -2.6], [0.02, -3.3], [0.24, -2.6], [0.55, -1.5]],
  LEATHER = [
    ...FOLDS,
    [-0.9, -2.7, -0.62, -2.2, 0.06, 0.1], [-1.5, -2.6, -1.72, -2.1, 0.05, 0.1], [1.15, -2.65, 1.42, -2.12, 0.06, -0.1],
    [0.95, -2.95, 0.55, -2.8, 0.06, -0.1], [-1.1, -2.6, -0.8, -2.05, 0.05, 0.09],
  ]; // Leder wirft mehr Falten

function body(x, y, z, put) {
  const T = torso(x, y, z, TORSO),
    zr = z + 0.36 - (y + 1.7) * 0.12,
    a = Math.atan2(x, zr),
    r = Math.sqrt(x * x + zr * zr);
  const knot =
    ell(r - 0.5 - 0.02 * Math.sin(a * 5), y + 1.78 + 0.12 * Math.cos(a), 0, 0.12, 0.19, 1) +
    0.014 * Math.sin((y + 0.1 * Math.sin(a * 3)) * 30 + a * 3);
  put(Math.min(knot, smax(T - 0.03 + 0.02 * Math.sin(x * 16 + y * 5), poly(x, y, vee), 0.03)) * 0.8, "scarf");
  put(smax(T - 0.08 + crease(x, y, LEATHER), -poly(x, y, vee), 0.04), "coat");
  // Lammfellkragen: dicker umgelegter Wulst, vorn offen
  let c = ell(r - 0.78 - 0.1 * Math.cos(a), y + 1.98 + 0.34 * Math.cos(a), 0, 0.21, 0.27, 1);
  c = smin(c, cap(Math.abs(x), y, z, 0.6, -2.2, 0.3, 0.3, -2.95, 0.6, 0.23, 0.16), 0.15);
  c = smax(c, 0.12 + 0.2 * clamp((y + 2.9) / 1.2, 0, 1) - Math.abs(x) - (z < 0 ? 9 : 0), 0.05);
  put((c + 0.035 * noise(x * 7, y * 7, z * 7)) * 0.8, "fleece");
}

export default {
  dims, head, body,
  pose: { yaw: 0.5, pitch: -0.1, roll: 0.1, S: 63, cx: 112, cy: 120, turn: 0.15, lean: -0.07, up: 0.22 },
  layers: {
    body: {
      skin: NECK,
      coat: { ...COAT, tol: 2.4 },
      fleece: { ...PALE, r: 3, tol: 2.5, min: 16 },
      scarf: { ...PALE, tol: 2.4, min: 12 },
    },
    head: {
      skin: FACE,
      hair: { t: [0.16, 0.34, 0.56, 0.8], base: 2, min: 3 },
      cap: { ...FELT, tol: 2.4, rim: true, under: 4.5, min: 8 },
      strap: { t: [0.16, 0.16, 0.5, 0.8], base: 2, tol: 2.5, min: 8 },
      brass: { ...METAL, tol: 2.4 },
      glass: { t: [-1, 0.3, 0.6, 0.8], base: 3, r: 1.2 },
    },
  },
};
