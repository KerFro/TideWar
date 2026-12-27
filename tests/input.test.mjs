// Eingaben im laufenden Spiel: Jede Taste aus der Hilfe (Input.KEYS) tut, was dort steht; Maus, Finger und Gamepad
// bewegen Karte und Auswahl. Gesendet werden echte Ereignisse, geprüft wird der Zustand danach. 3D- und 2D-Karte.
import { describe } from "node:test";
import assert from "node:assert/strict";
import { sleep } from "./lib/chrome.mjs";
import { MOVER, scene } from "./lib/player.mjs";

/** Partie öffnen, Kamera zur Ruhe kommen lassen; danach steht der Zeiger nirgends. */
async function start(P, more = "") {
  await P.open("quick=k1" + more);
  await P.plan();
  await P.eval(`Save.set("scenes", "off"); Save.set("speed", 1); 0`);
  await still(P);
}
/** Blick: Ziel der Kamera, ihr jetziger Stand und zwei Felder im Bild (gerundet, Schiffe schaukeln). */
const CAM = `JSON.stringify([View.cam.state(), View.cam.yaw, View.project(14, 8), View.project(9, 7), View.project(20, 10)], (k, v) => (typeof v == "number" ? Math.round(v * (Math.abs(v) > 20 ? 0.2 : 50)) : v))`;
/** Feld in der Bildmitte und die Breite eines Felds dort in Bildpunkten. Ganz nah liegt am Handy nur einer der Nachbarn im Bild. */
const MID = `(() => { const h = View.pick(innerWidth / 2, innerHeight / 2); return h && [h.c, h.r] })()`,
  SIZE = `(() => { const [c, r] = ${MID}, a = View.project(c, r), b = View.project(c + 1, r) || View.project(c - 1, r); return Math.hypot(a[0] - b[0], a[1] - b[1]) })()`;
/** Mindestens n Bilder abwarten: Gamepad und gehaltene Tasten liest das Spiel nur einmal je Bild. */
const frames = async (P, n = 3) => P.until(`frames_ >= ${(await P.eval("frames_")) + n}`);
/** Wartet, bis sich der Blick nicht mehr ändert. */
async function still(P) {
  for (let a = "", same = 0, i = 0; i < 120; i++) {
    const b = await P.eval(CAM);
    same = a == b ? same + 1 : 0;
    if (same == 2) return;
    a = b;
    await sleep(50);
    await frames(P, 2);
  }
  throw new Error("Die Kamera kommt nicht zur Ruhe");
}
const near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m}: ${a} statt ${b}`);
const both = (name, f) => {
  scene(name + " (3D)", {}, (P) => f(P, ""));
  scene(name + " (2D)", {}, (P) => f(P, "&view=2d"));
};

/** Drückt alle 110 ms, bis die Partie in der Planung der Runde rd steht, und danach noch n-mal. Wartet nie auf die Seite:
    Hängt sie kurz, kommen die Drücke trotzdem im Takt an, wie bei einer echten Hand. Stockt dagegen dieser Test, weil der
    Rechner voll ist, trägt der nächste Druck höchstens die Zeit 200 ms nach dem vorigen: Es bleibt eine schnelle Hand. */
async function hurry(P, press, rd, n = 7) {
  const l = [];
  for (let i = 0, more = 0, t = 1e12; i < 200 && more < n; i++) {
    t = Math.min(Date.now() / 1000, t + 0.2);
    l.push(press({ timestamp: t }), P.eval(`Game.phase == "plan" && Game.S.rd == ${rd}`).then((v) => v && more++));
    await sleep(110);
  }
  await Promise.all(l);
}
/** Phase, Runde und worauf die Oberfläche eine Antwort erwartet */
const NOW = `[Game.phase, Game.S.rd, UI.state].join(" ").trim()`,
  middle = (P, sel) => P.eval(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] })()`);

/** Wie bei echten Spielern: Ton erst nach einer Eingabe */
const LOCKED = ["--autoplay-policy=document-user-activation-required"];
for (const [name, o, hit] of [
  ["Maus", {}, (P, x, y) => P.page.click(x, y)],
  ["Finger", { w: 390, h: 844, mobile: true, touch: true }, (P, x, y) => P.page.tap(x, y)],
])
  scene(`Ton: Schon der erste Druck auf einen Menüknopf schaltet ihn ein (${name})`, { ...o, args: LOCKED }, async (P) => {
    const send = P.page.c.send; // Nachsehen soll nicht als Eingabe zählen
    P.page.c.send = (m, q) => send(m, m == "Runtime.evaluate" ? { ...q, userGesture: false } : q);
    await P.open();
    assert.notEqual(await P.eval(`Snd.live ? Snd.live.ctx.state : "keiner"`), "running", "vor der ersten Eingabe still");
    await P.until(`!!document.querySelector("#menu [data-k=skirmish]")`);
    await sleep(700); // das Titelblatt schiebt sich herein
    const [x, y] = await P.eval(`(() => { const r = document.querySelector("#menu [data-k=skirmish]").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`);
    await hit(P, x, y);
    await P.until(`Snd.live && Snd.live.ctx.state == "running" && Snd.live.ctx.currentTime > 0.1`, 8000);
    assert.ok(await P.eval(`!!document.querySelector("#menu [data-k=start]")`), "der Knopf hat trotzdem gewirkt");
  });

