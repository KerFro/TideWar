// Nachbau des Teils von GitHub, den der Zähler braucht: Releases mit Dateien und ihren Abrufen, Zweige, Dateien und Commits über
// die Schnittstelle, der Schalter des Workflows. Absichtlich pingelig: Was das Original ablehnt, lehnt auch er ab, und eine
// Adresse, die er nicht kennt, ist ein Fehler des Aufrufers.
//
//   const hub = new GitHub();  const { url, close } = await hub.listen();      url taugt als GITHUB_API_URL
//   hub.answer(url)      Antwort für den Browser, siehe online.mjs: Schnittstelle, Rohdateien, Abrufe
//   hub.get(name, n)     n Abrufe einer Zähldatei
//   hub.now()            die Uhr dort, für „angelegt am“
//   hub.mishap = (n, art, pfad) => "tot" | "davor" | "danach" | null     Störung bei der n-ten Anfrage: Leitung weg, Fehler 500,
//                        ohne dass etwas geschah, oder Fehler 500, obwohl es geschah
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const REPO = "KerFro/TideWar",
  TOKEN = "nur-im-test";
const hash = (kind, data) => createHash("sha1").update(`${kind} ${data.length}\0`).update(data).digest("hex");

export class GitHub {
  constructor() {
    this.token = TOKEN;
    this.repo = REPO;
    this.releases = [];
    this.git = new Map(); // Kennung → Inhalt: Buffer (Datei), { tree } oder { commit }
    this.heads = {}; // Zweig → Commit
    this.workflow = "active";
    this.log = []; // [Art, Pfad, Antwort]
    this.mishap = () => null;
    this.now = Date.now;
    this.ids = 100;
    this.left = 60; // Anfragen ohne Anmeldung bis zum Limit
    this.heads.main = this.commit(null, "Anfang", { "index.html": this.blob(Buffer.from("Spiel")) });
  }

  // ---------- Git ----------
  put(kind, value, data) {
    const sha = hash(kind, data);
    this.git.set(sha, value);
    return sha;
  }
  blob(b) {
    return this.put("blob", b, b);
  }
  commit(parent, message, files) {
    const tree = this.put("tree", { tree: files }, Buffer.from(JSON.stringify(files)));
    return this.put("commit", { commit: { tree, parent, message } }, Buffer.from(JSON.stringify([tree, parent, message, this.ids++])));
  }
  files(branch) {
    const c = this.git.get(this.heads[branch]);
    return c && this.git.get(c.commit.tree).tree;
  }
  /** Inhalt einer Datei auf einem Zweig, null ohne sie. */
  text(branch, path) {
    const sha = this.files(branch)?.[path];
    return sha ? this.git.get(sha).toString("utf8") : null;
  }
  /** Commits eines Zweigs, der jüngste zuerst. */
  history(branch) {
    const l = [];
    for (let s = this.heads[branch]; s; s = this.git.get(s).commit.parent) l.push(this.git.get(s).commit);
    return l;
  }

  // ---------- Releases ----------
  release(tag = "zaehler") {
    return this.releases.find((r) => r.tag_name == tag && !r.draft);
  }
  asset(name) {
    return this.release()?.assets.find((a) => a.name == name && a.state == "uploaded");
  }
  get(name, n = 1) {
    const a = this.asset(name);
    if (a) a.download_count += n;
    return !!a;
  }
  counts() {
    return Object.fromEntries((this.release()?.assets || []).map((a) => [a.name, a.download_count]));
  }
  show(r) {
    return { ...r, upload_url: `${this.base || "https://uploads.github.com"}/upload/repos/${REPO}/releases/${r.id}/assets{?name,label}` };
  }

