// Sailo dashboard. No build step: plain ES modules, live state over Server-Sent Events.
// Covers UI-01 role switcher, UI-02 portals, UI-03 voyage, UI-04 decision stream, OPS-01 debug panel.

const $ = (sel) => document.querySelector(sel);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (x) => (x == null || x === "" ? null : Number(x));
const fmtXlm = (x) => (x == null ? "—" : `${Number(x).toLocaleString("en-US", { maximumFractionDigits: 2 })} XLM`);
const fmtPhp = (x) => (x == null ? "—" : `₱${Math.round(Number(x) * 1000).toLocaleString("en-US")}`);
const short = (h, n = 6) => (h ? `${h.slice(0, n)}…${h.slice(-4)}` : "");
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "");
const copyBtn = (v, what = "transaction hash") => `<button type="button" class="copy" data-copy="${esc(v)}" aria-label="Copy ${esc(what)}" title="Copy ${esc(what)}"><span aria-hidden="true">⧉</span></button>`;
const txLink = (t) =>
  t.url
    ? `<span class="tx"><a href="${esc(t.url)}" target="_blank" rel="noopener" title="Open on Stellar Expert (Testnet)">${esc(short(t.hash, 8))} ↗</a>${copyBtn(t.hash)}</span>`
    : `<span class="tx"><span class="mono">${esc(short(t.hash, 8))}</span><span class="sim-tag" title="In-memory simulation: no Testnet transaction">simulated</span>${copyBtn(t.hash)}</span>`;

const STEPS = ["TOKENIZED", "FUNDED", "ADVANCED", "IN_TRANSIT", "BERTHED", "PAID", "SETTLED"];
const ORDER = ["DRAFT", ...STEPS];
const rank = (s) => ORDER.indexOf(s);

let S = null; // latest server state
let role = localStorage.getItem("role") || "ops";
try {
  if (!["shipowner", "investor", "debtor", "ops"].includes(role)) role = "ops";
} catch {
  role = "ops";
}
const pending = new Set(); // actions the user just clicked (spinner until the server reports busy)

// Operator token for mode switching: open /app?ops=<OPS_TOKEN> once; it is kept in this browser and removed from the URL.
let opsToken = null;
try {
  const u = new URL(location.href);
  const t = u.searchParams.get("ops");
  if (t) {
    localStorage.setItem("opsToken", t);
    u.searchParams.delete("ops");
    history.replaceState(null, "", u.pathname + u.search + u.hash);
  }
  opsToken = localStorage.getItem("opsToken");
} catch {
  opsToken = null;
}

// ---------------- API ----------------
async function act(path, label) {
  pending.add(path);
  render();
  try {
    const r = await fetch(`/api/${path}`, { method: "POST", headers: opsToken ? { "x-ops-token": opsToken } : {} });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) toast(j.error || `${label} failed (${r.status})`, true);
  } catch (e) {
    toast(`Network error: ${e.message}`, true);
  } finally {
    setTimeout(() => {
      pending.delete(path);
      render();
    }, 500);
  }
}

let toastTimer;
function toast(msg, bad = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = `toast show${bad ? " bad" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = "toast"), 4200);
}

function connect() {
  let es;
  const start = () => {
    es = new EventSource("/api/stream");
    es.onmessage = (ev) => {
      try {
        S = JSON.parse(ev.data);
        render();
      } catch {
        /* ignore partial frames */
      }
    };
    es.onerror = () => {
      es.close();
      setTimeout(start, 2000);
      fetch("/api/state").then((r) => r.json()).then((j) => { S = j; render(); }).catch(() => {});
    };
  };
  start();
}

// ---------------- helpers ----------------
const busy = () => !!S?.busy;
const chainReady = () => !!S?.config?.chainReady;
const isSim = () => S?.config?.mode === "simulation";

// Balances at the start of each run, so wallets can show what this run moved.
const baseline = {};
function noteBaseline() {
  if (!S || baseline[S.run] || S.status !== "DRAFT") return;
  if (Object.values(S.balances || {}).some((v) => v != null)) baseline[S.run] = { ...S.balances };
}

const BUSY_NAMES = {
  tokenize: "Tokenize & register",
  fund: "Fund 85% advance",
  depart: "Depart Manila",
  checkout: "Create Velo checkout",
  "simulate-webhook": "Simulate Velo webhook",
  guardrail: "Guardrail demo",
  default: "Simulate default",
  reset: "Reset",
  "run-demo": "Run Demo",
  "run-demo/ais-dark": "Run Demo (AIS goes dark)",
  "release-hold": "Ops review: release hold",
  "fast-forward": "Fast-forward",
  "mode/simulation": "Switch to simulation",
  "mode/testnet": "Switch to Testnet",
};

function button(path, label, { cls = "", enabled = true, title = "" } = {}) {
  const spinning = pending.has(path) || (!!S?.busy && S.busy === BUSY_NAMES[path]);
  const dis = !enabled || (busy() && path !== "fast-forward") || pending.has(path);
  return `<button class="btn ${cls}" data-act="${esc(path)}" data-label="${esc(label)}" ${dis ? "disabled" : ""} title="${esc(title)}">${spinning ? '<span class="spin"></span>' : ""}${esc(label)}</button>`;
}

function field(label, value, full = false) {
  return `<div class="field${full ? " full" : ""}"><label>${esc(label)}</label><div class="val">${value}</div></div>`;
}

function wallet(name, key) {
  const addr = S.addresses?.[key];
  const bal = S.balances?.[key];
  const base = baseline[S.run]?.[key];
  const delta = bal != null && base != null ? Number(bal) - Number(base) : 0;
  const d = Math.abs(delta) >= 0.01 ? `<span class="delta ${delta > 0 ? "up" : "down"}" title="Change during this run">${delta > 0 ? "+" : "−"}${fmtXlm(Math.abs(delta))}</span>` : "";
  const who = !addr
    ? '<span class="muted">not configured</span>'
    : isSim()
      ? `<span class="mono" title="Simulated wallet (local keypair, never on a network)">${esc(short(addr, 5))}</span>`
      : `<a href="https://stellar.expert/explorer/testnet/account/${esc(addr)}" target="_blank" rel="noopener" class="mono">${esc(short(addr, 5))}</a>`;
  return `<div class="wallet"><span>${esc(name)} wallet ${who}</span><span class="wallet-bal">${d}<b class="tnum">${fmtXlm(bal)}</b></span></div>`;
}

const txWhere = (re) => (S?.txs || []).filter((t) => re.test(t.label));

// ---------------- motion + in-place update helpers ----------------
// The main view is built once in index.html and updated in place: nodes persist across live updates, and a value is
// written only when it changed, so a running animation is never restarted or killed by an SSE message.
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
let booted = false; // false until the first state has painted: the first view shows the current state without motion
const anim = () => booted && !reduce.matches;
const SETTLE = "cubic-bezier(.16,1,.3,1)";
const STOP = "cubic-bezier(.4,0,1,1)";
const easeOut = (p) => 1 - Math.pow(1 - p, 4);
const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const T = (el, v) => { v = String(v); if (el._t !== v) { el.textContent = v; el._t = v; } };
const C = (el, name, on) => { if (el.classList.contains(name) !== !!on) el.classList.toggle(name, !!on); };
const A = (el, name, v) => { if (v == null || v === false) { if (el.hasAttribute(name)) el.removeAttribute(name); } else if (el.getAttribute(name) !== String(v)) el.setAttribute(name, v); };
const setHtml = (el, html) => { if (el._h !== html) { el._h = html; el.innerHTML = html; } };
const icon = (el, id) => { const u = el.querySelector("use"); if (u && u.getAttribute("href") !== `#i-${id}`) u.setAttribute("href", `#i-${id}`); };

// Old text fades out (fast), new text fades in and rises 8px (base). Regions never move.
function swap(el, v) {
  v = String(v);
  if (el._want === v) return;
  el._want = v;
  const wasRunning = el._anim && el._anim.playState === "running";
  el._anim?.cancel();
  const put = () => { el.textContent = v; el._t = v; };
  if (!anim() || el._t === undefined) return void put();
  const enter = () => { el._anim?.cancel(); put(); el._anim = el.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: SETTLE }); };
  if (wasRunning) return void enter(); // a newer update arrived mid-swap: jump straight to it
  el._anim = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "linear", fill: "forwards" });
  setTimeout(() => { if (el._want === v) enter(); }, 130);
}
// Count to a new whole-XLM value; the last frame always writes the exact real value, a newer update jumps cleanly.
function count(el, to, { suffix = " XLM", prefix = "" } = {}) {
  if (to == null || Number.isNaN(to)) { cancelAnimationFrame(el._raf); el._to = el._shown = undefined; return T(el, "—"); }
  if (el._to === to) return;
  el._to = to;
  cancelAnimationFrame(el._raf);
  const fin = prefix + nf.format(to) + suffix;
  const from = el._shown;
  const done = () => { el.textContent = fin; el._t = fin; el._shown = to; };
  if (!anim() || from == null || from === to) return done();
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / 480);
    if (p >= 1) return done();
    const v = from + (to - from) * easeOut(p);
    el.textContent = prefix + nf.format(Math.round(v)) + suffix;
    el._shown = v;
    el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}
