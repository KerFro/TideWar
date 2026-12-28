// Computergegner. AI.plan(S, p, stufe) liefert die Befehle der Seite p, AI.think denselben Plan als Generator
// in kleinen Stücken. Kennt nur, was p sieht (Rules.foes), merkt sich nichts und würfelt nicht: gleicher Stand,
// gleicher Seed, gleiche Befehle.
//
// Zugrunde (march): Jede Einheit bekommt das Feld mit dem besten Wert aus Weg zum Ziel, Schüssen in der nächsten
// Runde und Antwort des Gegners. Alle Einheiten werden reihum verbessert, bis sich nichts mehr ändert.
// Angriffsrunde (strike): Feuer so verteilen, dass möglichst viel fällt. Dazu Transporte (haul), Bauen (build)
// und Kommandeursbefehle (options). Gerechnet wird in Geldwert.
// Das eigene HQ: dues schätzt, wie bald jemand davorsteht. Die Nächsten bleiben zurück, bis sie dem gewachsen sind
// (u.home: gedrosselter Drang nach vorn), und wer einen Eroberer unterwegs abfangen kann, tut es.
// Übers Meer: Wer zu Fuß nie zum gegnerischen HQ käme (u.cut), wartet am Ufer auf ein Schiff oder einen Lift
// (ferries, haul); gebaut werden dann Schiffe, Flugzeuge und nur so viele Eroberer, wie Sitze da sind.
const AI = (() => {
  const { mhp, stars, tideAt, effT, mod } = Rules;
  const KL = "ivphjsu",
    FAR = 30000,
    INF = 1e9;

  // ---------- Gewichte ----------
  const BASE = {
    lam: 0.7, // Furcht vor der gegnerischen Antwort
    mu: 0.12, // Mindestanteil, den jede weitere Bedrohung zählt
    gam: 0.82, // Abzinsung je eigenem Zug
    prog: 1, // Drang zum Ziel
    prop: 6, // so viele Züge Einkommen ist ein Gebäude wert
    hq: 260, // Anziehung des gegnerischen HQ …
    win: 6000,
    kill: 0.22, // Anteil des Einheitenwerts, der erst mit dem Abschuss fällt
    heal: 0.8,
    fix: 0.6,
    yard: 60, // eigene Fabrik blockieren …
    slip: 400, // … und ab so viel Geld ist sie auch keine Zuflucht vor dem Wasser mehr
    block: 60, // gegnerische Fabrik blockieren
    wet: 0.4,
    sink: 1e5, // Felder, auf denen das Wasser die Einheit erwischt: nur, wenn sonst nichts frei ist
    save: 0, // wem kein trockenes Feld bleibt, den holt ein Transporter: Anteil des Einheitenwerts
    spare: 1, // keine Opfergänge: Wer am Gegenschlag fiele, greift nur an, wenn das Ziel dadurch fällt
    care: 0.5, // Übermacht macht eigene Verluste billiger
    late: 0.1, // Mit jeder Runde zieht das gegnerische HQ stärker …
    from: 20, // … ab dieser Runde …
    peak: 40000, // … bis zu dieser Höhe
    calm: 4000, // … aber höchstens so hoch für alle, die einen Belagerer des eigenen HQ erreichen können
    watch: 1, // so viel von dem, was auf das eigene HQ zurollt, soll dort jemand aufhalten …
    post: 1000, // … und die Anziehung des gegnerischen HQ auf diese Wachen
    stop: 0.8, // einen Eroberer unterwegs zum eigenen HQ abfangen, Anteil an win …
    yards: 0.25, // … und wie viel davon bleibt, wenn eine eigene Fabrik daneben Verteidiger baut
    noise: 0, // Ungenauigkeit beim Bewerten von Feldern
    blind: 0, // Anteil der Bedrohungen, die übersehen werden
    idle: 0, // Anteil der Einheiten, die in einer Zugrunde vergessen werden
    lapse: 0, // Anteil der Schützen, die ihr bestes Ziel verpassen
    whim: 0.15, // persönliche Vorlieben beim Bauen, je Partie anders
    starts: [1, 0.25],
    ferry: 1, // Transporter nutzen, auch für Landungen über das Meer
    isle: 1500, // Anziehung des gegnerischen HQ, wenn man nur mit Schiff oder Flugzeug hinkommt
    pow: 1,
    cp: 40, // Geldwert eines Kommandopunkts
    loc: 1, // örtliche Übermacht macht mutig, Unterzahl vorsichtig
    mass: 1, // Einheiten sammeln sich, wo der Kampf zu gewinnen ist
    near: 0.1, // gedachter Stand: Nähe zum gegnerischen HQ
    storm: 3, // so viele Eroberer sollen vor dem gegnerischen HQ stehen
    raid: 0.2, // Drang auf ein schwach bewachtes HQ, Anteil an win
    ring: 150, // Belagerer abschirmen
    keep: 0.3, // eigenes HQ sichern, Anteil an win
    swap: 1, // Plätze tauschen: Wer vorn mehr nützt, darf nach vorn
    // Vorlieben beim Bauen, abgelesen an der Tauschbilanz vieler Partien (angerichteter durch erlittenen Schaden),
    // mit einem Zuschlag für alles, was sonst nie gebaut würde: für den Kampfwert …
    pref: {
      ...{ I: 1.2, T: 0.81, E: 1, r: 0.57, b: 1.2 },
      ...{ J: 2.6, L: 1.5, s: 2.4, K: 2.1, M: 1.8, Z: 2.2, A: 1.2, R: 1.7, F: 1.09, W: 1.3 },
      ...{ H: 0.83, X: 0.7, V: 0.39, P: 1.5, D: 1.24, S: 1.5, Y: 0.8, N: 0.3, Q: 1.6 },
    },
    want: { V: 0.3, N: 0.5, r: 0.8 }, // … und für den ganzen Wert samt Sonderaufgaben
    // … und zusätzlich auf Inseln: Über offenes Wasser anzugreifen kostet, Schiffe und weite Geschütze lohnen sich
    sea: { s: 0.5, r: 0.5, X: 0.6, D: 1.5, Y: 1.4, Q: 1.1, A: 1.5, W: 1.3, S: 1.3, F: 1.3 },
    bent: 0.1, // Zuschlag für Einheiten, die der eigene Kommandeur stärkt
    mast: 1500, // Vorherrschaft: Wert einer Radarstation …
    hold: 1, // … und welcher Anteil davon, eine eigene zu besetzen, wenn ein Eroberer in der Nähe ist
    stay: 0, // … und von einer eigenen Fabrik, die sonst nächste Runde fällt
    dom: { hq: 200, prog: 1 }, // Vorherrschaft: Punkte entscheiden, nicht das gegnerische HQ
    look: 0, // so viele Runden spielt die KI ihre Zugvarianten in Gedanken durch
    forms: [], // Varianten: abweichende Gewichte
  };
  // Cadet · Officer · Commander · Admiral. Die unteren Stufen stürmen eher drauflos, die oberen warten auf
  // gute Schüsse; die höchste spielt mehrere Pläne in Gedanken durch.
  const LV = [
    null,
    {
      ...BASE,
      ...{ hq: 9000, prog: 2, starts: [1], cp: 90, loc: 0, mass: 0, swap: 0 },
      ...{ idle: 0.35, noise: 110, blind: 0.5, lapse: 0.5, whim: 0.9, spare: 0 },
      ...{ mast: 700, hold: 0, dom: null }, // Stationen sind ihr nicht wichtiger als sonst
    },
    {
      ...BASE,
      ...{ hq: 60000, prog: 2, lam: 0.4, storm: 6, starts: [1], cp: 60, want: { V: 0.3, N: 0.5, r: 0.55, U: 1.5 } },
      ...{ noise: 15, blind: 0.08, lapse: 0.05, whim: 0.3 },
      dom: { hq: 1000, prog: 1.5 },
    },
    { ...BASE, hq: 4000, prog: 1.5, starts: [1], noise: 20, blind: 0.08, lapse: 0.08 },
    { ...BASE, look: 4, forms: [{ hq: 4000, prog: 1.5, lam: 0.5 }, { lam: 0.35 }, { lam: 1.4 }] },
  ];

  /** Fester Würfel 0..1 aus Partie, Runde, Seite und Merkmalen: Fehler sind wiederholbar. */
  const luck = (X, ...a) => Hex.hash(X.S.seed, X.S.rd, X.p, ...a) / 4294967296;

  // ---------- Geometrie ----------
  const GEO = new Map();
  function geo(W, H) {
    const k = W * 4096 + H;
    let g = GEO.get(k);
    if (!g) {
      const N = W * H,
        nb = new Int16Array(N * 6).fill(-1),
        x = new Int16Array(N),
        z = new Int16Array(N);
      Hex.topo(W, H).forEach((l, i) => {
        for (let n = 0; n < l.length; n += 2) nb[i * 6 + l[n]] = l[n + 1];
        const r = (i / W) | 0;
        z[i] = r;
        x[i] = (i % W) - ((r - (r & 1)) >> 1);
      });
      GEO.set(k, (g = { N, W, H, nb, x, z }));
    }
    return g;
  }
  const far = (g, a, b) => {
    const x = g.x[a] - g.x[b],
      z = g.z[a] - g.z[b],
      y = x + z,
      m = x < 0 ? -x : x,
      n = z < 0 ? -z : z,
      o = y < 0 ? -y : y;
    return m > n ? (m > o ? m : o) : n > o ? n : o;
  };
  /** Abstand zweier Aufstellungen: Feld a (Heck a2 oder -1) zu Feld b (Heck b2 oder -1). */
  const gap = (g, a, a2, b, b2) => {
    let n = far(g, a, b);
    if (a2 >= 0) n = Math.min(n, far(g, a2, b));
    if (b2 >= 0) {
      n = Math.min(n, far(g, a, b2));
      if (a2 >= 0) n = Math.min(n, far(g, a2, b2));
    }
    return n;
  };
  /** Ruft f für alle Felder im Abstand a bis b um i auf. */
  function ring(g, i, a, b, f) {
    const c = i % g.W,
      r = (i / g.W) | 0;
    for (let y = Math.max(0, r - b); y <= Math.min(g.H - 1, r + b); y++)
      for (let x = Math.max(0, c - b - 1); x <= Math.min(g.W - 1, c + b + 1); x++) {
        const j = y * g.W + x,
          n = far(g, i, j);
        if (n >= a && n <= b) f(j, n);
      }
  }

  // ---------- Lagebild ----------
  /** Der Stand n Runden später: gleiche Aufstellung, aber Pegel, Wetter und Befehle von dann. */
  function later(S, n) {
    const V = { ...S, rd: S.rd + n };
    if (S.wx && S.wx.on && V.rd > S.wx.till) V.wx = { ...S.wx, k: S.wx.next };
    return V;
  }
  /** S darf eine Vorschau mit eingeplantem Kommandeursbefehl sein. */
  function scene(S, p, W) {
    const g = geo(S.W, S.H),
      N = g.N,
      K = { ...S, fog: 0, U: [...S.U.filter((u) => u.p == p), ...Rules.foes(S, p)] },
      X = { S, K, p, q: 3 - p, g, N, W, M: S.mp == p, lv: [], cost: {}, dom: !!S.opt && S.opt.mode == "domination" };
    for (let n = 0; n < 16; n++) X.lv.push(tideAt(S, S.rd + n));
    X.K1 = later(K, 1);
    X.td = [0, 1, 2].map((n) => layer(S, X.lv[n], (e) => TR[e].d));
    X.wet = [0, 1, 2].map((n) => layer(S, X.lv[n], (e) => (e == "~" ? 1 : 0)));
    // Wo erwischt das Wasser jemanden, bevor er wieder zieht? soak: Landeinheiten im Wasser, ground: Schiffe auf Grund.
    // soak2, ground2: … oder zwischen dem nächsten und dem übernächsten Zug
    const any = (e, from, to) => {
      const L = X.lv.slice(from, to).map((l) => layer(S, l, (x) => (x == e ? 1 : 0)));
      return L[0].map((_, i) => L.some((a) => a[i]));
    };
    X.soak = any("~", 0, X.M ? 3 : 2);
    X.ground = any("s", 0, X.M ? 3 : 2);
    if (X.M) {
      X.soak2 = any("~", 3, 5);
      X.ground2 = any("s", 3, 5);
    }
    X.rd = Uint8Array.from(S.G, (t) => t.rd);
    X.fl = Uint8Array.from(S.G, (t) => (t.fl ? 1 : 0));
    // Ebbefenster in eigenen Zügen, gezählt ab dem nächsten eigenen Zug
    const o = X.M ? 2 : 1;
    X.eb0 = X.eb1 = -1;
    for (let t = 0; t < 7; t++) {
      if (X.lv[o + 2 * t] < 0) {
        if (X.eb0 < 0) X.eb0 = t;
        X.eb1 = t;
      } else if (X.eb0 >= 0) break;
    }
    X.hqM = X.hqF = -1;
    S.G.forEach((t, i) => {
      if (t.t == "H" && t.o == p) X.hqM = i;
      if (t.t == "H" && t.o == X.q) X.hqF = i;
    });
    X.cash = S.fund[p];
    X.incM = Rules.income(S, p);
    X.incF = Rules.income(S, X.q);
    X.thrift = 1;
    const V = X.M ? X.K1 : K,
      en = K.U.filter((u) => u.p != p),
      own = K.U.filter((u) => u.p == p);
    // Kräfteverhältnis der bewaffneten Einheiten; was der Nebel verbirgt, schätzen wir nach dem Einkommen
    const sum = (l) =>
      l.reduce((s, u) => s + (UN[u.k].armed && u.p ? (UN[u.k].c * u.hp) / mhp(u) : 0), 0);
    X.mine = sum(own);
    X.foes = sum(en);
    if (S.fog) X.foes = Math.max(X.foes, X.mine * 0.85 * Math.min(1, (X.incF + 100) / (X.incM + 100)));
    X.sup = Math.min(6, Math.max(0.3, (X.mine + X.incM + 200) / (X.foes + X.incF + 200)));
    X.care = Math.min(1.25, X.sup ** -W.care) / (1 + Math.max(0, X.cash - 1000) / 5000);
    const late = (1 + W.late) ** Math.max(0, S.rd - W.from);
    X.zeal = Math.min(Math.max(1, W.peak / W.hq), late);
    X.push = Math.min(5, late); // für Landungen
    X.my = own.filter((u) => u.in == null).map((u) => info(X, u, V));
    X.held = own.filter((u) => u.in != null).map((u) => info(X, u, V));
    X.en = en.map((u) => info(X, u, V));
    return X;
  }
  function layer(S, l, f) {
    const a = new Uint8Array(S.G.length),
      m = {};
    S.G.forEach((t, i) => {
      const e = effT(t, l);
      a[i] = m[e] ?? (m[e] = f(e));
    });
    return a;
  }
  const dryFoot = (d) => d.land && !d.bridge && d.mc != "swim" && d.mc != "hover" && d.mc != "none";
  /** Erwischt das Wasser u auf Feld h (Heck t), bevor es wieder ziehen darf? Schiffe laufen auf Grund, wenn Bug oder
      Heck trockenfällt; Landeinheiten stehen im Wasser, sobald es den Bug erreicht. */
  const caught = (X, u, h, t) => (u.d.sea ? X.ground[h] || (t >= 0 && X.ground[t]) : u.wade && X.soak[h]);
  /** Käme u von h aus im nächsten Zug nicht mehr rechtzeitig heraus? */
  function deep(X, u, h) {
    const bad = u.d.sea ? X.ground2 : u.wade ? X.soak2 : null;
    if (!bad || !bad[h]) return false;
    const key = "out" + u.d.mc,
      c = entry(X, u.d.mc, X.lv[2]);
    if (!X[key]) {
      const dry = Float32Array.from(bad, (b, i) => (b || c[i] == 255 ? 0 : 1));
      X[key] = flow(X, u.d.mc, 4, X.lv[2], dry, 0.2).D;
    }
    return X[key][h] > u.m4;
  }
  /** Wie gefährlich ist das Wasser für u auf h? 0 gar nicht, 1 im nächsten Zug käme u nicht mehr weg, 2 caught */
  const drown = (X, u, h, t) => (caught(X, u, h, t) ? 2 : deep(X, u, h) ? 1 : 0);
  /** Was die KI über eine Einheit wissen muss. V = Stand, in dem gekämpft wird. */
  function info(X, u, V) {
    const d = UN[u.k],
      st = stars(u),
      mh = mhp(u),
      W = X.W,
      c = (d.c + (d.cap ? 40 : 0)) * (1 + 0.08 * st) * (u.hero ? 4 : 1) * (u.p == X.p ? X.care : 1),
      off = u.in != null;
    return {
      u,
      id: u.id,
      k: u.k,
      d,
      p: u.p,
      cl: KL.indexOf(d.cl),
      i: off ? -1 : u.r * V.W + u.c,
      j: u.c2 != null ? u.r2 * V.W + u.c2 : -1,
      hp: u.hp,
      mh,
      c,
      v: (c * (1 - W.kill)) / mh,
      kb: c * W.kill,
      th: 0,
      pre: 0,
      st,
      ma: mod(V, u.p, u.k, "atk"),
      md: mod(V, u.p, u.k, "def"),
      pc: mod(V, u.p, u.k, "pierce") > 0,
      rg: Rules.rng(V, u),
      mr: d.mr,
      mv: off ? d.mv : Rules.mv(V, u),
      dig: u.dig || 0,
      sw: !off && Rules.swamped(V, u),
      ag: !off && Rules.aground(V, u),
      off: !d.armed || Rules.stunned(V, u),
      hi: !off && !!u.p && d.cl == "u" && Rules.hid(V, u, 3 - u.p), // getaucht: umfasst nicht, wird nicht beschossen
      wade: dryFoot(d),
    };
  }
  /** Schaden wie Rules.dmg, aber ohne Suche: fl Umfasser, sp Drohne am Ziel, t Deckung am Ziel. */
  function dmg(a, d, fl, sp, t, dig, hp = a.hp) {
    const w = a.d.at[d.cl];
    if (!w) return 0;
    let f = 1 + HIT.star * a.st + HIT.flank * fl + a.ma;
    if (sp) f += HIT.spot;
    if (d.ag) f += HIT.aground;
    let v = d.d.d + HIT.starD * d.st + dig + d.md;
    if (!d.d.fly && !a.pc) v += t;
    return Math.max(1, Math.round((w * hp * f) / a.mh - v * 0.5));
  }
  const inRange = (a, d, ds) => ds >= a.mr && ds <= a.rg && !(a.d.ag && !d.d.fly && ds > 1);
  const reachOf = (e, u) => (e.d.ag && !u.d.fly ? 1 : e.rg);

  // ---------- Feuerverteilung ----------
  /** Alle möglichen Angriffe von A auf D: je Schütze eine Liste [Ziel, Schaden, Gegenschlag]. */
  function shots(X, A, D, td) {
    const g = X.g,
      n = A.length,
      m = D.length,
      ds = new Uint8Array(n * m),
      O = [];
    for (const a of A) a.near = a.eye = 0;
    for (let y = 0; y < m; y++) {
      const d = D[y];
      d.fl = d.sp = 0;
      for (let x = 0; x < n; x++) {
        const a = A[x],
          z = (ds[x * m + y] = gap(g, a.i, a.j, d.i, d.j));
        if (z > 2) continue;
        if (z == 1) {
          if (a.d.armed && !a.d.fly && !a.sw && !(a.hi && d.u.p)) d.fl++;
          if (d.d.armed && !d.d.fly && !d.sw && !d.hi) a.near++;
        }
        if (a.d.spot) d.sp = 1;
        if (d.d.spot) a.eye = 1;
      }
    }
    for (let x = 0; x < n; x++) {
      const a = A[x],
        l = [];
      O.push(l);
      if (a.off || a.sw) continue;
      for (let y = 0; y < m; y++) {
        const d = D[y],
          z = ds[x * m + y];
        if (z > a.rg || !a.d.at[d.cl] || d.hi || !inRange(a, d, z)) continue;
        const hi = a.hi && d.u.p, // Neutrale bemerken auch getauchte U-Boote
          own = z == 1 && !a.d.fly && !hi ? 1 : 0,
          v = dmg(a, d, Math.min(HIT.flankMax, d.fl - own), a.d.ind && z > 1 && d.sp, td[d.i], d.dig);
        let q = 0;
        if (!d.off && !d.sw && !hi && d.d.at[a.cl] && inRange(d, a, z)) {
          const o = z == 1 && !d.d.fly ? 1 : 0;
          q = dmg(d, a, Math.min(HIT.flankMax, a.near - o), d.d.ind && z > 1 && a.eye, td[a.i], a.dig);
        }
        l.push([y, v, q]);
      }
    }
    return O;
  }
  /** Wert von n weiteren Schadenspunkten auf d, wenn s0 schon eingeplant sind. */
  const worth = (d, s0, n) => {
    const h = d.hp,
      a = s0 < h ? s0 : h,
      b = s0 + n < h ? s0 + n : h;
    return (b - a) * (d.v + d.th / h) + (a < h && b >= h ? d.kb : 0);
  };
  const price = (hp, v, kb, q) => (q < hp ? q * v : hp * v + kb);
  /** Verteilt die Schüsse: erst jeder für sich, dann gemeinsam auf Ziele, die nur zusammen fallen.
      spare: Wer am Gegenschlag fiele, schießt nur, wenn das Ziel dadurch fällt. pre: schon anderweitig eingeplanter Schaden. */
  function fire(A, D, O, spare) {
    const n = A.length,
      to = new Int16Array(n).fill(-1),
      sum = Float32Array.from(D, (d) => d.pre),
      cost = (x, q) => (q ? price(A[x].hp, A[x].v, A[x].kb, q) : 0);
    const best = (x) => {
      const l = O[x];
      if (to[x] >= 0) sum[l[to[x]][0]] -= l[to[x]][1];
      let b = -1,
        bs = 0;
      for (let k = 0; k < l.length; k++) {
        if (spare && l[k][2] >= A[x].hp && sum[l[k][0]] + l[k][1] < D[l[k][0]].hp) continue;
        const s = worth(D[l[k][0]], sum[l[k][0]], l[k][1]) - cost(x, l[k][2]);
        if (s > bs + 1e-6) {
          bs = s;
          b = k;
        }
      }
      const ch = b != to[x];
      to[x] = b;
      if (b >= 0) sum[l[b][0]] += l[b][1];
      return ch;
    };
    const settle = () => {
      for (let r = 0, ch = 1; ch && r < 6; r++) {
        ch = 0;
        for (let x = 0; x < n; x++) if (O[x].length && best(x)) ch = 1;
      }
    };
    const value = () => {
      let v = 0;
      const s = Float32Array.from(D, (d) => d.pre);
      for (let x = 0; x < n; x++)
        if (to[x] >= 0) {
          const [d, h, q] = O[x][to[x]];
          v += worth(D[d], s[d], h) - cost(x, q);
          s[d] += h;
        }
      return v;
    };
    settle();
    let v0 = value();
    for (let d = 0; d < D.length; d++) {
      if (sum[d] >= D[d].hp) continue;
      const l = [];
      for (let x = 0; x < n; x++) {
        if (to[x] >= 0 && O[x][to[x]][0] == d) continue;
        const k = O[x].findIndex((o) => o[0] == d);
        if (k < 0) continue;
        const now = to[x] >= 0 ? O[x][to[x]] : null,
          loss = now ? worth(D[now[0]], sum[now[0]] - now[1], now[1]) - cost(x, now[2]) : 0;
        l.push([x, k, (loss + cost(x, O[x][k][2]) + 1) / O[x][k][1]]);
      }
      if (!l.length) continue;
      l.sort((a, b) => a[2] - b[2]);
      const old = to.slice(),
        os = sum.slice();
      let s = sum[d];
      for (const [x, k] of l) {
        if (s >= D[d].hp) break;
        if (to[x] >= 0) sum[O[x][to[x]][0]] -= O[x][to[x]][1];
        to[x] = k;
        sum[d] += O[x][k][1];
        s += O[x][k][1];
      }
      if (s >= D[d].hp) {
        settle();
        const v = value();
        if (v > v0 + 1e-6) {
          v0 = v;
          continue;
        }
      }
      to.set(old);
      sum.set(os);
    }
    return { to, sum, v: v0 };
  }

  // ---------- Wege ----------
  // Arbeitsspeicher; wird nie über ein yield hinweg benutzt
  const BK = 1400,
    head = new Int32Array(BK),
    link = new Int32Array(1 << 16),
    item = new Int16Array(1 << 16),
    tmp = new Int16Array(1 << 14),
    line = new Int16Array(1 << 15);
  /** Betretungskosten in Viertelpunkten je Feld (255 = gesperrt). */
  function entry(X, mc, l) {
    const key = mc + l;
    if (X.cost[key]) return X.cost[key];
    const a = (X.cost[key] = Uint8Array.from(X.S.G, (t) => {
      const e = effT(t, l);
      let w = 99;
      if (mc == "air") w = 1;
      else if (mc == "sub") w = e == "d" || (e == "~" && t.t == "~" && l > 0) ? 1 : 99;
      else if (mc == "sea") w = e == "~" || e == "d" || t.t == "P" ? 1 : 99;
      else if (MC[mc]) w = MC[mc][e] ?? 99;
      return w >= 90 ? 255 : w * 4;
    }));
    // Eigene Brücken tragen
    if (mc == "foot" || mc == "wheel" || mc == "track")
      for (const u of X.my || []) if (u.d.bridge && a[u.i] == 255) a[u.i] = 4;
    return a;
  }
  /** Hindernisse einer Aufstellung [{ d, h, t }]: Belegung (1 Boden, 2 Luft) und Kontrollzonen. */
  function wall(X, l) {
    const on = new Uint8Array(X.N),
      zoc = new Uint8Array(X.N),
      nb = X.g.nb;
    for (const u of l)
      for (const i of [u.h, u.t]) {
        if (i < 0) continue;
        on[i] = u.d.fly ? 2 : 1;
        if (u.d.armed && !u.d.fly) for (let k = i * 6; k < i * 6 + 6; k++) if (nb[k] >= 0) zoc[nb[k]]++;
      }
    return { on, zoc };
  }
  /** Abstand jedes Feldes zum nächsten Feld, das e in seinem Zug erreicht (99 = weiter als max). */
  function shade(X, w, e, l, max = e.rg) {
    const N = X.N,
      nb = X.g.nb,
      c = entry(X, e.d.mc, l),
      D = tmp,
      n = new Uint8Array(N).fill(99),
      fly = e.d.fly,
      road = e.d.mc == "wheel" || e.d.mc == "track";
    let lim = e.mv * 4,
      z = 0;
    if (lim && !fly && w && w.zoc[e.i] > 1) lim = 4;
    D.fill(FAR, 0, N);
    head.fill(-1, 0, lim + 1);
    const push = (i, d) => {
      D[i] = d;
      item[z] = i;
      link[z] = head[d];
      head[d] = z++;
    };
    push(e.i, 0);
    if (e.j >= 0) push(e.j, 0);
    let a = 0,
      b = 0;
    for (let d = 0; d <= lim; d++)
      for (let x = head[d]; x >= 0; x = head[d]) {
        head[d] = link[x];
        const i = item[x];
        if (D[i] != d || n[i] == 0) continue;
        n[i] = 0;
        line[b++] = i;
        if (d == lim) continue;
        for (let k = 0; k < 6; k++) {
          const j = nb[i * 6 + k];
          if (j < 0 || n[j] == 0) continue;
          let s = c[j];
          if (s == 255) {
            if (!e.sw || !X.fl[j]) continue;
            s = 4;
          }
          if (road && (X.rd[i] >> k) & 1) s = 2;
          if (w) {
            if (fly ? w.on[j] == 2 : w.on[j]) continue;
            if (!fly && w.zoc[j] && d + s < lim) s = lim - d;
          }
          if (d + s <= lim && d + s < D[j]) push(j, d + s);
        }
      }
    // … und von dort die Schussweite
    while (a < b) {
      const i = line[a++],
        d = n[i] + 1;
      if (d > max) break;
      for (let k = i * 6, m = k + 6; k < m; k++) {
        const j = nb[k];
        if (j >= 0 && n[j] == 99) {
          n[j] = d;
          line[b++] = j;
        }
      }
    }
    return n;
  }
  /**
   * Wegefeld rückwärts von allen Quellen (val = Wert je Feld, 0 = keine). ebb: Wege über trockenes Watt; dann
   * merken sich Y und Z, wie weit es bis zum ersten und bis hinter das letzte Wattfeld ist.
   */
  function flow(X, mc, mv, l, val, lg, ebb) {
    const N = X.N,
      nb = X.g.nb,
      c = entry(X, mc, l),
      fl = X.fl,
      road = mc == "wheel" || mc == "track",
      u = lg / (mv * 4),
      D = new Int16Array(N).fill(FAR),
      Y = ebb ? new Int16Array(N).fill(-1) : null,
      Z = ebb ? new Int16Array(N) : null;
    let top = 0,
      n = 0;
    for (let i = 0; i < N; i++) if (val[i] > top) top = val[i];
    const F = { D, Y, Z, top, u, lg };
    if (!top) return F;
    head.fill(-1);
    const push = (i, d) => {
      if (d >= BK || n >= link.length) return;
      item[n] = i;
      link[n] = head[d];
      head[d] = n++;
    };
    for (let i = 0; i < N; i++)
      if (val[i] > 0) {
        const d = Math.round(Math.log(top / val[i]) / u);
        if (d >= BK) continue;
        D[i] = d;
        if (ebb && fl[i]) Y[i] = 0;
        push(i, d);
      }
    for (let d = 0; d < BK; d++)
      for (let x = head[d]; x >= 0; x = head[d]) {
        head[d] = link[x];
        const i = item[x],
          w0 = c[i];
        if (D[i] != d || w0 == 255) continue;
        for (let k = 0; k < 6; k++) {
          const j = nb[i * 6 + k];
          if (j < 0 || c[j] == 255) continue;
          const w = road && (X.rd[i] >> k) & 1 ? 2 : w0,
            e = d + w;
          if (e >= D[j]) continue;
          D[j] = e;
          if (ebb) {
            Z[j] = Z[i] > 0 || fl[i] ? Z[i] + w : fl[j] ? w : 0;
            Y[j] = fl[j] ? 0 : fl[i] ? w : Y[i] >= 0 ? Y[i] + w : -1;
          }
          push(j, e);
        }
      }
    return F;
  }
  /** Züge von h bis zum Ziel eines Wegefelds, mit Warten auf die Ebbe; Infinity, wenn es nicht reicht. */
  function turns(X, F, h, m4) {
    const d = F.D[h];
    if (d >= FAR) return Infinity;
    if (!F.Y || F.Y[h] < 0) return d / m4;
    if (X.eb0 < 0) return Infinity;
    const y = F.Y[h] / m4,
      z = F.Z[h] / m4,
      s = Math.max(X.eb0, y);
    return s + z - y > X.eb1 + 0.8 ? Infinity : d / m4 + s - y;
  }
  /** Wegefelder einer Bewegungsart: normal und, wenn Ebbe kommt, zusätzlich über das Watt. */
  function flows(X, d, mv, val, lg) {
    const l = X.lv[X.M ? 2 : 1];
    if (!d.land || d.mc == "none") return [flow(X, d.mc, mv, d.fly ? 0 : l, val, lg)];
    const o = [flow(X, d.mc, mv, Math.max(0, l), val, lg)];
    if (X.eb0 >= 0 && dryFoot(d)) o.push(flow(X, d.mc, mv, -1, val, lg, 1));
    return o;
  }
  /** Hängt Feld h mit dem Ziel des Wegefelds zusammen, notfalls über das Watt? Dafür zählt eine ganze Ebbe, nicht der Rest
      der laufenden. */
  function linked(X, F, h, m4) {
    if (X.dry == null) {
      let n = 0;
      X.dry = 0;
      for (const l of X.lv) X.dry = Math.max(X.dry, (n = l < 0 ? n + 1 : 0));
    }
    return F.some((f) => f.D[h] < FAR && (!f.Y || f.Y[h] < 0 || (f.Z[h] - f.Y[h]) / m4 <= Math.ceil(X.dry / 2) + 0.5));
  }
  /** Abgezinster Wert des besten Ziels von Feld h aus. */
  function pull(X, F, h, m4) {
    let b = 0;
    for (const f of F) {
      if (!f.top) continue;
      const v = f.top * Math.exp(-f.lg * turns(X, f, h, m4));
      if (v > b) b = v;
    }
    return b;
  }

  // ---------- Hauptquartiere ----------
  /**
   * Schaden, den die Einheiten L einem Belagerer auf Feld h in ihrer nächsten Angriffsrunde zufügen, nachdem sie
   * einmal ziehen durften. Wer weiter weg ist, zählt mit jedem nötigen Zug weniger (fade = 0: gar nicht).
   */
  function fire4(X, L, h, fade) {
    const { g } = X;
    if (!X.shore) {
      const sea = entry(X, "sea", 0);
      X.shore = spread(X, (i) => sea[i] < 255);
    }
    let D = 0;
    for (const u of L) {
      if (!u.d.armed || !u.d.at[0] || u.u.ai == "hold") continue;
      const rg = u.d.ag ? 1 : u.rg;
      if (u.d.sea && X.shore[h] > rg) continue;
      const t = Math.max(0, far(g, u.i, h) - rg) / (Math.max(1, u.d.mv) * (u.d.fly || u.d.sea ? 1 : 0.8)),
        w = t <= 1 ? 1 : fade * Math.exp(-1.1 * (t - 1)),
        n = (u.d.at[0] * u.hp * (1.1 + HIT.star * u.st + u.ma)) / u.mh - (2 + X.td[1][h]) * 0.5;
      D += w * Math.max(1, n);
    }
    return D;
  }
  /** Führt der Weg R von a nach i über das Feld h? */
  function over(R, i, a, h) {
    for (let n = 0; i >= 0 && i != a && n < 99; i = R.P[i], n++) if (i == h) return true;
    return false;
  }
  /** Aussicht, dass ein Belagerer mit 10 LP den Schaden D übersteht. */
  const luckOf = (D) => 1 / (1 + (D / 8) ** 3);

  /** Wer rollt auf das eigene HQ zu? e.due: Züge, bis er davorsteht; Straßen zählen mit, und wer aufsitzt, springt direkt
      hinein. e.rush: was es wert ist, einen Eroberer unterwegs aufzuhalten – viel, wenn ihn am HQ niemand mehr vertreibt und
      dort auch niemand mehr entsteht. In einem Transporter kann einer sitzen; ob, wissen wir nicht. */
  function dues(X) {
    const { S, W, en, p, q, g, hqM } = X,
      way = {},
      val = new Float32Array(X.N);
    if (hqM >= 0) val[hqM] = 1;
    const yard = hqM >= 0 && X.cash + X.incM >= 120 && S.G.some((t, i) => t.t == "F" && t.o == p && far(g, i, hqM) <= 5),
      luck = hqM < 0 ? 0 : luckOf(0.8 * fire4(X, X.my.filter((u) => u.i != hqM), hqM, 0)) * (yard ? W.yards : 1);
    for (const e of en) {
      e.due = 99;
      e.rush = 0;
      if (hqM < 0 || e.p != q || !e.d.mv) continue;
      e.due = far(g, e.i, hqM) / (e.d.mv * (e.d.fly ? 1 : 0.85));
      if (e.d.land)
        for (const f of (way[e.d.mc] ??= flows(X, e.d, e.d.mv, val, -Math.log(W.gam)))) e.due = Math.min(e.due, turns(X, f, e.i, e.d.mv * 4));
      if (e.d.carry) e.due -= 1 / e.d.mv;
      const men = e.d.cap ? 0.3 : e.d.carry && e.d.carry.cl != "p" ? 1 : 0;
      e.rush = W.win * W.stop * men * luck * (e.due <= 1 ? 1 : e.due <= 2 ? 0.8 : e.due <= 3 ? 0.5 : e.due <= 4 ? 0.2 : 0);
    }
  }

  // ---------- Ziele ----------
  /** Was außer seinem Preis an einem Gegner hängt: Gebäude, HQ, Belagerung.
      imp zieht an, v und kb gelten beim Schuss. */
  function stakes(X) {
    const { S, W, en, my, g, p, hqM, hqF } = X,
      sg = S.siege && S.siege[p];
    dues(X);
    // Steht Fußvolk bereit, das gegnerische HQ zu stürmen?
    let men = 0;
    if (hqF >= 0) for (const u of my) if (u.d.cap && far(g, u.i, hqF) <= 2 * u.d.mv + 1) men++;
    for (const e of en) {
      e.imp = 1;
      const add = (s, part) => {
        e.v += (s * part) / e.hp;
        e.kb += s * (1 - part);
      };
      if (hqM >= 0) {
        const z = far(g, e.i, hqM);
        if (z <= 7) e.imp += (0.9 * (8 - z)) / 7;
        if (e.d.cap && z <= 5) e.imp += 0.6;
      }
      if (sg && sg.id === e.id) {
        add(W.win, 0.4);
        e.imp = 9;
        continue;
      }
      if (!e.p) continue;
      if (e.rush) add(e.rush, 0.4);
      if (hqF >= 0) {
        const z = far(g, e.i, hqF),
          s = W.hq * Math.min(5, X.zeal) * (men ? 1 : 0.4);
        if (!z) add(s * 1.2, 0.5);
        else if (z <= 3 && !e.off && e.d.at[0]) add((s * 0.25) / z, 0.4);
        if (z <= 3) e.imp += 0.25 * Math.min(4, X.zeal);
        if (!z) e.imp += 0.75 * Math.min(4, X.zeal);
      }
      const t = S.G[e.i];
      if ("cFAL".includes(t.t) && t.o != p && !e.d.fly) add(estate(X, t) * 0.3, 0.4);
      if (e.d.cap) {
        // Er nimmt uns sonst ein Gebäude
        let b = 0;
        S.G.forEach((t, i) => {
          if (t.o == p && "cFAL".includes(t.t) && far(g, i, e.i) <= e.d.mv + 1) b = Math.max(b, estate(X, t));
        });
        e.kb += b * 0.35;
      }
    }
  }
  /** Wert eines Gebäudes. */
  function estate(X, t) {
    let v = (TR[t.t].inc || 0) * X.W.prop;
    if (YARD[t.t]) v += 60;
    if (t.t == "L") v += X.dom ? X.W.mast : X.S.fog ? 80 : 0;
    return t.o == X.q ? v * 1.5 : v;
  }
  /** Wie dringend braucht die eigene Station i eine Besatzung? 1 = nächste Runde steht dort sonst ein gegnerischer Eroberer. */
  function peril(X, i) {
    let a = X.S.fog ? 0.15 : 0;
    for (const e of X.en) {
      if (e.p != X.q || !(e.d.cap || e.d.carry) || !e.d.mv) continue;
      const n = far(X.g, e.i, i) / (e.d.mv + (e.d.carry ? 1 : 0));
      a = Math.max(a, (n <= 1 ? 1 : n <= 2 ? 0.5 : n <= 3 ? 0.2 : 0) * (e.d.cap ? 1 : 0.6));
    }
    return a;
  }
  /** Verteilt eroberbare Gebäude: nacheinander immer die lohnendste Paarung, auch mehrere je Einheit. */
  function claims(X, caps) {
    const { S, W } = X,
      lg = -Math.log(W.gam),
      L = [];
    S.G.forEach((t, i) => {
      if (!"cFAL".includes(t.t)) return;
      // Eigene Stationen und, für den Stab, Fabriken: Wert der Besatzung, und wie eilig sie gebraucht wird
      const mine = t.o == X.p,
        rush = mine && ((X.dom && t.t == "L") || (W.stay && t.t == "F")) ? peril(X, i) : 0,
        v = !mine ? estate(X, t) : t.t == "L" ? estate(X, t) * W.hold * rush : rush == 1 ? estate(X, t) * W.stay : 0;
      if (!v) return;
      const val = new Float32Array(X.N);
      val[i] = 1;
      L.push({ i, v, F: flows(X, UN.T, 3, val, lg), own: -1, at: Infinity, mine, rush });
    });
    X.prize = L;
    if (X.hqF >= 0) {
      const val = new Float32Array(X.N),
        on = X.en.find((e) => e.i == X.hqF);
      val[X.hqF] = 1;
      X.toHQ = flows(X, UN.T, 3, val, lg);
      // Im Nebel rechnen wir mit Wachen, die wir nicht sehen
      const D = fire4(X, X.en, X.hqF, 0.6) + (S.fog ? 5 : 0);
      X.luck = luckOf(D) * (on ? 0.45 : 1);
      X.raid = W.win * W.raid * X.luck;
      for (const part of [1, 0.7, 0.5, 0.35])
        L.push({ i: X.hqF, v: W.hq * X.zeal + X.raid * part, F: X.toHQ, own: -1, at: Infinity, hq: 1 });
    }
    const men = caps.map((u) => ({ u, i: u.i, t: 0, m4: Math.max(1, u.mv || u.d.mv) * 4, done: 0 }));
    const open = [...L];
    while (open.length && men.length) {
      let b = 4,
        bm = null,
        bz = null,
        bt = 0;
      for (const m of men)
        for (const z of open) {
          if (m.done) break;
          let t = Infinity;
          for (const f of z.F) t = Math.min(t, turns(X, f, m.i, m.m4));
          t += m.t;
          const s = z.v * Math.exp(-lg * t);
          if (s > b) {
            b = s;
            bm = m;
            bz = z;
            bt = t;
          }
        }
      if (!bm) break;
      if (!bm.t) bm.u.aim = bz;
      bz.own = bm.u.id;
      bz.at = bt;
      bm.t = Math.max(bm.t + 1, Math.ceil(bt - 0.01));
      bm.i = bz.i;
      if (bz.hq) bm.done = 1;
      open.splice(open.indexOf(bz), 1);
    }
    return L;
  }
  const model = (X, k, p, V = X.K1) => {
    const d = UN[k],
      c = d.c * (p == X.p ? X.care : 1);
    return {
      d,
      k,
      cl: KL.indexOf(d.cl),
      st: 0,
      ma: mod(V, p, k, "atk"),
      md: mod(V, p, k, "def"),
      hp: d.hp,
      mh: d.hp,
      pc: 0,
      ag: 0,
      mr: d.mr,
      rg: d.r <= 1 ? d.r : Math.max(d.mr, 1, d.r + mod(V, p, k, "rng")),
      v: (c * (1 - X.W.kill)) / d.hp,
    };
  };
  /** Anziehung für Einheiten der Art k: Felder, von denen aus sich Schüsse auf Gegner lohnen, und das HQ. */
  function lure(X, k, ask, zeal) {
    const { g, W, en, S } = X,
      me = model(X, k, X.p),
      d = me.d,
      rg = me.rg,
      val = new Float32Array(X.N),
      put = (i, x) => {
        if (x > val[i]) val[i] = x;
      },
      bites = d.at[0] || d.at[1] || d.at[2];
    if (d.armed)
      for (const e of en) {
        if (!d.at[e.cl]) continue;
        const n = Math.min(e.hp, dmg(me, e, 0.5, 0, X.td[1][e.i], e.dig)),
          mute = (rg > 1 && e.rg < 2) || e.off || !e.d.at[me.cl] || (e.d.ag && !d.fly && rg > 1),
          q = mute ? 0 : dmg(e, me, 0, 0, 1, 0),
          s = Math.max(n * e.v * 0.2, n * e.v + (n >= e.hp ? e.kb : 0) - 0.5 * q * me.v) * e.imp * e.room,
          r = d.ag && !e.d.fly ? 1 : rg;
        ring(g, e.i, d.mr, r, (i) => put(i, s));
        if (e.j >= 0) ring(g, e.j, d.mr, r, (i) => put(i, s));
      }
    if (X.hqF >= 0 && !d.carry) {
      const s = W.hq * zeal;
      if (d.cap) {
        put(X.hqF, s);
        ring(g, X.hqF, 1, 1, (i) => put(i, s * 0.9));
      } else if (bites || d.spot || d.fix)
        ring(g, X.hqF, 2, Math.max(3, rg), (i) => put(i, s * (d.armed ? 0.5 : 0.25)));
    }
    // Über gegnerischen Fabriken stehen: Dort entsteht dann nichts
    if (!d.cap)
      S.G.forEach((t, i) => {
        if (YARD[t.t] && t.o == X.q && (d.fly || YARD[t.t](d))) put(i, W.block * X.zeal);
      });
    for (const [i, s] of ask) put(i, s);
    return val;
  }
  /** Inseln und Meerengen: Wer nie hinüberkommt (cut), wartet dort, wo ein Transporter mit freiem Platz ist oder gebaut
      werden kann, und leere Transporter kommen zu ihm. */
  function ferries(X, all, lg) {
    const { S, g, p } = X,
      cut = all.filter((u) => u.cut && u.i >= 0),
      free = (v) => v.d.carry.n - X.held.filter((u) => u.u.in === v.id).length,
      over = (v) => v.d.carry && (v.d.fly || v.d.sea) && !v.raw && v.u.ai != "hold";
    for (const u of all) u.wait = null;
    if (!cut.length) return;
    const fleet = X.my.filter((v) => over(v) && free(v) > 0),
      wait = {};
    for (const u of cut) {
      const cl = u.d.foot ? "i" : "l",
        key = u.d.mc + cl;
      if (!wait[key]) {
        const val = new Float32Array(X.N),
          put = (i, s) => ring(g, i, 1, 1, (j) => (val[j] = Math.max(val[j], s)));
        for (const v of fleet) if (v.d.carry.cl == "l" || cl == "i") put(v.i, 120);
        S.G.forEach((t, i) => t.o == p && (t.t == "P" || (t.t == "A" && cl == "i")) && put(i, 40));
        wait[key] = flows(X, u.d, u.m4 / 4, val, lg);
      }
      u.wait = wait[key];
    }
    const come = {};
    for (const v of fleet) {
      if (!come[v.k]) {
        const val = new Float32Array(X.N),
          way = entry(X, v.d.mc, X.lv[2]);
        for (const u of cut)
          if (v.d.carry.cl == "l" || u.d.foot) ring(g, u.i, 1, 2, (j, n) => way[j] < 255 && (val[j] = Math.max(val[j], (60 + u.d.c * 0.4) / n)));
        come[v.k] = flows(X, v.d, v.m4 / 4, val, lg);
      }
      v.wait = come[v.k];
    }
  }
  /** Heilungsfelder für eine Klasse: Wert 1 = volle Reparatur. */
  function clinics(X, d) {
    const val = new Float32Array(X.N),
      { S, g } = X;
    S.G.forEach((t, i) => {
      if (d.land && t.o == X.p) val[i] = "HA".includes(t.t) ? 1 : "cFL".includes(t.t) ? 0.6 : 0;
      if (d.fly && ((t.t == "A" && t.o == X.p) || (t.t == "O" && t.o != X.q))) val[i] = 1;
      if (d.sea) {
        if (t.t == "P" && t.o == X.p) val[i] = 1;
        if (t.t == "O" && t.o != X.q) ring(g, i, 1, 1, (j) => (val[j] = 1));
      }
    });
    for (const u of X.my) {
      if (u.d.fix && d.land) ring(g, u.i, 1, 1, (j) => (val[j] = Math.max(val[j], 0.9)));
      if (u.k == "V" && d.fly) ring(g, u.i, 1, 1, (j) => (val[j] = 1));
    }
    return val;
  }

  // ---------- Zugrunde ----------
  function* march(X) {
    const { S, K, g, N, W, p, q, my, en } = X,
      nb = g.nb,
      td1 = X.td[1],
      td2 = X.td[2],
      lam = W.lam,
      ne = en.length,
      lg = -Math.log(W.gam),
      { hqM, hqF } = X,
      grid = Rules.grid(K);
    // Was trifft uns gleich? Der Gegner schießt zuerst, auf die alten Felder.
    const O0 = shots(X, en, my, X.td[0]),
      F0 = fire(en, my, O0);
    Object.assign(X, { O0, F0 });
    en.forEach((e, y) => {
      const o = F0.to[y] >= 0 && O0[y][F0.to[y]];
      e.shot = o ? worth(my[o[0]], 0, o[1]) : 0;
    });
    my.forEach((u, x) => {
      u.x = x;
      u.ex = Math.max(0, u.hp - F0.sum[x]);
      u.live = u.ex > 0 ? 1 : 0.35;
      u.hb = u.ex > 0 ? u.ex : u.hp * 0.6;
    });
    for (const u of X.held) {
      u.live = 1;
      u.hb = u.hp;
    }
    const all = [...my, ...X.held];
    for (const u of all) {
      u.aim = null;
      u.miss = u.mh - u.hb;
      u.m4 = Math.max(1, u.d.mv) * 4;
      u.g0 = u.d.d + HIT.starD * u.st + u.md;
      u.foB = new Float32Array(ne);
      for (let y = 0; y < ne; y++) {
        const e = en[y];
        if (!e.off && e.d.at[u.cl]) u.foB[y] = (e.d.at[u.cl] * e.hp * (1 + HIT.star * e.st + e.ma + 0.05)) / e.mh;
      }
    }
    // Einflusskarten: Wer ist wo stark? Volle Wirkung in Zugweite, dann abfallend
    const inflM = new Float32Array(N).fill(150),
      inflE = new Float32Array(N).fill(150),
      spreadOut = (I, u, w) => {
        const r = u.d.mv + u.rg,
          R = Math.min(12, r + 4);
        ring(g, u.i, 0, R, (h, n) => (I[h] += w * (n <= r ? 1 : (R + 1 - n) / (R + 1 - r))));
      };
    for (const u of my) if (!u.off) spreadOut(inflM, u, (u.d.c * u.hb) / u.mh);
    for (const e of en) if (!e.off) spreadOut(inflE, e, (e.d.c * e.hp) / e.mh);
    const odds = (h) => inflM[h] / inflE[h];
    stakes(X);
    for (const e of en) {
      let busy = 0;
      for (const u of my)
        if (!u.off && u.d.at[e.cl] && far(g, u.i, e.i) <= u.d.mv + u.rg + 1)
          busy += Math.max(1, (u.d.at[e.cl] * u.hp) / u.mh - e.d.d / 2) / e.hp;
      const o = odds(e.i);
      e.room = busy > 2.5 ? 1 / (1 + 0.35 * (busy - 2.5)) : 1;
      if (W.mass) e.room *= Math.min(1.5, Math.max(0.4, o ** W.mass));
    }
    const mySiege = S.siege && S.siege[q],
      foeSiege = S.siege && S.siege[p] && en.find((e) => e.id === S.siege[p].id),
      calm = Math.min(X.zeal, W.calm / W.hq);
    // Wer den Belagerer des eigenen HQ erreichen kann, kümmert sich um ihn, statt selbst zu stürmen
    for (const u of all) u.home = !!foeSiege && !!u.d.at[foeSiege.cl] && far(g, u.i, foeSiege.i) <= u.d.mv + u.rg ? calm : 0;
    // … und ebenso, wer jemanden abfangen kann, der es sonst ungestört stürmt: so viele, wie es dafür braucht
    for (const e of en.filter((e) => e.rush >= W.win * 0.15).sort((a, b) => b.rush - a.rush || a.id - b.id)) {
      let hit = 0;
      const can = my
        .filter((u) => u.d.at[e.cl] && u.d.mv && !u.off && !u.raw && u.u.ai != "hold" && far(g, u.i, e.i) <= u.d.mv + u.rg)
        .sort((a, b) => far(g, a.i, e.i) - far(g, b.i, e.i) || a.id - b.id);
      for (const u of can) {
        if (hit >= e.hp * 1.5) break;
        hit += dmg(u, e, 0, 0, X.td[1][e.i], e.dig);
        if (!u.home) u.home = calm;
      }
    }
    // Die Nächsten von uns bleiben zurück, bis sie dem gewachsen sind, was auf das eigene HQ zurollt
    let soon = S.fog ? 3 : 9;
    if (hqM >= 0) {
      let force = 0,
        own = 0;
      for (const e of en) {
        if (e.p != q || !(e.d.armed || e.d.carry)) continue;
        if (e.d.cap || e.d.carry) soon = Math.min(soon, e.due);
        force += ((e.d.c * e.hp) / e.mh + (e.d.carry ? 60 : 0)) * (e.due <= 1 ? 1 : e.due <= 2 ? 0.6 : e.due <= 3 ? 0.25 : 0);
      }
      const near = my
        .filter((u) => u.d.armed && !u.d.sea && u.d.mv && !u.off && !u.raw && u.u.ai != "hold")
        .map((u) => [far(g, u.i, hqM) / u.d.mv, u])
        .sort((a, b) => a[0] - b[0] || a[1].id - b[1].id);
      for (const [t, u] of near) {
        if (t > 2.2 || own >= force * W.watch) break;
        if (!u.home) u.home = Math.min(X.zeal, W.post / W.hq);
        own += (u.d.c * u.hb) / u.mh;
      }
    }
    // Ziele von Mission und Kisten
    const goals = [],
      loot = [];
    if (S.mis && S.mis.goal && S.mis.goal[p]) for (const [c, r] of S.mis.goal[p]) goals.push([r * S.W + c, 700]);
    for (const b of S.box || []) loot.push([b.r * S.W + b.c, 110]);
    const prize = claims(X, my.filter((u) => u.d.cap && u.u.ai != "hold"));
    yield;
    /** Kommt u aus eigener Kraft nie zum gegnerischen HQ, auch nicht bei Ebbe? Dann muss ein Schiff oder Flugzeug sie holen.
        In Missionen steht die Aufstellung fest, dort bleibt es beim Drehbuch. */
    const paths = {},
      strait = (u) => {
        if (!W.ferry || S.mis || hqF < 0 || u.i < 0 || !u.d.land || !u.d.mv || u.raw || u.u.ai == "hold") return false;
        if (!paths[u.d.mc]) {
          const val = new Float32Array(N);
          val[hqF] = 1;
          paths[u.d.mc] = flows(X, u.d, u.d.mv, val, lg);
        }
        return !linked(X, paths[u.d.mc], u.i, u.m4);
      };
    // Wegefelder je Art
    const pot = {},
      mend = {};
    for (const u of all) {
      const kind = u.k + (u.home || "");
      if (!pot[kind]) {
        const ask = [...goals];
        if (u.d.cl != "j") ask.push(...loot);
        if (u.d.foot) S.G.forEach((t, i) => t.t == "R" && !t.q && ask.push([i, 80]));
        if (u.d.pio)
          S.G.forEach((t, i) => {
            if ("PO".includes(t.t) && t.o != p) {
              const s = estate(X, t);
              ring(g, i, 0, 1, (j) => ask.push([j, s]));
            }
          });
        pot[kind] = flows(X, u.d, u.m4 / 4, lure(X, u.k, ask, u.home || X.zeal), lg);
        yield;
      }
      u.pot = pot[kind];
      u.cut = strait(u);
      const key = u.d.cl == "u" ? "u" : u.d.mc;
      u.mend = null;
      if (u.hb < u.mh * 0.75) u.mend = mend[key] || (mend[key] = flows(X, u.d, u.m4 / 4, clinics(X, u.d), 0.29));
    }
    ferries(X, all, lg);
    // Lohnt es, das eigene HQ zu besetzen? Je eher ein Eroberer dort stehen kann und je weniger wir ihn vertreiben könnten
    let guard = 0;
    if (hqM >= 0) {
      const t = soon,
        D = fire4(X, my.filter((u) => u.i != hqM), hqM, 0);
      guard = W.win * W.keep * luckOf(D * 0.8) * (t <= 1 ? 1 : t <= 2 ? 0.35 : t <= 3 ? 0.1 : 0.02);
    }
    yield;

    /** Alles, was nur vom Zielfeld abhängt: Fortschritt, Eroberung, Reparatur, Wasser. */
    function value(u, h) {
      const t = S.G[h],
        d = u.d;
      let s = pull(X, u.pot, h, u.m4) * W.prog * (u.u.ai == "rush" ? 3 : 1);
      if (d.cap) {
        let b = 0;
        for (const z of prize) {
          if (h == z.i && !z.hq) {
            s += z.v;
            continue;
          }
          let a = Infinity;
          for (const f of z.F) a = Math.min(a, turns(X, f, h, u.m4));
          // In eine eigene Station kommt man nicht rechtzeitig zurück, wenn der Eroberer schon davorsteht
          let w = z.v * (z.hq && u.home ? u.home / X.zeal : z.mine ? 1 - z.rush : 1) * Math.exp(-lg * a);
          if (z.own !== u.id) w -= z.at < 90 ? z.v * Math.exp(-lg * Math.max(0, z.at - 1)) : 0;
          if (w > b) b = w;
        }
        s += b;
      } else if (h == hqF) s -= W.win;
      else if (hqF >= 0 && far(g, h, hqF) == 1) s -= 12 * X.zeal;
      if (d.pio)
        for (let k = 0; k < 6; k++) {
          const j = nb[h * 6 + k];
          if (j >= 0 && "PO".includes(S.G[j].t) && S.G[j].o != p) s += estate(X, S.G[j]);
        }
      if (d.foot && t.t == "R" && !t.q) s += 80;
      for (const b of S.box || []) if (b.st && b.r * S.W + b.c == h && d.cl != "j") s += 110;
      if (h == hqM) s += guard * (d.foot ? 1 : 0.7);
      if (u.mend) s += pull(X, u.mend, h, u.m4) * u.miss * u.v * W.heal;
      if (u.wait) s += pull(X, u.wait, h, u.m4);
      // Eigene Bauplätze frei halten, gegnerische besetzen
      if (YARD[t.t] && t.o == p) s -= W.yard * (1 + Math.min(3, X.cash / 600));
      if (YARD[t.t] && t.o == q && !d.cap) s += W.block * X.zeal;
      if (!d.cap && d.land && t.o == p) for (const z of prize) if (z.mine && z.i == h) s += z.v; // Besatzung: Wer dort steht, hält sie
      // Wasser: nie im auflaufenden Watt stehen
      if (u.wade && (X.wet[1][h] || X.wet[2][h])) {
        let dry = 9;
        const e = entry(X, d.mc, X.lv[2]);
        ring(g, h, 1, 3, (j, n) => {
          if (e[j] < 255 && n < dry) dry = n;
        });
        s -= u.c * W.wet + (dry > 1 ? Math.min(u.hp, 3 * (dry - 1)) * u.v * 1.3 + (dry > 2 ? u.c * 0.4 : 0) : 0);
      }
      if (d.sea && X.ground[h]) s -= u.c * 0.25;
      if (W.noise) s += (luck(X, 0, u.id, h) - 0.5) * W.noise;
      return s;
    }

    // ---- Kandidaten ----
    const mine = (i) => i >= 0 && YARD[S.G[i].t] && S.G[i].o == p; // eigene Werft
    let cnt = 0;
    for (const u of my) {
      const R = Rules.reach(K, u.u),
        cand = [u.i],
        tail = [u.j],
        ai = u.u.ai;
      u.R = R;
      u.lock = 0;
      // Posten rühren sich nur, wenn das Wasser kommt, und dann nur auf das nächste trockene Feld
      const flee = ai == "hold" && drown(X, u, u.i, u.j) > 0;
      u.go = R.lim > 0 && (ai != "hold" || flee) && !u.raw;
      if (W.idle && u.i != hqF && !caught(X, u, u.i, u.j) && luck(X, u.id, "still") < W.idle) u.go = false;
      if (ai == "guard" && u.hp >= u.mh && !en.some((e) => far(g, e.i, u.i) <= 4)) u.go = false;
      // Wer nicht erobern kann, soll das gegnerische HQ auch nicht im Vorbeigehen verstopfen
      const near = !u.d.cap && hqF >= 0 && u.i != hqF && R.P[hqF] >= 0;
      if (u.go)
        for (let i = 0; i < N; i++) {
          if (R.P[i] < 0 || i == u.i || i == u.j) continue;
          const z = grid[i];
          if ((z && z.p != p) || !Rules.stand(K, u.u, i)) continue;
          if (near && over(R, i, u.i, hqF)) continue;
          const a = R.P[i],
            b = !u.d.big ? -1 : a == u.i || a == u.j ? (u.j >= 0 && far(g, u.i, i) > 1 ? u.j : u.i) : a;
          if (b >= 0 && !Rules.stand(K, u.u, b)) continue;
          cand.push(i);
          tail.push(b);
        }
      if (flee) {
        const way = cand.map((h, c) => (c && !drown(X, u, h, tail[c]) ? far(g, u.i, h) : c ? FAR : 0)),
          near = Math.min(...way.slice(1));
        for (let c = cand.length - 1; c; c--)
          if (way[c] > near) {
            cand.splice(c, 1);
            tail.splice(c, 1);
          }
      }
      u.cand = cand;
      u.tail = tail;
      // Nie im falschen Wasser enden, solange es anders geht – und ebenso wenig auf der eigenen Werft, wenn dort gebaut werden könnte
      u.trap = cand.map((h, c) => (X.cash >= W.slip && (mine(h) || mine(tail[c])) ? 2 : drown(X, u, h, tail[c])));
      const least = Math.min(...u.trap);
      // Kein trockenes Feld frei: Dann rettet nur noch ein Transporter
      u.sunk = W.save > 0 && u.wade && !cand.some((h, c) => !u.trap[c] && (!c || !grid[h]));
      if (least) u.trap = u.trap.map((t) => (t > least ? t : 0));
      u.stat = cand.map((h, c) => value(u, h) - (u.trap[c] * W.sink) / 2);
      u.lam = cand.map((h) => (W.loc ? Math.min(1.8, Math.max(0.15, odds(h) ** -W.loc)) : 1));
      if (mySiege && mySiege.id === u.id && mySiege.rd < S.rd && u.i == hqF) u.stat[0] += 10 * W.win;
      if (++cnt % 8 == 0) yield;
    }
    /** Gegnerische Schussfelder; solid: eigene Einheiten auf ihren geplanten Feldern stehen im Weg. */
    const threat = (solid) => {
      const w = solid ? wall(X, my) : null,
        l = X.lv[1];
      return en.map((e) => (e.off ? null : shade(X, w, e, l)));
    };
    const open = threat(0);
    yield;
    /** Grobe Gefahr auf einem beliebigen Feld, für Mitfahrer und Transporter. */
    const risk = (u, h) => {
      let a = 0,
        s = 0;
      const v0 = (u.g0 + (u.d.fly ? 0 : td2[h])) * 0.5;
      for (let y = 0; y < ne; y++) {
        if (!open[y] || !u.foB[y] || open[y][h] > reachOf(en[y], u)) continue;
        const n = Math.min(u.hb, Math.max(1, u.foB[y] - v0)),
          v = n * u.v + (n >= u.hb ? u.kb : 0);
        if (v > a) a = v;
        s += v;
      }
      return lam * Math.min(u.c, a + 0.35 * (s - a));
    };
    /** Schaden, den u auf Feld h bis zu ihrem nächsten Zug höchstens einsteckt. */
    const harm = (u, h) => {
      let D = 0;
      const v0 = (u.d.d + HIT.starD * u.st + u.md + td2[h]) * 0.5;
      for (let y = 0; y < ne; y++) if (open[y] && u.foB[y] && open[y][h] <= reachOf(en[y], u)) D += Math.max(1, u.foB[y] - v0);
      return D;
    };
    /** Aussicht einer Landung auf dem gegnerischen HQ. */
    const storm = (u) => {
      const D = harm(u, hqF);
      return D < u.hb ? 1 : (u.hb / D) ** 3 * 0.5;
    };
    /** Aussicht, eine Landung anderswo zu überstehen. Wo schon eigene Kräfte wirken, teilt sich das Feuer auf. */
    const foothold = (u, h) => {
      const D = harm(u, h) / Math.max(1, 1.5 * odds(h));
      return D < u.hb ? 1 : (u.hb / D) ** 2;
    };
    const jobs = W.ferry ? haul(X, { my, value, risk, grid, lg, storm, foothold }) : [],
      taken = new Set(jobs.flatMap((j) => j.out.map((o) => o[1])));
    // Wo jemand aussteigt, hat sonst niemand etwas zu suchen
    for (const u of taken.size ? my : []) {
      if (u.lock) continue;
      const keep = [...u.cand.keys()].filter((c) => !c || (!taken.has(u.cand[c]) && !taken.has(u.tail[c])));
      for (const k of ["cand", "tail", "trap", "stat", "lam"]) u[k] = keep.map((c) => u[k][c]);
    }
    yield;

    // ---- Verzahnung: Angriffe der nächsten Runde und Antwort des Gegners ----
    const crew = my.filter((u) => u.lock != 2),
      nm = my.length,
      occ = new Int16Array(N).fill(-1),
      sumD = new Float32Array(ne),
      adj = new Uint8Array(ne),
      eye = new Uint8Array(ne),
      powr = new Float32Array(ne),
      top1 = new Float32Array(ne),
      S2 = new Float64Array(ne),
      S3 = new Float64Array(ne),
      VE = new Float32Array(ne * nm),
      fixer = new Uint8Array(N),
      doc = my.some((u) => u.d.fix),
      care = new Float32Array(N); // Reparaturbedarf der Landeinheit auf dem Feld
    for (const u of my) {
      u.at = u.lock == 1 ? 1 : 0;
      u.h = u.cand[u.at];
      u.t = u.tail[u.at];
      if (u.lock == 2) u.h = u.t = -1;
      u.tg = -1;
      u.tn = u.tq = 0;
      if (u.h >= 0) {
        occ[u.h] = u.x;
        if (u.t >= 0) occ[u.t] = u.x;
      }
      u.need = u.d.land ? Math.min(4, u.miss + 1) * u.v * W.fix : 0;
      if (u.h >= 0) {
        if (u.d.fix) for (let k = 0; k < 6; k++) if (nb[u.h * 6 + k] >= 0) fixer[nb[u.h * 6 + k]]++;
        care[u.h] = u.need;
      }
      u.meB = new Float32Array(ne);
      u.back = new Float32Array(ne);
      u.stay = u.lock ? 0 : Math.min(Rules.digMax(K, u.u), u.dig + 1);
      for (let y = 0; y < ne; y++) {
        const e = en[y];
        if (!u.off && u.d.at[e.cl]) u.meB[y] = (u.d.at[e.cl] * u.hb * (1 + HIT.star * u.st + u.ma)) / u.mh;
        // Nahkämpfer müssen heran und stecken den Gegenschlag ein
        if (u.meB[y] && (e.d.r <= 1 || (e.d.ag && !u.d.fly)) && u.mr <= 1)
          u.back[y] = Math.max(1, u.meB[y] - (e.d.d + 1) / 2) * e.v;
      }
      // Schüsse, die von jedem Kandidatenfeld aus möglich sind
      const b = [],
        bE = [],
        bN = [],
        bQ = [],
        near = [];
      if (!u.off && u.lock != 2)
        for (let y = 0; y < ne; y++)
          if (u.meB[y] && (u.lock || far(g, u.i, en[y].i) <= u.R.lim + u.rg + 2)) near.push(y);
      for (let c = 0; c < u.cand.length; c++) {
        const h = u.cand[c],
          t = u.tail[c];
        b.push(bE.length);
        if (!near.length || (u.wade && X.wet[1][h])) continue;
        const v1 = (u.g0 + (c ? 0 : u.stay) + (u.d.fly ? 0 : td1[h])) * 0.5;
        for (const y of near) {
          const e = en[y],
            z = gap(g, h, t, e.i, e.j);
          if (z > u.rg || !inRange(u, e, z)) continue;
          bE.push(y);
          bN.push(
            u.meB[y] * (1 + (e.ag ? HIT.aground : 0)) -
              (e.d.d + HIT.starD * e.st + e.md + e.dig + (e.d.fly || u.pc ? 0 : td1[e.i])) * 0.5,
          );
          bQ.push(
            u.foB[y] && inRange(e, u, z) && !e.sw
              ? price(u.hb, u.v, u.kb, Math.max(1, Math.round(u.foB[y] - v1)))
              : 0,
          );
        }
      }
      b.push(bE.length);
      Object.assign(u, { b, bE, bN, bQ });
    }
    yield;
    /** Für jedes Kandidatenfeld: wer kann uns dort treffen und was brächte es ihm? */
    const seen = en.map((e) => !W.blind || luck(X, "blind", e.id) >= W.blind);
    const expose = (sh) => {
      for (const u of crew) {
        const a = [],
          aE = [],
          aV = [],
          aN = [],
          near = [];
        for (let y = 0; y < ne; y++)
          if (
            sh[y] &&
            seen[y] &&
            u.foB[y] &&
            (u.lock || far(g, u.i, en[y].i) <= u.R.lim + en[y].mv * (X.rd[en[y].i] ? 2 : 1) + en[y].rg + 2)
          )
            near.push(y);
        for (let c = 0; c < u.cand.length; c++) {
          const h = u.cand[c],
            t = u.tail[c],
            wet = u.wade && X.wet[2][h],
            v2 = (u.g0 + (c ? 0 : u.stay) + (u.d.fly || wet ? 0 : td2[h])) * 0.5;
          a.push(aE.length);
          for (const y of near) {
            let z = sh[y][h];
            if (t >= 0 && sh[y][t] < z) z = sh[y][t];
            if (z > reachOf(en[y], u)) continue;
            const n = Math.min(u.hb, Math.max(1, u.foB[y] - v2)),
              v = n * u.v + (n >= u.hb ? u.kb : 0) - (wet ? 0 : u.back[y]);
            if (v <= 0 && h != hqF) continue;
            aE.push(y);
            aV.push(Math.max(1, v));
            aN.push(n);
          }
        }
        a.push(aE.length);
        Object.assign(u, { a, aE, aV, aN });
      }
      VE.fill(0);
      for (const u of crew) for (let k = u.a[u.at]; k < u.a[u.at + 1]; k++) VE[u.aE[k] * nm + u.x] = u.aV[k];
      for (let y = 0; y < ne; y++) rank(y);
    };
    const rank = (y) => {
      let a = 0,
        s2 = 0,
        s3 = 0;
      for (let k = y * nm, z = k + nm; k < z; k++) {
        const v = VE[k];
        if (!v) continue;
        if (v > a) a = v;
        s2 += v * v;
        s3 += v * v * v;
      }
      top1[y] = a;
      S2[y] = s2;
      S3[y] = s3;
    };
    const mark = (u, s) => {
      if (u.d.fix) for (let k = u.h * 6; k < u.h * 6 + 6; k++) if (nb[k] >= 0) fixer[nb[k]] += s;
      care[u.h] = s > 0 ? u.need : 0;
      if (u.d.spot) for (let y = 0; y < ne; y++) if (gap(g, u.h, -1, en[y].i, en[y].j) <= 2) eye[y] += s;
      if (!u.d.armed || u.d.fly || u.hi) return;
      for (let y = 0; y < ne; y++) if (gap(g, u.h, u.t, en[y].i, en[y].j) == 1) adj[y] += s;
    };
    const lift = (u) => {
      occ[u.h] = -1;
      if (u.t >= 0) occ[u.t] = -1;
      if (u.tg >= 0) {
        sumD[u.tg] -= u.tn;
        powr[u.tg] -= u.meB[u.tg];
      }
      mark(u, -1);
    };
    const drop = (u, c, y, n, z) => {
      const old = u.at;
      u.at = c;
      u.h = u.cand[c];
      u.t = u.tail[c];
      occ[u.h] = u.x;
      if (u.t >= 0) occ[u.t] = u.x;
      u.tg = y;
      u.tn = n;
      u.tq = z;
      if (y >= 0) {
        sumD[y] += n;
        powr[y] += u.meB[y];
      }
      mark(u, 1);
      if (old == c || !u.a.length) return;
      for (let k = u.a[old]; k < u.a[old + 1]; k++) VE[u.aE[k] * nm + u.x] = 0;
      for (let k = u.a[c]; k < u.a[c + 1]; k++) VE[u.aE[k] * nm + u.x] = u.aV[k];
      for (let k = u.a[old]; k < u.a[old + 1]; k++) rank(u.aE[k]);
      for (let k = u.a[c]; k < u.a[c + 1]; k++) rank(u.aE[k]);
    };
    const left = (y) => Math.max(0, 1 - (sumD[y] / en[y].hp) * 0.95);
    // Gegnerische Fabriken, aus denen frische Werfer und Geschütze das HQ beschießen könnten. Steht jemand
    // darauf, entsteht dort nichts – das entscheidet die meisten Belagerungen.
    const forge = [];
    if (hqF >= 0) S.G.forEach((t, i) => t.t == "F" && t.o == q && far(g, i, hqF) <= 5 && forge.push(i));
    const works = (150 + X.incF) / 350;
    /** Hält ein Belagerer auf dem gegnerischen HQ die Gegenrunde aus? */
    const hold = (u, c) => {
      let D = 0,
        n = 0;
      for (let k = u.a[c]; k < u.a[c + 1]; k++) D += left(u.aE[k]) * u.aN[k] * 1.1;
      for (const i of forge) if (occ[i] < 0) n++;
      D += Math.min(n, works) * Math.max(1, 10 - (u.g0 + td2[hqF]) * 0.5);
      return (D < u.hb ? 1 : (u.hb / D) ** 3 * 0.5) * u.live;
    };
    const fear = (u, c) => {
      let s = 0,
        n = 0;
      for (let k = u.a[c]; k < u.a[c + 1]; k++) {
        const y = u.aE[k],
          r = left(y);
        if (r <= 0) continue;
        // Jeder Gegner schießt nur einmal: Wer sich zu anderen stellt, teilt sich die Gefahr mit ihnen
        const v = u.aV[k],
          old = VE[y * nm + u.x],
          o2 = Math.max(0, S2[y] - old * old),
          o3 = Math.max(0, S3[y] - old * old * old);
        let m = (o3 + v * v * v) / (o2 + v * v) - (o2 > 1e-3 ? o3 / o2 : 0);
        if (m < W.mu * v) m = W.mu * v;
        s += r * m;
        n += r * u.aN[k];
      }
      const cap = u.hb * u.v;
      if (s > cap) s = cap;
      if (n >= u.hb) s += u.kb * Math.min(1, n / u.hb - 0.6);
      return s;
    };
    /**
     * Bestes Feld und Ziel für u, während alle anderen stehen bleiben; u ist dafür vom Plan genommen. only: nur
     * dieses Kandidatenfeld. In u.wish steht das beste Feld, das gerade ein anderer von uns belegt.
     */
    const seek = (u, l, only = u.lock ? u.at : -1) => {
      let bs = -INF,
        bc = -1,
        by = -1,
        bn = 0,
        bq = 0,
        ws = -INF,
        wc = -1;
      for (let c = only < 0 ? 0 : only, z = only < 0 ? u.cand.length : only + 1; c < z; c++) {
        const h = u.cand[c],
          t = u.tail[c],
          o = occ[h];
        if (t >= 0 && occ[t] >= 0) continue;
        if (o >= 0 && (!W.swap || !my[o].go || my[o].lock)) continue;
        let s = u.stat[c] - l * fear(u, c) * u.lam[c];
        if (h == hqF && u.d.cap) s += hold(u, c) * W.win + 60;
        else if (hqF >= 0 && occ[hqF] >= 0) {
          if (far(g, h, hqF) == 1) s += W.ring;
          const b = my[occ[hqF]];
          if (b.d.cap && forge.includes(h)) {
            occ[h] = -1;
            const p0 = hold(b, b.at);
            occ[h] = u.x;
            s += (hold(b, b.at) - p0) * W.win;
            occ[h] = o;
          }
        }
        let as = 0,
          ay = -1,
          an = 0,
          aq = 0;
        for (let k = u.b[c]; k < u.b[c + 1]; k++) {
          const y = u.bE[k],
            e = en[y],
            more = Math.min(3, adj[y]) * HIT.flank + (eye[y] && u.d.ind ? HIT.spot : 0),
            n = Math.max(1, Math.round(u.bN[k] + more * u.meB[y])),
            h0 = Math.min(sumD[y], e.hp),
            h1 = Math.min(sumD[y] + n, e.hp);
          let v = (h1 - h0) * (e.v + (l * top1[y]) / e.hp) + (h0 < e.hp && h1 >= e.hp ? e.kb : 0) - u.bQ[k];
          v *= u.live;
          if (v > as) {
            as = v;
            ay = y;
            an = n;
            aq = u.bQ[k];
          }
        }
        s += as;
        // Umfassung und Drohnen helfen den anderen
        if (u.d.armed && !u.d.fly && !u.hi) {
          for (let y = 0; y < ne; y++)
            if (powr[y] > 0 && adj[y] < 3 && gap(g, h, t, en[y].i, en[y].j) == 1) s += HIT.flank * powr[y] * en[y].v;
        } else if (u.d.spot)
          for (let y = 0; y < ne; y++)
            if (powr[y] > 0 && !eye[y] && far(g, h, en[y].i) <= 2) s += 0.5 * HIT.spot * powr[y] * en[y].v;
        if (u.d.fix) for (let k = h * 6; k < h * 6 + 6; k++) s += nb[k] >= 0 ? care[nb[k]] : 0;
        if (doc && fixer[h] && u.d.land) s += u.need;
        if (o >= 0) {
          if (s > ws) {
            ws = s;
            wc = c;
          }
        } else if (s > bs) {
          bs = s;
          bc = c;
          by = ay;
          bn = an;
          bq = aq;
        }
      }
      u.ws = ws;
      u.wc = wc;
      return [bc, by, bn, bq, bs];
    };
    const choose = (u, l) => {
      const c = u.at,
        y = u.tg;
      lift(u);
      const a = seek(u, l);
      drop(u, a[0], a[1], a[2], a[3]);
      u.s = a[4];
      return a[0] != c || a[1] != y;
    };
    /** Wer ein besetztes Feld deutlich besser nutzen kann, bekommt es; der andere sucht sich ein neues. */
    const trade = (l) => {
      for (const u of order) {
        if (u.lock || !u.go) continue;
        choose(u, l);
        if (u.wc < 0 || u.ws < u.s + 2) continue;
        const c = u.wc,
          w = my[occ[u.cand[c]]];
        choose(w, l);
        if (occ[u.cand[c]] != w.x) continue;
        const a0 = [u.at, u.tg, u.tn, u.tq, u.s],
          b0 = [w.at, w.tg, w.tn, w.tq, w.s];
        lift(u);
        lift(w);
        const a = seek(u, l, c);
        let ok = 0;
        if (a[0] >= 0) {
          drop(u, a[0], a[1], a[2], a[3]);
          const b = seek(w, l);
          if (b[0] >= 0 && a[4] + b[4] > a0[4] + b0[4] + 1) {
            drop(w, b[0], b[1], b[2], b[3]);
            u.s = a[4];
            w.s = b[4];
            ok = 1;
          } else lift(u);
        }
        if (!ok) {
          drop(u, a0[0], a0[1], a0[2], a0[3]);
          drop(w, b0[0], b0[1], b0[2], b0[3]);
          u.s = a0[4];
          w.s = b0[4];
        }
      }
    };
    /** Gesamtwert des Plans; als Antwort nimmt jeder überlebende Gegner sein bestes Ziel. */
    const total = () => {
      let s = 0;
      for (const u of crew) {
        s += u.stat[u.at] - (u.tg >= 0 ? u.tq : 0);
        if (u.h == hqF && u.d.cap) s += hold(u, u.at) * W.win;
      }
      for (let y = 0; y < ne; y++) s += Math.min(en[y].hp, sumD[y]) * en[y].v + (sumD[y] >= en[y].hp ? en[y].kb : 0);
      const rem = my.map((u) => u.hb),
        o = [...en.keys()].sort((a, b) => top1[b] - top1[a] || a - b);
      let f = 0;
      for (const y of o) {
        const r = left(y);
        if (r <= 0.02 || !top1[y]) continue;
        let b = 0,
          bx = -1,
          bm = 0;
        for (const u of crew) {
          if (!VE[y * nm + u.x] || rem[u.x] <= 0) continue;
          let n = 0;
          for (let k = u.a[u.at]; k < u.a[u.at + 1]; k++) if (u.aE[k] == y) n = u.aN[k] * r;
          const m = Math.min(n, rem[u.x]),
            w = m * u.v + (n >= rem[u.x] ? u.kb : 0) - u.back[y] * r;
          if (w > b) {
            b = w;
            bx = u.x;
            bm = m;
          }
        }
        if (bx >= 0) {
          rem[bx] -= bm;
          f += b;
        }
      }
      return s - lam * f;
    };
    const order = crew.filter((u) => u.go || u.lock || u.b[u.cand.length]).sort((a, b) => b.c - a.c || a.id - b.id);
    const sweep = (n, l) => {
      for (let r = 0, ch = 1; ch && r < n; r++) {
        ch = 0;
        for (const u of order) if (choose(u, l)) ch = 1;
      }
    };
    let best = null;
    for (const st of W.starts) {
      for (const u of crew) u.a = [];
      for (const u of crew) lift(u);
      for (const u of crew) drop(u, u.lock ? u.at : 0, -1, 0, 0);
      expose(open);
      sweep(2, lam * st);
      yield;
      expose(threat(1));
      yield;
      sweep(2, (lam * (st + 1)) / 2);
      if (W.swap) {
        yield;
        trade(lam);
        yield;
      }
      sweep(2, lam);
      yield;
      expose(threat(1));
      const s = total();
      if (!best || s > best.s) best = { s, at: my.map((u) => u.at) };
      yield;
    }
    // Wem im Gedränge nur das falsche Wasser blieb: Platz schaffen, notfalls rücken andere weiter
    const cells = (u, c) => [u.cand[c], u.tail[c]].filter((i) => i >= 0);
    occ.fill(-1);
    for (const u of crew) for (const i of cells(u, best.at[u.x])) occ[i] = u.x;
    for (const u of crew) {
      if (u.lock) continue;
      best.s += (u.trap[best.at[u.x]] * W.sink) / 2;
      if (u.trap[best.at[u.x]] == 2) room(X, u, best.at, occ, cells);
    }
    X.score = best.s;
    for (const u of crew) [u.h, u.t] = [u.cand[best.at[u.x]], u.tail[best.at[u.x]]];
    // ---- Befehle ----
    const O = [];
    for (const j of jobs) {
      for (const r of j.in) O.push({ t: "m", u: r.u.id, path: r.path, on: j.v.id });
      const v = j.v;
      if (v.cand[v.at] != v.i) O.push({ t: "m", u: v.id, path: Rules.way(K, v.R, v.cand[v.at]) });
      for (const [r, h] of j.out) O.push({ t: "u", u: v.id, id: r.id, c: h % S.W, r: (h / S.W) | 0 });
    }
    my.forEach((u, x) => {
      const c = best.at[x];
      if (c && !u.lock) O.push({ t: "m", u: u.id, path: Rules.way(K, u.R, u.cand[c]) });
    });
    return O;
  }
  /**
   * Holt u aus dem Wasser: die billigste Kette, in der u ein sicheres Feld nimmt, dessen Besetzer das nächste und so
   * weiter, bis einer ein freies findet. at: gewählter Kandidat je Einheit, occ: Belegung; beide werden angepasst.
   */
  function room({ my, hqF }, u, at, occ, cells) {
    const open = new Map([[u, { s: 0, by: null, c: 0 }]]), // Einheit → Verlust bis hier, wer sie von wo verdrängt
      done = new Set();
    let end = null;
    for (;;) {
      let v = null;
      for (const [x, e] of open) if (!done.has(x) && (!v || e.s < open.get(v).s)) v = x;
      if (!v || (end && end.s <= open.get(v).s)) break;
      done.add(v);
      const safe = [...v.cand.keys()].filter((c) => v.trap[c] < 2),
        top = v == u ? Math.max(...safe.map((c) => v.stat[c])) : v.stat[at[v.x]];
      for (const c of safe) {
        const s = open.get(v).s + 1 + Math.max(0, top - v.stat[c]),
          on = new Set(cells(v, c).map((i) => occ[i]).filter((x) => x >= 0 && x != v.x));
        if (on.size > 1 || (end && end.s <= s)) continue;
        if (!on.size) {
          // Zwei Einheiten der Kette dürfen nicht dasselbe Feld nehmen
          const l = [[v, c]];
          for (let e = open.get(v); e.by; e = open.get(e.by)) l.push([e.by, e.c]);
          const all = l.flatMap(([x, d]) => cells(x, d));
          if (new Set(all).size == all.length) end = { s, l };
          continue;
        }
        const x = my[[...on][0]];
        if (x == u || done.has(x) || !x.go || x.lock || x.cand[at[x.x]] == hqF) continue;
        if (!open.has(x) || s < open.get(x).s) open.set(x, { s, by: v, c });
      }
    }
    if (!end) return;
    for (const [x] of end.l) for (const i of cells(x, at[x.x])) occ[i] = -1;
    for (const [x, c] of end.l) {
      at[x.x] = c;
      for (const i of cells(x, c)) occ[i] = x.x;
    }
  }

  /**
   * Transporte: Wer ist mit Hilfe schneller am Ziel? Einsteigen, Fahrt und Aussteigen passen in eine Runde.
   * Legt Transporter (lock 1), Ausgestiegene (lock 1 auf einem neuen Feld) und Mitfahrer (lock 2) fest.
   */
  function haul(X, { my, value, risk, grid, lg, storm, foothold }) {
    const { S, K, g, p, N } = X,
      nb = g.nb,
      jobs = [],
      used = new Uint8Array(N);
    const lifts = my.filter((v) => v.d.carry && !v.raw && v.u.ai != "hold" && !Rules.stunned(S, v.u));
    if (!lifts.length) return jobs;
    // Wer das gegnerische HQ zu Fuß erreicht, hat dort Vorrang
    if (X.hqF >= 0 && my.some((u) => u.d.cap && u.go && u.cand.includes(X.hqF))) used[X.hqF] = 1;
    const now = X.lv[0],
      memo = new Map(),
      at = (u, h) => {
        let m = memo.get(u.id);
        if (!m) memo.set(u.id, (m = new Float32Array(N).fill(NaN)));
        if (m[h] !== m[h]) {
          // Das Warten auf ein Schiff zählt hier nicht: Es ist ja da. Wer übers Meer kommt, kann nicht zurück
          const s = value(u, h) - (u.wait ? pull(X, u.wait, h, u.m4) : 0);
          m[h] = (s > 0 && (u.cut || u.i < 0) && !X.S.mis ? s * foothold(u, h) : s) - risk(u, h) - (deep(X, u, h) ? X.W.sink / 2 : 0);
          if (h == X.hqF && u.d.cap) m[h] += storm(u) * X.W.win;
        }
        return m[h];
      },
      lands = (u, h) =>
        entry(X, u.d.mc, now)[h] < 255 &&
        (!u.wade || effT(S.G[h], now) != "~") &&
        !used[h] &&
        !caught(X, u, h, -1) &&
        !(YARD[S.G[h].t] && S.G[h].o == p);
    // Was bringt jedem der eigene Fußweg?
    const walk = (u) => {
      if (u.best == null) {
        u.best = -INF;
        u.cand.forEach((h, c) => u.trap[c] == 2 || (u.best = Math.max(u.best, at(u, h))));
      }
      return u.best;
    };
    for (const u of my) u.best = null;
    /** Wohin mit u? Ein Wegefeld des Transporters v zu den besten Landeplätzen */
    const course = (v, u) => {
        const val = new Float32Array(N),
          sea = entry(X, v.d.mc, X.lv[2]),
          land = entry(X, u.d.mc, X.lv[2]);
        for (let i = 0; i < N; i++)
          if (sea[i] < 255)
            for (let k = i * 6; k < i * 6 + 6; k++) {
              const j = nb[k];
              if (j >= 0 && land[j] < 255) val[i] = Math.max(val[i], at(u, j) * 0.9);
            }
        return flows(X, v.d, v.d.mv, val, lg);
      },
      charts = new Map();
    for (const v of lifts) {
      const aboard = X.held.filter((u) => u.u.in === v.id),
        room = v.d.carry.n - aboard.length,
        load = aboard.map((u) => ({ u, walk: 0, path: null, F: course(v, u) }));
      if (room > 0)
        for (const u of my) {
          if (u.lock || !u.go || !Rules.boards(K, u.u, v.u, 0)) continue;
          let bj = -1,
            bi = -1;
          for (const i of [v.i, v.j])
            if (i >= 0)
              for (let k = i * 6; k < i * 6 + 6; k++) {
                const j = nb[k];
                if (j >= 0 && u.R.D[j] < u.R.lim && (bj < 0 || u.R.D[j] < u.R.D[bj])) {
                  bj = j;
                  bi = i;
                }
              }
          if (bj < 0) continue;
          // Wer sonst nie hinüberkommt, bleibt auch länger an Bord. Gleiche Einheiten haben gleiche Ziele
          let F = null;
          if (u.cut || u.sunk) {
            const key = v.k + u.k;
            if (!charts.has(key)) charts.set(key, course(v, u));
            F = charts.get(key);
          }
          load.push({ u, walk: u.sunk ? Math.min(walk(u), at(u, u.i)) - X.W.save * u.c : walk(u), path: [...Rules.way(K, u.R, bj), [bi % S.W, (bi / S.W) | 0]], from: u.i, F });
        }
      if (!load.length) continue;
      let best = null,
        alone = -INF;
      v.cand.forEach((h, c) => {
        if (used[h] || v.trap[c] == 2) return;
        const o = grid[h],
          me = at(v, h);
        if (me > alone) alone = me;
        if (o && o.p == p && o.id !== v.id && !load.some((r) => r.u.id === o.id)) return;
        // Beste Aussteigefelder
        const L = [];
        for (const r of load) {
          // An Bord teilt man das Schicksal des Transporters
          let stay = r.F ? pull(X, r.F, h, v.m4) * 0.93 - (risk(v, h) / v.c) * r.u.c : -INF;
          const l = [];
          for (let k = h * 6; k < h * 6 + 6; k++) {
            const j = nb[k];
            if (j < 0 || !lands(r.u, j)) continue;
            const e = grid[j];
            if (e && (e.p != p || (e.id !== v.id && e.id !== r.u.id))) continue;
            l.push([at(r.u, j), j]);
          }
          l.sort((a, b) => b[0] - a[0]);
          L.push({ r, l, stay, s: Math.max(stay, l.length ? l[0][0] : -INF) - r.walk });
        }
        // An Bord ist, wer schon an Bord ist; dazu die lohnendsten Einsteiger
        const crew = L.filter((x) => !x.r.path),
          more = L.filter((x) => x.r.path && x.s > 15).sort((a, b) => b.s - a.s);
        let s = me,
          n = 0;
        const out = [],
          inn = [],
          busy = new Set([h]);
        for (const x of [...crew, ...more]) {
          if (x.r.path && n >= room) break;
          const j = x.l.find((y) => !busy.has(y[1]));
          if (j && j[0] > x.stay) {
            busy.add(j[1]);
            out.push([x.r, j[1], j[0]]);
            s += j[0] - x.r.walk;
          } else if (x.stay > -INF) s += x.stay - x.r.walk;
          else continue;
          if (x.r.path) {
            inn.push(x.r);
            n++;
          }
        }
        if (o && o.p == p && o.id !== v.id && !inn.some((r) => r.u.id === o.id)) return;
        if ((out.length || inn.length || crew.length) && (!best || s > best.s)) best = { s, c, h, out, inn };
      });
      if (!best || (!aboard.length && best.s < alone + 20)) continue;
      v.lock = 1;
      v.cand = [v.i, best.h];
      v.tail = [v.j, -1];
      v.stat = [0, 0];
      v.lam = [1, 1];
      v.at = 1;
      used[best.h] = 1;
      const job = { v, in: [], out: [] };
      for (const r of best.inn) {
        job.in.push({ u: r.u, path: r.path });
        r.u.lock = 2;
      }
      for (const [r, h, s] of best.out) {
        used[h] = 1;
        job.out.push([r.u, h]);
        if (r.path) {
          r.u.lock = 1;
          r.u.cand = [r.u.i, h];
          r.u.tail = [-1, -1];
          r.u.stat = [0, value(r.u, h)];
          r.u.lam = [1, 1];
          r.u.at = 1;
        }
      }
      jobs.push(job);
    }
    return jobs;
  }

  // ---------- Bauen ----------
  /** Abstand jedes Feldes zum nächsten Feld mit ok(i). */
  function spread(X, ok) {
    const n = new Uint8Array(X.N).fill(99),
      nb = X.g.nb;
    let a = 0,
      b = 0;
    for (let i = 0; i < X.N; i++)
      if (ok(i)) {
        n[i] = 0;
        line[b++] = i;
      }
    while (a < b) {
      const i = line[a++];
      for (let k = i * 6; k < i * 6 + 6; k++) {
        const j = nb[k];
        if (j >= 0 && n[j] == 99) {
          n[j] = n[i] + 1;
          line[b++] = j;
        }
      }
    }
    return n;
  }
  // Womit wir rechnen, auch ohne es zu sehen: Art, Wert, Abstand zum Wasser, Abstand zum Land
  const GUESS = [
    ["T", 250, 3, 0],
    ["K", 350, 3, 0],
    ["A", 200, 3, 0],
    ["R", 100, 2, 0],
    ["H", 150, 0, 0],
    ["X", 100, 0, 0],
    ["P", 120, 0, 2],
    ["Q", 100, 0, 3],
  ];
  function build(X, O) {
    const { S, W, p, q, g, my, en } = X,
      sites = Plan.sites(S, p, O),
      cash = Plan.funds(S, p, O);
    if (!sites.length || cash < 60) return O;
    const sea = entry(X, "sea", 0),
      dS = spread(X, (i) => sea[i] < 255),
      dL = spread(X, (i) => sea[i] == 255),
      F = [], // Gegner: { z: Musterwerte, w: Wert, s, l }
      foe = new Float32Array(7),
      cov = new Float32Array(7),
      mine = {},
      base = {};
    let all = 0,
      army = 600;
    const add = (k, w, s, l, hp) => {
      const z = base[k] || (base[k] = model(X, k, q));
      F.push({ z, w, s, l, c: z.d.c + (z.d.cap ? 40 : 0) });
      foe[z.cl] += w;
      all += w;
    };
    for (const e of en) add(e.k, (e.d.c * e.hp) / e.mh, e.d.fly ? 0 : dS[e.i], e.d.fly ? 0 : dL[e.i]);
    const dark = S.fog ? Math.max(1, (X.foes - all) / 1400) : 0.6;
    for (const [k, w, s, l] of GUESS) add(k, w * dark, s, l);
    const meets = (d, rg, f) => (d.fly ? 1 : d.sea ? f.s <= rg : f.l <= rg);
    for (const u of [...my, ...X.held]) {
      const w = (u.d.c * u.hp) / u.mh;
      mine[u.k] = (mine[u.k] || 0) + w;
      army += w;
      if (!u.d.armed) continue;
      const ok = new Float32Array(7);
      for (const f of F) if (u.d.at[f.z.cl] && meets(u.d, u.rg, f)) ok[f.z.cl] += f.w / foe[f.z.cl];
      for (let c = 0; c < 7; c++) cov[c] += (w * u.d.at[c] * ok[c]) / 8;
    }
    const need = [...foe].map((v, c) => Math.min(3, Math.max(0.35, ((v + 150) / (cov[c] + 150)) ** 0.8)));
    // Kampfwert je Art: angerichteter Schaden, bis die Einheit selbst fällt
    const might = {};
    for (const k in UN) {
      const d = UN[k];
      if (d.off || !d.armed) continue;
      const me = model(X, k, p);
      let G = 0,
        L = 0;
      for (const f of F) {
        const z = f.z,
          dry = d.fly || d.sea ? 0 : 1;
        if (d.at[z.cl] && meets(d, me.rg, f)) {
          const a = dmg(me, z, 0.4, 0, z.d.land ? 1 : 0, z.d.land ? 0.5 : 0);
          G += (f.w / all) * need[z.cl] * (Math.min(a, z.hp) / z.hp) * f.c;
        }
        if (z.d.at[me.cl]) L += ((f.w / all) * Math.min(d.hp, dmg(z, me, 0.4, 0, dry, 0))) / d.hp;
      }
      might[k] = (G * 5) / (1 + 5 * L * (d.r > 1 ? 1 : 1.6));
    }
    // Rollen
    const hurt = my.reduce((s, u) => s + (u.d.land ? (u.mh - u.hp) * u.v : 0), 0),
      guns = my.reduce((s, u) => s + (u.d.ind ? u.d.c : 0), 0),
      wings = my.reduce((s, u) => s + (u.d.fly ? u.d.c : 0), 0),
      lg = -Math.log(W.gam),
      wet = S.G.filter((t) => "PO".includes(t.t) && t.o != p),
      // Wie viele Eroberer sind bald vor dem HQ? Entfernte zählen nur zum Teil
      foot = (i, mv) => {
        let a = Infinity;
        for (const f of X.toHQ || []) a = Math.min(a, turns(X, f, i, mv * 4));
        return a;
      },
      siege = S.siege && S.siege[p] && en.find((e) => e.id === S.siege[p].id),
      caps = my.filter((u) => u.d.cap && u.u.ai != "hold"),
      wait = caps.filter((u) => u.cut).length,
      // Trennt das Meer den Bauplatz vom Gegner (isle), zählen nur Transporter, die hinüberkommen
      crosses = (d, isle) => d.carry && (isle ? d.fly || d.sea : d.carry.cl == "i"),
      seats = [false, true].map((isle) => my.reduce((n, u) => n + (crosses(u.d, isle) ? u.d.carry.n : 0), 0)),
      // Züge bis zum gegnerischen HQ, wenn ein Transporter hilft: einsteigen, hinüber, das letzte Stück zu Fuß
      sail = (i) => far(g, i, X.hqF) / 5 + 2,
      ready = my
        .filter((u) => u.d.cap && !(u.aim && u.aim.at > 2.5))
        .reduce((n, u) => n + Math.exp(-lg * (u.cut ? sail(u.i) : foot(u.i, u.d.mv))), 0),
      prize = (X.prize || []).map((z) => ({ ...z }));
    /** Züge eines neuen Eroberers bis zum gegnerischen HQ, zu Fuß oder auf einem freien Platz im Transporter. */
    const land = (s, mv, got) =>
      !s.isle ? foot(s.i, mv) : seats[1] + (got.seat || 0) > wait + (got.legs || 0) ? sail(s.i) + 0.5 : Infinity;
    const site = sites.map((t) => {
      const i = t.r * S.W + t.c;
      let near = 99;
      for (const e of en) if (e.p) near = Math.min(near, far(g, i, e.i));
      if (X.hqF >= 0) near = Math.min(near, far(g, i, X.hqF));
      const isle = !!W.ferry && !S.mis && X.hqF >= 0 && !linked(X, X.toHQ, i, UN.T.mv * 4);
      // Landungen lohnen sich erst, wenn drüben nicht mehr alles auf sie wartet, und je länger es dauert
      return { t, i, near, isle, raid: X.hqF < 0 ? 0 : X.raid + (isle ? W.isle * X.luck * X.push : W.hq * X.zeal) };
    });
    site.sort((a, b) => a.near - b.near || a.i - b.i);
    // Wie viel vom Gegner erreicht eine Landeinheit vom Bauplatz aus selbst? Auf Inseln wenig: Dann lohnen sich Schiffe,
    // Flugzeuge und Transporter
    const part = {},
      // Abstand jedes Feldes zu dem Wasser, das ein Schiff vom Hafen s aus bei Flut erreicht
      shore = (s) => {
        if (!part[s.i]) {
          const val = new Float32Array(X.N);
          val[s.i] = 1;
          const { D } = flow(X, "sea", 5, 1, val, lg);
          part[s.i] = spread(X, (i) => D[i] < FAR);
        }
        return part[s.i];
      },
      share = (d, s) => {
        // Ein Schiff, das von diesem Hafen aus niemanden erreicht, ist nichts wert. Im Nebel genügt gegnerisches Ufer
        if (d.sea) {
          const near = (i) => shore(s)[i] <= Math.max(1, d.r);
          return en.some((e) => e.p && d.at[e.cl] && near(e.i)) || (S.fog && S.G.some((t, i) => t.o == q && near(i))) ? 1 : 0;
        }
        if (!d.land || !d.mv || X.hqF < 0 || S.mis || !W.ferry) return 1;
        const key = d.mc + d.mv + "," + s.i;
        if (part[key] == null) {
          const val = new Float32Array(X.N);
          val[s.i] = 1;
          const Fl = flows(X, d, d.mv, val, lg),
            ok = (i) => linked(X, Fl, i, d.mv * 4);
          let sum = ok(X.hqF) ? 1200 : 0,
            tot = 1200;
          for (const e of en)
            if (e.p && e.d.land) {
              const w = (e.d.c * e.hp) / e.mh;
              tot += w;
              if (ok(e.i)) sum += w;
            }
          part[key] = sum / tot;
        }
        return part[key];
      };
    const some = (k) => mine[k] || 0,
      taste = {};
    for (const k in UN) taste[k] = (W.pref[k] ?? 1) * (1 + W.whim * (Hex.hash(S.seed, p, "bau", k) / 2147483648 - 1));
    // Der Kommandeur baut, was ihm liegt: Jeder Dauerbonus und jeder Befehl zählt für die Einheiten, denen er hilft
    const co = CO[S.co && S.co[p]],
      helps = (k, f) =>
        f.c && f.c != "all" && f.c != "land" && !f.foe && (f.s == "cost" ? f.v < 0 : !(f.v < 0)) && Rules.inG(k, f.c),
      gifts = co ? [...co.pas.map((f) => [f]), ...co.pw.map((w) => w.fx)] : [],
      bent = (k) => 1 + (UN[k].armed ? W.bent : 0) * gifts.filter((l) => l.some((f) => helps(k, f))).length,
      bents = {};
    for (const k in UN) bents[k] = (W.want[k] ?? 1) * bent(k);
    /** Wert einer Einheit der Art k auf Bauplatz s; got = in dieser Runde schon gewählt. */
    const gain = (k, s, got, took) => {
      const d = UN[k],
        have = some(k) + (got[k] || 0),
        t = Math.max(0, s.near - d.r - 1) / (d.mv * (d.mc == "wheel" || d.mc == "track" ? 1.4 : 1)),
        late = Math.exp(-lg * 0.8 * t);
      let v = ((might[k] || 0) * taste[k] * late * (s.isle ? W.sea[k] ?? 1 : 1) * (d.sea ? share(d, s) : 0.2 + 0.8 * share(d, s))) / (1 + (4 * have) / army),
        z = null;
      if (d.cap) {
        let b = 0;
        for (const y of prize) {
          if (took.has(y.i)) continue;
          let a = Infinity;
          for (const f of y.F) a = Math.min(a, turns(X, f, s.i, d.mv * 4));
          a += 0.5;
          const w = y.v * (Math.exp(-lg * a) - (y.at < 90 ? Math.exp(-lg * y.at) : 0));
          if (w > b) {
            b = w;
            z = y.i;
          }
        }
        v += b * 0.9;
        v += s.raid * Math.exp(-lg * (land(s, d.mv, got) + 0.5)) * Math.max(0, 1 - (ready + (got.men || 0)) / W.storm);
        z = z ?? -1;
      }
      // Wer den Belagerer sofort trifft, rettet das Spiel
      if (siege && d.at[siege.cl] && !d.ag) {
        const n = far(g, s.i, X.hqM);
        if (n >= d.mr && n <= d.r) v += (W.win * Math.min(1, Math.max(1, d.at[siege.cl] - 3) / siege.hp)) / 2;
      }
      // Transporter bringen Eroberer schneller zum HQ
      if (crosses(d, s.isle) && X.hqF >= 0 && W.ferry) {
        const far0 = far(g, s.i, X.hqF),
          tc = far0 / (d.fly ? d.mv : d.sea ? d.mv * 0.8 : d.mv * 1.2) + 1;
        let a = 0,
          b = 0;
        for (const u of caps) {
          if (far(g, u.i, s.i) > (s.isle ? 7 : 4)) continue;
          const w = Math.exp(-lg * tc) - Math.exp(-lg * foot(u.i, u.d.mv));
          if (w > a) [a, b] = [w, a];
          else if (w > b) b = w;
        }
        // … aber nur, solange es mehr Eroberer als freie Sitze gibt
        const free = caps.length + (got.legs || 0) - seats[+s.isle] - (got.seat || 0);
        v += ((a + b) * s.raid * 0.6 * Math.max(0, Math.min(1, free / 2))) / (1 + (3 * have) / 240);
      }
      if (d.fix) v += (hurt * 0.5) / (1 + have / 60);
      if (d.spot) v += (guns * 0.12) / (1 + have / 40);
      if (d.pio && (d.sea ? wet.some((t) => shore(s)[t.r * S.W + t.c] <= 1) : wet.length)) v += (400 * late) / (1 + have / 70);
      if (k == "V") v += (wings * 0.15) / (1 + have / 300);
      return [v * bents[k], z];
    };
    let best = null;
    for (const mu of [3, 2.4, 1.9, 1.5, 1.2, 1, 0.8, 0.65, 0.5, 0.4, 0.3, 0.2, 0.1, 0.03]) {
      let left = cash,
        sum = 0;
      const l = [],
        got = {},
        took = new Set();
      for (const s of site) {
        let b = null,
          bs = 0,
          bv = 0,
          bz = null;
        for (const k of Rules.yard(S, s.t, p)) {
          const c = Rules.price(S, p, k);
          if (c > left) continue;
          const [v, z] = gain(k, s, got, took),
            w = v - mu * c;
          if (w > bs) {
            bs = w;
            b = k;
            bv = v;
            bz = z;
          }
        }
        if (!b) continue;
        left -= Rules.price(S, p, b);
        got[b] = (got[b] || 0) + UN[b].c;
        if (UN[b].cap) {
          got.men = (got.men || 0) + Math.exp(-lg * (land(s, UN[b].mv, got) + 0.5));
          got.legs = (got.legs || 0) + 1;
        }
        if (crosses(UN[b], s.isle)) got.seat = (got.seat || 0) + UN[b].carry.n;
        if (bz != null) took.add(bz);
        sum += bv;
        l.push({ t: "b", k: b, c: s.t.c, r: s.t.r });
      }
      if (!best || sum > best.sum) best = { sum, l };
    }
    return [...O, ...best.l];
  }

  // ---------- Kommandeursbefehle ----------
  /** Was ein Befehl sofort bringt (Geldwert), ohne geänderte Züge und Angriffe. Liefert [Wert, c, r]. */
  function boon(X, w) {
    const { S, my, en, M, g, W } = X,
      N = X.N;
    let v = 0,
      at = null;
    const best = (r, f) => {
      // Bestes Zielfeld: f(e, Abstand) je Gegner im Umkreis
      const sum = new Float32Array(N);
      for (const e of en) {
        const seen = new Set();
        for (const i of [e.i, e.j])
          if (i >= 0)
            ring(g, i, 0, r, (h) => {
              if (seen.has(h)) return;
              seen.add(h);
              sum[h] += f(e, e.j < 0 ? far(g, i, h) : gap(g, e.i, e.j, h, -1));
            });
      }
      let b = -1,
        bs = 0;
      for (let h = 0; h < N; h++)
        if (sum[h] > bs) {
          bs = sum[h];
          b = h;
        }
      if (b >= 0) {
        v += bs;
        at = b;
      }
    };
    for (const f of w.fx) {
      if (f.t == "heal")
        for (const u of my) if (Rules.inG(u.k, f.c)) v += Math.min(f.n, u.mh - u.hp) * u.v;
      if (f.t == "buff" && f.s == "def" && M) v += ward(X, (u) => (Rules.inG(u.k, f.c) ? f.v : 0), 0);
      if (f.t == "buff" && f.foe && f.s == "rng" && M) v += ward(X, () => 0, -f.v);
      if (f.t == "buff" && f.s == "def" && !M && f.n > 1)
        for (const e of en) v += (e.th || 0) * 0.2;
      if (f.t == "wave")
        for (const e of en) {
          const t = S.G[e.i];
          if (e.wade && !e.sw && (t.fl || t.t == "b"))
            v += Math.min(f.n, e.hp) * e.v + (f.n >= e.hp ? e.kb : 0) + e.c * 0.25;
        }
      if (f.t == "strike") best(f.r, (e, n) => worth(e, 0, n ? f.m : f.n));
      if (f.t == "rise") {
        let n = 0;
        for (const t of S.G)
          if (t.t == "c" && t.o == X.p && !Rules.at(S, t.c, t.r)) {
            let d = 99;
            for (const e of en) d = Math.min(d, far(g, e.i, t.r * S.W + t.c));
            if (n++ < f.n) v += d < 5 ? 90 : 60;
          }
      }
      if (f.t == "reveal") v += S.fog ? 40 + X.foes * 0.02 : 0;
      if (f.t == "steal" && !M) v += X.incF >= 200 ? f.n * 1.5 : 0;
      if (f.t == "stun")
        best(f.r, (e) => (e.p ? (M ? e.shot || 0 : e.th || 0) + (e.off ? 0 : 0.15 * e.c) : 0.1 * e.c));
      if (f.t == "defect") {
        const sg = S.siege && S.siege[X.p];
        best(0, (e) => {
          if (!Sim.defectable(S, X.p, e.u)) return 0;
          return ((2 * e.d.c * e.hp) / e.mh) * (1 + 0.08 * e.st) + (sg && sg.id === e.id ? W.win : 0);
        });
      }
    }
    return [v, at];
  }
  /** Ersparter Schaden der laufenden Runde, wenn eigene Einheiten def(u) mehr Verteidigung haben. */
  function ward(X, def, rng) {
    const { my, en, F0, O0 } = X,
      a = new Float32Array(my.length),
      b = new Float32Array(my.length);
    en.forEach((e, y) => {
      if (F0.to[y] < 0) return;
      const [x, n] = O0[y][F0.to[y]],
        u = my[x];
      a[x] += n;
      if (rng && e.d.r > 1 && gap(X.g, e.i, e.j, u.i, u.j) > e.rg - rng) return;
      b[x] += Math.max(1, n - def(u) * 0.5);
    });
    let v = 0;
    my.forEach((u, x) => (v += worth(u, 0, a[x]) - worth(u, 0, b[x])));
    return v;
  }
  /** Lohnende Befehle: { q: Befehl, v: Sofortwert, S: Vorschau oder null (wenn Züge neu zu planen sind) }. */
  function options(X) {
    const { S, p, M, W } = X,
      co = CO[S.co && S.co[p]],
      L = [];
    if (!co || !W.pow) return L;
    co.pw.forEach((w, i) => {
      if (S.cp[p] < w.c || (w.role != "*" && (w.role == "M") != M)) return;
      // Wer neu dazukommt, sieht mehr: Bei Nebel könnte ein Zug desselben Plans an bisher Verborgenem scheitern
      if (S.fog && M && w.fx.some((f) => f.t == "defect" || f.t == "rise")) return;
      const [v, at] = boon(X, w);
      if (w.aim && at == null) return;
      const q = { t: "p", i };
      if (at != null) {
        q.c = at % S.W;
        q.r = (at / S.W) | 0;
      }
      if (!Sim.powerOk(S, p, i, q.c, q.r)) return;
      // Ändert der Befehl, wie wir ziehen oder schießen?
      const plan = !M || w.fx.some((f) => (f.t == "tide" && S.tide.on) || (f.t == "buff" && !f.foe && f.s == "mv"));
      const full = S.cp[p] >= CPMAX - 1 ? 0.45 : S.cp[p] >= CPMAX - 3 ? 0.75 : 1;
      L.push({ q, v: v - w.c * W.cp * full, plan });
    });
    return L;
  }

  // ---------- Angriffsrunde ----------
  function strike(X) {
    const { S, my, en, W } = X,
      w = wall(X, my.map((u) => ({ d: u.d, h: u.i, t: u.j }))),
      ms = S.siege && S.siege[X.q];
    stakes(X);
    // Wie gefährlich ist jeder Gegner für uns, nachdem er gezogen ist?
    for (const e of en) {
      e.th = 0;
      if (e.off) continue;
      const sh = shade(X, w, e, X.lv[0]);
      for (const u of my) {
        const z = u.j >= 0 ? Math.min(sh[u.i], sh[u.j]) : sh[u.i];
        if (z > reachOf(e, u) || !e.d.at[u.cl]) continue;
        const n = Math.min(u.hp, dmg(e, u, 0, 0, X.td[1][u.i], u.dig)),
          b =
            n * u.v +
            (n >= u.hp ? u.kb : 0) +
            (ms && ms.id === u.id ? (n / u.hp) * 0.4 * W.win : 0) -
            (u.d.at[e.cl] && e.d.r <= 1 && !u.off ? dmg(u, e, 0, 0, 1, 0) * e.v : 0);
        if (b > e.th) e.th = b;
      }
      e.th *= W.lam;
    }
    const O = shots(X, my, en, X.td[0]);
    O.forEach((o, x) => my[x].raw && (O[x] = []));
    // Wer nicht aufpasst, schießt auf das Erstbeste
    if (W.lapse)
      O.forEach((o, x) => {
        if (o.length > 1 && luck(X, "lapse", my[x].id) < W.lapse)
          O[x] = [o[Math.floor(luck(X, "ziel", my[x].id) * o.length)]];
      });
    const f = fire(my, en, O, W.spare);
    X.score = f.v;
    // Wessen Opfer nichts entscheidet, der schießt nicht. Jeder Verzicht kann den nächsten sinnlos machen.
    for (let ch = W.spare; ch; ) {
      ch = 0;
      my.forEach((u, x) => {
        if (f.to[x] < 0) return;
        const [y, n, q] = O[x][f.to[x]];
        if (q < u.hp || (f.sum[y] >= en[y].hp && f.sum[y] - n < en[y].hp)) return;
        f.sum[y] -= n;
        f.to[x] = -1;
        ch = 1;
      });
    }
    // Geschossen wird der Reihe nach, und wessen Ziel schon gefallen ist, der bekommt nichts mehr ab. Deshalb kommt zuletzt an
    // die Reihe, wen das Gegenfeuer am meisten kostet
    return my
      .map((u, x) => {
        const [y, , q] = f.to[x] < 0 ? [-1] : O[x][f.to[x]];
        return y >= 0 && [q ? price(u.hp, u.v, u.kb, q) : 0, { t: "a", u: u.id, e: en[y].id }];
      })
      .filter(Boolean)
      .sort((a, b) => a[0] - b[0])
      .map((x) => x[1]);
  }

  // ---------- Vorausdenken ----------
  /** Der Stand, wie wir ihn kennen: ohne verborgene Gegner, mit geschätzter gegnerischer Kasse. Was in fremden Transportern
      sitzt, sehen wir nicht; wir rechnen mit einem Trupp Infanterie. */
  function guess(X) {
    const { S, K, p, q } = X,
      Z = Sim.clone({ ...S, U: K.U, G: S.G, fog: 0, mis: null, hist: [], stat: S.stat });
    Z.rng = Hex.hash("gedanken", S.seed, S.rd);
    if (S.rd < Z.opt.lev - 2) Z.opt.lev = 0; // Der Leviathan kündigt sich erst zwei Runden vorher an
    Z.fund[q] = 150 + (S.mp == q ? X.incF : 0);
    Z.cp[q] = 0;
    Z.co = [0, null, null];
    Z.co[p] = S.co[p];
    Z.co[q] = S.co[q];
    for (const e of K.U)
      if (e.p == q && UN[e.k].carry && UN[e.k].carry.cl != "p")
        Z.U.push({ id: Z.nid++, k: "T", p: q, c: e.c, r: e.r, hp: UN.T.hp, x: 0, dig: 0, f: 0, in: e.id });
    return Z;
  }
  /** Bewertung eines gedachten Stands aus Sicht von p in Geld. */
  function judge(S, p, W) {
    if (S.over) return S.over == p ? 1e6 - S.rd * 1e3 : S.over == 3 ? 0 : -1e6 + S.rd * 1e3;
    let v = 0;
    const h = [null, null, null];
    for (const t of S.G) if (t.t == "H" && t.o) h[t.o] = t;
    for (const u of S.U) {
      if (!u.p) continue;
      const d = UN[u.k],
        w = ((d.c * u.hp) / mhp(u)) * (1 + 0.08 * stars(u)),
        z = h[3 - u.p] && u.in == null ? Hex.dist(u, h[3 - u.p]) : 30;
      v += (u.p == p ? 1 : -1) * w * (1 + (d.sea ? 0 : W.near * Math.max(0, 1 - z / 30)));
    }
    v += (Rules.income(S, p) - Rules.income(S, 3 - p)) * W.prop * 0.7;
    v += S.fund[p] * 0.7 - S.fund[3 - p] * 0.7;
    if (S.opt.mode == "domination") {
      let n = 0;
      for (const t of S.G) if (t.t == "L" && t.o) n += t.o == p ? 1 : -1;
      v += n * W.mast * 0.7 + ((S.vp[p] - S.vp[3 - p]) * W.mast) / 6;
    }
    if (S.siege[3 - p]) v += 700;
    if (S.siege[p]) v -= 700;
    return v;
  }
  /** Schneller Plan für beide Seiten im gedachten Spiel. */
  function* quick(S, p, W) {
    const X = scene(S, p, W);
    if (!X.M) return strike(X);
    const l = yield* march(X);
    return build(X, l);
  }
  /** Spielt jeden Plan in Gedanken n Runden weiter und liefert die Nummer des besten. Läuft dann eine Belagerung, geht es
      zwei Runden länger: Erst dann steht fest, ob das HQ fällt. */
  function* foresee(X, lists, n) {
    const { S, p, W } = X,
      Q = { ...LV[3], ...W, starts: [1], pow: 0, look: 0, noise: 0, blind: 0, lapse: 0 },
      Z0 = guess(X);
    let best = 0,
      bs = -INF;
    const first = yield* quick(Z0, 3 - p, Q);
    for (let i = 0; i < lists.length; i++) {
      const Z = Sim.clone(Z0);
      for (let r = 0; (r < n || (r < n + 2 && (Z.siege[1] || Z.siege[2]))) && !Z.over; r++) {
        const o = {};
        o[p] = r ? yield* quick(Z, p, Q) : lists[i];
        o[3 - p] = r ? yield* quick(Z, 3 - p, Q) : first;
        Sim.step(Z, o);
        yield;
      }
      const s = judge(Z, p, W);
      if (s > bs) {
        bs = s;
        best = i;
      }
    }
    return best;
  }

  /** Plant eine Runde für Seite p. o.w: andere Gewichte. Für den Stab, der um die Befehle eines Menschen herum plant:
      o.by = Einheiten, die keine Befehle mehr brauchen (Set), o.hurt = { id: schon eingeplanter Schaden }. */
  function* think(S, p, lvl = 3, o = {}) {
    if (S.over) return [];
    // Ab hier zählt nur, was p kennt. Sonst verriete schon die Vorschau eines Überläufers, was nur er sehen kann.
    S = Rules.known(S, p);
    const V = LV[lvl] || LV[3],
      W = { ...V, ...(S.opt.mode == "domination" ? V.dom : {}), ...(o.w || {}) },
      free = new Set(S.U.filter((u) => u.p == p && !(o.by && o.by.has(u.id))).map((u) => u.id)),
      // Lagebild mit eingeplantem Kommandeursbefehl q. Wer erst durch ihn dazukommt, nimmt noch keine Befehle an.
      ahead = (q, w = W) => {
        const Y = scene(q ? Sim.preview(S, p, [q]) : S, p, w);
        for (const u of [...Y.my, ...Y.held]) u.raw = !free.has(u.id);
        if (o.hurt) for (const e of Y.en) e.pre = o.hurt[e.id] || 0;
        return Y;
      },
      X = ahead(),
      ask = S.mis && S.mis.ask && S.mis.ask.p == p ? [{ t: "x", i: 0 }] : [];
    yield;
    let best = { v: 0, X, l: X.M ? yield* march(X) : strike(X), q: null };
    // Ein Gezeitenbefehl, der eigene Einheiten auf Grund setzt oder flutet, kommt nicht in Frage
    const sits = (Z, u) => !u.raw && u.lock != 2 && (Z.M ? caught(Z, u, u.h, u.t) : caught(Z, u, u.i, u.j)),
      wet = new Set(X.my.filter((u) => sits(X, u)).map((u) => u.id)),
      soaks = (Y) => Y.my.some((u) => sits(Y, u) && !wet.has(u.id));
    // Lohnt ein Kommandeursbefehl? Ändert er, wie wir ziehen oder schießen, zählt der neue Plan mit.
    for (const { q, v, plan } of options(X)) {
      yield;
      let Y = null,
        l = null,
        a = v;
      if (plan) {
        Y = ahead(q);
        l = X.M ? yield* march(Y) : strike(Y);
        if (soaks(Y)) continue;
        a += Y.score - X.score;
      }
      if (a > best.v) best = { v: a, X: Y, l, q };
    }
    yield;
    if (!best.X) {
      best.X = ahead(best.q);
      best.l = yield* march(best.X);
    }
    if (best.q) best.l = [best.q, ...best.l];
    let O = X.M ? build(best.X, best.l) : best.l;
    yield;
    // Zugvarianten durchspielen und die beste nehmen
    if (W.look && X.M) {
      const lists = [O];
      for (const f of W.forms) {
        const Y = ahead(best.q, { ...W, ...f }),
          l = yield* march(Y);
        lists.push(build(Y, best.q ? [best.q, ...l] : l));
        yield;
      }
      O = lists[yield* foresee(X, lists, W.look)];
    }
    return Sim.check(S, p, [...ask, ...O]);
  }
  /** Der ganze Plan auf einmal. */
  function plan(S, p, lvl, o) {
    const g = think(S, p, lvl, o);
    for (;;) {
      const r = g.next();
      if (r.done) return r.value;
    }
  }
  return { plan, think, LV };
})();
