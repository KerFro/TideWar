// Menüs: Titel, Kampagnenkarte, Einsatzbefehl, Gefechtsaufbau, Zweispieler, Online, Handbuch, Einstellungen, Pause,
// Auswertung, Abspann. Alles entsteht in #menu, die Gestaltung steht in menu.css.
//
//   Menu.init()             einmal nach dem Laden
//   Menu.open(seite, arg)   title campaign mission skirmish hotseat online manual settings pause result credits
//   Menu.close()            Karte frei · Menu.back() → bool: Escape · Menu.page: "" = geschlossen
//   Menu.step               zählt bei jedem Wechsel des Blatts weiter (Eingaben: gilt ein Doppelklick noch demselben?)
//   Menu.frame(dt)          jedes Bild: Rahmen und Pegel des Titels, Bilder der Einheiten nach und nach
//   Menu.solid              true: die Seite verdeckt die Karte ganz, die Darstellung darf ruhen
//
// Eine Seite ist { html(arg), ready(arg), on: { aktion(knopf) }, … } in PAGES. Bedienelemente tragen data-do="aktion";
// ein einziger Zuhörer verteilt die Klicks. Darstellung, Porträts, Klang und Netz dürfen fehlen (lib liefert dann null).
const Menu = (() => {
  // ---------- Werkzeug ----------
  const lib = {
    get art() {
      return typeof Art == "undefined" ? null : Art;
    },
    get sfx() {
      return typeof Sfx == "undefined" ? null : Sfx;
    },
    get view() {
      return typeof View == "undefined" ? null : View;
    },
    get app() {
      return typeof App == "undefined" ? null : App;
    },
    get net() {
      return typeof Net == "undefined" ? null : Net;
    },
    get game() {
      return typeof Game == "undefined" ? null : Game;
    },
    /** Tasten der beiden Spieler vor einem Bildschirm */
    get split() {
      return typeof Split == "undefined" ? null : Split;
    },
    get list() {
      return typeof Campaign == "undefined" ? [] : Campaign.list;
    },
    /** Der Vorspann, falls die Darstellung ihn zeigen kann */
    get film() {
      return typeof Film == "undefined" || !Film.able() ? null : Film;
    },
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`),
    num = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ","),
    pl = (n, w, ws = w + "s") => `${num(n)} ${n == 1 ? w : ws}`,
    cap = (s) => s[0].toUpperCase() + s.slice(1),
    unit = (x) => Math.max(0, Math.min(1, x)),
    mix = (a, b, t) => a + (b - a) * t,
    WORD = "no one two three four five six seven eight nine ten eleven twelve".split(" "),
    word = (n) => WORD[n] || num(n);
  const ic = (n) => (lib.art && lib.art.icon ? `<span class="ic" aria-hidden="true">${lib.art.icon(n)}</span>` : ""),
    say = (n, o) => lib.sfx && lib.sfx.play && lib.sfx.play(n, o);
  const MOODS = { smile: "grin", shock: "worried" }; // Stimmungen der Dialoge, die kein eigenes Bild haben
  const face = (who, mood = "calm") => {
    const a = lib.art;
    if (!a || !a.face) return "";
    return a.face(who, a.MOODS && a.MOODS.includes(mood) ? mood : MOODS[mood] || mood);
  };
  const who = (k) => CO[k] || (typeof CAST != "undefined" && CAST[k]) || { n: cap(k), rank: "", f: 0 };
  const calm = () =>
    document.documentElement.classList.contains("calm") || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const touch = () => document.documentElement.classList.contains("touch") || matchMedia("(hover: none)").matches;

  /** Rollt eine Reihe von Reitern, bis b ganz zu sehen ist; auf schmalen Schirmen liegt sie quer, dann kommt b in die Mitte. */
  const bring = (b, block, smooth) =>
    b && b.scrollIntoView({ block, inline: "center", behavior: smooth && !calm() ? "smooth" : "auto" });

  /** Zurück-Knopf oben auf der Seite; t nennt das Ziel. */
  const upTo = (t, cls = "") => `<button class="bt ${cls}" data-do="back" data-k="back" data-s="">${ic("back") || "‹ "}${t}</button>`;

  let root = null, // #menu
    cur = null, // { name, page, arg, el } offene Seite
    trail = [], // Seiten, zu denen man zurückkehrt: [name, arg]
    over = null, // offener Dialog über der Seite: { el, on, ok, from }
    from = null, // Element, das vor dem Öffnen den Fokus hatte
    marker = null, // Ereignis, das schon ein Zurück ausgelöst hat
    turns = 0, // Wechsel des Blatts: Seite, Dialog, Schritt
    homing = false; // App.title ruft gerade zurück
  const PAGES = {};
  const $ = (q, r = cur && cur.el) => r && r.querySelector(q),
    $$ = (q, r = cur && cur.el) => (r ? [...r.querySelectorAll(q)] : []);
  /** Ersetzt den Inhalt eines Teils und lässt den Fokus auf demselben Bedienelement (data-k). */
  function fill(q, html) {
    const e = typeof q == "string" ? $(q) : q,
      a = document.activeElement,
      k = e && e.contains(a) && a.dataset.k;
    if (!e) return;
    e.innerHTML = html;
    if (k) $(`[data-k="${k}"]`, e)?.focus({ preventScroll: true });
    return e;
  }

  // ---------- Seiten ----------
  const SUB = ["manual", "settings", "credits"], // Nachschlagen: kehrt dorthin zurück, woher man kam
    BEHIND = ["c", "c2", "hud", "letter"]; // liegt hinter einer Seite und ist dann taub
  /** Öffnet eine Seite. way: 1 vorwärts, -1 zurück (bestimmt nur, wie das Blatt fällt). */
  function open(name, arg, way = 1) {
    const page = PAGES[name];
    if (!root || !page) return;
    if (name == "title" && !homing && lib.app && lib.app.title && lib.game && lib.game.mode != "demo") {
      // Hinter dem Titel spielt die KI gegen sich selbst; das richtet App ein und ruft hierher zurück
      homing = true;
      try {
        return void lib.app.title();
      } finally {
        homing = false;
      }
    }
    if (way > 0) {
      if (SUB.includes(name)) cur && !SUB.includes(cur.name) && trail.push([cur.name, cur.arg]);
      else trail = [];
    }
    if (!cur) from = document.activeElement;
    drop();
    turns++;
    const old = cur,
      el = document.createElement("section");
    el.className = `m-page m-${name}`;
    el.setAttribute("aria-label", page.label);
    if (page.modal) el.setAttribute("role", "dialog"), el.setAttribute("aria-modal", "true");
    el.innerHTML = page.html(arg);
    cur = { name, page, arg, el, solo: way > 0 && !old && SUB.includes(name) };
    root.append(el);
    if (old) leave(old, way);
    // Karte und Anzeigen dahinter sind weder mit Tab noch für Vorleseprogramme erreichbar
    for (const id of BEHIND) document.getElementById(id)?.toggleAttribute("inert", true);
    el.classList.add(way > 0 ? "m-in" : "m-in-back");
    page.ready && page.ready(arg);
    hang();
    aim();
    say(way > 0 ? (old ? "page" : "open") : "page");
  }
  function leave(o, way) {
    o.page.gone && o.page.gone();
    o.el.inert = true;
    o.el.classList.remove("m-in", "m-in-back");
    o.el.classList.add(way > 0 ? "m-out" : "m-out-back");
    setTimeout(() => o.el.remove(), calm() ? 0 : 260);
  }
  /** Fokus auf das Wichtigste der Seite: [data-first], sonst das erste Bedienelement. */
  function aim() {
    const e = $("[data-first]") || reach()[0];
    e && e.focus({ preventScroll: true });
  }
  function close() {
    if (!cur) return;
    snap();
    drop();
    turns++;
    leave(cur, -1);
    cur = null;
    trail = [];
    for (const id of BEHIND) document.getElementById(id)?.toggleAttribute("inert", false);
    const f = from && from.isConnected && from != document.body ? from : document.querySelector("#c2:not([hidden]), #c");
    f && f.focus({ preventScroll: true });
    say("close");
  }
  /** Eine Ebene zurück. Liefert false, wenn es nichts zu schließen gibt (Titelbild). */
  function back() {
    // Eingabe und Menü melden dieselbe Taste womöglich beide
    const e = window.event;
    if (e && e === marker) return true;
    marker = e || null;
    if (!cur) return false;
    if (over) return drop(), say("close"), true;
    if (cur.page.back && cur.page.back()) return true;
    if (cur.solo) return close(), true; // Handbuch direkt aus dem Spiel
    if (trail.length) return open(...trail.pop(), -1), true;
    if (cur.page.up) return open(cur.page.up, cur.page.upArg && cur.page.upArg(), -1), true;
    if (cur.name == "title") return false;
    return close(), true;
  }

  // ---------- Dialog über der Seite ----------
  /** Legt ein Blatt über die Seite. on: Aktionen wie bei Seiten; Versprechen erfüllt sich beim Schließen. */
  function sheet(html, o = {}) {
    drop();
    turns++;
    const el = document.createElement("div");
    el.className = "m-over " + (o.cls || "");
    el.innerHTML = `<div class="m-dialog sheet scroll" role="dialog" aria-modal="true" aria-label="${esc(o.label)}">${html}</div>`;
    const was = document.activeElement;
    [...cur.el.children].forEach((x) => (x.inert = true));
    cur.el.append(el);
    return new Promise((ok) => {
      over = { el, on: o.on || {}, ok, was };
      (el.querySelector("[data-first]") || el.querySelector("button"))?.focus({ preventScroll: true });
      say("open");
    });
  }
  function drop(v) {
    if (!over) return;
    const o = over;
    over = null;
    turns++;
    [...cur.el.children].forEach((x) => (x.inert = false));
    o.el.inert = true;
    o.el.classList.add("m-gone");
    setTimeout(() => o.el.remove(), calm() ? 0 : 200);
    if (o.was && o.was.isConnected) o.was.focus({ preventScroll: true });
    o.ok(v);
  }
  /** Rückfrage; Versprechen liefert true, wenn bestätigt. */
  const ask = (t, d, yes, no, bad) =>
    sheet(
      `<h2>${t}</h2><p>${d}</p><div class="m-row"><button class="bt ${bad ? "red" : "main"}" data-do="yes" data-s="${bad ? "stamp" : "confirm"}">${yes}</button>` +
        `<button class="bt" data-do="no" data-s="close" data-first>${no}</button></div>`,
      { label: t, cls: "m-ask", on: { yes: () => drop(true), no: () => drop(false) } },
    );
  const KEPT = { camp: "mission", ai: "skirmish", hot: "two-player battle" }; // je Art ein Platz, siehe save.js
  /** Vor dem Überschreiben fragen, wenn im Platz dieser Art schon etwas Angefangenes liegt, sonst gleich go(). */
  function spare(kind, go) {
    const g = Save.game(kind);
    if (!g || g.S.rd < 2) return go();
    ask("Give up the saved battle?", `${esc(title(g))} is waiting in round ${num(g.S.rd)}. One ${KEPT[kind]} is kept at a time, and the new one takes its place.`, "Start the new one", "Keep it", true).then((ok) => ok && go());
  }
  /** Setzt eine gespeicherte Partie fort; id: camp, ai, hot oder die Kennung einer Fernpartie. Ist sie inzwischen in einem
      anderen Fenster zu Ende gegangen, zeigt die Seite sich neu. */
  function carryOn(id) {
    if (lib.app.resume(id)) return;
    open(cur.name, cur.arg);
    tell("That battle ended in your other window.");
  }
  const title = (s) => (s.info && s.info.name) || s.S.n,
    whereAt = (s) => `${esc(title(s))}, round ${num(s.S.rd)}`;
  /** Knopf, der die gespeicherte Partie der Art kind fortsetzt; ohne eine nichts. */
  function kept(kind) {
    const s = Save.game(kind);
    return s
      ? `<button class="bt main m-kept" data-do="resume" data-v="${kind}" data-k="resume" data-s="confirm" data-first aria-label="Continue ${whereAt(s)}"><b>Continue</b><span><i>${esc(title(s))}, </i>round ${num(s.S.rd)}</span></button>`
      : "";
  }
  let hush = 0;
  /** Kurze Mitteilung am unteren Rand. */
  function tell(t) {
    const e = root.querySelector(".m-tell") || document.createElement("p");
    e.className = "m-tell slate";
    e.setAttribute("role", "status");
    e.textContent = t;
    root.append(e);
    clearTimeout(hush);
    hush = setTimeout(() => e.remove(), 2600);
  }
  /** In die Zwischenablage; ohne sichere Verbindung (file://) über ein verstecktes Feld. */
  async function copy(t, ok = "Copied.") {
    let done = false;
    try {
      await navigator.clipboard.writeText(t);
      done = true;
    } catch (x) {
      const f = document.createElement("textarea");
      f.value = t;
      f.style.cssText = "position:fixed;top:0;left:-99px;opacity:0";
      const a = document.activeElement;
      document.body.append(f);
      f.select();
      done = document.execCommand("copy");
      f.remove();
      a && a.focus({ preventScroll: true });
    }
    tell(done ? ok : "This browser won’t copy. Select the text and copy it yourself.");
    return done;
  }

  // ---------- Klicks, Zeiger, Tastatur ----------
  const act = (e, el) => {
    const f = over && over.el.contains(el) ? over.on[el.dataset.do] : cur && cur.page.on[el.dataset.do];
    if (!f) return;
    const s = el.dataset.s ?? "select";
    if (s) say(s);
    f(el, e);
  };
  function click(e) {
    const el = e.target.closest("[data-do]");
    if (el && root.contains(el) && !el.disabled && el.getAttribute("aria-disabled") != "true") return act(e, el);
    if (el) return say("deny");
    if (over && e.target === over.el) drop(), say("close"); // neben das Blatt getippt
  }
  /** Rollt das Blatt mit dem Fokus (oder das Blatt darum) noch nach oben (dy -1) oder unten (1)? Dann gehört ihm der Pfeil. */
  function rolls(e, dy) {
    return e.classList.contains("scroll") && toGo(reel(e), dy) > 1;
  }
  /** Das Blatt, das mit e rollt */
  function reel(e) {
    for (; e && root.contains(e); e = e.parentElement) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
    return null;
  }
  /** So viele Punkte lässt es sich in dieser Richtung noch rollen. */
  const toGo = (e, dy) => (!e ? 0 : dy < 0 ? e.scrollTop : e.scrollHeight - e.clientHeight - e.scrollTop);
  const reach = () =>
    [...(over ? over.el : cur.el).querySelectorAll("button, input, textarea, a[href], [tabindex='0']")].filter(
      (e) => !e.disabled && e.offsetParent && !e.closest("[inert]") && !e.closest("[aria-hidden=true]"),
    );
  const gap = (a0, a1, b0, b1) => Math.max(0, b0 - a1, a0 - b1);
  /** Von a aus das nächste Element aus l in Richtung dx, dy. */
  function nearest(l, a, dx, dy) {
    const A = a.getBoundingClientRect(),
      // Kopf und Fuß stehen fest, während das Blatt rollt: Sie kommen erst nach allem, was noch darauf steht
      on = dy ? reel(a) : null,
      more = toGo(on, dy);
    let b = null,
      bs = Infinity;
    for (const e of l) {
      if (e === a) continue;
      const E = e.getBoundingClientRect(),
        ahead = dx ? dx * (E.left + E.right - A.left - A.right) : dy * (E.top + E.bottom - A.top - A.bottom),
        main = dx ? gap(A.left, A.right, E.left, E.right) : gap(A.top, A.bottom, E.top, E.bottom),
        side = dx ? gap(A.top, A.bottom, E.top, E.bottom) : gap(A.left, A.right, E.left, E.right),
        off = dx ? Math.abs(E.top + E.bottom - A.top - A.bottom) : Math.abs(E.left + E.right - A.left - A.right),
        // Zeilen einer Liste stoßen aneinander; was sich überlappt, liegt eher daneben als dahinter
        past = (dx ? (dx > 0 ? E.left - A.right : A.left - E.right) : dy > 0 ? E.top - A.bottom : A.top - E.bottom) > -2;
      if (ahead < 4 || (!past && side)) continue;
      const s = main + side * 2.5 + off * 0.12 + (past ? 0 : 40) + (on && !on.contains(e) ? more : 0);
      if (s < bs) {
        bs = s;
        b = e;
      }
    }
    return b;
  }
  /** Einstellungen stehen Zeile für Zeile: Hoch und runter führen in die nächste, auch wenn deren Knöpfe weiter außen liegen. */
  function row(l, a, dy) {
    const o = a.closest(".m-opt"),
      r = o && [...o.closest(".m-opts > div").querySelectorAll(".m-opt")],
      n = o && r[r.indexOf(o) + dy];
    return n && l.find((e) => n.contains(e));
  }
  /** Regeln stehen in Spalten, und links und rechts ändern dort den Wert: Hoch und runter führen deshalb am Ende einer Spalte in
      die nächste. */
  function column(l, a, dy) {
    const x = (e) => e.getBoundingClientRect().left + e.offsetWidth / 2,
      y = (e) => e.getBoundingClientRect().top,
      r = l.filter((e) => e.dataset.step && a.closest(".m-terms").contains(e)).sort((a, b) => (Math.abs(x(a) - x(b)) > 40 ? x(a) - x(b) : y(a) - y(b)));
    return r[r.indexOf(a) + dy];
  }
  /** Fokus mit den Pfeilen: das nächste Bedienelement in dieser Richtung. */
  function steer(dx, dy) {
    const l = reach(),
      a = document.activeElement;
    if (!l.includes(a)) return aim();
    // Quer über das Blatt soll niemand an einer Regel hängen bleiben, die der nächste Druck verstellt
    let b = dy ? row(l, a, dy) || (a.dataset.step && column(l, a, dy)) : nearest(l.filter((e) => !e.dataset.step), a, dx, 0);
    b = b || nearest(l, a, dx, dy);
    if (!b) return;
    // In eine Auswahlgruppe hinein geht es zur getroffenen Wahl
    if (b.getAttribute("role") == "radio" && b.parentNode !== a.parentNode) b = l.find((e) => e.parentNode === b.parentNode && e.getAttribute("aria-checked") == "true") || b;
    b.focus({ preventScroll: true });
    b.scrollIntoView({ block: "nearest", inline: "nearest" });
    say("hover");
    // Auswahlgruppen schalten schon beim Wandern um. Erst OK wählt, wo die Wahl das Blatt schlösse, und in den Gruppen, durch
    // die man quer über das Einrichtungsblatt nur hindurchkommt
    if (b.getAttribute("role") == "radio" && b.parentNode === a.parentNode && !/^(take|lvl|lvl-map|me)$/.test(b.dataset.do)) b.click();
  }
  const WASD = { KeyW: "ArrowUp", KeyA: "ArrowLeft", KeyS: "ArrowDown", KeyD: "ArrowRight" };
  function key(e) {
    if (!cur || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target,
      text = /^(TEXTAREA|INPUT)$/.test(t.tagName) && t.type != "range",
      // W A S D zählen wie die Pfeile: Am geteilten Bildschirm hat Spieler 1 sonst nichts, was im Menü ginge
      k = (!text && WASD[e.code]) || e.key,
      take = () => (e.preventDefault(), e.stopPropagation());
    if (k == "Escape") {
      // Aus einem Textfeld führt der erste Druck nur heraus
      if (text && t.value && t.type == "search") return take(), (t.value = ""), t.dispatchEvent(new Event("input", { bubbles: true }));
      take();
      return void back();
    }
    if (!over && cur.page.keys && cur.page.keys(k, e)) return take();
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if (!d) return;
    if (t.type == "range" && d[0] && k != e.key) {
      take();
      t[d[0] > 0 ? "stepUp" : "stepDown"]();
      for (const n of ["input", "change"]) t.dispatchEvent(new Event(n, { bubbles: true }));
      return;
    }
    if (t.tagName == "TEXTAREA" || ((text || t.type == "range") && d[0]) || (d[1] && rolls(t, d[1]))) return;
    take();
    steer(...d);
  }
  /** Leises Ticken, wenn die Maus auf ein Bedienelement kommt. */
  let hot = null;
  function hover(e) {
    if (e.pointerType == "touch") return;
    const b = e.target.closest("[data-do]");
    if (b === hot) return;
    hot = b;
    if (b && !b.disabled) say("hover");
  }

  // ---------- Bilder der Einheiten ----------
  // View.icon rechnet jedes Bild erst aus; deshalb höchstens zwei je Bild, das Sichtbare zuerst
  let pics = [];
  const pic = (k, p = 1, px = 64, cls = "") =>
    `<canvas class="m-unit ${cls}" data-unit="${k}" data-side="${p}" width="${px * 2}" height="${px * 2}" style="width:${px}px;height:${px}px" aria-hidden="true"></canvas>`;
  const hang = (r) => (pics = pics.filter((c) => c.isConnected).concat($$("canvas[data-unit]:not([data-ok])", r)));
  function paint() {
    if (!pics.length || !lib.view || !lib.view.icon) return;
    const seen = (c) => {
      const b = c.getBoundingClientRect();
      return b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth;
    };
    pics = pics.filter((c) => c.isConnected);
    for (let n = 0; n < 2; n++) {
      const i = pics.findIndex(seen);
      if (i < 0) return;
      const [c] = pics.splice(i, 1),
        s = lib.view.icon(c.dataset.unit, +c.dataset.side, c.width);
      c.dataset.ok = 1;
      if (!s || !s.width) continue;
      const g = c.getContext("2d");
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(s, 0, 0, c.width, c.height);
    }
  }
  /** Die Grafikkarte war kurz weg: Was derweil gezeichnet wurde, blieb leer. */
  function afresh() {
    for (const c of $$("canvas[data-ok]")) delete c.dataset.ok;
    hang();
  }

  // ---------- Seekarte der Kampagne ----------
  // Die Meerenge entsteht aus wenigen Kapseln (Grundform) und Rauschen: ein Höhenfeld, daraus Küste, Watt, Tiefen- und
  // Höhenlinien. Missionsorte stehen fest (Campaign.list[i].at), das Land richtet sich nach ihnen.
  const Sea = (() => {
    const W = 1300,
      H = 1000,
      LOW = 22, // zusätzlicher Rand unten für die Berichtigungen
      B = 44, // Blattrand bis zur Zeichnung
      Q = 6, // Rasterweite des Höhenfelds
      PAD = 4,
      NX = Math.ceil((W - 2 * B) / Q) + 2 * PAD + 1,
      NY = Math.ceil((H - 2 * B) / Q) + 2 * PAD + 1,
      { hypot, sin, cos, PI, floor, max, min, abs, round } = Math;
    /** Ort (0..1) -> Kartenpunkt */
    const at = ([x, y]) => [B + x * (W - 2 * B), B + y * (H - 2 * B)];

    // Rauschen
    let V;
    const v = (i, j) => V[(i * 57 + j * 131) & 4095],
      soft = (t) => t * t * (3 - 2 * t),
      nz = (x, y) => {
        const i = floor(x),
          j = floor(y),
          a = soft(x - i);
        return mix(mix(v(i, j), v(i + 1, j), a), mix(v(i, j + 1), v(i + 1, j + 1), a), soft(y - j));
      },
      fbm = (x, y, s, n = 3) => {
        let f = 0,
          q = 0;
        for (let k = 0, a = 1; k < n; k++, a *= 0.52, s *= 0.47) {
          f += a * nz(x / s + k * 19.3, y / s + k * 7.7);
          q += a;
        }
        return f / q;
      };
    // Grundform: Kapseln [x0, y0, x1, y1, Radius am Anfang, am Ende], innen positiv
    const LAND = [
        [-100, 40, 1400, 10, 130, 140], // Küste des Pakts
        [800, 100, 842, 330, 120, 44], // Anvil Head
        [858, 372, 866, 392, 20, 12],
        [230, 80, 330, 170, 130, 50],
        [628, 120, 642, 290, 42, 22], // Gannet Head
        [642, 290, 656, 322, 22, 19],
        [1150, 60, 1330, 330, 150, 120],
        [1200, 150, 1078, 222, 84, 34], // Ashfall
        [-100, 1040, 1400, 1060, 116, 74], // Küste der Liga
        [-90, 520, 30, 1000, 140, 220],
        [726, 1020, 676, 660, 120, 26], // Saltgate
        [1120, 1030, 1350, 850, 100, 105],
        [424, 408, 456, 446, 17, 9], // Inseln
        [492, 396, 500, 390, 10, 7],
        [956, 640, 1016, 584, 32, 14],
        [925, 704, 934, 718, 14, 9],
        [1060, 548, 1066, 542, 9, 9],
        [530, 640, 540, 646, 9, 6],
        [760, 420, 766, 424, 7, 5],
        [1120, 470, 1128, 476, 8, 5],
      ],
      CUT = [
        [548, 80, 566, 300, 14, 46], // Buchten und Flüsse
        [1012, 40, 1004, 330, 12, 60],
        [410, 100, 440, 240, 8, 34],
        [716, 60, 716, 250, 10, 34],
        [1170, 330, 1290, 210, 22, 5],
        [40, 760, 210, 800, 5, 14],
        [710, 860, 650, 880, 4, 14],
      ],
      BANK = [
        [150, 640, 318, 612, 20, 24], // Sandbank zum Leuchtturm
        [240, 820, 640, 742, 44, 34], // Broom Sands
        [400, 760, 560, 700, 22, 18],
        [930, 706, 990, 640, 30, 26],
        [1130, 760, 1190, 800, 16, 30],
        [470, 640, 520, 620, 7, 9],
        [790, 600, 850, 580, 6, 10],
      ];
    const pill = ([a, b, c, d, r, s], x, y) => {
        const u = c - a,
          w = d - b,
          t = unit(((x - a) * u + (y - b) * w) / (u * u + w * w || 1));
        return mix(r, s, t) - hypot(x - a - t * u, y - b - t * w);
      },
      join = (a, b, k) => {
        const h = max(0, k - abs(a - b)) / k;
        return max(a, b) + h * h * k * 0.25;
      };
    /** Höhenfelder: L Land, D trockenfallend, S Tiefe. isle = Missionsorte, die festen Boden brauchen. */
    function field(isle) {
      const R = { rng: Hex.hash("meridian strait", 7) },
        n = NX * NY,
        F = { L: new Float32Array(n), D: new Float32Array(n), S: new Float32Array(n) };
      V = Float32Array.from({ length: 4096 }, () => Hex.rnd(R) * 2 - 1);
      for (let j = 0, i = 0; j < NY; j++)
        for (let k = 0; k < NX; k++, i++) {
          const x = B + (k - PAD) * Q,
            y = B + (j - PAD) * Q,
            r = unit((600 - y) / 240), // 1 im felsigen Norden, 0 im sandigen Süden
            fx = (4 + 9 * r) * fbm(x, y + 700, 40),
            fy = (4 + 9 * r) * fbm(x + 500, y, 40),
            wx = x + 52 * fbm(x + 300, y, 230) + fx,
            wy = y + 46 * fbm(x, y + 900, 210) + fy;
          let l = -999,
            b = -999;
          for (const f of LAND) l = join(l, pill(f, wx, wy), 26);
          for (const f of CUT) l = -join(-l, pill(f, wx, wy), 16);
          for (const [a, c] of isle) l = join(l, pill([a - 4, c + 2, a + 12, c - 4, 17, 11], x + fx, y + fy), 10);
          l += (3 + 7 * r) * fbm(x, y, 24, 2);
          for (const f of BANK) b = max(b, pill(f, wx, wy));
          F.L[i] = l;
          F.D[i] = max(l + (26 - 23 * r) * (0.75 + 0.9 * fbm(x, y + 50, 120, 2)), b + 13 * fbm(x + 90, y, 60));
          F.S[i] = join(F.D[i], l + 8, 20) + 34 * fbm(x + 40, y + 40, 170) * unit(-l / 60);
        }
      return F;
    }
    const near = (F, x, y) => F[round((y - B) / Q + PAD) * NX + round((x - B) / Q + PAD)];

    // Höhenlinien (Marching Squares). Kanten: 0 oben, 1 rechts, 2 unten, 3 links; je Fall die Strecken,
    // das Innere liegt immer auf derselben Seite
    const CASE = ["", "03", "10", "13", "21", "0123", "20", "23", "32", "02", "3012", "12", "31", "01", "30", ""];
    /** Alle Ränder der Gebiete F > w als geschlossene Züge; der Kartenrand gilt als außen. */
    function rings(F, w) {
      const next = new Map(),
        f = (i, j) => (i <= 0 || j <= 0 || i >= NX - 1 || j >= NY - 1 ? -999 : F[j * NX + i] - w),
        key = (i, j, e) => 2 * ((j + (e == 2)) * NX + i + (e == 1)) + (e & 1),
        point = (k) => {
          const i = (k >> 1) % NX,
            j = ((k >> 1) / NX) | 0,
            a = f(i, j),
            t = a / (a - (k & 1 ? f(i, j + 1) : f(i + 1, j)));
          return [B + (i - PAD + (k & 1 ? 0 : t)) * Q, B + (j - PAD + (k & 1 ? t : 0)) * Q];
        },
        out = [];
      for (let j = 0; j < NY - 1; j++)
        for (let i = 0; i < NX - 1; i++) {
          const c =
            CASE[(f(i, j) > 0) | ((f(i + 1, j) > 0) << 1) | ((f(i + 1, j + 1) > 0) << 2) | ((f(i, j + 1) > 0) << 3)];
          for (let n = 0; n < c.length; n += 2) next.set(key(i, j, +c[n]), key(i, j, +c[n + 1]));
        }
      for (const s of [...next.keys()]) {
        const l = [];
        for (let k = s; next.has(k); ) {
          const n = next.get(k);
          next.delete(k);
          l.push(point(k));
          k = n;
        }
        if (l.length > 5) out.push(l);
      }
      return out;
    }
    /** Geglätteter Pfad in halben Einheiten (die Gruppe skaliert mit 0.5); fast gerade Stücke fallen weg. */
    function trace(F, w, eps = 0.5) {
      let s = "";
      for (const r of rings(F, w)) {
        const l = r.filter((p, i) => {
          const a = r[(i || r.length) - 1],
            b = r[(i + 1) % r.length],
            off = abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1]));
          return i % 2 || off > eps * hypot(b[0] - a[0], b[1] - a[1]);
        });
        let [x, y] = l[l.length - 1].map((u, i) => round(u + l[0][i]));
        s += `M${x} ${y}`;
        l.forEach(([a, b], i) => {
          const [c, d] = l[(i + 1) % l.length],
            u = round(a + c),
            w = round(b + d);
          s += `q${round(2 * a) - x} ${round(2 * b) - y} ${u - x} ${w - y}`;
          x = u;
          y = w;
        });
        s += "z";
      }
      return s;
    }

    // Beschriftung [Text, x, y, Größe, Art]: s Wasser, b Bank, l Land, t Ort mit Signatur
    const NAMES = [
      ["Western Approaches", 196, 520, 17, "s"],
      ["Cinder Sound", 1036, 300, 17, "s"],
      ["Long Reach", 930, 858, 17, "s"],
      ["Kettle Bay", 420, 892, 16, "s"],
      ["Widow’s Bank", 838, 626, 14, "b"],
      ["The Sisters", 420, 472, 15, "l"],
      ["Old Tom", 822, 410, 14, "l"],
      ["Parson’s Mistake", 1046, 690, 15, "l"],
      ["Nobody’s Rock", 1160, 500, 14, "l"],
      ["Gull Rock", 520, 676, 14, "l"],
      ["Anvil Head", 852, 320, 15, "l"],
      ["Penny Quay", 96, 700, 14, "t", 128, 716],
      ["Lowry", 262, 940, 14, "t", 292, 926],
      ["Marl", 1196, 898, 14, "t", 1172, 886],
      ["Ironmouth", 776, 120, 14, "t", 734, 128],
      ["Grimmel", 478, 98, 14, "t", 446, 110],
    ];
    const SITE = (x, y, r = 46) => (a, b) => hypot(a - x, b - y) < r;

    /** Rahmen mit Minutenteilung; liefert [Gitternetz, Rahmen]. */
    function border() {
      const x0 = B,
        y0 = B,
        x1 = W - B,
        y1 = H - B,
        nx = 50,
        ny = 38,
        dx = (x1 - x0) / nx,
        dy = (y1 - y0) / ny,
        f = (n) => n.toFixed(1);
      let bar = "",
        tick = "",
        text = "",
        net = "";
      for (let i = 0; i < nx; i += 2)
        bar += `M${f(x0 + i * dx)} ${y0 - 9}h${f(dx)}v5h${f(-dx)}zM${f(x0 + (i + 1) * dx)} ${y1 + 4}h${f(dx)}v5h${f(-dx)}z`;
      for (let i = 0; i < ny; i += 2)
        bar += `M${x0 - 9} ${f(y0 + i * dy)}v${f(dy)}h5v${f(-dy)}zM${x1 + 4} ${f(y0 + (i + 1) * dy)}v${f(dy)}h5v${f(-dy)}z`;
      const len = (i) => (i % 25 ? (i % 5 ? 3 : 4) : 8);
      for (let i = 0; i <= nx * 5; i++) tick += `M${f(x0 + (i * dx) / 5)} ${y0 - 9}v-${len(i)}m0 ${y1 - y0 + 18 + len(i)}v${len(i)}`;
      for (let i = 0; i <= ny * 5; i++) tick += `M${x0 - 9} ${f(y0 + (i * dy) / 5)}h-${len(i)}m${x1 - x0 + 18 + len(i)} 0h${len(i)}`;
      for (let i = 5; i < nx; i += 10) {
        const m = (10 + i) % 60;
        net += `M${f(x0 + i * dx)} ${y0}V${y1}`;
        text += `<text x="${f(x0 + i * dx)}" y="${y0 - 20}">${i == 25 ? "4° " : ""}${m}′</text><text x="${f(x0 + i * dx)}" y="${y1 + 30}">${m}′</text>`;
      }
      for (let i = 5; i < ny; i += 10) {
        const y = f(y0 + i * dy);
        net += `M${x0} ${y}H${x1}`;
        text += `<text transform="translate(${x0 - 21} ${y}) rotate(-90)">${i == 15 ? "61° " : ""}${55 - i}′</text>`;
        text += `<text transform="translate(${x1 + 21} ${y}) rotate(90)">${55 - i}′</text>`;
      }
      return [
        `<path class="net" d="${net}"/>`,
        `<path class="bar" d="${bar}"/><path class="fine" d="${tick}"/><path class="fine" d="M${x0} ${y0}H${x1}V${y1}H${x0}zM${x0 - 9} ${y0 - 9}H${x1 + 9}V${y1 + 9}H${x0 - 9}z"/><g class="deg">${text}</g>`,
      ];
    }
    /** Kompassrose, violett aufgedruckt: außen rechtweisend, innen missweisend. */
    function rose(x, y, r) {
      const q = r * 0.68,
        ring = (rad, step, turn, len) => {
          let s = "";
          for (let i = 0; i < 360; i += step) {
            const w = ((i + turn) * PI) / 180,
              l = rad - len(i);
            s += `M${(sin(w) * rad).toFixed(1)} ${(-cos(w) * rad).toFixed(1)}L${(sin(w) * l).toFixed(1)} ${(-cos(w) * l).toFixed(1)}`;
          }
          return s;
        };
      let t = "";
      for (let i = 0; i < 360; i += 30) {
        const w = (i * PI) / 180;
        t += `<text transform="translate(${(sin(w) * (r + 5)).toFixed(1)} ${(-cos(w) * (r + 5)).toFixed(1)}) rotate(${i})">${i}</text>`;
      }
      const star = [0, 90, 180, 270]
        .map((d) => `<g transform="rotate(${d - 9})"><path d="M0 ${13 - q}L4.5 0H0z"/><path class="line" d="M0 ${13 - q}L-4.5 0H0z"/></g>`)
        .join("");
      return (
        `<g class="over" transform="translate(${x} ${y})"><path class="line" d="${ring(r, 2, 0, (i) => (i % 10 ? 4 : 10))}${ring(q, 3, -9, (i) => (i % 30 ? 3 : 8))}"/>` +
        `<circle class="line" r="${r}"/><circle class="line" r="${q}"/>${star}<path d="M0 ${-r - 26}l5 12h-10z"/><g class="tiny">${t}<text x="${-q * 0.48}" y="${q * 0.4}">VAR</text><text x="${q * 0.5}" y="${q * 0.4}">9°10′ W</text></g></g>`
      );
    }
    /** Lotungen: Faden groß, Fuß klein und tief; wo Schrift oder Zeichen stehen, bleibt Platz. */
    function lots(F, free) {
      const R = { rng: Hex.hash("lot", 3) };
      let s = "";
      for (let y = B + 26; y < H - B - 14; y += 50)
        for (let x = B + 26 + ((y / 50) & 1) * 26; x < W - B - 14; x += 54) {
          const a = x + (Hex.rnd(R) - 0.5) * 34,
            b = y + (Hex.rnd(R) - 0.5) * 28,
            wob = (Hex.rnd(R) - 0.5) * 2;
          if (near(F.L, a, b) > -14 || near(F.D, a, b) > -6 || !free(a, b)) continue;
          const f = max(0.3, -near(F.S, a, b) * 0.16 + wob),
            n = floor(f),
            ft = f < 11 ? floor((f - n) * 6) : 0;
          s += `<text x="${a | 0}" y="${b | 0}">${n || ""}${ft ? `<tspan dy="3">${ft}</tspan>` : ""}</text>`;
        }
      return s;
    }
    // Kartentitel im Nordwesten und Maßstab im Südosten
    const TITLE =
      `<g class="title"><rect class="land" x="92" y="58" width="262" height="112"/><text x="223" y="86" class="t1">Meridian Strait</text>` +
      `<text x="223" y="106">Penny Quay to Cinder Sound</text><path class="fine" d="M173 117h100"/><text x="223" y="134">Soundings in fathoms at low water</text>` +
      `<text x="223" y="151">Fourteenth edition. The others are under water.</text></g>`;
    function ruler(x, y) {
      const u = 40.4;
      let b = "",
        t = "";
      for (let i = 0; i < 6; i++) b += i % 2 ? "" : `M${(x + i * u).toFixed(1)} ${y}h${u}v5h-${u}z`;
      for (let i = 0; i <= 6; i += 2) t += `<text x="${(x + i * u).toFixed(1)}" y="${y - 6}">${i}</text>`;
      return `<g class="title"><path class="bar" d="${b}"/><path class="fine" d="M${x} ${y}h${6 * u}v5h-${6 * u}z"/>${t}<text x="${x + 3 * u}" y="${y + 20}">Nautical miles</text></g>`;
    }

    const mem = {};
    /** Das gedruckte Blatt ohne Geschichte. spots = Missionsorte als Kartenpunkte. */
    function base(spots) {
      const id = JSON.stringify(spots);
      if (mem[id]) return mem[id];
      // Ein gedruckter Name entfällt, wo Nadel und Beschriftung einer Mission liegen; p[3] = Länge des Ortsnamens,
      // negativ, wenn er links der Nadel steht
      const wide = ([t, x, y, s]) => [x - t.length * s * 0.28, y - s, x + t.length * s * 0.28, y + 4],
        names = NAMES.filter((n) => {
          const [a, b, c, d] = wide(n);
          return !spots.some((p) => a < p[0] + 16 + max(0, p[3]) * 9.5 && c > p[0] - 16 + min(0, p[3]) * 9.5 && b < p[1] + 30 && d > p[1] - 34);
        });
      const F = field(spots.filter((p) => p[2])),
        box = names.map(([t, x, y, s]) => [x - t.length * s * 0.3 - 14, y - s - 6, x + t.length * s * 0.3 + 14, y + 16]),
        busy = [SITE(196, 386, 112), SITE(960, 912, 30), ...spots.map(([x, y]) => SITE(x, y, 50))],
        lane = (a, b) => abs(b - (556 - ((a - 392) / 618) * 118 + 30 * sin(((a - 392) / 618) * PI) * -1)) < 26 && a > 380 && a < 1020,
        free = (a, b) =>
          !box.some((q) => a > q[0] && a < q[2] && b > q[1] && b < q[3]) && !busy.some((f) => f(a, b)) && !lane(a, b) &&
          !(a > 820 && a < 1100 && b > 896),
        [net, frame] = border(),
        p = (n, w, eps, cls) => `<path class="${cls}" d="${trace(F[n], w, eps)}"/>`,
        d = { s2: trace(F.S, -48, 0.8), s3: trace(F.S, -95, 0.9) };
      mem[id] =
        `<rect class="sea" x="${B}" y="${B}" width="${W - 2 * B}" height="${H - 2 * B}"/><g clip-path="url(#m-clip)"><g transform="scale(.5)">` +
        `<path class="s3" d="${d.s3}"/><path class="s2" d="${d.s2}"/>${p("S", -14, 0.5, "s1")}<path class="iso" d="${d.s3}${d.s2}${trace(F.S, -150, 0.9)}"/>` +
        `${p("D", 0, 0.5, "dry")}${p("L", 0, 0.35, "land coast")}` +
        `<path class="hill" d="${[34, 62, 92, 122, 150].map((w) => trace(F.L, w, 0.8)).join("")}"/></g>${net}` +
        `<path class="road" d="M1062 226C1096 216 1112 190 1148 186S1206 160 1262 168"/>` +
        `<g class="lots">${lots(F, free)}</g>${rose(196, 386, 84)}${TITLE}${ruler(840, 916)}` +
        `<path id="m-lane" d="M392 556Q700 470 1010 452" fill="none"/><text class="strait"><textPath href="#m-lane">MERIDIAN STRAIT</textPath></text>` +
        `<text class="state" x="1108" y="100">CINDER</text><text class="state" x="1108" y="126">PACT</text><text class="state" x="140" y="862">MERIDIAN</text><text class="state" x="140" y="888">LEAGUE</text>` +
        names.map(
          ([t, x, y, s, k, a, b]) =>
            (a ? `<path class="town" d="M${a - 3} ${b - 3}h6v6h-6z"/>` : "") + `<text class="n-${k}" x="${x}" y="${y}" font-size="${s}">${t}</text>`,
        ).join("") +
        `</g>${frame}`;
      return mem[id];
    }
    return { W, H: H + LOW, B, y1: H - B, at, base };
  })();

  // ---------- Titelbild ----------
  // Über der lebenden Karte liegt der Rahmen einer Seekarte, dessen Teilung mit der Kamera wandert, und ein Pegel
  // neben dem Inhaltsverzeichnis, der den Wasserstand der Partie im Hintergrund zeigt.
  const logo = () => (lib.art && lib.art.logo && lib.art.logo()) || `<span class="m-word">Tidewar</span>`;
  const doneOf = (id) => Save.prof.camp.done[id],
    medalsOf = (id) => (doneOf(id) ? doneOf(id).medals.filter(Boolean).length : 0);
  /** Nächste offene Mission oder null, wenn alle geschafft sind. */
  const nextUp = () => lib.list.find((m) => !doneOf(m.id)) || null;
  function campNote() {
    const l = lib.list,
      n = l.filter((m) => doneOf(m.id)).length,
      m = nextUp();
    if (!l.length) return "No orders yet.";
    if (!n) return "New here? Start with this one.";
    if (!m) return `All ${word(l.length)} done. ${pl(l.reduce((a, x) => a + medalsOf(x.id), 0), "medal")} of ${l.length * 3}.`;
    return `${cap(word(n))} of ${word(l.length)} done. Next: ${esc(m.n)}.`;
  }
  const GRID = 240; // Abstand der beschrifteten Striche am Rahmen in CSS-Punkten
  let edge = null;
  PAGES.title = {
    label: "TideWar",
    clear: 1,
    html() {
      const g = lib.app ? Save.last() : null,
        id = g && (g.net ? g.net.id : g.mode),
        first = g ? "resume" : "campaign",
        maps = typeof Gen == "undefined" ? 5 : Gen.list.length,
        mail = nets(),
        mine = mail.filter((s) => s.net.id != id).map(turnOf).filter((x) => x.mine);
      // now: was dort bereitliegt, immer zu sehen; d: die Erklärung, nur am gewählten Punkt
      const item = (k, t, d, now) =>
        `<li><button class="m-item" data-do="go" data-k="${k}"${k == first ? " data-first" : ""}><b>${t}</b>${now ? `<i>${now}</i>` : ""}${d ? `<span>${d}</span>` : ""}</button></li>`;
      /** Wartet hier noch eine Partie, die „Continue“ nicht schon anbietet? */
      const wait = (kind) => {
        const s = kind != id && Save.game(kind);
        return s ? `Round ${num(s.S.rd)} waiting` : "";
      };
      const side = (c) => `<div class="m-edge ${c}" aria-hidden="true"><i></i></div>`;
      return (
        `<div class="m-shade"></div>${side("t")}${side("b")}${side("l")}${side("r")}` +
        `<header class="m-mast"><h1 class="m-logo" aria-label="TideWar">${logo()}</h1><p>Twice a day the sea leaves the door open.</p></header>` +
        `<nav class="m-toc" aria-label="Main menu"><div class="m-staff" aria-hidden="true"><i></i></div><b class="m-hand" aria-hidden="true"></b><ul>` +
        (g ? item("resume", "Continue", "", `${whereAt(g)}.${g.net ? ` <em>${turnOf(g).due}.</em>` : ""}`) : "") +
        item("campaign", "Campaign", campNote(), wait("camp")) +
        item("skirmish", "Skirmish", `${cap(word(maps))} charts, and one more whenever you like.`, wait("ai")) +
        item("hotseat", "Two players", "One keyboard, half the screen each, both at once.", wait("hot")) +
        item("online", "Online", mail.length ? `${cap(word(mail.length))} ${mail.length == 1 ? "game" : "games"} by letter in progress.` : "Two screens, sealed orders.", mine.length ? mine[0].due : "") +
        `</ul><div class="m-more"><button data-do="go" data-k="manual">Field manual</button><button data-do="go" data-k="settings">Settings</button>` +
        `<button data-do="go" data-k="credits">Credits</button></div></nav>` +
        `<p class="m-live" aria-hidden="true"></p>` +
        (Save.ok ? "" : `<p class="m-warn">${ic("warn")} This browser won’t keep your progress. Private windows forget.</p>`)
      );
    },
    ready() {
      edge = { x: null, y: null, tide: null, t: 0, live: "" };
      const l = $$(".m-item, .m-more button");
      l.forEach((b) => {
        b.addEventListener("focus", () => point(b));
        b.hasAttribute("data-first") && point(b);
        b.addEventListener("pointermove", (e) => e.pointerType == "mouse" && document.activeElement !== b && b.focus({ preventScroll: true }));
      });
      // Fünf Blöcke zu je einer Minute zwischen zwei beschrifteten Strichen
      for (const e of $$(".m-edge")) {
        const n = Math.ceil((/[lr]$/.test(e.className) ? innerHeight : innerWidth) / GRID) + 2;
        e.firstChild.innerHTML = Array.from({ length: n }, (_, i) => `<b style="--i:${i}"></b>`).join("");
      }
      slide(0, 0);
      PAGES.title.resize();
    },
    /** Das Motto weicht, wenn das Verzeichnis bis zu ihm hinaufreicht (kleines Handy, große Schrift). */
    resize() {
      const p = $(".m-mast p");
      p.hidden = false;
      const a = p.getBoundingClientRect(),
        b = $(".m-toc").getBoundingClientRect();
      p.hidden = a.bottom > b.top && a.right > b.left && a.left < b.right;
    },
    gone: () => (edge = null),
    on: {
      go(b) {
        const k = b.dataset.k,
          g = k == "resume" && Save.last();
        k == "resume" ? carryOn(g && (g.net ? g.net.id : g.mode)) : open(k);
      },
    },
    frame(dt) {
      if (!edge) return;
      const g = lib.game,
        S = g && (g.V || g.S);
      edge.t -= dt;
      if (S && lib.view && lib.view.rect && !calm()) {
        const r = lib.view.rect();
        if (r && r[0] && isFinite(r[0][0]))
          slide(-r.reduce((a, p) => a + p[0], 0) * 9, -r.reduce((a, p) => a + p[1], 0) * 9);
      }
      if (edge.t > 0) return;
      edge.t = 0.4;
      const lvl = S ? Rules.lvl(S) : 0,
        text = S ? `${(g.info && g.info.name) || S.n}, round ${S.rd}. ${TIDEN[lvl]}.` : ""; // geht als textContent hinein
      if (lvl !== edge.tide) $(".m-toc").style.setProperty("--level", [0.2, 0.52, 0.84][lvl + 1]), (edge.tide = lvl);
      if (text != edge.live) $(".m-live").textContent = edge.live = text;
    },
  };
  /** Messingzeiger neben den gewählten Punkt schieben. */
  function point(b) {
    const h = $(".m-hand"),
      n = b.closest(".m-toc").getBoundingClientRect(),
      r = b.getBoundingClientRect();
    $$(".on").forEach((x) => x.classList.remove("on"));
    b.classList.add("on");
    h.style.transform = `translateY(${r.top + r.height / 2 - n.top}px)`;
  }
  /** Rahmenteilung um x, y Punkte verschieben; die Minutenzahlen wandern mit. */
  function slide(x, y) {
    for (const [k, v, a, m] of [["x", x, ".t, .b", 35], ["y", y, ".l, .r", 40]]) {
      const n = Math.floor(v / GRID),
        o = v - n * GRID - GRID;
      const l = $$(".m-edge" + a.replace(", ", ", .m-edge"));
      l.forEach((e) => (e.firstChild.style.transform = k == "x" ? `translateX(${o.toFixed(1)}px)` : `translateY(${o.toFixed(1)}px)`));
      if (edge[k] === n) continue;
      edge[k] = n;
      l.forEach((e) => [...e.firstChild.children].forEach((b, i) => (b.textContent = ((((m + (i - n) * 5) % 60) + 60) % 60) + "′")));
    }
  }

  // ---------- Kampagne ----------
  // Auf dem gedruckten Blatt liegt, was der Krieg hinzufügt: Nadeln, ein Faden für den gefahrenen Kurs, Berichtigungen
  // und ein Stechzirkel, der von der letzten Mission zur gewählten greift.
  // Jede gewonnene Mission hinterlässt eine Berichtigung: note steht am unteren Blattrand, draw(x, y, ort) wird in
  // Violett nachgedruckt; ort(id) liefert den Punkt einer anderen Mission oder null.
  const WRECK = (x, y) => `<path class="line" d="M${x - 9} ${y}h18m-14-4v8m5-9.500v11m5-9.500v8"/><circle class="line dots" cx="${x}" cy="${y}" r="13"/>`;
  const STORY = {
    light: {
      note: "Keeper’s Point, light relit.",
      draw: (x, y) =>
        `<path d="M${x} ${y}c-14 7-36 9-54 28c22 6 46-6 54-28z" opacity=".78"/><circle class="line dots" cx="${x}" cy="${y}" r="78"/><text x="${x - 52}" y="${y + 46}">Fl 10s 14M</text>`,
    },
    causeway: {
      note: "Broom Sands, track passable at low water only.",
      draw(x, y, at) {
        const [u, v] = at("saltgate") || [x + 170, y - 90];
        return `<path class="line dash" d="M${x + 6} ${y + 4}C${x + 60} ${y + 52} ${u - 40} ${v + 96} ${u - 4} ${v + 14}"/><text x="${(x + u) / 2 + 22}" y="${y + 52}">dries</text>`;
      },
    },
    landing: {
      note: "Port Varrow, three wrecks, new.",
      draw: (x, y) => WRECK(x + 34, y + 52) + WRECK(x + 64, y + 62) + WRECK(x + 94, y + 50),
    },
    saltgate: {
      note: "Saltgate, still there.",
      // neunzehn Striche, je fünf gebündelt
      draw: (x, y) =>
        `<path class="line" stroke-width="1.6" d="${Array.from({ length: 19 }, (_, i) => {
          const a = x + 16 + Math.floor(i / 5) * 27 + (i % 5) * 5;
          return i % 5 == 4 ? `M${a - 23} ${y + 46}l22-9` : `M${a} ${y + 35}v13`;
        }).join("")}"/>`,
    },
    kestrel: {
      note: "Harrow Wood, one Kestrel, not salvageable.",
      draw: (x, y) =>
        `<g transform="translate(${x - 46} ${y - 46}) rotate(-38)"><path d="M0-12l2.500 8 12 5v3l-12-2.500-1.500 7 4 3v2l-5-1.300-5 1.300v-2l4-3-1.500-7-12 2.500v-3l12-5z"/></g><circle class="line dots" cx="${x - 46}" cy="${y - 46}" r="20"/>`,
    },
    below: {
      note: "Tern Bank, monster, existence no longer doubtful.",
      // Seeschlange, wie sie auf alten Karten steht
      draw: (x, y) =>
        `<g transform="translate(${x - 14} ${y + 74})"><path class="line snake" d="M-34 0C-41-12-39-27-26-27M-18 0C-18-20 4-20 4 0M12 0C12-14 28-14 28 0M35 0C35-9 45-9 45 0"/>` +
        `<path fill-rule="evenodd" d="M-31-30Q-24-37-12-32Q-5-29-3-26L-13-25L-5-21Q-16-17-27-23zM-20.500-29a2 2 0 1 0 .1 0zM52 0q5-8 2-15l8 5q-1 7-5 10z"/><path class="line" d="M-46 6q5-4 10 0t10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0"/></g>`,
    },
    ironclad: {
      note: "The Ashfall Road, Fourth Regiment, not missing.",
      // Zeichen eines Panzerregiments, wie es auf Lagekarten steht
      draw: (x, y) =>
        `<g transform="translate(${x + 60} ${y - 2})"><path class="line" d="M0 0h34v22H0zM13-3v-7M17-3v-7M21-3v-7"/><rect class="line" x="7" y="6" width="20" height="10" rx="5"/><text x="40" y="16">4</text></g>`,
    },
    slack: {
      note: "The Tidebreaker, three gates open, depth over the sill one knee.",
      // Sperrwerk mit drei offenen Toren, vom Festland bis Nobody’s Rock
      draw: (x, y) =>
        `<path class="line snake" d="M${x + 32} ${y - 84}v18m0 16v18m0 16v18m0 16v18"/><path class="line" d="${[-58, -24, 10].map((d) => `M${x + 18} ${y + d}h28m-7-4l7 4-7 4`).join("")}"/>`,
    },
  };
  /** Ohne eigene Zeichnung: gepunkteter Kreis um den Ort. */
  const RING = (x, y) => `<circle class="line dots" cx="${x}" cy="${y}" r="26"/>`;
  const camp = {
    sel: 0,
    /**
     * Ortspunkte [x, y, braucht Land, Länge des Namens]. Der Name steht rechts der Nadel, am Ostrand links (dann
     * negativ); wer damit auf einen anderen geriete, weicht auf die andere Seite aus.
     */
    spots() {
      const l = lib.list.map((m) => {
          const p = Sea.at(m.at);
          return [Math.round(p[0]), Math.round(p[1]), m.wet ? 0 : 1, m.place.length * (m.at[0] > 0.8 ? -1 : 1)];
        }),
        box = ([x, y, , n]) => [x + Math.min(0, n * 9.5) - 16, y - 14, x + Math.max(0, n * 9.5) + 16, y + 34],
        free = (p) =>
          l.every((q) => {
            const [a, b, c, d] = box(p),
              [e, f, g, h] = box(q);
            return q[0] == p[0] || a > g || c < e || b > h || d < f;
          });
      for (const p of l) if (!free(p) && free([p[0], p[1], 0, -p[3]])) p[3] *= -1;
      return l;
    },
    state(i) {
      const l = lib.list;
      return doneOf(l[i].id) ? "done" : !i || doneOf(l[i - 1].id) ? "next" : "shut";
    },
  };
  const PIN = {
    done: (me) =>
      `<svg viewBox="-26 -34 52 52" aria-hidden="true"><path class="shade" d="M0 0L13-7"/><ellipse class="shade f" cx="16" cy="-9" rx="7" ry="4.500" transform="rotate(-28 16 -9)"/><path class="needle" d="M0 0L-3-15"/><circle class="head p${me}" cx="-4" cy="-20" r="7"/><circle class="shine" cx="-6.200" cy="-22.400" r="2"/></svg>`,
    next: () =>
      `<svg viewBox="-26 -34 52 52" aria-hidden="true"><circle class="pulse" r="9"/><path class="shade" d="M0 0L15-8"/><ellipse class="shade f" cx="18" cy="-10" rx="8" ry="5" transform="rotate(-28 18 -10)"/><path class="needle" d="M0 0L-3-16"/><circle class="head now" cx="-4" cy="-21" r="8.500"/><circle class="shine" cx="-6.800" cy="-24" r="2.400"/></svg>`,
    shut: () => `<svg viewBox="-26 -34 52 52" aria-hidden="true"><path class="pencil" d="M-7-6.500L6.500 7M7-7L-6.500 6"/></svg>`,
  };
  /** Stechzirkel von a nach b; das Gelenk liegt auf der Seite, auf der mehr Platz ist. */
  function dividers(a, b) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      d = Math.hypot(dx, dy) || 1,
      L = Math.max(170, d * 0.58),
      k = Math.sqrt(L * L - (d * d) / 4),
      s = dx >= 0 ? 1 : -1, // Gelenk nach oben
      x = (a[0] + b[0]) / 2 + ((dy * k) / d) * s,
      y = (a[1] + b[1]) / 2 - ((dx * k) / d) * s,
      deg = (p) => (Math.atan2(p[1] - y, p[0] - x) * 180) / Math.PI - 90;
    return { x, y, a: deg(a), b: deg(b), k: L / 200 };
  }
  /** Ein Schenkel, 200 lang, Spitze unten; s = 1 oder -1 spiegelt ihn. */
  const LEG = (s) =>
    `<g transform="scale(${s} 1)"><path class="steel" d="M-2.200 128L0 200L3.200 128z"/><path class="brass" d="M-1 4L-3.200 60Q-3.800 100-3 132H4.200Q8 96 9 56L8 4z"/>` +
    `<path class="line" d="M-3 124H5M-3 118H5.500M1 16Q3.500 64 .800 110"/><circle class="line" cx="1.200" cy="112" r="2"/></g>`;
  const KNOB =
    `<path class="brass" d="M-3.500-10L-2.600-30h5.200L3.500-10z"/><path class="line" d="M-3-24H3M-3-20H3M-3.200-16H3.200"/>` +
    `<circle class="brass" r="12"/><circle class="line" r="6.500"/><path class="line" d="M-4 4L4-4"/>`;
  function overlay() {
    const l = lib.list,
      P = camp.spots(),
      n = l.findIndex((m, i) => camp.state(i) != "done"),
      last = n < 0 ? l.length : n;
    let thread = "",
      art = "",
      notes = [];
    for (let i = 0; i < last; i++) {
      const s = STORY[l[i].id] || {};
      art += (s.draw || RING)(P[i][0], P[i][1], (id) => P[l.findIndex((m) => m.id == id)]);
      notes.push(s.note || `${l[i].place}, see ${l[i].n}.`);
      if (!i) continue;
      const [a, b] = [P[i - 1], P[i]];
      thread += `M${a[0]} ${a[1]}Q${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2 + 9} ${b[0]} ${b[1]}`;
    }
    while (notes.join(" ").length > 170) notes.shift(); // der Rand fasst nur die neuesten
    // Alles gewonnen: die Ausgabe ist überholt
    if (n < 0)
      art += `<g class="stale" transform="translate(223 196) rotate(-7)"><path class="line" d="M-118-24h236v48h-236zM-112-18h224v36h-224z"/><text y="10" textLength="198" lengthAdjust="spacingAndGlyphs">SUPERSEDED</text></g>`;
    return (
      `<g class="over story">${art}</g>` +
      `<path class="thread low" d="${thread}" transform="translate(3 4)"/><path class="thread" d="${thread}"/>` +
      `<text class="fix" x="${Sea.B}" y="${Sea.H - 9}">Small corrections: ${notes.length ? esc(notes.join(" ")) : "none yet."}</text>`
    );
  }
  const HOME = [128, 716]; // Penny Quay: hier beginnt der Kurs
  function place() {
    const P = camp.spots(),
      i = camp.sel,
      z = dividers(i ? P[i - 1] : HOME, P[i]);
    const set = (q, t) => ($(q).style.transform = t);
    for (const [q, dx, dy] of [[".zirkel.shadow", 9, 12], [".zirkel.real", 0, 0]]) {
      set(q, `translate(${(z.x + dx).toFixed(1)}px, ${(z.y + dy).toFixed(1)}px)`);
      set(q + " .leg1", `rotate(${z.a.toFixed(2)}deg) scale(${z.k.toFixed(3)})`);
      set(q + " .leg2", `rotate(${z.b.toFixed(2)}deg) scale(${z.k.toFixed(3)})`);
    }
    $(".m-zirkel").style.visibility = camp.state(i) == "shut" ? "hidden" : "";
  }
  function slip(i) {
    const m = lib.list[i],
      st = camp.state(i),
      d = doneOf(m.id);
    if (st == "shut")
      return `<h2>Sealed</h2><p>These orders are opened when ${esc(lib.list[i - 1].n)} is done.</p>`;
    const go = `<button class="bt${$(".m-kept") ? "" : " main"}" data-do="orders" data-k="orders" data-s="page">${d ? "Read the orders again" : "Open the orders"}</button>`,
      film = `<button class="bt" data-do="film" data-k="film" data-s="page" aria-label="Film: watch the opening">${ic("play")}Film</button>`; // was vor der ersten Mission geschah
    return (
      `<p class="m-place">${esc(m.place)}${m.me == 2 ? ", for the Pact" : ""}</p><h2>${esc(m.n)}</h2><p class="m-lead">${esc(m.d)}</p>` +
      medals(m, d) +
      `<p class="dim">${d ? `Done ${d.n == 1 ? "once" : d.n == 2 ? "twice" : word(d.n) + " times"}, best in ${pl(d.rounds, "round")}.` : `Against ${esc(who(m.co[2 - m.me]).n)}.`}</p>` +
      `<div class="m-begin">${go}${i || !lib.film ? "" : film}</div>`
    );
  }
  const medals = (m, d, now) =>
    `<ul class="m-medals">${m.medals
      .map((t, k) => {
        const on = d && d.medals[k];
        return `<li class="${on ? "on" : ""}${now && now[k] ? " new" : ""}">${medal(k, on)}<span>${esc(t)}<i class="sr">${on ? " (earned)" : " (not yet)"}</i></span></li>`;
      })
      .join("")}</ul>`;
  /** Orden Nummer k (0 Auftrag, 1 Tempo, 2 Zusatz) als Bild. */
  function medal(k, on) {
    const a = lib.art && lib.art.medal && lib.art.medal(["gold", "silver", "bronze"][k], !!on);
    return `<span class="m-medal" aria-hidden="true">${a || `<svg viewBox="0 0 32 40"><path d="M9 1h14l-3 15h-8z" class="r"/><circle cx="16" cy="26" r="10.500"/><path d="M16 19.500l2 4.300 4.600.500-3.400 3.200.900 4.600-4.100-2.300-4.100 2.300.900-4.600-3.400-3.200 4.600-.500z" class="s"/></svg>`}</span>`;
  }
  function pick(i, quiet) {
    if (i < 0 || i >= lib.list.length) return;
    camp.sel = i;
    $$(".m-pin").forEach((b, n) => b.setAttribute("aria-pressed", n == i));
    place();
    const s = $(".m-slip");
    s.innerHTML = slip(i);
    if (!quiet) s.classList.remove("m-fresh"), void s.offsetWidth, s.classList.add("m-fresh");
    look(!quiet);
  }
  /** Schiebt den Ausschnitt so, dass die gewählte Nadel samt Zirkel in der Mitte liegt (kleine Bildschirme). */
  function look(smooth) {
    const c = $(".m-chart"),
      b = $(".m-blatt");
    if (!c || (c.scrollWidth <= c.clientWidth + 1 && c.scrollHeight <= c.clientHeight + 1)) return;
    const P = camp.spots(),
      p = P[camp.sel],
      o = camp.sel ? P[camp.sel - 1] : HOME,
      k = b.clientWidth / Sea.W;
    c.scrollTo({
      left: mix(o[0], p[0], 0.62) * k - c.clientWidth / 2,
      top: (mix(o[1], p[1], 0.62) - 20) * k - c.clientHeight / 2,
      behavior: smooth && !calm() ? "smooth" : "auto",
    });
  }
  PAGES.campaign = {
    label: "Campaign",
    up: "title",
    html(arg) {
      const l = lib.list,
        n = l.filter((m) => doneOf(m.id)).length,
        got = l.reduce((a, m) => a + medalsOf(m.id), 0),
        on = kept("camp"),
        P = camp.spots();
      const at = l.findIndex((m) => m.id == arg),
        nx = l.findIndex((m) => !doneOf(m.id));
      camp.sel = at >= 0 ? at : nx >= 0 ? nx : l.length - 1;
      const zirkel = (c) => `<g class="zirkel ${c}"><g class="leg1">${LEG(1)}</g><g class="leg2">${LEG(-1)}</g>${KNOB}</g>`;
      const pins = l
        .map((m, i) => {
          const st = camp.state(i),
            [x, y] = P[i],
            d = doneOf(m.id);
          return (
            `<button class="m-pin ${st}${P[i][3] < 0 ? " left" : ""}" style="left:${(x / Sea.W) * 100}%;top:${(y / Sea.H) * 100}%" data-do="pin" data-k="${m.id}" data-i="${i}"` +
            `${st == "shut" ? ' aria-disabled="true"' : ""} aria-label="${st == "shut" ? "Sealed orders" : `${esc(m.n)}, ${esc(m.place)}${d ? `, done, ${medalsOf(m.id)} of 3 medals` : ", next"}`}">` +
            PIN[st](m.me) +
            (st == "shut" ? "" : `<span>${esc(m.place)}${d ? `<i>${d.medals.map((x) => `<b class="${x ? "on" : ""}"></b>`).join("")}</i>` : ""}</span>`) +
            "</button>"
          );
        })
        .join("");
      return (
        `<div class="m-desk m-camp"><div class="m-chart" tabindex="-1"><div class="m-blatt"><svg class="m-sea" viewBox="0 0 ${Sea.W} ${Sea.H}" role="img" aria-label="Chart of the Meridian Strait with the course so far">` +
        `<defs><clipPath id="m-clip"><path d="M${Sea.B} ${Sea.B}H${Sea.W - Sea.B}V${Sea.y1}H${Sea.B}z"/></clipPath></defs>${Sea.base(P)}${overlay()}` +
        `</svg><div class="m-pins">${pins}</div><svg class="m-zirkel" viewBox="0 0 ${Sea.W} ${Sea.H}" aria-hidden="true">${zirkel("shadow")}${zirkel("real")}</svg></div></div>` +
        `<div class="m-side"><header class="m-head${on ? " m-has" : ""}">${upTo("Title")}<h1>Campaign</h1>` +
        `<p>${n ? `${cap(word(n))} of ${word(l.length)} missions, ${got} of ${l.length * 3} medals.` : `${cap(word(l.length))} orders in sealed envelopes. Open the first.`}</p>${on}</header>` +
        `<article class="m-slip sheet" aria-live="polite"></article></div></div>`
      );
    },
    ready() {
      pick(camp.sel, true);
      // Wartet eine Mission, steht der Fokus auf „Continue“, sonst auf der gewählten Nadel
      const b = !$(".m-kept") && $$(".m-pin")[camp.sel];
      b && b.setAttribute("data-first", "");
    },
    on: {
      back: () => back(),
      resume: (b) => carryOn(b.dataset.v),
      pin: (b) => pick(+b.dataset.i),
      orders: () => open("mission", lib.list[camp.sel].id),
      film: () => (lib.film ? lib.app.film() : open("campaign")),
    },
    keys(k) {
      // Auf der Karte führen links/rechts von Mission zu Mission, Enter öffnet den Befehl der gewählten
      const b = document.activeElement;
      if (!b || !b.classList.contains("m-pin")) return false;
      const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[k];
      if (k == "Enter" && b.getAttribute("aria-pressed") == "true") return say("page"), open("mission", lib.list[camp.sel].id), true;
      if (!d) return false;
      const i = +b.dataset.i + d,
        t = $$(".m-pin")[i];
      if (!t || camp.state(i) == "shut") return d > 0 ? ($("[data-k=orders]") || b).focus() : say("deny"), true;
      t.focus({ preventScroll: true });
      say("select");
      pick(i);
      return true;
    },
    resize: () => look(false),
  };

  // ---------- Bausteine: Fotos, Gespräch, Kartenblatt, Tidentafel, Auswahl ----------
  const photo = (k, mood, cls = "") =>
    `<span class="m-photo ${cls}" data-f="${who(k).f}" aria-hidden="true">${face(k, mood) || `<b>${esc(who(k).n.split(" ").map((s) => s[0]).join(""))}</b>`}</span>`;
  /** Dialog als Mitschrift: aufeinanderfolgende Sätze einer Person stehen zusammen, der Pakt antwortet von rechts. */
  function talk(l, me = 1) {
    const g = [];
    for (const x of l) {
      const p = g[g.length - 1];
      if (p && p.who == x.who) p.t.push(x.t), (p.mood = x.mood || p.mood);
      else g.push({ who: x.who, t: [x.t], mood: x.mood });
    }
    return `<ol class="m-talk">${g
      .map(
        (x, i) =>
          `<li class="${who(x.who).f && who(x.who).f != me ? "foe" : ""}" style="--i:${i}">${photo(x.who, x.mood)}<div><h3>${esc(who(x.who).n)}</h3>${x.t.map((t) => `<p>${esc(t)}</p>`).join("")}</div></li>`,
      )
      .join("")}</ol>`;
  }
  /** Kartenblatt mit Rahmen; gezeichnet wird in ready() mit chart(). */
  const plan = (cls = "") => `<div class="m-plan ${cls}"><canvas aria-hidden="true"></canvas></div>`;
  /**
   * Zeichnet den Stand S in das Blatt: ab 260 Punkten Breite als gemalte Karte (Gen.paint), schmaler als Seekarte (Mini).
   * o: { lvl: Wasserstand, viewer: verborgene Einheiten auslassen, hi: [{ c, r }] Ziele }
   */
  function chart(S, o = {}, q = ".m-plan canvas") {
    const c = typeof q == "string" ? $(q) : q;
    if (!c || !S) return;
    const b = c.parentNode,
      a = (Hex.X * (S.W + 0.5)) / (1.5 * S.H + 0.5),
      w = Math.floor(Math.min(b.clientWidth - 20, (b.clientHeight - 20) * a)),
      h = Math.floor(w / a),
      lvl = o.lvl || 0;
    if (w < 20) return;
    c.style.width = w + "px";
    c.style.height = h + "px";
    if (w < 260 || !Gen.paint) return Mini.draw(c, S, { ...o, lvl });
    const k = Math.min(2, devicePixelRatio || 1),
      g = c.getContext("2d");
    c.width = w * k;
    c.height = h * k;
    g.scale(k, k);
    const v = Gen.paint(g, { w: S.W, h: S.H, biome: S.biome, T: S.G, U: [] }, 0, 0, w, h, { tide: lvl, frame: 0 });
    // Einheiten wie in Mini: Meridian rund, Cinder als Raute, damit nicht nur die Farbe die Seiten trennt
    for (const u of S.U) {
      if (u.in != null || u.c < 0 || (o.viewer && Rules.hid(S, u, o.viewer))) continue;
      const [x, y] = v.at(u.c, u.r),
        n = v.s * (UN[u.k].big ? 0.74 : 0.5);
      g.beginPath();
      if (u.p == 2) {
        g.moveTo(x, y - n * 1.3);
        g.lineTo(x + n * 1.3, y);
        g.lineTo(x, y + n * 1.3);
        g.lineTo(x - n * 1.3, y);
        g.closePath();
      } else g.arc(x, y, n, 0, 7);
      g.fillStyle = ["#6b2d6e", "#3e9bdc", Save.get("cb") ? "#f0a030" : "#e2523a"][u.p];
      g.lineWidth = Math.max(2, v.s * 0.34);
      g.strokeStyle = "#0a1722";
      g.stroke();
      g.lineWidth = Math.max(1, v.s * 0.16);
      g.strokeStyle = "#fffaf0";
      g.stroke();
      g.fill();
    }
    for (const z of o.hi || []) {
      const [x, y] = v.at(z.c, z.r);
      g.beginPath();
      g.arc(x, y, v.s * 1.7, 0, 7);
      for (const [n, col] of [[0.52, "#fffaf0"], [0.26, "#cf3f29"]]) {
        g.lineWidth = Math.max(n * 8, v.s * n);
        g.strokeStyle = col;
        g.stroke();
      }
    }
  }
  /** Gezeiten der nächsten n Runden als Treppe, wie sie im Tidenkalender steht. */
  function tides(S, n = 24) {
    const W = n * 14,
      y = (v) => 24 - v * 11,
      l = Array.from({ length: n }, (_, i) => Rules.tideAt(S, i + 1));
    let d = `M0 ${y(l[0])}`,
      num = "",
      dark = "";
    l.forEach((v, i) => {
      if (i && v != l[i - 1]) d += `H${i * 14 - 3}C${i * 14 + 1} ${y(l[i - 1])} ${i * 14 - 1} ${y(v)} ${i * 14 + 3} ${y(v)}`;
      if (i % 2 == 0) num += `<text x="${i * 14 + 7}" y="51">${i + 1}</text>`;
      if (Rules.night(S, i + 1)) dark += `M${i * 14} 6h14v34h-14z`;
    });
    d += `H${W}`;
    const runs = [];
    l.forEach((v, i) => (i && v == l[i - 1] ? runs[runs.length - 1].n++ : runs.push({ v, n: 1, i })));
    const say = runs.slice(0, 5).map((r) => `${TIDEN[r.v].toLowerCase()} for ${r.n} from round ${r.i + 1}`).join(", ");
    return (
      `<svg class="m-tides" viewBox="0 0 ${W} 54" role="img" aria-label="Tide table: ${say}"><path class="dark" d="${dark}"/><path class="wet" d="${d}V40H0z"/>` +
      `<path class="line" d="${d}"/><path class="base" d="M0 40H${W}M${l.map((_, i) => `${i * 14} 40v${i % 2 ? 2 : 4}`).join("M")}"/>${num}</svg>`
    );
  }
  const LVL = [
    ["Cadet", "Overlooks threats, forgets units and sometimes the point."],
    ["Officer", "Plays by the book. Now and then something slips past."],
    ["Commander", "Sees what you see and plans around the tide."],
    ["Admiral", "Thinks every round through three times. No extra money."],
  ];
  /** Auswahl aus wenigen Punkten nebeneinander. l = [[wert, text], …]; vier lange brechen auf schmalen Schirmen zwei zu zwei um */
  const radio = (act, l, v, label) =>
    `<div class="m-seg${l.length == 4 && l.map((x) => x[1]).join("").length > 16 ? " pair" : ""}" role="radiogroup" aria-label="${label}">${l
      .map(
        ([k, t]) =>
          `<button role="radio" aria-checked="${k == v}" data-do="${act}" data-v="${k}" data-k="${act}-${k}" data-s="tab" tabindex="${k == v ? 0 : -1}">${t}</button>`,
      )
      .join("")}</div>`;
  const levels = (v) =>
    `${radio("lvl", LVL.map((x, i) => [i + 1, x[0]]), v, "Opponent")}<p class="m-note" aria-live="polite">${LVL[v - 1][1]}</p>`;

  /** Wasserstand der Kartenansicht und Tidentafel darunter; v = gezeigter Stand. */
  const gauge = (S, v) =>
    `<div class="m-level">${radio("lvl-map", [[-1, `${ic("tide-low")}Low`], [0, `${ic("tide-mid")}Mid`], [1, `${ic("tide-high")}High`]], v, "Show the chart at")}${tides(S, 24)}</div>`;

  // ---------- Einsatzbefehl ----------
  let job = null; // { m, S, co, lvl, tide }
  PAGES.mission = {
    label: "Orders",
    up: "campaign",
    upArg: () => job && job.m.id,
    html(id) {
      const m = lib.list.find((x) => x.id == id) || nextUp() || lib.list[0],
        { M, opt } = m.make(Save.prof.camp.flags),
        own = m.co[m.me - 1],
        pick = Array.isArray(own) ? own : m.pick || [];
      job = { m, S: Sim.create(M, opt), co: pick[0] || null, pick, lvl: m.lvl || 2, tide: 0 };
      const obj = ((opt.mis && opt.mis.obj) || []).filter((o) => o.st != "hidden");
      return (
        `<div class="m-desk m-orders">${upTo("Chart", "m-up")}` +
        `<article class="m-folder sheet"><section class="m-leaf scroll" tabindex="0" aria-label="Briefing"><header><h1>${esc(m.n)}</h1><p class="m-lead">${esc(m.place)}. ${esc(m.d)}</p></header>${talk(m.brief, m.me)}</section>` +
        `<section class="m-leaf scroll" tabindex="0" aria-label="Chart, objectives and medals">${plan()}<div class="m-water">${water()}</div>` +
        `<h2>Objectives</h2><ul class="m-tasks">${obj.map((o) => `<li>${esc(o.t)}${o.of > 1 ? ` <span class="dim">(${o.of})</span>` : ""}${o.main ? "" : ` <span class="dim">if you can</span>`}</li>`).join("")}</ul>` +
        (pick.length > 1 ? `<h2>Commander</h2><div class="m-picks">${choice()}</div>` : "") +
        `<h2>Medals <span class="dim">kept from every attempt</span></h2>${medals(m, doneOf(m.id))}</section><div class="m-base"><div class="m-foe"><h2>Opponent</h2><div class="m-lvl">${levels(job.lvl)}</div></div>` +
        `<footer><button class="bt main" data-do="start" data-k="start" data-s="confirm" data-first>Start the mission</button></footer></div></article></div>`
      );
    },
    ready: () => PAGES.mission.resize(),
    resize() {
      const z = (job.S.mis && job.S.mis.zones) || [];
      chart(job.S, { viewer: job.m.me, lvl: job.tide, hi: z.flatMap((q) => q.hex.slice(0, 1).map(([c, r]) => ({ c, r }))) });
    },
    on: {
      back: () => back(),
      "lvl-map"(b) {
        job.tide = +b.dataset.v;
        fill(".m-water", water());
        PAGES.mission.resize();
      },
      lvl(b) {
        job.lvl = +b.dataset.v;
        fill(".m-lvl", levels(job.lvl));
      },
      co(b) {
        job.co = b.dataset.v;
        fill(".m-picks", choice());
      },
      start() {
        const o = { lvl: job.lvl };
        if (job.co) o.co = job.co;
        spare("camp", () => lib.app.mission(job.m.id, o));
      },
    },
  };
  const water = () => (job.S.tide.on ? gauge(job.S, job.tide) : `<p class="dim">The sea stays where it is.</p>`),
    choice = () =>
    `<div class="m-faces" role="radiogroup" aria-label="Commander">${job.pick
      .map(
        (k) =>
          `<button role="radio" aria-checked="${k == job.co}" tabindex="${k == job.co ? 0 : -1}" data-do="co" data-v="${k}" data-k="co-${k}" data-s="tab">${photo(k, k == job.co ? "grin" : "calm")}<b>${esc(CO[k].n)}</b><span>${esc(CO[k].pd)}</span></button>`,
      )
      .join("")}</div>`;

  // ---------- Gefecht zusammenstellen (Skirmish, Two players, Online) ----------
  // G ist die ganze Wahl; Regeln stehen nur darin, wenn sie von der Karte abweichen. Save.prof.last merkt sie sich.
  let G = null,
    board = null; // { id, M, S } die gezeigte Karte, fertig zum Zeichnen
  /** Siegbedingung eines Gefechts in einem Satz; o wie S.opt. Dieselben Worte stehen im Aufbau und in der Pause. */
  const stakes = (o) =>
      o.mode == "domination"
        ? `Every radar station you hold scores ${SIGNAL} points each time both sides have moved. First to ${num(o.goal)} wins. Headquarters still count.`
        : "Take the enemy headquarters, or leave them with no units and no way to build any.",
    overtime = (o) => `After round ${num(o.limit)} the ${o.mode == "domination" ? "side with more points" : "stronger side"} wins.`;
  const YES = [[1, "On"], [0, "Off"]],
    num0 = (l, f = num) => l.map((n) => [n, n ? f(n) : "None"]);
  // k: Name in opt · n: Beschriftung · o: Werte · d(wert, alle): Erklärung · if: nur unter dieser Bedingung
  const RULE = [
    {
      k: "mode",
      n: "Victory",
      o: [["conquest", "Conquest"], ["domination", "Domination"]],
      d: (v, r) => stakes(r),
    },
    { k: "goal", n: "Points to win", o: num0([30, 60, 80, 100, 150]), if: (r) => r.mode == "domination", d: () => "Points from radar stations that end the game." },
    { k: "fund", n: "Starting money", o: num0([0, 150, 300, 400, 500, 600, 700, 900, 1500, 3000]), d: () => "What each side can spend in its first building round." },
    { k: "limit", n: "Round limit", o: num0([0, 16, 24, 32, 40, 48, 64]), d: (v, r) => (v ? overtime(r) : "It ends when somebody loses.") },
    {
      k: "fog",
      n: "Fog of war",
      o: YES,
      d: (v) => (v ? `You only see what your own people see. ${G.mode == "hot" ? "On one screen, that is a matter of honour." : "Ambushes hurt."}` : "Everybody sees everything, except submarines."),
    },
    { k: "tide", n: "Tides", o: YES, d: (v) => (v ? "The sea keeps its timetable. So should you." : "The sea stays at mid tide. Simpler, and a little sad.") },
    { k: "wx", n: "Weather", o: YES, d: (v) => (v ? "Rain, storms and fog, with a forecast." : "Clear skies all day.") },
    { k: "dawn", n: "Starts at", o: [[0, "Morning"], [5, "Afternoon"], [8, "Dusk"], [10, "Night"]], d: (v) => (v == 10 ? "Units see one hex less in the dark." : `A day lasts ${DAY} rounds. ${NIGHT[1] - NIGHT[0]} of them are dark.`) },
    { k: "drops", n: "Supply drops", o: YES, d: (v) => (v ? "Crates come down by parachute. Most of them are good news." : "Nothing falls from the sky except shells.") },
    { k: "wild", n: "Leviathan", o: YES, if: () => deep() >= 14, d: (v) => (v ? "Something large lives in the deep water. It takes no sides." : "The deep water is only water.") },
  ];
  const BASE = { mode: "conquest", goal: 60, limit: 0, fog: 0, tide: 1, wx: 1, dawn: 0, drops: 1, wild: 0 };
  const deep = () => (board ? board.M.T.filter((t) => t.t == "d").length : 0);
  /** Vorgabe der gewählten Karte für alle Regeln. */
  function std() {
    const o = (board && board.opt) || {};
    return { ...BASE, fund: START.fund, ...o, ...(o.fund ? { fund: o.fund[0] } : {}) };
  }
  const rules = () => ({ ...std(), ...G.rule });
  /** Werte einer Regel; bringt die Karte einen eigenen Wert mit, steht er mit in der Reihe. */
  function vals(q) {
    const v = std()[q.k];
    if (q.o.some((x) => x[0] === v) || typeof v != "number") return q.o;
    return [...q.o, [v, num(v)]].sort((a, b) => a[0] - b[0]);
  }
  const seed = () => Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 2500);
  const isRnd = () => G.map == "rnd";

  function load() {
    const id = isRnd() ? Gen.code(G.rnd) : G.map;
    if (board && board.id == id) return;
    const e = isRnd() ? null : Gen.list.find((m) => m.id == id),
      M = e ? e.make() : Gen.make(G.rnd),
      // Gen.list trägt Name und Beschreibung, Zufallskarten bringen sie selbst mit
      n = e ? e.n : M.n;
    board = { id, M, n, d: e ? e.d : M.d, opt: (e ? e.opt : M.opt) || {}, biome: M.biome };
    board.S = Sim.create(M, { ...board.opt, seed: 1 });
  }
  /** Letzte Wahl oder eine, mit der man sofort loslegen kann: beim allerersten Gefecht die kleinste Karte. */
  function recall(mode) {
    const l = Save.prof.last || {},
      ok = l.map == "rnd" || Gen.list.some((m) => m.id == l.map),
      first = !Save.prof.last && !Object.keys(Save.prof.best).length;
    G = {
      mode,
      map: ok ? l.map : first ? "tea" : "k1",
      rnd: { type: "strait", size: "small", biome: "temperate", seed: seed(), ...(l.rnd || {}) },
      me: l.me == 2 ? 2 : 1,
      co: Array.isArray(l.co) && l.co.every((k) => CO[k]) ? [...l.co] : ["holt", "stahl"],
      lvl: l.lvl >= 1 && l.lvl <= 4 ? l.lvl : 1,
      rule: { ...(l.rule || {}) },
      tide: 0,
      note: "",
    };
    // Ein alter Stand kann Werte tragen, die es nicht mehr gibt
    try {
      G.rnd = Gen.parse(Gen.code(G.rnd));
    } catch (x) {
      G.rnd = null;
    }
    G.rnd = G.rnd || { type: "strait", size: "small", biome: "temperate", seed: seed() };
    load();
  }
  function keep() {
    const { map, rnd, me, co, lvl, rule } = G;
    Save.prof.last = { map, rnd, me, co, lvl, rule, mode: G.mode };
    Save.store();
  }
  /** Angaben für App.play. */
  function setup() {
    const s = std(),
      r = rules(),
      opt = { ...board.opt, co: [...G.co] };
    for (const q of RULE) {
      if (q.if && !q.if(r)) continue;
      if (r[q.k] === s[q.k] && !(q.k in board.opt)) continue;
      opt[q.k] = q.k == "fund" ? [r.fund, r.fund] : r[q.k];
    }
    if (G.mode != "ai") delete opt.lvl;
    return { mode: G.mode, map: board.id, opt, me: G.mode == "hot" ? 1 : G.me, lvl: G.lvl, name: board.n };
  }

  // ---- Linke Spalte: Verzeichnis der Karten ----
  function index() {
    const row = (k, n, d) =>
      `<button role="radio" aria-checked="${k == G.map}" tabindex="${k == G.map ? 0 : -1}" data-do="map" data-v="${k}" data-k="map-${k}" data-s="page"><b>${esc(n)}</b><span>${d}</span></button>`;
    return (
      row("rnd", "Uncharted", "drawn for you") +
      Gen.list
        .map((m) => {
          const b = Save.prof.best[m.id];
          return row(m.id, m.n, b && G.mode == "ai" ? `<i title="Won in ${num(b.rounds)} rounds against ${(LVL[b.lvl - 1] || LVL[0])[0]}">${ic("star")}${num(b.rounds)}</i>` : `${m.w} × ${m.h}`);
        })
        .join("")
    );
  }
  // ---- Mitte: Kartenblatt mit Beschreibung und Bedingungen ----
  function facts() {
    const T = board.M.T,
      n = (k) => T.filter((t) => t.t == k).length,
      u = board.S.U.filter((x) => x.p == 1).length,
      l = [["c", "city", "cities"], ["F", "factory", "factories"], ["P", "harbour"], ["A", "airfield"], ["L", "radar station"], ["O", "oil rig"], ["R", "ruin"]]
        .filter(([k]) => n(k))
        .map(([k, a, b]) => pl(n(k), a, b));
    return `${BIOME[board.biome].n}, ${board.M.w} × ${board.M.h}. ${l.length > 1 ? l.slice(0, -1).join(", ") + " and " + l[l.length - 1] : l.join("")}. ${u ? `Each side starts with ${pl(u, "unit")}.` : "You start with nothing but money."}`;
  }
  const step = (k, label, text, was, i, n) =>
    `<div class="m-rule${was ? " off" : ""}"><span id="r-${k}">${label}</span><div class="m-step"><button data-do="step" data-v="${k}" data-d="-1" data-s="tick" tabindex="-1" aria-hidden="true">${ic("back") || "‹"}</button>` +
    `<b role="spinbutton" tabindex="0" data-step="${k}" data-k="s-${k}" aria-labelledby="r-${k}" aria-valuenow="${i}" aria-valuemin="0" aria-valuemax="${n - 1}" aria-valuetext="${esc(text)}">${was ? `<s>${esc(was)}</s> ` : ""}${esc(text)}</b>` +
    `<button data-do="step" data-v="${k}" data-d="1" data-s="tick" tabindex="-1" aria-hidden="true">${ic("next") || "›"}</button></div></div>`;
  function terms() {
    const r = rules(),
      s = std(),
      name = (q, v) => (vals(q).find((x) => x[0] === v) || [0, String(v)])[1];
    // „Points to win“ gibt es nur mit „Domination“. Sein Feld bleibt sonst leer, damit beim Umschalten nichts unter dem Zeiger wandert
    return RULE.map((q) =>
      q.if && !q.if(r)
        ? q.k == "goal"
          ? `<div class="m-rule m-void"></div>`
          : ""
        : step(q.k, q.n, name(q, r[q.k]), r[q.k] !== s[q.k] ? name(q, s[q.k]) : "", Math.max(0, vals(q).findIndex((x) => x[0] === r[q.k])), vals(q).length)
    ).join("");
  }
  const RND = [
    ["type", "Shape", () => Object.keys(Gen.TYPES).map((k) => [k, Gen.TYPES[k].n])],
    ["size", "Size", () => Object.keys(Gen.SIZES).map((k) => [k, `${Gen.SIZES[k].n}, ${Gen.SIZES[k].w} × ${Gen.SIZES[k].h}`])],
    ["biome", "Landscape", () => Object.keys(BIOME).map((k) => [k, BIOME[k].n])],
  ];
  const dice = () =>
    `<div class="m-dice"><div class="m-terms">${RND.map(([k, n, l]) => {
      const o = l(),
        i = o.findIndex((x) => x[0] == G.rnd[k]);
      return step("rnd." + k, n, o[i][1], "", i, o.length);
    }).join("")}</div><div class="m-code"><label for="m-code">Chart code</label><input id="m-code" data-k="code" value="${board.id}" maxlength="14" spellcheck="false" autocomplete="off" autocapitalize="characters">` +
    `<button class="bt" data-do="copy" data-k="copy">${ic("copy")}Copy</button><button class="bt" data-do="roll" data-k="roll" data-s="page">${ic("rotate")}Draw another</button></div></div>`;
  const about = () =>
    `<div><h2>${esc(board.n)}</h2><p class="m-lead">${esc(board.d)}</p>${isRnd() ? `<p class="dim">${facts()}</p>` : ""}</div>${isRnd() ? dice() : `<p class="dim">${facts()}</p>`}`;
  /** Erklärt die zuletzt verstellte Regel; sonst, worum es geht, und erst danach, was auf der Karte steht. */
  function hint() {
    const r = rules(),
      s = std(),
      q = RULE.find((x) => x.k == G.note && (!x.if || x.if(r))),
      n = RULE.filter((x) => r[x.k] !== s[x.k] && (!x.if || x.if(r))).length,
      rest = n ? `${cap(word(n))} ${n == 1 ? "rule differs" : "rules differ"} from the printed ones.` : "Printed rules for this chart. Change what you like.";
    return `<p aria-live="polite">${q ? q.d(r[q.k], r) : `${stakes(r)} <span class="dim">${rest}</span>`}</p>${n ? `<button class="m-link" data-do="reset" data-k="reset" data-s="page">Back to the printed rules</button>` : ""}`;
  }
  // ---- Rechte Spalte: Seiten und Kommandeure ----
  const emblem = (p) => `<span class="m-emblem" data-f="${p}" aria-hidden="true">${(lib.art && lib.art.emblem && lib.art.emblem(p)) || ""}</span>`;
  const ROLE = { M: "when you move", A: "when you strike", "*": "any round" };
  function officer(i, big) {
    const k = G.co[i],
      c = CO[k],
      p = i + 1,
      mine = G.mode == "hot" || p == G.me,
      t = G.mode == "hot" ? `Player ${p}` : mine ? "You" : G.mode == "net" ? "Your friend" : "Opponent";
    return (
      `<article class="m-co${big ? " big" : ""}"><button class="m-swap" data-do="cast" data-v="${i}" data-k="cast-${i}" data-s="open" aria-label="${t}: ${esc(c.n)}. Choose another commander">${photo(k, mine ? "calm" : "grim")}</button>` +
      `<div><p class="m-side-of">${emblem(p)}${t}, ${FACTION[p].n}</p><h3>${esc(c.n)}</h3><p>${esc(c.pd)}</p></div>` +
      (G.mode == "hot" ? hand(p) : "") +
      (big ? `<ul class="m-powers">${c.pw.map((w) => `<li><b>${esc(w.n)}</b><i class="num">${w.c}</i><span>${esc(w.d)}</span></li>`).join("")}</ul>` : "") +
      `</article>`
    );
  }
  const kbd = (l) => l.map((k) => lib.split.kbd(k)).join("");
  /** Zu zweit: welche Hälfte des Schirms und der Tastatur Spieler p bekommt. */
  function hand(p) {
    const k = lib.split && lib.split.caps(p);
    return k ? `<p class="m-hand-of"><span>${p == 1 ? "Left" : "Right"} half</span><span>${kbd([k.up, k.left, k.down, k.right])}</span><span>${kbd([k.go])}</span></p>` : "";
  }
  /** Ohne Tastatur geht es zu zweit nur mit zwei Geräten. Ob eine da ist, verrät kein Browser; ein Touchschirm ohne Maus lässt es ahnen. */
  const bare = () =>
    `<p class="m-bare">${ic("warn")}<span>The two of you share one keyboard. Without one, take a device each and play <button class="m-link" data-do="online" data-k="online">Online</button>.</span></p>`;
  function sides() {
    const hot = G.mode == "hot",
      me = hot ? 0 : G.me - 1;
    return (
      (hot
        ? ""
        : radio("me", [[1, "Meridian moves first"], [2, "Cinder strikes first"]], G.me, "Your side")) +
      (hot ? officer(0, true) + officer(1, true) : officer(me, true) + officer(1 - me, false)) +
      (G.mode == "ai" ? `<div class="m-lvl">${levels(G.lvl)}</div>` : "")
    );
  }
  const GO = { ai: "Start", hot: "Start", net: "Write the invitation" };
  function draft(name, up) {
    const on = kept(G.mode), // wartet schon eine, ist „Continue“ der Hauptknopf
      lone = G.mode == "hot" && touch();
    return (
      `<div class="m-desk m-setup${lone ? " m-lone" : ""}"><header class="m-bar">${upTo(up)}<h1>${name}</h1>${on}</header>${lone ? bare() : ""}` +
      `<div class="m-index scroll" role="radiogroup" aria-label="Charts">${index()}</div>` +
      `<article class="m-table sheet scroll"><div class="m-view">${plan("big")}<div class="m-water">${levelBar()}</div></div><div class="m-about">${about()}</div>` +
      `<div class="m-terms m-rules">${terms()}</div><div class="m-hint">${hint()}</div></article>` +
      `<aside class="m-cast scroll">${sides()}</aside><footer class="m-go"><button class="bt${on ? "" : " main"}" data-do="start" data-k="start" data-s="confirm" data-first>${GO[G.mode]}<span>${esc(board.n)}</span></button></footer></div>`
    );
  }
  /** Wasserstand der Vorschau und Tidentafel der Karte. */
  const levelBar = () =>
    rules().tide
      ? gauge(tideS(), G.tide)
      : `<p class="dim">The sea stays where it is.</p>`;
  const tideS = () => ({ ...board.S, dawn: rules().dawn });
  /** Zeichnet alles neu, was von der Karte oder den Regeln abhängt. what: "map" | "rule" | "cast" */
  function redraw(what) {
    keep();
    if (what == "map") {
      load();
      G.note = "";
      if (isRnd()) $$(".m-index [aria-checked]").forEach((b) => check(b, b.dataset.v == "rnd"));
      fill(".m-about", about());
      wire();
      $(".m-go span").textContent = board.n;
      const c = $(".m-plan");
      c.classList.remove("m-fresh");
      void c.offsetWidth;
      c.classList.add("m-fresh");
    }
    if (what != "cast") {
      fill(".m-rules", terms());
      fill(".m-hint", hint());
      fill(".m-water", levelBar());
      show();
    } else fill(".m-cast", sides());
  }
  const check = (b, on) => (b.setAttribute("aria-checked", on), (b.tabIndex = on ? 0 : -1));
  /** Rollt das Verzeichnis, bis die gewählte Karte ganz zu sehen ist. */
  const seek = (block, smooth) => bring($('.m-index [aria-checked="true"]'), block, smooth);
  const show = () => chart(board.S, { lvl: rules().tide ? G.tide : 0 });
  function turn(k, d) {
    if (k.startsWith("rnd.")) {
      const [, , f] = RND.find((x) => "rnd." + x[0] == k),
        o = f(),
        q = k.slice(4),
        i = o.findIndex((x) => x[0] == G.rnd[q]);
      G.rnd[q] = o[(i + d + o.length) % o.length][0];
      return redraw("map");
    }
    const q = RULE.find((x) => x.k == k),
      o = vals(q),
      i = o.findIndex((x) => x[0] === rules()[k]),
      v = o[(i + d + o.length) % o.length][0];
    if (v === std()[k]) delete G.rule[k];
    else G.rule[k] = v;
    G.note = k;
    redraw("rule");
  }
  /** Personalakten: alle Kommandeure mit Wirkung und Befehlen. */
  function cast(i) {
    const other = G.co[1 - i],
      l = Object.keys(CO).sort((a, b) => (CO[a].f != i + 1) - (CO[b].f != i + 1));
    sheet(
      `<header class="m-bar"><h2>${G.mode == "hot" ? `Player ${i + 1}` : i + 1 == G.me ? "Your commander" : "Their commander"}</h2><button class="bt icon" data-do="shut" data-s="close" aria-label="Close">${ic("cross") || "×"}</button></header>` +
        `<div class="m-files" role="radiogroup" aria-label="Commanders">${l
          .map(
            (k) =>
              `<button role="radio" aria-checked="${k == G.co[i]}" data-do="take" data-v="${k}" data-s="confirm"${k == G.co[i] ? " data-first" : ""}>${photo(k, k == G.co[i] ? "grin" : "calm")}<span class="m-file"><b>${esc(CO[k].n)}</b><i>${esc(CO[k].rank)}, “${esc(CO[k].t)}”${k == other ? ". Already on the other side" : ""}</i><span>${esc(CO[k].bio)}</span><span class="pas">${esc(CO[k].pd)}</span>` +
              `<span class="pw">${CO[k].pw.map((w) => `<b>${esc(w.n)}</b> ${esc(w.d)}`).join("<br>")}</span></span></button>`,
          )
          .join("")}</div>`,
      {
        label: "Commanders",
        cls: "m-wide",
        on: {
          shut: () => drop(),
          take(b) {
            // Wer schon auf der anderen Seite steht, tauscht den Platz
            if (b.dataset.v == other) G.co[1 - i] = G.co[i];
            G.co[i] = b.dataset.v;
            drop();
            redraw("cast");
            $(`[data-k="cast-${i}"]`).focus();
          },
        },
      },
    );
  }
  const SETUP = {
    ready() {
      show();
      seek("center");
      wire();
    },
    resize: () => (show(), seek("nearest")),
    on: {
      back: () => back(),
      resume: (b) => carryOn(b.dataset.v),
      map(b) {
        G.map = b.dataset.v;
        G.tide = 0;
        $$(".m-index [aria-checked]").forEach((x) => check(x, x === b));
        redraw("map");
        seek("nearest", true);
      },
      "lvl-map"(b) {
        G.tide = +b.dataset.v;
        fill(".m-water", levelBar());
        show();
      },
      step: (b) => turn(b.dataset.v, +b.dataset.d),
      reset() {
        G.rule = {};
        G.note = "";
        redraw("rule");
        $("[data-step]").focus();
      },
      roll() {
        G.rnd.seed = seed();
        redraw("map");
      },
      copy: () => copy(board.id, "Chart code copied."),
      me(b) {
        G.me = +b.dataset.v;
        redraw("cast");
      },
      lvl(b) {
        G.lvl = +b.dataset.v;
        keep();
        fill(".m-lvl", levels(G.lvl));
      },
      cast: (b) => cast(+b.dataset.v),
      online: () => open("online"),
      start() {
        keep();
        if (G.mode == "net") return offer();
        spare(G.mode, () => lib.app.play(setup()));
      },
    },
    keys(k) {
      const e = document.activeElement,
        q = e && e.dataset && e.dataset.step;
      if (!q || !/^Arrow(Left|Right)$|^ $|^Enter$/.test(k)) return false;
      say("tick");
      turn(q, k == "ArrowLeft" ? -1 : 1);
      return true;
    },
  };
  /** Codefeld: gültige Codes ziehen die Karte sofort nach. Jedes neu gezeichnete Feld wird sofort angeschlossen. */
  function wire() {
    const f = $("#m-code");
    if (!f) return;
    f.addEventListener("input", () => {
      const o = Gen.parse(f.value);
      f.setAttribute("aria-invalid", !o);
      if (!o || Gen.code(o) == board.id) return;
      Object.assign(G.rnd, o);
      const a = f.selectionStart;
      redraw("map");
      const n = $("#m-code");
      if (n) n.focus({ preventScroll: true }), n.setSelectionRange(a, a);
    });
    f.addEventListener("focus", () => f.select());
    f.addEventListener("blur", () => f.isConnected && ((f.value = board.id), f.removeAttribute("aria-invalid")));
  }
  PAGES.skirmish = {
    ...SETUP,
    label: "Skirmish",
    up: "title",
    html: () => (recall("ai"), draft("Skirmish", "Title")),
  };
  PAGES.hotseat = {
    ...SETUP,
    label: "Two players",
    up: "title",
    html: () => (recall("hot"), draft("Two players", "Title")),
  };

  // ---------- Online ----------
  // Drei Stände derselben Seite: Eingang (einladen, antworten, laufende Partien) · Aufbau der Partie · versiegelte Einladung
  let post = null; // { step: "" | "guest" | "setup" | "sent", kind, id, code, url, out, text, got }
  const ways = () => (lib.net && lib.net.kinds ? lib.net.kinds() : []),
    nets = () => (Save.nets ? Save.nets() : []);
  /** Woran hängt die Runde einer Fernpartie? mine: an einem selbst, due: kurz fürs Titelbild, t: für die Liste.
      net.sent gehört zu der Runde, deren Befehle schon versiegelt sind; out: Der Brief damit ist hinaus. */
  function turnOf(s) {
    const { kind, sent, got } = s.net;
    if (!sent || sent.rd != s.S.rd) return { mine: 1, due: "Your orders are due", t: `${got ? "Their letter is here. " : ""}Your orders are due.` };
    if (kind == "letter" && !sent.out)
      return { mine: 1, due: "Your letter is due", t: got ? "Your orders are sealed and their letter is here. Send them yours." : "Your orders are sealed. The letter has not gone out yet." };
    return { mine: 0, due: "Waiting for their orders", t: "Your orders are sealed, theirs are due." };
  }
  /** Laufende Fernpartien. */
  function running() {
    const l = nets().sort((a, b) => turnOf(b).mine - turnOf(a).mine); // wo man selbst dran ist, zuerst
    if (!l.length) return "";
    const row = (s, i) => {
      const id = esc(s.net.id),
        n = whereAt(s);
      return (
        `<li><h3>${esc(title(s))}</h3><p>Round ${num(s.S.rd)}, you command ${FACTION[s.me].s}. ${turnOf(s).t}</p><div class="m-row">` +
        `<button class="bt main" data-do="resume" data-v="${id}" data-k="net-${id}" data-s="confirm"${i || post.got ? "" : " data-first"} aria-label="Continue ${n}">Continue</button>` +
        letters(s.net, s.S.rd)
          .map((x, i) => `<button class="bt" data-do="resend" data-v="${id}" data-i="${i}" data-k="mail-${id}-${i}" data-s="" aria-label="Copy the ${x.n}: ${n}">${ic("copy")}Copy the ${x.n}</button>`)
          .join("") +
        `<button class="bt" data-do="scrap" data-v="${id}" data-k="scrap-${id}" data-s="open" aria-label="Delete ${n}">Delete</button></div></li>`
      );
    };
    return `<h2>Games in progress</h2><ul>${l.map(row).join("")}</ul>`;
  }
  /** Einladung und letzter eigener Brief einer Fernpartie, zum erneuten Kopieren: [{ n, code, now }] */
  const letters = (net, rd) => (lib.net && lib.net.mail && net ? lib.net.mail(net, rd) : []);
  function desk() {
    const l = ways(),
      k = l.find((x) => x.id == post.kind) || l.find((x) => x.ok) || {};
    post.kind = k.id;
    return (
      `<div class="m-desk m-online"><header class="m-bar">${upTo("Title")}<h1>Online</h1></header>` +
      // Laufende Partien zuerst: Ihretwegen kommt man meistens, und auf dem Handy läge die Liste sonst unter dem Rand
      `<article class="m-folder sheet"><section class="m-leaf m-running">${running()}</section><section class="m-leaf"><h2>Invite someone</h2>` +
      (l.length
        ? `<div class="m-ways" role="radiogroup" aria-label="How orders travel">${l
            .map(
              (x) =>
                `<button role="radio" aria-checked="${x.id == k.id}" data-do="kind" data-v="${x.id}" data-k="kind-${x.id}" data-s="tab" tabindex="${x.id == k.id ? 0 : -1}"${x.ok ? "" : " disabled"}><b>${esc(x.n)}</b><span>${esc(x.d)}${x.ok ? "" : " Not available in this window."}</span></button>`,
            )
            .join("")}</div>`
        : `<p>This copy of the game cannot reach other people yet.</p>`) +
      `<button class="bt main" data-do="setup" data-k="setup" data-s="page"${k.id ? "" : " disabled"}${post.got ? "" : " data-first"}>Set up a game</button></section>` +
      `<section class="m-leaf"><h2>Open a message</h2><label for="m-in">Paste all of it: an invitation, or orders for a game in progress.</label>` +
      `<textarea id="m-in" rows="4" spellcheck="false" autocomplete="off" autocapitalize="off" data-k="in">${esc(post.text || "")}</textarea><div class="m-got" aria-live="polite">${got()}</div>` +
      (l.some((x) => x.id == "direct" && x.ok) ? `<button class="bt" data-do="direct" data-k="direct" data-s="confirm">Join the open direct game</button>` : "") +
      `</section></article></div>`
    );
  }
  function got() {
    const g = post.got;
    if (!g) return "";
    if (g.err) return `<p class="m-err">${ic("warn")}${esc(g.err)}</p>`;
    if (g.game)
      return `<p>Orders for round ${num(g.rd)} of ${esc(title(g.game))}.</p><button class="bt main" data-do="deliver" data-k="deliver" data-s="confirm">Open the game</button>`;
    const s = g.setup,
      e = Gen.list.find((m) => m.id == s.map),
      o = s.opt || {},
      me = 3 - s.host,
      n = esc(s.name || (e && e.n) || s.map),
      x = [
        o.mode == "domination" && `domination to ${num(+o.goal || BASE.goal)} points`,
        +o.limit > 0 && `${num(o.limit)} rounds at most`,
        o.fog && "fog of war",
        o.tide === 0 && "no tides",
        o.wx === 0 && "clear skies all day",
        o.wild && "a Leviathan",
      ].filter(Boolean),
      d = `${me == 1 ? "You move first, they strike." : "You strike first, they move."}${x.length ? ` ${cap(x.join(", "))}.` : ""}`,
      co = (p) => (o.co && CO[o.co[p - 1]] ? o.co[p - 1] : null);
    if (post.step == "guest")
      return (
        `<div class="m-offer">${plan()}</div><h2>${n}</h2><div class="m-pair">` +
        [me, 3 - me].map((p) => `<figure>${co(p) ? photo(co(p), "calm") : ""}<figcaption>${p == me ? "You" : "They"} command ${co(p) ? `${esc(CO[co(p)].n)}, ` : ""}${FACTION[p].s}</figcaption></figure>`).join("") +
        `</div><p>${d}</p><p>Each round you both seal your orders and swap them by message. Nobody can peek, and nobody has to hurry.</p>`
      );
    return (
      `<div class="m-offer">${plan()}<div><h3>${n}</h3><p>You command the ${FACTION[me].n}${co(me) ? `, ${esc(CO[co(me)].n)}` : ""}. ${d}</p></div></div>` +
      `<button class="bt main" data-do="accept" data-k="accept" data-s="stamp">Accept and start</button>`
    );
  }
  /** Einladung, die jemand über ihren Link geöffnet hat: erst ansehen, dann annehmen. */
  const guest = () =>
    `<div class="m-desk m-online"><header class="m-bar">${upTo("Online")}<h1>You are invited</h1></header>` +
    `<article class="m-letter sheet"><div class="m-got">${got()}</div>` +
    `<div class="m-row"><button class="bt main" data-do="accept" data-k="accept" data-s="stamp" data-first>Accept and start</button><button class="bt" data-do="back" data-k="no" data-s="">Not now</button></div></article></div>`;
  const letter = () =>
    `<div class="m-desk m-online"><header class="m-bar">${upTo("Back")}<h1>Invitation</h1></header>` +
    `<article class="m-letter sheet"><h2>${esc(board.n)} is ready.</h2>` +
    (post.kind == "direct"
      ? `<p class="m-lead">The game is open. Ask your friend to choose Online and join the direct game.</p>`
      : `<p class="m-lead">Send this to one person, over any messenger. They ${/^http/.test(post.url) ? "open the link" : "paste it under Online"}, and you both start planning at once.</p>` +
        `<label for="m-out">Invitation</label><textarea id="m-out" readonly rows="4" spellcheck="false" data-k="out">${esc(post.url || post.code)}</textarea>` +
        `<div class="m-row"><button class="bt" data-do="copy" data-k="copy" data-first>${ic("copy")}Copy the invitation</button>${navigator.share ? `<button class="bt" data-do="share" data-k="share">${ic("share")}Share</button>` : ""}</div>`) +
    `<p>Each round you seal your orders and swap them the same way. Nobody can peek, and nobody has to hurry.</p>` +
    `<button class="bt main" data-do="begin" data-k="begin" data-s="confirm">Plan round 1</button></article></div>`;
  async function offer() {
    try {
      const s = setup(),
        r = await lib.net.host(s, post.kind);
      // Schon jetzt eine angefangene Partie: Die Einladung ist womöglich unterwegs, bevor hier jemand plant
      Object.assign(post, { step: "sent", code: r.code, url: r.url, out: 0, id: lib.app.stash({ ...s, ...lib.net.last.setup }) });
      say("stamp");
      swap(letter(), 1);
    } catch (x) {
      say("deny");
      tell(x.message);
    }
  }
  /** Tauscht den Inhalt der offenen Seite gegen ein anderes Blatt. */
  function swap(html, way) {
    turns++;
    cur.el.innerHTML = html;
    const d = cur.el.firstChild;
    d.classList.add(way > 0 ? "m-in" : "m-in-back");
    ready();
    aim();
  }
  /** Eingefügtes prüfen, sobald es nach einem Code aussieht. */
  function read(t) {
    post.text = t;
    if (!t.trim()) post.got = null;
    else
      try {
        const q = lib.net.read(t),
          g = q.kind == "orders" && nets().find((s) => s.net.id == q.id);
        post.got = q.kind == "invite" ? q : g ? { game: g, rd: q.rd } : { err: "These orders belong to a game that is not on this device." };
      } catch (x) {
        post.got = { err: x.message };
      }
    fill(".m-got", got());
    preview();
  }
  function preview() {
    const s = post.got && post.got.setup;
    let M;
    if (!s || !$(".m-offer canvas")) return;
    try {
      M = lib.app && lib.app.mapOf ? lib.app.mapOf(s.map) : (Gen.list.find((m) => m.id == s.map) || { make: () => Gen.make(Gen.parse(s.map)) }).make();
    } catch (x) {
      post.got = { err: "This invitation uses a chart your version doesn’t have." };
      return fill(".m-got", got());
    }
    chart(Mini.of(M), {}, ".m-offer canvas");
  }
  function ready() {
    if (post.step == "setup") return SETUP.ready();
    const f = $("#m-in"),
      o = $("#m-out");
    if (f) f.addEventListener("input", () => read(f.value));
    if (o) {
      o.addEventListener("focus", () => o.select());
      o.addEventListener("copy", () => (post.out = 1));
    }
    if (post.step == "guest") preview();
    else if (post.text) read(post.text);
  }
  PAGES.online = {
    ...SETUP,
    label: "Online",
    up: "title",
    html(arg) {
      recall("net");
      post = { step: "", kind: "letter", text: (arg && arg.code) || "", got: null };
      if (arg && arg.guest)
        try {
          post.got = lib.net.read(post.text);
          post.step = "guest";
          return guest();
        } catch (x) {} // die Meldung zeigt gleich die Eingangsseite
      return desk();
    },
    ready,
    resize: () => (post.step == "setup" ? show() : preview()),
    back() {
      if (!post.step) return false;
      // Eine Einladung, die niemand kopiert hat, gab es nie
      if (post.step == "sent" && !post.out) Save.keepNet(post.id, null);
      if (post.step == "guest") post.text = "";
      post.step = post.step == "sent" ? "setup" : "";
      swap(post.step ? draft("Set up the game", "Online") : desk(), -1);
      say("page");
      return true;
    },
    on: {
      ...SETUP.on,
      kind(b) {
        post.kind = b.dataset.v;
        $$(".m-ways [role=radio]").forEach((x) => check(x, x === b));
      },
      setup() {
        post.step = "setup";
        swap(draft("Set up the game", "Online"), 1);
      },
      copy() {
        if (post.step != "sent") return SETUP.on.copy();
        post.out = 1;
        copy(post.url || post.code, "Invitation copied.");
      },
      share() {
        const u = post.url || post.code;
        navigator.share({ title: "TideWar", text: `TideWar: ${board.n}`, ...(/^http/.test(u) ? { url: u } : { text: u }) }).then(
          () => (post.out = 1),
          () => {},
        );
      },
      begin: () => lib.app.resume(post.id),
      async accept() {
        try {
          // Dieselbe Einladung ein zweites Mal: Die Partie läuft schon
          const { id } = lib.net.read(post.text);
          if (!id || !lib.app.resume(id)) lib.app.play(await lib.net.join(post.text));
        } catch (x) {
          post.got = { err: x.message };
          fill(".m-got", got());
        }
      },
      deliver: () => lib.app.deliver(post.text),
      resend(b) {
        const s = nets().find((x) => x.net.id == b.dataset.v),
          x = s && letters(s.net, s.S.rd)[+b.dataset.i];
        if (!x) return;
        copy(x.code, `Copied the ${x.n}.`);
        if (!x.now) return;
        s.net.sent.out = 1;
        s.at = Date.now();
        Save.keepNet(s.net.id, s);
      },
      async direct() {
        try {
          lib.app.play(await lib.net.join(""));
        } catch (x) {
          say("deny");
          tell(x.message);
        }
      },
      async scrap(b) {
        const s = nets().find((x) => x.net.id == b.dataset.v);
        if (!s) return;
        const yes = await ask(
          "Delete this game?",
          `${esc(title(s))}, round ${num(s.S.rd)}. It ends on this device only. The other side will keep waiting for your letter, so tell them.`,
          "Delete it",
          "Keep it",
          true,
        );
        if (!yes) return;
        Save.end(s.net.id, "net");
        fill(".m-running", running());
        ($(".m-running button") || $("[data-k=setup]")).focus({ preventScroll: true });
        tell("Deleted.");
      },
    },
  };

  // ---------- Handbuch ----------
  // Alle Zahlen kommen aus data.js oder werden mit Rules auf einem kleinen Brett ausgerechnet.
  const TINT = { ".": "#dcc88f", f: "#dcc88f", m: "#dcc88f", H: "#dcc88f", c: "#dcc88f", b: "#ecdcaa", s: "#aebf93", "~": "#a8ccd6", d: "#dfe8e4" };
  const SX = 26 * Math.sqrt(3); // Feldbreite der gezeichneten Bretter, Radius 26
  const mid = (c, r) => [(c + 0.5 + (r & 1) / 2) * SX, (r * 1.5 + 1) * 26 + 2];
  /** Spielstand aus Geländezeilen ("=" ist Watt), damit Rules darauf rechnen kann. */
  function mini(rows, U, o = {}) {
    const T = rows.flatMap((l, r) => [...l].map((t, c) => ({ c, r, t: t == "=" ? "~" : t, fl: t == "=" ? 1 : 0, o: t == "H" ? 2 : 0 })));
    return Sim.create({ n: "", w: rows[0].length, h: rows.length, T, U: U.map(([k, p, c, r, m]) => ({ k, p, c, r, ...m })) }, { wx: 0, ...o });
  }
  /** Zeichnet ein Brett: Felder als Seekarte, Einheiten mit ihren Bildern, extra = Pfeile und Zahlen. */
  function tableau(rows, U, extra = "", o = {}) {
    const S = mini(rows, U, { tides: { intro: [], loop: [[o.lvl || 0, 40]] } }),
      W = (S.W + 0.5) * SX,
      H = ((S.H - 1) * 1.5 + 2) * 26 + 4,
      hex = (t) => {
        const [x, y] = mid(t.c, t.r),
          e = Rules.eff(S, t),
          p = Array.from({ length: 6 }, (_, i) => `${(x + 25.4 * Math.sin((i * Math.PI) / 3)).toFixed(1)} ${(y - 25.4 * Math.cos((i * Math.PI) / 3)).toFixed(1)}`).join("L");
        let s = `<path d="M${p}z" fill="${TINT[e]}" class="hex"/>`;
        if (t.t == "f") s += `<g fill="#8f9f62"><circle cx="${x - 12}" cy="${y - 8}" r="6"/><circle cx="${x + 12}" cy="${y - 9}" r="6"/><circle cx="${x}" cy="${y - 14}" r="6.500"/></g>`;
        if (t.t == "H") s += `<path d="M${x - 13} ${y - 2}v-13h7v-6h12v6h7v13z" style="fill:var(--q2)" stroke="#0a1722" stroke-width="1.500"/>`;
        return s;
      };
    const units = U.map(([k, p, c, r]) => {
      const [x, y] = mid(c, r);
      return `<canvas class="m-unit" data-unit="${k}" data-side="${p}" width="144" height="144" style="left:${((x / W) * 100).toFixed(2)}%;top:${((y / H) * 100).toFixed(2)}%;width:${((58 / W) * 100).toFixed(2)}%"></canvas>`;
    }).join("");
    return `<div class="m-board" style="aspect-ratio:${W.toFixed(0)}/${H.toFixed(0)}" aria-hidden="true"><svg viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}">${S.G.map(hex).join("")}</svg>${units}<svg class="top" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}">${extra}</svg></div>`;
  }
  const arrow = (l, cls) => {
      const P = l.map((x) => mid(...x)),
        [a, b] = P.slice(-2),
        w = Math.atan2(b[1] - a[1], b[0] - a[0]),
        e = [b[0] - 9 * Math.cos(w), b[1] - 9 * Math.sin(w)],
        u = Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]);
      P[0] = [P[0][0] + 25 * Math.cos(u), P[0][1] + 25 * Math.sin(u)];
      P[P.length - 1] = e;
      return `<path class="way ${cls}" d="M${P.map((p) => p.map((n) => n.toFixed(1)).join(" ")).join("L")}"/><path class="tip ${cls}" transform="translate(${b[0].toFixed(1)} ${b[1].toFixed(1)}) rotate(${((w * 180) / Math.PI).toFixed(1)})" d="M0 0L-12-7V7z"/>`;
    },
    shot = (a, b, cls) => {
      const [x, y] = mid(...a),
        [u, v] = mid(...b),
        w = Math.atan2(v - (Math.min(y, v) - 58), u - (x + u) / 2),
        // Bogen ohne sein erstes Stück, damit er nicht in der Einheit beginnt
        A = [x, y - 14],
        B = [(x + u) / 2, Math.min(y, v) - 58],
        C = [u, v - 16],
        k = 0.17,
        [p, q, r] = [0, 1].map((i) => [mix(mix(A[i], B[i], k), mix(B[i], C[i], k), k), mix(B[i], C[i], k), C[i]]).reduce((l, a) => l.map((m, i) => [...m, a[i]]), [[], [], []]).map((m) => m.map((n) => n.toFixed(1)).join(" "));
      return `<path class="way shot ${cls}" d="M${p}Q${q} ${r}"/><path class="tip ${cls}" transform="translate(${u.toFixed(1)} ${(v - 12).toFixed(1)}) rotate(${((w * 180) / Math.PI).toFixed(1)})" d="M0 0L-12-7V7z"/>`;
    },
    tag = (c, r, t, cls, dy = -24) => {
      const [x, y] = mid(c, r),
        w = String(t).length * 8 + 12;
      return `<g class="tag ${cls}" transform="translate(${x.toFixed(1)} ${(y + dy).toFixed(1)})"><rect x="${-w / 2}" y="-10" width="${w}" height="20" rx="2"/><text y="5">${t}</text></g>`;
    },
    no = (c, r, n, dx = 0, dy = 0) => {
      const [x, y] = mid(c, r);
      return `<g class="no" transform="translate(${x + dx} ${y + dy})"><circle r="9"/><text y="4.500">${n}</text></g>`;
    };
  /** Liste aus [Überschrift, Text, weitere Suchwörter]. */
  const entries = (l) => `<dl class="m-list">${l.map(([a, b, c]) => `<div data-find="${c || ""}"><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>`;
  function plates() {
    const flat = [".......", ".......", "......."],
      wood = [".......", "...f...", "......."],
      duel = [["K", 1, 2, 1], ["T", 2, 3, 1]],
      S = mini(wood, duel),
      f = Rules.fore(S, S.U[0], S.U[1]),
      ring = [["K", 1, 2, 1], ["L", 1, 3, 0], ["T", 1, 3, 2], ["M", 2, 3, 1]],
      R1 = mini(flat, [ring[0], ring[3]]),
      R3 = mini(flat, ring),
      a = Rules.dmg(R1, R1.U[0], R1.U[1]),
      b = Rules.dmg(R3, R3.U[0], R3.U[3]);
    const sea = (lvl, U, x) => tableau([".==.", "b==b", ".~~."], U, x, { lvl });
    const P = [
      [
        "One side moves, the other strikes",
        tableau([".......", "......f", "......."], [["K", 1, 1, 1], ["A", 2, 5, 1]], shot([5, 1], [1, 1], "p2") + no(3, 0, 1, 0, -14) + arrow([[1, 1], [2, 2], [4, 2]], "p1") + no(3, 2, 2, 0, 15)),
        "You both plan in secret. The strikes land first, on whoever stood there. Whatever is left then moves. Next round you swap jobs.",
      ],
      [
        "The sea keeps a timetable",
        `<div class="m-three"><figure>${sea(-1, [["R", 1, 1, 0], ["P", 2, 2, 1]], arrow([[1, 0], [2, 0], [3, 0]], "p1"))}<figcaption>Low tide: the flats are a road. Ships on them are stuck.</figcaption></figure>` +
          `<figure>${sea(0, [["R", 1, 0, 0], ["P", 2, 1, 1]], arrow([[1, 1], [2, 1], [2, 2]], "p2"))}<figcaption>Mid tide: water again. Ships pass.</figcaption></figure>` +
          `<figure>${sea(1, [["T", 1, 0, 1], ["P", 2, 2, 0]], tag(0, 1, "−" + FLOOD, "p1"))}<figcaption>High tide: beaches flood. Wading units can’t fight and lose ${FLOOD} HP in every round you move, even standing still.</figcaption></figure></div>`,
        "The next change is always on the gauge, to the round. Nobody drowns by surprise. They drown by not looking.",
      ],
      [
        "What you read is what you get",
        tableau(wood, duel, tag(3, 1, "−" + f.n, "p2", -30) + tag(2, 1, "−" + f.q, "p1", -30)),
        `There are no dice. This tank does ${f.n} damage and takes ${f.q} in return. The forest is worth ${TR.f.d} points of cover, and that is already in the number. Only an order from their commander can still change it. In fog, so can somebody you can’t see.`,
      ],
      [
        "Stand around them",
        tableau(flat, ring, tag(4.4, 1, `−${a} → −${b}`, "p2", 0)),
        `Every other armed unit of yours next to the target adds ${HIT.flank * 100}% to an attack, for up to ${word(HIT.flankMax)} of them. Aircraft don’t count, and neither does a submarine nobody has heard. Alone this tank does ${a} damage. In company it does ${b}.`,
      ],
      [
        "Somebody has to stand there",
        tableau([".......", "...H...", "......."], [["T", 1, 3, 1]], tag(3, 1, "hold", "p1", -34)),
        "Infantry takes a building by walking in. A headquarters takes longer: the same soldiers must still be standing there when it is your turn to move again. Then the war is over.",
      ],
    ];
    // Was keine Zeichnung braucht: [Überschrift, Text, weitere Suchwörter]. Punkte je Stern und Höchstzahl der Sterne sagt
    // Rules.stars; wer sich wo erholt, steht in Sim (heal)
    const per = Array.from({ length: 99 }, (_, x) => x).find((x) => Rules.stars({ x })),
      top = Rules.stars({ x: 999 });
    const FINE = [
      [
        "Several on one target",
        "Strikes go off in the order you gave them. The moment a target is destroyed, everybody still waiting to shoot at it holds fire: no shot, no return fire, nothing lost. So put the guns nobody can answer first, and keep a unit in reserve in case an enemy order saves the target.",
        "attack order overkill reserve combat fight queue sequence",
      ],
      [
        "Victory",
        `Conquest: take the enemy headquarters, or leave them with no units and no way to build any. Domination: the same, and every radar station you hold scores ${word(SIGNAL)} points each time both sides have moved; first to the target wins. If there is a round limit, whoever has more points or the stronger army when it runs out wins. A mission comes with objectives of its own.`,
        "win lose defeat goal",
      ],
      [
        "Healing and repairs",
        "Units recover at the end of every round. Whoever held still and held fire gets 2 HP back in your headquarters or on your airfield, 1 in your city, factory or radar station. Help reaches the busy as well: 2 HP for land units next to an engineer, for ships in your harbour or next to an oil rig, for aircraft on your airfield, on an oil rig or next to a carrier. Only the best of these counts. The oil rig must not be theirs, and a land unit in the water recovers nothing.",
        "heal repair mend health hp",
      ],
      [
        "Digging in",
        `A land unit that stays put while your side moves digs in: one level a round, up to ${word(DIG.foot)} on foot and ${word(DIG.other)} on wheels or tracks. Every level is a point of defence. One step, and all of it is gone. Hovercraft and mobile bridges don’t dig.`,
      ],
      [
        "Experience",
        `Every ${word(per)} points of damage a unit deals earn it a star, and a kill counts one point extra. A star adds ${HIT.star * 100}% attack and ${HIT.starD} defence. ${cap(word(top))} is the most, and from the third on the unit has a name.`,
        "veteran rank",
      ],
      [
        "Transports",
        `An APC or a Skylifter takes ${word(UN.G.carry.n)} infantry units, a landing ship any ${word(UN.C.carry.n)} land units except a Behemoth or another transport. To board, move a unit onto the transport. Every round goes in this order: everybody boards, then the transport moves, then passengers get off. So give the transport its move first, then choose Unload and a free hex next to where it will stop. Lose the transport, and you lose everyone aboard.`,
        "load loading unloading boarding embark disembark ferry carry carries carrying cargo ashore",
      ],
      [
        "Zones of control",
        "A move ends next to any armed enemy you can see on the ground or at sea. Whoever starts next to two of them has a single movement point. Aircraft fly on regardless.",
      ],
      [
        "What both sides know",
        "Fog hides units. It doesn’t hide who owns a building, which ruins have been searched, or where the supply crates come down.",
      ],
      [
        "Rescue",
        "Some missions ask you to pull Pact squads out of the water. Move any unit next to them, onto dry ground. They leave the battle, and nobody minds.",
        "save swim drown sailor",
      ],
    ];
    return (
      `<ol class="m-plates">${P.map(([h, pic, t], i) => `<li class="${["side", "wide", "", "", "side"][i]}" data-find>${i == 1 ? `<div><h3>${h}</h3><p>${t}</p></div>${pic}` : `${pic}<div><h3>${h}</h3><p>${t}</p></div>`}</li>`).join("")}</ol>` +
      `<section class="m-fine" data-group><h2>The small print</h2>${entries(FINE)}</section>`
    );
  }
  // ---- Einheiten ----
  const KIND = Object.keys(CLS),
    list = (l, w = "and") => (l.length > 1 ? l.slice(0, -1).join(", ") + ` ${w} ` + l[l.length - 1] : l[0] || "");
  // Eigenschaft in data.js oder eine Bedingung, und was dazu im Handbuch steht
  const TRAIT = [
    ["cap", () => "Takes buildings."],
    ["fix", () => "Repairs land units next to it, 2 HP a round."],
    [(d) => d === UN.V, () => "Repairs aircraft next to it, 2 HP a round."],
    ["carry", (d) => `Carries ${word(d.carry.n)} ${d.carry.cl == "i" ? "infantry" : "land"} ${d.carry.n == 1 ? "unit" : "units"}.`],
    ["ind", (d) => (d.mr > 1 ? `Can’t fire at anything closer than ${d.mr} hexes.` : "Fires in an arc, over anything.")],
    ["ag", () => "Against ground targets only at arm’s length."],
    ["big", () => "Takes up two hexes."],
    ["bridge", () => "Parks in shallow water and lets others drive across."],
    ["det", (d) => `Hears submarines ${pl(d.det, "hex", "hexes")} away.`],
    ["spot", () => `Artillery hits ${HIT.spot * 100}% harder within 2 hexes of it.`],
    ["pio", () => "Takes harbours and oil rigs from the water."],
  ];
  const MOVES = { swim: "Swims through shallow water.", hover: "Crosses flats and shallows, never floods.", sub: "Invisible without sonar. Deep water only, shallows at high tide." };
  function unitCard(k) {
    const d = UN[k],
      names = (f) => KIND.filter((_, i) => f(d.at[i])).map((c) => CLS[c]),
      top = Math.max(...d.at),
      good = names((v) => v >= Math.max(6, top - 2)),
      weak = names((v) => v > 0 && v < Math.min(5, top - 1)),
      none = names((v) => !v),
      fear = Object.keys(UN)
        .filter((x) => !UN[x].off && AT(x, k) >= 7)
        .sort((a, b) => AT(b, k) - AT(a, k) || UN[a].c - UN[b].c)
        .slice(0, 3)
        .map((x) => UN[x].n.toLowerCase().replace(/^sam/, "SAM").replace(/^apc/, "APC")),
      say = TRAIT.filter(([f]) => (f.call ? f(d) : d[f])).map(([, f]) => f(d)).concat(MOVES[d.mc] || []);
    const stat = (n, v) => `<div><dt>${n}</dt><dd class="num">${v}</dd></div>`;
    return (
      `<li class="m-entry" data-find="${esc(CLS[d.cl])}" data-u="${k}">${pic(k, 1, 92)}<div><h3>${esc(d.n)}${d.off ? "" : `<span class="num">${num(d.c)}</span>`}</h3>` +
      `<dl class="m-stats">${stat("Move", d.mv)}${stat("Range", d.mr > 1 ? `${d.mr}–${d.r}` : d.r)}${stat("Defence", d.d)}${stat("HP", d.hp)}${stat("Sight", d.vis)}</dl>` +
      (d.armed
        ? `<p>${good.length ? `Good against ${list(good)}.` : ""}${weak.length ? ` Weak against ${list(weak)}.` : ""}${none.length && none.length < 7 ? ` Can’t hit ${list(none, "or")}.` : ""}</p>`
        : "<p>Unarmed.</p>") +
      `${fear.length ? `<p>Fears the ${list(fear)}.</p>` : ""}${say.length ? `<p class="dim">${say.join(" ")}</p>` : ""}` +
      (d.armed ? `<ul class="m-power" aria-label="Attack values">${KIND.map((c, i) => `<li${d.at[i] ? "" : ' class="nil"'} style="--v:${d.at[i] / 11}"><b class="num">${d.at[i] || "–"}</b><span>${cap(CLS[c])}</span></li>`).join("")}</ul>` : "") +
      `</div></li>`
    );
  }
  function units() {
    const g = [
      ["From the factory", (k) => YARD.F(UN[k]) && !UN[k].off],
      ["From the airfield", (k) => YARD.A(UN[k]) && !UN[k].off],
      ["From the harbour", (k) => YARD.P(UN[k]) && !UN[k].off],
      ["Not for sale", (k) => UN[k].off],
    ];
    return (
      `<p class="m-lead">Attack values run from 0 to 11 against each kind of target. Damage is that value, scaled by the health of the attacker, minus half the defender’s defence and cover.</p>` +
      g.map(([h, f]) => `<section data-group><h2>${h}</h2><ul class="m-entries">${Object.keys(UN).filter(f).map(unitCard).join("")}</ul></section>`).join("")
    );
  }
  // ---- Gelände, Gezeiten, Wetter ----
  function ground() {
    const kinds = [["foot", "Foot"], ["wheel", "Wheels"], ["track", "Tracks"], ["hover", "Hover"], ["sea", "Ships"]],
      SAY = {
        s: "Only at low tide. The rest of the time it is shallow water.",
        b: "Under water at high tide.",
        R: "Infantry can search each ruin once. Money, militia, a relic, or an ambush.",
        L: "Sees far through fog. Scores points in Domination.",
        F: "Builds land units.",
        A: "Builds and repairs aircraft.",
        P: "Builds and repairs ships.",
        H: "Lose it and you lose.",
        O: "Taken from the water by a pioneer ship.",
        m: "Infantry sees two hexes further from up here.",
        f: "Hides infantry in the fog of war.",
        c: "Hides infantry in the fog of war, and pays for the war.",
      };
    const rows = Object.keys(TR).map(
      (k) =>
        `<tr data-find><th scope="row"><i class="sw" style="--c:${TINT[k] || "#dcc88f"}"></i>${TR[k].n}</th><td class="num">${TR[k].d || "–"}</td><td class="num">${TR[k].inc || "–"}</td>${kinds
          .map(([m]) => `<td class="num">${(MC[m][k] ?? 99) < 90 ? MC[m][k] : "–"}</td>`)
          .join("")}<td class="say">${SAY[k] || ""}</td></tr>`,
    );
    return (
      `<p class="m-lead">Cover is added to the defence of whoever stands there. Aircraft get none and need none.</p><div class="m-wide-table scroll" tabindex="-1"><table><thead><tr><th scope="col">Ground</th><th scope="col">Cover</th><th scope="col">Income</th>${kinds
        .map((x) => `<th scope="col">${x[1]}</th>`)
        .join("")}<th scope="col"><span class="sr">Notes</span></th></tr></thead><tbody>${rows.join("")}</tbody></table></div>` +
      `<p>The columns under the vehicles are the movement points one hex costs. On roads, wheels and tracks pay ${ROAD}.</p>`
    );
  }
  function tideChapter() {
    const S = mini(["...."], []),
      len = TIDES.loop.reduce((a, x) => a + x[1], 0),
      intro = TIDES.intro.reduce((a, x) => a + x[1], 0);
    return (
      `<p class="m-lead">The moon came closer forty years ago. Since then the tide turns in hours, and it keeps to the table.</p>${tides(S, 28)}` +
      `<p>The usual table: ${TIDES.loop.map(([v, n]) => `${pl(n, "round")} of ${TIDEN[v].toLowerCase()}`).join(", ")}. Then again, every ${len} rounds. The first ${word(intro)} rounds of a battle are calm. Some charts have a table of their own.</p>` +
      `<dl class="m-list">` +
      [
        ["Low tide", `The tidal flats fall dry. Land units cross them. Ships on them run aground: they can’t move, and everybody hits them ${HIT.aground * 100}% harder.`],
        ["Mid tide", "Flats are shallow water. Beaches are beaches."],
        ["High tide", `Beaches and flats are under water. Land units caught there can’t fight, wade one hex a round, and lose ${FLOOD} HP in every round you move, even standing still. Submarines slip into the shallows.`],
      ]
        .map(([a, b]) => `<div data-find><dt>${a}</dt><dd>${b}</dd></div>`)
        .join("") +
      `</dl>`
    );
  }
  function weather() {
    const where = (k) => Object.keys(BIOME).filter((b) => BIOME[b].wx[k]).map((b) => BIOME[b].n.toLowerCase());
    return (
      `<p class="m-lead">The forecast shows the next change. It is right more often than any forecast you know.</p><dl class="m-list">` +
      Object.keys(WX)
        .map((k) => `<div data-find><dt>${ic("wx-" + k)}${WX[k].n}</dt><dd>${WX[k].d.replace(/-(\d)/g, "−$1")} <span class="dim">${where(k).length == Object.keys(BIOME).length ? "Everywhere." : `Seen on ${list(where(k))} charts.`}</span></dd></div>`)
        .join("") +
      `<div data-find><dt>${ic("night")}Night</dt><dd>${cap(word(NIGHT[1] - NIGHT[0]))} of the ${DAY} rounds of a day are dark. Everybody sees one hex less.</dd></div></dl>`
    );
  }
  const staff = () =>
    `<p class="m-lead">Your commander collects command points: a little every round, more for every hit given and taken. The most you can keep is ${CPMAX}.</p><ul class="m-dossiers">${Object.keys(CO)
      .map(
        (k) =>
          `<li data-find>${photo(k)}<div><h3>${esc(CO[k].n)}</h3><p class="dim">${esc(CO[k].rank)}, ${FACTION[CO[k].f].n}. “${esc(CO[k].t)}”</p><p>${esc(CO[k].bio)}</p><p><b>${esc(CO[k].pd)}</b></p>` +
          `<ul class="m-powers">${CO[k].pw.map((w) => `<li><b>${esc(w.n)}</b><i class="num">${w.c}</i><span>${esc(w.d)} <span class="dim">Use it ${ROLE[w.role]}.</span></span></li>`).join("")}</ul></div></li>`,
      )
      .join("")}</ul>`;
  // Was auf der Karte zu sehen ist und was der Rechner einem abnimmt: [Überschrift, Text, weitere Suchwörter]
  const CHART = [
    ["Blue and orange", "Blue hexes are as far as the unit you picked can go. Pick one of theirs, and its reach shows in orange.", "range color colour move"],
    ["Dashed brass", "The ground your mission is about, or the people it wants you to fetch. It doesn’t say you can get there this round.", "objective goal zone marked"],
    ["A hex that won’t do", "Pick one nearby, and the unit stays picked while a line tells you why: too far, too dry, somebody in the way. Pick it again to look at the ground itself.", "reach select tap"],
    ["Staying put", "S, or “Stay put” on the card of a unit, means it: nobody asks about that unit again this round. When you strike, the same key makes it hold its fire. Land units that stay put dig in.", "wait hold sleep fortify skip idle"],
    ["The staff", "T, or the button that says “Fill in”, finds orders for the units that have none, or lets them stay where they are. Yours stand, and nothing gets bought.", "missing auto automatic"],
    ["Empty rounds", "Against the computer, a round with nothing to order runs on by itself after a moment. Any key or touch stops that. “Skip empty rounds” in the settings turns it off.", "wait commit"],
  ];
  /** Zwei an einer Tastatur: wer welche Tasten hat. */
  function hands() {
    const [a, b] = lib.split ? [1, 2].map(lib.split.caps) : [],
      line = (t, f) => `<tr data-find><th scope="row">${t}</th><td>${f(a)}</td><td>${f(b)}</td></tr>`,
      row = (t, ...l) => line(t, (k) => kbd(l.map((c) => k[c]))),
      both = (t, s, c) => line(`${t}<small>${s}</small>`, (k) => `${kbd([k.go])}<i>+</i>${kbd([k[c]])}`);
    if (!a) return "";
    return (
      `<section class="m-fine" data-group id="m-two"><h2>Two players, one keyboard</h2>` +
      `<p>Each of you has half the screen, and both plan at the same time: one moves, the other attacks. When both are ready, the round is played. Then you swap roles.</p>` +
      `<div class="m-wide-table scroll" tabindex="-1"><table class="m-hands"><thead><tr><th scope="col"><span class="sr">What it does</span></th><th scope="col">Player 1, left</th><th scope="col">Player 2, right</th></tr></thead><tbody>` +
      row("Move the cursor", "up", "left", "down", "right") +
      row("Select, give the order", "go") +
      both("Move or attack", "with this unit, or the next one without orders", "up") +
      both("Build, repair, unload, withdraw", "or, with none of that at hand, all commands", "left") +
      both("Ready", "or, with something selected, one step back", "right") +
      both("Whole map", "and back in, wherever the cursor is", "down") +
      `</tbody></table></div><p data-find>Hold ${kbd([a.go])} or ${kbd([b.go])}, and a wheel round the cursor shows what each direction does right now. It stays until you choose. Tap the key again to close it.</p>` +
      `<p data-find>Two direction keys at once take the cursor along the diagonal. Player 2 can use the number pad instead: ${kbd(["0"])} and ${kbd(["5"])} do what ${kbd([b.go])} does. ${kbd(["Esc"])} pauses for both.</p></section>`
    );
  }
  const keysPage = () => {
    const l = typeof Input == "undefined" ? [] : Input.KEYS;
    return (
      `<p class="m-lead">Everything works with the mouse, a finger or the keyboard. A gamepad does too. Two players at one screen share the keyboard.</p>` +
      `<section class="m-fine" data-group><h2>On the chart</h2>${entries(CHART)}</section>` +
      `<section class="m-fine" data-group><h2>Keys</h2><dl class="m-keys">${l
        .map(([k, d]) => `<div data-find><dt>${esc(k).replace(/(Ctrl [A-Z]|Shift [A-Z]|Arrow keys|Enter|Space|Tab|Esc|\b[A-Z]\b|\b\d\b|[+−,.](?= and|$))/g, "<kbd>$1</kbd>")}</dt><dd>${esc(d)}</dd></div>`)
        .join("")}</dl></section>` +
      hands()
    );
  };
  const BOOK = [
    ["basics", "First steps", plates],
    ["units", "Units", units],
    ["ground", "Ground", ground],
    ["tides", "Tides", tideChapter],
    ["weather", "Weather", weather],
    ["staff", "Commanders", staff],
    ["keys", "Controls", keysPage],
  ];
  let leaf = "basics";
  PAGES.manual = {
    label: "Field manual",
    up: "title",
    /** arg: ein Kapitel oder „two“, die Tasten für zwei. */
    html(arg) {
      if (BOOK.some((b) => b[0] == arg)) leaf = arg;
      if (arg == "two") leaf = "keys";
      return (
        `<div class="m-desk m-manual"><header class="m-bar">${upTo("Back")}<h1>Field manual</h1>` +
        `<input type="search" id="m-find" placeholder="Search the manual" aria-label="Search the manual" autocomplete="off" spellcheck="false" data-k="find"></header>` +
        `<div class="m-book"><nav class="m-tabs" role="tablist" aria-label="Chapters" aria-orientation="vertical">${BOOK.map(([k, n]) => `<button role="tab" id="t-${k}" aria-controls="b-${k}" data-do="tab" data-v="${k}" data-k="tab-${k}" data-s="page">${n}</button>`).join("")}</nav>` +
        `<article class="m-pagee sheet scroll" tabindex="0" aria-label="Chapter">${BOOK.map(([k, n]) => `<section role="tabpanel" id="b-${k}" aria-labelledby="t-${k}" class="m-chapter"></section>`).join("")}<p class="m-none" hidden></p></article></div></div>`
      );
    },
    ready(arg) {
      turnTo(leaf);
      if (arg == "two") $("#m-two")?.scrollIntoView();
      const f = $("#m-find");
      f.addEventListener("input", () => find(f.value));
      const t = $(`#t-${leaf}`);
      t.setAttribute("data-first", "");
    },
    on: {
      back: () => back(),
      tab(b) {
        const f = $("#m-find");
        if (f.value) (f.value = ""), find("");
        turnTo(b.dataset.v, true);
      },
    },
  };
  /** Kapitel erst schreiben, wenn es aufgeschlagen oder durchsucht wird. */
  function write(k) {
    const s = $("#b-" + k);
    if (!s.firstChild) {
      const [, n, f] = BOOK.find((b) => b[0] == k);
      s.innerHTML = `<h2>${n}</h2>${f()}`;
      hang(s);
    }
    return s;
  }
  function turnTo(k, smooth) {
    leaf = k;
    for (const [n] of BOOK) {
      const t = $("#t-" + n);
      t.setAttribute("aria-selected", n == k);
      t.tabIndex = n == k ? 0 : -1;
      $("#b-" + n).hidden = n != k;
    }
    bring($("#t-" + k), "nearest", smooth);
    const s = write(k);
    s.classList.remove("m-fresh");
    void s.offsetWidth;
    s.classList.add("m-fresh");
    $(".m-pagee").scrollTop = 0;
    Save.prof.seen["man-" + k] = 1;
    Save.store();
  }
  /** Suche über alle Kapitel: zeigt nur Einträge, die jedes Wort enthalten. */
  function find(q) {
    const w = q.toLowerCase().split(/\s+/).filter(Boolean),
      none = $(".m-none");
    if (!w.length) {
      $$("[data-find], [data-group]").forEach((e) => (e.hidden = false));
      $(".m-pagee").classList.remove("found");
      none.hidden = true;
      return turnTo(leaf);
    }
    let n = 0;
    $(".m-pagee").classList.add("found");
    for (const [k] of BOOK) {
      const s = write(k);
      let m = 0;
      $$("[data-find]", s).forEach((e) => {
        const t = (e.textContent + " " + e.dataset.find).toLowerCase(),
          on = w.every((x) => t.includes(x));
        e.hidden = !on;
        m += on;
      });
      $$("[data-group]", s).forEach((g) => (g.hidden = !$$("[data-find]:not([hidden])", g).length));
      s.hidden = !m;
      n += m;
      $("#t-" + k).setAttribute("aria-selected", !!m);
    }
    none.hidden = !!n;
    none.textContent = n ? "" : `Nothing in here about “${q.trim()}”. The enemy may know more.`;
    $(".m-pagee").scrollTop = 0;
  }

  // ---------- Einstellungen, Pause, Abspann ----------
  // [Schlüssel, Beschriftung, Erklärung, Art]: Werteliste = Auswahl, "%" = Regler, "?" = Schalter
  const OPTS = [
    [
      "Picture",
      [
        ["gfx", "Graphics", "Auto finds what runs smoothly on this device.", [["auto", "Auto"], ["low", "Low"], ["mid", "Medium"], ["high", "High"], ["ultra", "Ultra"]]],
        ["view", "Map", "The flat chart runs on anything. Auto takes it when the table is too slow.", [["auto", "Auto"], ["3d", "Model table"], ["2d", "Flat chart"]]],
        ["scenes", "Battle scenes", "Close-ups when units fight.", [["all", "Every fight"], ["key", "Only the big ones"], ["off", "None"]]],
        ["lens", "Film effects", "Soft focus, motion blur and a little grain.", "?"],
        ["grid", "Hex lines", "Thin lines between the hexes.", "?"],
        ["fps", "Frame rate", "Pictures per second, in the corner of the screen.", "?"],
      ],
    ],
    [
      "Sound",
      [
        ["music", "Music", "", "%"],
        ["sfx", "Effects", "", "%"],
        ["amb", "Sea and weather", "", "%"],
      ],
    ],
    [
      "Play",
      [
        ["speed", "Speed of a round", "How fast the orders are played out.", [[1, "1×"], [1.5, "1.5×"], [2, "2×"], [3, "3×"]]],
        ["confirm", "Ask before committing", "When units are still without orders.", "?"],
        ["flow", "Skip empty rounds", "Rounds with nothing to order run on by themselves. Any key or touch stops that.", "?"],
        ["rounds", "Two players watch a round", "Together, or each in their own half. In fog it is always halves.", [["whole", "Whole screen"], ["halves", "Halves"]]],
        ["hints", "Hints", "Finch explains things as they come up.", "?"],
        ["edge", "Scroll at the edge", "Push the map with the mouse at the screen’s edge.", "?"],
        ["count", "Anonymous play counter", "Counts starts and battles, nothing about you.", "?"],
      ],
    ],
    [
      "Comfort",
      [
        ["scale", "Size of text and buttons", "", [[0.9, "Small"], [1, "Normal"], [1.15, "Large"], [1.3, "Largest"]]],
        ["shake", "Camera shake", "When something heavy goes off.", "?"],
        ["calm", "Less motion", "No slides, no shakes, quick cuts.", "?"],
        ["cb", "Red-green colours", "Stronger contrast between the two sides.", "?"],
      ],
    ],
  ];
  function opt([k, n, d, t]) {
    const v = Save.get(k),
      id = "o-" + k;
    if (t == "%")
      return `<div class="m-opt"><label for="${id}">${n}</label><div class="m-slide"><input type="range" id="${id}" min="0" max="100" step="5" value="${Math.round(v * 100)}" data-opt="${k}" style="--v:${v}"><output class="num" for="${id}">${Math.round(v * 100)}</output></div></div>`;
    if (t == "?")
      return `<div class="m-opt"><span id="${id}">${n}${d ? `<i>${d}</i>` : ""}</span><button class="m-flip" role="switch" aria-checked="${!!v}" aria-labelledby="${id}" data-do="flip" data-v="${k}" data-k="${id}" data-s="tick"><i></i><b>${v ? "On" : "Off"}</b></button></div>`;
    return `<div class="m-opt"><span>${n}${d ? `<i>${d}</i>` : ""}${k == "gfx" ? `<i data-now>${tuned()}</i>` : ""}</span>${radio("opt." + k, t, v, n)}</div>`;
  }
  /** Womit gerade gezeichnet wird; steht bei der Güte, solange sie auf „Auto“ steht. */
  function tuned() {
    const o = Save.get("gfx") == "auto" && lib.app && lib.app.look && lib.app.look();
    return !o || o.flat ? "" : `Right now: ${o.name}${o.size < 1 ? `, picture at ${Math.round(o.size * 100)} percent` : ""}.`;
  }
  const group = (i) => `<section><h2>${OPTS[i][0]}</h2>${OPTS[i][1].map(opt).join("")}</section>`,
    switches = () => `<div>${group(0)}${group(1)}</div><div>${group(2)}${group(3)}</div>`;
  function changed() {
    const n = Object.keys(Save.SET).filter((k) => Save.get(k) !== Save.SET[k]).length;
    return `<button class="bt" data-do="defaults" data-k="defaults" data-s="page"${n ? "" : " disabled"}>Restore the defaults</button><button class="bt" data-do="wipe" data-k="wipe" data-s="open">Delete my progress</button>`;
  }
  PAGES.settings = {
    label: "Settings",
    up: "title",
    clear: 1,
    html: () =>
      `<div class="m-veil"></div><article class="m-form sheet"><header class="m-bar"><h1>Settings</h1><button class="bt" data-do="back" data-s="" data-first>${ic("check")}Done</button></header>` +
      `<div class="m-opts scroll">${switches()}</div><footer class="m-row">${changed()}</footer></article>`,
    frame() {
      const e = $("[data-now]"),
        t = tuned();
      if (e && e.textContent != t) e.textContent = t;
    },
    ready() {
      const el = cur.el,
        held = new Map(), // Regler unter dem Finger → Wert vor der Berührung
        dial = (t) => {
          const v = t.value / 100;
          t.style.setProperty("--v", v);
          t.nextElementSibling.textContent = t.value;
          Save.set(t.dataset.opt, v);
          fill(".m-form > footer", changed());
        };
      el.addEventListener("input", (e) => e.target.dataset.opt && dial(e.target));
      el.addEventListener("pointerdown", ({ target: t, isPrimary }) => t.dataset.opt && (isPrimary || !held.has(t)) && held.set(t, t.value));
      el.addEventListener("pointerup", (e) => held.delete(e.target));
      // Ein Regler springt schon beim Auflegen zum Finger. Wollte der nur die Liste rollen, übernimmt der Browser die
      // Geste und meldet sie ab: Dann gilt wieder, was vorher galt.
      el.addEventListener("pointercancel", ({ target: t }) => {
        const v = held.get(t);
        held.delete(t);
        if (v == null || t.value == v) return;
        t.value = v;
        dial(t);
      });
      el.addEventListener("change", (e) => e.target.dataset.opt && e.target.dataset.opt != "music" && say("select"));
    },
    on: {
      back: () => back(),
      flip(b) {
        const v = !Save.get(b.dataset.v);
        Save.set(b.dataset.v, v);
        b.setAttribute("aria-checked", v);
        b.querySelector("b").textContent = v ? "On" : "Off";
        fill(".m-form > footer", changed());
      },
      defaults() {
        for (const k in Save.SET) Save.set(k, Save.SET[k]);
        fill(".m-opts", switches());
        fill(".m-form > footer", changed());
        tell("Everything is back to the way it was made.");
        $("[data-do=back]").focus({ preventScroll: true });
      },
      async wipe() {
        const n = Object.keys(Save.prof.camp.done).length,
          o = nets().length,
          on = Object.keys(KEPT).map((k) => [KEPT[k], Save.game(k)]),
          l = [n && pl(n, "finished mission"), "all medals and records", ...on.map(([t, s]) => s && `your ${t} in round ${num(s.S.rd)}`), o && pl(o, "online game")].filter(Boolean),
          t = l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}` : l[0];
        const yes = await ask("Delete everything?", `This removes ${t}. Settings stay. There is no way back.`, "Delete it all", "Keep it", true);
        if (!yes) return;
        lib.app && lib.app.wipe ? lib.app.wipe() : Save.reset();
        snap();
        tell("Gone. A clean chart.");
      },
    },
  };
  // Auswahlfelder der Einstellungen: "opt.speed" usw.
  for (const [, l] of OPTS)
    for (const [k, , , t] of l)
      if (Array.isArray(t))
        PAGES.settings.on["opt." + k] = (b) => {
          Save.set(k, t.find((x) => String(x[0]) == b.dataset.v)[0]);
          [...b.parentNode.children].forEach((x) => check(x, x === b));
          fill(".m-form > footer", changed());
        };

  /** Worum es gerade geht: das offene Hauptziel der Mission oder die Siegbedingung des Gefechts. */
  function purpose(S) {
    const l = S.mis && S.mis.obj && S.mis.obj.filter((o) => o.st == "open"),
      o = l && (l.find((o) => o.main) || l[0]),
      t = o
        ? `<b>${esc(o.t)}${o.of > 1 ? ` <span class="num">${num(o.n)}/${num(o.of)}</span>` : ""}</b>${esc(o.d || "")}`
        : l
          ? ""
          : stakes(S.opt) + (S.opt.limit ? " " + overtime(S.opt) : "");
    return t && `<p class="m-aim">${t}</p>`;
  }
  PAGES.pause = {
    label: "Paused",
    modal: 1,
    clear: 1,
    html() {
      const g = lib.game,
        // Während eine Runde läuft, gilt der gezeigte Stand: Die Seite verrät nicht, wie die Runde ausgeht. Zu zweit ist sie schon
        // ausgerechnet, wenn die Hälften auseinanderfahren oder jeder sie in seiner sieht
        S = g && (/^(play|split)$/.test(g.phase) ? g.V : g.S),
        rerun = g && g.mode == "replay",
        can = lib.app && lib.app.can ? lib.app.can() : {},
        i = (g && g.info) || {},
        m = i.mis && lib.list.find((x) => x.id == i.mis),
        bt = (k, t, s = "select", x = "") => `<button class="m-line" data-do="${k}" data-k="${k}" data-s="${s}"${x}>${t}</button>`;
      return (
        `<div class="m-veil"></div><article class="m-note-sheet sheet"><h1>${esc(i.name || "Paused")}</h1>` +
        (S ? `<p class="dim">Round ${num(S.rd)}. ${TIDEN[Rules.lvl(S)]}${nextTide(S)}.${m ? ` ${esc(m.place)}.` : ""}</p>${purpose(S)}` : "") +
        (Save.ok || rerun ? "" : `<p class="m-err">${ic("warn")}<span>This browser won’t keep your progress. Leave, and this battle is gone.</span></p>`) +
        `<nav aria-label="Paused">${bt("resume", rerun ? "Keep watching" : "Back to the battle", "", " data-first")}${g && g.mode == "hot" ? bt("two", "Who has which keys") : ""}${bt("manual", "Field manual")}${bt("settings", "Settings")}` +
        // Eine Wiederholung führt nur zurück zur Auswertung; dort steht alles Weitere
        (rerun
          ? bt("report", "Back to the report")
          : (can.restart ? bt("restart", m ? "Start the mission again" : "Start this battle again") : "") +
            (g && g.mode == "net" ? letters(g.save().net, g.S.rd).map((x, n) => bt("resend", `Copy the ${x.n}`, "", ` data-i="${n}"`)).join("") : "") +
            bt("leave", Save.ok ? "Save and leave" : "Leave")) +
        `</nav></article>`
      );
    },
    on: {
      /** Letzter Brief oder Einladung noch einmal, falls unterwegs etwas verloren ging. */
      resend(b) {
        const x = letters(lib.game.save().net, lib.game.S.rd)[+b.dataset.i];
        if (!x) return;
        copy(x.code, `Copied the ${x.n}.`);
        if (x.now) lib.net.posted();
      },
      resume: () => close(),
      report: () => (close(), lib.game.finish()),
      two: () => open("manual", "two"),
      manual: () => open("manual"),
      settings: () => open("settings"),
      async restart() {
        const S = lib.game && lib.game.S;
        if (S && S.rd > 1 && !(await ask("Start again?", `You are in round ${num(S.rd)}. Everything since round 1 is lost.`, "Start again", "Keep playing"))) return;
        lib.app.restart();
      },
      /** Lässt sich nichts speichern, endet die Partie hier; das soll niemand erst auf dem Titelbild merken. */
      async leave() {
        if (!Save.ok && !(await ask("Leave without saving?", "This browser won’t keep your progress. There is no way back into this battle.", "Leave anyway", "Keep playing", true))) return;
        lib.app.leave();
      },
    },
  };
  function nextTide(S) {
    const n = Rules.tideNext(S);
    return n ? `, ${TIDEN[n.to].toLowerCase()} in ${pl(n.in, "round")}` : "";
  }

  PAGES.credits = {
    label: "Credits",
    up: "title",
    html: () =>
      `<div class="m-desk m-credits"><article class="m-letter sheet"><div class="m-logo" aria-hidden="true">${logo()}</div><h1>Credits</h1>` +
      `<dl><div><dt>The original game</dt><dd>KerFro</dd></div><div><dt>This edition</dt><dd>made with Claude</dd></div></dl>` +
      `<p>Every ship, coastline, portrait, sound and note of music is computed while you play. There is not a single picture or sound file in the box.</p>` +
      `<p>No sailors were harmed. A number of trucks were.</p>` +
      `<p><a class="m-link" href="stats.html" target="_blank" rel="noopener">How often it has been played</a></p>` +
      `<button class="bt main" data-do="back" data-s="" data-first>Back</button></article></div>`,
    on: { back: () => back() },
  };

  // ---------- Auswertung ----------
  // Bei Missionen kommt zuerst das Schlussgespräch, danach der Bericht mit Stempel, Stärkeverlauf und Orden.
  let end = null, // { S, mode, mis, won, res, me, step, line, had }
    before = null; // Fortschritt vor dieser Partie: zeigt, welche Orden und Rekorde neu sind
  const copyOf = (x) => JSON.parse(JSON.stringify(x));
  const snap = () => (before = { done: copyOf(Save.prof.camp.done), best: copyOf(Save.prof.best) });
  /** Partie ohne Sieger: S.over ist dann 3. */
  const drawn = () => end.S.over > 2;
  /** Warum es vorbei ist. w und l sind „you“ oder der Name einer Seite, W dasselbe am Satzanfang. */
  const WHY = {
    hq: ({ W, l }) => `${W} took ${l == "you" ? "your" : l + "’s"} headquarters`,
    wiped: ({ W, l, S }) =>
      S.U.some((u) => u.p == S.over && u.hp > 0) ? `${cap(l)} ${l == "you" ? "have" : "has"} no units left` : `Nobody left standing. ${W} had more to show for it`,
    points: ({ W }) => `${W} held the radar stations long enough`,
    time({ W, S }) {
      const [a, b] = [S.vp[S.over], S.vp[3 - S.over]];
      if (S.opt.mode != "domination") return `Time ran out. ${W} had more left`;
      return a > b ? `Time ran out. ${W} led by ${a} points to ${b}` : `Time ran out, level on points. ${W} had more left`;
    },
  };
  function reason() {
    const { S, mode, me } = end,
      name = (p) => (mode == "hot" || !me ? FACTION[p].s : p == me ? "you" : FACTION[p].s),
      f = WHY[S.why],
      rd = num(S.last || S.rd);
    if (!f) return `${esc(S.why || "It is over")}${/[.!?]$/.test(S.why || "") ? "" : "."}`;
    if (drawn()) return `${S.why == "wiped" ? "Nobody left standing" : "Time ran out with nothing between you"}, round ${rd}.`;
    return `${f({ S, W: cap(name(S.over)), l: name(3 - S.over) })}, round ${rd}.`;
  }
  /** Stempel mit rauem Rand. */
  function stamp(t, cls) {
    const w = t.length * 25 + 44;
    return (
      `<svg class="m-stamp ${cls}" viewBox="0 0 ${w} 84" role="img" aria-label="${t}"><defs><filter id="m-ink" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".055 .07" numOctaves="3" seed="4" result="n"/>` +
      `<feDisplacementMap in="SourceGraphic" in2="n" scale="3.200" result="d"/><feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="2" seed="9"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -7 4.600"/><feComposite in="d" operator="in"/></filter></defs>` +
      `<g filter="url(#m-ink)"><rect x="5" y="5" width="${w - 10}" height="74" rx="4" fill="none" stroke-width="5"/><rect x="12" y="12" width="${w - 24}" height="60" rx="2" fill="none" stroke-width="1.800"/><text x="${w / 2}" y="59" textLength="${w - 46}" lengthAdjust="spacingAndGlyphs">${t}</text></g></svg>`
    );
  }
  /** Stärkeverlauf beider Seiten: Linien mit Endwert, Fadenkreuz per Zeiger oder Pfeiltasten. graph() zeichnet ihn. */
  const course = (S) => S.hist.filter((h) => h);
  function strength(S) {
    const H = course(S),
      [a, b] = [H[0], H[H.length - 1]];
    if (H.length < 2) return "";
    return (
      `<figure class="m-graph"><svg tabindex="0" role="img" aria-label="Strength by round. Meridian went from ${num(a[0])} to ${num(b[0])}, Cinder from ${num(a[1])} to ${num(b[1])}. Left and right arrow keys read single rounds."></svg>` +
      `<div class="m-tip slate" hidden></div><figcaption>Strength: units by their price and health, plus buildings.</figcaption></figure>`
    );
  }
  let plot = null; // zeichnet den Stärkeverlauf für die Breite, die er gerade hat
  function graph() {
    const f = $(".m-graph");
    plot = null;
    if (!f) return;
    const v = $("svg", f),
      tip = $(".m-tip", f),
      H = course(end.S),
      n = H.length,
      T = 230,
      L = 42,
      R = 84,
      top = Math.max(...H.flat(), 1),
      unit = [250, 500, 1000, 2000, 2500, 5000, 10000, 20000].find((u) => top / u <= 4.2) || 50000,
      max = Math.max(unit, Math.ceil(top / unit) * unit),
      y = (v) => T - 26 - ((T - 42) * v) / max,
      k = (v) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : v);
    let W = 640,
      at = -1;
    const x = (i) => L + ((W - L - R) * i) / (n - 1),
      mark = (p, cx, cy, c = "") =>
        p ? `<path class="dot p2 ${c}" d="M${cx} ${cy - 6.5}l6.500 6.500l-6.500 6.500l-6.500-6.500z"/>` : `<circle class="dot p1 ${c}" cx="${cx}" cy="${cy}" r="5"/>`;
    plot = () => {
      // Eine Einheit der Zeichnung ist nie kleiner als ein Bildpunkt, sonst wäre die Beschriftung auf dem Handy nicht zu lesen
      W = Math.round(Math.max(240, Math.min(640, v.clientWidth / Math.max(1, parseFloat(getComputedStyle(v).getPropertyValue("--u")) || 1))));
      const path = (p) => H.map((h, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(h[p]).toFixed(1)}`).join("");
      let grid = "";
      for (let v = 0; v <= max; v += unit) grid += `<path class="${v ? "grid" : "base"}" d="M${L} ${y(v).toFixed(1)}H${W - R}"/><text class="ax" x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${k(v)}</text>`;
      const st = Math.ceil(n / Math.min(8, Math.max(2, Math.floor((W - L - R) / 32))));
      for (let i = 0; i < n - 1; i += st) if (n - 1 - i >= st * 0.6) grid += `<text class="ax" x="${x(i).toFixed(1)}" y="${T - 8}" text-anchor="middle">${i || "Start"}</text>`;
      grid += `<text class="ax" x="${x(n - 1).toFixed(1)}" y="${T - 8}" text-anchor="middle">${n - 1}</text>`;
      // Endbeschriftungen bleiben im Bild und überdecken sich nicht, auch wenn beide ganz oben oder ganz unten enden
      const last = H[n - 1],
        keep = (v, d = 0) => Math.min(T - 34 - d, Math.max(16 + d, v));
      let y1 = keep(y(last[0])),
        y2 = keep(y(last[1]));
      if (Math.abs(y1 - y2) < 30) {
        const m = keep((y1 + y2) / 2, 15),
          s = last[0] >= last[1] ? -1 : 1;
        y1 = m + s * 15;
        y2 = m - s * 15;
      }
      const name = (p, yy) => `<text class="who" x="${W - R + 14}" y="${yy - 1}">${FACTION[p + 1].s}</text><text class="ax" x="${W - R + 14}" y="${yy + 13}">${num(last[p])}</text>`;
      v.setAttribute("viewBox", `0 0 ${W} ${T}`);
      v.innerHTML =
        `${grid}<path class="ln p2" d="${path(1)}"/><path class="ln p1" d="${path(0)}"/>${mark(1, x(n - 1), y(last[1]))}${mark(0, x(n - 1), y(last[0]))}${name(0, y1)}${name(1, y2)}` +
        `<g class="cross" visibility="hidden"><path d="M0 14V${T - 26}"/>${mark(1, 0, 0, "c2")}${mark(0, 0, 0, "c1")}</g>`;
      show(at);
    };
    const show = (i) => {
      const c = $(".cross", v);
      at = i;
      c.setAttribute("visibility", i < 0 ? "hidden" : "visible");
      tip.hidden = i < 0;
      if (i < 0) return;
      $("path", c).setAttribute("d", `M${x(i)} 14V${T - 26}`);
      $(".c1", c).setAttribute("transform", `translate(${x(i)} ${y(H[i][0])})`);
      $(".c2", c).setAttribute("transform", `translate(${x(i)} ${y(H[i][1])})`);
      const t = i ? Rules.tideAt(end.S, i) : null;
      tip.innerHTML = `<b>${i ? "Round " + i : "At the start"}</b>${t == null ? "" : `<span>${TIDEN[t]}</span>`}<span><i class="p1"></i>Meridian <b class="num">${num(H[i][0])}</b></span><span><i class="p2"></i>Cinder <b class="num">${num(H[i][1])}</b></span>`;
      const w = v.clientWidth,
        px = (x(i) / W) * w;
      tip.style.left = Math.max(0, Math.min(w - tip.offsetWidth, px + (px > w * 0.55 ? -tip.offsetWidth - 14 : 14))) + "px";
    };
    v.addEventListener("pointermove", (e) => {
      const b = v.getBoundingClientRect(),
        q = ((e.clientX - b.left) / b.width) * W;
      show(Math.max(0, Math.min(n - 1, Math.round(((q - L) / (W - L - R)) * (n - 1)))));
    });
    v.addEventListener("pointerleave", () => show(-1));
    v.addEventListener("blur", () => show(-1));
    v.addEventListener("keydown", (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (d) show(Math.max(0, Math.min(n - 1, (at < 0 ? (d > 0 ? -1 : n) : at) + d)));
    });
    plot();
  }
  const NUMS = [
    ["deal", "Damage dealt"],
    ["kills", "Units destroyed"],
    ["lost", "Units lost"],
    ["built", "Units built"],
    ["caps", "Buildings taken"],
    ["spent", "Money spent"],
    ["pw", "Commander orders"],
  ];
  function numbers(S) {
    const [a, b] = end.me == 2 && end.mode != "hot" ? [2, 1] : [1, 2],
      l = NUMS.filter(([k]) => S.stat[1][k] || S.stat[2][k]);
    if (!l.length) return `<p class="dim">Nobody fired, built or took a thing.</p>`;
    return (
      `<table class="m-numbers"><thead><tr><th scope="col"><span class="sr">Figure</span></th>${[a, b].map((p) => `<th scope="col"><i class="dot p${p}"></i>${FACTION[p].s}</th>`).join("")}</tr></thead><tbody>` +
      l.map(([k, t]) => `<tr><th scope="row">${t}</th><td class="num">${num(S.stat[a][k])}</td><td class="num">${num(S.stat[b][k])}</td></tr>`).join("") +
      `</tbody></table>`
    );
  }
  /** Überlebende mit Sternen, die besten zuerst. */
  function veterans(S) {
    const p = end.mode == "hot" ? S.over : end.me, // 3: Unentschieden zu zweit, dann beide Seiten
      l = S.U.filter((u) => (p > 2 ? u.p > 0 : u.p == p) && Rules.stars(u) > 0)
        .sort((a, b) => (b.x || 0) - (a.x || 0))
        .slice(0, 4);
    if (!l.length) return "";
    return `<ul class="m-vets">${l
      .map((u) => `<li>${pic(u.k, u.p, 56)}<div><b>${esc(u.nm || UN[u.k].n)}</b><span>${u.nm ? esc(UN[u.k].n) + ", " : ""}${pl(Rules.stars(u), "star")}</span></div></li>`)
      .join("")}</ul>`;
  }
  /** Was diese Partie Neues gebracht hat. */
  function news() {
    const { S, mis, won, mode } = end,
      rd = S.last || S.rd,
      i = end.info || (lib.app && lib.app.done && lib.app.done.info) || (lib.game && lib.game.info) || {};
    if (!won) return "";
    if (mis) {
      const o = before.done[mis];
      if (o && rd < o.rounds) return `New record: ${pl(rd, "round")}, down from ${num(o.rounds)}.`;
      return "";
    }
    if (mode != "ai" || !i.map) return "";
    const b = before.best[i.map],
      l = LVL[(i.lvl || 1) - 1][0];
    if (!b) return `First victory on this chart, against ${l == "Officer" || l == "Admiral" ? "an" : "a"} ${l}.`;
    if ((i.lvl || 1) > b.lvl) return `New record: the first time against ${l == "Officer" || l == "Admiral" ? "an" : "a"} ${l}.`;
    if (i.lvl == b.lvl && rd < b.rounds) return `New record: ${pl(rd, "round")}, down from ${num(b.rounds)}.`;
    return "";
  }
  function report() {
    const { S, mode, mis, won, res, me } = end,
      m = mis && lib.list.find((x) => x.id == mis),
      hot = mode == "hot",
      draw = drawn(),
      w = S.over,
      co = S.co || [],
      title = draw ? "Draw" : hot ? `${FACTION[w].s} wins` : won ? "Victory" : "Defeat",
      side = (p) => (co[p] ? `<figure>${draw ? photo(co[p], "calm") : photo(co[p], p == w ? "grin" : "hurt", p == w ? "won" : "beaten")}<figcaption>${esc(CO[co[p]].n)}</figcaption></figure>` : ""),
      mine = hot && !draw ? w : me || 1,
      can = lib.app && lib.app.can ? lib.app.can() : {},
      nx = m && won ? lib.list[lib.list.indexOf(m) + 1] : null,
      had = (m && before.done[mis] && before.done[mis].medals) || [],
      fresh = res && won ? res.medals.map((x, i) => x && !had[i]) : [],
      name = m ? m.n : (end.info && end.info.name) || (lib.game && lib.game.info && lib.game.info.name) || S.n,
      n = news();
    const go = (k, t, main) => `<button class="bt${main ? " main" : ""}" data-do="${k}" data-k="${k}"${main ? " data-first" : ""}>${t}</button>`;
    const next = m
      ? (won ? (nx ? go("next", `Next: ${esc(nx.n)}`, 1) : go("chart", "Back to the chart", 1)) : go("again", "Try again", 1)) +
        (won && nx ? go("chart", "Chart") : won ? go("again", "Play it again") : go("chart", "Chart"))
      : go("again", mode == "net" ? "New game" : hot ? "Play again" : won || draw ? "Rematch" : "Try again", 1) + go("other", "Change the setup");
    return (
      `<div class="m-desk m-result"><article class="m-report sheet scroll"><header>${stamp(title, draw ? "even" : won || hot ? "good" : "bad")}<h1>${esc(name)}</h1><p class="m-lead">${reason()}</p>${n ? `<p class="m-news">${n}</p>` : ""}</header>` +
      `<div class="m-pair">${side(mine)}${side(3 - mine)}</div>` +
      (m ? `<section class="m-won"><h2>Medals</h2>${medals(m, { medals: [0, 1, 2].map((i) => (res && res.medals[i]) || had[i]) }, fresh)}</section>` : "") +
      `<section class="m-course">${strength(S)}${veterans(S)}</section><section class="m-sum">${numbers(S)}</section></article>` +
      `<footer class="m-row">${next}${can.replay ? go("replay", "Watch it again") : ""}${letters(end.net, 0).length ? go("resend", "Copy your last letter") : ""}${go("title", "Title")}</footer></div>`
    );
  }
  /** Schlussgespräch über dem Schlachtfeld: ein Satz nach dem anderen, Klick oder Taste geht weiter. */
  function scene() {
    const m = lib.list.find((x) => x.id == end.mis),
      l = m[end.won ? "win" : "lose"],
      x = l[end.line];
    return (
      `<div class="m-desk m-scene${end.line ? "" : " m-first"}" data-do="more" data-s="type"><header class="m-where"><h1>${esc(m.n)}</h1><p>${reason()}</p></header><article class="m-says sheet${who(x.who).f && who(x.who).f != m.me ? " foe" : ""}" aria-live="polite">${photo(x.who, x.mood)}<div><h2>${esc(who(x.who).n)}</h2><p>${esc(x.t)}</p></div></article>` +
      `<footer class="m-row"><button class="bt main" data-do="more" data-k="more" data-s="type" data-first>${end.line < l.length - 1 ? "Continue" : "To the report"}</button>${l.length > 1 && end.line < l.length - 1 ? `<button class="bt" data-do="skip" data-k="skip" data-s="page">Skip</button>` : ""}</footer></div>`
    );
  }
  function reveal() {
    graph();
    const s = $(".m-stamp");
    if (s) setTimeout(() => s.isConnected && say("stamp"), calm() ? 0 : 420);
    $$(".m-medals .new").forEach((e, i) => {
      e.style.setProperty("--i", i);
      setTimeout(() => e.isConnected && say("medal"), calm() ? 0 : 1100 + i * 380);
    });
    end.seen = 1;
    snap();
  }
  PAGES.result = {
    label: "Report",
    /** Das Gespräch lässt das Schlachtfeld frei, der Bericht liegt auf dem Tisch. */
    get clear() {
      return !!end && end.step == "talk";
    },
    html(o) {
      const m = o.mis && lib.list.find((x) => x.id == o.mis),
        l = m && m[o.won ? "win" : "lose"];
      if (!end || end.S !== o.S) end = { me: (m && m.me) || (lib.game && lib.game.me) || 1, ...o, line: 0 };
      end.step = l && l.length && !end.seen ? "talk" : "report";
      return end.step == "talk" ? scene() : report();
    },
    ready: () => end.step == "report" && reveal(),
    resize: () => plot && plot(),
    gone: () => (plot = null),
    /** Escape: Gespräch überspringen; vom Bericht geht es zur Karte oder zum Titel. */
    back() {
      if (end.step == "talk") return PAGES.result.on.skip(), true;
      PAGES.result.on[end.mis ? "chart" : "title"]();
      return true;
    },
    on: {
      more() {
        const m = lib.list.find((x) => x.id == end.mis);
        if (++end.line < m[end.won ? "win" : "lose"].length) {
          cur.el.innerHTML = scene();
          aim();
        } else PAGES.result.on.skip();
      },
      skip() {
        turns++;
        end.step = "report";
        cur.el.innerHTML = report();
        cur.el.firstChild.classList.add("m-in");
        reveal();
        hang();
        aim();
      },
      next: () => leaveTo("mission", lib.list[lib.list.findIndex((m) => m.id == end.mis) + 1].id),
      chart: () => leaveTo("campaign"),
      other: () => leaveTo(end.mode == "hot" ? "hotseat" : end.mode == "net" ? "online" : "skirmish"),
      again: () => (end.mode == "net" ? leaveTo("online") : lib.app.restart()),
      resend: () => copy(letters(end.net, 0)[0].code, "Copied. They need it to see how this ends."),
      replay: () => lib.app.replay(),
      title: () => (lib.app && lib.app.title ? lib.app.title() : open("title")),
    },
  };
  /** Vom Bericht zu einer anderen Seite; die beendete Partie dahinter wird aufgeräumt. */
  const leaveTo = (p, arg) => open(p, arg);

  // ---------- Start und Bildschleife ----------
  function init() {
    root = document.getElementById("menu");
    snap();
    root.addEventListener("click", click);
    root.addEventListener("pointerover", hover);
    document.addEventListener("keydown", key, true);
    addEventListener("pictures", afresh);
    let w = 0;
    addEventListener("resize", () => {
      clearTimeout(w);
      w = setTimeout(() => cur && cur.page.resize && cur.page.resize(), 80);
    });
  }
  function frame(dt) {
    if (!cur) return;
    if (cur.page.frame) cur.page.frame(dt);
    paint();
  }
  return {
    init,
    open,
    close,
    back,
    frame,
    get page() {
      return cur ? cur.name : "";
    },
    get step() {
      return turns;
    },
    get solid() {
      return !!cur && !cur.page.clear;
    },
  };
})();
