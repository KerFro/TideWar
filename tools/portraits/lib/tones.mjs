// Macht aus dem gerechneten Bild je Stoff einen Umriss und die Flächen seiner Tonstufen.
// Ablauf: Helligkeit → Stufen → Stufen beruhigen → je Stufe eine Fläche, die unter die später gezeichneten reicht.
// Ränder, die am Ende verdeckt sind, werden grob nachgezogen, sichtbare genau. So bleiben die Pfade kurz.
import { W, H, F, PX, PAD } from "./march.mjs";
import { contours, area, spline, steps } from "./trace.mjs";

export const GRID = 1.6; // Schritte je Bildpunkt, in denen die Punkte liegen; die Vorlage verkleinert mit scale(.625)

/** Angaben je Stoff mit den üblichen Werten (Flächen in Bildpunkten) */
const USUAL = {
  // t: aufsteigende Schwellen der Helligkeit, höchstens vier zwischen fünf Tönen; base: Ton des ganzen Umrisses
  tol: 2, // erlaubte Abweichung der Tonflächen: größer = weniger Punkte
  min: 3, // kleinere Umrisse fallen weg
  tmin: null, // kleinere Tonflächen fallen weg, Liste mit einem Wert je Ton; ohne Angabe 14
  r: 2.5, // Weichzeichner der Stufen: größer = ruhigere, rundere Flächen
  under: 3, // so weit reicht der Umriss unter später gezeichnete Stoffe (höchstens 4,5)
  amb: 0.13, // Grundlicht
  fall: null, // [y0, y1, Anteil]: von Bildhöhe y0 bis y1 dunkler werden
  rim: false, // Gegenlicht am rechten Rand, zeichnet die Vorlage
};

/** Weichzeichnen mit der Breite s */
function gauss(f, w, h, s) {
  const r = Math.ceil(s * 2.4),
    k = [];
  let n = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp((-i * i) / (2 * s * s));
    k.push(v);
    n += v;
  }
  const a = new Float32Array(w * h),
    b = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += k[i + r] * f[y * w + Math.max(0, Math.min(w - 1, x + i))];
      a[y * w + x] = v / n;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += k[i + r] * a[Math.max(0, Math.min(h - 1, y + i)) * w + x];
      b[y * w + x] = v / n;
    }
  return b;
}
/** Abstand jedes Punkts von der Maske, höchstens n Schritte (sonst 9999); val wird dabei nach außen fortgesetzt */
function grow(mask, w, h, n, val) {
  const d = new Int16Array(w * h).fill(9999),
    v = val && Float32Array.from(val),
    around = (i) => {
      const x = i % w;
      return [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w].filter((j) => j >= 0 && j < w * h);
    };
  let front = [];
  for (let i = 0; i < w * h; i++)
    if (mask[i]) {
      d[i] = 0;
      if (around(i).some((j) => !mask[j])) front.push(i);
    }
  for (let s = 1; s <= n && front.length; s++) {
    const next = [];
    for (const i of front)
      for (const j of around(i))
        if (d[j] == 9999) {
          d[j] = s;
          if (v) v[j] = v[i];
          next.push(j);
        }
    front = next;
  }
  return [d, v];
}
/** Was eine spätere Lage sicher verdeckt: ihre Treffer, um e Punkte geschrumpft */
function cover(img, e) {
  const [d] = grow(Uint8Array.from({ length: W * H }, (_, i) => img[i * F] < 0), W, H, e);
  return d.map((v) => v > e);
}

/**
 * Umriss und Tonflächen des Stoffs mit der Nummer m im Bild img.
 * use Angaben wie USUAL, later Bilder der späteren Lagen als [Bild, Rand in Bildpunkten]
 * Ergebnis: { tones: "0124", areas: [Umriss, Ton, Ton, …] }, jede Fläche eine Liste von Linien aus ganzen Zahlen
 */
