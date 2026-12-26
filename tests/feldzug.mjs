// Spielt die ganze Kampagne im echten Spiel durch, über die Menüs und in einem Zug: erster Start mit Vorspann, Einsatzbefehl,
// Gespräche, Kampf, Schlussgespräch, Auswertung, nächste Mission … bis zum Ende. Die Befehle gibt der Autopilot aus
// lib/missions.mjs; verliert er, versucht er es noch einmal. Meldet Fehler in der Konsole, hängende Phasen, eingefrorene Bilder
// und wachsenden Speicher. Dauert einige Minuten: kein Testlauf, sondern ein Werkzeug vor größeren Änderungen.
//   node tests/feldzug.mjs                            alle Missionen
//   node tests/feldzug.mjs --ab ironclad              ab einer Mission (die davor gelten als gewonnen)
//   node tests/feldzug.mjs --bilder ordner            legt von jeder Station ein Bild ab
//   node tests/feldzug.mjs --handy                    390×844 mit Fingern statt 1280×800
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launch, serve, sleep } from "./lib/chrome.mjs";
import { core } from "./lib/core.mjs";
import { BOOK, hand } from "./lib/missions.mjs";
import { player } from "./lib/player.mjs";

const arg = (k, d) => (process.argv.includes("--" + k) ? process.argv[process.argv.indexOf("--" + k) + 1] : d),
  PHONE = process.argv.includes("--handy"),
  PICS = arg("bilder", ""),
  TRIES = 6;
const C = core(),
  LIST = C.Campaign.list,
  from = Math.max(0, LIST.findIndex((m) => m.id == arg("ab", LIST[0].id)));
if (PICS) mkdirSync(PICS, { recursive: true });

const srv = await serve(),
  b = await launch(PHONE ? { w: 390, h: 844, mobile: true } : { w: 1280, h: 800 }),
  P = player(b.page, srv.url + "tidewar/index.html"),
  bad = [],
  note = (s) => (bad.push(s), console.log("  ✖ " + s));
let n = 0,
  seen = 0;
const shot = async (k) => PICS && (await b.page.shot(join(PICS, `${String(++n).padStart(2, "0")}-${k}.png`)));
/** Fehler, die seit dem letzten Aufruf in der Konsole gelandet sind. */
const errors = (where) => {
  for (const e of b.page.errors.slice(seen)) note(`${where}: ${e}`);
  seen = b.page.errors.length;
};
/** Wartet, bis eine Menüseite allein zu sehen ist; die vorige blendet noch kurz aus. */
const page = (k) => P.until(`Menu.page == "${k}" && document.querySelectorAll(".m-page").length == 1`, 15000);
/** Belegter Speicher nach dem Aufräumen in MB. */
async function heap() {
  await b.page.c.send("HeapProfiler.collectGarbage");
  return Math.round((await P.eval("performance.memory.usedJSHeapSize")) / 1e6);
}

/** Eine Partie, vom Einsatzbefehl bis zur Entscheidung. Liefert { won, rounds, slow } */
async function battle(m, k) {
  const H = hand(C, m.me, { noise: k ? 0.1 * k : 0, seed: 1 + k, brave: 1 + 0.15 * (k % 3) });
  let slow = 0;
  for (let i = 0; i < 70; i++) {
    await P.until(`(UI.modal && UI.state != "ask" && UI.advance(), Game.phase == "over" || (Game.phase == "plan" && !Menu.page && (!UI.modal || UI.state == "ask")))`);
    if (i == 0) await sleep(500), await shot(m.id + "-karte");
    if ((await P.eval("Game.phase")) == "over") break;
    const S = JSON.parse(await P.eval("JSON.stringify(Game.S)")),
      O = BOOK[m.id](C, S, H);
    if (S.mis.ask && !O.some((q) => q.t == "x")) O.push({ t: "x", i: 0 });
    if (i == 3) await shot(m.id + "-mitte");
    const left = await P.eval(`(() => { let n = 0; for (const q of ${JSON.stringify(O)}) n += !Game.put(q); return n })()`);
    if (left > 1) note(`${m.id}, Runde ${S.rd}: ${left} von ${O.length} Befehlen nicht angenommen`);
    await P.eval("Game.end(); 0");
    // Die erste Runde jeder Mission läuft in voller Länge, mit Kampfszenen und Gesprächen
    if (i) await P.eval("Game.skip(2); 0");
    const t = Date.now();
    await P.until(`(UI.modal && UI.advance(), Game.phase == "over" || (Game.phase == "plan" && Game.S.rd > ${S.rd}))`, i ? 45000 : 90000);
    if (i) slow = Math.max(slow, Date.now() - t);
    const same = await P.eval(`(() => { const q = (S) => JSON.stringify([S.rd, S.fund, S.cp, S.U.map((u) => [u.id, u.k, u.p, u.hp, u.c, u.r]).sort((a, b) => a[0] - b[0])]); return q(Game.S) == q(Game.V) })()`);
    if (!same) note(`${m.id}, Runde ${S.rd}: Anzeige und Spielstand verschieden`);
  }
  return { won: await P.eval("Game.S.over == Game.me"), rounds: await P.eval("Game.S.last || Game.S.rd"), slow };
}

