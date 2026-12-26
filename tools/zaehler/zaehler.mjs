// Hält den Zähler am Leben (Bauplan §22). Läuft im Workflow .github/workflows/zaehler.yml, beliebig oft und ohne Schaden:
// Jeder Schritt sieht erst nach, was schon da ist. Bricht er mittendrin ab, macht der nächste Lauf dort weiter.
//   node tools/zaehler/zaehler.mjs                     Release und Dateien ergänzen, Stand in den Verlauf schreiben
//   node tools/zaehler/zaehler.mjs --dateien ordner    alle Zähldateien in einen Ordner legen, für ein Release von Hand
//
// Zwei Regeln, an denen die Zahlen hängen: Eine vorhandene Datei wird nie ersetzt, denn die neue zählt wieder von null. Und an
// main wird nichts geändert; der Verlauf liegt auf dem Zweig stats, der mit main nichts zu tun hat.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extend, total } from "./verlauf.mjs";

const SRC = new URL("../../tidewar/js/tally.js", import.meta.url),
  /** Die Liste der Kennzahlen, dieselbe, mit der das Spiel zählt. */
  Tally = new Function(readFileSync(SRC, "utf8") + "\nreturn Tally")(),
  NAMES = Object.keys(Tally.LIST),
  // Ein durchsichtiger Bildpunkt: Leere Dateien nimmt GitHub nicht an, und ein Bild lässt jeder Browser durch
  DOT = Buffer.from("R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", "base64"),
  BRANCH = "stats",
  FILE = "verlauf.csv";

const TITLE = "Zähler (bitte nicht löschen)",
  BODY = `Dieses Release ist keine Fassung des Spiels, sondern sein Zähler. **Bitte nicht löschen und keine Datei darin ersetzen.**

GitHub merkt sich zu jeder Datei, wie oft sie geladen wurde. Startet jemand das Spiel, lädt es im Hintergrund \`start\`, gewinnt jemand ein Gefecht, \`ai-sieg\`, und so weiter. In den Dateien selbst steht nichts, es geht nur um diese Zahlen.

- **Ansehen:** Auswertung unter \`tidewar/stats.html\` auf der Seite des Spiels
- **Was gezählt wird:** die Liste am Anfang von \`tidewar/js/tally.js\`
- **Warum es sicher ist:** Der Workflow „Zähler“ schreibt den Stand jeden Tag auf den Zweig \`${BRANCH}\` und legt fehlende Dateien wieder an.`,
  README = `# Verlauf des Zählers

\`${FILE}\` enthält je Zeile einen Zeitpunkt (Weltzeit) und wie oft jede Zähldatei des Releases \`${Tally.TAG}\` bis dahin geladen wurde. Geschrieben wird sie vom Workflow „Zähler“, gelesen von \`tidewar/stats.html\`.

Fällt eine Zahl, wurde die Datei neu angelegt und zählt wieder von null. Die Gesamtzahl ist deshalb die Summe der Zuwächse, nicht die letzte Zeile.

Dieser Zweig gehört nicht zu \`main\`: nicht zusammenführen, nicht löschen.
`;

/** Antwort von GitHub, die kein Erfolg ist. soon: Später könnte es gehen, und zwar nach wait Sekunden. */
class Refused extends Error {
  constructor(what, code, text, head) {
    let m = text;
    try {
      const j = JSON.parse(text);
      m = [j.message, ...(j.errors || []).map((e) => e.message || e.code)].filter(Boolean).join(", ");
    } catch (x) {} // Fehlerseiten von GitHub sind HTML
    super(`${what}: ${code || ""} ${m.slice(0, 300)}`);
    const later = +(head?.get("retry-after") || 0),
      full = code == 429 || (code == 403 && (later > 0 || /rate limit/i.test(m)));
    this.code = code;
    this.soon = !code || code >= 500 || full;
    this.wait = later || (full ? 60 : 0);
  }
}

/**
 * Ein Lauf. o: { api, repo, token }, für Tests auch now() und nap(ms).
 * Liefert { made: angelegte Dateien, fresh: Release neu, wrote: Verlauf geschrieben, text: Verlauf, warn: Hinweise, fail: was fehlt }
 */
