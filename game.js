"use strict";
// Sunucu Çiftliği: özgün bir veri merkezi yönetim oyunu.
// 1 tik = 1 oyun saati. 1x hızda 1 tik/saniye.

const W = 12, H = 8, TILE = 64;
const AMBIENT = 22, SHUTDOWN_T = 45, RESTART_T = 38, DAMAGE_T = 58;
const GRID_KW = 10;           // başlangıç şebeke bağlantısı
const KW_PRICE = 0.4;         // ₺ / kW / saat
const RENT = 6;               // ₺ / saat sabit gider
const SAVE_KEY = "sunucu-ciftligi-v1";

const DEFS = {
  rack: {
    name: "Sunucu rafı", icon: "🗄️", cost: 500,
    levels: [
      { compute: 10, kw: 3, heat: 3, up: 0 },
      { compute: 25, kw: 6, heat: 5, up: 800 },
      { compute: 50, kw: 10, heat: 7, up: 1500 },
    ],
  },
  cooler: {
    name: "Soğutucu", icon: "❄️", cost: 400,
    levels: [
      { cool: 4, kw: 2, up: 0 },
      { cool: 7, kw: 3, up: 900 },
    ],
  },
  trafo: { name: "Trafo", icon: "⚡", cost: 700, levels: [{ supply: 20, kw: 0, up: 0 }] },
  gen: { name: "Jeneratör", icon: "🛢️", cost: 1200, levels: [{ backup: 15, kw: 0, up: 0 }] },
};

const TOOLS = [
  { id: "rack", label: "Sunucu rafı", key: "1" },
  { id: "cooler", label: "Soğutucu", key: "2" },
  { id: "trafo", label: "Trafo", key: "3" },
  { id: "gen", label: "Jeneratör", key: "4" },
  { id: "upgrade", label: "Yükselt", key: "U" },
  { id: "repair", label: "Onar", key: "R" },
  { id: "sell", label: "Sat (%50)", key: "S" },
  { id: "inspect", label: "İncele", key: "I" },
];

const COMPANIES = [
  "Kekik Yazılım", "Martı Lojistik", "Pusula Harita", "Fırın Oyun Stüdyosu", "Lale Bankası",
  "Çınar Sağlık", "Bulut Kedi Video", "Atlas Mühendislik", "Mavi Yengeç E-Ticaret", "Kardelen Okulları",
  "Demirhane Robotik", "Simit Sosyal", "Poyraz Hava Durumu", "Zeytin Muhasebe", "Yıldız Yapay Zekâ",
];

const EVENTS = [
  { id: "heat", name: "Sıcak hava dalgası", desc: "Soğutucular %40 daha az etkili.", dur: 24 },
  { id: "outage", name: "Şebeke kesintisi", desc: "Şebeke ve trafolar devre dışı. Sadece jeneratörler çalışır.", dur: 6 },
  { id: "spike", name: "Trafik patlaması", desc: "Tüm müşteriler %50 fazla kapasite istiyor, ödemeler %30 arttı.", dur: 12 },
  { id: "price", name: "Elektrik zammı", desc: "Elektrik fiyatı iki katına çıktı.", dur: 36 },
];

let S;            // oyun durumu
let speed = 1, tool = "rack", heatView = false, hover = null, acc = 0, lastFrame = 0, animT = 0;

// ---------- durum ----------
function newState() {
  return {
    tick: 0, money: 5000, rep: 50, grid: Array.from({ length: H }, () => Array(W).fill(null)),
    temp: Array.from({ length: H }, () => Array(W).fill(AMBIENT)),
    offers: [], contracts: [], event: null, nextEvent: 48 + rnd(24), nextOffer: 2,
    sla: 1, served: 0, demand: 0, earned: 0, bills: 0, won: false, lost: false, seq: 1, log: [],
  };
}
function rnd(n) { return Math.floor(Math.random() * n); }
function pick(a) { return a[rnd(a.length)]; }
function fmt(n) { return Math.round(n).toLocaleString("tr-TR"); }
function lvl(t) { return DEFS[t.type].levels[t.level]; }
function cells() { const out = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (S.grid[y][x]) out.push([x, y, S.grid[y][x]]); return out; }
function evOn(id) { return S.event && S.event.id === id; }

function log(msg, cls = "") {
  S.log.unshift({ msg: `[${clock()}] ${msg}`, cls });
  S.log.length = Math.min(S.log.length, 60);
  renderLog();
}
function clock(t = S.tick) { return `Gün ${Math.floor(t / 24) + 1}, ${String(t % 24).padStart(2, "0")}:00`; }

