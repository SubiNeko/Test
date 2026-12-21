// Room Scanner SPA: routing, auth, and all pages. Detection runs in the browser; records are saved through /api.
const $ = (s, r = document) => r.querySelector(s), view = $("#view");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const state = { user: null, models: [], colors: {}, stop: null };
const TYPES = { false_positive: "False positive (object is not there)", missed_object: "Missed object", wrong_box: "Box in the wrong place", other: "Other" };

function toast(msg, kind = "") { const t = document.createElement("div"); t.className = "toast " + kind; t.textContent = msg; $("#toasts").append(t); setTimeout(() => t.remove(), 4500); }
async function api(path, opts = {}) {
  const token = localStorage.getItem("token");
  let r;
  try { r = await fetch("/api" + path, { method: opts.method || "GET", headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined }); }
  catch { throw new Error("Cannot reach the server. Check your connection."); }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && token) { localStorage.removeItem("token"); state.user = null; location.hash = "#/login"; }
  if (!r.ok) throw new Error(data.error || "Request failed.");
  return data;
}
const fmtDate = (s) => new Date(s).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const countsHtml = (c) => Object.entries(c || {}).map(([k, v]) => `<span class="chip">${esc(k)} ×${v}</span>`).join("") || '<span class="chip warn">none</span>';
const download = (name, text, type) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
const isAdmin = () => state.user?.role === "admin";
const loading = () => (view.innerHTML = '<p class="muted">Loading…</p>');
function barChart(items, { unit = "", max } = {}) {
  const m = max || Math.max(1, ...items.map((i) => i.value));
  return `<div class="bars">${items.map((i) => `<div class="bar"><span>${esc(i.label)}</span><span><i style="width:${(i.value / m) * 100}%;${i.color ? "background:" + i.color : ""}"></i></span><b>${i.value}${unit}</b></div>`).join("")}</div>`;
}
function columnChart(items) { // simple SVG column chart
  const w = 560, h = 170, m = Math.max(1, ...items.map((i) => i.value)), bw = w / items.length;
  return `<svg class="chart" viewBox="0 0 ${w} ${h + 22}" width="100%" role="img" aria-label="Detections per day">${items.map((it, i) => {
    const bh = (it.value / m) * (h - 16);
    return `<rect x="${i * bw + 4}" y="${h - bh}" width="${bw - 8}" height="${bh}" rx="4" fill="#3D6BFF"/><text x="${i * bw + bw / 2}" y="${h - bh - 4}" text-anchor="middle">${it.value || ""}</text><text x="${i * bw + bw / 2}" y="${h + 14}" text-anchor="middle">${esc(it.label)}</text>`;
  }).join("")}</svg>`;
}

// ---------- routing ----------
const pages = {
  login: { public: true, render: renderAuth }, dashboard: { render: renderDashboard }, detect: { render: renderDetect }, history: { render: renderHistory },
  analytics: { render: renderAnalytics }, performance: { render: renderPerformance }, reports: { render: renderReports }, models: { render: renderModels },
  feedback: { render: renderFeedback }, users: { render: renderUsers, admin: true }
};
const navItems = [["dashboard", "Dashboard"], ["detect", "Detect"], ["history", "History"], ["analytics", "Analytics"], ["performance", "Performance"], ["reports", "Reports"], ["models", "Models"], ["feedback", "Feedback"], ["users", "Users", true]];

