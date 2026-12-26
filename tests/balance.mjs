// Misst die Spielbalance: Die KI spielt viele Partien gegen sich selbst und druckt Tabellen.
//   node tests/balance.mjs                      alles, gut eine Minute auf 12 Threads
//   node tests/balance.mjs karten n=5           nur ein Teil, fünfmal so viele Partien (schmalere Streuung)
//   THREADS=6 node tests/balance.mjs stufen     weniger Threads, wenn nebenher anderes läuft
// Teile: karten neue stufen kommandeure bau gegner zeit. Weitere Angaben: stufe=3 (sonst 2), saat=1000 (andere Partien).
// Jede Zahl hat eine Streuung (±, 95 %): Ein Ziel gilt als verfehlt, wenn auch der Rand der Streuung daneben liegt.
import { availableParallelism } from "node:os";
import { COS, SCRIPTS, game, kern, maps, span, tally } from "./lib/league.mjs";
import { pool } from "./lib/pool.mjs";

const PARTS = ["karten", "neue", "stufen", "kommandeure", "bau", "gegner", "zeit"],
  arg = process.argv.slice(2),
  bad = arg.filter((a) => !PARTS.includes(a) && !/^(n|stufe|saat)=\d+$/.test(a));
if (bad.length) {
  console.error(`Unbekannt: ${bad.join(", ")}. Teile: ${PARTS.join(" ")}; dazu n=, stufe=, saat=`);
  process.exit(1);
}
const val = (k, d) => +(arg.find((a) => a.startsWith(k + "=")) || k + "=" + d).split("=")[1],
  some = PARTS.filter((p) => arg.includes(p)),
  todo = some.length ? some : PARTS,
  N = val("n", 1),
  LV = val("stufe", 2),
  SEED = val("saat", 0),
  THREADS = +process.env.THREADS || Math.max(2, Math.min(12, availableParallelism() >> 1)),
  t0 = performance.now(),
  KLASSISCH = ["k1", "k2", "k3", "k4", "k5"],
  NAME = Object.fromEntries(maps().map((m) => [m.id, m.n]));

// ---------- Partien ----------
const jobs = [];
/** Meldet Partien an; liefert eine Funktion, die nach dem Lauf ihre Ergebnisse herausgibt. */
function plan(l) {
  const a = jobs.length;
  jobs.push(...l);
  return () => R.slice(a, a + l.length);
}
/** Zwei Kommandeure zur Partie k; benachbarte Partien tauschen die Seiten. */
function pair(k) {
  const a = COS[k % 6],
    b = COS[(k * 5 + 1 + ((k / 6) | 0)) % 6];
  return [a, b];
}
const mirror = (map, n, lvl) =>
  Array.from({ length: n }, (_, i) => {
    const k = i >> 1,
      co = pair(k);
    return { map, seed: 7000 + SEED + k, fog: k % 3 == 2 ? 1 : 0, co: i & 1 ? [co[1], co[0]] : co, who: [lvl, lvl] };
  });
/** a gegen b auf den klassischen Karten, jede Partie auch mit getauschten Seiten. a spielt Seite 1 + i % 2. */
const versus = (a, b, n) =>
  Array.from({ length: n }, (_, i) => {
    const k = i >> 1;
    return { map: KLASSISCH[k % 5], seed: 30000 + SEED + k, fog: k % 3 == 2 ? 1 : 0, co: pair(k), who: i & 1 ? [b, a] : [a, b] };
  });

const on = (p) => todo.includes(p),
  LADDER = [
    [2, 1, 60],
    [3, 2, 60],
    [4, 3, 24],
    [4, 1, 24],
  ],
  far = maps().filter((m) => !KLASSISCH.includes(m.id)).map((m) => m.id),
  G = {
    karten: on("karten") || on("bau") ? KLASSISCH.map((m) => plan(mirror(m, 40 * N, LV))) : [],
    neue: on("neue") ? far.map((m) => plan(mirror(m, 8 * N, LV))) : [],
    stufen: on("stufen") ? LADDER.map(([a, b, n]) => plan(versus(a, b, n * N))) : [],
    gegner: on("gegner") ? SCRIPTS.map((s) => plan(versus(LV, s, 10 * N))) : [],
  },
  duels = [];