// ---------- güç ----------
function powerSupply() {
  let s = 0, b = 0;
  for (const [, , t] of cells()) {
    if (t.type === "trafo") s += lvl(t).supply;
    if (t.type === "gen") b += lvl(t).backup;
  }
  return evOn("outage") ? b : GRID_KW + s;
}

// Hangi cihazlar elektrik alıyor? Önce soğutucular, sonra raflar (yüksek seviye önce).
function allocatePower() {
  let left = powerSupply(), used = 0;
  const list = cells().filter(([, , t]) => t.type === "rack" || t.type === "cooler");
  list.sort((a, b) => (a[2].type === "cooler" ? -1 : 1) - (b[2].type === "cooler" ? -1 : 1) || b[2].level - a[2].level);
  for (const [, , t] of list) {
    const want = (t.type === "rack" && (t.broken || t.hot)) ? 0 : lvl(t).kw;
    t.powered = want <= left;
    if (t.powered) { left -= want; used += want; }
  }
  return used;
}

// ---------- ısı ----------
function stepHeat() {
  const cool = Array.from({ length: H }, () => Array(W).fill(0));
  const mult = evOn("heat") ? 0.6 : 1;
  for (const [x, y, t] of cells()) {
    if (t.type !== "cooler" || !t.powered) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H) cool[ny][nx] += lvl(t).cool * mult;
    }
  }
  const T = S.temp, N = T.map(r => r.slice());
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0, n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H) { sum += T[ny][nx]; n++; }
    }
    const t = S.grid[y][x];
    let heat = 0;
    if (t && t.type === "rack" && t.powered && !t.broken && !t.hot) heat = lvl(t).heat;
    let v = T[y][x] + 0.2 * (sum / n - T[y][x]) + heat;
    v -= 0.05 * (v - AMBIENT);
    v -= cool[y][x] * Math.max(0, Math.min(1, (v - 20) / 20));
    N[y][x] = Math.max(18, v);
  }
  S.temp = N;
  for (const [x, y, t] of cells()) {
    if (t.type !== "rack") continue;
    const v = S.temp[y][x];
    if (!t.hot && v > SHUTDOWN_T) { t.hot = true; log(`Raf (${x + 1},${y + 1}) aşırı ısındı ve kapandı (${v.toFixed(0)}°C).`, "bad"); }
    else if (t.hot && v < RESTART_T) { t.hot = false; log(`Raf (${x + 1},${y + 1}) soğudu, tekrar açıldı.`, "good"); }
    if (v > DAMAGE_T && !t.broken && Math.random() < 0.15) { t.broken = true; t.hot = false; log(`Raf (${x + 1},${y + 1}) ısıdan bozuldu! Onar aracıyla tamir et.`, "bad"); }
  }
}

// ---------- sözleşmeler ----------
function makeOffer() {
  const tier = Math.min(4, Math.floor(S.rep / 25) + rnd(2));
  const need = [8, 15, 30, 60, 110][tier] + rnd(10);
  const minRep = Math.max(0, tier * 18 - 10);
  const rate = 0.9 + Math.random() * 0.5;
  return {
    id: S.seq++, name: pick(COMPANIES), need, pay: +(need * rate).toFixed(1),
    dur: 48 + rnd(5) * 24, minRep, expires: S.tick + 18,
  };
}

function capacity() {
  let c = 0;
  for (const [, , t] of cells()) if (t.type === "rack" && t.powered && !t.broken && !t.hot) c += lvl(t).compute;
  return c;
}
function totalCapacity() { let c = 0; for (const [, , t] of cells()) if (t.type === "rack") c += lvl(t).compute; return c; }

function stepContracts(cap) {
  const spike = evOn("spike");
  const demand = S.contracts.reduce((a, c) => a + c.need * (spike ? 1.5 : 1), 0);
  const ratio = demand === 0 ? 1 : Math.min(1, cap / demand);
  let income = 0;
  for (const c of S.contracts) {
    income += c.pay * ratio * (spike ? 1.3 : 1);
    c.left--; c.slaSum += ratio; c.slaN++;
  }
  S.demand = demand; S.served = Math.min(cap, demand); S.sla = ratio;
  if (S.contracts.length) {
    if (ratio < 0.999) S.rep -= (1 - ratio) * 0.6;
    else S.rep += 0.03;
  }
  for (const c of S.contracts.filter(c => c.left <= 0)) {
    const avg = c.slaSum / c.slaN;
    if (avg > 0.95) { S.rep += 3; S.money += c.pay * 10; log(`${c.name} sözleşmesi başarıyla bitti. Bonus: ${fmt(c.pay * 10)} ₺, +3 itibar.`, "good"); }
    else log(`${c.name} sözleşmesi bitti (ortalama hizmet %${Math.round(avg * 100)}).`, "warn");
  }
  S.contracts = S.contracts.filter(c => c.left > 0);
  return income;
}

