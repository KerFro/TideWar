const LV = [];
const $ = (id) => document.getElementById(id),
  cv = $("c"),
  g = cv.getContext("2d");
let mp = 1,
  stg = "plan",
  ord = { 1: [], 2: [] },
  skip1 = 0,
  skipAll = 0,
  rd = 1,
  rl = "M",
  cur = null,
  G,
  U = [],
  W,
  H,
  p = 1,
  mode = 1,
  md = 1,
  sel = null,
  busy = 0,
  over = 0,
  SZ = 30,
  OX = 0,
  OY = 0,
  fund = [0, 300, 300],
  lv = 0,
  FX = [],
  gid = 0;
const sl = (ms) => new Promise((r) => setTimeout(r, ms));
const tl = (c, r) => G[r * W + c],
  ua = (c, r) => U.find((u) => ((u.c == c && u.r == r) || (u.c2 == c && u.r2 == r)) && u.hp > 0);
const ctr = (c, r) => [OX + SZ * 1.732 * (c + (r & 1 ? 0.5 : 0)), OY + SZ * 1.5 * r];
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
const nb = (c, r) =>
  NB[r & 1].map((d) => [c + d[0], r + d[1]]).filter(([x, y]) => x >= 0 && y >= 0 && x < W && y < H);
const cu = (c, r) => {
  const x = c - (r - (r & 1)) / 2;
  return [x, r, -x - r];
};
const dist0 = (a, b) => {
  const p = cu(a.c, a.r),
    q = cu(b.c, b.r);
  return Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]));
};
const cst = (u, t) =>
  UN[u.k].fly
    ? 1
    : UN[u.k].sea
      ? t.t == "d" || (u.k != "Q" && (t.t == "~" || t.t == "P"))
        ? 1
        : 99
      : TR[t.t][0];
LV.push(
  { n: "Green Valley", m: gen({ w: 28, h: 17, sd: 48271, wl: 2.5, ml: 3.1, fl: 1.4, nf: 2, ce: 1, nc: 5 }) },
  { n: "Twin Lakes", m: gen({ w: 30, h: 17, sd: 91763, wl: 1.5, ml: 3.2, fl: 1.5, nf: 2, ce: 0, nc: 6 }) },
  {
    n: "Highland Pass",
    m: gen({ w: 28, h: 19, sd: 337741, wl: 2.8, ml: 1.9, fl: 1.8, nf: 3, ce: 0, nc: 6 }),
  },
  { n: "Marshlands", m: gen({ w: 32, h: 17, sd: 561023, wl: 1.7, ml: 3.3, fl: 0.5, nf: 2, ce: 1, nc: 7 }) },
  {
    n: "Grand Continent",
    m: gen({ w: 34, h: 19, sd: 777011, wl: 2.2, ml: 2.6, fl: 1.1, nf: 3, ce: 0, nc: 9 }),
  },
);
const mk = (k, o, c, r) => ({ k, p: o, c, r, hp: 10, m: 0, a: 0, ox: 0, oy: 0, f: o == 1 ? 1 : -1 });
const st = (u) => ((u.x || 0) / 5) | 0;
const dm = (a, d, t = tl(d.c, d.r).t) =>
  Math.max(
    1,
    Math.round(
      ((AT(a.k, d.k) * a.hp) / 10) * (1 + 0.08 * st(a)) -
        (UN[d.k].d + (UN[d.k].fly ? 0 : TR[t][1]) + 0.3 * st(d)) * 0.5,
    ),
  );
const can = (a, d, ds) =>
  AT(a.k, d.k) > 0 &&
  ds >= UN[a.k].mr &&
  ds <= UN[a.k].r &&
  !(UN[a.k].ag && !UN[d.k].fly && ds > 1) &&
  (UN[d.k].cl != "u" || (d.seen ?? det(d, a.p)));
const targets = (u) =>
  u.a || rl != "A" || (u.k == "A" && u.m)
    ? []
    : U.filter((e) => e.p != u.p && e.hp > 0 && can(u, e, dist(u, e)));
const pick = (u) => ({ u, R: u.m || rl != "M" ? null : reach(u), tg: targets(u) });
let ac,
  mus = 1,
  step = 0,
  tmr;