async function route() {
  if (state.stop) { state.stop(); state.stop = null; }
  const name = (location.hash.replace(/^#\//, "") || "dashboard").split("?")[0], page = pages[name] || pages.dashboard;
  if (!state.user && localStorage.getItem("token")) { try { state.user = (await api("/auth/me")).user; } catch {} }
  if (!state.models.length) { try { state.models = await api("/models"); state.colors = Object.fromEntries(state.models.map((m) => [m.id, m.color])); } catch {} }
  if (!state.user && !page.public) { location.hash = "#/login"; return; }
  if (state.user && page.public) { location.hash = "#/dashboard"; return; }
  if (page.admin && !isAdmin()) { toast("Administrators only.", "bad"); location.hash = "#/dashboard"; return; }
  $("#topbar").hidden = !state.user;
  if (state.user) {
    $("#nav").innerHTML = navItems.filter((n) => !n[2] || isAdmin()).map(([id, l]) => `<a href="#/${id}" class="${id === name ? "on" : ""}">${l}</a>`).join("");
    $("#whoami").textContent = `${state.user.name} (${state.user.role})`;
  }
  view.onclick = null; view.onchange = null; window.scrollTo(0, 0); loading();
  try { await page.render(); } catch (e) { view.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; }
}
window.addEventListener("hashchange", route);
$("#logout").onclick = () => { localStorage.removeItem("token"); state.user = null; location.hash = "#/login"; };

// ---------- authentication ----------
function renderAuth() {
  let mode = "login";
  const draw = () => {
    view.innerHTML = `<div class="card auth"><h1>${mode === "login" ? "Sign in" : "Create account"}</h1>
      <p class="muted">Room Scanner finds smart TVs, refrigerators and routers in your photos.</p>
      <form id="f" novalidate>${mode === "register" ? '<label>Name</label><input name="name" autocomplete="name" required style="width:100%">' : ""}
      <label>Email</label><input name="email" type="email" autocomplete="email" required style="width:100%">
      <label>Password ${mode === "register" ? "(8+ characters)" : ""}</label><input name="password" type="password" autocomplete="${mode === "login" ? "current-password" : "new-password"}" required style="width:100%">
      <p class="err" id="e"></p><button style="width:100%">${mode === "login" ? "Sign in" : "Register"}</button></form>
      <p class="muted" style="text-align:center">${mode === "login" ? 'No account? <a href="#" id="sw">Register</a>' : 'Have an account? <a href="#" id="sw">Sign in</a>'}</p>
      ${mode === "register" ? '<p class="muted">The first account registered becomes the administrator.</p>' : ""}</div>`;
    $("#sw").onclick = (e) => { e.preventDefault(); mode = mode === "login" ? "register" : "login"; draw(); };
    $("#f").onsubmit = async (e) => {
      e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)), btn = e.target.querySelector("button"); $("#e").textContent = ""; btn.disabled = true;
      try { const r = await api(mode === "login" ? "/auth/login" : "/auth/register", { method: "POST", body: b }); localStorage.setItem("token", r.token); state.user = r.user; location.hash = "#/dashboard"; }
      catch (err) { $("#e").textContent = err.message; btn.disabled = false; }
    };
  };
  draw();
}

// ---------- dashboard ----------
async function renderDashboard() {
  const [a, recent, health] = await Promise.all([api("/analytics"), api("/detections?limit=6"), api("/health")]);
  view.innerHTML = `<h1>Welcome, ${esc(state.user.name.split(" ")[0])}</h1>
    ${health.persistent ? "" : '<div class="banner">Database is in local-file mode (not persistent). Set the Supabase environment variables for permanent storage.</div>'}
    <div class="grid g4"><div class="stat"><b>${a.totals.detections}</b><span>Detections run</span></div><div class="stat"><b>${a.totals.objects}</b><span>Objects found</span></div>
    <div class="stat"><b>${a.totals.noObject}</b><span>Runs with no object</span></div><div class="stat"><b>${a.totals.avgInferenceMs} ms</b><span>Avg inference time</span></div></div>
    <div class="row" style="margin:1rem 0"><a class="btn" href="#/detect">Start detecting</a><a class="btn ghost" style="background:#fff;color:var(--ink);border-color:var(--line)" href="#/history">View history</a></div>
    <div class="grid g2"><div class="card"><h2>Detections, last 14 days</h2>${columnChart(a.byDay.map((d) => ({ label: d.day.slice(8), value: d.runs })))}</div>
    <div class="card"><h2>Objects found per model</h2>${barChart(a.byModel.map((m) => ({ label: m.model, value: m.objects, color: state.colors[m.id] })))}</div></div>
    <div class="card"><h2>Recent detections</h2>${recent.length ? `<div class="scroll"><table><tr><th></th><th>When</th><th>Model</th><th>Found</th></tr>${recent.map((r) => `<tr><td>${r.thumb ? `<img class="thumb" src="${r.thumb}" alt="">` : ""}</td><td>${fmtDate(r.created_at)}</td><td>${esc(r.model_id)}</td><td>${countsHtml(r.counts)}</td></tr>`).join("")}</table></div>` : '<p class="muted">Nothing yet. Run your first detection.</p>'}</div>`;
}

