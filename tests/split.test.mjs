// Zwei Spieler an einer Tastatur (Bauplan §23), im echten Browser und nur mit Tasten gespielt: Platz nehmen, zugleich planen, fertig und
// doch noch nicht, die Runde groß oder in den Hälften, Neuladen, Pause, Ende. Die Regeln des Tischs prüft duo.test.mjs ohne Browser, was
// eine Hälfte im Nebel verraten könnte e2e.test.mjs, Blick und Protokoll je Seite resume.test.mjs.
//   node --test --test-name-pattern="Datei" tests/split.test.mjs   nur eine Szene
import { describe } from "node:test";
import assert from "node:assert/strict";
import { ROOT, serve, sleep } from "./lib/chrome.mjs";
import { scene } from "./lib/player.mjs";
import { split } from "./lib/split.mjs";

const SIZE = { w: 1366, h: 768 },
  q = (o) => encodeURIComponent(JSON.stringify(o));

/** Kleines Feld, auf dem alles nah beieinanderliegt: Zwei Panzer stehen sich gegenüber, dahinter Artillerie, je eine Fabrik und an der
    Küste ein Landungsschiff von Seite 1 mit zwei Einheiten an Bord. In Runde 1 zieht Seite 1, Seite 2 schießt. */
const FIELD = (o) => `Sim.create(Maps.parse({
  n: "Probe", flats: false, own: { 1: ["1,5"], 2: ["16,5"] },
  rows: ["d".repeat(18), "~".repeat(18), ...Array(3).fill(".".repeat(18)), ".H.1..........2.H.", ...Array(5).fill(".".repeat(18))],
  units: [
    { k: "K", p: 1, c: 8, r: 5 }, { k: "T", p: 1, c: 7, r: 7 }, { k: "R", p: 1, c: 6, r: 3 }, { k: "C", p: 1, c: 5, r: 1, load: ["T", "L"] },
    { k: "K", p: 2, c: 9, r: 5 }, { k: "A", p: 2, c: 11, r: 5 }, { k: "T", p: 2, c: 11, r: 7 }, { k: "R", p: 2, c: 13, r: 3 },
  ],
}), ${JSON.stringify({ seed: 5, fog: 0, tide: 0, wx: 0, drops: 0, fund: [900, 900], ...o })})`;
/** Beginnt zu zweit auf dem kleinen Feld. more ändert vorher noch etwas am Stand S. */
const field = (P, o, more = "") => P.eval(`Menu.close(); (() => { const S = ${FIELD(o)}; ${more}; Game.start({ mode: "hot", S, name: "Probe", link: Split.open() }) })(); UI.show(true); 0`);
/** Eine Einheit nach Art und Seite. */
const unit = (k, p) => `Game.S.U.find((u) => u.k == "${k}" && u.p == ${p})`;
/** Schreibt am Tisch mit, was nacheinander zu sehen war: Hälften, Phase des Tischs, Stand beider Plätze. */
const TRACE = `window.SEEN = []; setInterval(() => { const s = [Split.state, Game.phase, ...(Split.table ? Split.table.st.slice(1) : [])].join(); if (s != SEEN.at(-1)) SEEN.push(s); }, 4); 0`;
/** Startet eine Uhr, die nur geht, solange auch das Abspielen geht: CLOCK läuft von 0 bis 1. */
const WATCH = `window.CLOCK = 0; Tween.run(200, (_, k) => (CLOCK = k)); 0`;
/** So lange zählt ein zweiter Druck auf „Ready“ nicht. */
const TWICE = 320;
/** Kein Rahmen und kein Rest der Hälften mehr da. */
const GONE = `Split.state == "" && !document.getElementById("split") && !document.querySelector("iframe")`;