export async function run({ api, repo, token, now = Date.now, nap = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const base = `${api.replace(/\/$/, "")}/repos/${repo}/`,
    out = { made: [], fresh: false, wrote: false, text: "", warn: "", fail: "" };

  /** Eine Anfrage. Liefert JSON, mit raw den Text; none: Antworten, die hier kein Fehler sind, dafür gibt es null. */
  async function ask(method, path, { body, type, raw, none = [] } = {}) {
    const what = `${method} ${path.replace(base, "")}`;
    let r, text;
    try {
      r = await fetch(path.startsWith("http") ? path : base + path, {
        method,
        headers: {
          accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
          authorization: `Bearer ${token}`,
          "user-agent": "tidewar-zaehler",
          "x-github-api-version": "2022-11-28",
          ...(body && { "content-type": type || "application/json" }),
        },
        body: body && !type ? JSON.stringify(body) : body,
        signal: AbortSignal.timeout(30000),
      });
      text = await r.text();
    } catch (e) {
      throw new Refused(what, 0, `keine Verbindung (${e.cause?.code || e.name})`);
    }
    if (none.includes(r.status)) return null;
    if (!r.ok) throw new Refused(what, r.status, text, r.headers);
    return raw ? text : text ? JSON.parse(text) : {};
  }
  /** Wiederholt einen Schritt, wenn GitHub gerade nicht kann. Er fängt von vorn an und sieht dabei nach, was schon gelungen ist:
      Auch hinter einem Fehler 500 kann die Datei angelegt worden sein. */
  async function steady(f) {
    for (let i = 1; ; i++)
      try {
        return await f();
      } catch (e) {
        if (!e.soon || i == 4) throw e;
        await nap(1000 * (e.wait ? Math.min(e.wait, 120) : 2 * i * i));
      }
  }
  /** Alle Seiten einer Liste. */
  async function all(path) {
    const l = [];
    for (let p = 1; ; p++) {
      const x = await ask("GET", `${path}?per_page=100&page=${p}`);
      l.push(...x);
      if (x.length < 100) return l;
    }
  }

  // ---------- Release und Dateien ----------
  const RELEASE = { name: TITLE, body: BODY, draft: false, prerelease: true, make_latest: "false" };
  async function release() {
    const l = (await all("releases")).filter((r) => r.tag_name == Tally.TAG),
      r = l.find((r) => !r.draft);
    if (r) return r;
    if (l[0]) return ask("PATCH", "releases/" + l[0].id, { body: RELEASE }); // von Hand angefangen und nicht veröffentlicht
    out.fresh = true;
    return ask("POST", "releases", { body: { tag_name: Tally.TAG, ...RELEASE } });
  }
  /** Stellt sicher, dass es alle Dateien gibt, und liefert sie: { Name: { n: Abrufe, born: angelegt am } } */
  async function files() {
    const r = await release(),
      list = () => all(`releases/${r.id}/assets`),
      full = (a) => a.state == "uploaded";
    let l = await list(),
      why = "",
      n = 0;
    for (const name of NAMES) {
      const a = l.find((a) => a.name == name);
      if (a && full(a)) continue;
      if (a) await ask("DELETE", "releases/assets/" + a.id, { none: [404] }); // Rest eines abgebrochenen Hochladens
      n++;
      try {
        await ask("POST", `${r.upload_url.replace(/\{.*/, "")}?name=${name}`, { body: DOT, type: "image/gif" });
        out.made.push(name);
      } catch (e) {
        if (e.code != 422) throw e;
        why = e.message; // meist war ein anderer Lauf schneller; sonst fehlt sie gleich in der Liste
      }
    }
    if (n) l = await list();
    const f = Object.fromEntries(l.filter(full).map((a) => [a.name, { n: a.download_count, born: Date.parse(a.created_at) }])),
      gone = NAMES.filter((k) => !f[k]);
    out.fail = gone.length ? `Diese Zähldateien ließen sich nicht anlegen: ${gone.join(", ")}. ${why}` : "";
    return f;
  }

  // ---------- Verlauf ----------
  async function note(list) {
    const f = await ask("GET", `contents/${FILE}?ref=${BRANCH}`, { none: [404] }),
      // Über einem Megabyte liefert GitHub hier keinen Inhalt mit
      old = !f ? "" : f.encoding == "base64" ? Buffer.from(f.content, "base64").toString("utf8") : await ask("GET", `contents/${FILE}?ref=${BRANCH}`, { raw: true });
    out.text = extend(old, now(), list, NAMES);
    if (out.text == old) return;
    const message = `Stand vom ${new Date(now()).toISOString().slice(0, 16).replace("T", " ")}`;
    if (f || (await ask("GET", "git/ref/heads/" + BRANCH, { none: [404] })))
      await ask("PUT", "contents/" + FILE, { body: { message, content: Buffer.from(out.text).toString("base64"), branch: BRANCH, ...(f && { sha: f.sha }) } });
    else {
      // Ein Zweig ohne Vorgeschichte: Seine Commits tauchen in der von main nie auf
      const file = (path, content) => ({ path, mode: "100644", type: "blob", content }),
        tree = await ask("POST", "git/trees", { body: { tree: [file("README.md", README), file(FILE, out.text)] } }),
        commit = await ask("POST", "git/commits", { body: { message, tree: tree.sha, parents: [] } });
      await ask("POST", "git/refs", { body: { ref: "refs/heads/" + BRANCH, sha: commit.sha } });
    }
    out.wrote = true;
  }

  const list = await steady(files);
  await steady(() =>
    note(list).catch((e) => {
      if (e.code == 409 || e.code == 422) e.soon = true; // ein anderer Lauf hat gerade geschrieben: noch einmal, auf seinem Stand
      throw e;
    }),
  );
  // Nach 60 Tagen ohne Betrieb im Repo schaltet GitHub Zeitpläne ab; Einschalten setzt die Frist zurück
  await steady(() => ask("PUT", "actions/workflows/zaehler.yml/enable")).catch((e) => (out.warn = `Der Zeitplan ließ sich nicht auffrischen. ${e.message}`));
  return out;
}

async function main() {
  const at = process.argv.indexOf("--dateien");
  if (at > 0) {
    const dir = resolve(process.argv[at + 1] || "zaehler-dateien");
    mkdirSync(dir, { recursive: true });
    for (const n of NAMES) writeFileSync(join(dir, n), DOT);
    return console.log(`${NAMES.length} Dateien liegen in ${dir}. Alle zusammen in das Release „${Tally.TAG}“ ziehen.`);
  }
  const { GITHUB_API_URL: api = "https://api.github.com", GITHUB_REPOSITORY: repo, GITHUB_TOKEN: token, GITHUB_STEP_SUMMARY: sum } = process.env;
  if (!repo || !token) throw new Error("Es fehlen GITHUB_REPOSITORY und GITHUB_TOKEN. Beides setzt der Workflow; von Hand geht nur --dateien ordner.");
  const r = await run({ api, repo, token }),
    n = total(r.text),
    games = Object.keys(n).reduce((a, k) => a + (k.startsWith("partie-") ? n[k] : 0), 0),
    [owner, name] = repo.split("/"),
    line = [
      `Bisher ${n.start || 0} Starts und ${games} Partien.`,
      r.fresh ? "Das Release ist neu angelegt." : "",
      r.made.length ? `Neue Zähldateien: ${r.made.join(", ")}.` : "Alle Zähldateien sind da.",
      r.wrote ? `Der Stand ist auf dem Zweig ${BRANCH} gesichert.` : "Seit dem letzten Stand hat sich nichts geändert.",
    ].filter(Boolean);
  console.log(line.join("\n"));
  if (r.warn) console.log("::warning::" + r.warn);
  if (sum) appendFileSync(sum, `### Zähler\n\n${line.map((l) => `- ${l}\n`).join("")}\n[Zur Auswertung](https://${owner.toLowerCase()}.github.io/${name}/tidewar/stats.html)\n`);
  if (r.fail) throw new Error(r.fail); // erst jetzt: Was da ist, ist gesichert
}

if (process.argv[1] && resolve(process.argv[1]) == fileURLToPath(import.meta.url))
  main().catch((e) => {
    console.log("::error::" + e.message);
    if (e.code == 401 || e.code == 403) console.log("Der Workflow darf hier nicht schreiben. Nachsehen unter Settings → Actions → General → Workflow permissions.");
    process.exitCode = 1;
  });
