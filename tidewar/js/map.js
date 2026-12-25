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
    row.map((v, c) => (v == "~" && N(c, r).every(([x, y]) => wet(M[y][x])) ? "d" : v)).join(""),
  );
}
function spawn(k, o, c, r) {
  if (k == "Q") {
    const t = G.filter((t) => t.t == "d" && !ua(t.c, t.r)).sort(
      (a, b) => dist(a, { c, r }) - dist(b, { c, r }),
    )[0];
    if (t) {
      c = t.c;
      r = t.r;
    }
  }
  const u = mk(k, o, c, r);
  if (UN[k].big) {
    const s = nb(c, r).find(([x, y]) => "~d".includes(tl(x, y).t) && !ua(x, y));
    if (s) [u.c2, u.r2] = s;
  }
  return u;
}
function army() {
  const cx = (W - 1) / 2,
    cy = (H - 1) >> 1;
  [
    ["K", -3, 1],
    ["T", -4, 1],
    ["Z", -5, 1],
    ["A", -6, 2],
    ["L", -3, H - 2],
    ["R", -4, H - 2],
    ["H", -7, 3],
    ["I", -9, cy],
    ["P", -2, cy - 1],
    ["D", -4, cy + 1],
    ["Q", -3, cy + 3],
    ["N", -5, cy - 3],
    ["Y", -5, cy],
    ["V", -6, cy + 2],
  ].forEach(([k, dx, r]) => {
    const c = Math.round(cx + dx);
    for (const o of [1, 2]) {
      const g0 = o == 1 ? { c, r } : { c: W - 1 - c, r: H - 1 - r },
        u = mk(k, o, 0, 0),
        t = G.filter((t) => !ua(t.c, t.r) && cst(u, t) < 50 && !"OP".includes(t.t)).sort(
          (a, b) => dist(a, g0) - dist(b, g0),
        )[0];
      if (t) U.push(spawn(k, o, t.c, t.r));
    }
  });
}
