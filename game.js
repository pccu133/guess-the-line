"use strict";
{
const $ = id => document.getElementById(id);
const THEMES = {
  bullet: { name: "讓子彈飛", good: "霸氣外露！", bad: "這一槍打偏了", late: "子彈都飛完了" },
  palace: { name: "甄嬛傳", good: "答得好，賞！", bad: "答錯了，賞你一丈紅", late: "時辰已到" }
};
const PRIZE = [1000, 3000, 10000, 30000, 50000, 100000, 200000, 350000, 600000, 1000000];
const SAFE_AT = 5, SECONDS = 45;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- 儲存 ---------- */
const load = (k, d) => { try { return JSON.parse(localStorage.getItem("line." + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem("line." + k, JSON.stringify(v)); return true; } catch { return false; } };

/* ---------- 題庫：網站題庫＋本機修改 ---------- */
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname); // 題庫管理只在本機開放
let edits = LOCAL ? load("edits", {}) : {};            // { id: 題目 或 null(刪除) }
const bank = () => {
  const m = new Map(window.QUESTIONS.map(q => [q.id, q]));
  for (const [id, q] of Object.entries(edits)) q ? m.set(id, q) : m.delete(id);
  return [...m.values()].filter(x => THEMES[x.cat]);
};
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------- 判定 ---------- */
const SAME = { 臺: "台", 妳: "你", 甚: "什", 麽: "麼", 裏: "裡", 里: "裡", 賺: "掙", 愈: "越", 迴: "回", 祂: "他", 她: "他", 牠: "他", 佔: "占" };
const norm = s => [...String(s).normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]/gu, "")].map(c => SAME[c] || c).join("");
const dist = (a, b) => {
  a = [...a]; b = [...b];
  let row = b.map((_, i) => i + 1); row.unshift(0);
  a.forEach((ca, i) => { let prev = row[0]; row[0] = i + 1; b.forEach((cb, j) => { const t = row[j + 1]; row[j + 1] = Math.min(t + 1, row[j] + 1, prev + (ca !== cb)); prev = t; }); });
  return row[b.length];
};
const judge = (text, q) => {
  // 玩家可能連上半句一起打
  const t = norm(text), head = norm(q.q);
  if (!t) return false;
  const tries = t.startsWith(head) && t.length > head.length ? [t, t.slice(head.length)] : [t];
  return tries.some(x => [q.a, ...(q.alt || [])].map(norm).some(a => {
    const n = [...a].length;
    return x === a || (n >= 5 && dist(x, a) / Math.max(n, [...x].length) <= 0.2);
  }));
};

/* ---------- 音效 ---------- */
let soundOn = load("sound", true), ac;
const tone = (f, at, len, type = "triangle", vol = .14) => {
  if (!soundOn) return;
  ac ||= new AudioContext(); ac.resume();
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len);
};
const sfx = {
  clap() { tone(170, 0, .07, "square", .2); tone(900, 0, .04, "square", .1); },
  type() { tone(520, 0, .03, "sine", .04); },
  good() { [523, 659, 784].forEach((f, i) => tone(f, i * .09, .25)); },
  bad() { tone(196, 0, .25, "sawtooth", .08); tone(147, .2, .4, "sawtooth", .08); },
  win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * .13, .3)); }
};

