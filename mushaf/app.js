"use strict";
/* মুসহাফ পড়া ও শব্দ-অভিধান — স্বতন্ত্র অ্যাপ (মিউজের বাইরে)।
   সব তথ্য অ্যাপের নিজের ফাইলে; দাগ/শেষ-পড়া ফোনের localStorage-এ। */
const $app = document.getElementById("app");
const BN = "০১২৩৪৫৬৭৮৯", AR = "٠١٢٣٤٥٦٧٨٩";
const bnNum = (n) => String(n).replace(/\d/g, (d) => BN[+d]);
const arNum = (n) => String(n).replace(/\d/g, (d) => AR[+d]);
const parseNum = (s) => {
  const c = String(s || "").replace(/[০-৯٠-٩]/g, (d) => {
    const i = BN.indexOf(d); return i >= 0 ? i : AR.indexOf(d);
  });
  const n = Number(c.replace(/[^\d]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/* ছোট কালো গোল ওয়াকফ চিহ্ন দেখানো হবে না (ব্যবহারকারীর নির্দেশ) */
const cleanArabic = (t) => String(t || "").replace(/[\u06d6-\u06e4\u06e8-\u06ed]/g, "");
const ALLAH_RE = /ٱللَّه|اللَّه|لِلَّه|بِٱللَّه|وَٱللَّه|فَٱللَّه|تَٱللَّه/;

/* ---------- অবস্থা (ফোনে জমা) ---------- */
const LS_KEY = "mushaf-state-v1";
let state = { marks: [], ayahMarks: [], specialAyahs: [], lastWordId: null, dictBook: "wasit", tafsirBook: "ibnkathir", readMode: "tilawat", fontSize: 30, autoSpeed: 0 };
function saveState() { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {} }
async function loadState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) { state = Object.assign(state, JSON.parse(raw)); return; }
  } catch (e) {}
  /* প্রথমবার: আগের অ্যাপ থেকে আনা দাগ ও শেষ-পড়া বসিয়ে দেওয়া */
  try {
    const r = await fetch("./seed-user-data.json");
    if (r.ok) {
      const seed = await r.json();
      if (Array.isArray(seed.marks)) state.marks = seed.marks;
      if (seed.lastWordId) state.lastWordId = seed.lastWordId;
    }
  } catch (e) {}
  saveState();
}
const markOf = (wordId) => state.marks.find((m) => m.wordId === wordId);
const ayahMarkOf = (surah, ayah) => (state.ayahMarks || []).find((m) => m.surah === surah && m.ayah === ayah);
const revCount = () => state.marks.length + (state.ayahMarks || []).length;
const specialOf = (surah, ayah) => (state.specialAyahs || []).find((m) => m.surah === surah && m.ayah === ayah);
function toast(msg) {
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

/* ---------- তথ্য লোড (আলাদা আলাদা, দ্রুত খোলার জন্য) ---------- */
const cache = new Map();
async function fetchJson(url) {
  if (cache.has(url)) return cache.get(url);
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, i ? { cache: "reload" } : undefined);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const data = await r.json();
      cache.set(url, data);
      return data;
    } catch (e) {
      lastErr = e;
      await new Promise((res) => setTimeout(res, 600 * (i + 1)));
    }
  }
  throw lastErr;
}
let META = null;
const surahMeta = (n) => META.surahs.find((s) => s.n === n);
function dictShardFor(lemma) {
  let h = 0;
  for (const ch of String(lemma)) h = (Math.imul(h, 31) + ch.codePointAt(0)) >>> 0;
  return h % 64;
}
const loadSurah = (n) => fetchJson(`./data/surahs/${n}.json`);
const loadIntro = (n) => fetchJson(`./data/intro/${n}.json`);
const loadTafsir = (n) => fetchJson(`./data/tafsir/${n}.json`);
const loadIrab = (n) => fetchJson(`./data/irab/${n}.json`);
const loadDictEntry = async (lemma) => {
  const shard = String(dictShardFor(lemma)).padStart(2, "0");
  const data = await fetchJson(`./data/dict/shards/${shard}.json`);
  return data[lemma] || null;
};
function errorBox(retryHash) {
  return `<div class="error-box"><p>লোড করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।</p>
    <button class="btn primary" onclick="location.hash='${retryHash}';location.reload()">আবার চেষ্টা করুন</button></div>`;
}
function bottomNav(active) {
  const item = (hash, label, key) =>
    `<a href="${hash}" class="${active === key ? "on" : ""}">${label}</a>`;
  return `<nav class="bottom-nav"><a href="../">আমল</a>${item("#/", "আল কুরআন", "home")}${item("#/surah/1", "পড়ুন", "read")}${item("#/special", `বিশেষ আয়াত (${bnNum((state.specialAyahs || []).length)})`, "special")}${item("#/revision", `রিভিশন (${bnNum(revCount())})`, "revision")}</nav>`;
}


/* ---------- অটো স্ক্রল (ধীরে ধীরে নিজে নিজে উপরে ওঠা) ---------- */
const AUTO_SPEEDS = [
  { label: "ধীরে", px: 14 },
  { label: "মাঝারি", px: 28 },
  { label: "দ্রুত", px: 48 },
];
const auto = { on: false, paused: false, raf: null, last: 0, y: 0, vel: 0, maxY: 0, maxAt: 0 };
function autoSpeedIdx() {
  const i = Number(state.autoSpeed);
  return Number.isInteger(i) && i >= 0 && i < AUTO_SPEEDS.length ? i : 0;
}
function autoScrollHtml() {
  return `<div class="auto-scroll" id="auto-scroll" role="group" aria-label="অটো স্ক্রল">
    <button type="button" class="auto-main" id="auto-toggle">▶ অটো স্ক্রল</button>
    <span class="auto-speed">
      <button type="button" id="auto-slower" aria-label="গতি কমান">−</button>
      <span id="auto-speed-label">${AUTO_SPEEDS[autoSpeedIdx()].label}</span>
      <button type="button" id="auto-faster" aria-label="গতি বাড়ান">+</button>
    </span>
  </div>`;
}
function updateAutoBtn() {
  const btn = document.getElementById("auto-toggle");
  const label = document.getElementById("auto-speed-label");
  if (label) label.textContent = AUTO_SPEEDS[autoSpeedIdx()].label;
  if (!btn) return;
  btn.textContent = !auto.on ? "▶ অটো স্ক্রল" : auto.paused ? "▶ আবার চালান" : "⏸ থামান";
  btn.classList.toggle("running", auto.on && !auto.paused);
  const slower = document.getElementById("auto-slower");
  const faster = document.getElementById("auto-faster");
  if (slower) slower.disabled = autoSpeedIdx() === 0;
  if (faster) faster.disabled = autoSpeedIdx() === AUTO_SPEEDS.length - 1;
}
function autoMaxY(ts) {
  /* প্রতি ফ্রেমে পাতার উচ্চতা মাপলে ঝাঁকুনি হয় — আধা সেকেন্ডে একবার মাপি */
  if (!auto.maxAt || ts - auto.maxAt > 500) {
    auto.maxY = document.documentElement.scrollHeight - window.innerHeight;
    auto.maxAt = ts;
  }
  return auto.maxY;
}
function autoStep(ts) {
  if (!auto.on || auto.paused) return;
  if (!auto.last) auto.last = ts;
  const dt = Math.min(50, ts - auto.last);
  auto.last = ts;
  /* গতি হঠাৎ না বেড়ে ধীরে ধীরে লক্ষ্য গতিতে ওঠে; অবস্থান ভগ্নাংশে রাখায়
     প্রতি ফ্রেমে সমানভাবে এগোয়, ধাপে ধাপে ঝাঁকুনি হয় না */
  const target = AUTO_SPEEDS[autoSpeedIdx()].px;
  auto.vel += (target - auto.vel) * Math.min(1, dt / 220);
  auto.y += (auto.vel * dt) / 1000;
  const maxY = autoMaxY(ts);
  if (auto.y >= maxY - 2) {
    window.scrollTo(0, maxY);
    stopAuto();
    toast("সূরা শেষ — অটো স্ক্রল থামল।");
    return;
  }
  window.scrollTo(0, auto.y);
  auto.raf = requestAnimationFrame(autoStep);
}
function startAuto() {
  const maxY = document.documentElement.scrollHeight - window.innerHeight;
  if (window.scrollY >= maxY - 2) { toast("সূরার শেষে আছেন — উপরে উঠে আবার চালান।"); return; }
  auto.on = true; auto.paused = false; auto.last = 0;
  auto.y = window.scrollY; auto.vel = 0; auto.maxY = maxY; auto.maxAt = performance.now();
  cancelAnimationFrame(auto.raf);
  auto.raf = requestAnimationFrame(autoStep);
  updateAutoBtn();
}
function pauseAuto() {
  if (!auto.on || auto.paused) return;
  auto.paused = true;
  cancelAnimationFrame(auto.raf);
  updateAutoBtn();
}
function stopAuto() {
  auto.on = false; auto.paused = false;
  cancelAnimationFrame(auto.raf);
  updateAutoBtn();
}
function bindAutoScroll() {
  const btn = document.getElementById("auto-toggle");
  if (!btn) return;
  btn.addEventListener("click", () => {
    if (!auto.on || auto.paused) startAuto();
    else pauseAuto();
  });
  const setSpeed = (d) => {
    state.autoSpeed = Math.min(AUTO_SPEEDS.length - 1, Math.max(0, autoSpeedIdx() + d));
    saveState(); updateAutoBtn();
  };
  document.getElementById("auto-slower").addEventListener("click", () => setSpeed(-1));
  document.getElementById("auto-faster").addEventListener("click", () => setSpeed(1));
  updateAutoBtn();
}
/* হাতে টানলে / চাকা ঘোরালে অটো স্ক্রল থেমে যাবে */
window.addEventListener("wheel", () => pauseAuto(), { passive: true });
window.addEventListener("touchmove", (e) => {
  if (!e.target.closest || !e.target.closest(".panel")) pauseAuto();
}, { passive: true });
document.addEventListener("visibilitychange", () => { if (document.hidden) pauseAuto(); });

