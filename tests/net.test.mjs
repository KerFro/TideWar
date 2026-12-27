// Fernpartien: Codes, Lesefehler, ganze Partien zwischen zwei unabhängigen Spielen, Wiederöffnen, Datenbankweg,
// dazu alles, was von fremder Hand kommen kann: falsche Briefe, gebastelte Einladungen, Unfug mit gültiger Prüfsumme.
import test from "node:test";
import assert from "node:assert/strict";
import { core, essence, rng } from "./lib/core.mjs";
import { chaos, sane } from "./lib/fuzz.mjs";

const load = () => core(["mapgen", "save", "play", "net"], ["Gen", "Save", "Game", "Net"]);
const C = load();
const { Sim, Maps, Net, CO, UN, WX, Hex, Gen } = C;
const tick = () => new Promise((r) => setTimeout(r));
const rest = async (n = 6) => {
  while (n--) await tick();
};
async function until(G, ...ph) {
  for (let i = 0; i < 6000; i++) {
    if (ph.includes(G.phase)) return G.phase;
    await tick();
  }
  throw new Error("Phase nie erreicht: " + ph + ", ist " + G.phase);
}
const clean = (l) => JSON.parse(JSON.stringify(l));
/** Von fremder Hand: beliebiger Inhalt mit gültiger Prüfsumme, verschleiert wie in net.js. kind: I Einladung, O Befehle */
function forge(kind, id, text) {
  const b = new TextEncoder().encode(text);
  let n = 7,
    h = Hex.hash("brief", kind + id) >>> 0;
  for (const x of b) n = (Math.imul(n, 31) + x) & 0xffff;
  const v = b.map((x) => ((h = (Math.imul(h, 1664525) + 1013904223) >>> 0), x ^ (h >>> 24)));
  return "TW3" + kind + id + "." + Buffer.from([n >> 8, n & 255, ...v]).toString("base64url");
}
/** Brief für die Lage S mit selbst geschriebenen Befehlen. */
const scrawl = (id, S, p, text, rd = S.rd) => forge("O", id, [rd.toString(36), p, Net.print(S).toString(36), text].join("|"));

test("Befehle überstehen Verpacken und Entpacken", () => {
  const go = chaos(C),
    z = rng(5),
    cos = Object.keys(CO),
    kinds = new Set();
  let n = 0;
  for (let g = 0; g < 10; g++) {
    const S = Sim.create(Maps.classic(g % Maps.LV.length), {
      seed: g,
      fog: g % 2,
      wild: g % 3 == 0,
      co: [cos[g % cos.length], cos[(g * 3 + 1) % cos.length]],
      cp: [12, 12],
      fund: [2500, 2500],
    });
    for (let i = 0; i < 22 && !S.over; i++) {
      const q = { 1: go(S, 1, z), 2: go(S, 2, z) };
      for (const p of [1, 2]) {
        const l = clean(q[p]),
          back = Net.unpack(S, Net.pack(S, l));
        assert.deepEqual(back, l, `Partie ${g} Runde ${S.rd} Seite ${p}`);
        l.forEach((x) => kinds.add(x.t + (x.on != null ? "+" : "")));
        n += l.length;
      }
      Sim.step(S, q);
    }
  }
  assert.ok(n > 1500, "genug Befehle geprüft: " + n);
  for (const k of ["a", "m", "m+", "u", "b", "p"]) assert.ok(kinds.has(k), "Art kam vor: " + k);
});

test("Codes sind in Nachrichten, Links und umbrochenen Zeilen lesbar", () => {
  const S = Sim.create(Maps.classic(0), { seed: 3 }),
    l = C.AI.plan(S, 1, 1),
    code = Net.letter("abc123", S, 1, l);
  const same = (t) => {
    const q = Net.read(t);
    assert.equal(q.kind, "orders");
    assert.equal(q.id, "abc123");
    assert.equal(q.p, 1);
    assert.equal(q.rd, S.rd);
    assert.deepEqual(Net.unpack(S, q.l), clean(l));
  };
  same(code);
  same("Hi! Here is my move:\n" + code + "\nGood luck.");
  same("https://example.org/tidewar/#" + code);
  same(code.replace(/(.{40})/g, "$1\n"));
  same("  " + code + "  ");
  // Der Inhalt ist nicht im Klartext lesbar
  assert.ok(!Buffer.from(code.split(".")[1], "base64url").toString("latin1").includes("|1|"));
});