/* ---------- YouTube 片段 ---------- */
let ytReady;
const loadYT = () => ytReady ||= new Promise((ok, no) => {
  window.onYouTubeIframeAPIReady = () => ok(window.YT);
  const s = document.createElement("script");
  s.src = "https://www.youtube.com/iframe_api";
  s.onerror = () => { ytReady = null; no(new Error("YouTube 載入失敗")); };
  document.head.append(s);
});
const players = {};
// 播放 from→to 秒；成功播到停點回傳 true，無法播放回傳 false
async function playClip(slot, id, from, to) {
  stopClip(slot);
  const job = players[slot] = { dead: false };
  let YT;
  try { YT = await Promise.race([loadYT(), new Promise((_, no) => setTimeout(() => no(new Error("逾時")), 10000))]); } catch { return false; }
  if (job.dead) return false;
  return new Promise(done => {
    let started = false, poll, last = 0, moved = Date.now();
    // 正式網址會先播 YouTube 廣告：狀態停在 -1、秒數一直往前。廣告期間拿掉遮罩並開放點按，讓玩家看得到、按得到「略過」
    const waiting = on => { if (slot !== "player") return; $("clip").classList.toggle("wait", on); $("answer").placeholder = on ? "廣告播完就開始，沒動靜請點一下影片" : "輸入下一句台詞"; };
    const finish = ok => { clearInterval(poll); clearInterval(limit); waiting(false); job.end = null; done(ok); };
    const limit = setInterval(() => {
      if (started) return clearInterval(limit);
      const t = job.p?.getCurrentTime?.() || 0, step = t - last; last = t;
      if (step > 0 && step < 2) { moved = Date.now(); waiting(true); }
      else if (Date.now() - moved > 15000) finish(false);
      else if (Date.now() - moved > 4000) waiting(true); // 手機可能擋自動播放，要玩家自己點
    }, 500);
    job.end = () => finish(false);
    job.p = new YT.Player(slot, {
      host: "https://www.youtube-nocookie.com", videoId: id, width: "100%", height: "100%",
      playerVars: { autoplay: 1, controls: 0, disablekb: 1, playsinline: 1, rel: 0, start: Math.floor(from), origin: location.origin },
      events: {
        onReady() { if (job.dead) return; job.p.seekTo(from, true); job.p.playVideo();
          poll = setInterval(() => { if (!started) return; const t = job.p.getCurrentTime();
            if (from > 5) waiting(t < from - 5); // 秒數跳回開頭＝中途插播廣告
            if (t >= to) { job.p.pauseVideo(); finish(true); } }, 40); },
        onStateChange(e) { if (e.data === 1 && !started) { started = true; waiting(false); setTimeout(() => { if (!job.dead) $("clip").classList.add("clear"); }, 3800); } // YouTube 標題約 3 秒後消失
           if (e.data === 0) finish(true); },
        onError() { finish(false); }
      }
    });
  });
}
function stopClip(slot) {
  const job = players[slot];
  if (!job) return;
  job.dead = true; job.end?.();
  try { job.p?.destroy(); } catch {}
  if (!$(slot)) { const d = document.createElement("div"); d.id = slot; $(slot === "player" ? "clipBox" : "testBox").replaceChildren(d); }
  delete players[slot];
}

/* ---------- 遊戲流程 ---------- */
let g = null, q = null, tick = 0, theme = "bullet", freeN = 10, freeD = 0; // freeD：0 不限，1–3 難度
const inTheme = () => bank().filter(x => x.cat === theme);
const freePool = () => inTheme().filter(x => !freeD || x.d === freeD);
const show = id => { for (const v of ["home", "game", "end"]) $(v).hidden = v !== id; id === "home" ? delete document.body.dataset.theme : document.body.dataset.theme = theme; scrollTo(0, 0); };
const money = n => n.toLocaleString("en-US") + " 兩";

function startMillion() {
  const all = shuffle(inTheme()), pick = [], want = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3];
  for (const d of want) {
    const left = all.filter(x => !pick.includes(x)).sort((a, b) => Math.abs(a.d - d) - Math.abs(b.d - d));
    if (left[0]) pick.push(left[0]);
  }
  if (pick.length < 10) return alert(`《${THEMES[theme].name}》至少要有 10 題才能玩百萬挑戰。`);
  begin("million", pick);
}
function startFree() {
  const list = shuffle(freePool()).slice(0, freeN);
  if (list.length) begin("free", list);
}
function begin(mode, list) {
  g = { mode, list, i: 0, won: 0, score: 0, slot: 3, pick: 2, log: [], token: 0 };
  show("game"); ask();
}
const alive = token => g && g.token === token;

