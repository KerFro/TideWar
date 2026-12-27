// Zwei Spieler an einer Tastatur: der Tisch und die beiden Plätze.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { core, essence } from "./lib/core.mjs";
import { tick, trio } from "./lib/duo.mjs";

const plain = (x) => JSON.parse(JSON.stringify(x)),
  map = (i) => (C) => C.Maps.classic(i),
  same = (X, what) => X.P.forEach((G, i) => i && assert.deepEqual(essence(G.S), essence(X.P[0].S), `${what}: Platz ${i} und Tisch`));

// ---------- Ablauf ohne Browser ----------
test("Beide planen zugleich, einer zieht, der andere greift an; weiter geht es erst, wenn beide fertig sind", async () => {
  const X = trio({ M: map(0), opt: { seed: 3, co: ["holt", "okoro"] } }),
    [T, A, B] = X.P;
  for (let rd = 1; rd <= 6; rd++) {
    await X.plan(rd);
    same(X, "Runde " + rd);
    // In ungeraden Runden zieht Spieler 1, in geraden Spieler 2; der andere greift in derselben Runde an
    assert.deepEqual([A.role(), B.role()], rd % 2 ? ["M", "A"] : ["A", "M"]);
    assert.deepEqual([A.p, A.viewer, B.p, B.viewer], [1, 1, 2, 2]);
    A.advise(), B.advise();
    const l = [plain(A.l), plain(B.l)],
      [first, last] = rd % 3 ? [A, B] : [B, A];
    first.end();
    await X.until(() => first.phase == "wait");
    for (let i = 0; i < 20; i++) await tick();
    assert.deepEqual([T.phase, T.S.rd, last.phase, last.S.rd], ["split", rd, "plan", rd], "der andere plant in Ruhe weiter");
    last.end();
    await X.until(() => T.S.rd == rd + 1);
    assert.deepEqual(plain(T.log.at(-1)), l, "es gelten genau die Befehle beider Plätze");
  }
  await X.plan(7);
  same(X, "am Ende");
  assert.deepEqual(X.shows, [2, 3, 4, 5, 6, 7], "ohne Nebel führt der Tisch jede Runde vor");
  X.quit();
});

test("Ganze Partien auf verschiedenen Karten: Tisch und Plätze bleiben gleich, am Ende gibt es genau ein Ergebnis", async () => {
  for (const [i, opt] of [[1, { fog: 1 }], [3, { fog: 0, wild: 1 }], [4, { fog: 1, mode: "domination", goal: 30 }]]) {
    const X = trio({ M: map(i), opt: { seed: 40 + i, wx: 1, drops: 1, limit: 9, co: ["nyx", "holt"], ...opt } }),
      [T, A, B] = X.P;
    for (;;) {
      await X.plan();
      if (T.phase == "over") break;
      same(X, `Karte ${i}, Runde ${T.S.rd}`);
      A.advise(), B.advise();
      const n = T.log.length;
      B.end(), A.end();
      await X.until(() => T.log.length > n);
    }
    await X.until(() => A.phase == "over" && B.phase == "over");
    same(X, `Karte ${i}, Ergebnis`);
    assert.equal(X.over.length, 1);
    assert.ok(X.shows.includes(T.S.rd), "die letzte Runde läuft auf dem Tisch, auch mit Nebel");
    assert.equal(X.shows.length, opt.fog ? 1 : T.log.length);
    X.quit();
  }
});

