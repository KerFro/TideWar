// Karten: die fünf klassischen Karten, ihre Ausstattung (HQ, Flugplätze, Watt, Straßen …) und
// das Textformat für handgebaute Karten. Eine Karte ist { n, biome, w, h, T: Felder, U: Einheiten, seed }.
// Ein Feld ist { t: Gelände, o: Besitzer, fl: fällt bei Ebbe trocken, rd: Straßen als Richtungsbits }.
const Maps = (() => {
  // ---- Ursprünglicher Generator (unverändert, damit die klassischen Karten gleich bleiben) ----
  const NB = [
    [
      [1, 0],
      [-1, 0],
      [0, -1],
      [-1, -1],
      [0, 1],
      [-1, 1],
    ],
    [
      [1, 0],
      [-1, 0],
      [0, -1],
      [1, -1],
      [0, 1],
      [1, 1],
    ],
  ];
  const dist = (a, b) => Hex.d0(a.c, a.r, b.c, b.r);
  function gen(o) {
    const { w, h, sd, wl, ml, fl, nf, ce, nc } = o;
    let s = sd;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647,
      ph = [0, 1, 2, 3, 4, 5].map(() => rnd() * 6.28),
      f = (c, r) =>
        Math.sin(c * 0.38 + ph[0]) +
        Math.sin(r * 0.47 + ph[1]) +
        0.8 * Math.sin(c * 0.5 + r * 0.35 + ph[2]) +
        0.6 * Math.sin(c * 0.9 - r * 0.7 + ph[3]),
      q = (c, r) => Math.sin(c * 0.7 + ph[4]) + Math.sin(r * 0.8 + ph[5]),
      M = [],
      nbl = (c, r) =>
        NB[r & 1].map((d) => [c + d[0], r + d[1]]).filter(([x, y]) => x >= 0 && y >= 0 && x < w && y < h),
      put = (c, r, v) => {
        if (c >= 0 && r >= 0 && c < w && r < h) M[r][c] = v;
      },
      m2 = (c, r, a, b) => {
        put(c, r, a);
        put(w - 1 - c, h - 1 - r, b || a);
      },
      hy = h >> 1,
      k = (c, r) => c + "," + r;
    for (let r = 0; r < h; r++) {
      M.push([]);
      for (let c = 0; c < w; c++) {
        const a = f(c, r) + f(w - 1 - c, h - 1 - r),
          b = q(c, r) + q(w - 1 - c, h - 1 - r);
        M[r].push(a < -wl ? "~" : a > ml ? "m" : b > fl ? "f" : ".");
      }
    }
    [
      [1, hy],
      [3, hy - 3],
      [w - 2, h - 1 - hy],
      [w - 4, h - 1 - (hy - 3)],
    ].forEach(([c, r]) =>
      nbl(c, r).forEach(([x, y]) => {
        M[y][x] = ".";
      }),
    );
    m2(1, hy, "1", "2");
    m2(3, hy - 3, "1", "2");
    [
      [0.28, 0.2],
      [0.28, 0.8],
      [0.42, 0.5],
    ]
      .slice(0, nf)
      .forEach(([a, b]) => m2(Math.round(a * (w - 1)), Math.round(b * (h - 1)), "F"));
    if (ce) put(w >> 1, hy, "F");
    for (let i = 0; i < nc; i++) {
      const c = 2 + ((rnd() * (w / 2 - 2)) | 0),
        r = (rnd() * h) | 0,
        ok = (v) => v == "." || v == "f";
      if (ok(M[r][c]) && ok(M[h - 1 - r][w - 1 - c])) m2(c, r, "c");
    }
    const seen = new Set([k(1, hy)]),
      qq = [[1, hy]];
    while (qq.length) {
      const [c, r] = qq.pop();
      for (const [x, y] of nbl(c, r))
        if (M[y][x] != "~" && !seen.has(k(x, y))) {
          seen.add(k(x, y));
          qq.push([x, y]);
        }
    }
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++)
        if ("12Fc".includes(M[r][c]) && !seen.has(k(c, r))) {
          let x = c,
            y = r;
          const pa = [];
          while (!seen.has(k(x, y))) {
            pa.push([x, y]);
            const n = nbl(x, y).sort(
              (a, b) =>
                dist({ c: a[0], r: a[1] }, { c: 1, r: hy }) - dist({ c: b[0], r: b[1] }, { c: 1, r: hy }),
            )[0];
            x = n[0];
            y = n[1];
          }
          pa.forEach(([a, b]) => {
            if (M[b][a] == "~") M[b][a] = ".";
            seen.add(k(a, b));
          });
        }
    return M.map((r) => r.join(""));
  }
  function navy(m) {
    const h = m.length,
      w = m[0].length,
      M = m.map((r) => [...r]),
      cx = (w - 1) / 2,
      cy = (h - 1) / 2,
      wet = (v) => "~dO".includes(v),
      N = (c, r) =>
        NB[r & 1].map((d) => [c + d[0], r + d[1]]).filter(([x, y]) => x >= 0 && y >= 0 && x < w && y < h),
      mir = (c, r, a, b = a) => {
        M[r][c] = a;
        M[h - 1 - r][w - 1 - c] = b;
      };
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) {
        if (
          r > 1 &&
          r < h - 2 &&
          ((c - cx) / (w * 0.24)) ** 2 + ((r - cy) / (h * 0.46)) ** 2 < 1 &&
          !"12".includes(M[r][c])
        )
          M[r][c] = "~";
        if ((r == 1 || r == h - 2) && M[r][c] == "~") M[r][c] = ".";
      }
    [
      [-3, "3", "4"],
      [3, "P", "P"],
    ].forEach(([d, a, b]) => {
      const r = Math.round(cy + d);
      let c = Math.round(cx);
      while (c > 1 && wet(M[r][c])) c--;
      mir(c, r, a, b);
    });
    [-0.22, 0.22].forEach((d) => {
      const c = Math.round(cx - w * 0.09),
        r = Math.round(cy + h * d);
      N(c, r).forEach(([x, y]) => mir(x, y, "~"));
      mir(c, r, "O");
    });
    return M.map((row, r) =>
      row
        .map((v, c) => (v == "~" && N(c, r).every(([x, y]) => wet(M[y][x])) ? "d" : v))
        .join(""),
    );
  }

  // ---- Hilfen auf Karten ----
  const wet = (t) => WETS.includes(t);
  const tl = (M, c, r) => (c >= 0 && r >= 0 && c < M.w && r < M.h ? M.T[r * M.w + c] : undefined);
  const nbT = (M, c, r) => Hex.nb(M.w, M.h, c, r).map(([x, y]) => tl(M, x, y));
  const mirror = (M, t) => tl(M, M.w - 1 - t.c, M.h - 1 - t.r);
  /** Landverbindung? l = Pegel, bei dem geprüft wird. */
  const linked = (M, a, b, l = 1) =>
    !!Hex.path(M.w, M.h, a.r * M.w + a.c, b.r * M.w + b.c, (i, j) => {
      const e = Rules.effT(M.T[j], l);
      return "~dO".includes(e) ? 99 : 1;
    });

  /** Textzeilen -> Karte. Zeichen wie in TR, dazu 1/2 Fabrik, 3/4 Hafen (Spieler 1/2) und "=" für Watt. */
  function parse(o) {
    const h = o.rows.length,
      w = o.rows[0].length,
      M = { n: o.n, biome: o.biome || "temperate", w, h, T: [], U: [], seed: o.seed || 1 };
    o.rows.forEach((row, r) => {
      if (row.length != w) throw new Error(`Karte ${o.n}: Zeile ${r} hat ${row.length} statt ${w} Felder`);
      [...row].forEach((ch, c) => {
        const p = "13".includes(ch) ? 1 : "24".includes(ch) ? 2 : 0,
          t = "12".includes(ch) ? "F" : "34".includes(ch) ? "P" : ch == "=" ? "~" : ch;
        if (!TR[t]) throw new Error(`Karte ${o.n}: unbekanntes Zeichen "${ch}" bei ${c},${r}`);
        M.T.push({ c, r, t, o: p, fl: ch == "=" ? 1 : 0, rd: 0 });
      });
    });
    // Besitzer: own: { 1: ["c,r", …], 2: […] }
    for (const p in o.own || {})
      for (const s of o.own[p]) {
        const [c, r] = s.split(",").map(Number),
          t = tl(M, c, r);
        if (!t || !PROP.includes(t.t)) throw new Error(`Karte ${o.n}: ${s} ist kein Gebäude`);
        t.o = +p;
      }
    // Besondere Bauten: look: { "c,r": Name aus LOOK }
    for (const s in o.look || {}) tl(M, ...s.split(",").map(Number)).look = o.look[s];
    // Straßen: roads: [["c,r", "c,r", …], …] verbindet die Punkte nacheinander
    for (const l of o.roads || [])
      for (let i = 1; i < l.length; i++) {
        const [a, b] = [l[i - 1], l[i]].map((s) => s.split(",").map(Number));
        road(M, tl(M, ...a), tl(M, ...b));
      }
    if (o.flats !== false) flats(M);
    for (const u of o.units || []) M.U.push({ ...u });
    return M;
  }
  /** Flaches Wasser am Ufer fällt bei Ebbe trocken – außer der Fahrrinne vor Häfen. */
  function flats(M) {
    for (const t of M.T)
      if (t.t == "~" && !t.fl) {
        const n = nbT(M, t.c, t.r);
        if (n.some((x) => !wet(x.t)) && !n.some((x) => x.t == "P")) t.fl = 1;
      }
    for (const t of M.T) if (t.fl && nbT(M, t.c, t.r).some((x) => x.t == "P")) t.fl = 0;
  }
  /** Straße auf dem billigsten Landweg; vorhandene Straßen werden mitbenutzt. */
  function road(M, a, b) {
    const W = { ".": 1, b: 1.6, f: 1.8, m: 4, c: 1, F: 1, A: 1, H: 1, L: 1, R: 1.4, P: 1 },
      p = Hex.path(M.w, M.h, a.r * M.w + a.c, b.r * M.w + b.c, (i, j, d) =>
        (M.T[i].rd >> d) & 1 ? 0.35 : (W[M.T[j].t] ?? 99),
      );
    if (!p) return false;
    for (let i = 1; i < p.length; i++) {
      const x = M.T[p[i - 1]],
        y = M.T[p[i]],
        d = Hex.dir(x.c, x.r, y.c, y.r);
      x.rd |= 1 << d;
      y.rd |= 1 << (d + 3) % 6;
    }
    return true;
  }
  /** Straßennetz: verbindet alle Gebäude an Land mit dem jeweils nächsten schon verbundenen. */
  function roads(M, max = 11) {
    const L = M.T.filter((t) => "FcAHPL".includes(t.t));
    if (!L.length) return;
    const net = [L.find((t) => t.t == "H") || L[0]],
      rest = L.filter((t) => t !== net[0]);
    while (rest.length) {
      let b = null,
        bd = 1e9;
      for (const t of rest)
        for (const n of net) {
          const d = dist(t, n);
          if (d < bd) {
            bd = d;
            b = [t, n];
          }
        }
      if (bd <= max) road(M, b[1], b[0]);
      rest.splice(rest.indexOf(b[0]), 1);
      net.push(b[0]);
    }
  }

  /** Stattet eine einfache Karte mit HQ, Flugplätzen, Radar, Ruinen, Stränden und Watt aus. */
  function furnish(M, o = {}) {
    const R = { rng: Hex.hash("furnish", M.n, M.seed) },
      special = (t) => !".fbm".includes(t.t),
      F = M.T.filter((t) => t.t == "F" && t.o == 1),
      base = F[0],
      far = (t) => dist(t, mirror(M, base)),
      free = (t) => (t.t == "." || t.t == "f") && !nbT(M, t.c, t.r).every((x) => wet(x.t)),
      both = (t, k, p1 = 0, p2 = 0) => {
        const m = mirror(M, t);
        t.t = m.t = k;
        t.o = p1;
        m.o = p2;
      },
      // bestes Feld nach Punktzahl; das gespiegelte Feld muss ebenfalls frei sein
      best = (f, ok = () => true) =>
        M.T.filter((t) => free(t) && free(mirror(M, t)) && t !== mirror(M, t) && ok(t))
          .map((t) => [f(t) + Hex.rnd(R) * 0.5, t])
          .sort((a, b) => b[0] - a[0])[0]?.[1],
      gap = (t, n) => !M.T.some((x) => special(x) && !wet(x.t) && dist(x, t) < n),
      seaside = (t) => nbT(M, t.c, t.r).some((x) => wet(x.t));
    let t;
    // Hauptquartier hinter der Front
    t = best(
      (t) => far(t) - Math.abs(dist(t, base) - 2) * 2,
      (t) => dist(t, base) >= 2 && dist(t, base) <= 4 && !seaside(t),
    );
    if (t) both(t, "H", 1, 2);
    // Eigener Flugplatz, dazu ein neutrales Paar
    t = best(
      (t) => -Math.abs(dist(t, base) - 3) - (gap(t, 2) ? 0 : 2),
      (t) => dist(t, base) >= 2 && dist(t, base) <= 5,
    );
    if (t) both(t, "A", 1, 2);
    if (o.air !== 0) {
      t = best((t) => -Math.abs(t.c - M.w * 0.3) - Math.abs(t.r - M.h * 0.5) * 0.3, (t) => gap(t, 3) && t.c < M.w * 0.42);
      if (t) both(t, "A");
    }
    // Radar an der Küste nahe der Mitte
    t = best((t) => t.c - Math.abs(t.r - M.h * 0.3) * 0.2, (t) => seaside(t) && gap(t, 2) && t.c < M.w * 0.5);
    if (t) both(t, "L");
    // Ruinen: wer sie zuerst durchsucht, erlebt eine Überraschung
    for (let i = 0; i < (o.ruins ?? 2); i++) {
      t = best((t) => Hex.rnd(R) * 8, (t) => gap(t, 3) && t.c > M.w * 0.12 && t.c < M.w * 0.46);
      if (t) both(t, "R");
    }
    if (o.causeway !== 0) causeway(M, R);
    // Strände: bei Flut überspült, aber nie die einzige Landverbindung
    const a = F[0],
      b = mirror(M, a),
      wasLinked = linked(M, a, b);
    for (const t of M.T)
      if (t.t == "." && seaside(t) && !t.rd && Hex.rnd(R) < (o.beach ?? 0.6)) {
        const m = mirror(M, t);
        t.t = "b";
        if (m.t == "." && seaside(m)) m.t = "b";
        if (wasLinked && !linked(M, a, b)) {
          t.t = ".";
          if (m.t == "b") m.t = ".";
        }
      }
    flats(M);
    roads(M);
    // Straßen über Strand bleiben trocken
    for (const t of M.T) if (t.t == "b" && t.rd) t.t = ".";
    return M;
  }
  /** Sandbank quer durch das Binnenmeer: Bei Ebbe öffnet sich der kürzeste Weg zum Gegner. */
  function causeway(M, R) {
    const cx = (M.w - 1) / 2,
      cy = (M.h - 1) / 2,
      mid = tl(M, Math.round(cx), Math.round(cy)),
      off = Math.round((Hex.rnd(R) - 0.5) * 4);
    if (!mid || !wet(mid.t) || mid.t == "O") return;
    const row = Math.max(2, Math.min(M.h - 3, Math.round(cy + off)));
    let s = Math.round(cx);
    while (s > 0 && wet(tl(M, s, row).t)) s--;
    // Insel in der Mitte: trockener Rastplatz mit Stadt
    const isle = [mid, mirror(M, mid)];
    isle.forEach((t) => {
      nbT(M, t.c, t.r).forEach((n) => {
        if (n.t == "d") n.t = "~";
      });
    });
    isle.forEach((t) => (t.t = "."));
    mid.t = "c";
    if (mirror(M, mid) !== mid) mirror(M, mid).t = "c";
    // Vom Ufer auf Höhe der Mitte zur Insel; O (Bohrinseln) und Häfen bleiben ausgespart
    const goal = mid.r * M.w + mid.c,
      W = (j) => {
        const t = M.T[j];
        if (t.t == "O" || t.t == "P") return 99;
        return wet(t.t) ? 1 + Math.abs(t.r - (cy + off)) * 0.25 : 1.4;
      };
    const p = Hex.path(M.w, M.h, row * M.w + s, goal, (i, j) => W(j));
    if (!p) return;
    const lay = (t) => {
      if (wet(t.t) && t.t != "O") {
        t.t = "~";
        t.fl = 1;
      }
    };
    p.forEach((i) => {
      lay(M.T[i]);
      lay(mirror(M, M.T[i]));
    });
    // Bei ungerader Kartenhöhe passt die Spiegelung nicht auf jedes Feld: Lücke schließen
    const e = mirror(M, M.T[p[0]]),
      q = Hex.path(M.w, M.h, e.r * M.w + e.c, goal, (i, j) => (M.T[j].fl || !wet(M.T[j].t) ? 0.1 : W(j)));
    if (q) q.forEach((i) => lay(M.T[i]));
    // Ränder der Sandbank sind flach
    for (const t of M.T) if (t.fl) nbT(M, t.c, t.r).forEach((n) => n.t == "d" && Hex.rnd(R) < 0.35 && (n.t = "~"));
  }

  // ---- Startaufstellung ----
  /** Nächstes freies Feld zu c/r, auf dem k stehen kann. */
  const spot = (M, k, c, r, taken) => {
    const S = { W: M.w, H: M.h, G: M.T, U: [], rd: 1 };
    return M.T.filter(
      (t) => !taken.has(t.r * M.w + t.c) && !"OP".includes(t.t) && Rules.step(S, k, 0, t.r * M.w + t.c, 0, 0) < 50,
    ).sort((a, b) => dist(a, { c, r }) - dist(b, { c, r }))[0];
  };
  /** Setzt k für Spieler p möglichst nah an c/r auf die Karte. */
  function put(M, k, p, c, r, more = {}) {
    const S = { W: M.w, H: M.h, G: M.T, U: M.U, rd: 1 },
      taken = new Set(M.U.flatMap((u) => Rules.cells(S, u))),
      t = spot(M, k, c, r, taken);
    if (!t) return null;
    const u = { k, p, c: t.c, r: t.r, ...more };
    if (UN[k].big) {
      const n = Hex.nb(M.w, M.h, t.c, t.r).find(([x, y]) => {
        const i = y * M.w + x;
        return !taken.has(i) && Rules.step(S, k, i, i, 0, 0) < 50 && M.T[i].t != "P";
      });
      if (n) [u.c2, u.r2] = n;
    }
    M.U.push(u);
    return u;
  }
  /** Die klassische Streitmacht beider Seiten rund um das Binnenmeer. */
  function army(M, list = ARMY) {
    const cx = (M.w - 1) / 2,
      cy = (M.h - 1) >> 1;
    for (const t of M.T) if (t.t == "F" && t.o) M.U.push({ k: "T", p: t.o, c: t.c, r: t.r });
    list(M, cx, cy).forEach(([k, dx, r]) => {
      const c = Math.round(cx + dx);
      put(M, k, 1, c, r);
      put(M, k, 2, M.w - 1 - c, M.h - 1 - r);
    });
  }
  const ARMY = (M, cx, cy) => [
    ["K", -3, 1],
    ["T", -4, 1],
    ["Z", -5, 1],
    ["A", -6, 2],
    ["L", -3, M.h - 2],
    ["R", -4, M.h - 2],
    ["H", -7, 3],
    ["I", -9, cy],
    ["P", -2, cy - 1],
    ["D", -4, cy + 1],
    ["Q", -3, cy + 3],
    ["N", -5, cy - 3],
    ["Y", -5, cy],
    ["V", -6, cy + 2],
  ];

  // ---- Gleiche Bedingungen ----
  /** Gegenstück eines Felds bei halber Drehung der Karte. Die Spiegelung oben (mirror) verrutscht bei ungerader
      Höhe um eine halbe Spalte; hier stimmt sie genau. Nur am rechten Rand fehlt jeder zweiten Zeile ein Gegenstück. */
  const twin = (M, c, r) => tl(M, M.w - 1 - c - (M.h & r & 1), M.h - 1 - r);
  /** Dreht die Hälfte von Seite 1 auf die von Seite 2: Gelände, Watt, Besitz, Straßen und Aufstellung sind danach
      auf beiden Seiten gleich, alle Wege gleich lang. */
  function even(M) {
    const wide = (t) => t.c * 2 + (t.r & 1) - (M.w - 1), // links der Mitte < 0
      west = (t) => wide(t) < 0 || (wide(t) == 0 && t.r * 2 < M.h - 1),
      turn = (rd) => ((rd << 3) | (rd >> 3)) & 63;
    for (const t of M.T) {
      const q = twin(M, t.c, t.r);
      if (!q) Object.assign(t, { o: 0, rd: 0, t: PROP.includes(t.t) ? "." : t.t });
      else if (west(t)) Object.assign(q, { t: t.t, fl: t.fl, rd: turn(t.rd), o: t.o && 3 - t.o });
    }
    // An der Naht: Straßen verbinden oder enden lassen, Ufer neu bestimmen
    for (const t of M.T)
      for (let d = 0; d < 6; d++) {
        if (!((t.rd >> d) & 1)) continue;
        const [x, y] = Hex.DIR[t.r & 1][d],
          n = tl(M, t.c + x, t.r + y);
        if (n && !wet(n.t)) n.rd |= 1 << (d + 3) % 6;
        else t.rd &= ~(1 << d);
      }
    // Auch bei Flut bleibt ein Landweg: Wo nur Strand verbindet, wird er zu festem Boden
    const at = (p) => M.T.findIndex((t) => t.t == "H" && t.o == p);
    if (!linked(M, M.T[at(1)], M.T[at(2)])) {
      const l = Hex.path(M.w, M.h, at(1), at(2), (i, j) => (wet(M.T[j].t) ? 99 : M.T[j].t == "b" ? 5 : 1)) || [];
      for (const i of l) for (const t of [M.T[i], twin(M, M.T[i].c, M.T[i].r)]) if (t && t.t == "b") t.t = ".";
    }
    flats(M);
    M.U = M.U.filter((u) => u.p == 1);
    for (const u of [...M.U]) {
      const t = twin(M, u.c, u.r),
        q = { ...u, p: 2, c: t.c, r: t.r };
      if (u.c2 != null) ({ c: q.c2, r: q.r2 } = twin(M, u.c2, u.r2));
      M.U.push(q);
    }
    return M;
  }
  /** Feinausgleich: eine Einheit mehr für Seite p, ohne Angabe eine Infanterie; c, r zählen vom Hauptquartier aus,
      aus Sicht von Spieler 1. */
  function plus(M, [p, c, r, k = "T"]) {
    const t = M.T.find((t) => t.t == "H" && t.o == p),
      z = p == 1 ? 1 : -1;
    put(M, k, p, t.c + c * z, t.r + r * z);
  }

  // ---- Die fünf klassischen Karten ----
  // plus: Wer zuerst zieht, ist auf manchen Karten im Vor-, auf anderen im Nachteil. Gemessen mit tests/balance.mjs
  const LV = [
    {
      n: "Green Valley",
      d: "Rolling farmland around a cold inland sea. Everybody’s first war, and some people’s last.",
      g: { w: 28, h: 17, sd: 48271, wl: 2.5, ml: 3.1, fl: 1.4, nf: 2, ce: 1, nc: 5 },
    },
    {
      n: "Twin Lakes",
      d: "Two flooded valleys and long, exposed shores.",
      g: { w: 30, h: 17, sd: 91763, wl: 1.5, ml: 3.2, fl: 1.5, nf: 2, ce: 0, nc: 6 },
      plus: [1, 1, 0],
    },
    {
      n: "Highland Pass",
      d: "Mountains funnel every advance. Whoever holds the pass holds the map.",
      g: { w: 28, h: 19, sd: 337741, wl: 2.8, ml: 1.9, fl: 1.8, nf: 3, ce: 0, nc: 6 },
      plus: [1, 1, 0],
    },
    {
      n: "Marshlands",
      d: "Dense woods, wet feet, short sightlines.",
      g: { w: 32, h: 17, sd: 561023, wl: 1.7, ml: 3.3, fl: 0.5, nf: 2, ce: 1, nc: 7 },
    },
    {
      n: "Grand Continent",
      d: "The largest theatre: three fronts and a fleet for each of them.",
      g: { w: 34, h: 19, sd: 777011, wl: 2.2, ml: 2.6, fl: 1.1, nf: 3, ce: 0, nc: 9 },
      plus: [1, 13, 5, "N"], // Seite 1 muss ihre Flotte vor der ersten Ebbe als Erste aufs offene Wasser schicken
    },
  ];
  const done = {};
  function classic(i) {
    if (!done[i]) {
      const l = LV[i],
        M = parse({ n: l.n, biome: "temperate", rows: navy(gen(l.g)), flats: false, seed: l.g.sd });
      furnish(M);
      army(M);
      even(M);
      if (l.plus) plus(M, l.plus);
      done[i] = JSON.stringify(M);
    }
    return JSON.parse(done[i]);
  }

  /** Prüft eine Karte und liefert eine Liste von Mängeln (leer = gut). Für Tests und den Generator. */
  function check(M) {
    const e = [],
      n = (t, p) => M.T.filter((x) => x.t == t && x.o == p).length;
    if (M.T.length != M.w * M.h) e.push("Feldzahl");
    for (const p of [1, 2]) {
      if (n("H", p) != 1) e.push(`Spieler ${p}: ${n("H", p)} HQ`);
      if (!n("F", p)) e.push(`Spieler ${p}: keine Fabrik`);
    }
    const a = M.T.find((t) => t.t == "H" && t.o == 1),
      b = M.T.find((t) => t.t == "H" && t.o == 2);
    if (a && b && !linked(M, a, b, -1)) e.push("Basen auch bei Ebbe nicht verbunden");
    const S = { W: M.w, H: M.h, G: M.T, U: M.U, rd: 1 },
      seen = new Set();
    for (const u of M.U) {
      if (!UN[u.k]) e.push("unbekannte Einheit " + u.k);
      if (u.in != null) continue;
      for (const i of Rules.cells(S, u)) {
        if (seen.has(i)) e.push(`doppelt belegt: ${i % M.w},${(i / M.w) | 0}`);
        seen.add(i);
        if (UN[u.k].mc != "none" && Rules.step(S, u.k, i, i, 0, 0) > 50)
          e.push(`${u.k} steht falsch auf ${M.T[i].t} (${i % M.w},${(i / M.w) | 0})`);
      }
    }
    for (const t of M.T)
      for (let d = 0; d < 6; d++)
        if ((t.rd >> d) & 1) {
          const [x, y] = Hex.DIR[t.r & 1][d],
            o = tl(M, t.c + x, t.r + y);
          if (!o || !((o.rd >> (d + 3) % 6) & 1)) e.push(`Straße endet im Nichts: ${t.c},${t.r}`);
        }
    return e;
  }
  /** Karte als Text, zum Nachsehen in der Konsole. units: Einheiten statt Gelände zeigen. */
  const show = (M, units) =>
    M.T.reduce((s, t) => {
      const u = units && M.U.find((u) => u.c == t.c && u.r == t.r);
      return (
        s +
        (t.c ? "" : (t.r ? "\n" : "") + (t.r & 1 ? " " : "")) +
        (u ? u.k : t.fl ? "=" : t.t) +
        (t.rd ? "-" : " ")
      );
    }, "");
  return { LV, classic, parse, furnish, flats, road, roads, causeway, put, army, check, show, linked, mirror, gen, navy };
})();
