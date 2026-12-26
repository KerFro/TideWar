// Ganze Partien für Dauertests und Balance. Dieses Modul wird in Threads geladen (siehe pool.mjs)
// und darf deshalb selbst keine Tests starten.
import assert from "node:assert/strict";
import { core, essence, rng } from "./core.mjs";
import { chaos, sane } from "./fuzz.mjs";

/** Eine Zufallspartie. Prüft jede Runde Regeln, Befehlsprüfung und Ereignis-Nachspiel. */
export function wildGame(n) {
  const C = core(),
    { Sim, Maps, CO } = C,
    cos = Object.keys(CO),
    go = chaos(C),
    ok = sane(C),
    z = rng(n + 1),
    o = { runden: 0, zuege: 0, ein: 0, aus: 0, befehle: 0 };
  const S = Sim.create(Maps.classic(n % Maps.LV.length), {
    seed: n,
    fog: n % 2,
    wild: n % 3 == 0,
    co: [cos[n % cos.length], cos[(n * 5 + 1) % cos.length]],
    cp: [6, 6],
    fund: [1500, 1500],
    mode: n % 4 == 0 ? "domination" : "conquest",
  });
  for (let i = 0; i < 45 && !S.over; i++) {
    const V = Sim.clone(S),
      q = { 1: go(S, 1, z), 2: go(S, 2, z) };
    for (const p of [1, 2])
      assert.equal(Sim.check(S, p, q[p]).length, q[p].length, "Plan liefert nur gültige Befehle");
    const ev = Sim.step(S, q);
    ok(S, `Spiel ${n} Runde ${V.rd}`);
    ev.forEach((e) => Sim.apply(V, e));
    assert.deepEqual(essence(V), essence(S), `Spiel ${n} Runde ${V.rd}`);
    o.runden++;
    for (const e of ev) {
      if (e.e == "move") e.on != null ? o.ein++ : o.zuege++;
      if (e.e == "unload") o.aus++;
      if (e.e == "power") o.befehle++;
    }
  }
  return o;
}
/**
 * Zufallspartie auf einem kleinen, dichten Brett: viele Einheiten aller Arten, große Schiffe, volle Transporter, Straßen,
 * schnelle Gezeiten, reichlich Kommandeursbefehle. Findet, was auf den weiten Karten kaum je zusammentrifft.
 */
