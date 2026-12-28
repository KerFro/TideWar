// Das ganze Spiel im echten Browser: Menüs, Partien, Speichern, Fernpartie, Handy, 2D-Ersatz.
// Jedes Szenario hat seinen eigenen Browser und bedient das Spiel wie ein Mensch (Klicks, Tasten, Finger).
//   node --test tests/e2e.test.mjs                         alle
//   node --test --test-name-pattern="Handy" tests/e2e.test.mjs   nur eins
import { describe } from "node:test";
import assert from "node:assert/strict";
import { sleep } from "./lib/chrome.mjs";
import { CANVAS, MOVER, scene } from "./lib/player.mjs";
import { split } from "./lib/split.mjs";

describe("Ganzes Spiel", { concurrency: +(process.env.E2E || 4) }, () => {
  scene("Titel: startet ohne Fehler, Menü mit Maus und Tastatur", {}, async (P) => {
    await P.open();
    assert.equal(await P.menu(), "title");
    const [m, s] = await P.bright();
    assert.ok(m > 12 && s > 6, `Titelbild ist zu sehen (Helligkeit ${m.toFixed(0)}, Streuung ${s.toFixed(0)})`);
    for (const k of ["campaign", "skirmish", "hotseat", "online", "manual", "settings", "credits"]) {
      await P.click(`[data-k=${k}]`);
      await P.until(`Menu.page == "${k}"`, 5000);
      await sleep(250);
      await P.page.key("Escape");
      await P.until(`Menu.page == "title"`, 5000);
    }
    // Nur mit der Tastatur
    await P.eval(`document.querySelector("[data-k=campaign]").focus()`);
    await P.page.key("ArrowDown");
    await P.page.key("Enter");
    await P.until(`Menu.page == "skirmish"`, 5000);
  });

  scene("Gefecht über das Menü: Befehl geben, zurücknehmen, Runde zusehen", {}, async (P) => {
    await P.open("", { confirm: true });
    await P.click("[data-k=skirmish]");
    await P.click("[data-k=map-k2]");
    await P.click("[data-k=start]");
    // Auftakt: Name der Karte im Bild, Instrumente weg; ein Druck kürzt ihn ab
    await P.until("Cinema.opening", 20000);
    assert.equal(await P.text(".k-place b"), await P.eval("Game.info.name"));
    assert.ok(await P.eval(`document.querySelector("#hud").classList.contains("h-staged")`), "Instrumente treten zurück");
    await P.page.key("d");
    await P.until("!Cinema.opening", 3000);
    await P.plan();
    assert.ok(!(await P.eval(`document.querySelector("#hud").classList.contains("h-staged")`)), "Instrumente sind wieder da");
    await sleep(900);
    const u = await P.eval(MOVER);
    assert.ok(u, "eine Einheit kann ziehen");
    await P.hex(u.c, u.r);
    assert.equal(await P.eval("Game.sel && Game.sel.u && Game.sel.u.id"), u.id, "Einheit ausgewählt");
    await P.hex(...u.to);
    assert.equal(await P.eval("Game.l.length"), 1, "ein Befehl erteilt");
    await P.click("[data-a=undo]");
    assert.equal(await P.eval("Game.l.length"), 0, "zurückgenommen");
    await P.click("[data-a=redo]");
    assert.equal(await P.eval("Game.l.length"), 1, "wiederhergestellt");
    await P.click("[data-a=end]"); // fragt nach, weil noch Einheiten ohne Befehl sind
    await sleep(300);
    if ((await P.eval("Game.phase")) == "plan") await P.click("[data-a=endnow]");
    await P.until(`Game.phase == "play"`, 10000);
    await P.until(`Game.phase == "plan"`, 60000);
    assert.equal(await P.eval("Game.S.rd"), 2);
    for (let i = 0; i < 3; i++) await P.round(i == 1 ? 1500 : 0);
  });

  scene("Pause, Einstellungen und Güte wirken sofort", {}, async (P) => {
    await P.open("quick=k1");
    await P.page.key("Escape");
    await P.until(`Menu.page == "pause"`, 5000);
    await P.click("[data-k=settings]");
    await P.until(`Menu.page == "settings"`, 5000);
    // Jeden Schalter und jede Auswahl einmal durchklicken
    const n = await P.eval(`(() => { const l = [...document.querySelectorAll(".m-opts button")]; l.forEach((b) => b.click()); return l.length })()`);
    assert.ok(n > 20, n + " Schalter");
    await P.click("[data-k=defaults]");
    await P.page.key("Escape");
    await P.until(`Menu.page == "pause"`, 5000);
    await P.page.key("Escape");
    await P.until(`!Menu.page`, 5000);
    await P.eval(`Save.set("hints", false); Save.set("confirm", false); 0`);
    for (const g of ["low", "mid", "high", "ultra"]) {
      await P.eval(`Save.set("gfx", "${g}"); 0`);
      await P.until(`GL.level == "${g}"`, 30000); // Sie wird nebenher übersetzt
      const [m, s] = await P.bright();
      assert.ok(m > 12 && s > 6, `Güte ${g}: Helligkeit ${m.toFixed(0)}, Streuung ${s.toFixed(0)}`);
    }
    await P.round(600);
  });

  scene("Mission: Einsatzbefehl, Gespräche, Kampf bis zur Auswertung", {}, async (P) => {
    await P.open();
    await P.click("[data-k=campaign]");
    await P.click("[data-k=orders]");
    await P.click("[data-k=start]");
    await P.plan();
    const id = await P.eval("Game.S.mis.id || Game.mis");
    assert.ok(id);
    for (let i = 0; i < 60 && (await P.eval("Game.phase")) != "over"; i++) await P.round(i == 1 ? 1200 : 0);
    assert.equal(await P.eval("Game.phase"), "over");
    await P.until(`Menu.page == "result"`, 30000);
    // Schlussworte durchklicken, bis die Auswertung steht
    for (let i = 0; i < 12 && (await P.eval(`!!document.querySelector("[data-k=more]")`)); i++) {
      await P.eval(`document.querySelector("[data-k=more]")?.click()`);
      await sleep(250);
    }
    const won = await P.eval("Game.S.over == Game.me"),
      done = await P.eval("Object.keys(Save.prof.camp.done).length");
    assert.equal(done, won ? 1 : 0, "Fortschritt gespeichert");
    await sleep(500);
    assert.ok((await P.text(".m-page, #menu")).length > 40, "Auswertung hat Inhalt");
  });

  scene("Auftakt: Die Kamera zeigt, wovon die Rede ist, und kehrt dann zu den eigenen Truppen zurück", {}, async (P) => {
    await P.open("view=2d");
    const seen = `(() => { const l = Game.S.U.filter((u) => u.p == Game.me && u.in == null).map((u) => View.project(u.c, u.r)); return l.filter((q) => q && q[0] > 20 && q[0] < innerWidth - 20 && q[1] > 60 && q[1] < innerHeight - 60).length / l.length })()`;
    for (const id of ["causeway", "landing", "kestrel"]) {
      await P.eval(`App.mission("${id}"); 0`);
      await P.until(`Game.S && Game.S.mis.id == "${id}" && UI.state == "say"`, 15000);
      let far = 1;
      for (let i = 0; i < 9 && (await P.eval("UI.state")) == "say"; i++) {
        await sleep(150);
        await P.until("!View.cam.busy", 20000);
        far = Math.min(far, await P.eval(seen));
        await P.eval("UI.advance(); 0");
      }
      await P.until(`Game.phase == "plan" && !UI.modal`, 8000);
      await sleep(100);
      await P.until("!View.cam.busy", 20000);
      const now = await P.eval(seen);
      assert.ok(now >= 0.6, `${id}: Nach dem Gespräch sind nur ${now} der eigenen Truppen im Bild`);
      assert.ok(far < now, `${id}: Während des Gesprächs hat die Kamera nichts anderes gezeigt (${far}, ${now})`);
    }
    // Wer während des Gesprächs selbst schaut, behält seinen Blick
    await P.eval(`App.mission("landing"); 0`);
    await P.until(`Game.S.mis.id == "landing" && UI.state == "say"`, 15000);
    for (let i = 0; i < 9 && (await P.eval("UI.state")) == "say"; i++) {
      await sleep(150);
      await P.until("!View.cam.busy", 20000);
      await P.eval("View.cam.pan(-40, 0); window.at_ = View.cam.state(); UI.advance(); 0");
    }
    await P.until(`Game.phase == "plan" && !UI.modal`, 8000);
    await sleep(1300);
    const [a, b] = await P.eval("[View.cam.state(), window.at_].map((s) => [s.x, s.z].map((v) => +v.toFixed(2)))");
    assert.deepEqual(a, b, "Die Kamera nimmt dem Spieler seinen Blick weg");
  });
  scene("Zwei Spieler an einem Bildschirm mit Nebel: niemand erfährt, was nur der andere weiß", { w: 1366, h: 768 }, async (P) => {
    const D = split(P);
    await P.open(`gfx=low&quick=k1&mode=hot&opt=${encodeURIComponent('{"seed":5,"fog":1}')}`);
    await P.eval(`Save.set("speed", 3); 0`);
    // Der Tisch darunter zeigt alles. Solange die Hälften über ihm liegen, darf er nirgends durchscheinen, auch nicht an der Naht
    await D.loaded();
    assert.equal(await D.bare(), 0, "beim Platznehmen");
    await D.sit();
    assert.equal(await D.bare(), 0, "beim Planen");
    await P.eval(`document.querySelector(".s-p2").style.opacity = 0.96; 0`);
    assert.ok((await D.bare()) > 4e5, "Gegenprobe: Selbst ein Hauch fällt auf");
    await P.eval(`document.querySelector(".s-p2").style.opacity = ""; 0`);
    await D.guard();
    let hidden = 0;
    for (let rd = 1; rd < 6; rd++) {
      assert.deepEqual([await P.eval("Game.viewer"), await D.seat(1, "Game.viewer"), await D.seat(2, "Game.viewer")], [0, 1, 2]);
      for (const p of [1, 2]) hidden += await D.seat(p, "POKE()");
      for (const p of [1, 2]) await D.seat(p, "Game.advise(1); 0");
      assert.deepEqual(await D.seat(1, "Game.l.filter((q) => q.u != null && Rules.byId(Game.S, q.u).p != 1)"), []);
      await D.ready(1);
      await D.ready(2);
      // Auch die Runde läuft in den Hälften, jede aus der Sicht ihrer Seite. Zweimal läuft sie bis zum Ende, sonst wird vorgespult
      for (const p of [1, 2]) await D.until(p, `(Game.phase == "play" || Game.S.rd > ${rd}) && (UI.toggle("log"), true)`);
      if (rd == 3) assert.equal(await D.bare(), 0, "während der Runde");
      await (rd > 3 ? D.plan(rd + 1) : D.skim());
      await D.same("nach Runde " + rd);
    }
    const [bad, read] = await D.leaks();
    assert.deepEqual(bad, []);
    assert.ok(hidden > 50 && read > 2000, `geprüft: ${hidden} verborgene Einheiten, ${read} Nennungen`);
  });

  scene("Fernpartie per Brief: Einladung und Briefe zwischen zwei Rechnern", { n: 2 }, async (A, B) => {
    await Promise.all([A.open("gfx=low"), B.open("gfx=low")]);
    await A.click("[data-k=online]");
    await A.click("[data-k=setup]");
    await A.click("[data-k=map-k1]");
    await A.click("[data-k=start]");
    const invite = await A.until(`document.querySelector("#m-out")?.value`, 15000);
    await A.click("[data-k=begin]");
    await A.plan();
    await B.click("[data-k=online]");
    await B.eval(`(() => { const t = document.querySelector("#m-in"); t.focus(); t.value = ${JSON.stringify("Lust auf eine Runde? " + invite)}; t.dispatchEvent(new Event("input", { bubbles: true })) })()`);
    await sleep(400);
    if (await B.eval(`!!document.querySelector("[data-k=read]")`)) await B.click("[data-k=read]");
    await B.click("[data-k=accept]");
    await B.plan();
    const print = `JSON.stringify([Game.S.rd, Game.S.fund, Game.S.U.map((u) => [u.id, u.hp, u.c, u.r])])`,
      same = async () => assert.equal(await A.eval(print), await B.eval(print), "beide sehen dieselbe Lage"),
      seal = (P) => P.eval("Game.advise(1); Game.end(); 0"),
      own = (P) => P.until(`document.querySelector("#letter #l-out")?.value`, 15000),
      read = (P, t) => P.eval(`(() => { const t = document.querySelector("#l-in"); t.value = ${JSON.stringify(t)}; t.dispatchEvent(new Event("input", { bubbles: true })) })()`),
      next = async (P, rd) => {
        await P.until(`Game.phase == "play" || Game.S.rd >= ${rd}`);
        await P.eval("Game.skip(2); 0");
        await P.until(`Game.phase == "plan" && Game.S.rd == ${rd}`);
      };
    // Runde 1: Beide schicken ihren Brief und fügen den anderen ein, er öffnet sich von selbst
    await same();
    await Promise.all([seal(A), seal(B)]);
    let [a, b] = await Promise.all([own(A), own(B)]);
    assert.notEqual(a, b);
    await read(A, a);
    await A.click("#letter [type=submit]");
    assert.ok((await A.text("#letter .l-err")).length > 10, "eigener Brief: verständliche Meldung");
    await Promise.all([A, B].map((P) => P.click("#letter [data-a=copy]")));
    await Promise.all([read(A, b), read(B, a)]);
    await Promise.all([next(A, 2), next(B, 2)]);
    await same();
    // Runde 2: As Brief kommt als Link, während B noch plant. B muss den eigenen erst abschicken
    await seal(A);
    a = await own(A);
    await A.click("#letter [data-a=copy]");
    await B.eval(`location.hash = ${JSON.stringify(a.split("#")[1])}; 0`);
    await B.until(`/letter is here/.test(document.querySelector(".h-toast")?.textContent)`, 5000);
    assert.equal(await B.eval("Game.phase + location.hash"), "plan");
    await seal(B);
    b = await own(B);
    assert.ok(await B.eval(`!!document.querySelector("#letter .l-here") && !document.querySelector("#l-in")`), "beide Briefe sind da");
    // Seite neu geladen: Es fehlt weiter nur der eigene Klick
    await sleep(500);
    await B.open();
    await B.click("[data-k=online]");
    assert.match(await B.text(".m-running"), /Your orders are sealed/);
    await B.click(".m-running [data-do=resume]");
    assert.equal(await own(B), b, "derselbe Brief");
    await B.click("#letter [data-a=copy]");
    await B.click("#letter [type=submit]");
    await read(A, b);
    await Promise.all([next(A, 3), next(B, 3)]);
    await same();
    // Runde 3: Ein Brief von vorhin wird abgelehnt. Wer den neuen einfügt, bevor der eigene hinaus ist, bleibt auf dem Bogen
    await Promise.all([seal(A), seal(B)]);
    const old = b;
    [a, b] = await Promise.all([own(A), own(B)]);
    await read(A, old);
    await A.click("#letter [type=submit]");
    assert.match(await A.text("#letter .l-err"), /round 2/);
    await read(A, b);
    assert.ok(await A.eval(`!!document.querySelector("#letter .l-here") && Game.S.rd == 3`));
    await A.click("#letter [data-a=copy]");
    await A.click("#letter [type=submit]");
    await B.click("#letter [data-a=copy]");
    await read(B, a);
    await Promise.all([next(A, 4), next(B, 4)]);
    await same();
    // Der letzte Brief lässt sich aus dem Pausenmenü noch einmal kopieren
    await A.page.key("Escape");
    await A.until(`Menu.page == "pause"`, 5000);
    assert.match(await A.text(".m-page nav"), /Copy the letter for round 3/);
  });

  scene("Einladung als Link: ansehen, annehmen, fortsetzen; auch der Gastgeber verliert nichts", { n: 2 }, async (A, B) => {
    const go = async (P, h) => {
      await P.page.goto("about:blank");
      await P.page.goto(A.url + "?mute&view=2d#" + h);
      await P.until(`document.querySelector("#boot.bad") || (window.frames_ > 3 && document.querySelector("#boot.off"))`);
      assert.equal(await P.eval(`document.querySelector("#boot.bad")?.textContent || ""`), "");
      await P.eval(`Save.set("hints", false); Save.set("confirm", false); 0`);
    };
    // Der Gastgeber kopiert die Einladung und macht das Fenster zu, bevor er plant
    await A.open("view=2d");
    await A.click("[data-k=online]");
    await A.click("[data-k=setup]");
    await A.click("[data-k=map-k1]");
    await A.click("[data-do=me][data-v='2']"); // er greift zuerst an, der Eingeladene zieht
    await A.click("[data-k=start]");
    const h = (await A.until(`document.querySelector("#m-out")?.value`, 15000)).split("#")[1];
    await A.click("[data-k=copy]");
    await A.open("view=2d");
    await A.click("[data-k=online]");
    assert.match(await A.text(".m-running"), /Round 1, you command Cinder[^]*Copy the invitation/);
    // Öffnet er versehentlich den eigenen Link, spielt er nicht plötzlich die Gegenseite
    await go(A, h);
    await A.until(`Game.phase == "plan" && Game.mode == "net"`, 15000);
    assert.equal(await A.eval("Game.me"), 2);
    // Der Eingeladene sieht erst, worum es geht
    await go(B, h);
    await B.until(`Menu.page == "online"`, 5000);
    assert.match(await B.text(".m-letter"), /You command[^]*Meridian[^]*They command[^]*Cinder[^]*Accept and start/);
    assert.equal(await B.eval("Save.nets().length"), 0);
    await B.click("[data-k=accept]");
    await B.until(`Game.phase == "plan" && Game.mode == "net"`, 15000);
    assert.equal(await B.eval("Game.me"), 1);
    await B.eval("Game.advise(); 0");
    const n = await B.eval("Game.l.length");
    assert.ok(n > 3);
    await sleep(500);
    // Derselbe Link noch einmal, als Adresse und eingefügt: Die Partie geht weiter, statt von vorn zu beginnen
    await go(B, h);
    await B.until(`Game.phase == "plan" && Game.mode == "net"`, 15000);
    assert.equal(await B.eval("Game.l.length"), n);
    await B.eval(`App.leave(); Menu.open("online", { code: ${JSON.stringify(h)} }); 0`);
    await B.click("[data-k=accept]");
    await B.until(`Game.phase == "plan" && Game.mode == "net"`, 15000);
    assert.equal(await B.eval("Game.l.length"), n);
    // Unlesbares und Fremdes in der Adresse: Titelbild und eine verständliche Meldung
    for (const x of ["TW3%", "TW3Iabcdef.AAAA", "TW3Oabc123.%E0%A4%A", await B.eval(`Net.letter("zzzzzz", Sim.create(Maps.classic(0), {}), 1, [])`)]) {
      await go(B, x);
      await B.until(`Menu.page == "title" && document.querySelector(".h-toast")?.textContent.length > 10`, 5000);
    }
  });

  scene("Adresse mit fremden Regeln: nichts davon wird ausgeführt", {}, async (P) => {
    const bad = `"><img src=x onerror="window.pwned=1">`,
      opt = { mode: "domination", goal: bad, limit: bad, dawn: bad, wx0: bad, ban: bad, co: [bad, "holt"], fund: [bad, 1], tides: { intro: [[bad, 2]], loop: [] }, mis: { id: bad, obj: [{ t: bad, st: "open", of: bad }] } };
    await P.open("view=2d&quick=k1&opt=" + encodeURIComponent(JSON.stringify(opt)));
    await P.until(`Game.phase == "plan"`, 15000);
    await P.eval(`document.querySelector("#hud [data-a=log]")?.click(); Menu.open("pause"); 0`);
    await sleep(600);
    assert.deepEqual(await P.eval("[window.pwned || 0, Game.S.opt.mode, Game.S.opt.goal, Game.S.mis]"), [0, "domination", 60, null]);
    for (const q of ["quick=gibtsnicht", "mission=gibtsnicht", "quick=k1&opt={kaputt"]) {
      await P.open("view=2d&" + q);
      assert.equal(await P.menu(), "title", q);
    }
    // Dasselbe in einer Einladung, die jemand von Hand gebaut hat: Sie wird abgelehnt, nichts wird angelegt
    const invite = (o) =>
      P.eval(`(() => { const t = Sim.tame; Sim.tame = (o) => o; return Net.host({ map: "k1", me: 1, name: ${JSON.stringify(bad)}, opt: ${JSON.stringify(o)} }, "letter").then((r) => ((Sim.tame = t), r.code)) })()`);
    await P.eval(`location.hash = ${JSON.stringify(await invite(opt))}; 0`);
    await P.until(`/another version/.test(document.body.textContent)`, 5000);
    assert.deepEqual(await P.eval("[window.pwned || 0, Menu.page, Save.nets().length]"), [0, "title", 0]);
    // Mit gültigen Regeln, aber einem Namen voller Unfug: annehmen und spielen, der Name bleibt Text
    await P.eval(`location.hash = ${JSON.stringify(await invite({ mode: "domination", goal: 60 }))}; 0`);
    await P.until(`Menu.page == "online"`, 5000);
    await sleep(500);
    assert.equal(await P.eval("window.pwned || 0"), 0);
    await P.click("[data-k=accept]");
    await P.until(`Game.phase == "plan" && Game.mode == "net"`, 15000);
    await P.eval(`Menu.open("pause"); 0`);
    await sleep(500);
    assert.equal(await P.eval("window.pwned || 0"), 0);
    // Unbekannte Güte: Das Bild kommt trotzdem
    await P.open("quick=k1&gfx=quatsch");
    assert.match(await P.eval("GL.level"), /^(low|mid|high|ultra)$/);
  });

  scene("Zwei Fenster: Das alte überschreibt nichts und holt den neuen Stand", {}, async (P) => {
    await P.open("view=2d&quick=k1");
    await P.eval("Game.advise(); 0");
    await sleep(500);
    const w = (s) => P.eval(`w2.eval(${JSON.stringify(s)})`),
      store = () => P.eval(`JSON.parse(localStorage["tidewar-save3-ai"]).S?.rd`);
    // Das zweite Fenster setzt dieselbe Partie fort und spielt eine Runde
    await P.eval(`window.w2 = window.open(location.pathname + "?mute&view=2d"); 0`);
    const until = async (s) => {
      for (let i = 0; i < 200; i++, await sleep(100)) if (await w(s).catch(() => 0)) return;
      throw new Error("Zweites Fenster: " + s);
    };
    await until("typeof App != 'undefined' && window.frames_ > 3 && !!document.querySelector('#boot.off')");
    await w("App.resume(); 0");
    await until("Game.phase == 'plan'");
    await w("Game.end(); 0");
    await until("Game.S && Game.S.rd == 2 && (Game.skip(2), Game.phase == 'plan')");
    await P.until(`JSON.parse(localStorage["tidewar-save3-ai"]).S.rd == 2`, 5000); // im Hintergrund gehen die Uhren langsamer
    assert.equal(await P.eval("Game.S.rd"), 1);
    // Das alte Fenster wird verlassen (pagehide): nichts passiert
    await P.eval(`dispatchEvent(new Event("pagehide")); 0`);
    assert.equal(await store(), 2);
    // Kehrt man zurück, ist es auf dem Stand des anderen
    await P.page.front();
    await P.eval(`dispatchEvent(new Event("focus")); 0`);
    await P.until(`Game.phase == "plan" && Game.S.rd == 2`, 10000);
    await P.eval("Game.advise(); 0");
    await sleep(500);
    assert.ok((await P.eval(`JSON.parse(localStorage["tidewar-save3-ai"]).l.length`)) > 0, "hier geht es weiter");
    // Endet die Partie hier, trägt das andere Fenster sie nicht wieder ein
    await P.eval("Game.S.over = 1; Game.end(); 0");
    await P.until(`!JSON.parse(localStorage["tidewar-save3-ai"]).S`, 20000);
    await w("dispatchEvent(new Event('pagehide')); 0");
    assert.equal(await store(), undefined);
    await w("Document.prototype.hasFocus = () => true; Object.defineProperty(document, 'hidden', { get: () => false }); dispatchEvent(new Event('focus')); 0");
    await until("Menu.page == 'title'");
    // Fortschritt aus beiden Fenstern bleibt erhalten
    await w(`Save.win("light", { medals: [true, true, false], flags: { a: 1 } }, 9); 0`);
    await P.eval(`Save.set("music", 0.3); Save.win("causeway", { medals: [true, false, false], flags: {} }, 9); 0`);
    assert.deepEqual(await P.eval(`(() => { const p = JSON.parse(localStorage["tidewar-prof"]); return [Object.keys(p.camp.done).sort(), p.camp.flags.a, p.set.music] })()`), [["causeway", "light"], 1, 0.3]);
    await P.eval("w2.close(); 0");
  });

  scene("Je Art ein Platz: Gefecht, Mission und zwei Spieler verdrängen einander nicht", {}, async (P) => {
    const D = split(P),
      notes = () => P.eval(`Object.fromEntries([...document.querySelectorAll("#menu .m-page:not([inert]) .m-item")].map((b) => [b.dataset.k, b.querySelector("i")?.textContent ?? ""]))`),
      none = { campaign: "", skirmish: "", hotseat: "", online: "" },
      SHOWN = "#menu .m-page:not([inert]) ",
      at = (p) => P.until(`Menu.page == "${p}"`, 8000),
      go = async (page, ...l) => {
        await P.click(`${SHOWN}[data-k=${page}]`);
        await at(page);
        for (const k of l) await P.click(`${SHOWN}[data-k=${k}]`);
      },
      asked = () => P.eval(`document.querySelector(".m-ask:not([inert]) p")?.textContent ?? ""`),
      begun = (mode) => P.until(`Game.mode == "${mode}" && (Game.phase == "plan" || Game.phase == "split") && !Menu.page`, 15000),
      leave = async () => {
        await P.eval("UI.modal && UI.skip && UI.skip(); 0");
        await P.eval(`Menu.open("pause"); 0`);
        await P.click(SHOWN + "[data-k=leave]");
        await at("title");
      },
      now = () => P.eval("[Game.mode, Game.S.rd, Game.info.name]");
    await P.open("view=2d");
    // Ein Gefecht bis Runde 3
    await go("skirmish");
    assert.equal(await P.eval(`document.querySelectorAll("${SHOWN}[data-do=resume]").length`), 0, "nichts gespeichert: kein „Continue“");
    await P.click("[data-k=map-k1]");
    await P.click("[data-k=start]");
    await begun("ai");
    await P.round();
    await P.round();
    await leave();
    assert.deepEqual(await notes(), { resume: "Green Valley, round 3.", ...none });
    // Eine Mission: Sie hat ihren eigenen Platz, also fragt niemand
    await go("campaign", "orders");
    await at("mission");
    await P.click(SHOWN + "[data-k=start]");
    await begun("camp");
    assert.equal(await asked(), "");
    await P.round();
    await leave();
    assert.deepEqual(await notes(), { resume: "Low Light, round 2.", ...none, skirmish: "Round 3 waiting" });
    // Zwei an einem Gerät: ebenso
    await go("hotseat", "map-k1", "start");
    await begun("hot");
    await leave();
    assert.deepEqual(await notes(), { resume: "Green Valley, round 1.", ...none, campaign: "Round 2 waiting", skirmish: "Round 3 waiting" });
    // Jede Seite führt zu ihrer Partie, das Titelbild zur letzten
    for (const [page, want] of [["skirmish", ["ai", 3, "Green Valley"]], ["campaign", ["camp", 2, "Low Light"]], ["hotseat", ["hot", 1, "Green Valley"]]]) {
      await go(page, "resume");
      await begun(want[0]);
      assert.deepEqual(await now(), want, page);
      await leave();
    }
    await P.click(SHOWN + "[data-k=resume]");
    await begun("hot");
    await leave();
    // Ein neues Gefecht fragt, weil dieser Platz belegt ist. Wer behält, behält; wer neu beginnt, verliert nur dieses
    await go("skirmish", "map-k2", "start");
    await P.until(`!!document.querySelector(".m-ask:not([inert])")`, 5000);
    assert.equal(await asked(), "Green Valley is waiting in round 3. One skirmish is kept at a time, and the new one takes its place.");
    await P.click(".m-ask:not([inert]) [data-do=no]");
    assert.deepEqual(await P.eval(`["camp", "ai", "hot"].map((k) => Save.game(k).S.rd)`), [2, 3, 1]);
    await P.click(SHOWN + "[data-k=start]");
    await P.click(".m-ask:not([inert]) [data-do=yes]");
    await begun("ai");
    await leave();
    assert.deepEqual(await P.eval(`["camp", "ai", "hot"].map((k) => [Save.game(k).info.name, Save.game(k).S.rd])`), [["Low Light", 2], ["Twin Lakes", 1], ["Green Valley", 1]]);
    // Runde 1 ist noch nichts, was man verlieren könnte: Die neue tritt ohne Frage an ihre Stelle
    const was = await P.eval(`Save.game("hot").gid`);
    await go("hotseat", "start");
    await begun("hot");
    assert.equal(await asked(), "");
    await leave();
    assert.notEqual(await P.eval(`Save.game("hot").gid`), was);
    // Endet eine Partie, wird nur ihr Platz frei
    await P.click(SHOWN + "[data-k=resume]");
    await begun("hot");
    await D.sit();
    await D.finish(1);
    assert.deepEqual(await P.eval(`["camp", "ai", "hot"].map((k) => !!Save.game(k))`), [true, true, false]);
    await P.eval("App.title(); 0");
    await at("title");
    // Alles löschen nennt jeden Platz und leert ihn
    await go("settings");
    await P.click(SHOWN + "[data-do=wipe]");
    assert.match(await asked(), /your mission in round 2 and your skirmish in round 1\. Settings stay\./);
    await P.click(".m-ask:not([inert]) [data-do=yes]");
    await sleep(300);
    assert.deepEqual(await P.eval("Object.keys(localStorage).filter((k) => /save|net/.test(k))"), []);
    await P.eval(`Menu.open("title"); 0`);
    assert.deepEqual(await notes(), none);
  });

  scene("Zurück-Taste des Browsers: eine Ebene hinauf statt hinaus", {}, async (P) => {
    await P.open("view=2d");
    const back = () => P.eval("history.back(); 0"),
      at = (p) => P.until(`Menu.page == ${JSON.stringify(p)}`, 5000);
    await P.click("[data-k=campaign]");
    await sleep(300);
    await back();
    await at("title");
    await P.click("[data-k=skirmish]");
    await P.click("[data-k=map-k1]");
    await P.click("[data-k=start]");
    await P.plan();
    await sleep(300);
    await back();
    await at("pause");
    await P.click("[data-k=settings]");
    await sleep(300);
    await back();
    await at("pause");
    await sleep(300);
    await back();
    await at("");
    assert.equal(await P.eval("Game.phase + Game.mode"), "planai", "das Gefecht läuft noch");
  });

  scene("Speichern: nach dem Neuladen geht es mit allen Befehlen weiter", {}, async (P) => {
    await P.open(`quick=k3&opt=${encodeURIComponent('{"seed":11}')}`);
    // Runde 3: Seite 1 zieht wieder
    for (let i = 0; i < 2; i++) await P.round();
    const u = await P.eval(MOVER);
    await P.eval(`Game.click(${u.c}, ${u.r}); Game.click(${u.to[0]}, ${u.to[1]}); 0`);
    const was = await P.eval(`JSON.stringify([Game.S.rd, Game.S.fund, Game.S.U.length, Game.l])`);
    assert.equal(await P.eval("Game.l.length"), 1);
    await sleep(900); // gesammelt gespeichert
    await P.open();
    assert.equal(await P.menu(), "title");
    await P.click("[data-k=resume]");
    await P.plan();
    assert.equal(await P.eval(`JSON.stringify([Game.S.rd, Game.S.fund, Game.S.U.length, Game.l])`), was);
    await P.round();
  });

  scene("Ohne WebGL übernimmt die 2D-Karte", { webgl: false }, async (P) => {
    await P.open("quick=k1");
    assert.equal(await P.eval("View.kind"), "2d");
    const [m, s] = await P.bright();
    assert.ok(m > 12 && s > 6, `Karte ist zu sehen (Helligkeit ${m.toFixed(0)}, Streuung ${s.toFixed(0)})`);
    const u = await P.eval(MOVER);
    await P.hex(u.c, u.r);
    await P.hex(...u.to);
    assert.equal(await P.eval("Game.l.length"), 1);
    for (let i = 0; i < 3; i++) await P.round(i ? 0 : 2500);
  });

  scene(
    "Zu schwaches Gerät: die flache Karte übernimmt und lässt sich wieder abwählen",
    { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"], w: 1600, h: 1000 }, // rechnet das Bild ohne Grafikkarte
    async (P) => {
      const flat = `!!document.querySelector("#c2:not([hidden])") && !!document.querySelector("#boot.off")`;
      await P.open("quick=k3");
      assert.equal(await P.eval(flat), false, "beginnt in 3D");
      await P.until(flat, 60000);
      assert.match(await P.text("#hud, #toasts, body"), /flat chart/i, "sagt, warum");
      assert.deepEqual(await P.eval(`[Save.get("view"), Save.prof.weak]`), ["auto", 1]);
      await P.eval("Game.advise(1); Game.end(); 0");
      await P.until(`Game.phase == "plan" && Game.S.rd == 2`);
      // Beim nächsten Start gleich so; wer die 3D-Karte ausdrücklich will, behält sie
      await P.open("quick=k3");
      assert.equal(await P.eval(flat), true, "merkt es sich");
      await P.eval(`Save.set("view", "3d"); 0`);
      await P.until(`!!document.querySelector("#c:not([hidden])") && !!document.querySelector("#boot.off")`, 60000);
      await sleep(9000);
      assert.equal(await P.eval(flat), false, "ausdrücklich gewählt bleibt gewählt");
    },
  );

  scene("Als Datei geöffnet (file://) spielbar", { file: true }, async (P) => {
    await P.open();
    await P.click("[data-k=skirmish]");
    await P.click("[data-k=start]");
    await P.plan();
    await P.round(800);
  });

  scene("Handy: mit dem Finger auswählen, ziehen, bestätigen, zoomen", { w: 390, h: 844, mobile: true }, async (P) => {
    await P.open(`quick=k1&opt=${encodeURIComponent('{"seed":5}')}`);
    await sleep(600);
    const u = await P.eval(MOVER);
    await P.hex(u.c, u.r, "tap");
    assert.equal(await P.eval("Game.sel && Game.sel.u && Game.sel.u.id"), u.id, "Einheit ausgewählt");
    await P.hex(...u.to, "tap");
    if (!(await P.eval("Game.l.length"))) await P.hex(...u.to, "tap");
    assert.equal(await P.eval("Game.l.length"), 1, "Befehl erteilt");
    // Zwei Finger auseinander: näher heran. Die Seite selbst darf dabei nicht zoomen.
    const near = await P.eval("View.near");
    await P.page.touch("touchStart", [[170, 420], [220, 420]]);
    for (let i = 1; i <= 8; i++) await P.page.touch("touchMove", [[170 - i * 12, 420], [220 + i * 12, 420]]);
    await P.page.touch("touchEnd", []);
    await sleep(500);
    assert.ok((await P.eval("View.near")) > near, "näher heran");
    assert.equal(await P.eval("visualViewport.scale"), 1);
    // Nichts ragt seitlich über den Bildschirm hinaus
    assert.equal(await P.eval("document.documentElement.scrollWidth <= innerWidth"), true);
    await P.eval("Game.pick(null); 0").catch(() => {});
    await P.click("[data-a=end]");
    await P.until(`Game.phase == "play"`, 10000);
    await P.eval("Game.skip(2); 0");
    await P.until(`Game.phase == "plan"`);
    assert.equal(await P.eval("Game.S.rd"), 2);
  });

  scene("Fehler in der Darstellung kosten keine Partie", {}, async (P) => {
    await P.open("quick=k1");
    await P.plan();
    await P.eval(`(() => {
      const play = View.play, frame = Tween.run;
      let n = 0;
      View.play = (...a) => { if (++n % 4 == 0) throw new Error("Absicht"); return play(...a); };
      Tween.run = (ms, f, o) => frame(ms, f && n % 5 == 0 ? () => { throw new Error("Absicht") } : f, o);
      window.whole_ = () => { View.play = play; Tween.run = frame };
    })()`);
    await P.eval(`Save.set("speed", 3); Game.advise(1); Game.end(); 0`);
    await P.until(`Game.phase == "plan" && Game.S.rd == 2`, 40000);
    await P.round();
    assert.ok(P.page.errors.length > 3 && P.page.errors.every((e) => /Absicht/.test(e)), "nur die eingebauten Fehler: " + P.page.errors.slice(0, 5));
    P.page.errors.length = 0;
    // Danach ist alles wieder heil: eine Runde ohne Störung, das Bild stimmt
    await P.eval("whole_()");
    await P.round(600);
    const [m, s] = await P.bright();
    assert.ok(m > 12 && s > 6, `Helligkeit ${m.toFixed(0)}, Streuung ${s.toFixed(0)}`);
  });
  scene("Grafikkarte weg und wieder da: das Bild kommt zurück", {}, async (P) => {
    await P.open("quick=k5");
    await sleep(500);
    await P.eval(`(() => { const x = ${CANVAS}.getContext("webgl2").getExtension("WEBGL_lose_context"); window.x_ = x; x.loseContext() })()`);
    await sleep(400);
    await P.eval("x_.restoreContext()");
    const t = await P.eval("frames_");
    await P.until(`frames_ > ${t + 20}`, 20000);
    const [m, s] = await P.bright();
    assert.ok(m > 12 && s > 6, `Helligkeit ${m.toFixed(0)}, Streuung ${s.toFixed(0)}`);
    await P.round(500);
  });

  const OPT = `gfx=low&opt=${encodeURIComponent('{"seed":7,"fog":0}')}`;
  /** Beginnt eine Runde und wartet, bis auf der Karte etwas läuft; liefert die Nummer der Runde. */
  async function busy(P) {
    const rd = await P.eval("Game.S.rd");
    await P.eval("Game.advise(1); Game.end(); 0");
    await P.until(`Game.phase == "play" && Tween.n > 3`, 20000);
    return rd;
  }
  const SAME = `(() => { const q = (S) => JSON.stringify([S.rd, S.fund, S.U.map((u) => [u.id, u.hp, u.c, u.r]).sort((a, b) => a[0] - b[0])]); return q(Game.S) == q(Game.V) })()`;

  scene("Grafikkarte kommt nicht wieder: es geht mit der flachen Karte weiter", {}, async (P) => {
    await P.open("quick=k1&" + OPT);
    await P.round();
    const rd = await busy(P);
    await P.eval(`GL.gl.getExtension("WEBGL_lose_context").loseContext(); 0`);
    await P.until(`View.kind == "2d"`, 15000);
    assert.match(await P.text(".h-toast"), /flat chart/i, "sagt, warum");
    await P.until(`Game.phase == "plan" && Game.S.rd == ${rd + 1}`, 40000);
    assert.ok(await P.eval(SAME), "Anzeige und Spielstand stimmen überein");
    // Wer jetzt 3D verlangt, bekommt eine Erklärung statt eines schwarzen Bilds
    await P.eval(`Save.set("view", "2d"); Save.set("view", "3d"); 0`);
    await sleep(600);
    assert.equal(await P.eval("View.kind"), "2d");
    assert.match(await P.text(".h-toast"), /not answering/i);
    const [m, s] = await P.bright();
    assert.ok(m > 12 && s > 6, `Helligkeit ${m.toFixed(0)}, Streuung ${s.toFixed(0)}`);
    await P.round(500);
  });

  scene("Ansicht oder Güte mitten in der Runde gewechselt: die Partie läuft weiter", { w: 900, h: 700 }, async (P) => {
    await P.open("quick=k1&" + OPT);
    await P.eval(`Save.set("scenes", "off"); 0`);
    await P.round();
    await P.round();
    const pads = `JSON.stringify(Object.entries(View.pad()).sort())`,
      pad = await P.eval(pads);
    for (const [k, v] of [["view", "2d"], ["view", "3d"], ["gfx", "mid"]]) {
      const rd = await busy(P);
      await P.eval(`Save.set("${k}", "${v}"); 0`);
      if (k == "view") await P.until(`View.kind == "${v}"`, 20000);
      assert.equal(await P.eval(pads), pad, "Ränder der Oberfläche gelten weiter");
      await P.until(`Game.phase == "plan" && Game.S.rd == ${rd + 1}`, 40000).catch(() => assert.fail(`nach ${k} = ${v} geht es nicht weiter`));
      assert.ok(await P.eval(SAME), "Anzeige und Spielstand stimmen überein");
      const [m, s] = await P.bright();
      assert.ok(m > 12 && s > 6, `${k} ${v}: Helligkeit ${m.toFixed(0)}, Streuung ${s.toFixed(0)}`);
    }
    // Schnell umentschieden: Es gilt der letzte Wunsch
    await P.eval(`for (const v of ["2d", "3d", "2d", "3d", "2d"]) Save.set("view", v); 0`);
    await sleep(600);
    assert.deepEqual(await P.eval(`[View.kind, document.querySelector("#c").hidden, document.querySelector("#c2").hidden]`), ["2d", true, false]);
  });

  scene("Umentschieden, während die 3D-Karte noch lädt: es gilt der letzte Wunsch", {}, async (P) => {
    await P.open("quick=k1&view=2d&" + OPT);
    await P.eval(`Save.set("view", "3d"); setTimeout(() => Save.set("view", "2d"), 150); 0`);
    await sleep(700);
    await P.until(`!!document.querySelector("#boot.off")`, 30000);
    await sleep(3500);
    assert.deepEqual(await P.eval(`[View.kind, document.querySelector("#c").hidden]`), ["2d", true]);
    await P.eval(`Save.set("view", "3d"); 0`);
    await P.until(`View.kind == "3d" && !!document.querySelector("#boot.off")`, 30000);
    await P.round(500);
  });

  scene("Vorspulen beendet auch, was gerade läuft", {}, async (P) => {
    await P.open("quick=k1&" + OPT);
    // Spielzeit gegen echte Zeit vom Knopfdruck an, gemessen an der gemeinsamen Uhr
    await P.eval(`(() => {
      const f = Tween.step;
      let at = 0;
      window.t_ = { game: 0, real: 0 };
      Tween.step = (dt) => {
        const n = performance.now();
        if (Game.phase == "play" && Game.rush) (t_.game += dt), (t_.real += Math.min(0.1, (n - at) / 1000));
        at = n;
        return f(dt);
      };
    })(); 0`);
    for (let i = 0; i < 4; i++) {
      const rd = await busy(P);
      await sleep(i * 250);
      if ((await P.eval("Game.phase")) == "play") await P.click("[data-a=skipall]").catch(() => {});
      await P.until(`Game.phase == "plan" && Game.S.rd == ${rd + 1}`, 30000);
      assert.equal(await P.eval("Cinema.active"), false);
    }
    const t = await P.eval("t_");
    assert.ok(t.real < 0.3 || t.game / t.real > 5, `läuft zu langsam zu Ende: ${JSON.stringify(t)}`);
  });

  scene("Wiederholung am Ende sofort verlassen: Der Titel bleibt stehen", {}, async (P) => {
    await P.open("quick=k1&" + OPT);
    await P.round();
    // Die Partie endet nach dieser Runde
    await P.eval("Game.S.over = 1; Game.S.last = Game.S.rd; Game.advise(1); Game.end(); Game.skip(2); 0");
    await P.until(`Menu.page == "result"`, 20000);
    await P.eval("App.replay(); 0");
    await P.until(`Game.mode == "replay" && Game.phase == "play"`, 10000);
    await P.eval(`Game.on("phase", (k) => { if (k == "over" && Game.mode == "replay") setTimeout(() => App.leave()) }); Game.skip(2); 0`);
    await P.until(`Menu.page == "title"`, 20000);
    await sleep(1600);
    assert.equal(await P.menu(), "title");
  });
});
