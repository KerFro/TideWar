// Prüft den Spielablauf ohne Browser: Auswahl, Befehle, Runden, Abspielen, Online, Wiederholung. Zu zweit an einem Gerät:
// duo.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { core, essence, rng } from "./lib/core.mjs";
import { chaos } from "./lib/fuzz.mjs";
import { caught, vain } from "./lib/league.mjs";

const load = () => core(["play"], ["Game"]);
const C = load();
const { Sim, Maps, Rules, Plan, UN, CO, Hex } = C;

const board = (rows, o = {}) => ({ M: Maps.parse({ n: "Test", rows, flats: false, ...o }), opt: { wx: 0, drops: 0, tide: 0, ...o } });
const meadow = (w = 12, h = 8) => Array.from({ length: h }, () => ".".repeat(w));
const add = (S, k, p, c, r, more = {}) => {
  const u = { id: S.nid++, k, p, c, r, hp: UN[k].hp, x: 0, dig: 0, f: 0, ...more };
  S.U.push(u);
  Rules.touch(S);
  return u;
};
const tick = () => new Promise((r) => setTimeout(r));
/** Wartet, bis die Partie in einer der Phasen ist. */
async function until(G, ...ph) {
  for (let i = 0; i < 4000; i++) {
    if (ph.includes(G.phase)) return G.phase;
    await tick();
  }
  throw new Error("Phase nie erreicht: " + ph + ", ist " + G.phase);
}
/** Kleine Lage ohne KI-Zutun: Spieler 1 am Zug, Gegner tut nichts. */
function lab(units, o = {}) {
  const { Game } = load(),
    b = board(meadow(), o),
    S = Sim.create(b.M, b.opt);
  S.fund = [0, 1000, 1000];
  S.cp = [0, 12, 12];
  if (o.co) S.co = [0, ...o.co];
  const u = units(S);
  if (o.mp) S.mp = o.mp;
  Rules.touch(S);
  Game.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
  return { Game, u, S: Game.S };
}

test("Was ein Feld verspricht, geschieht beim Antippen: ziehen, einsteigen, angreifen oder nichts davon", async () => {
  const f = rng(5),
    rnd = (k) => (f() * k) | 0,
    n = { m: 0, on: 0, a: 0, no: 0, leaving: 0 };
  for (const k of [0, 1, 2])
    for (const me of [1, 2]) {
      const { Game: G } = load(),
        S0 = Sim.create(Maps.classic(k), { seed: 7 + k, wx: 0 });
      // Ein paar Runden vom Stab gespielt, dann stehen sich beide gegenüber. Neben jedem Transporter wartet noch jemand
      while (S0.rd < 5 || S0.mp != me) Sim.step(S0, Object.fromEntries([1, 2].map((p) => [p, Plan.fix(S0, p, C.AI.plan(S0, p, 3, {}))])));
      for (const v of [add(S0, "G", 1, 0, 0), add(S0, "G", 2, 0, 0), ...S0.U.filter((u) => UN[u.k].carry && u.in == null)]) {
        const free = (q) => S0.G.filter((t) => t.t == "." && !Rules.at(S0, t.c, t.r) && q(t)).sort((a, b) => Hex.dist(a, { c: S0.W / 2, r: S0.H / 2 }) - Hex.dist(b, { c: S0.W / 2, r: S0.H / 2 }))[0];
        if (!v.c && !v.r) Object.assign(v, (({ c, r }) => ({ c, r }))(free(() => true)));
        Rules.touch(S0);
        const t = free((t) => Hex.dist(t, v) == 1);
        if (t) add(S0, "T", v.p, t.c, t.r);
      }
      if (me == 2 && !S0.over) S0.mp = 1; // Seite 2 greift an, Seite 1 zieht
      Rules.touch(S0);
      G.start({ mode: "net", S: S0, me, link: { swap: async () => [] } });
      await until(G, "plan");
      const S = G.S;
      // Infanterie steht neben Transportern, die meisten davon mit einem Zugbefehl
      G.advise(1);
      for (const u of S.U.filter((u) => u.p == me && u.in == null)) {
        const q = G.orderOf(u);
        if (q && !UN[u.k].carry) G.drop(u);
        for (let i = 0; i < 14; i++) {
          G.cancel();
          G.click(u.c, u.r);
          if (!G.sel || !G.sel.u || G.sel.u.id !== u.id) break;
          const { go, on, tg } = G.sel,
            l = [...go.keys(), ...on.keys(), ...on.keys(), ...tg.map((e) => e.r * S.W + e.c)],
            x = i < 12 && l.length ? l[rnd(l.length)] : rnd(S.W * S.H),
            [c, r] = [x % S.W, (x / S.W) | 0];
          if (c == u.c && r == u.r) continue;
          const { move, fore } = G.look(c, r),
            was = JSON.stringify(G.l);
          G.click(c, r);
          const a = G.orderOf(u),
            what = `Karte ${k}, Seite ${me}, ${u.k} auf ${c},${r}`;
          if (move) {
            assert.deepEqual([a.t, a.on, a.path], ["m", move.on, move.path], what);
            n[move.on != null ? "on" : "m"]++;
            if (move.on != null && go.has(x)) n.leaving++; // Der Transporter macht sein Feld frei
          } else if (fore) {
            assert.deepEqual([a.t, Rules.byId(S, a.e).c, Rules.byId(S, a.e).r], ["a", c, r], what);
            n.a++;
          } else {
            assert.equal(JSON.stringify(G.l), was, what);
            n.no++;
          }
          if (JSON.stringify(G.l) != was) G.undo();
        }
      }
    }
  assert.ok(n.m > 200 && n.on > 20 && n.a > 5 && n.no > 40 && n.leaving > 0, JSON.stringify(n));
});