async function ask() {
  const token = ++g.token;
  q = g.list[g.i];
  clearInterval(tick); stopClip("player"); $("clip").hidden = true;
  Object.assign(g, { open: false, shown: new Set(), usedSlot: false, usedPick: false, left: SECONDS });
  $("card").className = "";
  $("progress").textContent = `第 ${g.i + 1} 題，共 ${g.list.length} 題`;
  $("money").textContent = g.mode === "million" ? `挑戰 ${money(PRIZE[g.i])}` : `${g.score} 分`;
  $("timer").textContent = ""; $("timer").className = "";
  $("film").textContent = `《${q.film}》${q.year ? "（" + q.year + "）" : ""}${q.who ? "　" + q.who : ""}`;
  $("verdict").textContent = ""; $("answer").value = "";
  $("answerForm").hidden = $("hints").hidden = false;
  $("choices").hidden = $("after").hidden = true;
  $("ladder").hidden = g.mode !== "million";
  $("ladder").innerHTML = PRIZE.map((p, i) => `<li class="${i < g.i ? "done" : i === g.i ? "now" : ""}">${p >= 10000 ? p / 10000 + " 萬" : p.toLocaleString()}</li>`).join("");
  paintSlots(); lock(true); sfx.clap();
  await present(token);
  if (!alive(token)) return;
  g.open = true; lock(false); $("answer").focus({ preventScroll: true });
  if (g.mode === "million") startTimer();
}
async function present(token) {
  $("line").textContent = "";
  if (q.yt && q.e > (q.s || 0)) {
    // 影片多半有燒進畫面的字幕，出題時蓋住（q.m＝遮罩從畫面高度的百分之幾開始）
    $("clip").style.setProperty("--m", (q.m || 78) + "%");
    $("clip").className = "quiz"; $("clip").hidden = false;
    await playClip("player", q.yt, q.s || 0, q.e);
    if (!alive(token)) return;
    stopClip("player"); $("clip").hidden = true;
  }
  for (const c of calm ? [q.q] : [...q.q]) {
    $("line").textContent += c;
    if (/\S/.test(c)) sfx.type();
    await new Promise(r => setTimeout(r, 85));
    if (!alive(token)) return;
  }
}
function lock(on) {
  $("answer").disabled = $("submit").disabled = $("hReplay").disabled = on;
  $("hSlot").disabled = on || !g.slot || g.usedSlot || g.usedPick;
  $("hPick").disabled = on || !g.pick || g.usedPick;
  $("hSlot").lastElementChild.textContent = `剩 ${g.slot} 次`;
  $("hPick").lastElementChild.textContent = `剩 ${g.pick} 次`;
  for (const b of $("choices").children) b.disabled = on;
}
const isMark = c => /[\p{P}\p{S}\s]/u.test(c);
function paintSlots(reveal) {
  const typed = [...$("answer").value].filter(c => !isMark(c));
  let n = 0;
  $("slots").replaceChildren(...[...q.a].filter(c => !isMark(c)).map((c, i) => {
    const s = document.createElement("span");
    const t = typed[n++];
    if (reveal) { s.textContent = c; s.className = "ans"; }
    else if (t) s.textContent = t;
    else if (g.shown.has(i)) { s.textContent = c; s.className = "hint"; }
    return s;
  }));
}
function startTimer() {
  clearInterval(tick);
  const paint = () => { $("timer").textContent = `${g.left} 秒`; $("timer").className = g.left <= 10 ? "low" : ""; };
  paint();
  tick = setInterval(() => { g.left--; paint(); if (g.left <= 0) settle(false, THEMES[theme].late); }, 1000);
}
function settle(ok, why) {
  if (!g.open) return;
  g.open = false; g.token++; clearInterval(tick); lock(true); stopClip("player"); $("clip").hidden = true;
  $("line").textContent = q.q;
  g.log.push({ q, ok });
  $("answerForm").hidden = $("hints").hidden = true;
  $("card").className = ok ? "right" : "wrong";
  paintSlots(true);
  ok ? sfx.good() : sfx.bad();
  const last = g.i === g.list.length - 1, mil = g.mode === "million";
  if (ok && mil) g.won = PRIZE[g.i];
  if (ok && !mil) g.score += 10 - (g.usedSlot ? 3 : 0) - (g.usedPick ? 5 : 0);
  $("verdict").textContent = ok ? THEMES[theme].good + (mil ? `獲得 ${money(g.won)}` : "") : `${why || THEMES[theme].bad}，正確答案如上`;
  $("money").textContent = mil ? `目前 ${money(ok ? g.won : g.i >= SAFE_AT ? PRIZE[SAFE_AT - 1] : 0)}` : `${g.score} 分`;
  g.over = last || (mil && !ok);
  if (mil && !ok) g.won = g.i >= SAFE_AT ? PRIZE[SAFE_AT - 1] : 0;
  $("after").hidden = false;
  $("walk").hidden = !(mil && ok && !last);
  $("reveal").hidden = !(q.yt && q.r > q.e);
  $("next").textContent = g.over ? "看結果" : "下一題";
  $("next").focus({ preventScroll: true });
}
function finish() {
  g.token++; clearInterval(tick); stopClip("player"); $("clip").hidden = true;
  const mil = g.mode === "million", right = g.log.filter(x => x.ok).length;
  $("endKind").textContent = mil ? `《${THEMES[theme].name}》百萬挑戰，你帶走` : `《${THEMES[theme].name}》自由挑戰，你拿到`;
  $("endScore").textContent = mil ? money(g.won) : `${g.score} 分`;
  $("endNote").textContent = `接對 ${right} 句，共 ${g.log.length} 題`;
  $("saveForm").hidden = !(mil && g.won > 0);
  $("nick").value = load("nick", "");
  $("recap").replaceChildren(...g.log.map(({ q, ok }) => {
    const li = document.createElement("li"), b = document.createElement("b"), s = document.createElement("small");
    li.className = ok ? "ok" : "bad"; b.textContent = q.a;
    s.textContent = `《${q.film}》${q.who || ""}　${ok ? "答對" : "答錯"}`;
    li.append(q.q, b, s); return li;
  }));
  show("end"); if (mil && g.won === 1000000) sfx.win();
}

