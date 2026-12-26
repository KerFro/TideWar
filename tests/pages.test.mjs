// Neue Fassung unter derselben Adresse. GitHub Pages erlaubt Browsern, jede Datei zehn Minuten lang aus dem eigenen Speicher
// zu nehmen. Wer die vorige Fassung eben noch offen hatte, bekäme sonst die neue Seite mit alten Skripten, und nichts startet.
// Deshalb trägt in index.html jede Datei die Nummer der Fassung (?v=2). Sie steigt mit jeder Veröffentlichung.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromePath, launch, ROOT, serve } from "./lib/chrome.mjs";

const DIR = join(ROOT, "tidewar"),
  LINK = /(src|href)="([^"?]+)(?:\?v=(\d+))?"/g,
  HTML = readFileSync(join(DIR, "index.html"), "utf8"),
  links = [...HTML.matchAll(LINK)].map(([, , file, v]) => ({ file, v }));

test("index.html lädt jede Datei genau einmal, alle mit derselben Nummer", () => {
  const files = [...readdirSync(DIR).filter((f) => /\.(css|svg)$/.test(f)), ...readdirSync(join(DIR, "js")).map((f) => "js/" + f)];
  assert.deepEqual(links.map((l) => l.file).sort(), files.sort());
  assert.ok(links[0].v > 0 && links.every((l) => l.v == links[0].v), "verschiedene Nummern: " + [...new Set(links.map((l) => l.v))]);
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
