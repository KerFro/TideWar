// Admiral Maren Holt: kurzes graues Haar im Wind, Mantel mit hochgeschlagenem Kragen, Fernglas am Riemen
import { ell, cap, box, cyl, disc, lock, poly, len, smin, smax, clamp, sst, dice } from "../lib/sdf.mjs";
import { torso, collar, patch, crease, FOLDS } from "../lib/body.mjs";
import { FACE, NECK, METAL } from "../lib/figure.mjs";

const dims = {
  crW: 0.735, foW: 0.57, foD: 0.51, zyX: 0.44, zyY: -0.19, zyR: [0.2, 0.13, 0.24],
  goX: 0.4, goY: -0.66, jawR: 0.105, chX: 0.08, chY: -1.0, chZ: 0.62, chR: [0.14, 0.13, 0.15],
  muW: 0.29, muD: 0.29, maX: 0.4, cheek: 0.01, fold: 0.012, brR: 0.045, brZ: 0.755,
  noW: 0.095, noR: 0.072, noZ: 1.0, noL: -0.32, noH: 0.012, noB: 0.054, noWing: 0.06,
  eaS: 0.84, eyR: 0.16, eyZ: 0.575, neR: 0.4, neZ: -0.24,
};

// ---------- Haar ----------
const hairline = [
  [0.64, 0.8], [0.42, 0.68], [0.29, 0.44], [0.17, 0.12], [0.06, -0.12], [-0.07, 0.0], [-0.22, 0.04], [-0.34, -0.32],
  [-0.72, -0.72], [-1.5, -0.8], [-1.5, 1.7], [0.7, 1.7],
]; // Haaransatz von der Seite: [z, y]
/** Breite Strähnen, vom Wind nach links hinten getragen */
const locks = (() => {
  const list = [],
    rnd = dice(11),
    wind = [-0.7, 0.16, -0.7],
    mid = [0, 0.3, -0.14];
  /** ph Länge und el Breite auf dem Schädel, L wie lang, li wie weit abstehend, r Dicke, drop Fall des Endes */
  const add = (ph, el, L, li, r, drop = 0.1) => {
    const c = Math.cos(el),
      s = [Math.sin(ph) * c * 0.735, 0.3 + Math.sin(el) * 0.85, -0.14 + Math.cos(ph) * c * 0.96],
      out = [(s[0] - mid[0]) / 0.54, (s[1] - mid[1]) / 0.72, (s[2] - mid[2]) / 0.92],
      ol = Math.hypot(...out),
      n = out.map((v) => v / ol),
      wn = wind[0] * n[0] + wind[1] * n[1] + wind[2] * n[2],
      flow = wind.map((v, i) => v - wn * n[i] * 0.92),
      fl = Math.hypot(...flow) || 1,
      f = flow.map((v) => v / fl);
    const bend = s.map((v, i) => v + f[i] * L * 0.45 + n[i] * li * 1.7),
      tip = s.map((v, i) => v + f[i] * L + n[i] * li * 0.9 - (i == 1 ? drop * L : 0));
    list.push(lock(s, bend, tip, r, 0.014));
  };
  for (const [ph, el, L, li, r, drop] of [
    // Ansatz über der Stirn, von der abgewandten zur zugewandten Seite
    [0.98, 0.42, 0.42, 0.1, 0.1], [0.74, 0.56, 0.5, 0.14, 0.12], [0.44, 0.66, 0.62, 0.2, 0.14],
    [0.12, 0.7, 0.7, 0.24, 0.15], [-0.22, 0.68, 0.7, 0.2, 0.15], [-0.54, 0.58, 0.62, 0.14, 0.13],
    [-0.82, 0.42, 0.54, 0.1, 0.12], [-1.02, 0.2, 0.5, 0.07, 0.1, 0.25], [-1.14, -0.04, 0.44, 0.06, 0.085, 0.45],
    // Oberkopf
    [0.9, 0.9, 0.66, 0.18, 0.15], [0.3, 1.0, 0.72, 0.24, 0.16], [-0.4, 0.98, 0.76, 0.2, 0.16],
    [-0.95, 0.76, 0.7, 0.14, 0.15], [-1.25, 0.46, 0.62, 0.1, 0.13], [-1.35, 0.16, 0.54, 0.08, 0.12, 0.25],
    // Hinterkopf: Hier fliegen die Spitzen
    [1.9, 1.15, 0.8, 0.24, 0.15, 0.1], [-1.6, 1.16, 0.9, 0.24, 0.15, 0], [-1.75, 0.8, 0.95, 0.2, 0.13, -0.12],
    [-1.8, 0.45, 0.94, 0.17, 0.12, -0.2], [-1.7, 0.1, 0.78, 0.13, 0.12, 0.02], [-1.8, -0.26, 0.62, 0.11, 0.11, 0.14],
    [-2.3, 0.62, 0.9, 0.2, 0.12, -0.1], [-2.3, 0.2, 0.86, 0.17, 0.11, -0.05], [-2.3, -0.22, 0.66, 0.14, 0.1, 0.1],
  ])
    add(ph + (rnd() - 0.5) * 0.08, el + (rnd() - 0.5) * 0.06, L * (0.92 + rnd() * 0.2), li, r, drop);
  // lose Strähnen
  list.push(
    lock([-0.3, 0.82, 0.6], [-0.42, 0.92, 0.74], [-0.56, 0.6, 0.66], 0.045, 0.01),
    lock([-0.62, 0.6, -0.7], [-1.0, 0.86, -0.9], [-1.42, 0.72, -0.9], 0.05, 0.008),
    lock([-0.6, 0.2, -0.8], [-1.05, 0.34, -1.0], [-1.45, 0.26, -0.95], 0.05, 0.008)
  );
  return list;
})();