const plain = (el, text) => { cancelAnimationFrame(el._raf); el._to = el._shown = undefined; swap(el, text); };
function rise(els, stagger = 60) {
  if (!anim()) return;
  [...els].forEach((el, i) => el.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 240, delay: i * stagger, easing: SETTLE, fill: "backwards" }));
}
const BURST = {
  receipt: [{ transform: "translateY(0)" }, { transform: "translateY(-4px)" }, { transform: "none" }],
  anchor: [{ transform: "rotate(0)" }, { transform: "rotate(-14deg)" }, { transform: "rotate(8deg)" }, { transform: "none" }],
  lock: [{ transform: "scale(1)" }, { transform: "scale(1.15)" }, { transform: "scale(1)" }],
  book: [{ transform: "rotate(0)" }, { transform: "rotate(-10deg)" }, { transform: "none" }],
};
function burst(el, kind) { if (anim() && el) el.animate(BURST[kind], { duration: 480, easing: SETTLE }); }

// Persistent button: label, action, state and icons are updated in place.
function setBtn(b, o) {
  if (!o) { if (!b.hidden) b.hidden = true; return; }
  if (b.hidden) b.hidden = false;
  const path = o.act;
  const spinning = pending.has(path) || (!!S?.busy && S.busy === BUSY_NAMES[path]);
  const dis = !o.enabled || (busy() && path !== "fast-forward") || pending.has(path);
  if (b.dataset.act !== path) b.dataset.act = path;
  b.dataset.label = o.label;
  if (!b._built) {
    b.innerHTML = `<svg class="ic lead" aria-hidden="true"><use href="#i-dot"/></svg><span class="bl"></span><span class="ring" aria-hidden="true" hidden></span><svg class="ic trail" aria-hidden="true"><use href="#i-arrow"/></svg>`;
    b._built = true;
    b._bl = b.querySelector(".bl"); b._lead = b.querySelector(".lead"); b._trail = b.querySelector(".trail"); b._ring = b.querySelector(".ring");
  }
  if (spinning && !b._spin) b.style.minWidth = `${b.getBoundingClientRect().width}px`;
  if (!spinning && b._spin) b.style.minWidth = "";
  b._spin = spinning;
  T(b._bl, spinning ? "Working" : o.label);
  if (b._ring.hidden === !spinning) b._ring.hidden = !spinning;
  const lead = !spinning && o.lead, trail = !spinning && o.trail;
  if (b._lead.style.display !== (lead ? "" : "none")) b._lead.style.display = lead ? "" : "none";
  if (b._trail.style.display !== (trail ? "" : "none")) b._trail.style.display = trail ? "" : "none";
  if (lead) icon(b._lead, o.lead);
  if (trail) icon(b._trail, o.trail);
  if (b.disabled !== dis) b.disabled = dis;
  A(b, "title", o.title || "");
  A(b, "aria-busy", spinning ? "true" : null);
}

// ---------------- derived view data (state only) ----------------
const NAMES = ["Registered", "Funded", "Advance paid", "At sea", "Arrived", "Invoice paid", "Settled"];
const FAILS = ["Registration", "Funding", "Advance", "Sailing", "Arrival", "Payment", "Settlement"];
const num0 = (x) => (x == null || x === "" ? 0 : Number(x));
const face = () => num0(S.invoice.faceXlm);
const cap = () => num0(S.invoice.payouts.maxAmount);
const lastDec = () => (S.decisions || []).at(-1);
const hasAdvance = () => rank(S.status) >= rank("ADVANCED") || ((S.status === "HOLD" || S.status === "DEFAULT") && rank(S.holdFrom || "DRAFT") >= rank("ADVANCED")) || txWhere(/authorize \(SHIPOWNER 850/).length > 0;
const refusedNow = () => lastDec()?.decision === "REFUSED";
const largestPaid = () => Math.max(0, ...(S.decisions || []).filter((d) => d.ok && d.decision !== "REFUSED").flatMap((d) => (d.payouts || []).map((p) => num0(p.xlm))));
// Signal-lost gap and off-lane distance, read from the position reports the server sent.
function gapInfo() {
  const t = S.voyage.ticks || [];
  if (t.length < 3) return null;
  const d = t.slice(1).map((k, i) => k.voyageHour - t[i].voyageHour);
  const med = [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)];
  let gi = 0;
  d.forEach((x, i) => { if (x > d[gi]) gi = i; });
  if (!(d[gi] >= 3 && d[gi] >= 1.5 * med)) return null;
  return { hours: d[gi], a: t[gi], b: t[gi + 1], ai: gi, off: Math.max(0, ...t.map((k) => k.laneKm || 0)) };
}

function stepsView() {
  const st = S.status;
  let r = rank(st === "HOLD" ? S.holdFrom || "DRAFT" : st === "DEFAULT" ? (S.voyage.berthed ? "BERTHED" : hasAdvance() ? "ADVANCED" : "FUNDED") : st);
  if (r < 0) r = 0;
  if (S.error && st !== "SETTLED") return { n: `Step ${Math.min(r + 1, 7)} of 7`, name: `${FAILS[Math.min(r, 6)]} failed`, done: r, mark: r, kind: "bad" };
  if (st === "HOLD") return { n: "Step 7 of 7", name: "On hold", done: r, mark: r, kind: "hold" };
  if (st === "DEFAULT") return { n: `Step ${r + 1} of 7`, name: "Not paid", done: r, mark: r, kind: "bad" };
  if (r === 0) return { n: "7 steps", name: "Not started", done: 0, mark: -1 };
  return { n: `Step ${r} of 7`, name: NAMES[r - 1], done: r, mark: -1 };
}

