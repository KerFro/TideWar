// Alle Zahlen des Spiels. Hier wird ausbalanciert – die Logik dazu steht in rules.js und sim.js.

// ---------- Einheiten ----------
// Kürzel, Name, Kosten, Verteidigung, Bewegung, Reichweite (min-max), Klasse,
// Angriff gegen Infanterie/Fahrzeuge/Panzer/Helis/Jets/Schiffe/U-Boote (hex: a = 10, b = 11),
// Sicht, Fortbewegung, Merkmale
//   cap = erobert Gebäude · fix = repariert Nachbarn · det=n = Sonar · carry=nX = trägt n Einheiten
//   (i Infanterie, l alles an Land) · ind = indirektes Feuer · ag = Flugabwehr (Boden nur Nahkampf)
//   big = belegt zwei Felder · hp=n = mehr Lebenspunkte · off = nicht baubar
const CLS = {
  i: "infantry",
  v: "vehicles",
  p: "tanks",
  h: "choppers",
  j: "jets",
  s: "ships",
  u: "subs",
};
const UN = {};
`T,Trooper,100,2,3,1,i,53110,3,foot,cap
Z,Anti-tank team,200,2,2,1,i,37a00,3,foot,cap
E,Engineer,180,2,3,1,i,32100,3,foot,cap fix
r,Tide Ranger,240,2,4,1,i,6431020,4,swim,cap
R,Recon,150,2,6,1,v,74100,5,wheel,
G,APC,160,3,6,0,v,0,3,wheel,carry=2i
L,Light tank,200,3,5,1,p,78400,3,track,
K,Tank,300,4,4,1,p,78700,3,track,
M,Heavy tank,450,6,3,1,p,8a900,3,track,
J,Tank destroyer,300,3,4,1,p,26b00,3,track,
s,Skimmer,330,3,5,1,v,6750050,3,hover,
F,Flak tank,250,3,4,2,v,84184,3,track,ag
S,SAM battery,280,2,3,3,v,1119a,4,wheel,ag
A,Artillery,300,1,2,3,v,9860050,2,track,ind
W,Rocket launcher,350,1,2,2-5,v,a960050,2,wheel,ind
B,Mobile bridge,150,2,3,0,v,0,2,track,bridge
b,Behemoth,1200,7,2,3,p,9a95070,3,track,big ind hp=20
H,Chopper,350,2,5,1,h,6786043,4,air,
U,Skylifter,240,2,6,0,h,0,3,air,carry=2i
O,Spotter drone,120,1,7,0,h,0,6,air,spot
I,Fighter,400,3,8,1,j,00099,5,air,
X,Bomber,500,2,6,1,j,89a00a0,3,air,
P,Patrol boat,200,2,6,1,s,5524060,4,sea,det=2
N,Pioneer ship,220,2,5,1,s,1100010,3,sea,pio
C,Landing ship,280,3,5,0,s,0,3,sea,carry=2l
D,Corvette,350,3,5,2,s,000665b,4,sea,det=3
Q,Hunter sub,400,3,4,1,u,00000b6,3,sub,
Y,Battleship,700,6,3,4,s,99900a0,4,sea,big ind
V,Carrier,800,5,3,3,s,0004420,5,sea,big
m,Militia,60,1,3,1,i,42000,3,foot,cap off
u,Bunker,300,6,0,2,v,8740050,3,none,off
k,Leviathan,900,4,4,2,s,6775099,4,deep,off hp=24`
  .split("\n")
  .forEach((l) => {
    const [k, n, c, d, mv, r, cl, at, vis, mc, fl] = l.split(","),
      f = Object.fromEntries(
        fl
          .split(" ")
          .filter(Boolean)
          .map((x) => (x.includes("=") ? x.split("=") : [x, 1])),
      ),
      [r0, r1] = r.includes("-") ? r.split("-") : [1, r];
    UN[k] = {
      n,
      c: +c, // Kosten
      d: +d, // Verteidigung
      mv: +mv, // Bewegung
      r: +r1, // Reichweite
      mr: +r0, // Mindestreichweite
      cl, // Klasse (Schlüssel in CLS)
      at: [...at.padEnd(7, "0")].map((x) => parseInt(x, 16)),
      vis: +vis, // Sichtweite (nur mit Nebel des Krieges wichtig)
      mc, // Fortbewegung, siehe MC
      fly: "hj".includes(cl),
      sea: "su".includes(cl),
      land: "ivp".includes(cl),
      foot: cl == "i",
      hp: +(f.hp || 10),
      cap: !!f.cap,
      fix: !!f.fix,
      pio: !!f.pio,
      spot: !!f.spot,
      bridge: !!f.bridge,
      ind: !!f.ind,
      ag: !!f.ag,
      big: !!f.big,
      off: !!f.off,
      det: +(f.det || 0),
      carry: f.carry ? { n: +f.carry[0], cl: f.carry[1] } : null,
      armed: /[1-9a-f]/.test(at),
    };
  });
