// Zwei Spieler an einem Gerät, ohne Browser: der Tisch und beide Plätze als drei eigene Kerne, verbunden wie im Browser über
// Nachrichten, die sich nur als Text und erst einen Augenblick später zustellen lassen.
import { core } from "./core.mjs";

export const tick = () => new Promise((r) => setTimeout(r));
const copy = (x) => JSON.parse(JSON.stringify(x));

/**
 * Beginnt eine Partie. o: wie bei Game.start (M darf eine Funktion sein, die den Kern bekommt), oder { s: Spielstand } zum
 * Fortsetzen. apart: siehe Duo.table; hold: Die Spieler sitzen noch nicht bereit; wire(G, p): Zuhörer anschließen, ehe es losgeht;
 * show(): So lange braucht der Tisch, bis er vorführen kann (ein Versprechen).
 * Liefert
 *   P       die drei Spiele: Tisch, Platz 1, Platz 2 (C: ihre Kerne)
 *   table   der Tisch, wie duo.js ihn führt
 *   post    jede Nachricht des Tischs [Platz, m]; heard: jede an ihn
 *   shows   Runden, die der Tisch vorführt; told: alles, was er dem Bildschirm meldet (on); over: Ausgang [Sieger, Runde]
 *   until(f, was), plan(rd), quit()
 */
export function trio(o, { apart, hold, wire, show = tick } = {}) {
  const C = [0, 1, 2].map(() => core(["mapgen", "duo", "save", "play", "net"], ["Gen", "Save", "Game", "Net", "Duo"])),
    P = C.map((c) => c.Game),
    T = P[0],
    X = { C, P, post: [], heard: [], shows: [], told: [], over: [], boom: null },
    crash = (e) => (X.boom = X.boom || e);
  const table = (X.table = C[0].Duo.table(
      (p, m) => (X.post.push([p, (m = copy(m))]), setTimeout(() => !X.gone && seat[p].get(m))),
      (k) => (X.told.push(k), k == "show" ? (X.shows.push(T.S.rd), show()) : null),
      apart,
    )),
    seat = [0, 1, 2].map((p) => {
      if (!p) return 0;
      const s = C[p].Duo.place((m) => (X.heard.push([p, (m = copy(m))]), setTimeout(() => !X.gone && table.hear(p, m))));
      return { get: (m) => (m.k == "deal" ? void s.sit(m, p).catch(crash) : s.hear(m)) };
    }),
    link = { both: table.both, show: table.show, close: table.close };
  if (wire) P.forEach(wire);
  T.on("over", (S) => X.over.push([S.over, S.rd]));
  T.on("start", () => T.mode == "hot" && (table.deal(1), table.deal(2), hold || table.release()));
  if (typeof o.M == "function") o = { ...o, M: o.M(C[0]) };
  X.run = (o.s ? T.resume(copy(o.s), link) : T.start({ mode: "hot", ...o, link })).catch(crash);
  X.until = async (f, what = f) => {
    for (let i = 0; i < 4000; i++) {
      if (X.boom) throw X.boom;
      const x = f(X);
      if (x) return x;
      await tick();
    }
    throw new Error(`Nie eingetreten: ${what}. Tisch ${T.phase} R${T.S && T.S.rd}, Plätze ${P[1].phase}/${P[2].phase}, ${table.st.slice(1)}`);
  };
  /** Beide planen (die Runde rd), oder die Partie ist vorbei. */
  X.plan = (rd) =>
    X.until(
      () => T.phase == "over" || (T.phase == "split" && (!rd || T.S.rd == rd) && [1, 2].every((p) => P[p].phase == "plan" && P[p].S.rd == T.S.rd && table.st[p] == "plan")),
      "beide planen" + (rd ? " Runde " + rd : ""),
    );
  X.quit = () => ((X.gone = true), P.forEach((G) => G.quit()));
  return X;
}