test("Doch noch nicht fertig: Wer versiegelt hat, holt seine Befehle zurück, solange der andere noch plant", async () => {
  const X = trio({ M: map(0), opt: { seed: 6 } }),
    [T, A, B] = X.P;
  await X.plan(1);
  A.advise();
  const l = plain(A.l);
  assert.ok(l.length > 3);
  assert.ok(!A.unseal(), "beim Planen gibt es nichts zurückzuholen");
  A.end();
  await X.until(() => A.phase == "wait" && X.table.st[1] == "ready");
  assert.equal(X.post.filter(([p, m]) => p == 2 && m.k == "mate").at(-1)[1].st, "ready", "der andere erfährt, dass Spieler 1 fertig ist");
  assert.ok(A.unseal());
  await X.until(() => A.phase == "plan");
  assert.equal(X.table.st[1], "plan");
  assert.deepEqual(plain(A.l), l, "die Befehle sind noch da");
  assert.ok(A.canUndo(), "und lassen sich weiter zurücknehmen");
  A.undo();
  const l2 = plain(A.l);
  assert.notDeepEqual(l2, l);
  A.end(), B.end();
  await X.until(() => T.log.length == 1);
  assert.deepEqual(plain(T.log[0]), [l2, []]);
  await X.plan(2);
  same(X, "Runde 2");
  X.quit();
});

test("Zurückholen und Abschließen im selben Augenblick: Was zuerst auf dem Tisch liegt, gilt, und nichts bleibt hängen", async () => {
  for (const first of [0, 1]) {
    const X = trio({ M: map(0), opt: { seed: 6 } }),
      [T, A, B] = X.P;
    await X.plan(1);
    A.advise(), A.end();
    await X.until(() => A.phase == "wait" && X.table.st[1] == "ready");
    if (!first) B.end();
    while (!first && X.heard.at(-1)[0] != 2) await null; // erst jetzt sind seine Befehle unterwegs
    A.unseal();
    if (first) {
      B.end();
      // Der Widerruf war schneller: A plant wieder, B wartet
      await X.until(() => A.phase == "plan" && B.phase == "wait");
      for (let i = 0; i < 20; i++) await tick();
      assert.equal(T.log.length, 0);
      A.end();
    }
    await X.until(() => T.log.length == 1);
    await X.plan(2);
    same(X, "Runde 2");
    // Ein Widerruf aus der letzten Runde darf die neue nicht stören
    X.table.hear(1, { k: "open", rd: 1 });
    X.table.hear(1, { k: "seal", rd: 1, l: [] });
    X.table.hear(1, { k: "plan", rd: 1, l: [{ t: "h", u: 1 }] });
    assert.deepEqual([X.table.st[1], T.save().l], ["plan", []]);
    X.quit();
  }
});

test("Mit Nebel sieht jeder die Runde auf seinem Platz, aus eigener Sicht; der Tisch wartet, bis beide fertig sind", async () => {
  const seen = [[], [], []],
    rounds = [0, 0, 0],
    X = trio(
      { M: map(1), opt: { seed: 9, fog: 1 } },
      {
        wire: (G, i) => {
          G.on("ev", (e, { n, of, ...x }) => void seen[i].push(JSON.stringify([e, x])));
          G.on("missed", () => rounds[i]++);
        },
      },
    ),
    [T, A, B] = X.P;
  for (let rd = 1; rd <= 5; rd++) {
    await X.plan(rd);
    A.advise(), B.advise(), A.end(), B.end();
    await X.until(() => T.S.rd == rd + 1);
  }
  await X.plan(6);
  assert.deepEqual([X.shows, seen[0], rounds], [[], [], [5, 0, 0]], "der Tisch führt nichts vor, er erfährt nur davon");
  for (const p of [1, 2]) {
    const l = [];
    X.P[p].recall(p, (e, o) => l.push(JSON.stringify([e, o])));
    assert.ok(l.length > 20);
    assert.deepEqual(seen[p], l, `Platz ${p} sieht genau, was Seite ${p} sehen darf`);
  }
  assert.notDeepEqual(seen[1], seen[2]);
  X.quit();

  // Ohne Nebel ist es umgekehrt, es sei denn, die beiden wollen geteilt bleiben
  for (const own of [false, true]) {
    const n = [0, 0, 0],
      X = trio({ M: map(1), opt: { seed: 9 } }, { apart: () => own, wire: (G, i) => G.on("beat", () => void n[i]++) });
    await X.plan(1);
    for (const p of [1, 2]) X.P[p].advise(), X.P[p].end();
    await X.plan(2);
    assert.deepEqual(n.map((x) => x > 0), own ? [false, true, true] : [true, false, false]);
    X.quit();
  }
});