// ---------- ana döngü ----------
function tick() {
  S.tick++;
  const used = allocatePower();
  stepHeat();
  const cap = capacity();
  const income = stepContracts(cap);
  let kwPrice = KW_PRICE * (evOn("price") ? 2 : 1);
  let bill = used * kwPrice + RENT;
  if (evOn("outage")) bill += cells().filter(([, , t]) => t.type === "gen").length * 4; // yakıt
  S.money += income - bill;
  S.earned = income; S.bills = bill;
  S.rep = Math.max(0, Math.min(100, S.rep));

  // teklifler
  S.offers = S.offers.filter(o => o.expires > S.tick);
  if (--S.nextOffer <= 0 && S.offers.length < 4) { S.offers.push(makeOffer()); S.nextOffer = 6 + rnd(8); }

  // olaylar
  if (S.event && --S.event.left <= 0) { log(`${S.event.name} sona erdi.`, "good"); S.event = null; }
  if (!S.event && --S.nextEvent <= 0) {
    const e = pick(EVENTS);
    S.event = { ...e, left: e.dur };
    S.nextEvent = 36 + rnd(48);
    log(`OLAY: ${e.name}. ${e.desc}`, "warn");
    if (Math.random() < 0.35) breakRandomRack();
  }

  checkEnd();
  if (S.tick % 24 === 0) save(true);
  renderSide();
}

function breakRandomRack() {
  const racks = cells().filter(([, , t]) => t.type === "rack" && !t.broken);
  if (!racks.length) return;
  const [x, y, t] = pick(racks);
  t.broken = true;
  log(`Donanım arızası: Raf (${x + 1},${y + 1}) bozuldu.`, "bad");
}

const GOALS = [
  { text: "İlk sözleşmeyi kabul et", ok: () => S.contracts.length > 0 || S.tick > 0 && S.everContract },
  { text: "100 birim işlem kapasitesine ulaş", ok: () => totalCapacity() >= 100 },
  { text: "75 itibara ulaş", ok: () => S.rep >= 75 },
  { text: "Aynı anda 5 aktif sözleşme yürüt", ok: () => S.contracts.length >= 5 },
  { text: "50.000 ₺ kasaya ulaş (oyunu kazan)", ok: () => S.money >= 50000 },
];

function checkEnd() {
  if (!S.won && S.money >= 50000) {
    S.won = true; speed = 0; syncSpeed();
    modal(`<h3>🏆 Tebrikler!</h3><p>${clock()} itibarıyla kasan 50.000 ₺'yi geçti. Veri merkezin şehrin gözdesi oldu.</p><p>İstersen oynamaya devam edebilirsin.</p><button onclick="closeModal()">Devam et</button>`);
  }
  if (!S.lost && (S.money < -3000 || (S.rep <= 0 && S.tick > 24))) {
    S.lost = true; speed = 0; syncSpeed();
    modal(`<h3>💥 Oyun bitti</h3><p>${S.money < -3000 ? "Borç 3.000 ₺'yi aştı ve şirket iflas etti." : "İtibarın sıfıra düştü, tüm müşteriler kaçtı."}</p><p>Dayanılan süre: ${clock()}</p><button onclick="newGame()">Yeni oyun</button>`);
  }
}

