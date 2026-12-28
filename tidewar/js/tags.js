// Schilder über der Karte: Lebenspunkte, Rang, Zustände, aufsteigende Zahlen. Eigene 2D-Leinwand (#tags)
// über dem Bild, gleich für 3D- und 2D-Darstellung. Dazu die Farben der Feldmarkierungen für beide.
const Tags = (() => {
  // Feldmarkierungen aus Game.marks(): Fläche (Farbe, Deckkraft) und Rand; dash: gestrichelt, denn dort ist etwas zu tun, aber
  // nicht unbedingt hinzukommen
  const AREA = {
    go: { fill: "#5cb9ee", a: 0.22, edge: "#c4e9ff" },
    board: { fill: "#7fe0a0", a: 0.42, edge: "#b9ffcf" },
    unload: { fill: "#7fe0a0", a: 0.36, edge: "#b9ffcf" },
    range: { fill: "#ff7a5c", a: 0.08, edge: "#ff8f73" },
    hit: { fill: "#ff3b22", a: 0.46, edge: "#ffb09c" },
    foe: { fill: "#ffb347", a: 0.2, edge: "#ffc976" },
    aim: { fill: "#ffcf4a", a: 0.42, edge: "#fff0b0" },
    site: { fill: "#d8a54a", a: 0.4, edge: "#ffe2a0" },
    zone1: { fill: "#ffd36b", a: 0.1, edge: "#ffd98a", dash: 1 },
    zone2: { fill: "#ff8d73", a: 0.12, edge: "#ffb7a5", dash: 1 },
    danger1: { fill: "#e2523a", a: 0.13 },
    danger2: { fill: "#e2523a", a: 0.25 },
    danger3: { fill: "#c22a18", a: 0.4 },
  };
  const LINE = { move: "#bfe9ff", board: "#a6f5c0", unload: "#a6f5c0", attack: "#ff6a4d" };
  const POP = { hit: "#fff4e6", big: "#ffd9c2", heal: "#a4f0b4", gold: "#ffd980", cp: "#ffe9a8", info: "#efe5cf", bad: "#ff9a85" };
  // Vereinfachte Farben bei Rot-Grün-Schwäche: Blau gegen Orange
  const COL = () => (Save.get("cb") ? ["#a9a08c", "#3e9bdc", "#f0a030"] : ["#b8a7c9", "#3e9bdc", "#e2523a"]);
  let cv = null,
    g = null,
    pops = [],
    shun = [], // [x0, y0, x1, y1] Instrumente, unter denen kein Text verschwinden soll
    W = 0,
    H = 0,
    dpr = 1;
  const FONT = (px, w = 700) => `${w} ${px}px Bahnschrift, "DIN Alternate", "Roboto Condensed", "Arial Narrow", sans-serif`;
  function init(c) {
    cv = c;
    g = c.getContext("2d");
  }
  function size(w, h, d) {
    W = w;
    H = h;
    dpr = Math.min(2, d);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  /** Aufsteigender Text am Weltort. at: () => [x, y, Punkte je Feld] oder null (hinter der Kamera). */
  function pop(at, text, kind = "info", o = {}) {
    const p = { at, text: String(text), col: POP[kind] || kind, big: o.big ? 1 : 0, t: -(o.wait || 0) / 1000, ms: o.ms || 1.25 };
    pops.push(p);
    if (pops.length > 60) pops.shift();
  }
  const clear = () => (pops = []);

  // Kleine Zeichen, gezeichnet statt Schriftzeichen, damit sie überall gleich aussehen
  const sign = {
    dig(x, y, s, n) {
      g.strokeStyle = "#e8d9ae";
      g.lineWidth = s * 0.16;
      for (let i = 0; i < n; i++) {
        g.beginPath();
        g.arc(x, y + s * 0.55 - i * s * 0.32, s * 0.55, Math.PI * 1.15, Math.PI * 1.85);
        g.stroke();
      }
    },
    star(x, y, s) {
      g.fillStyle = "#ffd980";
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 - Math.PI / 2,
          r = s * (i % 2 ? 0.24 : 0.55);
        g[i ? "lineTo" : "moveTo"](x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      g.fill();
    },
    stun(x, y, s) {
      g.strokeStyle = "#8fe9ff";
      g.lineWidth = s * 0.18;
      g.beginPath();
      g.moveTo(x + s * 0.15, y - s * 0.55);
      g.lineTo(x - s * 0.2, y);
      g.lineTo(x + s * 0.2, y);
      g.lineTo(x - s * 0.15, y + s * 0.55);
      g.stroke();
    },
    wave(x, y, s) {
      g.strokeStyle = "#8fd3ff";
      g.lineWidth = s * 0.18;
      for (const d of [-0.2, 0.25]) {
        g.beginPath();
        g.moveTo(x - s * 0.55, y + d * s);
        g.quadraticCurveTo(x - s * 0.27, y + d * s - s * 0.35, x, y + d * s);
        g.quadraticCurveTo(x + s * 0.27, y + d * s + s * 0.35, x + s * 0.55, y + d * s);
        g.stroke();
      }
    },
    ground(x, y, s) {
      g.strokeStyle = "#ffc27a";
      g.lineWidth = s * 0.18;
      g.beginPath();
      g.moveTo(x, y - s * 0.5);
      g.lineTo(x, y + s * 0.25);
      g.moveTo(x - s * 0.5, y + s * 0.45);
      g.lineTo(x + s * 0.5, y + s * 0.45);
      g.stroke();
      g.beginPath();
      g.arc(x, y - s * 0.05, s * 0.42, 0.3, 2.84);
      g.stroke();
    },
    load(x, y, s, n) {
      g.fillStyle = "#efe5cf";
      for (let i = 0; i < n; i++) g.fillRect(x - s * 0.5 + i * s * 0.6, y - s * 0.3, s * 0.45, s * 0.6);
    },
  };
  // Der Cursor ohne Maus (geteilter Bildschirm): Klammern in den Ecken des Felds, hell mit dunklem Saum. An ihm hängt dort
  // alles; auf den Boden gezeichnet ginge er im Wald und auf Schnee unter
  const RIM = Array.from({ length: 6 }, (_, i) => [Math.cos(((2 * i + 1) * Math.PI) / 6), Math.sin(((2 * i + 1) * Math.PI) / 6)]),
    CUR = ["#fff6dc", "#b4ecff", "#ff8a6b", "#c3beb2"]; // wie Game.marks().hovKind
  let spot = null, // sein Feld
    leap = 0, // so weit greift er noch aus, bis er sich ums neue Feld schließt
    age = 0;
  /** o: { c, r, kind, dim (tritt zurück), at(x, z) → [x, y] auf dem Bildschirm oder null } */
  function cursor(dt, o) {
    if (!spot || spot.c != o.c || spot.r != o.r) {
      leap = Tween.calm() || !spot ? 0 : Hex.dist(spot, o) > 1 ? 0.7 : 0.16;
      age = 0;
      spot = { c: o.c, r: o.r };
    }
    age += dt;
    const [x, z] = Hex.pos(o.c, o.r),
      k = 0.94 + leap * (1 - Math.min(1, age / 0.18)) ** 2,
      P = RIM.map(([a, b]) => o.at(x + a * k, z + b * k));
    if (!P.every((p) => p)) return;
    const w = Math.max(2, Math.min(4.5, Math.hypot(P[0][0] - P[3][0], P[0][1] - P[3][1]) * 0.022));
    g.globalAlpha = o.dim ? 0.45 : 1;
    g.beginPath();
    P.forEach(([a, b], i) => {
      const [c, d] = P[(i + 5) % 6],
        [e, f] = P[(i + 1) % 6];
      g.moveTo(a + (c - a) * 0.26, b + (d - b) * 0.26);
      g.lineTo(a, b);
      g.lineTo(a + (e - a) * 0.26, b + (f - b) * 0.26);
    });
    g.lineWidth = w + 3;
    g.strokeStyle = "rgba(10,23,34,.85)";
    g.stroke();
    g.lineWidth = w;
    g.strokeStyle = CUR[o.kind] || CUR[0];
    g.stroke();
    g.globalAlpha = 1;
  }
  /**
   * Zeichnet alle Schilder. at(u) liefert [x, y, s]: Punkt über der Einheit in CSS-Punkten und Feldgröße in
   * Punkten, oder null, wenn sie nicht zu sehen ist. cur: siehe cursor().
   */
  function draw(dt, V, units, at, cur) {
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.lineCap = g.lineJoin = "round";
    g.textAlign = "center";
    g.textBaseline = "middle";
    if (cur) cursor(dt, cur);
    else spot = null;
    const C = COL(),
      all = V ? units : [];
    for (const u of all) {
      const q = at(u);
      if (!q) continue;
      const [x, y, s0] = q,
        s = Math.max(15, Math.min(30, s0 * 0.42)),
        mh = Rules.mhp(u),
        hp = Math.max(0, Math.ceil(u.hp)),
        st = Rules.stars(u);
      if (s0 < 13) continue;
      // Lebenspunkte: nur wenn verletzt; sonst ein kleiner Punkt in Spielerfarbe
      if (hp < mh) {
        const t = String(hp),
          w = s * (t.length > 1 ? 1.25 : 0.95);
        g.fillStyle = "rgba(10,23,34,.88)";
        g.beginPath();
        g.roundRect(x - w / 2, y - s / 2, w, s, 2);
        g.fill();
        g.fillStyle = C[u.p];
        g.fillRect(x - w / 2, y + s / 2 - 2.5, (w * u.hp) / mh, 2.5);
        g.fillStyle = hp <= mh * 0.3 ? "#ff9a85" : hp <= mh * 0.6 ? "#ffd980" : "#efe5cf";
        g.font = FONT(s * 0.78);
        g.fillText(t, x, y - s * 0.02);
      } else if (s0 > 20) {
        g.fillStyle = C[u.p];
        g.strokeStyle = "rgba(10,23,34,.85)";
        g.lineWidth = 1.5;
        g.beginPath();
        const r = s * 0.17;
        if (u.p == 2) {
          g.moveTo(x, y - r * 1.4);
          g.lineTo(x + r * 1.4, y);
          g.lineTo(x, y + r * 1.4);
          g.lineTo(x - r * 1.4, y);
          g.closePath();
        } else g.arc(x, y, r, 0, 7);
        g.stroke();
        g.fill();
      }
      // Rang links, Zustände rechts
      g.save();
      g.shadowColor = "rgba(0,0,0,.9)";
      g.shadowBlur = 3;
      const b = s * 0.52;
      for (let i = 0; i < st; i++) sign.star(x - s * 0.85 - i * b * 0.62, y, b);
      let k = x + s * 0.95;
      const put = (f, ...a) => {
        sign[f](k, y, b, ...a);
        k += b * 1.35;
      };
      if (Rules.stunned(V, u)) put("stun");
      if (Rules.swamped(V, u)) put("wave");
      if (Rules.aground(V, u)) put("ground");
      if (u.dig) put("dig", u.dig);
      if (UN[u.k].carry && (!Game.viewer || u.p == Game.viewer)) {
        const n = Rules.cargo(V, u).length;
        if (n) put("load", n);
      }
      g.restore();
      if (u.nm && s0 > 34) {
        g.font = FONT(s * 0.5, 600);
        g.lineWidth = 3;
        g.strokeStyle = "rgba(10,23,34,.8)";
        g.strokeText(u.nm, x, y - s * 0.95);
        g.fillStyle = "#ffd980";
        g.fillText(u.nm, x, y - s * 0.95);
      }
    }
    rise(dt);
  }
  /** Aufsteigende Texte. Der jüngste steht an seinem Ort; ältere, die er träfe, rücken nach oben und bleiben lesbar. Wo oben
      die Oberfläche steht, rücken sie nach unten. */
  function rise(dt) {
    pops = pops.filter((p) => (p.t += dt) < p.ms);
    const L = [];
    for (let i = pops.length - 1; i >= 0; i--) {
      const p = pops[i],
        q = p.t >= 0 && p.at();
      p.box = null;
      if (!q) continue;
      const k = p.t / p.ms,
        size = (p.big ? 34 : 21) * Math.max(0.72, Math.min(1, (q[2] || 60) / 56)),
        s = size * (k < 0.12 ? 0.6 + (k / 0.12) * 0.55 : 1.15 - Math.min(0.15, (k - 0.12) * 0.6));
      if (!p.w) {
        g.font = FONT(100);
        p.w = g.measureText(p.text).width / 100;
      }
      const w = (p.w * size) / 2 + 3, // halbe Breite und Höhe
        h = size * 0.46,
        x = Math.max(w + 4, Math.min(W - w - 4, q[0])),
        y = q[1] - 14 - (1 - (1 - k) ** 2) * 34,
        lid = Math.max(0, ...shun.filter((b) => x + w > b[0] && x - w < b[2]).map((b) => b[3] + 3)) + h,
        hit = (v) => L.find((o) => Math.abs(o.x - x) < o.w + w && Math.abs(o.y - v) < o.h + h);
      // Wer an seinem Platz niemanden stört, bleibt dort, auch wenn der Grund zum Ausweichen vorbei ist
      let to = y + (p.off || 0),
        o;
      if (p.off == null || to < lid || hit(to)) {
        for (to = y; (o = hit(to)); ) to = o.y - o.h - h - 1;
        if (to < lid) for (to = Math.max(y, lid); (o = hit(to)); ) to = o.y + o.h + h + 1;
      }
      p.off = p.off == null ? to - y : p.off + (to - y - p.off) * Math.min(1, dt * 16);
      L.push({ x, y: to, w, h });
      p.box = [x, y + p.off, w, h, s, k > 0.7 ? (1 - k) / 0.3 : 1];
    }
    for (const p of pops) {
      if (!p.box) continue;
      const [x, y, , , s, a] = p.box;
      g.globalAlpha = a;
      g.font = FONT(s);
      g.lineWidth = s * 0.22;
      g.strokeStyle = "rgba(10,23,34,.85)";
      g.strokeText(p.text, x, y);
      g.fillStyle = p.col;
      g.fillText(p.text, x, y);
    }
    g.globalAlpha = 1;
  }
  /** Die sichtbaren Texte mit ihrem Platz: [Text, Mitte x, Mitte y, halbe Breite, halbe Höhe] (für Tests). */
  const shown = () => pops.filter((p) => p.box).map((p) => [p.text, ...p.box.slice(0, 4)]);
  /** Rechtecke [x0, y0, x1, y1] der Oberfläche am oberen Bildrand, unter denen aufsteigende Texte bleiben. */
  const avoid = (l) => (shun = l);
  return { AREA, LINE, COL, init, size, pop, avoid, shown, clear, draw, FONT };
})();
