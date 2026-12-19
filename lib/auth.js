// Password hashing (scrypt) and signed tokens (HS256 JWT) using only Node's crypto module.
const crypto = require("crypto");
const SECRET = process.env.JWT_SECRET || "dev-only-secret-change-me";
const b64 = (b) => Buffer.from(b).toString("base64url");

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString("hex")}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, "hex"), b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function sign(payload, hours = 24 * 7) {
  const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + hours * 3600 }));
  const sig = crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
function verify(token) {
  try {
    const [h, p, s] = String(token).split(".");
    const good = crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url");
    if (s.length !== good.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) return null;
    const data = JSON.parse(Buffer.from(p, "base64url").toString());
    return data.exp > Date.now() / 1000 ? data : null;
  } catch { return null; }
}
module.exports = { hashPassword, checkPassword, sign, verify };
