// Autopilot für die Kampagne: spielt Missionen wie ein ordentlicher, aber fehlbarer Mensch.
// Bewusst unabhängig von ai.js – nur der Gegner benutzt die Spiel-KI. Läuft in Threads (siehe pool.mjs).
import { rng } from "./core.mjs";

/** Handwerkszeug eines Spielers der Seite p. noise 0 = fehlerfrei, 1 = planlos. */
export function hand(C, p, { noise = 0, seed = 1, brave = 1, say = {} } = {}) {
  const { UN, TR, Hex, Rules, Plan } = C,
    z = rng(seed * 7919 + 13),
    worth = (u) => UN[u.k].c / UN[u.k].hp,
    own = (S, f = () => true) => S.U.filter((u) => u.p == p && u.in == null && f(u)),
    slip = () => z() < noise * 0.35;

  /** Sichtbare Gegner und solche, die eben noch da standen (Nebel): Ein Mensch merkt sich das auch. */
  const mem = new Map();
  function recall(S) {
    for (const e of Rules.foes(S, p)) mem.set(e.id, { ...e, rd: S.rd });
    for (const [id, e] of mem) if (S.rd - e.rd > 3 || (e.rd < S.rd && Rules.sees(S, p, e.c, e.r))) mem.delete(id);
    return [...mem.values()];
  }
  /** Entfernung jedes Feldes zu den Zielen für k beim Pegel l (ohne Einheiten). more(i): Aufschlag je Feld. */
  function field(S, k, goals, l = Rules.lvl(S), more = null) {
    const D = new Float64Array(S.W * S.H).fill(Infinity),
      T = Hex.topo(S.W, S.H),
      q = Hex.heap();
    for (const [c, r] of goals) {
      D[r * S.W + c] = 0;
      q.push(r * S.W + c, 0);
    }
    while (q.size()) {
      const [i, d] = q.pop();
      if (d > D[i]) continue;
      for (let n = 0; n < T[i].length; n += 2) {
        const j = T[i][n + 1],
          w = Rules.step(S, k, j, i, (T[i][n] + 3) % 6, l) + (more ? more(i) : 0);
        if (w < 90 && d + w < D[j]) q.push(j, (D[j] = d + w));
      }
    }
    return D;
  }
  /** Feld zum Ziel beim ersten Pegel, bei dem es überhaupt einen Weg gibt. */
  function course(S, u, goals, more) {
    const i = u.r * S.W + u.c;
    for (const l of [Rules.lvl(S), -1, 0, 1]) {
      const F = field(S, u.k, goals, l, more);
      if (F[i] < Infinity || Rules.swamped(S, u)) return F;
    }
    const G = goals.map(([c, r]) => ({ c, r }));
    return Float64Array.from(S.G, (t) => Math.min(...G.map((g) => Hex.dist(t, g))));
  }
  /** Steht das Feld i in Runde rd unter Wasser (für eine Einheit, die nicht schwimmt)? */
  const wet = (S, k, i, rd) => {
    const d = UN[k];
    return d.land && !["swim", "hover", "none"].includes(d.mc) && Rules.effT(S.G[i], Rules.tideAt(S, rd)) == "~";
  };
  /** Wie schlimm ist es, zur nächsten eigenen Zugrunde noch hier zu stehen? */
  function damp(S, k, i) {
    // Schiffe: nicht über einer Bank liegen, die gleich trockenfällt
    if (UN[k].sea) return S.G[i].fl && Rules.lvl(S) >= 0 && [1, 2].some((n) => Rules.tideAt(S, S.rd + n) < 0) ? 3 : 0;
    if (!wet(S, k, i, S.rd + 2)) return wet(S, k, i, S.rd + 1) ? 2 : 0;
    const T = Hex.topo(S.W, S.H)[i];
    for (let n = 1; n < T.length; n += 2) if (!wet(S, k, T[n], S.rd + 2) && Rules.step(S, k, i, T[n], 0, 0) < 90) return 4;
    return 14;
  }
  /** Was könnten die sichtbaren Gegner der Einheit u nach ihrem nächsten Zug auf jedem Feld antun? */
  function danger(S) {
    const L = Rules.foes(S, p)
      .filter((e) => UN[e.k].armed && !Rules.stunned(S, e))
      .map((e) => {
        const R = Rules.reach(S, e),
          d = Rules.rng(S, e),
          hit = new Uint8Array(S.W * S.H);
        for (let i = 0; i < R.D.length; i++)
          if (e.ai == "hold" ? !R.D[i] : R.D[i] < Infinity) for (const [c, r] of Hex.disk(S.W, S.H, i % S.W, (i / S.W) | 0, d)) hit[r * S.W + c] = 1;
        return [e, hit];
      });
    // skip(e, i): Gegner, der nichts mehr tut, sobald u auf dem Feld i steht
    return (u, i, skip) => {
      const v = { ...u, c: i % S.W, r: (i / S.W) | 0, dig: 0, c2: undefined, r2: undefined };
      let n = 0;
      for (const [e, hit] of L) if (hit[i] && !(skip && skip(e, i))) n += Rules.dmg(S, e, v, { ds: Math.max(UN[e.k].mr, 1) });
      return Math.min(n, u.hp * 1.5);
    };
  }

  /** Angriffsrunde: immer der Schuss mit dem besten Ertrag. skip(e): dieses Ziel in Ruhe lassen. */
  function fire(S, O, { skip = () => false, value = () => 1, idle = () => false, low = 2 } = {}) {
    const E = Rules.foes(S, p).filter((e) => !skip(e)),
      left = new Map(E.map((e) => [e.id, e.hp])),
      free = own(S, (u) => UN[u.k].armed && !idle(u) && !slip()),
      L = [];
    for (const u of free)
      for (const e of E) {
        const f = Plan.fore(S, p, O, u, e);
        if (f) L.push({ u, e, f });
      }
    const used = new Set();
    for (;;) {
      let b = null,
        bs = low;
      for (const x of L) {
        const h = left.get(x.e.id);
        if (used.has(x.u.id) || h <= 0) continue;
        const n = Math.min(x.f.n, h),
          s =
            (n * worth(x.e) + (n >= h ? UN[x.e.k].c * 0.35 : 0)) * value(x.e) -
            Math.min(x.f.q, x.u.hp) * worth(x.u) * 0.8 +
            z() * noise * 60;
        if (s > bs) [b, bs] = [x, s];
      }
      if (!b) return O;
      used.add(b.u.id);
      left.set(b.e.id, left.get(b.e.id) - b.f.n);
      O = Plan.add(S, p, O, { t: "a", u: b.u.id, e: b.e.id });
    }
  }

  /**
   * Zug einer Einheit: bestes erreichbares Feld nach Nähe zum Ziel, Schussmöglichkeit, Gefahr und Wasserstand.
   * to: Zielfelder, near: Gewicht der Nähe, hit: Gewicht eigener Schüsse, care: Gewicht der Gefahr, ok(i): erlaubt?
   * shun(i): Umweg in Bewegungspunkten, den das Meiden dieses Feldes wert ist
   */
  function walk(S, O, u, { to = [], near = 12, hit = 1, care = 1, sly = 0, shun = null, ok = () => true, skip = () => false, stay = 0, dry = 25 } = {}, risk) {
    if (slip()) return O;
    const M = Plan.moves(S, p, O, u),
      i0 = u.r * S.W + u.c,
      see = sly ? recall(S) : [],
      dark = (i) => "fcR".includes(Rules.eff(S, S.G[i])),
      F = to.length ? course(S, u, to, sly ? (i) => (dark(i) ? 0 : 1.5) + (see.some((e) => Hex.dist(e, S.G[i]) <= 2) ? 2.5 : 0) : shun) : null,
      E = hit && UN[u.k].armed ? Rules.foes(S, p).filter((e) => !skip(e)) : [],
      far = F ? Math.min(60, F[i0]) : 0;
    const score = (i, still) => {
      const v = { ...u, c: i % S.W, r: (i / S.W) | 0, c2: undefined, r2: undefined, dig: still ? u.dig : 0 };
      let a = 0;
      for (const e of E) {
        if (!Rules.can(S, v, e)) continue;
        const ds = Hex.dist(v, e),
          n = Math.min(e.hp, Rules.dmg(S, v, e, { ds })),
          q = Rules.can(S, e, v, ds) ? Math.min(u.hp, Rules.dmg(S, e, v, { ds })) : 0;
        a = Math.max(a, n * worth(e) + (n >= e.hp ? 40 : 0) - q * worth(u) * 0.7);
      }
      const t = Rules.eff(S, S.G[i]);
      // Schleichen: Deckung, in der einen nur sieht, wer direkt daneben steht
      let eyes = 0;
      for (const e of see) {
        const n = Hex.dist(v, e);
        if (n <= (dark(i) ? 1 : Rules.sight(S, e) + (UN[e.k].mv && e.ai != "hold" ? 1 : 0))) eyes = Math.max(eyes, n < 2 ? 3 : 1);
      }
      return (
        (F ? (far - Math.min(F[i], 90)) * near : 0) +
        a * hit * brave -
        (risk ? risk(u, i) * worth(u) * 0.45 * care * (sly && dark(i) && !eyes ? 0.2 : 1) : 0) +
        TR[t].d * 3 * (UN[u.k].land ? 1 : 0) -
        damp(S, u.k, i) * dry -
        eyes * sly +
        (dark(i) ? sly * 0.5 : 0) +
        (still ? stay + (u.dig || 0) * 6 : 0) +
        z() * noise * 80
      );
    };
    let b = null,
      bs = ok(i0) ? score(i0, 1) : -1e9;
    for (const [i, w] of M.go) {
      if (!ok(i)) continue;
      const s = score(i);
      if (s > bs) [b, bs] = [w, s];
    }
    return b ? Plan.add(S, p, O, { t: "m", u: u.id, path: b }) : O;
  }
  /** Alle Einheiten der Liste ziehen lassen, die vordersten zuerst; wer blockiert war, bekommt eine zweite Chance. */
  function advance(S, O, list, how) {
    const risk = danger(S),
      l = list.map((u) => [u, typeof how == "function" ? how(u) : how]).filter((x) => x[1]);
    const d = new Map(l.map(([u, h]) => [u.id, h.to?.length ? Math.min(...h.to.map(([c, r]) => Hex.dist(u, { c, r }))) : 0]));
    l.sort((a, b) => d.get(a[0].id) - d.get(b[0].id));
    for (const again of [0, 1])
      for (const [u, h] of l) if (!again || !O.some((q) => q.t == "m" && q.u === u.id)) O = walk(S, O, u, h, risk);
    return O;
  }
  /** Setzt die Ladung von v ab, jede möglichst nah an to. ok(u): darf aussteigen? */
  function drop(S, O, v, to, ok = () => true) {
    for (const u of Rules.cargo(S, v)) {
      if (!ok(u)) continue;
      const F = course(S, { ...u, c: 0, r: 0 }, to),
        l = Plan.unloads(S, p, O, v, u.id).sort((a, b) => F[a[1] * S.W + a[0]] - F[b[1] * S.W + b[0]]);
      if (l.length) O = Plan.add(S, p, O, { t: "u", u: v.id, id: u.id, c: l[0][0], r: l[0][1] });
    }
    return O;
  }
  /** Steigt in einen Transporter der Liste ein, falls einer erreichbar ist; sonst null. */
  function board(S, O, u, list) {
    const M = Plan.moves(S, p, O, u),
      x = [...M.on.values()].find((x) => list.some((v) => v.id === x.v));
    return x ? Plan.add(S, p, O, { t: "m", u: u.id, path: x.path, on: x.v }) : null;
  }
  /** Alle Felder im Abstand n um die Punkte der Liste. */
  const ring = (S, l, n = 1) => l.flatMap((x) => Hex.disk(S.W, S.H, x.c ?? x[0], x.r ?? x[1], n).map(([c, r]) => [c, r]));
  /** Baut auf dem Feld c,r das Erste aus der Wunschliste, das erlaubt und bezahlbar ist. */
  function build(S, O, c, r, list) {
    const site = Plan.sites(S, p, O).find((t) => t.c == c && t.r == r),
      k = site && list.find((k) => Rules.yard(S, site, p).includes(k) && Rules.price(S, p, k) <= Plan.funds(S, p, O));
    return k ? Plan.add(S, p, O, { t: "b", k, c, r }) : O;
  }
  /** Antwort auf die Frage id, falls gerade eine offen ist. say legt sie fest, sonst gilt def. */
  const reply = (S, def = 0) => (S.mis.ask ? [{ t: "x", i: say[S.mis.ask.id] ?? def }] : []);
  return { say, own, field, course, wet, damp, danger, fire, walk, advance, drop, board, ring, build, reply, z, slip };
}