export function tones(img, m, use, later) {
  const c = { ...USUAL, ...use },
    covers = later.map(([i, e]) => cover(i, e * PX));
  // Ausschnitt um den Stoff
  let x0 = W,
    y0 = H,
    x1 = 0,
    y1 = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (img[(y * W + x) * F] == m) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (x1 < x0) return null;
  x0 = Math.max(0, x0 - 14);
  y0 = Math.max(0, y0 - 14);
  const w = Math.min(W - 1, x1 + 14) - x0 + 1,
    h = Math.min(H - 1, y1 + 14) - y0 + 1,
    n = w * h,
    mask = new Uint8Array(n), // hier liegt der Stoff
    over = new Uint8Array(n), // hier liegt ein Stoff derselben Lage, der später gezeichnet wird
    hidden = new Uint8Array(n), // hier liegt eine spätere Lage
    light = new Float32Array(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        g = (y + y0) * W + x + x0,
        [k, up, lit, shadow, open] = img.subarray(g * F, g * F + F);
      if (covers.some((v) => v[g])) hidden[i] = 1;
      if (k > m) over[i] = 1;
      if (k != m) continue;
      mask[i] = 1;
      const L = Math.max(0, lit) * shadow * 0.85 + (c.amb + 0.12 * (0.5 + 0.5 * up)) * open,
        [f0, f1, part] = c.fall || [0, 1, 0];
      light[i] = L * (1 - part * Math.min(1, Math.max(0, ((y + y0) / PX - PAD - f0) / (f1 - f0))));
    }
  /** Linien um die Fläche f; slack sagt je Punkt, wievielmal gröber es dort sein darf */
  const outline = (f, min, tol, slack, corner) =>
    contours(gauss(f, w, h, 1), w, h, 0.5)
      .filter((l) => Math.abs(area(l)) > min * PX * PX)
      .map((l) => {
        const at = (x, y) => tol * slack[Math.min(h - 1, Math.max(0, y | 0)) * w + Math.min(w - 1, Math.max(0, x | 0))];
        return steps(spline(l, at, corner).map(([x, y]) => [x + x0 - PAD * PX, y + y0 - PAD * PX]), GRID / PX);
      });

  // ---------- Umriss ----------
  const [away] = grow(mask, w, h, 9),
    [toOver] = grow(over, w, h, 3),
    whole = new Float32Array(n),
    slack = new Float32Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    whole[i] = mask[i] || (over[i] && away[i] <= c.under * PX) ? 1 : 0;
    if ((toOver[i] < 3 && !mask[i]) || over[i] || hidden[i]) slack[i] = 4;
  }
  const areas = [outline(whole, c.min, 1.5, slack, 45)];

  // ---------- Stufen ----------
  // Helligkeit über den Rand hinaus fortsetzen, glätten, einteilen; dann gewinnt zweimal, was ringsum überwiegt
  const [dist, wide] = grow(mask, w, h, 12, light),
    smooth = gauss(wide, w, h, 1),
    count = c.t.length + 1;
  let level = new Uint8Array(n);
  for (let i = 0; i < n; i++) while (level[i] < count - 1 && smooth[i] > c.t[level[i]]) level[i]++;
  for (let pass = 0; pass < 2; pass++) {
    const best = new Float32Array(n).fill(-1),
      next = new Uint8Array(n);
    for (let k = 0; k < count; k++) {
      if (!level.includes(k)) continue;
      const g = gauss(Float32Array.from(level, (v) => (v == k ? 1 : 0)), w, h, c.r);
      for (let i = 0; i < n; i++)
        if (g[i] > best[i]) {
          best[i] = g[i];
          next[i] = k;
        }
    }
    level = next;
  }
  // erst vom Grundton abwärts die dunklen, dann aufwärts die hellen: Jede Fläche reicht unter die nächste
  const list = [];
  for (let k = c.base - 1; k >= 0; k--) list.push(k);
  for (let k = c.base + 1; k < count; k++) list.push(k);
  let drawn = "";
  for (const k of list) {
    const above = (i) => (k < c.base ? level[i] < k : level[i] > k),
      own = Uint8Array.from(level, (v, i) => v == k && dist[i] <= 9);
    if (own.reduce((s, v, i) => s + (v & mask[i]), 0) < 2 * PX * PX) continue;
    const [near] = grow(own, w, h, 10),
      f = Float32Array.from(own, (v, i) => (v || (above(i) && near[i] <= 9 && dist[i] <= 9) ? 1 : 0)),
      // genau muss es nur dort sein, wo der Rand an eine sichtbare Nachbarstufe grenzt
      [seen] = grow(Uint8Array.from(f, (v, i) => mask[i] && !v && !above(i) && !hidden[i]), w, h, 3),
      lines = outline(f, c.tmin ? c.tmin[k] : 14, c.tol, seen.map((v) => (v <= 2 ? 1 : 5)), 50);
    if (!lines.length) continue;
    areas.push(lines);
    drawn += k;
  }
  return { tones: drawn, areas };
}
