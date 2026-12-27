// Kleiner Browser-Treiber ohne Abhängigkeiten: startet Chrome headless und steuert es über das
// DevTools-Protokoll. Wird von den Browser-Tests und von tests/shot.mjs benutzt.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { closeSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(fileURLToPath(new URL("../../", import.meta.url)));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);
export const chromePath = () => CANDIDATES.find((p) => existsSync(p));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};
/** Statischer Server für den Repo-Ordner. Liefert { url, close }. age: So viele Sekunden darf der Browser eine Datei behalten,
    sonst fragt er immer neu. own(pfad): eigener Inhalt statt der Datei. */
export function serve(dir = ROOT, { age = 0, own = () => null } = {}) {
  return new Promise((ok) => {
    const s = createServer((q, r) => {
      if (q.url == "/favicon.ico") return r.writeHead(204).end();
      const path = decodeURIComponent(new URL(q.url, "http://x").pathname),
        text = own(path);
      const p = normalize(join(dir, path));
      const f = p.endsWith("\\") || p.endsWith("/") ? join(p, "index.html") : p;
      if (text == null && (!f.startsWith(normalize(dir)) || !existsSync(f))) {
        r.writeHead(404).end();
        return;
      }
      r.writeHead(200, {
        "content-type": MIME[extname(f)] || "application/octet-stream",
        "cache-control": age ? "max-age=" + age : "no-store",
      });
      r.end(text ?? readFileSync(f));
    });
    s.unref(); // bleibt er nach einem Fehler offen, hält er den Testlauf nicht auf
    s.listen(0, "127.0.0.1", () =>
      ok({ url: `http://127.0.0.1:${s.address().port}/`, close: () => (s.closeAllConnections(), s.close()) }),
    );
  });
}

// Jeder Start bekommt ein eigenes, leeres Browserprofil im Temp-Ordner und löscht es am Ende wieder
const PROFILE = "tidewar-chrome-",
  open = new Map(); // Ordner -> Browser, noch nicht geschlossen
process.on("exit", () => {
  // Abgebrochener Lauf: Browser beenden und aufräumen, so gut es noch geht
  for (const [dir, proc] of open) {
    proc.kill();
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    } catch (x) {} // noch gesperrt: Das holt sweep() nach
  }
});
/** Räumt Profile weg, die abgestürzte Läufe hinterlassen haben: älter als zwei Stunden und von keinem Browser gesperrt.
    Höchstens zwölf auf einmal, damit kein Start lange wartet. */
let swept = false;
function sweep() {
  if (swept) return;
  swept = true;
  let n = 0;
  for (const name of readdirSync(tmpdir())) {
    if (!/^tidewar-chrome-\w{6}$/.test(name) || n >= 12) continue;
    const dir = join(tmpdir(), name);
    try {
      if (Date.now() - statSync(dir).mtimeMs < 72e5) continue;
      if (existsSync(join(dir, "lockfile"))) closeSync(openSync(join(dir, "lockfile"), "r+")); // Windows: scheitert, solange er läuft
      if (existsSync(join(dir, "SingletonLock"))) continue; // macOS und Linux
      n++;
      rmSync(dir, { recursive: true, force: true });
    } catch (x) {}
  }
}

/** Startet Chrome. opts: { w, h, dpr, mobile, webgl (false = WebGL aus), dark, args, headed, file }. file: Das Spiel wird aus einer
    Datei geöffnet, und es gelten dieselben Verbote wie nach einem Doppelklick. Starten viele zugleich, kommt auf einem vollen Rechner
    manchmal einer nicht hoch; dann folgen bis zu zwei weitere Versuche. */
