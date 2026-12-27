// Spielablauf ohne Darstellung: Sim.step(S, Befehle) rechnet eine Runde aus und liefert eine Liste von
// Ereignissen, die play.js abspielt. Gleicher Stand + gleiche Befehle = gleiches Ergebnis (Online-Modus).
//
// Spielstand S (reines JSON):
//   v: Stand der Regeln, siehe RULES, seed, rng, n, biome, W, H, rd: Runde, mp: wer zieht (der andere greift an),
//   over: Sieger (3 = unentschieden), why, last: Runde der Entscheidung (rd zählt am Rundenende schon weiter)
//   G: Felder { c, r, t, o, fl, rd, q: Ruine durchsucht, look: besonderer Bau, siehe LOOK }
//   U: Einheiten { id, k, p, c, r, c2, r2, hp, mhp, x: Erfahrung, dig: Schanzstufe, f: Blickrichtung 0-5,
//                  in: Transporter-id, st: betäubt bis Runde, nm: Name, hero: Missionsheld,
//                  ai: Verhalten der KI "hold" | "guard" | "rush" }   (p = 0: neutral und feindselig)
//   fund, cp, co, vp, rev, siege: je [_, Spieler 1, Spieler 2]
//   tide { on, intro, loop, f: erzwungen }, wx { on, k, till, next }, fog, dawn, buf, box, opt, stat, hist, mis
//
// Befehle: { t: "a", u, e } Angriff · { t: "m", u, path, on } Bewegung (on: einsteigen)
//   { t: "u", u, id, c, r } ausladen · { t: "b", k, c, r } bauen · { t: "p", i, c, r } Kommandeursbefehl
//   { t: "x", i } Antwort auf eine Frage der Mission (S.mis.ask)
//
// Missionen: Sim.hook(S, wann, X) wird in jeder Runde aufgerufen, wann = create · begin · moved · end ·
//   verdict · round. X bietet spawn, hurt, pay, tide, weather, terrain, own, turn, gone, say, mis, win.
const Sim = (() => {
  const { tile, at, byId, cells, grid, touch, mhp, cargo, can, dmg } = Rules;
  const clone = (S) => JSON.parse(JSON.stringify(S));
  const r2 = (x) => Math.round(x * 100) / 100,
    // Stand der Regeln. Jede Partie behält den, unter dem sie begann: Fernpartien und Wiederholungen rechnen jede Runde nach.
    //   3  Alle Angriffe gelten zugleich, auch wer auf ein schon gefallenes Ziel schießt, bekommt Gegenfeuer
    //   4  Geschossen wird der Reihe nach, wessen Ziel schon gefallen ist, der hält das Feuer
    RULES = 4;

  // ---------- Neues Spiel ----------
  function create(M, o = {}) {
    const S = {
      v: o.v || RULES,
      seed: (o.seed ?? M.seed ?? 1) >>> 0,
      rng: Hex.hash("spiel", o.seed ?? M.seed ?? 1),
      n: M.n,
      biome: M.biome || "temperate",
      W: M.w,
      H: M.h,
      G: M.T.map((t) => ({ c: t.c, r: t.r, t: t.t, o: t.o || 0, fl: t.fl || 0, rd: t.rd || 0, ...(t.look && { look: t.look }) })),
      U: [],
      nid: 1,
      rd: 1,
      mp: 1,
      fund: [0, ...(o.fund || [START.fund, START.fund])],
      cp: [0, ...(o.cp || [0, 0])],
      co: [0, ...(o.co || [null, null])],
      vp: [0, 0, 0],
      rev: [0, 0, 0],
      siege: [0, 0, 0],
      fog: o.fog ? 1 : 0,
      dawn: o.dawn || 0,
      tide: { on: o.tide === 0 ? 0 : 1, intro: o.tides?.intro || TIDES.intro, loop: o.tides?.loop || TIDES.loop, f: null },
      wx: { on: o.wx === 0 ? 0 : 1, k: o.wx0 || "clear", till: 4, next: "clear" },
      buf: [],
      box: [],
      opt: {
        mode: o.mode || "conquest", // conquest · domination (Radarstationen halten)
        goal: o.goal || 60,
        drops: o.drops === 0 ? 0 : 1,
        wild: o.wild ? 1 : 0,
        limit: o.limit || 0,
        inc: o.inc ? [1, ...o.inc] : null,
        ban: o.ban || "",
      },
      stat: [0, stat(), stat()],
      hist: [],
      mis: o.mis || null,
      over: 0,
      why: "",
    };
    for (const u of M.U || []) S.U.push(unit(S, u));
    // Verladene Einheiten einer Karte stehen als load: ["T", …] beim Transporter
    for (const u of [...S.U])
      if (u.load) {
        u.load.forEach((k) => S.U.push(unit(S, { k, p: u.p, c: -1, r: -1, in: u.id })));
        delete u.load;
      }
    if (S.wx.on) S.wx.next = Hex.weigh(S, BIOME[S.biome].wx);
    if (S.opt.wild && S.G.filter((t) => t.t == "d").length >= 14) S.opt.lev = 9 + 2 * Math.floor(Hex.rnd(S) * 4);
    S.fund[1] += o.first || 0;
    S.hist.push([Math.round(Rules.power(S, 1)), Math.round(Rules.power(S, 2))]);
    if (S.mis && Sim.hook) {
      const X = { S, ev: [], add: (e) => (X.ev.push(e), e), acted: new Set(), moved: new Set(), ord: { 1: [], 2: [] }, ...tools(() => X) };
      Sim.hook(S, "create", X);
    }
    return S;
  }
  /** Regeln aus fremder Hand (Einladung, Adresszeile): nur Bekanntes in gültiger Form, alles andere fällt weg. */
  function tame(o) {
    const R = {},
      int = (a, b) => (x) => Number.isInteger(x) && x >= a && x <= b,
      num = (a, b) => (x) => Number.isFinite(x) && x >= a && x <= b,
      two = (f) => (x) => Array.isArray(x) && x.length == 2 && x.every((v) => f(v)),
      waves = (l) => Array.isArray(l) && l.length < 65 && l.every((w) => Array.isArray(w) && w.length == 2 && int(-1, 1)(w[0]) && int(1, 99)(w[1])),
      bit = (x) => x === 0 || x === 1,
      own = (T) => (x) => typeof x == "string" && Object.hasOwn(T, x),
      F = {
        v: int(3, RULES),
        seed: int(0, 2 ** 32 - 1),
        mode: (x) => x === "conquest" || x === "domination",
        goal: int(1, 9999),
        limit: int(0, 999),
        dawn: int(0, DAY - 1),
        fog: bit,
        tide: bit,
        wx: bit,
        drops: bit,
        wild: bit,
        wx0: own(WX),
        ban: (x) => typeof x == "string" && [...x].every(own(UN)),
        fund: two(int(0, 99999)),
        first: int(0, 9999),
        inc: two(num(0, 10)),
        cp: two(num(0, CPMAX)),
        co: two((x) => x === null || own(CO)(x)),
        tides: (x) => !!x && waves(x.intro) && waves(x.loop) && x.loop.length > 0,
      };
    for (const k in F) if (o && F[k](o[k])) R[k] = k == "tides" ? { intro: o[k].intro, loop: o[k].loop } : o[k];
    return JSON.parse(JSON.stringify(R));
  }
  const stat = () => ({ deal: 0, loss: 0, kills: 0, lost: 0, built: 0, caps: 0, pw: 0, spent: 0 });
  const unit = (S, u) => {
    const v = { x: 0, dig: 0, f: u.p == 2 ? 3 : 0, ...u, id: S.nid++ };
    v.hp = u.hp ?? u.mhp ?? UN[u.k].hp;
    return v;
  };

  // ---------- Befehle prüfen ----------
  /** Stand, wie ihn Seite p beim Planen sieht: Ihr eigener Kommandeursbefehl hat schon gewirkt. Was p erst durch ihn sähe
      (Aufklärung, die Augen eines Überläufers), bleibt außen vor, sonst wäre es durch Planen und Zurücknehmen umsonst zu
      haben. S bleibt unverändert, die Einheiten sind Kopien. */
  function preview(S, p, orders) {
    const q = orders.find((q) => q.t == "p");
    if (!q || !CO[S.co[p]]) return S;
    const V = {
        ...S,
        U: Rules.known(S, p).U.filter((u) => u.in == null || u.p == p).map((u) => ({ ...u })), // fremde Fracht sieht p nicht
        fund: [...S.fund],
        cp: [...S.cp],
        rev: [...S.rev],
        buf: [...S.buf],
        tide: { ...S.tide },
        stat: S.stat.map((x) => x && { ...x }),
      },
      X = { S: V, rd: S.rd, add: (e) => e, acted: new Set(), moved: new Set(), ord: { [p]: orders } };
    power(X, p, q);
    bury(X);
    V.rev = S.rev;
    V.fund = [...S.fund]; // Beute gibt es erst nach der Runde
    touch(V);
    return V;
  }
  function powerOk(S, p, i, c, r) {
    const co = CO[S.co[p]],
      w = co && co.pw[i];
    if (!w || S.cp[p] < w.c) return false;
    if (w.role != "*" && (w.role == "M") != (S.mp == p)) return false;
    if (!w.aim) return true;
    if (!tile(S, c, r)) return false;
    if (w.fx.some((f) => f.t == "defect")) return defectable(S, p, at(S, c, r));
    return true;
  }
  const defectable = (S, p, u) =>
    !!u && u.p == 3 - p && !UN[u.k].big && ![u, ...cargo(S, u)].some((x) => x.hero) && u.hp * 2 <= mhp(u) && !Rules.hid(S, u, p);
  /** Wirft unerlaubte Befehle heraus. Schützt vor Fehlern der KI und vor veralteten Online-Befehlen. */
  function check(S, p, orders) {
    const out = [],
      used = new Set(),
      sites = new Set();
    let fund = S.fund[p];
    if (S.over || !Array.isArray(orders)) return out;
    const pw = orders.find((q) => q && q.t == "p" && powerOk(S, p, q.i, q.c, q.r));
    if (pw) out.push({ t: "p", i: pw.i, c: pw.c, r: pw.r });
    const V = preview(S, p, out),
      // Wer erst durch den eigenen Kommandeursbefehl dazukommt, nimmt in dieser Runde noch keine Befehle an
      own = (id) => {
        const u = byId(V, id),
          o = byId(S, id);
        return u && u.p == p && o && o.p == p ? u : null;
      };
    for (const q of orders) {
      if (!q) continue;
      if (q.t == "x") {
        if (S.mis && S.mis.ask && S.mis.ask.p == p && S.mis.ask.opts[q.i] && !used.has("x")) out.push({ t: "x", i: q.i });
        used.add("x");
      } else if (S.mp != p) {
        if (q.t != "a" || used.has(q.u)) continue;
        const u = own(q.u),
          e = byId(V, q.e);
        if (u && e && can(V, u, e)) {
          used.add(q.u);
          out.push({ t: "a", u: q.u, e: q.e });
        }
      } else if (q.t == "m") {
        const u = own(q.u);
        if (!u || used.has(q.u) || u.in != null || !Array.isArray(q.path) || !q.path.length) continue;
        const on = q.on != null ? own(q.on) : null;
        if (q.on != null && !Rules.boards(V, u, on, out.filter((z) => z.on === q.on).length)) continue;
        if (!walkOk(V, u, q.path, on)) continue;
        used.add(q.u);
        out.push({ t: "m", u: q.u, path: q.path.map(([c, r]) => [c, r]), ...(on ? { on: q.on } : {}) });
      } else if (q.t == "u") {
        const v = own(q.u),
          u = own(q.id);
        if (!v || !u || !tile(S, q.c, q.r) || used.has("u" + q.id)) continue;
        if (u.in !== v.id && !out.some((z) => z.t == "m" && z.u === u.id && z.on === v.id)) continue;
        used.add("u" + q.id);
        out.push({ t: "u", u: q.u, id: q.id, c: q.c, r: q.r });
      } else if (q.t == "b") {
        const t = tile(S, q.c, q.r),
          s = q.c + "," + q.r;
        if (!t || sites.has(s) || !UN[q.k] || !Rules.yard(S, t, p).includes(q.k)) continue;
        const n = Rules.price(S, p, q.k);
        if (n > fund) continue;
        fund -= n;
        sites.add(s);
        out.push({ t: "b", k: q.k, c: q.c, r: q.r });
      }
    }
    return out;
  }
  /** Ist der Weg innerhalb der Bewegung erlaubt? Rechnet genau wie Rules.reach. */
  function walkOk(S, u, path, on) {
    const R = Rules.reach(S, u),
      n = path.length - (on ? 1 : 0),
      leg = Rules.leg(S, u, R.lim);
    let i = -1,
      e = 0;
    for (let k = 0; k < n; k++) {
      const [c, r] = path[k];
      if (!tile(S, c, r)) return false;
      const j = r * S.W + c,
        // Große Einheiten fahren mit Bug oder Heck los, je nachdem, was näher ist
        from = (k ? [i] : cells(S, u)).filter((a) => Hex.adj(a % S.W, (a / S.W) | 0, c, r));
      e = Math.min(...from.map((f) => leg(f, j, Hex.dir(f % S.W, (f / S.W) | 0, c, r), e)));
      if (!(e <= R.lim)) return false;
      i = j;
    }
    if (on) {
      const [c, r] = path[path.length - 1];
      if (!cells(S, on).includes(r * S.W + c)) return false;
      const from = n ? [i] : cells(S, u);
      return R.lim > 0 && (n == 0 || e < R.lim) && from.some((a) => Hex.adj(a % S.W, (a / S.W) | 0, c, r));
    }
    return Rules.tail(S, u, path).every((j) => Rules.stand(S, u, j));
  }

  // ---------- Werkzeuge für Missionen ----------
  /** Jede Änderung läuft über ein Ereignis, damit Anzeige und Stand gleich bleiben. */
  const tools = (get) => ({
    spawn: (u, why) => spawn(get(), u, why),
    hurt: (u, n, why) => hurt(get(), u, n, why),
    pay: (p, n, why) => pay(get(), p, n, why),
    win: (p, why) => win(get(), p, why),
    /** Erzwungener Pegel v für n Runden ab der laufenden. */
    tide(v, n) {
      const { S, add } = get();
      S.tide.f = { v, from: S.rd, till: S.rd + n - 1 };
      touch(S);
      add({ e: "tide", v, f: { ...S.tide.f }, by: 0 });
    },
    weather(k, n, next = "clear") {
      const { S, add } = get();
      S.wx = { on: S.wx.on, k, till: S.rd + n - 1, next };
      touch(S);
      add({ e: "wx", ...S.wx });
    },
    /** Ändert ein Feld, z. B. terrain(4, 5, { t: "~", fl: 1 }). */
    terrain(c, r, t) {
      const { S, add } = get();
      Object.assign(tile(S, c, r), t);
      touch(S);
      add({ e: "terrain", c, r, t: { ...t } });
    },
    own(c, r, p) {
      const { S, add } = get();
      tile(S, c, r).o = p;
      touch(S);
      add({ e: "own", c, r, p });
    },
    /** Einheit wechselt die Seite. */
    turn(u, p) {
      const X = get();
      for (const x of [u, ...cargo(X.S, u)]) x.p = p;
      u.dig = 0;
      touch(X.S);
      X.add({ e: "defect", id: u.id, p, load: cargo(X.S, u).map((x) => x.id) });
    },
    /** Einheit verlässt die Karte, ohne zu fallen (Evakuierung). */
    gone(u, why) {
      const X = get(),
        load = cargo(X.S, u).map((x) => x.id);
      X.S.U = X.S.U.filter((x) => x.id !== u.id && x.in !== u.id);
      touch(X.S);
      X.add({ e: "gone", id: u.id, k: u.k, p: u.p, c: u.c, r: u.r, load, why });
    },
    /** Dialogzeile. who = Kürzel aus CO oder CAST, mood = neutral · smile · grim · angry · shock. */
    say: (who, t, mood = "neutral") => get().add({ e: "say", who, t, mood }),
    /** Kamerafahrt auf ein Feld. */
    look: (c, r) => get().add({ e: "look", c, r }),
    /** Meldet Änderungen an S.mis (Ziele, Zonen, Frage, Uhr) an die Anzeige. */
    mis() {
      const X = get();
      X.add({ e: "mis", v: clone(X.S.mis) });
    },
  });

  // ---------- Eine Runde ----------
  function step(S, ords) {
    const ev = [],
      mp = S.mp,
      ap = 3 - mp,
      X = {
        S,
        ev,
        rd: S.rd, // diese Runde
        add: (e) => (ev.push(e), e),
        acted: new Set(),
        moved: new Set(),
        ord: { 1: [], 2: [] },
        ...tools(() => X),
      };
    if (S.over) return ev;
    const OM = (X.ord[mp] = check(S, mp, (ords && ords[mp]) || [])),
      OA = (X.ord[ap] = check(S, ap, (ords && ords[ap]) || []));
    if (S.mis && Sim.hook) Sim.hook(S, "begin", X);

    // 1. Kommandeursbefehle, zuerst die ziehende Seite
    for (const [p, l] of [
      [mp, OM],
      [ap, OA],
    ])
      for (const q of l)
        if (q.t == "p") {
          power(X, p, q);
          bury(X); // sonst holte das Lazarett der einen Seite zurück, wen die Welle der anderen erwischt hat
        }
    if (verdict(X)) return ev;
    // Wer eben übergelaufen ist, führt keinen alten Befehl mehr aus und ist für die neuen Kameraden kein Ziel
    for (const p of [1, 2]) X.ord[p] = X.ord[p].filter((q) => !(byId(S, q.u)?.p == 3 - p || (q.t == "a" && byId(S, q.e)?.p == p)));

    // 2. Angriffe, der Reihe nach. Alle Werte stammen vom Beginn der Phase
    const L = X.ord[ap].filter((q) => q.t == "a");
    if (L.length) {
      X.add({ e: "phase", k: "attack", p: ap });
      const snap = new Map(S.U.map((u) => [u.id, { ...u }]));
      const plan = L.map((q) => {
        const a = snap.get(q.u),
          d = snap.get(q.e);
        if (!a || !d) return null;
        const ds = Hex.dist(a, d);
        if (!raw(S, a, d, ds)) return { q, fizzle: Rules.stunned(S, a) ? "stun" : "range" };
        return {
          a,
          d,
          ds,
          n: dmg(S, a, d, { ds }),
          q: can(S, d, a, ds) ? dmg(S, d, a, { ds }) : 0,
          fl: Rules.flank(S, a, d),
        };
      });
      const due = plan.filter(Boolean);
      for (let f; (f = due.shift()); ) {
        if (f.fizzle) {
          X.add({ e: "fizzle", id: f.q.u, why: f.fizzle });
          continue;
        }
        fight(X, f);
        if (S.v < 4 || byId(S, f.d.id).hp > 0) continue;
        // Das Ziel ist gefallen: Wer noch darauf schießen sollte, hält das Feuer
        for (const g of due.filter((g) => g.d && g.d.id === f.d.id)) {
          due.splice(due.indexOf(g), 1);
          X.add({ e: "fizzle", id: g.a.id, why: "down" });
        }
      }
      bury(X);
      if (verdict(X)) return ev;
    }

    // 3. Bewegung, Ein- und Ausladen, Eroberungen
    const mv = X.ord[mp].filter((q) => q.t == "m" || q.t == "u");
    if (mv.length) X.add({ e: "phase", k: "move", p: mp });
    moves(X, mv);
    bury(X);
    capture(X, mp);
    if (S.mis && Sim.hook) Sim.hook(S, "moved", X);
    bury(X); // Minen in Ruinen und Kisten: begraben, bevor am Rundenende geheilt wird
    if (verdict(X)) return ev;

    // 4. Bauen
    for (const q of X.ord[mp]) if (q.t == "b") build(X, mp, q);

    // 5. Rundenende
    upkeep(X, mp);
    bury(X);
    if (S.rd % 2 == 0) wild(X);
    bury(X);
    if (S.mis && Sim.hook) Sim.hook(S, "end", X);
    bury(X);
    relieve(X);
    if (verdict(X)) return ev;
    turn(X);
    if (S.mis && Sim.hook) Sim.hook(S, "round", X);
    bury(X);
    verdict(X);
    return ev;
  }
  /** Wie Rules.can, aber ohne Sichtprüfung: Der Befehl wurde bei Sicht gegeben. */
  function raw(S, a, d, ds) {
    const A = UN[a.k];
    return (
      AT(a.k, d.k) > 0 &&
      a.in == null &&
      d.in == null &&
      ds >= A.mr &&
      ds <= Rules.rng(S, a) &&
      !(A.ag && !UN[d.k].fly && ds > 1) &&
      !Rules.stunned(S, a) &&
      !Rules.swamped(S, a)
    );
  }

  // ---------- Bausteine ----------
  const snapOf = (u) => ({
    id: u.id,
    k: u.k,
    p: u.p,
    c: u.c,
    r: u.r,
    c2: u.c2,
    r2: u.r2,
    hp: u.hp,
    mhp: mhp(u),
    x: u.x || 0,
    dig: u.dig || 0,
    nm: u.nm,
  });
  function pay(X, p, n, why) {
    const { S } = X;
    n = Math.max(-S.fund[p], Math.round(n));
    if (!n) return;
    S.fund[p] += n;
    X.add({ e: "fund", p, n, v: S.fund[p], why });
  }
  function charge(X, p, n) {
    if (!p) return;
    const { S } = X;
    if (!S.co[p]) return;
    S.cp[p] = r2(Math.min(CPMAX, S.cp[p] + n));
  }
  /** Schaden ohne Gegner: Flut, Luftschlag, Mine. */
  function hurt(X, u, n, why) {
    const { S } = X;
    n = Math.min(n, u.hp);
    if (n <= 0) return;
    u.hp -= n;
    if (u.p) S.stat[u.p].loss += n;
    X.add({ e: "hit", id: u.id, n, hp: u.hp, why, c: u.c, r: u.r });
  }
  /** Entfernt Gefallene samt Ladung. */
  function bury(X) {
    const { S } = X;
    const dead = S.U.filter((u) => u.hp <= 0 && u.in == null);
    if (!dead.length) return;
    for (const u of dead) {
      const l = cargo(S, u);
      X.add({ e: "die", id: u.id, k: u.k, p: u.p, c: u.c, r: u.r, load: l.map((x) => x.id) });
      for (const x of [u, ...l]) if (x.p) S.stat[x.p].lost++;
      if (u.k == "k" && u.by) pay(X, u.by, 400, "bounty");
      l.forEach((x) => (x.hp = 0));
    }
    S.U = S.U.filter((u) => u.hp > 0);
    touch(S);
  }
  const gain = (u, h, n) => {
    u.x = Math.min(25, (u.x || 0) + (n >= h ? h + 1 : n));
  };
  function fight(X, f) {
    const { S } = X,
      a = byId(S, f.a.id),
      d = byId(S, f.d.id);
    if (!a || !d) return;
    const h0 = d.hp,
      a0 = a.hp;
    d.hp = Math.max(0, d.hp - f.n);
    a.hp = Math.max(0, a.hp - f.q);
    // Erfahrung: Schaden zählt, ein Abschuss bringt einen Punkt extra
    if (h0 > 0) gain(a, h0, Math.min(f.n, h0));
    if (f.q && d.hp > 0) gain(d, a0, Math.min(f.q, a0));
    // Ab drei Sternen hat eine Einheit einen Namen
    const fame = [a, d].filter((u) => u.p && u.hp > 0 && !u.nm && Rules.stars(u) >= 3);
    const dn = h0 - d.hp,
      an = a0 - a.hp;
    X.acted.add(a.id);
    if (a.p) {
      S.stat[a.p].deal += dn;
      S.stat[a.p].loss += an;
      if (h0 > 0 && !d.hp) S.stat[a.p].kills++;
      charge(X, a.p, dn * CPGAIN.deal + an * CPGAIN.take);
    }
    if (d.p) {
      S.stat[d.p].deal += an;
      S.stat[d.p].loss += dn;
      if (a0 > 0 && !a.hp) S.stat[d.p].kills++;
      charge(X, d.p, an * CPGAIN.deal + dn * CPGAIN.take);
    }
    if (!d.hp) d.by = a.p;
    if (!a.hp) a.by = d.p;
    const g = Hex.path(S.W, S.H, a.r * S.W + a.c, d.r * S.W + d.c, () => 1);
    if (g && g.length > 1) a.f = Hex.dir(a.c, a.r, g[1] % S.W, (g[1] / S.W) | 0);
    X.add({
      e: "fight",
      a: a.id,
      d: d.id,
      A: { ...snapOf(f.a) },
      D: { ...snapOf(f.d), hp: h0 },
      n: f.n,
      q: f.q,
      ha: a.hp,
      hd: d.hp,
      xa: a.x,
      xd: d.x,
      f: a.f,
      ds: f.ds,
      fl: f.fl || 0,
      amb: f.amb ? 1 : 0,
      cp: [...S.cp],
    });
    for (const u of fame) {
      const free = CALL.filter((n) => !S.U.some((x) => x.nm == n));
      if (!free.length) break;
      u.nm = Hex.pick(S, free);
      X.add({ e: "name", id: u.id, nm: u.nm });
    }
  }
  /** Stellt eine neue Einheit auf; u.c/u.r ist das Wunschfeld, sonst das nächste freie. */
  function spawn(X, u, why = "spawn") {
    const { S } = X,
      ok = (i) => {
        const t = S.G[i];
        if (grid(S)[i]) return false;
        if (u.k == "u") return !WETS.includes(t.t);
        return Rules.step(S, u.k, i, i, 0) < 90 && Rules.stand(S, { ...u, hp: 1 }, i);
      };
    const i0 = u.r * S.W + u.c;
    let i = ok(i0) && !(u.k == "Q" && S.G[i0].t == "P") ? i0 : -1;
    if (i < 0)
      i =
        S.G.map((t, j) => [Hex.d0(t.c, t.r, u.c, u.r), j])
          .sort((a, b) => a[0] - b[0] || a[1] - b[1])
          .find(([, j]) => ok(j))?.[1] ?? -1;
    if (i < 0) return null;
    const v = unit(S, { ...u, c: i % S.W, r: (i / S.W) | 0 });
    delete v.c2;
    delete v.r2;
    if (UN[u.k].big) {
      // Das Heck lässt Werften frei, auf denen in dieser Runde noch gebaut wird
      const busy = (x, y) => [1, 2].some((p) => (X.ord[p] || []).some((q) => q.t == "b" && q.c == x && q.r == y)),
        l = Hex.nb(S.W, S.H, v.c, v.r).filter(([x, y]) => S.G[y * S.W + x].t != "P" && ok(y * S.W + x)),
        n = l.find(([x, y]) => !busy(x, y)) || l[0];
      if (n) [v.c2, v.r2] = n;
    }
    S.U.push(v);
    touch(S);
    X.add({ e: "spawn", u: { ...v }, why });
    return v;
  }
  function build(X, p, q) {
    const { S } = X,
      t = tile(S, q.c, q.r),
      n = Rules.price(S, p, q.k);
    if (t.o != p || at(S, q.c, q.r) || S.fund[p] < n)
      return void X.add({ e: "fizzle", c: q.c, r: q.r, p, k: q.k, why: t.o != p ? "lost" : at(S, q.c, q.r) ? "yard" : "fund" });
    pay(X, p, -n, "build");
    const u = spawn(X, { k: q.k, p, c: q.c, r: q.r }, "build");
    if (!u) return pay(X, p, n, "refund");
    X.acted.add(u.id);
    X.moved.add(u.id);
    S.stat[p].built++;
    S.stat[p].spent += n;
  }

  // ---------- Kommandeursbefehle ----------
  function power(X, p, q) {
    const { S } = X,
      w = CO[S.co[p]].pw[q.i],
      foe = 3 - p,
      own = () => S.U.filter((u) => u.p == p && u.in == null),
      near = (n) => S.U.filter((u) => u.in == null && Hex.dist(u, { c: q.c, r: q.r }) <= n);
    if (S.cp[p] < w.c) return;
    S.cp[p] = r2(S.cp[p] - w.c);
    S.stat[p].pw++;
    X.add({ e: "power", p, co: S.co[p], i: q.i, c: q.c, r: q.r, cp: [...S.cp] });
    for (const f of w.fx) {
      if (f.t == "buff") {
        const b = { p: f.foe ? foe : p, c: f.c, s: f.s, v: f.v, till: S.rd + f.n - 1 };
        S.buf.push(b);
        X.add({ e: "buff", b: { ...b } });
      }
      if (f.t == "tide" && S.tide.on) {
        S.tide.f = { v: f.v, from: S.rd, till: S.rd + f.n - 1 };
        X.add({ e: "tide", v: f.v, f: { ...S.tide.f }, by: p });
      }
      touch(S);
      if (f.t == "wave") for (const u of S.U) if (u.p == foe && Rules.swamped(S, u)) hurt(X, u, f.n, "wave");
      if (f.t == "heal")
        for (const u of own())
          if (Rules.inG(u.k, f.c) && u.hp < mhp(u)) {
            const n = Math.min(f.n, mhp(u) - u.hp);
            u.hp += n;
            X.add({ e: "heal", id: u.id, n, hp: u.hp });
          }
      if (f.t == "strike")
        for (const u of near(f.r)) {
          if (u.p == p) continue;
          const n = Hex.dist(u, { c: q.c, r: q.r }) ? f.m : f.n;
          if (n >= u.hp) {
            S.stat[p].kills++;
            u.by = p;
          }
          S.stat[p].deal += Math.min(n, u.hp);
          hurt(X, u, n, "strike");
        }
      if (f.t == "rise") {
        let n = 0;
        // Städte, in die diese Runde eigene Truppen ziehen, bleiben frei
        const due = (t) =>
          (X.ord[p] || []).some((q) => (q.t == "m" && q.on == null && q.path[q.path.length - 1].join() == t.c + "," + t.r) || (q.t == "u" && q.c == t.c && q.r == t.r));
        for (const t of S.G)
          if (n < f.n && t.t == "c" && t.o == p && !at(S, t.c, t.r) && !due(t) && spawn(X, { k: f.k, p, c: t.c, r: t.r }, "rise")) n++;
      }
      if (f.t == "reveal") {
        S.rev[p] = S.rd + f.n - 1;
        X.add({ e: "reveal", p, till: S.rev[p] });
      }
      if (f.t == "steal") {
        const n = Math.min(f.n, S.fund[foe]);
        pay(X, foe, -n, "stolen");
        pay(X, p, n, "stolen");
      }
      if (f.t == "stun")
        for (const u of near(f.r))
          if (u.p != p) {
            u.st = S.rd + f.n - 1;
            X.add({ e: "stun", id: u.id, till: u.st });
          }
      if (f.t == "defect") {
        const u = at(S, q.c, q.r);
        if (defectable(S, p, u)) {
          u.p = p;
          u.dig = 0;
          for (const x of cargo(S, u)) x.p = p;
          X.moved.add(u.id);
          X.add({ e: "defect", id: u.id, p, load: cargo(S, u).map((x) => x.id) });
        }
      }
      touch(S);
    }
  }

  // ---------- Bewegung ----------
  /** Kommt die Einheit körperlich von Feld i nach j? (ohne Reichweite und Kontrollzonen) */
  function passable(S, u, i, j, dir) {
    const d = UN[u.k];
    if (Rules.step(S, u.k, i, j, dir) < 90) return true;
    const e = Rules.eff(S, S.G[j]);
    if (e != "~" || !d.land) return false;
    if (d.bridge) return Rules.eff(S, S.G[i]) != "~";
    const o = grid(S)[j];
    if (o && o.p == u.p && UN[o.k].bridge) return true;
    return Rules.swamped(S, u) && !!(S.G[j].fl || S.G[j].t == "b");
  }
  function moves(X, l) {
    const { S } = X,
      M = [];
    const go = (u, path) => {
      // Weg bis zum ersten Hindernis: verborgener Gegner oder gesperrtes Gelände
      let from = cells(S, u),
        hit = null,
        n = 0;
      for (const [c, r] of path) {
        const j = r * S.W + c;
        if (!from.some((i) => Hex.adj(i % S.W, (i / S.W) | 0, c, r) && passable(S, u, i, j, Hex.dir(i % S.W, (i / S.W) | 0, c, r)))) break;
        const b = grid(S)[j];
        if (b && b.p != u.p && (!UN[u.k].fly || UN[b.k].fly || n == path.length - 1)) {
          hit = b;
          break;
        }
        n++;
        from = [j];
      }
      return { n, hit };
    };
    // Alle Wege gelten für den Beginn der Phase: Auch über eine Brücke, die selbst gerade verladen wird, kommt man noch
    const J = [];
    for (const q of l) {
      if (q.t != "m") continue;
      const u = byId(S, q.u);
      if (!u || u.hp <= 0) continue;
      if (Rules.stunned(S, u)) {
        X.add({ e: "fizzle", id: u.id, why: "stun" });
        continue;
      }
      if (Rules.aground(S, u)) {
        X.add({ e: "fizzle", id: u.id, why: "aground" });
        continue;
      }
      const path = q.on != null ? q.path.slice(0, -1) : q.path;
      J.push({ q, u, path, ...go(u, path) });
    }
    // Einsteigen zuerst: Der Transporter kann danach noch fahren
    for (const m of J) {
      const { q, u } = m;
      if (q.on != null) {
        const v = byId(S, q.on);
        if (v && v.hp > 0 && m.n == m.path.length && Rules.boards(S, u, v)) {
          X.add({ e: "move", id: u.id, path: q.path, on: v.id });
          u.in = v.id;
          u.c = u.r = -1;
          u.dig = 0;
          delete u.c2;
          delete u.r2;
          X.acted.add(u.id);
          X.moved.add(u.id);
          touch(S);
        } else M.push(m);
      } else M.push(m);
    }
    settle(S, M);
    // Alle ziehen gleichzeitig
    for (const m of M) {
      const { u } = m;
      if (!m.n) {
        if (m.hit) contact(X, m);
        else if (m.path.length) X.add({ e: "fizzle", id: u.id, why: "way" });
        continue;
      }
      let p = m.path.slice(0, m.n);
      if (u.c2 != null && !Hex.adj(u.c, u.r, ...p[0])) [u.c, u.r, u.c2, u.r2] = [u.c2, u.r2, u.c, u.r];
      const e = p[p.length - 1],
        b = p.length > 1 ? p[p.length - 2] : [u.c, u.r];
      u.f = Hex.dir(...b, ...e);
      if (UN[u.k].big) [u.c2, u.r2] = b;
      [u.c, u.r] = e;
      u.dig = 0;
      X.acted.add(u.id);
      X.moved.add(u.id);
      X.add({ e: "move", id: u.id, path: p, f: u.f });
    }
    touch(S);
    for (const m of M) if (m.n && m.hit) contact(X, m);
    // Ausladen neben dem Transporter
    for (const q of l) {
      if (q.t != "u") continue;
      const v = byId(S, q.u),
        u = byId(S, q.id);
      if (!v || !u || v.hp <= 0 || u.in !== v.id || Rules.stunned(S, v)) continue;
      const j = q.r * S.W + q.c,
        i = cells(S, v).find((a) => Hex.adj(a % S.W, (a / S.W) | 0, q.c, q.r));
      if (i == null || grid(S)[j] || Rules.step(S, u.k, i, j, 0) >= 90 || !Rules.stand(S, { ...u, c: q.c, r: q.r, in: null }, j)) {
        X.add({ e: "fizzle", id: v.id, why: "unload" });
        continue;
      }
      delete u.in;
      u.c = q.c;
      u.r = q.r;
      u.f = Hex.dir(i % S.W, (i / S.W) | 0, q.c, q.r);
      X.acted.add(u.id);
      X.moved.add(u.id);
      touch(S);
      X.add({ e: "unload", v: v.id, id: u.id, c: u.c, r: u.r, f: u.f });
    }
  }
  /** Löst Platzkonflikte: Wer sein Ziel nicht frei vorfindet, bleibt auf seinem Weg davor stehen. */
  function settle(S, M) {
    const mover = new Map(M.map((m) => [m.u.id, m])),
      fixed = new Map();
    for (const u of S.U) if (u.in == null && !mover.has(u.id)) for (const i of cells(S, u)) fixed.set(i, u);
    const end = (m) => (m.n ? Rules.tail(S, m.u, m.path.slice(0, m.n)) : cells(S, m.u)),
      rests = (m) => !m.n || end(m).every((i) => Rules.stand(S, m.u, i));
    const back = (m) => {
      do m.n--;
      while (!rests(m));
      m.hit = null;
    };
    for (const m of M) if (!rests(m)) back(m);
    for (let again = 1; again; ) {
      again = 0;
      const occ = new Map();
      for (const m of M)
        for (const i of end(m)) {
          const f = fixed.get(i),
            o = occ.get(i);
          if (f && m.n) {
            back(m);
            again = 1;
            break;
          }
          if (o && o !== m) {
            // Wer gar nicht wegkam, behält sein Feld; sonst weicht der spätere Befehl
            const lose = m.n ? m : o;
            if (lose.n) {
              back(lose);
              again = 1;
              break;
            }
          }
          occ.set(i, m);
        }
    }
  }
  /** Feindberührung: Der Verborgene eröffnet das Feuer, ohne Gegenschlag. */
  function contact(X, m) {
    const { S } = X,
      { u, hit } = m;
    if (hit.hp <= 0 || u.hp <= 0) return;
    X.add({ e: "contact", id: u.id, by: hit.id, c: hit.c, r: hit.r });
    const ds = Hex.dist(hit, u);
    if (!raw(S, hit, u, ds)) return;
    fight(X, { a: { ...hit }, d: { ...u }, ds, n: dmg(S, hit, u, { ds, amb: 1 }), q: 0, amb: 1 });
  }

  // ---------- Gebäude, Ruinen, Nachschub ----------
  function own(X, t, p, id) {
    const { S } = X,
      was = t.o;
    t.o = p;
    S.stat[p].caps++;
    touch(S);
    X.add({ e: "cap", c: t.c, r: t.r, p, was, id });
    const n = CO[S.co[p]]?.pas.find((m) => m.s == "cap");
    if (n) pay(X, p, n.v, "capture");
  }
  function capture(X, p) {
    const { S } = X;
    for (const u of [...S.U]) {
      if (u.p != p || u.in != null || u.hp <= 0) continue;
      const t = tile(S, u.c, u.r);
      if (UN[u.k].cap && "cFAL".includes(t.t) && t.o != p) own(X, t, p, u.id);
      if (UN[u.k].cap && t.t == "H" && t.o && t.o != p) {
        const s = S.siege[t.o];
        if (s && s.id === u.id && s.rd < S.rd) {
          own(X, t, p, u.id);
          return win(X, p, "hq");
        }
        if (!s || s.id !== u.id) {
          S.siege[t.o] = { id: u.id, rd: S.rd };
          X.add({ e: "siege", c: t.c, r: t.r, p, id: u.id });
        }
      }
      if (UN[u.k].pio)
        for (const z of S.G)
          if ("PO".includes(z.t) && z.o != p && Hex.dist(u, z) <= 1) {
            const e = at(S, z.c, z.r);
            if (!e || e.p == p) own(X, z, p, u.id);
          }
      if (UN[u.k].foot && t.t == "R" && !t.q) ruin(X, t, u);
      const b = S.box.find((b) => b.st && b.c == u.c && b.r == u.r);
      if (b && UN[u.k].cl != "j" && u.hp > 0) open(X, b, u);
    }
    relieve(X);
  }
  /** Eine Belagerung endet, sobald der Belagerer weg ist. */
  function relieve(X) {
    const { S } = X;
    for (const q of [1, 2]) {
      const s = S.siege[q];
      if (!s) continue;
      const u = byId(S, s.id),
        t = u && u.in == null && tile(S, u.c, u.r);
      if (!t || t.t != "H" || t.o != q || u.p == q) {
        S.siege[q] = 0;
        X.add({ e: "relief", p: q });
      }
    }
  }
  function ruin(X, t, u) {
    const { S } = X;
    t.q = 1;
    const k = Hex.weigh(S, { gold: 25, militia: 25, cp: 15, relic: 15, ambush: 12, mine: 8 }),
      e = X.add({ e: "ruin", c: t.c, r: t.r, id: u.id, p: u.p, k, n: 0 });
    loot(X, u, k, e);
  }
  function open(X, b, u) {
    const { S } = X;
    S.box = S.box.filter((x) => x !== b);
    const k = Hex.weigh(S, { gold: 30, vet: 20, cp: 18, unit: 14, intel: S.fog ? 10 : 0, mine: 8 }),
      e = X.add({ e: "box", st: "open", c: b.c, r: b.r, id: u.id, p: u.p, k, n: 0 });
    loot(X, u, k, e);
  }
  function loot(X, u, k, e) {
    const { S } = X;
    if (k == "gold") {
      e.n = 150 + 50 * Math.floor(Hex.rnd(S) * 4);
      pay(X, u.p, e.n, "find");
    }
    if (k == "cp") {
      e.n = 3;
      S.cp[u.p] = r2(Math.min(CPMAX, S.cp[u.p] + 3));
      X.add({ e: "cp", v: [...S.cp] });
    }
    if (k == "relic" || k == "vet") {
      e.n = 5;
      u.x = Math.min(25, (u.x || 0) + 5);
      X.add({ e: "xp", id: u.id, x: u.x });
      if (k == "vet" && u.hp < mhp(u)) {
        const n = mhp(u) - u.hp;
        u.hp += n;
        X.add({ e: "heal", id: u.id, n, hp: u.hp });
      }
    }
    if (k == "militia") spawn(X, { k: "m", p: u.p, c: u.c, r: u.r }, "join");
    if (k == "unit") spawn(X, { k: Hex.pick(S, ["L", "R", "Z", "s"]), p: u.p, c: u.c, r: u.r }, "join");
    if (k == "ambush") {
      const m = spawn(X, { k: "m", p: 0, c: u.c, r: u.r }, "ambush");
      if (m && raw(S, m, u, Hex.dist(m, u)))
        fight(X, { a: { ...m }, d: { ...u }, ds: Hex.dist(m, u), n: dmg(S, m, u, { amb: 1 }), q: 0, amb: 1 });
    }
    if (k == "mine") {
      e.n = 3;
      hurt(X, u, 3, "mine");
    }
    if (k == "intel") {
      S.rev[u.p] = S.rd + 2;
      touch(S);
      X.add({ e: "reveal", p: u.p, till: S.rev[u.p] });
    }
  }
  /** Feld für den Nachschub: von beiden Hauptquartieren etwa gleich weit weg. */
  function dropSite(S) {
    const h = [1, 2].map((p) => S.G.find((t) => t.t == "H" && t.o == p) || S.G.find((t) => t.t == "F" && t.o == p));
    if (!h[0] || !h[1]) return null;
    const l = S.G.filter(
      (t) =>
        (t.t == "." || t.t == "f" || t.t == "b") &&
        Rules.effT(t, Rules.tideAt(S, S.rd + 2)) != "~" &&
        !at(S, t.c, t.r) &&
        !S.box.some((b) => b.c == t.c && b.r == t.r) &&
        Math.abs(Hex.dist(t, h[0]) - Hex.dist(t, h[1])) <= 1,
    );
    return l.length ? Hex.pick(S, l) : null;
  }

  // ---------- Rundenende ----------
  function upkeep(X, mp) {
    const { S } = X;
    // Wer stehen bleibt, gräbt sich ein
    for (const u of S.U)
      if (u.p == mp && u.in == null && !X.moved.has(u.id) && !Rules.swamped(S, u)) {
        const n = Math.min(Rules.digMax(S, u), (u.dig || 0) + 1);
        if (n > (u.dig || 0)) {
          u.dig = n;
          X.add({ e: "dig", id: u.id, v: n });
        }
      }
    for (const u of S.U) if (u.in == null && u.p) heal(X, u);
    // Wer nach dem eigenen Zug noch im Wasser steht, verliert Lebenspunkte
    for (const u of S.U) if (u.p == mp && Rules.swamped(S, u)) hurt(X, u, FLOOD, "flood");
    // Punkte erst, wenn beide gezogen haben: Sonst wäre, wer anfängt, bei gleich vielen Stationen immer zuerst am Ziel
    if (S.opt.mode == "domination" && mp == 2) {
      const n = [0, 0, 0];
      for (const t of S.G) if (t.t == "L" && t.o) n[t.o] += SIGNAL;
      for (const p of [1, 2]) S.vp[p] += n[p];
      if (n[1] || n[2]) X.add({ e: "vp", v: [...S.vp], n });
    }
    for (const p of [1, 2]) charge(X, p, CPGAIN.round);
    X.add({ e: "cp", v: [...S.cp] });
  }
  function heal(X, u) {
    const b = Rules.mend(X.S, u, !X.acted.has(u.id));
    if (b > 0) {
      u.hp += b;
      X.add({ e: "heal", id: u.id, n: b, hp: u.hp });
    }
  }
  /** Neutrale Einheiten: Bunker und Miliz halten ihr Feld, der Leviathan jagt. */
  function wild(X) {
    const { S } = X;
    for (const u of S.U.filter((u) => !u.p)) {
      if (u.hp <= 0 || Rules.stunned(S, u)) continue;
      const best = () =>
        S.U.filter((e) => e.p && e.hp > 0 && e.in == null && raw(S, u, e, Hex.dist(u, e)))
          .map((e) => [Math.min(e.hp, dmg(S, u, e)) * UN[e.k].c, e])
          .sort((a, b) => b[0] - a[0] || a[1].id - b[1].id)[0]?.[1];
      let e = best();
      if (!e && u.k == "k") {
        const R = Rules.reach(S, u),
          prey = S.U.filter((e) => e.p && e.hp > 0 && e.in == null && AT("k", e.k) && !UN[e.k].fly);
        let b = null,
          bd = Infinity;
        for (let i = 0; i < R.D.length; i++) {
          if (R.D[i] == Infinity || (grid(S)[i] && grid(S)[i] !== u)) continue;
          const c = i % S.W,
            r = (i / S.W) | 0;
          for (const z of prey) {
            const d = Hex.dist({ c, r }, z) + R.D[i] * 0.01;
            if (d < bd) {
              bd = d;
              b = i;
            }
          }
        }
        const p = b != null ? Rules.way(S, R, b) : [];
        if (p.length) {
          const [c, r] = p[p.length - 1],
            z = p.length > 1 ? p[p.length - 2] : [u.c, u.r];
          u.f = Hex.dir(...z, c, r);
          u.c = c;
          u.r = r;
          touch(S);
          X.add({ e: "move", id: u.id, path: p, f: u.f });
          e = best();
        }
      }
      if (e) {
        const ds = Hex.dist(u, e);
        fight(X, {
          a: { ...u },
          d: { ...e },
          ds,
          n: dmg(S, u, e, { ds }),
          q: raw(S, e, u, ds) ? dmg(S, e, u, { ds }) : 0,
        });
      }
    }
  }
  /** Rollentausch: neue Runde, Einkommen, Gezeiten, Wetter, Nachschub. */
  function turn(X) {
    const { S } = X,
      l0 = Rules.lvl(S);
    S.rd++;
    S.mp = 3 - S.mp;
    S.buf = S.buf.filter((b) => b.till >= S.rd);
    if (S.tide.f && S.tide.f.till < S.rd) S.tide.f = null;
    touch(S);
    S.hist.push([Math.round(Rules.power(S, 1)), Math.round(Rules.power(S, 2))]);
    X.add({ e: "round", rd: S.rd, mp: S.mp });
    pay(X, S.mp, Rules.income(S, S.mp), "income");
    if (Rules.lvl(S) != l0) X.add({ e: "tide", v: Rules.lvl(S), f: S.tide.f });
    if (S.wx.on && S.rd > S.wx.till) {
      const n = 2 + 2 * Math.floor(Hex.rnd(S) * 2);
      S.wx = { on: 1, k: S.wx.next, till: S.rd + n - 1, next: Hex.weigh(S, BIOME[S.biome].wx) };
      touch(S);
      X.add({ e: "wx", ...S.wx });
    }
    if (S.opt.drops) {
      for (const b of S.box)
        if (!b.st && b.at <= S.rd) {
          b.st = 1;
          X.add({ e: "box", st: "land", c: b.c, r: b.r });
          const u = at(S, b.c, b.r);
          if (u && u.p && UN[u.k].cl != "j") open(X, b, u);
        }
      if (S.rd % 6 == 3 && S.box.length < 2) {
        const t = dropSite(S);
        if (t) {
          S.box.push({ c: t.c, r: t.r, at: S.rd + 2, st: 0 });
          X.add({ e: "box", st: "call", c: t.c, r: t.r, at: S.rd + 2 });
        }
      }
    }
    if (S.opt.lev) {
      const site = () =>
        S.G.filter((t) => t.t == "d" && !at(S, t.c, t.r))
          .map((t) => [Math.abs(t.c - (S.W - 1) / 2) + Math.abs(t.r - (S.H - 1) / 2), t])
          .sort((a, b) => a[0] - b[0])[0]?.[1];
      if (S.rd == S.opt.lev - 2) {
        const t = site();
        if (t) X.add({ e: "omen", c: t.c, r: t.r });
      }
      if (S.rd == S.opt.lev) {
        const t = site();
        if (t) spawn(X, { k: "k", p: 0, c: t.c, r: t.r }, "leviathan");
        S.opt.lev = 0;
      }
    }
    bury(X);
  }

  // ---------- Sieg ----------
  /** p = 1 oder 2; 3 bedeutet unentschieden. */
  function win(X, p, why) {
    const { S } = X;
    if (S.over) return;
    S.over = p;
    S.why = why;
    S.last = X.rd;
    X.add({ e: "win", p, why, rd: X.rd });
  }
  /** Wer steht besser da? Erst Punkte (Domination), dann Wert der Truppen; 3 = Gleichstand. */
  const ahead = (S) => {
    const d = (S.opt.mode == "domination" && S.vp[1] - S.vp[2]) || Rules.power(S, 1) - Rules.power(S, 2);
    return d > 0 ? 1 : d < 0 ? 2 : 3;
  };
  const beaten = (S, q) =>
    !S.U.some((u) => u.p == q && u.hp > 0) && (!S.G.some((t) => YARD[t.t] && t.o == q) || S.fund[q] < 100);
  function verdict(X) {
    const { S } = X;
    if (S.over) return true;
    if (S.mis && Sim.hook) {
      Sim.hook(S, "verdict", X);
      if (S.over) return true;
      if (S.mis.own) return false; // Mission regelt Sieg und Niederlage selbst
    }
    const a = beaten(S, 1),
      b = beaten(S, 2);
    if (a && b) win(X, ahead(S), "wiped");
    else if (a || b) win(X, a ? 2 : 1, "wiped");
    else if (S.opt.mode == "domination" && Math.max(S.vp[1], S.vp[2]) >= S.opt.goal && S.vp[1] != S.vp[2])
      win(X, S.vp[1] > S.vp[2] ? 1 : 2, "points");
    else if (S.opt.limit && S.rd > S.opt.limit)
      win(X, ahead(S), "time");
    return !!S.over;
  }

  // ---------- Ereignisse nachspielen ----------
  /** Überträgt ein Ereignis auf den angezeigten Stand V. Alle zusammen ergeben genau den neuen Stand. */
  function apply(V, e) {
    const u = e.id != null ? byId(V, e.id) : null;
    switch (e.e) {
      case "fight": {
        const a = byId(V, e.a),
          d = byId(V, e.d);
        if (a) Object.assign(a, { hp: e.ha, x: e.xa, f: e.f });
        if (d) Object.assign(d, { hp: e.hd, x: e.xd });
        V.cp = [...e.cp];
        break;
      }
      case "hit":
      case "heal":
        if (u) u.hp = e.hp;
        break;
      case "xp":
        if (u) u.x = e.x;
        break;
      case "die":
        V.U = V.U.filter((x) => x.id !== e.id && !e.load.includes(x.id));
        break;
      case "move":
        if (!u) break;
        u.dig = 0;
        if (e.on != null) {
          u.in = e.on;
          u.c = u.r = -1;
        } else {
          const p = e.path;
          if (u.c2 != null && !Hex.adj(u.c, u.r, ...p[0])) [u.c, u.r, u.c2, u.r2] = [u.c2, u.r2, u.c, u.r];
          const b = p.length > 1 ? p[p.length - 2] : [u.c, u.r];
          if (UN[u.k].big) [u.c2, u.r2] = b;
          [u.c, u.r] = p[p.length - 1];
          u.f = e.f;
        }
        break;
      case "unload":
        if (!u) break;
        delete u.in;
        Object.assign(u, { c: e.c, r: e.r, f: e.f });
        break;
      case "spawn":
        V.U.push({ ...e.u });
        V.nid = Math.max(V.nid, e.u.id + 1);
        break;
      case "cap":
        tile(V, e.c, e.r).o = e.p;
        break;
      case "siege":
        V.siege[3 - e.p] = { id: e.id, rd: V.rd };
        break;
      case "relief":
        V.siege[e.p] = 0;
        break;
      case "ruin":
        tile(V, e.c, e.r).q = 1;
        break;
      case "box":
        if (e.st == "call") V.box.push({ c: e.c, r: e.r, at: e.at, st: 0 });
        if (e.st == "land") V.box.forEach((b) => b.c == e.c && b.r == e.r && (b.st = 1));
        if (e.st == "open") V.box = V.box.filter((b) => b.c != e.c || b.r != e.r);
        break;
      case "fund":
        V.fund[e.p] = e.v;
        break;
      case "cp":
        V.cp = [...e.v];
        break;
      case "power":
        V.cp = [...e.cp];
        break;
      case "buff":
        V.buf.push({ ...e.b });
        break;
      case "tide":
        V.tide.f = e.f ? { ...e.f } : null;
        break;
      case "reveal":
        V.rev[e.p] = e.till;
        break;
      case "stun":
        if (u) u.st = e.till;
        break;
      case "defect":
        if (u) {
          u.p = e.p;
          u.dig = 0;
        }
        V.U.forEach((x) => e.load.includes(x.id) && (x.p = e.p));
        break;
      case "dig":
        if (u) u.dig = e.v;
        break;
      case "vp":
        V.vp = [...e.v];
        break;
      case "wx":
        V.wx = { on: e.on, k: e.k, till: e.till, next: e.next };
        break;
      case "round":
        V.rd = e.rd;
        V.mp = e.mp;
        V.buf = V.buf.filter((b) => b.till >= V.rd);
        if (V.tide.f && V.tide.f.till < V.rd) V.tide.f = null;
        break;
      case "own":
        tile(V, e.c, e.r).o = e.p;
        break;
      case "gone":
        V.U = V.U.filter((x) => x.id !== e.id && !e.load.includes(x.id));
        break;
      case "name":
        if (u) u.nm = e.nm;
        break;
      case "mis":
        V.mis = clone(e.v);
        break;
      case "terrain":
        Object.assign(tile(V, e.c, e.r), e.t);
        break;
      case "win":
        V.over = e.p;
        V.why = e.why;
        V.last = e.rd;
        break;
    }
    touch(V);
    return V;
  }

  return { RULES, create, tame, clone, preview, powerOk, defectable, check, walkOk, step, raw, apply, spawn, unit, beaten, hook: null };
})();
