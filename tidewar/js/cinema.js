// Kampfszenen und Titelkamera: Die Kamera verlässt die Karte und geht zwischen die Figuren.
// Gespielt wird auf dem echten Schlachtfeld, mit den Figuren aus view3d.js; nur Blick, Zeit und Bauchbinde kommen dazu.
//
//   Cinema.wants(e, V, o)   lohnt dieses Gefecht eine Szene? (Einstellung scenes: all key off)
//   Cinema.battle(e, V, o)  Szene spielen; erfüllt sich, wenn die Karte wieder zu sehen ist
//   Cinema.skip()           Rest im Schnelldurchlauf · active · rate (Zeitlupe, liest die Bildschleife)
//   Cinema.clear()          Szene sofort beenden, weil die Karte neu aufgebaut oder gewechselt wird
//   Cinema.intro(p, t)      Auftakt einer neuen Partie für Seite p, t = [Name, Zeile darunter]; false: hier gibt es nichts zu zeigen
//   Cinema.finale(p, t)     Schlussbild für Sieger p; liefert, womit man es beendet · opening: läuft Auftakt oder Schlussbild?
//   Cinema.title(an, low, [x, z])  Regie hinter dem Titelbild: wechselnde Einstellungen von der Vorführung. low: ruhiger Flug
//                           beim Schlussgespräch einer Mission, unten im Bild wird gesprochen. [x, z]: Schauplatz, sonst folgt
//                           er der Karte
//   Cinema.cover(l, V)      ein Takt der Vorführung beginnt · strike(e) in diesem Gefecht fällt gleich der erste Schuss
//   Cinema.frame(dt, rt)    vor dem Zeichnen · after() danach
const Cinema = (() => {
  const { sin, cos, max, min, hypot, atan2, PI } = Math,
    lerp = (a, b, t) => a + (b - a) * t,
    wait = (ms) => Tween.wait(ms),
    { calm } = Tween,
    big = (f) => UN[f.u.k].big || f.u.k == "k";
  let active = false,
    opening = false, // Auftakt oder Schlussbild
    run = 0, // zählt Szenen: Eine abgebrochene räumt der nächsten nichts weg
    rate = 1,
    hurry = false,
    box = null,
    shot = null, // laufende Einstellung, Angaben wie bei Stage.film; open: 0 Kartentisch, 1 See und Himmel
    drift = [0, 0, 0], // langsame Fahrt innerhalb der Einstellung, je Sekunde
    spin = 0, // Bogen um den Blickpunkt, der noch vor der Kamera liegt (rad): In der Zeitlupe kreist sie um das Geschehen
    used = { rd: -1, n: 0, id: -1 }, // Szenen in dieser Runde
    tl = null; // Regie hinter dem Titelbild, siehe title()

  // ---------- Auswahl ----------
  /** Dramatischer Wert eines Gefechts; ab 1 lohnt eine Szene. */
  function drama(e, V) {
    const a = Rules.byId(V, e.a),
      d = Rules.byId(V, e.d);
    if (!a || !d) return 0;
    const c = (u) => UN[u.k].c,
      kill = e.hd <= 0,
      dies = e.ha <= 0;
    let s = 0;
    if (kill) s += c(d) / 520 + 0.12 * Rules.stars(d) + (d.hero ? 1 : 0) + (d.nm ? 0.35 : 0);
    if (dies) s += c(a) / 620 + (a.hero ? 1 : 0) + (a.nm ? 0.35 : 0);
    if (a.k == "k" || d.k == "k") s += 0.75;
    if (UN[a.k].big || UN[d.k].big) s += 0.4;
    if (e.amb) s += 0.35;
    if (e.n >= 7) s += 0.3;
    // Schwache erledigen Starke
    if (kill && c(a) * 1.8 < c(d)) s += 0.35;
    return s;
  }
  function wants(e, V, o = {}) {
    const m = Save.get("scenes");
    if (m == "off" || View.kind != "3d" || Game.rush || o.hA || o.hD || Game.mode == "demo") return false;
    if (m == "all") return true;
    if (used.id != Game.id || used.rd != V.rd) used = { id: Game.id, rd: V.rd, n: 0 };
    // Je Runde höchstens zwei, die zweite muss mehr bieten
    if (used.n >= 2 || drama(e, V) < 1 + used.n * 0.5) return false;
    used.n++;
    return true;
  }

  // ---------- Einstellungen ----------
  const ground = (x, z) => max(Terrain.h(x, z), Terrain.level);
  let see = null; // Sichtprüfung für den Ort der laufenden Szene
  const size = (f) => max(1, (f.q.m.len || 1) * (big(f) ? 0.62 : 0.9)),
    mid = (f) => f.y + (f.q.m.h || 0.5) * 0.45;
  /** Punkte auf der Figur: Mitte, Bug, Heck, oben, unten. */
  const spots = (f) => {
    const l = (f.q.m.len || 1) * 0.32,
      h = f.q.m.h || 0.5;
    return [
      [0, 0.5],
      [l, 0.45],
      [-l, 0.45],
      [0, 0.85],
      [0, 0.2],
    ].map(([d, k]) => [f.x + cos(f.yaw) * d, f.y + h * k, f.z + sin(f.yaw) * d]);
  };
  /** Anteil der Figur f, den man vom Punkt p aus sieht (0..1). */
  const share = (p, f) => {
    const l = spots(f);
    return l.filter((q) => see(p, q)).length / l.length;
  };
  /** Freier Raum vor der Linse: Anteil der vier Bildecken, in denen in Armlänge nichts steht. */
  function room(p, at, fov) {
    const d = [0, 1, 2].map((i) => at[i] - p[i]),
      n = hypot(...d) || 1,
      f = d.map((v) => v / n),
      w = hypot(f[0], f[2]) || 1,
      r = [-f[2] / w, 0, f[0] / w],
      u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]],
      y = Math.tan(fov / 2) * 0.75,
      x = y * 1.6,
      L = min(1.5, n * 0.6);
    let k = 0;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      k += see(p, [0, 1, 2].map((i) => p[i] + (f[i] + r[i] * a * x + u[i] * b * y) * L)) ? 0.25 : 0;
    return k;
  }
  /** Bester Standort aus der Liste: möglichst viel von den Figuren F zu sehen, nichts dicht vor der Linse. Vorn stehende
      gelten bei gleicher Sicht mehr; reicht keiner, steigt die Kamera höher. Nie näher als low über dem Boden.
      Ergebnis { eye, see }: Ort und wie gut er ist, 0..1. */
  function vantage(list, F, at, fov, low = 0.4) {
    const { sun = [0, 1, 0] } = Render.env,
      flat = hypot(sun[0], sun[2]) || 1;
    // Schönes Licht: Die Sonne steht seitlich hinter dem Motiv und zeichnet seine Kanten. Von vorn macht sie alles flach
    const rim = (e) => {
      const x = at[0] - e[0],
        z = at[2] - e[2];
      return 0.06 * (1 - Math.abs((x * sun[0] + z * sun[2]) / flat / (hypot(x, z) || 1) - 0.2));
    };
    let best = null;
    for (const lift of [0, 0.7, 1.5]) {
      list.forEach((q, i) => {
        if (best && best.w > 1.03 - i * 0.02 - lift * 0.1) return;
        const e = [q[0], max(q[1] + lift, ground(q[0], q[2]) + low), q[2]],
          s = F.map((f) => share(e, f)),
          w = min(...s) * 0.6 + (s.reduce((a, b) => a + b, 0) / s.length) * 0.4 - (1 - room(e, at, fov)) * 0.3 - i * 0.02 - lift * 0.1 + rim(e);
        if (!best || w > best.w) best = { e, w };
      });
      if (best.w > 0.8) break;
    }
    return { eye: best.e, see: best.w };
  }
  /** Schärfe auf einer Figur. */
  const on = (f) => [f.x, mid(f), f.z];
  /** Über die Schulter von f auf g. */
  function shoulder(f, g) {
    const w = atan2(g.z - f.z, g.x - f.x),
      k = size(f),
      d = hypot(g.x - f.x, g.z - f.z),
      up = 0.52 + 0.3 * k + (UN[f.u.k].fly ? 0.25 : 0),
      at = [lerp(f.x, g.x, 0.62), lerp(mid(f), mid(g), 0.6) + 0.16 * k, lerp(f.z, g.z, 0.62)],
      fov = d > 3 ? 0.55 : 0.66,
      v = vantage(
        [0.95, -0.95, 1.7, -1.7, 2.4, -2.4].map((s) => {
          const b = (1.95 - Math.abs(s) * 0.25) * k;
          return [f.x - cos(w) * b - sin(w) * s * k, f.y + up, f.z - sin(w) * b + cos(w) * s * k];
        }),
        [f, g],
        at,
        fov,
      );
    return { ...v, at, fov, focus: on(f) };
  }
  /** Flach am Boden schräg vor dem Schützen f: Das Rohr zeigt an der Kamera vorbei, das Mündungsfeuer kommt auf sie zu. */
  function hero(f, g) {
    const w = atan2(g.z - f.z, g.x - f.x),
      k = size(f),
      at = [f.x + cos(w) * 0.2 * k, mid(f) + 0.14 * k, f.z + sin(w) * 0.2 * k],
      v = vantage(
        [34, -34, 50, -50, 68, -68].map((a) => {
          const b = w + (a * PI) / 180;
          return [f.x + cos(b) * 2.3 * k, f.y + 0.1 + 0.1 * k, f.z + sin(b) * 2.3 * k];
        }),
        [f],
        at,
        0.6,
        0.24,
      );
    return { ...v, at, fov: 0.6, focus: on(f), roll: ((v.eye[0] - f.x) * sin(w) - (v.eye[2] - f.z) * cos(w) > 0 ? 1 : -1) * 0.035 };
  }
  /** Seitlich auf das Ziel g; der Schütze f steht außerhalb oder im Hintergrund. */
  function impact(g, f) {
    const w = atan2(f.z - g.z, f.x - g.x),
      k = size(g),
      at = [g.x + cos(w) * 0.12, mid(g) + 0.1 + 0.12 * k, g.z + sin(w) * 0.12],
      // Winkel zur Schusslinie; 180° = genau hinter dem Ziel
      v = vantage(
        [107, -107, 75, -75, 140, -140, 45, -45].map((a) => {
          const b = w + (a * PI) / 180;
          return [g.x + cos(b) * 3 * k, g.y + 0.42 + 0.3 * k, g.z + sin(b) * 3 * k];
        }),
        [g],
        at,
        0.56,
      );
    return { ...v, at, fov: 0.56, focus: on(g) };
  }
  /** Sicht rund um das Gefecht von a und d: Gelände, Bauten und Bäume, dazu die übrigen Figuren als Ellipsoide. */
  function look(a, d, pad = 5) {
    const x = (a.x + d.x) / 2,
      z = (a.z + d.z) / 2,
      r = hypot(a.x - d.x, a.z - d.z) / 2 + pad,
      free = Terrain.sight(x, z, r),
      L = [];
    for (const f of Render.units.values()) {
      if (f == a || f == d || f.u.in != null || f.alpha < 0.1 || hypot(f.x - x, f.z - z) > r + 1) continue;
      const { len = 1, h = 0.5, men, squad } = f.q.m,
        foot = men || squad;
      L.push({ x: f.x, y: f.y + h * 0.5, z: f.z, c: cos(f.yaw), s: sin(f.yaw), l: foot ? 0.5 : len * 0.52, h: h * 0.6, w: foot ? 0.42 : max(0.26, len * 0.22) });
    }
    see = (p, q) =>
      free(p, q) &&
      !L.some((o) => {
        // Im Maß der Figur ist sie eine Kugel um den Ursprung mit Halbmesser 1
        const at = (e) => {
            const dx = e[0] - o.x,
              dz = e[2] - o.z;
            return [(dx * o.c + dz * o.s) / o.l, (e[1] - o.y) / o.h, (dz * o.c - dx * o.s) / o.w];
          },
          u = at(p),
          v = at(q).map((k, i) => k - u[i]),
          t = max(0, min(1, -(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (v[0] ** 2 + v[1] ** 2 + v[2] ** 2 || 1)));
        return (u[0] + v[0] * t) ** 2 + (u[1] + v[1] * t) ** 2 + (u[2] + v[2] * t) ** 2 < 1;
      });
  }
  /** Für Tests: beide Einstellungen für einen Schuss von a auf d und wie viel man darin von beiden sieht. */
  function shots(a, d) {
    look(a, d);
    const s = shoulder(a, d),
      i = impact(d, a),
      r = { shoulder: s, impact: i, a: share(s.eye, a), d: share(s.eye, d), hit: share(i.eye, d) };
    see = null;
    return r;
  }
  function cut(s, d = [0, 0, 0]) {
    shot = { open: 1, ...s };
    drift = d;
    spin = 0;
    Stage.film(shot, true);
  }
  /** Zieht die Schärfe in der laufenden Einstellung auf die Figur f. */
  const rack = (f) => shot && (shot.focus = on(f));
  /** Gleitet von der jetzigen Einstellung in eine andere. */
  function dolly(s, ms, ease = "io") {
    const a = shot,
      to = s.open ?? 1;
    drift = [0, 0, 0];
    spin = 0;
    if (calm()) {
      cut(s);
      return wait(Math.min(ms, 240));
    }
    return Tween.run(
      ms,
      (k) => {
        const mix = (p, q) => p.map((v, i) => lerp(v, q[i], k));
        shot = { ...s, eye: mix(a.eye, s.eye), at: mix(a.at, s.at), fov: lerp(a.fov, s.fov, k), open: lerp(a.open, to, k), roll: lerp(a.roll || 0, s.roll || 0, k), map: lerp(a.map || 0, s.map || 0, k) };
        shot.eye[1] = max(shot.eye[1], ground(shot.eye[0], shot.eye[2]) + 0.3);
        Stage.film(shot);
      },
      { ease },
    );
  }
  /** Punkt q, um v rad um den Blickpunkt at gedreht und um up gehoben. */
  function round(q, at, v, up) {
    const x = q[0] - at[0],
      z = q[2] - at[2],
      e = [at[0] + x * cos(v) - z * sin(v), q[1] + up, at[2] + x * sin(v) + z * cos(v)];
    e[1] = max(e[1], ground(e[0], e[2]) + 0.3);
    return e;
  }
  /** Kreist um den Blickpunkt, in die Richtung, in der f länger frei zu sehen bleibt, und hält vor dem ersten Hindernis. */
  function orbit(f) {
    if (!shot || calm()) return;
    const { eye: q, at, fov } = shot,
      far = (s) => {
        let v = 0;
        for (; v < 0.62; v += 0.09) {
          const e = round(q, at, s * (v + 0.13), v * 0.4);
          if (share(e, f) < 0.6 || room(e, at, fov) < 1) break;
        }
        return v;
      },
      a = far(1),
      b = far(-1);
    drift = [0, 0, 0];
    spin = a >= b ? a : -b;
  }
  /** Zeitlupe für ms (echte Zeit) mit Faktor k. */
  function slow(k, ms) {
    if (hurry || calm()) return;
    rate = k;
    setTimeout(() => (rate = hurry ? 9 : 1), ms); // wer währenddessen überspringt, bleibt beim Vorspulen
  }

  // ---------- Bauchbinde ----------
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  function card(f, S, side) {
    const m = S.mhp || 10,
      n = Math.ceil(m / (m > 12 ? 2 : 1));
    return `<div class="k-side k-${side} k-p${f.p}"><p><b>${esc(S.nm ? "“" + S.nm + "”" : UN[f.u.k].n)}</b>${S.nm ? ` <small>${esc(UN[f.u.k].n)}</small>` : ""}</p>
      <div class="k-hp" style="--n:${n}">${"<i></i>".repeat(n)}</div></div>`;
  }
  function pips(side, hp, m) {
    const l = box ? box.querySelectorAll(`.k-${side} .k-hp i`) : [];
    l.forEach((n, i) => n.classList.toggle("off", i >= Math.ceil((hp / m) * l.length - 1e-6)));
  }
  /** Legt die Leinwand über das Spiel; html steht im unteren Balken, more daneben im Bild. */
  function screen(html, more = "") {
    if (!box) {
      box = document.createElement("div");
      box.id = "cine";
      document.body.append(box);
      box.addEventListener("pointerdown", (ev) => (ev.stopPropagation(), skip()));
    }
    box.innerHTML = `<div class="k-bar"></div><div class="k-bar k-low">${html}</div>${more}`;
    box.className = "on";
    if (typeof UI != "undefined" && UI.stage) UI.stage(true);
    document.body.classList.add("cine");
  }
  function open(a, d, e) {
    screen(`${card(a, e.A, "a")}<span class="k-say">${e.amb ? "Ambush" : e.fl ? "Flanked" : ""}</span>${card(d, e.D, "d")}`);
    pips("a", e.A.hp, e.A.mhp || 10);
    pips("d", e.D.hp, e.D.mhp || 10);
  }
  function close() {
    if (box) box.className = "";
    if (typeof UI != "undefined" && UI.stage) UI.stage(false);
    document.body.classList.remove("cine");
  }

  // ---------- Gefecht ----------
  async function battle(e, V, o = {}) {
    const U = Render.units,
      a = U.get(e.a),
      d = U.get(e.d),
      my = ++run;
    if (!a || !d) return;
    try {
      active = true;
      hurry = false;
      rate = 1;
      look(a, d);
      const home = Stage.cam;
      // Vom Kartenblick aus in die Szene gleiten
      shot = { eye: [...home.eye], at: [...home.at], fov: 0.5, open: 0, map: 1 };
      open(a, d, e);
      const far = hypot(a.x - d.x, a.z - d.z) > 3.2,
        // Damit nicht jedes Gefecht gleich aussieht: über die Schulter, flach von vorn oder mit den Augen des Ziels
        kind = (e.a * 7 + e.d * 3 + V.rd) % 3;
      let s1 = kind == 1 && far ? hero(a, d) : kind == 2 && far ? { ...shoulder(d, a), focus: on(a), back: -1 } : shoulder(a, d);
      if (s1.see < 0.7) s1 = shoulder(a, d);
      const go = 0.14 * (s1.back || 1); // immer nach vorn, auf das Geschehen zu
      await Promise.all([dolly(s1, 720), Army.aim(a, d.x, d.z), wait(300).then(() => e.q && Army.aim(d, a.x, a.z))]);
      const w = atan2(d.z - a.z, d.x - a.x);
      drift = [cos(w) * go, 0, sin(w) * go];
      await wait(160);
      if (!far) rack(d);
      await wait(60);
      // Der Schuss: bei kurzer Entfernung bleibt die Kamera, sonst schneidet sie aufs Ziel. Geht das Ziel unter,
      // schießt es vorher noch zurück; sonst folgt der Gegenschlag als eigene Einstellung.
      const kill = e.hd <= 0,
        s2 = impact(d, a),
        fire = (f, g, n, hp, S, side) => Render.volley(f, g, { n, hp, S, ds: e.ds, hit: () => pips(side, max(0, hp), S.mhp || 10) }),
        v = fire(a, d, e.n, e.hd, e.D, "d"),
        last = kill && e.q ? wait(80).then(() => fire(d, a, e.q, e.ha, e.A, "a")) : null;
      await wait(far ? 260 : 60);
      if (far) cut(s2, [-sin(w) * 0.1, 0.02, cos(w) * 0.1]);
      await v;
      if (kill) {
        slow(0.28, 620);
        const f = Render.fall(d);
        if (!far) cut(s2); // Schnitt im Blitz der Explosion
        orbit(d);
        await Promise.all([last, wait(620), f]);
      } else await wait(far ? 420 : 160);
      if (e.q && !kill) {
        const s3 = far ? shoulder(d, a) : impact(a, d);
        if (far) cut(s3, [-cos(w) * 0.12, 0, -sin(w) * 0.12]);
        else dolly(s3, 380);
        await wait(far ? 260 : 300);
        const c = fire(d, a, e.q, e.ha, e.A, "a");
        if (far) {
          await wait(240);
          cut(impact(a, d), [sin(w) * 0.1, 0.02, -cos(w) * 0.1]);
        }
        await c;
      }
      if (e.ha <= 0) {
        if (kill) cut(impact(a, d));
        slow(0.28, 560);
        orbit(a);
        await Promise.all([Render.fall(a), wait(620)]);
      } else await wait(e.q && !kill ? 420 : 200);
      a.aimTo = d.aimTo = 0;
      close();
      const back = Stage.map();
      await dolly({ eye: [...back.eye], at: [...back.at], fov: 0.5, open: 0, map: 1 }, 620);
    } finally {
      if (my == run) finish();
    }
  }

  // ---------- Auftakt und Schlussbild ----------
  // Eine neue Partie beginnt wie ein Film: Die Blende geht auf, ein Bild auf Augenhöhe vor dem eigenen Hauptquartier, dann
  // hebt ein Kran die Kamera über das Schlachtfeld, und das offene Meer zieht sich auf das Blatt auf dem Kartentisch zurück.
  // Am Ende geht es denselben Weg noch einmal hinunter, zu denen, die gewonnen haben.
  const HOLD = 1900, // so lange steht das erste Bild (ms)
    RISE = 2500; // so lange fährt der Kran
  /** Motiv für Seite p, was am meisten hermacht: zu Beginn ihr Hauptquartier oder ihre stärkste Einheit, am Ende (last) wer auf
      dem gegnerischen Hauptquartier steht. spot: Platz im Bild. Die Kamera bleibt auf der Seite, auf der auch die der Karte
      steht: Der Kran soll steigen und nicht erst um die Karte laufen. */
  function star(p, spot, last) {
    const L = [],
      { eye, at } = Stage.map(),
      home = (c, r) => Game.V.G.some((t) => t.t == "H" && t.c == c && t.r == r);
    for (const f of Render.units.values())
      if (f.p == p && f.u.in == null && f.alpha > 0.5 && !f.fell)
        L.push({ f, one: f, w: 0.2 + min(1, (UN[f.u.k].c || 900) / 1400) * 0.4 + (f.u.hero || f.u.nm ? 0.4 : 0) + (last && home(f.u.c, f.u.r) ? 2 : 0) });
    L.sort((a, b) => b.w - a.w).splice(last ? 4 : 2);
    if (!last || !L.length)
      for (const t of Game.V.G)
        if (t.t == "H" && t.o == p) {
          const [x, z] = Hex.pos(t.c, t.r);
          L.push({ p: [x, ground(x, z) + 0.45, z], one: t, w: 1 });
        }
    return L.map((m) => scout(m, spot, atan2(eye[2] - at[2], eye[0] - at[0]))).filter(Boolean).sort((a, b) => b.v - a.v)[0];
  }
  /** Kran zwischen der Einstellung s und der Kartenkamera: f(t, r, cut) stellt das Bild t Sekunden nach dem Beginn, r = 0 unten,
      1 über der Karte, und when(r) sagt vorher, wann er dort ist. Hängt unterwegs etwas im Weg, nimmt er den Bogen höher. */
  function crane(s, spot, when) {
    const to = Stage.map(),
      [x, y, z] = [0, 1, 2].map((i) => to.eye[i] - to.at[i]),
      B = { w: atan2(z, x), h: atan2(y, hypot(x, z)), d: hypot(x, y, z), c: [...to.at] },
      turn = atan2(sin(B.w - s.w), cos(B.w - s.w)),
      soft = (k) => k * k * k * (k * (k * 6 - 15) + 10),
      part = (k, a, b) => soft(max(0, min(1, (k - a) / (b - a)))),
      way = (t, r, up) => {
        // Erst aufrichten, dann zurückweichen: So bleibt das Motiv im Bild, während die Karte aufgeht
        const a = part(r, 0, 0.82),
          b = part(r, 0.08, 1),
          c = s.f ? on(s.f) : s.p,
          o = [0, 1, 2].map((i) => lerp(c[i], B.c[i], b)),
          w = s.w + lerp(s.turn * 1.6 * t, turn, b),
          h = lerp(s.h + s.rise * t, B.h, a),
          d0 = s.d * (1 - s.push * 1.5 * t),
          d = d0 * (B.d / d0) ** b,
          eye = [o[0] + cos(w) * cos(h) * d, o[1] + sin(h) * d + up * 4 * a * (1 - a), o[2] + sin(w) * cos(h) * d];
        eye[1] = max(eye[1], lerp(ground(eye[0], eye[2]) + 0.26, 0, b));
        return { a, b, o, eye, fov: lerp(s.fov, 0.5, b) };
      };
    /** Wie viel dem Bogen up in die Quere kommt: Kronen und Mauern auf dem Weg, Zweige dicht vor der Linse. */
    const snag = (up) => {
      let n = up * 0.1;
      for (let i = 0, p; i <= 24; i++) {
        const { eye, o, fov } = way(when(i / 24), i / 24, up);
        if (eye[1] > 5) break;
        n += (p && !see(p, eye) ? 3 : 0) + 1 - room(eye, o, fov);
        p = eye;
      }
      return n;
    };
    look(s.f || { x: s.p[0], z: s.p[2] }, s.f || { x: s.p[0], z: s.p[2] }, 10);
    let up = 0,
      least = snag(0);
    for (const u of [0.7, 1.5, 2.5, 4]) {
      if (least < 0.2 + u * 0.1) break;
      const n = snag(u);
      if (n < least) [up, least] = [u, n];
    }
    see = null;
    return (t, r, cut) => {
      const { a, b, o, eye, fov } = way(t, r, up);
      Stage.film({ eye, at: place(eye, o, fov, spot.map((v) => v * (1 - a))), fov, open: 1 - part(r, 0.3, 0.86), map: b, focus: o, dof: s.dof * (1 - a), hand: 0.5 * (1 - a) }, cut);
    };
  }
  /** Platz des Motivs: Links unten steht die Schrift. */
  const stand = () => (innerWidth <= innerHeight * 1.2 ? [0, -0.06] : [0.2, -0.1]);
  /** Beginnt einen Auftritt mit Schrift t = [groß, Zeile darunter]. */
  function enter([name, line]) {
    active = opening = true;
    hurry = false;
    rate = 1;
    screen("", `<div class="k-place"><b>${esc(name)}</b><p>${esc(line)}</p></div>`);
  }
  /** Die Kartenkamera steht schon dort, wo der Kran ankommen soll. Erfüllt sich, wenn die Karte zu sehen ist. */
  function intro(p, t) {
    const spot = stand(),
      s = star(p, spot),
      my = ++run;
    if (!s) return false;
    return (async () => {
      try {
        const to = crane(s, spot, (r) => (HOLD + r * RISE) / 1000);
        enter(t);
        box.classList.add("shut"); // geschlossene Blende; sie geht auf, sobald das erste Bild steht
        to(0, 0, true);
        void box.offsetWidth;
        await wait(60);
        if (my != run) return;
        box.classList.remove("shut");
        box.classList.add("iris", "told");
        await Tween.run(HOLD + RISE, (_, k) => {
          if (my != run) return;
          const ms = k * (HOLD + RISE),
            r = max(0, (ms - HOLD) / RISE);
          to(ms / 1000, r);
          if (r > 0.02) box.classList.remove("told");
          if (r > 0.84 && box.className) close();
        });
      } finally {
        if (my == run) finish();
      }
    })();
  }
  /** Schlussbild für Sieger p. Bleibt stehen; liefert die Funktion, die es beendet, sobald die Auswertung davor liegt. */
  async function finale(p, t) {
    const spot = stand(),
      s = star(p, spot, true),
      my = ++run,
      end = () => void (my == run && finish());
    if (!s) return null;
    try {
      const to = crane(s, spot, (r) => ((1 - r) * RISE) / 1000);
      enter(t);
      await Tween.run(RISE + HOLD * 1.5, (_, k) => {
        if (my != run) return;
        const ms = k * (RISE + HOLD * 1.5),
          r = max(0, 1 - ms / RISE);
        to(ms / 1000, r, !ms);
        if (r < 0.25) box.classList.add("told");
      });
      return end;
    } catch (x) {
      end();
      throw x;
    }
  }
  /** Zurück zur Karte. */
  function finish() {
    run++;
    Stage.film(null);
    shot = see = null;
    drift = [0, 0, 0];
    spin = 0;
    rate = 1;
    active = opening = hurry = false;
    close();
  }
  function clear() {
    if (active) finish();
  }
  function skip() {
    if (!active) return;
    hurry = true;
    rate = 9;
  }

  // ---------- Titel ----------
  // Hinter dem Titelbild läuft ein Film aus dem Spiel selbst: Die KI spielt gegen sich, und die Kamera wechselt zwischen
  // Porträts einzelner Figuren und Blicken auf Häfen, Städte und Leuchttürme. Wird geschossen, ist sie dabei. Das Motiv steht,
  // wo Schriftzug und Menü Platz lassen. Beim Schlussgespräch einer Mission umkreist sie stattdessen ruhig den Schauplatz.
  /** low: Unten im Bild wird gesprochen, das Geschehen rückt nach oben (Schlussgespräch einer Mission). */
  function title(on, low, spot) {
    if (on && !tl && View && View.kind == "3d") tl = { low, spot, w: 0.5, x: null, z: null, t: 0, shot: null, next: null, pool: null, was: [], cut: false, melt: false };
    if (!on && tl) {
      tl = null;
      rate = 1;
      if (!active) Stage.film(null);
    }
  }
  /** Wo das Motiv im Bild stehen soll, damit Schriftzug und Menü es frei lassen: -1..1 von der Mitte zum Rand, rechts und oben positiv. */
  const spare = () => (innerWidth <= innerHeight * 1.2 ? [0, 0.24] : innerHeight <= 480 ? [-0.3, -0.12] : [0.36, -0.08]);
  /** Blickpunkt, bei dem p im Bild an der Stelle [x, y] steht. */
  function place(eye, p, fov, [x, y]) {
    const d = p.map((v, i) => v - eye[i]),
      n = hypot(...d) || 1,
      t = Math.tan((fov * (innerWidth < innerHeight ? 1.35 : 1)) / 2), // hochkant weitet Stage den Blick
      w = atan2(d[2], d[0]) - Math.atan((x * t * innerWidth) / innerHeight),
      h = Math.asin(d[1] / n) - Math.atan(y * t);
    return [eye[0] + cos(w) * cos(h) * n, eye[1] + sin(h) * n, eye[2] + sin(w) * cos(h) * n];
  }
  /** Ort der Kamera k Sekunden nach dem Schnitt: Bogen, Kran und Fahrt um den Punkt c. */
  function arc(s, c, k) {
    const w = s.w + s.turn * k,
      h = s.h + s.rise * k,
      d = s.d * (1 - s.push * k);
    return [c[0] + cos(w) * cos(h) * d, c[1] + sin(h) * d, c[2] + sin(w) * cos(h) * d];
  }
  /** Die sechs lohnendsten Motive auf der Karte: große Namen zuerst, nichts zweimal kurz hintereinander. */
  function cast() {
    const L = [],
      was = tl.was;
    for (const f of Render.units.values()) {
      if (f.u.in != null || f.alpha < 0.95 || f.fell) continue;
      L.push({ f, one: f, id: f.u.k, w: 0.55 + 0.45 * min(1, (UN[f.u.k].c || 900) / 1100) + (big(f) ? 0.15 : 0) });
    }
    for (const t of Game.V.G) {
      const w = t.look ? 1.1 : { H: 1, P: 0.95, c: 0.75, A: 0.7, R: 0.7, F: 0.65 }[t.t],
        [x, z] = Hex.pos(t.c, t.r);
      if (w) L.push({ p: [x, ground(x, z) + 0.45, z], one: t, id: t.look || "feld" + t.t, w });
    }
    for (const m of L) {
      m.w += Math.random() * 0.45;
      if (was.some((o) => o.one == m.one)) m.w -= 2;
      if (was.slice(-3).some((o) => o.id == m.id)) m.w -= 0.7;
      if (was.length && !was[was.length - 1].f == !m.f) m.w -= 0.2; // Figur und Bau im Wechsel
    }
    return L.sort((a, b) => b.w - a.w).slice(0, 6);
  }
  /** Schönster Blick auf das Motiv m: ganz zu sehen, Licht von der Seite, die Figur halb von vorn, dahinter viel Landschaft.
      spot: wo es im Bild stehen soll · from: Richtung, in deren Nähe die Kamera stehen soll (rad). */
  function scout(m, spot = spare(), from) {
    const f = m.f,
      c = f ? on(f) : m.p,
      fov = f ? 0.44 : 0.5,
      d = f ? max(0.9, f.q.m.len || 1) * 3.9 : 8.4,
      { sun = [0, 1, 0] } = Render.env,
      flat = hypot(sun[0], sun[2]) || 1,
      cx = (Stage.box.x0 + Stage.box.x1) / 2 - c[0],
      cz = (Stage.box.z0 + Stage.box.z1) / 2 - c[2],
      far = hypot(cx, cz) || 1,
      side = Math.random() < 0.5 ? 1 : -1,
      o = f || { x: c[0], z: c[2] },
      L = [];
    // Erst alles, was billig zu rechnen ist, dann die Sicht in der Reihenfolge der Aussichten
    for (let i = 0; i < 16; i++)
      for (const h of !f ? [0.13, 0.24] : UN[f.u.k].fly ? [0.04, 0.14] : [0.1, 0.19]) {
        const w = (i / 8) * PI,
          near = from == null ? 0 : cos(w - from),
          x = -cos(w),
          z = -sin(w), // Blickrichtung
          v =
            0.45 * (1 - Math.abs((x * sun[0] + z * sun[2]) / flat - 0.25)) +
            (f ? 0.3 * (1 - Math.abs(cos(w - f.yaw) - 0.72)) : 0) +
            0.35 * ((x * cx + z * cz) / far) * min(1, far / 6) +
            0.5 * near,
          s = { m, f, p: m.p, w, h, d, fov, v, t: 0, len: 11, dof: f ? 0.3 : 0.16 };
        if (from != null && near < 0.15) continue;
        L.push(f ? { ...s, turn: side * 0.02, rise: 0.002, push: 0.012 } : { ...s, turn: side * 0.014, rise: 0.004, push: 0.008 });
      }
    look(o, o, d + 1);
    /** Wie viel vom Motiv man vom Punkt e aus sieht. Ein Bau verdeckt sich selbst; geprüft wird bis vor seine Tür. */
    const free = (e) => {
        if (f) return share(e, f);
        const x = e[0] - c[0],
          z = e[2] - c[2],
          n = hypot(x, z) || 1;
        return [-0.1, 0.35, 0.8].filter((y) => see(e, [c[0] + (x / n) * 0.95, c[1] + y, c[2] + (z / n) * 0.95])).length / 3;
      },
      dry = (e) => e[1] > ground(e[0], e[2]) + 0.28,
      /** Hat die Kamera auf ihrem ganzen Weg Luft um sich, oder streift sie einen Busch? */
      apart = (s) =>
        [0, 0.17, 0.33, 0.5, 0.75, 1].every((k) => {
          const [x, y, z] = arc(s, c, s.len * k);
          return see([x - 0.3, y, z], [x + 0.3, y, z]) && see([x, y, z - 0.3], [x, y, z + 0.3]) && see([x, y, z], [x, y + 0.4, z]);
        });
    let best = null;
    for (const s of L.sort((a, b) => b.v - a.v)) {
      if (best && best.v > s.v + 2.1) break;
      const eye = arc(s, c, 0),
        end = arc(s, c, s.len);
      if (!dry(eye) || !dry(end)) continue;
      const v = s.v + min(free(eye), free(end)) * 1.6 + room(eye, place(eye, c, fov, spot), fov) * 0.5 - (apart(s) ? 0 : 1);
      if (!best || v > best.v) best = { ...s, v };
    }
    see = null;
    if (best) best.v += m.w * 1.2;
    return best;
  }
  /** Sucht weiter nach der nächsten Einstellung, ein Motiv je Aufruf; liefert, ob alle durch sind. */
  function search() {
    tl.pool ||= cast();
    const m = tl.pool.shift(),
      s = m && (!m.f || Render.units.get(m.f.u.id) == m.f) && scout(m);
    if (s && (!tl.next || s.v > tl.next.v)) tl.next = s;
    return !tl.pool.length;
  }
  /** Schnitt zur nächsten Einstellung. */
  function turn() {
    if (!tl.next || (tl.next.f && !there(tl.next.f))) while (!search());
    const s = (tl.shot = tl.next);
    tl.next = tl.pool = null;
    tl.melt = false;
    tl.cut = true;
    if (s) tl.was = [...tl.was.slice(-7), s.m];
  }
  /** Steht die Figur noch auf der Karte? */
  const there = (f) => Render.units.get(f.u.id) == f && f.u.in == null && !f.fell && f.alpha > 0.5;
  function reel(rt) {
    const s0 = tl.shot;
    if (!s0 || tl.melt || (s0.f && !there(s0.f))) turn();
    else if (s0.t > s0.len - 1 && search() && s0.t > s0.len) calm() ? turn() : (tl.melt = true); // geschnitten wird in after()
    const s = tl.shot;
    if (!s) return false;
    s.t += rt;
    const k = calm() ? 0 : s.t,
      at = spare();
    if (s.eye) {
      // Gefecht: Standort und Blick kommen von den Kampfszenen, nur der Ausschnitt rückt neben das Menü, weiter als sonst,
      // denn vorn steht noch der Schütze
      const eye = s.eye.map((v, i) => v + s.drift[i] * k);
      Stage.film({ eye, at: place(eye, s.at, s.fov, [at[0] * 1.35, at[1]]), fov: s.fov, open: 1, focus: s.focus, hand: 0.6 }, tl.cut);
    } else {
      // Fährt das Motiv, fährt die Kamera mit; wer weniger Bewegung wünscht, sieht ein Standbild
      const q = s.f ? on(s.f) : s.p,
        g = s.c ? 1 - Math.exp(-rt * 2.2) : 1;
      // Bei „Weniger Bewegung“ folgt sie nur, wenn es wirklich fährt, nicht dem Schaukeln eines Schiffs
      s.c = q.map((v, i) => (s.c && calm() && Math.abs(v - s.c[i]) < 0.1 ? s.c[i] : lerp(s.c ? s.c[i] : v, v, g)));
      const eye = arc(s, s.c, k),
        up = max(0, ground(eye[0], eye[2]) + 0.26 - eye[1]);
      s.up = s.up == null ? up : lerp(s.up, up, 1 - Math.exp(-rt * (up > s.up ? 5 : 0.8)));
      eye[1] += s.up;
      Stage.film({ eye, at: place(eye, s.c, s.fov, at), fov: s.fov, open: 1, focus: q, dof: s.dof, hand: 0.4 }, tl.cut);
    }
    tl.cut = false;
    return true;
  }
  /** Ein Takt der Vorführung beginnt, l sind seine Ereignisse: Das spannendste Gefecht bekommt eine eigene Einstellung. */
  function cover(l, V) {
    if (!tl || tl.low || active || calm() || !tl.shot) return;
    const s = tl.shot;
    if (s.e && l.some((e) => e.e == "die" && (e.id == s.e.a || e.id == s.e.d))) {
      s.len = s.t + 2.4;
      return slow(0.34, 900);
    }
    if (s.t < (s.e ? 3.4 : 2.4)) return;
    const [e] = l.filter((x) => x.e == "fight").sort((x, y) => drama(y, V) - drama(x, V)),
      a = e && Render.units.get(e.a),
      d = e && Render.units.get(e.d);
    if (!a || !d || !there(a) || !there(d)) return;
    look(a, d);
    const far = hypot(a.x - d.x, a.z - d.z) > 3.2,
      L = far && (e.a + e.d) % 2 ? [hero(a, d), shoulder(a, d)] : [shoulder(a, d), hero(a, d)],
      q = L[0].see > 0.75 ? L[0] : L.sort((x, y) => y.see - x.see)[0],
      hit = far && impact(d, a),
      w = atan2(d.z - a.z, d.x - a.x);
    see = null;
    if (q.see < 0.6) return;
    tl.shot = { ...q, e, hit: hit && hit.see > 0.6 && hit, drift: [cos(w) * 0.1, 0, sin(w) * 0.1], t: 0, len: 6 };
    tl.cut = true;
    tl.melt = false;
  }
  /** Im Gefecht e fällt gleich der erste Schuss: Auf weite Entfernung schneidet die Kamera zum Ziel. */
  function strike(e) {
    const s = tl && tl.shot;
    if (!s || !s.e || s.e != e) return;
    s.len = s.t + 2.6;
    if (s.hit)
      wait(240).then(() => {
        if (!tl || tl.shot != s) return;
        tl.shot = { ...s.hit, e, drift: [0.05, 0.02, 0.05], t: 0, len: 2.8 };
        tl.cut = true;
        tl.melt = false;
      });
  }
  let still = null; // Leinwand mit dem vorigen Bild, das über dem neuen vergeht
  /** Weicher Wechsel: Das letzte Bild vergeht in ms über dem, was danach gezeichnet wird. Nur gleich nach dem Zeichnen aufrufen;
      auslesen lässt sich das Bild nur, bevor der Browser es anzeigt. */
  function melt(ms) {
    const c = document.querySelector("#c");
    if (!still) {
      still = document.createElement("canvas");
      still.id = "melt";
      still.className = "map";
      still.setAttribute("aria-hidden", "true");
      c.after(still);
    }
    still.width = c.width;
    still.height = c.height;
    still.getContext("2d").drawImage(c, 0, 0);
    still.style.transitionDuration = "";
    still.classList.add("on");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        still.style.transitionDuration = ms + "ms";
        still.classList.remove("on");
      }),
    );
  }
  /** Nach dem Zeichnen: Überblendung zur nächsten Einstellung des Titelbilds beginnen. */
  function after() {
    if (!tl || !tl.melt || GL.blind) return; // blind: Es wurde nichts gezeichnet, die Leinwand ist leer
    melt(1000);
    turn();
  }
  function frame(dt, rt) {
    if (active && shot && !calm() && (drift[0] || drift[1] || drift[2])) {
      for (let i = 0; i < 3; i++) {
        shot.eye[i] += drift[i] * dt;
        shot.at[i] += drift[i] * dt * 0.5;
      }
      Stage.film(shot);
    }
    if (active && shot && spin) {
      // Gleichmäßig, am Ende sanft auslaufend
      const v = Math.sign(spin) * min(Math.abs(spin), min(0.42, Math.abs(spin) * 3 + 0.02) * rt * (hurry ? 9 : 1));
      shot.eye = round(shot.eye, shot.at, v, Math.abs(v) * 0.4);
      spin -= v;
      Stage.film(shot);
    }
    if (tl && !active && (tl.low || tl.spot || !reel(rt))) {
      // Folgt dem Geschehen träge und umkreist es; tief genug, dass das Modell zur Landschaft wird
      const g = tl.spot ? { x: tl.spot[0], z: tl.spot[1] } : Stage.now,
        k = calm() ? 0 : 1 - Math.exp(-rt * 0.35);
      tl.x = tl.x == null ? g.x : lerp(tl.x, g.x, k);
      tl.z = tl.z == null ? g.z : lerp(tl.z, g.z, k);
      const go = calm() ? 0 : rt;
      tl.t += go;
      tl.w += go * (tl.low ? 0.03 : 0.022);
      const d = (tl.spot ? 8.6 : 10.5) + sin(tl.t * 0.07) * 2.2,
        p = 0.23 + sin(tl.t * 0.05 + 1) * 0.06, // so flach, dass der Horizont im Bild steht
        wide = innerWidth > innerHeight * 1.2,
        // Schriftzug und Menü stehen links bzw. unten: Blickpunkt entsprechend versetzen
        off = wide && !tl.low ? -0.17 * d : 0,
        at = [tl.x + cos(tl.w) * off, (tl.spot ? 1.02 : 0.6) - (wide && !tl.low ? 0 : 0.13 * d), tl.z - sin(tl.w) * off];
      const x = at[0] + sin(tl.w) * cos(p) * d,
        z = at[2] + cos(tl.w) * cos(p) * d,
        y = at[1] + sin(p) * d,
        up = max(0, ground(x, z) + 1.1 - y); // über Bergen steigt sie weich höher
      tl.up = tl.up == null ? up : lerp(tl.up, up, 1 - Math.exp(-rt * (up > tl.up ? 1.6 : 0.4)));
      Stage.film({ eye: [x, y + tl.up, z], at, fov: 0.62, open: 1, dof: 0.2 });
    }
  }
  return {
    wants,
    drama,
    shots,
    battle,
    intro,
    finale,
    skip,
    clear,
    title,
    cover,
    strike,
    frame,
    after,
    melt,
    /** Für Tests: laufende Einstellung hinter dem Titelbild. */
    get reel() {
      return tl && tl.shot;
    },
    get active() {
      return active;
    },
    get opening() {
      return opening;
    },
    get rate() {
      return rate;
    },
  };
})();
