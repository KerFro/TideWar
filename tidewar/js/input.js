// Eingaben: Maus, Finger, Tastatur und Gamepad → Kamera (View.cam), Spiel (Game), Oberfläche (UI, Menu).
//
//   Input.init()        Tastatur und Gamepad anmelden (einmal)
//   Input.bind(canvas)  Kartenfläche; erneut aufrufen, wenn die Darstellung wechselt
//   Input.frame(rt)     jedes Bild: Schwung, gehaltene Tasten, Feld unter dem Zeiger, Gamepad
//   Input.poll()        jeder Takt des Bildschirms, auch ohne Bild: Tut gerade jemand etwas am Gamepad?
const Input = (() => {
  const { PI, hypot, abs, max, min, atan2, exp, round } = Math;
  const KEYS = [
    ["Q E A D Z C", "Move the cursor from hex to hex"],
    ["Enter or F", "Select, give an order, confirm"],
    ["Esc", "Deselect, close, menu"],
    ["Space", "Finish planning, continue, skip ahead"],
    ["Tab or N", "Next unit without orders"],
    ["B", "Next free construction yard"],
    ["W", "Withdraw the order of the selected unit"],
    ["S", "Let the selected unit stay put or hold its fire"],
    ["Ctrl Z, Ctrl Y", "Undo, redo"],
    ["T", "Let the staff fill in missing orders"],
    ["1 2 3", "Commander orders"],
    ["G", "Enemy threat range"],
    ["L, O", "Battle log, order list"],
    ["I", "Jump to the chart or the panel, then Tab"],
    ["Arrow keys", "Slide the map"],
    ["+ and −", "Zoom"],
    [", and .", "Turn the map"],
    ["H, V", "Headquarters, whole map"],
    ["X, Shift X", "Skip this event, skip the round"],
    ["P, R", "Pause the playback, change its speed"],
    ["M", "Music on or off"],
  ];
  let cv = null,
    hot = null, // letzte Mausposition über der Karte
    moved = false, // Feld unter dem Zeiger neu bestimmen
    vx = 0, // Schwung nach dem Loslassen, Bildpunkte je Sekunde
    vy = 0,
    hold = 0, // Zeitgeber für langes Drücken
    pinch = null, // Geste der beiden Finger, die am längsten liegen
    wide = null, // Übersicht (V): { was: Kamerastand davor, at: ihrer, hov: Feld unter dem Cursor }
    volume = 0.7;
  const P = new Map(), // gedrückte Zeiger
    down = new Set(); // gehaltene Tasten
  /** Briefbogen einer Fernpartie (net.js): liegt über Karte und Oberfläche, unter dem Pausenmenü. */
  const letter = () => document.getElementById("letter"),
    free = () => !Menu.page && !UI.modal && !letter(),
    /** Schreibt hier jemand? Dann gehören die Tasten dem Feld. */
    writes = (t) => /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type != "range" && t.type != "checkbox",
    scene = () => typeof Cinema != "undefined" && Cinema.active,
    say = (n) => Sfx.play(n),
    at = (e) => {
      const R = cv.getBoundingClientRect();
      return [e.clientX - R.left, e.clientY - R.top];
    },
    touch = (on) => document.documentElement.classList.toggle("touch", on);

  // ---------- Nachhall ----------
  // Wer schnell weiterdrückt, meint noch, was eben da war. Nach einem Wechsel (neue Phase, Rückfrage, andere Menüseite)
  // zählt derselbe Druck deshalb erst nach einer kurzen Pause wieder: Sonst wird aus der letzten Leertaste beim
  // Vorspulen der Commit der nächsten Runde und aus einem Doppelklick die Antwort auf die Rückfrage.
  const LULL = 350, // so dicht folgt ein Druck dem anderen (ms)
    BLINK = 250, // schneller hat niemand bemerkt, dass sich etwas geändert hat
    TALK = 900; // nach dem letzten Satz eines Gesprächs: Auf dem Handy liegt „Commit“ genau dort, wo eben noch „Continue“ war. Und zu
  // zweit an einer Tastatur, wenn ein Menü aufgeht: Der eine hat es geöffnet, der andere drückt noch für das Bild davor
  let last = { k: "", x: 0, y: 0, t: -1e9, at: "" }, // letzter Druck und worauf er wirkte
    here = "", // worauf ein Druck jetzt wirkt,
    since = -1e9, // seit wann,
    alone = false, // und ob es von selbst dazu kam, weil das Abspielen zu Ende war, oder durch den anderen
    dumb = ""; // verschluckte Taste: Auch ihr Loslassen bewirkt nichts
  /** Abspielen und Gespräche zählen als eins: Dort darf jeder so schnell weiterdrücken, wie er mag. */
  function where() {
    if (Menu.page) return "menu" + Menu.step;
    if (letter()) return "letter";
    if (UI.state && UI.state != "say") return UI.state;
    return Game.phase == "plan" && !UI.state ? "plan" + Game.S.rd : "play";
  }
  function mark(t) {
    const w = where();
    if (w == here) return;
    alone = here == "play" ? !Menu.page || Menu.page == "result" || !!Split.state : w == "play" && UI.drift;
    here = w;
    since = t;
  }
  /** Gilt dieser Druck noch dem, was eben da war? k: Taste, "click" oder Gamepadknopf; e: das Ereignis dazu; map: auf der Karte. */
  function echo(k, e = {}, map) {
    const now = performance.now(),
      t = now - e.timeStamp < 3000 ? min(now, e.timeStamp) : now, // wann gedrückt wurde, auch wenn der Rechner erst jetzt dazu kommt
      { clientX: x = 0, clientY: y = 0 } = e;
    mark(now);
    const quick = t - since < (alone && Split.state && k != "click" ? TALK : BLINK),
      late =
        here != last.at &&
        (k == last.k && hypot(x - last.x, y - last.y) < 40
          ? (quick || t - last.t < LULL || (last.at == "play" && here.startsWith("plan") && t - since < TALK)) && !(here == "play" && t - since > LULL)
          : alone && quick && !map); // auf der Karte wählt ein früher Klick nur aus
    last = { k, x, y, t, at: late ? last.at : here };
    return late;
  }
  const stop = (e) => (e.preventDefault(), e.stopImmediatePropagation());
  /** Leertaste und Enter, vor allen anderen Zuhörern: Festgehalten zählen sie nur einmal, außer beim Blättern in Texten. */
  function early(e) {
    if (e.key == "Tab" && letter() && !Menu.page) return stop(e), ring(letter(), e.shiftKey);
    if (writes(e.target) || /^(Shift|Control|Alt|Meta)$/.test(e.key)) return;
    if (e.key != " " && e.key != "Enter") return void (last.k = ""); // wer etwas anderes drückt, hat hingesehen
    if (e.repeat) return void ((e.target.matches && e.target.matches(".scroll")) || stop(e));
    dumb = echo(e.key, e) ? e.key : "";
    if (dumb) stop(e);
  }
  /** Klicks auf Knöpfe; die Karte fragt selbst (lift). Per Tastatur ausgelöste haben detail 0 und sind schon geprüft. */
  function click(e) {
    if (e.isTrusted && e.detail && e.target !== cv && echo("click", e)) stop(e), release();
  }
  /** Nach einem Mausklick auf einen Knopf bekommt die Karte die Tasten zurück; mit der Tastatur bleibt der Fokus. */
  function release() {
    const n = document.activeElement;
    if (free() && n && n.tagName == "BUTTON") n.blur();
  }
  /** Fokus im Kreis durch die Bedienelemente von box. */
  function ring(box, back) {
    const l = knobs(box),
      i = l.indexOf(document.activeElement);
    if (l.length) l[back ? (i > 0 ? i : l.length) - 1 : (i + 1) % l.length].focus();
  }
  const knobs = (box) =>
    [...box.querySelectorAll("button, input, select, textarea, a[href], [tabindex='0']")].filter((n) => !n.disabled && n.offsetParent && !n.closest("[inert]"));

  // ---------- Zeiger ----------
  function press(e) {
    if (e.button > 2) return;
    try {
      cv.setPointerCapture(e.pointerId);
    } catch (x) {} // künstliche Ereignisse haben keinen Zeiger zum Festhalten
    const [x, y] = at(e);
    vx = vy = 0;
    P.set(e.pointerId, { x, y, x0: x, y0: y, b: e.button, t: e.timeStamp, touch: e.pointerType == "touch", drag: false });
    clearTimeout(hold);
    if (P.size == 2) start2();
    else if (P.size == 1 && e.pointerType == "touch")
      hold = setTimeout(() => {
        // Langes Drücken zeigt die Angaben zum Feld, ohne etwas zu befehlen
        const q = [...P.values()][0];
        if (!q || q.drag || !free()) return;
        const h = View.pick(q.x, q.y);
        q.held = 1;
        if (h) Game.hover(h.c, h.r);
        if (navigator.vibrate && !Tween.calm()) navigator.vibrate(12);
      }, 420);
  }
  function start2() {
    const [a, b] = [...P.values()];
    a.drag = b.drag = true;
    pinch = { d: hypot(a.x - b.x, a.y - b.y), a: atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, turn: 0, on: 0 };
  }
  function drag(e) {
    const [x, y] = at(e),
      q = P.get(e.pointerId);
    if (!q) {
      if (e.pointerType != "touch") {
        hot = [x, y];
        moved = true;
      }
      return;
    }
    const dx = x - q.x,
      dy = y - q.y;
    if (!q.drag && hypot(x - q.x0, y - q.y0) < (q.touch ? 11 : 5)) return;
    if (!q.drag) {
      q.drag = true;
      clearTimeout(hold);
      cv.classList.add("drag");
    }
    q.x = x;
    q.y = y;
    if (e.pointerType != "touch") hot = [x, y];
    if (Menu.page || !Game.S) return;
    if (P.size == 1) {
      if (q.held) {
        const h = View.pick(x, y);
        return h && Game.hover(h.c, h.r);
      }
      if (q.b == 2) {
        View.cam.turn(dx * 0.0055);
        View.cam.tilt(dy * 0.0022);
      } else {
        View.cam.pan(dx, dy);
        const dt = max(4, e.timeStamp - (q.mt || q.t)) / 1000,
          k = min(1, dt * 14);
        vx += (dx / dt - vx) * k;
        vy += (dy / dt - vy) * k;
      }
      q.mt = e.timeStamp;
    } else if (pinch) {
      const [a, b] = [...P.values()],
        d = hypot(a.x - b.x, a.y - b.y),
        w = atan2(b.y - a.y, b.x - a.x),
        mx = (a.x + b.x) / 2,
        my = (a.y + b.y) / 2;
      let da = w - pinch.a;
      da -= 2 * PI * round(da / (2 * PI));
      View.cam.pan(mx - pinch.x, my - pinch.y);
      if (d > 12 && pinch.d > 12) View.cam.zoom(d / pinch.d, mx, my);
      // Drehen erst ab einem deutlichen Winkel, sonst wackelt jede Zoomgeste
      pinch.turn += da;
      if (abs(pinch.turn) > 0.2) pinch.on = 1;
      if (pinch.on) View.cam.turn(da);
      Object.assign(pinch, { d, a: w, x: mx, y: my });
    }
  }
  function lift(e) {
    const q = P.get(e.pointerId);
    P.delete(e.pointerId);
    clearTimeout(hold);
    if (P.size < 2) pinch = null;
    if (!P.size) cv.classList.remove("drag");
    if (!q) return;
    if (P.size == 2) start2(); // von drei Fingern bleiben zwei, womöglich andere als eben: Abstand und Winkel neu messen
    if (P.size) return void (vx = vy = 0);
    if (q.held) return Game.hover(-1, -1);
    if (q.drag) {
      if (e.timeStamp - (q.mt || 0) > 70 || q.b == 2 || Tween.calm()) vx = vy = 0;
      return;
    }
    if (e.type == "pointercancel" || (!q.b && echo("click", e, 1))) return;
    tap(q.x, q.y, q.b, q.touch);
  }
  function tap(x, y, b, finger) {
    if (Menu.page || !Game.S) return;
    if (scene()) return Cinema.skip();
    if (UI.modal) return void UI.advance();
    if (b == 2) return back(1);
    if (b == 1) return;
    const h = View.pick(x, y);
    if (!h) return Game.cancel();
    act(h.c, h.r, finger);
  }
  /** Feld betätigen, mit passendem Geräusch. */
  function act(c, r, finger) {
    if (Game.mode == "demo") return;
    const n = Game.l.length,
      s0 = Game.sel;
    Game.click(c, r, { touch: finger });
    if (finger) Game.sel && Game.sel.aim != null ? Game.hover(c, r) : Game.hover(-1, -1);
    if (Game.l.length > n) return; // den Klang des Befehls spielt die Tonregie
    say(Game.sel && Game.sel !== s0 ? "select" : "tick");
  }
  /** Eine Ebene zurück: Menü, Oberfläche, Auswahl, zuletzt das Pausenmenü. */
  function back(soft) {
    if (scene()) return Cinema.skip();
    if (Menu.page) return void Menu.back();
    if (letter()) return void (soft || Menu.open("pause"));
    if (UI.back()) return;
    if (Game.sel) {
      say("tick");
      return void Game.cancel();
    }
    if (!soft && Game.S && Game.mode != "demo") Menu.open("pause");
  }
  function wheel(e) {
    e.preventDefault();
    if (Menu.page || !Game.S) return;
    const d = e.deltaY * [1, 33, 400][e.deltaMode],
      [x, y] = at(e);
    View.cam.zoom(exp(-max(-240, min(240, d)) * (e.ctrlKey ? 0.009 : 0.0014)), x, y);
    moved = true;
  }

  // ---------- Tastatur ----------
  /** Cursor ins Nachbarfeld, das auf dem Bildschirm in Richtung w liegt (0 = rechts, im Uhrzeigersinn). */
  function step(w) {
    const V = Game.V || Game.S;
    if (!V) return;
    let h = Game.hov;
    if (!h) h = Game.sel && Game.sel.c != null ? Game.sel : mid();
    if (Game.hov) {
      const f = ((round((w - (View.cam.yaw || 0)) / (PI / 3)) % 6) + 6) % 6,
        d = Hex.DIR[h.r & 1][f],
        c = h.c + d[0],
        r = h.r + d[1];
      if (c < 0 || r < 0 || c >= V.W || r >= V.H) return;
      h = { c, r };
    }
    point(h.c, h.r);
  }
  /** Setzt den Cursor auf ein Feld und holt es ins Bild. */
  function point(c, r, quiet) {
    hot = null;
    Game.hover(c, r);
    if (!quiet) say("hover");
    if (Seat.on && far()) return; // In der Übersicht ist alles zu sehen
    const p = View.project(c, r),
      a = cv.clientWidth,
      b = cv.clientHeight;
    if (!p || p[0] < a * 0.14 || p[0] > a * 0.86 || p[1] < b * 0.16 || p[1] > b * 0.76) View.cam.to(c, r, { ms: 260 });
  }
  const mid = () => View.pick(cv.clientWidth / 2, cv.clientHeight / 2) || { c: 0, r: 0 };
  /** Wählt u aus und holt es ins Bild. */
  function show(s) {
    if (!s) return false;
    const p = View.project(s.c, s.r);
    if (!p || p[0] < cv.clientWidth * 0.12 || p[0] > cv.clientWidth * 0.88 || p[1] < cv.clientHeight * 0.14 || p[1] > cv.clientHeight * 0.78)
      View.cam.to(s.c, s.r, { ms: 320 });
    say("select");
    return true;
  }
  function yard() {
    if (!Game.planning()) return;
    if (Game.role() != "M") return Game.toast("You can only build in the round in which you move.", "no");
    const l = Plan.sites(Game.S, Game.p, Game.l);
    if (!l.length) return Game.toast("No free construction yard.", "no");
    const s = Game.sel && Game.sel.site,
      i = s ? l.findIndex((t) => t.c == s.c && t.r == s.r) : -1;
    show(Game.pickSite(l[(i + 1) % l.length]));
  }
  const end = () => (UI.end ? UI.end() : Game.end());
  function advance(all) {
    if (Game.phase == "plan") return end();
    if (Game.phase == "play") return Game.skip(all ? 2 : 1);
  }
  function key(e) {
    const t = e.target,
      k = e.key.toLowerCase();
    if (writes(t)) {
      if (k == "escape") t.blur();
      return;
    }
    const take = () => (e.preventDefault(), true);
    if (k == "escape") return take() && back();
    if (k == "m" && !e.ctrlKey && !e.metaKey) return music();
    if (Menu.page || letter()) return; // Menüs und Briefbogen bedient der Browser über den Fokus
    // Aus einer Szene führen nur die Tasten zum Vorspulen, aus Auftakt und Schlussbild jede: Wer schon loslegt, will nicht zusehen
    if (scene()) return void ((/^( |enter|x|f)$/.test(k) || (Cinema.opening && /^(.|arrow\w+|home|end)$/.test(k) && !e.ctrlKey && !e.metaKey && !e.altKey)) && take() && Cinema.skip());
    if (e.ctrlKey || e.metaKey) {
      if (k == "z") take() && (e.shiftKey ? Game.redo() : Game.undo()) && say("undo");
      if (k == "y") take() && Game.redo() && say("undo");
      return;
    }
    if (e.altKey || !Game.S || Game.mode == "demo") return;
    const knob = t !== cv && t.closest && t.closest("button, a, [role=button], [role=option], input");
    if (k == " " || k == "enter") {
      if (UI.modal && UI.advance()) return take();
      if (knob) return; // der Knopf löst sich selbst aus
      take();
      if (UI.modal) return;
      if (k == " ") return advance(e.shiftKey);
    } else if (UI.modal) return;
    const W = { d: 0, c: 1, z: 2, y: 2, a: 3, q: 4, e: 5 }[k];
    if (W != null) return take() && step((W * PI) / 3);
    if (/^(arrow|\+|=|-|_)/.test(k)) {
      take();
      down.add(k);
      return;
    }
    switch (k) {
      case "enter":
      case "f":
        take();
        if (Game.hov) act(Game.hov.c, Game.hov.r);
        return;
      case "tab":
      case "n":
        take();
        if (!show(Game.next(e.shiftKey)) && Game.planning()) Game.toast("Every unit has its orders.");
        return;
      case "b":
        return yard();
      case "w":
      case "delete":
      case "backspace":
        if (Game.sel && Game.sel.u && Game.drop(Game.sel.u)) say("undo");
        return;
      case "s":
        return UI.toggle("hold");
      case "u":
        return void (Game.undo() && say("undo"));
      case "t":
        return UI.toggle("staff");
      case "1":
      case "2":
      case "3":
        return void Game.power(+k - 1);
      case "g":
        return UI.toggle("danger");
      case "l":
        return UI.toggle("log");
      case "o":
        return UI.toggle("orders");
      case ",":
      case "<":
        return View.cam.turn(-PI / 12);
      case ".":
      case ">":
        return View.cam.turn(PI / 12);
      case "pageup":
        return View.cam.tilt(0.08);
      case "pagedown":
        return View.cam.tilt(-0.08);
      case "h":
      case "home":
        take();
        vx = vy = 0;
        return void View.cam.home(Game.p || 1);
      case "v":
        return overview();
      case "x":
        return Game.skip(e.shiftKey ? 2 : 1);
      case "p":
        if (Game.phase == "play") Game.pause = !Game.pause;
        return;
      case "r":
        if (Game.phase == "play") UI.toggle("rate");
        return;
      case "?":
      case "f1":
        take();
        return void Menu.open("manual");
    }
  }
  /** Zeigt die Karte gerade die Übersicht, unverschoben? */
  const far = () => !!wide && JSON.stringify(View.cam.state()) == wide.at;
  /** Fährt zur Übersicht. w: wohin es von dort zurückgeht, { was, hov }. */
  function widen(w, ms) {
    View.cam.all(ms);
    wide = { ...w, at: JSON.stringify(View.cam.state()) };
  }
  /** Wie nah eine Kamera ist: in 2D ihr Maßstab, in 3D ihr Abstand. */
  const size = (s) => s.k ?? s.d;
  /** Ganze Karte, und zurück. Hat jemand die Übersicht selbst verschoben, zeigt sie erst wieder alles. */
  function overview() {
    const was = View.cam.state(),
      { c, r } = Game.hov || {},
      hov = `${c},${r}`;
    vx = vy = 0; // Der Schwung vom Schieben gehörte noch zum alten Blick
    if (far()) {
      // Am geteilten Bildschirm führt der Cursor: Wer ihn in der Übersicht versetzt hat, kommt dort wieder herunter
      const [x, z] = Seat.on && c != null && hov != wide.hov ? Hex.pos(c, r) : [wide.was.x, wide.was.z];
      View.cam.restore({ ...wide.was, x, z }, 600);
      wide = null;
      // Nur geschoben und nicht näher geholt: Zurück geht es weiter dorthin, wo man vor der Übersicht war
    } else widen(wide && size(was) == size(JSON.parse(wide.at)) ? wide : { was, hov }, 600);
  }
  /** Das Bild bekommt eine andere Größe, und f stellt es um. Wer gerade die ganze Karte sieht, sieht sie danach wieder ganz. */
  function sized(f) {
    const w = far() && wide;
    f();
    if (w) widen(w, 0);
  }
  function music() {
    const v = Save.get("music");
    if (v) volume = v;
    Save.set("music", v ? 0 : volume || 0.8);
    if (Game.S) Game.toast(v ? "Music off." : "Music on.");
  }

  // ---------- Gamepad ----------
  const pad = { b: [], q: [], t: 0, d: null }; // b: Knöpfe beim letzten Bild, q: seither gedrückt
  // Zu zweit vor einem Bildschirm gilt nur die Tastatur: Ein Gamepad führte sonst beide Cursor zugleich
  const plugged = () => !Seat.on && (Menu.page || !Split.state) && navigator.getGamepads && [...navigator.getGamepads()].find((x) => x && x.connected && x.mapping == "standard");
  /** Ein Gamepad meldet sich nicht von selbst wie Maus und Tasten. Gezeichnet wird aber nicht bei jedem Takt, in Ruhe nur gut
      30-mal je Sekunde: Ein kurzer Druck dazwischen ginge verloren. */
  function poll() {
    const g = plugged();
    if (!g) return false;
    g.buttons.forEach((b, i) => {
      if (!b.pressed) pad.b[i] = false;
      else if (!pad.b[i]) pad.q[i] = true;
    });
    return g.buttons.some((b) => b.pressed) || g.axes.some((v) => abs(v) > 0.18);
  }
  function gamepad(rt) {
    const g = plugged();
    if (!g) return;
    const hit = (i) => {
        const on = g.buttons[i] && g.buttons[i].pressed,
          was = pad.b[i],
          q = pad.q[i];
        pad.b[i] = on;
        pad.q[i] = false;
        return (on || q) && !was;
      },
      ax = (i) => (abs(g.axes[i] || 0) > 0.18 ? g.axes[i] : 0),
      on = (i) => g.buttons[i] && g.buttons[i].value;
    const [a0, b, x, y0, lb, rb, , , sel, start, ls, rs] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(hit),
      a = a0 && !echo("pad A"),
      y = y0 && !echo("pad Y"),
      dx = ax(0) + (on(15) || 0) - (on(14) || 0),
      dy = ax(1) + (on(13) || 0) - (on(12) || 0);
    if (a0 || b || x || y0 || ls || start) Snd.on();
    if (a0 || b || x || y0 || ls || dx || dy || ax(2) || ax(3)) UI.stay();
    if (start) return Menu.page ? Menu.back() : back();
    // Menüs, Dialoge und, solange der Fokus dort ist (Bauliste, rechter Stick gedrückt), die Oberfläche: Er wandert durch die Knöpfe
    const hud = document.getElementById("hud"),
      inner = !Menu.page && !UI.modal && hud.contains(document.activeElement),
      root = Menu.page ? document.getElementById("menu") : letter() || (UI.modal || inner ? hud : null);
    if (b) return inner && document.activeElement.blur(), back(1);
    pad.t -= rt;
    const go = hypot(dx, dy) > 0.5 && pad.t <= 0;
    if (hypot(dx, dy) < 0.3) pad.t = 0;
    if (go) pad.t = pad.d ? 0.13 : 0.32;
    pad.d = go || (pad.d && hypot(dx, dy) > 0.3);
    if (root) {
      if (a && UI.modal && !Menu.page && UI.advance()) return;
      const f = knobs(root);
      if (!f.length) return;
      const n = f.indexOf(document.activeElement);
      if (go) f[(n + (dx + dy > 0 ? 1 : f.length - 1) + (n < 0 && dx + dy < 0 ? 1 : 0)) % f.length].focus();
      if (a && n >= 0) f[n].click();
      return;
    }
    if (!Game.S || Game.mode == "demo") return;
    if (go) step(atan2(dy, dx));
    if (a) scene() ? Cinema.skip() : Game.phase == "plan" ? Game.hov && act(Game.hov.c, Game.hov.r) : advance();
    if (rs || (a && Game.planning() && Game.sel && Game.sel.site)) requestAnimationFrame(() => UI.enter());
    if (x) show(Game.next());
    if (y) advance();
    if (lb) View.cam.turn(-PI / 12);
    if (rb) View.cam.turn(PI / 12);
    if (sel) UI.toggle("danger");
    if (ls) UI.toggle("hold");
    const px = ax(2),
      py = ax(3);
    if (px || py) View.cam.pan(-px * 900 * rt, -py * 900 * rt);
    const z = (on(7) || 0) - (on(6) || 0);
    if (z) View.cam.zoom(exp(z * rt * 1.8));
  }

  // ---------- Je Bild ----------
  function frame(rt) {
    if (!cv) return;
    mark(performance.now());
    gamepad(rt);
    if (Menu.page || !Game.S) {
      down.clear();
      vx = vy = 0;
      return;
    }
    if (!P.size && (abs(vx) > 8 || abs(vy) > 8)) {
      View.cam.pan(vx * rt, vy * rt);
      const k = exp(-rt * 5.2);
      vx *= k;
      vy *= k;
      moved = true;
    } else if (!P.size) vx = vy = 0;
    const has = (a, b) => (down.has(a) ? 1 : 0) - (down.has(b) ? 1 : 0);
    let x = has("arrowleft", "arrowright"),
      y = has("arrowup", "arrowdown");
    if (Save.get("edge") && hot && !P.size && free() && document.hasFocus()) {
      const w = cv.clientWidth,
        h = cv.clientHeight;
      x += (hot[0] < 6 ? 1 : 0) - (hot[0] > w - 7 ? 1 : 0);
      y += (hot[1] < 6 ? 1 : 0) - (hot[1] > h - 7 ? 1 : 0);
    }
    if (x || y) {
      View.cam.pan(x * 1000 * rt, y * 1000 * rt);
      moved = true;
    }
    const z = (down.has("+") || down.has("=") ? 1 : 0) - (down.has("-") || down.has("_") ? 1 : 0);
    if (z) View.cam.zoom(exp(z * rt * 1.6));
    if (hot && moved && !P.size) {
      moved = false;
      const h = free() ? View.pick(hot[0], hot[1]) : null;
      h ? Game.hover(h.c, h.r) : Game.hover(-1, -1);
    }
  }

  const bound = new WeakSet();
  function bind(c) {
    cv = c;
    P.clear();
    clearTimeout(hold);
    pinch = hot = null;
    vx = vy = 0;
    if (bound.has(c)) return;
    bound.add(c);
    cv.style.touchAction = "none";
    cv.addEventListener("pointerdown", press);
    cv.addEventListener("pointermove", drag);
    cv.addEventListener("pointerup", lift);
    cv.addEventListener("pointercancel", lift);
    cv.addEventListener("pointerleave", (e) => {
      if (P.size || e.pointerType == "touch") return;
      hot = null;
      Game.S && Game.hover(-1, -1);
    });
    cv.addEventListener("wheel", wheel, { passive: false });
    cv.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  function init() {
    addEventListener("keydown", early, true);
    addEventListener("click", click, true);
    addEventListener("keydown", key);
    addEventListener("keyup", (e) => {
      if (e.key == dumb) (dumb = ""), e.preventDefault(); // Firefox löst Knöpfe erst hier aus
      const k = e.key.toLowerCase();
      down.delete(k);
      // Umschalttaste kann das Zeichen zwischen Drücken und Loslassen ändern
      if (k == "+" || k == "=" || k == "*") down.delete("+"), down.delete("=");
      if (k == "-" || k == "_") down.delete("-"), down.delete("_");
    });
    addEventListener("blur", () => (down.clear(), P.clear(), cv && cv.classList.remove("drag")));
    // Browser geben den Ton erst nach einer Eingabe frei, beim Finger erst nach dem Loslassen; wo auf der Seite, ist egal
    for (const t of ["pointerdown", "pointerup", "keydown"]) document.addEventListener(t, () => Snd.on(), true);
    // Finger oder Maus? Am Anfang nach dem Gerät, danach entscheidet der letzte Druck, gleich wo auf der Seite
    touch(matchMedia("(hover: none) and (pointer: coarse)").matches);
    addEventListener("pointerdown", (e) => touch(e.pointerType == "touch"), true);
    addEventListener("pointermove", (e) => e.pointerType == "mouse" && touch(false), { capture: true, passive: true });
    document.addEventListener("click", (e) => e.detail && release());
    Game.on("start quit", () => (wide = null));
    Game.on("phase", () => (moved = true));
  }
  return {
    KEYS,
    init,
    bind,
    frame,
    poll,
    back,
    act,
    step,
    point,
    overview,
    sized,
    widen,
    get far() {
      return far();
    },
    /** Zum Merken, solange die Übersicht zu sehen ist: Damit stellt widen() sie wieder her. */
    get wide() {
      return far() ? wide : null;
    },
  };
})();
