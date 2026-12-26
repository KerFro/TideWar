// Werkstoffbilder und Oberfläche der Modelle im echten Browser: Farbmittel, Höhenbereich, nahtlose Kacheln, gleich starkes Relief,
// Backen ohne Lücken, und die Seitenfarbe bleibt auf gealtertem Lack erhalten. Ausführen: node --test tests/mats.test.mjs
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromePath, launch, serve } from "./lib/chrome.mjs";

const skip = chromePath() ? false : "kein Chrome oder Edge gefunden (CHROME_PATH setzen)";
// Für die Seitenfarbe: Der Shader gibt statt des Lichts gealterte und saubere Farbe aus, je Helligkeit und Buntheit
const PROBE = `<script>{
  const hell = (c) => "dot(" + c + ", vec3(.3, .59, .11))",
    bunt = (c) => "length(" + c + " - dot(" + c + ", vec3(.3333)))",
    aus = [hell("c"), hell("rein"), bunt("c"), bunt("rein")];
  Skin.FS = Skin.FS.replace("float top = smoothstep(", "vec3 rein = c; float top = smoothstep(")
    .replace("vec3 l = lits(", "if (sunC.w > 2.) { o = own ? vec4(" + aus + ") : vec4(0.); return; } vec3 l = lits(");
  window.probe_ = ["vec3 rein = c;", "sunC.w > 2."].every((x) => Skin.FS.includes(x));
}</script>`;
const page = `<!doctype html><meta charset="utf8"><canvas id="c"></canvas>${"data hex glsl sky skin gl mats post shape models"
  .split(" ")
  .map((f) => `<script src="tidewar/js/${f}.js"></script>${f == "skin" ? PROBE : ""}`)
  .join("")}`;
let srv;
before(async () => (srv = skip ? null : await serve(undefined, { own: (p) => (p == "/mats.html" ? page : null) })));
after(() => srv?.close());

/** Eigener Browser je Test mit fertig übersetztem Grafikkern der Güte q. */
const scene = (name, q, f) =>
  test(name, { skip, timeout: 90000 }, async () => {
    const { page: p, close } = await launch({ w: 400, h: 300 });
    try {
      await p.goto(srv.url + "mats.html");
      assert.ok(await p.eval(`GL.init(document.getElementById("c"), "${q}")`), "kein WebGL2");
      await p.eval(`(async () => {
        await GL.warm();
        const gl = GL.gl;
        window.env_ = { ...GL.day(2.5), map: [1, 1, 2, 2], grid: 0 };
        window.frame_ = (o) => GL.frame({ cam: GL.look([0, 1, 3], [0, 0, 0], 0.6, 1, 0.05), env: env_, dt: 0.02, ...o });
        /** Schicht i aus Stapel b (0 Farbe und Höhe, 1 Neigung, Rauheit, Fugen) in Stufe l, dazu ihre Kantenlänge. */
        window.read_ = (b, i, l = 0) => {
          gl.activeTexture(gl.TEXTURE0 + 19 + b);
          const t = gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY),
            n = GL.level == "low" ? 1 : GL.q.mats >> l,
            f = gl.createFramebuffer(),
            a = new Uint8Array(n * n * 4);
          gl.bindFramebuffer(gl.FRAMEBUFFER, f);
          gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, l, i);
          gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, a);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.deleteFramebuffer(f);
          return { n, a };
        };
        /** Mittlere Farbe einer Schicht, 0 bis 1. */
        window.mean_ = (i, l) => {
          const { n, a } = read_(0, i, l);
          let s = 0;
          for (let k = 0; k < a.length; k++) if (k % 4 < 3) s += a[k];
          return s / 765 / n / n;
        };
      })()`);
      await f(p);
      assert.deepEqual(p.errors, [], "Fehler in der Konsole");
      assert.equal(await p.eval("GL.gl.getError()"), 0, "WebGL-Fehler");
    } finally {
      await close();
    }
  });