function renderTop() {
  const c = S.config;
  const v = stepsView();
  const segs = $("#steps").querySelectorAll(".segs i");
  segs.forEach((s, i) => {
    C(s, "done", i < v.done);
    C(s, "bad", i === v.mark && v.kind === "bad");
    C(s, "hold", i === v.mark && v.kind === "hold");
  });
  T($("#steps-n"), v.n);
  swap($("#steps-name"), v.name);
  C($("#steps-name"), "bad", v.kind === "bad");
  C($("#steps-name"), "hold", v.kind === "hold");
  const sim = c.mode === "simulation";
  T($("#net-label"), sim ? "Simulation mode" : c.chainReady ? "Stellar Testnet" : "Wallets missing");
  $("#net-label").parentElement.title = sim ? "Contracts run in memory with the same rules. No Testnet transactions." : c.chainReady ? "Noir contracts via @noirx402/agent-sdk on Stellar Testnet" : c.missing.join(", ");
  C($("#net"), "sim", sim);
  const tok = opsToken ? "" : " Operator action: it works if this server has no OPS_TOKEN, otherwise it needs the stored ops token.";
  for (const [id, path, on, ok, ttl] of [["#net-testnet", "mode/testnet", c.mode === "testnet", c.mode !== "testnet" && c.canGoLive, c.canGoLive ? "Real Testnet transactions." : "Testnet wallets are not configured on this host."], ["#net-sim", "mode/simulation", sim, !sim, "In-memory contracts with the same rules; use if Testnet is down."]]) {
    const b = $(id);
    C(b, "on", on);
    const dis = !ok || busy() || pending.has(path);
    if (b.disabled !== dis) b.disabled = dis;
    A(b, "title", ttl + tok);
  }
  T($("#net-note"), `${c.veloCheckout ? "Velo checkout live" : "Velo checkout simulated"} · ${c.llm ? "AI agent decides PROCEED or HOLD; amounts and gates stay in code" : "Rules agent (no LLM key)"} · 1 XLM = ₱1,000`);
  const roleTabs = document.querySelectorAll("#roles button");
  roleTabs.forEach((b) => { const on = b.dataset.role === role; A(b, "aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
}

function renderBanner() {
  const c = S.config;
  setHtml($("#banner"), !c.chainReady ? `<div class="banner bad"><div><b>On-chain actions are disabled:</b> missing ${esc(c.missing.join(", "))}. Run <code>npm run provision</code>, set the wallet env vars, or ${button("mode/simulation", "Use simulation mode", { cls: "sm" })}</div></div>` : "");
  T($("#ledger-note"), c.mode === "simulation" ? "simulation mode: no explorer links" : "every transaction links to Stellar Expert (Testnet)");
}

// ---------------- hero: headline, support line and the next action ----------------
function stage() {
  const p = S.invoice.payouts;
  const st = S.status;
  const next = (a, l, extra = {}) => ({ act: a, label: l, ...extra });
  const agent = S.config.llm ? "An AI agent" : "A rules agent";
  const map = {
    DRAFT: ["Get paid the day the ship sails.", `Sailo advances 85% of a freight invoice. ${agent} decides when to pay.`, next("tokenize", "Register invoice on-chain"), "receipt"],
    TOKENIZED: ["Invoice registered.", `The invoice hash is on-chain. The agent's limit is ${fmtXlm(p.maxAmount)} per payment.`, next("fund", "Fund the advance"), "receipt"],
    FUNDED: ["Advance funded.", `An investor locked ${fmtXlm(p.advance)} in escrow. The agent pays the shipowner once the ship is underway.`, next("depart", "Depart Manila"), "anchor"],
    ADVANCED: ["The ship sailed. The advance is paid.", "Next: the ship reaches Cebu and the cargo owner pays the invoice.", next("fast-forward", "Fast-forward to Cebu", { lead: "ff" }), "ship"],
    IN_TRANSIT: ["The ship is at sea.", "The advance is paid. Settlement waits until the ship berths in Cebu.", next("fast-forward", "Fast-forward to Cebu", { lead: "ff" }), "ship"],
    BERTHED: ["The ship arrived in Cebu.", "The agent signed a proof of delivery. Now the cargo owner pays the invoice.", S.checkout ? next("simulate-webhook", "Simulate cargo owner payment") : next("checkout", "Create Velo checkout"), "anchor"],
    PAID: ["The cargo owner paid.", "The payment was confirmed. The agent is checking the split and settling.", null, "receipt"],
    SETTLED: ["Everyone is paid.", `The cargo owner paid and the agent split the money. ${S.escrowXlm == null || Number(S.escrowXlm) === 0 ? "Escrow is empty." : `Escrow shows ${fmtXlm(S.escrowXlm)}.`}`, null, "check"],
    HOLD: canRelease()
      ? [isModel(lastHold().engine) ? "The AI paused the payment." : "A safety check paused the payment.", "No money moved. A person reviews the voyage, then the agent decides again.", next("release-hold", "Release hold", { title: "Operator only: needs the ops token when this server has one" }), "pause"]
      : ["The payment is on hold.", "The agent stopped because a check failed. No money moved. The reason is in the decision list below.", null, "pause"],
    DEFAULT: ["The cargo owner never paid.", "Ops revoked the agent and swept what was left in escrow back to the treasury.", null, "warn"],
  };
  const [h, t, manual, ic] = map[st] || [st, "", null, "receipt"];
  let m = manual;
  if (st === "FUNDED" && S.voyage.running) m = next("fast-forward", "Fast-forward to Cebu", { lead: "ff" });
  if (st === "BERTHED" && S.payment) m = null;
  const tone = st === "SETTLED" ? "settled" : st === "HOLD" ? "hold" : st === "DEFAULT" ? "bad" : "plain";
  return { h, t, manual: m, ic, tone };
}
function moment() {
  const last = lastDec();
  const sim = isSim() ? " (simulated)" : "";
  if (last?.decision === "REFUSED")
    return { tone: "ok", key: last.id, ic: "lock", h: "Overspend blocked. The limit held.", t: `Safety test: we tried ${fmtXlm(S.invoice.faceXlm)}. The ${fmtXlm(S.invoice.payouts.maxAmount)} limit refused it.${sim ? " No money moved." : ""}` };
  return null;
}
function heroView() {
  const g = stage();
  const m = moment();
  const st = S.status;
  const done = ["SETTLED", "HOLD", "DEFAULT"].includes(st) && !canRelease();
  const runs = done || st === "DRAFT";
  const ok = (a) => chainReady() || a === "simulate-webhook";
  let pri = null, sec = null;
  if (S.error && !(st === "SETTLED")) {
    pri = { act: "reset", label: "Reset and retry", enabled: true, lead: "reset", trail: "arrow" };
    sec = S.config.mode === "testnet" ? { act: "mode/simulation", label: "Use Simulation", enabled: true, title: "Switch to the in-memory simulation. Operator action." } : null;
    return { key: `err-${S.error}`, tone: "bad", ic: "warn", h: "That step failed.", t: S.error, pri, sec };
  }
  if (runs) pri = { act: "run-demo", label: done ? "Run it again" : "Run full flow", enabled: chainReady(), title: "Drives every step automatically", trail: "arrow" };
  else if (g.manual && (!S.autopilot || g.manual[0] === "fast-forward" || g.manual.act === "fast-forward")) pri = { act: g.manual.act, label: g.manual.label, enabled: ok(g.manual.act), title: g.manual.title, lead: g.manual.lead, trail: "arrow" };
  if (st === "DRAFT" && g.manual) sec = { act: g.manual.act, label: "Step by step", enabled: chainReady(), title: g.manual.label };
  else sec = { act: "reset", label: "Start over", enabled: true, lead: "reset" };
  if (m) return { key: m.key, tone: m.tone, ic: m.ic, h: m.h, t: m.t, pri, sec };
  return { key: `${st}`, tone: g.tone, ic: g.ic, h: g.h, t: g.t, pri, sec };
}

let lastStatus = null, lastTx = -1, lastRefused = false;
function renderHero() {
  const v = heroView();
  const hero = $("#hero");
  for (const t of ["plain", "ok", "settled", "hold", "bad"]) C(hero, `t-${t}`, v.tone === t);
  const ic = $("#hero-ic");
  icon(ic, v.ic);
  swap($("#hero-h"), v.h);
  swap($("#hero-p"), v.t);
  A($("#hero-p"), "title", v.t.length > 90 ? v.t : null);
  // icons move once, on their own event
  if (booted) {
    if (S.status === "TOKENIZED" && lastStatus === "DRAFT") burst(ic.firstElementChild, "receipt");
    if (["ADVANCED", "IN_TRANSIT"].includes(S.status) && lastStatus === "FUNDED") burst(ic.firstElementChild, "anchor");
    if (v.tone === "ok" && !lastRefused) burst(ic.firstElementChild, "lock");
  }
  lastStatus = S.status;
  setBtn($("#h-pri"), v.pri);
  setBtn($("#h-sec"), v.sec);
  const work = !!S.busy || S.voyage.running;
  $("#hero-work").hidden = !work;
  if (work) T($("#hero-work-t"), S.autopilot ? "Demo running" : S.busy ? S.busy : "Watching the voyage");
}

// ---------------- route line, map ----------------
const R = { p: 0, has: false, lastKey: "", gap: null };
function placeRoute(jump) {
  const rt = $("#rt"), pill = $("#rt-pill");
  const W = rt.clientWidth, pw = pill.offsetWidth;
  if (!W) return;
  const f = (q) => q * (W - pw) + pw / 2;
  if (jump) rt.classList.add("nt");
  pill.style.transform = `translateX(${(R.p * (W - pw)).toFixed(1)}px)`;
  $("#rt-sail").style.transform = `scaleX(${R.has ? (f(R.p) / W).toFixed(4) : 0})`;
  const g = R.gap, gl = $("#rt-gap");
  gl.style.display = g ? "" : "none";
  if (g) { const a = f(g.a.progress), b = f(g.b.progress); gl.style.left = `${a.toFixed(1)}px`; gl.style.width = `${Math.max(0, b - a).toFixed(1)}px`; }
  if (jump) { rt.offsetWidth; requestAnimationFrame(() => rt.classList.remove("nt")); }
}
const MAP = {};
function buildMap() {
  const [mx, my] = px(14.58, 120.965);
  const [cx, cy] = px(10.3015, 123.908);
  const land = Object.entries(LAND).map(([n, p]) => `<polygon points="${ptsStr(p)}" class="land"/>`).join("");
  $("#map-svg").innerHTML = `${land}<polyline points="${ptsStr(ROUTE)}" class="m-route"/><circle id="m-fence" cx="${cx}" cy="${cy}" r="15" class="m-fence"/><path id="m-sail" class="m-sail" d=""/><path id="m-gap" class="m-gap" d=""/><circle cx="${mx}" cy="${my}" r="6" class="m-port"/><circle cx="${cx}" cy="${cy}" r="6" class="m-port"/><g id="m-ship" class="m-ship" style="transform:translate(${mx}px,${my}px)"><circle r="17" class="sh-bg"/><path d="M-1.5 -9L-1.5 4L-8 4Z" class="sh-a"/><path d="M1.5 -6L7 4L1.5 4Z" class="sh-b"/></g>`;
  Object.assign(MAP, { sail: $("#m-sail"), gap: $("#m-gap"), ship: $("#m-ship"), fence: $("#m-fence"), start: [mx, my] });
}
function placeMapLabel() {
  const lab = $("#map-gap");
  const g = R.gap;
  lab.hidden = !g;
  if (!g) return;
  const svg = $("#map-svg"), card = $("#map").getBoundingClientRect(), ctm = svg.getScreenCTM();
  if (!ctm) return;
  const a = px(g.a.lat, g.a.lng), b = px(g.b.lat, g.b.lng);
  const pt = new DOMPoint((a[0] + b[0]) / 2, (a[1] + b[1]) / 2).matrixTransform(ctm);
  lab.style.left = `${(pt.x - card.left + 12).toFixed(0)}px`;
  lab.style.top = `${(pt.y - card.top - 12).toFixed(0)}px`;
}
function renderVoyageViews() {
  const v = S.voyage, t = v.latest, ticks = v.ticks || [];
  const stopped = S.status === "HOLD" || S.status === "DEFAULT";
  const key = `${ticks.length}:${t?.seq ?? "-"}`;
  const prevN = R.n ?? 0;
  const jump = !anim() || ticks.length < prevN || (R.lastKey === key && false);
  const changed = key !== R.lastKey;
  R.gap = gapInfo();
  R.has = !!t;
  R.p = t ? t.progress : 0;
  const word = v.berthed ? "arrived" : t ? "at sea" : "in port";
  T($("#rt-pill-t"), word);
  C($("#rt"), "glide", anim() && !stopped);
  // pill + sailed line
  if (changed || R.first !== true) placeRoute(jump || R.first !== true);
  // map
  const [sx, sy] = t ? px(t.lat, t.lng) : MAP.start;
  const glide = anim() && !stopped && !jump;
  C(MAP.ship, "glide", glide);
  MAP.ship.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`;
  C(MAP.fence, "on", v.berthed);
  if (changed) {
    const pts = ticks.map((k) => px(k.lat, k.lng));
    const gi = R.gap ? R.gap.ai + 1 : -1;
    let d = ticks.length ? `M${MAP.start.map((x) => x.toFixed(1)).join(" ")}` : "";
    pts.forEach((p, i) => { d += `${i === gi ? "M" : "L"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`; });
    MAP.sail.setAttribute("d", d);
    const len = d ? MAP.sail.getTotalLength() : 0;
    const prev = jump ? len : Math.min(R.len ?? 0, len);
    const s = MAP.sail.style;
    s.transition = "none";
    s.strokeDasharray = `${len + 1}`;
    s.strokeDashoffset = `${len - prev}`;
    if (!jump && len > prev + 0.5) { MAP.sail.getBoundingClientRect(); s.transition = ""; s.strokeDashoffset = "0"; } else { s.strokeDashoffset = "0"; }
    R.len = len;
    MAP.gap.setAttribute("d", R.gap ? `M${px(R.gap.a.lat, R.gap.a.lng).map((x) => x.toFixed(1)).join(" ")}L${px(R.gap.b.lat, R.gap.b.lng).map((x) => x.toFixed(1)).join(" ")}` : "");
  }
  R.lastKey = key;
  R.n = ticks.length;
  R.first = true;
  C($("#map"), "settled", S.status === "SETTLED");
  placeMapLabel();
}

// ---------------- gauge, checks, invoice ----------------
function renderGauge() {
  const f = face(), c = cap(), pctLim = f ? Math.min(100, (c / f) * 100) : 88;
  const bar = $("#g-bar");
  const lim = `${pctLim.toFixed(2)}%`;
  if (bar.style.getPropertyValue("--lim") !== lim) bar.style.setProperty("--lim", lim);
  const st = S.status, refused = refusedNow(), largest = largestPaid();
  const llm = S.config.llm;
  swap($("#g-lbl"), `${llm ? "AI" : "Agent"} spending limit per payment`);
  count($("#g-limit"), c);
  const right = $("#g-rval"), rl = $("#g-rlbl");
  const rc = $("#gauge");
  C(rc, "refused", refused);
  C(rc, "held", st === "HOLD");
  if (refused) { swap(rl, "Safety test, blocked"); count(right, f); }
  else if (st === "HOLD") { swap(rl, "Final payouts"); plain(right, "On hold"); }
  else if (st === "DEFAULT") { swap(rl, "Agent shut off"); plain(right, "No more payments"); }
  else if (largest > 0) { swap(rl, st === "SETTLED" ? "Largest payout" : "Largest payout so far"); count(right, largest); }
  else { swap(rl, "Payments so far"); plain(right, S.error ? "None confirmed" : "None yet"); }
  C(right, "good", !refused && largest > 0 && st !== "HOLD" && st !== "DEFAULT");
  // fill: width of the largest real payout against the invoice
  const frac = f ? Math.min(1, largest / f) : 0;
  const tr = `translateX(${(-(1 - frac) * 100).toFixed(2)}%)`;
  if ($("#g-fill").style.transform !== tr) $("#g-fill").style.transform = tr;
  C($("#g-fill"), "off", refused);
  // overspend: the hatched attempt runs to the limit, pushes past it once, stops, turns amber
  if (refused && !lastRefused && anim()) {
    const rest = 100 - pctLim;
    $("#g-att").animate([{ clipPath: "inset(0 100% 0 0)", easing: SETTLE }, { clipPath: `inset(0 ${rest}% 0 0)`, offset: 0.667, easing: STOP }, { clipPath: "inset(0 0 0 0)" }], { duration: 720 });
    burst($("#g-lock").firstElementChild, "lock");
  }
  lastRefused = refused;
  const label = refused ? `Safety test: ${fmtXlm(f)} attempted against the ${fmtXlm(c)} limit, blocked.` : largest > 0 ? `Largest payout ${fmtXlm(largest)} against the ${fmtXlm(c)} limit.` : `${fmtXlm(c)} limit per payment. No payment yet.`;
  A(bar, "aria-label", label);
}

let ckKey = "";
let ckDec = null;
function checksView() {
  const d = lastDec();
  const p = S.invoice.payouts;
  const ok = (t, v) => ({ k: "ok", t, v });
  const bad = (t, v) => ({ k: "bad", t, v });
  const wait = (t) => ({ k: "wait", t });
  const st = S.status;
  const thinking = !!S.busy && ["FUNDED", "BERTHED", "PAID"].includes(st) && !S.error;
  if (S.error && st !== "SETTLED") {
    const r = Math.max(0, rank(st === "HOLD" ? S.holdFrom || "DRAFT" : st));
    return { title: "Step not completed", rows: [...(r > 0 ? [ok(`${NAMES[r - 1]} confirmed`)] : []), bad(S.error)], dec: d?.id };
  }
  if (!d) return { title: thinking ? "Agent is checking" : "What the agent checks first", thinking, rows: [wait("Invoice is registered and funded"), wait("Ship has left port"), wait("Payment is within the limit")] };
  const model = isModel(d.engine);
  const sim = S.payment?.simulated ? " (simulated)" : "";
  let title, rows;
  switch (d.decision) {
    case "ADVANCE": title = d.ok ? "Agent paid the advance" : "Advance not completed"; rows = d.ok ? [ok("Investor money was in escrow"), ok("Ship had left Manila"), ok("Payment was within the limit")] : [ok("Investor money was in escrow"), ok("Ship had left Manila"), bad(d.refusal ? `Stopped: ${d.refusal}` : "Payment not confirmed")]; break;
    case "BERTHED": title = "Delivery in Cebu was proven"; rows = [ok("Inside the Cebu port zone"), ok("Speed near zero for 3 reports"), ok("Signed by the agent")]; break;
    case "SETTLE": title = d.ok ? "Agent paid everyone" : "Settlement not completed"; rows = d.ok ? [ok("Delivery in Cebu was proven"), ok(`Payment confirmed${sim}`), ok("Split adds up to the invoice")] : [bad(d.refusal ? `Stopped: ${d.refusal}` : "Settlement not completed")]; break;
    case "REFUSED": title = "Safety test passed"; rows = [bad(`Over the limit by ${nf.format(face() - cap())} XLM`), ok("No transaction sent, no fee paid"), ok("Money still safe in escrow")]; break;
    case "HOLD": {
      title = d.reviewable ? (model ? "Agent wants a human check" : "A safety check paused the payment") : "Payment on hold";
      const g = gapInfo();
      rows = [];
      if (d.reviewable) rows.push(model ? ok("Payment rules passed") : bad("A hard limit was reached"));
      if (g) { rows.push(bad("Ship signal lost for", `${g.hours.toFixed(1)} hours`)); if (g.off >= 1) rows.push(bad("Came back off route by", `${g.off.toFixed(1)} km`)); }
      else (d.risks || []).slice(0, 2).forEach((r) => rows.push(bad(r)));
      if (!rows.length) rows.push(bad(d.refusal ? `Stopped: ${d.refusal}` : d.reason));
      rows = rows.slice(0, 3);
      break;
    }
    case "DEFAULT": title = "Operations shut the agent off"; rows = trace(d).slice(0, 3).map((x) => (x.s === "ok" ? ok(x.t) : bad(x.t))); break;
    default: title = d.decision; rows = trace(d).slice(0, 3).map((x) => (x.s === "ok" ? ok(x.t) : bad(x.t)));
  }
  if (thinking) title = "Agent is checking";
  return { title, rows, dec: d.id, thinking };
}
function renderChecks() {
  const v = checksView();
  swap($("#ck-t"), v.title);
  $("#ck-ring").hidden = !v.thinking;
  const ev = $("#ck-ev"), pf = $("#ck-proof");
  ev.hidden = !v.dec; pf.hidden = !S.attestation;
  ckDec = v.dec || null;
  const lis = [...$("#ck-l").children];
  const sig = JSON.stringify([v.dec, v.rows]);
  lis.forEach((li, i) => {
    const r = v.rows[i];
    if (li.hidden !== !r) li.hidden = !r;
    if (!r) return;
    const [ic, tx, val] = [li.querySelector(".ck-i"), li.querySelector(".ck-x"), li.querySelector(".ck-v")];
    if (!ic.firstChild) ic.innerHTML = `<svg class="ic" aria-hidden="true"><use href="#i-dot"/></svg>`;
    icon(ic, r.k === "ok" ? "check" : r.k === "bad" ? "x" : "dot");
    li.className = r.k;
    T(tx, r.t);
    A(tx, "title", r.t.length > 40 ? r.t : null);
    T(val, r.v || "");
  });
  if (sig !== ckKey) { if (ckKey && booted && v.dec !== undefined) rise(lis.filter((l) => !l.hidden)); ckKey = sig; }
  if (!ckKey) ckKey = sig;
}

function renderInvoice() {
  const p = S.invoice.payouts, st = S.status;
  const settled = st === "SETTLED";
  const f = face();
  swap($("#iv-lbl"), settled ? `Invoice split, ${nf.format(f)} XLM` : "Invoice, due in 60 days");
  T($("#iv-big"), fmtPhp(f));
  const rows = settled
    ? [["Shipowner", num0(p.advance) + num0(p.rebate), ""], ["Investor gain", num0(p.yield), "+"], ["Treasury fee", num0(p.fee), ""]]
    : [["Shipowner paid", hasAdvance() ? num0(p.advance) : 0, ""], ["In escrow", num0(S.escrowXlm), ""], ["Investor repaid", 0, ""]];
  rows.forEach(([l, v, pre], i) => {
    swap($(`#iv-l${i}`), l);
    count($(`#iv-v${i}`), v, { prefix: pre && v > 0 ? pre : "" });
    C($(`#iv-v${i}`), "good", v > 0 && (settled || i === 1 || i === 0));
  });
  const was = $("#inv").classList.contains("settled");
  C($("#inv"), "settled", settled);
  if (settled && !was && booted) rise($("#inv").querySelectorAll(".row"), 60);
}

function renderTests() {
  const st = S.status;
  const dark = S.scenario === "ais-dark";
  const items = [
    ["#t-ais", "run-demo/ais-dark", "Run: ship signal goes dark", chainReady(), "", dark && st === "HOLD", "The ship's signal drops for about 8 hours and it reappears off the sea lane. The rules alone would pay; the agent decides whether to."],
    ["#t-guard", "guardrail", "Run: overspend test", chainReady() && !!S.invoice.hash, "after registration", refusedNow(), `A single ${fmtXlm(face())} payout against the ${fmtXlm(cap())} limit. A safety test.`],
    ["#t-def", "default", "Cargo owner never pays", chainReady() && ["FUNDED", "ADVANCED", "IN_TRANSIT", "BERTHED", "HOLD"].includes(st), "after funding", st === "DEFAULT", "Ops revokes the agent and the escrow is swept back to the treasury."],
  ];
  for (const [id, act, label, enabled, hint, on, ttl] of items) {
    const b = $(id);
    const dis = !enabled || busy() || pending.has(act);
    if (b.disabled !== dis) b.disabled = dis;
    b.dataset.act = act;
    C(b, "on", !!on);
    const tag = b.querySelector(".tag");
    T(tag, dis ? (busy() ? "after demo" : hint) : "");
    A(b, "title", ttl);
    const spinning = pending.has(act) || (!!S.busy && S.busy === BUSY_NAMES[act]);
    C(b, "loading", spinning);
  }
  const sim = isSim();
  const veloSim = !S.config.veloCheckout || S.payment?.simulated || S.checkout?.simulated;
  T($("#fine"), `${sim ? "Simulation mode, nothing is on Stellar." : "Testnet prototype."} Ship positions are simulated.${veloSim ? " The cargo owner's payment is simulated." : ""} Companies are fictional. Demo rate: 1 XLM = ₱1,000.`);
  const n = (S.txs || []).length;
  if (lastTx >= 0 && n > lastTx) burst($("#ledger-open").firstElementChild, "book");
  lastTx = n;
}

function renderVoyageCard() {
  const v = S.voyage, t = v.latest;
  setHtml($("#voyage-card"), `
    <div class="voyage-top">
      <div><h2>Voyage · MV VisMin Pioneer</h2><div class="muted small">AIS simulator (offline, deterministic) · MMSI 548123456</div></div>
      <span class="geo ${v.berthed ? "on" : ""}">${v.berthed ? "● Berthed in Cebu geofence" : t?.inGeofence ? "● Inside geofence" : v.running ? "● Underway" : "○ In port"}</span>
    </div>
    <dl class="hud">
      <div><dt>Leg</dt><dd>${esc(t?.leg || "Manila South Harbor")}</dd></div>
      <div><dt>Status</dt><dd>${esc(t?.navStatus || "Moored")}</dd></div>
      <div><dt>Speed</dt><dd>${t ? t.sog.toFixed(1) : "0.0"} kn</dd></div>
      <div><dt>Position</dt><dd>${t ? `${t.lat.toFixed(3)}, ${t.lng.toFixed(3)}` : "14.580, 120.965"}</dd></div>
      <div><dt>Progress</dt><dd>${t ? Math.round(t.progress * 100) : 0}%</dd></div>
    </dl>
    ${S.attestation ? `<button type="button" class="callout teal proof" data-open="attestation"><b>✓ Delivery proven</b><span class="sub">Signed by the agent. View proof</span></button>` : ""}`);
}


// ---------------- role panels ----------------
function shipownerPanel() {
  const w = S.invoice.waybill || {};
  const adv = txWhere(/authorize \(SHIPOWNER 850/)[0];
  const advanced = rank(S.status) >= rank("ADVANCED") || (S.status === "HOLD" && rank(S.holdFrom) >= rank("ADVANCED"));
  return `
  <div class="card">
    <div class="card-head"><h2>Shipowner portal</h2><span class="muted small">MV VisMin Pioneer Shipping</span></div>
    <h3>Freight manifest (e-Waybill)</h3>
    <div class="fields">
      ${field("Waybill no.", esc(w.waybill_no))}
      ${field("Terms", esc(w.terms))}
      ${field("Vessel", `${esc(w.vessel)} · MMSI ${esc(w.vessel_mmsi)}`, true)}
      ${field("Route", esc(w.route), true)}
      ${field("Cargo owner", esc(w.debtor))}
      ${field("Due", esc(w.due_date))}
      ${field("Face value", `<b>₱1,000,000</b> <span class="muted">· ${fmtXlm(S.invoice.faceXlm)}</span>`, true)}
      ${S.invoice.hash ? field("Invoice hash (device id)", `<span class="mono">${esc(S.invoice.hash)}</span>`, true) : ""}
      ${S.invoice.hash ? field("Agent policy", `cap ${fmtXlm(S.invoice.payouts.maxAmount)} per payment · XLM only · expires ${esc((S.invoice.policyExpiresAt || "").slice(0, 10))}`, true) : ""}
    </div>
    <div class="actions">
      ${button("tokenize", "Tokenize & register", { cls: "primary", enabled: chainReady() && S.status === "DRAFT", title: "device_registry.register + agent_registry.register_agent" })}
      ${button("depart", "Depart Manila", { enabled: chainReady() && S.status === "FUNDED" && !S.voyage.running, title: "Start the AIS voyage; the agent releases the advance once underway" })}
    </div>
    ${
      advanced
        ? `<div class="callout gold"><div class="sub">Advance received</div><div class="big">${fmtXlm(S.invoice.payouts.advance)} <span class="muted" style="font-size:14px">(₱850,000)</span></div><div class="sub">for bunker fuel & port dues, the day the ship sailed ${adv ? "· " + txLink(adv) : ""}</div></div>`
        : `<div class="callout teal"><div class="sub">You will receive</div><div class="big">${fmtXlm(S.invoice.payouts.advance)} now</div><div class="sub">+ ${fmtXlm(S.invoice.payouts.rebate)} rebate when the cargo owner pays · no XLM needed for fees</div></div>`
    }
    ${S.status === "SETTLED" ? `<div class="callout teal"><div class="sub">Reserve rebate received at settlement</div><div class="big">${fmtXlm(S.invoice.payouts.rebate)}</div></div>` : ""}
    ${wallet("Shipowner", "SHIPOWNER")}
  </div>`;
}

function investorPanel() {
  const p = S.invoice.payouts;
  const funded = rank(S.status) >= rank("FUNDED") || S.status === "HOLD" || S.status === "DEFAULT";
  const settled = S.status === "SETTLED";
  const pct = settled ? 100 : funded ? 50 : 0;
  return `
  <div class="card">
    <div class="card-head"><h2>Investor portal</h2><span class="muted small">Freight receivable pool</span></div>
    <div class="callout teal" style="margin-top:0"><div class="sub">${esc(S.invoice.id)} · MV VisMin Pioneer · Manila → Cebu</div><div class="big">Isla Beverages Corp. · Net-60</div></div>
    <div class="stat-row" style="margin-top:12px">
      <div class="stat"><div class="k">Face value</div><div class="v">₱1,000,000</div><div class="s">${fmtXlm(S.invoice.faceXlm)}</div></div>
      <div class="stat"><div class="k">Advance required</div><div class="v">${fmtXlm(p.advance)}</div><div class="s">85% of face</div></div>
      <div class="stat"><div class="k">Expected yield</div><div class="v">${fmtXlm(p.yield)}</div><div class="s">3.0% of face · 3.53% on capital</div></div>
      <div class="stat"><div class="k">Tenor</div><div class="v">60 days</div><div class="s">≈21.5% simple annualized</div></div>
    </div>
    <div class="actions">${button("fund", "Fund 85% advance", { cls: "primary block", enabled: chainReady() && S.status === "TOKENIZED", title: "payment_escrow.fund_escrow from the LP wallet" })}</div>
    <div style="margin-top:14px">
      <div class="small muted" style="display:flex;justify-content:space-between"><span>Capital recovery</span><span>${settled ? `${fmtXlm(p.lpRepayment)} returned` : funded ? `${fmtXlm(p.advance)} deployed` : "not funded"}</span></div>
      <div class="progress" style="margin-top:6px"><span style="width:${pct}%"></span></div>
    </div>
    ${settled ? `<div class="callout teal"><div class="sub">Repaid by the settlement agent</div><div class="big">${fmtXlm(p.lpRepayment)}</div><div class="sub">${fmtXlm(p.advance)} principal + ${fmtXlm(p.yield)} yield</div></div>` : ""}
    ${S.status === "DEFAULT" ? `<div class="callout red"><div class="sub">Default: escrow swept to Treasury by ops recovery. Funds not yet advanced are returned off-escrow.</div></div>` : ""}
    ${wallet("LP", "LP")}
  </div>`;
}

function debtorPanel() {
  const c = S.checkout;
  const pay = S.payment;
  const canPay = S.status !== "DRAFT" && !pay;
  return `
  <div class="card">
    <div class="card-head"><h2>Cargo owner · pay invoice</h2><span class="muted small">Isla Beverages Corp. treasury</span></div>
    <div class="fields">
      ${field("From", "MV VisMin Pioneer Shipping")}
      ${field("Invoice", esc(S.invoice.id))}
      ${field("Amount due", `<b>₱1,000,000</b> <span class="muted">· ${fmtXlm(S.invoice.faceXlm)}</span>`, true)}
    </div>
    <div class="actions">
      ${button("checkout", c ? "Checkout created" : "Pay with Velo checkout", { cls: "primary", enabled: S.status !== "DRAFT" && !c })}
      ${button("simulate-webhook", "Simulate payment.succeeded", { enabled: canPay, title: "Signs a delivery exactly like Velo and posts it to /api/webhooks/velo" })}
    </div>
    ${
      c
        ? `<div class="callout teal"><div class="sub">Velo payment intent ${c.simulated ? "(simulated: no VELO_API_KEY)" : ""}</div><div class="mono">${esc(c.id)}</div>${c.checkoutUrl ? `<div style="margin-top:6px"><a class="btn gold" href="${esc(c.checkoutUrl)}" target="_blank" rel="noopener">Open Velo checkout ↗</a></div>` : ""}<div class="sub" style="margin-top:6px">${esc(c.amount)} ${esc(c.asset)} · status ${esc(c.status)}</div></div>`
        : ""
    }
    ${
      pay
        ? `<div class="callout ${pay.amountMatches ? "teal" : "red"}"><div class="sub">Webhook ${pay.simulated ? "(simulated delivery)" : ""} verified by ${esc(pay.verifiedBy)}</div><div class="big">payment.succeeded</div><div class="sub">${esc(pay.amountXlm)} XLM · delivery ${esc(pay.deliveryId)} · ${pay.amountMatches ? "amount matches invoice" : "AMOUNT MISMATCH"}</div></div>`
        : `<p class="muted small" style="margin-top:12px">Settlement waits for both a verified Velo webhook and the berthing attestation. The cargo owner never touches a crypto wallet.</p>`
    }
  </div>`;
}

function opsPanel() {
  const g = S.guardrail;
  const rec = S.recovery;
  return `
  <div class="card">
    <div class="card-head"><h2>Ops overview</h2><span class="muted small">run ${esc(S.run)}</span></div>
    <div class="stat-row">
      <div class="stat"><div class="k">Status</div><div class="v" style="font-size:15px">${esc(S.status)}</div></div>
      <div class="stat"><div class="k">Escrow</div><div class="v">${fmtXlm(S.escrowXlm)}</div></div>
    </div>
    ${
      g
        ? `<div class="callout ${g.unexpectedSuccess ? "red" : "teal"}"><div class="sub">Guardrail · ${esc(time(g.ranAt))}</div><div style="font-weight:700;margin:2px 0">${g.unexpectedSuccess ? "NOT refused!" : `Refused on-chain policy: ${esc(g.checkPayment?.reason || "")}`}</div><div class="sub">${esc(g.summary)}</div></div>`
        : `<p class="muted small" style="margin-top:12px">Guardrail: before settling, the agent tries a single 1,000 XLM payout against its 880 XLM cap. Noir's <code>agent_registry</code> refuses it.</p>`
    }
    ${rec ? `<div class="callout red"><div class="sub">Default recovery</div><div class="sub">escrow ${fmtXlm(Number(rec.escrowBefore) / 1e7)} → ${fmtXlm(Number(rec.escrowAfter) / 1e7)} · revoked agent check: ${esc(rec.checkAfterRevoke)}</div></div>` : ""}
    ${wallet("Treasury", "TREASURY")}
    ${wallet("Agent", "AGENT")}
  </div>`;
}

const ROLE_INTRO = {
  shipowner: ["⚓", "You're the shipowner", "Get 85% of your freight invoice the day the ship sails, and the rest when the cargo owner pays."],
  investor: ["◆", "You're the investor", "Fund a verified freight invoice and earn about 3% in 60 days. The agent repays you first."],
  debtor: ["₱", "You're the cargo owner", "Pay the freight invoice in pesos once the cargo arrives. No crypto wallet needed."],
  ops: ["◎", "You're running operations", "Watch the agent's checks and step in if something goes wrong. Switch role above to see each party's view."],
};

function roleIntro() {
  const [icon, title, text] = ROLE_INTRO[role];
  return `<div class="role-intro"><span class="ri-icon" aria-hidden="true">${icon}</span><div><b>${esc(title)}</b><p>${esc(text)}</p></div></div>`;
}

function renderRolePanel() {
  const map = { shipowner: [shipownerPanel], investor: [investorPanel], debtor: [debtorPanel], ops: [opsPanel] };
  setHtml($("#role-panel"), roleIntro() + map[role].map((f) => f()).join(""));
}

// ---------------- map data ----------------
const BOX = { lng0: 120.2, lng1: 125.0, lat0: 9.55, lat1: 14.95, w: 480, h: 520 };
const px = (lat, lng) => [((lng - BOX.lng0) / (BOX.lng1 - BOX.lng0)) * BOX.w, ((BOX.lat1 - lat) / (BOX.lat1 - BOX.lat0)) * BOX.h];
const ptsStr = (arr) => arr.map(([la, ln]) => px(la, ln).map((v) => v.toFixed(1)).join(",")).join(" ");
const ROUTE = [[14.58, 120.965], [14.4, 120.62], [13.75, 120.55], [13.6, 121.05], [12.95, 122.05], [12.25, 122.95], [11.3, 123.75], [10.75, 124.15], [10.42, 124.0], [10.3015, 123.908]];
// Schematic coastlines (approximate, for orientation only).
const LAND = {
  Luzon: [[14.95, 120.55], [14.95, 121.7], [14.1, 122.0], [14.05, 122.7], [14.1, 123.15], [13.6, 123.95], [12.8, 124.15], [12.95, 123.5], [13.35, 122.6], [13.55, 121.75], [13.72, 121.3], [13.75, 120.68], [14.15, 120.62], [14.35, 120.98], [14.62, 120.97], [14.75, 120.55]],
  Bataan: [[14.85, 120.3], [14.85, 120.55], [14.45, 120.6], [14.4, 120.45]],
  Mindoro: [[13.5, 120.4], [13.5, 121.5], [12.6, 121.6], [12.2, 121.2], [12.4, 120.8], [13.0, 120.5]],
  Marinduque: [[13.55, 121.85], [13.45, 122.15], [13.2, 122.05], [13.3, 121.85]],
  Panay: [[11.95, 121.9], [11.8, 122.7], [11.1, 123.1], [10.45, 122.5], [10.8, 121.95], [11.6, 121.85]],
  Masbate: [[12.6, 123.2], [12.3, 123.95], [11.85, 124.0], [12.15, 123.3]],
  Negros: [[10.95, 123.2], [10.5, 123.5], [9.9, 123.2], [9.6, 122.9], [9.9, 122.55], [10.4, 122.85], [10.95, 123.0]],
  Cebu: [[11.28, 124.0], [10.9, 124.02], [10.6, 123.95], [10.32, 123.885], [10.0, 123.75], [9.62, 123.42], [9.72, 123.3], [10.2, 123.55], [10.8, 123.78], [11.15, 123.85]],
  Bohol: [[10.15, 123.85], [10.1, 124.45], [9.75, 124.6], [9.6, 124.1], [9.7, 123.8]],
  Leyte: [[11.55, 124.35], [11.25, 125.0], [10.1, 125.25], [10.2, 124.75], [10.9, 124.4]],
  Samar: [[12.6, 124.2], [12.5, 125.0], [11.1, 125.0], [11.35, 124.9], [12.05, 124.4]],
};

// ---------------- money flow ----------------
function renderKpis() {
  const p = S.invoice.payouts;
  const settled = S.status === "SETTLED";
  const claimed = (S.txs || []).filter((t) => /claim/.test(t.label)).length;
  setHtml($("#kpis"), `
    <div class="card-head"><h2>Money flow</h2><span class="muted small">exact integer accounting: parts always sum to the invoice</span></div>
    <div class="kpis">
      <div class="stat"><div class="k">Escrow now</div><div class="v">${fmtXlm(S.escrowXlm)}</div><div class="s">${S.escrowXlm != null ? fmtPhp(S.escrowXlm) : "not funded"}</div></div>
      <div class="stat"><div class="k">Investor repayment</div><div class="v">${fmtXlm(p.lpRepayment)}</div><div class="s">advance + 3% yield</div></div>
      <div class="stat"><div class="k">Shipowner rebate</div><div class="v">${fmtXlm(p.rebate)}</div><div class="s">reserve minus yield & fee</div></div>
      <div class="stat"><div class="k">Protocol fee</div><div class="v">${fmtXlm(p.fee)}</div><div class="s">0.5% to treasury</div></div>
    </div>
    <dl class="glossary">
      <div><dt>Escrow</dt><dd>Money locked for this one invoice. Only the agent can release it, and only within its on-chain cap.</dd></div>
      <div><dt>Advance</dt><dd>85% of the invoice paid to the shipowner when the ship sails, so fuel and port dues are covered.</dd></div>
      <div><dt>Rebate</dt><dd>The 15% held back, returned to the shipowner after the cargo owner pays, minus the investor's yield and the fee.</dd></div>
      <div><dt>Settlement</dt><dd>When the cargo owner pays, the agent splits the money: investor first, then rebate, then fee.</dd></div>
    </dl>
    <div class="conserve ${settled ? "" : "muted"}">${settled ? `✓ Conservation: ${p.lpRepayment} + ${p.rebate} + ${p.fee} = ${S.invoice.faceXlm} XLM settled · ${claimed} claims landed · escrow ${fmtXlm(S.escrowXlm ?? 0)}` : `Settlement split: ${p.lpRepayment} + ${p.rebate} + ${p.fee} = ${S.invoice.faceXlm} XLM`}</div>`);
}
// What the executor verified before (or instead of) moving money. Mirrors packages/agent/src/executor.ts.
const seen = new Set();
const fresh = new Set();
let seenInit = false;
// Who made the call: a model (Claude or Gemini) or the rules.
const isModel = (e) => /^(claude|gemini)-/.test(e || "");
const engineLabel = (e) => (isModel(e) ? `AI agent · ${e}` : e || "");
const lastHold = () => [...(S.decisions || [])].reverse().find((d) => d.decision === "HOLD");
const canRelease = () => S.status === "HOLD" && !!lastHold()?.reviewable;

function trace(d) {
  const ok = (t) => ({ t, s: "ok" });
  const bad = (t) => ({ t, s: "bad" });
  const cap = S.invoice.payouts.maxAmount;
  if (d.decision === "ADVANCE" && d.ok)
    return [ok("Invoice registered by Sailo"), ok("Escrow funded and in FUNDED state"), ok("AIS: vessel underway"), ok("Payout recomputed: 85% of face to SHIPOWNER"), ok(`checkPayment: within ${cap} XLM cap`), ok("authorize + claim sent")];
  if (d.decision === "SETTLE" && d.ok)
    return [ok("Velo webhook signature verified"), ok("Paid amount equals invoice"), ok("Berthing attestation signed"), ok("Split recomputed and sums to face value"), ok(`checkPayment: each payout within ${cap} XLM cap`), ok("3 authorize + claims sent")];
  if (d.decision === "BERTHED") return [ok("Inside the 800 m Cebu geofence"), ok("Speed ≤ 0.5 kn for 3 readings"), ok("Record hashed and signed by the agent key")];
  if (d.decision === "REFUSED") return [ok(`Tried one ${fmtXlm(S.invoice.faceXlm)} payout`), bad(`Noir policy check: over the ${cap} XLM limit`), ok("Stopped before sending · no transaction, no fee")];
  if (d.decision === "DEFAULT") return [ok("Ops-triggered default"), ok("Agent revoked"), ok("Escrow swept to treasury")];
  if (d.decision === "HOLD" && d.reviewable)
    return isModel(d.engine)
      ? [ok("Rules: payout permitted (checks passed, under hard limits)"), bad("Agent judged the evidence needs a second look"), ok("No money moved · an ops review can release it")]
      : [bad("Hard limit reached (AIS dark or off the sea lane)"), ok("No money moved · an ops review can release it")];
  if (d.refusal) return [bad(`Stopped: ${d.refusal}`), ok("No money moved")];
  return [];
}
function renderDecisions() {
  const list = [...(S.decisions || [])].reverse();
  if (!list.length) {
    setHtml($("#decisions"), `<div class="empty">No decisions yet.<br/>Press <b>Run full flow</b> above. The agent decides on its own as facts arrive, and every check it makes shows up here.</div>`);
    return;
  }
  for (const d of list) if (!seen.has(d.id)) { seen.add(d.id); if (seenInit) { fresh.add(d.id); setTimeout(() => fresh.delete(d.id), 3000); } }
  seenInit = true;
  setHtml($("#decisions"), list
    .map((d, i) => {
      const pills = d.payouts.map((p) => `<span class="pill ${esc(p.role)} ${d.decision === "REFUSED" ? "strike" : ""}">${esc(p.role)}: ${esc(p.xlm)} XLM</span>`).join("");
      const txs = d.txs.map((t) => `<div><span class="muted">${esc(t.step)} ${esc(t.role)}</span> · ${txLink(t)}</div>`).join("");
      const refusal = d.refusal && d.decision !== "REFUSED" ? `<div class="small refusal ${d.decision === "REFUSED" ? "REFUSED" : ""}">refusal: <b>${esc(d.refusal)}</b>${d.detail ? ` · ${esc(d.detail)}` : ""}</div>` : "";
      return `<article class="dec" data-dec="${esc(d.id)}" tabindex="0" aria-haspopup="dialog">
        <div class="dec-head"><span class="badge b-${esc(d.decision)}">${esc(d.decision)}</span>${d.requested !== d.decision ? `<span class="engine">requested ${esc(d.requested)}</span>` : ""}<span class="engine">${esc(engineLabel(d.engine))}</span><span class="dec-time">${esc(time(d.at))}</span></div>
        <div class="dec-reason">${esc(d.decision === "REFUSED" ? `Tried to pay ${fmtXlm(S.invoice.faceXlm)} in one go. Noir refused: the limit is ${fmtXlm(S.invoice.payouts.maxAmount)}.` : d.reason)}</div>
        ${d.risks?.length ? `<ul class="small muted" style="margin:6px 0 0 18px">${d.risks.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}
        ${(() => { const tr = trace(d); return tr.length ? `<ol class="trace" aria-label="Checks">${tr.map((x, k) => `<li class="${x.s}" style="--i:${k}"><span aria-hidden="true">${x.s === "ok" ? "✓" : "✕"}</span>${esc(x.t)}</li>`).join("")}</ol>` : ""; })()}
        ${pills ? `<div class="pills">${pills}</div>` : ""}
        ${refusal}
        ${txs ? `<div class="dec-txs">${txs}</div>` : ""}
        ${d.finalEscrowXlm != null ? `<div class="small muted" style="margin-top:6px">escrow after: ${esc(d.finalEscrowXlm)} XLM</div>` : ""}
      </article>`;
    })
    .join(""));
}