// ---------- oyuncu eylemleri ----------
function act(x, y) {
  const t = S.grid[y][x];
  if (DEFS[tool]) {
    if (t) return info("Bu kare dolu.");
    const d = DEFS[tool];
    if (S.money < d.cost) return info(`Yeterli para yok (${fmt(d.cost)} ₺ gerekli).`);
    S.money -= d.cost;
    S.grid[y][x] = { type: tool, level: 0, broken: false, hot: false, powered: true, spent: d.cost };
    allocatePower();
  } else if (tool === "upgrade") {
    if (!t) return info("Yükseltmek için bir cihaza tıkla.");
    const next = DEFS[t.type].levels[t.level + 1];
    if (!next) return info("Bu cihaz en üst seviyede.");
    if (S.money < next.up) return info(`Yükseltme ${fmt(next.up)} ₺ tutuyor.`);
    S.money -= next.up; t.level++; t.spent += next.up;
    log(`${DEFS[t.type].name} seviye ${t.level + 1} oldu.`, "good");
  } else if (tool === "repair") {
    if (!t || !t.broken) return info("Burada bozuk bir cihaz yok.");
    const c = Math.round(t.spent * 0.3);
    if (S.money < c) return info(`Onarım ${fmt(c)} ₺ tutuyor.`);
    S.money -= c; t.broken = false; S.temp[y][x] = AMBIENT + 5;
    log(`Raf (${x + 1},${y + 1}) ${fmt(c)} ₺'ye onarıldı.`, "good");
  } else if (tool === "sell") {
    if (!t) return;
    S.money += Math.round(t.spent * 0.5); S.grid[y][x] = null;
    allocatePower();
  }
  describe(x, y);
  renderSide();
}

function describe(x, y) {
  const t = S.grid[y][x], temp = S.temp[y][x].toFixed(1);
  if (!t) return info(`Boş kare (${x + 1},${y + 1})\nSıcaklık: ${temp}°C`);
  const d = DEFS[t.type], L = lvl(t), next = d.levels[t.level + 1];
  const lines = [`${d.icon} ${d.name} — seviye ${t.level + 1}/${d.levels.length}`, `Sıcaklık: ${temp}°C`];
  if (L.compute) lines.push(`İşlem: ${L.compute} birim`, `Isı üretimi: ${L.heat}`);
  if (L.cool) lines.push(`Soğutma: ${L.cool} (çevresindeki 3×3 alan)`);
  if (L.kw) lines.push(`Tüketim: ${L.kw} kW`);
  if (L.supply) lines.push(`Güç: +${L.supply} kW (şebekeye bağlı)`);
  if (L.backup) lines.push(`Yedek güç: ${L.backup} kW (sadece kesintide)`);
  if (t.broken) lines.push("⚠️ BOZUK — Onar aracıyla tamir et.");
  else if (t.hot) lines.push("🔥 Aşırı ısındı, soğumayı bekliyor.");
  else if ((t.type === "rack" || t.type === "cooler") && !t.powered) lines.push("🔌 Elektrik yetersiz, kapalı.");
  if (next) lines.push(`Yükseltme: ${fmt(next.up)} ₺`);
  info(lines.join("\n"));
}

function acceptOffer(id) {
  const o = S.offers.find(o => o.id === id);
  if (!o) return;
  if (S.rep < o.minRep) return info(`Bu müşteri en az ${o.minRep} itibar istiyor.`);
  S.offers = S.offers.filter(x => x !== o);
  S.contracts.push({ ...o, left: o.dur, slaSum: 0, slaN: 0 });
  S.everContract = true;
  log(`${o.name} ile sözleşme imzalandı: ${o.need} birim, ${o.pay} ₺/saat.`, "good");
  renderSide();
}
function declineOffer(id) { S.offers = S.offers.filter(o => o.id !== id); renderSide(); }
function cancelContract(id) {
  const c = S.contracts.find(c => c.id === id);
  if (!c) return;
  S.contracts = S.contracts.filter(x => x !== c);
  S.rep = Math.max(0, S.rep - 6); S.money -= c.pay * 5;
  log(`${c.name} sözleşmesi iptal edildi. Ceza: ${fmt(c.pay * 5)} ₺, −6 itibar.`, "bad");
  renderSide();
}

// ---------- kayıt ----------
function save(silent) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); if (!silent) log("Oyun kaydedildi.", "good"); } catch (e) { if (!silent) log("Kaydedilemedi.", "bad"); }
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && s.grid && !s.lost) return s; } catch (e) {}
  return null;
}
function newGame() {
  S = newState(); speed = 1; syncSpeed(); closeModal(); startTutorial();
  log("Yeni veri merkezine hoş geldin! Önce bir raf ve yanına bir soğutucu kur, sonra teklif kabul et.", "good");
  renderSide();
}

// ---------- arayüz ----------
const $ = id => document.getElementById(id);
const cv = $("board"), cx = cv.getContext("2d");

