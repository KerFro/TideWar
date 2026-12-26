// Vorspann der Kampagne (film.js) im echten Spiel: Er läuft einmal vor der ersten Mission, sitzt auf der Musik, lässt sich an
// jeder Stelle überspringen und hinterlässt nichts. Dazu jede Einstellung in jeder Güte: nichts schwarz, nichts schwebt.
import { describe } from "node:test";
import assert from "node:assert/strict";
import { sleep } from "./lib/chrome.mjs";
import { scene } from "./lib/player.mjs";

/** Stand der Dinge rund um den Vorspann */
const STATE = `(() => {
  const box = document.querySelector("#film");
  return {
    film: Film.active,
    page: Menu.page,
    body: document.body.classList.contains("in-film"),
    seen: !!box && getComputedStyle(box).display != "none" && getComputedStyle(box).visibility != "hidden",
    menu: +getComputedStyle(document.querySelector("#menu")).opacity > 0.5 && getComputedStyle(document.querySelector("#menu")).visibility != "hidden",
    mode: Game.S ? Game.mode : null,
  };
})()`;
/** So muss es nach dem Vorspann aussehen: die Kampagnenseite, dahinter die Vorführung */
const AFTER = { film: false, page: "campaign", body: false, seen: false, menu: true, mode: "demo" };
/** Kurz nach dem Start nimmt der Vorspann keinen Druck an (film.js, press): Das war noch der Klick davor. */
const ripe = () => sleep(800);
/** Wartet, bis nach dem Vorspann wieder alles steht. */
async function over(P) {
  await P.until("!Film.active && !document.body.classList.contains('in-film') && Game.S", 6000);
  await sleep(400);
  assert.deepEqual(await P.eval(STATE), AFTER);
}

