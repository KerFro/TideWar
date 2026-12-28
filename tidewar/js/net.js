// Partien gegen Menschen auf zwei Geräten. Übertragen werden nur Befehle; beide Seiten rechnen selbst.
//
// Zwei Wege:
//   letter  „per Brief“: Einladung und Befehle sind kurze Codes bzw. Links, die man über einen beliebigen Messenger
//           schickt. Braucht keinen Server und verträgt Pausen von Tagen.
//   direct  gemeinsame Datenbank des veröffentlichten Artefakts (claude.use("db")), wie im ursprünglichen Spiel
//
//   Net.kinds()               → [{ id, n, d, ok }]           ok des direkten Wegs steht fest, sobald die Datenbank geantwortet hat
//   Net.host(setup, kind)     → Promise<{ id, code, url }>   Einladung; setup wie bei App.play, me = eigene Seite
//   Net.join(code)            → Promise<setup>               fertig für App.play, mode "net"
//   Net.link(net)             → { net, swap, save, sent, close }  Verbindung für Game.start
//   Net.read(text)            → { kind: "invite" | "orders", … } oder wirft mit verständlicher Meldung
//   Net.arrive(text)          legt den Brief der Gegenseite zur laufenden Partie
//   Net.posted() · Net.go()   der eigene Brief ist hinaus · beide sind da, die Runde beginnt
//   Net.mail(net, runde)      → [{ n, code, now }]   was die Gegenseite von hier noch brauchen könnte; now: Brief dieser Runde
//
// Was von außen kommt (Einladungen, Briefe, Adressen), ist fremder Text: read() prüft alles, bevor es jemand benutzt.
const Net = (() => {
  const TAG = "TW3",
    HK = [],
    fail = (t) => {
      throw new Error(t);
    };
  let state = { kind: "", step: "" }, // step: "" · invited · waiting · here
    last = null, // zuletzt eröffnete oder angenommene Partie
    cur = null, // Verbindung der laufenden Partie, siehe link()
    open = null; // wartender Tausch per Brief { net, S, me, ok, foe: Befehle der Gegenseite, sobald ihr Brief da ist }
  const set = (o) => {
    state = { ...state, ...o };
    HK.forEach((f) => f(state));
  };

  // ---------- Codes ----------
  const enc = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
    dec = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  /** Verschleiert, damit man die Befehle des Gegners nicht aus Versehen mitliest; kein Schutz vor Absicht. */
  const veil = (b, key) => {
    let h = Hex.hash("brief", key) >>> 0;
    return b.map((x) => {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      return x ^ (h >>> 24);
    });
  };
  const sum = (b) => {
    let h = 7;
    for (const x of b) h = (Math.imul(h, 31) + x) & 0xffff;
    return h;
  };
  function seal(kind, id, text) {
    const b = new TextEncoder().encode(text),
      n = sum(b),
      k = kind + id;
    return TAG + kind + id + "." + enc([n >> 8, n & 255, ...veil(b, k)]);
  }
  function crack(kind, id, body) {
    let b;
    try {
      b = dec(body);
    } catch (x) {
      fail("This code is damaged. Copy the whole message again.");
    }
    const t = veil(b.slice(2), kind + id);
    if (b.length < 3 || sum(t) != b[0] * 256 + b[1]) fail("This code is incomplete. Copy the whole message again.");
    return new TextDecoder().decode(t);
  }
  /** Befehle als kurzer Text: Wege nur als Richtungen, Zahlen zur Basis 36. */
  const N = (x) => (+x).toString(36),
    Z = (x) => parseInt(x, 36);
  const pack = (S, l) =>
    l
      .map((q) => {
        switch (q.t) {
          case "a":
            return `a${N(q.u)},${N(q.e)}`;
          case "m": {
            const u = Rules.byId(S, q.u);
            let [c, r] = [u.c, u.r];
            // Große Schiffe dürfen mit dem Heck voran starten, dann beginnt der Weg dort
            const s = Hex.dir(c, r, ...q.path[0]) < 0 && u.c2 != null;
            if (s) [c, r] = [u.c2, u.r2];
            const p = q.path.map(([x, y]) => {
              const d = Hex.dir(c, r, x, y);
              [c, r] = [x, y];
              return d;
            });
            return `m${N(q.u)},${s ? "-" : ""}${p.join("")}${q.on != null ? "," + N(q.on) : ""}`;
          }
          case "u":
            return `u${N(q.u)},${N(q.id)},${N(q.c)},${N(q.r)}`;
          case "b":
            return `b${q.k},${N(q.c)},${N(q.r)}`;
          case "p":
            return `p${q.i}${q.c != null ? `,${N(q.c)},${N(q.r)}` : ""}`;
          case "x":
            return `x${q.i}`;
        }
      })
      .join(";");
  const unpack = (S, s) =>
    s
      .split(";")
      .filter(Boolean)
      .map((x) => {
        const [a, b, c, d] = x.slice(1).split(",");
        switch (x[0]) {
          case "a":
            return { t: "a", u: Z(a), e: Z(b) };
          case "m": {
            const u = Rules.byId(S, Z(a)) || fail("These orders belong to another game."),
              s = b[0] == "-";
            let [x, y] = s ? [u.c2, u.r2] : [u.c, u.r];
            const path = [...b.replace("-", "")].map((i) => {
              const v = Hex.DIR[y & 1][+i];
              return [(x += v[0]), (y += v[1])];
            });
            return { t: "m", u: Z(a), path, ...(c != null ? { on: Z(c) } : {}) };
          }
          case "u":
            return { t: "u", u: Z(a), id: Z(b), c: Z(c), r: Z(d) };
          case "b":
            return { t: "b", k: a, c: Z(b), r: Z(c) };
          case "p":
            return { t: "p", i: +a, ...(b != null ? { c: Z(b), r: Z(c) } : {}) };
          case "x":
            return { t: "x", i: +a };
        }
        return fail("These orders come from another version of the game.");
      });
  /** Prüfzahl des Spielstands: beide Seiten müssen dieselbe Partie vor sich haben. */
  const print = (S) => (Hex.hash(JSON.stringify([S.rd, S.rng, S.fund, S.cp, S.vp, S.U.map((u) => [u.id, u.k, u.p, u.c, u.r, u.hp])])) >>> 0) % 46656;

  /** Findet einen Code in beliebigem Text (Nachricht, Link) und liest ihn. */
  function read(text) {
    const m = String(text || "").replace(/\s+/g, " ").match(/TW3([IO])([a-z0-9]{6})\.([\w-]+(?: [\w-]+)*)/);
    if (!m) fail("There is no TideWar code in this text.");
    // Manche Messenger brechen lange Codes um; erst ganz, dann nur bis zum ersten Leerzeichen lesen
    let t,
      b = m[3].replace(/ /g, "");
    try {
      t = crack(m[1], m[2], b);
    } catch (x) {
      t = crack(m[1], m[2], (b = m[3].split(" ")[0]));
    }
    const code = TAG + m[1] + m[2] + "." + b;
    if (m[1] == "I") return { kind: "invite", id: m[2], code, setup: guest(t) };
    const [, rd, p, chk, l] = t.match(/^([0-9a-z]+)\|([12])\|([0-9a-z]+)\|(.*)$/s) || fail("These orders come from another version of the game.");
    return { kind: "orders", id: m[2], code, rd: Z(rd), p: +p, chk: Z(chk), l };
  }
  /** Einladung aus fremder Hand: Karte, Seite und Regeln müssen stimmen. */
  function guest(t) {
    let o = null;
    try {
      o = JSON.parse(t);
    } catch (x) {}
    if (!o || (o.host !== 1 && o.host !== 2) || typeof o.map != "string") fail("This invitation comes from another version of the game.");
    if (!Gen.list.some((m) => m.id == o.map) && !Gen.parse(o.map)) fail("This invitation uses a chart your version doesn’t have.");
    // Eine Regel, die diese Version nicht kennt, ließe die beiden Partien schon in der ersten Runde auseinanderlaufen
    const opt = Sim.tame(o.opt);
    if (opt.seed == null || Object.keys(o.opt).some((k) => JSON.stringify(o.opt[k]) != JSON.stringify(opt[k])))
      fail("This invitation comes from another version of the game.");
    opt.v ??= 3; // So alt ist eine Einladung, in der noch kein Stand der Regeln steht
    return { map: o.map, opt, name: typeof o.name == "string" ? o.name.replace(/\s+/g, " ").trim().slice(0, 60) : "", host: o.host };
  }
  const letter = (id, S, p, l) => seal("O", id, [N(S.rd), p, N(print(S)), pack(S, l)].join("|"));
  /** Läuft das Spiel als Artefakt? Dann steckt es in einem Rahmen, dessen Adresse niemand sonst öffnen kann. */
  const framed = () => typeof window != "undefined" && !!window.claude;
  /** Link, der das Spiel gleich mit dem Code öffnet; ohne brauchbare Webadresse (file://, Artefakt) nur der Code. */
  const url = (code) =>
    typeof location != "undefined" && /^https?:/.test(location.protocol) && !framed() ? location.href.split(/[?#]/)[0] + "#" + code : code;
  const newId = () => {
    const a = new Uint8Array(6);
    crypto.getRandomValues(a);
    return [...a].map((x) => (x % 36).toString(36)).join("");
  };

  // ---------- Datenbank des Artefakts ----------
  let DB = null,
    live = false; // Nicht jedes Artefakt hat eine Datenbank: Erst fragen, dann anbieten
  const db = () =>
    DB ||
    (DB = (async () => {
      let d = null;
      try {
        if (framed()) d = await window.claude.use("db");
      } catch {}
      live = !!d;
      return d;
    })());

  // ---------- Eröffnen und beitreten ----------
  const kinds = () => (db(), [
    {
      id: "letter",
      n: "By letter",
      d: "You swap short codes over any messenger. Each of you plans whenever there is time, for an evening or for a month.",
      ok: true,
    },
    {
      id: "direct",
      n: "Direct",
      d: "Orders travel by themselves. Works when you both open the shared version of the game inside Claude.",
      ok: live,
    },
  ]);
  // Mit dem Stand der Regeln: Eine ältere Fassung lehnt die Einladung dann ab, statt anders zu rechnen
  const pure = (s) => ({ map: s.map, opt: { ...Sim.tame(s.opt), v: Sim.RULES }, name: s.name || "", host: s.me || 1 });
  async function host(setup, kind = "letter") {
    const id = newId(),
      o = pure(setup);
    if (o.opt.seed == null) o.opt = { ...o.opt, seed: crypto.getRandomValues(new Uint32Array(1))[0] };
    last = { kind, id, me: o.host, setup: { ...setup, ...o, mode: "net", me: o.host } };
    if (kind == "direct") {
      const d = (await db()) || fail("Direct play needs the shared version of the game inside Claude.");
      await d.doc("games/current").set({ id, setup: JSON.stringify(o) });
      set({ kind, step: "invited" });
      return { id, code: id, url: "" };
    }
    const code = (last.code = seal("I", id, JSON.stringify(o)));
    set({ kind, step: "invited" });
    return { id, code, url: url(code) };
  }
  async function join(code) {
    let id, o, kind;
    if (code && /TW3/.test(code)) {
      const q = read(code);
      if (q.kind != "invite") fail("This is a set of orders, not an invitation. Open the running game to use it.");
      ({ id, setup: o } = q);
      kind = "letter";
    } else {
      const d = (await db()) || fail("Paste the whole invitation.");
      const s = await d.doc("games/current").get();
      if (!s.exists || !s.data().setup) fail("Nobody is hosting yet.");
      id = s.data().id;
      o = guest(s.data().setup);
      kind = "direct";
    }
    const setup = { mode: "net", map: o.map, opt: o.opt, name: o.name, me: 3 - o.host };
    last = { kind, id, me: setup.me, setup };
    set({ kind, step: "here" });
    return setup;
  }

  // ---------- Befehle tauschen ----------
  /**
   * Verbindung einer Partie; ohne Angabe die zuletzt eröffnete. Ihr Zustand net wandert mit in den Spielstand:
   *   code   die eigene Einladung (nur beim Gastgeber)
   *   sent   { rd, l, code, out } zuletzt versiegelte Befehle; out: 1 = der Brief ist kopiert oder geteilt worden
   *   got    Brief der Gegenseite für die laufende Runde, falls er schon da ist
   */
  function link(net = last) {
    if (!net) fail("No online game is open.");
    const me = (cur = { kind: net.kind, id: net.id, code: net.code || "", sent: net.sent || null, got: net.got || "" });
    let stop = null,
      over = false,
      had = ""; // Brief der Gegenseite zur letzten gespielten Runde
    return {
      net: me,
      /** Für den Spielstand. back: Stand vor der letzten Runde, ihr Brief liegt dann wieder bereit. */
      save: (back) => ({ ...me, ...(back && had && { got: had }) }),
      /** Schon abgeschickte Befehle dieser Runde (nach dem Wiederöffnen), sonst null. */
      sent: (rd) => (me.sent && me.sent.rd == rd ? me.sent.l : null),
      close() {
        over = true;
        stop && stop();
        if (open && open.net === me) {
          open = null;
          sheet(null);
        }
        if (cur === me) cur = null;
        set({ step: "" });
      },
      async swap(S, p, l) {
        const old = me.sent;
        me.sent = { rd: S.rd, l, code: letter(me.id, S, p, l), out: old && old.rd == S.rd && old.out ? 1 : 0 };
        set({ kind: me.kind, step: "waiting" });
        const o = me.kind == "direct" ? await viaDb(S, p, l) : await viaLetter(S, p);
        had = me.got;
        me.got = "";
        set({ step: "here" });
        return o;
      },
    };
    function viaLetter(S, p) {
      return new Promise((ok) => {
        open = { net: me, S, me: p, ok, foe: null };
        // Ihr Brief kann schon da sein, bevor die eigenen Befehle fertig sind
        if (me.got)
          try {
            open.foe = orders(read(me.got), S, me.id, p);
          } catch (x) {
            me.got = "";
          }
        sheet(open);
      });
    }
    async function viaDb(S, p, l) {
      const d = (await db()) || fail("The connection is gone."),
        ref = (n) => d.doc(`games/${me.id}-${S.rd}-${n}`);
      for (let i = 0; ; i++) {
        try {
          if (!(await ref(p).get()).exists) await ref(p).set({ o: letter(me.id, S, p, l) });
          break;
        } catch (x) {
          // Kurze Aussetzer überbrücken, danach meldet die Oberfläche den Fehler
          if (i > 5) throw x;
          await new Promise((r) => setTimeout(r, 800 * 2 ** i));
        }
      }
      return new Promise((ok, no) => {
        let off = null,
          hit = false;
        // Jede Runde hat ihren eigenen Zuhörer; er meldet sich genau einmal und wird dann abgemeldet
        const quit = () => {
          off && off();
          off = null;
          if (stop === quit) stop = null;
        };
        stop = quit;
        off = ref(3 - p).onSnapshot((s) => {
          if (hit || over || !s.exists) return;
          hit = true;
          setTimeout(quit, 0);
          try {
            ok(orders(read(s.data().o), S, me.id, p));
          } catch (x) {
            no(x);
          }
        });
      });
    }
  }
  /** Prüft gelesene Befehle gegen die laufende Partie. */
  function orders(q, S, id, me) {
    if (q.kind == "invite") fail("This is the invitation. You need the orders of this round.");
    if (q.id != id) fail("These orders belong to another game.");
    if (q.p == me) fail("These are your own orders. Paste the ones you received.");
    if (q.rd < S.rd) fail(`These orders are for round ${q.rd}, which is over. This is round ${S.rd}.`);
    if (q.rd != S.rd) fail(`These orders are for round ${q.rd}, but this device is still in round ${S.rd}.`);
    if (q.chk != print(S)) fail("Your two games no longer match. Both of you need the same version of TideWar.");
    let l = null;
    try {
      l = unpack(S, q.l);
    } catch (x) {}
    return l || fail("These orders come from another version of the game.");
  }
  /**
   * Brief der Gegenseite für die laufende Partie: prüfen und dazulegen; er bleibt im Spielstand, bis die Runde gespielt ist.
   * Wartet die Partie schon darauf, geht es weiter. Ist der eigene Brief aber noch nicht hinausgegangen, bleibt der Bogen
   * offen: Die andere Seite könnte die Runde sonst nie spielen.
   */
  function arrive(text) {
    const q = read(text);
    if (!cur || !Game.S) fail("Open the game these orders belong to first.");
    const l = orders(q, Game.S, cur.id, Game.me);
    cur.got = q.code;
    if (open) {
      open.foe = l;
      open.net.sent.out ? go() : sheet(open);
    }
    return q;
  }
  /** Der eigene Brief ist unterwegs: kopiert oder geteilt. */
  const posted = () => cur && cur.sent && (cur.sent.out = 1);
  /** Beide Briefe sind da: Die Runde beginnt. */
  function go() {
    if (!open || !open.foe) return;
    const { ok, foe } = open;
    open = null;
    sheet(null);
    ok(foe);
  }
  /** Einladung und letzter eigener Brief: Geht unterwegs einer verloren, kann man ihn noch einmal schicken. */
  function mail(net, rd) {
    const l = [];
    if (!net || net.kind != "letter") return l;
    if (net.code && rd == 1) l.push({ n: "invitation", code: url(net.code) });
    if (net.sent && net.sent.code) l.push({ n: `letter for round ${net.sent.rd}`, code: url(net.sent.code), now: net.sent.rd == rd });
    return l;
  }

  // ---------- Briefbogen ----------
  let box = null;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function sheet(o) {
    if (typeof document == "undefined") return;
    if (!o) {
      box && box.remove();
      box = null;
      return;
    }
    if (!box) {
      box = document.createElement("div");
      box.id = "letter";
      document.body.append(box);
    }
    const u = url(o.net.sent.code),
      foe = ["", "Meridian", "Cinder"][3 - o.me],
      here = !!o.foe;
    box.innerHTML = `<form class="sheet" role="dialog" aria-modal="true" aria-labelledby="l-h">
      <h2 id="l-h">Round ${o.S.rd}. Your orders are sealed.</h2>
      ${here ? `<p class="l-here">The letter from ${foe} is here. Send yours before you play the round, or they are stuck in it.</p>` : ""}
      <label for="l-out">Send this letter to ${foe}.${here ? "" : " It stays valid until the round is played."}</label>
      <div class="l-row"><textarea id="l-out" readonly rows="3" spellcheck="false">${esc(u)}</textarea>
        <div class="l-bt"><button type="button" class="bt main" data-a="copy">Copy</button>${
          navigator.share ? '<button type="button" class="bt" data-a="share">Share</button>' : ""
        }</div></div>
      ${
        here
          ? ""
          : `<label for="l-in">When their letter arrives, paste it here.</label>
      <textarea id="l-in" rows="3" spellcheck="false" autocomplete="off"></textarea>
      <p class="l-err" role="alert"></p>`
      }
      <div class="l-foot"><button type="button" class="bt" data-a="later">${Save.ok ? "Save and leave" : "Leave"}</button>
        <button type="submit" class="bt main"${here ? "" : " disabled"}>${here ? `Play round ${o.S.rd}` : "Open letter"}</button></div>
    </form>`;
    const $ = (s) => box.querySelector(s),
      inp = $("#l-in"),
      err = $(".l-err"),
      bt = $("[type=submit]"),
      snd = (n) => typeof Sfx != "undefined" && Sfx.play(n);
    const test = (loud) => {
      bt.disabled = !inp.value.trim();
      err.textContent = "";
      if (!inp.value.trim()) return;
      try {
        arrive(inp.value);
        snd("stamp");
      } catch (x) {
        if (loud) {
          err.textContent = x.message;
          snd("deny");
        }
      }
    };
    // Eingefügtes sofort öffnen, Getipptes erst auf Knopfdruck
    if (inp) inp.addEventListener("input", (e) => test(e.inputType == "insertFromPaste" || inp.value.length > 24));
    box.firstChild.addEventListener("submit", (e) => (e.preventDefault(), here ? (snd("stamp"), go()) : test(true)));
    box.onclick = async (e) => {
      const a = e.target.dataset && e.target.dataset.a;
      if (a == "copy") {
        posted();
        snd("confirm");
        e.target.textContent = "Copied";
        try {
          await navigator.clipboard.writeText(u);
        } catch (x) {
          // Ohne Zugriff auf die Zwischenablage (file://) wenigstens markieren
          $("#l-out").select();
          document.execCommand && document.execCommand("copy");
        }
      }
      if (a == "share")
        navigator
          .share({ title: "TideWar", text: `TideWar, round ${o.S.rd}`, ...(/^http/.test(u) ? { url: u } : { text: u }) })
          .then(posted, () => {});
      // Ohne Speicher wäre die Partie damit verloren: Das Pausenmenü sagt das und fragt nach
      if (a == "later") Save.ok ? App.leave() : Menu.open("pause");
    };
    $("#l-out").onfocus = (e) => e.target.select();
    $("#l-out").oncopy = posted; // von Hand kopiert
    $("[data-a=copy]").focus();
  }

  return {
    kinds,
    host,
    join,
    link,
    read,
    arrive,
    posted,
    go,
    mail,
    url,
    pack,
    unpack,
    print,
    letter,
    on: (f) => HK.push(f),
    get state() {
      return state;
    },
    get last() {
      return last;
    },
    /** Kennung der laufenden Fernpartie, "" ohne. */
    get id() {
      return cur ? cur.id : "";
    },
    /** Wartet die Partie auf den Brief der Gegenseite? */
    get open() {
      return !!open;
    },
  };
})();
