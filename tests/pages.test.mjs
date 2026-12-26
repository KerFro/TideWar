// Neue Fassung unter derselben Adresse. GitHub Pages erlaubt Browsern, jede Datei zehn Minuten lang aus dem eigenen Speicher
// zu nehmen. Wer die vorige Fassung eben noch offen hatte, bekäme sonst die neue Seite mit alten Skripten, und nichts startet.
// Deshalb trägt in index.html jede Datei die Nummer der Fassung (?v=2). Sie steigt mit jeder Veröffentlichung.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromePath, launch, ROOT, serve } from "./lib/chrome.mjs";
import { HOME, online } from "./lib/online.mjs";

const DIR = join(ROOT, "tidewar"),
  LINK = /(src|href)="([^"?]+)(?:\?v=(\d+))?"/g,
  HTML = readFileSync(join(DIR, "index.html"), "utf8"),
  links = [...HTML.matchAll(LINK)].map(([, , file, v]) => ({ file, v }));

test("index.html lädt jede Datei genau einmal, alle mit derselben Nummer", () => {
  const files = [...readdirSync(DIR).filter((f) => /\.(css|svg)$/.test(f)), ...readdirSync(join(DIR, "js")).map((f) => "js/" + f)];
  assert.deepEqual(links.map((l) => l.file).sort(), files.sort());
  assert.ok(links[0].v > 0 && links.every((l) => l.v == links[0].v), "verschiedene Nummern: " + [...new Set(links.map((l) => l.v))]);
});

// Das Spiel holt nichts von fremden Servern. Einzige Ausnahme ist der Zähler (Bauplan §22): Genau diese Adressen, keine sonst
const OUT = {
  "js/tally.js": ["https://github.com/${REPO}/releases/download/${TAG}/${name}?${once}"],
  "stats.html": [
    "https://api.github.com/repos/${REPO}/releases/tags/${TAG}",
    "https://raw.githubusercontent.com/${REPO}/stats/verlauf.csv",
    // zum Anklicken, nichts davon lädt die Seite selbst
    "https://github.com/${REPO}/blob/main/tidewar/README.md#wie-oft-wird-gespielt",
    "https://github.com/${REPO}/releases/tag/${TAG}",
  ],
};