test("Die große Vorführung beginnt auf den Plätzen erst, wenn der Tisch sie zeigen kann; geht er vorher zu, beginnt sie gar nicht", async () => {
  for (const shut of [false, true]) {
    let go = null;
    const X = trio({ M: map(0), opt: { seed: 3 } }, { show: () => new Promise((r) => (go = r)) }),
      [T, A, B] = X.P,
      played = () => X.post.filter(([, m]) => m.k == "play").map(([p, m]) => [p, m.apart]),
      rest = async () => {
        for (let i = 0; i < 20; i++) await tick();
      };
    await X.plan(1);
    A.advise(), A.end(), B.end();
    await X.until(() => go, "Der Tisch macht sich bereit");
    await rest();
    // Sonst spränge das Bild der Hälften schon auf das Ergebnis, während sie noch zu sehen sind
    assert.deepEqual([played(), A.phase, B.phase], [[], "wait", "wait"]);
    if (shut) T.quit();
    go();
    await rest();
    assert.deepEqual(played(), shut ? [] : [[1, false], [2, false]]);
    if (!shut) {
      go = null;
      await X.plan(2);
      same(X, "Runde 2");
      assert.deepEqual(X.told.filter((k) => /show|watch/.test(k)), ["show"]);
    }
    assert.equal(X.boom, null);
    X.quit();
  }
  // Sieht jeder für sich zu, erfährt es der Bildschirm, und zwar bevor die Plätze loslegen
  const log = [],
    X = trio({ M: map(1), opt: { seed: 9, fog: 1 } });
  await X.plan(1);
  X.told.push = (k) => log.push(k);
  X.post.push = ([p, m]) => log.push(m.k + p);
  for (const p of [1, 2]) X.P[p].advise(), X.P[p].end();
  await X.until(() => log.includes("play2"));
  const l = log.filter((k) => /show|watch|play/.test(k));
  assert.deepEqual(l, ["watch", "play1", "play2"]);
  X.quit();
});

test("Den Auftakt sieht jeder höchstens einmal, auch wenn der Tisch in der ersten Runde neu austeilt", async () => {
  const X = trio({ M: map(0), opt: { seed: 8 } }),
    fresh = (p) => X.post.filter(([q, m]) => q == p && m.k == "deal").map(([, m]) => m.fresh);
  await X.plan(1);
  assert.deepEqual([fresh(1), fresh(2)], [[true], [true]]);
  X.table.deal(2);
  await X.plan(1);
  assert.deepEqual([fresh(1), fresh(2)], [[true], [true, false]]);
  X.P[1].end(), X.P[2].end();
  await X.plan(2);
  X.table.deal(1);
  await X.plan(2);
  assert.deepEqual([fresh(1), fresh(2)], [[true, false], [true, false]]);
  X.quit();
});

test("Rührt sich in einer Runde nichts, bleiben alle auf ihren Plätzen; der erste Zug holt den Tisch hervor", async () => {
  const n = [0, 0, 0],
    X = trio({ M: map(0), opt: { seed: 5 } }, { wire: (G, i) => G.on("beat", () => void n[i]++) }),
    [T, A, B] = X.P;
  for (let rd = 1; rd <= 3; rd++) {
    await X.plan(rd);
    A.end(), B.end();
    await X.until(() => T.S.rd == rd + 1);
  }
  await X.plan(4);
  same(X, "nach drei leeren Runden");
  assert.deepEqual([X.shows, n[0], n[1] > 0, n[2] > 0], [[], 0, true, true], "Runde und Gezeiten zeigt jeder Platz selbst");
  assert.ok(B.role() == "M" && B.advise() > 0);
  A.end(), B.end();
  await X.plan(5);
  assert.deepEqual(X.shows, [5]);
  X.quit();
});

