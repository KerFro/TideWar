// Zufallsspieler: klickt, zieht und tippt wild durch das ganze Spiel und meldet Fehler in der Konsole, hängende Phasen und
// eingefrorene Bilder. Zwischendurch lädt er neu, ändert Fenster, Güte und Ansicht und nimmt der Seite die Grafikkarte weg.
// Er spielt in Echtzeit, also nie zweimal gleich: kein Testlauf mit festem Ergebnis, sondern ein Werkzeug vor größeren
// Änderungen.
//   node tests/affe.mjs                                   neun Spieler nebeneinander, je 45 Sekunden
//   node tests/affe.mjs --dauer 120 --saat 40 --n 4       länger, mit anderen Zufallszahlen, nur vier
//   node tests/affe.mjs --nur "mission=below"             ein Spieler mit dieser Adresse
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, serve, sleep } from "./lib/chrome.mjs";

const arg = (k, d) => (process.argv.includes("--" + k) ? process.argv[process.argv.indexOf("--" + k) + 1] : d),
  SECS = +arg("dauer", 45),
  SEED = +arg("saat", 1),
  ONLY = arg("nur", null),
  FOG = "&opt=" + encodeURIComponent('{"fog":1,"wx":1}'),
  JOBS = [
    ["", 1280, 800],
    ["quick=k1", 1280, 800],
    ["quick=k3" + FOG, 1600, 900],
    ["quick=k4", 390, 844, 1],
    ["quick=k5&mode=hot" + FOG, 1280, 800],
    ["quick=k2&view=2d", 1280, 800],
    ["mission=causeway", 1280, 800],
    ["mission=below", 844, 390, 1],
    ["film", 1280, 800],
  ],
  KEYS = [..."qerfvghnmcxzyuioplkstw123+-? ", "Tab", "Escape", "Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Delete", "Backspace"];

