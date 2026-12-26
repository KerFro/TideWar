// Baut tidewar/js/art.js aus der Vorlage art.src.js und den Figuren in figures/.
//   node tools/portraits/build.mjs              alle Figuren neu rechnen
//   node tools/portraits/build.mjs nyx pell     nur diese, die übrigen bleiben, wie sie in art.js stehen
//   node tools/portraits/build.mjs --template   nichts rechnen, nur Änderungen an der Vorlage übernehmen
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Script } from "node:vm";
import { Worker } from "node:worker_threads";
import { measure } from "./lib/figure.mjs";
import { image, H } from "./lib/march.mjs";
import { GRID } from "./lib/tones.mjs";
import { fill, names, read, sheets } from "./pack.mjs";

const start = Date.now(),
  TARGET = new URL("../../tidewar/js/art.js", import.meta.url),
  text = (url) => readFileSync(url, "utf8").replace(/\r\n/g, "\n"),
  template = text(new URL("art.src.js", import.meta.url)),
  old = existsSync(TARGET) ? text(TARGET) : "",
  all = names(template),
  args = process.argv.slice(2),
  onlyTemplate = args.includes("--template"),
  wanted = args.filter((a) => a != "--template"),
  unknown = wanted.filter((a) => !all.includes(a));
if (unknown.length) {
  console.error(`Nicht in CAST (art.src.js): ${unknown.join(" ")}. Es gibt ${all.join(" ")} und --template.`);
  process.exit(1);
}
new Script(template, { filename: "tools/portraits/art.src.js" }); // meldet Tippfehler, bevor gerechnet wird

/** Verteilt Aufgaben auf alle Kerne und sammelt die Antworten in derselben Reihenfolge */
async function run(jobs) {
  const out = [];
  let next = 0;
  const thread = () =>
    new Promise((ok, fail) => {
      const w = new Worker(new URL("lib/worker.mjs", import.meta.url)),
        give = () => (next < jobs.length ? w.postMessage([next, jobs[next++]]) : w.terminate().then(ok));
      w.on("message", ([i, result]) => {
        out[i] = result;
        give();
      });
      w.on("error", fail);
      give();
    });
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), jobs.length) }, thread));
  return out;
}

/** Rechnet die Figuren list: { figur: { cam, nose, eye, body, head, … } } als Quelltext */
async function compute(list) {
  const figs = {},
    imgs = {},
    parts = {};
  for (const who of list) {
    figs[who] = (await import(`./figures/${who}.mjs`)).default;
    imgs[who] = Object.fromEntries(Object.keys(figs[who].layers).map((layer) => [layer, image()]));
  }
  const each = (f) => list.flatMap((who) => Object.keys(figs[who].layers).flatMap((layer) => f(who, layer)));
  // erst alle Bilder in Streifen von acht Zeilen, dann je Stoff Umriss und Tonflächen
  await run(
    each((who, layer) =>
      Array.from({ length: Math.ceil(H / 8) }, (_, i) => ({
        who, layer, img: imgs[who][layer], from: i * 8, to: Math.min(H, i * 8 + 8),
      }))
    )
  );
  const jobs = each((who, layer) => {
      const order = Object.keys(figs[who].layers),
        later = order.slice(order.indexOf(layer) + 1).map((l) => [imgs[who][l], l == "head" ? 7 : 3]);
      return Object.keys(figs[who].layers[layer]).map((mat) => ({ who, layer, mat, img: imgs[who][layer], later }));
    }),
    done = await run(jobs);
  for (const who of list) {
    const { pose: p, layers, rimX = 120 } = figs[who],
      d = measure(figs[who]);
    parts[who] = {
      cam: [p.yaw, p.pitch, p.roll, p.S, p.cx, p.cy].join(", "),
      nose: [d.noW, d.noL, d.noZ].join(", "),
      eye: `x: ${d.eyX}, y: ${d.eyY}, z: ${d.eyZ}, r: ${d.eyR},`,
    };
    for (const layer in layers)
      parts[who][layer] = sheets(
        jobs.flatMap((job, i) => {
          if (job.who != who || job.layer != layer || !done[i]) return []; // null: Stoff nirgends zu sehen
          const { base, rim, pal } = layers[layer][job.mat];
          return { mat: pal || job.mat, base, ...done[i], rim: rim && Math.round(rimX * GRID) };
        })
      );
  }
  return parts;
}

// Was nicht gerechnet wird, kommt aus der vorhandenen art.js; was dort noch fehlt, wird immer gerechnet
const parts = Object.fromEntries(all.map((who) => [who, read(old, who)])),
  list = all.filter((who) => !parts[who] || (!onlyTemplate && (!wanted.length || wanted.includes(who))));
if (list.length) {
  console.log(`Rechne ${list.join(", ")} auf ${availableParallelism()} Kernen …`);
  Object.assign(parts, await compute(list));
}
const art = fill(template, parts);
writeFileSync(TARGET, art);
const size = (Buffer.byteLength(art) / 1024).toFixed(1),
  took = ((Date.now() - start) / 1000).toFixed(1);
console.log(`tidewar/js/art.js ${art == old ? "unverändert" : "geschrieben"}: ${size} KB, ${took} s`);