test("Keine fremden Adressen, ausgenommen der Zähler und seine Auswertung", () => {
  const files = [...readdirSync(DIR).filter((f) => /\.(html|css|svg)$/.test(f)), ...readdirSync(join(DIR, "js")).map((f) => "js/" + f)];
  for (const f of files) {
    const s = readFileSync(join(DIR, f), "utf8"),
      all = s.match(/\b(?:https?|wss?):\/\/[^\s"'`)]+|(?<=["'`(=])\/\/[\w-]+\.[\w-]+[^\s"'`)]*/g) || [];
    assert.deepEqual(all.filter((a) => a != "http://www.w3.org/2000/svg").sort(), [...(OUT[f] || [])].sort(), f); // der Namensraum ist keine Adresse
    const asks = s.match(/\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts/g) || [];
    assert.deepEqual(asks, OUT[f] ? ["fetch("] : [], f);
  }
});

test("Die Auswertung steht für sich: vom Spiel nur die Liste der Kennzahlen, und Suchmaschinen lassen sie aus", () => {
  const s = readFileSync(join(DIR, "stats.html"), "utf8");
  // tally.js ohne Nummer: Eine zehn Minuten alte Liste schadet hier nicht, und bei einer neuen Fassung ist nichts zu ändern
  assert.deepEqual([...s.matchAll(LINK)].map((m) => m[2] + (m[3] ? "?v=" + m[3] : "")), ["icon.svg", "index.html", "js/tally.js"]);
  assert.match(s, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.doesNotMatch(s, /Tally\.(hit|init)/, "wer sich die Zahlen ansieht, zählt nicht mit");
  assert.match(readFileSync(join(DIR, "README.md"), "utf8"), /^## Wie oft wird gespielt\?$/m, "dorthin zeigt der Verweis am Ende der Seite");
});

test("Werkstattseiten: Im Netz führen sie nichts aus, was in ihrer Adresse steht", { skip: chromePath() ? false : "kein Chrome oder Edge gefunden (CHROME_PATH setzen)", timeout: 180000 }, async () => {
  // Sie nehmen zum Ausprobieren Code und Dateinamen aus der Adresse. Das Repository liegt mit ihnen offen im Netz: Dort könnte
  // sonst jeder Link im Namen des Spiels tun, was er will.
  // Erlaubt ist nur diese Zeile und das bloße Nachsehen, ob ein Schalter dasteht
  const dev = join(ROOT, "tests/dev"),
    ok = [`URLSearchParams(/^(localhost|127\\.0\\.0\\.1)?$/.test(location.hostname) ? location.search : "")`, ".test(location.search)"];
  for (const f of readdirSync(dev)) {
    const s = ok.reduce((s, k) => s.replaceAll(k, ""), readFileSync(join(dev, f), "utf8"));
    assert.deepEqual(s.match(/location\.(search|hash|href)|URLSearchParams/g) || [], [], f);
  }
  const js = encodeURIComponent("window.boese_ = 1"),
    pages = [`menu.html?js=${js}`, `hud.html?js=${js}`, `play3d.html?gfx=low&js=${js}`, `classic.html?js=${js}`, `fx.html?gfx=low&fx=js:x&js=${js}`, `props.html?code=${js}`, `view.html?get=${js}`],
    /** Millisekunden, bis der Code gelaufen ist, höchstens ms; 0, wenn er nicht läuft. */
    ran = async (P, url, ms) => {
      await P.goto(url);
      for (const t = performance.now(); performance.now() - t < ms; await new Promise((r) => setTimeout(r, 50))) if (await P.eval("window.boese_ || 0")) return performance.now() - t + 1;
      return 0;
    };
  const srv = await serve(ROOT),
    [near, far] = await Promise.all([launch({ w: 800, h: 600 }), online({ w: 800, h: 600 })]);
  try {
    for (const p of pages) {
      const a = await ran(near.page, srv.url + "tests/dev/" + p, 30000);
      assert.ok(a, `Gegenprobe ${p}: Am eigenen Rechner läuft der Code, sonst prüft der Test nichts`);
      // Im Netz so lange warten, wie er hier gebraucht hat, und noch eine gute Weile
      assert.equal(await ran(far.page, new URL("../tests/dev/" + p, HOME).href, a * 1.5 + 1200), 0, p);
    }
  } finally {
    await Promise.all([near.close(), far.close()]);
    srv.close();
  }
});

test("Neu laden kurz nach der Veröffentlichung: Der Browser mischt die neue Fassung nicht mit der alten", { skip: chromePath() ? false : "kein Chrome oder Edge gefunden (CHROME_PATH setzen)", timeout: 90000 }, async () => {
  // Die vorige Fassung: dieselben Dateinamen, eine Nummer kleiner, anderer Inhalt
  const before = (path) =>
    path == "/tidewar/" ? HTML.replace(LINK, (all, k, f, v) => (v ? `${k}="${f}?v=${v - 1}"` : all)) : path.endsWith(".js") ? "window.old_ = (window.old_ || 0) + 1;" : path.endsWith(".css") ? "body { opacity: 0.5 }" : null;
  let own = before;
  const srv = await serve(ROOT, { age: 600, own: (p) => own(p) }),
    b = await launch({ w: 1000, h: 700 }),
    P = b.page;
  try {
    await P.goto(srv.url + "tidewar/");
    assert.equal(await P.eval("window.old_"), readdirSync(join(DIR, "js")).length, "die vorige Fassung ist geladen");
    P.errors.length = 0;
    own = () => null;
    await P.c.send("Page.reload", { ignoreCache: false });
    await P.waitFor(`window.frames_ > 3 && !!document.querySelector("#boot.off")`, 30000);
    assert.deepEqual(await P.eval(`[window.old_ || 0, getComputedStyle(document.body).opacity, Menu.page]`), [0, "1", "title"]);
    assert.deepEqual(P.errors, []);
  } finally {
    await b.close();
    srv.close();
  }
});
