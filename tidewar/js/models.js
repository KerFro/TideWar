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

  // ---------- Werft und Hangar ----------
  // Bausteine für alles ab hier: Schiffe, Flugzeuge, Riesen. Sie nehmen den Baukasten s als Erstes. Eigener Block, damit ihre
  // Namen für sich bleiben. Maßstab: Ein Mann auf einem Boot ist etwa 0.05 hoch, Türen, Fenster und Reling richten sich danach.
  {
    const { min, max } = Math,
      Z = [0, 0, 1];
    Object.assign(C, {
      haze: ["#aaa899"], // Aufbauten der Marine, warmes Hellgrau
      haze2: ["#8b8b80"], // dasselbe im Schatten: Sockel, Gehäuse
      anti: ["#7a3427"], // Unterwasseranstrich
      tar: ["#1c1f22"], // Teerschwarz: Wasserpass, Beschläge
      rope: ["#b09a6c", "canvas"],
      canvas2: ["#8f8a74", "canvas"], // Persenning
      deck2: ["#4c5254"], // Eisendeck, dunkel
      bronze: ["#a8803c", "metal"],
      stain: ["#74502f"], // Rostläufer
      iron: ["#3a3d3e", "metal"], // Panzerstahl, dunkel
      rail: ["#8f9494"], // Reling, Leitern, Griffe: matt, blanke Drähte blitzen in tiefer Sonne weiß auf
      dull: ["#565b5f"], // dünne Rohre und Beschläge, ebenso matt
    });
    /** Ab Güte high: zusätzliche Kleinteile und feinere Rundungen. */
    const fein = () => Shape.fine > 1,
      /** Ecken einer Rundung, ab high die Hälfte mehr (immer gerade). */
      R = (n) => (fein() ? 2 * Math.floor(n * 0.75) : n),
      /** Wahl je Güte: a ab high, b darunter. */
      hq = (a, b) => (fein() ? a : b);

    /** Weiche Kurve durch [[t, Wert], …] (t steigend) ohne Überschwingen, außerhalb gleichbleibend. Eine Zahl gilt überall. */
    const spl = (P) => {
      if (typeof P == "number") return () => P;
      const n = P.length - 1,
        d = (i) => (P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]),
        g = P.map((_, i) => {
          if (!i || i == n) return d(i ? n - 1 : 0);
          const a = d(i - 1),
            b = d(i);
          return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
        });
      return (t) => {
        if (t <= P[0][0]) return P[0][1];
        if (t >= P[n][0]) return P[n][1];
        let i = 0;
        while (P[i + 1][0] < t) i++;
        const h = P[i + 1][0] - P[i][0],
          u = (t - P[i][0]) / h,
          v = 1 - u;
        return v * v * (1 + 2 * u) * P[i][1] + u * u * (3 - 2 * u) * P[i + 1][1] + u * v * h * (v * g[i] - u * g[i + 1]);
      };
    };
    const fun = (f) => (typeof f == "function" ? f : spl(f)),
      steps = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => mix(a, b, i / n));

    // ---- Draht, Stangen, Drehkörper, Stapel ----
    /** Draht oder dünne Stange durch die Punkte l: dreikantig, ohne Enden. */
    const wire = (s, l, r = 0.0018) => {
      for (let i = 1; i < l.length; i++) {
        const a = l[i - 1],
          b = l[i],
          d = unitv(sub(b, a)),
          u = unitv(cross(d, abs(d[1]) > 0.9 ? [1, 0, 0] : DIR.y)),
          v = cross(d, u),
          q = [0.5, 2.594, 4.689].map((w) => u.map((x, j) => (x * cos(w) + v[j] * sin(w)) * r));
        for (let k = 0; k < 3; k++) {
          const e = q[k],
            f = q[(k + 1) % 3];
          s.plate([a.map((x, j) => x + e[j]), a.map((x, j) => x + f[j]), b.map((x, j) => x + f[j]), b.map((x, j) => x + e[j])]);
        }
      }
      return s;
    };
    /** Stange von a nach b, vorn r0 und hinten r1 stark. */
    const pole = (s, a, b, r0, r1 = r0, n = 6) => s.soft(() => s.tube([a, b], (t) => mix(r0, r1, t), n));
    /**
     * Drehkörper um ax durch (x, y, z). prof: [t, r] entlang der Achse, dazwischen Farben (gelten ab da, auch für den Deckel).
     * Das Ende ist zu, der Anfang offen (o.both: beide zu, o.open: beide offen). o.from, o.arc: nur ein Bogen.
     */
    const rev = (s, x, y, z, prof, n = 8, ax = "y", o = {}) => {
      const g = ++gid,
        w = o.arc || TAU,
        m = o.arc ? n + 1 : n,
        P = (t, r) =>
          Array.from({ length: m }, (_, i) => {
            const a = (o.from || 0) + (i / n) * w,
              u = cos(a) * r,
              v = sin(a) * r;
            return ax == "y" ? [x + u, y + t, z + v] : ax == "x" ? [x + t, y + v, z + u] : [x + u, y - v, z + t];
          });
      let A = null,
        a = null;
      for (const p of prof) {
        if (!Array.isArray(p)) {
          s.c(p);
          continue;
        }
        const B = P(p[0], p[1]);
        if (A)
          s.soft(() => {
            for (let i = 0; i < n; i++) {
              const k = (i + 1) % m;
              if (p[1] < 1e-5) s.plate([A[i], B[i], A[k]]);
              else if (a[1] < 1e-5) s.plate([A[i], B[i], B[k]]);
              else s.plate([A[i], B[i], B[k], A[k]]);
            }
          }, g);
        else if (o.both && p[1] > 0) s.plate(B);
        A = B;
        a = p;
      }
      if (!o.open && a[1] > 0) s.plate([...A].reverse());
      return s;
    };
    /**
     * Körper aus waagerechten Umrissen übereinander: [y, halber Umriss [[x, z], …] von vorn nach hinten], dazwischen Farben
     * (gelten ab da, auch für den Deckel). Alle Umrisse haben gleich viele Punkte. o.round: Ecken unter 60 Grad glätten.
     */
    const pile = (s, L, o = {}) => {
      let A = null;
      const g = o.round ? ++gid : 0;
      for (const l of L) {
        if (!Array.isArray(l)) {
          s.c(l);
          continue;
        }
        const B = sym(l[1]).map(([x, z]) => [x, l[0], z]),
          n = B.length;
        if (A) {
          const C = A;
          s.soft(() => {
            for (let i = 0; i < n; i++) {
              const k = (i + 1) % n;
              if (C[i][2] == 0 && C[k][2] == 0 && B[i][2] == 0 && B[k][2] == 0) continue; // Naht auf der Mittelachse
              s.plate([C[i], B[i], B[k], C[k]]);
            }
          }, g);
        }
        A = B;
      }
      return o.open ? s : s.plate([...A].reverse());
    };
    /** Klotz ohne Boden, Mitte x/z, Unterkante y; oben mit kx, kz verjüngt und um lx, lz verschoben. */
    const slab = (s, x, y, z, w, h, d, kx = 1, kz = 1, lx = 0, lz = 0) => {
      const f = (a, b, t, u, v) => [[a, -b], [a, b], [-a, b], [-a, -b]].map(([p, q]) => [x + u + p, t, z + v + q]),
        A = f(w / 2, d / 2, y, 0, 0),
        B = f((w * kx) / 2, (d * kz) / 2, y + h, lx, lz);
      for (let i = 0; i < 4; i++) s.plate([A[i], B[i], B[(i + 1) % 4], A[(i + 1) % 4]]);
      return s.plate(B.reverse());
    };
    /** Fass, liegend entlang ax oder stehend, Mitte (x, y, z). */
    const cask = (s, x, y, z, r, l, k = "haze2", ax = "z", n = fein() ? 8 : 6) =>
      rev(s, x, y, z, [k, [-l / 2, r], [l / 2, r]], n, ax, { both: 1 });
    /** Umriss [[x, z], …] (rechte Hälfte, vorn nach hinten; all: ganzer Ring) um d nach außen versetzt. */
    const grow = (P, d, all) => {
      const q = all ? P : sym(P),
        n = q.length;
      return P.map((p, i) => {
        const a = q[(i + n - 1) % n],
          c = q[(i + 1) % n],
          e = [p[0] - a[0], p[1] - a[1]],
          f = [c[0] - p[0], c[1] - p[1]],
          le = hypot(...e) || 1,
          lf = hypot(...f) || 1;
        if (hypot(...e) < 1e-6 || hypot(...f) < 1e-6) return [p[0] + d * sign(p[0] - q[(i + (hypot(...e) < 1e-6 ? 1 : n - 1)) % n][0]), p[1]];
        const m = [e[1] / le + f[1] / lf, -e[0] / le - f[0] / lf],
          k = d / max(0.4, (m[0] * m[0] + m[1] * m[1]) / 2);
        return [p[0] + m[0] * k, all ? p[1] + m[1] * k : max(0, p[1] + m[1] * k)];
      });
    };
    /** Fläche P auf das gewölbte Vieleck Q beschnitten, beide [[x, z], …], Q im selben Umlaufsinn wie sym(). */
    const clip = (P, Q) => {
      Q.forEach(([ax, az], i) => {
        const [bx, bz] = Q[(i + 1) % Q.length],
          f = ([x, z]) => (bx - ax) * (z - az) - (bz - az) * (x - ax),
          q = [];
        P.forEach((p, j) => {
          const n = P[(j + 1) % P.length],
            a = f(p),
            b = f(n);
          if (a >= 0) q.push(p);
          if (a * b < 0) q.push(p.map((v, c) => mix(v, n[c], a / (a - b))));
        });
        P = q;
      });
      return P;
    };
    /** Decksplatten auf dem gewölbten Vieleck Q in der Höhe y: Raster l × w um (x, z), um yaw gedreht, versetzte Stöße, Farbe col(). */
    const tiles = (s, Q, y, l, w, col, { yaw = 0, x = 0, z = 0, gap = 0.0016 } = {}) => {
      if (!fein()) return s;
      const [c, d] = [cos(yaw), sin(yaw)],
        L = Q.map(([a, b]) => [(a - x) * c + (b - z) * d, (b - z) * c - (a - x) * d]),
        m = [0, 1].map((i) => [min(...L.map((p) => p[i])), max(...L.map((p) => p[i]))]);
      for (let j = Math.floor(m[1][0] / w); j * w < m[1][1]; j++)
        for (let i = Math.floor(m[0][0] / l) - 1; (i + (j & 1) / 2) * l < m[0][1]; i++) {
          const a = (i + (j & 1) / 2) * l,
            P = clip([[a + l - gap, j * w], [a + l - gap, (j + 1) * w - gap], [a, (j + 1) * w - gap], [a, j * w]], L);
          if (P.length > 2) s.c(col()).plate(P.map(([u, v]) => [x + u * c - v * d, y, z + v * c + u * d]), DIR.y);
        }
      return s;
    };
    /** Halber Umriss von x1 (vorn) bis x0, halbe Breite w; vorn auf a, hinten auf b Länge gerundet (0 = gerade), n Schritte je Bogen. */
    const plan = (x1, x0, w, a = 0, b = 0, n = 4) => {
      n = R(n);
      const arc = (x, l, k) => steps(0, PI / 2, n).map((t) => [x + k * l * cos(t), w * sin(t)]);
      return [...(a ? arc(x1 - a, a, 1) : [[x1, w]]), ...(b ? arc(x0 + b, b, -1).reverse() : [[x0, w]])];
    };

    // ---- Rumpf ----
    /**
     * Rumpfform aus Wasserlinien. Alle Angaben je Höhe y als Zahl oder [[y, Wert], …], y = 0 ist die Wasserlinie:
     * x: [Heck, Bug] · bow, aft: so weit springt der Steven (−) und das Heck (+) zurück · wide: halbe Breite ·
     * ent, full: Anteil der Länge, auf dem der Bug sich zuschärft, und wie bauchig (1 Keil … 3 rund) · run, tail: dasselbe am Heck ·
     * end, stem: Breite von Spiegel und stumpfem Bug als Anteil · nose: Rundung des Stevens. Liefert at(u, y): Punkt der rechten Bordwand, u = 0 Steven … 1 Heck.
     */
    const lines = ({ x: [x0, x1], bow = 0, aft = 0, wide, ent = 0.45, full = 2, run = 0.3, tail = 2, end = 0.6, stem = 0, nose = 0.004 }) => {
      if (!fein()) nose = 0;
      const f = { bow, aft, wide, ent, full, run, tail, end, stem };
      for (const k in f) f[k] = spl(f[k]);
      const l = x1 - x0,
        X = (u, y) => x1 - u * l + f.bow(y) * max(0, 1 - u / 0.4) ** 1.6 + f.aft(y) * max(0, 1 - (1 - u) / 0.25) ** 1.6,
        at = (u, y) => {
          const e = f.ent(y),
            r = f.run(y),
            t = f.end(y);
          let z = f.wide(y);
          if (u < e) z *= 1 - (1 - f.stem(y)) * (1 - u / e) ** f.full(y);
          if (1 - u < r) z *= t + (1 - t) * (1 - (1 - (1 - u) / r) ** f.tail(y));
          return [X(u, y), y, z + min(nose, nose * 0.55 + u * l * 0.75)];
        },
        /** Station, an der die Bordwand in der Höhe y bei x liegt. */
        u = (x, y) => {
          let q = (x1 - x) / l;
          for (let i = 0; i < 6; i++) q = max(0, min(1, q + (X(q, y) - x) / l));
          return q;
        },
        /** Bordwand bei x, y: Punkt, um k nach außen gehoben. */
        side = (x, y, k = 0) => {
          const p = at(u(x, y), y);
          return [x, y, p[2] + k];
        };
      return {
        x0,
        x1,
        nose,
        blunt: stem != 0,
        at,
        u,
        side,
        /** Führt g in einem Rahmen aus, der bei (x, y) auf der Bordwand liegt: x voraus, y an der Wand hoch, z nach außen. */
        on(s, x, y, g, k = 0) {
          const p = side(x, y),
            a = side(x + 0.01, y),
            b = side(x - 0.01, y),
            c = side(x, y + 0.006);
          s.push().move(p[0], p[1], p[2]).turn("y", Math.atan2(a[2] - b[2], 0.02)).turn("x", Math.atan2(c[2] - p[2], 0.006));
          if (k) s.move(0, 0, k);
          g(s);
          return s.pop();
        },
      };
    };
    /** Stationen eines Rumpfs, am Bug dichter; more: Stellen x (in Deckshöhe y), an denen zusätzlich eine liegt. */
    const spants = (H, n, more = [], y = 0.1) => {
      const l = [...steps(0, 1, R(n)).map((t) => t ** 1.25), ...more.map((x) => H.u(x, y)), (H.nose * 0.6) / (H.x1 - H.x0)].sort((a, b) => a - b);
      return l.filter((u, i) => !i || u - l[i - 1] > 1e-6);
    };
    /** Punkte [x, y] auf die Bordwand gelegt, um k abgehoben: für Zeichen, die der Wölbung folgen. */
    const onto = (H, P, k = 0.0016) => P.map(([x, y]) => H.side(x, y, k));
    /** Punkt der Bordwand an der Station u in der Höhe f(x). */
    const edge = (H, u, f) => {
      let y = f(H.x1 - u * (H.x1 - H.x0));
      y = f(H.at(u, y)[0]);
      return H.at(u, f(H.at(u, y)[0]));
    };
    /** Bordwand (rechts) zwischen den Höhen lo(x) und hi(x) über die Stationen U, in n Gängen; o.end: hinten zu, o.gap: vorn offen. */
    const strake = (s, H, U, lo, hi, n = 1, o = {}) => {
      lo = fun(lo);
      hi = fun(hi);
      const P = U.map((u) => {
        const a = edge(H, u, lo),
          b = edge(H, u, hi);
        return steps(0, 1, n).map((t) => (t == 0 ? a : t == 1 ? b : H.at(u, mix(a[1], b[1], t))));
      });
      for (let i = 1; i < P.length; i++)
        for (let j = 0; j < n; j++) s.plate([P[i][j], P[i - 1][j], P[i - 1][j + 1], P[i][j + 1]], Z);
      if ((H.nose || H.blunt) && !o.gap) for (let j = 0; j < n; j++) s.plate([P[0][j], P[0][j + 1]].flatMap(([x, y, z], i) => (i ? [[x, y, z], [x, y, 0]] : [[x, y, 0], [x, y, z]])), DIR.x);
      if (o.end) {
        const E = P[P.length - 1],
          c = ([x, y]) => [x, y, 0];
        s.soft(() => {
          for (let j = 0; j < n; j++) if (E[j][2] > 1e-4 || E[j + 1][2] > 1e-4) s.plate([c(E[j]), E[j], E[j + 1], c(E[j + 1])], DIR["-x"]);
        }, 0);
      }
      return s;
    };
    /**
     * Ganzer Rumpf, beide Seiten: Unterwasserschiff, Wasserpass, Bordwand in v bis top(x), Schanzkleid (th stark) hinab aufs Deck
     * deck(x). K Kiel · U Stationen · b Höhe des Wasserpasses · fore: { x, top, deck } erhöhte Back vor der Stelle x (dort muss eine
     * Station liegen).
     */
    const shell = (s, H, U, { K, top, deck, fore, v = 0.4, cap = v, wall = v, th = 0.006, n = 3, b = 0.014 }) => {
      top = fun(top);
      deck = fun(deck);
      const g = ++gid,
        rd = fein() ? th * 0.4 : 0, // Rundung der Oberkante
        ub = fore ? H.u(fore.x, top(fore.x)) : -1,
        V = U.filter((u) => u <= ub + 1e-4),
        ft = fore && fun(fore.top),
        fd = fore && fun(fore.deck),
        /** Oberkante und Innenseite über die Stationen W. */
        rim = (W, top, deck, end) => {
          const O = W.map((u) => edge(H, u, (x) => top(x) - rd)),
            // Die Rundung halbiert den Winkel zwischen Bordwand und Deck, auch wo der Bug weit ausfällt
            T = O.map(([x, y, z]) => [x, y + rd, max(0, z - rd * Math.tan(PI / 4 - Math.atan((z - H.side(x, y - 0.01)[2]) / 0.01) / 2))]),
            inn = O.map(([x, y, z]) => [x, y + rd, max(0, z - th)]),
            low = inn.map(([x, , z]) => [x, deck(x), max(0, min(z, H.side(x, deck(x))[2] - 0.007))]);
          s.c(cap);
          s.soft(() => {
            for (let i = 1; i < T.length; i++) {
              if (rd) s.plate([O[i], O[i - 1], T[i - 1], T[i]], [0, 1, 1]);
              s.plate([T[i], T[i - 1], inn[i - 1], inn[i]], DIR.y);
            }
          }, g);
          s.c(wall);
          for (let i = 1; i < T.length; i++)
            if (T[i][1] - low[i][1] > 1e-4 || T[i - 1][1] - low[i - 1][1] > 1e-4) s.plate([low[i], inn[i], inn[i - 1], low[i - 1]], [0, 0, -1]); // Diagonale wie außen, sonst stößt sie durch
          const e = T.length - 1,
            c = ([x, y]) => [x, y, 0],
            d = (p) => [p[0] + th, p[1], p[2]],
            b = (p) => [p[0] - th, p[1], p[2]];
          if (H.blunt && W[0] == 0) s.c(cap).plate([c(O[0]), O[0], b(inn[0]), b(c(T[0]))], DIR.y).c(wall)
            .plate([b(inn[0]), b(c(inn[0])), b(c(low[0])), b(low[0])], DIR["-x"]);
          if (end && T[e][2] > 0.01) s.c(cap).plate([c(T[e]), T[e], d(inn[e]), d(c(T[e]))], DIR.y).plate([c(O[e]), O[e], T[e], c(T[e])], DIR["-x"]).c(wall)
            .plate([d(inn[e]), d(c(inn[e])), d(c(low[e])), d(low[e])], DIR.x);
        };
      return s.mir(() => {
        s.soft(() => {
          s.c("anti");
          strake(s, H, U, K, -0.006, R(3), { end: 1 });
          s.c("tar");
          strake(s, H, U, -0.006, b, 1, { end: 1 });
          s.c(v);
          strake(s, H, U, b, (x) => top(x) - rd, R(n), { end: 1 });
          if (fore) strake(s, H, V, (x) => top(x) - rd, (x) => ft(x) - rd, R(2));
        }, g);
        if (fore) {
          rim(V, ft, fd);
          const [x, y, z] = edge(H, V[V.length - 1], (x) => top(x) - rd),
            [, h, w] = edge(H, V[V.length - 1], ft);
          s.c(wall).plate([[x, deck(x), 0], [x, deck(x), z], [x, y, z], [x, h, w], [x, h, 0]], DIR["-x"]);
        }
        rim(U.filter((u) => u >= ub - 1e-4), top, deck, 1);
      });
    };
    /** Scheuerleiste: weicher Wulst in der Höhe y(x), h hoch, um t vor der Bordwand. flat: breite Platte mit Schrägen (Panzergürtel). */
    const wale = (s, H, U, y, k, h = 0.009, t = 0.0024, flat = 0) => {
      y = fun(y);
      const F = flat ? [0, 0.12, 0.88, 1] : [0, 0.5, 1],
        P = U.map((u) => F.map((f) => edge(H, u, (x) => y(x) + f * h))).filter(([a]) => a[2] > 0.006),
        n = F.length - 1;
      for (const p of P) for (let j = 1; j < n; j++) p[j][2] += t;
      return s.mir(() => {
        s.c(k).soft(() => {
          for (let i = 1; i < P.length; i++) for (let j = 0; j < n; j++) s.plate([P[i][j], P[i - 1][j], P[i - 1][j + 1], P[i][j + 1]], Z);
          if (flat) for (const [q, d] of [[P[0], DIR.x], [P[P.length - 1], DIR["-x"]]]) s.plate([q[0], q[1], q[2], q[3]], d);
        });
      });
    };
    /** Decksfläche in der Höhe f(x) über die Stationen U, um e schmaler als die Oberkante top des Schanzkleids. */
    const floor = (s, H, U, f, k, { e = 0.004, top = f } = {}) => {
      [f, top] = [fun(f), fun(top)];
      // Weit ausfallende Bordwände sind unten schmaler als die Oberkante
      const P = U.map((u) => edge(H, u, top)).map(([x, , z]) => [x, f(x), max(0, min(z - e, H.side(x, f(x))[2] - 0.005))]);
      s.c(k);
      for (let i = 1; i < P.length; i++) {
        const [a, b] = [P[i - 1], P[i]];
        s.plate([a, [a[0], a[1], -a[2]], [b[0], b[1], -b[2]], b], DIR.y);
      }
      return s;
    };
    const TEAK = ["#94805d", "#8a7655", "#9d8965", "#857250", "#978462"];
    /** Decksplanken von x0 bis x1, w breit, mit versetzten Stößen, um e von der Bordwand zurück. hole(x, z): dort keine. */
    const planks = (s, H, x0, x1, f, { e = 0.016, w = 0.0135, l = 0.13, wood = TEAK, up = 0.0022, half = (x) => H.side(x, f(x))[2] - e } = {}) => {
      if (!fein()) return s;
      f = fun(f);
      let m = 0;
      for (const x of steps(x0, x1, 8)) m = max(m, half(x));
      const n = Math.ceil(m / w);
      for (let j = -n; j < n; j++) {
        const a = j * w + w * 0.04,
          b = (j + 1) * w - w * 0.04,
          k = j < 0 ? -1 : 1,
          [i, o] = k < 0 ? [-b, -a] : [a, b]; // innen und außen als Beträge
        for (let x = x0 - l * ((abs(j) * 0.382) % 1); x < x1; x += l) {
          let p = max(x0, x),
            q = min(x1, x + l - 0.0012);
          if (half(p) <= i && half(q) <= i) continue;
          // Wo die Bordwand die Planke ganz abschneidet, endet sie spitz
          for (let k = 0, a = p, b = q; k < 9 && (half(p) < i || half(q) < i); k++) {
            const m = (a + b) / 2,
              out = half(m) < i;
            if (half(p) < i) out ? (a = m) : (b = m);
            else out ? (b = m) : (a = m);
            if (k == 8) half(p) < i ? (p = b) : (q = a);
          }
          if (q - p < 0.004) continue;
          const hp = half(p),
            hq = half(q);
          // Zwischen den Stößen folgt die Kante der Bordwand
          const c = (h) => max(i, min(o, h));
          s.c(wood[(s.rnd() * wood.length) | 0]).plate(
            [[p, f(p) + up, i * k], [p, f(p) + up, c(hp) * k], [q, f(q) + up, c(hq) * k], [q, f(q) + up, i * k]], DIR.y);
        }
      }
      return s;
    };

    // ---- Ausrüstung ----
    /** Reling entlang P ([x, y, z] auf dem Deck): Pfosten etwa alle d, Drähte in den Höhen L (Anteile). */
    const fence = (s, P, h = 0.026, { d = 0.055, L = [1, 0.62, 0.28], k = "rail", r = 0.0015 } = {}) => {
      if (!fein()) {
        d *= 2.8;
        L = [1, 0.5];
        r *= 1.25;
      }
      s.c(k);
      const q = [P[0]];
      for (let i = 1; i < P.length; i++) {
        const n = max(1, Math.round(hypot(...sub(P[i], P[i - 1])) / d));
        for (let j = 1; j <= n; j++) q.push(P[i - 1].map((v, c) => mix(v, P[i][c], j / n)));
      }
      for (const [x, y, z] of q) wire(s, [[x, y, z], [x, y + h, z]], r * 1.15);
      for (const f of L) wire(s, P.map(([x, y, z]) => [x, y + h * f, z]), r * (f == 1 ? 1.1 : 0.8));
      return s;
    };
    /** Punkte für eine Reling entlang der Bordwand von xa nach xb, e nach innen. */
    const along = (H, f, xa, xb, n = 6, e = 0.007) => ((f = fun(f)), steps(xa, xb, n).map((x) => [x, f(x), max(0, H.side(x, f(x))[2] - e)]));
    /** Leiter von a nach b, w breit entlang q (Richtung der Sprossen), alle d eine. */
    const ladder = (s, a, b, w = 0.012, q = Z, k = "rail", d = 0.017) => {
      const n = max(2, Math.round(hypot(...sub(b, a)) / (fein() ? d : max(d, 0.03)))),
        o = (p, e) => p.map((v, i) => v + q[i] * e * w * 0.5);
      s.c(k);
      for (const e of [-1, 1]) wire(s, [o(a, e), o(b, e)], 0.0016);
      for (let i = 1; i < n; i++) {
        const p = a.map((v, j) => mix(v, b[j], i / n));
        wire(s, [o(p, -1), o(p, 1)], 0.0012);
      }
      return s;
    };
    /** Bullauge im Rahmen (z nach außen). */
    const port = (s, r = 0.0085, k = "bronze") =>
      fein() ? rev(s, 0, 0, 0, [k, [0, r * 1.35], [0.003, r * 0.95], "glass"], 6, "z")
        : s.c(k).plate(ring("z", 0, 0, 0, r * 1.3, 0.001, 4), Z).c("glass").plate(ring("z", 0, 0, 0, r * 1, 0.002, 4), Z);
    /** Schott im Rahmen (z nach außen), Unterkante bei y = 0. */
    const door = (s, w = 0.021, h = 0.042, k = "haze2") => {
      s.c("pit").plate([[-w * 0.6, 0.002, 0.0008], [w * 0.6, 0.002, 0.0008], [w * 0.6, h * 1.05, 0.0008], [-w * 0.6, h * 1.05, 0.0008]], Z);
      slab(s.c(k), 0, 0.005, 0.002, w, h - 0.005, 0.004);
      if (fein()) {
        s.c("gun");
        wire(s, [[w * 0.3, h * 0.35, 0.006], [w * 0.3, h * 0.65, 0.006]], 0.0011);
        for (const y of [0.22, 0.8]) wire(s, [[-w * 0.6, h * y, 0.0052], [-w * 0.2, h * y, 0.0052]], 0.001);
      }
      return s;
    };
    /** Poller: zwei Köpfe auf einer Platte. */
    const bitts = (s, x, y, z, r = 0.0055, yaw = 0) =>
      s.at([x, y, z], () => {
        s.c("tar");
        if (fein()) slab(s, 0, 0, 0, r * 6.4, 0.003, r * 2.8);
        for (const e of [-1, 1]) rev(s, e * r * 1.9, 0.002, 0, hq([[0, r * 0.8], [r * 2.3, r * 0.8], [r * 2.6, r * 1.15]], [[0, r * 0.8], [r * 3, r]]), hq(5, 4));
      }, yaw);
    /** Pilzlüfter und Haubenlüfter (Öffnung in Richtung yaw). */
    const vent = (s, x, y, z, r = 0.011, h = 0.03, k = "haze") =>
      rev(s, x, y, z, [k, ...hq([[0, r * 0.62], [h * 0.7, r * 0.6], [h * 0.66, r * 1.15], [h * 0.86, r * 1.1], [h, r * 0.5]], [[0, r * 0.62], [h * 0.66, r * 0.62], [h * 0.7, r * 1.15], [h, r * 0.6]])], hq(8, 5));
    const cowl = (s, x, y, z, r = 0.012, h = 0.045, k = "haze", yaw = 0) =>
      s.at([x, y, z], () => {
        s.limb([k, [0, 0, 0, r * 0.62], [0, h * 0.62, 0, r * 0.62], ...hq([[r * 0.25, h * 0.85, 0, r * 0.8]], []), [r * 0.95, h * 0.97, 0, r * 1.08], [r * 1.35, h, 0, r * 1.2], "pit"], 6);
      }, yaw);
    /** Rettungsring im Rahmen (z nach außen). */
    const buoy = (s, r = 0.014) => {
      for (let i = 0; i < 4; i++) for (const [a, w, k, n] of [[0, 0.36, "#c4502f", 1], [0.36, 1.21, "white", 2]])
        rev(s, 0, 0, 0, [k, ...hq([[0, r], [0.005, r * 0.92], [0.005, r * 0.68]], [[0.004, r], [0.004, r * 0.64]])], n, "z", { open: 1, from: (i * PI) / 2 + a, arc: w });
      return s;
    };
    /** Rettungsinsel: weiße Tonne auf Klampen, liegt entlang x. */
    const raft = (s, x, y, z, l = 0.045, r = 0.013, yaw = 0) =>
      s.at([x, y, z], () => {
        rev(s, 0, r * 1.2, 0, ["white", [-l / 2, r * 0.7], [-l * 0.44, r], [l * 0.44, r], [l / 2, r * 0.7]], hq(7, 5), "x", { both: 1 });
        if (fein()) for (const e of [-0.28, 0.28]) slab(s.c("gun"), e * l, 0, 0, 0.004, r * 0.7, r * 1.7);
      }, yaw);
    /** Beiboot, Länge l, Kiel bei y = 0: geklinkter Rumpf, darüber Persenning oder offene Duchten. */
    const skiff = (s, l = 0.15, { v = "white", open = 0, top = "canvas2" } = {}) => {
      const w = l * 0.17,
        h = l * 0.17,
        H = lines({ x: [-l / 2, l / 2], bow: [[0, -l * 0.09], [h, 0]], aft: [[0, l * 0.05], [h, 0]], wide: [[0, 0], [h * 0.12, w * 0.45], [h * 0.45, w * 0.86], [h, w]], ent: 0.62, full: 1.9, run: 0.4, end: 0.5, tail: 2, nose: 0 }),
        U = steps(0, 1, hq(6, 4)).map((t) => t ** 1.15),
        f = spl([[-l / 2, h * 1.05], [0, h * 0.94], [l / 2, h * 1.28]]),
        T = U.map((u) => edge(H, u, f));
      s.mir(() => {
        s.soft(() => {
          s.c(v);
          strake(s, H, U, 0, f, 2, { end: 1 });
        });
        s.c("wood");
        for (let i = 1; i < T.length; i++) s.plate([T[i], T[i - 1], T[i - 1].map((x, k) => (k == 2 ? x * 0.84 : x)), T[i].map((x, k) => (k == 2 ? x * 0.84 : x))], DIR.y);
        if (open) {
          s.c("wood");
          for (let i = 1; i < T.length; i++) s.plate([T[i], T[i - 1], [T[i - 1][0], h * 0.4, T[i - 1][2] * 0.5], [T[i][0], h * 0.4, T[i][2] * 0.5]].map(([x, y, z], k) => [x, y, k < 2 ? z * 0.84 : z]), DIR.y)
            .plate([[T[i][0], h * 0.4, T[i][2] * 0.5], [T[i - 1][0], h * 0.4, T[i - 1][2] * 0.5], [T[i - 1][0], h * 0.4, 0], [T[i][0], h * 0.4, 0]], DIR.y);
        } else
          s.soft(() => {
            s.c(top);
            for (let i = 1; i < T.length; i++) s.plate([T[i], T[i - 1], [T[i - 1][0], T[i - 1][1] + h * 0.34, 0], [T[i][0], T[i][1] + h * 0.34, 0]], DIR.y);
          });
      });
      if (open) for (const x of [-0.26, 0, 0.24]) s.c("wood").box(x * l, h * 0.68, 0, l * 0.06, h * 0.1, w * 1.55);
      return s;
    };
    /** Beiboot in Davits an der rechten Seite: Kiel bei (x, y, z), die Davits stehen innen auf dem Deck yd. */
    const davits = (s, x, y, z, l, yd, o) => {
      s.at([x, y, z], () => skiff(s, l, o));
      const h = y + l * 0.17 - yd;
      for (const e of [-0.33, 0.33]) {
        const p = x + e * l;
        s.c("haze");
        s.soft(() => s.tube([[p, yd, z - l * 0.22], [p, yd + h * 1.25, z - l * 0.24], [p, yd + h * 1.75, z - l * 0.13], [p, yd + h * 1.8, z]], 0.0034, hq(4, 3)));
        s.c("rope");
        wire(s, [[p, yd + h * 1.8, z], [p, y + l * 0.17, z]], 0.0013);
      }
      return s;
    };
    /** Torpedorohr, Mitte (x, y, z), l lang, um yaw nach außen gedreht; vorn schaut der Torpedo heraus. */
    const tube = (s, x, y, z, l, r, yaw = 0, k = "haze") =>
      s.at([x, y, z], () => {
        rev(s, 0, 0, 0, [k, [-l / 2, r * 0.72], [-l * 0.46, r], ...hq([[-l * 0.12, r], [-l * 0.12, r * 1.12], [-l * 0.08, r * 1.12], [-l * 0.08, r]], []), [l * 0.5, r], [l * 0.5, r * 0.84], "pit",
          [l * 0.4, r * 0.8], "bronze", [l * 0.4, r * 0.7], [l * 0.49, r * 0.62], [l * 0.55, r * 0.25]], hq(10, 7), "x", { both: 1 });
        s.c("gun");
        for (const e of [-0.3, 0.26]) slab(s, e * l, -r * 1.9, 0, 0.01, r * 1.4, r * 1.7);
      }, yaw);
    /** Windschutz: Scheiben im Rahmen über dem Linienzug [[x, z], …], h hoch, oben um lean nach hinten. */
    const screen = (s, Q, y, h, lean = 0.012, k = "haze2") => {
      const A = Q.map(([x, z]) => [x, y, z]),
        B = Q.map(([x, z]) => [x - lean, y + h, z]);
      for (let i = 1; i < Q.length; i++) {
        const q = [A[i - 1], A[i], B[i], B[i - 1]];
        s.c("glass").plate(q, DIR.x).plate(q.map(([x, y, z]) => [x - 0.0008, y, z]), DIR["-x"]);
      }
      s.c(k);
      A.forEach((a, i) => wire(s, [a, B[i]], 0.0016));
      return wire(s, B, 0.0016);
    };
    /** Autoreifen als Fender an der Bordwand (im Rahmen). */
    const tyre = (s, r = 0.026) => {
      s.c("rope");
      wire(s, [[0, r * 0.8, 0.004], [0, r * 2.4, 0.002]], 0.0013);
      return rev(s, 0, 0, 0, ["rub", [0, r * 0.96], [r * 0.5, r], ...hq([[r * 0.62, r * 0.86]], []), [r * 0.62, r * 0.56], [r * 0.2, r * 0.5]], hq(10, 7), "z", { open: 1 });
    };
    /** Kleine Figur an Deck, h hoch: Rumpf, Kopf, Mütze. */
    const hand = (s, x, y, z, k = "suit", h = 0.05, cap = "white") => {
      const r = h * 0.12;
      rev(s, x, y, z, [k, [0, r * 0.8], ...hq([[h * 0.42, r * 0.95]], []), [h * 0.76, r * 1.2], [h * 0.83, r * 0.5], "skin", [h * 0.93, r * 0.68], cap, [h * 0.94, r * 0.86], [h, r * 0.6]], hq(6, 4));
      return s;
    };
    /** Kette aus flachen Gliedern entlang l. */
    const chain = (s, l, r = 0.0045, k = "tar") => {
      s.c(k);
      const S = [0];
      for (let i = 1; i < l.length; i++) S.push(S[i - 1] + hypot(...sub(l[i], l[i - 1])));
      const at = (t) => {
          let i = 1;
          while (i < l.length - 1 && S[i] < t) i++;
          return l[i - 1].map((v, c) => mix(v, l[i][c], (t - S[i - 1]) / (S[i] - S[i - 1])));
        },
        n = max(1, Math.floor(S[S.length - 1] / (r * 1.9)));
      for (let i = 0; i < n; i++) {
        const a = at((i * S[S.length - 1]) / n),
          b = at(((i + 1.35) * S[S.length - 1]) / n),
          d = unitv(sub(b, a)),
          u = unitv(cross(d, abs(d[1]) > 0.9 ? [1, 0, 0] : DIR.y)),
          v = cross(d, u),
          w = i % 2 ? u : v,
          q = i % 2 ? v : u,
          P = (e, f, g) => a.map((c, j) => mix(c, b[j], e) + w[j] * f * r * 0.62 + q[j] * g * r * 0.2);
        for (const g of [-1, 1]) s.plate([P(0, -1, g), P(0, 1, g), P(1, 1, g), P(1, -1, g)], q.map((c) => c * g));
        if (fein()) for (const g of [-1, 1]) s.plate([P(0, g, -1), P(0, g, 1), P(1, g, 1), P(1, g, -1)], w.map((c) => c * g));
      }
      return s;
    };
    /** Anker in der Klüse, im Rahmen der Bordwand. */
    const anchor = (s, h = 0.05) => {
      if (fein()) rev(s, 0, 0, 0, ["tar", [0, h * 0.24], [0.004, h * 0.2], [0.004, h * 0.12], "pit", [0.001, h * 0.11]], 8, "z");
      slab(s.c("tar"), 0, -h * 0.62, 0.005, h * 0.13, h * 0.64, h * 0.12);
      slab(s, 0, -h * 0.74, 0.006, h * 0.62, h * 0.16, h * 0.2, 0.72, 0.9);
      for (const e of [-1, 1]) s.side([[e * h * 0.22, -h * 0.66], [e * h * 0.36, -h * 0.68], [e * h * 0.32, -h * 0.16]], 0.003, 0.003 + h * 0.1);
      return s;
    };
    /** Rostläufer an der Bordwand (im Rahmen): schmaler Keil nach unten. */
    const streak = (s, w, h) => s.c("stain").plate([[-w / 2, 0, 0.0012], [w / 2, 0, 0.0012], [w * 0.16, -h, 0.0012], [-w * 0.1, -h * 0.94, 0.0012]], Z);
    // Ziffern und Buchstaben aus Balken: a oben, b rechts oben, c rechts unten, d unten, e links unten, f links oben, g Mitte,
    // dazu Schrägen: x von der Mitte nach rechts oben, y nach rechts unten
    const SEG = { K: "efxy", R: "abefgy", 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg", A: "abcefg", C: "adef", E: "adefg", F: "aefg", H: "bcefg", L: "def", P: "abefg", S: "afgcd", U: "bcdef", "-": "g" };
    /** Beschriftung im Rahmen (z nach außen), h hoch, Mitte bei (x, y); k = −1 auf der gespiegelten Seite. */
    const mark = (s, txt, x, y, h, k = 1, col = "white", z = 0.0014) => {
      const w = h * 0.56,
        t = h * 0.17,
        p = w + h * 0.24;
      s.c(col);
      [...txt].forEach((c, i) => {
        const o = (i - (txt.length - 1) / 2) * p,
          bar = (a, b, u, v) => s.plate([[a, b], [u, b], [u, v], [a, v]].map(([q, r]) => [x + (o + q) * k, y + r, z]), Z);
        for (const g of SEG[c] || "") {
          const a = w / 2,
            b = h / 2;
          if (g == "a") bar(-a, b - t, a, b);
          if (g == "d") bar(-a, -b, a, t - b);
          if (g == "g") bar(-a + t, -t / 2, a - t, t / 2);
          if (g == "b") bar(a - t, 0, a, b - t);
          if (g == "c") bar(a - t, t - b, a, 0);
          if (g == "f") bar(-a, 0, t - a, b - t);
          if (g == "e") bar(-a, t - b, t - a, 0);
          if (g == "x" || g == "y") {
            const e = g == "x" ? b : -b,
              q = [[t - a, -t * 0.3 * sign(e)], [a - t * 1.25, e], [a, e], [t - a + t * 0.6, t * 0.35 * sign(e)]];
            s.plate(q.map(([u, v]) => [x + (o + u) * k, y + v, z]), Z);
          }
        }
      });
      return s;
    };

    /** Bordflugzeug auf Schwimmern, Nase nach +x, die Schwimmer stehen auf y. */
    const float = (s, x, y, z) =>
      s.at([x, y, z], () => {
        s.tub([[0.092, 0.04, 0.013, 0.012], [0.07, 0.04, 0.0165, 0.0155], [0.01, 0.042, 0.0175, 0.0135], [-0.09, 0.047, 0.005, 0.004]], { n: hq(8, 6), paint: () => s.c("haze") && "haze" });
        s.c("glass").box(0.018, 0.054, 0, 0.046, 0.013, 0.014, { top: [0.6, 0.6] });
        s.mir(() => {
          s.wing([0.052, 0.008, 0.036, 0.008, 0.0045], [0.044, 0.014, 0.043, 0.125, 0.002], 0.8).wing([-0.07, -0.092, 0.05, 0.002, 0.0025], [-0.076, -0.092, 0.05, 0.042, 0.0015], 0.8);
          s.tub([[0.085, 0.008, 0.002, 0.002], [0.05, 0.004, 0.0065, 0.006], [-0.02, 0.005, 0.006, 0.0055], [-0.075, 0.01, 0.0015, 0.0015]].map((q) => q), { n: 5, paint: () => "haze2" });
        });
        s.wing([-0.066, -0.092, 0.05, 0, 0.0025], [-0.08, -0.094, 0.082, 0, 0.0015], 0.8, { fin: 1 });
        rev(s, 0.092, 0.04, 0, ["gun", [0, 0.013], [0.004, 0.005], [0.012, 0.002]], 6, "x");
        s.c("gun").box(0.1, 0.012, 0, 0.002, 0.056, 0.006);
      });

    // ---- Aufbauten ----
    /** Deckshaus auf halbem Umriss P: Wand in k, überstehendes Dach in v, o: { over, th, foot: Fußleiste } */
    const house = (s, P, y, h, k, v, { over = 0.006, th = 0.006, round = 1 } = {}) => {
      const Q = grow(P, over);
      return pile(s, [k, [y, P], [y + h - th, P], v, [y + h - th, Q], [y + h - th * 0.35, Q], [y + h, grow(P, over - th * 0.6)]], { round });
    };
    /** Brüstung um eine offene Plattform mit dem halben Umriss P: Wand k, innen und Boden in, t stark. */
    const parapet = (s, P, y, h, k, inn = "deck2", t = 0.003, floor = 0.002) =>
      pile(s, [k, [y, P], ...hq([[y + h - t * 0.4, P], [y + h, grow(P, -t * 0.4)]], [[y + h, P]]), [y + h, grow(P, -t)], inn, [y + floor, grow(P, -t)]], { round: 1 });
    /** Punkt und Richtung auf einem Linienzug [[x, z], …] beim Weg t. */
    const walk = (Q) => {
      const S = [0];
      for (let i = 1; i < Q.length; i++) S.push(S[i - 1] + hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1]));
      return {
        len: S[S.length - 1],
        at(t) {
          let i = 1;
          while (i < Q.length - 1 && S[i] < t) i++;
          const l = S[i] - S[i - 1] || 1,
            f = (t - S[i - 1]) / l,
            dx = (Q[i][0] - Q[i - 1][0]) / l,
            dz = (Q[i][1] - Q[i - 1][1]) / l;
          return [mix(Q[i - 1][0], Q[i][0], f), mix(Q[i - 1][1], Q[i][1], f), dx, dz];
        },
      };
    };
    /**
     * Brückenhaus mit umlaufendem Fensterband: Brüstung bis a, Glas bis b (Anteile der Höhe h), darüber Sturz und Dach in v.
     * Das Glas liegt zurück, dazwischen Pfosten etwa alle d.
     */
    const bridge = (s, P, y, h, k, v, { a = 0.42, b = 0.82, d = 0.018, in: e = 0.004, over = 0.008, th = 0.006, back = 1 } = {}) => {
      const G = grow(P, -e),
        Q = grow(P, over),
        y1 = y + h * a,
        y2 = y + h * b;
      pile(s, [k, [y, P], [y1 - e, P], [y1, G], "glass", [y2, G], k, [y2 + e, P], [y + h - th, P], v, [y + h - th, Q], [y + h - th * 0.35, Q], [y + h, grow(P, over - th * 0.6)]], { round: 1 });
      // Pfosten: Vorderkante bündig mit der Wand
      const W = walk([...P].reverse().concat(P.map(([x, z]) => [x, -z]))),
        n = max(3, Math.round(W.len / (d * hq(1, 2)))),
        w = 0.0022;
      s.c(k);
      for (let i = 0; i <= n; i++) {
        const [x, z, dx, dz] = W.at(mix(0.001, W.len - 0.001, i / n)),
          f = (u, q) => [x + dx * u - dz * q, 0, z + dz * u + dx * q],
          A = f(-w, 0),
          B = f(w, 0),
          c = f(-w, -e),
          g = f(w, -e),
          at = (p, t) => [p[0], t, p[2]];
        s.plate([at(A, y1 - e), at(A, y2 + e), at(B, y2 + e), at(B, y1 - e)], [-dz, 0, dx]);
        if (fein()) s.plate([at(A, y1), at(A, y2), at(c, y2), at(c, y1)], [-dx, 0, -dz]).plate([at(B, y1), at(B, y2), at(g, y2), at(g, y1)], [dx, 0, dz]);
      }
      return s;
    };
    /** Schornstein auf (x, y, z): oval, nach hinten geneigt, Band in v, schwarze Kappe mit Rost, Dampfrohr dahinter. */
    const funnel = (s, x, y, z, { l = 0.04, w = 0.028, h = 0.2, lean = 0.12, k = "haze", v = 0.7, band = [0.5, 0.78], pipe = 1 } = {}) => {
      const n = hq(12, 8),
        P = (g, t = 1) => ring("y", 0, 0, 0, 1, 0, n).slice(0, n / 2 + 1).map(([a, , b]) => [a * (l * t + g), max(0, b) * (w * t + g)]);
      s.push().move(x, y, z).turn("z", lean);
      pile(s, [k, ...hq([[-0.01, P(0.005)], [0.01, P(0)]], [[-0.01, P(0)]]), [h * band[0], P(0, 0.97)], v, ...hq([[h * band[0], P(0.0012, 0.97)], [h * band[1], P(0.0012, 0.95)]], []),
        [h * band[1], P(0, 0.95)], "tar", [h * 0.93, P(0, 0.94)], [h * 0.94, P(0.0045, 0.94)], [h, P(0.0045, 0.94)], [h, P(-0.002, 0.92)], "pit", [h * 0.9, P(-0.003, 0.9)]], { round: 1 });
      if (fein()) {
        s.c("gun");
        for (const e of [-0.5, 0, 0.5]) wire(s, [[e * l, h - 0.002, -w * 0.8], [e * l, h - 0.002, w * 0.8]], 0.0014);
        // Trittkranz unter der Kappe, Steigeisen
        ladder(s, [-l * 0.98, 0.01, w * 0.2], [-l * 0.95, h * 0.9, w * 0.2], max(0.01, l * 0.24), Z, "rail", max(0.017, l * 0.34));
      }
      if (pipe) for (const e of [-1, 1]) pole(s.c("dull"), [l * 0.86, 0, w * 0.62 * e], [l * 0.84, h * 1.03, w * 0.6 * e], 0.0036, 0.0036, 5);
      return s.pop();
    };
    /**
     * Geschützturm als zwei Teile: Haus (aim) und Rohre (recoil). l, w, h Haus · n Rohre im Abstand d, Radius r, Länge len ·
     * v Dach, k Wände · ears: Entfernungsmesser · more(s): eigene Zutaten auf dem Haus. Liefert die Mündungen für muz.
     */
    const turret = (part, at, { l, w, h, n = 1, d = 0, r, len, v = 0.8, k = "haze", ears = 0, up = 0.5, bag = "canvas2", nose = 0.26, more }) => {
      const b = h * 0.5,
        /** Halber Umriss: Stirn, Schulter, Flanke, Heck; g schrumpft und schiebt nach hinten. */
        P = (g, f = 0) => [[l * 0.5 - f, w * nose * g], [l * 0.27 - f * 0.7, w * 0.47 * g], [-l * 0.2, w * 0.5 * g], [-l * 0.42 + f * 0.2, w * 0.42 * g], [-l * 0.5 + f * 0.3, w * 0.24 * g]];
      const p = part("turret", { at, mv: "aim" }, (s) => {
        rev(s, 0, -0.004, 0, ["gun", [0, w * 0.44], [0.006, w * 0.44]], hq(14, 8), "y", { open: 1 });
        pile(s, [k, [0.002, P(0.96, l * 0.02)], [h * 0.12, P(1)], [h * up, P(1, l * 0.015)], [h * 0.9, P(0.88, l * 0.1)], v, [h * 0.9, P(0.9, l * 0.095)], [h, P(0.8, l * 0.13)]]);
        // Scharten der Rohre liegen auf der Stirn, auch wo sie sich nach hinten neigt
        s.c("pit");
        const face = (y) => l * (0.501 - (y < h * up ? 0.015 * (y / h - 0.12) / (up - 0.12) : mix(0.015, 0.1, (y / h - up) / (0.9 - up)))),
          Y = [b - r * 2.1, h * up, b + r * 2.3].filter((y, i, a) => i != 1 || (y > a[0] && y < a[2]));
        for (let i = 0; i < n; i++) for (let j = 1; j < Y.length; j++) {
          const z = (i - (n - 1) / 2) * d;
          s.plate([[face(Y[j - 1]), Y[j - 1], z - r * 1.6], [face(Y[j - 1]), Y[j - 1], z + r * 1.6], [face(Y[j]), Y[j], z + r * 1.6], [face(Y[j]), Y[j], z - r * 1.6]], DIR.x);
        }
        // Sehhauben, Luke, Griffe, Rückentür
        s.mir(() => {
          slab(s.c(k), l * 0.12, h * 0.97, w * 0.22, l * 0.09, h * 0.13, w * 0.1, 0.7, 0.9);
          s.c("glass").dec(l * 0.163, h * 1.03, w * 0.22, w * 0.07, h * 0.05, "x");
          if (ears) rev(s, -l * 0.18, h * 0.76, w * 0.42, [k, [0, h * 0.15], [w * 0.2, h * 0.13], "pit"], R(6), "z");
          if (fein()) {
            s.c("rail");
            wire(s, [[l * 0.02, h * 0.99, w * 0.37], [-l * 0.32, h * 0.99, w * 0.34]], 0.0011);
            ladder(s, [-l * 0.1, h * 0.05, w * 0.5], [-l * 0.1, h * 0.8, w * 0.47], 0.008, DIR.x);
          }
        });
        rev(s, -l * 0.2, h * 0.98, w * 0.12, [k, [0, w * 0.1], [h * 0.09, w * 0.1], [h * 0.12, w * 0.07]], 6);
        more && more(s);
      });
      const g = part("gun", { par: p, mv: "recoil" }, (s) => {
        for (let i = 0; i < n; i++) {
          const z = (i - (n - 1) / 2) * d,
            x = l * 0.4;
          rev(s, x, b, z, [bag, [0, r * 2.1], [len * 0.09, r * 1.9], ...hq([[len * 0.11, r * 1.45]], []), "gun", [len * 0.12, r * 1.3], ...hq([[len * 0.42, r * 1.15], [len * 0.43, r * 0.95]], []), [len * 0.93, r * 0.78],
            [len * 0.94, r * 0.98], [len, r * 0.98], "pit", ...hq([[len, r * 0.6], [len - r, r * 0.5]], [])], hq(8, 6), "x");
        }
      });
      return Array.from({ length: n }, (_, j) => [g, l * 0.4 + len, b, (j - (n - 1) / 2) * d]);
    };
    /** Zwillingsflak im offenen Stand (fest eingebaut), zeigt nach +x. */
    const flak = (s, x, y, z, r = 0.036, yaw = 0, k = "haze") =>
      s.at([x, y, z], () => {
        rev(s, 0, 0, 0, [k, [0, r * hq(0.7, 0.9)], ...hq([[0.006, r]], []), [0.024, r], [0.024, r * 0.88], "deck2", [0.004, r * 0.86]], hq(8, 6));
        slab(s.c("gun"), 0, 0.004, 0, 0.02, 0.026, 0.016, 0.8, 0.8);
        s.push().move(0.004, 0.026, 0).turn("z", 0.42);
        for (const e of [-1, 1]) fein() ? rev(s, 0, 0, e * 0.006, ["dull", [0, 0.0036], [0.022, 0.0034], [0.022, 0.002], [0.058, 0.0022]], 4, "x") : wire(s.c("dull"), [[0, 0, e * 0.006], [0.058, 0, e * 0.006]], 0.0026);
        slab(s.c("haze2"), 0.012, -0.012, 0, 0.003, 0.028, 0.034).pop();
      }, yaw);
    /** Zwillingsgeschütz der Mittelartillerie, fest, zeigt um yaw nach außen. */
    const dual = (s, x, y, z, yaw = 0, k = "haze", v = 0.7, g = 1) =>
      s.at([x, y, z], () => {
        const P = [[0.036, 0.018], [0.018, 0.029], [-0.024, 0.029], [-0.036, 0.018]].map((p) => p.map((q) => q * g));
        rev(s, 0, 0, 0, ["haze2", [0, 0.034 * g], [0.006, 0.034 * g]], hq(10, 7));
        pile(s, [k, [0.006, P], [0.024 * g, grow(P, -0.001)], [0.036 * g, grow(P, -0.005 * g)], v, [0.041 * g, grow(P, -0.01 * g)]]);
        s.push().move(0.024 * g, 0.021 * g, 0).turn("z", 0.16);
        for (const e of [-1, 1]) rev(s, 0, 0, e * 0.011 * g, ["canvas2", [0, 0.0085 * g], ...hq([[0.012 * g, 0.006 * g]], []), "dull", [0.014 * g, 0.0048 * g], [0.09 * g, 0.0034 * g], ...hq(["pit"], [])], 4, "x");
        s.pop();
      }, yaw);
    /** Drehradar: gewölbtes Gitter auf Zapfen, davor der Strahler. */
    const scanner = (part, x, y, z, w = 0.12, h = 0.035, sp = 1.5) =>
      part("radar", { at: [x, y, z], mv: "spin", sp }, (s) => {
        const n = fein() ? 6 : 4,
          P = (i, t, e = 0) => {
            const a = (i / n - 0.5) * 2;
            return [0.012 + w * 0.16 * a * a + e + (t - 0.5) * (t - 0.5) * h * 0.5, 0.012 + t * h, a * w * 0.5];
          };
        rev(s, 0, -0.012, 0, ["gun", [0, 0.008], [0.016, 0.0075], [0.018, 0.005], [0.03, 0.004]], R(6));
        s.soft(() => {
          for (let i = 0; i < n; i++) for (const [t, u] of [[0, 0.5], [0.5, 1]]) {
            s.c("haze").plate([P(i, t), P(i + 1, t), P(i + 1, u), P(i, u)], DIR["-x"]);
            s.c("haze2").plate([P(i, t, 0.002), P(i + 1, t, 0.002), P(i + 1, u, 0.002), P(i, u, 0.002)], DIR.x);
          }
        });
        s.c("white");
        for (const t of [0, 1]) wire(s, steps(0, n, n).map((i) => P(i, t, 0.001)), 0.0016);
        for (const i of [0, n]) wire(s, [P(i, 0, 0.001), P(i, 1, 0.001)], 0.0016);
        s.c("gun");
        wire(s, [[0.004, 0.01, 0], [w * 0.34, h * 0.5 + 0.004, 0]], 0.0018);
        s.box(w * 0.34, h * 0.36, 0, 0.007, 0.016, 0.012);
      });
    /** Flagge am Mast oder Stock bei (x, y, z): weht nach hinten, l lang und h hoch, in Spielerfarbe mit weißem Streifen. */
    const ensign = (part, x, y, z, l = 0.13, h = 0.075) =>
      part("flag", { at: [x, y, z], two: 1 }, (s) => {
        const n = fein() ? 6 : 3;
        for (let i = 0; i < n; i++) for (const [a, b, w] of [[0, 0.34, 0], [0.34, 0.66, 235], [0.66, 1, 0]])
          s.col([200, w, 0], "flag").plate([[(-l * i) / n, -h * a, 0], [(-l * i) / n, -h * b, 0], [(-l * (i + 1)) / n, -h * b, 0], [(-l * (i + 1)) / n, -h * a, 0]], Z);
      }, { ao: 0 });

    // ---- Hangar: Zellen, Tragflächen, Luftschrauben ----
    C.belly = ["#aab1b2"]; // Unterseiten der Flugzeuge
    /**
     * Stromlinienkörper entlang x, alle Maße als Zahl oder [[x, Wert], …]: y Mitte, up und lo halbe Höhe nach oben und unten,
     * w halbe Breite, e Eckigkeit (1 rund … 0.5 kastig, über 1 spitz), el dasselbe unten. at(x, a, k): Punkt am Winkel a (0 rechts,
     * PI/2 oben), um k abgehoben.
     */
    const cell = ({ y = 0, up, lo = up, w, e = 1, el = e }) => {
      const f = { y, up, lo, w, e, el };
      for (const k in f) f[k] = spl(typeof f[k] == "number" ? f[k] : [...f[k]].sort((a, b) => a[0] - b[0]));
      const at = (x, a, k = 0) => {
        const c = cos(a),
          d = sin(a),
          q = d > 0 ? f.e(x) : f.el(x),
          h = d > 0 ? f.up(x) : f.lo(x),
          b = f.w(x),
          p = [x, f.y(x) + sign(d) * abs(d) ** q * h, sign(c) * abs(c) ** q * b];
        if (!k) return p;
        const n = [(sign(d) * abs(d) ** (2 - q)) / h, (sign(c) * abs(c) ** (2 - q)) / b],
          l = hypot(...n) || 1;
        return [x, p[1] + (n[0] / l) * k, p[2] + (n[1] / l) * k];
      };
      return {
        ...f,
        at,
        /** Winkel, an dem die rechte Seite bei x die Höhe y hat. */
        a(x, y) {
          const d = y - f.y(x),
            r = min(1, abs(d) / (d > 0 ? f.up(x) : f.lo(x)));
          return sign(d) * Math.asin(r ** (1 / (d > 0 ? f.e(x) : f.el(x))));
        },
        /** Führt g in einem Rahmen auf der rechten Seite bei (x, y) aus: x voraus, y nach oben, z nach außen. */
        on(s, x, y, g) {
          const a = this.a(x, y),
            p = at(x, a),
            q = at(x, a + 0.05),
            v = at(x + 0.01, a),
            r = at(x - 0.01, a);
          s.push().move(...p).turn("y", Math.atan2(v[2] - r[2], 0.02)).turn("x", Math.atan2(q[2] - p[2], q[1] - p[1]));
          g(s);
          return s.pop();
        },
      };
    };
    /** Haut einer Zelle B über die Stellen X (vorn nach hinten), n Felder rundum; paint(x, a, i, j): Farbe des Felds, nichts = offen. */
    const skin = (s, B, X, n, paint, { cap = 1, from = 0, arc = TAU } = {}) => {
      const f = typeof paint == "function" ? paint : () => paint,
        A = (j) => from + (j / n) * arc;
      s.soft(() => {
        for (let i = 1; i < X.length; i++)
          for (let j = 0; j < n; j++) {
            const a = A(j + 0.5),
              c = f((X[i - 1] + X[i]) / 2, a, i - 1, j);
            if (c == null) continue;
            const q = [B.at(X[i - 1], A(j)), B.at(X[i - 1], A(j + 1)), B.at(X[i], A(j + 1)), B.at(X[i], A(j))].filter((p, k, l) => hypot(...sub(p, l[(k + 1) % 4])) > 1e-5);
            if (q.length > 2) s.c(c).plate(q, [0, sin(a), cos(a)]);
          }
      });
      if (cap)
        for (const [x, d, i] of [[X[0], DIR.x, 0], [X[X.length - 1], DIR["-x"], X.length - 2]]) {
          const c = f(x, 0, i, -1);
          if (B.w(x) > 1e-4 && c != null) s.c(c).plate(steps(0, n - 1, n - 1).map((j) => B.at(x, A(j))), d);
        }
      return s;
    };
    /** Flaches Band auf der Haut durch [[x, a], …], w breit, um k abgehoben: Spanten, Nähte, Streifen, Kanzelrahmen. */
    const strap = (s, B, L, w, k = 0.0012) => {
      const P = L.map(([x, a]) => B.at(x, a, k)),
        E = P.map((p, i) => {
          const t = unitv(sub(P[min(i + 1, P.length - 1)], P[max(0, i - 1)])),
            b = unitv(cross(t, sub(B.at(L[i][0], L[i][1], k + 0.01), p)));
          return [p.map((v, j) => v + (b[j] * w) / 2), p.map((v, j) => v - (b[j] * w) / 2)];
        });
      for (let i = 1; i < P.length; i++) s.plate([E[i - 1][0], E[i][0], E[i][1], E[i - 1][1]], sub(B.at(L[i][0], (L[i][1] + L[i - 1][1]) / 2, 0.01), B.at(L[i][0], (L[i][1] + L[i - 1][1]) / 2)));
      return s;
    };
    /** Bogen [[x, a], …] bei fester Stelle x von a0 bis a1. */
    const hoop = (x, a0, a1, n = 6) => steps(a0, a1, n).map((a) => [x, a]);
    /**
     * Tragfläche rechts aus Rippen [z, x der Nase, Tiefe, y, Dicke], innen nach außen, mit rundem Profil. k oben, u unten, tip Ende ·
     * band: [[t0, t1, Farbe], …] Streifen über die Tiefe · cut: [[t0, t1], …] Ruder ab dem Anteil hinge der Tiefe · seam: Nähte quer.
     * fin: Seitenflosse, dann ist z die Höhe und y der Versatz zur Seite. Liefert on(x, z, k): Punkt der Oberseite.
     */
    const foil = (s, R, { k = 0.6, u = "belly", tip = k, band = [], cut = [], hinge = 0.72, seam = [], fin = 0, lean = 0.62, n } = {}) => {
      const z0 = R[0][0],
        l = R[R.length - 1][0] - z0,
        rib = (t) => {
          const z = z0 + t * l;
          let i = 1;
          while (i < R.length - 1 && R[i][0] < z - 1e-7) i++;
          const f = (z - R[i - 1][0]) / (R[i][0] - R[i - 1][0]);
          return R[i - 1].map((v, j) => mix(v, R[i][j], f));
        },
        /** Halbe Dicke des Profils an der Tiefe c (0 … 1), Anteil der Dicke. */
        H = (c) => 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1015 * c ** 4) * 1.02,
        P = (t, c, e, k = 0) => {
          const [z, x, d, y, q] = rib(t),
            h = q * 2 * H(c) * (e > 0 ? lean : 1 - lean) * e + k * e;
          return fin ? [x - c * d, z, y + h] : [x - c * d, y + h, z];
        },
        T = [...new Set([...R.map((r) => (r[0] - z0) / l), ...band.flatMap(([a, b]) => [a, b])])].sort((a, b) => a - b).filter((t, i, a) => !i || t - a[i - 1] > 1e-6),
        CC = n == 2 ? [0, 0.35, 1] : n == 1 ? [0, 1] : hq([0, 0.012, 0.07, 0.3, hinge, 1], [0, 0.02, 0.3, 1]),
        up = fin ? DIR.z : DIR.y,
        dn = up.map((v) => -v),
        col = (t) => (band.find(([a, b]) => t > a && t < b) || [0, 0, k])[2];
      s.soft(() => {
        for (let i = 1; i < T.length; i++) {
          const [a, b] = [T[i - 1], T[i]];
          for (let j = 1; j < CC.length; j++) {
            const [c, d] = [CC[j - 1], CC[j]];
            s.c(col((a + b) / 2)).plate([P(a, c, 1), P(b, c, 1), P(b, d, 1), P(a, d, 1)], j == 1 && n != 1 ? up.map((v, q) => v + (q ? 0 : 2)) : up);
            s.c(fin ? col((a + b) / 2) : u).plate([P(a, c, -1), P(b, c, -1), P(b, d, -1), P(a, d, -1)], j == 1 && n != 1 ? dn.map((v, q) => v + (q ? 0 : 2)) : dn);
          }
        }
      });
      const e = CC.slice(1, -1);
      s.c(tip).plate([P(1, 0, 1), ...e.map((c) => P(1, c, 1)), P(1, 1, 1), ...[...e].reverse().map((c) => P(1, c, -1))], fin ? DIR.y : DIR.z);
      // Fugen der Ruder und Blechstöße, dunkel und knapp über der Haut
      const line = (a, b, w, e) => {
        const d = sub(P(b[0], b[1], e, 0.0009), P(a[0], a[1], e, 0.0009)),
          q = unitv(cross(d, up)).map((v) => (v * w) / 2);
        s.plate([P(a[0], a[1], e, 0.0009).map((v, i) => v + q[i]), P(b[0], b[1], e, 0.0009).map((v, i) => v + q[i]), P(b[0], b[1], e, 0.0009).map((v, i) => v - q[i]), P(a[0], a[1], e, 0.0009).map((v, i) => v - q[i])], e > 0 ? up : dn);
      };
      s.c("seam");
      for (const e of fin ? [1, -1] : [1]) for (const [a, b] of cut) {
        line([a, hinge], [b, hinge], hq(0.0022, 0.003), e);
        if (fein()) for (const t of [a, b]) line([t, hinge], [t, 0.99], 0.0016, e);
      }
      if (fein()) for (const t of seam) for (const [c, d] of [[0.07, 0.3], [0.3, hinge]]) line([t, c], [t, d], 0.0011, 1);
      return {
        at: P,
        on(x, z, k = 0.0016) {
          const t = (z - z0) / l,
            r = rib(max(0, min(1, t)));
          return P(max(0, min(1, t)), max(0.001, min(1, (r[1] - x) / r[2])), 1, k);
        },
      };
    };
    C.seam = ["#23282b"];
    /** Hoheitszeichen: helle Scheibe mit Kern in Spielerfarbe. put(u, v, k): Punkt der Fläche im Abstand (u, v) von der Mitte, k darüber. */
    const emblem = (s, put, r, d = DIR.y, n = hq(12, 8)) => {
      for (const [c, q, k] of [["white", 1, 0.0012], [0.2, 0.74, 0.002], ["white", 0.36, 0.0028]])
        s.c(c).plate(ring("y", 0, 0, 0, r * q, 0, n).map(([a, , b]) => put(a, b, k)), d);
      return s;
    };
    /** Positionslampe: links (k < 0) rot, rechts grün. */
    const beacon = (s, x, y, z, k, r = 0.007) => slab(s.col(k < 0 ? "#ff5a3c" : "#5dff8a", "lamp"), x, y - r / 2, z, r * 1.6, r, r);
    /** Lenkrakete oder Bombe entlang x, Mitte (x, y, z): Spitze, Leitflossen kreuzweise. */
    const shot = (s, x, y, z, l, r, k = "white", tip = "gun", fins = 1.9) => {
      rev(s, x, y, z, [k, [-l / 2, r * 0.8], ...hq([[-l * 0.44, r]], []), [l * 0.28, r], tip, [l * 0.28, r], [l * 0.42, r * 0.62], [l / 2, r * 0.1]], hq(8, 5), "x", { both: 1 });
      for (let i = 0; i < 4; i++) {
        const a = PI / 4 + (i * PI) / 2,
          p = (u, q) => [x + u * l, y + sin(a) * q * r, z + cos(a) * q * r];
        s.c("gun").plate([p(-0.47, 0.8), p(-0.28, 0.8), p(-0.4, fins), p(-0.5, fins)], [0, cos(a), -sin(a)], 1);
      }
      return s;
    };
    /**
     * Blätter um y (ax "x": nach vorn, "z": zur Seite): n Stück von r0 bis r1, Tiefe c, Verwindung tw innen, Spitze in tip.
     * droop: so weit hängen die Spitzen.
     */
    const blades = (s, n, r0, r1, { c = 0.04, tw = 0.25, t = 0.004, k = "blade", tip = "haz", root = 0.5, ax = "y", droop = 0, a0 = 0 } = {}) => {
      const L = r1 - r0,
        S = [[0, root, 1.4], [0.14, 1, 1.1], ...hq([[0.55, 1, 0.8]], []), [0.93, 0.96, 0.6], [1, 0.86, 0.5]],
        W = { y: (x, y, z) => [x, y, z], x: (x, y, z) => [y, x, z], z: (x, y, z) => [x, z, y] }[ax];
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * TAU,
          P = ([u, w, q], e, f) => {
            const r = r0 + u * L,
              v = tw * (1 - u) + 0.08,
              x = (e * c * w) / 2,
              h = f * t * q * 0.5,
              [p, y] = [x * cos(v) - h * sin(v), x * sin(v) + h * cos(v) - droop * u * u];
            return W(cos(a) * r - sin(a) * p, y, sin(a) * r + cos(a) * p);
          },
          up = W(0, 1, 0);
        s.soft(() => {
          for (let j = 1; j < S.length; j++) {
            s.c(j == S.length - 1 ? tip : k);
            for (const f of [1, -1]) for (const [e, g] of hq([[-1, -0.3], [-0.3, 1]], [[-1, 1]])) {
              const E = (e) => (abs(e) == 1 ? 0 : f);
              s.plate([P(S[j - 1], e, E(e) || (fein() ? 0 : f)), P(S[j - 1], g, E(g) || (fein() ? 0 : f)), P(S[j], g, E(g) || (fein() ? 0 : f)), P(S[j], e, E(e) || (fein() ? 0 : f))], up.map((v) => v * f));
            }
          }
        });
      }
      return s;
    };
    C.blade = ["#3c4144"];
    /** Rad um z. */
    const wheel = (s, x, y, z, r, w = r * 0.6, hub = "haze2") =>
      rev(s, x, y, z, ["rub", ...hq([[-w / 2, r * 0.82]], []), [-w * 0.3, r], [w * 0.3, r], [w / 2, r * 0.82], [w / 2, r * 0.55], hub, [w * 0.4, r * 0.5]], hq(10, 7), "z", { both: 1 });
    /** Kleiner Düsenjäger auf Deck bei (x, y, z), wie der große: Delta, Doppelleitwerk. fold: Flügelspitzen hoch, open: Kanzel offen. */
    const jet = (s, x, y, z, yaw, { fold = 0, v = 0.85, open = 0 } = {}) =>
      s.at([x, y, z], () => {
        const B = cell({ y: [[0.11, 0.024], [0.04, 0.027], [-0.095, 0.028]], up: [[0.112, 0.001], [0.08, 0.007], [0.03, 0.013], [-0.04, 0.0125], [-0.095, 0.0095]], w: [[0.112, 0.001], [0.08, 0.007], [0.03, 0.0125], [-0.02, 0.018], [-0.095, 0.0125]], e: 0.85 });
        skin(s, B, hq([0.112, 0.08, 0.045, 0.005, -0.05, -0.095], [0.112, 0.06, 0, -0.095]), hq(8, 6), (x, a) => (x > 0.09 ? "gun" : sin(a) < -0.3 ? "belly" : v * 0.75));
        s.push().move(0.045, 0.036, 0);
        if (open) s.turn("z", 0.5);
        pile(s, ["glass", [0, [[0.032, 0.002], [0.012, 0.0085], [-0.022, 0.006]]], [0.011, [[0.008, 0.001], [0.002, 0.0045], [-0.02, 0.002]]]], { round: 1 }).pop();
        rev(s, -0.095, 0.028, 0, ["gun", [0, 0.0105], [-0.013, 0.0085], "pit", [-0.008, 0.007]], hq(8, 6), "x");
        s.mir(() => {
          foil(s, [[0.014, 0.035, 0.1, 0.026, 0.006], [fold ? 0.052 : 0.092, fold ? 0.0 : -0.04, fold ? 0.062 : 0.022, 0.025, 0.003]], { k: v, n: hq(2, 1) });
          if (fold) s.push().move(0, 0.026, 0.052).turn("x", -1.25) && foil(s, [[0, 0, 0.062, 0, 0.004], [0.04, -0.04, 0.022, 0, 0.002]], { k: v, u: v, n: 1 }) && s.pop();
          foil(s, [[0.012, -0.075, 0.034, 0.028, 0.003], [0.042, -0.1, 0.016, 0.028, 0.002]], { k: v * 0.8, n: 1 });
          foil(s, [[0.034, -0.05, 0.036, 0.01, 0.003], [0.068, -0.079, 0.018, 0.018, 0.002]], { k: v, fin: 1, n: 1 });
          s.c("gun");
          wire(s, [[-0.02, 0.022, 0.012], [-0.022, 0.004, 0.016]], 0.0018);
          s.box(-0.022, 0, 0.0165, 0.012, 0.011, 0.005);
        });
        wire(s.c("dull"), [[0.06, 0.02, 0], [0.062, 0.004, 0]], 0.0018).box(0.062, 0, 0, 0.01, 0.009, 0.005);
      }, yaw);

    // ---- Luft ----
    // Kampfhubschrauber: schmal, gestufte Kanzel, Stummelflügel voller Raketen, Radarkuppel über dem Rotorkopf
    M.H = (part) => {
      const B = cell({
          y: [[0.5, 0.135], [0.3, 0.152], [0, 0.178], [-0.22, 0.2], [-0.62, 0.234]],
          up: [[0.502, 0.002], [0.49, 0.015], [0.45, 0.031], [0.34, 0.05], [0.2, 0.064], [0.04, 0.08], [-0.14, 0.078], [-0.25, 0.047], [-0.36, 0.034], [-0.62, 0.02]],
          lo: [[0.502, 0.002], [0.49, 0.015], [0.45, 0.032], [0.34, 0.052], [0.15, 0.08], [-0.06, 0.084], [-0.2, 0.06], [-0.32, 0.036], [-0.62, 0.018]],
          w: [[0.502, 0.002], [0.49, 0.014], [0.45, 0.03], [0.34, 0.045], [0.2, 0.055], [0.02, 0.07], [-0.14, 0.066], [-0.25, 0.04], [-0.36, 0.029], [-0.62, 0.015]],
          e: [[0.5, 1], [0.4, 0.85], [0.1, 0.7], [-0.15, 0.74], [-0.35, 0.95], [-0.62, 1]],
        }),
        // Kanzeln: vorn der Schütze, dahinter und höher der Pilot
        F = cell({ y: 0.168, up: [[0.432, 0.002], [0.4, 0.018], [0.34, 0.044], [0.27, 0.06], [0.205, 0.062]], w: [[0.432, 0.004], [0.4, 0.02], [0.34, 0.033], [0.205, 0.042]], e: 0.75 }),
        G = cell({ y: 0.19, up: [[0.24, 0.032], [0.19, 0.066], [0.11, 0.08], [0.02, 0.074], [-0.06, 0.045]], w: [[0.24, 0.036], [0.17, 0.045], [0.02, 0.046], [-0.06, 0.036]], e: 0.75 }),
        X = hq([0.5, 0.488, 0.45, 0.4, 0.33, 0.25, 0.17, 0.09, 0.01, -0.07, -0.13, -0.19, -0.25, -0.32, -0.39, -0.45, -0.54, -0.62], [0.5, 0.46, 0.37, 0.24, 0.08, -0.07, -0.17, -0.27, -0.39, -0.45, -0.62]);
      part("body", (s) => {
        skin(s, B, X, hq(14, 10), (x, a) => (x > 0.455 ? "gun" : x < -0.39 && x > -0.45 ? "white" : sin(a) < -0.55 ? "haze2" : x < -0.45 ? 0.75 : 0.5));
        for (const [K, q, t] of [[F, [0.432, 0.4, 0.34, 0.27, 0.205], [0.34, 0.272]], [G, [0.24, 0.19, 0.11, 0.02, -0.06], [0.19, 0.105, 0.02]]]) {
          skin(s, K, q, hq(8, 6), "glass", { from: 0, arc: PI });
          s.c(0.1);
          for (const x of t) strap(s, K, hoop(x, 0, PI, hq(8, 6)), 0.007);
          for (const a of [0.3, 0.7]) strap(s, K, q.slice(hq(0, 1)).map((x) => [x, a * PI]), 0.0055);
          strap(s, K, hoop(q[q.length - 1] + 0.004, 0, PI, hq(8, 6)), 0.009, 0.0016);
        }
        // Verkleidung des Getriebes, Mast mit Taumelscheibe, darüber die Radarkuppel
        const K = cell({ y: 0.25, up: [[0.1, 0.008], [0.05, 0.036], [-0.05, 0.05], [-0.17, 0.036], [-0.28, 0.004]], lo: 0.02, w: [[0.1, 0.02], [0.03, 0.046], [-0.12, 0.046], [-0.28, 0.018]], e: 0.75 });
        skin(s, K, hq([0.1, 0.06, 0, -0.07, -0.14, -0.21, -0.28], [0.1, 0.04, -0.07, -0.18, -0.28]), hq(8, 6), 0.8, { from: 0, arc: PI });
        rev(s, -0.02, 0.29, 0, ["gun", [0, 0.026], [0.03, 0.018], [0.045, 0.016], [0.045, 0.031], [0.053, 0.031], [0.053, 0.012], "steel", [0.13, 0.0095]], hq(10, 7));
        rev(s, -0.02, 0.418, 0, ["haze2", [0, 0.012], [0.004, 0.03], 0.9, [0.014, 0.05], [0.03, 0.054], "white", [0.034, 0.053], 0.9, [0.034, 0.053], [0.048, 0.036], [0.054, 0.012]], hq(16, 10));
        s.mir((_, k) => {
          // Triebwerke: Einlauf mit Lippe, Auspuff nach außen gedreht
          rev(s, -0.055, 0.262, 0.083, ["pit", [-0.15, 0.021], "steel", [-0.172, 0.031], [-0.13, 0.036], 0.62, [-0.13, 0.038], [-0.05, 0.045], [0.06, 0.044], ...hq([[0.095, 0.039]], []), "haze2", [0.095, 0.039], [0.108, 0.033], "pit", [0.09, 0.024]], hq(12, 8), "x", { both: 1 });
          rev(s, -0.055, 0.262, 0.083, ["gun", [0.085, 0.012], [0.115, 0.001]], 6, "x");
          if (fein()) {
            s.c("seam");
            for (let i = 0; i < 4; i++) s.at([-0.075 - i * 0.012, 0.262, 0.1285], () => s.dec(0, 0, 0, 0.004, 0.026, "z"));
          }
          // Stummelflügel mit Behälter, Panzerraketen und Lampe
          foil(s, [[0.05, 0.075, 0.15, 0.188, 0.02], [0.29, 0.03, 0.1, 0.172, 0.013]], { k: 0.8, band: [[0.66, 0.74, "white"]], cut: [[0.2, 0.62]] });
          slab(s.c("gun"), -0.035, 0.138, 0.158, 0.09, 0.045, 0.012);
          rev(s, -0.03, 0.115, 0.158, ["haze2", [-0.135, 0.024], "mil", [-0.128, 0.034], [0.085, 0.035], "white", [0.085, 0.0352], [0.1, 0.0352], "mil", [0.112, 0.032], "pit"], hq(12, 8), "x", { both: 1 });
          s.c("brass");
          for (let i = 0; i < hq(7, 3); i++) {
            const a = (i / hq(6, 3)) * TAU,
              r = i == 6 ? 0 : 0.0205;
            s.plate(ring("x", 0.0835, 0.115 + sin(a) * r, 0.158 + cos(a) * r, 0.0065, 0, hq(6, 4)), DIR.x);
          }
          slab(s.c("gun"), -0.02, 0.146, 0.256, 0.1, 0.028, 0.009);
          for (const [y, z] of [[0.139, 0.24], [0.139, 0.272], [0.106, 0.24], [0.106, 0.272]]) shot(s, -0.02, y, z, 0.16, 0.0095, "white", y > 0.12 ? "gun" : "haz");
          beacon(s, -0.02, 0.172, 0.293, k);
          // Kufen an gebogenen Streben, Tritt
          s.c("gun");
          s.soft(() => s.tube([[0.315, 0.056, 0.118], [0.295, 0.024, 0.118], [0.25, 0.0095, 0.118], [-0.2, 0.0095, 0.118], [-0.235, 0.014, 0.118]], 0.009, hq(6, 4)));
          for (const x of [0.17, -0.08]) s.soft(() => s.tube([[x, 0.105, 0.045], [x + 0.002, 0.075, 0.092], [x + 0.004, 0.014, 0.118]], 0.0075, hq(6, 4)));
          wire(s, [[0.06, 0.13, 0.06], [0.06, 0.07, 0.098], [0.095, 0.07, 0.098], [0.095, 0.13, 0.056]], 0.003);
          // Höhenleitwerk mit Endscheiben, Nummer, Hoheitszeichen am Triebwerk
          foil(s, [[0.012, -0.465, 0.085, 0.232, 0.01], [0.15, -0.485, 0.06, 0.232, 0.007]], { k: 0.8, cut: [[0.1, 0.95]] });
          foil(s, [[0.2, -0.475, 0.06, 0.152, 0.005], [0.275, -0.505, 0.045, 0.158, 0.004]], { k: 0.8, fin: 1, n: 2 });
          B.on(s, -0.32, 0.214, () => mark(s, "12", 0, 0, 0.032, k));
          s.at([-0.01, 0.263, 0.1285], () => emblem(s, (u, v, q) => [u, v, q - 0.001 - abs(v) * 0.22], 0.022, DIR.z, hq(10, 8)));
          if (fein()) {
            s.c("seam");
            strap(s, B, [[0.2, 0.2], [0.2, -0.55], [0.06, -0.55], [0.06, 0.2]], 0.0016);
            strap(s, B, hoop(-0.055, -1, 0.7, 5), 0.0016);
            strap(s, B, [[-0.12, 0.1], [-0.36, 0.1]], 0.0013);
          }
        });
        if (fein()) for (const x of [0.33, -0.19, -0.25]) strap(s.c("seam"), B, hoop(x, -1.3, 4.45, 14), 0.0015);
        // Seitenflosse, Sporn, Antennen, Lampe
        foil(s, [[0.24, -0.475, 0.135, 0, 0.018], [0.3, -0.515, 0.115, 0, 0.016], [0.405, -0.585, 0.08, 0, 0.01]], { k: 0.85, fin: 1, cut: [[0.25, 0.9]], band: [[0.62, 0.8, "white"]] });
        foil(s, [[0.225, -0.5, 0.1, 0, 0.012], [0.145, -0.57, 0.05, 0, 0.007]], { k: 0.4, fin: 1, n: 2 });
        s.col("#ff5a3c", "lamp").box(-0.625, 0.407, 0, 0.014, 0.01, 0.01);
        s.c("tar");
        wire(s, [[-0.24, 0.245, 0.012], [-0.33, 0.345, 0.014]], 0.0014);
        wire(s, [[-0.06, 0.1, 0], [-0.11, 0.02, 0]], 0.0014);
        foil(s, [[0.28, 0.0, 0.03, 0, 0.004], [0.32, -0.012, 0.018, 0, 0.003]], { k: "white", fin: 1, n: 1 });
        // Bugsensor, Kinnkanone in Lafette
        rev(s, 0.478, 0.098, 0, ["gun", [0, 0.014], [0.006, 0.022], [0.044, 0.022], [0.05, 0.014]], hq(10, 7));
        s.c("glass").dec(0.5005, 0.12, 0, 0.022, 0.026, "x");
        rev(s, 0.31, 0.066, 0, ["gun", [0, 0.012], [0.01, 0.028], [0.034, 0.032], [0.044, 0.024]], hq(12, 8));
        rev(s, 0.31, 0.084, 0, ["steel", [0.02, 0.012], [0.05, 0.011], "gun", [0.05, 0.0062], [0.118, 0.0052], [0.119, 0.0085], [0.138, 0.0085], "pit"], hq(8, 6), "x");
      });
      part("rotor", { at: [-0.02, 0.392, 0], mv: "spin", sp: 22 }, (s) => {
        rev(s, 0, -0.014, 0, ["gun", [0, 0.018], [0.006, 0.036], [0.018, 0.036], [0.026, 0.02]], hq(12, 8));
        for (let i = 0; i < 4; i++) {
          s.push().turn("y", (i / 4) * TAU);
          rev(s, 0, -0.002, 0, ["steel", [0.028, 0.011], [0.075, 0.009], "gun", [0.075, 0.013], [0.092, 0.012]], hq(6, 5), "x");
          if (fein()) wire(s.c("rail"), [[0.028, -0.05, 0.02], [0.066, -0.004, 0.018]], 0.0028);
          s.pop();
        }
        blades(s, 4, 0.085, 0.47, { c: 0.04, tw: 0.14, t: 0.006, droop: 0.012, tip: "haz" });
      });
      part("tailrotor", { at: [-0.6, 0.345, 0.026], mv: "spin", ax: [0, 0, 1], sp: 30 }, (s) => {
        rev(s, 0, 0, -0.022, ["gun", [0, 0.009], [0.018, 0.012], [0.03, 0.006]], 7, "z");
        blades(s, 4, 0.008, 0.095, { c: 0.02, tw: 0.2, t: 0.004, ax: "z" });
      });
      return { alt: 0.95, muz: [[0, 0.09, 0.115, 0.158], [0, 0.09, 0.115, -0.158]] };
    };

    // Transporthubschrauber: langer kastiger Rumpf, zwei große Rotoren hintereinander, offene Heckrampe
    M.U = (part) => {
      const B = cell({
          y: [[0.54, 0.15], [0.45, 0.172], [0.3, 0.185], [-0.52, 0.19]],
          up: [[0.542, 0.002], [0.53, 0.028], [0.49, 0.062], [0.43, 0.094], [0.35, 0.113], [-0.26, 0.115], [-0.42, 0.098], [-0.52, 0.07]],
          lo: [[0.542, 0.002], [0.53, 0.03], [0.49, 0.062], [0.4, 0.1], [0.3, 0.115], [-0.18, 0.115], [-0.3, 0.09], [-0.42, 0.046], [-0.52, 0.01]],
          w: [[0.542, 0.004], [0.53, 0.034], [0.49, 0.068], [0.42, 0.095], [0.33, 0.108], [-0.3, 0.108], [-0.42, 0.098], [-0.52, 0.08]],
          e: [[0.54, 1], [0.48, 0.8], [0.38, 0.58], [0.2, 0.5], [-0.3, 0.5], [-0.52, 0.6]],
        }),
        X = hq([0.54, 0.53, 0.505, 0.47, 0.43, 0.385, 0.32, 0.24, 0.12, 0, -0.1, -0.16, -0.24, -0.32, -0.42, -0.52], [0.54, 0.51, 0.46, 0.39, 0.31, 0.12, -0.1, -0.16, -0.3, -0.42, -0.52]);
      part("body", (s) => {
        skin(s, B, X, hq(18, 12), (x, a) => {
          const t = sin(a);
          if (x < 0.5 && x > 0.4 && t > 0.3 && !(x < 0.42 && t > 0.9)) return "glass";
          return x > 0.515 ? "gun" : x < -0.1 && x > -0.16 ? "white" : t < -0.75 ? "haze2" : x > 0.33 ? 0.72 : 0.5;
        });
        // Rahmen der Kanzel
        s.c(0.1);
        for (const a of [0.5, 0.34, 0.2, 0.66, 0.8]) strap(s, B, hq([0.505, 0.47, 0.43, 0.385], [0.51, 0.46, 0.39]).map((x) => [x, a * PI]), 0.0075);
        for (const x of hq([0.506, 0.442, 0.384], [0.51, 0.39])) strap(s, B, hoop(x, 0.32, PI - 0.32, hq(12, 8)), 0.007);
        // Pylone: vorn niedrig, hinten hoch wie eine Flosse; dazwischen der Wellentunnel
        const K = cell({ y: 0.285, up: [[0.45, 0.004], [0.39, 0.04], [0.3, 0.068], [0.2, 0.056], [0.1, 0.022]], lo: 0.02, w: [[0.45, 0.012], [0.38, 0.044], [0.27, 0.056], [0.1, 0.03]], e: 0.75 });
        skin(s, K, hq([0.45, 0.42, 0.38, 0.32, 0.25, 0.17, 0.1], [0.45, 0.38, 0.28, 0.1]), hq(10, 6), 0.8, { from: 0, arc: PI });
        slab(s.c(0.35), -0.05, 0.297, 0, 0.32, 0.018, 0.05, 1, 0.7);
        const L = (a, b, w) => [[a, 0.004], [a - 0.03, w * 0.62], [a - 0.08, w], [b + 0.12, w * 0.86], [b + 0.03, w * 0.34], [b, 0.003]];
        pile(s, [0.8, [0.27, L(-0.15, -0.545, 0.06)], [0.32, L(-0.185, -0.54, 0.056)], [0.4, L(-0.215, -0.53, 0.05)], "white", [0.4, L(-0.215, -0.53, 0.0505)], [0.422, L(-0.222, -0.527, 0.049)], 0.8, [0.422, L(-0.222, -0.527, 0.0485)], [0.455, L(-0.24, -0.515, 0.042)], [0.47, L(-0.26, -0.49, 0.03)]], { round: 1 });
        rev(s, 0.3, 0.34, 0, ["gun", [0, 0.03], [0.02, 0.026], [0.03, 0.034], [0.036, 0.034], [0.036, 0.014], [0.062, 0.013]], hq(10, 7));
        rev(s, -0.34, 0.455, 0, ["gun", [0, 0.03], [0.016, 0.026], [0.026, 0.034], [0.032, 0.034], [0.032, 0.014], [0.06, 0.013]], hq(10, 7));
        s.mir((_, k) => {
          // Seitliche Tanks, darunter das Fahrwerk
          const T = cell({ y: 0.105, up: [[0.27, 0.004], [0.24, 0.03], [0.18, 0.044], [-0.26, 0.044], [-0.32, 0.026], [-0.35, 0.004]], w: [[0.27, 0.004], [0.23, 0.026], [0.16, 0.036], [-0.26, 0.036], [-0.35, 0.008]], e: 0.65 });
          s.push().move(0, 0, 0.104);
          skin(s, T, hq([0.27, 0.25, 0.21, 0.15, -0.26, -0.31, -0.35], [0.27, 0.23, 0.15, -0.26, -0.35]), hq(10, 7), (x, a) => (sin(a) < -0.5 ? "haze2" : 0.3));
          s.pop();
          for (const [x, y] of [[0.19, 0.034], [-0.25, 0.034]]) {
            s.c("gun");
            pole(s, [x + 0.012, 0.09, 0.1], [x, y, 0.108], 0.009, 0.007, hq(6, 4));
            wire(s, [[x + 0.05, 0.075, 0.105], [x, y + 0.004, 0.105]], 0.004);
            for (const z of [0.086, 0.126]) wheel(s, x, y, z, 0.034, 0.022);
          }
          // Bullaugen, Nummer, Hoheitszeichen
          for (let i = 0; i < 4; i++) s.at([0.25 - i * 0.092, 0.215, 0.1075], () => rev(s, 0, 0, 0, ["haze", [0, 0.023], [0.004, 0.022], [0.005, 0.017], "glass"], hq(10, 7), "z"));
          s.at([-0.215, 0.23, 0.1085], () => mark(s, "305", 0, 0, 0.036, k));
          s.at([-0.33, 0.352, 0.0565], () => emblem(s, (u, v, q) => [u, v, q - v * 0.07 - max(0, -u) * 0.12], 0.026, DIR.z));
          // Triebwerke am hinteren Pylon
          rev(s, -0.35, 0.335, 0.088, ["pit", [-0.11, 0.022], "steel", [-0.135, 0.033], [-0.09, 0.037], 0.55, [-0.09, 0.0385], [-0.02, 0.043], [0.07, 0.041], "haze2", [0.07, 0.041], [0.09, 0.035], "gun", [0.1, 0.024], [0.106, 0.01]], hq(12, 8), "x", { both: 1 });
          slab(s.c("haze2"), -0.35, 0.305, 0.06, 0.1, 0.03, 0.03);
          beacon(s, -0.2, 0.15, 0.142, k);
          if (fein()) {
            s.c("seam");
            strap(s, B, [[0.375, 0.42], [0.375, -0.72], [0.3, -0.72], [0.3, 0.42], [0.375, 0.42]], 0.0018);
            for (const x of [0.02, -0.17, -0.3]) strap(s, B, hoop(x, -0.8, 1.2, 8), 0.0014);
            strap(s, B, [[0.3, 0.55], [-0.3, 0.55]], 0.0013);
            // Langdrahtantenne auf Stützen
            for (const x of [0.15, -0.02, -0.19]) wire(s.c("dull"), [[x, 0.268, 0.1], [x, 0.283, 0.116]], 0.002);
            wire(s, [[0.15, 0.283, 0.116], [-0.02, 0.283, 0.116], [-0.19, 0.283, 0.116]], 0.0012);
          }
        });
        // Heckrampe steht offen, innen Licht
        s.c("pit").plate([[-0.523, 0.18, -0.068], [-0.523, 0.18, 0.068], [-0.523, 0.252, 0.062], [-0.523, 0.252, -0.062]], DIR["-x"]);
        s.c("lamp").dec(-0.5245, 0.24, 0, 0.05, 0.008, "-x");
        s.push().move(-0.515, 0.178, 0).turn("z", 0.3);
        slab(s.c("haze2"), -0.052, -0.006, 0, 0.11, 0.008, 0.132);
        s.c("gun");
        for (let i = 0; i < hq(5, 3); i++) s.dec(-0.02 - i * hq(0.018, 0.03), 0.003, 0, 0.004, 0.11);
        s.pop();
        for (const e of [-1, 1]) wire(s.c("rail"), [[-0.52, 0.235, 0.069 * e], [-0.6, 0.154, 0.064 * e]], 0.002);
        // Winde über der Tür, Lasthaken, Scheinwerfer, Antennen, Staurohre
        rev(s, 0.33, 0.285, 0.098, ["haz", [-0.03, 0.014], [0.03, 0.014]], hq(8, 6), "x", { both: 1 });
        wire(s.c("tar"), [[0.35, 0.28, 0.11], [0.35, 0.2, 0.122]], 0.0013);
        s.c("haz").box(0.05, 0.052, 0, 0.03, 0.02, 0.026);
        rev(s, 0.43, 0.068, 0, ["gun", [0.0, 0.014], [0.012, 0.018], "lamp"], hq(8, 6), "x");
        for (const e of [-1, 1]) wire(s.c("rail"), [[0.52, 0.17, 0.03 * e], [0.565, 0.17, 0.03 * e]], 0.0022);
        wire(s.c("tar"), [[-0.02, 0.31, 0.012], [-0.07, 0.395, 0.012]], 0.0014);
        if (fein()) {
          s.c("seam");
          for (const x of [0.33, 0.22]) strap(s, K, hoop(x, 0.05, PI - 0.05, 10), 0.0015);
          s.rep(4, (i) => s.dec(-0.12 + i * 0.05, 0.3155, 0, 0.0016, 0.036));
        }
      });
      const rotor = (s) => {
        rev(s, 0, -0.012, 0, ["gun", [0, 0.016], [0.004, 0.032], [0.016, 0.032], [0.03, 0.012]], hq(12, 8));
        for (let i = 0; i < 3; i++) {
          s.push().turn("y", (i / 3) * TAU);
          rev(s, 0, 0, 0, ["steel", [0.024, 0.01], [0.058, 0.0085], "gun", [0.058, 0.0125], [0.075, 0.011]], hq(6, 5), "x");
          s.pop();
        }
        blades(s, 3, 0.068, 0.305, { c: 0.044, tw: 0.16, t: 0.006, droop: 0.01 });
      };
      part("front", { at: [0.3, 0.412, 0], mv: "spin", sp: 17 }, rotor);
      part("back", { at: [-0.34, 0.522, 0], mv: "spin", sp: -17 }, rotor);
      return { alt: 1.05 };
    };

    // Spähdrohne: Mantelrotor im Ring, Kameraauge vorn am Ausleger, Beine wie ein Insekt
    M.O = (part) => {
      part("body", (s) => {
        // Ring mit runder Lippe, außen Spielerfarbe
        rev(s, 0, 0.15, 0, ["gun", [-0.045, 0.186], "haze2", [-0.054, 0.2], [-0.047, 0.222], 0.45, [-0.028, 0.24], ...hq([[-0.004, 0.249]], []), "white", [0.012, 0.25], 0.95, [0.02, 0.25], [0.036, 0.243], [0.048, 0.226], ...hq([[0.05, 0.21]], []), "haze", [0.044, 0.196], "gun", [0.028, 0.187], [-0.045, 0.186]], hq(30, 18), "y", { open: 1 });
        // Leitwerk unter dem Rotor, Nabe mit Elektronik
        for (let i = 0; i < 4; i++) {
          s.push().move(0, 0.1, 0).turn("y", PI / 4 + (i * PI) / 2);
          foil(s, [[0.03, 0.022, 0.05, 0.012, 0.012], [0.19, 0.014, 0.032, 0.012, 0.007]], { k: "haze", u: "haze2", n: 2 });
          s.pop();
        }
        rev(s, 0, 0.15, 0, ["haze2", [-0.095, 0.012], [-0.088, 0.03], [-0.066, 0.046], 0.6, [-0.066, 0.05], [-0.03, 0.05], "gun", [-0.026, 0.044], [-0.012, 0.03]], hq(14, 9), "y", { both: 1 });
        s.col("#ff5a3c", "glow").ball(0, 0.055, 0, 0.007, 6);
        // Ausleger mit Kamera in Kardanrahmen
        slab(s.c(0.7), 0.252, 0.128, 0, 0.07, 0.04, 0.09, 0.9, 0.8);
        s.mir(() => s.c("haze2").side([[0.265, 0.12], [0.33, 0.112], [0.335, 0.145], [0.265, 0.16]], 0.041, 0.048));
        s.soft(() => s.c("gun").ball(0.318, 0.128, 0, 0.038, hq(14, 9)));
        s.push().move(0.318, 0.128, 0).turn("z", -0.2);
        rev(s, 0, 0, 0, ["haze", [0.03, 0.025], [0.043, 0.024], "pit", [0.036, 0.019], "glass", [0.036, 0.019]], hq(12, 8), "x");
        rev(s, 0, 0.022, 0.017, ["gun", [0.02, 0.008], [0.038, 0.007], "lamp"], 6, "x").pop();
        // Akkukasten hinten mit Rippen, Flossen, Antennen
        slab(s.c(0.45), -0.27, 0.125, 0, 0.085, 0.046, 0.15, 0.9, 0.88);
        s.c("gun");
        for (let i = 0; i < hq(6, 3); i++) s.dec(-0.3125, 0.146, (i - hq(2.5, 1)) * hq(0.021, 0.042), hq(0.01, 0.02), 0.026, "-x");
        s.c("haz").dec(-0.27, 0.1715, 0.035, 0.05, 0.012).dec(-0.27, 0.1715, -0.035, 0.05, 0.012);
        s.mir((_, k) => {
          s.push().move(-0.2, 0.165, 0.075).turn("x", 0.42);
          foil(s, [[0, 0, 0.12, 0, 0.011], [0.12, -0.075, 0.07, 0, 0.007]], { k: 0.95, fin: 1, cut: [[0.15, 0.9]], band: [[0.55, 0.72, "white"]] });
          s.pop();
          // Seitliche Sensoren, Lampen, Beine mit Federn und Tellern
          rev(s, 0.03, 0.148, 0.262, ["haze2", [-0.05, 0.011], [-0.04, 0.02], [0.035, 0.021], "gun", [0.045, 0.017], "glass"], hq(10, 7), "x", { both: 1 });
          beacon(s, -0.05, 0.158, 0.252, k, 0.009);
          for (const a of [0.72, 2.42]) {
            const [c, d] = [cos(a), sin(a)];
            s.soft(() => s.c("gun").tube([[c * 0.21, 0.105, d * 0.21], [c * 0.27, 0.085, d * 0.27], [c * 0.255, 0.012, d * 0.255]], 0.0065, hq(6, 4)));
            wire(s.c("rail"), [[c * 0.2, 0.1, d * 0.2], [c * 0.256, 0.045, d * 0.256]], 0.0032);
            rev(s, c * 0.255, 0, d * 0.255, ["rub", [0, 0.018], [0.006, 0.018], [0.012, 0.009]], hq(8, 6), "y", { both: 1 });
          }
          s.at([0.0, 0.158, 0.2505], () => mark(s, "3", 0.035, -0.003, 0.03, k));
        });
        wire(s.c("tar"), [[-0.25, 0.17, 0.05], [-0.31, 0.34, 0.06]], 0.0014);
        wire(s, [[-0.25, 0.17, -0.05], [-0.29, 0.29, -0.055]], 0.0014);
        rev(s, -0.24, 0.17, 0, ["haze", [0, 0.014], [0.012, 0.014], "white", [0.014, 0.02], [0.03, 0.018], [0.038, 0.006]], hq(10, 7));
      });
      part("rotor", { at: [0, 0.155, 0], mv: "spin", sp: 28 }, (s) => {
        rev(s, 0, -0.012, 0, ["gun", [0, 0.026], [0.012, 0.028], 0.9, [0.014, 0.027], [0.028, 0.018], [0.034, 0.004]], hq(12, 8));
        blades(s, 5, 0.022, 0.18, { c: 0.05, tw: 0.55, t: 0.006, root: 0.6, k: "steel" });
      });
      return { alt: 1.15 };
    };

    // Jäger: spitze Nase, Wurzelkanten bis zur Kanzel, zwei schräge Seitenflossen, zwei Nachbrenner
    M.I = (part) => {
      const B = cell({
          y: [[0.6, 0.15], [0.3, 0.163], [0, 0.17], [-0.5, 0.17]],
          up: [[0.602, 0.001], [0.585, 0.0065], [0.5, 0.023], [0.4, 0.036], [0.28, 0.046], [0.1, 0.052], [-0.2, 0.05], [-0.42, 0.041], [-0.5, 0.035]],
          lo: [[0.602, 0.001], [0.585, 0.0065], [0.5, 0.022], [0.4, 0.034], [0.25, 0.045], [0.05, 0.052], [-0.2, 0.05], [-0.42, 0.04], [-0.5, 0.034]],
          w: [[0.602, 0.001], [0.585, 0.006], [0.5, 0.02], [0.4, 0.031], [0.28, 0.038], [0.18, 0.046], [0.05, 0.074], [-0.1, 0.088], [-0.3, 0.089], [-0.42, 0.083], [-0.5, 0.072]],
          e: [[0.6, 1], [0.25, 0.95], [0.05, 0.75], [-0.5, 0.72]],
        }),
        G = cell({ y: 0.19, up: [[0.375, 0.002], [0.34, 0.021], [0.29, 0.042], [0.22, 0.054], [0.14, 0.05], [0.05, 0.022]], w: [[0.375, 0.004], [0.34, 0.018], [0.28, 0.028], [0.2, 0.033], [0.05, 0.018]], e: 0.95 }),
        X = hq([0.601, 0.592, 0.575, 0.545, 0.49, 0.43, 0.36, 0.29, 0.23, 0.17, 0.11, 0.05, -0.03, -0.12, -0.22, -0.32, -0.42, -0.47, -0.5], [0.601, 0.56, 0.48, 0.36, 0.2, 0.05, -0.12, -0.3, -0.42, -0.5]);
      part("body", (s) => {
        skin(s, B, X, hq(18, 10), (x, a) => (x > 0.545 ? "gun" : x > 0.49 ? "white" : x < -0.42 ? "steel" : sin(a) < -0.35 ? "belly" : x > 0.36 && sin(a) > 0.5 ? "tar" : 0.6));
        wire(s.c("dull"), [[0.6, 0.15, 0], [0.617, 0.1495, 0]], 0.0022); // Staurohr
        // Kanzel mit Rahmen, Rückenwulst dahinter
        skin(s, G, hq([0.375, 0.35, 0.315, 0.27, 0.21, 0.15, 0.1, 0.05], [0.375, 0.32, 0.25, 0.15, 0.05]), hq(10, 6), (x) => (x < 0.1 ? 0.6 : "glass"), { from: 0, arc: PI });
        s.c(0.1);
        for (const x of [0.306, 0.115]) strap(s, G, hoop(x, 0, PI, hq(10, 6)), 0.0075);
        for (const a of [0.02, 0.98]) strap(s, G, hq([0.36, 0.3, 0.22, 0.14, 0.08], [0.34, 0.25, 0.1]).map((x) => [x, a * PI]), 0.007);
        const R = cell({ y: 0.205, up: [[0.16, 0.004], [0.08, 0.024], [-0.05, 0.028], [-0.25, 0.021], [-0.42, 0.004]], w: [[0.16, 0.01], [0.06, 0.024], [-0.1, 0.026], [-0.42, 0.012]], e: 0.8 });
        skin(s, R, hq([0.14, 0.08, 0, -0.12, -0.27, -0.42], [0.14, 0.05, -0.15, -0.42]), hq(6, 4), 0.35, { from: 0, arc: PI });
        s.mir((_, k) => {
          // Wurzelkante, Flügel mit Klappen und Hoheitszeichen, Höhenruder
          foil(s, [[0.03, 0.355, 0.5, 0.184, 0.009], [0.052, 0.27, 0.42, 0.183, 0.008], [0.094, 0.16, 0.3, 0.181, 0.007]], { k: 0.75, n: 2 });
          const W = foil(s, [[0.075, 0.15, 0.4, 0.176, 0.026], [0.41, -0.125, 0.145, 0.168, 0.009]], { k: 0.75, band: [[0.76, 0.86, "white"]], cut: [[0.08, 0.5], [0.54, 0.95]], seam: [0.3, 0.62] });
          emblem(s, (u, v, q) => W.on(-0.075 + u, 0.245 + v, q), 0.043);
          foil(s, [[0.07, -0.335, 0.175, 0.165, 0.013], [0.255, -0.475, 0.085, 0.163, 0.006]], { k: 0.6, band: [[0.8, 0.92, "white"]], seam: [0.4] });
          // Lufteinlauf mit Trennblech und Rampe
          const E = cell({ y: 0.139, up: [[0.19, 0.03], [0.05, 0.031], [-0.22, 0.02]], lo: [[0.19, 0.029], [0, 0.034], [-0.22, 0.012]], w: [[0.19, 0.024], [0.05, 0.027], [-0.22, 0.02]], e: 0.4 });
          s.push().move(0, 0, 0.077);
          skin(s, E, hq([0.17, 0.09, 0, -0.11, -0.22], [0.17, 0.02, -0.22]), hq(12, 8), (x, a, i, j) => (j < 0 ? (x > 0 ? "pit" : 0.5) : sin(a) < -0.4 ? "belly" : 0.55), { from: hq(TAU / 24, TAU / 16) });
          strap(s.c("haze"), E, hoop(0.167, 0.13, TAU + 0.13, hq(12, 8)), 0.007);
          s.pop();
          s.c("haze2").side([[0.196, 0.115], [0.15, 0.108], [0.15, 0.172], [0.206, 0.172]], 0.0495, 0.0525);
          if (fein()) {
            // Schaufeln des Verdichters im Schacht, Warnmarken, Grenzschichtzaun
            for (let i = 0; i < 8; i++) s.push().move(0.171, 0.139, 0.077).turn("x", (i / 8) * TAU) && s.c("steel").dec(0, 0.012, 0, 0.004, 0.018, "x").pop();
            s.c("#c4502f");
            strap(s, B, [[0.232, 0.24], [0.222, 0.24]], 0.014, 0.0016);
            s.c("haz");
            strap(s, B, [[0.31, 0.42], [0.302, 0.42]], 0.009, 0.0016);
            s.c("haze2").side([[-0.02, 0.18], [-0.14, 0.18], [-0.12, 0.196], [-0.05, 0.196]], 0.3015, 0.3035);
          }
          // Seitenflosse, nach außen geneigt
          s.push().move(0, 0.2, 0.062).turn("x", 0.36);
          const V = foil(s, [[0, -0.175, 0.215, 0, 0.016], [0.185, -0.335, 0.115, 0, 0.007]], { k: 0.85, fin: 1, cut: [[0.12, 0.72]], band: [[0.84, 0.95, "white"]] });
          s.push().move(...V.on(-0.315, 0.075, 0.0012));
          mark(s, "07", 0, 0, 0.034, k).pop();
          s.pop();
          // Raketen an den Flügelspitzen und unter den Flächen
          slab(s.c("gun"), -0.2, 0.163, 0.413, 0.16, 0.01, 0.008);
          shot(s, -0.165, 0.168, 0.4265, 0.25, 0.0105, "white", "gun", 2.6);
          for (const [z, x] of [[0.185, 0.0], [0.292, -0.09]]) {
            slab(s.c("haze2"), x - 0.03, 0.135, z, 0.12, 0.035, 0.009, 1.15);
            shot(s, x - 0.02, 0.122, z, z < 0.2 ? 0.27 : 0.23, z < 0.2 ? 0.017 : 0.012, z < 0.2 ? "olive" : "white", z < 0.2 ? "haz" : "gun", 2.2);
          }
          // Düse: Lamellen, innen dunkel
          rev(s, -0.49, 0.168, 0.0385, ["pit", [-0.02, 0.018], "gun", [-0.052, 0.0265], "steel", [-0.054, 0.0295], [-0.03, 0.034], "gun", [-0.03, 0.035], [0.01, 0.0365]], hq(16, 9), "x", { both: 1 });
          if (fein()) for (let i = 0; i < 16; i++) {
            const a = ((i + 0.5) / 16) * TAU,
              p = (x, r, q) => [-0.49 + x, 0.168 + sin(a + q) * r, 0.0385 + cos(a + q) * r];
            s.c("tar").plate([p(-0.0545, 0.0301, -0.03), p(-0.0545, 0.0301, 0.03), p(-0.0305, 0.0346, 0.03), p(-0.0305, 0.0346, -0.03)], [0, sin(a), cos(a)]);
          }
          beacon(s, -0.2, 0.171, 0.421, k);
          s.col("#b9f7c4", "lamp");
          strap(s, B, [[0.45, 0.12], [0.39, 0.12]], 0.007);
          B.on(s, 0.335, 0.166, () => mark(s, "07", 0, 0, 0.03, k));
          if (fein()) {
            s.c("seam");
            for (const x of [0.43, 0.2, -0.04, -0.26]) strap(s, B, hoop(x, -1.45, 1.45, 8), 0.0013);
            strap(s, B, [[-0.02, 1.05], [-0.36, 1.05]], 0.0013);
            strap(s, B, [[0.4, -0.5], [0.23, -0.5], [0.23, -0.95], [0.4, -0.95]], 0.0013); // Bugfahrwerk
            strap(s, B, [[0.29, 0.9], [0.29, 0.35], [0.36, 0.35], [0.36, 0.75]], 0.0013);
            // Beschriftung als feine helle Striche, wie Abziehbilder
            s.c("haze");
            for (const [x, a] of [[0.465, 0.5], [0.4, 0.42], [0.37, -0.2], [0.27, 0.15], [0.02, 0.75], [-0.08, 0.9], [-0.2, 0.55], [-0.3, 0.8], [-0.36, 0.3]]) strap(s, B, [[x, a], [x - 0.014, a]], 0.0022, 0.0015);
            for (const [x, z] of [[-0.02, 0.13], [-0.11, 0.16], [-0.17, 0.26], [-0.1, 0.33], [-0.2, 0.2]]) s.plate([[0, 0], [-0.016, 0], [-0.016, 0.0024], [0, 0.0024]].map(([u, v]) => W.on(x + u, z + v)), DIR.y);
            // Kanonenschlitz mit Schmauch, Ableiter an den Hinterkanten
            s.c("pit");
            strap(s, B, [[0.485, 0.75], [0.44, 0.75]], 0.006, 0.0016);
            for (const z of [0.3, 0.34, 0.38]) wire(s.c("tar"), [W.on(-0.24 - (z - 0.3) * 0.12, z), [-0.29 - (z - 0.3) * 0.12, 0.166, z]], 0.0009);
          }
        });
        // Tank unter dem Rumpf, Fanghaken, Antenne, Hecklicht
        rev(s, -0.03, 0.083, 0, ["belly", [-0.17, 0.003], [-0.14, 0.014], [-0.07, 0.025], [0.07, 0.026], "white", [0.07, 0.0262], [0.085, 0.0252], "belly", [0.085, 0.025], [0.14, 0.013], [0.17, 0.002]], hq(12, 8), "x");
        slab(s.c("haze2"), -0.04, 0.1, 0, 0.1, 0.025, 0.012);
        pole(s.c("haz"), [-0.24, 0.115, 0], [-0.44, 0.122, 0], 0.005, 0.005, 5);
        foil(s, [[0.228, 0.0, 0.035, 0, 0.004], [0.258, -0.02, 0.018, 0, 0.003]], { k: "white", fin: 1, n: 1 });
        s.col("#fff2d8", "lamp").box(-0.5, 0.2, 0, 0.01, 0.008, 0.01);
      });
      part("flame", { at: [[-0.525, 0.168, 0.0385], [-0.525, 0.168, -0.0385]], mv: "burn" }, (s) => rev(s, 0, 0, 0, ["f1", [-0.105, 0], "f2", [-0.05, 0.017], "f3", [0, 0.022]], hq(9, 7), "x"), { ao: 0 });
      return { alt: 1.2, muz: [[0, 0.115, 0.122, 0.185], [0, 0.115, 0.122, -0.185]] };
    };

    // Bomber: Flugboot mit breiter Tragfläche auf dem Rücken, vier Sternmotoren, Doppelleitwerk, Glasbug
    M.X = (part) => {
      const B = cell({
          y: [[0.58, 0.175], [0.2, 0.172], [0, 0.176], [-0.3, 0.215], [-0.61, 0.262]],
          up: [[0.582, 0.003], [0.57, 0.024], [0.53, 0.05], [0.44, 0.075], [0.3, 0.092], [0, 0.092], [-0.2, 0.075], [-0.4, 0.048], [-0.61, 0.024]],
          lo: [[0.582, 0.003], [0.57, 0.024], [0.53, 0.05], [0.42, 0.09], [0.25, 0.118], [0.012, 0.13], [0.01, 0.1], [-0.2, 0.095], [-0.4, 0.05], [-0.61, 0.018]],
          w: [[0.582, 0.004], [0.57, 0.028], [0.53, 0.052], [0.42, 0.076], [0.2, 0.088], [0, 0.085], [-0.2, 0.066], [-0.4, 0.043], [-0.61, 0.02]],
          e: [[0.58, 1], [0.4, 0.75], [0, 0.68], [-0.3, 0.8], [-0.61, 1]],
          el: [[0.58, 1], [0.42, 1.05], [0.2, 1.15], [0, 1.15], [-0.3, 1.1], [-0.61, 1]],
        }),
        X = hq([0.581, 0.57, 0.545, 0.51, 0.46, 0.4, 0.33, 0.24, 0.13, 0.013, 0.009, -0.1, -0.2, -0.3, -0.38, -0.44, -0.53, -0.61], [0.581, 0.55, 0.49, 0.4, 0.24, 0.013, 0.009, -0.18, -0.38, -0.44, -0.61]);
      part("body", (s) => {
        skin(s, B, X, hq(18, 12), (x, a) => {
          const t = sin(a);
          if (x > 0.51) return t > -0.62 ? "glass" : "belly";
          return x < -0.38 && x > -0.44 ? "white" : t < -0.3 ? "belly" : t > 0.72 && x > 0.32 ? "tar" : 0.55;
        });
        // Glasbug: Rahmen und Kanonen
        s.c(0.1);
        for (const x of hq([0.566, 0.515], [0.515])) strap(s, B, hoop(x, -0.7, PI + 0.7, hq(14, 9)), 0.007);
        for (const a of [0.02, 0.28, 0.5, 0.72, 0.98]) strap(s, B, hq([0.577, 0.565, 0.54, 0.51], [0.575, 0.55, 0.51]).map((x) => [x, a * PI]), 0.006);
        for (const e of [-1, 1]) rev(s, 0.55, 0.15, 0.012 * e, ["gun", [0, 0.006], [0.026, 0.005], [0.026, 0.0032], [0.047, 0.003], "pit"], 5, "x");
        // Kanzel
        const G = cell({ y: 0.232, up: [[0.41, 0.004], [0.38, 0.026], [0.33, 0.052], [0.25, 0.056], [0.17, 0.028]], w: [[0.41, 0.03], [0.37, 0.05], [0.28, 0.056], [0.17, 0.04]], e: 0.65 });
        skin(s, G, hq([0.41, 0.385, 0.34, 0.285, 0.23, 0.17], [0.41, 0.35, 0.26, 0.17]), hq(10, 6), (x) => (x < 0.23 ? 0.55 : "glass"), { from: 0, arc: PI });
        s.c(0.1);
        for (const x of [0.345, 0.285, 0.232]) strap(s, G, hoop(x, 0, PI, hq(10, 6)), 0.007);
        for (const a of [0.03, 0.34, 0.66, 0.97]) strap(s, G, hq([0.405, 0.38, 0.34, 0.285, 0.23], [0.4, 0.35, 0.23]).map((x) => [x, a * PI]), 0.006);
        // Rückenturm und Heckstand
        s.push().move(-0.2, 0.282, 0).turn("y", PI + 0.25);
        rev(s, 0, 0, 0, ["haze2", [-0.01, 0.045], [0.008, 0.045], "glass", [0.012, 0.04], [0.024, 0.0345], [0.038, 0.018], [0.041, 0]], hq(12, 8));
        s.c(0.1);
        for (const a of [0, PI / 2]) wire(s, steps(0.05, PI - 0.05, 6).map((t) => [cos(t) * 0.041 * cos(a), 0.01 + sin(t) * 0.0415, cos(t) * 0.041 * sin(a)]), 0.0022);
        for (const e of [-1, 1]) rev(s, 0.024, 0.017, 0.01 * e, ["gun", [0, 0.0042], [0.036, 0.0038], [0.036, 0.0026], [0.09, 0.0024]], 5, "x");
        s.pop();
        rev(s, -0.6, 0.262, 0, ["gun", [-0.052, 0.003], [-0.02, 0.004], "glass", [-0.02, 0.014], [0, 0.021]], hq(10, 7), "x", { both: 1 });
        // Tragfläche auf dem Pylon
        house(s, plan(0.2, -0.09, 0.05, 0.07, 0.09, 4), 0.255, 0.075, 0.5, 0.5, { over: 0, th: 0.01 });
        s.mir((_, k) => {
          const W = foil(s, [[0, 0.225, 0.29, 0.338, 0.036], [0.16, 0.22, 0.28, 0.341, 0.034], [0.34, 0.195, 0.225, 0.347, 0.025], [0.438, 0.155, 0.15, 0.351, 0.016], [0.467, 0.11, 0.075, 0.352, 0.008]], { k: 0.72, tip: "white", band: [[0.88, 0.95, "white"]], cut: [[0.1, 0.52], [0.56, 0.9]], seam: [0.22, 0.45, 0.7] });
          emblem(s, (u, v, q) => W.on(0.085 + u, 0.375 + v, q), 0.046);
          for (const z of [0.155, 0.305]) {
            // Sternmotor: Haube mit Zylindern, Kühlklappen, Gondel, Auspuff
            const y = z < 0.2 ? 0.33 : 0.338;
            rev(s, 0.16, y, z, [0.4, [-0.2, 0.004], [-0.13, 0.024], [-0.04, 0.036], "haze2", [-0.025, 0.039], [-0.022, 0.045], 0.85, [-0.018, 0.0465], [0.05, 0.0475], "white", [0.05, 0.0478], [0.062, 0.0465], "haze", [0.072, 0.0425], [0.074, 0.038], "pit", [0.052, 0.034]], hq(14, 9), "x");
            s.c("steel");
            for (let i = 0; i < hq(9, 5); i++) {
              s.push().move(0.215, y, z).turn("x", (i / hq(9, 5)) * TAU);
              slab(s, 0.0, 0.01, 0, 0.012, 0.022, 0.012).pop();
            }
            rev(s, 0.21, y, z, ["gun", [0, 0.014], [0.03, 0.012], [0.05, 0.006]], hq(8, 6), "x");
            wire(s.c("rust"), [[0.12, y - 0.036, z + 0.024], [0.02, y - 0.04, z + 0.026]], 0.006);
          }
          // Stützschwimmer an Streben und Spanndrähten
          const f = cell({ y: [[0.23, 0.2], [0.1, 0.19], [-0.1, 0.205]], up: [[0.232, 0.002], [0.21, 0.013], [0.12, 0.022], [0, 0.02], [-0.1, 0.004]], lo: [[0.232, 0.002], [0.21, 0.014], [0.12, 0.026], [0.03, 0.026], [-0.1, 0.004]], w: [[0.232, 0.002], [0.2, 0.014], [0.1, 0.021], [0, 0.018], [-0.1, 0.004]], el: 1.15 });
          s.push().move(0, 0, 0.405);
          skin(s, f, hq([0.231, 0.21, 0.165, 0.1, 0.03, -0.04, -0.1], [0.231, 0.19, 0.1, 0, -0.1]), hq(10, 7), (x, a) => (sin(a) < -0.1 ? "belly" : x > 0.165 ? "white" : 0.5));
          s.c("haze2");
          for (const [a, b] of [[0.15, 0.14], [0.05, 0.05]]) for (const e of [-0.02, 0.02]) pole(s, [a, 0.21, e * 0.5], [b, 0.342, e], 0.0045, 0.0045, 4);
          s.pop();
          wire(s.c("tar"), [[0.1, 0.21, 0.4], [0.1, 0.31, 0.3]], 0.0012);
          // Bomben unter den Flächen
          for (const z of [0.212, 0.252]) {
            slab(s.c("haze2"), 0.08, 0.262, z, 0.09, 0.06, 0.009);
            shot(s, 0.08, 0.242, z, 0.2, 0.0215, "olive", "haz", 1.5);
          }
          // Leitwerk: Höhenflosse, außen zwei Seitenscheiben
          foil(s, [[0.01, -0.46, 0.15, 0.295, 0.016], [0.215, -0.485, 0.12, 0.315, 0.01]], { k: 0.6, cut: [[0.08, 0.95]], hinge: 0.62 });
          const V = foil(s, [[0.225, -0.515, 0.085, 0.215, 0.006], [0.27, -0.475, 0.145, 0.215, 0.012], [0.35, -0.475, 0.15, 0.215, 0.013], [0.415, -0.505, 0.115, 0.215, 0.009], [0.435, -0.53, 0.07, 0.215, 0.005]], { k: 0.85, fin: 1, cut: [[0.12, 0.92]], hinge: 0.6, band: [[0.75, 0.86, "white"]] });
          s.push().move(...V.on(-0.53, 0.312, 0.0012));
          mark(s, "24", 0, 0, 0.042, k).pop();
          // Seitliche Glaskuppel, Bullaugen, Lampe, Seitennummer
          s.push().move(-0.13, 0.212, 0.066).turn("x", PI / 2 - 0.12);
          rev(s, 0, 0, 0, [0.1, [0, 0.036], [0.006, 0.036], "glass", [0.008, 0.032], [0.022, 0.024], [0.029, 0.01], [0.03, 0]], hq(10, 7)).pop();
          for (const x of [0.17, 0.1, 0.03, -0.24, -0.31]) B.on(s, x, B.y(x) + 0.028, () => port(s, 0.0095));
          B.on(s, 0.26, 0.176, () => mark(s, "24", 0, 0, 0.042, k));
          beacon(s, 0.07, 0.353, 0.468, k);
          strap(s.c("white"), B, [0.5, 0.4, 0.3, 0.2, 0.1, 0.02].map((x) => [x, -0.32]), 0.006);
          if (fein()) {
            s.c("seam");
            for (const x of [0.44, 0.2, 0.06, -0.28]) strap(s, B, hoop(x, -0.3, 1.5, 7), 0.0014);
            strap(s, B, [[0.42, 0.35], [-0.36, 0.35]], 0.0013);
          }
        });
        // Antennenmast mit Drähten zu den Flossen, Peilring
        pole(s.c("dull"), [0.2, 0.28, 0], [0.19, 0.4, 0], 0.004, 0.0022, 5);
        for (const e of [-1, 1]) wire(s.c("rail"), [[0.19, 0.398, 0], [-0.52, 0.434, 0.215 * e]], 0.001);
        const loop = ring("z", 0, 0.375, 0, 0.024, 0, hq(12, 7)).map(([x, y]) => [x * 0.9, y, x]);
        wire(s.c("dull"), [...loop, loop[0]], 0.0028);
        pole(s, [0, 0.33, 0], [0, 0.352, 0], 0.0035, 0.0035, 4);
      });
      const at = (f) => [0.155, 0.305, -0.155, -0.305].map((z) => f(z, abs(z) < 0.2 ? 0.33 : 0.338));
      part("props", { at: at((z, y) => [0.262, y, z]), mv: "spin", ax: [1, 0, 0], sp: 30 }, (s) => {
        blades(s, 3, 0.006, 0.076, { c: 0.02, tw: 0.75, t: 0.005, ax: "x", k: "tar" });
        rev(s, 0, 0, 0, ["steel", [-0.012, 0.011], [0.004, 0.0105], [0.016, 0.006], [0.02, 0]], hq(8, 6), "x");
      });
      part("exhaust", { at: at((z, y) => [0.012, y - 0.04, z + 0.026 * sign(z)]), mv: "burn" }, (s) => rev(s, 0, 0, 0, ["f1", [-0.035, 0], [0, 0.006]], 5, "x"), { ao: 0 });
      return { alt: 1.25, muz: [[0, 0.08, 0.215, 0.232], [0, 0.08, 0.215, -0.232]] };
    };

    // ---------- See ----------
    // Patrouillenboot: klein und schnell, Gleitrumpf mit Haifischmaul, vier Torpedorohre schräg nach außen
    M.P = (part) => {
      const H = lines({
          x: [-0.47, 0.5],
          bow: [[-0.075, -0.21], [-0.03, -0.11], [0, -0.075], [0.08, -0.025], [0.17, 0]],
          wide: [[-0.075, 0], [-0.045, 0.07], [-0.012, 0.118], [0.02, 0.134], [0.1, 0.15], [0.17, 0.156]],
          ent: [[-0.05, 0.66], [0.05, 0.62], [0.17, 0.5]],
          full: [[-0.05, 1.2], [0, 1.5], [0.1, 1.9], [0.17, 2.3]],
          run: 0.5,
          tail: 1.6,
          end: 0.84,
        }),
        U = spants(H, 12),
        low = spl([[-0.47, 0.1], [0, 0.108], [0.25, 0.13], [0.5, 0.168]]),
        top = (x) => low(x) + 0.005,
        /** Dunkler Laufbelag zwischen x0 und x1, z0 und z1. */
        mat = (s, x0, x1, z0, z1, n = 3) => {
          for (let i = 0; i < n; i++) {
            const [a, b] = [mix(x0, x1, i / n), mix(x0, x1, (i + 1) / n)],
              w = (x) => min(z1, H.side(x, low(x))[2] - 0.014);
            s.c("deck2").plate([[a, low(a) + 0.0015, z0], [a, low(a) + 0.0015, w(a)], [b, low(b) + 0.0015, w(b)], [b, low(b) + 0.0015, z0]], DIR.y);
          }
        };
      part("hull", (s) => {
        shell(s, H, U, { K: -0.075, top, deck: low, v: 0.36, cap: 0.78 });
        floor(s, H, U, low, 0.55, { top });
        wale(s, H, U, (x) => low(x) - 0.016, 0.62);
        wale(s, H, U.filter((u) => u < 0.8), 0.028, 0.3, 0.008, 0.003);
        // Vorschiff: Luke, Poller, Anker flach an Deck, Leinenbucht
        slab(s.c("haze"), 0.375, low(0.375), 0, 0.05, 0.012, 0.05, 0.9, 0.9);
        bitts(s, 0.435, low(0.435), 0, 0.005, PI / 2);
        rev(s, 0.32, low(0.32), -0.05, ["rope", [0, 0.02], [0.006, 0.021], [0.01, 0.016], [0.01, 0.009], "pit", [0.004, 0.008]], hq(10, 6));
        s.push().move(0.33, low(0.33) + 0.004, 0.06).turn("y", 0.28);
        slab(s.c("tar"), 0, 0, 0, 0.05, 0.005, 0.005);
        slab(s, 0.02, 0, 0, 0.012, 0.007, 0.04, 0.8, 1).pop();
        // Kartenhaus, dahinter die offene Brücke
        house(s, plan(0.185, -0.03, 0.078, 0.09, 0, 4), low(0.05) - 0.002, 0.052, "haze", 0.8);
        parapet(s, plan(0.062, -0.13, 0.07, 0.03, 0.02, 3), low(-0.05), 0.076, "haze", "wood", 0.004, 0.046);
        screen(s, [[0.05, 0.062], [0.06, 0.034], [0.06, -0.034], [0.05, -0.062]], low(0) + 0.076, 0.024);
        slab(s.c("haze2"), 0.034, 0.153, 0, 0.026, 0.03, 0.09, 0.6);
        rev(s, 0.022, 0.176, 0.018, ["bronze", [0, 0.002], [0.004, 0.011], [0.006, 0.009]], 8);
        hand(s, 0.0, 0.153, 0.018, "suit", 0.056);
        hand(s, -0.045, 0.153, -0.032, "olive", 0.055, "suit");
        hand(s, -0.09, 0.153, 0.03, "suit", 0.055);
        // Dreibeinmast mit Rah und Flagge
        const m = [-0.118, 0.415, 0];
        pole(s.c("haze"), [-0.105, 0.195, 0], m, 0.005, 0.0028, 5);
        s.mir(() => {
          pole(s, [-0.14, 0.19, 0.05], [-0.116, 0.345, 0], 0.003, 0.0026, 4);
          pole(s, [-0.114, 0.35, 0], [-0.116, 0.354, 0.06], 0.0026, 0.0015, 4);
        });
        pole(s, [-0.115, 0.34, 0], [-0.165, 0.385, 0], 0.0022, 0.0014, 4);
        s.c("lamp").box(-0.112, 0.38, 0, 0.008, 0.009, 0.008).c("tar");
        wire(s, [[-0.117, 0.4, 0], [0.47, 0.17, 0]], 0.0008);
        wire(s, [[-0.117, 0.4, 0], [-0.45, 0.105, 0]], 0.0008);
        // Maschinenluken mit Lüftern, Heckgeschütz, Nebelfass
        house(s, plan(-0.17, -0.3, 0.05, 0.02, 0.02, 2), low(-0.24), 0.026, "haze", 0.72);
        s.grille(-0.235, low(-0.24) + 0.0275, 0, 0.09, 0.06, hq(7, 4), "haze2");
        flak(s, -0.375, low(-0.375), 0, 0.036, PI);
        cask(s, -0.45, 0.121, 0, 0.0135, 0.06, "haze");
        s.mir((_, k) => {
          mat(s, -0.44, 0.24, 0.088, 0.128, 4);
          mat(s, 0.25, 0.42, 0.018, 0.08, 2);
          // Haifischmaul
          s.c("maw").plate(onto(H, [[0.462, 0.114], [0.42, 0.1], [0.365, 0.09], [0.31, 0.092], [0.27, 0.106], [0.3, 0.066], [0.35, 0.05], [0.405, 0.054], [0.446, 0.074]], 0.0012), Z);
          s.c("white");
          for (let i = 0; i < 7; i++) {
            const x = 0.448 - i * 0.025,
              y = spl([[0.27, 0.106], [0.31, 0.092], [0.365, 0.09], [0.42, 0.1], [0.462, 0.114]]);
            s.plate(onto(H, [[x + 0.011, y(x + 0.011) + 0.001], [x - 0.011, y(x - 0.011) + 0.001], [x - 0.002, y(x) - 0.019]], 0.0024), Z);
          }
          for (let i = 0; i < 6; i++) {
            const x = 0.43 - i * 0.025,
              y = spl([[0.3, 0.066], [0.35, 0.05], [0.405, 0.054], [0.446, 0.074]]);
            s.plate(onto(H, [[x + 0.01, y(x + 0.01) - 0.001], [x - 0.01, y(x - 0.01) - 0.001], [x + 0.001, y(x) + 0.015]], 0.0024), Z);
          }
          const eye = (r, k) => onto(H, ring("z", 0.375, 0.124, 0, r, 0, 8).map(([x, y]) => [x, y]), k);
          s.plate(eye(0.0125, 0.0016), Z).c("pit").plate(eye(0.0065, 0.0026), Z);
          H.on(s, 0.12, 0.074, () => mark(s, "41", 0, 0, 0.036, k));
          // Torpedorohre, Wasserbomben, Auspuff
          tube(s, 0.07, low(0.07) + 0.025, 0.122, 0.225, 0.0165, -0.17);
          tube(s, -0.2, low(-0.2) + 0.025, 0.117, 0.225, 0.0165, -0.17);
          for (const x of [-0.375, -0.41]) cask(s, x, low(x) + 0.013, 0.103, 0.0125, 0.03);
          for (const z of hq([0.03, 0.065, 0.1], [0.04, 0.09])) rev(s, -0.47, 0.055, z, ["pit", [-0.02, 0.007], "gun", [-0.02, 0.0095], [0.01, 0.0095]], 6, "x", { both: 1 });
          for (const x of [0.085, 0.04, -0.005]) s.at([x, low(0.05) + 0.028, 0.078], () => port(s, 0.0062));
          for (const [z, a] of [[0.02, 1.35], [0.052, 0.82]]) s.at([0.095 + 0.09 * sin(a), low(0.05) + 0.03, z], () => s.c("pit").dec(0, 0, 0.0012, 0.026, 0.016, "z").c("glass").dec(0, 0, 0.002, 0.022, 0.012, "z"), a);
          vent(s, -0.15, low(-0.15), 0.036, 0.009, 0.034);
          pole(s.c("dull"), [0.03, 0.18, 0.068], [0.03, 0.202, 0.068], 0.0022, 0.0022, 4);
          rev(s, 0.032, 0.208, 0.068, ["gun", [-0.012, 0.005], [0.002, 0.009], "lamp"], 6, "x", { both: 1 });
          fence(s, along(H, low, 0.47, 0.2, 4, 0.009), 0.03);
          s.at([-0.085, 0.165, 0.0702], () => buoy(s, 0.012));
        });
        // Drehkranz des Buggeschützes
        rev(s, 0.262, low(0.262) - 0.006, 0, ["haze", [0, 0.046], [0.012, 0.048], "deck2"], hq(14, 9));
      });
      const muz = turret(part, [0.262, low(0.262) + 0.007, 0], { l: 0.1, w: 0.084, h: 0.042, n: 2, d: 0.028, r: 0.0056, len: 0.13 });
      scanner(part, -0.118, 0.427, 0, 0.085, 0.026);
      ensign(part, -0.165, 0.384, 0, 0.1, 0.06);
      return { muz };
    };

    // Pionierschiff: breiter Arbeitsprahm mit gelbem Gitterkran, Pontons und Brückenteile an Deck
    M.N = (part) => {
      const H = lines({
          x: [-0.56, 0.56],
          bow: [[-0.075, -0.13], [0, -0.055], [0.06, -0.02], [0.16, 0]],
          aft: [[-0.075, 0.1], [0, 0.025], [0.1, 0]],
          wide: [[-0.075, 0.1], [-0.05, 0.165], [0, 0.192], [0.14, 0.206]],
          stem: [[-0.075, 0.3], [0.16, 0.6]],
          ent: 0.28,
          full: 2,
          run: 0.2,
          end: 0.84,
        }),
        U = spants(H, 10),
        low = spl([[-0.56, 0.13], [-0.3, 0.115], [0.2, 0.115], [0.56, 0.15]]),
        top = (x) => low(x) + 0.012;
      part("hull", (s) => {
        shell(s, H, U, { K: -0.075, top, deck: low, v: 0.42, cap: 0.8, wall: "haze2", th: 0.009 });
        floor(s, H, U, low, "deck2", { top });
        wale(s, H, U, 0.082, 0.62, 0.012, 0.004);
        // Ladefläche: Bohlen, gelber Rand
        const y = low(0.2) + 0.003;
        s.c("haz");
        for (const z of [-0.174, 0.174]) s.dec(0.2, y - 0.0015, z, 0.32, 0.008);
        for (let i = 0; i < hq(16, 8); i++) s.c(TEAK[i % 5]).dec(mix(0.05, 0.43, i / hq(15, 7)), y, 0, hq(0.0235, 0.05), 0.335);
        // Pontons mit Spanten, darauf Fachwerkteile der Brücke
        s.mir((_, k) => {
          s.at([0.33, y, 0.125], () => {
            pile(s, [0.6, [0, [[0.08, 0.026], [-0.08, 0.026]]], [0.012, [[0.1, 0.038], [-0.1, 0.038]]], [0.05, [[0.105, 0.04], [-0.105, 0.04]]], 0.85, [0.05, [[0.108, 0.043], [-0.108, 0.043]]], [0.055, [[0.108, 0.043], [-0.108, 0.043]]]]);
            s.c(0.4);
            for (const x of [-0.07, -0.025, 0.02, 0.065]) slab(s, x, 0.012, 0.04, 0.006, 0.038, 0.006);
            if (k > 0) for (let i = 0; i < hq(4, 2); i++) {
              const z = (i - 1.5) * 0.016;
              s.c("mil");
              wire(s, [[-0.095, 0.059, z], [0.095, 0.059, z], [0.095, 0.1, z], [-0.095, 0.1, z], [-0.095, 0.059, z]], 0.0026);
              for (const e of [-1, 1]) wire(s, [[-0.095, 0.08 - 0.02 * e, z], [0, 0.08 + 0.02 * e, z], [0.095, 0.08 - 0.02 * e, z]], 0.0016);
            }
            else {
              s.roll(0, 0.072, 0.012, 0.15, 0.017, "x");
              for (let i = 0; i < 3; i++) slab(s.c(TEAK[i]), -0.005, 0.055 + i * 0.009, -0.02, 0.17, 0.0085, 0.03);
            }
          });
        });
        // Rohre, Fässer, Boje, Schlauchtrommel, Männer mit gelben Helmen
        for (let i = 0; i < 5; i++) rev(s, 0.08, y + (i > 2 ? 0.037 : 0.013), -0.15 + (i > 2 ? i - 2.5 : i) * 0.027, ["pit", [0, 0.009], "haze2", [0, 0.013], [0.19, 0.013], "pit"], hq(8, 6), "x", { both: 1 });
        for (const [x, z, k] of [[0.02, 0.15, "olive"], [0.052, 0.163, "haz"], [0.05, 0.128, "olive"]]) cask(s, x, y + 0.025, z, 0.0155, 0.05, k, "y", hq(8, 7));
        rev(s, -0.17, low(-0.17), -0.15, ["#c8702a", [0, 0.026], [0.012, 0.036], [0.026, 0.036], "white", [0.045, 0.024], [0.06, 0.007], "gun", [0.1, 0.005]], hq(10, 7));
        s.at([-0.17, low(-0.17) + 0.034, 0.15], () => rev(s, 0, 0, 0, ["mil", [-0.026, 0.032], [-0.021, 0.032], "rope", [-0.021, 0.026], [0.021, 0.026], "mil", [0.021, 0.032], [0.026, 0.032]], hq(12, 8), "z", { both: 1 }));
        hand(s, 0.2, y, 0.03, "olive", 0.055, "haz");
        hand(s, 0.145, y, 0.005, "#6a6f58", 0.054, "haz");
        hand(s, 0.46, low(0.46), -0.07, "olive", 0.055, "haz");
        // Bug: Ankerwinde, Poller, Seil über die Rolle
        s.at([0.485, low(0.485), 0], () => {
          for (const e of [-1, 1]) s.c("haze2").side([[-0.026, 0], [0.026, 0], [0.012, 0.045], [-0.012, 0.045]], e * 0.045 - 0.003, e * 0.045 + 0.003);
          rev(s, 0, 0.03, 0, ["gun", [-0.056, 0.012], [-0.045, 0.01], "rope", [-0.034, 0.019], [0.034, 0.019], "gun", [0.045, 0.01], [0.056, 0.012]], hq(10, 6), "z", { both: 1 });
          s.c("rope");
          wire(s, [[0.005, 0.048, 0.012], [0.07, 0.02, 0.012], [0.078, -0.03, 0.012]], 0.0022);
        });
        // Deckshaus am Heck, darauf das Ruderhaus
        const yh = low(-0.36);
        house(s, plan(-0.215, -0.5, 0.145, 0.02, 0.03, 2), yh - 0.004, 0.082, "white", 0.55, { over: 0.01, th: 0.008 });
        bridge(s, plan(-0.255, -0.395, 0.1, 0.03, 0, 3), yh + 0.078, 0.066, "white", 0.85, { a: 0.4, b: 0.84, d: 0.026, over: 0.012 });
        funnel(s, -0.445, yh + 0.078, 0.062, { l: 0.026, w: 0.022, h: 0.12, lean: 0.06, v: 0.72, pipe: 0 });
        cowl(s, -0.44, yh + 0.078, -0.075, 0.012, 0.05);
        cowl(s, -0.47, yh + 0.078, -0.035, 0.012, 0.05);
        raft(s, -0.425, yh + 0.078, 0.112, 0.05, 0.013);
        const m = yh + 0.144;
        pole(s.c("haze"), [-0.36, m, 0], [-0.37, m + 0.21, 0], 0.005, 0.003, 5);
        s.mir(() => pole(s, [-0.368, m + 0.14, 0], [-0.368, m + 0.143, 0.07], 0.0026, 0.0016, 4));
        pole(s, [-0.367, m + 0.12, 0], [-0.42, m + 0.17, 0], 0.0022, 0.0014, 4);
        s.c("lamp").box(-0.37, m + 0.212, 0, 0.011, 0.013, 0.011).c("tar");
        for (const e of [-1, 1]) wire(s, [[-0.368, m + 0.143, 0.066 * e], [-0.37, m, 0.085 * e]], 0.0009);
        s.mir((_, k) => {
          for (const x of [-0.25, -0.31, -0.37, -0.43]) s.at([x, yh + 0.044, 0.145], () => (x == -0.37 ? s.at([0, -0.038, 0], () => door(s, 0.024, 0.05)) : port(s, 0.0095)));
          s.at([-0.29, yh + 0.1, 0.1], () => buoy(s, 0.013));
          H.on(s, 0.4, 0.05, () => mark(s, "A7", 0, 0, 0.036, k));
          for (const x of [0.2, -0.02, -0.24, -0.44]) H.on(s, x, 0.062, () => tyre(s, 0.023));
          for (const x of [0.3, -0.12, -0.35]) H.on(s, x, 0.078, () => streak(s, 0.009, 0.055));
          bitts(s, 0.42, low(0.42), 0.15, 0.007, -0.2);
          bitts(s, -0.1, low(-0.1), 0.183, 0.007);
          bitts(s, -0.525, low(-0.525), 0.13, 0.007);
          fence(s, along(H, low, 0.02, -0.52, 5, 0.013), 0.036);
        });
      });
      part("crane", { at: [-0.08, low(-0.08), 0], mv: "sway", ax: [0, 1, 0], sp: 0.22 }, (s) => {
        rev(s, 0, 0, 0, ["haze2", [0, 0.088], [0.012, 0.088], "gun", [0.012, 0.078], [0.03, 0.074]], hq(18, 12));
        // Maschinenhaus, Gegengewicht, Kanzel
        s.c("haz").lid(-0.045, 0.03, 0, 0.14, 0.075, 0.125, 0.01, [0.96, 0.96], 0.012);
        s.c("mil").lid(-0.125, 0.032, 0, 0.036, 0.07, 0.13, 0.008);
        bridge(s, [[0.07, 0.024], [0.0, 0.024]], 0, 0.085, "haz", "haz", { a: 0.42, b: 0.86, d: 0.026, over: 0.004, in: 0.003 });
        s.c("pit").dec(-0.05, 0.07, 0.0626, 0.07, 0.03, "z").dec(-0.05, 0.07, -0.0626, 0.07, 0.03, "z").c("haz");
        s.mir(() => { for (let i = 0; i < 3; i++) slab(s, -0.05, 0.058 + i * 0.01, 0.0626, 0.07, 0.004, 0.003); });
        // Gitterausleger mit vier Gurten
        const P = (t, u, v) => [mix(0.05, 0.55, t) - u * 0.028 * (1 - 0.45 * t) * 0.55, mix(0.075, 0.42, t) + u * 0.028 * (1 - 0.45 * t), v * mix(0.036, 0.014, t)];
        for (const [u, v] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) wire(s, [P(0, u, v), P(1, u, v)], 0.0052);
        const n = hq(9, 5);
        for (let i = 0; i < n; i++) {
          const [a, b] = [i / n, (i + 1) / n],
            e = i % 2 ? 1 : -1;
          for (const v of [-1, 1]) wire(s, [P(a, e, v), P(b, -e, v)], 0.003);
          for (const u of hq([-1, 1], [1])) wire(s, [P(a, u, e), P(b, u, -e)], 0.003);
        }
        // Bock, Seile, Flasche mit Haken
        s.c("gun");
        for (const e of [-1, 1]) wire(s, [[-0.02, 0.1, 0.04 * e], [-0.09, 0.225, 0.016 * e], [-0.105, 0.1, 0.045 * e]], 0.0045);
        rev(s, -0.09, 0.225, 0, ["gun", [-0.02, 0.012], [0.02, 0.012]], 6, "z", { both: 1 });
        s.c("tar");
        for (const e of [-1, 1]) wire(s, [[-0.088, 0.235, 0.01 * e], P(1, 1, e)], 0.0016);
        rev(s, 0.55, 0.42, 0, ["gun", [-0.016, 0.018], [0.016, 0.018]], hq(8, 6), "z", { both: 1 });
        s.c("tar");
        for (const e of [-1, 1]) wire(s, [[0.565, 0.42, 0.006 * e], [0.565, 0.26, 0.006 * e]], 0.0014);
        slab(s.c("haz"), 0.565, 0.225, 0, 0.026, 0.036, 0.02);
        s.c("gun");
        wire(s, [[0.565, 0.226, 0], [0.565, 0.205, 0], [0.578, 0.194, 0], [0.577, 0.18, 0], [0.562, 0.176, 0], [0.553, 0.187, 0]], 0.0042);
      });
      const y = low(0.5);
      const g = part("mg", { at: [0.455, y, 0.105], mv: "aim" }, (s) => {
        rev(s, 0, 0, 0, ["haze2", [0, 0.02], [0.004, 0.02], [0.006, 0.007], [0.036, 0.006]], 6);
        slab(s.c("gun"), -0.012, 0.03, 0, 0.05, 0.016, 0.02);
        for (const e of [-1, 1]) rev(s, 0.01, 0.04, e * 0.006, ["gun", [0, 0.0045], [0.035, 0.0042], [0.036, 0.0026], [0.085, 0.0024], ...hq([[0.086, 0.0036], [0.094, 0.0036]], [])], 5, "x");
        s.c("haze").side([[0.022, 0.012], [0.026, 0.012], [0.02, 0.066], [0.016, 0.066]], -0.034, 0.034);
      });
      ensign(part, -0.42, low(-0.36) + 0.314, 0, 0.09, 0.056);
      return { muz: [[g, 0.1, 0.04, 0]] };
    };

    // Landungsschiff: offener Laderaum mit Bugklappe, Laufgänge auf den Seitenwänden, Brücke am Heck
    M.C = (part) => {
      const H = lines({
          x: [-0.56, 0.5],
          bow: [[-0.07, -0.17], [0, -0.07], [0.06, -0.02], [0.22, 0.02]],
          aft: [[-0.07, 0.1], [0, 0.02], [0.1, 0]],
          wide: [[-0.07, 0.12], [-0.05, 0.17], [0, 0.192], [0.12, 0.206], [0.22, 0.211]],
          stem: 0.8,
          ent: 0.3,
          run: 0.24,
          end: 0.86,
          nose: 0,
        }),
        xs = -0.3, // dahinter das Achterschiff
        U = spants(H, 10, [xs]),
        V = U.filter((u) => u <= H.u(xs, 0.1) + 1e-4),
        top = spl([[-0.56, 0.2], [0.2, 0.2], [0.5, 0.222]]),
        W = 0.138, // halbe Breite des Laderaums
        yw = 0.052;
      part("hull", (s) => {
        s.mir((_, k) => {
          const g = ++gid;
          s.soft(() => {
            s.c("anti");
            strake(s, H, U, -0.07, -0.006, hq(3, 2), { end: 1 });
            s.c("tar");
            strake(s, H, U, -0.006, 0.014, 1, { end: 1 });
            s.c(0.38);
            strake(s, H, U, 0.014, yw, 1, { end: 1 });
            strake(s, H, U, yw, (x) => top(x) - 0.003, hq(3, 2), { end: 1, gap: 1 });
          }, g);
          // Laufgang mit heller Kante, Innenwand mit Stützen
          const O = U.map((u) => edge(H, u, (x) => top(x) - 0.003)),
            row = (f, k, d, a = 0) => {
              s.c(k);
              for (let i = 1; i < O.length; i++) {
                if (a && O[i][0] < xs - 1e-3) break;
                const [p, q] = [O[i - 1], O[i]];
                s.plate([...f(q), ...f(p).reverse()], d);
              }
            };
          s.soft(() => row(([x, y, z]) => [[x, y, z], [x, y + 0.003, z - 0.003]], 0.85, [0, 1, 1]), g);
          row(([x, y, z]) => [[x, y + 0.003, z - 0.003], [x, y + 0.003, z - 0.012]], 0.85, DIR.y);
          row(([x, y, z]) => [[x, y + 0.001, z - 0.012], [x, y + 0.001, W]], 0.56, DIR.y);
          row(([x, y]) => [[x, y + 0.006, W + 0.004], [x, y + 0.006, W - 0.004]], 0.85, DIR.y, 1);
          row(([x, y]) => [[x, y + 0.006, W - 0.004], [x, yw, W - 0.004]], "haze", [0, 0, -1], 1);
          // vordere Stirn der Seitenwand
          const [a, b] = [H.at(0, yw), O[0]];
          s.c(0.5).plate([[a[0], yw, W - 0.004], a, H.at(0, 0.13), b, [b[0], b[1] + 0.006, W - 0.004]], DIR.x);
          s.c("haze2");
          for (let i = 0; i < 6; i++) slab(s, 0.4 - i * 0.125, yw, W - 0.009, 0.01, top(0.4 - i * 0.125) - yw, 0.012);
          fence(s, along(H, top, 0.47, -0.28, 6, 0.008), 0.034);
          // Außen: Scheuerleisten, Nummer, Fender, Rettungsringe, Rost
          H.on(s, 0.33, 0.085, () => mark(s, "LS 4", 0, 0, 0.05, k));
          for (const x of [0.16, -0.06, -0.28]) H.on(s, x, 0.08, () => tyre(s, 0.024));
          for (const x of [0.08, -0.18, -0.4]) H.on(s, x, 0.134, () => streak(s, 0.009, 0.07));
          for (let i = 0; i < 4; i++) {
            const x = 0.36 - i * 0.17,
              w = H.side(x - 0.07, 0.2)[2] - 0.02;
            s.c("deck2").plate([[x, top(x) + 0.0025, W + 0.012], [x, top(x) + 0.0025, w], [x - 0.15, top(x - 0.15) + 0.0025, w], [x - 0.15, top(x - 0.15) + 0.0025, W + 0.012]], DIR.y);
          }
          s.c("haze").lid(-0.25, 0.2, 0.172, 0.05, 0.026, 0.03, 0.004);
          H.on(s, 0.05, 0.165, () => buoy(s, 0.016));
          for (const x of [-0.5, -0.44, -0.38]) H.on(s, x, 0.15, () => port(s, 0.0075));
          // Ketten der Klappe, Umlenkrollen
          chain(s, [[0.45, 0.236, 0.129], [0.543, 0.212, 0.122]], 0.0055);
          rev(s, 0.45, 0.236, 0.129, ["gun", [-0.008, 0.013], [0.008, 0.013]], hq(8, 6), "z", { both: 1 });
          bitts(s, 0.4, top(0.4), 0.17, 0.006);
          bitts(s, -0.53, 0.2, 0.15, 0.006);
          // Flakstände neben der Brücke, Boote
          flak(s, -0.335, 0.2, 0.163, 0.038);
          davits(s, -0.465, 0.212, 0.196, 0.13, 0.2);
        });
        wale(s, H, U, 0.138, 0.6, 0.01, 0.0034);
        // Laderaum: Bohlen, Zurrschienen, weiße Stellfläche, Kisten an der Rückwand
        s.c("deck2").plate([[0.5, yw, -W], [0.5, yw, W], [xs, yw, W], [xs, yw, -W]], DIR.y);
        const n = hq(17, 9);
        for (let i = 0; i < n; i++) s.c(TEAK[(i * 3) % 5]).dec(mix(-0.275, 0.47, i / (n - 1)), yw + 0.002, 0, hq(0.041, 0.078), 0.262);
        s.c("gun");
        for (const z of [-0.09, -0.03, 0.03, 0.09]) s.dec(0.1, yw + 0.0035, z, 0.72, 0.006);
        s.c("white").mir(() => s.dec(0.13, yw + 0.004, 0.115, 0.5, 0.011).dec(-0.115, yw + 0.004, 0.062, 0.011, 0.106).dec(0.375, yw + 0.004, 0.062, 0.011, 0.106));
        slab(s.c("olive"), -0.245, yw + 0.002, -0.085, 0.06, 0.045, 0.07);
        slab(s, -0.25, yw + 0.047, -0.09, 0.046, 0.03, 0.045);
        slab(s.c("wood"), -0.25, yw + 0.002, 0.095, 0.05, 0.036, 0.05);
        for (const z of [0.045, 0.012]) cask(s, -0.265, yw + 0.027, z, 0.0155, 0.05, "olive", "y", hq(8, 6));
        s.c("haze").plate([[xs, yw, -W], [xs, yw, W], [xs, 0.2, W], [xs, 0.2, -W]], DIR.x);
        s.at([xs, yw, 0.02], () => door(s, 0.046, 0.1, "haze2"), -PI / 2);
        // Bugklappe: außen Farbe, innen Tritte
        const P = [[0.476, 0.046], [0.49, 0.04], [0.556, 0.216], [0.541, 0.222]];
        s.c(0.6).side(P, -W + 0.002, W - 0.002);
        s.push().move(0.483, 0.043, 0).turn("z", Math.atan2(0.176, 0.066));
        for (let i = 0; i < hq(9, 5); i++) slab(s.c("haze2"), 0.03 + i * hq(0.018, 0.034), 0.011, 0, 0.006, 0.006, 0.24);
        s.pop();
        s.push().move(0.5215, 0.124, 0).turn("y", -PI / 2).turn("x", 0.36);
        s.c("haze2");
        for (const x of [-0.12, -0.06, 0.06, 0.12]) slab(s, x, -0.082, 0.004, 0.007, 0.164, 0.008);
        mark(s, "4", 0, 0, 0.07, 1, "white", 0.006).pop();
        // Achterschiff: Deck, Deckshaus, Brücke über die ganze Breite
        floor(s, H, U.filter((u) => u >= H.u(xs, 0.2) - 1e-4), 0.201, 0.56, { top: 0.2 });
        house(s, plan(-0.31, -0.5, 0.115, 0.012, 0.03, 2), 0.198, 0.055, "haze", 0.6, { over: 0.01 });
        bridge(s, plan(-0.32, -0.44, 0.105, 0.03, 0.012, 3), 0.25, 0.062, "haze", 0.85, { a: 0.42, b: 0.84, d: 0.022, over: 0.012 });
        parapet(s, plan(-0.35, -0.43, 0.05, 0.02, 0, 2), 0.31, 0.022, "haze", "wood");
        hand(s, -0.385, 0.312, 0.02, "suit", 0.046);
        s.mir(() => {
          funnel(s, -0.475, 0.25, 0.07, { l: 0.024, w: 0.019, h: 0.11, lean: 0.08, v: 0.75, pipe: 0 });
          for (const x of [-0.36, -0.42]) s.at([x, 0.226, 0.115], () => port(s, 0.0085));
          rev(s, -0.34, 0.325, 0.062, ["gun", [-0.01, 0.005], [0.003, 0.0105], "lamp"], 6, "x", { both: 1 });
        });
        pole(s.c("haze"), [-0.445, 0.25, 0], [-0.455, 0.5, 0], 0.0055, 0.0032, 5);
        s.mir(() => pole(s, [-0.452, 0.43, 0], [-0.452, 0.434, 0.08], 0.0028, 0.0016, 4));
        pole(s, [-0.451, 0.41, 0], [-0.505, 0.455, 0], 0.0022, 0.0014, 4);
        s.c("tar");
        for (const e of [-1, 1]) wire(s, [[-0.452, 0.434, 0.076 * e], [-0.42, 0.315, 0.08 * e]], 0.0009);
        wire(s, [[-0.454, 0.49, 0], [-0.55, 0.205, 0]], 0.0009);
      });
      scanner(part, -0.455, 0.512, 0, 0.11, 0.032);
      ensign(part, -0.505, 0.454, 0, 0.1, 0.06);
    };

    // U-Boot-Jäger: lang und schlank, Igel-Werfer vor der Brücke, Wasserbomben am Heck
    M.D = (part) => {
      const H = lines({
          x: [-0.61, 0.61],
          bow: [[-0.085, -0.2], [-0.04, -0.11], [0, -0.08], [0.1, -0.035], [0.2, 0], [0.24, 0.012]],
          aft: [[-0.085, 0.16], [-0.03, 0.06], [0, 0.025], [0.1, 0]],
          wide: [[-0.085, 0], [-0.08, 0.05], [-0.055, 0.092], [0, 0.112], [0.1, 0.126], [0.2, 0.134]],
          ent: [[-0.08, 0.56], [0, 0.54], [0.2, 0.42]],
          full: [[0, 1.3], [0.1, 1.65], [0.2, 2.2]],
          run: 0.36,
          end: [[-0.08, 0], [-0.03, 0.15], [0, 0.42], [0.1, 0.7]],
        }),
        xb = -0.04,
        U = spants(H, 13, [xb]),
        low = spl([[-0.61, 0.114], [-0.35, 0.1], [0, 0.103], [0.3, 0.12], [0.61, 0.15]]), // Hauptdeck
        top = (x) => low(x) + 0.004,
        back = spl([[-0.04, 0.156], [0.2, 0.162], [0.45, 0.18], [0.61, 0.2]]), // Back
        wall = spl([[-0.04, 0.004], [0.2, 0.005], [0.38, 0.018], [0.61, 0.024]]),
        rim = (x) => back(x) + wall(x);
      part("hull", (s) => {
        shell(s, H, U, { K: -0.085, top, deck: low, fore: { x: xb, top: rim, deck: back }, v: 0.38, cap: 0.7, wall: "haze" });
        const wood = fein() ? "deck2" : "wood"; // ab high liegen Planken darauf
        floor(s, H, U.filter((u) => u <= H.u(xb, 0.1) + 1e-4), back, wood, { top: rim });
        floor(s, H, U.filter((u) => u >= H.u(xb, 0.1) - 1e-4), low, wood, { top });
        planks(s, H, 0.0, 0.5, back);
        planks(s, H, -0.59, xb, low);
        wale(s, H, U, (x) => low(x) - 0.006, 0.62);
        // Back: Spill, Ketten, Poller, Wellenbrecher
        rev(s, 0.5, back(0.5), 0, ["haze2", [0, 0.017], [0.004, 0.017], "gun", [0.004, 0.009], [0.014, 0.008], [0.018, 0.013], "bronze", [0.023, 0.012]], hq(10, 6));
        s.mir((_, k) => {
          chain(s, [[0.545, back(0.545) + 0.004, 0.02], [0.51, back(0.51) + 0.004, 0.012], [0.47, back(0.47) + 0.004, 0.012]]);
          bitts(s, 0.45, back(0.45), 0.048, 0.0055, -0.25);
          bitts(s, 0.05, back(0.05), 0.112);
          bitts(s, -0.36, low(-0.36), 0.108);
          s.c("haze").plate([[0.43, back(0.43), 0], [0.4, back(0.4), 0.085], [0.4, back(0.4) + 0.012, 0.085], [0.43, back(0.43) + 0.016, 0]], [1, 0, 0.4], 1);
          vent(s, 0.44, back(0.44), 0.025, 0.009, 0.022);
          // Bordwand: Anker, Bullaugen, Kennung, Rost
          H.on(s, 0.5, 0.135, () => {
            streak(s, 0.016, 0.09);
            anchor(s, 0.042);
          });
          H.on(s, 0.36, 0.075, () => mark(s, "K27", 0, 0, 0.034, k));
          for (const x of [0.02, 0.09, 0.16, 0.23, 0.3, 0.37, 0.44]) H.on(s, x, low(x) + 0.026, () => port(s, 0.006));
          for (const x of [-0.5, -0.43, -0.36, -0.2, -0.13, -0.06]) H.on(s, x, 0.068, () => port(s, 0.006));
          for (const x of [-0.27, 0.12, -0.45]) H.on(s, x, low(x) - 0.006, () => streak(s, 0.008, 0.06));
          fence(s, along(H, back, 0.36, xb + 0.004, 5));
          fence(s, along(H, low, xb - 0.03, -0.44, 6));
        });
        // Deckshaus, Ruderhaus mit Fenstern, offene Brücke
        house(s, plan(0.2, xb, 0.082, 0.05), 0.158, 0.047, "haze", 0.72);
        bridge(s, plan(0.158, 0.03, 0.058, 0.045), 0.205, 0.045, "haze", 0.8);
        parapet(s, plan(0.15, 0.036, 0.055, 0.042), 0.25, 0.018, "haze", "wood");
        rev(s, 0.115, 0.252, 0, ["haze2", [0, 0.007], [0.014, 0.006], "bronze", [0.02, 0.008], [0.026, 0.003]], R(6));
        hand(s, 0.09, 0.252, 0.024, "suit", 0.038);
        hand(s, 0.075, 0.252, -0.022, "#3a4a63", 0.038);
        s.mir(() => {
          // Brückennock mit Scheinwerfer
          s.at([0.09, 0.205, 0.075], () => parapet(s, [[0.03, 0.036], [-0.032, 0.036]], 0.036, 0.017, 0.72, "wood"));
          pole(s.c("haze"), [0.09, 0.16, 0.105], [0.09, 0.24, 0.1], 0.0028, 0.0028, 4);
          rev(s, 0.096, 0.266, 0.092, ["gun", [-0.008, 0.005], [0.004, 0.009], ...hq([[0.008, 0.0085]], []), "lamp"], R(6), "x");
          for (const x of [0.14, 0.09, 0.04, -0.01]) s.at([x, 0.186, 0.082], () => port(s, 0.006));
          s.at([-0.02, 0.158, 0.082], () => door(s, 0.019, 0.038));
          s.at([0.06, 0.232, 0.1125], () => buoy(s, 0.011));
        });
        // Dreibeinmast mit Rahen, Krähennest, Leinen
        const m = [0.0, 0.52, 0];
        pole(s.c("haze"), [0.018, 0.205, 0], m, 0.0055, 0.003);
        s.mir(() => pole(s, [-0.03, 0.2, 0.045], [0.0055, 0.42, 0], 0.0036, 0.003, 5));
        rev(s, 0.012, 0.335, 0, ["haze", [0, 0.01], [0.004, 0.019], [0.022, 0.019], [0.022, 0.0165], "deck2", [0.006, 0.0165]], R(8));
        for (const [y, w] of [[0.405, 0.085], [0.462, 0.05]]) {
          s.mir(() => pole(s.c("haze"), [0.006, y, 0], [0.004, y + 0.004, w], 0.0028, 0.0016, 4));
          for (const e of [-1, 1]) wire(s.c("rope"), [[0.004, y + 0.004, w * e * 0.95], [0.0, 0.254, w * e * 0.62]], 0.0008);
        }
        pole(s.c("haze"), [0.0, 0.4, 0], [-0.055, 0.45, 0], 0.0022, 0.0014, 4); // Gaffel mit der Flagge
        s.c("lamp").box(0.012, 0.44, 0, 0.007, 0.008, 0.007);
        s.c("tar");
        for (const l of [[[0.001, 0.5, 0], [0.585, 0.226, 0]], [[0, 0.5, 0], [-0.59, 0.12, 0]], [[0.003, 0.46, 0.045], [-0.1, 0.35, 0.012]], [[0.003, 0.46, -0.045], [-0.1, 0.35, -0.012]]]) wire(s, l, 0.0009);
        // Maschinenhaus mit Schornstein, Lüftern, Oberlicht, Flakstand
        house(s, plan(xb + 0.002, -0.37, 0.052, 0, 0.02), 0.101, 0.043, "haze", 0.62);
        funnel(s, -0.1, 0.143, 0, { l: 0.036, w: 0.026, h: 0.175, v: 0.72 });
        s.c("haze").lid(-0.2, 0.143, 0, 0.07, 0.012, 0.05, 0.003).c("glass");
        for (const e of [-1, 1]) for (const x of [-0.217, -0.183]) s.plate([[x - 0.012, 0.1552, 0.004 * e], [x + 0.012, 0.1552, 0.004 * e], [x + 0.012, 0.1552, 0.019 * e], [x - 0.012, 0.1552, 0.019 * e]], DIR.y);
        flak(s, -0.295, 0.143, 0, 0.034, PI);
        s.mir((_, k) => {
          cowl(s, -0.052, 0.143, 0.036, 0.0095, 0.05, "haze", 0.3 * k);
          cowl(s, -0.152, 0.143, 0.036, 0.0095, 0.045, "haze", 0.3 * k);
          davits(s, -0.13, 0.15, 0.108, 0.13, low(-0.13));
          raft(s, -0.255, 0.143, 0.036, 0.034, 0.0095, 0.3 * k);
          for (const x of [-0.23, -0.32]) s.at([x, 0.103, 0.052], () => door(s, 0.018, 0.034));
          for (const x of [-0.09, -0.14, -0.19]) s.at([x, 0.126, 0.052], () => port(s, 0.0055));
          // Werfer und Ablaufgestelle mit Wasserbomben
          s.push().move(-0.42, low(-0.42), 0.085).turn("x", 0.6);
          rev(s, 0, 0, 0, ["gun", [0, 0.009], [0.02, 0.007], [0.022, 0.005]], 6);
          cask(s, 0, 0.034, 0, 0.0125, 0.03, "haze2", "x");
          s.pop();
          for (let i = 0; i < 6; i++) cask(s, -0.475 - i * 0.0255, 0.129, 0.04, 0.0122, 0.034, i % 3 == 1 ? "haze" : "haze2");
          s.c("haze");
          for (const z of [0.021, 0.059]) {
            wire(s, [[-0.455, 0.117, z], [-0.615, 0.115, z]], 0.0022);
            wire(s, [[-0.455, 0.146, z], [-0.62, 0.144, z]], 0.0016);
            for (const x of [-0.458, -0.51, -0.562, -0.612]) wire(s, [[x, 0.104, z], [x, 0.146, z]], 0.0016);
          }
        });
        rev(s, -0.4, 0.124, 0, ["haze2", [-0.03, 0.013], [-0.026, 0.013], "gun", [-0.026, 0.008], [0.026, 0.008], "haze2", [0.026, 0.013], [0.03, 0.013]], R(6), "z", { both: 1 });
        // Igel: Gestell mit Reihen von Wurfladungen
        s.push().move(0.265, back(0.265), 0).turn("z", 0.3);
        s.c("haze2").lid(0, 0.002, 0, 0.066, 0.016, 0.088, 0.003);
        const [a, b, n] = hq([4, 4, 5], [3, 3, 4]);
        for (let i = 0; i < a; i++) for (let j = 0; j < b; j++)
          rev(s, mix(-0.024, 0.024, i / (a - 1)), 0.018, mix(-0.034, 0.034, j / (b - 1)), ["canvas2", [0.004, 0.0045], [0.027, 0.0064], "bronze", [0.034, 0.002]], n);
        s.pop();
        // Geschützplattform, Heck, Ruder und Schrauben
        rev(s, 0.36, back(0.36) - 0.004, 0, ["haze", [0, 0.05], [0.016, 0.053], [0.016, 0.056], [0.02, 0.056], "deck2"], hq(16, 10));
        s.mir(() => {
          pole(s.c("bronze"), [-0.36, -0.06, 0.03], [-0.5, -0.055, 0.035], 0.004, 0.004, 5);
          rev(s, -0.505, -0.055, 0.035, ["bronze", [-0.004, 0.02], [0.004, 0.02]], 7, "x", { both: 1 });
        });
        s.c("anti").side([[-0.52, -0.01], [-0.57, -0.01], [-0.565, -0.08], [-0.525, -0.08]], -0.004, 0.004);
      });
      const muz = turret(part, [0.36, back(0.36) + 0.02, 0], { l: 0.1, w: 0.078, h: 0.046, r: 0.0068, len: 0.15 });
      scanner(part, 0, 0.532, 0, 0.1, 0.03);
      ensign(part, -0.055, 0.448, 0, 0.1, 0.06);
      return { muz: [...muz, [0, 0.265, 0.21, 0]] };
    };

    // Jagd-U-Boot: flach im Wasser, Satteltanks, Turm mit Wintergarten und Sehrohren, Netzabweiser
    M.Q = (part) => {
      const H = lines({
          x: [-0.6, 0.61],
          bow: [[-0.09, -0.16], [-0.04, -0.075], [0, -0.04], [0.075, 0]],
          aft: [[-0.09, 0.22], [-0.03, 0.07], [0.02, 0.01], [0.075, 0]],
          wide: [[-0.09, 0], [-0.08, 0.042], [-0.055, 0.076], [-0.02, 0.09], [0, 0.09], [0.016, 0.078], [0.022, 0.061], [0.075, 0.056]],
          ent: 0.46,
          full: [[-0.05, 1.7], [0.02, 1.9], [0.075, 2.4]],
          run: 0.52,
          tail: 1.7,
          end: 0.1,
          nose: 0.003,
        }),
        U = spants(H, 14, [], 0.06),
        low = spl([[-0.6, 0.058], [-0.3, 0.068], [0.2, 0.07], [0.61, 0.088]]),
        top = (x) => low(x) + 0.0015,
        // Turm: Umriss der Brücke, dahinter der Wintergarten
        P = plan(0.155, -0.045, 0.04, 0.085, 0.03, 3),
        yb = 0.196;
      part("hull", (s) => {
        s.mir(() => {
          s.soft(() => {
            s.c("anti");
            strake(s, H, U, -0.09, -0.012, hq(4, 3), { end: 1 });
            // Satteltanks, dunkler als der Decksaufbau, damit die schmale Form lesbar bleibt
            s.c(0.24);
            strake(s, H, U, -0.012, 0.022, hq(4, 2), { end: 1 });
            s.c(0.78);
            strake(s, H, U, 0.022, top, 1, { end: 1 });
          });
        });
        floor(s, H, U, top, 0.6, { e: 0 });
        const half = (x) => max(0, H.side(x, 0.066)[2] - 0.011);
        planks(s, H, -0.52, 0.53, top, { w: 0.0118, l: 0.11, wood: ["#6d5d45", "#756449", "#665740", "#7b694c", "#6f5f47"], up: 0.0016, half });
        if (!fein()) for (const x of [0.34, -0.3]) s.c("#6d5d45").plate([[x + 0.16, low(x + 0.16) + 0.003, -0.025], [x + 0.16, low(x + 0.16) + 0.003, 0.025], [x - 0.16, low(x - 0.16) + 0.003, 0.033], [x - 0.16, low(x - 0.16) + 0.003, -0.033]], DIR.y);
        s.mir((_, k) => {
          // Flutschlitze in Gruppen, Tankventile, Torpedoklappen
          s.c("pit");
          for (let i = 0; i < hq(22, 11); i++) {
            const x = 0.46 - i * hq(0.042, 0.084);
            if (hq(i % 6, i % 3) == hq(5, 2)) continue;
            s.plate(onto(H, [[x, low(x) - 0.017], [x - hq(0.03, 0.06), low(x) - 0.017], [x - hq(0.03, 0.06), low(x) - 0.008], [x, low(x) - 0.008]], 0.0011), Z);
          }
          for (const y of [-0.004, 0.018]) H.on(s, 0.545, y, () => s.c("stain").plate(ring("z", 0, 0, 0, 0.0095, 0.001, 8), Z).c("gun").plate(ring("z", 0, 0, 0, 0.007, 0.002, 8), Z));
          for (const x of [0.24, -0.02, -0.26]) H.on(s, x, 0.048, () => streak(s, 0.007, 0.026));
          // Tiefenruder
          s.wing([0.47, 0.4, -0.012, 0.045, 0.006], [0.45, 0.4, -0.012, 0.125, 0.0035], 0.5).wing([-0.44, -0.52, -0.02, 0.03, 0.006], [-0.47, -0.525, -0.02, 0.12, 0.0035], 0.5);
          // Turm: Nummer, Positionslampe, Griffe
          s.at([0.03, 0.135, 0.0402], () => mark(s, "77", 0, 0, 0.034, k));
          s.c("lamp").box(0.1, 0.176, 0.037, 0.008, 0.007, 0.006);
          ladder(s, [-0.02, 0.07, 0.042], [-0.02, 0.15, 0.042], 0.012, DIR.x);
          fence(s, [[-0.04, 0.152, 0.043], [-0.12, 0.152, 0.045], [-0.158, 0.152, 0.024], [-0.158, 0.152, 0]], 0.03);
          bitts(s, 0.49, low(0.49), 0.014, 0.0038);
          bitts(s, -0.44, low(-0.44), 0.022, 0.0038);
          s.at([-0.05, 0.176, 0.0405], () => buoy(s, 0.0105));
        });
        // Turm mit Wellenbrecher auf halber Höhe und Abweiser am Rand
        pile(s, [0.55, [0.066, grow(P, 0.004)], [0.076, P], [0.13, P], 0.8, [0.134, grow(P, 0.0055)], [0.138, grow(P, 0.0055)], 0.55, [0.143, P], [yb - 0.008, P], 0.9, [yb - 0.002, grow(P, 0.005)], [yb + 0.003, grow(P, 0.004)],
          [yb + 0.003, grow(P, -0.004)], "deck2", [0.166, grow(P, -0.004)]], { round: 1 });
        // Wintergarten auf Stützen mit Zwillingsflak
        house(s, plan(-0.03, -0.165, 0.047, 0, 0.04, 3), 0.142, 0.01, "haze2", "wood", { over: 0, th: 0.004 });
        pile(s, [0.5, [0.066, plan(-0.02, -0.13, 0.026, 0, 0.03, 2)], [0.142, plan(-0.02, -0.145, 0.034, 0, 0.03, 2)]], { round: 1, open: 1 });
        flak(s, -0.112, 0.15, 0, 0.026, PI);
        hand(s, 0.045, 0.166, 0.016, "suit", 0.05);
        hand(s, 0.09, 0.166, -0.014, "olive", 0.05);
        rev(s, 0.115, 0.166, 0.006, ["haze2", [0, 0.006], [0.034, 0.005], "gun", [0.036, 0.009], [0.044, 0.008]], 6); // Zieloptik
        // Sehrohre, Schnorchel, Peilrahmen
        rev(s, 0.012, 0.166, 0, ["haze2", [0, 0.0125], [0.062, 0.011], "steel", [0.062, 0.0062], [0.21, 0.0052], "gun", [0.21, 0.0075], [0.236, 0.0065]], hq(8, 6));
        s.c("glass").dec(0.0195, 0.39, 0, 0.007, 0.012, "x");
        rev(s, -0.022, 0.166, 0.004, ["haze2", [0, 0.0115], [0.055, 0.0105], "steel", [0.055, 0.0055], [0.16, 0.0045], "gun", [0.16, 0.0065], [0.18, 0.0055]], hq(8, 6));
        s.push().move(0.075, 0.232, -0.026).turn("y", 0.5);
        s.c("gun");
        const loop = ring("z", 0, 0, 0, 0.021, 0, hq(12, 7));
        wire(s, [...loop, loop[0]], 0.0024);
        pole(s, [0, -0.036, 0], [0, -0.02, 0], 0.003, 0.003, 4).pop();
        // Netzabweiser vom Bug über den Turm zum Heck, Netzsäge, Buggeschütz
        s.c("tar");
        wire(s, [[0.575, low(0.575), 0], [0.14, yb + 0.003, 0]], 0.0013);
        for (const e of [-1, 1]) wire(s, [[-0.03, yb + 0.003, 0.03 * e], [-0.54, low(-0.54), 0.012 * e]], 0.0013);
        for (const t of [0.3, 0.42]) rev(s, mix(0.575, 0.14, t), mix(low(0.575), yb, t), 0, ["white", [-0.007, 0.0035], [0.007, 0.0035]], 5, "x", { both: 1 });
        for (let i = 0; i < 5; i++) for (const e of [-1, 1]) s.c("steel")
          .tri([0.602 - i * 0.02, low(0.6), 0.0025 * e], [0.584 - i * 0.02, low(0.59), 0.0025 * e], [0.598 - i * 0.02, low(0.6) + 0.021, 0], [0, 0, e]);
        s.at([0.262, low(0.262), 0], () => {
          rev(s, 0, 0, 0, ["haze2", [0, 0.021], [0.005, 0.021], [0.008, 0.013], [0.024, 0.009]], hq(10, 7));
          slab(s, -0.008, 0.022, 0, 0.05, 0.016, 0.02, 0.9, 0.8);
          rev(s, 0.012, 0.031, 0, ["gun", [0, 0.0066], [0.03, 0.006], [0.031, 0.0042], [0.12, 0.0034], ...hq([[0.121, 0.0052], [0.131, 0.0052]], [[0.131, 0.0034]]), "pit"], hq(8, 5), "x");
          s.mir(() => s.c("gun").box(-0.022, 0.02, 0.018, 0.01, 0.006, 0.014));
        });
        rev(s, 0.4, low(0.4), 0, ["haze2", [0, 0.015], [0.005, 0.014]], hq(10, 6));
        rev(s, -0.34, low(-0.34), 0, ["haze2", [0, 0.015], [0.005, 0.014]], hq(10, 6));
        s.wing([-0.51, -0.575, -0.005, 0, 0.007], [-0.52, -0.575, -0.085, 0, 0.004], "anti", { fin: 1 });
        const O = 0.448;
        pole(s.c("haze"), [-0.05, 0.166, 0.018], [-0.062, O - 0.1, 0.018], 0.0026, 0.0014, 4);
      });
      part("screw", { at: [[-0.5, -0.05, 0.05], [-0.5, -0.05, -0.05]], mv: "spin", ax: [1, 0, 0], sp: 9 }, (s) => {
        for (let i = 0; i < 4; i++) s.push().turn("x", (i / 4) * TAU).turn("y", 0.5).c("bronze").box(0, 0.006, 0, 0.004, 0.026, 0.017, { top: [1, 0.7] }).pop();
        rev(s, 0, 0, 0, ["bronze", [-0.014, 0.002], [0, 0.008], [0.1, 0.004]], 6, "x");
      });
      ensign(part, -0.06, 0.346, 0.018, 0.075, 0.046);
      return { muz: [[0, 0.575, 0.016, 0.018], [0, 0.575, 0.016, -0.018]] };
    };

    // Schlachtschiff: drei schwere Drillingstürme als Treppe vor dem Stufenturm, alle mit freiem Schussfeld nach vorn
    M.Y = (part) => {
      const H = lines({
          x: [-1.45, 1.45],
          bow: [[-0.14, -0.05], [-0.1, -0.03], [-0.04, -0.13], [0, -0.14], [0.1, -0.09], [0.2, -0.035], [0.31, 0]],
          aft: [[-0.14, 0.34], [-0.05, 0.12], [0, 0.07], [0.1, 0.015], [0.2, 0]],
          wide: [[-0.14, 0.18], [-0.115, 0.226], [-0.05, 0.25], [0, 0.256], [0.2, 0.27], [0.31, 0.272]],
          ent: [[-0.1, 0.4], [0, 0.42], [0.2, 0.37], [0.31, 0.33]],
          full: [[-0.1, 1.3], [0, 1.45], [0.1, 1.65], [0.2, 2], [0.31, 2.6]],
          run: 0.32,
          end: [[-0.14, 0], [-0.05, 0.08], [0, 0.28], [0.1, 0.48], [0.2, 0.6]],
          nose: 0.005,
        }),
        U = spants(H, hq(13, 14)),
        low = spl([[-1.45, 0.204], [-1, 0.192], [0, 0.196], [0.6, 0.208], [1, 0.234], [1.45, 0.288]]),
        top = (x) => low(x) + spl([[-1.45, 0.005], [0.9, 0.005], [1.45, 0.022]])(x),
        wood = fein() ? "deck2" : "wood",
        G = { l: 0.35, w: 0.31, h: 0.11, n: 3, d: 0.083, r: 0.0185, len: 0.37, ears: 1, v: 0.82, k: 0.52, up: 0.62, nose: 0.4 };
      part("hull", (s) => {
        shell(s, H, U, { K: -0.14, top, deck: low, v: 0.38, cap: 0.78, th: 0.009, b: 0.02 });
        floor(s, H, U, low, wood, { top });
        planks(s, H, -1.43, 1.2, low, { w: 0.024, l: 0.27, e: 0.018 });
        wale(s, H, U.filter((u) => u > 0.16 && u < 0.86), 0.05, 0.24, 0.075, 0.007, 1); // Panzergürtel
        wale(s, H, U, (x) => low(x) - 0.012, 0.6);
        // Zitadelle in zwei Stufen; Dächer in Spielerfarbe
        house(s, plan(0.63, -1.02, 0.178, 0.16, 0.09, 5), 0.19, 0.127, "haze", 0.6, { over: 0.008, th: 0.01 });
        house(s, plan(0.16, -0.72, 0.15, 0.15, 0.07, 4), 0.312, 0.125, "haze", 0.66, { over: 0.009, th: 0.01 });
        rev(s, 0.9, low(0.9) - 0.01, 0, ["haze", [0, 0.155], [0.012, 0.158], "deck2", [0.02, 0.15]], hq(26, 14));
        // Stufenturm: Plattform auf Plattform, Fensterband, Leitstand
        const tier = (y, h, a, b, w, g, over = 0.02) => {
          pile(s, ["haze", [y, plan(a, b, w, g, g * 0.6, 3)], [y + h, plan(a - 0.006, b + 0.004, w - 0.004, g, g * 0.6, 3)]], { round: 1, open: 1 });
          parapet(s, plan(a + over, b - over * 0.4, w + over, g + over * 0.5, g * 0.6, 3), y + h - 0.004, 0.026, 0.72, "deck2", 0.004, 0.006);
        };
        tier(0.43, 0.095, -0.24, -0.6, 0.12, 0.09);
        tier(0.52, 0.085, -0.27, -0.56, 0.094, 0.07, 0.022);
        bridge(s, plan(-0.292, -0.5, 0.074, 0.055, 0.02, 4), 0.603, 0.07, "haze", 0.84, { a: 0.38, b: 0.8, d: 0.026, over: 0.012 });
        tier(0.67, 0.06, -0.32, -0.48, 0.05, 0.04, 0.016);
        rev(s, -0.4, 0.728, 0, ["haze", [0, 0.034], [0.036, 0.034], 0.8, [0.038, 0.048], [0.066, 0.046], [0.078, 0.034]], hq(16, 10));
        rev(s, -0.392, 0.782, 0, ["haze", [-0.115, 0.012], [0.115, 0.012]], hq(8, 6), "z", { both: 1 });
        s.mir(() => {
          rev(s, -0.392, 0.782, 0.115, ["haze2", [-0.012, 0.016], [0.012, 0.016], "glass"], hq(8, 6), "z", { both: 1 });
          // Brückennocken auf Streben
          s.at([-0.36, 0.6, 0.11], () => parapet(s, [[0.045, 0.06], [-0.045, 0.06]], 0, 0.026, 0.78, "deck2"));
          pole(s.c("haze"), [-0.36, 0.545, 0.09], [-0.36, 0.602, 0.155], 0.005, 0.005, 4);
          rev(s, -0.35, 0.645, 0.148, ["gun", [-0.014, 0.008], [0.004, 0.015], "lamp"], hq(8, 6), "x", { both: 1 });
          pole(s, [-0.35, 0.604, 0.148], [-0.35, 0.634, 0.148], 0.004, 0.004, 4);
        });
        hand(s, -0.3, 0.61, 0.13, "suit", 0.046);
        hand(s, -0.29, 0.61, -0.125, "suit", 0.046);
        // Dreibeinmast hinter dem Turm
        const m = [-0.53, 1.03, 0];
        pole(s.c("haze"), [-0.5, 0.6, 0], m, 0.011, 0.005);
        s.mir(() => {
          pole(s, [-0.59, 0.435, 0.085], [-0.525, 0.88, 0], 0.008, 0.006, 5);
          for (const [y, w] of [[0.93, 0.12], [0.86, 0.085]]) pole(s, [-0.527, y, 0], [-0.53, y + 0.008, w], 0.005, 0.0025, 4);
        });
        pole(s, [-0.528, 0.9, 0], [-0.62, 0.975, 0], 0.004, 0.0025, 4);
        s.c("lamp").box(-0.515, 0.985, 0, 0.012, 0.014, 0.012).c("tar");
        for (const l of [[[-0.53, 1.01, 0], [1.4, 0.31, 0]], [[-0.53, 1.01, 0], [-1.42, 0.22, 0]]]) wire(s, l, 0.0014);
        for (const e of [-1, 1]) for (const w of [0.11, 0.08]) wire(s.c("rope"), [[-0.529, 0.935, w * e], [-0.56, 0.44, (w + 0.02) * e]], 0.0011);
        // Schornsteine, Lüfter, Scheinwerferstand, achterer Leitstand
        funnel(s, -0.7, 0.43, 0, { l: 0.068, w: 0.05, h: 0.27, lean: 0.12, v: 0.78 });
        funnel(s, -0.89, 0.312, 0, { l: 0.064, w: 0.048, h: 0.34, lean: 0.12, v: 0.78 });
        house(s, plan(-0.98, -1.13, 0.085, 0.02, 0.05, 3), 0.19, 0.15, "haze", 0.7, { over: 0.01, th: 0.008 });
        rev(s, -1.06, 0.338, 0, ["haze", [0, 0.03], [0.03, 0.03], 0.78, [0.032, 0.042], [0.056, 0.036]], hq(14, 8));
        rev(s, -1.06, 0.372, 0, ["haze", [-0.075, 0.009], [0.075, 0.009]], hq(8, 5), "z", { both: 1 });
        s.mir((_, k) => {
          // Mittelartillerie und Flak stehen seitlich gestaffelt
          for (const x of [0.02, -0.2]) dual(s, x, 0.317, 0.158, 0.35, "haze", 0.75, 1.15);
          for (const [x, y, z, a] of [[-0.42, 0.317, 0.166, 0.9], [-0.62, 0.436, 0.118, 1.2], [0.55, 0.206, 0.196, 0.5], [-1.28, low(-1.28), 0.13, 2.4]]) flak(s, x, y, z, 0.036, a);
          davits(s, -0.62, 0.236, 0.232, 0.17, low(-0.62));
          davits(s, -0.84, 0.236, 0.228, 0.17, low(-0.84));
          for (let i = 0; i < 2; i++) raft(s, 0.24 - i * 0.06, 0.32, 0.158, 0.05, 0.0135, PI / 2);
          // Back: Anker, Ketten, Spille, Wellenbrecher
          chain(s, [[1.32, low(1.32) + 0.005, 0.034], [1.2, low(1.2) + 0.005, 0.04], [1.13, low(1.13) + 0.005, 0.04]], 0.0095);
          rev(s, 1.12, low(1.12), 0.04, ["haze2", [0, 0.022], [0.005, 0.022], "gun", [0.005, 0.014], [0.018, 0.012], [0.022, 0.018], "bronze", [0.028, 0.017]], hq(9, 7));
          H.on(s, 1.24, 0.2, () => {
            streak(s, 0.026, 0.13);
            anchor(s, 0.075);
          });
          const d = low(1.06);
          s.c("haze").plate([[1.085, d, 0], [1.03, d - 0.003, 0.15], [1.022, d + 0.024, 0.15], [1.077, d + 0.03, 0]], [1, 0.2, 0.3]).plate([[1.08, d, 0], [1.025, d - 0.003, 0.15], [1.018, d + 0.024, 0.15], [1.073, d + 0.03, 0]], [-1, 0, -0.3]);
          bitts(s, 1.02, low(1.02), 0.175, 0.008, -0.28);
          bitts(s, -1.18, low(-1.18), 0.205, 0.008, 0.12);
          vent(s, 1.0, low(1), 0.05, 0.016, 0.034);
          cowl(s, -0.78, 0.43, 0.075, 0.016, 0.07, "haze", 0.5 * k);
          H.on(s, 0.98, 0.13, () => mark(s, "19", 0, 0, 0.085, k));
          // Bullaugen, Türen, Rost, Reling
          for (let i = 0; i < hq(11, 7); i++) H.on(s, 1.06 - i * hq(0.2, 0.33), hq(low(1.06 - i * 0.2), 0.21) - 0.034, () => port(s, 0.0075));
          for (let i = 0; i < hq(7, 5); i++) s.at([0.4 - i * hq(0.19, 0.3), 0.27, 0.178], () => port(s, 0.0085));
          for (const x of [0.3, -0.36, -0.72]) s.at([x, 0.198, 0.178], () => door(s, 0.03, 0.056));
          for (const x of [-0.02, -0.22, -0.34]) s.at([x, 0.385, 0.15], () => port(s, 0.0085));
          for (const x of [0.66, 0.1, -0.5, -1.1]) H.on(s, x, 0.17, () => streak(s, 0.014, 0.1));
          fence(s, along(H, top, 1.38, 0.62, 6, 0.006), 0.034, { d: 0.09 });
          fence(s, along(H, top, -0.96, -1.44, 5, 0.006), 0.034, { d: 0.09 });
          fence(s, [[0.5, 0.317, 0.17], [0.28, 0.317, 0.183], [0.12, 0.317, 0.183]], 0.03, { d: 0.13 });
          s.at([-0.12, 0.385, 0.1505], () => buoy(s, 0.014));
        });
        for (const [x, z, k] of [[0.68, 0.2, "suit"], [-1.16, -0.16, "olive"], [-1.31, 0.03, "suit"]]) hand(s, x, low(x), z, k, 0.046);
        // Achterdeck: Katapult mit Bordflugzeug, Kran
        s.push().move(-1.245, low(-1.24), 0).turn("y", 0.16);
        rev(s, 0, 0, 0, ["haze2", [0, 0.03], [0.018, 0.026]], hq(12, 8));
        slab(s.c("haze"), 0, 0.018, 0, 0.32, 0.012, 0.022);
        s.c("gun").dec(0, 0.0305, 0.007, 0.32, 0.004).dec(0, 0.0305, -0.007, 0.32, 0.004);
        float(s, 0.0, 0.032, 0);
        s.pop();
        s.push().move(-1.41, low(-1.41), 0.07).turn("y", 2.6);
        rev(s, 0, 0, 0, ["haze2", [0, 0.013], [0.05, 0.01]], 6);
        s.c("haz");
        for (const e of [-1, 1]) wire(s, [[0, 0.045, 0.008 * e], [0.13, 0.13, 0.003 * e]], 0.0035);
        for (let i = 0; i < 4; i++) wire(s, [[0.0325 * i, 0.045 + 0.021 * i, 0.008 - i * 0.0012], [0.0325 * (i + 1), 0.066 + 0.021 * i, -0.007 + i * 0.0012]], 0.002);
        s.c("tar");
        wire(s, [[0.13, 0.13, 0], [0.13, 0.05, 0]], 0.0016);
        s.pop();
      });
      // Der mittlere Turm zuerst: um ihn dreht der Renderer die Mündungen
      const muz = turret(part, [0.42, 0.317, 0], G);
      turret(part, [0.9, low(0.9) + 0.008, 0], G);
      turret(part, [-0.05, 0.437, 0], G);
      scanner(part, -0.53, 1.045, 0, 0.17, 0.05);
      ensign(part, -0.62, 0.974, 0, 0.16, 0.095);
      return { muz };
    };

    // Flugzeugträger: Flugdeck mit schräger Landebahn, Insel rechts, ein Aufzug steht unten am offenen Hangartor
    M.V = (part) => {
      const H = lines({
          x: [-1.37, 1.38],
          bow: [[-0.12, -0.02], [-0.07, -0.01], [-0.03, -0.09], [0, -0.1], [0.1, -0.075], [0.27, 0]],
          aft: [[-0.12, 0.3], [-0.04, 0.1], [0, 0.06], [0.1, 0.012], [0.2, 0]],
          wide: [[-0.12, 0.13], [-0.1, 0.17], [-0.04, 0.198], [0, 0.202], [0.14, 0.215], [0.27, 0.262]],
          ent: [[-0.1, 0.38], [0, 0.4], [0.14, 0.34], [0.27, 0.24]],
          full: [[-0.1, 1.2], [0, 1.35], [0.14, 1.7], [0.27, 2.6]],
          run: 0.3,
          end: [[-0.12, 0], [-0.04, 0.2], [0, 0.5], [0.1, 0.74], [0.27, 0.82]],
          stem: [[0.1, 0], [0.18, 0.05], [0.27, 0.34]],
          nose: 0.004,
        }),
        U = spants(H, 15),
        // Flugdeck: gewölbtes Vieleck, vorn links beginnend rechtsherum
        D = [[1.44, -0.115], [1.44, 0.15], [1.36, 0.205], [1, 0.29], [0.72, 0.325], [-1.2, 0.325], [-1.4, 0.27], [-1.44, 0.22], [-1.44, -0.2], [-1.38, -0.255], [-1.05, -0.335], [-0.5, -0.385], [0.25, -0.385], [0.9, -0.285], [1.36, -0.17]],
        E = grow(D, -0.016, 1),
        y = 0.3105,
        a = -0.1375, // Winkel der Landebahn
        A = [-1.42, -0.035], // ihr Anfang am Heck
        on = (u, v) => [A[0] + u * cos(a) - v * sin(a), A[1] + u * sin(a) + v * cos(a)],
        B = clip([on(2.2, -0.112), on(2.2, 0.112), on(-0.1, 0.112), on(-0.1, -0.112)], E),
        grey = ["#4f565a", "#545b5f", "#4a5155", "#50585b"];
      part("hull", (s) => {
        s.mir(() => {
          s.soft(() => {
            s.c("anti");
            strake(s, H, U, -0.12, -0.008, hq(4, 3), { end: 1 });
            s.c("tar");
            strake(s, H, U, -0.008, 0.016, 1, { end: 1 });
            s.c(0.42);
            strake(s, H, U, 0.016, 0.268, hq(6, 4), { end: 1 });
          });
        });
        wale(s, H, U.filter((u) => u > 0.12 && u < 0.92), 0.07, 0.24, 0.05, 0.006, 1);
        wale(s, H, U, 0.2, 0.62, 0.01, 0.004);
        // Deckplatte: heller Rand, dunkle Unterseite, oben Platten in dunkler Spielerfarbe, die Landebahn grau
        s.c("deck2").ext(D, 0.262, 0.278, { bev: 0 });
        s.c(0.85).ext(D, 0.277, 0.3065, { bev: 0.006 });
        const flat = (P, y, k) => s.c(k).plate(P.map(([x, z]) => [x, y, z]), DIR.y);
        flat(E, y - 0.0018, hq("tar", 0.03));
        tiles(s, E, y - 0.0004, 0.23, 0.094, () => s.rnd() * 0.09);
        flat(B, y, hq("tar", "#4f565a"));
        tiles(s, B, y + 0.0012, 0.24, 0.0745, () => grey[(s.rnd() * 4) | 0], { yaw: a, x: A[0], z: A[1] });
        const Y = y + 0.0026;
        s.at([A[0], 0, A[1]], () => {
          // Landebahn: Randlinien, Mittellinie, Schwelle, Fangseile, Lampen
          s.c("white").dec(0.98, Y, 0.108, 1.9, 0.0075).dec(0.88, Y, -0.108, 1.7, 0.0075).dec(0.045, Y, 0, 0.012, 0.2);
          for (const z of [0.03, 0.055, 0.08]) for (const e of [-1, 1]) s.dec(0.105, Y, z * e, 0.07, 0.013);
          for (let i = 0; i < 9; i++) s.c(i % 2 ? "haz" : "white").dec(0.24 + i * 0.18, Y, 0, 0.1, 0.0075);
          for (let i = 0; i < 4; i++) {
            const u = 0.36 + i * 0.085;
            wire(s.c("tar"), [[u, Y + 0.003, -0.1], [u, Y + 0.003, 0.1]], 0.0016);
            for (const e of [-1, 1]) slab(s.c("haz"), u, Y - 0.001, 0.104 * e, 0.016, 0.005, 0.01);
          }
          s.c("lamp");
          for (let i = 0; i < 10; i++) for (const z of [-0.1, 0.1]) if (z > 0 || i < 9) s.dec(0.16 + i * 0.185, Y + 0.0004, z, 0.011, 0.006);
        }, a);
        // Katapulte mit Strahlabweisern, das rechte in Betrieb; Nummer, Sperrlinie
        for (const [z, w, e] of [[0.105, 0.03, 1], [-0.045, -0.025, 0]]) s.at([1.4, 0, z], () => {
          s.c("steel").dec(-0.36, Y, 0, 0.74, 0.013).c("pit").dec(-0.36, Y + 0.0008, 0, 0.74, 0.0045).c("white").dec(-0.36, Y - 0.0004, 0.045, 0.7, 0.004).dec(-0.36, Y - 0.0004, -0.045, 0.7, 0.004);
          for (const q of [-0.033, 0, 0.033]) {
            s.push().move(-0.79, y, q).turn("z", e ? -0.95 : -0.02);
            slab(s.c("haze2"), 0.026, 0, 0, 0.052, 0.004, 0.03);
            s.c("haz").dec(0.046, 0.0046, 0, 0.008, 0.028).pop();
            if (e) wire(s.c("dull"), [[-0.735, y, q], [-0.765, y + 0.03, q]], 0.002);
          }
        }, -w * 1.4);
        s.push().move(1.22, y + 0.001, 0.03).turn("y", PI / 2).turn("x", -PI / 2);
        mark(s, "71", 0, 0, 0.1, -1).pop();
        for (let i = 0; i < 9; i++) s.c("haz").dec(0.7 - i * 0.2, Y, 0.112 + (i > 2 ? 0.02 : 0), 0.1, 0.007);
        // Aufzüge außen am Deck: der vordere oben, der hintere unten vor dem Tor
        const lift = (x, y, z, w = 0.29, d = 0.13) => {
          s.c(0.6).ext([[x + w / 2, z], [x + w / 2, z + d - 0.03], [x + w / 2 - 0.03, z + d], [x - w / 2 + 0.03, z + d], [x - w / 2, z + d - 0.03], [x - w / 2, z]], y - 0.03, y, { bev: 0.004 });
          s.c("haz").dec(x, y + 0.0006, z + d / 2 - 0.004, w - 0.03, d - 0.026).c("deck2").dec(x, y + 0.0014, z + d / 2 - 0.004, w - 0.046, d - 0.042);
          for (const e of [-1, 1]) wire(s.c("tar"), [[x + e * (w / 2 - 0.02), 0.3, z - 0.006], [x + e * (w / 2 - 0.02), 0.1, z - 0.05]], 0.004);
        };
        lift(0.47, y, 0.322);
        lift(-0.74, 0.142, 0.262, 0.3, 0.13);
        for (const e of [-1, 1]) wire(s.c("haz"), [[-0.74 + e * 0.12, 0.264, 0.33], [-0.74 + e * 0.12, 0.142, 0.33]], 0.0016);
        // Hangartor: dunkle Öffnung in der Bordwand, innen Licht
        for (const [x, w, k] of [[-0.74, 0.29, 1], [0.47, 0.24, 1]]) {
          s.c("pit").plate(onto(H, [[x + w / 2, 0.144], [x - w / 2, 0.144], [x - w / 2, 0.255], [x + w / 2, 0.255]], 0.004), Z);
          s.c("haze2");
          for (let i = 0; i < 4; i++) s.plate(onto(H, [[x + w / 2 - 0.006, 0.252 - i * 0.012], [x - w / 2 + 0.006, 0.252 - i * 0.012], [x - w / 2 + 0.006, 0.243 - i * 0.012], [x + w / 2 - 0.006, 0.243 - i * 0.012]], 0.0055), Z);
          s.c("lamp");
          for (const e of [-0.3, 0, 0.3]) s.plate(onto(H, [[x + e * w + 0.012, 0.196], [x + e * w - 0.012, 0.196], [x + e * w - 0.012, 0.201], [x + e * w + 0.012, 0.201]], 0.0055), Z);
        }
        // Insel
        s.push().move(-0.08, 0.306, 0.258);
        house(s, plan(0.2, -0.27, 0.053, 0.05, 0.035, 4), 0, 0.125, "haze", 0.72, { over: 0.008 });
        parapet(s, plan(0.2, -0.03, 0.06, 0.06, 0.02, 4), 0.123, 0.026, 0.78, "deck2", 0.003, 0.003);
        bridge(s, plan(0.175, -0.06, 0.045, 0.045, 0.02, 4), 0.125, 0.062, "haze", 0.88, { a: 0.42, b: 0.8, d: 0.02 });
        bridge(s, plan(0.14, -0.03, 0.036, 0.036, 0.02, 4), 0.187, 0.05, "haze", 0.88, { a: 0.36, b: 0.82, d: 0.018, over: 0.012 });
        // Schornstein, schräg zurückgelegt, dahinter der achtere Radarturm
        pile(s, ["haze", [0.12, plan(-0.07, -0.21, 0.044, 0.02, 0.03, 3)], [0.225, plan(-0.085, -0.225, 0.041, 0.02, 0.03, 3)], 0.8, [0.225, plan(-0.084, -0.226, 0.042, 0.02, 0.03, 3)], [0.262, plan(-0.09, -0.231, 0.041, 0.02, 0.03, 3)], "tar", [0.262, plan(-0.091, -0.23, 0.04, 0.02, 0.03, 3)],
          [0.29, plan(-0.096, -0.234, 0.039, 0.02, 0.03, 3)], "pit", [0.284, plan(-0.1, -0.23, 0.035, 0.02, 0.03, 3)]], { round: 1 });
        for (const x of [-0.125, -0.165, -0.205]) rev(s, x, 0.282, 0, ["gun", [0, 0.0145], [0.03, 0.0145], "pit", [0.02, 0.012]], hq(8, 6));
        rev(s, -0.235, 0.12, 0, ["haze", [0, 0.022], [0.05, 0.02], "white", [0.052, 0.022], [0.066, 0.034], [0.09, 0.034], [0.108, 0.02], [0.112, 0]], hq(12, 8));
        // Mast mit Rahen, Plattform und Leinen
        const m = [0.03, 0.53, 0];
        pole(s.c("haze"), [0.05, 0.235, 0], m, 0.0085, 0.0045);
        s.mir(() => {
          pole(s, [0.0, 0.235, 0.028], [0.034, 0.44, 0], 0.005, 0.004, 5);
          for (const [h, w] of [[0.45, 0.115], [0.375, 0.085]]) {
            pole(s.c("haze"), [0.037, h, 0], [0.034, h + 0.008, w], 0.004, 0.002, 4);
            s.c("lamp").box(0.034, h + 0.008, w, 0.009, 0.011, 0.009);
            wire(s.c("rope"), [[0.035, h, w * 0.85], [0.0, 0.24, 0.036]], 0.0011);
          }
        });
        rev(s, 0.041, 0.325, 0, ["haze", [0, 0.012], [0.012, 0.03], 0.8, [0.016, 0.03]], hq(10, 7));
        s.c("tar");
        wire(s, [[0.03, 0.52, 0], [-0.22, 0.236, 0]], 0.0012);
        s.push().move(0.066, 0.345, 0).turn("z", -0.15);
        rev(s, 0, 0, 0, ["haze2", [0.0, 0.006], [0.006, 0.02], [0.012, 0.032], "white", [0.013, 0.029], [0.007, 0.008]], hq(12, 8), "x").pop();
        s.mir((_, k) => {
          s.at([0.03, 0.062, 0.0532], () => mark(s, "71", 0, 0, 0.062, k));
          for (const x of [0.12, -0.05, -0.11, -0.17]) s.at([x, 0.09, 0.053], () => port(s, 0.0085));
          for (const x of [0.14, -0.225]) s.at([x - 0.02, 0.001, 0.0525], () => door(s, 0.026, 0.05));
          ladder(s, [-0.08, 0.01, 0.055], [-0.08, 0.122, 0.055], 0.012, DIR.x);
          rev(s, 0.09, 0.158, 0.056, ["gun", [-0.012, 0.007], [0.004, 0.012], "lamp"], hq(8, 6), "x", { both: 1 });
          fence(s, [[-0.03, 0.125, 0.052], [-0.2, 0.125, 0.052]], 0.024);
        });
        hand(s, 0.12, 0.128, 0.052, "suit", 0.04);
        hand(s, 0.09, 0.128, -0.052, "olive", 0.04);
        s.pop();
        // Laufgang mit Reling und Fangnetz knapp unter der Deckskante, links und rechts
        const walkway = (L, y = 0.277) => {
          const O = grow(L, 0, 0);
          for (let i = 1; i < O.length; i++) {
            const [p, q] = [L[i - 1], L[i]],
              d = hypot(q[0] - p[0], q[1] - p[1]),
              n = [-(q[1] - p[1]) / d, (q[0] - p[0]) / d].map((v) => v * (p[1] > 0 ? 1 : -1) * sign(p[0] - q[0]) * -1),
              w = (p, k, h = 0) => [p[0] + n[0] * k, y + h, p[1] + n[1] * k];
            s.c("haze2").plate([w(p, -0.004), w(q, -0.004), w(q, 0.024), w(p, 0.024)], DIR.y).plate([w(p, 0.024), w(q, 0.024), w(q, 0.024, -0.012), w(p, 0.024, -0.012)], [n[0], 0, n[1]])
              .plate([w(p, 0.024, -0.012), w(q, 0.024, -0.012), w(q, -0.004, -0.02), w(p, -0.004, -0.02)], DIR["-y"]);
            fence(s, [w(p, 0.022), w(q, 0.022)], 0.025, { d: 0.09 });
          }
        };
        walkway([[0.66, 0.325], [0.98, 0.294], [1.3, 0.219]]);
        walkway([[0.28, 0.325], [-0.52, 0.325]]);
        walkway([[1.3, -0.186], [0.92, -0.281], [0.62, -0.328]]);
        walkway([[0.2, -0.385], [-0.46, -0.385], [-0.98, -0.343]]);
        // Konsolen unter dem ausladenden Deck
        for (let i = 0; i < hq(10, 5); i++) {
          const x = 0.72 - i * hq(0.17, 0.34),
            z = -min(0.36, x > 0.25 ? 0.385 - (x - 0.25) * 0.154 : 0.385) + 0.012,
            [, , w] = H.side(x, 0.19);
          s.c(0.34).plate([[x, 0.264, z], [x, 0.264, -w], [x, 0.185, -w]], DIR.x).plate([[x - 0.008, 0.264, z], [x - 0.008, 0.264, -w], [x - 0.008, 0.185, -w]], DIR["-x"]).plate([[x, 0.264, z], [x, 0.185, -w], [x - 0.008, 0.185, -w], [x - 0.008, 0.264, z]], [0, -1, -0.5]);
        }
        // Flakstände auf Ausbauten
        for (const [x, z, b] of [[-1.24, -0.335, -2], [-1.26, 0.345, 2.1], [0.8, -0.335, -1], [-0.98, 0.35, 1.6]]) {
          rev(s, x, 0.215, z * 0.94, [0.42, [0, 0.012], [0.035, 0.05], [0.05, 0.052]], hq(8, 6));
          flak(s, x, 0.264, z, 0.05, b);
        }
        // Lotsenstand mit Landelicht links achtern
        s.at([-1.0, 0.29, -0.375], () => {
          slab(s.c("haze2"), 0, -0.014, 0, 0.09, 0.01, 0.06);
          s.c("tar").box(0.03, 0, -0.012, 0.006, 0.034, 0.04);
          s.c("glow").dec(0.0265, 0.02, -0.012, 0.03, 0.005, "-x").c("lamp").dec(0.0265, 0.011, -0.012, 0.007, 0.012, "-x");
          hand(s, -0.02, -0.004, 0.006, "haz", 0.045);
        });
        // Bordwand: Nummer, Bullaugen, Boote in Nischen, Anker, Rost
        s.mir((_, k) => {
          H.on(s, 1.06, 0.13, () => mark(s, "71", 0, 0, 0.09, k));
          H.on(s, 1.22, 0.165, () => {
            streak(s, 0.022, 0.1);
            anchor(s, 0.075);
          });
          for (let i = 0; i < hq(12, 7); i++) H.on(s, 0.9 - i * hq(0.17, 0.3), 0.158, () => (abs(0.9 - i * hq(0.17, 0.3) + 0.74) < 0.17 && k > 0 ? 0 : port(s, 0.008)));
          for (const x of [0.72, 0.18, -0.34, -1.12]) H.on(s, x, 0.198, () => streak(s, 0.013, 0.1));
          for (const x of k > 0 ? [-0.3, -0.08] : [0.12, -0.12, -0.36]) {
            H.on(s, x, 0.214, () => slab(s.c("pit"), 0, -0.004, 0, 0.19, 0.06, 0.006));
            const w = H.side(x, 0.2)[2];
            s.at([x, 0.2, w + 0.02], () => skiff(s, 0.15));
            for (const e of [-0.045, 0.045]) wire(s.c("haze"), [[x + e, 0.262, w + 0.004], [x + e, 0.262, w + 0.022], [x + e, 0.226, w + 0.022]], 0.0024);
          }
        });
        // Heck: offene Galerie, Tor, Lampen, Name
        const hx = H.at(1, 0.2)[0];
        s.c("pit").box(hx - 0.0015, 0.19, 0, 0.006, 0.062, 0.3).c("haze");
        for (const z of [-0.1, 0, 0.1]) s.box(hx - 0.006, 0.188, z, 0.006, 0.066, 0.006);
        fence(s, [[hx - 0.006, 0.19, -0.15], [hx - 0.006, 0.19, 0.15]], 0.026);
        s.c("lamp").box(hx - 0.004, 0.242, 0.05, 0.004, 0.006, 0.03).box(hx - 0.004, 0.242, -0.05, 0.004, 0.006, 0.03);
        // Geparkte Maschinen: Bug, vorderer Aufzug, hinter der Insel, eine im Aufzug, eine am Katapult
        for (const [x, z, b, o] of [[0.98, 0.215, -0.75], [0.82, 0.245, -0.75], [0.66, 0.25, -0.75], [0.47, 0.385, -1.45, { open: 1 }], [-0.5, 0.245, -1.2, { fold: 1 }], [-0.62, 0.245, -1.2, { fold: 1 }], [-0.86, 0.245, -1.25, { fold: 1 }], [0.71, 0.076, 0.04], [0.12, 0.165, -0.45, { v: 0.95 }]])
          jet(s, x, y + 0.0015, z, b, o);
        jet(s, -0.74, 0.1435, 0.325, -0.1, { fold: 1 });
        // Hubschrauber achtern
        s.at([-1.13, y + 0.001, 0.2], () => {
          const B = cell({ y: [[0.06, 0.03], [-0.03, 0.034], [-0.13, 0.042]], up: [[0.062, 0.004], [0.04, 0.02], [0, 0.024], [-0.04, 0.012], [-0.13, 0.005]], w: [[0.062, 0.004], [0.04, 0.018], [-0.02, 0.019], [-0.05, 0.008], [-0.13, 0.004]], e: 0.8 });
          skin(s, B, [0.062, 0.042, 0.01, -0.03, -0.055, -0.13], hq(8, 6), (x, a) => (x > 0.02 && sin(a) > 0.1 ? "glass" : 0.95));
          s.c(0.95).box(-0.13, 0.04, 0, 0.022, 0.03, 0.004).c("gun").box(0, 0.05, 0, 0.01, 0.02, 0.01);
          s.mir(() => wire(s.c("dull"), [[0.03, 0.002, 0.02], [-0.04, 0.002, 0.02]], 0.0022) && wire(s, [[0, 0.016, 0.012], [0, 0.002, 0.02]], 0.002));
        }, -0.35);
        // Schlepper, Bordkran, Mannschaft in ihren Farben
        const tug = (x, z, b) => s.at([x, y + 0.001, z], () => {
          slab(s.c("haz"), 0, 0.004, 0, 0.05, 0.012, 0.028, 0.92, 0.9);
          slab(s, -0.014, 0.014, 0, 0.012, 0.012, 0.022).c("rub").box(0.014, 0, 0, 0.011, 0.01, 0.031).box(-0.014, 0, 0, 0.011, 0.01, 0.031);
        }, b);
        tug(0.27, 0.1, 0.4);
        tug(-0.42, 0.13, 1.2);
        tug(0.54, 0.2, -0.3);
        s.at([-0.4, y + 0.001, 0.285], () => {
          slab(s.c("haz"), 0, 0.008, 0, 0.085, 0.022, 0.044).c("rub").box(0.026, 0, 0, 0.018, 0.014, 0.05).box(-0.026, 0, 0, 0.018, 0.014, 0.05);
          slab(s.c("glass"), 0.03, 0.03, 0.01, 0.018, 0.014, 0.018);
          for (const e of [-1, 1]) wire(s.c("haz"), [[-0.03, 0.03, 0.008 * e], [0.075, 0.115, 0.004 * e], [-0.015, 0.03, 0.008 * e]], 0.003);
          wire(s.c("tar"), [[0.074, 0.114, 0], [0.074, 0.06, 0]], 0.0013);
        }, 0.2);
        for (const [x, z, k] of [[0.79, 0.135, "haz"], [0.68, 0.0, "white"], [0.75, 0.02, "olive"], [0.32, 0.05, "haz"], [0.2, 0.09, "olive"], [-0.3, 0.12, "white"], [-0.68, 0.13, "haz"], [-1.02, 0.12, "olive"], [0.56, 0.12, "haz"], [1.12, 0.2, "white"]].slice(0, hq(10, 6)))
          hand(s, x, y, z, k, 0.045, k);
      });
      part("launcher", { at: [1.02, 0.292, 0.332], mv: "aim" }, (s) => {
        rev(s, 0, -0.03, 0, ["haze2", [0, 0.03], [0.034, 0.024], [0.045, 0.014]], hq(10, 7));
        s.turn("z", 0.42);
        slab(s.c(0.85), 0, 0.012, 0, 0.1, 0.052, 0.078, 1, 1);
        s.c("pit");
        for (const [u, z] of [[0.026, -0.022], [0.026, 0.001], [0.026, 0.024], [0.05, -0.022], [0.05, 0.001], [0.05, 0.024]]) s.dec(0.0508, u, z, 0.017, 0.017, "x");
        for (const z of [-0.0395, 0.0395]) s.c("haze2").box(0, 0.02, z, 0.09, 0.01, 0.003);
      });
      scanner(part, -0.05, 0.845, 0.258, 0.19, 0.052);
      part("rotor", { at: [-1.13, 0.378, 0.2], mv: "spin", sp: 5 }, (s) => blades(s, 4, 0.006, 0.115, { c: 0.011, tw: 0, t: 0.002 }));
      ensign(part, -0.055, 0.75, 0.258, 0.12, 0.07);
      return { muz: [[1, 0.09, 0.09, 0]] };
    };

    // ---- Riesen: Ketten, Platten, Nieten ----
    C.grip = ["#857b6d", "metal"]; // Kettenglieder, blank gefahren
    C.eye = ["#ffb347", "lamp"];
    /** Kettenlauf um Kreise [[x, y, r], …]: at(t, d) ist der Punkt beim Anteil t des Umlaufs, um d nach innen versetzt. */
    const loop = (K) => {
      const H = steps(0, TAU, 96).slice(1).map((a) => {
          const [c, d] = [cos(a), sin(a)],
            f = ([x, y, r]) => x * c + y * d + r,
            q = K.reduce((m, p) => (f(p) > f(m) ? p : m));
          return [q[0] + c * q[2], q[1] + d * q[2]];
        }),
        S = [0],
        at = (i) => H[i % H.length];
      H.forEach((p, i) => S.push(S[i] + hypot(at(i + 1)[0] - p[0], at(i + 1)[1] - p[1])));
      return (t, d = 0) => {
        const u = (((t % 1) + 1) % 1) * S[H.length];
        let i = 0;
        while (S[i + 1] < u) i++;
        const [a, b, l] = [at(i), at(i + 1), S[i + 1] - S[i]],
          f = (u - S[i]) / l;
        return [mix(a[0], b[0], f) - ((b[1] - a[1]) / l) * d, mix(a[1], b[1], f) + ((b[0] - a[0]) / l) * d];
      };
    };
    /**
     * Raupenlaufwerk der rechten Seite von x0 bis x1, h hoch, Mitte z, w breit: n Glieder mit Stollen, k Laufrollen (Radius r),
     * oben vorn und hinten Räder (Radius R0), a: Rampe an beiden Enden, v: Farbe der Rollen.
     */
    const tread = (s, { x0, x1, h, z, w, n, k, r, R0, a, v = "haze2" }) => {
      const t = 0.017,
        g = 0.006, // Höhe der Stollen
        q = R0 + t,
        A = loop([[x1 - q, h - q, q], [x0 + q, h - q, q], [x0 + a + r, r + t, r + t], [x1 - a - r, r + t, r + t]]),
        [i0, i1] = [z - w / 2, z + w / 2];
      for (let i = 0; i < n; i++) {
        if (A((i + 0.5) / n)[1] > h - 0.012) continue; // oben deckt sie der Laufgang
        const P = (f, d) => A((i + f) / n, d),
          out = [...P(0.5, 0), 0].map((c, j) => (j < 2 ? c - P(0.5, 0.01)[j] : 0)),
          face = (f, d, e, b) => s.plate([[...P(f, d), i0], [...P(e, b), i0], [...P(e, b), i1], [...P(f, d), i1]], out);
        s.c("grip");
        face(0.04, g, 0.96, g);
        s.plate([[...P(0.04, g), i1], [...P(0.96, g), i1], [...P(0.96, t + 0.006), i1], [...P(0.04, t + 0.006), i1]], Z);
        if (fein()) {
          face(0.36, 0, 0.64, 0);
          for (const [f, e] of [[0.36, -1], [0.64, 1]]) s.plate([[...P(f, 0), i0], [...P(f, g), i0], [...P(f, g), i1], [...P(f, 0), i1]], sub([...P(0.5 + e * 0.4, 0), 0], [...P(0.5, 0), 0]));
        }
        s.c("tar");
        face(0.96, g * 1.6, 1.04, g * 1.6);
      }
      s.c("mud").plate(steps(0, 1, 16).slice(1).map((f) => [...A(f, t), i1 - 0.034]), Z);
      slab(s.c("mil"), (x0 + x1) / 2, r + t - 0.012, i1 - 0.024, x1 - x0 - 2 * a - r, 0.03, 0.024);
      // Antriebs- und Leitrad stecken hinter der Schürze
      for (const x of [x0 + q, x1 - q]) rev(s, x, h - q, i1 - 0.012, ["gun", [0, R0 * 0.94], [0.006, R0 * 0.9]], hq(10, 7), "z", { both: 0 });
      for (const x of steps(x0 + a + r, x1 - a - r, k - 1))
        rev(s, x, r + t, i1 - 0.012, ["rub", ...hq([[-0.016, r]], []), [0.004, r], v, [0.004, r * 0.78], [-0.008, r * 0.46], "steel", [0.01, r * 0.28]], hq(10, 7), "z");
      return s;
    };
    /** Nietenreihe von a nach b auf einer Fläche mit der Normalen o, etwa alle d eine. Nur ab high. */
    const rivets = (s, a, b, o, d = 0.03, r = 0.0034) => {
      if (!fein()) return s;
      const n = max(1, Math.round(hypot(...sub(b, a)) / d)),
        u = unitv(sub(b, a)),
        v = cross(o, u);
      for (let i = 0; i <= n; i++) {
        const p = a.map((x, j) => mix(x, b[j], i / n)),
          q = [0.5, 2.6, 4.7].map((w) => p.map((x, j) => x + (u[j] * cos(w) + v[j] * sin(w)) * r)),
          t = p.map((x, j) => x + o[j] * r * 0.8);
        q.forEach((e, j) => s.tri(e, q[(j + 1) % 3], t, sub(mid([e, q[(j + 1) % 3]]), p).map((x, c) => x + o[c] * r)));
      }
      return s;
    };
    /** Scheinwerfer auf Gabel bei (x, y, z), strahlt um yaw gedreht nach vorn, um tilt gehoben. */
    const beam = (s, x, y, z, r = 0.02, yaw = 0, tilt = 0) =>
      s.at([x, y, z], () => {
        rev(s, 0, 0, 0, ["gun", [0, r * 0.7], [r * 0.4, r * 0.5]], hq(6, 5));
        s.push().move(0, r * 1.35, 0).turn("z", tilt);
        rev(s, 0, 0, 0, ["gun", [-r * 0.9, r * 0.5], [-r * 0.2, r], "steel", [r * 0.75, r * 1.06], [r * 0.75, r * 0.88], "lamp", [r * 0.55, r * 0.86]], hq(10, 7), "x", { both: 1 }).pop();
      }, yaw);
    /** Vierlingsflak auf Drehkranz, Rohre um tilt gehoben. */
    const quad = (s, tilt = 0.5) => {
      rev(s, 0, 0, 0, ["gun", [0, 0.09], [0.008, 0.09], "mil", [0.012, 0.05], [0.04, 0.04]], hq(12, 8));
      for (const e of [-1, 1]) slab(s.c("mil"), -0.01, 0.03, e * 0.052, 0.07, 0.07, 0.012, 0.6);
      s.push().move(0, 0.086, 0).turn("z", tilt);
      slab(s.c("gun"), -0.02, -0.024, 0, 0.08, 0.05, 0.086, 0.9, 0.9);
      for (const y of [-0.012, 0.018]) for (const z of [-0.03, 0.03]) rev(s, 0.02, y, z, ["dull", [0, 0.0095], [0.07, 0.009], [0.07, 0.0055], [0.185, 0.005], ...hq(["gun", [0.185, 0.0078], [0.21, 0.0078]], []), "pit"], hq(6, 5), "x");
      s.c(0.8);
      for (const e of [-1, 1]) s.plate([[0.05, -0.05, e * 0.02], [0.05, -0.05, e * 0.095], [0.035, 0.06, e * 0.095], [0.035, 0.06, e * 0.02]], DIR.x).plate([[0.048, -0.05, e * 0.02], [0.048, -0.05, e * 0.095], [0.033, 0.06, e * 0.095], [0.033, 0.06, e * 0.02]], DIR["-x"]);
      return s.pop();
    };

    // Behemoth: Landschiff auf vier Raupen, zwei Felder lang. Pflugschar mit Reißzähnen, Drillingsturm, Brückenturm, zwei Schlote
    M.b = (part) => {
      const D = 0.5, // Hauptdeck
        F = 0.372, // Laufgang über den Ketten
        T = { h: 0.335, z: 0.355, w: 0.2, n: hq(24, 18), k: 4, r: 0.056, R0: 0.062, a: 0.075 },
        BOGIE = [[0.13, 1.3], [-1.345, -0.13]],
        /** Halber Rumpfumriss: Bugplatte bis x1, Flanke b, Heck bis x0. */
        hull = (x1, b, x0, f = 0.2) => [[x1, f], [x1 - 0.1, b], [x0 + 0.08, b], [x0, b - 0.09]],
        deck = [[1.02, 0.2], [0.93, 0.292], [-1.2, 0.292], [-1.27, 0.2]];
      part("hull", (s) => {
        pile(s, ["gun", [0.1, hull(1.2, 0.19, -1.28)], [0.17, hull(1.26, 0.245, -1.36)], "mil", [0.17, hull(1.26, 0.245, -1.36)], [0.33, hull(1.27, 0.25, -1.38)], 0.42, [F, hull(1.235, 0.262, -1.37)], [D - 0.012, [[1.05, 0.21], [0.95, 0.304], [-1.2, 0.304], [-1.285, 0.21]]],
          0.85, [D - 0.012, [[1.055, 0.214], [0.953, 0.309], [-1.203, 0.309], [-1.29, 0.214]]], [D + 0.004, [[1.05, 0.212], [0.95, 0.307], [-1.2, 0.307], [-1.287, 0.212]]], [D + 0.004, deck], "deck2", [D, deck]]);
        // Decksplatten, um den Turm und hinten dunkel
        tiles(s, sym(deck), D + 0.0014, 0.17, 0.0975, () => (s.rnd() < 0.12 ? "mil" : s.rnd() < 0.4 ? "#565c5d" : "deck2"), { gap: 0.004 });
        // Pflugschar: hohl geschwungen, leicht gepfeilt, mit Reißzähnen bemalt
        const Y = [[0.05, 0.014], [0.105, -0.008], [0.18, -0.02], [0.255, -0.01], [0.325, 0.012]],
          V = (z, i, k = 0) => [1.418 - 0.05 * (abs(z) / 0.47) + Y[i][1] + k, Y[i][0], z],
          at = (z, y, k) => {
            let i = 1;
            while (i < 4 && Y[i][0] < y) i++;
            const f = (y - Y[i - 1][0]) / (Y[i][0] - Y[i - 1][0]);
            return V(z, i, k).map((v, j) => mix(V(z, i - 1, k)[j], v, f));
          };
        s.mir(() => {
          const zz = steps(0, 0.47, hq(4, 2));
          s.soft(() => {
            for (let j = 1; j < zz.length; j++) for (let i = 1; i < 5; i++) s.c("iron").plate([V(zz[j - 1], i - 1), V(zz[j], i - 1), V(zz[j], i), V(zz[j - 1], i)], DIR.x);
          });
          s.c("mil").plate([[1.395, 0.05, 0], [1.345, 0.05, 0.47], [1.35, 0.325, 0.47], [1.4, 0.325, 0]], DIR["-x"]).plate([V(0.47, 0), V(0.47, 2), V(0.47, 4), [1.35, 0.325, 0.47], [1.345, 0.05, 0.47]], Z);
          for (let i = 0; i < 6; i++) s.c(i % 2 ? "haz" : "tar").plate([V((i * 0.47) / 6, 4), V(((i + 1) * 0.47) / 6, 4), [1.4 - 0.05 * ((i + 1) / 6), 0.325, ((i + 1) * 0.47) / 6], [1.4 - (0.05 * i) / 6, 0.325, (i * 0.47) / 6]], DIR.y);
          // Zähne: oben lang, unten kurz dazwischen, der Eckzahn am größten
          for (let i = 0; i < 5; i++) {
            const z = 0.047 + i * 0.09,
              h = i == 2 ? 0.15 : 0.105;
            s.c("white").plate([at(z - 0.036, 0.31, 0.002), at(z + 0.036, 0.31, 0.002), at(z, 0.31 - h, 0.004)], DIR.x);
            if (i < 4) s.plate([at(z + 0.018, 0.075, 0.002), at(z + 0.072, 0.075, 0.002), at(z + 0.045, 0.165, 0.004)], DIR.x);
          }
          // Schneide mit Reißhaken, Schubarme
          for (let i = 0; i < 5; i++) slab(s.c("steel"), 1.428 - 0.05 * ((0.047 + i * 0.09) / 0.47), 0.022, 0.047 + i * 0.09, 0.034, 0.05, 0.03, 0.4, 0.8, -0.008);
          for (const y of [0.12, 0.25]) pole(s.c("steel"), [1.2, y - 0.02, 0.17], [1.385, y, 0.2], 0.016, 0.012, 5), pole(s.c("gun"), [1.2, y - 0.02, 0.17], [1.3, y - 0.01, 0.185], 0.022, 0.022, 5);
          // Augen: Scheinwerfer im Bugpanzer, dazwischen der Sehschlitz
          s.push().move(1.158, 0.43, 0.13).turn("z", 0.5);
          rev(s, 0, 0, 0, ["gun", [-0.03, 0.05], [0.014, 0.048], "steel", [0.018, 0.041], "eye", [0.008, 0.039]], hq(12, 8), "x");
          // Lid: Panzerblende, zur Mitte hin gesenkt, das gibt den bösen Blick
          const L = (e, y, z) => [e, y, -z],
            [lo, hi] = [[[0.056, -0.004], [-0.056, 0.03]], [[0.05, 0.05], [0.02, 0.062], [-0.03, 0.06], [-0.056, 0.044]]];
          s.c(0.72).plate([...lo.map(([z, y]) => L(0.034, y, z)), ...[...hi].reverse().map(([z, y]) => L(0.012, y, z))], DIR.x);
          s.c("gun").plate([...lo.map(([z, y]) => L(0.034, y, z)), ...[...lo].reverse().map(([z, y]) => L(0.01, y - 0.004, z))], DIR["-y"]);
          for (let i = 1; i < 4; i++) s.c(0.72).plate([L(0.012, hi[i - 1][1], hi[i - 1][0]), L(0.012, hi[i][1], hi[i][0]), L(-0.04, hi[i][1], hi[i][0]), L(-0.04, hi[i - 1][1], hi[i - 1][0])], DIR.y);
          s.pop();
        });
        slab(s.c("mil"), 1.115, 0.43, 0, 0.09, 0.05, 0.13, 0.55, 0.85, -0.02);
        s.c("glass").plate([[1.153, 0.445, -0.048], [1.153, 0.445, 0.048], [1.143, 0.463, 0.046], [1.143, 0.463, -0.046]], [1, 0.5, 0]);
        s.mir((_, k) => {
          BOGIE.forEach(([x0, x1], j) => {
            tread(s, { ...T, x0, x1 });
            // Laufgang: Kettenabdeckung mit herabgezogenen Enden, Trittplatten
            s.c(0.46).side([[x1 + 0.03, 0.27], [x1 - 0.055, F], [x0 + 0.055, F], [x0 - 0.03, 0.27], [x0 - 0.018, 0.262], [x0 + 0.06, F - 0.02], [x1 - 0.06, F - 0.02], [x1 + 0.018, 0.262]], 0.25, 0.47);
            s.c("deck2").plate([[x1 - 0.09, 0.318], [x1 - 0.09, 0.438], [x0 + 0.09, 0.438], [x0 + 0.09, 0.318]].map(([x, z]) => [x, F + 0.0012, z]), DIR.y);
            if (fein()) s.rep(9, (_, t) => s.c("mil").dec(mix(x0 + 0.14, x1 - 0.14, t), F + 0.0024, 0.378, 0.006, 0.114));
            for (const [x, e] of [[x1 + 0.03, 1], [x0 - 0.03, -1]]) for (const q of [0, 1]) s.c("haz").plate([0, 0.3].map((f) => [x - e * 0.017 * (f + q * 0.5) * 5 + e * 0.002, 0.2713 + 0.102 * (f + q * 0.5) , 0]).flatMap(([u, v], i) => (i ? [[u, v, 0.468], [u, v, 0.252]] : [[u, v, 0.252], [u, v, 0.468]])), [e, 0.8, 0]);
            // Schürzen: genietete Platten, die mittlere trägt die Nummer
            steps(x0 + 0.04, x1 - 0.04, 3).slice(1).forEach((b, i) => {
              const a = b - (x1 - x0 - 0.08) / 3 + 0.007,
                lo = i == 1 ? 0.172 : 0.198;
              s.c(i == 1 ? 0.75 : 0.52).side([[b - 0.03, lo], [b, lo + 0.03], [b, 0.352], [a, 0.352], [a, lo + 0.03], [a + 0.03, lo]], 0.458, i == 1 ? 0.471 : 0.468);
              for (const y of [0.34, lo + 0.03]) rivets(s, [a + 0.02, y, i == 1 ? 0.471 : 0.468], [b - 0.02, y, i == 1 ? 0.471 : 0.468], Z, 0.062, 0.0042);
              if (i == 1) s.push().move((a + b) / 2, 0.268, 0.4712) && mark(s, j ? "13" : "13", 0, 0, 0.09, k) && s.pop();
            });
          });
          // Mittschiffs: Tragsäule mit Seitenturm, Leitern zu beiden Seiten
          rev(s, 0, 0.12, 0.358, ["gun", [0, 0.06], [0.04, 0.098], "mil", [0.04, 0.1], [0.12, 0.1], 0.5, [0.12, 0.103], [0.225, 0.103], "mil", [0.225, 0.11], [0.258, 0.11], [0.264, 0.103]], hq(14, 9));
          for (const x of [0.112, -0.112]) ladder(s, [x, 0.05, 0.462], [x, F + 0.05, 0.462], 0.024, DIR.x, "rail", 0.03);
          // Wand über dem Laufgang: Türen, erleuchtete Fenster, Leitungen, Steigleitern
          const wall = (x, y, f) => s.push().move(x, y, 0.262 + (y - F) * 0.36 + 0.0012).turn("x", 0.32) && f(s) && s.pop();
          for (const x of [0.82, 0.68, 0.54, 0.24, -0.3, -0.44, -0.72, -0.86, -1.0]) wall(x, 0.452, () => s.c("gun").dec(0, 0, 0, 0.03, 0.026, "z").c("lamp").dec(0, 0, 0.0012, 0.021, 0.017, "z"));
          for (const x of [0.4, -0.58]) wall(x, F + 0.002, () => door(s, 0.03, 0.062, "mil"));
          for (const x of [0.12, -1.12]) ladder(s, [x, F, 0.31], [x, D + 0.03, 0.312], 0.022, DIR.x, "rail", 0.024);
          if (fein()) wire(s.c("rail"), [[0.92, 0.404, 0.284], [0.46, 0.404, 0.284], [0.44, 0.45, 0.3], [0.36, 0.45, 0.3], [0.34, 0.404, 0.284], [-0.52, 0.404, 0.284], [-0.54, 0.45, 0.3], [-0.62, 0.45, 0.3], [-0.64, 0.404, 0.284], [-1.18, 0.404, 0.284]], 0.0046);
          // Reling an Deck und Laufgang
          fence(s, [[0.94, D, 0.292], [0.4, D, 0.297], [-0.3, D, 0.297], [-0.95, D, 0.297]], 0.045, { d: 0.11, L: [1, 0.5] });
          fence(s, [[1.24, F, 0.462], [0.72, F, 0.462], [0.2, F, 0.462]], 0.042, { d: 0.11, L: [1, 0.5] });
          fence(s, [[-0.2, F, 0.462], [-0.62, F, 0.462]], 0.042, { d: 0.11, L: [1, 0.5] });
          // Gepäck auf dem Laufgang: Kettenglieder, Kisten, Fässer
          for (const [x, y, l, h, v] of [[0.98, 0.39, 0.13, 0.06, "olive"], [0.84, 0.385, 0.09, 0.045, 0.7], [-0.78, 0.39, 0.12, 0.055, "olive"], [-0.93, 0.385, 0.1, 0.07, 0.6]]) {
            slab(s.c(v), x, F, y, l, h, 0.075, 0.97, 0.94);
            if (fein()) slab(s.c("gun"), x, F, y, 0.007, h + 0.003, 0.078, 1, 0.95);
          }
          for (let i = 0; i < 3; i++) rev(s, -1.06 - i * 0.068, F, 0.4 - (i == 1) * 0.02, [i == 1 ? "haz" : "olive", [0, 0.029], [0.072, 0.029], ...hq(["gun", [0.072, 0.024]], [])], hq(9, 6));
          // Auspuff am Heck, Rücklichter
          rev(s, -1.2, 0.45, 0.24, ["rust", [-0.13, 0.026], [-0.12, 0.034], [0.05, 0.034], [0.06, 0.02], "gun", [0.1, 0.018]], hq(9, 6), "x", { both: 1 });
          s.col("#ff5a3c", "lamp").dec(-1.3835, 0.3, 0.13, 0.03, 0.022, "-x");
        });
        // Heck: Rampe mit Leiter und Lampe, Zughaken an der Kette
        slab(s.c(0.5), -1.386, 0.16, 0, 0.02, 0.17, 0.17);
        ladder(s, [-1.4, 0.17, 0.04], [-1.385, 0.42, 0.04], 0.03, Z, "rail", 0.028);
        s.c("lamp").dec(-1.386, 0.36, -0.04, 0.04, 0.016, "-x");
        chain(s, [[-1.38, 0.17, -0.13], [-1.405, 0.1, -0.08], [-1.41, 0.09, 0], [-1.405, 0.1, 0.08], [-1.38, 0.17, 0.13]], hq(0.011, 0.02), "gun");
        // Sockel des Hauptturms
        rev(s, 0.58, D, 0, ["mil", [0, 0.235], [0.012, 0.225], [0.034, 0.215], "gun", [0.034, 0.2]], hq(16, 12));
        // ---- Brückenturm in Stufen, jede mit Reling ----
        const A = plan(0.28, -0.36, 0.24, 0.12, 0.06, 3),
          E = plan(0.17, -0.3, 0.17, 0.09, 0.05, 3);
        house(s, A, D, 0.125, "mil", 0.72, { over: 0.012, th: 0.008 });
        house(s, E, D + 0.125, 0.12, "mil", 0.86, { over: 0.014, th: 0.008 });
        for (const [P, y] of [[A, 0.1262], [E, 0.2462]]) s.c("deck2").plate(sym(grow(P, -0.006)).map(([x, z]) => [x, D + y, z]), DIR.y);
        bridge(s, plan(0.2, -0.12, 0.16, 0.1, 0.03, 4), D + 0.245, 0.1, "mil", 0.97, { d: 0.029, over: 0.016, th: 0.01 });
        s.mir((_, k) => {
          // Kasemattgeschütze in Kugelblenden
          for (const [x, a] of [[0.11, 0.42], [-0.24, 0.7]]) {
            rev(s, x, D, 0.235, ["mil", [0, 0.062], [0.085, 0.06], 0.66, [0.085, 0.066], [0.093, 0.064], [0.1, 0.045]], hq(10, 7));
            s.at([x, D + 0.048, 0.235], () => rev(s, 0, 0, 0, ["gun", [0.05, 0.026], [0.068, 0.022], [0.07, 0.0125], [0.12, 0.0115], "steel", [0.12, 0.0085], [0.21, 0.0075], ...hq(["gun", [0.21, 0.011], [0.235, 0.011]], []), "pit"], hq(7, 5), "x"), a);
          }
          s.at([-0.06, D, 0.24], () => door(s, 0.032, 0.066));
          for (const x of [0.02, -0.14]) s.c("lamp").dec(x, D + 0.075, 0.2412, 0.028, 0.018, "z");
          for (const x of [0.06, 0.0, -0.17, -0.23]) s.c("lamp").dec(x, D + 0.195, 0.1712, 0.026, 0.018, "z");
          s.at([-0.09, D + 0.126, 0.17], () => door(s, 0.03, 0.062));
          fence(s, [[0.13, D + 0.125, 0.235], [-0.05, D + 0.125, 0.245], [-0.3, D + 0.125, 0.245], [-0.36, D + 0.125, 0.19]], 0.042, { d: 0.06, L: [1, 0.5] });
          ladder(s, [-0.34, D, 0.215], [-0.3, D + 0.13, 0.17], 0.024, Z, "rail", 0.024);
          // Nock: offene Brücke mit Scheinwerfer und Ausguck
          slab(s.c("mil"), 0.0, D + 0.24, 0.225, 0.13, 0.008, 0.15);
          for (const x of [0.05, -0.05]) wire(s.c("dull"), [[x, D + 0.24, 0.285], [x, D + 0.17, 0.17]], 0.0045);
          s.c(0.85);
          for (const q of [[[0.066, 0.17], [0.066, 0.3]], [[0.066, 0.3], [-0.066, 0.3]], [[-0.066, 0.3], [-0.066, 0.17]]]) {
            const [[a, b], [c, d]] = q,
              n = [d - b, 0, a - c];
            s.plate([[a, D + 0.248, b], [c, D + 0.248, d], [c, D + 0.283, d], [a, D + 0.283, b]], n, 1);
          }
          beam(s, 0.03, D + 0.248, 0.262, 0.021, -0.15, 0.08);
          beacon(s, 0.0, D + 0.268, 0.304, k, 0.01);
          if (fein()) hand(s, -0.03, D + 0.248, 0.215, "suit", 0.052);
        });
        // Dreibeinmast mit Rahen, Stagen zu den Schloten
        s.c("gun");
        const top = [-0.21, 1.1, 0];
        for (const [x, z] of [[-0.27, 0.1], [-0.27, -0.1], [-0.13, 0]]) pole(s, [x, x > -0.2 ? D + 0.34 : D + 0.245, z], top, 0.0085, 0.0055, hq(6, 4));
        pole(s, [-0.21, 1.06, 0], [-0.21, 1.18, 0], 0.0045, 0.0025, 4);
        wire(s, [[-0.21, 1.13, -0.1], [-0.21, 1.13, 0.1]], 0.003);
        rev(s, -0.21, 0.97, 0, ["mil", [0, 0.03], [0.006, 0.045], [0.01, 0.045]], hq(10, 6));
        s.c("tar");
        for (const e of [-1, 1]) wire(s, [[-0.21, 1.13, 0.095 * e], [-0.74, 0.99, 0.03 * e], [-1.24, D + 0.1, 0.16 * e]], 0.0014);
        // ---- Kesselhaus mit zwei Schloten ----
        house(s, plan(-0.42, -0.93, 0.19, 0.05, 0.04, 2), D, 0.1, "mil", 0.6, { over: 0.008 });
        for (const x of [-0.545, -0.775]) funnel(s, x, D + 0.1, 0, { l: 0.082, w: 0.066, h: 0.4, lean: 0.11, k: "mil", v: 0.7, band: [0.4, 0.74] });
        s.mir(() => {
          // Feuerung glimmt durch die Roste, Lüfter, Dampfleitung
          for (const x of [-0.5, -0.66, -0.82]) {
            s.c("gun").dec(x, D + 0.05, 0.1912, 0.1, 0.052, "z").col("#ff7a2c", "glow");
            for (let i = 0; i < hq(4, 2); i++) s.dec(x, D + 0.05 + (i - hq(1.5, 0.5)) * hq(0.012, 0.022), 0.1924, 0.082, 0.004, "z");
          }
          for (const [x, z, h] of [[-0.46, 0.14, 0.085], [-0.66, 0.145, 0.07]]) cowl(s, x, D + 0.095, z, 0.022, h, "mil", 0.25);
          if (fein()) wire(s.c("rail"), [[-0.9, D + 0.02, 0.21], [-0.44, D + 0.02, 0.21], [-0.4, D + 0.03, 0.245], [-0.36, D + 0.03, 0.245]], 0.006);
        });
        // Laufbrücke vom Turm zum ersten Schlot
        slab(s.c("deck2"), -0.38, D + 0.238, 0, 0.17, 0.007, 0.075);
        for (const e of [-1, 1]) fence(s, [[-0.3, D + 0.245, 0.036 * e], [-0.465, D + 0.245, 0.036 * e]], 0.036, { d: 0.05, L: [1, 0.5] });
        // Flakstand auf dem Achterdeck
        rev(s, -1.08, D, 0, ["mil", [0, 0.15], [0.05, 0.145], 0.78, [0.05, 0.168], [0.098, 0.172], [0.098, 0.163], "deck2", [0.056, 0.16]], hq(16, 11));
        if (fein()) {
          for (const [x, z, k] of [[-0.97, 0.05, "suit"], [-1.16, -0.1, "olive"]]) hand(s, x, D + 0.056, z, k, 0.054);
          hand(s, 0.33, D, 0.262, "olive", 0.054);
          for (let i = 0; i < 5; i++) slab(s.c("brass"), -1.2 + 0.013 * i, D + 0.056, 0.03 + 0.011 * i, 0.03, 0.03, 0.008);
        }
      });
      const muz = turret(part, [0.58, D + 0.034, 0], { l: 0.5, w: 0.46, h: 0.165, n: 3, d: 0.122, r: 0.026, len: 0.52, v: 0.92, k: "mil", ears: 1, nose: 0.36, more: (s) => {
        // Dachstreifen, Ausstieg, Beladeklappen, Ersatzglieder an der Flanke
        s.c("white").dec(-0.02, 0.1665, 0.0, 0.035, 0.27);
        for (const e of [-1, 1]) for (let i = 0; i < hq(4, 2); i++) slab(s.c("link"), -0.1 + i * hq(0.036, 0.07), 0.05, e * 0.232, hq(0.03, 0.06), 0.06, 0.012, 0.9);
        rivets(s, [-0.12, 0.1665, -0.17], [-0.12, 0.1665, 0.17], DIR.y, 0.034);
      } });
      const waist = [[0, F + 0.012, 0.358], [0, F + 0.012, -0.358]];
      part("side", { at: waist, mv: "aim" }, (s) => {
        // Seitentürme: flache Kuppel, Zwilling
        rev(s, 0, 0, 0, ["mil", [0, 0.084], [0.03, 0.084], 0.88, [0.034, 0.086], [0.05, 0.074], [0.064, 0.044], [0.068, 0.0]], hq(16, 9));
        slab(s.c("mil"), 0.06, 0.006, 0, 0.06, 0.044, 0.09, 0.7, 0.9);
        for (const e of [-1, 1]) rev(s, 0.08, 0.026, e * 0.024, ["gun", [0, 0.012], [0.03, 0.0115], [0.032, 0.0082], [0.15, 0.007], ...hq([[0.15, 0.0098], [0.17, 0.0098]], []), "pit"], hq(7, 5), "x");
      });
      part("director", { at: [0.03, D + 0.345, 0], mv: "aim" }, (s) => {
        // Leitstand mit langem Entfernungsmesser
        rev(s, 0, 0, 0, ["mil", [0, 0.07], [0.028, 0.068], "glass", [0.03, 0.062], [0.044, 0.062], 0.96, [0.044, 0.074], [0.054, 0.072], [0.072, 0.03]], hq(14, 9));
        for (const e of [-1, 1]) rev(s, 0.01, 0.037, 0.055 * e, ["mil", [0, 0.017], [0.085 * e, 0.0135], "white", [0.085 * e, 0.0145], [0.098 * e, 0.0145], "mil", [0.115 * e, 0.0135], "glass"], hq(8, 6), "z");
      });
      part("flak", { at: [-1.08, D + 0.056, 0], mv: "aim" }, (s) => quad(s, 0.6));
      scanner(part, -0.21, 0.99, 0, 0.17, 0.045, 1.2);
      ensign(part, -0.215, 1.175, 0, 0.17, 0.085);
      return { muz };
    };

    // ---------- Stellung und Brücke ----------
    Object.assign(C, {
      beton: ["#a39d8e", "concrete"],
      beton2: ["#7f796c", "concrete"],
      earth: ["#6d5f4b"],
      rung: ["#6b6d68", "metal"], // Verbände, Beschläge
    });
    const SACK = ["#a5966e", "#948560", "#b0a27b", "#9b8d6a"].map((k) => ((C[k + "s"] = [k, "canvas"]), k + "s")),
      BEAM = ["#7d6a4d", "#8a7657", "#6f5e45", "#94805f", "#837052"],
      RAG = ["#59633c", "#6b7145", "#7f7850", "#485634"].map((k) => ((C[k + "n"] = [k, "canvas"]), k + "n"));
    /** Sandsack auf (x, y, z), quer zur Richtung yaw, l lang: Kissen aus zwei weichen Gängen. */
    const sack = (s, x, y, z, yaw, l = 0.104, h = 0.04) =>
      s.at([x, y, z], () => {
        const Q = (a, b, t) => (fein() ? [[a, b * 0.62], [a * 0.5, b], [-a * 0.5, b], [-a, b * 0.62], [-a, -b * 0.62], [-a * 0.5, -b], [a * 0.5, -b], [a, -b * 0.62]] : [[a, b], [-a, b], [-a, -b], [a, -b]]).map(([u, v]) => [u, t, v]),
          L = [Q(0.026, l * 0.46, 0), Q(0.033, l * 0.52, h * 0.46), Q(0.021, l * 0.42, h)],
          n = L[0].length;
        s.c(SACK[(s.rnd() * 4) | 0]).soft(() => {
          for (const [A, B] of [[L[0], L[1]], [L[1], L[2]]]) for (let i = 0; i < n; i++) s.plate([A[i], B[i], B[(i + 1) % n], A[(i + 1) % n]], [A[i][0] + A[(i + 1) % n][0], 0, A[i][2] + A[(i + 1) % n][2]]);
          s.plate(L[2], DIR.y);
        });
      }, yaw);
    /** Sandsackwall auf dem Bogen r von a0 bis a1, n Lagen auf Lücke, jede oben etwas kürzer und zurückgesetzt. */
    const bags = (s, r, a0, a1, n, y = 0) => {
      const m = Math.round(((a1 - a0) * r) / 0.099);
      for (let j = 0; j < n; j++) for (let i = 0; i < m - j; i++) {
        const a = mix(a0, a1, (i + 0.5 + j / 2) / m) + (s.rnd() - 0.5) * 0.012,
          q = r - j * 0.005 + (s.rnd() - 0.5) * 0.007;
        sack(s, cos(a) * q, y + j * 0.037, sin(a) * q, a + (s.rnd() - 0.5) * 0.16);
      }
      return s;
    };
    /**
     * Wandfeld mit abgetreppter Scharte im Rahmen (x an der Wand entlang, y hoch, z nach außen): unten w0, oben w1 halb breit, h hoch;
     * Öffnung bei y, halb w breit und halb d hoch, in n Stufen nach innen enger.
     */
    const loophole = (s, w0, w1, h, y, w, d, n = 3) => {
      const t = 0.013;
      let A = [[-w0, 0, 0], [w0, 0, 0], [w1, h, 0], [-w1, h, 0]];
      for (let i = 0; i < n; i++) {
        const f = 1 - i / (n + 0.4),
          B = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [a * w * mix(0.35, 1, f), y + b * d * f, -i * t]),
          D = B.map(([a, b, c]) => [a, b, c - t]);
        for (let j = 0; j < 4; j++) {
          const k = (j + 1) % 4;
          s.c(i ? "beton2" : "beton").plate([A[j], A[k], B[k], B[j]], Z);
          s.c("beton2").plate([B[j], B[k], D[k], D[j]], sub([0, y, 0], mid([B[j], B[k]]).map((v, c) => (c == 2 ? 0 : v))));
        }
        A = D;
      }
      return s.c("pit").plate(A, Z);
    };
    /** Tarnnetz über der Fläche P(u, v): Lappen in vier Tönen auf Fäden, mit Löchern, am Rand ausgefranst. */
    const net = (s, P, m, n) => {
      s.c("rope");
      for (let j = 0; j <= n; j += hq(1, 2)) wire(s, steps(0, 1, m).map((u) => P(u, j / n)), 0.0018);
      for (let i = 0; i <= m; i += hq(1, 3)) wire(s, steps(0, 1, n).map((v) => P(i / m, v)), 0.0018);
      return s.soft(() => {
        for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) {
          if (s.rnd() < (i == 0 || i == m - 1 || j == n - 1 ? 0.3 : 0.1)) continue;
          const g = () => (s.rnd() - 0.35) * 0.55,
            Q = [[i - g(), j - g()], [i + 1 + g(), j - g()], [i + 1 + g(), j + 1 + g()], [i - g(), j + 1 + g()]].map(([a, b]) => P(max(0, min(1, a / m)), max(0, min(1.03, b / n))).map((v, c) => v + (c == 1 ? 0.004 + s.rnd() * 0.012 : 0)));
          s.c(RAG[(s.rnd() * 4) | 0]).plate(Q, DIR.y, 1);
        }
      });
    };

    // Stellung: Betonbunker im Erdwall, abgetreppte Scharten, Panzerkuppel mit Geschütz, Sandsäcke, Höcker, Tarnnetz
    M.u = (part) => {
      const T = Math.tan(PI / 8),
        /** Halbes Achteck mit gebrochenen Ecken: r bis zur Wand, c Fase. */
        okt = (r, c = 0.03) => [0, 1, 2, 3, 4].flatMap((i) => [-1, 1].map((e) => {
          const a = (i * PI) / 4,
            w = (r * T - c) * e;
          return [cos(a) * r - sin(a) * w, sin(a) * r + cos(a) * w];
        })).slice(1, 9),
        P = (r, a, y) => [cos(a) * r, y, sin(a) * r],
        [r0, r1, h] = [0.366, 0.338, 0.24],
        lean = Math.atan((r0 - r1) / h),
        /** Führt g im Rahmen der Wand i aus: x an ihr entlang, y hoch, z nach außen. */
        face = (s, i, g) => {
          s.push().move(...P(r0, (i * PI) / 4, 0)).turn("y", (i * PI) / 4 - PI / 2).turn("x", -lean);
          g(s);
          return s.pop();
        };
      part("hull", (s) => {
        // Erdwall, hinten und an den Seiten hoch angeschüttet
        const N = hq(28, 18),
          wall = (f) => Array.from({ length: N }, (_, i) => f((i / N) * TAU, i)),
          rim = wall((a, i) => 0.955 + 0.045 * sin(i * 2.4) * cos(i * 1.3)),
          up = (a) => 0.028 + 0.075 * max(0, -cos(a) * 0.5 + 0.35 * abs(sin(a))) * (abs(a - PI) < 0.42 ? 0.1 : 1),
          E = [wall((a, i) => P(0.462 * rim[i], a, 0)), wall((a, i) => P(0.418 * rim[i], a, up(a) * 0.8)), wall((a) => P(0.35, a, up(a) * 1.25))];
        s.soft(() => {
          for (let j = 0; j < 2; j++) for (let i = 0; i < N; i++) s.c(j ? "earth" : "mud").plate([E[j][i], E[j + 1][i], E[j + 1][(i + 1) % N], E[j][(i + 1) % N]], [E[j][i][0], 0.5, E[j][i][2]]);
        });
        // Wände, dazwischen die gebrochenen Ecken
        const w = (r) => r * T - 0.03;
        for (let i = 0; i < 8; i++) {
          const a = (i * PI) / 4,
            b = a + PI / 4,
            Q = (r, y, a, e) => [cos(a) * r - sin(a) * w(r) * e, y, sin(a) * r + cos(a) * w(r) * e];
          s.c("beton").plate([Q(r0, 0, a, 1), Q(r1, h, a, 1), Q(r1, h, b, -1), Q(r0, 0, b, -1)], [cos(a + PI / 8), 0, sin(a + PI / 8)]);
          face(s, i, () => {
            const H = hypot(h, r0 - r1);
            if (i == 0) {
              loophole(s, w(r0), w(r1), H, 0.158, 0.098, 0.03);
              s.c("lamp").plate([[-0.03, 0.155, -0.0375], [0.03, 0.155, -0.0375], [0.03, 0.164, -0.0375], [-0.03, 0.164, -0.0375]], Z);
            } else if (i == 1 || i == 7) {
              loophole(s, w(r0), w(r1), H, 0.146, 0.084, 0.044);
              // Maschinengewehr in der Kugelblende
              rev(s, 0, 0.146, -0.045, ["iron", [0, 0.03], [0.014, 0.028], [0.026, 0.016], "gun", [0.026, 0.0105], [0.075, 0.0105], [0.075, 0.0065], [0.115, 0.0065], [0.115, 0.009], [0.13, 0.009], "pit"], hq(9, 6), "z");
            } else s.c("beton").plate([[-w(r0), 0, 0], [w(r0), 0, 0], [w(r1), H, 0], [-w(r1), H, 0]], Z);
            // Schalungsfugen im Beton
            if (fein() && i != 4) for (const y of [0.075, 0.222]) s.c("beton2").plate([[-w(r0) * 0.98, y, 0.0009], [w(r0) * 0.98, y, 0.0009], [w(r0) * 0.98, y + 0.0028, 0.0009], [-w(r0) * 0.98, y + 0.0028, 0.0009]], Z);
            if (i == 2) {
              // Lüftungsgitter und Steigeisen
              slab(s.c("iron"), 0.055, 0.12, 0.003, 0.062, 0.062, 0.008);
              for (const y of [0.13, 0.144, 0.158]) s.c("pit").plate([[0.032, y, 0.0078], [0.078, y, 0.0078], [0.078, y + 0.007, 0.0078], [0.032, y + 0.007, 0.0078]], Z);
              s.c("rung");
              for (let y = 0.055; y < 0.23; y += 0.034) wire(s, [[-0.085, y, 0], [-0.085, y, 0.014], [-0.035, y, 0.014], [-0.035, y, 0]], 0.0026);
            }
            if (i == 4) {
              // Eingang: Portal, Stahltür mit Verriegelung, Lampe, Nummer
              slab(s.c("beton"), 0, 0, 0.02, 0.17, 0.205, 0.05, 0.96, 0.8);
              s.c("beton2").plate([[-0.056, 0, 0.0452], [0.056, 0, 0.0452], [0.056, 0.166, 0.0444], [-0.056, 0.166, 0.0444]], Z);
              slab(s.c("iron"), 0, 0.006, 0.047, 0.092, 0.15, 0.007);
              s.c("rung");
              for (const y of [0.04, 0.12]) slab(s, -0.006, y, 0.052, 0.078, 0.007, 0.004);
              rev(s, 0.022, 0.08, 0.05, ["rung", [0, 0.013], [0.005, 0.011]], hq(8, 6), "z");
              slab(s.c("gun"), 0, 0.176, 0.052, 0.022, 0.007, 0.022);
              rev(s, 0, 0.182, 0.055, ["lamp", [0, 0.009], [-0.012, 0.0085], [-0.014, 0.003]], 6, "y");
            }
          });
        }
        // Dach: dicke Platte mit Tropfkante und runder Schulter, weißer Rand, Feld in Spielerfarbe
        pile(s, ["beton2", [h, okt(0.33)], "beton", [h - 0.006, okt(0.398)], [h + 0.006, okt(0.404)], [h + 0.05, okt(0.404)], ...hq([[h + 0.066, okt(0.396)]], []), [h + 0.074, okt(0.378)], "white", [h + 0.075, okt(0.36)], [h + 0.075, okt(0.36)], 0.62, [h + 0.075, okt(0.344)], [h + 0.079, okt(0.341)]], { round: 1 });
        rev(s, 0, h + 0.077, 0, ["beton2", [0, 0.2], [0.006, 0.197], "iron", [0.006, 0.186], [0.011, 0.184]], hq(24, 16));
        const top = h + 0.079;
        if (fein()) for (let i = 0; i < 16; i++) rev(s, ...P(0.1755, (i / 16) * TAU, top + 0.009), ["rung", [0, 0.0052], [0.004, 0.004]], 5);
        // Fugen, Montageluke und Hebeösen auf dem Dach
        s.c(0.4);
        for (const a of [0.92, 2.2, -0.92]) s.at([0, 0, 0], () => s.dec(0.268, top + 0.0006, 0, 0.13, 0.004), a);
        slab(s.c(0.5), 0.225, top, 0.12, 0.075, 0.008, 0.075, 0.9, 0.9);
        s.c("rung");
        for (const z of [0.1, 0.14]) slab(s, 0.186, top, z, 0.012, 0.012, 0.014);
        for (const [x, z] of [[0.2, 0.225], [0.2, -0.225], [-0.27, 0.13]]) wire(s, [[x - 0.012, top, z], [x - 0.008, top + 0.018, z], [x + 0.008, top + 0.018, z], [x + 0.012, top, z]], 0.003);
        // Lüfter, Ofenrohr, Sehrohr, Funkmast
        vent(s, -0.24, top, -0.14, 0.03, 0.068, "mil");
        vent(s, -0.29, top, 0.035, 0.024, 0.05, "mil");
        rev(s, 0.075, top, 0.245, ["iron", [0, 0.019], [0.012, 0.019], [0.012, 0.0125], [0.07, 0.0125]], hq(8, 6));
        slab(s, 0.079, top + 0.066, 0.245, 0.034, 0.034, 0.03, 0.8, 0.9);
        s.c("glass").dec(0.0945, top + 0.084, 0.245, 0.022, 0.017, "x");
        pole(s.c("gun"), [-0.12, top, 0.27], [-0.12, top + 0.07, 0.27], 0.008, 0.006, 5);
        s.c("tar");
        wire(s, [[-0.12, top + 0.07, 0.27], [-0.128, top + 0.24, 0.274], [-0.15, top + 0.38, 0.282]], 0.0019);
        // Fahnenstange mit Abspannung
        pole(s.c("wood"), [-0.22, top, 0.2], [-0.22, 0.705, 0.2], 0.0085, 0.0065, 6);
        rev(s, -0.22, 0.703, 0.2, ["brass", [0, 0.006], [0.008, 0.0105], [0.018, 0.004]], 6);
        if (fein()) {
          s.c("rope");
          for (const [x, z] of [[-0.31, 0.12], [-0.17, 0.29]]) wire(s, [[-0.22, 0.52, 0.2], [x, top, z]], 0.0015);
        }
        // Sandsäcke: Wall vorn, zwischen den Scharten höher, Posten am Eingang, einzelne auf dem Dach
        bags(s, 0.456, -1.14, 1.14, 2);
        for (const a of [-0.4, 0.4]) bags(s, 0.448, a - 0.215, a + 0.215, 2, 0.074);
        for (const e of [-1, 1]) for (let j = 0; j < 3; j++) sack(s, -0.434, j * 0.037, e * 0.137, 0.1 * e, 0.09);
        for (const a of [0.33, 0.62, -0.36, -0.63]) sack(s, ...P(0.355, a, top - 0.006), a);
        // Höckersperre vor dem Wall
        for (const [a, r, k] of [[0.5, 0.56, 1], [0.76, 0.578, 0.86], [-0.5, 0.56, 0.9], [-0.77, 0.575, 1]]) s.at(P(r, a, 0), () => slab(s.c("beton"), 0, 0, 0, 0.09 * k, 0.1 * k, 0.09 * k, 0.42, 0.42), a * 0.7);
        // Stacheldraht vor der Stirn: Rolle zwischen den Höckern
        if (fein()) {
          s.c("rung");
          wire(s, steps(0, 1, 64).map((t) => {
            const a = mix(-0.4, 0.4, t),
              b = t * TAU * 9;
            return P(0.525 + 0.026 * cos(b), a, 0.028 + 0.026 * sin(b));
          }), 0.0013);
          for (const a of [-0.38, 0, 0.38]) wire(s, [P(0.527, a, 0), P(0.527, a, 0.075)], 0.0028);
        }
        // Munition am Eingang
        s.push().move(-0.375, 0, 0.27).turn("y", 0.5);
        s.c("olive").lid(0, 0, 0, 0.12, 0.062, 0.08, 0.006).lid(0.008, 0.062, 0.004, 0.1, 0.05, 0.066, 0.006);
        s.c("rope");
        for (const x of [-0.03, 0.03]) wire(s, [[x, 0.03, 0.041], [x + 0.004, 0.022, 0.048], [x + 0.012, 0.03, 0.041]], 0.0022);
        s.c("white").dec(0, 0.045, 0.0406, 0.05, 0.009, "z").pop();
        for (const [x, z] of [[-0.285, 0.39], [-0.25, 0.41], [-0.262, 0.373]]) rev(s, x, 0, z, ["brass", [0, 0.0155], [0.052, 0.0155], "olive", [0.053, 0.014], [0.07, 0.014], ...hq([[0.086, 0.009]], []), [0.098, 0]], hq(8, 6));
        // Tarnnetz links vom Dach auf Stangen
        const G = (u, v) => {
          const a = mix(-1.32, -2.72, u),
            y = spl([[0, 0.326], [0.22, 0.325], [0.45, 0.29], [1, 0.035]])(v),
            r = spl([[0, 0.3], [0.22, 0.4], [0.45, 0.45], [1, 0.482]])(v),
            q = v > 0.3 ? 0.022 * abs(sin(u * PI * 2)) * (1 - v) : 0;
          return P(r - q * 0.4, a, y - q);
        };
        net(s, G, hq(15, 8), hq(8, 4));
        s.c("wood");
        for (const u of [0.02, 0.5, 0.98]) pole(s, G(u, 0.45).map((v, i) => (i == 1 ? 0 : v)), G(u, 0.44), 0.006, 0.005, 5);
      });
      const t = part("turret", { at: [0, 0.327, 0], mv: "aim" }, (s) => {
        // Gegossene Kuppel auf dem Drehkranz
        rev(s, 0, 0, 0, ["iron", [0, 0.166], [0.012, 0.166], [0.018, 0.158], 0.95, [0.018, 0.149], ...hq([[0.04, 0.147]], []), [0.062, 0.137], [0.088, 0.112], [0.106, 0.075], [0.114, 0.036], [0.1155, 0]], hq(26, 16));
        // Sehschlitze im Wulst
        for (const a of [1.15, 2.1, PI, -2.1, -1.15]) s.at(P(0.136, a, 0.05), () => {
          slab(s.c(0.7), 0, -0.012, 0, 0.022, 0.026, 0.05, 0.7, 0.86);
          s.c("glass").dec(0.0102, -0.001, 0, 0.032, 0.008, "x");
        }, a);
        // Blende: gerundeter Kasten mit Schrauben, seitlich Lampe und Optik
        pile(s, [0.8, [0.012, [[0.176, 0.03], [0.166, 0.066], [0.08, 0.076]]], [0.075, [[0.172, 0.03], [0.162, 0.064], [0.08, 0.072]]], [0.094, [[0.146, 0.026], [0.136, 0.05], [0.07, 0.056]]]], { round: 1 });
        s.c("pit").dec(0.1772, 0.047, 0, 0.056, 0.056, "x");
        if (fein()) s.mir(() => {
          for (const y of [0.024, 0.066]) rev(s, 0.17, y, 0.05, ["rung", [0, 0.005], [0.006, 0.004]], 5, "x");
        });
        rev(s, 0.135, 0.098, 0.052, ["iron", [-0.02, 0.008], [0.004, 0.0145], [0.012, 0.0145], "lamp", [0.012, 0.012]], hq(9, 6), "x");
        // Luke mit Deckel, Bügel
        s.push().turn("y", 2.5).move(0.066, 0.1, 0).turn("z", -0.42);
        rev(s, 0, 0, 0, [0.5, [-0.012, 0.047], [0.012, 0.045], [0.017, 0.037]], hq(12, 8));
        wire(s.c("dull"), [[-0.012, 0.016, 0.012], [-0.012, 0.028, 0.012], [0.012, 0.028, 0.012], [0.012, 0.016, 0.012]], 0.003).pop();
        s.c("rung");
        for (const a of [0.75, -0.75, 2.6, -2.6]) wire(s, [P(0.118, a - 0.1, 0.084), P(0.124, a - 0.08, 0.1), P(0.124, a + 0.08, 0.1), P(0.118, a + 0.1, 0.084)], 0.0026);
      });
      const g = part("gun", { at: [0.15, 0.047, 0], par: t, mv: "recoil" }, (s) => {
        rev(s, 0, 0, 0, ["mil", [-0.01, 0.042], [0.03, 0.041], [0.05, 0.034], "iron", [0.052, 0.028], [0.13, 0.026], [0.132, 0.0205], [0.262, 0.0185], [0.264, 0.029], [0.286, 0.029], [0.287, 0.021], [0.296, 0.021], [0.297, 0.029], [0.32, 0.029], "pit", [0.32, 0.016], [0.28, 0.014]], hq(14, 9), "x");
        for (const e of [-1, 1]) s.c("pit").dec(0.291, 0, e * 0.0212, 0.007, 0.02, "z");
      });
      ensign(part, -0.222, 0.695, 0.2, 0.17, 0.1);
      return { muz: [[g, 0.32, 0, 0], ...[-1, 1].map((e) => [0, ...P(0.448, (e * PI) / 4, 0.152)])] };
    };

    // Ausgelegte mobile Brücke: Kastenträger aus Rautenfeldern, Bohlenbahn auf vier Pontons, y = 0 ist die Wasserlinie, die Fahrbahn liegt bei 0.15
    M.B2 = (part) => {
      part("hull", (s) => {
        const P = (l, w) => plan(l, -l, w, w * 1.7, w * 1.7, 3),
          X = 0.87,
          n = 6,
          joint = steps(-X, X, n);
        for (const x of [-0.66, -0.22, 0.22, 0.66]) {
          // Ponton: flacher Boden, hochgezogene Enden, Scheuerwulst
          s.at([x, 0, 0], () => {
            pile(s, ["anti", [-0.085, P(0.42, 0.07)], [-0.035, P(0.52, 0.09)], [0.004, P(0.57, 0.097)], "tar", [0.016, P(0.58, 0.099)], 0.55, [0.016, P(0.58, 0.099)], [0.062, P(0.604, 0.103)], "rub", [0.062, P(0.612, 0.111)], [0.074, P(0.612, 0.111)], 0.7, [0.075, P(0.602, 0.101)], [0.09, P(0.592, 0.092)]], { round: 1 });
          }, PI / 2);
          for (const e of [-1, 1]) s.at([x, 0, 0], () => {
            s.c("white").dec(0.532, 0.0912, 0, 0.016, 0.15);
            bitts(s, 0.567, 0.09, 0, 0.0075, PI / 2);
            // Luke, Tauwerk, Halteleine ins Wasser
            slab(s.c("rung"), 0.507, 0.09, 0.052, 0.034, 0.006, 0.05);
            if (fein()) {
              for (const r of [0.011, 0.017, 0.023]) rev(s, 0.508, 0.09, -0.05, ["rope", [0, r + 0.003], [0.005, r], [0, r - 0.003]], 9, "y", { open: 1 });
              wire(s.c("rope"), [[0.567, 0.104, 0.012], [0.602, 0.092, 0.02], [0.64, 0.02, 0.034], [0.66, -0.06, 0.045]], 0.0026);
            }
          }, (e * PI) / 2);
        }
        // Querträger ragen über die Hauptträger hinaus, Streben halten die Wände
        for (const x of joint) {
          const q = max(-0.845, min(0.845, x));
          s.c("rung").box(q, 0.092, 0, 0.026, 0.02, 1.1);
          s.mir(() => wire(s.c("rung"), [[q, 0.108, 0.538], [q, 0.212, 0.492]], 0.0052));
        }
        s.mir((_, e) => {
          const z = 0.477,
            [y0, y1] = [0.112, 0.222],
            ym = (y0 + y1) / 2,
            m = n * 2,
            l = (2 * X) / m;
          s.c(0.86).box(0, y1, z, 2 * X, 0.02, 0.038, { bev: 0.004 }).c(0.5).box(0, y0 - 0.02, z, 2 * X, 0.024, 0.038, { bev: 0.004 });
          // Rautenfelder: das Kennzeichen des Kastenträgers
          s.c("rung");
          for (let i = 0; i < m; i++) {
            const a = -X + i * l,
              b = a + l,
              c = (a + b) / 2;
            fein() ? wire(s, [[a, ym, z], [c, y1, z], [b, ym, z], [c, y0, z], [a, ym, z]], 0.0052) : wire(s, i % 2 ? [[a, y0, z], [b, y1, z]] : [[a, y1, z], [b, y0, z]], 0.0062);
          }
          for (let i = 0; i <= m; i++) {
            const x = -X + i * l;
            i % 2 ? wire(s.c("rung"), [[x, y0, z], [x, y1, z]], 0.0045) : slab(s.c(0.66), max(-X + 0.012, min(X - 0.012, x)), y0, z, 0.024, y1 - y0, 0.024);
            // Bolzen an den Stößen
            if (fein() && !(i % 2)) for (const y of [y0 - 0.008, y1 + 0.01]) rev(s, max(-X + 0.012, min(X - 0.012, x)), y, z + 0.018, ["steel", [0, 0.0085], [0.007, 0.0075]], 6, "z");
          }
          // Lampen auf dem Obergurt, Laternen an den Enden
          for (const x of [joint[2], joint[4]]) rev(s, x, y1 + 0.02, z, ["gun", [0, 0.011], [0.008, 0.011], "lamp", [0.008, 0.008], [0.022, 0.008], "gun", [0.022, 0.012], [0.028, 0.003]], hq(7, 5));
          for (const x of [-0.85, 0.85]) {
            slab(s.c("gun"), x, y1 + 0.02, z, 0.02, 0.075, 0.02, 0.8, 0.8);
            rev(s, x, y1 + 0.094, z, ["gun", [0, 0.02], [0.007, 0.02], "lamp", [0.007, 0.0135], [0.034, 0.015], "gun", [0.034, 0.023], [0.05, 0.009], [0.06, 0.004]], hq(8, 6));
          }
          // Rettungsring, Traglastschild
          s.push().move(joint[3], ym, z + 0.02);
          buoy(s, 0.034).pop();
          for (const x of [-0.79, 0.79]) {
            s.push().move(x, ym + 0.012, z + 0.017);
            rev(s, 0, 0, 0, ["pit", [0, 0.041], [0.004, 0.041], "haz", [0.004, 0.036]], hq(14, 9), "z");
            mark(s, "60", 0, 0, 0.036, e, "pit", 0.0048).pop();
          }
        });
        // Bohlen in wechselnden Tönen, Schrammborde, Fahrbleche
        const m = 27,
          w = 1.64 / m;
        for (let i = 0; i < m; i++) {
          const d = s.rnd() * 0.012;
          slab(s.c(BEAM[(s.rnd() * 5) | 0]), -0.82 + (i + 0.5) * w, 0.126, (s.rnd() - 0.5) * 0.008, w - 0.005, 0.0215 + s.rnd() * 0.0025, 0.89 - d);
        }
        s.mir(() => {
          for (let i = 0; i < 4; i++) slab(s.c(BEAM[i]), -0.612 + i * 0.408, 0.148, 0.424, 0.4, 0.02, 0.026, 1, 0.8);
          for (let i = 0; i < 8; i++) {
            slab(s.c("deck2"), -0.714 + i * 0.204, 0.1475, 0.222, 0.198, 0.0035, 0.088);
            if (fein()) for (const e of [-1, 1]) for (let j = 0; j < 7; j++) s.c("rung").plate([[-0.006, -0.014], [0.002, -0.014], [0.012, 0.014], [0.004, 0.014]].map(([a, b]) => [-0.794 + i * 0.204 + j * 0.0265 + a * e, 0.1516, 0.222 + e * 0.021 + b]), DIR.y);
          }
        });
        // Auffahrten: schräge Bleche mit Warnstreifen
        for (const e of [-1, 1]) s.at([0, 0, 0], () => {
          const F = (x) => 0.151 - (x - 0.82) * 0.3;
          s.c("haz").plate([[0.82, F(0.82), 0.45], [0.82, F(0.82), -0.45], [0.89, F(0.89), -0.45], [0.89, F(0.89), 0.45]], DIR.y);
          s.plate([[0.89, F(0.89), 0.45], [0.89, F(0.89), -0.45], [0.89, 0.1, -0.45], [0.89, 0.1, 0.45]], DIR.x);
          s.mir(() => s.plate([[0.82, F(0.82), 0.45], [0.89, F(0.89), 0.45], [0.89, 0.1, 0.45], [0.82, 0.1, 0.45]], Z));
          s.c("pit");
          for (let i = 0; i < 8; i++) {
            const z = -0.4 + i * 0.1105;
            s.plate([[0.8215, z - 0.03], [0.8215, z + 0.025], [0.8885, z + 0.055], [0.8885, z]].map(([x, q]) => [x, F(x) + 0.001, q]), DIR.y);
          }
        }, e > 0 ? 0 : PI);
      });
    };

    // ---------- Leviathan ----------
    Object.assign(C, {
      hide: ["#27403c", "metal"], // Haut: Rücken, Flanke, Bauch; der Metallglanz lässt sie nass wirken, "wet" ist im Tageslicht zu blass
      hide2: ["#3d5f55", "metal"],
      belly2: ["#a39f84"],
      bone: ["#c9c0a4"], // Stacheln, Hörner, Zähne
      bone2: ["#5d5f50"],
      fin: ["#4a3a26"], // Häute zwischen den Stacheln, innen dunkel, am Rand hell
      fin2: ["#8f7136"],
      scar: ["#a88f80"],
      maw: ["#4c1a1d"],
      gum: ["#7a342f"],
      iris: ["#ff9a1c", "glow"],
      glim: ["#3fe6cf", "glow"],
    });
    const [DARK, SIDE, PALE] = [["#22393a", "#29443f", "#1d3233", "#2f4c42"], ["#3b5d54", "#44695b", "#34544f", "#4d7360"], ["#a8a488", "#9a977d", "#b0ab90"]].map((l) => l.map((k) => ((C[k + "w"] = [k, "metal"]), k + "w")));
    /** Weiche Kurve durch die Punkte P (gleich viele Werte je Punkt): f(u) mit u von 0 bis 1. */
    const glide = (P) => (u) => {
      const n = P.length - 1,
        i = max(0, min(n - 1, Math.floor(u * n))),
        t = u * n - i,
        p = (j) => P[max(0, min(n, j))];
      return P[0].map((_, c) => {
        const [a, b, d, e] = [p(i - 1)[c], p(i)[c], p(i + 1)[c], p(i + 2)[c]];
        return b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)));
      });
    };
    /** Horn, Faden, Wulst: runder Strang durch [[x, y, z, Radius], …], n Stücke, m Ecken; ab dem Anteil t2 in der Farbe k2. */
    const horn = (s, P, k, n, m, t2 = 2, k2) => {
      const f = glide(P);
      return s.soft(() => s.limb([k, ...steps(0, 1, n).flatMap((t, i) => [...(k2 && t >= t2 && t - 1 / n < t2 ? [k2] : []), f(t).map((v, c) => (c == 3 ? max(0.001, v) : v))])], m));
    };
    /**
     * Schlangenleib in der Ebene z = 0 durch die Punkte [x, y, halbe Breite, halbe Höhe], vorn nach hinten: f(u, a, k) ist der Punkt
     * der Haut beim Anteil u der Länge und dem Winkel a (0 rechts, PI/2 Rücken), um k abgehoben.
     */
    const leib = (P) => {
      const at = glide(P);
      return (u, a, k = 0) => {
        const [x, y, w, h] = at(u),
          [p, q] = [at(u - 0.01), at(u + 0.01)],
          l = hypot(q[0] - p[0], q[1] - p[1]) || 1,
          r = sin(a) * ((sin(a) < 0 ? 0.88 : 1) * h + k);
        return [x + ((q[1] - p[1]) / l) * r, y - ((q[0] - p[0]) / l) * r, cos(a) * (w + k)];
      };
    };
    const outward = (f, u, a) => sub(f(u, a, 0.02), f(u, a));
    /** Glatte Haut von u0 bis u1, liegt unter Schuppen und Bauchschilden. */
    const hide = (s, f, n, m, u0 = 0, u1 = 1) =>
      s.soft(() => {
        for (let i = 0; i < n; i++)
          for (let j = 0; j < m; j++) {
            const [u, v] = [mix(u0, u1, i / n), mix(u0, u1, (i + 1) / n)],
              [a, b] = [(j / m) * TAU, ((j + 1) / m) * TAU],
              h = sin((a + b) / 2);
            s.c(h > 0.35 ? "hide" : h > -0.45 ? "hide2" : "belly2").plate([f(u, a, -0.004), f(v, a, -0.004), f(v, b, -0.004), f(u, b, -0.004)], outward(f, (u + v) / 2, (a + b) / 2));
          }
      });
    /**
     * Schuppen auf der Fläche f: n Reihen von u0 bis u1, m nebeneinander zwischen den Winkeln a0 und a1, auf Lücke, hinten um h
     * abgehoben, mit Kiel. Unterhalb von high größer und flach.
     */
    const scales = (s, f, u0, u1, n, m, h = 0.008, a0 = -0.42, a1 = PI + 0.42, col) => {
      if (!fein()) [n, m] = [Math.ceil(n * 0.6), Math.ceil(m * 0.62)];
      const du = (u1 - u0) / n,
        da = (a1 - a0) / m;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < m + (i & 1); j++) {
          const u = u0 + i * du,
            a = a0 + (j + (i & 1 ? 0 : 0.5)) * da,
            q = max(0.25, 0.35 + 0.65 * sin(a)) * h,
            K = col || (sin(a) > 0.45 + 0.3 * (s.rnd() - 0.5) ? DARK : SIDE),
            [A, B, D] = [f(u, a - da * 0.5, -0.002), f(u, a + da * 0.5, -0.002), f(u + du * 1.6, a, q * 1.25)];
          s.c(K[(s.rnd() * K.length) | 0]);
          if (fein()) {
            const M = f(u, a, q * 0.55);
            s.plate([M, B, f(u + du * 1.05, a + da * 0.46, q), D], outward(f, u, a + 0.2)).plate([A, M, D, f(u + du * 1.05, a - da * 0.46, q)], outward(f, u, a - 0.2));
          } else s.plate([A, B, D], outward(f, u, a));
        }
      return s;
    };
    /** Bauchschilde: breite Querplatten von u0 bis u1, hinten abgehoben. */
    const scutes = (s, f, u0, u1, n, h = 0.007) => {
      if (!fein()) n = Math.ceil(n * 0.6);
      const A = steps(-PI + 0.5, -0.5, hq(4, 3)),
        du = (u1 - u0) / n;
      for (let i = 0; i < n; i++) {
        const u = u0 + i * du;
        s.c(PALE[i % 3]);
        for (let j = 1; j < A.length; j++) s.plate([f(u, A[j - 1], 0.002), f(u, A[j], 0.002), f(u + du * 1.08, A[j], h), f(u + du * 1.08, A[j - 1], h)], outward(f, u, (A[j] + A[j - 1]) / 2));
      }
      return s;
    };
    /** Dorn: Fuß p, Richtung d mal Länge, r stark am Fuß, vier Kanten. */
    const thorn = (s, p, d, r, n = hq(4, 3)) => {
      const t = unitv(d),
        e = unitv(cross(t, abs(t[1]) > 0.9 ? DIR.x : DIR.y)),
        g = cross(t, e),
        B = Array.from({ length: n }, (_, i) => p.map((v, j) => v + (e[j] * cos((i / n) * TAU) + g[j] * sin((i / n) * TAU)) * r)),
        T = p.map((v, j) => v + d[j]);
      B.forEach((b, i) => s.tri(b, B[(i + 1) % n], T, sub(mid([b, B[(i + 1) % n]]), p)));
      return s;
    };
    /** Flossenhaut zwischen den Strahlen [[Fuß, Spitze], …]: am Rand gebuchtet, hinten und vorn sichtbar; die Strahlen stehen über. */
    const web = (s, L, { k = "fin", rim = "fin2", dip = 0.2, r = 0.008, out = 0.1 } = {}) => {
      const P = ([a, b], t) => a.map((v, j) => mix(v, b[j], t));
      for (let i = 1; i < L.length; i++) {
        const [A, B] = [L[i - 1], L[i]],
          m = (t) => P(A, t).map((v, j) => (v + P(B, t)[j]) / 2),
          o = cross(sub(A[1], A[0]), sub(B[0], A[0]));
        for (const [a, b, c, d, v] of [[0, 0.68, 0, 0.66, k], [0.68, 0.97, 0.66, 1 - dip, rim]]) s.c(v).plate([P(A, a), P(A, b), m(d), m(c)], o, 1).plate([m(c), m(d), P(B, b), P(B, a)], o, 1);
      }
      s.c("bone");
      for (const [a, b] of L) thorn(s, a, sub(b, a).map((v) => v * (1 + out)), r, 3);
      return s;
    };
    /** Rückensegel auf dem Leib f von u0 bis u1: n Felder, H(t) hoch, nach hinten geneigt. */
    const sail = (s, f, u0, u1, n, H, lean = 0.6) =>
      web(s, steps(0, 1, n).map((t) => {
        const u = mix(u0, u1, t),
          p = f(u, PI / 2, -0.012),
          o = unitv(outward(f, u, PI / 2)),
          b = unitv(sub(f(u + 0.02, PI / 2), p));
        return [p, p.map((v, j) => v + (o[j] + b[j] * lean) * H(t))];
      }));
    /** Seepocken als kleine Krater bei [[u, a, r], …]. */
    const barnacle = (s, f, L) => {
      for (const [u, a, r] of fein() ? L : L.slice(0, Math.ceil(L.length / 3))) {
        const p = f(u, a, -0.003),
          d = unitv(outward(f, u, a)),
          e = unitv(cross(d, Z)),
          g = cross(d, e),
          R = (q, h) => ring("y", 0, 0, 0, q, 0, 5).map(([x, , y]) => p.map((v, j) => v + e[j] * x + g[j] * y + d[j] * h)),
          [A, B] = [R(r, 0), R(r * 0.5, r * 0.9)];
        for (let i = 0; i < 5; i++) s.c("#b5ad97").plate([A[i], A[(i + 1) % 5], B[(i + 1) % 5], B[i]], sub(mid([A[i], A[(i + 1) % 5]]), p).map((v, j) => v + d[j] * r * 0.4));
        s.c("pit").plate(R(r * 0.5, r * 0.8), d);
      }
      return s;
    };
    /** Leuchtorgane entlang der Flanken beim Winkel a: ovale Linsen, große und kleine im Wechsel. */
    const lights = (s, f, u0, u1, n, r, a = 0.02) => {
      for (let i = 0; i < n; i++) for (const b of [a, PI - a]) {
        const u = mix(u0, u1, i / max(1, n - 1)),
          q = r * (i & 1 ? 0.55 : 1) * (0.75 + 0.4 * sin((i / n) * PI)),
          o = outward(f, u, b),
          e = unitv(sub(f(u + 0.01, b), f(u - 0.01, b))),
          v = unitv(cross(o, e)),
          p = f(u, b + (i & 1 ? 0.12 : 0) * (b < 1 ? 1 : -1), 0.012);
        s.c("glim").plate(ring("y", 0, 0, 0, q, 0, hq(6, 4)).map(([x, , z]) => p.map((c, j) => c + e[j] * x * 1.25 + v[j] * z * 0.62)), o);
      }
      return s;
    };
    /** Narbe: helle, ausgefranste Bahn über die Haut durch [[u, a], …]. */
    const gash = (s, f, L, w) => {
      const P = L.map(([u, a], i) => {
        const e = i == 0 || i == L.length - 1 ? 0.12 : 1,
          p = f(u, a, 0.012),
          d = unitv(cross(sub(f(...(L[i + 1] || L[i]), 0.012), f(...(L[i - 1] || L[i]), 0.012)), outward(f, u, a)));
        return [-1, 1].map((q) => p.map((v, j) => v + d[j] * q * w * e));
      });
      s.c("scar");
      for (let i = 1; i < P.length; i++) s.plate([P[i - 1][0], P[i][0], P[i][1], P[i - 1][1]], outward(f, L[i][0], L[i][1]));
      return s;
    };
    /** Harpune in der Haut, mit gerissener Leine. */
    const spear = (s, f, u, a, d, l = 0.14) => {
      const p = f(u, a),
        t = unitv(d),
        q = p.map((v, j) => v + t[j] * l * 0.45),
        e = p.map((v, j) => v + t[j] * l);
      wire(s.c("rail"), [p, q], 0.0035);
      wire(s.c("wood"), [q, e], 0.005);
      return wire(s.c("rope"), [q, [q[0] - 0.02, q[1] - 0.035, q[2] * 1.12], [q[0] - 0.05, q[1] - 0.09, q[2] * 1.16]], 0.0022);
    };

    // Seeschlange aus der Tiefe: Drachenkopf mit Kragen, zwei Bögen mit Rückensegel, gehobene Schwanzflosse. Teile treffen sich nur unter Wasser
    M.k = (part) => {
      const neck = leib([[0.1, 0.0, 0.1, 0.09], [-0.02, 0.02, 0.135, 0.12], [-0.14, 0.02, 0.15, 0.14], [-0.255, -0.035, 0.158, 0.15], [-0.34, -0.15, 0.162, 0.155], [-0.37, -0.3, 0.16, 0.152], [-0.36, -0.46, 0.15, 0.145], [-0.33, -0.62, 0.13, 0.125]]);
      // Schädel: Kieferlinie bei y, darüber die Kuppel
      const K = cell({
          y: [[0.5, -0.004], [0.4, 0.016], [0.15, 0.03], [-0.16, 0.0]],
          up: [[0.502, 0.008], [0.48, 0.05], [0.43, 0.072], [0.34, 0.078], [0.24, 0.1], [0.12, 0.142], [0.0, 0.148], [-0.16, 0.115]],
          lo: [[0.5, 0.006], [0.4, 0.014], [-0.16, 0.05]],
          w: [[0.502, 0.012], [0.485, 0.048], [0.44, 0.075], [0.34, 0.088], [0.24, 0.115], [0.12, 0.165], [0.0, 0.18], [-0.16, 0.14]],
          e: [[0.5, 0.9], [0.3, 0.82], [0.1, 0.78], [-0.16, 0.95]],
          el: 0.7,
        }),
        J = cell({
          y: 0,
          up: 0.01,
          lo: [[0.475, 0.006], [0.45, 0.03], [0.36, 0.042], [0.2, 0.06], [0.02, 0.085], [-0.1, 0.09]],
          w: [[0.475, 0.012], [0.455, 0.045], [0.4, 0.066], [0.3, 0.082], [0.15, 0.13], [0.02, 0.158], [-0.1, 0.135]],
          e: 0.6,
          el: 0.9,
        }),
        gape = -0.36;
      const n = part("neck", { at: [0.53, 0.345, 0], mv: "wave", ph: 0 }, (s) => {
        hide(s, neck, hq(11, 7), hq(14, 9), 0.1, 0.95);
        scales(s, neck, 0.13, 0.86, 17, 11, 0.012);
        scutes(s, neck, 0.2, 0.86, 12);
        sail(s, neck, 0.2, 0.84, hq(8, 5), (t) => 0.05 + 0.1 * sin(PI * (0.2 + 0.75 * t)));
        lights(s, neck, 0.36, 0.7, hq(6, 3), 0.014, 0.1);
        // Kiemen: Lappen mit glühendem Spalt
        for (let i = 0; i < 3; i++) for (const b of [0, 1]) {
          const u = 0.185 + i * 0.045,
            A = (q) => (b ? PI - q : q);
          s.c("gum").plate([neck(u, A(-0.35), 0.013), neck(u, A(0.42), 0.013), neck(u + 0.018, A(0.36), 0.013), neck(u + 0.018, A(-0.3), 0.013)], outward(neck, u, A(0)));
        }
        gash(s, neck, [[0.4, 0.75], [0.46, 0.95], [0.53, 1.0], [0.6, 1.2]], 0.008);
        barnacle(s, neck, [[0.44, 2.2, 0.018], [0.47, 2.42, 0.013], [0.41, 2.45, 0.011], [0.6, 0.7, 0.016], [0.63, 0.9, 0.011]]);
        // Unterkiefer, Zunge, Schlund
        s.push().move(-0.04, -0.012, 0).turn("z", gape);
        skin(s, J, hq([0.474, 0.455, 0.42, 0.36, 0.28, 0.2, 0.11, 0.02, -0.08], [0.474, 0.44, 0.32, 0.16, -0.08]), hq(14, 10), (x, a) => (sin(a) > 0.02 ? "maw" : sin(a) > -0.5 ? "hide2" : "belly2"));
        scales(s, (u, a, k) => J.at(mix(0.0, 0.42, 1 - u), a, k), 0, 1, 8, 2, 0.006, -0.62, -0.05, SIDE);
        scales(s, (u, a, k) => J.at(mix(0.0, 0.42, 1 - u), a, k), 0, 1, 8, 2, 0.006, PI + 0.05, PI + 0.62, SIDE);
        s.soft(() => s.limb(["gum", [0.0, 0.02, 0, 0.05], [0.14, 0.036, 0, 0.044], [0.27, 0.042, 0, 0.032], [0.36, 0.062, 0, 0.018], [0.405, 0.085, 0, 0.003]], hq(7, 5)));
        s.mir(() => {
          s.c("bone2");
          strap(s, J, [0.46, 0.4, 0.3, 0.2, 0.1, 0.0].map((x) => [x, -0.03]), 0.013, 0.005);
          s.c("bone");
          // Fänge: vorn lang, nach hinten kürzer, leicht nach hinten gebogen
          for (const [x, h, r] of [[0.445, 0.075, 0.013], [0.39, 0.05, 0.01], [0.335, 0.082, 0.014], [0.27, 0.045, 0.01], [0.21, 0.058, 0.012], [0.15, 0.036, 0.009], [0.095, 0.03, 0.008]]) {
            const p = J.at(x, 0.12);
            thorn(s, [p[0], 0.002, p[2] * 0.95], [-h * 0.22, h, h * 0.18], r);
          }
          // Kinnstacheln
          for (const [x, h] of [[0.3, 0.05], [0.2, 0.06], [0.09, 0.05]]) thorn(s, J.at(x, -1.0, -0.004), [-h * 0.9, -h * 0.7, h * 0.5], 0.011);
        });
        s.pop();
        rev(s, 0.045, 0.0, 0, ["maw", [0.03, 0.105], [-0.03, 0.06], "glim", [-0.05, 0.035]], hq(10, 7), "x");
      });
      part("skull", { par: n, at: [-0.04, 0.0, 0], mv: "jaw" }, (s) => {
        s.push().move(0.04, 0, 0);
        skin(s, K, hq([0.501, 0.485, 0.45, 0.4, 0.33, 0.25, 0.18, 0.11, 0.04, -0.04, -0.11, -0.16], [0.501, 0.47, 0.4, 0.28, 0.16, 0.04, -0.08, -0.16]), hq(16, 10), (x, a) => (sin(a) < 0 ? "maw" : sin(a) > 0.6 ? "hide" : "hide2"));
        const top = (u, a, k) => K.at(mix(0.465, -0.15, u), a, k);
        scales(s, top, 0, 0.95, 13, 8, 0.011, 0.26, PI - 0.26);
        // Kiefergelenk, Nasenlöcher, Lefzen
        s.mir((_, e) => {
          s.c("bone2");
          strap(s, K, [0.485, 0.44, 0.36, 0.27, 0.18, 0.09, 0.0].map((x) => [x, 0.05]), 0.013, 0.006);
          s.c("pit").plate(ring("y", 0, 0, 0, 0.011, 0, 6).map(([x, , z]) => K.at(0.452 + x * 1.5, 0.95 + z * 9, 0.004)), [0.3, 1, 0.6]);
          // Auge tief unter dem Brauenwulst, Schlitzpupille nach vorn, darunter ein Knochenrand
          const o = K.at(0.15, 0.4, -0.012);
          s.c("pit").plate(ring("y", 0, 0, 0, 1, 0, 8).map(([x, , z]) => K.at(0.15 + x * 0.055, 0.42 + z * 0.24, 0.005)), outward((u, a, k) => K.at(0.15, a, k), 0, 0.42));
          s.push().move(...o).turn("y", -0.55).turn("x", -0.12);
          rev(s, 0, 0, 0, ["iris", [-0.008, 0.0268], [0.004, 0.0277], [0.016, 0.023], [0.0245, 0.0135], [0.028, 0]], hq(12, 7), "z");
          s.c("pit").plate([[-0.005, 0, 0.0288], [-0.002, -0.02, 0.022], [0.002, -0.02, 0.022], [0.005, 0, 0.0288], [0.002, 0.02, 0.022], [-0.002, 0.02, 0.022]], Z).pop();
          horn(s, [[0.27, 0.075, 0.1, 0.004], [0.215, 0.096, 0.126, 0.018], [0.15, 0.118, 0.153, 0.026], [0.06, 0.15, 0.15, 0.027], [-0.02, 0.185, 0.145, 0.018], [-0.075, 0.215, 0.155, 0.001]], "bone2", hq(8, 5), hq(7, 5));
          horn(s, [[0.205, 0.05, 0.127, 0.004], [0.155, 0.047, 0.158, 0.01], [0.095, 0.06, 0.177, 0.004]], "bone2", hq(4, 2), hq(5, 4));
          // Hörner: ein großes Paar nach hinten geschwungen, zwei kleine dahinter
          horn(s, [[-0.05, 0.11, 0.085, 0.042], [-0.14, 0.175, 0.118, 0.032], [-0.25, 0.215, 0.16, 0.022], [-0.36, 0.215, 0.19, 0.012], [-0.44, 0.18, 0.2, 0.001]], "bone2", hq(8, 4), hq(8, 5), 0.2, "bone");
          horn(s, [[-0.09, 0.05, 0.13, 0.026], [-0.18, 0.06, 0.19, 0.018], [-0.28, 0.04, 0.235, 0.001]], "bone2", hq(4, 2), hq(6, 4), 0.3, "bone");
          thorn(s.c("bone"), [0.445, 0.05, 0.02], [0.0, 0.055, 0.012], 0.013);
          thorn(s, [0.36, 0.08, 0.028], [-0.02, 0.04, 0.01], 0.011);
          // Kragen: Strahlen mit Haut, weit gespreizt
          web(s, [[[-0.13, 0.1, 0.09], [-0.25, 0.24, 0.24]], [[-0.135, 0.06, 0.125], [-0.3, 0.13, 0.345]], [[-0.135, 0.01, 0.14], [-0.3, 0.0, 0.39]], [[-0.13, -0.04, 0.135], [-0.27, -0.12, 0.35]], [[-0.12, -0.08, 0.11], [-0.2, -0.2, 0.25]]], { dip: 0.24, r: 0.011 });
          s.c("bone");
          for (const [x, h, r] of [[0.475, 0.06, 0.012], [0.42, 0.105, 0.017], [0.36, 0.055, 0.012], [0.3, 0.072, 0.013], [0.235, 0.05, 0.012], [0.175, 0.06, 0.012], [0.115, 0.04, 0.01]]) {
            const p = K.at(x, 0.02);
            thorn(s, [p[0], p[1] - 0.004, p[2] * 0.93], [-h * 0.18, -h, h * 0.12], r);
          }
          // Bartfäden mit Leuchtspitze
          horn(s, [[0.44, 0.0, 0.066, 0.01], [0.488, 0.022, 0.11, 0.0075], [0.5, 0.03, 0.17, 0.0055], [0.478, -0.005, 0.225, 0.0045], [0.44, -0.075, 0.245, 0.0035]], "hide2", hq(8, 4), hq(5, 3));
          rev(s, 0.439, -0.074, 0.2455, ["glim", [0, 0.004], [-0.008, 0.0095], [-0.018, 0.0085], [-0.034, 0]], hq(6, 4), "y");
          if (e > 0) gash(s, (u, a, k) => K.at(u, a, k - 0.002), [[0.24, 1.05], [0.17, 0.85], [0.1, 0.66], [0.05, 0.5]], 0.007);
        });
        barnacle(s, (u, a, k) => K.at(u, a, k), [[0.3, 2.1, 0.013], [0.27, 2.3, 0.009], [-0.02, 1.9, 0.016], [-0.05, 1.7, 0.011]]);
        s.pop();
      });
      /** Bogen über dem Wasser: Mitte (x, z), Halbmesser L und H, Dicke w, um yaw aus der Fahrtrichtung gedreht. */
      const arc = (id, x, z, L, H, w, yaw, ph, more) => {
        const f = leib(steps(-0.55, PI + 0.55, 11).map((a) => [cos(a) * L, sin(a) * H - 0.02, w * mix(0.86, 1, max(0, sin(a))), w * mix(0.84, 0.97, max(0, sin(a)))]));
        part(id, { at: [x, -0.02, z], mv: "wave", ph }, (s) => {
          s.push().turn("y", yaw);
          hide(s, f, hq(13, 8), hq(14, 9), 0.06, 0.94);
          scales(s, f, 0.1, 0.9, w > 0.12 ? 21 : 18, w > 0.12 ? 11 : 9, w * 0.085);
          scutes(s, f, 0.12, 0.88, w > 0.12 ? 16 : 13);
          sail(s, f, 0.17, 0.83, hq(10, 6), (t) => w * (0.35 + 0.75 * sin(PI * t) ** 0.8));
          lights(s, f, 0.2, 0.8, hq(9, 5), w * 0.1);
          more(s, f);
          s.pop();
        });
      };
      arc("arc1", -0.34, 0.05, 0.2, 0.33, 0.145, 0.32, 0.9, (s, f) => {
        gash(s, f, [[0.38, 0.35], [0.42, 0.6], [0.47, 0.75], [0.5, 1.0]], 0.01);
        gash(s, f, [[0.42, 0.28], [0.46, 0.5], [0.52, 0.66], [0.56, 0.9]], 0.012);
        gash(s, f, [[0.47, 0.22], [0.51, 0.42], [0.57, 0.55]], 0.009);
        spear(s, f, 0.36, 1.05, [0.2, 0.5, 0.5]);
        spear(s, f, 0.62, 2.0, [-0.3, 0.6, -0.4], 0.17);
        spear(s, f, 0.7, 0.8, [-0.5, 0.5, 0.35], 0.12);
        barnacle(s, f, [[0.3, 2.3, 0.02], [0.33, 2.5, 0.014], [0.27, 2.55, 0.012], [0.66, 1.0, 0.018], [0.69, 1.2, 0.013], [0.64, 1.25, 0.01], [0.78, 2.3, 0.016]]);
        // Ankerkette einer verlorenen Jagd
        chain(s, steps(-0.5, PI + 0.5, 12).map((a) => f(0.575 + 0.035 * sin(a * 2), a, 0.02)), 0.013, "rust");
      });
      arc("arc2", -0.79, -0.05, 0.13, 0.215, 0.1, -0.42, 1.9, (s, f) => {
        spear(s, f, 0.45, 1.9, [0.1, 0.6, -0.3], 0.13);
        barnacle(s, f, [[0.36, 1.0, 0.014], [0.39, 1.25, 0.01], [0.62, 2.2, 0.013]]);
      });
      part("tail", { at: [-0.97, 0, 0.03], mv: "wave", ph: 2.8 }, (s) => {
        const f = leib([[0.12, -0.26, 0.062, 0.07], [0.07, -0.12, 0.058, 0.066], [0.03, 0.02, 0.05, 0.056], [0.005, 0.14, 0.036, 0.042], [-0.01, 0.23, 0.022, 0.028], [-0.02, 0.3, 0.012, 0.014]]);
        s.push().turn("y", 0.12);
        hide(s, f, hq(8, 5), hq(10, 7), 0, 1);
        scales(s, f, 0.25, 0.95, 12, 7, 0.006);
        lights(s, f, 0.42, 0.72, hq(3, 2), 0.009);
        // Fluke wie beim Wal, mit Strahlen
        s.mir(() => web(s, [[[0.01, 0.17, 0.01], [0.07, 0.27, 0.3]], [[-0.005, 0.2, 0.012], [-0.005, 0.33, 0.3]], [[-0.015, 0.235, 0.012], [-0.055, 0.37, 0.215]], [[-0.02, 0.265, 0.01], [-0.07, 0.38, 0.12]], [[-0.02, 0.29, 0], [-0.045, 0.36, 0.02]]], { dip: 0.12, r: 0.01, out: 0.03 }));
        s.pop();
      });
      part("fins", { at: [0.3, 0.0, 0], mv: "sway", ax: [1, 0, 0], sp: 0.09, ph: 1 }, (s) =>
        s.mir(() => web(s, [[[0.06, 0.03, 0.12], [0.13, 0.05, 0.4]], [[0.02, 0.03, 0.13], [0.02, 0.075, 0.425]], [[-0.03, 0.02, 0.13], [-0.09, 0.06, 0.4]], [[-0.07, 0.0, 0.12], [-0.17, 0.02, 0.34]], [[-0.1, -0.03, 0.1], [-0.19, -0.03, 0.24]]], { dip: 0.16, r: 0.012 })));
      return { muz: [[n, 0.34, -0.03, 0]] };
    };
  }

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
