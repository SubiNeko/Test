// Local development server: serves /public and routes /api/* to the same function Vercel runs.
// Run: node server.js  ->  http://localhost:3000
try { require("fs").readFileSync(".env", "utf8").split("\n").forEach((l) => { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }); } catch {}
const http = require("http"), fs = require("fs"), path = require("path");
const api = require("./api/[...path].js"), db = require("./lib/db");
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".onnx": "application/octet-stream" };
const root = path.join(__dirname, "public");
http.createServer((req, res) => {
  if (req.url.startsWith("/api/")) return api(req, res);
  let p = decodeURIComponent(req.url.split("?")[0]); if (p === "/") p = "/index.html";
  const file = path.join(root, path.normalize(p));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" }); res.end(data);
  });
}).listen(process.env.PORT || 3000, () => console.log(`Open http://localhost:${process.env.PORT || 3000}  (storage: ${db.mode})`));
