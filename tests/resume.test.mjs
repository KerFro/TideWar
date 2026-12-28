// Neuladen, zu zweit spielen, noch einmal ansehen: Was eine Seite weiß und wo sie aufgehört hat, überlebt das Schließen des Fensters
// und gehört am geteilten Bildschirm ihr allein. Ganzes Spiel im Browser, je Szenario ein eigener.
import assert from "node:assert/strict";
import { scene } from "./lib/player.mjs";
import { split } from "./lib/split.mjs";
import { sleep } from "./lib/chrome.mjs";

const q = (o) => encodeURIComponent(JSON.stringify(o));
/** Wartet, bis die Oberfläche neu gezeichnet ist: Sie tut das im nächsten Bild, und das kann auf einem vollen Rechner dauern. */
const drawn = async (P) => {
  const n = await P.eval("window.frames_");
  await P.until(`window.frames_ > ${n + 2}`, 8000);
};
/** Das Kampfprotokoll: { Runde: Zeilen }. */
async function book(P) {
  await P.eval(`document.querySelector(".h-panel")?.dataset.k == "log" && document.querySelector(".h-panel").offsetParent || UI.toggle("log"); 0`);
  await P.until(`document.querySelector(".h-panel")?.dataset.k == "log"`, 5000);
  await drawn(P);
  const l = await P.eval(`[...document.querySelectorAll(".h-panel .scroll h4, .h-panel .scroll li")].map((e) => [e.tagName == "H4", e.innerText.replace(/\\s+/g, " ").trim()])`),
    o = {};
  let rd = "";
  for (const [h, t] of l) {
    if (h) {
      rd = t.replace(/\D/g, "");
      assert.ok(rd && !o[rd], "jede Runde steht einmal da: " + t);
      o[rd] = [];
    } else o[rd].push(t);
  }
  await P.eval(`UI.back(); 0`);
  return o;
}
/** Steht alles aus dem alten Buch noch im neuen? Zur jüngsten Runde des alten kommt meist noch etwas hinzu. */
const holds = (now, was, m) => {
  for (const rd in was) assert.deepEqual(now[rd]?.slice(0, was[rd].length), was[rd], `${m} (Runde ${rd})`);
  assert.ok(lines(now) > lines(was), m + ": es ist etwas hinzugekommen");
};
const lines = (o) => Object.values(o).flat().length;
const reload = async (P) => {
  await sleep(350); // so lange sammelt das Spiel Änderungen, bevor es speichert
  await P.open("view=2d", { keep: true });
  await P.eval("App.resume(); 0");
};
const spot = `(() => { const s = View.cam.state(); return [s.x, s.z] })()`,
  near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