/** Angriffswert der Einheit a gegen die Einheit d (0 = kann nicht angreifen). */
const AT = (a, d) => UN[a].at["ivphjsu".indexOf(UN[d].cl)] || 0;

// ---------- Gelände ----------
// Bewegungskosten je Fortbewegungsart, 99 = unpassierbar. "s" (Watt) entsteht nur bei Ebbe.
const TR = {
  ".": { n: "Plains", d: 0 },
  f: { n: "Forest", d: 2 },
  m: { n: "Mountains", d: 4 },
  b: { n: "Beach", d: 0 },
  s: { n: "Tidal flats", d: 0 },
  c: { n: "City", d: 2, inc: 100 },
  F: { n: "Factory", d: 2, inc: 60 },
  A: { n: "Airfield", d: 1, inc: 60 },
  P: { n: "Harbour", d: 2, inc: 60 },
  H: { n: "Headquarters", d: 3, inc: 100 },
  L: { n: "Radar station", d: 2, inc: 40 },
  R: { n: "Ruins", d: 2 },
  O: { n: "Oil rig", d: 0, inc: 100 },
  "~": { n: "Shallow water", d: 0 },
  d: { n: "Deep water", d: 0 },
};
const MC = (() => {
  const land = (f, m, b, s) => ({ ".": 1, f, m, b, s, c: 1, F: 1, A: 1, P: 1, H: 1, L: 1, R: 1 });
  return {
    foot: land(2, 3, 1, 1),
    swim: { ...land(2, 3, 1, 1), "~": 2 },
    wheel: land(2, 3, 2, 2),
    track: land(2, 3, 1, 2),
    hover: { ...land(3, 99, 1, 1), "~": 1 },
    sea: { "~": 1, d: 1, P: 1 },
    sub: { d: 1 }, // bei Flut auch flaches Wasser
    deep: { d: 1, "~": 1 },
    none: {},
  };
})();
const ROAD = 0.5; // Kosten je Straßenfeld für Fahrzeuge
const PROP = "cFAPHLO"; // eroberbar
const WETS = "~dO";
// Was wo gebaut wird
const YARD = {
  F: (u) => u.land,
  A: (u) => u.fly,
  P: (u) => u.sea,
};
/** Besondere Bauten: Aussehen und Name eines Feldes (t.look); die Regeln bleiben die seines Geländes. */
const LOOK = {
  lighthouse: { n: "Lighthouse" },
  gatehouse: { n: "Gatehouse" },
};

// ---------- Gezeiten ----------
// [Pegel, Runden]. Alle Längen sind gerade, damit beide Seiten gleich oft ziehen.
//  -1 Ebbe: Watt fällt trocken, Schiffe laufen auf · 0 normal · +1 Flut: Strände stehen unter Wasser
const TIDES = {
  intro: [[0, 2]], // kurz: Wer als Zweiter zieht, käme sonst bei jeder Ebbe zu spät über das Watt
  loop: [
    [-1, 4],
    [0, 2],
    [1, 4],
    [0, 2],
  ],
};
const TIDEN = { "-1": "Low tide", 0: "Mid tide", 1: "High tide" };
const FLOOD = 3; // Schaden je eigener Zugrunde im Wasser
const SIGNAL = 2; // Domination: Punkte je Radarstation, immer wenn beide Seiten gezogen haben

