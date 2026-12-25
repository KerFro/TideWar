function bom(x, y) {
  fx(650, (g, k) => {
    for (let i = 0; i < 10; i++) {
      const an = i * 0.63,
        rr = k * SZ * (0.6 + (i % 3) * 0.25);
      g.fillStyle = `hsla(${45 - k * 45},95%,${60 - k * 30}%,${1 - k})`;
      g.beginPath();
      g.arc(x + Math.cos(an) * rr, y + Math.sin(an) * rr, SZ * 0.2 * (1 - k) + 2, 0, 7);
      g.fill();
    }
  });
}
function txt(x, y, s, c) {
  fx(900, (g, k) => {
    g.globalAlpha = 1 - k;
    g.fillStyle = c;
    g.font = "bold " + SZ * 0.5 + "px system-ui";
    g.textAlign = "center";
    g.fillText(s, x, y - k * SZ);
    g.globalAlpha = 1;
  });
}
function banner(s) {
  fx(1500, (g, k) => {
    const w = cv.clientWidth,
      h = cv.clientHeight;
    g.globalAlpha = k < 0.8 ? 1 : (1 - k) * 5;
    g.fillStyle = "#000b";
    g.fillRect(0, h / 2 - 32, w, 64);
    g.fillStyle = "#fff";
    g.font = "bold 28px system-ui";
    g.textAlign = "center";
    g.fillText(s, w / 2, h / 2 + 10);
    g.globalAlpha = 1;
  });
}
function hex(x, y, s) {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    g[i ? "lineTo" : "moveTo"](x + s * Math.cos(a), y + s * Math.sin(a));
  }
  g.closePath();
}
function pk(x, y, w, h) {
  g.fillStyle = "#78808a";
  g.beginPath();
  g.moveTo(x - w, y);
  g.lineTo(x, y - h);
  g.lineTo(x + w, y);
  g.fill();
  g.fillStyle = "#f4f7fa";
  g.beginPath();
  g.moveTo(x - w * 0.3, y - h * 0.7);
  g.lineTo(x, y - h);
  g.lineTo(x + w * 0.3, y - h * 0.7);
  g.lineTo(x, y - h * 0.62);
  g.fill();
}
function tile(t, tm) {
  const [x, y] = ctr(t.c, t.r),
    s = SZ,
    n = NT,
    v = (((t.c * 73) ^ (t.r * 151)) % 17) / 17;
  hex(x, y, s * 1.01);
  if ("~dO".includes(t.t)) {
    const z = t.t != "~";
    g.fillStyle = gr(
      x,
      y,
      s,
      n ? (z ? "#0a1d33" : "#17466f") : z ? "#1a5a8a" : "#35a0da",
      n ? (z ? "#051224" : "#0d2947") : z ? "#0d3d63" : "#2079b3",
    );
    g.fill();
    g.strokeStyle = n ? "#8fc8ff30" : "#ffffff50";
    g.lineWidth = 1.2;
    for (let i = 0; i < 2; i++) {
      g.beginPath();
      g.arc(
        x + (v - 0.5) * s * 0.6 + Math.sin(tm / 900 + v * 9 + i * 3) * s * 0.15,
        y + (i - 0.5) * s * 0.6,
        s * 0.22,
        0.3,
        2.8,
      );
      g.stroke();
    }
    CN[t.r & 1].forEach(([dc, dr], i) => {
      const c = t.c + dc,
        r = t.r + dr;
      if (c < 0 || r < 0 || c >= W || r >= H || "~dO".includes(tl(c, r).t)) return;
      const P = (j, k) => {
          const a = (Math.PI / 180) * (60 * j - 30);
          return [x + s * k * Math.cos(a), y + s * k * Math.sin(a)];
        },
        line = (k, col, w) => {
          g.strokeStyle = col;
          g.lineWidth = w;
          g.lineCap = "round";
          g.beginPath();
          g.moveTo(...P(i, k));
          g.lineTo(...P(i + 1, k));
          g.stroke();
        };
      line(0.92, n ? "#6b6247" : "#ead79c", s * 0.17);
      line(0.75 - Math.sin(tm / 600 + t.c) * 0.04, n ? "#9fd4ff55" : "#ffffffaa", s * 0.05);
    });
    if (t.t == "O") rig(t, x, y, s);
    return;
  }
  g.fillStyle =
    t.t == "m"
      ? n
        ? `hsl(220,14%,${24 + v * 6}%)`
        : `hsl(32,22%,${60 + v * 8}%)`
      : n
        ? `hsl(150,24%,${16 + v * 6}%)`
        : `hsl(${84 + v * 14},48%,${53 + v * 9}%)`;
  g.fill();
  g.strokeStyle = n ? "#ffffff14" : "#0000001c";
  g.lineWidth = 1;
  g.stroke();
  if (t.t == ".") {
    g.strokeStyle = n ? "#4f8a6a66" : "#4d7c2a77";
    for (let i = 0; i < 3; i++) {
      const a = x + (((v * 7 + i * 0.37) % 1) - 0.5) * s,
        b = y + (((v * 13 + i * 0.61) % 1) - 0.5) * s;
      g.beginPath();
      g.moveTo(a - 2, b - 3);
      g.lineTo(a, b);
      g.lineTo(a + 2, b - 3);
      g.stroke();
    }
  }
  if (t.t == "f")
    [
      [-0.42, -0.15],
      [0.05, -0.38],
      [0.45, -0.08],
      [-0.18, 0.25],
      [0.28, 0.36],
    ].forEach(([p, q]) => {
      const a = x + (p + (v - 0.5) * 0.1) * s,
        b = y + q * s;
      dot(a + s * 0.1, b + s * 0.14, s * 0.2, s * 0.08, "#0004");
      for (let k = 0; k < 2; k++) {
        g.fillStyle = n ? (k ? "#1f5a40" : "#143d2c") : k ? "#43a047" : "#2e7d32";
        g.beginPath();
        g.moveTo(a, b - s * (0.36 + k * 0.06));
        g.lineTo(a + s * (0.2 - k * 0.05), b + s * (0.1 - k * 0.14));
        g.lineTo(a - s * (0.2 - k * 0.05), b + s * (0.1 - k * 0.14));
        g.fill();
      }
    });
  if (t.t == "m") {
    dot(x + s * 0.12, y + s * 0.4, s * 0.65, s * 0.16, "#0005");
    g.globalAlpha = n ? 0.65 : 1;
    pk(x - s * 0.25, y + s * 0.35, s * 0.5, s * 0.75);
    pk(x + s * 0.22, y + s * 0.42, s * 0.45, s * 0.55);
    g.globalAlpha = 1;
  }
  if (t.t == "P") port(t, x, y, s);
  if (t.t == "c") {
    if (n) glow(x, y, s, "#ffca2866");
    [
      [-0.42, 0.5],
      [-0.08, 0.8],
      [0.24, 0.45],
    ].forEach(([a, h], j) => {
      const bx = x + a * s,
        by = y + 0.38 * s,
        bh = h * s * 0.95;
      g.fillStyle = "#0004";
      g.fillRect(bx + s * 0.06, by - bh + s * 0.08, s * 0.3, bh);
      g.fillStyle = n ? "#4a5663" : "#e8edf0";
      g.fillRect(bx, by - bh, s * 0.3, bh);
      g.fillStyle = n ? "#5a3f37" : "#a1665a";
      g.fillRect(bx - 2, by - bh - 3, s * 0.3 + 4, 5);
      for (let i = 0; i < 4; i++) {
        g.fillStyle = n ? ((i + j + t.c) % 4 ? "#ffd54f" : "#5d5a40") : "#546e7a88";
        g.fillRect(
          bx + s * (0.05 + (i % 2) * 0.13),
          by - bh + s * (0.08 + (i >> 1) * 0.14),
          s * 0.07,
          s * 0.08,
        );
      }
    });
  }
  if (t.t == "F" && n) glow(x, y, s, "#ff8a3d55");
  if (t.t == "F") {
    g.fillStyle = "#b0bec5";
    g.fillRect(x - s * 0.5, y - s * 0.1, s, s * 0.5);
    g.fillStyle = "#78909c";
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(x - s * 0.5 + i * s * 0.33, y - s * 0.1);
      g.lineTo(x - s * 0.5 + i * s * 0.33, y - s * 0.3);
      g.lineTo(x - s * 0.17 + i * s * 0.33, y - s * 0.1);
      g.fill();
    }
    g.fillStyle = "#546e7a";
    g.fillRect(x + s * 0.3, y - s * 0.5, s * 0.14, s * 0.45);
    g.fillStyle = "#37474f";
    g.fillRect(x - s * 0.12, y + s * 0.12, s * 0.24, s * 0.28);
    for (let i = 0; i < 3; i++) {
      const k = ((tm / 25 + i * 20) % 60) / 60;
      g.fillStyle = `rgba(230,230,230,${0.7 - k * 0.7})`;
      g.beginPath();
      g.arc(x + s * 0.37 + k * s * 0.15, y - s * 0.55 - k * s * 0.45, s * 0.07 + k * s * 0.1, 0, 7);
      g.fill();
    }
  }
  if (t.o) {
    const c = t.o == 1 ? "#3b82f6" : "#ef4444";
    g.strokeStyle = c;
    g.lineWidth = 3;
    hex(x, y, s * 0.93);
    g.stroke();
    g.fillStyle = c;
    g.fillRect(x - s * 0.5, y - s * 0.62, 2, s * 0.5);
    g.beginPath();
    g.moveTo(x - s * 0.5 + 2, y - s * 0.62);
    g.quadraticCurveTo(x - s * 0.35, y - s * 0.62 + Math.sin(tm / 200) * 3 - 3, x - s * 0.2, y - s * 0.55);
    g.lineTo(x - s * 0.5 + 2, y - s * 0.45);
    g.fill();
  }
}
function unit(u, tm) {
  let [x, y] = ctr(u.c, u.r);
  x += u.ox;
  y += u.oy;
  const s = SZ,
    col = u.p == 1 ? "#3b82f6" : "#ef4444",
    dk = u.p == 1 ? "#1e40af" : "#991b1b";
  g.save();
  g.translate(x, y + (UN[u.k].fly ? Math.sin(tm / 250 + u.c) * s * 0.05 - s * 0.12 : 0));
  g.globalAlpha = u.p == p && (rl == "M" ? u.m : u.a) ? 0.55 : 1;
  if (!u.mini) {
    if (NT) glow(0, 0, s * 0.9, col + "99");
    dot(0, s * 0.4, s * 0.56, s * 0.2, col + "66");
    g.strokeStyle = col;
    g.lineWidth = 1.5;
    g.stroke();
  }
  dot(s * 0.06, s * 0.43, s * 0.4, s * 0.11, "#0006");
  g.scale(u.f * 1.15, 1.15);
  g.shadowColor = NT ? "#fffa" : "#000a";
  g.shadowBlur = 4;
  if ("TZE".includes(u.k)) {
    g.fillStyle = dk;
    g.fillRect(-s * 0.14, s * 0.1, s * 0.1, s * 0.3);
    g.fillRect(s * 0.04, s * 0.1, s * 0.1, s * 0.3);
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(0, -s * 0.02, s * 0.2, s * 0.26, 0, 0, 7);
    g.fill();
    g.fillStyle = "#ffe0b2";
    g.beginPath();
    g.arc(0, -s * 0.36, s * 0.13, 0, 7);
    g.fill();
    g.fillStyle = dk;
    g.beginPath();
    g.arc(0, -s * 0.4, s * 0.15, Math.PI, 0);
    g.fill();
    g.fillStyle = "#37474f";
    g.fillRect(s * 0.05, -s * 0.08, s * 0.4, s * 0.06);
  }
  if ("KM".includes(u.k)) {
    g.fillStyle = "#37474f";
    rr(-s * 0.5, s * 0.12, s, s * 0.24, s * 0.1);
    [-0.32, -0.11, 0.11, 0.32].forEach((a) => dot(a * s, s * 0.24, s * 0.07, s * 0.07, "#90a4ae"));
    g.fillStyle = col;
    rr(-s * 0.4, -s * 0.1, s * 0.8, s * 0.28, s * 0.08);
    g.fillStyle = "#fff5";
    g.fillRect(-s * 0.36, -s * 0.08, s * 0.72, s * 0.05);
    g.fillStyle = dk;
    g.beginPath();
    g.arc(0, -s * 0.12, s * 0.22, 0, 7);
    g.fill();
    g.fillStyle = "#455a64";
    g.fillRect(s * 0.1, -s * 0.18, s * 0.5, s * 0.1);
  }
  if (u.k == "A") {
    g.fillStyle = col;
    rr(-s * 0.4, 0, s * 0.7, s * 0.22, s * 0.05);
    g.fillStyle = "#263238";
    [-0.25, 0.15].forEach((a) => {
      g.beginPath();
      g.arc(a * s, s * 0.26, s * 0.14, 0, 7);
      g.fill();
    });
    g.save();
    g.translate(s * 0.05, -s * 0.02);
    g.rotate(-0.6);
    g.fillStyle = dk;
    g.fillRect(0, -s * 0.06, s * 0.6, s * 0.12);
    g.restore();
  }
  if (u.k == "H") {
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(0, 0, s * 0.3, s * 0.18, 0, 0, 7);
    g.fill();
    g.fillStyle = "#b3e5fc";
    g.beginPath();
    g.ellipse(s * 0.14, -s * 0.04, s * 0.12, s * 0.09, 0, 0, 7);
    g.fill();
    g.fillStyle = dk;
    g.fillRect(-s * 0.55, -s * 0.06, s * 0.3, s * 0.07);
    g.strokeStyle = "#263238";
    g.lineWidth = 3;
    const w = Math.sin(tm / 40) * s * 0.6;
    g.beginPath();
    g.moveTo(-w, -s * 0.24);
    g.lineTo(w, -s * 0.24);
    g.moveTo(0, -s * 0.24);
    g.lineTo(0, -s * 0.14);
    g.moveTo(-s * 0.25, s * 0.22);
    g.lineTo(s * 0.25, s * 0.22);
    g.stroke();
  }
  if (u.k == "S") {
    g.fillStyle = "#37474f";
    rr(-s * 0.45, s * 0.16, s * 0.9, s * 0.2, s * 0.08);
    g.fillStyle = col;
    rr(-s * 0.4, -s * 0.02, s * 0.55, s * 0.2, s * 0.05);
    g.fillStyle = "#263238";
    [-0.3, 0.05].forEach((a) => {
      g.beginPath();
      g.arc(a * s, s * 0.38, s * 0.1, 0, 7);
      g.fill();
    });
    g.save();
    g.translate(s * 0.05, -s * 0.02);
    g.rotate(-0.9);
    g.fillStyle = "#cfd8dc";
    [0, 0.12].forEach((o) => g.fillRect(0, o * s - s * 0.04, s * 0.6, s * 0.08));
    g.fillStyle = "#ef6c00";
    [0, 0.12].forEach((o) => {
      g.beginPath();
      g.moveTo(s * 0.6, o * s - s * 0.04);
      g.lineTo(s * 0.72, o * s);
      g.lineTo(s * 0.6, o * s + s * 0.04);
      g.fill();
    });
    g.restore();
  }
  if (u.k == "B") {
    g.fillStyle = "#37474f";
    rr(-s * 0.5, s * 0.14, s, s * 0.2, s * 0.08);
    g.fillStyle = col;
    rr(-s * 0.46, -s * 0.06, s * 0.4, s * 0.22, s * 0.05);
    g.fillStyle = "#263238";
    [-0.3, 0.2].forEach((a) => {
      g.beginPath();
      g.arc(a * s, s * 0.38, s * 0.1, 0, 7);
      g.fill();
    });
    g.fillStyle = "#8d6e63";
    g.fillRect(-s * 0.42, -s * 0.16, s * 0.95, s * 0.1);
    g.fillStyle = "#5d4037";
    for (let i = 0; i < 6; i++) g.fillRect(-s * 0.4 + i * s * 0.16, -s * 0.16, s * 0.04, s * 0.1);
  }
  shape(u.k, s, col, dk);
  g.restore();
  if (u.mini) return;
  g.fillStyle = "#000c";
  rr(x + s * 0.18, y + s * 0.2, s * 0.34, s * 0.26, 4);
  g.fillStyle = "#fff";
  g.font = "bold " + s * 0.22 + "px system-ui";
  g.textAlign = "center";
  g.fillText(u.hp, x + s * 0.35, y + s * 0.4);
  stars(u, x, y);
}
function draw(tm) {
  const w = cv.clientWidth,
    h = cv.clientHeight,
    th = root.dataset.theme;
  NT = th ? th == "dark" : MQ.matches;
  g.fillStyle = gr(0, h / 2, h / 2, NT ? "#08192b" : "#0f4c75", NT ? "#030a14" : "#0a2a42");
  g.fillRect(0, 0, w, h);
  if (G) {
    G.forEach((t) => tile(t, tm));
    if (sel) {
      if (sel.R)
        for (const s in sel.R.D) {
          const [c, r] = s.split(",").map(Number);
          const z = ub(c, r, p);
          if (!z || (c == sel.u.c && r == sel.u.r) || (z !== sel.u && lvg(z))) {
            const [x, y] = ctr(c, r);
            hex(x, y, SZ * 0.92);
            g.fillStyle = "#ffffff55";
            g.fill();
          }
        }
      sel.tg.forEach((e) => {
        const [x, y] = ctr(e.c, e.r);
        hex(x, y, SZ * 0.92);
        g.fillStyle = `rgba(255,40,40,${0.35 + 0.2 * Math.sin(tm / 150)})`;
        g.fill();
      });
      const [x, y] = ctr(sel.u.c, sel.u.r);
      hex(x, y, SZ * 0.95);
      g.strokeStyle = "#ffd54f";
      g.lineWidth = 3;
      g.stroke();
    }
    U.forEach((u) => {
      if (u.k == "B" && u.hp > 0 && tl(u.c, u.r).t == "~") {
        const [x, y] = ctr(u.c, u.r);
        g.save();
        hex(x, y, SZ * 0.9);
        g.fillStyle = "#a1887f";
        g.fill();
        g.clip();
        g.strokeStyle = "#5d4037";
        g.lineWidth = 1.5;
        for (let i = -4; i <= 4; i++) {
          g.beginPath();
          g.moveTo(x + i * SZ * 0.22, y - SZ);
          g.lineTo(x + i * SZ * 0.22, y + SZ);
          g.stroke();
        }
        g.restore();
      }
    });
    U.forEach((u) => {
      if (u.hp > 0) {
        const t = tl(u.c, u.r);
        if (t.t == "F" && t.o && t.o != u.p) {
          const [x, y] = ctr(u.c, u.r);
          hex(x, y, SZ * 0.9);
          g.strokeStyle = "#ff1744";
          g.lineWidth = 3;
          g.setLineDash([6, 4]);
          g.stroke();
          g.setLineDash([]);
        }
      }
    });
    if (NT) {
      g.shadowColor = "#fff9";
      g.shadowBlur = 9;
    }
    drawOrd();
    g.shadowBlur = 0;
    if (cur) {
      const [x, y] = ctr(cur.c, cur.r);
      hex(x, y, SZ * 0.82);
      g.strokeStyle = "#fff";
      g.lineWidth = 2;
      g.setLineDash([5, 4]);
      g.stroke();
      g.setLineDash([]);
    }
    [...U]
      .filter((u) => u.hp > 0)
      .sort((a, b) => a.r - b.r)
      .forEach((u) => {
        if (hid(u)) return;
        hull(u);
        unit(u, tm);
      });
    hud(w, h);
  }
  const n = performance.now();
  FX = FX.filter((f) => n - f.a < f.d);
  FX.forEach((f) => f.f(g, (n - f.a) / f.d));
  requestAnimationFrame(draw);
}
function port(t, x, y, s) {
  g.fillStyle = "#8d6e63";
  g.fillRect(x - s * 0.55, y + s * 0.2, s * 1.1, s * 0.16);
  for (let i = -2; i < 3; i++) g.fillRect(x + i * s * 0.22, y + s * 0.3, s * 0.06, s * 0.3);
  g.fillStyle = "#eceff1";
  g.fillRect(x - s * 0.3, y - s * 0.3, s * 0.4, s * 0.5);
  g.fillStyle = PC(t.o);
  g.fillRect(x - s * 0.34, y - s * 0.42, s * 0.48, s * 0.14);
  g.fillStyle = "#ffb300";
  g.fillRect(x + s * 0.28, y - s * 0.5, s * 0.08, s * 0.7);
  g.fillRect(x + s * 0.02, y - s * 0.5, s * 0.5, s * 0.08);
}
function rig(t, x, y, s) {
  g.fillStyle = "#5d4037";
  [-0.45, -0.1, 0.3].forEach((a) => g.fillRect(x + a * s, y, s * 0.12, s * 0.55));
  g.fillStyle = "#90a4ae";
  g.fillRect(x - s * 0.6, y - s * 0.12, s * 1.2, s * 0.22);
  poly2(x, y, s, "#ffb300", [-0.3, -0.12, -0.08, -0.75, 0.14, -0.12]);
  g.fillStyle = PC(t.o);
  g.fillRect(x + s * 0.22, y - s * 0.42, s * 0.3, s * 0.3);
}
function poly2(x, y, s, c, a) {
  g.save();
  g.translate(x, y);
  poly(c, s, a);
  g.restore();
}
function hull(u) {
  if (u.c2 == null) return;
  const [a, b] = ctr(u.c, u.r),
    [c, d] = ctr(u.c2, u.r2);
  g.lineCap = "round";
  [
    [0.95, PC(u.p)],
    [0.7, u.k == "V" ? "#455a64" : "#90a4ae"],
    [0.06, u.k == "V" ? "#fff" : "#546e7a"],
  ].forEach(([w, col]) => {
    g.strokeStyle = col;
    g.lineWidth = SZ * w;
    g.beginPath();
    g.moveTo(a + u.ox, b + u.oy);
    g.lineTo(c + u.ox, d + u.oy);
    g.stroke();
  });
}
async function wt(ms) {
  const t0 = performance.now();
  while (performance.now() - t0 < ms && !skip1 && !skipAll) await sl(30);
  skip1 = 0;
}
function hud(w, h) {
  if (sel)
    sel.tg.forEach((e) => {
      const [x, y] = ctr(e.c, e.r),
        q = can(e, sel.u, dist(e, sel.u)) ? dm(e, sel.u) : 0,
        s = "-" + dm(sel.u, e) + (q ? " / -" + q : "");
      g.font = "bold " + Math.max(12, SZ * 0.42) + "px system-ui";
      g.textAlign = "center";
      g.lineWidth = 3;
      g.strokeStyle = "#000";
      g.strokeText(s, x, y - SZ * 0.62);
      g.fillStyle = "#fff";
      g.fillText(s, x, y - SZ * 0.62);
    });
  const o = cur && ua(cur.c, cur.r);
  if (o && !hid(o)) {
    g.fillStyle = "#000c";
    g.fillRect(0, h - 46, w, 46);
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.font = "bold 13px system-ui";
    g.fillText(
      UN[o.k].n + " · " + o.hp + "/10 · move " + UN[o.k].mv + " · range " + UN[o.k].r,
      w / 2,
      h - 27,
      w - 10,
    );
    g.font = "12px system-ui";
    g.fillText(tip(o.k), w / 2, h - 9, w - 10);
  }
}
function poly(c, s, a) {
  g.fillStyle = c;
  g.beginPath();
  for (let i = 0; i < a.length; i += 2) g[i ? "lineTo" : "moveTo"](a[i] * s, a[i + 1] * s);
  g.fill();
}
function shape(k, s, c, d) {
  const R = (f, x, y, w, h) => {
      g.fillStyle = f;
      g.fillRect(x * s, y * s, w * s, h * s);
    },
    O = (f, x, y, r) => dot(x * s, y * s, r * s, r * s, f),
    D = "#37474f",
    L = "#cfd8dc";
  if ("PNDYV".includes(k)) poly(k == "V" ? "#546e7a" : c, s, [-0.58, 0.04, 0.6, 0.04, 0.38, 0.3, -0.45, 0.3]);
  if (k == "P") {
    R(L, -0.2, -0.16, 0.3, 0.2);
    R(D, 0.12, -0.08, 0.3, 0.05);
  }
  if (k == "N") {
    R("#ffca28", 0.05, -0.45, 0.07, 0.5);
    R("#ffca28", 0.05, -0.45, 0.4, 0.06);
    R(D, 0.42, -0.4, 0.03, 0.22);
    R(L, -0.4, -0.16, 0.26, 0.2);
  }
  if (k == "D") {
    R(L, -0.25, -0.14, 0.45, 0.18);
    R(D, -0.05, -0.5, 0.05, 0.36);
    O(L, -0.02, -0.5, 0.09);
    O(D, -0.42, -0.04, 0.08);
    R(D, 0.2, -0.06, 0.28, 0.05);
  }
  if (k == "Y") {
    [-0.28, 0.22].forEach((x) => {
      O(D, x, -0.04, 0.14);
      R(D, x, -0.11, 0.36, 0.07);
    });
    R(L, -0.08, -0.36, 0.16, 0.4);
  }
  if (k == "V") {
    R(D, -0.66, -0.04, 1.34, 0.09);
    R(L, 0.15, -0.34, 0.18, 0.3);
    poly("#eceff1", s, [-0.45, -0.12, -0.1, -0.12, -0.3, -0.26]);
  }
  if (k == "Q") {
    dot(0, s * 0.12, s * 0.58, s * 0.17, D);
    R(D, -0.14, -0.2, 0.28, 0.28);
    R(L, 0, -0.42, 0.04, 0.24);
    R(c, -0.3, 0.08, 0.6, 0.06);
  }
  if (k == "Z") {
    R("#556b2f", -0.32, -0.3, 0.8, 0.14);
    O("#ef6c00", 0.5, -0.23, 0.09);
  }
  if (k == "E") {
    poly("#ffca28", s, [-0.18, -0.39, -0.11, -0.55, 0.11, -0.55, 0.18, -0.39]);
    R(L, 0.2, -0.25, 0.08, 0.52);
    R(L, 0.11, -0.37, 0.26, 0.13);
  }
  if (k == "R") {
    R(c, -0.45, -0.02, 0.9, 0.22);
    poly(d, s, [-0.25, -0.02, -0.15, -0.26, 0.12, -0.26, 0.26, -0.02]);
    O(D, -0.28, 0.26, 0.16);
    O(D, 0.28, 0.26, 0.16);
    R(L, -0.42, -0.52, 0.035, 0.52);
  }
  if (k == "L") {
    R(D, -0.4, 0.14, 0.8, 0.2);
    poly(c, s, [-0.42, 0.14, -0.28, -0.04, 0.3, -0.04, 0.46, 0.14]);
    O(d, -0.05, -0.08, 0.15);
    R(L, 0.05, -0.12, 0.42, 0.05);
  }
  if (k == "M") {
    R(L, 0.1, -0.05, 0.54, 0.08);
    R(d, -0.52, 0.06, 1.04, 0.11);
  }
  if (k == "J") {
    R(D, -0.5, 0.16, 1, 0.2);
    poly(c, s, [-0.48, 0.16, -0.38, -0.16, 0.02, -0.16, 0.5, 0.16]);
    R(d, -0.05, -0.09, 0.75, 0.11);
    R(D, 0.64, -0.12, 0.09, 0.17);
  }
  if (k == "F") {
    R(D, -0.45, 0.14, 0.9, 0.22);
    R(c, -0.38, -0.04, 0.76, 0.2);
    O(d, 0, -0.08, 0.18);
    g.save();
    g.rotate(-0.8);
    R(L, 0.05, -0.17, 0.58, 0.06);
    R(L, 0.05, -0.01, 0.58, 0.06);
    g.restore();
  }
  if (k == "W") {
    R(d, 0.18, -0.04, 0.26, 0.24);
    R(c, -0.48, 0.1, 0.9, 0.12);
    [-0.32, 0, 0.3].forEach((x) => O(D, x, 0.3, 0.11));
    g.save();
    g.rotate(-0.45);
    R("#546e7a", -0.45, -0.27, 0.72, 0.3);
    [0, 1, 2].forEach((i) => O("#ff7043", 0.27, -0.21 + i * 0.09, 0.045));
    g.restore();
  }
  if (k == "I") {
    poly(
      c,
      s,
      [
        0.56, 0, 0.12, -0.08, -0.22, -0.42, -0.31, -0.4, -0.18, -0.08, -0.42, -0.07, -0.53, -0.21, -0.5, 0.21,
        -0.42, 0.07, -0.18, 0.08, -0.31, 0.4, -0.22, 0.42, 0.12, 0.08,
      ],
    );
    O("#b3e5fc", 0.2, 0, 0.065);
  }
  if (k == "X") {
    poly(
      d,
      s,
      [
        0.44, 0, -0.12, -0.57, -0.35, -0.55, -0.2, -0.1, -0.52, -0.08, -0.52, 0.08, -0.2, 0.1, -0.35, 0.55,
        -0.12, 0.57,
      ],
    );
    O(c, 0.08, 0, 0.17);
    O(D, -0.14, -0.3, 0.075);
    O(D, -0.14, 0.3, 0.075);
    O("#b3e5fc", 0.28, 0, 0.06);
  }
}
function drawOrd() {
  if (!G) return;
  const l = NET
    ? stg == "wait"
      ? "Waiting…"
      : "Send orders"
    : !mode && p == 1
      ? "Done → Player 2"
      : "Execute round";
  if ($("en").textContent != l) $("en").textContent = l;
  if (stg != "plan" && stg != "wait") return;
  if (rl == "M")
    bfac().forEach((t) => {
      const [x, y] = ctr(t.c, t.r),
        r0 = Math.max(SZ * 0.26, 10);
      g.fillStyle = "#ffd54f";
      g.strokeStyle = "#000";
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(x + SZ * 0.55, y - SZ * 0.55, r0, 0, 7);
      g.fill();
      g.stroke();
      g.fillStyle = "#000";
      g.font = "bold " + r0 * 1.5 + "px system-ui";
      g.textAlign = "center";
      g.fillText("+", x + SZ * 0.55, y - SZ * 0.55 + r0 * 0.5);
    });
  ord[p].forEach((q) => {
    if (q.t == "m") {
      const pt = [ctr(q.u.c, q.u.r), ...q.path.map(([c, r]) => ctr(c, r))];
      g.strokeStyle = "#4fc3f7";
      g.lineWidth = 3;
      g.setLineDash([6, 4]);
      g.beginPath();
      pt.forEach((z, i) => g[i ? "lineTo" : "moveTo"](z[0], z[1]));
      g.stroke();
      g.setLineDash([]);
      const z = pt[pt.length - 1];
      g.fillStyle = "#4fc3f7aa";
      g.beginPath();
      g.arc(z[0], z[1], SZ * 0.22, 0, 7);
      g.fill();
    } else if (q.t == "a") {
      const a = ctr(q.u.c, q.u.r),
        b = ctr(q.e.c, q.e.r);
      g.strokeStyle = "#ff5252";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.moveTo(b[0] + SZ * 0.4, b[1]);
      g.arc(b[0], b[1], SZ * 0.4, 0, 7);
      g.moveTo(b[0] - SZ * 0.55, b[1]);
      g.lineTo(b[0] + SZ * 0.55, b[1]);
      g.moveTo(b[0], b[1] - SZ * 0.55);
      g.lineTo(b[0], b[1] + SZ * 0.55);
      g.stroke();
    } else {
      const [x, y] = ctr(q.c, q.r);
      g.fillStyle = "#ffd54f";
      g.font = "bold " + SZ * 0.5 + "px system-ui";
      g.textAlign = "center";
      g.fillText("+" + UN[q.k].n.split(" ")[0], x, y + SZ * 0.9);
    }
  });
}
function land(x, y, w, h, t) {
  const C = {
    ".": ["#9ccc65", "#689f38", "Plains"],
    f: ["#6a9a45", "#33691e", "Forest"],
    m: ["#bcaaa4", "#8d6e63", "Mountains"],
    c: ["#b0bec5", "#78909c", "City"],
    F: ["#bcaaa4", "#6d4c41", "Factory"],
    P: ["#4fc3f7", "#0277bd", "Harbor"],
    "~": ["#4fc3f7", "#0288d1", "Shallow water"],
    d: ["#1565c0", "#0a2f5c", "Deep water"],
    O: ["#1976d2", "#0d3c6e", "Oil rig"],
  }[t];
  g.fillStyle = gr(x + w / 2, y + h / 2, h / 2, C[0], C[1]);
  g.fillRect(x, y, w, h);
  for (let i = 0; i < 14; i++) {
    const X = x + ((i * 0.618) % 1) * w,
      Y = y + ((((i * 5) % 14) + 0.6) / 15) * h;
    g.lineWidth = 2;
    if (t == "f") {
      g.fillStyle = "#1b5e20";
      g.beginPath();
      g.moveTo(X, Y - 16);
      g.lineTo(X + 11, Y + 8);
      g.lineTo(X - 11, Y + 8);
      g.fill();
    } else if (t == "m") pk(X, Y + 14, 34, 36);
    else if ("~dOP".includes(t)) {
      g.strokeStyle = "#fff6";
      g.beginPath();
      g.arc(X, Y, 9, 0.3, 2.8);
      g.stroke();
    } else if ("cF".includes(t)) {
      if (i < 8) {
        g.fillStyle = t == "F" ? "#5d4037" : "#eceff1";
        g.fillRect(X - 9, Y - 12, 18, 24);
        g.fillStyle = "#ffb300";
        g.fillRect(X - 4, Y - 6, 5, 6);
      }
    } else {
      g.strokeStyle = "#33691e99";
      g.beginPath();
      g.moveTo(X - 4, Y - 7);
      g.lineTo(X, Y);
      g.lineTo(X + 4, Y - 7);
      g.stroke();
    }
  }
  if (t == "P") {
    g.fillStyle = "#8d6e63";
    g.fillRect(x, y + h * 0.78, w, h * 0.1);
  }
  if (t == "O") {
    g.fillStyle = "#90a4ae";
    g.fillRect(x + w * 0.1, y + h * 0.72, w * 0.8, h * 0.08);
    g.fillStyle = "#5d4037";
    [0.18, 0.5, 0.78].forEach((a) => g.fillRect(x + w * a, y + h * 0.8, 10, h * 0.2));
  }
  if (NT) {
    g.fillStyle = "#00101f88";
    g.fillRect(x, y, w, h);
  }
  g.fillStyle = "#fff";
  g.font = "12px system-ui";
  g.textAlign = "left";
  g.fillText(C[2], x + 10, y + 16);
}
function duelCore(a, d, n, q, h0, d1, a0, a1) {
  const ds = dist(a, d),
    bA = a.p == 1,
    L = h0 - d1,
    M = a0 - a1,
    mkU = (u, X, Y, f) => ({
      k: u.k,
      p: u.p,
      f,
      c: 0,
      r: 0,
      ox: X - OX,
      oy: Y - OY,
      m: 0,
      a: 0,
      hp: 10,
      x: 0,
      mini: 1,
    });
  return {
    a: performance.now(),
    d: 3000,
    duel: 1,
    f: (g, k) => {
      const T = k * 3000,
        w = cv.clientWidth,
        h = cv.clientHeight,
        pw = Math.min(w * 0.92, 560),
        ph = Math.min(h * 0.86, 560),
        px = (w - pw) / 2,
        py = (h - ph) / 2,
        half = ph * (ds > 1 ? 0.27 : 0.17),
        cell = Math.min((pw * 0.8) / 5.2, (ph * 0.2) / 2.2),
        S0 = SZ,
        cx = w / 2,
        sl = Math.max(0, 1 - T / 400),
        topY = py + ph * 0.5 - half - sl * ph * 0.5,
        botY = py + ph * 0.5 + half + sl * ph * 0.5,
        pos = (bt, i) => [
          cx + ((i % 5) - 2) * cell * 1.05,
          (bt ? botY : topY) + (bt ? 1 : -1) * (((i / 5) | 0) - 0.5) * cell,
        ],
        vanD = T < 800 ? 0 : Math.min(L, (((T - 800) / 60) | 0) + 1),
        vanA = T < 800 ? 0 : Math.min(M, (((T - 800) / 60) | 0) + 1);
      g.fillStyle = "#000b";
      g.fillRect(0, 0, w, h);
      g.save();
      g.beginPath();
      g.roundRect(px, py, pw, ph, 16);
      g.clip();
      const tt = (u) => tl(u.c, u.r).t;
      land(px, py, pw, ph / 2, tt(bA ? d : a));
      land(px, py + ph / 2, pw, ph / 2, tt(bA ? a : d));
      g.fillStyle = "#0006";
      g.fillRect(px, py + ph / 2 - 2, pw, 4);
      g.restore();
      if (ds > 1) {
        const by = py + ph * 0.5,
          bh = ph * 0.018 + ds * ph * 0.01,
          x0 = px + pw * 0.08,
          bw = pw * 0.84;
        g.fillStyle = "#1b262c";
        g.beginPath();
        g.moveTo(x0, by - bh);
        for (let i = 1; i <= 24; i++) g.lineTo(x0 + (bw * i) / 24, by - bh - (i % 2 ? bh * 0.7 : 0));
        g.lineTo(x0 + bw, by + bh);
        for (let i = 23; i >= 0; i--) g.lineTo(x0 + (bw * i) / 24, by + bh + (i % 2 ? bh * 0.7 : 0));
        g.closePath();
        g.fill();
        g.fillStyle = "#cfd8dc";
        g.font = "bold 12px system-ui";
        g.textAlign = "center";
        g.fillText("range " + ds, cx, by + 4);
      }
      const side = (u, cnt, bt, t0) => {
        SZ = cell * 0.9;
        try {
          for (let i = 0; i < cnt; i++) {
            const [X, Y] = pos(bt, i);
            unit(
              mkU(
                u,
                X,
                Y +
                  Math.sin(T / 130 + i * 1.7) * cell * 0.03 +
                  (T > t0 + i * 60 && T < t0 + i * 60 + 150 ? (bt ? 1 : -1) * cell * 0.14 : 0),
                bt ? 1 : -1,
              ),
              T,
            );
          }
        } finally {
          SZ = S0;
        }
      };
      side(d, h0 ? h0 - vanD : 1, !bA, q ? 400 : 1e9);
      side(a, a0 - vanA, bA, 400);
      const vol = (u, cnt, fb, tb, tc, t0) => {
        for (let i = 0; i < cnt; i++) {
          const s = t0 + i * 60,
            [X1, Y1] = pos(fb, i);
          if (T > s && T < s + 300) {
            const z = (T - s) / 300,
              [X2, Y2] = pos(tb, (i * 3) % tc),
              x = X1 + (X2 - X1) * z,
              y = Y1 + (Y2 - Y1) * z - ("AWY".includes(u.k) ? Math.sin(z * Math.PI) * cell * 1.6 : 0);
            g.fillStyle = "#ffe082";
            g.beginPath();
            g.arc(x, y, cell * 0.07 + 2, 0, 7);
            g.fill();
            g.strokeStyle = "#ff8f00aa";
            g.lineWidth = 2;
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x - (X2 - X1) * 0.08, y - (Y2 - Y1) * 0.08);
            g.stroke();
          }
          if (T > s && T < s + 90) {
            g.fillStyle = "#fff59d";
            g.beginPath();
            g.arc(X1, Y1 + (fb ? -1 : 1) * cell * 0.45, cell * 0.12, 0, 7);
            g.fill();
          }
        }
      };
      if (NT) {
        g.shadowColor = "#ffab00";
        g.shadowBlur = 14;
      }
      vol(a, a0, bA, !bA, h0 || 1, 400);
      if (q) vol(d, h0 || 1, !bA, bA, a0, 400);
      g.shadowBlur = 0;
      const bm2 = (bt, i, t0) => {
        const z2 = (T - t0 - 150) / 900;
        if (z2 > 0 && z2 < 1) {
          const [X, Y] = pos(bt, i);
          dot(
            X + z2 * cell * 0.2,
            Y - z2 * cell * 0.8,
            cell * (0.15 + z2 * 0.25),
            cell * (0.15 + z2 * 0.25),
            `rgba(80,80,80,${0.55 * (1 - z2)})`,
          );
        }
        if (T > t0 && T < t0 + 350) {
          const z = (T - t0) / 350,
            [X, Y] = pos(bt, i);
          for (let j = 0; j < 6; j++) {
            g.fillStyle = `hsla(${45 - z * 45},95%,${60 - z * 30}%,${1 - z})`;
            g.beginPath();
            g.arc(
              X + Math.cos(j) * z * cell * 0.5,
              Y + Math.sin(j) * z * cell * 0.5,
              cell * 0.14 * (1 - z) + 2,
              0,
              7,
            );
            g.fill();
          }
        }
      };
      for (let m = 0; m < L; m++) bm2(!bA, h0 - 1 - m, 800 + m * 60);
      for (let m = 0; m < M; m++) bm2(bA, a0 - 1 - m, 800 + m * 60);
      g.font = "bold 13px system-ui";
      g.fillStyle = "#fff";
      g.strokeStyle = "#000";
      g.lineWidth = 3;
      g.textAlign = "center";
      const lab = (u, cnt, bt) => {
        const s =
            UN[u.k].n +
            " " +
            (u == d && !h0 ? "destroyed – last volley" : cnt + "/10") +
            (st(u) ? " " + "★".repeat(st(u)) : ""),
          y = bt ? botY + cell * 1.25 : topY - cell * 1.0;
        g.strokeText(s, cx, y);
        g.fillText(s, cx, y);
      };
      lab(d, h0 - vanD, !bA);
      lab(a, a0 - vanA, bA);
      const pop = (s, bt, t0, c) => {
        if (T > t0 && T < t0 + 600) {
          g.globalAlpha = 1 - (T - t0) / 600;
          g.font = "bold 24px system-ui";
          const y = (bt ? botY : topY) - (T - t0) / 20;
          g.strokeText(s, cx, y);
          g.fillStyle = c;
          g.fillText(s, cx, y);
          g.globalAlpha = 1;
        }
      };
      pop("-" + n, !bA, 900, "#fff");
      if (q) pop("-" + q, bA, 900, "#ffab91");
    },
  };
}
function glow(x, y, r, c) {
  const q = g.createRadialGradient(x, y, 0, x, y, r);
  q.addColorStop(0, c);
  q.addColorStop(1, "#0000");
  g.fillStyle = q;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
}
function dot(x, y, rx, ry, c) {
  g.fillStyle = c;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, 7);
  g.fill();
}
function duelFx(...A) {
  const o = duelCore(...A),
    f = o.f,
    n = A[2],
    q = A[3];
  o.f = (g, k) => {
    const T = k * 3000,
      m = T > 800 && T < 1200 ? n + q : 0;
    g.save();
    if (m) g.translate(Math.sin(T * 0.9) * m * 0.8, Math.cos(T * 1.3) * m * 0.6);
    f(g, k);
    g.restore();
  };
  return o;
}
