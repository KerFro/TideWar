// Partien für Messungen und Tests: KI gegen KI oder gegen einfache Skriptgegner. Dieses Modul wird in Threads
// geladen (siehe pool.mjs) und darf deshalb selbst keine Tests starten.
import { readFileSync } from "node:fs";
import { core } from "./core.mjs";

export const COS = ["holt", "okoro", "reyes", "stahl", "brandt", "nyx"];
export const SCRIPTS = ["tanks", "navy", "air", "turtle", "raid", "idle"];

let C = null;
const bots = new Map();
/** Spielkern dieses Threads, einmal geladen. */
export const kern = () => (C = C || core(["mapgen"], ["Gen"]));
/** Alle festen Karten: [{ id, n }]. */
export const maps = () => kern().Gen.list.map((m) => ({ id: m.id, n: m.n }));

/** Eine Karte samt ihren eigenen Regeln. id: Kürzel aus Gen.list oder { seed, size, type, biome } für Gen.make. */
export function board(id) {
  const { Gen } = kern();
  if (typeof id == "object") return { M: Gen.make(id), opt: {} };
  const m = Gen.list.find((m) => m.id == id);
  if (!m) throw new Error("Karte unbekannt: " + id);
  return { M: m.make(), opt: m.opt || {} };
}

/** Spieler aus einer Angabe: Zahl = KI-Stufe, Name = Skriptgegner, { lvl, w, file } = KI mit anderen Gewichten oder Datei. */
export function player(who) {
  const K = kern();
  if (typeof who == "string") return script(who);
  const o = typeof who == "number" ? { lvl: who } : who;
  let ai = K.AI;
  if (o.file) {
    if (!bots.has(o.file)) bots.set(o.file, K.run(readFileSync(o.file, "utf8") + "\n;AI"));
    ai = bots.get(o.file);
  }
  return (S, p) => ai.plan(S, p, o.lvl || 3, o.w ? { w: o.w } : undefined);
}

/**
 * Eine Partie. j: { map, seed, co: [a, b], who: [spieler, spieler], fog, wild, max: letzte Runde, opt, trial }
 * trial: misst den Nutzen jedes Kommandeursbefehls, indem die Runde auch ohne ihn gespielt wird.
 * over: 1 oder 2 = Sieger, 3 = unentschieden, 0 = bis zur letzten Runde offen.
 */
export function game(j) {
  const { Sim, Rules, UN } = kern(),
    { M, opt } = board(j.map),
    S = Sim.create(M, { ...opt, seed: j.seed, fog: j.fog, wild: j.wild, co: j.co || [null, null], ...(j.opt || {}) }),
    P = [null, player(j.who[0]), player(j.who[1])],
    max = j.max || 80,
    ms = [0, 0, 0],
    top = [0, 0, 0],
    built = [null, {}, {}],
    power = {},
    trade = {},
    of = (k) => (trade[k] = trade[k] || { n: 0, deal: 0, loss: 0 }),
    kind = new Map(S.U.map((u) => [u.id, u.k]));
  let bad = 0,
    most = 0,
    fights = 0;
  while (!S.over && S.rd <= max) {
    const o = {};
    for (const p of [1, 2]) {
      const t = performance.now();
      o[p] = P[p](S, p);
      const d = performance.now() - t;
      ms[p] += d;
      top[p] = Math.max(top[p], d);
      bad += o[p].length - Sim.check(S, p, o[p]).length;
      const w = o[p].find((q) => q.t == "p");
      if (w) {
        const x = (power[S.co[p] + w.i] = power[S.co[p] + w.i] || { n: 0, v: 0 });
        x.n++;
        if (j.trial) x.v += worth(S, p, o, P);
      }
    }
    most = Math.max(most, S.U.length);
    for (const e of Sim.step(S, o)) {
      if (e.e == "spawn") {
        kind.set(e.u.id, e.u.k);
        if (e.why == "build") {
          built[e.u.p][e.u.k] = (built[e.u.p][e.u.k] || 0) + 1;
          of(e.u.k).n++;
        }
      }
      if (e.e == "fight") {
        const a = UN[e.A.k],
          d = UN[e.D.k],
          n = (d.c * (e.D.hp - e.hd)) / d.hp,
          q = Math.max(0, (a.c * (e.A.hp - e.ha)) / a.hp);
        fights++;
        if (e.A.p) (of(e.A.k).deal += n), (of(e.A.k).loss += q);
        if (e.D.p) (of(e.D.k).deal += q), (of(e.D.k).loss += n);
      }
      if (e.e == "hit" && UN[kind.get(e.id)]) of(kind.get(e.id)).loss += (UN[kind.get(e.id)].c * e.n) / UN[kind.get(e.id)].hp;
    }
  }
  const n = Math.max(1, S.rd - 1);
  return {
    over: S.over,
    why: S.why,
    rd: Math.min(S.rd, max),
    lead: Rules.power(S, 1) / Math.max(1, Rules.power(S, 1) + Rules.power(S, 2)),
    ms: [ms[1] / n, ms[2] / n],
    top: [top[1], top[2]],
    built: built.slice(1),
    power,
    trade,
    bad,
    most,
    fights: fights / n,
  };
}

