"use strict";
// Arayüz: salon çizimi, tek hat şeması, panolar, eğitim, giriş.

const $ = id => document.getElementById(id);
const cv = $("hall"), cx = cv.getContext("2d");
let animT = 0, lastFrame = 0, acc = 0, lastPanel = 0;

const TOOLS = [
  { id: "std", key: "1" }, { id: "hd", key: "2" }, { id: "ai", key: "3" },
  { id: "crah", key: "4" }, { id: "inrow", key: "5" }, { id: "cdu", key: "6" },
  { id: "inspect", key: "I" }, { id: "remove", key: "X" },
];
const SPEEDS = [[0, "speed_pause", "❚❚"], [1, "speed_h", "1s"], [24, "speed_d", "1g"], [168, "speed_w", "1h"], [730, "speed_m", "1a"]];

function modal(html) { $("modalBox").innerHTML = html; $("modal").hidden = false; }
function closeModal() { $("modal").hidden = true; }
function syncSpeed() { document.querySelectorAll("#speed button").forEach(b => b.classList.toggle("on", +b.dataset.s === speed)); }

// ---------------- statik metinler ----------------
function applyStatic() {
  document.documentElement.lang = LANG;
  document.querySelectorAll("[data-t]").forEach(e => e.textContent = t(e.dataset.t));
  $("lang").textContent = LANG === "tr" ? "EN" : "TR";
  $("speed").innerHTML = SPEEDS.map(([s, k, short]) => `<button data-s="${s}" title="${t(k)}">${s === 0 ? "❚❚" : t(k).replace("/", "/")}</button>`).join("");
  document.querySelectorAll("#speed button").forEach(b => b.onclick = () => { if (tut >= 0 && tut < TUT.length - 1) return; speed = +b.dataset.s; syncSpeed(); });
  syncSpeed(); renderTools(); renderPanels(true);
  if (tut >= 0) showTut();
}
function renderTools() {
  $("tools").innerHTML = TOOLS.map(tl => {
    const cost = RACK[tl.id] ? RACK[tl.id].cost : FLOOR[tl.id] ? FLOOR[tl.id].cost : null;
    const sw = RACK[tl.id] ? `<i class="sw" style="background:${RACK[tl.id].color}"></i>` : FLOOR[tl.id] ? `<i class="sw cool-${tl.id}"></i>` : "";
    return `<button class="tool ${tool === tl.id ? "on" : ""}" data-tool="${tl.id}">
      <span class="tl">${sw}<span><b>${t("t_" + tl.id)}</b>${t("d_" + tl.id) !== "d_" + tl.id ? `<small>${t("d_" + tl.id)}</small>` : ""}</span></span>
      <span class="tk">${cost ? money(cost) : ""}<kbd>${tl.key}</kbd></span></button>`;
  }).join("");
}

// ---------------- panolar ----------------
function stClass(red, loadPct, has = true) {
  if (!has) return "off";
  if (red.lvl < 0) return "bad";
  if (red.lvl === 1 || loadPct > 85) return "warn";
  return "ok";
}
function blk(o) {
  return `<div class="blk ${o.st}" ${o.id ? `id="${o.id}"` : ""}>
    <div class="bh"><span>${o.title}</span>${o.badge ? `<em>${o.badge}</em>` : ""}</div>
    <div class="bv">${o.main}</div>
    ${o.sub ? `<div class="bs">${o.sub}</div>` : ""}
    ${o.bar != null ? `<div class="bar"><i style="width:${clamp(o.bar, 0, 100)}%"></i></div>` : ""}
    ${o.act ? `<div class="ba">${o.act}</div>` : ""}
  </div>`;
}
const pm = ty => `<button onclick="sellPlant('${ty}')" title="${t("sell")}">−</button><button onclick="buyPlant('${ty}')" title="${t("add")} · ${money(PLANT[ty].cost)}">+ ${money(PLANT[ty].cost)}</button>`;
const upgBtn = k => S.upg[k] ? `<span class="own">✓ ${t("owned")}</span>` : `<button onclick="buyUpg('${k}')">${t("buy", { c: money(UPG[k]) })}</button>`;
function unitLine(ty) {
  const f = installed(ty) - working(ty);
  return `${installed(ty)} ${t("unit_each", { cap: ty === "trafo" ? "1250 kVA" : power(PLANT[ty].cap) })}${f ? ` · <b class="red">${f} ${t("failed")}</b>` : ""}`;
}