function info(s) { $("info").textContent = s; }
function modal(html) { $("modalBox").innerHTML = html; $("modal").classList.remove("hidden"); }
function closeModal() { $("modal").classList.add("hidden"); }
function syncSpeed() { document.querySelectorAll(".speed button").forEach(b => b.classList.toggle("on", +b.dataset.speed === speed)); }

function renderTools() {
  $("tools").innerHTML = TOOLS.map(t => {
    const d = DEFS[t.id];
    return `<button class="tool ${tool === t.id ? "on" : ""}" data-tool="${t.id}"><span>${d ? d.icon + " " : ""}${t.label}</span><small>${d ? fmt(d.cost) + " ₺" : ""} [${t.key}]</small></button>`;
  }).join("");
}

function renderLog() {
  $("log").innerHTML = S.log.map(l => `<div class="${l.cls}">${l.msg}</div>`).join("");
}

function renderSide() {
  const used = cells().reduce((a, [, , t]) => a + ((t.type === "rack" || t.type === "cooler") && t.powered && !(t.type === "rack" && (t.broken || t.hot)) ? lvl(t).kw : 0), 0);
  const sup = powerSupply();
  $("money").textContent = fmt(S.money);
  $("money").style.color = S.money < 0 ? "var(--bad)" : "";
  $("rep").textContent = S.rep.toFixed(0);
  $("power").textContent = `${used}/${sup} kW`;
  $("compute").textContent = `${fmt(S.served)}/${fmt(capacity())}`;
  $("sla").textContent = `%${Math.round(S.sla * 100)}`;
  $("sla").style.color = S.sla < 0.95 ? "var(--bad)" : "var(--good)";
  $("time").textContent = clock();

  const ev = $("event");
  if (S.event) { ev.classList.remove("hidden"); ev.textContent = `⚠️ ${S.event.name}: ${S.event.desc} (kalan ${S.event.left} saat)`; }
  else ev.classList.add("hidden");

  $("offers").innerHTML = S.offers.length ? S.offers.map(o => `
    <div class="card">
      <div class="t">${o.name}</div>
      <div class="m">${o.need} birim · ${o.pay} ₺/saat · ${o.dur / 24} gün${o.minRep ? ` · en az ${o.minRep} itibar` : ""}</div>
      <div class="m">Teklif ${o.expires - S.tick} saat sonra düşer</div>
      <div class="btns"><button onclick="acceptOffer(${o.id})" ${S.rep < o.minRep ? "disabled" : ""}>Kabul et</button><button onclick="declineOffer(${o.id})">Reddet</button></div>
    </div>`).join("") : `<div class="m">Yeni teklif bekleniyor…</div>`;

  $("contracts").innerHTML = S.contracts.length ? S.contracts.map(c => `
    <div class="card">
      <div class="t">${c.name}</div>
      <div class="m">${c.need} birim · ${c.pay} ₺/saat · ${Math.ceil(c.left / 24)} gün kaldı · hizmet %${c.slaN ? Math.round(c.slaSum / c.slaN * 100) : 100}</div>
      <div class="bar"><i style="width:${100 - c.left / c.dur * 100}%"></i></div>
      <div class="btns"><button onclick="cancelContract(${c.id})">İptal (ceza)</button></div>
    </div>`).join("") : `<div class="m">Aktif sözleşme yok.</div>`;

  $("goals").innerHTML = GOALS.map(g => `<div class="goal ${g.ok() ? "done" : ""}">${g.ok() ? "✅" : "⬜"} ${g.text}</div>`).join("") +
    `<div class="m" style="margin-top:6px">Son saat: +${fmt(S.earned)} ₺ gelir, −${fmt(S.bills)} ₺ gider</div>`;
}

function tempColor(v) {
  const k = Math.max(0, Math.min(1, (v - 20) / 40));
  const r = Math.round(40 + 215 * k), g = Math.round(120 * (1 - Math.abs(k - 0.4) * 1.6)), b = Math.round(220 * (1 - k));
  return `rgba(${r},${Math.max(0, g)},${b},${(0.12 + 0.6 * k).toFixed(2)})`;
}