test("Auswählen, ziehen, rückgängig, wiederholen", async () => {
  const { Game: G } = lab((S) => [add(S, "K", 1, 3, 3), add(S, "T", 1, 5, 3), add(S, "K", 2, 10, 6)]);
  await until(G, "plan");
  G.click(3, 3);
  assert.equal(G.sel.u.k, "K");
  assert.ok(G.sel.go.size > 10);
  G.hover(5, 4);
  let m = G.marks();
  assert.equal(m.hovKind, 1);
  assert.ok(m.lines.some((l) => l.hint));
  G.click(5, 4);
  assert.equal(G.sel, null);
  assert.equal(G.l.length, 1);
  m = G.marks();
  assert.deepEqual(m.ghosts.map((g) => [g.k, g.c, g.r]), [["K", 5, 4]]);
  // Ein zweiter Zug auf dasselbe Feld ist nicht möglich
  G.click(5, 3);
  assert.equal(G.sel.u.k, "T");
  assert.ok(!G.sel.go.has(4 * G.S.W + 5));
  G.cancel();
  G.undo();
  assert.equal(G.l.length, 0);
  assert.ok(G.canRedo());
  G.redo();
  assert.equal(G.l.length, 1);
  // Neuer Zug ersetzt den alten
  G.click(3, 3);
  G.click(4, 3);
  assert.equal(G.l.length, 1);
  assert.deepEqual(G.l[0].path.at(-1), [4, 3]);
  assert.equal(G.idle().length, 1);
  G.next();
  assert.equal(G.sel.u.k, "T");
  assert.ok(G.end());
  await until(G, "plan");
  assert.equal(G.S.rd, 2);
  assert.equal(Rules.at(G.S, 4, 3).k, "K");
});
test("Angreifen: Vorschau, Bestätigung beim Tippen, gemeinsames Feuer über den Gegner", async () => {
  const { Game: G } = lab(
    (S) => [add(S, "K", 1, 4, 3), add(S, "L", 1, 6, 3), add(S, "K", 2, 5, 3), add(S, "T", 2, 9, 6)],
    { mp: 2 },
  );
  await until(G, "plan");
  assert.equal(G.role(), "A");
  G.click(4, 3);
  assert.equal(G.sel.tg.length, 1);
  G.hover(5, 3);
  const h = G.look(5, 3);
  assert.ok(h.fore.n > 0 && h.fore.rest == h.fore.had - h.fore.n);
  assert.equal(G.marks().hovKind, 2);
  // Touch: erst zielen, dann bestätigen
  G.click(5, 3, { touch: 1 });
  assert.equal(G.l.length, 0);
  assert.equal(G.sel.aim, Rules.at(G.S, 5, 3).id);
  G.click(5, 3, { touch: 1 });
  assert.equal(G.l.length, 1);
  // Gegner anklicken, dann die zweite Einheit
  G.click(5, 3);
  assert.equal(G.sel.foe, 1);
  assert.equal(G.sel.by.length, 2);
  G.click(6, 3);
  assert.equal(G.l.length, 2);
  assert.ok(G.sel.foe, "Gegner bleibt gewählt");
  const f = G.fore(Rules.at(G.S, 6, 3), Rules.at(G.S, 5, 3));
  assert.ok(f.had < 10, "Vorschau rechnet den ersten Angriff ein");
  G.click(6, 3);
  assert.equal(G.l.length, 1, "nochmal klicken nimmt den Angriff zurück");
  G.end();
  await until(G, "plan");
  assert.ok(Rules.at(G.S, 5, 3).hp < 10);
});
test("Angreifen: Geschossen wird in der Reihenfolge der Befehle, und die Vorschau sagt, wer nur in Reserve steht", async () => {
  const { Game: G, u } = lab((S) => [add(S, "K", 1, 4, 3), add(S, "L", 1, 6, 3), add(S, "A", 1, 5, 6), add(S, "K", 2, 5, 3), add(S, "T", 2, 9, 6)], { mp: 2 });
  await until(G, "plan");
  const [a, b, c, d] = u.map((x) => Rules.byId(G.S, x.id)),
    at = (x) => G.fore(x, d),
    lines = () => Object.fromEntries(G.marks().lines.map((l) => [l.id, !!l.spare]));
  d.hp = at(a).n; // Der erste Panzer genügt gerade eben
  Rules.touch(G.S);
  G.put({ t: "a", u: a.id, e: d.id });
  const f = at(b);
  assert.deepEqual([f.idle, f.n, f.q, f.had, f.rest, f.self, f.dead, f.kill], [true, 0, 0, 0, 0, 10, false, false], "Schon vor dem Befehl steht fest: nur Reserve");
  G.put({ t: "a", u: b.id, e: d.id });
  G.put({ t: "a", u: c.id, e: d.id });
  assert.deepEqual(lines(), { [a.id]: false, [b.id]: true, [c.id]: true });
  assert.ok(at(a).kill && at(a).had == d.hp && !at(a).idle, "Wer zuerst dran ist, sieht das unverletzte Ziel");
  assert.ok(at(b).idle && at(c).idle);
  // Nimmt der Erste seinen Befehl zurück, rücken die anderen nach
  G.drop(a);
  assert.ok(!at(b).idle && at(b).n > 0 && at(b).q > 0);
  G.put({ t: "a", u: a.id, e: d.id });
  assert.deepEqual(G.l.map((q) => q.u), [b.id, c.id, a.id], "Wer neu befohlen wird, kommt zuletzt");
  const say = [a, b, c].map((x) => [x.id, at(x)]),
    E = [];
  G.on("ev", (e) => E.push(e));
  G.end();
  await until(G, "plan");
  for (const [id, f] of say) {
    const x = E.find((e) => e.e == "fight" && e.a === id),
      z = E.find((e) => e.e == "fizzle" && e.id === id);
    assert.equal(!!z, !!f.idle);
    assert.equal(!x, !!f.idle);
    if (x) assert.deepEqual([x.n, x.q, x.hd, x.ha], [f.n, f.q, f.rest, f.self]);
    assert.equal(Rules.byId(G.S, id).hp, f.self);
  }
  assert.ok(say.some(([, f]) => f.idle) && !Rules.byId(G.S, d.id));
});
test("Angreifen: Derselbe Angriff noch einmal bestätigt ändert nichts, auch nicht, wer zuerst schießt", async () => {
  const { Game: G, u } = lab((S) => [add(S, "T", 1, 4, 3), add(S, "M", 1, 5, 2), add(S, "L", 2, 5, 3, { hp: 4 }), add(S, "K", 2, 4, 2)], { mp: 2 });
  await until(G, "plan");
  const [a, b, d, e] = u.map((x) => Rules.byId(G.S, x.id)),
    hit = (x, y, touch) => {
      G.cancel();
      G.click(x.c, x.r);
      for (let i = 0; i < (touch ? 2 : 1); i++) G.click(y.c, y.r, { touch });
      assert.equal(G.sel, null);
    };
  hit(a, d), hit(b, d);
  const l = [...G.l],
    see = () => [a, b].map((x) => G.fore(x, d)),
    was = see();
  assert.deepEqual(l.map((q) => [q.u, q.e]), [[a.id, d.id], [b.id, d.id]]);
  for (const touch of [0, 1]) {
    hit(a, d, touch);
    assert.deepEqual([G.l, see()], [l, was]);
  }
  G.undo();
  assert.deepEqual(G.l, [l[0]], "… also gibt es auch nichts zurückzunehmen");
  G.redo();
  // Ein anderes Ziel ist ein neuer Befehl, und der kommt zuletzt
  hit(a, e);
  assert.deepEqual(G.l.map((q) => [q.u, q.e]), [[b.id, d.id], [a.id, e.id]]);
});
test("Angreifen: Der Kommandeursbefehl wirkt vor allen Schüssen, und die Vorschau weiß das, egal wann er kam", async () => {
  const { Game: G, u } = lab((S) => [add(S, "K", 1, 4, 3), add(S, "L", 1, 6, 3), add(S, "K", 2, 5, 3), add(S, "T", 2, 9, 6)], { mp: 2, co: ["brandt", "holt"] });
  await until(G, "plan");
  const [a, b, d] = u.map((x) => Rules.byId(G.S, x.id)),
    fire = () => [a, b].forEach((x) => G.put({ t: "a", u: x.id, e: d.id })),
    barrage = () => (G.power(2), G.click(d.c, d.r)),
    see = () => [a, b].map((x) => G.fore(x, d));
  fire();
  assert.equal(see()[0].had, 10);
  barrage();
  assert.deepEqual(G.l.map((q) => q.t), ["a", "a", "p"]);
  const late = see();
  assert.equal(late[0].had, 7, "Sperrfeuer kostet drei Punkte");
  G.clear();
  barrage();
  fire();
  assert.deepEqual([G.l.map((q) => q.t), see()], [["p", "a", "a"], late]);
});
test("Angreifen: Was die Vorschau verspricht, geschieht, in beliebigen Lagen und mit Befehlen in beliebiger Reihenfolge", async () => {
  const f = rng(11),
    rnd = (n) => (f() * n) | 0,
    kinds = Object.keys(UN).filter((k) => UN[k].land && !UN[k].big && UN[k].mc != "none" && UN[k].hp),
    cos = Object.keys(CO),
    n = { a: 0, idle: 0, late: 0 },
    { Game: G } = load();
  for (let b = 0; b < 300; b++) {
    const M = Maps.parse({ n: "T", rows: Array.from({ length: 9 }, () => Array.from({ length: 12 }, () => ".....ffmm"[rnd(9)]).join("")), flats: false }),
      S = Sim.create(M, { wx: 0, drops: 0, tide: 0 });
    Object.assign(S, { co: [0, cos[rnd(cos.length)], cos[rnd(cos.length)]], cp: [0, 12, 12], fund: [0, 500, 500], mp: 2 });
    for (let i = 0; i < 16; i++) {
      const [c, r, k] = [2 + rnd(8), 1 + rnd(7), kinds[rnd(kinds.length)]];
      if (!Rules.at(S, c, r)) add(S, k, i % 2 ? 1 : 2, c, r, { hp: 1 + rnd(UN[k].hp), x: rnd(4) });
    }
    G.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
    await until(G, "plan");
    const mine = G.S.U.filter((u) => u.p == 1).sort(() => f() - 0.5),
      when = rnd(mine.length + 1);
    for (let i = 0; i <= mine.length; i++) {
      if (i == when) {
        const [w, t] = [rnd(3), G.S.G[rnd(G.S.G.length)]];
        G.power(w);
        if (G.sel && G.sel.pw != null) for (let j = 0; j < 2 && G.sel; j++) G.click(t.c, t.r);
      }
      G.cancel();
      if (i == mine.length) break;
      G.click(mine[i].c, mine[i].r);
      const l = G.sel && G.sel.u && [...G.sel.tg].sort((x, y) => x.hp - y.hp); // Gern alle auf dasselbe Ziel
      if (l && l.length) ((d) => G.click(d.c, d.r))(l[f() < 0.7 ? 0 : rnd(l.length)]);
    }
    const p = G.l.findIndex((q) => q.t == "p"),
      say = G.l.flatMap((q, i) => (q.t == "a" ? [[q, G.fore(Rules.byId(G.S, q.u), Rules.byId(G.S, q.e)), p > i]] : [])),
      E = Sim.step(Sim.clone(G.S), { 1: structuredClone(G.l), 2: [] });
    for (const [q, v, late] of say) {
      const x = E.find((e) => (e.e == "fight" && e.a === q.u) || (e.e == "fizzle" && e.id === q.u)),
        text = `Lage ${b}: ${JSON.stringify([q, v, x])}`;
      n.a++;
      if (late) n.late++;
      if (v.idle) n.idle++, assert.equal(x.why, "down", text);
      else assert.deepEqual([x.n, x.q, x.D && x.D.hp, x.hd], [v.n, v.q, v.had, v.rest], text);
    }
    G.quit();
  }
  assert.ok(n.a > 900 && n.idle > 30 && n.late > 200, JSON.stringify(n));
});
test("Angreifen in einer alten Partie: Die Vorschau rechnet nach den Regeln, unter denen sie begann", async () => {
  const { Game: G, u } = lab((S) => [add(S, "K", 1, 4, 3), add(S, "L", 1, 6, 3), add(S, "K", 2, 5, 3), add(S, "T", 2, 9, 6)], { mp: 2, v: 3 });
  await until(G, "plan");
  assert.equal(G.S.v, 3);
  const [a, b, d] = u.map((x) => Rules.byId(G.S, x.id));
  d.hp = 1;
  Rules.touch(G.S);
  G.put({ t: "a", u: a.id, e: d.id });
  G.put({ t: "a", u: b.id, e: d.id });
  const f = G.fore(b, d);
  assert.ok(!f.idle && f.n > 0 && f.q > 0 && f.had <= 0);
  assert.ok(G.marks().lines.every((l) => !l.spare));
  G.end();
  await until(G, "plan");
  assert.equal(Rules.byId(G.S, b.id).hp, f.self, "Damals gab es noch Gegenfeuer");
});
test("Takte: Fällt das Ziel, heißt es im selben Augenblick, wer nicht mehr schießt", () => {
  const { beats } = load().Game,
    S = Sim.create(board(meadow()).M, board(meadow()).opt),
    d = add(S, "K", 1, 5, 3, { hp: 1 });
  add(S, "K", 1, 8, 6);
  const A = [[4, 3], [6, 3], [5, 2], [5, 4]].map(([c, r]) => add(S, "L", 2, c, r)),
    ev = Sim.step(S, { 1: [], 2: A.map((a) => ({ t: "a", u: a.id, e: d.id })) }),
    B = beats(ev).filter((b) => b.some((e) => "fight die fizzle".includes(e.e)));
  assert.deepEqual(B.map((b) => b.filter((e) => "fight die fizzle".includes(e.e)).map((e) => e.e)), [["fight"], ["die", "fizzle", "fizzle", "fizzle"]]);
});
test("Bauen: auswählen, tauschen, abbestellen, zu teuer", async () => {
  const rows = meadow();
  rows[2] = "..F.........";
  const b = board(rows, { wx: 0 }),
    { Game: G } = load(),
    S = Sim.create(b.M, b.opt),
    t = Rules.tile(S, 2, 2);
  t.o = 1;
  S.fund[1] = 320;
  add(S, "T", 1, 6, 6);
  add(S, "T", 2, 9, 6);
  Rules.touch(S);
  const msg = [];
  G.on("toast", (m, k) => msg.push(k));
  G.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
  await until(G, "plan");
  G.click(2, 2);
  assert.ok(G.sel.site && G.sel.list.includes("T") && !G.sel.list.includes("P"));
  assert.ok(G.build("K"));
  assert.equal(G.funds(), 20);
  assert.equal(G.marks().ghosts.filter((g) => g.build).length, 1);
  assert.equal(G.build("M"), false);
  assert.deepEqual(msg, ["no"]);
  assert.ok(G.build("T"));
  assert.equal(G.funds(), 220);
  assert.ok(G.build("T"), "derselbe Auftrag nochmal bestellt ab");
  assert.equal(G.l.length, 0);
});
test("Transport: einsteigen, ausladen", async () => {
  const { Game: G, u } = lab((S) => {
    const g = add(S, "G", 1, 3, 3),
      a = add(S, "T", 1, 4, 3),
      b = add(S, "T", 1, -1, -1, { in: g.id });
    add(S, "K", 2, 10, 6);
    return { g, a, b };
  });
  await until(G, "plan");
  G.click(4, 3);
  assert.equal(G.sel.on.size, 1);
  G.click(3, 3);
  assert.equal(G.l[0].on, u.g.id);
  const v = Rules.byId(G.S, u.g.id);
  G.unload(v, u.b.id);
  assert.ok(G.sel.at.length);
  const [c, r] = G.sel.at[0];
  G.click(c, r);
  assert.ok(G.l.some((q) => q.t == "u"));
  assert.ok(G.marks().lines.some((l) => l.kind == "unload"));
  G.end();
  await until(G, "plan");
  assert.equal(Rules.byId(G.S, u.a.id).in, u.g.id);
  assert.equal(Rules.byId(G.S, u.b.id).in, undefined);
});
test("Transport: Wer Leute an Bord hat, bleibt nach dem Fahrbefehl gewählt; fährt er anderswohin, sagt das Spiel, wer an Bord bleibt", async () => {
  const { Game: G, u } = lab((S) => {
    const g = add(S, "G", 1, 3, 3),
      t = add(S, "T", 1, -1, -1, { in: g.id }),
      h = add(S, "T", 1, 4, 3),
      e = add(S, "G", 1, 0, 0);
    add(S, "K", 2, 11, 7);
    return { g, t, h, e };
  });
  const said = [];
  G.on("toast", (x) => said.push(x));
  await until(G, "plan");
  const v = () => Rules.byId(G.S, u.g.id),
    at = (c, r) => G.click(c, r);
  // Fahren: Er bleibt gewählt, damit der nächste Griff „Unload“ sein kann
  at(3, 3);
  at(6, 4);
  assert.equal(G.sel && G.sel.u.id, u.g.id);
  G.unload(v(), u.t.id);
  assert.ok(G.sel.at.length, "Ausladen am Ziel der Fahrt");
  assert.ok(G.sel.at.every(([c, r]) => Hex.dist({ c, r }, { c: 6, r: 4 }) == 1), "die Felder liegen am Ziel, nicht am Start");
  at(...G.sel.at[0]);
  assert.equal(G.l.length, 2);
  assert.deepEqual(said, []);
  // Anderes Ziel: Das Ausladen fällt weg, und das bleibt nicht unbemerkt
  at(5, 1);
  assert.deepEqual(
    G.l.map((q) => q.t),
    ["m"],
  );
  assert.deepEqual(said, ["The trooper stays aboard. Choose again who goes ashore at the new place."]);
  assert.equal(G.sel && G.sel.u.id, u.g.id);
  // Zwei an Bord, einer davon steigt erst in dieser Runde ein: Beide lassen sich ausladen, beide werden gemeldet
  G.cancel();
  G.clear();
  said.length = 0;
  at(4, 3);
  at(3, 3);
  assert.equal(G.l[0].on, u.g.id);
  at(3, 3);
  at(6, 4);
  for (const id of [u.t.id, u.h.id]) {
    G.unload(v(), id);
    at(...G.sel.at[0]);
  }
  assert.equal(G.l.filter((q) => q.t == "u").length, 2);
  assert.deepEqual(said, []);
  at(6, 2);
  assert.deepEqual(said, ["They stay aboard. Choose again who goes ashore at the new place."]);
  assert.equal(G.l.filter((q) => q.on != null).length, 1, "eingestiegen wird trotzdem");
  // Dieselbe Einheit noch einmal ausladen ersetzt nur und braucht keine Meldung; ohne Ladung bleibt nichts gewählt
  said.length = 0;
  G.unload(v(), u.t.id);
  at(...G.sel.at[0]);
  G.unload(v(), u.t.id);
  at(...G.sel.at.at(-1));
  assert.deepEqual(said, []);
  at(0, 0);
  at(1, 1);
  assert.equal(G.sel, null);
  G.quit();
});