  // ---------- Schnittstelle ----------
  api(method, url, head, body) {
    const no = (code, message, code2) => ({ code, json: { message, ...(code2 ? { errors: [{ resource: "Release", code: code2, field: "name" }] } : {}) } }),
      path = decodeURIComponent(url.pathname),
      q = url.searchParams,
      page = (l) => {
        const n = +(q.get("per_page") || 30),
          p = +(q.get("page") || 1);
        return n > 100 ? no(422, "per_page") : { code: 200, json: l.slice((p - 1) * n, p * n) };
      },
      own = head.authorization == "Bearer " + TOKEN;
    if (head.authorization && !own) return no(401, "Bad credentials");
    if (!own && method != "GET") return no(404, "Not Found"); // so antwortet GitHub Fremden
    if (!own && --this.left < 0) return { ...no(403, "API rate limit exceeded for 203.0.113.7."), limit: 1 };

    const up = path.match(/^\/upload\/repos\/KerFro\/TideWar\/releases\/(\d+)\/assets$/);
    if (up && method == "POST") {
      const r = this.releases.find((r) => r.id == up[1]),
        name = q.get("name");
      if (!r) return no(404, "Not Found");
      if (!/^[\w.-]+$/.test(name || "") || !head["content-type"] || !body.length) return no(422, "Validation Failed", "invalid"); // leere Dateien lehnt GitHub ab
      if (r.assets.some((a) => a.name == name)) return no(422, "Validation Failed", "already_exists");
      const at = new Date(this.now()).toISOString().slice(0, 19) + "Z",
        a = { id: ++this.ids, name, state: "uploaded", size: body.length, content_type: head["content-type"], download_count: 0, created_at: at, updated_at: at };
      r.assets.push(a);
      return { code: 201, json: a };
    }
    const m = path.match(/^\/repos\/KerFro\/TideWar\/(.+)$/);
    if (!m) throw new Error(`Diese Adresse gibt es nicht: ${method} ${path}`);
    const rest = m[1],
      json = body.length ? JSON.parse(body) : {};
    const is = (verb, re) => (method == verb ? rest.match(re) : null);
    let x;
    // Releases
    if (is("GET", /^releases$/)) return page(this.releases.filter((r) => own || !r.draft).map((r) => this.show(r)));
    if ((x = is("GET", /^releases\/tags\/([^/]+)$/))) {
      const r = this.release(x[1]);
      return r ? { code: 200, json: this.show(r) } : no(404, "Not Found");
    }
    if (is("POST", /^releases$/)) {
      if (!json.tag_name || ("make_latest" in json && typeof json.make_latest != "string")) return no(422, "Invalid request.");
      if (!json.draft && this.release(json.tag_name)) return no(422, "Validation Failed", "already_exists");
      const r = { id: ++this.ids, draft: false, prerelease: false, name: "", body: "", ...json, assets: [] };
      this.releases.unshift(r);
      return { code: 201, json: this.show(r) };
    }
    if ((x = is("PATCH", /^releases\/(\d+)$/))) {
      const r = this.releases.find((r) => r.id == x[1]);
      return r ? { code: 200, json: this.show(Object.assign(r, json)) } : no(404, "Not Found");
    }
    if ((x = is("GET", /^releases\/(\d+)\/assets$/))) {
      const r = this.releases.find((r) => r.id == x[1]);
      return r ? page(r.assets) : no(404, "Not Found");
    }
    if ((x = is("DELETE", /^releases\/assets\/(\d+)$/))) {
      const r = this.releases.find((r) => r.assets.some((a) => a.id == x[1]));
      if (!r) return no(404, "Not Found");
      r.assets = r.assets.filter((a) => a.id != x[1]);
      return { code: 204 };
    }
    // Zweige und Dateien
    if ((x = is("GET", /^git\/ref\/heads\/([\w-]+)$/))) return this.heads[x[1]] ? { code: 200, json: { ref: "refs/heads/" + x[1], object: { sha: this.heads[x[1]] } } } : no(404, "Not Found");
    if (is("POST", /^git\/trees$/)) {
      const files = {};
      for (const f of json.tree) {
        if (f.mode != "100644" || f.type != "blob" || typeof f.content != "string") return no(422, "tree.mode, tree.type or content");
        files[f.path] = this.blob(Buffer.from(f.content));
      }
      return { code: 201, json: { sha: this.put("tree", { tree: files }, Buffer.from(JSON.stringify(files))) } };
    }
    if (is("POST", /^git\/commits$/)) {
      if (!this.git.get(json.tree)?.tree || !json.message || !Array.isArray(json.parents)) return no(422, "Tree SHA does not exist");
      return { code: 201, json: { sha: this.commit(json.parents[0] || null, json.message, this.git.get(json.tree).tree) } };
    }
    if (is("POST", /^git\/refs$/)) {
      const b = json.ref?.match(/^refs\/heads\/([\w-]+)$/)?.[1];
      if (!b || !this.git.get(json.sha)?.commit) return no(422, "Object does not exist");
      if (this.heads[b]) return no(422, "Reference already exists");
      this.heads[b] = json.sha;
      return { code: 201, json: { ref: json.ref } };
    }
    if ((x = is("GET", /^contents\/(.+)$/))) {
      const sha = this.files(q.get("ref") || "main")?.[x[1]],
        b = this.git.get(sha);
      if (!b) return no(404, "Not Found");
      if (/raw/.test(head.accept)) return { code: 200, body: b };
      const big = b.length > 1048576;
      return { code: 200, json: { type: "file", path: x[1], sha, size: b.length, encoding: big ? "none" : "base64", content: big ? "" : b.toString("base64").replace(/.{60}/g, "$&\n") } };
    }
    if ((x = is("PUT", /^contents\/(.+)$/))) {
      const branch = json.branch || "main",
        files = this.files(branch),
        had = files?.[x[1]];
      if (!files) return no(404, `Branch ${branch} not found`);
      if (!json.message || typeof json.content != "string") return no(422, "Invalid request.");
      if (had && !json.sha) return no(422, 'Invalid request.\n\n"sha" wasn\'t supplied.');
      if (json.sha && json.sha != had) return no(409, `${x[1]} does not match ${json.sha}`);
      const sha = this.blob(Buffer.from(json.content, "base64"));
      this.heads[branch] = this.commit(this.heads[branch], json.message, { ...files, [x[1]]: sha });
      return { code: had ? 200 : 201, json: { content: { sha } } };
    }
    if (is("PUT", /^actions\/workflows\/zaehler\.yml\/enable$/)) {
      this.workflow = "active";
      return { code: 204 };
    }
    throw new Error(`Diese Adresse gibt es nicht: ${method} ${path}`);
  }

