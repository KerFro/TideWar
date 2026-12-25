function aiPlan() {
  const O = (ord[2] = []),
    en = U.filter((e) => e.p == 1 && e.hp > 0 && !hid(e, 2)),
    mine = U.filter((u) => u.p == 2 && u.hp > 0),
    est = new Map();
  if (mp != 2) {
    mine.forEach((u) => {
      let b = null,
        bs = -1e9;
      for (const e of en) {
        const ds = dist(u, e);
        if (!can(u, e, ds)) continue;
        const h = est.has(e) ? est.get(e) : e.hp;
        if (h <= 0) continue;
        const n = dm(u, e),
          k = h - n,
          cn = can(e, u, ds) ? dm(e, u) : 0,
          s =
            (n * UN[e.k].c) / 100 +
            (k <= 0 ? 6 : 0) -
            (cn * UN[u.k].c) / 160 +
            (G.filter((t) => t.t == "F" && t.o == 2).some((t, i, a) => a.length == 1 && dist(e, t) <= 4)
              ? 5
              : 0);
        if (s > bs) {
          bs = s;
          b = [e, n, h];
        }
      }
      if (b) {
        O.push({ t: "a", u, e: b[0] });
        est.set(b[0], b[2] - b[1]);
      }
    });
    return;
  }
  const own = G.filter((t) => t.o == 2 && (t.t == "F" || t.t == "c")),
    thr = en.filter((e) => own.some((t) => dist(e, t) <= 4)),
    free = G.filter((t) => (t.t == "c" || t.t == "F") && t.o != 2),
    isF = (t) => t.t == "F" && t.o == 2;
  const fs = G.filter(isF),
    last = fs.length == 1 ? fs[0] : null,
    near = last ? en.filter((e) => dist(e, last) <= 6) : [],
    ring = last
      ? nb(last.c, last.r)
          .map(([c, r]) => tl(c, r))
          .filter((t) => t.t != "~")
      : [],
    guards = last
      ? mine
          .filter((u) => !UN[u.k].cap && !UN[u.k].sea && u.k != "B")
          .sort((a, b) => dist(a, last) - dist(b, last))
          .slice(0, 6)
      : [],
    facs = G.filter((t) => t.t == "F" && t.o != 2);
  [...mine]
    .sort((a, b) => isF(tl(b.c, b.r)) - isF(tl(a.c, a.r)))
    .forEach((u) => {
      const R = reach(u),
        onF = isF(tl(u.c, u.r)) && u.hp > 3 && !(last && fund[2] < 100),
        sp = Object.keys(R.D)
          .map((s) => s.split(",").map(Number))
          .filter(([c, r]) => {
            const o = ub(c, r, 2);
            return (
              (!o || (o.p == 2 && O.some((q) => q.t == "m" && q.u === o))) &&
              !taken(O, c, r, u) &&
              !(isF(tl(c, r)) && u.hp > 3 && !(last && fund[2] < 100))
            );
          });
      let gl =
        u.hp <= 3
          ? own.filter((t) => {
              const o = ua(t.c, t.r);
              return !o || o === u;
            })
          : UN[u.k].cap && free.length
            ? free
            : thr.length
              ? thr
              : en;
      if (!gl.length) gl = en;
      if (last && u.hp > 3) {
        if (near.length && !guards.slice(0, 3).includes(u) && (!UN[u.k].cap || dist(u, last) <= 4)) gl = near;
        else if (UN[u.k].cap && facs.length) gl = facs;
        else if (guards.includes(u)) gl = fund[2] < 100 || !ring.length ? [last] : ring;
      }
      if (u.k == "N") {
        const z = G.filter((t) => "PO".includes(t.t) && t.o != 2);
        if (z.length) gl = z;
      }
      const hit = gl.filter((z) => !z.k || AT(u.k, z.k) > 0);
      if (!UN[u.k].cap && u.hp > 3 && hit.length) gl = hit;
      const fd = reach(
        u,
        gl.map((z) => [z.c, z.r]),
        999,
        1,
      ).D;
      let bd = onF ? 1e9 : (fd[u.c + "," + u.r] ?? 999),
        bp = null;
      for (const [c, r] of sp) {
        const d = (fd[c + "," + r] ?? 999) - TR[tl(c, r).t][1] * 0.05;
        if (d < bd) {
          bd = d;
          bp = [c, r];
        }
      }
      if (bp) {
        const path = [];
        let k = bp[0] + "," + bp[1];
        while (R.P[k]) {
          path.unshift(k.split(",").map(Number));
          k = R.P[k].join(",");
        }
        O.push({ t: "m", u, x: bp[0], y: bp[1], path });
      }
    });
  const ks0 = Object.keys(UN).filter(
    (k) => k != "B" && k != "E" && ((k != "S" && k != "I") || en.some((e) => UN[e.k].fly)),
  );
  G.filter((t) => t.o == 2 && "FP".includes(t.t)).forEach((t) => {
    const o = ua(t.c, t.r);
    if (o && !O.some((x) => x.t == "m" && x.u === o)) return;
    const ks = ks0.filter((k) => fund[2] >= UN[k].c && UN[k].sea == (t.t == "P"));
    if (!ks.length) return;
    const tn = mine.filter((u) => u.k == "T").length + O.filter((x) => x.t == "b" && x.k == "T").length,
      sc = (k) =>
        en.reduce((s, e) => s + ((AT(k, e.k) - 0.5 * AT(e.k, k)) * e.hp) / 80, 0) +
        Math.random() * 0.6 +
        (UN[k].c / 400) * (1 + fund[2] / 500),
      k =
        !near.length && free.length && tn < Math.min(6, free.length) && ks.includes("T")
          ? "T"
          : ks.sort((a, b) => sc(b) - sc(a))[0];
    fund[2] -= UN[k].c;
    O.push({ t: "b", k, c: t.c, r: t.r });
  });
}