function draw() {
  cx.clearRect(0, 0, cv.width, cv.height);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = x * TILE, py = y * TILE;
    cx.fillStyle = (x + y) % 2 ? "#1a1f27" : "#1d232c";
    cx.fillRect(px, py, TILE, TILE);
    cx.strokeStyle = "#262d38"; cx.strokeRect(px + .5, py + .5, TILE - 1, TILE - 1);
    const t = S.grid[y][x];
    if (t) drawDevice(t, px, py);
    if (heatView) { cx.fillStyle = tempColor(S.temp[y][x]); cx.fillRect(px, py, TILE, TILE); }
  }
  if (heatView) {
    cx.font = "11px system-ui"; cx.fillStyle = "#fff"; cx.textAlign = "right";
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) cx.fillText(S.temp[y][x].toFixed(0) + "°", x * TILE + TILE - 4, y * TILE + 13);
  }
  if (tut >= 0 && TUT[tut].tile) {
    const [tx, ty] = TUT[tut].tile, a = 0.5 + 0.5 * Math.sin(animT / 180);
    cx.strokeStyle = `rgba(255,214,10,${0.4 + 0.6 * a})`; cx.lineWidth = 4;
    cx.strokeRect(tx * TILE + 3, ty * TILE + 3, TILE - 6, TILE - 6); cx.lineWidth = 1;
  }
  if (hover) {
    cx.strokeStyle = "#58a6ff"; cx.lineWidth = 2;
    cx.strokeRect(hover.x * TILE + 1, hover.y * TILE + 1, TILE - 2, TILE - 2);
    if (tool === "cooler") { cx.setLineDash([4, 4]); cx.strokeRect((hover.x - 1) * TILE, (hover.y - 1) * TILE, TILE * 3, TILE * 3); cx.setLineDash([]); }
    cx.lineWidth = 1;
  }
}

function drawDevice(t, px, py) {
  const blink = Math.floor(animT / 300);
  if (t.type === "rack") {
    cx.fillStyle = "#2b3340"; cx.fillRect(px + 10, py + 6, 44, 52);
    cx.strokeStyle = "#4b5566"; cx.strokeRect(px + 10.5, py + 6.5, 43, 51);
    const units = 3 + t.level * 2;
    for (let i = 0; i < units; i++) {
      const uy = py + 10 + i * (46 / units);
      cx.fillStyle = "#1a2029"; cx.fillRect(px + 14, uy, 36, 46 / units - 2);
      let c = "#3fb950";
      if (t.broken) c = "#f85149"; else if (t.hot) c = (blink + i) % 2 ? "#d29922" : "#5a3d00"; else if (!t.powered) c = "#444";
      else if ((blink + i * 7 + px) % 5 === 0) c = "#9ef0a8";
      cx.fillStyle = c; cx.fillRect(px + 44, uy + 1, 3, 3);
    }
  } else if (t.type === "cooler") {
    cx.fillStyle = t.level ? "#12466e" : "#1b3a57"; cx.fillRect(px + 8, py + 8, 48, 48);
    cx.save(); cx.translate(px + 32, py + 32);
    if (t.powered) cx.rotate(animT / (t.level ? 80 : 140));
    cx.fillStyle = t.powered ? "#7cc4ff" : "#555";
    for (let i = 0; i < 4; i++) { cx.rotate(Math.PI / 2); cx.beginPath(); cx.ellipse(9, 0, 9, 4, 0, 0, Math.PI * 2); cx.fill(); }
    cx.restore();
  } else if (t.type === "trafo") {
    cx.fillStyle = evOn("outage") ? "#3a3a3a" : "#5a4a10"; cx.fillRect(px + 8, py + 8, 48, 48);
    cx.font = "28px system-ui"; cx.textAlign = "center"; cx.fillText("⚡", px + 32, py + 42);
  } else if (t.type === "gen") {
    cx.fillStyle = evOn("outage") ? "#7a3d10" : "#4a3020"; cx.fillRect(px + 6, py + 14, 52, 36);
    cx.font = "24px system-ui"; cx.textAlign = "center"; cx.fillText("🛢️", px + 32, py + 40);
  }
  if (t.level) {
    cx.fillStyle = "#58a6ff"; cx.font = "bold 11px system-ui"; cx.textAlign = "left";
    cx.fillText("S" + (t.level + 1), px + 3, py + 12);
  }
}


// ---------- eğitim ----------
const racksN = () => cells().filter(([, , t]) => t.type === "rack").length;
const coolerNearRack = () => cells().some(([x, y, t]) => t.type === "cooler" &&
  cells().some(([rx, ry, r]) => r.type === "rack" && Math.abs(rx - x) <= 1 && Math.abs(ry - y) <= 1));
