// Modellbaukasten: baut Netze aus Grundkörpern, glättet Normalen und backt Verschattung ein.
// Läuft ohne WebGL, deshalb in Node testbar. Ergebnis für GL.mesh(): Shape.make()….done().
//
//   const s = Shape.make();
//   s.col("#5c6148").box(0, 0.1, 0, 1, 0.2, 0.5, { bev: 0.03 });      // Mitte x/z, Unterkante y, Breite/Höhe/Tiefe
//   s.team(0.6).cyl(0, 0.3, 0, 0.2, 0.1, 16);                          // Spielerfarbe, 0 dunkel … 1 hell
//   s.mir(() => s.col("#222", "dark").cyl(0.3, 0.1, 0.25, 0.1, 0.05, 12, { ax: "z" }));  // beide Seiten (z gespiegelt)
//   const m = s.done();
//
// Vorne ist +x, oben +y, rechts +z. Ein Hexfeld ist 1,73 breit; Landeinheiten sind etwa 0,9–1,2 lang.
// Alle Funktionen geben s zurück (verkettbar). move/turn/size wirken bis zum passenden pop().
const Shape = (() => {
  // Werkstoffe; wie sie aussehen, steht in skin.js. Neue nur hinten anhängen: Die Nummern stecken in den Shadern
  const MAT = {
    matte: 0,
    team: 1, // Spielerfarbe, Rot-Anteil = Helligkeit
    metal: 2,
    dark: 3, // Gummi, Ketten
    glass: 4,
    lamp: 5, // leuchtet nur nachts
    glow: 6, // leuchtet immer
    leaf: 7, // wiegt sich im Wind
    flag: 8, // weht, Spielerfarbe
    wet: 9, // Haut, nasser Stein: glänzt
    canvas: 10, // Tuch, Plane
    wood: 11, // Bretter
    brick: 12, // Ziegelmauer
    roof: 13, // Dachziegel
    plaster: 14, // Putz
    concrete: 15,
    stone: 16, // Mauer aus Quadern
    rust: 17,
    tin: 18, // Wellblech
    bark: 19, // Rinde
    chrome: 20, // blankes Metall: Messing, Kupfer, polierter Stahl
    thatch: 21, // Stroh
    tiles: 22, // Dachziegel in Spielerfarbe
    cloth: 23, // Tuch in Spielerfarbe, hängt still: Markise, Banner
    pane: 24, // Fensterscheibe: bei Tag Glas, nachts brennt in manchen Licht. Rot Helligkeit, Grün Anteil, Blau Zufall je Scheibe
    cobble: 25, // Pflaster
  };
  const rgb = (c) => {
    if (Array.isArray(c)) return c;
    let h = c.replace("#", "");
    if (h.length == 3) h = [...h].map((x) => x + x).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    norm = (a) => {
      const l = Math.hypot(...a) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    lerp = (a, b, t) => a + (b - a) * t;
  // 3x4-Matrix als Zeilen
  const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
    mul = (a, b) => {
      const o = [];
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 4; c++)
          o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c == 3 ? a[r * 4 + 3] : 0));
      return o;
    },
    app = (m, p) => [
      m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
      m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
      m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
    ];
  /** Zerlegt ein einfaches Vieleck [[a, b], …] in Dreiecke (Ohren abschneiden). */
  function ears(q) {
    const area = q.reduce((s, p, i) => {
        const n = q[(i + 1) % q.length];
        return s + p[0] * n[1] - n[0] * p[1];
      }, 0),
      ix = q.map((_, i) => i),
      out = [],
      cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (area < 0) ix.reverse();
    let guard = 0;
    while (ix.length > 3 && guard++ < 999) {
      let cut = false;
      for (let i = 0; i < ix.length; i++) {
        const a = q[ix[(i + ix.length - 1) % ix.length]],
          b = q[ix[i]],
          c = q[ix[(i + 1) % ix.length]];
        if (cr(a, b, c) <= 1e-12) continue;
        if (ix.some((k) => q[k] !== a && q[k] !== b && q[k] !== c && cr(a, b, q[k]) >= 0 && cr(b, c, q[k]) >= 0 && cr(c, a, q[k]) >= 0))
          continue;
        out.push([ix[(i + ix.length - 1) % ix.length], ix[i], ix[(i + 1) % ix.length]]);
        ix.splice(i, 1);
        cut = true;
        break;
      }
      if (!cut) break;
    }
    if (ix.length == 3) out.push([...ix]);
    return out;
  }

  let fine = 1; // Rundungen: so viel mal mehr Ecken, je nach Güte
  const segs = (n) => (n < 8 || fine == 1 ? n : Math.min(56, 2 * Math.round((n * fine) / 2)));

  function make(seed = 1) {
    const F = []; // Dreiecke: { p: [a, b, c], c: [r, g, b, m], g: Glättungsgruppe }
    let M = ID,
      flip = false,
      col = [170, 170, 165, 0],
      jit = 0,
      grp = 0,
      rs = seed >>> 0 || 1;
    const st = [];
    const rnd = () => {
      rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0;
      return rs / 4294967296;
    };
    const tri = (a, b, c, g = grp) => {
      let k = col;
      if (jit && col[3] != MAT.team && col[3] != MAT.flag) {
        const v = 1 + (rnd() - 0.5) * jit * 2;
        k = [col[0] * v, col[1] * v, col[2] * v, col[3]].map((x) => Math.max(0, Math.min(255, x)));
      }
      const p = [app(M, a), app(M, b), app(M, c)];
      if (flip) [p[1], p[2]] = [p[2], p[1]];
      F.push({ p, c: k, g });
    };
    /** Ebene Fläche; out zeigt nach außen und legt die Vorderseite fest. */
    const face = (l, out, g) => {
      const n = [0, 0, 0];
      for (let i = 0; i < l.length; i++) {
        const a = l[i],
          b = l[(i + 1) % l.length];
        n[0] += (a[1] - b[1]) * (a[2] + b[2]);
        n[1] += (a[2] - b[2]) * (a[0] + b[0]);
        n[2] += (a[0] - b[0]) * (a[1] + b[1]);
      }
      const q = out && dot(n, out) < 0 ? [...l].reverse() : l;
      for (let i = 2; i < q.length; i++) tri(q[0], q[i - 1], q[i], g);
    };
    const s = {
      // ---- Farbe ----
      /** Farbe (sRGB) und Werkstoff (Name aus MAT). */
      col(c, m = "matte") {
        col = [...rgb(c), MAT[m] ?? m];
        return s;
      },
      /** Spielerfarbe: v = 0 dunkel, 0.6 normal, 1 hell. */
      team(v = 0.6) {
        col = [v * 255, 0, 0, MAT.team];
        return s;
      },
      /** Zufällige Helligkeit je Dreieck, z. B. 0.08 – macht große Flächen lebendig. */
      jitter(v) {
        jit = v;
        return s;
      },
      // ---- Lage ----
      push() {
        st.push([M, flip]);
        return s;
      },
      pop() {
        [M, flip] = st.pop();
        return s;
      },
      move(x, y = 0, z = 0) {
        M = mul(M, [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]);
        return s;
      },
      /** Drehung um "x", "y" oder "z" im Bogenmaß. y: Nase von +x nach +z (Uhrzeigersinn von oben). */
      turn(ax, a) {
        const c = Math.cos(a),
          k = Math.sin(a);
        M = mul(
          M,
          ax == "x"
            ? [1, 0, 0, 0, 0, c, -k, 0, 0, k, c, 0]
            : ax == "y"
              ? [c, 0, -k, 0, 0, 1, 0, 0, k, 0, c, 0]
              : [c, -k, 0, 0, k, c, 0, 0, 0, 0, 1, 0],
        );
        return s;
      },
      size(x, y = x, z = x) {
        M = mul(M, [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0]);
        if (x * y * z < 0) flip = !flip;
        return s;
      },
      /** Führt f in verschobener Lage aus: s.at([x, y, z], () => …, drehung um y). */
      at(p, f, yaw = 0) {
        s.push().move(...p);
        if (yaw) s.turn("y", yaw);
        f(s);
        return s.pop();
      },
      /** Führt f zweimal aus, das zweite Mal an der Längsachse (z) gespiegelt. */
      mir(f) {
        f(s, 1);
        s.push().size(1, 1, -1);
        f(s, -1);
        return s.pop();
      },
      /** f(i, 0..1) n-mal. */
      rep(n, f) {
        for (let i = 0; i < n; i++) f(i, n > 1 ? i / (n - 1) : 0);
        return s;
      },
      // ---- Grundkörper ----
      tri(a, b, c, out) {
        face([a, b, c], out);
        return s;
      },
      /** Ebenes Vieleck im Raum; out = ungefähre Richtung nach außen. two: beidseitig. */
      plate(l, out, two) {
        face(l, out);
        if (two) face([...l].reverse(), out && out.map((x) => -x));
        return s;
      },
      /**
       * Kasten: Mitte x/z, Unterkante y, Maße w (x), h (y), d (z).
       * o: { bev: Fase, top: [kx, kz] Maßstab der Oberseite, lean: [dx, dz] Verschiebung der Oberseite }
       */
      box(x, y, z, w, h, d, o = {}) {
        const [kx, kz] = o.top || [1, 1],
          [lx, lz] = o.lean || [0, 0],
          b = Math.min(o.bev || 0, w * 0.49, h * 0.49, d * 0.49),
          ix = 1 - (2 * b) / w,
          iy = 1 - (2 * b) / h,
          iz = 1 - (2 * b) / d,
          P = (u, v, q) => {
            const t = (v + 1) / 2;
            return [x + (u * w * lerp(1, kx, t)) / 2 + lx * t, y + t * h, z + (q * d * lerp(1, kz, t)) / 2 + lz * t];
          },
          C = [x + lx / 2, y + h / 2, z + lz / 2],
          put = (l) => {
            const m = l.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]).map((v) => v / l.length);
            face(l, sub(m, C));
          },
          S = [-1, 1],
          ring = [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ];
        for (const e of S) {
          put(ring.map(([a, c]) => P(e, a * iy, c * iz)));
          put(ring.map(([a, c]) => P(a * ix, e, c * iz)));
          put(ring.map(([a, c]) => P(a * ix, c * iy, e)));
        }
        if (b)
          for (const e of S)
            for (const f of S) {
              put([P(e, f * iy, -iz), P(e, f * iy, iz), P(e * ix, f, iz), P(e * ix, f, -iz)]);
              put([P(e, -iy, f * iz), P(e, iy, f * iz), P(e * ix, iy, f), P(e * ix, -iy, f)]);
              put([P(-ix, e, f * iz), P(ix, e, f * iz), P(ix, e * iy, f), P(-ix, e * iy, f)]);
              for (const g of S) put([P(e, f * iy, g * iz), P(e * ix, f, g * iz), P(e * ix, f * iy, g)]);
            }
        return s;
      },
      /**
       * Zylinder/Kegel: beginnt bei (x, y, z) und läuft h weit entlang der Achse o.ax ("y" Vorgabe, "x", "z").
       * o: { r2: Radius am Ende, bev: Fase am Ende, cap: false = offen, from/to: Winkelbereich }
       */
      cyl(x, y, z, r, h, n = 12, o = {}) {
        n = segs(n);
        const r2 = o.r2 ?? r,
          ax = o.ax || "y",
          b = Math.min(o.bev || 0, r2, Math.abs(h)) * (Math.sign(h) || 1),
          at = (rad, t, a) => {
            const u = Math.cos(a) * rad,
              v = Math.sin(a) * rad;
            return ax == "y" ? [x + u, y + t, z + v] : ax == "x" ? [x + t, y + u, z + v] : [x + v, y + u, z + t];
          },
          dir = ax == "y" ? [0, 1, 0] : ax == "x" ? [1, 0, 0] : [0, 0, 1],
          g = ++grp,
          R = [[r, 0], ...(b ? [[r2, h - b], [r2 - Math.abs(b), h]] : [[r2, h]])],
          sg = Math.sign(h) || 1;
        for (let k = 1; k < R.length; k++)
          for (let i = 0; i < n; i++) {
            const a = (i / n) * 6.283185,
              c = ((i + 1) / n) * 6.283185,
              m = (a + c) / 2,
              q = [at(R[k - 1][0], R[k - 1][1], a), at(R[k - 1][0], R[k - 1][1], c), at(R[k][0], R[k][1], c), at(R[k][0], R[k][1], a)],
              out = sub(at(1, 0, m), at(0, 0, m)),
              sl = (R[k - 1][0] - R[k][0]) / (R[k][1] - R[k - 1][1] || 1e-6);
            face(R[k][0] < 1e-5 ? q.slice(0, 3) : R[k - 1][0] < 1e-5 ? [q[0], q[2], q[3]] : q, out.map((v, j) => v + dir[j] * sl), g);
          }
        if (o.cap !== false) {
          const e = R[R.length - 1],
            cap = (rad, t, d) => rad > 1e-5 && face(Array.from({ length: n }, (_, i) => at(rad, t, (i / n) * 6.283185)), d.map((v) => v * sg));
          cap(r, 0, dir.map((v) => -v));
          cap(e[0], e[1], dir);
        }
        return s;
      },
      /** Kugel um (x, y, z). o: { sy, sx, sz: Streckung, half: nur obere Hälfte, rough: Unregelmäßigkeit } */
      ball(x, y, z, r, n = 12, o = {}) {
        if (!o.rough) n = segs(n);
        const g = ++grp,
          m = Math.max(3, n >> 1),
          V = [],
          v0 = o.half ? 0 : -m;
        for (let j = v0; j <= m; j += o.half ? 1 : 2) {
          const e = (j / m) * 1.570796,
            row = [];
          for (let i = 0; i < n; i++) {
            const a = (i / n) * 6.283185,
              k = r * (1 + (o.rough ? (rnd() - 0.5) * o.rough : 0));
            row.push([
              x + Math.cos(a) * Math.cos(e) * k * (o.sx || 1),
              y + Math.sin(e) * k * (o.sy || 1),
              z + Math.sin(a) * Math.cos(e) * k * (o.sz || 1),
            ]);
          }
          V.push(Math.abs(j) == m ? row.map(() => row[0]) : row);
        }
        for (let j = 1; j < V.length; j++)
          for (let i = 0; i < n; i++) {
            const k = (i + 1) % n,
              q = [V[j - 1][i], V[j - 1][k], V[j][k], V[j][i]],
              c = q.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4, a[2] + p[2] / 4], [0, 0, 0]);
            const l = j == V.length - 1 ? q.slice(0, 3) : !o.half && j == 1 ? [q[0], q[2], q[3]] : q;
            face(l, sub(c, [x, y, z]), g);
          }
        if (o.half) face(V[0], [0, -1, 0]);
        return s;
      },
      /** Rohr entlang der Punkte. r: Radius oder Funktion t => Radius. */
      tube(l, r, n = 6, o = {}) {
        n = segs(n);
        const g = ++grp,
          R = l.map((p, i) => {
            const d = norm(sub(l[Math.min(l.length - 1, i + 1)], l[Math.max(0, i - 1)])),
              u = norm(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])),
              v = cross(d, u),
              k = typeof r == "function" ? r(i / (l.length - 1)) : r;
            return Array.from({ length: n }, (_, j) => {
              const a = (j / n) * 6.283185;
              return p.map((x, c) => x + (u[c] * Math.cos(a) + v[c] * Math.sin(a)) * k);
            });
          });
        for (let i = 1; i < R.length; i++)
          for (let j = 0; j < n; j++) {
            const k = (j + 1) % n,
              q = [R[i - 1][j], R[i - 1][k], R[i][k], R[i][j]],
              c = q.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4, a[2] + p[2] / 4], [0, 0, 0]),
              mid = l[i].map((x, m) => (x + l[i - 1][m]) / 2);
            face(q, sub(c, mid), g);
          }
        if (o.cap !== false) {
          face(R[0], sub(l[0], l[1]));
          face(R[R.length - 1], sub(l[l.length - 1], l[l.length - 2]));
        }
        return s;
      },
      /**
       * Grundriss [[x, z], …] von y0 bis y1 hochgezogen.
       * o: { top: Maßstab der Oberseite (Zahl oder [kx, kz]) um die Mitte, bev: Fase oben, round: Seiten glätten }
       */
      ext(poly, y0, y1, o = {}) {
        return prism(poly, y0, y1, o, (a, b, t) => [a, t, b], [0, 1, 0]);
      },
      /** Seitenansicht [[x, y], …], in z von z0 bis z1 ausgezogen. o wie bei ext (bev an beiden Seiten). */
      side(poly, z0, z1, o = {}) {
        return prism(poly, z0, z1, { ...o, both: 1 }, (a, b, t) => [a, b, t], [0, 0, 1]);
      },
      /**
       * Verbindet Querschnitte (je gleich viele Punkte [x, y, z]).
       * o: { cap: false = Enden offen, open: Ringe nicht schließen, flat: kantig, mid: [[x, y, z], …] innere Achse }
       */
      loft(R, o = {}) {
        const g = o.flat ? undefined : ++grp,
          n = R[0].length,
          mid = (r) => r.reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n, a[2] + p[2] / n], [0, 0, 0]),
          C = o.mid || R.map(mid);
        for (let i = 1; i < R.length; i++)
          for (let j = 0; j < (o.open ? n - 1 : n); j++) {
            const k = (j + 1) % n,
              q = [R[i - 1][j], R[i - 1][k], R[i][k], R[i][j]],
              c4 = q.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4, a[2] + p[2] / 4], [0, 0, 0]),
              c = C[i].map((x, t) => (x + C[i - 1][t]) / 2);
            face(q.slice(0, 3), sub(c4, c), g);
            face([q[0], q[2], q[3]], sub(c4, c), g);
          }
        if (o.cap !== false) {
          face(R[0], sub(C[0], C[1]));
          face(R[R.length - 1], sub(C[R.length - 1], C[R.length - 2]));
        }
        return s;
      },
      /**
       * Schiffsrumpf aus Spanten von vorn nach hinten:
       * [[x, halbe Breite an Deck, halbe Breite an der Wasserlinie, Kiel y, Deck y], …]; Wasserlinie bei y = 0.
       * o: { paint: Farbe des Unterwasserschiffs, stripe: Höhe, ab der die aktuelle Farbe gilt }
       */
      hull(S, o = {}) {
        const up = S.map(([x, a, b, , d]) => [
            [x, d, a],
            [x, d * 0.45, lerp(b, a, 0.42)],
            [x, o.stripe || 0, b],
          ]),
          lo = S.map(([x, , b, k]) => [
            [x, o.stripe || 0, b],
            [x, k * 0.6, b * 0.72],
            [x, k, b * 0.16],
          ]),
          mid = S.map(([x, , , k, d]) => [x, (d + k) / 2, 0]),
          c0 = col;
        s.mir(() => {
          s.loft(up, { cap: false, open: 1, mid });
          if (o.paint) s.col(o.paint);
          s.loft(lo, { cap: false, open: 1, mid });
          col = c0;
        });
        // Deck, Kiel, Bug und Heckspiegel
        for (let i = 1; i < S.length; i++) {
          const [x0, a0, , k0, d0] = S[i - 1],
            [x1, a1, , k1, d1] = S[i];
          face([[x0, d0, -a0], [x0, d0, a0], [x1, d1, a1], [x1, d1, -a1]], [0, 1, 0]);
          face([[x0, k0, -S[i - 1][2] * 0.16], [x0, k0, S[i - 1][2] * 0.16], [x1, k1, S[i][2] * 0.16], [x1, k1, -S[i][2] * 0.16]], [0, -1, 0]);
        }
        for (const [i, j] of [
          [0, S.length - 1],
          [S.length - 1, 0],
        ]) {
          const h = [...up[i], ...lo[i].slice(1)];
          face([...h, ...h.map(([x, y, z]) => [x, y, -z]).reverse()], [S[i][0] - S[j][0], 0, 0]);
        }
        return s;
      },
      /** Übernimmt alle Flächen eines anderen Baukastens (vor done()). */
      add(o) {
        for (const f of o.faces) F.push({ p: f.p.map((q) => app(M, q)), c: f.c, g: f.g ? f.g + 100000 * (F.length + 1) : 0 });
        return s;
      },
      get faces() {
        return F;
      },
      rnd,
      /** Fertig: { data: ArrayBuffer (28 Byte je Ecke), n, box }. o: { smooth: Winkel in Grad, ao: Stärke 0..1, ground } */
      done: (o) => finish(F, o),
    };
    function prism(poly, t0, t1, o, P, dir) {
      const n = poly.length,
        cx = poly.reduce((a, p) => a + p[0], 0) / n,
        cy = poly.reduce((a, p) => a + p[1], 0) / n,
        k = o.top == null ? [1, 1] : Array.isArray(o.top) ? o.top : [o.top, o.top],
        area = poly.reduce((a, p, i) => a + p[0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * p[1], 0),
        sg = Math.sign(area) || 1,
        // nach innen versetzter Umriss
        inset = (q, b) =>
          q.map((p, i) => {
            const a = q[(i + n - 1) % n],
              c = q[(i + 1) % n],
              e = [p[0] - a[0], p[1] - a[1]],
              f = [c[0] - p[0], c[1] - p[1]],
              le = Math.hypot(...e) || 1,
              lf = Math.hypot(...f) || 1,
              m = [-e[1] / le - f[1] / lf, e[0] / le + f[0] / lf],
              lm = Math.hypot(...m) || 1,
              co = Math.max(0.35, lm / 2);
            return [p[0] + ((m[0] / lm) * sg * b) / co, p[1] + ((m[1] / lm) * sg * b) / co];
          }),
        sc = (q) => q.map(([a, b]) => [cx + (a - cx) * k[0], cy + (b - cy) * k[1]]),
        b = o.bev || 0,
        hi = sc(poly),
        up = t1 > t0 ? 1 : -1,
        L = [];
      if (o.both && b) L.push([inset(poly, b), t0], [poly, t0 + b * up]);
      else L.push([poly, t0]);
      if (b) L.push([hi, t1 - b * up], [inset(hi, b), t1]);
      else L.push([hi, t1]);
      const g = o.round ? ++grp : undefined;
      for (let j = 1; j < L.length; j++)
        for (let i = 0; i < n; i++) {
          const m = (i + 1) % n,
            [A, a] = L[j - 1],
            [B, c] = L[j],
            e = [poly[m][0] - poly[i][0], poly[m][1] - poly[i][1]],
            out = P(e[1] * sg, -e[0] * sg, 0),
            q = [P(...A[i], a), P(...A[m], a), P(...B[m], c), P(...B[i], c)];
          // Fasen kippen zusätzlich entlang der Achse
          const w = j == L.length - 1 && b ? up : o.both && b && j == 1 ? -up : 0,
            l = Math.hypot(...e) || 1;
          face(q, out.map((v, x) => v / l + dir[x] * w * 0.7), g);
        }
      for (const [q, d] of [
        [L[0], -up],
        [L[L.length - 1], up],
      ])
        for (const [a, c, e] of ears(q[0]))
          face([P(...q[0][a], q[1]), P(...q[0][c], q[1]), P(...q[0][e], q[1])], dir.map((v) => v * d));
      return s;
    }
    return s;
  }

  // ---------- Normalen, Verschattung, Ausgabe ----------
  // Hier vergeht beim Start und beim Laden einer Karte die meiste Rechenzeit. Deshalb laufen die Schleifen über Zahlenfelder
  // und eigene Streutabellen statt über kleine Listen und Maps; an den Rechnungen selbst ändert das nichts.
  /** Streutabelle für n Einträge: at(a, b, c) liefert die Nummer des Tripels, in der Reihenfolge des ersten Auftretens. */
  function table(n) {
    let size = 16;
    while (size < n * 2) size *= 2;
    const T = new Int32Array(size).fill(-1),
      K = new Int32Array(n * 3);
    let m = 0;
    return (a, b, c) => {
      let h = Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791);
      for (h = (h ^ (h >>> 15)) & (size - 1); T[h] >= 0; h = (h + 1) & (size - 1)) {
        const k = T[h] * 3;
        if (K[k] == a && K[k + 1] == b && K[k + 2] == c) return T[h];
      }
      K[m * 3] = a;
      K[m * 3 + 1] = b;
      K[m * 3 + 2] = c;
      return (T[h] = m++);
    };
  }
  /** Ketten: put(i, e) hängt den Eintrag e an die Kette i an; head[i], next[e] führen in dieser Reihenfolge hindurch. */
  function chains(n) {
    const head = new Int32Array(n).fill(-1),
      tail = new Int32Array(n),
      next = new Int32Array(n).fill(-1);
    return { head, next, put: (i, e) => ((head[i] < 0 ? (head[i] = e) : (next[tail[i]] = e)), (tail[i] = e)) };
  }
  const len = (x, y, z) => Math.sqrt(x * x + y * y + z * z); // Math.hypot ist ein Vielfaches langsamer
  function finish(F, o = {}) {
    const lim = Math.cos(((o.smooth ?? 38) * Math.PI) / 180),
      N = F.length,
      X = new Float64Array(N * 4), // Normale und doppelte Fläche je Dreieck
      G = new Float64Array(N), // Glättungsgruppe
      P = new Float64Array(N * 9), // Ecken
      cor = new Int32Array(N * 3), // Nummer des Orts je Ecke, Orte auf 1/2000 genau
      keep = [],
      veil = [], // Flächen mit x: 1 zeichnet niemand, sie werfen nur Verschattung auf die übrigen
      id = table(N * 3),
      at = chains(N * 3),
      lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < 9; k++) P[i * 9 + k] = F[i].p[(k / 3) | 0][k % 3];
      if (F[i].x) {
        veil.push(i);
        continue;
      }
      const [a, b, c] = F[i].p,
        n = cross(sub(b, a), sub(c, a)),
        l = Math.hypot(n[0], n[1], n[2]); // auf das letzte Bit wie eh und je: Sechsecke liegen genau auf der Glättungsgrenze
      if (l < 1e-9) continue; // entartet
      for (let x = 0; x < 3; x++) X[i * 4 + x] = n[x] / l;
      X[i * 4 + 3] = l;
      G[i] = F[i].g || 0;
      for (let y = 0; y < 3; y++) {
        const p = F[i].p[y],
          e = i * 3 + y;
        cor[e] = id(Math.round(p[0] * 2000), Math.round(p[1] * 2000), Math.round(p[2] * 2000));
        at.put(cor[e], e);
        for (let x = 0; x < 3; x++) {
          if (p[x] < lo[x]) lo[x] = p[x];
          if (p[x] > hi[x]) hi[x] = p[x];
        }
      }
      keep.push(i);
    }
    /** Gehören die Dreiecke i und j an ihrer Naht glatt zusammen? Innerhalb eines runden Körpers großzügiger als zwischen Fremden. */
    const wide = Math.min(lim, 0.5),
      lap = (i, j) => X[i * 4] * X[j * 4] + X[i * 4 + 1] * X[j * 4 + 1] + X[i * 4 + 2] * X[j * 4 + 2],
      soft = (i, j, c) => c > (G[i] && G[j] == G[i] ? wide : lim);
    const m = [0, 0, 0]; // Normale der Ecke e
    const nrm = (i, e) => {
      let a = 0,
        b = 0,
        c = 0;
      for (let k = at.head[cor[e]]; k >= 0; k = at.next[k]) {
        const j = (k / 3) | 0;
        if (j != i && !soft(i, j, lap(i, j))) continue;
        const w = X[j * 4 + 3];
        a += X[j * 4] * w;
        b += X[j * 4 + 1] * w;
        c += X[j * 4 + 2] * w;
      }
      const l = len(a, b, c) || 1;
      m[0] = a / l;
      m[1] = b / l;
      m[2] = c / l;
    };
    // Kanten: Welche Dreiecke teilen sich welche Kante? Eine Kante heißt nach der Ecke, der sie gegenüberliegt
    const eid = table(N * 3),
      edge = new Int32Array(N * 3),
      at2 = chains(N * 3);
    for (const i of keep)
      for (let x = 0; x < 3; x++) {
        const a = cor[i * 3 + ((x + 1) % 3)],
          b = cor[i * 3 + ((x + 2) % 3)],
          e = i * 3 + x;
        edge[e] = eid(a < b ? a : b, a < b ? b : a, 0);
        at2.put(edge[e], e);
      }
    /** Knick des Dreiecks i an der Kante gegenüber der Ecke x: Sinus des halben Winkels, außen positiv, in Kehlen negativ. */
    const fold = (i, x) => {
      const a = cor[i * 3 + ((x + 1) % 3)],
        b = cor[i * 3 + ((x + 2) % 3)],
        e = (i * 3 + ((x + 1) % 3)) * 3;
      let t = 0;
      for (let k = at2.head[edge[i * 3 + x]]; k >= 0; k = at2.next[k]) {
        const j = (k / 3) | 0;
        if (j == i) continue;
        const c = lap(i, j);
        if (soft(i, j, c) || c < -0.98) continue; // weich, oder Rückseite derselben Fläche
        let q = j * 3;
        for (let y = 0; y < 3; y++)
          if (cor[j * 3 + y] != a && cor[j * 3 + y] != b) {
            q += y;
            break;
          }
        q *= 3;
        const d = X[i * 4] * (P[q] - P[e]) + X[i * 4 + 1] * (P[q + 1] - P[e + 1]) + X[i * 4 + 2] * (P[q + 2] - P[e + 2]),
          v = Math.sqrt((1 - c) / 2) * (d < 0 ? 1 : -1);
        if (Math.abs(v) > Math.abs(t)) t = v;
      }
      return t;
    };
    const ao = o.ao === 0 ? null : voxelAO(P, veil.length ? keep.concat(veil) : keep, lo, hi, o),
      n = keep.length * 3,
      buf = new ArrayBuffer(n * SIZE),
      f = new Float32Array(buf),
      i8 = new Int8Array(buf),
      u8 = new Uint8Array(buf),
      w = SIZE / 4,
      t = [0, 0, 0];
    let v = 0;
    for (const i of keep) {
      const c = F[i].c;
      for (let x = 0; x < 3; x++) t[x] = Math.round(fold(i, x) * 127);
      for (let y = 0; y < 3; y++) {
        const e = i * 3 + y,
          p = e * 3,
          a = (i * 3 + ((y + 1) % 3)) * 3,
          b = (i * 3 + ((y + 2) % 3)) * 3,
          k = v * SIZE;
        nrm(i, e);
        for (let x = 0; x < 3; x++) {
          f[v * w + x] = P[p + x];
          i8[k + 12 + x] = Math.round(m[x] * 127);
          i8[k + 20 + x] = t[x];
        }
        i8[k + 15] = Math.round((ao ? ao(P[p], P[p + 1], P[p + 2], m) : 1) * 127);
        for (let x = 0; x < 4; x++) u8[k + 16 + x] = c[x];
        i8[k + 23] = F[i].w || 0;
        f[v * w + 6] = X[i * 4 + 3] / (len(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]) || 1); // doppelte Fläche durch Grundseite
        v++;
      }
    }
    return { data: buf, n, box: [lo, hi] };
  }
  /** Byte je Ecke: Ort 3f, Normale 3b, Verschattung b, Farbe 3ub, Werkstoff ub, Knick an drei Kanten 3b, Laufrichtung b, Höhe f. */
  const SIZE = 28;
  // Feste, gleichmäßig verteilte Richtungen
  const RAYS = 40,
    DX = new Float64Array(RAYS),
    DY = new Float64Array(RAYS),
    DZ = new Float64Array(RAYS);
  for (let i = 0; i < RAYS; i++) {
    const y = 1 - (2 * (i + 0.5)) / RAYS,
      r = Math.sqrt(1 - y * y),
      a = i * 2.399963;
    DX[i] = Math.cos(a) * r;
    DY[i] = y;
    DZ[i] = Math.sin(a) * r;
  }
  /** Verschattung über ein grobes Raster: schnell genug, um alle Modelle beim Start zu backen. P: Ecken, je Dreieck neun Zahlen. */
  function voxelAO(P, keep, lo, hi, o) {
    const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 0.05),
      R = 30,
      c = span / R,
      [D0, D1, D2] = [0, 1, 2].map((x) => Math.ceil((hi[x] - lo[x]) / c) + 4),
      [l0, l1, l2] = lo,
      V = new Uint8Array(D0 * D1 * D2);
    for (const i of keep) {
      const k = i * 9,
        a0 = P[k],
        a1 = P[k + 1],
        a2 = P[k + 2],
        b0 = P[k + 3] - a0,
        b1 = P[k + 4] - a1,
        b2 = P[k + 5] - a2,
        d0 = P[k + 6] - a0,
        d1 = P[k + 7] - a1,
        d2 = P[k + 8] - a2,
        n = Math.ceil(Math.max(len(b0, b1, b2), len(d0, d1, d2), len(d0 - b0, d1 - b1, d2 - b2)) / c) + 1;
      for (let u = 0; u <= n; u++)
        for (let v = 0; v <= n - u; v++) {
          const s = u / n,
            t = v / n,
            x = Math.floor((a0 + b0 * s + d0 * t - l0) / c) + 2,
            y = Math.floor((a1 + b1 * s + d1 * t - l1) / c) + 2,
            z = Math.floor((a2 + b2 * s + d2 * t - l2) / c) + 2;
          if (x >= 0 && y >= 0 && x < D0 && y < D1) V[(z * D1 + y) * D0 + x] = 1; // draußen liegen nur Schattenkörper
        }
    }
    const low = o.ground === false ? -1e9 : ((o.ground ?? l1) - l1) / c + 2, // Boden
      str = o.ao ?? 0.85,
      id = table(keep.length * 3),
      memo = new Float64Array(keep.length * 3);
    return (px, py, pz, [n0, n1, n2]) => {
      const k = id(
        Math.round(px * 400),
        Math.round(py * 400),
        Math.round(pz * 400) * 729 + ((Math.round(n0 * 4) + 4) * 9 + Math.round(n1 * 4) + 4) * 9 + Math.round(n2 * 4) + 4,
      );
      if (memo[k]) return memo[k];
      // Ab hier in Rasterschritten
      const x0 = (px - l0) / c + n0 * 0.8 + 2,
        y0 = (py - l1) / c + n1 * 0.8 + 2,
        z0 = (pz - l2) / c + n2 * 0.8 + 2;
      let s = 0,
        w = 0;
      for (let i = 0; i < RAYS; i++) {
        const dx = DX[i],
          dy = DY[i],
          dz = DZ[i],
          m = dx * n0 + dy * n1 + dz * n2;
        if (m < 0.12) continue;
        w += m;
        for (let t = 1.7; t < 9; t += 0.9) {
          const y = y0 + dy * t;
          if (y < low) {
            s += m * 0.55 * (1 - t / 9);
            break;
          }
          const x = x0 + dx * t,
            z = z0 + dz * t;
          if (x < 0 || y < 0 || z < 0 || x >= D0 || y >= D1 || z >= D2) break;
          if (V[((z | 0) * D1 + (y | 0)) * D0 + (x | 0)]) {
            s += m * (1 - t / 11);
            break;
          }
        }
      }
      return (memo[k] = Math.max(0.12, 1 - (s / (w || 1)) * str));
    };
  }
  return {
    MAT,
    SIZE,
    make,
    ears,
    /** Feinheit der Rundungen (1 = wie angegeben): gilt für Körper, die danach entstehen. gl.js setzt sie je Güte. */
    get fine() {
      return fine;
    },
    set fine(v) {
      fine = v || 1;
    },
  };
})();
