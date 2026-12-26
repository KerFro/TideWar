// Zeitverläufe für alle Darstellungen. Einzige Uhr ist Tween.step(dt): Vorspulen heißt größeres dt.
const Tween = (() => {
  let L = [],
    t = 0,
    era = 0; // zählt, wie oft alles abgebrochen wurde
  const E = {
    lin: (k) => k,
    in: (k) => k * k,
    out: (k) => 1 - (1 - k) * (1 - k),
    io: (k) => k * k * (3 - 2 * k),
    out3: (k) => 1 - (1 - k) ** 3,
    back: (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2,
  };
  /** Ruft f(0..1) über ms Millisekunden auf. o: { ease, wait: ms vorher }. Versprechen erfüllt sich am Ende. */
  const run = (ms, f, o = {}) =>
    new Promise((ok) => L.push({ a: t + (o.wait || 0), ms: Math.max(1, ms), f, e: E[o.ease] || o.ease || E.lin, ok, on: 0 }));
  const wait = (ms) => run(ms, null);
  function step(dt) {
    t += dt * 1000;
    const now = L,
      my = era;
    L = [];
    const keep = [];
    for (const w of now) {
      if (t < w.a) {
        keep.push(w);
        continue;
      }
      let k = Math.min(1, (t - w.a) / w.ms);
      try {
        if (w.f) w.f(w.e(k), k);
      } catch (x) {
        // Ein Fehler in einem Verlauf beendet nur diesen; die anderen laufen weiter, und niemand wartet vergeblich
        console.error(x);
        k = 1;
      }
      if (k < 1) keep.push(w);
      else w.ok();
    }
    // Neue Verläufe, die während des Schritts dazukamen, laufen hinten mit
    if (my == era) L = keep.concat(L);
  }
  /** Bricht alles ab; offene Versprechen erfüllen sich, damit nichts hängen bleibt. */
  const clear = () => {
    const l = L;
    L = [];
    era++;
    for (const w of l) w.ok();
  };
  /** Vergisst alles, auch die Versprechen: Was darauf wartet, geht nie weiter. So enden die Abläufe einer alten Karte. */
  const drop = () => {
    L = [];
    era++;
  };
  /** „Weniger Bewegung“, im Spiel oder im System eingestellt (main.js setzt die Klasse): Schnitte statt Fahrten, kein Wackeln,
      keine Blitze. Gilt für alle Darstellungen. */
  const calm = () => typeof document != "undefined" && document.documentElement.classList.contains("calm");
  return { E, run, wait, step, clear, drop, calm, get n() { return L.length; } };
})();