/* ---------- হোম ---------- */
let homeTab = "surah", homeQuery = "";
function lastReadInfo() {
  if (!state.lastWordId) return null;
  const [s, a] = state.lastWordId.split(":").map(Number);
  const meta = surahMeta(s);
  return meta ? { s, a, meta } : null;
}
function homeListHtml() {
  let listHtml = "";
  if (homeTab === "surah") {
    const q = homeQuery.trim();
    const rows = META.surahs.filter((s) =>
      !q || s.bn.includes(q) || s.meaning.includes(q) || String(s.n) === q || bnNum(s.n) === q);
    listHtml = `<div class="surah-grid">${rows.map((s) => `
      <a class="surah-card" href="#/surah/${s.n}">
        <span class="diamond"><span>${bnNum(s.n)}</span></span>
        <span class="grow"><span class="name">${esc(s.bn)}</span>
        <span class="meaning">${esc(s.meaning)}</span></span>
        <span class="card-ar"><span class="ar arabic" dir="rtl">${esc(s.ar.replace("سُورَةُ ", ""))}</span>
        <span class="meta">${esc(s.revelation)} · ${bnNum(s.ayahCount)} আয়াত</span></span>
      </a>`).join("") || '<p class="hint">কিছু পাওয়া যায়নি।</p>'}</div>`;
  } else if (homeTab === "page" || homeTab === "para" || homeTab === "hizb" || homeTab === "ruku") {
    const key = { page: "pageStarts", para: "paraStarts", hizb: "hizbStarts", ruku: "rukuStarts" }[homeTab];
    const label = { page: "পৃষ্ঠা", para: "পারা", hizb: "হিযব", ruku: "রুকু" }[homeTab];
    const items = [];
    if (homeTab === "ruku") {
      for (const s of META.surahs)
        (s.rukuStarts || []).forEach((ayah, i) =>
          items.push({ title: `${esc(s.bn)} · রুকু ${bnNum(i + 1)}`, sub: `আয়াত ${bnNum(ayah)} থেকে`, href: `#/surah/${s.n}?ayah=${ayah}` }));
    } else {
      const seen = new Map();
      for (const s of META.surahs)
        for (const [num, ayah] of Object.entries(s[key] || {}))
          if (!seen.has(+num)) seen.set(+num, { s, ayah });
      for (const num of [...seen.keys()].sort((a, b) => a - b)) {
        const { s, ayah } = seen.get(num);
        items.push({ title: `${label} ${bnNum(num)}`, sub: `${esc(s.bn)} · আয়াত ${bnNum(ayah)}`, href: `#/surah/${s.n}?ayah=${ayah}` });
      }
    }
    listHtml = `<div class="grid-list">${items.map((it) =>
      `<a class="grid-item" href="${it.href}">${it.title}<small>${it.sub}</small></a>`).join("")}</div>`;
  }
  return listHtml;
}
function renderHome() {
  const lr = lastReadInfo();
  const quick = [36, 32, 49, 1];
  const tab = (key, label) =>
    `<button class="tab ${homeTab === key ? "on" : ""}" data-hometab="${key}">${label}</button>`;
  $app.innerHTML = `
  <header class="hero">
    <div class="head-row"><a class="pill-link" href="../">‹ আমল</a><span class="spacer"></span>
    <a class="pill-link gold" href="#/special">বিশেষ আয়াত (${bnNum((state.specialAyahs || []).length)})</a><a class="pill-link gold" href="#/revision">রিভিশন (${bnNum(revCount())})</a></div>
    <h1>আল কুরআন</h1>
    <p class="hero-sub">১১৪টি সূরা · অনুবাদ, তাফসীর ও তেলাওয়াত</p>
    <div class="hero-search"><span class="search-icon">⌕</span>
    <input class="search" id="home-search" type="search" placeholder="সূরার নাম বা নম্বর লিখুন" value="${esc(homeQuery)}"></div>
  </header>
  <main class="wrap home-wrap">
    <div class="home-tabs">${tab("surah", "সূরাসমূহ")}${tab("para", "পারা")}${tab("page", "পৃষ্ঠা")}</div>
    ${lr ? `<a class="last-read" href="#/surah/${lr.s}?ayah=${lr.a}&word=${encodeURIComponent(state.lastWordId)}">
      <span class="lr-icon">▤</span>
      <span class="grow"><small>যেখানে ছিলেন</small><b>সূরা ${esc(lr.meta.bn)}, আয়াত ${bnNum(lr.a)} / ${bnNum(lr.meta.ayahCount)}</b></span>
      <span class="lr-go">পড়া চালিয়ে যান →</span></a>` : ""}
    <div class="home-mode-row"><span>সূরা যেভাবে খুলবে</span>
      <div class="mode-toggle">
        <button class="tab ${state.readMode === "ayah" ? "on" : ""}" data-homemode="ayah">অনুবাদ</button>
        <button class="tab ${state.readMode !== "ayah" ? "on" : ""}" data-homemode="tilawat">তেলাওয়াত</button>
      </div></div>
    <div id="home-list">${homeListHtml()}</div>
    <section class="section"><h2>কুইক লিঙ্ক</h2>
      <div class="chips">${quick.map((n) => `<a class="chip" href="#/surah/${n}">সূরা ${esc(surahMeta(n).bn)}</a>`).join("")}</div>
    </section>
  </main>${bottomNav("home")}`;
  /* ট্যাব/খোঁজে শুধু তালিকাটুকু বদলায় — পুরো পাতা আবার তৈরি হয় না,
     তাই লেখার সময় ঝাঁকুনি বা ফোকাস হারানো হয় না */
  const refreshHomeList = () => {
    document.querySelectorAll("[data-hometab]").forEach((b) =>
      b.classList.toggle("on", b.dataset.hometab === homeTab));
    const list = document.getElementById("home-list");
    if (list) list.innerHTML = homeListHtml();
  };
  document.querySelectorAll("[data-hometab]").forEach((b) =>
    b.addEventListener("click", () => { homeTab = b.dataset.hometab; refreshHomeList(); }));
  document.querySelectorAll("[data-homemode]").forEach((b) =>
    b.addEventListener("click", () => {
      state.readMode = b.dataset.homemode; saveState();
      document.querySelectorAll("[data-homemode]").forEach((x) =>
        x.classList.toggle("on", x.dataset.homemode === state.readMode));
    }));
  const search = document.getElementById("home-search");
  let searchTimer = null;
  search.addEventListener("input", () => {
    homeQuery = search.value; homeTab = "surah";
    clearTimeout(searchTimer);
    searchTimer = setTimeout(refreshHomeList, 90);
  });
  window.scrollTo(0, 0);
}

