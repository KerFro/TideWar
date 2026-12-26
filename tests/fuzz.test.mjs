// Dauertests in mehreren Threads: Zufallspartien, wildes Klicken und KI gegen KI auf allen Karten.
import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "./lib/pool.mjs";

const GAMES = new URL("./lib/games.mjs", import.meta.url).href;

test("Zufallspartien: kein Regelbruch, Ereignisse ergeben genau den neuen Stand", async () => {
  const l = await pool(GAMES, "wildGame", [...Array(60).keys()]),
    s = l.reduce((a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])));
  console.log("   " + JSON.stringify(s));
  assert.ok(s.ein > 100 && s.aus > 50 && s.befehle > 100);
});
test("Kleine dichte Bretter: niemand steht wieder auf, die Vorschau stimmt genau, Takte ergeben den neuen Stand", async () => {
  // Mehr davon: node --test tests/fuzz.test.mjs mit BRETTER=5000
  const l = await pool(GAMES, "denseGame", [...Array(+process.env.BRETTER || 500).keys()]),
    s = l.reduce((a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])));
  console.log("   " + JSON.stringify(s));
  assert.ok(s.genau > 500 && s.befehle > 500);
});
test("Wildes Klicken in jedem Augenblick: Planung bleibt gültig, Laden und Wiederholung ergeben dieselbe Partie", async () => {
  // Mehr davon: node --test tests/fuzz.test.mjs mit KLICKS=500
  const l = await pool(GAMES, "clickGame", [...Array(+process.env.KLICKS || 64).keys()]),
    s = l.reduce((a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])));
  console.log("   " + JSON.stringify(s));
  assert.ok(s.partien > l.length * 0.9 && s.nochmal > l.length * 3 && s.laden > l.length * 3 && s.zusehen > l.length * 50);
});
test("KI gegen KI: nur gültige Befehle auf allen Karten", async () => {
  const l = await pool(
    GAMES,
    "aiGame",
    [...Array(10).keys()].map((n) => [n, n % 5, 80]),
  );
  console.log("   " + l.map((g) => `K${g.map + 1}:${g.over || "-"}/${g.why || "offen"}/R${g.rd}`).join("  "));
});
