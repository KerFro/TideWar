// Prüft den Modellbaukasten: dichte Körper, Außenseiten nach außen, keine kaputten Zahlen.
import test from "node:test";
import assert from "node:assert/strict";
import { core } from "./lib/core.mjs";

const { Shape } = core(["shape"], ["Shape"]);

/** Volumen (vorzeichenbehaftet) und offene Kanten eines Netzes. */
export function check(m) {
  const f = new Float32Array(m.data),
    b = new Int8Array(m.data),
    e = new Map();
  let vol = 0,
    bad = 0,
    flip = 0;
  const P = (i) => [f[i * 5], f[i * 5 + 1], f[i * 5 + 2]],
    k = (p) => p.map((x) => Math.round(x * 5000)).join();
  for (let i = 0; i < m.n; i += 3) {
    const [a, c, d] = [P(i), P(i + 1), P(i + 2)];
    vol +=
      (a[0] * (c[1] * d[2] - c[2] * d[1]) - a[1] * (c[0] * d[2] - c[2] * d[0]) + a[2] * (c[0] * d[1] - c[1] * d[0])) / 6;
    for (const [x, y] of [
      [a, c],
      [c, d],
      [d, a],
    ]) {
      const u = k(x),
        v = k(y);
      if (u == v) continue;
      e.set(u + ">" + v, (e.get(u + ">" + v) || 0) + 1);
    }
    // Eckennormalen müssen grob zur Fläche passen
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
      w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]],
      n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (let j = 0; j < 3; j++) {
      const q = (i + j) * 20 + 12,
        s = n[0] * b[q] + n[1] * b[q + 1] + n[2] * b[q + 2];
      if (!(s > 0)) flip++;
      if (!P(i + j).every(Number.isFinite)) bad++;
    }
  }
  let open = 0;
  for (const [q, c] of e) {
    const [x, y] = q.split(">");
    if ((e.get(y + ">" + x) || 0) != c) open++;
  }
  return { vol, open, bad, flip };
}
const near = (a, b, t = 0.02) => assert.ok(Math.abs(a - b) <= Math.abs(b) * t, `${a} statt ${b}`);
const solid = (name, f, vol, t) =>
  test(name, () => {
    const s = Shape.make();
    f(s);
    const r = check(s.done());
    assert.equal(r.bad, 0, "ungültige Zahlen");
    assert.equal(r.open, 0, "offene Kanten");
    assert.equal(r.flip, 0, "Normalen nach innen");
    assert.ok(r.vol > 0, "innen und außen vertauscht: " + r.vol);
    if (vol) near(r.vol, vol, t);
  });

