function gain(u, h, n) {
  const o = u.x || 0;
  u.x = Math.min(25, o + (n >= h ? h + 1 : n));
  if (st(u) > ((o / 5) | 0)) {
    const [X, Y] = ctr(u.c, u.r);
    txt(X, Y - SZ * 0.7, "★ Rank up!", "#ffd54f");
    sfx("c");
  }
}
function timp(t, v) {
  const o = ac.createOscillator(),
    a = ac.createGain();
  o.frequency.setValueAtTime(120, t);
  o.frequency.exponentialRampToValueAtTime(48, t + 0.25);
  a.gain.setValueAtTime(v, t);
  a.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
  o.connect(a);
  a.connect(out);
  o.start(t);
  o.stop(t + 0.7);
  noise(t, 0.08, v * 0.25);
}
function tw(u, ms) {
  return new Promise((res) => {
    const a = performance.now(),
      x = u.ox,
      y = u.oy;
    (function f() {
      const k = Math.min(1, (performance.now() - a) / ms);
      u.ox = x * (1 - k);
      u.oy = y * (1 - k);
      k < 1 ? requestAnimationFrame(f) : res();
    })();
  });
}
function stars(u, x, y) {
  const n = Math.ceil((u.x || 0) / 5),
    R = SZ * 0.09,
    w = R * 2.3;
  for (let i = 0; i < n; i++) {
    const cx = x + (i - (n - 1) / 2) * w,
      cy = y + SZ * 0.68,
      e = Math.min(5, u.x - 5 * i),
      P = (j) => [cx + Math.cos(-1.5708 + j * 1.2566) * R, cy + Math.sin(-1.5708 + j * 1.2566) * R],
      Q = (j) => [
        cx + Math.cos(-1.5708 + j * 1.2566 + 0.6283) * R * 0.45,
        cy + Math.sin(-1.5708 + j * 1.2566 + 0.6283) * R * 0.45,
      ];
    g.lineWidth = 1;
    g.strokeStyle = "#000a";
    for (let j = 0; j < 5; j++) {
      g.beginPath();
      g.moveTo(...Q((j + 4) % 5));
      g.lineTo(...P(j));
      g.lineTo(...Q(j));
      g.closePath();
      g.fillStyle = j < e ? "#ffd54f" : "#0005";
      g.fill();
      g.stroke();
    }
    if (e >= 5) {
      g.beginPath();
      for (let j = 0; j < 5; j++) g.lineTo(...Q(j));
      g.closePath();
      g.fillStyle = "#ffd54f";
      g.fill();
    }
  }
}
function rs() {
  const b = cv.parentNode,
    d = devicePixelRatio || 1,
    w = b.clientWidth,
    h = b.clientHeight;
  cv.width = w * d;
  cv.height = h * d;
  g.setTransform(d, 0, 0, d, 0, 0);
  if (G) lay();
}
function lay() {
  const w = cv.clientWidth,
    h = cv.clientHeight,
    k = fit(),
    cl = (v, m, half) => (m <= 2 * half ? m / 2 : Math.max(half - 0.5, Math.min(m - half + 0.5, v)));
  Z = Math.max(1, Math.min(Math.max(1, 60 / k), Z));
  SZ = k * Z;
  vx = cl(vx, (W + 0.5) * 1.732, w / 2 / SZ);
  vy = cl(vy, (H - 1) * 1.5 + 2, h / 2 / SZ);
  OX = w / 2 - vx * SZ + SZ * 0.866;
  OY = h / 2 - vy * SZ + SZ;
}
function goTo(c, r) {
  vx = 1.732 * (c + (r & 1 ? 0.5 : 0)) + 0.866;
  vy = 1.5 * r + 1;
  lay();
}
function zoom(f, x, y) {
  const dx = x - cv.clientWidth / 2,
    dy = y - cv.clientHeight / 2,
    mx = vx + dx / SZ,
    my = vy + dy / SZ;
  Z *= f;
  lay();
  vx = mx - dx / SZ;
  vy = my - dy / SZ;
  lay();
}
function pan(dx, dy) {
  vx -= dx / SZ;
  vy -= dy / SZ;
  lay();
}
function dist(a, b) {
  const P = (u) => (u.c2 != null ? [u, { c: u.c2, r: u.r2 }] : [u]);
  return Math.min(...P(a).flatMap((x) => P(b).map((y) => dist0(x, y))));
}
function start(i, m) {
  gid++;
  cur = null;
  lv = i;
  mode = m;
  W = LV[i].m[0].length;
  H = LV[i].m.length;
  G = [];
  U = [];
  fund = [0, 500, 500];
  p = 1;
  rl = "M";
  mp = 1;
  stg = "plan";
  ord = { 1: [], 2: [] };
  skip1 = skipAll = 0;
  rd = 1;
  over = 0;
  sel = null;
  busy = 0;
  FX = [];
  LV[i].m.forEach((row, r) =>
    [...row].forEach((ch, c) => {
      const o = "13".includes(ch) ? 1 : "24".includes(ch) ? 2 : 0;
      G.push({ c, r, t: "12".includes(ch) ? "F" : "34".includes(ch) ? "P" : ch, o });
      if ("12".includes(ch)) U.push(mk("T", o, c, r));
    }),
  );
  army();
  rs();
  Z = Math.max(1, 22 / fit());
  home();
  info();
  banner("Round 1: Player 1 plans MOVES");
}
function win(w) {
  over = 1;
  try {
    localStorage.removeItem(KEY);
  } catch (x) {}
  sel = null;
  sfx("c");
  const o = $("ov");
  o.className = "on";
  o.innerHTML = `<div class=pn><h2>${NET ? (w == NET.me ? "You win!" : "You lose") : mode && w == 2 ? "The AI wins" : mode ? "You win!" : "Player " + w + " wins!"}</h2><button id=again>Menu</button></div>`;
  o.onclick = (e) => {
    if (e.target.id == "again") menu();
  };
}
function menu() {
  const o = $("ov");
  o.className = "on";
  o.innerHTML =
    `<div class=pn><h2>TIDEWAR</h2>${!G && load() ? `<button id=co class=sel>Continue: ${LV[load().lv].n} · Round ${load().rd}</button>` : ""}<p>An original hex tactics game. Each round one player plans MOVES while the other plans ATTACKS. Attacks are resolved first (skippable), then the surviving units move. Roles swap every round. Click a unit, then a highlighted tile to order a move, or a red target to order an attack. Click the unit again to cancel its order. Infantry units capture cities (+100) and factories (+60), paid only at the start of your move round; click an empty own factory to build units. Keys: Q E / A D / Z C move the cursor around the hex, Enter selects or gives an order, W cancels the order, B builds, Space finishes planning, N cycles units, Esc deselects, M toggles music. Drag to pan, pinch or use the mouse wheel to zoom, ⤢ shows the whole map. The game is saved automatically on this device.</p><div style="display:flex;gap:8px"><button id=m1 class="${md == 1 ? "sel" : ""}">vs AI</button><button id=m0 class="${md ? "" : "sel"}">2 players, one screen</button><button id=m2 class="${md == 2 ? "sel" : ""}">Online</button></div>${md == 2 ? "<button id=jn class=sel>Join hosted game</button><p>Or pick a map to host:</p>" : ""}` +
    LV.map((l, i) => `<button data-l=${i}>${i + 1}. ${l.n}</button>`).join("") +
    (G ? "<button id=cl>Close</button>" : "") +
    "</div>";
  o.onclick = (e) => {
    const b = e.target;
    if (b.id == "cl") {
      o.className = "";
      return;
    }
    if (b.id == "co") {
      au();
      o.className = "";
      resume(load());
      music();
      return;
    }
    if (b.id == "jn") {
      au();
      o.className = "";
      join();
      music();
      return;
    }
    if (/^m\d$/.test(b.id)) {
      md = +b.id[1];
      menu();
      return;
    }
    if (b.dataset.l != null) {
      au();
      o.className = "";
      if (md == 2) host(+b.dataset.l);
      else {
        NET = null;
        start(+b.dataset.l, md);
      }
      music();
    }
  };
}
function hand(msg) {
  const o = $("ov");
  o.className = "on";
  o.style.background = "var(--bg)";
  o.innerHTML =
    "<div class=pn><h3>" +
    msg +
    "</h3><p>Pass the device. The other player must not look.</p><button id=rdy>Ready</button></div>";
  o.onclick = (e) => {
    if (e.target.id == "rdy") {
      o.className = "";
      o.style.background = "";
      home();
    }
  };
}
function act(h) {
  if (busy || over || !G || stg != "plan" || (mode && p == 2)) return;
  const o = ub(h.c, h.r, p);
  if (sel && o && o.p != p && sel.tg.includes(o)) {
    setO({ t: "a", u: sel.u, e: o });
    sfx("s");
    sel = null;
    return;
  }
  if (sel && o === sel.u) {
    clrO(o);
    sel = null;
    return;
  }
  if (o && o.p == p && !(sel && sel.R && o !== sel.u && lvg(o) && sel.R.D[h.c + "," + h.r] !== undefined)) {
    sel = {
      u: o,
      R: rl == "M" ? reach(o) : null,
      tg: rl == "A" ? U.filter((e) => e.p != p && e.hp > 0 && can(o, e, dist(o, e))) : [],
    };
    return;
  }
  if (
    sel &&
    sel.R &&
    (!o || (o !== sel.u && lvg(o))) &&
    sel.R.D[h.c + "," + h.r] !== undefined &&
    !taken(ord[p], h.c, h.r, sel.u)
  ) {
    const path = [];
    let k = h.c + "," + h.r;
    while (sel.R.P[k]) {
      path.unshift(k.split(",").map(Number));
      k = sel.R.P[k].join(",");
    }
    const u0 = sel.u;
    setO({ t: "m", u: u0, x: h.c, y: h.r, path });
    sfx("m");
    sel = null;
    return;
  }
  if (!o && rl == "M" && "FP".includes(h.t) && h.o == p) {
    sel = null;
    bm(h);
    return;
  }
  if (o && o.p != p && h.t == "F" && h.o == p) {
    const [X, Y] = ctr(h.c, h.r);
    txt(X, Y - SZ * 0.8, "Blockaded!", "#ff8a80");
  }
  sel = null;
}
function tip(k) {
  const s = Object.keys(CLS)
      .filter((c, i) => UN[k].at[i] >= 7)
      .map((c) => CLS[c])
      .join(", "),
    w = Object.keys(UN)
      .filter((x) => AT(x, k) >= 7)
      .sort((a, b) => UN[a].c - UN[b].c)
      .slice(0, 3)
      .map((x) => UN[x].n)
      .join(", ");
  return (
    (UN[k].det ? "Sonar " + UN[k].det + " · " : k == "Q" ? "Stealth · " : "") +
    (k == "V"
      ? "Repairs aircraft"
      : k == "N"
        ? "Captures ports and rigs"
        : k == "E"
          ? "Repairs neighbours"
          : k == "B"
            ? "Crosses water"
            : "Strong vs " + (s || "nothing")) +
    (w ? " · Beaten by " + w : "")
  );
}
function bm(t) {
  const o = $("ov"),
    ex = ord[p].find((q) => q.t == "b" && q.c == t.c && q.r == t.r),
    show = () => {
      o.innerHTML =
        `<div class=pn><h3>Build · ${fund[p]}</h3><div ${t.t == "P" ? "hidden" : ""}><button data-t=0 class="${tab ? "" : "sel"}">Land</button> <button data-t=1 class="${tab ? "sel" : ""}">Air</button></div>` +
        Object.entries(UN)
          .filter(([k, v]) => (t.t == "P" ? v.sea : !v.sea && v.fly == !!tab))
          .map(
            ([k, v]) =>
              `<button data-k=${k} style="text-align:left" ${fund[p] + (ex ? UN[ex.k].c : 0) < v.c ? "disabled" : ""}><b>${v.n}</b> · ${v.c}<br><small>${tip(k)}</small></button>`,
          )
          .join("") +
        (ex ? "<button data-k=z>Cancel build order</button>" : "") +
        "<button data-k=x>Close</button></div>";
    };
  o.className = "on";
  show();
  o.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const { k, t: tb } = b.dataset;
    if (tb) {
      tab = +tb;
      show();
      return;
    }
    o.className = "";
    if (k == "x") return;
    if (ex) {
      fund[p] += UN[ex.k].c;
      ord[p] = ord[p].filter((q) => q !== ex);
    }
    if (k != "z") {
      fund[p] -= UN[k].c;
      ord[p].push({ t: "b", k, c: t.c, r: t.r });
    }
    info();
  };
}
function et() {
  if (over || busy || stg != "plan" || !G) return;
  sel = null;
  if (NET) return submit();
  if (!mode && p == 1) {
    p = 2;
    rl = p == mp ? "M" : "A";
    info();
    hand("Player 2: plan your " + roleTxt());
  } else resolve();
}
function bfac() {
  return G.filter(
    (t) =>
      "FP".includes(t.t) &&
      t.o == p &&
      (!ua(t.c, t.r) || ord[p].some((q) => q.t == "m" && q.u === ua(t.c, t.r))),
  );
}
function lvg(o) {
  return o.p == p && ord[p].some((q) => q.t == "m" && q.u === o);
}
function fixO() {
  let ch = 1;
  while (ch) {
    ch = 0;
    ord[p] = ord[p].filter((q) => {
      const o = q.t == "m" ? ua(q.x, q.y) : q.t == "b" ? ua(q.c, q.r) : null;
      if (o && o !== q.u && !ord[p].some((z) => z.t == "m" && z.u === o)) {
        if (q.t == "b") fund[p] += UN[q.k].c;
        else q.u.m = 0;
        ch = 1;
        return false;
      }
      return true;
    });
  }
  info();
}
function theme() {
  const f = ["", "light", "dark"][TH] || HT;
  f ? (root.dataset.theme = f) : delete root.dataset.theme;
  $("th").textContent = "◐☀☾"[TH];
  $("th").title = ["Auto", "Light", "Night"][TH];
}
