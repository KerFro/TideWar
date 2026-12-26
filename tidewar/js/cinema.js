// Kampfszenen und Titelkamera: Die Kamera verlässt die Karte und geht zwischen die Figuren.
// Gespielt wird auf dem echten Schlachtfeld, mit den Figuren aus view3d.js; nur Blick, Zeit und Bauchbinde kommen dazu.
//
//   Cinema.wants(e, V, o)   lohnt dieses Gefecht eine Szene? (Einstellung scenes: all key off)
//   Cinema.battle(e, V, o)  Szene spielen; erfüllt sich, wenn die Karte wieder zu sehen ist
//   Cinema.skip()           Rest im Schnelldurchlauf · active · rate (Zeitlupe, liest die Bildschleife)
//   Cinema.clear()          Szene sofort beenden, weil die Karte neu aufgebaut oder gewechselt wird
//   Cinema.title(an, low, [x, z])  langsame Kamerafahrt über das Schlachtfeld hinter dem Titelbild; low: Schlussgespräch
//                           einer Mission, unten im Bild wird gesprochen. [x, z]: Schauplatz, sonst folgt sie der Karte
//   Cinema.frame(dt, rt)
const Cinema = (() => {
  const { sin, cos, max, min, hypot, atan2 } = Math,
    lerp = (a, b, t) => a + (b - a) * t,
    wait = (ms) => Tween.wait(ms),
    { calm } = Tween,
    big = (f) => UN[f.u.k].big || f.u.k == "k";
  let active = false,
    run = 0, // zählt Szenen: Eine abgebrochene räumt der nächsten nichts weg
    rate = 1,
    hurry = false,
    box = null,
    shot = null, // laufende Einstellung { eye, at, fov, open }; open wie bei Stage.film: 0 Kartentisch, 1 See und Himmel
    drift = [0, 0, 0], // langsame Fahrt innerhalb der Einstellung, je Sekunde
    used = { rd: -1, n: 0, id: -1 }, // Szenen in dieser Runde
    tl = null; // Titelfahrt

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
      gelten bei gleicher Sicht mehr; reicht keiner, steigt die Kamera höher. */
  function vantage(list, F, at, fov) {
    let best = null;
    for (const lift of [0, 0.7, 1.5]) {
      list.forEach((q, i) => {
        if (best && best.w > 0.97 - i * 0.02 - lift * 0.1) return;
        const e = [q[0], max(q[1] + lift, ground(q[0], q[2]) + 0.4), q[2]],
          s = F.map((f) => share(e, f)),
          w = min(...s) * 0.6 + (s.reduce((a, b) => a + b, 0) / s.length) * 0.4 - (1 - room(e, at, fov)) * 0.3 - i * 0.02 - lift * 0.1;
        if (!best || w > best.w) best = { e, w };
      });
      if (best.w > 0.8) break;
    }
    return best.e;
  }
  /** Über die Schulter von f auf g. */
  function shoulder(f, g) {
    const w = atan2(g.z - f.z, g.x - f.x),
      k = size(f),
      d = hypot(g.x - f.x, g.z - f.z),
      up = 0.52 + 0.3 * k + (UN[f.u.k].fly ? 0.25 : 0),
      at = [lerp(f.x, g.x, 0.62), lerp(mid(f), mid(g), 0.6) + 0.16 * k, lerp(f.z, g.z, 0.62)],
      fov = d > 3 ? 0.55 : 0.66,
      eye = vantage(
        [0.95, -0.95, 1.7, -1.7, 2.4, -2.4].map((s) => {
          const b = (1.95 - Math.abs(s) * 0.25) * k;
          return [f.x - cos(w) * b - sin(w) * s * k, f.y + up, f.z - sin(w) * b + cos(w) * s * k];
        }),
        [f, g],
        at,
        fov,
      );
    return { eye, at, fov };
  }
  /** Seitlich auf das Ziel g; der Schütze f steht außerhalb oder im Hintergrund. */
  function impact(g, f) {
    const w = atan2(f.z - g.z, f.x - g.x),
      k = size(g),
      at = [g.x + cos(w) * 0.12, mid(g) + 0.1 + 0.12 * k, g.z + sin(w) * 0.12],
      // Winkel zur Schusslinie; 180° = genau hinter dem Ziel
      eye = vantage(
        [107, -107, 75, -75, 140, -140, 45, -45].map((a) => {
          const v = w + (a * Math.PI) / 180;
          return [g.x + cos(v) * 3 * k, g.y + 0.42 + 0.3 * k, g.z + sin(v) * 3 * k];
        }),
        [g],
        at,
        0.56,
      );
    return { eye, at, fov: 0.56 };
  }
  /** Sicht rund um das Gefecht von a und d: Gelände, Bauten und Bäume, dazu die übrigen Figuren als Ellipsoide. */
  function look(a, d) {
    const x = (a.x + d.x) / 2,
      z = (a.z + d.z) / 2,
      r = hypot(a.x - d.x, a.z - d.z) / 2 + 5,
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
    Stage.film(shot);
  }
  /** Gleitet von der jetzigen Einstellung in eine andere. */
  function dolly(s, ms, ease = "io") {
    const a = shot,
      to = s.open ?? 1;
    drift = [0, 0, 0];
    if (calm()) {
      cut(s);
      return wait(Math.min(ms, 240));
    }
    return Tween.run(
      ms,
      (k) => {
        const mix = (p, q) => p.map((v, i) => lerp(v, q[i], k));
        shot = { eye: mix(a.eye, s.eye), at: mix(a.at, s.at), fov: lerp(a.fov, s.fov, k), open: lerp(a.open, to, k) };
        shot.eye[1] = max(shot.eye[1], ground(shot.eye[0], shot.eye[2]) + 0.3);
        Stage.film(shot);
      },
      { ease },
    );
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
  function open(a, d, e) {
    if (!box) {
      box = document.createElement("div");
      box.id = "cine";
      document.body.append(box);
      box.addEventListener("pointerdown", (ev) => (ev.stopPropagation(), skip()));
    }
    box.innerHTML = `<div class="k-bar"></div><div class="k-bar k-low">${card(a, e.A, "a")}<span class="k-say">${e.amb ? "Ambush" : e.fl ? "Flanked" : ""}</span>${card(d, e.D, "d")}</div>`;
    pips("a", e.A.hp, e.A.mhp || 10);
    pips("d", e.D.hp, e.D.mhp || 10);
    box.className = "on";
    if (typeof UI != "undefined" && UI.stage) UI.stage(true);
    document.body.classList.add("cine");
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
      shot = { eye: [...home.eye], at: [...home.at], fov: 0.5, open: 0 };
      open(a, d, e);
      const s1 = shoulder(a, d),
        far = hypot(a.x - d.x, a.z - d.z) > 3.2;
      await Promise.all([dolly(s1, 720), Army.aim(a, d.x, d.z), wait(300).then(() => e.q && Army.aim(d, a.x, a.z))]);
      const w = atan2(d.z - a.z, d.x - a.x);
      drift = [cos(w) * 0.14, 0, sin(w) * 0.14];
      await wait(220);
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
        slow(0.3, 480);
        const f = Render.fall(d);
        if (!far) dolly(s2, 420, "out");
        await Promise.all([last, wait(560), f]);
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
        slow(0.3, 480);
        await Promise.all([Render.fall(a), wait(620)]);
      } else await wait(e.q && !kill ? 420 : 200);
      a.aimTo = d.aimTo = 0;
      close();
      const back = Stage.map();
      await dolly({ eye: [...back.eye], at: [...back.at], fov: 0.5, open: 0 }, 620);
    } finally {
      if (my == run) finish();
    }
  }
  /** Zurück zur Karte. */
  function finish() {
    run++;
    Stage.film(null);
    shot = see = null;
    drift = [0, 0, 0];
    rate = 1;
    active = hurry = false;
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
  /** low: Unten im Bild wird gesprochen, das Geschehen rückt nach oben (Schlussgespräch einer Mission). */
  function title(on, low, spot) {
    if (on && !tl && View && View.kind == "3d") tl = { w: 0.5, x: null, z: null, t: 0, low, spot };
    if (!on && tl) {
      tl = null;
      if (!active) Stage.film(null);
    }
  }
  function frame(dt, rt) {
    if (active && shot && !calm() && (drift[0] || drift[1] || drift[2])) {
      for (let i = 0; i < 3; i++) {
        shot.eye[i] += drift[i] * dt;
        shot.at[i] += drift[i] * dt * 0.5;
      }
      Stage.film(shot);
    }
    if (tl && !active) {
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
      Stage.film({ eye: [x, y + tl.up, z], at, fov: 0.62, open: 1 });
    }
  }
  return {
    wants,
    drama,
    shots,
    battle,
    skip,
    clear,
    title,
    frame,
    get active() {
      return active;
    },
    get rate() {
      return rate;
    },
  };
})();