$("answerForm").onsubmit = e => { e.preventDefault(); if (g.open && norm($("answer").value)) settle(judge($("answer").value, q)); };
$("answer").oninput = () => paintSlots();
$("hSlot").onclick = async () => {
  if (!g.open) return;
  const mine = q, chars = [...q.a].filter(c => !isMark(c));
  g.slot--; g.usedSlot = true; lock(false);
  let n = 1;
  for (let i = 0; i < (calm ? 1 : 12); i++) {
    n = 1 + (Math.random() * 3 | 0); $("verdict").textContent = `拉霸：翻開 ${n} 個字`; sfx.type();
    await new Promise(r => setTimeout(r, 70)); if (q !== mine || !g.open) return;
  }
  n = Math.min(n, Math.max(1, chars.length - 1));
  $("verdict").textContent = `拉霸：翻開 ${n} 個字`;
  shuffle(chars.keys()).slice(0, n).forEach(i => g.shown.add(i));
  paintSlots(); $("answer").focus({ preventScroll: true });
};
$("hPick").onclick = () => {
  if (!g.open) return;
  g.pick--; g.usedPick = true;
  let w = (q.w || []).filter(Boolean).slice(0, 2);
  if (w.length < 2) w = w.concat(shuffle(inTheme().filter(x => x.id !== q.id && norm(x.a) !== norm(q.a)).map(x => x.a))).slice(0, 2);
  $("choices").replaceChildren(...shuffle([q.a, ...w]).map(t => {
    const b = document.createElement("button"); b.textContent = t;
    b.onclick = () => {
      if (!g.open) return;
      for (const x of $("choices").children) if (x.textContent === q.a) x.className = "yes";
      if (t !== q.a) b.className = "no";
      settle(t === q.a);
    };
    return b;
  }));
  $("answerForm").hidden = true; $("choices").hidden = false; lock(false); $("choices").firstElementChild.focus({ preventScroll: true });
};
$("hReplay").onclick = async () => {
  if (!g.open) return;
  const token = ++g.token; $("hReplay").disabled = true;
  await present(token);
  if (alive(token) && g.open) { $("hReplay").disabled = false; $("answer").focus({ preventScroll: true }); }
};
$("next").onclick = () => { if (g.over) return finish(); g.i++; ask(); };
$("walk").onclick = finish;
$("reveal").onclick = async () => {
  const token = ++g.token; $("clip").className = ""; $("clip").hidden = false;
  await playClip("player", q.yt, Math.max(q.s || 0, q.e - 4), q.r);
  if (alive(token)) { stopClip("player"); $("clip").hidden = true; }
};
$("quit").onclick = () => { if (!confirm("離開後這一場不會留下紀錄，確定離開？")) return; g.token++; g.open = false; clearInterval(tick); stopClip("player"); $("clip").hidden = true; show("home"); };
$("again").onclick = () => g.mode === "million" ? startMillion() : startFree();
$("toHome").onclick = () => show("home");
$("saveForm").onsubmit = e => {
  e.preventDefault();
  const name = $("nick").value.trim(); if (!name) return;
  save("nick", name);
  const d = new Date(), rank = load("rank", []);
  rank.push({ name, theme, won: g.won, at: `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}` });
  rank.sort((a, b) => b.won - a.won); save("rank", rank.slice(0, 20));
  $("saveForm").hidden = true; openRank();
};