const TUT = [
  { text: "<b>Hoş geldin!</b> Bir veri merkezi işletiyorsun. Şirketler sana iş getirir, sen de sunucularında bu işi çalıştırıp para kazanırsın. Birkaç adımda temelleri gösterelim.", next: true },
  { text: "Önce bir <b>sunucu rafı</b> kuralım. Raflar müşterilerin işini çalıştıran bilgisayarlardır. Soldaki <b>🗄️ Sunucu rafı</b> düğmesine tıkla.", hl: '[data-tool="rack"]', done: () => tool === "rack" },
  { text: "Şimdi zeminde <b>yanıp sönen kareye</b> tıkla. Raf 500 ₺ tutar.", hl: "#board", tile: [4, 3], done: () => racksN() >= 1 },
  { text: "Güzel! Bir raf daha kur, yine <b>yanıp sönen kareye</b> tıkla.", hl: "#board", tile: [6, 3], done: () => racksN() >= 2 },
  { text: "Raflar çalışırken ısınır. 45°C'yi geçen raf kapanır. Soldan <b>❄️ Soğutucu</b>'yu seç ve iki rafın <b>arasına</b> koy. Soğutucu çevresindeki 3×3 alanı soğutur.", hl: '[data-tool="cooler"]', tile: [5, 3], done: coolerNearRack },
  { text: "Üst çubuktaki göstergeler önemli: <b>⚡ güç</b> (kullanılan / mevcut kW) ve <b>🧮 kapasite</b> (kullanılan / toplam işlem gücü). Güç biterse raflar kapanır, <b>⚡ Trafo</b> kurarak güç eklersin.", hl: ".stats", next: true },
  { text: "Sağda bir <b>müşteri teklifi</b> var. Kaç birim kapasite istediğini ve saatte ne ödediğini gösterir. Kapasiten yetiyorsa <b>Kabul et</b>'e bas.", hl: "#offers", setup: () => { if (!S.offers.length) S.offers.push({ id: S.seq++, name: "Kekik Yazılım", need: 15, pay: 16, dur: 72, minRep: 0, expires: S.tick + 999 }); renderSide(); }, done: () => S.contracts.length > 0 },
  { text: "Sözleşme başladı! Kapasiten talebi karşıladıkça para gelir. Karşılayamazsan <b>📶 hizmet seviyesi</b> düşer ve <b>⭐ itibarın</b> erir. Yüksek itibar daha büyük müşteri getirir.", hl: ".stats", next: true },
  { text: "Isıyı görmek için <b>H</b> tuşuna bas ya da <b>Isı haritası</b> kutusunu işaretle.", hl: "#heatToggle", done: () => heatView },
  { text: "Hepsi bu! Para biriktikçe yeni raflar, soğutucular ve trafolar kur, rafları <b>Yükselt</b>. Ara sıra olaylar çıkar: sıcak hava, elektrik kesintisi, trafik patlaması. Hedef: <b>50.000 ₺</b>. Zamanı ⏩ ile hızlandırabilirsin. Kolay gelsin!", next: true, last: true },
];
let tut = -1;
function startTutorial() {
  closeModal(); tut = 0; speed = 0; syncSpeed(); tool = "inspect"; renderTools(); showTut();
}
function endTutorial() {
  tut = -1; $("tut").classList.add("hidden");
  document.querySelectorAll(".tut-hl").forEach(e => e.classList.remove("tut-hl"));
  try { localStorage.setItem(SAVE_KEY + "-tut", "1"); } catch (e) {}
  speed = 1; syncSpeed();
}
function showTut() {
  const st = TUT[tut];
  if (st.setup) st.setup();
  document.querySelectorAll(".tut-hl").forEach(e => e.classList.remove("tut-hl"));
  if (st.hl) document.querySelectorAll(st.hl).forEach(e => e.classList.add("tut-hl"));
  $("tutText").innerHTML = st.text;
  $("tutStep").textContent = `Adım ${tut + 1}/${TUT.length}`;
  $("tutNext").classList.toggle("hidden", !st.next);
  $("tutNext").textContent = st.last ? "Oynamaya başla" : "İleri";
  $("tut").classList.remove("hidden");
}
function tutAdvance() {
  if (tut < 0) return;
  if (TUT[tut].last) return endTutorial();
  tut++; showTut();
}
function tutCheck() {
  if (tut < 0) return;
  const st = TUT[tut];
  if (st.hl) document.querySelectorAll(st.hl).forEach(e => e.classList.add("tut-hl")); // yeniden çizilen öğeler için
  if (st.done && st.done()) tutAdvance();
}