/** Was bringt der Befehl der Seite p? Vorsprung nach drei Runden mit und ohne ihn, in Geld. */
function worth(S, p, o, P) {
  const { Sim, Rules } = kern(),
    run = (mine) => {
      const Z = Sim.clone(S),
        q = { ...o };
      q[p] = mine;
      q[3 - p] = q[3 - p] || P[3 - p](S, 3 - p);
      Sim.step(Z, q);
      for (let r = 0; r < 2 && !Z.over; r++) Sim.step(Z, { 1: P[1](Z, 1), 2: P[2](Z, 2) });
      if (Z.over) return Z.over == p ? 3000 : Z.over == 3 ? 0 : -3000;
      const v = (s) => Rules.power(Z, s) + Z.fund[s] * 0.5;
      return Math.max(-3000, Math.min(3000, v(p) - v(3 - p)));
    };
  return run(o[p]) - run(o[p].filter((q) => q.t != "p"));
}

/**
 * Eine Partie unter Aufsicht: prüft zu jedem Plan, was immer gelten muss. j wie bei game, dazu every: nur jeden
 * so vielten Plan ganz prüfen (gleiche Eingabe, Generator, verborgene Gegner). Liefert { rd, plans, bad: [Meldungen],
 * drown: Lebenspunkte, die eigene Landeinheiten im Wasser verloren, fleet: … und die, die alle zusammen hatten,
 * wet: [Meldungen] vermeidbar vom Wasser erwischt, saved: rechtzeitig weggezogen, stuck: ohne Ausweg,
 * vain: [Meldungen] Opfergänge ab Stufe 2, shots: Angriffe ab Stufe 2,
 * rich: Zugrunden ab Stufe 2, in denen mindestens 400 übrig bleiben, jam: [Meldungen] … weil auf jeder Fabrik die Leute stehen }.
 */
