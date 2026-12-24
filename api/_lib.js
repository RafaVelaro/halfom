// Shared server code for Halfom: sessions, the database, Google tokens and the calendar.
// Files whose names start with "_" are not routes on Vercel.
import { createHash, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

export const TZ = "Europe/Amsterdam";
export const SCOPES = "openid email profile https://www.googleapis.com/auth/calendar.events";
const COOKIE = "b27";
const DAYS30 = 60 * 60 * 24 * 30;

export function env(name) {
  const v = process.env[name];
  if (!v) throw httpError(500, `Server setting ${name} is missing`);
  return v;
}
export function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
export const appUrl = () => env("APP_URL").replace(/\/$/, "");

// ---- responses -------------------------------------------------------------
export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}
export function route(handler) {
  return async (req, res) => {
    try { await handler(req, res); }
    catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      send(res, status, { error: status >= 500 && !e.status ? "Server error" : e.message });
    }
  };
}
export async function body(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 200_000) throw httpError(413, "Too large"); chunks.push(c); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}
export function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("="); if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
export function setCookie(res, name, value, maxAge) {
  const secure = appUrl().startsWith("https://") ? "; Secure" : "";
  const prev = res.getHeader("Set-Cookie");
  const line = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
  res.setHeader("Set-Cookie", [...(Array.isArray(prev) ? prev : prev ? [prev] : []), line]);
}
export function redirect(res, to) { res.statusCode = 302; res.setHeader("Location", to); res.end(); }

// ---- sessions --------------------------------------------------------------
const secretKey = () => new TextEncoder().encode(env("SESSION_SECRET"));
export async function startSession(res, email) {
  const jwt = await new SignJWT({ email }).setProtectedHeader({ alg: "HS256" })
    .setIssuedAt().setExpirationTime(`${DAYS30}s`).sign(secretKey());
  setCookie(res, COOKIE, jwt, DAYS30);
}
export function endSession(res) { setCookie(res, COOKIE, "", 0); }
// The signed-in parent, with their family and role; throws 401 when signed out.
export async function member(req) {
  const tok = cookies(req)[COOKIE];
  if (!tok) throw httpError(401, "Signed out");
  let email;
  try { ({ payload: { email } } = await jwtVerify(tok, secretKey())); }
  catch { throw httpError(401, "Signed out"); }
  const m = await store().getMember(email);
  if (!m) throw httpError(401, "Signed out");
  return m;
}

// ---- token encryption (Google tokens are stored encrypted) -----------------
const tokenKey = () => createHash("sha256").update(env("SESSION_SECRET") + ":google-tokens").digest();
export function seal(text) {
  if (!text) return null;
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString("base64url")).join(".");
}
export function unseal(sealed) {
  if (!sealed) return null;
  try {
    const [iv, tag, enc] = sealed.split(".").map(s => Buffer.from(s, "base64url"));
    const d = createDecipheriv("aes-256-gcm", tokenKey(), iv); d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
  } catch { return null; }
}