let out;
const au = () => {
  if (!ac) {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    out = ac.createGain();
    out.gain.value = 0.8;
    const d = ac.createDelay(1),
      f = ac.createGain(),
      w = ac.createGain();
    d.delayTime.value = 0.36;
    f.gain.value = 0.38;
    w.gain.value = 0.3;
    out.connect(ac.destination);
    out.connect(d);
    d.connect(f);
    f.connect(d);
    d.connect(w);
    w.connect(ac.destination);
  }
  if (ac.state == "suspended") ac.resume();
};
const MEL = [
    [62, 2],
    [69, 2],
    [74, 4],
    [70, 2],
    [74, 2],
    [77, 4],
    [72, 3],
    [69, 1],
    [72, 2],
    [77, 2],
    [76, 2],
    [72, 2],
    [67, 4],
    [74, 2],
    [77, 2],
    [81, 4],
    [79, 2],
    [77, 2],
    [74, 2],
    [70, 2],
    [74, 2],
    [79, 2],
    [77, 2],
    [74, 2],
    [73, 2],
    [76, 2],
    [81, 4],
  ],
  BAS = [38, 34, 41, 36, 38, 34, 43, 33],
  CH = [
    [57, 62, 65],
    [58, 62, 65],
    [57, 60, 65],
    [55, 60, 64],
    [57, 62, 65],
    [58, 62, 65],
    [58, 62, 67],
    [57, 61, 64],
  ],
  fq = (m) => 440 * 2 ** ((m - 69) / 12),
  ST = 0.34,
  MS = {};
let ms = 0;
MEL.forEach(([m, l]) => {
  MS[ms] = [m, l];
  ms += l;
});
const fx = (d, f) => FX.push({ a: performance.now(), d, f });
const gr = (x, y, s, a, b) => {
  const l = g.createLinearGradient(x, y - s, x, y + s);
  l.addColorStop(0, a);
  l.addColorStop(1, b);
  return l;
};
const rr = (a, b, w, h, r) => {
  g.beginPath();
  g.roundRect(a, b, w, h, r);
  g.fill();
};
let Z = 1,
  vx = 0,
  vy = 0,
  drag = 0;
const PT = new Map();
const fit = () =>
  Math.min(cv.clientWidth / ((W + 0.5) * 1.732), cv.clientHeight / ((H - 1) * 1.5 + 2)) * 0.97;
const home = () => {
  const u = U.find((u) => u.p == p);
  if (u) goTo(u.c, u.r);
};
const see = (t) => {
  const [x, y] = ctr(t.c, t.r);
  if (x < SZ || y < SZ || x > cv.clientWidth - SZ || y > cv.clientHeight - SZ) goTo(t.c, t.r);
};
cv.onpointerdown = (e) => {
  cv.setPointerCapture(e.pointerId);
  drag = PT.size ? 1 : 0;
  PT.set(e.pointerId, [e.offsetX, e.offsetY, e.offsetX, e.offsetY]);
};
cv.onpointermove = (e) => {
  const q = PT.get(e.pointerId);
  if (!q || !G) return;
  const x = e.offsetX,
    y = e.offsetY;
  if (!drag && Math.hypot(x - q[2], y - q[3]) < 9) return;
  drag = 1;
  if (PT.size == 1) pan(x - q[0], y - q[1]);
  else {
    const o = [...PT.values()].find((v) => v !== q),
      d0 = Math.hypot(q[0] - o[0], q[1] - o[1]);
    pan((x - q[0]) / 2, (y - q[1]) / 2);
    if (d0 > 9) zoom(Math.hypot(x - o[0], y - o[1]) / d0, (x + o[0]) / 2, (y + o[1]) / 2);
  }
  q[0] = x;
  q[1] = y;
};
cv.onpointerup = cv.onpointercancel = (e) => PT.delete(e.pointerId);
cv.onwheel = (e) => {
  e.preventDefault();
  if (G) zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY);
};
$("zm").onclick = () => {
  if (!G) return;
  if (Z > 1.05) {
    Z = 1;
    lay();
  } else {
    Z = Math.max(1.8, 24 / fit());
    const t = sel ? sel.u : cur;
    t ? goTo(t.c, t.r) : home();
  }
};
const KEY = "tidewar-save2";
const load = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    return s && s.v == 1 ? s : null;
  } catch (x) {
    return null;
  }
};
setInterval(save, 1000);
addEventListener("pagehide", save);
const info = () => {
  $("info").innerHTML =
    `${LV[lv].n} · <b style="color:${p == 1 ? "#3b82f6" : "#ef4444"}">Player ${p} plans ${rl == "M" ? "MOVES" : "ATTACKS"} · Round ${rd}</b> · 🔵 ${fund[1]} 🔴 ${fund[2]}`;
};
LV.forEach((l) => (l.m = navy(l.m)));
const PC = (o) => (o == 1 ? "#3b82f6" : o == 2 ? "#ef4444" : "#cfd8dc");
let NET = null,
  DBP;