describe("Vorspann", { concurrency: +(process.env.E2E || 4) }, () => {
  scene("Wer ihn noch einmal ansieht, während die Karte hinter dem Menü erst entsteht, sieht ihn auf seiner eigenen", {}, async (P) => {
    // Der Aufbau dauert hier länger als alles andere, wie auf einem Rechner, der gerade viel zu tun hat
    await P.page.before(`{
      const t = setInterval(() => {
        if (typeof Render == "undefined") return;
        clearInterval(t);
        const f = Render.prep;
        Render.prep = async (S) => (await f(S), await new Promise((r) => setTimeout(r, 7000)), (window.late_ = 1));
      }, 1);
    }`);
    await P.page.goto(P.url + "?mute&gfx=low");
    await P.until("typeof App != 'undefined' && Menu.page == 'title'");
    await P.eval("Save.prof.hints.film = 1; 0");
    await P.click("[data-k=campaign]");
    await P.click("[data-k=film]");
    await P.until("Film.active");
    const [late, ...box] = await P.eval("[window.late_ || 0, ...Terrain.box]");
    assert.equal(late, 0, "Die Vorführung ist noch nicht fertig");
    await P.until("window.late_ && Film.t > 0.5");
    assert.deepEqual(await P.eval("[Film.active, Game.S, ...Terrain.box]"), [true, null, ...box]);
    await P.eval("Film.skip(); 0");
    await over(P);
  });

  scene("Beim ersten Blick auf die Kampagne läuft er von selbst, danach nie wieder", {}, async (P) => {
    await P.open("gfx=low", { film: true });
    await P.click("[data-k=campaign]");
    await P.until("Film.active", 5000);
    await P.until("Film.t > 0.9", 8000);
    assert.deepEqual(await P.eval(STATE), { film: true, page: "campaign", body: true, seen: true, menu: false, mode: null });
    // Die erste Taste zeigt nur den Knopf und kommt beim Menü dahinter nicht an, die zweite überspringt
    await P.page.key("Enter");
    await sleep(150);
    assert.deepEqual(await P.eval("[Film.active, document.querySelector('#film').classList.contains('warned'), Menu.page]"), [true, true, "campaign"]);
    // Ohne zweite Taste verschwindet er wieder
    await P.until("!document.querySelector('#film').classList.contains('warned')", 6000);
    await P.page.key("x");
    await sleep(150);
    await P.page.key("x");
    await over(P);
    await sleep(300);
    await P.page.key("Escape");
    await P.until("Menu.page == 'title'", 5000);
    await sleep(300);
    await P.click("[data-k=campaign]");
    await P.until("Menu.page == 'campaign'", 5000);
    await sleep(500);
    assert.equal(await P.eval("Film.active"), false, "beim zweiten Mal gleich die Karte");
    // Auch nach dem Neuladen
    await P.open("gfx=low", { film: true, keep: true });
    await P.click("[data-k=campaign]");
    await sleep(700);
    assert.deepEqual(await P.eval("[Film.active, Menu.page]"), [false, "campaign"]);
    // Wer ihn noch einmal sehen möchte, findet ihn beim Befehl der ersten Mission, sonst nirgends
    await P.click("[data-k=film]");
    await P.until("Film.active && Film.t > 0.3", 8000);
    await ripe();
    await P.click("#film .f-skip");
    await over(P);
    assert.equal(await P.eval(`(Save.prof.camp.done[Campaign.list[0].id] = { n: 1, rounds: 9, medals: [1, 0, 0] }, Menu.open("campaign"), Menu.page + !!document.querySelector(".m-page:not([inert]) [data-k=film]"))`), "campaignfalse", "zweite Mission");
    await P.eval(`Save.prof.camp.done = {}; Menu.open("campaign"); 0`);
    await P.until("document.querySelectorAll('.m-page').length == 1", 3000); // die alten Blätter gleiten noch hinaus
    // Die erste Mission beginnt danach wie immer, mit der Kamera über der Karte
    await P.click("[data-k=orders]");
    await P.click("[data-k=start]");
    await P.plan();
    assert.deepEqual(await P.eval("[Stage.filming, Stage.open, Game.mode]"), [false, 0, "camp"]);
  });

  scene("Läuft bis zum Ende durch: Titel, Modell auf dem Tisch, dann die Kampagne", {}, async (P) => {
    await P.open("gfx=low");
    await P.click("[data-k=campaign]");
    await sleep(300);
    await P.eval("App.film(); 0");
    await P.until("Film.active && Film.t > 0", 5000);
    // Anfang und Schluss in Echtzeit, die Mitte vorgespult
    await sleep(800);
    await P.eval("(async () => { await Film.go(Film.len - 4); Score.stop(0) })()"); // ohne Musik geht der Film nach der eigenen Uhr
    const r = await P.eval(`(async () => {
      const l = [];
      while (Film.active) {
        l.push([Film.t, Stage.open, +document.querySelector(".f-black").style.opacity, document.querySelector("#film").classList.contains("in-title")]);
        await new Promise((r) => requestAnimationFrame(r));
      }
      return l;
    })()`);
    assert.ok(r.length > 60, r.length + " Bilder in vier Sekunden");
    assert.ok(r.every((x, i) => !i || x[0] >= r[i - 1][0]), "die Zeit läuft vorwärts");
    assert.ok(r.every((x) => x[3]), "der Titel steht");
    assert.deepEqual([r[0][2], r.at(-1)[1]], [0, 0], "erst hell, am Ende liegt das Modell auf dem Tisch");
    assert.ok(r.at(-1)[2] > 0.8, "und das Bild ist abgeblendet: " + r.at(-1)[2]);
    await over(P);
  });

  for (const part of [0, 1, 2])
    scene(`Überspringen in jeder Einstellung (${part + 1}/3): Knopf, Taste, Finger, Gamepad, Zurück-Taste; nichts bleibt liegen`, {}, async (P) => {
      await P.open("gfx=low");
      await P.click("[data-k=campaign]");
      await sleep(300);
      const drawn = "new Promise((r) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))), 60))";
      // Zweimal derselbe Druck: Der erste zeigt den Knopf
      const twice = (f) => async () => (await f(), await sleep(60), await f());
      await P.eval(`window.pad_ = 0; navigator.getGamepads = () => [{ buttons: [{ pressed: !!pad_, value: +!!pad_ }], axes: [0, 0, 0, 0], connected: true, mapping: "standard" }]; 0`);
      const HOW = {
        Escape: () => P.page.key("Escape"),
        Knopf: () => P.page.clickOn("#film .f-skip"),
        Taste: twice(() => P.page.key("j")),
        Klick: twice(() => P.page.click(300, 200)),
        Finger: twice(() => P.page.tap(300, 200)),
        // Der Knopf wird je Bild abgefragt: So lange halten, bis wirklich welche gezeichnet sind, auch wenn nebenan andere Browser rechnen
        Gamepad: twice(async () => (await P.eval(`pad_ = 1; ${drawn}`), await P.eval(`pad_ = 0; ${drawn}`))),
        "Zurück-Taste": () => P.eval("history.back(); 0"),
      };
      const ways = Object.entries(HOW),
        n = await P.eval("Film.SHOTS.length");
      for (let i = part; i < n; i += 3) {
        const [name, f] = ways[i % ways.length];
        await P.eval("App.film(); 0");
        await sleep(760); // vorher zählt nichts: Das wäre noch der Klick auf „Campaign“
        // Mitten in der Einstellung, wenn dort gerade gefahren und geschossen wird
        await P.eval(`(async () => { const s = Film.SHOTS[${i}]; await Film.go((s.at + s.n * 0.4) * Film.BAR, 0.1) })()`);
        await f();
        await P.until("!Film.active", 4000).catch(() => assert.fail(`${name} überspringt Einstellung ${i} nicht`));
        await over(P);
        // Von den Figuren des Vorspanns steht keine mehr herum. Zieht die Vorführung dahinter schon, stimmen beide Zahlen
        // nur zwischen zwei Ereignissen überein; übrig Gebliebene fielen dauerhaft auf.
        const both = "[View.units.size, Game.V.U.filter((u) => u.in == null).length]";
        await P.until(`${both}.every((n, i, l) => n == l[0])`, 8000).catch(async () => assert.fail(`Figuren nach Einstellung ${i} (${name}): ${await P.eval(both)}`));
      }
      await P.page.key("Escape");
      await P.until("Menu.page == 'title'", 5000);
    });

  /** Bild und Ton zusammen? Stockt das Bild, weil nebenan andere Browser rechnen, holt es den Ton mit dem nächsten wieder ein:
      Einzelne Messungen dürfen deshalb danebenliegen, drei von vieren nicht. */
  async function synced(P, say) {
    const l = [];
    for (let i = 0; i < 12; i++) {
      l.push(await P.eval(`[Film.t, Score.at("film"), performance.now() / 1000, frames_]`));
      await sleep(150);
    }
    const off = l.map(([a, b]) => (b == null ? 99 : Math.abs(a - b))).sort((a, b) => a - b),
      one = (l[11][2] - l[0][2]) / Math.max(1, l[11][3] - l[0][3]); // so lange steht ein Bild, genauer geht es nicht
    assert.ok(off[11] < 99, say + ": keine Musik");
    assert.ok(off[6] < 0.1 + one && off[8] < 0.3 + one, `${say}: Bild und Ton auseinander um ${off.map((d) => d.toFixed(2)).join(" ")} s, ein Bild ${one.toFixed(3)} s`);
  }

  scene("Langsamer Rechner: Der Film wartet kurz auf die Musik, läuft dann stumm los, und sie setzt am nächsten Schnitt richtig ein", {}, async (P) => {
    await P.open("gfx=low", { film: true, mute: false });
    await P.until(`Score.soon("film")`, 40000);
    await P.eval(`(() => {
      const { soon, part } = Score;
      Score.soon = () => false;
      Score.part = () => -1;
      window.late_ = () => Object.assign(Score, { soon, part });
    })()`);
    await P.click("[data-k=campaign]");
    await P.until("Film.active", 15000);
    // Schwarz, solange er wartet
    const held = await P.eval(`(async () => {
      const t = performance.now();
      while (!(Film.t > 0)) await new Promise(requestAnimationFrame);
      return (performance.now() - t) / 1000;
    })()`);
    assert.ok(held > 2 && held < 9, `gewartet: ${held.toFixed(1)} s`);
    assert.equal(await P.eval(`(() => {
      while (Film.t < Film.SHOTS[1].at * Film.BAR - 0.4) Film.frame(0.05);
      const was = Score.at("film");
      late_();
      return was;
    })()`), null);
    await P.until(`Film.t > Film.SHOTS[1].at * Film.BAR + 0.8`, 8000);
    await synced(P, "nach dem Schnitt");
    await P.page.key("Escape");
    await over(P);
  });

  scene("Musik führt: Bild und Ton laufen zusammen, danach spielt die Kampagne, auch beim zweiten Ansehen", {}, async (P) => {
    await P.open("gfx=low", { film: true, mute: false });
    // Schnitte sitzen auf den Abschnitten des Stücks, und jede Zeile steht lange genug
    const r = await P.eval(`({
      cuts: Film.SHOTS.flatMap((s) => s.cam.map((c) => (s.at + c[0]) * Film.BAR)), // Schnitt oder Wendepunkt der Kamera
      parts: Score.lab.outline(Score.lab.PIECES.film).l.map((s) => s.t),
      len: Film.len,
      say: Film.SHOTS.filter((s) => s.say).map((s) => [s.say[2], (s.say[1] - s.say[0]) * Film.BAR]),
    })`);
    for (const t of r.parts.filter((t) => t < r.len - 0.1)) assert.ok(r.cuts.some((c) => Math.abs(c - t) < 0.02), `Abschnitt bei ${t.toFixed(2)} s ohne Schnitt`);
    for (const [s, sec] of r.say) assert.ok(sec >= 1 + s.length / 25, `„${s}“ steht nur ${sec.toFixed(1)} s`);
    // Die Instrumente entstehen, während der Spieler das Titelbild ansieht
    await P.until(`Score.soon("film")`, 40000);
    await P.click("[data-k=campaign]");
    for (const turn of ["zuerst", "noch einmal"]) {
      await P.until("Film.active && Film.t > 2.5", 15000);
      await synced(P, turn);
      await P.page.key("Escape");
      await over(P);
      await P.until(`Score.now == "camp" && Score.at("camp") != null`, 8000);
      if (turn == "zuerst") await P.eval("App.film(); 0");
    }
  });

  scene("Flache Karte und weniger Bewegung: nie von selbst; von Hand bleiben es Standbilder", { reducedMotion: true }, async (P) => {
    await P.open("gfx=low", { film: true });
    await P.click("[data-k=campaign]");
    await sleep(700);
    assert.deepEqual(await P.eval("[Film.active, Menu.page]"), [false, "campaign"]);
    await P.eval("App.film(); 0");
    await P.until("Film.active && Film.t > 0", 5000);
    const still = await P.eval(`(async () => {
      const out = [];
      for (const s of Film.SHOTS.slice(0, 6)) {
        const eye = [];
        for (const k of [0.1, 0.9]) {
          await Film.go((s.at + s.n * k) * Film.BAR, 0.1);
          eye.push([...Stage.cam.eye].map((v) => +v.toFixed(3)).join());
        }
        out.push(eye[0] == eye[1]);
      }
      return out;
    })()`);
    assert.deepEqual(still, Array(6).fill(true), "die Kamera steht");
    await ripe();
    await P.page.key("Escape");
    await over(P);
    // Mitten im Vorspann übernimmt die flache Karte (Einstellung geändert, Grafik zu schwach)
    await P.eval("App.film(); 0");
    await P.until("Film.active && Film.t > 0.3", 5000);
    await P.eval(`Save.set("view", "2d"); 0`);
    await P.until("View.kind == '2d' && !Film.active", 15000);
    await sleep(400);
    assert.deepEqual(await P.eval("[Menu.page, document.body.classList.contains('in-film'), Film.able()]"), ["campaign", false, false]);
    await P.eval("App.film(); 0");
    await sleep(200);
    assert.equal(await P.eval("Film.active"), false, "auf der flachen Karte gibt es ihn nicht");
    assert.equal(await P.eval(`(Menu.open("campaign"), !!document.querySelector(".m-page:not([inert]) [data-k=film]"))`), false, "auch keinen Knopf dafür");
  });

  scene("Grafikkarte weg oder Einladung mitten im Vorspann: Er endet, das Spiel geht weiter", { n: 2 }, async (P, B) => {
    await Promise.all([P.open("gfx=low"), B.open("gfx=low")]);
    await P.click("[data-k=campaign]");
    await sleep(300);
    await P.eval("App.film(); 0");
    await P.until("Film.active && Film.t > 0.5", 5000);
    await P.eval(`(async () => { await Film.go(33, 0.1); window.x_ = GL.gl.getExtension("WEBGL_lose_context"); x_.loseContext(); })()`);
    await P.until("!Film.active", 4000);
    await sleep(600);
    await P.eval("x_.restoreContext(); 0");
    await P.until("!GL.lost", 5000);
    await over(P);
    // Der andere Rechner lädt ein; der Brief kommt, während hier der Vorspann läuft
    await B.click("[data-k=online]");
    await B.click("[data-k=setup]");
    await B.click("[data-k=map-k1]");
    await B.click("[data-k=start]");
    const invite = await B.until(`document.querySelector("#m-out")?.value`, 15000),
      code = /TW3[^\s]*/.exec(invite)[0];
    await P.eval("App.film(); 0");
    await P.until("Film.active && Film.t > 0.5", 5000);
    await P.eval(`location.hash = ${JSON.stringify(code)}; 0`);
    await P.until("!Film.active && Menu.page == 'online'", 5000);
    await sleep(500);
    const s = await P.eval(STATE);
    assert.deepEqual([s.body, s.seen, s.menu], [false, false, true]);
    assert.ok(await P.eval("!!document.querySelector('[data-k=accept]')"), "die Einladung liegt offen");
  });

  for (const [name, o, q] of [
    ["kleine Güte", { w: 960, h: 540 }, "low"],
    ["mittlere Güte, hochkant", { w: 390, h: 844, mobile: true }, "mid"],
    ["hohe Güte", { w: 1280, h: 720 }, "high"],
  ])
    scene("Jede Einstellung ist heil: " + name, o, async (P) => {
      await P.open("gfx=" + q);
      await P.eval("App.film(); 0");
      await P.until("Film.active && Film.t > 0", 5000);
      const r = await P.eval(`(async () => {
        const bad = [], v = document.querySelector("#c"), c = document.createElement("canvas");
        let n = 0;
        c.width = 480;
        c.height = Math.round((480 * v.height) / v.width);
        const g = c.getContext("2d", { willReadFrequently: true });
        g.imageSmoothingEnabled = false;
        for (const [i, s] of Film.SHOTS.entries())
          for (const k of [0.1, 0.4, 0.7, 0.95]) {
            await Film.go((s.at + s.n * k) * Film.BAR, 0.1);
            g.drawImage(v, 0, 0, c.width, c.height);
            n++;
            const d = g.getImageData(0, 0, c.width, c.height).data,
              say = (x) => bad.push("Einstellung " + i + " bei " + k + ": " + x);
            let sum = 0, sq = 0, zero = 0;
            for (let j = 0; j < d.length; j += 4) {
              const l = (d[j] + d[j + 1] + d[j + 2]) / 3;
              sum += l;
              sq += l * l;
              if (!l) zero++;
            }
            const m = (sum / d.length) * 4, dev = Math.sqrt((sq / d.length) * 4 - m * m);
            if (m < 20 || m > 190 || dev < 10) say("Bild leer oder überstrahlt, Helligkeit " + m.toFixed() + ", Streuung " + dev.toFixed());
            // Rechnet ein Shader mit ungültigen Zahlen, bleiben rein schwarze Punkte stehen
            if (zero) say(zero + " schwarze Punkte");
            const e = GL.gl.getError();
            if (e) say("WebGL-Fehler " + e);
            // Die Kamera taucht weder in den Boden noch ins Wasser
            const [x, y, z] = Stage.cam.eye, high = y - Math.max(Terrain.h(x, z), Terrain.level);
            if (!(high > 0.1)) say("Kamera " + high.toFixed(2) + " über Grund");
            // Fahrzeuge fahren auf dem Land, Schiffe schwimmen im Wasser
            for (const f of View.units.values()) {
              const sea = UN[f.k].sea, h = Terrain.h(f.x, f.z), off = f.y - (sea ? Terrain.level : h);
              if (off > 0.17 || off < (sea ? -0.5 : -0.17)) say(f.k + " schwebt um " + off.toFixed(2)); // ein getroffenes Boot sackt ab
              if (sea && h > Terrain.level - 0.2) say(f.k + " fährt auf Grund, " + (Terrain.level - h).toFixed(2) + " Wasser");
              if (!sea && h < Terrain.level - 0.45) say(f.k + " steht " + (Terrain.level - h).toFixed(2) + " tief im Wasser");
            }
          }
        return { n, bad };
      })()`);
      assert.equal(r.n, (await P.eval("Film.SHOTS.length")) * 4);
      assert.deepEqual(r.bad, []);
      await P.page.key("Escape");
      await P.until("!Film.active", 5000);
    });
});