export function audit(j) {
  const { AI, Plan, Sim, Rules, UN } = kern(),
    { M, opt } = board(j.map),
    S = Sim.create(M, { ...opt, seed: j.seed, fog: j.fog, wild: j.wild, co: j.co || [null, null], ...(j.opt || {}) }),
    out = { rd: 0, plans: 0, bad: [], drown: 0, fleet: 0, wet: [], saved: 0, stuck: 0, vain: [], shots: 0, rich: 0, jam: [] },
    same = (a, b) => JSON.stringify(a) == JSON.stringify(b),
    fail = (p, t, l = out.bad) =>
      l.push(`${typeof j.map == "object" ? j.map.biome : j.map} Saat ${j.seed} Runde ${S.rd} Seite ${p} Stufe ${j.who[p - 1]}: ${t}`),
    name = (u) => `${UN[u.k].n} ${u.id} (${u.hp} LP)`;
  while (!S.over && S.rd <= (j.max || 30)) {
    const o = {};
    for (const p of [1, 2]) {
      const lvl = j.who[p - 1],
        old = JSON.stringify(S),
        O = (o[p] = AI.plan(S, p, lvl));
      if (JSON.stringify(S) != old) fail(p, "Planen hat den Stand verändert");
      if (!same(Sim.check(S, p, O), O)) fail(p, "ungültige Befehle");
      const seen = new Set(Rules.foes(S, p).map((u) => u.id));
      for (const q of O) if (q.t == "a" && !seen.has(q.e)) fail(p, "greift an, was es nicht sieht");
      const { end } = ends(S, p, O),
        all = [...end.values()].flat();
      if (new Set(all).size < all.length) fail(p, "zwei Einheiten auf demselben Feld");
      const W = caught(S, p, O),
        hit = new Set(W.map((x) => x.u.id));
      for (const x of W) {
        if (x.call) fail(p, `${name(x.u)} sitzt durch den eigenen Gezeitenbefehl fest`, out.wet);
        else if (x.out >= 0) fail(p, `${name(x.u)} endet auf ${x.i % S.W},${(x.i / S.W) | 0} statt ${x.out % S.W},${(x.out / S.W) | 0}`, out.wet);
        else out.stuck++;
      }
      if (S.mp == p) out.saved += caught(S, p, []).filter((x) => !hit.has(x.u.id)).length;
      if (lvl > 1 && S.mp == p && Plan.funds(S, p, O) >= 400) {
        const yards = S.G.flatMap((t, i) => (t.t == "F" && t.o == p ? [i] : [])),
          on = new Map([...end].flatMap(([u, l]) => l.map((i) => [i, u])));
        out.rich++;
        if (yards.length && yards.every((i) => on.has(i)) && !O.some((q) => q.t == "b" && yards.includes(q.r * S.W + q.c)))
          fail(p, `${Plan.funds(S, p, O)} übrig, auf der Fabrik steht ${yards.map((i) => name(on.get(i)))}`, out.jam);
      }
      if (lvl > 1) {
        out.shots += O.filter((q) => q.t == "a").length;
        for (const x of vain(S, p, O)) fail(p, `${name(x.a)} opfert sich an ${name(x.d)} für ${x.f.n}`, out.vain);
      }
      if (out.plans++ % (j.every || 1)) continue;
      if (!same(AI.plan(Sim.clone(S), p, lvl), O)) fail(p, "gleicher Stand, andere Befehle");
      const G = AI.think(S, p, lvl);
      let r;
      do r = G.next();
      while (!r.done);
      if (!same(r.value, O)) fail(p, "think und plan sind sich uneinig");
      if (!same(AI.plan(veil(S, p), p, lvl), O)) fail(p, "Verborgenes beeinflusst den Plan");
    }
    for (const u of S.U) if (UN[u.k].land && u.p) out.fleet += u.hp;
    const land = new Set(S.U.filter((u) => UN[u.k].land && u.p).map((u) => u.id));
    for (const e of Sim.step(S, o)) if (e.e == "hit" && e.why == "flood" && land.has(e.id)) out.drown += e.n;
  }
  out.rd = S.rd;
  return out;
}
/**
 * Weiß der Admiral, wann der Leviathan kommt, bevor das Spiel es sagt? Spielt bis kurz davor und plant dann zweimal: mit der
 * wahren Runde und mit einer viel späteren. Liefert { n: Paare, bad: [Meldungen] }.
 */
