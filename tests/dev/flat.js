// Einfachster Ersatz für die Darstellung (Bauplan §17), damit Oberfläche und Menüs ohne 3D entwickelt und
// geprüft werden können. Zeichnet die Karte flach über Mini, bewegt sich, trifft Felder, spielt Ereignisse als Pausen ab.
const View = (() => {
  let cv = null,
    g = null,
    W = 1,
    H = 1,
    V = null,
    who = 1,
    mk = null,
    S = { x: 10, z: 10, k: 34 };
  const off = document.createElement("canvas"),
    icons = new Map(),
    wait = (ms) => new Promise((r) => setTimeout(r, ms / Math.max(1, Game.rush ? 40 : Game.rate || 1))),
    at = (x, z) => [W / 2 + (x - S.x) * S.k, H / 2 + (z - S.z) * S.k];
  const mid = () => V && ([S.x, S.z] = Hex.pos(V.W / 2, V.H / 2));
  function paint() {
    if (!V || !g) return;
    const w = Math.round(Hex.X * (V.W + 0.5) * S.k),
      h = Math.round((1.5 * (V.H - 1) + 2) * S.k);
    Mini.draw(off, V, { w, h, viewer: who });
    g.fillStyle = "#0a1722";
    g.fillRect(0, 0, W, H);
    const [x, y] = at(-Hex.X / 2, -1);
    g.drawImage(off, x, y);
    const hex = (i, col, line) => {
      const [a, b] = at(...Hex.pos(i % V.W, (i / V.W) | 0));
      g.beginPath();
      for (let n = 0; n < 6; n++) g[n ? "lineTo" : "moveTo"](a + Math.sin((n * Math.PI) / 3) * S.k * 0.96, b + Math.cos((n * Math.PI) / 3) * S.k * 0.96);
      g.closePath();
      g[line ? "strokeStyle" : "fillStyle"] = col;
      g[line ? "stroke" : "fill"]();
    };
    if (mk) {
      for (const a of mk.areas) {
        const c = Tags.AREA[a.kind];
        g.globalAlpha = c.a;
        a.hex.forEach((i) => hex(i, c.fill));
        g.globalAlpha = 1;
      }
      for (const l of mk.lines) {
        g.strokeStyle = Tags.LINE[l.kind];
        g.lineWidth = 3;
        g.beginPath();
        l.path.forEach(([c, r], i) => g[i ? "lineTo" : "moveTo"](...at(...Hex.pos(c, r))));
        g.stroke();
      }
      g.lineWidth = 2;
      if (mk.sel) hex(mk.sel.r * V.W + mk.sel.c, "#fff", 1);
      if (mk.hov) hex(mk.hov.r * V.W + mk.hov.c, "#d8a54a", 1);
    }
  }
  return {
    kind: "2d",
    init(c) {
      cv = c;
      g = c.getContext("2d");
      return true;
    },
    resize(w, h) {
      cv.width = W = w;
      cv.height = H = h;
    },
    load(v, p) {
      V = v;
      who = p;
      mid();
    },
    sync(v, p) {
      V = v;
      who = p;
    },
    frame: paint,
    marks: (o) => (mk = o),
    play: (e) => wait({ fight: 700, move: 450, tide: 900, power: 900, die: 250, cap: 350, spawn: 300 }[e.e] || 0),
    pick(x, y) {
      if (!V) return null;
      const h = Hex.from(S.x + (x - W / 2) / S.k, S.z + (y - H / 2) / S.k);
      return h.c >= 0 && h.r >= 0 && h.c < V.W && h.r < V.H ? h : null;
    },
    project(c, r, up = 0) {
      const [x, y] = at(...Hex.pos(c, r));
      return [x, y - up * S.k];
    },
    icon(k, p, size) {
      const id = [k, p, size].join();
      if (!icons.has(id)) {
        const c = document.createElement("canvas"),
          x = c.getContext("2d");
        c.width = c.height = size;
        x.fillStyle = ["#8a8474", "#2478ba", "#cf3f29"][p];
        x.fillRect(size * 0.12, size * 0.42, size * 0.76, size * 0.3);
        x.fillRect(size * 0.34, size * 0.24, size * 0.32, size * 0.2);
        x.fillStyle = "#fff";
        x.font = `700 ${size * 0.26}px Bahnschrift, sans-serif`;
        x.textAlign = "center";
        x.fillText(k, size / 2, size * 0.66);
        icons.set(id, c);
      }
      return icons.get(id);
    },
    ear: () => ({ pan: 0, gain: 1 }),
    rect() {
      const a = W / 2 / S.k,
        b = H / 2 / S.k;
      return [[S.x - a, S.z - b], [S.x + a, S.z - b], [S.x + a, S.z + b], [S.x - a, S.z + b]];
    },
    cam: {
      to: (c, r) => ([S.x, S.z] = Hex.pos(c, r)),
      pan: (dx, dy) => ((S.x -= dx / S.k), (S.z -= dy / S.k)),
      shift: (dx, dy) => ((S.x -= dx / S.k), (S.z -= dy / S.k)),
      zoom: (f) => (S.k = Math.max(12, Math.min(80, S.k * f))),
      turn() {},
      tilt() {},
      home() {
        const h = V.G.find((t) => t.t == "H" && t.o == (who || 1));
        h && ([S.x, S.z] = Hex.pos(h.c, h.r));
      },
      all() {
        S.k = Math.min(W / (Hex.X * (V.W + 0.5)), H / (1.5 * V.H + 0.5));
        mid();
      },
      state: () => ({ ...S }),
      restore: (s) => Object.assign(S, s),
    },
  };
})();