// ---------- Wetter ----------
// vis: Sicht · air/sea/land/ind: Zu- und Abschläge für diese Einheiten
const WX = {
  clear: { n: "Clear skies", d: "No effect." },
  rain: { n: "Rain", d: "Vision -1. Aircraft -10% attack.", vis: -1, air: { atk: -0.1 } },
  storm: {
    n: "Storm",
    d: "Vision -1. Aircraft -2 move, -20% attack. Ships -1 move.",
    vis: -1,
    air: { mv: -2, atk: -0.2 },
    sea: { mv: -1 },
  },
  fog: { n: "Sea fog", d: "Vision -2. Indirect fire -1 range.", vis: -2, ind: { rng: -1 } },
  snow: { n: "Snowfall", d: "Vision -1. Land units -1 move.", vis: -1, land: { mv: -1 } },
  dust: { n: "Sandstorm", d: "Vision -2. Aircraft -2 move.", vis: -2, air: { mv: -2 } },
};
// Landschaften und ihr Wetter (Gewichte)
const BIOME = {
  temperate: { n: "Temperate", wx: { clear: 6, rain: 3, storm: 1.5, fog: 1.5 } },
  tropic: { n: "Tropical", wx: { clear: 5, rain: 3, storm: 3, fog: 0.5 } },
  desert: { n: "Desert", wx: { clear: 7, dust: 3 } },
  arctic: { n: "Arctic", wx: { clear: 4, snow: 4, fog: 2, storm: 1 } },
  volcanic: { n: "Volcanic", wx: { clear: 5, fog: 2, storm: 2, dust: 1 } },
};

// ---------- Tageszeit ----------
const DAY = 16; // Runden pro Tag
const NIGHT = [10, 14]; // Runde im Tag (ab 0): von einschließlich, bis ausschließlich