/* ---------- পড়ার পর্দা ---------- */
let cur = null; /* {n, meta, data, intro, introTab, introOpen, selectedId, panelTab, pickedLine} */
function prevNextHtml(n) {
  const prev = n > 1 ? surahMeta(n - 1) : null;
  const next = n < 114 ? surahMeta(n + 1) : null;
  return `<div class="prevnext">
    ${prev ? `<a class="pn" href="#/surah/${prev.n}">← আগের সূরা<small>${bnNum(prev.n)}. ${esc(prev.bn)}</small></a>`
           : `<span class="pn disabled">← আগের সূরা<small>আর নেই</small></span>`}
    ${next ? `<a class="pn next" href="#/surah/${next.n}">পরের সূরা →<small>${bnNum(next.n)}. ${esc(next.bn)}</small></a>`
           : `<span class="pn next disabled">পরের সূরা →<small>আর নেই</small></span>`}
  </div>`;
}
function smartNavHtml(n) {
  return `<form class="smartnav" id="smartnav">
    <label>সূরা <select id="sn-surah">${META.surahs.map((s) =>
      `<option value="${s.n}" ${s.n === n ? "selected" : ""}>${bnNum(s.n)}. ${esc(s.bn)}</option>`).join("")}</select></label>
    <label>আয়াত <input id="sn-ayah" inputmode="numeric" placeholder="নম্বর"></label>
    <label>মুসহাফের পৃষ্ঠা <input id="sn-page" inputmode="numeric" placeholder="১–৬০৪"></label>
    <label>পারা <input id="sn-para" inputmode="numeric" placeholder="১–৩০"></label>
    <button class="btn primary" type="submit">যান</button>
  </form>`;
}
function bindSmartNav(n) {
  document.getElementById("smartnav").addEventListener("submit", (e) => {
    e.preventDefault();
    const page = parseNum(document.getElementById("sn-page").value);
    const para = parseNum(document.getElementById("sn-para").value);
    const ayah = parseNum(document.getElementById("sn-ayah").value);
    const surah = +document.getElementById("sn-surah").value;
    const jump = (key, num) => {
      for (const s of META.surahs)
        if (s[key] && s[key][num]) return `#/surah/${s.n}?ayah=${s[key][num]}`;
      return null;
    };
    let target = null;
    if (page) target = jump("pageStarts", Math.min(page, 604));
    else if (para) target = jump("paraStarts", Math.min(para, 30));
    else target = `#/surah/${surah}` + (ayah ? `?ayah=${ayah}` : "");
    if (target) location.hash = target;
  });
}
function introHtml() {
  if (!cur.intro) return `<section class="card"><p class="hint">সূরা পরিচিতি লোড হচ্ছে…</p></section>`;
  const intro = cur.intro, tab = cur.introTab;
  const bookBtn = (key, label) =>
    `<button class="tab ${tab === key ? "gold-on" : ""}" data-introtab="${key}">${label}</button>`;
  let body = "";
  if (tab === "bn") {
    body = `<div class="intro-text">${esc(intro.bn)}</div>
      <p class="source">${esc(intro.bnSource || "")}</p>`;
  } else {
    const b = intro[tab] || {};
    const bookName = tab === "ibnkathir" ? "তাফসীরে ইবনে কাসীর" : "তাফসীরে বাগাবী (মাআলিমুত তানযীল)";
    body = b.text
      ? `<div class="intro-ar arabic" dir="rtl">${esc(b.text)}</div>
         <p class="source">${bookName}${b.ref ? " · " + esc(b.ref) : ""}${b.url ? ` · <a href="${esc(b.url)}" target="_blank" rel="noopener">শামেলায় দেখুন</a>` : ""}</p>`
      : `<p class="hint">এই বইয়ে এই সূরার আলাদা পরিচিতি পাওয়া যায়নি।</p>`;
  }
  return `<section class="card" aria-label="সূরা পরিচিতি">
    <div class="card-head"><h2>সূরা পরিচিতি — ${esc(cur.meta.bn)}</h2><span class="spacer"></span>
    <button class="btn" id="intro-toggle">${cur.introOpen ? "পরিচিতি লুকান" : "পরিচিতি দেখুন"}</button></div>
    ${cur.introOpen ? `
      ${intro.tawzihulMissing ? `<div class="notice">তাওযীহুল কুরআনে এই সূরার আলাদা পরিচিতি নেই; তাই এখানে তাফসীরে ইবনে কাসীর থেকে সূরার পরিচিতি/ফযীলতের হুবহু আরবি ইবারত দেওয়া হলো। বাগাবীর ইবারতও পাশের বোতামে আছে।</div>` : ""}
      <div class="tabs">${bookBtn("bn", "বাংলায় (তাওযীহুল কুরআন)")}${bookBtn("ibnkathir", "ইবনে কাসীর")}${bookBtn("baghawi", "বাগাবী")}</div>
      ${body}` : ""}
  </section>`;
}
function sheetsHtml() {
  const pages = new Map();
  for (const ayah of cur.data.ayahs) {
    const p = ayah.page || cur.meta.pages[0];
    if (!pages.has(p)) pages.set(p, []);
    pages.get(p).push(ayah);
  }
  const marked = new Set(state.marks.map((m) => m.wordId));
  const ayahMarked = new Set((state.ayahMarks || []).filter((m) => m.surah === cur.n).map((m) => m.ayah));
  const specialSet = new Set((state.specialAyahs || []).filter((m) => m.surah === cur.n).map((m) => m.ayah));
  let first = true, prevAyah = null, html = "";
  for (const [page, ayahs] of pages) {
    html += `<section class="sheet" aria-label="মুসহাফের পৃষ্ঠা ${bnNum(page)}">`;
    if (first && cur.n !== 1 && cur.n !== 9)
      html += `<p class="bismillah arabic" dir="rtl" aria-label="বিসমিল্লাহির রাহমানির রাহীম">بِسْمِ <span class="allah">ٱللَّهِ</span> ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ</p>`;
    first = false;
    if (state.readMode === "ayah") {
      for (const ayah of ayahs) {
        if (prevAyah && ayah.juz && prevAyah.juz && ayah.juz !== prevAyah.juz)
          html += `<p class="mode-juz"><span class="juz-pill">الجزء · পারা ${bnNum(ayah.juz)} শুরু</span></p>`;
        html += `<div class="ayah-block${ayahMarked.has(ayah.n) ? " ayah-marked" : ""}${specialSet.has(ayah.n) ? " ayah-special" : ""}"><div class="mushaf arabic">`;
        for (const w of ayah.words) {
          const cls = ["word", w.id === cur.selectedId ? "selected" : "", marked.has(w.id) ? "marked" : "", ayahMarked.has(ayah.n) ? "ayah-marked-word" : "", ALLAH_RE.test(w.arabic) ? "allah" : ""].join(" ");
          html += `<span class="${cls}" data-word="${w.id}" role="button" tabindex="0" aria-label="${esc(cleanArabic(w.arabic))} — ${esc(w.bn)}">${esc(cleanArabic(w.arabic))}</span> `;
        }
        html += `<span class="ayah-num${ayahMarked.has(ayah.n) ? " ayah-marked-num" : ""}${specialSet.has(ayah.n) ? " ayah-special-num" : ""}" id="ayah-${ayah.n}" data-ayah="${ayah.n}" role="button" tabindex="0" title="অনুবাদ ও তাফসীর">${arNum(ayah.n)}</span></div>`;
        html += `<div class="ayah-actions"><span class="ayah-badge">${bnNum(ayah.n)}</span><span class="spacer"></span>
          <button type="button" class="tafsir-btn" data-tafsir-ayah="${ayah.n}">▤ তাফসীর</button></div>`;
        html += `<p class="ayah-trans"><span class="ayah-trans-num">আয়াত ${bnNum(ayah.n)}:</span> ${esc(ayah.translation || "")}</p>
          <p class="trans-source">তাওযীহুল কুরআন</p></div>`;
        prevAyah = ayah;
      }
      html += `<p class="page-foot">— পৃষ্ঠা ${bnNum(page)} —</p></section>`;
      continue;
    }
    html += `<div class="mushaf arabic">`;
    for (const ayah of ayahs) {
      // তিলাওয়াতের প্রবাহের মাঝে পারা/হিযবের চিপ নয় — পারার তথ্য শিরোনামের চিপে আছে।
      for (const w of ayah.words) {
        const cls = ["word",
          w.id === cur.selectedId ? "selected" : "",
          marked.has(w.id) ? "marked" : "", ayahMarked.has(ayah.n) ? "ayah-marked-word" : "",
          ALLAH_RE.test(w.arabic) ? "allah" : ""].join(" ");
        html += `<span class="${cls}" data-word="${w.id}" role="button" tabindex="0" aria-label="${esc(cleanArabic(w.arabic))} — ${esc(w.bn)}">${esc(cleanArabic(w.arabic))}</span> `;
      }
      html += `<span class="ayah-num${ayahMarked.has(ayah.n) ? " ayah-marked-num" : ""}${specialSet.has(ayah.n) ? " ayah-special-num" : ""}" id="ayah-${ayah.n}" data-ayah="${ayah.n}" role="button" tabindex="0" title="অনুবাদ ও তাফসীর">${arNum(ayah.n)}</span> `;
      prevAyah = ayah;
    }
    html += `</div><p class="page-foot">— পৃষ্ঠা ${bnNum(page)} —</p></section>`;
  }
  return html;
}
async function renderSurah(n, params) {
  const meta = surahMeta(n);
  if (!meta) { location.hash = "#/"; return; }
  $app.innerHTML = `<p class="loading">সূরা ${esc(meta.bn)} লোড হচ্ছে…</p>${bottomNav("read")}`;
  let data;
  try { data = await loadSurah(n); }
  catch (e) { $app.innerHTML = errorBox(`#/surah/${n}`) + bottomNav("read"); return; }
  cur = { n, meta, data, intro: null, introTab: "bn", introOpen: false, jumpOpen: false, noteOpen: false,
          selectedId: params.get("word") || null, panelTab: "meaning", pickedLine: null };
  const pages = meta.pages;
  const pageText = pages.length > 1 ? `${bnNum(pages[0])}–${bnNum(pages[pages.length - 1])}` : bnNum(pages[0]);
  $app.innerHTML = `
  <header class="surah-head compact">
    <a class="pill-link dark" href="#/" aria-label="সূরা বেছে নিন">‹ সূরা</a>
    <h1 class="compact-title">সূরা ${esc(meta.bn)} <span class="compact-ar arabic" dir="rtl">${esc(meta.ar.replace("سُورَةُ ", ""))}</span></h1>
    <div class="mode-toggle compact-mode" role="group" aria-label="পড়ার ধাঁচ">
      <button class="tab ${state.readMode === "ayah" ? "on" : ""}" data-readmode="ayah">অনুবাদ</button>
      <button class="tab ${state.readMode !== "ayah" ? "on" : ""}" data-readmode="tilawat">তেলাওয়াত</button>
    </div>
    <button class="btn menu-btn" id="menu-btn" aria-expanded="false">আরও ▾</button>
  </header>
  <main class="wrap read-wrap">
    <div id="menu-slot" hidden>
      <div class="chips center">
        <span class="info-chip">${esc(meta.meaning)}</span>
        <span class="info-chip">${esc(meta.revelation)}</span>
        <span class="info-chip">${bnNum(meta.ayahCount)} আয়াত</span>
        <span class="info-chip">পারা ${esc(String(meta.para).replace(/\d/g, (d) => BN[+d]))}</span>
        <span class="info-chip">পৃষ্ঠা ${pageText}</span>
      </div>
      <div class="read-controls">
        <div class="more-row">
          <button class="btn" id="intro-open-btn">সূরা পরিচিতি</button>
          <button class="btn" id="jump-open-btn">আয়াত / পৃষ্ঠা / পারায় যান</button>
          <a class="pill-link dark gold" href="#/special">বিশেষ আয়াত (${bnNum((state.specialAyahs || []).length)})</a><a class="pill-link dark gold" href="#/revision">রিভিশন (${bnNum(revCount())})</a>
        </div>
        <div class="font-ctl" aria-label="অক্ষরের আকার">
          <button class="tab" id="font-down" aria-label="অক্ষর ছোট">অ−</button>
          <button class="tab" id="font-up" aria-label="অক্ষর বড়">অ+</button>
        </div>
      </div>
      <p class="hint small-hint">শব্দে টিপ দিলে অর্থ-অভিধান, আয়াত নম্বরে টিপ দিলে অনুবাদ-তাফসীর খুলবে।</p>
    </div>
    <div id="jump-slot" hidden>${smartNavHtml(n)}</div>
    <div id="intro-slot" hidden>${introHtml()}</div>
    <div class="read-layout">
      <aside class="side-list" aria-label="সূরা ও আয়াত তালিকা">
        <h3>সূরা</h3>
        <div class="side-surahs">${META.surahs.map((x) =>
          `<a class="${x.n === n ? "on" : ""}" href="#/surah/${x.n}">${bnNum(x.n)}. ${esc(x.bn)}</a>`).join("")}</div>
        <h3>আয়াত</h3>
        <div class="side-ayahs">${data.ayahs.map((a) =>
          `<a href="#/surah/${n}?ayah=${a.n}">${bnNum(a.n)}</a>`).join("")}</div>
      </aside>
      <div class="read-main">
    <div class="read-grid">
      <div id="sheets" style="--mushaf-size:${state.fontSize || 30}px">${sheetsHtml()}</div>
      <div id="panel-slot"></div>
    </div>
    ${prevNextHtml(n)}
      </div>
    </div>
  </main>${autoScrollHtml()}${bottomNav("read")}`;
  bindSmartNav(n);
  document.getElementById("menu-btn").addEventListener("click", (e) => {
    const el = document.getElementById("menu-slot"); el.hidden = !el.hidden;
    e.currentTarget.setAttribute("aria-expanded", String(!el.hidden));
    e.currentTarget.textContent = el.hidden ? "আরও ▾" : "আরও ▴";
  });
  document.getElementById("jump-open-btn").addEventListener("click", () => {
    const el = document.getElementById("jump-slot"); el.hidden = !el.hidden;
  });
  document.getElementById("intro-open-btn").addEventListener("click", () => {
    cur.introOpen = !cur.introOpen;
    const el = document.getElementById("intro-slot"); el.hidden = !cur.introOpen;
    if (cur.introOpen) refreshIntro();
  });
  const setFont = (d) => {
    state.fontSize = Math.min(40, Math.max(24, (state.fontSize || 30) + d)); saveState();
    document.getElementById("sheets").style.setProperty("--mushaf-size", state.fontSize + "px");
  };
  document.getElementById("font-down").addEventListener("click", () => setFont(-2));
  document.getElementById("font-up").addEventListener("click", () => setFont(2));
  document.querySelectorAll("[data-readmode]").forEach((b) =>
    b.addEventListener("click", () => {
      if (state.readMode === b.dataset.readmode) return;
      state.readMode = b.dataset.readmode; saveState();
      document.querySelectorAll("[data-readmode]").forEach((x) =>
        x.classList.toggle("on", x.dataset.readmode === state.readMode));
      const sheets = document.getElementById("sheets");
      /* ধাঁচ বদলালেও যে আয়াত পড়ছিলেন সেখানেই থাকুন, জায়গা হারাবেন না */
      let anchorAyah = null;
      for (const el of sheets.querySelectorAll("[data-ayah]")) {
        if (el.getBoundingClientRect().bottom > 90) { anchorAyah = el.dataset.ayah; break; }
      }
      sheets.classList.add("sheets-swap");
      sheets.innerHTML = sheetsHtml();
      bindWords();
      if (anchorAyah) {
        const el = document.getElementById("ayah-" + anchorAyah);
        if (el) window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 90);
      }
      requestAnimationFrame(() => sheets.classList.remove("sheets-swap"));
    }));
  bindWords();
  bindAutoScroll();
  // সোয়াইপ: বাঁয়ে টানলে পরের সূরা, ডানে টানলে আগের সূরা (মুসহাফের মতো)
  let touchX = null, touchY = null;
  const sheetsEl = document.getElementById("sheets");
  sheetsEl.addEventListener("touchstart", (e) => {
    touchX = e.changedTouches[0].clientX; touchY = e.changedTouches[0].clientY;
  }, { passive: true });
  sheetsEl.addEventListener("touchend", (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    const dy = e.changedTouches[0].clientY - touchY;
    touchX = touchY = null;
    if (Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0 && n < 114) location.hash = `#/surah/${n + 1}`;
    else if (dx > 0 && n > 1) location.hash = `#/surah/${n - 1}`;
  }, { passive: true });
  renderPanel();
  loadIntro(n).then((intro) => {
    if (!cur || cur.n !== n) return;
    cur.intro = intro;
    if (intro.tawzihulMissing) cur.introTab = "ibnkathir";
    refreshIntro();
  }).catch(() => {
    const slot = document.getElementById("intro-slot");
    if (slot) slot.innerHTML = `<section class="card"><p class="hint">পরিচিতি লোড করা যায়নি। <button class="btn" onclick="location.reload()">আবার চেষ্টা করুন</button></p></section>`;
  });
  const ayahParam = parseNum(params.get("ayah"));
  window.scrollTo(0, 0);
  if (cur.selectedId) selectWord(cur.selectedId, false);
  else if (ayahParam) {
    const el = document.getElementById("ayah-" + ayahParam);
    if (el) setTimeout(() => el.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" }), 60);
  }
  /* আগের/পরের সূরা ফাঁকে আগে থেকে নামিয়ে রাখি — সোয়াইপ বা বোতামে
     গেলে অপেক্ষা ছাড়াই খুলবে */
  const prefetch = () => {
    if (n > 1) loadSurah(n - 1).catch(() => {});
    if (n < 114) loadSurah(n + 1).catch(() => {});
  };
  if ("requestIdleCallback" in window) requestIdleCallback(prefetch, { timeout: 2500 });
  else setTimeout(prefetch, 1200);
}
function refreshIntro() {
  const slot = document.getElementById("intro-slot");
  if (!slot) return;
  slot.innerHTML = introHtml();
  document.querySelectorAll("[data-introtab]").forEach((b) =>
    b.addEventListener("click", () => { cur.introTab = b.dataset.introtab; refreshIntro(); }));
  const t = document.getElementById("intro-toggle");
  if (t) t.addEventListener("click", () => { cur.introOpen = !cur.introOpen; const slot2=document.getElementById("intro-slot"); if(slot2) slot2.hidden=!cur.introOpen; refreshIntro(); });
}
function bindWords() {
  /* প্রতিটি শব্দে আলাদা শ্রোতা নয় — পাতায় একটাই শ্রোতা।
     বড় সূরায় হাজার হাজার শব্দ থাকলেও চাপে দেরি হয় না। */
  const sheets = document.getElementById("sheets");
  if (!sheets || sheets.dataset.bound) return;
  sheets.dataset.bound = "1";
  const openAyah = (num, tab) => {
    const ayah = cur.data.ayahs.find((a) => a.n === +num);
    if (ayah && ayah.words[0]) { cur.panelTab = tab; selectWord(ayah.words[0].id, true); }
  };
  sheets.addEventListener("click", (e) => {
    const tafsirBtn = e.target.closest("[data-tafsir-ayah]");
    if (tafsirBtn) { openAyah(tafsirBtn.dataset.tafsirAyah, "tafsir"); return; }
    const word = e.target.closest("[data-word]");
    if (word) { selectWord(word.dataset.word, true); return; }
    const ayahNum = e.target.closest("[data-ayah]");
    if (ayahNum) openAyah(ayahNum.dataset.ayah, "translation");
  });
  sheets.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const word = e.target.closest("[data-word]");
    if (word) { e.preventDefault(); selectWord(word.dataset.word, true); }
  });
}
function findWord(wordId) {
  if (!cur) return null;
  for (const ayah of cur.data.ayahs)
    for (const w of ayah.words) if (w.id === wordId) return { word: w, ayah };
  return null;
}
function selectWord(wordId, openPanel) {
  if (openPanel) pauseAuto();
  const prevSelected = cur.selectedId;
  cur.selectedId = wordId;
  cur.pickedLine = null;
  state.lastWordId = wordId; saveState();
  /* সব শব্দ না ঘেঁটে শুধু আগের ও নতুন শব্দের রং বদলাই */
  if (prevSelected && prevSelected !== wordId) {
    const prev = document.querySelector(`[data-word="${CSS.escape(prevSelected)}"]`);
    if (prev) prev.classList.remove("selected");
  }
  const next = document.querySelector(`[data-word="${CSS.escape(wordId)}"]`);
  if (next) next.classList.add("selected");
  renderPanel(openPanel);
}