scene("Zu zweit im Nebel: Blick und Protokoll gehören der eigenen Seite, auch nach dem Neuladen", { w: 1366, h: 768 }, async (P) => {
  const D = split(P),
    place = [0, 1, 2].map((p) => ({ eval: (s) => D.seat(p, s), until: (s, ms) => D.until(p, s, ms) })),
    books = async () => [null, await book(place[1]), await book(place[2])],
    look = (p) => D.seat(p, `(({ x, z, k }) => [x, z, k])(View.cam.state())`);
  await P.open(`quick=k1&mode=hot&view=2d&opt=${q({ seed: 5, fog: 1, wx: 0 })}`);
  await D.sit();
  // Zwei Blicke, in die jeweils alle eigenen Truppen passen (sonst rückt die Kamera ihnen nach), und zwei stille Runden: Was die andere
  // Seite mit ihrer Kamera treibt, verrückt die eigene nicht
  for (const [p, n] of [[1, 1], [2, 3]]) {
    await D.menu(p);
    await D.press(p, "seat:out");
    for (let i = 1; i < n; i++) await D.do(p, "go"); // Die Liste bleibt dafür offen
    await D.back(p);
  }
  await D.ready(1);
  await D.ready(2);
  await D.skim();
  const own = [null, await look(1), await look(2)];
  assert.ok(own[1][2] > own[2][2] * 1.3 && near(own[1], own[2]) > 3, "zwei verschiedene Blicke: " + JSON.stringify(own));
  await D.ready(1);
  await D.seat(2, "View.cam.to(1, 1, { ms: 0 }); 0");
  await sleep(200);
  assert.deepEqual(await look(1), own[1], "Seite 1 schaut noch dorthin, wo sie war");
  await D.ready(2);
  await D.skim();
  for (const p of [1, 2]) await D.until(p, "!View.cam.busy");
  assert.ok(near(await look(1), own[1]) < 0.3, `Seite 1 nach der Runde: ${await look(1)} statt ${own[1]}`);
  for (const p of [1, 2]) assert.ok(Math.abs((await look(p))[2] / own[p][2] - 1) < 0.01, `Seite ${p} behält ihre Nähe`);
  // Zwei Runden mit Gefechten: Jede Seite führt ihr eigenes Buch
  for (let i = 0; i < 2; i++) await D.round();
  const seen = await books();
  for (const p of [1, 2]) assert.ok(seen[p][3] && seen[p][4] && lines(seen[p]) > 6, "jede Seite hat beide Runden in ihrem Buch: " + JSON.stringify(seen[p]));
  assert.notDeepEqual(seen[1][4], seen[2][4], "im Nebel sieht nicht jeder dasselbe");
  // Fenster zu, während die fünfte Runde in den Hälften läuft: Zu Ende gesehen hat sie niemand, im Buch steht sie trotzdem
  for (const p of [1, 2]) await D.seat(p, "Game.advise(1); 0");
  await D.ready(1);
  await D.ready(2);
  for (const p of [1, 2]) await D.until(p, `Game.phase == "play"`);
  await reload(P);
  await D.sit();
  const one = await books();
  for (const p of [1, 2]) holds(one[p], seen[p], `Seite ${p} findet ihr Buch wieder`);
  assert.ok(one[1][5] && one[2][5], "samt der Runde, die keiner zu Ende gesehen hat");
  // … und wer will, sieht sie sich noch einmal an, während die andere Seite plant. Die Musik gehört beiden, sie macht das nicht mit
  await D.seat(1, `window.EV = []; Game.on("ev", (e) => void EV.push(e.e)); 0`);
  await P.eval(`(() => { window.STING = []; const { sting } = Score; Score.sting = (n) => (STING.push(n), sting(n)) })()`);
  await D.menu(1);
  await D.press(1, "panel:log");
  await D.press(1, "again");
  await D.until(1, `Game.phase == "play" && Game.encore`, 5000);
  assert.equal(await D.seat(2, "Game.phase"), "plan");
  await D.until(1, `EV.includes("phase")`, 10000); // Dazu gehört sonst ein Akzent
  await D.until(1, `(Game.phase == "play" && Game.skip(2), Game.phase == "plan")`);
  assert.ok((await D.seat(1, "EV.length")) > 3, "die letzte Runde wird vorgeführt");
  assert.deepEqual(await P.eval("STING"), []);
  // Seite 1 ist schon fertig, dann noch einmal zu: Beide Bücher sind vollständig, auch eine Runde weiter
  await D.seat(1, "Game.advise(1); 0");
  await D.ready(1);
  await reload(P);
  await D.sit();
  assert.deepEqual(await books(), one);
  await D.round();
  const two = await books();
  for (const p of [1, 2]) holds(two[p], one[p], `Seite ${p}, eine Runde weiter`);
});