const NA = "Online play needs a signed-in Claude account and access to this shared game.";
const getDb = () => DBP || (DBP = window.claude ? claude.use("db") : Promise.resolve(null));
cv.onclick = (e) => {
  au();
  if (drag || busy || over || !G || (mode && p == 2)) return;
  const R = cv.getBoundingClientRect(),
    mx = e.clientX - R.left,
    my = e.clientY - R.top;
  if (stg == "plan" && rl == "M") {
    const f = bfac().find((t) => {
      const [x, y] = ctr(t.c, t.r);
      return Math.hypot(mx - x - SZ * 0.55, my - y + SZ * 0.55) < Math.max(SZ * 0.3, 14);
    });
    if (f) {
      sel = null;
      bm(f);
      return;
    }
  }
  let h = null,
    bd = 1e9;
  for (const t of G) {
    const [x, y] = ctr(t.c, t.r),
      d = Math.hypot(x - mx, y - my);
    if (d < bd) {
      bd = d;
      h = t;
    }
  }
  if (bd > SZ) {
    sel = null;
    return;
  }
  cur = h;
  act(h);
};
$("en").onclick = () => et();
$("mn").onclick = menu;
$("mu").onclick = () => {
  au();
  mus = !mus;
  $("mu").style.opacity = mus ? 1 : 0.5;
  mus ? music() : clearInterval(tmr);
};
const setO = (q) => {
    ord[p] = ord[p].filter((x) => x.u !== q.u);
    ord[p].push(q);
    q.u.m = q.t == "m";
    q.u.a = q.t == "a";
  },
  clrO = (u) => {
    ord[p] = ord[p].filter((x) => x.u !== u);
    u.m = u.a = 0;
    fixO();
  },
  inc = (q) => G.filter((t) => t.o == q).reduce((s, t) => s + (t.t == "F" || t.t == "P" ? 60 : 100), 0),
  roleTxt = () => (rl == "M" ? "MOVES" : "ATTACKS");
let tab = 0;
addEventListener("keydown", (e) => {
  const ov = $("ov");
  if (ov.className) {
    if (e.key == "Escape" && G) ov.className = "";
    return;
  }
  if (!G || busy) return;
  const k = e.key.toLowerCase(),
    I = { d: 0, a: 1, e: 2, q: 3, c: 4, z: 5 }[k];
  if (document.activeElement) document.activeElement.blur();
  au();
  if (I != null) {
    e.preventDefault();
    cur = cur || tl(0, 0);
    const d = NB[cur.r & 1][I],
      x = cur.c + d[0],
      y = cur.r + d[1];
    if (x >= 0 && y >= 0 && x < W && y < H) see((cur = tl(x, y)));
    return;
  }
  if (k == "enter" || k == "f") {
    e.preventDefault();
    if (cur) act(cur);
    return;
  }
  if (k == " ") {
    e.preventDefault();
    et();
    return;
  }
  if (k == "escape") sel = null;
  if (k == "w" && sel) {
    clrO(sel.u);
    sel = null;
  }
  if (k == "b") $("bd").click();
  if (k == "n" || k == "tab") {
    e.preventDefault();
    const l = U.filter((u) => u.p == p && u.hp > 0),
      i = l.indexOf(sel && sel.u);
    if (l.length) {
      const u = l[(i + 1) % l.length];
      cur = tl(u.c, u.r);
      see(cur);
      act(cur);
    }
  }
  if (k == "m") $("mu").click();
});
$("s1").onclick = () => {
  skip1 = 1;
};
$("s2").onclick = () => {
  skipAll = 1;
  skip1 = 1;
};
$("bd").onclick = () => {
  if (!G || busy || stg != "plan" || rl != "M") return;
  const l = bfac();
  if (!l.length) {
    txt(cv.clientWidth / 2, cv.clientHeight / 2, "No free factory", "#ff8a80");
    return;
  }
  const t = (sel && l.find((z) => z.c == sel.u.c && z.r == sel.u.r)) || (cur && l.find((z) => z === cur));
  if (t || l.length == 1) {
    bm(t || l[0]);
    return;
  }
  const o = $("ov");
  o.className = "on";
  o.innerHTML =
    "<div class=pn><h3>Choose factory</h3>" +
    l
      .map(
        (z, i) =>
          `<button data-i=${i}>Factory ${z.c + 1}/${z.r + 1}${ua(z.c, z.r) ? " (unit leaving)" : ""}</button>`,
      )
      .join("") +
    "<button data-i=x>Close</button></div>";
  o.onclick = (e) => {
    const i = e.target.dataset.i;
    if (i == null) return;
    o.className = "";
    if (i != "x") bm(l[+i]);
  };
};
addEventListener("resize", rs);
rs();
menu();
new ResizeObserver(() => rs()).observe(cv.parentNode);
const root = document.documentElement,
  HT = root.dataset.theme,
  MQ = matchMedia("(prefers-color-scheme: dark)");
let NT = 0,
  TH = 0;
try {
  TH = +localStorage.getItem("tidewar-theme") || 0;
} catch (x) {}
$("th").onclick = () => {
  TH = (TH + 1) % 3;
  try {
    localStorage.setItem("tidewar-theme", TH);
  } catch (x) {}
  theme();
};
theme();
const CN = [
  [
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
  ],
  [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, -1],
  ],
];
requestAnimationFrame(draw);