/** Gegner: die Spiel-KI. Verspricht der Bauplan hold/guard, wird das hier notfalls durchgesetzt. */
export function enemy({ AI, Hex, Rules, Plan }, S, p, lvl = 2) {
  const O = AI.plan(S, p, lvl) || [];
  if (S.mp != p) return O;
  const E = Rules.foes(S, p);
  return Plan.fix(
    S,
    p,
    O.filter((q) => {
      const u = q.t == "m" && Rules.byId(S, q.u);
      if (!u || !u.ai) return true;
      if (u.ai == "guard") return u.hp < Rules.mhp(u) || E.some((e) => Hex.dist(e, u) <= 4);
      return u.ai != "hold";
    }),
  );
}

// ---------- Drehbücher: ein Zug des Autopiloten je Mission ----------
const shoot = (S, H, o) => H.fire(S, [], o);
export const BOOK = {
  light({ Rules, UN }, S, H) {
    const swim = (e) => Rules.swamped(S, e),
      light = 4 * S.W + 13;
    if (S.mp != 1) return shoot(S, H, { skip: swim });
    const beach = S.mis.obj[0].st == "open",
      lit = S.G[light].o == 1,
      wetFoes = S.U.filter((e) => e.p == 2 && swim(e));
    return H.advance(S, [], H.own(S), (u) => {
      if (beach) return { to: [[4, 4], [4, 5]] };
      if (lit && wetFoes.length && UN[u.k].foot) return { to: wetFoes.map((e) => [e.c, e.r]), near: 30, hit: 0 };
      return UN[u.k].cap ? { to: [[13, 4]], near: 20 } : { to: [[13, 4]], near: 14, ok: (i) => i != light };
    });
  },
  causeway({ Rules, Hex, Plan }, S, H) {
    const foes = Rules.foes(S, 1),
      trucks = H.own(S, (u) => u.k == "G"),
      gate = S.mis.zones[0].hex;
    // Flut im Rücken und Wagen noch im Watt: jetzt den Kommandeur rufen
    let O = [];
    if (S.cp[1] >= 4 && Rules.lvl(S) == 0 && trucks.some((u) => Rules.swamped(S, u))) O = [{ t: "p", i: 0 }];
    // Tor schließen, sobald einer der Wagen draußen kaum noch zu retten ist
    O = [...O, ...H.reply(S, trucks.every((u) => u.hp > 5) ? 1 : 0)];
    if (S.mp != 1) return H.fire(S, O, { value: (e) => (e.k == "P" || e.k == "A" ? 1.5 : 1) });
    const gun = foes.filter((e) => e.k == "A" && S.rd > 4),
      shun = (i) => (gun.some((e) => Hex.dist(e, S.G[i]) <= Rules.rng(S, e)) ? 0.4 : 0);
    // Die Besatzung von Saltgate räumt die Straße, wenn die Spitze näher kommt
    const free = trucks.every((u) => u.c < 11);
    O = H.advance(S, O, H.own(S, (u) => u.k == "A" || u.k == "T"), (u) => ({ to: u.k == "A" ? [[18, 5]] : [], near: 4, hit: 1, stay: 20, ok: (i) => free || !gate.some(([c, r]) => r * S.W + c == i) }));
    O = H.advance(S, O, trucks, () => ({ to: gate, near: 40, hit: 0, care: 1.2, shun, dry: S.cp[1] >= 3 && S.rd < 9 ? 0 : 5 }));
    // Geleit: erst, was fährt, dann die gestrandeten Boote, sonst vor der Spitze her
    const raid = foes.filter((e) => e.k == "s"),
      prey = raid.length ? raid : foes.filter((e) => e.k == "P"),
      lead = trucks.map((u) => [Math.min(S.W - 1, u.c + 3), u.r]);
    return H.advance(S, O, H.own(S, (u) => u.k == "s" || u.k == "L"), () => ({ to: prey.length ? prey.map((e) => [e.c, e.r]) : lead, near: 14, care: 0.6, shun }));
  },
};

