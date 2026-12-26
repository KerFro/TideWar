// Zeichnet Flächen nach: Höhenlinien eines Rasters und dazu passende glatte Kurven mit möglichst wenigen Punkten.

// ---------- Höhenlinien ----------
// Je Fall der vier Ecken eines Kästchens (oben links 8, oben rechts 4, unten rechts 2, unten links 1) die Strecken von
// Kante zu Kante; innen liegt immer auf derselben Seite. 5 und 10 sind mehrdeutig und hängen am Mittelwert.
const CASES = {
  1: "LB", 2: "BR", 3: "LR", 4: "RT", 6: "BT", 7: "LT", 8: "TL", 9: "TB", 11: "TR", 12: "RL", 13: "RB", 14: "BL",
  "5+": "LTRB", "5-": "LBRT", "10+": "TRBL", "10-": "TLBR",
};
/** Geschlossene Linien, an denen das Raster f den Wert iso kreuzt */
export function contours(f, w, h, iso) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1e3 : f[y * w + x] - iso),
    links = new Map(), // Kante → nächste Kante
    points = new Map(); // Kante → Punkt
  /** Schnittpunkt auf der Kante, die bei x, y nach rechts (down = 0) oder nach unten (down = 1) führt */
  const edge = (x, y, down) => {
    const k = (y + 1) * 2 * (w + 3) * 2 + (x + 1) * 2 + down;
    if (!points.has(k)) {
      const a = at(x, y),
        b = down ? at(x, y + 1) : at(x + 1, y),
        t = Math.max(0.02, Math.min(0.98, a / (a - b)));
      points.set(k, down ? [x + 0.5, y + t + 0.5] : [x + t + 0.5, y + 0.5]);
    }
    return k;
  };
  const side = {
    T: (x, y) => edge(x, y, 0),
    R: (x, y) => edge(x + 1, y, 1),
    B: (x, y) => edge(x, y + 1, 0),
    L: (x, y) => edge(x, y, 1),
  };
  for (let y = -1; y < h; y++)
    for (let x = -1; x < w; x++) {
      const v = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)],
        n = v.reduce((s, q) => s * 2 + (q > 0), 0),
        mid = v[0] + v[1] + v[2] + v[3] > 0 ? "+" : "-",
        s = CASES[n] || CASES[n + mid] || "";
      for (let i = 0; i < s.length; i += 2) links.set(side[s[i]](x, y), side[s[i + 1]](x, y));
    }
  const out = [],
    done = new Set();
  for (let k of links.keys()) {
    const line = [];
    for (; k !== undefined && !done.has(k); k = links.get(k)) {
      done.add(k);
      line.push(points.get(k));
    }
    if (line.length > 3) out.push(line);
  }
  return out;
}
/** Fläche einer geschlossenen Linie, mit Vorzeichen */
export const area = (l) => {
  let s = 0;
  for (let i = 0, j = l.length - 1; i < l.length; j = i++) s += l[j][0] * l[i][1] - l[i][0] * l[j][1];
  return s / 2;
};

// ---------- Kurven ----------
const unit = (x, y) => {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
};
/**
 * Nähert eine dichte geschlossene Linie durch eine quadratische B-Spline an: Zwischen den Mitten benachbarter
 * Stützpunkte läuft je ein Bogen, in SVG genügt dafür "t" mit zwei Zahlen. Es kommen Stützpunkte hinzu, bis die Kurve
 * überall nahe genug liegt, dann fallen die überflüssigen wieder weg.
 * tolAt(x, y) erlaubte Abweichung, corner ab diesem Winkel (Grad) bleibt eine Ecke stehen
 * Ergebnis: Liste der Stützpunkte, Ecken doppelt
 */
