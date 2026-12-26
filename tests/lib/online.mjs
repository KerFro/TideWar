// Das Spiel unter seiner echten Adresse, ohne Netz: Der Browser glaubt, er sei auf kerfro.github.io, bekommt aber jede Datei von
// dieser Platte. Alles Übrige beantwortet der Test. Was niemand beantwortet, scheitert am Namen des Servers und geht nicht hinaus.
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { launch, ROOT } from "./chrome.mjs";

export const HOME = "https://kerfro.github.io/TideWar/tidewar/";
const TYPE = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };

/** Startet einen Browser wie launch(). answer(url, frage) → { code, head, body } beantwortet, was nicht zur Seite gehört; null heißt:
    Server nicht erreichbar. o.copies: weitere Adressen (https://…), unter denen dieselben Dateien liegen. o.own(pfad) liefert den
    Inhalt, den eine Datei statt des wirklichen haben soll, oder null. */
export async function online(o = {}, answer = () => null) {
  const b = await launch({
    ...o,
    // Der Browser verrät sonst, dass ihn ein Programm steuert, und dann wird nicht gezählt
    args: ["--disable-blink-features=AutomationControlled", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", ...(o.args || [])],
  });
  const { c } = b.page,
    homes = [new URL(HOME).origin, ...(o.copies || [])];
  const file = (path) => {
    const f = normalize(join(ROOT, decodeURIComponent(path).replace(/^\/TideWar\//, "/").replace(/\/$/, "/index.html")));
    if (!path.startsWith("/TideWar/") || !f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) return { code: 404 };
    return { head: { "content-type": TYPE[extname(f)] || "application/octet-stream" }, body: o.own?.(path) ?? readFileSync(f) };
  };
  c.on(async (m) => {
    if (m.method != "Fetch.requestPaused") return;
    const { requestId, request } = m.params,
      url = new URL(request.url),
      a = homes.includes(url.origin) ? file(url.pathname) : await answer(url, request);
    const reply = a
      ? c.send("Fetch.fulfillRequest", {
          requestId,
          responseCode: a.code || 200,
          responseHeaders: Object.entries(a.head || {}).map(([name, value]) => ({ name, value: String(value) })),
          body: Buffer.from(a.body ?? "").toString("base64"),
        })
      : c.send("Fetch.failRequest", { requestId, errorReason: "InternetDisconnected" });
    reply.catch(() => {}); // die Seite ist schon weiter
  });
  await c.send("Fetch.enable", { patterns: [{ urlPattern: "http*://*" }] });
  return b;
}
