// Geteilter Bildschirm am Tisch (Bauplan §23): zwei Rahmen nebeneinander, die gemeinsame Tastatur, der Ton beider Plätze und die
// Tafeln zum Platznehmen. Den Ablauf dahinter führt duo.js, was in einem Rahmen geschieht seat.js.
//
//   Split.init()       einmal beim Start, vor allen anderen Zuhörern der Tastatur
//   Split.open()       öffnet die Hälften für eine neue oder geladene Partie und liefert die Verbindung für Game
//   Split.frame()      jedes Bild des Tischs
//   Split.covers       Liegen die Hälften über dem Tisch? Dann ruht seine Darstellung
//   Split.KEYS cap     Tastenbelegung je Spieler { Taste: Befehl } und die Aufschrift einer Taste
//
// Kein Rahmen bekommt je den Tastaturfokus. Alle Tasten hört der Tisch und schickt dem Platz, was sie bedeuten; so gehen auch
// zwei Tasten im selben Augenblick an den Richtigen.
const Split = (() => {
  const BOTH = [1, 2],
    SLIDE = 440, // ms, in denen die Hälften auseinander- oder zusammenfahren (split.css)
    HOLD = [260, 95], // ms, bis eine gehaltene Richtungstaste weiterläuft, und dann je Schritt
    SAME = 70, // ms, in denen zwei Richtungstasten als eine schräge gelten
    CALM = { ready: 650, ok: 450, next: 450 }, // ms nach einem Wechsel, in denen eine Taste noch nicht zählt, siehe meant()
    REST = 450, // ms Pause, an denen zu merken ist, dass niemand mehr hämmert
    MUTE = [20, 45]; // s, bis ein Rahmen als gesperrt gilt, aus dem gar nichts kommt, und als hängen geblieben, wenn nichts mehr kommt

  // ---------- Tasten ----------
  // Es zählt die Lage der Taste, nicht ihre Aufschrift: Auf einer deutschen Tastatur liegt unten links Y statt Z
  const KEYS = [
    null,
    {
      KeyW: "up", KeyA: "left", KeyS: "down", KeyD: "right", Space: "ok", KeyQ: "back", KeyE: "next", KeyR: "menu", KeyF: "ready",
      Digit1: "p1", Digit2: "p2", Digit3: "p3", KeyZ: "undo", KeyX: "hold", KeyC: "map", KeyV: "threat", KeyT: "in", KeyG: "out",
    },
    {
      ArrowUp: "up", ArrowLeft: "left", ArrowDown: "down", ArrowRight: "right", Enter: "ok", Backspace: "back", KeyL: "next", KeyO: "menu", KeyP: "ready",
      Digit8: "p1", Digit9: "p2", Digit0: "p3", Comma: "undo", Period: "hold", KeyJ: "map", KeyK: "threat", KeyI: "in", KeyU: "out",
      // Der Ziffernblock kennt auch die Schrägen
      Numpad8: "up", Numpad4: "left", Numpad2: "down", Numpad6: "right", Numpad7: "nw", Numpad9: "ne", Numpad1: "sw", Numpad3: "se",
      Numpad5: "ok", NumpadEnter: "ok", NumpadDecimal: "back", NumpadAdd: "next", Numpad0: "menu", NumpadSubtract: "ready",
    },
  ]; // prettier-ignore
  const DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], nw: [-1, -1], ne: [1, -1], sw: [-1, 1], se: [1, 1] },
    SIGNS = { ArrowUp: "↑", ArrowLeft: "←", ArrowDown: "↓", ArrowRight: "→", Comma: ",", Period: "." },
    lang = typeof navigator == "undefined" ? "" : navigator.language || "",
    // Browser, die ihre Tastatur nicht verraten: Die Sprache lässt meist darauf schließen
    land = /^(de|cs|sk|sl|hr|hu)\b|^(fr|it)-CH/i.test(lang)
      ? { KeyZ: "Y", KeyY: "Z" }
      : /^fr(-(FR|BE|LU))?$|^nl-BE/i.test(lang)
        ? { KeyQ: "A", KeyA: "Q", KeyW: "Z", KeyZ: "W", Comma: ";", Period: ":" }
        : {},
    typed = new Map(); // … und genau sagt es jede Taste, sobald sie einmal gedrückt war
  let layout = null; // was der Browser über die Tastatur sagt
  /** Aufschrift der Taste auf diesem Gerät. */
  function cap(code) {
    if (code.startsWith("Digit")) return code[5]; // auch wo ohne Umschalten ein anderes Zeichen kommt, steht die Ziffer darauf
    const k = !code.startsWith("Arrow") && ((layout && layout.get(code)) || typed.get(code));
    return k ? k.toUpperCase() : land[code] || SIGNS[code] || code.replace("Key", "");
  }
  /** Taste des Spielers p für den Befehl c. */
  const keyOf = (p, c) => cap(Object.keys(KEYS[p]).find((k) => KEYS[p][k] == c)),
    caps = (p) => Object.fromEntries("up left down right ok back next menu ready p1 p2 p3 undo hold map threat in out".split(" ").map((c) => [c, keyOf(p, c)]));

  // ---------- Rahmen ----------
  const none = () => ({
    f: null, // Rahmen
    sign: false, // Er hat schon etwas von sich hören lassen
    mute: 0, // so viele Sekunden schweigt er schon
    here: false, // Die Seite darin läuft
    drawn: false, // … und hat ein erstes Bild gezeichnet
    sat: false, // Der Spieler ist bereit
    held: new Map(), // gehaltene Richtungstasten → [x, y]
    t: 0, // Zeitgeber der Wiederholung
    at: 0, // wann die letzte Richtungstaste dazukam
    last: {}, // letzter Druck je Befehl, siehe meant()
    calm: {}, // … und welche beim letzten Wechsel gerade gehämmert wurden
    lost: 0, // so oft hat er den Stand in dieser Runde neu verlangt
    up: null, // wartet auf das erste Bild nach dem Ausruhen
  });
  let box = null, // #split
    A = [null, none(), none()],
    T = null, // Regeln des Tischs zur laufenden Partie, siehe Duo.table
    link = null, // Verbindung, die Game zuletzt bekommen hat
    seated = false, // Beide sitzen; bis dahin liegen die Tafeln über den Hälften
    whole = false, // Die Hälften sind auseinander, der Tisch zeigt die Runde
    nap = false, // … und die Plätze ruhen
    since = 0, // letzter Wechsel dessen, was zu sehen ist
    mod = false, // Strg oder ⌘ ist gedrückt
    step = 0, // zählt die Wechsel: Ein neuer beendet den laufenden
    askT = 0,
    stung = {}, // wann welcher Akzent zuletzt klang
    said = ""; // was die Plätze zuletzt über Menüs und Ruhe erfuhren
  const el = (q) => box.querySelector(q),
    kbd = (s) => `<kbd>${s}</kbd>`,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    /** Zwei Bilder später; in einem verdeckten Fenster, das nichts zeichnet, trotzdem bald. */
    frames = () => Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), sleep(250)]),
    calm = () => Tween.calm();

  function post(p, m) {
    const w = A[p].f && A[p].f.contentWindow;
    if (m.k == "deal") m.film = m.fresh && App.grand; // Beide sehen den Auftakt, jeder von seiner Seite
    if (w) w.postMessage(m, "*");
  }
  /** Was der Platz p über Einstellungen und Grafikkarte wissen muss, ehe er lädt. */
  function luggage() {
    const set = {};
    for (const k in Save.SET) set[k] = Save.get(k);
    return JSON.stringify({ v: 1, set, tune: Save.prof.tune, weak: Save.prof.weak | Save.prof.weak2 });
  }
  /** Je größer das Bild, desto besser für zwei Hälften. Die Taste dafür gibt es unter Windows und Linux. */
  const f11 = () => /^(Win|Linux (x86|i))/.test(navigator.platform) && matchMedia("(hover: hover)").matches && !matchMedia("(display-mode: fullscreen)").matches;
  function build() {
    if (box) return;
    box = document.createElement("div");
    box.id = "split";
    box.innerHTML =
      BOTH.map((p) => `<section class="s-half s-p${p}" data-p="${p}" aria-label="${FACTION[p].s}"><div class="s-card"></div></section>`).join("") +
      `<div class="s-seam" aria-hidden="true"></div>` +
      `<div class="s-esc"><span>Both of you play on the keyboard.</span>${f11() ? `<span class="s-f11">${kbd("F11")}Full screen</span>` : ""}<button type="button" class="bt" tabindex="-1">${kbd("Esc")}Menu</button></div>`;
    el(".s-esc button").addEventListener("click", () => HEAR.menu());
    // Die Maus hat hier nichts zu tun. Wer trotzdem klickt oder tippt, erfährt für einen Moment, wie es geht
    box.addEventListener("pointerdown", () => {
      box.classList.add("s-ask");
      clearTimeout(askT);
      askT = setTimeout(() => box && box.classList.remove("s-ask"), 4000);
    });
    document.getElementById("menu").before(box);
    const q = new URLSearchParams(location.search);
    for (const p of BOTH) {
      const f = (A[p] = none()).f = document.createElement("iframe"),
        own = new URLSearchParams({ seat: p });
      for (const k of ["view", "mute"]) if (q.has(k)) own.set(k, q.get(k));
      f.name = luggage();
      f.title = FACTION[p].s;
      f.inert = true;
      f.tabIndex = -1;
      f.setAttribute("aria-hidden", "true");
      f.src = "?" + own;
      el(".s-p" + p).prepend(f);
    }
    // Die Tasten gehören der Seite, nicht einem Knopf, der gerade noch gedrückt war
    if (document.activeElement && document.activeElement != document.body) document.activeElement.blur();
    // Manche Seiten dürfen keine Rahmen öffnen, etwa in einer strengen Einbettung
    const mine = box,
      look = () => {
        if (box !== mine || BOTH.every((p) => A[p].drawn)) return;
        // Im Hintergrund zeichnet der Browser nichts, dann kommt auch nichts
        if (!document.hidden && BOTH.some((p) => !A[p].drawn && ++A[p].mute > MUTE[+A[p].sign])) return HEAR.fail();
        setTimeout(look, 1000);
      };
    look();
  }
  function fail(t) {
    App.leave();
    Game.toast(t, "warn");
  }
  /** Räumt die Hälften weg und gibt ihren Grafikspeicher frei. */
  function drop() {
    if (!box) return;
    release();
    box.remove();
    box = T = link = null;
    A = [null, none(), none()];
    seated = whole = nap = false;
    said = "";
    step++;
  }
  function open() {
    build();
    whole = nap = false;
    turned();
    step++;
    box.classList.remove("s-whole");
    box.classList.toggle("s-sat", seated);
    const ON = { show: part, watch: turned, turn: () => (turned(), join()), plan: () => Game.emit("orders") },
      t = (T = Duo.table(post, (k) => ON[k](), (S) => !!S.fog || Save.get("rounds") == "halves")),
      me = { both: t.both, show: t.show, close: () => (t.close(), link === me && drop()) };
    return (link = me);
  }
  /** Auf dem Bildschirm beginnt etwas Neues. */
  function turned() {
    since = performance.now();
    for (const p of BOTH) for (const c in CALM) A[p].calm[c] = since - (A[p].last[c] || -1e9) < 1000;
  }
  /** Meint dieser Druck, was jetzt zu sehen ist? Kommt er gleich nach einem Wechsel, galt er noch dem Bild davor. Und wer eben
      noch vorgespult hat und weiterhämmert, will nicht die neue Runde abschließen: Dann muss die Taste erst kurz ruhen. */
  function meant(p, c) {
    const { last, calm } = A[p],
      now = performance.now(),
      gap = now - (last[c] || -1e9);
    if (!CALM[c]) return true;
    last[c] = now;
    if (now - since < CALM[c] || gap < (calm[c] ? REST : c == "ready" ? 300 : 0)) return false;
    calm[c] = false;
    return true;
  }

  // ---------- Auseinander und zusammen ----------
  /** Die Runde ist ausgerechnet: Der Tisch zeichnet wieder, die Hälften geben ihn frei. */
  async function part() {
    const my = ++step;
    release();
    whole = true;
    turned();
    await frames();
    if (my != step) return;
    nap = true;
    box.classList.add("s-whole");
    await sleep(calm() ? 160 : SLIDE);
  }
  /** Beide planen: Sobald die Plätze ihr erstes Bild haben, schließen sich die Hälften wieder. */
  async function join() {
    if (!whole) return;
    const my = ++step;
    nap = false;
    frame();
    await Promise.race([Promise.all(BOTH.map((p) => new Promise((r) => (A[p].up = r)))), sleep(700)]);
    if (my != step) return;
    whole = false;
    turned();
    box.classList.remove("s-whole");
  }
  /** Menü auf: Die Plätze halten an. Deckt es alles zu oder zeigt der Tisch die Runde, ruhen sie ganz. */
  function frame() {
    if (!box) return;
    const m = { k: "calm", hold: !!Menu.page, rest: nap || !!Menu.solid },
      s = m.hold + "," + m.rest;
    if (s == said) return;
    said = s;
    if (m.hold) release();
    for (const p of BOTH) post(p, m);
  }

  // ---------- Platz nehmen ----------
  const ic = (n) => `<span class="ic" aria-hidden="true">${Art.icon(n)}</span>`;
  /** Tafel des Spielers p, solange seine Hälfte lädt: seine Tasten und worum es in dieser Runde geht. */
  function card(p) {
    const k = caps(p),
      S = Game.S,
      moves = S && S.mp == p,
      when = S && S.rd > 1 ? "this round" : "first",
      row = (keys, t) => `<dt>${keys.map(kbd).join("")}</dt><dd>${t}</dd>`;
    el(`.s-p${p} .s-card`).innerHTML =
      `<div class="s-box h-c${p}"><header><span class="s-emb">${Art.emblem(p)}</span><div><h2>${FACTION[p].n}</h2><p>Player ${p}. ${moves ? `You move ${when}, they attack.` : `You attack ${when}, they move.`}</p></div></header>` +
      `<div class="s-keys"><div class="s-cross">${["up", "left", "down", "right"].map((c) => `<kbd class="s-${c}">${k[c]}</kbd>`).join("")}</div><dl>` +
      row([k.ok], "Select, give the order") +
      row([k.back], "Back") +
      row([k.next], "Next unit without orders") +
      row([k.menu], "Everything else") +
      row([k.ready], "Ready. Again: not yet") +
      `</dl></div>` +
      `<p class="s-rule">Both sides plan at the same time. Once both are ready, strikes land first, then whatever is left moves. After that you swap roles.</p>` +
      `<footer><div class="s-load"><i></i></div><p class="s-go">Press ${kbd(k.ok)} when you are ready.</p><p class="s-in">${ic("check")}Ready. Waiting for ${FACTION[3 - p].s}.</p></footer></div>`;
    mark(p);
  }
  function mark(p) {
    const s = el(".s-p" + p).classList;
    s.toggle("s-here", A[p].drawn);
    s.toggle("s-ready", A[p].sat);
  }
  function sit(p) {
    if (A[p].sat) return;
    A[p].sat = true;
    Sfx.play("confirm", { pan: p == 1 ? -0.5 : 0.5 });
    mark(p);
    settle();
  }
  /** Beide sitzen, und beide Hälften sind da: Es geht los. */
  function settle() {
    if (seated || !BOTH.every((p) => A[p].sat && A[p].drawn)) return;
    seated = true;
    turned();
    box.classList.add("s-sat");
    T.release();
  }

  // ---------- Nachrichten der Plätze ----------
  const HEAR = {
    /** Die Seite im Rahmen läuft und kann eine Partie annehmen. */
    hello(p) {
      A[p].here = true;
      said = "";
      post(p, { k: "keys", l: caps(p) });
      for (const k in Save.SET) post(p, { k: "set", key: k, v: Save.get(k) }); // Womöglich hat inzwischen jemand etwas umgestellt
      if (Game.S && Game.mode == "hot") T.deal(p);
    },
    load: (p, { v }) => (el(`.s-p${p} .s-load i`).style.transform = `scaleX(${v})`),
    drawn(p) {
      A[p].drawn = true;
      mark(p);
      settle();
    },
    /** Nach dem Ausruhen steht wieder ein frisches Bild. */
    awake(p) {
      const f = A[p].up;
      A[p].up = null;
      if (f) f();
    },
    /** Klang: links für den linken Platz, rechts für den rechten. */
    snd(p, { n, o = {} }) {
      const pan = (p == 1 ? -0.55 : 0.55) + (o.pan || 0) * 0.45;
      Sfx.play(n, { ...o, pan });
    },
    /** Akzent der Musik. Beide sehen dieselbe Runde fast zugleich, derselbe klingt dann nur einmal. */
    sting(_, { n }) {
      const now = performance.now();
      if (now - (stung[n] || -1e9) > 4000) Score.sting(n);
      stung[n] = now;
    },
    /** Auslastung und Güte des einen für den anderen, siehe Auto in main.js. note: Was sich bewährt hat, merkt sich das Profil. */
    pace: (p, m) => post(3 - p, m),
    note: (p, { name, o }) => ((Save.prof.tune[name] = o), Save.store()),
    /** Eine Hälfte kommt mit der 3D-Karte nicht mit: Dann bekommen beide die flache. weak: Das liegt am Gerät, merken. */
    flat(_, { t, weak }) {
      if (weak) (Save.prof.weak2 = 1), Save.store();
      for (const p of BOTH) post(p, { k: "flat", t });
    },
    fail: () => fail("The two halves won’t open here. Try the game in a window of its own."),
    menu: () => Menu.page || Menu.open("pause"),
    lost(p) {
      ++A[p].lost < 4 ? T.deal(p) : fail("Something broke. Your game is saved up to this round.");
    },
  };
  function heard(e) {
    const p = BOTH.find((p) => A[p].f && e.source === A[p].f.contentWindow),
      m = e.data;
    if (!p || !m || !T) return;
    A[p].sign = true;
    A[p].mute = 0;
    HEAR[m.k] ? HEAR[m.k](p, m) : T.hear(p, m);
  }

  // ---------- Tastatur ----------
  function release() {
    for (const p of BOTH) {
      A[p].held.clear();
      clearTimeout(A[p].t);
    }
  }
  /** Schickt dem Platz p einen Schritt in die Richtung aller gehaltenen Tasten. d: die zuletzt gedrückte; fix: Sie gehört noch zum
      vorigen Schritt, aus zwei geraden wird ein schräger. */
  function go(p, d, fix) {
    const l = [...A[p].held.values()],
      sum = (i) => Math.sign(l.reduce((a, x) => a + x[i], 0));
    post(p, { k: "do", c: "step", x: sum(0), y: sum(1), d, fix });
  }
  /** now: wann die Taste unten war, nicht wann der Rechner dazu kam. Sonst würden aus zwei Tasten zugleich zwei Schritte, wenn es stockt. */
  function press(p, code, c, now) {
    const a = A[p];
    if (DIR[c]) {
      const fix = a.held.size > 0 && now - a.at < SAME;
      a.held.set(code, DIR[c]);
      a.at = now;
      clearTimeout(a.t);
      const on = () => {
        go(p, null);
        a.t = setTimeout(on, HOLD[1]);
      };
      a.t = setTimeout(on, HOLD[0]);
      return go(p, DIR[c], fix);
    }
    post(p, { k: "do", c });
  }
  function key(e) {
    mod = e.ctrlKey || e.metaKey;
    if (!box || Menu.page) return;
    const p = BOTH.find((p) => KEYS[p][e.code]),
      odd = mod || e.altKey;
    // Belegte Tasten gelten auch, wenn jemand aus Versehen auf Strg oder Alt liegt: Sonst wäre dem anderen die Tastatur tot, und der
    // Browser täte etwas ganz anderes. Kürzel mit freien Tasten bleiben ihm
    if (!p && odd) return void (e.key == "Alt" && e.preventDefault());
    if (!p && (e.key.toLowerCase() == "m" || !(/^(.|Tab|Dead)$/.test(e.key) || (e.key == "Escape" && !whole)))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (!p) return void (e.key == "Escape" && HEAR.menu());
    Snd.on();
    if (!layout && !odd && !e.shiftKey && /^(Key.|Comma|Period)$/.test(e.code) && /^[^A-Z]$/u.test(e.key) && cap(e.code) != e.key.toUpperCase()) typed.set(e.code, e.key), names();
    const c = KEYS[p][e.code],
      due = meant(p, c);
    if (!seated) return void (/^(ok|ready)$/.test(c) && sit(p));
    if (!whole) return void (due && press(p, e.code, c, e.timeStamp));
    if (Cinema.active) return void ((Cinema.opening || /^(ok|next|ready)$/.test(c)) && Cinema.skip()); // das Schlussbild beendet jede
    if (Game.phase != "play" || !due) return;
    if (c == "ok" || c == "next") Game.skip(1);
    if (c == "ready") (Game.pause = false), Game.skip(2);
  }
  function lift(e) {
    mod = e.ctrlKey || e.metaKey;
    if (e.key == "Meta") release(); // Solange ⌘ unten ist, meldet ein Mac kein Loslassen anderer Tasten
    const p = BOTH.find((p) => A[p].held.has(e.code));
    if (!p) return;
    A[p].held.delete(e.code);
    if (!A[p].held.size) clearTimeout(A[p].t);
  }

  /** Die Aufschriften der Tasten haben sich geklärt. */
  function names() {
    if (box) for (const p of BOTH) A[p].here && post(p, { k: "keys", l: caps(p) }), Game.S && card(p);
  }

  function init() {
    addEventListener("message", heard);
    addEventListener("keydown", key, true);
    addEventListener("keyup", lift, true);
    addEventListener("blur", () => (release(), (mod = false)));
    // Ein Kontextmenü des Browsers bekäme die Tasten beider, bis es wieder zu ist
    addEventListener("contextmenu", (e) => box && !Menu.page && e.preventDefault());
    // Strg+W lässt sich nicht abfangen, und W heißt „hoch“: Dann soll der Browser lieber nachfragen
    addEventListener("beforeunload", (e) => mod && box && seated && !Menu.page && (e.preventDefault(), (e.returnValue = "1")));
    // Unter den Hälften sähe niemand, was der Tisch zu melden hat
    Game.on("toast", (t, v) => {
      if (box && !whole) for (const p of BOTH) post(p, { k: "toast", t, v });
    });
    Save.on((k, v) => {
      if (box) for (const p of BOTH) post(p, { k: "set", key: k, v });
    });
    Game.on("start", (o) => {
      if (o.mode != "hot" || !box) return;
      for (const p of BOTH) {
        A[p].lost = 0;
        card(p);
        if (A[p].here) T.deal(p);
      }
      if (seated) T.release();
    });
    Game.on("round", () => BOTH.forEach((p) => (A[p].lost = 0)));
    if (navigator.keyboard && navigator.keyboard.getLayoutMap)
      navigator.keyboard.getLayoutMap().then(
        (m) => {
          layout = m;
          names();
        },
        () => {},
      );
  }
  /** Zeile unten rechts, während der Tisch die Runde vorführt. */
  function legend() {
    const two = (c) => BOTH.map((p) => kbd(keyOf(p, c))).join("");
    return `<div class="h-legend slate"><span class="h-key">${two("ok")}<span>Next</span></span><span class="h-key">${two("ready")}<span>Skip the round</span></span><span class="h-key">${kbd("Esc")}<span>Menu</span></span></div>`;
  }
  return {
    init,
    open,
    frame,
    legend,
    KEYS,
    cap,
    caps,
    /** Verdecken die Hälften den Tisch? */
    get covers() {
      return !!box && !whole;
    },
    /** Für Tests: der Tisch und was gerade zu sehen ist. */
    get state() {
      return !box ? "" : !seated ? "join" : whole ? "whole" : "halves";
    },
    get table() {
      return T;
    },
    /** Sieht gerade jeder die Runde in seiner Hälfte? */
    get watching() {
      return !!T && BOTH.some((p) => T.st[p] == "watch");
    },
  };
})();