scene("Gegen die KI: Protokoll nach dem Neuladen vollständig, letzte Runde noch einmal ansehen", {}, async (P) => {
  await P.open("quick=k1");
  await P.plan();
  await P.eval(`UI.toggle("log"); 0`);
  await drawn(P);
  assert.equal(await P.eval(`!!document.querySelector("[data-a=again]")`), false, "vor der ersten Runde gibt es nichts anzusehen");
  await P.eval("UI.back(); 0");
  for (let i = 0; i < 3; i++) await P.round();
  const a = await book(P);
  assert.ok(a[1] && a[2] && a[3] && lines(a) > 8, JSON.stringify(a));
  await P.eval("Game.advise(1); 0");
  await sleep(350);
  const l = await P.eval("JSON.stringify(Game.l)");
  await P.open("", { keep: true });
  await P.eval("App.resume(); 0");
  await P.plan();
  assert.deepEqual(await book(P), a);
  // Der Knopf im Protokoll
  await P.eval(`UI.toggle("log"); 0`);
  await sleep(400);
  assert.equal(await P.text("[data-a=again]"), "Watch round 3 again");
  await P.eval(`window.PH = []; window.EV = 0; Game.on("phase", (k) => void PH.push(k)); Game.on("ev", () => void EV++); 0`);
  await P.click("[data-a=again]");
  await P.until(`Game.phase == "play" && EV > 0`, 8000);
  assert.equal(await P.eval("Game.encore"), true);
  assert.equal(await P.eval(`!!document.querySelector(".h-panel")?.offsetParent`), false, "die Tafel macht dem Schlachtfeld Platz");
  await sleep(600);
  await P.page.key(" "); // vorspulen wie sonst auch
  await P.eval("Game.skip(2); 0");
  await P.plan();
  assert.deepEqual(await P.eval("PH"), ["play", "plan"]);
  assert.equal(await P.eval("JSON.stringify(Game.l)"), l, "die Befehle liegen noch auf dem Tisch");
  assert.equal(await P.eval("Game.S.rd"), 4);
  assert.deepEqual(await book(P), a, "nichts steht doppelt im Buch");
  // Danach geht es ganz normal weiter
  await sleep(1000);
  await P.round();
  assert.equal(await P.eval("Game.S.rd"), 5);
  holds(await book(P), a, "die Runden davor stehen noch da");
});

scene("Fenster zu, während die entscheidende Runde läuft: Das Gefecht wird zu Ende gespielt und zählt genau einmal", {}, async (P) => {
  await P.open(`quick=k1&view=2d&opt=${q({ limit: 1 })}`);
  await P.plan();
  await P.eval("Game.advise(1); Game.end(); 0");
  await P.until(`Game.phase == "play" && Game.S.over > 0`);
  await P.open("view=2d", { keep: true });
  assert.equal(await P.eval("Save.prof.stat.games"), 0, "noch nicht verbucht");
  await P.click("[data-k=resume]");
  await P.plan();
  assert.ok(await P.eval("Game.l.length"), "die Befehle sind noch da");
  assert.equal(await P.eval("Game.S.over"), 0);
  await sleep(400);
  await P.eval("Game.end(); 0");
  await P.until(`Game.phase == "play"`);
  await P.eval("Game.skip(2); 0");
  await P.until(`Menu.page == "result"`, 15000);
  assert.deepEqual(await P.eval("[Save.prof.stat.games, !!Save.game()]"), [1, false]);
  // Wer jetzt noch einmal lädt, findet kein halbes Gefecht mehr vor
  await P.open("view=2d", { keep: true });
  assert.deepEqual(await P.eval(`[Save.prof.stat.games, App.can().resume]`), [1, false]);
});