export async function launch(opts = {}) {
  const bin = chromePath();
  if (!bin) throw new Error("Kein Chrome/Edge gefunden – CHROME_PATH setzen.");
  sweep();
  for (let i = 1; ; i++)
    try {
      return await boot(bin, opts);
    } catch (x) {
      if (i > 2) throw x;
      await sleep(1000 * i);
    }
}
async function boot(bin, opts) {
  const dir = mkdtempSync(join(tmpdir(), PROFILE));
  const w = opts.w || 1280,
    h = opts.h || 800;
  const args = [
    opts.headed ? null : "--headless=new",
    "--remote-debugging-port=0",
    "--user-data-dir=" + dir,
    `--window-size=${w},${h}`,
    "--no-first-run",
    "--no-default-browser-check",
    // Chrome lädt sonst im Hintergrund eigene Zusatzpakete nach, gut 30 MB je Profil
    "--disable-component-update",
    "--disable-background-networking",
    "--disable-sync",
    "--disable-features=OptimizationHints,OptimizationGuideModelDownloading,Translate,MediaRouter",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--autoplay-policy=no-user-gesture-required",
    "--mute-audio",
    "--hide-scrollbars",
    opts.file ? null : "--allow-file-access-from-files",
    opts.webgl === false ? "--disable-3d-apis" : "--ignore-gpu-blocklist",
    ...(opts.args || []),
    "about:blank",
  ].filter(Boolean);
  const proc = spawn(bin, args, { stdio: "ignore" });
  open.set(dir, proc);
  const portFile = join(dir, "DevToolsActivePort");
  let port;
  for (let i = 0; i < 500 && !port && proc.exitCode == null; i++) {
    await sleep(50);
    if (existsSync(portFile)) port = readFileSync(portFile, "utf8").split("\n")[0].trim();
  }
  const close = async () => {
    try {
      if (!port) throw 0;
      const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      const c = await connect(v.webSocketDebuggerUrl);
      c.send("Browser.close").catch(() => {});
      await Promise.race([new Promise((r) => proc.once("exit", r)), sleep(3000)]);
    } catch (x) {
      /* schon zu */
    }
    if (proc.exitCode == null) proc.kill();
    // Windows gibt die Dateien erst frei, wenn auch die Nebenprozesse zu Ende sind
    for (let i = 0; i < 40 && existsSync(dir); i++)
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch (x) {
        await sleep(200);
      }
    if (!existsSync(dir)) open.delete(dir);
  };
  try {
    if (!port) throw new Error("Chrome startet nicht.");
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = new Page(await connect(list.find((t) => t.type == "page").webSocketDebuggerUrl));
    await page.init({ ...opts, w, h });
    return { page, close, proc };
  } catch (x) {
    await close();
    throw x;
  }
}

function connect(url) {
  return new Promise((ok, no) => {
    const ws = new WebSocket(url),
      wait = new Map(),
      on = [];
    let id = 0;
    ws.onopen = () =>
      ok({
        send: (method, params = {}) =>
          new Promise((r, j) => {
            wait.set(++id, [r, j, method]);
            ws.send(JSON.stringify({ id, method, params }));
          }),
        on: (f) => on.push(f),
        close: () => ws.close(),
      });
    ws.onerror = () => no(new Error("DevTools-Verbindung fehlgeschlagen"));
    ws.onclose = () => wait.forEach(([, j, m]) => j(new Error("Verbindung zu bei " + m)));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) {
        const [r, j, n] = wait.get(m.id);
        wait.delete(m.id);
        m.error ? j(new Error(n + ": " + m.error.message)) : r(m.result);
      } else on.forEach((f) => f(m));
    };
  });
}

const KEYS = {
  Enter: [13, "\r"],
  Escape: [27],
  Tab: [9],
  " ": [32, " "],
  Backspace: [8],
  Delete: [46],
  ArrowLeft: [37],
  ArrowUp: [38],
  ArrowRight: [39],
  ArrowDown: [40],
};

const SIGN = { Space: " ", Comma: ",", Period: ".", Slash: "/", NumpadEnter: "Enter", NumpadAdd: "+", NumpadSubtract: "-", NumpadDecimal: "." };

/** Angaben zu einer Taste für die Schnittstelle, dazu der Text, den sie schreibt. t: ihre Aufschrift („w“, „Enter“) oder ihre Lage
    („KeyW“, „Digit8“, „Numpad4“, „Space“). */
function stroke(t, mod) {
  const place = /^(Key|Digit|Numpad)(.)$/.exec(t),
    k = place ? place[2].toLowerCase() : SIGN[t] || t,
    [n, text] = KEYS[k] || [k.toUpperCase().charCodeAt(0), k],
    m = (mod.includes("ctrl") ? 2 : 0) | (mod.includes("shift") ? 8 : 0),
    code = place || SIGN[t] ? t : /^[a-z]$/i.test(k) ? "Key" + k.toUpperCase() : /^\d$/.test(k) ? "Digit" + k : Object.keys(SIGN).find((c) => SIGN[c] == k && !/^Num/.test(c)) || k;
  return [{ key: k, code, windowsVirtualKeyCode: n, modifiers: m }, m & 2 ? "" : text];
}