test("Letzte Runde noch einmal: Auf dem Platz läuft sie aus eigener Sicht, auch nach dem Laden und nach dem Austeilen", async () => {
  for (const fog of [0, 1]) {
    const seen = {},
      wire = (G, i) =>
        G.on("ev", (e, { n, of, ...x }) => {
          const k = `${i}/${G.log.length}${G.encore ? "+" : ""}`;
          (seen[k] = seen[k] || []).push(JSON.stringify([e, x]));
        }),
      twice = async (X, what) => {
        for (const p of [1, 2]) {
          const G = X.P[p],
            l = plain(G.l);
          assert.equal(await G.rerun(), true);
          assert.deepEqual([G.p, G.viewer, G.phase, plain(G.l)], [p, p, "plan", l], what);
          // Ohne Nebel ist sie am Tisch gelaufen; hier zeigt sie, was diese Seite sehen durfte
          const want = [];
          G.recall(p, (e, o) => want.push(JSON.stringify([e, o])), 0, 1);
          assert.ok(want.length > 3);
          assert.deepEqual(seen[`${p}/3+`], want, `${what}, Platz ${p}, Nebel ${fog}`);
          if (fog && seen[`${p}/3`]) assert.deepEqual(seen[`${p}/3`], want);
          delete seen[`${p}/3+`];
        }
      },
      X = trio({ M: map(1), opt: { seed: 4, fog } }, { wire });
    for (let rd = 1; rd <= 3; rd++) {
      await X.plan(rd);
      if (rd == 1) assert.equal(await X.P[1].rerun(), false, "vor der ersten Runde gibt es nichts zu sehen");
      for (const p of [1, 2]) X.P[p].advise(), X.P[p].end();
    }
    await X.plan(4);
    for (const p of [1, 2]) X.P[p].advise();
    await twice(X, "gleich danach");
    X.table.deal(2);
    await X.plan(4);
    await twice(X, "neu ausgeteilt");
    const s = plain(X.P[0].save());
    X.quit();
    const Y = trio({ s }, { wire });
    await Y.plan(4);
    await twice(Y, "nach dem Laden");
    Y.quit();
  }
});

test("Wer langsamer zusieht, hält die nächste Runde auf: Beide beginnen zugleich zu planen", async () => {
  let go = null;
  const X = trio({ M: map(1), opt: { seed: 9, fog: 1 } }, { wire: (G, i) => i == 2 && G.on("beat", () => go || new Promise((r) => (go = r))) }),
    [T, A, B] = X.P;
  await X.plan(1);
  for (const G of [A, B]) G.advise(), G.end();
  await X.until(() => go && X.table.st[1] == "");
  for (let i = 0; i < 30; i++) await tick();
  assert.deepEqual([A.phase == "plan", B.phase, X.table.st[2], T.phase == "split"], [false, "play", "watch", true]);
  const r = go;
  go = 1;
  r();
  await X.plan(2);
  X.quit();
});

