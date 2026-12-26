// Lädt den browserfreien Teil des Spiels in Node. Die Dateien sind klassische Skripte ohne Export;
// sie teilen sich wie im Browser einen Namensraum. Jeder Aufruf von core() liefert einen frischen Kern.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const JS = fileURLToPath(new URL("../../tidewar/js/", import.meta.url));
export const CORE = ["data", "hex", "rules", "map", "sim", "plan", "ai", "campaign"];
const NAMES = (
  "UN,AT,TR,MC,ROAD,PROP,WETS,YARD,LOOK,TIDES,FLOOD,SIGNAL,WX,BIOME,DAY,NIGHT,CO,CPMAX,CPGAIN,HIT,DIG,START,FACTION,CALL," +
  "Hex,Rules,Maps,Sim,Plan,AI,Campaign"
).split(",");

/** Frischer, unabhängiger Kern. extra: weitere Dateien aus tidewar/js ohne Endung, names: deren Namen. */
export function core(extra = [], names = []) {
  const src = [...CORE, ...extra]
    .map((f) => join(JS, f + ".js"))
    .filter((f) => existsSync(f))
    .map((f) => readFileSync(f, "utf8") + "\n//# " + f)
    .join("\n");
  const out = [...NAMES, ...names].map((n) => `${n}: typeof ${n} == "undefined" ? undefined : ${n}`).join(", ");
  return new Function(src + `\nreturn { ${out}, run: (code) => eval(code) };`)();
}

/** Kleiner Zufallsgenerator für Tests, unabhängig vom Spiel. */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Vergleichbarer Stand: nur, was Spieler und Regeln betrifft (ohne Statistik und Zufallszustand). */
export function essence(S) {
  const u = (x) => ({
    id: x.id,
    k: x.k,
    p: x.p,
    c: x.c,
    r: x.r,
    c2: x.c2 ?? null,
    r2: x.r2 ?? null,
    hp: x.hp,
    x: x.x || 0,
    dig: x.dig || 0,
    f: x.f,
    in: x.in ?? null,
    st: x.st || 0,
    nm: x.nm || "",
  });
  return JSON.parse(
    JSON.stringify({
      rd: S.rd,
      mp: S.mp,
      G: S.G.map((t) => [t.t, t.o, t.fl, t.q ? 1 : 0]),
      U: S.U.map(u).sort((a, b) => a.id - b.id),
      fund: S.fund,
      cp: S.cp,
      vp: S.vp,
      rev: S.rev,
      buf: S.buf,
      box: S.box,
      wx: S.wx,
      f: S.tide.f,
      siege: S.siege.map((s) => (s ? s.id : 0)),
      mis: S.mis,
      over: S.over,
      why: S.why,
    }),
  );
}
