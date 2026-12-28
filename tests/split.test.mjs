// Zwei Spieler an einer Tastatur (Bauplan §23), im echten Browser und nur mit Tasten gespielt: Platz nehmen, zugleich planen, fertig und
// doch noch nicht, die Runde groß oder in den Hälften, Neuladen, Pause, Ende. Die Regeln des Tischs prüft duo.test.mjs ohne Browser, was
// eine Hälfte im Nebel verraten könnte e2e.test.mjs, Blick und Protokoll je Seite resume.test.mjs.
//   node --test --test-name-pattern="Datei" tests/split.test.mjs   nur eine Szene
import { describe } from "node:test";
import assert from "node:assert/strict";
import { ROOT, serve, sleep } from "./lib/chrome.mjs";
import { scene } from "./lib/player.mjs";
import { split, TWICE } from "./lib/split.mjs";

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
/** Kein Rahmen und kein Rest der Hälften mehr da. */
const GONE = `Split.state == "" && !document.getElementById("split") && !document.querySelector("iframe")`;

describe("Zwei Spieler, eine Tastatur", { concurrency: +(process.env.E2E || 4) }, () => {
  scene("Vom Titel ins Spiel: für jeden eine Tafel, und erst wenn beide sitzen, planen beide zugleich", SIZE, async (P) => {
    const D = split(P),
      K = P.page;
    await P.open("gfx=low");
    await P.click("[data-k=hotseat]");
    // Schon beim Aussuchen der Karte steht unter jedem Kommandeur, welche Hälfte und welche fünf Tasten er bekommt
    assert.deepEqual(await P.eval(`[...document.querySelectorAll("#menu .m-page:not([inert]) .m-hand-of")].map((e) => [e.firstChild.textContent, ...[...e.querySelectorAll("kbd")].map((k) => k.textContent)])`), [
      ["Left half", ...Object.values(await P.eval("Split.caps(1)"))],
      ["Right half", "↑", "←", "↓", "→", "Enter"],
    ]);
    await P.click("[data-k=map-k1]");
    // Wer etwas umstellt, während die Hälften noch laden, bekommt es dort auch
    await P.eval(`Game.on("start", (o) => o.mode == "hot" && Save.set("cb", true)); 0`);
    await P.click("[data-k=start]");
    await P.until(`Split.state == "join"`, 15000);
    // Mehr als fünf Tasten hat niemand zu lernen, und keine gehört beiden. Was auf jeder Tastatur gleich heißt, steht genau so da;
    // Buchstaben liegen je nach Land woanders
    const caps = await P.eval("[Split.caps(1), Split.caps(2)]");
    assert.deepEqual(caps[1], { up: "↑", left: "←", down: "↓", right: "→", go: "Enter" });
    assert.deepEqual([Object.keys(caps[0]).sort().join(), caps[0].go], ["down,go,left,right,up", "Space"]);
    for (const c of ["up", "left", "down", "right"]) assert.match(caps[0][c], /^[^\sa-z]$/u, c);
    const signs = caps.flatMap(Object.values);
    assert.equal(new Set(signs).size, 10, "Keine Taste zweimal: " + signs.join(" "));
    // Jede Tafel nennt die Tasten ihres Spielers und keine anderen, dazu alle vier Befehle, und nichts ragt heraus oder unter die Zeile unten
    const cards = await P.eval(`[...document.querySelectorAll("#split .s-card")].map((e) => [...e.querySelectorAll("kbd")].map((k) => k.textContent))`);
    assert.deepEqual(cards.map((l) => [...new Set(l)].sort()), caps.map((l) => Object.values(l).sort()));
    assert.deepEqual(await P.eval(`[...document.querySelectorAll("#split .s-card")].map((e) => [...e.querySelectorAll(".s-ways b")].map((b) => b.textContent))`), [
      ["Move", "Build, repair", "Ready", "Whole map"],
      ["Attack", "Build, repair", "Ready", "Whole map"],
    ]);
    for (const [w, h] of [[1024, 768], [1280, 593], [1366, 641], [1920, 1080], [SIZE.w, SIZE.h]]) {
      await K.resize(w, h);
      const l = await P.eval(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))).then(() => {
        const q = (e) => e.getBoundingClientRect(), esc = q(document.querySelector(".s-esc"));
        return [...document.querySelectorAll(".s-box")].flatMap((b) => {
          const B = q(b), H = q(b.closest(".s-half"));
          return [B.top >= 8, B.bottom <= esc.top, B.left >= H.left + 8, B.right <= H.right - 8, ...[...b.querySelectorAll(".s-ways > div")].map((e) => e.scrollWidth <= e.clientWidth)];
        });
      })`);
      assert.ok(l.length == 16 && l.every(Boolean), `Die Tafeln passen in ${w}×${h}: ${l}`);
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
    for (const k of ["Space", "KeyD", "Space"]) await K.key(k);
    assert.deepEqual(await P.eval(`[Split.state, Split.table.st.join(), ${sat}]`), ["join", "0,,", [1]]);
    for (const p of [1, 2]) assert.notEqual(await D.seat(p, "Game.phase"), "plan", "Platz " + p);
    // Beide sehen den Auftakt von ihrer Seite. Was in den ersten Augenblicken noch auf den Tasten ist, kürzt ihn nicht ab …
    await D.hear();
    const t0 = Date.now();
    for (const k of ["Enter", "Enter", "Space", "Enter"]) await K.key(k);
    if (Date.now() - t0 < 400) for (const p of [1, 2]) assert.deepEqual(await D.got(p), [], "Platz " + p);
    await P.until(`Split.state == "halves"`, 5000);
    for (const p of [1, 2]) await D.until(p, "Cinema.opening", 5000);
    // … aber wer ungeduldig weiterdrückt, kommt bald durch, und zwar jeder nur bei sich
    let through = false;
    for (let i = 0; i < 4 && !through; i++) {
      await sleep(480);
      await D.do(2, "go");
      through = (await D.got(2)).some((m) => m.c == "go");
    }
    assert.ok(through, "Alle halbe Sekunde ein Druck genügt");
    await D.until(2, "!Cinema.active", 3000);
    assert.ok(await D.seat(1, "Cinema.opening"), "Der andere Auftakt läuft weiter");
    await D.do(1, "+right");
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
    await Promise.all([D.do(1, "go", "left", "left", "go"), D.do(2, "+up", "go", "+up", "go")]);
    const l = [null, await D.seat(1, "Game.l"), await D.seat(2, "Game.l")],
      id = async (k, p) => P.eval(unit(k, p) + ".id");
    assert.deepEqual(l[1].map((x) => [x.t, x.u, x.path.at(-1)]), [["m", await id("T", 1), [5, 7]]]);
    assert.deepEqual(l[2].map((x) => [x.t, x.u]).sort(), [["a", await id("K", 2)], ["a", await id("A", 2)]].sort());
    for (const x of l[2]) assert.equal(await P.eval(`Rules.byId(Game.S, ${x.e}).p`), 1, "auf den Gegner");
    for (const p of [1, 2]) await P.until(`JSON.stringify(Game.desk[${p}]) == ${JSON.stringify(JSON.stringify(l[p]))}`, 3000);
    assert.deepEqual([(await got(1)).map((m) => m.c), (await got(2)).map((m) => m.c)], [["go", "step", "step", "go"], ["up", "go", "up", "go"]]);
  });

  scene("Angetippt, mit einer Richtung oder gehalten: Aus jedem Druck auf die Aktionstaste wird genau ein Befehl", SIZE, async (P) => {
    const D = split(P),
      { play } = D,
      calm = (hold) => P.eval(`document.querySelectorAll("#split iframe").forEach((f) => f.contentWindow.postMessage({ k: "calm", hold: ${hold}, rest: false }, "*")); 0`),
      open = (p) => D.seat(p, `!document.querySelector(".h-wheel").hidden`),
      at = (p) => D.seat(p, "[Game.hov.c, Game.hov.r]");
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    await D.hear();
    // Erst nur, was der Tisch versteht: Die Plätze hören mit, tun aber nichts
    await calm(true);
    const HANDS = [
      [1, "Space", "KeyW", "KeyA", "KeyS", "KeyD"],
      ...["Enter", "Numpad0", "Numpad5", "NumpadEnter"].map((go) => [2, go, "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"]),
      [2, "Numpad0", "Numpad8", "Numpad4", "Numpad2", "Numpad6"],
    ];
    for (const [p, go, up, left, down, right] of HANDS)
      for (const [what, want, ...l] of [
        ["angetippt", "go", [0, go], [120, "-" + go]],
        ["hoch", "up", [0, go], [80, up], [140, "-" + up], [200, "-" + go]],
        ["links, und die Aktionstaste ist zuerst oben", "left", [0, go], [80, left], [150, "-" + go], [200, "-" + left]],
        ["runter, erst nach langem Halten", "down", [0, go], [900, down], [960, "-" + down], [1000, "-" + go]],
        ["rechts", "right", [0, go], [60, right], [120, "-" + right], [180, "-" + go]],
        // Wer beides zugleich drückt, trifft die Richtung manchmal zuerst. Kam sie deutlich früher, war sie ein Schritt
        ["Richtung einen Wimpernschlag früher", "step down:fix", [0, down], [30, go], [100, "-" + down], [120, "-" + go]],
        ["erst ein Schritt, dann angetippt", "step go", [0, down], [90, go], [150, "-" + down], [190, "-" + go]],
        // Nach einem Befehl steuert eine andere Richtung wieder, auch wenn der Daumen noch liegt, und dabei bleibt es
        ["gleich weiter gesteuert", "up step", [0, go], [60, up], [120, "-" + up], [260, right], [300, "-" + right], [320, "-" + go]],
        ["… und noch ein Schritt", "up step step", [0, go], [60, up], [120, "-" + up], [260, right], [300, "-" + right], [700, down], [740, "-" + down], [800, "-" + go]],
        ["derselbe Befehl noch einmal", "up up up", [0, go], [60, up], [120, "-" + up], [220, up], [280, "-" + up], [400, up], [460, "-" + up], [500, "-" + go]],
        ["ein anderer in Ruhe danach", "up down", [0, go], [60, up], [120, "-" + up], [600, down], [650, "-" + down], [700, "-" + go]],
        ["gehalten und losgelassen", "wheel", [0, go], [400, "-" + go]],
        ...(go == "Numpad0" ? [["danebengegriffen, auf eine Schräge", "", [0, go], [60, "Numpad9"], [120, "-Numpad9"], [180, "-" + go]]] : []),
      ]) {
        await play(l);
        assert.equal((await D.got(p)).map((m) => m.c + (m.fix ? ":fix" : "")).join(" "), want, `Spieler ${p}, ${go}, ${what}`);
        assert.deepEqual(await D.got(3 - p), [], "Der andere merkt nichts davon");
      }
    // Beide im selben Augenblick
    await play([[0, "Space"], [10, "Enter"], [60, "KeyS"], [70, "ArrowUp"], [120, "-KeyS"], [130, "-ArrowUp"], [180, "-Space"], [190, "-Enter"]]);
    assert.deepEqual([(await D.got(1)).map((m) => m.c), (await D.got(2)).map((m) => m.c)], [["down"], ["up"]]);
    await calm(false);
    for (const p of [1, 2]) await D.until(p, "!Seat.hold", 3000);

    // Nun mit den Plätzen: Der Schritt, den eine voreilige Richtung schon ausgelöst hat, geht zurück
    await D.seat(1, "Input.point(6, 8); 0");
    await play([[0, "KeyS"], [30, "Space"], [100, "-KeyS"], [120, "-Space"]]);
    await D.until(1, "Input.far", 3000);
    assert.deepEqual(await at(1), [6, 8]);
    await D.do(1, "+down");
    // Gehalten geht das Rad auf und bleibt offen. Die erste Richtung wählt darin, und wird sie weiter gehalten, läuft der Cursor nicht los
    await D.do(1, "hold");
    assert.ok((await open(1)) && !(await open(2)));
    await sleep(300);
    assert.ok(await open(1), "auch losgelassen");
    await D.got(1);
    await P.page.down("KeyW");
    await D.until(1, "GOT.length > 3", 5000);
    await P.page.up("KeyW");
    assert.deepEqual(await D.seat(1, `[Game.sel.u.c, Game.sel.u.r]`), await at(1), "Die nächste Einheit ist gewählt, und der Cursor steht auf ihr");
    assert.equal(await open(1), false);
    // Danach steuert dieselbe Richtung wieder
    const a = await at(1);
    await D.do(1, "up");
    assert.deepEqual(await at(1), [a[0], a[1] - 1]);
    // Noch ein Tipp schließt es, und sonst geschieht nichts
    const was = await D.seat(1, "JSON.stringify([Game.sel.u.id, Game.l, Game.hov])");
    await D.do(1, "hold", "go");
    assert.deepEqual([await open(1), await D.seat(1, "JSON.stringify([Game.sel.u.id, Game.l, Game.hov])")], [false, was]);
    // Stockt der Rechner, während jemand nur kurz tippt, geht es zu Unrecht auf: Dann gilt der Tipp trotzdem
    await D.back(1);
    const [c, r] = await P.eval(`(({ c, r }) => [c, r])(${unit("R", 1)})`);
    await D.seat(1, `Input.point(${c}, ${r}); 0`);
    await D.got(1);
    await play([[0, "Space"]]);
    await D.until(1, `!document.querySelector(".h-wheel").hidden`, 3000);
    await play([[-1e4, "-Space"]]);
    assert.deepEqual((await D.got(1)).map((m) => [m.c, m.over]), [["wheel", undefined], ["go", true]]);
    assert.deepEqual([await open(1), await D.seat(1, "Game.sel.u.id")], [false, await P.eval(unit("R", 1) + ".id")]);
  });

  scene("Trifft jemand die Richtung einen Wimpernschlag zu früh, gilt trotzdem genau das, was unten steht", SIZE, async (P) => {
    const D = split(P),
      now = () => D.seat(1, "[Game.phase, UI.kit.sure > 0, Game.l.length, Game.S.U.filter((u) => Game.holds(u)).length, Game.hov.c, Game.hov.r]"),
      list = () => D.seat(1, `[UI.kit.open, document.querySelector(".h-cursor")?.dataset.a, Game.sel?.site?.c, Game.sel?.site?.r]`),
      ask = async () => {
        await D.back(1);
        await D.seat(1, "Input.point(8, 5); 0");
        await sleep(TWICE);
        await D.do(1, "+right");
        await D.until(1, "UI.kit.sure > 0", 3000);
        await sleep(TWICE);
      };
    await P.open("gfx=low&view=2d", { confirm: true });
    // Eine zweite Fabrik, damit es in der Bauliste mit ← zur nächsten geht; gegenüber drei Ziele dicht beieinander für die Artillerie
    await field(
      P,
      {},
      `Object.assign(S.G.find((t) => t.c == 4 && t.r == 8), { t: "F", o: 1 });
      for (const [k, p, c, r] of [["T", 1, 8, 3], ["R", 1, 9, 4], ["A", 2, 11, 4]]) Object.assign(S.U.find((u) => u.k == k && u.p == p && u.in == null), { c, r });
      Rules.touch(S)`,
    );
    await D.sit();
    // Die Rückfrage: Der Schritt hat sie schon beendet und den Cursor von der Einheit geschoben. Beides war nicht gemeint
    await ask();
    assert.equal((await D.ways(1)).left, "Not yet");
    await D.early(1, "left");
    assert.deepEqual(await now(), ["plan", false, 0, 0, 8, 5]);
    // Die Bauliste: Steht ein Knopf allein in seiner Zeile, liegt links davon die Karte, und der Schritt hat die Liste schon geschlossen
    await D.seat(1, "Input.point(3, 5); 0");
    await D.do(1, "go");
    const row = `((n, y) => [...n.closest("[data-n]").querySelectorAll("button:not(.h-x)")].filter((b) => Math.abs(b.getBoundingClientRect().top - y(n)) < 4).length)(document.querySelector(".h-cursor"), (n) => n.getBoundingClientRect().top)`;
    for (let i = 0; i < 12 && (await D.seat(1, row)) > 1; i++) await D.do(1, i ? "down" : "up");
    assert.deepEqual([await D.seat(1, row), (await list()).slice(2), (await D.ways(1)).left], [1, [3, 5], "Next yard"]);
    await D.early(1, "left");
    assert.deepEqual(await list(), ["", "build:T", 4, 8]);
    // Heißt ← in einer Tafel nichts, bleibt sie offen, und der Cursor steht noch auf demselben Knopf
    await D.menu(1);
    await D.do(1, "down");
    const was = await list();
    assert.ok(was[0] == "cmd" && was[1], was.join());
    await D.early(1, "left");
    assert.deepEqual(await list(), was);
    // ↑ drückt den Knopf, auf dem er stand, nicht den darüber
    const [a, b] = await D.seat(1, `[...document.querySelectorAll(".h-panel button:not(.h-x)")].map((n) => n.dataset.a).slice(0, 2)`);
    assert.deepEqual([a, b], ["seat:yard:4,8", "seat:yard:3,5"]);
    assert.equal(was[1], b);
    await D.early(1, "up");
    assert.deepEqual(await list(), ["", "build:T", 3, 5]);
    await D.back(1);
    await D.menu(1);
    await D.press(1, "panel:tide");
    const deep = await list();
    assert.equal(deep[0], "tide");
    await D.early(1, "left");
    assert.deepEqual(await list(), deep);
    // Aus zwei geraden Richtungen wird beim Zielen eine schräge, und die beginnt, wo die erste begann
    await D.seat(2, "Input.point(11, 4); 0");
    await D.do(2, "go");
    assert.equal(await D.seat(2, "Game.sel.tg.length"), 3);
    await D.go(2, 8, 5);
    await D.play([[0, "ArrowUp"], [40, "ArrowRight"], [110, "-ArrowUp"], [120, "-ArrowRight"]]);
    assert.deepEqual(await D.seat(2, "[Game.hov.c, Game.hov.r]"), [9, 4]);
    // „Commit anyway“ schließt ab, statt noch einmal zu fragen
    await ask();
    await D.early(1, "right");
    await D.until(1, `Game.phase == "wait"`, 3000);
  });

  scene("Knapp zu früh oder nicht: Dieselben zufälligen Befehle führen mitten in einer Partie zum selben Ergebnis", SIZE, async (P) => {
    const D = split(P),
      N = 320,
      /** Spielt auf einem Platz immer dieselben Eingaben und schreibt nach jeder die Lage auf. early: Jede Richtung kommt erst als Schritt
          an und gehört dann doch zur Aktionstaste. Ausgelassen wird nur, was den Tisch braucht: Pause und Abschließen. */
      play = (early) => `(async () => {
        // Zwischen zwei Eingaben vergeht Zeit, sonst wäre → nur Gehämmer
        window.LATER ??= ((f, o) => ((performance.now = () => f() + o.t), o))(performance.now.bind(performance), { t: 0 });
        const DIR = { up: [0, -1], left: [-1, 0], right: [1, 0], down: [0, 1] },
          knob = () => document.querySelector(".h-cursor")?.dataset.a || "",
          sel = (s) => s && [s.pw ?? s.un ?? s.u?.id, s.c, s.r, s.site?.c, s.site?.r].join(),
          hear = (m) => dispatchEvent(new MessageEvent("message", { source: parent, origin: self.origin, data: { k: "do", ...m } })),
          draw = () => [1, 2].forEach(() => (UI.frame(0), Seat.frame())),
          out = [];
        let z = 11;
        const pick = (l) => l[(z = (z * 48271) % 2147483647) % l.length];
        for (let i = 0; i < ${N}; i++) {
          LATER.t += 1500;
          await new Promise((r) => setTimeout(r));
          draw();
          const c = pick("step step step step go go wheel up up left left left right down".split(" ")), w = pick(Object.keys(DIR)), d = DIR[w], at = knob(),
            open = !document.querySelector(".h-wheel").hidden, where = open ? "Rad" : at ? "Tafel" : Game.sel ? "Auswahl" : "Karte",
            way = open && c == "step" ? w : c; // Im Rad wählt schon der Schritt
          if (at == "seat:pause" ? /go|up/.test(way) : way == "right" && !at && !Game.sel && (UI.kit.sure || !Game.idle().length)) continue;
          if (c == "step") hear({ c, x: d[0], y: d[1], d });
          else if (DIR[c] && ${early}) hear({ c: "step", x: DIR[c][0], y: DIR[c][1], d: DIR[c] }), hear({ c, fix: true });
          else hear({ c });
          draw();
          out.push([where, c, Game.phase, JSON.stringify(Game.l), Game.S.U.filter((u) => Game.holds(u)).map((u) => u.id), Game.hov && [Game.hov.c, Game.hov.r], sel(Game.sel), UI.kit.open, UI.kit.sure > 0, Input.far, !document.querySelector(".h-wheel").hidden, knob()].join(" | "));
        }
        return out;
      })()`,
      both = async (early) => {
        await P.eval(`Menu.close(); (() => {
          const S = Sim.create(Maps.classic(1), { seed: 3, co: ["reyes", "brandt"], fog: 0, wx: 0, fund: [900, 900] });
          for (let i = 0; i < 4; i++) Sim.step(S, Object.fromEntries([1, 2].map((p) => [p, Plan.fix(S, p, AI.plan(S, p, 1, {}))])));
          S.cp = [0, 12, 12];
          Rules.touch(S);
          Game.start({ mode: "hot", S, name: "Probe", link: Split.open() });
        })(); UI.show(true); 0`);
        await D.sit();
        return Promise.all(
          [1, 2].map(async (p) => {
            await D.until(p, `Game.phase == "plan" && !View.cam.busy && !Cinema.active`, 6000);
            await D.seat(p, `((u) => Input.point(u.c, u.r, 1))(Game.S.U.find((u) => u.p == ${p} && u.in == null)); 0`);
            return D.seat(p, play(early));
          }),
        );
      };
    await P.open("gfx=low&view=2d", { confirm: true });
    const [A, B] = [await both(false), await both(true)];
    for (const p of [0, 1]) {
      const i = B[p].findIndex((x, n) => x != A[p][n]);
      assert.deepEqual(B[p].slice(i < 0 ? N : i, i + 1), A[p].slice(i < 0 ? N : i, i + 1), `Platz ${p + 1} nach ${B[p].slice(Math.max(0, i - 3), Math.max(0, i)).join("\n")}`);
      // Und es war von allem etwas dabei
      for (const w of ["Karte", "Auswahl", "Tafel", "Rad"]) assert.ok(A[p].filter((x) => x.startsWith(w) && / \| (up|left|right|down) \| /.test(x)).length > 4, `Platz ${p + 1}: ${w}`);
      assert.ok(new Set(A[p].map((x) => x.split(" | ")[3])).size > 4, `Platz ${p + 1}: Befehle`);
    }
  });

  scene("Fußleiste und Rad sagen dasselbe, und jede Richtung tut, was dort steht", SIZE, async (P) => {
    const D = split(P),
      id = (k, p) => P.eval(unit(k, p) + ".id"),
      sel = (p) => D.seat(p, "Game.sel && Game.sel.u ? Game.sel.u.id : Game.sel && Game.sel.site ? [Game.sel.site.c, Game.sel.site.r] : null"),
      orders = (p) => D.seat(p, "Game.l.map((q) => q.t + (q.u ?? ''))"),
      told = (p) => D.seat(p, `document.querySelector(".h-toast:not([hidden])")?.textContent.trim()`),
      high = {}, // Höhe der Tasten im Rad und in der Fußleiste, für beide Spieler gleich
      /** Setzt den Cursor auf ein Feld, vergleicht Rad und Fußleiste mit dem, was dort stehen soll, und schließt das Rad wieder. */
      says = async (p, h, want, what) => {
        if (h) await D.seat(p, `Input.point(${h}); 0`);
        const foot = await D.ways(p);
        await D.do(p, "hold");
        const wheel = await D.seat(p, `Object.fromEntries([...document.querySelectorAll(".h-wheel .h-way")].map((e) => [e.className.match(/h-to-(\\w+)/)[1], e.querySelector("b").textContent]))`),
          { go, ...rest } = foot;
        assert.equal((await D.ways(p)).go, "Close");
        assert.deepEqual(await D.seat(p, `[...document.querySelectorAll(".h-wheel .h-way")].filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)`), [], what + ": zu lang für das Rad");
        // Jede Taste trägt ihre Aufschrift, und eine mit Pfeil ist so hoch wie eine mit Buchstabe
        const tall = await D.seat(p, `[...document.querySelectorAll(".h-wheel kbd, .h-act kbd")].map((e) => [e.textContent, e.closest(".h-wheel") ? "Rad" : e.closest(".h-col") ? "Mitte" : "Leiste", e.offsetHeight])`);
        assert.ok(tall.length >= 6 && tall.every(([t]) => /^\+?([A-Z]|[↑←↓→]|Space|Enter)$/.test(t)), `${what}: ${tall.map((x) => x[0])}`);
        for (const w of ["Rad", "Mitte", "Leiste"]) {
          const l = [...new Set(tall.filter((x) => x[1] == w).map((x) => x[2])), high[w] ?? tall.find((x) => x[1] == w)[2]];
          assert.ok(Math.max(...l) - Math.min(...l) <= 1, `${what}, ${w}: ${l}`);
          high[w] ??= l[0];
        }
        await D.do(p, "go");
        assert.deepEqual({ up: go, ...rest }, wheel.up === undefined ? { ...wheel, up: go } : { ...wheel, ...(rest.up ? {} : { up: go }) }, what + ": Rad und Fußleiste");
        assert.deepEqual(foot, want, what);
      };
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    const [K1, T1, K2] = [await id("K", 1), await id("T", 1), await id("K", 2)],
      map = { down: "Whole map" };

    // Die ziehende Seite. Nichts gewählt: ↑ nimmt die Einheit unter dem Cursor, sonst die nächste; ← ist, was es dort zu tun gibt
    await says(1, "7, 7", { go: "Select", left: "Stay put", up: "Move", ...map, right: "Ready" }, "auf der eigenen Einheit");
    await says(1, "5, 8", { go: "Actions", left: "Build…", up: "Move", ...map, right: "Ready" }, "auf leerem Feld");
    await says(1, "3, 5", { go: "Build…", left: "Build…", up: "Move", ...map, right: "Ready" }, "auf der eigenen Fabrik");
    await says(1, "9, 5", { go: "Look", left: "Build…", up: "Move", ...map, right: "Ready" }, "auf einem Gegner");
    // Auf leerem Feld öffnet schon der Tipp das Rad, und von dort geht es zum Bauen, die Werft gleich obenan
    await D.seat(1, "Input.point(5, 8); 0");
    await D.do(1, "go", "left");
    await D.until(1, `UI.kit.open == "cmd" && document.querySelector(".h-panel .h-cursor")?.dataset.a == "seat:yard:3,5"`, 3000);
    await D.back(1);
    // Stehen bleiben: Danach heißt dieselbe Richtung „zurücknehmen“, und ↑ geht weiter zur nächsten statt im Kreis
    await D.seat(1, "Input.point(7, 7); 0");
    await D.do(1, "+left");
    assert.deepEqual([await sel(1), await D.seat(1, `Game.holds(Rules.byId(Game.S, ${T1}))`)], [null, true]);
    await says(1, "", { go: "Select", left: "Withdraw", up: "Move", ...map, right: "Ready" }, "auf einer, die stehen bleibt");
    await D.do(1, "+up");
    assert.ok((await sel(1)) && (await sel(1)) != T1, "Die nächste ist eine andere");
    await D.back(1);
    await D.seat(1, "Input.point(7, 7); 0");
    await D.do(1, "+left");
    assert.equal(await D.seat(1, `Game.holds(Rules.byId(Game.S, ${T1}))`), false);
    // Gewählt: Der Tipp und ↑ schicken sie hin, und wohin es nicht geht, bleibt sie gewählt und erfährt, warum
    await D.do(1, "+up");
    assert.equal(await sel(1), T1);
    await says(1, "", { go: "Back", left: "Stay put", up: "Next unit", ...map, right: "Back" }, "gewählt, auf sich selbst");
    await says(1, "6, 7", { go: "Go there", left: "Stay put", up: "Go there", ...map, right: "Back" }, "gewählt, auf einem Feld in Reichweite");
    await says(1, "17, 10", { go: "Out of reach", left: "Stay put", up: "Next unit", ...map, right: "Back" }, "gewählt, zu weit weg");
    await D.do(1, "go");
    assert.deepEqual([await sel(1), await orders(1)], [T1, []]);
    assert.ok((await told(1)).length > 8, "Es steht da, warum");
    await D.seat(1, "Input.point(6, 7); 0");
    await D.do(1, "+up");
    assert.deepEqual([await sel(1), await orders(1)], [null, ["m" + T1]]);
    // Wo ein Befehl endet, ist er auch zurückzunehmen, und zwar nur dieser
    await D.seat(1, "Input.point(8, 5); 0");
    await D.do(1, "+up");
    await D.seat(1, "Input.point(8, 6); 0");
    await D.do(1, "go");
    assert.deepEqual(await orders(1), ["m" + T1, "m" + K1]);
    await says(1, "6, 7", { go: "Actions", left: "Withdraw", up: "Move", ...map, right: "Ready" }, "am Ziel eines Zugs");
    await D.do(1, "+left");
    assert.deepEqual(await orders(1), ["m" + K1]);
    // In der Bauliste und in der Liste aller Befehle
    await D.seat(1, "Input.point(3, 5); 0");
    await D.do(1, "+left");
    await says(1, "", { go: "Build", ...map, right: "Back" }, "in der Bauliste");
    await D.do(1, "left");
    await D.do(1, "+right"); // Links neben der ersten Spalte ging es schon zurück; dann nimmt das hier nichts mehr weg
    assert.deepEqual([await sel(1), await D.seat(1, "Game.phase")], [null, "plan"]);

    // Die angreifende Seite
    await says(2, "9, 5", { go: "Select", left: "Hold fire", up: "Attack", ...map, right: "Ready" }, "auf dem eigenen Schützen");
    await says(2, "8, 5", { go: "Target", left: "Commands…", up: "Attack", ...map, right: "Ready" }, "auf einem Ziel");
    await D.seat(2, "Input.point(9, 5); 0");
    await D.do(2, "+up");
    assert.deepEqual([await sel(2), await D.seat(2, "Game.unitAt(Game.hov.c, Game.hov.r).p")], [K2, 1], "Der Cursor steht schon auf einem Ziel");
    await says(2, "", { go: "Attack", left: "Hold fire", up: "Attack", ...map, right: "Back" }, "beim Zielen");
    await D.do(2, "+up");
    assert.deepEqual([await sel(2), (await orders(2)).length], [null, 1]);
    await says(2, "", { go: "Target", left: "Withdraw", up: "Attack", ...map, right: "Ready" }, "auf einem Gegner, dem ein Angriff gilt");
    await D.do(2, "+left");
    assert.deepEqual(await orders(2), []);
    // Einmal durch alle, die schießen können. Danach sagt ↑, was als Nächstes zu tun ist, und nennt dafür die eigenen Tasten
    for (let i = 0; i < 12 && (await D.seat(2, "Game.idle().length")); i++) {
      await D.seat(2, "Input.point(15, 9); 0");
      await D.do(2, "+up", "+up");
    }
    await D.seat(2, "Input.point(15, 9); 0");
    await D.do(2, "+up");
    assert.equal(await told(2), "Every unit has its orders. Enter + → when you are done.");
    assert.equal(await sel(2), null);
  });

  scene("Mit ↓ zeigt jede Hälfte die ganze Karte, die Auswahl bleibt, und zurück geht es dorthin, wo der Cursor steht", SIZE, async (P) => {
    const D = split(P),
      cam = (p) => D.seat(p, "JSON.stringify(View.cam.state())"),
      still = (p) => D.until(p, "!View.cam.busy", 3000);
    for (const view of ["3d", "2d"]) {
      await P.open("gfx=low&view=" + view);
      await P.eval(`App.play({ mode: "hot", map: "k1", opt: { seed: 5 } }); 0`);
      await D.sit();
      for (const p of [1, 2]) {
        const say = `${view}, Platz ${p}`;
        await D.do(p, "go"); // Der Cursor beginnt auf einer eigenen Einheit
        await still(p);
        const was = await cam(p),
          u = await D.seat(p, "Game.sel.u.id");
        await D.do(p, "+down");
        await still(p);
        const [far, id, over] = await D.seat(p, `[Input.far, Game.sel.u.id, Game.S.G.filter((t) => { const [x, y] = View.project(t.c, t.r) || [-1, -1]; return x < 0 || y < 0 || x > innerWidth || y > innerHeight }).length]`);
        assert.deepEqual([far, id, over], [true, u, 0], say + ": Jedes Feld ist zu sehen");
        assert.equal((await D.ways(p)).down, "Back in");
        // … und nichts liegt darauf, solange der Cursor nicht in einer Tafel steckt
        const bare = `[".h-side", ".h-alerts", ".h-dos", ".h-co", ".h-map"].filter((q) => getComputedStyle(document.querySelector(q)).visibility != "hidden").length`,
          clash = await D.seat(p, `(() => {
            const top = Math.min(...Game.S.G.map((t) => View.project(t.c, t.r)[1])), low = Math.max(...Game.S.G.map((t) => View.project(t.c, t.r)[1])), q = (s) => document.querySelector(s).getBoundingClientRect();
            return [top > q(".h-tide").bottom, low < q(".h-look").top];
          })()`);
        await D.until(p, bare + " == 0", 3000);
        assert.deepEqual(clash, [true, true], say + ": Unter dem Pegel und über der Zeile zum Feld");
        // Ändert sich dabei das Fenster, bleibt es die ganze Karte, und der Weg zurück bleibt derselbe
        for (const [w, h] of [[900, 760], [SIZE.w, SIZE.h]]) {
          await P.page.resize(w, h);
          await D.until(p, `innerHeight == ${h}`, 3000);
          await D.seat(p, "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))).then(() => 0)");
          assert.deepEqual(await D.seat(p, `[Input.far, Game.S.G.filter((t) => { const [x, y] = View.project(t.c, t.r) || [-1, -1]; return x < 0 || y < 0 || x > innerWidth || y > innerHeight }).length]`), [true, 0], `${say}, ${w}×${h}`);
        }
        // Ohne den Cursor zu bewegen, ist danach alles wie vorher
        await D.do(p, "+down");
        await still(p);
        assert.deepEqual([await cam(p), await D.seat(p, "Input.far")], [was, false], say);
        await D.until(p, `document.querySelector(".h-dos").offsetWidth > 0 && getComputedStyle(document.querySelector(".h-dos")).visibility == "visible"`, 3000);
        // In der Übersicht fährt die Karte nicht mit, auch nicht bis an den Rand
        await D.do(p, "+right", "+down");
        await still(p);
        const all = await cam(p),
          to = await D.seat(p, "[Game.S.W - 2, 1]");
        await D.go(p, ...to);
        assert.equal(await cam(p), all, say);
        // … und zurück geht es dort hinunter, wo er jetzt steht, so nah wie vorher
        await D.do(p, "+down");
        await still(p);
        const [x, y, w, h, z] = await D.seat(p, "[...View.project(Game.hov.c, Game.hov.r), innerWidth, innerHeight, View.cam.state()]");
        assert.ok(x > w * 0.1 && x < w * 0.95 && y > h * 0.05 && y < h * 0.9, `${say}: ${x},${y} in ${w}×${h}`);
        const old = JSON.parse(was);
        assert.ok(z.x != old.x || z.z != old.z, say);
        for (const k in old) if (k != "x" && k != "z") assert.ok(Math.abs(z[k] - old[k]) < 1e-6, `${say}: ${k} ${z[k]} statt ${old[k]}`);
      }
      await P.eval("App.leave(); 0");
    }
  });

  scene("Die ganze Karte bleibt ganz, wen man auch wählt, auch über die Runde hinweg, und „Not yet“ lässt den Blick, wo er ist", SIZE, async (P) => {
    const D = split(P),
      look = async (p) => {
        await D.until(p, "!View.cam.busy", 5000);
        await D.seat(p, "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))).then(() => 0)");
        return D.seat(p, "[Input.far, JSON.stringify(View.cam.state()), (({ k, d }) => k ?? d)(View.cam.state())]");
      };
    // Ohne Nebel läuft die Runde auf dem Tisch, mit Nebel in den Hälften
    for (const [view, fog] of [["2d", 0], ["3d", 1]]) {
      await P.open("gfx=low&view=" + view);
      await P.eval(`App.play({ mode: "hot", map: "k1", opt: { seed: 5, fog: ${fog} } }); 0`);
      await D.sit();
      const near = {};
      for (const p of [1, 2]) {
        const say = `${view}, Platz ${p}`;
        near[p] = (await look(p))[2];
        for (const all of fog ? [true] : [false, true]) {
          if (all) await D.do(p, "+down");
          const at = await look(p);
          assert.equal(at[0], all, say);
          await D.ready(p);
          await sleep(TWICE);
          assert.equal((await D.ways(p)).right, "Not yet", say);
          await D.do(p, "+right");
          await D.until(p, `Game.phase == "plan"`, 4000);
          assert.deepEqual(await look(p), at, say + ": Doch noch nicht fertig");
        }
      }
      // Beide schließen die Runde in der Übersicht ab. Danach führt die Kamera durch die Runde, und dann ist es wieder die ganze Karte
      assert.equal(await D.round(), true);
      for (const p of [1, 2]) {
        const say = `${view}, Platz ${p}, nach der Runde`,
          at = await look(p),
          same = async (s) => assert.deepEqual(await look(p), at, `${say}: ${s}`);
        assert.deepEqual([at[0], (await D.ways(p)).down], [true, "Back in"], say);
        // Sonst rückte sie beiseite, damit kein Zielfeld unter der Tafel der Einheit liegt
        for (let n = await D.seat(p, "Game.idle().length"); n > 0; n--) await D.do(p, "+up"), await same("Einheit gewählt");
        await D.back(p);
        await D.menu(p);
        await D.press(p, "seat:hq");
        await same("zum Hauptquartier");
        assert.equal(await D.seat(p, `(({ t, o }) => t + o)(Rules.tile(Game.S, Game.hov.c, Game.hov.r))`), "H" + p, say);
        if ((await D.seat(p, "Game.role()")) == "M") {
          await D.move(p);
          await D.menu(p);
          await D.press(p, "panel:orders");
          await D.press(p, await D.seat(p, `document.querySelector('.h-panel [data-a^="jump:"]').dataset.a`));
          await same("zu einem Befehl");
          await D.back(p);
        }
        // Zurück geht es so nah heran wie vor der Runde
        await D.do(p, "+down");
        const [far, , z] = await look(p);
        assert.ok(!far && Math.abs(z / near[p] - 1) < 1e-6, `${say}: ${z} statt ${near[p]}`);
      }
      if (view == "3d") {
        // Wechselt mitten in der Runde die Darstellung, passt der gemerkte Blick nicht mehr zu ihr. Hinein und hinaus geht es trotzdem
        await D.do(1, "+down");
        for (const p of [1, 2]) await D.ready(p);
        for (const p of [1, 2]) await D.until(p, `Game.phase == "play" && (Game.pause = true)`, 5000);
        await D.seat(1, `Seat.flat("Flat from here on"); 0`);
        for (const p of [1, 2]) await D.until(p, `View.kind == "2d"`, 15000);
        for (const p of [1, 2]) await D.seat(p, "Game.pause = false; 0");
        assert.equal(await D.skim(), true);
        const l = [await look(1)];
        for (let i = 0; i < 2; i++) await D.do(1, "+down"), l.push(await look(1));
        assert.deepEqual([l.map((x) => x[0]), l[2][1]], [[false, true, false], l[0][1]], "Nach dem Wechsel der Darstellung");
        assert.ok(l[0][2] > l[1][2] * 1.5, "Nah ist nah: " + l.map((x) => x[2]));
      }
      await P.eval("App.leave(); 0");
    }
  });

  scene("Wer zu Rundenbeginn sofort loslegt, behält seinen Cursor; wer wartet, findet ihn dort, wo es etwas zu tun gibt", SIZE, async (P) => {
    const D = split(P),
      hov = (p) => D.seat(p, "[Game.hov.c, Game.hov.r]"),
      // Abstand des Cursors von der Mitte des Bilds, 1 = am Rand
      off = (p) => D.seat(p, "((q) => (q ? Math.hypot((q[0] / innerWidth - 0.5) * 2, (q[1] / innerHeight - 0.46) * 2) : 99))(View.project(Game.hov.c, Game.hov.r))");
    await P.open("gfx=low&view=2d");
    await P.eval(`App.play({ mode: "hot", map: "k1", opt: { seed: 5 } }); 0`);
    await D.sit();
    D.rush = true;
    for (const fast of [1, 2]) {
      const slow = 3 - fast;
      // Zu Beginn der nächsten Runde kommt die Kamera lange nicht zur Ruhe
      for (const p of [1, 2])
        await D.seat(p, `(() => {
          const old = Object.getOwnPropertyDescriptor(View.cam, "busy");
          window.BUSY = false;
          window.FREE = () => Object.defineProperty(View.cam, "busy", old);
          Object.defineProperty(View.cam, "busy", { configurable: true, get: () => window.BUSY || old.get.call(View.cam) });
          const go = (k) => k == "plan" && (window.BUSY = true);
          Game.on("phase", go);
        })()`);
      await D.round();
      assert.deepEqual([await D.seat(1, "BUSY"), await D.seat(2, "BUSY")], [true, true]);
      // Steht der Cursor zwar am Rand, aber zu sehen, geht es von dort aus weiter; ist er nicht zu sehen, zeigt ihn der erste Druck nur,
      // und noch ist nichts befohlen
      const far = fast == 2,
        old = await hov(fast),
        look = (c, r) => D.seat(fast, `View.cam.to(${c}, ${r}, { ms: 1 }); 0`).then(() => sleep(120)),
        shown = () => D.seat(fast, "((q) => !!q && q[0] > 0 && q[1] > 0 && q[0] < innerWidth && q[1] < innerHeight)(View.project(Game.hov.c, Game.hov.r))");
      for (const [dc, dr] of far ? [[25, 15], [-25, -15], [25, -15], [-25, 15]] : [[4, 0], [-4, 0], [5, 3], [-5, 3], [5, -3], [-5, -3], [6, 0], [-6, 0], [3, 4], [3, -4], [-3, 4], [-3, -4]]) {
        await look(...(await D.seat(fast, `[Math.max(0, Math.min(Game.S.W - 1, ${old[0] + dc})), Math.max(0, Math.min(Game.S.H - 1, ${old[1] + dr}))]`)));
        if (far ? !(await shown()) : (await shown()) && (await off(fast)) > 0.7) break;
      }
      assert.deepEqual([await shown(), (await off(fast)) > 0.7, await hov(fast)], [!far, true, old], "am Rand oder gar nicht zu sehen");
      if (far) {
        await D.do(fast, "+left");
        const at = await hov(fast);
        assert.notDeepEqual(at, old);
        assert.deepEqual(await D.seat(fast, "[Game.l.length, Game.S.U.filter((u) => Game.holds(u)).length, !!Game.sel, UI.kit.open || '']"), [0, 0, false, ""]);
        await D.do(fast, "left");
        assert.deepEqual(await hov(fast), [at[0] - 1, at[1]]);
      } else {
        await D.do(fast, "left");
        assert.deepEqual(await hov(fast), [old[0] - 1, old[1]]);
      }
      await D.do(fast, "+up", "left", "left");
      const was = await hov(fast),
        u = await D.seat(fast, "Game.sel && Game.sel.u && Game.sel.u.id");
      assert.ok(u, "eine Einheit ist gewählt");
      // Jetzt ruht sie, und bei beiden steht der Cursor weit draußen
      for (const p of [1, 2]) {
        for (const [c, r] of [[0, 0], [99, 99]]) if ((await off(p)) < 0.7) await D.seat(p, `View.cam.to(Math.min(${c}, Game.S.W - 1), Math.min(${r}, Game.S.H - 1), { ms: 1 }); 0`), await sleep(150);
        assert.ok((await off(p)) > 0.7, `Platz ${p}: ${await off(p)}`);
        await D.seat(p, "BUSY = false; FREE(); 0");
      }
      await sleep(400);
      assert.deepEqual([await hov(fast), await D.seat(fast, "Game.sel && Game.sel.u && Game.sel.u.id")], [was, u], `Platz ${fast} steuert schon`);
      await D.until(slow, "!View.cam.busy", 3000);
      assert.ok((await off(slow)) < 0.9 && (await D.seat(slow, "Game.idle().some((u) => u.c == Game.hov.c && u.r == Game.hov.r)")), `Platz ${slow} wartet noch`);
    }
  });

  scene("Was der Stab rät, lässt sich mit den fünf Tasten genauso befehlen, von beiden zugleich", SIZE, async (P) => {
    const D = split(P),
      // Beide geben ihre Befehle zur selben Zeit ein
      both = async (l, say) => {
        const r = await Promise.all([1, 2].map((p) => D.give(p, l[p - 1])));
        for (const p of [1, 2]) assert.deepEqual([r[p - 1].fehlt, r[p - 1].extra], [[], []], `${say}, Platz ${p}`);
        return r[0].n + r[1].n;
      };
    await P.open("gfx=low&view=2d");
    // Ein Kommandeursbefehl, übersetzen und aussteigen, zwei tauschen die Plätze, gebaut wird auch; drüben ein Luftschlag ins Leere, und alle schießen
    await field(P, { co: ["okoro", "reyes"], cp: [12, 12] });
    await D.sit();
    const { C, K, T, t, m, ship, one: rest } = await D.seat(1, `(() => {
        const { S } = Game,
          id = (k, on) => S.U.find((u) => u.k == k && u.p == 1 && (u.in != null) == !!on).id,
          [C, K, T] = ["C", "K", "T"].map((k) => id(k)),
          way = (u, c, r, l = []) => Plan.moves(S, 1, l, Rules.byId(S, u)).go.get(r * S.W + c),
          // K und T tauschen: Dem einen ist das Feld frei, sobald der andere einen Befehl hat
          k = { t: "m", u: K, path: way(K, 7, 7, [{ t: "m", u: T, path: way(T, 6, 7) }]) };
        return { C, K, T, t: id("T", 1), m: id("L", 1), ship: way(C, 8, 1), one: [k, { t: "m", u: T, path: way(T, 8, 5, [k]) }] };
      })()`),
      one = [{ t: "p", i: 1 }, { t: "m", u: C, path: ship }, { t: "u", u: C, id: t, c: 8, r: 2 }, { t: "u", u: C, id: m, c: 9, r: 2 }, ...rest, { t: "b", k: "T", c: 3, r: 5 }],
      two = [{ t: "p", i: 2, c: 3, r: 9 }, ...(await D.advice(2)).filter((q) => q.t == "a")];
    assert.equal(await D.seat(1, `Plan.fix(Game.S, 1, ${JSON.stringify(one)}).length`), one.length, "ein gültiger Plan: " + JSON.stringify(one));
    assert.ok(two.length >= 3, JSON.stringify(two));
    await both([one, two], "Kleines Feld");
    await D.ready(1);
    await D.ready(2);
    await D.skim();
    await D.same("Kleines Feld");
    const at = (id) => P.eval(`(({ c, r, in: v }) => [c, r, v ?? null])(Rules.byId(Game.S, ${id}))`);
    assert.deepEqual([await at(t), await at(m)], [[8, 2, null], [9, 2, null]], "beide sind an Land");
    // Im Gefecht kann einer gefallen sein; wer noch steht, hat getauscht
    for (const [id, to] of [[K, [7, 7, null]], [T, [8, 5, null]]]) if (await P.eval(`!!Rules.byId(Game.S, ${id})`)) assert.deepEqual(await at(id), to);
    await P.eval("App.leave(); 0");
    // Und eine ganze Partie, wie sie kommt
    await P.eval(`App.play({ mode: "hot", map: "tea", opt: { seed: 11 } }); 0`);
    await D.sit();
    let n = 0;
    for (let i = 1; i <= 3; i++) {
      n += await both([await D.advice(1), await D.advice(2)], "Runde " + i);
      await D.ready(1);
      await D.ready(2);
      await D.skim();
      await D.same("Runde " + i);
    }
    assert.ok(n >= 20, n + " Befehle");
  });

  scene("„Repair“ steht nur da, wo es etwas bringt, und nennt genau, was es bringt", SIZE, async (P) => {
    const D = split(P),
      hint = async (p) => {
        await D.do(p, "hold");
        const t = await D.seat(p, `document.querySelector(".h-to-left").innerText.replace(/\\s*\\n\\s*/g, " | ")`);
        await D.do(p, "go");
        return t;
      },
      hp = (id) => P.eval(`Rules.byId(Game.S, ${id}).hp`);
    await P.open("gfx=low&view=2d");
    // Seite 1: ein Panzer auf dem Hauptquartier, einer in der Fabrik, einer im Gelände, alle angeschlagen. Seite 2: ein Schütze ebenso
    await field(P, {}, `
      const put = (k, p, c, r, hp) => Object.assign(S.U.find((u) => u.k == k && u.p == p), { c, r, hp });
      put("T", 1, 1, 5, 4); put("R", 1, 3, 5, 5); put("K", 1, 8, 5, 6); put("K", 2, 9, 5, 7)`);
    await D.sit();
    const of = (k, p) => P.eval(`(({ id, c, r }) => ({ id, c, r }))(${unit(k, p)})`),
      T = await of("T", 1),
      R = await of("R", 1),
      K = await of("K", 1);
    for (const [u, n] of [[T, 2], [R, 1], [K, 0]]) {
      await D.seat(1, `Input.point(${u.c}, ${u.r}); 0`);
      const t = await hint(1);
      n ? assert.match(t, new RegExp(`Repair \\| \\+${n} HP, stays put$`)) : assert.match(t, /Stay put \\| and dig in$/);
      u.n = n;
      u.hp = await hp(u.id);
      await D.do(1, "+left");
      assert.ok(await D.seat(1, `Game.holds(Rules.byId(Game.S, ${u.id}))`));
    }
    await D.ready(1);
    await D.ready(2);
    await D.skim();
    for (const u of [T, R, K]) assert.equal(await hp(u.id), u.hp + u.n, `Einheit ${u.id} auf ${u.c},${u.r}`);
    await D.same();
  });

  scene("Eine Seite zieht und baut, die andere schießt, nur mit Tasten; danach sind sich alle drei einig und die Rollen getauscht", SIZE, async (P) => {
    const D = split(P);
    await P.open("gfx=low");
    await field(P);
    await D.sit();
    /** Der Angreifer p nimmt die nächste Einheit, der Cursor springt auf das beste Ziel, und dieselben Tasten noch einmal greifen an. */
    const strike = async (p) => {
      await D.do(p, "+up");
      const a = await D.seat(p, `(() => { const e = Game.unitAt(Game.hov.c, Game.hov.r); return { u: Game.sel.u.id, e: e.id, p: e.p, hp: e.hp } })()`);
      assert.equal(a.p, 3 - p, "Der Cursor steht auf einem Gegner");
      assert.deepEqual(await D.ways(p), { go: "Attack", left: "Hold fire", up: "Attack", down: "Whole map", right: "Back" });
      await D.do(p, "+up");
      assert.deepEqual(await D.seat(p, "Game.l.at(-1)"), { t: "a", u: a.u, e: a.e });
      return a;
    };
    /** Spieler p schickt die Einheit u auf das Feld (c, r). */
    const send = async (p, u, c, r) => {
      const x = await P.eval(`(({ id, c, r }) => ({ id, c, r }))(${u})`);
      await D.go(p, x.c, x.r);
      await D.do(p, "go");
      assert.equal(await D.seat(p, "Game.sel.u.id"), x.id);
      await D.go(p, c, r);
      await D.do(p, "go");
      const o = await D.seat(p, "Game.l.at(-1)");
      assert.deepEqual([o.t, o.u, o.path.at(-1)], ["m", x.id, [c, r]]);
      return x.id;
    };
    const all = async (s) => [await P.eval(s), await D.seat(1, s), await D.seat(2, s)],
      hp = (id) => `(Rules.byId(Game.S, ${id}) || { hp: 0 }).hp`;

    const a = await strike(2),
      t = await send(1, unit("T", 1), 6, 8);
    // In der Fabrik springt der Cursor in die Bauliste, und ein Tipp nimmt das erste, was das Geld hergibt
    await D.go(1, 3, 5);
    await D.do(1, "go");
    await D.until(1, `document.querySelector(".h-dos .h-cursor")?.dataset.a.startsWith("build:")`, 3000);
    await D.do(1, "go");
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
      now = async () => [...(await P.eval("[Game.phase, Game.S.rd, ...Split.table.st.slice(1)]")), await D.seat(1, "Game.phase"), await D.seat(2, "Game.phase")];
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    await D.do(1, "+up", "right", "go");
    const l = await D.seat(1, "JSON.stringify(Game.l)");
    assert.match(l, /"t":"m"/);
    // Fertig: Die andere Seite erfährt es und plant in Ruhe weiter, die Runde beginnt nicht
    await D.ready(1);
    assert.deepEqual(await now(), ["split", 1, "ready", "plan", "wait", "plan"]);
    const mate = `!!document.querySelector(".h-mate")?.offsetWidth`;
    await D.until(2, mate, 3000);
    await D.do(2, "+up", "go");
    // Doch noch nicht: Alles ist wieder da, auch das Zurücknehmen, und die andere Seite sieht auch das
    await sleep(TWICE);
    assert.equal((await D.ways(1)).right, "Not yet");
    await D.do(1, "+right");
    await D.until(1, `Game.phase == "plan"`, 3000);
    assert.deepEqual(await now(), ["split", 1, "plan", "plan", "plan", "plan"]);
    await D.until(2, "!" + mate, 3000);
    assert.equal(await D.seat(1, "JSON.stringify(Game.l)"), l);
    // Der Cursor steht noch dort, wo der Zug endet: Da ist er auch gleich zurückgenommen
    assert.equal((await D.ways(1)).left, "Withdraw");
    await D.do(1, "+left");
    assert.deepEqual(await D.seat(1, "Game.l"), []);
    await D.do(1, "+up", "right", "go");
    assert.equal(await D.seat(1, "Game.l.length"), 1);
    // Der eine will zurück, während der andere fertig wird: Entweder es läuft die Runde oder beide stehen, wo sie es wollten
    for (const [x, y] of [[1, 2], [2, 1], [1, 2]]) {
      const rd = await P.eval("Game.S.rd"),
        done = `Game.phase == "over" || Game.S.rd > ${rd}`;
      await D.ready(1);
      await sleep(TWICE);
      await Promise.all([D.do(x, "+right"), D.do(y, "+right")]);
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

  scene("Auch in kleinen Fenstern hat in Fußzeile und Rad alles Platz, wenn der andere schon fertig ist", SIZE, async (P) => {
    const D = split(P),
      /** Was in der Fußzeile steht, und welche Aufschrift ihren rechten Nachbarn berührt: Befehle, Haken des anderen, der Kasten für →. */
      foot = (p) =>
        D.seat(p, `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))).then(() => {
          const l = [...document.querySelectorAll(".h-act .h-legend > *, .h-act > .h-mate, .h-act > .h-ready")].filter((e) => e.offsetWidth).map((e) => [e.textContent.trim(), e.getBoundingClientRect()]);
          return [l.map((x) => x[0]).join(" | "), l.filter(([, b], i) => b.right > (l[i + 1] ? l[i + 1][1].left - 4 : innerWidth + 0.5)).map((x) => x[0])];
        })`),
      /** Ragt im offenen Rad etwas aus seinem Feld, aus der Hälfte oder in die Fußleiste, oder liegen zwei Felder übereinander? */
      wheel = (p) =>
        D.seat(p, `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))).then(() => {
          const q = (e) => e.getBoundingClientRect(), l = [...document.querySelectorAll(".h-wheel .h-way")], end = q(document.querySelector(".h-act")).top,
            hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
          l.forEach((e) => e.getAnimations().forEach((a) => a.finish()));
          return [l.length, ...l.filter((e, i) => q(e).left < 0 || q(e).right > innerWidth || q(e).top < 0 || q(e).bottom > end || e.scrollWidth > e.clientWidth || l.some((f, k) => k > i && hit(q(e), q(f)))).map((e) => e.textContent)];
        })`);
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    // Nichts gewählt, mit der Rückfrage und mit einer Einheit, die schon einen Befehl hat. In Runde 1 zieht Seite 1, in Runde 2 greift sie an
    for (const rd of [1, 2]) {
      for (const p of [1, 2]) {
        await D.ready(3 - p);
        await D.until(p, `!!document.querySelector(".h-mate")`, 3000);
        for (const [f, like] of [
          ["0", /(Move|Attack).*Whole map.*is ready.*Ready/],
          ["UI.kit.sure = Math.max(1, Game.idle().length)", /Show me.*Not yet.*Whole map.*is ready.*Commit anyway/],
          [`UI.kit.sure = 0; Game.advise(); (({ c, r }) => (Input.point(c, r), Input.act(c, r)))(Rules.byId(Game.S, Game.l.find((q) => q.t == (Game.role() == "A" ? "a" : "m")).u))`, /(Withdraw|Unload…).*Whole map.*is ready.*Back/],
        ]) {
          await D.seat(p, f + "; 0");
          for (const [w, h] of [[1024, 768], [1280, 720], [SIZE.w, SIZE.h]]) {
            await P.page.resize(w, h);
            await D.until(p, `Math.abs(innerWidth - ${w / 2}) < 4`, 3000);
            const [all, over] = await foot(p);
            assert.match(all, like);
            assert.deepEqual(over, [], `Platz ${p}, Runde ${rd}, ${w}×${h}: ${all}`);
            await D.do(p, "hold");
            assert.deepEqual([await wheel(p), (await foot(p))[1]], [[4], []], `Das Rad auf Platz ${p}, Runde ${rd}, ${w}×${h}`);
            await D.do(p, "go");
          }
        }
        await sleep(TWICE);
        await D.do(3 - p, "+right"); // doch noch nicht
        await D.until(3 - p, `Game.phase == "plan"`, 3000);
      }
      if (rd == 1) await D.round();
    }
  });

  scene("Eine Meldung liegt in der Hälfte frei, kurz oder lang, auch neben einer Karte und dem Befehlsmenü", { w: 1280, h: 720 }, async (P) => {
    const D = split(P),
      /** Befehle des Kommandeurs, bei denen der Name an die Kosten stößt oder aus dem Knopf ragt. */
      tight = (p) =>
        D.seat(p, `[...document.querySelectorAll(".h-pows .h-power")].filter((b) => {
          const q = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); },
            n = q(b.querySelector(".num")), t = q(b.querySelector(".h-cost + *")), o = b.getBoundingClientRect();
          return t.left - n.right < 4 || t.right > o.right - 2 || t.top < o.top || t.bottom > o.bottom;
        }).map((b) => b.textContent)`),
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
            assert.deepEqual(await tight(p), [], `${w}×${h}, Platz ${p}`);
            // Nichts gewählt, dann Karten, die weit hinunterreichen: Seite 1 sieht ihr beladenes Schiff und die Bauliste, Seite 2 baut in
            // dieser Runde nicht und sieht einen Gegner, auf den sie schießen kann. Zuletzt das Befehlsmenü
            const show = (c, r) => () => D.seat(p, `Game.cancel(); Input.point(${c}, ${r}); Input.act(${c}, ${r}); 0`);
            for (const [what, f, see] of [
              ["frei", () => 0, `document.querySelector(".h-look").offsetWidth && !document.querySelector(".h-dos").offsetWidth`],
              ["Karte", p == 1 ? show(5, 1) : show(8, 5), `document.querySelector('.h-dos:not([data-k="site"])')?.offsetWidth`],
              ["Bauliste", p == 1 && show(3, 5), `document.querySelector('.h-dos[data-k="site"]')?.offsetWidth`],
              ["Befehlsmenü", () => D.menu(p), `UI.kit.open == "cmd" && document.querySelector(".h-panel").offsetWidth`],
            ]) {
              if (!f) continue;
              await f();
              await D.until(p, see, 3000);
              for (const t of ["Hello.", long]) assert.deepEqual(await over(p, t), [], `${w}×${h}, Platz ${p}, ${o.co ? "mit" : "ohne"} Kommandeur, ${what}: ${t}`);
            }
            await D.back(p);
          }),
        );
      }
      await P.eval("App.leave(); 0");
    }
  });

  scene("Sind noch Einheiten ohne Befehl, fragt der eigene Platz nach, und jede Antwort tut, was sie sagt", SIZE, async (P) => {
    const D = split(P),
      ask = async (p = 1) => {
        await D.back(p);
        await sleep(TWICE);
        await D.do(p, "+right");
        await D.until(p, "UI.kit.sure > 0", 3000);
        assert.equal(await D.seat(3 - p, "UI.kit.sure"), 0, "Die andere Seite merkt davon nichts");
      },
      gold = (p) => D.seat(p, `document.querySelector(".h-act .h-ready b").textContent`);
    await P.open("gfx=low&view=2d", { confirm: true });
    await field(P);
    await D.sit();
    // Der Kasten sagt nur, was geschieht, je nach Rolle. Was man tun kann, steht unten an den Tasten, und „Ready“ heißt so lange anders
    for (const [p, t] of [[2, /^\d units have no orders\. They hold their fire\.$/], [1, /^\d units have no orders\. They stay put\. Land units dig in\.$/]]) {
      assert.equal(await gold(p), "Ready");
      await ask(p);
      const [box, keys] = await D.seat(p, `[document.querySelector(".h-sure").textContent.trim(), document.querySelectorAll(".h-sure :is(button, kbd)").length]`);
      assert.match(box, t);
      assert.deepEqual([keys, await D.ways(p)], [0, { go: "Show me", left: "Not yet", down: "Whole map", right: "Commit anyway" }]);
      await D.do(p, "+left"); // doch noch nicht
      assert.deepEqual([await D.seat(p, "[UI.kit.sure, Game.phase]"), await gold(p)], [[0, "plan"], "Ready"]);
    }
    // Abschließen kann nur dieselbe Richtung noch einmal: Alles andere beendet die Frage, und das Planen geht weiter
    for (const c of ["go", "+up", "+left", "up"]) {
      await ask();
      await D.do(1, c);
      assert.deepEqual(await D.seat(1, "[UI.kit.sure, Game.phase]"), [0, "plan"], c);
    }
    // Nur wer sich die ganze Karte ansieht, wird danach noch immer gefragt
    await ask();
    await D.do(1, "+down");
    assert.deepEqual(await D.seat(1, "[UI.kit.sure > 0, Game.phase, Input.far]"), [true, "plan", true]);
    await D.do(1, "+down", "go"); // … und jetzt: zeig mir eine
    assert.ok(await D.seat(1, "!Input.far && Game.idle().some((u) => u.id === Game.sel.u.id)"));
    // Dann ist die Frage erledigt: Der nächste Tipp gibt dieser Einheit ihren Befehl und schließt nicht die Runde ab
    await D.do(1, "left", "go");
    assert.deepEqual(await D.seat(1, "[Game.phase, UI.kit.sure, Game.l.length]"), ["plan", 0, 1]);
    // Wer auf der Taste hämmert, hat die Frage womöglich gar nicht gelesen. Alle vier in einem Zug: Auf einem ausgelasteten Rechner
    // kämen sie sonst so langsam an, dass sie zu Recht als Absicht gälten
    const right = (t) => [[t, "Space"], [t + 30, "KeyD"], [t + 80, "-KeyD"], [t + 100, "-Space"]],
      asked = async (s) => {
        await D.until(1, "UI.kit.sure > 0", 3000);
        await sleep(200);
        assert.deepEqual(await D.seat(1, "[UI.kit.sure > 0, Game.phase]"), [true, "plan"], s);
      };
    await D.back(1);
    await sleep(TWICE);
    await D.play([0, 150, 300, 450].flatMap(right));
    await asked("gehämmert");
    // Stockt der Rechner mittendrin, kommt der nächste Druck erst viel später an. Gehämmert war er trotzdem
    await D.back(1);
    await sleep(TWICE);
    const t0 = await P.eval("performance.now()");
    await D.play(right(0), t0);
    await sleep(700);
    await D.play(right(150), t0);
    await asked("gehämmert, während der Rechner stockt");
    await sleep(TWICE);
    await D.do(1, "+right"); // trotzdem
    await D.until(1, `Game.phase == "wait"`, 3000);
    assert.equal(await P.eval("Split.table.st[1]"), "ready");
  });

  scene("Im Nebel sieht jeder die Runde in seiner Hälfte, und wer schneller ist, wartet", SIZE, async (P) => {
    const D = split(P),
      foot = (p) => D.seat(p, `document.querySelector(".h-act").textContent`);
    await P.open("gfx=low");
    await field(P, { fog: 1 });
    await D.sit();
    await D.do(2, "+up", "go");
    await D.do(1, "+up", "right", "go");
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
    await D.menu(1);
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
    for (const k of ["KeyD", "ArrowRight", "Numpad0"]) await P.page.key(k);
    await sleep(500);
    for (const p of [1, 2]) assert.deepEqual(await D.seat(p, "[Game.phase, CLOCK]"), ["play", 0], "Platz " + p);
    await P.page.key("Escape");
    for (const p of [1, 2]) await D.until(p, "CLOCK == 1", 3000);
    // Den Beginn der Angriffe hören beide zugleich, also nur einmal, und dazu das Gefechtsstück
    await P.until(`STING.includes("attack") && CUE.at(-1) == "battle"`, 5000);
    assert.deepEqual(await P.eval("STING.filter((n, i) => STING.indexOf(n) != i)"), [], "Kein Akzent doppelt");
    assert.match(await foot(1), /Skip the round/);
    // Spieler 1 spult vor und hat dann nichts zu befehlen, bis Spieler 2 genug gesehen hat. Worauf er wartet, steht unten
    await D.do(1, "+right");
    await P.until(`Split.table.st[1] == ""`, 5000);
    await D.do(1, "+up", "go", "+left", "+down", "+right");
    assert.deepEqual(await P.eval("[...Split.table.st.slice(1)]"), ["", "watch"]);
    assert.deepEqual(await D.seat(1, "[Game.phase == 'plan', Game.S.rd]"), [false, 2]);
    assert.match(await foot(1), new RegExp((await P.eval("FACTION[2].s")) + ".*watching"));
    assert.doesNotMatch(await foot(1), /Skip|Next/);
    assert.equal(await D.seat(2, "Game.phase"), "play");
    assert.match(await foot(2), /Skip the round/);
    await D.do(2, "+right");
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
    await D.do(2, "+up", "go");
    await D.ready(1);
    await D.ready(2);
    await P.until(`Split.state == "whole" && Game.phase == "play"`, 8000);
    for (const p of [1, 2]) await D.until(p, "Seat.rest", 3000); // Beide Hälften ruhen
    // Escape hält sie an. Im Menü spult keine Taste vor
    await K.key("Escape");
    await P.until(`Menu.page == "pause"`, 3000);
    await P.eval(WATCH);
    for (const k of ["KeyD", "ArrowRight", "KeyH", "Numpad5"]) await K.key(k);
    await sleep(700);
    assert.deepEqual(await P.eval("[Game.phase, Menu.page, CLOCK]"), ["play", "pause", 0]);
    await K.key("Escape");
    await P.until("!Menu.page && CLOCK == 1", 3000);
    await D.hear();
    await D.do(2, "+right"); // Vorspulen darf jeder der beiden
    // Wer dabei weiterhämmert, befiehlt in der neuen Runde noch nichts und schließt sie schon gar nicht ab …
    let gap = 0;
    for (let end = 0, t = Date.now(); !end || Date.now() < end; ) {
      const t0 = Date.now();
      await D.do(2, "+right");
      await D.do(2, "go");
      gap = Math.max(gap, Date.now() - t);
      t = t0;
      if (!end && (await P.eval(`Split.state == "halves" && Split.table.st[2] == "plan"`))) end = Date.now() + 1100;
    }
    // Stockt der Rechner so lange, wie eine Taste ruhen muss, zählt sie zu Recht
    if (gap < 440) assert.deepEqual((await D.got(2)).map((m) => m.c), [], "Beim Hämmern kommt nichts an");
    else if ((await P.eval("Split.table.st[2]")) == "ready") await sleep(TWICE), await D.do(2, "+right");
    // … bis die Taste einmal geruht hat
    await sleep(480);
    await D.do(2, "+up");
    await D.until(2, "Game.phase == 'plan' && Game.sel && Game.sel.u", 1000);
    await D.back(2);
    await D.plan(2);
    for (const p of [1, 2]) assert.equal(await D.seat(p, "Seat.rest"), false);
    assert.ok((await P.eval("SEEN.splice(0)")).some((s) => s.startsWith("whole,play")));
    await D.same("nach der großen Runde");

    // Dieselbe Runde in den Hälften
    await P.eval(`Save.set("rounds", "halves"); 0`);
    await D.do(1, "+up", "go");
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

    // Stockt der Rechner beim Wechsel, kommt ein Druck von davor erst an, wenn alles längst ruht. Er galt trotzdem dem Bild davor
    await sleep(700);
    await D.got(2);
    await D.play([[-5000, "Enter"], [-4950, "-Enter"]]);
    assert.deepEqual((await D.got(2)).map((m) => m.c), []);
    // Stempelt ein Browser die Tasten nach einer anderen Uhr, zählt, wann sie ankommen
    await D.play([[0, "Enter"], [50, "-Enter"]], -1e9);
    assert.deepEqual((await D.got(2)).map((m) => m.c), ["go"]);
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
    await D.do(1, "+up", "right", "go", "+up", "left", "go");
    await D.go(1, 3, 5);
    await D.do(1, "go", "go");
    await D.do(2, "+up", "go");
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
    for (const k of ["KeyA", "ArrowUp", "KeyH", "Numpad8", "Numpad5", "Numpad0"]) await K.key(k);
    await sleep(300);
    assert.deepEqual(await orders(), held);
    assert.deepEqual(JSON.parse(held[0])[0], JSON.parse(was[0])[0]);
    await K.up("KeyD");
    // Wer hat welche Tasten? Dort stehen beide Spalten, und von dort geht es zurück ins Spiel
    await P.click("[data-k=two]");
    await P.until(`Menu.page == "manual"`, 3000);
    const [caps, table] = await P.eval(`[[Split.caps(1), Split.caps(2)], [...document.querySelectorAll("#menu .m-hands tbody tr")].map((r) => [...r.querySelectorAll("td")].map((d) => [...d.querySelectorAll("kbd")].map((k) => k.textContent).join(" ")))]`);
    assert.deepEqual(table, [["up", "left", "down", "right"], ["go"], ["go", "up"], ["go", "left"], ["go", "right"], ["go", "down"]].map((l) => caps.map((k) => l.map((c) => k[c]).join(" "))));
    for (let i = 0; i < 4 && (await P.menu()); i++) await K.key("Escape"), await sleep(250);
    assert.equal(await P.menu(), "");
    for (const p of [1, 2]) await D.until(p, "!Seat.hold", 3000);
    await D.menu(2);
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
    await P.eval(`window.at_ = 0; Menu.open = ((f) => (k, ...a) => (k == "result" && (at_ = Date.now()), f(k, ...a)))(Menu.open); 0`);
    assert.equal(await D.round(), false, "Runde 2 ist die letzte");
    await P.until(`Cinema.active && Cinema.skip(), Menu.page == "result"`, 20000);
    // Eine halbe Sekunde später drückt auch der andere, um das Schlussbild loszuwerden: Damit beginnt nicht gleich die nächste Partie.
    // Der Druck trägt diese Uhrzeit, auch wenn der Test auf einem vollen Rechner erst später dazu kommt
    await sleep(400);
    await P.page.key("Enter", "", { timestamp: Math.min(Date.now(), (await P.eval("at_")) + 500) / 1000 });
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
    const l = [(await Promise.all([D.move(1), D.do(2, "+up", "left")]))[0]];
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
      verb = async () => (await D.ways(1)).go,
      knob = () => D.seat(1, `document.querySelector(".h-cursor")?.dataset.a`),
      id = (k) => P.eval(unit(k, 1) + ".id");
    await P.open("gfx=low&view=2d");
    await field(P);
    await D.sit();
    const ship = await id("C"),
      tank = await id("K");
    await D.go(1, 5, 1);
    assert.deepEqual([await verb(), (await D.ways(1)).left], ["Select", "Unload…"]);
    await D.do(1, "go");
    await D.go(1, 9, 1);
    await D.do(1, "go");
    // Der Cursor steht am Ziel, das Schiff bleibt gewählt, und dieselbe Taste bietet an, wer von Bord geht
    assert.deepEqual(await D.seat(1, "Game.l.map((q) => [q.t, q.u])"), [["m", ship]]);
    assert.equal(await verb(), "Unload…");
    await D.do(1, "go");
    assert.match(await knob(), /^unload:/);
    await D.do(1, "go");
    assert.deepEqual(await D.ways(1), { go: "Go ashore", down: "Whole map", right: "Back" });
    const land = await D.seat(1, "Game.sel.at"),
      first = await spot();
    assert.ok(land.length == 2 && land.some((h) => h.join() == first.join()), "Der Cursor steht auf einem Feld, das geht");
    await D.do(1, first[0] == 9 ? "right" : "left");
    const to = await spot();
    assert.ok(land.some((h) => h.join() == to.join()) && to.join() != first.join(), "… und springt zum anderen");
    await D.do(1, "go");
    assert.deepEqual(await D.seat(1, "Game.l.map((q) => [q.t, q.u, ...(q.path || [[q.c, q.r]]).at(-1)])"), [["m", ship, 9, 1], ["u", ship, ...to]]);
    assert.deepEqual(await spot(), [9, 1], "zurück beim Schiff");
    assert.equal(await verb(), "Unload…", "Einer ist noch an Bord");
    // Dazu ein Panzer, dann die Liste: Zwei Einträge gehören demselben Schiff, und jeder ist einzeln zu erreichen
    await D.back(1);
    await D.go(1, 8, 5);
    await D.do(1, "go");
    await D.go(1, 7, 6);
    await D.do(1, "go");
    await D.menu(1);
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
    for (const c of ["up", "right"]) {
      await D.do(1, c);
      assert.equal(await row(), 2, c); // rechts liegt in einer Liste nichts
    }
    // Links davon geht es zurück, wo man herkam
    await D.do(1, "left");
    assert.deepEqual([await D.seat(1, "UI.kit.open"), await knob()], ["cmd", "panel:orders"]);
    await D.do(1, "go");
    await D.until(1, `UI.kit.open == "orders" && ${l}.includes(document.querySelector(".h-panel .h-cursor"))`, 3000);
    while ((await row()) < 2) await D.do(1, "down");
    // Ein Tipp schließt die Tafel und zeigt die Einheit: Dort geht es weiter
    await D.do(1, "go");
    assert.deepEqual(await D.seat(1, "[UI.kit.open, Game.hov.c, Game.hov.r, Game.sel.u.id]"), ["", 8, 5, tank]);
    // Zurückgenommen wird, was zuletzt kam, der Cursor zeigt, wessen Befehl das war, und die Liste bleibt für den nächsten offen
    await D.menu(1);
    await D.press(1, "undo");
    assert.deepEqual([await D.seat(1, "Game.l.map((q) => q.t)"), await spot(), await knob()], [["m", "u"], [8, 5], "undo"]);
    await D.do(1, "go");
    assert.deepEqual([await D.seat(1, "Game.l.map((q) => q.t)"), await spot()], [["m"], [5, 1]]);
    // Ist nichts mehr zurückzunehmen, liegt der Cursor auf dem Wiederholen
    await D.do(1, "go");
    assert.deepEqual([await D.seat(1, "Game.l"), await knob()], [[], "redo"]);
    await D.do(1, "go");
    assert.deepEqual(await D.seat(1, "Game.l.map((q) => q.t)"), ["m"]);
  });

  scene("Eine Warnung führt auch zu dem, der erst noch an Land geht, und ein Tipp behält ihn an Bord", SIZE, async (P) => {
    const D = split(P),
      knob = () => D.seat(1, `document.querySelector(".h-cursor")?.dataset.a`);
    await P.open("gfx=low&view=2d");
    // Ein Strand vor der Küste, den die Flut in der nächsten Runde überspült
    await field(P, { tide: 1, tides: { intro: [[0, 1]], loop: [[1, 3], [0, 3]] } }, `for (const t of S.G) if (t.r == 2) t.t = "b"; Rules.touch(S)`);
    await D.sit();
    const [ship, man] = await P.eval(`((v) => [v.id, Game.S.U.find((u) => u.in === v.id).id])(${unit("C", 1)})`);
    await D.go(1, 5, 1);
    await D.do(1, "+left");
    await D.press(1, "unload:" + man);
    await D.go(1, 6, 2);
    await D.do(1, "go");
    assert.deepEqual(await D.seat(1, "[Game.l.map((q) => [q.t, q.id, q.c, q.r]), Game.alerts().map((a) => [a.k, a.u.id, a.n])]"), [[["u", man, 6, 2]], [["flood", man, 1]]]);
    // Er steckt noch im Schiff, steht also nirgends. Gezeigt wird der Strand, und der Cursor liegt dort, wo es sich ändern lässt
    await D.menu(1);
    await D.press(1, "alert:0");
    await D.until(1, `!!document.querySelector(".h-dos .h-cursor")`, 3000);
    assert.deepEqual([await D.seat(1, "[UI.kit.open, Game.sel.u.id, Game.hov.c, Game.hov.r]"), await knob(), (await D.ways(1)).go], [["", ship, 5, 1], "stay:" + man, "Keep aboard"]);
    const [x, y, w, h] = await D.seat(1, "[...View.project(6, 2), innerWidth, innerHeight]");
    assert.ok(x > 0 && y > 0 && x < w && y < h, `${x},${y} in ${w}×${h}`);
    await D.do(1, "go");
    assert.deepEqual(await D.seat(1, "[Game.l, Game.alerts(), Game.sel.u.id]"), [[], [], ship]);
    // Von dort geht es weiter wie immer
    await D.back(1);
    await D.do(1, "right");
    assert.deepEqual(await D.seat(1, "[Game.hov.c, Game.hov.r]"), [6, 1]);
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
    // Bei Spieler 1 steht jemand im Wasser: Auch die Warnung davor gehört in die Liste
    await field(P, { co: ["holt", "stahl"], cp: [4, 4] }, `Object.assign(S.U.find((u) => u.k == "T" && u.p == 1 && u.in == null), { c: 12, r: 1 }); Rules.touch(S)`);
    await D.sit();
    await P.eval(`(() => { window.SND = []; const { play } = Sfx; Sfx.play = (n, o) => (SND.push([n, o?.pan]), play(n, o)) })()`);
    // Beide gehen es zugleich durch, jeder in seiner Rolle
    const seen = await Promise.all(
      [1, 2].map(async (p) => {
        await D.menu(p);
        const l = await D.seat(p, `[...document.querySelectorAll(".h-panel button:not(.h-x):not(:disabled)")].map((b) => b.dataset.a)`);
        assert.deepEqual(await D.seat(p, `[...document.querySelectorAll(".h-panel .h-cmd")].filter((b) => !b.querySelector(".ic svg") || !b.textContent.trim()).map((b) => b.dataset.a)`), [], `Platz ${p}: Jede Zeile hat Zeichen und Text`);
        for (const a of l.filter((a) => /^panel:/.test(a))) {
          await D.press(p, a);
          assert.equal(await open(p), a.slice(6), `Platz ${p}`);
          assert.match(await D.seat(p, `document.querySelector(".h-act").textContent`), /Back/, `Platz ${p}: ${a} nennt den Weg zurück`);
          await D.do(p, "+right");
          assert.deepEqual([await open(p), await knob(p)], ["cmd", a], `Platz ${p}`);
        }
        return l;
      }),
    );
    for (const l of seen) for (const a of ["seat:staff", "panel:co", "panel:tide", "panel:foe", "panel:goals", "panel:log", "seat:threat", "seat:here", "seat:in", "seat:out", "seat:hq", "seat:pause"]) assert.ok(l.includes(a), a + " fehlt in " + l.join(" "));
    // Bauen steht ganz oben, und nur bei dem, der es in dieser Runde darf. Was gerade nicht geht, steht gar nicht erst da
    assert.deepEqual([seen[0][0], seen[1].some((a) => /yard/.test(a))], ["seat:yard:3,5", false]);
    assert.deepEqual(seen.map((l) => l.filter((a) => /^alert/.test(a))), [["alert:0"], []]);
    for (const l of seen) assert.ok(!l.some((a) => /^(undo|redo|panel:orders)$/.test(a)), l.join(" "));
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
    await D.menu(1);
    await D.press(1, "seat:threat");
    assert.deepEqual([await D.seat(1, "Game.danger"), await D.seat(2, "Game.danger")], [true, false]);
    // Näher heran will man oft mehr als einmal: Dafür bleibt die Liste offen. In die Werft führt ihre Zeile auch von weit her
    await D.menu(1);
    for (const a of ["seat:in", "seat:out"]) {
      const z = await D.seat(1, "JSON.stringify(View.cam.state())");
      await D.press(1, a);
      await D.until(1, `!View.cam.busy && JSON.stringify(View.cam.state()) != ${JSON.stringify(z)}`, 3000);
      assert.equal(await open(1), "cmd", a);
    }
    await D.press(1, "seat:yard:3,5");
    assert.deepEqual([await open(1), await D.seat(1, "[Game.hov.c, Game.hov.r]")], ["", [3, 5]]);
    await D.until(1, `document.querySelector(".h-dos .h-cursor")?.dataset.a.startsWith("build:")`, 3000);
    await D.back(1);
    await D.menu(2);
    await D.press(2, "seat:staff");
    assert.ok((await D.seat(2, "Game.l.length")) > 0, "Der Stab füllt auf");
    assert.deepEqual(await D.seat(1, "Game.l"), []);
    // Befehl und Ablehnung klingen auch von hier
    await P.eval("SND.length = 0; 0");
    await D.move(1);
    await snd("order", 1);
    await D.back(2);
    await D.go(2, 14, 5);
    await D.do(2, "go");
    await snd("deny", 2);
    // Mit → geht es Tafel für Tafel zurück, bis auf die Karte
    await D.menu(1);
    await D.press(1, "panel:tide");
    await D.until(1, `UI.kit.open == "tide"`, 3000);
    await D.do(1, "+right");
    assert.equal(await open(1), "cmd");
    await D.do(1, "+right");
    assert.equal(await open(1), "");
    // Was auf einer Taste steht, verrät der Browser, und der kennt jedes Zeichen: Es bleibt Text
    await P.eval(`document.querySelector("#split iframe").contentWindow.postMessage({ k: "keys", l: { ...Split.caps(1), left: "<i>&amp;", go: "<i>&amp;" } }, "*"); 0`);
    await D.do(1, "hold");
    await D.until(1, `[".h-act", ".h-wheel"].every((q) => [...document.querySelectorAll(q + " kbd")].some((k) => k.textContent == "<i>&amp;"))`, 3000);
    assert.equal(await D.seat(1, `document.querySelectorAll("kbd *").length`), 0);
    await D.do(1, "go");
    await D.menu(1);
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
        const call = async () => {
          await D.press(p, "panel:co");
          await D.press(p, "power:" + i);
        };
        await D.menu(p);
        // Was dieser Spieler sieht, mit der Entfernung vom Cursor, und eine verborgene Einheit, um die herum er niemanden sieht
        const [seen, dark] = await D.seat(p, `((l) => [l.map((u) => [u.c, u.r, Hex.dist(u, Game.hov)]), Game.S.U.filter((u) => u.p == ${3 - p} && u.in == null && Rules.hid(Game.S, u, ${p}) && l.every((e) => Hex.dist(e, u) > ${r})).map((u) => [u.c, u.r])[0]])(Rules.foes(Game.S, ${p}))`),
          far = (h) => seen.find(([c, r]) => c == h[0] && r == h[1])?.[2];
        assert.ok(seen.length > 1 && dark, `Platz ${p}: ${JSON.stringify([seen, dark])}`);
        await call();
        assert.deepEqual(await D.seat(p, "[Game.sel.pw, UI.kit.open]"), [i, ""]);
        const way = [await at(p)];
        assert.equal(far(way[0]), Math.min(...seen.map((x) => x[2])), `Platz ${p}: erst der nächste`);
        assert.deepEqual(await D.ways(p), { go: "Confirm", left: "Next target", down: "Whole map", right: "Back" });
        // Reihum zu jedem, den er sieht, und kein Hinweis auf die anderen
        for (let n = 0; n < seen.length; n++) await D.do(p, "+left"), way.push(await at(p));
        assert.deepEqual(way.at(-1), way[0]);
        assert.deepEqual(way.slice(0, -1).map(far), seen.map((x) => x[2]).sort((a, b) => a - b), `Platz ${p}: ${way.join(" ")}`);
        assert.equal(new Set(way.map(String)).size, seen.length);
        // Wo niemand zu sehen ist, fragt das Spiel einmal nach, auch wenn dort jemand im Nebel steht: Sonst verriete es ihn
        await D.go(p, ...dark);
        await D.do(p, "go");
        assert.equal(await told(p), "Nobody in sight there. Choose it again to go ahead.");
        assert.deepEqual(await D.seat(p, "[Game.l, Game.sel.pw]"), [[], i]);
        await D.do(p, "go");
        assert.deepEqual(await D.seat(p, "[Game.l, !!Game.sel]"), [[{ t: "p", i, c: dark[0], r: dark[1] }], false]);
        assert.equal(await told(p), (await D.seat(p, `CO[Game.S.co[${p}]].pw[${i}].n`)) + " it is.");
        // Wo er hinzielt, ist der Befehl auch zurückzunehmen. Auf einen Gegner, den er sieht, gilt es sofort
        assert.equal((await D.ways(p)).left, "Withdraw");
        await D.do(p, "+left");
        assert.deepEqual(await D.seat(p, "Game.l"), []);
        await D.menu(p);
        await call();
        const [c, y] = await at(p);
        assert.ok(far([c, y]) >= 0, `Platz ${p}: ${c},${y}`);
        await D.do(p, "go");
        assert.deepEqual(await D.seat(p, "Game.l"), [{ t: "p", i, c, r: y }]);
        // Zeigt der Cursor schon auf einen Gegner, beginnt das Zielen genau dort, bei jedem von ihnen
        await D.do(p, "+left");
        for (const [c, r] of seen) {
          await D.back(p);
          await D.go(p, c, r);
          assert.match((await D.ways(p)).left, /^(Commands|Build)…$/);
          await D.do(p, "+left");
          await D.until(p, `UI.kit.open == "cmd" && !!document.querySelector(".h-panel .h-cursor")`, 3000);
          await call();
          assert.deepEqual(await at(p), [c, r], `Platz ${p}`);
        }
        await D.do(p, "go");
        assert.deepEqual(await D.seat(p, "Game.l"), [{ t: "p", i, c: seen.at(-1)[0], r: seen.at(-1)[1] }]);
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
    assert.deepEqual([(await D.ways(2)).go, (await D.ways(2)).left], ["Actions", "Commands…"], "Bauen steht hier nicht zur Wahl");
    await D.do(2, "go");
    await D.until(2, `/only build in the round in which you move/.test(document.querySelector(".h-toast:not([hidden])")?.textContent)`, 3000);
    assert.deepEqual(await D.seat(2, `[Game.l, document.querySelectorAll('[data-a^="build:"]').length]`), [[], 0]);
    // Was stattdessen geht, zeigt das Rad gleich mit
    const wheel = `!document.querySelector(".h-wheel").hidden`;
    assert.ok(await D.seat(2, wheel));
    await D.do(2, "go");
    assert.equal(await D.seat(2, wheel), false);
    // Auf der anderen Seite geht es in derselben Runde, angetippt oder mit ←. Ziffern gibt es hier keine, also stehen sie auch nicht in der Liste
    await D.go(1, 3, 5);
    for (const c of ["go", "+left"]) {
      assert.deepEqual([(await D.ways(1)).go, (await D.ways(1)).left], ["Build…", "Build…"]);
      await D.do(1, c);
      assert.deepEqual(await D.seat(1, `[document.querySelectorAll('.h-dos [data-a^="build:"]').length > 3, document.querySelectorAll(".h-dos kbd").length]`), [true, 0], c);
      if (c == "go") await D.back(1);
    }
    await D.do(1, "down");
    const a = await D.seat(1, `document.querySelector(".h-dos .h-cursor")?.dataset.a`);
    assert.match(a, /^build:/);
    await D.do(1, "+up");
    assert.deepEqual(await D.seat(1, "Game.l.map((q) => [q.t, q.k])"), [["b", a.slice(6)]]);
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
        await D.do(p, "go");
        await D.until(p, `!!document.querySelector(".h-dos").offsetWidth`, 3000);
        assert.ok(await D.seat(p, under(".h-dos", JSON.stringify(at))), `Platz ${p}: Dort läge das Blatt über dem Cursor, ${at}`);
        await D.until(p, `!${under(".h-dos")} && !View.cam.busy`, 1000);
      }
      // Am Kartenrand geht es nur, wenn die Karte über ihn hinausrückt, und das auch in schmalen Hälften. Danach liegt sie wieder richtig
      await P.page.resize(1024, 768);
      await D.back(1);
      await D.seat(1, "Input.point(16, 8, 1); 0");
      await D.do(1, "right");
      await D.seat(1, "View.cam.shift(-9999, 0, 0); 0");
      await D.until(1, "innerWidth < 520 && !View.cam.busy", 3000);
      const edge = await D.seat(1, "View.cam.state().x");
      await D.do(1, "go");
      await D.until(1, `document.querySelector(".h-dos .h-cursor")?.dataset.a.startsWith("build:")`, 3000);
      await D.until(1, `!${under(".h-dos")} && !View.cam.busy`, 1000);
      const [x, y, w, h] = await D.seat(1, "[...View.project(17, 8), innerWidth, innerHeight]");
      assert.ok(x > 0 && x < w && y > 0 && y < h, `Die Fabrik ist zu sehen: ${x},${y}`);
      assert.ok((await D.seat(1, "View.cam.state().x")) > edge + 0.5, "Die Karte ist über ihren Rand hinausgerückt");
      await D.do(1, "+right");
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
      await P.eval(`for (const m of [{ k: "set", key: "cb", v: true }, { k: "toast", t: "Fremd" }, { k: "keys", l: { go: "Fremd" } }]) document.querySelector("iframe").contentWindow.postMessage(m, "*"); 0`);
      for (let i = 0; i < 60 && (await inside("N")) < 3; i++) await sleep(50);
      assert.deepEqual(await inside(`[N, Save.get("cb"), document.body.textContent.includes("Fremd")]`), [3, false, false]);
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
      ["Space", ALT, 1, "go"],
      ["Enter", META, 2, "go"],
      ["Numpad0", {}, 2, "go"],
      ["Numpad5", {}, 2, "go"],
      ["NumpadEnter", {}, 2, "go"],
      ["KeyE", {}, 0],
      ["KeyH", {}, 0],
      ["Tab", {}, 0],
      ["Alt", ALT, 0],
    ]) {
      await P.eval("window.TOOK = null; 0");
      await Promise.all([K.down(k, "", o), K.up(k, "", o)]);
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
    for (const p of [1, 2]) await D.do(p, "go"), await D.back(p);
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
    await D.do(1, "+up");
    await D.until(1, "Game.sel && Game.sel.u", 3000);
    await P.click("#split .s-esc button");
    await P.until(`Menu.page == "pause"`, 3000);
    // Zurück mit der Maus: Der Knopf darf den Fokus nicht mitnehmen
    await P.click("[data-k=resume]");
    for (const p of [1, 2]) await D.until(p, "!Seat.hold", 3000);
    await D.do(1, "+right");
    await D.do(2, "+up");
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
    await D.do(1, "go", "go");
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