export function spline(l, tolAt, corner) {
  // Linie gleichmäßig abtasten: m Punkte X, Y mit erlaubter Abweichung T und Gewicht G
  const cum = [0];
  l.forEach((a, i) => {
    const b = l[(i + 1) % l.length];
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  });
  const L = cum[l.length],
    m = Math.max(12, Math.min(900, Math.round(L / 1.1))),
    [X, Y, T, G, turn, u] = Array.from({ length: 6 }, () => new Float64Array(m));
  for (let j = 0, i = 0; j < m; j++) {
    const s = (j / m) * L;
    while (cum[i + 1] < s) i++;
    const t = (s - cum[i]) / (cum[i + 1] - cum[i] || 1),
      a = l[i],
      b = l[(i + 1) % l.length];
    X[j] = a[0] + (b[0] - a[0]) * t;
    Y[j] = a[1] + (b[1] - a[1]) * t;
    T[j] = tolAt(X[j], Y[j]);
  }
  const strict = Math.min(...T);
  for (let j = 0; j < m; j++) G[j] = (strict / T[j]) ** 2;

  // Ecken: Stellen, an denen die Richtung über k Punkte am stärksten wechselt
  const k = Math.max(2, Math.round(4.5 / (L / m)));
  for (let j = 0; j < m; j++) {
    const a = (j - k + m * 4) % m,
      b = (j + k) % m,
      [ux, uy] = unit(X[j] - X[a], Y[j] - Y[a]),
      [vx, vy] = unit(X[b] - X[j], Y[b] - Y[j]);
    turn[j] = (Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy))) * 180) / Math.PI;
  }
  const isCorner = (j) => {
    if (m <= k * 4 || turn[j] < corner || T[j] > strict * 2) return false;
    for (let q = 1; q <= k + 1; q++) if (turn[(j + q) % m] > turn[j] || turn[(j - q + m) % m] >= turn[j]) return false;
    return true;
  };

  // Erste Stützpunkte { j Stelle auf der Linie, c Ecke, x, y }: die Ecken und gleichmäßig verteilt der Rest
  const node = (j, c = 0) => ({ j, c, x: X[j], y: Y[j] }),
    gap = (V, i) => (V.length == 1 ? m : (V[(i + 1) % V.length].j - V[i].j + m) % m), // Abstand zum nächsten
    wide = Math.max(6, Math.min(m / 4, 26 / (L / m))),
    corners = [...X.keys()].filter(isCorner).map((j) => node(j, 1));
  let V = [];
  if (corners.length)
    corners.forEach((v, i) => {
      V.push(v);
      const g = gap(corners, i),
        z = Math.max(g > 5 ? 1 : 0, Math.round(g / wide) - 1);
      for (let s = 1; s <= z; s++) V.push(node(Math.round(v.j + (g * s) / (z + 1)) % m));
    });
  else {
    const n = Math.max(4, Math.round(m / wide));
    for (let i = 0; i < n; i++) V.push(node(Math.round((i * m) / n) % m));
  }
  const count = (V) => V.length + V.filter((v) => v.c).length;
  while (count(V) < 4) V = V.flatMap((v, i) => [v, node(Math.round(v.j + gap(V, i) / 2) % m)]);

  // S: Reihenfolge der Stützpunkte im Spline, Ecken doppelt. u[j]: Stelle auf dem Spline, die zu Punkt j gehört
  const order = (V) => V.flatMap((v, i) => (v.c ? [i, i] : [i]));
  const seed = (V) => {
    const S = order(V),
      at = [];
    let i = 0;
    for (const v of V) {
      at.push([v.j, v.c ? i + 1 : i + 0.5]);
      i += v.c ? 2 : 1;
    }
    at.forEach(([j, u0], q) => {
      const u1 = at[(q + 1) % at.length][1] + (q == at.length - 1 ? S.length : 0),
        g = gap(V, q);
      for (let s = 0; s < g; s++) u[(j + s) % m] = (u0 + ((u1 - u0) * s) / g) % S.length;
    });
    return S;
  };
  /** Zu jedem Punkt die nächste Stelle auf dem Spline suchen: [größte Abweichung in erlaubten Einheiten, wo] */
  const project = (V, S) => {
    const n = S.length;
    let worst = 0,
      where = 0;
    for (let j = 0; j < m; j++) {
      let bd = 1e18,
        bu = u[j];
      const attempt = (i, t, w) => {
        const a = V[S[(i - 1 + n) % n]],
          b = V[S[i]],
          c = V[S[(i + 1) % n]],
          s = 1 - t,
          wa = (s * s) / 2,
          wc = (t * t) / 2,
          wb = 1 - wa - wc,
          d = (wa * a.x + wb * b.x + wc * c.x - X[j]) ** 2 + (wa * a.y + wb * b.y + wc * c.y - Y[j]) ** 2;
        if (d < bd) {
          bd = d;
          bu = w;
        }
      };
      const i0 = Math.floor(u[j]);
      for (let di = -1; di <= 1; di++) {
        const i = (i0 + di + n) % n;
        for (let q = 0; q <= 4; q++) attempt(i, q / 4, i + q / 4);
      }
      for (let r = 0, h = 0.125; r < 4; r++, h /= 2)
        for (const sg of [-1, 1]) {
          const w = (bu + sg * h + n) % n;
          attempt(Math.floor(w) % n, w - Math.floor(w), w);
        }
      u[j] = bu >= n ? bu - n : bu;
      const e = Math.sqrt(bd) / T[j];
      if (e > worst) {
        worst = e;
        where = j;
      }
    }
    return [worst, where];
  };
  /** Stützpunkte so verschieben, dass die Summe der Abweichungsquadrate am kleinsten wird */
  const solve = (V, S) => {
    const n = V.length,
      N = S.length,
      A = new Float64Array(n * n),
      bx = new Float64Array(n),
      by = new Float64Array(n);
    for (let j = 0; j < m; j++) {
      const i = Math.floor(u[j]) % N,
        t = u[j] - Math.floor(u[j]),
        s = 1 - t,
        wa = (s * s) / 2,
        wc = (t * t) / 2,
        id = [S[(i - 1 + N) % N], S[i], S[(i + 1) % N]],
        w = [wa, 1 - wa - wc, wc];
      for (let p = 0; p < 3; p++) {
        bx[id[p]] += G[j] * w[p] * X[j];
        by[id[p]] += G[j] * w[p] * Y[j];
        for (let q = 0; q < 3; q++) A[id[p] * n + id[q]] += G[j] * w[p] * w[q];
      }
    }
    // eine leichte Bindung an den alten Ort hält schlecht bestimmte Punkte ruhig
    for (let i = 0; i < n; i++) {
      const r = 0.02 + A[i * n + i] * 0.004;
      A[i * n + i] += r;
      bx[i] += r * V[i].x;
      by[i] += r * V[i].y;
    }
    for (let pass = 0; pass < 24; pass++)
      for (let i = 0; i < n; i++) {
        let sx = bx[i],
          sy = by[i];
        for (let q = 0; q < n; q++) {
          const a = A[i * n + q];
          if (q == i || !a) continue;
          sx -= a * V[q].x;
          sy -= a * V[q].y;
        }
        V[i].x = sx / A[i * n + i];
        V[i].y = sy / A[i * n + i];
      }
  };
  /** Bis zu times Mal zuordnen und verschieben, früher fertig, wenn die Abweichung unter stop liegt */
  const settle = (V, times, stop = 0) => {
    const S = seed(V);
    for (let i = 0; i < times && !(project(V, S)[0] <= stop && stop); i++) solve(V, S);
    return project(V, S);
  };

  // Stützpunkte ergänzen, jeweils dort, wo es am schlechtesten passt
  let [worst, j] = settle(V, 6);
  for (let round = 0; round < 70 && worst > 1; round++) {
    let i = 0,
      best = 1e9;
    V.forEach((v, q) => {
      const d = (j - v.j + m) % m;
      if (d < best) {
        best = d;
        i = q;
      }
    });
    const g = gap(V, i);
    if (best < 2 || g - best < 2) {
      // zu nah an einem vorhandenen: in die Mitte des Abschnitts, notfalls des vorigen
      if (g < 5) {
        i = (i - 1 + V.length) % V.length;
        if (gap(V, i) < 5) break;
      }
      j = Math.round(V[i].j + gap(V, i) / 2) % m;
    }
    V.splice(i + 1, 0, node(j));
    [worst, j] = settle(V, 4);
  }
  if (worst > 1) [worst] = settle(V, 10);

  // Überflüssige entfernen, die unauffälligsten zuerst
  const limit = Math.max(1, worst);
  for (let pass = 0; pass < 2; pass++) {
    const bulge = V.map((v, i) => {
      const a = V[(i - 1 + V.length) % V.length],
        b = V[(i + 1) % V.length],
        off = Math.abs((b.x - a.x) * (v.y - a.y) - (b.y - a.y) * (v.x - a.x));
      return [off / (Math.hypot(b.x - a.x, b.y - a.y) + 1), v];
    });
    let any = false;
    for (const [, v] of bulge.filter(([, v]) => !v.c).sort((a, b) => a[0] - b[0])) {
      if (count(V) <= 4) break;
      const rest = V.filter((q) => q !== v),
        copy = rest.map((q) => ({ ...q }));
      if (settle(copy, 5, limit * 0.98)[0] > limit) continue;
      rest.forEach((q, i) => Object.assign(q, copy[i]));
      V = rest;
      any = true;
    }
    if (!any) break;
  }
  settle(V, 3, limit);
  return order(V).map((i) => [V[i].x, V[i].y]);
}
/**
 * Stützpunkte P als Schrittliste in ganzen Zahlen, q Schritte je Einheit:
 * Anfang x y, erster Stützpunkt und erste Mitte vom Anfang aus, dann jede weitere Mitte von der vorigen aus.
 * Stützpunkte liegen auf geraden Zahlen, damit auch die Mitten ganze Zahlen sind.
 */
export function steps(P, q) {
  const E = P.map((p) => p.map((v) => Math.round((v * q) / 2) * 2)),
    M = E.map((p, i) => p.map((v, k) => (v + E[(i + 1) % E.length][k]) / 2)),
    [x, y] = M[M.length - 1],
    out = [x, y, E[0][0] - x, E[0][1] - y, M[0][0] - x, M[0][1] - y];
  for (let i = 1; i < M.length; i++) out.push(M[i][0] - M[i - 1][0], M[i][1] - M[i - 1][1]);
  return out;
}
