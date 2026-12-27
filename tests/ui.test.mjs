// Bedienoberfläche im Browser: echte Klicks, Finger und Tasten gegen tests/dev/hud.html (Karte flach, Ablauf echt),
// dazu ein Durchgang im richtigen Spiel. Zwei Browser nebeneinander, zusammen knapp 40 s.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, serve, sleep } from "./lib/chrome.mjs";
import { player } from "./lib/player.mjs";
import { split } from "./lib/split.mjs";

/** Prüfwerkzeug, das vor jeder Seite geladen wird. */
const PROBE = () => {
  try {
    localStorage.clear();
  } catch (x) {} // about:blank
  const seen = (e) => {
      const b = e.getBoundingClientRect();
      return b.width > 0.5 && b.height > 0.5 && getComputedStyle(e).visibility != "hidden";
    },
    name = (e) => (e.dataset.a ? `[${e.dataset.a}]` : "." + (e.getAttribute("class") || e.tagName)),
    hud = () => document.getElementById("hud"),
    box = (e) => e.closest("button,.h-ui,.h-sure,.h-paper,.h-order2"),
    /** Sichtbare Textstücke mit Element und Rechteck; weggerollte zählen nicht. */
    texts = () => {
      const w = document.createTreeWalker(hud(), NodeFilter.SHOW_TEXT),
        o = [];
      for (let n; (n = w.nextNode()); ) {
        const e = n.parentElement;
        if (!n.data.trim() || !seen(e) || e.closest(".sr,.h-ban")) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        const b = r.getBoundingClientRect(),
          s = e.closest(".scroll"),
          c = s && s.getBoundingClientRect();
        if (b.width && !(c && (b.bottom < c.top + 2 || b.top > c.bottom - 2))) o.push({ e, b, t: n.data.trim(), roll: !!s && !s.contains(box(e)) });
      }
      return o;
    };
  window.T = {
    rest() {
      for (const a of document.getAnimations()) if (a.effect.getComputedTiming().endTime < 1e6) a.finish();
    },
    text(s) {
      const e = document.querySelector(s);
      return e && seen(e) ? e.textContent.replace(/\s+/g, " ").trim() : null;
    },
    /** Was aus dem Bild ragt, und Text, der aus seinem Knopf oder seiner Tafel läuft. */
    spill() {
      const o = [];
      for (const e of hud().querySelectorAll("*")) {
        if (!seen(e) || e.closest(".sr,.h-ban,.scroll") || (e.ownerSVGElement && e.tagName != "svg")) continue;
        const b = e.getBoundingClientRect();
        if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1) o.push(name(e) + " ragt hinaus");
      }
      for (const { e, b, t, roll } of texts()) {
        const c = box(e).getBoundingClientRect();
        if (e.closest(".h-count")) continue; // Zahl am Eck des Werkzeugs, mit Absicht
        if (b.left < c.left - 1 || b.right > c.right + 1 || (!roll && (b.top < c.top - 2 || b.bottom > c.bottom + 2))) o.push(`„${t.slice(0, 40)}“ läuft über`);
      }
      return o;
    },
    /** Instrumente, die einander überdecken. */
    clash() {
      const l = [...hud().querySelectorAll(".h-duel,.h-tide,.h-purse,.h-side > *,.h-alert,.h-co,.h-map,.h-tools,.h-act > *,.h-dos,.h-toast,.h-look")].filter(seen).map((e) => [e, e.getBoundingClientRect()]),
        o = [];
      l.forEach(([e, a], i) => {
        for (const [f, b] of l.slice(i + 1))
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) o.push(`${name(e)} überdeckt ${name(f)}`);
      });
      return o;
    },
    /** Was eine offene Tafel verdeckt, und ob sie selbst den Pegel verdeckt. */
    lid() {
      const e = document.querySelector(".h-panel"),
        o = new Set();
      if (!seen(e)) return [];
      const b = e.getBoundingClientRect(),
        g = document.querySelector(".h-tide").getBoundingClientRect();
      for (let i = 1; i < 24; i++)
        for (let j = 1; j < 24; j++) {
          const t = document.elementFromPoint(b.left + (b.width * i) / 24, b.top + (b.height * j) / 24);
          if (!t || !e.contains(t)) o.add("Tafel verdeckt von " + (t ? name(t) : "nichts"));
        }
      if (e.dataset.k != "tide" && Math.min(b.right, g.right) - Math.max(b.left, g.left) > 2 && Math.min(b.bottom, g.bottom) - Math.max(b.top, g.top) > 2) o.add("Tafel überdeckt den Pegel");
      return [...o];
    },
    /** Ist das Element an Mitte und Ecken frei? Sonst, was darüberliegt. */
    under(s) {
      const e = document.querySelector(s);
      if (!e || !seen(e)) return "fehlt";
      const b = e.getBoundingClientRect();
      for (const [x, y] of [[0.5, 0.5], [0.04, 0.12], [0.96, 0.12], [0.04, 0.88], [0.96, 0.88]]) {
        const t = document.elementFromPoint(b.left + b.width * x, b.top + b.height * y);
        if (!t || !e.contains(t)) return t ? name(t) : "nichts";
      }
      return "";
    },
    /** Text unter 4,5:1. Unter halb durchsichtigen Tafeln liegt die Karte: Es zählt der schlechtere Fall aus Schwarz und Weiß. */
    faint(least = 4.5) {
      const rgba = (s) => {
          const m = s.match(/[\d.]+/g).map(Number);
          return m.length < 4 ? [m[0], m[1], m[2], 1] : m;
        },
        over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])),
        lum = (c) => c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0),
        o = new Map();
      for (const { e, b, t } of texts()) {
        if (e.closest(":disabled")) continue;
        const l = [],
          bar = [["::before", (y) => b.bottom <= y + 1], ["::after", (y) => b.top >= innerHeight - y - 1]];
        for (let x = e; x && x !== document.body; x = x.parentElement) {
          const c = rgba(getComputedStyle(x).backgroundColor);
          if (c[3]) l.push(c);
          if (c[3] == 1) break;
        }
        // Handy hochkant: Kopf- und Fußleiste zeichnet #hud selbst
        for (const [k, in_] of bar) {
          const s = getComputedStyle(hud(), k);
          if (!l.length && s.content != "none" && s.display != "none" && in_(parseFloat(s.height))) l.push(rgba(s.backgroundColor));
        }
        const f = rgba(e.ownerSVGElement ? getComputedStyle(e).fill : getComputedStyle(e).color),
          k = Math.min(
            ...[0, 255].map((v) => {
              const g = l.reduceRight((b, a) => over(a, b), [v, v, v]),
                a = lum(over(f, g)),
                b = lum(g);
              return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            }),
          );
        if (k < least) o.set(`${name(box(e))} „${t.slice(0, 30)}“ ${k.toFixed(1)}`, 1);
      }
      return [...o.keys()];
    },
    /** Knöpfe, die für Finger zu klein sind. */
    tiny: () =>
      [...hud().querySelectorAll("button")]
        .filter((e) => seen(e) && !e.closest(".h-tide"))
        .map((e) => [e, e.getBoundingClientRect()])
        .filter(([e, b]) => b.height < 43.5 || b.width < 43.5)
        .map(([e, b]) => `${name(e)} ${b.width.toFixed(0)}×${b.height.toFixed(0)}`),
    /** Anteil des Bildes, den die Instrumente bedecken. */
    cover() {
      const l = [...hud().querySelectorAll(".h-duel,.h-tide,.h-purse,.h-goals,.h-race,.h-alert,.h-co,.h-co > .h-face,.h-map,.h-tools,.h-act > *,.h-dos,.h-panel,.h-look")].filter(seen).map((e) => e.getBoundingClientRect());
      let n = 0;
      for (let i = 0; i < 160; i++)
        for (let j = 0; j < 100; j++) {
          const x = ((i + 0.5) / 160) * innerWidth,
            y = ((j + 0.5) / 100) * innerHeight;
          if (l.some((b) => x > b.left && x < b.right && y > b.top && y < b.bottom)) n++;
        }
      return n / 16000;
    },
  };
};

const flaws = (p) => p.errors.filter((e) => !/\b404\b/.test(e)),
  until = (p, x, ms = 5000) => p.waitFor(x, ms, 15),
  text = (p, s) => p.eval(`T.text(${JSON.stringify(s)})`),
  /** Bildpunkt eines Feldes, nachdem die Kamera dort steht. */
  px = (p, c, r) => p.eval(`View.cam.to(${c},${r}),View.project(${c},${r},0)`),
  /** Zwei Bilder warten, dann ist alles Vorgemerkte gezeichnet; laufende Bewegungen ans Ende setzen. */
  drawn = (p) => p.eval("new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(()=>{T.rest();r(1)})))");