/* ---------- 首頁 ---------- */
for (const b of document.querySelectorAll("[data-go]")) b.onclick = () => { theme = b.dataset.theme; b.dataset.go === "million" ? startMillion() : openFree(); };
$("goHelp").onclick = () => $("dHelp").showModal();
const openRank = () => {
  const rank = load("rank", []);
  $("rank").replaceChildren(...(rank.length ? rank : [null]).map(r => {
    const li = document.createElement("li");
    if (!r) { li.textContent = "還沒有人上榜，第一名等你"; return li; }
    const b = document.createElement("b"); b.textContent = money(r.won); li.append(b, `${r.name}（${THEMES[r.theme] ? THEMES[r.theme].name + "，" : ""}${r.at}）`); return li;
  }));
  $("dRank").showModal();
};
$("goRank").onclick = openRank;
const paintSound = () => { $("sound").textContent = `音效：${soundOn ? "開" : "關"}`; $("sound").setAttribute("aria-pressed", soundOn); };
$("sound").onclick = () => { soundOn = !soundOn; save("sound", soundOn); paintSound(); sfx.good(); };
paintSound();

const paintFree = () => {
  const chip = (text, on, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.setAttribute("aria-pressed", on); b.onclick = () => { fn(); paintFree(); }; return b; };
  const have = freePool().length;
  $("freeTitle").textContent = `《${THEMES[theme].name}》自由挑戰`;
  $("levels").replaceChildren(...[[0, "不限"], [1, "簡單"], [2, "普通"], [3, "困難"]].map(([d, t]) => chip(t, freeD === d, () => { freeD = d; })));
  $("counts").replaceChildren(...[[5, "5 題"], [10, "10 題"], [999, "全部"]].map(([n, t]) => chip(t, freeN === n, () => { freeN = n; })));
  $("freeInfo").textContent = have ? `符合的有 ${have} 題，這場會出 ${Math.min(freeN, have)} 題` : "這個難度還沒有題目";
  $("startFree").disabled = !have;
};
const openFree = () => { paintFree(); $("dFree").returnValue = ""; $("dFree").showModal(); };
$("dFree").onclose = () => { if ($("dFree").returnValue === "go") startFree(); };