function renderLedger() {
  const txs = [...(S.txs || [])].reverse();
  T($("#ledger-count"), txs.length);
  setHtml($("#ledger"), txs.length
    ? `<table><thead><tr><th>Time</th><th>Call</th><th>Signer</th><th>Transaction</th></tr></thead><tbody>${txs
        .map((t) => `<tr><td class="muted tnum" data-label="Time">${esc(time(t.at))}</td><td data-label="Call">${esc(t.label)}</td><td data-label="Signer"><span class="role-tag">${esc(t.role)}</span></td><td class="mono" data-label="Transaction">${txLink(t)}</td></tr>`)
        .join("")}</tbody></table>`
    : `<div class="empty">${isSim() ? "Simulated transactions appear here as the flow runs." : "Transactions appear here as they land on Stellar Testnet."}</div>`);
}

function renderOps() {
  const st = S.status;
  const actions = [
    button("run-demo", "Run Demo", { cls: "gold", enabled: chainReady() }),
    button("run-demo/ais-dark", "Run Demo: AIS goes dark", { enabled: chainReady() }),
    button("release-hold", "Ops review: release hold", { enabled: canRelease(), title: "Operator only: needs the ops token when this server has one" }),
    button("fast-forward", "Fast-forward to Cebu", { enabled: S.voyage.running || st === "FUNDED" }),
    button("simulate-webhook", "Simulate Velo webhook", { enabled: st !== "DRAFT" && !S.payment }),
    button("guardrail", "Trigger guardrail (1,000 XLM)", { enabled: chainReady() && !!S.invoice.hash }),
    button("default", "Simulate default + recover", { cls: "danger", enabled: chainReady() && ["FUNDED", "ADVANCED", "IN_TRANSIT", "BERTHED", "HOLD"].includes(st) }),
    button("reset", "Reset demo", { enabled: true }),
    isSim() ? button("mode/testnet", "Use Stellar Testnet", { enabled: S.config.canGoLive }) : button("mode/simulation", "Use simulation", {}),
  ];
  setHtml($("#ops-actions"), actions.join("") + `<div class="small muted" style="width:100%;margin-top:4px">${isSim() ? "Simulation mode: contract calls run in memory." : "Every button makes real Testnet calls"} The simulated webhook delivery is HMAC-signed and verified by the same code path as a real Velo webhook.</div>`);
  setHtml($("#ops-busy"), S.busy ? `<span class="busy-pill"><span class="spin" aria-hidden="true"></span>${esc(S.busy)}…</span>` : S.voyage.running ? `<span class="busy-pill">voyage streaming…</span>` : "");
  const box = $("#ops-log");
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
  setHtml(box, (S.log || []).map((l) => `<div class="l-${esc(l.level)}"><span class="t">${esc(time(l.at))}</span> ${esc(l.text)}</div>`).join(""));
  if (atBottom) box.scrollTop = box.scrollHeight;
}