// ---------- Kommandeure ----------
// pas: dauerhafte Zu-/Abschläge { c: Gruppe, s: Wert, v: Betrag }
//   Gruppen: all land foot armor sea air ind direct · Werte: atk def mv rng vis dig cost cap
// pw: drei Befehle { n, c: Kosten in Kommandopunkten, role: "M" Zug / "A" Angriff / "*", aim: Zielfeld nötig,
//   r: Radius, d: Beschreibung, fx: Wirkungen (siehe Sim.power) }
const CO = {
  holt: {
    n: "Maren Holt",
    rank: "Admiral",
    t: "The Tidecaller",
    f: 1,
    bio: "Raised on a lighthouse that no longer stands. She reads the sea better than any chart.",
    pd: "Ships +10% attack and +1 move.",
    pas: [
      { c: "sea", s: "atk", v: 0.1 },
      { c: "sea", s: "mv", v: 1 },
    ],
    pw: [
      {
        n: "Ebb Call",
        c: 3,
        role: "*",
        d: "The sea retreats: low tide for this round and the next.",
        fx: [{ t: "tide", v: -1, n: 2 }],
      },
      {
        n: "Broadside",
        c: 6,
        role: "A",
        d: "Ships +60% attack this round, everyone else +15% attack.",
        fx: [
          { t: "buff", c: "sea", s: "atk", v: 0.6, n: 1 },
          { t: "buff", c: "land", s: "atk", v: 0.15, n: 1 },
          { t: "buff", c: "air", s: "atk", v: 0.15, n: 1 },
        ],
      },
      {
        n: "Spring Tide",
        c: 7,
        role: "*",
        d: "High tide for 4 rounds. Enemy land units on low ground take 8 damage.",
        fx: [
          { t: "tide", v: 1, n: 4 },
          { t: "wave", n: 8 },
        ],
      },
    ],
  },
  okoro: {
    n: "Amara Okoro",
    rank: "Colonel",
    t: "The Anvil",
    f: 1,
    bio: "Held the Saltgate for nineteen days with engineers, cooks and one working gun.",
    pd: "Infantry +1 defence, digs in one level deeper. Captures pay 50.",
    pas: [
      { c: "foot", s: "def", v: 1 },
      { c: "foot", s: "dig", v: 1 },
      { c: "foot", s: "cap", v: 50 },
    ],
    pw: [
      {
        n: "Field Hospital",
        c: 4,
        role: "*",
        d: "All own land units recover 1 HP.",
        fx: [{ t: "heal", c: "land", n: 1 }],
      },
      {
        n: "Hold the Line",
        c: 6,
        role: "M",
        d: "All own units +3 defence this round.",
        fx: [{ t: "buff", c: "all", s: "def", v: 3, n: 1 }],
      },
      {
        n: "People's Army",
        c: 8,
        role: "M",
        d: "Militia rises in every free city you own (up to 6).",
        fx: [{ t: "rise", k: "m", n: 6 }],
      },
    ],
  },
  reyes: {
    n: "Juno Reyes",
    rank: "Captain",
    t: "Kestrel",
    f: 1,
    bio: "Grounded twice for flying under bridges. Promoted once for the same thing.",
    pd: "Aircraft cost 5% less and see 1 hex further.",
    pas: [
      { c: "air", s: "cost", v: -0.05 },
      { c: "air", s: "vis", v: 1 },
    ],
    pw: [
      {
        n: "Eyes in the Sky",
        c: 3,
        role: "*",
        d: "Reveals the whole map for 2 rounds, submarines included. Your units +10% attack meanwhile.",
        fx: [
          { t: "reveal", n: 2 },
          { t: "buff", c: "all", s: "atk", v: 0.1, n: 2 },
        ],
      },
      {
        n: "Tailwind",
        c: 7,
        role: "M",
        d: "Aircraft +2 move, all other units +1 move this round.",
        fx: [
          { t: "buff", c: "air", s: "mv", v: 2, n: 1 },
          { t: "buff", c: "land", s: "mv", v: 1, n: 1 },
          { t: "buff", c: "sea", s: "mv", v: 1, n: 1 },
        ],
      },
      {
        n: "Thunder Run",
        c: 9,
        role: "A",
        aim: 1,
        r: 1,
        d: "Airstrike: 9 damage on the target hex, 5 around it.",
        fx: [{ t: "strike", n: 9, m: 5, r: 1 }],
      },
    ],
  },
  stahl: {
    n: "Viktor Stahl",
    rank: "General",
    t: "Ironclad",
    f: 2,
    bio: "Believes in three things: armour, punctuality, and more armour.",
    pd: "Tanks +10% attack.",
    pas: [{ c: "armor", s: "atk", v: 0.1 }],
    pw: [
      {
        n: "Full Throttle",
        c: 4,
        role: "M",
        d: "Vehicles and tanks +2 move this round and slip past enemy lines.",
        fx: [
          { t: "buff", c: "motor", s: "mv", v: 2, n: 1 },
          { t: "buff", c: "motor", s: "slip", v: 1, n: 1 },
        ],
      },
      {
        n: "Breakthrough",
        c: 6,
        role: "A",
        d: "Tanks +50% attack and ignore cover this round.",
        fx: [
          { t: "buff", c: "armor", s: "atk", v: 0.5, n: 1 },
          { t: "buff", c: "armor", s: "pierce", v: 1, n: 1 },
        ],
      },
      {
        n: "Steel Resolve",
        c: 7,
        role: "*",
        d: "Tanks and vehicles recover 8 HP. All land units gain +3 defence for 2 rounds.",
        fx: [
          { t: "heal", c: "motor", n: 8 },
          { t: "buff", c: "land", s: "def", v: 3, n: 2 },
        ],
      },
    ],
  },
  brandt: {
    n: "Oksana Brandt",
    rank: "Marshal",
    t: "The Metronome",
    f: 2,
    bio: "Counts seconds between flash and thunder. Has never been wrong about either.",
    pd: "Indirect fire +1 range. Direct fire -5% attack.",
    pas: [
      { c: "ind", s: "rng", v: 1 },
      { c: "direct", s: "atk", v: -0.05 },
    ],
    pw: [
      {
        n: "Fire for Effect",
        c: 4,
        role: "A",
        d: "Indirect fire +30% attack this round.",
        fx: [{ t: "buff", c: "ind", s: "atk", v: 0.3, n: 1 }],
      },
      {
        n: "Smoke Screen",
        c: 8,
        role: "M",
        d: "Own units +2 defence, enemy ranged fire -1 range this round.",
        fx: [
          { t: "buff", c: "all", s: "def", v: 2, n: 1 },
          { t: "buff", c: "ranged", s: "rng", v: -1, n: 1, foe: 1 },
        ],
      },
      {
        n: "Rolling Barrage",
        c: 11,
        role: "A",
        aim: 1,
        r: 2,
        d: "3 damage to every enemy within 2 hexes of the target.",
        fx: [{ t: "strike", n: 3, m: 3, r: 2 }],
      },
    ],
  },
  nyx: {
    n: "Selene Nyx",
    rank: "Doctor",
    t: "The Quiet Hand",
    f: 2,
    bio: "Nobody remembers appointing her. Every file that could tell has been misplaced.",
    pd: "Infantry sees 1 hex further. Buildings pay 10% more.",
    pas: [
      { c: "foot", s: "vis", v: 1 },
      { c: "all", s: "inc", v: 0.1 },
    ],
    pw: [
      {
        n: "Black Ledger",
        c: 4,
        role: "*",
        d: "Steals up to 100 from the enemy treasury.",
        fx: [{ t: "steal", n: 100 }],
      },
      {
        n: "Blackout",
        c: 7,
        role: "*",
        aim: 1,
        r: 0,
        d: "The enemy unit on the target hex cannot act this round.",
        fx: [{ t: "stun", r: 0, n: 1 }],
      },
      {
        n: "Defection",
        c: 10,
        role: "*",
        aim: 1,
        r: 0,
        d: "A battered enemy unit (half HP or less) changes sides.",
        fx: [{ t: "defect" }],
      },
    ],
  },
};
const CPMAX = 12;
const CPGAIN = { deal: 0.12, take: 0.16, round: 0.5 }; // je Schadenspunkt / je Runde
const FACTION = {
  1: { n: "Meridian League", s: "Meridian" },
  2: { n: "Cinder Pact", s: "Cinder" },
};