// ---------- detection (upload, batch, camera) ----------
function renderDetect() {
  const opts = state.models.map((m) => `<option value="${m.id}">${esc(m.label)}</option>`).join("");
  view.innerHTML = `<h1>Detect objects</h1>
    <div class="card"><div class="row"><div class="grow"><label>Model</label><select id="model" style="width:100%"><option value="all">All 3 models</option>${opts}</select></div>
    <div class="grow"><label>Confidence threshold: <span id="tv">50</span>%</label><input id="thr" type="range" min="5" max="95" value="50"></div>
    <div><label><input type="checkbox" id="save" checked style="vertical-align:-2px"> Save to history</label></div></div></div>
    <div class="tabs"><button id="t1" class="on">Upload images</button><button id="t2">Live camera</button></div>
    <div id="pane"></div><div id="results"></div>`;
  const thr = $("#thr"); thr.oninput = () => ($("#tv").textContent = thr.value);
  const conf = () => Number(thr.value) / 100, chosen = () => { const v = $("#model").value; return v === "all" ? state.models : state.models.filter((m) => m.id === v); };
  const setTab = (n) => { $("#t1").className = n === 1 ? "on" : ""; $("#t2").className = n === 2 ? "on" : ""; if (state.stop) { state.stop(); state.stop = null; } n === 1 ? uploadPane() : cameraPane(); };
  $("#t1").onclick = () => setTab(1); $("#t2").onclick = () => setTab(2);

  function uploadPane() {
    $("#pane").innerHTML = `<div class="card"><label>Choose one or more images (JPG, PNG or WebP, up to 10 MB each, max 12)</label>
      <div class="row"><input type="file" id="files" accept="image/jpeg,image/png,image/webp" multiple class="grow"><button id="run">Detect</button></div><p class="err" id="uerr"></p><p class="muted" id="ustat"></p></div>`;
    $("#run").onclick = async () => {
      const files = [...$("#files").files], err = $("#uerr"); err.textContent = "";
      if (!files.length) return (err.textContent = "Select at least one image first.");
      if (files.length > 12) return (err.textContent = "Please select 12 images or fewer.");
      const badFile = files.find((f) => !/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 10 * 1024 * 1024);
      if (badFile) return (err.textContent = `"${badFile.name}" is not a JPG/PNG/WebP image under 10 MB.`);
      $("#run").disabled = true; $("#results").innerHTML = "";
      for (let i = 0; i < files.length; i++) {
        $("#ustat").innerHTML = `<span class="spin" style="border-color:#3D6BFF44;border-top-color:#3D6BFF"></span> Processing ${i + 1} of ${files.length}: ${esc(files[i].name)}`;
        try { await processImage(files[i], files.length > 1 ? "batch" : "upload"); } catch (e) { toast(`${files[i].name}: ${e.message}`, "bad"); }
      }
      $("#ustat").textContent = "Done."; $("#run").disabled = false;
    };
  }
  async function loadImage(file) {
    const url = URL.createObjectURL(file), img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("This file could not be read as an image.")); img.src = url; });
    URL.revokeObjectURL(url); return img;
  }
  // Runs the selected model(s) on one source and draws a result card.
  async function runOn(source, sw, sh, name, srcType) {
    const runs = [];
    for (const m of chosen()) { const r = await Detector.detect(m, source, sw, sh, conf()); runs.push({ model: m, boxes: r.boxes, ms: r.ms, id: null }); }
    const cv = document.createElement("canvas"); cv.width = sw; cv.height = sh; const ctx = cv.getContext("2d"); ctx.drawImage(source, 0, 0, sw, sh);
    Detector.draw(ctx, runs.flatMap((r) => r.boxes), state.colors, Math.max(2, Math.round(Math.max(sw, sh) / 300)));
    const tc = document.createElement("canvas"), k = 160 / Math.max(sw, sh); tc.width = Math.round(sw * k); tc.height = Math.round(sh * k);
    tc.getContext("2d").drawImage(cv, 0, 0, tc.width, tc.height);
    const res = { name, runs, canvas: cv, thumb: tc.toDataURL("image/jpeg", 0.6), source: srcType, threshold: conf() };
    const total = runs.reduce((s, r) => s + r.boxes.length, 0);
    if (!total) toast(`No object detected in ${name}. Try lowering the threshold or another photo.`, "warn");
    if ($("#save").checked) await saveResult(res).catch((e) => toast("Could not save to history: " + e.message, "bad"));
    showResult(res); return res;
  }
  async function saveResult(res) {
    for (const r of res.runs) if (!r.id) {
      const rec = await api("/detections", { method: "POST", body: { model_id: r.model.id, source: res.source, filename: res.name, threshold: res.threshold, inference_ms: r.ms, thumb: res.thumb,
        boxes: r.boxes.map((b) => ({ model: b.model, label: b.label, score: b.score, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) })) } });
      r.id = rec.id;
    }
  }
  async function processImage(file, srcType) { const img = await loadImage(file); return runOn(img, img.naturalWidth, img.naturalHeight, file.name, srcType); }

  function showResult(res) {
    const el = document.createElement("div"); el.className = "card result"; const total = res.runs.reduce((s, r) => s + r.boxes.length, 0);
    const counts = {}; res.runs.forEach((r) => r.boxes.forEach((b) => (counts[b.label] = (counts[b.label] || 0) + 1)));
    el.innerHTML = `<h2>${esc(res.name)}</h2><div class="grid g2"><div class="cv"></div><div>
      ${total ? `<h3>${total} object${total > 1 ? "s" : ""} counted</h3><div>${countsHtml(counts)}</div>` : '<div class="banner">No object detected.</div>'}
      <table style="margin-top:.5rem"><tr><th>Model</th><th>Found</th><th>Time</th></tr>${res.runs.map((r) => `<tr><td>${esc(r.model.label)}</td><td>${r.boxes.length}</td><td>${r.ms} ms</td></tr>`).join("")}</table>
      <p class="muted">Total inference time: ${res.runs.reduce((s, r) => s + r.ms, 0)} ms · threshold ${Math.round(res.threshold * 100)}%</p>
      <div class="row"><button class="sm ghost" data-a="png">Download image</button><button class="sm ghost" data-a="json">Download JSON</button><button class="sm danger" data-a="fb">Report incorrect result</button></div></div></div>`;
    $(".cv", el).append(res.canvas); $("#results").prepend(el);
    el.onclick = async (e) => {
      const a = e.target.dataset?.a; if (!a) return;
      if (a === "png") res.canvas.toBlob((b) => { const l = document.createElement("a"); l.href = URL.createObjectURL(b); l.download = res.name.replace(/\.\w+$/, "") + "-detected.png"; l.click(); });
      if (a === "json") download(res.name.replace(/\.\w+$/, "") + "-detections.json", JSON.stringify({ file: res.name, threshold: res.threshold, runs: res.runs.map((r) => ({ model: r.model.id, inference_ms: r.ms, detections: r.boxes })) }, null, 2), "application/json");
      if (a === "fb") { try { await saveResult(res); feedbackDialog(res.runs.map((r) => ({ id: r.id, label: r.model.label }))); } catch (err) { toast(err.message, "bad"); } }
    };
  }

  async function cameraPane() {
    $("#pane").innerHTML = `<div class="card"><div class="stage"><video id="vid" playsinline muted></video><canvas class="over" id="ov"></canvas></div>
      <div class="row" style="margin-top:.7rem"><button id="cstart">Start camera</button><button id="ccap" class="ghost" disabled>Capture &amp; save frame</button><span class="muted" id="cstat"></span></div><p class="err" id="cerr"></p></div>`;
    const vid = $("#vid"), ov = $("#ov"), ctx = ov.getContext("2d"); let stream = null, live = false;
    const stop = () => { live = false; stream?.getTracks().forEach((t) => t.stop()); stream = null; };
    state.stop = stop;
    $("#cstart").onclick = async () => {
      if (stream) { stop(); $("#cstart").textContent = "Start camera"; $("#ccap").disabled = true; return; }
      if (!navigator.mediaDevices?.getUserMedia) return ($("#cerr").textContent = "This browser does not support camera access (HTTPS is required).");
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false }); }
      catch (e) { return ($("#cerr").textContent = e.name === "NotAllowedError" ? "Camera permission was denied. Allow it in your browser settings." : "No usable camera was found."); }
      $("#cerr").textContent = ""; vid.srcObject = stream; await vid.play(); $("#cstart").textContent = "Stop camera"; $("#ccap").disabled = false; live = true;
      ov.width = vid.videoWidth; ov.height = vid.videoHeight; $("#cstat").textContent = "Loading models…";
      let last = 0;
      while (live) {
        try {
          let all = [], ms = 0;
          for (const m of chosen()) { const r = await Detector.detect(m, vid, vid.videoWidth, vid.videoHeight, conf()); all = all.concat(r.boxes); ms += r.ms; }
          if (!live) break; ctx.clearRect(0, 0, ov.width, ov.height); Detector.draw(ctx, all, state.colors, Math.max(2, Math.round(ov.width / 320)));
          const now = performance.now(); $("#cstat").textContent = `${all.length} object${all.length === 1 ? "" : "s"} · ${ms} ms · ${(1000 / (now - last || 1)).toFixed(1)} fps`; last = now;
        } catch (e) { $("#cerr").textContent = "Detection failed: " + e.message; break; }
        await new Promise((r) => setTimeout(r, 30));
      }
    };
    $("#ccap").onclick = async () => {
      if (!stream) return; const c = document.createElement("canvas"); c.width = vid.videoWidth; c.height = vid.videoHeight; c.getContext("2d").drawImage(vid, 0, 0);
      $("#ccap").disabled = true; try { await runOn(c, c.width, c.height, "camera frame " + new Date().toLocaleTimeString(), "camera"); } catch (e) { toast(e.message, "bad"); } $("#ccap").disabled = false;
    };
  }
  uploadPane();
}