test("Kommandeursbefehle: sofort, mit Ziel, falsche Rolle, zurücknehmen", async () => {
  const { Game: G } = lab((S) => [add(S, "K", 1, 4, 3), add(S, "K", 2, 6, 3, { hp: 4 }), add(S, "K", 2, 11, 7)], { co: ["nyx", "stahl"] });
  await until(G, "plan");
  assert.ok(G.power(0));
  assert.equal(G.l.length, 1);
  assert.ok(G.power(0));
  assert.equal(G.l.length, 0);
  assert.ok(G.power(2));
  assert.equal(G.sel.pw, 2);
  G.click(4, 3);
  assert.equal(G.l.length, 0, "eigene Einheit ist kein Ziel");
  G.click(6, 3);
  assert.deepEqual(G.l.map((q) => [q.t, q.i, q.c, q.r]), [["p", 2, 6, 3]]);
  G.end();
  await until(G, "plan");
  assert.equal(Rules.at(G.S, 6, 3).p, 1, "übergelaufen");
});
test("Kommandeursbefehle: Wer keinen Kommandeur hat, bekommt auf jede Frage danach eine leere Antwort", async () => {
  const { Game: G, Campaign } = load(),
    { M, opt } = Campaign.get("light").make({});
  G.start({ mode: "camp", M, opt, lvl: 1, mis: "light" });
  await until(G, "plan");
  assert.ok(!CO[G.S.co[1]], "die erste Mission beginnt ohne Kommandeur");
  for (const i of [0, 1, 2]) {
    assert.deepEqual(G.risk(i), { flood: 0, aground: 0 });
    assert.equal(G.power(i), false);
  }
  assert.equal(G.l.length, 0);
  G.quit();
});

test("Warnungen: Flut, Auflaufen, Belagerung", async () => {
  const { Game } = load(),
    b = board(["HH..bbbb....", "....~~~~....", "....dddd....", "............"].map((x) => x.replace("HH", "H.")), { tide: 1 }),
    S = Sim.create(b.M, { ...b.opt, tide: 1, tides: { intro: [[0, 2]], loop: [[1, 4], [-1, 4]] } });
  S.G[0].o = 1;
  add(S, "K", 1, 5, 0);
  add(S, "T", 2, 11, 3);
  const e = add(S, "T", 2, 0, 0);
  S.siege[1] = { id: e.id, rd: 1 };
  Rules.touch(S);
  Game.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
  await until(Game, "plan");
  assert.deepEqual(Game.alerts().map((a) => a.k), ["siege", "flood"]);
});
test("Warnungen rechnen einen schon eingeplanten Gezeitenbefehl mit", async () => {
  const at = async (i) => {
    const { Game } = load(),
      b = board(["H...bbbb....", "....~~~~....", "....dddd....", "............"], { tide: 1 }),
      S = Sim.create(b.M, { ...b.opt, tide: 1, tides: { intro: [], loop: [[0, 9], [1, 2]] }, co: ["holt", "stahl"], cp: [12, 12] });
    S.G[0].o = 1;
    add(S, "K", 1, 5, 0);
    add(S, "T", 2, 11, 3);
    Rules.touch(S);
    Game.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
    await until(Game, "plan");
    const before = Game.alerts().map((a) => a.k + a.n);
    if (i >= 0) Game.power(i);
    return [before, Game.l.length, Game.alerts().map((a) => a.k + a.n)];
  };
  const i = CO.holt.pw.findIndex((p) => p.fx.some((f) => f.t == "tide" && f.v > 0));
  assert.ok(i >= 0, "Holt kann die Flut rufen");
  assert.deepEqual(await at(i), [[], 1, ["flood0"]], "der Strand steht sofort unter Wasser");
});

test("Takte: jede Reihenfolge ergibt genau den neuen Stand", () => {
  const go = chaos(C),
    { beats } = load().Game;
  let n = 0,
    hoist = 0,
    salvo = 0;
  for (let k = 0; k < 6; k++) {
    const z = rng(k + 91),
      cos = Object.keys(CO),
      S = Sim.create(Maps.classic(k % 5), { seed: k, fog: k % 2, wild: 1, co: [cos[k], cos[5 - k]], cp: [9, 9], fund: [2000, 2000] });
    for (let i = 0; i < 25 && !S.over; i++) {
      const V = Sim.clone(S),
        ev = Sim.step(S, { 1: go(S, 1, z), 2: go(S, 2, z) }),
        B = beats(ev);
      assert.equal(B.reduce((s, b) => s + b.length, 0), ev.length);
      if (B.flat().some((e, j) => e.e != ev[j].e || e.id !== ev[j].id)) hoist++;
      for (const b of B) {
        const ids = b.filter((e) => e.e == "move").map((e) => e.id);
        assert.equal(new Set(ids).size, ids.length);
        // Gleichzeitige Gefechte: höchstens drei, niemand ist zweimal beteiligt, alle nah beieinander
        const f = b.filter((e) => e.e == "fight"),
          who = f.flatMap((e) => [e.a, e.d]);
        assert.equal(new Set(who).size, who.length);
        assert.ok(f.length <= 3);
        if (f.length > 1) {
          salvo++;
          const c = f.flatMap((e) => [e.A.c, e.D.c]);
          assert.ok(Math.max(...c) - Math.min(...c) <= 14);
        }
        for (const e of b) {
          // Beteiligte leben noch, und ihr Zustand vor dem Gefecht stimmt mit der Anzeige überein
          if (e.e == "fight")
            for (const x of [e.A, e.D]) assert.equal(Rules.byId(V, x.id)?.hp, x.hp, `Spiel ${k} Runde ${V.rd}`);
          Sim.apply(V, e);
        }
      }
      assert.deepEqual(essence(V), essence(S), `Spiel ${k} Runde ${V.rd}`);
      n++;
    }
  }
  assert.ok(n > 80 && hoist > 5 && salvo > 5, `${n} Runden, ${hoist} umgeordnet, ${salvo} gleichzeitige Gefechte`);
});

test("Ganze Partie gegen die KI: Anzeige und Stand bleiben gleich, nichts Verborgenes wird gemeldet", async () => {
  for (const fog of [0, 1]) {
    const { Game: G, Rules: R } = load(),
      z = rng(7 + fog),
      M = Maps.classic(fog);
    let leaks = 0,
      evs = 0,
      hidden = 0,
      steps = 0;
    const bad = [];
    G.on("ev", (e, o) => {
      evs++;
      const u = e.id != null && R.byId(G.V, e.id);
      if (!u || u.p != 2 || o.hide) return;
      if (e.e == "move") {
        // Auf jedem Feld ihres Wegs ist sie genau dann zu sehen, wenn sie es dort auch stehend wäre
        if (u.c2 != null) return;
        [[u.c, u.r], ...e.path].forEach(([c, r], k) => {
          if (!k && u.in != null) return;
          const W = Sim.clone(G.V);
          Object.assign(R.byId(W, u.id), { c, r, in: null });
          R.touch(W);
          steps++;
          if ((o.on ? o.on[k] : true) == R.hid(W, R.byId(W, u.id), 1)) bad.push(`${u.k} Runde ${G.V.rd} Feld ${k} von ${e.path.length}`);
        });
        return;
      }
      // Beim Ausladen sitzt die Einheit noch im Transporter; es gilt, ob sie auf ihrem Zielfeld zu sehen wäre
      if (R.hid(G.V, e.e == "unload" ? { ...u, c: e.c, r: e.r, in: null } : u, 1)) leaks++;
    });
    G.on("ev", (e, o) => e.e == "fight" && (o.hA || o.hD) && hidden++);
    G.start({ mode: "ai", M, opt: { seed: 5, fog, co: ["holt", "stahl"] }, me: 1, lvl: 1 });
    for (let i = 0; i < 14 && G.S && !G.S.over; i++) {
      if ((await until(G, "plan", "over")) == "over") break;
      assert.deepEqual(essence(G.V), essence(G.S), "Anzeige nach der Runde");
      // Wild herumklicken darf nie etwas kaputt machen
      for (let k = 0; k < 40; k++) {
        G.hover((z() * G.S.W) | 0, (z() * G.S.H) | 0);
        G.marks();
        G.click((z() * G.S.W) | 0, (z() * G.S.H) | 0, { touch: z() < 0.3 });
        if (G.sel && G.sel.site) G.build(G.sel.list[(z() * G.sel.list.length) | 0]);
        if (z() < 0.1) G.undo();
        if (z() < 0.05) G.redo();
        if (z() < 0.05) G.power((z() * 3) | 0);
        if (z() < 0.3) G.next();
        G.look((z() * G.S.W) | 0, (z() * G.S.H) | 0);
      }
      G.advise();
      assert.equal(Sim.check(G.S, 1, G.l).length, G.l.length, "nur gültige Befehle");
      G.end();
    }
    assert.ok(evs > 100);
    assert.equal(leaks, 0);
    assert.deepEqual(bad, []);
    assert.ok(steps > 40, "geprüfte Wegfelder: " + steps);
    G.quit();
  }
});

/** Alles, was die Seiten zu sehen bekommen, in der Reihenfolge der Vorführung: { "Runde/Seite": [Ereignisse] }, mit „+“ beim
    zweiten Zusehen. */