/* ---------- শব্দের প্যানেল ---------- */
function bookLinesHtml(text, sourceName) {
  return `<div class="book-text arabic" dir="rtl">${String(text).split("\n").filter((l) => l.trim())
    .map((l) => `<span class="line" data-line="${esc(l)}" data-source="${esc(sourceName)}">${esc(l)}</span>`).join("")}</div>
    <p class="hint">যে লাইনটুকু আপনার দরকার, তাতে চাপ দিন, তারপর «এই অর্থটা সেভ করুন» চাপুন। রিভিশনে শুধু ওইটুকুই দেখাবে।</p>`;
}
const reducedMotion = () =>
  window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let panelCloseTimer = null;
function closePanel() { renderPanel(false); }
function renderPanel(openPanel = true) {
  clearTimeout(panelCloseTimer);
  const slot = document.getElementById("panel-slot");
  if (!slot || !cur) return;
  const found = cur.selectedId ? findWord(cur.selectedId) : null;
  if (!found) {
    document.documentElement.classList.remove("panel-open");
    slot.innerHTML = `<section class="panel" aria-label="শব্দের বিবরণ">
      <p class="hint">কোনো শব্দে চাপ দিলে এখানে তার অর্থ, অনুবাদ, তাফসীর, অভিধান ও ব্যাকরণ আসবে।</p></section>`;
    return;
  }
  const wasOpen = !!document.querySelector("#word-panel.open");
  document.documentElement.classList.toggle("panel-open", !!openPanel);
  const { word, ayah } = found;
  const mark = markOf(word.id);
  const tabBtn = (key, label) =>
    `<button class="tab ${cur.panelTab === key ? "on" : ""}" data-paneltab="${key}">${label}</button>`;
  slot.innerHTML = `
  ${openPanel ? `<button class="panel-backdrop ${wasOpen ? "show" : ""}" id="panel-backdrop" aria-label="শব্দের বিবরণ বন্ধ করুন"></button>` : ""}
  <section class="panel ${openPanel ? "open" : ""}" id="word-panel" aria-label="শব্দের বিবরণ">
    <div class="close-row"><span class="grip"></span>
      <button class="btn" id="panel-close">বন্ধ করুন ✕</button></div>
    <div class="panel-head">
      <div class="grow">
        <div class="panel-word arabic" dir="rtl">${esc(cleanArabic(word.arabic))}</div>
        <p class="panel-meta">সূরা ${esc(cur.meta.bn)} · আয়াত ${bnNum(ayah.n)}${word.root ? ` · মূল ধাতু: <span class="root-letters">${esc(word.root)}</span>` : ""}</p>
      </div>
      <button class="btn ${mark ? "danger" : "gold"}" id="mark-toggle">${mark ? "শব্দের দাগ মুছে ফেলুন" : "দাগ দিয়ে রাখুন"}</button>
    </div>
    <div class="panel-tabs">${tabBtn("meaning", "শব্দার্থ")}${tabBtn("translation", "অনুবাদ")}${tabBtn("tafsir", "তাফসীর")}${tabBtn("dict", "অভিধান")}${tabBtn("irab", "ব্যাকরণ")}</div>
    <div class="panel-scroll">
    ${mark && mark.savedText ? `<div class="saved-box">
      <b>সেভ করা অর্থ${mark.savedSource ? " (" + esc(mark.savedSource) + ")" : ""}:</b>
      <div class="ar-text arabic" dir="rtl">${esc(mark.savedText)}</div>
      <button class="btn danger" id="clear-saved">সেভ করা অর্থ মুছে ফেলুন</button></div>` : ""}
    <div id="panel-body"></div>
    </div>
    <div class="panel-foot">
    <button class="btn note-open" id="note-open">${mark && mark.note ? "আমার নোট দেখুন / বদলান" : "নোট লিখুন"}</button>
    <div class="note-row" id="note-row" ${cur.noteOpen ? "" : "hidden"}>
      <input id="word-note" placeholder="নিজের নোট লিখুন (যেমন: কেন কঠিন লাগলো)" value="${esc(mark ? mark.note || "" : "")}">
      <button class="btn primary" id="note-save">নোট রাখুন</button>
      ${mark && mark.note ? `<button class="btn danger" id="note-clear">নোট মুছে ফেলুন</button>` : ""}
    </div>
      <details class="panel-more"><summary>আয়াতের দাগ ও ★ বিশেষ আয়াত</summary>
    <div class="ayah-mark-box">
      <button class="btn ${ayahMarkOf(cur.n, ayah.n) ? "danger" : "gold"}" id="ayah-mark-toggle">${ayahMarkOf(cur.n, ayah.n) ? "আয়াতের দাগ মুছে ফেলুন" : "পুরো আয়াতে দাগ দিন"}</button>
      <button class="btn note-open" id="ayah-note-open">${ayahMarkOf(cur.n, ayah.n) && ayahMarkOf(cur.n, ayah.n).note ? "আয়াতের নোট দেখুন / বদলান" : "আয়াতের নোট লিখুন"}</button>
      <div class="note-row" id="ayah-note-row" ${cur.ayahNoteOpen ? "" : "hidden"}>
        <input id="ayah-note" placeholder="এই আয়াত নিয়ে নিজের নোট" value="${esc(ayahMarkOf(cur.n, ayah.n) ? ayahMarkOf(cur.n, ayah.n).note || "" : "")}">
        <button class="btn primary" id="ayah-note-save">নোট রাখুন</button>
        ${ayahMarkOf(cur.n, ayah.n) && ayahMarkOf(cur.n, ayah.n).note ? `<button class="btn danger" id="ayah-note-clear">নোট মুছে ফেলুন</button>` : ""}
      </div>
    </div>
    <div class="special-box">
      ${specialOf(cur.n, ayah.n)
        ? `<b>★ এই আয়াত বিশেষ আয়াতের ঘরে আছে</b>
           <div class="note-row"><input id="special-note" placeholder="বিশেষ আয়াতের নোট" value="${esc(specialOf(cur.n, ayah.n).note || "")}">
           <button class="btn primary" id="special-note-save">নোট রাখুন</button>
           ${specialOf(cur.n, ayah.n).note ? `<button class="btn danger" id="special-note-clear">নোট মুছে ফেলুন</button>` : ""}</div>
           <a class="btn" href="#/special">বিশেষ আয়াতের ঘরে যান</a>
           <button class="btn danger" id="special-toggle">বিশেষ আয়াত থেকে মুছে ফেলুন</button>`
        : `<button class="btn gold" id="special-toggle">★ বিশেষ আয়াতে রাখুন</button>`}
    </div>
      </details>
    </div>
  </section>`;
  const close = () => closePanel();
  const bd = document.getElementById("panel-backdrop");
  if (bd) bd.addEventListener("click", close);
  document.getElementById("panel-close").addEventListener("click", close);
  document.querySelectorAll("[data-paneltab]").forEach((b) =>
    b.addEventListener("click", () => {
      if (cur.panelTab === b.dataset.paneltab) return;
      cur.panelTab = b.dataset.paneltab;
      /* পুরো প্যানেল আবার না বানিয়ে শুধু ট্যাবের রং আর ভেতরের লেখা বদলাই */
      document.querySelectorAll("[data-paneltab]").forEach((x) =>
        x.classList.toggle("on", x.dataset.paneltab === cur.panelTab));
      const scroller = document.querySelector(".panel-scroll");
      if (scroller) scroller.scrollTop = 0;
      renderPanelBody(word, ayah);
    }));
  document.getElementById("mark-toggle").addEventListener("click", () => {
    if (markOf(word.id)) {
      state.marks = state.marks.filter((m) => m.wordId !== word.id);
      toast("দাগ তুলে নেওয়া হলো।");
    } else {
      state.marks.push({ wordId: word.id, note: "", savedText: "", savedSource: "", createdAt: new Date().toISOString() });
      toast(`«${cleanArabic(word.arabic)}» দাগ দিয়ে রাখা হলো। রিভিশন তালিকায় পাবেন।`);
    }
    saveState(); refreshSheets(); renderPanel(true);
  });
  document.getElementById("note-open").addEventListener("click", () => {
    cur.noteOpen = !cur.noteOpen;
    document.getElementById("note-row").hidden = !cur.noteOpen;
    if (cur.noteOpen) document.getElementById("word-note").focus();
  });
  document.getElementById("word-note").addEventListener("focus", (e) => {
    setTimeout(() => e.target.scrollIntoView({ block: "nearest" }), 350);
  });
  document.getElementById("note-save").addEventListener("click", () => {
    const note = document.getElementById("word-note").value.trim();
    let m = markOf(word.id);
    if (!m) { m = { wordId: word.id, note: "", savedText: "", savedSource: "", createdAt: new Date().toISOString() }; state.marks.push(m); }
    m.note = note; saveState(); refreshSheets();
    toast("নোট রাখা হলো। রিভিশন তালিকায় পাবেন।");
    renderPanel(true);
  });
  const noteClear = document.getElementById("note-clear");
  if (noteClear) noteClear.addEventListener("click", () => {
    const m = markOf(word.id); if (m) { m.note = ""; saveState(); }
    toast("শব্দের নোট মুছে দেওয়া হলো।"); renderPanel(true);
  });
  const clearBtn = document.getElementById("clear-saved");
  if (clearBtn) clearBtn.addEventListener("click", () => {
    const m = markOf(word.id);
    if (m) { m.savedText = ""; m.savedSource = ""; saveState(); }
    renderPanel(true);
  });
  document.getElementById("ayah-mark-toggle").addEventListener("click", () => {
    if (!Array.isArray(state.ayahMarks)) state.ayahMarks = [];
    if (ayahMarkOf(cur.n, ayah.n)) {
      state.ayahMarks = state.ayahMarks.filter((m) => !(m.surah === cur.n && m.ayah === ayah.n));
      toast("আয়াতের দাগ তুলে নেওয়া হলো।");
    } else {
      state.ayahMarks.push({ surah: cur.n, ayah: ayah.n, note: "", createdAt: new Date().toISOString() });
      toast(`সূরা ${cur.meta.bn} আয়াত ${bnNum(ayah.n)} দাগ দিয়ে রাখা হলো। রিভিশন তালিকায় পাবেন।`);
    }
    saveState(); refreshSheets(); renderPanel(true);
  });
  document.getElementById("ayah-note-open").addEventListener("click", () => {
    cur.ayahNoteOpen = !cur.ayahNoteOpen;
    document.getElementById("ayah-note-row").hidden = !cur.ayahNoteOpen;
    if (cur.ayahNoteOpen) document.getElementById("ayah-note").focus();
  });
  document.getElementById("ayah-note-save").addEventListener("click", () => {
    if (!Array.isArray(state.ayahMarks)) state.ayahMarks = [];
    let m = ayahMarkOf(cur.n, ayah.n);
    if (!m) { m = { surah: cur.n, ayah: ayah.n, note: "", createdAt: new Date().toISOString() }; state.ayahMarks.push(m); }
    m.note = document.getElementById("ayah-note").value.trim();
    saveState(); refreshSheets(); toast("আয়াতের নোট রাখা হলো। রিভিশন তালিকায় পাবেন।"); renderPanel(true);
  });
  const anc = document.getElementById("ayah-note-clear");
  if (anc) anc.addEventListener("click", () => {
    const m = ayahMarkOf(cur.n, ayah.n); if (m) { m.note = ""; saveState(); }
    toast("আয়াতের নোট মুছে দেওয়া হলো।"); renderPanel(true);
  });
  document.getElementById("special-toggle").addEventListener("click", () => {
    if (!Array.isArray(state.specialAyahs)) state.specialAyahs = [];
    if (specialOf(cur.n, ayah.n)) {
      if (!confirm("এই আয়াত বিশেষ আয়াতের ঘর থেকে মুছে ফেলবেন?")) return;
      state.specialAyahs = state.specialAyahs.filter((m) => !(m.surah === cur.n && m.ayah === ayah.n));
      toast("বিশেষ আয়াত থেকে মুছে দেওয়া হলো।");
    } else {
      const am = ayahMarkOf(cur.n, ayah.n);
      state.specialAyahs.push({ surah: cur.n, ayah: ayah.n, note: am ? am.note || "" : "", createdAt: new Date().toISOString() });
      toast(`সূরা ${cur.meta.bn} আয়াত ${bnNum(ayah.n)} বিশেষ আয়াতের ঘরে রাখা হলো।`);
    }
    saveState(); refreshSheets(); renderPanel(true);
  });
  const sns = document.getElementById("special-note-save");
  if (sns) sns.addEventListener("click", () => {
    const m = specialOf(cur.n, ayah.n);
    if (m) { m.note = document.getElementById("special-note").value.trim(); saveState(); }
    toast("বিশেষ আয়াতের নোট রাখা হলো।"); renderPanel(true);
  });
  const snc = document.getElementById("special-note-clear");
  if (snc) snc.addEventListener("click", () => {
    const m = specialOf(cur.n, ayah.n); if (m) { m.note = ""; saveState(); }
    toast("বিশেষ আয়াতের নোট মুছে দেওয়া হলো।"); renderPanel(true);
  });
  renderPanelBody(word, ayah);
}
function refreshSheets() {
  /* দাগ/নোট বদলালে পুরো পাতা আবার না বানিয়ে শুধু রংগুলো মেলাই —
     স্ক্রলের জায়গা এক চুলও নড়ে না */
  const sheets = document.getElementById("sheets");
  if (!sheets || !cur) return;
  const marked = new Set(state.marks.map((m) => m.wordId));
  const ayahMarked = new Set((state.ayahMarks || []).filter((m) => m.surah === cur.n).map((m) => m.ayah));
  const specialSet = new Set((state.specialAyahs || []).filter((m) => m.surah === cur.n).map((m) => m.ayah));
  sheets.querySelectorAll("[data-word]").forEach((el) => {
    el.classList.toggle("marked", marked.has(el.dataset.word));
    el.classList.toggle("ayah-marked-word", ayahMarked.has(+el.dataset.word.split(":")[1]));
  });
  sheets.querySelectorAll("[data-ayah]").forEach((el) => {
    const n = +el.dataset.ayah;
    el.classList.toggle("ayah-marked-num", ayahMarked.has(n));
    el.classList.toggle("ayah-special-num", specialSet.has(n));
    const block = el.closest(".ayah-block");
    if (block) {
      block.classList.toggle("ayah-marked", ayahMarked.has(n));
      block.classList.toggle("ayah-special", specialSet.has(n));
    }
  });
}
function bindLines(body) {
  body.querySelectorAll("[data-line]").forEach((el) =>
    el.addEventListener("click", () => {
      body.querySelectorAll("[data-line]").forEach((x) => x.classList.remove("picked"));
      el.classList.add("picked");
      cur.pickedLine = { text: el.dataset.line, source: el.dataset.source };
      let btn = document.getElementById("save-line");
      if (!btn) {
        btn = document.createElement("button");
        btn.id = "save-line"; btn.className = "btn primary"; btn.textContent = "এই অর্থটা সেভ করুন";
        el.closest("#panel-body").appendChild(btn);
        btn.addEventListener("click", () => {
          if (!cur.pickedLine || !cur.selectedId) return;
          let m = markOf(cur.selectedId);
          if (!m) { m = { wordId: cur.selectedId, note: "", savedText: "", savedSource: "", createdAt: new Date().toISOString() }; state.marks.push(m); }
          m.savedText = cur.pickedLine.text; m.savedSource = cur.pickedLine.source;
          saveState(); refreshSheets();
          toast("অর্থটা সেভ হয়ে গেল। রিভিশন তালিকায় শুধু এটাই আগে দেখাবে।");
          renderPanel(true);
        });
      }
      btn.scrollIntoView({ block: "nearest" });
    }));
}
async function renderPanelBody(word, ayah) {
  const body = document.getElementById("panel-body");
  if (!body) return;
  const tab = cur.panelTab;
  /* লেখা বদলানোর সময় আগের উচ্চতা ধরে রাখি, যাতে প্যানেল লাফ না দেয়;
     নতুন লেখা হালকা মিলিয়ে (fade) আসে */
  const prevH = body.offsetHeight;
  if (prevH > 40) body.style.minHeight = prevH + "px";
  const settle = () => {
    body.classList.remove("body-fade");
    void body.offsetWidth;
    body.classList.add("body-fade");
    requestAnimationFrame(() => { body.style.minHeight = ""; });
  };
  if (tab === "meaning") {
    body.innerHTML = `<p class="meaning">${esc(word.bn)}</p>
      ${word.root ? `<p>মূল ধাতু: <span class="root-letters">${esc(word.root)}</span> থেকে এসেছে। অভিধানের মূল আরবি ইবারত দেখতে «অভিধান» ট্যাবে যান।</p>` : ""}`;
    settle();
  } else if (tab === "translation") {
    body.innerHTML = `<p class="translation">${esc(ayah.translation)}</p>
      <p class="source">${esc(cur.meta.translationNote || "")}</p>`;
    settle();
  } else if (tab === "irab") {
    body.innerHTML = `<div class="irab arabic" dir="rtl">${esc(word.irab)}</div>
      <p class="hint">বই থেকে ইরাব লোড হচ্ছে…</p>`;
    settle();
    try {
      const data = await loadIrab(cur.n);
      if (!cur || cur.selectedId !== word.id || cur.panelTab !== tab) return;
      const g = (data.groups || []).find((x) => ayah.n >= x.from && ayah.n <= x.to);
      const bookName = "ইরাবুল কুরআন ওয়া বায়ানুহু — মুহয়িদ্দীন দারবীশ";
      body.innerHTML = `<div class="irab arabic" dir="rtl">${esc(word.irab)}</div>
        <h3 class="irab-book-title">বইয়ের ইরাব</h3>
        ${g && g.from !== g.to ? `<p class="notice">এই ইরাব ${bnNum(g.from)}–${bnNum(g.to)} আয়াতের জন্য একসঙ্গে এসেছে।</p>` : ""}
        ${g ? bookLinesHtml(g.text, bookName)
            : `<p class="hint">এই আয়াতের ইরাব বইয়ে পাওয়া যায়নি। উপরের সংক্ষিপ্ত ইরাব দেখুন।</p>`}
        <p class="source">${esc(bookName)}${g && g.ref ? " · " + esc(g.ref) : ""}${g && g.url ? ` · <a href="${esc(g.url)}" target="_blank" rel="noopener">শামেলায় দেখুন</a>` : ""}</p>`;
      bindLines(body);
      settle();
    } catch (e) {
      body.innerHTML = `<div class="irab arabic" dir="rtl">${esc(word.irab)}</div>
        <p class="hint">বইয়ের ইরাব লোড করা যায়নি। <button class="btn" id="irab-retry">আবার চেষ্টা করুন</button></p>`;
      document.getElementById("irab-retry").addEventListener("click", () => renderPanelBody(word, ayah));
    }
  } else if (tab === "tafsir") {
    body.innerHTML = `<p class="hint">তাফসীর লোড হচ্ছে…</p>`;
    try {
      const data = await loadTafsir(cur.n);
      if (!cur || cur.selectedId !== word.id || cur.panelTab !== tab) return;
      const entry = (data[String(ayah.n)] || {})[state.tafsirBook] || {};
      const book = META.tafsirBooks.find((b) => b.key === state.tafsirBook);
      body.innerHTML = `
        <div class="tabs">${META.tafsirBooks.map((b) =>
          `<button class="tab ${state.tafsirBook === b.key ? "gold-on" : ""}" data-tafsirbook="${b.key}">${esc(b.bn)}</button>`).join("")}</div>
        ${entry.group ? `<p class="notice">এই তাফসীর ${esc(entry.group)} আয়াতের জন্য একসঙ্গে এসেছে।</p>` : ""}
        ${entry.note ? `<p class="notice">${esc(entry.note)}</p>` : ""}
        ${entry.text ? bookLinesHtml(entry.text, book.bn) : `<p class="hint">এই আয়াতের তাফসীর এই বইয়ে পাওয়া যায়নি।</p>`}
        <p class="source">${esc(book.bn)}${entry.ref ? " · " + esc(entry.ref) : ""}${entry.url ? ` · <a href="${esc(entry.url)}" target="_blank" rel="noopener">শামেলায় আরও তাফসীর</a>` : ""}</p>`;
      body.querySelectorAll("[data-tafsirbook]").forEach((b) =>
        b.addEventListener("click", () => { state.tafsirBook = b.dataset.tafsirbook; saveState(); renderPanelBody(word, ayah); }));
      bindLines(body);
      settle();
    } catch (e) {
      body.innerHTML = `<p class="hint">তাফসীর লোড করা যায়নি। <button class="btn" id="tafsir-retry">আবার চেষ্টা করুন</button></p>`;
      document.getElementById("tafsir-retry").addEventListener("click", () => renderPanelBody(word, ayah));
    }
  } else if (tab === "dict") {
    body.innerHTML = `<p class="hint">অভিধান লোড হচ্ছে…</p>`;
    try {
      const entry = await loadDictEntry(word.lemma);
      if (!cur || cur.selectedId !== word.id || cur.panelTab !== tab) return;
      const book = META.dictBooks.find((b) => b.key === state.dictBook);
      const cell = entry ? entry[state.dictBook] : null;
      body.innerHTML = `
        <div class="tabs">${META.dictBooks.map((b) =>
          `<button class="tab ${state.dictBook === b.key ? "gold-on" : ""}" data-dictbook="${b.key}">${esc(b.bn)}</button>`).join("")}</div>
        ${cell && cell.text ? bookLinesHtml(cell.text, book.bn)
          : `<p class="hint">${esc((cell && cell.missing) || "এই বইয়ে এই শব্দের ভুক্তি পাওয়া যায়নি। অন্য অভিধান বেছে দেখুন।")}</p>`}
        <p class="source">${esc(book.bn)}${cell && cell.ref ? " · " + esc(cell.ref) : ""}${cell && cell.url ? ` · <a href="${esc(cell.url)}" target="_blank" rel="noopener">শামেলায় দেখুন</a>` : ""}</p>`;
      body.querySelectorAll("[data-dictbook]").forEach((b) =>
        b.addEventListener("click", () => { state.dictBook = b.dataset.dictbook; saveState(); renderPanelBody(word, ayah); }));
      bindLines(body);
      settle();
    } catch (e) {
      body.innerHTML = `<p class="hint">অভিধান লোড করা যায়নি। <button class="btn" id="dict-retry">আবার চেষ্টা করুন</button></p>`;
      document.getElementById("dict-retry").addEventListener("click", () => renderPanelBody(word, ayah));
    }
  }
}

