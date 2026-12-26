// Handgriffe für Tests am ganzen Spiel: ein Szenario mit eigenem Browser und ein Spieler, der klickt, tippt und zieht
// wie ein Mensch. Schlägt ein Szenario fehl, liegt ein Bild davon im Temp-Ordner; der Pfad steht in der Meldung.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, chromePath, launch, serve, sleep } from "./chrome.mjs";

const OUT = join(tmpdir(), "tidewar-e2e");
const skip = chromePath() ? false : "kein Chrome oder Edge gefunden (CHROME_PATH setzen)";

/** Ein Szenario mit n Browsern (Spielern). f bekommt je Browser einen Spieler, siehe unten. */
export function scene(name, o, f) {
  test(name, { skip, timeout: 120000 }, async () => {
    const srv = await serve(),
      bs = [];
    let fail = null;
    try {
      for (let i = 0; i < (o.n || 1); i++) bs.push(await launch(o));
      const url = o.file ? pathToFileURL(join(ROOT, "tidewar", "index.html")).href : srv.url + "tidewar/index.html";
      await f(...bs.map((b) => player(b.page, url)));
      bs.forEach((b, i) => assert.deepEqual(b.page.errors, [], "Fehler in der Konsole" + (i ? " (Browser 2)" : "")));
    } catch (x) {
      fail = x;
      mkdirSync(OUT, { recursive: true });
      for (const [i, b] of bs.entries()) {
        const p = join(OUT, name.replace(/[^\wäöüß]+/gi, "-") + (i ? "-2" : "") + ".png");
        await b.page.shot(p).then(
          () => (fail.message += "\n  Bild: " + p),
          () => {},
        );
        if (b.page.errors.length) fail.message += "\n  Konsole: " + b.page.errors.slice(0, 3).join("\n           ");
      }
    }
    await Promise.all(bs.map((b) => b.close()));
    srv.close();
    if (fail) throw fail;
  });
}

