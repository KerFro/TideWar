// Schirmmütze für Finch und Stahl: Deckel, Bund, Schirm und Biese in einem gekippten System.
import { ell, smin, smax, sst, rot, turn } from "./sdf.mjs";

const TOP = 0,
  BAND = 1,
  VISOR = 2,
  PIPING = 3; // Nummern der Teile, die Figur ordnet ihnen Stoffe zu
/**
 * at Mitte des Bundes am Kopf, pitch/roll Kippen, r Halbachsen des Bundes [seitlich, längs], h seine halbe Höhe
 * top Halbachsen des Deckels, ty/dx/dz seine Lage, front vorn hochgezogen, lean schief, soft/sph Beulen
 * vis Neigung des Schirms, vl seine Länge
 * Ergebnis: f(x, y, z, Schirmlänge 0..1) → [Abstand, Teil, x, y, z im System der Mütze]
 */
export function peaked(hat) {
  const { at, pitch, roll, r, h, top, ty, dx = 0, dz, front, lean = 0, soft = 0, sph = 1, vis, vl } = hat,
    [a, b] = r,
    T = rot(0, pitch, roll);
  return (x0, y0, z0, visor = 1) => {
    const [x, y, z] = turn(T, x0 - at[0], y0 - at[1], z0 - at[2]),
      q = Math.sqrt((x / a) ** 2 + (z / b) ** 2),
      out = (q - 1) * Math.min(a, b); // Abstand vom Bund nach außen
    let part = BAND,
      d = smax(out - 0.03 * (y / h), Math.abs(y) - h, 0.03);
    // Deckel: breiter Teller, vorn hochgezogen
    const lift = front * sst(-0.4, 1, z / b) + lean * x,
      dent = soft * Math.sin(3 * Math.atan2(x, z) + sph) * sst(0.5, 1, q);
    let t = ell(x - dx, y - h - ty - lift * 0.55 + dent, z - dz, top[0], top[1] + lift * 0.42, top[2]);
    t = smin(t, smax(out - 0.05 - (y - h) * 0.55, Math.abs(y - h - 0.08) - 0.1, 0.05), 0.1);
    if (t < d) {
      d = t;
      part = TOP;
    }
    const cord = Math.sqrt((out - 0.03) ** 2 + (y - h) ** 2) - 0.022;
    if (cord < d) {
      d = cord;
      part = PIPING;
    }
    // Schirm: gebogene Platte, setzt an der Unterkante des Bundes an und fällt nach vorn ab
    if (z > 0) {
      const th = Math.atan2(Math.abs(x / a), z / b),
        reach = vl * visor * Math.sqrt(Math.max(0, 1 - (th / 1.15) ** 2)),
        sy = y + h - 0.01 + Math.max(0, out) * Math.tan(vis) - 0.1 * Math.min(1, th) ** 2,
        v = smax(smax(Math.abs(sy) * 0.82 - 0.02, (out - reach) * 0.7, 0.015), -out - 0.06, 0.02);
      if (v < d) {
        d = v;
        part = VISOR;
      }
    }
    return [d * 0.8, part, x, y, z];
  };
}
