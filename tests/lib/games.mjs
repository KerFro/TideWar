// Ganze Partien für Dauertests und Balance. Dieses Modul wird in Threads geladen (siehe pool.mjs)
// und darf deshalb selbst keine Tests starten.
import assert from "node:assert/strict";
import { core, essence, rng } from "./core.mjs";
import { trio } from "./duo.mjs";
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
/**
 * Jemand klickt und drückt in jedem Augenblick irgendetwas: beim Planen, beim Zusehen, während die Gegenseite rechnet. Er lädt
 * mittendrin neu, sieht sich die letzte Runde noch einmal an, hält an, spult vor. Nach jedem Griff muss die Planung gültig sein
 * und die Karte sich zeichnen lassen; am Ende ergibt das Befehlsprotokoll dieselbe Partie. Wie tests/affe.mjs, nur ohne Browser
 * und damit hundertmal so schnell; dafür sieht er nicht, was die Oberfläche daraus macht. Zu zweit an einem Gerät klicken beide
 * durcheinander, jeder auf seinem Platz.
 */
export async function clickGame(n) {
  const C = core(["mapgen", "play"], ["Gen", "Game"]),
    { Sim, Gen, Rules, Plan, CO, YARD, Campaign } = C,
    ok = sane(C),
    foe = chaos(C),
    z = rng(n * 7919 + 3),
    int = (k) => Math.floor(z() * k),
    pick = (l) => l[int(l.length)],
    tick = () => new Promise((r) => setTimeout(r)),
    plain = (x) => JSON.parse(JSON.stringify(x)),
    mode = ["ai", "hot", "camp", "net"][n % 4],
    trail = [],
    o = { griffe: 0, runden: 0, laden: 0, nochmal: 0, zusehen: 0, partien: 0 },
    seen = () => (G.phase == "plan" ? G.S : G.V),
    // Die Gegenseite einer Fernpartie antwortet irgendwann irgendetwas Erlaubtes
    link = () => (mode == "net" ? { swap: async (S, p) => (await tick(), foe(Sim.clone(S), 3 - p, z)) } : undefined);
  let boom = null,
    G = C.Game, // das Spiel, in dem gerade jemand klickt
    X = null; // zu zweit: Tisch und beide Plätze, siehe trio
  const table = () => (X ? X.P[0] : G),
    wire = (G) => {
      // Die Vorführung wartet auf Animationen; in diesen Pausen geht das Klicken weiter
      G.on("ev beat after", () => (z() < 0.25 ? tick() : null));
      G.on("crash", (e) => (boom = e));
    },
    two = (o) => (X = trio(o, { apart: (S) => !!S.fog || n % 8 == 5, wire }));
  wire(G);

  if (mode == "camp") {
    const m = pick(Campaign.list),
      { M, opt } = m.make({});
    G.start({ mode, M, opt: { ...opt, seed: n }, me: m.me || 1, lvl: 1, mis: m.id }).catch(() => {});
  } else {
    const small = Gen.list.filter((m) => m.w * m.h < 480),
      m = z() < 0.5 ? pick(small) : { make: () => Gen.make({ seed: n, size: "small" }) },
      cos = Object.keys(CO);
    const o = {
      ...{ mode, M: m.make(), me: mode == "hot" ? 1 : 1 + int(2), lvl: 1, link: link() },
      opt: { ...m.opt, seed: n, fog: int(2), wx: 1, drops: 1, wild: int(2), co: [pick(cos), pick(cos)], cp: [8, 8], fund: [900, 900], limit: 8 + 2 * int(4) },
    };
    if (mode == "hot") two(o);
    else G.start(o).catch(() => {});
  }

  /** Ein Feld, auf das jemand klicken würde: ein markiertes, eine Einheit, eine Werft, irgendeines, auch einmal daneben. */
  const cell = () => {
    const V = seen(),
      s = G.sel,
      x = z();
    if (!V) return [0, 0];
    const at = (u) => (u.in == null && u.r * V.W + u.c >= 0 ? [u.r * V.W + u.c] : []),
      l =
        s && x < 0.5
          ? [...(s.go || new Map()).keys(), ...(s.on || new Map()).keys(), ...(s.tg || []).flatMap(at), ...(s.by || []).flatMap(at), ...(s.at || []).map(([c, r]) => r * V.W + c)]
          : x < 0.8
            ? V.U.flatMap(at)
            : x < 0.9
              ? V.G.flatMap((t, i) => (YARD[t.t] ? [i] : []))
              : [],
      i = l.length ? pick(l) : int(V.G.length + V.W);
    return [i % V.W, Math.floor(i / V.W)];
  };
  /** Was in der Einheitentafel an Bord steht und aussteigen könnte. */
  const rider = () => {
    const s = G.sel;
    if (!s || !s.u || s.foe || !G.planning() || G.role() != "M" || s.u.p != G.p) return 0;
    const l = Plan.riders(G.S, G.l, s.u);
    return l.length ? G.unload(s.u, pick(l).id) : 0;
  };
  /** Fenster zu und wieder auf: derselbe Stand, dieselben Befehle. */
  const reload = () => {
    const s = table().save();
    if (!s) return;
    const j = plain(s);
    if (X) {
      o.laden++;
      if (z() < 0.4) return X.table.deal(1 + int(2)); // nur ein Platz lädt neu
      X.quit();
      two({ s: j });
      assert.deepEqual(essence(table().S), essence(j.S));
      return assert.deepEqual(plain([table().log, table().desk]), [j.log, { 1: j.l, 2: j.l2 }]);
    }
    if (z() < 0.5) G.quit();
    G.resume(j, link()).catch(() => {});
    assert.deepEqual(essence(G.S), essence(j.S));
    assert.deepEqual(plain(G.log), j.log);
    o.laden++;
  };
  const DO = {
      klick: [14, () => G.click(...cell(), z() < 0.3 ? { touch: 1 } : {})],
      zeiger: [5, () => (z() < 0.15 ? G.hover(-1, -1) : G.hover(...cell()))],
      abbrechen: [2, () => G.cancel()],
      zurueck: [3, () => G.undo()],
      vor: [2, () => G.redo()],
      leeren: [0.3, () => G.clear()],
      naechste: [3, () => G.next(z() < 0.3)],
      warten: [2, () => G.sel && G.sel.u && G.hold(G.sel.u)],
      streichen: [1, () => G.sel && G.sel.u && G.drop(G.sel.u)],
      bauen: [4, () => G.sel && G.sel.site && G.sel.list.length && G.build(pick(G.sel.list))],
      aussteigen: [4, rider],
      kommandeur: [2, () => G.power(int(3))],
      stab: [1.2, () => G.advise(z() < 0.3)],
      antwort: [2, () => G.planning() && G.S.mis && G.S.mis.ask && G.answer(int(2))],
      nochmal: [0.8, () => void G.rerun().then((x) => x && o.nochmal++, (e) => (boom = e))],
      gefahr: [0.5, () => (G.danger = !G.danger)],
      anhalten: [0.4, () => G.phase == "play" && (G.pause = !G.pause)],
      vorspulen: [2, () => ((G.pause = false), G.skip(1 + int(2)))],
      fertig: [mode == "hot" ? 5 : 1.6, () => G.end()],
      dochnicht: [0.7, () => G.unseal()],
      laden: [0.4, reload],
    },
    names = Object.keys(DO),
    total = names.reduce((a, k) => a + DO[k][0], 0);
  /** Alles, was Oberfläche und Karte nach jedem Griff wissen wollen. */
  const check = () => {
    const V = seen();
    if (!V) return;
    const m = G.marks(),
      on = (c, r) => assert.ok(Rules.tile(V, c, r), `Feld ${c},${r} liegt nicht auf der Karte`);
    for (const a of m.areas) for (const i of a.hex) assert.ok(V.G[i], a.kind + " " + i);
    for (const l of m.lines) for (const [c, r] of l.path) on(c, r);
    for (const g of m.ghosts) on(g.c, g.r);
    if (G.hov) G.look(G.hov.c, G.hov.r);
    G.look(...cell());
    G.alerts();
    if (!G.planning()) return;
    assert.equal(Sim.check(G.S, G.p, G.l).length, G.l.length, "jeder Befehl der Planung gilt");
    assert.ok(G.funds() >= 0, "mehr bestellt als bezahlbar");
    const s = G.sel;
    // so liest die Einheitentafel die Auswahl
    if (s && s.u && s.u.p == G.p) assert.ok(s.go && s.tg && !s.foe, "eigene Einheit, aber nur zum Ansehen gewählt");
    for (const u of G.idle()) assert.ok(!G.orderOf(u) && !G.holds(u));
    for (const i of [0, 1, 2]) G.risk(i);
  };
  /** Aus dem Befehlsprotokoll entsteht dieselbe Partie. */
  const proof = () => {
    const G = table(),
      S = Sim.clone(G.init);
    for (const [a, b] of G.log) Sim.step(S, plain({ 1: a, 2: b }));
    assert.deepEqual(essence(S), essence(G.S), "Protokoll und Stand");
  };
  try {
    for (let k = 0; k < 2600 && table().phase != "over"; k++) {
      let x = z() * total,
        j = 0;
      if (X) G = X.P[1 + int(2)];
      while ((x -= DO[names[j]][0]) > 0) j++;
      trail.push(`${names[j]} (${G.phase} R${G.S ? G.S.rd : "-"})`);
      DO[names[j]][1]();
      o.griffe++;
      if (G.encore || G.phase == "play") o.zusehen++;
      check();
      // Was der Platz plant, erfährt der Tisch sofort; im Browser meldet es die Oberfläche
      if (X && G.phase == "plan" && !G.encore) X.table.hear(G.me, { k: "plan", rd: G.S.rd, l: plain(G.l) });
      if (z() < 0.4) await tick();
      if ((boom = boom || (X && X.boom))) throw boom;
    }
    if (X) {
      // Beide Plätze holen den Tisch ein und stehen dann, wo er steht
      const T = table();
      await X.until(() => [1, 2].every((p) => X.P[p].S && X.P[p].S.rd == T.S.rd && X.P[p].S.over == T.S.over));
      for (const p of [1, 2]) assert.deepEqual(essence(X.P[p].S), essence(T.S), "Platz " + p);
      G = T;
    }
    // Wer nicht fertig wurde, hört hier auf; der Stand muss trotzdem stimmen
    proof();
    ok(G.S, "am Ende");
    o.runden = G.log.length;
    if (G.phase == "over") {
      o.partien = 1;
      const S = essence(G.S);
      G.replay({ init: Sim.clone(G.init), log: plain(G.log), info: G.info }).catch(() => {});
      for (let i = 0; i < 400 && G.phase != "over"; i++) await tick(), i == 3 && G.finish(), check();
      assert.deepEqual(essence(G.S), S, "Wiederholung");
    }
    G.quit();
    if (X) X.quit();
  } catch (e) {
    e.message = `Spieler ${n}, ${mode}${G.info && G.info.mis ? " " + G.info.mis : ""}: ${e.message}\n   zuletzt: ${trail.slice(-14).join(" · ")}`;
    e.stack = e.message + "\n" + (e.stack || "").split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 6).join("\n");
    throw e;
  }
  return o;
}