test("Beschädigte und fremde Codes geben eine verständliche Meldung", async () => {
  const S = Sim.create(Maps.classic(0), { seed: 3 }),
    code = Net.letter("abc123", S, 1, C.AI.plan(S, 1, 1));
  assert.throws(() => Net.read("hello"), /no TideWar code/);
  assert.throws(() => Net.read(""), /no TideWar code/);
  assert.throws(() => Net.read(null), /no TideWar code/);
  assert.throws(() => Net.read(code.slice(0, -6)), /incomplete|damaged/);
  const i = code.length - 12,
    bad = code.slice(0, i) + (code[i] == "A" ? "B" : "A") + code.slice(i + 1);
  assert.throws(() => Net.read(bad), /incomplete|damaged/);
  await assert.rejects(Net.join(code), /not an invitation/);
});

/** Zwei unabhängige Spiele, die nur Codes austauschen. */
async function pair(kind = "letter", opt = {}) {
  const A = load(),
    B = load();
  // Feste Saat: Ohne sie würfelt host() eine, und jeder Lauf prüfte eine andere Partie
  const { code, url } = await A.Net.host({ map: "k1", opt: { fog: 1, co: ["holt", "stahl"], seed: 1000, ...opt }, me: 1, name: "Letter" }, kind);
  assert.ok(url || kind == "direct");
  const s = await B.Net.join(kind == "direct" ? "" : "Come and play: " + code);
  const begin = (K, set) => {
    const M = K.Gen.list.find((m) => m.id == set.map).make();
    return K.Game.start({ mode: "net", M, opt: set.opt, me: set.me, map: set.map, link: K.Net.link() });
  };
  begin(A, A.Net.last.setup).catch(() => {});
  begin(B, s).catch(() => {});
  return { A, B, s };
}
const plan = (K) => {
  const G = K.Game;
  for (const q of K.AI.plan(K.Sim.clone(G.S), G.me, 1)) G.put(q);
};
const mail = (K) => K.Net.letter(K.Net.id, K.Game.S, K.Game.me, K.Game.l);
/** Schickt den eigenen Brief ab, wie es der Knopf „Copy“ tut, und liefert ihn. */
const send = (K) => (K.Net.posted(), mail(K));

test("Zwei Geräte spielen per Brief dieselbe Partie", async () => {
  const { A, B, s } = await pair();
  assert.equal(s.me, 2);
  assert.equal(s.opt.seed, A.Net.last.setup.opt.seed);
  assert.deepEqual([A.Game.S.v, B.Game.S.v, s.opt.v], [A.Sim.RULES, A.Sim.RULES, A.Sim.RULES]);
  for (let i = 0; i < 14 && !A.Game.S.over; i++) {
    await Promise.all([until(A.Game, "plan"), until(B.Game, "plan")]);
    assert.deepEqual(essence(A.Game.S), essence(B.Game.S), "Runde " + A.Game.S.rd);
    plan(A);
    plan(B);
    const rd = A.Game.S.rd,
      a = (A.Game.end(), await until(A.Game, "wait"), send(A));
    if (i % 3 == 0) {
      // Der Brief kommt an, bevor die andere Seite fertig ist. Sie muss ihren erst abschicken, dann beginnt die Runde
      assert.equal(B.Net.arrive(a).rd, rd);
      assert.equal(B.Game.phase, "plan");
      B.Game.end();
      await until(B.Game, "wait");
      for (let j = 0; j < 5; j++) await tick();
      assert.ok(B.Net.open && B.Game.S.rd == rd, "B wartet, bis der eigene Brief hinaus ist");
      const b = send(B);
      B.Net.go();
      A.Net.arrive(b);
    } else {
      B.Game.end();
      await until(B.Game, "wait");
      const b = send(B);
      B.Net.arrive(a);
      A.Net.arrive(b);
    }
  }
  await Promise.all([until(A.Game, "plan", "over"), until(B.Game, "plan", "over")]);
  assert.deepEqual(essence(A.Game.S), essence(B.Game.S));
  assert.ok(A.Game.S.rd > 10);
  A.Game.quit();
  B.Game.quit();
});

/** Setzt eine gespeicherte Fernpartie in einem neu geladenen Spiel fort. */
function reopen(s) {
  const K = load();
  K.Game.resume(clean(s), K.Net.link(clean(s.net))).catch(() => {});
  return K;
}