/** Die sichtbare Zeichenfläche: #c (3D) oder #c2 (2D) */
export const CANVAS = `document.querySelector("#c:not([hidden]), #c2:not([hidden])")`;
/** Das nächste gezeichnete Bild. Das Spiel zeichnet nicht bei jedem Takt des Bildschirms, und dazwischen ist die Leinwand leer. */
export const DRAWN = `new Promise((ok) => { const n = frames_, f = () => (frames_ != n ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); })`;
/** Handgriffe eines Spielers. */
export function player(page, url) {
  const P = {
    page,
    url,
    eval: (s) => page.eval(s),
    until: (s, ms = 45000) => page.waitFor(s, ms),
    /** Spiel laden; query z. B. "quick=k1". hints: Einsteigerhinweise an lassen; film: Der Vorspann der Kampagne darf von
        selbst laufen; flow: Leere Runden laufen von selbst weiter; keep: ohne die Einstellungen anzufassen. */
    async open(query = "", { hints = false, confirm = false, film = false, flow = false, mute = true, keep = false } = {}) {
      await page.goto(url + "?" + [mute ? "mute" : "", query].filter(Boolean).join("&"));
      await P.until(`document.querySelector("#boot.bad") || (window.frames_ > 3 && document.querySelector("#boot.off"))`);
      assert.equal(await page.eval(`document.querySelector("#boot.bad")?.textContent.trim() || ""`), "", "Start");
      if (!film) await page.eval("Save.prof.hints.film = 1; 0");
      if (keep) return;
      await page.eval(`Save.set("hints", ${hints}); Save.set("confirm", ${confirm}); Save.set("flow", ${flow}); UI.back && ${!hints} && Game.mode != "demo" && UI.back(); 0`);
    },
    async click(sel) {
      await P.until(`!!document.querySelector(${JSON.stringify(sel)})`, 15000);
      // Blätter und Fenster schieben sich herein: warten, bis das Element stillsteht
      const at = `(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? [r.x, r.y].map(Math.round).join() : "" })()`;
      for (let a = "", i = 0; i < 40; i++) {
        const b = await page.eval(at);
        if (a && a == b) break;
        a = b;
        await sleep(60);
      }
      await page.clickOn(sel);
    },
    text: (sel) => page.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim() || ""`),
    menu: () => page.eval("Menu.page || ''"),
    /** Wartet, bis geplant werden kann; den Auftakt einer neuen Partie sieht sich der Spieler zu Ende an. */
    plan: () => P.until(`(Game.phase == "plan" || Game.phase == "over") && !Menu.page && !Cinema.opening`),
    /** Wartet, bis die Planung der laufenden Runde vorbei ist. Ohne Befehle spielt sich eine Runde so schnell ab, dass man leicht
        erst die Planung der nächsten sieht. */
    sent: (rd, ms = 3000) => P.until(`Game.phase != "plan" || Game.S.rd > ${rd}`, ms),
    /** Feld auf dem Bildschirm antippen oder anklicken */
    async hex(c, r, how = "click") {
      const at = `(() => { const p = View.project(${c}, ${r}); return p && p.map(Math.round) })()`;
      // Fährt die Kamera noch, läge der Klick daneben: warten, bis das Feld drei Bilder lang stillsteht
      const rest = () =>
        page.eval(`(async () => {
          const q = () => ${at};
          let p = q();
          for (let i = 0, n = 0; i < 400 && n < 3; i++) {
            await ${DRAWN};
            const b = q();
            n = String(b) == String(p) ? n + 1 : 0;
            p = b;
          }
          return p;
        })()`);
      let p = await rest();
      if (!p || !(await free(p))) {
        await page.eval(`View.cam.to(${c}, ${r}, { ms: 0 })`);
        p = await rest();
      }
      assert.ok(p && (await free(p)), `Feld ${c},${r} ist nicht erreichbar`);
      const [x, y] = await page.eval(`(() => { const b = ${CANVAS}.getBoundingClientRect(); return [${p[0]} + b.x, ${p[1]} + b.y] })()`);
      await page[how](x, y);
      await sleep(80);
    },
    /** Der Stab füllt alle Befehle aus, dann Runde beenden und bis zur nächsten Planung vorspulen. */
    async round(watch) {
      const rd = await page.eval("Game.S.rd");
      await page.eval("Game.advise(1); Game.end(); 0");
      if (watch) {
        await P.until(`Game.phase == "play"`, 8000);
        await sleep(watch);
      }
      await page.eval("Game.skip(2); 0");
      // Gespräche halten die Partie an, bis jemand weiterblättert
      await P.until(`(UI.modal && UI.advance(), Game.phase == "over" || (Game.phase == "plan" && Game.S.rd > ${rd}))`);
      const same = await page.eval(`(() => { const q = (S) => JSON.stringify([S.rd, S.fund, S.cp, S.U.map((u) => [u.id, u.k, u.p, u.hp, u.c, u.r]).sort((a, b) => a[0] - b[0])]); return q(Game.S) == q(Game.V) })()`);
      assert.ok(same, "Anzeige und Spielstand stimmen überein");
    },
    /** Mittlere Helligkeit und Streuung des Bildes: ein schwarzes oder leeres Bild fällt auf. */
    bright: () =>
      page.eval(`(async () => {
        const v = ${CANVAS}, c = document.createElement("canvas");
        c.width = 64; c.height = 40;
        const g = c.getContext("2d", { willReadFrequently: true });
        await ${DRAWN};
        g.drawImage(v, 0, 0, 64, 40);
        const d = g.getImageData(0, 0, 64, 40).data, l = [];
        for (let i = 0; i < d.length; i += 4) l.push((d[i] + d[i + 1] + d[i + 2]) / 3);
        const m = l.reduce((a, b) => a + b) / l.length;
        return [m, Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / l.length)];
      })()`),
  };
  /** Liegt dort die Karte, nicht ein Fenster der Oberfläche? */
  const free = ([x, y]) =>
    page.eval(`(() => { const e = document.elementFromPoint(${x}, ${y}); return !!e && (e.tagName == "CANVAS" || !!e.querySelector("canvas") || e.id == "tags") })()`);
  return P;
}
/** Eine eigene Einheit, die ziehen kann, samt Zielfeld */
export const MOVER = `(() => {
  const S = Game.S;
  for (const u of S.U) {
    if (u.p != Game.p || u.in != null || UN[u.k].big) continue;
    Game.click(u.c, u.r);
    const go = Game.sel && Game.sel.go ? [...Game.sel.go.keys()].map((i) => [i % S.W, (i / S.W) | 0]) : [];
    Game.cancel();
    const l = go.filter(([c, r]) => (c != u.c || r != u.r) && !Rules.at(S, c, r) && Math.abs(c - u.c) + Math.abs(r - u.r) < 4);
    if (l.length) return { id: u.id, c: u.c, r: u.r, to: l[l.length >> 1] };
  }
})()`;
