// Orrin Pell, Leuchtturmwärter: dichter weißer Bart, Strickmütze mit Umschlag, steifes Ölzeug
import { ell, cap, lock, poly, smin, smax, clamp, sst, dice } from "../lib/sdf.mjs";
import { torso, collar, crease } from "../lib/body.mjs";
import { FACE, NECK, COAT, FELT, PALE, METAL } from "../lib/figure.mjs";

const dims = {
  crW: 0.76, foW: 0.6, foD: 0.5, zyX: 0.47, zyY: -0.16, zyR: [0.21, 0.13, 0.25],
  goX: 0.45, goY: -0.7, jawR: 0.12, chX: 0.12, chY: -1.02, chZ: 0.62, chR: [0.18, 0.15, 0.17],
  muW: 0.31, muD: 0.3, muZ: 0.55, maX: 0.42, cheek: 0, fold: 0.03, brR: 0.09, brZ: 0.775, brY: 0.16,
  naZ: 0.77, noW: 0.135, noWing: 0.08, noR: 0.115, noZ: 1.08, noL: -0.36, noB: 0.07, noH: 0.03,
  eaS: 0, eyX: 0.315, eyR: 0.15, eyZ: 0.565, neR: 0.48, neZ: -0.24,
};

// ---------- Bart ----------
/** Strähnen von Kiefer und Kinn nach unten, in drei Reihen, leicht vom Wind bewegt */
const beard = (() => {
  const list = [],
    rnd = dice(21);
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 9; i++) {
      const a = -1.5 + (3 * (i + (row % 2) * 0.5)) / 8.5,
        sx = Math.sin(a),
        k = [0.6, 0.5, 0.36][row],
        y = [-0.42 + 0.2 * Math.abs(sx), -0.8 + 0.22 * Math.abs(sx), -1.12 + 0.24 * Math.abs(sx)][row];
      if (row < 1 && Math.abs(a) < 0.75) continue; // Mund frei lassen
      const s = [sx * k, y, -0.02 + Math.cos(a) * (0.62 + 0.04 * row)],
        L = [0.85, 0.85, 0.7][row] * (0.85 + rnd() * 0.3) * (1 - 0.2 * Math.abs(sx));
      const bend = [s[0] * 1.2, s[1] - L * 0.45, s[2] + 0.14],
        tip = [s[0] * 0.8 - 0.08, s[1] - L, s[2] * 0.86 + 0.12];
      list.push(lock(s, bend, tip, 0.17, 0.02));
    }
  return list;
})();
/** Schnurrbart; eine eigene Lage, damit er sich mit dem Mund heben kann */
const tash = [lock([0, -0.45, 0.98], [0, -0.58, 1.08], [0.01, -0.8, 1.0], 0.13, 0.05)];
for (const s of [-1, 1])
  for (const [t, L] of [[0.1, 0.36], [0.36, 0.44], [0.66, 0.5], [1, 0.44]])
    tash.push(
      lock(
        [s * (0.02 + 0.2 * t), -0.47 - 0.02 * t, 0.97 - 0.12 * t],
        [s * (0.16 + 0.24 * t), -0.56 - 0.02 * t, 1.02 - 0.16 * t],
        [s * (0.16 + 0.38 * t), -0.46 - L + 0.12 * t * t, 0.9 - 0.28 * t],
        0.115 - 0.02 * t,
        0.015
      )
    );