if (on("kommandeure"))
  for (let k = 0; k < 2 * N; k++)
    for (const a of COS)
      for (const b of COS)
        if (a != b)
          for (let m = 0; m < 5; m++)
            duels.push({
              map: KLASSISCH[m],
              seed: 100000 + SEED + k * 1000 + COS.indexOf(a) * 6 + COS.indexOf(b) + m * 97,
              fog: (k + m) % 3 == 2 ? 1 : 0,
              co: [a, b],
              who: [LV, LV],
            });
const duel = plan(duels);
if (jobs.length) console.log(`${jobs.length} Partien auf ${Math.min(THREADS, jobs.length)} Threads …`);
const R = jobs.length ? await pool(new URL("./lib/league.mjs", import.meta.url).href, "game", jobs, THREADS) : [];

// ---------- Tabellen ----------
const pct = (x) => (100 * x).toFixed(1).padStart(5) + " %",
  aim = (x, e, lo, hi) => (x >= lo && x <= hi ? "ok" : x + e >= lo && x - e <= hi ? "im Streubereich" : "VERFEHLT"),
  head = (s) => console.log("\n" + s + "\n" + "-".repeat(s.length)),
  row = (...l) => console.log(l.join("  ")),
  long = (l) => {
    const s = span(l, [0.1, 0.25, 0.5, 0.75, 0.9]);
    return s.map((x) => (x > 900 ? "–" : x)).join("/");
  },
  avg = (l, f) => l.reduce((s, x) => s + f(x), 0) / Math.max(1, l.length);

function sides(ids, get, lo, hi) {
  const all = [];
  ids.forEach((id, i) => {
    const l = get[i](),
      t = tally(l, () => 1);
    all.push(...l);
    row(
      NAME[id].padEnd(20),
      `Seite 1: ${pct(t.q)} ±${(100 * t.e).toFixed(0).padStart(2)}`,
      aim(t.q, t.e, lo, hi).padEnd(15),
      `unentschieden ${t.draw} offen ${t.open}`.padEnd(26),
      `Runden ${long(l)}`,
    );
  });
  const t = tally(all, () => 1),
    fast = all.filter((r) => r.over && r.rd <= 20).length / all.length;
  row(
    "zusammen".padEnd(20),
    `Seite 1: ${pct(t.q)} ±${(100 * t.e).toFixed(0).padStart(2)}`,
    aim(t.q, t.e, lo, hi).padEnd(15),
    `unentschieden ${t.draw} offen ${t.open}`.padEnd(26),
    `Runden ${long(all)}, bis Runde 20 ${pct(fast).trim()}`,
  );
  return all;
}

