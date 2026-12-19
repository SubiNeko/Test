// Single serverless function that handles every /api/* route (keeps within Vercel's function limits).
const db = require("../lib/db"), auth = require("../lib/auth"), MODELS = require("../lib/models");

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m) => new HttpError(400, m);

async function readBody(req) {
  if (req.body !== undefined && req.body !== null && req.body !== "") return typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 1.5e6) throw bad("Request too large."); chunks.push(c); }
  const t = Buffer.concat(chunks).toString();
  try { return t ? JSON.parse(t) : {}; } catch { throw bad("Request body must be valid JSON."); }
}
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active, created_at: u.created_at });
const str = (v, max) => String(v ?? "").trim().slice(0, max);
const num = (v, lo, hi, name) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw bad(`${name} must be a number between ${lo} and ${hi}.`); return n; };

async function currentUser(req) {
  const t = (req.headers.authorization || "").replace(/^Bearer /, "");
  const p = auth.verify(t);
  if (!p) throw new HttpError(401, "Please sign in.");
  const u = (await db.list("users", { eq: { id: p.sub }, limit: 1 }))[0];
  if (!u || !u.active) throw new HttpError(401, "Account not found or disabled.");
  return u;
}
const needAdmin = (u) => { if (u.role !== "admin") throw new HttpError(403, "Administrator access required."); };

function filterDetections(rows, q) {
  const text = str(q.q, 80).toLowerCase(), from = q.from ? new Date(q.from) : null, to = q.to ? new Date(q.to + "T23:59:59.999Z") : null;
  return rows.filter((r) =>
    (!q.model || r.model_id === q.model) && (!q.source || r.source === q.source) &&
    (q.empty !== "1" || r.no_object) && (!from || new Date(r.created_at) >= from) && (!to || new Date(r.created_at) <= to) &&
    (!text || [r.filename, r.model_id, r.source, ...Object.keys(r.counts || {})].join(" ").toLowerCase().includes(text)));
}
async function scopedDetections(user, q) {
  const eq = user.role === "admin" && q.scope === "all" ? {} : { user_id: user.id };
  return filterDetections(await db.list("detections", { eq, limit: 2000 }), q);
}
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function analytics(rows) {
  const byModel = {}, byDay = {}, bySource = {};
  for (const m of MODELS) byModel[m.id] = { model: m.label, runs: 0, objects: 0, confs: [], ms: [] };
  for (const r of rows) {
    const m = byModel[r.model_id] || (byModel[r.model_id] = { model: r.model_id, runs: 0, objects: 0, confs: [], ms: [] });
    m.runs++; m.objects += r.object_count; if (r.object_count) m.confs.push(r.avg_confidence); m.ms.push(r.inference_ms);
    const day = r.created_at.slice(0, 10); byDay[day] = (byDay[day] || 0) + 1;
    bySource[r.source] = (bySource[r.source] || 0) + 1;
  }
  const days = []; for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); days.push({ day: d, runs: byDay[d] || 0 }); }
  return {
    totals: { detections: rows.length, objects: rows.reduce((s, r) => s + r.object_count, 0), noObject: rows.filter((r) => r.no_object).length,
      avgInferenceMs: round(avg(rows.map((r) => r.inference_ms)), 1) },
    byModel: Object.entries(byModel).map(([id, m]) => ({ id, model: m.model, runs: m.runs, objects: m.objects, avgConfidence: round(avg(m.confs) * 100, 1), avgInferenceMs: round(avg(m.ms), 1) })),
    byDay: days, bySource
  };
}

