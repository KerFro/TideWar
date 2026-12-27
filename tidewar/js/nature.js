// Pflanzen: malt Blattbilder und baut daraus Bäume, Büsche und Kräuter. Wie sie beleuchtet werden, steht in flora.js,
// aufgestellt werden sie in terrain.js.
//
// Eine Krone besteht aus Karten. Auf jeder liegt das Bild eines Zweigs aus vielen kleinen Blättern (tLeafA, tLeafB), das beim Laden
// auf der Grafikkarte entsteht. Die Karten sitzen auf Ballen rund um die Äste und tragen die Normalen des Ballens: So
// fällt das Licht auf die Krone wie auf ein rundes, weiches Ding, und der Umriss zeigt trotzdem Blätter.
// Das Bauen läuft ohne WebGL, deshalb in Node testbar.
const Nature = (() => {
  const { sin, cos, sqrt, abs, min, max, floor, hypot, PI } = Math,
    TAU = PI * 2;
  /** Fester Zufall 0..1 aus einer Saat. */
  const dice = (s) => () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x),
    mix = (a, b, t) => a + (b - a) * t,
    mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)],
    norm = (a) => {
      const l = hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    /** Farbe "#rrggbb" als Wurzel des Lichts: so liegt sie in den Bildern und Ecken, der Shader quadriert. */
    ink = (h) => (h.length == 3 ? h : [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 1.1)));

  // ---------- Blattbilder ----------
  // Ein Bild ist eine Karte von −1 bis 1, z zeigt zum Betrachter. Gesammelt werden flache Blättchen mit Stiel und Spitze;
  // Umriss, Adern und Wölbung malt der Shader "leaf" nach der Form.
  const FORM = { twig: 0, plain: 1, oak: 2, birch: 3, needle: 4, lance: 5, disc: 6, torn: 7, maple: 8, strap: 9, blade: 10 };
  function spray(seed) {
    const L = [],
      rnd = dice(seed),
      S = {
        L,
        rnd,
        /** Blättchen der Form k mit dem Stiel bei (x, y, z): a Winkel in der Karte, l Länge, w halbe Breite, c Farbe,
            up Neigung zum Betrachter, roll Drehung um die eigene Achse, tr Durchlicht 0..1, u Zugabe je Form. */
        leaf(k, x, y, z, a, l, w, c, { up = 0, roll = 0, tr = 1, u = 0 } = {}) {
          const ca = cos(a),
            sa = sin(a),
            cu = cos(up),
            su = sin(up),
            cr = cos(roll),
            sr = sin(roll);
          L.push(x, y, z, FORM[k], ca * cu * l, sa * cu * l, su * l, u);
          L.push((-sa * cr - ca * su * sr) * w, (ca * cr - sa * su * sr) * w, cu * sr * w, tr, ...c, rnd());
        },
        /** Zweigstück von a nach b, halbe Dicke r0 bis r1. */
        stick(a, b, r0, r1, c) {
          const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
            l = hypot(d[0], d[1]) || 1e-6;
          L.push(...a, FORM.twig, ...d, r1 / r0, (-d[1] / l) * r0, (d[0] / l) * r0, 0, 0, ...c, rnd());
        },
      };
    return S;
  }
  /** Farbe zwischen den Tönen der Liste, dazu etwas heller oder dunkler. */
  const shade = (l, t, k = 1) => {
    const n = clamp(t, 0, 0.9999) * (l.length - 1),
      i = floor(n);
    return mix3(l[i], l[i + 1] || l[i], n - i).map((v) => v * k);
  };
  /** Laubbüschel von außen: Zweige strahlen aus der Mitte, die Blätter sitzen wechselständig daran, außen liegen sie tiefer. */
  function bunch(S, { k, n = 11, m = 7, l = 0.2, w = 0.08, c, reach = 0.97, bark = "#5a4a38", flat = 0.8, fork = 0.6 }) {
    const { rnd } = S,
      C = c.map(ink),
      B = ink(bark),
      leaf = (x, y, z, a, s, tone) =>
        S.leaf(k, x, y, z, a, l * (0.7 + 0.5 * rnd()) * s, w * (0.8 + 0.4 * rnd()) * s, shade(C, tone * 0.45 + rnd() * 0.55, 0.84 + 0.3 * rnd()), { up: (rnd() - 0.62) * flat, roll: (rnd() - 0.5) * 1.7 * flat }),
      twig = (x, y, a, len, steps, tone, r0, side) => {
        const st = len / steps;
        let z = 0.45 * (1 - x * x - y * y);
        for (let j = 0; j < steps; j++) {
          const p = [x, y, z],
            t = (j + 1) / steps;
          x += cos(a) * st;
          y += sin(a) * st;
          z = 0.45 * (1 - x * x - y * y);
          S.stick(p, [x, y, z], r0 * (1.15 - 0.7 * t), r0 * (1.05 - 0.7 * t), B);
          for (const g of [-1, 1]) leaf(x, y, z + 0.02 + rnd() * 0.14, a + g * (0.45 + 0.8 * rnd()), 1.05 - 0.25 * t, tone);
          if (side && j > 1 && rnd() < side) twig(x, y, a + (rnd() < 0.5 ? -1 : 1) * (0.6 + 0.4 * rnd()), len * (1 - t) * 0.6 + st * 1.4, 3, tone, r0 * 0.6, 0);
          a += (rnd() - 0.5) * 0.5;
        }
        leaf(x, y, z + 0.06, a, 0.95, tone + 0.4);
      };
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd() * 0.7) / n) * TAU;
      twig(cos(a) * 0.04, sin(a) * 0.04, a, reach * (0.8 + 0.2 * rnd()) - l * 0.95, m, rnd(), 0.014, fork);
    }
    for (let i = 0; i < 16; i++) leaf(rnd() * 0.24 - 0.12, rnd() * 0.24 - 0.12, 0.5 + rnd() * 0.12, rnd() * TAU, 1, rnd());
  }
  /** Nadelzweig von oben: Stiel längs x, Seitenzweige im Fischgrät, Nadeln an jedem. young: Farbe der Spitzen. */
  function branchlet(S, { c, young, bark = "#5b4636", l = 0.085, n = 13, wide = 0.62, step = 0.026 }) {
    const { rnd } = S,
      C = c.map(ink),
      Y = ink(young),
      B = ink(bark),
      twig = (x, y, z, a, len, r) => {
        const m = max(3, Math.round(len / step));
        let px = x,
          py = y,
          pz = z;
        for (let i = 0; i < m; i++) {
          const t = i / m,
            nx = px + (cos(a) * len) / m,
            ny = py + (sin(a) * len) / m,
            nz = pz - 0.004;
          S.stick([px, py, pz], [nx, ny, nz], r * (1.15 - t), r * (1.1 - t), B);
          for (const g of [-1, 1])
            for (let e = 0; e < 2; e++) {
              const q = shade(C, rnd(), 0.8 + 0.35 * rnd());
              S.leaf("needle", nx, ny, nz + 0.01 + 0.03 * e, a + g * (e ? 0.35 + 0.3 * rnd() : 0.75 + 0.35 * rnd()), l * (0.8 + 0.4 * rnd()) * (1.05 - 0.35 * t), 0.0095, t > 0.62 ? mix3(q, Y, (t - 0.62) * 1.9) : q, { up: e * 0.5, tr: 0.35 });
            }
          px = nx;
          py = ny;
          pz = nz;
          a += (rnd() - 0.5) * 0.06;
        }
      };
    twig(-0.99, 0, 0.1, 0, 1.86, 0.03);
    for (let j = 0; j < n; j++)
      for (const g of [-1, 1]) {
        const t = (j + 0.3 + 0.4 * rnd()) / n,
          len = (wide * Math.pow(1 - t, 0.75) * min(1, 0.45 + t * 3) + 0.07) * (0.82 + 0.3 * rnd());
        twig(-0.93 + 1.72 * t, 0, 0.06 - rnd() * 0.08, g * (1.02 - 0.32 * t + (rnd() - 0.5) * 0.16), len, 0.014);
        // Zweite Reihe Seitentriebe füllt die Lücken der langen Zweige
        if (len > 0.34) {
          const a = g * (1.02 - 0.32 * t),
            x = -0.93 + 1.72 * t + cos(a) * len * 0.5,
            y = sin(a) * len * 0.5;
          twig(x, y, 0, a - g * 0.7, len * 0.42, 0.01);
          twig(x, y, 0, a + g * 0.6, len * 0.3, 0.01);
        }
      }
  }
  /** Quasten aus langen Nadeln, wie an der Kiefer. */
  function tassels(S, { c, n = 17, m = 44, l = 0.33, bark = "#6a4b38" }) {
    const { rnd } = S,
      C = c.map(ink),
      B = ink(bark);
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + rnd() * 0.5,
        r = 0.66 * sqrt((i + 0.4) / n),
        x = cos(a) * r,
        y = sin(a) * r,
        z = 0.35 * (1 - r * r) + rnd() * 0.1,
        k = 0.85 + rnd() * 0.3;
      S.stick([0, 0, -0.1], [x, y, z], 0.024, 0.014, B);
      for (let j = 0; j < m; j++)
        S.leaf("needle", x, y, z, rnd() * TAU, l * (0.75 + 0.35 * rnd()), 0.0085, shade(C, rnd(), k * (0.85 + 0.3 * rnd())), { up: rnd() * 1.25 - 0.15, tr: 0.4 });
    }
  }
  /** Stängel vom Punkt (x, y, z) im Winkel a: len lang, w halbe Breite, c [unten, oben], bend Biegung, tip Breite der Spitze.
      Gibt Ende und Richtung zurück. */
  function stalk(S, x, y, z, a, len, w, c, { bend = 0, k = 5, tip = 0.15 } = {}) {
    for (let i = 0; i < k; i++) {
      const p = [x, y, z];
      x += (cos(a) * len) / k;
      y += (sin(a) * len) / k;
      S.stick(p, [x, y, z], w * mix(1, tip, i / k), w * mix(1, tip, (i + 1) / k), mix3(c[0], c[1], (i + 0.5) / k));
      a += bend / k;
    }
    return [x, y, z, a];
  }
  /** Halme von der Seite, der Fuß liegt am unteren Rand. Gibt die Spitzen zurück. */
  function tuft(S, { c, n = 46, w = 0.021, l = [0.7, 1.75], foot = 0.2, fan = 0.34, bend = 0.9 }) {
    const { rnd } = S,
      C = c.map(ink);
    return Array.from({ length: n }, () => {
      const g = rnd() * 2 - 1,
        t = rnd();
      return stalk(S, g * foot, -1.02, rnd() * 0.6 - 0.3, PI / 2 - g * fan - (rnd() - 0.5) * 0.24, mix(l[0], l[1], rnd()) * (1 - 0.42 * abs(g)), w * (0.7 + 0.6 * rnd()), [shade(C, t * 0.4, 0.62), shade(C, 0.3 + 0.7 * t, 1.06)], {
        bend: -(g + (rnd() - 0.5) * 0.6) * bend,
        k: 7,
        tip: 0.1,
      });
    });
  }
  /** Blüte aus n Blättern mit rundem Herz. */
  function blossom(S, x, y, z, r, c, heart, { n = 5, w = 0.42, up = 0.35 } = {}) {
    const t = S.rnd() * TAU,
      C = c.map(ink);
    for (let i = 0; i < n; i++) S.leaf("plain", x, y, z, t + (i / n) * TAU, r, r * w, shade(C, S.rnd()), { up, tr: 0.7 });
    S.leaf("disc", x - r * 0.22, y, z + r * 0.35, 0, r * 0.44, r * 0.22, ink(heart), { u: 1, tr: 0.2 });
  }
  /** Fiederwedel einer Palme: Rippe längs x, lange schmale Blättchen zu beiden Seiten, zur Spitze kürzer. a: Winkel unten und oben */
  function feather(S, { c, rib = "#98a05a", n = 44, l = 0.86, w = 0.026, a = [1.3, 0.5], base = 0.12, ruff = 0.3 }) {
    const { rnd } = S,
      C = c.map(ink);
    stalk(S, -1, 0, 0.16, 0, 1.95, 0.03, [ink(rib), shade(C, 0.7)], { k: 12, tip: 0.2 });
    for (let j = 0; j < n; j++)
      for (const g of [-1, 1]) {
        const t = (j + rnd()) / n,
          x = -1 + 2 * mix(base, 0.95, t),
          b = mix(a[0], a[1], t) + (rnd() - 0.5) * ruff,
          len = min(l * min(1, 0.45 + 2.6 * t) * (1 - 0.6 * t * t) * (0.86 + 0.26 * rnd()), (1 - x) / max(0.05, cos(b)));
        S.leaf("lance", x, 0, 0.12 - rnd() * 0.1, g * b, len, w * (0.8 + 0.4 * rnd()), shade(C, rnd(), 0.8 + 0.36 * rnd()), { up: -0.08 - 0.25 * rnd(), roll: g * 0.5 + (rnd() - 0.5) * 0.6, tr: 0.75 });
      }
  }
  /** Farnwedel: Rippe längs x, daran Fiedern aus kleinen Blättchen. */
  function bracken(S, { c, rib = "#6b5a34", n = 15, l = 0.78, m = 11 }) {
    const { rnd } = S,
      C = c.map(ink);
    stalk(S, -1, 0, 0.12, 0, 1.96, 0.022, [ink(rib), shade(C, 0.5)], { k: 10 });
    for (let j = 0; j < n; j++)
      for (const g of [-1, 1]) {
        const t = (j + 0.5) / n,
          len = l * Math.pow(sin(PI * Math.pow(0.1 + 0.9 * t, 0.62)), 0.8) + 0.05,
          a = g * (1.36 - 0.5 * t + (rnd() - 0.5) * 0.1),
          x = -0.84 + 1.76 * t,
          tone = rnd();
        S.stick([x, 0, 0.1], [x + cos(a) * len, sin(a) * len, 0.05], 0.009, 0.003, shade(C, 0.3));
        for (let i = 0; i < m; i++)
          for (const e of [-1, 1]) {
            const u = (i + 0.6) / m;
            S.leaf("plain", x + cos(a) * len * u, sin(a) * len * u, 0.05 + rnd() * 0.05, a + e * 1.0, ((0.1 * len) / l) * (1.15 - 0.8 * u) + 0.022, 0.026 * (1.15 - 0.6 * u), shade(C, tone * 0.45 + 0.55 * rnd(), 0.84 + 0.3 * rnd()), { up: -0.1, roll: (rnd() - 0.5) * 0.7 });
          }
      }
  }
  /** Bananenblatt: Streifen längs der Adern, hier und da vom Wind eingerissen. */
  function paddle(S, { c, rib = "#b5c07a", n = 34, w = 0.72 }) {
    const { rnd } = S,
      C = c.map(ink),
      tear = [0, 0];
    stalk(S, -1, 0, 0.2, 0, 1.95, 0.034, [ink(rib), ink(rib)], { k: 12, tip: 0.25 });
    for (let j = 0; j < n; j++)
      for (const [e, g] of [[0, -1], [1, 1]]) {
        const t = (j + 0.5) / n;
        if (rnd() < 0.24) tear[e] = rnd() - 0.5; // hinter einem Riss hängt das Blatt anders
        const a = 1.3 - 0.5 * t + tear[e] * 0.26,
          W = w * Math.pow(sin(PI * Math.pow(0.07 + 0.92 * t, 0.72)), 0.55);
        S.leaf("strap", -0.84 + 1.74 * t, 0, 0.14 - abs(tear[e]) * 0.12, g * a, W / sin(a), 0.037, shade(C, 0.25 + 0.5 * rnd() + tear[e] * 0.4, 0.92 + 0.16 * rnd()), { up: -0.1 + tear[e] * 0.5, tr: 1 });
      }
  }
  /** Kahles Gezweig, der Stiel links in der Mitte. bud(x, y, z, a): was an den Knoten sitzt. */
  function twigs(S, { c, w = 0.036, bud, len = 1.45, deep = 3, fork = 0.95 }) {
    const { rnd } = S,
      C = c.map(ink),
      go = (x, y, a, l, w, d) => {
        const k = d ? 4 : 7;
        for (let i = 0; i < k; i++) {
          const p = [x, y, 0.1 * d];
          x += (cos(a) * l) / k;
          y += (sin(a) * l) / k;
          S.stick(p, [x, y, 0.1 * d], w * (1 - (0.75 * i) / k), w * (1 - (0.75 * (i + 1)) / k), shade(C, rnd()));
          if (bud && d) bud(x, y, 0.1 * d, a);
          if (d < deep && (i || d) && rnd() < fork) go(x, y, a + (i % 2 ? 1 : -1) * (0.35 + 0.5 * rnd()), l * (0.42 + 0.18 * rnd()) * (1 - (0.4 * i) / k), w * (0.62 - (0.2 * i) / k), d + 1);
          a = (d ? a * 0.9 : a * 0.5 - y * 0.5) + (rnd() - 0.5) * 0.45;
        }
        if (bud) bud(x, y, 0.1 * d, a);
      };
    go(-1, 0, 0, len, w, 0);
  }
  /** Schuppenzweige, dicht nebeneinander nach oben, wie an der Zypresse. */
  function plume(S, { c, n = 44 }) {
    const { rnd } = S,
      C = c.map(ink);
    for (let i = 0; i < n; i++) {
      const g = rnd() * 2 - 1,
        tone = rnd(),
        a = PI / 2 - g * 0.42;
      let x = g * 0.42,
        y = -0.95 + 0.7 * rnd();
      const z = 0.5 * (1 - g * g) * rnd();
      for (let j = 0; j < 13; j++) {
        x += cos(a) * 0.062;
        y += sin(a) * 0.062;
        if (y > 0.9 || abs(x) > 0.94) break;
        for (const e of [-1, 1]) S.leaf("needle", x, y, z + rnd() * 0.05, a + e * (0.3 + 0.35 * rnd()), 0.13 * (1.1 - j * 0.04), 0.018, shade(C, tone * 0.5 + rnd() * 0.5, 0.8 + 0.4 * rnd()), { up: rnd() * 0.5, tr: 0.35 });
      }
    }
  }
  /** Schnee auf einem Nadelzweig: Polster längs der Rippen, zur Spitze weniger. */
  function laden(S) {
    const { rnd } = S;
    for (let i = 0; i < 120; i++) {
      const t = rnd(),
        x = -0.9 + 1.68 * t,
        y = (rnd() * 2 - 1) * 0.62 * (1 - 0.8 * t) * (0.25 + 0.75 * rnd()),
        r = (0.03 + 0.05 * rnd()) * (1.1 - 0.5 * t);
      S.leaf("disc", x + abs(y) * 0.6 - r, y, 0.2 + rnd() * 0.05, (rnd() - 0.5) * 0.6, 2.6 * r, r * 0.8, ink("#e4ebf3").map((v) => v * (0.93 + 0.07 * rnd())), { u: 2, tr: 0.25 });
    }
  }
  /** Bilder nach Namen. Die Namen stehen auch in den Bauplänen. */
  const PIC = {
    // ---- gemäßigt
    oak: (S) => bunch(S, { k: "oak", n: 13, l: 0.21, w: 0.08, c: ["#3d532b", "#506a34", "#698340", "#87974c"] }),
    beech: (S) => bunch(S, { k: "plain", n: 14, m: 9, l: 0.155, w: 0.058, c: ["#39552d", "#4a6b36", "#648443", "#829b50"], flat: 0.65 }),
    birch: (S) => bunch(S, { k: "birch", n: 15, m: 10, l: 0.12, w: 0.05, c: ["#5c7136", "#768a40", "#90a04b", "#aaab58"], bark: "#7a6a5c", fork: 0.75 }),
    apple: (S) => {
      bunch(S, { k: "plain", n: 13, l: 0.165, w: 0.066, c: ["#4a5f31", "#60743a", "#7b8a48"], flat: 0.9 });
      const { rnd } = S;
      for (let i = 0; i < 6; i++) {
        const a = rnd() * TAU,
          r = 0.2 + 0.5 * rnd();
        S.leaf("disc", cos(a) * r - 0.05, sin(a) * r, 0.42, 0, 0.1, 0.05, ink(rnd() < 0.5 ? "#c9a23a" : "#b8622e"), { tr: 0.1, u: 1 });
      }
    },
    spruce: (S) => branchlet(S, { c: ["#2c4a2c", "#3a5e34", "#4c7040"], young: "#6f8f4c" }),
    pine: (S) => tassels(S, { c: ["#465a33", "#5b7442", "#788c52"] }),
    fern: (S) => bracken(S, { c: ["#40602a", "#587a34", "#7a9644"] }),
    grass: (S) => tuft(S, { c: ["#4b6030", "#6f8440", "#a09a58"], n: 58 }),
    daisy: (S) => {
      tuft(S, { c: ["#48602e", "#668040"], n: 40, l: [0.5, 1.25] });
      const { rnd } = S;
      for (let i = 0; i < 9; i++) {
        const g = (i / 8) * 2 - 1,
          [x, y] = stalk(S, g * 0.16, -1, 0.35, PI / 2 - g * 0.42, 1.1 + 0.6 * rnd() - 0.3 * abs(g), 0.013, [ink("#4f6634"), ink("#7a8c48")], { bend: -g * 0.3, tip: 0.8 });
        if (i % 3 != 1) blossom(S, x, min(0.84, y), 0.5, 0.15, ["#efece0", "#fbf8ee"], "#dcae34", { n: 13, w: 0.17, up: 0.2 });
        else blossom(S, x, min(0.86, y), 0.5, 0.12, ["#dfb636", "#edcb52"], "#c9982a", { n: 5, w: 0.5, up: 0.5 });
      }
    },
    poppy: (S) => {
      tuft(S, { c: ["#566c38", "#7d8c4c"], n: 40, l: [0.5, 1.2] });
      const { rnd } = S;
      for (let i = 0; i < 6; i++) {
        const g = (i / 5) * 2 - 1,
          [x, y] = stalk(S, g * 0.14, -1, 0.35, PI / 2 - g * 0.44, 1.25 + 0.5 * rnd() - 0.3 * abs(g), 0.013, [ink("#5a6c3a"), ink("#84904e")], { bend: -g * 0.3, tip: 0.8 });
        blossom(S, x, min(0.8, y), 0.5, 0.17, ["#b8402a", "#cf5636", "#d96a42"], "#2e2822", { n: 5, w: 0.62, up: 0.55 });
      }
    },
    reed: (S) => tuft(S, { c: ["#5a6a38", "#7d8a48", "#a39a5c"], n: 40, w: 0.03, l: [1.0, 1.96], foot: 0.26, fan: 0.24, bend: 0.75 }),
    twigs: (S) => twigs(S, { c: ["#4a4038", "#6b5f54"] }),
    // ---- Tropen
    palm: (S) => feather(S, { c: ["#3f6a2c", "#5a8636", "#7ea048"] }),
    drypalm: (S) => feather(S, { c: ["#7a5c36", "#977446", "#b3925c"], rib: "#8a6c44", n: 34, w: 0.021, ruff: 0.9 }),
    banana: (S) => paddle(S, { c: ["#4a7a2c", "#669436", "#8cab4a"] }),
    jungle: (S) => bunch(S, { k: "lance", n: 13, m: 8, l: 0.21, w: 0.05, c: ["#26481f", "#376029", "#4f7c34", "#74963f"], flat: 0.9 }),
    hibiscus: (S) => {
      bunch(S, { k: "plain", n: 13, m: 7, l: 0.19, w: 0.08, c: ["#2f5626", "#437030", "#5f8a3c"], flat: 0.8 });
      const { rnd } = S;
      for (let i = 0; i < 5; i++) {
        const a = i * 2.4 + rnd(),
          r = 0.18 + 0.12 * i;
        blossom(S, cos(a) * r, sin(a) * r, 0.62, 0.17, ["#d9506a", "#e8707c", "#f0958c"], "#f0c860", { w: 0.5 });
      }
    },
    taro: (S) => {
      const c = ["#3f7038", "#5a8c44", "#7ca854"].map(ink);
      stalk(S, -1, 0, 0, 0, 0.85, 0.032, [ink("#6f8a4c"), ink("#7f9a58")], { tip: 0.7 });
      S.leaf("lance", -0.28, 0, 0.1, 0, 1.25, 0.66, shade(c, 0.6), { tr: 1 });
      for (const g of [-1, 1]) S.leaf("plain", -0.12, g * 0.1, 0.09, g * 2.45, 0.62, 0.26, shade(c, 0.5), { tr: 1 });
    },
    bamboo: (S) => bunch(S, { k: "lance", n: 13, m: 7, l: 0.27, w: 0.03, c: ["#4f7434", "#6f9340", "#98ac50"], bark: "#8a9a4c", flat: 0.75 }),
    // ---- Wüste
    acacia: (S) => bunch(S, { k: "plain", n: 17, m: 15, l: 0.088, w: 0.023, c: ["#5c6a34", "#768244", "#929a54"], bark: "#6b5240", fork: 0.95, flat: 0.55 }),
    date: (S) => feather(S, { c: ["#5c7244", "#748a52", "#94a266"], rib: "#a89a64", n: 50, l: 0.8, w: 0.02, a: [1.0, 0.36], ruff: 0.22 }),
    cypress: (S) => plume(S, { c: ["#33482a", "#465e34", "#607444"] }),
    esparto: (S) => {
      const { rnd } = S,
        C = ["#c2a266", "#dcc48a"].map(ink);
      for (const [x, y, z, a] of tuft(S, { c: ["#8a7440", "#b89c58", "#d6bd7c"], n: 60, w: 0.015, fan: 0.42 })) if (rnd() < 0.3) S.leaf("lance", x, y, z, a, 0.16, 0.02, shade(C, rnd()));
    },
    thorn: (S) => twigs(S, { c: ["#7a6348", "#a08a66"], w: 0.03, fork: 1, bud: (x, y, z, a) => S.rnd() < 0.4 && S.leaf("plain", x, y, z + 0.05, a + (S.rnd() - 0.5) * 2, 0.07, 0.022, ink("#8a8a50")) }),
    // ---- Schnee
    fir: (S) => (branchlet(S, { c: ["#2f5c3c", "#3e724a", "#54905c"], young: "#78a872" }), laden(S)),
    firlow: (S) => branchlet(S, { c: ["#2b5238", "#386644", "#4a7e54"], young: "#649462" }),
    larch: (S) => branchlet(S, { c: ["#7a5a24", "#a07a30", "#c09844"], young: "#d0ae5c" }),
    heath: (S) => {
      bunch(S, { k: "needle", n: 18, m: 13, l: 0.08, w: 0.014, c: ["#4c4a34", "#6a5a40", "#80684a"], bark: "#5a4438", fork: 0.95 });
      const { rnd } = S;
      for (let i = 0; i < 90; i++) {
        const a = rnd() * TAU,
          r = 0.85 * sqrt(rnd());
        S.leaf("disc", cos(a) * r, sin(a) * r, 0.5 * (1 - r * r) + 0.12, a, 0.04, 0.02, shade(["#8a4e58", "#a8707a"].map(ink), rnd()), { u: 1, tr: 0.4 });
      }
    },
    cotton: (S) => {
      const { rnd } = S;
      for (const [x, y, z] of tuft(S, { c: ["#7a6a3c", "#a48c50", "#c4ac70"], n: 48, w: 0.017 }).slice(0, 9)) for (let i = 0; i < 9; i++) S.leaf("plain", x, y, z + 0.3, rnd() * TAU, 0.075, 0.034, ink("#f2f2ec"), { up: rnd() * 0.8, tr: 0.8 });
    },
    berry: (S) => {
      bunch(S, { k: "plain", n: 13, m: 8, l: 0.13, w: 0.055, c: ["#3a5040", "#4e6448", "#6c6a44"] });
      const { rnd } = S;
      for (let i = 0; i < 26; i++) {
        const a = rnd() * TAU,
          r = 0.8 * sqrt(rnd());
        S.leaf("disc", cos(a) * r - 0.034, sin(a) * r, 0.5 * (1 - r * r) + 0.16, 0, 0.068, 0.034, ink("#b04430"), { u: 1, tr: 0.2 });
      }
    },
    // ---- Vulkan
    ashpine: (S) => tassels(S, { c: ["#2a3222", "#3a462c", "#525f3a"], bark: "#2c2624" }),
    maple: (S) => bunch(S, { k: "maple", n: 12, m: 6, l: 0.23, w: 0.13, c: ["#57331f", "#77502a", "#967036", "#a98b48"], bark: "#2b2524" }),
    redfern: (S) => bracken(S, { c: ["#5e341c", "#86502a", "#a8743c"], rib: "#3a2a22" }),
    treefern: (S) => bracken(S, { c: ["#3c5630", "#557042", "#778c56"], rib: "#4a3a2c" }),
    fireweed: (S) => {
      const { rnd } = S,
        C = ["#4c6034", "#6a7c44"].map(ink),
        B = ["#8c3a68", "#b05a88", "#c97ca0"].map(ink);
      for (let i = 0; i < 6; i++) {
        const g = (i / 5) * 2 - 1,
          a = PI / 2 - g * 0.3,
          l = 1.55 + 0.35 * rnd() - 0.4 * abs(g);
        stalk(S, g * 0.18, -1, 0.2, a, l, 0.016, [ink("#6a4438"), ink("#8c4a5a")], { tip: 0.4 });
        for (let j = 0; j < 34; j++) {
          const t = j / 34,
            x = g * 0.18 + cos(a) * l * t,
            y = -1 + sin(a) * l * t,
            e = j % 2 ? 1 : -1;
          if (t < 0.55) S.leaf("lance", x, y, 0.2 + rnd() * 0.1, a + e * (0.9 + 0.4 * rnd()), 0.3 * (1 - t * 0.6), 0.034, shade(C, rnd()), { up: (rnd() - 0.3) * 0.8 });
          else for (let q = 0; q < 2; q++) S.leaf("plain", x, y, 0.3, a + e * (0.6 + rnd()), 0.15 * (1.5 - t * 1.2), 0.04, shade(B, rnd()), { up: rnd() * 0.7 });
        }
      }
    },
    ash: (S) => tuft(S, { c: ["#4c463c", "#736a58", "#9a8f76"], n: 54, w: 0.017 }),
    moss: (S) => bunch(S, { k: "needle", n: 19, m: 15, l: 0.06, w: 0.013, c: ["#434e22", "#5e6a32", "#7e8644"], fork: 0.95 }),
  };
  /** Welche Bilder eine Landschaft braucht; die Stelle in der Liste ist die Schicht. */
  const SHEET = {
    temperate: ["oak", "beech", "birch", "apple", "spruce", "pine", "fern", "grass", "daisy", "poppy", "reed", "twigs"],
    tropic: ["palm", "drypalm", "banana", "jungle", "hibiscus", "taro", "bamboo", "fern", "twigs"],
    desert: ["acacia", "date", "drypalm", "palm", "cypress", "thorn", "esparto", "twigs"],
    arctic: ["fir", "firlow", "larch", "twigs", "heath", "cotton", "berry"],
    volcanic: ["ashpine", "maple", "redfern", "treefern", "fireweed", "ash", "moss", "twigs"],
  };

  // ---------- Netze ----------
  // Byte je Ecke: Ort 3f · Normale 3b, Verschattung b · Lage im Bild 2us (0 … 16) · Karten: Schicht, Ton, Wärme, Takt 4ub,
  // sonst: Stoff (KIND) und Farbe · Richtung der Karte 3b, Ausschlag im Wind b
  const SIZE = 28,
    KIND = { bark: 255, skin: 254, cactus: 253, rock: 252, wood: 251, palm: 250 }; // wood: Totholz, schwankt so wenig wie Stein
  // Kugel aus Dreiecken: Zwanzigflächner, l-mal geteilt
  const BALL = [];
  function sphere(l) {
    if (BALL[l]) return BALL[l];
    const t = (1 + sqrt(5)) / 2,
      V = l ? [...sphere(l - 1).V] : [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
    let I = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
    if (l) {
      const J = sphere(l - 1).I,
        M = new Map(),
        mid = (a, b) => {
          const k = a < b ? a * 4096 + b : b * 4096 + a;
          if (!M.has(k)) M.set(k, V.push(norm(mix3(V[a], V[b], 0.5))) - 1);
          return M.get(k);
        };
      I = [];
      for (let i = 0; i < J.length; i += 3) {
        const [a, b, c] = [J[i], J[i + 1], J[i + 2]],
          [x, y, z] = [mid(a, b), mid(b, c), mid(c, a)];
        I.push(a, x, z, b, y, x, c, z, y, x, y, z);
      }
    }
    return (BALL[l] = { V, I });
  }
  function weave() {
    const V = [],
      I = [],
      W = {
        V,
        I,
        vert(p, n, ao, u, v, q, t, sway) {
          V.push(p, n, ao, u, v, q, t, sway);
          return V.length / 8 - 1;
        },
        /** Karte mit der Mitte c und den halben Achsen x, y. nor(p): Normale am Ort, q: [Schicht, Ton, Wärme, Takt], uv: Ausschnitt */
        card(c, x, y, nor, ao, q, sway, uv = [0, 0, 1, 1]) {
          const t = norm(x),
            i = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
              const p = [0, 1, 2].map((k) => c[k] + x[k] * a + y[k] * b);
              return W.vert(p, nor(p), typeof ao == "number" ? ao : ao(p), a < 0 ? uv[0] : uv[2], b < 0 ? uv[1] : uv[3], q, t, sway);
            });
          I.push(i[0], i[1], i[2], i[0], i[2], i[3]);
        },
        /** Ast durch die Punkte L, r(t, Winkel): Dicke, n Ecken rundum, c Farbe oder [unten, oben], sway(t), rep Bilder rundum,
            kind Stoff, hoop: Das Bild läuft in Ringen um den Stamm, cut: Farbe der Schnittfläche am Ende. */
        limb(L, r, n, c, { ao = () => 1, sway = () => 0, rep = 1, kind = "bark", hoop, cut } = {}) {
          const C = [].concat(c).map((x) => ink(x).map((v) => v * 255));
          let N = null,
            len = 0,
            old = null;
          L.forEach((p, i) => {
            const a = L[max(0, i - 1)],
              b = L[min(L.length - 1, i + 1)],
              T = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]),
              t = i / (L.length - 1);
            const q = [KIND[kind], ...mix3(C[0], C[1] || C[0], clamp(t * 1.8 - 0.4))];
            // Rahmen ohne Verdrehung weitertragen
            if (!N) N = norm(cross(T, abs(T[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
            else N = norm([0, 1, 2].map((k) => N[k] - T[k] * dot(N, T)));
            const B = cross(T, N),
              ring = [];
            if (i) len += hypot(p[0] - L[i - 1][0], p[1] - L[i - 1][1], p[2] - L[i - 1][2]);
            for (let k = 0; k <= n; k++) {
              const w = ((k % n) / n) * TAU,
                o = [0, 1, 2].map((e) => N[e] * cos(w) + B[e] * sin(w)),
                R = r(t, w);
              ring.push(W.vert([0, 1, 2].map((e) => p[e] + o[e] * R), o, ao(t), hoop ? len * 2 : (k / n) * rep, hoop ? (k / n) * rep : len * 2, q, hoop ? T : cross(T, o), sway(t)));
            }
            if (old)
              for (let k = 0; k < n; k++) I.push(old[k], ring[k], ring[k + 1], old[k], ring[k + 1], old[k + 1]);
            old = ring;
            if (cut && i == L.length - 1) {
              const f = [KIND.skin, ...ink(cut).map((v) => v * 255)],
                m = W.vert(p, T, 0.9, 0, 0, f, N, sway(1));
              for (let k = 0; k < n; k++) I.push(m, W.vert(V[ring[k] * 8], T, 0.8, 1, 0, f, N, 0), W.vert(V[ring[k + 1] * 8], T, 0.8, 1, 0, f, N, 0));
            }
          });
        },
        /** Ellipsoid um c mit den Achsen X, Y, Z; Y zeigt nach oben. */
        ball(c, X, Y, Z, n, m, kind, col, { rep = 1, ao = 1, sway = 0 } = {}) {
          const q = [KIND[kind], ...ink(col).map((v) => v * 255)],
            [a, b, d] = [X, Y, Z].map((v) => dot(v, v));
          let old = null;
          for (let j = 0; j <= m; j++) {
            const y = cos((PI * j) / m),
              r = sin((PI * j) / m),
              ring = [];
            for (let k = 0; k <= n; k++) {
              const w = ((k % n) / n) * TAU,
                [u, v] = [cos(w) * r, sin(w) * r],
                e = norm([0, 1, 2].map((i) => (X[i] * u) / a + (Y[i] * y) / b + (Z[i] * v) / d));
              ring.push(W.vert([0, 1, 2].map((i) => c[i] + X[i] * u + Y[i] * y + Z[i] * v), e, ao * (0.75 + 0.25 * y), (k / n) * rep, j / m, q, norm(Z), sway));
            }
            if (old)
              for (let k = 0; k < n; k++) {
                if (j < m) I.push(old[k], ring[k + 1], ring[k]);
                if (j > 1) I.push(old[k], old[k + 1], ring[k + 1]);
              }
            old = ring;
          }
        },
        /** Fels: eine Kugel, von Ebenen beschnitten. hard: je größer, desto schärfer die Kanten; top: nach oben schmaler,
            ledge: waagrechte Bänke, rough: Buckel, y: Fuß über dem Boden. near: Nachbarsteine, sie verschatten einander. */
        stone(rnd, l, { x, z, r, h, y: y0 = 0, c, kind = "rock", cuts = 12, hard = 9, top = 0, ledge = 0, rough = 0.05 }, near = []) {
          const N = Array.from({ length: cuts }, (_, i) => {
              const y = 1 - (2 * (i + 0.5)) / cuts,
                q = sqrt(1 - y * y),
                a = i * 2.39996 + rnd() * 0.9;
              return [...norm([cos(a) * q + (rnd() - 0.5) * 0.5, y + (rnd() - 0.5) * 0.5, sin(a) * q + (rnd() - 0.5) * 0.5]), 0.74 + 0.3 * rnd()];
            }),
            [f0, f1, f2, wide, turn] = [rnd() * 6, rnd() * 6, rnd() * 6, 0.8 + 0.4 * rnd(), rnd() * 3],
            at = (d) => {
              let s = 0;
              for (const n of N) {
                const k = dot(d, n) / n[3];
                if (k > 0) s += Math.pow(k, hard);
              }
              let q = Math.pow(s, -1 / hard) * (1 + rough * (sin(d[0] * 5 + f0) * sin(d[1] * 6 + f1) + 0.6 * sin(d[2] * 9 + f2) * sin(d[1] * 11 + f0)));
              const y = d[1] * q,
                b = (y * 0.5 + 0.5) * (h / r) * 2.6 + f1;
              q *= (1 - 0.62 * top * Math.pow(clamp(y * 0.5 + 0.5), 1.3)) * (1 + ledge * (clamp((abs((b % 1) - 0.5) - 0.12) * 6) - 0.5));
              const u = d[0] * q * r * wide,
                v = (d[2] * q * r) / wide;
              return [x + u * cos(turn) - v * sin(turn), y0 + h * (0.36 + 0.66 * y), z + u * sin(turn) + v * cos(turn)];
            },
            { V: D, I: J } = sphere(l),
            [dim, warm] = [0.9 + 0.18 * rnd(), 0.04 * (rnd() - 0.5)],
            q = [KIND[kind], ...ink(c).map((v, k) => clamp(v * (dim + warm * (1 - k))) * 255)],
            e = [0.3, 0.2, 0.12, 0.07][l],
            id = D.map((d) => {
              const p = at(d),
                s = norm(cross(abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], d)),
                t = cross(d, s),
                a = at(norm([0, 1, 2].map((k) => d[k] + s[k] * e))),
                b = at(norm([0, 1, 2].map((k) => d[k] + t[k] * e))),
                n = norm(cross([0, 1, 2].map((k) => a[k] - p[k]), [0, 1, 2].map((k) => b[k] - p[k])));
              let ao = mix(0.42, 1, clamp((p[1] - y0) / (0.45 * h) + 0.15)) * mix(0.75, 1, clamp(n[1] + 0.8));
              for (const o of near) if (p[1] < o.h) ao *= 1 - 0.5 * clamp(1.6 - (hypot(p[0] - o.x, p[2] - o.z) / o.r) * 1.05) * clamp(1.2 - p[1] / o.h);
              return W.vert(p, n, ao, 0, 0, q, s, 0);
            });
          for (let i = 0; i < J.length; i += 3) if (max(...[0, 1, 2].map((k) => V[id[J[i + k]] * 8][1])) > y0 - 0.05) I.push(id[J[i]], id[J[i + 1]], id[J[i + 2]]);
        },
        done() {
          const n = V.length / 8,
            b = new ArrayBuffer(n * SIZE),
            f = new Float32Array(b),
            i8 = new Int8Array(b),
            u8 = new Uint8Array(b),
            u16 = new Uint16Array(b),
            lo = [9, 9, 9],
            hi = [-9, -9, -9],
            s8 = (x) => Math.round(clamp(x, -1, 1) * 127);
          for (let v = 0; v < n; v++) {
            const [p, m, ao, u, w, q, t, sway] = V.slice(v * 8, v * 8 + 8),
              o = v * SIZE;
            for (let k = 0; k < 3; k++) {
              f[v * 7 + k] = p[k];
              lo[k] = min(lo[k], p[k]);
              hi[k] = max(hi[k], p[k]);
              i8[o + 12 + k] = s8(m[k]);
              i8[o + 24 + k] = s8(t[k]);
            }
            i8[o + 15] = s8(ao);
            i8[o + 27] = s8(sway);
            u16[(o + 16) / 2] = Math.round(clamp(u / 16) * 65535);
            u16[(o + 18) / 2] = Math.round(clamp(w / 16) * 65535);
            for (let k = 0; k < 4; k++) u8[o + 20 + k] = Math.round(clamp(q[k], 0, 255));
          }
          return { data: b, index: new (n > 65535 ? Uint32Array : Uint16Array)(I), n: I.length, box: [lo, hi] };
        },
      };
    return W;
  }
  /** Kurve durch die Punkte P in n Schritten (Catmull-Rom); k > 1 legt die Schritte am Anfang dichter. */
  const curve = (P, n, k = 1) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const u = Math.pow(i / n, k) * (P.length - 1),
        j = min(P.length - 2, floor(u)),
        t = u - j,
        [a, b, c, d] = [P[max(0, j - 1)], P[j], P[j + 1], P[min(P.length - 1, j + 2)]];
      return [0, 1, 2].map((e) => 0.5 * (2 * b[e] + (c[e] - a[e]) * t + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * t * t + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * t * t * t));
    });

  // ---------- Baupläne ----------
  // Ein Plan nennt Äste limbs { P: Punkte, a, b: Dicke unten und oben, trunk }, Ballen puffs { c: Mitte, r, l: Bild }, Nadeläste
  // whorls, Wedel fronds, Gezweig sprigs, Bilder von der Seite sides, Früchte und Polster balls, Steine stones. Daraus entstehen
  // drei Fassungen: 0 nah, 1 auf der Karte, 2 fern. Alle folgen demselben Plan, deshalb fällt der Wechsel kaum auf.
  /** Laubbaum. fork: Höhe der Gabel, r Stammdicke, mid, rx, ry: Mitte und Halbmesser der Krone, rows: [[Höhe −1 … 1, Zahl, Größe]] */
  const leafy = (o) => (rnd) => {
    const lean = (o.lean || 0.03) * (0.5 + rnd()),
      la = rnd() * TAU,
      F = [cos(la) * lean, o.fork, sin(la) * lean],
      P = { bark: o.bark, limbs: [], puffs: [], mid: [F[0] * 0.6, o.mid, F[2] * 0.6], rad: [o.rx, o.ry], sy: o.sy ?? 0.85, hang: o.hang, size: o.rows[1][2] };
    P.limbs.push({ P: [[0, -0.05, 0], [-F[0] * 0.5, o.fork * 0.45, -F[2] * 0.4], F, [F[0] * 0.8, o.mid + o.ry * 0.35, F[2] * 0.8]], a: o.r, b: o.r * 0.3, trunk: 1, flare: o.flare ?? 1, root: o.root });
    let twist = rnd() * TAU;
    for (const [e, n, s] of o.rows) {
      twist += 2.4;
      for (let i = 0; i < n; i++) {
        const a = twist + ((i + (rnd() - 0.5) * 0.6) / n) * TAU,
          R = sqrt(max(0, 1 - e * e)) * o.rx * (0.82 + 0.36 * rnd()),
          c = [P.mid[0] + cos(a) * R, o.mid + (e + (rnd() - 0.5) * 0.22) * o.ry, P.mid[2] + sin(a) * R];
        P.puffs.push({ c, r: s * (0.86 + 0.3 * rnd()), l: o.leaf, tone: rnd(), warm: rnd() });
        if (R > 0.05 && (o.boughs ?? 1)) {
          const t = clamp(0.35 + 0.5 * (e + 0.6) + 0.2 * rnd(), 0.2, 1),
            s0 = [F[0] * t, mix(o.fork * 0.75, o.mid, t), F[2] * t];
          P.limbs.push({ P: [s0, [mix(s0[0], c[0], 0.45), mix(s0[1], c[1], 0.3), mix(s0[2], c[2], 0.45)], c], a: o.r * 0.42, b: o.r * 0.1, k: i });
        }
      }
    }
    // Lianen hängen aus der Krone
    for (let i = 0; i < (o.vines || 0); i++) {
      const { c, r } = P.puffs[floor(rnd() * P.puffs.length)],
        l = 0.2 + 0.3 * rnd();
      P.limbs.push({ P: [[c[0], c[1] - r * 0.3, c[2]], [c[0] + 0.01, c[1] - l * 0.6, c[2]], [c[0] - 0.02, max(0.05, c[1] - l), c[2] + 0.02]], a: 0.0035, b: 0.0025, k: i * 2, c: "#4f6a34" });
    }
    return P;
  };
  /** Nadelbaum mit Astkränzen: h Höhe, low: unterster Kranz, reach: Länge der untersten Äste, n Kränze, arch: Neigung unten und oben */
  const spired = (o) => (rnd) => {
    const la = rnd() * TAU,
      k = 0.03 * rnd(),
      top = [cos(la) * k, o.h * (0.92 + 0.16 * rnd()), sin(la) * k],
      P = { bark: o.bark, limbs: [{ P: [[0, -0.05, 0], [-top[0] * 0.4, top[1] * 0.5, -top[2] * 0.4], top], a: o.r, b: 0.004, trunk: 1, flare: 0.7 }], puffs: [], mid: [0, top[1] * 0.4, 0], rad: [o.reach, top[1] * 0.6], sy: 1, size: 1, whorls: [] };
    for (let i = 0; i < o.n; i++) {
      const t = i / (o.n - 1),
        y = mix(o.low, 0.965, Math.pow(t, 0.92));
      P.whorls.push({ t, y: y * top[1], x: [mix(-top[0] * 0.3, top[0], y), mix(-top[2] * 0.3, top[2], y)], len: o.reach * (0.13 + 0.87 * Math.pow(1 - t, o.pow || 0.85)) * (0.88 + 0.24 * rnd()), up: mix(o.arch[0], o.arch[1], t * t), a: i * 2.1 + rnd(), n: o.whorl || 6, l: o.leaf, u: o.under || o.leaf, tone: rnd() });
    }
    return P;
  };
  /** Palme, Staude oder Farn: Stämme (r = 0: keiner) mit einer Krone aus Wedeln. Die jungen stehen auf, die alten hängen, darunter
      am Stamm die trockenen. up: Neigung der jungen und der alten, sag: wie weit sie sich biegen, roof: Knick an der Rippe */
  const palmy = (o) => (rnd) => {
    const P = { bark: o.bark, limbs: [], puffs: [], fronds: [], balls: [], mid: [0, o.h, 0], rad: [o.len, o.len], sy: 1, size: 1 },
      N = o.stems || 1,
      turn = rnd() * TAU;
    for (let k = 0; k < N; k++) {
      const a = turn + (k / N) * TAU + rnd() * 0.6,
        q = N > 1 ? o.spread * (0.7 + 0.6 * rnd()) : 0,
        [x, z] = [cos(a), sin(a)],
        lean = (o.lean || 0) * (0.45 + rnd()),
        h = o.h * (k ? 0.68 + 0.3 * rnd() : 0.9 + 0.2 * rnd()),
        top = [x * (q + lean), h, z * (q + lean)];
      // Unten schräg, oben steil: So wachsen Palmen zum Licht
      if (o.r) P.limbs.push({ P: [[x * q, -0.05, z * q], [x * (q + lean * 0.3), h * 0.26, z * (q + lean * 0.3)], [x * (q + lean * 0.8), h * 0.66, z * (q + lean * 0.8)], top], a: o.r, b: o.r * (o.taper ?? 0.62), trunk: 1, flare: o.flare ?? 0.7, kind: o.kind });
      if (!k) P.mid = top;
      for (let i = 0; i < o.n; i++) {
        const t = i / (o.n - 1);
        P.fronds.push({
          at: [top[0], top[1] + 0.012 - 0.03 * t, top[2]],
          a: turn + k + i * 2.39996 + (rnd() - 0.5) * 0.4,
          up: mix(o.up[0], o.up[1], Math.pow(t, 0.8)) + (rnd() - 0.5) * 0.3,
          len: o.len * (t < 0.12 ? 0.7 : 0.82 + 0.3 * rnd()),
          wide: o.wide,
          sag: o.sag * (0.7 + 0.6 * rnd()),
          roof: o.roof ?? 0.45,
          l: o.leaf,
          c: o.solid,
          tone: rnd(),
          warm: 0.15 + 0.7 * t * rnd(),
        });
      }
      for (let i = 0; i < (o.dry || 0); i++)
        P.fronds.push({ at: [top[0], h - 0.015 - 0.04 * rnd(), top[2]], a: turn + (i + rnd() * 0.7) * (TAU / o.dry), up: -0.75 - 0.5 * rnd(), len: o.len * (0.5 + 0.35 * rnd()), wide: o.wide * 0.75, sag: 0.7, roof: 0.3, l: "drypalm", tone: 0.3 + 0.4 * rnd(), warm: 0.5 });
      for (let i = 0; i < (o.nuts || 0); i++) {
        const w = turn + i * 2.4;
        P.balls.push({ c: [top[0] + cos(w) * 0.03, h - 0.035 - 0.012 * (i % 2), top[2] + sin(w) * 0.03], r: [0.019, 0.023, 0.019], col: i % 3 ? "#7c8a3e" : "#7a5230" });
      }
      for (let i = 0; i < (o.dates || 0); i++) {
        const w = turn + (i * TAU) / o.dates;
        P.balls.push({ c: [top[0] + cos(w) * 0.05, h - 0.07, top[2] + sin(w) * 0.05], r: [0.02, 0.045, 0.02], col: "#b5702c" });
      }
    }
    return P;
  };
  /** Kahler Baum: krummer Stamm, Äste, die sich verjüngen, daran Gezweig. low: unterster Ast, stub: Dicke am Ende des Stamms */
  const bare = (o) => (rnd) => {
    const la = rnd() * TAU,
      k = o.lean * (0.5 + rnd()),
      h = o.h * (0.86 + 0.28 * rnd()),
      T = [[0, -0.12, 0], [cos(la) * k * 0.7, h * 0.35, sin(la) * k * 0.7], [cos(la + 1.4) * k * 0.6, h * 0.7, sin(la + 1.4) * k * 0.6], [cos(la) * k * 1.5, h, sin(la) * k * 1.5]],
      C = curve(T, 20),
      P = { bark: o.bark, limbs: [{ P: T, a: o.r, b: o.r * (o.stub ?? 0.25), trunk: 1, flare: o.flare ?? 0.9 }], puffs: [], sprigs: [], mid: [0, h * 0.6, 0], rad: [o.reach, h * 0.4], sy: 1, size: 1 };
    for (let i = 0; i < o.n; i++) {
      const t = mix(o.low, 0.97, (i + rnd() * 0.7) / o.n),
        p = C[Math.round(t * 20)],
        a = la + i * 2.4 + rnd() * 0.7,
        l = o.reach * (1.15 - 0.6 * t) * (0.65 + 0.6 * rnd()),
        up = 0.3 + 0.55 * rnd() + 0.45 * t,
        e = [p[0] + cos(a) * cos(up) * l, p[1] + sin(up) * l, p[2] + sin(a) * cos(up) * l],
        m = mix3(p, e, 0.5),
        d = (q, v) => norm([cos(a + q) * cos(v), sin(v), sin(a + q) * cos(v)]);
      m[1] -= 0.14 * l;
      P.limbs.push({ P: [p, m, e], a: o.r * 0.5 * (1.15 - 0.6 * t), b: o.r * 0.1, k: i * 2 });
      if (!o.leaf) continue;
      P.sprigs.push({ p: mix3(m, e, 0.75), d: d((rnd() - 0.5) * 0.5, up + 0.35), len: l * 0.95, l: o.leaf }, { p: m, d: d(rnd() < 0.5 ? 0.9 : -0.9, up + 0.2), len: l * 0.75, l: o.leaf });
    }
    if (o.leaf && !o.stub) P.sprigs.push({ p: C[18], d: norm([cos(la) * 0.3, 1, sin(la) * 0.3]), len: o.reach, l: o.leaf });
    return P;
  };
  /** Busch aus Ballen am Boden: [[x, y, z, r]] */
  const shrub = (leaf, L, o = {}) => (rnd) => {
    const t = rnd() * TAU,
      R = max(...L.map(([x, , z, r]) => hypot(x, z) + r * 0.6)),
      H = max(...L.map(([, y, , r]) => y + r * 0.6));
    return {
      bark: "#5a4a3a",
      limbs: [],
      mid: [0, H * 0.2, 0],
      rad: [R, H],
      sy: o.sy || 0.8,
      size: L[0][3],
      puffs: L.map(([x, y, z, r]) => ({ c: [x * cos(t) - z * sin(t) + (rnd() - 0.5) * r * 0.5, y, x * sin(t) + z * cos(t) + (rnd() - 0.5) * r * 0.5], r: r * (0.84 + 0.32 * rnd()), l: leaf, tone: rnd(), warm: rnd() })),
    };
  };
  /** Kraut aus Bildern von der Seite, über Kreuz gestellt: n Bilder, w halbe Breite, h Höhe, r Streuung */
  const herb = (leaf, { n = 5, w = 0.09, h = 0.16, r = 0.03 } = {}) => (rnd) => ({
    limbs: [],
    puffs: [],
    balls: [],
    sides: Array.from({ length: n }, (_, i) => {
      const a = rnd() * TAU,
        q = r * sqrt(rnd()) * (i ? 1 : 0);
      return { x: cos(a) * q, z: sin(a) * q, a: (i / n) * PI + (rnd() - 0.5) * 0.5, w: w * (0.8 + 0.4 * rnd()), h: h * (0.72 + 0.5 * rnd()), l: leaf, tone: rnd(), warm: rnd() };
    }),
    mid: [0, h * 0.5, 0],
    rad: [w, h * 0.5],
    sy: 1,
    size: 1,
  });
  // Felsen je Landschaft: Farbe, Kanten, Zuschnitt
  const CLIFF = {
    temperate: { c: "#8a8071", hard: 13, top: 0.42, rough: 0.09 },
    tropic: { c: "#7d7864", hard: 10, top: 0.35, rough: 0.1 },
    desert: { c: "#b5855a", hard: 9, top: 0.3, ledge: 0.09, rough: 0.07 },
    arctic: { c: "#767c84", hard: 15, top: 0.5, rough: 0.08 },
    volcanic: { c: "#4c4645", hard: 14, top: 0.5, rough: 0.11 },
  };
  /** Gruppen aus Steinen: [x, z, Halbmesser, Höhe, Fuß]. Auch props.js baut daraus, für Umriss und Sichtprüfung. */
  const ROCKS = {
    temperate_rock0: [[0, 0, 0.13, 0.13], [0.13, 0.07, 0.06, 0.06]],
    temperate_rock1: [[-0.05, 0, 0.19, 0.22], [0.16, 0.05, 0.1, 0.13], [0.05, 0.16, 0.06, 0.06]],
    temperate_crag0: [[0, 0, 0.22, 0.52], [0.2, 0.08, 0.15, 0.3], [-0.18, 0.1, 0.12, 0.2]],
    temperate_crag1: [[0, -0.02, 0.24, 0.82], [-0.21, 0.05, 0.17, 0.5], [0.2, 0.1, 0.16, 0.36], [0.02, 0.2, 0.11, 0.18]],
    temperate_pebbles: [[0, 0, 0.08, 0.07], [0.12, 0.04, 0.05, 0.04], [-0.1, 0.07, 0.045, 0.035], [0.04, 0.11, 0.035, 0.03]],
    tropic_rock0: [[0, 0, 0.13, 0.15], [0.12, 0.06, 0.07, 0.07]],
    tropic_rock1: [[-0.04, 0, 0.17, 0.27], [0.14, 0.04, 0.1, 0.15]],
    tropic_crag0: [[0, 0, 0.19, 0.58], [0.18, 0.06, 0.13, 0.36], [-0.17, 0.08, 0.11, 0.24]],
    tropic_crag1: [[0, -0.03, 0.2, 0.86], [-0.19, 0.03, 0.15, 0.6], [0.18, 0.08, 0.14, 0.44], [0, 0.18, 0.1, 0.22]],
    desert_rock0: [[0, 0, 0.14, 0.12], [0.13, 0.07, 0.06, 0.05]],
    desert_rock1: [[-0.04, 0, 0.18, 0.24], [0.15, 0.05, 0.1, 0.12], [0.03, 0.16, 0.05, 0.05]],
    desert_hoodoo: [[0, 0, 0.15, 0.2], [0.01, 0, 0.085, 0.47], [0.01, 0, 0.135, 0.13, 0.42]],
    desert_crag0: [[0, 0, 0.25, 0.5], [0.22, 0.08, 0.15, 0.27], [-0.2, 0.09, 0.13, 0.18]],
    desert_crag1: [[-0.02, -0.03, 0.27, 0.78], [0.21, 0.03, 0.18, 0.52], [-0.2, 0.12, 0.15, 0.3], [0.08, 0.2, 0.1, 0.14]],
    desert_pebbles: [[0, 0, 0.08, 0.06], [0.11, 0.05, 0.05, 0.04], [-0.1, 0.06, 0.04, 0.03]],
    arctic_rock0: [[0, 0, 0.13, 0.14], [0.12, 0.07, 0.06, 0.06]],
    arctic_rock1: [[-0.04, 0, 0.18, 0.24], [0.15, 0.05, 0.1, 0.13]],
    arctic_crag0: [[0, 0, 0.23, 0.55], [0.2, 0.08, 0.15, 0.32], [-0.19, 0.09, 0.13, 0.2]],
    arctic_crag1: [[0, -0.02, 0.25, 0.86], [-0.21, 0.05, 0.17, 0.54], [0.2, 0.1, 0.16, 0.36], [0.02, 0.2, 0.12, 0.17]],
    volcanic_rock0: [[0, 0, 0.13, 0.13], [0.12, 0.07, 0.06, 0.06]],
    volcanic_rock1: [[-0.04, 0, 0.18, 0.26], [0.15, 0.05, 0.1, 0.13]],
    volcanic_crag0: [[0, 0, 0.21, 0.55], [0.18, 0.08, 0.14, 0.32], [-0.17, 0.08, 0.12, 0.2]],
    volcanic_crag1: [[0, -0.02, 0.23, 0.88], [-0.19, 0.05, 0.16, 0.55], [0.18, 0.1, 0.15, 0.38], [0.02, 0.18, 0.11, 0.18]],
    volcanic_pebbles: [[0, 0, 0.08, 0.06], [0.11, 0.05, 0.05, 0.04], [-0.1, 0.06, 0.045, 0.03], [0.03, 0.11, 0.03, 0.025]],
  };
  const heap = (L, o) => (rnd) => {
    const R = max(...L.map(([x, z, r]) => hypot(x, z) + r)),
      H = max(...L.map(([, , , h, y = 0]) => y + h)),
      stones = L.map(([x, z, r, h, y]) => ({ ...o, x, z, y, r: r * (0.92 + 0.2 * rnd()), h: h * (0.88 + 0.24 * rnd()) }));
    return { limbs: [], puffs: [], balls: [], stones, mid: [0, H / 2, 0], rad: [R, H / 2], sy: 1, size: 1 };
  };
  /** Treibholz: ein ausgeblichener Ast am Boden mit Wurzelrest und abgebrochenen Zweigen. */
  const drift = (c) => (rnd) => {
    const g = rnd() < 0.5 ? 1 : -1,
      M = [[-0.26, 0.022, 0.05 * g], [-0.13, 0.026, -0.015 * g], [0.02, 0.034, -0.035 * g], [0.15, 0.05 + 0.03 * rnd(), 0.01 * g], [0.28, 0.07 + 0.07 * rnd(), 0.07 * g]],
      L = [{ P: M, a: 0.031, b: 0.007, trunk: 1, bulge: 0.2, min: 3 }],
      twig = (t, a, l, r) => {
        const p = curve(M, 20)[Math.round(t * 20)],
          e = [p[0] + cos(a) * l * 0.8, p[1] + l * (0.35 + 0.4 * rnd()), p[2] + sin(a) * l * 0.8];
        L.push({ P: [p, [mix(p[0], e[0], 0.5), mix(p[1], e[1], 0.32), mix(p[2], e[2], 0.5)], e], a: r, b: r * 0.35, k: L.length * 2 });
      };
    twig(0.42, 0.9 * g, 0.13, 0.013);
    twig(0.62, -1.1 * g, 0.12, 0.01);
    twig(0.8, 0.8 * g, 0.09, 0.007);
    // Wurzelrest: kurze, auseinanderstrebende Stummel
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + rnd();
      L.push({ P: [[-0.25, 0.024, 0.048 * g], [-0.28, 0.026 + 0.012 * sin(a), 0.055 * g + 0.02 * cos(a)], [-0.31, max(0.006, 0.026 + 0.035 * sin(a)), 0.06 * g + 0.045 * cos(a)]], a: 0.015, b: 0.004, k: i * 2 });
    }
    return { bark: c, limbs: L.map((l) => ({ ...l, kind: "wood", flare: 0 })), puffs: [], mid: [0, 0.05, 0], rad: [0.3, 0.1], sy: 1, size: 1 };
  };
  const PLAN = {
    oak: leafy({ fork: 0.24, r: 0.038, mid: 0.54, rx: 0.29, ry: 0.21, leaf: "oak", bark: "#6b5a48", sy: 0.72, rows: [[-0.6, 7, 0.1], [-0.05, 7, 0.115], [0.5, 6, 0.11], [1.05, 3, 0.1], [0, 1, 0.15]] }),
    linden: leafy({ fork: 0.24, r: 0.032, mid: 0.54, rx: 0.21, ry: 0.29, leaf: "beech", bark: "#7a7468", sy: 0.8, rows: [[-0.8, 5, 0.09], [-0.4, 7, 0.1], [0.05, 6, 0.11], [0.5, 5, 0.1], [0.95, 3, 0.085], [0, 1, 0.13]] }),
    birch: leafy({ fork: 0.36, r: 0.018, mid: 0.58, rx: 0.14, ry: 0.28, leaf: "birch", bark: "#e4dfd2", flare: 0.4, sy: 1.15, hang: 1, rows: [[-0.85, 4, 0.062], [-0.45, 5, 0.07], [-0.05, 5, 0.074], [0.35, 4, 0.07], [0.75, 3, 0.062], [1.15, 1, 0.052]] }),
    apple: leafy({ fork: 0.15, r: 0.03, mid: 0.35, rx: 0.2, ry: 0.13, leaf: "apple", bark: "#6f6152", sy: 0.75, rows: [[-0.4, 6, 0.08], [0.15, 6, 0.09], [0.8, 4, 0.085], [0, 1, 0.13]] }),
    pine: leafy({ fork: 0.5, r: 0.025, mid: 0.72, rx: 0.2, ry: 0.13, leaf: "pine", bark: ["#6e5a4b", "#a06a44"], flare: 0.5, sy: 0.55, lean: 0.07, rows: [[-1.1, 2, 0.075], [-0.5, 4, 0.09], [0.3, 5, 0.1], [1.05, 2, 0.09]] }),
    spruce: spired({ h: 0.98, r: 0.028, low: 0.1, reach: 0.25, n: 17, arch: [-0.3, 0.7], leaf: "spruce", bark: "#5d4a3c" }),
    temperate_bush: shrub("beech", [[-0.05, 0.05, 0, 0.085], [0.07, 0.045, 0.03, 0.07], [0.0, 0.085, 0.01, 0.07]]),
    temperate_grass: herb("grass", { w: 0.1, h: 0.13, r: 0.05 }),
    temperate_flowers: herb("daisy", { w: 0.085, h: 0.14, r: 0.05 }),
    temperate_poppy: herb("poppy", { w: 0.085, h: 0.15, r: 0.05 }),
    temperate_fern: palmy({ h: 0, r: 0, n: 13, len: 0.17, wide: 0.044, sag: 1.5, up: [1.25, 0.45], leaf: "fern", roof: 0.2 }),
    temperate_reed: (rnd) => {
      const P = herb("reed", { n: 5, w: 0.1, h: 0.25, r: 0.035 })(rnd);
      // Kolben auf gebogenen Stängeln, darüber die dünne Spitze
      for (let i = 0; i < 6; i++) {
        const a = i * 2.4 + rnd(),
          q = 0.012 + 0.05 * sqrt(rnd()),
          h = 0.2 + 0.13 * rnd(),
          l = 0.02 + 0.05 * rnd(),
          x = cos(a),
          z = sin(a),
          at = (t) => [x * (q + l * t * t), h * t - 0.02, z * (q + l * t * t)];
        P.limbs.push({ P: [at(0), at(0.45), at(0.8)], a: 0.0032, b: 0.0026, trunk: 1, flare: 0, kind: "skin", c: ["#5f6e3a", "#8a8a4e"] });
        P.limbs.push({ P: [at(0.78), at(0.88), at(0.98)], cob: 0.0076, trunk: 1, flare: 0, kind: "skin", c: "#5d3a24" });
        P.limbs.push({ P: [at(0.97), at(1.04), at(1.1)], a: 0.002, b: 0.0008, k: 0, kind: "skin", c: "#8f7a48" });
      }
      return P;
    },
    temperate_shrooms: (rnd) => {
      const P = heap([], {})(rnd);
      for (let i = 0; i < 4; i++) {
        const a = i * 2.4 + rnd(),
          q = 0.055 * sqrt(rnd() + 0.1),
          h = 0.022 + 0.026 * rnd(),
          x = cos(a) * q,
          z = sin(a) * q;
        P.limbs.push({ P: [[x, -0.01, z], [x, h * 0.5, z], [x + 0.003, h, z]], a: 0.006, b: 0.005, trunk: 1, flare: 0, kind: "skin", c: "#d9cdb2" });
        P.balls.push({ c: [x + 0.003, h, z], r: [0.017, 0.012, 0.017].map((v) => v * (0.8 + 0.5 * rnd())), col: i % 3 ? "#8f5c34" : "#b07a48", big: 1, flat: 1 });
      }
      return { ...P, mid: [0, 0.02, 0], rad: [0.07, 0.03] };
    },
    temperate_stump: (rnd) => ({ bark: "#6b5a48", limbs: [{ P: [[0, -0.05, 0], [0.002, 0.03, 0], [0.004, 0.06 + 0.03 * rnd(), 0.004]], a: 0.05, b: 0.042, trunk: 1, flare: 0.8, cut: "#c4a272" }], puffs: [], mid: [0, 0.04, 0], rad: [0.09, 0.04], sy: 1, size: 1 }),
    temperate_driftwood: drift(["#a99a84", "#c6baa6"]),
    // ---- Tropen
    palm: palmy({ h: 0.74, r: 0.021, lean: 0.2, n: 19, len: 0.37, wide: 0.12, sag: 1.75, up: [1.35, -0.35], leaf: "palm", bark: ["#7c6a54", "#9a8a72"], kind: "palm", dry: 4, nuts: 6 }),
    palm2: palmy({ stems: 2, spread: 0.045, h: 0.52, r: 0.017, lean: 0.12, n: 15, len: 0.27, wide: 0.095, sag: 1.6, up: [1.3, -0.25], leaf: "palm", bark: ["#7c6a54", "#9a8a72"], kind: "palm", dry: 3 }),
    banana: palmy({ stems: 3, spread: 0.08, h: 0.25, r: 0.024, lean: 0.05, n: 9, len: 0.29, wide: 0.075, sag: 1.5, up: [1.4, 0.35], leaf: "banana", bark: ["#6f6a3c", "#8a9a55"], kind: "skin", flare: 0.3, roof: -0.3, dry: 2 }),
    kapok: leafy({ fork: 0.6, r: 0.034, mid: 0.8, rx: 0.26, ry: 0.1, leaf: "jungle", bark: "#8d8270", flare: 3.4, root: 0.1, sy: 0.62, lean: 0.04, vines: 9, rows: [[-0.8, 6, 0.1], [0.0, 8, 0.115], [0.8, 5, 0.115], [1.2, 2, 0.1], [0, 1, 0.14]] }),
    tropic_fern: palmy({ h: 0, r: 0, n: 14, len: 0.21, wide: 0.054, sag: 1.6, up: [1.25, 0.4], leaf: "fern", roof: 0.2 }),
    tropic_taro: palmy({ h: 0, r: 0, n: 9, len: 0.2, wide: 0.062, sag: 1.5, up: [1.45, 0.65], leaf: "taro", roof: -0.15 }),
    tropic_hibiscus: shrub("hibiscus", [[-0.05, 0.06, 0, 0.09], [0.07, 0.055, 0.03, 0.08], [0, 0.12, -0.01, 0.08]]),
    tropic_bamboo: (rnd) => {
      const P = shrub("bamboo", [[0, 0.3, 0, 0.06]])(rnd);
      P.puffs = [];
      for (let i = 0; i < 5; i++) {
        const a = i * 2.4 + rnd(),
          h = 0.42 + 0.2 * rnd(),
          l = 0.05 + 0.1 * rnd(),
          at = (t) => [cos(a) * (0.03 + l * t * t), h * t - 0.02, sin(a) * (0.03 + l * t * t)];
        P.limbs.push({ P: [at(0), at(0.4), at(0.75), at(1)], a: 0.0085, b: 0.003, trunk: 1, flare: 0, kind: "skin", c: ["#6f8440", "#a3ac58"] });
        for (const t of [0.55, 0.78, 0.98]) P.puffs.push({ c: at(t), r: 0.05 + 0.02 * rnd(), l: "bamboo", tone: rnd(), warm: rnd() });
      }
      return { ...P, mid: [0, 0.35, 0], rad: [0.16, 0.25] };
    },
    tropic_palmlog: drift(["#8a7860", "#a8967a"]),
    // ---- Wüste
    acacia: leafy({ fork: 0.17, r: 0.026, mid: 0.5, rx: 0.27, ry: 0.035, leaf: "acacia", bark: "#6b4c36", flare: 0.6, sy: 0.42, lean: 0.07, rows: [[-0.6, 5, 0.085], [0.2, 7, 0.1], [0.95, 4, 0.1], [0, 1, 0.12]] }),
    datepalm: palmy({ h: 0.56, r: 0.029, lean: 0.04, n: 32, len: 0.28, wide: 0.075, sag: 1.0, up: [1.45, -0.5], leaf: "date", bark: ["#6f573c", "#8f7250"], kind: "palm", taper: 0.85, dry: 7, dates: 3 }),
    cypress: (rnd) => {
      // Säule: Ballen in einer engen Schraube, damit keine Stockwerke entstehen
      const h = 0.84 * (0.9 + 0.2 * rnd()),
        t0 = rnd() * TAU,
        P = { bark: "#6b4c36", limbs: [{ P: [[0, -0.05, 0], [0.003, h * 0.4, 0], [0, h * 0.9, 0.004]], a: 0.02, b: 0.006, trunk: 1, flare: 0.4 }], puffs: [], mid: [0, h * 0.52, 0], rad: [0.085, h * 0.5], sy: 1.9, size: 0.06, hang: -1 };
      for (let i = 0; i < 24; i++) {
        const t = i / 23,
          w = 0.075 * Math.pow(sin(PI * Math.pow(0.1 + 0.9 * t, 0.62)), 0.7) + 0.012, // unten rund, oben spitz
          a = t0 + i * 2.39996;
        P.puffs.push({ c: [cos(a) * w * 0.55, h * (0.1 + 0.87 * t), sin(a) * w * 0.55], r: w * 0.78, l: "cypress", tone: rnd(), warm: rnd() });
      }
      return P;
    },
    saguaro: (rnd) => {
      const c = ["#5a7442", "#6f8a50"],
        L = [{ P: [[0, -0.05, 0], [0.004, 0.24, 0], [0, 0.48 + 0.12 * rnd(), 0.004]], a: 0.036, b: 0.034, rep: 11, k: 0 }],
        t = rnd() * TAU;
      for (let i = 0; i < 2 + floor(rnd() * 2); i++) {
        const a = t + i * 2.3 + rnd() * 0.4,
          y = 0.17 + 0.1 * rnd(),
          q = 0.085 + 0.03 * rnd(),
          e = y + 0.14 + 0.13 * rnd(),
          [x, z] = [cos(a), sin(a)];
        L.push({ P: [[x * 0.02, y, z * 0.02], [x * q * 0.75, y + 0.012, z * q * 0.75], [x * q, y + 0.06, z * q], [x * q, e, z * q]], a: 0.024, b: 0.023, rep: 8, min: 3 });
      }
      return { bark: c, limbs: L.map((l) => ({ ...l, trunk: 1, flare: 0, kind: "cactus", dome: 1, c })), puffs: [], balls: [{ c: [0, L[0].P[2][1], 0.004], r: [0.02, 0.012, 0.02], col: "#d98a96" }], mid: [0, 0.3, 0], rad: [0.15, 0.3], sy: 1, size: 1 };
    },
    desert_barrel: (rnd) => {
      const P = heap([], {})(rnd),
        t = rnd() * TAU;
      for (const [q, w, r0] of [[0, 0, 0.062], [0.09, 0, 0.042], [0.085, 1.6, 0.034]]) {
        const r = r0 * (0.8 + 0.4 * rnd()),
          [x, y, z] = [cos(t + w) * q, r * 0.8, sin(t + w) * q];
        P.balls.push({ c: [x, y, z], r: [r, r * 1.05, r], col: "#66803f", kind: "cactus", rep: 12, big: 1 });
        for (let i = 0; i < 3; i++) P.balls.push({ c: [x + cos(i * 2.1) * r * 0.25, y + r * 1.02, z + sin(i * 2.1) * r * 0.25], r: [r * 0.2, r * 0.16, r * 0.2], col: i ? "#e0a03c" : "#d9704a" });
      }
      return { ...P, mid: [0, 0.05, 0], rad: [0.12, 0.06] };
    },
    desert_opuntia: (rnd) => {
      const P = heap([], {})(rnd),
        pad = (p, a, tilt, r, d) => {
          const u = [cos(a) * sin(tilt), cos(tilt), sin(a) * sin(tilt)],
            f = norm(cross(u, [cos(a + 1.2 * d), 0, sin(a + 1.2 * d)])),
            w = cross(u, f),
            c = [0, 1, 2].map((k) => p[k] + u[k] * r * 0.92);
          P.balls.push({ c, axes: [w.map((v) => v * r * 0.78), u.map((v) => v * r), f.map((v) => v * r * 0.2)], col: ["#647c42", "#74904c", "#84a058"][d], kind: "cactus", rep: 3, big: 1, flat: 1 });
          const e = [0, 1, 2].map((k) => c[k] + u[k] * r * 0.85);
          if (d > 1 || rnd() < 0.25) for (const g of [-0.5, 0.3]) P.balls.push({ c: [0, 1, 2].map((k) => e[k] + w[k] * r * g + u[k] * 0.006), r: [0.008, 0.012, 0.008], col: "#c9604a" });
          else for (const g of [-1, 1]) pad([0, 1, 2].map((k) => e[k] + w[k] * r * 0.35 * g), rnd() * TAU, tilt * 0.4 + 0.35 + 0.3 * rnd(), r * 0.8, d + 1);
        };
      pad([0, -0.015, 0], rnd() * 6, 0.12, 0.064, 0);
      pad([0.055, -0.015, 0.03], rnd() * 6, 0.3, 0.05, 1);
      return { ...P, mid: [0, 0.1, 0], rad: [0.12, 0.1] };
    },
    desert_agave: palmy({ h: 0, r: 0, n: 17, len: 0.15, wide: 0.02, sag: -0.35, up: [1.45, 0.3], solid: "#80967e", roof: -0.6 }),
    desert_thorn: (rnd) => ({
      limbs: [],
      puffs: [],
      sprigs: Array.from({ length: 9 }, (_, i) => {
        const a = i * 2.4 + rnd(),
          v = 0.45 + 0.8 * rnd();
        return { p: [0, 0, 0], d: [cos(a) * cos(v), sin(v), sin(a) * cos(v)], len: 0.13 + 0.05 * rnd(), l: "thorn" };
      }),
      mid: [0, 0.07, 0],
      rad: [0.13, 0.08],
      sy: 1,
      size: 1,
    }),
    desert_esparto: herb("esparto", { w: 0.12, h: 0.17, r: 0.02 }),
    desert_driftwood: drift(["#b5a284", "#d2c4a6"]),
    // ---- Schnee
    fir: spired({ h: 0.98, r: 0.028, low: 0.08, reach: 0.25, n: 17, arch: [-0.45, 0.65], leaf: "fir", under: "firlow", bark: "#4f3c30" }),
    fir2: spired({ h: 0.58, r: 0.024, low: 0.05, reach: 0.23, n: 12, arch: [-0.45, 0.6], leaf: "fir", under: "firlow", bark: "#4f3c30", pow: 0.75 }),
    larch: spired({ h: 0.88, r: 0.024, low: 0.16, reach: 0.21, n: 14, arch: [-0.05, 0.7], leaf: "larch", bark: "#6d5a4a", whorl: 5 }),
    snag: bare({ h: 0.72, r: 0.022, lean: 0.06, n: 9, low: 0.3, reach: 0.22, leaf: "twigs", bark: "#ded8cc" }),
    arctic_drift: heap([[0, 0, 0.085, 0.06], [0.1, 0.05, 0.05, 0.04], [-0.06, 0.08, 0.04, 0.03]], { c: "#76818c", hard: 6, top: 0.4 }), // flache Steine unter einer Schneehaube
    arctic_heath: shrub("heath", [[0, 0.025, 0, 0.075], [0.09, 0.02, 0.04, 0.06], [-0.07, 0.02, 0.05, 0.055]], { sy: 0.6 }),
    arctic_sedge: herb("cotton", { w: 0.1, h: 0.17, r: 0.04 }),
    arctic_berries: shrub("berry", [[0, 0.045, 0, 0.075], [0.07, 0.035, 0.03, 0.055]]),
    // ---- Vulkan
    blackpine: leafy({ fork: 0.42, r: 0.025, mid: 0.6, rx: 0.21, ry: 0.13, leaf: "ashpine", bark: "#38302c", flare: 0.6, sy: 0.5, lean: 0.12, rows: [[-1.2, 2, 0.08], [-0.5, 4, 0.09], [0.35, 5, 0.1], [1.05, 2, 0.09]] }),
    ember: leafy({ fork: 0.16, r: 0.026, mid: 0.4, rx: 0.2, ry: 0.15, leaf: "maple", bark: "#2f2927", flare: 0.7, sy: 0.78, lean: 0.06, rows: [[-0.6, 5, 0.08], [0.0, 6, 0.09], [0.6, 5, 0.09], [1.05, 2, 0.08], [0, 1, 0.12]] }),
    charred: bare({ h: 0.56, r: 0.034, lean: 0.05, n: 6, low: 0.35, reach: 0.17, stub: 0.5, bark: "#2e2a29", flare: 1.1 }),
    treefern: palmy({ h: 0.38, r: 0.025, lean: 0.06, n: 17, len: 0.28, wide: 0.092, sag: 1.35, up: [1.2, 0.05], leaf: "treefern", bark: "#3a302a", taper: 0.9, roof: 0.25 }),
    volcanic_redfern: palmy({ h: 0, r: 0, n: 13, len: 0.17, wide: 0.045, sag: 1.5, up: [1.2, 0.4], leaf: "redfern", roof: 0.2 }),
    volcanic_fireweed: herb("fireweed", { w: 0.085, h: 0.2, r: 0.05 }),
    volcanic_ash: herb("ash", { w: 0.1, h: 0.14, r: 0.04 }),
    volcanic_moss: shrub("moss", [[0, 0.012, 0, 0.075], [0.09, 0.01, 0.04, 0.05], [-0.05, 0.01, 0.07, 0.05]], { sy: 0.38 }),
    volcanic_driftwood: drift(["#6e6660", "#8f867c"]),
    // ---- überall: Pricken am Dammweg, in den Schlick gesteckte Birkenruten
    prick: bare({ h: 0.44, r: 0.0085, lean: 0.045, n: 7, low: 0.45, reach: 0.14, leaf: "twigs", bark: ["#6b5a48", "#5a4a3c"], flare: 0 }),
  };
  for (const k in ROCKS) PLAN[k] = heap(ROCKS[k], CLIFF[k.split("_")[0]]);

  // ---------- Fleisch auf den Plan ----------
  /** Anteil des Himmels, den der Ort p mit der Normale n über die Ballen hinweg sieht. */
  const SKY = Array.from({ length: 12 }, (_, i) => {
    const y = 0.08 + (0.9 * (i + 0.5)) / 12,
      r = sqrt(1 - y * y);
    return [cos(i * 2.39996) * r, y, sin(i * 2.39996) * r];
  });
  function openness(P, p, n) {
    let s = 0,
      w = 0;
    for (const d of SKY) {
      const k = 0.35 + max(0, dot(d, n));
      w += k;
      let hit = 0;
      for (const { c, r } of P.puffs) {
        const q = [p[0] - c[0], (p[1] - c[1]) / P.sy, p[2] - c[2]],
          b = q[0] * d[0] + (q[1] * d[1]) / P.sy + q[2] * d[2],
          m = dot(q, q);
        if (b >= 0 && m > r * r) continue;
        const e = sqrt(max(0, m - min(0, b) ** 2)); // geringster Abstand des Strahls zur Mitte
        hit = max(hit, clamp((r * 0.95 - e) / (r * 0.5)) * (m < r * r ? 0.5 : 1));
      }
      s += k * (1 - hit);
    }
    return s / w;
  }
  const LODS = [
    { m: 15, size: 0.86, out: 0.7, tilt: 0.95, ring: 12, seg: 11, bough: [5, 4], tier: 1, fan: 1, bend: 2, roof: 0.6, wide: 0.5, stray: 1.1 },
    { m: 4.6, size: 1.12, out: 0.5, tilt: 0.6, ring: 5, seg: 3, bough: [3, 2], tier: 0.62, fan: 0.84, bend: 1, roof: 0.85, wide: 0.56, stray: 0.7 },
    { m: 2.3, size: 1.3, out: 0.36, tilt: 0.4, ring: 3, seg: 1, bough: null, tier: 0.36, fan: 0.67, bend: 1, roof: 1, wide: 0.8, stray: 0.3 },
  ];
  function flesh(P, lod, layer, seed) {
    const W = weave(),
      Q = LODS[lod],
      rnd = dice(seed * 77 + lod),
      R = P.rad;
    for (const b of P.limbs) {
      if (!b.trunk && ((!Q.bough && !P.sprigs) || (lod && b.k % 2))) continue;
      if (lod > 1 && (b.cob || b.a < 0.008)) continue;
      const seg = max(b.min || 1, b.trunk ? min(Q.seg, b.cob ? 4 - lod : b.a < 0.012 ? 4 >> lod : 99) : (Q.bough || [3, 1])[1]),
        L = curve(P.whorls && lod > 1 ? [b.P[0], mix3(b.P[0], b.P[1], 0.5)] : b.P, seg, b.dome || b.cob ? 1 : b.trunk ? 1.6 : 1),
        n = b.trunk ? max(b.cut ? 7 : 3, b.flare > 2 && !lod ? 16 : b.a < 0.012 || b.cob ? Q.ring >> 1 : Q.ring) : (Q.bough || [3])[0],
        ph = rnd() * 6,
        lobe = (w) => (b.flare > 2 ? 1.5 * Math.pow(0.5 + 0.5 * cos(w * 3 + ph), 3) : 0.8 + 0.6 * cos(w * 3 + ph)); // Brettwurzeln oder Wurzelanlauf
      W.limb(
        L,
        (t, w) => {
          if (b.cob) return b.cob * sqrt(max(0.05, 1 - Math.pow(abs(2 * t - 1), 5))) * (lod > 1 ? 1.4 : 1);
          const y = L[Math.round(t * (L.length - 1))][1],
            r = mix(b.a, b.b, Math.pow(t, 0.8)) * (1 + (b.trunk && b.flare ? b.flare * Math.exp(-max(0, y) / (b.root || 0.045)) * lobe(w) : 0) + (b.bulge || 0) * sin(t * 17 + ph) * cos(w + t * 5));
          return r * (b.dome ? sqrt(max(0, 1 - Math.pow(max(0, (t - 0.7) / 0.3), 2.4))) : 1) * (lod > 1 ? 1.15 : 1);
        },
        n,
        b.c || P.bark,
        { ao: (t) => (b.kind ? 0.95 : b.trunk ? mix(0.95, P.puffs.length ? 0.35 : 0.7, clamp((t - 0.45) * 2.2)) : mix(0.45, 0.3, t)), rep: b.rep || (b.trunk ? 2 : 1), kind: b.kind, hoop: b.kind == "palm", cut: b.cut },
      );
    }
    if (P.whorls) needles(W, P, Q, layer, rnd);
    if (P.fronds) fronds(W, P, lod, layer);
    const tint = (b) => [layer(b.l), 255 * clamp(0.36 + 0.28 * ((b.tone ?? rnd()) - 0.5) + 0.22 * rnd()), 255 * clamp((b.warm ?? 0.5) * 0.7 + 0.25 * rnd()), rnd() * 255];
    // Gezweig: Karten längs des Asts, nah zwei über Kreuz
    for (const [i, b] of (P.sprigs || []).entries()) {
      const x = b.d.map((v) => (v * b.len) / 2),
        u = norm(cross(b.d, abs(b.d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])),
        v = cross(b.d, u),
        w = rnd() * PI,
        c = [0, 1, 2].map((k) => b.p[k] + x[k] * 0.98);
      if (lod > 1 && i % 2) continue;
      for (let j = 0; j < (lod ? 1 : 2); j++) {
        const [e, f] = [cos(w + j * 1.5), sin(w + j * 1.5)],
          s = b.len * (lod > 1 ? 0.62 : 0.5);
        W.card(c, x, [0, 1, 2].map((k) => (u[k] * e + v[k] * f) * s), () => norm([b.d[0] * 0.4, 0.8, b.d[2] * 0.4]), (p) => mix(0.6, 1, clamp(p[1] * 4)), tint(b), 0.35);
      }
    }
    const S = P.sides || [],
      N = min(S.length, max(2, Math.round(S.length * [1, 0.6, 0.4][lod])));
    for (let i = 0; i < N; i++) {
      const b = S[i],
        a = (i / N) * PI + b.a - (i / S.length) * PI,
        d = [cos(a), 0, sin(a)];
      W.card([b.x, b.h / 2 - 0.012, b.z], d.map((v) => v * b.w * (lod > 1 ? 1.15 : 1)), [0, b.h / 2, 0], (p) => norm([(p[0] - b.x) * 3, 0.9, (p[2] - b.z) * 3]), (p) => mix(0.3, 1, clamp((p[1] / b.h) * 1.7)), tint(b), 0.7);
    }
    for (const b of P.balls || [])
      if (lod < 2 || b.big) {
        const [X, Y, Z] = b.axes || [[b.r[0], 0, 0], [0, b.r[1], 0], [0, 0, b.r[2]]],
          [n, m] = (b.flat ? [[9, 5], [6, 3], [4, 2]] : b.big ? [[14, 8], [7, 5], [5, 3]] : [[6, 4], [4, 2]])[lod];
        W.ball(b.c, X, Y, Z, n, m, b.kind || "skin", b.col, { rep: b.rep });
      }
    (P.stones || []).forEach((b, i) => W.stone(dice(seed * 13 + i), i ? [b.h > 0.15 ? 2 : 1, 1, 0][lod] : [b.h > 0.15 ? 3 : 2, b.h > 0.15 ? 2 : 1, b.h > 0.09 ? 1 : 0][lod], b, P.stones.filter((o) => o != b)));
    for (const B of P.puffs) {
      const m = max(1, Math.round(Q.m * clamp((B.r / P.size) ** 2, 0.6, 1.8))),
        nor = (p) => {
          const a = norm([p[0] - B.c[0], (p[1] - B.c[1]) / P.sy, p[2] - B.c[2]]),
            c = norm([(p[0] - P.mid[0]) / R[0], (p[1] - P.mid[1]) / R[1], (p[2] - P.mid[2]) / R[0]]);
          return norm(mix3(a, c, 0.55));
        },
        spin = rnd() * TAU;
      for (let i = 0; i < m; i++) {
        const y = m < 4 ? 0.75 - (i / m) * 0.9 : 1 - (1.62 * (i + 0.5)) / m,
          q = sqrt(max(0, 1 - y * y)),
          a = spin + i * 2.39996,
          d = [cos(a) * q, y, sin(a) * q],
          u = B.r * Q.out * (0.7 + 0.6 * rnd()), // ungleich weit außen, sonst wird der Ballen zur Kugel
          c = [B.c[0] + d[0] * u, B.c[1] + d[1] * u * P.sy, B.c[2] + d[2] * u];
        // Was tief in einem anderen Ballen steckt, sieht niemand
        if (P.puffs.some((o) => o != B && hypot(c[0] - o.c[0], (c[1] - o.c[1]) / P.sy, c[2] - o.c[2]) < o.r * (lod ? 0.45 : 0.55))) continue;
        const f = norm([0, 1, 2].map((k) => d[k] + (rnd() - 0.5) * 2 * Q.tilt)),
          e = norm(cross(abs(f[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], f)),
          g = cross(f, e),
          w = P.hang ? PI + (rnd() - 0.5) * 0.9 : rnd() * TAU,
          s = B.r * Q.size * (0.85 + 0.35 * rnd()),
          x = [0, 1, 2].map((k) => (e[k] * cos(w) + g[k] * sin(w)) * s),
          z = [0, 1, 2].map((k) => (g[k] * cos(w) - e[k] * sin(w)) * s),
          hi = clamp((c[1] - P.mid[1]) / R[1] * 0.5 + 0.5);
        W.card(c, x, z, nor, 0.16 + 0.84 * openness(P, c, d), [layer(B.l), 255 * clamp(0.32 + 0.22 * hi + 0.24 * (B.tone - 0.5) + 0.3 * (rnd() - 0.5)), 255 * clamp(0.5 * B.warm + 0.3 * hi + 0.25 * rnd()), rnd() * 255], 0.35 + 0.65 * rnd());
      }
    }
    return W.done();
  }
  /** Nadeläste in versetzten Kränzen: Jeder Ast ist eine Karte, an der Mittelrippe geknickt wie ein flaches Dach, darunter hängt
      ein Vorhang aus Seitentrieben. */
  function needles(W, P, Q, layer, rnd) {
    const K = P.whorls.length - 1,
      N = max(4, Math.round(K * Q.tier)),
      H = P.limbs[0].P[2][1];
    for (let j = 0; j < N; j++) {
      const f = (j / (N - 1)) * K,
        w0 = P.whorls[floor(f)],
        w1 = P.whorls[min(K, floor(f) + 1)],
        w = { ...w0 },
        gap = ((P.whorls[1].y - P.whorls[0].y) * K) / N, // Abstand der Kränze
        n = max(3, Math.round(w.n * Q.fan * (w0.t > 0.75 ? 0.75 : 1)));
      for (const k of ["t", "y", "len", "up"]) w[k] = mix(w0[k], w1[k], f - floor(f));
      for (let i = 0; i < n; i++) {
        const a = w.a + ((i + (rnd() - 0.5) * 0.5) / n) * TAU,
          len = w.len * (0.82 + 0.36 * rnd()),
          y0 = min(H * 0.98, w.y + (rnd() - 0.5) * gap * Q.stray),
          d = [cos(a), 0, sin(a)],
          side = [-sin(a), 0, cos(a)],
          wide = max(len * Q.wide, gap * (Q.bend > 1 ? 0.5 : 0.95)),
          m = Q.bend,
          up = w.up + (rnd() - 0.5) * 0.25,
          S = Array.from({ length: m + 1 }, (_, e) => {
            const t = e / m;
            return [w.x[0] + d[0] * len * t, y0 + len * (sin(up) * t - 0.2 * t * t * (1 - w.t)), w.x[1] + d[2] * len * t];
          }),
          q = [layer(w.l), 255 * clamp(0.3 + 0.2 * w.t + 0.24 * (w.tone - 0.5) + 0.3 * (rnd() - 0.5)), 255 * (0.2 + 0.5 * rnd()), rnd() * 255],
          q2 = [layer(w.u), ...q.slice(1)],
          put = (p, e, g, k, nor, c = q) => {
            const t = e / m;
            return W.vert(p, norm(nor), (0.25 + 0.75 * Math.pow(t, 0.8)) * mix(0.72, 1, w.t) * k, t, 0.5 + g * 0.36, c, d, 0.15 + 0.5 * t);
          },
          quad = (x, y, z, u) => W.I.push(x, y, z, x, z, u),
          row = S.map((p, e) => [-1, 0, 1].map((g) => put([p[0] + side[0] * wide * g, p[1] - abs(g) * wide * Q.roof, p[2] + side[2] * wide * g], e, g, 1, [d[0] * 0.6 + side[0] * g * 0.55, 0.7, d[2] * 0.6 + side[2] * g * 0.55])));
        for (let e = 0; e < m; e++) for (const g of [0, 1]) quad(row[e][g], row[e + 1][g], row[e + 1][g + 1], row[e][g + 1]);
        if (m < 2) continue;
        const h = max(gap * 1.25, len * 0.3),
          R = S.map((p, e) => [put(p, e, 0, 0.9, [d[0], 0.35, d[2]], q2), put([p[0] + d[0] * h * 0.2, p[1] - h, p[2] + d[2] * h * 0.2], e, 1, 0.6, [d[0], 0.1, d[2]], q2)]);
        for (let e = 0; e < m; e++) quad(R[e][0], R[e + 1][0], R[e + 1][1], R[e][1]);
      }
    }
    // Spitze: zwei gekreuzte Karten
    const t = P.limbs[0].P[2],
      w = P.whorls[P.whorls.length - 1];
    for (const a of [0.4, 0.4 + PI / 2]) W.card([t[0], t[1] - 0.035, t[2]], [0, 0.06, 0], [cos(a) * 0.04, 0, sin(a) * 0.04], () => [0, 1, 0], 1, [layer(w.l), 130, 120, 0], 0.4, [0.35, 0.1, 1, 0.9]);
  }
  /** Mittellinie eines Wedels: m + 1 Stellen [Ort, Neigung], m teilt 28. Zur Spitze hin biegt er sich stärker. */
  const spine = (f, m) => {
    const L = [];
    let p = f.at,
      e = f.up;
    for (let j = 0; j <= 28; j++) {
      if (j % (28 / m) == 0) L.push([p, e]);
      p = [p[0] + (cos(f.a) * cos(e) * f.len) / 28, p[1] + (sin(e) * f.len) / 28, p[2] + (sin(f.a) * cos(e) * f.len) / 28];
      e = max(-1.5, e - (f.sag / 28) * (0.5 + j / 28));
    }
    return L;
  };
  /** Wedel: Streifen aus Karten, an der Rippe geknickt, die sich unter ihrem Gewicht biegen. Ohne Bild sind es dicke Blätter. */
  function fronds(W, P, lod, layer) {
    const m = [7, 4, 2][lod],
      all = P.fronds.length,
      n = max(3, Math.round(all * [1, 0.7, 0.44][lod]));
    for (let i = 0; i < n; i++) {
      const f = P.fronds[floor((i * all) / n)],
        d = [cos(f.a), 0, sin(f.a)],
        s = [-sin(f.a), 0, cos(f.a)],
        own = (f.tone * 61.7) % 1, // je Wedel, in allen Fassungen gleich
        q = f.l ? [layer(f.l), 255 * clamp(0.34 + 0.3 * (f.tone - 0.5) + 0.2 * own), 255 * clamp(f.warm), own * 255] : [KIND.skin, ...ink(f.c).map((v) => v * (0.92 + 0.12 * f.tone) * 255)],
        twist = (own - 0.5) * 0.5,
        L = spine(f, m);
      let old = null;
      for (let j = 0; j <= m; j++) {
        const [p, e] = L[j],
          t = j / m,
          T = [d[0] * cos(e), sin(e), d[2] * cos(e)],
          U = [-d[0] * sin(e), cos(e), -d[2] * sin(e)],
          w = f.l ? f.wide * [1, 1.14, 1.45][lod] : f.wide * (t < 0.3 ? 0.75 + 0.9 * t : 1.02 * Math.pow(1 - (t - 0.3) / 0.7, 0.7)),
          row = [-1, 0, 1].map((g) => {
            const k = f.roof + g * twist * t,
              c = cos(k) * g,
              h = -sin(k) * abs(g);
            return W.vert([0, 1, 2].map((x) => p[x] + s[x] * c * w + U[x] * h * w), norm([0, 1, 2].map((x) => U[x] * 0.8 + s[x] * g * 0.5 * Math.sign(f.roof) + (x == 1 ? 0.25 : 0))), mix(0.42, 1, Math.pow(t, 0.6)), t, 0.5 + g * 0.5, q, T, 0.08 + 0.7 * t * t);
          });
        if (old) for (const g of [0, 1]) W.I.push(old[g], row[g], row[g + 1], old[g], row[g + 1], old[g + 1]);
        old = row;
      }
    }
  }
  const FORMS = 3; // Gestalten je Art
  const has = (name) => !!PLAN[name];
  const seedOf = (name, form) => {
    let s = form * 131 + 7;
    for (const c of name) s = (Math.imul(s, 31) + c.charCodeAt(0)) >>> 0;
    return s;
  };
  /** Pflanze name in der Gestalt form (0 … FORMS−1): drei Netze nach Entfernung und der Plan dazu. */
  function grow(name, biome, form) {
    const seed = seedOf(name, form),
      P = PLAN[name](dice(seed)),
      S = SHEET[biome],
      layer = (l) => max(0, S.indexOf(l)),
      lods = LODS.map((_, l) => flesh(P, l, layer, seed));
    return { plan: P, lods, h: lods[0].box[1][1], r: max(...[0, 2].map((k) => max(-lods[0].box[0][k], lods[0].box[1][k]))) };
  }

  /** Kronen aus Wedeln, je Stamm ein Ballen */
  function crowns(L) {
    const by = new Map();
    for (const f of L) by.set(f.at[0], [...(by.get(f.at[0]) || []), ...spine(f, 4).map(([p]) => p)]);
    return [...by.values()].map((Q) => {
      const y = Q.map((p) => p[1]),
        [a, b] = [min(...y), max(...y)],
        [x, , z] = Q[0],
        r = Q.reduce((s, p) => max(s, hypot(p[0] - x, p[2] - z)), 0) * 0.85;
      return [x, (a + b) / 2, z, r, ((b - a) / 2 / r) * 0.95];
    });
  }
  /** Grober Körper für Sichtprüfung, Umriss und Ersatz: limbs [[Punkte, Dicke]], balls [[x, y, z, r, Stauchung]],
      cone [Fuß, Radius, Spitze], bark Farbe. */
  function body(name) {
    const P = PLAN[name](dice(seedOf(name, 0))),
      [x, y, z] = P.mid,
      [r, h] = P.rad,
      e = P.size * 0.6;
    return {
      bark: [].concat(P.bark)[0],
      limbs: P.limbs.filter((l) => l.trunk || (P.sprigs && l.a > 0.006)).map((l) => [l.P, l.a]),
      balls: P.puffs.length ? [[x, y, z, r + e, (h + e * P.sy) / (r + e)]] : P.fronds ? crowns(P.fronds) : [],
      cone: P.whorls ? [P.whorls[0].y * 0.6, P.rad[0] * 0.8, P.limbs[0].P[2][1]] : null,
    };
  }
  /** Bäume: alles, was keiner Landschaft fest gehört. Ihre groben Körper baut props.js. */
  const TREES = Object.keys(PLAN).filter((k) => !k.includes("_") && k != "prick");

  // ---------- Malen ----------
  const LEAF_VS = `
    layout(location = 0) in vec4 a0; layout(location = 1) in vec4 a1; layout(location = 2) in vec4 a2; layout(location = 3) in vec4 a3;
    out vec2 q; flat out vec3 vD, vS; flat out vec4 vC, vK;
    void main() {
      q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1) * 2. - 1.);
      vD = a1.xyz; vS = a2.xyz; vC = a3; vK = vec4(a0.w, a1.w, a2.w, 0.);
      vec3 p = a0.xyz + a1.xyz * q.x + a2.xyz * q.y;
      gl_Position = vec4(p.xy, -p.z * .5, 1.);
    }`,
    LEAF_FS = `
    in vec2 q; flat in vec3 vD, vS; flat in vec4 vC, vK; // Richtung, quer · Farbe, Zufall · Form, Zugabe, Durchlicht
    layout(location = 0) out vec4 o; layout(location = 1) out vec4 o1;
    void main() {
      int k = int(vK.x + .5);
      float u = q.x, v = q.y, b = abs(v), w = 1., x = vK.y, fold = .45, curl = .55, vein = .10;
      vec3 c = vC.rgb;
      if (k == 0) w = mix(1., x, u);
      else if (k == 1) w = pow(sin(PI * pow(u, .82)), .8);
      else if (k == 2) w = pow(max(0., sin(PI * pow(u, 1.2))), .65) * (.70 + .30 * cos(6.2832 * (u * 3.6 - b * .45 + .1))); // Buchten
      else if (k == 3) w = smoothstep(0., .22, u) * pow(1. - u, .75) * 1.28 * (.94 + .06 * sin(u * 75.));
      else if (k == 4) { w = smoothstep(0., .05, u) * smoothstep(1., .65, u); fold = 0.; curl = .2; vein = 0.; }
      else if (k == 5) w = pow(sin(PI * pow(u, .55)), .65);
      else if (k == 6) { w = sqrt(max(0., 1. - pow(2. * u - 1., 2.))); vein = 0.; }
      else if (k == 7) w = pow(sin(PI * pow(u, .75)), .5) * (.80 + .20 * smoothstep(.1, .3, abs(fract(u * 9. + vC.a * 5. + .15 * v) - .5) * 2.));
      else if (k == 8) { // Ahorn: fünf Spitzen um den Stielansatz
        vec2 p = vec2(u - .36, v * .62);
        float a = atan(p.y, p.x), r = length(p), f = abs(fract(a / 1.12 + .5) - .5) * 2.;
        w = r < mix(.60, .20, pow(f, .7)) * (abs(a) > 2.6 ? .55 : 1.) ? 1. : 0.;
      }
      else if (k == 9) { w = sqrt(1. - pow(u, 9.)); fold = 0.; vein = .05; c = mix(c, c * vec3(1.12, .80, .48), .7 * smoothstep(.80 + .15 * vC.a, 1., u)); } // Streifen mit trockenem Rand
      else if (k == 10) w = pow(1. - u, .55);
      if (b > w) discard;
      vec3 d = normalize(vD), s = normalize(vS), n = normalize(cross(vD, vS));
      bool back = n.z < 0.;
      if (back) n = -n;
      float tr = vK.z, ao = 1.;
      if (k == 0) n = normalize(n * sqrt(max(0., 1. - v * v)) + s * v * 1.2);
      else if (k == 6 && x > .5) { // runde Frucht
        vec2 h = vec2(u * 2. - 1., v);
        n = normalize((d * h.x + s * h.y) * (x > 1.5 ? .3 : 1.) + n * sqrt(max(.02, 1. - dot(h, h)))); // Schnee ist flacher
        c *= x > 1.5 ? .96 + .06 * n.y : .8 + .3 * n.y;
      } else {
        // Blätter falten sich an der Mittelrippe und biegen sich zur Spitze hin
        n = normalize(n - s * sign(v) * fold * smoothstep(0., .25, b) * (back ? -1. : 1.) + d * curl * (u - .35));
        float rib = exp(-b * b * 260.), side = smoothstep(.35, .0, abs(fract(u * 7. - b * 1.6) - .5)) * smoothstep(0., .15, b);
        c *= 1. + vein * (rib * 2. + side - .4);
        c *= .92 + .16 * u;
        if (back) c = mix(c, vec3(dot(c, vec3(.34))), .25) * 1.12;
      }
      o = vec4(c, 1.);
      o1 = vec4(n.xy * .5 + .5, tr, 1.);
    }`,
    // Zweiter Gang: Blätter verschatten, was dicht unter ihnen liegt
    DUSK_FS = `
    in vec2 uv; uniform sampler2D tC, tN, tZ;
    layout(location = 0) out vec4 o; layout(location = 1) out vec4 o1;
    void main() {
      vec4 c = texture(tC, uv), n = texture(tN, uv);
      if (c.a < .5) { o = o1 = vec4(0.); return; }
      float z = texture(tZ, uv).r, a = 0.;
      for (int i = 0; i < 20; i++) {
        float f = float(i) * 2.39996, r = .008 + .052 * sqrt((float(i) + .5) / 20.);
        float e = (z - texture(tZ, uv + vec2(cos(f), sin(f)) * r).r) * 4.;
        a += clamp(e * 9., 0., 1.) * smoothstep(.9, .3, e);
      }
      a = 1. - .85 * a / 20.;
      a *= mix(.62, 1., smoothstep(.62, .30, z)); // zur Mitte des Büschels hin dunkler
      o = vec4(c.rgb, 1.);
      o1 = vec4(n.rgb, a);
    }`,
    // Dritter Gang: je Stufe verkleinern. Durchsichtige Punkte bekommen die Farbe ihrer Nachbarn, sonst säumt sie Schwarz
    FIT_FS = `
    in vec2 uv; uniform sampler2D tC, tN; uniform float uL;
    layout(location = 0) out vec4 o; layout(location = 1) out vec4 o1;
    void main() {
      vec4 c = vec4(0.), n = vec4(0.);
      float a = textureLod(tC, uv, uL).a, w = 0.;
      for (int i = 0; i < 8; i++) {
        float l = uL + float(i);
        vec4 s = textureLod(tC, uv, max(0., l - .4)), t = textureLod(tN, uv, l); // etwas schärfer als nötig: Laub soll körnig bleiben
        float k = (1. - w) * min(1., s.a * 1.5);
        if (s.a > 1e-3) { c.rgb += s.rgb / s.a * k; n += t / s.a * k; w += k; }
        if (w > .97) break;
      }
      o = vec4(c.rgb / max(w, 1e-3), a);
      o1 = n / max(w, 1e-3);
    }`;
  const P =
    typeof GL == "undefined"
      ? null
      : {
          leaf: GL.prog("leaf", LEAF_VS, LEAF_FS),
          dusk: GL.prog("leaf-dusk", GL.FULL, DUSK_FS),
          fit: GL.prog("leaf-fit", GL.FULL, FIT_FS),
        };
  let pics = null; // { biome, n, a, b }: Bildstapel der gezeigten Landschaft
  const stack = (n, layers) => {
    const gl = GL.gl,
      A = gl.TEXTURE_2D_ARRAY,
      t = gl.createTexture(),
      x = gl.getExtension("EXT_texture_filter_anisotropic");
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(A, t);
    gl.texStorage3D(A, Math.log2(n) + 1, gl.RGBA8, n, n, layers);
    gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(A, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(A, k, gl.CLAMP_TO_EDGE);
    if (x) gl.texParameterf(A, x.TEXTURE_MAX_ANISOTROPY_EXT, GL.q.tier > 1 ? 4 : 1);
    return t;
  };
  /** Malt die Bilder der Landschaft, groß und mit Tiefe, und verkleinert sie in den Bildstapel. */
  function paint(biome) {
    const gl = GL.gl,
      names = SHEET[biome] || SHEET.temperate,
      n = [128, 128, 256, 512][GL.q.tier],
      N = GL.q.tier ? 1024 : 512;
    if (!names.length) return;
    if (pics) [pics.a, pics.b].forEach((t) => gl.deleteTexture(t));
    pics = { biome, n, a: stack(n, names.length), b: stack(n, names.length) };
    const buf = () => GL.tex({ w: N, h: N, mip: 1 }),
      T = [buf(), buf(), buf(), buf()],
      Z = GL.tex({ w: N, h: N, fmt: "depth" }),
      F = [0, 1, 2].map(() => gl.createFramebuffer()),
      A = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1],
      vao = gl.createVertexArray(),
      vb = gl.createBuffer();
    for (const i of [0, 1]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, F[i]);
      A.forEach((at, k) => gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, T[i * 2 + k], 0));
      if (!i) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, Z, 0);
      gl.drawBuffers(A);
    }
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 64, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    names.forEach((name, l) => {
      const S = spray(17 + l * 101);
      PIC[name](S);
      gl.bindFramebuffer(gl.FRAMEBUFFER, F[0]);
      gl.viewport(0, 0, N, N);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.depthFunc(gl.LEQUAL);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(S.L), gl.STREAM_DRAW);
      P.leaf.use();
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, S.L.length / 16);
      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, F[1]);
      GL.bind(9, T[0]);
      GL.bind(10, T[1]);
      GL.bind(11, Z);
      P.dusk.use().set({ tC: 9, tN: 10, tZ: 11 });
      GL.quad();
      for (const [u, t] of [[9, T[2]], [10, T[3]]]) {
        GL.bind(u, t);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, F[2]);
      gl.drawBuffers(A);
      P.fit.use().set({ tC: 9, tN: 10 });
      for (let m = 0; n >> m; m++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, A[0], pics.a, m, l);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, A[1], pics.b, m, l);
        gl.viewport(0, 0, n >> m, n >> m);
        P.fit.set({ uL: Math.log2(N / (n >> m)) });
        GL.quad();
      }
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    T.concat(Z).forEach((t) => gl.deleteTexture(t));
    F.forEach((f) => gl.deleteFramebuffer(f));
    gl.deleteVertexArray(vao);
    gl.deleteBuffer(vb);
    for (const u of [9, 10, 11]) GL.bind(u, null);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }
  /** Bilder an ihre Einheiten binden; gemalt wird nur, wenn sich Landschaft oder Güte geändert haben. */
  function sheets(biome) {
    if (!pics || pics.biome != biome || pics.n != [128, 128, 256, 512][GL.q.tier]) paint(biome);
    if (!pics) return;
    GL.bind(22, pics.a, "array");
    GL.bind(23, pics.b, "array");
  }
  if (P) GL.keep(() => (pics = null));
  return {
    SHEET,
    PIC,
    SIZE,
    FORMS,
    spray,
    sheets,
    has,
    grow,
    body,
    TREES,
    ROCKS,
    KIND,
    get pics() {
      return pics;
    },
  };
})();