describe("Werkstoffe", { concurrency: 2 }, () => {
  scene("Farbe im Mittel .5, Höhe nutzt den ganzen Bereich, Kacheln ohne Naht", "mid", async (p) => {
    const r = await p.eval(`(() => {
      frame_();
      return GLSL.MATS.map((k, m) => {
        const { n, a } = read_(0, m), rgb = [0, 0, 0], h = [], at = (x, y, c) => a[(y * n + x) * 4 + c];
        a.forEach((v, i) => (i % 4 < 3 ? (rgb[i % 4] += v / 255 / n / n) : h.push(v)));
        h.sort((x, y) => x - y);
        // Sprung über den Rand der Kachel gegen den größten zwischen zwei Reihen im Inneren
        const row = (x0, x1, up) => {
          let s = 0;
          for (let i = 0; i < n * 4; i++) {
            const j = i >> 2, c = i & 3;
            s += Math.abs(up ? at(j, x0, c) - at(j, x1, c) : at(x0, j, c) - at(x1, j, c));
          }
          return s;
        };
        const seam = [0, 1].map((up) => {
          let m = 0;
          for (let i = 1; i < n; i++) m = Math.max(m, row(i - 1, i, up));
          return row(n - 1, 0, up) / m;
        });
        return { k, rgb, lo: h[(h.length * 0.02) | 0] / 255, hi: h[(h.length * 0.98) | 0] / 255, seam };
      });
    })()`);
    assert.equal(r.length, 26);
    for (const { k, rgb, lo, hi, seam } of r) {
      for (const v of rgb) assert.ok(Math.abs(v - 0.5) < 0.02, `${k}: Farbmittel ${rgb.map((x) => x.toFixed(3))}`);
      assert.ok(lo < 0.1 && hi > 0.88, `${k}: Höhe nur ${lo.toFixed(2)} bis ${hi.toFixed(2)}`);
      // Wellblech stößt am Rand Tafel an Tafel wie auch in der Mitte, dort endet nur mehr Rost
      for (const v of seam) assert.ok(v < (k == "corrugated" ? 1.5 : 1.2), `${k}: Naht am Rand der Kachel, ${v.toFixed(1)}-mal so stark wie innen`);
    }
    assert.equal(r.find((x) => x.k == "lava").lo, 0, "Risse der Lava reichen nicht bis zur Glut");
  });

  scene("Relief ist in kleinen und großen Bildern gleich stark", "mid", async (p) => {
    const r = await p.eval(`(() => {
      const o = {};
      for (const n of [256, 512]) {
        GL.q.mats = n;
        frame_();
        Mats.ready();
        for (const k of ["rock", "cliff", "gravel", "cobble", "lava", "bark", "brick", "roof", "stone", "corrugated", "tread"]) {
          const { a } = read_(1, GLSL.MATS.indexOf(k));
          let s = 0;
          for (let i = 0; i < a.length; i += 4) s += (a[i] / 127.5 - 1) ** 2 + (a[i + 1] / 127.5 - 1) ** 2;
          (o[k] ||= []).push(Math.sqrt((s / a.length) * 4));
        }
      }
      return o;
    })()`);
    for (const [k, [a, b]] of Object.entries(r)) {
      assert.ok(a > 0.2, `${k}: kein Relief`);
      assert.ok(a / b > 0.75 && a / b < 1.3, `${k}: Neigung ${a.toFixed(2)} in 256, ${b.toFixed(2)} in 512`);
    }
  });

  scene("Beim Start fertig, beim Wechsel der Güte ohne Lücke, Standbilder nie halb", "mid", async (p) => {
    const r = await p.eval(`(async () => {
      const o = {}, small = () => GLSL.MATS.map((_, i) => mean_(i, Math.log2(GL.q.mats / 64)));
      frame_();
      o.start = Mats.done;
      GL.q.mats = 512;
      frame_();
      o.open = Mats.done;
      o.small = small();
      let n = 0;
      for (; Mats.done < 1 && n < 400; n++) frame_();
      o.n = n;
      o.big = GLSL.MATS.map((_, i) => mean_(i, 0));
      GL.q.mats = 256;
      frame_();
      const c = GL.snap(64, 64, { cam: GL.look([0, 1, 3], [0, 0, 0], 0.6, 1, 0.05), env: env_, solid: () => (o.snap ??= Mats.done) });
      o.size = c.width;
      // Kontextverlust: Danach entsteht alles neu
      const x = GL.gl.getExtension("WEBGL_lose_context");
      x.loseContext();
      await new Promise((r) => setTimeout(r, 200));
      x.restoreContext();
      for (let i = 0; i < 100 && GL.lost; i++) await new Promise((r) => setTimeout(r, 50));
      frame_();
      o.back = [Mats.done, ...GLSL.MATS.map((_, i) => mean_(i, 0))];
      return o;
    })()`);
    assert.equal(r.start, 1, "nach dem ersten Bild sind die Werkstoffe nicht fertig");
    assert.ok(r.open < 1, "beim Wechsel der Güte stockt das Bild");
    for (const v of [...r.small, ...r.big, ...r.back.slice(1)]) assert.ok(Math.abs(v - 0.5) < 0.03, `leere Schicht: Mittel ${v}`);
    assert.ok(r.n > 8 && r.n < 90, `${r.n} Bilder bis zur vollen Schärfe`);
    assert.equal(r.snap, 1, "Standbild mit halbfertigen Werkstoffen");
    assert.equal(r.size, 64);
    assert.equal(r.back[0], 1, "nach dem Kontextverlust fehlt etwas");
  });

  scene("Güte low: nichts zu backen, jede Schicht ist glatt", "low", async (p) => {
    const r = await p.eval(`(() => { frame_(); return [Mats.done, ...read_(0, 25).a, ...read_(1, 25).a]; })()`);
    assert.deepEqual(r, [1, 128, 128, 128, 128, 128, 128, 204, 255]);
  });

  scene("Seitenfarbe bleibt auf gealtertem Lack: Helligkeit und Buntheit mindestens 85 %", "mid", async (p) => {
    const r = await p.eval(`(async () => {
      if (!probe_) return "Der Shader der Modelle hat sich geändert, die Probe passt nicht mehr";
      const gl = GL.gl, { M4 } = GL, { sin, cos } = Math, N = 256, o = {};
      gl.getExtension("EXT_color_buffer_float");
      const tex = (form, n, data) => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE15);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, form, n, n);
        if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RED, gl.FLOAT, new Float32Array(data));
        for (const x of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, x, gl.NEAREST);
        return t;
      };
      // Eigenes Ziel mit Kommazahlen; der Boden unter dem Modell ist ein einziger Höhenwert
      const f = gl.createFramebuffer(), z = gl.createRenderbuffer(), t = tex(gl.RGBA32F, N);
      const sea = tex(gl.R32F, 1, [-0.6]), land = tex(gl.R32F, 1, [0.001]);
      frame_();
      gl.bindRenderbuffer(gl.RENDERBUFFER, z);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, N, N);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z);
      /** Zeichnet die Stapel b aus der Richtung yaw, pit im Abstand D und liest die vier Werte der Probe. */
      const shoot = (b, yaw, pit, D) => {
        const px = new Float32Array(N * N * 4),
          eye = [sin(yaw) * cos(pit) * D, 0.15 + sin(pit) * D, cos(yaw) * cos(pit) * D];
        GL.size(N, N);
        const solid = () => {
          if (GL.pass != "solid") return;
          const was = [gl.DRAW_FRAMEBUFFER_BINDING, gl.DEPTH_FUNC, gl.VIEWPORT].map((x) => gl.getParameter(x));
          gl.bindFramebuffer(gl.FRAMEBUFFER, f);
          gl.viewport(0, 0, N, N);
          gl.depthMask(true);
          gl.depthFunc(gl.LEQUAL);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          b.forEach((x) => x.draw());
          gl.readPixels(0, 0, N, N, gl.RGBA, gl.FLOAT, px);
          gl.bindFramebuffer(gl.FRAMEBUFFER, was[0]);
          gl.depthFunc(was[1]);
          gl.viewport(...was[2]);
        };
        frame_({ cam: GL.look(eye, [0, 0.15, 0], 0.62, 1, 0.05), env: { ...env_, night: 3 }, top: 2, solid });
        return px;
      };
      // Einheiten, dazu ein Klotz aus Dachziegeln (22) und einer aus Tuch (23)
      const block = (m) => Shape.make(1).col([0.5, 0.5, 0.5], m).box(0, 0, 0, 0.9, 0.3, 0.7).done();
      for (const [name, team] of Object.entries({ blau: [0.055, 0.25, 0.62], rot: [0.62, 0.075, 0.045] }))
        for (const k of ["K", "R", "T", "D", "Q", "I", 22, 23]) {
          const m = typeof k == "string" ? Models.unit(k) : { len: 0.9, parts: [{ mesh: block(k) }] },
            b = m.parts.map((q) => GL.batch(GL.mesh(q.mesh), { two: q.two })),
            W = [], s = [0, 0, 0, 0];
          m.parts.forEach((q, j) => {
            const many = q.at && q.at[0].length, l = M4.move(...(q.at && !many ? q.at : [0, 0, 0]));
            W[j] = q.par == null || q.par < 0 ? l : M4.mul(W[q.par], l);
            if (q.on != null && !q.on) return;
            for (const c of many ? q.at : [[0, 0, 0]])
              for (const [x, z] of m.squad || [[0, 0]])
                b[j].put(M4.mul(M4.move(x, 0, z), M4.mul(W[j], many ? M4.move(...c) : M4.move(0, 0, 0))), team, { ph: 0.3, alpha: 1 });
          });
          GL.bind(6, k == "D" || k == "Q" ? sea : land);
          for (const [yaw, pit] of [[0.7, 0.4], [2.4, 0.4], [0.3, 0.95]])
            shoot(b, yaw, pit, Math.max(m.len || 1, 0.5) * 1.9).forEach((v, i) => (s[i % 4] += v));
          o[k + " " + name] = [s[0] / s[1], s[2] / s[3]];
        }
      return o;
    })()`);
    assert.equal(typeof r, "object", r);
    assert.equal(Object.keys(r).length, 16);
    const pct = (v) => (v * 100).toFixed(0) + " %";
    for (const [k, [hell, bunt]] of Object.entries(r))
      assert.ok(hell > 0.85 && bunt > 0.85, `${k}: Helligkeit ${pct(hell)}, Buntheit ${pct(bunt)}`);
    if (process.env.WERTE) for (const [k, v] of Object.entries(r)) console.log(k, ...v.map(pct));
  });
});