BOOK.landing = ({ Rules, Hex }, S, H) => {
  const finch = S.U.find((u) => u.hero),
    out = S.mis.obj[0].st == "done",
    boats = H.own(S, (u) => u.k == "C"),
    ships = Rules.foes(S, 1).filter((e) => e.k == "C"),
    dish = 1 * S.W + 11,
    at = finch.in != null ? Rules.byId(S, finch.in) : finch;
  // Limpet schießt erst, wenn der Funker im Radar war
  if (S.mp != 1) return H.fire(S, [], { idle: (u) => u.k == "Q" && !out, value: (e) => (e.k == "C" ? 3 : 1) });
  let O = [];
  for (const v of boats) {
    const has = Rules.cargo(S, v),
      i = boats.indexOf(v);
    if (out) {
      if (finch.in === v.id) O = H.walk(S, O, v, { to: S.mis.zones[0].hex, near: 40, hit: 0 });
      // Treffpunkt ist die Bucht westlich des Radars; dort steht auch bei Ebbe Wasser
      else O = H.walk(S, O, v, { to: i ? [[7, 0]] : [[8, 0]], near: 30, hit: 0, dry: 0 });
    } else if (has.length) {
      O = H.walk(S, O, v, { to: [[8, i ? 7 : 5]], near: 30, hit: 0 });
      O = H.drop(S, O, v, [[11, 1]]);
    } else O = H.walk(S, O, v, { to: [[4, i ? 7 : 5]], near: 20, hit: 0 });
  }
  if (out && finch.in == null) {
    const x = H.board(S, O, finch, boats);
    if (x) O = x;
  }
  const ring = H.ring(S, [at], 2);
  return H.advance(S, O, H.own(S, (u) => u.k != "C" && !O.some((q) => q.t == "m" && q.u === u.id)), (u) => {
    if (u.k == "Q") return ships.length || !out ? { to: [[16, 12]], near: 20, hit: 0, care: 0.2, stay: 30 } : { to: [[8, 13]], hit: 0 };
    // Das Patrouillenboot deckt die Zufahrt und hält den Anleger frei
    if (u.k == "P") return { to: out ? [[5, 2], [4, 3]] : H.ring(S, boats, 2), near: 8, ok: (i) => Hex.dist(at, S.G[i]) > 2 && !(S.G[i].r < 2 && S.G[i].c > 5) };
    if (u === finch) {
      if (out) return { to: [[8, 1]], near: 30, hit: 0, care: 1 };
      const free = Rules.sees(S, 1, 11, 1) && !Rules.at(S, 11, 1);
      return { to: [[11, 1]], near: free ? 30 : 12, hit: 0, care: free ? 1 : 2, ok: (i) => free || Hex.dist({ c: 11, r: 1 }, S.G[i]) > 1 };
    }
    if (out) return { to: ring, near: 10, ok: (i) => i != S.W + 8 };
    // Radar frei: nach Osten abschirmen und dem Funker Platz machen
    if (Rules.sees(S, 1, 11, 1) && !Rules.at(S, 11, 1)) return { to: [[13, 2], [13, 4], [14, 1]], near: 12, ok: (i) => i != dish && i != 2 * S.W + 11 };
    return { to: [[11, 1]], near: 16, ok: (i) => i != dish && (u.k != "L" || Hex.dist({ c: 9, r: 0 }, S.G[i]) > 2) };
  });
};

