// Abstandsfelder: Jede Form sagt für einen Punkt (x, y, z), wie weit er von ihr entfernt ist, innen negativ.
// Maß: 1 = 10 cm. smin verschmilzt zwei Formen, smax schneidet sie, smax(a, -b, k) nimmt b aus a heraus.

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const len = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
/** Weicher Übergang von 0 (bei a) nach 1 (bei b) */
export const sst = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------- Verbinden ----------
/** Vereinigung, die Fuge auf der Breite k verrundet */
export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** Schnitt, die Kante auf der Breite k verrundet */
export const smax = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};

// ---------- Körper ----------
/** Ellipsoid mit den Halbachsen a, b, c */
export const ell = (x, y, z, a, b, c) => {
  const u = x / a,
    v = y / b,
    w = z / c,
    k0 = Math.sqrt(u * u + v * v + w * w),
    p = u / a,
    q = v / b,
    r = w / c,
    k1 = Math.sqrt(p * p + q * q + r * r);
  return k1 < 1e-9 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1;
};
/** Kapsel von a nach b, die Dicke läuft von r1 nach r2 */
export const cap = (x, y, z, ax, ay, az, bx, by, bz, r1, r2) => {
  const px = x - ax,
    py = y - ay,
    pz = z - az,
    dx = bx - ax,
    dy = by - ay,
    dz = bz - az;
  let t = (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - dx * t,
    ey = py - dy * t,
    ez = pz - dz * t;
  return Math.sqrt(ex * ex + ey * ey + ez * ez) - (r1 + (r2 - r1) * t);
};
/** Quader mit den halben Kanten a, b, c, um r verrundet */
export const box = (x, y, z, a, b, c, r = 0) => {
  const q = Math.abs(x) - a + r,
    w = Math.abs(y) - b + r,
    e = Math.abs(z) - c + r,
    u = Math.max(q, 0),
    v = Math.max(w, 0),
    s = Math.max(e, 0);
  return Math.sqrt(u * u + v * v + s * s) + Math.min(Math.max(q, w, e), 0) - r;
};
/** Zylinder längs y: Halbmesser r, halbe Höhe h, Kante um e verrundet */
export const cyl = (x, y, z, r, h, e = 0) => {
  const a = Math.sqrt(x * x + z * z) - r + e,
    b = Math.abs(y) - h + e,
    u = Math.max(a, 0),
    v = Math.max(b, 0);
  return Math.min(Math.max(a, b), 0) + Math.sqrt(u * u + v * v) - e;
};
/** Quadratische Kurve A B C in n Abschnitten: [Abstand, Stelle auf der Kurve 0..1] */
export const bez = (x, y, z, A, B, C, n = 10) => {
  let best = 1e9,
    at = 0,
    px = A[0],
    py = A[1],
    pz = A[2];
  for (let i = 1; i <= n; i++) {
    const t = i / n,
      s = 1 - t,
      qx = s * s * A[0] + 2 * s * t * B[0] + t * t * C[0],
      qy = s * s * A[1] + 2 * s * t * B[1] + t * t * C[1],
      qz = s * s * A[2] + 2 * s * t * B[2] + t * t * C[2],
      dx = qx - px,
      dy = qy - py,
      dz = qz - pz,
      h = clamp(((x - px) * dx + (y - py) * dy + (z - pz) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1),
      ex = x - px - dx * h,
      ey = y - py - dy * h,
      ez = z - pz - dz * h,
      e = ex * ex + ey * ey + ez * ez;
    if (e < best) {
      best = e;
      at = (i - 1 + h) / n;
    }
    px = qx;
    py = qy;
    pz = qz;
  }
  return [Math.sqrt(best), at];
};
/**
 * Haarsträhne A B C, die von r1 nach r2 spitz zuläuft. Liefert eine Form f(x, y, z, d): Liegt der Punkt weiter weg als
 * das bisher nächste d, genügt eine grobe Antwort.
 */
export const lock = (A, B, C, r1, r2 = 0.01) => {
  const cx = (A[0] + B[0] + C[0]) / 3,
    cy = (A[1] + B[1] + C[1]) / 3,
    cz = (A[2] + B[2] + C[2]) / 3,
    R = Math.max(...[A, B, C].map((p) => Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz))) + r1;
  return (x, y, z, d) => {
    const far = len(x - cx, y - cy, z - cz) - R;
    if (far > d + 0.08) return far;
    const [q, t] = bez(x, y, z, A, B, C, 7);
    return q - (r1 + (r2 - r1) * t * t) * (1 - 0.35 * (1 - t) * (1 - t));
  };
};

// ---------- Umrisse in der Ebene ----------
/** Vieleck p = [[x, y], …], innen negativ */
export const poly = (x, y, p) => {
  let d = 1e9,
    s = 1;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const ex = p[j][0] - p[i][0],
      ey = p[j][1] - p[i][1],
      wx = x - p[i][0],
      wy = y - p[i][1],
      h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1),
      bx = wx - ex * h,
      by = wy - ey * h,
      e = bx * bx + by * by,
      above = y >= p[i][1],
      below = y < p[j][1],
      left = ex * wy > ey * wx;
    if (e < d) d = e;
    if ((above && below && left) || (!above && !below && !left)) s = -s;
  }
  return s * Math.sqrt(d);
};
/** Stern mit n Zacken als Vieleck: R Spitzen, r Kerben */
export const star = (n, R, r) =>
  Array.from({ length: n * 2 }, (_, i) => {
    const a = Math.PI / 2 + (i * Math.PI) / n,
      q = i % 2 ? r : R;
    return [q * Math.cos(a), q * Math.sin(a)];
  });