test("Die Runde beginnt erst, wenn der eigene Brief unterwegs ist", async () => {
  const { A, B } = await pair(),
    post = (K) => K.Net.mail(K.Game.save().net, K.Game.S.rd).map((x) => [x.n, x.code, !!x.now]),
    invite = ["invitation", A.Net.last.code, false];
  await Promise.all([until(A.Game, "plan"), until(B.Game, "plan")]);
  // Was lässt sich noch einmal schicken? In der ersten Runde die Einladung, danach der letzte Brief
  assert.deepEqual([post(A), post(B)], [[invite], []]);
  A.Game.end();
  B.Game.end();
  await Promise.all([until(A.Game, "wait"), until(B.Game, "wait")]);
  const a = mail(A),
    b = mail(B);
  assert.deepEqual([post(A), post(B)], [[invite, ["letter for round 1", a, true]], [["letter for round 1", b, true]]]);
  A.Net.go(); // ohne den Brief der anderen Seite geht nichts
  await rest();
  assert.deepEqual([A.Game.phase, A.Game.S.rd], ["wait", 1]);
  // Ihr Brief ist da, der eigene aber noch nicht hinaus: Die andere Seite könnte die Runde sonst nie spielen
  for (let i = 0; i < 2; i++) {
    A.Net.arrive(b);
    await rest();
    assert.deepEqual([A.Game.phase, A.Game.S.rd, A.Net.open, A.Game.save().net.got], ["wait", 1, true, b]);
  }
  A.Net.go(); // „Play round 1“ geht trotzdem
  await until(A.Game, "plan");
  assert.deepEqual([A.Game.S.rd, A.Net.open, A.Game.save().net.got], [2, false, ""]);
  assert.deepEqual(post(A), [["letter for round 1", a, false]], "der Brief lässt sich nachreichen");
  // Wer schon kopiert hat, spielt sofort
  B.Net.posted();
  B.Net.arrive(a);
  await until(B.Game, "plan");
  assert.deepEqual(essence(A.Game.S), essence(B.Game.S));
  // Der Vermerk gilt nur für diesen Brief
  B.Game.end();
  await until(B.Game, "wait");
  assert.equal(B.Game.save().net.sent.out, 0);
  assert.deepEqual([Net.mail(null, 1), Net.mail({ kind: "direct", id: "abc123", code: "x", sent: { rd: 1, l: [], code: "y" } }, 1)], [[], []]);
  A.Game.quit();
  B.Game.quit();
});

test("Ein früher Brief bleibt liegen, auch wenn das Spiel geschlossen wird", async () => {
  const { A, B } = await pair();
  await Promise.all([until(A.Game, "plan"), until(B.Game, "plan")]);
  plan(A);
  A.Game.end();
  await until(A.Game, "wait");
  const a = send(A);
  // B plant noch. Falsches verdrängt den Brief nicht
  B.Net.arrive("Hi, my move: " + a);
  assert.throws(() => B.Net.arrive(Net.letter("zzzzzz", B.Game.S, 1, [])), /another game/);
  assert.throws(() => B.Net.arrive("hello"), /no TideWar code/);
  plan(B);
  const s1 = clean(B.Game.save());
  assert.equal(s1.net.got, a);
  B.Game.quit();
  // Während der Planung geschlossen
  const B1 = reopen(s1);
  await until(B1.Game, "plan");
  assert.deepEqual(clean(B1.Game.l), s1.l);
  B1.Game.end();
  await until(B1.Game, "wait");
  const s2 = clean(B1.Game.save());
  B1.Game.quit();
  // Versiegelt, aber noch nicht abgeschickt geschlossen: Die Runde wartet weiter auf den eigenen Brief
  const B2 = reopen(s2);
  await until(B2.Game, "wait");
  await rest();
  assert.deepEqual([B2.Net.open, B2.Game.S.rd, B2.Net.id], [true, 1, A.Net.id]);
  const b = send(B2);
  assert.equal(b, s2.net.sent.code, "derselbe Brief wie vor dem Schließen");
  const s3 = clean(B2.Game.save());
  B2.Net.go();
  A.Net.arrive(b);
  await Promise.all([until(A.Game, "plan"), until(B2.Game, "plan")]);
  assert.equal(A.Game.S.rd, 2);
  assert.deepEqual(essence(A.Game.S), essence(B2.Game.S));
  B2.Game.quit();
  // Kopiert und beides da: Nach dem Öffnen fehlt nur noch der Knopf
  const B3 = reopen(s3);
  await until(B3.Game, "wait");
  B3.Net.go();
  await until(B3.Game, "plan");
  assert.deepEqual(essence(A.Game.S), essence(B3.Game.S));
  // Was im Spielstand liegt und nicht passt, hält nichts auf
  for (const got of [a, "TW3Oabcdef.kaputt", "Unfug", scrawl(A.Net.id, A.Game.S, 1, "q9")]) {
    const s = clean(B3.Game.save());
    s.net.got = got;
    const K = reopen(s);
    await until(K.Game, "plan");
    K.Game.end();
    await until(K.Game, "wait");
    await rest();
    assert.deepEqual([K.Net.open, K.Game.S.rd, K.Game.save().net.got], [true, 2, ""]);
    K.Game.quit();
  }
  A.Game.quit();
  B3.Game.quit();
});