/* ---------- রিভিশন ও ব্যাকআপ ---------- */
async function renderRevision() {
  $app.innerHTML = `<p class="loading">রিভিশন তালিকা লোড হচ্ছে…</p>${bottomNav("revision")}`;
  const ayahItems = [];
  for (const m of (state.ayahMarks || [])) {
    let ayah = null;
    try { const data = await loadSurah(m.surah); ayah = data.ayahs.find((x) => x.n === m.ayah); } catch (e) {}
    ayahItems.push({ m, ayah });
  }
  const items = [];
  for (const m of state.marks) {
    const [s, a] = m.wordId.split(":").map(Number);
    let word = null;
    try {
      const data = await loadSurah(s);
      const ayah = data.ayahs.find((x) => x.n === a);
      if (ayah) word = ayah.words.find((w) => w.id === m.wordId);
    } catch (e) {}
    items.push({ m, s, a, word });
  }
  $app.innerHTML = `
  <header class="read-head">
    <div class="head-row"><span class="small">আল-কুরআনুল কারীম</span><span class="spacer"></span>
    <a class="pill-link" href="#/">হোম</a></div>
    <h1>আমার ঘাটতির জায়গা — রিভিশন তালিকা</h1>
  </header>
  <main class="wrap">
    <p class="info-line">দাগ দেওয়া শব্দ <b>${bnNum(state.marks.length)}টি</b> · দাগ দেওয়া আয়াত <b>${bnNum((state.ayahMarks || []).length)}টি</b></p>
    <div class="backup-row">
      <button class="btn primary" id="backup-export">ব্যাকআপ নিন (ফাইল নামান)</button>
      <label class="btn" for="backup-file">ব্যাকআপ ফিরিয়ে আনুন</label>
      <input type="file" id="backup-file" accept="application/json,.json" hidden>
    </div>
    ${ayahItems.map(({ m, ayah }) => `
      <div class="rev-item ayah-marked">
        <div class="panel-head"><div class="grow">
          <b>পুরো আয়াত</b><span class="panel-meta"> · সূরা ${esc(surahMeta(m.surah) ? surahMeta(m.surah).bn : m.surah)} · আয়াত ${bnNum(m.ayah)}</span>
        </div><a href="#/surah/${m.surah}?ayah=${m.ayah}">পড়তে যান ←</a></div>
        ${ayah ? `<div class="ar-text arabic" dir="rtl">${ayah.words.map((w) => esc(cleanArabic(w.arabic))).join(" ")}</div>
        <p class="ayah-trans">${esc(ayah.translation || "")}</p>` : ""}
        ${m.note ? `<p>আমার নোট: ${esc(m.note)}</p>` : ""}
        <div class="rev-actions">
          ${m.note ? `<button class="btn danger" data-ayah-note-del="${m.surah}:${m.ayah}">নোট মুছে ফেলুন</button>` : ""}
          <button class="btn danger" data-ayah-unmark="${m.surah}:${m.ayah}">আয়াতের দাগ মুছে ফেলুন</button>
        </div>
      </div>`).join("")}
    ${items.length ? items.map(({ m, s, a, word }) => `
      <div class="rev-item">
        <div class="panel-head"><div class="grow">
          <span class="ar-word arabic" dir="rtl">${esc(word ? cleanArabic(word.arabic) : m.wordId)}</span>
          <span class="panel-meta"> · সূরা ${esc(surahMeta(s) ? surahMeta(s).bn : s)} · আয়াত ${bnNum(a)}</span>
        </div><a href="#/surah/${s}?ayah=${a}&word=${encodeURIComponent(m.wordId)}">পড়তে যান ←</a></div>
        ${m.savedText ? `<div class="saved-box"><b>সেভ করা অর্থ${m.savedSource ? " (" + esc(m.savedSource) + ")" : ""}:</b>
          <div class="ar-text arabic" dir="rtl">${esc(m.savedText)}</div></div>`
          : word ? `<p class="meaning">${esc(word.bn)}</p>` : ""}
        ${m.note ? `<p>আমার নোট: ${esc(m.note)}</p>` : ""}
        <div class="rev-actions">
          ${m.savedText ? `<button class="btn danger" data-word-saved-del="${esc(m.wordId)}">সেভ করা অর্থ মুছে ফেলুন</button>` : ""}
          ${m.note ? `<button class="btn danger" data-word-note-del="${esc(m.wordId)}">নোট মুছে ফেলুন</button>` : ""}
          <button class="btn danger" data-word-del="${esc(m.wordId)}">শব্দের দাগ মুছে ফেলুন</button>
        </div>
      </div>`).join("")
      : `<p class="hint">এখনো কোনো শব্দে দাগ দেওয়া হয়নি। পড়ার সময় কঠিন শব্দে চাপ দিয়ে «দাগ দিয়ে রাখুন» চাপুন।</p>`}
  </main>${bottomNav("revision")}`;
  document.querySelectorAll("[data-ayah-unmark]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("এই আয়াতের দাগ ও নোট মুছে ফেলবেন?")) return;
    const [s2, a2] = b.dataset.ayahUnmark.split(":").map(Number);
    state.ayahMarks = (state.ayahMarks || []).filter((m) => !(m.surah === s2 && m.ayah === a2));
    saveState(); toast("আয়াতের দাগ মুছে দেওয়া হলো।"); renderRevision();
  }));
  document.querySelectorAll("[data-ayah-note-del]").forEach((b) => b.addEventListener("click", () => {
    const [s2, a2] = b.dataset.ayahNoteDel.split(":").map(Number);
    const m = ayahMarkOf(s2, a2); if (m) { m.note = ""; saveState(); }
    toast("আয়াতের নোট মুছে দেওয়া হলো।"); renderRevision();
  }));
  document.querySelectorAll("[data-word-del]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("এই শব্দের দাগ, নোট ও সেভ করা অর্থ মুছে ফেলবেন?")) return;
    state.marks = state.marks.filter((m) => m.wordId !== b.dataset.wordDel);
    saveState(); toast("শব্দের দাগ মুছে দেওয়া হলো।"); renderRevision();
  }));
  document.querySelectorAll("[data-word-note-del]").forEach((b) => b.addEventListener("click", () => {
    const m = markOf(b.dataset.wordNoteDel); if (m) { m.note = ""; saveState(); }
    toast("শব্দের নোট মুছে দেওয়া হলো।"); renderRevision();
  }));
  document.querySelectorAll("[data-word-saved-del]").forEach((b) => b.addEventListener("click", () => {
    const m = markOf(b.dataset.wordSavedDel); if (m) { m.savedText = ""; m.savedSource = ""; saveState(); }
    toast("সেভ করা অর্থ মুছে দেওয়া হলো।"); renderRevision();
  }));
  document.getElementById("backup-export").addEventListener("click", () => {
    const payload = { exportedAt: new Date().toISOString(), marks: state.marks, ayahMarks: state.ayahMarks || [], specialAyahs: state.specialAyahs || [], lastWordId: state.lastWordId };
    const blob = new Blob([JSON.stringify(payload, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "mushaf-backup.json";
    a.click();
    URL.revokeObjectURL(a.href);
    toast("ব্যাকআপ ফাইল নেমে গেছে। যত্নে রেখে দিন।");
  });
  document.getElementById("backup-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.marks)) throw new Error("bad");
      state.marks = data.marks; if (Array.isArray(data.ayahMarks)) state.ayahMarks = data.ayahMarks; if (Array.isArray(data.specialAyahs)) state.specialAyahs = data.specialAyahs;
      if (data.lastWordId) state.lastWordId = data.lastWordId;
      saveState();
      toast("ব্যাকআপ ফিরিয়ে আনা হলো।");
      renderRevision();
    } catch (err) {
      toast("এই ফাইলটা ঠিক ব্যাকআপ ফাইল নয়।");
    }
  });
  window.scrollTo(0, 0);
}

