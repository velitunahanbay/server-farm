"use strict";
// Server Farm — gerçekçi bir veri merkezi simülasyonu. 1 tik = 1 saat.

// ---------------- sabitler ----------------
const W = 16, H = 10, TILE = 48;
const SAVE_KEY = "server-farm-v2";
const BASE_DATE = Date.UTC(2027, 0, 1);

const RACK = {
  std: { kw: 6, cost: 6000, liquid: 0, color: "#7d8a9c" },
  hd: { kw: 15, cost: 9500, liquid: 0, color: "#e0a42f" },
  ai: { kw: 40, cost: 28000, liquid: 0.8, color: "#a06cf0" },
};
const FLOOR = {
  crah: { cap: 120, fan: 5, range: 4.2, cost: 65000, air: true, mtbf: 20000, repair: 8 },
  inrow: { cap: 40, fan: 1.5, range: 1.5, cost: 24000, air: true, mtbf: 25000, repair: 6 },
  cdu: { cap: 350, fan: 6, range: 2.5, cost: 140000, air: false, mtbf: 30000, repair: 10 },
};
const PLANT = {
  trafo: { cap: 1125, cost: 110000, mtbf: 60000, repair: 96 },
  gen: { cap: 1000, cost: 450000, mtbf: 40000, repair: 24 },
  ups: { cap: 300, cost: 160000, mtbf: 30000, repair: 12 },
  chiller: { cap: 700, cost: 380000, mtbf: 9000, repair: 36 },
};
const UTIL_TIERS = [{ kva: 1000, cost: 0 }, { kva: 2500, cost: 450000 }, { kva: 5000, cost: 1200000 }, { kva: 10000, cost: 3000000 }];
const UPG = { containment: 180000, economizer: 300000, tes: 120000, ab: 350000 };
const GEN_FUEL = 0.33;        // $/kWh (dizel, 0.25 L/kWh × 1.3 $/L)
const LOAN_RATE = 0.09;
const SEGMENTS = [
  { id: "media", cls: "std", kw: [18, 84], price: 240, sla: 99.9, tier: 1, term: [12, 36], rep: 0, names: ["Pixelhane", "Dalga Yayın", "Kuzgun Oyun", "Ses Akışı"] },
  { id: "ent", cls: "std", kw: [36, 168], price: 260, sla: 99.95, tier: 2, term: [24, 60], rep: 25, names: ["Anadolu Lojistik", "Marmara Sigorta", "Ege Perakende", "Toros Enerji"] },
  { id: "fin", cls: "hd", kw: [60, 240], price: 300, sla: 99.99, tier: 3, term: [36, 84], rep: 45, names: ["Boğaziçi Bank", "Kuvars Ödeme", "Lodos Yatırım", "Çapa Kripto Saklama"] },
  { id: "ai", cls: "ai", kw: [160, 800], price: 220, sla: 99.9, tier: 2, term: [24, 48], rep: 35, names: ["Nöron Labs", "Kapadokya AI", "Derin Model", "Vektör Robotik"] },
  { id: "cloud", cls: "hd", kw: [300, 900], price: 150, sla: 99.99, tier: 3, term: [60, 120], rep: 60, names: ["Nimbus Cloud", "Stratus Bulut", "Altocumulus"] },
];
const TENANT_COLORS = ["#4cc9f0", "#f72585", "#90be6d", "#f9c74f", "#f8961e", "#43aa8b", "#577590", "#ff6b6b", "#b5179e", "#4895ef"];