test("Falsche Briefe werden abgelehnt, die Partie wartet weiter", async () => {
  const { A, B } = await pair();
  await Promise.all([until(A.Game, "plan"), until(B.Game, "plan")]);
  const old = [];
  for (let i = 0; i < 2; i++) {
    for (const K of [A, B]) K.Game.end();
    await Promise.all([until(A.Game, "wait"), until(B.Game, "wait")]);
    const a = send(A),
      b = send(B);
    old.push(b);
    if (i == 1) {
      assert.throws(() => A.Net.arrive(a), /your own orders/);
      assert.throws(() => A.Net.arrive(old[0]), /round 1/);
      const x = Net.letter("zzzzzz", A.Game.S, 2, []);
      assert.throws(() => A.Net.arrive(x), /another game/);
      const S = A.Sim.clone(A.Game.S);
      S.fund[1] += 100;
      assert.throws(() => A.Net.arrive(A.Net.letter(A.Net.last.id, S, 2, [])), /no longer match/);
      assert.equal(A.Game.phase, "wait");
      assert.ok(A.Net.open);
    }
    A.Net.arrive(b);
    B.Net.arrive(a);
    await Promise.all([until(A.Game, "plan"), until(B.Game, "plan")]);
  }
  assert.deepEqual(essence(A.Game.S), essence(B.Game.S));
  A.Game.quit();
  B.Game.quit();
});

test("Nach dem Schließen geht es mit denselben Befehlen weiter", async () => {
  const { A, B } = await pair();
  await Promise.all([until(A.Game, "plan"), until(B.Game, "plan")]);
  // Schon in der Planung gespeichert: Befehle bleiben erhalten
  plan(A);
  const s0 = clean(A.Game.save());
  assert.equal(s0.net.id, A.Net.last.id);
  assert.equal(s0.net.sent, null);
  A.Game.end();
  await until(A.Game, "wait");
  const a = send(A),
    s1 = clean(A.Game.save());
  assert.equal(s1.net.sent.rd, 1);
  A.Game.quit();
  assert.ok(!A.Net.open);

  // Neu geöffnet, bevor der Zug fertig war
  const A0 = load();
  A0.Game.resume(s0, A0.Net.link(s0.net)).catch(() => {});
  await until(A0.Game, "plan");
  assert.deepEqual(clean(A0.Game.l), s0.l);
  A0.Game.quit();

  // Neu geöffnet, nachdem der Brief schon unterwegs war: wartet sofort, mit demselben Brief
  const A1 = load();
  A1.Game.resume(s1, A1.Net.link(s1.net)).catch(() => {});
  await until(A1.Game, "wait");
  assert.equal(A1.Net.letter(s1.net.id, A1.Game.S, 1, A1.Game.l), a);
  plan(B);
  B.Game.end();
  await until(B.Game, "wait");
  const b = send(B);
  A1.Net.arrive(b); // der eigene Brief ging schon vor dem Schließen hinaus
  B.Net.arrive(a);
  await Promise.all([until(A1.Game, "plan"), until(B.Game, "plan")]);
  assert.equal(A1.Game.S.rd, 2);
  assert.deepEqual(essence(A1.Game.S), essence(B.Game.S));
  // In der neuen Runde sind die alten Befehle nicht mehr gesperrt
  assert.equal(A1.Game.l.length, 0);
  A1.Game.quit();
  B.Game.quit();
});