export function lurk(j) {
  const { AI, Sim } = kern(),
    { M, opt } = board(j.map),
    S = Sim.create(M, { ...opt, seed: j.seed, wild: 1, co: j.co }),
    out = { n: 0, bad: [] };
  if (!S.opt.lev) return out;
  while (!S.over && S.rd < S.opt.lev - 2) {
    if (S.rd >= S.opt.lev - 4)
      for (const p of [1, 2]) {
        const V = Sim.clone(S);
        V.opt.lev += 12;
        out.n++;
        if (JSON.stringify(AI.plan(S, p, 4)) != JSON.stringify(AI.plan(V, p, 4))) out.bad.push(`${j.map} Saat ${j.seed} Runde ${S.rd} Seite ${p}`);
      }
    Sim.step(S, { 1: AI.plan(S, 1, 2), 2: AI.plan(S, 2, 2) });
  }
  return out;
}
/** Was p nach dem Plan O erwartet: V = Vorschau samt eigenem Befehl, end = Einheit → Felder, auf denen sie dann steht. */
function ends(S, p, O) {
  const { Rules, Sim } = kern(),
    V = Rules.known(Sim.preview(S, p, O), p),
    end = new Map();
  for (const u of V.U) if (u.in == null) end.set(u, Rules.cells(V, u));
  for (const q of O) {
    const u = V.U.find((u) => u.id === (q.t == "u" ? q.id : q.u));
    if (q.t == "m" && q.on != null) end.delete(u);
    else if (q.t == "m") end.set(u, Rules.tail(V, u, q.path));
    else if (q.t == "u") end.set(u, [q.r * V.W + q.c]);
  }
  return { V, end };
}
/**
 * Wen erwischt nach dem Plan O von p das Wasser, bevor er wieder ziehen darf? Schiffe laufen bei Ebbe auf Grund (Bug oder
 * Heck), Landeinheiten stehen bei Flut im Wasser (Bug). Es gilt der Fahrplan samt eigenem Gezeitenbefehl.
 * Liefert [{ u, i: Feld, out, call }]; out = freies Feld in Reichweite, auf dem u nichts geschähe, sonst -1;
 * call: Ohne den eigenen Gezeitenbefehl bliebe u verschont oder käme noch weg.
 */
