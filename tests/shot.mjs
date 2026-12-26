// Screenshot-Werkzeug für die Entwicklung.
//   node tests/shot.mjs out.png [--url tidewar/index.html] [--w 1280] [--h 800] [--dpr 1] [--mobile]
//        [--no-webgl] [--dark|--light] [--file] [--do "JS"]... [--wait 500]... [--click x,y]... [--key k]...
//        [--shot zwischenbild.png]... [--query "a=1&b=2"]
// Schritte (--do, --wait, --click, --clickon, --key, --shot, --until) laufen in der angegebenen Reihenfolge.
// Beim Spiel selbst wartet das Werkzeug vorher, bis es fertig geladen ist und die Kamera steht.
// Gibt Konsolenfehler aus und endet mit Code 1, wenn es welche gab.
import { launch, serve, sleep, ROOT } from "./lib/chrome.mjs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const a = process.argv.slice(2),
  o = { w: 1280, h: 800, dpr: 1, url: "tidewar/index.html", steps: [] };
let out = null;
for (let i = 0; i < a.length; i++) {
  const k = a[i];
  if (!k.startsWith("--")) {
    out = k;
    continue;
  }
  const n = k.slice(2);
  if (["do", "wait", "click", "clickon", "key", "shot", "until"].includes(n)) o.steps.push([n, a[++i]]);
  else if (n == "mobile") o.mobile = true;
  else if (n == "no-webgl") o.webgl = false;
  else if (n == "dark") o.dark = true;
  else if (n == "light") o.dark = false;
  else if (n == "file") o.file = true;
  else if (n == "logs") o.logs = true;
  else if (n == "swiftshader") o.args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
  else if (["w", "h", "dpr"].includes(n)) o[n] = +a[++i];
  else o[n] = a[++i];
}
const srv = o.file ? null : await serve(),
  b = await launch(o);
let bad = 0;
try {
  const base = o.file ? pathToFileURL(join(ROOT, o.url)).href : srv.url + o.url;
  await b.page.goto(/^https?:/.test(o.url) ? o.url : base + (o.query ? "?" + o.query : ""));
  await sleep(300);
  if (o.url == "tidewar/index.html") {
    await b.page.waitFor(`window.frames_ > 5 && document.querySelector("#boot.off, #boot.bad")`, 60000);
    await sleep(1200);
  }
  for (const [n, v] of o.steps) {
    if (n == "do") {
      const r = await b.page.eval(v);
      if (r !== undefined) console.log(typeof r == "string" ? r : JSON.stringify(r));
    }
    if (n == "wait") await sleep(+v);
    if (n == "until") await b.page.waitFor(v, 60000);
    if (n == "click") await b.page.click(...v.split(",").map(Number));
    if (n == "clickon") await b.page.clickOn(v);
    if (n == "key") await b.page.key(v == "Space" ? " " : v);
    if (n == "shot") await b.page.shot(v);
  }
  if (out) await b.page.shot(out);
} catch (x) {
  bad = 1;
  console.error("FEHLER: " + x.message);
} finally {
  if (o.logs) b.page.logs.forEach((l) => console.log("[log] " + l));
  b.page.errors.forEach((e) => console.error("[Seitenfehler] " + e));
  if (b.page.errors.length) bad = 1;
  await b.close();
  srv?.close();
}
process.exit(bad);
