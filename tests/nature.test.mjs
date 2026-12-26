// Prüft Bäume, Büsche, Kräuter und Steine aus nature.js: jede Art in drei Gestalten und drei Fassungen, heile Zahlen, sparsam,
// passend zum groben Körper, den Sichtprüfung und Umriss verwenden.
import test from "node:test";
import assert from "node:assert/strict";
import { core } from "./lib/core.mjs";

const { Nature: N, Props, BIOME } = core(["shape", "nature", "props"], ["Nature", "Props"]);
const LANDS = Object.keys(BIOME),
  // Dreiecke je Fassung
  MAX = { tree: [2600, 520, 170], stone: [2100, 530, 150], herb: [1100, 330, 110] },
  /** Alles, was nature.js in einer Landschaft zeichnet, je [Name, Sorte] */
  green = (b) => {
    const S = Props.set(b),
      sort = (l, k) => [...new Set(l)].filter((n) => N.has(n)).map((n) => [n, N.ROCKS[n] ? "stone" : k]);
    return [...sort([...S.trees, ...S.yard], "tree"), ...sort(S.rocks, "stone"), ...sort([...S.plants, ...S.extras, ...S.shore, "prick"], "herb")];
  };
const all = LANDS.flatMap((b) => green(b).flatMap(([n, kind]) => [0, 1, 2].map((i) => ({ b, n, kind, i, g: N.grow(n, b, i) }))));

test("Pflanzen haben heile Netze und Bilder ihrer Landschaft", () => {
  for (const b of LANDS) assert.ok(green(b).length >= 12, `${b}: nur ${green(b).length} Arten aus nature.js`);
  const kinds = Object.values(N.KIND);
  for (const { b, n, g } of all)
    for (const m of g.lods) {
      const f = new Float32Array(m.data),
        i8 = new Int8Array(m.data),
        u8 = new Uint8Array(m.data),
        S = N.SIZE,
        v = m.data.byteLength / S;
      assert.ok(m.n > 0 && m.n % 3 == 0 && Number.isInteger(v), n);
      let bad = 0;
      for (const i of m.index) if (i >= v) bad++;
      for (let k = 0; k < v; k++) {
        for (let e = 0; e < 3; e++) if (!(Math.abs(f[k * 7 + e]) < 1.4)) bad++;
        const l = Math.hypot(i8[k * S + 12], i8[k * S + 13], i8[k * S + 14]);
        if (l < 118 || l > 136 || i8[k * S + 15] < 0) bad++;
        // Schicht: ein Bild, das es in dieser Landschaft gibt, oder ein Werkstoff aus KIND
        const q = u8[k * S + 20];
        if (!kinds.includes(q) && q >= N.SHEET[b].length) bad++;
      }
      assert.equal(bad, 0, `${n}/${b}: ${bad} kaputte Werte`);
    }
});

test("drei Fassungen, jede deutlich sparsamer als die vorige", () => {
  for (const { b, n, kind, g } of all) {
    const T = g.lods.map((m) => m.n / 3);
    assert.ok(T[0] > T[1] && T[1] >= T[2], `${n}/${b}: ${T} Dreiecke`);
    assert.ok(T.every((t, i) => t <= MAX[kind][i]), `${n}/${b}: ${T} Dreiecke, erlaubt ${MAX[kind]}`);
  }
});

test("Bäume stehen auf dem Boden und lassen den Süden des Felds frei", () => {
  for (const { b, n, kind, i, g } of all) {
    for (const m of g.lods) assert.ok(m.box[0][1] <= 0.03, `${n}/${b} schwebt`);
    if (kind != "tree") continue;
    assert.ok(g.h > 0.4 && g.h < 1.15, `${n}/${b}: ${g.h.toFixed(2)} hoch`);
    // Karten sind an den Rändern leer, deshalb zählt der Plan: Ballen und Astspitzen bleiben innerhalb von 0,5
    assert.ok(g.r < 0.62, `${n}/${i}: ${g.r.toFixed(2)} breit`);
    for (const { c, r } of g.plan.puffs) assert.ok(Math.hypot(c[0], c[2]) + r * 0.8 < 0.52, `${n}/${i}: reicht bis ${(Math.hypot(c[0], c[2]) + r).toFixed(2)}`);
  }
});

test("Gestalten unterscheiden sich, gleiche Aufrufe nicht", () => {
  const key = (g) => Buffer.from(g.lods[1].data).toString("base64").slice(0, 4000);
  for (const b of LANDS)
    for (const [n] of green(b)) {
      assert.notEqual(key(N.grow(n, b, 0)), key(N.grow(n, b, 1)), n);
      assert.equal(key(N.grow(n, b, 2)), key(N.grow(n, b, 2)), n);
    }
});