scene("Wiederholung: Aus der Pause führt der Weg zurück zum Bericht, nicht zu einem neuen Gefecht", {}, async (P) => {
  await P.open(`quick=k1&view=2d&opt=${q({ limit: 2 })}`);
  await P.plan();
  await P.round();
  await P.eval("Game.advise(1); Game.end(); Game.skip(2); 0");
  await P.until(`Game.phase == "over" || (Game.skip(2), 0)`);
  await P.until(`Menu.page == "result"`, 15000);
  await sleep(700);
  const sum = async () => (await P.text(".m-course")) + (await P.text(".m-sum")),
    was = await sum();
  assert.ok(was.length > 40);
  await P.click("[data-k=replay]");
  await P.until(`Game.mode == "replay" && Game.phase == "play"`);
  // Auch wer nur zusieht, soll die Tasten kennen: Sie stehen auf den Knöpfen, und sie tun, was darauf steht
  const knob = (a) => `document.querySelector('.h-act [data-a="${a}"]')`;
  await P.until(`!!${knob("rate")}`, 3000);
  assert.deepEqual(await P.eval(`[...document.querySelectorAll(".h-act button")].map((b) => [b.dataset.a, b.querySelector("kbd")?.textContent])`), [["pause", "P"], ["rate", "R"], ["skip", "X"], ["skipall", "Shift X"]]);
  const speed = await P.eval("Game.rate");
  await P.page.key("r");
  await P.until(`Game.rate != ${speed} && ${knob("rate")}.textContent.startsWith(Game.rate + "×")`, 2000);
  await P.page.key("p");
  await P.until(`Game.pause && ${knob("pause")}.getAttribute("aria-label") == "Resume"`, 2000);
  await P.page.key("p");
  await P.until("!Game.pause", 2000);
  await sleep(700);
  await P.page.key("Escape");
  await P.until(`Menu.page == "pause"`);
  await sleep(400);
  assert.deepEqual(await P.eval(`[...document.querySelectorAll(".m-page nav button")].map((e) => e.dataset.k)`), ["resume", "manual", "settings", "report"]);
  assert.equal(await P.eval("Game.V.rd + '/' + Game.S.rd"), "1/2", "gezeigt wird Runde 1, gerechnet ist sie schon");
  assert.match(await P.text(".m-note-sheet .dim"), /^Round 1\./, "die Pause nennt die gezeigte Runde");
  await P.click("[data-k=report]");
  await P.until(`Menu.page == "result"`, 6000);
  await sleep(500);
  assert.equal(await sum(), was, "derselbe Bericht");
  assert.equal(await P.eval("Save.prof.stat.games"), 1, "die Wiederholung zählt nicht");
});

scene("Fernpartie: Fenster zu, während die entscheidende Runde läuft. Der Brief liegt noch da, das Ergebnis zählt", { n: 2 }, async (A, B) => {
  const put = (P, sel, t) =>
      P.eval(`(() => { const e = document.querySelector("${sel}"); e.focus(); e.value = ${JSON.stringify(t)}; e.dispatchEvent(new Event("input", { bubbles: true })) })()`),
    own = async (P) => (await P.until(`document.querySelector("#letter #l-out")?.value`, 15000), P.eval(`document.querySelector("#letter #l-out").value`));
  await Promise.all([A.open("view=2d"), B.open("view=2d")]);
  for (const k of ["online", "setup", "map-k1", "start"]) await A.click(`[data-k=${k}]`);
  await A.until(`document.querySelector("#m-out")?.value`, 15000);
  const invite = await A.eval(`document.querySelector("#m-out").value`);
  await A.click("[data-k=begin]");
  await A.plan();
  await B.click("[data-k=online]");
  await B.until(`!!document.querySelector("#m-in")`, 5000);
  await put(B, "#m-in", invite);
  await B.click("[data-k=accept]");
  await B.plan();
  // Bei beiden entscheidet schon die erste Runde. Der versiegelte Zug ist im selben Augenblick gesichert:
  // Wer das Fenster gleich danach schließt, darf nicht noch einmal anders planen
  const sealed = await Promise.all([A, B].map((P) => P.eval(`(async () => {
    Game.S.opt.limit = 1;
    Game.advise(1);
    const l = JSON.stringify(Game.l), n = Game.l.length;
    Game.end();
    await new Promise((r) => setTimeout(r));
    const s = localStorage["tidewar-net"], { sent } = Save.nets()[0].net;
    return { n, rd: sent && sent.rd, same: !!sent && JSON.stringify(sent.l) == l, code: !!sent && s.includes(sent.code) };
  })()`)));
  assert.ok(sealed[0].n > 3, "wer zieht, hat Befehle: " + sealed[0].n);
  for (const s of sealed) assert.deepEqual(s, { n: s.n, rd: 1, same: true, code: true });
  const [a, b] = [await own(A), await own(B)];
  await A.click("#letter [data-a=copy]");
  await put(A, "#l-in", b);
  await A.until(`Game.phase == "play" && Game.S.over > 0`, 15000);
  await sleep(300);
  await A.open("view=2d", { keep: true });
  assert.deepEqual(await A.eval("[Save.nets().length, Save.prof.stat.games]"), [1, 0], "die Partie ist noch da");
  await A.eval("App.resume(Save.nets()[0].net.id); 0");
  // Beide Briefe sind da: Ein Klick, und die Runde läuft noch einmal
  await A.until(`!!document.querySelector("#letter .l-here") || Game.phase == "play"`, 15000);
  if (await A.eval(`!!document.querySelector("#letter [type=submit]")`)) await A.click("#letter [type=submit]");
  await A.until(`Game.phase == "play" || Game.phase == "over"`);
  await A.eval("Game.skip(2); 0");
  await A.until(`Menu.page == "result"`, 20000);
  assert.deepEqual(await A.eval("[Save.nets().length, Save.prof.stat.games]"), [0, 1]);
  // Die Gegenseite kommt mit demselben Brief zum selben Ende
  await B.click("#letter [data-a=copy]");
  await put(B, "#l-in", a);
  await B.until(`Game.phase == "play"`, 15000);
  await B.eval("Game.skip(2); 0");
  await B.until(`Menu.page == "result"`, 20000);
  assert.equal(await A.eval("Game.S.over"), await B.eval("Game.S.over"));
});