function feedbackDialog(runs) {
  const d = $("#dlg");
  d.innerHTML = `<h2>Report an incorrect detection</h2><form id="ff"><label>Which model's result?</label><select name="detection_id" style="width:100%">${runs.map((r) => `<option value="${r.id}">${esc(r.label)}</option>`).join("")}</select>
    <label>What was wrong?</label><select name="type" style="width:100%">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
    <label>Comment (optional)</label><textarea name="comment" rows="3" maxlength="500" style="width:100%"></textarea><p class="err" id="ferr"></p>
    <div class="row"><button>Send feedback</button><button type="button" class="ghost" id="fc">Cancel</button></div></form>`;
  d.showModal(); $("#fc").onclick = () => d.close();
  $("#ff").onsubmit = async (e) => { e.preventDefault(); try { await api("/feedback", { method: "POST", body: Object.fromEntries(new FormData(e.target)) }); d.close(); toast("Thanks, your feedback was recorded.", "ok"); } catch (err) { $("#ferr").textContent = err.message; } };
}

// ---------- history (search + filtering) ----------
async function renderHistory() {
  const f = { q: "", model: "", source: "", from: "", to: "", empty: "", scope: "" };
  view.innerHTML = `<h1>Detection history</h1><div class="card"><div class="row">
    <div class="grow"><label>Search</label><input id="q" placeholder="File name, model, object…" style="width:100%"></div>
    <div><label>Model</label><select id="fm"><option value="">All</option>${state.models.map((m) => `<option value="${m.id}">${esc(m.label)}</option>`).join("")}</select></div>
    <div><label>Source</label><select id="fs"><option value="">All</option><option value="upload">Upload</option><option value="batch">Batch</option><option value="camera">Camera</option></select></div>
    <div><label>From</label><input type="date" id="ff1"></div><div><label>To</label><input type="date" id="ff2"></div>
    <div><label><input type="checkbox" id="fe" style="vertical-align:-2px"> No object only</label>${isAdmin() ? '<label><input type="checkbox" id="fa" style="vertical-align:-2px"> All users</label>' : ""}</div>
    <button id="csv" class="ghost">Export CSV</button></div></div><div class="card"><div id="tbl"></div></div>`;
  let rows = [], timer;
  const load = async () => {
    const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v)); p.set("limit", 300);
    try { rows = await api("/detections?" + p); draw(); } catch (e) { $("#tbl").innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
  const draw = () => {
    $("#tbl").innerHTML = rows.length ? `<p class="muted">${rows.length} record${rows.length > 1 ? "s" : ""}</p><div class="scroll"><table><tr><th></th><th>When</th>${f.scope ? "<th>User</th>" : ""}<th>File</th><th>Model</th><th>Found</th><th>Time</th><th></th></tr>
      ${rows.map((r) => `<tr><td>${r.thumb ? `<img class="thumb" src="${r.thumb}" alt="">` : ""}</td><td>${fmtDate(r.created_at)}</td>${f.scope ? `<td>${esc(r.user_name)}</td>` : ""}<td>${esc(r.filename)}<br><span class="muted">${r.source}</span></td><td>${esc(r.model_id)}</td>
      <td>${r.no_object ? '<span class="chip warn">no object</span>' : countsHtml(r.counts)}</td><td>${r.inference_ms} ms</td>
      <td style="white-space:nowrap"><button class="sm ghost" data-v="${r.id}">View</button> <button class="sm ghost" data-f="${r.id}">Report</button> <button class="sm danger" data-d="${r.id}">Delete</button></td></tr>`).join("")}</table></div>` : '<p class="muted">No records match.</p>';
  };
  const upd = () => { f.q = $("#q").value; f.model = $("#fm").value; f.source = $("#fs").value; f.from = $("#ff1").value; f.to = $("#ff2").value; f.empty = $("#fe").checked ? "1" : ""; f.scope = $("#fa")?.checked ? "all" : ""; clearTimeout(timer); timer = setTimeout(load, 250); };
  ["q", "fm", "fs", "ff1", "ff2", "fe", "fa"].forEach((id) => $("#" + id) && ($("#" + id).oninput = upd));
  $("#csv").onclick = () => download("detection-history.csv", toCsv([["date", "user", "file", "model", "source", "objects", "classes", "avg_confidence", "threshold", "inference_ms"],
    ...rows.map((r) => [r.created_at, r.user_name, r.filename, r.model_id, r.source, r.object_count, JSON.stringify(r.counts), r.avg_confidence, r.threshold, r.inference_ms])]), "text/csv");
  $("#tbl").onclick = async (e) => {
    const t = e.target, id = t.dataset.v || t.dataset.f || t.dataset.d; if (!id) return; const r = rows.find((x) => x.id === id);
    if (t.dataset.d && confirm("Delete this record permanently?")) { try { await api("/detections/" + id, { method: "DELETE" }); toast("Record deleted.", "ok"); load(); } catch (err) { toast(err.message, "bad"); } }
    if (t.dataset.f) feedbackDialog([{ id: r.id, label: r.model_id }]);
    if (t.dataset.v) { const d = $("#dlg"); d.innerHTML = `<h2>${esc(r.filename)}</h2>${r.thumb ? `<img src="${r.thumb}" alt="" style="max-width:100%;border-radius:8px">` : ""}<p class="muted">${fmtDate(r.created_at)} · ${esc(r.model_id)} · threshold ${Math.round(r.threshold * 100)}% · ${r.inference_ms} ms</p>
      ${r.boxes.length ? `<table><tr><th>Object</th><th>Confidence</th><th>Box (x, y, w, h)</th></tr>${r.boxes.map((b) => `<tr><td>${esc(b.label)}</td><td>${Math.round(b.score * 100)}%</td><td>${b.x}, ${b.y}, ${b.w}, ${b.h}</td></tr>`).join("")}</table>` : '<div class="banner">No object detected.</div>'}
      <p><button class="ghost" onclick="this.closest('dialog').close()">Close</button></p>`; d.showModal(); }
  };
  load();
}