export function denseGame(n) {
  const C = core(["play"], ["Game"]),
    { Sim, Rules, Plan, Maps, UN, CO, Hex, Game } = C,
    go = chaos(C),
    ok = sane(C),
    cos = Object.keys(CO),
    z = rng(n * 13 + 5),
    pick = (l) => l[Math.floor(z() * l.length)],
    w = 8 + Math.floor(z() * 5),
    h = 6 + Math.floor(z() * 4),
    mix = pick(["....fmbb~~~~ddcFPAH", "~~~~~~bbb.d", "...bb~~~cRRRff", "....ccffmFA", "ddddd~~~Pb.O"]),
    rows = Array.from({ length: h }, () => Array.from({ length: w }, () => pick([...mix])).join("")),
    S = Sim.create(Maps.parse({ n: "Dicht", rows, flats: false }), {
      seed: n,
      fog: z() < 0.5,
      co: [pick(cos), z() < 0.4 ? "nyx" : pick(cos)],
      cp: [12, 12],
      fund: [2000, 2000],
      drops: 1,
      mode: pick(["conquest", "domination"]),
      goal: 500,
      tides: {
        intro: [[pick([-1, 0, 1]), 2]],
        loop: pick([[[-1, 2], [0, 2], [1, 2], [0, 2]], [[-1, 1], [1, 1]], [[0, 2], [1, 4]], [[-1, 3], [0, 1]]]),
      },
    }),
    TP = Hex.topo(w, h),
    o = { runden: 0, gefechte: 0, genau: 0, befehle: 0 };
  for (const t of S.G) {
    if (t.t == "~" && z() < 0.7) t.fl = 1;
    if ("cFPAHL".includes(t.t)) t.o = pick([0, 1, 2]);
  }
  for (let i = 0; i < S.G.length; i++)
    for (let k = 0; k < TP[i].length; k += 2)
      if (z() < 0.12) {
        const [d, j] = [TP[i][k], TP[i][k + 1]];
        S.G[i].rd |= 1 << d;
        S.G[j].rd |= 1 << ((d + 3) % 6);
      }
  Rules.touch(S);
  const add = (k, p, c, r, more) => {
      const u = { id: S.nid++, k, p, c, r, hp: Math.max(1, Math.ceil(UN[k].hp * z())), x: Math.floor(z() * 20), dig: 0, f: 0, ...more };
      S.U.push(u);
      Rules.touch(S);
      return u;
    },
    free = (i, k) =>
      !Rules.grid(S)[i] &&
      (UN[k].fly || Rules.step(S, k, i, i, 0) < 90 || (UN[k].land && UN[k].mc != "none" && (S.G[i].fl || S.G[i].t == "b")));
  for (let q = 0; q < 34; q++) {
    const k = pick([..."TTZEErrRGGGLKMJssFSAWBBBBbbbHUUOIXPNCCCDQQYYVVmu"]),
      i = Math.floor(z() * S.G.length),
      more = {};
    if (!free(i, k)) continue;
    if (UN[k].big) {
      const l = TP[i].filter((j, e) => e % 2 && free(j, k));
      if (!l.length) continue;
      const j = pick(l);
      more.c2 = j % w;
      more.r2 = (j / w) | 0;
    }
    const v = add(k, k == "u" ? 0 : (q % 2) + 1, i % w, (i / w) | 0, more);
    if (UN[k].carry && v.p)
      for (let m = 0; m < UN[k].carry.n; m++)
        if (z() < 0.6) add(UN[k].carry.cl == "i" ? pick([..."TZE"]) : pick([..."TKARE"]), v.p, -1, -1, { in: v.id });
  }
  for (let i = 0; i < 14 && !S.over; i++) {
    const V = Sim.clone(S),
      W = Sim.clone(S),
      at = `Brett ${n} Runde ${S.rd}: `,
      q = { 1: go(S, 1, z), 2: go(S, 2, z) },
      a = 3 - S.mp,
      fore = new Map();
    for (const p of [1, 2]) assert.equal(Sim.check(S, p, q[p]).length, q[p].length, at + "Plan liefert nur gültige Befehle");
    // Die Vorschau stimmt genau, solange die Gegenseite keinen Kommandeursbefehl gibt und der eigene nichts aufdeckt
    // (was er zeigen wird, verrät sie mit Absicht nicht)
    const bares = (x) => x.t == "p" && CO[S.co[a]].pw[x.i].fx.some((f) => f.t == "reveal");
    if (!S.fog && !q[S.mp].some((x) => x.t == "p") && !q[a].some(bares))
      for (const x of q[a]) if (x.t == "a") fore.set(x.u, Plan.fore(S, a, q[a], Rules.byId(S, x.u), Rules.byId(S, x.e)));
    const ev = Sim.step(S, q);
    ok(S, at);
    const dead = new Set();
    for (const e of ev) {
      if (e.e == "hit" && e.hp <= 0) dead.add(e.id);
      if (e.e == "fight") {
        o.gefechte++;
        if (e.hd <= 0) dead.add(e.d);
        if (e.ha <= 0) dead.add(e.a);
        const f = !e.amb && fore.get(e.a);
        if (f && Rules.byId(V, e.d) && q[a].some((x) => x.u === e.a && x.e === e.d)) {
          assert.deepEqual([e.n, e.q], [f.n, f.q], at + `Vorschau ${e.A.k}#${e.a} gegen ${e.D.k}#${e.d}`);
          o.genau++;
        }
      }
      if (e.e == "power") o.befehle++;
    }
    for (const u of S.U) assert.ok(!dead.has(u.id), at + `${u.k}#${u.id} ist wieder auferstanden`);
    // Nachspielen, einzeln und in Takten
    for (const e of ev) Sim.apply(V, e);
    assert.deepEqual(essence(V), essence(S), at + "Ereignisse");
    for (const e of Game.beats(ev).flat()) Sim.apply(W, e);
    assert.deepEqual(essence(W), essence(S), at + "Takte");
    o.runden++;
  }
  return o;
}
/** KI gegen KI. Jede Runde nur gültige Befehle und kein Regelbruch. */
export function aiGame([n, map, max, level = 2]) {
  const C = core(),
    { Sim, Maps, CO, AI } = C,
    cos = Object.keys(CO),
    ok = sane(C),
    S = Sim.create(Maps.classic(map), {
      seed: n,
      fog: n % 2,
      wild: n % 5 == 0,
      co: [cos[n % cos.length], cos[(n * 7 + 3) % cos.length]],
    });
  let ms = 0;
  while (!S.over && S.rd <= max) {
    const t = performance.now(),
      o = { 1: AI.plan(S, 1, level), 2: AI.plan(S, 2, level) };
    ms = Math.max(ms, performance.now() - t);
    for (const p of [1, 2])
      assert.equal(Sim.check(S, p, o[p]).length, o[p].length, `KI ${p}, Karte ${map + 1}, Runde ${S.rd}`);
    Sim.step(S, o);
    ok(S, `KI-Spiel ${n} Runde ${S.rd}`);
  }
  return { map, over: S.over, why: S.why, rd: S.rd, ms };
}