  /** Als Server auf diesem Rechner, für das Skript des Workflows. */
  async listen() {
    let n = 0;
    const s = createServer(async (q, r) => {
      const b = [];
      for await (const c of q) b.push(c);
      const url = new URL(q.url, "http://x"),
        note = [q.method, url.pathname.replace("/repos/KerFro/TideWar/", "") + url.search, 0];
      this.log.push(note);
      const bad = this.mishap(++n, q.method, note[1]);
      if (bad == "tot") return q.socket.destroy();
      let a = { code: 500, json: { message: "Server Error" } };
      try {
        if (bad != "davor") {
          const real = this.api(q.method, url, q.headers, Buffer.concat(b));
          if (!bad) a = real;
        }
      } catch (e) {
        this.wrong = e; // der Test sieht am Ende nach
        a = { code: 501, json: { message: e.message } };
      }
      note[2] = a.code;
      r.writeHead(a.code, { "content-type": "application/json; charset=utf-8", ...a.head });
      r.end(a.code == 204 ? undefined : (a.body ?? JSON.stringify(a.json)));
    });
    await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
    this.base = `http://127.0.0.1:${s.address().port}`;
    return { url: this.base, close: () => (s.closeAllConnections(), s.close()) };
  }

  /** Was der Browser von GitHub sieht. Unbekanntes (null) ist nicht erreichbar. */
  answer(url) {
    const open = { "access-control-allow-origin": "*", "access-control-expose-headers": "ETag, Link, Retry-After, X-RateLimit-Remaining, X-RateLimit-Reset" },
      load = url.href.match(/^https:\/\/github\.com\/KerFro\/TideWar\/releases\/download\/zaehler\/([a-z0-9-]+)\?\w+$/),
      raw = url.href.match(/^https:\/\/raw\.githubusercontent\.com\/KerFro\/TideWar\/([\w-]+)\/([\w.]+)$/);
    if (load) return this.get(load[1]) ? { head: { "content-type": "image/gif" }, body: "GIF89a" } : { code: 404 };
    if (raw) {
      const t = this.text(raw[1], raw[2]);
      return { code: t == null ? 404 : 200, head: { ...open, "content-type": "text/plain; charset=utf-8" }, body: t ?? "404: Not Found" };
    }
    if (url.hostname != "api.github.com") return null;
    const a = this.api("GET", url, {}, Buffer.alloc(0)),
      reset = Math.ceil(Date.now() / 1000) + 1500;
    return { code: a.code, head: { ...open, "content-type": "application/json", "x-ratelimit-remaining": Math.max(0, this.left), "x-ratelimit-reset": reset }, body: JSON.stringify(a.json) };
  }
}