test("Mit den vier Richtungen kommt der Cursor von jedem Ziel zu jedem anderen, und das zügig", () => {
  const src = readFileSync(new URL("../tidewar/js/seat.js", import.meta.url), "utf8"),
    a = src.indexOf("  function hop("),
    hop = new Function("hypot", "abs", src.slice(a, src.indexOf("\n  }\n", a) + 5) + "return hop")(Math.hypot, Math.abs),
    DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]],
    ALL = [...DIRS, [1, 1], [1, -1], [-1, 1], [-1, -1]];
  assert.ok(a > 0);
  const { Hex } = core();
  let seed = 11,
    lost = 0,
    sum = 0,
    n = 0;
  const rnd = (k) => ((seed = (seed * 16807) % 2147483647) / 2147483647) * k | 0,
    /** Schritte von s zu jedem erreichbaren Ziel. */
    ways = (l, s, dirs) => {
      const m = new Map([[s, 0]]);
      for (const x of m.keys()) for (const [dx, dy] of dirs) ((t) => t && !m.has(t) && m.set(t, m.get(x) + 1))(hop(l, x, dx, dy, true));
      return m;
    };
  for (let i = 0; i < 12000; i++) {
    // Zwei bis zehn Ziele rund um einen Schützen, bis sieben Felder weit
    const R = 1 + rnd(7),
      ring = [];
    for (let c = 0; c < 15; c++) for (let r = 0; r < 15; r++) if (Hex.dist({ c, r }, { c: 7, r: 7 }) && Hex.dist({ c, r }, { c: 7, r: 7 }) <= R) ring.push({ x: Hex.pos(c, r)[0], y: Hex.pos(c, r)[1] });
    const l = Array.from({ length: Math.min(ring.length, 2 + rnd(9)) }, () => ring.splice(rnd(ring.length), 1)[0]);
    for (const s of l) {
      const m = ways(l, s, DIRS);
      if (m.size < l.length) lost++;
      for (const k of m.values()) (sum += k), n++;
      if (m.size < l.length) assert.equal(ways(l, s, ALL).size, l.length, "schräg geht es immer");
    }
  }
  assert.ok(lost < 12, lost + " Fälle, in denen es nur schräg weitergeht");
  assert.ok(sum / n < 1.5, "im Mittel " + sum / n + " Schritte");
  // Rund um einen Transporter: Liegt genau in der Richtung ein freies Feld, geht es dorthin und nicht schräg an ihm vorbei
  let odd = 0,
    even = 0;
  for (const r of [7, 8])
    for (let m = 3; m < 64; m++) {
      const l = Hex.DIR[r & 1].filter((_, i) => m & (1 << i)).map(([dc, dr]) => ({ x: Hex.pos(7 + dc, r + dr)[0], y: Hex.pos(7 + dc, r + dr)[1] }));
      for (const s of l) {
        assert.equal(ways(l, s, DIRS).size, l.length, "von jedem Feld auf jedes andere");
        for (const dx of [1, -1]) {
          const to = l.find((b) => Math.abs(b.y - s.y) < 1e-6 && (b.x - s.x) * dx > 0);
          if (to) hop(l, s, dx, 0, true) === to ? even++ : odd++;
        }
      }
    }
  assert.deepEqual([odd, even > 100], [0, true]);
});

test("Auf jeder Tastatur steht zu jeder Taste, was wirklich darauf steht, auch wenn der Browser sie nicht verrät", () => {
  const src = readFileSync(new URL("../tidewar/js/split.js", import.meta.url), "utf8"),
    split = (language) => new Function("navigator", src + "\nreturn Split")({ language }),
    US = [
      { up: "W", left: "A", down: "S", right: "D", go: "Space" },
      { up: "↑", left: "←", down: "↓", right: "→", go: "Enter" },
    ],
    FR = [{ ...US[0], up: "Z", left: "Q" }, US[1]];
  for (const [l, want] of [["en-US", US], ["en-GB", US], ["", US], ["fr-CA", US], ["nl-NL", US], ["de-DE", US], ["de", US], ["fr-CH", US], ["cs-CZ", US], ["fr-FR", FR], ["fr", FR], ["nl-BE", FR]])
    assert.deepEqual([1, 2].map(split(l).caps), want, l || "unbekannt");
  // Jeder hat genau diese fünf Befehle, der Ziffernblock dazu die vier Schrägen, und keine Taste gehört beiden
  const { KEYS } = split("de");
  assert.deepEqual([...new Set(Object.values(KEYS[1]))].sort(), ["down", "go", "left", "right", "up"]);
  assert.deepEqual([...new Set(Object.values(KEYS[2]))].sort(), ["down", "go", "left", "ne", "nw", "right", "se", "sw", "up"]);
  assert.ok(!Object.keys(KEYS[1]).some((k) => k in KEYS[2]));
});

