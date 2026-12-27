// Bedienoberfläche im Spiel (Bauplan §19): Instrumente aus Schiefer am Bildrand, Dokumente aus Papier davor.
// Aussehen in hud.css (Klassen h-…). Ein DOM, drei Anordnungen in #hud[data-lay]:
//   wide  Rechner und Tablet · tall  Handy hochkant (Leiste und Blatt unten) · flat  Handy quer
//
// Ablauf: Game meldet Änderungen, need("…") merkt sich veraltete Teile, UI.frame zeichnet sie einmal neu.
// Bedienung: Jeder Knopf trägt data-a="name:wert", ein Zuhörer schlägt in ACT nach. Taste I springt in die Oberfläche.
// Gegnerisches kommt nur über Game.unitAt, Game.sel, Rules.foes und die Angaben o der Ereignisse herein;
// so kann hier nichts verraten werden, was die Seite nicht sieht.
// Vorgaben und Ziele einer Partie (S.opt, S.mis) können aus einer Einladung stammen: Text durch esc(), Zahlen durch num().
//
// Am geteilten Bildschirm hat jeder Platz (seat) seine eigene Oberfläche. Dort gibt es keine Maus: Statt Werkzeugen und Knopf
// zum Abschließen steht unten, was die Tasten gerade bewirken, und alles Seltene im Befehlsmenü. Beides zeichnet seat.js.
const UI = (() => {
  const { min, max, round, floor, ceil, abs } = Math,
    root = document.documentElement,
    seat = Duo.seat,
    EASE = "cubic-bezier(.2,.8,.25,1)",
    E = {}; // Teile des Grundgerüsts nach data-n
  let hud = null,
    on = false, // Partie sichtbar
    lay = "", // Anordnung, siehe oben
    U = 1, // Größe der Oberfläche (--u)
    W = 1280, // Bild in Punkten der Oberfläche, also durch U geteilt
    H = 800,
    gw = 0, // Breite und Lage des Gezeitenpegels
    gx = 0,
    open = "", // offene Tafel: log orders tide goals co foe more map cmd
    goals = null, // Ziele aus- oder eingeklappt; null: in der Mission aus, im Gefecht nur die ersten Runden
    sure = 0; // Rückfrage vor dem Abschließen: Zahl der Einheiten ohne Befehl

  // ---------- Kleinzeug ----------
  const snd = (n, o) => typeof Sfx != "undefined" && Sfx.play(n, o),
    art = () => typeof Art != "undefined",
    ic = (n) => `<span class="ic" aria-hidden="true">${art() ? Art.icon(n) : ""}</span>`,
    emb = (p) => `<span class="h-emb h-c${p}" aria-hidden="true">${art() ? Art.emblem(p) : ""}</span>`,
    esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`),
    num = (n) => round(n).toLocaleString("en-US"),
    f1 = (x) => +x.toFixed(1),
    many = (n, w, ws = w + "s") => `${n} ${n == 1 ? w : ws}`,
    soon = (n) => (n <= 1 ? "next round" : `in ${n} rounds`),
    calm = () => root.classList.contains("calm") || matchMedia("(prefers-reduced-motion: reduce)").matches,
    side = (p) => (FACTION[p] ? FACTION[p].s : "Nobody"),
    /** Stand, den die Oberfläche zeigt. */
    V = () => (Game.phase == "plan" ? Game.S : Game.V),
    /** Seite, aus deren Sicht gezeigt wird; Zuschauer sehen auf Meridian. */
    me = () => Game.viewer || (Game.mode == "hot" || !Game.me ? 1 : Game.me),
    /** Spricht die Oberfläche jemanden an („You“) oder berichtet sie nur? */
    you = () => !!Game.viewer,
    fig = (w) => CO[w] || (typeof CAST != "undefined" && CAST[w]) || null,
    MOOD = { neutral: "calm", smile: "grin", shock: "worried" }, // Drehbuch -> art.js
    face = (w, m = "calm") => (art() && fig(w) ? Art.face(w, MOOD[m] || m).replace("<svg", '<svg preserveAspectRatio="xMidYMin slice"') : ""),
    /** Eigenname, Bezeichnung in der Mission („Supply truck“) oder Gattung. */
    called = (u) => u.nm || u.as || UN[u.k].n,
    /** Einheit im Fließtext: Name mit Zeichen und Farbe ihrer Seite. */
    tag = (u) => `<span class="h-u h-c${u.p}">${esc(called(u))}</span>`,
    pic = (k, p, n) => `<canvas class="h-pic" data-k="${k}" data-p="${p}" data-n="${n}" aria-hidden="true"></canvas>`,
    bt = (a, cls, inner, more = "") => `<button type="button" class="${cls}" data-a="${a}" ${more}>${inner}</button>`,
    SIGN = { M: "move", A: "attack" }; // Rollenzeichen: Pfeil zieht, Fadenkreuz greift an

  /** Setzt Inhalt nur bei Änderung. Gleicher Schlüssel key: Rollstand bleibt; Tastaturfokus bleibt immer. */
  function put(el, s, key) {
    if (el._s === s) return false;
    const act = document.activeElement,
      a = act && el.contains(act) && act.dataset.a,
      old = key != null && key === el._k && el.querySelector(".scroll"),
      top = old ? old.scrollTop : 0;
    el._s = s;
    el._k = key;
    el.innerHTML = s;
    pics(el);
    if (top) {
      const n = el.querySelector(".scroll");
      if (n) n.scrollTop = top;
    }
    if (a) {
      // Gibt es den Knopf nicht mehr, bleibt der Fokus in der Tafel: Sonst schlösse die nächste Leertaste die Runde ab
      const n = el.querySelector(`[data-a="${a}"]:not(:disabled)`) || (el != E.act && el.querySelector("button:not(:disabled)"));
      if (n) n.focus({ preventScroll: true });
    }
    return true;
  }
  /** Füllt Platzhalter mit den Einheitenbildern der Darstellung (deren Leinwände bleiben unberührt). */
  function pics(el) {
    for (const c of el.querySelectorAll("canvas[data-k]")) {
      const n = round(c.dataset.n * U * min(2, devicePixelRatio || 1));
      let s = null;
      try {
        s = View.icon(c.dataset.k, +c.dataset.p, n);
      } catch (x) {} // Darstellung noch nicht bereit: Platz bleibt leer
      if (!s) continue;
      c.width = s.width;
      c.height = s.height;
      c.getContext("2d").drawImage(s, 0, 0);
    }
  }
  const text = (el, s) => el._s !== s && ((el._s = s), (el.textContent = s));
  const hide = (el, h) => el.hidden != h && (el.hidden = h);
  /** Kurze Bewegung; bei ruhiger Darstellung nur Einblenden. */
  function move(el, from, to, ms, o = {}) {
    const still = calm();
    return el.animate(still ? [{ opacity: from.opacity ?? 1 }, { opacity: to.opacity ?? 1 }] : [from, to], {
      duration: still ? min(120, ms) : ms,
      easing: EASE,
      fill: "both",
      ...o,
    });
  }
  /** Für Vorleseprogramme. */
  const speak = (s) => (E.live.textContent = s);

  // ---------- Grundgerüst ----------
  const FRAME = `
    <div class="h-ui h-duel slate" data-n="duel"></div>
    <button type="button" class="h-ui h-tide slate" data-n="tide" data-a="panel:tide"></button>
    <div class="h-ui h-purse slate" data-n="purse"></div>
    <div class="h-ui h-side" data-n="side"></div>
    <div class="h-ui h-alerts" data-n="alerts"></div>
    <section class="h-ui h-dos slate" data-n="dos" aria-label="Selection" hidden></section>
    <section class="h-ui h-panel slate" data-n="panel" hidden></section>
    <section class="h-ui h-co slate" data-n="co" aria-label="Your commander"></section>
    <section class="h-ui h-desk" data-n="desk" aria-label="Orders">
      <div class="h-sure slate" data-n="sure" role="alertdialog" aria-label="Units without orders" hidden></div>
      <div class="h-map slate" data-n="map">
        <canvas data-n="mini"></canvas><svg aria-hidden="true"><polygon data-n="cam" /></svg>
      </div>
      <div class="h-tools slate" data-n="tools"></div>
      <div class="h-act" data-n="act"></div>
    </section>
    <div class="h-ui h-look slate" data-n="look" aria-hidden="true" hidden></div>
    <div class="h-ui h-fore slate" data-n="fore" hidden></div>
    <div class="h-ban" data-n="ban" aria-hidden="true" hidden></div>
    <div class="h-note" data-n="note" aria-hidden="true" hidden></div>
    <div class="h-ui h-toast slate" data-n="toast" hidden></div>
    <div class="h-ui h-hint sheet" data-n="hint" role="note" hidden></div>
    <div class="h-say" data-n="say" role="dialog" aria-label="Message" hidden></div>
    <div class="h-ask" data-n="ask" role="dialog" aria-modal="true" aria-label="Decision" hidden></div>
    <div class="h-wheel" data-n="wheel" aria-hidden="true" hidden></div>
    <div class="h-ui h-tip" data-n="tip" role="tooltip" hidden></div>
    <div class="sr" data-n="live" aria-live="polite"></div>`;

  // ---------- Vormerken und Zeichnen ----------
  const dirty = new Set(),
    need = (l) => l.split(" ").forEach((k) => dirty.add(k)),
    ALL = "purse duel tide side alerts co act tools dos fore look panel mini";
  function flush() {
    const l = [...dirty];
    dirty.clear();
    if (!V()) return;
    for (const k of l) DRAW[k]();
    if (l.some((k) => k == "side" || k == "alerts" || k == "tide" || k == "dos")) edges();
  }

  // ---------- Rollen: wer zieht, wer greift an ----------
  let lastMp = 0;
  /** Pegel mittig, solange links die Rollen und rechts die Kasse Platz haben. */
  function fit() {
    if (lay != "wide") return;
    const a = E.duel.offsetWidth / U + 24,
      b = ceil(E.purse.offsetWidth / U / 24) * 24 + 24, // in Stufen: Der Pegel wandert nicht mit jeder Ziffer
      w = round(max(270, min(W < 1500 ? 456 : 560, W - a - b - 16))),
      x = round(max(a + 8, min((W - w) / 2, W - b - w)));
    // Reicht er bis über das Dossier (2) oder die breitere Werft (1), rückt es unter ihn
    hud.dataset.over = x + w > W - 320 ? 2 : x + w > W - 382 ? 1 : "";
    hud.dataset.wide3 = x + w > W - 500 ? 1 : ""; // … über die dreispaltige
    hud.dataset.near = x < 320 ? 1 : ""; // links bleibt kein Platz für eine Tafel neben ihm
    if (w == gw && x == gx) return;
    gw = w;
    gx = x;
    hud.style.setProperty("--gx", x);
    hud.style.setProperty("--gw", w);
    tide();
  }
  function duel() {
    const S = V(),
      p = me(),
      half = (q) => {
        const m = S.mp == q,
          s = you() ? (q == p ? "You" : "They") : side(q),
          v = (m ? "move" : "attack") + (you() ? "" : "s");
        return (
          `<div class="h-half h-b${q}${q == p ? " h-own" : ""}">${emb(q)}` +
          `<span class="h-sign">${ic(SIGN[m ? "M" : "A"])}</span><span class="h-do">${s} <b>${v}</b></span></div>`
        );
      },
      f = 3 - p,
      c = CO[S.co[f]],
      cash = !S.fog || !you();
    const s =
      half(p) +
      half(f) +
      (c
        ? bt(
            "panel:foe",
            "h-rival",
            `<span class="h-face">${face(S.co[f], mood[f])}</span><span><span class="h-who">${esc(c.n.split(" ").pop())}</span>${ruler(S.cp[f], 0, 84, 7)}` +
              `<span class="num dim">${floor(S.cp[f])} CP${cash ? `, ${num(S.fund[f])}` : ""}</span></span>`,
            `data-tip="${esc(rivalTip(S, f, c))}"`,
          )
        : "");
    if (!put(E.duel, s)) return;
    // Die Zeichen wechseln sichtbar die Seite
    if (lastMp && lastMp != S.mp) {
      const [a, b] = E.duel.querySelectorAll(".h-sign");
      move(a, { transform: `translateX(${96 * U}px)` }, { transform: "none" }, 320);
      move(b, { transform: `translateX(${-96 * U}px)` }, { transform: "none" }, 320);
    }
    lastMp = S.mp;
    fit();
  }
  const rivalTip = (S, f, c) =>
    `${c.rank} ${c.n}|${c.pd}|` + c.pw.map((w) => `${w.c} CP  ${w.n}: ${w.d}`).join("|");

  // ---------- Gezeitenpegel ----------
  // Links die Pegellatte: jetzt. Nach rechts die kommenden Runden. Wasser über „beach“: Strände überflutet.
  // Wasser unter „flats“: Watt liegt frei, grün wie Trockenfallendes auf Seekarten. Darunter die eigene Rolle.
  const GLYPH = { M: "M-5.500 0h10M1 -3.700 4.800 0 1 3.700", A: "M0-6v3.500M0 6V2.500M-6 0h3.500M6 0H2.500M3.600 0a3.600 3.600 0 1 1-7.200 0 3.600 3.600 0 0 1 7.200 0" };
  /** Symbol aus art.js in ein anderes SVG setzen. */
  const inset = (n, x, y, s, cls = "") =>
    art() ? Art.icon(n).replace("<svg", `<svg x="${f1(x)}" y="${f1(y)}" width="${s}" height="${s}" class="${cls}"`) : "";
  function chart(S, w, h, n, id, full) {
    const L = full ? 50 : 13,
      B = h - (full > 1 ? 34 : 17), // Grund; darunter die Rollenzeile, in der Tafel auch die Runden
      k = (w - L - 1) / n,
      T = 9,
      y = (l) => f1(T + ((1 - l) / 2) * (B - 8 - T)),
      X = (i) => f1(L + i * k),
      lv = Array.from({ length: n + 1 }, (_, i) => Rules.tideAt(S, S.rd + i)),
      p = me(),
      e = k * 0.46;
    let d = `M${L} ${y(lv[0])}`,
      o = "",
      s = "";
    for (let i = 0; i < n; i++)
      d += lv[i] == lv[i + 1] ? `H${X(i + 1)}` : `H${f1(X(i + 1) - e)}C${X(i + 1)} ${y(lv[i])} ${X(i + 1)} ${y(lv[i + 1])} ${f1(X(i + 1) + e)} ${y(lv[i + 1])}`;
    d += `H${w}`;
    // Nacht als dunkles Band über Himmel und Wasser
    for (let i = 0; i <= n; i++) {
      if (!Rules.night(S, S.rd + i)) continue;
      s += `<rect class="h-night" x="${X(i)}" y="0" width="${f1(k + 0.3)}" height="${B}"/>`;
      if (i < n && (!i || !Rules.night(S, S.rd + i - 1))) o += inset("night", X(i) + (i ? 4 : k - 16), B - 17, 13, "h-moon");
    }
    // Eigene Rolle je Runde, Runde als Zahl alle zwei Runden
    for (let i = 0; i < n; i++) {
      const m = (S.mp == p) == (i % 2 == 0);
      o +=
        `<path class="h-beat${i ? "" : " h-now"}" transform="translate(${f1(X(i) + k / 2)} ${B + 9})" d="${GLYPH[m ? "M" : "A"]}"/>` +
        (i ? `<path class="h-tick" d="M${X(i)} ${B}v5"/>` : "") +
        (full > 1 ? `<text class="h-rdn" x="${f1(X(i) + k / 2)}" y="${B + 30}">${S.rd + i}</text>` : "");
    }
    // Wetterwechsel, Frist der Mission, letzte Runde
    const at = (rd) => rd - S.rd,
      wx = S.wx.on && S.wx.next && S.wx.next != S.wx.k ? at(S.wx.till + 1) : 0,
      ck = S.mis && S.mis.clock ? at(S.mis.clock.at) : 0,
      end = S.opt.limit ? at(S.opt.limit + 1) : 0;
    if (wx > 0 && wx < n) o += inset("wx-" + S.wx.next, X(wx) + k / 2 - 7, 2, 14, "h-wxm");
    if (ck > 0 && ck < n) o += `<path class="h-mark" d="M${X(ck)} 2v${B - 2}"/>` + inset("flag", X(ck) - 3, 1, 13, "h-flag");
    if (end > 0 && end <= n) o += `<path class="h-mark h-end" d="M${X(end)} 0v${B}m-3 0v-${B}"/>`;
    const f = S.tide.f,
      a0 = f && max(0, at(f.from)),
      a1 = f && min(n, at(f.till) + 1);
    const staff = [];
    for (let i = 0, q = (B - 2) / 9; i < 9; i++)
      staff.push(`<rect x="${L - 9}" y="${f1(1 + i * q)}" width="${i % 2 ? 9 : 5}" height="${f1(q)}"/>`);
    return (
      `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><defs><linearGradient id="hw${id}" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="0" stop-color="#37809b"/><stop offset="1" stop-color="#174055"/></linearGradient>` +
      `<clipPath id="ha${id}"><rect x="${L}" y="0" width="${w}" height="${y(0.5)}"/></clipPath>` +
      `<clipPath id="hl${id}"><rect x="${L}" y="0" width="${w}" height="${B}"/></clipPath>` +
      (f && a1 > a0 ? `<clipPath id="hf${id}"><rect x="${X(a0)}" y="0" width="${f1((a1 - a0) * k)}" height="${B}"/></clipPath>` : "") +
      `</defs><g clip-path="url(#hl${id})"><g class="h-flow" data-k="${f1(k)}"><rect class="h-sky" x="${L}" y="0" width="${w + k}" height="${B}"/>` +
      `<rect class="h-flats" x="${L}" y="${y(-0.5)}" width="${w + k}" height="${f1(B - y(-0.5))}"/>` +
      `<path fill="url(#hw${id})" d="${d}V${B}H${L}z"/>` +
      `<g clip-path="url(#ha${id})"><path class="h-over" d="${d}V${B}H${L}z"/></g>` +
      `<path class="h-line" d="${d}"/>` +
      (f && a1 > a0 ? `<g clip-path="url(#hf${id})"><path class="h-line h-forced" d="${d}"/></g>` : "") +
      `${s}</g><path class="h-datum" d="M${L} ${y(0.5)}H${w}M${L} ${y(-0.5)}H${w}"/></g>` +
      (full
        ? `<g class="h-staff">${staff.join("")}</g><text x="${L - 13}" y="${y(0.5) + 4}">beach</text><text x="${L - 13}" y="${y(-0.5) + 4}">flats</text>`
        : `<g class="h-staff">${staff.join("")}</g>`) +
      `<path class="h-base" d="M${L} ${B}H${w}"/><rect class="h-foot" x="${X(0)}" y="${B}" width="${f1(k)}" height="17"/>` +
      `<rect class="h-cur" x="${X(0)}" y=".5" width="${f1(k)}" height="${B + 16}"/>` +
      o +
      `<path class="h-ptr" d="M${L + 7} ${y(lv[0])}l-7-4.500v9z"/></svg>`
    );
  }
  /** Stand mit eingeplantem Kommandeursbefehl, damit der Pegel dessen Wirkung zeigt. */
  const planned = () => (Game.planning() ? Plan.view(Game.S, Game.p, Game.l) : V());
  /** Pegel in Worten: [Name, was kommt]. */
  function tideText(S) {
    if (!S.tide.on) return ["Still water", "no tides here"];
    const a = Rules.tideAt(S),
      n = Rules.tideNext(S);
    return [TIDEN[a], n ? `${n.to > a ? "rises" : "falls"} ${soon(n.in)}` : "holds"];
  }
  function wxText(S) {
    const w = S.wx,
      n = w.till + 1 - S.rd;
    return [WX[w.k].n, w.on && w.next && w.next != w.k && n > 0 ? `${WX[w.next].n.toLowerCase()} ${soon(n)}` : ""];
  }
  let lastRd = 0;
  function tide() {
    const S = planned(),
      rd = S.over ? S.last || S.rd : S.rd, // Der Kern zählt nach der letzten Runde noch einmal weiter
      full = lay == "wide",
      n = full ? max(6, min(12, floor((gw - 50) / 40))) : max(4, min(7, floor(gw / 26))),
      [a, b] = tideText(S),
      [c, d] = wxText(S),
      s =
        `<span class="h-curve" data-n0="${n}">${chart(S, gw, full ? 72 : lay == "tall" ? 46 : 40, n, "t", full)}</span>` +
        (full
          ? `<span class="h-read"><span data-tip="${a}|${esc(sea(S))}"><b>${a}</b> <span class="dim">${b}</span></span><span class="h-rd">Round <b class="num">${rd}</b>${
              S.opt.limit ? ` of ${num(S.opt.limit)}` : ""
            }</span><span data-tip="${c}|${esc(WX[S.wx.k].d)}"><b>${c}</b>${d ? `<span class="dim">, then ${WX[S.wx.next].n.toLowerCase()}</span>` : ""}${ic("wx-" + S.wx.k)}</span></span>`
          : "");
    if (!put(E.tide, s)) return;
    // Passt die Zeile nicht, entfallen die Zusätze; Tafel und Zeigehilfe nennen sie weiterhin
    const r = E.tide.querySelector(".h-read");
    hud.dataset.gauge = "";
    if (r && r.scrollWidth > r.clientWidth) hud.dataset.gauge = "s";
    E.tide.setAttribute("aria-label", `Round ${rd}. ${a}, ${b}. ${c}${d ? ", " + d : ""}. Open the tide table.`);
    if (lastRd && S.rd == lastRd + 1) {
      const g = E.tide.querySelector(".h-flow"),
        k = +g.dataset.k;
      move(g, { transform: `translateX(${k}px)` }, { transform: "none" }, 700);
    }
    lastRd = S.rd;
  }
  /** Was der Pegel jetzt bedeutet. */
  function sea(S) {
    const l = Rules.tideAt(S);
    return !S.tide.on ? "The sea stays where it is." : l > 0 ? "Beaches are under water. Land units there cannot fight." : l < 0 ? "The flats are dry and carry land units. Ships on them run aground." : "Beaches are dry, the flats are under water.";
  }
  /** Eine Runde des Pegels in einem Satz (Zeigehilfe). */
  function roundTip(S, rd) {
    const l = Rules.tideAt(S, rd),
      m = (S.mp == me()) == ((rd - S.rd) % 2 == 0);
    return (
      `Round ${rd}|${TIDEN[l]}${Rules.night(S, rd) ? ", night" : ""}. ${you() ? "You" : side(me())} ${m ? "move" : "attack"}${you() ? "" : "s"}.|` +
      (l > 0 ? "Beaches are under water." : l < 0 ? "The flats are dry. Ships there run aground." : "Beaches dry, flats under water.")
    );
  }

  // ---------- Kasse, Menü, Ton ----------
  function purse() {
    const S = V(),
      p = me(),
      n = Game.funds(p),
      cut = Game.laid() ? S.fund[p] - n : 0,
      inc = Rules.income(S, p),
      small = lay != "wide" || W < 860,
      sub = cut ? `${num(cut)} ${small ? "spent" : "planned"}` : inc ? `+${num(inc)}${small ? "" : " " + soon(S.mp == p ? 2 : 1)}` : "",
      quiet = typeof Snd != "undefined" && Snd.quiet;
    const fresh = put(
      E.purse,
      `<div class="h-cash" tabindex="0" data-tip="Treasury|Income arrives in every round in which you move.">${ic("coin")}<span><b class="num">${num(n)}</b>` +
        `<span class="dim num">${sub}</span></span></div>` +
        (seat ? "" : bt("sound", "bt icon h-sound", ic(quiet ? "mute" : "sound"), `aria-label="Sound" aria-pressed="${!quiet}"`) + bt("menu", "bt icon", ic("menu"), `aria-label="Menu"`)),
    );
    if (fresh) fit();
  }

  // ---------- Punktestand und Ziele ----------
  const OBJ = { open: "", done: "check", fail: "cross" };
  const goalList = (S) =>
    aims(S)
      .filter((o) => o.st in OBJ)
      .map(
        (o) =>
          `<li class="h-g-${o.st}${o.main ? "" : " h-extra"}"><span class="h-box">${OBJ[o.st] ? ic(OBJ[o.st]) : ""}</span><span>${esc(o.t)}${
            o.of ? ` <b class="num">${num(o.n)}/${num(o.of)}</b>` : ""
          }<span class="sr"> ${o.st}</span>${o.d && o.st == "open" ? `<small>${esc(o.d)}</small>` : ""}</span></li>`,
      )
      .join("");
  /** Worum es geht: die Ziele der Mission oder, im freien Gefecht, die Siegbedingung. */
  function aims(S) {
    if (S.mis && S.mis.obj && S.mis.obj.length) return S.mis.obj;
    const hq = "Move infantry onto it and hold it until your next move.",
      l =
        S.opt.mode == "domination"
          ? [
              { t: `Score ${num(S.opt.goal)} points first`, d: `Every radar station you own scores ${num(SIGNAL)} points each time both sides have moved.` },
              { t: "Or take their headquarters", d: hq },
            ]
          : [
              { t: "Take their headquarters", d: hq },
              { t: "Keep yours", d: "If they step on it, your next attack has to throw them out." },
            ];
    if (S.opt.limit) l.push({ t: `Be ahead after round ${num(S.opt.limit)}`, d: S.opt.mode == "domination" ? "Most points win when time runs out." : "The stronger army wins when time runs out." });
    return l.map((o, i) => ({ ...o, st: "open", main: !i }));
  }
  const clock = (S) => {
    const c = S.mis && S.mis.clock,
      n = c ? c.at - S.rd : 0;
    return n > 0 ? `<p class="h-clock">${ic("clock")}<span>${esc(c.n)} ${soon(n)}</span></p>` : "";
  };
  function sidebar() {
    const S = V(),
      p = me(),
      f = 3 - p;
    let s = "";
    if (S.opt.mode == "domination") {
      const goal = num(S.opt.goal),
        bar = (q) => `<i class="h-b${q}" style="--v:${min(1, S.vp[q] / S.opt.goal)}"></i>`;
      s +=
        `<div class="h-race slate" tabindex="0" data-tip="Domination|Radar stations score for their owner each time both sides have moved. First to ${goal} wins.">` +
        `<b class="num">${S.vp[p]}</b><span class="h-track">${bar(p)}</span><span class="num dim">${ic("signal")}${goal}</span>` +
        `<span class="h-track h-back">${bar(f)}</span><b class="num">${S.vp[f]}</b></div>`;
    }
    // Im Gefecht steht das Ziel auf kleinen Bildern nur anfangs über der Karte, danach unter „More“
    if (S.mis ? S.mis.obj && S.mis.obj.length : lay == "wide" || (S.rd < 3 && S.opt.mode != "domination")) {
      const l = aims(S).filter((o) => o.st == "open"),
        o = l.find((x) => x.main) || l[0],
        full = lay == "wide" && (goals ?? (!!S.mis || S.rd < 3));
      s +=
        `<section class="h-goals slate" aria-label="Objectives">` +
        bt(
          lay == "wide" ? "goals" : "panel:goals",
          "h-goalhead",
          `${ic("flag")}<span>${full ? "Objectives" : o ? esc(o.t) + (o.of ? ` <b class="num">${num(o.n)}/${num(o.of)}</b>` : "") : "Objectives"}</span>${seat ? "" : ic(full ? "minus" : "plus")}`,
          `aria-expanded="${full}"`,
        ) +
        (full ? `<ul>${goalList(S)}</ul>${clock(S)}` : "") +
        `</section>`;
    }
    put(E.side, s);
  }

  // ---------- Kommandeur ----------
  const mood = { 1: "calm", 2: "calm" };
  /** Skala mit zwölf Strichen. Voll bis cp, davon plan eingeplant (schraffiert). */
  function ruler(cp, plan, w, h, cost = [], low = 0) {
    const k = w / CPMAX;
    let s = "";
    for (let i = 0; i <= CPMAX; i++) s += `M${f1(i * k)} ${h / 2}v-${i % 4 ? round(h * 0.25) : h / 2}`;
    const r = (cls, a, b) => `<rect class="${cls}" x="${f1(a * k)}" y="${h / 2}" width="${f1((b - a) * k)}" height="${h / 2}"/>`;
    return (
      `<svg class="h-ruler" viewBox="-1 0 ${w + 2} ${h + low + 1}" aria-hidden="true">${r("h-cp0", 0, CPMAX)}${r("h-cp", 0, cp - plan)}` +
      `${plan ? r("h-cpp", cp - plan, cp) : ""}<path d="${s}"/>${cost.join("")}</svg>`
    );
  }
  /** Zustand des Befehls i: plan (eingeplant) aim (Ziel wählen) ready role (falsche Rolle) cost (zu teuer) wait */
  function powState(S, p, i) {
    const w = CO[S.co[p]].pw[i],
      q = Game.l.find((q) => q.t == "p");
    if (!Game.planning()) return ["wait", ""];
    if (q && q.i == i) return ["plan", "Planned. Press again to withdraw."];
    if (Game.sel && Game.sel.pw == i) return ["aim", "Choose a target on the map."];
    if (S.cp[p] < w.c) return ["cost", `Needs ${f1(w.c - S.cp[p])} more CP. Fighting earns them.`];
    if (w.role != "*" && w.role != Game.role())
      return ["role", `Only in a round in which you ${w.role == "M" ? "move" : "attack"}.`];
    const no = Plan.dud(S, p, Game.l, i);
    return no ? ["dud", no] : ["ready", ""];
  }
  /** Was der Befehl die eigene Seite über den Preis hinaus kostet, in einem Satz; leer, wenn nichts. */
  function harm(st, i) {
    if (st != "ready" && st != "plan") return "";
    const { flood, aground } = Game.risk(i),
      S = Game.S;
    return [
      flood && `Puts ${flood} of your units in the water.`,
      aground && `Runs ${aground} of your ships aground.`,
      S.mis && S.mis.toll === i && S.cp[Game.p] > CO[S.co[Game.p]].pw[i].c && "Here it takes every CP you have.",
    ]
      .filter(Boolean)
      .join(" ");
  }
  function co() {
    const S = V(),
      p = Game.phase == "plan" ? Game.p : me(),
      k = S.co[p],
      c = CO[k];
    hide(E.co, !c);
    hud.classList.toggle("h-noco", !c);
    if (!c) return;
    const q = Game.planning() && Game.l.find((q) => q.t == "p"),
      cp = S.cp[p],
      cw = 322,
      bw = 105.3,
      lead = c.pw.map((w, i) => {
        const x = f1((w.c * cw) / CPMAX),
          m = i * (bw + 3) + bw / 2;
        return `<path class="h-lead${cp >= w.c ? " h-on" : ""}" d="M${x} 10v4L${m} 20v4"/>`;
      });
    put(
      E.co,
      bt("panel:co", "h-face", face(k, mood[p]), `aria-label="${esc(c.rank + " " + c.n)}, commander orders" aria-expanded="${open == "co"}"`) +
        `<div class="h-cmain"><div class="h-cname"><b>${esc(c.n)}</b><span class="dim">${esc(c.rank)}</span><b class="num">${f1(floor(cp * 10) / 10)}</b><span class="dim">CP</span></div>` +
        ruler(cp, q ? c.pw[q.i].c : 0, cw, 10, lead, 13) +
        `<div class="h-pows">` +
        c.pw
          .map((w, i) => {
            const [st, y] = powState(S, p, i),
              why = [y, harm(st, i)].filter(Boolean).join(" ");
            return bt(
              "power:" + i,
              `h-power h-p-${st}`,
              `<span class="h-cost"><b class="num">${w.c}</b>${st == "plan" ? ic("check") : w.role != "*" ? ic(SIGN[w.role]) : ""}</span><span>${esc(w.n)}</span>`,
              `data-tip="${esc([w.n, w.d, why].filter(Boolean).join("|"))}" aria-pressed="${st == "plan"}" aria-disabled="${st != "plan" && st != "ready" && st != "aim"}" aria-label="${esc(`${w.n}, ${w.c} CP. ${w.d} ${why}`)}"`,
            );
          })
          .join("") +
        `</div></div><div class="h-cmini"><b class="num">${floor(cp)}</b><span class="dim">CP</span></div>`,
    );
  }

  // ---------- Warnungen am Pegel ----------
  let groups = [],
    found = null, // die Warnung, zu der es zuletzt ging
    turn = {}; // Gruppe -> zuletzt angesprungene Einheit
  function alerts() {
    const G = new Map();
    if (Game.planning())
      for (const a of Game.alerts()) {
        const k = a.k + a.n;
        G.has(k) ? G.get(k).push(a) : G.set(k, [a]);
      }
    groups = [...G.values()];
    put(
      E.alerts,
      groups
        .map((l, i) => {
          const { k, n, u } = l[0],
            who = l.length > 1 ? `${l.length} ${k == "flood" ? "units" : "ships"}` : u ? called(u) : "",
            s = l.length > 1 ? "" : "s",
            t =
              k == "siege"
                ? "Headquarters under siege"
                : k == "flood"
                  ? n
                    ? `${who} under water ${soon(n)}`
                    : `${who} in the water`
                  : n
                    ? `${who} run${s} aground ${soon(n)}`
                    : `${who} aground`;
          return bt(`alert:${i}`, `h-alert${n && k != "siege" ? "" : " h-hot"}`, `${ic(k == "siege" ? "warn" : k == "flood" ? "tide-high" : "anchor")}<span>${esc(t)}</span>`);
        })
        .join("") +
        (ask && !ask.shown ? bt("askagain", "h-alert h-hot", `${ic("chat")}<span>A decision is waiting</span>`) : ""),
    );
  }

  // ---------- Dossier zur Auswahl ----------
  const CLI = { i: "soldier", v: "truck", p: "tank", h: "heli", j: "plane", s: "boat", u: "sub" },
    ROLE = {
      cap: "Captures",
      fix: "Repairs neighbours",
      pio: "Takes harbours and oil rigs",
      spot: "Spots for artillery",
      bridge: "Carries units over water",
      ind: "Indirect fire",
      ag: "Anti-air",
      det: "Sonar finds submarines",
      big: "Two hexes",
    };
  /** Angriffswerte gegen die sieben Klassen als kleine Säulen. */
  function guns(k) {
    const d = UN[k],
      c = Object.keys(CLS);
    if (!d.armed) return `<p class="h-unarmed dim">Unarmed. It has other talents.</p>`;
    return (
      `<div class="h-guns" role="img" aria-label="Firepower: ${c.map((x, i) => `${CLS[x]} ${d.at[i] || "none"}`).join(", ")}">` +
      c
        .map((x, i) => {
          const v = d.at[i];
          return `<div class="${v >= 7 ? "h-good" : v >= 4 ? "" : v ? "h-weak" : "h-none"}"><b class="num">${v || "–"}</b><i style="--v:${f1(v / 11 + 0.001)}"></i>${ic(CLI[x])}</div>`;
        })
        .join("") +
      `</div>`
    );
  }
  /** Lebenspunkte als Leiste. cut = Teil, der verloren geht. */
  const bar = (hp, m, p, cut = 0, gone = 0) =>
    `<span class="h-bar h-b${p}" style="--m:${m > 12 ? 12 : m}"><i style="--v:${max(0, hp - cut) / m}"></i>` +
    (cut ? `<i class="h-cut" style="--a:${max(0, hp - cut) / m};--v:${min(cut, hp) / m}"></i>` : "") +
    (gone ? `<i class="h-gone" style="--a:${hp / m};--v:${gone / m}"></i>` : "") +
    `</span>`;
  const starsOf = (u) => {
    const n = Rules.stars(u);
    return n ? `<span class="h-stars" role="img" aria-label="${many(n, "star")}">${ic("star").repeat(n)}</span>` : "";
  };
  const stat = (v, base, t, tip = "") =>
    `<div${tip ? ` data-tip="${esc(tip)}" tabindex="0"` : ""}><b class="num${typeof v == "number" && v > base ? " h-up" : typeof v == "number" && v < base ? " h-dn" : ""}">${v}</b><span>${t}</span></div>`;
  function stats(S, u) {
    const d = UN[u.k],
      t = u.in == null ? Rules.tile(S, u.c, u.r) : null,
      cover = d.fly || !t ? 0 : TR[Rules.eff(S, t)].d,
      st = HIT.starD * Rules.stars(u),
      m = Rules.mod(S, u.p, u.k, "def"),
      def = f1(d.d + cover + (u.dig || 0) + st + m),
      r = d.armed ? Rules.rng(S, u) : 0,
      parts = [`${d.d} armour`];
    if (cover) parts.push(`+${cover} ${Rules.called(S, t).toLowerCase()}`);
    if (u.dig) parts.push(`+${u.dig} dug in`);
    if (st) parts.push(`+${f1(st)} experience`);
    if (m) parts.push(`${m > 0 ? "+" : ""}${f1(m)} orders`);
    return (
      `<div class="h-stats">` +
      stat(Rules.mv(S, u), d.mv, "move") +
      stat(d.armed ? (d.mr > 1 ? `${d.mr}–${r}` : r) : "–", d.r, "range") +
      stat(Rules.sight(S, u), d.vis, "sight") +
      stat(def, d.d, "defence", `Defence ${def}|${parts.join(", ")}`) +
      `</div>`
    );
  }
  function states(S, u) {
    const l = [],
      d = UN[u.k];
    if (Rules.stunned(S, u)) l.push(["warn", `Blacked out until round ${u.st}`]);
    if (Rules.swamped(S, u)) l.push(["tide-high", `In the water: cannot fight, loses ${FLOOD} HP every round you move, even standing still`]);
    if (Rules.aground(S, u)) l.push(["anchor", "Aground: cannot move, easier to hit"]);
    if (u.dig) l.push(["dig", `Dug in, level ${u.dig} of ${Rules.digMax(S, u)}`]);
    return l.map(([i, t]) => `<p class="h-state">${ic(i)}<span>${t}</span></p>`).join("");
  }
  const traits = (k) => {
    const r = Object.keys(ROLE).filter((x) => UN[k][x]);
    return r.length ? `<p class="h-trait dim">${r.map((x) => ROLE[x]).join(", ")}</p>` : "";
  };
  const spot = (S, c, r) => {
    const t = Rules.tile(S, c, r);
    return Rules.called(S, t);
  };
  /** Aktueller Befehl einer Einheit in einem Satz. */
  function orderText(q) {
    const S = Game.S,
      u = q.u != null ? Rules.byId(S, q.u) : null;
    if (q.t == "m" && q.on != null) return `Boards the ${tag(Rules.byId(S, q.on))}`;
    if (q.t == "m") {
      const [c, r] = q.path[q.path.length - 1];
      return `Moves to ${spot(S, c, r).toLowerCase()}, ${many(q.path.length, "hex", "hexes")}`;
    }
    if (q.t == "a") {
      const d = Rules.byId(S, q.e),
        f = Game.fore(u, d);
      return f && f.idle ? `In reserve against ${tag(d)}` : `Attacks ${tag(d)}${f ? ` for <b class="num">${f.n}</b>` : ""}`;
    }
    if (q.t == "u") return `Goes ashore: ${tag(Rules.byId(S, q.id))}`;
    if (q.t == "b") return `Builds ${tag({ k: q.k, p: Game.p })} for <b class="num">${num(Rules.price(S, Game.p, q.k))}</b>`;
    if (q.t == "p") return `Commander: ${esc(CO[S.co[Game.p]].pw[q.i].n)}`;
    if (q.t == "x") return `Decision: ${esc(S.mis && S.mis.ask ? S.mis.ask.opts[q.i] : "")}`;
    return "";
  }
  const head = (pict, title, sub, hp = "") =>
    `<header class="h-dhead">${pict}<div><h3>${title}</h3><div class="h-dsub">${sub}</div>${hp}</div>` +
    bt("close", "bt icon h-x", ic("cross"), `aria-label="Close"`) +
    `</header>`;
  function unitCard(s) {
    const S = V(),
      P = planned(), // Werte und Zustand mit dem eingeplanten Kommandeursbefehl, die Lebenspunkte wie sie sind
      u = s.u,
      v = Rules.byId(P, u.id) || u,
      m = Rules.mhp(u),
      mine = !s.foe && u.p == Game.p && Game.planning(),
      q = mine && Game.orderOf(u);
    let more = "";
    if (mine && q)
      more += `<div class="h-order">${ic(q.t == "a" ? "attack" : "move")}<span>${orderText(q)}</span>${bt("drop", "bt", "Withdraw")}</div>`;
    else if (mine) {
      const M = Game.role() == "M",
        t = Rules.stunned(S, u) ? "" : M ? (s.go.size ? "Choose a lit hex." : "") : UN[u.k].armed ? (s.tg.length ? `${many(s.tg.length, "target")} in range.` : "No target in range.") : "";
      if (Game.holds(u))
        more += `<div class="h-order">${ic(M && UN[u.k].land ? "dig" : "check")}<span>${M ? (Rules.digMax(P, v) ? "Stays put and digs in" : "Stays put") : "Holds its fire"}</span>${bt("drop", "bt", "Withdraw")}</div>`;
      else if (t)
        more += `<div class="h-todo"><span>${t}</span>${Game.idle().some((x) => x.id === u.id) ? bt("hold", "h-link", M ? "Stay put" : "Hold fire", lay == "wide" ? `data-tip="No orders for this unit|S"` : "") : ""}</div>`;
    }
    if (UN[u.k].carry && u.p == me()) more += cargo(S, u);
    if (s.foe && s.by && s.by.length) more += hitters(S, u, s.by);
    return (
      head(
        pic(u.k, u.p, 72),
        esc(called(u)),
        `<span class="h-u h-c${u.p}">${u.nm || u.as ? UN[u.k].n : u.p ? side(u.p) : "Wild"}</span>${starsOf(u)}`,
        `<div class="h-hp">${bar(u.hp, m, u.p)}<b class="num">${u.hp}</b><span class="dim num">/${m}</span></div>`,
      ) +
      `<div class="h-dbody scroll">${states(P, v)}${more}${stats(P, v)}${guns(u.k)}${traits(u.k)}</div>`
    );
  }
  /** Ladung mit Ausladen. */
  function cargo(S, v) {
    const plan = Game.planning(),
      l = plan ? Plan.riders(S, Game.l, v) : Rules.cargo(S, v),
      c = UN[v.k].carry,
      M = plan && Game.role() == "M";
    return (
      `<div class="h-cargo">${l
        .map((x) => {
          // Auch wer erst in dieser Runde einsteigt, kann am Ziel gleich wieder hinaus
          const q = plan && Game.l.find((q) => q.t == "u" && q.id === x.id),
            aboard = x.in === v.id;
          return (
            `<div class="h-row">${pic(x.k, x.p, 40)}<span>${esc(called(x))}<small><span class="dim num">${x.hp}/${Rules.mhp(x)}</span>${q ? " going ashore" : aboard ? "" : " boarding"}</small></span>` +
            (q ? bt(`stay:${x.id}`, "bt", "Keep aboard") : M ? bt(`unload:${x.id}`, "bt", "Unload") : `<span class="dim">aboard</span>`) +
            `</div>`
          );
        })
        .join("")}${l.length < c.n ? `<p class="dim">Room for ${many(c.n - l.length, c.cl == "i" ? "infantry unit" : "land unit")}.</p>` : ""}</div>`
    );
  }
  /** Eigene Einheiten, die das gewählte Ziel treffen können; antippen erteilt oder nimmt den Befehl zurück. */
  function hitters(S, d, by) {
    const had = Plan.left(S, Game.p, Game.l, d);
    return (
      `<div class="h-by"><p><span>${had < d.hp ? (had ? `Planned fire leaves it at <b class="num">${had}</b>.` : `<b>Planned fire destroys it.</b>`) : "In your sights"}</span><span class="dim">deals</span><span class="dim">takes</span></p>` +
      by
        .map((a) => {
          const f = Game.fore(a, d),
            q = Plan.find(Game.l, a),
            set = q && q.e === d.id;
          return bt(
            `hit:${a.id}`,
            `h-row h-hit${set ? " h-set" : q ? " h-busy" : ""}${f.idle ? " h-idle" : ""}`,
            `${pic(a.k, a.p, 40)}<span>${esc(called(a))}<span class="dim num"> ${a.hp}/${Rules.mhp(a)}</span></span>` +
              (f.idle ? `<span class="h-back2 h-res">reserve</span>` : `<b class="num">−${f.n}</b><span class="num h-back2">${f.q ? "−" + f.q : "0"}</span>`) +
              (set ? ic("check") : ic("attack")),
            `aria-pressed="${!!set}" aria-label="${esc(`${called(a)}: ${f.idle ? "in reserve" : `deals ${f.n}, takes ${f.q}`}`)}"`,
          );
        })
        .join("") +
      `</div>`
    );
  }
  let peekK = ""; // Kürzel, dessen Kurzprofil die Bauliste zeigt
  function siteCard(s) {
    const S = Game.S,
      t = s.site,
      p = Game.p,
      M = Game.role() == "M",
      old = Game.l.find((q) => q.t == "b" && q.c == t.c && q.r == t.r),
      left = Game.funds(p) + (old ? Rules.price(S, p, old.k) : 0),
      free = old || Plan.sites(S, p, Game.l).some((x) => x.c == t.c && x.r == t.r);
    if (!s.list.includes(peekK)) peekK = old ? old.k : s.list.find((k) => Rules.price(S, p, k) <= left) || s.list[0];
    return (
      head(
        `<span class="h-place">${ic(t.t == "F" ? "build" : t.t == "A" ? "plane" : "anchor")}</span>`,
        Rules.called(S, t, t.t),
        M && !free ? "Blocked. Move the unit away first." : M ? `<b class="num">${num(left)}</b> to spend` : "Builds only in a round in which you move",
      ) +
      `<div class="h-yard scroll">${s.list
        .map((k, i) => {
          const c = Rules.price(S, p, k),
            set = old && old.k == k,
            dear = c > left,
            no = dear || !free || !M;
          return bt(
            "build:" + k,
            `h-item${set ? " h-set" : ""}${no ? " h-no" : ""}${dear ? " h-dear" : ""}`,
            `${pic(k, p, 44)}<span><b>${UN[k].n}</b><span class="num">${num(c)}</span></span>${set ? ic("check") : no ? ic("lock") : i < 9 && !seat ? `<kbd>${i + 1}</kbd>` : ""}`,
            `data-peek="${k}" aria-pressed="${!!set}" aria-disabled="${no}" aria-label="${UN[k].n}, ${c}${dear ? ", too expensive" : no ? ", not possible now" : ""}"`,
          );
        })
        .join("")}</div><div class="h-peek" data-n="peek">${peek(peekK)}</div>`
    );
  }
  /** Kurzprofil einer baubaren Einheit. */
  function peek(k) {
    const d = UN[k];
    return (
      `<div class="h-ptop"><b>${d.n}</b><span class="dim num">move ${d.mv}, range ${d.armed ? (d.mr > 1 ? d.mr + "–" + d.r : d.r) : "none"}, defence ${d.d}${
        d.carry ? `, carries ${d.carry.n}` : ""
      }</span></div>` + guns(k)
    );
  }
  /** Was ein Gebäude der Seite q je Runde bringt. Zehn davon gerechnet: Rules.income rundet die Summe auf Zehner. */
  const pays = (S, t, q) => Rules.income({ ...S, G: Array(10).fill({ t: t.t, o: q }) }, q) / 10;
  /** Gelände: was das Feld in den nächsten Runden erlebt, als Band wie am Pegel. */
  function tileCard(s) {
    const S = V(),
      h = Game.look(s.c, s.r),
      t = h.t,
      n = 10,
      p = me(),
      eff = (rd) => Rules.effT(t, Rules.tideAt(S, rd));
    let b = "";
    if (h.floods && S.tide.on) {
      const l = Array.from({ length: n }, (_, i) => eff(S.rd + i)),
        wet = (e) => e == "~",
        i = l.findIndex((e) => wet(e) != wet(l[0]));
      b =
        `<div class="h-strip" role="img" aria-label="Next ${n} rounds">${l.map((e) => `<i class="${wet(e) ? "h-wet" : "h-dry"}"></i>`).join("")}</div>` +
        `<p>${wet(l[0]) ? "Under water now" : "Dry now"}${i > 0 ? `, ${wet(l[i]) ? "floods" : "falls dry"} ${soon(i)}` : ""}.</p>` +
        `<p class="dim">${t.t == "b" ? "High tide covers this beach." : "Low tide opens this ground to land units. Ships on it run aground."}</p>`;
    }
    const pay = h.inc ? pays(S, t, t.o || p) : 0,
      inc = pay ? `<p>${ic("coin")}<span>Pays <b class="num">${num(pay)}</b> to its owner</span></p>` : "",
      foot = MC.foot[h.eff],
      cost = [
        ["soldier", MC.foot[h.eff]],
        ["truck", MC.wheel[h.eff]],
        ["tank", MC.track[h.eff]],
        ["boat", MC.sea[h.eff]],
      ].filter(([, c]) => c && c < 90);
    return (
      head(
        `<span class="h-place">${ic({ f: "map", m: "map", c: "flag", F: "build", A: "plane", P: "anchor", H: "star", L: "signal", R: "crate", O: "drop" }[t.t] || (WETS.includes(h.eff) ? "tide-mid" : "map"))}</span>`,
        h.name,
        PROP.includes(t.t) ? (t.o ? `<span class="h-u h-c${t.o}">${t.o == p && you() ? "Yours" : side(t.o)}</span>` : "Unclaimed") : `Defence +${h.def}`,
      ) +
      `<div class="h-dbody h-tile scroll">${h.zone ? `<p class="h-mark">${ic("flag")}<span>Marked on your chart: <b>${esc(h.zone.n)}</b></span></p>` : ""}${b}${PROP.includes(t.t) ? `<p>${ic("dig")}<span>Defence <b class="num">+${h.def}</b></span></p>` : ""}${inc}${PROP.includes(t.t) ? rests(t, p) : ""}` +
      (t.t == "R" ? `<p>${ic("crate")}<span>${t.q ? "Already searched." : "Infantry can search these ruins. No promises."}</span></p>` : "") +
      (t.t == "L" ? `<p>${ic("eye")}<span>Sees 6 hexes.</span></p>` : "") +
      (h.box ? `<p>${ic("crate")}<span>${h.box.st ? "A supply crate lies here." : `A crate comes down ${soon(h.box.at - S.rd)}.`}</span></p>` : "") +
      (cost.length ? `<p class="h-costs">${cost.map(([i, c]) => `<span>${ic(i)}<b class="num">${c}</b></span>`).join("")}<span class="dim">move cost</span></p>` : "") +
      (h.dark ? `<p class="dim">Out of sight.</p>` : "") +
      `</div>`
    );
  }
  /** Wer sich hier erholt (Sim: heal). Nur Eigene, und nur, wer in der Runde weder zieht noch feuert. */
  function rests(t, p) {
    const n = { H: 2, A: 2, c: 1, F: 1, L: 1 }[t.t],
      ship = { P: "Ships in it", O: "Ships next to it" }[t.t];
    if (!n && !ship) return "";
    return `<p>${ic("heal")}<span>${t.o == p ? "" : t.t == "O" && !t.o ? "" : "Once you own it: "}${ship || "Units that hold still and hold fire here"} recover <b class="num">${n || 2}</b> HP a round</span></p>`;
  }
  /** Was das Wasser demnächst mit dem Feld macht: { n Runden, dry fällt trocken } oder null. */
  function ahead(S, t) {
    if (!S.tide.on || !(t.fl || t.t == "b")) return null;
    const wet = (n) => Rules.effT(t, Rules.tideAt(S, S.rd + n)) == "~",
      n = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((n) => wet(n) != wet(0));
    return n ? { n, dry: wet(0) } : null;
  }
  let dosK = "";
  function dos() {
    const s = Game.sel;
    let h = "",
      k = "";
    if (s) {
      if (s.pw != null) {
        const w = CO[Game.S.co[Game.p]].pw[s.pw];
        k = "pw" + s.pw;
        h = head(`<span class="h-place">${ic("target")}</span>`, esc(w.n), `${w.c} CP`) + `<div class="h-dbody"><p>${esc(w.d)}</p><p class="h-todo">Choose the target hex.</p></div>`;
      } else if (s.un != null) {
        const x = Rules.byId(Game.S, s.un);
        k = "un" + s.un;
        h = head(pic(x.k, x.p, 72), esc(called(x)), "Going ashore") + `<div class="h-dbody"><p class="h-todo">Choose a green hex next to the transport.</p></div>`;
      } else if (s.u) {
        k = "u" + s.u.id;
        h = unitCard(s);
      } else if (s.site) {
        k = "s" + s.site.c + "," + s.site.r;
        h = siteCard(s);
      } else if (s.tile) {
        k = "t" + s.c + "," + s.r;
        h = tileCard(s);
      }
    }
    const fresh = h && E.dos.hidden;
    if (h) {
      put(E.dos, h, k);
      E.dos.dataset.k = s.site ? "site" : s.u ? (s.foe ? "foe" : "unit") : s.tile ? "tile" : "aim";
      E.dos.dataset.cols = s.site && s.list.length > 12 && lay == "wide" && W >= 1000 ? 3 : ""; // lange Listen in drei Spalten
    }
    hide(E.dos, !h);
    hud.dataset.sel = h ? E.dos.dataset.k : "";
    if (k != dosK) sheet(s && (s.site || (s.foe && s.by && s.by.length)) ? "full" : "peek", fresh);
    E.peek = E.dos.querySelector("[data-n=peek]");
    if (h && k != dosK) {
      if (lay != "wide") clearView(s);
      veil = Game.planning() && s.u && !s.foe ? { s, n: 2 } : null;
    }
    dosK = k;
  }
  let veil = null; // { s: Auswahl, n } Es ist noch zu prüfen, ob ihre Karte Ziele verdeckt
  /** Zeigt eine Hälfte die ganze Karte, bleibt die stehen: Zu sehen ist schon alles, und die Tafeln treten beiseite (.h-bare). */
  const whole = () => seat && Input.far;
  /** Rückt die Karte so weit, dass kein Zielfeld unter der Tafel der Einheit liegt; die Einheit selbst bleibt im Bild. */
  function uncover() {
    if (View.cam.busy) return;
    const { s, n } = veil,
      S = Game.S;
    veil = null;
    if (Game.sel !== s || E.dos.hidden || !Game.planning() || whole()) return;
    const b = E.dos.getBoundingClientRect(),
      up = lay == "tall", // Blatt unten: nach oben, sonst nach links
      me = View.project(s.c, s.r),
      by = View.project(s.c + 1, s.r),
      m = max(16 * U, me && by ? Math.hypot(by[0] - me[0], by[1] - me[1]) * 0.5 : 0), // ein halbes Feld
      l = [...s.go.keys(), ...s.on.keys()].map((i) => [i % S.W, floor(i / S.W)]).concat(s.tg.map((e) => [e.c, e.r]));
    let d = 0;
    for (const [c, r] of l) {
      const p = View.project(c, r);
      if (p && p[0] > b.left - m && p[0] < b.right + m && p[1] > b.top - m && p[1] < b.bottom + m) d = max(d, up ? p[1] - b.top + m : p[0] - b.left + m);
    }
    d = min(d, me ? (up ? me[1] - under - 36 * U : me[0] - (lay == "wide" ? 260 : 60) * U) : 0);
    if (d < 4) return;
    View.cam.shift(up ? 0 : -d, up ? -d : 0, 280);
    // Hinten im Bild sind die Felder kleiner als in der Mitte: einmal nachmessen
    if (n > 1) veil = { s, n: n - 1 };
  }
  /** Auf kleinen Bildern: Auswahl unter dem Blatt hervorholen. */
  function clearView(s) {
    if (s.c == null) return;
    const p = View.project(s.c, s.r);
    if (!p) return;
    const b = lay == "tall" ? H * U - 250 * U : H * U - 60 * U,
      r = lay == "flat" ? (W - (s.site ? 540 : 300)) * U : W * U;
    if (p[1] > b || p[0] > r || p[1] < 70 * U) View.cam.to(s.c, s.r, { ms: 260 });
  }

  // ---------- Blatt am unteren Rand (Handy hochkant) ----------
  let pull = null; // laufender Zug mit dem Finger
  /** Stellt das Blatt auf "peek" (nur Kopf) oder "full". */
  function sheet(m, fresh) {
    E.dos.dataset.h = m;
    E.dos.style.transform = "";
    if (fresh && lay == "tall") move(E.dos, { transform: "translateY(100%)" }, { transform: "none" }, 240, { fill: "none" });
  }
  function dragStart(e) {
    if (lay != "tall" || pull || e.target.closest("button")) return;
    const el = e.target.closest(".h-dhead") && E.dos;
    if (!el) return;
    pull = { id: e.pointerId, y: e.clientY, t: e.timeStamp, d: 0 };
    el.setPointerCapture(e.pointerId);
  }
  function dragMove(e) {
    if (!pull || e.pointerId != pull.id) return;
    pull.d = e.clientY - pull.y;
    // Nach oben über das Ende hinaus zieht es sich zäh
    const d = pull.d < 0 ? pull.d / (E.dos.dataset.h == "full" ? 6 : 2.5) : pull.d;
    E.dos.style.transition = "none";
    E.dos.style.transform = `translateY(${d}px)`;
  }
  function dragEnd(e) {
    if (!pull || e.pointerId != pull.id) return;
    const v = pull.d / max(1, e.timeStamp - pull.t),
      full = E.dos.dataset.h == "full";
    E.dos.style.transition = "";
    if (pull.d > 60 || v > 0.4) full ? sheet("peek") : Game.cancel();
    else if (pull.d < -24 || v < -0.3 || abs(pull.d) < 6) sheet(full && abs(pull.d) < 6 ? "peek" : "full");
    else sheet(E.dos.dataset.h);
    pull = null;
  }

  // ---------- Kampfvorschau am Ziel ----------
  let pin = null; // { c, r } Ziel der Vorschau
  function fore() {
    const s = Game.sel;
    let a = null,
      d = null,
      aim = false;
    if (Game.planning() && s && s.u) {
      const h = Game.hov && Game.look(Game.hov.c, Game.hov.r);
      if (h && h.fore) [a, d] = s.foe ? [h.u, s.u] : [s.u, h.u];
      else if (!s.foe && s.aim != null) d = Rules.byId(Game.S, s.aim);
      if (!s.foe && s.aim != null && d && d.id === s.aim) (a = s.u), (aim = true);
    }
    const f = a && d && Game.fore(a, d),
      // Handy hochkant: Über dem Ziel läge die Vorschau unter dem Finger und auf dem Feld. Sie tritt an die Stelle des Blatts
      dock = !!f && aim && lay == "tall";
    pin = f && !dock ? { c: d.c, r: d.r, h: 0, by: a } : null;
    hud.dataset.dock = dock ? 1 : "";
    if (!f) return hide(E.fore, true);
    const S = Game.S,
      ma = Rules.mhp(a),
      md = Rules.mhp(d),
      line = (u, hp, m, cut, gone, n, big) =>
        `<div class="h-fl${big ? " h-big" : ""}"><span class="h-u h-c${u.p}">${esc(called(u))}</span><b class="num">${n ? "−" + n : "0"}</b>${bar(hp, m, u.p, cut, gone)}` +
        `<span class="num">${max(0, hp - cut)}<span class="dim">/${m}</span></span></div>`;
    put(
      E.fore,
      line(d, f.had, md, min(f.n, f.had), d.hp - f.had, f.n, 1) +
        line(a, f.ha, ma, min(f.q, f.ha), 0, f.q) +
        `<div class="h-ffoot"><span>${
          f.idle ? "In reserve" : f.fl ? `<span class="h-pips">${"<i></i>".repeat(f.fl)}${"<i class=h-off></i>".repeat(HIT.flankMax - f.fl)}</span>Flanked +${round(f.fl * HIT.flank * 100)}%` : f.q ? "No flank" : "No return fire"
        }</span>${f.rest <= 0 && f.had > 0 ? `<span class="h-stamp">Destroyed</span>` : ""}</div>` +
        (f.had <= 0 ? `<p>${f.idle ? "It is gone before this one’s turn. The unit fires only if that fails." : "Your other orders destroy it already."}</p>` : "") +
        (f.self <= 0 ? `<p class="h-dn">Your unit is lost.</p>` : "") +
        (aim ? `<div class="h-fgo">${dock ? bt("close", "bt", "Back") : ""}${bt("fire", "bt main h-fire", `${ic("attack")}Attack`)}</div>` : ""),
    );
    const at = `${a.id}>${d.id}`,
      fresh = E.fore.hidden || E.fore.dataset.at != at;
    E.fore.dataset.at = at;
    if (E.fore.hidden) {
      hide(E.fore, false);
      if (!calm()) E.fore.firstElementChild.animate([{ opacity: 0.4 }, { opacity: 1 }], 120);
    }
    if (dock) {
      was = E.fore.style.transform = "";
      // Das Ziel soll zwischen Leiste und Vorschau zu sehen sein; Ziele und Warnungen treten solange zurück (hud.css)
      const p = View.project(d.c, d.r),
        m = 32 * U,
        y0 = E.duel.getBoundingClientRect().bottom + m,
        y1 = E.fore.getBoundingClientRect().top - m;
      if (!fresh) return;
      if (!p) return View.cam.to(d.c, d.r, { ms: 260 });
      const x = min(max(p[0], m), W * U - m);
      if (p[1] < y0 || p[1] > y1 || x != p[0]) View.cam.shift(x - p[0], (y0 + y1) / 2 - p[1], 260);
      return;
    }
    pin.h = E.fore.offsetHeight; // Zeilen und Knopf wechseln mit der Lage
    // Am rechten Rand reichte sie sonst bis über das Blatt der eigenen Einheit, in einer halben Bildbreite auch über die Warnungen
    pin.wall = (seat || lay == "wide") && !E.dos.hidden ? [E.dos.offsetLeft, E.dos.offsetTop + E.dos.offsetHeight] : [W * U, 0];
    const l = seat ? [...E.alerts.children].map((e) => e.getBoundingClientRect()) : [];
    pin.sign = l.length ? [min(...l.map((b) => b.left)), max(...l.map((b) => b.right)), max(...l.map((b) => b.bottom))] : null;
    place();
  }
  let was = "";
  /** Schiebt die Vorschau an ihr Ziel; läuft jedes Bild, liest kein Layout. */
  function place() {
    if (!pin) return;
    const p = View.project(pin.c, pin.r, 1.1);
    if (!p) return;
    const w = 236 * U,
      h = pin.h,
      low = H * U - h - (lay == "tall" ? 90 : lay == "flat" ? 64 : 12) * U, // tiefste erlaubte Oberkante
      side = (right) => max(8, min(right - w - 8, p[0] - w / 2)),
      sign = pin.sign && side(pin.wall[0]) < pin.sign[1] + 6 && side(pin.wall[0]) + w > pin.sign[0] - 6 ? pin.sign[2] + 6 * U : 0, // unter die Warnungen
      top = min(max(sign, (lay == "wide" ? 110 : 60) * U), max(0, low)), // reicht der Platz nicht, liegt sie über der Kopfleiste
      fit = (y) => max(top, min(low, y));
    let x, y, at;
    if (lay == "flat") {
      // Quer ist über und unter dem Ziel kein Platz: daneben, möglichst auf der freien linken Seite
      const l = p[0] - w - 46 * U;
      at = "side";
      x = l > 6 ? l : min(p[0] + 46 * U, W * U - w - 6);
      y = fit(p[1] - h / 3);
    } else {
      pin.miss = top + h + 14 * U - p[1];
      at = pin.miss > 0 ? "under" : "over"; // oben kein Platz: unter das Ziel
      const q = at == "under" ? View.project(pin.c, pin.r, -1.1) || p : p;
      y = fit(at == "under" ? q[1] + 12 * U : p[1] - h - 14 * U);
      x = side(y < pin.wall[1] ? pin.wall[0] : W * U);
    }
    x = round(x);
    y = round(y);
    const s = x + "," + y + at;
    if (s == was) return;
    was = s;
    E.fore.style.transform = `translate(${x}px,${y}px)`;
    E.fore.style.setProperty("--tail", round(max(12, min(w - 12, p[0] - x))) + "px");
    E.fore.dataset.side = at;
  }

  // ---------- Kurzauskunft zu einem Feld ----------
  // Am Rechner das Feld unter dem Zeiger; mit dem Finger für einen Moment das Ziel des Zugs, der gerade befohlen wurde
  let glance = null, // { c, r, n Felder weit, k Gattung }
    glanceT = 0;
  function glimpse(q) {
    if (q.t != "m" || q.on != null || !root.classList.contains("touch")) return;
    const [c, r] = q.path[q.path.length - 1];
    glance = { c, r, n: q.path.length, k: Rules.byId(Game.S, q.u).k };
    clearTimeout(glanceT);
    glanceT = setTimeout(() => ((glance = null), need("look")), 2800);
    need("look");
  }
  function look() {
    const touch = root.classList.contains("touch"),
      at = touch ? glance : lay == "wide" && Game.hov,
      h = at && Game.look(at.c, at.r);
    if (!h) return hide(E.look, true);
    const u = touch ? null : h.u,
      // Wer dorthin ziehen soll und was das Wasser dort bald mit ihm macht
      k = touch ? at.k : h.move && Game.sel.u.k,
      w = k && ahead(planned(), h.t),
      wet = w && (w.dry ? UN[k].sea : UN[k].land && !UN[k].bridge && !/swim|hover/.test(UN[k].mc));
    let s = `<b>${h.name}</b>${touch && !h.def ? "" : `<span class="dim">defence +${h.def}</span>`}`;
    if (u) s = `<span class="h-u h-c${u.p}">${esc(called(u))}</span><b class="num">${u.hp}/${Rules.mhp(u)}</b>${u.dig ? `<span class="dim">dug in ${u.dig}</span>` : ""}` + s;
    if (touch || h.move) s += `<span>${ic("move")}${h.move && h.move.on != null ? "board" : many(touch ? at.n : h.move.path.length, "hex", "hexes")}</span>`;
    if (wet && w.n < 6 && !(h.move && h.move.on != null)) s += `<span${w.n < 3 ? ' class="h-dn"' : ""}>${ic(w.dry ? "tide-low" : "tide-high")}${w.dry ? "falls dry" : "floods"} ${soon(w.n)}</span>`;
    if (h.zone && !touch) s += `<span class="h-mark">${ic("flag")}${esc(h.zone.n)}</span>`;
    if (h.danger) s += `<span class="h-dn">${ic("target")}in reach of ${h.danger}</span>`;
    put(E.look, s);
    hide(E.look, false);
  }

  // ---------- Werkzeuge, Abschluss, Abspielen ----------
  // Symbol, Name, Taste, Aufschrift im Blatt „More“, Aufschrift am Pult (nur für Finger, sonst hilft der Zeiger)
  const TOOL = {
    undo: ["undo", "Undo", "Ctrl Z"],
    redo: ["redo", "Redo", "Ctrl Y"],
    next: ["next", "Next unit without orders", "N", "", "Next"],
    staff: ["chat", "Fill in the missing orders", "T", "Fill in orders", "Fill in"],
    danger: ["target", "Enemy reach", "G", "", "Reach"],
    orders: ["flag", "Orders", "O"],
    log: ["log", "Battle log", "L", "", "Log"],
    goals: ["star", "Objectives", ""],
    map: ["map", "Chart", ""],
    sound: ["sound", "Sound", ""],
  };
  function tools() {
    hide(E.tools, !!seat || Game.mode == "hot");
    if (E.tools.hidden) return;
    const plan = Game.planning(),
      small = lay != "wide",
      n = plan ? Game.idle().length : 0,
      dis = { undo: !Game.canUndo() || !plan, redo: !Game.canRedo() || !plan, next: !n, staff: !n, danger: !plan, orders: !plan },
      press = { danger: Game.danger, log: open == "log", orders: open == "orders", map: open == "map" },
      l = small ? ["redo", "staff", "danger", "orders", "log", "map", "sound"] : ["undo", "redo", "next", "staff", "danger", "orders", "log"];
    if (tiny()) l.unshift("undo");
    if (small) l.push("goals");
    const quiet = typeof Snd != "undefined" && Snd.quiet;
    put(
      E.tools,
      l
        .map((k) => {
          const [i, t, key, more, desk] = TOOL[k],
            c = k == "next" && n ? n : k == "orders" && plan && Game.l.length ? Game.l.length : 0;
          return bt(
            k,
            "h-tool",
            ic(k == "sound" && quiet ? "mute" : i) + `<span class="h-tname">${(small ? more : desk) || t}</span>` + (c && !small ? `<b class="num h-count">${c}</b>` : ""),
            `aria-label="${t}" ${small ? "" : `data-tip="${t}${key ? `|${key}` : ""}"`} ${dis[k] ? "disabled" : ""} ${k in press ? `aria-pressed="${!!press[k]}"` : ""}`,
          );
        })
        .join(""),
    );
  }
  /** Handy hochkant mit großer Schrift: Rückgängig passt nicht mehr in die Leiste. */
  const tiny = () => lay == "tall" && W < 350,
    RATE = [1, 1.5, 2, 3];
  function act() {
    if (seat) return Seat.act();
    if (Game.mode == "hot") return void (put(E.act, Game.phase == "play" ? Split.legend() : ""), (E.act.dataset.k = Game.phase));
    const k = Game.phase,
      small = lay != "wide",
      S = V();
    let s = "";
    if (k == "plan") {
      const n = Game.idle().length,
        l = Game.l.length,
        M = Game.role() == "M";
      if (small)
        s +=
          (tiny() ? "" : bt("undo", "bt icon", ic("undo"), `aria-label="Undo" ${Game.canUndo() ? "" : "disabled"}`)) +
          bt("next", "bt icon", ic("next") + (n ? `<b class="num h-count">${n}</b>` : ""), `aria-label="Next unit without orders" ${n ? "" : "disabled"}`) +
          bt("panel:more", "bt icon", ic("plus"), `aria-label="More" aria-expanded="${open == "more"}"`);
      s += bt(
        "end",
        "bt main h-commit" + (coastT ? " h-coast" : ""),
        `${ic(SIGN[M ? "M" : "A"])}<span><b>Commit<span class="h-long"> ${M ? "moves" : "attacks"}</span></b><small class="num">${
          n ? (lay == "tall" ? `${n} idle` : `${many(n, "unit")} without orders`) : l ? many(l, "order") + (lay == "tall" ? "" : " given") : lay == "tall" ? "No orders" : "Nothing to order"
        }${coastT && lay != "tall" ? `<span class="h-on">, moving on</span>` : ""}</small></span>`,
      );
    } else if (k == "wait" && Game.mode != "replay") {
      const f = 3 - Game.me;
      s = `<div class="h-wait slate" role="status">${emb(f)}<span>${Game.mode == "net" ? `Waiting for ${side(f)}` : `${side(f)} is planning`}</span><i class="h-sweep"></i></div>`;
    } else if (k == "play" || (Game.mode == "replay" && k == "wait")) {
      // Eine Partie sieht sich auch an, wer die Maus seit Stunden nicht angefasst hat: Dort stehen die Tasten auf den Knöpfen
      const rerun = Game.mode == "replay",
        on = rerun ? " h-keyed" : "",
        cap = (t) => (rerun ? `<kbd aria-hidden="true">${t}</kbd>` : "");
      s =
        bt("pause", "bt icon" + on, ic(Game.pause ? "play" : "pause") + cap("P"), `aria-label="${Game.pause ? "Resume" : "Pause"}" data-tip="${Game.pause ? "Resume" : "Pause"}|P"`) +
        bt("rate", "bt num" + on, `${Game.rate}×${cap("R")}`, `aria-label="Speed ${Game.rate}" data-tip="Playback speed|R"`) +
        bt("skip", "bt icon" + on, ic("fast") + cap("X"), `aria-label="Skip this event" data-tip="Next event|X"`) +
        bt("skipall", "bt h-all" + on, `${ic("skip")}<span>Skip</span>${cap("Shift X")}`, `aria-label="Skip the rest of the round" data-tip="To the end of the round|Shift X"`);
    }
    put(E.act, s);
    E.act.dataset.k = k;
    hide(E.sure, !(k == "plan" && sure));
    if (k == "plan" && sure)
      put(
        E.sure,
        `<p><b>${many(sure, "unit has", "units have")} no orders.</b> ` +
          (Game.role() == "M" ? `${sure == 1 ? "It stays" : "They stay"} put. Land units dig in.` : `${sure == 1 ? "It holds its" : "They hold their"} fire.`) +
          `</p>` +
          `<div>${bt("idle", "bt", "Show me")}${bt("endnow", "bt main", "Commit anyway")}</div>` +
          bt("noask", "h-link", "Don't ask again"),
      );
  }
  /** Planung abschließen, bei Einheiten ohne Befehl mit Rückfrage. Zweites Mal: ohne. */
  function end(force) {
    if (!Game.planning()) return false;
    const n = Game.idle().length;
    if (n && !sure && !force && Save.get("confirm")) {
      sure = n;
      shut();
      snd("open");
      need("act");
      flush();
      if (document.activeElement && document.activeElement.dataset.a == "end") E.sure.querySelector(".main").focus();
      return false;
    }
    sure = 0;
    need("act");
    const ok = Game.end();
    if (ok) snd("end");
    return ok;
  }

  // ---------- Leere Runden ----------
  // Gibt es nichts zu befehlen, läuft die Runde nach kurzer Frist von selbst weiter. Jede Eingabe hält sie an: Dann will der
  // Spieler sich umsehen, und die Runde wartet auf ihn. Nur allein gegen den Rechner.
  const COAST = 1800;
  let coastT = 0, // laufende Frist
    kept = 0, // Runde, in der der Spieler bleiben wollte
    drift = false; // Diese Runde lief von selbst weiter
  /** Nichts zu tun: keine Einheit ohne Befehl, kein Geld für die Werften, kein nützlicher Kommandeursbefehl, keine offene Frage. */
  function vacant() {
    if (!Save.get("flow") || !Game.planning() || !/^(ai|camp)$/.test(Game.mode)) return false;
    const { S, p, l } = Game;
    return (
      kept != S.rd &&
      !l.length &&
      !ask &&
      !(S.mis && S.mis.ask) &&
      !Game.idle().length &&
      !(Game.role() == "M" && Plan.sites(S, p, l).some((t) => Rules.yard(S, t, p).some((k) => Rules.price(S, p, k) <= Game.funds(p)))) &&
      !(CO[S.co[p]] && CO[S.co[p]].pw.some((w, i) => powState(S, p, i)[0] == "ready"))
    );
  }
  const still = () => on && vacant() && !modal() && !hintK && !open && !Game.sel && !document.hidden && !(typeof Menu != "undefined" && Menu.page);
  function coast() {
    clearTimeout(coastT);
    coastT = 0;
    if (Game.phase == "plan") drift = false;
    if (!still()) return;
    coastT = setTimeout(() => {
      coastT = 0;
      need("act");
      if (!still()) return;
      drift = true;
      end(1);
    }, COAST);
    need("act");
  }
  /** Der Spieler ist da: Diese Runde wartet auf ihn. */
  function stay() {
    if (!on || Game.phase != "plan") return;
    kept = Game.S.rd;
    if (!coastT) return;
    clearTimeout(coastT);
    coastT = 0;
    // Den Knopf nicht neu zeichnen: Vielleicht wird er gerade gedrückt
    const b = E.act.querySelector(".h-coast");
    if (b) b.classList.remove("h-coast");
  }

  // ---------- Übersichtskarte ----------
  let miniT = 0;
  function mini() {
    if (!E.mini.clientWidth) return;
    const S = V(),
      T = { ...S, U: S.U.filter((u) => u.in == null && !Game.veiled(u)) }; // nur Sichtbares
    Mini.draw(E.mini, T, { lvl: Rules.lvl(planned()) });
    E.cam.parentNode.setAttribute("viewBox", `0 0 ${E.mini.clientWidth} ${E.mini.clientHeight}`);
    camera(1);
  }
  let camWas = "";
  /** Kameraausschnitt als Rahmen; nur wenn sich die Kamera bewegt hat. */
  function camera(force) {
    const S = V(),
      w = E.mini._w,
      h = E.mini._h;
    if (!w || !S) return;
    const kx = Hex.X * (S.W + 0.5),
      ky = 1.5 * (S.H - 1) + 2,
      k = min(w / kx, h / ky),
      x = (w - kx * k) / 2 + (Hex.X / 2) * k,
      y = (h - ky * k) / 2 + k,
      s = View.rect().map(([a, b]) => `${round(max(1, min(w - 1, x + a * k)))},${round(max(1, min(h - 1, y + b * k)))}`).join(" ");
    if (s == camWas && !force) return;
    camWas = s;
    E.cam.setAttribute("points", s);
  }
  function miniGo(e) {
    const b = E.mini.getBoundingClientRect(),
      h = Mini.pick(E.mini, V(), e.clientX - b.left, e.clientY - b.top);
    View.cam.to(h.c, h.r, { ms: e.type == "pointerdown" ? 260 : 0 });
  }

  // ---------- Logbuch ----------
  let LOG = [], // je Runde { rd, l: [{ i: Symbol, h: Text, c, r }] }
    page = 0; // Runde, in die gerade geschrieben wird
  function note(i, h, c, r) {
    let b = LOG[LOG.length - 1];
    if (!b || b.rd != page) LOG.push((b = { rd: page, l: [] }));
    if (LOG.length > 12) LOG.shift();
    b.l.push({ i, h, c, r });
    if (open == "log") need("panel");
  }
  /** Trägt die letzten n Runden aus dem Befehlsprotokoll nach, wie sie von hier aus zu sehen waren. */
  function books(n) {
    if (Game.log.length && Game.mode != "replay")
      Game.recall(
        Game.viewer,
        (e, o, S) => {
          if (n == 1 && e.e == "die") toll[e.p]++;
          chronicle(e, o, S);
        },
        0,
        n,
      );
  }
  const RUIN = {
      gold: (n) => `finds ${n} in the ruins`,
      militia: () => "finds volunteers in the ruins",
      cp: () => "finds enemy papers in the ruins",
      relic: () => "finds an old standard in the ruins",
      ambush: () => "walks into an ambush in the ruins",
      mine: () => "steps on a mine in the ruins",
    },
    CRATE = {
      gold: (n) => `opens a crate: ${n} in cash`,
      vet: () => "opens a crate: training manuals, well thumbed",
      cp: () => "opens a crate: signal books",
      unit: () => "opens a crate: somebody was in it",
      intel: () => "opens a crate: enemy positions",
      mine: () => "opens a crate. It was a mine",
    },
    WHY = { flood: "the water", wave: "the wave", strike: "the strike", mine: "a mine" },
    FIZZ = { down: "fire held, the target is already gone", range: "target out of reach", stun: "blacked out", aground: "aground", unload: "no room to unload", way: "no way through" },
    NOYARD = { yard: "the yard was blocked", fund: "the money was gone", lost: "the yard was lost" },
    COME = {
      rise: (u) => `${tag(u)} takes up arms`,
      reinforce: (u) => `${tag(u)} arrives`,
      join: (u) => `${tag(u)} joins ${side(u.p)}`,
      ambush: (u) => `${tag(u)} breaks cover`,
      leviathan: () => "The Leviathan surfaces",
    };
  /** Schreibt ein Ereignis ins Logbuch. o.hA, o.hD, o.hide: Beteiligte, die diese Seite nicht sieht. */
  function chronicle(e, o, S = Game.V, p = Game.viewer) {
    page = S.rd;
    const u = e.id != null ? Rules.byId(S, e.id) : null,
      tn = (c, r, t = Rules.tile(S, c, r)) => Rules.called(S, t, t.t).toLowerCase();
    switch (e.e) {
      case "fight": {
        const a = o.hA ? "Unseen guns" : tag(e.A),
          s = o.hA ? "" : "s",
          d = o.hD ? "something out of sight" : tag(e.D),
          x = o.hD ? { c: e.A.c, r: e.A.r } : e.D;
        return note(
          e.hd <= 0 ? "skull" : "attack",
          `${a} ${o.hD ? `fire${s} on ${d}` : e.hd <= 0 ? `destroy${s} ${d}` : `hit${s} ${d} for <b class="num">${e.n}</b>`}` +
            (o.hA ? "" : e.ha <= 0 ? ", and is lost" : e.q ? `, takes <b class="num">${e.q}</b>` : "") +
            ".",
          x.c,
          x.r,
        );
      }
      case "hit":
        return u && note(e.hp <= 0 ? "skull" : "warn", e.hp <= 0 ? `${tag(u)} is lost to ${WHY[e.why]}.` : `${tag(u)} loses <b class="num">${e.n}</b> to ${WHY[e.why]}.`, u.c, u.r);
      case "contact":
        return u && note("eye-off", `${tag(u)} runs into hidden enemies.`, e.c, e.r);
      case "cap":
        return note("capture", `${side(e.p)} takes the ${tn(e.c, e.r)}.`, e.c, e.r);
      case "siege":
        return note("warn", `${side(e.p)} stands in the enemy headquarters.`, e.c, e.r);
      case "relief":
        return note("check", `The headquarters of ${side(e.p)} is free again.`);
      case "ruin":
        if (o.hide) return note("crate", "Somebody has been through the ruins.", e.c, e.r);
        return u && RUIN[e.k] && note("crate", `${tag(u)} ${RUIN[e.k](e.n)}.`, e.c, e.r);
      case "box":
        if (e.st == "call") return note("crate", "A supply drop is on its way.", e.c, e.r);
        if (o.hide) return note("crate", "Somebody got to the supply drop.", e.c, e.r);
        return e.st == "open" && u && CRATE[e.k] && note("crate", `${tag(u)} ${CRATE[e.k](e.n)}.`, e.c, e.r);
      case "spawn":
        if (e.why == "build") {
          // Passt sie nicht in die Werft, steht die Einheit daneben: Aus welcher sie kommt, sagt die nächste eigene
          const { c, r, k, p } = e.u,
            far = (t) => Hex.d0(t.c, t.r, c, r),
            dock = S.G.filter((t) => t.o == p && YARD[t.t] && YARD[t.t](UN[k])).sort((a, b) => far(a) - far(b))[0] || { c, r };
          return note("build", `${tag(e.u)} leaves the ${tn(dock.c, dock.r)}.`, c, r);
        }
        return COME[e.why] && note("flag", COME[e.why](e.u) + ".", e.u.c, e.u.r);
      case "gone":
        return u && note("flag", `${tag(u)} is out.`, e.c, e.r);
      case "name":
        return u && note("star", `${UN[u.k].n} earns the name <b>${esc(e.nm)}</b>.`, u.c, u.r);
      case "stun":
        return u && note("warn", `${tag(u)} goes dark.`, u.c, u.r);
      case "defect":
        return u && note("flag", `${tag(u)} changes sides.`, u.c, u.r);
      case "fizzle":
        if (e.k) return note("cross", `${UN[e.k].n} not built: ${NOYARD[e.why]}.`, e.c, e.r);
        return u && (!p || u.p == p) && note("cross", `${tag(u)}: ${FIZZ[e.why] || "nothing happens"}.`, u.c, u.r);
      case "power":
        return note("cp", `${esc(CO[e.co].n)}: <b>${esc(CO[e.co].pw[e.i].n)}</b>.`, e.c, e.r);
      case "tide":
        return note(e.v > 0 ? "tide-high" : e.v < 0 ? "tide-low" : "tide-mid", `${TIDEN[e.v]}.`);
      case "wx":
        return note("wx-" + e.k, `${WX[e.k].n}.`);
      case "say": {
        const f = fig(e.who);
        return note("chat", `<b>${esc(f ? f.n : e.who)}:</b> ${esc(e.t)}`);
      }
    }
  }

  // ---------- Tafeln: Logbuch, Befehle, Pegel, Ziele, Kommandeure ----------
  const tideW = () => (lay == "wide" ? gw + 72 : lay == "tall" ? W - 28 : 372);
  const jump = (c, r) => (c == null ? "" : `jump:${c},${r}`);
  /** Punktestand als Zeile mit Skala. */
  const cpLine = (cp, plan) => `<div class="h-cpline"><b class="num">${f1(floor(cp * 10) / 10)}</b>${ruler(cp, plan, 240, 12)}<span class="dim">CP</span></div>`;
  const PANEL = {
    log() {
      const l = LOG.slice(-6)
        .reverse()
        .filter((b) => b.l.length)
        .map(
          (b) =>
            `<h4>Round <span class="num">${b.rd}</span></h4><ol>${b.l
              .map((x) => {
                const s = `${ic(x.i)}<span>${x.h}</span>`;
                return `<li>${x.c == null ? `<div class="h-line2">${s}</div>` : bt(jump(x.c, x.r), "h-line2", s)}</li>`;
              })
              .join("")}</ol>`,
        );
      return [
        "Battle log",
        (Game.planning() && Game.log.length ? bt("again", "bt h-again", `${ic("play")}<span>Watch round <span class="num">${Game.S.rd - 1}</span> again</span>`) : "") +
          (l.join("") || `<p class="dim">${V().rd > 1 ? "Nothing worth writing down so far." : "Nothing has happened yet. Enjoy it."}</p>`),
      ];
    },
    orders() {
      const S = Game.S,
        l = Game.planning() ? Game.l : [];
      return [
        "Orders",
        l.length
          ? `<ol>${l
              .map((q, i) => {
                const u = q.u != null ? Rules.byId(S, q.u) : null,
                  I = { m: "move", a: "attack", u: "drop", b: "build", p: "cp", x: "chat" }[q.t],
                  c = u ? [u.c, u.r] : q.c != null ? [q.c, q.r] : null,
                  s = `${ic(I)}<span>${u ? tag(u) + ": " : ""}${orderText(q).replace(/^[A-Z]/, (x) => (u ? x.toLowerCase() : x))}</span>`;
                return `<li>${c ? bt(jump(...c), "h-line2", s) : `<div class="h-line2">${s}</div>`}${bt("remove:" + i, "bt icon h-x", ic("cross"), `aria-label="Withdraw"`)}</li>`;
              })
              .join("")}</ol>` + bt("clear", "h-link", "Withdraw all orders")
          : `<p class="dim">No orders yet. The enemy is hoping it stays that way.</p>`,
      ];
    },
    tide() {
      const S = planned(),
        w = tideW(),
        n = max(8, min(DAY, floor((w - 50) / 27))),
        [a, b] = tideText(S),
        x = WX[S.wx.k],
        [, d] = wxText(S),
        N = [...Array(DAY).keys()].map((i) => S.rd + i).filter((r) => Rules.night(S, r)),
        l = Rules.tideAt(S);
      return [
        `${a}, ${b}`,
        `<span class="h-curve" data-n0="${n}">${chart(S, w, 124, n, "p", 2)}</span>` +
          `<dl><dt${l > 0 ? ' class="h-hl"' : ""}>${ic("tide-high")}High tide</dt><dd>Beaches go under. Land units caught there cannot fight and lose ${FLOOD} HP every round you move. Subs enter the shallows.</dd>` +
          `<dt${l < 0 ? ' class="h-hl"' : ""}>${ic("tide-low")}Low tide</dt><dd>The flats fall dry and carry land units. Ships on them run aground.</dd>` +
          `<dt>${ic("wx-" + S.wx.k)}${x.n}</dt><dd>${x.d}${d ? ` ${d[0].toUpperCase() + d.slice(1)}.` : ""}</dd>` +
          (N.length ? `<dt>${ic("night")}Night</dt><dd>${N[0] == S.rd ? "Now" : `From round ${N[0]}`}. Everyone sees one hex less.</dd>` : "") +
          `</dl>`,
      ];
    },
    goals() {
      const S = V();
      return ["Objectives", `<ul class="h-list">${goalList(S)}</ul>${clock(S)}`];
    },
    co() {
      const S = V(),
        p = Game.phase == "plan" ? Game.p : me(),
        c = CO[S.co[p]],
        f = 3 - p,
        g = CO[S.co[f]];
      if (!c) return ["Commander", ""];
      const q = Game.planning() && Game.l.find((q) => q.t == "p");
      return [
        esc(`${c.rank} ${c.n}`),
        `<p>${esc(c.pd)}</p>${cpLine(S.cp[p], q ? c.pw[q.i].c : 0)}` +
          c.pw
            .map((w, i) => {
              const [st, why] = powState(S, p, i),
                bad = harm(st, i);
              return bt(
                "power:" + i,
                `h-full h-power h-p-${st}`,
                `<b class="num">${w.c}</b><span><b>${esc(w.n)}</b><span>${esc(w.d)}</span>${bad ? `<span class="h-harm">${bad}</span>` : ""}${why ? `<span class="dim">${why}</span>` : ""}</span>${st == "plan" ? ic("check") : w.role != "*" ? ic(SIGN[w.role]) : ""}`,
                `aria-pressed="${st == "plan"}"`,
              );
            })
            .join("") +
          // Wo oben kein Platz für den Gegner ist, steht er hier
          (g && !seat && (lay != "wide" || W < 1120)
            ? bt(
                "panel:foe",
                "h-versus",
                `<span class="h-face">${face(S.co[f], mood[f])}</span><span><b>${esc(`${g.rank} ${g.n}`)}</b> <span class="num">${floor(S.cp[f])} CP</span><span class="dim">${esc(g.pw.map((w) => `${w.n} ${w.c}`).join(", "))}</span></span>${ic("next")}`,
              )
            : ""),
      ];
    },
    cmd: () => Seat.menu(),
    /** Der gegnerische Kommandeur: was er kann, und wann er es darf. */
    foe() {
      const S = V(),
        f = 3 - (Game.phase == "plan" ? Game.p : me()),
        c = CO[S.co[f]],
        when = (w) =>
          (w.role == "*" ? "Any round." : `Only in a round in which ${words(f, w.role == "M").replace(/^They/, "they")}.`) +
          (S.cp[f] < w.c ? ` ${f1(w.c - S.cp[f])} more CP to go.` : "");
      if (!c) return ["Enemy commander", ""];
      return [
        esc(`${c.rank} ${c.n}`),
        `<p>${esc(c.pd)}</p>${cpLine(S.cp[f], 0)}` +
          c.pw
            .map(
              (w) =>
                `<div class="h-full h-power${S.cp[f] >= w.c ? " h-p-able" : ""}"><b class="num">${w.c}</b><span><b>${esc(w.n)}</b><span>${esc(w.d)}</span><span class="dim">${when(w)}</span></span>${w.role != "*" ? ic(SIGN[w.role]) : ""}</div>`,
            )
            .join(""),
      ];
    },
  };
  function panel() {
    hud.dataset.open = open;
    const f = PANEL[open];
    if (f) {
      const [t, s] = f();
      put(E.panel, `<header><h3>${t}</h3>${bt("shut", "bt icon h-x", ic("cross"), `aria-label="Close"`)}</header><div class="scroll">${s}</div>`, open);
      E.panel.dataset.k = open;
    }
    const was = E.panel.hidden;
    hide(E.panel, !f);
    if (f && was) move(E.panel, { opacity: 0, transform: `translateY(${lay == "wide" ? 6 : 24}px)` }, { opacity: 1, transform: "none" }, 180, { fill: "none" });
  }
  function show(name) {
    open = open == name ? "" : name;
    if (open) hush();
    snd(open ? "open" : "close");
    if (lay != "wide" && open && Game.sel) Game.cancel();
    if (sure) (sure = 0), need("act");
    need("panel tools co act mini");
  }
  const shut = () => {
    if (!open) return false;
    open = "";
    need("panel tools co act");
    return true;
  };

  // ---------- Kurze Meldungen ----------
  let toastT = 0;
  function toast(t, k) {
    put(E.toast, `${ic({ no: "cross", warn: "warn", info: "signal" }[k] || "signal")}<span>${esc(t)}</span>`);
    E.toast.dataset.k = k;
    const fresh = E.toast.hidden;
    hide(E.toast, false);
    if (fresh) move(E.toast, { opacity: 0, transform: "translate(-50%,8px)" }, { opacity: 1, transform: "translate(-50%,0)" }, 160, { fill: "none" });
    else if (k == "no" && !calm())
      E.toast.animate([{ transform: "translate(-50%,0)" }, { transform: "translate(calc(-50% + 5px),0)" }, { transform: "translate(calc(-50% - 4px),0)" }, { transform: "translate(-50%,0)" }], 180);
    speak(t);
    clearTimeout(toastT);
    toastT = setTimeout(() => hide(E.toast, true), 1500 + t.length * 38);
  }

  // ---------- Zwischentitel ----------
  let cut = null; // beendet den laufenden Titel sofort
  /**
   * Zeigt einen Titel quer im oberen Drittel. o: { i Symbol, t Titel, s Zeile darunter, p Seite, k Art, hold ms sichtbar,
   * wait ms, die das Abspielen aufhält }. Beim Vorspulen erscheint nichts.
   */
  function banner(o) {
    if (cut) cut();
    if (Game.rush || !on) return;
    const v = 1 / max(1, Game.rate || 1),
      hold = (o.hold || 900) * v,
      el = E.ban;
    el._s = "";
    put(el, o.html || `<div class="h-bin">${o.p ? emb(o.p) : ""}${o.i ? ic(o.i) : ""}<div><b>${o.t}</b>${o.s ? `<span>${o.s}</span>` : ""}</div></div>`);
    el.className = `h-ban h-k-${o.k || "line"}${o.p ? " h-b" + o.p : ""}`;
    hide(el, false);
    const x = o.p == 2 ? 60 : o.p == 1 ? -60 : 0,
      run = move(el, { opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: "none" }, 200);
    let t1 = 0;
    const off = () => {
      clearTimeout(t1);
      if (cut != stop) return;
      cut = null;
      const a = move(el, { opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${-x / 2}px)` }, 140);
      a.onfinish = () => cut || hide(el, true);
    };
    let ok = null;
    const stop = () => {
      run.cancel();
      off();
      ok && ok();
    };
    cut = stop;
    t1 = setTimeout(off, hold);
    if (!o.wait) return;
    return new Promise((r) => {
      ok = r;
      setTimeout(r, o.wait * v);
    });
  }
  let noteT = 0;
  /** Kleine Notiz unter dem Pegel (Eroberung, Ziel erreicht, Name): hält nichts auf. */
  const slip = (i, h, p) => slips([[i, h, p]]);
  /** Kurze Meldungen [Zeichen, Text, Seite] unter dem Pegel; mehrere auf einmal stehen untereinander. */
  function slips(l) {
    if (Game.rush > 1 || !on || !l.length) return;
    E.note._s = "";
    put(E.note, l.map(([i, h, p]) => `<div class="slate${p ? " h-b" + p : ""}">${p ? emb(p) : ""}${ic(i)}<span>${h}</span></div>`).join(""));
    hide(E.note, false);
    move(E.note, { opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }, 180);
    clearTimeout(noteT);
    noteT = setTimeout(() => hide(E.note, true), (1800 + 800 * l.length) / max(1, Game.rate || 1));
  }
  const words = (p, m) => (you() ? (p == me() ? "You " : "They ") + (m ? "move" : "attack") : `${side(p)} ${m ? "moves" : "attacks"}`),
    /** Wer was tut, als Satz: „You move.“ oder, wo beide Seiten zuschauen, „Meridian moves, Cinder attacks.“ */
    roles = (m) => words(me(), m) + (Game.mode == "hot" ? `, ${words(3 - me(), !m)}.` : ".");
  const CUE = {
    say: (e) => (Game.mode == "replay" || Game.encore ? null : dialog(e)),
    phase: (e) => banner({ p: e.p, i: SIGN[e.k == "move" ? "M" : "A"], t: words(e.p, e.k == "move"), hold: 800, wait: 420 }),
    round(e) {
      // Runde, Gezeiten, Nacht und Wetter kommen zusammen: ein Titel, das Wichtigste groß
      const S = Game.S,
        l = Rules.tideAt(S, e.rd),
        l0 = Rules.lvl(Game.V),
        n = Rules.night(S, e.rd),
        n0 = Rules.night(S, e.rd - 1),
        wx = S.wx.k != Game.V.wx.k && S.rd == e.rd ? S.wx.k : "",
        m = (S.rd == e.rd ? S.mp : 3 - Game.V.mp) == me(),
        role = roles(m);
      if (S.over) return;
      if (l != l0)
        return banner({ k: "tide", i: l > 0 ? "tide-high" : l < 0 ? "tide-low" : "tide-mid", t: TIDEN[l], s: `${l > 0 ? "Beaches go under." : l < 0 ? "The flats fall dry." : l0 > 0 ? "The beaches are back." : "The flats are gone."} ${role}`, hold: 1900, wait: 500 });
      if (n != n0) return banner({ k: "tide", i: n ? "night" : "day", t: n ? "Night" : "Daybreak", s: `${n ? "Everyone sees less." : "Everyone sees again."} ${role}`, hold: 1600, wait: 400 });
      if (wx) return banner({ k: "tide", i: "wx-" + wx, t: WX[wx].n, s: `${WX[wx].d} ${role}`, hold: 1700, wait: 400 });
      return banner({ k: "round", t: `Round ${e.rd}`, s: role, hold: 1000, wait: 200 });
    },
    power(e) {
      const c = CO[e.co],
        w = c.pw[e.i];
      snd("stamp");
      return banner({
        k: "power",
        p: e.p,
        html: `<div class="h-face">${face(e.co, "angry")}</div><div class="h-ptext"><span>${esc(c.rank)} ${esc(c.n)}</span><b>${esc(w.n)}</b><span>${esc(w.d)}</span></div>`,
        hold: 1900,
        wait: 1500,
      });
    },
    cap(e) {
      const t = Rules.tile(Game.V, e.c, e.r);
      slip("capture", `${side(e.p)} takes the ${Rules.called(Game.V, t, t.t).toLowerCase()}`, e.p);
    },
    // Es fällt mit dem nächsten Zug des Belagerers; davor schlagen die Angriffe des Verteidigers ein
    siege(e) {
      const ours = you() && e.p != me();
      return banner({
        k: "red",
        p: e.p,
        i: "warn",
        t: ours ? "Your headquarters is under siege" : "Headquarters under siege",
        s: ours ? "Close in now. Your next attack has to throw them out." : you() ? "Hold it until your next move." : `It falls when ${side(e.p)} moves again.`,
        hold: 1900,
        wait: 900,
      });
    },
    name(e) {
      const u = Rules.byId(Game.V, e.id);
      if (u) slip("star", `<b>${esc(e.nm)}</b> ${UN[u.k].n.toLowerCase()}, three stars`, u.p);
    },
    omen: () => banner({ k: "tide", i: "warn", t: "The sea goes quiet", s: "Something large is coming up.", hold: 1900, wait: 900 }),
    spawn: (e) => (e.why == "leviathan" ? banner({ k: "red", i: "skull", t: "Leviathan", s: "It takes no sides.", hold: 2200, wait: 1300 }) : null),
    win: (e) =>
      e.p > 2
        ? banner({ k: "tide", t: "Draw", s: "Nobody won. Everybody is tired.", hold: 1800, wait: 1100 })
        : banner({ k: you() && e.p != me() ? "red" : "won", p: e.p, t: !you() ? `${side(e.p)} wins` : e.p == me() ? "Victory" : "Defeat", hold: 1600, wait: 1100 }),
  };

  // ---------- Dialoge ----------
  let dlg = null, // { e, n getippte Zeichen, t Zeit, ok }
    mute = false, // „Skip“: Rest dieser Folge überspringen
    endT = 0;
  function dialog(e) {
    if (mute || !on) return;
    clearTimeout(endT);
    hush();
    const f = fig(e.who),
      fresh = E.say.hidden,
      p = f ? f.f : 0,
      pict = face(e.who, e.mood);
    put(
      E.say,
      `<div class="h-paper sheet scale${pict ? "" : " h-bare"}" data-f="${p}">${pict ? `<div class="h-face h-port">${pict}</div>` : ""}` +
        `<div class="h-words"><p class="h-name"><b>${esc(f ? f.n : e.who)}</b>${f ? `<span class="dim">${esc(f.rank)}</span>` : ""}</p>` +
        `<p class="h-text"><span></span><span class="h-rest"></span></p></div>` +
        `<div class="h-sfoot">${bt("skipsay", "h-link", "Skip")}${bt("say", "bt h-go", `<span>Continue</span>${ic("next")}`)}</div></div>`,
    );
    delete E.say.dataset.done;
    const [a, b] = E.say.querySelectorAll(".h-text span");
    a.textContent = "";
    b.textContent = e.t;
    hide(E.say, false);
    hud.dataset.modal = "say";
    if (fresh) {
      snd("page");
      move(E.say.firstElementChild, { opacity: 0, transform: "translateY(24px)" }, { opacity: 1, transform: "none" }, 220, { fill: "none" });
    }
    speak(`${f ? f.n : e.who}: ${e.t}`);
    return new Promise((ok) => (dlg = { e, a, b, n: 0, t: 0, ok, who: f ? e.who : "" }));
  }
  /** Schreibt weiter: etwa 55 Zeichen je Sekunde echter Zeit, kurzes Innehalten nach Satzzeichen. */
  function type() {
    const d = dlg,
      t = d.e.t,
      now = performance.now();
    if (d.n >= t.length) return;
    d.t += min(0.1, (now - (d.at || now)) / 1000) * 55;
    d.at = now;
    let n = d.n;
    while (d.t >= 1 && n < t.length) {
      const c = t[n++];
      d.t -= /[.!?]/.test(c) && t[n] == " " ? 14 : /[,:;]/.test(c) ? 6 : 1;
      if (n % 3 == 1 && /\w/.test(c)) snd(d.who ? "blip-" + d.who : "type");
    }
    if (n == d.n) return;
    d.n = n;
    d.a.textContent = t.slice(0, n);
    d.b.textContent = t.slice(n);
    if (n >= t.length) E.say.dataset.done = 1;
  }
  /** Klick, Leertaste: erst den ganzen Text zeigen, dann weiter. */
  function advance() {
    if (!dlg) return false;
    const d = dlg,
      t = d.e.t;
    if (d.n < t.length) {
      d.n = t.length;
      d.a.textContent = t;
      d.b.textContent = "";
      E.say.dataset.done = 1;
      return true;
    }
    snd("tick");
    dlg = null;
    d.ok();
    // Folgt gleich der nächste Satz, bleibt das Blatt liegen
    endT = setTimeout(close, 90);
    return true;
  }
  function close() {
    if (dlg) return;
    hide(E.say, true);
    if (hud.dataset.modal == "say") hud.dataset.modal = "";
  }
  function skipSay() {
    mute = true;
    snd("close");
    const d = dlg;
    dlg = null;
    if (d) d.ok();
    close();
  }

  // ---------- Entscheidungen ----------
  let ask = null; // { a: Frage, shown }
  function decide(a) {
    ask = { a, shown: on };
    if (!on) return;
    hush();
    const f = fig(a.who);
    snd("page");
    put(
      E.ask,
      `<div class="h-order2 sheet scale"><div class="h-atop"><div class="h-face h-port">${face(a.who, "worried")}</div><div><p class="h-name"><b>${esc(f ? f.n : a.who)}</b>${
        f ? `<span class="dim">${esc(f.rank)}</span>` : ""
      }</p><h2>${esc(a.q)}</h2></div></div>` +
        `<ol>${a.opts.map((t, i) => `<li>${bt("ans:" + i, "h-opt", `<span class="h-box num">${i + 1}</span><span>${esc(t)}</span>`)}</li>`).join("")}</ol>` +
        `<div class="h-sfoot">${bt("later", "h-link", "Look at the map first")}<span class="dim">Your order. It will be carried out.</span></div></div>`,
    );
    hide(E.ask, false);
    hud.dataset.modal = "ask";
    move(E.ask.firstElementChild, { opacity: 0, transform: "translateY(20px) rotate(-.6deg)" }, { opacity: 1, transform: "none" }, 240, { fill: "none" });
    speak(a.q);
    E.ask.querySelector(".h-opt").focus({ preventScroll: true });
    need("alerts");
  }
  function choose(i) {
    const l = E.ask.querySelectorAll(".h-opt");
    if (!l[i] || E.ask.dataset.done) return;
    E.ask.dataset.done = 1;
    l[i].classList.add("h-set");
    l[i].insertAdjacentHTML("beforeend", `<span class="h-stamp">Ordered</span>`);
    snd("stamp");
    if (!calm()) l[i].lastElementChild.animate([{ transform: "rotate(-8deg) scale(1.7)", opacity: 0 }, { transform: "rotate(-8deg)", opacity: 1 }], { duration: 160, easing: "ease-in" });
    setTimeout(
      () => {
        shutAsk();
        ask = null;
        Game.answer(i);
        need("alerts");
      },
      calm() ? 250 : 620,
    );
  }
  function shutAsk() {
    delete E.ask.dataset.done;
    hide(E.ask, true);
    if (hud.dataset.modal == "ask") hud.dataset.modal = "";
  }
  const later = () => {
    if (!ask || E.ask.dataset.done) return;
    ask.shown = false;
    snd("close");
    shutAsk();
    need("alerts");
  };

  // ---------- Hinweise für Neulinge ----------
  // [Kennung, wann, woran, Text]; höchstens einer zugleich, jeder nur einmal
  const free = () => Game.planning() && !modal() && E.toast.hidden;
  const HINTS = [
    ["swap", () => Game.role() == "M", "duel", "You move, they attack. Next round it is the other way round. Both sides plan in secret. Strikes land first, then whatever is left moves."],
    ["fire", () => Game.role() == "A", "duel", "This round you attack while they move. The numbers over a target hold unless their commander steps in. No dice in this war."],
    ["aim", () => Game.sel && Game.sel.aim != null, "fore", "Tap the target again, or press Attack, to give the order."],
    ["undo", () => Game.l.length > 0, "act", "Orders are written in pencil. Change them as often as you like until you commit."],
    ["flood", () => Game.alerts().some((a) => a.k == "flood"), "alerts", `Land units in the water cannot fight and lose ${FLOOD} HP every round you move. Tap the warning to find them.`],
    ["tide", () => Game.S.rd > 1 && (Rules.tideNext(Game.S) || {}).in <= 2, "tide", "The sea keeps its timetable. Above the beach line, beaches are under water. Below the flats line, you can walk across the bay."],
    ["yard", () => Game.role() == "M" && Game.S.rd > 1 && Game.funds() >= 150 && Plan.sites(Game.S, Game.p, Game.l).length > 0, "purse", "There is money to spend. Choose one of your factories and pick a unit."],
    ["cp", () => { const c = CO[Game.S.co[Game.p]]; return !!c && c.pw.some((w, i) => powState(Game.S, Game.p, i)[0] == "ready" && !harm("ready", i)); }, "co", "Fighting earns command points. Your commander has an order ready."],
    ["danger", () => Game.role() == "M" && Game.S.rd > 4, "tools", "Enemy reach shows every hex they could hit after their next move."],
  ];
  let hintK = "",
    hintT = 0;
  function hints() {
    clearTimeout(hintT);
    if (seat || !Save.get("hints") || Game.mode == "replay" || Game.mode == "demo" || hintK) return;
    hintT = setTimeout(() => {
      if (!on || hintK || !free()) return;
      const seen = Save.prof.hints,
        h = HINTS.find(([k, f, at]) => !seen[k] && f() && !E[at].hidden && E[at].offsetParent);
      if (!h) return;
      stay();
      seen[(hintK = h[0])] = 1;
      Save.store();
      put(E.hint, `<p>${h[3]}</p><div>${bt("nohints", "h-link", "No more hints")}${bt("hint", "bt", "Understood")}</div>`);
      hide(E.hint, false);
      const b = E[h[2]].getBoundingClientRect(),
        w = 280 * U,
        up = b.top > (H * U) / 2,
        x = max(8, min(W * U - w - 8, b.left + b.width / 2 - w / 2));
      E.hint.style.left = x + "px";
      E.hint.style.top = up ? "auto" : b.bottom + 12 * U + "px";
      E.hint.style.bottom = up ? H * U - b.top + 12 * U + "px" : "auto";
      E.hint.style.setProperty("--tail", max(14, min(w - 14, b.left + b.width / 2 - x)) + "px");
      E.hint.classList.toggle("h-under", !up);
      move(E.hint, { opacity: 0, transform: `translateY(${up ? 8 : -8}px)` }, { opacity: 1, transform: "none" }, 200, { fill: "none" });
      speak(h[3]);
    }, 700);
  }
  /** Hinweis weglegen. */
  function hush(more) {
    clearTimeout(hintT);
    if (!hintK) return false;
    hintK = "";
    hide(E.hint, true);
    if (more) hints();
    return true;
  }

  // ---------- Zeigehilfe ----------
  // Mit der Maus beim Verweilen, mit dem Finger bei langem Drücken; dann bleibt sie bis zur nächsten Berührung stehen
  let tipT = 0,
    tipEl = null,
    tipWarm = 0,
    long = 0, // Zeitgeber für langes Drücken
    held = false; // Hilfe kam durch langes Drücken: Das Loslassen löst den Knopf nicht aus
  function longPress(e) {
    const n = e.pointerType == "touch" && e.target.closest("[data-tip],.h-curve");
    if (n) long = setTimeout(() => ((held = true), tip(n, e.clientX, true)), 450);
  }
  function tip(el, x, now) {
    clearTimeout(tipT);
    if (!el || (root.classList.contains("touch") && !now)) {
      if (!E.tip.hidden) tipWarm = performance.now();
      tipEl = null;
      return hide(E.tip, true);
    }
    const curve = el.closest(".h-curve");
    let t = el.dataset.tip;
    if (curve) {
      const b = curve.getBoundingClientRect(),
        n = +curve.dataset.n0,
        L = lay == "wide" || open == "tide" ? 50 / (curve.closest(".h-panel") ? tideW() : gw) : 0.07,
        i = floor(((x - b.left) / b.width - L) / ((1 - L) / n));
      t = i >= 0 && i < n ? roundTip(planned(), Game.V.rd + i) : "";
    }
    if (!t) return;
    const go = () => {
      const [a, ...l] = t.split("|");
      put(E.tip, `<b>${esc(a)}</b>${l.map((s) => `<span>${esc(s)}</span>`).join("")}`);
      hide(E.tip, false);
      const b = el.getBoundingClientRect(),
        w = E.tip.offsetWidth,
        h = E.tip.offsetHeight,
        cx = curve ? x : b.left + b.width / 2,
        up = b.top > h + 20;
      E.tip.style.transform = `translate(${round(max(8, min(W * U - w - 8, cx - w / 2)))}px,${round(up ? b.top - h - 8 : b.bottom + 8)}px)`;
    };
    // War eben noch eine Hilfe offen, kommt die nächste sofort
    if (now || tipEl === el || performance.now() - tipWarm < 400) go();
    else tipT = setTimeout(go, 380);
    tipEl = el;
  }

  // ---------- Bedienung ----------
  const ACT = {
    menu: () => typeof Menu != "undefined" && Menu.open("pause"),
    sound() {
      if (typeof Snd == "undefined") return;
      Save.set("quiet", !Snd.quiet);
      need("purse tools");
    },
    panel: (k) => show(k),
    shut: () => (snd("close"), shut()),
    close: () => (snd("tick"), Game.cancel()),
    goals: () => (lay == "wide" ? ((goals = !E.side.querySelector(".h-goals ul")), snd("tab"), need("side")) : show("goals")),
    log: () => show("log"),
    orders: () => show("orders"),
    map: () => show("map"),
    danger: () => toggle("danger"),
    again() {
      open = "";
      snd("page");
      need(ALL);
      Game.rerun();
    },
    undo: () => Game.undo() && snd("undo"),
    redo: () => Game.redo() && snd("undo"),
    next: () => goTo(Game.next()),
    staff() {
      if (!Game.planning()) return;
      const l = Game.idle(),
        n = Game.advise(),
        m = l.filter(Game.holds).length;
      Game.toast(
        (n ? `Your staff filled in ${many(n, "order")}.` : m ? "Your staff has no orders to give." : "Your staff has nothing to add.") +
          (m ? ` ${many(m, "unit")} ${Game.role() == "M" ? (m == 1 ? "stays" : "stay") + " put" : m == 1 ? "holds its fire" : "hold their fire"}.` : ""),
      );
      if (n || m) snd("order");
      if (lay != "wide") shut();
    },
    end: () => end(),
    endnow: () => end(1),
    idle: () => ((sure = 0), need("act"), goTo(Game.next())),
    noask: () => (Save.set("confirm", false), end(1)),
    power(i) {
      Game.power(+i);
      if (lay != "wide" && Game.sel && Game.sel.pw != null) shut();
      need("co panel");
    },
    build: (k) => Game.build(k),
    unload: (id) => Game.unload(Game.sel.u, +id),
    stay(id) {
      const q = Game.l.find((q) => q.t == "u" && q.id === +id);
      if (q && Game.remove(q)) snd("undo");
    },
    drop: () => Game.sel && Game.sel.u && Game.drop(Game.sel.u) && (snd("undo"), Game.pickUnit(Game.sel.u)),
    /** Einheit bleibt mit Absicht ohne Befehl; hatte sie einen, wird er zurückgenommen. Noch einmal: doch nicht. */
    hold() {
      const u = Game.sel && Game.sel.u;
      if (u && Game.hold(u)) snd(Game.holds(u) ? "order" : "undo"), Game.pickUnit(u);
    },
    hit(id) {
      const u = Rules.byId(Game.S, +id);
      if (u) Game.click(u.c, u.r);
    },
    fire() {
      const s = Game.sel,
        d = s && s.aim != null && Rules.byId(Game.S, s.aim);
      if (d) Game.click(d.c, d.r);
    },
    remove(i) {
      if (Game.l[i] && Game.remove(Game.l[i])) snd("undo");
    },
    clear: () => Game.clear() && snd("undo"),
    jump(s) {
      const [c, r] = s.split(",").map(Number),
        u = Game.unitAt(c, r);
      seek(c, r);
      snd("tick");
      if (Game.planning() && u) Game.pickUnit(u);
      if (lay != "wide") shut();
    },
    alert(i) {
      const l = groups[i];
      if (!l) return;
      const k = l[0].k,
        n = (turn[k] = ((turn[k] ?? -1) + 1) % l.length),
        { u, v, c, r } = (found = l[n]);
      seek(c, r);
      snd("select");
      // Wer erst noch an Land geht, steckt im Transporter: An dessen Tafel lässt es sich ändern
      u ? Game.pickUnit(v || u) : Game.select({ tile: Rules.tile(Game.S, c, r), c, r });
    },
    askagain: () => ask && decide(ask.a),
    pause: () => ((Game.pause = !Game.pause), snd("tick"), need("act")),
    rate() {
      const r = RATE[(RATE.indexOf(Game.rate) + 1) % RATE.length];
      Game.rate = r;
      Save.set("speed", r);
      snd("tick");
      need("act");
    },
    skip: () => Game.skip(1),
    skipall: () => ((Game.pause = false), Game.skip(2), need("act")),
    say: () => advance(),
    skipsay: () => skipSay(),
    ans: (i) => choose(+i),
    later: () => later(),
    seat: (c) => Seat.run(c),
    hint: () => (snd("tick"), hush(1)),
    nohints: () => (Save.set("hints", false), snd("close"), hush()),
  };
  /** Holt ein Feld ins Bild, wenn es nicht schon bequem zu sehen ist. */
  function seek(c, r) {
    if (whole()) return;
    const p = View.project(c, r),
      b = lay == "tall" ? 260 : 150,
      s = lay == "tall" ? 30 : 320;
    if (!p || p[0] < 30 * U || p[0] > (W - s) * U || p[1] < 130 * U || p[1] > (H - b) * U) View.cam.to(c, r, { ms: 280 });
  }
  const goTo = (s) => s && (snd("select"), seek(s.c, s.r), true);
  function run(a) {
    const i = a.indexOf(":"),
      f = ACT[i < 0 ? a : a.slice(0, i)];
    if (f) f(i < 0 ? undefined : a.slice(i + 1));
  }
  function toggle(name) {
    if (name == "danger") {
      if (!Game.planning()) return;
      Game.danger = !Game.danger;
      snd("tab");
      need("tools look");
      Game.emit("marks");
    } else if (name == "commit") end();
    else if (ACT[name] && !PANEL[name] && name != "map") ACT[name]();
    else show(name);
  }
  /** Tastatur in die Oberfläche holen: offene Tafel, Auswahl, sonst Abschluss. Danach wandert Tab von Knopf zu Knopf, bis Q bis C den Cursor bewegen. */
  function enter() {
    for (const x of [E.panel, E.dos, E.act]) {
      const b = !x.hidden && (x.querySelector(".scroll button:not(:disabled)") || x.querySelector("button:not(:disabled)"));
      if (b) return b.focus();
    }
  }
  /** Tab: im Dialog und in der Oberfläche im Kreis. Sonst wählt die Taste die nächste Einheit (input.js). */
  function tabKey(e) {
    const box = [E.ask, E.say].find((x) => !x.hidden) || hud,
      act = document.activeElement;
    if (box == hud && !hud.contains(act)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const l = [...box.querySelectorAll("button, [tabindex='0']")].filter((n) => !n.disabled && n.offsetParent && getComputedStyle(n).visibility != "hidden"),
      n = l.indexOf(act);
    if (l.length) l[(max(n, e.shiftKey ? 0 : -1) + (e.shiftKey ? l.length - 1 : 1)) % l.length].focus();
  }
  /** Ziffern: Antworten und Bauliste. Vor allen anderen Zuhörern, denn sonst gelten 1 bis 3 dem Kommandeur. */
  function keys(e) {
    // Im Menü und über dem Briefbogen einer Fernpartie (net.js) gehören die Tasten nicht der Partie
    if (!on || e.ctrlKey || e.metaKey || e.altKey || (typeof Menu != "undefined" && Menu.page) || document.getElementById("letter")) return;
    if (e.key == "Tab") return tabKey(e);
    if (e.key == "i" && !modal()) return enter();
    const n = /^[1-9]$/.test(e.key) ? +e.key : e.shiftKey && /^Digit[1-9]$/.test(e.code) ? +e.code[5] + 9 : 0;
    if (!n) return;
    if (!E.ask.hidden) choose(n - 1);
    else if (Game.sel && Game.sel.site && Game.planning() && !modal()) {
      const k = Game.sel.list[n - 1];
      if (k) (peekK = k), Game.build(k);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  const modal = () => !!hud && on && (!E.say.hidden || !E.ask.hidden);
  /** Schließt das Oberste. Ein Dialog wird übersprungen, eine Entscheidung vertagt. */
  function back() {
    if (!on) return false;
    if (dlg || !E.say.hidden) return skipSay(), true;
    if (!E.ask.hidden) return later(), true;
    if (sure) return (sure = 0), snd("close"), need("act"), true;
    if (shut()) return snd("close"), true;
    if (hush()) return true;
    return false;
  }

  // ---------- Anordnung ----------
  function measure() {
    // Eine Hälfte des Bildschirms ist manchmal schmaler, als die Oberfläche mindestens braucht: Dann wird sie etwas kleiner
    if (seat) root.style.setProperty("--u", min(Save.get("scale"), innerWidth / 660));
    U = +getComputedStyle(root).getPropertyValue("--u") || 1;
    W = innerWidth / U;
    H = innerHeight / U;
    // Hochkant bleibt hochkant, auch wenn große Schrift das Bild niedrig macht
    const l = seat ? "wide" : W < 760 && H > W ? "tall" : H < 560 ? "flat" : W < 760 ? "tall" : "wide";
    lay = hud.dataset.lay = l;
    hud.dataset.w = W < 330 ? "xxs" : W < 372 ? "xs" : W < 1120 ? "s" : W < 1700 ? "m" : "l";
    hud.dataset.thin = l == "wide" && W < 860 ? 1 : "";
    hud.dataset.low = H < 700 ? 1 : "";
    gx = l == "tall" ? (W < 330 ? 80 : 110) : 0;
    gw = l == "wide" ? 456 : l == "tall" ? max(96, W - gx - 104) : max(150, min(300, W - 470));
    hud.style.setProperty("--gx", gx);
    hud.style.setProperty("--gw", gw);
    // Wo der Pegel hingehört, sagen sonst nur Rollen und Kasse, wenn sich dort etwas ändert
    if (on && E.duel.childElementCount) fit();
    const st = parseFloat(getComputedStyle(hud).getPropertyValue("--sst")) || 0;
    if (typeof View != "undefined" && View.pad) View.pad(l == "wide" ? { t: 60 * U, b: (seat ? 64 : 40) * U, l: 0, r: 0 } : l == "tall" ? { t: 56 * U + st, b: 76 * U, l: 0, r: 0 } : { t: 44 * U, b: 0, l: 0, r: 0 });
    need(ALL);
    requestAnimationFrame(() => {
      E.mini._w = E.mini.clientWidth;
      E.mini._h = E.mini.clientHeight;
      need("mini");
      edges();
    });
  }
  let under = 0; // Handy: bis hierhin reichen oben Leiste, Ziele und Warnungen (px)
  let push = 0;
  /** Oberer Rand: Dort weichen aufsteigende Texte aus. Auf dem Handy rücken Meldungen unter Ziele und Warnungen, am Rechner die
      Tafel der Auswahl unter eine Warnung, die bis zu ihr reicht; quer am Handy ist dafür kein Platz, dort tritt die Warnung zurück. */
  function edges() {
    const box = (e) => e.getBoundingClientRect(),
      l = [E.duel, E.tide, E.purse].map(box).filter((b) => b.width);
    if (typeof Tags != "undefined") Tags.avoid(lay == "tall" ? [[0, 0, W * U, max(0, ...l.map((b) => b.bottom)) + 4]] : l.map((b) => [b.left, b.top, b.right, b.bottom]));
    under = lay == "tall" ? round(max(0, ...[E.duel, ...E.side.children, ...E.alerts.children].map((e) => box(e).bottom))) : 0;
    hud.style.setProperty("--under", under + "px");
    let over = 0;
    const d = E.dos;
    if (lay != "tall" && !d.hidden)
      for (const e of E.alerts.children) {
        const b = box(e); // offset…: Die Tafel schiebt sich vielleicht noch herein
        if (b.right > d.offsetLeft - 4 && b.left < d.offsetLeft + d.offsetWidth) over = max(over, b.bottom + 6 * U - (d.offsetTop - push));
      }
    hud.dataset.jam = lay == "flat" && over > 0 ? 1 : "";
    const p = lay == "wide" ? round(over) : 0;
    if (p != push) hud.style.setProperty("--push", (push = p) + "px");
  }

  // ---------- Anbindung ----------
  function reset() {
    open = "";
    sure = 0;
    goals = null;
    turn = {};
    peekK = "";
    mute = false;
    clearTimeout(endT);
    if (dlg) {
      const d = dlg;
      dlg = null;
      d.ok();
    }
    if (cut) cut();
    ask = null;
    shutAsk();
    close();
    hush();
    for (const k of ["toast", "note", "ban", "fore", "look", "tip", "panel"]) hide(E[k], true);
    hud.dataset.modal = "";
    hud.dataset.open = "";
    pin = null;
    need(ALL);
  }
  let toll = null; // sichtbare Verluste der Runde je Seite, für die Stimmung der Kommandeure
  function wire() {
    Game.on("start", () => {
      LOG = [];
      books(12);
      lastMp = lastRd = 0;
      mood[1] = mood[2] = "calm";
      toll = [0, 0, 0];
      objWas = goalStates(Game.S.mis);
      hud.classList.toggle("h-duo", Game.mode == "hot"); // Hier sehen beide zu: nichts, was nur einem gehört
      reset();
      // Ab hier sichtbar: Auftaktdialoge laufen schon, bevor show() gerufen wird
      visible(Game.mode != "demo");
    });
    Game.on("quit", () => {
      reset();
      hide(E.dos, true);
    });
    // Am geteilten Bildschirm läuft die Runde nur einmal, auf dem Tisch oder auf den Plätzen: Die anderen schreiben sie nach
    Game.on("missed", () => {
      toll = [0, 0, 0];
      books(1);
    });
    Game.on("phase", (k) => {
      root.style.setProperty("--me", `var(--p${me()})`);
      hud.dataset.phase = k;
      hud.dataset.me = me();
      if (k == "play") {
        toll = [0, 0, 0];
        mute = false;
        sure = 0;
        if (open != "log" || seat) open = ""; // in einer Hälfte sähe man daneben nichts von der Runde
        hush();
      }
      if (k == "plan") {
        const p = me(),
          f = 3 - p,
          d = toll[f] - toll[p];
        mood[p] = Game.S.siege[p] ? "worried" : d >= 2 ? "grin" : d <= -2 ? "hurt" : d == -1 ? "grim" : "calm";
        mood[f] = Game.S.siege[f] ? "worried" : d >= 2 ? "angry" : d <= -2 ? "grin" : "calm";
        speak(`Round ${Game.S.rd}. ${words(p, Game.S.mp == p)}. ${tideText(Game.S).join(", ")}.`);
      }
      need(ALL);
      hints();
      coast();
    });
    Game.on("sel", () => {
      if (Game.sel && lay != "wide") shut();
      if (Game.sel) glance = null;
      need("dos fore co look");
      hints();
    });
    Game.on("hover", (h) => {
      need("fore look");
      if (h && byKey) {
        const q = Game.look(h.c, h.r),
          a = document.activeElement;
        if (a && hud.contains(a)) a.blur(); // Cursor auf der Karte: Enter gilt wieder dem Feld
        if (q) speak(`${q.name}. ${q.u ? `${q.u.p == me() ? "Your" : "Enemy"} ${called(q.u)}, ${q.u.hp} HP.` : ""}`);
      }
    });
    Game.on("orders", () => {
      sure = 0;
      if (ask && Game.l.some((q) => q.t == "x")) ask = null;
      need("act tools dos fore co purse tide panel alerts");
      hints();
    });
    Game.on("shown", () => {
      need("duel purse co");
      const t = performance.now();
      if (t - miniT > 220) (miniT = t), need("mini");
    });
    Game.on("beat", (l) => l.some((e) => e.e != "say" && e.e != "look") && (mute = false));
    Game.on("ev", (e, o) => {
      if (!on || Game.mode == "demo") return;
      if (!Game.encore) chronicle(e, o); // steht schon da
      return CUE[e.e] ? CUE[e.e](e, o) : null;
    });
    Game.on("after", (e) => {
      if (e.e == "die" && toll) toll[e.p]++;
      if (e.e == "round" || e.e == "tide" || e.e == "wx") need("tide duel dos mini side");
      if (e.e == "vp" || e.e == "cap") need("side mini");
      if (e.e == "mis") missionNews(e.v);
    });
    Game.on("order", glimpse);
    Game.on("ask", decide);
    Game.on("toast", toast);
    Game.on("skip", () => cut && cut());
    Game.on("over quit", () => need(ALL));
    Save.on((k) => {
      if (k == "scale") requestAnimationFrame(measure);
      if (k == "speed") need("act");
      if (k == "hints") Save.get("hints") ? hints() : hush();
    });
  }
  /** Ziele, die sich geändert haben, kurz melden. */
  let objWas = {}; // Kennung -> zuletzt bekannter Stand
  const goalStates = (m) => Object.fromEntries(((m && m.obj) || []).map((o) => [o.id, o.st]));
  function missionNews(m) {
    // Oft löst ein Ziel das nächste ab: beides zusammen melden, erst das Erledigte
    const l = ((m && m.obj) || []).filter((o) => objWas[o.id] && objWas[o.id] != o.st),
      news = (st, i, t) => l.filter((o) => o.st == st && (st != "open" || objWas[o.id] == "hidden")).map((o) => [i, `<b>${t}:</b> ${esc(o.t)}`]);
    slips([...news("done", "check", "Done"), ...news("fail", "cross", "Failed"), ...news("open", "flag", "New objective")]);
    objWas = goalStates(m);
    need("side panel tide");
  }

  const DRAW = { duel, tide, purse, side: sidebar, alerts, co, act, tools, dos, fore, look, panel, mini };
  /** Der Zeiger liegt auf dem Knopf n: Die Bauliste zeigt sein Kurzprofil, die Karte den Schützen. */
  function point(n) {
    if (!n) return;
    if (n.dataset.peek && E.peek && peekK != n.dataset.peek) put(E.peek, peek((peekK = n.dataset.peek)));
    const a = n.dataset.a.startsWith("hit:") && Rules.byId(Game.S, +n.dataset.a.slice(4));
    if (a) Game.hover(a.c, a.r);
  }
  let byKey = false; // zuletzt per Tastatur bedient
  function init() {
    hud = document.getElementById("hud");
    hud.innerHTML = FRAME;
    hud.setAttribute("role", "region");
    hud.setAttribute("aria-label", "Command table");
    hud.classList.add("h-off");
    hud.classList.toggle("h-seat", !!seat);
    for (const n of hud.querySelectorAll("[data-n]")) E[n.dataset.n] = n;
    hud.addEventListener("click", (e) => {
      const b = e.target.closest("[data-a]");
      if (held && e.detail) return;
      if (b && !b.disabled) {
        run(b.dataset.a);
        // Nach einem Mausklick gehört die Tastatur wieder der Karte, sonst löste die Leertaste den Knopf noch einmal aus
        if (e.detail && document.activeElement === b && !modal()) b.blur();
      } else if (e.target.closest(".h-say")) advance();
    });
    hud.addEventListener("pointerover", (e) => {
      const n = e.target.closest("[data-tip],.h-curve"),
        k = e.target.closest("[data-peek]");
      if (e.pointerType == "touch") return;
      if (n !== tipEl) tip(n, e.clientX);
      point(k || e.target.closest("[data-a^='hit:']"));
    });
    hud.addEventListener("pointermove", (e) => {
      if (e.pointerType == "touch") return;
      const n = e.target.closest(".h-curve");
      if (n && !E.tip.hidden) tip(n, e.clientX);
      dragMove(e);
    });
    hud.addEventListener("pointerleave", (e) => e.pointerType == "touch" || tip(null));
    hud.addEventListener("focusin", (e) => {
      const k = e.target.closest("[data-peek]");
      if (k && E.peek && peekK != k.dataset.peek) put(E.peek, peek((peekK = k.dataset.peek)));
      if (e.target.matches(":focus-visible")) tip(e.target.closest("[data-tip]"));
    });
    hud.addEventListener("focusout", () => held || tip(null));
    addEventListener(
      "pointerdown",
      () => {
        clearTimeout(long);
        if (held) (held = false), tip(null);
      },
      true,
    );
    hud.addEventListener("pointerdown", (e) => {
      byKey = false;
      longPress(e);
      dragStart(e);
      if (e.target === E.mini && V()) {
        E.mini.setPointerCapture(e.pointerId);
        miniGo(e);
      }
    });
    hud.addEventListener("pointermove", (e) => {
      if (e.pointerType == "touch") dragMove(e);
      if (e.target === E.mini && e.buttons && V()) miniGo(e);
    });
    for (const k of ["pointerup", "pointercancel"]) hud.addEventListener(k, (e) => (clearTimeout(long), dragEnd(e)));
    hud.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("keydown", (e) => ((byKey = true), stay(), keys(e)), true);
    for (const k of ["pointerdown", "wheel"]) addEventListener(k, stay, { capture: true, passive: true });
    addEventListener("pointermove", () => (byKey = false), { passive: true });
    addEventListener("resize", () => hud && measure());
    addEventListener("pictures", () => pics(hud)); // Darstellung kann wieder Bilder liefern (view3d.js)
    measure();
    wire();
  }

  let tick = 0,
    froze = false; // zuletzt gezeigter Pausenstand
  function visible(v) {
    on = v && Game.mode != "demo";
    hud.classList.toggle("h-off", !on); // Meldungen bleiben auch im Menü sichtbar
    if (!on) return tip(null);
    measure();
    if (ask && !ask.shown) decide(ask.a);
  }
  return {
    init,
    /** Partie sichtbar oder nicht. */
    show: (v) => visible(!!v),
    /** Jedes Bild: Vorgemerktes zeichnen, Angeheftetes nachführen, Dialog weiterschreiben. */
    frame() {
      if (!on || !Game.S) return;
      if (Game.pause != froze) (froze = Game.pause), dirty.add("act"); // P schaltet ohne Ereignis
      if (dirty.size) flush();
      if (dlg) type();
      if (pin) place();
      if (veil) uncover();
      if (++tick % 3 == 0) camera();
    },
    back,
    enter,
    advance,
    toggle,
    end,
    /** Eingabe, die nicht als Ereignis im Fenster ankommt (Gamepad): hält eine Runde an, die von selbst weiterlaufen wollte. */
    stay,
    /** Lief die Runde ohne Zutun des Spielers weiter? */
    get drift() {
      return drift;
    },
    /** Kampfszene: Instrumente weichen, Dialoge bleiben. */
    stage(v) {
      hud.classList.toggle("h-staged", !!v);
      if (v) tip(null);
    },
    get modal() {
      return modal();
    },
    /** Worauf die Oberfläche eine Antwort erwartet: say Dialog · ask Entscheidung · sure Rückfrage · "" */
    get state() {
      return !hud || !on ? "" : !E.ask.hidden ? "ask" : !E.say.hidden ? "say" : sure ? "sure" : "";
    },
    /** Teile und Werkzeuge für den Platz am geteilten Bildschirm (seat.js). */
    kit: {
      E,
      put,
      hide,
      bt,
      ic,
      emb,
      esc,
      many,
      need,
      show,
      shut,
      point,
      seek,
      banner,
      SIGN,
      get open() {
        return open;
      },
      /** Bildpunkte je Einheit der Oberfläche. */
      get u() {
        return U;
      },
      get sure() {
        return sure;
      },
      set sure(n) {
        sure = n;
        need("act");
      },
      /** Liegt die Gefechtsvorschau auf dem eigenen Schützen, weil sie über das Ziel nicht passt? Dann: so viele Punkte tiefer
          müsste die Karte liegen. Sonst 0. */
      get miss() {
        if (!pin || !(pin.miss > 0)) return 0;
        const b = E.fore.getBoundingClientRect(),
          p = View.project(pin.by.c, pin.by.r),
          m = 14 * U;
        return p && p[0] > b.left - m && p[0] < b.right + m && p[1] > b.top - m && p[1] < b.bottom + m && p[1] + pin.miss < H * U * 0.7 ? ceil(pin.miss * 1.35) + 6 : 0; // hinten im Bild rückt die Karte weniger weit
      },
      /** Die Warnung, zu der es zuletzt ging, siehe Game.alerts. */
      get alert() {
        return found;
      },
      /** Warnungen der Runde als [Aktion, Symbol, Text], siehe alerts(). */
      get alerts() {
        return [...E.alerts.querySelectorAll("button")].map((b) => [b.dataset.a, b.querySelector(".ic").outerHTML, b.textContent]);
      },
    },
  };
})();
