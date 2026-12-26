// Verteilt Aufträge auf Threads: await pool(modulUrl, "funktion", [auftrag, …]) ruft in jedem Thread die
// exportierte Funktion des Moduls auf und liefert die Ergebnisse in Reihenfolge. Das Modul darf keine
// Tests enthalten: jeder Thread lädt es und würde sie sonst selbst noch einmal starten.
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";

export async function pool(url, fn, jobs, max = Math.max(2, Math.min(12, availableParallelism() >> 1))) {
  if (!isMainThread) throw new Error("pool() darf nicht in einem Thread laufen");
  const out = new Array(jobs.length),
    ws = [];
  let next = 0;
  // Jeder Thread holt sich so lange Aufträge, bis keine mehr da sind
  const run = (w) =>
    new Promise((ok, no) => {
      const feed = () => (next < jobs.length ? w.postMessage([next, jobs[next++]]) : ok());
      w.on("message", ([i, v, err]) => {
        if (err) return no(new Error(err));
        out[i] = v;
        feed();
      });
      w.on("error", no);
      feed();
    });
  try {
    for (let i = 0; i < Math.min(max, jobs.length); i++)
      ws.push(new Worker(fileURLToPath(import.meta.url), { workerData: { url, fn } }));
    await Promise.all(ws.map(run));
    return out;
  } finally {
    await Promise.all(ws.map((w) => w.terminate()));
  }
}

if (!isMainThread && workerData?.fn) {
  const m = await import(workerData.url);
  parentPort.on("message", async ([i, job]) => {
    try {
      parentPort.postMessage([i, await m[workerData.fn](job)]);
    } catch (x) {
      parentPort.postMessage([i, null, x.stack || String(x)]);
    }
  });
}