// ---------- Spielstand ----------
test("Im Spielstand liegen die angefangenen Befehle beider Spieler, und nach dem Laden machen beide da weiter", async () => {
  const X = trio({ M: map(0), opt: { seed: 6, fog: 1 } }),
    [T, A, B] = X.P;
  await X.plan(1);
  A.advise(), B.advise();
  const l = [plain(A.l), plain(B.l)];
  assert.ok(l[0].length > 2);
  // Jede Änderung meldet der Platz von selbst dem Tisch
  await X.until(() => T.desk[1].length == l[0].length && T.desk[2].length == l[1].length, "die Befehle liegen auf dem Tisch");
  let s = plain(T.save());
  assert.deepEqual([s.mode, s.me, s.l, s.l2], ["hot", 1, ...l]);
  A.end();
  await X.until(() => A.phase == "wait" && X.table.st[1] == "ready");
  s = plain(T.save());
  assert.deepEqual([s.l, s.l2], l, "auch, wenn einer schon fertig ist");
  X.quit();
  const Y = trio({ s });
  await Y.plan(1);
  same(Y, "nach dem Laden");
  assert.deepEqual([plain(Y.P[1].l), plain(Y.P[2].l)], l);
  assert.deepEqual([plain(Y.P[0].save().l), plain(Y.P[0].save().l2)], l, "Schließen vor dem Weiterspielen verliert auch nichts");
  Y.P[1].end(), Y.P[2].end();
  await Y.plan(2);
  assert.deepEqual(plain(Y.P[0].log[0]), l);
  s = plain(Y.P[0].save());
  assert.deepEqual([s.l, s.l2, s.log.length], [[], [], 1], "die neue Runde beginnt ohne Befehle");
  Y.quit();
});

test("Alte Spielstände zu zweit, in denen einer nach dem anderen plante, gehen weiter", async () => {
  const X = trio({ M: map(0), opt: { seed: 6 } });
  await X.plan(1);
  X.P[1].advise(), X.P[2].advise();
  const a = plain(X.P[1].l),
    b = plain(X.P[2].l).slice(0, 4),
    { l2, ...s } = plain(X.P[0].save());
  X.quit();
  // Spieler 1 war fertig (held), Spieler 2 mittendrin; oder erst Spieler 1 hatte angefangen
  for (const [old, want] of [[{ held: a, l: b }, [a, b]], [{ held: null, l: a }, [a, []]], [{ held: a, l: [] }, [a, []]]]) {
    const Y = trio({ s: { ...s, ...old } });
    await Y.plan(1);
    assert.deepEqual([plain(Y.P[1].l), plain(Y.P[2].l)], want);
    Y.quit();
  }
});

test("Sind im Spielstand nur die Befehle beschädigt, geht die Partie ohne sie weiter", async () => {
  const X = trio({ M: map(0), opt: { seed: 9 } });
  await X.plan(1);
  const s = plain(X.P[0].save());
  X.quit();
  for (const o of [{ l2: { a: 1 } }, { l2: "x" }, { l: 7 }, { l: { a: 1 }, l2: true }, { held: true }, { l2: undefined }, { l: [null], l2: [null, { t: "?" }] }]) {
    const Y = trio({ s: { ...plain(s), ...o } });
    await Y.plan(1);
    same(Y, JSON.stringify(o));
    assert.deepEqual([plain(Y.P[1].l), plain(Y.P[2].l), plain(Y.P[0].desk)], [[], [], { 1: [], 2: [] }], JSON.stringify(o));
    Y.quit();
  }
});

test("Wer während der entscheidenden Runde das Fenster schließt, behält die Befehle beider und spielt sie noch einmal", async () => {
  const C = core(),
    S = C.Sim.create(C.Maps.parse({ n: "Test", rows: Array(8).fill(".".repeat(12)), flats: false }), { wx: 0, drops: 0, tide: 0 }),
    add = (k, p, c, r, more) => S.U[S.U.push({ id: S.nid++, k, p, c, r, hp: C.UN[k].hp, x: 0, dig: 0, f: 0, ...more }) - 1],
    a = add("A", 1, 3, 3),
    t = add("T", 2, 5, 3, { hp: 1 }),
    shot = [{ t: "a", u: a.id, e: t.id }],
    move = [{ t: "m", u: t.id, path: [[6, 3]] }];
  S.mp = S.rd = 2;
  S.fund = [0, 0, 0];
  const saved = {},
    X = trio({ S }, { wire: (G, i) => !i && (G.on("phase", (k) => void (saved[k + G.S.over] = plain(G.save()))), G.on("after", (e) => void (e.e == "win" && (saved.win = plain(G.save()))))) }),
    [T, A, B] = X.P;
  await X.plan(2);
  assert.ok(A.put(shot[0]) && B.put(move[0]));
  await X.until(() => T.desk[1].length && T.desk[2].length, "beide Befehle liegen auf dem Tisch, noch ehe jemand fertig ist");
  assert.deepEqual([plain(T.save().l), plain(T.save().l2)], [shot, move]);
  assert.ok(A.undo());
  await X.until(() => !T.desk[1].length, "auch das Zurücknehmen kommt an");
  assert.ok(A.put(shot[0]));
  A.end(), B.end();
  await X.until(() => X.over.length);
  assert.deepEqual(X.over, [[1, 2]]);
  for (const k of ["play1", "win", "over1"]) {
    const s = saved[k];
    assert.deepEqual([s.S.over, s.S.rd, s.S.U.length, s.log.length, s.l, s.l2], [0, 2, 2, 0, shot, move], k);
  }
  X.quit();
  const Y = trio({ s: saved.play1 });
  await Y.plan(2);
  Y.P[1].end(), Y.P[2].end();
  await Y.until(() => Y.over.length);
  assert.deepEqual(Y.over, [[1, 2]], "nach dem Laden gewinnt wieder derselbe");
  Y.quit();
});