function loop(ts) {
  const dt = Math.min(250, ts - lastFrame); lastFrame = ts; animT += dt;
  if (speed > 0 && !S.lost) {
    acc += dt * speed;
    while (acc >= 1000) { acc -= 1000; tick(); }
  }
  tutCheck();
  draw();
  requestAnimationFrame(loop);
}

function tileAt(e) {
  const r = cv.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left) / r.width * W), y = Math.floor((e.clientY - r.top) / r.height * H);
  return x >= 0 && y >= 0 && x < W && y < H ? { x, y } : null;
}

function help() {
  modal(`<h3>Nasıl oynanır?</h3>
  <p>Bir veri merkezi işletiyorsun. Müşterilerden gelen sözleşmeleri kabul et, onlara yetecek işlem kapasitesini sağla ve para kazan.</p>
  <ul>
    <li><b>🗄️ Sunucu rafı</b> işlem kapasitesi üretir ama elektrik yer ve ısınır.</li>
    <li><b>❄️ Soğutucu</b> çevresindeki 3×3 alanı soğutur. 45°C'yi geçen raflar kapanır, 58°C'nin üstünde bozulabilir.</li>
    <li><b>⚡ Trafo</b> +20 kW güç verir. Başlangıçta şebekeden 10 kW gelir. Güç yetmezse önce raflar kapanır.</li>
    <li><b>🛢️ Jeneratör</b> sadece şebeke kesintisinde çalışır (saatlik yakıt gideri var).</li>
    <li><b>Yükselt</b> rafları ve soğutucuları güçlendirir. <b>Onar</b> bozuk rafı tamir eder.</li>
  </ul>
  <p>Kapasite talebi karşılayamazsa hizmet seviyesi düşer, itibar erir. Yüksek itibar daha büyük müşterileri getirir.</p>
  <p><b>Kazanmak:</b> 50.000 ₺ biriktir. <b>Kaybetmek:</b> 3.000 ₺'den fazla borç ya da sıfır itibar.</p>
  <p>Kısayollar: 1–4 inşa, U yükselt, R onar, S sat, I incele, H ısı haritası, Boşluk duraklat.</p>
  <div class="buttons"><button onclick="closeModal()">Kapat</button><button onclick="startTutorial()">Eğitimi baştan izle</button></div>`);
}

function init() {
  S = load();
  if (!S) { S = newState(); setTimeout(startTutorial, 50); log("Yeni veri merkezine hoş geldin! Önce bir raf ve yanına bir soğutucu kur, sonra teklif kabul et.", "good"); }
  renderTools(); renderSide(); renderLog();
  $("tools").addEventListener("click", e => { const b = e.target.closest("[data-tool]"); if (b) { tool = b.dataset.tool; renderTools(); } });
  document.querySelectorAll(".speed button").forEach(b => b.onclick = () => { speed = +b.dataset.speed; syncSpeed(); });
  $("heatToggle").onchange = e => heatView = e.target.checked;
  $("saveBtn").onclick = () => save(false);
  $("newBtn").onclick = () => modal(`<h3>Yeni oyun</h3><p>Mevcut oyun silinsin mi?</p><div class="buttons"><button onclick="newGame()">Evet, baştan başla</button><button onclick="closeModal()">Vazgeç</button></div>`);
  $("helpBtn").onclick = help;
  $("tutNext").onclick = tutAdvance;
  $("tutSkip").onclick = endTutorial;
  cv.addEventListener("mousemove", e => { hover = tileAt(e); });
  cv.addEventListener("mouseleave", () => hover = null);
  cv.addEventListener("click", e => { const p = tileAt(e); if (!p) return; if (tool === "inspect") describe(p.x, p.y); else act(p.x, p.y); });
  cv.addEventListener("contextmenu", e => { e.preventDefault(); const p = tileAt(e); if (p) describe(p.x, p.y); });
  document.addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT") return;
    const k = e.key.toUpperCase();
    const t = TOOLS.find(t => t.key === k);
    if (t) { tool = t.id; renderTools(); }
    else if (k === "H") { heatView = !heatView; $("heatToggle").checked = heatView; }
    else if (e.code === "Space") { e.preventDefault(); speed = speed ? 0 : 1; syncSpeed(); }
  });
  window.addEventListener("beforeunload", () => save(true));
  requestAnimationFrame(ts => { lastFrame = ts; loop(ts); });
}
init();
