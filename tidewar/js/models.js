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
    Object.assign(s, kit(s, F, soft));
    f(s);
    const m = s.done(o);
    m.top = F.reduce((a, t) => (t.thin || t.x ? a : Math.max(a, t.p[0][1], t.p[1][1], t.p[2][1])), -9); // Höhe ohne Antennen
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

  // ---------- Bausteine für Landfahrzeuge ----------
  // Kleinteile wie an einem teuren Bausatz. Jedes sitzt mit der Unterseite im Ursprung, y zeigt aus der Fläche heraus, x nach
  // vorn; s.at() stellt es auf ebene, s.on() auf jede schon gebaute Fläche. Was man nur aus der Nähe sieht, kommt erst ab high.
  Object.assign(C, {
    tread: ["#746a5f", "metal"], // Kettenglieder, blank gefahren
    iron: ["#3d4042", "metal"], // brünierter Stahl
    bright: ["#a9adac", "chrome"],
    tyre: ["#242528", "dark"],
    ash: ["#a5835a", "wood"], // Stiele, Kisten, Bretter
    bark: ["#6d5844", "bark"],
    tarp: ["#8f8566", "canvas"],
    tarp2: ["#6a6a4b", "canvas"],
    hot: ["#6b4a38", "rust"], // Auspuff
    opt: ["#31454f", "glass"], // Winkelspiegel
    can: ["#585a45"], // Kanister, Munitionskisten
    wheel: ["#77745f"], // Laufrollen, staubig
  });
  const fein = () => Shape.fine > 1,
    /** Ecken einer Rundung: n auf schwachen Geräten, sonst die Hälfte mehr. */
    N = (n) => (fein() ? 2 * Math.round(n * 0.75) : n),
    dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
    /** Farbe v um d heller oder dunkler, wenn sie Spielerfarbe ist. */
    tone = (v, d) => (typeof v == "number" ? Math.max(0, Math.min(1, v + d)) : v),
    /** Drehsinn eines Vielecks [[x, y], …]: 1 gegen den Uhrzeigersinn. */
    sense = (P) => sign(P.reduce((a, p, i) => a + p[0] * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * p[1], 0));
  /** Strichziffern auf einem Raster von 4 × 6. */
  const GLYPH = {
    0: [[0, 1, 0, 5, 1, 6, 3, 6, 4, 5, 4, 1, 3, 0, 1, 0, 0, 1]],
    1: [[0.8, 1.2, 2.2, 0, 2.2, 6]],
    2: [[0, 1, 1, 0, 3, 0, 4, 1, 4, 2.2, 0, 6, 4, 6]],
    3: [[0, 0.9, 1, 0, 3, 0, 4, 1, 4, 2, 3, 2.9, 4, 3.8, 4, 5, 3, 6, 1, 6, 0, 5.1], [1.6, 2.9, 3, 2.9]],
    4: [[3, 6, 3, 0, 0, 4.2, 4.2, 4.2]],
    5: [[4, 0, 0.4, 0, 0, 2.7, 3, 2.7, 4, 3.6, 4, 5, 3, 6, 1, 6, 0, 5.1]],
    6: [[4, 0.9, 3, 0, 1, 0, 0, 1, 0, 5, 1, 6, 3, 6, 4, 5, 4, 3.7, 3, 2.8, 0, 2.8]],
    7: [[0, 0, 4, 0, 1.4, 6]],
    8: [[1, 2.9, 0, 2, 0, 1, 1, 0, 3, 0, 4, 1, 4, 2, 3, 2.9, 1, 2.9, 0, 3.8, 0, 5, 1, 6, 3, 6, 4, 5, 4, 3.8, 3, 2.9]],
    9: [[0, 5.1, 1, 6, 3, 6, 4, 5, 4, 1, 3, 0, 1, 0, 0, 1, 0, 2.3, 1, 3.2, 4, 3.2]],
  };
  function kit(s, F, soft) {
    const hi = fein();
    /** Erste Fläche auf dem Strahl von o in Richtung d: [Ort, Normale]. L: nur diese Flächen prüfen. */
    const probe = (o, d, L = F) => {
      let near = 9,
        hit = null;
      for (const f of L) {
        if (f.thin || f.x) continue;
        const [a, b, c] = f.p,
          e = sub(b, a),
          g = sub(c, a),
          n = cross(e, g),
          v = dot(n, d);
        if (v >= -1e-12) continue; // Rückseite
        const q = sub(o, a),
          t = -dot(n, q) / v;
        if (t < 0 || t > near) continue;
        const r = cross(q, d),
          u = -dot(g, r) / v,
          w = dot(e, r) / v;
        if (u < -1e-4 || w < -1e-4 || u + w > 1.0001) continue;
        near = t;
        hit = n;
      }
      return hit && [add(o, d, near), unitv(hit)];
    };
    const K = {
      probe,
      /** Führt f in einer Lage aus, deren x-Achse X und y-Achse Y ist (senkrecht zueinander, Länge 1). */
      /** Wo der Ursprung gerade liegt: Ort für ein eigenes Teil, das hier sitzen soll. */
      spot() {
        const n = F.length;
        s.plate([0, 1, 2].map((i) => [cos((i * TAU) / 3), 0, sin((i * TAU) / 3)]), DIR.y);
        const o = mid(F[n].p);
        F.length = n;
        return o;
      },
      pose(p, X, Y, f) {
        const Z = cross(X, Y);
        s.push().move(...p).turn("y", Math.atan2(X[2], X[0])).turn("z", Math.asin(Math.max(-1, Math.min(1, X[1])))).turn("x", Math.atan2(-Z[1], Y[1]));
        f(s);
        return s.pop();
      },
      /**
       * Setzt f auf die Fläche, die der Strahl von o in Richtung d zuerst trifft: y steht senkrecht darauf, x zeigt möglichst nach w.
       * Nur außerhalb von mir() und at() benutzen; both(z => …) ersetzt das Spiegeln.
       */
      on(o, d, f, w = DIR.x, lift = 0) {
        const h = probe(o, unitv(d));
        if (!h) return s;
        const [p, n] = h;
        let X = add(w, n, -dot(w, n));
        if (hypot(...X) < 1e-3) X = add([0, 1, 0], n, -n[1]);
        return K.pose(add(p, n, lift), unitv(X), n, f);
      },
      both(f) {
        f(1);
        f(-1);
        return s;
      },
      /** Schattenkörper: wirft Verschattung auf das Teil, wird aber nicht gezeichnet. */
      veil(f) {
        const a = F.length;
        f(s);
        for (let i = a; i < F.length; i++) F[i].x = 1;
        return s;
      },
      /** Haut über Ringe gleich vieler Punkte. Was außen ist, ergibt der Rauminhalt. cap: [Anfang, Ende] zu, g: weich, paint(i, j). */
      shell(R, { cap = [1, 1], open, g, paint } = {}) {
        const n = R[0].length,
          P = [];
        for (let i = 1; i < R.length; i++)
          for (let j = 0; j < (open ? n - 1 : n); j++) {
            const k = (j + 1) % n;
            P.push([[R[i - 1][j], R[i - 1][k], R[i][k], R[i][j]], i - 1, j]);
          }
        if (cap[0]) P.push([[...R[0]].reverse(), -1, 0]);
        if (cap[1]) P.push([R[R.length - 1], R.length - 1, 0]);
        const c = mid(R.flat());
        let v = 0;
        for (const [q] of P) v += dot(sub(mid(q), c), add(cross(sub(q[1], q[0]), sub(q[2], q[0])), q[3] ? cross(sub(q[2], q[0]), sub(q[3], q[0])) : [0, 0, 0]));
        return soft(() => {
          for (const [q, i, j] of P) {
            if (paint) s.c(paint(i, j));
            s.plate(v < 0 ? [...q].reverse() : q);
          }
        }, g ? ++gid : 0);
      },
      /** Kasten ohne die Seiten in skip: b unten, t oben, f vorn, r hinten, i innen (−z), o außen (+z). top, lean wie bei box(). */
      slab(x, y, z, w, h, d, skip = "b", [kx, kz] = [1, 1], [lx, lz] = [0, 0]) {
        const P = (a, b, c) => [x + (a * w * (b ? kx : 1)) / 2 + (b ? lx : 0), y + b * h, z + (c * d * (b ? kz : 1)) / 2 + (b ? lz : 0)],
          Q = {
            b: [P(-1, 0, -1), P(1, 0, -1), P(1, 0, 1), P(-1, 0, 1)],
            t: [P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1)],
            f: [P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1)],
            r: [P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1)],
            i: [P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1)],
            o: [P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1)],
          };
        return soft(() => {
          for (const k in Q) if (!skip.includes(k)) s.plate(Q[k]);
        }, 0);
      },
      /**
       * Rumpf aus der Seitenansicht P = [[x, y, halbe Breite, Farbe der Kante zum nächsten Punkt], …]; Farbe "" lässt die Kante weg.
       * side: Farbe der Seitenwände, fehlt sie, bleiben die Seiten offen.
       */
      wedge(P, side) {
        const n = P.length,
          sg = sense(P),
          m = mid(P);
        P.forEach((p, i) => {
          const q = P[(i + 1) % n];
          if (p[3] === "") return;
          s.c(p[3]).plate([[p[0], p[1], -p[2]], [p[0], p[1], p[2]], [q[0], q[1], q[2]], [q[0], q[1], -q[2]]], [(q[1] - p[1]) * sg, (p[0] - q[0]) * sg, 0]);
        });
        if (side == null) return s;
        s.c(side);
        for (const z of [1, -1]) P.forEach((p, i) => {
          const q = P[(i + 1) % n];
          s.plate([[m[0], m[1], m[2] * z], [p[0], p[1], p[2] * z], [q[0], q[1], q[2] * z]], [0, 0, z]);
        });
        return s;
      },
      /**
       * Gusskörper: Grundriss P [[x, z], …] der rechten Seite von vorn nach hinten, weich ausgerundet; L = Höhenschnitte
       * [y, Maßstab x, Maßstab z, Versatz x, Steigung nach vorn], dazwischen Farben. n Ecken im Umfang, open: oben offen.
       */
      cast(P, L, n = 16, open) {
        n = N(n);
        const Q = [...P, ...P.filter((p) => abs(p[1]) > 1e-4).map(([x, z]) => [x, -z]).reverse()],
          m = Q.length,
          D = [],
          S = [0];
        // Catmull-Rom durch die Punkte, danach gleichmäßig nach Weg verteilt
        for (let i = 0; i < m; i++)
          for (let j = 0; j < 6; j++) {
            const t = j / 6,
              q = [-1, 0, 1, 2].map((k) => Q[(i + k + m) % m]);
            D.push([0, 1].map((k) => 0.5 * (2 * q[1][k] + (q[2][k] - q[0][k]) * t + (2 * q[0][k] - 5 * q[1][k] + 4 * q[2][k] - q[3][k]) * t * t
              + (3 * q[1][k] - q[0][k] - 3 * q[2][k] + q[3][k]) * t * t * t)));
          }
        D.forEach((p, i) => S.push(S[i] + hypot(D[(i + 1) % D.length][0] - p[0], D[(i + 1) % D.length][1] - p[1])));
        const O = Array.from({ length: n }, (_, i) => {
            const u = (i / n) * S[D.length];
            let k = 0;
            while (S[k + 1] <= u) k++;
            const f = (u - S[k]) / (S[k + 1] - S[k]),
              a = D[k],
              b = D[(k + 1) % D.length];
            return [mix(a[0], b[0], f), mix(a[1], b[1], f)];
          }),
          R = [],
          col = [];
        let c = null;
        for (const l of L) {
          if (!Array.isArray(l)) {
            c = l;
            continue;
          }
          const [y, kx, kz = kx, dx = 0, tip = 0] = l;
          R.push(O.map(([x, z]) => [x * kx + dx, y + tip * x, z * kz]));
          col.push(c);
        }
        return K.shell(R, { cap: [0, !open], g: 1, paint: (i) => col[Math.min(i + 1, col.length - 1)] ?? c });
      },
      /** n Nieten von a nach b; out zeigt aus der Fläche. */
      rivets(a, b, n, r = 0.0042, out = DIR.y) {
        if (!hi) return s;
        const u = unitv(cross(out, abs(out[1]) > 0.8 ? DIR.x : DIR.y)),
          v = cross(out, u);
        for (let i = 0; i < n; i++) {
          const p = [0, 1, 2].map((k) => mix(a[k], b[k], n > 1 ? i / (n - 1) : 0.5)),
            R = Array.from({ length: 5 }, (_, j) => add(add(p, u, cos(j * 1.2566) * r), v, sin(j * 1.2566) * r)),
            t = add(p, out, r * 0.75);
          soft(() => {
            for (let j = 0; j < 5; j++) s.plate([R[j], R[(j + 1) % 5], t], add(sub(mid([R[j], R[(j + 1) % 5]]), p), out, r));
          });
        }
        return s;
      },
      /** Schraubenkranz um die y-Achse in der Höhe y. */
      bolts(y, r, n, d = 0.004) {
        if (hi)
          for (let i = 0; i < n; i++) {
            const p = [cos((i / n) * TAU) * r, y, sin((i / n) * TAU) * r];
            K.rivets(p, p, 1, d);
          }
        return s;
      },
      /** Schweißnaht entlang der Punkte, out = Normale der Fläche. */
      weld(P, r = 0.0042, out = DIR.y) {
        if (!hi) return s;
        const R = P.map((p, i) => {
          const w = unitv(cross(sub(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]), out));
          return [add(p, w, -r), add(p, out, r * 0.8), add(p, w, r)];
        });
        return soft(() => {
          for (let i = 1; i < R.length; i++)
            for (const j of [0, 1]) s.plate([R[i - 1][j], R[i - 1][j + 1], R[i][j + 1], R[i][j]], add(out, sub(R[i][2], R[i][0]), j ? 60 : -60));
        });
      },
      /** Schweißnaht, die sich auf vorhandene Flächen legt: von a nach b in n Schritten, d = Richtung auf die Fläche zu. */
      seam(a, b, n, d, r) {
        if (!hi) return s;
        const P = [];
        let out = DIR.y;
        for (let i = 0; i <= n; i++) {
          const h = probe([0, 1, 2].map((k) => mix(a[k], b[k], i / n)), unitv(d));
          if (!h) continue;
          P.push(h[0]);
          out = h[1];
        }
        return P.length > 1 ? K.weld(P, r, out) : s;
      },
      /** Bügelgriff von a nach b, h hoch. */
      grab(a, b, h = 0.014, out = DIR.y, r = 0.0026) {
        const t = sub(b, a).map((v) => v * 0.12);
        return s.tube([a, add(add(a, t), out, h), add(add(b, t, -1), out, h), b], r, hi ? 4 : 3, { cap: false });
      },
      /** Scharnierrolle entlang z oder x. */
      hinge: (l = 0.022, ax = "z", r = 0.0045) => s.tube(ax == "z" ? [[0, r * 0.7, -l / 2], [0, r * 0.7, l / 2]] : [[-l / 2, r * 0.7, 0], [l / 2, r * 0.7, 0]], r, 5),
      /** Winkelspiegel nach vorn: Kopf mit Haube und Glas. */
      scope(v = 0.4, w = 0.026, h = 0.02) {
        s.c(v).slab(0, 0, 0, w * 0.8, h, w * 1.25, "bf", [0.7, 1], [0.002, 0]);
        return s.c("opt").plate([[w * 0.4, 0, -w * 0.6], [w * 0.4, 0, w * 0.6], [w * 0.36, h, w * 0.6], [w * 0.36, h, -w * 0.6]], DIR.x);
      },
      /** Runde Luke: Rand, gewölbter Deckel, Scharniere hinten, Griff, Riegel. */
      port(r, v, n = 8) {
        s.lathe(0, 0, 0, hi
          ? [tone(v, -0.12), [0, r * 1.16], [0.007, r * 1.14], "pit", [0.003, r * 1.02], v, [0.012, r], [0.0175, r * 0.9], [0.021, 0]]
          : [tone(v, -0.12), [0, r * 1.16], "pit", [0.005, r * 1.02], v, [0.013, r * 0.98], [0.02, 0]], N(n), "y");
        s.c(tone(v, -0.1)).both((z) => s.at([-r * 1.02, 0.008, z * r * 0.42], () => s.hinge(r * 0.42)));
        if (!hi) return s;
        return s.c("iron").grab([r * 0.34, 0.018, -r * 0.3], [r * 0.34, 0.018, r * 0.3], 0.012);
      },
      /** Eckige Klappe mit zwei Scharnieren an der Kante −x und Griff. */
      flap(w, d, v, h = 0.007) {
        s.c(v).slab(0, 0, 0, w, h, d, "b", [0.96, 0.96]);
        s.c(tone(v, -0.12)).both((z) => s.at([-w * 0.5, h * 0.4, z * d * 0.3], () => s.hinge(d * 0.16)));
        return hi ? s.c("iron").grab([w * 0.3, h, -d * 0.13], [w * 0.3, h, d * 0.13], 0.011) : s;
      },
      /** Scheinwerfer nach vorn auf einem Fuß, ab high mit Schutzbügel. */
      beam(r = 0.018, v = 0.3, guard) {
        const y = r * 1.45;
        s.c("iron").tube([[-r * 0.3, 0, 0], [-r * 0.3, y, 0]], r * 0.24, 4, { cap: false });
        s.lathe(0, y, 0, [v, [-r * 1.2, r * 0.4], [-r * 0.6, r * 0.92], [r * 0.32, r * 1.04], "bright", [r * 0.32, r * 0.86], [r * 0.08, r * 0.72], "lamp", [r * 0.2, 0]], r > 0.02 ? N(7) : hi ? 8 : 6, "x", { both: 1 });
        if (!guard || !hi) return s;
        s.c("iron");
        for (const z of [-1, 1]) s.tube([[-r * 1.5, 0, z * r * 1.5], [-r * 0.5, y * 1.9, z * r * 1.3], [r * 1.5, y * 1.8, z * r * 1.3], [r * 1.9, 0, z * r * 1.5]], 0.0032, 4);
        return s.tube([[r * 1.5, y * 1.8, -r * 1.3], [r * 1.5, y * 1.8, r * 1.3]], 0.0028, 4).tube([[-r * 0.5, y * 1.9, -r * 1.3], [-r * 0.5, y * 1.9, r * 1.3]], 0.0028, 4);
      },
      /** Abschlepphaken: Blech mit Öse. */
      shackle(k = 1) {
        const l = hi ? 5 : 3;
        s.c("iron").slab(0, 0, 0, 0.034 * k, 0.012 * k, 0.03 * k, "b", [0.7, 0.8]);
        return s.tube(Array.from({ length: l + 1 }, (_, i) => [0.004 + sin((i / l) * PI) * 0.026 * k, 0.012 * k + sin((i / l) * PI) * 0.006, cos((i / l) * PI) * 0.012 * k]), 0.0045 * k, hi ? 4 : 3);
      },
      /** Schleppseil entlang der Punkte mit Kauschen an beiden Enden. */
      rope(P, r = 0.006, k = "link") {
        s.c(k).tube(P, r, hi ? 5 : 3);
        if (hi) for (const p of [P[0], P[P.length - 1]]) s.c("iron").slab(p[0], p[1] - r * 1.2, p[2], r * 4, r * 2.4, r * 1.6, "");
        return s;
      },
      /** Spaten, flach liegend, Blatt vorn. */
      spade(l = 0.19) {
        const x = l * 0.25,
          e = l / 2;
        s.c("ash").tube([[-e, 0.006, 0], [l * 0.2, 0.006, 0]], 0.0042, 4).tube([[-e, 0.006, -0.012], [-e, 0.006, 0.012]], 0.0036, 4);
        s.c("iron").tube([[l * 0.17, 0.0065, 0], [l * 0.27, 0.007, 0]], 0.0055, 4);
        return s.plate([[x, 0.011, -0.019], [x, 0.011, 0.019], [e - 0.012, 0.006, 0.019], [e, 0.004, 0], [e - 0.012, 0.006, -0.019]], DIR.y);
      },
      /** Axt, flach liegend. */
      axe(l = 0.15) {
        s.c("ash").tube([[-l / 2, 0.006, 0], [l * 0.1, 0.006, 0.002], [l / 2, 0.006, 0]], 0.0042, 4);
        return s.c("iron").slab(l * 0.42, 0.001, 0.008, 0.024, 0.01, 0.036, "b", [0.8, 1]).slab(l * 0.42, 0.003, 0.03, 0.034, 0.006, 0.014, "b", [0.95, 0.4]);
      },
      /** Brechstange oder Reinigungsgestänge: n dünne Stäbe nebeneinander mit zwei Schellen. */
      rods(l = 0.22, n = 1, k = "iron", r = 0.0042) {
        s.c(k).rep(n, (i) => s.tube([[-l / 2, r, (i - (n - 1) / 2) * r * 2.3], [l / 2, r, (i - (n - 1) / 2) * r * 2.3]], r, 4));
        for (const x of [-0.3, 0.3]) s.c("iron").slab(l * x, 0, 0, 0.008, r * 2.5, n * r * 2.4 + 0.005);
        return s;
      },
      /** Kanister, stehend: Sicke, drei Griffe, Verschluss. */
      can(k = "can") {
        s.c(k).lid(0, 0, 0, 0.03, 0.068, 0.054, 0.009, 0.98);
        if (!hi) return s;
        for (const x of [-1, 1]) s.slab(x * 0.0145, 0.014, 0, 0.004, 0.036, 0.034, x > 0 ? "r" : "f");
        for (const x of [-0.008, 0, 0.008]) s.grab([x, 0.066, -0.014], [x, 0.066, 0.016], 0.011, DIR.y, 0.0024);
        return s.c("iron").slab(0, 0.064, 0.021, 0.014, 0.009, 0.011);
      },
      /** Staukiste mit Deckel, Scharnieren hinten (−z) und Verschlüssen vorn (+z). */
      chest(w, h, d, v = 0.35) {
        s.c(v).slab(0, 0, 0, w, h - 0.009, d, "bt").c(tone(v, 0.08)).slab(0, h - 0.011, 0, w + 0.006, 0.011, d + 0.006, hi ? "" : "b", [0.97, 0.95]);
        if (!hi) return s;
        for (const x of w > 0.14 ? [-0.32, 0.32] : [0]) s.c("iron").slab(x * w, h - 0.026, d / 2 + 0.003, 0.012, 0.02, 0.007, "bi");
        for (const x of [-0.36, 0.36]) s.c(tone(v, -0.1)).at([x * w, h - 0.007, -d / 2 - 0.002], () => s.hinge(0.016, "x"));
        return s.c("iron").grab([-0.016, h, 0], [0.016, h, 0], 0.01);
      },
      /** Auspufftopf entlang x mit Spannbändern, Rohrstutzen nach hinten. */
      muffler(l = 0.18, r = 0.026) {
        const y = r + 0.004;
        s.lathe(0, y, 0, ["hot", [-l / 2, r * 0.55], [-l * 0.45, r], [l * 0.45, r], [l / 2, r * 0.55]], N(7), "x", { both: 1 });
        s.lathe(-l / 2, y, 0, ["pit", [-l * 0.18, r * 0.3], "hot", [-l * 0.22, r * 0.44], [0, r * 0.44]], N(5), "x", { open: 1 });
        if (hi) for (const x of [-0.28, 0.28]) s.lathe(l * x, y, 0, ["iron", [-0.005, r * 1.06], [0.005, r * 1.06]], N(7), "x", { open: 1 });
        return s;
      },
      /** Kühlergitter: Rahmen, dunkler Schacht, schräge Lamellen quer zu x. */
      louvre(w, d, n = 6, v = 0.35, h = 0.009) {
        const t = 0.007,
          e = (w - 2 * t) / n;
        s.c(v).slab(-w / 2 + t / 2, 0, 0, t, h, d).slab(w / 2 - t / 2, 0, 0, t, h, d).slab(0, 0, d / 2 - t / 2, w, h, t, "bfr").slab(0, 0, -d / 2 + t / 2, w, h, t, "bfr");
        s.c("pit").dec(0, 0.0012, 0, w - t, d - t).c(tone(v, 0.1));
        for (let i = 0; i < n; i++) {
          const x = -w / 2 + t + e * i;
          s.plate([[x, h * 0.9, -d / 2 + t], [x, h * 0.9, d / 2 - t], [x + e * 0.8, h * 0.2, d / 2 - t], [x + e * 0.8, h * 0.2, -d / 2 + t]], [0.3, 1, 0]);
        }
        return s;
      },
      /** Gerollte Plane entlang z oder x, faltig, mit Riemen. Liegt auf. */
      bale(l = 0.2, r = 0.028, ax = "z", k = "tarp", n = 7) {
        n = N(n);
        const m = hi ? 7 : 4,
          P = (t, u, v) => (ax == "z" ? [u, r + v, t] : [t, r + v, u]),
          fold = Array.from({ length: n }, () => 1 + (s.rnd() - 0.5) * 0.16),
          R = Array.from({ length: m }, (_, i) => {
            const end = i % (m - 1) == 0,
              q = r * (end ? 0.8 : hi && i % 2 == 0 ? 0.9 : 1);
            return Array.from({ length: n }, (_, j) => {
              const w = q * fold[j] * (1 + (s.rnd() - 0.5) * 0.09);
              return P((i / (m - 1) - 0.5) * l, cos((j / n) * TAU) * w, sin((j / n) * TAU) * w);
            });
          });
        s.c(k).shell(R, { g: 1 });
        for (const e of [-0.25, 0.25]) s.at(P(e * l, 0, 0), () => s.lathe(0, 0, 0, ["iron", [-0.0045, r * 0.99], [0.0045, r * 0.99]], n, ax, { open: 1 }));
        return s;
      },
      /** Fass entlang z mit zwei Sicken. */
      keg(l = 0.15, r = 0.045, k = "can", n = 7) {
        const a = l / 2,
          b = l * 0.18;
        s.lathe(0, r, 0, hi ? [k, [-a, r * 0.88], [-a * 0.96, r], [a * 0.96, r], [a, r * 0.88]] : [k, [-a, r], [a, r]], N(n), "z", { both: 1 });
        if (hi) for (const e of [-b, b]) s.lathe(0, r, e, [tone(k, 0.05), [-0.004, r * 0.99], [0, r * 1.06], [0.004, r * 0.99]], N(n), "z", { open: 1 });
        return s;
      },
      /** Balken entlang z zum Ausbuddeln. */
      log: (l = 0.4, r = 0.026) => s.lathe(0, r, 0, ["ash", [-l / 2, r * 0.98], "bark", [-l / 2, r], [-l * 0.2, r * 1.03], [l * 0.25, r * 0.97], [l / 2, r], "ash"], N(7), "z", { both: 1 }),
      /** Reservekettenglieder: n Stück hintereinander entlang x, flach auf der Fläche. */
      links: (n, w = 0.09, p = 0.037) => s.rep(n, (i) => s.at([(i - (n - 1) / 2) * (p + 0.002), 0.004, 0], () => s.pad(p, w))),
      /**
       * Kettenglied: x längs, y außen (Bodenseite), z quer; Bolzenlinie im Ursprung. lite 1: ohne die Stirnseite innen (−z),
       * 2: nur was auf den geraden Strecken zu sehen ist, Lauffläche innen und Stirnseite außen.
       */
      pad(p, w, lite = 0) {
        const a = p * 0.47,
          z = w / 2,
          // schwache Geräte sehen nur Platten mit Lücken
          Q = hi || !lite ? [[-a, -0.004], [a, -0.004], [a, 0.0035], [p * 0.18, 0.004], [p * 0.07, 0.012], [-p * 0.07, 0.012], [-p * 0.18, 0.004], [-a, 0.0035]]
            : [[-a, -0.004], [a, -0.004], [p * 0.36, 0.011], [-p * 0.36, 0.011]];
        s.c("tread").wedge(Q.map(([x, y], i) => [x, y, z, lite > 1 && i ? "" : "tread"]));
        s.c("link").plate(Q.map(([x, y]) => [x, y, z]), DIR.z);
        if (!lite) s.plate(Q.map(([x, y]) => [x, y, -z]), [0, 0, -1]);
        // Führungszahn auf der Innenseite
        if (!hi) return s;
        s.c("tread");
        for (const e of [1, -1]) s.plate([[-p * 0.24, -0.004, e * 0.008], [p * 0.24, -0.004, e * 0.008], [p * 0.09, -0.024, e * 0.002], [-p * 0.09, -0.024, e * 0.002]], [0, -0.3, e]);
        return s;
      },
      /**
       * Laufrolle, Mitte im Ursprung, Außenseite +z: Gummireifen, Felge, Schüssel mit k Rippen und Löchern, Nabe mit Schrauben.
       * w: Breite, n: Ecken, rub: Anteil des Gummis
       */
      disk(r, v, { k = 5, holes = 0, w = 0.05, n = 10, rub = 0.17, hub = v } = {}) {
        const z = w / 2,
          q = r * (1 - rub),
          t = r * 0.3,
          low = tone(v, -0.12);
        s.lathe(0, 0, 0, hi
          ? ["tyre", [-z * 0.6, r], [z, r * 0.98], [z, q], v, [z - 0.013, q * 0.86], [z - 0.011, t * 1.25], hub, [z + 0.004, t * 0.95], low, [z + 0.009, t * 0.55]]
          : ["tyre", [-z, r], [z, r * 0.97], [z, q], v, [z - 0.012, q * 0.86], [z - 0.012, t * 1.2], hub, [z + 0.006, t * 0.7]], N(n), "z");
        s.push().turn("x", PI / 2); // die Nabe zeigt jetzt entlang y
        if (hi)
          for (let i = 0; i < k; i++) s.push().turn("y", (i / k) * TAU).c(v).slab((q * 0.88 + t) / 2, z - 0.016, 0, q * 0.88 - t, 0.011, r * 0.1, "bfr", [1, 0.6]).pop();
        for (let i = 0; i < holes; i++) {
          const a = ((i + 0.5) / holes) * TAU,
            c = (q * 0.86 + t) / 2 + 0.002,
            e = r * 0.115,
            l = hi ? 6 : 4;
          s.c("pit").plate(Array.from({ length: l }, (_, j) => [cos(a) * c + cos((j / l) * TAU) * e, z - 0.0118, sin(a) * c + sin((j / l) * TAU) * e]), DIR.y);
        }
        return s.pop();
      },
      /** Antriebsrad nach außen (+z) mit k Zähnen im Teilkreis r. */
      cog(r, v, k = 11, w = 0.06) {
        const z = w / 2,
          q = r * 0.86,
          y = z * 0.86,
          low = tone(v, -0.1);
        s.lathe(0, 0, 0, [v, [-z * 0.4, q], [z, q], low, [z - 0.01, q * 0.72], v, [z - 0.008, q * 0.46], [z + 0.008, q * 0.4], low, [z + 0.012, q * 0.24]], N(8), "z");
        s.push().turn("x", PI / 2).bolts(z - 0.009, q * 0.6, 7, r * 0.06).pop();
        s.c("iron");
        for (let i = 0; i < k; i++) {
          const a = (i / k) * TAU,
            P = (e, x) => [cos(a + (e * TAU) / k) * x, sin(a + (e * TAU) / k) * x],
            [A, B, T, U] = [P(-0.27, q * 0.97), P(0.27, q * 0.97), P(0.1, r * 1.16), P(-0.1, r * 1.16)];
          s.plate([[...A, y], [...B, y], [...T, y], [...U, y]], DIR.z);
          s.plate([[...A, y], [...U, y], [...U, y - 0.012], [...A, y - 0.012]], [sin(a), -cos(a), 0]);
          s.plate([[...B, y], [...T, y], [...T, y - 0.012], [...B, y - 0.012]], [-sin(a), cos(a), 0]);
        }
        return s;
      },
      /**
       * Geländereifen nach außen (+z), Mitte im Ursprung: Karkasse, zwei Reihen versetzter Stollen, Felge in Farbe v mit Muttern.
       * w: Breite, n: Ecken, k: Stollen je Reihe
       */
      tyre(r, v, { w = 0.08, n = 8, k = 11 } = {}) {
        const z = w / 2,
          q = r * 0.6,
          low = tone(v, -0.14);
        s.lathe(0, 0, 0, hi
          ? ["tyre", [-z * 0.9, r * 0.7], [-z * 0.92, r * 0.9], [-z * 0.5, r * 0.955], [z * 0.5, r * 0.955], [z * 0.95, r * 0.89], [z, r * 0.74], [z * 0.86, q * 1.02], v, [z * 0.92, q], [z * 0.5, q * 0.86], low, [z * 0.42, q * 0.5], v, [z * 0.86, q * 0.42], [z * 0.92, q * 0.2]]
          : ["tyre", [-z * 0.9, r * 0.8], [-z * 0.55, r], [z * 0.55, r], [z, r * 0.8], [z * 0.9, q], v, [z * 0.5, q * 0.84], [z * 0.86, q * 0.36]], N(n), "z");
        if (!hi) return s;
        s.c("tyre");
        for (let i = 0; i < k * 2; i++) {
          const e = i % 2 ? 1 : -1,
            a = (i / (2 * k)) * TAU,
            d = (0.3 / k) * TAU,
            P = (t, h, u) => [cos(a + t) * h, sin(a + t) * h, e * z * u],
            [A, B, Q, E] = [P(-d, r, 0.02), P(d, r, 0.02), P(d * 1.7, r * 0.985, 0.93), P(-d * 0.3, r * 0.985, 0.93)],
            [a1, b1, q1, e1] = [P(-d, r * 0.93, 0.02), P(d, r * 0.93, 0.02), P(d * 1.7, r * 0.86, 0.97), P(-d * 0.3, r * 0.86, 0.97)],
            o = [cos(a), sin(a), 0],
            t = [-sin(a), cos(a), 0];
          s.plate([A, B, Q, E], o).plate([B, b1, q1, Q], t).plate([A, a1, e1, E], t.map((x) => -x));
          if (e > 0) s.plate([E, Q, q1, e1], DIR.z);
        }
        return s.push().turn("x", PI / 2).bolts(z * 0.47, q * 0.66, 6, r * 0.055).pop();
      },
      /** Radkasten beiderseits über einem Rad bei (x, y): Bogen mit Radius r vom Winkel a (vorn) bis b, zwischen z0 und z1. */
      arch(x, y, r, z0, z1, v = 0.4, a = 0.3, b = PI - 0.3) {
        const n = hi ? 7 : 4,
          P = Array.from({ length: n + 1 }, (_, i) => [cos(mix(a, b, i / n)), sin(mix(a, b, i / n))]);
        return K.both((e) => {
          for (let i = 0; i < n; i++) {
            const [c, d] = [P[i], P[i + 1]],
              Q = (h, m, l) => [[x + c[0] * h, y + c[1] * h, e * m], [x + c[0] * h, y + c[1] * h, e * l], [x + d[0] * h, y + d[1] * h, e * l], [x + d[0] * h, y + d[1] * h, e * m]],
              o = [c[0] + d[0], c[1] + d[1], 0];
            soft(() => s.c(v).plate(Q(r, z0, z1), o), 1);
            s.c(tone(v, -0.12)).plate([[x + c[0] * r, y + c[1] * r, e * z1], [x + d[0] * r, y + d[1] * r, e * z1], [x + d[0] * (r - 0.012), y + d[1] * (r - 0.012), e * z1], [x + c[0] * (r - 0.012), y + c[1] * (r - 0.012), e * z1]], [0, 0, e]);
            if (hi) s.c("pit").plate(Q(r - 0.008, z0, z1), o.map((u) => -u));
          }
        });
      },
      /** Fenster auf dem Viereck P: Scheibe, ringsum ein aufgesetzter Rahmen in Farbe v. */
      pane(P, out, v = 0.4, t = 0.007) {
        const n = unitv(out),
          m = mid(P),
          I = P.map((p) => add(p, sub(m, p), (t * 1.4) / hypot(...sub(m, p))));
        s.c("glass").plate((hi ? I : P).map((p) => add(p, n, 0.002)), n);
        if (hi) for (let i = 0; i < P.length; i++) s.c(v).plate([P[i], P[(i + 1) % P.length], I[(i + 1) % P.length], I[i]].map((p) => add(p, n, 0.0045)), n);
        return s;
      },
      /** Kommandantenkuppel: Ring mit n Sehblöcken; oben Platz für port(). */
      cupola(r, h, v, n = 6) {
        s.lathe(0, 0, 0, [tone(v, -0.1), [0, r * 1.1], [h * 0.25, r * 1.06], v, [h * 0.9, r * 0.96], [h, r * 0.88], tone(v, 0.1)], N(10), "y");
        for (let i = 0; i < n; i++) {
          s.push().turn("y", ((i + 0.5) / n - 0.5) * TAU).move(r * 0.97, h * 0.3, 0);
          s.c(tone(v, -0.05)).slab(0.004, 0, 0, 0.016, h * 0.52, r * 0.52, "br", [0.7, 0.94], [-0.002, 0]);
          s.c("opt").plate([[0.0126, h * 0.08, -r * 0.2], [0.0126, h * 0.08, r * 0.2], [0.0098, h * 0.42, r * 0.2], [0.0098, h * 0.42, -r * 0.2]], DIR.x).pop();
        }
        return s;
      },
      /** Schweres MG auf Lafette, Lauf nach vorn: Gehäuse, Kühlrippen, Griffe, Kasten mit Gurt. Laufachse 0,054 über dem Fuß. */
      gun50(k = 1, box = 1) {
        s.push().size(k);
        s.lathe(0, 0, 0, ["iron", [0, 0.013], [0.02, 0.009], [0.036, 0.008]], 6, "y").slab(0.004, 0.032, 0, 0.044, 0.008, 0.026);
        s.c("gun").slab(-0.005, 0.038, 0, 0.09, 0.03, 0.02, "", [1, 0.8]).slab(0.03, 0.064, 0, 0.03, 0.006, 0.014);
        s.lathe(0.04, 0.054, 0, hi ? ["iron", [0, 0.0095], [0.012, 0.0095], [0.016, 0.0118], [0.022, 0.0088], [0.028, 0.0112], [0.034, 0.0082], [0.04, 0.0104], [0.048, 0.0055], "gun", [0.13, 0.005], "iron", [0.13, 0.0078], [0.15, 0.0068], "pit"]
          : ["iron", [0, 0.0095], [0.05, 0.009], "gun", [0.05, 0.0055], [0.15, 0.0055]], 6);
        s.c("iron").both((z) => s.tube([[-0.05, 0.058, z * 0.012], [-0.066, 0.056, z * 0.013]], 0.0035, 4));
        if (box) {
          s.c("can").slab(0, 0.034, 0.03, 0.05, 0.036, 0.026, "", [1, 0.92]);
          s.c("brass").plate([[-0.004, 0.071, 0.026], [0.016, 0.071, 0.026], [0.016, 0.064, 0.009], [-0.004, 0.064, 0.009]], [0, 1, 0.4], 1);
        }
        return s.pop();
      },
      /** n Nebelwerfer nebeneinander entlang x, schräg nach außen (+z) und oben gerichtet. */
      smoke(n = 3, r = 0.0115, l = 0.042) {
        s.c("iron").slab(0, 0, -0.004, n * r * 2.3, 0.008, 0.02, "b");
        return s.rep(n, (i) => {
          s.push().move((i - (n - 1) / 2) * r * 2.3, 0.004 + r, 0).turn("y", PI / 2 - (i - (n - 1) / 2) * 0.2).turn("z", 0.62);
          s.lathe(0, 0, 0, ["gun", [-0.006, r * 0.85], [l, r], "pit", [l, r * 0.72], [l - 0.008, 0]], hi ? 7 : 5).pop();
        });
      },
      /** Antennenfuß; die Rute ist ein eigenes Teil. */
      mount: (v = 0.35) => s.lathe(0, 0, 0, [v, [0, 0.016], [0.008, 0.015], "iron", [0.01, 0.009], [0.03, 0.008], [0.034, 0.004]], N(6), "y"),
      /** Splitterschutz vor Luken und Turmring: niedrige Leiste durch die Punkte. */
      coaming(P, h = 0.014, t = 0.006) {
        for (let i = 1; i < P.length; i++) {
          const [a, b] = [P[i - 1], P[i]],
            w = unitv([b[2] - a[2], 0, a[0] - b[0]]).map((v) => (v * t) / 2),
            R = (p) => [sub(p, w), add(sub(p, w), DIR.y, h), add(add(p, w), DIR.y, h), add(p, w)];
          s.shell([R(a), R(b)]);
        }
        return s;
      },
      /**
       * Tarnnetz über der Fläche P(u, v), u und v von 0 bis 1: dunkles Gewebe in m × n Feldern, darauf k aufgeflochtene Lappen.
       * low: halb so viele Lappen auf schwachen Geräten.
       */
      netting(P, m, n, k, W = ["#6b7044", "#4f5a37", "#857c54", "#5d6440"]) {
        const Q = Array.from({ length: (m + 1) * (n + 1) }, (_, i) => P((i % (m + 1)) / m, ((i / (m + 1)) | 0) / n).map((v) => v + (s.rnd() - 0.5) * 0.008)),
          up = (u, v) => {
            const e = 0.03,
              a = sub(P(Math.min(1, u + e), v), P(Math.max(0, u - e), v)),
              b = sub(P(u, Math.min(1, v + e)), P(u, Math.max(0, v - e))),
              c = unitv(cross(a, b));
            return [unitv(a), c[1] < -0.2 ? c.map((x) => -x) : c];
          };
        soft(() => {
          for (let i = 0; i < m * n; i++) {
            const a = i + ((i / m) | 0),
              b = a + m + 1;
            s.c("#3c4230").plate([Q[a], Q[a + 1], Q[b + 1], Q[b]], up((i % m) / m, ((i / m) | 0) / n)[1]);
          }
        });
        for (let i = 0; i < (hi ? k : k >> 1); i++) {
          const u = 0.02 + s.rnd() * 0.96,
            v = 0.02 + s.rnd() * 0.96,
            [a, c] = up(u, v),
            b = cross(c, a),
            t = s.rnd() * TAU,
            l = (hi ? 0.017 : 0.026) * (0.7 + s.rnd() * 0.6),
            p = add(P(u, v), c, 0.004),
            X = add(a.map((x) => x * cos(t) * l), b, sin(t) * l),
            Y = add(a.map((x) => -x * sin(t) * l * 0.62), b, cos(t) * l * 0.62),
            up1 = 0.004 + s.rnd() * 0.012;
          s.c(W[(s.rnd() * W.length) | 0]).plate([add(sub(p, X), Y, -1), add(add(p, X), Y, -1), add(add(add(p, X), Y), c, up1), add(add(sub(p, X), Y), c, up1)], c, 1);
        }
        return s;
      },
      /**
       * Dünne Striche auf einer vorhandenen, auch gewölbten Fläche. L = Linienzüge [u, v, u, v, …] in Welteinheiten, u nach r, v nach q
       * (unten); o = Mitte vor der Fläche, d = Richtung auf sie zu, t = Strichstärke.
       */
      stroke(L, o, d, r, q, t, k = "white") {
        d = unitv(d);
        const far = Math.max(...L.flat().map(abs)) + t,
          // nur zugewandte Flächen in der Nähe des Strahlenbündels
          cand = F.filter((f) => {
            if (f.thin || f.x || dot(cross(sub(f.p[1], f.p[0]), sub(f.p[2], f.p[0])), d) >= 0) return false;
            for (const e of [r, q]) {
              const v = f.p.map((p) => dot(sub(p, o), e));
              if (Math.min(...v) > far || Math.max(...v) < -far) return false;
            }
            return true;
          }),
          at = (u, v) => {
            const h = probe(add(add(o, r, u), q, v), d, cand);
            return h && add(h[0], h[1], 0.0018);
          };
        s.c(k);
        for (const l of L)
          for (let i = 2; i < l.length; i += 2) {
            const [a, b, c, e] = l.slice(i - 2, i + 2),
              m = hypot(c - a, e - b),
              x = ((c - a) / m) * t * 0.5,
              y = ((e - b) / m) * t * 0.5,
              [p, q, w] = [at(a, b), at(c, e), at((a + c) / 2, (b + e) / 2)],
              // auf Wölbungen in kurzen Stücken, sonst taucht der Strich unter
              n = p && q && w && hypot(...sub(w, mid([p, q]))) > 0.0004 ? Math.ceil(m / 0.0085) : 1,
              // über die Enden hinaus, damit Ecken schließen
              E = Array.from({ length: n + 1 }, (_, j) => {
                const f = (j / n) * (1 + (t * 0.8) / m) - (t * 0.4) / m,
                  u = mix(a, c, f),
                  v = mix(b, e, f);
                return [at(u + y, v - x), at(u - y, v + x)];
              });
            for (let j = 1; j <= n; j++) if (E[j].every(Boolean) && E[j - 1].every(Boolean)) s.plate([E[j - 1][0], E[j - 1][1], E[j][1], E[j][0]], d.map((v) => -v));
          }
        return s;
      },
      /** Weiße Nummer, h hoch, auf einer Seitenwand (z = 1 rechts, −1 links): Mitte bei (x, y). */
      digits(t, x, y, z, h, k) {
        if (!hi) return s;
        const e = h / 6,
          l = [...String(t)];
        return K.stroke(l.flatMap((c, i) => GLYPH[c].map((g) => g.map((v, j) => (j % 2 ? (v - 3) * e : (v - 2 + (i - (l.length - 1) / 2) * 5.6) * e)))),
          [x, y, z * 0.6], [0, 0, -z], [z, 0, 0], [0, -1, 0], e * 0.95, k);
      },
    };
    return K;
  }

  // ---------- Menschen ----------
  // Eine Figur ist 0,335 hoch: Knöchel 0,018, Knie 0,093, Hüfte 0,172, Schultern 0,262, Hals 0,27 über dem Boden.
  Object.assign(C, {
    face: ["#bd8a66"],
    boot: ["#3f342b"],
    web: ["#6e6a4c", "canvas"], // Koppelzeug, Taschen
    pack: ["#5e5f45", "canvas"],
    trouser: ["#74705c", "canvas"],
    leather: ["#4b3728"],
  });
  /** Waagerechter Ring aus n Punkten: f nach vorn, b nach hinten, w zur Seite. */
  const oval = (n, y, f, b, w, x = 0) =>
    Array.from({ length: n }, (_, i) => {
      const a = ((i + 0.5) / n) * TAU,
        c = cos(a);
      return [x + c * (c > 0 ? f : b), y, sin(a) * w];
    });
  /** Kopfbedeckungen; Ursprung wie beim Kopf, v = Farbe. */
  const HATS = {
    /** Stahlhelm: Krempe, Kinnriemen, Tarnband. */
    helm(s, v, hi) {
      s.push().move(-0.002, 0.034, 0).turn("z", -0.05).size(1.14, 1, 1);
      s.lathe(0, 0, 0, hi
        ? ["pit", [0.004, 0.0165], [0, 0.0222], v, [0.0002, 0.0238], [0.0022, 0.0249], [0.0085, 0.0234], [0.0185, 0.0205], [0.0265, 0.0125], [0.0298, 0]]
        : [v, [0, 0.0245], [0.013, 0.0228], [0.0245, 0.014], [0.029, 0]], hi ? 12 : 8, "y");
      if (hi) s.lathe(0, 0, 0, ["web", [0.0075, 0.0242], [0.0115, 0.0234]], 12, "y", { open: 1 });
      s.pop();
      if (hi) s.c("leather").both((e) => s.plate([[0.002, 0.034, e * 0.0172], [0.006, 0.034, e * 0.0172], [0.0118, 0.009, e * 0.0055], [0.0085, 0.0085, e * 0.0055]], [0, 0, e]));
    },
    /** Panzerhaube: Polsterwülste, Kopfhörer, Brille auf der Stirn. */
    tank(s, v, hi) {
      s.c(v).shell([[0.022, 0.0125, 0.0215, 0.0172], [0.039, 0.0192, 0.0225, 0.0185], [0.052, 0.0165, 0.019, 0.0155], [0.0605, 0.006, 0.008, 0.006]].map((r) => oval(hi ? 10 : 8, ...r)), { g: 1, cap: [0, 1] });
      if (hi) for (const z of [-0.0085, 0, 0.0085]) s.tube([[0.0165, 0.046, z], [0.004, 0.0615, z * 0.8], [-0.012, 0.059, z * 0.8], [-0.0215, 0.044, z]], 0.0032, 4, { cap: false });
      s.both((e) => s.lathe(-0.001, 0.028, e * 0.0165, ["pit", [0, 0.0085], [0.0045, 0.0075]].map((q) => (Array.isArray(q) ? [q[0] * e, q[1]] : q)), hi ? 8 : 5, "z"));
      s.c("pit").slab(0.0185, 0.0405, 0, 0.006, 0.009, 0.029, "br").c("opt").plate([[0.0222, 0.0425, -0.0125], [0.0222, 0.0425, 0.0125], [0.0222, 0.0482, 0.0125], [0.0222, 0.0482, -0.0125]], DIR.x);
    },
    /** Schirmmütze oder Barett des Führers. */
    beret(s, v, hi) {
      s.push().move(-0.002, 0.042, 0).turn("x", 0.3);
      s.c("leather").shell([oval(8, 0, 0.0188, 0.0212, 0.0168), oval(8, 0.0045, 0.0192, 0.0216, 0.0172)], { cap: [0, 0], g: 1 });
      s.c(v).shell([[0.0045, 0.0192, 0.0216, 0.0172], ...(hi ? [[0.0095, 0.0212, 0.0234, 0.0212, -0.001], [0.0145, 0.0205, 0.0228, 0.0218, -0.0015]] : [[0.0125, 0.0215, 0.0235, 0.022, -0.001]]), [0.0182, 0.0135, 0.0165, 0.0145, -0.002]].map((r) => oval(hi ? 10 : 8, ...r)), { cap: [0, 1], g: 1 });
      if (hi) s.c("brass").slab(0.0195, 0.0095, -0.0075, 0.003, 0.007, 0.006, "r");
      s.pop();
    },
    /** Schutzhelm mit Kamm und Schirm, Gehörschutz. */
    hard(s, v, hi) {
      s.push().move(-0.001, 0.036, 0).size(1.12, 1, 1);
      s.lathe(0, 0, 0, hi ? [v, [0, 0.0238], [0.0035, 0.0226], [0.013, 0.0212], [0.023, 0.0145], [0.028, 0]] : [v, [0, 0.0238], [0.012, 0.0214], [0.0235, 0.0135], [0.0275, 0]], hi ? 12 : 8, "y");
      s.c(v).plate([[0.017, 0.0012, -0.0145], [0.017, 0.0012, 0.0145], [0.0275, -0.001, 0.0085], [0.0275, -0.001, -0.0085]], DIR.y, 1);
      if (hi) s.tube([[0.019, 0.0125, 0], [0.0075, 0.0268, 0], [-0.0095, 0.0262, 0], [-0.0195, 0.0125, 0]], 0.0036, 5);
      s.pop().c("iron").both((e) => s.lathe(-0.002, 0.028, e * 0.0185, [[-0.004 * e, 0.0085], [0.004 * e, 0.0085]], hi ? 7 : 5, "z", { both: 1 }));
    },
    /** Kopfhaube mit Taucherbrille und Schnorchel. */
    dive(s, v, hi) {
      s.c(v).shell([[0.0085, 0.0085, 0.0165, 0.0128], [0.02, 0.0085, 0.021, 0.0172], [0.033, 0.0125, 0.0222, 0.0178], [0.043, 0.0192, 0.0218, 0.0172], [0.0545, 0.0145, 0.017, 0.0135], [0.0615, 0.005, 0.007, 0.005]].map((r) => oval(hi ? 10 : 8, ...r)), { g: 1, cap: [0, 1] });
      s.c("pit").slab(0.0165, 0.0235, 0, 0.0095, 0.0158, 0.0292, "", [0.92, 0.9]).c("opt").both((e) => s.plate([[0.0216, 0.0262, e * 0.0018], [0.0216, 0.0262, e * 0.0122], [0.0213, 0.0366, e * 0.0118], [0.0213, 0.0366, e * 0.0018]], DIR.x));
      s.c("haz").tube([[0.0185, 0.0165, 0.009], [0.0125, 0.0165, 0.0195], [-0.0005, 0.03, 0.0215], [-0.0065, 0.074, 0.0205]], 0.0036, hi ? 5 : 4);
    },
    /** Breitkrempiger Hut mit Band. */
    brim(s, v, hi) {
      const n = hi ? 12 : 8;
      s.push().move(-0.001, 0.0385, 0).turn("z", 0.04);
      s.lathe(0, 0, 0, ["sail", [0.0025, 0.0385], [0.0008, 0.0215], "leather", [0.0012, 0.0212], [0.0065, 0.0206], v, [0.0068, 0.0206], [0.0195, 0.0178], [0.0232, 0.0122], [0.0205, 0]], n, "y").c("#7d7257").lathe(0, 0, 0, [[-0.0008, 0.0165], [0.0012, 0.0382]], n, "y", { open: 1 }).pop();
    },
    bare: (s, v) => s.c(v).shell([[0.034, 0.012, 0.0208, 0.0168], [0.045, 0.0178, 0.021, 0.0165], [0.056, 0.012, 0.0145, 0.011], [0.0605, 0.004, 0.006, 0.004]].map((r) => oval(8, ...r)), { g: 1, cap: [0, 1] }),
  };
  /** Kopf ab Halsansatz, Blick nach x: Hals, Gesicht mit Nase, Augen, Ohren, dazu die Kopfbedeckung hat in Farbe v. */
  function head(s, hat = "helm", v = 0.9, skin = "face", lite) {
    const hi = fein() && !lite,
      n = 8;
    s.c(skin).shell([oval(6, -0.004, 0.0115, 0.0115, 0.012), oval(6, 0.014, 0.0095, 0.0125, 0.0112)], { cap: [0, 0], g: 1 });
    s.shell([[0.0095, 0.0128, 0.003, 0.0068], ...(hi ? [[0.0135, 0.0158, 0.009, 0.0106]] : []), [0.0195, 0.0168, 0.0145, 0.0134], [0.031, 0.0172, 0.0195, 0.0158], [0.042, 0.0184, 0.0205, 0.016]].map((r) => oval(n, ...r)), { cap: [1, 0], g: 1 });
    // Nase, Augen, Ohren
    for (const e of [1, -1]) {
      s.c(skin).plate([[0.0162, 0.0225, e * 0.0036], [0.0222, 0.0238, 0], [0.0172, 0.0345, 0]], [0.3, 0, e]);
      s.c("pit").plate([[0.0172, 0.0302, e * 0.0034], [0.0147, 0.0302, e * 0.0086], [0.0147, 0.0333, e * 0.0086], [0.0174, 0.0336, e * 0.0034]], [1, 0, e * 0.4]);
      if (hi) s.c(skin).tube([[0.0005, 0.0205, e * 0.0148], [-0.0025, 0.0285, e * 0.0172], [0, 0.0345, e * 0.0155]], 0.0027, 3, { cap: false });
    }
    s.plate([[0.0162, 0.0225, 0.0036], [0.0162, 0.0225, -0.0036], [0.0222, 0.0238, 0]], [0, -1, 0]);
    if (hi) s.c("#8d5a45").plate([[0.0174, 0.0168, 0.0042], [0.0174, 0.0168, -0.0042], [0.0178, 0.0184, -0.0036], [0.0178, 0.0184, 0.0036]], DIR.x);
    HATS[hat](s, v, hi);
    return s;
  }
  /** Besatzung bis zur Brust in einer Luke, deren Rand bei y = 0 liegt. hands: [links, rechts], look: Drehung des Kopfs, lite: einfacher Kopf. */
  function crew(s, { hat = "tank", v = "leather", coat = 0.5, hands = [[0.036, 0.006, -0.026], [0.036, 0.006, 0.026]], look = 0, lite } = {}) {
    const hi = fein(),
      n = hi ? 10 : 7;
    s.c(coat).shell([[-0.03, 0.02, 0.02, 0.029], [0.004, 0.0225, 0.021, 0.033], [0.026, 0.023, 0.021, 0.0355], [0.041, 0.0165, 0.0175, 0.03], [0.05, 0.0125, 0.0135, 0.0145]].map((r) => oval(n, ...r)), { cap: [0, 1], g: 1 });
    // Kragen, Schultergurte
    s.c(tone(coat, -0.12)).shell([oval(6, 0.046, 0.0145, 0.015, 0.0155), oval(6, 0.0555, 0.0138, 0.0148, 0.0142)], { cap: [0, 0] });
    if (hi) s.c("web").both((e) => s.plate([[0.0235, 0.012, e * 0.0125], [0.0235, 0.012, e * 0.0185], [0.0135, 0.0455, e * 0.0205], [0.0135, 0.0455, e * 0.0145]], [1, 0.3, 0]));
    hands.forEach((h, i) => {
      const e = i ? 1 : -1,
        a = [-0.001, 0.0335, e * 0.036],
        b = [mix(a[0], h[0], 0.42) - 0.006, mix(a[1], h[1], 0.62) - 0.004, e * Math.max(0.05, abs(h[2]) + 0.014)],
        w = [0, 1, 2].map((k) => mix(b[k], h[k], 0.78));
      s.limb([coat, [a[0], a[1] + 0.004, a[2] * 0.86, 0.0125], [...a, 0.0135], [...b, 0.0112], [...w, 0.0085], "leather", [...w, 0.0088], [...h, 0.0085]], hi ? 6 : 5);
    });
    return s.at([0.002, 0.0455, 0], () => head(s, hat, v, "face", lite), look);
  }

  // ---------- Infanterie ----------
  // Ein Mann besteht aus starren Gliedern mit je einem Gelenk; die Haltung kommt aus army.js (siehe "Leute" dort).
  // Teile mit bone: "torso" (Ursprung Hüfte), "head" (Hals), "thigh", "shin", "foot", "arm", "fore" (je zweimal, y zeigt zum
  // Körper), "gun" (Ursprung = Griff der rechten Hand, x = Laufrichtung), "belt" (fest am Rumpf) · who: nur diese Männer
  const M = {};
  /** Uniformjacke von der Hüfte zum Hals mit Koppel, Tragegurten und Taschen. */
  function jacket(s, { coat, web = "web", vest, pouch = 1, legs = "trouser", jit = 0.05 }) {
    const hi = fein(),
      n = hi ? 9 : 8,
      R = [[-0.026, 0.0185, 0.0205, 0.0285], ...(hi ? [[-0.012, 0.0208, 0.0232, 0.0302]] : []), [0.006, 0.0192, 0.0195, 0.0272], [0.03, 0.0222, 0.0205, 0.0298], [0.058, 0.0258, 0.0226, 0.0352], ...(hi ? [[0.076, 0.0238, 0.0224, 0.0378]] : []), [0.088, 0.0178, 0.0188, 0.034], [0.0985, 0.0112, 0.0128, 0.0142]],
      k = R.map(() => Array.from({ length: n }, () => 1 + (hi ? (s.rnd() - 0.5) * 2 * jit : 0)));
    s.c(coat).shell(R.map((r, i) => oval(n, ...r).map(([x, y, z], j) => [x * k[i][j], y + (hi && i && i < R.length - 1 ? (s.rnd() - 0.5) * 0.004 : 0), z * k[i][j]])), { g: 1, cap: [1, 0], paint: (i) => (i < (hi ? 2 : 1) ? legs : vest != null && R[i] && R[i][0] < 0.07 ? vest : coat) });
    // Kragen, Koppel mit Schloss
    s.c(tone(coat, -0.14)).shell([oval(6, 0.092, 0.0142, 0.0158, 0.0168), oval(6, 0.1045, 0.0135, 0.0158, 0.0148)], { cap: [0, 0] });
    s.c("leather").shell([oval(n, 0.0015, 0.0206, 0.0211, 0.0288), oval(n, 0.0115, 0.0206, 0.0211, 0.0288)], { cap: [0, 0] });
    if (web) {
      s.c(web).both((e) => {
        if (hi) s.tube([[0.0205, 0.012, e * 0.013], [0.0262, 0.056, e * 0.0155], [0.0172, 0.0895, e * 0.0185], [-0.007, 0.0948, e * 0.018], [-0.0225, 0.07, e * 0.0135]], 0.0034, 4, { cap: false });
        if (pouch) for (const q of hi ? [0.0095, 0.0215] : [0.0155]) s.slab(0.0225 - (q > 0.02 ? 0.006 : 0), 0.0035, e * q, 0.0115, 0.0205, hi ? 0.0108 : 0.021, "r", [0.9, 0.94]);
      });
      if (hi) s.c("brass").slab(0.0205, 0.0035, 0, 0.004, 0.006, 0.007, "r");
    }
    return s;
  }
  /** Rucksack mit Deckel, Taschen und Schlafrolle; k = Farbe. */
  function rucksack(s, k = "pack", roll = "tarp", h = 0.052) {
    const hi = fein();
    s.c(k).slab(-0.0385, 0.022, 0, 0.03, h, 0.05, "f", [0.82, 0.86], [0.003, 0]);
    s.c(k == "pack" ? "#6c6d50" : tone(k, 0.1)).slab(-0.0385, 0.022 + h * 0.72, 0, 0.0325, h * 0.32, 0.0505, hi ? "f" : "bf", [0.78, 0.9], [0.002, 0]);
    if (hi) {
      s.c(k).both((e) => s.slab(-0.037, 0.025, e * 0.0275, 0.019, 0.027, 0.0105, "", [0.86, 0.86])).slab(-0.0545, 0.026, 0, 0.0095, 0.024, 0.03, "f", [0.8, 0.9]);
      s.c("leather").both((e) => s.slab(-0.0552, 0.043, e * 0.0125, 0.003, 0.021, 0.004, "f"));
    }
    if (roll) s.at([-0.037, 0.0225 + h, 0], () => {
      s.c(roll).lathe(0, 0.0095, 0, hi ? [[-0.032, 0.0085], [-0.03, 0.0102], [0.03, 0.0102], [0.032, 0.0085]] : [[-0.031, 0.0102], [0.031, 0.0102]], hi ? 7 : 5, "z", { both: 1 });
      if (hi) s.c("leather").both((e) => s.slab(0.0005, -0.0012, e * 0.017, 0.0195, 0.0216, 0.0036, "bio"));
    });
    return s;
  }
  /** Feldflasche oder Tasche an der Seite, z zeigt nach außen. */
  const flask = (s, x, z, k = "web") => (fein() ? s.c(k).lathe(x, 0, z, [[-0.026, 0.0095], [-0.006, 0.0105], [0, 0.005]], 6, "y", { both: 1 }) : s);
  /**
   * Figur aus Gliedern. o: coat, sleeve, legs, boots, hand = Farben · hat, hatv = Kopfbedeckung · vest, web, pouch wie jacket()
   *   back(s, hi), gun(s, hi): Rücken und Waffe · more: weitere Teile [id, o, f] · hold: linke Hand an der Waffe, tip: Mündung
   *   squad: Männer [x, z, Haltungen in Ruhe, Haltung im Gefecht] · run: Haltung im Lauf · when: "calm" nur in Ruhe, "fight" nur im Gefecht
   */
  function figure(part, o) {
    const { coat, sleeve = coat, legs = "trouser", boots = "boot", hand = "face", hat = "helm", hatv = 0.9, skin = "face", squad, hold, tip } = o,
      hi = fein(),
      n = hi ? 6 : 5,
      two = (y, z) => [[0, y, -z], [0, y, z]];
    part("torso", { at: [0, 0.172, 0], bone: "torso" }, (s) => {
      jacket(s, o);
      o.back && o.back(s, hi);
    });
    part("head", { at: [0.002, 0.2675, 0], bone: "head", who: o.chief && squad.map((_, i) => i).slice(1) }, (s) => head(s, hat, hatv, skin));
    const pick = (l) => l.filter((p) => hi || !p[4]).map((p) => (Array.isArray(p) ? p.slice(0, 4) : p)); // fünfter Wert 1: nur ab high
    part("thigh", { at: two(0.172, 0.0185), bone: "thigh" }, (s) => s.limb(pick([legs, [0, 0.008, 0, 0.0145, 1], [0, -0.004, 0, 0.0195], [-0.001, -0.034, 0, 0.0182, 1], [0.001, -0.064, 0, 0.0143], [0, -0.0855, 0, 0.0095]]), n));
    part("shin", { at: two(0.093, 0.0185), bone: "shin" }, (s) => {
      s.limb(pick([legs, [0.001, 0.007, 0, 0.0112], [-0.003, -0.022, 0, 0.0143], [-0.001, -0.041, 0, 0.0132, 1], [-0.0005, -0.044, 0, 0.0112]]), n);
      s.limb(pick([boots, [-0.0005, -0.039, 0, 0.0136], [-0.0005, -0.06, 0, 0.0114, 1], [0, -0.0785, 0, 0.0108]]), n);
      if (o.knee && hi) s.c(o.knee).shell([oval(6, 0.0095, 0.0145, 0, 0.0105, 0.003), oval(6, -0.0145, 0.016, 0, 0.0112, 0.003)], { cap: [1, 1] });
    });
    part("foot", { at: two(0.0165, 0.0185), bone: "foot" }, (s) => {
      if (!hi) return s.wedge([[-0.0165, -0.0165, 0.0094, "pit"], [0.035, -0.0165, 0.0098, boots], [0.032, -0.0068, 0.0094, boots], [0.0085, 0.006, 0.0094, ""], [-0.0125, 0.006, 0.0092, boots]], boots);
      const P = [[-0.0155, -0.0125, 0.0082], [-0.0165, -0.003, 0.0088], [-0.0095, 0.0065, 0.0092], [0.0075, 0.0065, 0.0094], [0.0205, -0.0025, 0.0102], [0.0325, -0.0062, 0.0092], [0.0345, -0.0125, 0.0088]];
      s.wedge(P.map((p, i) => [...p, i == 6 || i == 2 ? "" : boots]), boots);
      s.wedge([[-0.0165, -0.0165, 0.0096, "pit"], [0.035, -0.0165, 0.0102, "pit"], [0.0355, -0.0122, 0.0102, ""], [-0.0168, -0.0122, 0.0096, "pit"]], "pit");
    });
    part("arm", { at: two(0.262, 0.0405), bone: "arm" }, (s) => s.limb(pick([sleeve, [0, 0.0095, 0, 0.0085, 1], [0, 0.0035, 0, 0.0138], [0, -0.012, 0, 0.0146], [0.0005, -0.037, 0, 0.0114, 1], [0, -0.0555, 0, 0.0092]]), n));
    part("fore", { at: two(0.211, 0.0405), bone: "fore" }, (s) => {
      s.limb(pick([sleeve, [0, 0.0055, 0, 0.0085, 1], [0, -0.002, 0, 0.0112], [0, -0.0385, 0, 0.0094], [0, -0.0395, 0, 0.0072, 1]]), n);
      // Hand als Faust: Rücken, Finger, Daumen
      s.limb([hand, [0, -0.037, 0, 0.0068], [0.0015, -0.0525, 0, 0.009], [0.0015, -0.0635, 0, 0.0064]], hi ? 6 : 5);
      if (hi) s.tube([[0.0045, -0.0475, 0.0052], [0.0085, -0.0535, 0.0042], [0.0095, -0.0605, 0.0008]], 0.0033, 4);
    });
    if (o.gun) part("gun", { at: [0.045, 0.236, 0.012], bone: "gun", who: o.armed, when: o.calm && "calm" }, (s) => o.gun(s, hi));
    for (const [id, p, f] of o.more || []) part(id, p, (s) => f(s, hi));
    return { squad, men: { hold, hold2: o.hold2 || hold, tip, run: o.run || "port" }, muz: [[0, 0.045 + tip[0], 0.085, 0]] };
  }

  /** Sturmgewehr: Schaft, Gehäuse, gebogenes Magazin, Handschutz, Korn, Riemen. */
  function rifle(s, hi, { stock = "ash", long = 0, scope } = {}) {
    const m = 0.118 + long;
    s.c(stock).wedge([[-0.066, -0.0165, 0.0046, stock], [-0.0665, 0.0095, 0.0046, stock], [-0.024, 0.0105, 0.0052, stock], [-0.013, 0.0085, 0.0052, ""], [-0.013, -0.0025, 0.0052, stock], [-0.03, -0.0065, 0.005, stock]], stock);
    s.c("gun").slab(0.012, -0.0025, 0, 0.052, 0.0145, 0.0105, "r", [0.96, 0.8]);
    s.c("iron").slab(-0.0045, -0.0215, 0, 0.0085, 0.0195, 0.0075, "t", [1.1, 1], [0.0045, 0]);
    s.wedge([[0.0135, -0.002, 0.0038, ""], [0.0275, -0.002, 0.0038, "iron"], [0.0325, -0.0175, 0.0036, "iron"], [0.0415, -0.031, 0.0036, "iron"], [0.0295, -0.0355, 0.0036, "iron"], [0.0185, -0.019, 0.0036, "iron"]], "iron");
    s.c(stock).slab(0.0585 + long * 0.4, -0.001, 0, 0.043 + long, 0.0125, 0.0112, "", [0.94, 0.82]);
    s.c("gun").tube([[0.078 + long * 0.8, 0.0055, 0], [m, 0.0055, 0]], 0.0031, hi ? 6 : 4);
    if (hi) {
      s.tube([[0.04, 0.0135, 0], [0.079 + long, 0.0135, 0]], 0.0026, 5).lathe(m - 0.004, 0.0055, 0, ["iron", [0, 0.0042], [0.012, 0.0042], "pit", [0.012, 0.002]], 6, "x", { both: 1 });
      s.c("iron").slab(0.094 + long, 0.0055, 0, 0.0035, 0.0125, 0.0022).slab(0.031, 0.0118, 0, 0.008, 0.0045, 0.006);
      s.c("leather").tube([[-0.05, -0.0125, 0.002], [-0.012, -0.0285, 0.004], [0.035, -0.026, 0.004], [0.066, -0.0035, 0.002]], 0.0019, 3, { cap: false });
    }
    if (scope) s.lathe(0.012, 0.021, 0, ["iron", [-0.024, 0.0052], [-0.012, 0.0036], [0.014, 0.0036], [0.027, 0.0056], "opt"], hi ? 7 : 5, "x", { both: 1 }).c("iron").slab(0.002, 0.0115, 0, 0.005, 0.008, 0.005, "bt").slab(0.018, 0.0115, 0, 0.005, 0.008, 0.005, "bt");
    return s;
  }
  /** Doppelglas: Ursprung zwischen den Augen, Blick nach x. */
  const glasses = (s, hi) =>
    s.both((e) => s.lathe(0, 0, e * 0.0085, ["iron", [-0.002, 0.0048], [0.012, 0.0052], [0.02, 0.0078], [0.03, 0.0078], "opt"], hi ? 8 : 5, "x", { both: 1 })).c("iron").slab(0.007, -0.0025, 0, 0.01, 0.006, 0.013, "");

  // Schütze: Stahlhelm in Spielerfarbe, Rucksack mit Schlafrolle, Sturmgewehr; der Truppführer hat Barett und Fernglas
  M.T = (part) =>
    figure(part, {
      coat: 0.52,
      hatv: 0.92,
      knee: "web",
      chief: 1,
      armed: [1, 2, 3, 4],
      back: (s, hi) => flask(rucksack(s), -0.012, 0.029) && hi && s.c("leather").slab(0.004, -0.02, 0.0315, 0.018, 0.02, 0.008, "", [1, 0.9]),
      gun: rifle,
      hold: [0.057, -0.004, 0],
      tip: [0.13, 0.0055, 0],
      squad: [[0.25, 0.03, "scan point"], [0.07, -0.25, "ready guard", "aim"], [0.03, 0.27, "guard ready kneel", "aim"], [-0.21, -0.12, "kneel guard", "kaim"], [-0.25, 0.16, "back ready", "aim"]],
      more: [
        ["cap", { at: [0.002, 0.2675, 0], bone: "head", who: [0] }, (s) => head(s, "beret", 0.95)],
        ["glass", { at: [0.045, 0.24, 0], bone: "gun", who: [0] }, glasses],
      ],
    });

  // Panzerabwehr: geschultertes Rohr mit dickem Gefechtskopf, Ersatzraketen auf dem Rücken
  M.Z = (part) => {
    const round = (s, hi, x, y, z) => {
      const L = ["olive", [0, 0.0062], [0.02, 0.0085], [0.034, 0.0165], "white", [0.0365, 0.0172], [0.041, 0.0172], "brass", ...(hi ? [[0.043, 0.0172]] : []), [0.062, 0.0115], [0.081, 0]];
      return s.lathe(x, y, z, L, hi ? 8 : 6, "x");
    };
    return figure(part, {
      coat: 0.44,
      hatv: 0.84,
      knee: "web",
      pouch: 0,
      back(s, hi) {
        // Tragegestell mit zwei Ersatzgeschossen
        s.c("pack").slab(-0.034, 0.012, 0, 0.022, 0.058, 0.05, "f", [0.9, 0.92]);
        for (const z of [-0.013, 0.013]) s.at([-0.038, 0.052, z], () => s.lathe(0, 0, 0, ["olive", ...(hi ? [[0, 0.0105]] : []), [0.026, 0.0118], "white", [0.0275, 0.0122], [0.031, 0.0122], "brass", [0.0325, 0.012], [0.058, 0]], hi ? 6 : 5, "y"));
      },
      gun(s, hi) {
        // Rohr mit Hitzeschutz aus Holz, Trichter hinten, zwei Griffe, Optik links
        s.lathe(0, 0.026, 0, ["pit", [-0.118, 0.0], [-0.132, 0.0165], "gun", [-0.133, 0.0185], [-0.108, 0.0092], [-0.062, 0.009], "ash", [-0.061, 0.0122], [0.012, 0.0122], "gun", [0.013, 0.0092], [0.088, 0.0092]], hi ? 8 : 6, "x", { open: 1 });
        s.c("iron").slab(-0.002, 0.0, 0, 0.0085, 0.019, 0.0075, "t", [1.05, 1], [0.003, 0]).slab(0.045, -0.002, 0, 0.0085, 0.021, 0.0075, "t");
        if (hi) s.slab(0.012, 0.0095, 0, 0.026, 0.006, 0.007).tube([[0.003, 0.004, 0], [0.012, 0, 0], [0.018, 0.0085, 0]], 0.0014, 3, { cap: false });
        s.c("gun").slab(0.014, 0.0275, -0.0195, 0.028, 0.013, 0.0095, "", [0.9, 0.9]).c("opt").slab(0.0285, 0.0295, -0.0195, 0.0016, 0.0085, 0.0068, "");
        round(s, hi, 0.086, 0.026, 0);
      },
      hold: [0.045, 0.002, 0],
      tip: [0.165, 0.026, 0],
      run: "carry",
      squad: [[0.22, -0.1, "carry carry kcarry", "klaunch"], [0.08, 0.24, "carry", "launch"], [-0.15, -0.26, "kcarry carry", "klaunch"], [-0.24, 0.08, "carry", "launch"]],
    });
  };

  // Pionier: gelber Helm, Schürfanzug; Spürgerät, Schaufel und Werkzeugkiste, im Gefecht die Maschinenpistole
  M.E = (part) =>
    figure(part, {
      coat: 0.66,
      legs: 0.26,
      hat: "hard",
      hatv: "haz",
      web: "leather",
      armed: [0, 2],
      calm: 1,
      back(s, hi) {
        rucksack(s, "tarp", 0, 0.046);
        // Seilrolle an der Hüfte
        if (hi) s.c("sail").lathe(-0.012, 0.004, 0.0335, [[-0.0035, 0.0135], [0.0035, 0.0135], [0.0035, 0.0085], [-0.0035, 0.0085]], 7, "z", { open: 1 });
      },
      gun(s, hi) {
        // Minensuchgerät: geknickte Stange, Teller, Bügel, Kasten
        s.c("iron").tube([[-0.05, 0.012, 0], [0.02, 0.002, 0], [0.212, -0.036, 0]], 0.0034, hi ? 5 : 3);
        s.push().move(0.224, -0.044, 0).turn("z", 0.62).lathe(0, 0, 0, [0.8, [-0.005, 0.031], [0.002, 0.031], "iron", [0.0045, 0.026], [0.0045, 0.016]], hi ? 11 : 8, "y", { both: 1 }).pop();
        s.c("can").slab(-0.036, 0.0145, 0, 0.026, 0.014, 0.018, "", [0.9, 0.9]).c("iron").slab(0, -0.012, 0, 0.006, 0.016, 0.006, "t").slab(0.045, -0.018, 0, 0.006, 0.016, 0.006, "t");
        if (hi) s.tube([[-0.055, 0.013, -0.012], [-0.059, 0.001, 0], [-0.055, 0.013, 0.012]], 0.0022, 4);
      },
      hold: [0.045, -0.016, 0],
      hold2: [0.05, -0.004, 0],
      tip: [0.1, 0.0055, 0],
      run: "trail",
      squad: [[0.22, 0.06, "sweep", "aim"], [0, -0.23, "tote", "kaim"], [-0.03, 0.26, "sweep", "aim"], [-0.26, -0.02, "tote", "aim"]],
      more: [
        ["kit", { at: [0, 0.172, 0], bone: "torso", who: [1, 3], when: "calm" }, (s, hi) => {
          // Schaufel über der rechten Schulter, Werkzeugkiste in der linken Hand
          s.push().move(0.054, 0.069, 0.0385).turn("y", PI).turn("z", 0.62);
          s.c("ash").tube([[-0.05, 0, 0], [0.105, 0, 0]], 0.0042, hi ? 5 : 3).tube([[-0.05, 0, -0.0105], [-0.05, 0, 0.0105]], 0.0036, hi ? 5 : 3);
          if (hi) s.c("iron").tube([[0.092, 0, 0], [0.116, 0.0015, 0]], 0.0055, 5);
          const P = [[0.108, 0.0035, 0.019], [0.152, 0.002, 0.0195], [0.168, 0.0045, 0.0105], [0.175, 0.0055, 0]],
            Q = [[0.108, -0.0015, 0], [0.152, -0.0042, 0]];
          s.c("gun").both((e) => {
            const p = P.map(([x, y, z]) => [x, y, z * e]);
            s.plate([Q[0], p[0], p[1], Q[1]], DIR.y, 1).plate([Q[1], p[1], p[2], p[3]], DIR.y, 1);
          }).pop();
          s.push().move(0.002, -0.014, -0.0535);
          s.c("can").slab(0, -0.05, 0, 0.076, 0.033, 0.034, "").c("haz").slab(0, -0.0175, 0, 0.0785, 0.0065, 0.036, hi ? "" : "b", [0.96, 0.9]);
          s.c("iron").tube([[-0.018, -0.0115, 0], [-0.016, -0.001, 0], [0.016, -0.001, 0], [0.018, -0.0115, 0]], 0.0026, hi ? 5 : 3);
          if (hi) for (const x of [-0.022, 0.022]) s.slab(x, -0.027, -0.018, 0.008, 0.012, 0.003, "o");
          s.pop();
        }],
        ["smg", { at: [0.045, 0.236, 0.012], bone: "gun", when: "fight" }, (s) => rifle(s, 0, { stock: "iron", long: -0.022 })],
      ],
    });

  // Tide Ranger: Neopren, Taucherbrille mit Schnorchel, zwei Pressluftflaschen, Flossen am Gürtel, Harpune
  M.r = (part) =>
    figure(part, {
      coat: "suit",
      vest: 0.72,
      sleeve: 0.5,
      legs: "suit",
      boots: "suit",
      hand: "suit",
      hat: "dive",
      hatv: 0.85,
      web: "iron",
      pouch: 0,
      back(s, hi) {
        s.both((e) => s.lathe(-0.0385, 0.006, e * 0.0148, [0.9, [0, 0.0115], [0.004, 0.0142], [0.058, 0.0142], [0.069, 0.0075], "iron", [0.07, 0.0045], [0.078, 0.0045]].filter((q, i) => hi || (i != 1 && i != 6)), hi ? 8 : 6, "y", { both: 1 }));
        s.c("iron").slab(-0.0385, 0.07, 0, 0.007, 0.006, 0.036).c("suit").slab(-0.03, 0.022, 0, 0.012, 0.01, 0.054).slab(-0.03, 0.05, 0, 0.012, 0.01, 0.054);
        if (hi) s.c("pit").tube([[-0.035, 0.08, 0.014], [-0.02, 0.112, 0.034], [0.012, 0.114, 0.026], [0.021, 0.108, 0.008]], 0.0034, 5, { cap: false });
        // Flossen am Gürtel, Messer
        s.c("haz").both((e) => s.plate([[-0.016, 0.006, e * 0.0315], [0.004, 0.006, e * 0.0315], [0.0125, -0.05, e * 0.0365], [-0.0255, -0.05, e * 0.0365]], [0, 0, e], 1));
      },
      gun(s, hi) {
        // Harpune: Schaft, Rohr, Gummizug, Speer mit Widerhaken
        s.c("gun").slab(-0.004, -0.0025, 0, 0.082, 0.0115, 0.0095, "", [0.98, 0.8]).c("iron").slab(-0.0045, -0.0215, 0, 0.0085, 0.0195, 0.0075, "t", [1.1, 1], [0.0045, 0]);
        s.c(0.9).slab(-0.057, -0.006, 0, 0.026, 0.016, 0.0088, "", [1, 0.8]);
        s.c("gun").tube([[0.036, 0.0035, 0], [0.112, 0.0035, 0]], 0.0045, hi ? 6 : 4).c("haz").slab(0.111, -0.001, 0, 0.009, 0.0095, 0.02, "");
        s.c("bright").tube([[-0.03, 0.0125, 0], [0.158, 0.0095, 0]], 0.0022, hi ? 5 : 3).plate([[0.154, 0.0095, -0.0088], [0.154, 0.0095, 0.0088], [0.186, 0.0092, 0]], DIR.y, 1).plate([[0.154, 0.018, 0], [0.154, 0.001, 0], [0.186, 0.0092, 0]], DIR.z, 1);
        if (hi) s.c("pit").both((e) => s.tube([[0.111, 0.004, e * 0.0095], [0.02, 0.011, e * 0.0028]], 0.0019, 3));
      },
      hold: [0.058, -0.002, 0],
      tip: [0.16, 0.009, 0],
      squad: [[0.25, 0.1, "kneel guard", "kaim"], [0.06, -0.22, "ready guard", "aim"], [-0.1, 0.24, "back ready", "aim"], [-0.26, -0.1, "guard kneel", "aim"]],
    });

  // Miliz: Zivil mit breitem Hut, Umhang in Spielerfarbe und Jagdgewehr
  M.m = (part) =>
    figure(part, {
      coat: "#6f5c49",
      sleeve: 0.5,
      legs: "#5f6468",
      boots: "leather",
      hat: "brim",
      hatv: 0.9,
      web: 0,
      back(s, hi) {
        // Umhang über Schultern und Rücken, vorn offen; Patronengurt, Umhängetasche
        const n = hi ? 12 : 8,
          L = [[0.101, 0.013, 0.0165, 0.017], [0.089, 0.0235, 0.0265, 0.044], [0.062, 0.031, 0.034, 0.0545], [0.026, 0.031, 0.0425, 0.0575]],
          R = L.map(([y, f, b, w], i) => Array.from({ length: n + 1 }, (_, j) => {
            const a = 0.42 + (j / n) * (TAU - 0.84),
              c = cos(a),
              u = 1 + (i > 1 ? (j % 2 ? 0.05 : -0.04) * (hi ? 1 : 0.5) * (i - 1) : 0);
            return [c * (c > 0 ? f : b) * u, y - (i == 3 ? (j % 2) * 0.004 : 0), sin(a) * w * u];
          }));
        s.shell(R, { open: 1, g: 1, cap: [0, 0], paint: (i) => (i == 2 ? 0.55 : 0.68) });
        s.shell(R.map((r) => r.map(([x, y, z]) => [x * 0.95, y - 0.001, z * 0.95]).reverse()).reverse(), { open: 1, cap: [0, 0], paint: () => 0.25 });
        s.c("leather").slab(-0.006, -0.018, 0.0335, 0.03, 0.026, 0.013, "", [1, 0.8]);
        s.tube([[0.021, 0.03, -0.016], [0.0265, 0.058, 0.006], [0.017, 0.086, 0.021]], 0.004, hi ? 4 : 3);
      },
      gun: (s, hi) => rifle(s, hi, { stock: "wood", long: 0.03, scope: hi }),
      hold: [0.06, -0.004, 0],
      tip: [0.155, 0.0055, 0],
      squad: [[0.21, -0.06, "guard lean", "aim"], [0.09, 0.26, "ready guard", "aim"], [-0.08, -0.27, "kneel guard", "kaim"], [-0.13, 0.05, "back ready", "aim"], [-0.3, 0.2, "guard back", "aim"]],
    });
  // ---------- Fahrzeuge auf Ketten ----------
  const barrel = (prof, n = 10) => (s) => s.lathe(0, 0, 0, prof, n);
  /** Wimpel in Spielerfarbe, weht vom Mast bei (x, y, z) nach hinten. */
  const pennant = (part, x, y, z, l = 0.16, h = 0.075) =>
    part("flag", { at: [x, y, z], two: 1 },
      (s) => s.col([230, 0, 0], "flag").plate([[0, 0, 0], [0, -h, 0], [-l, -h * 0.62, 0], [-l, -h * 0.38, 0]], DIR.z),
      { ao: 0 });
  /**
   * Kettenlauf um die Räder W = [[x, y, r], …]: n Glieder als [x, y, Winkel], unten von hinten nach vorn, oben zurück.
   * Der obere Lauf hängt um dip durch und legt sich auf die Rollen. y des Glieds zeigt nach außen.
   */
  function loop(W, n, dip) {
    const g = 0.004, // Bolzenlinie über der Lauffläche
      P = belt(W.map(([x, y, r]) => [x, y, r + g])),
      far = [Math.min(...W.map((w) => w[0])), Math.max(...W.map((w) => w[0]))],
      D = Array.from({ length: 480 }, (_, i) => {
        const [x, y] = P(i / 480),
          u = (x - far[0]) / (far[1] - far[0]);
        if (P((i + 1) / 480)[0] >= x || u <= 0 || u >= 1) return [x, y];
        const top = Math.max(...W.map(([a, b, r]) => (abs(x - a) < r + g ? b + Math.sqrt((r + g) ** 2 - (x - a) ** 2) : -9)));
        return [x, Math.max(y - dip * Math.min(1, 6 * u, 6 * (1 - u)), top)];
      }),
      S = [0];
    D.forEach((p, i) => S.push(S[i] + hypot(D[(i + 1) % 480][0] - p[0], D[(i + 1) % 480][1] - p[1])));
    const Q = Array.from({ length: n + 1 }, (_, i) => {
      const u = (i / n) * S[480] * 0.999999;
      let k = 0;
      while (S[k + 1] <= u) k++;
      const f = (u - S[k]) / (S[k + 1] - S[k]);
      return [mix(D[k][0], D[(k + 1) % 480][0], f), mix(D[k][1], D[(k + 1) % 480][1], f)];
    });
    const L = Array.from({ length: n }, (_, i) => {
      const [a, b] = Q[i],
        [c, d] = Q[i + 1];
      return [(a + c) / 2, (b + d) / 2, Math.atan2(b - d, a - c)];
    });
    L.next = L.map(([, , a], i) => {
      const [x, y, b] = L[(i + 1) % n];
      return [x, y, a + ((((b - a) % TAU) + TAU + PI) % TAU) - PI]; // kürzester Weg der Drehung
    });
    L.pitch = S[480] / n;
    return L;
  }
  /**
   * Laufwerk beider Seiten als eigene Teile: wandernde Glieder, Laufrollen, Antriebs- und Leitrad, Stützrollen.
   * o: z, w = Mitte und Breite der Kette · roads = [x, …], r · drive, idle = [x, y, r] · rest = [[x, y, r], …] · n Glieder · dip
   *    road(s), wheel(s) = Bauanweisung für Laufrolle und Leitrad, cog = Farbe des Antriebsrads, teeth
   */
  function running(part, o) {
    const y = o.r + 0.016,
      W = [o.drive, o.idle, ...(o.rest || []), ...o.roads.map((x) => [x, y, o.r])],
      L = loop(W, o.n, o.dip ?? 0.02),
      p = L.pitch,
      flat = (l) => abs(cos(l[2])) > 0.93,
      // beide Seiten: [x, y, z, gewendet, Drehung um z]
      pair = (l) => [...l.map(([x, y, a = 0]) => [x, y, o.z, 0, a]), ...l.map(([x, y, a = 0]) => [x, y, -o.z, 1, a])],
      belt = (id, f, lite) => {
        const at = L.map((l, i) => [l, L.next[i]]).filter(([l]) => flat(l) == f);
        // to = Lage des nächsten Glieds: dorthin wandert dieses, während die Kette um eine Teilung läuft
        part(id, { at: pair(at.map((q) => q[0])), to: pair(at.map((q) => q[1])), mv: "belt", sp: p }, (s) => s.pad(p, o.w, lite), { ao: 0 });
      };
    belt("links", false, 1);
    belt("run", true, 2);
    part("road", { at: pair(o.roads.map((x) => [x, y])), mv: "roll", sp: y }, o.road, { ground: false });
    part("cog", { at: pair([o.drive]), mv: "roll", sp: o.drive[2] + 0.004 }, (s) => s.cog(o.drive[2] + 0.004, o.cog ?? 0.3, o.teeth || Math.round((TAU * (o.drive[2] + 0.004)) / p), o.w * 0.62), { ground: false });
    part("idler", { at: pair([o.idle, ...(o.rest || []).filter((r) => r[2] == o.idle[2])]), mv: "roll", sp: o.idle[2] }, o.wheel || o.road, { ground: false });
    return L;
  }
  /** Schattenkörper der beiden Laufwerke: So liegt die Wanne zwischen den Ketten im Dunkeln. */
  const shade = (s, x0, x1, y0, y1, z, w) => s.veil(() => s.both((e) => s.slab((x0 + x1) / 2, y0, e * z, x1 - x0, y1 - y0, w, "")));
  /** Kettenabdeckung über [[x, y], …] von vorn nach hinten zwischen z0 und z1, mit Kante und Unterseite. v oben, u an den Enden. */
  const fender = (s, P, z0, z1, v = 0.34, u = 0.22) =>
    s.both((e) => {
      for (let i = 1; i < P.length; i++) {
        const [a, b] = P[i - 1],
          [c, d] = P[i],
          up = [b - d < 0 ? -abs(b - d) : b - d, a - c, 0].map((x, k) => (k ? x : (a > 0 ? 1 : -1) * abs(b - d))),
          Q = (y, m, n) => [[a, b + y, e * m], [a, b + y, e * n], [c, d + y, e * n], [c, d + y, e * m]];
        s.c(abs(b - d) > 0.006 ? u : v).plate(Q(0, z0, z1), up);
        if (fein()) s.c(0.1).plate(Q(-0.006, z0, z1), up.map((x) => -x));
        s.c(u).plate([[a, b - 0.011, e * z1], [a, b, e * z1], [c, d, e * z1], [c, d - 0.011, e * z1]], [0, 0, e]);
      }
    });

  // Mittlerer Panzer: flacher Rumpf, runder Gussturm, Rohr mit Rauchabsauger, Fässer und Balken am Heck
  M.K = (part) => {
    const hi = fein(),
      z = 0.252,
      w = 0.095;
    const hull = part("hull", { mv: "hull" }, (s) => {
      shade(s, -0.47, 0.46, 0, 0.17, z, w);
      // Unterwanne, Oberwanne; die Bugplatte läuft über beide
      s.wedge([[0.405, 0.05, 0.19, 0.22], [-0.42, 0.05, 0.19, 0.16], [-0.462, 0.09, 0.19, 0.3], [-0.474, 0.187, 0.19, ""], [0.411, 0.187, 0.19, 0.6], [0.497, 0.152, 0.19, 0.3]], 0.15);
      s.wedge([[0.411, 0.187, 0.19, ""], [-0.474, 0.187, 0.19, 0.4], [-0.452, 0.262, 0.184, 0.78], [0.226, 0.262, 0.184, 0.6]], 0.42);
      fender(s, [[0.499, 0.128], [0.491, 0.162], [0.457, 0.189], [0.41, 0.193], [-0.44, 0.193], [-0.485, 0.177], [-0.5, 0.14]], 0.189, 0.312);
      if (hi) s.c(0.3).both((e) => [0.33, -0.36].map((x) => s.slab(x, 0.193, e * 0.25, 0.007, 0.012, 0.122, "b", [1, 0.96])));
      // Bug: Wellenbrecher, Haken, Scheinwerfer, Reserveglieder
      const glacis = (x, q, f) => s.on([x, 0.4, q], [0, -1, 0], f),
        level = (f) => () => {
          s.push().turn("z", 0.385);
          f();
          s.pop();
        };
      s.push().move(0.345, 0.2135, 0).turn("z", -0.385).c(0.5).both((e) => s.coaming([[0.012, 0, 0], [-0.022, 0, e * 0.186]], 0.02, 0.006)).pop();
      for (const e of [-0.13, 0.13]) glacis(0.462, e, () => s.shackle(1.1));
      glacis(0.392, 0.13, level(() => s.beam(0.019, 0.4, 1)));
      glacis(0.392, -0.13, level(() => s.beam(0.013, 0.4)));
      glacis(0.418, 0, () => s.at([0, 0, 0], () => s.links(hi ? 4 : 2, 0.085, 0.036), PI / 2));
      glacis(0.29, 0.045, () => s.lathe(0, -0.002, 0, [0.5, [0, 0.016], [0.01, 0.012], "pit", [0.01, 0.006]], N(6), "y"));
      s.stroke([[-0.026, -0.018, 0.026, -0.018, 0.026, 0.018, -0.026, 0.018, -0.026, -0.018], [-0.026, 0.018, 0.026, -0.018]], [0.3, 0.6, -0.1], [0, -1, 0], [0, 0, 1], [1, 0, 0], 0.0055);
      // Fahrerluke mit Winkelspiegeln, Lüfter, Turmring
      s.at([0.165, 0.262, -0.108], () => s.port(0.04, 0.8));
      for (const e of [-0.133, -0.083]) s.at([0.213, 0.262, e], () => s.scope(0.5, 0.022, 0.018), (e + 0.108) * 4);
      s.at([0.17, 0.262, 0.11], () => s.lathe(0, 0, 0, [0.6, [0, 0.028], [0.012, 0.027], [0.021, 0]], N(7), "y"));
      s.lathe(0.02, 0.262, 0, [0.3, [0, 0.172], [0.007, 0.168]], N(12), "y", { open: 1 });
      // Motordeck: Klappe, Kühlergitter, Tankdeckel
      s.at([-0.205, 0.262, 0], () => s.flap(0.07, 0.22, 0.85));
      s.both((e) => s.at([-0.293, 0.262, e * 0.085], () => s.louvre(0.075, 0.15, hi ? 6 : 4, 0.65)).at([-0.215, 0.262, e * 0.152], () => s.lathe(0, 0, 0, [0.55, [0, 0.014], [0.008, 0.013], [0.01, 0]], 6, "y")));
      s.at([-0.392, 0.262, 0], () => s.louvre(0.09, 0.32, hi ? 5 : 4, 0.6)).c(0.6).rivets([-0.341, 0.262, -0.165], [-0.341, 0.262, 0.165], 8);
      // Heck: zwei Fässer auf Haltern, Balken
      for (const e of [-0.093, 0.093]) {
        s.at([-0.505, 0.196, e], () => s.keg(0.15, 0.043, e > 0 ? "can" : 0.35));
        s.c("iron").both((q) => s.slab(-0.492, 0.184, e + q * 0.045, 0.082, 0.014, 0.008, "", [1.08, 1]));
      }
      s.at([-0.507, 0.102, 0], () => s.log(0.37, 0.024)).c("iron").both((q) => s.slab(-0.492, 0.096, q * 0.12, 0.066, 0.006, 0.01, "").slab(-0.508, 0.1, q * 0.12, 0.058, 0.054, 0.009, "br"));
      // Rechts: flache Zusatztanks und Kisten, links: Kiste, Werkzeug, Auspuff
      for (const x of [0.225, 0.098]) s.at([x, 0.193, 0.253], () => {
        s.c(0.5).lid(0, 0.003, 0, 0.116, 0.036, 0.085, 0.01, 0.96);
        for (const q of hi ? [-0.036, 0.036] : []) s.c("iron").slab(q, 0, 0, 0.008, 0.0415, 0.09, "b", [1, 0.92]);
      });
      s.at([-0.055, 0.193, 0.253], () => s.chest(0.145, 0.046, 0.085, "can")).at([-0.235, 0.193, 0.253], () => s.chest(0.17, 0.04, 0.08, 0.55));
      s.at([0.2, 0.193, -0.253], () => s.chest(0.16, 0.042, 0.085, 0.55), PI).at([-0.305, 0.193, -0.27], () => s.muffler(0.16, 0.024));
      s.at([-0.02, 0.193, -0.285], () => s.spade(0.2)).at([-0.035, 0.193, -0.222], () => s.rods(0.25, hi ? 3 : 1, "ash", 0.0045)).at([-0.01, 0.193, -0.254], () => s.axe(0.14));
      s.rope([[0.325, 0.212, -0.196], [0.23, 0.236, -0.193], [0, 0.246, -0.1915], [-0.25, 0.24, -0.192], [-0.41, 0.214, -0.196]]);
      s.c(0.55).both((e) => s.weld([[0.226, 0.2615, e * 0.184], [-0.452, 0.2615, e * 0.184]], 0.004, [0, 0.7, e * 0.7]).weld([[0.226, 0.2615, e * 0.184], [0.411, 0.187, e * 0.19]], 0.004, [0.2, 0.7, e * 0.7]));
      s.weld([[0.227, 0.2615, -0.18], [0.227, 0.2615, 0.18]], 0.004, [0.3, 1, 0]);
    });
    running(part, { z, w, roads: [-0.3, -0.158, -0.016, 0.126, 0.286], r: 0.066, drive: [-0.42, 0.116, 0.05], idle: [0.405, 0.118, 0.048], n: 48, dip: 0.03, cog: "wheel",
      road: (s) => s.disk(0.066, "wheel", { k: 0, holes: 5, w: 0.056, n: 8 }), wheel: (s) => s.disk(0.048, "wheel", { k: 5, w: 0.05, n: 7, rub: 0.06 }) });
    const tur = part("turret", { at: [0.02, 0.268, 0], par: hull, mv: "aim" }, (s) => {
      // Gusskuppel: vorn etwas länger, unten kaum eingezogen
      s.cast([[0.2, 0.04], [0.178, 0.1], [0.11, 0.156], [0, 0.178], [-0.09, 0.164], [-0.165, 0.112], [-0.198, 0.04]],
        [0.35, [0, 0.9], 0.62, [0.025, 1], [0.056, 0.985], [0.086, 0.925], [0.111, 0.81], [0.13, 0.62], 0.78, [0.141, 0.42], [0.146, 0.16]], 16);
      s.digits(214, -0.06, 0.064, 1, 0.054).digits(214, -0.06, 0.064, -1, 0.054).c(0.7);
      const body = [...s.faces],
        ray = (t, y) => s.probe([cos(t) * 0.5, y, sin(t) * 0.5], [-cos(t), 0, -sin(t)], body);
      s.seam([-0.02, 0.3, -0.14], [-0.02, 0.3, 0.14], 9, [0, -1, 0]).seam([0.17, 0.3, 0], [-0.02, 0.3, 0], 6, [0, -1, 0]);
      // Kuppel mit Luke, zweite Luke mit schwerem MG, Lüfter, Winkelspiegel
      s.at([-0.045, 0.125, -0.076], () => s.cupola(0.056, 0.034, 0.7, hi ? 5 : 3)).at([-0.045, 0.158, -0.076], () => s.port(0.038, 0.95));
      s.at([-0.03, 0.123, 0.078], () => s.lathe(0, 0, 0, [0.5, [0, 0.055], [0.018, 0.051], [0.018, 0.04]], N(8), "y", { open: 1 })).at([-0.03, 0.133, 0.078], () => s.port(0.036, 0.9));
      s.at([0.026, 0.138, 0.078], () => s.lathe(0, 0, 0, ["iron", [0, 0.017], [0.012, 0.01], [0.03, 0.008]], N(5), "y", { open: 1 }).at([0, 0.028, 0], () => s.gun50(1)));
      s.on([0.1, 0.4, -0.06], [0, -1, 0], () => s.lathe(0, -0.004, 0, [0.75, [0, 0.026], [0.013, 0.024], [0.022, 0]], N(7), "y"));
      for (const q of [-0.115, 0.02]) s.on([0.04 - q * 0.2, 0.4, q], [0, -1, 0], () => s.scope(0.5, 0.024, 0.018));
      // Griffstangen rundum
      s.c(0.45).both((e) => {
        for (const [a, b] of [[0.8, 1.3], [1.5, 2.1], [2.25, 2.7]]) {
          const [p, m, q] = [a, (a + b) / 2, b].map((t) => ray(e * t, 0.08));
          s.tube([p[0], add(p[0], p[1], 0.017), add(m[0], m[1], 0.019), add(q[0], q[1], 0.017), q[0]], 0.0036, 3, { cap: false });
        }
      });
      // Suchscheinwerfer neben der Kanone; Schnorchel, Plane und Packsack am Heck
      s.c("iron").slab(0.135, 0.05, 0.105, 0.03, 0.024, 0.02).at([0.145, 0.05, 0.108], () => s.beam(0.027, 0.5));
      s.at([-0.202, 0.04, -0.02], () => s.bale(0.19, 0.025)).lathe(-0.215, 0.034, 0, [0.3, [-0.15, 0.0135], [-0.148, 0.016], [0.148, 0.016], [0.15, 0.0135]], N(6), "z", { both: 1 });
      s.on([-0.13, 0.4, -0.125], [0, -1, 0.1], () => s.at([0, -0.002, 0], () => s.mount(0.5)));
    });
    part("whip", { at: [-0.13, 0.13, -0.122], par: tur, mv: "whip" }, (s) => s.whip(0, 0, 0, 0.36, 0));
    const gun = part("gun", { at: [0.17, 0.074, 0], par: tur, mv: "recoil" }, (s) => {
      // Staubschutz aus Segeltuch in Falten, Rohr, Rauchabsauger, Mündung
      s.lathe(0, 0, 0, ["tarp2", [-0.03, 0.05], [0.012, 0.053], [0.024, 0.043], [0.037, 0.047], [0.048, 0.036], [0.062, 0.036], "iron", [0.066, 0.03], [0.075, 0.03]], N(9), "x", { open: 1 });
      s.lathe(0, 0, 0, [0.62, [0.07, 0.0225], [0.238, 0.0205], "white", [0.252, 0.0204], 0.62, [0.37, 0.0185], 0.45, [0.38, 0.0275], [0.452, 0.0275], [0.462, 0.02], "iron", [0.49, 0.0198], [0.49, 0.0125], "pit", [0.45, 0.0115], [0.45, 0]], N(8), "x", { open: 1 });
    });
    return { muz: [[gun, 0.49, 0, 0]] };
  };

  // Leichter Panzer: klein, Keilbug, hohe Laufrollen, Turm weit hinten mit dünner, langer Kanone
  M.L = (part) => {
    const hi = fein(),
      z = 0.205,
      w = 0.078;
    let seat;
    const hull = part("hull", { mv: "hull" }, (s) => {
      shade(s, -0.42, 0.43, 0, 0.16, z, w);
      s.wedge([[0.37, 0.045, 0.155, 0.2], [-0.35, 0.045, 0.155, 0.15], [-0.425, 0.1, 0.155, 0.3], [-0.43, 0.176, 0.155, ""], [0.4, 0.176, 0.155, 0.5], [0.455, 0.132, 0.155, 0.28]], 0.15);
      s.wedge([[0.4, 0.176, 0.155, ""], [-0.43, 0.176, 0.155, 0.35], [-0.405, 0.236, 0.15, 0.72], [-0.33, 0.264, 0.15, 0.78], [0.05, 0.264, 0.15, 0.62]], 0.42);
      fender(s, [[0.458, 0.118], [0.447, 0.152], [0.41, 0.18], [-0.4, 0.18], [-0.44, 0.163], [-0.455, 0.128]], 0.155, 0.248, 0.36, 0.24);
      // Bug: Kühler rechts, Fahrer links, Schwallbrett aus Holz, Haken, Licht
      const deck = (x, q, f) => s.on([x, 0.5, q], [0, -1, 0], f);
      deck(0.185, 0.072, () => s.louvre(0.16, 0.115, hi ? 6 : 4, 0.62));
      deck(0.13, -0.07, () => s.port(0.038, 0.85));
      for (const q of [-0.1, -0.068, -0.036]) deck(0.19, q, () => s.scope(0.5, 0.02, 0.016));
      deck(0.325, 0, () => s.c("ash").rep(3, (i) => s.slab((i - 1) * 0.027, 0, 0, 0.0245, 0.011, 0.27)).c("iron").both((e) => s.slab(0, 0, e * 0.09, 0.088, 0.0135, 0.01)));
      s.both((e) => s.at([0.405, 0.18, e * 0.205], () => s.beam(0.018, 0.45, 1)));
      for (const e of [-0.1, 0.1]) s.on([0.6, 0.15, e], [-1, 0, 0], () => s.shackle(1), DIR.y);
      // Rechts: Kiste, Kanister im Gestell, Plane
      s.at([0.24, 0.18, 0.203], () => s.chest(0.13, 0.044, 0.078, 0.6));
      for (const [i, x] of [0.105, 0.066, 0.027].entries()) s.at([x, 0.182, 0.203], () => s.can(i == 1 ? 0.5 : "can"));
      s.c("iron").slab(0.066, 0.18, 0.238, 0.124, 0.03, 0.005).slab(0.066, 0.18, 0.168, 0.124, 0.03, 0.005);
      s.at([-0.13, 0.18, 0.203], () => s.bale(0.21, 0.03, "x")).at([-0.33, 0.18, 0.203], () => s.chest(0.11, 0.04, 0.074, "can"));
      // Links: Auspuff mit Schutzblech, Spaten, Axt, Kiste
      s.at([0.0, 0.18, -0.205], () => s.muffler(0.22, 0.024)).c(0.4).slab(0.0, 0.184, -0.236, 0.15, 0.036, 0.005);
      s.at([0.24, 0.18, -0.203], () => s.chest(0.12, 0.036, 0.074, 0.6), PI);
      s.at([-0.26, 0.18, -0.222], () => s.spade(0.19)).at([-0.27, 0.18, -0.183], () => s.axe(0.15));
      s.c(0.55).both((e) => s.weld([[0.05, 0.2635, e * 0.15], [-0.33, 0.2635, e * 0.15]], 0.004, [0, 0.7, e * 0.7]).weld([[0.05, 0.2635, e * 0.15], [0.4, 0.176, e * 0.155]], 0.004, [0.2, 0.7, e * 0.7]));
      // Heck: Ersatzrad, Kanister, Rückleuchten
      s.pose([-0.418, 0.17, 0.045], [0, 0, -1], [-1, 0, 0], () => s.lathe(0, 0, 0, ["tyre", [0, 0.05], [0.006, 0.064], [0.028, 0.064], [0.036, 0.05], "wheel", [0.026, 0.043], [0.022, 0.022], [0.032, 0.018]], N(10), "y"));
      s.c("iron").slab(-0.44, 0.105, -0.075, 0.045, 0.006, 0.075, "").at([-0.44, 0.111, -0.058], () => s.can(0.5)).at([-0.44, 0.111, -0.095], () => s.can());
      s.c("#a5342a").both((e) => s.slab(-0.436, 0.176, e * 0.205, 0.012, 0.013, 0.022, "f"));
    });
    running(part, { z, w, roads: [-0.262, -0.127, 0.008, 0.143, 0.278], r: 0.064, drive: [0.387, 0.117, 0.044], idle: [-0.383, 0.1, 0.046], n: 46, dip: 0.024, cog: "wheel",
      road: (s) => s.disk(0.064, "wheel", { k: 6, w: 0.05, n: 8 }), wheel: (s) => s.disk(0.046, "wheel", { k: 0, holes: 5, w: 0.044, n: 7, rub: 0.08 }) });
    const tur = part("turret", { at: [-0.14, 0.265, 0], par: hull, mv: "aim" }, (s) => {
      // Wiege mit Drehzapfen, darüber der schwingende Oberturm mit langem Heck
      s.lathe(0, 0, 0, [0.3, [0, 0.118], [0.012, 0.116], 0.55, [0.02, 0.104], [0.044, 0.09]], N(12), "y");
      s.c(0.6).both((e) => s.slab(0.005, 0.016, e * 0.087, 0.15, 0.074, 0.032, "b", [0.62, 0.8]).c(0.75).lathe(0.005, 0.062, e * 0.098, [[0, 0.026], [0.008 * e, 0.026], [0.012 * e, 0.018]], N(8), "z").c(0.6));
      s.wedge([[0.165, 0.03, 0.058, 0.6], [0.176, 0.064, 0.062, 0.82], [0.09, 0.126, 0.068, 0.95], [-0.13, 0.132, 0.074, 0.9], [-0.215, 0.114, 0.07, 0.5], [-0.226, 0.054, 0.066, 0.3], [-0.1, 0.028, 0.072, 0.3]], 0.72);
      const top = (x, q, f) => s.on([x, 0.5, q], [0, -1, 0], f);
      s.c(0.7).both((e) => s.weld([[0.09, 0.1255, e * 0.068], [-0.13, 0.1315, e * 0.074], [-0.215, 0.1135, e * 0.07]], 0.0035, [0, 0.7, e * 0.7]));
      // Kommandant in der Kuppel, Luke des Ladeschützen mit MG
      top(-0.062, -0.034, () => {
        s.cupola(0.042, 0.022, 0.75, hi ? 5 : 0).c("pit").lathe(0, 0.0225, 0, [[0, 0.034]], N(8), "y");
        s.at([-0.004, 0.024, 0], () => (seat = s.spot()));
        s.pose([-0.047, 0.034, 0], [0.25, 0.968, 0], [-0.968, 0.25, 0], () => s.lathe(0, 0, 0, [0.9, [0, 0.036], [0.006, 0.034], [0.01, 0]], N(8), "y"));
      });
      top(-0.05, 0.042, () => s.port(0.026, 0.95));
      top(0.03, 0.036, () => s.gun50(0.82, 0));
      top(0.045, -0.034, () => s.scope(0.5, 0.026, 0.024));
      top(-0.17, 0.02, () => s.flap(0.05, 0.075, 0.95));
      // Nebelwerfer, Zusatzkisten am Heck, Bügel
      s.both((e) => s.at([0.075, 0.052, e * 0.088], () => (e > 0 ? s.smoke(3) : s.push().size(1, 1, -1).smoke(3).pop())));
      s.at([-0.238, 0.05, 0], () => s.bale(0.12, 0.022)).c("iron").both((e) => s.slab(-0.235, 0.046, e * 0.042, 0.04, 0.006, 0.006, ""));
      s.digits(37, -0.145, 0.088, 1, 0.042).digits(37, -0.145, 0.088, -1, 0.042);
      top(-0.185, -0.045, () => s.mount(0.5));
    });
    part("crew", { at: seat, par: tur, live: 1 }, (s) => crew(s, { look: 0.25 }));
    part("whip", { at: [-0.187, 0.13, -0.046], par: tur, mv: "whip" }, (s) => s.whip(0, 0, 0, 0.34, 0));
    const gun = part("gun", { at: [0.165, 0.062, 0], par: tur, mv: "recoil" }, (s) => {
      s.lathe(0, 0, 0, ["tarp2", [-0.02, 0.034], [0.012, 0.035], [0.02, 0.028], [0.031, 0.03], [0.042, 0.021], "iron", [0.05, 0.019]], N(8), "x", { open: 1 });
      s.lathe(0, 0, 0, [0.62, [0.045, 0.0165], [0.13, 0.0155], 0.5, [0.134, 0.0125], [0.37, 0.0112], "white", [0.385, 0.0112], "iron", [0.4, 0.0112],
        [0.402, 0.0185], [0.416, 0.0185], [0.42, 0.012], [0.43, 0.012], [0.434, 0.0195], [0.45, 0.0195], [0.45, 0.009], "pit", [0.42, 0.008], [0.42, 0]], N(7), "x", { open: 1 });
    });
    return { muz: [[gun, 0.45, 0, 0]] };
  };

  // Schwerer Panzer: breit, eckig, Doppelrohr, dicke Schürzen, Räumschild
  M.M = (part) => {
    const hi = fein(),
      z = 0.332,
      w = 0.13;
    const hull = part("hull", { mv: "hull" }, (s) => {
      shade(s, -0.56, 0.47, 0, 0.21, z, w);
      s.wedge([[0.44, 0.05, 0.255, 0.18], [-0.5, 0.05, 0.255, 0.12], [-0.575, 0.12, 0.255, 0.25], [-0.59, 0.238, 0.255, ""], [0.45, 0.238, 0.255, ""], [0.53, 0.185, 0.255, 0.3]], 0.12);
      // Bug zwischen den Ketten, darüber der breite Oberbau
      s.wedge([[0.53, 0.185, 0.255, ""], [0.45, 0.238, 0.255, ""], [0.26, 0.238, 0.255, ""], [0.24, 0.352, 0.255, 0.7]], 0.3);
      s.wedge([[0.3, 0.238, 0.405, ""], [-0.59, 0.238, 0.405, 0.3], [-0.565, 0.33, 0.372, 0.6], [-0.5, 0.352, 0.36, 0.72], [0.235, 0.352, 0.36, 0.55]], 0.4);
      fender(s, [[0.548, 0.118], [0.54, 0.165], [0.505, 0.205], [0.42, 0.232], [0.285, 0.238]], 0.255, 0.405, 0.34, 0.22);
      // Schürzen: fünf dicke Platten je Seite, verschraubt; die letzte ist dünn und ausgeschnitten
      s.both((e) => {
        for (let i = 0; i < 5; i++) {
          const x = 0.248 - i * 0.176,
            a = i == 4 ? 0.135 : 0.092;
          s.c([0.5, 0.42, 0.5, 0.42, "can"][i]).slab(x, a, e * 0.424, 0.166, 0.235 - a, i == 4 ? 0.014 : 0.026, "", [1, 0.8], [0, -e * 0.006]);
          if (hi) for (const q of [-0.06, 0.06]) s.c("iron").rivets([x + q, 0.212, e * 0.4365], [x + q, 0.118, e * 0.4375], 1, 0.0062, [0, 0, e]);
        }
      });
      // Räumschild: gewölbt, blanke Schneide, Warnstreifen an den Ecken
      const B = [[0.592, 0.012], [0.572, 0.05], [0.565, 0.1], [0.574, 0.155], [0.595, 0.195]];
      for (let i = 1; i < 5; i++) s.c(i == 1 ? "bright" : i == 4 ? "haz" : "iron").plate([[...B[i - 1], -0.4], [...B[i - 1], 0.4], [...B[i], 0.4], [...B[i], -0.4]], [1, i > 2 ? 0.4 : -0.2, 0]);
      for (let i = 1; i < 5; i++) s.c(0.2).plate([[B[i - 1][0] - 0.016, B[i - 1][1], -0.4], [B[i - 1][0] - 0.016, B[i - 1][1], 0.4], [B[i][0] - 0.016, B[i][1], 0.4], [B[i][0] - 0.016, B[i][1], -0.4]], DIR["-x"]);
      s.plate([[B[4][0], B[4][1], -0.4], [B[4][0], B[4][1], 0.4], [B[4][0] - 0.016, B[4][1], 0.4], [B[4][0] - 0.016, B[4][1], -0.4]], DIR.y);
      s.both((e) => {
        s.c("haz").side([...B.map(([x, y]) => [x + 0.002, y]), ...B.map(([x, y]) => [x - 0.05, y * 0.86 + 0.012]).reverse()], e > 0 ? 0.392 : -0.402, e > 0 ? 0.402 : -0.392);
        s.c("iron").tube([[0.545, 0.08, e * 0.2], [0.4, 0.115, e * 0.243]], 0.017, hi ? 6 : 4).tube([[0.548, 0.152, e * 0.13], [0.49, 0.2, e * 0.13]], 0.011, 5);
        if (hi) for (let i = 0; i < 4; i++) s.c("pit").plate([[0.5978, 0.194, e * (0.13 + i * 0.07)], [0.5978, 0.194, e * (0.155 + i * 0.07)], [0.5768, 0.1565, e * (0.135 + i * 0.07)], [0.5768, 0.1565, e * (0.11 + i * 0.07)]], [1, -0.5, 0]);
      });
      // Bugplatte: Reserveglieder in zwei Reihen, Licht, Fahrerluke mit Winkelspiegeln
      const deck = (x, q, f) => s.on([x, 0.7, q], [0, -1, 0], f);
      for (const q of [-0.13, 0.13]) deck(0.36, q, () => s.at([0, 0, 0], () => s.links(hi ? 5 : 3, 0.085, 0.036), PI / 2));
      s.both((e) => s.at([0.43, 0.231, e * 0.335], () => s.beam(0.021, 0.45)));
      s.at([0.155, 0.352, 0], () => s.port(0.048, 0.85, 6));
      for (const q of [-0.045, 0, 0.045]) s.at([0.218, 0.352, q], () => s.scope(0.55, 0.024, 0.02), q * -8);
      s.c(0.5).both((e) => s.coaming([[0.222, 0.352, e * 0.07], [0.2, 0.352, e * 0.34]], 0.018, 0.007));
      // Seiten: Kisten vorn, dicke Auspuffrohre am Heck, Werkzeug
      s.both((e) => s.at([0.12, 0.352, e * 0.31], () => s.chest(0.13, 0.034, 0.075, 0.6), e > 0 ? 0 : PI));
      s.at([-0.32, 0.352, 0.325], () => s.spade(0.2)).at([-0.32, 0.352, -0.32], () => s.axe(0.16));
      // Schleppseil und Haltegriffe an den Flanken
      s.both((e) => {
        s.rope([[0.235, 0.268, e * 0.402], [0.12, 0.302, e * 0.393], [-0.1, 0.306, e * 0.391], [-0.32, 0.302, e * 0.393], [-0.46, 0.27, e * 0.401]], 0.0065);
        for (const x of [0.06, -0.24]) s.c("iron").slab(x, 0.293, e * 0.392, 0.012, 0.024, 0.02, "");
      });
      s.at([-0.445, 0.352, 0], () => s.louvre(0.14, 0.36, hi ? 7 : 4, 0.62));
      s.at([-0.565, 0.255, 0.115], () => s.keg(0.2, 0.05, "can")).at([-0.565, 0.255, -0.115], () => s.bale(0.2, 0.046, "z", "tarp2", 6));
      s.both((e) => s.lathe(-0.53, 0.3, e * 0.31, ["hot", [0, 0.036], [0.1, 0.036], [0.112, 0.029], [0.112, 0.023], "pit", [0.09, 0.02], [0.09, 0]], N(8), "y"));
      s.c(0.55).both((e) => s.weld([[0.235, 0.3515, e * 0.36], [-0.5, 0.3515, e * 0.36]], 0.005, [0, 0.8, e * 0.6]).weld([[0.24, 0.3515, e * 0.255], [0.45, 0.2375, e * 0.255]], 0.005, [0.5, 0.8, 0]));
    });
    running(part, { z, w, roads: [-0.4, -0.253, -0.106, 0.041, 0.188, 0.335], r: 0.068, drive: [-0.508, 0.135, 0.056], idle: [0.462, 0.13, 0.054], n: 46, dip: 0.02, cog: "wheel",
      road: (s) => s.disk(0.068, "wheel", { k: 0, holes: 0, w: 0.09, n: 8, rub: 0.14 }), wheel: (s) => s.disk(0.054, "wheel", { k: 0, w: 0.08, n: 7, rub: 0.06 }) });
    const tur = part("turret", { at: [-0.075, 0.354, 0], par: hull, mv: "aim" }, (s) => {
      const top = (x, q, f, y) => s.on([x, 0.6, q], [0, -1, 0], f);
      s.lathe(0, 0, 0, [0.25, [0, 0.215], [0.012, 0.212]], N(12), "y", { open: 1 });
      // Keilförmige Front, breite Flanken, Heck mit Gegengewicht
      s.c(0.62).ext([[0.265, 0.1], [0.18, 0.205], [-0.1, 0.235], [-0.31, 0.19], [-0.31, -0.19], [-0.1, -0.235], [0.18, -0.205], [0.265, -0.1]], 0.012, 0.155, { top: [0.86, 0.78] });
      // Vorgesetzte Panzerplatten mit Luftspalt
      s.both((e) => {
        for (const [a, b, c, d] of [[0.262, 0.118, 0.19, 0.206], [0.162, 0.218, 0.03, 0.234], [0.012, 0.236, -0.092, 0.25]]) {
          const u = unitv([d - b, 0, a - c]),
            P = (x, q, y, o) => [x * (1 - y * 0.45) + u[0] * o, 0.026 + y, e * (q * (1 - y * 1.1) + u[2] * o)];
          s.c(0.5).shell([[P(a, b, 0, 0.012), P(c, d, 0, 0.012), P(c, d, 0.095, 0.012), P(a, b, 0.095, 0.012)], [P(a, b, 0, 0.036), P(c, d, 0, 0.036), P(c, d, 0.095, 0.03), P(a, b, 0.095, 0.03)]], { cap: [0, 1] });
        }
      });
      s.digits(505, -0.19, 0.082, 1, 0.056).digits(505, -0.19, 0.082, -1, 0.056);
      // Kommandantenkuppel, Luke mit schwerem MG, Rundblickfernrohr, Lüfter
      top(-0.09, 0.085, () => s.cupola(0.066, 0.036, 0.72, hi ? 7 : 4).at([0, 0.035, 0], () => s.port(0.046, 0.95, 6)));
      top(-0.1, -0.085, () => s.port(0.048, 0.92, 6));
      top(-0.015, -0.09, () => s.lathe(0, 0, 0, ["iron", [0, 0.018], [0.014, 0.01], [0.034, 0.009]], 6, "y", { open: 1 }).at([0, 0.032, 0], () => s.gun50(1.15)));
      top(0.09, 0.085, () => s.c(0.55).slab(0, 0, 0, 0.042, 0.04, 0.046, "b", [0.8, 0.86]).c("opt").plate([[0.0205, 0.012, -0.015], [0.0205, 0.012, 0.015], [0.0182, 0.031, 0.015], [0.0182, 0.031, -0.015]], DIR.x));
      top(0.075, -0.02, () => s.lathe(0, 0, 0, [0.5, [0, 0.036], [0.012, 0.035], [0.022, 0.026], [0.027, 0]], N(8), "y"));
      s.c(0.7).weld([[0.21, 0.1565, -0.075], [0.15, 0.1565, -0.155], [-0.085, 0.1565, -0.18]], 0.0045).weld([[0.21, 0.1565, 0.075], [0.15, 0.1565, 0.155], [-0.085, 0.1565, 0.18]], 0.0045);
      // Nebelwerfer, Heckkorb mit Gepäck, zwei Antennenfüße
      s.both((e) => s.push().size(1, 1, e).at([-0.215, 0.115, 0.196], () => s.smoke(3, 0.0125)).pop());
      s.c("iron").slab(-0.352, 0.03, 0, 0.09, 0.006, 0.34).tube([[-0.31, 0.092, -0.165], [-0.395, 0.092, -0.165], [-0.395, 0.092, 0.165], [-0.31, 0.092, 0.165]], 0.0045, 4);
      for (const q of hi ? [-0.165, -0.083, 0, 0.083, 0.165] : [-0.165, 0.165]) s.bar([-0.395, 0.034, q], [-0.395, 0.092, q], 0.0035, 3);
      s.at([-0.35, 0.036, 0.07], () => s.bale(0.18, 0.034)).at([-0.352, 0.036, -0.055], () => s.can(0.5)).at([-0.352, 0.036, -0.093], () => s.can());
      s.c("can").slab(-0.352, 0.036, -0.14, 0.07, 0.05, 0.045, "b");
      top(-0.245, 0.115, () => s.mount(0.5));
    });
    part("whip", { at: [-0.245, 0.17, 0.115], par: tur, mv: "whip" }, (s) => s.whip(0, 0, 0, 0.32, 0));
    const gun = part("guns", { at: [0.25, 0.082, 0], par: tur, mv: "recoil" }, (s) => {
      // Gemeinsame Blende, zwei schwere Rohre
      s.shell([[-0.05, 0.05, 0.125], [0.025, 0.052, 0.122], [0.055, 0.034, 0.1]].map(([x, h, q]) => [[x, -h, -q], [x, -h, q], [x, h * 0.4, q * 1.04], [x, h, q * 0.86], [x, h, -q * 0.86], [x, h * 0.4, -q * 1.04]]), { cap: [0, 1], paint: () => 0.5 });
      s.both((e) => s.lathe(0, 0, e * 0.062, ["tarp2", [0.04, 0.043], [0.058, 0.044], [0.066, 0.037], [0.082, 0.037], 0.6, [0.086, 0.0285], [0.2, 0.0265], 0.45, [0.206, 0.034], [0.262, 0.034], [0.27, 0.0255], 0.6, [0.352, 0.0245], "white", [0.366, 0.0245], "iron", [0.38, 0.0245],
        [0.384, 0.038], [0.448, 0.036], [0.452, 0.019], "pit", [0.41, 0.017], [0.41, 0]], N(8), "x", { open: 1 }));
      if (hi) s.both((e) => s.both((k) => { for (const x of [0.4, 0.428]) s.c("pit").slab(x, -0.012, e * 0.062 + k * 0.0375, 0.012, 0.024, 0.002, ""); }));
    });
    return { muz: [[gun, 0.45, 0, 0.062], [gun, 0.45, 0, -0.062]] };
  };

  // Panzerjäger: kein Turm, flacher Keil mit sehr langem Rohr, Tarnnetz über der Flanke
  M.J = (part) => {
    const hi = fein(),
      z = 0.238,
      w = 0.1;
    const hull = part("hull", { mv: "hull" }, (s) => {
      shade(s, -0.57, 0.35, 0, 0.18, z, w);
      s.wedge([[0.3, 0.05, 0.18, 0.2], [-0.47, 0.05, 0.18, 0.15], [-0.565, 0.11, 0.18, 0.3], [-0.58, 0.205, 0.18, ""], [0.32, 0.205, 0.18, 0.55], [0.39, 0.155, 0.18, 0.28]], 0.14);
      // Kasematte mit schrägen Wänden, dahinter das Motordeck
      s.c(0.62).slab(-0.055, 0.205, 0, 0.69, 0.168, 0.57, "b", [0.55, 0.59], [-0.065, 0]);
      s.wedge([[-0.36, 0.205, 0.285, ""], [-0.605, 0.205, 0.285, 0.3], [-0.588, 0.262, 0.25, 0.62], [-0.36, 0.262, 0.25, ""]], 0.42);
      fender(s, [[0.398, 0.115], [0.39, 0.158], [0.352, 0.192], [0.29, 0.206], [-0.58, 0.206], [-0.612, 0.17]], 0.18, 0.3, 0.36, 0.24);
      const roof = (x, q, f) => s.on([x, 0.7, q], [0, -1, 0], f);
      // Schürzen an einer Schiene, eine verbeult, eine ersetzt
      s.both((e) => {
        s.c("iron").tube([[0.25, 0.194, e * 0.312], [-0.54, 0.194, e * 0.312]], 0.0045, 3);
        for (let i = 0; i < 5; i++) {
          if (e > 0 && i == 3) continue;
          const x = 0.17 - i * 0.157,
            t = [0.006, -0.012, 0.004, 0.02, -0.006][i] * e;
          s.c([0.5, 0.4, "can", 0.45, 0.5][(i + (e > 0 ? 0 : 2)) % 5]).slab(x, 0.082, e * (0.316 + abs(t)), 0.15, 0.112, 0.007, "", [1, 1], [0, -t]);
        }
      });
      // Bug: Reserveglieder, Haken, Licht, Optik des Fahrers
      s.at([0.352, 0.183, 0], () => s.push().turn("z", -0.62).at([0, 0, 0], () => s.links(hi ? 5 : 3, 0.07, 0.036), PI / 2).pop());
      for (const q of [-0.13, 0.13]) s.on([0.7, 0.13, q], [-1, 0, 0], () => s.shackle(1), DIR.y);
      s.at([0.345, 0.195, -0.24], () => s.beam(0.021, 0.45, 1));
      s.on([0.5, 0.29, -0.13], [-1, 0, 0], () => s.c(0.45).slab(0, 0, 0, 0.018, 0.016, 0.062, "b", [0.6, 0.9]).c("opt").slab(0.0095, 0.002, 0, 0.002, 0.009, 0.046, ""));
      s.on([0.5, 0.275, 0.17], [-1, 0, 0], () => s.lathe(0, 0, 0, [0.5, [0, 0.027], [0.008, 0.025], [0.016, 0.014]], N(7), "y").c("gun").tube([[0, 0.01, 0], [0.018, 0.06, 0]], 0.0052, 5));
      // Dach: Kuppel, offene Luke mit Scherenfernrohr, MG mit Schild, Lüfter
      roof(-0.22, 0.07, () => s.cupola(0.054, 0.024, 0.8, hi ? 6 : 4).at([0, 0.0235, 0], () => s.port(0.038, 0.98)));
      roof(-0.13, -0.075, () => {
        s.lathe(0, 0, 0, [0.6, [0, 0.05], [0.012, 0.047], [0.012, 0.037], "pit", [0.003, 0.037], [0.003, 0]], N(9), "y");
        s.pose([-0.052, 0.022, 0], [0.2, 0.98, 0], [-0.98, 0.2, 0], () => s.lathe(0, 0, 0, [0.85, [0, 0.04], [0.006, 0.038], [0.01, 0]], N(9), "y"));
        s.c("gun").both((e) => s.tube([[0.008, -0.01, e * 0.006], [0.01, 0.034, e * 0.016], [0.012, 0.092, e * 0.022]], 0.0062, 5).slab(0.017, 0.084, e * 0.022, 0.016, 0.014, 0.014, "").c("opt").slab(0.0258, 0.0865, e * 0.022, 0.002, 0.009, 0.0095, "").c("gun"));
        s.slab(0.008, 0.024, 0, 0.012, 0.01, 0.034, "");
      });
      roof(-0.262, -0.075, () => s.gun50(0.95));
      roof(-0.04, 0.05, () => s.lathe(0, 0, 0, [0.7, [0, 0.03], [0.01, 0.028], [0.019, 0]], N(7), "y"));
      roof(-0.02, -0.05, () => s.scope(0.6, 0.026, 0.02));
      s.c(0.75).both((e) => s.weld([[0.066, 0.373, e * 0.166], [-0.308, 0.373, e * 0.166]], 0.0045, [0, 0.7, e * 0.6]));
      // Motordeck: Gitter, Kisten, Laufrolle als Ersatz, Balken, Auspuff
      s.at([-0.485, 0.262, 0], () => s.louvre(0.15, 0.26, hi ? 7 : 4, 0.6));
      s.pose([-0.372, 0.31, 0.125], [0, 1, 0], [-1, 0, 0], () => s.lathe(0, 0, 0, ["tyre", [0, 0.058], [0.022, 0.056], [0.023, 0.049], "wheel", [0.012, 0.042], [0.012, 0.02], [0.024, 0.016]], N(9), "y"));
      s.at([-0.41, 0.262, -0.06], () => s.chest(0.08, 0.05, 0.13, "can"), PI);
      s.at([-0.54, 0.206, 0.265], () => s.muffler(0.13, 0.022));
      s.at([-0.609, 0.15, -0.01], () => s.log(0.4, 0.022)).c("iron").both((e) => s.slab(-0.6, 0.144, e * 0.12, 0.054, 0.006, 0.01, "").slab(-0.609, 0.148, e * 0.12, 0.05, 0.05, 0.008, "br"));
      // Links: Werkzeug und Kanister auf der Abdeckung
      s.at([-0.5, 0.206, -0.268], () => s.can()).at([-0.46, 0.206, -0.268], () => s.can(0.5));
      s.pose([0.0, 0.29, -0.226], [1, 0, 0], unitv([0, 0.575, -0.818]), () => s.at([0.07, 0.002, 0.024], () => s.spade(0.2)).at([0.05, 0.002, -0.014], () => s.axe(0.16)));
      s.digits(71, -0.2, 0.31, -1, 0.062);
      // Tarnnetz: vom Dach über die rechte Schräge
      s.netting((u, v) => {
        const a = Math.min(1, v / 0.32),
          b = Math.max(0, (v - 0.32) / 0.68),
          wob = sin(u * 9) * 0.006 * b;
        return [mix(0.06, -0.3, u) + (0.5 - u) * 0.16 * b + sin(v * 7) * 0.008, 0.38 - b * 0.142 + wob, mix(0.095, 0.176, a) + b * 0.1 + (b > 0.9 ? 0.012 : 0) + wob];
      }, hi ? 10 : 7, hi ? 6 : 4, 110);
    });
    running(part, { z, w, roads: [-0.432, -0.286, -0.14, 0.006, 0.152], r: 0.067, drive: [-0.522, 0.122, 0.048], idle: [0.288, 0.118, 0.05], n: 46, dip: 0.022, cog: "wheel",
      road: (s) => s.disk(0.067, "wheel", { k: 0, holes: 6, w: 0.06, n: 9 }), wheel: (s) => s.disk(0.05, "wheel", { k: 5, w: 0.05, n: 7, rub: 0.06 }) });
    const gun = part("gun", { at: [0.126, 0.282, 0], par: hull, mv: "recoil" }, (s) => {
      // Gussblende, langes Rohr mit Abschussringen, Tarnstreifen, Doppelkammerbremse
      s.lathe(0, 0, 0, [0.5, [-0.05, 0.074], [0.0, 0.082], [0.035, 0.074], [0.066, 0.05], [0.09, 0.0385], [0.112, 0.036]], N(10), "x", { open: 1 });
      s.lathe(0, 0, 0, [0.62, [0.108, 0.026], [0.245, 0.0235], 0.5, [0.25, 0.0195], [0.35, 0.0182], "white", [0.352, 0.0185], [0.36, 0.0185], 0.5, [0.36, 0.018], [0.368, 0.018], "white", [0.368, 0.0184], [0.376, 0.0184], 0.5, [0.376, 0.0178],
        [0.428, 0.0174], "iron", [0.429, 0.019], [0.435, 0.03], [0.444, 0.03], [0.449, 0.02], [0.46, 0.02], [0.465, 0.031], [0.482, 0.0315], [0.487, 0.026], [0.487, 0.013], "pit", [0.45, 0.012], [0.45, 0]], N(8), "x", { open: 1 });
      s.netting((u, v) => [0.125 + u * 0.115, cos(v * 5 + 0.6) * 0.031 - u * 0.002, sin(v * 5 + 0.6) * 0.031], hi ? 4 : 3, hi ? 7 : 5, 34);
    });
    return { muz: [[gun, 0.487, 0, 0]] };
  };
  // Artillerie: lange, steile Haubitze auf offener Plattform, Erdsporn am Heck
  M.A = (part) => {
    const hi = fein(),
      z = 0.222,
      w = 0.098,
      tilt = 0.5;
    let seat;
    const hull = part("hull", { mv: "hull" }, (s) => {
      shade(s, -0.5, 0.42, 0, 0.17, z, w);
      s.wedge([[0.37, 0.05, 0.168, 0.2], [-0.42, 0.05, 0.168, 0.15], [-0.5, 0.1, 0.168, 0.3], [-0.505, 0.19, 0.168, ""], [0.39, 0.19, 0.168, 0.55], [0.445, 0.145, 0.168, 0.28]], 0.14);
      // Vorbau mit Fahrer und Motor, dahinter die Plattform mit Bohlen
      s.wedge([[0.39, 0.19, 0.168, ""], [0.02, 0.19, 0.168, 0.4], [0.035, 0.302, 0.156, 0.78], [0.27, 0.29, 0.156, 0.62]], 0.45);
      fender(s, [[0.456, 0.122], [0.445, 0.162], [0.405, 0.192], [-0.47, 0.198], [-0.508, 0.18], [-0.52, 0.142]], 0.168, 0.274, 0.36, 0.24);
      s.c(0.25).slab(-0.24, 0.188, 0, 0.52, 0.01, 0.336, "b");
      s.c("ash").rep(hi ? 9 : 6, (i) => s.slab(-0.465 + i * (hi ? 0.0535 : 0.0855), 0.198, 0, hi ? 0.049 : 0.08, 0.008, 0.33, "b"));
      const top = (x, q, f) => s.on([x, 0.6, q], [0, -1, 0], f);
      // Fahrer schaut heraus, Deckel nach vorn geklappt; Gitter, Klappe, Werkzeug
      top(0.13, 0.085, () => {
        s.lathe(0, 0, 0, [0.6, [0, 0.052], [0.012, 0.049], [0.012, 0.04], "pit", [0.003, 0.04], [0.003, 0]], N(8), "y");
        s.at([-0.004, 0.0, 0], () => (seat = s.spot()));
        s.pose([-0.05, 0.028, 0], [0.25, 0.968, 0], [-0.968, 0.25, 0], () => s.lathe(0, 0, 0, [0.9, [0, 0.042], [0.006, 0.04], [0.01, 0]], N(8), "y"));
      });
      for (const q of [0.05, 0.085, 0.12]) top(0.21, q, () => s.scope(0.5, 0.02, 0.016));
      top(0.15, -0.075, () => s.louvre(0.15, 0.13, hi ? 6 : 4, 0.68));
      s.at([0.335, 0.243, 0.0], () => s.push().turn("z", -0.695).at([0, 0, 0], () => s.links(hi ? 5 : 3, 0.07, 0.036), PI / 2).pop());
      s.both((e) => {
        s.at([0.415, 0.19, e * 0.222], () => s.beam(0.021, 0.5));
        s.on([0.8, 0.165, e * 0.11], [-1, 0, 0], () => s.shackle(1), DIR.y);
        s.c("#a5342a").slab(-0.512, 0.166, e * 0.24, 0.012, 0.016, 0.026, "f");
        // Niedrige Klappwände an der Plattform mit Griffen und Scharnieren
        s.c(0.72).slab(-0.235, 0.2, e * 0.262, 0.44, 0.078, 0.01, "", [0.97, 1], [0, e * 0.014]);
        if (hi) for (const x of [-0.4, -0.235, -0.07]) s.c("iron").slab(x, 0.198, e * 0.269, 0.034, 0.018, 0.008, "").c(0.55).slab(x + 0.08, 0.202, e * 0.27, 0.01, 0.07, 0.006, "i", [1, 1], [0, e * 0.012]);
      });
      s.at([0.29, 0.19, -0.222], () => s.chest(0.13, 0.044, 0.08, 0.6), PI).at([0.16, 0.19, -0.224], () => s.muffler(0.12, 0.022));
      s.at([0.27, 0.19, 0.24], () => s.spade(0.18)).at([0.1, 0.194, 0.222], () => s.chest(0.12, 0.05, 0.078, "can"));
      s.digits(64, -0.237, 0.241, 1, 0.044).digits(64, -0.237, 0.241, -1, 0.044);
      // Erdsporn: zwei Arme, Schaufel mit Zähnen, Zylinder
      s.both((e) => {
        s.c("iron").side([[-0.485, 0.115], [-0.49, 0.17], [-0.545, 0.15], [-0.612, 0.09], [-0.6, 0.05]], e > 0 ? 0.118 : -0.138, e > 0 ? 0.138 : -0.118);
        s.c(0.45).tube([[-0.505, 0.178, e * 0.07], [-0.56, 0.128, e * 0.07]], 0.012, 5).c("bright").tube([[-0.56, 0.128, e * 0.07], [-0.598, 0.094, e * 0.07]], 0.007, 5);
      });
      const D = [[-0.592, 0.118], [-0.606, 0.08], [-0.612, 0.045], [-0.6, 0.018]];
      for (let i = 1; i < 4; i++) s.c([0, 0.6, 0.45, "bright"][i]).shell([-0.21, 0.21].map((q) => [[...D[i - 1], q], [...D[i], q], [D[i][0] - 0.014, D[i][1], q], [D[i - 1][0] - 0.014, D[i - 1][1], q]]), { paint: () => [0, "haz", 0.45, "bright"][i] });
      // Bereitgestellte Munition links, Kartuschen und Kiste rechts
      s.c(0.4).slab(-0.44, 0.206, -0.19, 0.12, 0.03, 0.07, "b");
      for (const [x, q] of [[-0.475, -0.175], [-0.44, -0.175], [-0.405, -0.175], [-0.457, -0.205], [-0.422, -0.205]].slice(0, hi ? 5 : 2)) s.lathe(x, 0.208, q, ["brass", [0, 0.0155], [0.055, 0.0155], "olive", [0.057, 0.0145], [0.085, 0.0135], [0.108, 0.006], [0.114, 0]], hi ? 8 : 5, "y");
      s.at([-0.05, 0.206, 0.2], () => s.chest(0.12, 0.05, 0.07, "ash"));
      if (hi) for (const x of [-0.42]) s.lathe(x, 0.228, 0.205, ["can", [-0.04, 0.019], [0.03, 0.019], "brass", [0.032, 0.0175], [0.04, 0.0175]], hi ? 8 : 5, "z", { both: 1 });
      top(0.07, -0.13, () => s.mount(0.5));
    });
    part("crew", { par: hull, live: 1 }, (s) => {
      s.at(seat, () => crew(s, { look: -0.15 }));
      // Ladeschütze steht bereit, eine Granate im Arm
      s.at([-0.37, 0.206, 0.09], () => {
        s.both((e) => s.limb(["trouser", [0, 0.125, e * 0.017, 0.019], [0.006, 0.066, e * 0.02, 0.0145], "boot", [0, 0.042, e * 0.021, 0.013], [0, 0.004, e * 0.022, 0.0115], [0.02, 0.004, e * 0.024, 0.009]], 5));
        s.at([0, 0.142, 0], () => crew(s, { hat: "helm", v: 0.92, coat: 0.55, lite: 1, hands: [[0.042, 0.0, -0.024], [0.042, 0.006, 0.03]] }));
        s.push().move(0.05, 0.142, -0.05).turn("y", 0.35).lathe(0, 0, 0, ["brass", [-0.02, 0.0135], [0.045, 0.0135], "olive", [0.048, 0.0135], [0.075, 0.011], [0.1, 0]], hi ? 8 : 5, "z", { both: 1 }).pop();
      }, -0.5);
    });
    running(part, { z, w, roads: [-0.35, -0.208, -0.066, 0.076, 0.218], r: 0.064, drive: [0.378, 0.124, 0.048], idle: [-0.446, 0.112, 0.048], n: 46, dip: 0.022, cog: "wheel",
      road: (s) => s.disk(0.064, "wheel", { k: 0, holes: hi ? 5 : 0, w: 0.06, n: 8 }), wheel: (s) => s.disk(0.048, "wheel", { k: 0, holes: 5, w: 0.05, n: 7, rub: 0.07 }) });
    const tur = part("mount", { at: [-0.2, 0.206, 0], par: hull, mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["iron", [0, 0.128], [0.012, 0.126], 0.4, [0.016, 0.114], [0.026, 0.11]], N(11), "y");
      // Wangen der Lafette, Schild aus vier Platten mit Sehklappe und Streben
      s.both((e) => {
        s.c(0.55).side([[-0.1, 0.024], [0.1, 0.024], [0.07, 0.19], [0.0, 0.215], [-0.06, 0.18]], e > 0 ? 0.056 : -0.076, e > 0 ? 0.076 : -0.056);
        s.lathe(0, 0.165, e * 0.078, ["iron", [0, 0.032], [e * 0.012, 0.029]], N(7), "z");
        const P = (x, y, q, d) => [x - d - (y - 0.02) * 0.12, y, e * q];
        for (const [a, b, h, x0, x1] of [[0.05, 0.135, 0.3, 0.118, 0.112], [0.137, 0.215, 0.272, 0.112, 0.078]]) s.c(0.78).shell([0, 0.009].map((d) => [P(x0, 0.03, a, d), P(x1, 0.03, b, d), P(x1, b > 0.2 ? h - 0.05 : h - 0.018, b, d), P(x0, h, a, d)]), { paint: (i) => (i < 0 ? 0.85 : 0.5) });
        s.c(0.42).slab(0.106, 0.15, e * 0.1, 0.012, 0.034, 0.05, "", [1, 1], [-0.004, 0]).c("pit").slab(0.112, 0.16, e * 0.1, 0.004, 0.008, 0.036, "");
        s.c("iron").tube([[0.092, 0.2, e * 0.17], [-0.01, 0.06, e * 0.08]], 0.005, 4);
        if (hi) s.lathe(-0.035, 0.1, e * 0.082, ["iron", [0, 0.026], [e * 0.006, 0.026], [e * 0.006, 0.019], [0, 0.019]], N(7), "z", { open: 1 }).c("iron").bar([-0.035, 0.1, e * 0.066], [-0.035, 0.1, e * 0.088], 0.005, 4);
      });
      // Richtschütze auf seinem Sitz, Rundblickfernrohr
      s.c("iron").tube([[-0.05, 0.02, -0.12], [-0.06, 0.05, -0.12]], 0.007, 4).c("leather").slab(-0.062, 0.05, -0.12, 0.05, 0.01, 0.05, "");
      s.c("iron").bar([0.02, 0.16, -0.082], [0.02, 0.215, -0.082], 0.006, 5).c("gun").slab(0.024, 0.21, -0.082, 0.026, 0.018, 0.018, "").c("opt").slab(0.0375, 0.213, -0.082, 0.002, 0.012, 0.012, "");
    });
    part("gunner", { par: tur, live: 1 }, (s) => {
      s.at([-0.062, 0.092, -0.12], () => crew(s, { hat: "helm", v: 0.92, coat: 0.55, lite: 1, hands: [[0.042, 0.004, -0.02], [0.038, 0.008, 0.03]] }));
      s.both((e) => s.limb(["trouser", [-0.05, 0.07, -0.12 + e * 0.016, 0.017], [-0.002, 0.066, -0.12 + e * 0.02, 0.0135], "boot", [0.0, 0.03, -0.12 + e * 0.02, 0.012], [0.004, 0.018, -0.12 + e * 0.02, 0.01]], 5));
    });
    const gun = part("gun", { at: [0, 0.165, 0], par: tur, mv: "recoil", ax: [cos(tilt), sin(tilt), 0], sp: 0.065, elev: [tilt, 1, tilt] }, (s) => {
      s.turn("z", tilt);
      // Verschluss mit Keil und Ladeschale, Wiege, zwei Bremszylinder
      s.c("gun").slab(-0.09, -0.044, 0, 0.13, 0.088, 0.088, "", [0.94, 0.9]).c("iron").slab(-0.157, -0.03, 0, 0.01, 0.06, 0.064, "f").c("pit").plate(ring("x", 0, 0, 0, 0.022, -0.1625, hi ? 9 : 6), DIR["-x"]);
      s.c("iron").tube([[-0.13, 0.03, 0.048], [-0.15, 0.03, 0.07], [-0.19, 0.012, 0.07]], 0.005, 4);
      s.c(0.5).slab(0.09, -0.078, 0, 0.32, 0.034, 0.062, "", [0.98, 0.9]);
      for (const [y, r, l] of [[0.054, 0.02, 0.27], [-0.05, 0.016, 0.31]]) s.lathe(0, y, 0, [0.62, [-0.1, r * 0.8], [-0.095, r], [l - 0.02, r], "iron", [l - 0.018, r * 1.12], [l, r * 1.12], "bright", [l, r * 0.55], [l + 0.045, r * 0.55]], N(6), "x", { both: 1 });
      // Rohr in Stufen, weißer Ring, Mündungsbremse mit drei Kammern
      s.lathe(-0.07, 0, 0, [0.62, [0, 0.046], [0.27, 0.0435], [0.285, 0.036], 0.5, [0.29, 0.0335], [0.48, 0.0305], "white", [0.482, 0.031], [0.52, 0.0305], 0.5, [0.522, 0.0298], [0.7, 0.0275],
        "iron", [0.704, 0.044], [0.732, 0.047], [0.736, 0.031], [0.75, 0.031], [0.754, 0.047], [0.78, 0.049], [0.784, 0.031], [0.794, 0.031], [0.798, 0.045], [0.812, 0.044], [0.812, 0.023], "pit", [0.77, 0.021], [0.77, 0]], N(9), "x", { open: 1 });
      s.c("tarp2").slab(0.215, 0.032, 0, 0.02, 0.012, 0.05, "").c("iron").slab(0.215, -0.05, 0, 0.022, 0.09, 0.012, "t");
    });
    part("whip", { at: [0.07, 0.302, -0.13], par: hull, mv: "whip" }, (s) => s.whip(0, 0, 0, 0.26, 0));
    return { muz: [[gun, 0.74 * cos(tilt), 0.74 * sin(tilt), 0]] };
  };

  // Brückenleger: gefaltete Scherenbrücke, von oben eine breite Leiter
  M.B = (part) => {
    const hi = fein(),
      z = 0.222,
      w = 0.104;
    let seat;
    const hull = part("hull", { mv: "hull" }, (s) => {
      shade(s, -0.48, 0.46, 0, 0.17, z, w);
      s.wedge([[0.41, 0.05, 0.166, 0.2], [-0.41, 0.05, 0.166, 0.15], [-0.485, 0.105, 0.166, 0.3], [-0.495, 0.195, 0.166, ""], [0.42, 0.195, 0.166, 0.5], [0.485, 0.145, 0.166, 0.28]], 0.14);
      s.wedge([[0.42, 0.195, 0.166, ""], [-0.495, 0.195, 0.166, 0.4], [-0.47, 0.262, 0.16, 0.66], [0.28, 0.262, 0.16, 0.58]], 0.42);
      fender(s, [[0.492, 0.122], [0.482, 0.165], [0.44, 0.192], [-0.46, 0.198], [-0.5, 0.18], [-0.512, 0.142]], 0.166, 0.276, 0.36, 0.24);
      const top = (x, q, f) => s.on([x, 0.3, q], [0, -1, 0], f);
      // Kommandant schaut zwischen den Spuren heraus
      top(0.02, 0, () => {
        s.cupola(0.06, 0.03, 0.75, hi ? 6 : 3).c("pit").lathe(0, 0.0305, 0, [[0, 0.05]], N(8), "y");
        s.at([0, 0.05, 0], () => (seat = s.spot()));
      });
      top(0.16, 0.0, () => s.port(0.045, 0.85, 7));
      for (const q of [-0.045, 0, 0.045]) top(0.225, q, () => s.scope(0.5, 0.022, 0.018));
      top(-0.34, 0, () => s.louvre(0.16, 0.24, hi ? 7 : 4, 0.62));
      top(-0.17, 0.06, () => s.flap(0.09, 0.08, 0.76));
      s.at([0.353, 0.231, 0], () => s.push().turn("z", -0.445).at([0, 0, 0], () => s.links(hi ? 5 : 3, 0.07, 0.036), PI / 2).pop());
      s.both((e) => {
        s.at([0.445, 0.194, e * 0.22], () => s.beam(0.02, 0.5, 1));
        s.on([0.8, 0.165, e * 0.12], [-1, 0, 0], () => s.shackle(1), DIR.y);
        s.at([0.26, 0.196, e * 0.22], () => s.chest(0.16, 0.05, 0.084, 0.6), e > 0 ? 0 : PI);
        s.c("#a5342a").slab(-0.504, 0.166, e * 0.24, 0.012, 0.016, 0.026, "f");
        // Stützböcke der Brücke
        s.c("haz").side([[-0.44, 0.262], [-0.36, 0.262], [-0.38, 0.352], [-0.42, 0.352]], e > 0 ? 0.13 : -0.15, e > 0 ? 0.15 : -0.13);
        s.c(0.4).slab(0.17, 0.262, e * 0.145, 0.05, 0.088, 0.026, "b", [0.7, 1]);
      });
      s.at([-0.12, 0.196, 0.222], () => s.rods(0.26, 3, "ash", 0.005)).at([-0.35, 0.196, 0.222], () => s.keg(0.08, 0.034, "can"));
      s.at([-0.02, 0.196, -0.222], () => s.muffler(0.2, 0.024)).at([-0.29, 0.196, -0.24], () => s.spade(0.19)).at([-0.29, 0.196, -0.2], () => s.axe(0.15));
      s.digits(5, 0.38, 0.12, 1, 0.04);
      // Verlegearm vorn: zwei Schwingen mit Querrohr, dicke Zylinder
      s.both((e) => {
        s.c("haz").side([[0.4, 0.2], [0.46, 0.178], [0.548, 0.3], [0.572, 0.392], [0.53, 0.4], [0.505, 0.325]], e > 0 ? 0.062 : -0.09, e > 0 ? 0.09 : -0.062);
        s.lathe(0.432, 0.2, e * 0.092, ["iron", [0, 0.02], [e * 0.008, 0.018]], N(6), "z");
        s.c(0.45).tube([[0.24, 0.272, e * 0.112], [0.39, 0.308, e * 0.112]], 0.018, hi ? 8 : 5).c("bright").tube([[0.39, 0.308, e * 0.112], [0.525, 0.342, e * 0.112]], 0.0095, hi ? 6 : 4);
      });
      s.c("iron").tube([[0.525, 0.342, -0.12], [0.525, 0.342, 0.12]], 0.012, 6);
      s.c(0.3).slab(0.49, 0.205, 0, 0.02, 0.04, 0.13, "");
    });
    running(part, { z, w, roads: [-0.36, -0.222, -0.084, 0.054, 0.192, 0.33], r: 0.06, drive: [-0.44, 0.122, 0.048], idle: [0.424, 0.118, 0.048], n: 46, dip: 0.022, cog: "wheel",
      road: (s) => s.disk(0.06, "wheel", { k: 0, holes: 0, w: 0.064, n: 8, rub: 0.15 }), wheel: (s) => s.disk(0.048, "wheel", { k: 0, holes: 5, w: 0.05, n: 7, rub: 0.07 }) });
    // Brücke: zwei Lagen, vorn mit Bolzen verbunden, hinten auf den Böcken
    part("span", { par: hull }, (s) => {
      const lay = (y, h, a, b, v, up) => s.both((e) => {
        const z0 = 0.108,
          z1 = 0.276,
          n = 7;
        // Hauptträger außen und innen mit Fachwerk, dazwischen die Fahrbahn; das freie Ende läuft flach aus
        const P = up ? [[a, y + h * 0.62], [a + 0.1, y], [b, y], [b, y + h], [a, y + h]] : [[a, y], [b, y], [b, y + h], [a + 0.1, y + h], [a, y + h * 0.38]];
        for (const [q, d, o] of [[z1, 1, v], [z0, -1, v * 0.7]]) {
          s.c(o).side(P, Math.min(e * q, e * (q - d * 0.012)), Math.max(e * q, e * (q - d * 0.012)));
          if (d > 0 || hi) for (let i = 0; i < n; i++) {
            const l = (b - a - 0.18) / n,
              x = a + 0.12 + i * l,
              T = [[x + 0.012, y + h * (i % 2 ? 0.2 : 0.8)], [x + l - 0.012, y + h * (i % 2 ? 0.2 : 0.8)], [x + l / 2, y + h * (i % 2 ? 0.82 : 0.18)]];
            s.c("pit").plate(T.map(([u, t]) => [u, t, e * (q + d * 0.0008)]), [0, 0, e * d]);
          }
        }
        s.c(v * 0.9).slab((a + b) / 2 + 0.03, y + (up ? h - 0.012 : 0.004), e * 0.192, b - a - 0.07, 0.008, 0.146, "");
      });
      lay(0.352, 0.056, -0.6, 0.55, 0.45, 0);
      lay(0.418, 0.056, -0.57, 0.55, 0.85, 1);
      s.both((e) => {
        // Trittleisten, Schrammbord, Warnstreifen an den Enden
        const n = hi ? 19 : 11;
        s.c("iron").rep(n, (i) => s.slab(-0.45 + (i * 0.92) / (n - 1), 0.473, e * 0.192, 0.014, 0.0065, 0.14, "b"));
        s.c(0.95).both((k) => s.slab(0.0, 0.474, e * 0.192 + k * 0.079, 1.0, 0.009, 0.012, "b"));
        for (let i = 0; i < 4; i++) s.c(i % 2 ? "pit" : "haz").slab(-0.542, 0.4745, e * (0.128 + i * 0.042), 0.05, 0.002, 0.042, "b").slab(0.522, 0.4745, e * (0.128 + i * 0.042), 0.045, 0.002, 0.042, "b");
        // Scharniere mit dicken Bolzen
        s.lathe(0.565, 0.413, e * 0.1, ["iron", [0, 0.046], [e * 0.03, 0.046], [e * 0.034, 0.036], [e * 0.146, 0.036], [e * 0.15, 0.046], [e * 0.182, 0.046], "bright", [e * 0.184, 0.018], [e * 0.196, 0.016]], N(8), "z", { both: 1 });
        // Zylinder, der die Schere öffnet
        s.c(0.6).tube([[0.18, 0.445, e * 0.085], [0.38, 0.452, e * 0.085]], 0.013, hi ? 7 : 5).c("bright").tube([[0.38, 0.452, e * 0.085], [0.53, 0.442, e * 0.085]], 0.0075, 5);
      });
      // Querverband zwischen den Spuren
      for (const x of [-0.46, -0.22, 0.14, 0.5]) for (const y of [0.372, 0.438]) s.c(y > 0.4 ? 0.7 : 0.4).tube([[x, y, -0.108], [x, y, 0.108]], 0.0095, 5, { cap: false });
      s.c("iron").both((e) => s.bar([-0.46, 0.438, e * 0.105], [-0.22, 0.438, -e * 0.105], 0.0055, 4));
    });
    part("crew", { at: seat, par: hull, live: 1 }, (s) => crew(s, { look: 0.3 }));
    part("whip", { at: [-0.13, 0.262, -0.075], par: hull, mv: "whip" }, (s) => s.mount(0.5).whip(0, 0.02, 0, 0.3, 0));
  };

  // Flakpanzer: vier steile Rohre nebeneinander zwischen zwei gepanzerten Wangen, hinten ein drehendes Radar
  M.F = (part) => {
    const hi = fein(),
      z = 0.212,
      w = 0.086,
      up = 0.7;
    const hull = part("hull", { mv: "hull" }, (s) => {
      shade(s, -0.46, 0.44, 0, 0.17, z, w);
      s.wedge([[0.4, 0.045, 0.162, 0.2], [-0.41, 0.045, 0.162, 0.15], [-0.465, 0.09, 0.162, 0.3], [-0.475, 0.19, 0.162, ""], [0.405, 0.19, 0.162, 0.5], [0.475, 0.14, 0.162, 0.28]], 0.14);
      s.wedge([[0.405, 0.19, 0.162, ""], [-0.475, 0.19, 0.162, 0.4], [-0.462, 0.278, 0.158, 0.72], [0.262, 0.278, 0.158, 0.6]], 0.42);
      fender(s, [[0.482, 0.112], [0.472, 0.152], [0.435, 0.184], [-0.45, 0.19], [-0.485, 0.17], [-0.494, 0.13]], 0.162, 0.262, 0.36, 0.24);
      const deck = (x, q, f) => s.on([x, 0.7, q], [0, -1, 0], f);
      // Bug: Fahrerluke, Winkelspiegel, Reserveglieder, Licht
      deck(0.215, 0.078, () => s.port(0.036, 0.85));
      for (const q of [0.05, 0.105]) deck(0.262, q, () => s.scope(0.5, 0.022, 0.018));
      deck(0.222, -0.07, () => s.flap(0.06, 0.09, 0.8));
      deck(0.345, 0, () => s.at([0, 0, 0], () => s.links(hi ? 6 : 4, 0.07, 0.036), PI / 2));
      s.both((e) => s.at([0.43, 0.185, e * 0.212], () => s.beam(0.018, 0.45)));
      for (const q of [-0.105, 0.105]) s.on([0.7, 0.16, q], [-1, 0, 0], () => s.shackle(0.9), DIR.y);
      // Rechts: Munitionskisten, dahinter Ersatzrohre; links: Auspuff, Kiste, Kanister
      s.at([0.275, 0.187, 0.214], () => s.chest(0.13, 0.048, 0.078, "can")).at([0.135, 0.187, 0.214], () => s.chest(0.13, 0.048, 0.078, 0.6));
      for (const q of [0.196, 0.225]) s.lathe(-0.15, 0.203, q, ["gun", [-0.2, 0.0115], [-0.05, 0.0115], "iron", [-0.05, 0.0085], [0.16, 0.0075], "gun", [0.16, 0.011], [0.19, 0.013], "pit"], N(6), "x", { both: 1 });
      s.c("iron").rep(3, (i) => s.slab(-0.29 + i * 0.13, 0.188, 0.21, 0.01, 0.03, 0.066, "b", [1, 0.9]));
      s.c(0.6).slab(-0.41, 0.187, 0.214, 0.1, 0.044, 0.078, "b", [0.96, 0.92]);
      s.at([0.245, 0.187, -0.214], () => s.chest(0.16, 0.042, 0.078, 0.6), PI);
      for (const i of [0, 1]) s.at([0.118 - i * 0.04, 0.187, -0.214], () => s.can(i ? 0.5 : "can"));
      s.at([-0.14, 0.187, -0.214], () => s.muffler(0.18, 0.024)).at([-0.36, 0.187, -0.214], () => s.spade(0.18));
      deck(-0.385, 0, () => s.louvre(0.12, 0.25, hi ? 6 : 4, 0.6));
      s.at([-0.498, 0.142, 0], () => s.bale(0.26, 0.026));
      s.c(0.55).both((e) => s.weld([[0.262, 0.2775, e * 0.158], [-0.462, 0.2775, e * 0.158]], 0.004, [0, 0.7, e * 0.7]).weld([[0.262, 0.2775, e * 0.158], [0.405, 0.19, e * 0.162]], 0.004, [0.3, 0.7, e * 0.6]));
    });
    running(part, { z, w, roads: [-0.31, -0.186, -0.062, 0.062, 0.186, 0.31], r: 0.055, drive: [-0.425, 0.11, 0.044], idle: [0.415, 0.106, 0.043], n: 50, dip: 0.022, cog: "wheel",
      road: (s) => s.disk(0.055, "wheel", { k: 0, holes: 5, w: 0.05, n: 8 }), wheel: (s) => s.disk(0.043, "wheel", { k: 4, w: 0.045, n: 7, rub: 0.07 }) });
    const tur = part("turret", { at: [-0.03, 0.28, 0], par: hull, mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, [0.3, [0, 0.2], [0.012, 0.198], 0.5, [0.012, 0.18], [0.03, 0.17]], N(12), "y");
      // Boden der Wanne, Wangen mit Luken, Rückwand
      s.c("iron").plate(ring("y", 0, 0, 0, 0.17, 0.031, 10), DIR.y);
      const W = [[0.165, 0.03], [0.205, 0.085], [0.115, 0.172], [-0.15, 0.178], [-0.215, 0.115], [-0.205, 0.03]];
      s.both((e) => {
        const P = (i, q) => [W[i][0], W[i][1], e * (q + (i == 2 || i == 3 ? -0.012 : 0) * (q > 0.15 ? 1 : 0))];
        for (let i = 0; i < 6; i++) {
          const k = (i + 1) % 6;
          s.c([0.6, 0.85, 0.95, 0.8, 0.5, 0.2][i]).plate([P(i, 0.118), P(i, 0.206), P(k, 0.206), P(k, 0.118)], [W[k][1] - W[i][1], W[i][0] - W[k][0], 0]);
        }
        s.c(0.7).plate(W.map((_, i) => P(i, 0.206)), [0, 0, e]).c(0.25).plate(W.map((_, i) => P(i, 0.118)), [0, 0, -e]);
        s.c("iron").both((k) => s.slab(0.02 + k * 0.055, 0.075, e * 0.208, 0.012, 0.045, 0.01, ""));
      });
      s.digits(8, -0.12, 0.098, 1, 0.062).digits(8, -0.12, 0.098, -1, 0.062);
      s.c(0.55).slab(-0.2, 0.03, 0, 0.018, 0.1, 0.236, "b", [1, 1], [-0.012, 0]).c(0.5).slab(0.165, 0.03, 0, 0.014, 0.052, 0.236, "b", [1, 1], [0.012, 0]);
      const top = (x, q, f) => s.on([x, 0.6, q], [0, -1, 0], f);
      top(-0.03, 0.158, () => s.port(0.028, 0.98));
      top(0.06, 0.158, () => s.scope(0.5, 0.022, 0.018));
      top(-0.05, -0.158, () => s.louvre(0.12, 0.055, 4, 0.85));
      // Optisches Visier auf der linken Wange, Nebelwerfer
      top(0.065, -0.16, () => s.lathe(0, 0, 0, ["iron", [0, 0.018], [0.018, 0.013]], 6, "y", { open: 1 }).c(0.75).slab(0, 0.016, 0, 0.05, 0.036, 0.044, "").c("opt").slab(0.0255, 0.022, 0, 0.002, 0.024, 0.032, ""));
      s.both((e) => s.push().size(1, 1, e).at([0.1, 0.095, 0.206], () => s.smoke(2, 0.0115, 0.036)).pop());
      // Richtkanonier zwischen den Wangen, Gurtzuführungen
      s.c("leather").slab(-0.16, 0.03, 0, 0.014, 0.095, 0.075, "b", [1, 0.8]);
      s.c("can").both((e) => s.slab(-0.02, 0.032, e * 0.095, 0.1, 0.052, 0.04, "b"));
      // Mast des Radars
      s.c(0.45).slab(-0.215, 0.1, 0, 0.05, 0.075, 0.09, "b", [0.7, 0.7]).lathe(-0.215, 0.17, 0, ["iron", [0, 0.022], [0.012, 0.016], [0.06, 0.014]], N(6), "y");
      top(-0.17, 0.165, () => s.mount(0.5));
    });
    part("crew", { at: [-0.128, 0.085, 0], par: tur, live: 1 }, (s) => crew(s, { hat: "helm", v: 0.9, coat: 0.5, hands: [[0.05, 0.03, -0.03], [0.05, 0.03, 0.03]] }));
    part("whip", { at: [-0.17, 0.178, 0.165], par: tur, mv: "whip" }, (s) => s.whip(0, 0, 0, 0.28, 0));
    const guns = part("guns", { at: [0.03, 0.13, 0], par: tur, mv: "recoil", ax: [cos(up), sin(up), 0], sp: 0.05, elev: [0.06, 1.2, up] }, (s) => {
      s.turn("z", up);
      s.lathe(0, 0, 0, ["iron", [-0.115, 0.026], [0.115, 0.026]], N(7), "z", { both: 1 });
      s.both((e) => {
        for (const q of [0.03, 0.082]) {
          s.c("gun").slab(-0.025, -0.026, e * q, 0.15, 0.054, 0.038, "", [0.96, 0.8]).c("iron").slab(-0.085, -0.018, e * q, 0.04, 0.036, 0.026, "f");
          s.lathe(0.045, 0, e * q, ["iron", [0, 0.0195], [0.012, 0.0195], hi ? "gun" : "iron", [0.014, 0.0168], [0.15, 0.0158], "iron", [0.152, 0.0092], [0.34, 0.0082], "white", [0.342, 0.0105], [0.362, 0.0105], "iron", [0.364, 0.0095], [0.4, 0.0185], [0.4, 0.0135], "pit", [0.375, 0.006], [0.375, 0]], hi ? 8 : 6, "x", { open: 1 });
          if (hi) s.c("brass").plate([[-0.012, 0.02, e * (q + 0.018)], [0.022, 0.02, e * (q + 0.018)], [0.022, -0.012, e * (q + 0.026)], [-0.012, -0.012, e * (q + 0.026)]], [0, 0.5, e], 1);
        }
      });
      s.c(0.5).slab(0.098, -0.028, 0, 0.012, 0.056, 0.2, "", [1, 1]);
    });
    // Radar: gewölbtes Gitter mit Strahler
    part("radar", { at: [-0.215, 0.23, 0], par: tur, mv: "spin", sp: 1.6 }, (s) => {
      const n = hi ? 8 : 5,
        X = (a) => 0.045 - cos(a) * 0.06,
        P = (i, y) => {
          const a = (i / n - 0.5) * 2.1;
          return [X(a) - y * y * 3, y, sin(a) * 0.128];
        };
      s.c(0.85);
      for (let i = 0; i < n; i++) s.plate([P(i, -0.036), P(i + 1, -0.036), P(i + 1, 0.036), P(i, 0.036)], DIR.x, 1);
      s.c("iron");
      for (const y of hi ? [-0.038, 0, 0.038] : [-0.038, 0.038]) s.tube(Array.from({ length: n + 1 }, (_, i) => add(P(i, y), [-0.003, 0, 0])), 0.0038, 3);
      if (hi) for (let i = 0; i <= n; i += 2) s.tube([P(i, -0.038), P(i, 0), P(i, 0.038)].map((p) => add(p, [-0.004, 0, 0])), 0.0032, 3);
      s.tube([[-0.018, -0.036, 0], [0.05, -0.03, 0], [0.085, 0, 0]], 0.0048, 4).c("white").slab(0.083, -0.011, 0, 0.016, 0.022, 0.026, "");
      s.lathe(-0.012, -0.065, 0, ["iron", [0, 0.016], [0.035, 0.012]], 6, "y");
    });
    return { muz: [0.03, 0.082, -0.03, -0.082].map((q) => [guns, 0.445 * cos(up), 0.445 * sin(up), q]) };
  };
  // ---------- Räder ----------
  /**
   * Räder: Vorderachsen lenken, alle rollen. front, back = [x, …] der Achsen, r Radius, w Breite, bei ±z; o wie bei tyre().
   */
  function wheels(part, front, back, r, z, v, o) {
    const at = (l) => l.flatMap((x, i) => [[x, r, z, 0, (i * PI) / 2], [x, r, -z, 1, ((i + 1) * PI) / 2]]),
      a = part("front", { at: at(front), mv: "roll", sp: r, steer: 1 }, (s) => s.tyre(r, v, o), { ground: false });
    part("wheels", { at: at(back), mv: "roll", sp: r }, a);
  }
  /** Räder werfen Schatten auf den Aufbau, obwohl sie eigene Teile sind. */
  const dim = (s, xs, r, z, w) => s.veil(() => s.both((e) => xs.forEach((x) => s.slab(x, r * 0.3, e * z, r * 1.7, r * 1.5, w, ""))));
  /** Achsen mit Ausgleichsgetriebe. */
  const axles = (s, xs, y, z) => xs.forEach((x) => s.c("iron").tube([[x, y, -z], [x, y, z]], 0.011, 4).lathe(x, y, 0.01, ["wheel", [-0.032, 0.012], [-0.014, 0.03], [0.014, 0.03], [0.032, 0.012]], 7, "z"));

  // Spähwagen: vier große, weit abstehende Räder, schmaler Bug, Schütze im Drehkranz, Wimpel
  M.R = (part) => {
    const hi = fein(),
      X = [0.3, -0.28],
      r = 0.112;
    const hull = part("hull", { mv: "hull", sp: 0.6 }, (s) => {
      dim(s, X, r, 0.245, 0.085);
      s.fold(
        [
          [0.5, 0.16, 0.05, 0.2, 0.085, 0.222, 0.06],
          [0.32, 0.1, 0.1, 0.2, 0.16, 0.282, 0.12],
          [0.15, 0.09, 0.1, 0.21, 0.172, 0.3, 0.135],
          [0.06, 0.09, 0.1, 0.21, 0.172, 0.385, 0.115],
          [-0.2, 0.09, 0.1, 0.21, 0.172, 0.385, 0.115],
          [-0.28, 0.09, 0.1, 0.21, 0.17, 0.31, 0.135],
          [-0.46, 0.13, 0.09, 0.21, 0.15, 0.29, 0.115],
        ],
        0.1, 0.22, 0.52, 0.8,
      );
      const top = (x, q, f) => s.on([x, 0.6, q], [0, -1, 0], f),
        flank = (x, y, e, f) => s.on([x, y, e * 0.6], [0, 0, -e], f);
      // Geteilte Frontscheibe mit Klappblenden darüber, Türen mit Fenster und Griff
      const W = (u, q) => [mix(0.143, 0.068, u), mix(0.3066, 0.3774, u), q];
      s.both((e) => {
        s.pane([W(0.1, e * 0.01), W(0.1, e * 0.12), W(0.86, e * 0.106), W(0.86, e * 0.01)], [0.69, 0.73, 0], 0.45);
        s.push().move(0.056, 0.387, e * 0.058).turn("z", 0.3).c(0.62).slab(0.022, 0, 0, 0.05, 0.007, 0.094, "").pop();
        flank(-0.015, 0.3, e, () => {
          s.c(0.6).slab(0, 0, 0, 0.15, 0.006, 0.15, "b", [0.97, 0.97]);
          s.pane([[-0.055, 0.006, -0.062], [0.055, 0.006, -0.062], [0.055, 0.006, -0.008], [-0.055, 0.006, -0.008]].map(([x, y, q]) => [x, y, q * e]), DIR.y, 0.42);
          s.c("iron").grab([-0.052, 0.006, 0.022 * e], [-0.022, 0.006, 0.022 * e], 0.009);
          for (const q of [-0.035, 0.05]) s.at([0.075, 0.003, q * e], () => s.hinge(0.024));
        });
        flank(-0.24, 0.27, e, () => s.louvre(0.07, 0.075, 4, 0.55));
      });
      X.forEach((x, i) => s.arch(x, r, 0.142, 0.16, 0.298, 0.42, i ? 0.35 : 0.15, i ? PI - 0.15 : PI - 0.35));
      axles(s, X, r, 0.21);
      // Motorhaube: Gitter, Winkel, weißer Balken; Bug mit Rammbügel, Winde und Haken
      top(0.235, 0, () => s.louvre(0.1, 0.17, hi ? 5 : 3, 0.66));
      top(0.395, 0, () => s.c("white").slab(0, 0, 0, 0.055, 0.0025, 0.13, "b"));
      s.c("iron").slab(0.505, 0.105, 0, 0.05, 0.036, 0.3, "");
      s.lathe(0.532, 0.148, 0, ["iron", [-0.05, 0.028], [-0.042, 0.028], "ash", [-0.042, 0.019], [0.042, 0.019], "iron", [0.042, 0.028], [0.05, 0.028]], N(6), "z", { both: 1 });
      s.c("iron").both((e) => {
        s.tube([[0.532, 0.13, e * 0.1], [0.552, 0.19, e * 0.1], [0.528, 0.252, e * 0.1]], 0.0062, 5);
        s.at([0.534, 0.112, e * 0.13], () => s.shackle(0.9));
        s.at([0.376, 0.231, e * 0.238], () => s.beam(0.022, 0.5, 1));
        s.c("#a5342a").slab(-0.418, 0.176, e * 0.262, 0.012, 0.018, 0.03, "f").c("iron");
      });
      s.tube([[0.528, 0.252, -0.1], [0.528, 0.252, 0.1]], 0.0062, 5).tube([[0.552, 0.19, -0.1], [0.552, 0.19, 0.1]], 0.0062, 5);
      s.rope([[0.5, 0.232, -0.06], [0.42, 0.262, -0.095], [0.33, 0.29, -0.095]], 0.0055);
      // Links Kanister im Gestell, rechts Kiste und Werkzeug
      s.c("iron").slab(0.01, 0.118, -0.21, 0.15, 0.008, 0.075, "").slab(0.01, 0.145, -0.246, 0.15, 0.022, 0.005, "");
      for (const [i, x] of [0.055, 0.01, -0.035].entries()) s.at([x, 0.126, -0.212], () => s.can(i == 1 ? 0.5 : "can"));
      s.at([0.01, 0.12, 0.208], () => s.chest(0.16, 0.076, 0.07, 0.58));
      s.at([0.01, 0.198, 0.206], () => s.spade(0.17));
      // Heck: Ersatzrad, Plane, Auspuff, Kiste
      s.push().move(-0.36, 0.342, 0.0).turn("x", -PI / 2).tyre(0.094, "wheel", { w: 0.062, k: 10 }).pop();
      s.at([-0.478, 0.226, 0], () => s.bale(0.26, 0.03, "z", "tarp2")).at([-0.4, 0.108, -0.135], () => s.muffler(0.12, 0.02));
      s.c("iron").slab(-0.468, 0.12, 0, 0.03, 0.032, 0.28, "");
      top(-0.436, -0.09, () => s.mount(0.45));
      s.digits(12, -0.025, 0.254, 1, 0.038).digits(12, -0.025, 0.254, -1, 0.038);
      s.c(0.7).both((e) => s.weld([[0.06, 0.3855, e * 0.114], [-0.2, 0.3855, e * 0.114]], 0.0035, [0, 0.8, e * 0.5]));
    });
    wheels(part, [X[0]], [X[1]], r, 0.245, "wheel", { w: 0.086, n: 9, k: 13 });
    const tur = part("ring", { at: [-0.07, 0.385, 0], par: hull, mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, [0.4, [0, 0.104], [0.012, 0.102], 0.7, [0.016, 0.098], [0.024, 0.094], [0.024, 0.078], "pit", [0.006, 0.076], [0.006, 0]], N(11), "y").bolts(0.024, 0.086, 10, 0.0045);
      // Schild aus drei Platten mit Sehschlitz
      const S = [[0.062, -0.108], [0.104, -0.044], [0.104, 0.044], [0.062, 0.108]];
      for (const i of [0, 2]) s.c(0.72).shell([[...[0, 1].map((j) => [S[i + j][0], 0.022, S[i + j][1]]), ...[1, 0].map((j) => [S[i + j][0] - 0.02, 0.142 - (i ? j : 1 - j) * 0.022, S[i + j][1] * 0.94])], [...[0, 1].map((j) => [S[i + j][0] - 0.008, 0.022, S[i + j][1]]), ...[1, 0].map((j) => [S[i + j][0] - 0.028, 0.142 - (i ? j : 1 - j) * 0.022, S[i + j][1] * 0.94])]], { paint: (k) => (k < 0 ? 0.72 : 0.5) });
      s.c(0.72).slab(0.1, 0.022, 0, 0.008, 0.052, 0.09, "", [1, 1], [-0.007, 0]);
      s.c("can").slab(0.02, 0.026, 0.072, 0.06, 0.044, 0.034, "b").slab(-0.03, 0.026, -0.076, 0.05, 0.038, 0.03, "b");
    });
    part("crew", { at: [-0.036, 0.024, 0], par: tur, live: 1 }, (s) => crew(s, { hat: "helm", v: 0.92, coat: 0.5, hands: [[0.052, 0.052, -0.02], [0.052, 0.052, 0.02]] }));
    const gun = part("gun", { at: [0.048, 0.012, 0], par: tur, mv: "recoil" }, (s) => s.gun50(1.5, 0));
    part("whip", { at: [-0.436, 0.292, -0.09], par: hull, mv: "whip", two: 1 }, (s) =>
      s.whip(0, 0, 0, 0.34, 0).col([230, 0, 0], "flag").plate([[0, 0.335, 0], [0, 0.262, 0], [-0.15, 0.288, 0], [-0.15, 0.31, 0]], DIR.z));
    return { muz: [[gun, 0.285, 0.081, 0]] };
  };

  // Transportpanzer: acht Räder, langer Bootsrumpf, offene Dachluken mit Mannschaft, kein Turm
  M.G = (part) => {
    const hi = fein(),
      X = [0.37, 0.135, -0.135, -0.37],
      r = 0.09;
    let seat;
    const hull = part("hull", { mv: "hull", sp: 0.6 }, (s) => {
      dim(s, X, r, 0.25, 0.07);
      s.fold(
        [
          [0.6, 0.2, 0.08, 0.226, 0.13, 0.242, 0.11],
          [0.42, 0.1, 0.12, 0.215, 0.202, 0.31, 0.16],
          [0.29, 0.09, 0.12, 0.215, 0.206, 0.375, 0.165],
          [-0.47, 0.09, 0.12, 0.215, 0.206, 0.375, 0.165],
          [-0.555, 0.13, 0.11, 0.22, 0.19, 0.345, 0.15],
        ],
        0.1, 0.2, 0.5, 0.74,
      );
      const top = (x, q, f) => s.on([x, 0.7, q], [0, -1, 0], f),
        flank = (x, y, e, f) => s.on([x, y, e * 0.6], [0, 0, -e], f);
      // Bug: Schwallbrett mit Warnkante, Scheiben mit Klappen, Lichter, Haken
      top(0.505, 0, () => {
        s.c(0.6).slab(0, 0.004, 0, 0.125, 0.01, 0.27, "b", [0.97, 0.98]).c("haz").slab(0.05, 0.014, 0, 0.02, 0.0025, 0.25, "b");
        s.c("iron").both((e) => s.tube([[-0.058, 0.01, e * 0.09], [-0.09, 0.008, e * 0.09]], 0.005, 4).slab(0, 0.013, e * 0.07, 0.1, 0.005, 0.008));
      });
      const W = (u, q) => [mix(0.41, 0.305, u), mix(0.315, 0.3675, u), q];
      s.both((e) => {
        s.pane([W(0.12, e * 0.018), W(0.12, e * 0.132), W(0.86, e * 0.136), W(0.86, e * 0.018)], [0.447, 0.894, 0], 0.45);
        s.push().move(0.29, 0.377, e * 0.078).turn("z", 0.22).c(0.62).slab(0.028, 0, 0, 0.056, 0.007, 0.112, "").pop();
        s.at([0.486, 0.272, e * 0.158], () => s.beam(0.02, 0.45, 1));
        s.on([0.8, 0.215, e * 0.075], [-1, 0, 0], () => s.shackle(0.9), DIR.y);
      });
      X.forEach((x) => s.arch(x, r, 0.114, 0.2, 0.29, 0.4, 0.42, PI - 0.42));
      axles(s, X, r, 0.215);
      // Kuppel links vorn, Fahrerluke, Lüfter
      top(0.185, 0.078, () => s.cupola(0.056, 0.034, 0.72, hi ? 6 : 3).at([0, 0.033, 0], () => s.port(0.04, 0.95, 7)));
      top(0.19, -0.078, () => s.port(0.045, 0.92, 7));
      for (const q of [-0.11, -0.078, -0.046]) top(0.252, q, () => s.scope(0.5, 0.02, 0.018));
      top(0.07, 0, () => s.louvre(0.085, 0.2, 4, 0.68));
      // Vordere Luken zu, hintere offen: drei Mann schauen heraus
      s.both((e) => top(-0.06, e * 0.076, () => {
        s.flap(0.15, 0.13, 0.86, 0.012).c("iron").slab(0, 0.012, e * 0.045, 0.1, 0.006, 0.01);
      }));
      top(-0.265, 0, () => {
        s.c("pit").dec(0, 0.002, 0, 0.21, 0.25);
        s.c(0.6).slab(0.11, 0, 0, 0.012, 0.014, 0.27).slab(-0.11, 0, 0, 0.012, 0.014, 0.27);
        s.both((e) => s.c(0.86).push().move(0, 0.006, e * 0.137).turn("x", e * 0.5).slab(0, 0, 0, 0.2, 0.092, 0.011, "").c(0.6).slab(0, 0.02, -e * 0.0065, 0.15, 0.05, 0.004, "").pop());
        seat = s.spot();
      });
      // Weißes Band hinter den Luken, Plane, Kisten
      top(-0.4, 0, () => s.c("white").slab(0, 0, 0, 0.022, 0.002, 0.32, "b"));
      s.at([-0.465, 0.375, 0.03], () => s.bale(0.22, 0.029)).at([-0.462, 0.375, -0.12], () => s.chest(0.07, 0.04, 0.06, "can"), PI / 2);
      s.both((e) => {
        // Schießscharten, Handläufe, Trittbrett, Rückleuchten
        for (const x of [0.17, 0.02, -0.13, -0.28]) flank(x, 0.318, e, () => {
          s.lathe(0, 0, 0, [0.62, [0, 0.022], [0.009, 0.02], "pit", [0.009, 0.012], [0.004, 0]], N(6), "y");
          if (hi) s.c(0.7).slab(0, 0.004, -e * 0.026, 0.034, 0.006, 0.012, "b");
        });
        flank(-0.05, 0.352, e, () => s.c("iron").grab([-0.16, 0, 0], [0.16, 0, 0], 0.016, DIR.y, 0.004));
        s.c("#a5342a").slab(-0.548, 0.236, e * 0.166, 0.014, 0.02, 0.028, "f");
        // Wasserstrahl: Ring mit Schraube
        s.lathe(-0.56, 0.128, e * 0.118, ["iron", [-0.024, 0.052], [0.03, 0.052], "pit", [-0.02, 0.046]], N(8), "x", { open: 1 }).c("brass");
        for (let i = 0; i < 3; i++) s.push().move(-0.565, 0.128, e * 0.118).turn("x", (i * TAU) / 3 + 0.4).plate([[0.006, 0.006, -0.006], [-0.006, 0.006, 0.006], [-0.01, 0.043, 0.02], [0.008, 0.043, -0.012]], DIR["-x"], 1).pop();
      });
      s.at([-0.06, 0.226, 0.222], () => s.spade(0.18)).at([0.255, 0.226, 0.215], () => s.axe(0.13));
      flank(0.02, 0.265, -1, () => s.at([0.1, 0.002, 0], () => s.muffler(0.24, 0.022)));
      s.c("#d8d2c2").lathe(-0.43, 0.29, 0.188, [[-0.01, 0.034], [0, 0.045], [0.01, 0.034], [0, 0.026]], N(8), "z", { open: 1 });
      // Hecktüren
      s.on([-0.9, 0.262, 0], [1, 0, 0], () => {
        s.both((e) => s.c(0.36).slab(0, 0, e * 0.062, 0.12, 0.008, 0.116, "b", [0.97, 0.97]).c("iron").slab(0, 0.008, e * 0.018, 0.03, 0.006, 0.008).at([0.03, 0.004, e * 0.118], () => s.hinge(0.03, "x")).at([-0.03, 0.004, e * 0.118], () => s.hinge(0.03, "x")));
      }, DIR.y);
      s.digits(31, -0.205, 0.262, 1, 0.05).digits(31, -0.4, 0.262, -1, 0.05);
      top(-0.43, -0.06, () => s.mount(0.5));
      s.c(0.66).both((e) => s.weld([[0.29, 0.3752, e * 0.164], [-0.47, 0.3752, e * 0.164]], 0.004, [0, 0.8, e * 0.5]));
    });
    wheels(part, X.slice(0, 2), X.slice(2), r, 0.25, "wheel", { w: 0.072, k: 10 });
    part("crew", { at: seat, par: hull, live: 1 }, (s) => {
      const man = (x, y, z, yaw, look, h, lite) => s.at([x, y, z], () => crew(s, { hat: "helm", v: 0.95, coat: 0.5, look, lite, hands: [[h, 0.02, -0.075 + h], [h, 0.02, 0.075 - h]] }), yaw);
      man(0.05, -0.006, -0.056, 0.1, -0.5, 0.045, 1);
      man(0.045, -0.012, 0.06, -0.15, 0.6, 0.045);
      man(-0.052, -0.004, 0, 0.4, 0.2, 0.035, 1);
    });
    part("whip", { at: [-0.43, 0.376, -0.06], par: hull, mv: "whip" }, (s) => s.whip(0, 0, 0, 0.26, 0));
  };
  const TRUCK = { x: [0.36, -0.2, -0.4], r: 0.09, z: 0.2, w: 0.076 };
  /** Lastwagen: Rahmen, Achsen, Pritsche, Radkästen, Tank und Staukästen, Stoßstange, Stützen. */
  function lorry(s, bed = 0.4) {
    const { x: X, r, z, w } = TRUCK,
      hi = fein();
    dim(s, X, r, z, w);
    s.c("iron").both((e) => s.slab(-0.02, 0.096, e * 0.066, 1.08, 0.04, 0.02, ""));
    axles(s, X, r, 0.165);
    s.c("iron").tube([[0.3, 0.1, 0.01], [-0.18, 0.1, 0.01]], 0.0085, 4, { cap: false });
    // Pritsche mit Bohlen, Rungen und Bordkante
    s.c(0.3).slab(-0.255, 0.172, 0, 0.65, 0.014, 0.43, "b").c("ash").slab(-0.255, 0.186, 0, 0.634, 0.008, 0.41, "b");
    s.c(bed).both((e) => {
      s.slab(-0.255, 0.166, e * 0.219, 0.654, 0.036, 0.01, "");
      if (hi) for (let i = 0; i < 6; i++) s.slab(-0.55 + i * 0.118, 0.164, e * 0.226, 0.014, 0.04, 0.006, "i");
    });
    for (const x of X.slice(1)) s.arch(x, r, 0.112, 0.15, 0.242, 0.34, 0.55, PI - 0.55);
    // Rechts Tank mit Bändern, links Staukasten; Druckluftkessel
    s.lathe(0.0, 0.12, 0.168, [0.5, [-0.075, 0.03], [-0.07, 0.044], [0.07, 0.044], [0.075, 0.03]], N(7), "x", { both: 1 });
    for (const x of [-0.042, 0.042]) s.lathe(x, 0.12, 0.168, ["iron", [-0.005, 0.0465], [0.005, 0.0465]], N(7), "x", { open: 1 });
    s.at([0.0, 0.082, -0.178], () => s.chest(0.15, 0.076, 0.07, 0.5), PI);
    // Heck: Leuchten, Haken, Schmutzfänger
    s.both((e) => {
      s.c("#a5342a").slab(-0.578, 0.178, e * 0.17, 0.01, 0.018, 0.034, "f").c("lamp").slab(-0.578, 0.178, e * 0.132, 0.01, 0.018, 0.022, "f");
      s.c("pit").slab(-0.516, 0.05, e * 0.2, 0.006, 0.09, 0.076, "");
      s.at([-0.575, 0.112, e * 0.1], () => s.push().turn("y", PI).shackle(0.9).pop());
      s.c("iron").slab(-0.548, 0.06, e * 0.226, 0.026, 0.13, 0.026, "").slab(-0.548, 0.052, e * 0.226, 0.058, 0.01, 0.05, "");
    });
    return s;
  }
  /** Spiegel am Ausleger. */
  const mirror = (s, x, y, z, e) => s.c("iron").tube([[x, y, e * z], [x + 0.018, y + 0.012, e * (z + 0.03)], [x + 0.018, y - 0.03, e * (z + 0.03)]], 0.003, 3).c("gun").slab(x + 0.014, y - 0.034, e * (z + 0.032), 0.008, 0.042, 0.022, "");

  // Flugabwehrraketen: Frontlenker, vier weiße Raketen mit Flossen nebeneinander, Radarschüssel
  M.S = (part) => {
    const hi = fein(),
      tilt = 0.42;
    const hull = part("hull", { mv: "hull", sp: 0.6 }, (s) => {
      lorry(s);
      // Fahrerhaus: Kasten mit schräger Front, Scheiben, Tür, Dachluke
      s.wedge([[0.548, 0.11, 0.198, 0.25], [0.3, 0.11, 0.198, 0.4], [0.3, 0.262, 0.204, 0.4], [0.306, 0.372, 0.178, 0.92], [0.49, 0.366, 0.176, 0.6], [0.548, 0.262, 0.204, 0.66]], 0.6);
      const W = (u, q) => [mix(0.548, 0.49, u), mix(0.262, 0.366, u), q * (1 - u * 0.13)];
      s.both((e) => {
        s.pane([W(0.1, e * 0.008), W(0.1, e * 0.19), W(0.88, e * 0.19), W(0.88, e * 0.008)], [0.87, 0.49, 0], 0.45);
        s.on([0.418, 0.3, e * 0.6], [0, 0, -e], () => s.pane([[-0.062, 0, -0.045], [0.07, 0, -0.045], [0.04, 0, 0.04], [-0.062, 0, 0.04]].map(([x, y, q]) => [x, y, -q * e]), DIR.y, 0.45));
        // Tür, Griff, Tritt, Radlauf, Scheinwerfer, Spiegel
        s.c(0.7).slab(0.418, 0.212, e * 0.2025, 0.15, 0.05, 0.005, "").c("iron").slab(0.366, 0.238, e * 0.2065, 0.03, 0.006, 0.006, "");
        s.c("iron").slab(0.3, 0.075, e * 0.185, 0.05, 0.008, 0.05, "");
        s.at([0.552, 0.138, e * 0.15], () => s.beam(0.024, 0.75, 1));
        mirror(s, 0.5, 0.33, 0.186, e);
      });
      s.arch(TRUCK.x[0], TRUCK.r, 0.114, 0.13, 0.242, 0.5, 0.35, PI - 0.35);
      s.c("pit").slab(0.549, 0.186, 0, 0.005, 0.056, 0.2, "r").c("iron").rep(hi ? 4 : 2, (i) => s.slab(0.553, 0.19 + i * (hi ? 0.0135 : 0.027), 0, 0.005, 0.0065, 0.19, "r"));
      s.c("iron").slab(0.565, 0.1, 0, 0.03, 0.036, 0.42, "").c("white").both((e) => s.slab(0.581, 0.104, e * 0.18, 0.002, 0.028, 0.03, ""));
      for (const q of [-0.1, 0.1]) s.at([0.575, 0.124, q], () => s.shackle(0.8));
      s.on([0.38, 0.6, -0.075], [0, -1, 0], () => s.port(0.044, 0.98, 7)).on([0.38, 0.6, 0.09], [0, -1, 0], () => s.c("white").slab(0, 0, 0, 0.09, 0.002, 0.08, "b"));
      // Gerätekabine mit Lüftungsgitter, Leiter, Ersatzrad, Mast für das Radar
      s.c(0.6).lid(0.19, 0.186, 0, 0.16, 0.2, 0.36, 0.012);
      s.both((e) => s.on([0.19, 0.3, e * 0.6], [0, 0, -e], () => (e > 0 ? s.louvre(0.1, 0.1, 5, 0.5) : s.c(0.7).slab(0, 0, 0, 0.12, 0.005, 0.15, "b", [0.97, 0.97]).c("iron").grab([0.04, 0.005, -0.012], [0.04, 0.005, 0.02], 0.008))));
      s.lathe(0.2, 0.386, 0.055, ["iron", [0, 0.034], [0.01, 0.032], [0.02, 0.018], [0.052, 0.016]], N(7), "y");
      s.on([0.16, 0.6, -0.1], [0, -1, 0], () => s.louvre(0.08, 0.1, 4, 0.62));
      s.c("iron").both((k) => s.bar([0.106, 0.19, 0.1 + k * 0.022], [0.106, 0.38, 0.1 + k * 0.022], 0.003, 3));
      if (hi) for (let i = 0; i < 5; i++) s.bar([0.106, 0.215 + i * 0.034, 0.078], [0.106, 0.215 + i * 0.034, 0.122], 0.0026, 3);
      s.digits(48, 0.43, 0.237, 1, 0.036).digits(48, 0.43, 0.237, -1, 0.036);
      // Pritsche hinten: Kisten, Kabeltrommel
      s.at([-0.51, 0.194, 0.15], () => s.chest(0.1, 0.05, 0.09, "can")).at([-0.51, 0.194, -0.15], () => s.lathe(0, 0.036, 0, ["ash", [-0.032, 0.036], [-0.024, 0.036], "iron", [-0.024, 0.026], [0.024, 0.026], "ash", [0.024, 0.036], [0.032, 0.036]], N(7), "z", { both: 1 }));
    });
    wheels(part, TRUCK.x.slice(0, 1), TRUCK.x.slice(1), TRUCK.r, TRUCK.z, "wheel", { w: TRUCK.w, k: 11 });
    const tur = part("launcher", { at: [-0.24, 0.194, 0], par: hull, mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["iron", [0, 0.15], [0.014, 0.148], 0.45, [0.018, 0.136], [0.05, 0.12]], N(11), "y").bolts(0.018, 0.142, 14, 0.0045);
      // Lafette: zwei Wangen, Zylinder, Querträger mit vier Schienen
      s.both((e) => {
        s.c(0.6).slab(-0.02, 0.05, e * 0.075, 0.15, 0.115, 0.022, "b", [0.42, 1], [0.0, 0]);
        s.lathe(-0.02, 0.15, e * 0.09, ["iron", [0, 0.022], [e * 0.01, 0.02]], N(6), "z");
      });
      s.c(0.4).tube([[0.1, 0.05, 0], [0.135, 0.12, 0]], 0.014, hi ? 7 : 5).c("bright").tube([[0.135, 0.12, 0], [0.165, 0.18, 0]], 0.008, 5);
      s.move(0, 0.16, 0).turn("z", tilt);
      s.c(0.5).slab(0, 0, 0, 0.07, 0.03, 0.4, "", [0.9, 1]).slab(-0.19, 0.002, 0, 0.04, 0.026, 0.4, "").slab(0.17, 0.002, 0, 0.03, 0.024, 0.4, "");
      s.c("iron").both((e) => s.slab(-0.01, 0.004, e * 0.03, 0.4, 0.02, 0.014, ""));
      for (const z of [-0.165, -0.055, 0.055, 0.165]) {
        s.c("iron").slab(-0.045, 0.03, z, 0.46, 0.018, 0.022, "", [1, 0.6]);
        for (const x of [-0.2, 0.08]) s.c(0.4).slab(x, 0.044, z, 0.02, 0.012, 0.05, "");
        s.lathe(0, 0.083, z, ["pit", [-0.32, 0.0], [-0.34, 0.022], "iron", [-0.345, 0.03], "white", [-0.336, 0.034], [0.05, 0.034], 0.85, [0.052, 0.0345], [0.13, 0.0345], "white", [0.132, 0.034], [0.2, 0.0325], [0.255, 0.0245], "iron", [0.258, 0.0238], [0.312, 0.0125], [0.345, 0]], hi ? 10 : 7, "x", { open: 1 });
        for (let i = 0; i < 4; i++) {
          const a = PI / 4 + (i * PI) / 2,
            p = (x, h, t) => [x, 0.083 + sin(a) * h + cos(a) * t, z + cos(a) * h - sin(a) * t];
          for (const [x, l, k, v] of [[-0.336, 0.12, 0.044, 0.6], [-0.03, 0.085, 0.03, 0.42]]) s.c(v).shell([-0.0018, 0.0018].map((t) => [p(x, 0.03, t), p(x + l, 0.03, t), p(x + l * 0.42, 0.032 + k, t), p(x, 0.032 + k, t)]));
        }
      }
    });
    part("radar", { at: [0.2, 0.448, 0.055], par: hull, mv: "spin", sp: 1.4 }, (s) => {
      s.c("iron").both((e) => s.bar([0, -0.012, e * 0.02], [0, 0.05, e * 0.034], 0.0055, 4)).slab(0, -0.016, 0, 0.034, 0.014, 0.06, "");
      s.move(0, 0.052, 0).turn("z", 0.3);
      const n = N(10);
      s.lathe(0, 0, 0, [0.62, [-0.012, 0.018], [-0.004, 0.05], [0.014, 0.082], [0.034, 0.104], 0.9, [0.038, 0.102], [0.018, 0.076], [0.004, 0.044], [0.0, 0]], n, "x", { both: 1 });
      s.c("iron");
      if (hi) for (let i = 0; i < 6; i++) s.push().turn("x", (i / 6) * TAU).tube([[-0.014, 0.016, 0], [-0.007, 0.052, 0], [0.012, 0.086, 0]], 0.0035, 3, { cap: false }).pop();
      for (let i = 0; i < 3; i++) s.push().turn("x", (i / 3) * TAU + 0.5).tube([[0.026, 0.084, 0], [0.098, 0.004, 0]], 0.0026, 3, { cap: false }).pop();
      s.c("white").lathe(0, 0, 0, [[0.086, 0.011], [0.108, 0.013], "iron", [0.108, 0.008], [0.116, 0]], 6, "x", { both: 1 });
    });
    return { muz: [-0.165, -0.055, 0.055, 0.165].map((z) => [tur, 0.34 * cos(tilt) - 0.083 * sin(tilt), 0.16 + 0.34 * sin(tilt) + 0.083 * cos(tilt), z]) };
  };

  // Raketenwerfer: Haubenwagen mit Planendach, dahinter ein steiler Block aus zwölf Rohren
  M.W = (part) => {
    const hi = fein(),
      tilt = 0.52;
    const hull = part("hull", { mv: "hull", sp: 0.6 }, (s) => {
      lorry(s, 0.45);
      // Motorhaube: gewölbt, Kühler mit Stäben, Lüftungsschlitze, Figur obenauf
      const H = (x, w, y0, y1) => [[x, y0, -w], [x, y1 - 0.045, -w], [x, y1 - 0.012, -w * 0.72], [x, y1, -w * 0.3], [x, y1, w * 0.3], [x, y1 - 0.012, w * 0.72], [x, y1 - 0.045, w], [x, y0, w]];
      s.shell([H(0.548, 0.088, 0.13, 0.272), H(0.5, 0.098, 0.128, 0.286), H(0.27, 0.118, 0.126, 0.302)], { paint: (i, j) => (i < 0 ? 0.35 : j == 7 ? 0.1 : j == 0 || j == 6 ? 0.62 : 0.85) });
      s.c("pit").slab(0.549, 0.148, 0, 0.004, 0.098, 0.136, "r").c("iron");
      s.rep(hi ? 6 : 4, (i) => s.slab(0.553, 0.146, (i / (hi ? 5 : 3) - 0.5) * 0.124, 0.006, 0.102, 0.007, "r"));
      s.both((e) => {
        s.on([0.4, 0.21, e * 0.6], [0, 0, -e], () => s.c("pit").dec(0, 0.0012, 0, 0.13, 0.05).c(0.5).rep(hi ? 6 : 3, (i) => s.slab((i / (hi ? 5 : 2) - 0.5) * 0.112, 0, 0, 0.014, 0.007, 0.05, "b", [0.5, 1])));
        s.on([0.45, 0.6, e * 0.035], [0, -1, 0], () => s.c("iron").grab([-0.02, 0, 0], [0.02, 0, 0], 0.01));
      });
      // Kotflügel als Bogen, Trittbretter, große Scheinwerfer
      s.arch(TRUCK.x[0], TRUCK.r, 0.12, 0.096, 0.25, 0.72, -0.05, PI - 0.5);
      s.both((e) => {
        s.c("iron").slab(0.185, 0.112, e * 0.215, 0.19, 0.01, 0.072, "").c("ash").slab(0.185, 0.122, e * 0.215, 0.17, 0.004, 0.06, "b");
        s.at([0.452, 0.21, e * 0.176], () => s.beam(0.03, 0.72));
        s.c("iron").tube([[0.5, 0.13, e * 0.14], [0.58, 0.115, e * 0.14]], 0.009, 5);
      });
      s.c("iron").slab(0.585, 0.098, 0, 0.022, 0.04, 0.43, "").c("white").both((e) => s.slab(0.597, 0.102, e * 0.19, 0.002, 0.032, 0.026, ""));
      for (const q of [-0.09, 0.09]) s.at([0.592, 0.128, q], () => s.shackle(0.8));
      // Fahrerhaus: Türen, geteilte Klappscheibe, Planendach mit Bügeln, Fahrer
      s.wedge([[0.275, 0.128, 0.196, ""], [0.1, 0.128, 0.196, 0.4], [0.1, 0.285, 0.2, "pit"], [0.27, 0.285, 0.2, 0.62]], 0.55);
      s.both((e) => {
        s.c(0.66).slab(0.185, 0.148, e * 0.1985, 0.13, 0.128, 0.006, "").c("iron").slab(0.135, 0.245, e * 0.203, 0.03, 0.006, 0.006, "").at([0.25, 0.17, e * 0.2], () => s.hinge(0.022, "x")).at([0.25, 0.25, e * 0.2], () => s.hinge(0.022, "x"));
        s.pane([[0.272, 0.288, e * 0.008], [0.272, 0.288, e * 0.186], [0.252, 0.368, e * 0.178], [0.252, 0.368, e * 0.008]], [0.97, 0.24, 0], 0.5, 0.008);
        s.pane([[0.272, 0.288, e * 0.008], [0.272, 0.288, e * 0.186], [0.252, 0.368, e * 0.178], [0.252, 0.368, e * 0.008]].map(([x, y, q]) => [x - 0.006, y, q]), [-0.97, -0.24, 0], 0.4, 0.008);
        s.c("iron").tube([[0.105, 0.285, e * 0.19], [0.112, 0.362, e * 0.178]], 0.0045, 4);
        mirror(s, 0.262, 0.33, 0.19, e);
      });
      s.shell([[0.268, 0.368, 0.004], [0.205, 0.386, 0.012], [0.15, 0.382, 0.004], [0.094, 0.37, 0.0]].map(([x, y, b]) => [[x, y - 0.02, -0.196], [x, y, -0.182], [x, y + b, -0.07], [x, y + b, 0.07], [x, y, 0.182], [x, y - 0.02, 0.196], [x, y - 0.014, 0.17], [x, y - 0.012, -0.17]]), { g: 1, paint: () => "sail" });
      s.at([0.155, 0.262, -0.09], () => crew(s, { hat: "helm", v: 0.9, coat: 0.45, look: 0.1, hands: [[0.065, 0.02, -0.03], [0.065, 0.02, 0.03]] }));
      s.c("pit").plate([[0.1, 0.29, -0.19], [0.1, 0.29, 0.19], [0.108, 0.362, 0.18], [0.108, 0.362, -0.18]], DIR["-x"]);
      // Zwischen Haus und Werfer: Ersatzrad, Kanister, Spaten
      s.push().move(0.055, 0.288, 0.1).turn("y", -PI / 2).tyre(0.092, "wheel", { w: 0.062, k: 10 }).pop();
      for (const [i, q] of [-0.06, -0.12].entries()) s.at([0.048, 0.194, q], () => s.can(i ? 0.5 : "can"));
      s.at([-0.5, 0.194, 0.0], () => s.chest(0.1, 0.055, 0.2, "can"));
      s.digits(26, 0.185, 0.21, 1, 0.05).digits(26, 0.185, 0.21, -1, 0.05);
    });
    wheels(part, TRUCK.x.slice(0, 1), TRUCK.x.slice(1), TRUCK.r, TRUCK.z, "wheel", { w: TRUCK.w, k: 11 });
    const tur = part("launcher", { at: [-0.27, 0.194, 0], par: hull, mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["iron", [0, 0.15], [0.014, 0.148], 0.45, [0.018, 0.134], [0.045, 0.12]], N(11), "y").bolts(0.018, 0.142, 14, 0.0045);
      s.both((e) => {
        s.c(0.5).side([[-0.13, 0.04], [0.075, 0.04], [0.09, 0.15], [0.02, 0.2], [-0.06, 0.12]], e > 0 ? 0.108 : -0.13, e > 0 ? 0.13 : -0.108);
        s.lathe(0.01, 0.165, e * 0.132, ["iron", [0, 0.026], [e * 0.01, 0.023]], N(7), "z");
        s.c(0.4).tube([[0.1, 0.045, e * 0.06], [0.145, 0.13, e * 0.06]], 0.013, hi ? 7 : 5).c("bright").tube([[0.145, 0.13, e * 0.06], [0.175, 0.19, e * 0.06]], 0.0075, 5);
      });
      // Richtkanonier-Sitz und Kurbel links
      s.c("iron").tube([[-0.06, 0.06, -0.13], [-0.06, 0.07, -0.19]], 0.006, 4).c("leather").slab(-0.06, 0.074, -0.19, 0.05, 0.012, 0.05, "");
      s.c("iron").lathe(0.045, 0.125, -0.142, [[0, 0.024], [-0.005, 0.024], [-0.005, 0.017], [0, 0.017]], N(6), "z", { open: 1 }).c("opt").slab(0.05, 0.2, -0.142, 0.03, 0.022, 0.018, "").c("iron").bar([0.045, 0.16, -0.14], [0.05, 0.205, -0.142], 0.005, 4);
      s.move(0.0, 0.165, 0).turn("z", tilt);
      // Rahmen: drei Spanten umfassen alle Rohre, Längsholme
      for (const x of [-0.2, 0.0, 0.2]) {
        s.c(x ? 0.35 : 0.5).slab(x, -0.016, 0, 0.018, 0.012, 0.35, "").slab(x, 0.224, 0, 0.018, 0.01, 0.35, "").both((e) => s.slab(x, -0.016, e * 0.17, 0.018, 0.25, 0.01, ""));
      }
      s.c("iron").both((e) => s.slab(0, -0.03, e * 0.1, 0.46, 0.016, 0.02, ""));
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 4; c++) {
          const y = 0.028 + r * 0.077,
            z = (c - 1.5) * 0.081;
          s.lathe(0, y, z, [[0.45, 0.62, 0.92][r], [-0.272, 0.034], [-0.266, 0.0375], [0.256, 0.0375], "white", [0.258, 0.0375], [0.274, 0.0365], "pit", [0.274, 0.0305], [0.262, 0.03], "brass", [0.262, 0.026], [0.284, 0.0225], [0.312, 0.009], [0.318, 0]], hi ? 9 : 6, "x", { open: 1 });
          s.c("pit").plate(ring("x", 0, y, z, 0.03, -0.2725, hi ? 8 : 5), DIR["-x"]);
          if (hi) s.c("iron").plate(ring("x", 0, y, z, 0.013, -0.274, 5), DIR["-x"]);
        }
    });
    return { muz: [0, 1, 2, 3, 4, 5].map((i) => {
      const y = 0.028 + (i % 3) * 0.077;
      return [tur, 0.3 * cos(tilt) - y * sin(tilt), 0.165 + 0.3 * sin(tilt) + y * cos(tilt), (i - 2.5) * 0.05];
    }) };
  };

  // Skimmer: Luftkissen mit Schürze, zwei großen Mantelpropellern und Hubgebläse
  M.s = (part) => {
    const hi = fein();
    const hull = part("hull", (s) => {
      // Umriss mit runden Ecken, k = Abstand vom Kern; die Schürze ist in Falten gelegt
      const m = hi ? 9 : 4,
        out = (k, fold = 0) =>
          [[0.36, 0.2], [-0.44, 0.25], [-0.44, -0.25], [0.36, -0.2]].flatMap(([x, z], j) =>
            Array.from({ length: m }, (_, i) => {
              const t = ((j + i / (m - 1)) * PI) / 2,
                q = k * (1 + (i % 2 ? fold : -fold));
              return [x + cos(t) * q * (j % 3 ? 0.75 : 1.25), z + sin(t) * q];
            }),
          ),
        // zwischen den Ecken weitere Stützpunkte, damit auch die geraden Seiten Falten werfen
        long = (k, fold) => {
          const P = out(k, fold);
          return P.flatMap((p, i) => {
            const q = P[(i + 1) % P.length],
              l = hypot(q[0] - p[0], q[1] - p[1]),
              n = hi && l > 0.12 ? 2 * Math.round(l / 0.09) : l > 0.12 ? 2 : 1,
              o = unitv([q[1] - p[1], 0, p[0] - q[0]]);
            return Array.from({ length: n }, (_, u) => {
              const g = u ? (u % 2 ? fold : -fold) * k * 0.8 : 0;
              return [mix(p[0], q[0], u / n) + o[0] * g, mix(p[1], q[1], u / n) + o[2] * g];
            });
          });
        },
        lift = (y, k, fold = 0) => long(k, fold).map(([x, z]) => [x, y, z]);
      s.c("rub").shell([lift(0.0, 0.082, 0.07), lift(0.018, 0.118, 0.055), lift(0.05, 0.142, 0.045), lift(0.082, 0.143, 0.03), lift(0.112, 0.124, 0.01)], { g: 1, cap: [0, 0] });
      // Scheuerleiste, Bordwand, Deck
      s.c("iron").shell([lift(0.108, 0.126), lift(0.108, 0.132), lift(0.12, 0.132), lift(0.12, 0.122)], { cap: [0, 0] });
      s.c(0.5).shell([lift(0.118, 0.122), lift(0.158, 0.112)], { cap: [0, 0] }).c(0.75).shell([lift(0.158, 0.112), lift(0.165, 0.108), lift(0.165, 0.096)], { cap: [0, 0] });
      s.c("deck").plate(lift(0.1625, 0.1), DIR.y);
      const top = (x, q, f) => s.on([x, 0.8, q], [0, -1, 0], f);
      // Bugrampe mit Warnkante, weiße Marken
      s.c(0.6).slab(0.42, 0.163, 0, 0.1, 0.006, 0.24, "b").c("haz").slab(0.462, 0.169, 0, 0.012, 0.0015, 0.24, "b").c("white").slab(0.29, 0.1632, 0, 0.012, 0.0015, 0.46, "b");
      // Aufbau mit Scheiben ringsum, Brücke
      const C = (x, w, y) => [x, y, w];
      s.wedge([[0.215, 0.163, 0.172, ""], [-0.235, 0.163, 0.18, 0.5], [-0.225, 0.256, 0.166, 0.72], [0.15, 0.256, 0.16, 0.6]], 0.62);
      s.wedge([[0.152, 0.256, 0.128, ""], [-0.0, 0.256, 0.128, 0.7], [0.002, 0.338, 0.112, 0.95], [0.108, 0.338, 0.108, 0.7]], 0.8);
      const W = (u, q) => [mix(0.152, 0.108, u), mix(0.256, 0.338, u), q * (1 - u * 0.15)];
      s.both((e) => {
        s.pane([W(0.16, e * 0.005), W(0.16, e * 0.12), W(0.86, e * 0.12), W(0.86, e * 0.005)], [0.88, 0.47, 0], 0.55);
        s.on([0.07, 0.3, e * 0.6], [0, 0, -e], () => s.pane([[-0.058, 0, -0.028], [0.056, 0, -0.028], [0.034, 0, 0.028], [-0.058, 0, 0.028]].map(([x, y, q]) => [x, y, -q * e]), DIR.y, 0.55));
        // Seite des Aufbaus: Bullaugen, Tür, Rettungsring, Handlauf
        for (const x of [0.105, 0.045]) s.on([x, 0.212, e * 0.6], [0, 0, -e], () => s.lathe(0, 0, 0, [0.45, [0, 0.021], [0.005, 0.02], "glass", [0.005, 0.014], [0.003, 0]], N(7), "y"));
        s.on([-0.045, 0.21, e * 0.6], [0, 0, -e], () => s.c(0.78).slab(0, 0, 0, 0.055, 0.005, 0.078, "b", [0.94, 0.95]).c("iron").slab(0.015, 0.005, 0, 0.008, 0.005, 0.014, "b"));
        s.on([-0.155, 0.212, e * 0.6], [0, 0, -e], () => s.lathe(0, 0.006, 0, ["#d8d2c2", [-0.008, 0.026], [0, 0.036], [0.008, 0.026], [0, 0.018], [-0.008, 0.026]], N(8), "y", { open: 1 }).c("#c8683a").rep(hi ? 4 : 2, (i) => s.push().turn("y", (i / (hi ? 4 : 2)) * TAU + 0.6).slab(0.026, -0.0015, 0, 0.021, 0.0165, 0.012, "").pop()));
        // Reling
        s.c("iron");
        const R = [[0.33, 0.235], [0.2, 0.262], [0.05, 0.276], [-0.1, 0.29], [-0.25, 0.302]];
        for (const y of hi ? [0.19, 0.212] : [0.212]) s.tube(R.map(([x, q]) => [x, y, e * q]), 0.0026, 3);
        for (const [x, q] of R) s.bar([x, 0.163, e * q], [x, 0.212, e * q], 0.0032, 3);
        // Kisten, Taue, Lichter
        s.at([-0.09, 0.163, e * 0.232], () => (e > 0 ? s.chest(0.13, 0.045, 0.062, "can") : s.bale(0.14, 0.024, "x")));
        s.at([0.07, 0.163, e * 0.225], () => (e > 0 ? s.keg(0.05, 0.026, 0.5) : s.chest(0.1, 0.04, 0.055, "can")));
        s.at([0.385, 0.165, e * 0.185], () => s.beam(0.02, 0.6));
        s.c("haz").slab(-0.44, 0.164, e * 0.3, 0.13, 0.002, 0.035, "b");
        // Mantelpropeller: Ring mit Lippe, Leitwerk, Nabe, Pylon
        s.lathe(-0.4, 0.33, e * 0.165, [0.9, [-0.055, 0.128], [-0.058, 0.133], [-0.03, 0.144], "white", [-0.004, 0.1475], [0.008, 0.148], 0.9, [0.012, 0.148], [0.052, 0.149], 0.6, [0.062, 0.146], [0.066, 0.138], "pit", [0.056, 0.13], [-0.055, 0.126]], N(13), "x", { open: 1 });
        s.c(0.5).slab(-0.4, 0.16, e * 0.165, 0.1, 0.05, 0.11, "b", [0.75, 0.45]).lathe(-0.4, 0.33, e * 0.165, ["gun", [-0.062, 0.012], [-0.05, 0.026], [0.02, 0.031], [0.05, 0.022], [0.062, 0]], N(7), "x", { both: 1 });
        s.c("gun");
        for (let i = 0; i < 4; i++) s.push().move(-0.375, 0.33, e * 0.165).turn("x", PI / 4 + (i * PI) / 2).slab(0, 0.026, 0, 0.034, 0.104, 0.008, "bt").pop();
        for (const q of [0.108, 0.165, 0.222]) s.c(q == 0.165 ? 0.75 : 0.55).shell([-0.005, 0.005].map((t) => [[-0.462, 0.222, e * q + t], [-0.545, 0.222, e * q + t * 0.3], [-0.552, 0.436, e * q + t * 0.3], [-0.47, 0.436, e * q + t]]));
        s.c("iron").slab(-0.5, 0.166, e * 0.165, 0.05, 0.056, 0.13, "b", [0.7, 1]).slab(-0.505, 0.436, e * 0.165, 0.05, 0.008, 0.13, "");
      });
      // Hubgebläse hinter der Brücke mit Schutzgitter
      s.lathe(-0.115, 0.256, 0, [0.5, [0, 0.105], [0.026, 0.101], 0.8, [0.03, 0.098], [0.03, 0.086], "pit", [0.004, 0.084], [0.004, 0]], N(12), "y");
      s.c("iron").rep(hi ? 8 : 6, (i) => s.push().move(-0.115, 0.268, 0).turn("y", (i * TAU) / (hi ? 8 : 6)).plate([[0.014, 0.004, -0.008], [0.08, 0.008, -0.022], [0.08, -0.004, 0.018], [0.014, -0.003, 0.008]], DIR.y).pop());
      s.lathe(-0.115, 0.262, 0, ["gun", [0, 0.02], [0.018, 0.016], [0.024, 0]], N(6), "y");
      if (hi) for (const r of [0.04, 0.066]) s.lathe(-0.115, 0.287, 0, ["iron", [0, r - 0.0025], [0.004, r]], 14, "y", { open: 1 });
      if (hi) s.c("iron").rep(4, (i) => s.push().move(-0.115, 0.289, 0).turn("y", (i * PI) / 4 + 0.2).bar([-0.09, 0, 0], [0.09, 0, 0], 0.0025, 3).pop());
      // Mast mit Radarbalken, Rettungsinsel, Antennenfuß, Nummer
      s.lathe(0.03, 0.338, 0, ["iron", [0, 0.013], [0.05, 0.009], [0.13, 0.006]], 6, "y").c("white").slab(0.03, 0.4, 0, 0.016, 0.018, 0.13, "").c("iron").tube([[0.03, 0.445, -0.05], [0.03, 0.445, 0.05]], 0.003, 3);
      top(-0.2, 0.1, () => s.c("white").lathe(0, 0.02, 0, [[-0.04, 0.014], [-0.034, 0.02], [0.034, 0.02], [0.04, 0.014]], N(6), "x", { both: 1 }));
      top(0.055, 0.075, () => s.c("white").slab(0, 0, 0, 0.06, 0.002, 0.05, "b"));
      s.digits(19, -0.2, 0.139, 1, 0.034).digits(19, -0.2, 0.139, -1, 0.034);
      top(-0.205, -0.1, () => s.mount(0.6));
    });
    part("props", { at: [[-0.41, 0.33, 0.165], [-0.41, 0.33, -0.165]], mv: "spin", ax: [1, 0, 0], sp: 26 }, (s) => {
      for (let i = 0; i < 5; i++) s.push().turn("x", (i * TAU) / 5).c("ash").plate([[-0.012, 0.022, -0.008], [0.012, 0.022, 0.008], [0.006, 0.108, 0.02], [-0.006, 0.108, -0.014]], DIR.x, 1).c("haz").plate([[-0.006, 0.108, -0.014], [0.006, 0.108, 0.02], [0.004, 0.121, 0.017], [-0.004, 0.121, -0.012]], DIR.x, 1).pop();
      s.lathe(-0.016, 0, 0, ["bright", [0, 0.026], [-0.03, 0.02], [-0.048, 0]], N(6), "x");
    });
    part("whip", { at: [-0.205, 0.258, -0.1], par: hull, mv: "whip" }, (s) => s.whip(0, 0, 0, 0.22, 0));
    const tur = part("turret", { at: [0.33, 0.164, 0], par: hull, mv: "aim" }, (s) => {
      s.lathe(0, 0, 0, ["iron", [0, 0.092], [0.01, 0.092], 0.6, [0.012, 0.086], [0.05, 0.081], 0.92, [0.076, 0.064], [0.092, 0.034], [0.095, 0]], N(11), "y").bolts(0.01, 0.088, 12, 0.004);
      s.c(0.5).slab(0.07, 0.018, 0, 0.05, 0.05, 0.096, "", [0.7, 0.86], [-0.006, 0]);
      s.on([-0.02, 0.6, 0.028], [0, -1, 0], () => s.port(0.026, 0.8, 6)).on([0.02, 0.6, -0.034], [0, -1, 0], () => s.scope(0.5, 0.02, 0.018));
      s.both((e) => s.c("can").slab(0.03, 0.02, e * 0.088, 0.055, 0.038, 0.024, "b"));
    });
    const gun = part("gun", { at: [0.09, 0.046, 0], par: tur, mv: "recoil" }, (s) => s.both((e) => s.lathe(0, 0, e * 0.024, ["iron", [0, 0.0155], [0.02, 0.0155], "gun", [0.022, 0.0125], [0.062, 0.0118], "iron", [0.064, 0.0078], [0.135, 0.0072], [0.137, 0.0115], [0.162, 0.0125], [0.162, 0.0075], "pit", [0.15, 0.0065], [0.15, 0]], N(6), "x", { open: 1 })));
    return { muz: [[gun, 0.162, 0, 0.024], [gun, 0.162, 0, -0.024]] };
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
      /** Neues Teil: Name, Lage und Bewegung (darf fehlen), Bauanweisung für net() oder Nummer des Teils mit demselben Netz; ao wie bei done(). Liefert seine Nummer. */
      part = (id, o, f, ao) => {
        if (typeof o == "function") [o, f, ao] = [{}, o, f];
        if (o.mv == "spin") o.ax = o.ax || DIR.y;
        // Was schwimmt, fliegt oder über dem Rumpf schwebt, bekommt keine Verschattung vom Boden her
        const free = !u.land || o.mv == "recoil" || o.mv == "spin";
        return parts.push({ id, ...o, mesh: f >= 0 ? parts[f].mesh : net(f, ao || (free ? { ground: false } : {})) }) - 1;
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
        for (let e = 0; e < 8; e++) {
          // Exemplare dürfen gewendet und gedreht sein (siehe seat in army.js): Ecken einzeln umrechnen
          const [x, y, z] = [0, 1, 2].map((j) => p.mesh.box[(e >> j) & 1][j]),
            [u, a] = [c[3] ? -x : x, c[4] || 0],
            q = [u * cos(a) - y * sin(a), u * sin(a) + y * cos(a), c[3] ? -z : z];
          for (let j = 0; j < 3; j++) {
            lo[j] = Math.min(lo[j], q[j] + c[j] + o[j]);
            hi[j] = Math.max(hi[j], q[j] + c[j] + o[j]);
          }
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
