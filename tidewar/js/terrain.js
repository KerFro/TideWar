// Landschaft: Boden, Küsten, Wasser, Gezeiten, Bewuchs, Straßen und der Kartentisch darum.
//
// Zwei Hälften: Das Höhenmodell (relief) rechnet ohne WebGL und läuft auch in Node (tests/terrain.test.mjs).
// Darauf baut die Darstellung: ein Gitter, das seine Höhen aus der Textur tHeight liest, weitere Texturen mit
// Steigung, Verschattung und Werkstoffen, eine Wasserfläche und Stapel für alles, was darauf steht. Ändert sich das
// Gelände, werden nur Ausschnitte dieser Texturen neu gerechnet; Netze bleiben, wie sie sind.
//
//   Terrain.load(V) · sync(V) · frame(dt, env, cam) · cast() solid() water() · free()    siehe ARCHITEKTUR.md, 13.
//   Terrain.relief(V)    nur das Höhenmodell { h, skin, mat, sea, … }, ohne Zeichnen
//   Terrain.model(V)     wie load, aber ohne WebGL: Danach gehen h(), y(), at(); recast() rechnet Änderungen nach
//   Terrain.at(c, r, k)  Standort [x, y, z] der Einheit k im Feld; y(c, r, k) nur die Höhe
//   Terrain.map · box    Werte für env.map und das Feld box in GL.frame
const Terrain = (() => {
  const X = Math.sqrt(3),
    TIDE = 0.22, // Tidenhub ab Mittelwasser
    RES = 10, // Stützstellen je Längeneinheit
    RIM = 0.42, // Rand des Blocks außerhalb der Felder
    BASE = -1.9; // Unterkante des Blocks
  const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x),
    mix = (a, b, t) => a + (b - a) * t,
    ease = (a, b, x) => {
      const t = clamp((x - a) / (b - a));
      return t * t * (3 - 2 * t);
    };

  // ---------- Rauschen ----------
  const PERM = new Uint8Array(512),
    NX = new Float32Array(256),
    NZ = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    PERM[i] = i;
    NX[i] = Math.cos(i * 2.399963);
    NZ[i] = Math.sin(i * 2.399963);
  }
  for (let i = 255, s = 90210; i > 0; i--) {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    const j = (s >> 8) % (i + 1),
      t = PERM[i];
    PERM[i] = PERM[j];
    PERM[j] = t;
  }
  PERM.copyWithin(256, 0, 256);
  /** Gradientenrauschen mit Wellenlänge 1, etwa -0,7 … 0,7. */
  function gn(x, y) {
    const i = Math.floor(x),
      j = Math.floor(y),
      u = x - i,
      v = y - j,
      a = PERM[i & 255] + (j & 255),
      b = PERM[(i + 1) & 255] + (j & 255),
      p = PERM[a],
      q = PERM[b],
      r = PERM[a + 1],
      s = PERM[b + 1],
      su = u * u * u * (u * (u * 6 - 15) + 10),
      sv = v * v * v * (v * (v * 6 - 15) + 10),
      n0 = NX[p] * u + NZ[p] * v,
      n1 = NX[q] * (u - 1) + NZ[q] * v,
      n2 = NX[r] * u + NZ[r] * (v - 1),
      n3 = NX[s] * (u - 1) + NZ[s] * (v - 1),
      e = n0 + (n1 - n0) * su,
      f = n2 + (n3 - n2) * su;
    return e + (f - e) * sv;
  }
  /** Wie gn, aber mit Periode p kachelbar. */
  function tn(x, y, p) {
    const i = Math.floor(x),
      j = Math.floor(y),
      u = x - i,
      v = y - j,
      i0 = i % p,
      i1 = (i + 1) % p,
      j0 = j % p,
      j1 = (j + 1) % p,
      a = PERM[PERM[i0] + j0],
      b = PERM[PERM[i1] + j0],
      c = PERM[PERM[i0] + j1],
      d = PERM[PERM[i1] + j1],
      su = u * u * (3 - 2 * u),
      sv = v * v * (3 - 2 * v),
      e = NX[a] * u + NZ[a] * v,
      f = NX[b] * (u - 1) + NZ[b] * v,
      g = NX[c] * u + NZ[c] * (v - 1),
      h = NX[d] * (u - 1) + NZ[d] * (v - 1);
    return (e + (f - e) * su) * (1 - sv) + (g + (h - g) * su) * sv;
  }
  let GRAIN = null;
  /** Kleinrelief, kachelbar, zwei Bilder: 0 weicher Boden, 1 zerklüftetes Gestein. Steigung x, y · Höhe · Körnung | Klüfte. */
  function grain() {
    if (GRAIN) return GRAIN;
    const n = 256,
      C = 9,
      H = [new Float32Array(n * n), new Float32Array(n * n)],
      K = [new Float32Array(n * n), new Float32Array(n * n)];
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = x / n,
          v = y / n,
          q = y * n + x;
        let h = 0,
          l = 0;
        for (let k = 0, p = 6, a = 0.5; k < 5; k++, p *= 2, a *= 0.56) (l = tn(u * p, v * p, p)), (h += a * l);
        // Klüfte: Grenzen verzerrter Zellen
        const cx = u * C + 0.7 * tn(u * 8, v * 8, 8),
          cy = v * C + 0.7 * tn(u * 8 + 3, v * 8 + 5, 8),
          ix = Math.floor(cx),
          iy = Math.floor(cy);
        let d1 = 9,
          d2 = 9;
        for (let b = -1; b < 2; b++)
          for (let a = -1; a < 2; a++) {
            const i = (ix + a + C) % C,
              j = (iy + b + C) % C,
              dx = ix + a + hash(i, j, 70) - cx,
              dy = iy + b + hash(i, j, 71) - cy,
              d = dx * dx + dy * dy;
            if (d < d1) (d2 = d1), (d1 = d);
            else if (d < d2) d2 = d;
          }
        const c = ease(0, 0.16, Math.sqrt(d2) - Math.sqrt(d1));
        H[0][q] = h;
        H[1][q] = h + 0.16 * c;
        K[0][q] = 0.5 + 0.8 * l;
        K[1][q] = c;
      }
    const q = (v) => clamp(v, 0, 1) * 255;
    return (GRAIN = H.map((H, l) => {
      const o = new Uint8Array(n * n * 4);
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const k = y * n + x;
          o[k * 4] = q(0.5 + (H[y * n + ((x + 1) % n)] - H[y * n + ((x + n - 1) % n)]) * 2.6);
          o[k * 4 + 1] = q(0.5 + (H[((y + 1) % n) * n + x] - H[((y + n - 1) % n) * n + x]) * 2.6);
          o[k * 4 + 2] = q(0.45 + H[k] * 0.9);
          o[k * 4 + 3] = q(K[l][k]);
        }
      return o;
    }));
  }
  /** Fester Zufallswert 0..1 zu einem Feld. */
  const hash = (c, r, k = 0) => {
    let h = Math.imul(c + 101, 374761393) ^ Math.imul(r + 57, 668265263) ^ Math.imul(k + 7, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  /** Zufallsreihe mit festem Anfang. */
  const dice = (s) => () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ---------- Höhenmodell ----------
  // Jedes Feld hat eine Grundhöhe (bei Strand und Watt eine geneigte Ebene). Eine breite Glocke um jede Feldmitte
  // verteilt die fünf Untergründe, danach werden die Anteile geschärft: So laufen Küsten als weiche Bögen durch das
  // Raster und bleiben doch deutlich. Rauschen verbiegt vorher den Ort. Danach kommen Gipfel, Straßen, Hafenbecken.
  const DEEP = 0,
    SHAL = 1,
    FLAT = 2,
    BEACH = 3,
    LAND = 4,
    PAD = 5,
    HILL = 6;
  const kind = (t) =>
    "dO".includes(t.t)
      ? DEEP
      : t.t == "~"
        ? t.fl
          ? FLAT
          : SHAL
        : t.t == "b"
          ? BEACH
          : t.t == "m"
            ? HILL
            : t.t == "." || t.t == "f"
              ? LAND
              : PAD;
  const SOFT = 1.02, // Breite der Glocke: um 1 werden die Zacken einer Feldreihe zu einer geraden Linie
    PULL = [0, 0, 0.12, 0.1, 0.3, 0.46, 0.34], // Landfelder dehnen sich etwas aus
    DX = [0, 1, 2, 3, 4, 5].map((k) => X * Math.cos((k * Math.PI) / 3)),
    DZ = [0, 1, 2, 3, 4, 5].map((k) => X * Math.sin((k * Math.PI) / 3)),
    QUAY = 0.32, // Höhe der Kaimauern; ihr Fuß reicht damit bis unter Niedrigwasser
    DOCK = { x: 0.665, z0: -0.1, z1: 0.55, bed: -0.46 }; // Hafenbecken in der Südhälfte: Rand und Grund
  const isWet = (k) => k <= FLAT;

  /** Schritte zum nächsten Feld, für das src gilt (99 = keins). */
  function steps(W, H, src) {
    const T = Hex.topo(W, H),
      D = new Uint8Array(W * H).fill(99),
      q = [];
    for (let i = 0; i < W * H; i++) if (src(i)) q.push(i), (D[i] = 0);
    for (let k = 0; k < q.length; k++)
      for (let z = 1, n = T[q[k]]; z < n.length; z += 2) if (D[n[z]] == 99) (D[n[z]] = D[q[k]] + 1), q.push(n[z]);
    return D;
  }

  /** Höhenmodell der Karte V { W, H, G, seed, biome }. */
  function relief(V) {
    const W = V.W,
      H = V.H,
      ww = X * (W + 0.5),
      wh = 1.5 * (H - 1) + 2,
      nx = Math.round((ww + 2 * X) * RES),
      ny = Math.round((wh + 3) * RES),
      sx = (ww + 2 * X) / nx,
      sz = (wh + 3) / ny,
      n = nx * ny,
      E = (W + 4) * (H + 4),
      f = () => new Float32Array(E);
    const R = {
      W,
      H,
      ww,
      wh,
      nx,
      ny,
      sx,
      sz,
      x0: sx / 2 - X,
      z0: sz / 2 - 1.5,
      seed: (V.seed || 1) % 9973,
      biome: V.biome || "temperate",
      h: new Float32Array(n), // Bodenhöhe
      skin: new Float32Array(n * 4), // Steigung x, z · Verschattung · Abstand zur Straßenmitte
      mat: new Uint8Array(n * 4), // Anteile des Landes: Wald · bebaut · Gebirge · Acker
      sea: new Uint8Array(n * 4), // Strand · Watt · Werksgelände · offene See
      rim: new Uint8Array(n * 4), // Abstand zum Ufer bei Ebbe, Mittel, Flut (1 = ein Hundertstel) · bei Ebbe vom Meer abgeschnitten
      free: new Uint8Array(n), // Platz für Einheiten: hier wächst nichts
      // je Feld, mit zwei Feldern Rand
      K: new Uint8Array(E),
      Y: f(),
      gx: f(),
      gz: f(),
      fo: f(),
      ur: f(),
      wk: f(),
      hi: f(),
      fa: f(),
      op: f(),
      ways: [],
    };
    R.i0 = Math.round((-X / 2 - RIM - R.x0) / sx);
    R.i1 = Math.round((X * W + RIM - R.x0) / sx);
    R.j0 = Math.round((-1 - RIM - R.z0) / sz);
    R.j1 = Math.round((1.5 * (H - 1) + 1 + RIM - R.z0) / sz);
    fields(R, V);
    form(R, 0, nx, 0, ny);
    return R;
  }

  /** Grundwerte je Feld und die Straßen als Kurvenzüge. */
  function fields(R, V) {
    const { W, H, K, Y } = R,
      G = V.G,
      N = Hex.topo(W, H),
      k0 = G.map(kind),
      inland = steps(W, H, (i) => isWet(k0[i])),
      off = steps(W, H, (i) => !isWet(k0[i])),
      s = R.seed,
      y0 = new Float32Array(W * H),
      town = steps(W, H, (i) => G[i].t == "c"),
      grow = { temperate: 1, tropic: 0.8, desert: 0.55, arctic: 0, volcanic: 0.35 }[R.biome] ?? 1;
    G.forEach((t, i) => {
      const k = k0[i],
        nz = gn(t.c * 0.31 + s, t.r * 0.31 + 7.7);
      let y;
      if (k == DEEP) y = -1.17 - 0.03 * Math.min(3, off[i]) + 0.1 * nz;
      else if (k == SHAL) {
        let d = 0;
        for (let z = 1; z < N[i].length; z += 2) if (k0[N[i][z]] == DEEP) d++;
        y = -0.38 - 0.02 * d;
      } else if (k == FLAT) y = -0.1;
      else if (k == BEACH) y = 0.1;
      else {
        y = clamp(0.365 + 0.026 * Math.min(3, inland[i] - 1) + 0.07 * nz, 0.36, 0.5);
        if (k == PAD) y = t.t == "P" ? QUAY : clamp(y, 0.375, 0.46);
        if (k == HILL) {
          let n = 0;
          for (let z = 1; z < N[i].length; z += 2) if (k0[N[i][z]] == HILL) n++;
          y += 0.15 + 0.026 * n + 0.08 * (hash(t.c, t.r, 14) - 0.5);
        }
      }
      y0[i] = y;
    });
    // Rand: zwei Felder weiter nach außen gespiegelt, damit die Schnittkante natürlich wirkt
    for (let r = -2; r < H + 2; r++)
      for (let c = -2; c < W + 2; c++) {
        const e = (r + 2) * (W + 4) + c + 2,
          i = clamp(r, 0, H - 1) * W + clamp(c, 0, W - 1),
          t = G[i],
          k = k0[i],
          own = c >= 0 && r >= 0 && c < W && r < H;
        K[e] = k;
        Y[e] = y0[i];
        R.fo[e] = t.t == "f" ? 1 : 0;
        R.ur[e] = own && k == PAD ? ({ L: 0.5, R: 0.42 }[t.t] ?? 1) : 0;
        R.wk[e] = "FAP".includes(t.t) ? 1 : 0;
        R.hi[e] = k == HILL ? 1 : 0;
        R.op[e] = isWet(k) ? [0.2, 0.2, 0.55, 0.85][Math.min(3, off[i])] ?? 1 : 0.1;
        // Beim Nachrechnen steht hier noch, was das Feld vorher war
        R.fa[e] = R.gx[e] = R.gz[e] = 0;
        if (k == LAND && t.t == "." && grow) {
          const d = town[i];
          R.fa[e] = d == 1 ? (hash(t.c, t.r, 3) < 0.85 * grow ? 1 : 0) : d == 2 && hash(t.c, t.r, 3) < 0.3 * grow ? 1 : 0;
        }
        // Strand steigt zum Land hin an, Watt fällt zum offenen Wasser ab
        if (own && (k == BEACH || k == FLAT)) {
          let a = 0,
            b = 0;
          for (let z = 0; z < N[i].length; z += 2) {
            const d = N[i][z],
              q = k0[N[i][z + 1]],
              v = k == BEACH ? (q > BEACH ? 1 : q == BEACH ? 0 : q == FLAT ? -0.7 : -1) : q >= BEACH ? 1 : q == FLAT ? 0 : -1;
            a += DX[d] * v;
            b += DZ[d] * v;
          }
          const l = Math.hypot(a, b),
            g = l ? ((k == BEACH ? 0.12 : 0.065) * Math.min(1, l / 3)) / l : 0;
          R.gx[e] = a * g;
          R.gz[e] = b * g;
        }
      }
    // ---- Straßen: quadratische Kurven mit einem Stützpunkt je Feld, Übergabe genau in der Mitte dazwischen ----
    const pt = (i) => {
      const t = G[i],
        [x, z] = Hex.pos(t.c, t.r),
        k = k0[i],
        j = (n, a) => (hash(t.c, t.r, n) - 0.5) * a;
      // Höhe der Fahrbahn: Dämme liegen knapp unter Mittelwasser, Brücken immer trocken
      const y = k == FLAT ? -0.035 : k == BEACH ? 0.135 : k == SHAL || k == DEEP ? 0.4 : y0[i];
      return k == PAD ? [x, z + 0.24, y] : k == HILL ? [x, z + 0.28, y] : k == LAND && t.t == "f" ? [x + j(1, 0.2), z + 0.2, y] : [x + j(1, 0.3), z + j(2, 0.26), y];
    };
    const mid = (i, j) => {
      const [a, b] = Hex.pos(G[i].c, G[i].r),
        [c, d] = Hex.pos(G[j].c, G[j].r);
      return [(a + c) / 2, (b + d) / 2, (y0[i] + y0[j]) / 2];
    };
    // Am Hafen führt die Straße um das Becken herum auf den Kai
    const quay = (i, d, m) => {
      const t = G[i],
        [x, z] = Hex.pos(t.c, t.r),
        y = y0[i],
        s = d < 2 || d == 5 ? 1 : -1,
        shut = N[i].some((v, n) => n % 2 == 0 && v == (s > 0 ? 0 : 3) && isWet(k0[N[i][n + 1]])),
        P = (a, b) => [x + s * a, z + b, y];
      if (d == 0 || d == 3) return [m, P(0.78, -0.08), P(0.5, -0.3)];
      if (d > 3) return [m, P(0.62, -0.55), P(0.5, -0.32)];
      return shut ? [m, P(0.3, 0.74), P(0.05, 0.72)] : [m, P(0.98, 0.3), P(0.55, -0.3)];
    };
    R.ways = [];
    G.forEach((t, i) => {
      if (!t.rd) return;
      const C = pt(i),
        M = [];
      for (let z = 0; z < N[i].length; z += 2) {
        const d = N[i][z],
          j = N[i][z + 1];
        if (!((t.rd >> d) & 1)) continue;
        // Zum Hafen hin zielt die Kurve auf die Mitte der gemeinsamen Kante
        const Q = t.t == "P" || G[j].t == "P" ? null : pt(j),
          m = Q ? C.map((v, x) => (v + Q[x]) / 2) : mid(i, j);
        if (t.t == "P") R.ways.push({ i, p: quay(i, d, m) });
        else M.push([d, m]);
      }
      if (t.t == "P") return;
      const used = new Set();
      for (let a = 0; a < M.length; a++)
        for (let b = a + 1; b < M.length; b++) {
          const w = Math.abs(M[a][0] - M[b][0]);
          if (Math.min(w, 6 - w) < 2) continue;
          used.add(a).add(b);
          R.ways.push({ i, p: [M[a][1], C, M[b][1]] });
        }
      M.forEach((m, a) => used.has(a) || R.ways.push({ i, p: [m[1], C.map((v, x) => (v + m[1][x]) / 2), C] }));
    });
    // Hafenbecken mit Zufahrten zu den Wasserfeldern daneben
    R.dock = G.flatMap((t, i) => {
      if (t.t != "P") return [];
      const [x, z] = Hex.pos(t.c, t.r),
        to = [];
      for (let n = 0; n < N[i].length; n += 2) if (N[i][n] < 4 && isWet(k0[N[i][n + 1]])) to.push([DX[N[i][n]], DZ[N[i][n]]]);
      return [{ i, x, z, to, y: y0[i] }];
    });
  }

  /** Rechnet Höhen und Werkstoffe im Ausschnitt [a0, a1) × [b0, b1) der Stützstellen. */
  function form(R, a0, a1, b0, b1) {
    const { W, H, nx, x0, z0, sx, sz, h, mat, sea, free, K, Y, gx, gz, fo, ur, wk, hi, fa, op, seed } = R,
      E = W + 4,
      w = a1 - a0,
      peak = new Float32Array(w * (b1 - b0)),
      nbr = [0, 1].map((o) => Hex.DIR[o].map(([c, r]) => r * E + c)),
      pull = Float32Array.from(K, (k) => PULL[k]),
      dunes = R.biome == "desert",
      o1 = seed * 0.37,
      o2 = seed * 0.71 + 40;
    const S = SOFT,
      T = 1 / X;
    let W0, W1, W2, W3, W4, Y0, Y1, Y2, Y3, Y4, S0, S1, S2, S3, S4;
    for (let j = b0; j < b1; j++) {
      const z = z0 + j * sz;
      for (let i = a0; i < a1; i++) {
        const x = x0 + i * sx,
          at = j * nx + i;
        // Platz der Einheit: liegt immer im eigenen Feld, unabhängig vom Rauschen
        let q = x * T - z / 3,
          s = (z * 2) / 3,
          ra = Math.round(q),
          rb = Math.round(-q - s),
          rc = Math.round(s),
          da = Math.abs(ra - q),
          db = Math.abs(rb + q + s),
          dc = Math.abs(rc - s);
        if (da > db && da > dc) ra = -rb - rc;
        else if (dc >= db) rc = -ra - rb;
        const ux = x - X * (ra + rc / 2),
          uz = z - 1.5 * rc,
          st = (1 - ease(0.54, 0.76, Math.abs(ux))) * ease(-0.27, -0.1, uz) * (1 - ease(0.68, 0.9, uz));
        const oc = ra + (rc - (rc & 1)) / 2,
          own = rc >= -2 && rc < H + 2 && oc >= -2 && oc < W + 2 ? (rc + 2) * E + oc + 2 : -1;
        // Im Gebirge genügt eine runde Mulde, ringsum steht Fels
        free[at] = 255 * (own >= 0 && K[own] == HILL ? 1 - ease(0.48, 0.68, Math.hypot(ux, (uz - 0.27) * 1.06)) : st);
        // verbogener Ort
        const n1 = gn(x * 0.83 + o1, z * 0.83 + o2),
          n2 = gn(x * 0.83 + o2 + 31.7, z * 0.83 + o1 + 9.2),
          n3 = gn(x * 2.3 + o2, z * 2.3 + o1),
          n4 = gn(x * 2.3 + o1 + 17.1, z * 2.3 + o2 + 3.3),
          px = x + n1 * 0.3 + n3 * 0.09,
          pz = z + n2 * 0.3 + n4 * 0.09;
        q = px * T - pz / 3;
        s = (pz * 2) / 3;
        ra = Math.round(q);
        rb = Math.round(-q - s);
        rc = Math.round(s);
        da = Math.abs(ra - q);
        db = Math.abs(rb + q + s);
        dc = Math.abs(rc - s);
        if (da > db && da > dc) ra = -rb - rc;
        else if (dc >= db) rc = -ra - rb;
        const r = rc < -1 ? -1 : rc > H ? H : rc,
          c0 = ra + (rc - (rc & 1)) / 2,
          c = c0 < -1 ? -1 : c0 > W ? W : c0,
          e0 = (r + 2) * E + c + 2,
          dx = px - X * (ra + rc / 2),
          dz = pz - 1.5 * rc,
          nb = nbr[r & 1],
          p0 = pull[e0];
        W0 = W1 = W2 = W3 = W4 = Y0 = Y1 = Y2 = Y3 = Y4 = S0 = S1 = S2 = S3 = S4 = 0;
        let wF = 0,
          wU = 0,
          wK = 0,
          wH = 0,
          wA = 0,
          wO = 0;
        for (let k = -1; k < 6; k++) {
          let e = e0,
            g = 1,
            lx = dx,
            lz = dz;
          if (k >= 0) {
            e += nb[k];
            g = Math.exp(pull[e] - p0 - S * (3 - 2 * (dx * DX[k] + dz * DZ[k])));
            lx -= DX[k];
            lz -= DZ[k];
          }
          // Im Standplatz überwiegt immer das eigene Feld
          if (e == own && K[e] >= FLAT) g *= 1 + (K[e] == FLAT ? 0.5 : 1.6) * st;
          const q2 = g * g,
            v = Y[e] + gx[e] * lx + gz[e] * lz;
          wO += g * op[e];
          switch (K[e]) {
            case DEEP:
              W0 += g;
              Y0 += q2 * v;
              S0 += q2;
              break;
            case SHAL:
              W1 += g;
              Y1 += q2 * v;
              S1 += q2;
              break;
            case FLAT:
              W2 += g;
              Y2 += q2 * v;
              S2 += q2;
              break;
            case BEACH:
              W3 += g;
              Y3 += q2 * v;
              S3 += q2;
              break;
            default:
              W4 += g;
              Y4 += q2 * v;
              S4 += q2;
              wF += q2 * fo[e];
              wU += q2 * ur[e];
              wK += q2 * wk[e];
              wH += q2 * hi[e];
              wA += q2 * fa[e];
          }
        }
        wO /= W0 + W1 + W2 + W3 + W4;
        const soft = W2 ? ease(0.24, 0.88, (W2 * W2) / (W0 * W0 + W1 * W1 + W2 * W2)) : 0;
        W0 *= W0;
        W0 *= W0;
        W1 *= W1;
        W1 *= W1;
        W2 *= W2;
        W2 *= W2;
        W3 *= W3;
        W3 *= W3;
        W4 *= W4;
        W4 *= W4;
        const f = 1 / (W0 + W1 + W2 + W3 + W4),
          wD = W0 * f,
          wS = W1 * f,
          wT = W2 * f,
          wB = W3 * f,
          wL = W4 * f,
          l4 = S4 ? wL / S4 : 0;
        let y = (S0 && (wD * Y0) / S0) + (S1 && (wS * Y1) / S1) + (S2 && (wT * Y2) / S2) + (S3 && (wB * Y3) / S3) + l4 * Y4;
        // Watt läuft flach aus: zum Meer hin weichere Gewichte, solange der Unterschied nur den Übergang verbreitert
        if (wT > 0.002 && wT < 0.998 && wS + wD > 0.002) {
          const sum = wD + wS + wT,
            low = (wD * (S0 ? Y0 / S0 : 0) + wS * (S1 ? Y1 / S1 : 0)) / (wD + wS),
            flat = Y2 / S2;
          y += sum * (mix(Math.max(low, -0.5), flat, soft) - mix(Math.max(low, -0.5), flat, wT / sum)) * 0.85;
        }
        // Anteile innerhalb des Landes; sie gelten bis über die Uferkante hinaus
        const one = S4 ? 1 / S4 : 0;
        wF *= one;
        wU *= one;
        wK *= one;
        wH *= one;
        wA *= one;
        // Kleinformen je Untergrund
        const lo = gn(x * 0.55 + o2, z * 0.55 + o1 + 5);
        if (wD > 0.01) y += wD * (0.16 * lo + 0.05 * n3);
        if (wS > 0.01) y += wS * (0.07 * lo + 0.03 * n3);
        if (wT > 0.01) {
          // Priele: schmale Rinnen, die auch bei Ebbe Wasser führen
          const v = Math.abs(gn(x * 0.7 + o1 + 60, z * 0.7 + o2) + 0.32 * n4),
            pr = 1 - ease(0.015, 0.1, v);
          y += wT * (0.024 * lo + 0.008 * n4 - 0.16 * pr * (1 - 0.75 * st));
        }
        if (wB > 0.01) y += wB * 0.03 * n3 * (1 - st);
        if (wL > 0.01) {
          // Sanfte Wellen über alles, im Wald dazu Buckel zwischen den Standplätzen
          y += wL * (1 - wU) * (0.055 * lo + 0.012 * n3 + (1 - st) * wF * (0.05 + 0.10 * Math.max(0, n1) + 0.03 * n4));
          if (dunes) {
            // Dünen: flach zum Wind, steil im Lee, die Kämme wandern in Bögen
            const d = x * 0.62 + z * 0.34 + 1.1 * lo + 0.35 * n1,
              p = d - Math.floor(d),
              c = p < 0.72 ? ease(0, 1, p / 0.72) : 1 - ease(0, 1, (p - 0.72) / 0.28);
            y += wL * (1 - wU) * (1 - wF * 0.8) * (1 - wA) * (1 - wH) * (0.10 * c - 0.03) * (1 - 0.62 * st) * ease(-0.15, 0.25, gn(x * 0.21 + o1, z * 0.21 + 3));
          }
        }
        h[at] = y;
        const a4 = at * 4;
        mat[a4] = wF * 255;
        mat[a4 + 1] = wU * 255;
        mat[a4 + 2] = wH * 255;
        mat[a4 + 3] = wA * 255;
        sea[a4] = wB * 255;
        sea[a4 + 1] = wT * 255;
        sea[a4 + 2] = wK * 255;
        sea[a4 + 3] = wO * 255;
      }
    }
    mountains(R, peak, a0, a1, b0, b1);
    ways(R, a0, a1, b0, b1);
    basins(R, a0, a1, b0, b1);
    skin(R, a0, a1, b0, b1);
    shores(R, a0, a1, b0, b1);
    ponds(R);
  }

  /** Gebirge: je Feld ein Gipfel im Norden, verschieden hoch, versetzt und gedreht. Grate verbinden Nachbargipfel;
   *  ein ruhiges Richtungsfeld ordnet sie zu Zügen, und um die Standplätze bleiben runde Mulden. */
  function mountains(R, P, a0, a1, b0, b1) {
    const { W, H, nx, x0, z0, sx, sz, h, free, K, Y, seed } = R,
      E = W + 4,
      w = a1 - a0,
      hill = (c, r) => c >= -2 && r >= -2 && c < W + 2 && r < H + 2 && K[(r + 2) * E + c + 2] == HILL,
      cone = (s, e) => (s >= 1 ? 0 : Math.pow(1 - s, e)),
      bend = new Float32Array(P.length * 2).fill(9); // Verbiegung je Rasterpunkt, nur wo gebraucht
    let any = 0;
    /** Hebt P im Umkreis [xa, xb] × [za, zb] auf f(x, z); die Orte sind vom Rauschen verbogen. */
    const raise = (xa, xb, za, zb, f) => {
      const ia = Math.max(a0, Math.floor((xa - x0) / sx)),
        ib = Math.min(a1, Math.ceil((xb - x0) / sx)),
        ja = Math.max(b0, Math.floor((za - z0) / sz)),
        jb = Math.min(b1, Math.ceil((zb - z0) / sz));
      for (let j = ja; j < jb; j++)
        for (let i = ia; i < ib; i++) {
          const k = (j - b0) * w + i - a0,
            x = x0 + i * sx,
            z = z0 + j * sz;
          if (bend[k * 2] == 9) {
            bend[k * 2] = gn(x * 1.5 + seed, z * 1.5 + 3) * 0.24 + gn(x * 3.7 + 2, z * 3.7 + seed) * 0.07;
            bend[k * 2 + 1] = gn(x * 1.5 + 8, z * 1.5 + seed) * 0.2 + gn(x * 3.7 + seed, z * 3.7 + 11) * 0.07;
          }
          const y = f(x + bend[k * 2], z + bend[k * 2 + 1]);
          if (y > P[k]) P[k] = y;
          any = 1;
        }
    };
    // Der größte unter seinen Nachbarn wird ein Hauptgipfel, die übrigen bleiben Vorberge
    const top = (c, r) => {
      const [cx, cz] = Hex.pos(c, r),
        own = hash(c, r, 11);
      let nb = 0,
        chief = 1;
      for (const [i, j] of Hex.DIR[r & 1])
        if (hill(c + i, r + j)) {
          nb++;
          if (hash(c + i, r + j, 11) > own) chief = 0;
        }
      const A = nb == 0 ? 0.8 + 0.3 * own : chief ? 0.98 + 0.05 * nb * hash(c, r, 12) : 0.46 + 0.36 * own + 0.02 * nb;
      let t = gn(cx * 0.085 + seed, cz * 0.085 + 17) * 3.6; // Streichrichtung des Zugs
      t -= Math.round(t / Math.PI) * Math.PI;
      return {
        x: cx + (hash(c, r, 15) - 0.5) * 0.56,
        z: cz - 0.45 - (nb ? 0.4 : 0.15) * hash(c, r, 16),
        A: Math.min(A, (1.95 - Y[(r + 2) * E + c + 2]) / 1.12),
        t,
        chief,
      };
    };
    for (let r = -1; r <= H; r++)
      for (let c = -1; c <= W; c++) {
        if (!hill(c, r)) continue;
        const [cx, cz] = Hex.pos(c, r),
          p = top(c, r),
          a = clamp(p.t, -0.7, 0.7) + (hash(c, r, 17) - 0.5) * 0.5,
          ca = Math.cos(a),
          sa = Math.sin(a),
          side = hash(c, r, 13) < 0.5 ? -1 : 1,
          ra = 0.6 + 0.24 * hash(c, r, 18),
          rb = 0.42 + 0.12 * hash(c, r, 19),
          far = 0.4 + 0.2 * hash(c, r, 20),
          low = 0.45 + 0.3 * hash(c, r, 21);
        raise(p.x - 1.3, p.x + 1.3, p.z - 1.1, p.z + 1.1, (x, z) => {
          const u = (x - p.x) * ca + (z - p.z) * sa,
            v = (z - p.z) * ca - (x - p.x) * sa;
          return (
            p.A *
            Math.max(
              cone(Math.sqrt((u / ra) ** 2 + (v / rb) ** 2), p.chief ? 1.25 : 1.05),
              low * cone(Math.sqrt(((u - side * far) / 0.44) ** 2 + ((v - 0.06) / 0.37) ** 2), 1.1),
              0.42 * cone(Math.sqrt(((u + side * 0.52) / 0.36) ** 2 + ((v - 0.12) / 0.34) ** 2), 1.1),
            )
          );
        });
        // Grate nach Osten, Südosten und Südwesten; die beiden schrägen laufen an der Feldkante entlang.
        // Schräge sind häufiger, sonst entstehen Zeilen, aber selten beide zugleich, sonst entstehen Waben
        const fits = [0, 1, 2].map((d) => Math.abs(Math.cos((d * Math.PI) / 3 - p.t))),
          want = fits.map((v, d) => v - (d ? 0.28 : 0.64) - 0.44 * hash(c, r, 22 + d));
        if (want[1] > 0 && want[2] > 0 && hash(c, r, 33) > 0.18) want[want[1] > want[2] ? 2 : 1] = -1;
        for (let d = 0; d < 3; d++) {
          const [i, j] = Hex.DIR[r & 1][d];
          if (want[d] < 0 || !hill(c + i, r + j)) continue;
          const fit = fits[d],
            luck = hash(c, r, 22 + d),
            q = top(c + i, r + j),
            g = d == 1 ? 1 : -1,
            m = d ? [cx + g * (1.04 + 0.2 * luck), cz - 0.2 + 0.2 * hash(c, r, 26 + d)] : [(p.x + q.x) / 2, (p.z + q.z) / 2 - 0.05 - 0.3 * luck],
            wide = 0.31 + 0.1 * hash(c, r, 30 + d),
            L = [];
          for (let n = 0; n <= 7; n++) {
            const u = n / 7,
              e = 1 - u;
            L.push([
              e * e * p.x + 2 * u * e * m[0] + u * u * q.x,
              e * e * p.z + 2 * u * e * m[1] + u * u * q.z,
              mix(p.A, q.A, u) * (0.84 - 0.4 * Math.sin(Math.PI * u)) * (0.7 + 0.3 * fit),
            ]);
          }
          const lx = L.map((l) => l[0]),
            lz = L.map((l) => l[1]);
          raise(Math.min(...lx) - 0.65, Math.max(...lx) + 0.65, Math.min(...lz) - 0.65, Math.max(...lz) + 0.65, (x, z) => {
            let y = 0;
            for (let n = 0; n < 7; n++) {
              const A = L[n],
                B = L[n + 1],
                vx = B[0] - A[0],
                vz = B[1] - A[1],
                u = clamp(((x - A[0]) * vx + (z - A[1]) * vz) / (vx * vx + vz * vz + 1e-9)),
                s = Math.hypot(x - A[0] - u * vx, z - A[1] - u * vz) / wide;
              if (s < 1) y = Math.max(y, mix(A[2], B[2], u) * cone(s, 1.1));
            }
            return y;
          });
        }
      }
    if (!any) return;
    // Schroffen: Rauschen mit scharfen Kämmen; am Standplatz endet der Fels
    for (let j = b0; j < b1; j++)
      for (let i = a0; i < a1; i++) {
        const m = P[(j - b0) * w + i - a0];
        if (!m) continue;
        const x = x0 + i * sx,
          z = z0 + j * sz,
          r1 = 1 - 2.6 * Math.abs(gn(x * 2.6 + 5, z * 2.6 + seed)),
          r2 = 1 - 2.6 * Math.abs(gn(x * 6.1 + seed, z * 6.1));
        h[j * nx + i] += (m * (0.84 + 0.3 * r1) + 0.07 * r2 * Math.min(1, m * 4)) * (1 - free[j * nx + i] / 255);
      }
  }

  /** Trägt den Abstand zur Straßenmitte ein und ebnet den Untergrund: Einschnitte, Dämme, Rampen. */
  function ways(R, a0, a1, b0, b1) {
    const { nx, x0, z0, sx, sz, h, skin, ways } = R,
      w = a1 - a0,
      D = new Float32Array(w * (b1 - b0)).fill(0.6),
      Q = new Float32Array(w * (b1 - b0)),
      far = 0.58;
    for (const { p } of ways) {
      const [A, B, C] = p;
      let [px, pz, py] = A;
      for (let n = 1; n <= 9; n++) {
        const t = n / 9,
          a = (1 - t) * (1 - t),
          b = 2 * t * (1 - t),
          c = t * t,
          qx = a * A[0] + b * B[0] + c * C[0],
          qz = a * A[1] + b * B[1] + c * C[1],
          qy = a * A[2] + b * B[2] + c * C[2],
          ex = qx - px,
          ez = qz - pz,
          l = ex * ex + ez * ez || 1e-9,
          ia = Math.max(a0, Math.floor((Math.min(px, qx) - far - x0) / sx)),
          ib = Math.min(a1 - 1, Math.ceil((Math.max(px, qx) + far - x0) / sx)),
          ja = Math.max(b0, Math.floor((Math.min(pz, qz) - far - z0) / sz)),
          jb = Math.min(b1 - 1, Math.ceil((Math.max(pz, qz) + far - z0) / sz));
        for (let j = ja; j <= jb; j++)
          for (let i = ia; i <= ib; i++) {
            const x = x0 + i * sx - px,
              z = z0 + j * sz - pz,
              u = clamp((x * ex + z * ez) / l),
              d = Math.hypot(x - u * ex, z - u * ez),
              k = (j - b0) * w + i - a0;
            if (d < D[k]) {
              D[k] = d;
              Q[k] = py + (qy - py) * u;
            }
          }
        px = qx;
        pz = qz;
        py = qy;
      }
    }
    for (let j = b0; j < b1; j++)
      for (let i = a0; i < a1; i++) {
        const k = (j - b0) * w + i - a0,
          d = D[k],
          at = j * nx + i;
        skin[at * 4 + 3] = d;
        if (d < 0.42) h[at] = mix(h[at], Q[k], 1 - ease(0.15, 0.42, d));
      }
  }

  /** Hafenbecken: ausgebaggert mit steilen Wänden, dazu Rinnen zu den Wasserfeldern daneben. */
  function basins(R, a0, a1, b0, b1) {
    const { nx, x0, z0, sx, sz, h, skin } = R;
    for (const { x: cx, z: cz, to } of R.dock) {
      const ia = Math.max(a0, Math.floor((cx - 1.95 - x0) / sx)),
        ib = Math.min(a1, Math.ceil((cx + 1.9 - x0) / sx)),
        ja = Math.max(b0, Math.floor((cz - 0.4 - z0) / sz)),
        jb = Math.min(b1, Math.ceil((cz + 1.8 - z0) / sz));
      for (let j = ja; j < jb; j++)
        for (let i = ia; i < ib; i++) {
          const x = x0 + i * sx - cx,
            z = z0 + j * sz - cz,
            at = j * nx + i;
          const inn = Math.max(Math.abs(x) - DOCK.x, DOCK.z0 - z, z - DOCK.z1);
          let d = 9;
          for (const [tx, tz] of to) {
            const vx = tx * 0.86,
              vz = tz * 0.86 - 0.24,
              u = clamp((x * vx + (z - 0.24) * vz) / (vx * vx + vz * vz));
            d = Math.min(d, Math.max(-0.5 - z, Math.hypot(x - u * vx, z - 0.24 - u * vz) - 0.5 + 0.12 * u));
          }
          if (inn < 0.02) h[at] = DOCK.bed;
          else if (d < 0.06 && h[at] > DOCK.bed) h[at] = mix(DOCK.bed, h[at], ease(-0.05, 0.05, d));
          if (Math.min(inn, d) < 0.12) skin[at * 4 + 3] = Math.max(skin[at * 4 + 3], 0.6);
        }
    }
  }

  /** Steigung und großflächige Verschattung (Mulden dunkler) aus den Höhen. */
  function skin(R, a0, a1, b0, b1) {
    const { nx, ny, sx, sz, h, skin } = R,
      g = 14,
      u0 = Math.max(0, a0 - g),
      u1 = Math.min(nx, a1 + g),
      v0 = Math.max(0, b0 - g),
      v1 = Math.min(ny, b1 + g),
      w = u1 - u0,
      n = v1 - v0;
    const blur = (r) => {
      const t = new Float32Array(w * n),
        o = new Float32Array(w * n),
        k = 1 / (2 * r + 1);
      for (let j = 0; j < n; j++) {
        const q = (j + v0) * nx + u0,
          p = j * w;
        let s = h[q] * (r + 1);
        for (let i = 0; i < r; i++) s += h[q + Math.min(w - 1, i)];
        for (let i = 0; i < w; i++) {
          s += h[q + Math.min(w - 1, i + r)] - (i ? h[q + Math.max(0, i - r - 1)] : h[q]);
          t[p + i] = s * k;
        }
      }
      for (let i = 0; i < w; i++) {
        let s = t[i] * (r + 1);
        for (let j = 0; j < r; j++) s += t[Math.min(n - 1, j) * w + i];
        for (let j = 0; j < n; j++) {
          s += t[Math.min(n - 1, j + r) * w + i] - (j ? t[Math.max(0, j - r - 1) * w + i] : t[i]);
          o[j * w + i] = s * k;
        }
      }
      return o;
    };
    const A = blur(3),
      B = blur(10),
      ea = Math.max(0, a0 - 1),
      eb = Math.min(nx, a1 + 1),
      fa = Math.max(0, b0 - 1),
      fb = Math.min(ny, b1 + 1);
    for (let j = fa; j < fb; j++)
      for (let i = ea; i < eb; i++) {
        const at = j * nx + i,
          l = i ? at - 1 : at,
          r = i < nx - 1 ? at + 1 : at,
          t = j ? at - nx : at,
          b = j < ny - 1 ? at + nx : at,
          k = (j - v0) * w + i - u0,
          y = h[at];
        skin[at * 4] = (h[r] - h[l]) / ((r - l) * sx);
        skin[at * 4 + 1] = (h[b] - h[t]) / (((b - t) / nx) * sz);
        skin[at * 4 + 2] = clamp(1 - Math.max(0, A[k] - y) * 1.6 - Math.max(0, B[k] - y) * 0.75, 0.25, 1);
      }
  }

  /** Abstand jeder Wasserstelle zum Ufer, je einmal für Ebbe, Mittelwasser und Flut. Daran laufen die Brecher entlang. */
  const REACH = 26;
  function shores(R, a0, a1, b0, b1) {
    const { nx, ny, sx, h, rim } = R,
      u0 = Math.max(0, a0 - 2 * REACH),
      u1 = Math.min(nx, a1 + 2 * REACH),
      v0 = Math.max(0, b0 - 2 * REACH),
      v1 = Math.min(ny, b1 + 2 * REACH),
      w = u1 - u0,
      n = v1 - v0,
      A = 0.955,
      B = 1.369,
      D = new Float32Array(w * n);
    for (let l = 0; l < 3; l++) {
      const lv = (l - 1) * TIDE;
      for (let j = 0; j < n; j++)
        for (let i = 0; i < w; i++) {
          const at = (j + v0) * nx + i + u0,
            y = h[at];
          let d = y >= lv ? 0 : 99;
          if (d) {
            // Uferlinie zwischen zwei Stützstellen
            const m = Math.max(i ? h[at - 1] : -9, i < w - 1 ? h[at + 1] : -9, j ? h[at - nx] : -9, j < n - 1 ? h[at + nx] : -9);
            if (m >= lv) d = (lv - y) / (m - y);
          }
          D[j * w + i] = d;
        }
      for (let j = 0; j < n; j++)
        for (let i = 0; i < w; i++) {
          const k = j * w + i;
          let d = D[k];
          if (d <= 0) continue;
          if (i) d = Math.min(d, D[k - 1] + A);
          if (j) {
            d = Math.min(d, D[k - w] + A);
            if (i) d = Math.min(d, D[k - w - 1] + B);
            if (i < w - 1) d = Math.min(d, D[k - w + 1] + B);
          }
          D[k] = d;
        }
      const e0 = Math.max(0, a0 - REACH) - u0,
        e1 = Math.min(nx, a1 + REACH) - u0,
        f0 = Math.max(0, b0 - REACH) - v0,
        f1 = Math.min(ny, b1 + REACH) - v0;
      for (let j = n - 1; j >= 0; j--)
        for (let i = w - 1; i >= 0; i--) {
          const k = j * w + i;
          let d = D[k];
          if (d > 0) {
            if (i < w - 1) d = Math.min(d, D[k + 1] + A);
            if (j < n - 1) {
              d = Math.min(d, D[k + w] + A);
              if (i < w - 1) d = Math.min(d, D[k + w + 1] + B);
              if (i) d = Math.min(d, D[k + w - 1] + B);
            }
            D[k] = d;
          }
          if (i >= e0 && i < e1 && j >= f0 && j < f1) rim[((j + v0) * nx + i + u0) * 4 + l] = Math.min(255, d * sx * 100);
        }
    }
  }

  /** Tümpel: Wasser, das bei Ebbe vom Meer abgeschnitten im Watt steht. Dort gibt es keine Brandung. */
  function ponds(R) {
    const { nx, ny, h, rim } = R,
      n = nx * ny,
      Q = new Int32Array(n),
      seen = new Uint8Array(n);
    let e = 0;
    const put = (k) => {
      if (!seen[k] && h[k] < -TIDE) (seen[k] = 1), (Q[e++] = k);
    };
    for (let k = 0; k < n; k++) if (h[k] < -0.62) put(k);
    for (let i = 0; i < nx; i++) put(i), put(n - 1 - i);
    for (let j = 0; j < ny; j++) put(j * nx), put(j * nx + nx - 1);
    for (let q = 0; q < e; q++) {
      const k = Q[q],
        x = k % nx;
      if (x) put(k - 1);
      if (x < nx - 1) put(k + 1);
      if (k >= nx) put(k - nx);
      if (k < n - nx) put(k + nx);
    }
    for (let k = 0; k < n; k++) rim[k * 4 + 3] = seen[k] || h[k] > 0 ? 0 : 255;
    // Rand des Tümpels mitnehmen, damit auch der Saum still bleibt
  }

  /** Höhe des Bodens am Ort, zwischen den Stützstellen gemittelt. */
  function height(R, x, z) {
    const u = clamp((x - R.x0) / R.sx, 0, R.nx - 1.001),
      v = clamp((z - R.z0) / R.sz, 0, R.ny - 1.001),
      i = u | 0,
      j = v | 0,
      a = u - i,
      b = v - j,
      k = j * R.nx + i,
      h = R.h;
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + R.nx] * (1 - a) + h[k + R.nx + 1] * a) * b;
  }

  // ---------- Landschaften ----------
  // Farben als sRGB; die Belichtung hellt kräftig auf, deshalb liegen sie dunkler, als man sie später sieht.
  const LOOK = {
    temperate: {
      grass: ["#3f562f", "#566c38", "#7c774b"], // satt, hell, trocken
      floor: "#2f3a20",
      rock: ["#857c6e", "#4a453e"],
      sand: "#ae9a6e",
      mud: "#75695a",
      bed: ["#a08f63", "#39483f"], // Meeresgrund flach, tief
      road: "#85714f",
      town: "#837b6d",
      crop: ["#94804a", "#526a34", "#5a4634"],
      cap: "#e9eef4",
      water: ["#2f7f7c", "#0d3547"],
      alga: "#4a5a2c",
      lawn: "#4f6a34",
      leaf: [0.74, 0.84, 0.62, 0.8], // Laub: Farbton, Sättigung
      soak: [3.4, 1.15, 1.0],
      cut: ["#3a2a1c", "#7c5836", "#a08258", "#6d665c"],
      form: [1.12, 0, 0, 0], // Schneegrenze, Grundschnee, Lava, Dünen
    },
    tropic: {
      grass: ["#356226", "#578032", "#8d9548"],
      floor: "#24361a",
      rock: ["#7f7864", "#454636"],
      sand: "#d8c594",
      mud: "#85745a",
      bed: ["#cdb98a", "#2f5a5a"],
      road: "#9a7a50",
      town: "#a3967c",
      crop: ["#8c9a3c", "#3f7a34", "#75502f"],
      cap: "#7f9a58",
      water: ["#1fa79c", "#07445c"],
      alga: "#4c6a30",
      lawn: "#457030",
      leaf: [0.6, 0.74, 0.55, 0.9], // Laub: Farbton, Sättigung
      soak: [3.4, 0.62, 0.7],
      cut: ["#3f2a1a", "#8a4f2c", "#b9935e", "#776f60"],
      form: [9, 0, 0, 0],
    },
    desert: {
      grass: ["#a88350", "#bd9760", "#907048"],
      floor: "#6e6238",
      rock: ["#ad7c50", "#6a4630"],
      sand: "#d2b27a",
      mud: "#86704f",
      bed: ["#bfa06a", "#3a564f"],
      road: "#8c7352",
      town: "#b09a74",
      crop: ["#8f8a3e", "#55702f", "#7a5a38"],
      cap: "#c9a06a",
      water: ["#2c8f86", "#0b3f52"],
      alga: "#5a6034",
      lawn: "#6a7238",
      leaf: [0.72, 0.74, 0.62, 0.7], // Laub: Farbton, Sättigung
      soak: [3.1, 0.85, 0.85],
      cut: ["#8a6a44", "#b98a56", "#b0714a", "#85624c"],
      form: [9, 0, 0, 1],
    },
    arctic: {
      grass: ["#c3ced6", "#dfe6ea", "#8f9184"],
      floor: "#6f7f80",
      rock: ["#777c82", "#3c4148"],
      sand: "#8d8c85",
      mud: "#62645f",
      bed: ["#77807a", "#22343d"],
      road: "#6f6a62",
      town: "#8b8d8d",
      crop: ["#a9a994", "#9aa39a", "#8a8478"],
      cap: "#eaf1f8",
      water: ["#2a6474", "#08222f"],
      alga: "#48523c",
      lawn: "#b4bfc4",
      leaf: [0.6, 0.72, 0.68, 0.7], // Laub: Farbton, Sättigung
      soak: [2.9, 1.15, 0.9],
      cut: ["#d9e2e8", "#625e56", "#84827a", "#5a5f66"],
      form: [0.2, 1, 0, 0],
    },
    volcanic: {
      grass: ["#4a4a30", "#5f5c3a", "#3a3632"],
      floor: "#2c2a22",
      rock: ["#504a48", "#262324"],
      sand: "#3a3634",
      mud: "#3c3832",
      bed: ["#4a463e", "#1c2a2c"],
      road: "#6a5e54",
      town: "#5f5852",
      crop: ["#6f6a34", "#4c5a2c", "#3a2c24"],
      cap: "#8a8078",
      water: ["#2a6a62", "#08282f"],
      alga: "#3a4a24",
      lawn: "#4c5230",
      leaf: [0.62, 0.62, 0.5, 0.7], // Laub: Farbton, Sättigung
      soak: [3, 1.0, 1.0],
      cut: ["#2a2422", "#54423a", "#443c3a", "#302e30"],
      form: [1.35, 0, 1, 0],
    },
  };
  const lin = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));

  // ---------- Shader ----------
  // Gemeinsam: Gitterpunkt aus Kachel und Eckennummer. Höhe kommt aus der Textur, das Netz selbst ist leer.
  const GRID = `
    layout(location = 0) in vec4 iK;  // Kachel: Spalte, Zeile, Schrittweite, Schrittweiten der Nachbarn (je 2 Bit)
    uniform vec4 uG;                  // Ort = xy + Gitterpunkt * zw
    uniform vec4 uB;                  // Block in Gitterpunkten: Spalte, Zeile von … bis
    vec2 cell() {
      ivec2 v = ivec2(gl_VertexID % 17, gl_VertexID / 17);
      int e = int(iK.w);
      // An gröberen Nachbarn rasten die Ecken ein, sonst entstehen Risse
      if (v.x == 0) { int s = 1 << (e & 3); v.y = v.y / s * s; }
      if (v.x == 16) { int s = 1 << ((e >> 2) & 3); v.y = v.y / s * s; }
      if (v.y == 0) { int s = 1 << ((e >> 4) & 3); v.x = v.x / s * s; }
      if (v.y == 16) { int s = 1 << ((e >> 6) & 3); v.x = v.x / s * s; }
      // Kacheln im Block enden an seinem Rand, die der Küste davor beginnen dort
      vec2 c = iK.xy + vec2(v);
      return vec2(iK.x < uB.z ? min(c.x, uB.z) : c.x, iK.y < uB.w ? min(c.y, uB.w) : c.y);
    }
    float high(vec2 c) { return texelFetch(tHeight, ivec2(c), 0).r; }
  `;
  const COAST = `
    uniform sampler2D tSkin; // Steigung x, z · Verschattung · Abstand zur Straßenmitte
    uniform vec4 uO; // offene See: Anteil, Umkreis um den Block, Dunkel des Zimmers
    /** Küste vor dem Block, solange die See offen ist: Höhe des Landes im Abstand d vom Punkt e am Rand, wo es h hoch ist.
        Es reicht ungleich weit hinaus und fällt dann schroff ab, Strand und Watt laufen flach aus. Mit der See wächst sie heraus. */
    float coast(vec2 e, vec2 d, float h) {
      d *= max(1., 1.6 / max(uO.y, .01));
      vec2 p = e + d;
      float l = length(d), a = textureLod(tNoise, p * .071 + .13, 0.).r, b = textureLod(tNoise, p * .23, 0.).r;
      float k = smoothstep(.17, .31, h), w = .35 + 1.10 * smoothstep(.30, .70, a * .6 + b * .4);
      float y = h + (b - .5) * .30 * k * smoothstep(0., .5, l) - (h + 1.2) * mix(smoothstep(0., 2.4, l), smoothstep(.22, 1.2, l / w), k);
      // Wo am Rand gerade ein Hang ins Wasser läuft, wüchse sonst eine schmale Landzunge hinaus
      return y - clamp(h + .15, 0., .35) * (1. - k) * smoothstep(0., .2, l) * smoothstep(.6, 1.1, length(textureLod(tSkin, mapUV(e), 0.).xy));
    }
  `;
  const SWELL = `
    /** Dünung: Höhe der Wasserfläche über dem Pegel; flacht zum Ufer hin ab. */
    float swell(vec2 p, float d) {
      float s = length(wind.xy), a = .005 + .020 * s * s, t = eye.w;
      vec2 w = normalize(wind.xy + vec2(1e-4, 0.));
      float y = sin(dot(p, w) * 1.9 - t * 1.5) + .7 * sin(dot(p, vec2(w.x * .5 - w.y, w.y * .5 + w.x)) * 2.7 - t * 1.9 + 1.3)
        + .5 * sin(dot(p, vec2(w.x * .8 + w.y * .6, w.y * .8 - w.x * .6)) * 3.9 - t * 2.4 + 4.1);
      return y * a * smoothstep(.05, .8, d);
    }
  `;
  const COMMON = `
    precision highp int;
    precision highp sampler2DArray;
    uniform sampler2DArray tKind;  // 0: Wald, bebaut, Gebirge, Acker · 1: Strand, Watt, Werksgelände, offene See · 2: Uferabstände, stiller Tümpel
    uniform sampler2DArray tGrain; // Kleinrelief: Steigung x, y · Höhe · Körnung; Bild 1: Gestein mit Klüften
    uniform vec3 uC[20];
    uniform vec4 uF;     // Landschaft: Schneegrenze, Grundschnee, Lava, Dünen
    uniform vec4 uS;     // Wasserstand: nasse Marke, Rest der Pfützen, Andrang 0..1, Richtung -1 | 1
    uniform vec4 uX;     // Block: x0, z0, x1, z1
    uniform vec3 uK;     // Dämpfung im Wasser je Längeneinheit
    #define KIND(uv, l) texture(tKind, vec3(uv, l))
    #define GRASS uC[0]
    #define PALE uC[1]
    #define DRY uC[2]
    #define FLOOR uC[3]
    #define ROCK uC[4]
    #define DARK uC[5]
    #define SAND uC[6]
    #define MUD uC[7]
    #define BED uC[8]
    #define SILT uC[9]
    #define ROAD uC[10]
    #define TOWN uC[11]
    #define CROP 12
    #define CAP uC[15]
    #define SEAS uC[16]
    #define SEAD uC[17]
    #define ALGA uC[18]
    #define LAWN uC[19]
    vec2 rot(vec2 p) { return vec2(p.x * .8 - p.y * .6, p.x * .6 + p.y * .8); }
    /** Weg des Lichts durch den Wasserblock vom Punkt p zum Auge: bis zur Oberfläche oder zur Schnittkante. */
    float path(vec3 p, vec3 v, float lv) {
      vec3 t = (mix(vec3(uX.x, -9., uX.y), vec3(uX.z, lv, uX.w), step(0., v)) - p) / (v + vec3(1e-5));
      return max(0., min(t.y, min(t.x > 0. ? t.x : 99., t.z > 0. ? t.z : 99.)));
    }
    /** Wie bumped, aber für h = f(v) mit glattem v und bekannter Steigung k = f'(v): ohne Bildpunktstufen. */
    vec3 bent(vec3 p, vec3 n, float v, float k) {
      vec3 a = dFdx(p), b = dFdy(p), r1 = cross(b, n), r2 = cross(n, a);
      float det = dot(a, r1);
      vec3 g = sign(det) * (dFdx(v) * r1 + dFdy(v) * r2) * k;
      float l = length(g), m = abs(det) * 1.2;
      return normalize(abs(det) * n - g * min(1., m / max(l, 1e-9)));
    }
    /** Normale n am Ort p, verbogen durch die Kleinhöhe h (in Welteinheiten). */
    vec3 bumped(vec3 p, vec3 n, float h) {
      vec3 a = dFdx(p), b = dFdy(p), r1 = cross(b, n), r2 = cross(n, a);
      float det = dot(a, r1), hx = dFdx(h), hy = dFdy(h);
      vec3 g = sign(det) * (hx * r1 + hy * r2);
      float l = length(g), m = abs(det) * 1.6;
      return normalize(abs(det) * n - g * min(1., m / max(l, 1e-9)));
    }
  `;
  const GROUND_VS = `${GRID}${COAST}
    out vec3 vP; out vec3 vS; // vS: Küste vor dem Block: Steigung x, z und Abstand zu seinem Rand
    float fall(vec2 c) {
      vec2 i = clamp(c, uB.xy, uB.zw);
      return coast(uG.xy + i * uG.zw, (c - i) * uG.zw / max(1., 1.6 / max(uO.y, .01)), high(i));
    }
    void main() {
      vec2 c = cell(), i = clamp(c, uB.xy, uB.zw), d = (c - i) * uG.zw / max(1., 1.6 / max(uO.y, .01));
      vP = vec3(uG.xy + i * uG.zw + d, high(i)).xzy;
      vS = vec3(0.);
      if (c != i) {
        vP.y = fall(c);
        vS = vec3(vec2(fall(c + vec2(1., 0.)) - fall(c - vec2(1., 0.)), fall(c + vec2(0., 1.)) - fall(c - vec2(0., 1.))) / (2. * uG.zw), length((c - i) * uG.zw));
      }
      gl_Position = VP * vec4(vP, 1.);
    }`;
  const GROUND_FS = `${COMMON}
    uniform sampler2D tSkin;
    in vec3 vP; in vec3 vS; out vec4 o;
    #define GR(q) texture(tGrain, vec3(q, 0.))
    #define CR(q) texture(tGrain, vec3(q, 1.))
    vec2 slope(vec4 g) { return (g.rg - .5) * 2.; }
    /** Fels von allen Seiten aufgetragen: Schichten, Klüfte, grobe Blöcke. b: Verbiegung der Normale. */
    vec3 rock(vec3 p, vec3 n, vec3 dx, vec3 dy, out vec3 b) {
      vec3 w = pow(abs(n), vec3(5.)); w /= w.x + w.y + w.z;
      #define SIDES(k) vec4 a = textureGrad(tGrain, vec3(p.zy * k, 1.), dx.zy * k, dy.zy * k), c = textureGrad(tGrain, vec3(p.xy * k + .37, 1.), dx.xy * k, dy.xy * k), e = textureGrad(tGrain, vec3(p.xz * k, 1.), dx.xz * k, dy.xz * k)
      vec4 m, l;
      { SIDES(.42); m = a * w.x + c * w.z + e * w.y; vec2 f = slope(a) * w.x, g = slope(c) * w.z, h = slope(e) * w.y; b = vec3(g.x + h.x, f.y + g.y, f.x + h.y) * 1.5; }
      { SIDES(1.5); l = a * w.x + c * w.z + e * w.y; vec2 f = slope(a) * w.x, g = slope(c) * w.z, h = slope(e) * w.y; b += vec3(g.x + h.x, f.y + g.y, f.x + h.y) * .8; }
      float s = texture(tNoise, vec2(p.y * 1.3 + m.b * .13, .31), 1.6).r, t = smoothstep(.36, .60, s);
      vec3 c = mix(DARK, ROCK, clamp(m.b * .75 + t * .35 + l.b * .5 - .42, 0., 1.));
      return c * (.55 + .30 * m.a + .22 * l.a);
    }
    void main() {
      float lv = skyC.w, d = lv - vP.y;
      vec3 v = normalize(eye.xyz - vP), dx = dFdx(vP), dy = dFdy(vP);
      vec2 p = vP.xz, uv = mapUV(p);
      // Unter Wasser zittert das Bild des Grundes mit den Wellen
      if (d > 0.) p += (texture(tWave, p * .31 + eye.w * vec2(.021, .017)).rg - .5) * min(d, .5) * .16;
      vec4 sk = texture(tSkin, uv), m = KIND(uv, 0.), s = KIND(uv, 1.);
      sk.xy = mix(sk.xy, vS.xy, smoothstep(0., .12, vS.z));
      sk.w += vS.z * 4.; // Straßen enden am Rand
      float h = vP.y, st = length(sk.xy), rd = sk.w, px = length(abs(dx.xz) + abs(dy.xz));
      vec4 a = nz(p * .043 + .17), b = nz(rot(p) * .17), c = nz(p * .53 + b.rg * .06), e = nz(rot(p) * 1.9);
      float n2 = b.g, n3 = c.g, n4 = e.g, j = n3 - .5, mh = 0., ro = .92, ao = sk.z;
      vec4 gr = GR(p * .83), gs = GR(rot(p) * .31);
      vec2 bp = slope(gr) * .30 + slope(gs) * .30; // Kleinrelief der ebenen Böden
      vec3 n0 = normalize(vec3(-sk.x, 1., -sk.y));

      // ---- Wiese: große, mittlere, kleine Flecken ----
      vec3 al = mix(GRASS, PALE, smoothstep(.30, .74, a.g * .45 + b.r * .35 + n2 * .20));
      al = mix(al, DRY, smoothstep(.56, .80, a.r * .30 + b.r * .30 + n3 * .40) * .60);
      al *= (.66 + .30 * n3 + .40 * gr.b) * (.90 + .20 * n2);
      vec3 turf = al;
      float fv = 0., fk = 0.; // Furchen: Lage und Steigung

      // ---- Äcker um Städte: ganze Schläge mit Hecken, je Schlag eine Frucht oder Weide ----
      if (m.a > .02) {
        vec2 S = vec2(.98, .66), f = vec2(p.x * .94 + p.y * .34, p.y * .94 - p.x * .34) / S;
        float sh = .5 * mod(floor(f.y), 2.);
        f.x += sh;
        vec2 id = floor(f), q = fract(f), k0 = (id + .5 - vec2(sh, 0.)) * S;
        float r = h21(id);
        // Gehört die Mitte des Schlags zum Ackerland?
        if (KIND(mapUV(vec2(k0.x * .94 - k0.y * .34, k0.x * .34 + k0.y * .94)), 0.).a > .52 && r < .80) {
          float w = h21(id + 1.7) > .45 ? q.y * S.y : q.x * S.x, k = 13. + 8. * h21(id + 7.);
          vec3 cr = r < .20 ? uC[CROP] : r < .42 ? uC[CROP + 1] : r < .54 ? uC[CROP + 2] : al * 1.12;
          float fu = sin(w * k * 6.283) * .5 + .5, fd = (1. - smoothstep(.25, .6, px * k)) * step(r, .54);
          float ed = min(min(q.x, 1. - q.x) * S.x, min(q.y, 1. - q.y) * S.y) + j * .025;
          cr *= (.82 + .20 * mix(.5, fu, fd)) * (.52 + .34 * n3 + .56 * gr.b) * (.88 + .24 * h21(id + 3.)) * (.92 + .16 * b.r);
          float he = smoothstep(.052, .010, ed + (n4 - .5) * .03) * step(r, .60) * (.55 + .45 * smoothstep(.3, .6, b.g));
          cr = mix(cr, FLOOR * (.9 + 1.2 * n4), he * .8);
          float in_ = smoothstep(.0, .012, ed) * smoothstep(.30, .55, m.a + .2);
          mh = mix(mh, he * .014, in_);
          fv = w * k; fk = cos(fv * 6.283) * .030 * fd * in_ * smoothstep(.0, .03, ed - px * 2.);
          al = mix(al, cr, in_ * .94);
        }
      }

      // ---- Waldboden ----
      float fo = smoothstep(.34, .60, m.r + j * .5);
      if (fo > 0.) {
        // unter den Bäumen Laub und Nadeln, auf der Lichtung im Süden des Felds dunkles Gras
        vec2 q; hexAt(p + (b.rg - .5) * .5, q);
        float cl = (1. - smoothstep(.48, .80, abs(q.x))) * smoothstep(-.34, .0, q.y) * (1. - smoothstep(.56, .98, q.y));
        vec3 k = mix(FLOOR * (.45 + .5 * n4 + .6 * gr.b) * (.8 + .5 * b.r), turf * (.56 + .2 * n4), cl * .72);
        al = mix(al, k, fo * .92);
      }
      // ---- Wüste: Dünenkämme, ausgetrocknete Wasserläufe ----
      if (uF.w > 0.) {
        float op = (1. - fo) * (1. - smoothstep(.2, .5, m.g)) * (1. - smoothstep(.3, .6, m.a)) * (1. - smoothstep(.2, .5, m.b));
        float wd = abs(a.g * .85 + b.r * .15 - .5), wa = smoothstep(.040, .012, wd) * op * .55 * smoothstep(.45, .60, nz(p * .017 + .3).r);
        al *= 1. + .16 * op * clamp(dot(sk.xy, vec2(-.9, -.4)) * 3., -1., 1.);
        al = mix(al, mix(MUD, DRY, .5) * (.62 + .5 * CR(p * .75).a) * (.8 + .3 * gr.b), wa);
      }

      // ---- Stadt: Höfe, Pflaster, Gärten · Werke: Betonplatten ----
      float tw = smoothstep(.44, .60, m.g + j * .30) * smoothstep(.27, .33, h);
      if (tw > 0.) {
        float wk = smoothstep(.40, .60, s.b), cb = CR(p * 1.9).a, cf = 1. - smoothstep(.012, .035, px);
        vec3 t = TOWN * (.66 + .22 * n2 + .36 * gr.b) * (1. - .22 * (1. - cb) * cf);
        float ga = smoothstep(.54, .60, b.r * .6 + a.g * .4 + j * .16) * (1. - wk);
        t = mix(t, mix(LAWN, turf, .4) * (.62 + .3 * n3 + .4 * gr.b), ga * .9);
        vec2 q = abs(fract(p * vec2(2.9, 3.4)) - .5);
        float jo = smoothstep(.5 - .012 - px * 1.2, .5, max(q.x, q.y)) * (1. - smoothstep(.02, .05, px));
        vec3 k = TOWN * (.72 + .18 * n2 + .22 * gr.b) * (.93 + .14 * h21(floor(p * vec2(2.9, 3.4)))) * (1. - .35 * jo);
        k *= 1. - .26 * smoothstep(.60, .78, b.r * .5 + n3 * .5); // Ölflecken
        t = mix(t, k, wk);
        mh = mix(mh, mix(cb * .010 * (1. - ga), -jo * .008, wk), tw);
        bp *= 1. - .6 * tw;
        al = mix(al, t, tw * .95);
      }

      // ---- Fels an steilen Stellen und im Gebirge ----
      float rk = smoothstep(mix(.70, .34, m.b), mix(1.05, .74, m.b), st + j * .45);
      rk *= smoothstep(-.85, -.25, h);
      if (rk > .004) {
        vec3 rb, r = rock(vP, n0, dx, dy, rb);
        // Bauplätze am Wasser haben Ufermauern aus Quadern
        float ma = smoothstep(.45, .6, m.g) * step(m.b, .5) * smoothstep(-.35, -.2, h);
        if (ma > 0.) {
          vec2 q = vec2(abs(n0.x) > abs(n0.z) ? p.y : p.x, h) * vec2(5.6, 13.);
          q.x += .5 * mod(floor(q.y), 2.);
          vec2 e2 = min(fract(q), 1. - fract(q)) / vec2(5.6, 13.);
          float jo = mix(1., smoothstep(.002, .010 + px, min(e2.x, e2.y)), 1. - smoothstep(.012, .04, px));
          vec3 w = mix(TOWN, ROCK, .45) * (.70 + .16 * h21(floor(q)) + .30 * gr.b) * mix(.66, 1., jo);
          r = mix(r, w, ma);
          rb *= 1. - .7 * ma;
          mh = mix(mh, jo * .005, ma * rk);
        }
        // Gezeitenzone: Tang bis zur Hochwasserlinie, darüber ein heller Salzrand
        float z = smoothstep(.27, .17, h + j * .06) * (1. - m.b);
        r = mix(r, mix(DARK * .7, ALGA, .55) * (.35 + 1.1 * gr.b), z * .72);
        r += ROCK * .22 * smoothstep(.045, .0, abs(h - .275 - j * .05)) * (1. - m.b);
        r = mix(r, turf * 1.05, .75 * smoothstep(.80, .45, st) * smoothstep(.46, .60, n3) * (1. - ma)); // Bewuchs auf Absätzen
        al = mix(al, r, rk);
        mh *= 1. - rk * (1. - ma);
        n0 = normalize(n0 - rb * .55 * rk);
        bp *= 1. - rk;
      }
      // Geröll auf dem Absatz am Berg
      float scr = smoothstep(.45, .8, m.b + j * .35) * (1. - rk);
      if (scr > 0.) {
        float cs = CR(p * 2.3).a * .55 + CR(rot(p) * 1.1).a * .45;
        al = mix(al, mix(ROCK, DRY, .35) * (.50 + .8 * gr.b) * (.78 + .30 * cs), scr * mix(.38, .82, smoothstep(.36, .60, n3 * .7 + n4 * .3)));
      }

      // ---- Ufer: Sand am Strand, Schlick im Watt, Grund im Meer ----
      float be = smoothstep(-.18, -.36, h), low = smoothstep(.30, .20, h + j * .08);
      float du = smoothstep(.17, .34, h) * (1. - low); // zum Land hin wächst Dünengras hinein
      float sa = max(smoothstep(.36, .56, s.r + j * .34 + (n4 - .5) * .28 - du * .34), low) * (1. - rk * smoothstep(-.35, .0, h));
      float dg = smoothstep(.02, .30, s.r) * smoothstep(1., .55, sa) * smoothstep(.20, .30, h) * (1. - rk);
      al = mix(al, mix(DRY, SAND, .35) * (.55 + .8 * gr.b) * (.8 + .4 * n4), dg * .75);
      vec3 sd = SAND * (.80 + .14 * n2 + .22 * gr.b) * (1. - .10 * smoothstep(.55, .75, b.r));
      float mu = smoothstep(.36, .60, s.g + j * .4) * smoothstep(.16, .05, h);
      vec3 mc = MUD * (.80 + .22 * n2 + .22 * gr.b);
      mc = mix(mc, SAND * .62, smoothstep(.50, .75, b.r * .6 + n3 * .4) * .55); // sandige Rücken
      mc = mix(mc, ALGA * (.6 + .6 * n4), smoothstep(.58, .72, a.g * .5 + n3 * .5) * .55); // Grünalgen
      float ms = smoothstep(.60, .68, nz(p * .11 + 3.7).g) * smoothstep(.35, .7, c.b + n4 * .3); // Muschelbänke
      ms *= 1. - .75 * smoothstep(.012, .04, px);
      mc = mix(mc, DARK * (.35 + .7 * n4), ms * .8);
      sd = mix(sd, mc, mu);
      vec3 bd = mix(BED, SILT, smoothstep(-.42, -1.0, h)) * (.74 + .52 * n2);
      bd = mix(bd, SILT * vec3(.50, .72, .46), smoothstep(.55, .70, b.r * .6 + n3 * .4) * .80 * smoothstep(-.9, -.4, h)); // Seegras
      sd = mix(sd, bd, be);
      al = mix(al, sd, sa);
      mh *= 1. - sa;
      bp *= 1. - mix(.55, .80, mu) * sa * (1. - ms * mu);

      // Rippeln im Watt und am Strand
      float hw = smoothstep(.10, .30, s.r) * smoothstep(.12, .26, h);
      sa = max(sa * (1. - .55 * hw * smoothstep(.52, .60, n4 * .6 + c.b * .4)), be); // Grasbüschel im Sand
      float rp = dot(p, vec2(1.9, 6.1)) + (b.r - .5) * 9. + n2 * 2.4, rf = (1. - smoothstep(.20, .50, fwidth(rp))) * sa * (1. - be);
      float ra = sin(rp * 6.283) * .5 + .5, ri = rf * mix(.13, 1., mu) * smoothstep(.28, .50, c.r + .1);
      float rk2 = cos(rp * 6.283) * mix(.026, .013, mu) * ri; // Steigung der Rippeln
      al *= 1. - .10 * ri * (1. - ra);

      // ---- Straßen ----
      float ww = mix(.105, .130, max(tw, mu)), rw = smoothstep(ww + .030, ww - .015, rd + j * .05);
      if (rw > 0.) {
        float dam = max(mu, smoothstep(.45, .65, s.r)), cb = CR(p * 1.6).a, ru = smoothstep(.030, .0, abs(rd - .052));
        vec3 r = ROAD * (.68 + .22 * n2 + .40 * gr.b) * (1. - .22 * ru * (1. - tw));
        vec3 q = mix(TOWN, ROCK, .5) * (.60 + .5 * gr.b) * (.62 + .38 * cb);
        float pv = max(dam, tw * .8);
        r = mix(r, q, pv);
        al = mix(al, r, rw);
        fk *= 1. - rw;
        rk2 *= 1. - rw;
        mh = mix(mh, mix(-ru * .008, cb * .014, pv), rw);
        bp *= 1. - .5 * rw;
      }
      al *= 1. - .25 * smoothstep(ww + .10, ww + .01, rd) * (1. - rw) * (1. - mu) * step(rd, .4);

      // ---- Nässe: folgt dem Wasserstand und trocknet langsam ----
      al *= 1. - .26 * sa * (1. - mu) * smoothstep(.16, .0, h - lv + (n2 - .5) * .06) * smoothstep(-.02, .0, h - lv); // feuchter Sand
      float wl = uS.x + (n2 - .5) * .035, wet = smoothstep(wl + .028, wl - .012, h) * max(sa, rk);
      wet = max(wet, mu * .8);
      float rain = gndC.w * (1. - smoothstep(.0, .02, d));
      al *= mix(1., mix(.55, .70, mu), wet) * (1. - .30 * rain * (1. - wet));
      ro = mix(ro, .40, wet);
      ro = mix(ro, .45, rain * (.4 + .6 * max(rw, tw)));
      // Tang und Schaumreste an der letzten Hochwasserlinie
      float rim = smoothstep(.016, .0, abs(h - wl + .010 + (n3 - .5) * .035)) * sa * (1. - rk) * smoothstep(.015, .05, h - lv);
      al = mix(al, vec3(.60, .58, .52), rim * smoothstep(.50, .75, e.b) * .55);
      al = mix(al, DARK * .5, smoothstep(.012, .0, abs(h - .172 + j * .05)) * smoothstep(.42, .6, n4) * smoothstep(.5, .8, s.r) * step(lv, h) * .7);

      // ---- Pfützen, die nach dem Ablaufen stehen bleiben ----
      float hol = smoothstep(.995, .93, sk.z) * .10; // in Mulden eher
      float pu = mu * (1. - rw) * smoothstep(.56 - .05 * uS.y, .585, 1. - (c.r * .55 + b.r * .45) + hol - .030 * ra * rf) * step(lv, h) * smoothstep(.50, .22, st) * (1. - ms);
      pu = max(pu, rain * smoothstep(.60, .68, n2 * .6 + c.r * .4) * (1. - smoothstep(.12, .3, st)) * (.25 + .75 * max(rw, tw)));
      float film = mu * wet * (1. - pu) * (1. - rw) * step(lv, h) * smoothstep(.75, .25, ra) * rf * smoothstep(.36, .56, 1. - c.r + .06 * uS.y);
      mh *= 1. - pu;
      bp *= 1. - .9 * pu;
      rk2 *= 1. - pu;
      al = mix(al, al * mix(.30, .55, smoothstep(.4, 1., pu)) + SEAS * .04, pu);
      ro = mix(ro, .09, pu);

      // ---- Schnee: Gipfel, Arktis, Wetter ----
      float up = n0.y, sn = smoothstep(uF.x - .10, uF.x + .16, h + (n3 - .5) * .42 + (a.r - .5) * .1) * smoothstep(.40, .62, up + j * .22) * (1. - .85 * uF.y * rw) * (1. - .55 * uF.y * tw);
      sn = max(sn, uF.y * smoothstep(.52, .74, up + j * .3) * smoothstep(.24, .36, h + j * .06) * (1. - .85 * rw) * (1. - .55 * tw));
      sn = max(sn, wea.x * smoothstep(.45, .85, up) * smoothstep(.24, .58, n3 + up * .32) * smoothstep(-.02, .06, h - lv) * (1. - .5 * rw) * (1. - .62 * sa * (1. - .6 * smoothstep(.45, .65, n2 * .5 + b.r * .5))));
      float dr = b.g * .5 + n2 * .3 + gs.b * .5; // Verwehungen
      sn *= 1. - uF.y * .75 * smoothstep(.60, .74, a.g * .45 + n3 * .35 + (1. - dr) * .30) * (1. - smoothstep(.5, .9, wea.x));
      vec3 sw = CAP * mix(vec3(.50, .58, .70), vec3(.74, .75, .76), smoothstep(.35, .85, dr)) * (.90 + .16 * gr.b) * mix(.86, 1., ao);
      al = mix(al, sw, sn);
      ro = mix(ro, .62, sn);
      mh *= 1. - sn;
      fk *= 1. - .8 * sn;
      rk2 *= 1. - .8 * sn;
      bp *= 1. - .45 * sn;
      al = mix(al, vec3(.40, .27, .14), wea.y * .42 * up * (1. - sn));

      vec3 n = n0;
#ifndef LOW
      n = bumped(vP, normalize(n0 - vec3(bp.x, 0., bp.y)), mh);
      n = bent(vP, bent(vP, n, rp, rk2), fv, fk);
#endif

      // ---- Unter Wasser: Farbe schluckt der Weg durchs Wasser, darüber tanzt das Lichtnetz ----
      float sub = smoothstep(.0, .012, d);
      if (d > 0.) {
        float k1 = nz(p * .46 + eye.w * vec2(.013, .007)).b, k2 = nz(rot(p) * .55 - eye.w * vec2(.009, .012)).b;
        float ca = pow(min(k1, k2) * 1.55, 4.) * exp(-d * 1.9) * smoothstep(.0, .12, d);
        al *= 1. + ca * 1.5 * (1. - .7 * sunC.w);
        al *= exp(-(path(vP, v, lv) + d * .8) * uK);
        ro = 1.;
      }
      vec3 glow = vec3(0.);
      if (uF.z > 0. && h > .2) {
        // Risse in der Kruste: meist nur dunkle Glut, an wenigen Stellen fließt es hell
        float cr = CR(p * .50 + (b.rg - .5) * .12).a, hot = a.r * .55 + b.r * .25 + n3 * .20;
        float ma = max(smoothstep(.55, .72, hot) * smoothstep(.35, .7, m.b), smoothstep(.70, .80, hot) * .8) * (1. - tw) * (1. - fo) * (1. - rw) * (1. - smoothstep(.1, .3, m.a));
        float be2 = .72 + .28 * sin(eye.w * .9 + n2 * 9.), la = smoothstep(.42, .04, cr) * smoothstep(.35, .9, ma), ember = smoothstep(.85, .2, cr) * ma;
        al *= 1. - .6 * ember;
        glow = (vec3(1., .15, .02) * ember * .16 + mix(vec3(1., .16, .015), vec3(1., .46, .10), smoothstep(.5, 1., la)) * la * 1.7) * be2 * uF.z;
      }
      vec3 col = lit(al, n, vP, ro, 0., ao) + glow;
      // Himmel in Pfützen und auf nassem Schlick
      float nv = max(v.y, .05);
      vec2 zi = (texture(tWave, p * .42 + eye.w * .012).rg - .5) * (.10 + .10 * length(wind.xy));
      vec3 rf3 = reflect(-v, normalize(vec3(-sk.x * .3 + zi.x, 1., -sk.y * .3 + zi.y)));
      vec3 sp = sky(rf3);
      float wo = smoothstep(.42, .70, textureLod(tNoise, rf3.xz / (rf3.y + .4) * .16 + p * .012, 2.).r);
      sp = mix(sp * vec3(.72, .86, 1.), vec3(dot(sp, vec3(.40))) * 1.35, wo * (1. - .6 * sunC.w));
      col += sp * (pu * (.17 + .8 * pow(1. - nv, 4.)) + wet * mu * .05 + film * .13) * (1. - sub);
      float gz = pow(max(dot(normalize(v + sun.xyz), normalize(vec3(zi.x * 1.6, 1., zi.y * 1.6))), 0.), 400.);
      col += sunC.rgb * gz * pu * .5 * shadow(vP, vec3(0., 1., 0.)) * (1. - sub);
      // Fensterlicht auf dem Pflaster
      col += vec3(1., .55, .22) * .16 * tw * sunC.w * smoothstep(.35, .75, b.g) * (1. - sub);
      col = mix(hexes(col, vP.xz), col, sub);
      o = vec4(haze(fow(col, vP.xz), vP), 1.);
    }`;
  const CAST_FS = `out vec4 o; void main() { o = vec4(1.); }`;

  // Schnittkanten: Erdschichten und Gestein. Das Licht des Kartenzimmers fällt von vorn darauf.
  const CUT_VS = `
    layout(location = 0) in vec4 aP; // Spalte, Zeile, oben 1 | unten 0, Seite 0 W · 1 O · 2 N · 3 S
    uniform vec4 uG;
    out vec3 vP; out float vT; flat out vec3 vN;
    void main() {
      float h = texelFetch(tHeight, ivec2(aP.xy), 0).r;
      vP = vec3(uG.x + aP.x * uG.z, aP.z > .5 ? h : ${BASE.toFixed(2)}, uG.y + aP.y * uG.w);
      vT = h;
      vN = aP.w < .5 ? vec3(-1., 0., 0.) : aP.w < 1.5 ? vec3(1., 0., 0.) : aP.w < 2.5 ? vec3(0., 0., -1.) : vec3(0., 0., 1.);
      gl_Position = VP * vec4(vP, 1.);
    }`;
  const ROOM = `
    /** Weiches Licht des Zimmers auf senkrechten Flächen: Tageslicht von schräg vorn, nachts die Lampe. */
    vec3 room(vec3 n) {
      float f = max(dot(n, normalize(vec3(.35, .55, .76))), 0.), r = max(dot(n, normalize(vec3(.95, .3, -.1))), 0.);
      return skyC.rgb * .55 + sunC.rgb * (.20 * f + .10 * r) + vec3(1., .62, .32) * (.05 + .40 * sunC.w) * (.35 * f + r);
    }
  `;
  const CUT_FS = `${COMMON}${ROOM}
    uniform vec3 uE[4]; // Mutterboden, Erde, Lehm, Fels
    in vec3 vP; in float vT; flat in vec3 vN; out vec4 o;
    void main() {
      vec2 q = vec2(abs(vN.x) > .5 ? vP.z : vP.x, vP.y);
      vec4 a = nz(q * vec2(.11, .5)), b = nz(q * vec2(.6, .9)), c = nz(q * 1.9), g = nz(q * vec2(.05, .02) + .5);
      float t = vT - vP.y, land = smoothstep(.18, .30, vT), w = (g.r - .5) * .34 + (a.r - .5) * .14, k = w - vP.y, mh;
      // Mutterboden mit Wurzeln, darunter Erde
      vec3 al = uE[1] * (.70 + .55 * b.g) * (.85 + .3 * c.g);
      al = mix(al, uE[0] * (.65 + .7 * c.g), smoothstep(.095, .055, t + (b.g - .5) * .07) * land);
      al = mix(SAND * .82 * (.8 + .3 * c.g), al, max(land, smoothstep(.06, .11, t + (b.g - .5) * .06)));
      mh = b.g * .02 + c.g * .012;
      // Lehm, Kiesband, Mergel
      al = mix(al, uE[2] * (.74 + .45 * b.g) * (.9 + .2 * sin((k + b.r * .05) * 90.)), smoothstep(.10, .15, k));
      float px = length(fwidth(q)), kb = smoothstep(.36, .39, k) * smoothstep(.52, .48, k), pe = mix(smoothstep(.75, .20, c.b), .45, smoothstep(.006, .022, px));
      al = mix(al, mix(uE[2] * .45, uE[3] * 1.35, pe) * (.75 + .5 * b.g), kb);
      mh = mix(mh, pe * .006, kb);
      // Fels in gebrochenen Bänken
      float rk = smoothstep(.66, .72, k + (b.r - .5) * .16), y = k * 5.2 + (a.g - .5) * .9, f = fract(y), id = floor(y);
      float aa = px * 5., jo = smoothstep(.10 + aa, .0, min(f, 1. - f)), cr = smoothstep(.035 + px * .6, .0, abs(fract(q.x * (.55 + .3 * h11(id)) + h11(id + 5.) + (b.g - .5) * .12) - .5));
      vec3 r = uE[3] * (.62 + .55 * h11(id + 2.)) * (.70 + .55 * b.g) * (1. - .62 * max(jo, cr * .8)) * (1. + .22 * smoothstep(.62, .92, f)); // Oberkanten fangen Licht
      r = mix(r, uE[2] * .8, .35 * smoothstep(.6, .8, h11(id + 9.)));
      al = mix(al, r, rk);
      mh = mix(mh, b.g * .035, rk);
      al = mix(al, uE[1] * .62, smoothstep(.028, .0, abs(k - .69 + (b.r - .5) * .16))); // Fuge zwischen Lehm und Fels
      vec3 n = vN;
#ifndef LOW
      n = bumped(vP, vN, mh);
#endif
      vec3 v = normalize(eye.xyz - vP);
      float dep = smoothstep(${BASE.toFixed(2)}, ${(BASE + 1.2).toFixed(2)}, vP.y), under = smoothstep(.0, .05, skyC.w - vP.y) * step(vT, skyC.w);
      vec3 col = al * room(n) * mix(.42, 1., dep);
      col += pow(max(dot(n, normalize(v + vec3(.35, .55, .76))), 0.), 24.) * .05 * sunC.rgb * rk;
      vec2 p = clamp(vP.xz, uX.xy + .5, uX.zw - .5);
      o = vec4(fow(col, p), 1.);
    }`;

  // Himmel über der offenen See: Dunst am Horizont, Sonne oder Mond, nachts Sterne, Wolken je nach Wetter
  const DOME = `
    float billow(vec2 u) { return nz(u).r * .60 + nz(u * 2.3 + .37).r * .26 + nz(u * 6.1 + .11).g * .14; }
    vec3 dome(vec3 d) {
      float h = max(d.y, 0.), n = sunC.w, wet = gndC.w, s = max(dot(d, sun.xyz), 0.), fair = (1. - n) * (1. - wet);
      vec3 low = fogC.rgb * mix(1.02, .80, n), c = mix(low, skyC.rgb * mix(mix(vec3(1.2), vec3(.52, .92, 1.42), fair), vec3(.16), n), 1. - exp(-h * mix(3.4, 4.6, fair)));
      c += sunC.rgb * (pow(s, 5.) * .055 + pow(s, 48.) * .12) * (1. - .85 * wet);
      vec2 u = d.xz / (h + .17) * .050 + eye.w * vec2(.0011, .0006);
      float k = billow(u), th = mix(.53, .34, wet), cl = smoothstep(th, th + .15, k) * smoothstep(.005, .12, h), thick = smoothstep(th + .02, th + .26, k);
      if (n > .02) {
        // Sterne: je Zelle höchstens einer, manche hell, sie flimmern leicht
        vec3 g = d * 74., i = floor(g), f = fract(g) - .5;
        float a = h21(i.xy + i.z * 7.31), b = h21(i.yz + i.x * 3.17), l = length(f - (vec3(a, b, fract(a * 17.)) - .5) * .5);
        c += vec3(.75, .85, 1.) * smoothstep(.13, .0, l) * step(.86, b) * (.25 + 1.5 * a * a * a) * (.75 + .25 * sin(eye.w * (2. + 3. * a) + b * 40.)) * n * smoothstep(.02, .22, h) * (1. - cl);
      }
      // Wolken: zur Sonne hin hell, im Kern dunkel
      float side = clamp((k - billow(u + sun.xz * .010)) * 5., -1., 1.);
      vec3 cc = mix(low * 1.10 + sunC.rgb * .10, skyC.rgb * .50 + low * .18, thick) * mix(1., .55, wet) + sunC.rgb * max(side, 0.) * .10 * (1. - .7 * wet);
      c = mix(c, cc * mix(1., .55, n), cl * .92);
      // Wetterleuchten hinter den Wolken
      c += wind.w * vec3(.62, .72, 1.) * (.20 + .9 * k * smoothstep(.0, .3, h));
      float disc = smoothstep(.99950, .99968, s) * (1. - cl) * (1. - wet);
      c += mix(sunC.rgb * 4., vec3(.95, .97, 1.) * (.75 + .5 * nz(d.xy * 9.).r), n) * disc;
      return c;
    }
  `;
  const SKY_VS = `
    out vec2 vQ;
    void main() { vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; gl_Position = vec4(vQ, .999999, 1.); }`;
  const SKY_FS = `${DOME}
    uniform mat4 uI; // Bild -> Welt
    uniform vec4 uO; // offene See: Anteil, Umkreis um den Block, Dunkel des Zimmers
    in vec2 vQ; out vec4 o;
    void main() {
      vec4 q = uI * vec4(vQ, 1., 1.);
      vec3 d = normalize(q.xyz / q.w - eye.xyz);
      o = vec4(mix(vec3(uO.z), dome(d), uO.x), 1.);
    }`;

  // Wasserfläche
  const SEA_VS = `${GRID}${SWELL}
    out vec3 vP;
    void main() {
      vec2 c = cell();
      vec2 p = uG.xy + c * uG.zw;
      float lv = skyC.w;
      vP = vec3(p.x, lv + swell(p, lv - high(c)), p.y);
      gl_Position = VP * vec4(vP, 1.);
    }`;
  // Offene See rund um den Block, bis zum Horizont. Ein Stück weit liegt sie noch unter seinem Wasser, damit keine Naht bleibt
  const WIDE_VS = `${SWELL}${COAST}
    layout(location = 0) in vec3 aP;
    uniform vec4 uX;
    out vec3 vP;
    void main() {
      vec2 p = aP.xz, e = clamp(p, uX.xy, uX.zw);
      float l = length(p - e), d = skyC.w - (l > 0. ? coast(e, p - e, ground(e)) : ground(e));
      vP = vec3(p.x, skyC.w + swell(p, d) * (1. - smoothstep(4., 13., l)), p.y);
      // Unter dem Wasser des Blocks liegt sie tiefer: Sonst sticht bei Sturm ihr Grund durch die Wellen. Gerechnet wird
      // sie weiter wie an der Oberfläche, damit am Rand kein Strich entsteht
      vec2 q = min(p - uX.xy, uX.zw - p);
      gl_Position = VP * vec4(vP - vec3(0., min(max(min(q.x, q.y), 0.) * 2., .5), 0.), 1.);
    }`;
  const SEA_FS = `${COMMON}${DOME}${COAST}
    in vec3 vP; out vec4 o;
    vec2 rings(vec2 p) {
      vec2 r = vec2(0.);
      for (int k = 0; k < 2; k++) {
        vec2 q = p * (3.3 + 1.7 * float(k)) + float(k) * 7.3, i = floor(q);
        float h = h21(i + float(k) * 19.), a = fract(eye.w * (.8 + h * .5) + h * 7.);
        vec2 f = fract(q) - .5 - (vec2(h21(i + 3.1), h21(i + 8.7)) - .5) * .4;
        float l = length(f), w = (l - a * .34) * 26.;
        r += f / max(l, .02) * cos(clamp(w, -1.57, 1.57)) * sign(-w) * (1. - a) * smoothstep(0., .1, a);
      }
      return r;
    }
    /** Wellen, kubisch vergrößert: Aus der Nähe zeichnet die einfache Zwischenrechnung sonst ein Gewebe aufs Wasser.
        px: Weite eines Bildpunkts in u, z: um so viele Stufen gröber. */
    vec4 wave(vec2 u, float px, int z) {
      float n = float(textureSize(tWave, z).x), l = log2(max(px * n, 1.));
      if (uS.w < .5 || l > .8) return texture(tWave, u, float(z) * 1.3);
      l += float(z);
      u = u * n - .5;
      vec2 i = floor(u), f = u - i, q = 1. - f;
      vec2 a = q * q * q / 6., b = (4. - 6. * f * f + 3. * f * f * f) / 6., d = f * f * f / 6., c = 1. - a - b - d;
      vec2 g = a + b, h = c + d, r = (i + b / g - .5) / n, s = (i + d / h + 1.5) / n;
      return g.y * (g.x * textureLod(tWave, r, l) + h.x * textureLod(tWave, vec2(s.x, r.y), l))
        + h.y * (g.x * textureLod(tWave, vec2(r.x, s.y), l) + h.x * textureLod(tWave, s, l));
    }
    /** Schaumkronen im Sturm: kurze Kämme auf den Wellenrücken, die aufreißen und in Windrichtung ausziehen. */
    float caps(vec2 a, float t) {
      float o = 0.;
      for (int k = 0; k < 3; k++) {
        float b = float(k);
        vec2 q = (a - vec2(t * (.36 - .06 * b), 0.)) * vec2(.78, 1.30) * (1. + .5 * b) + b * vec2(3.7, 8.1);
        q.x += h21(vec2(floor(q.y), b)) * 7.;
        vec2 i = floor(q), f = fract(q);
        float h = h21(i + b * 17.), l = fract(t * (.12 + .10 * h) + h * 11.), e = h21(i + 5.3);
        vec2 d = f - vec2(.78, .5 + (e - .5) * .34);
        d.x += d.y * d.y * 2.2; // in der Mitte läuft der Kamm voraus
        float m = smoothstep(.030, -.015, d.x) * smoothstep(-mix(.10, .62, l), -.01, d.x) * smoothstep(.10 + .14 * e, .02, abs(d.y));
        o = max(o, m * smoothstep(.0, .10, l) * smoothstep(1., .30, l) * step(.25, h));
      }
      return o;
    }
#ifdef OPEN
    float land(vec2 p) { vec2 e = clamp(p, uX.xy, uX.zw); return coast(e, p - e, ground(e)); }
    /** Grund, den man an der Stelle p durch d tiefes Wasser sieht; gemalt wie im Block (GROUND_FS), damit an seinem Rand keine
        Kante entsteht. mud: Anteil Watt, st: Gefälle, ao: Verschattung. */
    vec3 seabed(vec3 p, vec3 v, float d, float mud, float st, float ao) {
      float l = d / max(v.y, .2), h = p.y - d;
      vec2 q = p.xz - v.xz * l;
      q += (texture(tWave, q * .31 + eye.w * vec2(.021, .017)).rg - .5) * min(d, .5) * .16;
      vec4 b = nz(rot(q) * .17), c = nz(q * .53 + b.rg * .06), gr = texture(tGrain, vec3(q * .83, 0.));
      vec3 sd = SAND * (.80 + .14 * b.g + .22 * gr.b), bd = mix(BED, SILT, smoothstep(-.42, -1., h)) * (.74 + .52 * b.g);
      mud = smoothstep(.36, .60, mud + (c.g - .5) * .4) * smoothstep(.16, .05, h);
      sd = mix(sd, MUD * (.80 + .22 * b.g + .22 * gr.b), mud);
      bd = mix(bd, SILT * vec3(.50, .72, .46), smoothstep(.55, .70, b.r * .6 + c.g * .4) * .80 * smoothstep(-.9, -.4, h));
      sd = mix(sd, mix(DARK * .9, ALGA, .45) * (.45 + .9 * gr.b), smoothstep(.70, 1.05, st + (c.g - .5) * .45) * smoothstep(-.85, -.25, h)); // Fels mit Tang
      vec3 al = mix(sd, bd, smoothstep(-.18, -.36, h)) * mix(.55, .70, mud); // nass
      float k1 = nz(q * .46 + eye.w * vec2(.013, .007)).b, k2 = nz(rot(q) * .55 - eye.w * vec2(.009, .012)).b;
      al *= 1. + pow(min(k1, k2) * 1.55, 4.) * exp(-d * 1.9) * smoothstep(.0, .12, d) * 1.5 * (1. - .7 * sunC.w) * smoothstep(1., .4, st);
      return lit(al * exp(-(l + d * .8) * uK), vec3(0., 1., 0.), vec3(q.x, h, q.y), 1., 0., ao);
    }
#endif
    /** Abstand zum Ufer beim gezeigten Wasserstand. */
    float shore(vec3 r) {
      float k = clamp(skyC.w / .22, -1., 1.);
      return 2.55 * (k < 0. ? mix(r.g, r.r, -k) : mix(r.g, r.b, k));
    }
    void main() {
      vec2 p = vP.xz, uv = mapUV(p);
      float g = texture(tHeight, uv).r, t = eye.w, storm = length(wind.xy);
      vec4 sk = texture(tSkin, uv), s = KIND(uv, 1.), rm = KIND(uv, 2.);
      vec3 v = normalize(eye.xyz - vP);
      float off = 0.; // so weit draußen vor dem Block
#ifdef OPEN
      vec2 pe = clamp(p, uX.xy, uX.zw), in2 = min(p - uX.xy, uX.zw - p);
      off = length(p - pe);
      float edge = off > 0. ? off : -min(in2.x, in2.y), rand = uO.y + (nz(p * .11).r - .5) * min(uO.y * .5, 3.);
      if (edge > rand || h21(gl_FragCoord.xy) > smoothstep(-1.15, -.25, edge)) discard;
      float deep = smoothstep(.0, 3.5, off);
      if (off > 0.) {
        vec2 x = vec2(.06, 0.);
        g = land(p);
        sk.xy = off < 3.5 ? (vec2(land(p + x.xy), land(p + x.yx)) - g) / x.x : vec2(0.);
      }
      s.a = mix(s.a, 1., deep);
      rm = mix(rm, vec4(1., 1., 1., 0.), deep);
#endif
      vec2 w = normalize(wind.xy + vec2(1e-4, 0.)), ex = vec2(.12, 0.);
      float n0 = nz(p * .19 + t * .004).r;
      // Das Wasser leckt am Ufer vor und zurück
      float d = vP.y - g + sin(t * .8 + n0 * 15.) * .008, dd = max(d, 0.);
      float sr = shore(rm.rgb), sd = dd / max(length(sk.xy), .06);
#ifdef OPEN
      if (off > 0.) sr = max(sr, min(sd, 2.55)); // vor dem Block kennt nur die Küste den Abstand
#endif
      sd = min(sr, sd);
      vec2 gs = vec2(shore(KIND(mapUV(p + ex.xy), 2.).rgb), shore(KIND(mapUV(p + ex.yx), 2.).rgb)) - sr;
      gs /= max(length(gs), .02);
#ifdef OPEN
      gs = mix(gs, -sk.xy / max(length(sk.xy), .02), smoothstep(.0, .3, off)) * (1. - deep);
#endif

      // ---- Wellen ----
      float px = length(fwidth(p));
      vec4 w1 = wave(p * .083 - w * t * .021, px * .083, 0), w2 = wave(rot(p) * .19 - rot(w) * t * .034, px * .19, 0), w3 = wave(rot(rot(p)) * .43 + vec2(-.043, .037) * t, px * .43, 1); // eine Stufe gröber: sonst Moiré mit dem Bildraster
      float calm = rm.a * smoothstep(-.10, -.19, skyC.w); // Tümpel im Watt
      float open = s.a * (1. - calm), am = (.09 + .12 * open) * (.55 + .85 * storm) * smoothstep(.0, .25, dd);
      float gale = smoothstep(.55, 1.4, storm), far = 1. - .75 * smoothstep(.03, .16, px);
      vec2 nn = ((w1.rg - .5) * 1.3 + (w2.rg - .5) * 1.1 + (w3.rg - .5) * .8 * far) * am * 2. * far;
      float rain = smoothstep(.6, 1., gndC.w);
      if (rain > 0.) nn += rings(p) * .10 * rain * (1. - smoothstep(.02, .06, px));
      // Brecher: Kämme laufen zum Ufer, je flacher, desto dichter
      float near = smoothstep(1.35, .30, sr) * smoothstep(.0, .06, dd) * smoothstep(.95, .40, dd);
      float ph = sr * 1.65 + t * .17 + n0 * 2.2 + (w2.b - .5) * .25, f = fract(ph), id = floor(ph);
      float seg = smoothstep(.40, .62, nz(p * .085 + id * .37).r) * (.45 + .55 * open);
      nn += gs * near * seg * (.10 + .10 * storm) * (smoothstep(.0, .10, f) * smoothstep(.45, .10, f) - .35 * smoothstep(.80, 1., f));
      vec3 n = normalize(vec3(-nn.x, 1., -nn.y));

      // ---- Farbe nach Tiefe ----
      float pl = dd / max(v.y, .3) + dd * .8, tr = exp(-pl * dot(uK, vec3(.12, .55, .33)) * 1.05);
      float sh = shadow(vP, vec3(0., 1., 0.)) * cloud(p);
      vec3 li = sunC.rgb * max(sun.y, 0.) * (.35 + .65 * sh) + skyC.rgb * 1.15;
      vec3 sc = mix(SEAS, SEAD, 1. - exp(-dd * 2.3));
      sc *= .92 + .22 * (w1.b - .5) + .20 * (n0 - .5);
      // Licht schimmert durch Wellenkämme
      sc += SEAS * (.30 * smoothstep(.55, .95, w1.b * .6 + w2.b * .4) * (.3 + storm * .5) * open + .5 * near * seg * smoothstep(.0, .08, f) * smoothstep(.35, .08, f));
      vec3 c = sc * li * (1. - tr);

      // ---- Spiegelung und Glitzern ----
      float nv = clamp(dot(n, v), 0., 1.), F = .02 + .98 * pow(1. - nv, 5.) * (1. - .35 * open * min(1., storm));
      vec3 r = reflect(-v, n);
      r.y = abs(r.y);
      vec3 sr3 = sky(r) * (.88 + .40 * smoothstep(.45, .75, textureLod(tNoise, r.xz / (r.y + .5) * .13 + t * .002, 3.).r) * (1. - .7 * sunC.w));
      vec3 hv = normalize(v + sun.xyz), n5 = normalize(vec3(-nn * .9 - (texture(tWave, rot(p) * 1.1 + t * .045).rg + texture(tWave, p * 2.7 - t * .06).rg * .8 - .9) * (.26 + .30 * open), 1.).xzy);
      float gl = max(dot(n5, hv), 0.), tw = nz(p * 2.6 + t * vec2(.05, -.03)).g;
      float fern = smoothstep(.018, .07, px);
      float sp = pow(gl, mix(520., 260., fern)) * 2.6 * mix(smoothstep(.36, .62, tw), .22, fern) + pow(max(dot(n, hv), 0.), 90.) * .14;
      vec3 re = sr3 * F + sunC.rgb * sp * (1. - .9 * gale) * sh * smoothstep(.0, .1, dd) * (1. + .3 * sunC.w - .8 * sunC.w * fern);
      float al = (1. - tr) * (1. - F) + F;

      // ---- Schaum: Saum am Ufer, Brecher, Gischt an Klippen, Schaumkronen ----
      vec2 q = p + (w2.rg - .5) * .14 - gs * (.5 - f) * .10 * near;
      float c1 = nz(q * .62 + t * vec2(.008, -.005)).b, c2 = nz(rot(q) * 1.45 - t * vec2(.006, .010)).b, c3 = nz(q * 2.9).g;
      float web = c1 * .58 + c2 * .44 + (c3 - .5) * .45;
      float cliff = smoothstep(.7, 1.6, length(sk.xy)), pul = .5 + .5 * sin(t * .9 + n0 * 22.);
      float f1 = exp(-sd * 17.) * .80 + exp(-sd * 5.) * .22 * (.5 + .5 * pul) + cliff * exp(-sr * 9.) * (.25 + .30 * pul) * (.5 + open);
      float f2 = exp(-f * 4.6) * smoothstep(1., .97, f) * seg * near * smoothstep(.03, .16, sr) * (.60 + .30 * storm);
      f2 += .25 * near * seg * smoothstep(.9, .2, f) * (1. - near * .3);
      f1 *= 1. - .92 * calm;
      float f4 = uS.z * (smoothstep(.045, .0, dd) * .80 + .42 * smoothstep(.17, .03, dd) * smoothstep(.36, .62, nz(p * .23 + t * .01).g));
      float fo = 1. - (1. - clamp(f1, 0., .95)) * (1. - clamp(f2, 0., .9)) * (1. - clamp(f4, 0., .9));
      fo = smoothstep(1.02 - fo, 1.42 - fo, web) * smoothstep(.0, .010, dd);
      if (gale > 0.) {
        // Streifen liegen in Windrichtung, der Schaum darin reißt faserig auf
        vec2 a = vec2(dot(p, w), dot(p, vec2(-w.y, w.x))) + (w2.rg - .5) * .10;
        float fib = nz(a * vec2(.55, 2.6) - vec2(t * .16, 0.)).b, lane = nz(a * vec2(.05, .55) - vec2(t * .012, 0.)).r;
        float cap = caps(a, t) * smoothstep(.20, .62, fib + .10) + .20 * smoothstep(.56, .74, lane) * smoothstep(.40, .75, fib);
        fo = max(fo, cap * gale * (.35 + .65 * open) * smoothstep(.15, .5, dd) * (1. - .5 * smoothstep(.05, .14, px)) * .80);
      }
      vec3 fl = vec3(.74, .79, .80) * (li * .60 + .03);
      vec3 rgb = c * (1. - F) + re;
      rgb = mix(rgb, fl, fo * .90);
      al = mix(al, 1., fo * .90);
      float ed = smoothstep(.0, .014, dd);
      rgb *= ed;
      al *= ed;
#ifdef OPEN
      vec3 bed = vec3(0.);
      if (deep < .98) bed = seabed(vP, v, dd, s.g, length(sk.xy), mix(sk.z, 1., deep));
      rgb = edge < -.06 ? bed : rgb + (1. - al) * bed; // am Rand schon Wasser: Die Flächen liegen nicht genau übereinander
      // Zieht sich die See zurück, läuft ihr Rand als Schaum aus
      rgb = mix(rgb, vec3(.74, .79, .80) * (li * .60 + .03), smoothstep(.9, .0, rand - edge) * smoothstep(.30, .62, web) * .85 * step(uO.x, .999));
      rgb = haze(mix(fow(rgb, p), rgb, smoothstep(0., 5., off)), vP);
      // In der Ferne geht sie in den Dunst über, bleibt aber einen Hauch dunkler als der Himmel: So steht eine Kimm im Bild
      o = vec4(mix(rgb, dome(normalize(vec3(-v.x, .012, -v.z))) * .84, .92 * (1. - exp(-pow(off / 62., 1.35)))), 1.);
      return;
#endif

      // Markierungen decken den Grund mit ab: hexes() ist linear, also getrennt nach Faktor und Zugabe
      rgb = fow(rgb / max(al, .001), p) * al;
      vec3 hb = hexes(vec3(0.), p);
      float ha = hexes(vec3(1.), p).g - hb.g, on = smoothstep(.0, .02, dd);
      ha = mix(1., ha, on);
      rgb = rgb * ha + hb * on;
      al = 1. - ha * (1. - al);
      o = vec4(haze(rgb / max(al, .001), vP) * al, al);
    }`;
  // Seitenwände des Wassers: wie gegossenes Harz
  const SIDE_VS = `${SWELL}
    layout(location = 0) in vec4 aP;
    uniform vec4 uG;
    out vec3 vP; out float vT; flat out vec3 vN;
    void main() {
      vec2 p = uG.xy + aP.xy * uG.zw;
      float h = texelFetch(tHeight, ivec2(aP.xy), 0).r, lv = skyC.w;
      vT = lv + swell(p, lv - h);
      vP = vec3(p.x, aP.z > .5 ? max(vT, h) : h, p.y);
      vN = aP.w < .5 ? vec3(-1., 0., 0.) : aP.w < 1.5 ? vec3(1., 0., 0.) : aP.w < 2.5 ? vec3(0., 0., -1.) : vec3(0., 0., 1.);
      gl_Position = VP * vec4(vP + vN * .002, 1.);
    }`;
  const SIDE_FS = `${COMMON}
    uniform vec4 uO;
    in vec3 vP; in float vT; flat in vec3 vN; out vec4 o;
    void main() {
      vec3 v = normalize(eye.xyz - vP), r = refract(-v, vN, .74), q = vP;
      // Weg im Block bis zum Grund
      float l = 0., st = .10;
      for (int i = 0; i < 12; i++) {
        q += r * st;
        if (q.y < ground(q.xz) || any(lessThan(q.xz, uX.xy)) || any(greaterThan(q.xz, uX.zw))) break;
        l += st; st *= 1.32;
      }
      float d = vT - vP.y, tr = exp(-l * dot(uK, vec3(.12, .5, .38)));
      vec3 li = sunC.rgb * (.22 + .35 * max(dot(vN, sun.xyz), 0.)) + skyC.rgb;
      vec3 c = mix(SEAS * 1.15, SEAD, 1. - exp(-d * 2.0)) * li * exp(-d * .35);
      float F = .04 + .96 * pow(1. - clamp(dot(v, vN), 0., 1.), 5.);
      vec3 rf = reflect(-v, vN);
      vec3 rgb = c * (1. - tr) + mix(skyC.rgb * .35, sky(rf), smoothstep(-.1, .4, rf.y)) * F;
      float al = 1. - tr * (1. - F);
      // Kante oben: heller Meniskus
      float e = smoothstep(.030, .0, d);
      rgb += (SEAS * 1.6 + .12) * li * e * .55;
      al = mix(al, 1., e * .6);
      al *= smoothstep(.0, .01, vT - vP.y + .012) * (1. - smoothstep(.1, 1.4, uO.y)); // liegt See davor, sieht man die Wand nicht
      vec2 p = clamp(vP.xz, uX.xy + .5, uX.zw - .5);
      o = vec4(haze(fow(rgb / max(al, .001), p), vP) * al, al);
    }`;

  // Pflanzen, Steine, Kleinzeug: wie die Modelle in gl.js, aber mit eigenem Laub. Kronen sind unten dunkler, leuchten
  // gegen die Sonne und unterscheiden sich von Baum zu Baum.
  const FLORA_VS = `
    layout(location = 0) in vec3 aP; layout(location = 1) in vec4 aN; layout(location = 2) in vec4 aC;
    layout(location = 3) in vec4 iA; layout(location = 4) in vec4 iB; layout(location = 5) in vec4 iC;
    layout(location = 6) in vec4 iT; layout(location = 7) in vec4 iF;
    out vec3 vP, vN; out vec4 vC; out float vH; flat out vec4 vT; flat out int vM; flat out float vF;
    void main() {
      int m = int(aC.a * 255. + .5);
      vec4 p = vec4(aP, 1.);
      vec3 o = vec3(iA.w, iB.w, iC.w);
      vP = vec3(dot(iA, p), dot(iB, p), dot(iC, p));
      vH = aP.y / max(iF.w, .02);
      vF = mix(1.9, 1., smoothstep(.15, .5, iF.w)); // Kräuter und Schilf heller als Kronen
      if (m == 7) {
        float h = max(0., vP.y - o.y), k = eye.w * 1.7 + o.x * .9 + o.z * 1.3;
        vP.xz += wind.xy * h * h * (.10 + .07 * sin(k) + .04 * sin(k * 2.7 + p.x * 3.));
      }
      vN = normalize(vec3(dot(iA.xyz, aN.xyz), dot(iB.xyz, aN.xyz), dot(iC.xyz, aN.xyz)));
      vC = vec4(aC.rgb, aN.w); vT = iT; vM = m;
      gl_Position = VP * vec4(vP, 1.);
    }`;
  const FLORA_FS = `
    uniform vec4 uL; // Laub: Farbton rgb, Sättigung
    in vec3 vP, vN; in vec4 vC; in float vH; flat in vec4 vT; flat in int vM; flat in float vF; out vec4 o;
    void main() {
      vec3 n = normalize(gl_FrontFacing ? vN : -vN), c = vC.rgb * vC.rgb, e = vec3(0.);
      float ro = .88, me = 0., ao = clamp(vC.a, 0., 1.), up = smoothstep(.45, .85, n.y);
      if (vM == 2) { ro = .4; me = .7; }
      else if (vM == 4) { ro = .12; me = .25; }
      else if (vM == 5) e = c * 5. * smoothstep(.25, .8, sunC.w);
      else if (vM == 6) e = c * 3.;
      else if (vM == 9) { c = mix(c, vec3(.75), .25); ro = .22; }
      else if (vM == 7) {
        float l = dot(c, vec3(.3, .55, .15));
        c = mix(vec3(l), c, uL.w) * uL.rgb * vT.rgb;
        c *= .80 + .40 * nz(vP.xz * .16 + .4).r;
        ao *= mix(.55, 1.08, smoothstep(.12, .85, vH));
        c *= mix(.86, 1.12, smoothstep(.4, 1., vH)) * vF;
        e = c * sunC.rgb * pow(max(0., dot(-n, sun.xyz) * .5 + .3), 2.) * .22 * shadow(vP, -n);
      }
      if (vM < 5 || vM == 7) {
        c *= 1. - .28 * gndC.w; ro = mix(ro, ro * .45, gndC.w * up);
        c = mix(c, vec3(.86, .90, .95), wea.x * up * smoothstep(.25, .6, nz(vP.xz * .4).g + up * .35));
        c = mix(c, vec3(.55, .40, .24), wea.y * .45 * up);
        // Was im Wasser gestanden hat, ist noch dunkel und nass
        float wet = smoothstep(.02, -.01, vP.y - skyC.w) * step(vP.y, .2);
        c *= 1. - .35 * wet;
      }
      vec3 l = lit(c, n, vP, ro, me, ao) + e;
      o = vec4(haze(fow(l, vP.xz), vP), 1.);
    }`;

  // ---------- Ausstattung: Modelle ----------
  const IS = 20, // Werte je Exemplar in GL.batch
    SIDE = [[0.36, 0.34, 0.29], [0.06, 0.27, 0.58], [0.62, 0.085, 0.045]],
    side = (p) => (typeof Army != "undefined" && Army.team ? Army.team(p) : SIDE[p] || SIDE[0]);
  let kits = new Map();
  /** Eigene Kleinteile: Pricken am Dammweg, Brückendeck, Schwimmponton, Möwe in fünf Flügelstellungen. */
  const OWN = {
    prick(s) {
      s.col("#4a3a2a").cyl(0, -0.1, 0, 0.011, 0.5, 5, { r2: 0.007 });
      s.jitter(0.15).col("#5d4a33");
      for (let i = 0; i < 5; i++) s.at([0, 0.3 + (i % 3) * 0.02, 0], () => s.turn("z", 0.5).cyl(0, 0, 0, 0.007, 0.13, 3), i * 1.257);
      s.jitter(0);
    },
    deck(s) {
      s.jitter(0.12);
      for (let i = 0; i < 3; i++) s.col("#7a6247").box(-0.056 + i * 0.056, -0.02, 0, 0.05, 0.03, 0.3);
      s.jitter(0).col("#4c3c2c").box(0, -0.055, 0.1, 0.17, 0.035, 0.03).box(0, -0.055, -0.1, 0.17, 0.035, 0.03);
      s.mir(() => s.col("#5d4a35").box(0, 0.05, 0.142, 0.17, 0.012, 0.012));
    },
    pile(s) {
      s.mir(() => {
        s.col("#4c3c2c").cyl(0, -1.1, 0.13, 0.024, 1.2, 6);
        s.col("#4c3c2c").box(0, 0, 0.142, 0.016, 0.07, 0.016);
      });
      s.col("#3f3226").box(0, -0.1, 0, 0.03, 0.05, 0.32);
    },
    pontoon(s) {
      s.col("#4d5457", "metal").box(0, -0.075, 0, 1.2, 0.07, 0.6, { bev: 0.012 });
      s.jitter(0.08);
      for (let i = 0; i < 10; i++) s.col("#77684f").box(-0.531 + i * 0.118, -0.008, 0, 0.108, 0.018, 0.56);
      s.jitter(0).col("#c79a3c");
      for (const z of [-0.285, 0.285]) s.box(0, 0.0, z, 1.2, 0.014, 0.02);
    },
  };
  for (let i = 0; i < 5; i++)
    OWN["gull" + i] = (s) => {
      const a = (i - 1.4) * 0.34,
        y = Math.sin(a),
        x = Math.cos(a);
      s.col("#eef0f2").hull([[0.05, 0.004, 0.004, -0.002, 0.004], [0.02, 0.011, 0.009, -0.009, 0.009], [-0.05, 0.004, 0.004, -0.003, 0.004]]);
      for (const k of [1, -1]) {
        const p = [[0.022, 0.004, k * 0.006], [-0.018, 0.004, k * 0.006], [-0.02, 0.004 + y * 0.055, k * (0.006 + x * 0.055)], [0.018, 0.004 + y * 0.055, k * (0.006 + x * 0.055)]],
          e = [p[3], p[2], [-0.028, 0.004 + y * 0.065, k * (0.006 + x * 0.12)]];
        s.col("#d3d8dc").plate(k > 0 ? p : [...p].reverse(), [0, 1, 0]);
        s.col("#5b6166").plate(k > 0 ? e : [...e].reverse(), [0, 1, 0]);
      }
    };
  /** Modell name als Stapel je Teil; was props.js noch nicht kennt, steht als schlichter Block da. */
  function kit(name, live = 0) {
    const key = live + name + "/" + R.biome;
    let k = kits.get(key);
    if (k) return k;
    let m;
    if (OWN[name]) {
      const s = Shape.make(5);
      OWN[name](s);
      m = { parts: [{ mesh: s.done({ ground: false }), two: name.startsWith("gull") }] };
    } else
      try {
        m = Props.get(name, R.biome);
      } catch (x) {
        const s = Shape.make(5);
        s.team(0.8).box(0, 0, -0.42, 0.7, 0.4, 0.4, { bev: 0.03 });
        m = { parts: [{ mesh: s.done() }] };
      }
    k = { name, m, n: 0, parts: m.parts.map((p) => ({ ...p, B: GL.batch(GL.mesh(p.mesh), { two: p.two, max: live ? 8 : 64 }) })) };
    // Größe über Grund für die Auswahl nach Entfernung
    k.h = Math.max(...m.parts.map((p) => p.mesh.box[1][1] + (p.at && p.at[1] ? p.at[1] : 0)));
    kits.set(key, k);
    return k;
  }
  const strewn = (name) => {
    try {
      const m = Props.get(name, R.biome);
      return m.parts.length == 1 && !m.parts[0].mv && !m.parts[0].at;
    } catch (x) {
      return true;
    }
  };

  // ---------- Bewuchs und Kleinzeug ----------
  // Je Feld entsteht aus einem festen Zufall eine Liste { n, x, y, z, a, l, s, k }: Name, Ort, Drehung, Neigung,
  // Größe, k = 1: klein, nur aus der Nähe zu sehen. Felder sind zu Blöcken von 6 x 5 zusammengefasst; gezeichnet
  // wird, was im Blickfeld liegt.
  const CW = 6,
    CH = 5;
  let blocks = [],
    shown = "",
    NAT = null;
  function nature() {
    const S = typeof Props != "undefined" ? Props.set(R.biome) : { trees: ["tree"], rocks: ["rock"], plants: ["bush"], shore: [], extras: [] },
      f = (l, r, no) => l.filter((n) => r.test(n) != !!no);
    return {
      trees: S.trees,
      crags: f(S.rocks, /crag|hoodoo|basalt/),
      stones: f(S.rocks, /crag|hoodoo|basalt/, 1),
      reeds: f(S.plants, /reed|sedge|bamboo|taro/),
      herbs: f(S.plants, /reed|sedge|bamboo|taro|bush|opuntia|agave/, 1),
      shrubs: f(S.plants, /bush|opuntia|agave|fern|heath/),
      boats: f(S.shore, /boat|canoe|dhow|umiak/),
      piles: f(S.shore, /pile/),
      floes: f(S.shore, /floe|seal/),
      litter: f(S.shore, /boat|canoe|dhow|umiak|pile|floe|seal|jetty/, 1),
      extras: S.extras.filter(strewn),
      shows: S.extras.filter((n) => !strewn(n)),
    };
  }
  const pick = (l, r) => l[Math.min(l.length - 1, Math.floor(r * l.length))];
  const texel = (x, z) => clamp(Math.round((z - R.z0) / R.sz), 0, R.ny - 1) * R.nx + clamp(Math.round((x - R.x0) / R.sx), 0, R.nx - 1);
  /** Feld am Ort, am Rand das nächstgelegene. */
  function hexOf(x, z) {
    let q = x / X - z / 3,
      s = (z * 2) / 3,
      a = Math.round(q),
      b = Math.round(-q - s),
      c = Math.round(s);
    const da = Math.abs(a - q),
      db = Math.abs(b + q + s),
      dc = Math.abs(c - s);
    if (da > db && da > dc) a = -b - c;
    else if (dc >= db) c = -a - b;
    const r = clamp(c, 0, R.H - 1);
    return r * R.W + clamp(a + (c - (c & 1)) / 2, 0, R.W - 1);
  }
  function grow(i) {
    const t = V.G[i],
      k = kind(t),
      e = (t.r + 2) * (R.W + 4) + t.c + 2,
      [cx, cz] = Hex.pos(t.c, t.r),
      rnd = dice(Hex.hash ? Hex.hash("feld", R.seed, i) : R.seed * 7919 + i),
      o = [],
      B = R.box,
      N = NAT,
      det = GL.q ? GL.q.detail ?? 1 : 1;
    const put = (n, x, z, s, a, l = 0, small = 0, dy = 0) => n && o.push({ n, x, y: height(R, x, z) + dy, z, a: a ?? rnd() * 6.283, l, s, k: small });
    const ok = (x, z, m = 0.14) => x > B[0] + m && x < B[2] - m && z > B[1] + m && z < B[3] - m;
    // Punkte eines verzitterten Rasters der Weite g, die zu diesem Feld gehören
    const scan = (g, salt, f) => {
      const w = t.c == 0 || t.c == R.W - 1 || t.r == 0 || t.r == R.H - 1 ? 1.5 : 1.02;
      for (let b = Math.floor((cz - w) / g); b <= (cz + w) / g; b++)
        for (let a = Math.floor((cx - w) / g); a <= (cx + w) / g; a++) {
          const x = (a + 0.1 + 0.8 * hash(a, b, salt)) * g,
            z = (b + 0.1 + 0.8 * hash(a, b, salt + 1)) * g;
          if (hexOf(x, z) == i && ok(x, z)) f(x, z, texel(x, z), hash(a, b, salt + 2), hash(a, b, salt + 3));
        }
    };
    const steep = (q) => Math.hypot(R.skin[q * 4], R.skin[q * 4 + 1]),
      road = (q) => R.skin[q * 4 + 3];

    if (k == LAND || k == HILL) {
      const wood = t.t == "f";
      if (wood)
        scan(0.27, 20, (x, z, q, a, b) => {
          const y = R.h[q],
            uz = z - cz;
          if (y < 0.24 || R.free[q] > 40 || road(q) < 0.24 || steep(q) > 1.1) return;
          // Wuchsgruppen: benachbarte Bäume sind meist von einer Art
          const g = gn(x * 0.33 + R.seed, z * 0.33 + 4) * 0.9 + 0.5 + (a - 0.5) * 0.55,
            n = pick(N.trees, clamp(g, 0, 0.999)),
            front = uz > 0.45 && uz < 0.86 ? 0.66 : 1;
          put(n, x, z, (0.8 + 0.42 * b) * front, null, (a - 0.5) * 0.1, 0, -0.015);
        });
      // Unterholz auf der Lichtung, auf Wiesen Grasbüschel und Blumen in Gruppen
      if (det > 0.4)
        scan(wood ? 0.3 : 0.27, 30, (x, z, q, a, b) => {
          const y = R.h[q],
            free = R.free[q] > 60;
          if (y < 0.27 || road(q) < 0.15 || steep(q) > 0.8 || R.mat[q * 4 + 3] > 120) return;
          const m = gn(x * 0.9 + 3, z * 0.9 + R.seed);
          if (a > (wood ? 0.3 : (R.biome == "arctic" ? -0.06 : 0.12) + 0.75 * m) * det) return;
          put(pick(N.herbs, clamp(0.5 + gn(x * 0.5, z * 0.5 + R.seed) * 0.8 + (b - 0.5) * 0.7, 0, 0.999)), x, z, free ? 0.42 + 0.16 * b : 0.6 + 0.4 * b, null, 0, 1, -0.008);
        });
      if (k == LAND && !wood) {
        // Büsche, einzelne Bäume, Steine an den Feldrändern
        scan(0.52, 40, (x, z, q, a, b) => {
          const y = R.h[q];
          if (y < 0.27 || R.free[q] > 25 || road(q) < 0.26 || R.mat[q * 4 + 3] > 140 || R.mat[q * 4 + 1] > 90) return;
          if (steep(q) > 0.9) return void (a < 0.25 && put(pick(N.stones, b), x, z, 0.45 + 0.3 * a, null, 0, 0, -0.03));
          const m = gn(x * 0.27 + 9, z * 0.27 + R.seed);
          if (m > 0.12 && a < 0.42) put(pick(N.trees, clamp(0.5 + m + (b - 0.5) * 0.5, 0, 0.999)), x, z, 0.55 + 0.25 * b, null, 0, 0, -0.015);
          else if (m > -0.12 && a < 0.55 + 0.3 * m) a > 0.42 && put(pick(N.shrubs, b), x, z, 0.6 + 0.5 * b);
          else if (a > 0.93) put(pick(N.stones, b), x, z, 0.4 + 0.4 * b, null, 0, 0, -0.02);
        });
        // Kleine Szenen im Norden des Felds: Heu, Schafe, Zelte, Quellen …
        const f = R.fa[e];
        if (N.extras.length && rnd() < (f ? 0.55 : 0.13)) {
          const x = cx + (rnd() - 0.5) * 0.5,
            z = cz - 0.5 - rnd() * 0.12,
            q = texel(x, z);
          if (road(q) > 0.36 && steep(q) < 0.4 && R.h[q] > 0.3) {
            for (let j = o.length - 1; j >= 0; j--) if (Math.hypot(o[j].x - x, o[j].z - z) < 0.34) o.splice(j, 1);
            put(pick(N.extras, rnd()), x, z, 0.85, (rnd() - 0.5) * 1.2);
          }
        }
      }
      if (k == HILL) {
        // Felsnadeln an den Flanken, Nadelbäume am Fuß
        scan(0.4, 50, (x, z, q, a, b) => {
          if (R.free[q] > 25 || road(q) < 0.3) return;
          const s = steep(q),
            y = R.h[q];
          if (s > 0.9 && a < 0.17 && N.crags.length) put(pick(N.crags, b), x, z, 0.42 + 0.3 * b, null, 0, 0, -0.1);
          else if (s < 0.95 && y < 0.85 && a < 0.5) put(pick(N.trees, 0.55 + 0.45 * b), x, z, 0.5 + 0.25 * b, null, 0, 0, -0.02);
          else if (a > 0.86) put(pick(N.stones, b), x, z, 0.5 + 0.4 * b, null, 0, 0, -0.03);
        });
      }
    }
    if (k == PAD && t.t != "P") {
      // Ein paar Bäume und Büsche an den Rändern der Bauplätze
      scan(0.42, 60, (x, z, q, a, b) => {
        const ux = Math.abs(x - cx);
        if (R.free[q] > 30 || road(q) < 0.24 || ux < 0.72 || z - cz < -0.4 || R.h[q] < 0.3 || steep(q) > 0.5) return;
        if (t.t == "c" && Math.hypot(ux - 0.74, z - cz - 0.44) < 0.22) return; // dort stehen Randstücke der Stadt (props.js)
        if (a < 0.4) put(pick(N.trees, b), x, z, 0.42 + 0.2 * b, null, 0, 0, -0.01);
        else if (a < 0.7) put(pick(N.shrubs, b), x, z, 0.6 + 0.3 * b);
      });
    }
    if (k == BEACH || k == FLAT) {
      scan(0.5, 70, (x, z, q, a, b) => {
        if (R.free[q] > 60 || road(q) < 0.3 || steep(q) > 0.7) return;
        const y = R.h[q];
        if (y > 0.27) return void (N.shrubs.length && a < 0.3 && put(pick(N.herbs, b), x, z, 0.7, null, 0, 1));
        if (y < -0.16) return;
        // Muscheln und Seesterne sind flach: Am Hang steckten sie halb im Sand
        if (a < (k == BEACH ? 0.2 : 0.09)) steep(q) < 0.22 && put(pick(N.litter, b), x, z, 0.7 + 0.3 * b, null, 0, 1, -0.006);
        else if (a > 0.975 && N.piles.length) put(pick(N.piles, b), x, z, 0.9);
        else if (a > 0.93) put(pick(N.stones, b), x, z, 0.3 + 0.3 * b, null, 0, 0, -0.02);
      });
    }
    // Schilf und Gestein am flachen Ufer, nie draußen im Watt
    let shore = 0;
    for (let q = 1, T = Hex.topo(R.W, R.H)[i]; q < T.length; q += 2) if (kind(V.G[T[q]]) >= BEACH) shore++;
    if (shore && (k == SHAL || k == FLAT))
      scan(0.23, 80, (x, z, q, a, b) => {
        const y = R.h[q];
        if (y > 0.12 || y < -0.3 || road(q) < 0.3 || R.free[q] > 200) return;
        const m = gn(x * 0.45 + 21, z * 0.45 + R.seed);
        if (N.reeds.length && m > 0.2 && y > -0.12 && a < 0.55 * det) put(pick(N.reeds, b), x, z, 0.7 + 0.35 * b, null, 0, 1, -0.02);
        else if (m < -0.3 && steep(q) > 0.5 && a < 0.3) put(pick(N.stones, b), x, z, 0.35 + 0.45 * b, null, 0, 0, -0.03);
      });
    // Pricken säumen die Dämme durchs Watt, Brücken führen über tieferes Wasser
    if (t.rd && k <= BEACH)
      for (const w of R.ways) {
        if (w.i != i) continue;
        const [A, C, D] = w.p;
        let px = A[0],
          pz = A[1],
          run = 0;
        for (let n = 1; n <= 24; n++) {
          const u = n / 24,
            x = (1 - u) * (1 - u) * A[0] + 2 * u * (1 - u) * C[0] + u * u * D[0],
            z = (1 - u) * (1 - u) * A[1] + 2 * u * (1 - u) * C[1] + u * u * D[1],
            dx = x - px,
            dz = z - pz,
            l = Math.hypot(dx, dz) || 1e-6,
            a = Math.atan2(dz, dx);
          run += l;
          px = x;
          pz = z;
          if (k <= SHAL) {
            if (run < 0.165) continue;
            run -= 0.165;
            o.push({ n: "deck", x, y: 0.4, z, a, l: 0, s: 1, k: 0 });
            if (n % 6 < 2) o.push({ n: "pile", x, y: 0.4, z, a, l: 0, s: 1, k: 0 });
          } else if (run > 0.26 && Math.hypot(x - cx, z - cz) > 0.5) {
            run = 0;
            for (const e of [1, -1]) put("prick", x - (dz / l) * 0.2 * e, z + (dx / l) * 0.2 * e, 0.8 + 0.3 * rnd(), null, (rnd() - 0.5) * 0.16);
          }
        }
      }
    return o;
  }
  /** Baut die Blöcke, in denen Felder aus der Menge set liegen (ohne Angabe: alle). hide: diese Felder bleiben leer. */
  function strew(set, hide) {
    const cols = Math.ceil(R.W / CW),
      rows = Math.ceil(R.H / CH);
    for (let b = 0; b < rows; b++)
      for (let a = 0; a < cols; a++) {
        const id = b * cols + a,
          own = [];
        for (let r = b * CH; r < Math.min(R.H, b * CH + CH); r++) for (let c = a * CW; c < Math.min(R.W, a * CW + CW); c++) own.push(r * R.W + c);
        if (set && !own.some((i) => set.has(i))) continue;
        const K = new Map();
        for (const i of own) {
          if (hide && hide.has(i)) continue;
          for (const p of grow(i)) {
            const key = p.n + (p.k ? "*" : "");
            if (!K.has(key)) K.set(key, []);
            K.get(key).push(p);
          }
        }
        const items = [];
        for (const [key, l] of K) {
          const A = new Float32Array(l.length * IS),
            K = kit(l[0].n);
          l.forEach((p, n) => {
            const M = GL.M4.pose(p.x, p.y, p.z, p.a, 0, p.l, p.s),
              q = n * IS;
            for (let u = 0; u < 3; u++) for (let v = 0; v < 4; v++) A[q + u * 4 + v] = M[v * 4 + u];
            A[q + 12] = A[q + 13] = A[q + 14] = 0.4;
            A[q + 17] = 1;
            A[q + 18] = p.x * 0.37 + p.z;
            A[q + 19] = K.h;
          });
          items.push({ k: K, A, small: key.endsWith("*") });
        }
        const [x0, z0] = Hex.pos(a * CW, b * CH);
        blocks[id] = { items, x0: x0 - 1.4, z0: z0 - 1.5, x1: x0 + CW * X + 0.9, z1: z0 + CH * 1.5 + 0.1 };
      }
    shown = "";
  }
  /** Stellt die Stapel neu zusammen, sobald andere Blöcke ins Blickfeld kommen. */
  function gather(cam) {
    let sig = "";
    const near = (GL.q.detail ?? 1) * 24;
    for (const b of blocks) {
      let v = !cam || seen(cam.vp, b.x0 - 0.8, -0.4, b.z0 - 0.8, b.x1 + 0.8, 1.9, b.z1 + 0.8) ? 1 : 0;
      if (v && (!cam || Math.hypot(clamp(cam.eye[0], b.x0, b.x1) - cam.eye[0], cam.eye[1], clamp(cam.eye[2], b.z0, b.z1) - cam.eye[2]) < near)) v = 2;
      b.v = v;
      sig += v;
    }
    if (sig == shown) return;
    shown = sig;
    for (const k of kits.values()) if (!k.live) k.n = 0;
    for (const b of blocks) if (b.v) for (const t of b.items) if (!t.small || b.v == 2) t.k.n += t.A.length;
    for (const k of kits.values()) {
      if (k.live) continue;
      const B = k.parts[0].B;
      B.n = 0;
      if (B.a.length < k.n) B.a = new Float32Array(Math.ceil(k.n * 1.25));
      B.dirty = true;
    }
    for (const b of blocks)
      if (b.v)
        for (const t of b.items)
          if (!t.small || b.v == 2) {
            const B = t.k.parts[0].B;
            B.a.set(t.A, B.n * IS);
            B.n += t.A.length / IS;
          }
  }

  // ---------- Bauten und Bewegtes ----------
  let actors = [],
    gulls = [];
  const NAMES = { F: "factory", A: "airfield", P: "harbor", L: "radar", O: "rig" };
  const house = (t) => t.look || (t.t == "c" ? "city" + Math.floor(hash(t.c, t.r, 5) * 4) : t.t == "R" ? "ruins" + (hash(t.c, t.r, 5) < 0.5 ? 0 : 1) : t.t == "H" ? "hq" + (t.o || (t.c * 2 < R.W ? 1 : 2)) : NAMES[t.t]);
  function live(name, o) {
    const k = kit(name, 1);
    k.live = 1;
    return { k, a: 0, s: 1, l: 0, p: 0, col: side(0), from: null, t: 1, ph: hash(o.i || 0, 3, 9) * 6, ...o };
  }
  /** Stellt Bauten, Boote, Bojen, Windräder auf. */
  function settle() {
    const G = V.G,
      T = Hex.topo(R.W, R.H),
      own = (i) => dice(R.seed * 31 + i * 131 + 7), // Zufall je Feld: Änderungen anderswo versetzen nichts
      old = actors;
    let rnd = own(0);
    actors = [];
    G.forEach((t, i) => {
      const n = (R.names[i] = t.t == "H" ? R.names[i] || house(t) : house(t));
      if (!n) return;
      const [x, z] = Hex.pos(t.c, t.r),
        was = old.find((a) => a.site && a.i == i && a.k.name == n),
        a = live(n, { i, x, z, y: t.t == "O" ? 0 : height(R, x, z - 0.4), site: 1, o: t.o, col: side(t.o) });
      if (was) Object.assign(a, { col: was.col, from: was.from, t: was.t, o: was.o });
      actors.push(a);
    });
    // Fischerboote vor Häfen und Städten: Sie schwimmen auf und fallen bei Ebbe trocken
    const near = (i, f) => {
      for (let z = 1; z < T[i].length; z += 2) if (f(G[T[i][z]])) return true;
      return false;
    };
    let n = 0;
    const boats = [...NAT.boats, "boat"];
    G.forEach((t, i) => {
      const k = kind(t);
      if (n > 12 || (k != FLAT && k != SHAL) || t.rd) return;
      rnd = own(i);
      if (!near(i, (g) => "cP".includes(g.t)) || rnd() > 0.5) return;
      const [cx, cz] = Hex.pos(t.c, t.r),
        a = rnd() * 6.28,
        name = pick(boats, rnd());
      for (let m = 0; m < 8; m++) {
        const x = cx + (rnd() - 0.5) * 1.3,
          z = cz - 0.45 - rnd() * 0.35;
        if (![0, 1, 2, 3, 4, 5, 6, 7].every((k) => height(R, x + Math.cos(k * 0.785) * 0.36, z + Math.sin(k * 0.785) * 0.36) < -0.05)) continue;
        actors.push(live(name, { x, z, a, boat: 1, s: 0.85 }));
        n++;
        break;
      }
    });
    // Bojen am Rand der tiefen Rinne
    n = 0;
    G.forEach((t, i) => {
      rnd = own(i);
      if (n > 7 || t.t != "d" || !near(i, (g) => g.t == "~") || rnd() > 0.07) return;
      const [x, z] = Hex.pos(t.c, t.r);
      actors.push(live("buoy", { x: x + (rnd() - 0.5) * 0.8, z: z - 0.66, boat: 1, s: 0.8, buoy: 1, col: side(rnd() < 0.5 ? 1 : 2) }));
      n++;
    });
    // Windräder und größere Szenen auf freien Wiesen
    n = 0;
    G.forEach((t, i) => {
      if (t.t != "." || t.rd || near(i, (g) => "cFAPHLR".includes(g.t))) return;
      rnd = own(i);
      const r = rnd(),
        [x, z] = Hex.pos(t.c, t.r);
      if (n < 5 && r < 0.045) actors.push(live("turbine", { x: x + (rnd() - 0.5) * 0.5, z: z - 0.55, s: 0.9, deco: 1, a: 0.3 })), n++;
      else if (NAT.shows.length && r > 0.95) actors.push(live(pick(NAT.shows, rnd()), { x, z: z - 0.5, s: 0.85, deco: 1, a: rnd() - 0.5 }));
    });
    for (const a of actors) if (a.deco) a.y = height(R, a.x, a.z) - 0.01;
    // Eisschollen treiben in der Arktis
    if (NAT.floes.length)
      G.forEach((t, i) => {
        rnd = own(i);
        if (kind(t) > SHAL || rnd() > 0.2) return;
        const [x, z] = Hex.pos(t.c, t.r);
        actors.push(live(pick(NAT.floes, rnd() ** 3), { x: x + (rnd() - 0.5) * 0.9, z: z - 0.4 - rnd() * 0.5, a: rnd() * 6, boat: 1, s: 0.7 + rnd() * 0.6, floe: 1 }));
      });
    // Ein Wrack im Watt erzählt, wie tückisch die Gezeiten sind
    const wr = G.filter((t) => t.fl && !t.rd && t.r > 1).sort((a, b) => hash(a.c, a.r, 44) - hash(b.c, b.r, 44))[0];
    if (wr) {
      const [x, z] = Hex.pos(wr.c, wr.r);
      actors.push(live("wreck", { x, z: z - 0.5, y: height(R, x, z - 0.5) + 0.03, a: 0.4, l: 0.12, s: 0.9, deco: 1 }));
    }
    // Was an seinem Platz bleibt, behält auch seinen Takt
    for (const a of actors) {
      const was = old.find((b) => b.k == a.k && b.x == a.x && b.z == a.z);
      if (was) a.ph = was.ph;
    }
    rnd = own(0);
    // Möwen kreisen über der Küste
    const co = G.filter((t, i) => (t.t == "b" || t.t == "P" || t.fl) && near(i, (g) => WETS.includes(g.t)));
    gulls = co.length && R.biome != "volcanic"
      ? Array.from({ length: Math.min(9, 3 + (co.length >> 4)) }, (_, i) => {
          const t = co[Math.floor(hash(i >> 1, R.seed, 6) * co.length)],
            [x, z] = Hex.pos(t.c, t.r);
          return { x: x + rnd() - 0.5, z: z + rnd() - 0.5, r: 1.3 + rnd() * 1.6, y: 1.5 + rnd() * 0.9, v: (0.32 + rnd() * 0.16) * (i & 2 ? -1 : 1), a: rnd() * 6.28, ph: rnd() * 10 };
        })
      : [];
    for (let i = 0; i < 5; i++) kit("gull" + i, 1).live = 1;
  }
  /** Richtet je Bild alle bewegten Teile aus. */
  function act(dt, env, cam) {
    const { M4 } = GL,
      t = GL.time + dt,
      wind = env.wind || [0.4, 0.2],
      sea = Math.hypot(wind[0], wind[1]),
      wa = Math.atan2(-wind[1], wind[0]);
    for (const k of kits.values()) if (k.live) for (const p of k.parts) p.B.clear();
    for (const a of actors) {
      if (a.t < 1) {
        a.t = Math.min(1, a.t + dt / 0.9);
        const u = ease(0, 1, a.t),
          to = side(a.o);
        a.col = a.from.map((v, i) => mix(v, to[i], u));
      } else if (a.site) a.col = side(a.o);
      // Leuchtfeuer und Tore der Mauer gehorchen Meridian: Die Lampe glimmt auf, das Tor hebt sich
      const on = a.o == 1 && a.t > 0.5 && !V.dark ? 1 : 0; // V.dark: Vorspann, die Lampe erlischt vor der Landung
      a.lit = clamp((a.lit ?? on) + (on ? dt / 2.2 : -dt / 0.5));
      let y = a.y || 0,
        pi = 0,
        ro = a.l;
      if (a.boat) {
        const g = height(R, a.x, a.z),
          fl = level - (a.floe ? 0.02 : 0.015),
          wet = ease(-0.02, 0.05, level - g);
        y = Math.max(fl, g + 0.005) + wet * Math.sin(t * 1.3 + a.ph) * (0.006 + 0.012 * sea);
        pi = wet * Math.sin(t * 0.9 + a.ph) * 0.05 * sea;
        ro = wet * Math.sin(t * 1.1 + a.ph * 2) * 0.09 * sea + (1 - wet) * (a.buoy ? 0.9 : 0.24);
        if (a.buoy && g > level - 0.06) y = g + 0.03;
      }
      a.on = !cam || seen(cam.vp, a.x - 1.2, y - 0.3, a.z - 1.2, a.x + 1.2, y + 1.7, a.z + 1.2);
      if (!a.on) continue;
      const M = M4.pose(a.x, y, a.z, a.a, pi, ro, a.s);
      for (const p of a.k.parts) {
        if (p.on != null && p.on != on) continue;
        let Q = M;
        if (p.at && !p.at[0].length) Q = M4.mul(Q, M4.move(...p.at));
        if (p.mv == "spin") Q = M4.mul(Q, M4.axis(p.ax || [0, 1, 0], t * (p.sp || 1) * (a.deco ? 0.4 + sea : 1) + a.ph));
        else if (p.mv == "sway") Q = M4.mul(Q, M4.axis(p.ax || [0, 0, 1], Math.sin(t * 1.4 + a.ph) * (p.sp || 0.1)));
        if (p.at && p.at[0].length) for (const q of p.at) p.B.put(M4.mul(Q, M4.move(...q)), a.col, { ph: a.ph });
        else p.B.put(Q, a.col, { ph: a.ph });
      }
    }
    // Stahldeck über dem Hafenbecken, sobald dort eine Landeinheit steht
    for (const d of R.dock) {
      const c = V.G[d.i],
        on = (V.U || []).some((u) => u.c == c.c && u.r == c.r && u.in == null && UN[u.k] && !UN[u.k].sea && !UN[u.k].fly && !(typeof Game != "undefined" && Game.veiled && Game.veiled(u)));
      d.up = clamp((d.up ?? (on ? 1 : 0)) + (on ? dt : -dt) / 0.7);
      if (d.up > 0) {
        const k = kit("pontoon", 1);
        k.live = 1;
        k.parts[0].B.put(M4.pose(d.x, d.y - (1 - ease(0, 1, d.up)) * 0.45, d.z + 0.225, 0, 0, 0, 1), side(0));
      }
    }
    for (const g of gulls) {
      const a = g.a + t * g.v,
        x = g.x + Math.cos(a) * g.r * (1 + 0.25 * Math.sin(t * 0.21 + g.ph)),
        z = g.z + Math.sin(a) * g.r * 0.8,
        f = Math.sin(t * 0.7 + g.ph) > 0.1 ? 2 : Math.round(2 + 2 * Math.sin(t * 15 + g.ph)),
        dir = Math.atan2(Math.cos(a) * g.v * 0.8, -Math.sin(a) * g.v);
      kit("gull" + f, 1).parts[0].B.put(M4.pose(x, g.y + 0.12 * Math.sin(t * 0.9 + g.ph), z, dir, 0, g.v > 0 ? 0.35 : -0.35, 1.25), side(0));
    }
    smoke(t, cam, env.night || 0);
    lamps(env, cam);
  }
  // ---------- Freie Sicht ----------
  /** Dreiecke eines Modells, dazu die Kugel, in die es passt. Drehende Teile zählen als die Walze, die sie überstreichen;
      andere bewegte Teile und solche, die es nur zeitweise gibt, bleiben außen vor. */
  function hull(k) {
    if (k.hull) return k.hull;
    const L = [],
      lo = [9, 9, 9],
      hi = [-9, -9, -9];
    for (const { mesh: m, mv, at = [0, 0, 0], ax, on } of k.m.parts) {
      if (on != null || (mv && mv != "spin")) continue;
      const f = new Float32Array(m.data);
      if (!mv) {
        for (let v = 0; v < m.n; v++) for (let a = 0; a < 3; a++) L.push(f[v * 5 + a] + at[a]);
        continue;
      }
      let r = 0,
        l = 9,
        h = -9;
      for (let v = 0; v < m.n; v++) {
        const p = [f[v * 5], f[v * 5 + 1], f[v * 5 + 2]],
          t = p[0] * ax[0] + p[1] * ax[1] + p[2] * ax[2];
        l = Math.min(l, t);
        h = Math.max(h, t);
        r = Math.max(r, Math.hypot(...p.map((x, a) => x - ax[a] * t)));
      }
      const u = ax[1] > 0.7 ? [1, 0, 0] : [0, 1, 0],
        w = [ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]],
        q = (i, t) => [0, 1, 2].map((a) => at[a] + ax[a] * t + (u[a] * Math.cos((i * Math.PI) / 4) + w[a] * Math.sin((i * Math.PI) / 4)) * r);
      for (let i = 0; i < 8; i++) {
        const a = q(i, l),
          b = q(i + 1, l),
          c = q(i, h),
          d = q(i + 1, h);
        L.push(...a, ...b, ...c, ...c, ...b, ...d);
        if (i > 0 && i < 7) L.push(...q(0, l), ...a, ...b, ...q(0, h), ...c, ...d);
      }
    }
    const F = new Float32Array(L);
    for (let i = 0; i < F.length; i++) {
      lo[i % 3] = Math.min(lo[i % 3], F[i]);
      hi[i % 3] = Math.max(hi[i % 3], F[i]);
    }
    const c = lo.map((x, a) => (x + hi[a]) / 2);
    return (k.hull = { F, c, r: Math.hypot(...c.map((x, a) => hi[a] - x)) });
  }
  /** Trifft die Strecke o + t·d (0 < t < 1) ein Dreieck der Liste F? */
  function pierced(F, o, d) {
    for (let i = 0; i < F.length; i += 9) {
      const ax = F[i],
        ay = F[i + 1],
        az = F[i + 2],
        ex = F[i + 3] - ax,
        ey = F[i + 4] - ay,
        ez = F[i + 5] - az,
        fx = F[i + 6] - ax,
        fy = F[i + 7] - ay,
        fz = F[i + 8] - az,
        px = d[1] * fz - d[2] * fy,
        py = d[2] * fx - d[0] * fz,
        pz = d[0] * fy - d[1] * fx,
        det = ex * px + ey * py + ez * pz;
      if (Math.abs(det) < 1e-9) continue;
      const sx = o[0] - ax,
        sy = o[1] - ay,
        sz = o[2] - az,
        u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * ez - sz * ey,
        qy = sz * ex - sx * ez,
        qz = sx * ey - sy * ex,
        v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (fx * qx + fy * qy + fz * qz) / det;
      if (t > 0 && t < 1) return true;
    }
    return false;
  }
  /**
   * Bereitet Sichtprüfungen im Umkreis r um (x, z) vor. Das Ergebnis see(p, q) sagt, ob zwischen den Punkten p und q
   * weder Gelände noch Bauten noch Bäume stehen; Kleinzeug zählt nicht.
   */
  function sight(x, z, r) {
    const L = [],
      add = (k, A, i) => {
        const h = hull(k),
          s = Math.hypot(A[i], A[i + 4], A[i + 8]),
          c = [0, 4, 8].map((n) => A[i + n] * h.c[0] + A[i + n + 1] * h.c[1] + A[i + n + 2] * h.c[2] + A[i + n + 3]);
        if (h.F.length && Math.hypot(c[0] - x, c[2] - z) < r + h.r * s) L.push({ F: h.F, c, r: h.r * s, A, i, s: s * s });
      };
    for (const b of blocks)
      if (b.x1 > x - r && b.x0 < x + r && b.z1 > z - r && b.z0 < z + r) for (const t of b.items) if (!t.small) for (let i = 0; i < t.A.length; i += IS) add(t.k, t.A, i);
    for (const a of actors)
      if (!a.boat && Math.hypot(a.x - x, a.z - z) < r + 1.5) {
        const M = GL.M4.pose(a.x, a.y || 0, a.z, a.a, 0, a.l, a.s),
          A = [];
        for (let u = 0; u < 3; u++) for (let v = 0; v < 4; v++) A.push(M[v * 4 + u]);
        add(a.k, A, 0);
      }
    return (p, q) => {
      const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]],
        n = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1,
        m = Math.ceil(Math.sqrt(n) / 0.16);
      for (let i = 0; i < m; i++) {
        const t = i / m,
          h = Math.max(height(R, p[0] + d[0] * t, p[2] + d[2] * t), level);
        if (p[1] + d[1] * t < h) return false;
      }
      for (const { F, c, r, A, i, s } of L) {
        const w = [p[0] - c[0], p[1] - c[1], p[2] - c[2]],
          t = clamp(-(w[0] * d[0] + w[1] * d[1] + w[2] * d[2]) / n);
        if ((w[0] + d[0] * t) ** 2 + (w[1] + d[1] * t) ** 2 + (w[2] + d[2] * t) ** 2 > r * r) continue;
        // Strecke in die Maße des Modells: Drehung und Größe umkehren
        const o = [p[0] - A[i + 3], p[1] - A[i + 7], p[2] - A[i + 11]],
          back = (e) => [0, 1, 2].map((a) => (A[i + a] * e[0] + A[i + 4 + a] * e[1] + A[i + 8 + a] * e[2]) / s);
        if (pierced(F, back(o), back(d))) return false;
      }
      return true;
    };
  }

  let fumes = new Map(); // laufende Quellen: Kennung -> Art
  /** Rauch aus Schornsteinen, nur in Kameranähe. */
  function smoke(t, cam, night) {
    if (typeof Fx == "undefined" || !Fx.emit) return;
    const now = new Map();
    for (const a of actors) {
      const B = a.k.m.ray;
      if (B && a.lit > 0 && (!cam || Math.hypot(a.x - cam.at[0], a.z - cam.at[2]) < 26)) {
        // Der Lichtkegel dreht sich mit der Linse, ist nachts kräftig und bei Tag kaum zu ahnen
        const w = t * 1.1 + a.ph;
        a.dir = [Math.sin(w), 0, Math.cos(w)];
        now.set("ray" + a.i, "beacon");
        Fx.emit("ray" + a.i, "beacon", [a.x + B[0], a.y + B[1], a.z + B[2]], { dir: a.dir, size: a.lit * (0.1 + 0.6 * night) * (B[3] || 1) });
      }
      const L = a.k.m.smoke;
      if (!L || !a.on || (cam && Math.hypot(a.x - cam.eye[0], a.y - cam.eye[1], a.z - cam.eye[2]) > 30)) continue;
      L.forEach((p, j) => {
        const id = "land" + a.i + "." + j,
          c = Math.cos(a.a),
          s = Math.sin(a.a);
        now.set(id, "chimney");
        Fx.emit(id, "chimney", [a.x + (p[0] * c - p[2] * s) * a.s, a.y + p[1] * a.s, a.z + (p[2] * c + p[0] * s) * a.s], { size: 0.55 });
      });
    }
    for (const [id, art] of fumes) if (!now.has(id)) Fx.emit(id, art, null);
    fumes = now;
  }
  /** Die wichtigsten Lichter nahe der Kamera: Hafen, Hauptquartier, Flugplatz, Städte. */
  function lamps(env, cam) {
    const n = env.night || 0;
    if (n < 0.15) return;
    const L = [];
    for (const a of actors) {
      if (!a.on) continue;
      const d = cam ? Math.hypot(a.x - cam.at[0], a.z - cam.at[2]) : 0;
      for (const l of a.k.m.lights || []) if (l[7] == null || (l[7] ? a.lit > 0 : !a.lit)) L.push([d - 2, a.x + l[0], a.y + l[1], a.z + l[2], l[3], l[4] * n, l[5] * n, l[6] * n]);
      // Wohin das Leuchtfeuer gerade zeigt, wandert ein heller Fleck über Land und Wasser
      if (a.k.m.ray && a.lit > 0 && a.dir)
        for (const g of [-1, 1]) {
          const x = a.x + a.k.m.ray[0] + a.dir[0] * g * 2.3,
            z = a.z + a.k.m.ray[2] + a.dir[2] * g * 2.3;
          L.push([-9, x, Math.max(height(R, x, z), level) + 0.55, z, 1.9, 1.9 * n * a.lit, 1.55 * n * a.lit, 0.95 * n * a.lit]);
        }
      if (a.site && !a.k.m.lights) L.push([d + 3, a.x, a.y + 0.45, a.z - 0.05, 1.6, 1.5 * n, 0.8 * n, 0.32 * n]);
    }
    L.sort((a, b) => a[0] - b[0]);
    for (const l of L.slice(0, 8)) GL.lamp(...l.slice(1));
  }
  /** Zeichnet alle Stapel; Bewuchs und Kleinzeug mit eigenem Shader, wenn einer angegeben ist. */
  function drawKits(prog) {
    for (const k of kits.values()) for (const p of k.parts) p.B.draw(k.live ? null : prog);
  }

  // ---------- Standorte ----------
  const OFF = 0.26; // Einheiten stehen auf bebauten und bewachsenen Feldern in der Südhälfte
  const stand = (t) => (t.t == "f" || kind(t) >= PAD ? OFF : 0);
  /** Höhe, auf der die Einheit k im Feld steht oder schwimmt; Flugzeuge: Grund oder Wasser darunter.
   *  Es zählt der Wasserstand, auf den die Fläche gerade zuläuft: Dort bleibt die Einheit danach stehen. */
  function y(c, r, k) {
    const t = V.G[r * R.W + c],
      u = (typeof UN != "undefined" && UN[k]) || {},
      [x, z] = Hex.pos(c, r),
      g = height(R, x, z + stand(t)),
      l = typeof Rules != "undefined" ? Rules.lvl(V) * TIDE : flow.b,
      deck = t.rd && kind(t) <= SHAL ? 0.4 : -9;
    if (u.fly) return Math.max(g, l);
    const dock = t.t == "P" && R.dock.find((d) => d.x == x && d.z == z);
    if (u.sea) return dock ? l : Math.max(l, g + 0.05); // auf Grund gelaufen
    if (deck > 0) return deck;
    if (dock) return dock.y + 0.012; // Stahldeck über dem Becken
    if ((V.U || []).some((b) => b.k == "B" && b.c == c && b.r == r) && k != "B" && g < l) return l + 0.12;
    if (k == "B" || u.mc == "hover") return Math.max(g, l);
    return Math.max(g, l - 0.13); // watend
  }
  const at = (c, r, k) => {
    const [x, z] = Hex.pos(c, r);
    return [x, y(c, r, k), z + stand(V.G[r * R.W + c])];
  };
  /** CSS-Farbe eines Geländes für die Übersichtskarte; t: Feld { t, fl } oder Buchstabe. */
  function tint(t, biome) {
    const L = LOOK[biome] || LOOK.temperate,
      k = t.t || t,
      hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)),
      two = (a, b, u) => hex(a).map((v, i) => mix(v, hex(b)[i], u)),
      c =
        k == "~"
          ? t.fl
            ? two(L.mud, L.water[0], 0.45)
            : hex(L.water[0])
          : k == "d" || k == "O"
            ? hex(L.water[1])
            : k == "b"
              ? hex(L.sand)
              : k == "f"
                ? two(L.floor, L.grass[0], 0.35)
                : k == "m"
                  ? hex(L.rock[0])
                  : k == "."
                    ? two(L.grass[0], L.grass[1], 0.5)
                    : hex(L.town);
    return "#" + c.map((v) => clamp(Math.round(v * 1.22 + 6), 0, 255).toString(16).padStart(2, "0")).join("");
  }

  // ---------- Kartentisch ----------
  const TABLE = BASE - 0.42;
  const TABLE_VS = `
    layout(location = 0) in vec3 aP;
    out vec3 vP;
    void main() { vP = aP; gl_Position = VP * vec4(aP, 1.); }`;
  const TABLE_FS = `
    uniform sampler2D tChart;
    uniform vec4 uX, uP; // Block x0 z0 x1 z1 · Karte: Mitte, halbe Größe
    uniform vec4 uO;     // offene See, siehe SKY_FS
    uniform vec2 uR;     // Drehung der Karte
    in vec3 vP; out vec4 o;
    float box(vec2 p, vec2 a, vec2 b, float w) {
      vec2 l = smoothstep(a - w, a + w, p) * (1. - smoothstep(b - w, b + w, p));
      return l.x * l.y;
    }
    void main() {
      vec2 p = vP.xz;
      // Holz: Dielen längs, Maserung stark gestreckt
      float k = floor(p.y / 4.6), y = fract(p.y / 4.6);
      vec4 a = nz(vec2(p.x * .011 + k * .37, p.y * .09)), b = nz(vec2(p.x * .045 + k * .61, p.y * .75 + a.r * .22));
      vec3 al = mix(vec3(.030, .017, .010), vec3(.095, .052, .026), smoothstep(.25, .8, a.r * .5 + b.g * .5));
      al *= .85 + .3 * h11(k + 3.);
      al *= mix(.35, 1., smoothstep(.0, .012, min(y, 1. - y)));
      float ro = .42;
      // Karte
      vec2 u = p - uP.xy; u = vec2(u.x * uR.x + u.y * uR.y, u.y * uR.x - u.x * uR.y);
      vec2 e = uP.zw - abs(u);
      float ed = min(e.x, e.y) + (nz(u * .13).g - .5) * .10, pa = smoothstep(-.015, .03, ed);
      vec2 us = u + vec2(-.10, -.14); // Schatten unter dem Papierrand
      vec2 es = uP.zw - abs(us);
      al *= 1. - .55 * smoothstep(-.35, .12, min(es.x, es.y)) * (1. - pa);
      vec3 ch = texture(tChart, u / uP.zw * .5 + .5, .6).rgb;
      ch *= ch;
      ch *= (.86 + .2 * nz(u * .035).r) * (.90 + .12 * nz(u * .6).g) * mix(.72, 1., smoothstep(.0, 1.1, ed));
      al = mix(al, ch * .34, pa);
      ro = mix(ro, .95, pa);
      // Der Block wirft einen weichen Schatten
      float sh = 0.;
      vec2 s = sun.xz / max(sun.y, .2);
      for (int i = 0; i < 6; i++) { float h = (float(i) + .4) * .46; sh = max(sh, box(p + s * h, uX.xy, uX.zw, .10 + .30 * h)); }
      vec2 c = max(max(uX.xy - p, p - uX.zw), 0.);
      float ao = 1. - .72 * exp(-length(c) * .95);
      vec3 v = normalize(eye.xyz - vP), n = vec3(0., 1., 0.);
      vec3 li = sunC.rgb * max(sun.y, 0.) * (1. - sh * .85) * .42 + skyC.rgb * ao * .8;
      // Lampe des Kartenzimmers: nachts eine warme Insel
      vec2 lc = p - vec2(uX.z + 5., uX.y + 2.);
      li += vec3(1., .56, .24) * (.10 + .55 * sunC.w) * exp(-dot(lc, lc) * .006) * ao * (1. - sh * .5);
      vec3 h = normalize(v + sun.xyz);
      vec3 col = al * li + sunC.rgb * pow(max(h.y, 0.), 90.) * .05 * (1. - pa) * (1. - sh);
      col += sky(reflect(-v, n)) * .02 * (1. - pa) * ao;
      // zum Rand hin ins Dunkel
      vec2 m = (p - (uX.xy + uX.zw) * .5) / (uX.zw - uX.xy);
      col *= mix(1., .22, smoothstep(.55, 1.7, length(m)));
      // Zieht sich die See vom Horizont zurück, stünde dort sonst ein schwarzer Strich
      col = mix(col, fogC.rgb * mix(.88, .68, sunC.w), smoothstep(.5, .95, uO.x) * smoothstep(40., 110., length(eye.xyz - vP)));
      o = vec4(col, 1.);
    }`;

  /** Zeichnet die Seekarte, auf der das Modell steht. Küsten und Tiefenlinien setzen die Ränder des Blocks fort. */
  function chart(R, name, P) {
    const cw = 2048,
      ch = Math.round((cw * P.h) / P.w),
      cv = document.createElement("canvas"),
      g = cv.getContext("2d"),
      k = cw / P.w,
      px = (x) => (x + P.w / 2) * k,
      gw = 192,
      gh = Math.round((gw * P.h) / P.w),
      F = new Float32Array((gw + 1) * (gh + 1)),
      cx = (R.box[0] + R.box[2]) / 2,
      cz = (R.box[1] + R.box[3]) / 2;
    cv.width = cw;
    cv.height = ch;
    const s = R.seed;
    // Tiefenfeld: am Block dessen Höhe, weiter draußen frei erfunden
    for (let j = 0; j <= gh; j++)
      for (let i = 0; i <= gw; i++) {
        const u = (i / gw - 0.5) * P.w,
          v = (j / gh - 0.5) * P.h,
          x = cx + u * P.c - v * P.s,
          z = cz + v * P.c + u * P.s,
          bx = clamp(x, R.box[0] + 0.9, R.box[2] - 0.9),
          bz = clamp(z, R.box[1] + 0.9, R.box[3] - 0.9),
          d = Math.hypot(x - bx, z - bz),
          e = (height(R, bx - 0.6, bz) + height(R, bx + 0.6, bz) + height(R, bx, bz - 0.6) + height(R, bx, bz + 0.6)) / 4,
          n = -0.75 + 2.7 * gn(x * 0.052 + s, z * 0.052) + 0.9 * gn(x * 0.13, z * 0.13 + s) + 0.3 * gn(x * 0.33 + s, z * 0.33);
        F[j * (gw + 1) + i] = mix(e, n, ease(0.5, 9, d));
      }
    // Farbflächen: klein gerechnet und weich vergrößert
    const t = document.createElement("canvas"),
      tg = t.getContext("2d"),
      I = tg.createImageData(gw + 1, gh + 1),
      BAND = [
        [0.16, 226, 203, 150],
        [-0.16, 196, 200, 158],
        [-0.55, 172, 199, 201],
        [-1.05, 201, 214, 208],
        [-9, 228, 222, 200],
      ];
    t.width = gw + 1;
    t.height = gh + 1;
    F.forEach((v, i) => {
      const c = BAND.find((b) => v > b[0]) || BAND[4];
      I.data.set([c[1], c[2], c[3], 255], i * 4);
    });
    tg.putImageData(I, 0, 0);
    g.imageSmoothingQuality = "high";
    g.drawImage(t, 0.5, 0.5, gw, gh, 0, 0, cw, ch);
    g.lineCap = g.lineJoin = "round";
    // Tiefenlinien: wandernde Quadrate
    const line = (lv, w, col, dash) => {
      g.beginPath();
      for (let j = 0; j < gh; j++)
        for (let i = 0; i < gw; i++) {
          const a = j * (gw + 1) + i,
            q = [F[a], F[a + 1], F[a + gw + 2], F[a + gw + 1]],
            C = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]],
            l = [];
          for (let e = 0; e < 4; e++) {
            const x = q[e] - lv,
              y = q[(e + 1) % 4] - lv;
            if (x > 0 != y > 0) {
              const r = x / (x - y),
                [m, n] = [C[e], C[(e + 1) % 4]];
              l.push([((m[0] + (n[0] - m[0]) * r) / gw) * cw, ((m[1] + (n[1] - m[1]) * r) / gh) * ch]);
            }
          }
          for (let e = 1; e < l.length; e += 2) g.moveTo(...l[e - 1]), g.lineTo(...l[e]);
        }
      g.lineWidth = w;
      g.strokeStyle = col;
      g.setLineDash(dash || []);
      g.stroke();
      g.setLineDash([]);
    };
    line(-0.55, 1.4, "#5f8791", [7, 5]);
    line(-1.05, 1.3, "#6d8f97");
    line(-1.6, 1.2, "#7f9aa0");
    line(-2.2, 1.1, "#8ea5a8");
    line(-0.16, 1.4, "#6f7a5a", [2, 5]);
    line(0.16, 3.2, "#4c4335");
    // Gradnetz
    const st = 7 * k;
    g.strokeStyle = "rgba(60,60,70,.38)";
    g.lineWidth = 1.2;
    g.beginPath();
    for (let x = (cw / 2) % st; x < cw; x += st) g.moveTo(x, 0), g.lineTo(x, ch);
    for (let y = (ch / 2) % st; y < ch; y += st) g.moveTo(0, y), g.lineTo(cw, y);
    g.stroke();
    // Lotungen
    const rnd = dice(s + 5),
      at = (x, y) => F[clamp(Math.round((y / ch) * gh), 0, gh) * (gw + 1) + clamp(Math.round((x / cw) * gw), 0, gw)];
    g.fillStyle = "#4a5358";
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let y = 1.4 * k; y < ch - k; y += 1.55 * k)
      for (let x = 1.4 * k; x < cw - k; x += 1.9 * k) {
        const u = x + (rnd() - 0.5) * 1.5 * k,
          v = y + (rnd() - 0.5) * 1.1 * k,
          f = at(u, v);
        if (f > -0.2) continue;
        const n = Math.round(-f * 9),
          b = f > -0.7 ? Math.floor(rnd() * 5) + 1 : 0;
        g.font = `italic ${Math.round(0.42 * k)}px Georgia, "Times New Roman", serif`;
        g.fillText(n, u, v);
        if (b) {
          g.font = `italic ${Math.round(0.26 * k)}px Georgia, "Times New Roman", serif`;
          g.fillText(b, u + (n > 9 ? 0.34 : 0.22) * k, v + 0.14 * k);
        }
      }
    // Kompassrosen mit Kurslinien
    const rose = (x, y, r) => {
      g.save();
      g.translate(x, y);
      g.strokeStyle = "rgba(150,70,110,.55)";
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 0; i < 32; i++) {
        const a = (i * Math.PI) / 16;
        g.moveTo(Math.cos(a) * r * 1.06, Math.sin(a) * r * 1.06);
        g.lineTo(Math.cos(a) * cw, Math.sin(a) * cw);
      }
      g.globalAlpha = 0.35;
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = "rgba(236,226,200,.72)";
      g.beginPath();
      g.arc(0, 0, r * 1.04, 0, 7);
      g.fill();
      g.strokeStyle = g.fillStyle = "#8f4569";
      for (const [q, w] of [[1, 2.2], [0.86, 1.2], [0.62, 1.6], [0.5, 1]]) {
        g.lineWidth = w;
        g.beginPath();
        g.arc(0, 0, r * q, 0, 7);
        g.stroke();
      }
      g.lineWidth = 1.3;
      g.beginPath();
      for (let i = 0; i < 180; i++) {
        const a = (i * Math.PI) / 90,
          q = i % 45 == 0 ? 0.80 : i % 15 == 0 ? 0.86 : i % 5 == 0 ? 0.90 : 0.94;
        g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        g.lineTo(Math.cos(a) * r * q, Math.sin(a) * r * q);
      }
      g.stroke();
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8 - Math.PI / 2,
          l = r * (i % 4 == 0 ? 0.98 : i % 2 == 0 ? 0.6 : 0.42),
          w = r * 0.075;
        for (const e of [-1, 1]) {
          g.beginPath();
          g.moveTo(0, 0);
          g.lineTo(Math.cos(a + e * 0.39) * w * 1.6, Math.sin(a + e * 0.39) * w * 1.6);
          g.lineTo(Math.cos(a) * l, Math.sin(a) * l);
          g.closePath();
          g.fillStyle = e > 0 ? "#8f4569" : "#efe4cb";
          g.fill();
          g.lineWidth = 0.8;
          g.stroke();
        }
      }
      g.fillStyle = "#8f4569";
      g.font = `${Math.round(r * 0.15)}px Georgia, serif`;
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6 - Math.PI / 2;
        g.save();
        g.translate(Math.cos(a) * r * 0.74, Math.sin(a) * r * 0.74);
        g.rotate(a + Math.PI / 2);
        g.fillText(i * 30, 0, 0);
        g.restore();
      }
      g.restore();
    };
    rose(px(P.w / 2 - 5.2), ch - 4.9 * k, 3.1 * k);
    rose(4.6 * k, 4.4 * k, 2.4 * k);
    // Kartenrand: Gradleiter in Schwarz und Weiß
    const m = 0.62 * k,
      l = 0.22 * k;
    g.fillStyle = "#e6dabb";
    g.fillRect(0, 0, cw, m);
    g.fillRect(0, ch - m, cw, m);
    g.fillRect(0, 0, m, ch);
    g.fillRect(cw - m, 0, m, ch);
    g.strokeStyle = "#3f382e";
    g.lineWidth = 2;
    g.strokeRect(m, m, cw - 2 * m, ch - 2 * m);
    g.lineWidth = 1.2;
    g.strokeRect(m - l, m - l, cw - 2 * (m - l), ch - 2 * (m - l));
    g.fillStyle = "#3f382e";
    for (let x = m, i = 0; x < cw - m; x += st / 6, i++)
      if (i % 2) for (const y of [m - l, ch - m]) g.fillRect(x, y, Math.min(st / 6, cw - m - x), l);
    for (let y = m, i = 0; y < ch - m; y += st / 6, i++)
      if (i % 2) for (const x of [m - l, cw - m]) g.fillRect(x, y, l, Math.min(st / 6, ch - m - y));
    // Titel
    const tx = px(-P.w / 2 + 8.4),
      ty = ch - 3.5 * k;
    g.fillStyle = "#e9dec2";
    g.fillRect(tx - 5.6 * k, ty - 1.75 * k, 11.2 * k, 3.7 * k);
    g.lineWidth = 2;
    g.strokeRect(tx - 5.6 * k, ty - 1.75 * k, 11.2 * k, 3.7 * k);
    g.lineWidth = 1;
    g.strokeRect(tx - 5.45 * k, ty - 1.6 * k, 10.9 * k, 3.4 * k);
    g.fillStyle = "#3a332a";
    g.font = `${Math.round(0.42 * k)}px Georgia, serif`;
    g.fillText("ADMIRALTY TIDAL SURVEY", tx, ty - 1.0 * k);
    let fs = 1.05 * k;
    g.font = `${Math.round(fs)}px Georgia, serif`;
    const tw = g.measureText(name.toUpperCase()).width;
    if (tw > 10 * k) g.font = `${Math.round((fs * 10 * k) / tw)}px Georgia, serif`;
    g.fillText(name.toUpperCase(), tx, ty + 0.05 * k);
    g.font = `italic ${Math.round(0.36 * k)}px Georgia, serif`;
    g.fillText("Soundings in fathoms · Do not use for navigation after moonrise", tx, ty + 1.15 * k);
    return cv;
  }

  // ---------- Darstellung ----------
  const DUSK = [0.010, 0.008, 0.007]; // Dunkel des Kartenzimmers hinter dem Tisch
  let P = null, // Programme
    R = null, // Höhenmodell der gezeigten Karte
    V = null, // Anzeigestand
    look = null,
    tiles = [], // Kacheln des Bodens
    skirt = [], // Kacheln der Küste davor, nur bei offener See gezeichnet
    T = {}, // Texturen
    cutN = 0,
    level = 0,
    flow = { a: 0, b: 0, t: 1, T: 1 }, // Pegelwechsel: von, nach, Zeit, Dauer
    wetTop = -9,
    rush = 0,
    pool = 1,
    fresh = true;
  const CELL = 16;
  if (typeof GL != "undefined") {
    const cast = CAST_FS;
    P = {
      ground: GL.prog("ground", GROUND_VS, GROUND_FS),
      groundLow: GL.prog("ground-low", GROUND_VS, GROUND_FS, { LOW: 1 }),
      groundCast: GL.prog("ground-cast", GROUND_VS, cast),
      cut: GL.prog("cut", CUT_VS, CUT_FS),
      sea: GL.prog("sea", SEA_VS, SEA_FS),
      wide: GL.prog("sea-open", WIDE_VS, SEA_FS, { OPEN: 1 }),
      sky: GL.prog("sky", SKY_VS, SKY_FS),
      flora: GL.prog("flora", FLORA_VS, FLORA_FS),
      side: GL.prog("sea-side", SIDE_VS, SIDE_FS),
      table: GL.prog("table", TABLE_VS, TABLE_FS),
    };
  }

  /** Kachel ab Stützstelle (i, j): Höhenbereich und größter Fehler bei Schrittweite 2, 4, 8. */
  function tile(R, i, j) {
    const { nx, h, i1, j1 } = R,
      ie = Math.min(i1, i + CELL),
      je = Math.min(j1, j + CELL),
      err = [0, 0, 0, 0];
    let lo = 9,
      hi = -9;
    for (let y = j; y <= je; y++)
      for (let x = i; x <= ie; x++) {
        const v = h[y * nx + x];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    // Tiefer Grund ist durchs Wasser kaum zu sehen
    const k = hi < -0.5 ? 0.15 : hi < -0.27 ? 0.4 : 1;
    for (let l = 1; l < 4; l++) {
      const s = 1 << l;
      let m = err[l - 1] / k;
      for (let y = j; y < je; y += s)
        for (let x = i; x < ie; x += s) {
          const xe = Math.min(x + s, i1),
            ye = Math.min(y + s, j1),
            a = h[y * nx + x],
            b = h[y * nx + xe],
            c = h[ye * nx + x],
            d = h[ye * nx + xe],
            dx = 1 / (xe - x || 1),
            dy = 1 / (ye - y || 1);
          for (let v = y; v <= ye; v++)
            for (let u = x; u <= xe; u++) {
              const p = (u - x) * dx,
                q = (v - y) * dy,
                e = Math.abs((p + q <= 1 ? a + (b - a) * p + (c - a) * q : d + (c - d) * (1 - p) + (b - d) * (1 - q)) - h[v * nx + u]);
              if (e > m) m = e;
            }
        }
      err[l] = m * k;
    }
    return {
      i,
      j,
      lo,
      hi,
      err,
      l: 0, // Stufe: Schrittweite 1 << l
      e: 0, // Schrittweiten der Nachbarn
      x0: R.x0 + i * R.sx,
      x1: R.x0 + ie * R.sx,
      z0: R.z0 + j * R.sz,
      z1: R.z0 + je * R.sz,
    };
  }
  /** Wählt die Schrittweiten: erlaubt ist ein Fehler von tol Welteinheiten je Einheit Abstand zum Auge. */
  function refine(L, eye, tol) {
    const n = L.length,
      cw = L.cw;
    for (const k of L) {
      const d = eye ? Math.hypot(Math.max(k.x0 - eye[0], 0, eye[0] - k.x1), eye[1] - k.hi, Math.max(k.z0 - eye[2], 0, eye[2] - k.z1)) : 16,
        m = tol * d;
      k.l = k.err[3] < m ? 3 : k.err[2] < m ? 2 : k.err[1] < m ? 1 : 0;
    }
    for (let i = 0; i < n; i++) {
      const k = L[i],
        x = i % cw,
        s = (o, ok) => (ok && L[o].l > k.l ? L[o].l : k.l);
      k.e = s(i - 1, x > 0) | (s(i + 1, x < cw - 1) << 2) | (s(i - cw, i >= cw) << 4) | (s(i + cw, i + cw < n) << 6);
    }
  }
  function pavement(R) {
    const L = [];
    L.cw = Math.ceil((R.i1 - R.i0) / CELL);
    for (let j = R.j0; j < R.j1; j += CELL) for (let i = R.i0; i < R.i1; i += CELL) L.push(tile(R, i, j));
    return L;
  }

  /** Kacheln der Küste vor dem Block: ringsum eine, k die Nachbarkachel darin, a und b die Richtung hinaus. */
  function fringe(L) {
    const o = [],
      cw = L.cw,
      ch = L.length / cw;
    L.forEach((k, n) => {
      const x = n % cw,
        y = (n / cw) | 0,
        A = [x == 0 && -1, x == cw - 1 && 1].filter(Boolean),
        B = [y == 0 && -1, y == ch - 1 && 1].filter(Boolean),
        add = (a, b) => o.push({ k, n, a, b, i: a < 0 ? R.i0 - CELL : a > 0 ? R.i1 : k.i, j: b < 0 ? R.j0 - CELL : b > 0 ? R.j1 : k.j, l: 0, e: 0 });
      for (const a of A) add(a, 0);
      for (const b of B) add(0, b);
      for (const a of A) for (const b of B) add(a, b);
    });
    return o;
  }
  /** Schrittweiten der Küste: höchstens 2, an den Kanten die des gröberen Nachbarn, sonst entstehen Risse. */
  function follow(F, L) {
    for (const f of F) {
      const { k, n, a, b } = f,
        l = (f.l = Math.min(k.l, 1)),
        s = (o) => Math.max(l, L[o] ? Math.min(L[o].l, 1) : 0),
        x = n % L.cw;
      // links, rechts, oben, unten: zum Block hin dessen Schritt, entlang der Küste der des Nachbarn, sonst der eigene
      const e = [l, l, l, l];
      if (a && !b) (e[a < 0 ? 1 : 0] = k.l), (e[2] = s(n - L.cw)), (e[3] = s(n + L.cw));
      if (b && !a) (e[b < 0 ? 3 : 2] = k.l), (e[0] = x > 0 ? s(n - 1) : l), (e[1] = x < L.cw - 1 ? s(n + 1) : l);
      f.e = e[0] | (e[1] << 2) | (e[2] << 4) | (e[3] << 6);
    }
  }

  // Stapel von Kacheln: je Schrittweite ein Zeichenaufruf
  let IDX = {};
  function index(s) {
    const gl = GL.gl;
    if (!IDX[s]) {
      const a = [];
      for (let y = 0; y < CELL; y += s)
        for (let x = 0; x < CELL; x += s) {
          const p = y * 17 + x;
          a.push(p, p + 17 * s, p + s, p + s, p + 17 * s, p + 18 * s);
        }
      IDX[s] = { b: gl.createBuffer(), n: a.length };
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, IDX[s].b);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(a), gl.STATIC_DRAW);
    }
    return IDX[s];
  }
  function stack() {
    const L = {};
    return {
      tris: 0,
      lost() {
        for (const s in L) L[s].vao = null;
      },
      fill(list, step) {
        for (const s in L) L[s].n = 0;
        this.tris = 0;
        for (const k of list) {
          const s = step || 1 << k.l,
            l = (L[s] = L[s] || { a: new Float32Array(1024), n: 0, vao: null });
          if (l.n * 4 + 4 > l.a.length) {
            const a = new Float32Array(l.a.length * 2);
            a.set(l.a);
            l.a = a;
          }
          l.a[l.n * 4] = k.i;
          l.a[l.n * 4 + 1] = k.j;
          l.a[l.n * 4 + 2] = s;
          l.a[l.n * 4 + 3] = step ? { 1: 0, 2: 85, 4: 170, 8: 255 }[step] : k.e;
          l.n++;
          l.dirty = true;
          this.tris += 2 * (CELL / s) ** 2;
        }
      },
      draw() {
        const gl = GL.gl;
        for (const s in L) {
          const l = L[s];
          if (!l.n) continue;
          if (!l.vao) {
            l.vao = gl.createVertexArray();
            l.b = gl.createBuffer();
            l.cap = 0;
            l.dirty = true;
            gl.bindVertexArray(l.vao);
            gl.bindBuffer(gl.ARRAY_BUFFER, l.b);
            gl.enableVertexAttribArray(0);
            gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
            gl.vertexAttribDivisor(0, 1);
            const x = index(+s);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, x.b);
          }
          gl.bindVertexArray(l.vao);
          if (l.dirty) {
            gl.bindBuffer(gl.ARRAY_BUFFER, l.b);
            if (l.n > l.cap) {
              l.cap = l.a.length / 4;
              gl.bufferData(gl.ARRAY_BUFFER, l.a, gl.DYNAMIC_DRAW);
            } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, l.a, 0, l.n * 4);
            l.dirty = false;
          }
          gl.drawElementsInstanced(gl.TRIANGLES, IDX[s].n, gl.UNSIGNED_SHORT, 0, l.n);
        }
      },
    };
  }
  const RIPPLE = 4; // Schrittweite der Wasserfläche in Gitterpunkten
  const land = stack(),
    shore = stack(),
    shade = stack(),
    wave = stack();

  /** Eigenes Netz aus lauter Zahlen; legt sich nach einem Kontextverlust selbst neu an. */
  function strip(size) {
    const m = { n: 0, a: null, vao: null };
    m.set = (a) => {
      m.a = a;
      m.n = a.length / size;
      m.dirty = true;
    };
    m.draw = () => {
      const gl = GL.gl;
      if (!m.n) return;
      if (!m.vao) {
        m.vao = gl.createVertexArray();
        m.b = gl.createBuffer();
        gl.bindVertexArray(m.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0);
        m.dirty = true;
      }
      gl.bindVertexArray(m.vao);
      if (m.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
        gl.bufferData(gl.ARRAY_BUFFER, m.a, gl.STATIC_DRAW);
        m.dirty = false;
      }
      gl.drawArrays(gl.TRIANGLES, 0, m.n);
    };
    return m;
  }
  const cuts = strip(4),
    sides = strip(4),
    desk = strip(3),
    ocean = strip(3);
  let open = 0, // 0 Modell auf dem Kartentisch … 1 offene See bis zum Horizont
    lens = null; // Kamera dieses Bilds
  /** Ringe um den Block, außen immer weiter: das Netz der offenen See. Am Rand des Blocks sitzen ihre Ecken genau auf
      denen seines Wassers, sonst klafft bei Wellengang eine Fuge. */
  function rings(R) {
    const [x0, z0, x1, z1] = R.box,
      cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2,
      side = (a, e, f) => Array.from({ length: Math.ceil((e - a) / RIPPLE) + 1 }, (_, k) => f(Math.min(a + k * RIPPLE, e))),
      X = side(R.i0, R.i1, (i) => R.x0 + i * R.sx),
      Z = side(R.j0, R.j1, (j) => R.z0 + j * R.sz),
      L = [
        ...X.slice(0, -1).map((x) => [x, z0]),
        ...Z.slice(0, -1).map((z) => [x1, z]),
        ...X.slice(1).reverse().map((x) => [x, z1]),
        ...Z.slice(1).reverse().map((z) => [x0, z]),
      ];
    const T = [-1.3, -0.65, -0.25, -0.06, 0, 0.35, 0.75, 1.25, 1.9, 2.7, 3.7, 5, 6.6, 8.6, 11, 14, 18, 24, 32, 44, 60, 85, 120, 170, 240],
      at = ([x, z], t) => {
        const l = Math.hypot(x - cx, z - cz);
        return [x + ((x - cx) / l) * t, 0, z + ((z - cz) / l) * t];
      },
      o = [];
    for (let i = 0; i < L.length; i++) {
      const p = L[i],
        q = L[(i + 1) % L.length];
      for (let k = 1; k < T.length; k++) {
        const a = at(p, T[k - 1]),
          b = at(q, T[k - 1]),
          c = at(p, T[k]),
          d = at(q, T[k]);
        o.push(...a, ...b, ...c, ...c, ...b, ...d);
      }
    }
    return new Float32Array(o);
  }

  /** Wandstreifen rund um den Block mit Schrittweite step. */
  function walls(R, step, only) {
    const o = [];
    const quad = (a, b, s) => {
      const l = s == 0 || s == 3 ? [a, b] : [b, a],
        [p, q] = l;
      o.push(...p, 0, s, ...q, 0, s, ...q, 1, s, ...p, 0, s, ...q, 1, s, ...p, 1, s);
    };
    for (const k of tiles) {
      const s = step,
        ie = Math.min(R.i1, k.i + CELL),
        je = Math.min(R.j1, k.j + CELL);
      if (only && !only(k)) continue;
      for (let i = k.i; i < ie; i += s) {
        const n = Math.min(ie, i + s);
        if (k.j == R.j0) quad([i, R.j0], [n, R.j0], 2);
        if (je == R.j1) quad([i, R.j1], [n, R.j1], 3);
      }
      for (let j = k.j; j < je; j += s) {
        const n = Math.min(je, j + s);
        if (k.i == R.i0) quad([R.i0, j], [R.i0, n], 0);
        if (ie == R.i1) quad([R.i1, j], [R.i1, n], 1);
      }
    }
    return new Float32Array(o);
  }

  // ---------- Texturen ----------
  function image(fmt, data) {
    const gl = GL.gl,
      t = gl.createTexture(),
      [i, f, y] = fmt == "f1" ? [gl.R16F, gl.RED, gl.FLOAT] : fmt == "f4" ? [gl.RGBA16F, gl.RGBA, gl.FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, i, R.nx, R.ny, 0, f, y, data);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return { t, f, y };
  }
  /** Mehrere gleich große RGBA8-Bilder als Schichten einer Textur. */
  function layers(L) {
    const gl = GL.gl,
      t = gl.createTexture(),
      A = gl.TEXTURE_2D_ARRAY;
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(A, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(A, 0, gl.RGBA8, R.nx, R.ny, L.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    L.forEach((d, i) => gl.texSubImage3D(A, 0, 0, 0, i, R.nx, R.ny, 1, gl.RGBA, gl.UNSIGNED_BYTE, d));
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(A, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(A, k, gl.CLAMP_TO_EDGE);
    gl.bindTexture(A, null);
    return { t, f: gl.RGBA, y: gl.UNSIGNED_BYTE, n: L.length };
  }
  /** Kleinrelief: zwei Kachelbilder mit Verkleinerungsstufen. */
  function relievo() {
    const gl = GL.gl,
      t = gl.createTexture(),
      A = gl.TEXTURE_2D_ARRAY,
      G = grain(),
      x = gl.getExtension("EXT_texture_filter_anisotropic");
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(A, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(A, 0, gl.RGBA8, 256, 256, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    G.forEach((d, i) => gl.texSubImage3D(A, 0, 0, 0, i, 256, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, d));
    gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(A);
    if (x) gl.texParameterf(A, x.TEXTURE_MAX_ANISOTROPY_EXT, GL.level == "low" ? 2 : 8);
    gl.bindTexture(A, null);
    return { t };
  }
  /** Lädt nur den Ausschnitt [a0, a1) × [b0, b1) einer Textur neu hoch. */
  function patch(x, data, a0, a1, b0, b1, layer) {
    const gl = GL.gl;
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(x.n ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, x.t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, R.nx);
    gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, R.ny);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, a0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, b0);
    if (x.n) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, a0, b0, layer, a1 - a0, b1 - b0, 1, x.f, x.y, data);
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, a0, b0, a1 - a0, b1 - b0, x.f, x.y, data);
    if (x.n) gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  }
  let paper = null;
  function textures() {
    drop();
    T.h = image("f1", R.h);
    T.skin = image("f4", R.skin);
    T.kind = layers([R.mat, R.sea, R.rim]);
    T.chart = { t: GL.tex({ src: paper, mip: 1 }) };
    T.grain = relievo();
  }
  function drop() {
    if (GL.gl) for (const k in T) GL.gl.deleteTexture(T[k].t);
    T = {};
  }

  // ---------- Laden, abgleichen ----------
  let hooked = false,
    morph = null; // laufender Umbau des Geländes
  const sign = (t) => t.t + (t.fl ? "=" : "") + (t.rd || 0),
    lin3 = (l) => new Float32Array(l.flatMap(lin));
  /** Nur das Höhenmodell und der Wasserstand, ohne zu zeichnen: genügt für h(), y() und at(). */
  function model(S) {
    V = S;
    R = relief(S);
    R.sig = S.G.map(sign);
    R.names = [];
    morph = null;
    level = (typeof Rules != "undefined" ? Rules.lvl(S) : 0) * TIDE;
    flow = { a: level, b: level, t: 1, T: 1 };
    fresh = true;
    return R;
  }
  function load(S) {
    model(S);
    look = LOOK[R.biome] || LOOK.temperate;
    const bx = (R.box = [R.x0 + R.i0 * R.sx, R.z0 + R.j0 * R.sz, R.x0 + R.i1 * R.sx, R.z0 + R.j1 * R.sz]);
    tiles = pavement(R);
    skirt = fringe(tiles);
    cuts.set(walls(R, 1));
    sides.set(walls(R, 4));
    // Karte: etwas größer als der Block und leicht verdreht
    const w = bx[2] - bx[0] + 17,
      h = bx[3] - bx[1] + 13,
      a = 0.045;
    R.paper = { w, h, c: Math.cos(a), s: Math.sin(a) };
    paper = chart(R, S.n || "Uncharted", R.paper);
    const q = 260;
    desk.set(new Float32Array([-q, TABLE, -q, -q, TABLE, q, q, TABLE, -q, q, TABLE, -q, -q, TABLE, q, q, TABLE, q]));
    ocean.set(rings(R));
    R.col = lin3([...look.grass, look.floor, ...look.rock, look.sand, look.mud, ...look.bed, look.road, look.town, ...look.crop, look.cap, ...look.water, look.alga, look.lawn]);
    R.cut = lin3(look.cut);
    if (!hooked) {
      hooked = true;
      GL.keep(() => {
        IDX = {};
        T = {};
        [land, shore, shade, wave].forEach((s) => s.lost());
        [cuts, sides, desk, ocean].forEach((m) => (m.vao = null));
        if (R) textures();
      });
    } else textures();
    NAT = nature();
    blocks = [];
    actors = [];
    strew();
    settle();
  }
  /** Harter Schnitt: Wasserstand, Farben und Leuchtfeuer sind im nächsten Bild schon dort, wo sie hinwollen. */
  function cut() {
    fresh = true;
    for (const a of actors) {
      a.lit = null;
      if (a.site) (a.o = V.G[a.i].o), (a.t = 1);
    }
  }
  /** Übernimmt Änderungen des Anzeigestands: Besitz färbt um, geändertes Gelände formt sich sichtbar um. */
  function sync(S) {
    if (!R || S.W != R.W || S.H != R.H || (S.biome || "temperate") != R.biome) return load(S);
    V = S;
    if (S.G.some((t, i) => sign(t) != R.sig[i])) reshape();
    for (const a of actors)
      if (a.site && a.o != S.G[a.i].o) {
        a.from = [...a.col];
        a.o = S.G[a.i].o;
        a.t = 0;
      }
  }
  /** Rechnet das Höhenmodell um geänderte Felder neu: Ausschnitt w, Ebenen vorher und nachher, geänderte Felder. */
  function recast() {
    const keys = ["K", "Y", "gx", "gz", "fo", "ur", "wk", "hi", "fa", "op"],
      old = keys.map((k) => R[k].slice()),
      hot = new Set();
    V.G.forEach((t, i) => sign(t) != R.sig[i] && hot.add(i));
    R.sig = V.G.map(sign);
    fields(R, V);
    // Betroffen ist jedes Feld, dessen Grundwerte sich geändert haben, dazu alle mit neuen Straßen
    const E = R.W + 4;
    let x0 = 1e9,
      x1 = -1e9,
      z0 = 1e9,
      z1 = -1e9;
    const add = (c, r) => {
      const [x, z] = Hex.pos(c, r);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    };
    for (const i of hot) add(V.G[i].c, V.G[i].r);
    keys.forEach((k, n) => {
      for (let e = 0; e < R.K.length; e++) if (Math.abs(R[k][e] - old[n][e]) > 1e-4) add((e % E) - 2, ((e / E) | 0) - 2);
    });
    // Reichweite: Einfluss der Nachbarfelder, Verschattung und Straßen; die Uferabstände reichen noch weiter
    const at = (x, o, s, n, m) => clamp(Math.round((x - o) / s) + m, 0, n),
      far = R.hi.some((v, e) => v != old[7][e]) ? 5.6 : 3.4, // Gipfel richten sich nach ihren Nachbarn
      a0 = at(x0 - far, R.x0, R.sx, R.nx, 0),
      a1 = at(x1 + far, R.x0, R.sx, R.nx, 1),
      b0 = at(z0 - far, R.z0, R.sz, R.ny, 0),
      b1 = at(z1 + far, R.z0, R.sz, R.ny, 1),
      w = [Math.max(0, a0 - REACH - 1), Math.min(R.nx, a1 + REACH + 1), Math.max(0, b0 - REACH - 1), Math.min(R.ny, b1 + REACH + 1)],
      from = grab(w);
    form(R, a0, a1, b0, b1);
    return { w, from, to: grab(w), t: 0 };
  }
  /** Lässt das Gelände in 1,8 s in die neue Form gleiten. */
  function reshape() {
    if (morph) settleDown();
    morph = recast();
    morph.ride = [];
    const { w } = morph,
      [x0, z0, x1, z1] = [R.x0 + w[0] * R.sx, R.z0 + w[2] * R.sz, R.x0 + w[1] * R.sx, R.z0 + w[3] * R.sz];
    morph.tiles = tiles.filter((k) => k.x1 > x0 && k.x0 < x1 && k.z1 > z0 && k.z0 < z1);
    for (const k of morph.tiles) Object.assign(k, { err: [0, 9, 9, 9], lo: Math.min(k.lo, -1.3), hi: Math.max(k.hi, 2) });
    blend(0);
    for (const b of blocks)
      if (b.x1 > x0 && b.x0 < x1 && b.z1 > z0 && b.z0 < z1)
        for (const { A } of b.items) {
          const d = new Float32Array(A.length / IS);
          for (let n = 0; n < d.length; n++) d[n] = A[n * IS + 7] - height(R, A[n * IS + 3], A[n * IS + 11]);
          morph.ride.push([A, d]);
        }
  }
  const PLANES = [["h", 1], ["skin", 4], ["mat", 4], ["sea", 4], ["rim", 4]];
  /** Kopie aller Ebenen im Ausschnitt. */
  const grab = ([a0, a1, b0, b1]) =>
    PLANES.map(([k, n]) => {
      const o = new Float32Array((a1 - a0) * (b1 - b0) * n);
      for (let j = b0; j < b1; j++) o.set(R[k].subarray((j * R.nx + a0) * n, (j * R.nx + a1) * n), (j - b0) * (a1 - a0) * n);
      return o;
    });
  /** Umbau zum Anteil u zeigen: Höhen und Werkstoffe zwischen altem und neuem Stand. */
  function blend(u) {
    const [a0, a1, b0, b1] = morph.w,
      t = ease(0, 1, u);
    PLANES.forEach(([k, n], p) => {
      const A = morph.from[p],
        B = morph.to[p],
        D = R[k];
      for (let j = b0, q = 0; j < b1; j++) for (let i = (j * R.nx + a0) * n; i < (j * R.nx + a1) * n; i++, q++) D[i] = A[q] + (B[q] - A[q]) * t;
    });
    patch(T.h, R.h, ...morph.w);
    patch(T.skin, R.skin, ...morph.w);
    [R.mat, R.sea, R.rim].forEach((d, i) => patch(T.kind, d, ...morph.w, i));
    // Bauten, Bäume und Steine heben und senken sich mit dem Boden
    for (const a of actors) if (a.site || a.deco) a.y = a.k.name == "rig" ? 0 : height(R, a.x, a.site ? a.z - 0.4 : a.z) - (a.deco ? 0.01 : 0);
    for (const [A, d] of morph.ride) for (let n = 0; n < d.length; n++) A[n * IS + 7] = height(R, A[n * IS + 3], A[n * IS + 11]) + d[n];
    if (morph.ride.length) shown = "";
  }
  /** Umbau abschließen: Gitter anpassen, Bewuchs wieder ausstreuen. */
  function settleDown() {
    const m = morph;
    blend(1);
    morph = null;
    patch(T.kind, R.rim, 0, R.nx, 0, R.ny, 2); // abgeschnittene Tümpel können überall entstanden sein
    for (const k of m.tiles) Object.assign(k, tile(R, k.i, k.j));
    const all = new Set();
    const [a0, a1, b0, b1] = m.w;
    V.G.forEach((t, i) => {
      const [x, z] = Hex.pos(t.c, t.r);
      if (x > R.x0 + a0 * R.sx - 1 && x < R.x0 + a1 * R.sx + 1 && z > R.z0 + b0 * R.sz - 1 && z < R.z0 + b1 * R.sz + 1) all.add(i);
    });
    strew(all);
    settle();
  }

  // ---------- Je Bild ----------
  /** Liegt der Quader im Blickfeld? */
  const seen = (m, x0, y0, z0, x1, y1, z1) => {
    for (let a = 0; a < 3; a++)
      for (const s of [1, -1]) {
        const A = m[3] + s * m[a],
          B = m[7] + s * m[4 + a],
          C = m[11] + s * m[8 + a],
          D = m[15] + s * m[12 + a];
        if (A * (A > 0 ? x1 : x0) + B * (B > 0 ? y1 : y0) + C * (C > 0 ? z1 : z0) + D < 0) return false;
      }
    return true;
  };
  function frame(dt, env, cam) {
    if (!R) return;
    open = env.open || 0;
    lens = cam;
    if (morph) {
      morph.t += dt / 1.8;
      if (morph.t < 1) blend(morph.t);
      else settleDown();
      rush = Math.max(rush, 0.8);
    }
    // Wasserstand gleitet mit sanftem Anlauf
    const goal = env.water || 0;
    if (fresh) {
      level = goal;
      flow = { a: goal, b: goal, t: 1, T: 1 };
      wetTop = goal + 0.012;
      rush = 0;
      pool = 1;
      fresh = false;
    } else if (goal != flow.b) flow = { a: level, b: goal, t: 0, T: 2.4 + Math.abs(goal - level) * 9 };
    const was = level;
    flow.t = Math.min(flow.T, flow.t + dt);
    level = mix(flow.a, flow.b, ease(0, 1, flow.t / flow.T) * 0.6 + 0.4 * (flow.t / flow.T));
    const v = dt ? (level - was) / dt : 0;
    rush += (Math.min(1, Math.abs(v) / 0.05) - rush) * Math.min(1, dt * 2.2);
    if (level + 0.012 > wetTop) wetTop = level + 0.012;
    else wetTop -= (wetTop - level - 0.012) * (1 - Math.exp(-dt / 11));
    pool = v < -0.001 ? Math.min(1, pool + dt) : Math.max(0, pool - dt / 60);
    // Gitterweite: höchstens ein Bildpunkt Fehler, im Schattenbild gröber
    const m = cam && cam.vp,
      px = cam ? (2 * Math.tan(cam.fov / 2)) / Math.max(400, GL.h) : 0.0006,
      see = (k, g, y) => !m || seen(m, k.x0 - g, Math.min(k.lo, y), k.z0 - g, k.x1 + g, Math.max(k.hi, y), k.z1 + g);
    refine(tiles, cam && cam.eye, px * 3);
    shade.fill(tiles.filter((k) => k.hi > 0.3 && see(k, 5, 0)));
    refine(tiles, cam && cam.eye, px * 1.1);
    land.fill(tiles.filter((k) => see(k, 0, -9)));
    if (open > 0.002) {
      follow(skirt, tiles);
      shore.fill(skirt.filter((f) => f.k.hi > -0.3 && see(f.k, 1.7, -0.5)));
    }
    wave.fill(tiles.filter((k) => k.lo < 0.3 && see(k, 0, level)), RIPPLE);
    gather(cam);
    act(dt, env, cam);
  }
  function bindAll() {
    GL.bind(6, T.h.t);
    GL.bind(12, T.skin.t);
    const gl = GL.gl;
    gl.activeTexture(gl.TEXTURE13);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, T.kind.t);
    gl.activeTexture(gl.TEXTURE14);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, T.grain.t);
  }
  const common = () => ({
    tSkin: 12,
    tKind: 13,
    tGrain: 14,
    uG: [R.x0, R.z0, R.sx, R.sz],
    uB: [R.i0, R.j0, R.i1, R.j1],
    uC: R.col,
    uE: R.cut,
    uF: look.form,
    uS: [wetTop, pool, rush, GL.level == "low" ? 0 : 1],
    uX: R.box,
    uK: look.soak,
    uO: [open, open > 0.999 ? 1e3 : Math.pow(180, open) - 1, DUSK[0], 0],
  });
  const api = {
    LOOK,
    relief,
    height,
    model,
    recast,
    load,
    sync,
    cut,
    frame,
    y,
    at,
    tint,
    cast() {
      if (!R) return;
      GL.bind(6, T.h.t);
      P.groundCast.use().set(common());
      shade.draw();
      drawKits();
    },
    solid() {
      if (!R) return;
      bindAll();
      (GL.level == "low" ? P.groundLow : P.ground).use().set(common());
      land.draw();
      if (open > 0.002) shore.draw();
      if (open < 0.999) {
        P.cut.use().set(common());
        cuts.draw();
      }
      if (open > 0.002) {
        P.wide.use().set(common());
        GL.gl.disable(GL.gl.CULL_FACE);
        ocean.draw();
        P.sky.use().set({ uI: lens.ivp, uO: common().uO });
        GL.gl.bindVertexArray(null);
        GL.gl.drawArrays(GL.gl.TRIANGLES, 0, 3);
        GL.gl.enable(GL.gl.CULL_FACE);
      }
      GL.bind(12, T.chart.t);
      if (open < 0.999) P.table.use().set({ tChart: 12, uX: R.box, uP: [(R.box[0] + R.box[2]) / 2, (R.box[1] + R.box[3]) / 2, R.paper.w / 2, R.paper.h / 2], uR: [R.paper.c, R.paper.s], uO: common().uO });
      if (open < 0.999) desk.draw();
      P.flora.use().set({ uL: look.leaf });
      drawKits(P.flora);
    },
    water() {
      if (!R) return;
      const gl = GL.gl;
      bindAll();
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-0.5, -2);
      P.sea.use().set(common());
      wave.draw();
      gl.disable(gl.POLYGON_OFFSET_FILL);
      if (open > 0.5) return;
      P.side.use().set(common());
      sides.draw();
    },
    h: (x, z) => (R ? height(R, x, z) : 0),
    sight,
    get level() {
      return level;
    },
    dark: DUSK,
    get map() {
      return [R.W, R.H, R.ww, R.wh];
    },
    get box() {
      return R.box;
    },
    get tiles() {
      return tiles;
    },
    get skirt() {
      return skirt;
    },
    get stats() {
      return { tiles: tiles.length, land: land.tris, shade: shade.tris, wave: wave.tris, grid: [R.nx, R.ny], cuts: cuts.n / 3, props: [...kits.values()].reduce((n, k) => n + k.parts.reduce((m, p) => m + (p.B.n * p.B.m.n) / 3, 0), 0) | 0, items: [...kits.values()].reduce((n, k) => n + k.parts[0].B.n, 0) };
    },
    /** Gibt Texturen und Stapel frei; load() baut alles neu. */
    free() {
      drop();
      for (const k of kits.values()) for (const p of k.parts) p.B.free();
      kits = new Map();
      R = V = morph = null;
      tiles = [];
      blocks = [];
      actors = [];
      gulls = [];
    },
  };
  return api;
})();