test("Briefe von fremder Hand: verständlich abgelehnt, nichts bleibt hängen", async () => {
  const { A, B } = await pair();
  await Promise.all([until(A.Game, "plan"), until(B.Game, "plan")]);
  const id = A.Net.id,
    S = A.Game.S,
    u = S.U.find((u) => u.p == 2),
    N = (x) => x.toString(36);
  assert.throws(() => load().Net.arrive(mail(B)), /Open the game these orders belong to/);
  for (const [text, say] of [
    [A.Net.last.code, /This is the invitation/],
    [scrawl(id, S, 2, "", 2), /round 2, but this device is still in round 1/],
    [scrawl(id, S, 2, "", 0), /round 0, which is over/],
    [forge("O", id, "1|2|zzz|"), /no longer match/],
    [forge("O", id, "1|7|1|"), /another version/],
    [forge("O", id, "1|2"), /another version/],
    [forge("O", id, "||||"), /another version/],
    [forge("O", id, "-1|2|1|"), /another version/],
    [scrawl(id, S, 2, "q1,2"), /another version/],
    [scrawl(id, S, 2, "m" + N(u.id) + ",789"), /another version/], // Richtungen gibt es nur von 0 bis 5
    [scrawl(id, S, 2, "m" + N(u.id)), /another version/],
    [scrawl(id, S, 2, "mzzz,12"), /another version/],
    [scrawl(id, S, 2, "a1,2;;;{}"), /another version/],
  ]) {
    assert.throws(() => A.Net.arrive(text), say, text);
    assert.deepEqual([A.Game.phase, A.Game.S.rd, A.Game.save().net.got], ["plan", 1, ""]);
  }
  // Unerlaubtes in einem sonst gültigen Brief fällt weg, die Runde läuft
  A.Net.arrive(scrawl(id, S, 2, `a${N(u.id)},zzzz;p9;p1,zz,zz;x3;bT,0,0;b%,1,1;bconstructor,2,2;u1,2,3,4;m${N(u.id)},${"3".repeat(80)}`));
  A.Game.end();
  await until(A.Game, "wait");
  A.Net.go();
  await until(A.Game, "plan");
  assert.equal(A.Game.S.rd, 2);
  assert.deepEqual(clean(A.Game.log[0][1]), []);
  A.Game.quit();
  B.Game.quit();
});

test("Einladungen von fremder Hand: nur bekannte Karten und Regeln", () => {
  const read = (o) => Net.read(forge("I", "abc123", typeof o == "string" ? o : JSON.stringify(o))).setup,
    good = { map: "k1", host: 1, name: "Green Valley", opt: { seed: 5, fog: 1, co: ["holt", null] } };
  // Der Stand der Regeln reist mit. Steht keiner darin, ist sie von früher, und die Partie gilt nach den Regeln von damals
  const old = { ...good, opt: { ...good.opt, v: 3 } };
  assert.deepEqual(read(good), old);
  assert.deepEqual(read(old), old);
  assert.deepEqual(read({ ...good, opt: { ...good.opt, v: Sim.RULES } }).opt.v, Sim.RULES);
  assert.deepEqual(read({ ...good, map: "KELP-4471", mehr: 1 }), { ...old, map: "KELP-4471" });
  assert.equal(read({ ...good, name: "  <b>x</b>\n\t y " + "z".repeat(99) }).name, ("<b>x</b> y " + "z".repeat(99)).slice(0, 60));
  assert.equal(read({ ...good, name: { a: 1 } }).name, "");
  for (const [o, say] of [
    ["", /damaged|incomplete|another version/],
    ["{", /another version/],
    ["null", /another version/],
    ["[]", /another version/],
    [{ ...good, host: 3 }, /another version/],
    [{ ...good, host: "1" }, /another version/],
    [{ ...good, map: ["k1"] }, /another version/],
    [{ ...good, map: "k99" }, /chart your version/],
    [{ ...good, map: "__proto__" }, /chart your version/],
    // Kennt diese Version eine Regel nicht, liefen die Partien auseinander: lieber gleich sagen
    [{ ...good, opt: null }, /another version/],
    [{ ...good, opt: { fog: 1 } }, /another version/],
    [{ ...good, opt: { ...good.opt, seed: -1 } }, /another version/],
    [{ ...good, opt: { ...good.opt, neu: 1 } }, /another version/],
    [{ ...good, opt: { ...good.opt, v: Sim.RULES + 1 } }, /another version/],
    [{ ...good, opt: { ...good.opt, v: 2 } }, /another version/],
    [{ ...good, opt: { ...good.opt, co: ["holt", "niemand"] } }, /another version/],
    [{ ...good, opt: { ...good.opt, limit: "<img src=x>" } }, /another version/],
    [{ ...good, opt: { ...good.opt, mis: { id: "light" } } }, /another version/],
    [{ ...good, opt: { ...good.opt, tides: { intro: [], loop: [[1, 2]], mehr: 1 } } }, /another version/],
  ])
    assert.throws(() => read(o), say, JSON.stringify(o));
});