const watch = (G) => {
  const o = {};
  G.on("ev", (e, x) => {
    const { n, of, ...y } = x,
      k = G.log.length + "/" + G.viewer + (G.encore ? "+" : "");
    (o[k] = o[k] || []).push(JSON.stringify([e, y]));
  });
  return o;
};
/** Dasselbe für die Seite v, aber aus dem Befehlsprotokoll nachgerechnet. */
const book = (G, v, skip = 0, n = 12) => {
  const o = {};
  let k = Math.max(0, G.log.length - skip - n),
    W = null;
  G.recall(
    v,
    (e, x, V) => {
      if (V !== W) (W = V), k++;
      (o[k + "/" + v] = o[k + "/" + v] || []).push(JSON.stringify([e, x]));
    },
    skip,
    n,
  );
  return o;
};

test("Protokoll nach dem Laden: genau das, was zu sehen war, auch gegen die KI im Nebel; ältere Runden fallen weg", async () => {
  for (const fog of [0, 1]) {
    const { Game: G } = load(),
      o = watch(G);
    G.start({ mode: "ai", M: Maps.classic(3), opt: { seed: 14, fog, co: ["okoro", "nyx"] }, lvl: 2 });
    for (let i = 0; i < 6; i++) {
      await until(G, "plan");
      G.advise();
      G.end();
    }
    await until(G, "plan");
    const s = JSON.parse(JSON.stringify(G.save()));
    G.quit();
    G.resume(s);
    await until(G, "plan");
    assert.deepEqual(book(G, 1), o, "Nebel " + fog);
    assert.deepEqual(Object.keys(book(G, 1, 0, 2)), ["5/1", "6/1"]);
    assert.deepEqual(Object.keys(book(G, 1, 1, 2)), ["4/1", "5/1"]);
    assert.equal(G.log.length, 6);
    assert.deepEqual(essence(G.V), essence(G.S));
    G.quit();
  }
});

test("Letzte Runde noch einmal: zeigt dasselbe, kostet keinen Befehl und kein Rückgängig", async () => {
  const { Game: G } = load(),
    o = watch(G),
    f = [];
  G.on("phase", (k) => f.push(k));
  G.start({ mode: "ai", M: Maps.classic(1), opt: { seed: 4, fog: 1 }, lvl: 2 });
  await until(G, "plan");
  assert.equal(await G.rerun(), false, "vor der ersten Runde gibt es nichts zu sehen");
  for (let i = 0; i < 3; i++) {
    G.advise();
    G.end();
    for (let k = 0; k < 4000 && G.S.rd < i + 2; k++) await tick();
    await until(G, "plan");
  }
  G.advise();
  const [q] = G.l,
    l = [...G.l.slice(1)];
  G.remove(q);
  // Einer wartet mit Absicht
  const idle = G.idle();
  if (idle.length) G.hold(idle[0]);
  const calm = G.idle().length,
    want = JSON.stringify(G.save()),
    V = essence(G.V);
  f.length = 0;
  const r = G.rerun();
  assert.equal(G.phase, "play");
  assert.ok(G.encore);
  assert.equal(JSON.stringify(G.save()), want, "Speichern mitten in der Vorführung verliert keinen Befehl");
  assert.equal(await G.rerun(), false, "nicht zweimal zugleich");
  G.end();
  assert.equal(await r, true);
  assert.ok(!G.encore);
  assert.deepEqual(f, ["play", "plan"]);
  assert.ok(o["3/1"].length > 5);
  assert.deepEqual(o["3/1+"], o["3/1"], "dieselbe Runde aus derselben Sicht");
  assert.deepEqual([G.l, G.idle().length, G.viewer, G.S.rd, G.log.length], [l, calm, 1, 4, 3]);
  assert.deepEqual(essence(G.V), V);
  assert.equal(JSON.stringify(G.save()), want);
  if (idle.length) G.undo();
  G.undo();
  assert.equal(G.l.length, l.length + 1, "Rückgängig reicht noch hinter die Vorführung zurück");
  // Nach dem Laden wird sie nachgerechnet und ist dieselbe
  G.resume(JSON.parse(want));
  await until(G, "plan");
  delete o["3/1+"];
  await G.rerun();
  assert.deepEqual(o["3/1+"], o["3/1"]);
  // Und die Partie läuft danach weiter
  G.end();
  for (let k = 0; k < 4000 && G.S.rd < 5; k++) await tick();
  await until(G, "plan");
  assert.equal(G.log.length, 4);
  // Wer mittendrin geht, hört nichts mehr
  const n = f.length;
  G.on("beat", () => G.S && G.encore && G.quit());
  assert.equal(await G.rerun(), false);
  assert.deepEqual(f.slice(n), ["play"]);
  assert.equal(G.S, null);
});

test("Beim Zusehen angeklickt: Die Auswahl ist nur zum Ansehen da und reicht nicht in die nächste Planung", async () => {
  // Wer an einem Gerät neben dem anderen sitzt (duo), sieht jede Runde selbst; die Gegenseite tut hier nichts
  const beside = { turn: async () => {}, swap: async (S, l) => ({ l: [l, []], apart: true }), seen() {} };
  for (const mode of ["ai", "duo"]) {
    const { Game: G } = load(),
      roles = new Set();
    let seen = 0;
    // Bei jedem Takt schaut sich jemand eine eigene Einheit an, wie mit Klick und Zeiger auf der Karte
    G.on("beat", () => {
      const u = G.V.U.find((u) => u.p == 1 && u.in == null);
      G.click(u.c, u.r);
      G.hover(u.c + 1, u.r);
      if (G.sel && G.sel.u) seen++;
      G.marks();
    });
    G.start({ mode, M: Maps.classic(1), opt: { seed: 4 }, lvl: 1, link: mode == "duo" ? beside : null });
    for (let rd = 1; rd <= 4; rd++) {
      await until(G, "plan");
      for (const again of rd > 1 ? [0, 1] : [0]) {
        if (again) assert.equal(await G.rerun(), true);
        const at = `${mode}, Runde ${rd}${again ? ", noch einmal angesehen" : ""}`;
        assert.equal(G.sel, null, at);
        G.marks();
        for (let i = 0; i < G.S.G.length; i++) G.look(i % G.S.W, (i / G.S.W) | 0);
        roles.add(G.role() + again);
      }
      G.advise();
      G.end();
      for (let k = 0; k < 4000 && G.S.rd == rd; k++) await tick();
    }
    G.quit();
    assert.ok(seen > 20, mode + ": oft genug angeklickt");
    assert.deepEqual([...roles].sort(), ["A0", "A1", "M0", "M1"]);
  }
});

test("Wer während der entscheidenden Runde das Fenster schließt, spielt sie noch einmal und gewinnt wieder", async () => {
  // Spieler 1 vernichtet die letzte Einheit der Gegenseite, die keine Basis mehr hat
  const near = (S) => [add(S, "A", 1, 3, 3), add(S, "T", 2, 5, 3, { hp: 1 })],
    copy = (G) => JSON.parse(JSON.stringify(G.save()));
  for (const mode of ["ai", "net"]) {
    const { Game: G } = load(),
      b = board(meadow()),
      S = Sim.create(b.M, b.opt),
      [a, t] = near(S),
      shot = [{ t: "a", u: a.id, e: t.id }],
      over = [],
      saved = {};
    S.mp = S.rd = 2;
    S.fund = [0, 0, 0];
    Rules.touch(S);
    G.on("over", (x) => over.push([x.over, x.rd]));
    G.on("phase", (k) => (saved[k + G.S.over] = copy(G)));
    G.on("after", (e) => e.e == "win" && (saved.win = copy(G)));
    const link = () => {
      const l = { net: {}, swap: async () => [], save: (back) => ({ back }) };
      return l;
    };
    const go = async () => {
      await until(G, "plan");
      if (!G.l.length) G.put(shot[0]);
      G.end();
      await until(G, "over");
    };
    G.start({ mode, S, me: 1, lvl: 1, link: mode == "net" ? link() : null });
    await go();
    assert.deepEqual(over, [[1, 2]], mode);
    // Beim Abspielen und danach, bis jemand das Ergebnis verbucht: immer der Stand davor, mit allen Befehlen
    for (const k of ["play1", "win", "over1"]) {
      const s = saved[k];
      assert.ok(s, mode + " " + k);
      assert.deepEqual([s.S.over, s.S.rd, s.S.U.length, s.log.length, s.l], [0, 2, 2, 0, shot], mode + " " + k);
      if (mode == "net") assert.equal(s.net.back, true, "der Brief der Gegenseite kommt zurück in den Spielstand");
      assert.deepEqual(essence(s.S), essence(s.init));
    }
    over.length = 0;
    const s = saved.play1;
    G.resume(s, mode == "net" ? link() : null);
    await go();
    assert.deepEqual(over, [[1, 2]], mode + " nach dem Laden");
    assert.equal(G.log.length, 1);
    G.quit();
  }
});

test("Online: zwei Geräte bleiben gleich", async () => {
  const A = load().Game,
    B = load().Game,
    box = {},
    wait = {};
  const link = (me) => ({
    swap: (S, p, l) => {
      box[S.rd + "/" + p] = JSON.stringify(l);
      wait[S.rd + "/" + p]?.();
      return new Promise((ok) => {
        const k = S.rd + "/" + (3 - me),
          f = () => ok(JSON.parse(box[k]));
        box[k] ? f() : (wait[k] = f);
      });
    },
  });
  const o = { mode: "net", M: Maps.classic(2), opt: { seed: 11, fog: 1, co: ["okoro", "nyx"] } };
  A.start({ ...o, me: 1, link: link(1) });
  B.start({ ...o, me: 2, link: link(2) });
  for (let i = 0; i < 8; i++) {
    await until(A, "plan", "over");
    await until(B, "plan", "over");
    assert.deepEqual(essence(A.S), essence(B.S), "Runde " + A.S.rd);
    if (A.phase == "over") break;
    A.advise();
    B.advise();
    A.end();
    B.end();
  }
  assert.ok(A.S.rd > 6);
  A.quit();
  B.quit();
});

test("Speichern mitten in der Planung und Wiederholung", async () => {
  const { Game: G } = load();
  G.start({ mode: "ai", M: Maps.classic(1), opt: { seed: 21, co: ["reyes", "brandt"] }, lvl: 1 });
  for (let i = 0; i < 5; i++) {
    await until(G, "plan");
    G.advise();
    if (i == 3) {
      const s = JSON.parse(JSON.stringify(G.save()));
      G.quit();
      assert.equal(G.save(), null);
      G.resume(s);
      await until(G, "plan");
      assert.deepEqual(G.l, s.l, "Befehle bleiben erhalten");
      assert.equal(G.S.rd, 4);
    }
    G.end();
  }
  await until(G, "plan");
  const s = JSON.parse(JSON.stringify(G.save())),
    want = essence(G.S);
  G.quit();
  await G.replay(s);
  assert.equal(G.phase, "over");
  const got = essence(G.S);
  delete got.over;
  delete want.over;
  assert.deepEqual(got, want, "Wiederholung landet beim selben Stand");
});