describe("Zwei Spieler, eine Tastatur", { concurrency: +(process.env.E2E || 4) }, () => {
  scene("Vom Titel ins Spiel: für jeden eine Tafel, und erst wenn beide sitzen, planen beide zugleich", SIZE, async (P) => {
    const D = split(P),
      K = P.page;
    await P.open("gfx=low");
    await P.click("[data-k=hotseat]");
    await P.click("[data-k=map-k1]");
    // Wer etwas umstellt, während die Hälften noch laden, bekommt es dort auch
    await P.eval(`Game.on("start", (o) => o.mode == "hot" && Save.set("cb", true)); 0`);
    await P.click("[data-k=start]");
    await P.until(`Split.state == "join"`, 15000);
    // Jeder Befehl beider Seiten hat eine Aufschrift, die auf einer Taste stehen kann, und keine gehört beiden. Was auf jeder Tastatur
    // gleich heißt, steht genau so da; Buchstaben und Zeichen liegen je nach Land woanders
    const caps = await P.eval("[Split.caps(1), Split.caps(2)]");
    for (const [i, l] of [
      [0, { ok: "Space", p1: "1", p2: "2", p3: "3" }],
      [1, { ok: "Enter", back: "Backspace", up: "↑", left: "←", down: "↓", right: "→", p1: "8", p2: "9", p3: "0" }],
    ]) {
      assert.equal(Object.keys(caps[i]).length, 18);
      for (const c in caps[i]) l[c] ? assert.equal(caps[i][c], l[c], `Spieler ${i + 1}, ${c}`) : assert.match(caps[i][c], /^[^\sa-z]$/u, `Spieler ${i + 1}, ${c}`);
    }
    const signs = caps.flatMap(Object.values);
    assert.equal(new Set(signs).size, 36, "Keine Taste zweimal: " + signs.join(" "));
    // Jede Tafel nennt die Tasten ihres Spielers und keine des anderen
    const cards = await P.eval(`[...document.querySelectorAll("#split .s-card")].map((e) => [...e.querySelectorAll("kbd")].map((k) => k.textContent))`);
    assert.equal(cards.length, 2);
    for (const p of [1, 2])
      for (const c of ["up", "left", "down", "right", "ok", "back", "next", "menu", "ready"]) {
        const k = caps[p - 1][c];
        assert.ok(cards[p - 1].includes(k), `Tafel ${p} nennt ${k}: ${cards[p - 1].join(" ")}`);
        assert.ok(!cards[2 - p].includes(k), `Tafel ${3 - p} nennt ${k} nicht`);
      }
    // Andere Tasten und die Maus setzen niemanden hin
    for (const k of ["KeyW", "KeyE", "ArrowUp", "KeyL", "KeyH"]) await K.key(k);
    for (const x of [340, 1020]) await K.click(x, 400);
    const sat = `[...document.querySelectorAll("#split .s-half.s-ready")].map((e) => +e.dataset.p)`;
    assert.deepEqual(await P.eval(sat), []);
    // Einer allein löst nichts aus, auch wenn alles geladen ist und er es immer wieder versucht
    await K.key("Space");
    assert.deepEqual(await P.eval(sat), [1]);
    await D.loaded();
    for (const k of ["Space", "KeyF", "KeyE"]) await K.key(k);
    assert.deepEqual(await P.eval(`[Split.state, Split.table.st.join(), ${sat}]`), ["join", "0,,", [1]]);
    for (const p of [1, 2]) assert.notEqual(await D.seat(p, "Game.phase"), "plan", "Platz " + p);
    // Beide sehen den Auftakt von ihrer Seite. Was in den ersten Augenblicken noch auf den Tasten ist, kürzt ihn nicht ab …
    await D.hear();
    const t0 = Date.now();
    for (const k of ["Enter", "Enter", "Space", "Enter", "KeyP"]) await K.key(k);
    if (Date.now() - t0 < 400) for (const p of [1, 2]) assert.deepEqual(await D.got(p), [], "Platz " + p);
    await P.until(`Split.state == "halves"`, 5000);
    for (const p of [1, 2]) await D.until(p, "Cinema.opening", 5000);
    // … aber wer ungeduldig weiterdrückt, kommt bald durch, und zwar jeder nur bei sich
    let through = false;
    for (let i = 0; i < 4 && !through; i++) {
      await sleep(330);
      await K.key("KeyP");
      through = (await D.got(2)).some((m) => m.c == "ready");
    }
    assert.ok(through, "Alle 350 ms ein Druck genügt");
    await D.until(2, "!Cinema.active", 3000);
    assert.ok(await D.seat(1, "Cinema.opening"), "Der andere Auftakt läuft weiter");
    await D.do(1, "ok");
    await D.until(1, "!Cinema.active", 3000);
    for (const p of [1, 2]) await D.until(p, `Game.phase == "plan" && !!Game.hov`, 8000);
    assert.deepEqual(await P.eval("[Game.phase, ...Split.table.st.slice(1)]"), ["split", "plan", "plan"]);
    for (const [p, role] of [[1, "M"], [2, "A"]]) {
      // Der Cursor steht schon auf einer eigenen Einheit im Bild
      const s = await D.seat(p, `({ see: Game.viewer, role: Game.role(), rd: Game.S.rd, on: Game.unitAt(Game.hov.c, Game.hov.r)?.p, at: View.project(Game.hov.c, Game.hov.r), w: innerWidth, h: innerHeight })`);
      assert.deepEqual([s.see, s.role, s.rd, s.on], [p, role, 1, p]);
      assert.ok(s.at[0] > 0 && s.at[0] < s.w && s.at[1] > 0 && s.at[1] < s.h, "im Bild: " + s.at);
      assert.ok(await D.seat(p, `Save.get("cb") && document.documentElement.classList.contains("cb")`), "Umgestelltes kommt an");
    }
  });

  scene("Gleichzeitig: gehaltene, schräge und verschränkte Tasten beider Spieler landen beim Richtigen und nur dort", SIZE, async (P) => {
    const D = split(P),
      K = P.page,
      { got } = D,
      at = (p) => D.seat(p, "[Game.hov.c, Game.hov.r]");
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    await D.hear();
    // Beide halten eine Richtung: Jeder Cursor läuft in seine, und wer loslässt, hält nur den eigenen an
    await D.seat(1, "Input.point(3, 8); 0");
    await D.seat(2, "Input.point(16, 9); 0");
    await Promise.all([K.down("KeyD"), K.down("ArrowLeft")]);
    for (const p of [1, 2]) await D.until(p, "GOT.length > 3", 5000);
    await K.up("KeyD");
    const a = await at(1),
      n = await D.seat(2, "GOT.length");
    await D.until(2, `GOT.length > ${n + 2}`, 5000);
    assert.deepEqual(await at(1), a);
    await K.up("ArrowLeft");
    const b = await at(2);
    assert.ok(a[0] > 5 && a[1] == 8, "nach rechts: " + a);
    assert.ok(b[0] < 11 && b[1] == 9, "nach links: " + b);
    for (const [p, x] of [[1, 1], [2, -1]]) assert.deepEqual([...new Set((await got(p)).map((m) => [m.c, m.x, m.y].join()))], [`step,${x},0`], "Platz " + p);
    // Zwei Tasten fast im selben Augenblick sind eine schräge, auch wenn der andere gerade dasselbe tut
    let both = false;
    for (let i = 0; i < 8 && !both; i++) {
      await D.seat(1, "Input.point(6, 8); 0");
      await D.seat(2, "Input.point(13, 8); 0");
      const l = ["KeyD", "ArrowLeft", "KeyS", "ArrowUp"];
      await Promise.all(l.map((k) => K.down(k)));
      await Promise.all(l.map((k) => K.up(k)));
      // Auf einem vollen Rechner liegen zwischen zwei Tasten auch einmal mehr als 70 ms, dann gilt es nicht
      both = [await got(1), await got(2)].every((m) => m.length == 2 && m[1].fix);
    }
    assert.ok(both, "Zwei Tasten zugleich gelten als eine schräge");
    assert.deepEqual([await at(1), await at(2)], [[6, 9], [12, 7]]);
    // Stockt der Rechner, zählt, wann die Tasten unten waren, nicht wann er dazu kam: Zwei Schritte bleiben zwei …
    const stall = () => K.c.send("Runtime.evaluate", { expression: "for (const t = performance.now(); performance.now() - t < 260; ); 0" }),
      up = () => Promise.all(["KeyD", "KeyS"].map((k) => K.up(k))),
      l0 = [stall()];
    await sleep(20);
    l0.push(K.down("KeyD"));
    await sleep(120);
    l0.push(K.down("KeyS"));
    await Promise.all(l0);
    await up();
    assert.deepEqual((await got(1)).slice(0, 2).map((m) => m.fix), [false, false], "nacheinander gedrückt, auch wenn beide zugleich ankommen");
    // … und zugleich bleibt zugleich
    both = false;
    for (let i = 0; i < 8 && !both; i++) {
      await K.down("KeyD");
      const s = stall();
      await sleep(10);
      await Promise.all([s, K.down("KeyS")]);
      await up();
      both = (await got(1))[1]?.fix;
    }
    assert.ok(both, "zugleich gedrückt, auch wenn die zweite spät ankommt");
    // Verliert das Fenster den Fokus, kommt kein Loslassen mehr an: Trotzdem läuft nichts weiter
    await Promise.all([K.down("KeyA"), K.down("ArrowRight")]);
    for (const p of [1, 2]) await D.until(p, "GOT.length > 1", 5000);
    await P.eval(`dispatchEvent(new Event("blur")); 0`);
    for (const p of [1, 2]) await got(p);
    await sleep(300);
    assert.deepEqual([await got(1), await got(2)], [[], []]);
    await Promise.all([K.up("KeyA"), K.up("ArrowRight")]);
    // Links zieht einer, rechts schießen zwei, Taste um Taste durcheinander
    await D.seat(1, "Input.point(7, 7); 0");
    await D.seat(2, "Input.point(9, 6); 0");
    await Promise.all([D.do(1, "ok", "left", "left", "ok"), D.do(2, "next", "ok", "next", "ok")]);
    const l = [null, await D.seat(1, "Game.l"), await D.seat(2, "Game.l")],
      id = async (k, p) => P.eval(unit(k, p) + ".id");
    assert.deepEqual(l[1].map((x) => [x.t, x.u, x.path.at(-1)]), [["m", await id("T", 1), [5, 7]]]);
    assert.deepEqual(l[2].map((x) => [x.t, x.u]).sort(), [["a", await id("K", 2)], ["a", await id("A", 2)]].sort());
    for (const x of l[2]) assert.equal(await P.eval(`Rules.byId(Game.S, ${x.e}).p`), 1, "auf den Gegner");
    for (const p of [1, 2]) await P.until(`JSON.stringify(Game.desk[${p}]) == ${JSON.stringify(JSON.stringify(l[p]))}`, 3000);
    assert.deepEqual([(await got(1)).map((m) => m.c), (await got(2)).map((m) => m.c)], [["ok", "step", "step", "ok"], ["next", "ok", "next", "ok"]]);
  });

  scene("Eine Seite zieht und baut, die andere schießt, nur mit Tasten; danach sind sich alle drei einig und die Rollen getauscht", SIZE, async (P) => {
    const D = split(P);
    await P.open("gfx=low");
    await field(P);
    await D.sit();
    /** Der Angreifer p nimmt die nächste Einheit, der Cursor springt auf das beste Ziel, und OK greift an. */
    const strike = async (p) => {
      await D.do(p, "next");
      const a = await D.seat(p, `(() => { const e = Game.unitAt(Game.hov.c, Game.hov.r); return { u: Game.sel.u.id, e: e.id, p: e.p, hp: e.hp } })()`);
      assert.equal(a.p, 3 - p, "Der Cursor steht auf einem Gegner");
      await D.do(p, "ok");
      assert.deepEqual(await D.seat(p, "Game.l.at(-1)"), { t: "a", u: a.u, e: a.e });
      return a;
    };
    /** Spieler p schickt die Einheit u auf das Feld (c, r). */
    const send = async (p, u, c, r) => {
      const x = await P.eval(`(({ id, c, r }) => ({ id, c, r }))(${u})`);
      await D.go(p, x.c, x.r);
      await D.do(p, "ok");
      assert.equal(await D.seat(p, "Game.sel.u.id"), x.id);
      await D.go(p, c, r);
      await D.do(p, "ok");
      const o = await D.seat(p, "Game.l.at(-1)");
      assert.deepEqual([o.t, o.u, o.path.at(-1)], ["m", x.id, [c, r]]);
      return x.id;
    };
    const all = async (s) => [await P.eval(s), await D.seat(1, s), await D.seat(2, s)],
      hp = (id) => `(Rules.byId(Game.S, ${id}) || { hp: 0 }).hp`;

    const a = await strike(2),
      t = await send(1, unit("T", 1), 6, 8);
    // In der Fabrik springt der Cursor in die Bauliste, und OK nimmt das erste, was das Geld hergibt
    await D.go(1, 3, 5);
    await D.do(1, "ok");
    await D.until(1, `document.querySelector(".h-dos .h-cursor")?.dataset.a.startsWith("build:")`, 3000);
    await D.do(1, "ok");
    const k = await D.seat(1, "(({ t, k, c, r }) => [t, k, c, r])(Game.l.at(-1))");
    assert.deepEqual([k[0], k[2], k[3]], ["b", 3, 5]);
    await D.ready(1);
    await D.ready(2);
    await D.skim();
    await D.same("nach Runde 1");
    assert.deepEqual([await D.seat(1, "Game.role()"), await D.seat(2, "Game.role()")], ["A", "M"]);
    for (const x of await all(hp(a.e))) assert.ok(x < a.hp, "Der Treffer sitzt");
    for (const x of await all(`(({ c, r }) => [c, r])(Rules.byId(Game.S, ${t}))`)) assert.deepEqual(x, [6, 8]);
    for (const x of await all(`(({ k, p }) => [k, p])(Rules.at(Game.S, 3, 5))`)) assert.deepEqual(x, [k[1], 1]);

    // Dasselbe mit getauschten Rollen
    const b = await strike(1),
      s = await send(2, unit("T", 2), 12, 8);
    await D.ready(2);
    await D.ready(1);
    await D.skim();
    await D.same("nach Runde 2");
    assert.deepEqual([await D.seat(1, "Game.role()"), await D.seat(2, "Game.role()")], ["M", "A"]);
    for (const x of await all(hp(b.e))) assert.ok(x < b.hp, "Der Treffer sitzt");
    for (const x of await all(`(({ c, r }) => [c, r])(Rules.byId(Game.S, ${s}))`)) assert.deepEqual(x, [12, 8]);
  });

  scene("Fertig und doch noch nicht: die Runde beginnt erst, wenn beide fertig sind, auch bei Drücken im selben Augenblick", SIZE, async (P) => {
    const D = split(P),
      K = P.page,
      now = async () => [...(await P.eval("[Game.phase, Game.S.rd, ...Split.table.st.slice(1)]")), await D.seat(1, "Game.phase"), await D.seat(2, "Game.phase")];
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    await D.do(1, "next", "right", "ok");
    const l = await D.seat(1, "JSON.stringify(Game.l)");
    assert.match(l, /"t":"m"/);
    // Fertig: Die andere Seite erfährt es und plant in Ruhe weiter, die Runde beginnt nicht
    await D.ready(1);
    assert.deepEqual(await now(), ["split", 1, "ready", "plan", "wait", "plan"]);
    const mate = `!!document.querySelector(".h-mate")?.offsetWidth`;
    await D.until(2, mate, 3000);
    await D.do(2, "next", "ok");
    // Doch noch nicht: Alles ist wieder da, auch das Zurücknehmen, und die andere Seite sieht auch das
    await sleep(TWICE);
    await D.do(1, "ready");
    await D.until(1, `Game.phase == "plan"`, 3000);
    assert.deepEqual(await now(), ["split", 1, "plan", "plan", "plan", "plan"]);
    await D.until(2, "!" + mate, 3000);
    assert.equal(await D.seat(1, "JSON.stringify(Game.l)"), l);
    await D.do(1, "undo");
    assert.deepEqual(await D.seat(1, "Game.l"), []);
    await D.do(1, "next", "right", "ok");
    assert.equal(await D.seat(1, "Game.l.length"), 1);
    // Der eine will zurück, während der andere fertig wird: Entweder es läuft die Runde oder beide stehen, wo sie es wollten
    for (const [x, y] of [["KeyF", "KeyP"], ["KeyP", "KeyF"], ["KeyF", "KeyP"]]) {
      const rd = await P.eval("Game.S.rd"),
        done = `Game.phase == "over" || Game.S.rd > ${rd}`;
      await D.ready(1);
      await sleep(TWICE);
      await Promise.all([K.key(x), K.key(y)]);
      await P.until(`${done} || Split.table.st.join() == "0,plan,ready"`, 5000);
      if (!(await P.eval(done))) {
        await D.until(1, `Game.phase == "plan"`, 3000);
        assert.equal(await D.seat(2, "Game.phase"), "wait");
        await D.ready(1);
      }
      await P.until(done, 5000);
      await D.skim();
      await D.same("nach Runde " + rd);
    }
  });

  scene("Auch in kleinen Fenstern hat in der Fußzeile alles Platz, wenn der andere schon fertig ist", SIZE, async (P) => {
    const D = split(P),
      /** Was in der Fußzeile steht, und welche Aufschrift ihren rechten Nachbarn berührt: Befehle, Haken des anderen, „Ready“. */
      foot = (p) =>
        D.seat(p, `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))).then(() => {
          const l = [...document.querySelectorAll(".h-act .h-legend > *, .h-act > .h-mate, .h-act > .h-ready")].filter((e) => e.offsetWidth).map((e) => [e.textContent.trim(), e.getBoundingClientRect()]);
          return [l.map((x) => x[0]).join(" | "), l.filter(([, b], i) => b.right > (l[i + 1] ? l[i + 1][1].left - 4 : innerWidth + 0.5)).map((x) => x[0])];
        })`);
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    // Am längsten ist die Zeile, wenn eine Einheit mit Befehl gewählt ist. In Runde 1 zieht Seite 1, in Runde 2 greift sie an
    for (const rd of [1, 2]) {
      for (const p of [1, 2]) {
        await D.ready(3 - p);
        await D.until(p, `!!document.querySelector(".h-mate")`, 3000);
        await D.seat(p, `Game.advise(); (({ c, r }) => (Input.point(c, r), Input.act(c, r)))(Rules.byId(Game.S, Game.l.find((q) => q.t == (Game.role() == "A" ? "a" : "m")).u)); 0`);
        for (const [w, h] of [[1024, 768], [1280, 720], [SIZE.w, SIZE.h]]) {
          await P.page.resize(w, h);
          await D.until(p, `Math.abs(innerWidth - ${w / 2}) < 4`, 3000);
          const [all, over] = await foot(p);
          assert.match(all, /Withdraw.*Back.*is ready.*Ready/);
          assert.deepEqual(over, [], `Platz ${p}, Runde ${rd}, ${w}×${h}: ${all}`);
        }
        await sleep(TWICE);
        await D.do(3 - p, "ready"); // doch noch nicht
        await D.until(3 - p, `Game.phase == "plan"`, 3000);
      }
      if (rd == 1) await D.round();
    }
  });

  scene("Eine Meldung liegt in der Hälfte frei, kurz oder lang, auch neben einer Karte und dem Befehlsmenü", { w: 1280, h: 720 }, async (P) => {
    const D = split(P),
      ALL = JSON.stringify(".h-look, .h-dos, .h-co, .h-map, .h-panel, .h-act, .h-duel, .h-tide, .h-purse, .h-side > *"),
      /** Zeigt t auf dem Platz p und sagt, sobald alles steht, was die Meldung überdeckt und ob sie am Rand anstößt. */
      over = (p, t) =>
        D.seat(p, `(async () => {
          const m = document.querySelector(".h-toast"), l = [], box = (e) => e.getBoundingClientRect();
          m.hidden = true;
          Game.toast(${JSON.stringify(t)});
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          await Promise.all([m, ...document.querySelectorAll(${ALL})].flatMap((e) => e.getAnimations()).filter((a) => a.effect.getComputedTiming().endTime < 2000).map((a) => a.finished.catch(() => 0)));
          const a = box(m);
          if (m.hidden || a.width < 20 || m.textContent.trim() != ${JSON.stringify(t)}) l.push("nicht zu sehen");
          if (a.left < 4 || a.top < 4 || a.right > innerWidth - 4 || a.bottom > innerHeight - 4 || m.scrollWidth > m.clientWidth + 1) l.push("stößt an");
          for (const e of document.querySelectorAll(${ALL})) {
            const b = box(e);
            if (b.width && b.height && getComputedStyle(e).visibility != "hidden" && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) l.push(e.className);
          }
          return l;
        })()`);
    await P.open("gfx=low&view=2d");
    // Der längste Text, den hier je einer liest: Ein Befehl des Kommandeurs löst einen anderen ab
    const long = await P.eval(`Object.values(CO).flatMap(({ pw }) => pw.flatMap((w) => pw.map((x) => w.n + (x == w ? "" : " instead of " + x.n) + ": " + w.d))).sort((a, b) => b.length - a.length)[0]`);
    assert.ok(long.length > 90, long);
    // Mit Kommandeuren bleibt unten am wenigsten Platz, ohne sie gilt eine andere Regel
    for (const [o, ...sizes] of [[{}, [1280, 720]], [{ co: ["reyes", "brandt"], cp: [4, 4] }, [1280, 720], [1024, 768]]]) {
      await field(P, o);
      await D.sit();
      for (const [w, h] of sizes) {
        await P.page.resize(w, h);
        await Promise.all(
          [1, 2].map(async (p) => {
            await D.until(p, `Math.abs(innerWidth - ${w / 2}) < 4`, 3000);
            // Nichts gewählt, dann Karten, die weit hinunterreichen: Seite 1 sieht ihr beladenes Schiff und die Bauliste, Seite 2 baut in
            // dieser Runde nicht und sieht einen Gegner, auf den sie schießen kann. Zuletzt das Befehlsmenü
            const show = (c, r) => () => D.seat(p, `Game.cancel(); Input.point(${c}, ${r}); Input.act(${c}, ${r}); 0`);
            for (const [what, f, see] of [
              ["frei", () => 0, `document.querySelector(".h-look").offsetWidth && !document.querySelector(".h-dos").offsetWidth`],
              ["Karte", p == 1 ? show(5, 1) : show(8, 5), `document.querySelector('.h-dos:not([data-k="site"])')?.offsetWidth`],
              ["Bauliste", p == 1 && show(3, 5), `document.querySelector('.h-dos[data-k="site"]')?.offsetWidth`],
              ["Befehlsmenü", () => D.do(p, "menu"), `UI.kit.open == "cmd" && document.querySelector(".h-panel").offsetWidth`],
            ]) {
              if (!f) continue;
              await f();
              await D.until(p, see, 3000);
              for (const t of ["Hello.", long]) assert.deepEqual(await over(p, t), [], `${w}×${h}, Platz ${p}, ${o.co ? "mit" : "ohne"} Kommandeur, ${what}: ${t}`);
            }
            await D.do(p, "back", "back", "back");
          }),
        );
      }
      await P.eval("App.leave(); 0");
    }
  });

  scene("Sind noch Einheiten ohne Befehl, fragt der eigene Platz nach, und jede Antwort tut, was sie sagt", SIZE, async (P) => {
    const D = split(P),
      ask = async (p = 1) => {
        await sleep(TWICE);
        await D.do(p, "ready");
        await D.until(p, "UI.kit.sure > 0", 3000);
        assert.equal(await D.seat(3 - p, "UI.kit.sure"), 0, "Die andere Seite merkt davon nichts");
      },
      gold = (p) => D.seat(p, `document.querySelector(".h-act .h-ready b").textContent`);
    await P.open("gfx=low&view=2d", { confirm: true });
    await field(P);
    await D.sit();
    await sleep(700); // Gleich nach dem Platznehmen zählt „Ready“ noch nicht
    // Der Kasten sagt nur, was geschieht, je nach Rolle. Was man tun kann, steht unten an den Tasten, und „Ready“ heißt so lange anders
    for (const [p, t] of [[2, /^\d units have no orders\. They hold their fire\.$/], [1, /^\d units have no orders\. They stay put\. Land units dig in\.$/]]) {
      assert.equal(await gold(p), "Ready");
      await ask(p);
      const [box, keys, foot] = await D.seat(p, `[document.querySelector(".h-sure").textContent.trim(), document.querySelectorAll(".h-sure :is(button, kbd)").length, [...document.querySelectorAll(".h-act .h-legend > *")].map((e) => e.lastChild.textContent)]`);
      assert.match(box, t);
      assert.deepEqual([keys, foot, await gold(p)], [0, ["Show me", "Not yet"], "Commit anyway"]);
      await D.do(p, "back"); // doch noch nicht
      assert.deepEqual([await D.seat(p, "[UI.kit.sure, Game.phase]"), await gold(p)], [[0, "plan"], "Ready"]);
    }
    // Abschließen kann nur „Ready“ selbst: Jede andere Taste beendet die Frage, und das Planen geht weiter
    for (const c of ["ok", "up", "menu", "hold", "map"]) {
      await ask();
      await D.do(1, c);
      assert.deepEqual(await D.seat(1, "[UI.kit.sure, Game.phase]"), [0, "plan"], c);
    }
    await D.do(1, "map");
    await ask();
    await D.do(1, "next"); // zeig mir eine
    assert.ok(await D.seat(1, "Game.idle().some((u) => u.id === Game.sel.u.id)"));
    // Dann ist die Frage erledigt: Der nächste Druck auf OK gibt dieser Einheit ihren Befehl und schließt nicht die Runde ab
    await D.do(1, "right", "ok");
    assert.deepEqual(await D.seat(1, "[Game.phase, UI.kit.sure, Game.l.length]"), ["plan", 0, 1]);
    await ask();
    await sleep(TWICE);
    await D.do(1, "ready"); // trotzdem
    await D.until(1, `Game.phase == "wait"`, 3000);
    assert.equal(await P.eval("Split.table.st[1]"), "ready");
  });

  scene("Im Nebel sieht jeder die Runde in seiner Hälfte, und wer schneller ist, wartet", SIZE, async (P) => {
    const D = split(P),
      foot = (p) => D.seat(p, `document.querySelector(".h-act").textContent`);
    await P.open("gfx=low");
    await field(P, { fog: 1 });
    await D.sit();
    await D.do(2, "next", "ok");
    await D.do(1, "next", "right", "ok");
    await P.eval(TRACE);
    // Die Musik macht der Tisch: Welche Akzente und Stücke spielt er, während beide in ihrer Hälfte zusehen?
    await P.eval(`(() => {
      window.STING = [];
      window.CUE = [];
      const { sting, cue } = Score;
      Score.sting = (n) => (STING.push(n), sting(n));
      Score.cue = (n, ...a) => (CUE.push(n), cue(n, ...a));
    })()`);
    await D.ready(1);
    // Wer wartet, liest solange im Logbuch. Beginnt die Runde, liegt es nicht mehr davor
    await D.do(1, "menu");
    await D.press(1, "panel:log");
    assert.equal(await D.seat(1, "UI.kit.open"), "log");
    await D.ready(2);
    for (const p of [1, 2]) await D.until(p, `Game.phase == "play" && Game.viewer == ${p} && !Seat.rest`, 5000);
    assert.equal(await D.seat(1, "UI.kit.open"), "");
    assert.deepEqual(await P.eval("[Split.state, Game.phase, ...Split.table.st.slice(1)]"), ["halves", "split", "watch", "watch"]);
    // Das Pausenmenü hält beide Hälften an, und dort spult keine Taste vor
    await P.page.key("Escape");
    await P.until(`Menu.page == "pause"`, 3000);
    for (const p of [1, 2]) await D.until(p, "Seat.hold", 3000), await D.seat(p, WATCH);
    for (const k of ["KeyF", "KeyP"]) await P.page.key(k);
    await sleep(500);
    for (const p of [1, 2]) assert.deepEqual(await D.seat(p, "[Game.phase, CLOCK]"), ["play", 0], "Platz " + p);
    await P.page.key("Escape");
    for (const p of [1, 2]) await D.until(p, "CLOCK == 1", 3000);
    // Den Beginn der Angriffe hören beide zugleich, also nur einmal, und dazu das Gefechtsstück
    await P.until(`STING.includes("attack") && CUE.at(-1) == "battle"`, 5000);
    assert.deepEqual(await P.eval("STING.filter((n, i) => STING.indexOf(n) != i)"), [], "Kein Akzent doppelt");
    assert.match(await foot(1), /Skip the round/);
    // Spieler 1 spult vor und hat dann nichts zu befehlen, bis Spieler 2 genug gesehen hat. Worauf er wartet, steht unten
    await D.do(1, "ready");
    await P.until(`Split.table.st[1] == ""`, 5000);
    await D.do(1, "next", "ok", "menu", "ready");
    assert.deepEqual(await P.eval("[...Split.table.st.slice(1)]"), ["", "watch"]);
    assert.deepEqual(await D.seat(1, "[Game.phase == 'plan', Game.S.rd]"), [false, 2]);
    assert.match(await foot(1), new RegExp((await P.eval("FACTION[2].s")) + ".*watching"));
    assert.doesNotMatch(await foot(1), /Skip|Next/);
    assert.equal(await D.seat(2, "Game.phase"), "play");
    assert.match(await foot(2), /Skip the round/);
    await D.do(2, "ready");
    await D.plan(2);
    for (const p of [1, 2]) assert.doesNotMatch(await foot(p), /watching/);
    await P.until(`CUE.at(-1) != "battle"`, 5000);
    const l = await P.eval("SEEN");
    assert.ok(!l.some((s) => /whole/.test(s)), "Der Tisch bleibt verdeckt: " + l.join(" "));
    assert.ok(!l.some((s) => /plan,watch|watch,plan/.test(s)), "Keiner plant, während der andere noch zusieht: " + l.join(" "));
    await D.same();
    // Beide hören dieselbe Musik: Vom Leviathan, den nur einer sieht, darf sie dem anderen nichts sagen
    const tune = (s) => P.eval(`(${s}, Game.emit("shown", Game.V), CUE.at(-1))`),
      beast = await P.eval(`Game.V.G.map(({ c, r }) => ({ id: 999, k: "k", p: 0, c, r, hp: 9, x: 0, dig: 0, f: 0 })).find((u) => !Rules.hid(Game.V, u, 1) && Rules.hid(Game.V, u, 2))`);
    assert.ok(beast, "Ein Feld, das nur Seite 1 sieht");
    assert.notEqual(await tune(`Game.V.U.push(${JSON.stringify(beast)})`), "levi");
    assert.equal(await tune("Game.V.fog = 0"), "levi", "Sehen ihn beide, spielt sein Stück");
  });

  scene("Ohne Nebel läuft die Runde groß auf dem Tisch, auf Wunsch in den Hälften, und eine stille immer dort", SIZE, async (P) => {
    const D = split(P),
      K = P.page;
    await P.open("gfx=low");
    await field(P);
    await D.sit();
    await P.eval(TRACE);
    await D.do(2, "next", "ok");
    await D.ready(1);
    await D.ready(2);
    await P.until(`Split.state == "whole" && Game.phase == "play"`, 8000);
    for (const p of [1, 2]) await D.until(p, "Seat.rest", 3000); // Beide Hälften ruhen
    // Escape hält sie an. Im Menü spult keine Taste vor
    await K.key("Escape");
    await P.until(`Menu.page == "pause"`, 3000);
    await P.eval(WATCH);
    for (const k of ["KeyF", "KeyP", "KeyE", "KeyL"]) await K.key(k);
    await sleep(700);
    assert.deepEqual(await P.eval("[Game.phase, Menu.page, CLOCK]"), ["play", "pause", 0]);
    await K.key("Escape");
    await P.until("!Menu.page && CLOCK == 1", 3000);
    await D.hear();
    await K.key("KeyP"); // Vorspulen darf jeder der beiden
    // Wer dabei weiterhämmert, befiehlt in der neuen Runde noch nichts und schließt sie schon gar nicht ab …
    let gap = 0;
    for (let end = 0, t = Date.now(); !end || Date.now() < end; await sleep(90)) {
      const t0 = Date.now();
      for (const k of ["KeyP", "Enter", "KeyL"]) await K.key(k);
      gap = Math.max(gap, Date.now() - t);
      t = t0;
      if (!end && (await P.eval(`Split.state == "halves" && Split.table.st[2] == "plan"`))) end = Date.now() + 1100;
    }
    // Stockt der Rechner so lange, wie eine Taste ruhen muss, zählt sie zu Recht
    if (gap < 440) assert.deepEqual((await D.got(2)).map((m) => m.c), [], "Beim Hämmern kommt nichts an");
    else if ((await P.eval("Split.table.st[2]")) == "ready") await D.do(2, "ready");
    // … bis die Taste einmal geruht hat
    await sleep(480);
    await K.key("KeyL");
    await D.until(2, "Game.phase == 'plan' && Game.sel && Game.sel.u", 1000);
    await D.do(2, "back");
    await D.plan(2);
    for (const p of [1, 2]) assert.equal(await D.seat(p, "Seat.rest"), false);
    assert.ok((await P.eval("SEEN.splice(0)")).some((s) => s.startsWith("whole,play")));
    await D.same("nach der großen Runde");

    // Dieselbe Runde in den Hälften
    await P.eval(`Save.set("rounds", "halves"); 0`);
    await D.do(1, "next", "ok");
    await D.ready(1);
    await D.ready(2);
    for (const p of [1, 2]) await D.until(p, `Game.phase == "play"`, 5000);
    await D.skim();
    let l = await P.eval("SEEN.splice(0)");
    assert.ok(l.some((s) => /halves,split,watch,watch/.test(s)) && !l.some((s) => /whole/.test(s)), l.join(" "));
    await D.same("nach der Runde in den Hälften");

    // Zieht niemand und fällt kein Schuss, lohnt der große Aufzug nicht
    await P.eval(`Save.set("rounds", "whole"); 0`);
    await D.ready(1);
    await D.ready(2);
    await D.plan(4);
    l = await P.eval("SEEN.splice(0)");
    assert.ok(!l.some((s) => /whole/.test(s)), l.join(" "));
    await D.same("nach der stillen Runde");
  });

  scene("Neuladen mitten in der Planung: Die Befehle beider sind wieder da, auch aus einem alten Spielstand", SIZE, async (P) => {
    const D = split(P),
      orders = async () => [await D.seat(1, "Game.l"), await D.seat(2, "Game.l")],
      /** Lädt die Seite neu, bringt den Spielstand mit f in eine andere Form und setzt ihn über den Titel fort. */
      again = async (f) => {
        await P.open("gfx=low&view=2d", { keep: true });
        if (f) await P.eval(`(() => { const k = "tidewar-save3-hot", s = JSON.parse(localStorage.getItem(k)); (${f})(s); localStorage.setItem(k, JSON.stringify(s)); })()`);
        await P.click("[data-k=resume]");
        await D.sit();
        assert.deepEqual(await P.eval("Split.table.st.slice(1)"), ["plan", "plan"]);
      };
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    // Spieler 1 hat erst die Hälfte befohlen und eine Bestellung aufgegeben, Spieler 2 ist schon fertig
    await D.do(1, "next", "right", "ok", "next", "left", "ok");
    await D.go(1, 3, 5);
    await D.do(1, "ok", "ok");
    await D.do(2, "next", "ok");
    await D.ready(2);
    const l = await orders();
    assert.deepEqual([l[0].map((x) => x.t), l[1].map((x) => x.t)], [["m", "m", "b"], ["a"]]);
    // Gespeichert wird kurz nach dem letzten Befehl
    await P.until(`(({ l, l2 }) => JSON.stringify([l, l2]))(Save.game("hot")) == ${JSON.stringify(JSON.stringify(l))}`, 3000);
    await again();
    assert.deepEqual(await orders(), l);
    await D.same("nach dem Neuladen");
    // Früher plante einer nach dem anderen. Mit held war Spieler 1 schon fertig, und l gehörte Spieler 2 …
    await again("(s) => { s.held = s.l; s.l = s.l2; delete s.l2 }");
    assert.deepEqual(await orders(), l);
    // … ohne held plante noch Spieler 1
    await again("(s) => { s.held = null; delete s.l2 }");
    assert.deepEqual(await orders(), [l[0], []]);
    // Ging dieselbe Partie in einem anderen Fenster weiter, machen beide mit dessen Stand weiter und erfahren in ihrer Hälfte, warum
    await P.eval(`(() => {
      const k = "tidewar-save3-hot", s = JSON.parse(localStorage.getItem(k));
      s.l = s.l.slice(0, 1);
      s.at = Date.now() + 1000;
      localStorage.setItem(k, JSON.stringify(s));
      dispatchEvent(new Event("focus"));
    })()`);
    for (const p of [1, 2]) await D.until(p, `/went on in your other window/.test(document.querySelector(".h-toast:not([hidden])")?.textContent)`, 3000);
    await D.plan(1);
    assert.deepEqual(await orders(), [l[0].slice(0, 1), []]);
    await D.round();
    await D.same("eine Runde später");
    assert.equal(await P.eval("Game.S.rd"), 2);
  });

  scene("Pause, zurück, verlassen: Die Hälften halten an und sind danach spurlos weg, allein geht es normal weiter", SIZE, async (P) => {
    const D = split(P),
      K = P.page,
      orders = () => Promise.all([1, 2].map((p) => D.seat(p, "JSON.stringify([Game.l, Game.hov, Game.phase, UI.kit.open])")));
    await P.open("gfx=low&view=2d");
    await P.eval(`App.play({ mode: "hot", map: "k1", opt: { seed: 5 } }); 0`);
    await D.sit();
    await D.move(1);
    const was = await orders();
    // Eine gehaltene Taste läuft unter dem Menü nicht weiter, und keine andere kommt an
    await K.down("KeyD");
    await K.key("Escape");
    await P.until(`Menu.page == "pause"`, 3000);
    for (const p of [1, 2]) await D.until(p, "Seat.hold", 3000);
    const held = await orders();
    for (const k of ["KeyE", "KeyL", "KeyR", "KeyO", "KeyF", "KeyP", "Numpad5"]) await K.key(k);
    await sleep(300);
    assert.deepEqual(await orders(), held);
    assert.deepEqual(JSON.parse(held[0])[0], JSON.parse(was[0])[0]);
    await K.up("KeyD");
    // Wer hat welche Tasten? Dort stehen beide Spalten, und von dort geht es zurück ins Spiel
    await P.click("[data-k=two]");
    await P.until(`Menu.page == "manual"`, 3000);
    const page = await P.text("#menu .m-page, #menu");
    for (const p of [1, 2]) for (const c of ["ok", "ready", "next"]) assert.ok(page.includes(await P.eval(`Split.caps(${p}).${c}`)), `Spieler ${p}: ${c}`);
    for (let i = 0; i < 4 && (await P.menu()); i++) await K.key("Escape"), await sleep(250);
    assert.equal(await P.menu(), "");
    for (const p of [1, 2]) await D.until(p, "!Seat.hold", 3000);
    await D.do(2, "menu");
    await D.until(2, `UI.kit.open == "cmd"`, 3000);
    // Verlassen: Die Rahmen sind weg, der Stand ist gesichert
    await K.key("Escape");
    await P.click("[data-k=leave]");
    await P.until(`Menu.page == "title" && Game.mode == "demo"`, 10000);
    assert.ok(await P.eval(GONE));
    assert.deepEqual(await P.eval(`Save.game("hot").l`), JSON.parse(was[0])[0]);
    // Danach allein gegen den Rechner: Tasten, Runde und Abschluss wie immer
    await P.eval(`App.play({ mode: "ai", map: "k1", opt: { seed: 5 } }); 0`);
    await P.plan();
    assert.ok(await P.eval(GONE));
    await K.key("n");
    await P.until("Game.sel && Game.sel.u", 3000);
    await P.round();
    assert.deepEqual(await P.eval("[Game.mode, Game.S.rd]"), ["ai", 2]);
    // Und wieder zu zweit, wo es aufgehört hat
    await P.eval("App.leave(); 0");
    await P.eval(`App.resume("hot"); 0`);
    await D.sit();
    assert.deepEqual(await D.seat(1, "Game.l"), JSON.parse(was[0])[0]);
  });

  scene("Bis zum Ende gespielt: Die Auswertung erscheint, und noch einmal spielen öffnet die Hälften neu", SIZE, async (P) => {
    const D = split(P);
    await P.open("gfx=low");
    await P.eval(`App.play({ mode: "hot", map: "door", opt: { seed: 3, limit: 2 } }); 0`);
    await D.sit();
    assert.equal(await D.round(), true);
    assert.equal(await D.round(), false, "Runde 2 ist die letzte");
    await P.until(`Cinema.active && Cinema.skip(), Menu.page == "result"`, 20000);
    // Eine halbe Sekunde später drückt auch der andere, um das Schlussbild loszuwerden: Damit beginnt nicht gleich die nächste Partie
    await sleep(400);
    await P.page.key("Enter");
    await sleep(200);
    assert.equal(await P.menu(), "result");
    assert.ok(await P.eval("Game.S.over > 0"));
    // Gerechnet ist danach schon die nächste, gespielt wurden zwei: So steht es auf dem Schirm, und so liest es eine Vorlesehilfe
    assert.deepEqual(await P.eval(`(({ textContent, parentNode }) => [textContent, parentNode.parentNode.getAttribute("aria-label").split(".")[0]])(document.querySelector(".h-tide .h-rd"))`), ["Round 2 of 2", "Round 2"]);
    assert.equal(await P.eval(`Save.game("hot")`), null, "Beendetes lässt sich nicht fortsetzen");
    await P.click("[data-k=again]");
    await P.until(`Split.state == "halves" && !Menu.page && Game.phase == "split"`, 15000); // ohne die Tafeln: Beide sitzen ja noch
    for (const p of [1, 2]) await D.until(p, `Cinema.opening && Cinema.skip(), Game.phase == "plan" && Game.S.rd == 1 && !Cinema.active && !!Game.hov`, 15000);
    await D.move(1);
    assert.equal(await D.round(), true);
    await D.same("in der zweiten Partie");
    await P.eval("App.leave(); 0");
    await P.until(`Menu.page == "title"`, 5000);
    assert.ok(await P.eval(GONE));
  });

  scene("Als Datei geöffnet, wo kein Fenster dem anderen hineingreifen darf, geht alles genauso", { ...SIZE, file: true }, async (P) => {
    const D = split(P);
    await P.open("gfx=low");
    assert.match(await P.eval("location.href"), /^file:/);
    await P.click("[data-k=hotseat]");
    await P.click("[data-k=map-k1]");
    await P.click("[data-k=start]");
    await D.sit();
    // Der Browser verbietet es wirklich: Sonst fiele ein Umweg am Nachrichtenweg vorbei hier nicht auf
    assert.equal(await P.eval(`(() => { try { return typeof document.querySelector("#split iframe").contentWindow.Game } catch (x) { return x.name } })()`), "SecurityError");
    for (const p of [1, 2]) assert.equal(await D.seat(p, "Save.get('gfx')"), "low", "Die Einstellungen reisen mit");
    const l = [(await Promise.all([D.move(1), D.do(2, "next", "left")]))[0]];
    await P.until(`JSON.stringify(Save.game("hot")?.l) == ${JSON.stringify(JSON.stringify(l))}`, 3000);
    await D.round();
    await D.same("nach Runde 1");
    await P.eval(`Save.set("cb", true); 0`);
    for (const p of [1, 2]) await D.until(p, `Save.get("cb") && document.documentElement.classList.contains("cb")`, 3000);
    await D.round();
    await D.same("nach Runde 2");
    await P.open("gfx=low", { keep: true });
    await P.click("[data-k=resume]");
    await D.sit();
    assert.equal(await P.eval("Game.S.rd"), 3);
    await P.page.key("Escape");
    await P.click("[data-k=leave]");
    await P.until(`Menu.page == "title"`, 5000);
    assert.ok(await P.eval(GONE));
  });

  scene("Ein Landungsschiff fährt hin und setzt seine Leute ab, und die Befehlsliste führt zu jedem Befehl", SIZE, async (P) => {
    const D = split(P),
      spot = () => D.seat(1, "[Game.hov.c, Game.hov.r]"),
      verb = () => D.seat(1, `document.querySelector(".h-act .h-verb")?.textContent`),
      knob = () => D.seat(1, `document.querySelector(".h-cursor")?.dataset.a`),
      id = (k) => P.eval(unit(k, 1) + ".id");
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    const ship = await id("C"),
      tank = await id("K");
    await D.go(1, 5, 1);
    await D.do(1, "ok");
    await D.go(1, 9, 1);
    await D.do(1, "ok");
    // Der Cursor steht am Ziel, das Schiff bleibt gewählt, und dieselbe Taste bietet an, wer von Bord geht
    assert.deepEqual(await D.seat(1, "Game.l.map((q) => [q.t, q.u])"), [["m", ship]]);
    assert.equal(await verb(), "Unload");
    await D.do(1, "ok");
    assert.match(await knob(), /^unload:/);
    await D.do(1, "ok");
    const land = await D.seat(1, "Game.sel.at"),
      first = await spot();
    assert.ok(land.length == 2 && land.some((h) => h.join() == first.join()), "Der Cursor steht auf einem Feld, das geht");
    await D.do(1, first[0] == 9 ? "right" : "left");
    const to = await spot();
    assert.ok(land.some((h) => h.join() == to.join()) && to.join() != first.join(), "… und springt zum anderen");
    await D.do(1, "ok");
    assert.deepEqual(await D.seat(1, "Game.l.map((q) => [q.t, q.u, ...(q.path || [[q.c, q.r]]).at(-1)])"), [["m", ship, 9, 1], ["u", ship, ...to]]);
    assert.deepEqual(await spot(), [9, 1], "zurück beim Schiff");
    assert.equal(await verb(), "Unload", "Einer ist noch an Bord");
    // Dazu ein Panzer, dann die Liste: Zwei Einträge gehören demselben Schiff, und jeder ist einzeln zu erreichen
    await D.do(1, "back");
    await D.go(1, 8, 5);
    await D.do(1, "ok");
    await D.go(1, 7, 6);
    await D.do(1, "ok");
    await D.do(1, "menu");
    await D.press(1, "panel:orders");
    await D.until(1, `UI.kit.open == "orders" && !!document.querySelector(".h-panel .h-cursor")`, 3000);
    const l = `[...document.querySelectorAll(".h-panel button:not(.h-x)")]`,
      row = () => D.seat(1, `${l}.indexOf(document.querySelector(".h-cursor"))`),
      a = await D.seat(1, `${l}.map((b) => b.dataset.a)`);
    assert.ok(a.length > 3 && a[0] == a[1] && a[1] != a[2], a.join(" "));
    for (const i of [0, 1, 2, 3]) {
      if (i) await D.do(1, "down");
      assert.equal(await row(), i, "runter");
    }
    for (const c of ["up", "right", "left"]) {
      await D.do(1, c);
      assert.equal(await row(), 2, c); // seitwärts liegt in einer Liste nichts
    }
    // OK schließt die Tafel und zeigt die Einheit: Dort geht es weiter
    await D.do(1, "ok");
    assert.deepEqual(await D.seat(1, "[UI.kit.open, Game.hov.c, Game.hov.r, Game.sel.u.id]"), ["", 8, 5, tank]);
    // Zurückgenommen wird, was zuletzt kam, und der Cursor zeigt, wessen Befehl das war
    await D.do(1, "back", "left", "left", "undo");
    assert.deepEqual([await D.seat(1, "Game.l.map((q) => q.t)"), await spot()], [["m", "u"], [8, 5]]);
    await D.do(1, "undo");
    assert.deepEqual([await D.seat(1, "Game.l.map((q) => q.t)"), await spot()], [["m"], [5, 1]]);
  });

  scene("Im Befehlsmenü ist alles mit den Tasten des Spielers zu erreichen, und zurück geht es, wo man herkam", SIZE, async (P) => {
    const D = split(P),
      open = (p) => D.seat(p, "UI.kit.open"),
      knob = (p) => D.seat(p, `document.querySelector(".h-cursor")?.dataset.a`),
      // Den Ton macht der Tisch: Was von links kommt, klingt links, und umgekehrt
      snd = async (n, p) => {
        await P.until(`SND.some(([n, pan]) => n == "${n}" && ${p == 1 ? "pan < 0" : "pan > 0"})`, 3000);
        assert.ok(!(await P.eval(`SND.splice(0).some(([n, pan]) => n == "${n}" && !(${p == 1 ? "pan < 0" : "pan > 0"}))`)), n + " nur auf seiner Seite");
      };
    await P.open("gfx=low&view=2d");
    await field(P, { co: ["holt", "stahl"], cp: [4, 4] });
    await D.sit();
    await P.eval(`(() => { window.SND = []; const { play } = Sfx; Sfx.play = (n, o) => (SND.push([n, o?.pan]), play(n, o)) })()`);
    // Beide gehen es zugleich durch, jeder in seiner Rolle
    const seen = await Promise.all(
      [1, 2].map(async (p) => {
        await D.do(p, "menu");
        await D.until(p, `UI.kit.open == "cmd" && !!document.querySelector(".h-panel .h-cursor")`, 3000);
        const l = await D.seat(p, `[...document.querySelectorAll(".h-panel button:not(.h-x):not(:disabled)")].map((b) => b.dataset.a)`);
        for (const a of l.filter((a) => /^panel:/.test(a))) {
          await D.press(p, a);
          assert.equal(await open(p), a.slice(6), `Platz ${p}`);
          assert.match(await D.seat(p, `document.querySelector(".h-act").textContent`), /Back/, `Platz ${p}: ${a} nennt den Weg zurück`);
          await D.do(p, "back");
          assert.deepEqual([await open(p), await knob(p)], ["cmd", a], `Platz ${p}`);
        }
        return l;
      }),
    );
    for (const l of seen) for (const a of ["seat:next", "seat:staff", "panel:co", "panel:tide", "panel:foe", "panel:goals", "panel:log", "seat:threat", "seat:map", "seat:hq", "seat:pause"]) assert.ok(l.includes(a), a + " fehlt in " + l.join(" "));
    // Die Befehle tun, was dort steht. Zum eigenen Hauptquartier geht es mit Cursor und Karte
    for (const [p, c] of [[1, 1], [2, 16]]) {
      const far = await D.seat(p, "JSON.stringify(View.cam.state())");
      await D.press(p, "seat:hq");
      assert.deepEqual(await D.seat(p, "[UI.kit.open, Game.hov.c, Game.hov.r]"), ["", c, 5]);
      await D.until(p, "!View.cam.busy", 3000);
      assert.notEqual(await D.seat(p, "JSON.stringify(View.cam.state())"), far, "Die Karte fährt mit");
      const [x, y, w, h] = await D.seat(p, "[...View.project(Game.hov.c, Game.hov.r), innerWidth, innerHeight]");
      assert.ok(x > 0 && x < w && y > 0 && y < h, `Platz ${p}: im Bild, ${x},${y}`);
    }
    await D.do(1, "menu");
    await D.press(1, "seat:threat");
    assert.deepEqual([await D.seat(1, "Game.danger"), await D.seat(2, "Game.danger")], [true, false]);
    await D.do(2, "menu");
    await D.press(2, "seat:staff");
    assert.ok((await D.seat(2, "Game.l.length")) > 0, "Der Stab füllt auf");
    assert.deepEqual(await D.seat(1, "Game.l"), []);
    // Befehl und Ablehnung klingen auch von hier
    await P.eval("SND.length = 0; 0");
    await D.move(1);
    await snd("order", 1);
    await D.go(2, 12, 9);
    await D.do(2, "hold");
    await snd("deny", 2);
    assert.match(await D.seat(2, `document.querySelector(".h-toast:not([hidden])")?.textContent`), /Choose one of your units first/);
    // „Nächste Einheit“ schließt eine offene Tafel und geht zurück auf die Karte
    await D.do(1, "menu");
    await D.press(1, "panel:tide");
    await D.do(1, "next");
    assert.equal(await open(1), "");
    assert.ok(await D.seat(1, "!!Game.sel.u && Game.hov.c == Game.sel.u.c && Game.hov.r == Game.sel.u.r"));
    // Was auf einer Taste steht, verrät der Browser, und der kennt jedes Zeichen: Es bleibt Text
    await P.eval(`document.querySelector("#split iframe").contentWindow.postMessage({ k: "keys", l: { ...Split.caps(1), menu: "<i>&amp;", ok: "<i>&amp;" } }, "*"); 0`);
    await D.do(1, "back", "back", "menu");
    await D.until(1, `[...document.querySelectorAll(".h-act kbd")].some((k) => k.textContent == "<i>&amp;")`, 3000);
    assert.equal(await D.seat(1, `document.querySelectorAll("kbd *").length`), 0);
    await D.press(1, "seat:pause");
    await P.until(`Menu.page == "pause"`, 3000);
  });

  scene("Ein Kommandeur zielt: Der Cursor springt von Gegner zu Gegner, und wo niemand zu sehen ist, wird einmal nachgefragt", SIZE, async (P) => {
    const D = split(P),
      at = (p) => D.seat(p, "[Game.hov.c, Game.hov.r]"),
      told = (p) => D.seat(p, `document.querySelector(".h-toast:not([hidden])")?.textContent.trim()`);
    await P.open("gfx=low&view=2d");
    await field(P, { fog: 1, co: ["nyx", "reyes"], cp: [9, 9] });
    await D.sit();
    // Beide zugleich: links Blackout auf ein einzelnes Feld, rechts Thunder Run auf ein Feld und seine Nachbarn
    await Promise.all(
      [[1, 1, 0], [2, 2, 1]].map(async ([p, i, r]) => {
        const key = "p" + (i + 1),
          // Was dieser Spieler sieht, mit der Entfernung vom Cursor, und eine verborgene Einheit, um die herum er niemanden sieht
          [seen, dark] = await D.seat(p, `((l) => [l.map((u) => [u.c, u.r, Hex.dist(u, Game.hov)]), Game.S.U.filter((u) => u.p == ${3 - p} && u.in == null && Rules.hid(Game.S, u, ${p}) && l.every((e) => Hex.dist(e, u) > ${r})).map((u) => [u.c, u.r])[0]])(Rules.foes(Game.S, ${p}))`),
          far = (h) => seen.find(([c, r]) => c == h[0] && r == h[1])?.[2];
        assert.ok(seen.length > 1 && dark, `Platz ${p}: ${JSON.stringify([seen, dark])}`);
        await D.do(p, key);
        assert.equal(await D.seat(p, "Game.sel.pw"), i);
        const way = [await at(p)];
        assert.equal(far(way[0]), Math.min(...seen.map((x) => x[2])), `Platz ${p}: erst der nächste`);
        assert.deepEqual(await D.seat(p, `[...document.querySelectorAll(".h-act .h-legend > *")].map((e) => e.lastChild.textContent)`), ["Aim", "Confirm", "Next target", "Back"]);
        // Reihum zu jedem, den er sieht, und kein Hinweis auf die anderen
        for (let n = 0; n < seen.length; n++) await D.do(p, "next"), way.push(await at(p));
        assert.deepEqual(way.at(-1), way[0]);
        assert.deepEqual(way.slice(0, -1).map(far), seen.map((x) => x[2]).sort((a, b) => a - b), `Platz ${p}: ${way.join(" ")}`);
        assert.equal(new Set(way.map(String)).size, seen.length);
        // Wo niemand zu sehen ist, fragt das Spiel einmal nach, auch wenn dort jemand im Nebel steht: Sonst verriete es ihn
        await D.go(p, ...dark);
        await D.do(p, "ok");
        assert.equal(await told(p), "Nobody in sight there. Choose it again to go ahead.");
        assert.deepEqual(await D.seat(p, "[Game.l, Game.sel.pw]"), [[], i]);
        await D.do(p, "ok");
        assert.deepEqual(await D.seat(p, "[Game.l, !!Game.sel]"), [[{ t: "p", i, c: dark[0], r: dark[1] }], false]);
        assert.equal(await told(p), (await D.seat(p, `CO[Game.S.co[${p}]].pw[${i}].n`)) + " it is.");
        // Dieselbe Taste nimmt den Befehl zurück. Auf einen Gegner, den er sieht, gilt es sofort
        await D.do(p, key);
        assert.deepEqual(await D.seat(p, "Game.l"), []);
        await D.do(p, key);
        const [c, y] = await at(p);
        assert.ok(far([c, y]) >= 0, `Platz ${p}: ${c},${y}`);
        await D.do(p, "ok");
        assert.deepEqual(await D.seat(p, "Game.l"), [{ t: "p", i, c, r: y }]);
      }),
    );
    await D.round();
    await D.same("nach beiden Befehlen");
  });

  scene("Wer in der Angriffsrunde seine Fabrik öffnen will, erfährt, warum es nicht geht", SIZE, async (P) => {
    const D = split(P);
    await P.open("gfx=low&view=2d");
    await field(P, { co: ["stahl", "holt"], cp: [4, 4] });
    await D.sit();
    await D.go(2, 14, 5);
    assert.equal(await D.seat(2, `document.querySelector(".h-act .h-verb")?.textContent`), "Look", "Bauen steht hier nicht zur Wahl");
    await D.do(2, "ok");
    await D.until(2, `/only build in the round in which you move/.test(document.querySelector(".h-toast:not([hidden])")?.textContent)`, 3000);
    assert.deepEqual(await D.seat(2, `[Game.l, document.querySelectorAll('[data-a^="build:"]').length]`), [[], 0]);
    // Auf der anderen Seite geht es in derselben Runde. Ziffern stehen nicht in der Liste, die rufen hier die Kommandeure
    await D.go(1, 3, 5);
    assert.equal(await D.seat(1, `document.querySelector(".h-act .h-verb")?.textContent`), "Build");
    await D.do(1, "ok");
    assert.deepEqual(await D.seat(1, `[document.querySelectorAll('.h-dos [data-a^="build:"]').length > 3, document.querySelectorAll(".h-dos kbd").length]`), [true, 0]);
    // Ruft er ihn mitten in der Liste, bleibt sie offen, und der Cursor steht noch, wo er stand
    await D.do(1, "down");
    const knob = `document.querySelector(".h-dos .h-cursor")?.dataset.a`,
      a = await D.seat(1, knob);
    assert.match(a, /^build:/);
    await D.do(1, "p1");
    assert.deepEqual([await D.seat(1, "Game.l.map((q) => q.t)"), await D.seat(1, knob)], [["p"], a]);
    await D.do(1, "p1", "ok");
    assert.deepEqual(await D.seat(1, "Game.l.map((q) => [q.t, q.k])"), [["b", a.slice(6)]]);
    // Auch die Taste zum Stehenbleiben heißt, was sie in dieser Rolle und bei dieser Einheit tut
    const hold = (p) => D.seat(p, `(document.querySelector(".h-act .h-legend").textContent.match(/Stay put|Hold fire|Withdraw/) || [""])[0]`);
    for (const [p, t] of [[1, "Stay put"], [2, "Hold fire"]]) {
      await D.do(p, "back");
      const { c, r } = await P.eval(`(({ c, r }) => ({ c, r }))(${unit("K", p)})`);
      await D.go(p, c, r);
      for (const [x, on] of [[t, true], ["Withdraw", false], [t, false]]) {
        if (!(await D.seat(p, "Game.sel && Game.sel.u"))) await D.go(p, c, r), await D.do(p, "ok");
        assert.equal(await hold(p), x, `Platz ${p}`);
        if (on || x == "Withdraw") await D.do(p, "hold");
      }
    }
  });

  for (const view of ["3d", "2d"])
    scene(`Kein Blatt bleibt über dem Cursor liegen (${view})`, SIZE, async (P) => {
      const D = split(P),
        /** Liegt das Feld unter dem Cursor hinter dem Teil s der Oberfläche? */
        under = (s, at = "View.project(Game.hov.c, Game.hov.r)") =>
          `(() => { const [x, y] = ${at} || [-1, -1]; return [...document.querySelectorAll(${JSON.stringify(s)})].some((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && x > b.left && x < b.right && y > b.top && y < b.bottom }) })()`;
      await P.open("gfx=low&view=" + view);
      // Eine zweite Fabrik von Seite 1 steht ganz am rechten Kartenrand
      await field(P, {}, `Object.assign(S.G.find((t) => t.c == 17 && t.r == 8), { t: "F", o: 1 })`);
      await D.sit();
      for (const p of [1, 2]) {
        // Die Ziele oben links: Der Cursor läuft unter das Blatt, und die Karte rückt nach
        const side = ".h-side > *",
          h = await D.seat(p, `Game.S.G.map(({ c, r }) => [c, r]).find(([c, r]) => ${under(side, "View.project(c, r)")})`);
        assert.ok(h, `Platz ${p}: Unter den Zielen liegt ein Feld der Karte`);
        await D.go(p, ...h);
        await D.until(p, `!${under(side)} && !View.cam.busy`, 1000);
        // Das Einheitenblatt oben rechts erscheint erst mit der Auswahl, und zwar dort, wo die Einheit steht
        const drawn = () => D.seat(p, "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(View.project(Game.hov.c, Game.hov.r)))))");
        await D.seat(p, `(({ c, r }) => (Input.point(c, r), View.cam.to(c, r, { ms: 0 })))(${unit("T", p)}); 0`);
        const [x, y] = await drawn();
        await D.seat(p, `View.cam.shift(innerWidth * 0.8 - ${x}, innerHeight * 0.35 - ${y}, 0); 0`);
        const at = await drawn();
        await D.do(p, "ok");
        await D.until(p, `!!document.querySelector(".h-dos").offsetWidth`, 3000);
        assert.ok(await D.seat(p, under(".h-dos", JSON.stringify(at))), `Platz ${p}: Dort läge das Blatt über dem Cursor, ${at}`);
        await D.until(p, `!${under(".h-dos")} && !View.cam.busy`, 1000);
      }
      // Am Kartenrand geht es nur, wenn die Karte über ihn hinausrückt, und das auch in schmalen Hälften. Danach liegt sie wieder richtig
      await P.page.resize(1024, 768);
      await D.do(1, "back", "back");
      await D.seat(1, "Input.point(16, 8, 1); 0");
      await D.do(1, "right");
      await D.seat(1, "View.cam.shift(-9999, 0, 0); 0");
      await D.until(1, "innerWidth < 520 && !View.cam.busy", 3000);
      const edge = await D.seat(1, "View.cam.state().x");
      await D.do(1, "ok");
      await D.until(1, `document.querySelector(".h-dos .h-cursor")?.dataset.a.startsWith("build:")`, 3000);
      await D.until(1, `!${under(".h-dos")} && !View.cam.busy`, 1000);
      const [x, y, w, h] = await D.seat(1, "[...View.project(17, 8), innerWidth, innerHeight]");
      assert.ok(x > 0 && x < w && y > 0 && y < h, `Die Fabrik ist zu sehen: ${x},${y}`);
      assert.ok((await D.seat(1, "View.cam.state().x")) > edge + 0.5, "Die Karte ist über ihren Rand hinausgerückt");
      await D.do(1, "back");
      await D.until(1, `!document.querySelector(".h-dos").offsetWidth && !View.cam.busy && View.cam.state().x < ${edge} + 0.01`, 2000);
    });

  scene("Kommt eine Hälfte mit der 3D-Karte nicht mit, bekommen beide die flache, und ein schwaches Gerät beginnt gleich damit", SIZE, async (P) => {
    const D = split(P),
      kinds = () => Promise.all([P.eval("View.kind"), D.seat(1, "View.kind"), D.seat(2, "View.kind")]),
      told = async (t) => {
        for (const p of [1, 2]) await D.until(p, `View.kind == "2d" && (document.querySelector(".h-toast:not([hidden])")?.textContent || "").includes("${t}")`, 15000);
      };
    await P.open("gfx=low");
    await field(P);
    await D.sit();
    assert.deepEqual(await kinds(), ["3d", "3d", "3d"]);
    // Der Grafiktreiber der einen Hälfte stürzt ab und kommt nicht wieder. Das hat mit der Stärke des Geräts nichts zu tun
    await D.seat(1, `GL.gl.getExtension("WEBGL_lose_context").loseContext(); 0`);
    await told("stopped answering");
    assert.deepEqual([...(await kinds()), await P.eval("Save.prof.weak"), await P.eval("Save.prof.weak2")], ["3d", "2d", "2d", 0, 0]);
    await D.move(1);
    assert.equal(await D.round(), true, "Gespielt wird weiter");
    await D.same("nach dem Wechsel der Karte");
    // Zwei zugleich sind dem Gerät zu viel: Das merkt sich der Tisch, der selbst weiter die große Karte zeigt
    await D.seat(2, `Seat.flat("Too much for this device", 1); 0`);
    await told("Too much for this device");
    await P.until("Save.prof.weak2 == 1", 3000);
    assert.equal(await P.eval("Save.prof.weak"), 0);
    await P.eval("App.leave(); 0");
    await field(P);
    await D.loaded();
    assert.deepEqual(await kinds(), ["3d", "2d", "2d"], "Die nächsten Hälften beginnen flach");
  });

  scene("Kommt eine Hälfte nicht in Gang oder sind Rahmen gesperrt, schließt der Tisch und sagt es", SIZE, async (P) => {
    const K = P.page,
      closed = async (ms) => {
        await P.until(`Menu.page == "title" && ${GONE}`, ms);
        await P.until(`/two halves won’t open here/.test(document.querySelector(".h-toast:not([hidden])")?.textContent)`, 1000);
      };
    // Rahmen 2 bekommt keine Zeichenfläche. Das entscheidet sich erst beim Aufruf: Manchmal läuft das Script noch auf der leeren Seite,
    // mit der jeder Rahmen beginnt, und deren Fenster bleibt
    await K.before(`(() => {
      const { getContext } = HTMLCanvasElement.prototype, wait = setTimeout;
      HTMLCanvasElement.prototype.getContext = function (...a) { return /[?&]seat=2/.test(location.search) ? null : getContext.apply(this, a) };
      window.setTimeout = (f, ms, ...a) => wait(f, ms == 1000 && window.FAST ? 50 : ms, ...a);
    })()`);
    await P.open("gfx=low&view=2d");
    await P.eval(`App.play({ mode: "hot", map: "k1", opt: { seed: 5 } }); 0`);
    // Er sagt es dem Tisch, und der wartet dann nicht erst ab, ob noch etwas kommt
    await closed(10000);
    assert.ok(K.errors.length && K.errors.every((e) => /No way to draw/.test(e)), K.errors.join("\n"));
    // Eine strenge Einbettung lässt gar keine Rahmen zu: Von dort kommt kein Wort. Die Geduld dafür vergeht hier zwanzigmal so schnell
    K.errors.length = 0;
    await P.eval(`(() => {
      window.FAST = 1;
      document.head.insertAdjacentHTML("beforeend", '<meta http-equiv="Content-Security-Policy" content="frame-src \\'none\\'">');
      document.querySelector(".h-toast").hidden = true;
      App.play({ mode: "hot", map: "k1", opt: { seed: 5 } });
    })()`);
    await closed(10000);
    assert.ok(!K.errors.some((e) => /No way to draw/.test(e)), "Diesmal lädt gar kein Rahmen: " + K.errors.join("\n"));
    K.errors.length = 0; // Dass die Rahmen gesperrt sind, steht zu Recht in der Konsole
    // Allein geht es weiter
    await P.eval(`App.play({ mode: "ai", map: "k1", opt: { seed: 5 } }); 0`);
    await P.plan();
    await P.round();
  });

  scene("Ein Platz hört nur auf seinen eigenen Tisch: Eine fremde Seite, die ihn einrahmt, bewirkt nichts", { w: 700, h: 500 }, async (P) => {
    // Anderer Port, andere Herkunft
    const far = await serve(ROOT, { own: (p) => (p == "/fremd.html" ? "<!doctype html><title>Fremd</title>" : null) }),
      inside = (s) => P.page.inside("?seat=1", s);
    try {
      await P.page.goto(far.url + "fremd.html");
      await P.eval(`(() => {
        window.GOT = [];
        addEventListener("message", (e) => GOT.push(e.data.k));
        const f = document.createElement("iframe");
        f.src = ${JSON.stringify(P.url + "?seat=1&mute&view=2d")};
        document.body.append(f);
      })()`);
      await P.until(`GOT.includes("drawn")`, 20000);
      await inside(`window.N = 0; addEventListener("message", () => N++); 0`);
      await P.eval(`for (const m of [{ k: "set", key: "cb", v: true }, { k: "toast", t: "Fremd" }, { k: "keys", l: { ok: "Fremd" } }]) document.querySelector("iframe").contentWindow.postMessage(m, "*"); 0`);
      for (let i = 0; i < 60 && (await inside("N")) < 3; i++) await sleep(50);
      assert.deepEqual(await inside(`[N, Save.get("cb"), document.body.textContent.includes("Fremd"), Seat.key("ok").includes("Fremd")]`), [3, false, false, false]);
    } finally {
      far.close();
    }
  });

  scene("Die Tastatur gehört immer dem Tisch, und die Maus bewirkt in den Hälften nichts", SIZE, async (P) => {
    const D = split(P),
      K = P.page,
      state = () => Promise.all([1, 2].map((p) => D.seat(p, "JSON.stringify([Game.l, Game.sel && [Game.sel.c, Game.sel.r], Game.hov, UI.kit.open, View.cam.state()])"))),
      mine = `document.hasFocus() && document.activeElement === document.body`;
    // Als Erster hört die Seite jeden Druck und sieht kurz danach nach, ob der Browser ihn noch bekommt
    await K.before(`addEventListener("keydown", (e) => setTimeout(() => (window.TOOK = e.defaultPrevented)), true)`);
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    assert.ok(await P.eval(mine));
    // Hält einer aus Versehen Strg, Alt oder ⌘, geht für beide alles weiter, und der Browser tut nichts Eigenes. Ihm gehören nur
    // Kürzel mit Tasten, die niemand braucht
    await D.hear();
    const CTRL = { modifiers: 2 },
      ALT = { modifiers: 1 },
      META = { modifiers: 4 };
    for (const [k, o, p, c] of [
      ["KeyD", CTRL, 1, "step"],
      ["ArrowLeft", CTRL, 2, "step"],
      ["KeyE", ALT, 1, "next"],
      ["Enter", META, 2, "ok"],
      ["KeyQ", {}, 1, "back"],
      ["Backspace", {}, 2, "back"],
      ["KeyH", {}, 0],
      ["Tab", {}, 0],
      ["Alt", ALT, 0],
    ]) {
      await P.eval("window.TOOK = null; 0");
      await K.key(k, "", o);
      await P.until("TOOK != null", 2000);
      assert.equal(await P.eval("TOOK"), true, `${k} mit ${o.modifiers || 0} bleibt hier`);
      for (const q of [1, 2]) assert.deepEqual((await D.got(q)).map((m) => m.c), q == p ? [c] : [], `${k} mit ${o.modifiers || 0}, Platz ${q}`);
    }
    for (const [k, o] of [["KeyH", CTRL], ["KeyB", META], ["F5", {}], ["F11", {}]]) {
      await P.eval("window.TOOK = null; 0");
      await K.key(k, "", o);
      await P.until("TOOK != null", 2000);
      assert.equal(await P.eval("TOOK"), false, `${k} mit ${o.modifiers || 0} gehört dem Browser`);
    }
    // M stellt die Musik um, auch mit Feststelltaste, und das lesen beide in ihrer Hälfte
    for (const [key, t] of [["m", "Music off."], ["M", "Music on."]]) {
      await K.key("KeyM", "", { key });
      for (const p of [1, 2]) await D.until(p, `document.querySelector(".h-toast:not([hidden])")?.textContent.trim() == "${t}"`, 3000);
      assert.equal(await P.eval(`Save.get("music") > 0`), key == "M");
    }
    for (const p of [1, 2]) await D.do(p, "back");
    const was = await state();
    for (const x of [340, 1020]) {
      await K.click(x, 380); // auf die Karte
      await K.click(x, 745); // auf „Ready“ und die Fußleiste
      await K.click(x, 380, "right");
      await K.drag(x, 380, x + 150, 300);
      await K.wheel(x, 380, -400);
      assert.ok(await P.eval(mine), "Fokus nach dem Klicken bei " + x);
    }
    for (const mod of ["", "shift", ""]) await K.key("Tab", mod);
    assert.ok(await P.eval(mine), "Fokus nach Tab");
    for (const p of [1, 2]) assert.equal(await D.seat(p, "document.hasFocus()"), false);
    assert.deepEqual(await state(), was);
    // Wer klickt, sieht einen Moment lang, wie es geht, und kommt mit der Maus wenigstens ins Menü
    assert.ok(await P.eval(`document.getElementById("split").classList.contains("s-ask")`));
    await D.do(1, "next");
    await D.until(1, "Game.sel && Game.sel.u", 3000);
    await P.click("#split .s-esc button");
    await P.until(`Menu.page == "pause"`, 3000);
    // Zurück mit der Maus: Der Knopf darf den Fokus nicht mitnehmen
    await P.click("[data-k=resume]");
    for (const p of [1, 2]) await D.until(p, "!Seat.hold", 3000);
    await D.do(1, "back");
    await D.do(2, "next");
    await D.until(1, "!Game.sel", 3000);
    await D.until(2, "Game.sel && Game.sel.u", 3000);
  });

  scene("Öffnet der eine das Menü, drückt der andere darin nichts aus Versehen; Rechtsklick und ⌘ bringen niemanden aus dem Tritt", SIZE, async (P) => {
    const D = split(P),
      K = P.page;
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    for (const k of ["Enter", "Space"]) {
      await K.key("Escape");
      await P.until(`Menu.page == "pause"`, 3000);
      await K.key(k);
      await sleep(150);
      assert.equal(await P.menu(), "pause", k + " galt noch dem Spiel");
      await sleep(900);
      await K.key(k); // … und jetzt „Back to the battle“
      for (const p of [1, 2]) await D.until(p, "!Seat.hold", 3000);
    }
    // Ein offenes Kontextmenü des Browsers bekäme die Tasten beider. Im Menü des Spiels stört es niemanden
    await P.eval(`window.CM = []; addEventListener("contextmenu", (e) => CM.push(e.defaultPrevented)); 0`);
    await K.click(340, 380, "right");
    await P.eval(`document.body.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); 0`); // die Taste dafür
    await P.until("CM.length == 2", 2000);
    assert.deepEqual(await P.eval("CM"), [true, true]);
    // Wird die Richtungstaste losgelassen, solange ⌘ unten ist, erfährt die Seite auf einem Mac nichts davon
    await D.hear();
    await K.down("KeyD");
    await D.until(1, "GOT.length > 2", 5000);
    await P.eval(`for (const t of ["keydown", "keyup"]) dispatchEvent(new KeyboardEvent(t, { key: "Meta", code: "MetaLeft", metaKey: t == "keydown" })); 0`);
    await D.got(1);
    await sleep(300);
    assert.deepEqual(await D.got(1), [], "Der Cursor steht");
    await K.up("KeyD");
    // Kennt ein älterer Browser round() noch nicht, sind die Hälften trotzdem gleich breit
    await P.eval(`(async () => {
      const l = document.querySelector('link[href^="split.css"]'),
        s = document.createElement("style");
      s.textContent = (await (await fetch(l.href)).text()).replaceAll("round(", "unbekannt(");
      l.replaceWith(s);
    })()`);
    assert.deepEqual(await P.eval(`[...document.querySelectorAll(".s-half")].map((e) => e.getBoundingClientRect().width)`), [SIZE.w / 2 - 2, SIZE.w / 2 - 2]);
  });

  scene("Wer keine Einheit mehr hat, beginnt am Hauptquartier und baut mit den Tasten eine neue", SIZE, async (P) => {
    const D = split(P);
    await P.open("gfx=low&view=2d");
    await field(P, {}, "S.U = S.U.filter((u) => u.p == 2)");
    await D.sit();
    assert.deepEqual(await D.seat(1, "[Game.hov.c, Game.hov.r]"), [1, 5]);
    await D.go(1, 3, 5);
    await D.do(1, "ok", "ok");
    assert.deepEqual(await D.seat(1, "Game.l.map((q) => [q.t, q.c, q.r])"), [["b", 3, 5]]);
  });

  scene("In der flachen Ansicht: Tisch und beide Hälften zeichnen, und beide Arten der Runde laufen", SIZE, async (P) => {
    const D = split(P);
    await P.open("quick=k1&mode=hot&view=2d&opt=" + q({ seed: 5 }));
    await D.sit();
    assert.equal(await P.eval("View.kind"), "2d");
    for (const p of [1, 2]) assert.equal(await D.seat(p, "View.kind"), "2d");
    /** Streuung der Helligkeit in der linken und rechten Hälfte des Bilds: Eine leere fiele auf. */
    const looks = async () => {
      const s = (await P.page.shot()).toString("base64");
      return P.eval(`(async () => {
        const im = new Image();
        im.src = "data:image/png;base64,${s}";
        await im.decode();
        return [0, 1].map((i) => {
          const g = new OffscreenCanvas(60, 60).getContext("2d");
          g.drawImage(im, (i * im.width) / 2 + im.width * 0.1, im.height * 0.3, im.width * 0.3, im.height * 0.4, 0, 0, 60, 60);
          const d = g.getImageData(0, 0, 60, 60).data, l = [];
          for (let k = 0; k < d.length; k += 4) l.push((d[k] + d[k + 1] + d[k + 2]) / 3);
          const m = l.reduce((a, b) => a + b) / l.length;
          return Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / l.length);
        });
      })()`);
    };
    for (const x of await looks()) assert.ok(x > 8, "Eine Hälfte ist leer: " + x);
    for (const p of [1, 2]) await D.seat(p, "Game.advise(1); 0");
    await D.ready(1);
    await D.ready(2);
    await P.until(`Split.state == "whole" && Game.phase == "play"`, 8000);
    for (const x of await looks()) assert.ok(x > 8, "Der Tisch ist leer: " + x);
    await D.skim();
    await D.same("nach der großen Runde");
    await P.eval(`Save.set("rounds", "halves"); 0`);
    await D.round();
    await D.same("nach der Runde in den Hälften");
  });
});