BOOK.saltgate = ({ Rules, Hex, UN }, S, H) => {
  const near = (u, l, n) => l.some(([c, r]) => Hex.dist(u, { c, r }) <= n),
    town = S.G.filter((t) => t.o == 1 && "cFH".includes(t.t)).map((t) => [t.c, t.r]),
    foes = Rules.foes(S, 1).filter((e) => UN[e.k].armed && !Rules.swamped(S, e)),
    swim = Rules.foes(S, 1).filter((e) => S.rd > 16 && Rules.swamped(S, e)),
    close = foes.filter((e) => near(e, town, 5));
  let O = H.reply(S, 0);
  if (S.mp != 1) return H.fire(S, O, { skip: (e) => swim.includes(e), value: (e) => (near(e, [[9, 9]], 2) ? 2 : near(e, town, 1) ? 1.4 : 1) });
  if (S.cp[1] >= 4 && H.own(S).filter((u) => u.hp <= Rules.mhp(u) - 2).length > 2) O = [...O, { t: "p", i: 0 }];
  // Wo wird der nächste Angriff erwartet?
  const sea = S.rd > 5 && S.rd < 13,
    posts = sea ? [[5, 8], [13, 8], [4, 9], [14, 9], [9, 10]] : [[7, 7], [9, 7], [11, 7], [8, 8], [10, 8]],
    have = (k) => H.own(S, (u) => u.k == k).length,
    // Die Fabrik bleibt frei, sonst kommt kein Nachschub
    ok = (i) => i != 9 * S.W + 6;
  O = H.advance(S, O, H.own(S), (u) => {
    if (u.nm == "The Cooks") return { to: [[9, 9]], near: 30, hit: 0.3, care: 1, stay: 10, ok };
    if (u.k == "A") return { hit: 1, stay: 25, care: 1.5, ok };
    if (swim.length && UN[u.k].foot) return { to: swim.map((e) => [e.c, e.r]), near: 14, hit: 0, ok };
    if (close.length) return { to: close.map((e) => [e.c, e.r]), near: 6, hit: 1.2, care: 0.7, stay: 6, ok };
    return { to: posts, near: 4, stay: 4, ok };
  });
  return H.build(S, O, 6, 9, have("L") < 2 && S.rd > 3 ? ["L", "T"] : have("E") < 2 && S.rd > 6 ? ["E", "T"] : ["Z", "T"].slice(foes.some((e) => UN[e.k].cl == "p") ? 0 : 1));
};

