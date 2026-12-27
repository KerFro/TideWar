// WebGL2-Grundlage für die 3D-Darstellung, ohne fremde Bibliothek.
//
// Welt: x nach Osten, y nach oben, z nach Süden. Ein Hexfeld hat den Radius 1 (Hex.pos liefert x und z).
// Mittleres Wasser liegt bei y = 0.
//
// Ein Bild entsteht in GL.frame({ cam, env, cast, solid, water, blend }):
//   1. Umgebungsbild (tEnv) aus dem Himmel von sky.js, sobald sich das Licht geändert hat
//   2. cast()   zeichnet alles, was Schatten wirft, aus Sicht der Sonne; je Schattenstufe einmal
//   3. solid()  ab Güte high erst nur in die Tiefe (GL.pass == "depth"), daraus Verdeckung und Kontaktschatten,
//               dann in Farbe (GL.pass == "solid"): Jeder Bildpunkt wird nur einmal beleuchtet
//   4. water()  Wasser (Mischen an, Tiefe wird geschrieben). Ab Güte high liegen Bild und Tiefe der festen Dinge als
//               tScene und tDepth bereit
//   5. blend()  Partikel (vormultipliziertes Alpha, Tiefe wird nur geprüft)
//   6. Nachbearbeitung in post.js
//
// Alle Programme (GL.prog) kennen denselben Kopf aus glsl.js: Uniform-Block Env, die festen Texturen und die Funktionen
// lit(), env(), haze(), fow(), hexes(), nz(), mat() …
const GL = (() => {
  let gl = null,
    cv = null,
    ubo = null,
    W = 0,
    H = 0,
    pass = "",
    hdr = true, // Zwischenbilder heller als Weiß
    lean = true, // … auch gepackt in 32 Bit; manche iPhones können nur RGBA16F
    dyn = 1, // Anteil der Bildgröße, den die Automatik gerade erlaubt
    now = 0;
  const keep = [], // Aufbaufunktionen; laufen nach einem Kontextverlust erneut
    progs = [],
    /**
     * Gütestufen. scale: Anteil der Bildgröße · msaa: Kantenglättung · shadow, casc: Schattenkarte, Stufen · pre: erst die
     * Tiefe, daraus Verdeckung · scene: Bild und Tiefe für Wasser und Partikel · env, mats: Kantenlänge von Umgebung und
     * Werkstoffen · parts: Partikel · detail: Beiwerk 0..1 · fine: Rundungen der Modelle · grass: Halme 0..1 · lamps:
     * Punktlichter · vol: Lichtstrahlen · dof: Tiefenunschärfe · fxaa: Glättung im fertigen Bild · px: so viele Bildpunkte
     * hat die Leinwand höchstens, sonst rechnen sich große Bildschirme zu Tode
     */
    LV = {
      low: { tier: 0, px: 1.3e6, scale: 0.75, msaa: 0, shadow: 1024, casc: 1, pre: 0, scene: 0, env: 32, mats: 128, bloom: 4, parts: 1200, detail: 0.5, fine: 1, grass: 0, lamps: 6, vol: 0, dof: 0, fxaa: 1 },
      mid: { tier: 1, px: 2.6e6, scale: 1, msaa: 2, shadow: 2048, casc: 1, pre: 1, scene: 0, env: 64, mats: 256, bloom: 5, parts: 2500, detail: 0.8, fine: 1, grass: 0.3, lamps: 10, vol: 0, dof: 0, fxaa: 0 },
      high: { tier: 2, px: 5.2e6, scale: 1, msaa: 4, shadow: 3072, casc: 2, pre: 1, scene: 1, env: 128, mats: 512, bloom: 6, parts: 5000, detail: 1, fine: 1.5, grass: 0.7, lamps: 16, vol: 1, dof: 1, fxaa: 0 },
      ultra: { tier: 3, px: 8.4e6, scale: 1, msaa: 4, shadow: 4096, casc: 2, pre: 1, scene: 1, env: 128, mats: 1024, bloom: 6, parts: 8000, detail: 1, fine: 2, grass: 1, lamps: 24, vol: 2, dof: 2, fxaa: 0 },
    };
  let Q = { ...LV.high };

  // ---------- Matrizen (spaltenweise, Float32Array(16)) ----------
  const M4 = {
    id: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    mul(a, b, o = new Float32Array(16)) {
      for (let c = 0; c < 4; c++)
        for (let r = 0; r < 4; r++)
          o[c * 4 + r] =
            a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o;
    },
    persp(fov, asp, n, f) {
      const t = 1 / Math.tan(fov / 2);
      return new Float32Array([
        t / asp, 0, 0, 0,
        0, t, 0, 0,
        0, 0, (f + n) / (n - f), -1,
        0, 0, (2 * f * n) / (n - f), 0,
      ]); // prettier-ignore
    },
    ortho(l, r, b, t, n, f) {
      return new Float32Array([
        2 / (r - l), 0, 0, 0,
        0, 2 / (t - b), 0, 0,
        0, 0, -2 / (f - n), 0,
        -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1,
      ]); // prettier-ignore
    },
    look(e, t, up = [0, 1, 0]) {
      const z = V3.norm(V3.sub(e, t)),
        x = V3.norm(V3.cross(up, z)),
        y = V3.cross(z, x);
      return new Float32Array([
        x[0], y[0], z[0], 0,
        x[1], y[1], z[1], 0,
        x[2], y[2], z[2], 0,
        -V3.dot(x, e), -V3.dot(y, e), -V3.dot(z, e), 1,
      ]); // prettier-ignore
    },
    inv(m) {
      const o = new Float32Array(16),
        b = [];
      const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
      b[0] = a00 * a11 - a01 * a10;
      b[1] = a00 * a12 - a02 * a10;
      b[2] = a00 * a13 - a03 * a10;
      b[3] = a01 * a12 - a02 * a11;
      b[4] = a01 * a13 - a03 * a11;
      b[5] = a02 * a13 - a03 * a12;
      b[6] = a20 * a31 - a21 * a30;
      b[7] = a20 * a32 - a22 * a30;
      b[8] = a20 * a33 - a23 * a30;
      b[9] = a21 * a32 - a22 * a31;
      b[10] = a21 * a33 - a23 * a31;
      b[11] = a22 * a33 - a23 * a32;
      const d = 1 / (b[0] * b[11] - b[1] * b[10] + b[2] * b[9] + b[3] * b[8] - b[4] * b[7] + b[5] * b[6]);
      o[0] = (a11 * b[11] - a12 * b[10] + a13 * b[9]) * d;
      o[1] = (a02 * b[10] - a01 * b[11] - a03 * b[9]) * d;
      o[2] = (a31 * b[5] - a32 * b[4] + a33 * b[3]) * d;
      o[3] = (a22 * b[4] - a21 * b[5] - a23 * b[3]) * d;
      o[4] = (a12 * b[8] - a10 * b[11] - a13 * b[7]) * d;
      o[5] = (a00 * b[11] - a02 * b[8] + a03 * b[7]) * d;
      o[6] = (a32 * b[2] - a30 * b[5] - a33 * b[1]) * d;
      o[7] = (a20 * b[5] - a22 * b[2] + a23 * b[1]) * d;
      o[8] = (a10 * b[10] - a11 * b[8] + a13 * b[6]) * d;
      o[9] = (a01 * b[8] - a00 * b[10] - a03 * b[6]) * d;
      o[10] = (a30 * b[4] - a31 * b[2] + a33 * b[0]) * d;
      o[11] = (a21 * b[2] - a20 * b[4] - a23 * b[0]) * d;
      o[12] = (a11 * b[7] - a10 * b[9] - a12 * b[6]) * d;
      o[13] = (a00 * b[9] - a01 * b[7] + a02 * b[6]) * d;
      o[14] = (a31 * b[1] - a30 * b[3] - a32 * b[0]) * d;
      o[15] = (a20 * b[3] - a21 * b[1] + a22 * b[0]) * d;
      return o;
    },
    /** Punkt durch die Matrix, mit Division durch w. */
    pt(m, x, y, z) {
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [
        (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
        (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
        (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
        w,
      ];
    },
    /** Lage: Ort, Drehung um y (yaw), z (pitch, Nase hoch) und x (roll), Maßstab. */
    pose(x, y, z, yaw = 0, pitch = 0, roll = 0, s = 1) {
      const cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        cp = Math.cos(pitch),
        sp = Math.sin(pitch),
        cr = Math.cos(roll),
        sr = Math.sin(roll);
      // R = Ry(-yaw) * Rz(pitch) * Rx(roll); yaw dreht von oben gesehen im Uhrzeigersinn (Osten -> Süden)
      return new Float32Array([
        cy * cp * s, sp * s, sy * cp * s, 0,
        (-cy * sp * cr - sy * sr) * s, cp * cr * s, (-sy * sp * cr + cy * sr) * s, 0,
        (cy * sp * sr - sy * cr) * s, -cp * sr * s, (sy * sp * sr + cy * cr) * s, 0,
        x, y, z, 1,
      ]); // prettier-ignore
    },
    move(x, y, z) {
      const m = M4.id();
      m[12] = x;
      m[13] = y;
      m[14] = z;
      return m;
    },
    scale(x, y = x, z = x) {
      const m = M4.id();
      m[0] = x;
      m[5] = y;
      m[10] = z;
      return m;
    },
    /** Drehung um eine beliebige Achse durch den Ursprung. */
    axis([x, y, z], a) {
      const c = Math.cos(a),
        s = Math.sin(a),
        t = 1 - c;
      return new Float32Array([
        t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0,
        t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
        t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0,
        0, 0, 0, 1,
      ]); // prettier-ignore
    },
  };
  const V3 = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm(a) {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    mix: (a, b, t) => a.map((x, i) => x + (b[i] - x) * t),
  };

  const { NL, UNIT } = GLSL;

  // ---------- Programme ----------
  /**
   * Programm aus Vertex- und Fragment-Quelltext (ohne Kopf). defs: { NAME: Wert }.
   * o.solid: zeichnet in solid(); dann gibt es dazu ein Programm, das im Tiefendurchlauf nur die Tiefe schreibt.
   * o.cut: dessen Fragment-Quelltext, falls Bildpunkte wegfallen (discard) oder die Deckkraft zählt.
   */
  function prog(name, vs, fs, defs = {}, o = {}) {
    const p = { name, vs, fs, defs, v: {}, on: null, deep: null, z: !!o.z, use, set };
    progs.push(p);
    if (o.solid || o.cut) p.deep = prog(name + "-z", vs, o.cut || "out vec4 o; void main() { o = vec4(1.); }", defs, { z: 1 });
    return p;
    function use() {
      const q = (pass == "depth" && p.deep) || p,
        v = q.v[Q.tier];
      p.on = v && v.u ? v : build(q);
      gl.useProgram(p.on.id);
      return p;
    }
    /** Setzt Uniforms nach Namen; unbekannte Namen werden übergangen. */
    function set(o) {
      for (const k in o) {
        const u = p.on.u[k];
        if (!u) continue;
        const v = o[k];
        switch (u.type) {
          case gl.FLOAT:
            v.length != null ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v);
            break;
          case gl.FLOAT_VEC2:
            gl.uniform2fv(u.loc, v);
            break;
          case gl.FLOAT_VEC3:
            gl.uniform3fv(u.loc, v);
            break;
          case gl.FLOAT_VEC4:
            gl.uniform4fv(u.loc, v);
            break;
          case gl.FLOAT_MAT4:
            gl.uniformMatrix4fv(u.loc, false, v);
            break;
          default:
            gl.uniform1i(u.loc, v);
        }
      }
      return p;
    }
  }
  /** Gibt ein Programm für die Stufe tier zum Übersetzen auf, ohne auf das Ergebnis zu warten. */
  function kick(p, tier = Q.tier) {
    if (p.v[tier]) return;
    const d = Object.entries(p.defs)
      .map(([k, v]) => `#define ${k} ${v}\n`)
      .join("");
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return [s, src];
    };
    const head = GLSL.head(tier) + d,
      // Endet der Quelltext mit #endif, will der Übersetzer danach noch eine neue Zeile
      [v, vsrc] = sh(gl.VERTEX_SHADER, head + p.vs + "\n"),
      [f, fsrc] = sh(gl.FRAGMENT_SHADER, head + GLSL.FLIB + p.fs + "\n");
    const id = gl.createProgram();
    gl.attachShader(id, v);
    gl.attachShader(id, f);
    gl.linkProgram(id);
    p.v[tier] = { id, u: null, job: { v, vsrc, f, fsrc } };
  }
  /** Übersetzt, prüft und verdrahtet ein Programm; blockiert, bis es fertig ist. */
  function build(p, tier = Q.tier) {
    kick(p, tier);
    const V = p.v[tier],
      { id, job } = V;
    if (V.u) return V;
    const { v, vsrc, f, fsrc } = job;
    V.job = null;
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) {
      for (const [s, src] of [
        [v, vsrc],
        [f, fsrc],
      ]) {
        const l = gl.getShaderInfoLog(s);
        if (l && !gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          const n = +(/ERROR: \d+:(\d+)/.exec(l) || [])[1],
            t = src.split("\n");
          throw new Error(
            `Shader ${p.name}: ${l}\n` +
              t.slice(Math.max(0, n - 4), n + 3).map((x, i) => `${Math.max(1, n - 3) + i}: ${x}`).join("\n"),
          );
        }
      }
      throw new Error(`Shader ${p.name}: ${gl.getProgramInfoLog(id)}`);
    }
    V.u = {};
    gl.useProgram(id);
    const b = gl.getUniformBlockIndex(id, "Env");
    if (b != gl.INVALID_INDEX) gl.uniformBlockBinding(id, b, 0);
    for (let i = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
      const a = gl.getActiveUniform(id, i),
        n = a.name.replace(/\[0\]$/, ""),
        loc = gl.getUniformLocation(id, a.name);
      if (!loc) continue;
      V.u[n] = { loc, type: a.type };
      if (UNIT[n] != null) gl.uniform1i(loc, UNIT[n]);
    }
    gl.deleteShader(v);
    gl.deleteShader(f);
    return V;
  }

  // ---------- Texturen ----------
  /** Textur anlegen. o: { w, h, data, fmt: "rgba8" | "r8" | "rg8" | "rgba16f" | "rgb11f" | "r32f" | "r16f" | "depth", near, clamp, mip } */
  function tex(o) {
    const t = o.id || gl.createTexture(),
      [i, f, y] = {
        rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
        r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
        rg8: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE],
        rgb11f: [gl.R11F_G11F_B10F, gl.RGB, gl.UNSIGNED_INT_10F_11F_11F_REV],
        rgba16f: hdr ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
        r32f: [gl.R32F, gl.RED, gl.FLOAT],
        r16f: [gl.R16F, gl.RED, gl.FLOAT],
        depth: [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT],
      }[o.fmt == "rgb11f" && !lean ? "rgba16f" : o.fmt || "rgba8"];
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (o.src) gl.texImage2D(gl.TEXTURE_2D, 0, i, f, y, o.src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, i, o.w, o.h, 0, f, y, o.data || null);
    const near = o.near || o.fmt == "r32f" || (o.fmt == "depth" && !o.cmp);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      o.mip ? gl.LINEAR_MIPMAP_LINEAR : near ? gl.NEAREST : gl.LINEAR,
    );
    const wr = o.clamp === false || o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
    if (o.cmp) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    }
    if (o.mip) {
      gl.generateMipmap(gl.TEXTURE_2D);
      const x = gl.getExtension("EXT_texture_filter_anisotropic");
      if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    }
    return t;
  }
  /** Textur an eine Einheit binden; kind: "2d" (Vorgabe), "array", "cube". */
  function bind(unit, t, kind) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(kind == "array" ? gl.TEXTURE_2D_ARRAY : kind == "cube" ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D, t);
  }
  /** Kachelbares Rauschen: Gitterwerte weich überblendet, mehrere Oktaven. */
  function noiseData(n = 256) {
    let s = 1234567;
    const rnd = () => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        return (s >>> 0) / 4294967296;
      },
      layer = (cells) => {
        const L = Float32Array.from({ length: cells * cells }, rnd),
          o = new Float32Array(n * n);
        for (let y = 0; y < n; y++) {
          const v = (y / n) * cells,
            y0 = v | 0,
            fy = v - y0,
            sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10),
            a = (y0 % cells) * cells,
            b = ((y0 + 1) % cells) * cells;
          for (let x = 0; x < n; x++) {
            const u = (x / n) * cells,
              x0 = u | 0,
              fx = u - x0,
              sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10),
              x1 = (x0 + 1) % cells,
              p = L[a + x0] + (L[a + x1] - L[a + x0]) * sx,
              q = L[b + x0] + (L[b + x1] - L[b + x0]) * sx;
            o[y * n + x] = p + (q - p) * sy;
          }
        }
        return o;
      },
      fbm = (c0, oct) => {
        const o = new Float32Array(n * n);
        let a = 1,
          t = 0;
        for (let i = 0, c = c0; i < oct; i++, c *= 2, a *= 0.5) {
          const l = layer(c);
          for (let k = 0; k < o.length; k++) o[k] += l[k] * a;
          t += a;
        }
        let lo = 9,
          hi = -9;
        for (const v of o) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
        for (let k = 0; k < o.length; k++) o[k] = (o[k] - lo) / (hi - lo);
        return o;
      },
      A = fbm(4, 5),
      B = fbm(16, 4),
      // Zellen: Abstand zum nächsten Punkt
      G = 14,
      P = Array.from({ length: G * G }, () => [rnd(), rnd()]),
      out = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const k = y * n + x,
          u = (x / n) * G,
          v = (y / n) * G,
          cx = u | 0,
          cy = v | 0;
        let d = 9;
        for (let j = -1; j < 2; j++)
          for (let i = -1; i < 2; i++) {
            const q = P[((cy + j + G) % G) * G + ((cx + i + G) % G)];
            d = Math.min(d, (cx + i + q[0] - u) ** 2 + (cy + j + q[1] - v) ** 2);
          }
        out[k * 4] = A[k] * 255;
        out[k * 4 + 1] = B[k] * 255;
        out[k * 4 + 2] = Math.min(1, Math.sqrt(d)) * 255;
        out[k * 4 + 3] = rnd() * 255;
      }
    return out;
  }
  // ---------- Zwischenbilder ----------
  let T = {}; // alle Ziele der aktuellen Größe
  const sound = new Set(); // geprüfte Arten: Jede Nachfrage wartet auf den Treiber, deshalb nur beim ersten Mal
  const status = (n) => {
    if (sound.has(n)) return;
    const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (s == gl.FRAMEBUFFER_COMPLETE) sound.add(n);
    else if (!gl.isContextLost()) throw new Error(`Zwischenbild ${n}: ${s}`);
  };
  function target(w, h, fmt = "rgba16f") {
    const t = tex({ w, h, fmt }),
      f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    status("Farbe " + fmt);
    return { t, f, w, h };
  }
  function drop(o) {
    for (const x of o.rb || []) gl.deleteRenderbuffer(x);
    for (const x of o.tx || []) gl.deleteTexture(x);
    for (const x of o.fb || []) gl.deleteFramebuffer(x);
  }
  /**
   * Legt alle Ziele für w × h Bildpunkte an. main: dorthin wird gezeichnet, mit Kantenglättung ohne lesbare Textur ·
   * mid: Bild und Tiefe nach den festen Dingen (Güte mit scene oder pre) · col: das fertige Bild samt Tiefe dep.
   */
  function targets(w, h, alpha) {
    const key = [w, h, Q.msaa, Q.pre, Q.scene, alpha ? 1 : 0].join();
    if (T.key == key) return T;
    drop(T);
    const o = { key, w, h, rb: [], tx: [], fb: [] },
      fmt = alpha ? "rgba16f" : "rgb11f",
      whole = (n) => {
        const c = target(w, h, fmt),
          d = tex({ w, h, fmt: "depth" });
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, d, 0);
        status(n + fmt);
        o.tx.push(c.t, d);
        o.fb.push(c.f);
        return { ...c, d };
      };
    o.col = whole("Bild");
    o.dep = o.col.d;
    const n = Math.min(Q.msaa, gl.getParameter(gl.MAX_SAMPLES)),
      split = (Q.scene || Q.pre) && !alpha;
    if (split) o.mid = whole("Szene");
    if (n > 1 || split) {
      const c = gl.createRenderbuffer(),
        d = gl.createRenderbuffer(),
        f = gl.createFramebuffer(),
        store = (b, i) => {
          gl.bindRenderbuffer(gl.RENDERBUFFER, b);
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n > 1 ? n : 0, i, w, h);
        };
      store(c, !hdr ? gl.RGBA8 : alpha || !lean ? gl.RGBA16F : gl.R11F_G11F_B10F);
      store(d, gl.DEPTH_COMPONENT24);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
      status("Kantenglättung " + n + fmt);
      o.ms = f;
      o.rb.push(c, d);
      o.fb.push(f);
    }
    if (split) {
      o.a1 = target(w >> 1, h >> 1, "rg8");
      o.a2 = target(w >> 1, h >> 1, "rg8");
      o.occ = target(w, h, "rg8");
      for (const x of [o.a1, o.a2, o.occ]) o.tx.push(x.t), o.fb.push(x.f);
    }
    o.black = BLACK;
    return (T = o);
  }
  /** Überträgt Farbe und/oder Tiefe aus dem Zeichenziel in das lesbare Ziel d. */
  function resolve(R, d, bits) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, R.ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, d.f);
    gl.blitFramebuffer(0, 0, R.w, R.h, 0, 0, R.w, R.h, bits, gl.NEAREST);
  }
  let SH = null, // Schattenkarte: je Stufe eine Schicht
    RAW = null; // liest sie als Tiefe statt als Vergleich
  function shadowMap() {
    if (SH && SH.n == Q.shadow && SH.k == Q.casc) return SH;
    if (SH) drop({ tx: [SH.t], fb: SH.f });
    const t = gl.createTexture(),
      A = gl.TEXTURE_2D_ARRAY,
      f = [];
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(A, t);
    gl.texStorage3D(A, 1, gl.DEPTH_COMPONENT24, Q.shadow, Q.shadow, Q.casc);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(A, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(A, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(A, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(A, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    for (let i = 0; i < Q.casc; i++) {
      f.push(gl.createFramebuffer());
      gl.bindFramebuffer(gl.FRAMEBUFFER, f[i]);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, t, 0, i);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      status("Schatten");
    }
    gl.bindTexture(A, null);
    return (SH = { t, f, n: Q.shadow, k: Q.casc });
  }

  // ---------- Verdeckung und Kontaktschatten ----------
  const FULL = `out vec2 uv; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
  // Horizontsuche nach Jimenez u. a. (GTAO) in halber Auflösung; dazu ein kurzer Weg zur Sonne hin durch das Bild
  const pOcc = prog(
      "occ",
      FULL,
      `in vec2 uv; out vec4 o; uniform vec4 uP; uniform vec4 uL; // 1/P00, 1/P11, Weite, Bildpunkte je Einheit · Sonne im Blickraum
      vec3 at(vec2 u) { float z = halfZ(u); return vec3((u * 2. - 1.) * uP.xy * z, -z); }
      void main() {
        float d0 = textureLod(tDepth, uv - .5 * scr.xy, 0.).r;
        if (d0 >= .99999) { o = vec4(1.); return; }
        vec2 px = scr.xy;
        vec3 p = at(uv), l = at(uv - vec2(px.x, 0.)), r = at(uv + vec2(px.x, 0.)), t = at(uv - vec2(0., px.y)), b = at(uv + vec2(0., px.y));
        vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p, dy = abs(t.z - p.z) < abs(b.z - p.z) ? p - t : b - p;
        vec3 n = normalize(cross(dx, dy)), v = normalize(-p);
        ivec2 c = ivec2(gl_FragCoord.xy) & 3;
        float R = uP.z, sr = min(R * uP.w / -p.z, 180.), n1 = float((((c.x + c.y) & 3) << 2) + (c.x & 3)) / 16., n2 = .25 * float((c.y - c.x) & 3), vis = 0.;
        const int S = TIER > 2 ? 3 : 2, K = TIER > 2 ? 6 : TIER > 1 ? 4 : 3, C = TIER > 1 ? 9 : 6;
        for (int i = 0; i < S; i++) {
          float ph = (float(i) + n1) * PI / float(S);
          vec2 w = vec2(cos(ph), sin(ph));
          vec3 D = vec3(w, 0.), O = D - dot(D, v) * v, ax = normalize(cross(D, v)), pn = n - ax * dot(n, ax);
          float ln = max(length(pn), 1e-4), cn = clamp(dot(pn, v) / ln, -1., 1.), g = sign(dot(O, pn)) * acos(cn);
          vec2 h = vec2(-1.);
          for (int k = 0; k < K; k++) {
            float f = (float(k) + n2 + .3) / float(K);
            vec2 q = w * max(f * f * sr, 1.5 + float(k)) * px;
            for (int e = 0; e < 2; e++) {
              vec3 s = at(uv + (e == 0 ? -q : q)) - p;
              float m = length(s), ch = dot(s / max(m, 1e-4), v);
              ch = mix(-1., ch, clamp(1.6 - 1.6 * m / R, 0., 1.));
              if (e == 0) h.x = max(h.x, ch); else h.y = max(h.y, ch);
            }
          }
          float h0 = g + max(-acos(h.x) - g, -PI * .5), h1 = g + min(acos(h.y) - g, PI * .5), sg = sin(g);
          vis += ln * .25 * ((cn + 2. * h0 * sg - cos(2. * h0 - g)) + (cn + 2. * h1 * sg - cos(2. * h1 - g)));
        }
        vis = clamp(vis / float(S), 0., 1.);
        // Kontaktschatten: Was dicht davor steht, nimmt der Schattenkarte die letzte Lücke
        float con = 1., len = min(.30, -p.z * .03), j = ign(gl_FragCoord.xy);
        if (dot(n, uL.xyz) > .02)
          for (int i = 0; i < C; i++) {
            float f = (float(i) + j) / float(C);
            vec3 q = p + n * .006 + uL.xyz * len * f * f;
            vec2 u = q.xy / (-q.z * uP.xy) * .5 + .5;
            float d = -q.z - halfZ(u);
            if (d > .004 && d < .05 + len * .35) { con = min(con, smoothstep(.5, 1., f)); break; }
          }
        o = vec4(vis * vis * .25 + vis * .75, con, 0., 1.);
      }`,
    ),
    pOccBlur = prog(
      "occ-blur",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tex0; uniform vec2 px;
      void main() {
        // 4 × 4 Punkte: genau ein Muster der Stichproben, nur auf derselben Fläche
        float z0 = halfZ(uv), w = 0.; vec2 a = vec2(0.);
        for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
          vec2 u = uv + (vec2(x, y) - 1.5) * px;
          float k = max(.0001, 1. - abs(halfZ(u) - z0) * 9. / (1. + z0 * .12));
          a += texture(tex0, u).rg * k; w += k;
        }
        o = vec4(a / w, 0., 1.);
      }`,
    ),
    pOccUp = prog(
      "occ-up",
      FULL,
      `in vec2 uv; out vec4 o; uniform sampler2D tex0;
      void main() {
        ivec2 n = textureSize(tex0, 0), i = ivec2(floor(uv * vec2(n) - .5));
        vec2 f = fract(uv * vec2(n) - .5), a = vec2(0.);
        float z0 = sceneZ(uv), w = 0.;
        for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
          ivec2 q = clamp(i + ivec2(x, y), ivec2(0), n - 1);
          float k = (x == 0 ? 1. - f.x : f.x) * (y == 0 ? 1. - f.y : f.y) + .02;
          k *= max(.001, 1. - abs(halfZ((vec2(q) + .5) / vec2(n)) - z0) * 12. / (1. + z0 * .12));
          a += texelFetch(tex0, q, 0).rg * k; w += k;
        }
        o = vec4(a / w, 0., 1.);
      }`,
    );
  /** Rechnet Verdeckung und Kontaktschatten aus der Tiefe in R.mid.d nach R.occ. */
  function occlude(R, cam, env) {
    const s = env.sun,
      V = cam.V,
      L = [0, 1, 2].map((i) => V[i] * s[0] + V[4 + i] * s[1] + V[8 + i] * s[2]),
      px = [1 / R.a1.w, 1 / R.a1.h];
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(vaoFull);
    bind(18, R.mid.d);
    for (const [p, d, src] of [
      [pOcc, R.a1, null],
      [pOccBlur, R.a2, R.a1],
      [pOccUp, R.occ, R.a2],
    ]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, d.f);
      gl.viewport(0, 0, d.w, d.h);
      if (src) bind(9, src.t);
      p.use().set({ tex0: 9, px, uP: [1 / cam.P[0], 1 / cam.P[5], 0.6, (cam.P[5] * R.h) / 2], uL: [...L, 0] });
      quad();
    }
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  // ---------- Umgebungsbild ----------
  // Der Himmel von sky.js und der Boden darunter als Würfel; je Stufe so weichgezeichnet, wie ihn eine raue Fläche spiegelt
  const FACE = [
      [[0, 0, -1], [0, -1, 0], [1, 0, 0]],
      [[0, 0, 1], [0, -1, 0], [-1, 0, 0]],
      [[1, 0, 0], [0, 0, 1], [0, 1, 0]],
      [[1, 0, 0], [0, 0, -1], [0, -1, 0]],
      [[1, 0, 0], [0, -1, 0], [0, 0, 1]],
      [[-1, 0, 0], [0, -1, 0], [0, 0, -1]],
    ],
    LEVELS = 6; // Stufen des Würfels, ENVL + 1
  const pEnv = prog(
      "env",
      FULL,
      `in vec2 uv; out vec4 o; uniform vec3 uA, uB, uD;
      ${Sky.FULL}
      void main() {
        vec2 q = uv * 2. - 1.;
        vec3 d = normalize(uD + uA * q.x + uB * q.y);
        // Boden: von der Sonne beschienen, zum Horizont hin im Dunst
        vec3 g = gndC.rgb * .9 + sunC.rgb * max(sun.y, 0.) * vec3(.030, .032, .020);
        vec3 c = d.y > 0. ? heaven(d) : mix(mist(d), g, smoothstep(0., -.10, d.y));
        o = vec4(min(c, vec3(24.)), 1.);
      }`,
    ),
    pEnvBlur = prog(
      "env-blur",
      FULL,
      `in vec2 uv; out vec4 o; uniform vec3 uA, uB, uD; uniform samplerCube tCube; uniform vec2 uR; // Rauheit, Kantenlänge der Quelle
      void main() {
        vec2 q = uv * 2. - 1.;
        vec3 n = normalize(uD + uA * q.x + uB * q.y), u = normalize(cross(abs(n.y) < .99 ? vec3(0., 1., 0.) : vec3(1., 0., 0.), n)), w = cross(n, u), s = vec3(0.);
        float a = uR.x * uR.x, a2 = a * a, t = 0.;
        const int N = 32;
        for (int i = 0; i < N; i++) {
          float e = (float(i) + .5) / float(N), f = float(i) * 2.39996, ct = sqrt((1. - e) / (1. + (a2 - 1.) * e)), st = sqrt(1. - ct * ct);
          vec3 h = u * cos(f) * st + w * sin(f) * st + n * ct, l = 2. * ct * h - n;
          float nl = dot(n, l);
          if (nl <= 0.) continue;
          float d = ct * ct * (a2 - 1.) + 1., pd = a2 / (PI * d * d) * .25, lod = .5 * log2(6. * uR.y * uR.y / (float(N) * pd * 4. * PI)) + .5;
          s += min(textureLod(tCube, l, max(lod, 0.)).rgb, vec3(12.)) * nl;
          t += nl;
        }
        o = vec4(s / t, 1.);
      }`,
    );
  Sky.setup({ prog, FULL, bind, full: () => gl.bindVertexArray(vaoFull), get gl() { return gl; }, get tier() { return Q.tier; } });
  keep.push(Sky.reset);
  let EC = null; // { n, raw, env, f, sig, at }
  function cube(n, levels) {
    const t = gl.createTexture(),
      C = gl.TEXTURE_CUBE_MAP;
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(C, t);
    gl.texStorage2D(C, levels, hdr ? gl.RGBA16F : gl.RGBA8, n, n);
    gl.texParameteri(C, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(C, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(C, k, gl.CLAMP_TO_EDGE);
    gl.bindTexture(C, null);
    return t;
  }
  /** Backt die Umgebung, wenn sich das Licht seit dem letzten Mal merklich geändert hat. force: in jedem Fall. */
  function surround(env, force) {
    const n = Q.env;
    if (!EC || EC.n != n) {
      if (EC) drop({ tx: [EC.raw, EC.env], fb: [EC.f] });
      EC = { n, raw: cube(n, Math.log2(n) + 1), env: cube(n, LEVELS), f: gl.createFramebuffer(), sig: null, at: -9 };
    }
    Sky.tick(env, now, force);
    const sig = [...env.sun, ...env.sunC, ...env.sky, ...env.gnd, ...env.fog, env.night || 0, env.wet || 0, ...Sky.sig],
      off = EC.sig ? sig.reduce((m, v, i) => Math.max(m, Math.abs(v - EC.sig[i])), 0) : 9,
      wait = Math.abs(now - EC.at);
    if (!force && (off < 0.004 ? wait < 0.5 : off < 0.25 && wait < 0.12)) return bind(7, EC.env, "cube");
    EC.sig = sig;
    EC.at = now;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(vaoFull);
    gl.bindFramebuffer(gl.FRAMEBUFFER, EC.f);
    const C = gl.TEXTURE_CUBE_MAP_POSITIVE_X;
    Sky.bind(pEnv.use());
    gl.viewport(0, 0, n, n);
    FACE.forEach(([uA, uB, uD], i) => {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, C + i, EC.raw, 0);
      pEnv.set({ uA, uB, uD });
      quad();
    });
    bind(9, EC.raw, "cube");
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    pEnvBlur.use().set({ tCube: 9 });
    for (let m = 0; m < LEVELS; m++) {
      gl.viewport(0, 0, n >> m, n >> m);
      pEnvBlur.set({ uR: [Math.max(0.02, (m / (LEVELS - 1)) ** 2), n] });
      FACE.forEach(([uA, uB, uD], i) => {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, C + i, EC.env, m);
        pEnvBlur.set({ uA, uB, uD });
        quad();
      });
    }
    bind(9, null, "cube");
    bind(7, EC.env, "cube");
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  // ---------- Netze und Stapel ----------
  /** Netz aus dem Ergebnis von Shape.done(): { data, n }. 28 Byte je Ecke: Ort 3f, Normale 4b, Farbe 4ub, Kanten 4b, Höhe f. */
  const VS = 28;
  function mesh(s) {
    const m = { s, n: s.n, vb: null, box: s.box };
    m.make = () => {
      m.vb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, m.vb);
      gl.bufferData(gl.ARRAY_BUFFER, s.data, gl.STATIC_DRAW);
    };
    keep.push(m.make);
    if (gl) m.make();
    m.free = () => {
      gl.deleteBuffer(m.vb);
      keep.splice(keep.indexOf(m.make), 1);
    };
    return m;
  }
  const IS = 20; // Werte je Exemplar: Matrix 3x4, Farbe+Blitz, Zustand
  const pMesh = prog("mesh", Skin.VS, Skin.FS, {}, { cut: Skin.CUT }),
    pCast = prog("mesh-cast", Skin.VS, Skin.CUT);
  /** Stapel gleicher Netze. o: { max, cast: wirft Schatten, two: beidseitig } */
  function batch(m, o = {}) {
    const B = { m, n: 0, cast: o.cast !== false, two: !!o.two, a: new Float32Array((o.max || 16) * IS), dirty: true };
    let vao = null,
      ib = null,
      cap = 0;
    const make = () => {
      vao = null;
      B.dirty = true;
    };
    keep.push(make);
    const wire = () => {
      vao = gl.createVertexArray();
      ib = gl.createBuffer();
      cap = 0;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.vb);
      for (const [i, n, type, unit, at] of [
        [0, 3, gl.FLOAT, false, 0], // Ort
        [1, 4, gl.BYTE, true, 12], // Normale, Verschattung
        [2, 4, gl.UNSIGNED_BYTE, true, 16], // Farbe, Werkstoff
        [8, 4, gl.BYTE, true, 20], // Knick an den drei Kanten des Dreiecks
        [9, 1, gl.FLOAT, false, 24], // Höhe der Ecke über der Kante gegenüber
      ]) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, n, type, unit, VS, at);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, ib);
      for (let i = 0; i < 5; i++) {
        gl.enableVertexAttribArray(3 + i);
        gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, IS * 4, i * 16);
        gl.vertexAttribDivisor(3 + i, 1);
      }
    };
    /** Exemplar hinzufügen: Matrix, Farbe [r,g,b] (linear), o: { flash, hurt, alpha, ph, glow } */
    B.put = (M, t, x) => {
      if ((B.n + 1) * IS > B.a.length) {
        const a = new Float32Array(B.a.length * 2);
        a.set(B.a);
        B.a = a;
      }
      const a = B.a,
        k = B.n++ * IS;
      a[k] = M[0];
      a[k + 1] = M[4];
      a[k + 2] = M[8];
      a[k + 3] = M[12];
      a[k + 4] = M[1];
      a[k + 5] = M[5];
      a[k + 6] = M[9];
      a[k + 7] = M[13];
      a[k + 8] = M[2];
      a[k + 9] = M[6];
      a[k + 10] = M[10];
      a[k + 11] = M[14];
      a[k + 12] = t ? t[0] : 1;
      a[k + 13] = t ? t[1] : 1;
      a[k + 14] = t ? t[2] : 1;
      a[k + 15] = (x && x.flash) || 0;
      a[k + 16] = (x && x.hurt) || 0;
      a[k + 17] = x && x.alpha != null ? x.alpha : 1;
      a[k + 18] = (x && x.ph) || 0;
      a[k + 19] = (x && x.glow) || 0;
      B.dirty = true;
      return B.n - 1;
    };
    B.clear = () => {
      B.n = 0;
      B.dirty = true;
    };
    B.draw = (P) => {
      if (!B.n || !m.n || (pass == "cast" && !B.cast)) return;
      if (!vao) wire();
      gl.bindVertexArray(vao);
      if (B.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, ib);
        if (B.n > cap) {
          cap = B.a.length / IS;
          gl.bufferData(gl.ARRAY_BUFFER, B.a, gl.DYNAMIC_DRAW);
        } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, B.a, 0, B.n * IS);
        B.dirty = false;
      }
      (P || (pass == "cast" ? pCast : pMesh)).use();
      if (B.two) gl.disable(gl.CULL_FACE);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, m.n, B.n);
      if (B.two) gl.enable(gl.CULL_FACE);
    };
    B.free = () => {
      if (vao) {
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(ib);
      }
      vao = null;
      keep.splice(keep.indexOf(make), 1);
    };
    return B;
  }

  // ---------- Felder einfärben, Nebel des Krieges ----------
  const over = { w: 0, h: 0, t: null, e: null, a: null, b: null };
  /** Flächen und Kanten: list = [{ hex: Set | Array von Indizes, fill: [r,g,b], a, edge: [r,g,b] }], spätere oben. */
  function areas(w, h, list) {
    const n = w * h;
    if (over.w != w || over.h != h || !over.t) {
      over.w = w;
      over.h = h;
      over.a = new Uint8Array(n * 4);
      over.b = new Uint8Array(n * 4);
      if (over.t) gl.deleteTexture(over.t);
      if (over.e) gl.deleteTexture(over.e);
      over.t = tex({ w, h, near: 1, data: over.a });
      over.e = tex({ w, h, near: 1, data: over.b });
    }
    over.a.fill(0);
    over.b.fill(0);
    const N = Hex.topo(w, h);
    for (const l of list || []) {
      const S = l.hex instanceof Set ? l.hex : new Set(l.hex);
      for (const i of S) {
        if (l.fill) {
          over.a[i * 4] = l.fill[0] * 255;
          over.a[i * 4 + 1] = l.fill[1] * 255;
          over.a[i * 4 + 2] = l.fill[2] * 255;
          over.a[i * 4 + 3] = (l.a ?? 0.3) * 255;
        }
        if (l.edge) {
          let m = 63;
          for (let k = 0; k < N[i].length; k += 2) if (S.has(N[i][k + 1])) m &= ~(1 << N[i][k]);
          if (m) {
            over.b[i * 4] = l.dash ? m | 64 : m;
            for (let k = 0; k < 3; k++) over.b[i * 4 + 1 + k] = l.edge[k] * 255;
          }
        }
      }
    }
    for (const [t, d] of [
      [over.t, over.a],
      [over.e, over.b],
    ]) {
      gl.activeTexture(gl.TEXTURE15);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d);
    }
  }
  const mist = { w: 0, h: 0, t: null, on: 0, cur: null, goal: null, out: null, near: null, busy: 0, men: null, room: null, key: 0 };
  /** Sichtbare Felder (Uint8Array oder null = alles sichtbar). Der Übergang läuft weich in frame(). */
  function sight(w, h, V, snap) {
    const R = 5,
      gx = (w + 2) * R,
      gy = (h + 2) * R;
    if (mist.w != w || mist.h != h || !mist.t) {
      Object.assign(mist, { w, h, cur: new Float32Array(gx * gy).fill(1), goal: new Float32Array(gx * gy), out: new Uint8Array(gx * gy * 2) });
      Object.assign(mist, { men: new Float32Array(gx * gy), room: new Float32Array(gx * gy), key: 0 });
      if (mist.t) gl.deleteTexture(mist.t);
      mist.t = tex({ w: gx, h: gy, fmt: "rg8", data: mist.out });
      // je Bildpunkt die Felder der Umgebung mit Gewicht
      const ww = Hex.X * (w + 0.5),
        wh = 1.5 * (h - 1) + 2;
      mist.near = [];
      for (let y = 0; y < gy; y++)
        for (let x = 0; x < gx; x++) {
          const px = ((x + 0.5) / gx) * (ww + 2 * Hex.X) - Hex.X,
            pz = ((y + 0.5) / gy) * (wh + 3) - 1.5,
            a = Hex.from(px, pz),
            l = [];
          let s = 0;
          for (const [c, r] of [[a.c, a.r], ...Hex.DIR[a.r & 1].map(([i, j]) => [a.c + i, a.r + j])]) {
            const [qx, qz] = Hex.pos(c, r),
              d = Math.hypot(qx - px, qz - pz),
              g = Math.max(0, 1.35 - d) ** 2;
            if (!g) continue;
            s += g;
            const cc = Math.max(0, Math.min(w - 1, c)),
              rr = Math.max(0, Math.min(h - 1, r));
            l.push(rr * w + cc, g);
          }
          for (let i = 1; i < l.length; i += 2) l[i] /= s || 1;
          mist.near.push(l);
        }
      snap = true;
    }
    mist.on = V ? 1 : 0;
    for (let i = 0; i < mist.goal.length; i++) {
      let s = V ? 0 : 1;
      if (V) for (let k = 0, l = mist.near[i]; k < l.length; k += 2) if (V[l[k]]) s += l[k + 1];
      mist.goal[i] = s;
    }
    if (snap) mist.cur.set(mist.goal);
    mist.busy = 1;
  }
  /** Wo Figuren stehen, je [x, z, wie deutlich]: Dort lichten sich Nebel und Flugsand (fx.js), sonst fände man sie nicht. */
  function crowd(L) {
    if (!mist.t) return;
    const key = L.reduce((s, [x, z, a]) => s * 1.7 + x * 31 + z * 7 + a, L.length) % 1e9;
    if (key == mist.key) return;
    mist.key = key;
    mist.busy = 1;
    const gx = (mist.w + 2) * 5,
      gy = (mist.h + 2) * 5,
      sx = (Hex.X * (mist.w + 2.5)) / gx,
      sz = (1.5 * mist.h + 3.5) / gy;
    mist.men.fill(0);
    for (const [x, z, a] of L) {
      const u = (x + Hex.X) / sx - 0.5,
        v = (z + 1.5) / sz - 0.5;
      for (let j = Math.max(0, Math.ceil(v - 5)); j <= Math.min(gy - 1, v + 5); j++)
        for (let i = Math.max(0, Math.ceil(u - 5)); i <= Math.min(gx - 1, u + 5); i++) {
          const k = a * Math.min(1, Math.max(0, 1.7 - 1.15 * Math.hypot((i - u) * sx, (j - v) * sz))),
            n = j * gx + i;
          if (k > mist.men[n]) mist.men[n] = k;
        }
    }
  }
  function mistStep(dt) {
    if (!mist.t || !mist.busy) return;
    const k = 1 - Math.exp(-dt * 5);
    let m = 0;
    for (let i = 0; i < mist.cur.length; i++) {
      const d = mist.goal[i] - mist.cur[i];
      mist.cur[i] += d * k;
      m = Math.max(m, Math.abs(d));
      mist.out[i * 2] = mist.cur[i] * 255;
      const e = mist.men[i] - mist.room[i];
      mist.room[i] += e * k;
      m = Math.max(m, Math.abs(e));
      mist.out[i * 2 + 1] = mist.room[i] * 255;
    }
    if (m < 0.004) mist.busy = 0;
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, mist.t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, (mist.w + 2) * 5, (mist.h + 2) * 5, gl.RG, gl.UNSIGNED_BYTE, mist.out);
  }

  // ---------- Kamera ----------
  /** Kamera: Augpunkt, Ziel, Öffnungswinkel (rad), Seitenverhältnis. */
  function look(eye, at, fov = 0.55, asp = W / H || 1, near = 0.5, far = 260) {
    const P = M4.persp(fov, asp, near, far),
      V = M4.look(eye, at),
      vp = M4.mul(P, V);
    return { eye, at, fov, asp, near, far, P, V, vp, ivp: M4.inv(vp), iP: M4.inv(P) };
  }
  /** Weltpunkt -> Bild (0..1, y nach unten), dazu Tiefe w (<= 0: hinter der Kamera). */
  const project = (cam, x, y, z) => {
    const p = M4.pt(cam.vp, x, y, z);
    return [p[0] * 0.5 + 0.5, 0.5 - p[1] * 0.5, p[3]];
  };
  /** Sehstrahl durch den Bildpunkt (0..1): { o, d }. */
  const ray = (cam, u, v) => {
    const a = M4.pt(cam.ivp, u * 2 - 1, 1 - v * 2, -1),
      b = M4.pt(cam.ivp, u * 2 - 1, 1 - v * 2, 1);
    return { o: [a[0], a[1], a[2]], d: V3.norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]) };
  };

  // ---------- Punktlichter ----------
  let lamps = [];
  /** Punktlicht für dieses Bild: Ort, Reichweite, Farbe (HDR). cone: [dx, dy, dz, Kosinus des halben Winkels] für Scheinwerfer. */
  const lamp = (x, y, z, R, r, g, b, cone) => R > 0 && x + y + z + r + g + b < 1e9 && lamps.push([x, y, z, R, r, g, b, cone]); // ein NaN hier würde das ganze Bild verderben

  // ---------- Ein Bild ----------
  const E = new Float32Array(116 + NL * 12),
    AT = { cfg: 96, scr: 100, fwd: 104, shd: 108, mist: 112, lamps: 116 }; // Lage im Block Env
  function putEnv(cam, env, o) {
    E.set(cam.vp, 0);
    E.set(o.LP || cam.vp, 16);
    E.set(o.LQ || o.LP || cam.vp, 32);
    E.set([...cam.eye, now], 48);
    E.set([...env.sun, Q.shadow ? (env.sh ?? 1) : 0], 52);
    E.set([...env.sunC, env.night || 0], 56);
    E.set([...env.sky, env.water || 0], 60);
    E.set([...env.gnd, env.wet || 0], 64);
    E.set([...env.fog, env.dens || 0], 68);
    E.set([...(env.wind || [0, 0]), env.cloud || 0, env.flash || 0], 72);
    E.set(env.map || [1, 1, 1, 1], 76);
    const n = Math.min(NL, Q.lamps, lamps.length);
    if (lamps.length > n) {
      const d = (l) => Math.hypot(l[0] - cam.at[0], l[1] - cam.at[1], l[2] - cam.at[2]) / (l[3] + l[4] + l[5]);
      lamps.sort((a, b) => d(a) - d(b));
    }
    E.set([env.snow || 0, env.dust || 0, env.fogAt || 0, n], 80);
    E.set(env.hov || [-9, -9, 0, 0], 84);
    E.set(env.sel || [-9, -9, 0, 0], 88);
    E.set([env.grid ?? 0.3, mist.on && !env.noFow ? 1 : 0, env.over ?? 1, env.white || 0], 92);
    E.set([0, 0, env.open || 0, o.LQ ? 2 : 1], AT.cfg);
    E.set([1 / o.w, 1 / o.h, cam.near, cam.far], AT.scr);
    E.set([...V3.norm(V3.sub(cam.at, cam.eye)), (2 * Math.tan(cam.fov / 2)) / o.h], AT.fwd);
    E.set(o.shd || [0.01, 0.01, 1.5, 1 / 1024], AT.shd);
    E.set(env.air || [0, 0, 0, 0], AT.mist);
    for (let i = 0; i < n; i++) {
      const l = lamps[i],
        c = l[7];
      E.set(l.slice(0, 4), AT.lamps + i * 4);
      E.set([l[4], l[5], l[6], c ? c[3] : -2], AT.lamps + NL * 4 + i * 4);
      E.set(c ? [...V3.norm(c), 0] : [0, -1, 0, 0], AT.lamps + NL * 8 + i * 4);
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, E);
  }
  /** Meldet den Shadern, was sie lesen dürfen: a Verdeckung, b Bild und Tiefe. */
  function reads(a, b) {
    E[AT.cfg] = a;
    E[AT.cfg + 1] = b;
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, AT.cfg * 4, E, AT.cfg, 4);
  }
  const putVP = (m) => {
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, m);
  };
  /** Entfernung zum Boden an den Bildecken: [nächste, weiteste]. */
  function depths(cam, o) {
    let a = 1e9,
      b = 0;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 1]]) {
      const r = ray(cam, u, v),
        t = r.d[1] < -0.02 ? ((o.bot ?? -1.5) * 0.3 - r.o[1]) / r.d[1] : 90;
      a = Math.min(a, Math.max(0.6, t));
      b = Math.max(b, Math.min(t, o.far || 90));
    }
    return [a, b];
  }
  /** Sonnenkamera, die den sichtbaren Ausschnitt bis zur Entfernung far möglichst eng umschließt: { m, st: Weite eines Punkts }. */
  function sunCam(cam, env, o, far) {
    const s = env.sun,
      up = Math.abs(s[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0],
      L = M4.look(V3.mul(s, 60), [0, 0, 0], up),
      lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9],
      top = o.top ?? 3,
      bot = o.bot ?? -1.5;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1]]) {
      const r = ray(cam, u, v);
      for (const y of [top, bot]) {
        let t = r.d[1] < -0.02 ? (y - r.o[1]) / r.d[1] : 90;
        t = Math.max(0, Math.min(t, far));
        const q = [r.o[0] + r.d[0] * t, Math.max(bot, Math.min(top, r.o[1] + r.d[1] * t)), r.o[2] + r.d[2] * t];
        if (o.box) {
          q[0] = Math.max(o.box[0], Math.min(o.box[2], q[0]));
          q[2] = Math.max(o.box[1], Math.min(o.box[3], q[2]));
        }
        const p = M4.pt(L, ...q);
        for (let i = 0; i < 3; i++) {
          lo[i] = Math.min(lo[i], p[i]);
          hi[i] = Math.max(hi[i], p[i]);
        }
      }
    }
    // Auf Schritte runden, damit Schattenkanten beim Schwenken nicht flimmern
    const size = Math.ceil(Math.max(hi[0] - lo[0], hi[1] - lo[1]) * 1.06 / 2) * 2 + 1,
      st = size / Q.shadow,
      cx = Math.round((lo[0] + hi[0]) / 2 / st) * st,
      cy = Math.round((lo[1] + hi[1]) / 2 / st) * st;
    // Die Tiefe reicht in jeder Stufe gleich weit zur Sonne hin: Was vor dem Ausschnitt steht, wirft auch Schatten hinein
    return { st, m: M4.mul(M4.ortho(cx - size / 2, cx + size / 2, cy - size / 2, cy + size / 2, -hi[2] - 12, -lo[2] + 4), L) };
  }
  /** Die Sonnenkameras für ein Bild: A nah, B fern; two: Die nahe Stufe lohnt sich. */
  function suns(cam, env, o) {
    const far = o.far || 90,
      [d0, d1] = depths(cam, o),
      split = Q.casc > 1 && d1 / d0 > 2.4,
      A = sunCam(cam, env, o, split ? Math.sqrt(Math.max(d0, 1.6) * d1) : far),
      B = split ? sunCam(cam, env, o, far) : A;
    return { A, B, two: split && A.st < B.st * 0.8 }; // nur, wenn sie wirklich feiner ist
  }
  const quad = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  let vaoFull = null,
    sunny = null; // Schattenkarte und Sonnenkameras des vorigen Bildes

  /**
   * Zeichnet ein Bild. o: { cam, env, dt, cast, solid, water, blend, dense, box: [x0,z0,x1,z1] der Karte,
   *   out: { f, w, h } Ziel statt Leinwand, alpha: durchsichtiger Hintergrund, clear: [r,g,b], cut: Schnitt, kein Bild davor }
   */
  function frame(o) {
    if (!gl || gl.isContextLost()) return;
    if (GL.blind && !o.out) return void (now += o.dt || 0);
    const cam = o.cam,
      env = o.env,
      k = Q.scale * dyn,
      w = o.out ? o.out.w : Math.max(16, Math.round(W * k)),
      h = o.out ? o.out.h : Math.max(16, Math.round(H * k));
    now += o.dt || 0;
    clockGpu(!o.out);
    mistStep(o.dt || 0);
    const R = targets(w, h, !!o.alpha),
      deep = !!R.mid,
      SM = shadowMap(),
      // Sparstufe: Schatten entstehen nur in jedem zweiten Bild neu, dazwischen gelten Karte und Sonnenkamera des vorigen
      still = Q.lazy && !o.out && !o.cut && sunny && sunny.SM == SM && !sunny.again,
      { A, B, two } = still ? sunny : suns(cam, env, o),
      near = two ? A : B;
    sunny = o.out ? null : { SM, A, B, two, again: still };
    putEnv(cam, env, { LP: near.m, LQ: two ? B.m : null, w, h, shd: [near.st, B.st, 1.5, 1 / Q.shadow] });
    lamps = [];
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    bind(0, NOISE);
    bind(1, (WAVE && WAVE()) || CALM);
    bind(3, mist.t || BLACK);
    bind(4, over.t || BLACK);
    bind(5, over.e || BLACK);
    bind(8, BLACK);
    bind(17, BLACK);
    bind(18, BLACK);
    Mats.bind();
    surround(env, !!o.out);
    if (Q.shadow && !still) {
      bind(2, null, "array");
      bind(16, null, "array");
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.6, 3);
      gl.viewport(0, 0, SM.n, SM.n);
      for (const [i, C] of (two ? [A, B] : [B]).entries()) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, SM.f[i]);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        putVP(C.m);
        pass = "cast";
        GL.casc = i;
        o.cast && o.cast();
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      putVP(cam.vp);
    }
    bind(2, SM.t, "array");
    if (Q.tier > 2) {
      if (!RAW) {
        RAW = gl.createSampler();
        gl.samplerParameteri(RAW, gl.TEXTURE_COMPARE_MODE, gl.NONE);
        for (const x of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.samplerParameteri(RAW, x, gl.NEAREST);
        for (const x of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.samplerParameteri(RAW, x, gl.CLAMP_TO_EDGE);
      }
      bind(16, SM.t, "array");
      gl.bindSampler(16, RAW);
    }
    const main = R.ms || R.col.f,
      open = () => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, main);
        gl.viewport(0, 0, w, h);
      };
    open();
    const cc = o.clear || env.fog;
    gl.clearColor(cc[0], cc[1], cc[2], o.alpha ? 0 : 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (deep && Q.pre) {
      // Erst die Tiefe: Sie ergibt die Verdeckung, und danach wird jeder Bildpunkt nur noch einmal beleuchtet
      gl.colorMask(false, false, false, false);
      pass = "depth";
      o.solid && o.solid();
      gl.colorMask(true, true, true, true);
      resolve(R, R.mid, gl.DEPTH_BUFFER_BIT);
      occlude(R, cam, env);
      bind(8, R.occ.t);
      bind(18, BLACK);
      reads(1, 0);
      open();
    }
    pass = "solid";
    o.solid && o.solid();
    bind(8, BLACK);
    reads(0, 0);
    if (deep && Q.scene) {
      resolve(R, R.mid, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      bind(17, R.mid.t);
      bind(18, R.mid.d);
      reads(0, 1);
      open();
    }
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    pass = "water";
    o.water && o.water();
    gl.depthMask(false);
    pass = "blend";
    o.blend && o.blend();
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    pass = "";
    const depth = !o.alpha && Post.deep();
    if (R.ms) {
      resolve(R, R.col, gl.COLOR_BUFFER_BIT | (depth ? gl.DEPTH_BUFFER_BIT : 0));
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    }
    if (depth && o.dense) {
      // Dichter Rauch steht jetzt auch in der Tiefe: Sonst hielten die Unschärfen ihn für den Wald dahinter
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.col.f);
      gl.viewport(0, 0, w, h);
      gl.colorMask(false, false, false, false);
      pass = "dense";
      o.dense();
      pass = "";
      gl.colorMask(true, true, true, true);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(vaoFull);
    bind(17, BLACK);
    bind(18, depth ? R.dep : BLACK);
    reads(0, depth ? 1 : 0);
    Post.run({ R, cam, env, w, h, out: o.out, alpha: !!o.alpha, prev: o.out || o.cut ? null : last });
    if (!o.out) last = cam.vp;
    gl.bindVertexArray(null);
    if (Q.tier > 2) gl.bindSampler(16, null);
    clockGpu(false);
  }
  let last = null; // Kamera des vorigen Bildes, für die Bewegungsunschärfe

  // ---------- Stoppuhr der Grafikkarte ----------
  const watch = { x: null, q: [], on: null, ms: 0, n: 0, old: 0 };
  /** Von vorn messen, weil sich die Arbeit gerade geändert hat: Was noch unterwegs ist, gehört zum alten Bild. */
  const rewind = () => ((watch.ms = 0), (watch.old = watch.q.length + (watch.on ? 1 : 0)));
  /** Misst jedes vierte Bild, wie lange die Karte daran rechnet; GL.gpu nennt den gleitenden Mittelwert in ms (0: unbekannt). */
  function clockGpu(start) {
    const X = watch.x;
    if (!X) return;
    if (!start) {
      if (watch.on) gl.endQuery(X.TIME_ELAPSED_EXT), watch.q.push(watch.on);
      watch.on = null;
      return;
    }
    while (watch.q.length && gl.getQueryParameter(watch.q[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = watch.q.shift(),
        ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q);
      if (watch.old) watch.old--;
      else if (!gl.getParameter(X.GPU_DISJOINT_EXT) && ms > 0 && ms < 1000) watch.ms += (ms - watch.ms) * (watch.ms ? 0.15 : 1);
    }
    if (watch.n++ % 4 || watch.q.length > 6 || !GL.timing) return;
    watch.on = gl.createQuery();
    gl.beginQuery(X.TIME_ELAPSED_EXT, watch.on);
  }

  /** Rechnet ein kleines Bild in eine eigene 2D-Leinwand (z. B. Einheitenbilder), Hintergrund durchsichtig. */
  function snap(w, h, o) {
    const q = Q,
      out = target(w, h, "rgba8"),
      old = T;
    Mats.ready(); // nie mit halbfertigen Werkstoffen
    T = {};
    Q = { ...Q, msaa: 4, scale: 1, bloom: 3, casc: Q.casc, pre: 0, scene: 0 };
    try {
      frame({ ...o, out, alpha: o.alpha !== false, dt: 0 });
      const a = new Uint8Array(w * h * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.f);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
      const c = document.createElement("canvas"),
        x = c.getContext("2d");
      c.width = w;
      c.height = h;
      const d = x.createImageData(w, h);
      // Zeilen umdrehen, vormultipliziertes Alpha zurückrechnen
      for (let y = 0; y < h; y++)
        for (let i = 0; i < w; i++) {
          const s = ((h - 1 - y) * w + i) * 4,
            t = (y * w + i) * 4,
            k = a[s + 3] ? 255 / a[s + 3] : 0;
          d.data[t] = a[s] * k;
          d.data[t + 1] = a[s + 1] * k;
          d.data[t + 2] = a[s + 2] * k;
          d.data[t + 3] = a[s + 3];
        }
      x.putImageData(d, 0, 0);
      return c;
    } finally {
      drop(T);
      drop({ tx: [out.t], fb: [out.f] });
      T = old;
      Q = q;
      if (EC) EC.sig = null; // das Umgebungsbild gehörte zum kleinen Bild
    }
  }

  // ---------- Start ----------
  let NOISE = null,
    WAVE = null, // rechnet den Seegang des Bilds und gibt die Wellenkarte zurück (sea.js)
    CALM = null, // stille See, solange es keine gibt
    BLACK = null;
  /** Bildpunkte je CSS-Punkt, mit denen ein Fenster dieser Größe in der Stufe l gezeichnet wird. */
  const dots = (l, w, h, dpr) => Math.max(0.6, Math.min(dpr, LV[l].tier ? 2 : 1, Math.sqrt(LV[l].px / (w * h))));
  /** Was der Browser über das Gerät verrät, für Pace.guess. */
  function device() {
    const w = innerWidth || 1,
      h = innerHeight || 1,
      dpr = devicePixelRatio || 1,
      touch = navigator.maxTouchPoints > 0 && matchMedia("(pointer: coarse)").matches;
    return {
      card: GL.card,
      px: Object.keys(LV).map((l) => w * h * dots(l, w, h, dpr) ** 2),
      dpr,
      mem: navigator.deviceMemory,
      cores: navigator.hardwareConcurrency,
      touch,
    };
  }
  /** Stufe und Bildgröße { l, d }, mit denen es auf einer unbekannten Grafikkarte losgeht. */
  const guess = () => (typeof Pace == "undefined" ? { l: "high", d: 1 } : Pace.guess(device()));
  let less = 0, // Sparstufe 0 … 2, wenn der Prozessor bremst
    tight = false; // wenig Speicher: kleinere Karten
  /** Haushalt der Stufe l auf diesem Gerät. */
  function budget(l) {
    const q = { ...LV[l] };
    if (tight) Object.assign(q, { mats: Math.min(q.mats, 256), shadow: Math.min(q.shadow, 2048) });
    // Jede Schattenstufe und der Tiefendurchlauf schicken alle Netze noch einmal zur Karte
    if (less) Object.assign(q, { casc: 1, lazy: 1, parts: q.parts * 0.6 });
    if (less > 1) Object.assign(q, { pre: 0, detail: q.detail * 0.5, grass: q.grass * 0.5 });
    return q;
  }
  /** Richtet WebGL2 auf der Leinwand ein. false, wenn es nicht verfügbar ist. fit gibt der Leinwand ihre Größe, solange der
      Treiber noch nichts zu tun hat; später müsste das warten, bis er alle Programme angenommen hat. */
  function init(canvas, level = "auto", fit) {
    cv = canvas;
    try {
      gl = cv.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "high-performance",
        preserveDrawingBuffer: false,
      });
    } catch (x) {
      gl = null;
    }
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info"),
      name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    GL.card = name;
    lean = !!gl.getExtension("EXT_color_buffer_float");
    hdr = lean || !!gl.getExtension("EXT_color_buffer_half_float");
    gl.getExtension("OES_texture_float_linear");
    const { mem = 8, touch } = device();
    tight = mem <= 2 || (touch && (mem <= 4 || Math.min(screen.width, screen.height) < 600));
    if (level == "auto") level = GL.auto ? GL.auto() : guess().l;
    GL.level = LV[level] ? level : "high";
    Q = budget(GL.level);
    fine();
    cv.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      GL.lost = true;
    });
    cv.addEventListener("webglcontextrestored", () => {
      GL.lost = false;
      over.t = over.e = mist.t = null;
      T = {};
      SH = RAW = EC = last = sunny = null;
      Object.assign(watch, { x: null, q: [], on: null, old: 0 });
      setup();
      if (GL.onback) GL.onback();
    });
    if (fit) fit();
    setup();
    return true;
  }
  function setup() {
    // Erweiterungen alle vorweg: Jede neue fragt beim Treiber nach, und der hat gleich lange zu tun
    const X = "EXT_color_buffer_float EXT_color_buffer_half_float OES_texture_float_linear EXT_texture_filter_anisotropic KHR_parallel_shader_compile";
    for (const x of X.split(" ")) gl.getExtension(x);
    watch.x = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    // Dann die Programme: Der Treiber übersetzt sie nebenher, während hier und in den Modellen gerechnet wird
    progs.forEach((p) => ((p.v = {}), (p.on = null)));
    brew(Q.tier).forEach((p) => kick(p));
    ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, E.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
    vaoFull = gl.createVertexArray();
    NOISE = tex({ w: 256, h: 256, data: noiseData(), repeat: 1, mip: 1 });
    CALM = tex({ w: 1, h: 1, data: new Uint8Array([128, 128, 128, 51]) });
    BLACK = tex({ w: 1, h: 1, data: new Uint8Array([0, 0, 0, 0]) });
    bind(6, BLACK);
    keep.forEach((f) => f());
  }
  /** Programme, die ein Bild der Stufe tier braucht: zuerst, womit beim Start gebacken wird, dann die längsten, sonst warten am
      Ende alle auf einen Nachzügler. */
  function brew(tier) {
    const { pre } = Object.values(LV).find((l) => l.tier == tier),
      n = (p) => (p.name == BAKE ? 1e9 : p.fs.length);
    return progs.filter((p) => !p.z || pre).sort((a, b) => n(b) - n(a));
  }
  const BAKE = "fx-atlas",
    nap = (ms) => new Promise((r) => setTimeout(r, ms));
  /** Fertig übersetzt? Fragt nur nach, ohne zu warten; kann der Browser das nicht, gilt alles als fertig. */
  function ripe(p, tier) {
    const x = gl.getExtension("KHR_parallel_shader_compile"),
      v = p.v[tier];
    return !x || !v || !!v.u || gl.isContextLost() || gl.getProgramParameter(v.id, x.COMPLETION_STATUS_KHR);
  }
  /** Alle Programme der Stufe tier übersetzen. Erst werden sie gemeinsam aufgegeben, dann eins nach dem anderen abgeholt:
      So arbeitet der Treiber auf allen Kernen. Nach je ms Rechenzeit kommt der Browser dran, damit sich das Bild weiterbewegt. */
  async function warm(tick, tier = Q.tier, ms = 12) {
    const todo = brew(tier),
      done = (p) => p.v[tier] && p.v[tier].u;
    let t = performance.now();
    const air = async (w = 0) => {
      if (!w && performance.now() - t < ms) return;
      await nap(w || (ms < 12 ? 8 : 0));
      t = performance.now();
    };
    for (const p of todo) kick(p, tier), await air();
    for (let l = todo.filter((p) => !done(p)); l.length && !gl.isContextLost(); ) {
      const go = l.filter((p) => ripe(p, tier));
      for (const p of go) {
        if (gl.isContextLost()) break;
        build(p, tier);
        await air();
      }
      l = l.filter((p) => !done(p));
      tick && tick(1 - l.length / todo.length);
      await air(go.length ? 0 : 12);
    }
    tick && tick(1);
  }
  /** Fx.init() backt mit einem Programm: wartet, bis es übersetzt ist, ohne den Browser anzuhalten. */
  async function oven() {
    const p = progs.find((p) => p.name == BAKE);
    while (p && !ripe(p, Q.tier)) await nap(6);
  }
  /** Wartet, bis die Grafikkarte alles Aufgetragene erledigt hat, und prüft dann, welche Zwischenbilder sie kann. Im ersten Bild
      käme jede Antwort erst nach allem, was noch unterwegs ist, und solange stünde die Seite still. */
  async function idle() {
    const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    for (let i = 0; s && i < 300 && !gl.isContextLost() && gl.getSyncParameter(s, gl.SYNC_STATUS) != gl.SIGNALED; i++) await nap(6);
    gl.deleteSync(s);
    for (const f of ["rgba16f", "rgb11f", "rg8", "rgba8"]) {
      const t = target(4, 4, f);
      drop({ tx: [t.t], fb: [t.f] });
    }
  }
  /** Größe der Leinwand in CSS-Punkten; dpr = Bildpunkte je CSS-Punkt. */
  function size(w, h, dpr = 1) {
    W = Math.max(1, Math.round(w * dpr));
    H = Math.max(1, Math.round(h * dpr));
    if (cv.width != W || cv.height != H) {
      cv.width = W;
      cv.height = H;
    }
  }
  let shifting = null, // { l, p }: Stufe, die gerade nebenher übersetzt wird
    later = 0;
  /** Güte sofort umstellen. Fehlende Programme übersetzt der nächste Aufruf, das kann stocken; shift() vermeidet das. */
  function level(l) {
    if (!LV[l]) return;
    shifting = null;
    GL.level = l;
    Q = budget(l);
    fine();
    if (EC) EC.sig = null;
    rewind();
    clearTimeout(later);
    later = setTimeout(trim, 15000);
    if (GL.onlevel) GL.onlevel(l);
  }
  /** Gibt die Programme der anderen Stufen frei. Erst eine Weile nach dem Wechsel: Bewährt er sich nicht, geht es gleich zurück. */
  function trim() {
    if (!gl || gl.isContextLost()) return;
    const on = [Q.tier, shifting && LV[shifting.l].tier];
    for (const p of progs)
      for (const t in p.v)
        if (!on.includes(+t)) {
          const { id, job } = p.v[t];
          if (job) gl.deleteShader(job.v), gl.deleteShader(job.f);
          gl.deleteProgram(id);
          delete p.v[t];
        }
  }
  /** Rundungen der Modelle, die ab jetzt entstehen. */
  const fine = () => typeof Shape != "undefined" && (Shape.fine = Q.fine);
  /** Güte ohne Ruckeln umstellen: übersetzt die Programme nebenher, wartet auf calm() und schaltet dann um. Ein späterer
      Wunsch geht vor. */
  function shift(l, calm) {
    if (!LV[l] || !gl) return Promise.resolve();
    if (shifting && shifting.l == l) return shifting.p;
    const s = (shifting = { l });
    return (s.p = warm(null, LV[l].tier, 3)
      .then(calm)
      .then(() => {
        if (shifting != s) return;
        shifting = null;
        if (!gl.isContextLost()) level(l);
      }));
  }

  const GL = {
    M4,
    V3,
    LV,
    init,
    warm,
    oven,
    idle,
    size,
    setLevel: level,
    shift,
    trim,
    guess,
    device,
    dots,
    prog,
    tex,
    bind,
    target,
    mesh,
    batch,
    areas,
    sight,
    crowd,
    look,
    project,
    ray,
    day: Sky.day,
    mixEnv: Sky.mix,
    lamp,
    frame,
    snap,
    card: "",
    level: "high",
    casc: 0, // Schattenstufe, die gerade gezeichnet wird: 0 nah, 1 fern
    timing: true, // Stoppuhr der Grafikkarte an
    lost: false,
    blind: false, // Bilder nur mitzählen, nicht zeichnen: So zeigt sich, wie schnell der Bildschirm ist, siehe pace.js
    auto: null, // nennt die Stufe, mit der es bei „auto“ losgeht; sonst entscheidet guess()
    onback: null,
    onlevel: null,
    /** Funktion, die GL-Dinge anlegt: läuft sofort (falls bereit) und nach jedem Kontextverlust. */
    keep(f) {
      keep.push(f);
      if (gl) f();
    },
    get gl() {
      return gl;
    },
    /** Alle Programme, für Prüfungen: build(p, tier) übersetzt eines und wirft bei Fehlern. */
    progs,
    build,
    get q() {
      return Q;
    },
    get pass() {
      return pass;
    },
    get time() {
      return now;
    },
    get gpu() {
      return watch.ms;
    },
    /** Hier meldet sea.js die Funktion an, die zu Beginn jedes Bilds die Wellenkarte tWave liefert. */
    set wave(f) {
      WAVE = f;
    },
    /** Anteil der Bildgröße 0,4 … 1; die Automatik senkt ihn, bevor sie eine Gütestufe aufgibt. */
    get dyn() {
      return dyn;
    },
    set dyn(v) {
      const d = Math.max(0.4, Math.min(1, v));
      if (d != dyn) (dyn = d), rewind();
    },
    /** Sparstufe 0 … 2: weniger Durchläufe und Beiwerk, wenn der Prozessor nicht nachkommt. */
    get less() {
      return less;
    },
    set less(c) {
      if (less == c) return;
      less = c;
      if (gl) (Q = budget(GL.level)), rewind();
    },
    /** Dreieck über das ganze Bild, für Nachbearbeitung und Backen (Programm muss gebunden sein). */
    quad() {
      gl.bindVertexArray(vaoFull);
      quad();
    },
    FULL,
    get w() {
      return W;
    },
    get h() {
      return H;
    },
  };
  return GL;
})();