// ---------- Kampf ----------
const HIT = {
  star: 0.08, // Angriff je Stern
  starD: 0.3, // Verteidigung je Stern
  flank: 0.1, // Angriff je weiterem Angreifer am Ziel
  flankMax: 3,
  spot: 0.2, // Drohne am Ziel: Bonus für indirektes Feuer
  aground: 0.25, // aufgelaufene Schiffe nehmen mehr Schaden
  ambush: 0.2, // Hinterhalt
};
const DIG = { foot: 3, other: 2 }; // höchste Schanzstufe
const START = { fund: 500 };

// Rufnamen für Einheiten ab drei Sternen
const CALL = (
  "Lucky Thirteen,Old Faithful,Salt & Iron,Widowmaker,Dawn Patrol,Second Breakfast,Stormcrow,Tin Lizzie," +
  "Mother Goose,Hard Bargain,Low Tide,Paper Tiger,Gravedigger,Sunday Best,Copperhead,Last Orders," +
  "Barnacle Bill,Thunderclap,Black Kettle,Iron Lung,Morning Glory,Nine Lives,Cold Coffee,Undertow," +
  "Highwater,Rusty Nail,Little Wolf,Big Trouble,Night Heron,Half Measure,Sea Biscuit,Final Notice"
).split(",");
