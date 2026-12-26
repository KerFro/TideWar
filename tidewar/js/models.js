// 3D-Modelle aller Einheiten, vollständig im Code gebaut. Aufbau, Bewegungsarten: docs/ARCHITEKTUR.md, Abschnitt 12.
//
//   const m = Models.unit("K");   // { parts, len, h, alt, muzzle, squad }, zwischengespeichert
//
// Vorne ist +x, rechts +z, y = 0 der Boden bzw. die Wasserlinie.
const Models = (() => {
  const { PI, sin, cos, abs, sign, hypot } = Math,
    TAU = PI * 2,
    mix = (a, b, t) => a + (b - a) * t;

  // ---------- Farben ----------
  // Zahlen von 0 bis 1 sind überall Spielerfarbe (dunkel … hell), Namen stehen hier.
  const C = {
    rub: ["#2a2b2e", "dark"], // Gummi
    link: ["#6a6258", "metal"], // Kettenglieder
    pit: ["#141619", "dark"], // Öffnungen, Schatten
    gun: ["#70767b", "metal"], // Waffenstahl
    steel: ["#9aa0a3", "metal"],
    mil: ["#7f7d6e"], // Grundanstrich der Armee, warmes Graugrün
    mud: ["#6a6152"], // dasselbe, unten und staubig
    deck: ["#6d7070"], // Decksgrau
    sail: ["#a89c78"], // Segeltuch
    wood: ["#8c7a5e"],
    olive: ["#5c6044"],
    leaf: ["#5d7440", "leaf"],
    haz: ["#d3a63c"], // Warngelb der Pioniere
    brass: ["#cfa045", "metal"],
    white: ["#e6e1d2"],
    lamp: ["#ffe2ac", "lamp"],
    glass: ["#38505c", "glass"],
    skin: ["#c79872"],
    f1: ["#ff6a1e", "glow"], // Flammen von außen nach innen
    f2: ["#ffb052", "glow"],
    f3: ["#bcd6ff", "glow"],
    suit: ["#343b41", "dark"], // Neopren
    stone: ["#a29d8f"], // Beton
    hide: ["#3d5a64", "metal"], // Haut des Leviathans: Rücken, Flanke, Bauch; "wet" wirkte im Tageslicht zu blass
    hide2: ["#54727a", "metal"],
    belly: ["#8a978c", "metal"],
    bone: ["#97937e"], // Dornen, Zähne, Hörner
    plate: ["#56625f"], // Panzerschilde, hinten dunkler
    bone2: ["#3f4a49"],
    moss: ["#434c33"],
    maw: ["#5a2a2a"],
    glim: ["#46ead8", "glow"],
    rust: ["#65483a"],
  };
  let gid = 1e6; // eigene Glättungsgruppen, weit weg von denen des Baukastens

  /** Ring aus n Punkten um die Achse ax, t entlang der Achse verschoben. */
  const ring = (ax, x, y, z, r, t, n, q = 0) =>
    Array.from({ length: n }, (_, i) => {
      const a = ((i + q) / n) * TAU,
        u = cos(a) * r,
        v = sin(a) * r;
      return ax == "y" ? [x + u, y + t, z + v] : ax == "x" ? [x + t, y + u, z + v] : [x + v, y + u, z + t];
    });
  const sub = (a, b) => a.map((v, i) => v - b[i]),
    cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    unitv = (a) => a.map((v) => v / (hypot(...a) || 1));
  /** Umriss [[x, z], …] der rechten Seite, vorn nach hinten, zur ganzen Form gespiegelt. */
  const sym = (P) => [...P, ...P.map(([x, z]) => [x, -z]).reverse()];
  const mid = (l) => [0, 1, 2].map((k) => l.reduce((a, p) => a + p[k], 0) / l.length);

  /** Gespannte Kette um Kreise [[x, y, r], …]: f(t, d) = Punkt nach Anteil t des Umlaufs, d nach innen versetzt. */
  function belt(c) {
    const q = c.flatMap(([x, y, r]) => ring("z", 0, 0, 0, r, 0, 24).map(([a, b]) => [x + a, y + b]));
    q.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (l) => {
        const h = [];
        for (const p of l) {
          while (h.length > 1) {
            const [a, b] = h.slice(-2);
            if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-9) break;
            h.pop();
          }
          h.push(p);
        }
        return h.slice(0, -1);
      },
      H = [...half(q), ...half([...q].reverse())],
      S = [0];
    H.forEach((p, i) => S.push(S[i] + hypot(H[(i + 1) % H.length][0] - p[0], H[(i + 1) % H.length][1] - p[1])));
    return (t, d = 0) => {
      const u = (((t % 1) + 1) % 1) * S[H.length];
      let i = 0;
      while (S[i + 1] < u) i++;
      const a = H[i],
        b = H[(i + 1) % H.length],
        l = S[i + 1] - S[i],
        f = (u - S[i]) / l;
      return [mix(a[0], b[0], f) - ((b[1] - a[1]) / l) * d, mix(a[1], b[1], f) + ((b[0] - a[0]) / l) * d];
    };
  }

  // ---------- Bausteine ----------
  const DIR = { x: [1, 0, 0], "-x": [-1, 0, 0], y: [0, 1, 0], "-y": [0, -1, 0], z: [0, 0, 1] };
  /** Shape mit eigenen Bausteinen. f(s) baut; Ergebnis ist das fertige Netz. o wie bei done(). */
  function net(f, o) {
    const s = Shape.make(7),
      F = s.faces;
    /** Führt f aus und gibt allen neuen Flächen eine Glättungsgruppe (0 = kantig). */
    const soft = (f, g = ++gid) => {
      const a = F.length;
      f();
      for (let i = a; i < F.length; i++) F[i].g = g;
      return s;
    };
    for (const k of ["box", "ext", "side", "plate", "tri"]) {
      const f = s[k];
      s[k] = (...a) => soft(() => f(...a), 0);
    }
    Object.assign(s, {
      soft,
      /** Farbe: Zahl = Spielerfarbe, Name aus C oder "#rrggbb". */
      c: (k) => (typeof k == "number" ? s.team(k) : C[k] ? s.col(...C[k]) : s.col(k)),
      /** Dünne Auflage aus zwei Dreiecken, Vorderseite nach ax: "y" oben, "z" außen, "x" vorn, "-x" hinten. */
      dec(x, y, z, w, h, ax = "y") {
        const u = w / 2,
          v = h / 2,
          P =
            ax.slice(-1) == "y"
              ? (a, b) => [x + a * u, y, z + b * v]
              : ax == "z"
                ? (a, b) => [x + a * u, y + b * v, z]
                : (a, b) => [x, y + b * v, z + a * u];
        return s.plate([P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], DIR[ax]);
      },
      /** Kasten mit Fase nur oben, ohne Boden – für alles, was irgendwo draufsteht. k = gekappte Ecken, under: mit Boden. */
      lid(x, y, z, w, h, d, b = 0.01, top, k = 0, under) {
        const u = w / 2,
          v = d / 2,
          q = k
            ? [[-u, v - k], [-u, k - v], [k - u, -v], [u - k, -v], [u, k - v], [u, v - k], [u - k, v], [k - u, v]]
            : [[-u, -v], [u, -v], [u, v], [-u, v]];
        s.ext(q.map(([a, c]) => [x + a, z + c]), y, y + h, { bev: b, top });
        if (!under) F.splice(F.length - 2 * (q.length - 2), q.length - 2);
        return s;
      },
      /**
       * Drehkörper um ax. prof: [t, r] entlang der Achse, dazwischen Farben (gelten ab da, auch für den Deckel).
       * Das Ende ist geschlossen, der Anfang offen (o.both: beide zu, o.open: beide offen).
       */
      lathe(x, y, z, prof, n = 10, ax = "x", o = {}) {
        const d = DIR[ax],
          g = ++gid,
          O = [x, y, z];
        let A = null,
          a = null;
        for (const p of prof) {
          if (!Array.isArray(p)) {
            s.c(p);
            continue;
          }
          const R = ring(ax, x, y, z, p[1], p[0], n, o.q);
          if (A) {
            const m = (p[0] + a[0]) / 2,
              dt = p[0] - a[0],
              dr = p[1] - a[1];
            soft(() => {
              for (let i = 0; i < n; i++) {
                const k = (i + 1) % n,
                  l = [A[i], A[k], R[k], R[i]],
                  c = mid(l).map((v, j) => v - O[j] - d[j] * m),
                  h = hypot(...c) || 1;
                s.plate(p[1] < 1e-5 ? l.slice(0, 3) : a[1] < 1e-5 ? [l[0], l[2], l[3]] : l, c.map((v, j) => (v / h) * dt - d[j] * dr));
              }
            }, g);
          } else if (o.both && p[1] > 0) s.plate(R, d.map((v) => -v));
          A = R;
          a = p;
        }
        if (!o.open && a[1] > 0) s.plate(A, d);
        return s;
      },
      /**
       * Haut über ovale Querschnitte entlang x: [x, y, halbe Höhe, halbe Breite, Kantigkeit 1 rund … 0.4 eckig, untere halbe Höhe].
       * o: { paint(i, a): Farbe des Abschnitts i beim Winkel a (0 rechts, PI/2 oben), n }
       */
      tub(R, o = {}) {
        const n = o.n || 12,
          Q = R.map(([x, y, h, w, e = 1, lo = h]) =>
            Array.from({ length: n }, (_, i) => {
              const a = ((i + 0.5) / n) * TAU,
                c = cos(a),
                v = sin(a);
              return [x, y + sign(v) * abs(v) ** e * (v > 0 ? h : lo), sign(c) * abs(c) ** e * w];
            }),
          );
        return soft(() => {
          for (let i = 1; i < Q.length; i++) {
            const dx = Q[i][0][0] - Q[i - 1][0][0];
            for (let j = 0; j < n; j++) {
              const k = (j + 1) % n,
                q = [Q[i - 1][j], Q[i - 1][k], Q[i][k], Q[i][j]],
                a = ((j + 1) / n) * TAU,
                m = mid(q);
              if (o.paint) s.c(o.paint(i - 1, a % TAU));
              // nach außen: radial, bei sich verjüngenden Enden auch entlang x
              s.plate(q, [
                (hypot(R[i - 1][2], R[i - 1][3]) - hypot(R[i][2], R[i][3])) * sign(dx),
                (m[1] - (R[i][1] + R[i - 1][1]) / 2) * (abs(dx) + 1e-3) * 30,
                m[2] * (abs(dx) + 1e-3) * 30,
              ]);
            }
          }
          const e = Q.length - 1;
          if (o.paint) s.c(o.paint(0, 0));
          s.plate(Q[0], [Q[0][0][0] - Q[1][0][0], 0, 0]);
          if (o.paint) s.c(o.paint(e - 1, 0));
          s.plate(Q[e], [Q[e][0][0] - Q[e - 1][0][0], 0, 0]);
        });
      },
      /**
       * Kantiger Rumpf aus Querschnitten [x, y unten, halbe Breite unten, y Knick, Breite Knick, y oben, Breite oben]
       * von vorn nach hinten. Farben: Boden, Seite unter und über dem Knick, Dach.
       */
      fold(R, a, b, c, d) {
        const Q = R.map(([x, y, w, k, v, h, u]) => [[x, y, -w], [x, y, w], [x, k, v], [x, h, u], [x, h, -u], [x, k, -v]]),
          e = Q.length - 1;
        for (let i = 1; i <= e; i++)
          for (let j = 0; j < 6; j++) {
            const q = [Q[i - 1][j], Q[i - 1][(j + 1) % 6], Q[i][(j + 1) % 6], Q[i][j]],
              m = mid(q);
            s.c([a, b, c, d, c, b][j]).plate(q, [0, m[1] - (R[i][3] + R[i - 1][3]) / 2, m[2]]);
          }
        return s.c(c).plate(Q[0], DIR.x).plate(Q[e], DIR["-x"]);
      },
      /** Auflage auf einer Schräge von [x, y] nach [x, y], in z von z0 bis z1, um d abgehoben. */
      slope([a, b], [c, e], z0, z1, d = 0.004) {
        const l = hypot(c - a, e - b),
          k = (c > a ? 1 : -1) * d,
          u = (-(e - b) / l) * k,
          v = ((c - a) / l) * k;
        return s.plate([[a + u, b + v, z0], [a + u, b + v, z1], [c + u, e + v, z1], [c + u, e + v, z0]], [u, v, 0]);
      },
      /** Fahrerhaus oder Brücke: Glaskasten mit Pfosten und Dach (Farbe v). lean/top wie bei box(), n = Zwischenpfosten je Seite. */
      cabin(x, y, z, w, h, d, v, { top = [0.9, 0.92], lean = [0, 0], n = 1, over = 0.024, post = v } = {}) {
        s.c("glass").box(x, y, z, w, h, d, { top, lean });
        s.c(post);
        const P = (a, b, t) => [x + (a * w * mix(1, top[0], t)) / 2 + lean[0] * t, y + h * t, z + (b * d * mix(1, top[1], t)) / 2];
        for (const b of [-1, 1]) {
          for (let i = 0; i <= n + 1; i++) s.bar(P(-1 + (2 * i) / (n + 1), b, 0), P(-1 + (2 * i) / (n + 1), b, 1), 0.009);
          if (d > 0.2) s.bar(P(1, b * 0.34, 0), P(1, b * 0.34, 1), 0.007);
        }
        return s.c(v).lid(x + lean[0], y + h - 0.004, z, w * top[0] + over, 0.022, d * top[1] + over, 0.009, 1, 0, 1);
      },
      /**
       * Flügel oder Flosse zwischen zwei Rippen [x vorn, x hinten, y, z, Dicke]. fin: steht hoch, Dicke quer.
       * o.edge: Farbe der Vorderkante, aft: der Klappen hinten, band: [von, bis, Farbe] quer über die Spannweite
       */
      wing(a, b, v, { fin, edge = v, aft = v, band } = {}) {
        if (band) {
          const at = (t) => a.map((x, i) => mix(x, b[i], t)),
            [u, w, k] = band;
          return s.wing(a, at(u), v, { fin, edge, aft }).wing(at(u), at(w), k, { fin, aft }).wing(at(w), b, v, { fin, edge, aft });
        }
        const rib = ([f, h, y, z, t]) =>
            [[0, 0], [0.2, 0.8], [0.6, 1], [1, 0], [0.6, -0.7],
              [0.2, -0.6]].map(([u, w]) => [mix(f, h, u), y + (fin ? 0 : w * t), z + (fin ? (w < 0 ? w * 1.4 : w) * t : 0)]),
          A = rib(a),
          B = rib(b),
          m = mid([...A, ...B]);
        for (let i = 0; i < 6; i++) {
          const k = (i + 1) % 6,
            q = [A[i], A[k], B[k], B[i]];
          s.c(i % 5 ? (i % 4 > 1 ? aft : v) : edge).plate(q, sub(mid(q), mid([A[0], A[3], B[0], B[3]])));
        }
        return s.c(v).plate(B, sub(mid(B), m));
      },
      /** Stange von a nach b. */
      bar: (a, b, r = 0.006, n = 4) => s.tube([a, b], r, n),
      /** Glied (Arm, Bein, Schlauch): Punkte [x, y, z, Radius], dazwischen Farben. Anfang offen, Ende zu. */
      limb(l, n = 5) {
        const P = l.filter(Array.isArray),
          D = sub(P[P.length - 1], P[0]),
          up = abs(D[1]) > hypot(D[0], D[2]) ? [1, 0, 0] : [0, 1, 0],
          g = ++gid;
        let A = null,
          i = 0,
          d,
          u = null;
        for (const p of l) {
          if (!Array.isArray(p)) {
            s.c(p);
            continue;
          }
          d = unitv(sub(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]).slice(0, 3));
          // Ring ohne Verdrehung weiterführen
          const w = u && u[0] * d[0] + u[1] * d[1] + u[2] * d[2];
          u = unitv(u ? u.map((x, k) => x - d[k] * w) : cross(d, up));
          const v = cross(d, u),
            R = Array.from({ length: n }, (_, j) => {
              const a = (j / n) * TAU;
              return [0, 1, 2].map((k) => p[k] + (u[k] * cos(a) + v[k] * sin(a)) * p[3]);
            }),
            B = A,
            c = i && mid([P[i - 1], p]);
          if (B)
            soft(() => {
              for (let j = 0; j < n; j++) {
                const k = (j + 1) % n,
                  q = [B[j], B[k], R[k], R[j]];
                s.plate(q, sub(mid(q), c));
              }
            }, g);
          A = R;
          i++;
        }
        return s.plate(A, d);
      },
      /** Laufrolle: Gummirand, gewölbte Scheibe in Farbe v, Nabe. Zeigt nach +z. */
      road(x, y, z, r, v, n = 10) {
        s.lathe(x, y, z, ["rub", [0, r], [0.016, r * 0.8], v, [0.004, 0]], n, "z");
        return n < 9 ? s : s.c("steel").plate(ring("z", x, y, z, r * 0.26, 0.012, 5), DIR.z);
      },
      /**
       * Kettenlaufwerk (rechte Seite). Von x0 bis x1, Höhe h, Mitte z, Breite w, n Glieder, k Laufrollen mit Radius r,
       * R: Radius von Antriebs- und Leitrad, a/b: Rampe hinten/vorn, v: Farbe der Rollen, m: Ecken der Rollen (unter 9: sparsam).
       */
      track({ x0, x1, h, z, w, n = 22, k = 6, r = 0.06, R = 0.075, a = 0.1, b = 0.12, v = 0.3, m = 10 }) {
        const P = belt([[x0 + R, h - R, R], [x1 - R, h - R, R], [x0 + a + r, r, r], [x1 - b - r, r, r]]),
          i0 = z - w / 2,
          i1 = z + w / 2,
          c = [(x0 + x1) / 2, h / 2];
        for (let i = 0; i < n; i++) {
          const q = [P((i + 0.09) / n), P((i + 0.91) / n), P((i + 1) / n, h * 0.09), P((i + 1.09) / n)];
          for (let j = 1; j < 4; j++) {
            const [A, B] = [q[j - 1], q[j]];
            s.c(j > 1 ? "pit" : "link").plate(
              [[...A, i0], [...B, i0], [...B, i1], [...A, i1]],
              [(A[0] + B[0]) / 2 - c[0], ((A[1] + B[1]) / 2 - c[1]) * 4, 0],
            );
            s.c("rub").tri([...A, i1], [...B, i1], [...c, i1], DIR.z);
          }
        }
        for (const x of [x1 - R, x0 + R]) s.lathe(x, h - R, i1, ["gun", [0, R * 0.82], [0.02, R * 0.7], [0.008, 0]], m - 1, "z");
        const p = x0 + a + r,
          e = x1 - b - r;
        return s.rep(k, (_, t) => s.road(mix(p, e, t), r + 0.012, i1, r, v, m));
      },
      /** Luke mit Griff. */
      hatch(x, y, z, r, v) {
        s.lathe(x, y, z, [v, [0, r], [0.014, r], [0.022, r * 0.84]], 9, "y");
        return s.c("gun").box(x, y + 0.02, z, r * 0.3, 0.012, r * 0.8);
      },
      /** Maschinengewehr auf Zapfen, Lauf nach vorn. */
      mg(x, y, z) {
        s.c("gun").box(x, y, z, 0.014, 0.045, 0.014).box(x - 0.01, y + 0.036, z, 0.1, 0.03, 0.024);
        s.tube([[x + 0.03, y + 0.054, z], [x + 0.17, y + 0.054, z]], 0.009, 5);
        return s.c("olive").box(x, y + 0.03, z + 0.026, 0.04, 0.034, 0.026);
      },
      /** Kanister. */
      jerry: (x, y, z, k = "olive") => s.c(k).lid(x, y, z, 0.034, 0.068, 0.056, 0.012),
      /** Gerollte Plane mit Riemen. */
      roll(x, y, z, l, r = 0.026, ax = "z") {
        const d = DIR[ax];
        s.lathe(x, y, z, ["sail", [-l / 2, r], [l / 2, r]], 7, ax, { both: 1 });
        for (const k of [-0.27, 0.27])
          s.lathe(x + d[0] * l * k, y, z + d[2] * l * k, ["pit", [-0.008, r * 1.07], [0.008, r * 1.07]], 7, ax, { open: 1 });
        return s;
      },
      /** Lüftergitter auf einer Fläche nach oben. */
      grille(x, y, z, w, d, n = 5, k = "steel") {
        s.c("pit").dec(x, y, z, w, d).c(k);
        return s.rep(n, (_, t) => s.dec(x + (t - 0.5) * (w - w / n), y + 0.004, z, (w / n) * 0.42, d * 0.92));
      },
      /** Deck über die Spanten S (wie bei hull), um e schmaler als der Rumpf. from/to: Spantnummern. */
      deck(S, k, e = 0.014, from = 0, to = S.length - 1, up = 0.003) {
        s.c(k);
        for (let i = from + 1; i <= to; i++) {
          const q = [S[i - 1], S[i]].map(([x, a, , , d]) => [x, d + up, Math.max(0.002, a - e)]);
          s.plate([...q, ...q.map(([x, y, z]) => [x, y, -z]).reverse()], DIR.y);
        }
        return s;
      },
      /** Reling: Pfosten an den Punkten, Handlauf, Knieleiste. */
      rail(P, h = 0.05, k = "steel", L = [1, 0.52]) {
        s.c(k);
        for (const [x, y, z] of P) s.tube([[x, y, z], [x, y + h, z]], 0.0042, 3);
        for (const f of L) s.tube(P.map(([x, y, z]) => [x, y + h * f, z]), 0.0036, 3);
        return s;
      },
      /** Beiboot mit Persenning auf zwei Klampen. */
      boat(x, y, z, l = 0.16, v = "white") {
        const w = l * 0.17;
        return s.at([x, y + w * 1.15, z], () => {
          s.tub([[l / 2, 0.006, 0.006, 0.004], [l * 0.3, 0, w * 0.55, w * 0.8, 0.9, w],
            [-l * 0.32, 0, w * 0.55, w * 0.9, 0.9, w], [-l / 2, 0.003, w * 0.4, w * 0.6, 0.9, w * 0.6]], { n: 6,
            paint: (i, a) => (sin(a) > 0.3 ? "sail" : v) });
          s.c("gun").box(l * 0.24, -w * 1.15, 0, 0.012, w * 0.6, w * 1.7).box(-l * 0.24, -w * 1.15, 0, 0.012, w * 0.6, w * 1.7);
        });
      },
      /** Fass, liegend entlang z oder stehend. */
      drum: (x, y, z, r, l, k = "gun", ax = "z") => s.lathe(x, y, z,
        [k, [-l / 2, r * 0.86], [-l * 0.42, r], [l * 0.42, r], [l / 2, r * 0.86]], 8, ax, { both: 1 }),
      /** Schornstein: oval, nach hinten geneigt, Band in v, schwarze Kappe. */
      stack(x, y, z, r, h, v, k = "mil", n = 12) {
        s.push().move(x, y, z).turn("z", 0.1).size(1.35, 1, 0.9);
        s.lathe(0, 0, 0, [k, [0, r], [h * 0.45, r * 0.97], v, [h * 0.78, r * 0.95], "pit", [h, r * 0.97], [h * 0.93, r * 0.7]], n, "y");
        return s.pop();
      },
      /** Tarnnetz über der Fläche P(u, v), m × n Maschen: gescheckt, löchrig, am Rand ausgefranst. */
      camo(P, m, n) {
        const Q = Array.from({ length: (m + 1) * (n + 1) }, (_, i) =>
          P((i % (m + 1)) / m, ((i / (m + 1)) | 0) / n).map((v) => v + (s.rnd() - 0.5) * 0.022),
        );
        return soft(() => {
          for (let i = 0; i < m * n; i++) {
            const a = i + ((i / m) | 0),
              b = a + m + 1,
              edge = i % m == 0 || i % m == m - 1 || i >= m * (n - 1);
            for (const t of [[a, a + 1, b + 1], [a, b + 1, b]])
              if (s.rnd() > (edge ? 0.3 : 0.08)) s.c(["olive", "#6f7647", "#857c54", "#4b5a38"][(s.rnd() * 4) | 0])
                .plate(t.map((j) => Q[j]), DIR.y, 1);
          }
        });
      },
      /** Anker außen am Bug. */
      hook: (x, y, z) => s.c("gun").box(x, y, z, 0.012, 0.055, 0.016).box(x, y, z, 0.05, 0.016, 0.018).c("pit")
        .box(x, y + 0.05, z - 0.004, 0.028, 0.02, 0.02),
      /** Rettungsring an einer Seitenwand. */
      ring(x, y, z, r) {
        s.lathe(x, y, z, ["white", [0, r], [0.012, r * 0.95], [0.012, r * 0.62], [0, r * 0.58]], 10, "z", { open: 1 });
        return s.c("#c2553a").rep(4, (i) => s.dec(x + cos((i * PI) / 2) * r * 0.78, y + sin((i * PI) / 2) * r * 0.78,
          z + 0.0145, r * 0.34, r * 0.34, "z"));
      },
      /** Scheinwerfer nach vorn. */
      eye: (x, y, z, r = 0.022) => s.lathe(x, y, z, ["gun", [-0.025, r * 0.5], [0, r], [0.006, r * 0.9], "lamp"], 8),
      /** Antenne. */
      whip(x, y, z, h = 0.3, lean = -0.03) {
        const a = F.length;
        s.c("gun").tube([[x, y, z], [x + lean, y + h, z]], (t) => 0.007 - t * 0.003, 3);
        for (let i = a; i < F.length; i++) F[i].thin = 1;
        return s;
      },
      /** Kommandant in der Luke, von der Brust aufwärts. y = Rand der Luke, v = Farbe der Jacke. */
      bust(x, y, z, v = "olive", k = 1) {
        if (k != 1) return s.at([x, y, z], () => s.size(k).bust(0, 0, 0, v));
        s.lathe(x, y, z, [v, [0, 0.04], [0.045, 0.046], [0.068, 0.02], "skin", [0.075, 0.015]], 7, "y");
        s.c("skin").ball(x + 0.004, y + 0.096, z, 0.026, 7);
        s.lathe(x - 0.003, y + 0.1, z, [v, [-0.004, 0.034], [0.014, 0.031], [0.032, 0.014]], 7, "y", { both: 1 });
        return s.c("pit").box(x + 0.026, y + 0.094, z, 0.008, 0.012, 0.036); // Brille
      },
      /** Auspuffrohr mit dunkler Mündung nach hinten. */
      pipe: (x, y, z, l = 0.12, r = 0.022) => s.lathe(x, y, z,
        ["pit", [0.03 - l, r * 0.6], [-l, r * 0.7], "#6f5545", [-l, r], [0, r]], 7, "x", { both: 1 }),
    });
    f(s);
    const m = s.done(o);
    m.top = F.reduce((a, t) => (t.thin ? a : Math.max(a, t.p[0][1], t.p[1][1], t.p[2][1])), -9); // Höhe ohne Antennen
    return m;
  }

  /** Drehendes Radar: Rahmen mit dunklem Gitterfeld auf kurzem Mast, vorn der Strahler. */
  const radar = (part, x, y, z, w, h, par, sp = 1.5) =>
    part("radar", { at: [x, y, z], par, mv: "spin", sp }, (s) => {
      s.c("white").box(0, 0, 0, 0.016, h, w, { top: [1, 0.86], lean: [0.01, 0] });
      s.c("pit").plate([[0.0105, h * 0.14, -w * 0.44], [0.0105, h * 0.14, w * 0.44], [0.0175, h * 0.86, w * 0.39],
        [0.0175, h * 0.86, -w * 0.39]], DIR.x);
      s.c("white").rep(3, (i) => s.box(0.012, h * 0.1, (i - 1) * w * 0.22, 0.008, h * 0.8, 0.005, { lean: [0.008, 0] }));
      s.lathe(0, -0.03, 0, ["gun", [0, 0.014], [0.034, 0.011]], 6, "y").bar([0, 0, 0], [w * 0.3, h * 0.4, 0], 0.005)
        .box(w * 0.3, h * 0.25, 0, 0.012, h * 0.4, 0.016);
    });

  // ---------- Infanterie ----------
  const M = {};
  /**
   * Eine Figur, 0.34 hoch: Oberkörper samt Ausrüstung, dazu zwei Beine. Maße im Oberkörper gelten ab der Hüfte.
   * o: coat, legs, boots, helm = Farben · arms = [[Ellbogen], [Hand]] links (−z) und rechts · gear(s) = alles Übrige
   */
  function figure(part, o) {
    const { coat, chest = coat, sleeve = coat, legs, boots = "rub", hand = "skin", head = "skin", helm, belt = "pit", arms,
      gear, lean = 0.12 } = o,
      leg = (id, ph, z, knee, foot) =>
        part(id, { at: [0, 0.158, z], mv: "leg", ph }, (s) => {
          s.limb([legs, [0, 0.012, 0, 0.025], [knee, -0.072, z * 0.35, 0.02], boots, [foot, -0.128, z * 0.6, 0.0165]]);
          s.c(boots).box(foot + 0.012, -0.158, z * 0.65, 0.06, 0.03, 0.03, { top: [0.62, 0.8], lean: [-0.008, 0] });
        });
    part("body", (s) => {
      s.move(0, 0.152, 0).turn("z", -lean);
      s.push().size(0.84, 1, 1.22);
      s.lathe(0, 0, 0, [coat, [-0.02, 0.034], [0.014, 0.034], [0.07, 0.045], chest, [0.104, 0.033], [0.116, 0.012]], 6, "y",
        { q: 0.5 });
      if (belt) s.lathe(0, 0, 0, [belt, [-0.004, 0.0372], [0.011, 0.0372]], 6, "y", { open: 1, q: 0.5 });
      s.pop();
      arms.forEach(([e, h], i) => {
        const z = i ? 0.046 : -0.046;
        s.limb([sleeve, [0, 0.092, z, 0.021], [...e, 0.017], [...e.map((v, k) => mix(v, h[k], 0.72)), 0.0145], hand, [...h, 0.0135]]);
      });
      // Kopf mit Augen
      s.c(head).ball(0.008, 0.141, 0, 0.027, helm == null && head != "skin" ? 8 : 7, { sy: 1.15 });
      s.c("pit").dec(0.0345, 0.144, 0.0095, 0.008, 0.006, "x").dec(0.0345, 0.144, -0.0095, 0.008, 0.006, "x");
      if (helm != null) s.lathe(0.004, 0.151, 0, [helm, [-0.004, 0.039], [0.009, 0.036], [0.027, 0.028], [0.037, 0.011]], 7,
        "y", { both: 1 });
      gear(s);
    });
    leg("legL", 0, -0.026, 0.036, 0.03);
    leg("legR", 1, 0.026, 0.008, -0.034);
    return { squad: o.squad, muz: o.muz };
  }

  // Schütze: Stahlhelm in Spielerfarbe, Rucksack mit Schlafrolle, Gewehr im Anschlag
  M.T = (part) =>
    figure(part, {
      coat: 0.55,
      legs: "mil",
      helm: 0.95,
      arms: [[[0.035, 0.05, -0.064], [0.088, 0.062, -0.012]], [[-0.014, 0.038, 0.066], [0.036, 0.046, 0.034]]],
      gear(s) {
        s.c("olive").box(-0.058, 0.012, 0, 0.042, 0.078, 0.07, { top: [0.9, 0.86] })
          .lathe(-0.058, 0.1, 0, ["sail", [-0.045, 0.017], [0.045, 0.017]], 5, "z", { both: 1 });
        s.push().move(0.036, 0.05, 0.026).turn("y", -0.2).turn("z", 0.12);
        s.c("wood").box(-0.03, -0.008, 0, 0.066, 0.024, 0.011).c("gun").box(0.03, -0.004, 0, 0.066, 0.02, 0.014)
          .tube([[0.06, 0.007, 0], [0.128, 0.007, 0]], 0.0065, 3);
        s.pop();
      },
      squad: [[0.27, 0.02], [0.06, -0.24], [0.02, 0.25], [-0.24, -0.12], [-0.25, 0.17]],
      muz: [[0, 0.165, 0.2, 0.0]],
    });

  // Panzerabwehr: geschultertes Rohr mit dickem Gefechtskopf, Ersatzraketen auf dem Rücken
  M.Z = (part) =>
    figure(part, {
      coat: 0.4,
      legs: "mil",
      helm: 0.8,
      lean: 0.06,
      arms: [[[0.045, 0.072, -0.05], [0.07, 0.112, 0.02]], [[0.012, 0.052, 0.075], [0.03, 0.105, 0.052]]],
      gear(s) {
        s.lathe(0, 0.137, 0.047, ["pit", [-0.17, 0.032], "olive", [-0.12, 0.019], [0.03, 0.019], "white", [0.075, 0.02],
          "brass", [0.11, 0.035], [0.2, 0]], 6, "x");
        s.c("mil").box(-0.058, 0.01, 0, 0.044, 0.076, 0.074, { top: [0.86, 0.9] });
      },
      squad: [[0.22, -0.1], [0.08, 0.24], [-0.15, -0.26], [-0.24, 0.08]],
      muz: [[0, 0.2, 0.285, 0.047]],
    });

  // Pionier: gelber Helm, Schaufel über der Schulter, Werkzeugkiste
  M.E = (part) =>
    figure(part, {
      coat: 0.75,
      legs: 0.2,
      helm: "haz",
      lean: 0.05,
      arms: [[[-0.004, 0.03, -0.07], [0.01, -0.02, -0.068]], [[-0.006, 0.042, 0.074], [0.042, 0.078, 0.052]]],
      gear(s) {
        // Kiste in der Linken, Schaufel rechts über der Schulter
        s.c("olive").box(0.012, -0.088, -0.074, 0.105, 0.05, 0.046).c("white").dec(0.012, -0.0375, -0.074, 0.1, 0.014).c("gun")
          .box(0.012, -0.038, -0.074, 0.05, 0.016, 0.01);
        s.c("wood").tube([[0.085, 0.045, 0.054], [-0.085, 0.19, 0.05]], 0.007, 4);
        s.push().move(-0.078, 0.184, 0.05).turn("z", 2.435).c("steel")
          .box(0.045, -0.006, 0, 0.075, 0.012, 0.062, { top: [0.9, 0.9] }).pop();
        s.c("sail").box(-0.056, 0.012, 0, 0.038, 0.066, 0.07, { top: [0.86, 0.9] });
      },
      squad: [[0.23, 0.06], [0, -0.23], [-0.04, 0.27], [-0.27, -0.02]],
      muz: [[0, 0.1, 0.23, 0.05]],
    });

  // Tide Ranger: Neopren, Taucherbrille mit Schnorchel, zwei Pressluftflaschen, Flossen am Gürtel, Harpune
  M.r = (part) =>
    figure(part, {
      coat: "suit",
      legs: "suit",
      boots: "suit",
      hand: "suit",
      head: 0.5,
      chest: 0.8,
      belt: 0,
      arms: [[[0.04, 0.05, -0.062], [0.095, 0.068, -0.012]], [[-0.012, 0.036, 0.068], [0.03, 0.05, 0.036]]],
      gear(s) {
        s.c("skin").dec(0.0352, 0.128, 0, 0.022, 0.014, "x");
        s.c("glass").box(0.031, 0.134, 0, 0.018, 0.022, 0.046).c("haz")
          .tube([[0.026, 0.126, 0.034], [0.01, 0.15, 0.037], [0.0, 0.205, 0.037]], 0.0065, 3);
        for (const z of [-0.021, 0.021]) s.lathe(-0.058, 0, z, [0.95, [0, 0.021], [0.08, 0.021], "steel", [0.102, 0.006]], 5,
          "y", { both: 1 });
        for (const z of [-0.055, 0.055]) s.c("haz")
          .plate([[-0.022, 0, z], [0.012, 0, z * 0.95], [0.02, -0.088, z * 1.2], [-0.04, -0.088, z * 1.2]], [0, 0.1, z], 1);
        s.push().move(0.034, 0.058, 0.026).turn("y", -0.22).turn("z", 0.1);
        s.c("gun").box(0.01, -0.006, 0, 0.12, 0.02, 0.014).c("steel").tube([[0.06, 0.012, 0], [0.19, 0.012, 0]], 0.0055, 3)
          .tri([0.19, 0.027, 0], [0.19, -0.003, 0], [0.222, 0.012, 0], DIR.z)
          .tri([0.19, 0.027, 0], [0.19, -0.003, 0], [0.222, 0.012, 0], [0, 0, -1]);
        s.pop();
      },
      squad: [[0.25, 0.1], [0.06, -0.22], [-0.1, 0.24], [-0.26, -0.1]],
      muz: [[0, 0.22, 0.205, -0.02]],
    });

  // Miliz: Zivil mit breitem Hut, Umhang in Spielerfarbe und Jagdgewehr
  M.m = (part) =>
    figure(part, {
      coat: "#6f5c49",
      sleeve: 0.45,
      legs: "#5f6468",
      boots: "#4a3c30",
      lean: 0.05,
      arms: [[[0.03, 0.045, -0.062], [0.075, 0.075, -0.018]], [[-0.012, 0.036, 0.066], [0.032, 0.052, 0.036]]],
      gear(s) {
        s.lathe(0.002, 0.158, 0, ["sail", [0, 0.056], [0.009, 0.034], 0.9, [0.02, 0.031], "sail", [0.036, 0.02]], 7, "y", { both: 1 });
        s.push().size(0.88, 1, 1.12)
          .lathe(0, 0, 0, [0.62, [0.006, 0.081], [0.075, 0.064], [0.104, 0.043], [0.118, 0.018]], 7, "y", { open: 1 }).pop();
        s.push().move(0.03, 0.066, 0.014).turn("y", -0.35).turn("z", 0.35);
        s.c("wood").box(-0.02, -0.01, 0, 0.12, 0.02, 0.011).c("gun").tube([[0.02, 0.008, 0], [0.15, 0.008, 0]], 0.0065, 3);
        s.pop();
      },
      squad: [[0.22, -0.06], [0.09, 0.26], [-0.08, -0.27], [-0.13, 0.04], [-0.3, 0.2]],
      muz: [[0, 0.16, 0.27, -0.03]],
    });

  // ---------- Fahrzeuge auf Ketten ----------
  const barrel = (prof, n = 10) => (s) => s.lathe(0, 0, 0, prof, n);
  /** Unterbau: Wanne unten, Laufwerke, Kettenabdeckung mit Schmutzfängern. Maße wie bei track(), f = Farbe der Abdeckung. */
  function gear(s, o) {
    const { x0, x1, h, z, w, f = "mil" } = o,
      i = z - w / 2,
      e = z + w / 2 + 0.012;
    s.c("mud").side([[x1 - 0.08, 0.05], [x1 + 0.01, h * 0.8], [x0, h * 0.8], [x0 + 0.06, 0.05]], -i, i);
    s.mir(() => {
      s.track({ v: "mud", ...o });
      const q = [[x1 + 0.05, h - 0.045], [x1 - 0.01, h + 0.005], [x0 + 0.01, h + 0.005], [x0 - 0.05, h - 0.045]];
      s.c(f).side([...q, ...q.map(([x, y]) => [x + 0.006 * sign(x), y + 0.018]).reverse()], i, e);
    });
  }
  /** Wimpel in Spielerfarbe, weht vom Mast bei (x, y, z) nach hinten. */
  const pennant = (part, x, y, z, l = 0.16, h = 0.075) =>
    part("flag", { at: [x, y, z], two: 1 },
      (s) => s.col([230, 0, 0], "flag").plate([[0, 0, 0], [0, -h, 0], [-l, -h * 0.62, 0], [-l, -h * 0.38, 0]], DIR.z),
      { ao: 0 });
  /** Schürzen: n Platten je Seite zwischen x0 und x1. */
  const skirts = (s, x0, x1, y, h, z, n, v = "mil", t = 0.012) =>
    s.mir(() => s.rep(n, (i) => s.c(v).box(mix(x0, x1, (i + 0.5) / n), y, z, (x1 - x0) / n - 0.012, h, t)));

  // Mittlerer Panzer: runder Gussturm, Holzbalken am Heck
  M.K = (part) => {
    part("hull", (s) => {
      gear(s, { x0: -0.48, x1: 0.48, h: 0.2, z: 0.225, w: 0.13, k: 6, r: 0.062 });
      skirts(s, -0.39, 0.39, 0.125, 0.085, 0.304, 3);
      s.c(0.4).side([[0.5, 0.165], [0.25, 0.29], [-0.47, 0.28], [-0.51, 0.165]], -0.2, 0.2, { bev: 0.018 });
      s.mir(() => s.eye(0.455, 0.255, 0.235).c("gun").box(0.43, 0.222, 0.235, 0.014, 0.03, 0.014));
      // Kisten, Werkzeug, Auspuff
      s.c("mil").lid(0.1, 0.222, 0.25, 0.26, 0.05, 0.085).c(0.1).lid(-0.2, 0.222, 0.25, 0.26, 0.055, 0.085);
      s.c("mil").lid(-0.02, 0.222, -0.25, 0.2, 0.05, 0.085);
      s.c("wood").box(0.24, 0.228, -0.25, 0.22, 0.016, 0.018).c("gun").box(0.36, 0.224, -0.25, 0.05, 0.014, 0.05);
      s.pipe(-0.24, 0.245, -0.262, 0.2, 0.026);
      // Fahrerluke, Kettenglieder auf dem Bug, Motordeck
      s.c(0.7).lid(0.2, 0.287, -0.09, 0.1, 0.02, 0.1, 0.008).c("glass").box(0.262, 0.28, -0.09, 0.02, 0.026, 0.07);
      s.push().move(0.385, 0.222, 0.03).turn("z", -0.464);
      s.rep(4, (i) => s.c("link").lid(0, 0, -0.03 + i * 0.062, 0.075, 0.016, 0.052, 0.006));
      s.pop();
      s.grille(-0.36, 0.285, 0.085, 0.18, 0.13).grille(-0.36, 0.285, -0.085, 0.18, 0.13);
      s.lathe(-0.535, 0.2, -0.24, ["wood", [0, 0.036], [0.48, 0.036]], 8, "z", { both: 1 });
      s.c("pit").box(-0.535, 0.158, 0.14, 0.078, 0.082, 0.016).box(-0.535, 0.158, -0.14, 0.078, 0.082, 0.016);
    });
    part("turret", { at: [-0.02, 0.288, 0], mv: "aim" }, (s) => {
      s.push().size(1.1, 1, 0.98);
      s.lathe(0, 0, 0, [0.05, [0, 0.165], 0.85, [0.02, 0.19], [0.055, 0.185], [0.095, 0.155], [0.125, 0.1], [0.135, 0]], 18, "y");
      s.pop();
      // Blende, Suchscheinwerfer
      s.c(0.4).lid(0.185, 0.02, 0, 0.07, 0.1, 0.17, 0.02).c("mil").box(0.17, 0.075, 0.12, 0.07, 0.065, 0.075, { bev: 0.012 });
      s.c("lamp").dec(0.207, 0.108, 0.12, 0.052, 0.045, "x");
      // Kuppel, Luken
      s.lathe(-0.05, 0.105, 0.08, [0.4, [0, 0.066], [0.045, 0.062]], 10, "y").hatch(-0.05, 0.15, 0.08, 0.05, 1);
      s.c("glass").rep(3, (i) => s.box(-0.05 + cos(i - 1) * 0.062, 0.125, 0.08 + sin(i - 1) * 0.062, 0.02, 0.018, 0.026));
      s.hatch(-0.04, 0.115, -0.075, 0.05, 0.5).mg(0, 0.15, -0.075);
      // Staukorb
      s.c("gun").box(-0.24, 0.02, 0, 0.1, 0.012, 0.24).box(-0.285, 0.03, 0, 0.01, 0.05, 0.24);
      s.roll(-0.235, 0.058, 0, 0.23, 0.03).jerry(-0.215, 0.03, -0.142);
      s.whip(-0.17, 0.08, 0.13, 0.34);
    });
    part("gun", { at: [0.2, 0.072, 0], par: 1, mv: "recoil" }, barrel([0.3, [0, 0.04], [0.09, 0.037], "gun", [0.1, 0.028],
      [0.22, 0.026], "white", [0.22, 0.036], [0.29, 0.036], "gun", [0.3, 0.025], [0.4, 0.024], [0.4, 0.038], [0.46, 0.038],
      "pit"]));
    return { muz: [[2, 0.46, 0, 0]] };
  };

  // Leichter Panzer: klein, Keilbug, hohe Laufrollen, Turm weit hinten mit dünner, langer Kanone
  M.L = (part) => {
    part("hull", (s) => {
      gear(s, { x0: -0.42, x1: 0.42, h: 0.175, z: 0.2, w: 0.095, n: 20, k: 5, r: 0.07, R: 0.062, a: 0.05, b: 0.08 });
      s.c(0.4).side([[0.46, 0.13], [0.06, 0.275], [-0.4, 0.25], [-0.45, 0.13]], -0.165, 0.165, { bev: 0.016 });
      // Keilbug: Trimmbrett, Fahrerluke, Kühler
      s.push().move(0.26, 0.2, 0).turn("z", -0.348);
      s.c("mil").lid(0.1, 0.004, 0, 0.12, 0.014, 0.27, 0.005).c(0.75).lid(-0.07, 0.004, -0.07, 0.12, 0.022, 0.11, 0.008);
      s.c("glass").box(-0.005, 0.01, -0.07, 0.016, 0.028, 0.07).grille(-0.07, 0.006, 0.075, 0.13, 0.11, 4);
      s.pop();
      s.mir(() => s.eye(0.4, 0.215, 0.2, 0.024));
      // Ersatzrad, Kanister, Plane, Auspuff
      s.push().move(-0.428, 0.192, 0.05).turn("z", PI - 0.395)
        .lathe(0, 0, 0, ["rub", [0, 0.075], [0.028, 0.07], [0.034, 0.052], "mil", [0.024, 0.044], [0.03, 0.012]], 10).pop();
      s.jerry(-0.36, 0.196, 0.205).jerry(-0.32, 0.196, 0.205).jerry(-0.28, 0.196, 0.205, "mil")
        .roll(-0.14, 0.222, 0.2, 0.18, 0.026, "x");
      s.pipe(-0.12, 0.222, -0.205, 0.22, 0.02).c("mil").lid(0.1, 0.196, -0.2, 0.2, 0.045, 0.07);
      s.c("white").dec(-0.36, 0.2575, 0, 0.045, 0.31);
    });
    part("turret", { at: [-0.13, 0.262, 0], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["pit", [0, 0.115], [0.014, 0.115]], 14, "y");
      s.c(0.9).lid(0, 0.012, 0, 0.29, 0.1, 0.25, 0.018, [0.8, 0.78], 0.07);
      s.c("mil").box(0.14, 0.03, 0, 0.05, 0.07, 0.11, { bev: 0.012 });
      s.c("pit").dec(-0.045, 0.1135, 0.0, 0.1, 0.1).bust(-0.045, 0.09, 0, 0.1);
      s.lathe(-0.045, 0.11, 0, ["mil", [0, 0.066], [0.02, 0.066], [0.02, 0.05], [0, 0.05]], 10, "y", { open: 1 });
      s.c(0.5).box(-0.115, 0.118, 0, 0.012, 0.09, 0.1, { lean: [-0.02, 0] });
      s.mir(() => s.rep(2, (i) => s.lathe(0.06 + i * 0.036, 0.075, 0.105, ["gun", [0, 0.013], [0.05, 0.013], "pit"], 5, "z")));
      s.whip(-0.1, 0.1, -0.07, 0.36, -0.06);
    });
    part("gun", { at: [0.16, 0.067, 0], par: 1, mv: "recoil" }, barrel(["gun", [0, 0.026], [0.12, 0.024], "steel",
      [0.13, 0.016], [0.4, 0.014], "gun", [0.4, 0.023], [0.45, 0.021], "pit"], 8));
    return { muz: [[2, 0.45, 0, 0]] };
  };

  // Schwerer Panzer: breit, eckig, Doppelrohr, dicke Schürzen
  M.M = (part) => {
    part("hull", (s) => {
      gear(s, { x0: -0.55, x1: 0.44, h: 0.24, z: 0.335, w: 0.17, n: 22, k: 6, r: 0.07, R: 0.09 });
      s.c(0.25).side([[0.5, 0.18], [0.3, 0.365], [-0.52, 0.35], [-0.58, 0.18]], -0.27, 0.27, { bev: 0.022 });
      s.mir(() => {
        s.rep(4, (i) => s.c(i == 3 ? 0.6 : "mil")
          .box(-0.42 + i * 0.245, 0.1, 0.436, 0.232, 0.17, 0.03, { bev: 0.01, lean: [0, -0.016] }));
        s.c("mil").lid(-0.1, 0.258, 0.345, 0.5, 0.055, 0.13, 0.014).eye(0.4, 0.3, 0.33, 0.028);
        s.lathe(-0.44, 0.35, 0.21, ["#6f5545", [0, 0.034], [0.13, 0.034], [0.13, 0.026], "pit", [0.11, 0.022]], 8, "y");
      });
      // Bugpanzerung mit Kettengliedern, Räumschild
      s.push().move(0.4, 0.272, 0).turn("z", -0.747);
      s.rep(5, (i) => s.c("link").lid(-0.01, 0, -0.18 + i * 0.09, 0.09, 0.022, 0.078, 0.008));
      s.pop();
      s.c("gun").side([[0.5, 0.04], [0.55, 0.03], [0.535, 0.12], [0.56, 0.2], [0.51, 0.19]], -0.3, 0.3);
      s.c(0.7).lid(0.2, 0.36, 0.1, 0.12, 0.022, 0.13, 0.008).c("glass").box(0.275, 0.348, 0.1, 0.02, 0.03, 0.09);
      s.grille(-0.4, 0.3565, 0, 0.17, 0.3, 5);
    });
    part("turret", { at: [-0.07, 0.362, 0], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["pit", [0, 0.2], [0.014, 0.2]], 12, "y");
      s.c(0.85).ext([[0.27, 0.1], [0.17, 0.2], [-0.1, 0.23], [-0.31, 0.19], [-0.31, -0.19], [-0.1, -0.23], [0.17, -0.2],
        [0.27, -0.1]], 0.012, 0.165, { top: [0.86, 0.8], bev: 0.02 });
      s.c("mil").box(0.235, 0.022, 0, 0.09, 0.12, 0.25, { bev: 0.02 });
      s.mir(() => {
        s.c(0.3).box(-0.06, 0.03, 0.222, 0.2, 0.085, 0.02, { lean: [0, -0.02] });
      });
      s.lathe(-0.1, 0.155, 0.09, [0.4, [0, 0.075], [0.045, 0.07]], 10, "y").hatch(-0.1, 0.2, 0.09, 0.056, 1);
      s.c("glass").rep(4, (i) => s.box(-0.1 + cos(i * 0.8 - 1.2) * 0.07, 0.173, 0.09 + sin(i * 0.8 - 1.2) * 0.07, 0.022, 0.02, 0.03));
      s.hatch(-0.09, 0.164, -0.09, 0.056, 0.5).mg(-0.03, 0.17, -0.09);
      s.lathe(0.09, 0.16, 0, ["mil", [0, 0.045], [0.018, 0.045], [0.032, 0.02]], 8, "y");
      // Heckkorb
      s.c("gun").box(-0.35, 0.03, 0, 0.08, 0.012, 0.34).box(-0.385, 0.04, 0, 0.01, 0.055, 0.34);
      s.roll(-0.345, 0.068, 0.06, 0.2, 0.032).jerry(-0.345, 0.042, -0.08, "mil").jerry(-0.345, 0.042, -0.145);
      s.whip(-0.24, 0.15, 0.13, 0.34).whip(-0.24, 0.15, -0.13, 0.26);
    });
    part("guns", { at: [0.27, 0.085, 0], par: 1, mv: "recoil" }, (s) =>
      s.mir(() =>
        s.lathe(0, 0, 0.062,
          [0.25, [0, 0.045], [0.1, 0.043], "gun", [0.11, 0.032], [0.34, 0.029], [0.34, 0.044], [0.44, 0.047], "pit"], 9),
      ));
    return { muz: [[2, 0.44, 0, 0.062], [2, 0.44, 0, -0.062]] };
  };

  // Panzerjäger: kein Turm, flacher Keil mit sehr langem Rohr, Tarnnetz und Zweige
  M.J = (part) => {
    part("hull", (s) => {
      gear(s, { x0: -0.56, x1: 0.34, h: 0.19, z: 0.235, w: 0.125, k: 6, r: 0.06 });
      s.c(0.3).side([[0.38, 0.15], [0.25, 0.215], [-0.56, 0.235], [-0.59, 0.15]], -0.21, 0.21);
      s.c(0.8).box(-0.12, 0.212, 0, 0.72, 0.15, 0.56, { top: [0.52, 0.66], lean: [-0.1, 0], bev: 0.018 });
      skirts(s, -0.52, 0.26, 0.1, 0.1, 0.305, 4);
      // Dach: Luken, Scherenfernrohr
      s.hatch(-0.15, 0.361, 0.09, 0.055, 1).hatch(-0.27, 0.361, -0.085, 0.05, 0.4);
      s.c("gun").box(-0.13, 0.361, -0.1, 0.05, 0.02, 0.05).bar([-0.14, 0.37, -0.115], [-0.14, 0.45, -0.13], 0.009)
        .bar([-0.14, 0.37, -0.085], [-0.14, 0.45, -0.07], 0.009);
      s.c("glass").box(-0.135, 0.445, -0.132, 0.024, 0.022, 0.02).box(-0.135, 0.445, -0.068, 0.024, 0.022, 0.02);
      // Motordeck, Heck
      s.grille(-0.51, 0.2385, 0, 0.09, 0.3, 4);
      s.roll(-0.585, 0.215, 0, 0.3, 0.03).pipe(-0.46, 0.235, -0.255, 0.14, 0.024);
      s.mir(() => s.eye(0.31, 0.235, 0.24));
      // Tarnnetz über der rechten Flanke und dem Heck
      s.camo(
        (u, v) => {
          const x = mix(0.1, -0.52, u),
            z = 0.36 * v;
          return [x, 0.246 + 0.15 * Math.min(1, (0.28 - z) / 0.095, (x + 0.48) / 0.073, (0.24 - x) / 0.273), z];
        },
        8,
        4,
      );
    });
    part("gun", { at: [0.06, 0.29, 0], mv: "recoil" }, barrel(["mil", [-0.02, 0.085], [0.05, 0.075], [0.09, 0.045], 0.5,
      [0.1, 0.037], [0.17, 0.035], "gun", [0.18, 0.029], [0.34, 0.027], "white", [0.34, 0.036], [0.41, 0.036], "gun",
      [0.42, 0.026], [0.49, 0.025], [0.49, 0.044], [0.52, 0.044], [0.52, 0.03], [0.535, 0.03], [0.535, 0.044], [0.57, 0.044],
      "pit"]));
    return { muz: [[1, 0.57, 0, 0]] };
  };

  // Flakpanzer: offener Turm mit vier steilen Rohren nebeneinander, hinten ein Radar
  M.F = (part) => {
    part("hull", (s) => {
      gear(s, { x0: -0.44, x1: 0.44, h: 0.185, z: 0.215, w: 0.11, n: 20, k: 5, r: 0.062, R: 0.066 });
      skirts(s, -0.35, 0.35, 0.115, 0.08, 0.284, 2);
      s.c(0.35).side([[0.47, 0.15], [0.3, 0.275], [-0.43, 0.275], [-0.47, 0.15]], -0.185, 0.185, { bev: 0.016 });
      s.c(0.8).lid(0.24, 0.273, 0.08, 0.11, 0.024, 0.11, 0.008).c("glass").box(0.3, 0.262, 0.08, 0.02, 0.03, 0.08);
      s.mir(() => s.eye(0.43, 0.23, 0.215, 0.024));
      s.c("mil").lid(0.08, 0.206, 0.235, 0.26, 0.055, 0.075).lid(-0.22, 0.206, 0.235, 0.2, 0.045, 0.075);
      s.c("olive").lid(0.14, 0.206, -0.235, 0.12, 0.07, 0.075).lid(0.0, 0.206, -0.235, 0.12, 0.07, 0.075);
      s.pipe(-0.2, 0.228, -0.24, 0.2, 0.022).grille(-0.36, 0.279, 0, 0.1, 0.28, 3);
      s.c("wood").box(-0.49, 0.19, 0, 0.03, 0.05, 0.4);
    });
    part("turret", { at: [-0.02, 0.275, 0], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["pit", [0, 0.19], [0.012, 0.19], "mil", [0.012, 0.2], [0.035, 0.2]], 14, "y");
      s.mir(() => {
        const q = [[-0.17, 0.03], [0.13, 0.03], [0.2, 0.1], [0.12, 0.215], [-0.09, 0.2], [-0.2, 0.11]];
        s.c(0.85).side(q, 0.17, 0.2, { bev: 0.009 }).c(0.1).box(-0.02, 0.09, 0.202, 0.13, 0.05, 0.012);
      });
      s.c(0.45).box(0.16, 0.035, 0, 0.02, 0.07, 0.33, { lean: [0.02, 0] });
      // Lafette, Richtschütze, Munition
      s.c("gun").box(0, 0.035, 0, 0.16, 0.05, 0.1).lathe(0.02, 0.14, -0.168, ["gun", [0, 0.036], [0.336, 0.036]], 8, "z");
      s.bust(-0.12, 0.075, 0, 0.1).c("olive").lid(-0.1, 0.035, 0.115, 0.1, 0.08, 0.06).lid(-0.1, 0.035, -0.115, 0.1, 0.08, 0.06);
      s.c("gun").box(-0.21, 0.03, 0, 0.03, 0.18, 0.03, { top: [0.7, 0.7] }).whip(-0.15, 0.1, 0.16, 0.3);
    });
    part("guns", { at: [0.02, 0.14, 0], par: 1, mv: "recoil", ax: [cos(0.7), sin(0.7), 0] }, (s) => {
      s.turn("z", 0.7).mir(() => {
        for (const z of [0.045, 0.118]) {
          s.c("gun").box(-0.03, -0.028, z, 0.16, 0.056, 0.042);
          s.lathe(0.04, 0, z, ["gun", [0, 0.022], [0.16, 0.02], "steel", [0.16, 0.013], [0.33, 0.012], "white", [0.33, 0.016],
            [0.36, 0.016], "gun", [0.36, 0.014], [0.41, 0.025], "pit"], 7);
        }
      });
    });
    radar(part, -0.21, 0.235, 0, 0.22, 0.095, 1, 1.6);
    return { muz: [0.045, 0.118, -0.045, -0.118].map((z) => [2, 0.45 * cos(0.7), 0.45 * sin(0.7), z]) };
  };

  // Artillerie: lange, steile Haubitze auf offener Plattform, Erdsporn am Heck
  M.A = (part) => {
    part("hull", (s) => {
      gear(s, { x0: -0.5, x1: 0.4, h: 0.185, z: 0.22, w: 0.12, k: 6, r: 0.058, R: 0.068, f: 0.2 });
      s.c(0.4).side([[0.44, 0.14], [0.32, 0.29], [0.06, 0.31], [0.02, 0.205], [-0.49, 0.205], [-0.52, 0.14]], -0.19, 0.19,
        { bev: 0.014 });
      s.c("mil").dec(-0.23, 0.208, 0, 0.5, 0.35).c("wood").rep(6, (i) => s.dec(-0.44 + i * 0.083, 0.211, 0, 0.066, 0.33));
      s.mir(() => {
        s.c(0.8).box(-0.24, 0.2, 0.225, 0.5, 0.1, 0.016, { lean: [0, 0.03] }).c("pit").dec(-0.24, 0.252, 0.251, 0.14, 0.02, "z");
        s.eye(0.41, 0.23, 0.215, 0.024);
      });
      s.hatch(0.14, 0.305, 0.095, 0.05, 0.9).c("glass").box(0.205, 0.297, 0.095, 0.02, 0.03, 0.08)
        .grille(0.16, 0.311, -0.085, 0.16, 0.13, 5);
      s.c("mil").lid(0.2, 0.203, -0.24, 0.24, 0.05, 0.07).pipe(0.08, 0.235, -0.24, 0.16, 0.02);
      s.c("wood").box(0.17, 0.207, 0.24, 0.26, 0.014, 0.02).c("gun").box(0.03, 0.205, 0.24, 0.05, 0.012, 0.055);
      // Erdsporn
      s.mir(() => s.c("gun").side([[-0.49, 0.14], [-0.51, 0.19], [-0.61, 0.09], [-0.6, 0.05]], 0.13, 0.155));
      s.c("gun").side([[-0.6, 0.1], [-0.575, 0.1], [-0.59, 0.03], [-0.625, 0], [-0.64, 0.01], [-0.61, 0.04]], -0.22, 0.22);
      // Bereitgestellte Munition
      s.rep(3, (i) => s.lathe(-0.45 + i * 0.055, 0.21, -0.155,
        ["brass", [0, 0.021], [0.075, 0.021], "olive", [0.08, 0.018], [0.11, 0.013], [0.13, 0]], 7, "y"));
      s.c("olive").lid(-0.43, 0.21, 0.15, 0.13, 0.06, 0.07);
    });
    part("mount", { at: [-0.2, 0.21, 0], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["gun", [0, 0.12], [0.025, 0.12]], 12, "y");
      s.mir(() => {
        s.c(0.5).side([[-0.1, 0.02], [0.1, 0.02], [0.07, 0.2], [-0.02, 0.22], [-0.07, 0.17]], 0.056, 0.08, { bev: 0.006 });
        // zweiteiliger Schild
        s.c(0.95).side([[0.09, 0.02], [0.105, 0.02], [0.08, 0.3], [0.065, 0.3]], 0.062, 0.19).c(0.2)
          .dec(0.0985, 0.15, 0.13, 0.05, 0.03, "x");
      });
      s.lathe(0, 0.165, -0.1, ["gun", [0, 0.034], [0.2, 0.034]], 8, "z", { both: 1 });
      s.lathe(-0.02, 0.1, 0.09, ["steel", [0, 0.03], [0.012, 0.03]], 9, "z");
    });
    part("gun", { at: [0, 0.165, 0], par: 1, mv: "recoil", ax: [cos(0.5), sin(0.5), 0] }, (s) => {
      s.turn("z", 0.5);
      s.c("gun").box(-0.13, -0.042, 0, 0.12, 0.084, 0.084, { bev: 0.012 }).c("mil")
        .box(0.06, -0.072, 0, 0.3, 0.036, 0.06, { bev: 0.008 });
      s.lathe(0.0, 0.05, 0, ["mil", [-0.1, 0.02], [0.26, 0.02], "steel", [0.26, 0.012], [0.3, 0.012]], 7, "x", { both: 1 });
      s.lathe(-0.07, 0, 0, ["gun", [0, 0.045], [0.28, 0.042], [0.29, 0.034], [0.5, 0.031], "white", [0.5, 0.039], [0.55, 0.039],
        "gun", [0.55, 0.03], [0.7, 0.028], [0.7, 0.05], [0.74, 0.05], [0.74, 0.034], [0.755, 0.034], [0.755, 0.05],
        [0.79, 0.05], "pit"], 10);
    });
    return { muz: [[2, 0.72 * cos(0.5), 0.72 * sin(0.5), 0]] };
  };

  // Brückenleger: gefaltete Scherenbrücke, von oben eine breite Leiter
  M.B = (part) => {
    part("hull", (s) => {
      gear(s, { x0: -0.48, x1: 0.46, h: 0.195, z: 0.225, w: 0.13, k: 6, r: 0.06 });
      s.c(0.4).side([[0.49, 0.16], [0.32, 0.275], [-0.45, 0.265], [-0.5, 0.16]], -0.2, 0.2, { bev: 0.016 });
      s.mir(() => s.eye(0.46, 0.245, 0.24, 0.024));
      s.lathe(0.18, 0.262, 0, [0.7, [0, 0.09], [0.05, 0.085]], 12, "y").hatch(0.18, 0.31, 0, 0.065, 1);
      s.c("glass").rep(3, (i) => s.box(0.18 + cos(i - 1) * 0.085, 0.285, sin(i - 1) * 0.085, 0.022, 0.02, 0.032));
      s.grille(-0.34, 0.271, 0, 0.16, 0.12, 4);
      // Hebearm und Zylinder
      s.c("haz").side([[0.42, 0.2], [0.5, 0.19], [0.58, 0.36], [0.53, 0.39]], -0.07, 0.07, { bev: 0.01 });
      s.mir(() => {
        s.bar([0.1, 0.27, 0.075], [0.5, 0.345, 0.04], 0.016, 6).c("steel").bar([0.3, 0.3075, 0.057], [0.52, 0.349, 0.04], 0.009, 5);
        s.c("gun").box(-0.42, 0.26, 0.19, 0.04, 0.09, 0.05).box(0.28, 0.25, 0.19, 0.04, 0.09, 0.05);
      });
      // Zwei Lagen Fahrspuren
      s.mir(() => {
        const lay = (y, a, b, v) => {
          s.c(v).side([[a, y + 0.02], [a + 0.06, y], [b, y], [b, y + 0.058], [a, y + 0.034]], 0.105, 0.275, { bev: 0.006 });
          s.c("pit").rep(6, (i) => s.dec(mix(a + 0.12, b - 0.08, i / 5), y + 0.028, 0.2765, 0.085, 0.026, "z"));
        };
        lay(0.35, -0.6, 0.55, "mil");
        lay(0.42, -0.56, 0.55, 0.9);
        s.c("steel").rep(11, (i) => s.box(-0.42 + i * 0.09, 0.478, 0.19, 0.026, 0.008, 0.13));
        s.c("haz").dec(-0.53, 0.468, 0.19, 0.045, 0.13).dec(0.53, 0.4795, 0.19, 0.035, 0.16);
        s.lathe(0.565, 0.41, 0.1, ["gun", [0, 0.042], [0.18, 0.042]], 9, "z", { both: 1 });
      });
      s.c("gun").rep(3, (i) => s.box(-0.4 + i * 0.36, 0.425, 0, 0.035, 0.03, 0.23));
    });
  };

  // ---------- Räder ----------
  /** Räder als ein Teil: Stollenreifen, Felge, Nabe, von beiden Seiten gleich. xs: Achsen, r Radius, w Breite, bei ±z. */
  function wheels(part, xs, r, w, z, n) {
    const half = [[w * 0.32, r], [w / 2, r * 0.72], "mil", [w * 0.3, r * 0.6], [w * 0.4, r * 0.2]],
      back = ["mil", [-w * 0.4, r * 0.2], [-w * 0.3, r * 0.6], "rub", [-w / 2, r * 0.72], [-w * 0.32, r]],
      at = xs.flatMap((x) => [[x, r, z], [x, r, -z]]);
    part("wheels", { at, mv: "roll", sp: r }, (s) => s.lathe(0, 0, 0, [...back, ...half], n, "z", { both: 1 }), { ground: -r });
  }

  // Spähwagen: vier große, weit abstehende Räder, schmaler Bug, Schütze im Drehkranz, Wimpel
  M.R = (part) => {
    part("hull", (s) => {
      s.fold(
        [
          [0.5, 0.16, 0.05, 0.2, 0.085, 0.222, 0.06],
          [0.32, 0.1, 0.1, 0.2, 0.165, 0.282, 0.12],
          [0.15, 0.09, 0.1, 0.21, 0.175, 0.3, 0.135],
          [0.06, 0.09, 0.1, 0.21, 0.175, 0.385, 0.115],
          [-0.2, 0.09, 0.1, 0.21, 0.175, 0.385, 0.115],
          [-0.28, 0.09, 0.1, 0.21, 0.175, 0.31, 0.135],
          [-0.46, 0.13, 0.09, 0.21, 0.15, 0.29, 0.115],
        ],
        "mud", 0.2, 0.55, 0.9,
      );
      s.c("glass").slope([0.14, 0.31], [0.074, 0.372], 0.012, 0.105).slope([0.14, 0.31], [0.074, 0.372], -0.105, -0.012);
      s.mir(() => {
        for (const x of [0.3, -0.28])
          s.c("mil").side([[x - 0.14, 0.195], [x - 0.085, 0.25], [x + 0.085, 0.25], [x + 0.14, 0.195], [x + 0.135, 0.18],
            [x + 0.08, 0.234], [x - 0.08, 0.234], [x - 0.135, 0.18]], 0.16, 0.3);
        s.eye(0.42, 0.262, 0.2, 0.032).whip(-0.43, 0.285, 0.1, 0.4, -0.05);
        s.c("glass").plate([[0.0, 0.31, 0.1475], [-0.12, 0.31, 0.1475], [-0.12, 0.355, 0.1315], [0.0, 0.355, 0.1315]], DIR.z);
      });
      for (const x of [0.3, -0.28]) s.c("mud").box(x, 0.085, 0, 0.05, 0.05, 0.42);
      s.jerry(0.05, 0.14, 0.195).jerry(0.01, 0.14, 0.195, "mil").jerry(-0.03, 0.14, 0.195).c("mil")
        .box(0.01, 0.125, 0.195, 0.13, 0.016, 0.07);
      s.c("mil").lid(0.01, 0.13, -0.2, 0.15, 0.085, 0.06).c("wood").box(0.0, 0.255, -0.17, 0.2, 0.014, 0.018);
      // Bug: Winde und Haken, Heck: Ersatzrad, Plane
      s.c("gun").box(0.5, 0.115, 0, 0.05, 0.035, 0.26)
        .lathe(0.5, 0.16, -0.05, ["steel", [0, 0.026], [0.1, 0.026]], 7, "z", { both: 1 });
      s.lathe(-0.37, 0.3, 0,
        ["rub", [0, 0.09], [0.035, 0.09], [0.055, 0.075], [0.058, 0.055], "mil", [0.045, 0.045], [0.05, 0.015]], 12, "y");
      s.roll(-0.48, 0.24, 0, 0.24, 0.032);
      s.c("white").slope([0.46, 0.238], [0.4, 0.258], -0.055, 0.055);
    });
    wheels(part, [0.3, -0.28], 0.112, 0.09, 0.245, 12);
    part("ring", { at: [-0.07, 0.385, 0], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["mil", [0, 0.1], [0.025, 0.1], [0.025, 0.078], "pit", [0.004, 0.078]], 12, "y");
      s.bust(-0.035, 0.0, 0, 0.1).c(0.35)
        .mir(() => s.plate([[0.1, 0.02, 0.02], [0.07, 0.02, 0.1], [0.055, 0.13, 0.09], [0.085, 0.13, 0.02]], [1, 0.3, 0.4], 1));
      s.c("gun").box(0.055, 0.02, 0, 0.02, 0.055, 0.02).c("olive").box(0.03, 0.05, 0.045, 0.07, 0.055, 0.045);
    });
    part("gun", { at: [0.05, 0.09, 0], par: 2, mv: "recoil" }, barrel(["gun", [-0.075, 0.02], [0.05, 0.022], [0.05, 0.017],
      [0.18, 0.016], "steel", [0.18, 0.01], [0.27, 0.01], "gun", [0.27, 0.016], [0.31, 0.018], "pit"], 7));
    pennant(part, -0.475, 0.63, 0.1);
    return { muz: [[3, 0.31, 0, 0]] };
  };

  // Transportpanzer: acht Räder, langes Bootsheck, große Dachluken, kein Turm
  M.G = (part) => {
    part("hull", (s) => {
      s.fold(
        [
          [0.6, 0.2, 0.08, 0.225, 0.13, 0.24, 0.11],
          [0.42, 0.1, 0.12, 0.215, 0.205, 0.31, 0.16],
          [0.29, 0.09, 0.12, 0.215, 0.21, 0.375, 0.165],
          [-0.47, 0.09, 0.12, 0.215, 0.21, 0.375, 0.165],
          [-0.55, 0.13, 0.11, 0.22, 0.19, 0.345, 0.15],
        ],
        "mud", 0.15, 0.5, 0.8,
      );
      // Schwallbrett, Fenster, Kuppel
      s.push().move(0.51, 0.279, 0).turn("z", -0.37).c("mil").lid(0, 0, 0, 0.12, 0.012, 0.26, 0.005).c("haz")
        .dec(0.045, 0.0135, 0, 0.02, 0.25).pop();
      s.c("glass").slope([0.405, 0.32], [0.315, 0.363], 0.025, 0.12).slope([0.405, 0.32], [0.315, 0.363], -0.12, -0.025);
      s.lathe(0.19, 0.372, 0.075, [0.4, [0, 0.07], [0.04, 0.066]], 10, "y").hatch(0.19, 0.412, 0.075, 0.052, 1);
      s.c("glass").rep(3, (i) => s.box(0.19 + cos(i - 1) * 0.066, 0.388, 0.075 + sin(i - 1) * 0.066, 0.022, 0.018, 0.03));
      s.hatch(0.2, 0.374, -0.08, 0.05, 1).eye(0.26, 0.4, -0.01, 0.026);
      // Mannschaftsluken, weißes Band, Lüfter
      s.mir(() => {
        for (const x of [-0.08, -0.3]) s.c(1).lid(x, 0.374, 0.078, 0.2, 0.02, 0.13, 0.008).c("gun")
          .box(x, 0.39, 0.135, 0.12, 0.014, 0.014).box(x + 0.05, 0.392, 0.05, 0.05, 0.012, 0.012);
        s.eye(0.5, 0.245, 0.17, 0.026);
        // Schießscharten
        s.rep(4, (i) => s.lathe(0.2 - i * 0.165, 0.29, 0.183, ["mil", [0, 0.024], [0.012, 0.022], "pit"], 7, "z"));
        s.c("mil").lid(-0.12, 0.205, 0.225, 0.62, 0.014, 0.05, 0.004);
        s.lathe(-0.56, 0.13, 0.12, ["gun", [-0.02, 0.05], [0.02, 0.05]], 8, "x", { open: 1 }).c("brass")
          .box(-0.56, 0.12, 0.12, 0.01, 0.02, 0.085).box(-0.56, 0.0875, 0.12, 0.01, 0.085, 0.02);
      });
      s.c("white").dec(-0.19, 0.3785, 0, 0.032, 0.33).grille(0.06, 0.376, 0, 0.09, 0.09, 3);
      s.roll(-0.46, 0.402, 0, 0.26, 0.03);
      s.pipe(-0.05, 0.345, -0.2, 0.36, 0.022).ring(-0.38, 0.29, 0.186, 0.05);
      s.c("wood").box(-0.02, 0.225, 0.226, 0.3, 0.014, 0.02);
      // Hecktüren
      s.c(0.3).mir(() => s.box(-0.545, 0.2, 0.065, 0.014, 0.13, 0.11)).c("gun").box(-0.556, 0.25, 0.03, 0.01, 0.03, 0.01)
        .box(-0.556, 0.25, -0.03, 0.01, 0.03, 0.01);
    });
    wheels(part, [0.37, 0.135, -0.135, -0.37], 0.09, 0.072, 0.25, 9);
  };

  /** Lastwagen: Rahmen, Pritsche, Tank, Stoßstange. */
  function lorry(s) {
    s.c("pit").box(-0.03, 0.1, 0, 1.06, 0.045, 0.15).box(0.36, 0.07, 0, 0.05, 0.04, 0.34).box(-0.2, 0.07, 0, 0.05, 0.04, 0.34)
      .box(-0.4, 0.07, 0, 0.05, 0.04, 0.34);
    s.c("mil").box(0.555, 0.1, 0, 0.03, 0.05, 0.42, { bev: 0.008 }).c(0.35).lid(-0.26, 0.178, 0, 0.62, 0.026, 0.42, 0.006);
    s.mir(() => {
      s.c("mil").side([[-0.54, 0.13], [-0.52, 0.195], [-0.08, 0.195], [-0.06, 0.13], [-0.05, 0.13], [-0.07, 0.205],
        [-0.53, 0.205], [-0.55, 0.13]], 0.15, 0.24);
      s.c("lamp").box(-0.555, 0.165, 0.17, 0.012, 0.022, 0.03);
    });
    s.lathe(0.02, 0.135, 0.165, ["mil", [0, 0.045], [0.14, 0.045]], 8, "x", { both: 1 }).c("mil")
      .box(0.09, 0.09, -0.17, 0.14, 0.08, 0.08);
  }

  // Flugabwehrraketen: Frontlenker, vier weiße Raketen mit Flossen nebeneinander, Radarschüssel
  M.S = (part) => {
    part("hull", (s) => {
      lorry(s);
      s.c(0.75).box(0.42, 0.13, 0, 0.24, 0.13, 0.41, { bev: 0.016 });
      s.cabin(0.405, 0.258, 0, 0.21, 0.1, 0.38, 0.95, { top: [0.8, 0.9], lean: [-0.02, 0] });
      s.c("pit").dec(0.5415, 0.185, 0, 0.2, 0.06, "x").c("steel").rep(3, (i) => s.dec(0.544, 0.165 + i * 0.02, 0, 0.19, 0.008, "x"));
      s.mir(() => s.eye(0.545, 0.185, 0.15, 0.028).c("gun").box(0.5, 0.3, 0.222, 0.012, 0.045, 0.03));
      s.c("white").dec(0.39, 0.3785, 0, 0.09, 0.05).c("mil").lid(0.18, 0.2, 0, 0.17, 0.19, 0.36, 0.014);
      s.c("pit").dec(0.18, 0.3, 0.1815, 0.12, 0.1, "z").c(0.3).lid(0.18, 0.389, -0.1, 0.12, 0.02, 0.1, 0.006);
      s.mir(() => s.c("mil").box(-0.5, 0.05, 0.21, 0.03, 0.15, 0.03).lid(-0.5, 0, 0.21, 0.07, 0.04, 0.07, 0.01));
    });
    wheels(part, [0.36, -0.2, -0.4], 0.09, 0.075, 0.2, 9);
    part("launcher", { at: [-0.24, 0.203, 0], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["gun", [0, 0.15], [0.02, 0.15], 0.4, [0.02, 0.135], [0.055, 0.12]], 12, "y");
      s.mir(() => s.c(0.7).side([[-0.09, 0.05], [0.07, 0.05], [0.04, 0.16], [-0.03, 0.16]], 0.05, 0.075, { bev: 0.006 }));
      s.move(0, 0.15, 0).turn("z", 0.42);
      s.c("mil").box(0, 0, 0, 0.12, 0.03, 0.4, { bev: 0.008 }).box(-0.2, 0, 0, 0.05, 0.025, 0.4);
      for (const z of [-0.165, -0.055, 0.055, 0.165]) {
        s.c("gun").box(-0.06, 0.026, z, 0.46, 0.02, 0.026);
        s.lathe(0, 0.08, z, ["pit", [-0.34, 0.022], "white", [-0.34, 0.034], [0.06, 0.034], 0.8, [0.06, 0.035], [0.14, 0.035],
          "white", [0.14, 0.034], [0.22, 0.03], "gun", [0.27, 0.022], [0.35, 0]], 7, "x", { both: 1 });
        for (const a of [0.785, 2.356, 3.927, 5.498])
          for (const [x, l, k] of [[-0.34, 0.13, 0.042], [0.0, 0.08, 0.03]]) {
            const p = (t, r) => [t, 0.08 + sin(a) * r, z + cos(a) * r];
            s.c(0.5).plate([p(x, 0.03), p(x + l, 0.03), p(x + l * 0.3, 0.034 + k), p(x, 0.034 + k)], [0, cos(a), -sin(a)], 1);
          }
      }
    });
    part("radar", { at: [0.2, 0.445, 0.06], mv: "spin", sp: 1.4 }, (s) => {
      s.lathe(0, -0.055, 0, ["gun", [0, 0.022], [0.06, 0.016]], 7, "y").turn("z", 0.3);
      s.lathe(0, 0.05, 0, [0.7, [-0.005, 0.02], [0.012, 0.07], [0.036, 0.1], "mil", [0.03, 0.094], [0.01, 0.06], [0.004, 0]],
        11, "x", { both: 1 });
      s.c("gun").bar([0, 0.05, 0], [0.075, 0.05, 0], 0.006).box(0.075, 0.038, 0, 0.018, 0.024, 0.024);
    });
    return { muz: [-0.165, -0.055, 0.055, 0.165].map((z) => [2, 0.34 * cos(0.42) - 0.08 * sin(0.42),
      0.15 + 0.34 * sin(0.42) + 0.08 * cos(0.42), z]) };
  };

  // Raketenwerfer: Haubenwagen mit Planendach, dahinter ein steiler Block aus zwölf Rohren
  M.W = (part) => {
    part("hull", (s) => {
      lorry(s);
      s.c(0.8).box(0.42, 0.13, 0, 0.27, 0.145, 0.21, { bev: 0.022, top: [0.94, 0.8] });
      s.c("pit").dec(0.5565, 0.2, 0, 0.13, 0.09, "x").c("steel").rep(4, (i) => s.dec(0.559, 0.17 + i * 0.022, 0, 0.125, 0.009, "x"));
      s.c("pit").mir(() => s.rep(3, (i) => s.dec(0.36 + i * 0.045, 0.205, 0.1035, 0.026, 0.05, "z")));
      s.c(0.55).box(0.2, 0.13, 0, 0.2, 0.15, 0.4, { bev: 0.014 });
      s.cabin(0.195, 0.278, 0, 0.17, 0.085, 0.36, "sail", { top: [0.92, 0.92], lean: [-0.015, 0], post: 0.55 });
      s.mir(() => {
        s.c("mil").side([[0.22, 0.13], [0.27, 0.205], [0.42, 0.205], [0.5, 0.15], [0.505, 0.165], [0.425, 0.222],
          [0.262, 0.222], [0.208, 0.135]], 0.1, 0.245);
        s.eye(0.55, 0.2, 0.15, 0.03).c("white").box(0.55, 0.11, 0.215, 0.036, 0.034, 0.012);
        s.c("mil").box(-0.52, 0.05, 0.2, 0.03, 0.15, 0.03).lid(-0.52, 0, 0.2, 0.07, 0.04, 0.07, 0.01);
      });
      s.lathe(0.07, 0.3, 0.09, ["rub", [0, 0.088], [0.045, 0.088], [0.05, 0.05], "mil", [0.036, 0.04]], 10, "x", { both: 1 })
        .c("mil").box(0.075, 0.2, 0, 0.03, 0.12, 0.3);
      s.jerry(0.075, 0.2, -0.11).jerry(0.075, 0.2, -0.17, "mil");
    });
    wheels(part, [0.36, -0.2, -0.4], 0.09, 0.075, 0.2, 9);
    part("launcher", { at: [-0.27, 0.203, 0], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["gun", [0, 0.15], [0.022, 0.15], "mil", [0.022, 0.13], [0.05, 0.12]], 12, "y");
      s.mir(() => s.c("mil").side([[-0.13, 0.04], [0.06, 0.04], [0.09, 0.16], [0.0, 0.19]], 0.1, 0.13, { bev: 0.006 }));
      s.move(0.0, 0.16, 0).turn("z", 0.52);
      s.c(0.25).box(-0.14, -0.03, 0, 0.03, 0.26, 0.36, { bev: 0.008 }).box(0.14, -0.03, 0, 0.03, 0.26, 0.36, { bev: 0.008 });
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 4; c++) {
          const y = 0.028 + r * 0.076,
            z = (c - 1.5) * 0.08;
          s.lathe(0, y, z, [r == 2 ? 0.9 : 0.5, [-0.27, 0.036], [0.27, 0.036], ...(r == 2 ? ["white", [0.285, 0.034]] : []),
            "pit", [0.27, 0.028], "brass", [0.27, 0.024], [0.305, 0]], 6, "x");
          s.c("pit").plate(ring("x", 0, y, z, 0.03, -0.272, 5), DIR["-x"]);
        }
    });
    return { muz: [0, 1, 2, 3, 4, 5].map((i) => {
      const y = 0.028 + (i % 3) * 0.076;
      return [2, 0.3 * cos(0.52) - y * sin(0.52), 0.16 + 0.3 * sin(0.52) + y * cos(0.52), (i - 2.5) * 0.05];
    }) };
  };

  // Skimmer: Luftkissen mit Schürze, zwei großen Mantelpropellern und Hubgebläse
  M.s = (part) => {
    part("hull", (s) => {
      // Umriss mit runden Ecken, k = Abstand vom Kern
      const out = (k) =>
          [[0.36, 0.2], [-0.44, 0.25], [-0.44, -0.25], [0.36, -0.2]].flatMap(([x, z], j) =>
            [0, 1, 2, 3].map((i) => {
              const t = ((j + i / 3) * PI) / 2;
              return [x + cos(t) * k * (j % 3 ? 0.75 : 1.25), z + sin(t) * k];
            }),
          ),
        lift = (y, k) => out(k).map(([x, z]) => [x, y, z]);
      s.c("rub").soft(() => s.loft([lift(0, 0.09), lift(0.03, 0.135), lift(0.075, 0.145), lift(0.115, 0.12),
        lift(0.13, 0.08)], { cap: false }));
      s.c("pit").soft(() => s.loft([lift(0.066, 0.147), lift(0.076, 0.149), lift(0.086, 0.145)], { cap: false }));
      s.c(0.3).ext(out(0.115), 0.125, 0.16, { bev: 0.012 });
      s.c("mil").ext(out(0.085), 0.158, 0.166);
      // Aufbau, Brücke
      s.c(0.75).lid(0.0, 0.164, 0, 0.42, 0.1, 0.36, 0.016, [0.94, 0.9], 0.05);
      s.cabin(0.08, 0.262, 0, 0.19, 0.08, 0.25, 0.95, { top: [0.76, 0.9], lean: [-0.02, 0] });
      // Hubgebläse
      s.lathe(-0.11, 0.26, 0, [0.4, [0, 0.105], [0.03, 0.1], [0.03, 0.085], "pit", [0.004, 0.085]], 14, "y");
      s.c("steel").rep(6, (i) => s.push().move(-0.11, 0.275, 0).turn("y", (i * PI) / 3)
        .plate([[0.015, 0, -0.01], [0.082, 0.004, -0.018], [0.082, -0.004, 0.018], [0.015, 0, 0.01]], DIR.y).pop());
      s.lathe(-0.11, 0.262, 0, ["mil", [0, 0.02], [0.02, 0.016]], 7, "y");
      s.mir(() => {
        // Mantel, Pylon, Leitwerk
        s.lathe(-0.4, 0.33, 0.165,
          [0.85, [-0.06, 0.13], [-0.02, 0.145], [0.055, 0.145], [0.065, 0.137], "pit", [0.05, 0.128], [-0.06, 0.124]], 16, "x",
          { open: 1 });
        s.c("mil").box(-0.4, 0.16, 0.165, 0.09, 0.05, 0.12, { top: [0.8, 0.5] })
          .lathe(-0.4, 0.33, 0.165, ["gun", [-0.055, 0.026], [0.03, 0.03], [0.05, 0.016]], 8, "x", { both: 1 });
        s.c("gun").box(-0.39, 0.2, 0.165, 0.03, 0.25, 0.012);
        for (const z of [0.115, 0.215]) s.c(0.5).box(-0.51, 0.215, z, 0.07, 0.225, 0.012, { lean: [-0.015, 0] });
        s.c("gun").box(-0.5, 0.165, 0.165, 0.03, 0.05, 0.12);
        // Beiwerk am Rand
        s.c("olive").lid(0.02, 0.165, 0.235, 0.12, 0.05, 0.08).c("mil").lid(0.16, 0.165, 0.235, 0.12, 0.04, 0.08);
        s.eye(0.47, 0.185, 0.15, 0.024).ring(-0.17, 0.215, 0.186, 0.04);
        s.c("haz").dec(-0.45, 0.1675, 0.29, 0.1, 0.05);
      });
      s.lathe(0.02, 0.36, 0, ["gun", [0, 0.012], [0.12, 0.008]], 5, "y").c("white").box(0.02, 0.44, 0, 0.012, 0.022, 0.14);
      s.c("white").dec(0.355, 0.1675, 0, 0.03, 0.44);
    });
    part("props", { at: [[-0.41, 0.33, 0.165], [-0.41, 0.33, -0.165]], mv: "spin", ax: [1, 0, 0], sp: 26 }, (s) => {
      s.rep(4, (i) => s.push().turn("x", (i * PI) / 2).c("wood").box(0, 0.02, 0, 0.012, 0.1, 0.03, { top: [0.6, 0.8] }).pop());
    });
    part("turret", { at: [0.36, 0.166, 0], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, [0.3, [0, 0.095], [0.02, 0.095], 0.9, [0.022, 0.085], [0.06, 0.078], [0.085, 0.05], [0.09, 0]], 12, "y");
      s.c("mil").box(0.065, 0.025, 0, 0.05, 0.04, 0.09, { bev: 0.008 }).c("glass").box(-0.01, 0.08, 0.02, 0.03, 0.02, 0.03);
    });
    part("gun", { at: [0.085, 0.046, 0], par: 2, mv: "recoil" }, (s) => {
      s.mir(() => s.lathe(0, 0, 0.022,
        ["gun", [0, 0.015], [0.07, 0.014], "steel", [0.07, 0.009], [0.16, 0.009], "gun", [0.16, 0.013], [0.18, 0.013], "pit"],
        6));
    });
    return { muz: [[3, 0.18, 0, 0.022], [3, 0.18, 0, -0.022]] };
  };

  // ---------- Luft ----------
  /** Rotor um y: n Blätter der Länge r, Tiefe w, helle Spitzen. */
  const rotor = (r, n, w = 0.05) => (s) => {
    s.lathe(0, 0, 0, ["gun", [-0.03, 0.022], [0.012, 0.034], [0.03, 0.02]], 8, "y");
    s.rep(n, (i) => {
      s.push().turn("y", (i / n) * TAU);
      s.c("gun").box(0.05, -0.004, 0, 0.09, 0.012, 0.02);
      s.c("#4a4d50").box(r / 2 + 0.045, 0, 0, r - 0.09, 0.008, w).c("haz").box(r - 0.025, -0.001, 0, 0.05, 0.01, w + 0.002);
      s.pop();
    });
  };

  // Kampfhubschrauber: schmal, gestufte Kanzel, Stummelflügel mit Raketenbehältern, ein Rotor
  M.H = (part) => {
    part("body", (s) => {
      const low = (v) => (i, a) => (sin(a) < -0.3 ? "mil" : i > 5 ? (i == 7 ? "white" : 0.25) : v);
      s.tub(
        [
          [0.47, 0.135, 0.018, 0.022], [0.43, 0.14, 0.045, 0.046], [0.3, 0.155, 0.07, 0.068, 0.85],
          [0.12, 0.175, 0.1, 0.084, 0.75, 0.085], [-0.1, 0.185, 0.1, 0.088, 0.75, 0.085],
          [-0.23, 0.2, 0.075, 0.06, 0.9], [-0.33, 0.21, 0.04, 0.034], [-0.44, 0.217, 0.033, 0.028], [-0.5, 0.221, 0.029, 0.025],
          [-0.64, 0.23, 0.02, 0.016],
        ],
        { paint: low(0.55), n: 12 },
      );
      // Kanzel, zwei Stufen
      s.c("glass").tub([[0.38, 0.185, 0.008, 0.02], [0.31, 0.195, 0.052, 0.046], [0.21, 0.2, 0.058, 0.05],
        [0.2, 0.2, 0.03, 0.05]], { n: 10 });
      s.c("glass").tub([[0.235, 0.235, 0.01, 0.03], [0.17, 0.24, 0.056, 0.05], [0.05, 0.25, 0.05, 0.05],
        [-0.02, 0.255, 0.02, 0.04]], { n: 10 });
      s.c(0.3).box(0.262, 0.196, 0, 0.012, 0.06, 0.1, { top: [1, 0.4] }).box(0.11, 0.24, 0, 0.012, 0.06, 0.102, { top: [1, 0.4] });
      // Mast, Triebwerke
      s.c("mil").lid(-0.06, 0.262, 0, 0.26, 0.06, 0.1, 0.02, [0.8, 0.7])
        .lathe(-0.02, 0.31, 0, ["gun", [0, 0.026], [0.07, 0.014]], 8, "y");
      s.mir(() => {
        s.lathe(-0.06, 0.265, 0.086,
          ["pit", [-0.15, 0.024], "mil", [-0.16, 0.032], [-0.06, 0.044], [0.11, 0.04], "steel", [0.125, 0.034], "pit"], 9, "x",
          { both: 1 });
        // Stummelflügel, Behälter, Lenkraketen
        s.wing([0.05, -0.12, 0.185, 0.07, 0.016], [0.0, -0.1, 0.17, 0.3, 0.01], 0.75, { edge: 0.2 });
        s.c("gun").box(-0.04, 0.14, 0.17, 0.08, 0.04, 0.012);
        s.lathe(-0.03, 0.115, 0.17, ["pit", [-0.13, 0.022], "mil", [-0.13, 0.034], [0.09, 0.036], "white", [0.09, 0.037],
          [0.115, 0.036], "pit", [0.12, 0.02], "brass", [0.135, 0.016]], 8, "x", { both: 1 });
        for (const y of [0.13, 0.19]) s.lathe(-0.04, y, 0.295, ["white", [-0.1, 0.012], [0.07, 0.013], "gun", [0.11, 0.003]], 6,
          "x", { both: 1 });
        s.c("gun").box(-0.04, 0.135, 0.292, 0.06, 0.05, 0.01);
        // Höhenleitwerk, Kufen
        s.wing([-0.5, -0.57, 0.222, 0.015, 0.008], [-0.525, -0.57, 0.222, 0.13, 0.005], 0.7);
        s.c("gun").tube([[0.31, 0.045, 0.115], [0.25, 0.012, 0.115], [-0.17, 0.012, 0.115]], 0.0105, 5);
        s.bar([0.15, 0.11, 0.05], [0.16, 0.014, 0.115], 0.009).bar([-0.08, 0.11, 0.05], [-0.09, 0.014, 0.115], 0.009);
      });
      // Seitenflosse, Sporn
      s.wing([-0.54, -0.66, 0.235, 0, 0.012], [-0.64, -0.7, 0.36, 0, 0.007], 0.8, { fin: 1 })
        .wing([-0.58, -0.66, 0.225, 0, 0.01], [-0.62, -0.665, 0.13, 0, 0.006], 0.3, { fin: 1 });
      s.c("lamp").ball(-0.67, 0.365, 0, 0.012, 6).whip(-0.28, 0.265, 0, 0.09, -0.05);
      s.lathe(0.33, 0.09, 0, ["gun", [-0.035, 0.03], [-0.02, 0.042], [0.012, 0.042]], 9, "y", { both: 1 });
      s.lathe(0.33, 0.065, 0, ["gun", [0.02, 0.018], [0.05, 0.018], "steel", [0.05, 0.009], [0.16, 0.009], "gun", [0.16, 0.013],
        [0.18, 0.013], "pit"], 6);
    });
    part("rotor", { at: [-0.02, 0.385, 0], mv: "spin", sp: 22 }, rotor(0.47, 4, 0.05));
    part("tailrotor", { at: [-0.645, 0.29, 0.03], mv: "spin", ax: [0, 0, 1], sp: 30 }, (s) => {
      s.rep(3, (i) => s.push().turn("z", (i / 3) * TAU).c("#4a4d50").box(0, 0.012, 0, 0.022, 0.085, 0.006).c("haz")
        .box(0, 0.085, 0, 0.023, 0.016, 0.0065).pop()).lathe(0, 0, -0.02, ["gun", [0, 0.012], [0.03, 0.01]], 6, "z");
    });
    return { alt: 0.95, muz: [[0, 0.11, 0.115, 0.17], [0, 0.11, 0.115, -0.17]] };
  };

  // Transporthubschrauber: langer Rumpf, zwei große Rotoren hintereinander
  M.U = (part) => {
    part("body", (s) => {
      const R = [
          [0.53, 0.135, 0.025, 0.045, 0.9], [0.5, 0.145, 0.055, 0.078, 0.8], [0.41, 0.17, 0.1, 0.105, 0.65],
          [0.31, 0.18, 0.115, 0.115, 0.55], [-0.15, 0.18, 0.115, 0.115, 0.55],
          [-0.21, 0.182, 0.115, 0.115, 0.55, 0.112], [-0.36, 0.2, 0.1, 0.108, 0.6, 0.07], [-0.5, 0.235, 0.065, 0.08, 0.7, 0.03],
        ],
        at = ([x, y, h, w, e], a) => [x, y + sin(a) ** e * h, cos(a) ** e * w];
      s.tub(R, { n: 16,
        paint: (i, a) => (sin(a) < -0.35 ? "mil" : i == 1 && sin(a) > 0.1 ? "glass" : i == 4 ? "white" : i < 1 ? 0.2 : 0.5) });
      s.mir(() => {
        // Rahmen der Kanzel, Bullaugen, seitliche Tanks
        s.c(0.7);
        for (const a of [0.2, 0.72, 1.5]) s.bar(at(R[1], a), at(R[2], a), 0.0065);
        s.rep(4, (i) => s.lathe(0.25 - i * 0.105, 0.215, 0.108, ["mil", [0, 0.028], [0.011, 0.025], "glass"], 8, "z"));
        s.at([0, 0, 0.115], () => s.c("mil").tub([[0.24, 0.1, 0.012, 0.012], [0.19, 0.1, 0.045, 0.036, 0.7],
          [-0.16, 0.1, 0.045, 0.036, 0.7], [-0.21, 0.105, 0.012, 0.012]], { n: 8 }));
        // Räder, Triebwerke am hinteren Pylon
        for (const x of [0.32, -0.28]) {
          s.c("gun").bar([x, 0.12, 0.09], [x - 0.02, 0.04, 0.12], 0.012, 5);
          s.lathe(x - 0.02, 0.036, 0.11, ["rub", [0, 0.036], [0.028, 0.036], [0.034, 0.02], "mil"], 9, "z", { both: 1 });
        }
        s.lathe(-0.34, 0.34, 0.078,
          ["pit", [-0.13, 0.024], "mil", [-0.13, 0.034], [-0.04, 0.044], [0.1, 0.042], "steel", [0.115, 0.034], "pit"], 9, "x",
          { both: 1 });
      });
      // Pylone
      s.c(0.3).tub([[0.42, 0.275, 0.02, 0.02], [0.35, 0.29, 0.06, 0.05, 0.8], [0.24, 0.29, 0.066, 0.055, 0.8],
        [0.09, 0.275, 0.025, 0.04]], { n: 10 });
      s.c(0.85).ext([[-0.18, 0], [-0.25, 0.045], [-0.45, 0.03], [-0.51, 0], [-0.45, -0.03], [-0.25, -0.045]], 0.24, 0.46,
        { top: [0.72, 0.7], bev: 0.012 });
      s.lathe(0.3, 0.33, 0, ["gun", [0, 0.028], [0.06, 0.016]], 8, "y")
        .lathe(-0.34, 0.45, 0, ["gun", [0, 0.028], [0.05, 0.016]], 8, "y");
      // Heckrampe, Winde, Haken
      s.c("mil").box(-0.487, 0.17, 0, 0.012, 0.07, 0.13, { lean: [-0.03, 0] }).c("haz").box(0.05, 0.055, 0, 0.03, 0.02, 0.03);
      s.lathe(0.1, 0.297, 0.06, ["mil", [-0.05, 0.02], [0.05, 0.02]], 7, "x", { both: 1 }).c("lamp")
        .box(0.45, 0.068, 0, 0.03, 0.012, 0.04);
      s.whip(-0.08, 0.29, 0, 0.1, -0.03).grille(-0.03, 0.2985, 0, 0.14, 0.08, 4);
    });
    part("front", { at: [0.3, 0.405, 0], mv: "spin", sp: 17 }, rotor(0.305, 3, 0.052));
    part("back", { at: [-0.34, 0.515, 0], mv: "spin", sp: -17 }, rotor(0.305, 3, 0.052));
    return { alt: 1.05 };
  };

  // Spähdrohne: Mantelrotor in einem Ring, Kameraauge vorn
  M.O = (part) => {
    part("body", (s) => {
      s.lathe(0, 0.15, 0, ["pit", [0, 0.176], [-0.045, 0.18], "mil", [-0.06, 0.2], [-0.05, 0.232], 0.35, [-0.01, 0.255], 0.85,
        [0.035, 0.24], [0.05, 0.21], "white", [0.04, 0.186], "pit", [0, 0.176]], 20, "y", { open: 1 });
      // Streben und Nabe
      s.rep(3, (i) => s.push().turn("y", (i / 3) * TAU).c("mil").box(0.1, 0.118, 0, 0.17, 0.018, 0.022).pop());
      s.lathe(0, 0.15, 0, ["gun", [-0.1, 0.03], [-0.06, 0.05], 0.5, [-0.01, 0.052], [0.0, 0.03]], 10, "y", { both: 1 });
      // Kameraauge
      s.c(0.6).box(0.235, 0.115, 0, 0.08, 0.06, 0.09, { bev: 0.012 });
      s.c("gun").ball(0.285, 0.13, 0, 0.042, 10).lathe(0.285, 0.13, 0, ["steel", [0.025, 0.036], [0.044, 0.028], "glass"], 10, "x");
      // Leitwerk, Beine, Antennen
      s.wing([-0.2, -0.32, 0.165, 0.06, 0.008], [-0.3, -0.36, 0.27, 0.12, 0.005], 0.9, { fin: 1 })
        .wing([-0.2, -0.32, 0.165, -0.06, 0.008], [-0.3, -0.36, 0.27, -0.12, 0.005], 0.9, { fin: 1 });
      s.c(0.4).box(-0.255, 0.135, 0, 0.11, 0.035, 0.16, { bev: 0.01 }).c("lamp").box(-0.312, 0.142, 0, 0.01, 0.02, 0.03);
      for (const a of [0.8, 2.5, 3.8, 5.5]) s.c("gun")
        .bar([cos(a) * 0.2, 0.1, sin(a) * 0.2], [cos(a) * 0.25, 0, sin(a) * 0.25], 0.008)
        .box(cos(a) * 0.25, 0, sin(a) * 0.25, 0.03, 0.01, 0.03);
      s.mir(() => s.lathe(0.02, 0.15, 0.27, ["mil", [-0.05, 0.02], [0.05, 0.022], "glass", [0.065, 0.014]], 7, "x", { both: 1 }));
      s.whip(-0.14, 0.195, 0.14, 0.16, -0.04).whip(-0.14, 0.195, -0.14, 0.12, -0.04);
    });
    part("rotor", { at: [0, 0.155, 0], mv: "spin", sp: 28 }, (s) => {
      s.rep(4, (i) => s.push().turn("y", (i / 4) * TAU).turn("x", 0.25).c("steel").box(0.095, 0, 0, 0.14, 0.006, 0.034).pop())
        .lathe(0, 0, 0, ["gun", [0, 0.026], [0.02, 0.018]], 8, "y");
    });
    return { alt: 1.15 };
  };

  // Jäger: Deltaflügel, spitze Nase, Nachbrenner
  M.I = (part) => {
    part("body", (s) => {
      s.tub(
        [
          [0.57, 0.148, 0.004, 0.004], [0.48, 0.15, 0.022, 0.022], [0.38, 0.156, 0.042, 0.04], [0.2, 0.165, 0.062, 0.058],
          [0.0, 0.168, 0.066, 0.075, 0.8], [-0.24, 0.168, 0.064, 0.078, 0.8],
          [-0.4, 0.166, 0.058, 0.062], [-0.47, 0.166, 0.05, 0.052],
        ],
        {
          n: 14,
          paint: (i, a) =>
            sin(a) < -0.25 ? "#b4b9b8" : i < 1 ? "gun" : i == 1 ? "white" : i > 5 ? "steel" : i > 3 && sin(a) > 0.6 ? "#8c9291" : 0.5,
        },
      );
      s.c("glass").tub([[0.36, 0.188, 0.005, 0.012], [0.28, 0.2, 0.036, 0.03], [0.18, 0.212, 0.044, 0.034],
        [0.03, 0.225, 0.014, 0.02]], { n: 10 });
      s.c(0.2).box(0.2, 0.21, 0, 0.012, 0.05, 0.07, { top: [1, 0.3] }).lid(-0.12, 0.226, 0, 0.32, 0.014, 0.05, 0.007, [0.9, 0.5]);
      s.mir(() => {
        // Lufteinläufe
        s.c(0.35).side([[0.17, 0.12], [0.14, 0.205], [-0.18, 0.205], [-0.3, 0.17], [-0.18, 0.12]], 0.05, 0.108, { bev: 0.01 })
          .c("pit")
          .plate([[0.171, 0.128, 0.056], [0.171, 0.128, 0.1], [0.148, 0.197, 0.1], [0.148, 0.197, 0.056]], [1, 0.2, 0]);
        s.wing([0.16, -0.36, 0.15, 0.09, 0.018], [-0.265, -0.38, 0.145, 0.42, 0.006], 0.7,
          { edge: 0.15, aft: 0.35, band: [0.5, 0.68, "white"] });
        // Rakete an der Flügelspitze
        s.lathe(-0.27, 0.145, 0.434, ["white", [-0.13, 0.013], [0.1, 0.014], "gun", [0.16, 0.002]], 6, "x", { both: 1 });
        for (const y of [-1, 1]) s.c(0.3).plate([[-0.4, 0.145 + y * 0.012, 0.434], [-0.33, 0.145 + y * 0.012, 0.434],
          [-0.38, 0.145 + y * 0.045, 0.434], [-0.41, 0.145 + y * 0.045, 0.434]], DIR.z, 1);
        // Höhenruder
        s.wing([-0.34, -0.47, 0.16, 0.05, 0.01], [-0.46, -0.53, 0.158, 0.22, 0.005], "#8c9291", { edge: 0.1 });
        // Abwurfwaffe unter dem Flügel
        s.c("mil").box(-0.13, 0.115, 0.21, 0.1, 0.025, 0.01)
          .lathe(-0.1, 0.102, 0.21, ["mil", [-0.13, 0.006], [-0.08, 0.022], [0.06, 0.022], "white", [0.13, 0.002]], 7, "x");
      });
      s.wing([-0.16, -0.45, 0.215, 0, 0.014], [-0.42, -0.53, 0.415, 0, 0.006], 0.8,
        { fin: 1, edge: 0.15, band: [0.55, 0.75, "white"] });
      s.lathe(-0.47, 0.166, 0, ["pit", [0.02, 0.03], [-0.045, 0.043], "gun", [-0.045, 0.049], [0, 0.053]], 12, "x", { both: 1 });
      // Fahrwerksklappen
      s.c("mil").dec(0.22, 0.1005, 0, 0.12, 0.03, "-y").c("lamp").dec(-0.505, 0.402, 0.008, 0.014, 0.012, "z");
    });
    part("flame", { at: [-0.5, 0.166, 0], mv: "burn" },
      (s) => s.lathe(0, 0, 0, ["f1", [-0.16, 0], "f2", [-0.07, 0.027], "f3", [0, 0.034]], 9), { ao: 0 });
    return { alt: 1.2, muz: [[0, 0.17, 0.13, 0.12], [0, 0.17, 0.13, -0.12]] };
  };

  // Bomber: Flugboot mit gerader, breiter Tragfläche, vier Propellern und Doppelleitwerk
  M.X = (part) => {
    part("body", (s) => {
      s.tub(
        [
          [0.58, 0.17, 0.02, 0.025], [0.54, 0.17, 0.055, 0.055], [0.42, 0.17, 0.09, 0.08, 0.85],
          [0.2, 0.17, 0.11, 0.092, 0.75, 0.13], [0.0, 0.175, 0.105, 0.09, 0.75, 0.125],
          [-0.01, 0.175, 0.105, 0.09, 0.75, 0.085],
          [-0.2, 0.2, 0.075, 0.07, 0.8], [-0.38, 0.23, 0.05, 0.048], [-0.56, 0.255, 0.032, 0.028], [-0.61, 0.26, 0.018, 0.016],
        ],
        {
          n: 14,
          paint: (i, a) => (sin(a) < -0.3 ? "#b4b9b8" : i < (sin(a) > 0 ? 2 : 1) ? "glass" : i == 1 ? 0.3 : i == 7 ? "white" : 0.5),
        },
      );
      // Kanzel, Rückenturm, Heckstand
      s.cabin(0.33, 0.235, 0, 0.17, 0.065, 0.12, 0.85, { top: [0.6, 0.8], lean: [-0.02, 0], n: 1, over: 0.01 });
      s.lathe(-0.17, 0.262, 0, ["mil", [0, 0.05], [0.015, 0.05], "glass", [0.03, 0.044], [0.048, 0.02]], 10, "y");
      s.c("gun").bar([-0.18, 0.29, 0.013], [-0.3, 0.315, 0.013], 0.006).bar([-0.18, 0.29, -0.013], [-0.3, 0.315, -0.013], 0.006)
        .bar([-0.6, 0.262, 0], [-0.67, 0.262, 0], 0.007);
      // Tragfläche auf dem Pylon
      s.c("mil").lid(0.09, 0.265, 0, 0.26, 0.05, 0.11, 0.01, [0.9, 0.8]);
      s.mir(() => {
        s.wing([0.23, -0.06, 0.315, 0, 0.022], [0.17, 0.0, 0.33, 0.47, 0.01], 0.75,
          { edge: 0.2, aft: "#8c9291", band: [0.76, 0.88, "white"] });
        for (const z of [0.155, 0.305])
          s.lathe(0.1, 0.312, z,
            ["pit", [-0.17, 0.012], "mil", [-0.17, 0.02], [-0.02, 0.043], 0.35, [0.13, 0.044], "gun", [0.155, 0.034], "pit"],
            10, "x", { both: 1 });
        // Stützschwimmer
        s.c("gun").bar([0.09, 0.32, 0.43], [0.09, 0.2, 0.425], 0.009).bar([0.05, 0.32, 0.43], [0.05, 0.2, 0.425], 0.009);
        s.at([0, 0, 0.427], () => s.tub([[0.2, 0.19, 0.008, 0.008], [0.14, 0.185, 0.03, 0.028], [0.0, 0.185, 0.03, 0.028],
          [-0.1, 0.2, 0.006, 0.006]], { n: 8, paint: (i, a) => (sin(a) < 0 ? "#b4b9b8" : 0.4) }));
        // Bomben unter den Flächen
        s.c("gun").box(0.08, 0.275, 0.23, 0.08, 0.035, 0.012).lathe(0.08, 0.255, 0.23, ["olive", [-0.09, 0.012], [-0.05, 0.028],
          [0.06, 0.028], "haz", [0.06, 0.029], [0.075, 0.027], "olive", [0.105, 0.004]], 8, "x", { both: 1 });
        // Leitwerk
        s.wing([-0.46, -0.6, 0.285, 0.02, 0.012], [-0.49, -0.6, 0.31, 0.21, 0.008], 0.6, { edge: 0.2, aft: "#8c9291" });
        s.wing([-0.47, -0.62, 0.31, 0.205, 0.01], [-0.53, -0.62, 0.42, 0.21, 0.006], 0.85, { fin: 1 })
          .wing([-0.47, -0.62, 0.312, 0.205, 0.01], [-0.52, -0.61, 0.24, 0.205, 0.006], 0.85, { fin: 1 });
      });
      // Bug: Anker und Kielstreifen
      s.c("pit").dec(0.1, 0.0395, 0, 0.16, 0.05, "-y");
    });
    part("props", { at: [0.155, 0.305, -0.155, -0.305].map((z) => [0.27, 0.312, z]), mv: "spin", ax: [1, 0, 0], sp: 30 }, (s) => {
      s.rep(3, (i) => s.push().turn("x", (i / 3) * TAU).c("pit").box(0, 0.012, 0, 0.008, 0.066, 0.02).c("haz")
        .box(0, 0.07, 0, 0.0085, 0.012, 0.02).pop()).lathe(0, 0, 0, ["steel", [-0.02, 0.018], [0.005, 0.017], [0.032, 0]], 7);
    });
    part("exhaust", { at: [0.155, 0.305, -0.155, -0.305].map((z) => [-0.07, 0.312, z]), mv: "burn" },
      (s) => s.lathe(0, 0, 0, ["f1", [-0.04, 0], [0, 0.011]], 5), { ao: 0 });
    return { alt: 1.25, muz: [[0, 0.08, 0.22, 0.23], [0, 0.08, 0.22, -0.23]] };
  };

  // ---------- See ----------
  const RED = { paint: "#7d3a2c" };
  /** Geschützturm: Haus (aim) und Rohre (recoil, m Ecken). n Rohre im Abstand d. Liefert die Mündungen. */
  function gun(part, at, { l, w, h, n, d, r, len, m = 7, v = 0.85, k = "mil" }) {
    const par = part("turret", { at, mv: "aim" }, (s) => {
      s.c(k).ext([[l * 0.5, w * 0.3], [l * 0.18, w * 0.5], [-l * 0.36, w * 0.5], [-l * 0.5, w * 0.34], [-l * 0.5, -w * 0.34],
        [-l * 0.36, -w * 0.5], [l * 0.18, -w * 0.5], [l * 0.5, -w * 0.3]], 0, h * 0.82, { top: [0.94, 0.92] });
      s.c(v).ext([[l * 0.4, w * 0.26], [l * 0.17, w * 0.46], [-l * 0.33, w * 0.46], [-l * 0.45, w * 0.3], [-l * 0.45, -w * 0.3],
        [-l * 0.33, -w * 0.46], [l * 0.17, -w * 0.46], [l * 0.4, -w * 0.26]], h * 0.82, h, { top: [0.86, 0.84],
        bev: h * 0.08 });
      if (l > 0.2) s.mir(() => s.c("gun").box(-l * 0.26, h * 0.6, w * 0.5, 0.045, 0.026, 0.05).c("pit")
        .dec(l * 0.12, h * 1.003, w * 0.14, 0.03, 0.03));
    });
    const i = part("gun", { par, mv: "recoil" }, (s) => {
      for (let i = 0; i < n; i++)
        s.lathe(l * 0.36, h * 0.44, (i - (n - 1) / 2) * d, ["sail", [0, r * 1.75], [l * 0.17, r * 1.5], "gun",
          [l * 0.18, r * 1.15], [len - r, r * 0.86], [len, r * 1.05], "pit"], m);
    });
    return Array.from({ length: n }, (_, j) => [i, l * 0.36 + len, h * 0.44, (j - (n - 1) / 2) * d]);
  }

  // Patrouillenboot: klein, schnell, offene Brücke, zwei Torpedorohre
  M.P = (part) => {
    const S = [[0.5, 0.012, 0.004, -0.03, 0.185], [0.38, 0.078, 0.034, -0.065, 0.165], [0.16, 0.14, 0.105, -0.08, 0.13],
      [-0.14, 0.155, 0.138, -0.075, 0.108], [-0.46, 0.14, 0.13, -0.055, 0.1]],
      G = { l: 0.12, w: 0.11, h: 0.06, n: 2, d: 0.034, r: 0.009, len: 0.15 };
    part("hull", (s) => {
      s.c(0.45).hull(S, { ...RED, stripe: 0.016 }).deck(S, "wood", 0.014, 1);
      s.deck(S, 0.8, 0.006, 0, 1);
      s.mir(() => s.hook(0.41, 0.09, 0.055));
      // Aufbau, offene Brücke mit Rudergänger
      s.c("mil").lid(0.02, 0.112, 0, 0.32, 0.075, 0.18, 0.012, [0.95, 0.9], 0.03);
      s.cabin(0.1, 0.185, 0, 0.12, 0.062, 0.145, 0.9, { top: [0.8, 0.92], lean: [-0.016, 0] });
      s.c(0.7).box(-0.04, 0.185, 0.07, 0.15, 0.045, 0.012).box(-0.04, 0.185, -0.07, 0.15, 0.045, 0.012)
        .box(-0.115, 0.185, 0, 0.012, 0.045, 0.15);
      s.bust(-0.04, 0.2, 0.02, 0.2, 0.62).c("mil").box(0.015, 0.186, 0.02, 0.03, 0.05, 0.05);
      // Mast
      s.c("gun").bar([-0.09, 0.19, 0], [-0.1, 0.44, 0], 0.009, 5).bar([-0.098, 0.37, -0.07], [-0.098, 0.37, 0.07], 0.006)
        .c("lamp").box(-0.098, 0.376, 0.066, 0.014, 0.014, 0.014);
      s.mir(() => {
        // Torpedorohre
        s.push().move(-0.2, 0.142, 0.112).turn("y", 0.12);
        s.lathe(0, 0, 0, ["mil", [-0.15, 0.024], [-0.13, 0.033], [0.12, 0.033], "brass", [0.12, 0.024], [0.15, 0.017]], 9, "x",
          { both: 1 });
        s.c("gun").box(-0.08, -0.036, 0, 0.02, 0.022, 0.05).box(0.07, -0.036, 0, 0.02, 0.022, 0.05).pop();
        s.eye(0.17, 0.262, 0.07, 0.02).ring(0.0, 0.15, 0.0885, 0.03);
        s.rail([[0.47, 0.184, 0.022], [0.38, 0.168, 0.07], [0.27, 0.151, 0.1], [0.17, 0.134, 0.127]], 0.042);
        s.lathe(-0.47, 0.05, 0.07, ["pit", [0, 0.015], "gun", [0, 0.02], [0.02, 0.02]], 6, "x", { both: 1 });
      });
      // Heck: Maschinenluken, Wasserbomben, Nebeltonne
      s.c("mil").lid(-0.26, 0.105, 0, 0.17, 0.03, 0.12, 0.008).grille(-0.26, 0.137, 0, 0.12, 0.09, 4);
      s.drum(-0.41, 0.13, 0.05, 0.026, 0.055).drum(-0.41, 0.13, -0.02, 0.026, 0.055).c(0.6).lid(-0.4, 0.103, -0.085, 0.07, 0.035, 0.05);
    });
    const muz = gun(part, [0.27, 0.156, 0], G);
    radar(part, -0.1, 0.45, 0, 0.13, 0.035);
    return { muz };
  };

  // Pionierschiff: breiter Arbeitsprahm mit gelbem Kran
  M.N = (part) => {
    const S = [[0.56, 0.13, 0.09, -0.03, 0.15], [0.47, 0.185, 0.155, -0.06, 0.135], [0.1, 0.205, 0.19, -0.07, 0.115],
      [-0.4, 0.205, 0.19, -0.07, 0.115], [-0.56, 0.175, 0.155, -0.05, 0.125]];
    part("hull", (s) => {
      s.c(0.45).hull(S, { ...RED, stripe: 0.016 }).deck(S, "mil", 0.022);
      s.c("wood").rep(5, (i) => s.dec(0.3, 0.1285, -0.12 + i * 0.06, 0.3, 0.05));
      // Deckshaus und Brücke am Heck
      s.c("white").lid(-0.36, 0.117, 0, 0.25, 0.09, 0.3, 0.01, [0.97, 0.96], 0.03).c(0.55)
        .lid(-0.36, 0.206, 0, 0.27, 0.016, 0.32, 0.006);
      s.c("pit").mir(() => s.rep(3,
        (i) => s.lathe(-0.44 + i * 0.075, 0.165, 0.146, ["mil", [0, 0.018], [0.006, 0.016], "glass"], 7, "z")));
      s.c("white").box(-0.35, 0.22, 0, 0.15, 0.025, 0.22);
      s.cabin(-0.35, 0.245, 0, 0.15, 0.062, 0.22, 0.95, { top: [0.88, 0.95], lean: [-0.01, 0] });
      s.stack(-0.46, 0.21, 0.06, 0.032, 0.14, 0.6);
      s.c("gun").bar([-0.4, 0.32, 0], [-0.41, 0.5, 0], 0.008, 5).bar([-0.408, 0.45, -0.06], [-0.408, 0.45, 0.06], 0.005)
        .c("lamp").box(-0.41, 0.5, 0, 0.018, 0.018, 0.018);
      // Pontons, Rohre, Fässer, Boje
      s.c(0.75).lid(0.37, 0.133, -0.125, 0.17, 0.05, 0.085, 0.01).lid(0.37, 0.133, 0.125, 0.17, 0.05, 0.085, 0.01).c(0.5)
        .lid(0.36, 0.184, 0.125, 0.15, 0.04, 0.08, 0.01);
      s.rep(3, (i) => s.lathe(0.05, 0.133, -0.155 + i * 0.034, ["deck", [0, 0.0155], [0.21, 0.0155], "pit"], 6, "x", { both: 1 }));
      s.lathe(0.09, 0.145, -0.138, ["deck", [0, 0.0], [0.0, 0.0155], [0.15, 0.0155], "pit"], 6, "x");
      for (const [x, z, k] of [[0.02, 0.15, "olive"], [0.075, 0.155, "#a14b34"], [0.05, 0.1, "olive"]]) s.drum(x, 0.148, z,
        0.024, 0.062, k, "y");
      s.lathe(-0.17, 0.118, 0.15,
        ["#b2492f", [0, 0.03], [0.02, 0.04], "white", [0.045, 0.03], [0.06, 0.012], "gun", [0.11, 0.008]], 9,
        "y").lathe(-0.17, 0.118, -0.15, ["sail", [0, 0.04], [0.022, 0.04], [0.022, 0.018], [0.004, 0.018]], 9, "y");
      // Bug: Winde, Poller, Reling
      s.lathe(0.5, 0.17, -0.05, ["steel", [0, 0.022], [0.1, 0.022]], 7, "z", { both: 1 }).c("gun")
        .box(0.5, 0.146, -0.06, 0.04, 0.04, 0.014).box(0.5, 0.146, 0.06, 0.04, 0.04, 0.014);
      s.mir(() => {
        s.rail([[0.2, 0.121, 0.192], [0.08, 0.118, 0.196], [-0.06, 0.118, 0.196], [-0.2, 0.118, 0.196]], 0.045);
        s.ring(-0.28, 0.165, 0.147, 0.026).c("rub").rep(3, (i) => s.lathe(0.32 - i * 0.28, 0.075, 0.197 - (i ? 0 : 0.012),
          [[0, 0.03], [0.02, 0.028], [0.02, 0.014], [0.006, 0.012]], 8, "z", { open: 1 }));
      });
    });
    part("crane", { at: [-0.08, 0.118, 0], mv: "sway", ax: [0, 1, 0], sp: 0.22 }, (s) => {
      s.lathe(0, 0, 0, ["gun", [0, 0.085], [0.03, 0.08]], 12, "y");
      s.c("haz").lid(-0.02, 0.03, 0, 0.17, 0.1, 0.13, 0.014).c("glass").box(0.045, 0.07, 0.035, 0.05, 0.05, 0.065).c("mil")
        .lid(-0.12, 0.035, 0, 0.06, 0.08, 0.14, 0.012);
      s.c("pit").dec(-0.03, 0.08, 0.0665, 0.07, 0.03, "z").c("haz");
      // Gitterausleger
      const P = (t, y, z) => [mix(0.05, 0.55, t), mix(0.1, 0.42, t) + y * mix(1, 0.45, t), z * mix(1, 0.35, t)];
      for (const [y, z] of [[0, -0.045], [0, 0.045], [0.055, 0]]) s.bar(P(0, y, z), P(1, y, z), 0.0095, 4);
      s.rep(5, (i) => {
        const a = i / 5,
          b = (i + 1) / 5;
        s.bar(P(a, 0, -0.045), P(b, 0.055, 0), 0.0058, 3).bar(P(a, 0, 0.045), P(b, 0.055, 0), 0.0058, 3)
          .bar(P(b, 0, -0.045), P(b, 0, 0.045), 0.0058, 3);
      });
      // Seile, Haken
      s.c("gun").bar([-0.06, 0.13, 0], [-0.08, 0.26, 0], 0.01).bar([-0.08, 0.255, 0], P(1, 0.055, 0), 0.0045, 3)
        .bar(P(1, 0, 0), [0.55, 0.23, 0], 0.0045, 3);
      s.lathe(0.55, 0.2, 0, ["haz", [0, 0.02], [0.03, 0.02]], 7, "y", { both: 1 }).c("gun").box(0.55, 0.17, 0, 0.01, 0.03, 0.022);
    });
    part("mg", { at: [0.5, 0.15, 0.11], mv: "aim" }, (s) => s.mg(0, 0, 0).c(0.4).box(0.045, 0.03, 0, 0.008, 0.06, 0.07));
    return { muz: [[2, 0.17, 0.054, 0]] };
  };

  // Landungsschiff: offener Laderaum mit Bugklappe, Brücke am Heck
  M.C = (part) => {
    const S = [[0.5, 0.16, 0.14, -0.03, 0.05], [0.36, 0.2, 0.18, -0.06, 0.05], [-0.36, 0.205, 0.19, -0.07, 0.05],
      [-0.56, 0.175, 0.155, -0.05, 0.05]];
    part("hull", (s) => {
      s.c(0.35).hull(S, { ...RED, stripe: 0.016 });
      // Boden des Laderaums mit Bohlen und weißer Stellfläche
      s.c("#4a4a44").dec(0.13, 0.053, 0, 0.72, 0.3).c("wood").rep(9, (i) => s.dec(-0.17 + i * 0.078, 0.055, 0, 0.064, 0.27));
      s.c("white").mir(() => s.dec(0.13, 0.058, 0.115, 0.5, 0.014).dec(-0.115, 0.058, 0.062, 0.014, 0.12)
        .dec(0.375, 0.058, 0.062, 0.014, 0.12));
      s.mir(() => {
        // Seitenwände mit Laufgang
        s.c(0.5).ext([[0.5, 0.135], [0.5, 0.165], [0.36, 0.207], [-0.36, 0.212], [-0.36, 0.145], [0.36, 0.145]], 0.045, 0.2);
        s.c(0.85).ext([[0.51, 0.128], [0.51, 0.172], [0.36, 0.216], [-0.3, 0.222], [-0.3, 0.138], [0.36, 0.138]], 0.198, 0.214,
          { bev: 0.005 });
        s.rail([[0.48, 0.212, 0.17], [0.36, 0.212, 0.207], [0.2, 0.212, 0.21], [0.04, 0.212, 0.212], [-0.12, 0.212, 0.214],
          [-0.26, 0.212, 0.215]], 0.045);
        s.c(0.2).rep(5, (i) => s.box(0.3 - i * 0.15, 0.06, 0.142, 0.016, 0.135, 0.012));
        s.c("pit").rep(2, (i) => s.dec(0.2 - i * 0.3, 0.13, 0.2145, 0.12, 0.03, "z"));
        s.ring(0.05, 0.15, 0.211, 0.032).c("rub").rep(3, (i) => s.lathe(0.32 - i * 0.26, 0.08, 0.205,
          [[0, 0.03], [0.02, 0.028], [0.02, 0.014], [0.006, 0.012]], 8, "z", { open: 1 }));
        s.eye(0.5, 0.235, 0.15, 0.02);
        s.boat(-0.16, 0.214, 0.18, 0.15);
        s.bar([0.5, 0.21, 0.13], [0.585, 0.17, 0.12], 0.007, 4);
      });
      // Bugklappe
      s.c("mil").side([[0.5, 0.035], [0.515, 0.03], [0.6, 0.185], [0.585, 0.195]], -0.128, 0.128);
      s.c("gun").rep(4,
        (i) => s.push().move(0.547, 0.115, 0).turn("z", 1.07).box(-0.075 + i * 0.05, -0.022, 0, 0.012, 0.012, 0.22).pop());
      s.c("white").slope([0.595, 0.18], [0.52, 0.045], -0.1, -0.06, -0.004).slope([0.595, 0.18], [0.52, 0.045], 0.06, 0.1, -0.004);
      // Brücke
      s.c(0.45).lid(-0.43, 0.05, 0, 0.24, 0.17, 0.36, 0.01, [0.98, 0.98], 0.04).c("white")
        .lid(-0.42, 0.219, 0, 0.17, 0.05, 0.24, 0.006);
      s.cabin(-0.41, 0.266, 0, 0.15, 0.062, 0.22, 0.95, { top: [0.86, 0.95], lean: [-0.01, 0] });
      s.stack(-0.5, 0.22, 0.09, 0.03, 0.12, 0.5).stack(-0.5, 0.22, -0.09, 0.03, 0.12, 0.5);
      s.c("gun").bar([-0.46, 0.33, 0], [-0.47, 0.5, 0], 0.009, 5).bar([-0.466, 0.44, -0.07], [-0.466, 0.44, 0.07], 0.006)
        .c("glass").mir(() => s.dec(-0.4, 0.15, 0.1815, 0.1, 0.025, "z"));
      s.c("pit").dec(-0.309, 0.12, 0, 0.1, 0.13, "x").c("gun").box(-0.3, 0.19, 0, 0.012, 0.014, 0.14);
    });
    radar(part, -0.47, 0.515, 0, 0.13, 0.035);
  };

  // U-Boot-Jäger: lang und schlank, Wasserbomben am Heck, Werfer vor der Brücke
  M.D = (part) => {
    const S = [[0.61, 0.01, 0.003, -0.04, 0.205], [0.48, 0.066, 0.03, -0.07, 0.18], [0.24, 0.118, 0.09, -0.085, 0.145],
      [-0.18, 0.13, 0.118, -0.085, 0.12], [-0.48, 0.118, 0.1, -0.07, 0.115], [-0.61, 0.095, 0.075, -0.045, 0.118]],
      G = { l: 0.12, w: 0.105, h: 0.06, n: 1, d: 0, r: 0.012, len: 0.17 };
    part("hull", (s) => {
      s.c(0.5).hull(S, { ...RED, stripe: 0.016 }).deck(S, "deck", 0.012, 1).deck(S, 0.85, 0.005, 0, 1);
      s.mir(() => s.hook(0.5, 0.1, 0.046));
      // Brücke, Mast, Schornstein
      s.c("mil").lid(0.05, 0.13, 0, 0.3, 0.075, 0.17, 0.008, [0.98, 0.96], 0.03).c(0.6)
        .lid(0.1, 0.204, 0, 0.19, 0.045, 0.15, 0.006, [0.96, 0.96], 0.02);
      s.cabin(0.115, 0.248, 0, 0.12, 0.05, 0.13, 0.95, { top: [0.88, 0.95], lean: [-0.008, 0] });
      s.stack(-0.04, 0.2, 0, 0.042, 0.16, 0.8);
      s.c("gun").bar([0.055, 0.26, 0.035], [0.035, 0.5, 0], 0.007, 4).bar([0.055, 0.26, -0.035], [0.035, 0.5, 0], 0.007, 4)
        .bar([0.0, 0.26, 0], [0.035, 0.5, 0], 0.007, 4).bar([0.036, 0.42, -0.08], [0.036, 0.42, 0.08], 0.006);
      // Werfer: Gestell mit zwölf Ladungen
      s.c("gun").lid(0.27, 0.15, 0, 0.1, 0.03, 0.11, 0.006);
      for (let i = 0; i < 9; i++) s.lathe(0.242 + (i % 3) * 0.029, 0.178, -0.034 + ((i / 3) | 0) * 0.034,
        ["olive", [0, 0.0105], [0.035, 0.0105], "haz", [0.05, 0.004]], 5, "y");
      // Mittschiffs: Boote, Kran
      s.c("mil").lid(-0.2, 0.121, 0, 0.18, 0.045, 0.13, 0.008).c(0.7).lid(-0.2, 0.165, 0, 0.13, 0.014, 0.1, 0.005);
      s.mir(() => {
        s.boat(-0.14, 0.123, 0.1, 0.15);
        // Ablaufgestelle voller Wasserbomben
        s.rep(4, (i) => s.drum(-0.4 - i * 0.052, 0.15, 0.052, 0.026, 0.058, i % 2 ? "steel" : "gun"));
        s.c("haz").box(-0.48, 0.12, 0.085, 0.24, 0.012, 0.008).box(-0.48, 0.12, 0.019, 0.24, 0.012, 0.008);
        // Seitenwerfer
        s.lathe(-0.33, 0.128, 0.09, ["gun", [0, 0.012], [0.04, 0.012]], 5, "y").drum(-0.33, 0.178, 0.094, 0.021, 0.05, "olive");
        s.rail([[0.57, 0.198, 0.018], [0.48, 0.182, 0.058], [0.36, 0.164, 0.084], [0.24, 0.147, 0.108]], 0.042);
        s.rail([[-0.3, 0.12, 0.118], [-0.42, 0.119, 0.114], [-0.53, 0.119, 0.1], [-0.6, 0.12, 0.088]], 0.036);
        s.eye(0.17, 0.315, 0.05, 0.018).c("pit").rep(4, (i) => s.dec(-0.06 + i * 0.05, 0.17, 0.0845, 0.02, 0.02, "z"));
      });
    });
    const muz = gun(part, [0.4, 0.172, 0], G);
    radar(part, 0.035, 0.51, 0, 0.14, 0.04);
    return { muz: [...muz, [0, 0.27, 0.24, 0]] };
  };

  // Jagd-U-Boot: flach im Wasser, Turm mit Sehrohren, Netzabweiser
  M.Q = (part) => {
    part("hull", (s) => {
      s.tub(
        [
          [0.6, 0.0, 0.012, 0.012], [0.56, -0.005, 0.045, 0.036], [0.44, -0.012, 0.068, 0.064], [0.2, -0.02, 0.082, 0.088],
          [-0.2, -0.02, 0.082, 0.088], [-0.44, -0.012, 0.056, 0.058], [-0.58, -0.005, 0.018, 0.018],
        ],
        { n: 16, paint: (i, a) => (sin(a) < -0.1 ? "#7d3a2c" : "#4d565c") },
      );
      // Oberdeck mit Flutschlitzen
      s.c(0.7).ext([[0.585, 0.008], [0.42, 0.042], [0.2, 0.052], [-0.25, 0.05], [-0.5, 0.018], [-0.5, -0.018], [-0.25, -0.05],
        [0.2, -0.052], [0.42, -0.042], [0.585, -0.008]], 0.045, 0.08, { top: [0.98, 0.86], bev: 0.006 });
      s.c("wood").rep(4, (i) => s.dec(0.47 - i * 0.075, 0.0815, 0, 0.06, 0.05))
        .rep(4, (i) => s.dec(-0.13 - i * 0.075, 0.0815, 0, 0.06, 0.06));
      s.mir(() => {
        s.c("pit").rep(7, (i) => s.plate([[0.33 - i * 0.085, 0.058, 0.0535], [0.28 - i * 0.085, 0.058, 0.0535],
          [0.28 - i * 0.085, 0.068, 0.0525], [0.33 - i * 0.085, 0.068, 0.0525]], DIR.z));
        // Tiefenruder, Torpedoklappen
        s.wing([0.47, 0.37, 0.012, 0.06, 0.008], [0.43, 0.37, 0.012, 0.15, 0.005], 0.6)
          .wing([-0.45, -0.54, 0, 0.03, 0.008], [-0.5, -0.55, 0, 0.13, 0.005], 0.6);
        s.c("pit").plate(ring("x", 0.575, 0.012, 0.018, 0.012, 0, 6), [1, 0, 0.6]);
      });
      // Turm
      s.c(0.5).ext([[0.22, 0], [0.18, 0.035], [0.08, 0.048], [-0.02, 0.04], [-0.08, 0], [-0.02, -0.04], [0.08, -0.048],
        [0.18, -0.035]], 0.075, 0.2, { top: [0.9, 0.88], round: 1 });
      s.c(0.95).ext([[0.215, 0], [0.175, 0.038], [0.08, 0.05], [-0.03, 0.042], [-0.09, 0], [-0.03, -0.042], [0.08, -0.05],
        [0.175, -0.038]], 0.198, 0.216, { bev: 0.006 });
      s.c("pit").dec(0.12, 0.2175, 0, 0.09, 0.05).c("glass")
        .rep(3, (i) => s.box(0.185 - abs(i - 1) * 0.012, 0.165, (i - 1) * 0.026, 0.014, 0.018, 0.02));
      s.bust(0.12, 0.2, 0.004, "sail", 0.62).c("white")
        .mir(() => s.plate([[0.13, 0.12, 0.0475], [0.03, 0.12, 0.0475], [0.03, 0.145, 0.0465], [0.13, 0.145, 0.0465]], DIR.z));
      // Sehrohre, Schnorchel, Funkmast
      s.lathe(0.055, 0.21, 0.008, ["mil", [0, 0.014], [0.05, 0.013], "steel", [0.05, 0.008], [0.2, 0.007]], 7, "y").c("gun")
        .box(0.06, 0.405, 0.008, 0.022, 0.02, 0.018).c("glass").dec(0.0715, 0.415, 0.008, 0.012, 0.012, "x");
      s.lathe(0.015, 0.21, -0.008, ["mil", [0, 0.013], [0.04, 0.012], "steel", [0.04, 0.007], [0.145, 0.006]], 7, "y")
        .lathe(-0.035, 0.205, 0, ["mil", [0, 0.016], [0.1, 0.015], "pit", [0.125, 0.018]], 7, "y");
      s.c("gun").bar([0.17, 0.215, 0], [0.56, 0.085, 0], 0.0035, 3).bar([-0.05, 0.215, 0], [-0.48, 0.085, 0], 0.0035, 3);
      // Netzsäge am Bug, Seitenruder
      s.rep(4, (i) => s.c("steel")
        .tri([0.585 - i * 0.035, 0.078, 0.004], [0.555 - i * 0.035, 0.08, 0.004], [0.575 - i * 0.035, 0.108, 0], DIR.z)
        .tri([0.585 - i * 0.035, 0.078, -0.004], [0.555 - i * 0.035, 0.08, -0.004], [0.575 - i * 0.035, 0.108, 0], [0, 0, -1]));
      s.wing([-0.5, -0.585, 0.0, 0, 0.012], [-0.535, -0.6, 0.12, 0, 0.007], 0.75, { fin: 1 })
        .wing([-0.5, -0.58, 0.0, 0, 0.012], [-0.53, -0.59, -0.09, 0, 0.007], "#7d3a2c", { fin: 1 });
    });
    part("screw", { at: [-0.6, -0.005, 0], mv: "spin", ax: [1, 0, 0], sp: 9 }, (s) => {
      s.rep(5, (i) => s.push().turn("x", (i / 5) * TAU).turn("y", 0.5).c("brass")
        .box(0, 0.008, 0, 0.005, 0.05, 0.026, { top: [1, 0.7] })
        .pop()).lathe(0, 0, 0, ["brass", [-0.03, 0], [0, 0.013], [0.02, 0.014]], 6);
    });
    return { muz: [[0, 0.6, 0.01, 0.018], [0, 0.6, 0.01, -0.018]] };
  };

  // Schlachtschiff: drei schwere Drillingstürme als Treppe vor dem Turmmast, alle mit freiem Schussfeld nach vorn
  M.Y = (part) => {
    const S = [
        [1.45, 0.012, 0.004, -0.07, 0.285], [1.25, 0.1, 0.045, -0.11, 0.255], [0.9, 0.2, 0.15, -0.13, 0.222],
        [0.4, 0.262, 0.235, -0.135, 0.2],
        [-0.4, 0.27, 0.25, -0.135, 0.19], [-1.02, 0.25, 0.22, -0.125, 0.19], [-1.3, 0.2, 0.16, -0.09, 0.195],
        [-1.44, 0.15, 0.1, -0.05, 0.2],
      ],
      G = { l: 0.36, w: 0.34, h: 0.115, n: 3, d: 0.085, r: 0.022, len: 0.36, m: 6 };
    part("hull", (s) => {
      s.c(0.4).hull(S, { ...RED, stripe: 0.022 }).deck(S, "wood", 0.02, 1, 5).deck(S, 0.8, 0.012, 0, 1).deck(S, 0.8, 0.02, 5);
      // Panzergürtel
      const X = [[1.1, 0.114], [0.85, 0.181], [0.4, 0.256], [-0.4, 0.267], [-1.0, 0.243], [-1.2, 0.2]],
        plan = ([x, z]) => [[x, 0.115, z + 0.006], [x, 0.105, z + 0.012], [x, 0.055, z + 0.004], [x, 0.045, z - 0.012]];
      s.c(0.05).mir(() => s.loft(X.map(plan), { open: 1, cap: false, flat: 1, mid: X.map(([x]) => [x, 0.08, 0]) }));
      // Zitadelle in zwei Stufen, Barbette vorn
      s.lathe(0.9, 0.2, 0, ["mil", [0, 0.155], [0.024, 0.155]], 14, "y");
      s.c("mil").ext(sym([[0.65, 0.08], [0.55, 0.17], [-0.92, 0.18], [-1.0, 0.12]]), 0.185, 0.315, { bev: 0.012 });
      s.c(0.6).ext(sym([[0.18, 0.08], [0.08, 0.165], [-0.6, 0.15], [-0.7, 0.1]]), 0.312, 0.435, { bev: 0.012 });
      // Turmmast: Stufen mit überstehenden Plattformen
      const tier = (y, h, l, w, v, p) => {
        s.c(v).ext(sym([[l / 2 - 0.42, w * 0.3], [l * 0.3 - 0.42, w / 2], [-l * 0.4 - 0.42, w / 2],
          [-l / 2 - 0.42, w * 0.3]]), y, y + h, { top: 0.95 });
        s.c(p).ext(sym([[l * 0.62 - 0.42, w * 0.32], [l * 0.36 - 0.42, w * 0.62], [-l * 0.45 - 0.42, w * 0.6],
          [-l * 0.58 - 0.42, w * 0.3]]), y + h, y + h + 0.014);
      };
      tier(0.432, 0.12, 0.3, 0.25, "mil", 0.9);
      tier(0.56, 0.1, 0.23, 0.19, 0.4, "mil");
      s.c("glass").box(-0.41, 0.62, 0, 0.225, 0.024, 0.185);
      s.cabin(-0.41, 0.672, 0, 0.18, 0.055, 0.17, 0.95, { top: [0.95, 0.98], n: 1 });
      s.lathe(-0.43, 0.745, 0, ["mil", [0, 0.06], [0.05, 0.055]], 9, "y")
        .lathe(-0.43, 0.815, 0, ["mil", [-0.15, 0.022], [0.15, 0.022]], 7, "z", { both: 1 });
      s.c("gun").bar([-0.46, 0.79, 0], [-0.48, 1.02, 0], 0.009).bar([-0.475, 0.94, -0.11], [-0.475, 0.94, 0.11], 0.006)
        .bar([-0.52, 0.55, 0.07], [-0.49, 0.93, 0], 0.006).bar([-0.52, 0.55, -0.07], [-0.49, 0.93, 0], 0.006);
      // Schornsteine
      s.stack(-0.62, 0.43, 0, 0.07, 0.25, 0.85, "mil", 8).stack(-0.83, 0.31, 0, 0.07, 0.29, 0.85, "mil", 8);
      s.mir(() => {
        // Mittelartillerie auf Schwalbennestern
        for (const x of [0.2, -0.28]) {
          s.lathe(x, 0.16, 0.225, ["mil", [0, 0.03], [0.034, 0.062]], 8, "y");
          s.at([x, 0.194, 0.225], () => s.c(0.7).lid(0, 0, 0, 0.09, 0.05, 0.08, 0.008, [0.85, 0.85]).c("gun")
            .bar([0.03, 0.026, 0.018], [0.14, 0.04, 0.018], 0.0075)
            .bar([0.03, 0.026, -0.018], [0.14, 0.04, -0.018], 0.0075), 0.7);
        }
        s.boat(-0.72, 0.192, 0.222, 0.19);
        s.rail([[1.38, 0.277, 0.035], [1.25, 0.257, 0.09], [1.08, 0.24, 0.142], [0.9, 0.224, 0.19]], 0.045, "steel", [1])
          .rail([[-1.0, 0.193, 0.24], [-1.16, 0.195, 0.215], [-1.3, 0.198, 0.188], [-1.42, 0.202, 0.14]], 0.045, "steel", [1]);
        s.hook(1.24, 0.17, 0.079).c("gun").box(1.12, 0.245, 0.04, 0.03, 0.03, 0.03);
        s.c("pit").rep(5, (i) => s.dec(0.35 - i * 0.13, 0.25, 0.1762, 0.028, 0.028, "z"));
      });
      s.c("white").dec(1.13, 0.2525, 0, 0.045, 0.2).dec(-1.1, 0.199, 0, 0.045, 0.43);
      // Achterdeck: Kran, Luke, Flakstand
      s.lathe(-1.22, 0.195, 0, ["mil", [0, 0.07], [0.03, 0.07], [0.03, 0.058], "pit", [0.008, 0.058]], 8, "y").c("gun")
        .bar([-1.2, 0.225, 0.016], [-1.1, 0.29, 0.016], 0.007).bar([-1.2, 0.225, -0.016], [-1.1, 0.29, -0.016], 0.007);
      s.c("gun").bar([-1.41, 0.2, 0], [-1.46, 0.38, 0], 0.006);
    });
    // Der mittlere Turm zuerst: um ihn dreht der Renderer die Mündungen
    const muz = gun(part, [0.42, 0.317, 0], G);
    gun(part, [0.9, 0.226, 0], G);
    gun(part, [-0.05, 0.437, 0], G);
    radar(part, -0.478, 1.035, 0, 0.17, 0.05);
    return { muz };
  };

  // Flugzeugträger: breites Flugdeck mit schrägem Landestreifen, Insel rechts, geparkte Maschinen
  M.V = (part) => {
    const S = [[1.38, 0.02, 0.006, -0.08, 0.265], [1.15, 0.14, 0.07, -0.11, 0.265], [0.75, 0.22, 0.17, -0.13, 0.265],
      [0, 0.25, 0.23, -0.135, 0.265], [-0.9, 0.25, 0.23, -0.13, 0.265], [-1.38, 0.2, 0.15, -0.07, 0.265]],
      D = [[1.44, -0.12], [1.44, 0.16], [1.05, 0.29], [0.7, 0.32], [-1.15, 0.32], [-1.44, 0.24], [-1.44, -0.22], [-1.2, -0.3],
        [-0.35, -0.37], [0.35, -0.37], [0.85, -0.22]],
      y = 0.315;
    part("hull", (s) => {
      s.c(0.45).hull(S, { ...RED, stripe: 0.022 });
      s.c("mil").ext(D.map(([x, z]) => [x * 0.95, z * 0.9]), 0.235, 0.268, { bev: 0 });
      s.c(0.75).ext(D, 0.268, 0.308, { bev: 0.01 }).c(0.3).ext(D.map(([x, z]) => [x * 0.985, z * 0.95]), 0.306, 0.312);
      // Streifen von a nach b, Breite w
      const line = ([a, b], [c, d], w, k = "white") => {
        const l = hypot(c - a, d - b),
          u = (-(d - b) / l) * w * 0.5,
          v = ((c - a) / l) * w * 0.5;
        s.c(k).plate([[a + u, y, b + v], [c + u, y, d + v], [c - u, y, d - v], [a - u, y, b - v]], DIR.y);
      };
      s.c("#4b5256").plate([[-1.415, -0.2], [-1.17, -0.283], [-0.35, -0.349], [0.33, -0.349], [0.66, -0.258], [0.66, -0.094],
        [-1.415, 0.115]].map(([x, z]) => [x, 0.3135, z]), DIR.y);
      line([-1.4, -0.17], [0.42, -0.335], 0.016);
      line([-1.4, 0.1], [0.62, -0.09], 0.016);
      for (let i = 0; i < 6; i++) line([-1.3 + i * 0.32, -0.045 - i * 0.03], [-1.14 + i * 0.32, -0.06 - i * 0.03], 0.014);
      line([-1.38, -0.16], [-1.38, 0.1], 0.05);
      // Katapulte, Aufzüge
      for (const z of [-0.05, 0.1]) {
        line([0.72, z * 1.5], [1.38, z], 0.02, "pit");
        line([0.68, z * 1.5 - 0.05], [0.68, z * 1.5 + 0.05], 0.03, "haz");
      }
      const lift = (x, z, w, d) => {
        s.c("haz").dec(x, y - 0.001, z, w + 0.03, d + 0.03).c(0.4).dec(x, y + 0.001, z, w, d);
      };
      lift(0.42, 0.2, 0.26, 0.18);
      lift(-0.78, 0.2, 0.26, 0.18);
      // Insel
      s.c("mil").ext(sym([[0.22, 0.03], [0.14, 0.06], [-0.24, 0.06], [-0.3, 0.03]]).map(([a, b]) => [a - 0.12, b + 0.255]),
        0.31, 0.45, { bev: 0.008 });
      s.c(0.85).lid(-0.07, 0.447, 0.255, 0.26, 0.07, 0.135, 0.008).c("glass")
        .box(-0.07, 0.468, 0.255, 0.266, 0.024, 0.14, { bev: 0.003 });
      s.cabin(-0.03, 0.515, 0.255, 0.13, 0.05, 0.11, 0.95, { top: [0.95, 0.95], n: 1 });
      s.stack(-0.29, 0.44, 0.255, 0.055, 0.19, 0.85, "mil", 9);
      s.c("gun").bar([-0.12, 0.51, 0.255], [-0.13, 0.82, 0.255], 0.011, 5).bar([-0.127, 0.7, 0.16], [-0.127, 0.7, 0.35], 0.006)
        .c("lamp").box(-0.127, 0.706, 0.345, 0.012, 0.012, 0.012).box(-0.127, 0.706, 0.165, 0.012, 0.012, 0.012);
      s.c("pit").rep(4, (i) => s.dec(0.02 - i * 0.075, 0.385, 0.3165, 0.026, 0.026, "z"));
      // Geparkte Maschinen
      const jet = (x, z, a, v) =>
        s.at([x, y, z], () => {
          s.c("#c3c7c2").box(0, 0.014, 0, 0.2, 0.034, 0.034, { top: [0.72, 0.6], lean: [-0.012, 0] })
            .ext([[0.03, 0], [-0.05, 0.085], [-0.085, 0.085], [-0.06, 0], [-0.085, -0.085], [-0.05, -0.085]], 0.022, 0.032);
          s.c(v).side([[-0.045, 0.045], [-0.08, 0.095], [-0.1, 0.095], [-0.095, 0.04]], -0.005, 0.005).c("glass")
            .box(0.045, 0.044, 0, 0.045, 0.012, 0.018, { top: [0.5, 0.6] });
        }, a);
      jet(1.06, 0.1, -0.03, 0.9);
      for (const x of [0.62, -0.42, -0.55]) jet(x, 0.2, -1.05, 0.9);
      for (const x of [-0.98, -1.12]) jet(x, 0.21, -1.05, 0.9);
      // Hubschrauber
      s.at(
        [0.2, y, 0.2],
        () => {
          s.c("haz").tub([[0.07, 0.035, 0.012, 0.012], [0.03, 0.036, 0.028, 0.026], [-0.03, 0.04, 0.026, 0.024],
            [-0.11, 0.05, 0.007, 0.006]], { n: 6 });
          s.c("gun").box(0, 0, 0, 0.08, 0.012, 0.05).box(-0.1, 0.05, 0, 0.022, 0.03, 0.005).box(0, 0.06, 0, 0.01, 0.02, 0.01);
        },
        -0.4,
      );
      // Galerien und Flakstände unter der Deckkante
      for (const [x, z, a] of [[0.98, -0.2, -0.9], [-1.25, -0.31, -2.2], [-1.25, 0.32, 2.2], [0.62, 0.34, 0.9]])
        s.at([x, 0.2, z], () => s.lathe(0, 0, 0,
          ["mil", [-0.03, 0.03], [0, 0.07], [0.035, 0.07], [0.035, 0.058], "pit", [0.01, 0.058]], 8,
          "y").c("gun").box(0, 0.01, 0, 0.05, 0.04, 0.04).bar([0, 0.045, 0.014], [0.11, 0.09, 0.014],
          0.007).bar([0, 0.045, -0.014], [0.11, 0.09, -0.014], 0.007), a);
      s.mir((_, k) => {
        s.boat(k > 0 ? -0.5 : 0.1, 0.13, 0.275, 0.17).boat(k > 0 ? -0.72 : -0.12, 0.13, 0.275, 0.17).hook(1.17, 0.15, 0.106);
        s.c("pit").rep(5, (i) => s.dec(0.45 - i * 0.06 - (k > 0 ? 0 : 0.6), 0.19, 0.2505, 0.03, 0.03, "z"));
      });
    });
    part("launcher", { at: [0.9, 0.315, 0.235], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["gun", [0, 0.05], [0.03, 0.04]], 9, "y").turn("z", 0.45).c(0.9)
        .box(0, 0.03, 0, 0.14, 0.07, 0.11, { bev: 0.008 });
      s.c("pit").rep(6, (i) => s.dec(0.0705, 0.048 + (i % 2) * 0.032, ((i >> 1) - 1) * 0.032, 0.022, 0.022, "x"));
    });
    radar(part, -0.13, 0.835, 0.255, 0.2, 0.055);
    part("rotor", { at: [0.2, 0.398, 0.2], mv: "spin", sp: 5 }, (s) => {
      s.c("#4a4d50").box(0, 0, 0, 0.24, 0.005, 0.016).box(0, 0, 0, 0.016, 0.005, 0.24);
    });
    return { muz: [[1, 0.1, 0.12, 0]] };
  };

  // ---------- Stellung, Brücke, Landschiff ----------
  // Bunker: Achteck aus Beton mit umlaufender Scharte, Panzerkuppel, Sandsäcken und Tarnnetz
  M.u = (part) => {
    part("hull", (s) => {
      const oct = (r) => ring("y", 0, 0, 0, r, 0, 8, 0.5).map(([x, , z]) => [x, z]),
        P = (r, a, y) => [cos(a) * r, y, sin(a) * r];
      s.c("mud").ext(oct(0.43), 0, 0.04, { top: 0.94 }).c("stone").ext(oct(0.385), 0.03, 0.135, { top: 0.96, bev: 0.008 });
      s.c("pit").ext(oct(0.29), 0.13, 0.225).c("stone");
      for (let i = 0; i < 8; i++) {
        const a = (i * PI) / 4;
        s.at(P(0.345, a + PI / 8, 0.13), () => s.box(0, 0, 0, 0.06, 0.095, 0.055), a + PI / 8);
        if (abs(i - 4) < 3) s.at(P(0.31, a, 0.13), () => s.box(0, 0, 0, 0.05, 0.095, 0.27), a);
      }
      // Decke mit weißer Kante, Dach in Spielerfarbe
      s.ext(oct(0.43), 0.222, 0.305, { top: 0.92, bev: 0.022 });
      s.c("white").ext(oct(0.355), 0.3, 0.311).c(0.6).ext(oct(0.335), 0.305, 0.318, { bev: 0.004 });
      s.c(0.25).ext(oct(0.21), 0.317, 0.326);
      // MG in der Scharte
      for (const a of [-0.55, 0.55]) s.at(P(0.3, a, 0.178),
        () => s.lathe(0, 0, 0, ["gun", [0, 0.018], [0.1, 0.017], "steel", [0.1, 0.009], [0.17, 0.009], "pit"], 6), a);
      // Sandsäcke
      for (const [n, r, y] of [[11, 0.465, 0], [10, 0.46, 0.046]])
        s.rep(n, (i, t) => {
          const a = (t - 0.5) * (y ? 2.05 : 2.3);
          s.at([0.03 + cos(a) * r, y + 0.024, sin(a) * r],
            () => s.c((i * 7) % 3 ? "sail" : "#8f8363").ball(0, 0, 0, 0.031, 6, { sz: 1.95, sy: 0.9 }), a);
        });
      // Tür, Lüfter, Sehrohr, Mast
      s.c("stone").box(-0.4, 0, 0, 0.1, 0.18, 0.24, { bev: 0.01 }).c("pit").dec(-0.4505, 0.075, 0, 0.13, 0.15, "-x").c("gun")
        .box(-0.458, 0.004, 0.012, 0.012, 0.135, 0.1);
      s.lathe(-0.24, 0.31, -0.13, ["mil", [0, 0.026], [0.05, 0.024], [0.055, 0.044], [0.075, 0.03]], 8, "y")
        .lathe(-0.26, 0.31, 0.04, ["mil", [0, 0.026], [0.05, 0.024], [0.055, 0.044], [0.075, 0.03]], 8, "y");
      s.lathe(0.12, 0.31, 0.2, ["gun", [0, 0.018], [0.09, 0.016]], 6, "y").c("gun").box(0.125, 0.395, 0.2, 0.04, 0.032, 0.034)
        .c("glass").dec(0.146, 0.411, 0.2, 0.024, 0.018, "x");
      s.bar([-0.2, 0.31, 0.22], [-0.2, 0.7, 0.22], 0.008, 5);
      // Munition an der rechten Seite
      s.c("olive").lid(-0.33, 0, 0.35, 0.13, 0.07, 0.09).lid(-0.32, 0.07, 0.345, 0.11, 0.05, 0.075)
        .lathe(-0.2, 0, 0.42, ["brass", [0, 0.022], [0.07, 0.022], "olive", [0.075, 0.019], [0.115, 0]], 7, "y");
      // Tarnnetz links auf Stangen
      const R = (u, v) => P([0.368, 0.43, 0.465, 0.48, 0.49][v * 4], mix(-1.0, -2.75, u), [0.324, 0.32, 0.24, 0.15, 0.06][v * 4]);
      s.camo(R, 7, 4).c("wood");
      for (const u of [0.02, 0.5, 0.97]) s.bar(R(u, 1).map((v, i) => (i == 1 ? 0 : v)), R(u, 0.75), 0.008);
    });
    part("turret", { at: [0, 0.322, 0], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["gun", [0, 0.165], [0.022, 0.16], 0.95, [0.024, 0.145], [0.07, 0.13], [0.105, 0.085], [0.118, 0]], 14, "y");
      s.c("mil").box(0.105, 0.018, 0, 0.09, 0.075, 0.12, { bev: 0.014 }).c("pit")
        .mir(() => s.dec(0.03, 0.055, 0.1405, 0.05, 0.014, "z"));
      s.hatch(-0.05, 0.1, 0.035, 0.042, 0.5);
    });
    part("gun", { at: [0.15, 0.054, 0], par: 1, mv: "recoil" },
      barrel(["mil", [0, 0.04], [0.06, 0.034], "gun", [0.07, 0.026], [0.27, 0.024], [0.27, 0.036], [0.32, 0.036], "pit"], 9));
    pennant(part, -0.2, 0.695, 0.22);
    return { muz: [[2, 0.32, 0, 0], [0, 0.39, 0.178, 0.24], [0, 0.39, 0.178, -0.24]] };
  };

  // Ausgelegte mobile Brücke: Bohlenbahn auf vier Pontons, y = 0 ist die Wasserlinie, die Fahrbahn liegt bei 0.15
  M.B2 = (part) => {
    part("hull", (s) => {
      const boat = (k) => [[0.1, -0.42], [0.1, 0.42], [0.045, 0.62], [-0.045, 0.62], [-0.1, 0.42], [-0.1, -0.42],
        [-0.045, -0.62], [0.045, -0.62]].map(([x, z]) => [x * k, z * (0.9 + k / 10)]);
      s.rep(4, (i) =>
        s.at([-0.66 + i * 0.44, 0, 0], () => {
          s.c(RED.paint).ext(boat(0.85), -0.08, 0.012).c(0.55).ext(boat(1), 0.012, 0.092, { bev: 0.012 });
          s.mir(() => {
            s.c("white").dec(0, 0.0935, 0.535, 0.1, 0.022).c("gun").box(0, 0.09, 0.585, 0.045, 0.02, 0.014);
            s.lathe(0, 0.045, 0.6, ["rub", [0, 0.032], [0.022, 0.03], [0.022, 0.015]], 8, "z", { open: 1 });
          });
        }),
      );
      // Träger mit Streben
      s.mir(() => {
        s.c(0.85).box(0, 0.2, 0.475, 1.74, 0.022, 0.032).c(0.4).box(0, 0.09, 0.475, 1.74, 0.036, 0.03);
        s.c("mil").rep(9, (i) => {
          const x = -0.84 + i * 0.21;
          s.bar([x, 0.12, 0.475], [x, 0.205, 0.475], 0.009);
          if (i < 8) s.bar(i % 2 ? [x, 0.12, 0.475] : [x, 0.205, 0.475],
            i % 2 ? [x + 0.21, 0.205, 0.475] : [x + 0.21, 0.12, 0.475], 0.007);
        });
        // Laternen an den Enden
        for (const x of [-0.845, 0.845]) s.c("gun").box(x, 0.22, 0.475, 0.022, 0.09, 0.022).c("lamp")
          .box(x, 0.31, 0.475, 0.03, 0.034, 0.03).c("gun").box(x, 0.344, 0.475, 0.038, 0.01, 0.038);
      });
      // Bohlen, Warnstreifen an den Enden
      s.jitter(0.12).c("wood").rep(19, (i) => s.box(-0.783 + i * 0.087, 0.12, 0, 0.078, 0.03, 0.9)).jitter(0);
      for (const x of [-0.85, 0.85]) {
        s.c("haz").box(x, 0.118, 0, 0.05, 0.033, 0.9).c("pit");
        s.rep(6, (i) => s.plate([[-0.025, -0.4], [0.025, -0.36], [0.025, -0.29],
          [-0.025, -0.33]].map(([a, b]) => [x + a, 0.1525, b + i * 0.138]), DIR.y));
      }
      s.c("steel").mir(() => s.box(0, 0.146, 0.27, 1.64, 0.008, 0.035));
    });
  };

  // Behemoth: Landschiff auf vier Laufwerken, zwei Felder lang
  M.b = (part) => {
    const G = { l: 0.52, w: 0.5, h: 0.17, n: 2, d: 0.17, r: 0.036, len: 0.46 };
    part("hull", (s) => {
      const T = { h: 0.34, z: 0.355, w: 0.2, n: 12, k: 3, r: 0.105, R: 0.11, a: 0.08, b: 0.1, v: "mud", m: 8 };
      s.mir(() => {
        for (const [x0, x1] of [[0.12, 1.36], [-1.36, -0.12]]) {
          s.track({ ...T, x0, x1 });
          // Panzerschürzen und Kettenabdeckung
          s.c("mil").side([[x1 + 0.03, 0.3], [x1 - 0.06, 0.37], [x0 + 0.06, 0.37], [x0 - 0.03, 0.3], [x0 + 0.02, 0.29],
            [x0 + 0.07, 0.348], [x1 - 0.07, 0.348], [x1 - 0.02, 0.29]], 0.25, 0.468);
          s.c(0.55).box(mix(x0, x1, 0.5), 0.2, 0.463, 0.62, 0.15, 0.022, { lean: [0, -0.008] });
        }
        s.c("mil").box(0, 0.16, 0.35, 0.16, 0.2, 0.18);
      });
      // Rumpf: Rammbug, Deck
      s.c(0.3).side([[1.42, 0.3], [1.28, 0.46], [-1.28, 0.46], [-1.42, 0.34], [-1.36, 0.14], [1.3, 0.12]], -0.27, 0.27, { bev: 0.02 });
      s.c("gun").side([[1.45, 0.1], [1.41, 0.32], [1.36, 0.34], [1.33, 0.08]], -0.34, 0.34, { bev: 0.012 });
      s.c("haz").rep(5, (i) => s.plate([[1.4395, 0.16, -0.3 + i * 0.13], [1.4395, 0.16, -0.24 + i * 0.13],
        [1.4195, 0.28, -0.2 + i * 0.13], [1.4195, 0.28, -0.26 + i * 0.13]], [1, 0.2, 0]));
      s.c(0.5).ext(sym([[1.1, 0.3], [1.0, 0.4], [-1.18, 0.42], [-1.28, 0.32]]), 0.455, 0.5, { bev: 0.012 }).c("mil")
        .dec(0.62, 0.5015, 0, 0.72, 0.62);
      // Brückenaufbau in Stufen
      s.c("mil").ext(sym([[0.26, 0.16], [0.16, 0.27], [-0.86, 0.27], [-0.94, 0.18]]), 0.495, 0.62, { bev: 0.014 });
      s.c(0.45).ext(sym([[0.16, 0.12], [0.08, 0.2], [-0.32, 0.2], [-0.38, 0.14]]), 0.615, 0.74, { bev: 0.012 });
      s.c(0.9).ext(sym([[0.22, 0.14], [0.12, 0.25], [-0.34, 0.25], [-0.4, 0.16]]), 0.738, 0.754);
      s.cabin(-0.08, 0.752, 0, 0.3, 0.085, 0.34, 0.95, { top: [0.9, 0.94], lean: [-0.01, 0] });
      s.c("gun").bar([-0.16, 0.85, 0.05], [-0.18, 1.12, 0.05], 0.01).bar([-0.176, 1.02, -0.06], [-0.176, 1.02, 0.16], 0.007)
        .lathe(-0.08, 0.86, -0.08, ["mil", [0, 0.04], [0.04, 0.035]], 8, "y")
        .lathe(-0.08, 0.92, -0.08, ["mil", [-0.11, 0.018], [0.11, 0.018]], 6, "z", { both: 1 });
      // Schornsteine, Lüfter
      for (const x of [-0.56, -0.76]) s.stack(x, 0.61, 0, 0.075, 0.3, 0.8, "mil", 7);
      s.mir(() => {
        // Kasemattgeschütze
        for (const x of [0.02, -0.52]) {
          s.c(0.7).ext([[x + 0.13, 0.24], [x + 0.08, 0.36], [x - 0.08, 0.36], [x - 0.13, 0.24]], 0.5, 0.6, { bev: 0.01 });
          s.at([x + 0.03, 0.552, 0.33], () => s.lathe(0, 0, 0, ["gun", [0, 0.026], [0.05, 0.014], [0.19, 0.012], "pit"], 5), 0.75);
        }
        s.eye(1.3, 0.42, 0.2, 0.036).c("lamp").box(-1.41, 0.3, 0.2, 0.012, 0.03, 0.04);
        s.lathe(-1.12, 0.53, 0.34, ["pit", [-0.24, 0.024], "rust", [-0.24, 0.034], [0, 0.034]], 6, "x", { both: 1 });
        s.rail([[1.04, 0.5, 0.36], [0.62, 0.5, 0.387], [0.2, 0.5, 0.395]], 0.07, "gun", [1]);
        s.c("olive").box(-0.84, 0.498, 0.35, 0.2, 0.075, 0.1, { top: [0.96, 0.9] }).c("sail")
          .box(-0.64, 0.498, 0.35, 0.13, 0.06, 0.1, { top: [0.9, 0.85] });
        s.c("pit").rep(3, (i) => s.dec(0.05 - i * 0.14, 0.68, 0.2015, 0.05, 0.03, "z"));
      });
      // Heck: Flakpodest, Hecktür
      s.lathe(-1.08, 0.495, 0, ["mil", [0, 0.2], [0.07, 0.18]], 12, "y").c("pit").dec(-1.402, 0.29, 0, 0.2, 0.18, "-x");
      s.grille(-0.66, 0.6235, 0.2, 0.3, 0.08, 5).grille(-0.66, 0.6235, -0.2, 0.3, 0.08, 5);
    });
    const muz = gun(part, [0.66, 0.502, 0], G);
    part("flak", { at: [-1.08, 0.565, 0], mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, [0.9, [0, 0.13], [0.05, 0.12]], 8, "y").c("mil")
        .mir(() => s.box(0, 0.04, 0.08, 0.12, 0.1, 0.02, { top: [0.6, 1] }));
      s.push().move(0, 0.12, 0).turn("z", 0.6).c("gun").box(-0.02, -0.03, 0, 0.12, 0.06, 0.13);
      s.mir(() => s.rep(2, (i) => s.lathe(0.03, i * 0.036 - 0.012, 0.045, ["gun", [0, 0.012], [0.2, 0.011], "pit"], 5))).pop();
    });
    pennant(part, -0.18, 1.115, 0.05, 0.2, 0.09);
    return { muz };
  };

  // ---------- Leviathan ----------
  // Panzerfisch aus der Tiefe: Knochenhelm mit Klingenkiefer, Körperbögen mit Rückenschilden, darin die Spuren alter Jagden
  M.k = (part) => {
    // Leib entlang der Punkte [x, y, halbe Breite, halbe Höhe] (vorn nach hinten): f(u, a, k) = Punkt am Ring u beim
    // Winkel a (0 rechts, PI/2 Rücken), um k abgehoben
    const body = (P) => {
        const N = P.map((_, i) => {
          const a = P[Math.max(0, i - 1)],
            b = P[Math.min(P.length - 1, i + 1)],
            l = hypot(b[0] - a[0], b[1] - a[1]);
          return [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
        });
        return (u, a, k = 0) => {
          const i = Math.min(P.length - 2, u | 0),
            m = (A, j) => mix(A[i][j], A[i + 1][j], u - i),
            r = sin(a) * (m(P, 3) + k);
          return [m(P, 0) + m(N, 0) * r, m(P, 1) + m(N, 1) * r, cos(a) * (m(P, 2) + k)];
        };
      },
      out = (f, u, a) => sub(f(u, a, 1), f(u, a)),
      skin = (s, f, m, n = 10) =>
        s.soft(() => {
          for (let i = 0; i < m; i++)
            for (let j = 0; j < n; j++) {
              const a = (j / n) * TAU,
                b = ((j + 1) / n) * TAU,
                h = sin((a + b) / 2);
              s.c(h > 0.4 ? "hide" : h > -0.4 ? "hide2" : "belly")
                .plate([f(i, a), f(i + 1, a), f(i + 1, b), f(i, b)], out(f, i + 0.5, (a + b) / 2));
            }
          s.plate(Array.from({ length: n }, (_, j) => f(0, (j / n) * TAU)), sub(f(0, 0), f(1, 0)));
          s.plate(Array.from({ length: n }, (_, j) => f(m, (j / n) * TAU)), sub(f(m, 0), f(m - 1, 0)));
        }),
      // Panzerschild zwischen den Ringen u0, u1 und den Winkeln a0, a1: schräge Ränder, Kiel in der Mitte, Spitze um c nach
      // hinten gezogen, Bewuchs in den Mulden
      shell = (s, f, u0, u1, a0, a1, k, v = "plate", c = 0) => {
        const U = [0, 0.16, 0.82, 1],
          A = [0, 0.13, 0.5, 0.87, 1].map((t) => mix(a0, a1, t)),
          Q = U.map((t, i) => A.map((a, j) => f(mix(u0, u1, t) + [0, 0.55, 1, 0.55, 0][j] * c * (0.4 + 0.6 * t), a,
            i % 3 && j % 4 ? k * (j == 2 ? 1.35 : 0.9) : -0.004)));
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 4; j++)
            s.c(i == 1 && j % 3 ? v : i == 2 ? "bone2" : "moss").plate([Q[i][j], Q[i + 1][j], Q[i + 1][j + 1], Q[i][j + 1]],
              out(f, mix(u0, u1, (U[i] + U[i + 1]) / 2), (A[j] + A[j + 1]) / 2));
      },
      // Dorn: vier Flächen über p, Höhe h entlang n, Fuß 2l lang (Richtung d) und 2w breit, Spitze um e nach d versetzt
      spike = (s, p, n, d, l, w, h, e = 0) => {
        n = unitv(n);
        d = unitv(d);
        const c = cross(n, d),
          B = [[l, 0], [0, w], [-l, 0], [0, -w]].map(([a, b]) => p.map((v, i) => v + d[i] * a + c[i] * b)),
          t = p.map((v, i) => v + n[i] * h + d[i] * e);
        B.forEach((q, i) => s.tri(q, B[(i + 1) % 4], t, sub(mid([q, B[(i + 1) % 4]]), p)));
      },
      pock = (s, f, L) => {
        for (const [u, a, r] of L) s.lathe(...f(u, a), ["#b9b5a4", [-0.012, r * 1.5], [r * 1.2, r * 0.55], "pit"], 5, "y");
      };
    // Kopf über der Kieferlinie: [x, y, Höhe, halbe Breite, Kantigkeit]
    const K = [[-0.17, 0.02, 0.12, 0.165, 0.85], [-0.05, 0.03, 0.165, 0.21, 0.75], [0.11, 0.025, 0.17, 0.215, 0.7],
      [0.27, 0.01, 0.135, 0.18, 0.7], [0.39, -0.005, 0.095, 0.135, 0.75], [0.48, -0.015, 0.05, 0.085, 0.85]],
      head = (u, a, k = 0) => {
        const i = Math.min(4, u | 0),
          [x, y, h, w, e] = K[i].map((v, j) => mix(v, K[i + 1][j], u - i));
        return [x, y + abs(sin(a)) ** e * (h + k), sign(cos(a)) * abs(cos(a)) ** e * (w + k)];
      },
      arc = (id, x, L, H, w, ph, more) => {
        const f = body(
          Array.from({ length: 10 }, (_, i) => {
            const a = mix(-0.4, PI + 0.4, i / 9),
              k = w * mix(0.82, 1, Math.max(0, sin(a)));
            return [cos(a) * L, sin(a) * H, k, k * 0.94];
          }),
        );
        part(id, { at: [x, -0.02, 0], mv: "wave", ph }, (s) => {
          skin(s, f, 9);
          for (const u of w > 0.12 ? [2.1, 3.65, 5.2] : [2.4, 4.6]) shell(s, f, u, u + (w > 0.12 ? 1.3 : 1.8), 0.7, PI - 0.7,
            w * 0.14, "plate", 0.5);
          s.c("bone");
          for (let u = 1.6; u < 7.6; u += 0.78) spike(s, f(u, PI / 2, w * 0.08), out(f, u, PI / 2),
            sub(f(u + 0.1, PI / 2), f(u, PI / 2)), w * 0.42, w * 0.17, w * (0.35 + 0.42 * sin((u / 9) * PI)), w * 0.3);
          // Leuchtorgane entlang der Flanken
          s.c("glim");
          for (let u = 2; u < 7.4; u += 0.65)
            for (const a of [0.12, PI - 0.12]) spike(s, f(u, a, -0.002), out(f, u, a), sub(f(u + 0.1, a), f(u, a)), w * 0.13,
              w * 0.085, w * 0.07);
          more && more(s, f);
        });
      };
    part("neck", { at: [0.56, 0.2, 0], mv: "wave", ph: 0 }, (s) => {
      const f = body([[0.02, 0.0, 0.15, 0.12], [-0.1, 0.035, 0.195, 0.155], [-0.2, 0.025, 0.195, 0.16],
        [-0.29, -0.03, 0.18, 0.15], [-0.36, -0.13, 0.16, 0.14], [-0.38, -0.3, 0.14, 0.12]]);
      skin(s, f, 5);
      for (const u of [1.2, 2.1, 3]) shell(s, f, u, u + 0.7, 0.5, PI - 0.5, 0.022, "plate", 0.35);
      s.c("bone");
      for (const u of [1.8, 2.6, 3.4]) spike(s, f(u, PI / 2, 0.015), out(f, u, PI / 2), sub(f(u + 0.1, PI / 2), f(u, PI / 2)),
        0.065, 0.028, 0.1, 0.05);
      // Kiemen glimmen
      s.c("glim");
      for (const a of [0.08, PI - 0.08]) for (const u of [1.5, 1.85, 2.2]) spike(s, f(u, a, -0.003), out(f, u, a),
        out(f, u, PI / 2), 0.06, 0.012, 0.012);
      // Unterkiefer: Zunge und Schlund innen, Knochen außen, Schlund leuchtet
      s.tub([[-0.1, -0.035, 0.012, 0.15, 0.8, 0.1], [0.09, -0.042, 0.012, 0.18, 0.75, 0.115],
        [0.31, -0.053, 0.012, 0.137, 0.75, 0.085], [0.44, -0.052, 0.01, 0.082, 0.8, 0.05],
        [0.49, -0.048, 0.006, 0.035, 0.9, 0.016]], { n: 12,
        paint: (i, a) => (sin(a) > 0 ? "maw" : i % 2 ? "bone2" : "hide2") });
      s.lathe(0.03, 0.02, 0, ["maw", [0, 0.105], [0.004, 0.066], "glim", [0, 0.05], "pit"], 9);
      s.c("bone");
      for (const b of [-1, 1]) {
        for (const [x, z, h] of [[0.12, 0.172, 0.05], [0.2, 0.16, 0.06], [0.28, 0.143, 0.05], [0.35, 0.124, 0.07]]) spike(s,
          [x, -0.045, z * b], [0, 1, 0.15 * b], [1, 0, 0], 0.028, 0.014, h);
        spike(s, [0.43, -0.045, 0.082 * b], [0.25, 1, 0.1 * b], [1, 0, 0], 0.036, 0.02, 0.125, -0.02);
        // Brustflossen dicht unter der Oberfläche
        s.push().size(1, 1, b).wing([-0.06, -0.3, -0.13, 0.13, 0.03], [-0.17, -0.37, -0.12, 0.29, 0.02], "hide2", { edge: "bone2" });
        s.wing([-0.17, -0.37, -0.12, 0.29, 0.02], [-0.4, -0.47, -0.24, 0.45, 0.006], "hide2", { edge: "bone2" }).pop();
      }
      pock(s, f, [[2.05, 1.0, 0.022], [2.12, 1.22, 0.015], [3.0, 2.1, 0.022], [2.95, 2.32, 0.014]]);
    });
    part("skull", { par: 0, mv: "jaw" }, (s) => {
      s.tub(K.map((r) => [...r, 0.02]), { n: 12, paint: (i, a) => (sin(a) < 0 ? "maw" : "hide") });
      const P = PI;
      shell(s, head, 0.55, 1.8, 1.02, P - 1.02, 0.022, "plate", -0.5);
      shell(s, head, 2.2, 3.4, 1.0, P - 1.0, 0.024, "plate", -0.35);
      shell(s, head, 3.75, 4.95, 0.25, P - 0.25, 0.016, "plate", -0.3);
      for (const [u0, u1, a0, a1, k] of [[0.15, 1.95, 0.06, 0.9, "bone2"], [2.95, 3.38, 0.06, 0.9, "bone2"],
        [2.02, 2.88, 0.72, 0.95, "plate"], [2.02, 2.88, 0.04, 0.22, "bone2"]]) {
        shell(s, head, u0, u1, a0, a1, 0.02, k);
        shell(s, head, u0, u1, P - a1, P - a0, 0.02, k);
      }
      // Augenreihen
      for (const [u, a, r] of [[2.18, 0.46, 0.026], [2.48, 0.45, 0.019], [2.72, 0.44, 0.014]])
        for (const b of [a, P - a]) s.c("glim").ball(...head(u, b, -0.004), r, r > 0.02 ? 6 : 5);
      // Scheitelkamm, Hörner, Zähne
      s.c("bone");
      for (const [u, h] of [[0.5, 0.075], [1.15, 0.085], [2.2, 0.06], [2.9, 0.05]]) spike(s, head(u, P / 2, 0.016), DIR.y,
        [-1, 0, 0], 0.055, 0.022, h, 0.045);
      for (const b of [-1, 1]) {
        s.limb(["bone2", [-0.02, 0.12, 0.165 * b, 0.034], "bone", [-0.16, 0.2, 0.225 * b, 0.022], [-0.28, 0.23, 0.235 * b, 0.002]], 5);
        for (const [u, h] of [[2.1, 0.05], [2.6, 0.06], [3.1, 0.05], [3.6, 0.06], [4.1, 0.1]]) {
          const p = head(u, 0.03);
          spike(s, [p[0], 0.0, p[2] * b * 0.96], [0, -1, 0.1 * b], [1, 0, 0], 0.03, 0.015, h);
        }
        spike(s, [0.465, -0.012, 0.035 * b], [0.2, -1, 0], [0, 0, 1], 0.026, 0.016, 0.085);
        // Bartfäden mit Leuchtspitze
        const w = (t) => [0.4 + 0.12 * sin(t * 2), 0.015 + 0.07 * sin(t * PI) - 0.17 * t * t, (0.115 + 0.13 * t) * b,
          0.012 - 0.008 * t];
        s.limb(["hide2", ...[0, 0.25, 0.5, 0.75, 1].map(w), "glim", [...w(1.09).slice(0, 3), 0.014],
          [...w(1.2).slice(0, 3), 0.001]], 3);
      }
      pock(s, head, [[0.8, 0.95, 0.024], [0.98, 0.75, 0.016], [1.4, 2.4, 0.024]]);
      // Abgebrochene Harpune
      s.c("steel").bar([0.0, 0.17, -0.09], [-0.06, 0.32, -0.15], 0.009, 5).c("wood")
        .bar([-0.06, 0.32, -0.15], [-0.1, 0.42, -0.19], 0.011, 5);
    });
    arc("arc1", -0.19, 0.2, 0.28, 0.135, 0.9, (s, f) => {
      // Kette um den Leib, Harpunen, Seepocken
      for (let i = 0; i < 11; i++) {
        const a = mix(-0.15, PI + 0.15, i / 10);
        s.at(f(5.05 + 0.25 * sin(i * 0.9), a, 0.022),
          () => s.turn("x", PI / 2 - a).c("rust").box(0, -0.01, 0, i % 2 ? 0.034 : 0.014, i % 2 ? 0.012 : 0.03, 0.05));
      }
      for (const [u, a, d] of [[3.4, 1.0, [0.12, 0.24, 0.12]], [5.7, 2.2, [-0.14, 0.22, -0.13]]]) {
        const p = f(u, a),
          q = p.map((v, i) => v + d[i]);
        s.c("steel").bar(p, q, 0.009, 5).c("wood").bar(q, q.map((v, i) => v + d[i] * 0.45), 0.012, 5);
        s.c("sail").tube([q, [q[0] - 0.06, q[1] - 0.1, q[2] * 1.15], [q[0] - 0.1, q[1] - 0.24, q[2] * 1.2]], 0.005, 3);
      }
      pock(s, f, [[4.2, 1.15, 0.022], [4.45, 0.95, 0.015], [4.35, 2.1, 0.02], [4.6, 2.3, 0.014]]);
    });
    arc("arc2", -0.68, 0.15, 0.2, 0.105, 1.8, (s, f) => {
      const p = f(4.2, 2.0);
      s.c("steel").bar(p, [p[0] + 0.05, p[1] + 0.2, p[2] - 0.1], 0.008, 5);
      pock(s, f, [[3.9, 1.0, 0.017], [4.6, 2.2, 0.015]]);
    });
    part("tail", { at: [-0.945, 0, 0], mv: "wave", ph: 2.7 }, (s) => {
      const f = body([[0.1, -0.12, 0.06, 0.07], [0.04, 0.0, 0.055, 0.065], [-0.02, 0.09, 0.04, 0.05], [-0.06, 0.15, 0.02, 0.03]]);
      skin(s, f, 3, 8);
      // Schwanzflosse als Fächer mit leuchtenden Strahlen
      for (const [x, y, w] of [[0.0, 0.44, 0.11], [-0.09, 0.33, 0.1],
        [-0.125, 0.18, 0.08]]) s.wing([0.02, -0.09, 0.09, 0, 0.018], [x, x - w * 0.45, y,
        0, 0.004], y > 0.4 ? "hide2" : "hide", { fin: 1, edge: "bone2" });
      s.c("glim").bar([-0.04, 0.15, 0], [-0.025, 0.39, 0], 0.0125, 4).bar([-0.055, 0.13, 0], [-0.11, 0.3, 0], 0.0125, 4);
    });
    return { muz: [[0, 0.5, 0, 0]] };
  };

  // ---------- Ausgabe ----------
  const memo = {};
  /** Modell der Einheit k; misst Länge und Höhe und rechnet die Mündungen (muz: Teil, x, y, z) in Einheitskoordinaten um. */
  function unit(k) {
    if (memo[k]) return memo[k];
    const u = UN[k] || {},
      parts = [],
      /** Neues Teil: Name, Lage und Bewegung (darf fehlen), Bauanweisung für net(); ao wie bei done(). Liefert seine Nummer. */
      part = (id, o, f, ao) => {
        if (typeof o == "function") [o, f, ao] = [{}, o, f];
        if (o.mv == "spin") o.ax = o.ax || DIR.y;
        // Was schwimmt, fliegt oder über dem Rumpf schwebt, bekommt keine Verschattung vom Boden her
        const free = !u.land || o.mv == "recoil" || o.mv == "spin";
        return parts.push({ id, ...o, mesh: net(f, ao || (free ? { ground: false } : {})) }) - 1;
      },
      m = { parts, ...M[k](part) },
      W = [];
    const lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9];
    m.parts.forEach((p, i) => {
      const L = p.at && p.at[0].length ? p.at : [p.at || [0, 0, 0]],
        o = p.par == null ? [0, 0, 0] : W[p.par];
      W[i] = L[0].map((v, j) => v + o[j]);
      for (const c of L)
        for (let j = 0; j < 3; j++) {
          lo[j] = Math.min(lo[j], p.mesh.box[0][j] + c[j] + o[j]);
          hi[j] = Math.max(hi[j], p.mesh.box[1][j] + c[j] + o[j]);
        }
    });
    m.muzzle = (m.muz || []).map(([i, ...q]) => q.map((v, j) => v + (i < 0 ? 0 : W[i][j])));
    delete m.muz;
    m.box = [lo, hi];
    m.len = hi[0] - lo[0];
    m.h = Math.max(...m.parts.map((p, i) => p.mesh.top + W[i][1]));
    m.alt = m.alt || 0;
    return (memo[k] = m);
  }
  return { unit, keys: Object.keys(M) };
})();