// ---------- analytics ----------
async function renderAnalytics() {
  const q = isAdmin() ? new URLSearchParams(location.hash.split("?")[1] || "") : new URLSearchParams(), all = q.get("scope") === "all";
  const a = await api("/analytics" + (all ? "?scope=all" : ""));
  view.innerHTML = `<h1>Detection analytics</h1>${isAdmin() ? `<p class="muted">Showing ${all ? "all users" : "your records"}. <a href="#/analytics${all ? "" : "?scope=all"}">${all ? "Show only mine" : "Show all users"}</a></p>` : ""}
    <div class="grid g4"><div class="stat"><b>${a.totals.detections}</b><span>Detections</span></div><div class="stat"><b>${a.totals.objects}</b><span>Objects counted</span></div>
    <div class="stat"><b>${a.totals.noObject}</b><span>No-object runs</span></div><div class="stat"><b>${a.totals.avgInferenceMs} ms</b><span>Avg inference</span></div></div>
    <div class="grid g2" style="margin-top:1rem"><div class="card"><h2>Detections per day (14 days)</h2>${columnChart(a.byDay.map((d) => ({ label: d.day.slice(8), value: d.runs })))}</div>
    <div class="card"><h2>Runs per model</h2>${barChart(a.byModel.map((m) => ({ label: m.model, value: m.runs, color: state.colors[m.id] })))}</div>
    <div class="card"><h2>Objects counted per model</h2>${barChart(a.byModel.map((m) => ({ label: m.model, value: m.objects, color: state.colors[m.id] })))}</div>
    <div class="card"><h2>Average confidence per model</h2>${barChart(a.byModel.map((m) => ({ label: m.model, value: m.avgConfidence, color: state.colors[m.id] })), { unit: "%", max: 100 })}</div>
    <div class="card"><h2>Source of detections</h2>${Object.keys(a.bySource).length ? barChart(Object.entries(a.bySource).map(([k, v]) => ({ label: k, value: v }))) : '<p class="muted">No data yet.</p>'}</div></div>`;
}