/** Knopf auf einer Fläche mit dem Abstand T: Mitte bei a = b = 0, Halbmesser r, Höhe h */
export const disc = (T, a, b, r, h, e = 0.03) => smax(T - h, Math.hypot(a, b) - r, e);

// ---------- Drehen ----------
/** Drehung als Matrix: yaw um y (Blick zur Seite), pitch um x (nicken), roll um z (neigen) */
export const rot = (yaw, pitch, roll) => {
  const [a, b, c] = [yaw, pitch, roll].map(Math.cos),
    [d, e, f] = [yaw, pitch, roll].map(Math.sin),
    mul = (p, q) =>
      p.map((_, i) => {
        const r = i - (i % 3);
        return p[r] * q[i % 3] + p[r + 1] * q[3 + (i % 3)] + p[r + 2] * q[6 + (i % 3)];
      });
  return mul([c, -f, 0, f, c, 0, 0, 0, 1], mul([1, 0, 0, 0, b, -e, 0, e, b], [a, 0, d, 0, 1, 0, -d, 0, a]));
};
/** Punkt aus der Welt in das mit R gedrehte System holen */
export const turn = (R, x, y, z) => [
  R[0] * x + R[3] * y + R[6] * z,
  R[1] * x + R[4] * y + R[7] * z,
  R[2] * x + R[5] * y + R[8] * z,
];

// ---------- Zufall ----------
/** Zufallszahlen 0..1 mit festem Anfang, damit jeder Bau dasselbe ergibt */
export const dice = (s) => () => {
  s = (s * 16807) % 2147483647;
  return s / 2147483647;
};
/** Weiches Rauschen von -1 bis 1 */
export const noise = (x, y, z) => {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z),
    [a, b, c] = [x - i, y - j, z - k].map((t) => t * t * (3 - 2 * t)),
    at = (p, q, r) => {
      const s = Math.sin((p + q * 57 + r * 113) * 127.1) * 43758.5453;
      return s - Math.floor(s);
    },
    row = (q, r) => mix(at(i, q, r), at(i + 1, q, r), a);
  return mix(mix(row(j, k), row(j + 1, k), b), mix(row(j, k + 1), row(j + 1, k + 1), b), c) * 2 - 1;
};
