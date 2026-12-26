// Rumpf und Kleidung. Ursprung wie beim Kopf (Augenlinie), die Schultern liegen also bei y = -2,5.
import { ell, cap, poly, smin, smax, clamp } from "./sdf.mjs";

/** Rumpf mit Schultern: w Schulterbreite, y Höhe der Schultern, r Dicke der Arme, chest Brust, fat Umfang */
export function torso(x0, y, z, { w, y: sy, r, chest = 0, fat = 0 }) {
  const x = Math.sqrt(x0 * x0 + 0.001);
  let d = ell(x0, y + 3.7, z + 0.36, w * 0.86 + fat, 1.62, 0.92 + chest);
  d = smin(d, cap(x, y, z, 0.45, sy + 0.42, -0.46, w, sy, -0.44, r * 0.82, r), 0.4);
  return smin(d, cap(x, y, z, w + 0.06, sy - 0.05, -0.42, w + 0.3, sy - 1.7, -0.3, r * 1.02, r), 0.22);
}
/**
 * Stehkragen: Schale der Dicke w um den Hals, von y0 bis y1, Halbmesser r0 unten und r1 oben, flare weitet den Rand.
 * top(th, x): Höhe der Oberkante beim Winkel th (0 = vorn), open(t, x): halbe Öffnung als Winkel, t = 0 unten, 1 oben
 */
export function collar(x, y, z, { r0, r1, y0, y1, w = 0.035, flare = 0, top, open }) {
  const zc = z + 0.38 - (y + 1.9) * 0.12,
    r = Math.sqrt(x * x + zc * zc) + 1e-6,
    th = Math.atan2(Math.abs(x), zc),
    t = clamp((y - y0) / (y1 - y0), -0.3, 1.3),
    wall = r0 + (r1 - r0) * t + flare * t * t * t;
  let d = Math.abs(r - wall) * 0.94 - w;
  d = smax(d, y - top(th, x), 0.03);
  d = smax(d, (open(t, x) - th) * r, 0.03);
  return smax(d, y0 - y, 0.03);
}
/** Aufgesetzte Stofflage: hebt die Fläche mit dem Abstand d um h an, zugeschnitten nach dem Vieleck pts */
export const patch = (d, x, y, pts, h, e = 0.02) => smax(d - h, poly(x, y, pts), e);
/**
 * Falten: Kerben längs der Strecken [x1, y1, x2, y2, Tiefe, Breite], zum Ende hin schmaler. Eine Flanke ist steil, die
 * andere flach (das Vorzeichen der Breite wählt die Seite): Im Licht werden daraus scharfe Keile.
 */
export const crease = (x, y, list) => {
  let deep = 0;
  for (const [a, b, c, e, h, w] of list) {
    const dx = c - a,
      dy = e - b,
      l = Math.hypot(dx, dy),
      t = clamp(((x - a) * dx + (y - b) * dy) / (l * l), 0, 1),
      px = x - a - dx * t,
      py = y - b - dy * t,
      side = (dx * (y - b) - dy * (x - a)) / l,
      f = 1 - Math.hypot(px, py) / (Math.abs(w) * (1.05 - 0.75 * t) * (side * w > 0 ? 0.45 : 1.5));
    if (f > 0) deep = Math.max(deep, h * f * (1 - 0.5 * t));
  }
  return deep;
};
/** Übliche Falten eines Rocks: Ärmelnaht und Zug aus der Achsel, je Seite verschieden */
export const FOLDS = [
  [-1.0, -2.9, -1.12, -2.12, 0.1, 0.15],
  [-0.95, -2.85, -0.5, -2.42, 0.07, 0.13],
  [-1.3, -2.8, -1.62, -2.35, 0.06, 0.12],
  [1.02, -2.9, 1.08, -2.2, 0.1, -0.15],
  [0.98, -2.8, 0.62, -2.5, 0.06, -0.12],
  [1.36, -2.8, 1.6, -2.3, 0.07, -0.13],
  [1.25, -2.9, 1.3, -2.5, 0.05, -0.1],
];