// ---------------- yardımcılar ----------------
const rnd = n => Math.floor(Math.random() * n);
const rr = (a, b) => a + Math.random() * (b - a);
const pick = a => a[rnd(a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const loc = () => (LANG === "tr" ? "tr-TR" : "en-US");
function money(v) {
  const s = v < 0 ? "−" : "", a = Math.abs(v);
  if (a >= 1e6) return `${s}$${(a / 1e6).toLocaleString(loc(), { maximumFractionDigits: 2, minimumFractionDigits: 2 })}M`;
  if (a >= 1e4) return `${s}$${Math.round(a / 1e3).toLocaleString(loc())}k`;
  return `${s}$${Math.round(a).toLocaleString(loc())}`;
}
function power(kw) {
  return kw >= 1000 ? `${(kw / 1000).toLocaleString(loc(), { maximumFractionDigits: 2, minimumFractionDigits: 2 })} MW` : `${Math.round(kw).toLocaleString(loc())} kW`;
}
const num = (v, d = 0) => v.toLocaleString(loc(), { maximumFractionDigits: d, minimumFractionDigits: d });
const dateOf = tk => new Date(BASE_DATE + tk * 3600e3);
function fmtDate(tk, withHour = true) {
  const d = dateOf(tk);
  const s = d.toLocaleDateString(loc(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return withHour ? `${s} ${String(d.getUTCHours()).padStart(2, "0")}:00` : s;
}

// ---------------- durum ----------------
let S;
function newState() {
  const plantUnit = () => ({ fail: 0 });
  return {
    tick: 0, cash: 3500000, debt: 0, rep: 40, seq: 1,
    floor: Array.from({ length: H }, () => Array(W).fill(null)),
    plant: { trafo: [plantUnit()], gen: [plantUnit()], ups: [plantUnit(), plantUnit()], chiller: [plantUnit()] },
    util: 0, upg: { containment: false, economizer: false, tes: false, ab: false }, maint: false,
    contracts: [], offers: [], nextOffer: 24 * 4,
    out: { util: 0, heat: 0, priceMul: 1, priceDays: 0 }, onGen: false, genStarted: 0,
    nextOutage: 24 * rr(40, 120), nextHeat: 24 * rr(120, 200), nextPrice: 24 * rr(200, 400),
    m: { rev: 0, energy: 0, opex: 0, interest: 0, credits: 0 }, lastM: null,
    days: [], pueDays: [], itDays: [], dayAcc: { it: 0, fac: 0, down: 0, tot: 0, n: 0 },
    live: { it: 0, fac: 0, pue: 0, tout: 15, inletAvg: 0, inletMax: 0, mech: 0, upsLoss: 0, chillerP: 0, fans: 0, plantRatio: 1, mechPowered: 1, gridCap: 0, heat: 0, coolCap: 0 },
    negDays: 0, won: false, lost: false, log: [], goalsDone: {}, everContract: false, chillerRestart: false,
  };
}
function cells() { const o = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (S.floor[y][x]) o.push([x, y, S.floor[y][x]]); return o; }
const racks = () => cells().filter(c => c[2].k === "rack");
const coolers = () => cells().filter(c => c[2].k !== "rack");
function log(key, p, cls = "") {
  S.log.unshift({ tk: S.tick, key, p, cls });
  if (S.log.length > 80) S.log.length = 80;
  dirty = true;
}

// ---------------- çevre ----------------
function outsideTemp(tk) {
  const d = dateOf(tk), doy = (tk / 24) % 365, h = d.getUTCHours();
  // İstanbul benzeri iklim: yıllık ort. 15 °C, yaz ~28, kış ~5; gün içi ±4
  return 14.5 + 10 * Math.sin(2 * Math.PI * (doy - 110) / 365) + 4 * Math.sin(2 * Math.PI * (h - 9) / 24) + (S.out.heat > 0 ? 8 : 0);
}
function energyPrice(tk) {
  const h = dateOf(tk).getUTCHours(), yr = tk / 8760;
  const base = h >= 17 && h < 22 ? 0.16 : h >= 6 && h < 17 ? 0.11 : 0.07; // üç zamanlı tarife $/kWh
  return base * Math.pow(1.03, yr) * S.out.priceMul;
}

// ---------------- tasarım ve yedeklilik ----------------
function contractedKW() { return S.contracts.reduce((a, c) => a + c.kw, 0); }
function designIT() { return Math.max(contractedKW(), S.live.it, 1); }
function needN(type) {
  const it = designIT();
  if (type === "ups") return Math.ceil(it / PLANT.ups.cap);
  if (type === "gen") return Math.ceil(it * 1.45 / PLANT.gen.cap);
  if (type === "chiller") return Math.ceil(it * 1.1 / PLANT.chiller.cap);
  if (type === "trafo") return Math.ceil(it * 1.5 / PLANT.trafo.cap);
  return 1;
}
const installed = type => S.plant[type].length;
const working = type => S.plant[type].filter(u => u.fail <= 0).length;
function redundancy(type, useWorking = true) {
  const n = needN(type), have = useWorking ? working(type) : installed(type);
  if (have < n) return { lvl: -1, label: t("red_short") };
  if (have >= 2 * n && n > 0 && have >= 2) return { lvl: 3, label: t("red_2n") };
  if (have > n) return { lvl: have - n >= 1 ? 2 : 1, label: t("red_n1", { k: have - n }) };
  return { lvl: 1, label: t("red_n") };
}
function tierLevel() {
  const r = ty => redundancy(ty, false).lvl;
  if (installed("ups") === 0 || installed("gen") === 0 || r("ups") < 1 || r("gen") < 1 || r("chiller") < 1 || r("trafo") < 1) return 0;
  if (r("ups") < 2 || r("gen") < 2 || r("chiller") < 2) return 1;
  if (!S.upg.ab) return 2;
  if (r("ups") === 3 && r("gen") === 3 && r("chiller") >= 2 && S.upg.tes) return 4;
  return 3;
}
function gridCapKW() {
  return Math.min(UTIL_TIERS[S.util].kva, working("trafo") * PLANT.trafo.cap / 0.9) * 0.9;
}

// ---------------- soğutma dağıtımı ----------------
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
// Her rafın ısısını menzildeki soğutuculara, boş kapasiteye göre paylaştırır (3 tur su doldurma).
function allocate(rackList, coolerList, heatOf, capOf) {
  const links = rackList.map(([rx, ry]) => coolerList.map(([cx, cy, c], j) => dist(rx, ry, cx, cy) <= FLOOR[c.type].range ? j : -1).filter(j => j >= 0));
  let w = rackList.map((_, i) => links[i].map(() => 1));
  let split, load, rho;
  for (let it = 0; it < 4; it++) {
    load = coolerList.map(() => 0);
    split = rackList.map((r, i) => {
      const h = heatOf(r[2]), sw = w[i].reduce((a, b) => a + b, 0) || 1;
      return links[i].map((j, k) => { const s = h * w[i][k] / sw; load[j] += s; return s; });
    });
    rho = coolerList.map((c, j) => (load[j] > 0 ? Math.min(1, capOf(c[2]) / load[j]) : 1));
    w = rackList.map((_, i) => links[i].map(j => clamp(capOf(coolerList[j][2]) / Math.max(load[j], 0.01), 0.02, 20)));
  }
  const cov = rackList.map((r, i) => {
    const h = heatOf(r[2]);
    if (h <= 0) return links[i].length ? 1 : (r[2].lease ? 0 : 1);
    return split[i].reduce((a, s, k) => a + s * rho[links[i][k]], 0) / h;
  });
  coolerList.forEach((c, j) => { c[2].loadKW = Math.min(load[j], capOf(c[2])); c[2].demand = load[j]; });
  return cov;
}

// ---------------- tek saatlik simülasyon ----------------
function tick() {
  S.tick++;
  const tk = S.tick, hour = tk % 24, L = S.live;
  const failMul = S.maint ? 0.5 : 1;

  // olaylar
  if (S.out.util > 0) S.out.util--;
  if (--S.nextOutage <= 0) {
    const h = 1 + rnd(6);
    S.out.util = h; S.nextOutage = 24 * rr(60, 150);
    log("l_outage", { h }, "bad");
  }
  if (S.out.heat > 0 && --S.out.heat === 0) log("l_heatwave_end", null, "good");
  const month = dateOf(tk).getUTCMonth();
  if (--S.nextHeat <= 0) {
    S.nextHeat = 24 * rr(40, 90);
    if (month >= 5 && month <= 8 && S.out.heat === 0) { const d = 3 + rnd(5); S.out.heat = d * 24; log("l_heatwave", { d }, "warn"); }
  }
  if (S.out.priceDays > 0 && tk % 24 === 0 && --S.out.priceDays === 0) S.out.priceMul = 1;
  if (--S.nextPrice <= 0) {
    S.nextPrice = 24 * rr(250, 500);
    const p = 10 + rnd(25); S.out.priceMul = 1 + p / 100; S.out.priceDays = 60 + rnd(90); log("l_price", { p }, "warn");
  }

  // arızalar ve onarımlar
  for (const type in S.plant) {
    for (const u of S.plant[type]) {
      if (u.fail > 0) { if (--u.fail === 0) log("l_fixed", { unit: t("b_" + type) }, "good"); continue; }
      if (type === "gen" && !S.onGen) continue; // jeneratör sadece çalışırken yıpranır
      if (Math.random() < failMul / PLANT[type].mtbf) {
        u.fail = Math.round(PLANT[type].repair * rr(0.6, 1.6));
        S.cash -= PLANT[type].cost * 0.04;
        log("l_fail", { unit: t("b_" + type), h: u.fail }, "bad");
      }
    }
  }
  for (const [, , c] of coolers()) {
    if (c.fail > 0) { if (--c.fail === 0) log("l_fixed", { unit: t("t_" + c.type) }, "good"); continue; }
    if (Math.random() < failMul / FLOOR[c.type].mtbf) {
      c.fail = Math.round(FLOOR[c.type].repair * rr(0.6, 1.6)); S.cash -= FLOOR[c.type].cost * 0.03;
      log("l_fail", { unit: t("t_" + c.type), h: c.fail }, "bad");
    }
  }

  // IT yükü
  const tout = outsideTemp(tk);
  const diurnal = 0.94 + 0.06 * Math.sin(2 * Math.PI * (hour - 14) / 24);
  const R = racks();
  for (const [, , r] of R) {
    const c = r.lease && S.contracts.find(c => c.id === r.lease);
    if (!c) { r.load = 0; r.nom = 0; r.off = false; continue; }
    const monthsIn = (tk - c.start) / 730, ramp = clamp(0.3 + 0.7 * monthsIn / 3, 0.3, 1);
    r.nom = RACK[r.cls].kw * ramp * (r.cls === "ai" ? 0.88 : 0.72) * diurnal * rr(0.97, 1.03);
    r.load = r.off ? 0 : r.nom;
  }

  // salon soğutması
  const contEff = S.upg.containment ? 0.95 : 0.8;
  const mp = S.mechPowered ?? 1;
  const C = coolers();
  const airC = C.filter(([, , c]) => FLOOR[c.type].air), liqC = C.filter(([, , c]) => !FLOOR[c.type].air);
  const avail = c => (c.fail > 0 ? 0 : FLOOR[c.type].cap * mp);
  const airCov = allocate(R, airC, r => (r.nom || 0) * (1 - RACK[r.cls].liquid), c => avail(c) * contEff * S.plantRatioPrev);
  const liqCov = allocate(R, liqC, r => (r.nom || 0) * RACK[r.cls].liquid, c => avail(c) * S.plantRatioPrev);
  const supply = 18 + (1 - S.plantRatioPrev) * 14 + (S.chillerRestart ? 6 : 0);
  let hot = 0, cooled = 0, tsum = 0, tmax = 0, tn = 0;
  R.forEach(([, , r], i) => {
    r.cov = airCov[i]; r.lcov = RACK[r.cls].liquid ? liqCov[i] : 1;
    let target = supply + (S.upg.containment ? 1 : 4) + (1 - r.cov) * 22;
    if (RACK[r.cls].liquid && r.nom > 0) target = Math.max(target, supply + 2 + (1 - r.lcov) * 40);
    r.proj = target;
    if (!r.lease || r.off) target = Math.min(target, supply + 3);
    r.temp = (r.temp ?? 22) + (target - (r.temp ?? 22)) * 0.6;
    if (!r.off && r.temp > 35 && r.lease) { r.off = true; r.offH = 0; hot++; }
    else if (r.off && ++r.offH >= 4 && r.proj < 32) { r.off = false; cooled++; }
    if (r.lease) { tsum += r.temp; tn++; tmax = Math.max(tmax, r.temp); }
  });
  if (hot) log("l_hot", { n: hot }, "bad");
  if (cooled) log("l_cooled", { n: cooled }, "good");
  S.chillerRestart = false;

  // güç ve mekanik yük
  const it = R.reduce((a, [, , r]) => a + (r.off ? 0 : r.load), 0);
  const nUps = working("ups");
  const upsCap = nUps * PLANT.ups.cap;
  const upsLoss = nUps ? it * (1 / 0.955 - 1) + nUps * 4 : 0; // %95,5 verim + modül başına 4 kW boşta kayıp
  const fans = C.reduce((a, [, , c]) => a + (c.fail > 0 ? 0 : FLOOR[c.type].fan * (0.35 + 0.65 * clamp((c.demand || 0) / FLOOR[c.type].cap, 0, 1))), 0);
  const heat = it + fans + upsLoss;
  const chW = working("chiller");
  const chCap = chW * PLANT.chiller.cap * (tout > 35 ? 1 - 0.015 * (tout - 35) : 1);
  const freeFrac = S.upg.economizer ? clamp((18 - tout) / 8, 0, 1) : 0;
  const mechHeat = heat * (1 - freeFrac);
  const cop = clamp(5.6 - 0.12 * (tout - 25), 2.4, 8);
  const chillerP = Math.min(mechHeat, chCap) / cop + (chW ? chW * 6 : 0);
  const pumps = heat * 0.035 + heat * freeFrac * 0.03;
  const misc = 15 + it * 0.01;
  let plantRatio = heat > 0 ? clamp((chCap + heat * freeFrac) / heat, 0, 1) : 1;
  const mech = fans + chillerP + pumps;
  const fac = it + upsLoss + mech + misc;
  const gridCap = gridCapKW();
  if (nUps && upsCap < it && !S.bypassWarned) { log("l_ups_bypass", null, "bad"); S.bypassWarned = true; }
  if (upsCap >= it) S.bypassWarned = false;

  // kaynak seçimi
  let itDownMin = 0, energyCost = 0, mechPowered = 1;
  const price = energyPrice(tk);
  const overload = fac > gridCap;
  const needGen = S.out.util > 0 || overload;
  if (needGen) {
    if (!S.onGen) {
      // geçiş anı: jeneratör start
      if (overload && S.out.util === 0) log("l_overload", { fac: Math.round(fac), cap: Math.round(gridCap) }, "bad");
      S.onGen = true;
      const gens = S.plant.gen.filter(u => u.fail <= 0);
      let ok = 0, bad = 0;
      for (const g of gens) { if (Math.random() < (S.maint ? 0.99 : 0.97)) ok++; else { bad++; g.fail = Math.round(PLANT.gen.repair * rr(0.5, 1.5)); } }
      S.genStarted = ok;
      if (bad) log("l_genfail", { n: bad }, "bad");
      if (ok) log("l_gen_ok", { n: ok, cap: ok * PLANT.gen.cap }, "warn");
      if (upsCap < it && it > 0) { itDownMin = Math.max(itDownMin, 12); log("l_noups", { m: 12 }, "bad"); }
      if (!S.upg.tes && it > 0) { S.chillerRestart = true; log("l_chiller_restart", null, "warn"); }
    }
    const genCap = Math.min(S.genStarted, working("gen")) * PLANT.gen.cap;
    const gridPart = S.out.util > 0 ? 0 : 0; // kesici açık
    const avail = genCap + gridPart;
    if (avail < it + upsLoss) {
      itDownMin = 60 - (upsCap >= it ? 8 : 0);
      if (!S.fullOutLogged) { log("l_genshort", null, "bad"); S.fullOutLogged = true; }
      mechPowered = 0;
    } else {
      S.fullOutLogged = false;
      mechPowered = clamp((avail - it - upsLoss - misc) / Math.max(mech, 1), 0, 1);
    }
    energyCost = Math.min(avail, fac) * GEN_FUEL;
    if (S.out.util === 0 && !overload) { /* not reached */ }
  } else {
    if (S.onGen) { log("l_restored", null, "good"); S.onGen = false; S.fullOutLogged = false; }
    energyCost = fac * price;
  }
  plantRatio *= mechPowered;
  S.plantRatioPrev = plantRatio; S.mechPowered = mechPowered;

  // kesinti muhasebesi (kW·dk)
  for (const c of S.contracts) {
    const cr = R.filter(([, , r]) => r.lease === c.id);
    const offFrac = cr.length ? cr.filter(([, , r]) => r.off).length / cr.length : 0;
    const down = Math.max(itDownMin / 60, offFrac);
    c.mDown += down * 60; c.mTot += 60;
    S.dayAcc.down += down * 60 * c.kw; S.dayAcc.tot += 60 * c.kw;
  }
  const servedIT = itDownMin >= 60 ? 0 : it;

  // finans (saatlik)
  const mrc = S.contracts.reduce((a, c) => a + c.kw * c.price, 0);
  const rev = mrc / 730;
  const plantCapex = Object.keys(S.plant).reduce((a, ty) => a + installed(ty) * PLANT[ty].cost, 0) + C.reduce((a, [, , c]) => a + FLOOR[c.type].cost, 0);
  const opex = (22000 + contractedKW() * 9) / 730 + (S.maint ? plantCapex * 0.03 / 8760 : plantCapex * 0.008 / 8760);
  const interest = S.debt * LOAN_RATE / 8760;
  S.cash += rev - energyCost - opex - interest;
  S.m.rev += rev; S.m.energy += energyCost; S.m.opex += opex; S.m.interest += interest;

  Object.assign(L, { it: servedIT, fac, pue: servedIT > 1 ? fac / servedIT : 0, tout, inletAvg: tn ? tsum / tn : 0, inletMax: tmax, mech, upsLoss, chillerP, fans, plantRatio, mechPowered, gridCap, heat, coolCap: chCap + heat * freeFrac, price, freeFrac, upsCap, cop });

  // günlük birikim
  const da = S.dayAcc; da.it += servedIT; da.fac += fac; da.n++;
  if (tk % 24 === 0) dailyRoll();
  if (dateOf(tk).getUTCMonth() !== dateOf(tk - 1).getUTCMonth()) monthlyRoll();

  // teklifler
  S.offers = S.offers.filter(o => o.expires > tk);
  if (--S.nextOffer <= 0) { if (S.offers.length < 4) S.offers.push(makeOffer()); S.nextOffer = 24 * rr(5, 12); }

  checkGoals();
  dirty = true;
}

function dailyRoll() {
  const da = S.dayAcc;
  S.days.push([da.down, da.tot]); if (S.days.length > 365) S.days.shift();
  if (da.it > 0) { S.pueDays.push(da.fac / da.it); if (S.pueDays.length > 365) S.pueDays.shift(); }
  S.itDays.push(da.it / Math.max(da.n, 1)); if (S.itDays.length > 365) S.itDays.shift();
  S.dayAcc = { it: 0, fac: 0, down: 0, tot: 0, n: 0 };
  if (S.cash < 0) {
    S.negDays++;
    if (S.negDays % 10 === 1) log("l_negcash", { d: 60 - S.negDays }, "bad");
    if (S.negDays >= 60 && !S.lost) { S.lost = true; speed = 0; syncSpeed(); modal(`<h3>${t("lose_title")}</h3>${t("lose_body", { date: fmtDate(S.tick, false) })}<div class="btns"><button class="primary" onclick="newGame()">${t("newgame")}</button></div>`); }
  } else S.negDays = 0;
  if (S.tick % (24 * 7) === 0) save(true);
}

function monthlyRoll() {
  let credits = 0;
  for (const c of S.contracts) {
    const a = c.mTot ? 100 * (1 - c.mDown / c.mTot) : 100;
    c.hist.push(a);
    if (a < c.sla - 1e-9) {
      const gap = c.sla - a, pct = gap > 1 ? 0.3 : gap > 0.1 ? 0.15 : 0.05;
      const cr = c.kw * c.price * pct; credits += cr; S.rep -= gap > 0.1 ? 8 : 3;
      log("l_sla", { name: c.name, a: num(a, 3), s: c.sla, c: money(cr) }, "bad");
    } else S.rep += 0.6;
    c.mDown = 0; c.mTot = 0; c.left--;
  }
  S.cash -= credits; S.m.credits += credits;
  // bitiş / yenileme
  for (const c of S.contracts.filter(c => c.left <= 0)) {
    const good = c.hist.slice(-12).every(a => a >= c.sla);
    if (good && Math.random() < 0.75) {
      c.left = Math.round(rr(c.term * 0.5, c.term)); c.price = Math.round(c.price * 1.04);
      log("l_renew", { name: c.name, term: c.left }, "good");
    } else {
      for (const [, , r] of racks()) if (r.lease === c.id) { r.lease = null; r.load = 0; }
      c.dead = true; log("l_end", { name: c.name }, "warn");
    }
  }
  S.contracts = S.contracts.filter(c => !c.dead);
  S.rep = clamp(S.rep, 0, 100);
  S.lastM = { ...S.m, net: S.m.rev - S.m.energy - S.m.opex - S.m.interest - S.m.credits };
  S.m = { rev: 0, energy: 0, opex: 0, interest: 0, credits: 0 };
}

// ---------------- müşteriler ----------------
function makeOffer(seg) {
  const pool = SEGMENTS.filter(s => S.rep >= s.rep - 10);
  const s = seg || pick(pool);
  const scale = clamp(0.4 + S.rep / 100 + contractedKW() / 3000, 0.4, 1.6);
  let kw = rr(s.kw[0], s.kw[1]) * scale;
  kw = Math.max(RACK[s.cls].kw * 2, Math.round(kw / RACK[s.cls].kw) * RACK[s.cls].kw);
  const name = `${pick(s.names)}${LANG === "en" && s.names === SEGMENTS[0].names ? "" : ""}`;
  return {
    id: S.seq++, seg: s.id, name, cls: s.cls, kw, racks: kw / RACK[s.cls].kw,
    price: Math.round(s.price * rr(0.92, 1.1)), sla: s.sla, tier: s.tier,
    term: Math.round(rr(s.term[0], s.term[1]) / 6) * 6, nrc: Math.round(kw * rr(200, 400)), expires: S.tick + 24 * 30,
  };
}
function freeRacks(cls) { return racks().filter(([, , r]) => r.cls === cls && !r.lease); }
function canAccept(o) {
  if (tierLevel() < o.tier) return t("need_tier", { n: o.tier });
  const f = freeRacks(o.cls).length;
  if (f < o.racks) return t("need_racks", { n: o.racks - f, cls: t("cls_" + o.cls) });
  return "";
}
function acceptOffer(id) {
  const o = S.offers.find(o => o.id === id);
  if (!o || canAccept(o)) return;
  const free = freeRacks(o.cls).slice(0, o.racks);
  const color = TENANT_COLORS[S.seq % TENANT_COLORS.length];
  const c = { ...o, start: S.tick, left: o.term, mDown: 0, mTot: 0, hist: [], color };
  for (const [, , r] of free) r.lease = c.id;
  S.contracts.push(c); S.offers = S.offers.filter(x => x !== o);
  S.cash += o.nrc; S.everContract = true;
  log("l_signed", { name: o.name, kw: o.kw, term: o.term, price: o.price }, "good");
  dirty = true;
}
function declineOffer(id) { S.offers = S.offers.filter(o => o.id !== id); dirty = true; }

// ---------------- oyuncu eylemleri ----------------
let tool = "std", speed = 1, heatView = false, tenantView = true, hover = null, dirty = true, drag = false;
function info(s) { $("info").textContent = s; }
function place(x, y) {
  const cur = S.floor[y][x];
  if (tool === "inspect") return describe(x, y);
  if (tool === "remove") {
    if (!cur) return;
    if (cur.k === "rack" && cur.lease) return info(t("e_leased"));
    const cost = cur.k === "rack" ? RACK[cur.cls].cost : FLOOR[cur.type].cost;
    S.cash += cost * 0.4; S.floor[y][x] = null; dirty = true; return;
  }
  if (cur) return info(t("e_pos_full"));
  const isRack = !!RACK[tool], cost = isRack ? RACK[tool].cost : FLOOR[tool].cost;
  if (S.cash < cost) return info(t("e_money", { c: money(cost) }));
  S.cash -= cost;
  S.floor[y][x] = isRack ? { k: "rack", cls: tool, lease: null, load: 0, temp: 22, cov: 1, lcov: 1 } : { k: "cool", type: tool, fail: 0, loadKW: 0, demand: 0 };
  describe(x, y); dirty = true;
}
function describe(x, y) {
  const c = S.floor[y][x];
  if (!c) return info(t("insp_empty", { x: x + 1, y: y + 1 }));
  if (c.k === "rack") {
    const ct = c.lease && S.contracts.find(k => k.id === c.lease);
    const band = c.off ? t("band_shut") : c.temp <= 27 ? t("band_rec") : c.temp <= 32 ? t("band_allow") : t("band_over");
    info(t("insp_rack", {
      name: t("t_" + c.cls), kw: RACK[c.cls].kw, tenant: ct ? ct.name : t("vacant"), load: num(c.load || 0, 1), t: num(c.temp ?? 22, 1), band,
      cov: Math.round((c.cov ?? 1) * 100), liq: RACK[c.cls].liquid ? t("insp_liq", { cov: Math.round((c.lcov ?? 1) * 100) }) : "",
    }));
  } else {
    const F = FLOOR[c.type];
    info(t("insp_cool", { name: t("t_" + c.type), cap: F.cap, fan: F.fan, state: c.fail > 0 ? t("st_fail", { h: c.fail }) : t("st_ok"), load: num(c.loadKW || 0), pct: Math.round(100 * (c.demand || 0) / F.cap) }));
  }
}
function buyPlant(type) {
  const cost = PLANT[type].cost;
  if (S.cash < cost) return info(t("e_money", { c: money(cost) }));
  S.cash -= cost; S.plant[type].push({ fail: 0 }); log("l_buy", { unit: t("b_" + type), c: money(cost) }); dirty = true;
}
function sellPlant(type) {
  if (!S.plant[type].length) return;
  const i = S.plant[type].findIndex(u => u.fail > 0), idx = i >= 0 ? i : S.plant[type].length - 1;
  S.plant[type].splice(idx, 1); const c = PLANT[type].cost * 0.4; S.cash += c;
  log("l_sell", { unit: t("b_" + type), c: money(c) }); dirty = true;
}
function buyUpg(k) {
  if (S.upg[k]) return; const c = UPG[k];
  if (S.cash < c) return info(t("e_money", { c: money(c) }));
  S.cash -= c; S.upg[k] = true; log("l_upg", { what: t({ containment: "b_cont", economizer: "b_econ", tes: "b_tes", ab: "b_ab" }[k]), c: money(c) }, "good"); dirty = true;
}
function upgUtil() {
  const nx = UTIL_TIERS[S.util + 1]; if (!nx) return;
  if (S.cash < nx.cost) return info(t("e_money", { c: money(nx.cost) }));
  S.cash -= nx.cost; S.util++; log("l_upg", { what: `${t("b_utility")} ${num(nx.kva / 1000, 1)} MVA`, c: money(nx.cost) }, "good"); dirty = true;
}
function creditLimit() { return 2e6 + 3 * 12 * S.contracts.reduce((a, c) => a + c.kw * c.price, 0); }
function borrow() { if (S.debt + 1e6 > creditLimit()) return info(t("e_credit")); S.debt += 1e6; S.cash += 1e6; log("l_borrow", null, "warn"); dirty = true; }
function repay() { if (S.debt < 1e6) return info(t("e_debt0")); if (S.cash < 1e6) return info(t("e_money", { c: money(1e6) })); S.debt -= 1e6; S.cash -= 1e6; log("l_repay", null, "good"); dirty = true; }
function toggleMaint() { S.maint = !S.maint; log(S.maint ? "l_maint_on" : "l_maint_off", null, "good"); dirty = true; }

// ---------------- hedefler ----------------
function availability365() {
  const d = S.days.reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [S.dayAcc.down, S.dayAcc.tot]);
  return d[1] > 0 ? 100 * (1 - d[0] / d[1]) : 100;
}
function pue12() { const p = S.pueDays; return p.length ? p.reduce((a, b) => a + b, 0) / p.length : 0; }
const GOALS = [
  { k: "g1", ok: () => S.everContract },
  { k: "g2", ok: () => contractedKW() >= 500 },
  { k: "g3", ok: () => tierLevel() >= 3 },
  { k: "g4", ok: () => S.pueDays.length >= 180 && pue12() <= 1.45 },
  { k: "g5", ok: () => contractedKW() >= 2000 && S.days.length >= 365 && availability365() >= 99.99 },
];
function checkGoals() {
  if (!S.won && GOALS[4].ok()) {
    S.won = true; speed = 0; syncSpeed();
    const tier = tierLevel() ? t("tier_x", { n: tierLevel() }) : t("tier_none");
    const p = { date: fmtDate(S.tick, false), mw: num(contractedKW() / 1000, 2), avail: num(availability365(), 3), pue: num(pue12(), 2), tier, years: num(S.tick / 8760, 1) };
    const text = t("share_text", p), url = location.href.split("#")[0];
    modal(`<h3>🏆 ${t("win_title")}</h3>${t("win_body", p)}<div class="share" id="shareText">${text}</div>
      <div class="btns"><a class="btn primary" target="_blank" rel="noopener" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}">${t("share_li")}</a>
      <button onclick="copyShare(this)">${t("copy")}</button><button onclick="closeModal()">${t("keep_playing")}</button></div>`);
  }
}
function copyShare(btn) {
  const txt = $("shareText").textContent + " " + location.href.split("#")[0];
  try { navigator.clipboard.writeText(txt).then(() => btn.textContent = t("copied"), () => selectText()); } catch (e) { selectText(); }
  function selectText() { const r = document.createRange(); r.selectNodeContents($("shareText")); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
}

// ---------------- kayıt ----------------
function save(silent) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); if (!silent) log("l_saved", null, "good"); } catch (e) {} }
function load() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && s.floor && !s.lost) return s; } catch (e) {} return null; }
function fresh() { S = newState(); S.plantRatioPrev = 1; S.mechPowered = 1; log("l_welcome", null, "good"); }
function newGame() { fresh(); speed = 1; syncSpeed(); closeModal(); startTutorial(); dirty = true; }
