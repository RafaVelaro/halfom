// Local test server: the real API handlers, an in-memory database, and fake Google and Resend.
// Not deployed (Vercel serves only public/ and api/). Run: node test/dev.mjs
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

Object.assign(process.env, {
  FAKE_DB: "1", APP_URL: "http://localhost:8787", SESSION_SECRET: "dev-secret-dev-secret-dev-secret-1234",
  GOOGLE_CLIENT_ID: "x", GOOGLE_CLIENT_SECRET: "x", RESEND_API_KEY: "x", MAIL_FROM: "Boys 2027 <planner@example.com>", CRON_SECRET: "cron",
});
const root = fileURLToPath(new URL("..", import.meta.url));
const lib = await import("../api/_lib.js");
export const sent = [], calls = [];
let nextId = 1;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://api.resend.com/")) { sent.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ id: "m" + sent.length }), { status: 200 }); }
  if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }), { status: 200 });
  if (u.startsWith("https://www.googleapis.com/calendar/")) {
    calls.push({ method: opts.method, url: u, body: opts.body && JSON.parse(opts.body) });
    if (opts.method === "POST") return new Response(JSON.stringify({ id: "ev" + nextId++ }), { status: 200 });
    if (opts.method === "DELETE") return new Response(null, { status: 204 });
    if (opts.method === "PUT") return new Response(opts.body, { status: 200 });
    const one = /\/events\/([^?/]+)/.exec(u);
    if (one) return new Response(JSON.stringify({ id: one[1], summary: "Voetbal Denver", description: "keep me",
      organizer: { self: one[1] !== "theirs1" }, attendees: one[1] === "shared1" ? [{ email: "degraafelodie@gmail.com" }] : [] }), { status: 200 });
    const sample = JSON.parse(await readFile(join(root, "test/events.json"), "utf8").catch(() => '{"items":[]}'));
    return new Response(JSON.stringify({ timeZone: "Europe/Amsterdam", ...sample }), { status: 200 });
  }
  return realFetch(url, opts);
};
// Give both fake parents a stored token, as a real sign-in would.
for (const e of ["rafalizi.77@gmail.com", "degraafelodie@gmail.com"]) await lib.store().saveTokens(e, { access_token: "at", refresh_token: "rt", expires_in: 3600 });
try { for (const d of JSON.parse(await readFile(join(root, "test/seed.json"), "utf8"))) await lib.store().putDoc("lizi", d.path, d.data); } catch {}

const routes = {};
for (const p of ["me", "db", "cal", "mail", "push", "auth/logout", "cron/monthly"]) routes["/api/" + p] = (await import(`../api/${p}.js`)).default;
const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webmanifest": "application/manifest+json" };

export const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/dev/as") { // dev only: sign in as rafa or elo
    const as = new URL(req.url, "http://x").searchParams.get("who") === "elo" ? "degraafelodie@gmail.com" : "rafalizi.77@gmail.com";
    await lib.startSession(res, as); res.statusCode = 302; res.setHeader("Location", "/"); return res.end();
  }
  if (path === "/dev/sent") { res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ sent, calls })); }
  if (routes[path]) return routes[path](req, res);
  const file = normalize(join(root, "public", path === "/" ? "index.html" : path));
  if (!file.startsWith(join(root, "public"))) { res.statusCode = 403; return res.end(); }
  try { const b = await readFile(file); res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream"); res.end(b); }
  catch { res.statusCode = 404; res.end("Not found"); }
});
if (process.argv[1] === fileURLToPath(import.meta.url)) server.listen(8787, () => console.log("http://localhost:8787"));
