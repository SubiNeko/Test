// Tiny database layer. Uses Supabase (PostgREST over HTTPS) when SUPABASE_URL and
// SUPABASE_SERVICE_KEY are set, otherwise a local JSON file so the site runs offline for development.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const URL_ = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, ""), KEY = process.env.SUPABASE_SERVICE_KEY || "";
const remote = !!(URL_ && KEY);
const mode = remote ? "supabase" : "local-file";

async function rest(table, { method = "GET", query = "", body, prefer } = {}) {
  const r = await fetch(`${URL_}/rest/v1/${table}${query}`, {
    method,
    headers: { apikey: KEY, ...(KEY.startsWith("eyJ") ? { Authorization: `Bearer ${KEY}` } : {}), "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Database error (${r.status}): ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : [];
}

const FILE = process.env.VERCEL ? "/tmp/local-db.json" : path.join(__dirname, "..", "data", "local-db.json");
function readFile() { try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return { users: [], detections: [], feedback: [] }; } }
function writeFile(d) { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d)); }

// list(table, { eq: {col: val}, limit }) -> rows, newest first
async function list(table, { eq = {}, limit = 1000 } = {}) {
  if (remote) {
    const q = Object.entries(eq).map(([k, v]) => `&${k}=eq.${encodeURIComponent(v)}`).join("");
    return rest(table, { query: `?select=*&order=created_at.desc&limit=${limit}${q}` });
  }
  const d = readFile();
  return (d[table] || []).filter((r) => Object.entries(eq).every(([k, v]) => String(r[k]) === String(v)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
}
async function insert(table, row) {
  row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
  if (remote) return (await rest(table, { method: "POST", body: row, prefer: "return=representation" }))[0];
  const d = readFile(); (d[table] = d[table] || []).push(row); writeFile(d); return row;
}
async function update(table, id, patch) {
  if (remote) return (await rest(table, { method: "PATCH", query: `?id=eq.${id}`, body: patch, prefer: "return=representation" }))[0];
  const d = readFile(), r = (d[table] || []).find((x) => x.id === id); if (!r) return null;
  Object.assign(r, patch); writeFile(d); return r;
}
async function remove(table, id) {
  if (remote) { await rest(table, { method: "DELETE", query: `?id=eq.${id}` }); return; }
  const d = readFile(); d[table] = (d[table] || []).filter((x) => x.id !== id); writeFile(d);
}
module.exports = { mode, list, insert, update, remove };