const start = Date.now();
let mem0 = 0;
try {
  await P.open("", { film: true });
  if (from) await P.eval(`(() => { for (const m of Campaign.list.slice(0, ${from})) Save.win(m.id, { medals: [true, false, false], flags: {} }, 12); Save.prof.hints.film = 1; })(); 0`);
  await P.click("[data-k=campaign]");
  if (!from) {
    await P.until("Film.active", 15000);
    await sleep(3000);
    await shot("vorspann");
    await b.page.key("Escape");
    await P.until("!Film.active && Menu.page == 'campaign'", 15000);
  }
  await page("campaign");
  await P.click("[data-k=orders]");
  for (const [i, m] of LIST.entries()) {
    if (i < from) continue;
    await page("mission");
    if (!(await P.text(".m-page h1")).includes(m.n)) note(`${m.id}: Einsatzbefehl zeigt „${await P.text(".m-page h1")}“`);
    await sleep(400);
    await shot(m.id + "-befehl");
    let r;
    for (let k = 0; k < TRIES; k++) {
      // Nach einer Niederlage geht es über „Try again“ weiter
      await P.click(k ? "[data-k=again]" : "[data-k=start]");
      r = await battle(m, k);
      r.k = k + 1;
      await P.until(`Menu.page == "result"`, 40000);
      await sleep(900);
      if (r.won || !k) await shot(`${m.id}-${r.won ? "sieg" : "niederlage"}`);
      for (let j = 0; j < 40 && (await P.eval(`!!document.querySelector("[data-k=more]")`)); j++) {
        await P.click("[data-k=more]");
        await sleep(360);
      }
      if (r.won) break;
    }
    errors(m.id);
    if (!r.won) {
      note(`${m.id}: in ${TRIES} Versuchen nicht gewonnen`);
      break;
    }
    await sleep(1500);
    await shot(m.id + "-bericht");
    const medals = await P.eval(`Save.prof.camp.done[${JSON.stringify(m.id)}]?.medals.filter(Boolean).length ?? -1`),
      mem = await heap();
    mem0 ||= mem;
    if (medals < 0) note(m.id + ": Sieg nicht gespeichert");
    console.log(`✔ ${m.n.padEnd(20)} Versuch ${r.k}, Runde ${String(r.rounds).padStart(2)}, ${medals} Orden, längste Runde ${(r.slow / 1000).toFixed(1)} s, Speicher ${mem} MB`);
    if (i < LIST.length - 1) await P.click("[data-k=next]");
    else {
      await P.click("[data-k=chart]");
      await page("campaign");
      await sleep(900);
      await shot("ende");
      if (mem > mem0 * 1.6 + 20) note(`Speicher wächst von ${mem0} auf ${mem} MB`);
    }
  }
} catch (x) {
  await shot("fehler");
  note(x.message + " | " + (await P.eval(`JSON.stringify([Game.phase, Menu.page, UI.state, Game.S && Game.S.rd, Game.S && Game.S.mis && Game.S.mis.id])`).catch(() => "keine Antwort")));
}
errors("am Ende");
console.log(`${bad.length ? bad.length + " Befunde" : "ohne Befund"}, ${Math.round((Date.now() - start) / 1000)} s`);
await b.close();
srv.close();
process.exit(bad.length ? 1 : 0);