// ---------- model performance + inference time ----------
async function renderPerformance() {
  const [perf, metrics] = await Promise.all([api("/performance"), fetch("model-metrics.json").then((r) => r.json()).catch(() => ({}))]);
  const pct = (v) => (v == null ? '<span class="muted">not entered</span>' : (v * 100).toFixed(1) + "%");
  view.innerHTML = `<h1>Model performance</h1>
    <div class="card"><h2>Live inference time and usage (all users)</h2><div class="scroll"><table><tr><th>Model</th><th>Runs</th><th>Avg ms</th><th>Min</th><th>Max</th><th>p95</th><th>Avg confidence</th><th>No-object rate</th><th>Incorrect reports</th></tr>
    ${perf.map((p) => `<tr><td><b>${esc(p.label)}</b></td><td>${p.runs}</td><td>${p.avgMs}</td><td>${p.minMs}</td><td>${p.maxMs}</td><td>${p.p95Ms}</td><td>${p.avgConfidence}%</td><td>${p.noObjectRate}%</td><td>${p.incorrectReports} (${p.incorrectRate}%)</td></tr>`).join("")}</table></div>
    <h3 style="margin-top:1rem">Average inference time</h3>${barChart(perf.map((p) => ({ label: p.label, value: p.avgMs, color: state.colors[p.id] })), { unit: " ms" })}</div>
    <div class="card"><h2>Training evaluation results</h2><p class="muted">Values come from <code>public/model-metrics.json</code>. Enter the real numbers from your own validation/test runs; nothing is estimated here.</p>
    <div class="scroll"><table><tr><th>Model</th><th>Precision</th><th>Recall</th><th>F1</th><th>mAP@50</th><th>mAP@50-95</th><th>Epochs</th><th>Train / Val / Test images</th></tr>
    ${state.models.map((m) => { const x = metrics[m.id] || {}; return `<tr><td><b>${esc(m.label)}</b></td><td>${pct(x.precision)}</td><td>${pct(x.recall)}</td><td>${pct(x.f1)}</td><td>${pct(x.map50)}</td><td>${pct(x.map50_95)}</td><td>${x.epochs ?? "—"}</td><td>${[x.train_images, x.val_images, x.test_images].map((v) => v ?? "—").join(" / ")}</td></tr>`; }).join("")}</table></div></div>`;
}