function renderSLD() {
  const L = S.live, it = L.it, fac = L.fac;
  const uKva = UTIL_TIERS[S.util].kva, nx = UTIL_TIERS[S.util + 1];
  const uLoad = 100 * fac / 0.9 / uKva;
  const trW = working("trafo") * PLANT.trafo.cap, trLoad = trW ? 100 * fac / trW : 100;
  const upsW = working("ups") * PLANT.ups.cap, upsLoad = upsW ? 100 * it / upsW : (it > 0 ? 100 : 0);
  const genW = working("gen") * PLANT.gen.cap, genLoad = S.onGen && genW ? 100 * fac / genW : 0;
  const chW = working("chiller") * PLANT.chiller.cap, chLoad = chW ? 100 * L.heat * (1 - (L.freeFrac || 0)) / chW : 0;
  const C = coolers(), air = C.filter(([, , c]) => FLOOR[c.type].air && !(c.fail > 0)), liq = C.filter(([, , c]) => !FLOOR[c.type].air && !(c.fail > 0));
  const airCap = air.reduce((a, [, , c]) => a + FLOOR[c.type].cap, 0) * (S.upg.containment ? 0.95 : 0.8);
  const airHeat = racks().reduce((a, [, , r]) => a + (r.load || 0) * (1 - RACK[r.cls].liquid), 0);
  const liqCap = liq.reduce((a, [, , c]) => a + FLOOR[c.type].cap, 0), liqHeat = racks().reduce((a, [, , r]) => a + (r.load || 0) * RACK[r.cls].liquid, 0);
  const cnt = ty => C.filter(([, , c]) => c.type === ty).length;
  const rGen = redundancy("gen"), rUps = redundancy("ups"), rCh = redundancy("chiller"), rTr = redundancy("trafo");
  const arrow = `<div class="wire"></div>`;
  $("sldPower").innerHTML =
    blk({ id: "b-util", title: t("b_utility"), st: S.out.util > 0 ? "bad" : uLoad > 90 ? "warn" : "ok", main: `${num(uKva / 1000, 1)} MVA`, sub: `${t("load")} ${num(uLoad)}%`, bar: uLoad,
      act: nx ? `<button onclick="upgUtil()">${t("upgrade_to", { v: num(nx.kva / 1000, 1) + " MVA", c: money(nx.cost) })}</button>` : "" }) + arrow +
    blk({ title: t("b_trafo"), badge: rTr.label, st: stClass(rTr, trLoad, installed("trafo") > 0), main: unitLine("trafo"), sub: `${t("load")} ${num(trLoad)}%`, bar: trLoad, act: pm("trafo") }) + arrow +
    `<div class="ats"><div class="atsbox ${S.onGen ? "gen" : ""}">ATS</div>` +
    blk({ title: t("b_gen"), badge: rGen.label, st: S.onGen ? (genLoad > 100 ? "bad" : "run") : stClass(rGen, 0, installed("gen") > 0), main: unitLine("gen"), sub: S.onGen ? `▶ ${num(genLoad)}%` : "standby", bar: S.onGen ? genLoad : null, act: pm("gen") }) + `</div>` + arrow +
    blk({ id: "b-ups", title: t("b_ups"), badge: rUps.label, st: stClass(rUps, upsLoad, installed("ups") > 0), main: unitLine("ups"), sub: `${t("load")} ${num(upsLoad)}% · η ${it > 0 ? num(100 * it / (it + L.upsLoss), 1) : "—"}%`, bar: upsLoad, act: pm("ups") }) + arrow +
    blk({ title: t("b_ab"), st: S.upg.ab ? "ok" : "off", main: S.upg.ab ? "A + B" : "A", sub: t("ab_d"), act: upgBtn("ab") }) + arrow +
    blk({ id: "b-it", title: t("b_it"), st: L.it > 0 ? "ok" : "off", main: power(it), sub: `${t("kpi_contracted")}: ${power(contractedKW())}` });
  $("sldCool").innerHTML =
    blk({ title: t("b_chiller"), badge: rCh.label, st: stClass(rCh, chLoad, installed("chiller") > 0), main: unitLine("chiller"), sub: `COP ${num(L.cop || 0, 1)} · ${t("load")} ${num(chLoad)}%`, bar: chLoad, act: pm("chiller") }) + arrow +
    blk({ title: t("b_econ"), st: S.upg.economizer ? (L.freeFrac > 0 ? "run" : "ok") : "off", main: S.upg.economizer ? `${num(100 * (L.freeFrac || 0))}%` : t("none"), sub: t("econ_d"), act: upgBtn("economizer") }) + arrow +
    blk({ title: t("b_tes"), st: S.upg.tes ? "ok" : "off", main: S.upg.tes ? "✓" : t("none"), sub: t("tes_d"), act: upgBtn("tes") }) + arrow +
    blk({ title: t("b_cont"), st: S.upg.containment ? "ok" : "off", main: S.upg.containment ? "95%" : "80%", sub: t("cont_d"), act: upgBtn("containment") }) + arrow +
    blk({ id: "b-floor", title: t("b_floor"), st: airHeat > airCap || liqHeat > liqCap ? "bad" : airHeat > airCap * 0.85 ? "warn" : airCap ? "ok" : "off",
      main: `${power(airHeat)} / ${power(airCap)}`, sub: `CRAH ${cnt("crah")} · in-row ${cnt("inrow")} · CDU ${cnt("cdu")}${liqCap || liqHeat ? ` · ${LANG === "tr" ? "sıvı" : "liquid"} ${power(liqHeat)} / ${power(liqCap)}` : ""}`, bar: airCap ? 100 * airHeat / airCap : null });
  $("maint").innerHTML = `<label><input type="checkbox" id="maintBox" ${S.maint ? "checked" : ""}> <b>${t("maint")}</b> <small>${t("maint_d")}</small></label>`;
  $("maintBox").onchange = toggleMaint;
}