if (on("karten")) {
  head(`Klassische Karten, Stufe ${LV} gegen sich selbst (Ziel: Seite 1 gewinnt 45–55 %, unter 5 % offen nach 80 Runden)`);
  const all = sides(KLASSISCH, G.karten, 0.45, 0.55),
    open = all.filter((r) => !r.over).length / all.length;
  row(`offen ${pct(open).trim()} ${open < 0.05 ? "ok" : "VERFEHLT"}; Runden = 10/25/50/75/90 % aller Partien waren bis dahin entschieden`);
  row(`je Runde ${avg(all, (r) => r.fights).toFixed(1)} Gefechte, auf dem Höhepunkt ${avg(all, (r) => r.most).toFixed(0)} Einheiten`);
}
if (on("neue")) {
  head(`Weitere feste Karten, Stufe ${LV} gegen sich selbst`);
  sides(far, G.neue, 0.45, 0.55);
}
if (on("stufen")) {
  head("Spielstärke (Ziel: jede Stufe schlägt die vorige in mindestens 70 %, Stufe 4 schlägt Stufe 1 in 97 %)");
  LADDER.forEach(([a, b], i) => {
    const l = G.stufen[i](),
      t = tally(l, (k) => 1 + (k & 1));
    row(
      `Stufe ${a} gegen ${b}`.padEnd(20),
      `${pct(t.q)} ±${(100 * t.e).toFixed(0).padStart(2)}`,
      aim(t.q, t.e, a - b > 1 ? 0.97 : 0.7, 1).padEnd(15),
      `${t.win}:${t.loss} offen ${t.open + t.draw}`.padEnd(16),
      `Runden ${long(l)}`,
    );
  });
}
if (on("kommandeure")) {
  head(`Kommandeure, Stufe ${LV}, jeder gegen jeden (Ziel: 44–56 %)`);
  const { CO } = kern(),
    l = duel();
  row("".padEnd(16), "Siege".padEnd(12), "".padEnd(15), COS.map((c) => c.slice(0, 5).padStart(5)).join(" "), "  Befehle je Partie");
  for (const c of COS) {
    const mine = l.map((r, i) => [r, duels[i].co.indexOf(c) + 1, duels[i].co]).filter((x) => x[1]),
      t = tally(mine.map((x) => x[0]), (i) => mine[i][1]),
      vs = COS.map((d) => {
        const m = mine.filter((x) => x[2].includes(d));
        return d == c ? "  –  " : (100 * tally(m.map((x) => x[0]), (i) => m[i][1]).q).toFixed(0).padStart(5);
      });
    row(
      CO[c].n.padEnd(16),
      `${pct(t.q)} ±${(100 * t.e).toFixed(0).padStart(2)}`,
      aim(t.q, t.e, 0.44, 0.56).padEnd(15),
      vs.join(" "),
      "  " + CO[c].pw.map((w, i) => `${w.n} ${(l.reduce((s, r) => s + (r.power[c + i]?.n || 0), 0) / mine.length).toFixed(1)}`).join(", "),
    );
  }
}
if (on("bau")) {
  head(`Bauanteile, Stufe ${LV} (Ziel: keine Einheit über 30 % des ausgegebenen Geldes)`);
  const { UN } = kern(),
    sum = {},
    trade = {};
  for (const r of [...G.karten.flatMap((f) => f()), ...duel()]) {
    for (const b of r.built) for (const k in b) sum[k] = (sum[k] || 0) + b[k] * UN[k].c;
    for (const k in r.trade) {
      trade[k] = trade[k] || [0, 0];
      trade[k][0] += r.trade[k].deal;
      trade[k][1] += r.trade[k].loss;
    }
  }
  const all = Object.values(sum).reduce((a, b) => a + b, 0),
    l = Object.keys(UN)
      .filter((k) => !UN[k].off)
      .map((k) => [k, (sum[k] || 0) / all])
      .sort((a, b) => b[1] - a[1]);
  for (let i = 0; i < l.length; i += 4)
    row(
      ...l.slice(i, i + 4).map(([k, q]) => {
        const [d, v] = trade[k] || [0, 0];
        return `${UN[k].n.padEnd(17)}${pct(q)}${UN[k].armed ? `  Tausch ${(d / Math.max(1, v)).toFixed(1)}` : "".padEnd(12)}  `;
      }),
    );
  row(`höchster Anteil ${pct(l[0][1]).trim()} ${l[0][1] <= 0.3 ? "ok" : "VERFEHLT"}; Tausch = angerichteter durch erlittenen Schaden in Geld`);
}
if (on("gegner")) {
  head(`Stufe ${LV} gegen einfache Spielweisen`);
  const WHAT = { tanks: "Panzersturm", navy: "Flotte zuerst", air: "Luftwaffe zuerst", turtle: "Einigeln", raid: "Handstreich im Transporter", idle: "tut nichts" };
  SCRIPTS.forEach((s, i) => {
    const l = G.gegner[i](),
      t = tally(l, (k) => 1 + (k & 1));
    row((WHAT[s] || s).padEnd(27), `${pct(t.q)} ±${(100 * t.e).toFixed(0).padStart(2)}`, `${t.win}:${t.loss} offen ${t.open + t.draw}`.padEnd(16), `Runden ${long(l)}`);
  });
}
if (on("zeit")) {
  head("Rechenzeit je Zug auf der größten klassischen Karte, ein Thread (Ziel: Stufe 3 unter 150 ms, Stufe 4 unter 600 ms im Mittel)");
  for (const lvl of [1, 2, 3, 4]) {
    const r = game({ map: "k5", seed: 5, co: ["holt", "brandt"], who: [lvl, lvl], max: 30 });
    row(`Stufe ${lvl}`, `Mittel ${avg(r.ms, (x) => x).toFixed(0).padStart(4)} ms`, `Höchstwert ${Math.max(...r.top).toFixed(0).padStart(4)} ms`, `bis zu ${r.most} Einheiten`);
  }
}
console.log(`\n${((performance.now() - t0) / 1000).toFixed(0)} s`);