test("Wiederholung abbrechen: springt ohne Vorführung zum Ende", async () => {
  const { Game: G } = load(),
    n = { ev: 0, over: 0, shown: 0 };
  G.start({ mode: "ai", M: Maps.classic(1), opt: { seed: 21, co: ["reyes", "brandt"] }, lvl: 1 });
  G.finish();
  assert.ok(!G.hurry, "nur in der Wiederholung");
  for (let i = 0; i < 5; i++) {
    await until(G, "plan");
    G.advise();
    G.end();
    for (let k = 0; k < 4000 && G.S.rd < i + 2; k++) await tick();
  }
  await until(G, "plan");
  const s = JSON.parse(JSON.stringify(G.save())),
    want = essence(G.S);
  G.quit();
  // Mitten in der zweiten Runde reicht es; ein Zuhörer, der sich Zeit lässt, hält danach nichts mehr auf
  let slow = 0;
  G.on("ev", () => {
    n.ev++;
    if (G.hurry) slow++;
    if (n.ev == 1) return new Promise((r) => setTimeout(r, 5));
  });
  G.on("beat", () => G.mode == "replay" && G.V.rd == 2 && !G.hurry && G.finish());
  G.on("over", () => n.over++);
  G.on("shown", (V) => (n.shown = V.rd));
  const run = G.replay(s);
  await run;
  assert.deepEqual([G.phase, n.over, G.S.rd], ["over", 1, 6]);
  assert.equal(n.shown, 6, "die Karte zeigt den Endstand");
  const got = essence(G.V);
  delete got.over;
  delete want.over;
  assert.deepEqual(got, want);
  assert.ok(slow > 0, "die angefangene Runde läuft zu Ende");
  const all = book(G, 0);
  assert.ok(n.ev < Object.values(all).flat().length, "die übrigen Runden nicht mehr");
  G.quit();
});

test("Abbrechen während des Abspielens hinterlässt nichts", async () => {
  const { Game: G } = load();
  G.start({ mode: "ai", M: Maps.classic(0), opt: { seed: 2 }, lvl: 1 });
  await until(G, "plan");
  G.advise();
  let quits = 0;
  G.on("ev", () => {
    if (!quits++) G.quit();
  });
  G.end();
  for (let i = 0; i < 30; i++) await tick();
  assert.equal(G.S, null);
  assert.equal(quits, 1);
  G.start({ mode: "ai", M: Maps.classic(0), opt: { seed: 2 }, lvl: 1 });
  await until(G, "plan");
  assert.equal(G.S.rd, 1);
  G.quit();
});

test("Verlassen während der Pause: die alte Partie meldet nichts mehr, auch wenn schon eine neue läuft", async () => {
  const { Game: G } = load(),
    M = Maps.classic(0),
    old = [];
  G.start({ mode: "ai", M, opt: { seed: 3 }, me: 1, lvl: 1 });
  await until(G, "plan");
  const first = G.id;
  let left = false;
  G.on("beat", () => {
    if (!left) G.pause = true;
  });
  // Nach dem Verlassen darf kein Takt mehr kommen, solange die neue Partie erst geplant wird
  G.on("beat ev after shown", (x) => left && G.phase != "play" && old.push(x));
  G.advise();
  G.end();
  for (let i = 0; i < 400 && !G.pause; i++) await tick();
  assert.ok(G.pause, "mitten im Abspielen angehalten");
  await new Promise((r) => setTimeout(r, 80));
  left = true;
  G.quit();
  G.start({ mode: "net", M: Maps.classic(1), opt: { seed: 4 }, me: 1, link: { swap: async () => [] } });
  assert.notEqual(G.id, first);
  await until(G, "plan");
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(old.length, 0, "die alte Partie spielt weiter");
});

test("Fehler eines Zuhörers werden gemeldet, die Partie läuft unverändert weiter", async () => {
  const run = async (bad) => {
    const { Game: G } = load(),
      seen = [];
    let n = 0;
    if (bad) {
      G.on("error", (e) => seen.push(e.message));
      G.on("ev", () => {
        if (++n % 3 == 0) throw new Error("sofort");
        if (n % 3 == 1) return Promise.reject(new Error("später"));
      });
      G.on("beat phase round shown sel orders", () => {
        throw new Error("überall");
      });
    }
    G.on("crash", (e) => assert.fail("abgebrochen: " + e.message));
    G.start({ mode: "ai", M: Maps.classic(0), opt: { seed: 5 }, me: 1, lvl: 1 });
    for (let i = 0; i < 3; i++) {
      await until(G, "plan");
      G.advise();
      G.end();
      await until(G, "play", "wait");
    }
    await until(G, "plan", "over");
    const S = essence(G.S);
    assert.deepEqual(essence(G.V), S);
    G.quit();
    return [S, seen];
  };
  const [a] = await run(false),
    [b, seen] = await run(true);
  assert.deepEqual(b, a);
  for (const k of ["sofort", "später", "überall"]) assert.ok(seen.includes(k), k);
});

test("Ohne Anmeldung für error fliegt ein Fehler weiter: Tests verschlucken nichts", () => {
  const { Game: G } = load();
  G.on("toast", () => {
    throw new Error("laut");
  });
  assert.throws(() => G.toast("x"), /laut/);
});

test("Zeitverläufe: Reihenfolge, Vorspulen, Fehler und Abbruch lassen niemanden warten", async () => {
  const { Tween: T } = core(["tween"], ["Tween"]),
    log = [],
    done = (n) => () => log.push(n);
  let last = 0;
  T.run(1000, (k) => (last = k)).then(done("lang"));
  T.run(100, () => {
    throw new Error("kaputt");
  }).then(done("kaputt"));
  T.wait(200).then(done("warten"));
  T.run(100, null, { wait: 400 }).then(done("später"));
  const say = console.error;
  let told = 0;
  console.error = () => told++;
  T.step(0.05);
  console.error = say;
  await tick();
  assert.deepEqual([log, told], [["kaputt"], 1], "der fehlerhafte endet sofort und einmal gemeldet");
  assert.ok(last > 0.04 && last < 0.06, "die anderen laufen weiter");
  T.step(0.2);
  await tick();
  T.step(0.3);
  await tick();
  assert.deepEqual(log, ["kaputt", "warten", "später"]);
  // Ein großer Schritt beendet alles, auch was erst dabei entsteht, beim nächsten
  T.run(10, (e, k) => k == 1 && T.run(5, null).then(done("Kind")));
  T.step(5);
  await tick();
  T.step(0.01);
  await tick();
  assert.deepEqual(log.slice(3), ["lang", "Kind"]);
  T.run(1e6, null).then(done("abgebrochen"));
  T.clear();
  await tick();
  assert.equal(log.at(-1), "abgebrochen");
  assert.equal(T.n, 0);
});

test("Auftakt einer Mission: Gespräch vor der ersten Planung, nicht nach dem Laden", async () => {
  const { Game: G, Campaign, Sim: Z } = load(),
    m = Campaign.list.find((x) => x.open && x.open.length > 1),
    said = [];
  G.on("ev", (e) => {
    if (e.e != "say") return;
    said.push([G.phase, e.who, e.t]);
    return tick(); // jemand blättert weiter
  });
  const { M, opt } = m.make({});
  G.start({ mode: "camp", M, opt, me: m.me || 1, lvl: 1, mis: m.id });
  await until(G, "plan");
  assert.deepEqual(said, m.open.map((l) => ["play", l.who, l.t]));
  for (const l of m.open) assert.ok(!l.at || (l.at[0] >= 0 && l.at[0] < G.S.W && l.at[1] >= 0 && l.at[1] < G.S.H), "Blickziel auf der Karte");
  // Spielstand laden: niemand erzählt alles noch einmal
  const s = JSON.parse(JSON.stringify(G.save()));
  said.length = 0;
  G.resume(s);
  await until(G, "plan");
  assert.equal(said.length, 0);
  // Mitten im Gespräch gehen: Es bricht ab
  G.start({ mode: "camp", M, opt, me: m.me || 1, lvl: 1, mis: m.id });
  G.quit();
  await tick();
  await tick();
  assert.ok(said.length <= 1, "nach dem Verlassen spricht niemand weiter");
});

/** Partie gegen die KI, in der f(G, raw) jede Planung macht. raw() liefert, was die KI dem Stab zuletzt vorgeschlagen hat. */
async function staff(M, opt, rounds, f) {
  const K = load(),
    G = K.Game,
    plan = K.AI.plan;
  let got = null;
  K.AI.plan = (S, p, lvl, o) => {
    const l = plan(S, p, lvl, o);
    if (o) got = l;
    return l;
  };
  G.start({ mode: "ai", M, opt, me: 1, lvl: 2 });
  for (let n = 0; n < rounds && (await until(G, "plan", "over")) == "plan"; n++) {
    f(G, () => got);
    G.end();
    await tick();
  }
  G.quit();
}
const flat = (x) => JSON.parse(JSON.stringify(x));

