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
//
// Jeder hat vier Richtungen und eine Aktionstaste, mehr nicht. Angetippt tut sie das Naheliegende; mit einer Richtung dazu gibt sie
// einen von vier Befehlen; gehalten zeigt sie, welche das gerade sind (seat.js, ways).
const Split = (() => {
  const BOTH = [1, 2],
    SLIDE = 440, // ms, in denen die Hälften auseinander- oder zusammenfahren (split.css)
    HOLD = [260, 95], // ms, bis eine gehaltene Richtungstaste weiterläuft, und dann je Schritt
    SAME = 70, // ms, in denen zwei Richtungstasten als eine schräge gelten
    WAIT = 280, // ms, ab denen die Aktionstaste nicht mehr angetippt, sondern gehalten ist
    LATE = 45, // ms, um die ihr eine Richtung vorauseilen darf und trotzdem zu ihr gehört
    SLIP = 350, // ms nach einem Befehl, in denen eine andere Richtung wieder steuert, auch wenn die Aktionstaste noch nicht ganz oben ist
    CALM = 450, // ms nach einem Wechsel, in denen sie noch nicht zählt, siehe meant()
    SURE = 650, // … und in denen sie noch nichts abschließt
    REST = 450, // ms Pause, an denen zu merken ist, dass niemand mehr hämmert
    MUTE = [20, 45]; // s, bis ein Rahmen als gesperrt gilt, aus dem gar nichts kommt, und als hängen geblieben, wenn nichts mehr kommt

  // ---------- Tasten ----------
  // Es zählt die Lage der Taste, nicht ihre Aufschrift: Auf einer französischen Tastatur bilden Z Q S D das Kreuz.
  // Aktionstasten sind die beiden größten, die nichts anderes bedeuten: Fünfmal Umschalten fragt Windows nach der
  // Einrastfunktion, und Strg mit W schließt den Browser
  const KEYS = [
    null,
    { KeyW: "up", KeyA: "left", KeyS: "down", KeyD: "right", Space: "go" },
    {
      ArrowUp: "up", ArrowLeft: "left", ArrowDown: "down", ArrowRight: "right", Enter: "go",
      // Der Ziffernblock geht auch und kennt die Schrägen
      Numpad8: "up", Numpad4: "left", Numpad2: "down", Numpad6: "right", Numpad7: "nw", Numpad9: "ne", Numpad1: "sw", Numpad3: "se",
      Numpad0: "go", Numpad5: "go", NumpadEnter: "go",
    },
  ]; // prettier-ignore
  const DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], nw: [-1, -1], ne: [1, -1], sw: [-1, 1], se: [1, 1] },
    SIGNS = { ArrowUp: "↑", ArrowLeft: "←", ArrowDown: "↓", ArrowRight: "→" },
    lang = typeof navigator == "undefined" ? "" : navigator.language || "",
    // Browser, die ihre Tastatur nicht verraten: Die Sprache lässt meist darauf schließen
    land = /^fr(-(FR|BE|LU))?$|^nl-BE/i.test(lang) ? { KeyA: "Q", KeyW: "Z" } : {},
    typed = new Map(); // … und genau sagt es jede Taste, sobald sie einmal gedrückt war
  let layout = null; // was der Browser über die Tastatur sagt
  /** Aufschrift der Taste auf diesem Gerät. */
  function cap(code) {
    const k = code.startsWith("Key") && ((layout && layout.get(code)) || typed.get(code));
    return k ? k.toUpperCase() : land[code] || SIGNS[code] || code.replace("Key", "");
  }
  /** Eine Taste mit der Aufschrift t, so wie sie überall in der Oberfläche steht. Pfeile sind gezeichnet (.k-to in style.css): Als
      Schriftzeichen sehen sie auf jedem Rechner anders aus und sind klein kaum zu erkennen. */
  const kbd = (t, cls = "") =>
    `<kbd${cls && ` class="${cls}"`}>${String(t)
      .replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
      .replace(/[↑←↓→]/g, (c) => `<i class="k-to" data-to="${{ "↑": "up", "←": "left", "↓": "down", "→": "right" }[c]}">${c}</i>`)}</kbd>`;
  /** Aufschriften der fünf Tasten des Spielers p. */
  const caps = (p) => Object.fromEntries("up left down right go".split(" ").map((c) => [c, cap(Object.keys(KEYS[p]).find((k) => KEYS[p][k] == c))]));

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
    grip: null, // Die Aktionstaste ist unten, siehe grab()
    last: -1e9, // wann sie zuletzt gedrückt wurde, siehe meant()
    calm: false, // … und ob sie beim letzten Wechsel gerade gehämmert wurde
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
    for (const p of BOTH) {
      const a = A[p];
      a.calm = since - a.last < 1000;
      if (a.grip) clearTimeout(a.grip.t), (a.grip.due = false); // Wer sie noch hält, meinte das Bild davor
    }
  }
  /** Meint dieser Druck auf die Aktionstaste, was jetzt zu sehen ist? Kommt er gleich nach einem Wechsel, galt er noch dem Bild davor.
      Und wer eben noch vorgespult hat und weiterhämmert, will in der neuen Runde nichts befehlen: Dann muss sie erst kurz ruhen. */
  function meant(p, now) {
    const a = A[p],
      gap = now - a.last;
    a.last = now;
    if (now - since < CALM || (a.calm && gap < REST)) return false;
    a.calm = false;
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
  /** Tafel des Spielers p, solange seine Hälfte lädt: seine fünf Tasten und worum es in dieser Runde geht. */
  function card(p) {
    const k = caps(p),
      S = Game.S,
      moves = S && S.mp == p,
      when = S && S.rd > 1 ? "this round" : "first",
      way = (c, i, t, s) => `<div class="s-w-${c}">${kbd(k[c])}${ic(i)}<span><b>${t}</b><small>${s}</small></span></div>`;
    el(`.s-p${p} .s-card`).innerHTML =
      `<div class="s-box h-c${p}"><header><span class="s-emb">${Art.emblem(p)}</span><div><h2>${FACTION[p].n}</h2><p>Player ${p}. ${moves ? `You move ${when}, they attack.` : `You attack ${when}, they move.`}</p></div></header>` +
      `<div class="s-keys"><div class="s-cross">${["up", "left", "down", "right"].map((c) => kbd(k[c], "s-" + c)).join("")}</div><p>Move the cursor</p>` +
      `<div class="s-act">${kbd(k.go)}</div><p>Select, confirm</p></div>` +
      `<p class="s-hold">Hold ${kbd(k.go)} and press a direction for the rest:</p>` +
      `<div class="s-ways">` +
      way("up", moves ? "move" : "attack", moves ? "Move" : "Attack", "or the next unit") +
      way("left", "build", "Build, repair", "and all commands") +
      `<i></i>` +
      way("right", "end", "Ready", "or back a step") +
      way("down", "map", "Whole map", "and back in") +
      `</div>` +
      `<p class="s-rule">Both sides plan at the same time. Once both are ready, strikes land first, then whatever is left moves. After that you swap roles.</p>` +
      `<footer><div class="s-load"><i></i></div><p class="s-go">Press ${kbd(k.go)} when you are ready.</p><p class="s-in">${ic("check")}Ready. Waiting for ${FACTION[3 - p].s}.</p></footer></div>`;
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
  // now ist überall, wann die Taste unten oder oben war, nicht wann der Rechner dazu kam. Sonst würden aus zwei Tasten zugleich zwei
  // Schritte und aus einem Antippen ein Halten, wenn es stockt, und wer hämmert, schlösse die Runde ab.
  /** Wann war das? Stempelt ein Browser nach einer anderen Uhr, zählt, wann er es gemeldet hat. */
  function stamp(e) {
    const now = performance.now();
    return Math.abs(now - e.timeStamp) < 6e4 ? e.timeStamp : now;
  }
  /** Hält den Cursor des Spielers p an. */
  function halt(p) {
    A[p].held.clear();
    clearTimeout(A[p].t);
  }
  function release() {
    for (const p of BOTH) {
      halt(p);
      if (A[p].grip) clearTimeout(A[p].grip.t);
      A[p].grip = null;
    }
  }
  /** Läuft gerade eine Runde ab, für beide am Tisch oder für p auf seinem Platz? */
  const plays = (p) => whole || T.st[p] == "watch";
  /** Sagt dem Platz p, was seine Tasten bedeuten und wie lange der Druck her ist (age). Solange der Tisch die Runde vorführt, gelten
      sie ihm. */
  function tell(p, c, more, now) {
    if (!whole) return post(p, { k: "do", c, ...more, age: now == null ? 0 : performance.now() - now });
    if (Cinema.active) return void ((Cinema.opening || /^(go|right)$/.test(c)) && Cinema.skip()); // das Schlussbild beendet jede
    if (Game.phase != "play") return;
    if (c == "go") Game.skip(1);
    if (c == "right") (Game.pause = false), Game.skip(2);
  }
  /** Schickt dem Platz p einen Schritt in die Richtung aller gehaltenen Tasten. d: die zuletzt gedrückte; fix: Sie gehört noch zum
      vorigen Schritt, aus zwei geraden wird ein schräger. on: Die Aktionstaste ist noch unten. */
  function walk(p, d, fix, now) {
    const l = [...A[p].held.values()],
      sum = (i) => Math.sign(l.reduce((a, x) => a + x[i], 0));
    tell(p, "step", { x: sum(0), y: sum(1), d, fix, on: !!A[p].grip }, now);
  }
  /** Eine Richtung: Mit der Aktionstaste ist sie ein Befehl, sonst ein Schritt. */
  function press(p, code, c, now) {
    const a = A[p],
      g = a.grip;
    // Wer schnell spielt, steuert nach einem Befehl schon weiter, ehe die Aktionstaste ganz oben ist. Dabei bleibt es, bis sie es war.
    // Dieselbe Richtung noch einmal meint denselben Befehl noch einmal: So geht es reihum durch die Einheiten
    if (g && g.at && c != g.c && now - g.at < SLIP) g.loose = true;
    if (g && !g.loose) return void (g.due && order(p, c, now));
    const fix = a.held.size > 0 && now - a.at < SAME;
    a.held.set(code, DIR[c]);
    a.at = now;
    clearTimeout(a.t);
    const on = () => {
      walk(p, null);
      a.t = setTimeout(on, HOLD[1]);
    };
    a.t = setTimeout(on, HOLD[0]);
    walk(p, DIR[c], fix, now);
  }
  /** Aktionstaste und Richtung c: einer der vier Befehle. fix: Die Richtung kam zuerst und hat den Cursor schon bewegt. */
  function order(p, c, now, fix) {
    const g = A[p].grip;
    clearTimeout(g.t);
    g.at = now;
    g.c = c;
    halt(p);
    if (DIR[c][0] && DIR[c][1]) return; // Schräg liegt keiner. Wer danebengreift, hat sie aber auch nicht angetippt
    // Rechts schließt ab. Gleich nach einem Wechsel will das noch niemand
    if (c != "right" || now - since > SURE) tell(p, c, { fix }, now);
  }
  /** Aktionstaste unten. Was sie bewirkt, entscheidet sich danach: Kommt eine Richtung dazu, ist es deren Befehl; lässt der Spieler
      sie gleich wieder los, hat er sie angetippt; hält er sie, geht das Rad auf und bleibt offen, bis er gewählt hat. Während eine
      Runde abläuft, zählt schon der Druck. */
  function grab(p, code, now) {
    const a = A[p];
    if (a.grip) return;
    const due = meant(p, now) || (whole && Cinema.active),
      // c at: der letzte Befehl damit und wann er kam · loose: Richtungen steuern schon wieder · sent: was ohne Richtung schon galt
      g = (a.grip = { code, due, t0: now, t: 0, c: "", at: 0, loose: false, sent: "" }),
      [c] = [...a.held.keys()].map((k) => KEYS[p][k]),
      early = a.held.size == 1 && now - a.at < LATE; // Wer beides zugleich drückt, trifft die Richtung manchmal einen Wimpernschlag früher
    halt(p);
    if (!due) return;
    if (plays(p)) tell(p, (g.sent = "go"));
    else if (early) order(p, c, now, true);
    else g.t = setTimeout(() => tell(p, (g.sent = "wheel")), WAIT);
  }
  /** Aktionstaste oben. */
  function free(p, now) {
    const a = A[p],
      g = a.grip,
      tap = now - g.t0 < WAIT;
    a.grip = null;
    clearTimeout(g.t);
    if (!g.due || g.at || g.sent == "go") return;
    if (tap) tell(p, "go", { over: !!g.sent }); // Hat der Rechner gestockt, ging das Rad zu Unrecht auf
    else if (!g.sent) tell(p, "wheel");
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
    if (!layout && !odd && !e.shiftKey && /^Key.$/.test(e.code) && /^[^A-Z]$/u.test(e.key) && cap(e.code) != e.key.toUpperCase()) typed.set(e.code, e.key), names();
    const c = KEYS[p][e.code];
    if (!seated) return void (c == "go" && sit(p));
    c == "go" ? grab(p, e.code, stamp(e)) : press(p, e.code, c, stamp(e));
  }
  function lift(e) {
    mod = e.ctrlKey || e.metaKey;
    if (e.key == "Meta") release(); // Solange ⌘ unten ist, meldet ein Mac kein Loslassen anderer Tasten
    for (const p of BOTH) {
      const a = A[p];
      if (a.grip && a.grip.code == e.code) free(p, stamp(e));
      if (a.held.delete(e.code) && !a.held.size) clearTimeout(a.t);
    }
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
    const each = (f) => BOTH.map((p) => kbd(f(caps(p)))).join("");
    return `<div class="h-legend slate"><span class="h-key">${each((k) => k.go)}<span>Next</span></span><span class="h-key">${each((k) => `${k.go} + ${k.right}`)}<span>Skip the round</span></span><span class="h-key">${kbd("Esc")}<span>Menu</span></span></div>`;
  }
  return {
    init,
    open,
    frame,
    legend,
    KEYS,
    cap,
    caps,
    kbd,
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
