// Strahlrechner: schickt durch jeden Bildpunkt Strahlen auf die Figur und merkt sich Stoff, Licht und Schatten.

export const PX = 2; // Strahlen je Bildpunkt, waagerecht und senkrecht
export const PAD = 6; // Bildpunkte Rand ringsum, damit Flächen erst außerhalb des Bildes enden
export const W = (240 + 2 * PAD) * PX;
export const H = (280 + 2 * PAD) * PX;
const CAM = 16; // Abstand der Kamera von der Augenlinie, derselbe Wert steht in lens() der Vorlage

/** Werte je Strahl: Nummer des Stoffs (-1 = daneben), Neigung nach oben, Licht, Schatten (0 = dunkel), freier Himmel */
export const F = 5;
export const image = () => new Float32Array(new SharedArrayBuffer(W * H * F * 4));

const unit = (v) => v.map((x) => x / Math.hypot(...v));

/** Rechnet die Zeilen from bis to des Bildes out; scene kommt aus field() in figure.mjs, mats nennt die Stoffe */
export function march({ map, all, mat, key, soft, pose }, mats, out, from, to) {
  const { S } = pose,
    cx = pose.cx + PAD,
    cy = pose.cy + PAD,
    K = unit(key);
  for (let y = from; y < to; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * F,
        X = ((x + 0.5) / PX - cx) / S,
        Y = -((y + 0.5) / PX - cy) / S,
        l = Math.sqrt(X * X + Y * Y + CAM * CAM),
        dx = X / l,
        dy = Y / l,
        dz = -CAM / l;
      // den Strahl entlang, immer so weit, wie sicher nichts im Weg ist
      let t = CAM - 3,
        d = 0;
      for (let i = 0; i < 120; i++) {
        d = map(dx * t, dy * t, CAM + dz * t);
        if (d < 0.0015) break;
        t += d * 0.75;
        if (t > CAM + 3) break;
      }
      if (!(d < 0.0015) && !(d < 0.01 && t < CAM + 3)) {
        out[o] = -1;
        continue;
      }
      const qx = dx * t,
        qy = dy * t,
        qz = CAM + dz * t;
      map(qx, qy, qz);
      const m = mats.indexOf(mat());
      if (m < 0) throw new Error(`Der Stoff "${mat()}" fehlt in layers`);
      // Richtung der Fläche aus sechs Nachbarpunkten
      const e = 0.006;
      let nx = map(qx + e, qy, qz) - map(qx - e, qy, qz),
        ny = map(qx, qy + e, qz) - map(qx, qy - e, qz),
        nz = map(qx, qy, qz + e) - map(qx, qy, qz - e);
      const n = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= n;
      ny /= n;
      nz /= n;
      // Winkel: Wo ringsum etwas nah ist, kommt wenig Himmelslicht an
      let near = 0,
        w = 1;
      for (let i = 1; i <= 5; i++) {
        const h = 0.05 * i;
        near += w * (h - Math.min(h, all(qx + nx * h, qy + ny * h, qz + nz * h)));
        w *= 0.75;
      }
      // Schatten: Strahl zum Licht, knapp vorbei gibt Halbschatten
      const lit = nx * K[0] + ny * K[1] + nz * K[2];
      let sh = 0;
      if (lit > 0) {
        sh = 1;
        for (let i = 0, s = 0.03; i < 48 && s <= 3.4; i++) {
          const h = all(qx + nx * 0.01 + K[0] * s, qy + ny * 0.01 + K[1] * s, qz + nz * 0.01 + K[2] * s);
          sh = Math.min(sh, 0.5 + (0.5 * h * soft) / s);
          if (sh <= 0) break;
          s += Math.max(0.02, Math.min(0.12, h));
        }
        sh = Math.max(0, Math.min(1, sh));
        sh = sh * sh * (3 - 2 * sh);
      }
      out[o] = m;
      out[o + 1] = ny;
      out[o + 2] = lit;
      out[o + 3] = sh;
      out[o + 4] = Math.max(0, Math.min(1, 1 - 1.6 * near));
    }
}