function head(x, y, z, put, skull) {
  put(skull, "skin");
  let h = smax(ell(x, y - 0.32, z + 0.16, 0.78, 0.9, 1.0), poly(z, y, hairline), 0.06);
  for (const l of locks) h = smin(h, l(x, y, z, h), 0.07);
  put(h, "hair");
  put(len(x + 0.77, y + 0.47, z + 0.02) - 0.035, "brass"); // Ohrring
}

// ---------- Mantel ----------
const TORSO = { w: 1.56, y: -2.5, r: 0.45 },
  folds = FOLDS.slice(0, 5),
  vee = [[-0.5, -1.7], [-0.12, -2.8], [0.08, -3.15], [0.36, -2.5], [0.5, -1.7]], // Ausschnitt
  lapL = [
    [-0.36, -1.95], [-0.86, -2.2], [-1.14, -2.4], [-0.96, -2.56], [-1.02, -2.66], [0.05, -3.6], [0.2, -3.6],
    [-0.1, -2.7],
  ], // Revers
  lapR = lapL.map(([a, b]) => [-a, b]),
  buttons = [[0.7, -2.62], [0.72, -3.0], [-0.72, -2.7]],
  COLLAR = {
    r0: 0.66, r1: 0.94, flare: 0.08, y0: -2.15, y1: -1.05,
    top: (th, x) => (x < 0 ? -1.12 : -1.24) + 0.2 * Math.exp(-(((th - 0.86) / 0.34) ** 2)) + 0.12 * sst(1.8, 3.1, th),
    open: (t, x) => 0.24 + (x < 0 ? 0.46 : 0.5) * clamp(t, 0, 1),
  };
