// Kampagne: Karten und Texte, Nachspiel, Speichern mitten im Einsatz, Untätigkeit, Gewinnbarkeit, Entscheidungen
// und ihre Folgen, Abdeckung aller Dialoge.
// Ausführen: node --test tests/campaign.test.mjs
// Dauertest mit mehr Partien, allen Medaillen und strengeren Siegquoten: FULL=1 node --test tests/campaign.test.mjs
// Die Partien spielt der Autopilot aus lib/missions.mjs in Threads (lib/pool.mjs). Jeder Thread lädt auch diese
// Datei; Tests meldet sie nur im Hauptthread an, die Funktion play ist der Auftrag für die Threads.
import test from "node:test";
import assert from "node:assert/strict";
import { isMainThread } from "node:worker_threads";
import { core, essence } from "./lib/core.mjs";
import { run, enemy, BOOK } from "./lib/missions.mjs";
// Im Thread ist pool.mjs selbst das Hauptmodul und wartet auf diese Datei: Dort darf sie es nicht einbinden
const { pool } = isMainThread ? await import("./lib/pool.mjs") : {};

const C = core([], ["CAST", "LOOK", "PROP"]),
  { AI, Campaign, Sim, Hex, Rules, UN, AT, CO, CAST, LOOK, PROP } = C,
  FULL = !!process.env.FULL,
  THREADS = 8,
  WIDTH = 110, // Zeichen je Dialogzeile
  HINT = 90, // Zeichen je Erklärung eines Ziels
  TALK = 3, // Zeilen je Gespräch
  BREATH = 5, // Zeilen je Runde
  MOODS = ["neutral", "smile", "grim", "angry", "shock"],
  CUES = ["flood", "loss", "name", "flank", "ambush", "siege", "power", "idle"],
  list = Campaign.list,
  get = (id) => list.find((m) => m.id == id);

// Was der Spieler aus früheren Missionen mitbringen kann: nichts, das Beste, das Schlechteste
const BEST = {
    spared: 2, cargo: ["Flour", "Diesel", "Shells", "Medicine", "Mail"], boats: 3, cooks: 1, rang: 1, tanks: 4,
    names: 1, moth: 1, back: 6, levi: 1, hut: 1, coats: 8, brandt: 1,
  },
  WORST = { spared: 0, cargo: [], boats: 0, cooks: 0, rang: 0, tanks: 0, names: 0, moth: 0, back: 0, levi: 0, hut: 0, coats: 0, brandt: 0 },
  PASTS = [{}, BEST, WORST];
const copy = (v) => JSON.parse(JSON.stringify(v));

/** Gespräche je Mission als [Kürzel, [[wer, Muster], …], Kamerafahrt davor], die langen zuerst. */
const TALKS = Object.fromEntries(
  list.map((m) => [
    m.id,
    Object.entries(m.talk)
      .map(([k, l]) => [
        k,
        l
          .filter(([who]) => who != "@")
          .map(([who, t]) => [who, new RegExp("^" + t.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\w+\}/g, ".*") + "$")]),
        l[0][0] == "@" && l[0][1],
      ])
      .sort((a, b) => b[1].length - a[1].length),
  ]),
);
/** Zerlegt die Zeilen einer Runde in ganze Gespräche. Liefert deren Kürzel und die erste Zeile, die zu keinem gehört. */
function scenes(id, ev) {
  const say = ev.filter((e) => e.e == "say"),
    keys = [];
  for (let i = 0; i < say.length; ) {
    const q = TALKS[id].find(([, l]) => l.every(([who, t], n) => say[i + n]?.who == who && t.test(say[i + n].t)));
    if (!q) return [keys, say[i].t];
    // Die Kamera ist schon dort, wenn das Gespräch beginnt
    const e = ev[ev.indexOf(say[i]) - 1];
    if (q[2] && (e?.e != "look" || e.c != q[2][0] || e.r != q[2][1])) return [keys, "ohne Kamerafahrt: " + say[i].t];
    keys.push(q[0]);
    i += q[1].length;
  }
  return [keys, null];
}

// ---------- Auftrag für die Threads ----------
/**
 * Spielt eine Mission und prüft dabei jede Runde. stop, rest: ab dieser Runde gibt der Spieler beziehungsweise sein
 * Gegner keine Befehle mehr, strict: Nachspiel und Speichern in jeder Runde prüfen, say: Antworten auf Fragen.
 */