// Re-rendering keeps keyboard focus and scroll positions across live updates.
function focusKey(el) {
  if (!(el instanceof Element)) return null;
  const a = el.closest("[data-act]");
  if (a) return `[data-act="${CSS.escape(a.dataset.act)}"]`;
  const d = el.closest("[data-dec]");
  if (d) return `[data-dec="${CSS.escape(d.dataset.dec)}"]`;
  return null;
}
function render() {
  if (!S) return;
  const key = focusKey(document.activeElement);
  const scrollers = ["#decisions", "#ops-log", "#ops-actions", "#ledger"].map((q) => [q, $(q)?.scrollTop || 0]);
  renderAll();
  for (const [q, top] of scrollers) { const el = $(q); if (el) el.scrollTop = top; }
  if (key) {
    const el = document.querySelector(key);
    if (el && el !== document.activeElement) el.focus({ preventScroll: true });
  }
}
function renderAll() {
  noteBaseline();
  renderTop();
  renderBanner();
  renderHero();
  renderVoyageViews();
  renderGauge();
  renderChecks();
  renderInvoice();
  renderTests();
  renderRolePanel();
  renderVoyageCard();
  renderKpis();
  renderDecisions();
  renderLedger();
  renderOps();
  if (!booted && !renderAll.armed) {
    renderAll.armed = true;
    requestAnimationFrame(() => requestAnimationFrame(() => { booted = true; document.body.classList.remove("boot"); }));
  }
}
buildMap();
new ResizeObserver(() => { if (S) { placeRoute(true); placeMapLabel(); } }).observe($("#rt"));
new ResizeObserver(() => { if (S) { placeRoute(true); placeMapLabel(); } }).observe($("#map"));
new ResizeObserver(() => { if (S) placeRoute(true); }).observe($("#rt-pill"));