test("Regeln aus fremder Hand: Was Sim.tame durchlässt, ist spielbar", async () => {
  const z = rng(21),
    pick = (l) => l[Math.floor(z() * l.length)],
    some = (n, f) => Array.from({ length: Math.floor(z() * n) }, f),
    cos = [null, ...Object.keys(CO)],
    wave = () => [pick([-1, 0, 1]), pick([1, 2, 5, 99])],
    KNOWN = {
      seed: () => Math.floor(z() * 2 ** 32),
      mode: () => pick(["conquest", "domination"]),
      goal: () => pick([1, 40, 9999]),
      limit: () => pick([0, 1, 24, 999]),
      dawn: () => Math.floor(z() * 16),
      fog: () => pick([0, 1]),
      tide: () => pick([0, 1]),
      wx: () => pick([0, 1]),
      drops: () => pick([0, 1]),
      wild: () => pick([0, 1]),
      wx0: () => pick(Object.keys(WX)),
      ban: () => some(20, () => pick(Object.keys(UN))).join(""),
      fund: () => [pick([0, 700, 99999]), pick([0, 700, 99999])],
      first: () => pick([0, 150, 9999]),
      inc: () => [pick([0, 0.5, 10]), pick([0, 1, 10])],
      cp: () => [pick([0, 3.5, 12]), pick([0, 12])],
      co: () => [pick(cos), pick(cos)],
      tides: () => ({ intro: some(5, wave), loop: [wave(), ...some(5, wave)] }),
      v: () => pick([3, Sim.RULES]),
    },
    JUNK = [null, undefined, NaN, Infinity, -1, 0.5, 1e99, "", "1", "<img src=x onerror=1>", [], {}, [1], [null, null], ["holt"], [1, 2, 3], { intro: 1 }, { intro: [], loop: [] }, { intro: [[2, 2]], loop: [[0, 0]] }, true, () => 1],
    go = chaos(C),
    ok = sane(C);
  // Gutes bleibt unverändert, Schlechtes fällt weg, zweimal gezähmt ist einmal gezähmt
  let kept = 0;
  for (let i = 0; i < 3000; i++) {
    const o = {},
      good = {};
    for (const k in KNOWN)
      if (z() < 0.5) o[k] = good[k] = KNOWN[k]();
      else if (z() < 0.5) o[k] = pick(JUNK);
    if (z() < 0.3) o[pick(["mis", "hist", "toString", "__proto__", "over"])] = pick(JUNK);
    const t = Sim.tame(o);
    for (const k in good) assert.deepEqual(t[k], good[k], k);
    for (const k in t) assert.ok(k in KNOWN && (k in good || JSON.stringify(t[k]) == JSON.stringify(o[k])), k);
    assert.deepEqual(Sim.tame(t), t);
    kept += Object.keys(t).length;
    if (i % 12) continue;
    // Und jede solche Partie läuft
    const M = i % 24 ? Gen.list[(i / 12) % Gen.list.length].make() : Gen.make(Gen.parse("KELP-" + (i % 9999))),
      S = Sim.create(M, t);
    for (let r = 0; r < 4 && !S.over; r++) {
      Sim.step(S, { 1: go(S, 1, z), 2: go(S, 2, z) });
      ok(S, JSON.stringify(t));
    }
  }
  assert.ok(kept > 20000);
  for (const x of [null, undefined, 5, "abc", [], [1], () => 1]) assert.deepEqual(Sim.tame(x), {});
  // Der Gastgeber verschickt nur, was die andere Seite annimmt
  const K = load();
  await K.Net.host({ map: "k1", me: 2, name: "x", opt: { fog: 1, neu: 1, mis: {}, co: ["holt", "fremd"] } });
  const s = await K.Net.join(K.Net.last.code);
  assert.deepEqual([s.me, s.map, Object.keys(s.opt).sort()], [1, "k1", ["fog", "seed", "v"]]);
});