export function caught(S, p, O) {
  const { Rules, UN, YARD } = kern(),
    { V, end } = ends(S, p, O),
    old = Rules.known(S, p),
    power = O.some((q) => q.t == "p"),
    move = S.mp == p,
    on = new Map([...end].flatMap(([u, l]) => l.map((i) => [i, u.id]))),
    // Trifft es die Felder l von u beim Fahrplan T? In der Angriffsrunde ist der nächste eigene Zug schon eine Runde weiter
    wet = (T, u, l) => {
      const d = UN[u.k];
      if (!d.sea && (!d.land || d.bridge || ["swim", "hover", "none"].includes(d.mc))) return false;
      return (move ? [0, 1, 2] : [0, 1]).some((n) => {
        const v = Rules.tideAt(T, S.rd + n);
        return d.sea ? l.some((i) => Rules.effT(S.G[i], v) == "s") : Rules.effT(S.G[l[0]], v) == "~";
      });
    },
    // Ein freies Feld, das u im Stand T erreicht und auf dem ihm nichts geschieht
    dry = (T, u) => {
      const R = Rules.reach(T, u);
      return T.G.findIndex((_, i) => {
        // Die eigene Werft ist kein Ausweg, solange dort gebaut werden könnte
        if (R.P[i] < 0 || (S.fund[p] >= 400 && YARD[S.G[i].t] && S.G[i].o == p)) return false;
        const l = Rules.tail(T, u, Rules.way(T, R, i));
        return l.every((j) => (!on.has(j) || on.get(j) === u.id) && Rules.stand(T, u, j)) && !wet(T, u, l);
      });
    },
    L = [];
  for (const [u, l] of end) {
    const u0 = old.U.find((x) => x.id === u.id);
    // Wer erst durch den eigenen Befehl dazukommt, zieht noch nicht; hold und guard bleiben, wo die Mission sie will
    if (u.p != p || u.ai == "hold" || u.ai == "guard" || !u0 || u0.p != p || !wet(V, u, l)) continue;
    // Wer an Bord war, hätte dort bleiben können
    const out = u.in != null ? l[0] : move ? dry(V, u) : -1;
    L.push({ u, i: l[0], out, call: power && (!wet(old, u0, l) || (move && out < 0 && dry(old, u0) >= 0)) });
  }
  return L;
}
/** Opfergänge im Angriffsplan O: Der Angreifer fällt durch den Gegenschlag, das Ziel aber nicht oder auch ohne ihn. */
export function vain(S, p, O) {
  const { Rules, Sim } = kern(),
    V = Rules.known(Sim.preview(S, p, O), p),
    unit = (id) => V.U.find((u) => u.id === id),
    L = O.filter((q) => q.t == "a").map((q) => ({ a: unit(q.u), d: unit(q.e), f: Rules.fore(V, unit(q.u), unit(q.e)) })),
    sum = (d) => L.reduce((s, x) => s + (x.d === d ? x.f.n : 0), 0);
  return L.filter(({ d, f }) => f.dead && (sum(d) < d.hp || sum(d) - f.n >= d.hp));
}
/** Derselbe Stand, wie Seite p ihn sieht, aber mit anderem Verborgenen: Gegner im Nebel fort, Kasse und Zufall anders. */
export function veil(S, p) {
  const { Sim, Rules, UN } = kern(),
    q = 3 - p,
    seen = new Set(Rules.foes(S, p).map((u) => u.id)),
    V = Sim.clone(S);
  V.U = V.U.filter((u) => u.p == p || seen.has(u.id));
  V.fund[q] = 7777;
  V.cp[q] = 0;
  V.rng = (V.rng ^ 0x5a5a5a5a) >>> 0;
  V.nid += 1000;
  // Volle Transporter des Gegners sind hier schon leer (ihre Ladung sieht niemand), leere bekommen welche
  for (const v of [...V.U]) {
    const c = v.p == q && v.in == null && UN[v.k].carry;
    if (c && !S.U.some((u) => u.in === v.id)) for (let i = 0; i < c.n; i++) V.U.push(Sim.unit(V, { k: "T", p: q, c: -1, r: -1, in: v.id }));
  }
  // Wann der Leviathan kommt, sagt das Spiel erst zwei Runden vorher
  if (V.opt.lev && V.rd < V.opt.lev - 2) V.opt.lev += 2;
  if (V.stat) V.stat[q] = Object.fromEntries(Object.keys(V.stat[q]).map((k) => [k, 0]));
  return V;
}