// ---- database --------------------------------------------------------------
// Supabase in production. FAKE_DB=1 keeps everything in memory, for local tests.
let _store;
export function store() {
  if (_store) return _store;
  _store = process.env.FAKE_DB === "1" ? memoryStore() : supabaseStore();
  return _store;
}
function supabaseStore() {
  let client;
  const sb = async () => {
    if (!client) {
      const { createClient } = await import("@supabase/supabase-js");
      client = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    }
    return client;
  };
  const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  return {
    async getMember(email) {
      return check(await (await sb()).from("members").select("*").eq("email", String(email).toLowerCase()).maybeSingle());
    },
    async familyMembers(familyId) {
      return check(await (await sb()).from("members").select("email,role,name").eq("family_id", familyId));
    },
    async allFamilies() { return check(await (await sb()).from("families").select("id,name")); },
    async saveTokens(email, t) {
      const row = { access_token_enc: seal(t.access_token), access_expires_at: new Date(Date.now() + (t.expires_in || 3000) * 1000).toISOString() };
      if (t.refresh_token) row.refresh_token_enc = seal(t.refresh_token);
      check(await (await sb()).from("members").update(row).eq("email", email));
    },
    async listDocs(familyId, collection) {
      return check(await (await sb()).from("docs").select("path,data,updated_at").eq("family_id", familyId).like("path", `${collection}/%`));
    },
    async putDoc(familyId, path, data, by) {
      check(await (await sb()).from("docs").upsert({ family_id: familyId, path, data, updated_by: by, updated_at: new Date().toISOString() }));
    },
    async getDoc(familyId, path) {
      const row = check(await (await sb()).from("docs").select("data").eq("family_id", familyId).eq("path", path).maybeSingle());
      return row ? row.data : null;
    },
    async familyTokens(familyId) {
      return check(await (await sb()).from("members").select("*").eq("family_id", familyId));
    },
    async addSub(m, sub) {
      check(await (await sb()).from("push_subs").upsert({ endpoint: sub.endpoint, email: m.email, family_id: m.family_id, sub }));
    },
    async removeSub(endpoint, email) {
      let q = (await sb()).from("push_subs").delete().eq("endpoint", endpoint);
      if (email) q = q.eq("email", email);
      check(await q);
    },
    async subsFor(email) {
      return check(await (await sb()).from("push_subs").select("endpoint,sub").eq("email", email));
    },
  };
}
export function memoryStore(seed = {}) {
  const members = new Map(Object.entries(seed.members || {
    "rafalizi.77@gmail.com": { email: "rafalizi.77@gmail.com", family_id: "lizi", role: "rafa", name: "Rafa" },
    "degraafelodie@gmail.com": { email: "degraafelodie@gmail.com", family_id: "lizi", role: "elo", name: "Elo" },
  }));
  const docs = new Map(Object.entries(seed.docs || {}));
  return {
    members, docs,
    async getMember(email) { return members.get(String(email).toLowerCase()) || null; },
    async familyMembers(f) { return [...members.values()].filter(m => m.family_id === f); },
    async allFamilies() { return [{ id: "lizi", name: "Kayo & Denver" }]; },
    async saveTokens(email, t) { const m = members.get(email); if (m) Object.assign(m, { access_token_enc: seal(t.access_token), access_expires_at: new Date(Date.now() + 3e6).toISOString(), ...(t.refresh_token ? { refresh_token_enc: seal(t.refresh_token) } : {}) }); },
    async listDocs(f, c) { return [...docs].filter(([k]) => k.startsWith(`${f}:${c}/`)).map(([k, v]) => ({ path: k.slice(f.length + 1), data: v.data, updated_at: v.at })); },
    async putDoc(f, p, data) { docs.set(`${f}:${p}`, { data, at: new Date().toISOString() }); },
    async getDoc(f, p) { const d = docs.get(`${f}:${p}`); return d ? d.data : null; },
    async familyTokens(f) { return [...members.values()].filter(m => m.family_id === f); },
    subs: new Map(),
    async addSub(m, sub) { this.subs.set(sub.endpoint, { email: m.email, sub }); },
    async removeSub(e, email) { const x = this.subs.get(e); if (x && (!email || x.email === email)) this.subs.delete(e); },
    async subsFor(email) { return [...this.subs].filter(([, v]) => v.email === email).map(([endpoint, v]) => ({ endpoint, sub: v.sub })); },
  };
}
export function useStore(s) { _store = s; }

// ---- Google ------------------------------------------------------------------
export async function googleToken(form) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), ...form }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw httpError(r.status === 400 ? 401 : 502, j.error_description || j.error || "Google sign-in failed");
  return j;
}
// A fresh access token for this parent's own Google Calendar.
export async function accessToken(m) {
  const exp = m.access_expires_at ? Date.parse(m.access_expires_at) : 0;
  const cur = unseal(m.access_token_enc);
  if (cur && exp - Date.now() > 60_000) return cur;
  const refresh = unseal(m.refresh_token_enc);
  if (!refresh) throw httpError(409, "Calendar not connected: sign out and sign in again");
  const t = await googleToken({ grant_type: "refresh_token", refresh_token: refresh });
  await store().saveTokens(m.email, t);
  m.access_token_enc = seal(t.access_token); m.access_expires_at = new Date(Date.now() + (t.expires_in || 3000) * 1000).toISOString();
  return t.access_token;
}

// "2027-05-07T19:00:00", read as Amsterdam wall time, to an exact ISO instant.
export function amsterdamToIso(local) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?$/.exec(local || "");
  if (!m) throw httpError(400, "Bad time");
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi, s || 0);
  const off = tzOffsetMin(guess); // minutes ahead of UTC at that moment
  let t = guess - off * 60000;
  const off2 = tzOffsetMin(t); if (off2 !== off) t = guess - off2 * 60000; // across a clock change
  return new Date(t).toISOString();
}
function tzOffsetMin(utcMs) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(utcMs)).filter(x => x.type !== "literal").map(x => [x.type, +x.value]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utcMs) / 60000);
}