test("Der Stab: kein Opfergang, niemand ertrinkt, und kein Vorschlag geht verloren", async () => {
  // Holts Springflut, Reyes' Rückenwind und Stahls Panzerung verführen dazu, sich auf Befehle zu verlassen, die er nie gibt
  let n = 0;
  for (const [i, co] of ["holt", "reyes", "stahl"].entries())
    await staff(Maps.classic(i % 2), { seed: 30 + i, co: [co, "brandt"], cp: [12, 12] }, 14, (G, raw) => {
      G.advise(true);
      const S = flat(G.S),
        l = flat(G.l),
        text = `${co}, Runde ${S.rd}`;
      assert.ok(!l.some((q) => q.t == "p"), text);
      assert.equal(l.length, raw().length, text + ": Vorschlag verloren");
      assert.deepEqual(vain(S, 1, l).map((x) => x.a.k), [], text + ": Opfergang");
      assert.deepEqual(caught(S, 1, l).filter((x) => x.out >= 0).map((x) => x.u.k), [], text + ": vermeidbar im Wasser");
      n++;
    });
  assert.ok(n > 30, n + " Runden");
});
test("Der Stab plant um das herum, was der Spieler schon befohlen hat", async () => {
  const sum = { own: 0, want: 0, lost: 0 };
  for (let i = 0; i < 8; i++) {
    const R = rng(77 + i),
      any = (l) => l[Math.floor(R() * l.length)],
      co = Object.keys(CO)[i % 6];
    await staff(Maps.classic(i % 2), { seed: 50 + i, co: [co, "brandt"], cp: [12, 12], fog: i % 3 == 2 ? 1 : 0 }, 12, (G, raw) => {
      const S = G.S,
        still = new Set(),
        text = `${co}, Saat ${50 + i}, Runde ${S.rd}`;
      if (R() < 0.3) G.put({ t: "p", i: Math.floor(R() * 3) });
      for (let k = 0; k < 5; k++) {
        const u = any(S.U.filter((u) => u.p == 1 && u.in == null));
        if (!u || Plan.find(G.l, u) || still.has(u.id)) continue;
        if (R() < 0.2) {
          G.hold(u);
          still.add(u.id);
        } else if (S.mp == 1) {
          const m = Plan.moves(S, 1, G.l, u),
            on = [...m.on.values()],
            go = [...m.go.values()].filter((w) => w.length);
          if (on.length && R() < 0.5) {
            const o = any(on);
            G.put({ t: "m", u: u.id, path: o.path, on: o.v });
          } else if (go.length) G.put({ t: "m", u: u.id, path: any(go) });
        } else {
          const e = any(Plan.targets(S, 1, G.l, u));
          if (e) G.put({ t: "a", u: u.id, e: e.id });
        }
      }
      if (S.mp == 1)
        for (const t of Plan.sites(S, 1, G.l)) {
          const ks = Rules.yard(S, t, 1).filter((k) => Rules.price(S, 1, k) <= Plan.funds(S, 1, G.l));
          if (ks.length && R() < 0.4) G.put({ t: "b", k: any(ks), c: t.c, r: t.r });
        }
      const own = G.l,
        was = JSON.stringify(S);
      G.advise(true);
      const l = G.l,
        by = new Set(own.flatMap((q) => [q.u, q.id]));
      assert.equal(JSON.stringify(S), was, text + ": Der Stand bleibt unberührt");
      assert.ok(own.every((q) => l.includes(q)), text + ": Befehl des Spielers verdrängt");
      assert.ok([...still].every((id) => !Plan.find(l, { id })), text + ": Wer warten soll, wartet");
      assert.deepEqual(Sim.check(S, 1, l).length, l.length, text);
      sum.own += own.length;
      sum.want += raw().length;
      sum.lost += raw().filter((q) => !l.includes(q)).length;
      const wet = caught(flat(S), 1, flat(l)).filter((x) => x.out >= 0 && !by.has(x.u.id) && !still.has(x.u.id));
      assert.deepEqual(wet.map((x) => x.u.k), [], text + ": vermeidbar im Wasser");
      assert.deepEqual(vain(flat(S), 1, flat(l)).filter((x) => !by.has(x.a.id)).map((x) => x.a.k), [], text + ": Opfergang");
    });
  }
  assert.ok(sum.own > 200 && sum.want > 500, JSON.stringify(sum));
  assert.ok(sum.lost <= sum.want / 200, "Vorschläge gehen verloren: " + JSON.stringify(sum));
});
test("Der Stab: weiter mit Rückenwind, gemeinsam auf ein Ziel", async () => {
  // Ein geplanter Kommandeursbefehl zählt mit: So erreicht die Infanterie die freie Stadt schon in dieser Runde
  const { Game: G } = lab(
    (S) => {
      Object.assign(S.G[3 * S.W + 5], { t: "c", o: 0 });
      return [add(S, "T", 1, 1, 3), add(S, "T", 2, 11, 7)];
    },
    { co: ["reyes", "stahl"] },
  );
  await until(G, "plan");
  const goal = () => {
    G.advise();
    return G.l.find((q) => q.t == "m").path.at(-1).join();
  };
  assert.notEqual(goal(), "5,3");
  G.undo();
  assert.equal(G.l.length, 0);
  G.power(1);
  assert.equal(G.l.length, 1, "Rückenwind ist geplant");
  assert.equal(goal(), "5,3");
  G.quit();
  // Allein fiele der angeschlagene Panzer am Gegenschlag. Zusammen mit dem Angriff des Spielers fällt das Ziel.
  const duel = async (help) => {
    const { Game: G, u } = lab(
      (S) => [add(S, "K", 1, 4, 3), add(S, "L", 1, 6, 3, { hp: 2 }), add(S, "K", 2, 5, 3, { hp: 7 }), add(S, "T", 2, 11, 7)],
      { mp: 2 },
    );
    await until(G, "plan");
    if (help) G.put({ t: "a", u: u[0].id, e: u[2].id });
    else G.hold(u[0]);
    G.advise();
    const f = Plan.left(G.S, 1, G.l, u[2]),
      n = G.l.length;
    G.quit();
    return [n, f];
  };
  assert.deepEqual(await duel(0), [0, 7], "ohne Hilfe schießt er nicht");
  assert.deepEqual(await duel(1), [2, 0]);
});
test("Der Stab kennt die markierten Felder der Mission, nicht die des Gegners", async () => {
  const { Game: G, Campaign, AI } = load(),
    m = Campaign.list.find((x) => x.id == "landing"),
    { M, opt } = m.make({}),
    plan = AI.plan;
  let got = null;
  AI.plan = (S, p, lvl) => {
    if (p == 1) got = S.mis.goal && S.mis.goal[1];
    return plan(S, p, lvl);
  };
  G.start({ mode: "camp", M, opt, me: 1, lvl: 1, mis: m.id });
  await until(G, "plan");
  const was = JSON.stringify(G.S.mis);
  assert.ok(G.advise() > 0);
  const own = G.S.mis.zones.filter((z) => z.p == 1).flatMap((z) => z.hex),
    foe = G.S.mis.zones.filter((z) => z.p == 2).flatMap((z) => z.hex);
  assert.ok(own.length && foe.length, "die Mission hat eigene und fremde Felder");
  assert.deepEqual(JSON.parse(JSON.stringify(got)), JSON.parse(JSON.stringify(own)));
  assert.equal(JSON.stringify(G.S.mis), was, "der Spielstand bleibt unberührt");
  G.quit();
});

test("Nebel: Reichweite und Gefahrenkarte verraten keinen verborgenen Späher", async () => {
  // Der gegnerische Recon ist zu sehen. Ein verborgener Trooper im Wald sieht unseren Panzer; nur wegen ihm hielte dessen
  // Kontrollzone den Recon auf
  const at = async (scout) => {
    const { Game } = load(),
      b = board(["..............", "..............", "..............", "...........f..", "..............", "..............", ".............."], { fog: 1 }),
      S = Sim.create(b.M, { ...b.opt, fog: 1 });
    const e = add(S, "R", 2, 2, 3);
    add(S, "K", 1, 8, 3);
    add(S, "O", 1, 6, 5);
    if (scout) assert.ok(Rules.hid(S, add(S, "T", 2, 11, 3), 1));
    assert.ok(!Rules.hid(S, e, 1));
    Game.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
    await until(Game, "plan");
    Game.click(2, 3);
    assert.ok(Game.sel.foe);
    const o = [[...Game.sel.go.keys()], [...Plan.threat(Game.S, 1)]];
    Game.quit();
    return o;
  };
  assert.deepEqual(await at(1), await at(0));
});
test("Züge im Nebel: zu sehen ist nur, wo die Einheit auch stehend zu sehen wäre", async () => {
  /** Eine Runde, in der Seite 2 eine Einheit k über path schickt; mine: unsere Einheiten. Liefert, was gemeldet wird. */
  const run = async (rows, k, path, mine, { fog = 1, hot } = {}) => {
    const { Game } = load(),
      b = board(rows, { fog }),
      S = Sim.create(b.M, { ...b.opt, fog }),
      e = add(S, k, 2, ...path[0]),
      out = [];
    for (const [k, c, r] of mine) add(S, k, 1, c, r);
    add(S, "T", 2, 0, 5);
    S.mp = S.rd = 2; // in geraden Runden zieht Seite 2
    Rules.touch(S);
    const l = [{ t: "m", u: e.id, path: path.slice(1) }];
    Game.on("beat", (l, i, n, O) => l.forEach((x, i) => x.id == e.id && out.push(["Takt", O[i].on?.map(Number).join("") ?? "alles", !!O[i].hide])));
    Game.on("ev", (x, o) => x.e == "move" && x.id == e.id && out.push(["Zug", o.on?.map(Number).join("") ?? "alles", !!o.hide]));
    if (hot) {
      // Zwei vor einem Schirm: Was einem von beiden verborgen ist, bleibt es beim gemeinsamen Zuschauen
      const both = (S) => (S.rd > 2 ? new Promise(() => {}) : Promise.resolve((Game.desk[2] = l)));
      Game.start({ mode: "hot", S, link: { both, show: async () => false } });
      for (let i = 0; i < 400 && Game.S.rd < 3; i++) await tick();
    } else {
      Game.start({ mode: "net", S, me: 1, link: { swap: async () => l } });
      await until(Game, "plan");
      Game.end();
      for (let i = 0; i < 400 && Game.S.rd < 3; i++) await tick();
    }
    const u = Rules.byId(Game.S, e.id);
    assert.deepEqual([u.c, u.r], path.at(-1), "der Zug fand statt");
    Game.quit();
    return out;
  };
  const both = (s, hide = false) => [["Takt", s, hide], ["Zug", s, hide]];
  const wood = ["............", "..fff.......", "............", "............", "............", "............"],
    edge = ["............", "..f.f.......", "............", "............", "............", "............"];
  // Unser Panzer sieht alle Felder ein, steht aber nirgends daneben: Im Wald verborgene Fußtruppen bleiben es
  assert.deepEqual(await run(wood, "T", [[2, 1], [3, 1]], [["K", 3, 4]]), []);
  assert.deepEqual(await run(edge, "T", [[2, 1], [3, 1], [4, 1]], [["K", 3, 4]]), both("010"));
  assert.deepEqual(await run(edge, "T", [[3, 1], [4, 1]], [["K", 3, 4]]), both("10"));
  // Fahrzeuge verbirgt der Wald nicht
  assert.deepEqual(await run(edge, "R", [[2, 1], [3, 1], [4, 1]], [["K", 3, 4]]), both("alles"));
  // Ein geortetes U-Boot verschwindet, sobald es das Sonar verlässt; ein unentdecktes verrät sich durch die Fahrt nie
  const sea = Array.from({ length: 6 }, () => "d".repeat(16)),
    D = UN.D.det,
    way = Array.from({ length: 4 }, (_, i) => [3 + D - 1 + i, 2]);
  assert.deepEqual(await run(sea, "Q", way, [["D", 3, 2]]), both("1100"));
  assert.deepEqual(await run(sea, "Q", way, [["D", 3, 2]], { fog: 0 }), both("1100"));
  assert.deepEqual(await run(sea, "Q", [...way].reverse(), [["D", 3, 2]]), []);
  assert.deepEqual(await run(sea, "Q", way.slice(2), [["D", 3, 2]], { fog: 0, hot: 1 }), both("alles", true));
});
test("Kommt ein unentdecktes U-Boot nicht mehr zum Schuss, erfährt das nur, wem es gehört", async () => {
  /** Zerstörer und U-Boot auf dasselbe Schiff: Der erste versenkt es. me: Seite, die zusieht, 0: beide vor einem Bildschirm. */
  const run = async (me, second) => {
    const { Game: G } = load(),
      b = board(Array.from({ length: 6 }, () => "d".repeat(12))),
      S = Sim.create(b.M, b.opt),
      d = add(S, "C", 1, 5, 2, { hp: 1 }),
      A = [add(S, "D", 2, 6, 2), add(S, second, 2, 4, 2)],
      out = [];
    add(S, "C", 1, 0, 5);
    Rules.touch(S);
    assert.equal(!!Rules.hid(S, A[1], 1), second == "Q");
    const l = A.map((a) => ({ t: "a", u: a.id, e: d.id }));
    G.on("ev", (e) => e.e == "fizzle" && out.push([e.why, e.id === A[1].id]));
    if (me) {
      G.start({ mode: "net", S, me, link: { swap: async () => (me == 1 ? l : []) } });
      await until(G, "plan");
      if (me == 2) l.forEach(G.put);
      G.end();
    } else {
      const both = (S) => (S.rd > 1 ? new Promise(() => {}) : Promise.resolve((G.desk[2] = l)));
      G.start({ mode: "hot", S, link: { both, show: async () => false } });
    }
    for (let i = 0; i < 400 && !(G.S.rd == 2 && /^(plan|split)$/.test(G.phase)); i++) await tick();
    assert.ok(G.S.rd == 2 && !Rules.byId(G.S, d.id), "Das Schiff ist gesunken");
    G.quit();
    return out;
  };
  assert.deepEqual([await run(2, "Q"), await run(1, "Q"), await run(0, "Q")], [[["down", true]], [], []]);
  // Einen zweiten Zerstörer sehen am gemeinsamen Bildschirm ohnehin alle
  assert.deepEqual(await run(0, "D"), [["down", true]]);
});
test("Nebel: Ruinen und Kisten sind öffentlich, wer dort war, nicht", async () => {
  const { Game } = load(),
    b = board(["..............", "..R.......R...", "..............", ".............."], { fog: 1 }),
    S = Sim.create(b.M, { ...b.opt, fog: 1 }),
    o = [];
  add(S, "K", 1, 0, 0);
  const t = add(S, "T", 2, 11, 1),
    k = add(S, "T", 2, 12, 3);
  S.box.push({ c: 13, r: 3, at: 1, st: 1 });
  S.mp = 2;
  S.rd = 2;
  Rules.touch(S);
  Game.on("ev", (e, x) => o.push([e.e, x.hide]));
  Game.start({
    mode: "net",
    S,
    me: 1,
    link: { swap: async () => [{ t: "m", u: t.id, path: [[10, 1]] }, { t: "m", u: k.id, path: [[13, 3]] }] },
  });
  await until(Game, "plan");
  Game.end();
  for (let i = 0; i < 500 && Game.S.rd < 3; i++) await tick();
  await until(Game, "plan", "over");
  assert.equal(Rules.tile(Game.S, 10, 1).q, 1);
  assert.equal(Game.S.box.length, 0);
  assert.deepEqual(o.filter((x) => x[0] == "ruin" || x[0] == "box"), [["ruin", true], ["box", true]]);
  assert.ok(!o.some((x) => x[0] == "move"), "der Zug selbst bleibt verborgen");
  Game.quit();
});
test("Nebel: Wer im Wald aussteigt oder in der Stadt zu den Waffen greift, bleibt verborgen, bis jemand daneben steht", async () => {
  // In Sichtweite des Spähers, aber nicht neben ihm: ein Wald, eine Stadt der Gegenseite und freies Feld
  const see = async (near) => {
    const { Game } = load(),
      b = board(["..............", "......f.c.....", "..............", ".............."], { fog: 1 }),
      S = Sim.create(b.M, { ...b.opt, fog: 1, co: ["holt", "okoro"], cp: [0, 12] }),
      o = [];
    for (const t of S.G) if (t.t == "c") t.o = 2;
    add(S, "R", 1, 6, 3);
    if (near) add(S, "T", 1, 5, 1), add(S, "T", 1, 9, 1);
    const g = add(S, "G", 2, 6, 0),
      a = add(S, "T", 2, -1, -1, { in: g.id }),
      c = add(S, "T", 2, -1, -1, { in: g.id });
    S.mp = S.rd = 2;
    Rules.touch(S);
    assert.ok(Rules.sees(S, 1, 6, 1) && Rules.sees(S, 1, 8, 1), "beide Felder liegen im Blick");
    Game.on("ev", (e) => (e.e == "unload" ? o.push(`aus ${e.c},${e.r}`) : e.e == "spawn" && o.push(`${e.u.k} ${e.u.c},${e.u.r}`)));
    const i = CO.okoro.pw.findIndex((w) => w.fx.some((f) => f.t == "rise")),
      l = [{ t: "p", i }, { t: "u", u: g.id, id: a.id, c: 6, r: 1 }, { t: "u", u: g.id, id: c.id, c: 7, r: 0 }];
    Game.start({ mode: "net", S, me: 1, link: { swap: async () => l } });
    await until(Game, "plan");
    Game.end();
    for (let k = 0; k < 4000 && Game.S.rd < 3; k++) await tick();
    await until(Game, "plan");
    assert.deepEqual([Rules.at(Game.S, 6, 1)?.id, Rules.at(Game.S, 7, 0)?.id, Rules.at(Game.S, 8, 1)?.k], [a.id, c.id, "m"], "geschehen ist es trotzdem");
    Game.quit();
    return o.sort();
  };
  assert.deepEqual(await see(false), ["aus 7,0"], "nur wer auf freiem Feld aussteigt, ist zu sehen");
  assert.deepEqual(await see(true), ["aus 6,1", "aus 7,0", "m 8,1"], "von nebenan alles");
});
test("Speichern, während die KI rechnet: Kein Befehl geht verloren", async () => {
  const { Game: G } = load(),
    copy = () => JSON.parse(JSON.stringify(G.save()));
  // Der Spieler ist fertig, die KI noch nicht
  G.start({ mode: "ai", M: Maps.classic(0), opt: { seed: 5, co: ["holt", "stahl"] }, lvl: 3 });
  await until(G, "plan");
  G.advise();
  const l = G.l;
  assert.ok(l.length > 3);
  G.end();
  const s = copy();
  assert.equal(s.S.rd, 1);
  assert.deepEqual(s.l, l);
  G.quit();
});
test("Flutwarnung: zählt den Bug wie die Regel und sieht auch den übernächsten Pegel", async () => {
  const at = async (tides, k, c, more) => {
    const { Game } = load(),
      b = board(["....bb......", "............", "............", "............"], { tide: 1 }),
      S = Sim.create(b.M, { ...b.opt, tide: 1, tides });
    add(S, k, 1, c, 0, more);
    add(S, "T", 2, 11, 3);
    Game.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
    await until(Game, "plan");
    const o = Game.alerts().map((a) => a.k + a.n);
    Game.quit();
    return o;
  };
  const rise = { intro: [], loop: [[0, 1], [1, 3]] };
  assert.deepEqual(await at(rise, "b", 3, { c2: 4, r2: 0 }), [], "nur das Heck steht am Strand");
  assert.deepEqual(await at(rise, "b", 4, { c2: 3, r2: 0 }), ["flood1"]);
  // Ebbe, dann eine Runde Mittelwasser, dann Flut
  assert.deepEqual(await at({ intro: [], loop: [[-1, 1], [0, 1], [1, 3]] }, "K", 4), ["flood2"]);
});