// ---------- reports ----------
async function renderReports() {
  const today = new Date().toISOString().slice(0, 10), monthAgo = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  view.innerHTML = `<h1>Report generation</h1><div class="card noprint"><div class="row"><div><label>From</label><input type="date" id="rf" value="${monthAgo}"></div><div><label>To</label><input type="date" id="rt" value="${today}"></div>
    ${isAdmin() ? '<div><label><input type="checkbox" id="ra" style="vertical-align:-2px"> All users</label></div>' : ""}<button id="gen">Generate report</button></div><p class="err" id="re"></p></div><div id="rep"></div>`;
  $("#gen").onclick = async () => {
    $("#re").textContent = ""; const from = $("#rf").value, to = $("#rt").value; if (from && to && from > to) return ($("#re").textContent = "The start date must be before the end date.");
    const p = new URLSearchParams({ from, to }); if ($("#ra")?.checked) p.set("scope", "all");
    try {
      const r = await api("/report?" + p), s = r.summary;
      $("#rep").innerHTML = `<div class="card report"><h2 style="margin-top:0">Object Detection Report</h2><p class="muted">${esc(r.scope)} · ${esc(r.from || "start")} to ${esc(r.to || "today")} · generated ${fmtDate(r.generatedAt)} by ${esc(r.generatedBy)}</p>
        <div class="grid g4"><div class="stat"><b>${s.totals.detections}</b><span>Detections</span></div><div class="stat"><b>${s.totals.objects}</b><span>Objects</span></div><div class="stat"><b>${s.totals.noObject}</b><span>No object</span></div><div class="stat"><b>${s.totals.avgInferenceMs} ms</b><span>Avg inference</span></div></div>
        <h2>By model</h2><div class="scroll"><table><tr><th>Model</th><th>Runs</th><th>Objects</th><th>Avg confidence</th><th>Avg ms</th></tr>${s.byModel.map((m) => `<tr><td>${esc(m.model)}</td><td>${m.runs}</td><td>${m.objects}</td><td>${m.avgConfidence}%</td><td>${m.avgInferenceMs}</td></tr>`).join("")}</table></div>
        <h2>Records (${r.records.length})</h2><div class="scroll"><table><tr><th>Date</th><th>User</th><th>File</th><th>Model</th><th>Objects</th><th>Conf.</th><th>ms</th></tr>${r.records.slice(0, 200).map((x) => `<tr><td>${fmtDate(x.created_at)}</td><td>${esc(x.user_name)}</td><td>${esc(x.filename)}</td><td>${esc(x.model_id)}</td><td>${x.object_count}</td><td>${Math.round(x.avg_confidence * 100)}%</td><td>${x.inference_ms}</td></tr>`).join("")}</table></div>
        <div class="row noprint" style="margin-top:1rem"><button id="pr">Print / Save as PDF</button><button class="ghost" id="rc">Download CSV</button><button class="ghost" id="rj">Download JSON</button></div></div>`;
      $("#pr").onclick = () => window.print();
      $("#rc").onclick = () => download("detection-report.csv", toCsv([["date", "user", "file", "model", "source", "objects", "classes", "avg_confidence", "inference_ms"], ...r.records.map((x) => [x.created_at, x.user_name, x.filename, x.model_id, x.source, x.object_count, JSON.stringify(x.counts), x.avg_confidence, x.inference_ms])]), "text/csv");
      $("#rj").onclick = () => download("detection-report.json", JSON.stringify(r, null, 2), "application/json");
    } catch (e) { $("#re").textContent = e.message; }
  };
}