export function play({ id, flags = {}, seed = 1, noise = 0, lvl, say = {}, stop = 99, rest = 99, strict = 0 }) {
  const m = get(id),
    bad = [],
    asked = {};
  let near = 99,
    played = 0;
  const fail = (S, t) => bad.length < 5 && bad.push(`${id} Saat ${seed} Runde ${S.rd}: ${t}`);
  const r = run(C, id, {
    flags: copy(flags),
    seed,
    noise,
    say,
    lvl: lvl || m.lvl,
    book: (C, S, H) => (S.rd < stop ? BOOK[id](C, S, H) : []),
    foe: (C, S, ...a) => (S.rd < rest ? enemy(C, S, ...a) : []),
    each(was, o, ev, S) {
      played++;
      const lines = ev.filter((e) => e.e == "say"),
        [keys, torn] = scenes(id, ev);
      if (lines.length > BREATH) fail(was, lines.length + " Dialogzeilen in einer Runde");
      if (torn) fail(was, "zerrissenes Gespräch: " + torn);
      for (const e of lines) {
        if (!CO[e.who] && !CAST[e.who]) fail(was, "unbekannte Figur " + e.who);
        if (e.t.length > WIDTH || /[{}]|undefined|NaN/.test(e.t)) fail(was, "Zeile: " + e.t);
      }
      const M = S.mis;
      if (M.obj.filter((q) => q.st == "open").length > 3) fail(was, "mehr als drei offene Ziele");
      if (!S.over && M.clock && M.clock.at < S.rd) fail(was, "Uhr abgelaufen: " + M.clock.n);
      // Rettung: erklärt, bevor man wieder plant, und die Zone zeigt genau auf die, die gerade im Wasser stehen
      const sea = (S) => S.mis.obj.find((q) => q.id == "water" && q.st != "hidden");
      if (sea(S) && !sea(was) && !keys.includes("water")) fail(was, "Rettungsziel ohne ein Wort dazu");
      if (!S.over) {
        const swim = sea(S) ? S.U.filter((u) => u.p == 2 && u.in == null && Rules.swamped(S, u)).map((u) => [u.c, u.r]) : [],
          z = M.zones.filter((z) => z.id == "rescue");
        if (z.length != +!!swim.length || JSON.stringify(z.flatMap((z) => z.hex)) != JSON.stringify(swim))
          fail(was, `Rettungszone ${JSON.stringify(z)}, im Wasser ${JSON.stringify(swim)}`);
      }
      // … und wer herausgezogen ist, verschwindet sofort aus ihr, nicht erst am Rundenende
      ev.forEach((e, i) => {
        if (e.e != "gone" || e.why != "rescue") return;
        const z = ev.slice(i).find((q) => q.e == "mis").v.zones.find((z) => z.id == "rescue");
        if (z?.hex.some(([c, r]) => c == e.c && r == e.r)) fail(was, `Zone zeigt noch auf ${e.c},${e.r}`);
      });
      if (M.ask) {
        asked[M.ask.id] = 1;
        if (!M.ask.q || M.ask.opts.length < 2 || M.ask.p != m.me) fail(was, "Frage unvollständig: " + M.ask.id);
      }
      for (const e of ev)
        if (e.e == "spawn" && e.why == "reinforce" && e.u.p != m.me)
          near = Math.min(near, ...S.U.filter((u) => u.p == m.me && u.in == null).map((u) => Hex.dist(u, e.u)));
      if (!strict) return;
      const V = copy(was);
      ev.forEach((e) => Sim.apply(V, copy(e)));
      const now = JSON.stringify(essence(S));
      if (JSON.stringify(essence(V)) != now) fail(was, "Nachspiel weicht ab");
      const W = copy(was);
      if (JSON.stringify(Sim.step(W, copy(o))) != JSON.stringify(ev) || JSON.stringify(essence(W)) != now)
        fail(was, "geladener Stand spielt sich anders");
    },
  });
  const { S, res } = r;
  // Für Medaille und Rekord zählen gespielte Runden, nicht die nächste, in der S.rd schon stehen kann
  if (S.over && S.last !== played) fail(S, `S.last ${S.last} nach ${played} gespielten Runden`);
  return {
    id, seed, noise, lvl, say, stop, rest, won: res.won, medals: res.medals, flags: res.flags, rd: S.last || S.rd, why: S.why,
    over: S.over, said: Object.keys(S.mis.st.said), asked, bad, near, end: Hex.hash(JSON.stringify([essence(S), r.log])),
  };
}