function ninesOf(a) { if (a >= 99.99999) return "∞"; return Math.floor(-Math.log10(1 - a / 100) + 1e-9); }
function renderKPIs() {
  const L = S.live, a = availability365(), tier = tierLevel();
  const k = (label, val, sub = "", cls = "") => `<div class="kpi ${cls}"><span>${label}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const pueCls = !L.pue ? "" : L.pue < 1.4 ? "ok" : L.pue < 1.7 ? "warn" : "bad";
  $("kpis").innerHTML =
    k(t("kpi_it"), power(L.it), `${t("kpi_contracted")}: ${power(contractedKW())}`) +
    k(t("kpi_fac"), power(L.fac), `${num(L.fac / 0.9)} kVA`) +
    k(t("kpi_pue"), L.pue ? num(L.pue, 2) : "—", `${t("kpi_pue_y")}: ${S.pueDays.length ? num(pue12(), 2) : "—"}`, pueCls) +
    k(t("kpi_avail"), a >= 99.99999 ? "100%" : `${num(a, a >= 99.99 ? 4 : 3)}%`, S.days.length && a < 99.99999 && a >= 90 ? t("nines", { n: ninesOf(a) }) : "", a >= 99.99 ? "ok" : a >= 99.9 ? "warn" : "bad") +
    k(t("kpi_tier"), tier ? `Tier ${["", "I", "II", "III", "IV"][tier]}` : t("tier_none"), LANG === "tr" ? "tahmini, tasarıma göre" : "estimated from design", tier >= 3 ? "ok" : tier >= 1 ? "" : "warn") +
    k(t("kpi_inlet"), L.inletAvg ? `${num(L.inletAvg)} / ${num(L.inletMax)} °C` : "—", "ASHRAE 18–27 °C", L.inletMax > 32 ? "bad" : L.inletMax > 27 ? "warn" : "") +
    k(t("kpi_energy"), `$${num((L.price || energyPrice(S.tick)) * 1000)}/MWh`, S.onGen ? `⚡ ${t("b_gen")} · $${num(GEN_FUEL * 1000)}/MWh` : "") +
    k(t("kpi_rep"), num(S.rep), "/ 100");
}
function renderSpark() {
  const c = $("spark"), g = c.getContext("2d"), dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight; if (!w) return;
  c.width = w * dpr; c.height = h * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const css = getComputedStyle(document.documentElement);
  const line = (arr, color, lo, hi) => {
    if (arr.length < 2) return;
    g.beginPath(); arr.forEach((v, i) => { const x = i / (arr.length - 1) * (w - 4) + 2, y = h - 14 - (clamp(v, lo, hi) - lo) / (hi - lo) * (h - 26); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.strokeStyle = color; g.lineWidth = 1.5; g.stroke();
  };
  const itMax = Math.max(100, ...S.itDays);
  g.fillStyle = css.getPropertyValue("--muted"); g.font = "10px 'IBM Plex Mono', monospace";
  g.fillText(`PUE 1.0–3.0`, 4, 10); g.fillStyle = css.getPropertyValue("--accent"); g.fillText(`IT ≤ ${power(itMax)}`, w - 90, 10);
  line(S.itDays, css.getPropertyValue("--accent"), 0, itMax);
  line(S.pueDays, css.getPropertyValue("--warn"), 1, 3);
  g.fillStyle = css.getPropertyValue("--muted"); g.fillText(LANG === "tr" ? "son 365 gün" : "last 365 days", 4, h - 2);
}
function renderFinance() {
  const lm = S.lastM, row = (k, v, cls = "") => `<div class="fr ${cls}"><span>${t(k)}</span><b>${money(v)}</b></div>`;
  $("fin").innerHTML = `
    <div class="cash ${S.cash < 0 ? "bad" : ""}"><span>${t("cash")}</span><b>${money(S.cash)}</b></div>
    <div class="fr"><span>${t("debt")}</span><b>${money(S.debt)}</b></div>
    <div class="fr"><span>${t("limit")}</span><b>${money(creditLimit())}</b></div>
    <div class="btns"><button onclick="borrow()">${t("borrow")}</button><button onclick="repay()">${t("repay")}</button></div>
    ${lm ? `<div class="sub">${t("last_month")}</div>${row("rev", lm.rev)}${row("energy", -lm.energy)}${row("opex", -lm.opex)}${lm.interest ? row("interest", -lm.interest) : ""}${lm.credits ? row("sla_credits", -lm.credits, "bad") : ""}${row("net", lm.net, lm.net < 0 ? "bad" : "ok")}` : ""}`;
}
function renderContracts() {
  $("offers").innerHTML = S.offers.length ? S.offers.map(o => {
    const why = canAccept(o);
    return `<div class="card"><div class="ct"><b>${o.name}</b><span class="segl">${t("seg_" + o.seg)}</span></div>
      <div class="cm"><b>${power(o.kw)}</b> · ${o.racks} × ${t("cls_" + o.cls)} · ${t("per_kw", { p: o.price })} · ${t("term", { m: o.term })}</div>
      <div class="cm">SLA ${o.sla}% · Tier ${o.tier}+ · ${t("nrc", { c: money(o.nrc) })} · ${t("expires", { d: Math.ceil((o.expires - S.tick) / 24) })}</div>
      <div class="cm ${why ? "red" : "green"}">${why || t("ok_accept")}</div>
      <div class="btns"><button class="primary" onclick="acceptOffer(${o.id})" ${why ? "disabled" : ""}>${t("accept")}</button><button onclick="declineOffer(${o.id})">${t("decline")}</button></div></div>`;
  }).join("") : `<div class="m">${t("no_offers")}</div>`;
  $("active").innerHTML = S.contracts.length ? S.contracts.map(c => {
    const mtd = c.mTot ? 100 * (1 - c.mDown / c.mTot) : 100, ramp = Math.round(100 * clamp(0.3 + 0.7 * (S.tick - c.start) / 730 / 3, 0.3, 1));
    return `<div class="card"><div class="ct"><b><i class="dot" style="background:${c.color}"></i>${c.name}</b><span>${power(c.kw)}</span></div>
      <div class="cm">${t("per_kw", { p: c.price })} · ${t("months_left", { m: c.left })}${ramp < 100 ? ` · ${t("ramp", { p: ramp })}` : ""}</div>
      <div class="cm ${mtd < c.sla ? "red" : "green"}">SLA ${c.sla}% · ${t("mtd", { a: num(mtd, 3) })}</div></div>`;
  }).join("") : `<div class="m">${t("no_active")}</div>`;
  $("goals").innerHTML = GOALS.map(g => `<div class="goal ${g.ok() || S.goalsDone[g.k] ? "done" : ""}">${(S.goalsDone[g.k] = S.goalsDone[g.k] || g.ok()) ? "✔" : "○"} ${t(g.k)}</div>`).join("");
}
function renderLog() {
  $("log").innerHTML = S.log.slice(0, 40).map(l => `<div class="${l.cls}"><time>${fmtDate(l.tk)}</time> ${t(l.key, l.p ? Object.fromEntries(Object.entries(l.p).map(([k, v]) => [k, v])) : null)}</div>`).join("");
}
function renderTop() {
  $("date").textContent = fmtDate(S.tick);
  $("tout").textContent = `${t("outside")} ${num(S.live.tout ?? outsideTemp(S.tick), 1)} °C`;
  const src = $("src");
  src.textContent = S.onGen ? (LANG === "tr" ? "JENERATÖRDE" : "ON GENERATOR") : (LANG === "tr" ? "ŞEBEKEDE" : "ON UTILITY");
  src.className = "pill " + (S.onGen ? "bad" : "ok");
  const al = [];
  if (S.out.util > 0) al.push(t("l_outage", { h: S.out.util }));
  if (S.out.heat > 0) al.push(t("l_heatwave", { d: Math.ceil(S.out.heat / 24) }));
  if (S.cash < 0) al.push(t("l_negcash", { d: 60 - S.negDays }));
  $("alerts").innerHTML = al.map(a => `<div>${a}</div>`).join("");
  $("alerts").hidden = !al.length;
}
function renderPanels(force) {
  const now = performance.now();
  if (!force && (!dirty || now - lastPanel < 220)) return;
  lastPanel = now; dirty = false;
  renderTop(); renderSLD(); renderKPIs(); renderFinance(); renderContracts(); renderLog(); renderSpark();
}

// ---------------- salon çizimi ----------------
function tempColor(v, a = 0.85) {
  const k = clamp((v - 18) / 20, 0, 1);
  const stops = [[0, [56, 132, 255]], [0.45, [60, 200, 140]], [0.62, [240, 200, 60]], [0.8, [245, 120, 40]], [1, [230, 40, 50]]];
  let i = 0; while (i < stops.length - 2 && k > stops[i + 1][0]) i++;
  const [k0, c0] = stops[i], [k1, c1] = stops[i + 1], f = (k - k0) / (k1 - k0);
  return `rgba(${c0.map((c, j) => Math.round(c + (c1[j] - c) * f)).join(",")},${a})`;
}
function setupCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * TILE * dpr; cv.height = H * TILE * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function draw() {
  cx.clearRect(0, 0, W * TILE, H * TILE);
  cx.fillStyle = "#0b1118"; cx.fillRect(0, 0, W * TILE, H * TILE);
  // yükseltilmiş döşeme
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = x * TILE, py = y * TILE;
    cx.fillStyle = (x + y) % 2 ? "#121b25" : "#141e29"; cx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
  }
  // seçili soğutucunun menzili
  const showRange = (x, y, type) => {
    const r = FLOOR[type].range;
    cx.save(); cx.beginPath(); cx.arc((x + .5) * TILE, (y + .5) * TILE, r * TILE + TILE * 0.3, 0, Math.PI * 2);
    cx.fillStyle = type === "cdu" ? "rgba(160,108,240,.08)" : "rgba(76,201,240,.08)"; cx.fill();
    cx.setLineDash([5, 5]); cx.strokeStyle = type === "cdu" ? "rgba(160,108,240,.6)" : "rgba(76,201,240,.6)"; cx.stroke(); cx.restore();
  };
  if (hover) {
    const c = S.floor[hover.y][hover.x];
    if (FLOOR[tool] && !c) showRange(hover.x, hover.y, tool);
    else if (c && c.k !== "rack") showRange(hover.x, hover.y, c.type);
  }
  const blink = Math.floor(animT / 400) % 2;
  for (const [x, y, c] of cells()) {
    const px = x * TILE, py = y * TILE;
    if (c.k === "rack") {
      const R = RACK[c.cls];
      cx.fillStyle = "#1d2834"; cx.fillRect(px + 5, py + 4, TILE - 10, TILE - 8);
      cx.fillStyle = heatView && c.lease ? tempColor(c.temp ?? 22) : "#26323f"; cx.fillRect(px + 7, py + 6, TILE - 14, TILE - 16);
      cx.fillStyle = R.color; cx.fillRect(px + 5, py + TILE - 8, TILE - 10, 4); // ön yüz (soğuk koridor)
      if (tenantView && c.lease) { const ct = S.contracts.find(k => k.id === c.lease); if (ct) { cx.fillStyle = ct.color; cx.fillRect(px + 5, py + 4, TILE - 10, 3); } }
      if (!heatView) for (let i = 0; i < 4; i++) {
        const on = c.lease && !c.off && ((i * 7 + x * 3 + y + Math.floor(animT / 250)) % 5 !== 0);
        cx.fillStyle = c.off ? (blink ? "#ff4d4d" : "#5a1a1a") : on ? "#58e08a" : "#2f3b47";
        cx.fillRect(px + TILE - 14, py + 9 + i * 7, 3, 2);
      }
      if (heatView && c.lease) { cx.fillStyle = "#06090d"; cx.font = "600 10px 'IBM Plex Mono', monospace"; cx.textAlign = "center"; cx.fillText(Math.round(c.temp), px + TILE / 2, py + TILE / 2 + 1); }
      if (R.liquid) { cx.fillStyle = "#4cc9f0"; cx.fillRect(px + 8, py + TILE - 13, 3, 3); cx.fillStyle = "#ff6b6b"; cx.fillRect(px + 12, py + TILE - 13, 3, 3); }
    } else {
      const failed = c.fail > 0, run = !failed && (S.mechPowered ?? 1) > 0;
      if (c.type === "crah") {
        cx.fillStyle = failed ? (blink ? "#5a1a1a" : "#2a1416") : "#163246"; cx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6);
        cx.strokeStyle = "#2e5873"; cx.strokeRect(px + 3.5, py + 3.5, TILE - 7, TILE - 7);
        cx.save(); cx.translate(px + TILE / 2, py + TILE / 2); if (run) cx.rotate(animT / 120);
        cx.fillStyle = failed ? "#ff4d4d" : "#7fd3ff";
        for (let i = 0; i < 5; i++) { cx.rotate(Math.PI * 2 / 5); cx.beginPath(); cx.ellipse(8, 0, 8, 3.2, 0, 0, Math.PI * 2); cx.fill(); }
        cx.restore();
      } else if (c.type === "inrow") {
        cx.fillStyle = failed ? (blink ? "#5a1a1a" : "#2a1416") : "#17384a"; cx.fillRect(px + 14, py + 4, TILE - 28, TILE - 8);
        cx.fillStyle = failed ? "#ff4d4d" : "#7fd3ff";
        for (let i = 0; i < 6; i++) cx.fillRect(px + 17, py + 8 + i * 6 + (run ? (animT / 80) % 6 : 0) * 0, TILE - 34, 2);
      } else {
        cx.fillStyle = failed ? (blink ? "#5a1a1a" : "#2a1416") : "#2a1f45"; cx.fillRect(px + 4, py + 6, TILE - 8, TILE - 12);
        cx.strokeStyle = "#4cc9f0"; cx.lineWidth = 3; cx.beginPath(); cx.moveTo(px + 10, py + 14); cx.lineTo(px + TILE - 10, py + 14); cx.stroke();
        cx.strokeStyle = "#ff6b6b"; cx.beginPath(); cx.moveTo(px + 10, py + TILE - 14); cx.lineTo(px + TILE - 10, py + TILE - 14); cx.stroke(); cx.lineWidth = 1;
        cx.fillStyle = failed ? "#ff4d4d" : "#c9b6ff"; cx.font = "600 9px 'IBM Plex Mono', monospace"; cx.textAlign = "center"; cx.fillText("CDU", px + TILE / 2, py + TILE / 2 + 3);
      }
    }
  }
  if (tut >= 0 && TUT[tut].tiles) {
    const a = 0.5 + 0.5 * Math.sin(animT / 170);
    cx.strokeStyle = `rgba(255,209,102,${0.35 + 0.65 * a})`; cx.lineWidth = 3;
    for (const [tx, ty] of TUT[tut].tiles()) if (!S.floor[ty][tx]) cx.strokeRect(tx * TILE + 3, ty * TILE + 3, TILE - 6, TILE - 6);
    cx.lineWidth = 1;
  }
  if (hover) { cx.strokeStyle = "#ffd166"; cx.lineWidth = 2; cx.strokeRect(hover.x * TILE + 1, hover.y * TILE + 1, TILE - 2, TILE - 2); cx.lineWidth = 1; }
}

// ---------------- eğitim ----------------
const nRacks = () => racks().length, nCrah = () => coolers().filter(([, , c]) => c.type === "crah").length;
const TUT = [
  { k: "tut1", next: true },
  { k: "tut2", hl: "#sld", next: true },
  { k: "tut3", hl: '[data-tool="std"]', done: () => tool === "std" },
  { k: "tut4", hl: "#hall", tiles: () => [3, 4, 5, 6, 7, 8].map(x => [x, 3]), done: () => nRacks() >= 6 },
  { k: "tut5", hl: '[data-tool="crah"]', tiles: () => [[6, 5]], done: () => nCrah() >= 1 },
  { k: "tut6", hl: "#offers", setup: () => { if (!S.offers.some(o => o.starter)) { const s = SEGMENTS[0]; S.offers.unshift({ id: S.seq++, starter: true, seg: "media", name: t("starter_name"), cls: "std", kw: 36, racks: 6, price: 245, sla: 99.9, tier: 1, term: 24, nrc: 9000, expires: S.tick + 24 * 60 }); dirty = true; } }, done: () => S.contracts.length > 0 },
  { k: "tut7", hl: "#kpis", next: true },
  { k: "tut8", hl: "#heatBox", done: () => heatView },
  { k: "tut9", hl: "#sld", next: true },
  { k: "tut10", hl: "#speed", next: true, last: true },
];
let tut = -1;
function startTutorial() { closeModal(); tut = 0; speed = 0; syncSpeed(); tool = "inspect"; renderTools(); showTut(); }
function endTutorial() {
  tut = -1; $("tut").hidden = true; clearHl();
  try { localStorage.setItem(SAVE_KEY + "-tut", "1"); } catch (e) {}
  speed = 1; syncSpeed();
}
function clearHl() { document.querySelectorAll(".tut-hl").forEach(e => e.classList.remove("tut-hl")); }
function showTut() {
  const st = TUT[tut]; if (st.setup) st.setup();
  clearHl(); if (st.hl) document.querySelectorAll(st.hl).forEach(e => e.classList.add("tut-hl"));
  $("tutText").innerHTML = t(st.k);
  $("tutStep").textContent = t("tut_step", { a: tut + 1, b: TUT.length });
  $("tutNext").hidden = !st.next; $("tutNext").textContent = st.last ? t("tut_start") : t("tut_next");
  $("tutSkip").textContent = t("tut_skip");
  $("tut").hidden = false;
  if (st.hl) { const el = document.querySelector(st.hl); if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
}
function tutAdvance() { if (tut < 0) return; if (TUT[tut].last) return endTutorial(); tut++; showTut(); }
function tutCheck() {
  if (tut < 0) return; const st = TUT[tut];
  if (st.hl) document.querySelectorAll(st.hl).forEach(e => e.classList.add("tut-hl"));
  if (st.done && st.done()) tutAdvance();
}

function help() {
  modal(`<h3>${t("help_title")}</h3>${t("help_body")}<div class="btns"><button class="primary" onclick="closeModal()">${t("close")}</button><button onclick="startTutorial()">${t("replay_tut")}</button></div>`);
}

// ---------------- giriş ve döngü ----------------
function tileAt(e) {
  const r = cv.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left) / r.width * W), y = Math.floor((e.clientY - r.top) / r.height * H);
  return x >= 0 && y >= 0 && x < W && y < H ? { x, y } : null;
}
function loop(ts) {
  const dt = Math.min(250, ts - lastFrame); lastFrame = ts; animT += dt;
  if (speed > 0 && !S.lost) {
    acc += dt / 1000 * speed;
    let n = 0; while (acc >= 1 && n < 900) { acc -= 1; tick(); n++; }
    if (n >= 900) acc = 0;
  }
  tutCheck(); renderPanels(); draw();
  requestAnimationFrame(loop);
}
function init() {
  S = load();
  let firstRun = false;
  if (!S) { fresh(); firstRun = true; }
  S.plantRatioPrev ??= 1; S.mechPowered ??= 1;
  setupCanvas(); applyStatic();
  $("tools").addEventListener("click", e => { const b = e.target.closest("[data-tool]"); if (b) { tool = b.dataset.tool; renderTools(); } });
  $("lang").onclick = () => { LANG = LANG === "tr" ? "en" : "tr"; try { localStorage.setItem("server-farm-lang", LANG); } catch (e) {} info(""); applyStatic(); };
  $("heatBox").onchange = e => heatView = e.target.checked;
  $("tenantBox").onchange = e => tenantView = e.target.checked;
  $("saveBtn").onclick = () => save(false);
  $("newBtn").onclick = () => modal(`<h3>${t("newgame")}</h3><p>${t("confirm_new")}</p><div class="btns"><button class="primary" onclick="newGame()">${t("yes_new")}</button><button onclick="closeModal()">${t("cancel")}</button></div>`);
  $("helpBtn").onclick = help;
  $("tutNext").onclick = tutAdvance; $("tutSkip").onclick = endTutorial;
  cv.addEventListener("mousemove", e => { hover = tileAt(e); if (drag && hover && (RACK[tool] || tool === "remove")) place(hover.x, hover.y); });
  cv.addEventListener("mouseleave", () => { hover = null; drag = false; });
  cv.addEventListener("mousedown", e => { if (e.button !== 0) return; const p = tileAt(e); if (!p) return; drag = true; place(p.x, p.y); });
  window.addEventListener("mouseup", () => drag = false);
  cv.addEventListener("contextmenu", e => { e.preventDefault(); const p = tileAt(e); if (p) describe(p.x, p.y); });
  document.addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT" || e.metaKey || e.ctrlKey) return;
    const k = e.key.toUpperCase(), tl = TOOLS.find(x => x.key === k);
    if (tl) { tool = tl.id; renderTools(); }
    else if (k === "H") { heatView = !heatView; $("heatBox").checked = heatView; }
    else if (e.code === "Space") { e.preventDefault(); if (tut >= 0) return; speed = speed ? 0 : 1; syncSpeed(); }
  });
  window.addEventListener("beforeunload", () => save(true));
  window.addEventListener("resize", () => renderSpark());
  if (firstRun) setTimeout(startTutorial, 60);
  requestAnimationFrame(ts => { lastFrame = ts; loop(ts); });
}
init();
