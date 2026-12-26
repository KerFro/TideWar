// Läuft auf jedem Kern und rechnet, was build.mjs verteilt: Zeilen eines Bildes oder die Flächen eines Stoffs.
import { parentPort } from "node:worker_threads";
import { field } from "./figure.mjs";
import { march } from "./march.mjs";
import { tones } from "./tones.mjs";

const scenes = {}; // Abstandsfelder je Figur und Lage
parentPort.on("message", async ([i, { who, layer, img, from, to, mat, later }]) => {
  const fig = (await import(`../figures/${who}.mjs`)).default,
    mats = Object.keys(fig.layers[layer]);
  let result = null;
  if (mat) result = tones(img, mats.indexOf(mat), fig.layers[layer][mat], later);
  else march((scenes[who + layer] ||= field(fig, layer)), mats, img, from, to);
  parentPort.postMessage([i, result]);
});