BOOK.kestrel = ({ Rules, Hex, UN }, S, H) => {
  const st = S.mis.st,
    r = S.U.find((u) => u.hero),
    crew = H.own(S, (u) => UN[u.k].foot),
    birds = H.own(S, (u) => u.k == "U"),
    calm = (e) => e.k == "S" || (e.id === st.tank && !st.wake) || Rules.stunned(S, e),
    foes = Rules.foes(S, 1).filter((e) => !calm(e)),
    seen = crew.some((u) => !Rules.hid(S, u, 2)),
    moth = H.say.moth && S.mis.obj[2].st == "open" && !st.crate,
    near = foes.filter((e) => e.ai != "hold" && crew.some((u) => Hex.dist(e, u) <= 2)),
    zone = (id) => S.mis.zones.find((z) => z.id == id)?.hex;
  let O = H.reply(S, 0);
  // Schießen nur gemeinsam: ein einzelner Schuss weckt den ganzen Wald
  if (S.mp != 1) {
    const pack = foes.some((e) => crew.filter((u) => Hex.dist(u, e) == 1).length >= Math.min(2, crew.length));
    return pack || seen ? H.fire(S, O, { low: 0, skip: calm, value: (e) => (e.c == 10 && e.r == 7 ? 4 : 1) }) : O;
  }
  if (S.cp[1] >= 3 && !st.names && !Rules.revealed(S, 1)) O = [...O, { t: "p", i: 0 }];
  if (st.lift) {
    for (const v of birds) {
      const n = Rules.cargo(S, v).length;
      if (n > 1 || (n && !crew.length)) O = H.walk(S, O, v, { to: zone("exit"), near: 40, hit: 0, ok: (i) => st.names || Hex.dist(S.G[i], { c: 14, r: 8 }) > 3 });
      else if (crew.length) O = H.walk(S, O, v, { to: H.ring(S, crew), near: 12, hit: 0, care: 2, ok: (i) => st.names || Hex.dist(S.G[i], { c: 14, r: 8 }) > 3 });
    }
    // Einsteigen, was neben einem Hubschrauber steht; Reyes geht mit dem letzten
    for (const u of [...crew].sort((a, b) => (a === r) - (b === r))) O = H.board(S, O, u, birds) || O;
  }
  const rest = crew.filter((u) => !O.some((q) => q.t == "m" && q.u === u.id)),
    // Solange eine Streife auf der Straße ist, bleibt man von der Straße weg
    dark = (i) => !foes.some((e) => Math.abs(e.r - 5) < 2 && e.ai != "hold" && Hex.dist(e, S.G[i]) <= 4) || Math.abs(S.G[i].r - 5) > 1,
    open = Rules.sees(S, 1, 10, 7) && !Rules.at(S, 10, 7),
    ready = crew.every((u) => Hex.dist(u, { c: 10, r: 6 }) <= 4) || S.rd > 12;
  return H.advance(S, O, rest, (u) => {
    if (st.lift) return { to: zone("lz"), near: 20, hit: 0, care: 0.8, dry: u.k == "r" ? 0 : 40 };
    if (st.crate) return { to: [[11, 8], [10, 4], [9, 6]], near: 3, hit: 0.3, care: 1.5, sly: 15, skip: calm };
    if (open && !Rules.at(S, 10, 7) && !st.crate) return { to: [[10, 7]], near: 30, hit: 0, care: 0.5 };
    if (seen && near.length && !ready && !moth) return { to: near.map((e) => [e.c, e.r]), near: 5, hit: 1, sly: 4, skip: calm };
    // Nach dem Umweg zu Moth ist der Wald wach: Reyes darf nicht fallen und geht deshalb nicht voran
    const last = u === r && crew.length > 1;
    if (moth) return { to: Rules.at(S, 13, 2) || !Rules.sees(S, 1, 13, 2) || Rules.at(S, 12, 2) ? [[12, 2]] : [[13, 2]], near: 20, hit: 0.7, care: 0.6, sly: 3, skip: calm };
    // Alle zusammen auf den Posten im Depot, der Rest ist Nebensache
    if (ready || S.mis.obj[2].st == "done") return { to: [[10, 7]], near: 20, hit: 0.5, care: last && S.mis.obj[2].st == "done" ? 0.8 : 0.35, skip: calm };
    return { to: [[8, 3], [10, 4], [8, 7]], near: 10, hit: 0, sly: 25, ok: dark };
  });
};