if (isMainThread) {
  const runs = (jobs) => pool(import.meta.url, "play", jobs, THREADS);
  const clean = (l) => assert.deepEqual(l.flatMap((r) => r.bad), []);
  const heard = Object.fromEntries(list.map((m) => [m.id, new Set()]));
  const note = (l) => l.forEach((r) => r.said.forEach((k) => heard[r.id].add(k)));
  const pct = (l) => l.filter((r) => r.won).length + "/" + l.length;
  /** Stand zu Beginn einer Mission. */
  const start = (id, flags = {}, seed = 1) => {
    const { M, opt } = get(id).make(copy(flags));
    return Sim.create(M, { ...opt, seed });
  };

  // ---------- Texte und Karten ----------
  test("acht Missionen mit allem, was Menü und Anzeige brauchen", () => {
    assert.equal(list.length, 8);
    assert.equal(new Set(list.map((m) => m.id)).size, 8);
    for (const m of list) {
      for (const k of ["n", "place", "d"]) assert.ok(m[k] && m[k].length < 90, m.id + " " + k);
      assert.ok(m.at.every((v) => v > 0 && v < 1), m.id);
      assert.ok(m.co.every((k) => CO[k]) && (m.pick || []).every((k) => CO[k]), m.id);
      assert.ok(m.me == 1 || m.me == 2);
      assert.equal(m.medals.length, 3);
      assert.ok(m.par > 5 && [1, 2, 3, 4].includes(m.lvl), m.id);
    }
    for (const k of ["finch", "pell"]) for (const f of ["n", "rank", "t", "bio"]) assert.ok(CAST[k][f], k + " " + f);
  });
  test("Dialoge: bekannte Figuren, kurze Zeilen, höchstens drei je Gespräch", () => {
    for (const m of list) {
      const say = (l, where) =>
        l.forEach(({ who, t, mood }) => {
          assert.ok(CO[who] || CAST[who], `${m.id} ${where}: ${who}`);
          assert.ok(t.length <= WIDTH, `${m.id} ${where}: ${t.length} Zeichen – ${t}`);
          assert.ok(!mood || MOODS.includes(mood), `${m.id} ${where}: ${mood}`);
          assert.match(t, /^[\x20-\x7e]+$/, `${m.id} ${where}: Sonderzeichen – ${t}`);
          assert.match(t, /[.!?…"']$/, `${m.id} ${where}: kein Satzende – ${t}`);
        });
      say(m.brief, "brief");
      assert.ok(m.brief.length <= 8, m.id + ": Einweisung zu lang");
      for (const k of ["open", "win", "lose"]) say(m[k] || [], k);
      assert.ok(m.win.length && m.lose.length, m.id);
      for (const k in m.talk) {
        const l = m.talk[k].filter((q) => q[0] != "@");
        assert.ok(l.length <= TALK, `${m.id} ${k}: ${l.length} Zeilen`);
        say(l.map(([who, t, mood]) => ({ who, t: t.replace(/\{\w+\}/g, "x"), mood })), k);
      }
    }
  });
  test("Ziele: Jedes sagt in einem kurzen Satz, wie man es schafft", () => {
    for (const m of list)
      for (const f of PASTS)
        for (const o of start(m.id, f).mis.obj) {
          const w = `${m.id} ${o.id}: ${o.d}`;
          assert.ok(o.t && o.t.length <= 48, `${m.id} ${o.id}: ${o.t}`);
          assert.match(o.d || "", /^[A-Z][\x20-\x7e]+[.!]$/, w);
          assert.ok(o.d.length <= HINT, `${o.d.length} Zeichen, ${w}`);
          if (o.id == "water") assert.match(o.d, /next to them/, w);
        }
  });
  test("Texte und Karte nennen dieselben Dinge gleich", () => {
    // Wo ein Text eine Gattung nennt, steht dort ihr Name aus data.js. Wer sie umbenennt, erfährt hier, was mit muss
    const goal = (id, o) => start(id).mis.obj.find((q) => q.id == o).d,
      line = (id, k) => get(id).talk[k].map((q) => q[1]).join(" ");
    for (const [k, t] of [
      ["s", line("causeway", "boats")],
      ["s", line("causeway", "raid")],
      ["s", goal("causeway", "boats")],
      ["A", goal("causeway", "boats")],
      ["D", line("landing", "hunter")],
      ["L", line("landing", "tanks")],
      ["E", goal("landing", "radar")],
      ["C", goal("landing", "home")],
      ["C", line("saltgate", "two")],
      ["C", line("saltgate", "fewer")],
      ["L", line("saltgate", "one")],
      ["M", line("saltgate", "heavy")],
      ["Z", line("saltgate", "heavy")],
      ["m", goal("saltgate", "cooks")],
      ["L", line("kestrel", "tank")],
      ["U", goal("kestrel", "out")],
      ["Y", line("below", "plan")],
      ["Y", goal("below", "flag")],
      ["Y", goal("below", "beast")],
      ["T", goal("below", "hut")],
      ["C", goal("below", "hut")],
    ])
      assert.ok(t.toLowerCase().includes(UN[k].n.toLowerCase()), `${UN[k].n}: ${t}`);
    assert.ok(line("kestrel", "drone").includes(CO.reyes.pw[0].n));
    // Wer die Boote auf dem Sand treffen kann, steht im Dialog und im Ziel: die Skimmer und das eine Geschütz
    const S = start("causeway");
    assert.deepEqual([...new Set(S.U.filter((u) => u.p == 1 && AT(u.k, "P")).map((u) => u.k))].sort(), ["A", "s"]);
    // Was in den Texten anders heißt als seine Gattung, trägt den Namen aus dem Text
    const as = (S) => S.U.filter((u) => u.as).map((u) => `${u.k}${u.p} ${u.as}`).sort(),
      boats = ["P2 Gunboat", "P2 Gunboat"],
      trucks = Array(5).fill("G1 Supply truck");
    assert.deepEqual(as(S), [...trucks, ...boats]);
    assert.deepEqual(as(start("landing")), Array(3).fill("C2 Transport"));
    // … auch das Boot, das erst mit dem Wasser kommt, und auch nach Kopie, Speichern und Nachspiel
    S.rd = 9;
    const V = Sim.clone(S);
    Sim.step(S, { 1: [], 2: [] }).forEach((e) => Sim.apply(V, copy(e)));
    assert.deepEqual([as(S), as(V), as(copy(S))], Array(3).fill([...trucks, ...boats, "P2 Gunboat"]));
  });
  test("Karten: jede Einheit steht richtig, Zonen und Ziele liegen auf der Karte, für jede Vorgeschichte", () => {
    for (const m of list)
      for (const f of PASTS) {
        const S = start(m.id, f),
          free = S.U.filter((u) => u.in == null);
        assert.ok(S.G.every((t) => C.TR[t.t]), m.id);
        assert.ok(free.some((u) => u.p == m.me), m.id);
        const seen = new Set();
        for (const u of free)
          for (const i of Rules.cells(S, u)) {
            assert.ok(!seen.has(i), `${m.id}: zwei Einheiten auf ${i % S.W},${(i / S.W) | 0}`);
            seen.add(i);
            assert.ok(UN[u.k].fly || !UN[u.k].mv || Rules.stand(S, u, u.r * S.W + u.c), `${m.id}: ${u.k} steht falsch auf ${u.c},${u.r}`);
          }
        const on = ([c, r]) => c >= 0 && r >= 0 && c < S.W && r < S.H;
        assert.ok(S.mis.zones.every((z) => z.n && z.hex.length && z.hex.every(on)), m.id);
        assert.ok(Object.values(S.mis.goal).every((l) => l.every(on)), m.id);
        const open = S.mis.obj.filter((o) => o.st == "open");
        assert.ok(open.length && open.length <= 3 && open.some((o) => o.main), m.id);
        assert.ok(S.mis.obj.some((o) => !o.main), m.id + ": kein Nebenziel");
      }
  });

  // ---------- Spielen ----------
  test("Leuchtturm und Torhäuser stehen auf den Zielfeldern, gehören anfangs dem Pakt und verdienen nichts", () => {
    const want = { light: ["lighthouse"], slack: ["gatehouse", "gatehouse", "gatehouse"] };
    for (const m of list)
      for (const f of PASTS) {
        const S = start(m.id, f),
          l = S.G.filter((t) => t.look);
        assert.deepEqual(l.map((t) => t.look), want[m.id] || [], m.id);
        if (!l.length) continue;
        assert.deepEqual(l.map((t) => [t.c, t.r]), S.mis.zones.flatMap((z) => z.hex), m.id + ": Ziele");
        for (const t of l) {
          assert.ok(LOOK[t.look] && PROP.includes(t.t), `${m.id}: ${t.look} auf ${t.t} lässt sich nicht einnehmen`);
          assert.equal(Rules.called(S, t), LOOK[t.look].n);
          assert.equal(t.o, 2, m.id);
          t.o = m.me;
        }
        // Auch eingenommen bringen sie kein Geld: Die Torhäuser sind keine Fabriken
        assert.deepEqual([Rules.income(S, m.me), S.fund[m.me]], [0, 0], m.id);
      }
  });
  test("Nachspiel, Speichern und gleiche Befehle: in jeder Runde jeder Mission derselbe Stand", { timeout: 60000 }, async () => {
    const jobs = list.flatMap((m) => PASTS.map((flags, i) => ({ id: m.id, flags, seed: 40 + i, noise: 0.3, strict: 1 }))),
      l = await runs(jobs),
      again = await runs(jobs.slice(0, 8));
    clean(l);
    note(l);
    again.forEach((r, i) => assert.equal(r.end, l[i].end, r.id + ": gleiche Partie, anderes Ende"));
  });
  test("wer nichts tut, verliert", { timeout: 60000 }, async () => {
    const l = await runs(list.flatMap((m) => PASTS.map((flags, i) => ({ id: m.id, flags, seed: i + 1, stop: 1 }))));
    clean(l);
    note(l);
    for (const r of l) assert.equal(r.over, 3 - get(r.id).me, `${r.id}: ${r.over} ${r.why} in Runde ${r.rd}`);
  });
  test("keine Sackgassen: Jede Mission endet, auch wenn eine Seite mittendrin aufhört", { timeout: 60000 }, async () => {
    const l = await runs(
      list.flatMap((m) => [
        ...[4, 8, 12, 16, 20].map((stop) => ({ id: m.id, seed: stop, stop })),
        ...[1, 8].map((rest) => ({ id: m.id, seed: rest, rest })),
      ]),
    );
    clean(l);
    note(l);
    for (const r of l) {
      assert.ok(r.over, `${r.id}: kein Ende bis Runde ${r.rd}, Halt ab ${Math.min(r.stop, r.rest)}`);
      // Ein Gegner, der gar nichts tut, ist zu schlagen: Kein Ziel hängt davon ab, dass er mitspielt
      if (r.rest == 1) assert.ok(r.won, `${r.id}: selbst gegen einen ruhenden Gegner verloren: ${r.why}`);
    }
  });
  test("jede Mission ist gewinnbar, aber nicht geschenkt", { timeout: 300000 }, async (t) => {
    const n = FULL ? 60 : 9,
      // Jede zweite Partie trifft in allen Fragen die andere Wahl; die erste läuft mit der Saat des echten Spiels
      other = { gate: 0, ring: 1, names: 1, moth: 1, levi: 1 },
      jobs = list.flatMap((m) =>
        [0, 0.3, 0.8].flatMap((noise) =>
          Array.from({ length: n }, (_, i) => ({ id: m.id, noise, seed: i ? i : Hex.hash(m.id), say: i % 2 ? other : {} })),
        ),
      ),
      l = await runs(jobs);
    clean(l);
    note(l);
    assert.deepEqual(l.filter((r) => !r.over).map((r) => r.id + " " + r.seed), [], "Partien ohne Ende");
    for (const m of list) {
      const of = (x) => l.filter((r) => r.id == m.id && r.noise == x),
        w = l.filter((r) => r.id == m.id && r.won),
        rd = w.map((r) => r.rd).sort((a, b) => a - b),
        md = [0, 1, 2].map((i) => w.filter((r) => r.medals[i]).length);
      t.diagnostic(
        `${m.id.padEnd(9)} Siege ${[0, 0.3, 0.8].map((x) => pct(of(x))).join("  ")}  Runden ${rd[0]}–${rd[rd.length >> 1]}–${rd.at(-1)}  ` +
          `Medaillen ${md}  Verstärkung ab ${Math.min(...l.filter((r) => r.id == m.id).map((r) => r.near))} Felder`,
      );
      // Lose Schwellen: Die Gegner-KI darf besser oder anders werden, ohne dass dieser Test darüber entscheidet. Fehlerfrei
      // gespielt gleicht eine Partie der anderen; bei so wenigen zählen deshalb auch die mit kleinen Fehlern mit
      const l0 = FULL ? of(0) : [...of(0), ...of(0.3)];
      assert.ok(l0.filter((r) => r.won).length >= l0.length * (FULL ? 0.6 : 0.35), m.id + ": zu schwer " + pct(l0));
      if (m.id != "light") assert.ok(of(0.8).some((r) => !r.won), m.id + ": geschenkt");
      assert.ok(md[1] || !FULL, m.id + ": Zeitmedaille unerreichbar");
      assert.ok(md[2] || !FULL, m.id + ": dritte Medaille unerreichbar");
      // Verstärkungen tauchen nie direkt neben dem Spieler auf
      for (const r of l.filter((r) => r.id == m.id)) assert.ok(r.near > 1, `${r.id} Saat ${r.seed}: Verstärkung neben dem Spieler`);
    }
  });

  test("Zeitmedaille: Die Runde der Entscheidung zählt noch, auch wenn S.rd schon weiter ist", () => {
    for (const m of list) {
      const S = start(m.id),
        quick = (last, rd) => Campaign.result(Object.assign(S, { over: m.me, last, rd })).medals[1];
      S.mis.st.home = [];
      if (m.id == "saltgate") {
        // Hier zählt statt der Zeit, dass niemand das Hauptquartier betreten hat
        assert.equal(quick(19, 20), true);
        S.mis.st.siege = 1;
        assert.equal(quick(19, 20), false);
        continue;
      }
      assert.match(m.medals[1], new RegExp(`by round ${m.par}$`), m.id);
      assert.equal(quick(m.par, m.par + 1), true, m.id + ": am Ende von Runde par gewonnen");
      assert.equal(quick(m.par + 1, m.par + 1), false, m.id + ": eine Runde zu spät");
      assert.equal(quick(0, m.par), true, m.id + ": Stand ohne S.last");
    }
    // Neunzehn Tage sind neunzehn gespielte Runden
    const S = start("saltgate");
    S.rd = 19;
    S.U = S.U.filter((u) => u.p == 1);
    Rules.touch(S);
    Sim.step(S, { 1: [], 2: [] });
    assert.deepEqual([S.over, S.last, S.rd], [1, 19, 20]);
  });

  test("The Causeway: Ebb Call kostet alles – angekündigt, und in dem Moment ausgesprochen, in dem es weg ist", () => {
    const at = (rd, cp, said = {}) => {
        const S = start("causeway");
        Object.assign(S, { rd, mp: rd % 2 ? 1 : 2 });
        S.cp[1] = cp;
        Object.assign(S.mis.st.said, said);
        return S;
      },
      call = (S) => Sim.step(S, { 1: [{ t: "p", i: 0 }], 2: [] }),
      say = (ev) => ev.filter((e) => e.e == "say").map((e) => e.t),
      text = (k) => get("causeway").talk[k].map((q) => q[1]);
    // Angekündigt wird es in Runde 8, gleich ob vorher schon ein Befehl gefallen ist
    for (const said of [{}, { power: 3 }]) {
      const S = at(7, 9, said),
        ev = Sim.step(S, { 1: [], 2: [] });
      assert.equal(S.mis.toll, 0, "die Oberfläche kann es am Befehl anzeigen");
      assert.deepEqual(say(ev).slice(-2), text("call"));
      assert.match(text("call")[0], /everything I have left/);
    }
    // Danach kostet der Befehl alles, und Maren sagt es, sobald die Anzeige auf null fällt
    const S = at(9, 9, { early: 7, call: 8 });
    S.mis.toll = 0;
    const ev = call(S),
      n = ev.findIndex((e) => e.e == "cp" && e.v[1] === 0);
    assert.equal(S.cp[1], 0);
    assert.equal(S.mis.toll, null);
    assert.ok(n > 0 && ev[n - 1].e == "cp" && ev[n - 1].v[1] > 5, "vorher war noch etwas da");
    assert.deepEqual([ev[n + 1].who, ev[n + 1].t], ["holt", text("spent")[0]]);
    // Ein zweites Mal wird nichts mehr eingezogen, ohne dass jemand etwas sagt
    S.cp[1] = 9;
    call(S);
    assert.ok(S.cp[1] > 5, "zweiter Ruf: " + S.cp[1]);
    // Vor der Ankündigung kostet er, was auf der Karte steht
    const T = at(6, 9, {});
    call(T);
    assert.ok(T.cp[1] > 5, "vor der Ankündigung: " + T.cp[1]);
  });
  test("Ironclad: Es zählen die Kompanien, die noch da sind, im Ziel wie bei der Medaille", () => {
    const S = start("ironclad"),
      st = S.mis.st,
      o = () => S.mis.obj.find((o) => o.id == "four"),
      four = S.U.filter((u) => st.four.includes(u.id));
    for (const u of four.slice(0, 7)) {
      u.p = 2;
      st.back.push(u.id);
    }
    Rules.touch(S);
    Sim.step(S, { 1: [], 2: [] });
    assert.deepEqual([o().st, o().n, Campaign.result(S).medals.length], ["done", 6, 3]);
    S.U = S.U.filter((u) => u !== four[0] && u !== four[1]);
    Rules.touch(S);
    Sim.step(S, { 1: [], 2: [] });
    assert.deepEqual([o().st, o().n], ["open", 5]);
    assert.equal(get("ironclad").sum(S).best, false);
  });

  // ---------- Entscheidungen ----------
  test("jede Frage lässt sich auf beide Arten beantworten, und die Antwort wirkt nach", { timeout: 120000 }, async (t) => {
    const ASKS = [
      // Mission, Frage, was nach Antwort 0 und 1 gesagt wird, was sie für später festhält
      ["causeway", "gate", ["shut", null]],
      ["saltgate", "ring", ["rang", "quiet"], (r, a) => r.flags.rang === 1 - a],
      ["kestrel", "names", ["read", "keep"], (r, a) => r.flags.names === 1 - a],
    ];
    const seeds = Array.from({ length: FULL ? 24 : 10 }, (_, i) => i + 1),
      jobs = ASKS.flatMap(([id, q]) => [0, 1].flatMap((a) => seeds.map((seed) => ({ id, seed, noise: 0.1, say: { [q]: a } })))),
      // Spielweisen, die der Autopilot sonst nicht zeigt: erst zu Moth, Gewalt gegen das Vierte
      more = seeds.flatMap((seed) => [
        { id: "kestrel", seed, say: { names: seed % 2, moth: 1 } },
        { id: "ironclad", seed, noise: 0.2, say: { brute: 1 } },
      ]),
      all = await runs([...jobs, ...more]),
      l = all.slice(0, jobs.length),
      hard = all.filter((r) => r.say.brute);
    clean(all);
    note(all);
    assert.ok(hard.filter((r) => r.won).length <= hard.length / 2, "Ironclad: auch ohne ein Wort leicht zu gewinnen");
    for (const [id, q, said, after] of ASKS)
      for (const a of [0, 1]) {
        const g = l.filter((r) => r.id == id && r.say[q] === a && r.asked[q]);
        t.diagnostic(`${id} ${q}=${a}: ${g.length} von ${seeds.length} Partien gefragt, ${pct(g)} gewonnen`);
        assert.ok(g.length, `${id}: ${q} wurde nie gefragt`);
        assert.ok(g.some((r) => r.won), `${id}: mit ${q}=${a} nie gewonnen`);
        for (const r of g) {
          if (said[a]) assert.ok(r.said.includes(said[a]), `${id} ${q}=${a}: ${said[a]} fehlt`);
          if (after) assert.ok(after(r, a), `${id} ${q}=${a}: ${JSON.stringify(r.flags)}`);
        }
      }
  });
  test("Something Below: ziehen lassen oder erledigen – beides endet, beides wird gemerkt", () => {
    for (const a of [0, 1]) {
      const S = start("below"),
        st = S.mis.st,
        big = S.U.find((u) => u.k == "Y" && u.p == 2);
      S.rd = 8;
      S.mp = 2;
      st.truce = 7;
      st.nm = {};
      for (const u of S.U) u.p = 1;
      S.U.push(Sim.unit(S, { k: "k", p: 0, c: 12, r: 0, mhp: 100, hp: 30, st: 99 }));
      st.levi = S.U.at(-1).id;
      st.hp = 30;
      Rules.touch(S);
      Sim.step(S, { 1: [], 2: [] });
      assert.equal(S.mis.ask?.id, "levi");
      Sim.step(S, { 1: [{ t: "x", i: a }], 2: [] });
      assert.equal(S.mis.ask, null);
      if (a) {
        assert.equal(S.over, 0, "erst wenn es wirklich vorbei ist");
        S.U = S.U.filter((u) => u.k != "k" && u !== big);
        Rules.touch(S);
        Sim.step(S, { 1: [], 2: [] });
      }
      assert.equal(S.over, 1);
      assert.equal(Campaign.result(S).flags.levi, 1 - a);
      for (const k in st.said) heard.below.add(k);
    }
  });
  test("Slack Water: das letzte Ventil fragt nur, wenn noch jemand auf der Batterie steht", () => {
    const ready = (low) => {
      const S = start("slack"),
        st = S.mis.st;
      S.rd = 21;
      S.mp = 1;
      st.turn = 18;
      st.open = ["18,1", "18,7", "18,12"];
      S.mis.clock = { n: "The gates drop", at: 30 };
      S.mis.obj[1].st = "open";
      for (const r of [1, 7, 12]) S.G[r * S.W + 18].o = 1;
      S.U = S.U.filter((u) => u.p == 1 || /^Brandt/.test(u.nm)).filter((u) => low || u.p == 1);
      for (const u of S.U) Object.assign(u, { p: 1, ai: "", st: 0 });
      Rules.touch(S);
      Sim.step(S, { 1: [], 2: [] });
      return S;
    };
    const gone = ready(false);
    assert.deepEqual([gone.over, Campaign.result(gone).medals[2]], [1, true], "Batterie leer: Das Tor geht ohne Frage auf");
    const now = ready(true);
    assert.equal(now.mis.ask?.id, "last");
    Sim.step(now, { 1: [{ t: "x", i: 0 }], 2: [] });
    assert.equal(now.over, 1);
    assert.deepEqual([Campaign.result(now).flags.left, Campaign.result(now).medals[2]], [5, false]);
    const wait = ready(true);
    Sim.step(wait, { 1: [{ t: "x", i: 1 }], 2: [] });
    assert.equal(wait.over, 0);
    wait.U = wait.U.filter((u) => !/^Brandt/.test(u.nm));
    Rules.touch(wait);
    Sim.step(wait, { 1: [], 2: [] });
    assert.deepEqual([wait.over, Campaign.result(wait).flags.left, Campaign.result(wait).medals[2]], [1, 0, true]);
    // Wer wartet und die Zeit verstreichen lässt, verliert nicht: Das Ventil geht dann eben auf
    const late = ready(true);
    Sim.step(late, { 1: [{ t: "x", i: 1 }], 2: [] });
    for (let i = 0; i < 12 && !late.over; i++) Sim.step(late, { 1: [], 2: [] });
    assert.deepEqual([late.over, Campaign.result(late).medals[2]], [1, false]);
    for (const S of [now, wait]) for (const k in S.mis.st.said) heard.slack.add(k);
  });
  test("frühere Entscheidungen verändern spätere Missionen", () => {
    const army = (id, f) => start(id, f).U.map((u) => u.k + u.p + (u.nm || "") + (u.st || 0)).sort().join();
    for (const [id, a, b] of [
      ["saltgate", { cargo: BEST.cargo }, { cargo: [] }],
      ["ironclad", { tanks: 0 }, { tanks: 4 }],
      ["slack", { levi: 0 }, { levi: 1 }],
      ["slack", { coats: 0 }, { coats: 8 }],
      ["slack", { moth: 0 }, { moth: 1 }],
      ["slack", { cooks: 0 }, { cooks: 1 }],
      ["slack", { back: 0 }, { back: 6 }],
      ["slack", { brandt: 0 }, { brandt: 1 }],
    ])
      assert.notEqual(army(id, a), army(id, b), `${id} ${JSON.stringify(a)}`);
  });
  test("Epilog: erzählt vom Verlauf und hält sich in jeder Fassung an die Regeln für Dialoge", () => {
    const m = get("slack"),
      seen = new Set();
    for (const f of [...PASTS, { ...BEST, stars: Object.fromEntries(list.map((m) => [m.id, 7])) }])
      for (const left of [0, 1, 4]) {
        const S = start("slack", f);
        S.over = 1;
        S.rd = 20;
        S.mis.st.left = left;
        const r = Campaign.result(S);
        assert.deepEqual(r.medals, [true, true, !left]);
        for (const { who, t } of m.win) {
          assert.ok(CO[who] || CAST[who], who);
          assert.ok(t.length <= WIDTH && !/undefined|\{/.test(t), t);
          seen.add(t);
        }
        assert.ok(m.win.length <= 20 && m.win.at(-1).who == "pell");
      }
    assert.ok([...seen].some((t) => t.includes("Twenty-four medals")));
    assert.ok(seen.size > 20);
  });
  test("Medaillen sammeln sich über mehrere Anläufe, auch für den Epilog", () => {
    // Mission 2: erst schnell mit drei Wagen, dann mit allen fünf, aber spät
    const play = (flags, rd, n) => {
      const S = start("causeway", flags);
      Object.assign(S, { over: 1, last: rd, rd: rd + 1 });
      S.mis.st.in = ["Flour", "Diesel", "Shells", "Medicine", "Mail"].slice(0, n);
      return Campaign.result(S);
    };
    const a = play({}, 11, 3),
      b = play(a.flags, 21, 5);
    assert.deepEqual([a.medals, b.medals], [[true, true, false], [true, false, true]]);
    assert.deepEqual([a.flags.stars, b.flags.stars], [{ causeway: 3 }, { causeway: 7 }]);
    // Ein schlechterer Anlauf nimmt nichts weg, eine Niederlage auch nicht
    assert.deepEqual(play(b.flags, 21, 3).flags.stars, { causeway: 7 });
    const S = start("causeway", b.flags);
    S.over = 2;
    assert.deepEqual(Campaign.result(S).flags.stars, { causeway: 7 });
    // Vollzählig ist die Sammlung mit der letzten fehlenden Medaille in der letzten Mission
    const said = (stars) => {
      const S = start("slack", { stars });
      Object.assign(S, { over: 1, last: 20, rd: 21 });
      S.mis.st.left = 0;
      Campaign.result(S);
      return get("slack").win.some((l) => l.t.includes("Twenty-four medals"));
    };
    const all = Object.fromEntries(list.filter((m) => m.id != "slack").map((m) => [m.id, 7]));
    assert.deepEqual([said(all), said({ ...all, landing: 5 })], [true, false]);
  });

  // ---------- Seltene Zweige: Lage herstellen, eine Runde rechnen ----------
  /** Spielt n Runden ohne Befehle ab dem veränderten Stand und liefert die bestellten Dialoge. */
  const scene = (id, flags, prep, n = 1, ords = () => ({ 1: [], 2: [] })) => {
    const S = start(id, flags);
    prep(S);
    Rules.touch(S);
    for (let i = 0; i < n && !S.over; i++) Sim.step(S, ords(S));
    for (const k in S.mis.st.said) heard[id].add(k);
    return S;
  };
  test("Szenen, die selten von selbst entstehen", () => {
    const at = (S, rd) => {
        S.rd = rd;
        S.mp = rd % 2 ? 1 : 2;
      },
      said = (S, k) => assert.ok(S.mis.st.said[k], `${S.mis.id}: ${k} fehlt, gesagt: ${Object.keys(S.mis.st.said)}`);
    // Auf Leute im Wasser schießt man nicht
    for (const [id, rd] of [["light", 14], ["saltgate", 18]]) {
      const S = scene(
        id,
        {},
        (S) => {
          at(S, rd);
          S.tide.f = { v: 1, from: 1, till: 99 };
          const sea = S.G.find((t) => t.fl && Hex.nb(S.W, S.H, t.c, t.r).some(([c, r]) => !S.G[r * S.W + c].fl && "fcL.".includes(S.G[r * S.W + c].t))),
            [c, r] = Hex.nb(S.W, S.H, sea.c, sea.r).find(([c, r]) => !S.G[r * S.W + c].fl && "fcL.".includes(S.G[r * S.W + c].t));
          S.U = S.U.filter((u) => Hex.dist(u, sea) > 2 || u.k == "m");
          S.U.push(Sim.unit(S, { k: "T", p: 1, c, r }), Sim.unit(S, { k: "T", p: 2, c: sea.c, r: sea.r }));
        },
        1,
        (S) => ({ 1: [{ t: "a", u: S.U.at(-2).id, e: S.U.at(-1).id }], 2: [] }),
      );
      said(S, "shot");
    }
    // Ein Landungsschiff gesunken, bevor jemand das Radar gesehen hat
    said(scene("landing", {}, (S) => (S.U = S.U.filter((u) => u.id !== S.mis.st.ships[0]))), "early");
    said(scene("landing", {}, (S) => (S.U = S.U.filter((u) => u.k != "Q"))), "limpet");
    // Saltgate ohne Granaten; erste Welle vollständig abgewehrt
    said(scene("saltgate", { cargo: ["Diesel"] }, () => {}, 2), "shells");
    said(scene("saltgate", { cargo: ["Shells"] }, () => {}, 2), "wall");
    said(scene("saltgate", {}, (S) => { at(S, 5); S.mis.st.wave = [9999]; }), "held");
    // Nur noch eine Straße in eigener Hand
    said(scene("saltgate", {}, (S) => S.G.filter((t) => t.t == "c" && t.o == 1).slice(1).forEach((t) => (t.o = 2))), "street");
    // Finale: Tor verloren; niemand mehr auf der Batterie
    said(scene("slack", {}, (S) => (S.mis.obj[0].n = 1)), "shut");
    said(scene("slack", {}, (S) => { at(S, 9); S.U = S.U.filter((u) => !/^Brandt/.test(u.nm)); }), "alone");
  });
  test("Kestrel: Der Verbandskasten bei Moth hilft allen eigenen Leuten in der Nähe, sonst niemandem", () => {
    const S = start("kestrel"),
      put = (k, p, c, r, hp) => (S.U.push(Sim.unit(S, { k, p, c, r, hp })), S.U.at(-1));
    S.rd = S.mp = 1;
    S.U = S.U.filter((u) => u.hero || Hex.dist(u, { c: 13, r: 2 }) > 6);
    const hero = S.U.find((u) => u.hero),
      dry = S.G.filter((t) => "f.".includes(t.t) && !S.U.some((u) => u.c == t.c && u.r == t.r)),
      away = (n) => dry.splice(dry.findIndex((t) => Hex.dist(t, { c: 13, r: 2 }) == n), 1)[0];
    [hero.c, hero.r, hero.hp] = [13, 2, 3];
    const a = away(2), b = away(3), c = away(4), d = away(1),
      near = put("T", 1, a.c, a.r, 8),
      edge = put("T", 1, b.c, b.r, 5),
      far = put("T", 1, c.c, c.r, 5),
      foe = put("T", 2, d.c, d.r, 5),
      out = [],
      X = {
        S, ev: [], ord: { 1: [], 2: [] },
        add: (e) => out.push(e),
        spawn: (o) => (S.U.push(Sim.unit(S, o)), S.U.at(-1)),
        say() {}, look() {}, mis() {}, ask() {},
      };
    Rules.touch(S);
    Campaign.hook(S, "moved", X);
    const moth = S.U.find((u) => u.nm == "Moth"),
      heal = Object.fromEntries(out.filter((e) => e.e == "heal").map((e) => [e.id, [e.n, e.hp]]));
    assert.ok(S.mis.st.said.moth && moth, "Moth ist nicht dabei");
    assert.deepEqual([hero.hp, near.hp, edge.hp, far.hp, foe.hp], [7, 10, 9, 5, 5], "falsch verbunden");
    assert.deepEqual(heal, { [hero.id]: [4, 7], [near.id]: [2, 10], [edge.id]: [4, 9], [moth.id]: [3, 10] });
    out.length = 0;
    Campaign.hook(S, "moved", X);
    assert.equal(out.filter((e) => e.e == "heal").length, 0, "der Kasten ist danach leer");
  });
  test("Night Landing, Kestrel: Die Verfolger wissen nur, wo Finch oder Reyes zuletzt zu sehen war", () => {
    // Zwei Stände, die sich allein darin unterscheiden, wo die Gesuchte im Dunkeln steckt: gleiches Ziel, gleicher Plan
    const none = () => {};
    for (const [id, who, on] of [
      ["landing", "finch", (S) => S.mis.st.alarm],
      ["kestrel", "reyes", (S) => S.mis.st.names || S.mis.st.box],
    ]) {
      let pairs = 0;
      for (const seed of [201, 202, 203])
        run(C, id, {
          seed,
          noise: 0.2,
          lvl: 3,
          each(was, o, ev, S) {
            const f = !S.over && on(S) && Rules.byId(S, S.mis.st[who]),
              b = f && f.in != null ? Rules.byId(S, f.in) : f;
            if (!b || !Rules.hid(S, b, 2) || Rules.revealed(S, 2)) return;
            const sight = (S) => JSON.stringify(Rules.known(S, 2).U.filter((u) => u.p != 1 || !Rules.hid(S, u, 2)).map((u) => [u.id, u.c, u.r])),
              plan = JSON.stringify(AI.plan(S, 2, 3)),
              seen = sight(S);
            let n = 0;
            for (const t of S.G) {
              const i = t.r * S.W + t.c,
                d = Hex.dist(t, b);
              if (n > 1 || d < 3 || d > 8 || Rules.at(S, t.c, t.r) || Rules.step(S, b.k, i, i, 0) >= 90) continue;
              const V = Sim.clone(S);
              Object.assign(Rules.byId(V, b.id), { c: t.c, r: t.r });
              Rules.touch(V);
              if (!Rules.hid(V, Rules.byId(V, b.id), 2) || sight(V) != seen) continue;
              // Das Ziel schreibt die Mission am Ende jeder Runde selbst
              get(id).on.end(V, { S: V, ev: [], ord: { 1: [], 2: [] }, ...Object.fromEntries("add mis say look win weather tide gone spawn hurt turn own pay terrain".split(" ").map((k) => [k, none])) }, V.mis.st);
              assert.deepEqual(V.mis.goal[2], S.mis.goal[2], `${id}, Saat ${seed}, Runde ${S.rd}: Ziel`);
              assert.equal(JSON.stringify(AI.plan(V, 2, 3)), plan, `${id}, Saat ${seed}, Runde ${S.rd}: Plan`);
              n++;
              pairs++;
            }
          },
        });
      assert.ok(pairs > 5, `${id}: ${pairs} Paare`);
    }
  });
  test("Reaktionen: jede kommt auf ihren Anlass hin, und nur einmal", () => {
    for (const m of list) {
      for (const k of CUES.filter((k) => m.talk[k] && k != "siege")) {
        const S = start(m.id),
          u = S.U.find((u) => u.p == m.me && u.in == null),
          e = {
            flood: { e: "hit", why: "flood", id: u.id },
            loss: { e: "die", id: u.id, p: m.me },
            name: { e: "name", id: u.id, nm: "Test" },
            flank: { e: "fight", a: u.id, A: { p: m.me }, fl: 2 },
            ambush: { e: "contact", id: u.id },
            power: { e: "power", p: m.me },
          }[k],
          out = [],
          X = { S, ev: e ? [e] : [], ord: { 1: [], 2: [] }, say: (who, t) => out.push(t), add() {}, look() {}, mis() {} };
        if (k == "idle") S.mis.st.idle = 2;
        Campaign.hook(S, "round", X);
        assert.ok(S.mis.st.said[k] && out.length, `${m.id}: ${k}`);
        const n = out.length;
        S.mis.st.air = 0;
        Campaign.hook(S, "round", X);
        assert.equal(out.length, n, `${m.id}: ${k} kommt zweimal`);
        heard[m.id].add(k);
      }
    }
  });
  test("Abdeckung: jeder Dialog jeder Mission ist mindestens einmal gefallen", (t) => {
    const miss = [];
    let all = 0;
    for (const m of list) {
      const keys = Object.keys(m.talk),
        no = keys.filter((k) => !heard[m.id].has(k));
      all += keys.length;
      miss.push(...no.map((k) => m.id + "." + k));
      t.diagnostic(`${m.id.padEnd(9)} ${keys.length - no.length}/${keys.length}${no.length ? "  fehlt: " + no.join(" ") : ""}`);
    }
    // Was von der Spielweise der KI abhängt, darf im kurzen Lauf einmal fehlen, im Dauertest nicht
    assert.ok(miss.length <= (FULL ? 0 : all * 0.04), "nie gefallen: " + miss.join(", "));
  });
}