// Wie oft eine Kennzahl auf einen Start kommt, grob geschätzt; Missionen siehe unten
const RATE = {
  start: 1, neu: 0.34, zeit: 1.4, fehler: 0.004, "geraet-computer": 0.63, "geraet-tablet": 0.08, "geraet-handy": 0.29,
  "partie-camp": 0.42, "partie-ai": 0.31, "partie-hot": 0.05, "partie-net": 0.02,
  "camp-sieg": 0.2, "camp-niederlage": 0.11, "camp-abbruch": 0.06, "ai-sieg": 0.12, "ai-niederlage": 0.09, "ai-remis": 0.01, "ai-abbruch": 0.05,
  "hot-ende": 0.02, "hot-abbruch": 0.01, "net-ende": 0.012, "stufe-1": 0.21, "stufe-2": 0.34, "stufe-3": 0.12, "stufe-4": 0.06,
  "land-temperate": 0.17, "land-tropic": 0.08, "land-desert": 0.05, "land-arctic": 0.05, "land-volcanic": 0.03,
  "bild-2d": 0.03, "bild-low": 0.12, "bild-mid": 0.2, "bild-high": 0.15, "bild-ultra": 0.04, "takt-gut": 0.38, "takt-mittel": 0.12, "takt-lahm": 0.04,
  "film-ganz": 0.11, "film-weg": 0.19,
};
/** Füllt Release und Verlauf, als hätten days Tage lang Leute gespielt, im Mittel starts Starts am Tag, und der Workflow jede Nacht
    gearbeitet. Was heute gezählt wurde, steht wie im Leben nur im Release. extend: aus tools/zaehler/verlauf.mjs. */
export function season(hub, names, extend, { days, starts, now = Date.now(), seed = 1 }) {
  let r = seed,
    text = "";
  const dice = () => (r = (r * 16807) % 2147483647) / 2147483647,
    born = now - days * 864e5,
    n = Object.fromEntries(names.map((k) => [k, 0])),
    files = () => Object.fromEntries(names.map((k) => [k, { n: n[k], born }])),
    mis = names.filter((k) => k.startsWith("geschafft-")),
    night = new Date(now).setHours(0, 24, 0, 0);
  text = extend(text, born, files(), names);
  for (let d = days - 1; d >= -1; d--) {
    const t = d < 0 ? now : night - d * 864e5,
      part = d < 0 ? (now - night) / 864e5 : 1,
      week = [1.5, 0.7, 0.7, 0.8, 0.8, 1.1, 1.6][new Date(t - 4e7).getDay()],
      all = starts * part * week * (0.6 + 0.8 * dice()) * (1 + (0.6 * (days - d)) / days);
    for (const k of names) {
      const i = mis.indexOf(k.replace("anlauf", "geschafft")),
        rate = i < 0 ? (RATE[k] ?? 0.05) : 0.13 * 0.72 ** i * (k.startsWith("anlauf") ? 1.7 + 0.25 * i : 1),
        x = all * rate * (0.8 + 0.4 * dice());
      n[k] += Math.floor(x) + (dice() < x % 1 ? 1 : 0);
    }
    if (d >= 0) text = extend(text, t, files(), names);
  }
  const at = new Date(born).toISOString();
  hub.releases = [{ id: 1, tag_name: "zaehler", draft: false, prerelease: true, assets: names.map((name, i) => ({ id: i + 2, name, state: "uploaded", download_count: n[name], created_at: at })) }];
  hub.heads.stats = hub.commit(null, "Verlauf", { "verlauf.csv": hub.blob(Buffer.from(text)) });
  return n;
}