// ---------- Wenn etwas nicht zusammenpasst ----------
test("Weicht der Stand eines Platzes ab, teilt der Tisch die Partie neu aus; der andere merkt nichts", async () => {
  const X = trio({ M: map(0), opt: { seed: 8 } }),
    [T, A, B] = X.P;
  await X.plan(1);
  A.advise(), B.advise(), A.end(), B.end();
  // Vor der zweiten Runde verrechnet sich Platz 2
  B.on("round", () => void (B.S.rd == 2 && B.S.fund[2]++));
  await X.until(() => X.heard.some(([p, m]) => p == 2 && m.k == "lost"));
  await X.plan(2);
  same(X, "nach dem Austeilen");
  assert.equal(X.post.filter(([p, m]) => m.k == "deal" && p == 2).length, 2);
  assert.equal(X.post.filter(([p, m]) => m.k == "deal" && p == 1).length, 1);
  assert.equal(B.log.length, 1, "auch das Protokoll kommt mit");
  A.end(), B.end();
  await X.plan(3);
  same(X, "Runde 3");
  X.quit();
});

test("Lädt ein Platz mitten in der Runde neu, bekommt er seine Befehle zurück, und der andere plant weiter", async () => {
  const X = trio({ M: map(0), opt: { seed: 8, fog: 1 } }),
    [T, A, B] = X.P;
  await X.plan(1);
  A.advise(), B.advise();
  const l = plain(A.l);
  B.end();
  await X.until(() => X.table.st[2] == "ready");
  X.table.deal(1);
  assert.equal(X.table.st[1], "");
  await X.until(() => X.table.st[1] == "plan" && A.phase == "plan");
  assert.equal(B.phase, "wait", "Spieler 2 bleibt fertig");
  assert.deepEqual(plain(A.l), l);
  A.end();
  await X.until(() => T.log.length == 1);
  // Und mitten beim Zusehen: Der Tisch wartet nicht ewig auf jemanden, der die Runde nicht mehr sieht
  X.table.deal(2);
  await X.plan(2);
  same(X, "Runde 2");
  X.quit();
});

test("Vor dem Start warten alle, bis beide Spieler bereitsitzen; verlässt jemand die Partie, bleibt nichts zurück", async () => {
  const X = trio({ M: map(0), opt: { seed: 8 } }, { hold: true }),
    [T, A, B] = X.P;
  await X.until(() => X.table.up[1] && X.table.up[2]);
  for (let i = 0; i < 20; i++) await tick();
  assert.deepEqual([T.phase, A.phase, B.phase], ["split", "", ""], "geladen, aber noch plant niemand");
  X.table.release();
  await X.plan(1);
  A.advise(), A.end();
  await X.until(() => X.table.st[1] == "ready");
  T.quit();
  B.end();
  for (let i = 0; i < 20; i++) await tick();
  assert.equal(T.S, null);
  assert.equal(X.boom, null);
  X.quit();
});