function head(x, y, z, put, skull) {
  put(skull, "skin");
  // Backenbart als Verbindung zur Mütze, Kinn und Mundpartie, dann die Strähnen
  const wavy = 0.012 * Math.sin(y * 24 + z * 14);
  let b = smax(ell(Math.abs(x) - 0.6, y + 0.22, z - 0.05, 0.17, 0.62, 0.3), y - 0.2, 0.08) + wavy;
  b = smin(b, ell(x + 0.03, y + 1.12, z - 0.3, 0.46, 0.52, 0.36), 0.16);
  b = smin(b, ell(x, y + 0.88, z - 0.74, 0.27, 0.17, 0.17), 0.12);
  for (const l of beard) b = smin(b, l(x, y, z, b), 0.09);
  put(b, "beard");
  let q = 9;
  for (const l of tash) q = smin(q, l(x, y, z, q), 0.055);
  put(q, "tash");
  // Strickmütze mit umgeschlagenem Rand; ty ist die Höhe über der schrägen Unterkante
  const rib = 0.026 * Math.cos(Math.atan2(x, z + 0.1) * 24),
    ty = y - 0.32 - 0.05 * z;
  const knit = smax(ell(x, y - 0.36, z + 0.16, 0.8, 0.98, 1.03) - rib, 0.18 - ty, 0.05);
  put(smin(knit, ell(x + 0.05, y - 1.3, z + 0.3, 0.3, 0.16, 0.3) - rib, 0.2), "cap");
  put(smax(ell(x, y - 0.36, z + 0.14, 0.86, 1.0, 1.08) - rib * 1.3, Math.abs(ty - 0.19) - 0.17, 0.07), "cuff");
}

// ---------- Ölzeug ----------
const TORSO = { w: 1.62, y: -2.44, r: 0.5, fat: 0.05 },
  STIFF = [
    [-1.05, -2.95, -1.2, -2.0, 0.12, 0.2], [-0.95, -2.9, -0.5, -2.3, 0.1, 0.18], [-1.4, -2.75, -1.75, -2.2, 0.08, 0.16],
    [1.05, -2.95, 1.15, -2.1, 0.12, -0.2], [1.0, -2.85, 0.6, -2.4, 0.09, -0.17], [1.4, -2.8, 1.7, -2.2, 0.09, -0.17],
  ], // steife breite Falten
  COLLAR = {
    r0: 0.8, r1: 0.92, flare: 0.05, y0: -2.75, y1: -1.35, w: 0.05,
    top: (th) => -1.36 + 0.14 * sst(1.4, 3, th) - 0.12 * Math.exp(-((th / 0.5) ** 2)),
    open: (t) => 0.12 + 0.34 * clamp(t, 0, 1),
  },
  flap = [[-0.3, -2.0], [0.34, -2.0], [0.36, -4], [-0.32, -4]]; // Sturmklappe

function body(x, y, z, put) {
  const T = torso(x, y, z, TORSO),
    inside = Math.hypot(x, z + 0.38) < 0.8 + 0.14 * clamp((y + 2.3) / 0.95, 0, 1);
  put(T - 0.08 + crease(x, y, STIFF), "coat");
  put(collar(x, y, z, COLLAR), inside ? "lining" : "coat");
  put(smax(T - 0.14, poly(x, y, flap), 0.03), "coat");
  for (const by of [-2.5, -2.95]) {
    const bz = 0.42 - 0.1 * (by + 2.5); // Knebel
    put(cap(x, y, z, -0.34, by + 0.03, bz, 0.36, by - 0.03, bz, 0.045, 0.045), "wood");
  }
  put(ell(x, y + 1.95, z + 0.95, 1.0, 0.42, 0.4) + 0.03 * Math.sin(x * 9), "coat"); // Kapuze im Nacken
}

const KNIT = { t: [0.16, 0.36, 0.6, 0.86], base: 2, rim: true, under: 4.5 };
export default {
  dims, head, body,
  pose: { yaw: 0.46, pitch: 0.02, roll: 0.05, S: 61, cx: 116, cy: 116, turn: -0.12, lean: 0.06, up: 0.3 },
  layers: {
    body: {
      skin: NECK,
      lining: { t: [0.14, 0.34, 0.6, 0.6], base: 1, tol: 2.4 },
      coat: { ...COAT, tol: 2.4 },
      wood: METAL,
    },
    head: {
      skin: FACE,
      beard: { ...FELT, tol: 2.3, rim: true, under: 4.5, min: 6 },
      cap: { ...KNIT, r: 2, min: 8 },
      cuff: { ...KNIT, r: 1.8, min: 6, pal: "cap" },
      tash: { ...PALE, min: 8, pal: "beard" },
    },
  },
};