const routes = {
  "GET /health": async () => ({ ok: true, storage: db.mode, persistent: db.mode === "supabase" }),
  "GET /models": async () => MODELS,

  "POST /auth/register": async (req) => {
    const b = await readBody(req), name = str(b.name, 60), email = str(b.email, 120).toLowerCase(), pw = String(b.password || "");
    if (name.length < 2) throw bad("Enter your name (at least 2 characters).");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw bad("Enter a valid email address.");
    if (pw.length < 8) throw bad("Password must be at least 8 characters.");
    if ((await db.list("users", { eq: { email }, limit: 1 })).length) throw new HttpError(409, "That email is already registered.");
    const first = (await db.list("users", { limit: 1 })).length === 0; // the first account becomes the administrator
    const u = await db.insert("users", { name, email, password_hash: auth.hashPassword(pw), role: first ? "admin" : "user", active: true });
    return { token: auth.sign({ sub: u.id }), user: publicUser(u) };
  },
  "POST /auth/login": async (req) => {
    const b = await readBody(req), email = str(b.email, 120).toLowerCase();
    const u = (await db.list("users", { eq: { email }, limit: 1 }))[0];
    if (!u || !auth.checkPassword(String(b.password || ""), u.password_hash)) throw new HttpError(401, "Incorrect email or password.");
    if (!u.active) throw new HttpError(403, "This account has been disabled.");
    return { token: auth.sign({ sub: u.id }), user: publicUser(u) };
  },
  "GET /auth/me": async (req) => ({ user: publicUser(await currentUser(req)) }),

  "POST /detections": async (req) => {
    const u = await currentUser(req), b = await readBody(req);
    if (!MODELS.some((m) => m.id === b.model_id) && b.model_id !== "all") throw bad("Unknown model.");
    if (!["upload", "camera", "batch"].includes(b.source)) throw bad("Unknown source.");
    if (!Array.isArray(b.boxes) || b.boxes.length > 200) throw bad("Invalid detections list.");
    const boxes = b.boxes.map((x) => ({ model: str(x.model, 30), label: str(x.label, 40), score: num(x.score, 0, 1, "score"),
      x: num(x.x, -1e5, 1e5, "x"), y: num(x.y, -1e5, 1e5, "y"), w: num(x.w, 0, 1e5, "w"), h: num(x.h, 0, 1e5, "h") }));
    const counts = {}; boxes.forEach((x) => (counts[x.label] = (counts[x.label] || 0) + 1));
    const thumb = typeof b.thumb === "string" && b.thumb.startsWith("data:image/") && b.thumb.length < 80000 ? b.thumb : null;
    return db.insert("detections", { user_id: u.id, user_name: u.name, model_id: b.model_id, source: b.source, filename: str(b.filename, 120) || "camera frame",
      threshold: num(b.threshold, 0, 1, "threshold"), inference_ms: num(b.inference_ms, 0, 600000, "inference_ms"), object_count: boxes.length,
      counts, avg_confidence: boxes.length ? round(avg(boxes.map((x) => x.score)), 4) : 0, no_object: boxes.length === 0, boxes, thumb });
  },
  "GET /detections": async (req, q) => {
    const u = await currentUser(req);
    return (await scopedDetections(u, q)).slice(0, Math.min(Number(q.limit) || 100, 500));
  },
  "DELETE /detections/:id": async (req, q, p) => {
    const u = await currentUser(req), r = (await db.list("detections", { eq: { id: p.id }, limit: 1 }))[0];
    if (!r) throw new HttpError(404, "Record not found.");
    if (r.user_id !== u.id && u.role !== "admin") throw new HttpError(403, "You can only delete your own records.");
    await db.remove("detections", p.id); return { deleted: true };
  },

  "GET /analytics": async (req, q) => analytics(await scopedDetections(await currentUser(req), q)),

  "GET /performance": async (req) => {
    const u = await currentUser(req), rows = await db.list("detections", { limit: 2000 }), fb = await db.list("feedback", { limit: 2000 });
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    return MODELS.map((m) => {
      const mine = rows.filter((r) => r.model_id === m.id), ms = mine.map((r) => r.inference_ms).sort((a, b) => a - b);
      const wrong = fb.filter((f) => byId[f.detection_id]?.model_id === m.id).length;
      return { id: m.id, label: m.label, runs: mine.length, avgMs: round(avg(ms), 1), minMs: ms[0] ?? 0, maxMs: ms[ms.length - 1] ?? 0,
        p95Ms: ms.length ? ms[Math.min(ms.length - 1, Math.ceil(ms.length * 0.95) - 1)] : 0,
        avgConfidence: round(avg(mine.filter((r) => r.object_count).map((r) => r.avg_confidence)) * 100, 1),
        noObjectRate: mine.length ? round(mine.filter((r) => r.no_object).length / mine.length * 100, 1) : 0,
        incorrectReports: wrong, incorrectRate: mine.length ? round(wrong / mine.length * 100, 1) : 0 };
    });
  },

  "POST /feedback": async (req) => {
    const u = await currentUser(req), b = await readBody(req);
    if (!["false_positive", "missed_object", "wrong_box", "other"].includes(b.type)) throw bad("Choose a feedback type.");
    const d = (await db.list("detections", { eq: { id: str(b.detection_id, 60) }, limit: 1 }))[0];
    if (!d) throw new HttpError(404, "Detection record not found.");
    return db.insert("feedback", { detection_id: d.id, model_id: d.model_id, user_id: u.id, user_name: u.name, type: b.type, comment: str(b.comment, 500) });
  },
  "GET /feedback": async (req) => {
    const u = await currentUser(req);
    return db.list("feedback", { eq: u.role === "admin" ? {} : { user_id: u.id }, limit: 500 });
  },

  "GET /users": async (req) => { needAdmin(await currentUser(req)); return (await db.list("users", { limit: 500 })).map(publicUser); },
  "PATCH /users/:id": async (req, q, p) => {
    const me = await currentUser(req); needAdmin(me); const b = await readBody(req), patch = {};
    if (b.role !== undefined) { if (!["admin", "user"].includes(b.role)) throw bad("Invalid role."); patch.role = b.role; }
    if (b.active !== undefined) patch.active = !!b.active;
    if (p.id === me.id && (patch.role === "user" || patch.active === false)) throw bad("You cannot demote or disable your own account.");
    const u = await db.update("users", p.id, patch); if (!u) throw new HttpError(404, "User not found."); return publicUser(u);
  },
  "DELETE /users/:id": async (req, q, p) => {
    const me = await currentUser(req); needAdmin(me);
    if (p.id === me.id) throw bad("You cannot delete your own account.");
    await db.remove("users", p.id); return { deleted: true };
  },

  "GET /report": async (req, q) => {
    const u = await currentUser(req), rows = await scopedDetections(u, q);
    return { generatedAt: new Date().toISOString(), generatedBy: u.name, from: q.from || null, to: q.to || null, scope: q.scope === "all" && u.role === "admin" ? "all users" : "my records",
      summary: analytics(rows), records: rows.map(({ thumb, boxes, ...r }) => r) };
  }
};

function match(method, path) {
  for (const key of Object.keys(routes)) {
    const [m, pat] = key.split(" "); if (m !== method) continue;
    const a = pat.split("/").filter(Boolean), b = path.split("/").filter(Boolean); if (a.length !== b.length) continue;
    const params = {}; if (a.every((seg, i) => (seg.startsWith(":") ? ((params[seg.slice(1)] = decodeURIComponent(b[i])), true) : seg === b[i]))) return { fn: routes[key], params };
  }
  return null;
}

module.exports = async (req, res) => {
  const send = (status, data) => { res.statusCode = status; res.setHeader("Content-Type", "application/json"); res.setHeader("Cache-Control", "no-store"); res.end(JSON.stringify(data)); };
  try {
    const url = new URL(req.url, "http://x"), rp = url.searchParams.get("__path");
url.searchParams.delete("__path");
const path = rp !== null ? "/" + rp : url.pathname.replace(/^\/api/, "") || "/";
    const hit = match(req.method, path);
    if (!hit) return send(404, { error: "Not found." });
    send(200, await hit.fn(req, Object.fromEntries(url.searchParams), hit.params));
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    send(e.status || 500, { error: e.status ? e.message : "Something went wrong on the server. Please try again." });
  }
};