/* ---------- 題庫管理 ---------- */
$("qCat").innerHTML = Object.entries(THEMES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join("");
const ytId = s => { s = s.trim(); return /^[\w-]{11}$/.test(s) ? s : (s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})/) || [])[1] || ""; };
const split = s => s.split(/[/／]/).map(x => x.trim()).filter(Boolean);
const num = id => $(id).value === "" ? undefined : Number($(id).value);
const msg = t => { $("qMsg").textContent = t; };
const listBank = () => {
  const k = $("qFind").value.trim().toLowerCase();
  $("qList").replaceChildren(...bank().filter(x => (x.film + x.q + x.a + (x.who || "")).toLowerCase().includes(k)).map(x => {
    const li = document.createElement("li"), d = document.createElement("div"), s = document.createElement("small"), e = document.createElement("button"), r = document.createElement("button");
    s.textContent = `《${x.film}》難度 ${x.d}${x.yt ? "，有影片" : ""}${edits[x.id] ? "，本機修改" : ""}`;
    d.append(`${x.q}${x.a}`, s);
    e.textContent = "編輯"; e.onclick = () => fill(x);
    r.textContent = "刪除"; r.onclick = () => {
      if (!confirm(`刪除「${x.q}${x.a}」？`)) return;
      if (window.QUESTIONS.some(y => y.id === x.id)) edits[x.id] = null; else delete edits[x.id];
      save("edits", edits); listBank();
    };
    li.append(d, e, r); return li;
  }));
};
function fill(x) {
  const v = { qId: x.id, qFilm: x.film, qYear: x.year, qWho: x.who, qCat: x.cat, qD: x.d, qQ: x.q, qA: x.a, qAlt: (x.alt || []).join(" / "), qW: (x.w || []).join(" / "), qYt: x.yt, qS: x.s, qE: x.e, qR: x.r };
  for (const [id, val] of Object.entries(v)) $(id).value = val ?? "";
  msg("正在編輯既有題目"); $("dBank").scrollTo(0, 0); $("qFilm").focus();
}
$("goBank").onclick = () => { listBank(); $("dBank").showModal(); };
$("dBank").onclose = () => { stopClip("testPlayer"); $("testBox").hidden = true; };
$("qFind").oninput = listBank;
$("qForm").onreset = () => { $("qId").value = ""; msg(""); stopClip("testPlayer"); $("testBox").hidden = true; };
$("qForm").onsubmit = e => {
  e.preventDefault();
  const yt = ytId($("qYt").value);
  if ($("qYt").value.trim() && !yt) return msg("看不懂這個 YouTube 網址，請檢查一次");
  if (yt && !(num("qE") > (num("qS") || 0))) return msg("有放影片時，停住秒數要大於開始秒數");
  if (!norm($("qA").value)) return msg("答案不能只有標點符號");
  const id = $("qId").value || "u" + Date.now().toString(36);
  const x = { id, cat: $("qCat").value, d: Number($("qD").value), film: $("qFilm").value.trim(), year: num("qYear"), who: $("qWho").value.trim(), q: $("qQ").value.trim(), a: $("qA").value.trim(), alt: split($("qAlt").value), w: split($("qW").value).slice(0, 2) };
  if (yt) Object.assign(x, { yt, s: num("qS") || 0, e: num("qE"), r: num("qR") });
  const old = bank().find(y => y.id === id);
  if (old?.m && old.yt === yt) x.m = old.m;
  edits[id] = x;
  const ok = save("edits", edits);
  $("qForm").reset(); listBank(); msg(ok ? "已儲存" : "瀏覽器不允許儲存，重新整理後會消失，請先匯出");
};
$("qTest").onclick = async () => {
  const yt = ytId($("qYt").value), s = num("qS") || 0, e = num("qE");
  if (!yt || !(e > s)) return msg("請先填 YouTube 網址、開始秒數與停住秒數");
  $("testBox").hidden = false; msg("播放中…");
  const ok = await playClip("testPlayer", yt, s, e);
  if (players.testPlayer) msg(ok ? `停在 ${e} 秒` : "影片無法播放，可能不允許嵌入或已下架");
};
$("qExport").onclick = () => {
  const text = "// 題庫（由題庫管理匯出）\nwindow.QUESTIONS = [\n" + bank().map(x => "  " + JSON.stringify(x)).join(",\n") + "\n];\n";
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/javascript" })); a.download = "questions.js"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$("qUndo").onclick = () => { if (!confirm("這台瀏覽器上的題庫修改會全部清掉，且無法復原。確定？")) return; edits = {}; save("edits", edits); $("qForm").reset(); listBank(); };

if (LOCAL) $("goBank").hidden = false; else { $("goBank").remove(); $("dBank").remove(); }

/* ---------- 海報細節與觀眾席 ---------- */
$("dots").innerHTML = [0, 1, 2].flatMap(y => [0, 1, 2].map(x => {
  const cx = 84 + x * 46, cy = 120 + y * 46, eye = y === 0 && x !== 1, c = ["#1f5f8b", "#b3261e", "#2f6b3a"][y];
  return `<circle cx="${cx}" cy="${cy}" r="18" fill="${c}"/><circle cx="${cx}" cy="${cy}" r="12" fill="#f6ecd4"/><circle cx="${cx}" cy="${cy}" r="${eye ? 9 : 6}" fill="${eye ? "#1c0d06" : c}"/>`;
})).join("");
$("flowers").innerHTML = [[220, 76, 17, "#e8557a"], [184, 82, 11, "#f7b7c6"], [256, 82, 11, "#f7b7c6"], [146, 84, 8, "#f2c45a"], [294, 84, 8, "#f2c45a"]].map(([x, y, r, c]) =>
  [0, 72, 144, 216, 288].map(t => `<circle cx="${x + r * .7 * Math.sin(t / 57.3)}" cy="${y - r * .7 * Math.cos(t / 57.3)}" r="${r * .6}" fill="${c}"/>`).join("") + `<circle cx="${x}" cy="${y}" r="${r * .4}" fill="#fff0c2"/>`).join("");
document.querySelector(".seats").innerHTML = Array.from({ length: 13 }, (_, i) => {
  const x = i * 100 - 10, h = [0, 8, 3, 12, 5][i % 5];
  return `<g fill="#1b060a"><circle cx="${x + 50}" cy="${34 + h}" r="20"/><path d="M${x + 10} 90v-16q0-22 40-22t40 22v16z" transform="translate(0 ${h / 2})"/></g>`;
}).join("") + '<path d="M0 82h1200v8H0z" fill="#1b060a"/>';

window.__game = { judge, bank, state: () => ({ g, q }) }; // 測試用
}