BOOK.below = ({ Rules, Hex, UN }, S, H) => {
  const k = S.U.find((u) => u.k == "k"),
    st = S.mis.st,
    hut = [[12, 6]],
    foes = Rules.foes(S, 1);
  let O = H.reply(S, 0);
  // Wer nach dem Schuss selbst untergehen würde, hält still
  if (S.mp != 1) return H.fire(S, O, { idle: (u) => k && u.hp < 6 && UN[u.k].r < 3 && Hex.dist(u, k) < 3 });
  for (const v of H.own(S, (u) => u.k == "C")) {
    if (!Rules.cargo(S, v).length) O = H.walk(S, O, v, { hit: 0, care: 2, stay: 5 }, H.danger(S));
    else {
      O = H.walk(S, O, v, { to: H.ring(S, hut), near: 25, hit: 0 }, H.danger(S));
      O = H.drop(S, O, v, hut);
    }
  }
  const rest = H.own(S, (u) => u.k != "C" && UN[u.k].armed);
  if (k) {
    // Schlachtschiffe bleiben auf Abstand, die anderen greifen nur gemeinsam und gesund an
    const ring = (a, b) => S.G.filter((t) => Hex.dist(t, k) >= a && Hex.dist(t, k) <= b).map((t) => [t.c, t.r]),
      firm = rest.filter((u) => u.k != "Y" && u.hp > 7);
    return H.advance(S, O, rest, (u) => {
      if (UN[u.k].foot) return { stay: 50 };
      if (u.k == "Y") return { to: ring(3, 4), near: 12, care: u.hero ? 2.5 : 1.5 };
      if (u.k == "Q" || (firm.length > 2 && firm.includes(u))) return { to: ring(1, 2), near: 12, care: 0.4 };
      return { to: ring(6, 9), near: 6, hit: 0, care: 2 };
    });
  }
  return H.advance(S, O, rest, (u) =>
    UN[u.k].foot ? { to: hut, near: 30 } : { to: foes.length ? foes.map((e) => [e.c, e.r]) : hut, near: u.k == "Y" ? 5 : 8, care: u.hero ? 1.2 : 0.8 },
  );
};

