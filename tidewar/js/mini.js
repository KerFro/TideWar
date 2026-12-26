// Übersichtskarte im Stil einer Seekarte: Vorschau im Menü, kleine Karte im Spiel.
// Watt grün, Untiefen blau, Tiefe hell, Land gelblich – wie auf echten Seekarten.
const Mini = (() => {
  const C = {
    deep: "#dfe8e4",
    shoal: "#a8ccd6",
    dry: "#aebf93",
    sand: "#ecdcaa",
    land: "#dcc88f",
    wood: "#8f9f62",
    rock: "#8d7a5a",
    ink: "#2b3a40",
    road: "#a98f5c",
  };
  const own = (p) => (p == 2 && Save.get("cb") ? "#c47300" : ["#8a8474", "#2478ba", "#cf3f29"][p]);
  const mem = new WeakMap(); // Leinwand -> gezeichneter Untergrund
  /** Macht aus einer Karte (Maps/Gen) einen zeichenbaren Stand. */
  const of = (M) => ({ W: M.w, H: M.h, G: M.T, U: M.U || [], biome: M.biome });
  /** Maßstab und Rand für w × h Punkte. */
  function fit(S, w, h) {
    const gw = Hex.X * (S.W + 0.5),
      gh = 1.5 * (S.H - 1) + 2,
      k = Math.min(w / gw, h / gh);
    return { k, x: (w - gw * k) / 2 + (Hex.X / 2) * k, y: (h - gh * k) / 2 + k };
  }
  const hexPath = (g, x, y, r) => {
    for (let i = 0; i < 6; i++) {
      const a = ((60 * i - 30) * Math.PI) / 180;
      g[i ? "lineTo" : "moveTo"](x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    g.closePath();
  };
  function ground(S, w, h, lvl) {
    const cv = document.createElement("canvas"),
      g = cv.getContext("2d"),
      { k, x, y } = fit(S, w, h),
      at = (t) => {
        const [a, b] = Hex.pos(t.c, t.r);
        return [x + a * k, y + b * k];
      },
      // Vereinigte Fläche mit runden Ecken; grow lässt sie über den Feldrand wachsen
      blob = (f, col, grow) => {
        g.beginPath();
        for (const t of S.G) if (f(t)) hexPath(g, ...at(t), k * 0.99);
        g.fillStyle = g.strokeStyle = col;
        g.lineJoin = "round";
        g.lineWidth = Math.max(0.1, grow * k);
        g.stroke();
        g.fill();
      };
    cv.width = w;
    cv.height = h;
    const wet = (t) => "~dO".includes(t.t),
      dry = (t) => t.t == "~" && t.fl;
    g.fillStyle = C.deep;
    // Kartenblatt nur dort, wo Felder sind
    blob(() => true, C.deep, 0.1);
    g.globalCompositeOperation = "source-atop";
    blob((t) => t.t != "d", C.ink, 0.62);
    blob((t) => t.t != "d", C.shoal, 0.5);
    blob((t) => dry(t) || (t.t == "b" && lvl > 0), C.dry, 0.16);
    blob((t) => !wet(t) && (t.t != "b" || lvl <= 0), C.ink, 0.26 + 1.6 / k);
    blob((t) => !wet(t) && (t.t != "b" || lvl <= 0), C.sand, 0.26);
    blob((t) => !wet(t) && t.t != "b", C.land, 0.06);
    if (lvl < 0) blob(dry, C.dry, 0.05);
    // Straßen
    g.strokeStyle = C.road;
    g.lineWidth = Math.max(0.7, k * 0.16);
    g.lineCap = "round";
    g.beginPath();
    for (const t of S.G)
      for (let d = 0; d < 3; d++)
        if ((t.rd >> d) & 1) {
          const [a, b] = at(t),
            [i, j] = Hex.DIR[t.r & 1][d],
            [u, v] = at({ c: t.c + i, r: t.r + j });
          g.moveTo(a, b);
          g.lineTo(u, v);
        }
    g.stroke();
    // Wald und Gebirge als Kartenzeichen
    for (const t of S.G) {
      const [a, b] = at(t);
      if (t.t == "f") {
        g.fillStyle = C.wood;
        for (const [i, j, r] of [[-0.35, 0.2, 0.3], [0.3, 0.28, 0.27], [0, -0.3, 0.34]]) {
          g.beginPath();
          g.arc(a + i * k, b + j * k, r * k, 0, 7);
          g.fill();
        }
      }
      if (t.t == "m") {
        g.fillStyle = C.rock;
        g.beginPath();
        g.moveTo(a - 0.62 * k, b + 0.45 * k);
        g.lineTo(a - 0.05 * k, b - 0.62 * k);
        g.lineTo(a + 0.62 * k, b + 0.45 * k);
        g.fill();
        g.fillStyle = "#f4ecd6";
        g.beginPath();
        g.moveTo(a - 0.24 * k, b - 0.26 * k);
        g.lineTo(a - 0.05 * k, b - 0.62 * k);
        g.lineTo(a + 0.18 * k, b - 0.24 * k);
        g.fill();
      }
    }
    return cv;
  }
  /**
   * Zeichnet die Karte in eine Leinwand (Größe aus ihrem CSS-Kasten).
   * o: { viewer: verborgene Einheiten auslassen, units: false = ohne Einheiten, frame: [[x, z], …] Kameraausschnitt,
   *      hi: [{ c, r, col }] Markierungen, lvl: Pegel, w, h: feste Größe in Bildpunkten }
   */
  function draw(cv, S, o = {}) {
    const dpr = o.w ? 1 : Math.min(2, devicePixelRatio || 1),
      w = o.w || Math.round(cv.clientWidth * dpr),
      h = o.h || Math.round(cv.clientHeight * dpr);
    if (!w || !h) return;
    const lvl = o.lvl ?? (S.rd ? Rules.lvl(S) : 0),
      sig = [w, h, lvl, S.W, S.G.map((t) => t.t + (t.fl ? 1 : 0) + (t.rd || 0)).join("")].join();
    let m = mem.get(cv);
    if (!m || m.sig != sig) mem.set(cv, (m = { sig, cv: ground(S, w, h, lvl) }));
    if (cv.width != w || cv.height != h) {
      cv.width = w;
      cv.height = h;
    }
    const g = cv.getContext("2d"),
      { k, x, y } = fit(S, w, h),
      at = (c, r) => {
        const [a, b] = Hex.pos(c, r);
        return [x + a * k, y + b * k];
      };
    g.clearRect(0, 0, w, h);
    g.drawImage(m.cv, 0, 0);
    // Besitz
    for (const t of S.G) {
      if (!PROP.includes(t.t) && t.t != "R") continue;
      const [a, b] = at(t.c, t.r),
        q = k * (t.t == "H" ? 0.62 : 0.44);
      g.fillStyle = t.t == "R" ? C.rock : own(t.o || 0);
      g.strokeStyle = "#fbf5e4";
      g.lineWidth = Math.max(1, k * 0.13);
      g.beginPath();
      if (t.t == "H") {
        for (let i = 0; i < 10; i++) {
          const n = (i * Math.PI) / 5 - Math.PI / 2,
            z = q * (i % 2 ? 0.62 : 1.25);
          g[i ? "lineTo" : "moveTo"](a + Math.cos(n) * z, b + Math.sin(n) * z);
        }
        g.closePath();
      } else if (t.t == "R") g.arc(a, b, q * 0.6, 0, 7);
      else g.rect(a - q, b - q, q * 2, q * 2);
      g.stroke();
      g.fill();
    }
    if (o.units !== false)
      for (const u of S.U) {
        if (u.in != null || u.c < 0 || (o.viewer && Rules.hid(S, u, o.viewer))) continue;
        const [a, b] = at(u.c, u.r),
          q = k * (UN[u.k].big ? 0.72 : 0.5);
        g.beginPath();
        // Seiten auch an der Form erkennbar: Meridian rund, Cinder Raute
        if (u.p == 2) {
          g.moveTo(a, b - q * 1.25);
          g.lineTo(a + q * 1.25, b);
          g.lineTo(a, b + q * 1.25);
          g.lineTo(a - q * 1.25, b);
          g.closePath();
        } else g.arc(a, b, q, 0, 7);
        g.fillStyle = u.p ? own(u.p) : "#6b2d6e";
        g.strokeStyle = "#0a1722";
        g.lineWidth = Math.max(1, k * 0.12);
        g.stroke();
        g.fill();
      }
    for (const z of o.hi || []) {
      const [a, b] = at(z.c, z.r);
      g.strokeStyle = z.col || "#e24b38";
      g.lineWidth = Math.max(1.5, k * 0.2);
      g.beginPath();
      g.arc(a, b, k * 1.15, 0, 7);
      g.stroke();
    }
    if (o.frame) {
      g.strokeStyle = "#0a1722";
      g.lineWidth = 1.5 * dpr;
      g.beginPath();
      o.frame.forEach(([a, b], i) => g[i ? "lineTo" : "moveTo"](x + a * k, y + b * k));
      g.closePath();
      g.stroke();
    }
  }
  /** Feld unter dem Punkt (CSS-Punkte in der Leinwand). */
  function pick(cv, S, px, py) {
    const { k, x, y } = fit(S, cv.clientWidth, cv.clientHeight);
    const h = Hex.from((px - x) / k, (py - y) / k);
    return { c: Math.max(0, Math.min(S.W - 1, h.c)), r: Math.max(0, Math.min(S.H - 1, h.r)) };
  }
  return { of, draw, pick };
})();