test("Zufällige Briefe mit gültiger Prüfsumme: kein Absturz, kein Regelbruch", async () => {
  const z = rng(33),
    pick = (l) => l[Math.floor(z() * l.length)],
    go = chaos(C),
    ok = sane(C),
    cos = Object.keys(CO),
    ABC = [..."0123456789abcdefghijklmnopqrstuvwxyz,,,;;-ambupxTKIBR%"],
    junk = (n) => Array.from({ length: Math.floor(z() * n) }, () => pick(ABC)).join(""),
    /** Aus echten Befehlen werden falsche: Zeichen tauschen, streichen, einfügen, Befehle verdoppeln. */
    bend = (t) => {
      for (let n = 1 + Math.floor(z() * 4); n--; ) {
        const i = Math.floor(z() * t.length),
          w = z();
        if (w < 0.6) t = t.slice(0, i) + pick(/[0-9]/.test(t[i]) ? [..."012345"] : /[,;]/.test(t[i]) ? [...",;"] : ABC) + t.slice(i + 1);
        else if (w < 0.7) t = t.slice(0, i) + t.slice(i + 1 + Math.floor(z() * 3));
        else if (w < 0.8) t = t.slice(0, i) + (z() < 0.7 ? pick([..."012345"]).repeat(1 + Math.floor(z() * 6)) : junk(4)) + t.slice(i);
        else t += ";" + pick(t.split(";"));
      }
      return t;
    },
    /** Alle Zahlen des Stands sind echte Zahlen. */
    whole = (x, at) => {
      if (typeof x == "number") assert.ok(Number.isFinite(x), at + " ist " + x);
      else if (x && typeof x == "object") for (const k in x) whole(x[k], at + "." + k);
    };
  const o = { gelesen: 0, abgelehnt: 0, erlaubt: 0, verworfen: 0 };
  for (let g = 0; g < 12; g++) {
    const S = Sim.create(Maps.classic(g % Maps.LV.length), { seed: g, fog: g % 2, co: [cos[g % cos.length], cos[(g * 3 + 1) % cos.length]], cp: [12, 12], fund: [2500, 2500] });
    for (let i = 0; i < 16 && !S.over; i++) {
      const real = { 1: go(S, 1, z), 2: go(S, 2, z) };
      for (let n = 0; n < 12; n++) {
        const p = 1 + (n % 2),
          text = n < 3 ? junk(60) : bend(Net.pack(S, real[p]) || junk(20)),
          q = Net.read(scrawl("abc123", S, p, text));
        assert.equal(q.l, text);
        let l;
        try {
          l = Net.unpack(S, q.l);
        } catch (x) {
          o.abgelehnt++;
          continue;
        }
        o.gelesen++;
        const good = Sim.check(S, p, l);
        assert.deepEqual(Sim.check(S, p, good), good);
        o.erlaubt += good.length;
        o.verworfen += l.length - good.length;
        const V = Sim.clone(S),
          at = `Partie ${g} Runde ${S.rd} Seite ${p}: ${text}`;
        Sim.step(V, { [p]: l, [3 - p]: real[3 - p] });
        ok(V, at);
        whole(V, at);
      }
      Sim.step(S, real);
    }
  }
  console.log("   " + JSON.stringify(o));
  assert.ok(o.gelesen > 500 && o.abgelehnt > 200 && o.erlaubt > 3000 && o.verworfen > 400);
  // Riesige Briefe bremsen nicht
  const S = Sim.create(Maps.classic(0), { seed: 3 }),
    t = performance.now();
  for (const text of ["a1,2;".repeat(60000), "m1," + "3".repeat(300000), "b".repeat(300000)]) {
    const l = Net.unpack(S, Net.read(scrawl("abc123", S, 1, text)).l);
    Sim.step(Sim.clone(S), { 1: l, 2: [] });
  }
  assert.ok(performance.now() - t < 4000, "Dauer " + (performance.now() - t));
});

