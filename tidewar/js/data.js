const TR = {
  ".": [1, 0],
  d: [99, 0],
  O: [99, 0],
  P: [1, 2],
  f: [2, 2],
  m: [3, 4],
  "~": [99, 0],
  c: [1, 2],
  F: [1, 2],
};
const UN = {},
  CLS = { i: "infantry", v: "vehicles", p: "tanks", h: "choppers", j: "jets", s: "ships", u: "subs" };
`T,Trooper,100,2,3,1,i,53110
Z,Anti-tank team,200,2,2,1,i,37a00
E,Engineer,180,2,3,1,i,32100
R,Recon,150,2,6,1,v,74100
L,Light tank,200,3,5,1,p,78400
K,Tank,300,4,4,1,p,78700
M,Heavy tank,450,6,3,1,p,8a900
J,Tank destroyer,300,3,4,1,p,26b00
F,Flak tank,250,3,4,2,v,84184
S,SAM battery,280,2,3,3,v,1119a
A,Artillery,300,1,2,3,v,9860050
W,Rocket launcher,350,1,2,5,v,a960050
B,Mobile bridge,150,2,3,0,v,00000
H,Chopper,350,2,5,1,h,6786043
I,Fighter,400,3,8,1,j,00099
X,Bomber,500,2,6,1,j,89a00a0
P,Patrol boat,200,2,6,1,s,5524060
N,Pioneer ship,220,2,5,1,s,1100010
D,Sub hunter,350,3,5,2,s,000665b
Q,Hunter sub,400,3,4,1,u,00000b6
Y,Battleship,700,6,3,4,s,99900a0
V,Carrier,800,5,3,3,s,0004420`
  .split("\n")
  .forEach((l) => {
    const [k, n, c, d, mv, r, cl, at] = l.split(",");
    UN[k] = {
      n,
      c: +c,
      d: +d,
      mv: +mv,
      r: +r,
      cl,
      at: [...at].map((x) => parseInt(x, 16)),
      fly: "hj".includes(cl),
      sea: "su".includes(cl),
      big: "YV".includes(k),
      cap: cl == "i",
      ag: "SFV".includes(k),
      det: { D: 3, P: 2 }[k],
      mr: k == "W" ? 2 : 1,
    };
  });
const AT = (a, d) => UN[a].at["ivphjsu".indexOf(UN[d].cl)] || 0;
