// Zufallsspieler und Regelwächter für die Dauertests.
import assert from "node:assert/strict";

/** Zufällige, aber erlaubte Befehle: chaos(kern)(S, p, zufall). */
export function chaos({ CO, UN, Plan, Rules, Sim }) {
  return function chaos(S, p, z) {
    let O = [];
    const co = CO[S.co[p]];
    if (co && z() < 0.3) {
      const i = Math.floor(z() * 3),
        t = S.G[Math.floor(z() * S.G.length)];
      if (Sim.powerOk(S, p, i, t.c, t.r)) O = Plan.add(S, p, O, { t: "p", i, c: t.c, r: t.r });
    }
    for (const u of S.U.filter((u) => u.p == p)) {
      if (z() < 0.2) continue;
      if (Plan.role(S, p) == "A") {
        const l = Plan.targets(S, p, O, u);
        if (l.length) O = Plan.add(S, p, O, { t: "a", u: u.id, e: l[Math.floor(z() * l.length)].id });
      } else {
        const M = Plan.moves(S, p, O, u),
          on = [...M.on.values()],
          go = [...M.go.values()];
        if (on.length && z() < 0.6) O = Plan.add(S, p, O, { t: "m", u: u.id, path: on[0].path, on: on[0].v });
        else if (go.length) O = Plan.add(S, p, O, { t: "m", u: u.id, path: go[Math.floor(z() * go.length)] });
        if (UN[u.k].carry)
          for (const r of Plan.riders(S, O, u)) {
            const l = Plan.unloads(S, p, O, u, r.id);
            if (l.length && z() < 0.7) {
              const [c, rr] = l[Math.floor(z() * l.length)];
              O = Plan.add(S, p, O, { t: "u", u: u.id, id: r.id, c, r: rr });
            }
          }
      }
    }
    for (const t of Plan.sites(S, p, O)) {
      const l = Rules.yard(S, t, p).filter((k) => Rules.price(S, p, k) <= Plan.funds(S, p, O));
      if (l.length && z() < 0.7) O = Plan.add(S, p, O, { t: "b", k: l[Math.floor(z() * l.length)], c: t.c, r: t.r });
    }
    return O;
  };
}
/** Dinge, die immer gelten müssen: sane(kern)(S, "wo"). */
export function sane({ UN, Hex, Rules }) {
  return function sane(S, when) {
    const seen = new Set();
    for (const u of S.U) {
      const at = `${when} ${u.k}#${u.id}`;
      assert.ok(u.hp > 0 && u.hp <= Rules.mhp(u) && Number.isInteger(u.hp), at + " hp " + u.hp);
      if (u.in != null) {
        const v = S.U.find((x) => x.id === u.in);
        assert.ok(v && UN[v.k].carry && v.p == u.p, at + " ohne Transporter");
        assert.ok(Rules.cargo(S, v).length <= UN[v.k].carry.n, at + " überladen");
        continue;
      }
      for (const i of Rules.cells(S, u)) {
        assert.ok(i >= 0 && i < S.G.length, at + " außerhalb");
        assert.ok(!seen.has(i), at + ` doppelt auf ${i % S.W},${(i / S.W) | 0}`);
        seen.add(i);
        const t = S.G[i];
        if (UN[u.k].sea) assert.ok("~dPb".includes(t.t), at + " Schiff auf " + t.t);
        else if (UN[u.k].land && UN[u.k].mc != "none")
          assert.ok(!"dO".includes(t.t) && (t.t != "~" || t.fl || UN[u.k].bridge || "sr".includes(u.k)), at + " auf " + t.t);
      }
      if (UN[u.k].big && u.c2 != null) assert.ok(Hex.adj(u.c, u.r, u.c2, u.r2), at + " zerrissen");
      assert.ok(u.f >= 0 && u.f < 6, at + " Richtung " + u.f);
    }
    for (const p of [1, 2]) {
      assert.ok(S.fund[p] >= 0, when + " Schulden");
      assert.ok(S.cp[p] >= 0 && S.cp[p] <= 12, when + " cp");
    }
    assert.ok(S.box.length <= 2);
  };
}