scene("Zu zweit im Nebel: Fahrspuren verraten der anderen Seite nichts", { w: 1366, h: 768 }, async (P) => {
  const D = split(P);
  await P.open("quick=k1");
  await P.plan();
  // Ein Panzer von Seite 1 mit freier Fahrt, von Seite 2 aus nicht zu sehen
  const tank = await P.eval(`(() => {
    const S = Sim.create(Gen.list.find((m) => m.id == "k1").make(), { fog: 1, wx: 0, drops: 0, tide: 0, seed: 5 });
    S.U.length = 0;
    const open = S.G.filter((t) => t.t == "."),
      room = (t) => open.filter((w) => Hex.dist(w, t) < 5).length,
      at = open.filter((t) => t.c < S.W / 3 && t.c > 3).sort((a, b) => room(b) - room(a))[0],
      add = (k, p, t) => { const u = Sim.unit(S, { k, p, c: t.c, r: t.r }); S.U.push(u); return u; },
      id = add("K", 1, at).id;
    add("T", 2, open.reduce((a, b) => (b.c > a.c ? b : a)));
    Rules.touch(S);
    Game.start({ mode: "hot", S, name: "Probe", link: Split.open() });
    return id;
  })()`);
  await D.sit();
  const [c, r] = await D.seat(1, `(() => {
    const S = Game.S;
    Game.pickUnit(Rules.byId(S, ${tank}));
    const [i, w] = [...Game.sel.go].filter(([, w]) => w.length && w.every(([c, r]) => Rules.tile(S, c, r).t == ".")).sort((a, b) => b[1].length - a[1].length)[0];
    Game.click(S.G[i].c, S.G[i].r);
    return w[w.length >> 1];
  })()`);
  await D.ready(1);
  await D.ready(2);
  await D.plan(2); // in Ruhe zusehen: Spuren entstehen beim Fahren
  const marks = async (p) => {
    await D.seat(p, `View.cam.to(${c}, ${r}, { ms: 0, zoom: 2.4 }); 0`);
    await sleep(500);
    return D.seat(p, "Fx.stats.marks");
  };
  const mine = await marks(1);
  assert.ok(mine > 3, "Seite 1 sieht die eigene Spur: " + mine);
  assert.equal(await marks(2), 0, "Seite 2 sieht dort nichts");
  assert.equal(await D.seat(2, `Rules.sees(Game.S, 2, ${c}, ${r})`), false);
});

scene("Gegnerische Reichweite erscheint und verschwindet sofort, ohne dass jemand den Zeiger bewegt", {}, async (P) => {
  await P.open("quick=k1");
  await P.plan();
  await P.eval(`(() => { const f = View.marks; window.M = null; View.marks = (m) => ((M = m), f(m)); })()`);
  await sleep(1500);
  const on = `!!M && M.areas.some((a) => /^danger/.test(a.kind))`;
  await P.eval("M = null; 0");
  await P.page.key("g");
  await P.until(on, 1500);
  await P.page.key("g");
  await P.until(`!!M && !(${on})`, 1500);
});