// ---------------- modal ----------------
// ---------------- modal ----------------
const pretty = (o) => esc(JSON.stringify(o, null, 2));
function openModal(title, html) {
  $("#modal-title").textContent = title;
  $("#modal-body").innerHTML = html;
  const m = $("#modal");
  if (!m.open) m.showModal();
}
function attestationHtml(a) {
  return `<div class="kv"><div class="k">Scheme</div><div class="v">${esc(a.scheme)}</div><div class="k">Signer (agent)</div><div class="v mono">${esc(a.signer)}</div><div class="k">sha256</div><div class="v mono">${esc(a.sha256)}</div><div class="k">Signature</div><div class="v mono">${esc(a.signature)}</div></div>
  <h3>Record</h3><pre class="json">${pretty(a.record)}</pre><h3>Canonical JSON (hashed)</h3><pre class="json">${esc(a.canonical)}</pre>`;
}
function openDecision(id) {
  const d = (S.decisions || []).find((x) => x.id === id);
  if (!d) return;
  let html = `<div class="kv"><div class="k">Decision</div><div class="v"><span class="badge b-${esc(d.decision)}">${esc(d.decision)}</span> ${d.requested !== d.decision ? `(requested ${esc(d.requested)})` : ""}</div><div class="k">Engine</div><div class="v">${esc(engineLabel(d.engine))}</div><div class="k">Time</div><div class="v">${esc(d.at)}</div><div class="k">Executor result</div><div class="v">${d.ok ? "executed" : "refused / held"}${d.refusal ? ` · ${esc(d.refusal)}` : ""}${d.detail ? ` · ${esc(d.detail)}` : ""}</div></div>`;
  if (d.txs.length) html += `<h3>Transactions</h3><div class="kv">${d.txs.map((t) => `<div class="k">${esc(t.step)} ${esc(t.role)} ${esc(t.xlm)} XLM</div><div class="v">${txLink(t)}</div>`).join("")}</div>`;
  if (d.proposal) html += `<h3>AgentDecision JSON (PRD §8.3, roles only, never addresses)</h3><pre class="json">${pretty(d.proposal)}</pre>`;
  if (d.attestation) html += `<h3>Berthing attestation</h3>${attestationHtml(d.attestation)}`;
  if (d.extra) html += `<h3>Guardrail proof (checkPayment + SDK refusal)</h3><pre class="json">${pretty(d.extra)}</pre>`;
  openModal(`${d.decision} · ${S.invoice.id}`, html);
}

