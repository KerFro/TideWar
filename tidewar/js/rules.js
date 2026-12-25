function reach(
  u,
  s = UN[u.k].big && u.c2 != null
    ? [
        [u.c, u.r],
        [u.c2, u.r2],
      ]
    : [[u.c, u.r]],
  lim = UN[u.k].mv,
  ig = 0,
) {
  const fl = UN[u.k].fly,
    D = {},
    P = {},
    k = (c, r) => c + "," + r,
    q = [],
    zc = (x, y) =>
      nb(x, y).filter(([a, b]) => {
        const e = ub(a, b, u.p);
        return e && e.p != u.p && !UN[e.k].fly;
      }).length;
  if (!ig && !fl && zc(u.c, u.r) > 1) lim = Math.min(lim, 1);
  s.forEach(([c, r]) => {
    D[k(c, r)] = 0;
    q.push([c, r]);
  });
  while (q.length) {
    q.sort((a, b) => D[k(...a)] - D[k(...b)]);
    const [c, r] = q.shift();
    for (const [x, y] of nb(c, r)) {
      let w = cst(u, tl(x, y));
      const o = ub(x, y, u.p);
      if (w > 50) {
        if (u.k == "B" && tl(c, r).t != "~" && !o) w = 1;
        else if (o && o.p == u.p && o.k == "B" && u.k != "B" && !UN[u.k].sea) w = 1;
      }
      if (w > 50) continue;
      let ov = 0;
      if (!ig && o && o.p != u.p) {
        if (fl && !UN[o.k].fly) ov = 1;
        else continue;
      }
      let d = D[k(c, r)] + w;
      if (ov) d += (lim - d) / 2;
      else if (!ig && !fl && zc(x, y)) d = Math.max(d, lim);
      if (u.k == "B" && tl(x, y).t == "~") d = Math.max(d, lim);
      if (d <= lim && !(d >= D[k(x, y)])) {
        D[k(x, y)] = d;
        P[k(x, y)] = [c, r];
        q.push([x, y]);
      }
    }
  }
  return { D, P };
}
function det(s, side) {
  return U.some((e) => e.p == side && e.hp > 0 && UN[e.k].det && dist(e, s) <= UN[e.k].det);
}
function hid(u, v = NET ? NET.me : mode ? 1 : stg == "res" ? 3 - u.p : p) {
  return UN[u.k].cl == "u" && u.p != v && !det(u, v);
}
function ub(c, r, side) {
  const o = ua(c, r);
  return o && hid(o, side) ? undefined : o;
}
function taken(l, x, y, u) {
  return l.some((q) => {
    if (q.t != "m" || q.u === u) return 0;
    const s =
      q.path[q.path.length - 2] ||
      (nb(q.u.c, q.u.r).some(([a, b]) => a == q.x && b == q.y) ? [q.u.c, q.u.r] : [q.u.c2, q.u.r2]);
    return (q.x == x && q.y == y) || (UN[q.u.k].big && s[0] == x && s[1] == y);
  });
}
function heal(u, t) {
  const v = UN[u.k],
    ok = (z) => !z.o || z.o == u.p,
    by = (k) => U.some((e) => e !== u && e.p == u.p && e.k == k && dist(e, u) == 1);
  let b = !u.act && (t.t == "F" || t.t == "c") && t.o == u.p ? 1 : 0;
  if (
    (!v.fly && !v.sea && by("E")) ||
    (v.fly && (by("V") || (t.t == "O" && ok(t)))) ||
    (v.sea && ((t.t == "P" && t.o == u.p) || G.some((z) => z.t == "O" && ok(z) && dist(u, z) == 1)))
  )
    b = 2;
  b = Math.min(b, 10 - u.hp);
  if (b > 0) {
    u.hp += b;
    hid(u) || txt(...ctr(u.c, u.r), "+" + b, "#7cfc9a");
  }
}
function chk() {
  for (const q of [1, 2])
    if (!U.some((u) => u.p == q && u.hp > 0) && (!G.some((t) => t.t == "F" && t.o == q) || fund[q] < 100)) {
      win(3 - q);
      return 1;
    }
  return 0;
}
async function resolve() {
  const id = gid,
    ap = 3 - mp;
  busy = 1;
  stg = "res";
  sel = null;
  skipAll = 0;
  skip1 = 0;
  if (mode) aiPlan();
  $("sk").style.display = "flex";
  const v = [Z, vx, vy];
  Z = 1;
  lay();
  const snap = new Map(U.map((u) => [u, { ...u, seen: det(u, 3 - u.p) }]));
  for (const q of ord[ap].filter((q) => q.t == "a")) {
    if (over || id != gid) return;
    await fight(q.u, q.e, snap);
  }
  if (id != gid) return;
  chk();
  if (over || id != gid) return;
  await Promise.all(ord[mp].filter((q) => q.t == "m" && q.u.hp > 0).map((q) => walk(q.u, q.path)));
  $("sk").style.display = "none";
  if (over || id != gid) return;
  ord[mp]
    .filter((q) => q.t == "b")
    .forEach((q) => {
      if (!ua(q.c, q.r) && tl(q.c, q.r).o == mp) {
        U.push(spawn(q.k, mp, q.c, q.r));
        sfx("c");
      } else fund[mp] += UN[q.k].c;
    });
  await sl(300);
  if (chk() || id != gid) return;
  U.forEach((u) => {
    const t = tl(u.c, u.r);
    heal(u, t);
    u.act = 0;
    u.m = u.a = 0;
  });
  [Z, vx, vy] = v;
  lay();
  mp = 3 - mp;
  fund[mp] += inc(mp);
  ord = { 1: [], 2: [] };
  rd++;
  p = NET ? NET.me : 1;
  rl = p == mp ? "M" : "A";
  stg = "plan";
  busy = 0;
  info();
  if (mode || NET) banner("Round " + rd + ": you plan " + roleTxt());
  else hand("Round " + rd + " – Player 1: plan your " + roleTxt());
}
async function fight(a, d, snap) {
  const A0 = snap.get(a),
    D0 = snap.get(d);
  if (!A0 || !D0) return;
  const ds = dist(a, d);
  if (!can(A0, D0, ds)) return;
  a.act = 1;
  const n = dm(A0, D0),
    h0 = d.hp,
    d1 = Math.max(0, h0 - n),
    a0 = A0.hp;
  let q = 0,
    a1 = a0;
  if (can(D0, A0, ds)) {
    q = dm(D0, A0);
    a1 = Math.max(0, a0 - q);
  }
  if (!skipAll) {
    FX.push(duelFx(A0, D0, n, q, h0, d1, a0, a1));
    await wt(2400);
    FX = FX.filter((f) => !f.duel);
  }
  d.hp = Math.max(0, d.hp - n);
  a.hp = Math.max(0, a.hp - q);
  gain(a, h0, n);
  if (q && d.hp > 0) gain(d, a0, q);
  const A = ctr(a.c, a.r),
    D = ctr(d.c, d.r);
  txt(D[0], D[1], "-" + n, "#fff");
  if (q) txt(A[0], A[1], "-" + q, "#ffab91");
  if (d.hp <= 0 && h0) {
    bom(D[0], D[1]);
    sfx("b");
  }
  if (a.hp <= 0) {
    bom(A[0], A[1]);
    sfx("b");
  }
  U = U.filter((u) => u.hp > 0);
  await sl(skipAll ? 150 : 350);
}
async function walk(u, path) {
  const i = path.findIndex(([c, r], n) => {
    const b = ua(c, r);
    return b && b.p != u.p && (!UN[u.k].fly || n == path.length - 1);
  });
  if (i >= 0) {
    let n = i;
    while (n && ua(...path[n - 1])) n--;
    txt(...ctr(...path[i]), "Contact!", "#ff8a80");
    path = path.slice(0, n);
  }
  if (!path.length) return;
  if (u.c2 != null && !nb(u.c, u.r).some(([x, y]) => x == path[0][0] && y == path[0][1]))
    [u.c, u.r, u.c2, u.r2] = [u.c2, u.r2, u.c, u.r];
  u.act = 1;
  for (const [c, r] of path) {
    const [a, b] = ctr(u.c, u.r),
      [n1, n2] = ctr(c, r);
    u.f = n1 > a ? 1 : n1 < a ? -1 : u.f;
    if (UN[u.k].big) {
      u.c2 = u.c;
      u.r2 = u.r;
    }
    u.c = c;
    u.r = r;
    u.ox = a - n1;
    u.oy = b - n2;
    sfx("m");
    await tw(u, skipAll ? 25 : 170);
  }
  const t = tl(u.c, u.r);
  if (u.k == "N")
    G.forEach((z) => {
      if ("PO".includes(z.t) && z.o != u.p && dist(u, z) <= 1) {
        z.o = u.p;
        sfx("c");
        txt(...ctr(z.c, z.r), "Captured!", "#ffd54f");
        info();
      }
    });
  if (UN[u.k].cap && (t.t == "c" || t.t == "F") && t.o != u.p) {
    t.o = u.p;
    sfx("c");
    const [X, Y] = ctr(u.c, u.r);
    txt(X, Y - SZ * 0.6, "Captured!", "#ffd54f");
    info();
    chk();
  }
}