/* ---------- বিশেষ আয়াতের ঘর ---------- */
async function renderSpecial() {
  $app.innerHTML = `<p class="loading">বিশেষ আয়াত লোড হচ্ছে…</p>${bottomNav("special")}`;
  const items = [];
  for (const m of (state.specialAyahs || [])) {
    let ayah = null;
    try { const data = await loadSurah(m.surah); ayah = data.ayahs.find((x) => x.n === m.ayah); } catch (e) {}
    items.push({ m, ayah });
  }
  $app.innerHTML = `
  <header class="read-head">
    <div class="head-row"><span class="small">আল-কুরআনুল কারীম</span><span class="spacer"></span>
    <a class="pill-link" href="#/">হোম</a></div>
    <h1>★ বিশেষ আয়াত</h1>
  </header>
  <main class="wrap">
    <p class="info-line">বিশেষ আয়াত <b>${bnNum(items.length)}টি</b> — যেসব আয়াত আপনার কাছে বিশেষ, নোটসহ এখানে সাজানো আছে।</p>
    ${items.length ? items.map(({ m, ayah }) => `
      <div class="rev-item ayah-special">
        <div class="panel-head"><div class="grow">
          <b>★ সূরা ${esc(surahMeta(m.surah) ? surahMeta(m.surah).bn : m.surah)} · আয়াত ${bnNum(m.ayah)}</b>
        </div><a href="#/surah/${m.surah}?ayah=${m.ayah}">পড়তে যান ←</a></div>
        ${ayah ? `<div class="ar-text arabic" dir="rtl">${ayah.words.map((w) => esc(cleanArabic(w.arabic))).join(" ")}</div>
        <p class="ayah-trans">${esc(ayah.translation || "")}</p>
        <p class="trans-source">তাওযীহুল কুরআন</p>` : ""}
        <div class="note-row">
          <input data-special-note="${m.surah}:${m.ayah}" placeholder="এই বিশেষ আয়াত নিয়ে নিজের নোট" value="${esc(m.note || "")}">
          <button class="btn primary" data-special-note-save="${m.surah}:${m.ayah}">নোট রাখুন</button>
          ${m.note ? `<button class="btn danger" data-special-note-del="${m.surah}:${m.ayah}">নোট মুছে ফেলুন</button>` : ""}
        </div>
        <div class="rev-actions">
          <button class="btn danger" data-special-del="${m.surah}:${m.ayah}">বিশেষ আয়াত থেকে মুছে ফেলুন</button>
        </div>
      </div>`).join("")
      : `<p class="hint">এখনো কোনো বিশেষ আয়াত রাখা হয়নি। পড়ার সময় কোনো আয়াত বিশেষ লাগলে আয়াত নম্বরে চাপ দিয়ে «★ বিশেষ আয়াতে রাখুন» চাপুন।</p>`}
  </main>${bottomNav("special")}`;
  const find = (key) => { const [s2, a2] = key.split(":").map(Number); return specialOf(s2, a2); };
  document.querySelectorAll("[data-special-note-save]").forEach((b) => b.addEventListener("click", () => {
    const m = find(b.dataset.specialNoteSave);
    const input = document.querySelector(`[data-special-note="${b.dataset.specialNoteSave}"]`);
    if (m && input) { m.note = input.value.trim(); saveState(); }
    toast("বিশেষ আয়াতের নোট রাখা হলো।"); renderSpecial();
  }));
  document.querySelectorAll("[data-special-note-del]").forEach((b) => b.addEventListener("click", () => {
    const m = find(b.dataset.specialNoteDel); if (m) { m.note = ""; saveState(); }
    toast("বিশেষ আয়াতের নোট মুছে দেওয়া হলো।"); renderSpecial();
  }));
  document.querySelectorAll("[data-special-del]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("এই আয়াত বিশেষ আয়াতের ঘর থেকে মুছে ফেলবেন?")) return;
    const [s2, a2] = b.dataset.specialDel.split(":").map(Number);
    state.specialAyahs = (state.specialAyahs || []).filter((m) => !(m.surah === s2 && m.ayah === a2));
    saveState(); toast("বিশেষ আয়াত থেকে মুছে দেওয়া হলো।"); renderSpecial();
  }));
  window.scrollTo(0, 0);
}

/* ---------- রাউটার ---------- */
function route() {
  stopAuto();
  const hash = location.hash || "#/";
  const [path, query] = hash.slice(1).split("?");
  const params = new URLSearchParams(query || "");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "surah" && parts[1]) renderSurah(Math.min(114, Math.max(1, +parts[1] || 1)), params);
  else if (parts[0] === "revision") renderRevision();
  else if (parts[0] === "special") renderSpecial();
  else renderHome();
}
(async function init() {
  await loadState();
  try {
    META = await fetchJson("./data/surahs-meta.json");
  } catch (e) {
    $app.innerHTML = errorBox("#/");
    return;
  }
  window.addEventListener("hashchange", route);
  route();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("../service-worker.js").catch(() => {});
  }
})();