solid("Kasten", (s) => s.box(1, 2, 3, 2, 1, 0.5), 1);
solid("Kasten mit Fase", (s) => s.box(0, 0, 0, 1, 1, 1, { bev: 0.1 }), 0.95, 0.03);
solid("Kasten, oben schmaler und verschoben", (s) => s.box(0, 0, 0, 1, 1, 1, { top: [0.5, 0.7], lean: [0.2, 0.1], bev: 0.05 }));
solid("Kasten gedreht und gespiegelt", (s) => s.push().turn("y", 0.7).turn("x", 0.3).size(1, 1, -1).box(1, 0, 0, 1, 2, 1, { bev: 0.1 }).pop());
for (const ax of ["x", "y", "z"]) {
  solid(`Zylinder ${ax}`, (s) => s.cyl(1, 1, 1, 0.5, 2, 48, { ax }), Math.PI * 0.25 * 2);
  solid(`Zylinder ${ax} rückwärts`, (s) => s.cyl(0, 0, 0, 0.5, -1, 48, { ax }), Math.PI * 0.25);
  solid(`Zylinder ${ax} mit Fase`, (s) => s.cyl(0, 0, 0, 0.5, 1, 12, { ax, bev: 0.1 }));
  solid(`Kegel ${ax}`, (s) => s.cyl(0, 0, 0, 0.5, 1, 64, { ax, r2: 0 }), (Math.PI * 0.25) / 3);
  solid(`Trichter ${ax}`, (s) => s.cyl(0, 0, 0, 0, 1, 64, { ax, r2: 0.5 }), (Math.PI * 0.25) / 3);
}
solid("Kugel", (s) => s.ball(1, 2, 3, 0.5, 40), (Math.PI * 4 * 0.125) / 3, 0.03);
solid("Halbkugel", (s) => s.ball(0, 0, 0, 0.5, 40, { half: 1 }), (Math.PI * 2 * 0.125) / 3, 0.03);
solid("Ei", (s) => s.ball(0, 0, 0, 0.5, 12, { sx: 2, sy: 0.5 }));
solid("Felsbrocken", (s) => s.ball(0, 0, 0, 0.5, 8, { rough: 0.3 }));
solid("Rohr", (s) => s.tube([[0, 0, 0], [0, 1, 0], [1, 1.5, 0.5], [2, 1.5, 0]], 0.1, 8));
solid("Grundriss", (s) => s.ext([[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]], 0, 1), 3);
solid("Grundriss andersherum", (s) => s.ext([[0, 2], [1, 2], [1, 1], [2, 1], [2, 0], [0, 0]], 0, 1), 3);
solid("Grundriss mit Fase", (s) => s.ext([[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]], 0, 1, { bev: 0.08, top: 0.9 }));
solid("Seitenansicht", (s) => s.side([[0, 0], [2, 0], [2.2, 0.4], [1, 1], [0, 0.6]], -0.5, 0.5, { bev: 0.05 }));
solid("Querschnitte", (s) =>
  s.loft([0, 1, 2].map((x) => Array.from({ length: 10 }, (_, i) => [x, Math.sin((i / 10) * 6.283) * (1 - x * 0.3), Math.cos((i / 10) * 6.283)]))),
);
solid("Schiffsrumpf", (s) =>
  s.hull([[1, 0.02, 0.01, -0.06, 0.22], [0.6, 0.12, 0.08, -0.1, 0.18], [0, 0.17, 0.15, -0.1, 0.14], [-1, 0.14, 0.13, -0.08, 0.14]], { paint: "#833" }),
);
solid("beide Seiten", (s) => s.mir(() => s.box(0, 0, 1, 1, 1, 0.5, { bev: 0.1 })));

test("Zerlegung in Dreiecke deckt die Fläche", () => {
  for (const q of [
    [[0, 0], [4, 0], [4, 1], [1, 1], [1, 3], [4, 3], [4, 4], [0, 4]],
    [[0, 0], [1, 1], [2, 0], [3, 1], [4, 0], [4, 3], [0, 3]],
  ]) {
    const a = (l) => Math.abs(l.reduce((s, p, i) => s + p[0] * l[(i + 1) % l.length][1] - l[(i + 1) % l.length][0] * p[1], 0) / 2),
      t = Shape.ears(q);
    near(t.reduce((s, x) => s + a(x.map((i) => q[i])), 0), a(q), 1e-6);
    assert.equal(t.length, q.length - 2);
  }
});
test("Verschattung: innen dunkler als außen", () => {
  const s = Shape.make();
  s.box(0, 0, 0, 2, 0.1, 2).box(0, 0.1, 0, 0.4, 1, 0.4);
  const m = s.done(),
    f = new Float32Array(m.data),
    b = new Int8Array(m.data);
  let foot = [],
    top = [];
  for (let i = 0; i < m.n; i++) {
    const y = f[i * 5 + 1],
      a = b[i * 20 + 15] / 127;
    if (Math.abs(y - 0.1) < 1e-4 && Math.abs(f[i * 5]) < 0.21 && Math.abs(f[i * 5 + 2]) < 0.21) foot.push(a);
    if (y > 1.09) top.push(a);
  }
  const avg = (l) => l.reduce((x, y) => x + y, 0) / l.length;
  assert.ok(avg(foot) < avg(top) - 0.15, `${avg(foot)} gegen ${avg(top)}`);
});
