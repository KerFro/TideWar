function save() {
  if (!G || over || busy || stg != "plan") return;
  const I = (q) => ({ ...q, u: q.u && U.indexOf(q.u), e: q.e && U.indexOf(q.e) });
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        v: 1,
        net: NET,
        lv,
        mode,
        rd,
        mp,
        p,
        rl,
        fund,
        U,
        own: G.map((t) => t.o),
        ord: [ord[1].map(I), ord[2].map(I)],
      }),
    );
  } catch (x) {}
}
function resume(s) {
  NET = s.net || null;
  md = NET ? 2 : s.mode;
  start(s.lv, s.mode);
  ({ rd, mp, p, rl, fund, U } = s);
  G.forEach((t, i) => (t.o = s.own[i]));
  const O = (q) => ({ ...q, u: U[q.u], e: U[q.e] });
  ord = { 1: s.ord[0].map(O), 2: s.ord[1].map(O) };
  FX = [];
  info();
  home();
  if (mode || NET) banner("Round " + rd + ": you plan " + roleTxt());
  else hand("Round " + rd + " – Player " + p + ": plan your " + roleTxt());
}
function note(msg) {
  const o = $("ov");
  o.className = "on";
  o.innerHTML = "<div class=pn><h3></h3><button id=nc>Menu</button></div>";
  o.querySelector("h3").textContent = msg;
  o.onclick = (e) => {
    if (e.target.id == "nc") menu();
  };
}
async function host(i) {
  try {
    const d = await getDb();
    if (!d) return note(NA);
    const id = Date.now().toString(36);
    await d.doc("games/current").set({ id, lv: i });
    NET = { id, me: 1 };
    start(i, 0);
    FX = [];
    banner("You are Blue. Ask the other player to join.");
  } catch (x) {
    note("Could not host: " + x.message);
  }
}
async function join() {
  try {
    const d = await getDb();
    if (!d) return note(NA);
    const s = await d.doc("games/current").get();
    if (!s.exists || !LV[s.data().lv]) return note("Nobody is hosting yet.");
    const { id, lv: i } = s.data();
    NET = { id, me: 2 };
    start(i, 0);
    p = 2;
    rl = p == mp ? "M" : "A";
    home();
    info();
    FX = [];
    banner("You are Red: plan your " + roleTxt());
  } catch (x) {
    note("Could not join: " + x.message);
  }
}
async function submit() {
  const id = gid,
    net = NET,
    back = (m) => {
      if (id == gid) {
        stg = "plan";
        banner(m);
      }
    };
  stg = "wait";
  try {
    const d = await getDb();
    if (!d) return back(NA);
    const ref = (n) => d.doc(`games/${net.id}-${rd}-${n}`),
      mine = ref(net.me);
    if (!(await mine.get()).exists)
      await mine.set({
        o: JSON.stringify(
          ord[net.me].map((q) => ({ ...q, u: q.u && U.indexOf(q.u), e: q.e && U.indexOf(q.e) })),
        ),
      });
    let done = 0,
      stop;
    stop = ref(3 - net.me).onSnapshot(async (s) => {
      if (done || !s.exists) return;
      done = 1;
      setTimeout(() => stop && stop(), 0);
      if (id != gid) return;
      const read = (x) => JSON.parse(x.data().o).map((q) => ({ ...q, u: U[q.u], e: U[q.e] })),
        a = read(await mine.get()),
        b = read(s);
      ord[net.me].forEach((q) => {
        if (q.t == "b") fund[net.me] += UN[q.k].c;
      });
      ord = { [net.me]: a, [3 - net.me]: b };
      for (const n of [1, 2])
        ord[n].forEach((q) => {
          if (q.t == "b") fund[n] -= UN[q.k].c;
        });
      stg = "plan";
      resolve();
    });
  } catch (x) {
    back("Sending failed: " + x.message);
  }
}