// ---------------- events ----------------
document.addEventListener("click", (e) => {
  const el = e.target instanceof Element ? e.target : null;
  if (!el) return;
  const cp = el.closest("[data-copy]");
  if (cp) {
    navigator.clipboard?.writeText(cp.dataset.copy).then(() => toast("Copied to clipboard"), () => toast("Copy failed", true));
    return;
  }
  const a = el.closest("[data-act]");
  if (a && !a.disabled) { if (a.closest("#net")) $("#net").open = false; return void act(a.dataset.act, a.dataset.label); }
  const r = el.closest("#roles button");
  if (r) {
    role = r.dataset.role;
    try { localStorage.setItem("role", role); } catch { /* private mode */ }
    render();
    if (role === "ops") window.scrollTo({ top: 0, behavior: "smooth" });
    else $("#role-panel").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (el.closest("a")) return;
  const d = el.closest("[data-dec]");
  if (d) return openDecision(d.dataset.dec);
  if (el.closest("#ck-ev") && ckDec) return openDecision(ckDec);
  if (el.closest("#ledger-open")) { const lc = $("#ledger-card"); lc.open = true; lc.scrollIntoView({ behavior: reduce.matches ? "auto" : "smooth", block: "start" }); lc.querySelector("summary").focus({ preventScroll: true }); return; }
  if (el.closest('[data-open="attestation"]') && S?.attestation) return openModal("Proof of delivery", attestationHtml(S.attestation));
});
document.addEventListener("keydown", (e) => {
  const tab = e.target instanceof Element ? e.target.closest("#roles button") : null;
  if (tab && ["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) {
    const tabs = [...document.querySelectorAll("#roles button")];
    const i = tabs.indexOf(tab);
    const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    e.preventDefault();
    tabs[next].focus();
    tabs[next].click();
    return;
  }
  const d = e.target instanceof Element ? e.target.closest("[data-dec]") : null;
  if (d && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    openDecision(d.dataset.dec);
  }
});
// The debug panel (raw log and every action) stays out of the way until someone asks for it.
function showOps(on) {
  $("#ops").hidden = !on;
  document.body.style.paddingBottom = on ? "280px" : "";
  (on ? $("#ops-toggle") : $("#ops-open")).focus({ preventScroll: true });
}
$("#ops-open").addEventListener("click", () => showOps(true));
$("#ops-toggle").addEventListener("click", () => showOps(false));

connect();