describe("Eingaben", { concurrency: 4 }, () => {
  scene("Tastatur: Cursor, Auswahl, Befehle, Kommandant, Tafeln", {}, async (P) => {
    await start(P, "&opt=" + encodeURIComponent(JSON.stringify({ co: ["holt", "stahl"], cp: [12, 12], fund: [2000, 2000] })));
    const key = (k, mod) => P.page.key(k, mod).then(() => sleep(60)),
      is = async (s, m) => assert.ok(await P.eval(s), m + ": " + s);

    // Cursor: jede Taste geht auf dem Bildschirm in ihre Richtung, auch bei gedrehter Karte
    const WAY = { q: [-1, -1], e: [1, -1], a: [-1, 0], d: [1, 0], z: [-1, 1], c: [1, 1] };
    for (const turn of [0, 0.9]) {
      if (turn) await P.eval(`View.cam.turn(${turn}); 0`), await still(P);
      for (const [k, [x, y]] of Object.entries(WAY)) {
        await P.eval(`Game.hover(9, 7); 0`);
        await key(k);
        // Feldmitten selbst auf den Bildschirm rechnen: View.project() zielt auf die Figur, und große Schiffe stehen dazwischen
        const [a, b, h] = await P.eval(`(() => { const at = (c, r) => { const [x, z] = Hex.pos(c, r); return Stage.toScreen(x, 0, z).slice(0, 2) }; return [at(9, 7), at(Game.hov.c, Game.hov.r), Hex.d0(9, 7, Game.hov.c, Game.hov.r)] })()`);
        assert.equal(h, 1, k + ": ein Feld weiter");
        const w = Math.atan2((b[1] - a[1]) * 1.3, b[0] - a[0]),
          to = Math.atan2(y * 1.73, x);
        assert.ok(Math.cos(w - to) > 0.8, `${k} geht in seine Richtung (${b[0] - a[0] | 0}, ${b[1] - a[1] | 0}; Drehung ${turn})`);
      }
    }
    await key("h");
    await still(P);

    // Auswählen und befehlen
    const u = await P.eval(MOVER);
    await P.eval(`Game.hover(${u.c}, ${u.r}); 0`);
    await key("Enter");
    await is(`Game.sel && Game.sel.u.id == ${u.id}`, "Enter wählt aus");
    await P.eval(`Game.hover(${u.to}); 0`);
    await key("f");
    await is(`Game.l.length == 1 && Game.l[0].u == ${u.id}`, "F gibt den Befehl");
    await key("z", "ctrl");
    await is(`Game.l.length == 0`, "Strg Z");
    await key("y", "ctrl");
    await is(`Game.l.length == 1`, "Strg Y");
    await key("z", "ctrl");
    await key("z", "ctrl+shift");
    await is(`Game.l.length == 1`, "Strg Umschalt Z");
    await P.eval(`Game.cancel(); Game.click(${u.c}, ${u.r}); 0`);
    await key("w");
    await is(`Game.l.length == 0`, "W nimmt den Befehl zurück");
    await key("s");
    await is(`!Game.l.length && Game.holds(Game.sel.u) && !Game.idle().some((x) => x.id == ${u.id})`, "S lässt sie stehen");
    await key("s");
    await is(`Game.sel.u.id == ${u.id} && !Game.holds(Game.sel.u)`, "S noch einmal: doch nicht");
    await key("s");
    await key("w");
    await is(`!Game.holds(Game.sel.u)`, "W nimmt auch das zurück");
    await key("Escape");
    await is(`!Game.sel && !Menu.page`, "Esc löst die Auswahl");

    // Reihum durch die Einheiten ohne Befehl
    const seen = [];
    for (const k of ["Tab", "n", "Tab"]) {
      await key(k);
      seen.push(await P.eval("Game.sel && Game.sel.u.id"));
    }
    assert.equal(new Set(seen).size, 3, "Tab und N gehen weiter: " + seen);
    await key("Tab", "shift");
    assert.equal(await P.eval("Game.sel.u.id"), seen[1], "Umschalt Tab geht zurück");
    await key("b");
    await is(`Game.sel && Game.sel.site`, "B öffnet den Bauplatz");
    await key("Escape");
    await key("t");
    await is(`Game.l.length > 5 && !Game.idle().length`, "T: der Stab füllt auf und entscheidet auch, wer bleibt");
    const n = await P.eval("Game.l.length");
    await key("u");
    await is(`Game.l.length < ${n}`, "U macht rückgängig");

    // Kommandantenbefehle 1 2 3
    for (const i of [0, 1, 2]) {
      const aim = await P.eval(`CO[Game.S.co[1]].pw[${i}].aim ? 1 : 0`),
        role = await P.eval(`(() => { const r = CO[Game.S.co[1]].pw[${i}].role; return r == "*" || r == Game.role() })()`);
      await key(String(i + 1));
      if (!role) await is(`!Game.l.some((q) => q.t == "p")`, `Befehl ${i + 1} passt nicht zur Runde`);
      else if (aim) await is(`Game.sel && Game.sel.aim != null`, `Befehl ${i + 1} fragt nach dem Ziel`), await key("Escape");
      else {
        await is(`Game.l.some((q) => q.t == "p" && q.i == ${i})`, `Befehl ${i + 1} ist eingeplant`);
        await key(String(i + 1));
        await is(`!Game.l.some((q) => q.t == "p")`, `Befehl ${i + 1} ist wieder frei`);
      }
    }

    // Tafeln
    await key("g");
    await is(`Game.danger`, "G zeigt die Reichweite");
    await key("g");
    await is(`!Game.danger`, "G blendet sie aus");
    for (const [k, a] of [["l", "log"], ["o", "orders"]]) {
      await key(k);
      await is(`!!document.querySelector("[data-a=${a}][aria-pressed=true], [data-a=${a}][aria-expanded=true]")`, k.toUpperCase() + " öffnet die Tafel");
      await key(k);
      await is(`!document.querySelector("[data-a=${a}][aria-pressed=true], [data-a=${a}][aria-expanded=true]")`, k.toUpperCase() + " schließt sie");
    }
    await key("i");
    await is(`document.querySelector("#hud").contains(document.activeElement)`, "I springt in die Oberfläche");
    await P.eval(`document.activeElement.blur(); 0`);
    const v = await P.eval(`Save.get("music")`);
    await key("m");
    await is(`!!Save.get("music") != ${!!v}`, "M schaltet die Musik");
    await key("m");
    await is(`Save.get("music") == ${v}`, "M schaltet sie zurück");
    await key("F1");
    await P.until(`Menu.page == "manual"`, 3000);
    await key("Escape");
    await P.until(`!Menu.page`, 3000);
    await key("Escape");
    await P.until(`Menu.page == "pause"`, 3000);
    await key("Escape");
    await P.until(`!Menu.page`, 3000);
  });

  scene("Tastatur: Karte schieben, drehen, zoomen; Runde abspielen, anhalten, vorspulen", {}, async (P) => {
    await start(P);
    const at = (s) => P.eval(s),
      pos = () => at(MID); // Feld in der Bildmitte
    for (const [k, i, d] of [["ArrowRight", 0, 1], ["ArrowLeft", 0, -1], ["ArrowDown", 1, 1], ["ArrowUp", 1, -1]]) {
      await at(`View.cam.to(14, 8, { ms: 0 }); 0`);
      await still(P);
      const a = await pos();
      await P.page.down(k);
      await sleep(200);
      await P.page.up(k);
      await still(P);
      const b = await pos();
      assert.ok((b[i] - a[i]) * d >= 1 && Math.abs(b[1 - i] - a[1 - i]) <= 1, `${k} schiebt die Karte (${a} → ${b})`);
    }
    const zoom = () => at(SIZE);
    const z0 = await zoom();
    await at(`window.home_ = View.cam.state(); 0`);
    // Gleich lang gedrückt heben sich + und - auf. Stockt ein voller Rechner zwischen Druck und Loslassen, zählt der nächste Versuch
    for (let i = 1; ; i++) {
      for (const k of ["+", "-"]) {
        const a = await zoom();
        await P.page.down(k);
        await sleep(260);
        await P.page.up(k);
        await still(P);
        const b = await zoom();
        assert.ok(k == "+" ? b > a * 1.12 : b < a * 0.9, `${k} zoomt (${a.toFixed(0)} → ${b.toFixed(0)})`);
      }
      const z = await zoom();
      if (Math.abs(z - z0) <= z0 * 0.25) break;
      assert.ok(i < 4, `Hin und zurück: ${z} statt ${z0}`);
      await at(`View.cam.restore(home_); 0`);
      await still(P);
    }
    const yaw = () => at("View.cam.yaw");
    const y0 = await yaw();
    await P.page.key(".");
    await still(P);
    const y1 = await yaw();
    assert.ok(Math.abs(y1 - y0) > 0.2, "Punkt dreht");
    await P.page.key(",");
    await still(P);
    near(await yaw(), y0, 0.02, "Komma dreht zurück");
    await P.page.key("v");
    await still(P);
    assert.ok((await zoom()) < z0 * 0.9, "V zeigt die ganze Karte");
    const all = await at(`[[0, 0], [Game.S.W - 1, 0], [0, Game.S.H - 1], [Game.S.W - 1, Game.S.H - 1]].every(([c, r]) => { const p = View.project(c, r); return p && p[0] > -30 && p[1] > -30 && p[0] < innerWidth + 30 && p[1] < innerHeight + 30 })`);
    assert.ok(all, "alle Ecken sind im Bild");
    // Auch in einem anderen Fenster bleibt es die ganze Karte
    for (const [w, h] of [[720, 800], [1280, 800]]) {
      await P.page.resize(w, h);
      await P.until(`innerWidth == ${w}`, 3000);
      await still(P);
      assert.deepEqual(await at(`[Input.far, [[0, 0], [Game.S.W - 1, 0], [0, Game.S.H - 1], [Game.S.W - 1, Game.S.H - 1]].filter(([c, r]) => { const p = View.project(c, r); return !p || p[0] < 0 || p[1] < 0 || p[0] > innerWidth || p[1] > innerHeight }).length]`), [true, 0], `${w}×${h}`);
    }
    await P.page.key("v");
    await still(P);
    near(await zoom(), z0, z0 * 0.25, "V noch einmal geht zurück");
    // Wer die Übersicht selbst verschiebt, bekommt mit V wieder die Übersicht
    await P.page.key("v");
    await still(P);
    await at(`View.cam.to(20, 10, { ms: 0, zoom: 1.4 }); 0`);
    await still(P);
    await P.page.key("v");
    await still(P);
    assert.ok((await zoom()) < z0 * 0.9, "V nach eigenem Verschieben zeigt wieder alles");
    await P.page.key("h");
    await still(P);
    const hq = await at(`(() => { const h = Game.S.G.find((t) => t.t == "H" && t.o == 1); return View.project(h.c, h.r) })()`);
    assert.ok(hq && hq[0] > 0 && hq[0] < 1280 && hq[1] > 0 && hq[1] < 800, "H zeigt das eigene Hauptquartier");

    // Abspielen, von der ganzen Karte aus
    const z1 = await zoom();
    await P.page.key("v");
    await still(P);
    await P.page.key("t");
    await P.page.key(" ");
    await P.until(`Game.phase == "play"`, 8000);
    await P.page.key("p");
    assert.equal(await at("Game.pause"), true, "P hält an");
    const e0 = await at("JSON.stringify([...View.units.values()].map((f) => [f.x, f.z]))");
    await sleep(400);
    assert.equal(await at("JSON.stringify([...View.units.values()].map((f) => [f.x, f.z]))"), e0, "nichts bewegt sich");
    await P.page.key("p");
    assert.equal(await at("Game.pause"), false, "P läuft weiter");
    await P.page.key("x");
    await sleep(100);
    await P.page.key("X", "shift");
    await P.until(`Game.phase == "plan" && Game.S.rd == 2`, 15000);
    await still(P);
    assert.equal(await at("Input.far"), true, "Danach ist wieder die ganze Karte zu sehen");
    await P.page.key("v");
    await still(P);
    near(await zoom(), z1, z1 * 0.01, "und V führt so nah heran wie vor der Runde");
  });

  // Wer schnell weiterdrückt, meint noch, was eben da war; nach kurzer Pause gilt der Druck dem Neuen
  scene("Leertaste: Gehalten zählt sie einmal, weitergetippt schließt sie die nächste Runde nicht ab", {}, async (P) => {
    await P.open("quick=k1&opt=" + encodeURIComponent('{"seed":5}'), { confirm: true });
    await P.plan();
    await P.eval(`window.skips_ = 0; Game.on("skip", () => skips_++); Game.advise(1); Game.end(); 0`);
    await P.until(`Game.phase == "play"`, 8000);
    await sleep(450);
    const space = (more) => P.page.c.send("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " ", ...more });
    await space();
    for (let i = 0; i < 25; i++) await sleep(35), await space({ autoRepeat: true });
    await P.page.up(" ");
    assert.equal(await P.eval("skips_"), 1, "festgehalten überspringt sie ein Ereignis");
    await hurry(P, (o) => P.page.key(" ", "", o), 2);
    assert.equal(await P.eval(NOW), "plan 2", "wer weitertippt, schließt die neue Runde nicht ab");
    await sleep(420);
    const t = Date.now() / 1000;
    await Promise.all([P.page.key(" ", "", { timestamp: t }), sleep(90).then(() => P.page.key(" ", "", { timestamp: t + 0.09 }))]);
    assert.equal(await P.eval(NOW), "plan 2 sure", "nach kurzer Pause schließt sie ab und fragt nach; der schnelle zweite Druck beantwortet das nicht");
    await sleep(420);
    await P.page.key(" ");
    await P.sent(2);
  });

  // Drücken und Loslassen gehen ohne Warten auf die Antwort der Seite hinaus, sonst werden aus schnellen Drücken langsame.
  // o: { timestamp } gibt dem Druck eine Uhrzeit, die auch dann gilt, wenn der Rechner erst später dazu kommt
  const CLICK = (p, x, y, o) => Promise.all([p.mouse("mousePressed", x, y, { button: "left", buttons: 1, clickCount: 1, ...o }), p.mouse("mouseReleased", x, y, { button: "left", clickCount: 1, ...o })]),
    TAP = (p, x, y, o) => Promise.all([p.touch("touchStart", [[x, y]], o), p.touch("touchEnd", [], o)]);

  // Der letzte Satz eines Gesprächs liegt auf dem Handy genau über Commit: Wer es zügig durchtippt, darf nichts abschließen
  scene("Durchgetipptes Gespräch: Der Tipp danach schließt die Runde nicht ab, ein bewusster schon", { w: 390, h: 844, mobile: true }, async (P) => {
    await P.open("mission=landing", { keep: true });
    await P.eval(`Save.set("hints", false); Save.set("confirm", false); Save.set("flow", false); 0`);
    await P.until(`UI.state == "say"`, 20000);
    await sleep(450);
    const at = [270, 810]; // hier liegt nach dem Gespräch Commit
    assert.ok(await P.eval(`!!document.elementFromPoint(${at}).closest(".h-say")`), "dort liegt die Sprechtafel");
    let n = 0,
      t;
    const tap = (most) => TAP(P.page, ...at, { timestamp: (t = Math.min(Date.now() / 1000, most)) });
    for (; n < 60 && (await P.eval("UI.state")) == "say"; n++) await tap(1e12), await sleep(260);
    assert.ok(n > 2, "das Gespräch hat mehrere Sätze");
    // Weiter im selben Takt. Stockt dieser Test, weil der Rechner voll ist, tragen die Drücke trotzdem die Zeit einer schnellen Hand
    for (let i = 0; i < 2; i++) await tap(t + 0.3), await sleep(260);
    assert.equal(await P.eval(`document.elementFromPoint(${at}).closest("button")?.dataset.a`), "end", "dort liegt jetzt Commit");
    assert.equal(await P.eval(NOW), "plan 1", "der Nachhall schließt nichts ab");
    await sleep(1000);
    await P.page.tap(...at);
    await P.sent(1);
  });

  for (const [name, o, how] of [["Doppelklick", {}, CLICK], ["Doppeltipp", { w: 844, h: 390, mobile: true }, TAP]])
    scene(`${name}: überspringt weder Rückfrage noch Einsatzbefehl und befiehlt nichts`, o, async (P) => {
      const hit = (x, y, o) => how(P.page, x, y, o),
        twice = async (sel) => {
          await P.until(`!!document.querySelector(${JSON.stringify(sel)})`, 8000);
          await sleep(450); // Blätter schieben sich herein
          const at = await middle(P, sel),
            t = Date.now() / 1000;
          await Promise.all([hit(...at, { timestamp: t }), sleep(110).then(() => hit(...at, { timestamp: t + 0.11 }))]);
          await sleep(450);
        };
      await P.open("quick=k1&opt=" + encodeURIComponent('{"seed":5}'), { confirm: true });
      await P.plan();
      // Wo eben noch Skip war, liegt danach Commit
      await P.eval(`Game.advise(1); Game.end(); 0`);
      await P.until(`Game.phase == "play" && document.querySelector('[data-a="skipall"]')`, 8000);
      const at = await middle(P, '[data-a="skipall"]');
      await hurry(P, (o) => hit(...at, o), 2);
      assert.equal(await P.eval(`document.elementFromPoint(${at}).closest("button")?.dataset.a`), "end", "dort liegt jetzt Commit");
      assert.equal(await P.eval(NOW), "plan 2", "schnelle Klicks auf Skip schließen die neue Runde nicht ab");
      await sleep(420);
      await hit(...at);
      await P.until(`Game.phase != "plan" || Game.S.rd > 2 || UI.state == "sure"`, 2000);
      await P.eval(`Game.phase == "plan" && Game.S.rd == 2 && UI.end(1); 0`);
      await P.until(`(Game.phase == "play" && Game.skip(2), Game.phase == "plan" && Game.S.rd == 3)`, 20000);
      await twice('[data-a="end"]');
      assert.equal(await P.eval(NOW), "plan 3 sure", "die Rückfrage steht noch");
      await hit(...(await middle(P, '[data-a="endnow"]')));
      await P.sent(3);

      await P.eval(`App.leave(); 0`);
      await P.until(`Menu.page == "title"`, 8000);
      await P.eval(`Menu.open("campaign"); 0`);
      await twice("#menu .m-page:not([inert]) [data-do=orders]");
      assert.equal(await P.eval(`Menu.page`), "mission", "der Einsatzbefehl bleibt aufgeschlagen");
      await twice("#menu .m-page:not([inert]) [data-do=start]");
      await P.until(`!Menu.page && Game.mode == "camp"`, 15000);
      assert.deepEqual(await P.eval(`[Game.l.length, !!Game.sel, Game.phase, Game.S.rd]`), [0, false, "plan", 1], "der zweite Druck wirkt nicht auf die Karte");
    });

  scene("Briefbogen einer Fernpartie: Tab, Buchstaben und Escape", {}, async (P) => {
    await P.open("", { confirm: false });
    await P.eval(`(async () => { await Net.host({ map: "k1", opt: { co: ["holt", "stahl"] }, me: 1, name: "Green Valley" }, "letter"); App.play({ ...Net.last.setup }); return 0 })()`);
    await P.plan();
    await P.eval(`UI.toggle("tide"); 0`); // eine offene Tafel bleibt hinter dem Bogen liegen
    await sleep(450);
    await P.page.key(" ");
    await P.until(`!!document.querySelector("#letter")`, 8000);
    await sleep(450);
    const at = () => P.eval(`(() => { const e = document.activeElement; return (e.closest("#letter") ? "" : "draußen ") + (e.id || e.textContent.trim().slice(0, 24) || e.tagName) })()`),
      l = [];
    for (const mod of ["", "", "", "", "", "", "", "shift", "shift", "shift"]) await P.page.key("Tab", mod), l.push(await at());
    assert.ok(!l.some((x) => x.startsWith("draußen")) && new Set(l).size >= 3, "Tab wandert im Bogen im Kreis: " + l);
    await P.eval(`document.activeElement.blur(); 0`);
    const was = await P.eval(`JSON.stringify([Game.sel, Game.hov, Game.l.length, Game.phase, document.querySelector(".h-panel").hidden])`);
    for (const k of ["n", "d", "o", "l", "t", "1", "u", " "]) await P.page.key(k);
    assert.equal(await P.eval(`JSON.stringify([Game.sel, Game.hov, Game.l.length, Game.phase, document.querySelector(".h-panel").hidden])`), was, "die Partie dahinter hört nicht zu");
    assert.equal(await P.eval(`document.querySelector(".h-panel").hidden`), false, "hinter dem Bogen liegt noch die Tafel");
    await P.page.key("i");
    assert.equal(await P.eval(`!!document.activeElement.closest("#hud")`), false, "I holt die Tastatur nicht in die Tafel dahinter");
    await P.page.key("Escape");
    await P.until(`Menu.page == "pause"`, 3000);
    await sleep(350);
    const over = await P.eval(`(() => { const b = document.querySelector("#menu .m-page:not([inert]) button").getBoundingClientRect(); return !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2).closest("#menu") })()`);
    assert.ok(over, "das Pausenmenü liegt frei");
    await P.page.key("Escape");
    await P.until(`!Menu.page`, 3000);
    await P.page.key("Tab");
    assert.ok(!(await at()).startsWith("draußen"), "danach gehört die Tastatur wieder dem Bogen");
    // Kann der Browser nichts speichern, verspricht der Bogen es auch nicht und schickt ins Pausenmenü, das nachfragt
    assert.equal(await P.eval(`document.querySelector("#letter [data-a=later]").textContent`), "Save and leave");
    await P.eval(`Storage.prototype.setItem = () => { throw new Error("voll") }; Save.store(); 0`);
    await P.eval(`(() => { const c = Net.letter(Net.id, Game.S, 2, []); Net.arrive(c); })(); 0`);
    assert.equal(await P.eval(`document.querySelector("#letter [data-a=later]").textContent`), "Leave");
    await P.click("#letter [data-a=later]");
    await P.until(`Menu.page == "pause"`, 3000);
    await sleep(350);
    assert.match(await P.eval(`document.querySelector("#menu .m-page:not([inert]) .m-err").textContent`), /Leave, and this battle is gone/);
  });

  both("Maus: auswählen, befehlen, ziehen, zoomen, abbrechen", async (P, more) => {
    await start(P, more);
    const u = await P.eval(MOVER);
    await P.eval(`View.cam.to(${u.c}, ${u.r}, { ms: 0 }); 0`);
    await still(P);
    await P.hex(u.c, u.r);
    assert.equal(await P.eval("Game.sel && Game.sel.u.id"), u.id, "Klick wählt aus");
    await P.hex(...u.to);
    assert.equal(await P.eval("Game.l.length"), 1, "Klick auf das Ziel befiehlt");
    await P.hex(u.c, u.r);
    const [x, y] = await P.eval(`View.project(${u.to}).map(Math.round)`);
    await P.page.click(x, y, "right");
    await sleep(80);
    assert.equal(await P.eval("!!Game.sel || Game.l.length != 1"), false, "Rechtsklick löst nur die Auswahl");

    // Ziehen: Das gegriffene Feld bleibt unter dem Zeiger
    await P.eval(`View.cam.to(14, 8, { ms: 0 }); 0`);
    await still(P);
    const grab = async (dx, dy) => {
      const h = await P.eval(`View.pick(640, 400)`);
      await P.page.drag(640, 400, 640 + dx, 400 + dy, 12);
      await sleep(30);
      const a = await P.eval(`(() => { const h = View.pick(${640 + dx}, ${400 + dy}); return h && [h.c, h.r] })()`);
      assert.ok(a && Math.abs(a[0] - h.c) <= 1 && Math.abs(a[1] - h.r) <= 1, `Feld ${h.c},${h.r} bleibt unter dem Zeiger (dort liegt ${a})`);
    };
    await P.eval(`Save.set("calm", true); 0`); // ohne Schwung nach dem Loslassen
    await grab(170, 90);
    await grab(-240, -110);
    assert.equal(await P.eval("!!Game.sel"), false, "Ziehen wählt nichts aus");
    await P.eval(`Save.set("calm", false); 0`);

    // Rad: Der Punkt unter dem Zeiger bleibt, wo er ist
    await P.eval(`View.cam.to(14, 8, { ms: 0 }); 0`);
    await still(P);
    for (const d of [-240, -240, 240]) {
      const h = await P.eval(`View.pick(800, 300)`);
      await P.page.wheel(800, 300, d);
      await still(P);
      const p = await P.eval(`(() => { const h = View.pick(800, 300); return [h.c, h.r] })()`);
      assert.ok(Math.abs(p[0] - h.c) <= 1 && Math.abs(p[1] - h.r) <= 1, `Zoom auf den Zeiger: ${h.c},${h.r} → ${p}`);
    }
    if (!more) {
      const a = await P.eval("View.cam.yaw");
      await P.page.drag(640, 400, 800, 400, 8, "right");
      await still(P);
      assert.ok(Math.abs((await P.eval("View.cam.yaw")) - a) > 0.3, "rechts ziehen dreht");
      await P.page.key("h");
      await still(P);
    }
    // Die Übersicht zurechtgeschoben: V zeigt erst wieder alles und führt dann so nah heran wie vorher
    await P.eval(`View.cam.to(14, 8, { ms: 0 }); 0`);
    await still(P);
    const l = [];
    for (const f of [0, "v", "drag", "v", "v"]) {
      if (f == "v") await P.page.key("v");
      if (f == "drag") await P.page.drag(640, 400, 560, 420, 6);
      await still(P);
      l.push([await P.eval("Input.far"), await P.eval("(({ k, d }) => k ?? d)(View.cam.state())")]);
    }
    assert.deepEqual(l.map((x) => x[0]), [false, true, false, true, false]);
    assert.equal(l[4][1], l[0][1], "Zurück ist es so nah wie zuvor");
    // Der Zeiger zeigt auf das Feld darunter, im Fenster nicht
    await P.page.mouse("mouseMoved", 640, 380);
    await P.until(`(() => { const h = View.pick(640, 380); return Game.hov && Game.hov.c == h.c && Game.hov.r == h.r })()`, 3000);
    assert.equal(await P.eval(`document.documentElement.classList.contains("touch")`), false, "die Seite weiß, dass eine Maus da ist");
  });

  const phone = (name, f) => {
    for (const [n, m] of [["3D", ""], ["2D", "&view=2d"]]) scene(`${name} (${n})`, { w: 390, h: 844, mobile: true, dpr: 2 }, (P) => f(P, m));
  };
  phone("Finger: tippen, schieben, spreizen, lang drücken", async (P, more) => {
    await start(P, more);
    const u = await P.eval(MOVER);
    await P.hex(u.c, u.r, "tap");
    assert.equal(await P.eval("Game.sel && Game.sel.u.id"), u.id, "Tippen wählt aus");
    assert.equal(await P.eval(`document.documentElement.classList.contains("touch")`), true, "die Seite weiß, dass Finger sie bedienen");
    // Läge das leere Menü weiter über der Karte, bliebe von geschlossenen Tafeln auf Geräten mit Fingerbedienung ein altes Bild stehen
    assert.equal(await P.eval(`getComputedStyle(document.querySelector("#menu")).display`), "none");
    await P.hex(...u.to, "tap");
    assert.equal(await P.eval("Game.l.length"), 1, "Tippen auf das Ziel befiehlt");
    await P.eval(`Game.cancel(); View.cam.to(14, 8, { ms: 0 }); 0`);
    await still(P);

    // Mit einem Finger schieben
    const a = await P.eval(MID);
    await P.page.touch("touchStart", [[195, 380]]);
    for (let i = 1; i <= 10; i++) await P.page.touch("touchMove", [[195 - i * 11, 380 + i * 9]]);
    await sleep(120);
    await P.page.touch("touchEnd", []);
    await still(P);
    const b = await P.eval(MID);
    assert.ok(b[0] > a[0] && b[1] < a[1], `Karte folgt dem Finger (Bildmitte ${a} → ${b})`);

    // Wischen gibt Schwung, außer das System wünscht weniger Bewegung. Alle 16 ms ein Stück und nicht jedes Bild eines: Sonst
    // wischte derselbe Finger am schnellen Bildschirm zweimal so schnell. Gemessen an einem Feld, das im Bild bleibt.
    const glide = async () => {
      await P.eval(`View.cam.to(14, 8, { ms: 0 }); 0`);
      await still(P);
      return P.eval(`(async () => {
        const cv = document.querySelector("${more ? "#c2" : "#c"}"), next = (ms = 16) => new Promise((ok) => setTimeout(ok, ms)), at = () => View.project(17, 8),
          go = (t, i) => cv.dispatchEvent(new PointerEvent("pointer" + t, { pointerId: 21, pointerType: "touch", clientX: 290 - i * 15, clientY: 380, bubbles: true, button: 0 }));
        go("down", 0);
        for (let i = 1; i < 9; i++) await next(), go("move", i);
        go("up", 8);
        // Wo ein Feld im Bild liegt, weiß die Ansicht erst mit dem nächsten Bild, und das lässt auf einem vollen Rechner auf sich warten
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
        const a = at();
        await next(350);
        const b = at();
        return Math.hypot(a[0] - b[0], a[1] - b[1]);
      })()`);
    };
    const wish = (value) => P.page.c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });
    const far = await glide();
    await wish("reduce");
    await P.until(`Tween.calm()`);
    const near0 = await glide();
    await wish("no-preference");
    await P.until(`!Tween.calm()`);
    assert.ok(far > 12 && near0 < 3, `Schwung ${far.toFixed(1)}, mit weniger Bewegung ${near0.toFixed(1)} Bildpunkte`);

    // Mit zwei Fingern spreizen
    await P.eval(`View.cam.to(14, 8, { ms: 0 }); 0`);
    await still(P);
    const s0 = await P.eval(SIZE);
    await P.page.touch("touchStart", [[165, 380], [225, 380]]);
    for (let i = 1; i <= 10; i++) await P.page.touch("touchMove", [[165 - i * 5, 380], [225 + i * 5, 380]]);
    await P.page.touch("touchEnd", []);
    await still(P);
    const s1 = await P.eval(SIZE);
    assert.ok(s1 > s0 * 1.35, `Spreizen vergrößert (${s0.toFixed(0)} → ${s1.toFixed(0)})`);
    // Ein dritter Finger kommt dazu, der erste geht: Die Karte springt nicht auf den neuen Abstand. Er liegt
    // näher als der erste, denn herauszoomen kann sie von hier aus weit, hinein nur noch wenig.
    // (künstliche Ereignisse: Die Schnittstelle kann einzelne Finger nicht abheben)
    const lay = (...l) => P.eval(l.map(([t, id, x, y]) => `document.querySelector("${more ? "#c2" : "#c"}").dispatchEvent(new PointerEvent("pointer${t}", { pointerId: ${id}, pointerType: "touch", clientX: ${x}, clientY: ${y}, bubbles: true, button: 0 }))`).join(";") + "; 0");
    await lay(["down", 11, 90, 380], ["down", 12, 290, 380]);
    await lay(["move", 11, 89, 380], ["move", 12, 291, 380]);
    await lay(["down", 13, 330, 430], ["up", 11, 89, 380]);
    await lay(["move", 12, 290, 380]);
    await still(P);
    near(await P.eval(SIZE), s1, s1 * 0.12, "drei Finger, der erste hebt ab");
    await lay(["up", 12, 290, 380], ["up", 13, 330, 430]);
    assert.equal(await P.eval("Game.l.length"), 1, "Gesten befehlen nichts");

    // Lange drücken zeigt nur
    const n = await P.eval(`JSON.stringify(Game.l)`);
    await P.page.touch("touchStart", [[195, 400]]);
    await sleep(620);
    assert.ok(await P.eval(`!!Game.hov`), "langes Drücken zeigt das Feld");
    await P.page.touch("touchEnd", []);
    await sleep(80);
    assert.equal(await P.eval(`JSON.stringify(Game.l)`), n, "und befiehlt nichts");
    assert.equal(await P.eval(`!!Game.hov`), false, "nach dem Loslassen ist die Anzeige weg");
  });

  /** Ein Gamepad, das der Test in der Hand hält: pad_.axes und push_(knopf, wert). Liefert hit(knopf), einmal drücken. */
  async function gamepad(P) {
    await P.page.before(`(() => {
      const g = { connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      window.pad_ = g;
      navigator.getGamepads = () => [g];
      window.push_ = (i, v = 1) => { g.buttons[i] = { pressed: !!v, value: v } };
    })()`);
    return async (i) => {
      await P.eval(`push_(${i}); 0`);
      await frames(P);
      await P.eval(`push_(${i}, 0); 0`);
      await frames(P);
    };
  }
  scene("Gamepad: Cursor, Auswahl, Menü, Zoom, Runde beenden", {}, async (P) => {
    const hit = await gamepad(P);
    await start(P);
    const u = await P.eval(MOVER);
    await P.eval(`Game.hover(${u.c}, ${u.r}); 0`);
    await hit(0);
    assert.equal(await P.eval("Game.sel && Game.sel.u.id"), u.id, "A wählt aus");
    await hit(10);
    assert.ok(await P.eval("Game.holds(Game.sel.u)"), "der gedrückte linke Stick lässt die Einheit stehen");
    await hit(10);
    assert.equal(await P.eval("Game.holds(Game.sel.u)"), false, "und noch einmal: doch nicht");
    await hit(1);
    assert.equal(await P.eval("!!Game.sel"), false, "B löst die Auswahl");
    await hit(2);
    assert.ok(await P.eval("!!Game.sel && !!Game.sel.u"), "X springt zur nächsten Einheit");
    await hit(1);
    await P.eval(`Game.hover(9, 7); 0`);
    await hit(15);
    assert.deepEqual(await P.eval(`[Game.hov.c, Game.hov.r]`), [10, 7], "Steuerkreuz bewegt den Cursor");
    await P.eval(`View.cam.to(14, 8, { ms: 0 }); 0`);
    await still(P);
    const a = await P.eval(MID);
    await P.eval(`pad_.axes[2] = 1; 0`);
    await sleep(300);
    await P.eval(`pad_.axes[2] = 0; 0`);
    await still(P);
    assert.ok((await P.eval(MID))[0] > a[0], "rechter Stick schiebt die Karte");
    // Menü: Fokus wandert nur durch erreichbare Knöpfe
    await hit(9);
    await P.until(`Menu.page == "pause"`, 3000);
    const names = new Set();
    for (let i = 0; i < 12; i++) {
      await hit(13);
      const f = await P.eval(`(() => { const e = document.activeElement; return [e.tagName, !!e.closest("[inert]"), !!e.closest("#menu"), e.textContent.trim().slice(0, 30)] })()`);
      assert.ok(!f[1] && f[2], "Fokus bleibt im Menü: " + f);
      names.add(f[3]);
    }
    assert.ok(names.size >= 4, "Fokus wandert: " + [...names]);
    await hit(1);
    await P.until(`!Menu.page`, 3000);
    // Y schließt ab; bei Einheiten ohne Befehl fragt es nach, und ein schnelles zweites Y beantwortet das nicht
    await P.eval(`Game.clear(); Save.set("confirm", true); 0`);
    for (let i = 0; ; i++) {
      assert.ok(i < 8, "der Rechner ist zu langsam für zwei schnelle Drücke");
      await sleep(420);
      const [a, b, ms] = await P.eval(`(async () => {
        const rest = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
          press = async () => { const t = performance.now(); push_(3); await rest(); push_(3, 0); await rest(); return [UI.state, t] };
        const [a, t] = await press(), [b, t2] = await press();
        return [a, b, t2 - t];
      })()`);
      assert.equal(a, "sure", "Y fragt nach");
      if (ms < 300) {
        assert.equal(b, "sure", "das zweite Y kam zu schnell");
        break;
      }
      await P.eval(`UI.back(); 0`);
    }
    await sleep(420);
    await hit(3);
    await P.sent(1);
  });

  scene("Gamepad: Auch bauen und die Leiste bedienen geht ohne Maus", {}, async (P) => {
    const hit = await gamepad(P);
    await start(P);
    const at = () => P.eval(`(() => { const e = document.activeElement; return document.getElementById("hud").contains(e) ? e.dataset.a || e.tagName + "." + e.className : "" })()`),
      built = () => P.eval(`Game.l.filter((q) => q.t == "b").map((q) => q.k).join()`),
      yard = await P.eval(`(() => { const t = Plan.sites(Game.S, Game.p, Game.l)[0]; Game.hover(t.c, t.r); return [t.c, t.r] })()`);
    // A auf der Werft öffnet die Bauliste, und das Steuerkreuz wandert gleich darin
    await hit(0);
    assert.ok(await P.eval(`!!Game.sel && !!Game.sel.site`), "A öffnet die Bauliste");
    await P.until(`!!document.activeElement.dataset.a`, 3000);
    assert.match(await at(), /^build:/, "der Fokus steht auf der ersten Einheit");
    const first = await at();
    await hit(13);
    const k = await at();
    assert.ok(/^build:/.test(k) && k != first, "das Steuerkreuz geht weiter: " + k);
    await hit(0);
    assert.equal(await built(), k.slice(6), "A bestellt genau diese Einheit");
    await hit(1);
    assert.deepEqual([await at(), await P.eval("!!Game.sel")], ["", false], "B verlässt die Liste");
    assert.equal(await built(), k.slice(6), "und die Bestellung bleibt");
    // Danach gehört das Steuerkreuz wieder der Karte
    await P.eval(`Game.hover(9, 7); 0`);
    await hit(15);
    assert.deepEqual(await P.eval(`[Game.hov.c, Game.hov.r]`), [10, 7]);
    // Der gedrückte rechte Stick führt in die Oberfläche: jeden Knopf der Leiste erreichen, einen davon drücken
    await hit(11);
    const seen = new Set([await at()]);
    for (let i = 0; i < 24; i++) await hit(13), seen.add(await at());
    assert.ok(!seen.has(""), "der Fokus bleibt in der Oberfläche: " + [...seen]);
    for (const a of ["danger", "log", "menu"]) assert.ok([...seen].includes(a), `${a} ist zu erreichen: ` + [...seen]);
    for (let i = 0; i < 40 && (await at()) != "danger"; i++) await hit(13);
    await hit(0);
    assert.equal(await P.eval("Game.danger"), true, "A drückt den Knopf mit dem Fokus");
    await hit(1);
    assert.equal(await at(), "");
    await P.eval(`Game.hover(9, 7); 0`);
    await hit(15);
    assert.deepEqual(await P.eval(`[Game.hov.c, Game.hov.r]`), [10, 7], "B gibt das Steuerkreuz der Karte zurück");
    assert.ok(yard);
  });
});
