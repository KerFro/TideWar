// Spielregeln als reine Abfragen auf dem Spielstand S (Aufbau siehe sim.js). Ändert S nie.
// Läuft ohne Browser und wird deshalb in tests/ direkt geprüft.
const Rules = (() => {
  // ---- Zwischenspeicher: hängt unsichtbar an S und wird nach jeder Änderung mit touch(S) geleert ----
  const mem = (S) => {
    if (!S._) Object.defineProperty(S, "_", { value: {}, writable: true, configurable: true });
    return S._;
  };
  const touch = (S) => {
    if (S._) S._ = {};
  };

  // ---- Felder und Einheiten ----
  const ix = (S, c, r) => r * S.W + c;
  const tile = (S, c, r) => (c >= 0 && r >= 0 && c < S.W && r < S.H ? S.G[r * S.W + c] : undefined);
  const byId = (S, id) => S.U.find((u) => u.id === id);
  const cells = (S, u) => (u.c2 != null ? [u.r * S.W + u.c, u.r2 * S.W + u.c2] : [u.r * S.W + u.c]);
  /** Belegung: Feldindex -> Einheit (verladene Einheiten stehen nicht auf der Karte). */
  const grid = (S) => {
    const m = mem(S);
    if (!m.occ) {
      m.occ = new Array(S.W * S.H);
      for (const u of S.U) if (u.in == null) for (const i of cells(S, u)) m.occ[i] = u;
    }
    return m.occ;
  };
  const at = (S, c, r) => (c >= 0 && r >= 0 && c < S.W && r < S.H ? grid(S)[r * S.W + c] : undefined);
  const mhp = (u) => u.mhp || UN[u.k].hp;
  const stars = (u) => Math.min(5, ((u.x || 0) / 5) | 0);
  const cargo = (S, v) => S.U.filter((u) => u.in === v.id);

  // ---- Gezeiten, Wetter, Tageszeit ----
  /** Pegel (-1, 0, 1) in Runde rd; berücksichtigt erzwungene Gezeiten. */
  const tideAt = (S, rd = S.rd) => {
    const T = S.tide;
    if (!T || !T.on) return 0;
    if (T.f && rd >= T.f.from && rd <= T.f.till) return T.f.v;
    let n = rd - 1;
    for (const [v, l] of T.intro) {
      if (n < l) return v;
      n -= l;
    }
    const len = T.loop.reduce((s, x) => s + x[1], 0);
    if (!len) return 0;
    n %= len;
    for (const [v, l] of T.loop) {
      if (n < l) return v;
      n -= l;
    }
    return 0;
  };
  const lvl = (S) => {
    const m = mem(S);
    return m.lvl ?? (m.lvl = tideAt(S));
  };
  /** Nächster Wechsel: { in: Runden bis dahin, to: neuer Pegel } oder null. */
  const tideNext = (S) => {
    const v = tideAt(S);
    for (let n = 1; n < 40; n++) {
      const w = tideAt(S, S.rd + n);
      if (w != v) return { in: n, to: w };
    }
    return null;
  };
  const dayRound = (S, rd = S.rd) => (rd - 1 + (S.dawn || 0)) % DAY;
  const night = (S, rd = S.rd) => {
    const h = dayRound(S, rd);
    return h >= NIGHT[0] && h < NIGHT[1];
  };
  const wx = (S) => WX[(S.wx && S.wx.k) || "clear"];
  /** Gelände, wie es beim aktuellen Pegel wirkt: Ebbe macht Watt ("s"), Flut überspült Strand ("~"). */
  const effT = (t, l) => (t.t == "~" && t.fl && l < 0 ? "s" : t.t == "b" && l > 0 ? "~" : t.t);
  const eff = (S, t, l = lvl(S)) => effT(t, l);
  /** Name des Feldes, wie ihn die Oberfläche nennt. e: Gelände, falls nicht das beim aktuellen Pegel */
  const called = (S, t, e = eff(S, t)) => (LOOK[t.look] || TR[e]).n;

  // ---- Zu- und Abschläge: Kommandeur, laufende Befehle, Wetter ----
  const inG = (k, g) => {
    const d = UN[k];
    switch (g) {
      case "all":
        return true;
      case "land":
        return d.land;
      case "foot":
        return d.foot;
      case "motor":
        return d.cl == "v" || d.cl == "p";
      case "armor":
        return d.cl == "p";
      case "sea":
        return d.sea;
      case "air":
        return d.fly;
      case "ind":
        return d.ind;
      case "direct":
        return d.armed && !d.ind;
      case "ranged":
        return d.r > 1;
    }
    return false;
  };
  const mod = (S, p, k, s) => {
    let v = 0;
    const co = CO[S.co && S.co[p]];
    if (co) for (const m of co.pas) if (m.s == s && inG(k, m.c)) v += m.v;
    if (S.buf) for (const b of S.buf) if (b.p == p && b.s == s && b.till >= S.rd && inG(k, b.c)) v += b.v;
    const w = wx(S),
      d = UN[k];
    if (w.air && d.fly) v += w.air[s] || 0;
    if (w.sea && d.sea) v += w.sea[s] || 0;
    if (w.land && d.land) v += w.land[s] || 0;
    if (w.ind && d.ind) v += w.ind[s] || 0;
    return v;
  };

  // ---- Zustände ----
  const stunned = (S, u) => (u.st || 0) >= S.rd;
  /** Landeinheit steht im Wasser: kann nicht kämpfen, watet nur ein Feld weit, verliert Lebenspunkte. */
  const swamped = (S, u) => {
    const d = UN[u.k];
    if (!d.land || d.bridge || d.mc == "swim" || d.mc == "hover" || d.mc == "none" || u.in != null)
      return false;
    return eff(S, tile(S, u.c, u.r)) == "~";
  };
  /** Schiff liegt bei Ebbe auf Grund: kann nicht fahren, ist leichter zu treffen. */
  const aground = (S, u) =>
    UN[u.k].sea && u.in == null && lvl(S) < 0 && cells(S, u).some((i) => eff(S, S.G[i]) == "s");

  // ---- Werte einer Einheit ----
  const mv = (S, u) => {
    const d = UN[u.k];
    if (!d.mv || stunned(S, u) || aground(S, u)) return 0;
    if (swamped(S, u)) return 1;
    return Math.max(1, d.mv + mod(S, u.p, u.k, "mv"));
  };
  const rng = (S, u) => {
    const d = UN[u.k];
    return d.r <= 1 ? d.r : Math.max(d.mr, 1, d.r + mod(S, u.p, u.k, "rng"));
  };
  const sight = (S, u) => {
    const d = UN[u.k],
      hill = d.foot && tile(S, u.c, u.r).t == "m" ? 2 : 0;
    return Math.max(1, d.vis + hill + (wx(S).vis || 0) - (night(S) ? 1 : 0) + mod(S, u.p, u.k, "vis"));
  };
  const digMax = (S, u) => {
    const d = UN[u.k];
    if (!d.land || d.bridge || d.mc == "none" || d.mc == "hover") return 0;
    return (d.foot ? DIG.foot : DIG.other) + mod(S, u.p, u.k, "dig");
  };
  const price = (S, p, k) => Math.round((UN[k].c * (1 + mod(S, p, k, "cost"))) / 10) * 10;
  const income = (S, p) => {
    let s = 0;
    for (const t of S.G) if (t.o == p) s += TR[t.t].inc || 0;
    const co = CO[S.co && S.co[p]],
      f = 1 + (co ? co.pas.reduce((a, m) => a + (m.s == "inc" ? m.v : 0), 0) : 0);
    return Math.round((s * f * (S.opt?.inc?.[p] ?? 1)) / 10) * 10;
  };

  // ---- Sicht ----
  const revealed = (S, p) => ((S.rev && S.rev[p]) || 0) >= S.rd;
  const sonar = (S, u, p) =>
    revealed(S, p) ||
    S.U.some(
      (e) => e.p == p && e.in == null && UN[e.k].det && Hex.dist(e, u) <= UN[e.k].det + mod(S, p, e.k, "det"),
    );
  /** Sichtbare Felder für Seite p (Uint8Array) oder null, wenn ohne Nebel gespielt wird. */
  const vision = (S, p) => {
    if (!S.fog || !p) return null;
    const m = mem(S);
    m.vis = m.vis || {};
    if (m.vis[p]) return m.vis[p];
    const V = (m.vis[p] = new Uint8Array(S.W * S.H));
    if (revealed(S, p)) return V.fill(1);
    const see = (c, r, n) => {
      for (const [x, y] of Hex.disk(S.W, S.H, c, r, n)) V[y * S.W + x] = 1;
    };
    for (const u of S.U)
      if (u.p == p && u.in == null) {
        const n = sight(S, u);
        see(u.c, u.r, n);
        if (u.c2 != null) see(u.c2, u.r2, n);
      }
    for (const t of S.G) if (t.o == p) see(t.c, t.r, t.t == "L" ? 6 : t.t == "H" ? 3 : 1);
    return V;
  };
  const sees = (S, p, c, r) => {
    const V = vision(S, p);
    return !V || !!V[r * S.W + c];
  };
  /** Ist u für Seite p verborgen? U-Boote ohne Sonar, dazu Nebel und Deckung. S.open: Seite, die alles sieht, was in S steht
      (nur in gedachten Ständen, siehe Plan.after). */
  const hid = (S, u, p) => {
    if (!p || u.p == p || S.open === p) return false;
    if (UN[u.k].cl == "u" && !sonar(S, u, p)) return true;
    if (!S.fog || revealed(S, p)) return false;
    const V = vision(S, p);
    if (!cells(S, u).some((i) => V[i])) return true;
    // Infanterie in Wald, Stadt und Ruinen sieht man erst aus der Nähe
    if (UN[u.k].foot && "fcR".includes(tile(S, u.c, u.r).t))
      return !S.U.some((e) => e.p == p && e.in == null && Hex.dist(e, u) <= 1);
    return false;
  };
  const foes = (S, p) => S.U.filter((u) => u.p != p && u.in == null && !hid(S, u, p));
  /** Stand, wie ihn Seite p kennt: ohne die Einheiten, die ihr verborgen sind. Für Auskünfte über den Gegner; sonst
      verriete etwa seine Reichweite, dass irgendwo ein Späher sitzt. */
  const known = (S, p) => {
    const m = mem(S);
    m.known = m.known || {};
    if (!m.known[p]) {
      const U = S.U.filter((u) => u.in != null || !hid(S, u, p));
      m.known[p] = U.length == S.U.length ? S : { ...S, U };
    }
    return m.known[p];
  };

  // ---- Bewegung ----
  /** Anzahl sichtbarer, bewaffneter Gegner am Boden neben jedem Feld. */
  const zoc = (S, p) => {
    const m = mem(S);
    m.zoc = m.zoc || {};
    if (m.zoc[p]) return m.zoc[p];
    const Z = (m.zoc[p] = new Uint8Array(S.W * S.H)),
      T = Hex.topo(S.W, S.H);
    for (const e of S.U)
      if (e.p != p && e.in == null && !UN[e.k].fly && UN[e.k].armed && !hid(S, e, p))
        for (const i of cells(S, e)) for (let k = 1; k < T[i].length; k += 2) Z[T[i][k]]++;
    return Z;
  };
  /** Kosten eines Schritts von Feld i nach j in Richtung dir (99 = gesperrt), ohne Einheiten. */
  const step = (S, k, i, j, dir, l = lvl(S)) => {
    const d = UN[k];
    if (d.fly) return 1;
    const t = S.G[j],
      e = effT(t, l);
    if (d.mc == "sub") return e == "d" || (e == "~" && t.t == "~" && l > 0) ? 1 : 99;
    if (d.mc == "sea") return e == "~" || e == "d" || t.t == "P" ? 1 : 99;
    const w = MC[d.mc][e] ?? 99;
    return w < 90 && (d.mc == "wheel" || d.mc == "track") && (S.G[i].rd >> dir) & 1 ? ROAD : w;
  };
  /** Liefert (i, j, dir, e0) => Gesamtkosten nach diesem Schritt (Infinity = geht nicht). */
  const leg = (S, u, lim) => {
    const d = UN[u.k],
      G = grid(S),
      wade = swamped(S, u),
      Z = d.fly || mod(S, u.p, u.k, "slip") > 0 ? null : zoc(S, u.p),
      l = lvl(S);
    return (i, j, dir, e0) => {
      let w = step(S, u.k, i, j, dir, l),
        o = G[j];
      if (o && (o.id === u.id || hid(S, o, u.p))) o = undefined;
      // Wer im Wasser steht, watet ein Feld weit – auch über andere überflutete Felder
      if (wade) w = w < 90 || (effT(S.G[j], l) == "~" && (S.G[j].fl || S.G[j].t == "b")) ? 1 : 99;
      if (w >= 90 && d.land && effT(S.G[j], l) == "~") {
        if (d.bridge && effT(S.G[i], l) != "~" && !o) w = 1;
        else if (o && o.p == u.p && UN[o.k].bridge && !d.bridge) w = 1;
      }
      if (w >= 90) return Infinity;
      let over = 0;
      if (o && o.p != u.p) {
        if (d.fly && !UN[o.k].fly) over = 1;
        else return Infinity;
      }
      let e = e0 + w;
      if (over) e += (lim - e) / 2;
      else if (Z && Z[j]) e = Math.max(e, lim); // Kontrollzone: hier ist Schluss
      if (d.bridge && effT(S.G[j], l) == "~") e = Math.max(e, lim);
      return e;
    };
  };
  /** Alle erreichbaren Felder: { D: Kosten je Index, P: Vorgänger, lim }. */
  const reach = (S, u) => {
    const n = S.W * S.H,
      D = new Float64Array(n).fill(Infinity),
      P = new Int32Array(n).fill(-1),
      T = Hex.topo(S.W, S.H),
      src = cells(S, u);
    let lim = mv(S, u);
    src.forEach((i) => (D[i] = 0));
    if (lim <= 0) return { D, P, lim: 0 };
    if (!UN[u.k].fly && !(mod(S, u.p, u.k, "slip") > 0) && zoc(S, u.p)[src[0]] > 1) lim = Math.min(lim, 1);
    const go = leg(S, u, lim),
      q = Hex.heap();
    src.forEach((i) => q.push(i, 0));
    while (q.size()) {
      const [i, e0] = q.pop();
      if (e0 > D[i]) continue;
      const nb = T[i];
      for (let k = 0; k < nb.length; k += 2) {
        const j = nb[k + 1],
          e = go(i, j, nb[k], e0);
        if (e <= lim && e < D[j]) {
          D[j] = e;
          P[j] = i;
          q.push(j, e);
        }
      }
    }
    return { D, P, lim };
  };
  /** Weg aus dem Ergebnis von reach als [[c, r], …] ohne Startfeld. */
  const way = (S, R, i) => {
    const l = [];
    for (let k = i; R.P[k] >= 0; k = R.P[k]) l.unshift([k % S.W, (k / S.W) | 0]);
    return l;
  };
  /** Darf die Einheit auf dem Feld stehen bleiben (nur Gelände, ohne andere Einheiten)? */
  const stand = (S, u, i) => {
    const d = UN[u.k],
      e = eff(S, S.G[i]);
    if (d.fly || d.sea || d.bridge || d.mc == "swim" || d.mc == "hover") return true;
    // Wer schon im Wasser steht, darf auf anderen überfluteten Feldern bleiben, nie im Dauerwasser
    return e != "~" || (swamped(S, u) && !!(S.G[i].fl || S.G[i].t == "b"));
  };
  /** Felder, die u am Ende des Wegs path belegt: [vorn], bei großen Einheiten [vorn, hinten]. */
  const tail = (S, u, path) => {
    const e = path[path.length - 1],
      o = [e[1] * S.W + e[0]];
    if (UN[u.k].big) {
      let b = path.length > 1 ? path[path.length - 2] : [u.c, u.r];
      if (path.length == 1 && u.c2 != null && !Hex.adj(u.c, u.r, ...e)) b = [u.c2, u.r2];
      o.push(b[1] * S.W + b[0]);
    }
    return o;
  };
  /** Kann u auf den Transporter v? extra = bereits eingeplante Mitfahrer. */
  const boards = (S, u, v, extra = 0) => {
    const c = v && UN[v.k].carry;
    if (!c || v === u || v.p != u.p || v.in != null || u.in != null) return false;
    if (UN[u.k].big || UN[u.k].carry || (c.cl == "i" ? !UN[u.k].foot : !UN[u.k].land)) return false;
    return cargo(S, v).length + extra < c.n;
  };

  // ---- Kampf ----
  /** Kann a auf Abstand ds schießen? a und d dürfen Momentaufnahmen sein. */
  const can = (S, a, d, ds = Hex.dist(a, d)) => {
    if (a.p == d.p || a.in != null || d.in != null || !AT(a.k, d.k)) return false;
    const A = UN[a.k];
    if (ds < A.mr || ds > rng(S, a)) return false;
    if (A.ag && !UN[d.k].fly && ds > 1) return false;
    if (stunned(S, a) || swamped(S, a)) return false;
    return !hid(S, d, a.p);
  };
  /** Weitere eigene Einheiten direkt am Ziel (Umfassung). Wen das Ziel nicht bemerkt (getauchte U-Boote), der zählt nicht;
      so verrät auch die Vorschau eines Gegenschlags niemanden. */
  const flank = (S, a, d) => {
    let n = 0;
    for (const u of S.U)
      if (
        u.p == a.p &&
        u.id !== a.id &&
        u.in == null &&
        UN[u.k].armed &&
        !UN[u.k].fly &&
        Hex.dist(u, d) == 1 &&
        !swamped(S, u) &&
        !hid(S, u, d.p)
      )
        n++;
    return Math.min(HIT.flankMax, n);
  };
  /** Schaden von a an d. Bewusst ohne Zufall: Die Vorschau stimmt immer. */
  const dmg = (S, a, d, o = {}) => {
    const w = AT(a.k, d.k);
    if (!w) return 0;
    const A = UN[a.k],
      V = UN[d.k],
      ds = o.ds ?? Hex.dist(a, d);
    let f = 1 + HIT.star * stars(a) + HIT.flank * flank(S, a, d) + mod(S, a.p, a.k, "atk");
    if (
      A.ind &&
      ds > 1 &&
      S.U.some((u) => u.p == a.p && u.in == null && UN[u.k].spot && Hex.dist(u, d) <= 2)
    )
      f += HIT.spot;
    if (o.amb) f += HIT.ambush;
    if (aground(S, d)) f += HIT.aground;
    let v = V.d + HIT.starD * stars(d) + (d.dig || 0) + mod(S, d.p, d.k, "def");
    if (!V.fly && !(mod(S, a.p, a.k, "pierce") > 0)) v += TR[eff(S, tile(S, d.c, d.r))].d;
    return Math.max(1, Math.round((w * a.hp * f) / mhp(a) - v * 0.5));
  };
  /** Vorschau eines Angriffs: n = Schaden, q = Gegenschlag. */
  const fore = (S, a, d) => {
    const ds = Hex.dist(a, d);
    if (!can(S, a, d, ds)) return null;
    const n = dmg(S, a, d, { ds }),
      q = can(S, d, a, ds) ? dmg(S, d, a, { ds }) : 0;
    return { n, q, kill: n >= d.hp, dead: q >= a.hp, fl: flank(S, a, d), ds };
  };
  const targets = (S, u) => foes(S, u.p).filter((e) => can(S, u, e));

  // ---- Bauen ----
  const yard = (S, t, p) => {
    if (!YARD[t.t] || t.o != p) return [];
    return Object.keys(UN).filter(
      (k) =>
        !UN[k].off &&
        YARD[t.t](UN[k]) &&
        !(S.opt && S.opt.ban && S.opt.ban.includes(k)),
    );
  };
  /** Gesamtstärke einer Seite, für Statistik und Rundenlimit. */
  const power = (S, p) =>
    S.U.reduce((s, u) => s + (u.p == p ? (UN[u.k].c * u.hp) / mhp(u) : 0), 0) +
    S.G.reduce((s, t) => s + (t.o == p ? (TR[t.t].inc || 0) * 4 : 0), 0);
  /** Weltort, um den ein Fenster von ±a × ±b am meisten von Seite p zeigt: Einheiten, dazu das Hauptquartier. Stehen die
      Truppen verstreut, ist das der größte Haufen und nicht die leere Mitte. null, wenn sie nichts auf der Karte hat. */
  function heart(S, p, a, b) {
    const P = S.U.filter((u) => u.p == p && u.in == null).map((u) => [...Hex.pos(u.c, u.r), 1]),
      h = S.G.find((t) => t.t == "H" && t.o == p);
    if (h) P.push([...Hex.pos(h.c, h.r), 2]);
    let best = null,
      top = -1;
    // Die Mitte zweier Einheiten: Darunter ist immer ein Fenster, das so viele fasst wie überhaupt möglich
    for (const [i, q] of P.entries())
      for (const r of P.slice(i)) {
        const x = (q[0] + r[0]) / 2,
          z = (q[1] + r[1]) / 2;
        let n = 0;
        for (const [u, v, w] of P) {
          const k = Math.max(Math.abs(u - x) / a, Math.abs(v - z) / b);
          if (k < 1) n += w * (1 - 0.3 * k * k); // lieber mittig als am Rand
        }
        if (n > top) (top = n), (best = [x, z]);
      }
    return best;
  }

  /** Lebenspunkte, die u am Ende der Runde dort zurückbekommt, wo sie steht. still: Sie hat weder gezogen noch gefeuert. */
  function mend(S, u, still) {
    const v = UN[u.k],
      t = tile(S, u.c, u.r),
      mine = (z) => !z.o || z.o == u.p,
      by = (f) => S.U.some((e) => e !== u && e.p == u.p && e.in == null && f(UN[e.k]) && Hex.dist(e, u) == 1);
    if (u.hp >= mhp(u) || swamped(S, u)) return 0;
    let b = 0;
    if (still && t.o == u.p) b = "HA".includes(t.t) ? 2 : "cFL".includes(t.t) ? 1 : 0;
    if (
      (v.land && by((d) => d.fix)) ||
      (v.fly && (by((d) => d === UN.V) || (t.t == "O" && mine(t)) || (t.t == "A" && t.o == u.p))) ||
      (v.sea &&
        ((t.t == "P" && t.o == u.p) || S.G.some((z) => z.t == "O" && mine(z) && Hex.dist(u, z) == 1)))
    )
      b = 2;
    return Math.min(b, mhp(u) - u.hp);
  }
  return {
    mem,
    touch,
    ix,
    tile,
    byId,
    cells,
    grid,
    at,
    mhp,
    stars,
    cargo,
    tideAt,
    lvl,
    tideNext,
    dayRound,
    night,
    wx,
    eff,
    effT,
    called,
    inG,
    mod,
    stunned,
    swamped,
    aground,
    mv,
    rng,
    sight,
    digMax,
    price,
    income,
    revealed,
    sonar,
    vision,
    sees,
    hid,
    foes,
    known,
    zoc,
    step,
    leg,
    reach,
    way,
    stand,
    tail,
    boards,
    can,
    flank,
    dmg,
    fore,
    targets,
    yard,
    power,
    heart,
    mend,
  };
})();