// ---------- model information ----------
function renderModels() {
  view.innerHTML = `<h1>Model information</h1><div class="grid g3">${state.models.map((m) => `<div class="card" style="border-top:4px solid ${m.color}"><h2>${esc(m.label)}</h2><p>${esc(m.description)}</p>
    <table><tr><td class="muted">Class name</td><td><code>${esc(m.className)}</code></td></tr><tr><td class="muted">Class ID</td><td>0</td></tr><tr><td class="muted">Input size</td><td>${m.size}×${m.size}</td></tr><tr><td class="muted">Format</td><td>ONNX (<code>${esc(m.file)}</code>)</td></tr><tr><td class="muted">Dataset</td><td>${esc(m.dataset || "")}</td></tr><tr><td class="muted">Limitations</td><td>${esc(m.limitations || "")}</td></tr></table></div>`).join("")}</div>
    <div class="card"><h2>How detection works</h2><p>Each model is a single-class YOLO object detector exported to ONNX. Your image is letterboxed to 640×640, normalised and run through the model by ONNX Runtime Web (WebAssembly) in your browser. Candidate boxes below the confidence threshold are dropped and overlapping boxes are merged with non-maximum suppression (IoU 0.45). Only the results (boxes, counts, timings and a small thumbnail) are sent to the server and stored in the database; full images never leave your device.</p></div>`;
}

// ---------- feedback list ----------
async function renderFeedback() {
  const rows = await api("/feedback");
  view.innerHTML = `<h1>Incorrect detection feedback</h1><div class="card">${rows.length ? `<div class="scroll"><table><tr><th>When</th>${isAdmin() ? "<th>User</th>" : ""}<th>Model</th><th>Issue</th><th>Comment</th></tr>${rows.map((r) => `<tr><td>${fmtDate(r.created_at)}</td>${isAdmin() ? `<td>${esc(r.user_name)}</td>` : ""}<td>${esc(r.model_id)}</td><td>${esc(TYPES[r.type] || r.type)}</td><td>${esc(r.comment)}</td></tr>`).join("")}</table></div>` : '<p class="muted">No feedback yet. Use "Report incorrect result" after a detection.</p>'}</div>`;
}

// ---------- user management (admin) ----------
async function renderUsers() {
  const draw = async () => {
    const users = await api("/users");
    view.innerHTML = `<h1>User management</h1><div class="card scroll"><table><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th><th></th></tr>${users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td>
      <td><select data-r="${u.id}" ${u.id === state.user.id ? "disabled" : ""}><option ${u.role === "user" ? "selected" : ""}>user</option><option ${u.role === "admin" ? "selected" : ""}>admin</option></select></td>
      <td>${u.active ? '<span class="chip ok">active</span>' : '<span class="chip bad">disabled</span>'}</td><td>${fmtDate(u.created_at)}</td>
      <td style="white-space:nowrap">${u.id === state.user.id ? '<span class="muted">you</span>' : `<button class="sm ghost" data-t="${u.id}" data-on="${u.active}">${u.active ? "Disable" : "Enable"}</button> <button class="sm danger" data-x="${u.id}">Delete</button>`}</td></tr>`).join("")}</table></div>`;
    view.onchange = async (e) => { if (e.target.dataset.r) { try { await api("/users/" + e.target.dataset.r, { method: "PATCH", body: { role: e.target.value } }); toast("Role updated.", "ok"); } catch (err) { toast(err.message, "bad"); draw(); } } };
    view.onclick = async (e) => {
      const t = e.target;
      try {
        if (t.dataset.t) { await api("/users/" + t.dataset.t, { method: "PATCH", body: { active: t.dataset.on !== "true" } }); draw(); }
        if (t.dataset.x && confirm("Delete this user and all of their records?")) { await api("/users/" + t.dataset.x, { method: "DELETE" }); toast("User deleted.", "ok"); draw(); }
      } catch (err) { toast(err.message, "bad"); }
    };
  };
  await draw();
}

route();