function coat(x, y, z, put, neck) {
  const T = torso(x, y, z, TORSO),
    ax = Math.abs(x);
  // Rollkragen mit Rippen, darunter der Pullover im Ausschnitt
  const zr = z + 0.34 - (y + 1.7) * 0.12,
    q = Math.sqrt(x * x + zr * zr) / (1 + 0.018 * Math.sin(Math.atan2(x, zr) * 24)),
    roll = smax(ell(q - 0.42, y + 1.8, 0, 0.2, 0.3, 1), 0.3 - q, 0.05);
  put(Math.min(roll, smax(T - 0.02, poly(x, y, vee), 0.02), smax(neck - 0.06, y + 1.8, 0.03)) * 0.85, "wool");
  put(smax(T - 0.05 + crease(x, y, folds), -poly(x, y, vee), 0.03), "coat");
  put(Math.min(patch(T, x, y, lapL, 0.13), patch(T, x, y, lapR, 0.105)), "coat");
  // Schulterklappen mit zwei Streifen, Knöpfe
  const strap = smax(T - 0.115, box(ax - 1.28, 0, z + 0.42, 0.42, 9, 0.2, 0.05), 0.02),
    stripe = Math.abs(ax - 1.5) < 0.045 || Math.abs(ax - 1.36) < 0.045;
  put(smax(strap, -2.6 - y, 0.05), stripe ? "coat" : "brass");
  for (const [bx, by] of buttons) put(disc(T, x - bx, y - by, 0.085, 0.13, 0.05), "brass");
  // Fernglas am Riemen
  const mx = Math.abs(x + 0.06),
    fx = mx - 0.2,
    fy = y + 2.62,
    fz = z - 0.78;
  put(cyl(fx, fy + 0.2, fz, 0.165, 0.34, 0.03), "black");
  put(cyl(fx, fy - 0.17, fz, 0.185, 0.06, 0.02), "brass");
  put(cyl(x + 0.06, fy + 0.1, fz, 0.07, 0.2, 0.02), "black");
  put(cap(mx, y, z, 0.36, -2.5, 0.7, 0.62, -1.9, 0.3, 0.035, 0.035), "black");
}
function body(x, y, z, put, part, neck) {
  if (part != "front") coat(x, y, z, put, neck);
  // Der Kragen: Seine linke Hälfte liegt vor dem Kopf (Lage "front"), der Rest dahinter
  const c = collar(x, y, z, COLLAR),
    side = Math.max(x, -0.3 - z),
    zc = z + 0.38 - (y + 1.9) * 0.12,
    inside = Math.sqrt(x * x + zc * zc) < 0.66 + 0.28 * clamp((y + 2.15) / 1.1, 0, 1) + 0.03;
  put(part == "all" ? c : Math.max(c, part == "front" ? side : -side), inside ? "lining" : "coat");
}

export default {
  dims, head, body,
  pose: { yaw: 0.46, pitch: -0.03, roll: -0.06, S: 62, cx: 114, cy: 116, turn: -0.26, lean: 0.05, up: 0.22 },
  layers: {
    body: {
      skin: NECK,
      coat: {
        t: [0.1, 0.26, 0.5, 0.86], base: 3, r: 2.6, tol: 2.9, rim: true, under: 4.5, min: 8,
        tmin: [60, 130, 260, 700, 2500],
      },
      lining: { t: [0.16, 0.3], base: 1, tol: 2.4, tmin: [40, 3, 40] },
      wool: { t: [0.2, 0.2, 0.44, 0.7], base: 3, r: 2.6, tol: 2.6, min: 12, tmin: [24, 12, 40, 12, 30] },
      brass: { ...METAL, r: 1.5, tol: 2.4, min: 26, tmin: [14, 26, 22, 26, 16] },
      black: { t: [0.1, 0.34, 0.66, 0.66], base: 1, r: 1.8, tol: 2.8, min: 8, tmin: [14, 8, 24, 8, 24] },
    },
    head: {
      skin: FACE,
      hair: {
        t: [0.14, 0.32, 0.54, 0.78], base: 3, r: 3.7, tol: 2.6, rim: true, under: 4.5, min: 16,
        tmin: [50, 50, 80, 16, 40],
      },
      brass: { ...METAL, r: 1, min: 0.5 },
    },
    front: {
      coat: { t: [0.1, 0.24, 0.46, 0.88], base: 2, tol: 2.6 },
      lining: { t: [0.16, 0.3], base: 1, tol: 2.4 },
    },
  },
};