// ---------- Skriptgegner ----------
// Einfache, vorhersehbare Spielweisen, mit denen ein Mensch die KI prüfen würde. Sie sehen nur, was sie dürfen.
//   tanks: Panzersturm auf das HQ · navy: Flotte zuerst · air: Luftwaffe zuerst · turtle: Einigeln am HQ
//   raid: Infanterie im Transporter an allen vorbei ins HQ, der Rest wie tanks
const LIST = {
  tanks: { F: "KMLKJT" },
  navy: { P: "YDQPN", F: "TA" },
  air: { A: "XIXH", F: "TS" },
  turtle: { F: "AWTKS", A: "I" },
  raid: { F: "GLKJT", A: "UH" },
};
export function script(style) {
  const { UN, AT, YARD, Hex, Rules, Sim } = kern();
  if (style == "idle") return () => [];
  if (!LIST[style]) throw new Error("Skriptgegner unbekannt: " + style);

  function attack(S, p) {
    const O = [],
      hp = new Map(),
      en = Rules.foes(S, p);
    for (const u of S.U) {
      if (u.p != p || u.in != null) continue;
      let b = null,
        bs = 0;
      for (const e of en) {
        const f = Rules.fore(S, u, e),
          h = hp.get(e.id) ?? e.hp;
        if (!f || h <= 0) continue;
        const s = (Math.min(f.n, h) * UN[e.k].c) / UN[e.k].hp + (f.n >= h ? 60 : 0) - (f.q * UN[u.k].c) / UN[u.k].hp / 2;
        if (s > bs) {
          bs = s;
          b = [e, h - f.n];
        }
      }
      if (!b) continue;
      hp.set(b[0].id, b[1]);
      O.push({ t: "a", u: u.id, e: b[0].id });
    }
    return O;
  }
  /** Weg jedes Feldes zum nächsten Ziel, ohne Einheiten. */
  function field(S, k, goals) {
    const D = new Float64Array(S.W * S.H).fill(Infinity),
      T = Hex.topo(S.W, S.H),
      q = Hex.heap();
    for (const g of goals) {
      D[g.r * S.W + g.c] = 0;
      q.push(g.r * S.W + g.c, 0);
    }
    while (q.size()) {
      const [i, d] = q.pop();
      if (d > D[i]) continue;
      for (let n = 0; n < T[i].length; n += 2) {
        const j = T[i][n + 1],
          w = d ? Rules.step(S, k, j, i, (T[i][n] + 3) % 6) : 1;
        if (w < 90 && d + w < D[j]) {
          D[j] = d + w;
          q.push(j, D[j]);
        }
      }
    }
    return D;
  }
  function move(S, p) {
    const O = [],
      en = Rules.foes(S, p),
      my = S.U.filter((u) => u.p == p && u.in == null),
      home = S.G.find((t) => t.t == "H" && t.o == p),
      goal = S.G.filter((t) => t.t == "H" && t.o == 3 - p),
      free = S.G.filter((t) => "cFAHL".includes(t.t) && t.o != p),
      wet = S.G.filter((t) => "PO".includes(t.t) && t.o != p),
      close = (l, n) => (style == "turtle" && home ? l.filter((t) => Hex.dist(t, home) <= n) : l),
      busy = new Set(my.flatMap((u) => Rules.cells(S, u))),
      memo = new Map(),
      done = new Set();
    if (style == "raid" && goal.length) {
      const hq = goal[0],
        at = (u) => u.r * S.W + u.c;
      for (const v of my.filter((u) => "GU".includes(u.k))) {
        const crew = Rules.cargo(S, v),
          R = Rules.reach(S, v),
          F = field(S, v.k, goal);
        // Fußvolk in der Nähe steigt zu; erst voll besetzt geht es los
        const near = my
          .filter((u) => UN[u.k].foot && !done.has(u.id) && Hex.dist(u, v) <= UN[u.k].mv)
          .sort((a, b) => Hex.dist(a, v) - Hex.dist(b, v) || a.id - b.id)
          .slice(0, UN[v.k].carry.n - crew.length)
          .map((u) => ({ u, R: Rules.reach(S, u) }))
          .filter((x) => x.R.D[at(v)] <= x.R.lim);
        for (const { u, R } of near) {
          O.push({ t: "m", u: u.id, path: Rules.way(S, R, at(v)), on: v.id });
          done.add(u.id);
        }
        if (near.length || !crew.length) {
          if (crew.length || near.length) done.add(v.id);
          continue;
        }
        done.add(v.id);
        let b = at(v);
        R.D.forEach((x, i) => {
          if (x <= R.lim && !busy.has(i) && Rules.stand(S, v, i) && F[i] < F[b]) b = i;
        });
        if (b != at(v)) O.push({ t: "m", u: v.id, path: Rules.way(S, R, b) });
        busy.delete(at(v));
        busy.add(b);
        const to = { c: b % S.W, r: (b / S.W) | 0 };
        if (Hex.dist(to, hq) > 3) continue;
        const out = Hex.nb(S.W, S.H, to.c, to.r).sort((x, y) => Hex.dist({ c: x[0], r: x[1] }, hq) - Hex.dist({ c: y[0], r: y[1] }, hq));
        for (const u of crew) {
          const n = out.findIndex(([c, r]) => !busy.has(r * S.W + c) && Rules.step(S, u.k, b, r * S.W + c, 0) < 90);
          if (n < 0) break;
          const [[c, r]] = out.splice(n, 1);
          busy.add(r * S.W + c);
          O.push({ t: "u", u: v.id, id: u.id, c, r });
        }
      }
    }
    for (const u of my) {
      if (done.has(u.id)) continue;
      const d = UN[u.k];
      let to = close(en.filter((e) => AT(u.k, e.k)), 7),
        tag = "e";
      if (d.cap && style == "raid" && goal.length && Hex.dist(u, goal[0]) <= 6) [to, tag] = [goal, "h"];
      else if (d.cap && close(free, 9).length) [to, tag] = [close(free, 9), "c"];
      else if (d.pio && wet.length) [to, tag] = [wet, "w"];
      else if ((style == "tanks" || style == "raid") && d.land && goal.length) [to, tag] = [goal, "h"];
      else if (!to.length) [to, tag] = [style == "turtle" ? (home ? [home] : []) : goal, "h"];
      if (!to.length) continue;
      const key = tag + (tag == "e" ? u.k : d.mc);
      if (!memo.has(key)) memo.set(key, field(S, u.k, to));
      const F = memo.get(key),
        R = Rules.reach(S, u),
        i0 = u.r * S.W + u.c,
        yard = (i) => YARD[S.G[i].t] && S.G[i].o == p;
      let b = i0,
        bs = F[i0] + (yard(i0) ? 50 : 0);
      R.D.forEach((x, i) => {
        if (x > R.lim || busy.has(i) || !Rules.stand(S, u, i)) return;
        const s = F[i] + (yard(i) ? 50 : 0);
        if (s < bs) {
          bs = s;
          b = i;
        }
      });
      if (b == i0) continue;
      busy.delete(i0);
      busy.add(b);
      O.push({ t: "m", u: u.id, path: Rules.way(S, R, b) });
    }
    // Bauen reihum nach der Liste; Eroberer zuerst, solange es etwas zu holen gibt
    let cash = S.fund[p],
      men = my.filter((u) => UN[u.k].cap).length;
    for (const t of S.G) {
      const l = LIST[style][t.t];
      if (!l || t.o != p || busy.has(t.r * S.W + t.c)) continue;
      const can = Rules.yard(S, t, p).filter((k) => Rules.price(S, p, k) <= cash),
        want = t.t == "F" && men < Math.min(5, free.length) ? "T" : l[(S.rd + t.c + t.r) % l.length],
        k = can.includes(want) ? want : [...l].find((k) => can.includes(k));
      if (!k) continue;
      cash -= Rules.price(S, p, k);
      if (UN[k].cap) men++;
      O.push({ t: "b", k, c: t.c, r: t.r });
    }
    return O;
  }
  return (S, p) => Sim.check(S, p, S.mp == p ? move(S, p) : attack(S, p));
}

// ---------- Auswertung ----------
/** Bilanz aus Sicht eines Spielers. R: Ergebnisse, side: (Nummer) => 1 oder 2. Unentschieden zählen halb. */
export function tally(R, side) {
  const x = { n: R.length, win: 0, loss: 0, draw: 0, open: 0 };
  R.forEach((r, i) => {
    if (!r.over) x.open++;
    else if (r.over == 3) x.draw++;
    else if (r.over == side(i)) x.win++;
    else x.loss++;
  });
  x.q = (x.win + (x.draw + x.open) / 2) / Math.max(1, x.n);
  x.e = 1.96 * Math.sqrt((x.q * (1 - x.q)) / Math.max(1, x.n));
  return x;
}
/** Rundenzahl an den angegebenen Stellen der Verteilung; offene Partien zählen als länger. */
export function span(R, at = [0.1, 0.5, 0.9]) {
  const l = R.map((r) => (r.over ? r.rd : 999)).sort((a, b) => a - b);
  return at.map((x) => l[Math.min(l.length - 1, Math.floor(l.length * x))]);
}