BOOK.ironclad = ({ Rules, Hex, UN, Plan }, S, H) => {
  const st = S.mis.st,
    h = S.U.find((u) => u.hero),
    four = S.U.filter((u) => u.p == 1 && st.four.includes(u.id) && !st.deaf.includes(u.id)),
    mine = (e) => !H.say.brute && four.some((u) => u.id === e.id),
    guard = Rules.foes(S, 2).filter((e) => !mine(e) && !Rules.stunned(S, e)),
    calm = (e) => !H.say.brute && (mine(e) || Rules.stunned(S, e)),
    n = S.mis.flags.names ? 2 : 1,
    goal = S.mis.zones[0].hex;
  // Reichlich Geduld mit den eigenen Leuten: Auf das Vierte wird nicht geschossen
  if (S.mp != 2) return H.fire(S, S.cp[2] >= 6 && guard.some((e) => Hex.dist(e, h) < 3) ? [{ t: "p", i: 1 }] : [], { skip: calm });
  const hear = (e, i) => mine(e) && Hex.dist(e, S.G[i]) <= n,
    // Zu wem fährt Stahl als Nächstes? Zum nächsten Unbeschossenen, der noch auf dem Weg liegt. Der Zug wartet nicht
    next = st.back.length < 6 && S.rd < 13 && !H.say.brute ? four.filter((u) => u.c > h.c - 2).sort((a, b) => Hex.dist(a, h) - Hex.dist(b, h))[0] : null,
    base = H.danger(S),
    // Wer Stahl zuhört, schießt nicht mehr – und jeder Zuhörer ist einen kleinen Umweg wert, das Leben nicht
    risk = (u, i) => {
      const n = base(u, i, hear);
      return n + (n >= u.hp ? 9 : 0) - 5 * four.filter((e) => hear(e, i)).length;
    },
    hurt = h.hp < 4 && S.rd < 17;
  let O = [];
  if (S.cp[2] >= 4 && next && Hex.dist(next, h) > 4) O = [{ t: "p", i: 0 }];
  if (!H.slip()) O = H.walk(S, O, h, { to: hurt ? [] : next ? H.ring(S, [next], n) : goal, near: hurt ? 0 : 80, hit: 0, care: hurt ? 1.5 : 0.5, dry: 40, stay: hurt ? 20 : 0 }, risk);
  const at = O.find((q) => q.t == "m" && q.u === h.id)?.path?.at(-1),
    lead = at ? { c: at[0], r: at[1] } : h;
  return H.advance(S, O, H.own(S, (u) => u !== h), (u) => {
    const prey = guard.filter((e) => Hex.dist(e, lead) < 7);
    if (u.k == "A") return { to: H.ring(S, [lead], 3), near: 8, hit: 1, care: 1.5, skip: calm };
    if (u.k == "E" && h.hp < 9) return { to: H.ring(S, [lead]), near: 20, hit: 0, care: 1 };
    // Immer voraus: Der Weg muss frei sein, wenn Stahl kommt, erst bis zur Furt, dann dahinter
    if (lead.c > 6 || S.rd > 12) return { to: prey.length ? prey.map((e) => [e.c, e.r]) : [[17, 6]], near: 20, care: 0.5, dry: 40, skip: calm };
    return { to: [[13, 6]], near: 16, care: 0.7, dry: 40, skip: calm };
  });
};