// ---------- Hinweise: warum etwas nicht geht, was schadet, was verpufft ----------
/** Karte mit Gezeiten, Seite 1 zieht. f(S) stellt auf; o: opt für Sim.create. */
async function shore(rows, tides, f, o = {}) {
  const { Game } = load(),
    b = board(rows, { tide: 1 }),
    S = Sim.create(b.M, { ...b.opt, tide: 1, tides, cp: [12, 12], fund: [1000, 1000], ...o }),
    u = f(S) || [];
  add(S, "T", 2, S.W - 1, S.H - 1);
  Rules.touch(S);
  const said = [];
  Game.on("toast", (t) => said.push(typeof t == "string" ? t : t.t));
  Game.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
  await until(Game, "plan");
  return { Game, S: Game.S, u, said };
}

test("Knapp daneben: Die Einheit bleibt gewählt, und der Spieler erfährt, warum es nicht geht", async () => {
  const { Game: G, said, u } = await shore(
    ["............", "............", "............", "...===......", "...===......", "...ddd......", "............", "............"],
    { intro: [], loop: [[0, 3], [-1, 3]] },
    (S) => [add(S, "K", 1, 3, 2), add(S, "T", 1, 5, 2)],
  );
  const why = (c, r) => G.why(G.S.U.find((x) => x.id == u[0].id), c, r);
  assert.match(why(4, 5), /^The tank cannot enter deep/i);
  assert.equal(why(4, 3), "Under water. It falls dry in 3 rounds.");
  assert.equal(why(11, 2), "Too far for this round.");
  G.click(3, 2);
  const s = G.sel;
  G.click(4, 3);
  assert.equal(G.sel && G.sel.u.id, s.u.id, "die Einheit bleibt gewählt");
  assert.deepEqual(said.splice(0), ["Under water. It falls dry in 3 rounds."]);
  // Noch einmal auf dasselbe Feld: Dann geht es um das Feld
  G.click(4, 3);
  assert.ok(G.sel.tile && G.sel.c == 4 && G.sel.r == 3);
  assert.equal(said.length, 0);
  // Weit weg geht es immer um das Feld
  G.click(3, 2);
  G.click(11, 6);
  assert.ok(G.sel.tile);
  // Dorthin ist schon jemand unterwegs
  G.click(5, 2);
  G.click(4, 1);
  assert.equal(G.l.length, 1);
  assert.equal(why(4, 1), "Another unit is heading there.");
  G.quit();
});

test("Knapp daneben: Schiffe, gestrandet, gestört, Gegner im Weg", async () => {
  const { Game: G, u } = await shore(
    ["dddddddddddd", "============", "............", "............", "............", "............"],
    { intro: [], loop: [[-1, 2], [0, 4]] },
    (S) => [add(S, "P", 1, 3, 0), add(S, "P", 1, 6, 1), add(S, "K", 1, 0, 4, { st: 3 }), add(S, "R", 1, 4, 4), add(S, "K", 2, 6, 3), add(S, "K", 2, 6, 5)],
  );
  const by = (i) => G.S.U.find((x) => x.id == u[i].id);
  assert.equal(G.why(by(0), 3, 1), "Too dry for a ship. It floods in 2 rounds.");
  assert.equal(G.why(by(1), 6, 0), "Aground. The water is back in 2 rounds.");
  assert.equal(G.why(by(2), 1, 4), "Blacked out until round 3.");
  assert.equal(G.why(by(3), 7, 4), "The enemy bars the way.");
  G.quit();
});

test("Knapp daneben: Für ein U-Boot ist Wasser nicht gleich Wasser", async () => {
  // Pegel der nächsten Runden: 0 0 1 1 −1; tief genug wird das flache Wasser erst bei Flut
  const { Game: G, u } = await shore(["ddd~~=bb.", "ddd~~=bb.", "ddd~~=bb.", "........."], { intro: [], loop: [[0, 2], [1, 2], [-1, 2]] }, (S) => [
      add(S, "Q", 1, 1, 1),
      add(S, "P", 1, 1, 2),
    ]),
    by = (i) => G.S.U.find((x) => x.id == u[i].id);
  assert.equal(G.why(by(0), 3, 1), "Too shallow for a submarine. High tide in 2 rounds.");
  assert.equal(G.why(by(1), 6, 2), "Too dry for a ship. It floods in 2 rounds.");
  // An den Strand kommt es auch bei Flut nicht; ein Boot, das gleich nebenan liegt, dagegen schon jetzt ins Flache
  assert.equal(G.why(by(0), 6, 1), "The hunter sub cannot enter beach.");
  G.click(1, 2);
  assert.ok(G.sel.go.has(2 * G.S.W + 3));
  G.quit();
});

test("Knapp daneben im Nebel: Die Auskunft verrät keinen verborgenen Gegner", async () => {
  const at = async (hidden) => {
    const { Game } = load(),
      b = board(["..............", "..............", "..............", "..............", ".............."], { fog: 1 }),
      S = Sim.create(b.M, { ...b.opt, fog: 1 }),
      a = add(S, "R", 1, 1, 2);
    if (hidden) for (const r of [0, 1, 2, 3, 4]) assert.ok(Rules.hid(S, add(S, "T", 2, 8, r), 1), "steht im Verborgenen");
    add(S, "T", 2, 13, 4);
    Game.start({ mode: "net", S, me: 1, link: { swap: async () => [] } });
    await until(Game, "plan");
    const o = Array.from({ length: 5 * 14 }, (_, i) => Game.why(Game.S.U.find((x) => x.id == a.id), i % 14, (i / 14) | 0));
    Game.quit();
    return o;
  };
  assert.deepEqual(await at(true), await at(false));
});