export class Page {
  constructor(c) {
    this.c = c;
    this.logs = [];
    this.errors = [];
    this.at = new Map(); // Rahmen → wo sein Code läuft, für inside()
  }
  async init(o) {
    this.c.on((m) => {
      if (m.method == "Runtime.consoleAPICalled") {
        const s = m.params.args.map((a) => a.value ?? a.description ?? a.type).join(" ");
        this.logs.push(m.params.type + ": " + s);
        if (m.params.type == "error" || m.params.type == "assert") this.errors.push(s);
      }
      if (m.method == "Runtime.exceptionThrown") {
        const d = m.params.exceptionDetails;
        this.errors.push((d.exception?.description || d.text) + ` @${d.url || ""}:${d.lineNumber}`);
      }
      if (m.method == "Log.entryAdded" && m.params.entry.level == "error")
        this.errors.push(m.params.entry.text + " " + (m.params.entry.url || ""));
      if (m.method == "Log.entryAdded" && m.params.entry.level == "warning")
        this.logs.push("warning: " + m.params.entry.text);
      if (m.method == "Page.loadEventFired" && this._load) this._load();
      if (m.method == "Runtime.executionContextCreated" && m.params.context.auxData?.isDefault) this.at.set(m.params.context.auxData.frameId, m.params.context.id);
      if (m.method == "Runtime.executionContextDestroyed") for (const [f, id] of this.at) if (id == m.params.executionContextId) this.at.delete(f);
      if (m.method == "Runtime.executionContextsCleared") this.at.clear();
    });
    await Promise.all(["Page", "Runtime", "Log"].map((d) => this.c.send(d + ".enable")));
    await this.resize(o.w, o.h, o.dpr || 1, !!o.mobile);
    if (o.dark != null)
      await this.c.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-color-scheme", value: o.dark ? "dark" : "light" }],
      });
    if (o.reducedMotion)
      await this.c.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
      });
  }
  resize(width, height, deviceScaleFactor = 1, mobile = false) {
    this.w = width;
    this.h = height;
    return Promise.all([
      this.c.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile }),
      this.c.send("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: 5 }),
    ]);
  }
  /** Script, das vor jedem Laden ausgeführt wird (z. B. Test-Schalter setzen). */
  before(source) {
    return this.c.send("Page.addScriptToEvaluateOnNewDocument", { source });
  }
  async goto(url, timeout = 45000) {
    let late;
    const l = new Promise((r, j) => {
      this._load = r;
      late = setTimeout(() => j(new Error("Laden dauert zu lange: " + url)), timeout);
    });
    try {
      const r = await this.c.send("Page.navigate", { url });
      if (r.errorText) throw new Error(r.errorText + " " + url);
      await l;
    } finally {
      clearTimeout(late);
    }
  }
  /** Wertet einen Ausdruck in dem Rahmen aus, in dessen Adresse part vorkommt; undefined, solange es ihn nicht gibt. Geht auch, wo kein
      Fenster dem anderen hineingreifen darf (file://). */
  async inside(part, expression) {
    const { frameTree } = await this.c.send("Page.getFrameTree"),
      f = (frameTree.childFrames || []).find((x) => x.frame.url.includes(part)),
      id = f && this.at.get(f.frame.id);
    return id ? this.eval(expression, id) : undefined;
  }
  /** Wertet einen Ausdruck in der Seite aus. Wartet auf Promises, erlaubt await auf oberster Ebene. */
  async eval(expression, contextId) {
    const fail = (r) => {
      if (r.exceptionDetails)
        throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result;
    };
    let v = fail(
      await this.c.send("Runtime.evaluate", { expression, awaitPromise: true, userGesture: true, replMode: true, ...(contextId ? { contextId } : {}) }),
    );
    if (v.subtype == "promise")
      return fail(await this.c.send("Runtime.awaitPromise", { promiseObjectId: v.objectId, returnByValue: true }))
        .value;
    if (v.objectId)
      v = fail(
        await this.c.send("Runtime.callFunctionOn", {
          functionDeclaration: "function(){return this}",
          objectId: v.objectId,
          returnByValue: true,
        }),
      );
    return v.value;
  }
  async waitFor(expression, timeout = 10000, step = 50) {
    const t = Date.now();
    for (;;) {
      const v = await this.eval(expression);
      if (v) return v;
      if (Date.now() - t > timeout) throw new Error("Timeout: " + expression);
      await sleep(step);
    }
  }
  /** Bild der Seite: als Datei (path) oder, ohne path, als Buffer zum Vergleichen. */
  async shot(path, clip) {
    const jpg = !!path && path.endsWith(".jpg"),
      { data } = await this.c.send("Page.captureScreenshot", {
        format: jpg ? "jpeg" : "png",
        ...(jpg ? { quality: 88 } : {}),
        ...(clip ? { clip: { scale: 1, ...clip } } : {}),
      }),
      b = Buffer.from(data, "base64");
    if (!path) return b;
    writeFileSync(path, b);
    return path;
  }
  /** Diese Seite vor andere Fenster desselben Browsers holen. */
  front() {
    return this.c.send("Page.bringToFront");
  }
  mouse(type, x, y, o = {}) {
    return this.c.send("Input.dispatchMouseEvent", { type, x, y, ...o });
  }
  async click(x, y, button = "left") {
    await this.mouse("mouseMoved", x, y);
    await this.mouse("mousePressed", x, y, { button, buttons: button == "right" ? 2 : 1, clickCount: 1 });
    await this.mouse("mouseReleased", x, y, { button, clickCount: 1 });
  }
  async drag(x0, y0, x1, y1, steps = 8, button = "left") {
    const buttons = button == "right" ? 2 : 1;
    await this.mouse("mousePressed", x0, y0, { button, buttons, clickCount: 1 });
    for (let i = 1; i <= steps; i++)
      await this.mouse("mouseMoved", x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, {
        button,
        buttons,
      });
    await this.mouse("mouseReleased", x1, y1, { button, clickCount: 1 });
  }
  wheel(x, y, deltaY) {
    return this.mouse("mouseWheel", x, y, { deltaX: 0, deltaY });
  }
  touch(type, pts, o = {}) {
    return this.c.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: pts.map(([x, y], id) => ({ x, y, id })),
      ...o,
    });
  }
  /** Kurz antippen. Beides geht ohne Warten hinaus: Stockt die Seite, würde daraus sonst ein langer Druck, und der zeigt nur. */
  async tap(x, y) {
    await Promise.all([this.touch("touchStart", [[x, y]]), this.touch("touchEnd", [])]);
  }
  /** Taste drücken und loslassen; mod: "ctrl", "shift" oder "ctrl+shift". */
  async key(k, mod = "", o = {}) {
    await this.down(k, mod, o);
    await this.up(k, mod, o);
  }
  down(k, mod = "", o = {}) {
    const [p, text] = stroke(k, mod);
    return this.c.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...p, ...(text ? { text } : {}), ...o });
  }
  up(k, mod = "", o = {}) {
    return this.c.send("Input.dispatchKeyEvent", { type: "keyUp", ...stroke(k, mod)[0], ...o });
  }
  /** Klickt ein DOM-Element (CSS-Selektor) an seiner sichtbaren Mitte an, wie ein echter Nutzer. */
  async clickOn(sel) {
    // Wie ein Mensch: erst klicken, wenn das Element nach einer Einblendung stillsteht (höchstens eine Sekunde warten).
    // Zeichnet die Oberfläche es währenddessen neu, gilt das neue. Einblendungen beginnen gern verzögert: Bis dahin steht das
    // Element zwar still, gleitet aber los, sobald die Maus unten ist.
    const r = await this.eval(`(async () => {
      const find = () => document.querySelector(${JSON.stringify(sel)});
      let e = find();
      if (!e) return null;
      e.scrollIntoView({ block: "nearest" });
      const next = () => new Promise((ok) => (requestAnimationFrame(ok), setTimeout(ok, 50)));
      const glides = (a) => a.playState == "running" && a.effect.target?.contains(e) && a.effect.getComputedTiming().endTime < 5000;
      let b = e.getBoundingClientRect();
      for (let i = 0, still = 0; i < 60 && still < 2; i++) {
        await next();
        if (!e.isConnected && !(e = find())) return null;
        const n = e.getBoundingClientRect();
        still = Math.abs(n.x - b.x) + Math.abs(n.y - b.y) + Math.abs(n.width - b.width) < 0.5 && !document.getAnimations().some(glides) ? still + 1 : 0;
        b = n;
      }
      const x = b.x + b.width / 2, y = b.y + b.height / 2, t = document.elementFromPoint(x, y);
      return { x, y, w: b.width, h: b.height, hit: !!t && (e === t || e.contains(t) || t.contains(e)), over: t ? t.id || t.className || t.tagName : null };
    })()`);
    if (!r) throw new Error("Element fehlt: " + sel);
    if (!r.w || !r.h) throw new Error("Element unsichtbar: " + sel);
    if (!r.hit) throw new Error(`Element verdeckt: ${sel} (von ${r.over})`);
    await this.click(r.x, r.y);
  }
}