test("Bedienoberfläche", { concurrency: true, timeout: 120000 }, async (t) => {
  const srv = await serve(),
    [A, B] = await Promise.all([launch({ w: 1280, h: 800 }), launch({ w: 390, h: 844, mobile: true })]);
  await Promise.all([A, B].map((b) => b.page.before(`(${PROBE})()`)));
  for (const { page } of [A, B]) {
    // Die Oberfläche zeichnet Knöpfe bei jeder Änderung neu: erst fertig zeichnen lassen, dann hingreifen
    const click = page.clickOn.bind(page);
    page.clickOn = async (s) => (await drawn(page), click(s));
  }
  const open = async (p, q) => {
    await p.goto(srv.url + "tests/dev/hud.html?" + q);
    await until(p, "window.frames_>3");
  };

  const wide = t.test("am Rechner", async (t) => {
    const p = A.page,
      step = (n, f) => t.test(n, f);
    await step("Einheit wählen, ziehen, zurücknehmen", async () => {
      await open(p, "map=0&co=reyes,brandt");
      const u = await p.eval("(()=>{const u=Lab.own((u)=>u.k=='K')[0];return{id:u.id,c:u.c,r:u.r,n:UN[u.k].n}})()"),
        idle = await p.eval("Game.idle().length");
      await p.click(...(await px(p, u.c, u.r)));
      await until(p, `Game.sel&&Game.sel.u&&Game.sel.u.id===${u.id}`);
      await drawn(p);
      assert.equal(await text(p, ".h-dos h3"), u.n);
      assert.match(await text(p, ".h-commit"), new RegExp(`^Commit moves${idle} units without orders$`));
      const [c, r] = await p.eval("(()=>{const i=[...Game.sel.go.keys()].pop();return[i%Game.S.W,Math.floor(i/Game.S.W)]})()");
      await p.click(...(await px(p, c, r)));
      await until(p, "Game.l.length==1");
      await drawn(p);
      assert.match(await text(p, ".h-commit"), new RegExp(`${idle - 1} units without orders`));
      await p.clickOn('[data-a="undo"]');
      assert.equal(await p.eval("Game.l.length"), 0);
      await until(p, `document.querySelector('[data-a="undo"]').disabled`);
      await p.clickOn('[data-a="redo"]');
      assert.equal(await p.eval("Game.l.length"), 1);
      await p.eval(`Game.pickUnit(Rules.byId(Game.S,${u.id}))`);
      await drawn(p);
      assert.match(await text(p, ".h-order"), /^Moves to .+Withdraw$/);
      await p.clickOn('[data-a="drop"]');
      assert.equal(await p.eval("Game.l.length"), 0);
      // Mit Absicht stehen lassen
      await drawn(p);
      assert.equal(await text(p, ".h-todo"), "Choose a lit hex.Stay put");
      await p.clickOn('[data-a="hold"]');
      await drawn(p);
      assert.match(await text(p, ".h-order"), /^Stays put and digs inWithdraw$/);
      assert.match(await text(p, ".h-commit"), new RegExp(`${idle - 1} units without orders`));
      await p.clickOn('[data-a="drop"]');
      await drawn(p);
      assert.match(await text(p, ".h-commit"), new RegExp(`${idle} units without orders`));
    });

    await step("Bauen mit Zifferntaste, Kasse rechnet mit", async () => {
      const s = await p.eval("(()=>{const s=Plan.sites(Game.S,1,Game.l)[0]||Game.S.G.find((x)=>x.t=='F'&&x.o==1);const u=Rules.at(Game.S,s.c,s.r);if(u)Game.S.U.splice(Game.S.U.indexOf(u),1),Rules.touch(Game.S);return[s.c,s.r]})()");
      await p.click(...(await px(p, ...s)));
      await until(p, "Game.sel&&Game.sel.site");
      await p.key("3");
      const [k, cash] = await p.eval("(()=>{const q=Game.l.find((q)=>q.t=='b');return[q&&q.k==Game.sel?.list?.[2]||q&&q.k,Game.funds()]})()");
      assert.ok(k, "kein Bauauftrag");
      await drawn(p);
      assert.equal(await text(p, ".h-cash b"), cash.toLocaleString("en-US"));
      assert.ok(cash < 500);
      assert.equal(await p.eval("Game.l.filter((q)=>q.t=='p').length"), 0, "Ziffer gehört der Bauliste, nicht dem Kommandeur");
      // Das Kurzprofil unter der Liste gehört zur eben bestellten Einheit, auch wenn keine Maus darüberfuhr
      for (const [i, n] of [["1", 0], ["2", 1], ["1", 0]]) {
        await p.eval("Game.clear()");
        await p.key(i);
        await until(p, "Game.l.length==1");
        await drawn(p);
        assert.equal(await text(p, ".h-peek b"), await p.eval(`UN[Game.sel.list[${n}]].n`));
      }
      await p.eval("Game.clear(),Game.cancel()");
    });

    await step("Ausladen: Feld wählen, Befehl steht an der Ladung, zurück an Bord", async () => {
      const v = await p.eval(`(()=>{const v=Lab.own((u)=>u.k=="K")[0],l=Lab.own((u)=>UN[u.k].cl=="i").slice(0,2);
        v.k="G";l.forEach((u)=>Object.assign(u,{in:v.id,c:v.c,r:v.r}));Rules.touch(Game.S);Game.pickUnit(v);return{l:l.map((u)=>u.id)}})()`);
      await drawn(p);
      await p.clickOn(`[data-a="unload:${v.l[0]}"]`);
      await until(p, "Game.sel&&Game.sel.at&&Game.sel.at.length");
      await drawn(p);
      assert.match(await text(p, ".h-dos"), /Going ashore.*Choose a green hex/);
      const [c, r] = await p.eval("Game.sel.at[0]");
      await p.click(...(await px(p, c, r)));
      await until(p, "Game.l.length==1");
      assert.deepEqual(await p.eval("(({t,id,c,r})=>[t,id,c,r])(Game.l[0])"), ["u", v.l[0], c, r]);
      await drawn(p);
      assert.match(await text(p, ".h-cargo"), /going ashore/);
      await p.clickOn(`[data-a="stay:${v.l[0]}"]`);
      assert.equal(await p.eval("Game.l.length"), 0);
      // Erst fahren, dann aussteigen: Die Tafel bleibt offen, und ein neues Ziel sagt, wer wieder an Bord bleibt
      const far = () => p.eval(`(()=>{const S=Game.S,u=Game.sel.u,l=[...Game.sel.go.keys()].map((i)=>[i%S.W,Math.floor(i/S.W)]).sort((a,b)=>Hex.dist(u,{c:b[0],r:b[1]})-Hex.dist(u,{c:a[0],r:a[1]}));return[l[0],l.find((x)=>Hex.dist({c:x[0],r:x[1]},{c:l[0][0],r:l[0][1]})>2)]})()`),
        [a, b] = await far();
      await p.click(...(await px(p, ...a)));
      await until(p, "Game.l.length==1&&Game.sel&&Game.sel.u");
      await drawn(p);
      await p.clickOn(`[data-a="unload:${v.l[1]}"]`);
      await until(p, "Game.sel&&Game.sel.at&&Game.sel.at.length");
      assert.ok(await p.eval(`Game.sel.at.every(([c,r])=>Hex.dist({c,r},{c:${a[0]},r:${a[1]}})==1)`), "die Felder liegen am Ziel der Fahrt");
      await p.click(...(await px(p, ...(await p.eval("Game.sel.at[0]")))));
      await until(p, "Game.l.length==2");
      await drawn(p); // die Karte rückt noch neben die Tafel
      await sleep(120);
      await p.click(...(await px(p, ...b)));
      await until(p, "Game.l.length==1");
      await drawn(p);
      assert.match(await text(p, ".h-toast"), /stays aboard. Choose again who goes ashore/);
      assert.equal(await p.eval(`document.querySelectorAll('.h-cargo [data-a^="unload:"]').length`), 2);
      // Wer erst jetzt einsteigt, kann am Ziel ebenfalls gleich wieder hinaus
      const x = await p.eval(`(()=>{const S=Game.S,v=Game.sel.u;Game.clear();S.U.splice(S.U.findIndex((u)=>u.id==${v.l[1]}),1);const u=Lab.own((u)=>UN[u.k].cl=="i")[0],t=S.G.find((t)=>Hex.dist(v,t)==1&&!Rules.at(S,t.c,t.r)&&Rules.stand(S,u,t.r*S.W+t.c));Object.assign(u,{c:t.c,r:t.r});Rules.touch(S);Game.put({t:"m",u:u.id,path:[[v.c,v.r]],on:v.id});Game.pickUnit(v);return u.id})()`);
      await drawn(p);
      assert.match(await text(p, ".h-cargo"), /boarding/);
      assert.ok(await p.eval(`!!document.querySelector('[data-a="unload:${x}"]')`));
      await open(p, "map=0&co=reyes,brandt");
    });

    await step("Dossier und Feldkarte rechnen mit Kommandeur und Vorgaben", async () => {
      // Full Throttle gibt Fahrzeugen in dieser Runde zwei Schritte mehr: eingeplant zählt es schon im Dossier
      await open(p, "map=0&co=stahl,brandt");
      const [was, will] = await p.eval(`(()=>{const u=Lab.own((u)=>UN[u.k].cl=="armor"||u.k=="K")[0];Game.pickUnit(u);return[Rules.mv(Game.S,u),Rules.mv(Plan.view(Game.S,1,[{t:"p",i:0}]),u)]})()`);
      assert.equal(will, was + 2);
      await drawn(p);
      assert.match(await text(p, ".h-stats"), new RegExp(`^${was} ?move`));
      await p.clickOn('.h-pows [data-a="power:0"]');
      await drawn(p);
      assert.match(await text(p, ".h-stats"), new RegExp(`^${will} ?move`));
      // Ein Gebäude nennt, was sein Besitzer wirklich bekommt: mit dem Aufschlag von Nyx, bei Einkommen null gar nichts
      const pays = async (o) => (await open(p, "map=0&" + o), await p.eval(`Lab.tile((t)=>t.t=="c"&&t.o!=2);0`), await drawn(p), /Pays ([\d,]+)/.exec(await text(p, ".h-dos"))?.[1]),
        base = await p.eval("TR.c.inc");
      assert.equal(await pays("co=reyes,brandt"), String(base));
      assert.equal(await pays("co=nyx,brandt"), String(Math.round(base * 1.1)));
      assert.equal(await pays('co=reyes,brandt&opt={"inc":[0,1]}'), undefined);
    });

    await step("Gegnerischer Kommandeur: Ein Klick zeigt, was er kann und wann", async () => {
      await open(p, "map=0&co=reyes,stahl");
      await p.clickOn(".h-rival");
      await until(p, `!document.querySelector(".h-panel").hidden`);
      await drawn(p);
      const s = await text(p, ".h-panel");
      for (const t of await p.eval("[CO.stahl.n,CO.stahl.pd,...CO.stahl.pw.flatMap((w)=>[w.n,w.d])]")) assert.ok(s.includes(t), t);
      assert.match(s, /Only in a round in which they move\..*Only in a round in which they attack\./);
      assert.equal(await p.eval(`document.querySelectorAll('.h-panel [data-a^="power"]').length`), 0, "seine Befehle lassen sich nicht drücken");
      await p.clickOn(".h-rival");
      await until(p, `document.querySelector(".h-panel").hidden`);
    });

    await step("Fremder Text in Vorgaben und Zielen bleibt Text", async () => {
      const evil = `"><img src=x onerror=window.hit_=1>`;
      await open(p, "map=0&co=reyes,brandt");
      const bad = await p.eval(`(async()=>{
        const x=${JSON.stringify(evil)},bad=[],hud=document.getElementById("hud"),
          soil=(S)=>{Object.assign(S.opt,{mode:"domination",limit:x,goal:x});S.mis={id:x,clock:{n:x,at:S.rd+2},ask:null,obj:["open","done","fail",x].map((st,i)=>({id:x+i,t:x,st,n:x,of:x,main:i<1}))}},
          look=(w)=>{if(hud.querySelector("img"))bad.push(w)},
          rest=()=>new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        soil(Game.S);soil(Game.V);
        for(const k of ["tide","goals","goals","log","orders","co","foe","more"]){UI.toggle(k);await rest();look(k)} // Ziele: zugeklappt nur die Kopfzeile, dann die Liste
        UI.back();Game.emit("after",{e:"mis",v:{...Game.S.mis,obj:Game.S.mis.obj.map((o)=>({...o,st:"done"}))}},{});await rest();look("Meldung");
        const a={p:1,id:x,who:x,q:x,opts:[x,x]};Game.S.mis.ask=a;Game.emit("ask",a);await rest();look("Frage");
        UI.back();Lab.say([x,x,x]);await rest();UI.advance();look("Dialog");UI.back();
        await new Promise((r)=>setTimeout(r,120));
        return[...bad,window.hit_?"ausgeführt":""].filter(Boolean)})()`);
      assert.deepEqual(bad, []);
    });

    await step("Schon das erste erfüllte Ziel wird gemeldet, zusammen mit dem, das es ablöst", async () => {
      await open(p, "mis=light");
      await p.eval("UI.back();0");
      const [a, b] = await p.eval(`(()=>{const m=structuredClone(Game.S.mis),a=m.obj.find((o)=>o.st=="open"),b=m.obj.find((o)=>o.st=="hidden");a.st="done";b.st="open";Game.emit("after",{e:"mis",v:m});return[a.t,b.t]})()`);
      await until(p, `T.text(".h-note")`);
      await drawn(p);
      assert.deepEqual(await p.eval(`[...document.querySelectorAll(".h-note > div")].map((e)=>e.textContent.trim())`), ["Done: " + a, "New objective: " + b]);
    });

    await step("Rückfrage sagt, was Einheiten ohne Befehl tun", async () => {
      for (const [me, re] of [[1, "M"], [2, "A"]]) {
        await open(p, `map=0&co=reyes,brandt&me=${me}`);
        assert.equal(await p.eval("Game.role()"), re);
        await p.eval("UI.end();0");
        await drawn(p);
        assert.match(await text(p, ".h-sure"), re == "M" ? /(They stay|It stays) put\. Land units dig in\./ : /(They hold their|It holds its) fire\./);
      }
    });

    await step("Einheitenbilder kommen nach, wenn die Grafikkarte wieder da ist", async () => {
      await open(p, "map=0&co=reyes,brandt");
      const n = await p.eval(`(async()=>{
        const real=View.icon,hud=document.getElementById("hud"),
          blank=()=>[...hud.querySelectorAll("canvas[data-k]")].filter((c)=>!c.getContext("2d").getImageData(0,0,c.width,c.height).data.some((v)=>v)).length,
          rest=()=>new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        View.icon=()=>null;Lab.site();await rest();
        const all=hud.querySelectorAll("canvas[data-k]").length,gone=blank();
        View.icon=(k,q,n)=>{const c=document.createElement("canvas");c.width=c.height=n;const g=c.getContext("2d");g.fillRect(0,0,n,n);return c};
        dispatchEvent(new Event("pictures"));const back=blank();View.icon=real;
        return[all,gone,back]})()`);
      assert.ok(n[0] > 3 && n[1] == n[0], "ohne Grafikkarte sind sie leer: " + n);
      assert.equal(n[2], 0, "danach nicht mehr");
    });

    await step("Kommandeursbefehl: sofort und mit Zielwahl", async () => {
      await p.clickOn('.h-pows [data-a="power:0"]');
      assert.deepEqual(await p.eval("Game.l.filter((q)=>q.t=='p').map((q)=>q.i)"), [0]);
      await until(p, `document.querySelector('.h-pows [data-a="power:0"]').getAttribute("aria-pressed")=="true"`);
      await p.clickOn('.h-pows [data-a="power:0"]');
      assert.equal(await p.eval("Game.l.length"), 0);
      await open(p, 'map=0&co=nyx,brandt&opt={"cp":[9,9]}');
      await p.clickOn('.h-pows [data-a="power:1"]');
      await until(p, "Game.sel&&Game.sel.pw==1");
      await drawn(p);
      assert.match(await text(p, ".h-dos"), /Choose the target hex/);
      await p.click(...(await px(p, 6, 4)));
      // Dort ist niemand zu sehen: Das Spiel fragt einmal nach, und erst die zweite Wahl desselben Felds gilt
      await until(p, `/^Nobody in sight there/.test(T.text(".h-toast"))`);
      assert.deepEqual(await p.eval("[Game.l.length,Game.sel.pw]"), [0, 1]);
      await p.click(...(await px(p, 6, 4)));
      assert.deepEqual(await p.eval("(({t,i,c,r})=>[t,i,c,r])(Game.l[0]||{})"), ["p", 1, 6, 4]);
    });

    await step("Kommandeursbefehl: Was verpufft oder den eigenen Leuten schadet, steht dabei", async () => {
      // Holt: Ebb Call legt eigene Schiffe im Watt trocken; Brandt: Fire for Effect braucht Artillerie
      await open(p, "map=0&co=holt,stahl");
      const lo = await p.eval(`CO.holt.pw.findIndex((w)=>w.fx.some((f)=>f.t=="tide"&&f.v<0))`),
        n = await p.eval(`(()=>{const S=Game.S,l=S.G.filter((t)=>t.fl&&!Rules.at(S,t.c,t.r)),u=Lab.own((u)=>UN[u.k].sea&&!UN[u.k].big)[0];u.c=l[0].c;u.r=l[0].r;Rules.touch(S);Game.emit("orders");return Game.risk(${lo}).aground})()`);
      assert.ok(n >= 1);
      await drawn(p);
      const tip = (i) => p.eval(`document.querySelector('.h-pows [data-a="power:${i}"]').dataset.tip`);
      assert.match(await tip(lo), new RegExp(`Runs ${n} of your ships aground`));
      await p.eval("UI.toggle('co');0");
      await drawn(p);
      assert.match(await text(p, ".h-panel .h-harm"), new RegExp(`Runs ${n} of your ships aground`));
      await open(p, "map=0&co=brandt,stahl");
      await p.eval(`Game.S.U.splice(0,Game.S.U.length,...Game.S.U.filter((u)=>!(u.p==1&&UN[u.k].ind)));Rules.touch(Game.S);Game.S.mp=Game.S.rd=2;Game.emit("orders");0`);
      const gun = await p.eval(`CO.brandt.pw.findIndex((w)=>w.fx.every((f)=>f.t=="buff"&&f.c=="ind"))`);
      await until(p, `/You have no artillery/.test(document.querySelector('.h-pows [data-a="power:${gun}"]')?.dataset.tip)`);
      assert.ok(await p.eval(`document.querySelector('.h-pows [data-a="power:${gun}"]').classList.contains("h-p-dud")`));
      await p.clickOn(`.h-pows [data-a="power:${gun}"]`);
      await until(p, `/You have no artillery/.test(T.text(".h-toast"))`);
      assert.equal(await p.eval("Game.l.length"), 0);
    });

    await step("Gefecht nennt sein Ziel: anfangs ausgeschrieben, später eine Zeile, auf Klick wieder ganz", async () => {
      await open(p, "map=0&co=reyes,brandt");
      assert.match(await text(p, ".h-goals"), /Take their headquarters.*Move infantry onto it.*Keep yours/);
      await open(p, "map=0&rounds=4&co=reyes,brandt");
      assert.equal(await text(p, ".h-goals ul"), null);
      assert.match(await text(p, ".h-goals"), /Take their headquarters/);
      await p.clickOn('.h-goals [data-a="goals"]');
      await until(p, `/Move infantry onto it/.test(T.text(".h-goals ul"))`);
      await p.clickOn('.h-goals [data-a="goals"]');
      await until(p, `!T.text(".h-goals ul")`);
      await open(p, 'map=0&co=reyes,brandt&opt={"mode":"domination","goal":30,"limit":40}');
      const s = await text(p, ".h-goals");
      for (const t of ["Score 30 points first", "Every radar station you own scores 2 points each time both sides have moved", "Or take their headquarters", "Be ahead after round 40"]) assert.ok(s.includes(t), t + " fehlt: " + s);
      // Die Hilfe an der Punkteleiste sagt dasselbe
      assert.match(await p.eval(`document.querySelector(".h-race").dataset.tip`), /score for their owner each time both sides have moved. First to 30 wins/);
    });

    await step("Karte rückt so, dass die Tafel keine Zielfelder verdeckt; die Einheit bleibt im Bild", async () => {
      const o = [];
      for (const [w, h] of [[1280, 800], [1024, 768]]) {
        await p.resize(w, h);
        await open(p, "map=0&co=reyes,brandt");
        for (const u of await p.eval("Lab.own((u)=>Plan.moves(Game.S,1,[],u).go.size>4).slice(0,6).map((u)=>[u.id,u.c,u.r])")) {
          // Die Einheit steht knapp links neben der Tafel
          await p.eval(`(()=>{Game.cancel();View.cam.to(${u[1]},${u[2]});const q=View.project(${u[1]},${u[2]});View.cam.pan(${w - 420}-q[0],${h * 0.35}-q[1]);Game.pickUnit(Rules.byId(Game.S,${u[0]}))})()`);
          await drawn(p);
          await sleep(120);
          // Verdeckt ist ein Feld schon, wenn fast die Hälfte davon unter der Tafel liegt
          const r = await p.eval(`(()=>{const b=document.querySelector(".h-dos").getBoundingClientRect(),q=View.project(${u[1]},${u[2]}),x=View.project(${u[1]}+1,${u[2]}),d=Math.hypot(x[0]-q[0],x[1]-q[1])*.45,n=[...Game.sel.go.keys()].filter((i)=>{const e=View.project(i%Game.S.W,Math.floor(i/Game.S.W));return e[0]>b.left-d&&e[0]<b.right+d&&e[1]>b.top-d&&e[1]<b.bottom+d}).length;return[n,q[0]]})()`);
          if ((r[0] && r[1] > 262) || r[1] < 40) o.push([w, ...u, ...r].join());
        }
      }
      await p.resize(1280, 800);
      assert.deepEqual(o, []);
    });

    await step("Leere Runde läuft von selbst weiter; jede Eingabe hält sie an", async () => {
      // Runde 2 greift an, aber kein Gegner steht in Reichweite
      const start = async (flow = 1) => {
        await open(p, `map=1&flow=${flow}&noask=1&co=reyes,brandt&opt={"cp":[0,0]}`);
        assert.equal(await p.eval(`!!document.querySelector(".h-coast")`), false, "in Runde 1 gibt es etwas zu tun");
        await p.eval(`(()=>{const S=Game.S,own=Lab.own();S.U.splice(0,S.U.length,...S.U.filter((u)=>u.p!=2||own.every((a)=>Hex.dist(a,u)>12)));Rules.touch(S);Game.advise();Game.end()})()`);
        await until(p, `(Game.phase=="play"&&Game.skip(2),Game.phase=="plan"&&Game.S.rd==2)`, 8000);
        assert.equal(await p.eval("Game.idle().length"), 0);
      };
      await start();
      await until(p, `document.querySelector(".h-coast")`);
      assert.match(await text(p, ".h-commit"), /Nothing to order, moving on/);
      await until(p, `(Game.phase=="play"&&Game.skip(2),Game.S.rd==3&&Game.phase=="plan")`, 8000);
      await sleep(300);
      assert.equal(await p.eval(`!!document.querySelector(".h-coast")`), false, "in Runde 3 wird wieder gezogen");
      for (const [what, f] of [
        ["Taste", () => p.key("x")],
        ["Klick auf die Karte", () => p.click(640, 420)],
        ["Mausrad", () => p.wheel(640, 420, 120)],
      ]) {
        await start();
        await until(p, `document.querySelector(".h-coast")`);
        await f();
        await until(p, `!document.querySelector(".h-coast")`, 600);
        await sleep(2300);
        assert.deepEqual(await p.eval("[Game.phase,Game.S.rd]"), ["plan", 2], what + " hält an");
        assert.equal(await p.eval(`/moving on/.test(document.querySelector(".h-commit").innerText)`), false);
      }
      // Der Knopf selbst wirkt auch während der Frist, und zwar einmal
      await start();
      await until(p, `document.querySelector(".h-coast")`);
      await p.clickOn('[data-a="end"]');
      await until(p, `Game.phase=="play"||Game.S.rd==3`, 1500);
      // Wer die Runde selbst abschließen will, stellt es ab
      await start(0);
      await sleep(2300);
      assert.deepEqual(await p.eval("[Game.phase,Game.S.rd]"), ["plan", 2], "abgestellt");
    });

    await step("Aufsteigende Texte überdecken weder einander noch die Instrumente", async () => {
      await open(p, "map=0&co=reyes,brandt");
      const o = await p.eval(`(async()=>{
        const o=[],put=(x,y,l)=>l.forEach(([t,big,wait])=>Tags.pop(()=>[x,y,60],t,"#fff",{big,wait,ms:1.6}));
        put(420,430,[["-4",1,0],["Destroyed",1,0],["Dug in",0,60],["Capturing",0,260]]);
        put(440,440,[["-2",1,120],["Repaired",0,300]]);
        put(640,96,[["Supply drop in 2",0,0],["+200",1,80],["Storm",0,160]]);
        put(60,40,[["-6",1,0],["Aground",0,90]]);
        const r=[".h-duel",".h-tide",".h-purse"].map((s)=>document.querySelector(s).getBoundingClientRect());
        // Ein neuer Text schiebt die älteren erst beiseite: Es zählt, wer eine Weile steht. Stockt der Rechner, steht auch die Zeit
        const age={};
        for(let t0=performance.now(),last=t0,l=[];performance.now()-t0<600||(l.length&&performance.now()-t0<9000);){
          await new Promise(requestAnimationFrame);
          const now=performance.now(),dt=Math.min(100,now-last);
          last=now;
          l=Tags.shown();
          for(const [t] of l)age[t]=(age[t]??-dt)+dt;
          l.forEach(([t,x,y,w,h],i)=>{
            if(age[t]<200)return;
            for(const [u,a,b,c,d] of l.slice(i+1))if(age[u]>=200&&Math.abs(x-a)<w+c-3&&Math.abs(y-b)<h+d-3)o.push(t+" auf "+u);
            for(const b of r)if(x+w>b.left&&x-w<b.right&&y+h>b.top&&y-h<b.bottom-1)o.push(t+" unter dem Instrument");
            if(x-w<0||x+w>innerWidth)o.push(t+" ragt hinaus");
          });
        }
        return[...new Set(Object.keys(age).length==11?o:["nur "+Object.keys(age)])];
      })()`);
      assert.deepEqual(o, []);
    });

    await step("Vorschau zeigt genau den Schaden aus Rules.fore", async () => {
      await open(p, "map=0&rounds=3&co=reyes,brandt");
      const l = await p.eval("(()=>{const l=Lab.own().flatMap((a)=>Plan.targets(Game.S,1,Game.l,a).map((d)=>{const f=Rules.fore(Game.S,a,d,{L:Game.l,fl:undefined});return[a.id,d.id,a.c,a.r,d.c,d.r]}));return l})()");
      assert.ok(l.length, "Lage ohne Ziele");
      const [a, d, , , c, r] = l[0];
      await p.eval(`Game.pickUnit(Rules.byId(Game.S,${a}))`);
      await p.mouse("mouseMoved", ...(await px(p, c, r)));
      await until(p, `(()=>{const e=document.querySelector(".h-fore");return !e.hidden&&e.dataset.at=="${a}>${d}"})()`);
      // Alle Paare: angezeigte Zahlen gegen die Regeln
      const bad = await p.eval(`(async()=>{const o=[],g=(s)=>T.text(s).replace("−","-");
        for(const [a,d] of ${JSON.stringify(l.map((x) => x.slice(0, 2)))}){
          const A=Rules.byId(Game.S,a),D=Rules.byId(Game.S,d),f=Plan.fore(Game.S,1,Game.l,A,D);
          Game.pickUnit(A);Game.hover(D.c,D.r);UI.frame(0);
          const n=[...document.querySelectorAll(".h-fore .h-fl > b")].map((e)=>e.textContent.replace("−","-"));
          if(n[0]!=String(f.n?-f.n:0)||n[1]!=String(f.q?-f.q:0)||!!f.kill!=!!document.querySelector(".h-fore .h-stamp"))o.push([a,d,n,f]);
        }return o})()`);
      assert.deepEqual(bad, []);
      // Auch wenn das Ziel am rechten Rand steht, liegt sie neben dem Blatt der eigenen Einheit und nicht darauf
      const over = await p.eval(`(async()=>{const o=[],q=(s)=>document.querySelector(s).getBoundingClientRect(),[a,d,,,c,r]=${JSON.stringify(l[0])};let near=0;
        Game.pickUnit(Rules.byId(Game.S,a));
        for(let x=0.5;x<1;x+=0.06){
          View.cam.to(c,r,{ms:1});await new Promise((r)=>setTimeout(r,60));
          View.cam.shift(innerWidth*(x-0.5),0,1);await new Promise((r)=>setTimeout(r,60));
          Game.hover(-1,-1);Game.hover(c,r);UI.frame(0);UI.frame(0);
          const F=q(".h-fore"),B=q(".h-dos");
          if(!F.width||!B.width)continue;
          if(F.top<B.bottom&&B.left-F.right<20)near++;
          if(F.right>B.left&&F.left<B.right&&F.top<B.bottom&&F.bottom>B.top)o.push([x,Math.round(F.right),Math.round(B.left)]);
        }return [o,near]})()`);
      assert.deepEqual([over[0], over[1] > 0], [[], true], JSON.stringify(over));
      await p.eval(`Game.pickUnit(Rules.byId(Game.S,${a}))`);
      await p.click(...(await px(p, c, r)));
      assert.deepEqual(await p.eval("Game.l.map((q)=>[q.t,q.u,q.e])"), [["a", a, d]]);
    });

    await step("Abschluss: Rückfrage, Abspielen mit Pause und Tempo, nächste Runde", async () => {
      const rd = await p.eval("Game.S.rd");
      await p.clickOn('[data-a="end"]');
      await until(p, `!document.querySelector(".h-sure").hidden`);
      await p.clickOn('[data-a="idle"]');
      assert.ok(await p.eval("!!Game.sel.u"), "zeigt keine Einheit ohne Befehl");
      await drawn(p);
      await p.clickOn('[data-a="end"]');
      await until(p, `!document.querySelector(".h-sure").hidden`);
      await p.clickOn('[data-a="endnow"]');
      await until(p, `Game.phase=="play"&&T.text('[data-a="rate"]')`);
      assert.equal(await p.eval(`document.querySelectorAll(".h-act kbd").length`), 0, "Tasten stehen nur auf den Knöpfen einer Wiederholung");
      await p.clickOn('[data-a="pause"]');
      assert.equal(await p.eval("Game.pause"), true);
      await p.clickOn('[data-a="rate"]');
      assert.equal(await p.eval("Game.rate"), 1.5);
      await until(p, `T.text('[data-a="rate"]')=="1.5×"`);
      await p.clickOn('[data-a="skipall"]');
      await until(p, `Game.phase=="plan"&&Game.S.rd==${rd + 1}`);
      await drawn(p);
      assert.match(await text(p, ".h-read"), new RegExp("Round " + (rd + 1)));
      await p.clickOn('[data-a="log"]');
      await until(p, `!document.querySelector(".h-panel").hidden`);
      assert.match(await text(p, ".h-panel"), new RegExp(`^Battle log.*Round ${rd}\\w+ .+`));
    });

    await step("Dialog: erst ganzer Satz, dann weiter, Skip beendet die Folge", async () => {
      await open(p, "mis=light");
      await p.eval(`Lab.say(["okoro","The tide turns at eleven, and it does not wait for anybody's paperwork.","calm"],["Radio operator","Understood.",""],["holt","Never reached.","grin"])`);
      await until(p, `T.text(".h-name")`);
      assert.match(await text(p, ".h-name"), /^Amara Okoro ?Colonel$/);
      assert.ok(await p.eval("UI.modal"));
      const [x, y] = await p.eval(`(()=>{const b=document.querySelector(".h-text").getBoundingClientRect();return[b.left+40,b.top+8]})()`);
      await p.click(x, y);
      assert.equal(await p.eval(`document.querySelector(".h-rest").textContent`), "", "erster Klick zeigt den ganzen Satz");
      assert.match(await text(p, ".h-name"), /Okoro/);
      await p.clickOn('[data-a="say"]');
      await until(p, `T.text(".h-name")=="Radio operator"`);
      await p.key(" ");
      await p.key(" ");
      await until(p, `/Holt/.test(T.text(".h-name"))`);
      await p.clickOn('[data-a="skipsay"]');
      await until(p, `Lab.told&&!UI.modal&&T.text(".h-say")==null`);
    });

    await step("Entscheidung: vertagen, wieder öffnen, beantworten", async () => {
      await p.eval(`(()=>{const a={p:1,id:"gate",who:"okoro",q:"That's enough to live on. Do I shut the gate?",opts:["Shut the gate.","Leave it open."]};Game.S.mis.ask=a;Game.emit("ask",a)})()`);
      await until(p, `T.text(".h-ask h2")`);
      assert.match(await text(p, ".h-ask h2"), /shut the gate/);
      await p.clickOn('[data-a="later"]');
      await until(p, `T.text('[data-a="askagain"]')`);
      await p.clickOn('[data-a="askagain"]');
      await until(p, `T.text(".h-ask h2")`);
      await p.key("2");
      await until(p, `Game.l.some((q)=>q.t=="x"&&q.i==1)`);
      assert.equal(await p.eval("UI.modal"), false);
    });

    await step("Am geteilten Bildschirm verdecken die Hälften den ganzen Tisch, und keine verrät, was die andere befiehlt", async () => {
      await p.goto(srv.url + "tidewar/index.html?mute&view=2d&quick=k1&mode=hot&opt=" + encodeURIComponent('{"seed":5,"fog":1}'));
      const D = split(player(p)),
        // Auch dicht an der Naht: Dort liegt zwischen den Hälften nur sie über dem Tisch
        hidden = `(()=>{const e=document.getElementById("split"),m=innerWidth/2;if(!e)return"fehlt";
          for(const h of e.querySelectorAll(".s-half")){const s=getComputedStyle(h);if(!/^rgb\\(/.test(s.backgroundColor)||s.opacity!=1)return"durchsichtig"}
          for(const x of [...Array(Math.ceil(innerWidth/97)).keys()].map((i)=>4+i*97).concat([-3,-2,-1,0,1,2,3].map((i)=>m+i)))
            for(let y=4;y<innerHeight;y+=71){const t=document.elementFromPoint(x,y);if(!t||t===e||!e.contains(t))return x+","+y}return""})()`,
        // Bis auf den Haken „ist fertig“, für den die Fußzeile zusammenrücken darf
        hud = (q) => D.seat(q, `(()=>{const e=document.getElementById("hud").cloneNode(true);e.querySelector(".h-mate")?.remove();e.querySelector(".h-tight")?.classList.remove("h-tight");return e.innerHTML})()`),
        named = `[...new Set(document.getElementById("hud").innerHTML.match(/Q\\d+Q/g)||[])]`;
      // Schon beim Platznehmen, und jede Tafel nennt ihre Seite
      await until(p, `/Meridian League/.test(T.text(".s-p1 h2"))&&/Cinder Pact/.test(T.text(".s-p2 h2"))`, 15000);
      assert.equal(await p.eval(hidden), "");
      await D.sit();
      await until(p, `!T.text(".s-card")`); // Die Tafeln sind ausgeblendet
      assert.equal(await p.eval(hidden), "");
      for (const f of [(s) => p.eval(s), (s) => D.seat(1, s), (s) => D.seat(2, s)]) await f(`for(const S of [Game.S,Game.V])S.U.forEach((u)=>(u.nm="Q"+u.id+"Q"));0`);
      // Seite 1 plant und liest ihre Befehle nach; rechts und auf dem Tisch darunter ändert sich davon nichts
      await D.until(2, `!T.text(".h-ban")&&!!T.text(".h-look")`); // Der Titel ist weg, und das Feld unter dem Cursor steht da
      const was = await hud(2);
      await D.seat(1, `Game.advise(),UI.toggle("orders"),0`);
      await D.until(1, `/Q\\d+Q/.test(T.text(".h-panel"))`);
      assert.equal(await hud(2), was);
      assert.deepEqual(await p.eval(named), []);
      await D.ready(1);
      await D.until(2, `/is ready/.test(T.text(".h-mate"))`);
      assert.equal(await hud(2), was, "mehr als „fertig“ erfährt die andere Seite nicht");
      assert.equal(await p.eval(hidden), "");
      // Danach sieht jede die Runde aus eigener Sicht, in ihrer Hälfte: Der Tisch bleibt verdeckt
      await D.seat(2, "Game.advise(),0");
      await D.ready(2);
      for (const q of [1, 2]) await D.until(q, `Game.phase=="play"&&Game.viewer==${q}`);
      assert.equal(await p.eval(hidden), "");
      assert.deepEqual(await p.eval(named), []);
      for (const q of [1, 2]) await D.do(q, "+right"); // vorspulen
      await D.plan(2);
      assert.equal(await p.eval(hidden), "");
      for (const [q, t] of [[1, /You attack/], [2, /You move/]]) await D.until(q, `${t}.test(T.text(".h-own"))`);
    });

    await step("Mit Nebel steht nie eine verborgene Einheit im DOM", async () => {
      await open(p, "map=0&fog=1&noask=1&co=reyes,brandt");
      const r = await p.eval(`(async()=>{
        const hud=document.getElementById("hud"),ok=new Set(),bad=new Set(),live=[...hud.querySelectorAll(".h-dos,.h-look,.h-fore,.h-alerts,.sr[data-n]")];let shown=0;
        const name=(S)=>S&&S.U.forEach((u)=>(u.nm="Q"+u.id+"Q")),
          see=()=>{for(const S of [Game.S,Game.V])if(S&&S===(Game.phase=="plan"?Game.S:Game.V))S.U.forEach((u)=>(u.p==1||!Game.veiled(u))&&ok.add(u.id))},
          scan=(w)=>{for(const m of hud.innerHTML.matchAll(/Q(\\d+)Q/g)){shown++;ok.has(+m[1])||bad.add(m[1]+" "+w)}},
          strict=(w)=>{for(const e of live)for(const m of e.innerHTML.matchAll(/Q(\\d+)Q/g))if(Game.veiled(Rules.byId(Game.S,+m[1])))bad.add(m[1]+" "+w+" "+e.className)};
        name(Game.S);name(Game.V);see();
        Game.on("ev",(e,o)=>{o=o||{};if(e.A&&!o.hA)ok.add(e.A.id);if(e.D&&!o.hD)ok.add(e.D.id);if(e.u&&!o.hide)ok.add(e.u.id);if(e.id!=null&&!o.hide)ok.add(e.id);see()});
        Game.on("phase shown",()=>{name(Game.S);name(Game.V);see()});
        new MutationObserver(()=>scan(Game.phase)).observe(hud,{childList:true,subtree:true,attributes:true,characterData:true});
        UI.toggle("log");Game.rate=3;
        const poke=()=>{ // auf jedes Feld zeigen und klicken, unter dem etwas Verborgenes steht
          for(const u of Game.S.U)if(Game.veiled(u)){Game.hover(u.c,u.r);UI.frame(0);Game.select({tile:Rules.tile(Game.S,u.c,u.r),c:u.c,r:u.r});UI.frame(0);strict("Feld");Game.click(u.c,u.r);UI.frame(0);strict("Klick");Game.clear();Game.cancel()}
          Game.hover(-1,-1)};
        const veiled=Game.S.U.filter((u)=>Game.veiled(u)).length;
        await Lab.rounds(6,poke);scan("Ende");
        return{veiled,shown,bad:[...bad],rival:T.text(".h-rival")}})()`);
      assert.ok(r.veiled > 3 && r.shown > 50, JSON.stringify(r));
      assert.deepEqual(r.bad, []);
      assert.match(r.rival, /^Brandt[\d.]+ CP$/, "Kasse des Gegners nur ohne Nebel");
    });

    await step("Tastatur: I springt in die Oberfläche, Tab wandert, Fokus ist sichtbar", async () => {
      await open(p, "map=0&rounds=2&co=reyes,brandt");
      await p.eval("Lab.unit('G')||Lab.unit()");
      await drawn(p);
      await p.key("i");
      const at = () => p.eval(`(()=>{const e=document.activeElement,s=getComputedStyle(e);return[e.dataset.a||e.tagName,s.outlineStyle,parseFloat(s.outlineWidth)]})()`),
        a = await at();
      assert.ok(a[1] != "none" && a[2] >= 2, "Fokus unsichtbar: " + a);
      await p.key("Tab");
      const b = await at();
      assert.notEqual(b[0], a[0]);
      assert.ok(b[1] != "none" && b[2] >= 2, "Fokus unsichtbar: " + b);
      // Tab bleibt in der Oberfläche und kommt im Kreis zurück, rückwärts genauso
      const all = [];
      for (const mod of ["", "shift"]) {
        const l = [];
        for (let i = 0; i < 60 && !(l.length > 1 && l.at(-1) == l[0]); i++) l.push(await p.eval(`(()=>{const e=document.activeElement;return document.getElementById("hud").contains(e)?e.dataset.a||e.className:"draußen"})()`)), await p.key("Tab", mod);
        assert.ok(!l.includes("draußen"), "Tab verlässt die Oberfläche: " + l);
        assert.ok(l.length > 8 && l.at(-1) == l[0], "Tab kommt nicht herum: " + l);
        all.push([...new Set(l)].sort().join());
      }
      assert.equal(all[0], all[1]);
      for (const a of ["end", "panel:foe", "menu"]) assert.ok(all[0].split(",").includes(a), a + " ist mit Tab nicht zu erreichen: " + all[0]);
    });

    await step("Tastatur: Verschwindet der gedrückte Knopf, bleibt der Fokus in der Tafel, und die nächste Leertaste beendet keine Runde", async () => {
      await open(p, "map=0&co=reyes,brandt&opt={\"fund\":[2000,2000]}");
      const at = () => p.eval(`(()=>{const e=document.activeElement;return e.closest?.(".h-panel")?"Tafel":e.closest?.(".h-dos")?"Dossier":e.closest?.("#hud")?"sonst":"nirgends"})()`),
        /** Knopf mit der Tastatur drücken: hinspringen, Leertaste. */
        press = async (s) => {
          await drawn(p);
          assert.ok(await p.eval(`(()=>{const b=document.querySelector(${JSON.stringify(s)});b&&b.focus();return !!b&&document.activeElement===b})()`), s + " ist nicht da");
          await p.key(" ");
          await drawn(p);
        };
      // Befehl zurückziehen: Der Knopf „Withdraw“ ist danach weg
      await p.eval(`(()=>{const u=Lab.own((u)=>Plan.moves(Game.S,1,[],u).go.size>4)[0],i=[...Plan.moves(Game.S,1,[],u).go.keys()][3];Game.pickUnit(u);Game.click(i%Game.S.W,Math.floor(i/Game.S.W));Game.pickUnit(u)})()`);
      await press('.h-dos [data-a="drop"]');
      assert.equal(await p.eval("Game.l.length"), 0);
      assert.equal(await at(), "Dossier");
      // Liste der Befehle: den letzten streichen, dann alle
      await p.eval(`Game.advise(1),UI.toggle("orders")`);
      await drawn(p);
      const n = await p.eval("Game.l.length");
      assert.ok(n > 2);
      await press(`.h-panel [data-a="remove:${n - 1}"]`);
      assert.equal(await p.eval("Game.l.length"), n - 1);
      assert.equal(await at(), "Tafel");
      await press('.h-panel [data-a="clear"]');
      assert.equal(await p.eval("Game.l.length"), 0);
      assert.equal(await at(), "Tafel");
      await p.eval("UI.back()");
      // Und selbst dreimal hintereinander gedrückt schließt die Leertaste hier nichts ab
      await p.eval(`Game.pickUnit(Lab.own((u)=>Plan.moves(Game.S,1,[],u).go.size>4)[0])`);
      await press('.h-dos [data-a="hold"]');
      for (let i = 0; i < 3; i++) await p.key(" "), await drawn(p);
      assert.deepEqual(await p.eval(`[Game.phase,Game.S.rd,!!document.querySelector(".h-sure")?.offsetParent]`), ["plan", 1, false]);
      await p.eval("Game.clear(),Game.cancel()");
    });

    await step("Lesbar und im Bild: 1280×800, 1920×1080, groß und klein", async () => {
      const o = [];
      for (const [w, h, u] of [[1280, 800, 1], [1920, 1080, 1], [1280, 800, 1.15], [1280, 800, 1.3], [1280, 800, 0.9], [1024, 768, 1], [768, 1024, 1]]) {
        await p.resize(w, h);
        await open(p, `map=0&rounds=3&u=${u}&co=reyes,brandt&opt={"mode":"domination","goal":30}`);
        if (w == 1280 && u == 1) {
          const c = await p.eval("T.cover()");
          assert.ok(c <= 0.2, `bedeckt in Ruhe ${(c * 100).toFixed(1)} %`);
        }
        for (const js of ["0", "Lab.attack()", "Game.hover(-1,-1),Lab.foe()", "Lab.site()", "Game.cancel(),UI.toggle('co')", "UI.toggle('tide')", "UI.toggle('orders'),Game.advise()", "UI.toggle('orders'),Game.clear(),UI.end()", "UI.back(),Lab.unit(),UI.toggle('hold')", "Lab.warn(),Lab.unit()", "Lab.site()"]) {
          await p.eval(js + ";0");
          await drawn(p);
          if (/warn/.test(js)) assert.match(await p.eval(`document.querySelector(".h-alert").textContent`), /run aground/);
          const l = await p.eval("[...T.spill(),...T.faint(),...T.clash(),...T.lid()]"),
            c = await p.eval(`T.under('[data-a="end"]')`);
          if (c) l.push("Abschluss verdeckt von " + c);
          if (l.length) o.push(`${w}×${h} ×${u} ${js}: ${[...new Set(l)].join(" | ")}`);
        }
      }
      await p.resize(1280, 800);
      assert.deepEqual(o, []);
    });

    await step("UI.frame kostet unter 0,3 ms", async () => {
      await open(p, "map=0&rounds=3&co=reyes,brandt");
      const ms = await p.eval("(()=>{Lab.attack();const l=[];for(let i=0;i<400;i++){const t=performance.now();for(let j=0;j<10;j++)UI.frame(.016);l.push((performance.now()-t)/10)}return l.sort((a,b)=>a-b)[200]})()");
      assert.ok(ms < 0.3, ms + " ms");
    });
    assert.deepEqual(flaws(p), [], "Fehler in der Konsole");
  });

  const hand = t.test("am Handy und im echten Spiel", async (t) => {
    const p = B.page,
      step = (n, f) => t.test(n, f);
    await step("Finger: erstes Antippen zeigt die Vorschau, zweites greift an", async () => {
      await open(p, "map=0&rounds=3&co=reyes,brandt");
      const [a, d, c, r] = await p.eval("(()=>{const [a,d]=Lab.own().flatMap((a)=>Plan.targets(Game.S,1,Game.l,a).map((d)=>[a,d]))[0];Game.pickUnit(a);return[a.id,d.id,d.c,d.r]})()");
      await p.tap(...(await px(p, c, r)));
      await until(p, `Game.sel&&Game.sel.aim===${d}&&T.text(".h-fire")=="Attack"`);
      assert.equal(await p.eval("Game.l.length"), 0);
      // Die Vorschau steht unten an der Stelle des Blatts; das Ziel bleibt frei
      await drawn(p);
      const free = () => p.eval(`(()=>{const q=View.project(${c},${r}),f=document.querySelector(".h-fore").getBoundingClientRect(),b=document.querySelector(".h-duel").getBoundingClientRect(),t=document.elementFromPoint(q[0],q[1]);return[q[1]>b.bottom+16&&q[1]<f.top-16,t&&t.id,getComputedStyle(document.querySelector(".h-dos")).visibility]})()`);
      assert.deepEqual(await free(), [true, "c", "hidden"]);
      await p.clickOn('.h-fore [data-a="close"]');
      await until(p, `Game.sel&&Game.sel.aim==null&&document.querySelector(".h-fore").hidden`);
      assert.equal(await p.eval(`getComputedStyle(document.querySelector(".h-dos")).visibility`), "visible");
      await p.tap(...(await px(p, c, r)));
      await until(p, `Game.sel&&Game.sel.aim===${d}&&T.text(".h-fire")=="Attack"`);
      await drawn(p);
      const [x, y] = await p.eval(`(()=>{const b=document.querySelector(".h-fire").getBoundingClientRect();return[b.left+b.width/2,b.top+b.height/2]})()`);
      await p.tap(x, y);
      await until(p, "Game.l.length==1");
      assert.deepEqual(await p.eval("[Game.l[0].u,Game.l[0].e]"), [a, d]);
    });

    await step("Nach einem Zugbefehl steht kurz da, wie es am Ziel aussieht", async () => {
      await open(p, "map=0&co=reyes,brandt");
      const go = `(()=>{const u=Game.idle().find((u)=>Plan.moves(Game.S,1,Game.l,u).go.size>5);View.cam.to(u.c,u.r);Game.pickUnit(u);const l=[...Game.sel.go.keys()].map((i)=>[i%Game.S.W,Math.floor(i/Game.S.W)]).filter(([c,r])=>{const q=View.project(c,r);return q[0]>30&&q[0]<360&&q[1]>190&&q[1]<480});return l[0]})()`,
        [c, r] = await p.eval(go);
      await sleep(200);
      await p.tap(...(await px(p, c, r)));
      await until(p, `Game.l.length==1&&T.text(".h-look")`, 1500);
      const s = await text(p, ".h-look");
      assert.match(s, /\d hex/);
      assert.ok(s.startsWith(await p.eval(`Game.look(${c},${r}).name`)), s);
      assert.deepEqual(await p.eval("[...T.spill(),...T.clash()]"), []);
      await until(p, `!T.text(".h-look")`, 4000);
      // Wer gleich weiterspielt, wartet nicht darauf
      const [a, b] = await p.eval(go);
      await sleep(200);
      await p.tap(...(await px(p, a, b)));
      await until(p, `T.text(".h-look")`, 1500);
      await p.eval("Game.next();0");
      await until(p, `Game.sel&&!T.text(".h-look")`, 900);
    });

    await step("Ziele: Der Knopf unter „More“ öffnet sie, im Gefecht wie in der Mission", async () => {
      for (const [q, re] of [["map=0&co=reyes,brandt", /Take their headquarters.*Move infantry onto it/], ["mis=light", /Retake the lighthouse/]]) {
        await open(p, q);
        await p.eval(`(async()=>{for(let i=0;i<40&&UI.modal;i++){UI.back();await new Promise((r)=>setTimeout(r,60))}})()`);
        await until(p, `Game.phase=="plan"&&!UI.modal`, 5000);
        await p.clickOn('[data-a="panel:more"]');
        await until(p, `T.text('.h-tools [data-a="goals"]')`);
        await p.clickOn('.h-tools [data-a="goals"]');
        await until(p, `document.querySelector(".h-panel").dataset.k=="goals"`);
        await drawn(p);
        assert.match(await text(p, ".h-panel"), re);
        assert.deepEqual(await p.eval("[...T.spill(),...T.faint(),...T.lid()]"), []);
      }
    });

    await step("Blatt lässt sich aufziehen und wegziehen", async () => {
      await p.eval("Lab.unit();0");
      await until(p, `document.querySelector(".h-dos").dataset.h=="peek"`);
      await sleep(260);
      const pull = async (dy) => {
        const [x, y] = await p.eval(`(()=>{const b=document.querySelector(".h-dhead h3").getBoundingClientRect();return[b.left+20,b.top+8]})()`);
        await p.touch("touchStart", [[x, y]]);
        for (let i = 1; i <= 5; i++) await p.touch("touchMove", [[x, y + (dy * i) / 5]]);
        await p.touch("touchEnd", []);
      };
      await pull(-70);
      await until(p, `document.querySelector(".h-dos").dataset.h=="full"`);
      await sleep(220);
      await pull(90);
      await until(p, `document.querySelector(".h-dos").dataset.h=="peek"`);
      await sleep(220);
      await pull(110);
      await until(p, "!Game.sel");
    });

    await step("Tablet: Werkzeuge tragen ihren Namen, langes Drücken erklärt nur", async () => {
      await p.resize(1024, 768, 1, true);
      await open(p, "map=0&co=reyes,brandt");
      const mid = (s) => p.eval(`(()=>{const b=document.querySelector(${JSON.stringify(s)}).getBoundingClientRect();return[b.left+b.width/2,b.top+b.height/2]})()`);
      await p.tap(...(await px(p, 9, 7))); // ab jetzt gilt die Seite als mit Fingern bedient
      await p.eval("Game.cancel();0");
      await drawn(p);
      const names = await p.eval(`[...document.querySelectorAll(".h-tool")].map((e)=>[e.getAttribute("aria-label"),T.text('.h-tool[data-a="'+e.dataset.a+'"] .h-tname')])`);
      assert.ok(names.length >= 7 && names.every((n) => n[1]), "ohne Namen: " + JSON.stringify(names));
      const calm = () => p.eval(`[!!Game.danger,Game.l.length,document.querySelector(".h-panel").hidden]`);
      for (const [s, re, done] of [['[data-a="danger"]', /^Enemy reach/, "Game.danger"], ['.h-pows [data-a="power:0"]', /^Eyes in the Sky ?Reveals/, "Game.l.length==1"]]) {
        const at = await mid(s);
        await p.touch("touchStart", [at]);
        await until(p, `T.text(".h-tip")`, 2000);
        await p.touch("touchEnd", []);
        await sleep(60);
        assert.match(await text(p, ".h-tip"), re, "die Hilfe bleibt nach dem Loslassen stehen");
        assert.deepEqual(await calm(), [false, 0, true], "langes Drücken löst nichts aus");
        await p.tap(...at);
        await until(p, done);
        assert.equal(await text(p, ".h-tip"), null, "die nächste Berührung räumt sie weg");
        await p.tap(...at);
        await until(p, `!(${done})`);
      }
      // Was der Gegner kann, steht mit einem Tipp hinter dem eigenen Kommandeur
      await p.eval("UI.toggle('co');0");
      await drawn(p);
      await p.eval(`document.querySelector(".h-versus").scrollIntoView({block:"nearest"});0`);
      await p.tap(...(await mid(".h-versus")));
      await until(p, `/Brandt/.test(T.text(".h-panel"))&&!T.text(".h-versus")`);
      for (const t of await p.eval("CO.brandt.pw.map((w)=>w.d)")) assert.ok((await text(p, ".h-panel")).includes(t), t);
    });

    await step("Lesbar, im Bild, für Finger groß genug: hoch, quer, große Schrift, Tablet", async () => {
      const o = [];
      for (const [w, h, u] of [[390, 844, 1], [844, 390, 1], [390, 844, 1.3], [360, 640, 1], [844, 390, 1.15], [320, 480, 1], [320, 568, 1], [360, 640, 1.3], [375, 667, 1], [568, 320, 1], [740, 360, 1.3], [768, 1024, 1], [1024, 768, 1], [1024, 768, 1.3], [820, 1180, 1], [800, 600, 1], [760, 700, 1]]) {
        await p.resize(w, h, 1, true);
        await open(p, `map=0&rounds=3&u=${u}&co=reyes,brandt`);
        for (const js of ["0", "Lab.attack(1)", "Lab.foe()", "Lab.site()", "Game.cancel(),UI.toggle('co')", "UI.toggle('foe')", "UI.toggle('more')", "UI.toggle('orders'),Game.advise()", "UI.toggle('tide')", "UI.toggle('tide'),Game.clear(),UI.end()", "UI.back(),Lab.unit(),UI.toggle('hold')", "Lab.warn(),Lab.unit()", "Lab.attack(1)"]) {
          await p.eval(js + ";0");
          await drawn(p);
          if (/warn/.test(js)) assert.match(await p.eval(`document.querySelector(".h-alert").textContent`), /run aground/);
          const l = await p.eval("[...T.spill(),...T.faint(),...T.tiny(),...T.clash(),...T.lid()]"),
            c = await p.eval(`T.under('[data-a="end"]')`),
            f = js == "Lab.attack(1)" ? await p.eval(`T.under(".h-fire")`) : "";
          if (c) l.push("Abschluss verdeckt von " + c);
          if (f) l.push("Angriff verdeckt von " + f);
          if (l.length) o.push(`${w}×${h} ×${u} ${js}: ${[...new Set(l)].join(" | ")}`);
        }
      }
      await p.resize(390, 844, 1, true);
      assert.deepEqual(o, []);
    });

    await step("Lange und leere Texte bleiben im Bild", async () => {
      await open(p, "mis=light");
      const long = "The harbour master says the water has never once been late. ".repeat(6).trim();
      await p.eval(`Lab.say(["Quartermaster of the Third Relief Column",${JSON.stringify(long)},""],["okoro","",""]);0`);
      await until(p, `T.text(".h-name")`);
      await p.eval("UI.advance()");
      await drawn(p);
      assert.deepEqual(await p.eval("[...T.spill(),...T.faint()]"), []);
      await p.eval("UI.advance();0");
      await until(p, `/Okoro/.test(T.text(".h-name"))`);
      await drawn(p);
      assert.deepEqual(await p.eval("[...T.spill(),...T.faint()]"), []);
      await p.eval("UI.back()");
      await until(p, "Lab.told&&!UI.modal");
      await p.eval(`Lab.ask({p:1,id:"a",who:"okoro",q:${JSON.stringify(long.slice(0, 230))},opts:[${JSON.stringify(long.slice(0, 118))},"No."]})`);
      await until(p, `T.text(".h-ask h2")`);
      await drawn(p);
      assert.deepEqual(await p.eval("[...T.spill(),...T.faint(),...T.tiny()]"), []);
    });

    await step("Richtiges Spiel: Leertaste schließt ab, Runde läuft, nächste beginnt", async () => {
      await p.resize(1280, 800, 1, false);
      await p.goto(srv.url + 'tidewar/index.html?mute&gfx=low&quick=k1&opt={"co":["holt","stahl"],"seed":7}');
      await until(p, `window.frames_>8&&typeof Game!="undefined"&&Game.phase=="plan"`, 25000);
      await until(p, `T.text(".h-hint")`, 4000);
      await p.clickOn('[data-a="hint"]');
      await p.key("n");
      await until(p, "Game.sel&&Game.sel.u");
      await p.key("t");
      await until(p, "Game.l.length>0");
      await p.key(" ");
      if (await p.eval(`Game.phase=="plan"`)) {
        await until(p, `!document.querySelector(".h-sure").hidden`);
        await p.key(" ");
      }
      await until(p, `Game.phase=="play"`, 8000);
      await until(p, `T.text('[data-a="skipall"]')`);
      await p.clickOn('[data-a="skipall"]');
      await until(p, `Game.phase=="plan"&&Game.S.rd==2`, 8000);
      await until(p, `/attack/.test(T.text(".h-own"))`);
      assert.deepEqual(await p.eval("T.spill()"), []);
    });

    await step("Richtiges Spiel: Ändern sich mitten in der Partie Fenster oder Schriftgröße, rückt der Pegel mit", async () => {
      // Er steht zwischen Rollen und Kasse, und wo das ist, sagen sonst nur die beiden, wenn sich dort etwas ändert
      const at = async (what, f) => {
        await f();
        for (let i = 0; i < 3; i++) await drawn(p); // Fenster, neu vermessen, neu gezeichnet
        for (const s of [".h-tide", ".h-duel", ".h-side > *", ".h-purse"]) assert.ok(await p.eval(`!!document.querySelector(${JSON.stringify(s)})?.offsetWidth`), `${what}: ${s} fehlt`);
        // Nur er zählt: Eine Meldung, die eben noch steht, liegt im schmalen Fenster kurz über dem Kommandeur
        assert.deepEqual(await p.eval(`[...T.clash().filter((x)=>x.includes("h-tide")),...T.spill()]`), [], what);
        return p.eval(`(()=>{const b=document.querySelector(".h-tide").getBoundingClientRect();return[b.left,b.width].map(Math.round)})()`);
      };
      const a = await at("1600×900", () => p.resize(1600, 900, 1, false)),
        b = await at("schmaler", () => p.resize(1100, 700, 1, false));
      assert.notDeepEqual(b, a);
      assert.deepEqual(await at("zurück", () => p.resize(1600, 900, 1, false)), a, "wieder an derselben Stelle");
      const c = await at("große Schrift", () => p.eval(`Save.set("scale",1.3);0`));
      assert.ok(c[1] > 0 && c[0] > (await p.eval(`document.querySelector(".h-duel").getBoundingClientRect().right`)), "rechts neben den Rollen: " + c);
      assert.deepEqual(await at("normale Schrift", () => p.eval(`Save.set("scale",1);0`)), a);
      await p.resize(1280, 800, 1, false);
    });

    await step("Richtiges Spiel: Ein Klick auf die Warnung führt zur Einheit, und steckt sie noch im Schiff, zu dessen Tafel", async () => {
      // Ein Strand, den die Flut in der nächsten Runde überspült: Dort steht ein Panzer, und dorthin sollen Leute aus dem Schiff davor
      const [ship, man, tank] = await p.eval(`(()=>{
        const S=Sim.create(Maps.parse({n:"Probe",flats:false,own:{1:["1,6"],2:["12,6"]},rows:["d".repeat(14),"d".repeat(14),"b".repeat(14),...Array(3).fill(".".repeat(14)),".H..........H.",".".repeat(14)],
          units:[{k:"C",p:1,c:5,r:1,load:["T"]},{k:"K",p:1,c:9,r:2},{k:"T",p:2,c:12,r:7}]}),{seed:5,fog:0,wx:0,drops:0,tide:1,tides:{intro:[[0,1]],loop:[[1,3],[0,3]]}});
        Game.start({mode:"ai",me:1,lvl:1,S,name:"Probe"});
        return ["C","T","K"].map((k)=>Game.S.U.find((u)=>u.k==k&&u.p==1).id)})()`);
      await until(p, `(Cinema.opening&&Cinema.skip(),Game.phase=="plan"&&!Cinema.active)`, 15000);
      await until(p, `/^Tank under water next round$/.test(T.text(".h-alert"))`);
      await p.eval(`Game.unload(Rules.byId(Game.S,${ship}),${man});Game.click(6,2);Game.cancel();0`);
      await until(p, `/^2 units under water next round$/.test(T.text(".h-alert"))`);
      const l = [];
      for (let i = 0; i < 2; i++) {
        await p.clickOn(".h-alert");
        l.push(await p.eval("Game.sel&&Game.sel.u.id"));
        if (l[i] == ship) await p.clickOn(`.h-dos [data-a="stay:${man}"]`);
      }
      assert.deepEqual([[...l].sort(), await p.eval("Game.l")], [[ship, tank].sort(), []]);
      await until(p, `/^Tank under water next round$/.test(T.text(".h-alert"))`);
    });
    assert.deepEqual(flaws(p), [], "Fehler in der Konsole");
  });

  await Promise.allSettled([wide, hand]);
  await Promise.all([A.close(), B.close()]);
  srv.close();
});