test("Warnungen gelten dem Feld, auf dem die Einheit nach ihrem Zug steht", async () => {
  const { Game: G } = await shore(["............", "....bbbb....", "....~~~~....", "............", "............"], { intro: [], loop: [[0, 1], [1, 3]] }, (S) => {
    add(S, "K", 1, 4, 1);
    add(S, "K", 1, 4, 0);
  });
  const k = () => G.alerts().map((a) => a.k + a.u.c + a.u.r);
  assert.deepEqual(k(), ["flood41"]);
  G.click(4, 1);
  G.click(3, 1);
  assert.deepEqual(k(), [], "der Panzer verlässt den Strand rechtzeitig");
  G.click(4, 0);
  G.click(5, 1);
  assert.deepEqual(k(), ["flood40"], "der andere fährt gerade hinein");
  assert.deepEqual(G.alerts([]).map((a) => a.u.c + "" + a.u.r), ["41"], "ohne Befehle gerechnet");
  assert.deepEqual(G.alerts().map((a) => [a.c, a.r, a.v]), [[4, 0, undefined]], "Zu finden ist sie, wo sie jetzt steht");
  G.quit();
});
test("Warnungen gelten auch dem, der erst noch an Land geht: Sie nennen den Landeplatz und das Schiff", async () => {
  const { Game: G } = await shore(["dddddddddddd", "dddddddddddd", "bbbbbbbbbbbb", "............", "............"], { intro: [], loop: [[0, 1], [1, 3]] }, (S) => {
      const v = add(S, "C", 1, 5, 1);
      for (const k of "TL") add(S, k, 1, -1, -1, { in: v.id });
    }),
    [v, t] = G.S.U.filter((u) => u.p == 1);
  assert.deepEqual(G.alerts(), []);
  G.unload(v, t.id);
  const [c, r] = G.sel.at.find(([, r]) => r == 2);
  G.click(c, r);
  assert.deepEqual(G.alerts().map((a) => [a.k, a.u.id, a.c, a.r, a.v.id]), [["flood", t.id, c, r, v.id]]);
  G.quit();
});

test("Gezeitenbefehle: Der Spieler erfährt, wie viele eigene Einheiten sie treffen", async () => {
  const pw = (co, v) => CO[co].pw.findIndex((p) => p.fx.some((f) => f.t == "tide" && Math.sign(f.v) == v));
  const { Game: G } = await shore(
    ["............", "....bbbb....", "....====....", "....dddd....", "............"],
    { intro: [], loop: [[0, 9]] },
    (S) => {
      add(S, "K", 1, 4, 1);
      add(S, "K", 1, 5, 1);
      add(S, "P", 1, 4, 2);
      add(S, "P", 1, 4, 3);
    },
    { co: ["holt", "stahl"] },
  );
  const lo = pw("holt", -1),
    hi = pw("holt", 1);
  assert.ok(lo >= 0 && hi >= 0);
  assert.deepEqual(G.risk(lo), { flood: 0, aground: 1 });
  assert.deepEqual(G.risk(hi), { flood: 2, aground: 0 });
  // Wer schon fortzieht, zählt nicht mehr
  G.click(4, 1);
  G.click(4, 0);
  assert.deepEqual(G.risk(hi), { flood: 1, aground: 0 });
  assert.equal(G.l.length, 1, "nur gerechnet, nichts befohlen");
  G.quit();
});

test("Kommandeursbefehl, der verpuffen würde: Grund statt Befehl", async () => {
  const at = async (co, i, f, o = {}) => {
    const { Game: G, said } = await shore(["............", "....bbbb....", "....====....", "....dddd....", "............"], { intro: [], loop: [[0, 9]] }, f, { co: [co, "stahl"], ...o });
    const no = Plan.dud(G.S, 1, G.l, i),
      ok = G.power(i),
      n = G.l.length;
    G.quit();
    return no ? [no, ok, n, said.at(-1)] : [no];
  };
  const pw = (co, f) => CO[co].pw.findIndex((p) => p.fx.some(f)),
    sea = pw("holt", (f) => f.t == "buff" && f.c == "sea"),
    heal = pw("okoro", (f) => f.t == "heal");
  assert.ok(sea >= 0 && heal >= 0);
  const tank = (S) => void add(S, "K", 1, 2, 0),
    hurt = (S) => void add(S, "K", 1, 2, 0, { hp: 4 }),
    strike = (f) => (S) => ((S.mp = S.rd = 2), f(S)),
    fleet = (foe) => (S) => (add(S, "P", 1, 4, 3), void (foe && add(S, "P", 2, 5, 3)));
  assert.deepEqual(await at("holt", sea, strike(tank)), ["You have no ships.", false, 0, "You have no ships."]);
  assert.equal((await at("holt", sea, strike(fleet(0))))[0], "Nobody it helps has a target in range.");
  assert.deepEqual(await at("holt", sea, strike(fleet(1))), [""]);
  assert.deepEqual(await at("okoro", heal, tank), ["Nobody needs it.", false, 0, "Nobody needs it."]);
  assert.deepEqual(await at("okoro", heal, hurt), [""]);
  // Ebbe rufen, wenn schon Ebbe ist
  const low = pw("holt", (f) => f.t == "tide" && f.v < 0);
  assert.equal((await at("holt", low, tank, { tides: { intro: [], loop: [[-1, 9]] } }))[0], "The tide is low already.");
  assert.deepEqual(await at("holt", low, tank), [""]);
});

test("Kommandeursbefehle: Für jeden lässt sich sagen, ob er etwas bewirkt, in jeder Lage", () => {
  const go = chaos(C),
    seen = new Set();
  for (let k = 0; k < 12; k++) {
    const z = rng(k + 400),
      cos = Object.keys(CO),
      S = Sim.create(Maps.classic(k % 5), { seed: k, fog: k % 2, wild: 1, co: [cos[k % 6], cos[(k + 3) % 6]], cp: [12, 12], fund: [2000, 2000] });
    for (let i = 0; i < 16 && !S.over; i++) {
      for (const p of [1, 2]) {
        const V = Rules.known(S, p);
        for (let j = 0; j < 3; j++) {
          const d = Plan.dud(V, p, [], j);
          assert.equal(typeof d, "string");
          if (d) assert.match(d, /^[A-Z].*\.$/), seen.add(d);
        }
      }
      Sim.step(S, { 1: go(S, 1, z), 2: go(S, 2, z) });
    }
  }
  assert.ok(seen.size > 3, "zu wenige Gründe gesehen: " + [...seen]);
});

test("Mit Absicht stehen bleiben: zählt nicht als vergessen, lässt sich widerrufen und ist kein Befehl", async () => {
  const units = (S) => [add(S, "K", 1, 3, 3), add(S, "T", 1, 5, 3), add(S, "R", 1, 3, 6), add(S, "K", 2, 10, 6)],
    { Game: G, u } = lab(units),
    [k, t, r, foe] = u.map((x) => x.id),
    of = (id) => Rules.byId(G.S, id),
    ids = () => G.idle().map((x) => x.id).sort();
  await until(G, "plan");
  assert.deepEqual(ids(), [k, t, r]);
  assert.ok(G.hold(of(k)));
  assert.deepEqual([ids(), G.l.length, G.holds(of(k)), G.holds(of(t))], [[t, r], 0, true, false]);
  for (let i = 0; i < 4; i++) assert.notEqual(G.next().u.id, k, "Tab überspringt sie");
  G.undo();
  assert.deepEqual([ids(), G.holds(of(k))], [[k, t, r], false], "zurück");
  G.redo();
  assert.deepEqual([ids(), G.holds(of(k))], [[t, r], true], "und wieder vor");
  // Noch einmal nimmt es zurück, ein Befehl ersetzt es, und es ersetzt einen Befehl
  assert.ok(G.hold(of(k)));
  assert.deepEqual(ids(), [k, t, r]);
  G.hold(of(k));
  G.put({ t: "m", u: k, path: [[4, 3]] });
  assert.deepEqual([G.holds(of(k)), G.l.length], [false, 1]);
  G.drop(of(k));
  assert.deepEqual(ids(), [k, t, r], "nach dem Zurücknehmen wartet sie wieder");
  G.put({ t: "m", u: k, path: [[4, 3]] });
  G.hold(of(k));
  assert.deepEqual([G.holds(of(k)), G.l.length], [true, 0]);
  G.undo();
  assert.deepEqual([G.holds(of(k)), G.l.length], [false, 1], "ein Schritt zurück bringt den Befehl wieder");
  G.clear();
  assert.deepEqual([ids(), G.clear()], [[k, t, r], false]);
  // Der Stab lässt sie in Ruhe und entscheidet über alle anderen, auch darüber, wer bleibt
  G.hold(of(k));
  const n = G.advise();
  assert.deepEqual([ids(), G.l.length, G.l.some((q) => q.u === k), G.holds(of(k))], [[], n, false, true]);
  assert.equal(G.advise(), 0);
  G.undo();
  assert.deepEqual([ids(), G.holds(of(k))], [[t, r], true], "ein Schritt nimmt den ganzen Vorschlag zurück");
  // Fremde und wer ohnehin nichts tun kann
  assert.equal(G.hold(of(foe)), false);
  of(r).st = 9;
  assert.equal(G.hold(of(r)), false);
  of(r).st = 0;
  assert.equal(G.hold(null), false);
  G.hold(of(t));
  G.hold(of(r));
  assert.deepEqual([ids(), G.next(), G.l.length], [[], null, 0]);
  // Der Kern erfährt davon nichts, und in der nächsten Runde wird wieder gefragt
  assert.ok(G.end());
  await until(G, "wait", "play");
  assert.equal(G.hold(of(k)), false);
  await until(G, "plan");
  assert.deepEqual([G.S.rd, G.log.at(-1)[0] ?? G.log.at(-1)[1], G.holds(of(k))], [2, [], false]);
  // Beim Angreifen: wer ein Ziel hat, kann das Feuer einstellen
  const { Game: A, u: v } = lab((S) => [add(S, "K", 1, 5, 4), add(S, "K", 1, 0, 0), add(S, "K", 2, 6, 4)], { mp: 2 });
  await until(A, "plan");
  assert.equal(A.role(), "A");
  assert.deepEqual([A.hold(Rules.byId(A.S, v[0].id)), A.hold(Rules.byId(A.S, v[1].id)), A.idle().length], [true, false, 0]);
});

test("Der Stab füllt fehlende Befehle auf, bestellt aber nichts; auf Wunsch schon", async () => {
  const at = async (all) => {
    const { Game: G } = load();
    G.start({ mode: "ai", M: Maps.classic(1), opt: { wx: 0, drops: 0, fund: [3000, 3000] }, me: 1, lvl: 1 });
    await until(G, "plan");
    // Ein eigener Befehl bleibt, wie er ist
    const u = G.idle()[0];
    G.pickUnit(u);
    const [i] = [...G.sel.go.keys()];
    G.click(i % G.S.W, Math.floor(i / G.S.W));
    const mine = JSON.stringify(G.l[0]),
      n = G.advise(all),
      o = [n, G.l.length, G.l.filter((q) => q.t == "b").length, JSON.stringify(G.l[0]) == mine];
    G.undo();
    o.push(G.l.length);
    G.quit();
    return o;
  };
  const [n, l, b, same, back] = await at();
  assert.ok(n > 0 && l == n + 1);
  assert.equal(b, 0, "Geld gibt nur der Spieler aus");
  assert.ok(same);
  assert.equal(back, 1, "mit einem Schritt zurück");
  assert.ok((await at(1))[2] > 0, "mit Bestellungen, wenn ausdrücklich gewünscht");
});
