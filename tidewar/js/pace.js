// Selbsteinstellung der Grafik: womit es auf einem Gerät losgeht, woran gespart wird, wenn es ruckelt, und in welchem Takt
// gezeichnet wird. Hier steht nur die Entscheidung, ohne Browser und ohne Uhr, damit tests/quality.test.mjs sie mit erfundenen
// Geräten prüfen kann. Gemessen und geschaltet wird in main.js.
//
//   Pace.guess({ card, px, dpr, mem, cores, touch, n })   → { l, d }, der Anfang auf einem unbekannten Gerät; n: So viele Bilder
//                                                      dieser Größe entstehen zugleich (geteilter Bildschirm)
//   Pace.fresh({ l, d, f, c, lock, top, per })         → Zustand S: Stufe l, Bildgröße d (in Szenen f), Sparstufe c
//   Pace.beat(S, t, calm)                              Takt des Bildschirms zur Zeit t → ob jetzt ein Bild dran ist
//   Pace.tick(S, { dt, js, gpu, film, cut, calm, idle, own })  ein Bild, Zeiten in ms → null oder die Änderung { l, d, f, c, flat }.
//                                                      film: 1 Titelbild, 2 Kampfszene oder Vorspann · cut: harter Schnitt ·
//                                                      calm: wie bei beat · idle: zählt nicht · own: Der Spieler hat die Güte
//                                                      gewählt, nur der Takt gilt
//   Pace.rest(S, ms)                                   Laden, Umschalten, verdecktes Fenster: Die nächsten ms zählen nicht
//
// Drei Zeiten verraten, wo es klemmt: dt der Abstand der Bilder, js die Rechenzeit des Spiels, gpu die der Grafikkarte (0, wenn
// der Browser sie nicht verrät). Klemmt die Karte, wird erst das Bild kleiner, dann geht es eine Stufe hinunter. Klemmt der
// Prozessor, hilft ein kleineres Bild nicht; dann fallen Schatten und Beiwerk weg. Vielleicht ist aber auch nur der Bildschirm so
// langsam (30 Bilder je Sekunde im Stromsparmodus). Das zeigt ein Blick (S.eye): Ein paar Takte lang zeichnet das Spiel nichts.
// Kommen sie trotzdem nicht schneller, liegt es nicht am Spiel, und alles bleibt so schön, wie es ist.
//
// Gezeichnet wird bei jedem, jedem zweiten, jedem dritten Takt des Bildschirms, aber nie mal so, mal so: 72 gleichmäßige Bilder
// auf einem Bildschirm mit 144 Hz wirken ruhiger als 100 ungleichmäßige. Ziel ist der langsamste Takt mit noch rund 60 Bildern.
const Pace = (() => {
  const LEVELS = ["low", "mid", "high", "ultra"],
    COST = { low: 2.4, mid: 3.3, high: 5, ultra: 9 }, // Haushalt in ms bei 1920 × 1080 auf einer RTX 4070
    LOW = 0.6, // kleinste Bildgröße
    STEP = 0.1,
    FILM = 1000 / 60, // 60 Bilder je Sekunde sind das Ziel, auch wenn der Bildschirm mehr könnte
    REST = 34, // ms: Bewegt sich nichts, genügen Wellen und Fahnen 30
    LOCK = 20000, // so lange bleibt es unten; nach jedem misslungenen Aufstieg doppelt so lange, höchstens
    LONG = 600000,
    step = (d, n) => Math.max(LOW, Math.min(1, Math.round((d + n * STEP) * 10) / 10));

  // ---------- Anfang ----------
  // Stärke einer Grafikkarte nach ihrem Namen, gemessen an einer RTX 4070 (= 1). Die Reihenfolge zählt: der erste Treffer gilt
  const small = (n) => (/laptop|mobile|max-q|\d(m|mx|s)\b/i.test(n) ? 0.78 : 1),
    CARDS = [
      [/swiftshader|llvmpipe|softpipe|software|basic render/, () => 0],
      // Firefox nennt nur eine Karte aus derselben Schublade
      [/or similar/, (m, n) => (/gtx 980/.test(n) ? 0.45 : /r9 200/.test(n) ? 0.4 : /apple m1/.test(n) ? 0.2 : /adreno.*6[5-9]\d|mali-g/.test(n) ? 0.06 : 0.04)],
      [/\b[rg]tx (a?\d)000|rtx pro/, (m) => [0, 0.2, 0.4, 0.45, 0.6, 0.8, 1][+(m[1] || "6").slice(-1)] || 0.4],
      [/\bmx ?\d{3}/, () => 0.1],
      [
        /\b(?:rtx|gtx|gt|geforce) (\d{1,2})(\d0)(?:mx?)?\b ?(ti)?/,
        (m, n) => ({ 9: 0.3, 10: 0.45, 16: 0.55, 20: 0.65, 30: 0.95, 40: 1.15, 50: 1.3 }[m[1]] || 0.12) * ({ 50: 0.38, 60: 0.56, 70: 0.85, 80: 1.15, 90: 1.5 }[m[2]] || 0.15) * (m[3] ? 1.12 : 1) * small(n),
      ],
      [/nvidia|geforce|quadro/, () => 0.2],
      [/\brx (\d\d)\d\d/, (m, n) => ({ 53: 0.12, 55: 0.26, 56: 0.42, 57: 0.5, 64: 0.18, 65: 0.25, 66: 0.48, 67: 0.7, 68: 0.95, 69: 1.1, 76: 0.55, 77: 0.85, 78: 1, 79: 1.4, 90: 1.1 }[m[1]] || 0.4) * small(n)],
      [/\brx (\d)\d\d\b/, (m) => (m[1] > 3 ? 0.26 : 0.1)],
      [/radeon.* (\d)\d0m\b/, (m) => ({ 6: 0.12, 7: 0.15, 8: 0.19 }[m[1]] || 0.08)],
      [/vega (56|64)|radeon vii/, () => 0.4],
      [/radeon pro|\br9\b/, () => 0.22],
      [/radeon|\bamd\b|\bati\b/, () => 0.06],
      [/\b([ab])(\d)\d0\b.*graphics|\barc.* ([ab])(\d)\d0\b/, (m) => ((m[1] || m[3]) == "b" ? 0.65 : { 3: 0.2, 5: 0.45, 7: 0.55 }[m[2] || m[4]] || 0.2)],
      [/\barc\b/, () => 0.15],
      [/intel.*\bxe\b/, () => 0.08],
      [/intel/, (m, n) => (/iris|u?hd graphics 7/.test(n) ? 0.045 : 0.025)],
      [/apple m(\d+)(?: (pro|max|ultra))?/, (m) => 0.15 * 1.2 ** (m[1] - 1) * ({ pro: 2, max: 4, ultra: 7 }[m[2]] || 1)],
      [/apple/, (m, n, touch) => (touch ? 0.12 : 0.2)], // Safari verrät nicht mehr
      [/adreno\D*x\d/, () => 0.13],
      [/adreno\D*(\d)(\d)\d/, (m) => (m[1] > 7 ? 0.17 : m[1] == 7 ? (m[2] > 2 ? 0.12 : 0.05) : m[1] == 6 && m[2] > 3 ? 0.045 : 0.015)],
      [/immortalis|xclipse/, () => 0.1],
      [/mali-g(\d+)/, (m) => (m[1] >= 710 ? 0.07 : m[1] >= 76 && m[1] < 100 ? 0.045 : 0.015)],
      [/mali|powervr|videocore|vivante|tegra/, () => 0.012],
    ];
  function might(card, touch) {
    const n = card.toLowerCase();
    for (const [r, f] of CARDS) {
      const m = r.exec(n);
      if (m) return f(m, n, touch);
    }
    return touch ? 0.04 : 0.3;
  }
  /** Anteil der Zeit, den ein Bild mit n-mal so vielen Punkten braucht: Schatten und Netze hängen nicht an der Bildgröße. */
  const area = (n) => 0.3 + 0.7 * n;
  /** Womit es losgeht: die höchste Stufe, die nach dem Haushalt sicher flüssig läuft. Lieber eine zu tief: Der Aufstieg fällt
      niemandem auf, ein ruckelnder Anfang schon. px: Bildpunkte der Leinwand je Stufe. */
  function guess({ card = "", px, dpr = 1, mem = 8, cores = 8, touch = false, n = 1 }) {
    const k = might(card, touch) ** 0.8, // schwache Karten schaffen mehr, als ihre Rechenleistung sagt: Die Netze sind dieselben
      top = cap({ mem, cores, touch }),
      ms = (i, d) => n * (COST[LEVELS[i]] / k) * area((px[i] * d * d) / 2.07e6);
    for (let i = LEVELS.indexOf(top); i > 0; i--)
      // Auf feinen Bildschirmen fällt ein etwas kleineres Bild nicht auf
      for (let d = 1; d >= (dpr >= 1.5 || px[i] > 5e6 ? 0.7 : 1); d = step(d, -1)) if (ms(i, d) < 14) return { l: LEVELS[i], d };
    let d = 1;
    while (d > LOW && ms(0, d) > 20) d = step(d, -1);
    return { l: "low", d };
  }
  /** Höchste Stufe, für die Speicher und Kerne reichen. */
  const cap = ({ mem = 8, cores = 8, touch }) => (mem <= 2 ? "low" : (touch && mem <= 4) || cores <= 2 ? "mid" : touch || mem <= 4 ? "high" : "ultra");

  // ---------- Unterwegs ----------
  /** Zustand zu Beginn, auch aus einem gespeicherten Stand; Unsinn darin gilt nicht. */
  function fresh(o = {}) {
    const size = (x) => (x >= LOW && x <= 1 ? step(x, 0) : 1),
      lock = o.lock > LOCK ? Math.min(o.lock, LONG) : LOCK;
    return {
      l: LEVELS.includes(o.l) ? o.l : "high",
      d: size(o.d),
      f: size(Math.min(o.f || 1, o.d || 1)),
      c: [1, 2].includes(o.c) ? o.c : 0,
      top: LEVELS.includes(o.top) ? o.top : "ultra",
      t: 0, // Uhr
      wait: 0, // bis dahin zählt nichts
      idle: false,
      film: false,
      // Takt
      per: o.per || FILM, // Abstand der Takte, soweit bekannt,
      seen: -LONG, // und wann er zuletzt nachgesehen wurde
      eye: 0, // so viele Takte soll das Spiel noch nichts zeichnen
      at: 0, // voriger Takt
      B: new Float64Array(24), // die letzten Abstände
      b: 0,
      still: 0, // Takte in Ruhe
      last: 0, // Zeit des vorigen Bildes
      k: [1, 1], // gezeichnet wird bei jedem k-ten Takt, auf der Karte und in Szenen
      kup: -LONG, // letzter Versuch, wieder öfter zu zeichnen,
      kban: 0, // vorher kein weiterer,
      klock: LOCK, // und so lange dauert die Pause
      // Messfenster: Zahl der Bilder, ihre Abstände, Summen
      n: 0,
      L: new Float64Array(400),
      sum: 0,
      js: 0,
      late: -1, // Anteil verspäteter Bilder, geglättet; -1: noch unbekannt
      peak: 0, // höchste Zeit der Karte in letzter Zeit
      good: 0, // flüssige Fenster in Folge
      bad: 0, // ruckelnde in Folge
      end: 0, // ruckelnde, seit alle Mittel ausgeschöpft sind
      by: "gpu", // was zuletzt geholfen hat: die Karte zu entlasten oder den Prozessor
      try: null, // laufender Versuch, das herauszufinden, siehe probe
      deaf: 0, // bis dahin zählt leichtes Ruckeln nicht: Es lag nicht am Spiel
      risk: null, // Stand vor dem letzten Aufstieg, solange der sich noch bewähren muss
      up: -LONG, // letzter Aufstieg
      ban: lock > LOCK ? lock : 0, // vorher kein weiterer
      lock,
      act: null, // Szene: Zahl der Fenster, davon ruckelnde, höchste Zeiten
      calm: 0, // flüssige Szenen in Folge
      brave: 2, // so viele braucht es ohne Uhr für ein größeres Bild
      more: false, // Das Bild der Szenen ist gerade erst gewachsen
    };
  }
  /** Neues Messfenster; all: Auch was davor war, sagt nichts mehr. */
  function clear(S, all) {
    S.n = S.sum = S.js = 0;
    if (all) S.late = -1;
  }
  function rest(S, ms) {
    S.wait = Math.max(S.wait, S.t + ms);
    S.eye = 0;
    clear(S);
  }

  // ---------- Takt ----------
  const most = (S, ms) => Math.max(1, Math.floor(ms / S.per)),
    goal = (S) => most(S, 17.5) * S.per; // so lange darf ein Bild dauern
  /** calm: Es bewegt sich nichts, und niemand rührt etwas an. Beginnt sich etwas zu regen, ist sofort das nächste Bild dran. */
  function beat(S, t, calm) {
    const p = t - S.at;
    S.at = t;
    if (S.eye) return (S.last = t), true;
    S.still = calm ? S.still + 1 : 0;
    if (p > 2 && p < 45) {
      S.B[S.b++] = p;
      if (S.b == S.B.length) {
        // Der Bildschirm ist so schnell wie die schnellsten Takte. Langsamer als gedacht ist er nur, wenn auch in Ruhe keiner kommt
        const l = S.B.slice().sort().filter((x, i, l) => x < l[2] * 1.2),
          per = l.reduce((a, x) => a + x, 0) / l.length;
        if (per < S.per * 0.97 || S.still > S.b) S.per = Math.max(4, per);
        S.b = 0;
      }
    } else S.b = 0;
    // Nach der Uhr statt abgezählt: Kommt ein Takt gar nicht erst, weil die Karte zu tun hat, verschiebt sich sonst alles
    if (t - S.last < (Math.max(S.k[+S.film], calm ? most(S, REST) : 1) - 0.5) * S.per) return false;
    S.last = t;
    return true;
  }
  /** Der Takt ohne eigene Arbeit. Die ersten Takte warten noch auf die Bilder davor; und rechnet das Spiel selbst so lange,
      sagt der Abstand nichts über den Bildschirm. */
  function look(S, m) {
    S.L[S.n++] = m.js > 0.5 * m.dt ? 99 : m.dt;
    if (--S.eye) return null;
    const p = S.L.slice(S.n - 4, S.n).sort()[1];
    if (p < 45) S.per = Math.max(4, p); // langsamer ist kein Bildschirm
    S.seen = S.t;
    S.b = 0;
    clear(S, true);
    return null;
  }
  /** Passt nicht mehr in den Takt, was gezeichnet wird, kommt nur noch jeder zweite dran. Unter 60 Bilder geht es bloß, wenn
      sonst nichts mehr hilft (far), und dafür muss es deutlich ruckeln. Liefert, ob sich etwas geändert hat. */
  function slower(S, w, far) {
    const i = +S.film,
      k = S.k[i],
      own = most(S, 17.5),
      max = far && w.a > own * S.per * 1.35 ? most(S, REST) : own;
    if (k >= max) return false;
    S.k[i] = Math.min(max, Math.max(k + 1, Math.ceil((Math.max(w.gpu, w.js) * 1.08) / S.per)));
    if (S.t - S.kup < 12000) S.klock = Math.min(S.klock * 2, LONG); // eben erst hinaufgegangen: Das war zu früh
    S.kban = S.t + S.klock;
    S.kup = -LONG;
    S.late = -1;
    return true;
  }
  function faster(S, w) {
    const i = +S.film,
      T = (S.k[i] - 1) * S.per;
    if (!T || S.good < 3 || S.t < S.kban || S.late > 0.04 || w.js > 0.6 * T) return;
    if (w.gpu ? Math.max(w.gpu, i ? 0 : S.peak) > 0.72 * T : S.good < 30) return;
    S.k[i]--;
    S.kup = S.t;
    S.late = -1;
  }

  // ---------- Ein Bild ----------
  function tick(S, m) {
    S.t += m.dt;
    if (S.eye) return look(S, m);
    // In Ruhe takten Karte und Prozessor herunter, ihre Zeiten sagen wenig. Dort zählt nur, was weit von 30 Bildern entfernt
    // ist: Dann sind beide voll beschäftigt
    const idle = m.idle || (m.calm && m.dt < (S.idle ? 1.6 : 1.2) * REST);
    if (idle || S.idle) {
      if (!(S.idle = !!idle)) rest(S, 400);
      return null;
    }
    if (m.dt > 1000) return rest(S, 300), null; // der Rechner war weg, nicht langsam
    if (S.film != !!m.film || m.cut) {
      // Mitten in einer Szene ändert sich nichts. Erst ihr Ende oder ein Schnitt verdeckt den Wechsel
      const o = S.film && !m.own ? judge(S) : null;
      S.film = !!m.film;
      S.good = S.bad = 0;
      S.late = -1;
      S.act = null;
      rest(S, 200);
      return put(S, o);
    }
    if (S.t < S.wait) return null;
    S.L[S.n++] = m.dt;
    S.sum += m.dt;
    S.js += m.js;
    // Ein Fenster dauert eine Sekunde; auf sehr langsamen Geräten länger, damit genug Bilder darin sind
    if (S.n < S.L.length && (S.sum < 1000 || (S.n < 8 && S.sum < 2500))) return null;
    const l = S.L.slice(0, S.n).sort(),
      n = S.n - Math.ceil(S.n * 0.04), // einzelne Hänger (Laden, Aufräumen) zählen nicht
      w = { a: 0, late: 0, mid: l[S.n >> 1], js: S.js / S.n, gpu: m.gpu || 0 },
      T = goal(S),
      E = S.k[+S.film] * S.per; // so weit sollten die Bilder auseinanderliegen
    for (let i = 0; i < S.n; i++) {
      if (i < n) w.a += l[i] / n;
      if (l[i] > E + 0.6 * S.per) w.late += 1 / S.n;
    }
    clear(S);
    S.late = S.late < 0 ? w.late : S.late + (w.late - S.late) * 0.25;
    // Der Blick wandert: Nahes und Dichtes kostet mehr als der Rand der Karte. Doppelt so viel aber kaum, dann war es eine
    // Überlastung, und die soll nicht noch minutenlang nachwirken
    if (!S.film) S.peak = Math.max(S.peak * (w.gpu < 0.5 * S.peak ? 0.85 : 0.985), w.gpu);
    // Deutlich zu langsam zählt sofort, ein paar verpasste Takte je Sekunde erst, wenn es so bleibt. Hat die Karte dabei noch
    // Luft, liegt es an anderen Programmen, und das Spiel kann nichts dafür
    const slow = w.a > E * 1.12 + 0.6 || w.late > 0.29 ? 1 : S.late > (!w.gpu ? 0.05 : w.gpu > 0.92 * E ? 0.03 : 1) ? 0.4 : 0;
    if (slow) {
      // Liegt es am Bildschirm? In einer Kampfszene fiele das Nachsehen auf
      const old = S.t - S.seen > 60000;
      if (old && w.mid > E * 1.1 && m.film != 2) return (S.eye = 7), null;
      S.good = 0;
      S.bad += slow;
      if (S.bad >= 0.8 && !(old && S.film) && slower(S, w, m.own || S.film)) return (S.bad = 0), scene(S, m, w, slow, E, T);
    } else {
      S.good++;
      S.bad = 0;
      faster(S, w);
    }
    if (S.film) return scene(S, m, w, slow, E, T);
    return m.own ? null : put(S, slow ? down(S, w, T) : rise(S, w, Math.min(T, FILM)));
  }
  /** Übernimmt die Entscheidung o und nennt, was daran neu ist. */
  function put(S, o) {
    if (!o) return null;
    const ms = () => COST[S.l] * area(S.d * S.d),
      was = ms();
    let ch = null;
    for (const k in o) if (S[k] !== o[k]) (ch ||= {})[k] = S[k] = o[k];
    if (ch) S.late = -1;
    S.peak *= ms() / was;
    if (S.f > S.d) S.f = S.d; // Szenen sind immer teurer als die Karte
    return ch;
  }

  // ---------- Es ruckelt ----------
  function down(S, w, T) {
    if (S.risk && S.bad >= 0.8) {
      const o = S.risk; // der letzte Aufstieg war zu viel
      return lock(S, true), o;
    }
    if (S.bad < 2 && w.a < T * 2.2) return null; // eine schlechte Sekunde ist noch kein schlechtes Gerät
    lock(S, S.t - S.up < 60000);
    const o = remedy(S, w, T);
    if (o) {
      S.bad = 1; // hilft es nicht, folgt nach einer Sekunde der nächste Schritt
      S.end = 0;
      return o;
    }
    // Alle Mittel ausgeschöpft und noch immer keine 14 Bilder je Sekunde: Da hilft nur die flache Karte
    if (w.a > 70) S.end += w.a > 120 ? 2 : 1;
    else slower(S, w, true);
    return S.end > 2 ? { flat: 1 } : null;
  }
  /** Nach einem Abstieg bleibt es eine Weile unten; kam er bald nach einem Aufstieg, beim nächsten Mal länger, nach einer
      misslungenen Stufe erst recht: Die sieht man kommen und gehen. */
  function lock(S, again) {
    if (again) S.lock = Math.min(S.lock * (S.risk && S.risk.l != S.l ? 4 : 2), LONG);
    S.ban = S.t + S.lock;
    S.up = -LONG;
    S.risk = null;
  }
  /** Der nächste Schritt gegen das Ruckeln: die Karte entlasten oder den Prozessor. */
  function remedy(S, w, T) {
    // Kommt die Karte nicht nach, wartet auch das Spiel auf sie: js ist dann so lang wie gpu
    if (w.gpu > 0.7 * T && w.gpu > w.js * 0.8) return shrink(S, w, T);
    if (w.gpu && w.js > 0.55 * T) return thrift(S, w);
    // Beide haben Luft, und trotzdem ruckelt es ein wenig: Das ist ein anderes Programm
    if (w.a < 1.6 * T && (S.t < S.deaf || (w.gpu && !S.try && w.a < 1.25 * T))) return null;
    return probe(S, w, T);
  }
  /** Die Uhren sagen nichts, also ausprobieren, Schritt für Schritt. Was nicht hilft, wird zurückgenommen. Hilft gar nichts,
      bleibt alles, wie es war; nur bei großer Not geht es trotzdem weiter hinunter. */
  function probe(S, w, T) {
    const now = () => ({ l: S.l, d: S.d, c: S.c }),
      need = w.a > 1.6 * T,
      // Die andere Abhilfe versuchen, ohne die Schritte, die nichts gebracht haben
      turn = () => {
        Object.assign(t, { by: t.by == "gpu" ? "cpu" : "gpu", sure: false, n: 0, turns: t.turns + 1 });
        s = { ...S, ...t.was };
        return t.turns < 2;
      };
    let t = S.try,
      s = S;
    if (!t) t = S.try = { was: now(), by: S.by, sure: false, n: 0, turns: 0, a: 0, late: 0 };
    else if (w.a < t.a * 0.93 || S.late < t.late * 0.4) Object.assign(t, { was: now(), sure: true, n: 0 }); // das half, weiter so
    else if (++t.n > 1 && !turn()) return need ? null : giveUp(S);
    t.a = w.a;
    t.late = S.late;
    do {
      const o = t.by == "cpu" ? thrift(s, w) : t.sure || need || s.d == LOW ? shrink(s, w, T) : { d: step(s.d, -1) };
      // Eine Stufe tiefer sieht man. Das kommt erst infrage, wenn feststeht, dass diese Abhilfe hilft
      if (o && (need || t.sure || !o.l)) return { l: s.l, d: s.d, c: s.c, ...o };
    } while (turn());
    return need ? null : giveUp(S);
  }
  function giveUp(S) {
    const o = S.try.was;
    S.try = null;
    S.deaf = S.t + LONG;
    return o;
  }
  /** Größtes Bild, das in der Stufe l in ms passt. full: Zeit der heutigen Stufe für ein volles Bild. */
  function fit(S, l, full, ms) {
    let d = 1;
    while (d > LOW && ((full * COST[l]) / COST[S.l]) * area(d * d) > ms) d = step(d, -1);
    return d;
  }
  /** Höchste tiefere Stufe, in der wenigstens das kleinste Bild in ms passt, mit der passenden Bildgröße. */
  function sink(S, full, ms) {
    let j = LEVELS.indexOf(S.l) - 1;
    while (j && ((full * COST[LEVELS[j]]) / COST[S.l]) * area(LOW * LOW) > ms) j--;
    return { l: LEVELS[j], d: fit(S, LEVELS[j], full, 0.8 * ms) };
  }
  /** Die Karte schafft es nicht: kleineres Bild, dann eine Stufe tiefer. Reicht das kleinste Bild ohnehin nicht, sofort. */
  function shrink(S, w, T) {
    const low = S.l == LEVELS[0],
      full = (w.gpu || w.a) / area(S.d * S.d);
    if (S.d > LOW && (low || full * area(LOW * LOW) < T * 0.95)) return { d: step(S.d, -1) };
    return low ? (S.c < 2 ? { c: S.c + 1 } : null) : sink(S, full, T);
  }
  /** Der Prozessor schafft es nicht: weniger Schatten, weniger Beiwerk. Eine Stufe opfert das Spiel dafür erst unter 60 Bildern. */
  function thrift(S, w) {
    const i = LEVELS.indexOf(S.l);
    return S.c < 2 ? { c: S.c + 1 } : i && w.a > FILM * 1.12 ? { l: LEVELS[i - 1] } : null;
  }

  // ---------- Szenen ----------
  /** Ein Fenster mitten in einer Szene wird nur aufgeschrieben. Hinter dem Titelbild fällt ein Wechsel nicht auf, da genügen zwei. */
  function scene(S, m, w, slow, E, T) {
    if (!S.film) return null;
    const q = (S.act ||= { n: 0, slow: 0, a: 0, js: 0, gpu: 0 });
    q.n++;
    q.slow += w.a > T * 1.12 + 0.6 ? 1 : E > T * 0.9 ? slow : 0;
    for (const k of ["a", "js", "gpu"]) q[k] = Math.max(q[k], w[k]);
    if (m.film == 2 || m.own || q.n < 2) return null;
    const o = judge(S);
    S.act = null;
    return put(S, o);
  }
  /** Eine Szene ist vorbei: Bildgröße für die nächste, bei hoffnungslosen Fällen auch gleich die nächste Stufe. */
  function judge(S) {
    const q = S.act,
      T = goal(S);
    if (!q || !q.n) return null;
    const bad = q.slow / q.n >= 0.4,
      i = LEVELS.indexOf(S.l);
    S.calm = bad ? 0 : S.calm + 1;
    if (!bad) S.end = 0;
    else if (!i && S.f == LOW && q.a > 70) return (S.end += q.a > 120 ? 2 : 1) > 2 ? { flat: 1 } : null;
    if (q.js > 0.6 * T && q.js > q.gpu) return null; // da hilft kein kleineres Bild
    const full = (q.gpu || q.a) / area(S.f * S.f),
      best = q.gpu ? fit(S, S.l, full, 0.85 * T) : bad ? Math.max(LOW, step(S.f, -2)) : 1,
      grown = S.more;
    S.more = false;
    if (bad && (best < S.f || (i && S.f == LOW && q.a > T * 1.8))) {
      if (grown && !q.gpu) S.brave = Math.min(S.brave * 2, 64);
      S.k[1] = Math.min(S.k[1], most(S, 17.5)); // mit weniger Punkten darf der Takt wieder der volle sein
      if (S.f > LOW) return { f: best };
      const { l, d } = sink(S, full, T);
      return { l, f: d };
    }
    if (S.f >= S.d || best <= S.f || (!q.gpu && S.calm < S.brave)) return null;
    S.calm = 0;
    S.more = true;
    return { f: step(S.f, 1) };
  }

  // ---------- Es läuft ----------
  /** Mit genug Luft kommt zurück, was gespart wurde: Bildgröße, Schatten, Stufe. */
  function rise(S, w, T) {
    S.end = 0;
    if (S.try && S.good > 4) (S.by = S.try.by), (S.try = null); // der letzte Schritt hat geholfen
    if (S.k[0] > most(S, 17.5)) return null; // flüssig ist es nur, weil jeder zweite Takt ausfällt
    // Ohne Uhr ist nur sicher, dass alles in den Takt passt; auf schnellen Bildschirmen sagt das schon viel
    const own = S.k[0] * S.per,
      g = w.gpu ? S.peak : own < 0.6 * T ? own : 0,
      sure = S.late < 0.04 && w.js < 0.7 * T,
      long = sure && S.good > 39,
      // Karten takten herunter, wenn sie wenig zu tun haben, und wirken dann langsamer, als sie sind
      room = (long ? 0.85 : 0.7) * (long && w.gpu && g < 0.45 * T ? 1.4 : 1) * T,
      i = LEVELS.indexOf(S.l);
    if (S.risk && S.t - S.up > 10000) S.risk = null;
    if (S.risk || S.t < S.ban) return null;
    let o = null;
    if (S.d < 1) {
      const d = step(S.d, 1);
      if (g ? S.good > 3 && (g * area(d * d)) / area(S.d * S.d) < room : S.good > 7 && sure) o = { d };
    } else if (S.c) {
      if (S.good > 9 && w.js < 0.5 * T && g * 1.25 < room) o = { c: S.c - 1 };
    } else if (i < LEVELS.indexOf(S.top) && sure) {
      // Die neue Stufe beginnt mit dem größten Bild, das sicher geht; ein etwas kleineres sieht in ihr noch immer besser aus
      const l = LEVELS[i + 1],
        d = g ? fit(S, l, g * 1.1, room) : 0.8;
      if (d >= 0.8 && (g ? S.good > 14 : long)) o = { l, d };
    }
    if (!o) return null;
    S.risk = { l: S.l, d: S.d, c: S.c };
    S.up = S.t;
    S.good = 0;
    return o;
  }

  return { LEVELS, COST, LOW, might, guess, cap, fresh, beat, rest, tick, goal };
})();
