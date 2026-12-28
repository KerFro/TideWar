// Planungsphase: Was darf eine Seite gerade befehlen? Reine Logik über Spielstand + Befehlsliste,
// benutzt von Oberfläche und KI. Befehlslisten werden nie verändert, sondern neu zurückgegeben.
const Plan = (() => {
  const { byId, at, cells, tail } = Rules;
  const role = (S, p) => (S.mp == p ? "M" : "A");
  /** Stand mit schon eingeplantem Kommandeursbefehl (Reichweiten, Pegel). */
  const view = (S, p, l) => Sim.preview(S, p, l);
  const find = (l, u) => l.find((q) => (q.t == "m" || q.t == "a") && q.u === u.id);
  const leaving = (l, u) => l.some((q) => q.t == "m" && q.u === u.id);
  /** Felder, die die Einheit nach ihrem Befehl belegt; leer, wenn sie einsteigt. */
  function end(S, l, u) {
    const q = l.find((q) => q.t == "m" && q.u === u.id);
    if (!q) return u.in == null ? cells(S, u) : [];
    if (q.on != null) return [];
    return tail(S, u, q.path);
  }
  /** Alle nach der Runde belegten Felder: Index -> true. Ohne die Einheit skip. */
  function taken(S, p, l, skip) {
    const T = new Set();
    for (const u of S.U)
      if (u.p == p && u !== skip && u.id !== skip?.id && u.in == null) for (const i of end(S, l, u)) T.add(i);
    for (const q of l) {
      if (q.t == "b") T.add(q.r * S.W + q.c);
      if (q.t == "u" && q.id !== skip?.id) T.add(q.r * S.W + q.c);
    }
    return T;
  }
  /** Mitfahrer eines Transporters: schon an Bord und eingeplant. */
  const riders = (S, l, v) => [
    ...Rules.cargo(S, v),
    ...l.filter((q) => q.t == "m" && q.on === v.id).map((q) => byId(S, q.u)),
  ];

  /** Zugziele: { R, go: Map(Index -> Weg), on: Map(Index -> { path, v }) }. */
  function moves(S, p, l, u) {
    const go = new Map(),
      on = new Map(),
      n = S.W * S.H;
    if (u.in != null || role(S, p) != "M") return { R: null, go, on };
    const V = view(S, p, l),
      R = Rules.reach(V, u),
      T = taken(S, p, l, u);
    for (let i = 0; i < n; i++) {
      if (R.D[i] == Infinity || R.P[i] < 0 || T.has(i) || !Rules.stand(V, u, i)) continue;
      const o = at(S, i % S.W, (i / S.W) | 0);
      if (o && o.id !== u.id && o.p != p && !Rules.hid(S, o, p)) continue;
      const w = Rules.way(V, R, i);
      if (UN[u.k].big && tail(S, u, w).some((j) => T.has(j) || !Rules.stand(V, u, j))) continue;
      go.set(i, w);
    }
    for (const v of S.U) {
      if (!Rules.boards(S, u, v, l.filter((q) => q.t == "m" && q.on === v.id && q.u !== u.id).length)) continue;
      let b = null;
      for (const i of cells(S, v)) {
        const T2 = Hex.topo(S.W, S.H)[i];
        for (let k = 1; k < T2.length; k += 2) {
          const j = T2[k],
            d = R.D[j];
          if (d < R.lim && (!b || d < b[0])) b = [d, j, i];
        }
      }
      if (b)
        on.set(b[2], { v: v.id, path: [...Rules.way(V, R, b[1]), [b[2] % S.W, (b[2] / S.W) | 0]] });
    }
    return { R, go, on };
  }
  /** Angriffsziele der Einheit u, als Einheiten aus S. */
  function targets(S, p, l, u) {
    if (role(S, p) != "A" || u.in != null) return [];
    const V = view(S, p, l),
      a = byId(V, u.id);
    return a ? Rules.targets(V, a).map((e) => byId(S, e.id)).filter(Boolean) : [];
  }
  /** Voraussage eines Angriffs unter dem eingeplanten Kommandeursbefehl und mit dem, was Seite p weiß.
      ha, hd = Lebenspunkte beider vor dem Gefecht (ein Lazarett oder Luftschlag hat dann schon gewirkt). */
  function fore(S, p, l, a, d) {
    const V = Rules.known(view(S, p, l), p),
      x = byId(V, a.id),
      y = byId(V, d.id),
      f = x && y && Rules.fore(V, x, y);
    return f ? { ...f, ha: x.hp, hd: y.hp } : null;
  }
  /** Alle geplanten Angriffe auf d zusammen: voraussichtliche Lebenspunkte. */
  function left(S, p, l, d) {
    const V = Rules.known(view(S, p, l), p),
      y = byId(V, d.id);
    if (!y) return byId(S, d.id) ? 0 : d.hp;
    return l.reduce((h, q) => {
      const x = q.t == "a" && q.e === d.id && byId(V, q.u),
        f = x && Rules.fore(V, x, y);
      return f ? Math.max(0, h - f.n) : h;
    }, y.hp);
  }

  /** Wer nicht mehr zum Schuss kommt, weil sein Ziel nach den Befehlen vor ihm schon gefallen ist: ids der Einheiten in Reserve. */
  function spare(S, p, l) {
    const o = new Set(),
      L = l.filter((q) => q.t == "a");
    if (L.length < 2 || S.v < 4) return o;
    const V = Rules.known(view(S, p, l), p),
      hp = new Map();
    for (const q of L) {
      const x = byId(V, q.u),
        y = byId(V, q.e),
        f = x && y && Rules.fore(V, x, y),
        h = f && (hp.get(q.e) ?? y.hp);
      if (!f) continue;
      h > 0 ? hp.set(q.e, h - f.n) : o.add(q.u);
    }
    return o;
  }

  /** Felder, auf denen die Ladung id neben dem Transporter v aussteigen kann. */
  function unloads(S, p, l, v, id) {
    const V = view(S, p, l),
      u = byId(S, id),
      T = taken(S, p, l, u),
      o = [];
    if (!u || role(S, p) != "M") return o;
    for (const i of end(S, l, v)) {
      const N = Hex.topo(S.W, S.H)[i];
      for (let k = 0; k < N.length; k += 2) {
        const j = N[k + 1],
          t = S.G[j],
          e = at(S, t.c, t.r);
        if (T.has(j) || o.some((x) => x[0] == t.c && x[1] == t.r)) continue;
        if (e && e.p != p && !Rules.hid(S, e, p)) continue;
        if (Rules.step(V, u.k, i, j, N[k]) >= 90 || !Rules.stand(V, { ...u, c: t.c, r: t.r, in: null }, j)) continue;
        o.push([t.c, t.r]);
      }
    }
    return o;
  }

  /** Bauplätze: eigene Fabriken, Flugplätze und Häfen, die nach der Runde frei sind. */
  function sites(S, p, l) {
    if (role(S, p) != "M") return [];
    const T = taken(S, p, l.filter((q) => q.t != "b")),
      foe = (t) => {
        const e = at(S, t.c, t.r);
        return e && e.p != p && !Rules.hid(S, e, p);
      };
    return S.G.filter((t) => YARD[t.t] && t.o == p && !T.has(t.r * S.W + t.c) && !foe(t));
  }
  const spent = (S, p, l) => l.reduce((s, q) => s + (q.t == "b" ? Rules.price(S, p, q.k) : 0), 0);
  const funds = (S, p, l) => S.fund[p] - spent(S, p, l);

  /** Tritt der Befehl q an die Stelle von x? */
  const replaces = (q, x) =>
    q.t == "a" || q.t == "m"
      ? (x.t == "a" || x.t == "m") && x.u === q.u
      : x.t == q.t && (q.t == "u" ? x.id === q.id : q.t == "b" ? x.c == q.c && x.r == q.r : true);
  /** Nimmt einen Befehl auf. Ersetzt den alten Befehl der Einheit und räumt Folgefehler auf. Derselbe Angriff noch einmal ändert
      nichts, auch nicht, wer wann schießt. */
  const add = (S, p, l, q) => (q.t == "a" && l.some((x) => x.t == "a" && x.u === q.u && x.e === q.e) ? l : fix(S, p, [...l.filter((x) => !replaces(q, x)), q]));
  /** Streicht die Befehle einer Einheit. */
  const drop = (S, p, l, id) => fix(S, p, l.filter((x) => !((x.t == "a" || x.t == "m") && x.u === id)));
  const remove = (S, p, l, q) => fix(S, p, l.filter((x) => x !== q));
  /** Streicht Befehle, deren Voraussetzung weggefallen ist, bis alles zusammenpasst. */
  function fix(S, p, l) {
    for (let again = 1; again; ) {
      again = 0;
      const ok = Sim.check(S, p, l),
        same = (a, b) => a.t == b.t && a.u === b.u && a.id === b.id && a.e === b.e && a.k == b.k && a.c == b.c && a.r == b.r && a.i === b.i;
      let o = l.filter((q) => ok.some((x) => same(x, q)));
      const occ = new Map();
      o = o.filter((q) => {
        if (q.t == "m" && q.on == null) {
          const u = byId(S, q.u);
          for (const i of tail(S, u, q.path)) {
            const b = at(S, i % S.W, (i / S.W) | 0);
            if (b && b.id !== u.id && b.p == p && !leaving(o, b)) return false;
            if (occ.has(i)) return false;
          }
          tail(S, u, q.path).forEach((i) => occ.set(i, q));
        }
        if (q.t == "b") {
          const b = at(S, q.c, q.r),
            i = q.r * S.W + q.c;
          if ((b && !leaving(o, b)) || occ.has(i)) return false;
          occ.set(i, q);
        }
        if (q.t == "u") {
          const v = byId(S, q.u);
          if (!unloads(S, p, o.filter((x) => x !== q), v, q.id).some(([c, r]) => c == q.c && r == q.r)) return false;
        }
        return true;
      });
      if (o.length < l.length) again = 1;
      l = o;
    }
    return l;
  }
  /** Stand, in dem die Befehle l schon ausgeführt sind, soweit das allein an p liegt: Wer zieht, steht am Ziel oder ist an Bord,
      Bauten stehen und sind bezahlt. Vom Gegner kennt p darin genau das, was es jetzt kennt, nicht mehr und nicht weniger.
      So plant der Stab um das herum, was der Spieler schon befohlen hat.
      Liefert { S, by: Einheiten mit Befehl (Set), hurt: { id: Schaden aus geplanten Angriffen } }. */
  function after(S, p, l) {
    const T = Sim.clone({ ...Rules.known(view(S, p, l), p), open: p }),
      // Wer erst durch den Kommandeursbefehl dazukommt, nimmt noch keine Befehle an
      by = new Set(T.U.filter((u) => u.p == p && byId(S, u.id)?.p != p).map((u) => u.id)),
      hurt = {},
      put = (u, i, j) => {
        u.c = i % S.W;
        u.r = (i / S.W) | 0;
        if (j != null) [u.c2, u.r2] = [j % S.W, (j / S.W) | 0];
      };
    T.fund[p] = S.fund[p]; // Beute aus Kommandeursbefehlen gibt es erst nach der Runde
    for (const q of l) {
      const id = q.t == "u" ? q.id : q.u,
        u = byId(T, id);
      if (q.t == "a") {
        const f = fore(S, p, l, { id }, { id: q.e });
        if (f) hurt[q.e] = (hurt[q.e] || 0) + f.n;
      }
      if (q.t == "m" && q.on != null) [u.in, u.c, u.r] = [q.on, -1, -1];
      else if (q.t == "m") put(u, ...tail(S, byId(S, id), q.path));
      if (q.t == "u") {
        put(u, q.r * S.W + q.c);
        delete u.in;
      }
      if (q.t == "b") {
        T.fund[p] -= Rules.price(S, p, q.k);
        T.U.push(Sim.unit(T, { k: q.k, p, c: q.c, r: q.r }));
        by.add(T.U.at(-1).id);
      } else if (u) by.add(id);
      Rules.touch(T);
    }
    return { S: T, by, hurt };
  }
  /** Eigene Einheiten, die noch auf einen sinnvollen Befehl warten. */
  function idle(S, p, l) {
    const M = role(S, p) == "M";
    return S.U.filter(
      (u) =>
        u.p == p &&
        u.in == null &&
        !find(l, u) &&
        !l.some((q) => q.t == "u" && q.u === u.id) && // er lädt aus, das ist ein Befehl
        !Rules.stunned(S, u) &&
        // Ein aufgelaufenes Schiff fährt nicht, seine Ladung kann aber aussteigen
        (M ? Rules.mv(S, u) > 0 || Rules.cargo(S, u).some((x) => unloads(S, p, l, u, x.id).length) : targets(S, p, l, u).length > 0),
    );
  }
  const NONE = { sea: "You have no ships.", air: "You have no aircraft.", armor: "You have no tanks.", motor: "You have no vehicles.", ind: "You have no artillery.", foot: "You have no infantry." };
  /** Warum der Kommandeursbefehl i gerade verpuffen würde, nach allem, was Seite p sieht; leer, wenn er etwas bewirkt. */
  function dud(S, p, l, i) {
    const w = CO[S.co[p]].pw[i],
      own = S.U.filter((u) => u.p == p && u.in == null),
      foes = Rules.foes(S, p),
      why = w.fx.map((f) => {
        const mine = own.filter((u) => Rules.inG(u.k, f.c || "all"));
        switch (f.t) {
          case "buff":
            if (f.foe) return "";
            if (!mine.length) return NONE[f.c] || "Nobody is there to follow it.";
            return w.role != "A" || role(S, p) != "A" || mine.some((u) => targets(S, p, l, u).length) ? "" : "Nobody it helps has a target in range.";
          case "tide":
            if (!S.tide.on) return "There is no tide here.";
            return Array.from({ length: f.n }, (_, n) => Rules.tideAt(S, S.rd + n)).some((v) => v != f.v) ? "" : `The tide is ${f.v > 0 ? "high" : "low"} already.`;
          case "wave":
            return foes.some((u) => Rules.swamped(S, u)) ? "" : "Nobody would get wet.";
          case "heal":
            return mine.some((u) => u.hp < Rules.mhp(u)) ? "" : "Nobody needs it.";
          case "rise":
            return S.G.some((t) => t.t == "c" && t.o == p && !at(S, t.c, t.r)) ? "" : "You own no empty city.";
          case "defect":
            return foes.some((u) => Sim.defectable(S, p, u)) ? "" : "No enemy in sight is battered enough.";
        }
        return "";
      });
    return why.every(Boolean) ? why[0] : "";
  }
  /** Trifft der gezielte Kommandeursbefehl i auf dem Feld c, r niemanden, den Seite p sieht? Im Nebel oder unter Wasser kann
      dort trotzdem jemand sein; deshalb fragt das Spiel nur nach. */
  const blind = (S, p, i, c, r) => {
    const { fx } = CO[S.co[p]].pw[i],
      foes = Rules.foes(S, p);
    return fx.every((f) => (f.t == "strike" || f.t == "stun") && !foes.some((u) => Hex.dist(u, { c, r }) <= f.r));
  };
  /** Gefahrenkarte: Wie viele sichtbare Gegner könnten nach ihrem nächsten Zug auf jedes Feld schießen? */
  function threat(S, p) {
    const N = new Uint8Array(S.W * S.H),
      V = Rules.known(S, p);
    for (const e of Rules.foes(V, p)) {
      if (!UN[e.k].armed) continue;
      const R = Rules.reach(V, e),
        d = Rules.rng(V, e),
        hit = new Uint8Array(N.length);
      for (let i = 0; i < R.D.length; i++)
        if (R.D[i] < Infinity)
          for (const [c, r] of Hex.disk(S.W, S.H, i % S.W, (i / S.W) | 0, d)) hit[r * S.W + c] = 1;
      for (let i = 0; i < N.length; i++) N[i] += hit[i];
    }
    return N;
  }
  return {
    role,
    view,
    find,
    leaving,
    end,
    tail,
    taken,
    riders,
    moves,
    targets,
    fore,
    left,
    spare,
    unloads,
    sites,
    spent,
    funds,
    replaces,
    add,
    drop,
    remove,
    fix,
    after,
    idle,
    dud,
    blind,
    threat,
  };
})();