test("Ein Gegner, der nur Unfug schickt, hält die Partie nicht auf", async () => {
  // Saat 1012 endet vorher: Wer nur Unfug schickt, verliert sein HQ
  for (const seed of [1000, 1012]) await junk(seed);
});
async function junk(seed) {
  const { A, B } = await pair("letter", { fund: [3000, 3000], seed }),
    z = rng(9),
    ok = sane(A);
  B.Game.quit();
  for (let i = 0; i < 16 && !A.Game.S.over; i++) {
    await until(A.Game, "plan");
    plan(A);
    A.Game.end();
    await until(A.Game, "wait");
    A.Net.posted();
    const S = A.Game.S,
      rd = S.rd;
    for (let n = 0; A.Game.S.rd == rd && n < 40; n++) {
      const text = n > 30 ? "" : Net.pack(S, chaos(A)(S, 2, z)).replace(/[0-9a-z]/g, (c) => (z() < 0.12 ? "0123456789abcxz"[Math.floor(z() * 15)] : c));
      try {
        A.Net.arrive(scrawl(A.Net.id, S, 2, text));
      } catch (x) {
        assert.match(x.message, /another version/);
      }
      await rest(3);
    }
    assert.ok(A.Game.S.over || A.Game.S.rd == rd + 1, `Saat ${seed}: Runde ${rd} geht nicht weiter`);
    ok(A.Game.S, "Runde " + rd);
  }
  assert.ok(A.Game.S.over == 1 || A.Game.S.rd == 17, `Saat ${seed}: Ende in Runde ${A.Game.S.rd}`);
  A.Game.quit();
}

test("Direkter Weg über eine gemeinsame Datenbank", async () => {
  const D = new Map(),
    ears = new Map(),
    doc = (n) => ({
      get: async () => ({ exists: D.has(n), data: () => clean(D.get(n)) }),
      set: async (v) => {
        D.set(n, clean(v));
        (ears.get(n) || []).forEach((f) => f({ exists: true, data: () => clean(v) }));
      },
      onSnapshot(f) {
        ears.set(n, [...(ears.get(n) || []), f]);
        setTimeout(() => f({ exists: D.has(n), data: () => clean(D.get(n)) }));
        return () => ears.set(n, (ears.get(n) || []).filter((x) => x !== f));
      },
    });
  globalThis.window = { claude: { use: async () => ({ doc }) } };
  try {
    const { A, B } = await pair("direct");
    assert.ok(A.Net.kinds().find((k) => k.id == "direct").ok);
    for (let i = 0; i < 5; i++) {
      await Promise.all([until(A.Game, "plan"), until(B.Game, "plan")]);
      assert.deepEqual(essence(A.Game.S), essence(B.Game.S));
      plan(A);
      plan(B);
      const rd = A.Game.S.rd;
      A.Game.end();
      if (i % 2) await tick();
      B.Game.end();
      for (let j = 0; j < 500 && (A.Game.S.rd == rd || B.Game.S.rd == rd); j++) await tick();
    }
    await Promise.all([until(A.Game, "plan"), until(B.Game, "plan")]);
    assert.equal(A.Game.S.rd, 6);
    assert.deepEqual(essence(A.Game.S), essence(B.Game.S));
    A.Game.quit();
    B.Game.quit();
    // Nach dem Verlassen hört niemand mehr zu
    assert.equal([...ears.values()].flat().length, 0);
  } finally {
    delete globalThis.window;
  }
});

test("Einladung: Link, wo ihn jemand öffnen kann, sonst nur der Code", async () => {
  const invite = async (K) => {
      const { code, url } = await K.Net.host({ map: "k1", opt: {}, me: 1, name: "Letter" });
      assert.equal(K.Net.read(url).kind, "invite");
      return url == code ? "Code" : url.split("#")[0];
    },
    direct = (K) => K.Net.kinds().find((k) => k.id == "direct").ok;
  const K = load();
  assert.equal(await invite(K), "Code"); // ohne Adresse (Node, file://)
  assert.ok(Number.isInteger(K.Net.last.setup.opt.seed), "ohne Saat wird eine gewürfelt");
  globalThis.location = { protocol: "https:", href: "https://example.test/tidewar/?mute#alt" };
  try {
    assert.equal(await invite(load()), "https://example.test/tidewar/");
    // Als Artefakt: Die Adresse gehört dem Rahmen. Den direkten Weg gibt es nur mit Datenbank.
    for (const [use, ok] of [
      [async () => null, false],
      [async () => Promise.reject(new Error("nein")), false],
      [undefined, false],
      [async () => ({ doc: () => ({}) }), true],
    ]) {
      globalThis.window = { claude: { use } };
      const K = load();
      assert.equal(await invite(K), "Code");
      assert.equal(direct(K), false, "vor der Antwort");
      await rest();
      assert.equal(direct(K), ok, "nach der Antwort");
      if (!ok) await assert.rejects(K.Net.host({ map: "k1", opt: {}, me: 1 }, "direct"), /shared version/);
    }
  } finally {
    delete globalThis.location;
    delete globalThis.window;
  }
});