async function player(srv, [query, w, h, mobile], seed) {
  let s = seed * 7919 + 13,
    last = "",
    since = Date.now(),
    acts = 0,
    round = 0,
    bad = "";
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff,
    int = (n) => Math.floor(rnd() * n),
    pick = (l) => l[int(l.length)],
    hist = [],
    b = await launch({ w, h, mobile: !!mobile }),
    P = b.page,
    up = () => P.waitFor("window.frames_ > 3 && document.querySelector('#boot.off')", 40000);
  /** Was er tut: [Häufigkeit, Name, Handlung]. st = Stand der Partie davor. */
  const DO = [
    [30, "klick", () => P.click(int(w), int(h))],
    [6, "rechtsklick", () => P.click(int(w), int(h), "right")],
    [8, "ziehen", () => P.drag(int(w), int(h), int(w), int(h))],
    [4, "rad", () => P.wheel(int(w), int(h), int(800) - 400)],
    [18, "taste", () => P.key(pick(KEYS))],
    // Irgendein sichtbarer Knopf in Menü, Leisten oder Fenstern
    [
      24,
      "knopf",
      () =>
        P.eval(`(() => {
          const l = [...document.querySelectorAll("button:not([disabled]), [role=button], input[type=checkbox]")].filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width > 4 && r.height > 4 && r.top < innerHeight && r.left < innerWidth && b.checkVisibility() && !b.closest("[inert]");
          }), b = l[Math.floor(${rnd()} * l.length)];
          if (b) b.click();
          return b ? (b.dataset.a || b.dataset.k || b.dataset.do || "") + " " + b.textContent.trim().slice(0, 20) : "";
        })()`),
    ],
    // Damit Runden vergehen: Befehle vom Stab, abschließen, vorspulen
    [
      9,
      "weiterspielen",
      (st) => {
        if (st.phase == "play") return P.eval("Game.skip(2); 0");
        if (st.phase == "pass") return P.eval(`document.querySelector("[data-a=go]")?.click(); 0`);
        if (st.phase == "plan" && !st.page && !st.modal) return P.eval("Game.advise(1); Game.end(); 0");
      },
    ],
    [2, "menü zu", (st) => st.page && P.eval("Menu.back(); 0")],
    [
      0.8,
      "neu laden",
      async () => {
        await P.goto(srv.url + "tidewar/index.html?mute");
        await up();
        await P.eval(`document.querySelector("[data-k=resume]")?.click(); 0`);
      },
    ],
    [0.6, "fenster", () => P.c.send("Emulation.setDeviceMetricsOverride", { width: 320 + int(1500), height: 320 + int(800), deviceScaleFactor: 1, mobile: !!mobile })],
    [0.6, "güte", () => P.eval(`Save.set("gfx", "${pick(["low", "mid", "high", "ultra", "auto"])}"); 0`)],
    [
      0.5,
      "ansicht",
      async () => {
        await P.eval(`Save.set("view", "${pick(["2d", "3d"])}"); 0`);
        await sleep(1000);
        await up();
      },
    ],
    [
      0.5,
      "grafikkarte weg",
      async () => {
        await P.eval(`(() => {
          const x = GL.gl && !GL.lost && GL.gl.getExtension("WEBGL_lose_context");
          if (x) x.loseContext(), setTimeout(() => x.restoreContext(), 700);
        })()`);
        await sleep(1500);
      },
    ],
  ];
  const all = DO.reduce((a, d) => a + d[0], 0);
  try {
    await P.goto(srv.url + "tidewar/index.html?mute&" + query);
    await up();
    await P.eval(`Save.set("confirm", false); 0`);
    for (const t0 = Date.now(); Date.now() - t0 < SECS * 1000 && !P.errors.length && !bad; acts++) {
      const st = JSON.parse(
          await P.eval(`JSON.stringify({ phase: Game.phase, rd: Game.S ? Game.S.rd : 0, page: Menu.page, modal: UI.modal, halt: !!Game.pause, mode: Game.mode })`),
        ),
        now = [st.phase, st.rd, st.page, st.modal, st.halt].join();
      round = Math.max(round, st.rd);
      if (now != last) (last = now), (since = Date.now());
      // Vom Titel aus weiter in eine Partie, sonst bliebe er im Menü
      if (st.page == "title" && Date.now() - since > 5000)
        await P.eval(`App.play({ mode: "ai", map: Gen.list[Math.floor(${rnd()} * Gen.list.length)].id, lvl: ${1 + int(4)}, opt: { fog: ${int(2)} } }); 0`);
      if (st.phase == "play" && st.mode != "demo" && !st.page && !st.modal && !st.halt && Date.now() - since > 30000) bad = "Phase hängt: " + now;
      let r = rnd() * all;
      const d = DO.find((x) => (r -= x[0]) < 0) || DO[0],
        x = await d[2](st);
      hist.push(d[1] + (typeof x == "string" ? " " + x : ""));
      if (hist.length > 16) hist.shift();
      await sleep(rnd() * 60);
    }
    const f = await P.eval("window.frames_");
    await sleep(800);
    if (!bad && (await P.eval("window.frames_")) <= f) bad = "Das Bild steht";
  } catch (e) {
    bad = e.message;
  }
  if (P.errors.length) bad = P.errors.slice(0, 2).join("\n    ");
  console.log(`${bad ? "✖" : "✔"} ${(query || "Titel").padEnd(18).slice(0, 34)} ${w}×${h}  Saat ${seed}: ${acts} Handlungen, bis Runde ${round}`);
  if (bad) {
    const f = join(tmpdir(), `tidewar-affe-${seed}.png`);
    await P.shot(f).catch(() => {});
    console.log(`    ${bad.slice(0, 1200)}\n    zuletzt: ${hist.join(" · ")}\n    Bild: ${f}`);
  }
  await b.close();
  return !bad;
}

const srv = await serve(),
  jobs = ONLY != null ? [[ONLY, 1280, 800]] : JOBS.slice(0, +arg("n", JOBS.length)),
  ok = await Promise.all(jobs.map((j, i) => player(srv, j, SEED + i)));
srv.close();
process.exit(ok.every(Boolean) ? 0 : 1);