BOOK.slack = ({ Rules, Hex, UN, Plan }, S, H) => {
  const st = S.mis.st,
    G = S.mis.zones.slice(0, 3).map((z) => z.hex[0]),
    mine = ([c, r]) => S.G[r * S.W + c].o == 1,
    foes = Rules.foes(S, 1).filter((e) => UN[e.k].armed),
    battery = foes.filter((e) => st.brandt.includes(e.id)),
    guard = foes.filter((e) => !st.brandt.includes(e.id)),
    left = S.mis.clock.at - S.rd,
    low = (i) => st.low.some(([c, r]) => r * S.W + c == i);
  let O = H.reply(S, left > 3 ? 1 : 0);
  if (S.cp[1] >= 4 && S.mp == 1 && Rules.lvl(S) > 0 && H.own(S, (u) => Rules.swamped(S, u)).length > 1) O = [...O, { t: "p", i: 0 }];
  if (S.mp != 1) return H.fire(S, O, { value: (e) => (G.some(([c, r]) => e.c == c && e.r == r) ? 2 : guard.includes(e) ? 1.2 : 0.8) });
  // Jede Gruppe hat ihr Tor; ist es offen, geht es auf der Mauer weiter zum nächsten
  const next = (n) => [n, 1, 0, 2].map((i) => G[i]).find((g) => !mine(g)) || G[n],
    lane = (u) => (u.sea || UN[u.k].sea ? 2 : u.r < 4 ? 0 : u.r > 10 ? 2 : 1),
    on = (g, n) => H.ring(S, [g], n);
  // Transporter: Landungsschiff ans Südtor, Skylifter dorthin, wo ein Tor leer steht. Beide warten, bis es ruhig ist
  const ships = guard.filter((e) => UN[e.k].sea),
    flag = S.U.find((u) => u.p == 1 && u.k == "Y");
  for (const v of H.own(S, (u) => u.k == "C" || u.k == "U")) {
    const g = v.k == "C" ? G[2] : G.find((g) => !mine(g) && !Rules.at(S, ...g)) || next(2),
      calm = v.k == "C" ? !ships.some((e) => !flag || Hex.dist(e, v) < 7) || left < 9 : !Rules.at(S, ...g),
      wait = v.k == "C" ? (flag ? on([flag.c, flag.r], 2) : [[7, 13]]) : [[4, 3], [3, 3]];
    if (!Rules.cargo(S, v).length) {
      O = H.walk(S, O, v, { to: v.k == "C" ? [[9, 13]] : [[8, 6]], near: 4, hit: 0, care: 1 }, H.danger(S));
      continue;
    }
    O = H.walk(S, O, v, { to: calm ? on(g, 1) : wait, near: calm ? 25 : 8, hit: 0, care: calm ? 0.6 : 2 }, H.danger(S));
    const q = O.find((q) => q.t == "m" && q.u === v.id)?.path?.at(-1) || [v.c, v.r];
    if (calm && Hex.dist({ c: q[0], r: q[1] }, { c: g[0], r: g[1] }) < 3) O = H.drop(S, O, v, [g]);
  }
  return H.advance(S, O, H.own(S, (u) => u.k != "C" && u.k != "U"), (u) => {
    const d = UN[u.k];
    // Wer ein Tor hält, bleibt; wer nach der Wende noch auf der Batterie steht, geht herunter
    if (d.cap && G.some(([c, r]) => u.c == c && u.r == r)) return { stay: 60, hit: 0.5 };
    const soon = st.turn && (G.filter(mine).length > 1 || left < 5);
    if (soon && low(u.r * S.W + u.c)) return { to: S.G.filter((t) => Hex.dist(t, { c: 12, r: 7 }) == 4 && t.t != "d").map((t) => [t.c, t.r]), near: 30, hit: 0.2, care: 0.5, dry: 8 };
    // Auf einem Tor stehen nur Fußtruppen: Alles andere wäre im Weg
    const dry = (i) => !(soon && low(i)) && (d.cap || !G.some(([c, r]) => r * S.W + c == i));
    if (d.sea) {
      return { to: ships.length ? ships.map((e) => [e.c, e.r]) : on(next(2), d.r > 2 ? 4 : 2), near: 10, care: 0.7, ok: dry };
    }
    if (d.fly) return { to: guard.length ? guard.filter((e) => e.k != "F" && e.k != "u").map((e) => [e.c, e.r]) : [], near: 5, care: 1.2, ok: dry };
    const n = lane(u),
      g = next(n);
    if (n == 1 && u.c < 16 && left > 5) {
      // Über das Watt nur von Insel zu Insel; der Buckel in der Mitte liegt außerhalb von Brandts Reichweite
      if (!st.turn) {
        const far = battery.length ? battery.map((e) => [e.c, e.r]) : [[14, 7]],
          go = S.rd > 8 && !S.mis.flags.brandt && !d.ind;
        return { to: go ? far : [[8, 6], [8, 7], [8, 5], [7, 6]], near: 14, care: 0.8, dry: 40, ok: dry };
      }
      return { to: on(g, d.cap ? 0 : 1), near: 18, care: 0.5, dry: 25, ok: dry };
    }
    return { to: d.cap ? (Rules.at(S, ...g) ? on(g, 1) : [g]) : on(g, 1), near: 16, care: 0.6, dry: 30, ok: dry };
  });
};

/** Spielt eine Mission zu Ende. Liefert Stand, Ereignisse je Runde und die Auswertung. foe: Befehle des Gegners. */
export function run(C, id, { flags = {}, noise = 0, seed = 1, lvl = 2, max = 60, book = BOOK[id], foe = enemy, brave = 1, say, each } = {}) {
  const { Sim, Campaign } = C,
    m = Campaign.list.find((x) => x.id == id),
    { M, opt } = m.make(flags),
    S = Sim.create(M, { ...opt, seed }),
    H = hand(C, m.me, { noise, seed, brave, say }),
    log = [];
  while (!S.over && S.rd <= max) {
    const o = { [m.me]: book ? book(C, S, H) : [], [3 - m.me]: foe(C, S, 3 - m.me, lvl) },
      was = each && Sim.clone(S),
      ev = Sim.step(S, o);
    log.push(...ev);
    if (each) each(was, o, ev, S);
  }
  return { S, log, res: Campaign.result(S) };
}
