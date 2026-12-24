// The family's shared data: GET ?c=requests lists a collection, POST {path, data} saves one document.
import { route, send, body, member, store, httpError } from "./_lib.js";
import { keepServerFields, pushToCalendars, whatHappened, tellOtherParent } from "./_sync.js";

const COLLECTIONS = new Set(["requests", "settings"]);
const PATH = /^(requests|settings)\/[A-Za-z0-9_-]{1,80}$/;

export default route(async (req, res) => {
  const m = await member(req);
  if (req.method === "GET") {
    const c = new URL(req.url, "http://x").searchParams.get("c");
    if (!COLLECTIONS.has(c)) throw httpError(400, "Unknown collection");
    const rows = await store().listDocs(m.family_id, c);
    return send(res, 200, { docs: rows.map(r => ({ id: r.path.slice(c.length + 1), data: r.data, updatedAt: r.updated_at })) });
  }
  if (req.method === "POST") {
    const { path, data } = await body(req);
    if (!PATH.test(path || "")) throw httpError(400, "Bad path");
    if (!data || typeof data !== "object" || Array.isArray(data)) throw httpError(400, "Bad data");
    // Each parent saves only their own settings.
    if (path.startsWith("settings/") && path !== `settings/${m.role}`) throw httpError(403, "Not your settings");
    if (JSON.stringify(data).length > 50_000) throw httpError(413, "Too large");
    const isReq = path.startsWith("requests/");
    const prev = isReq ? await store().getDoc(m.family_id, path) : null;
    if (isReq) keepServerFields(prev, data);
    await store().putDoc(m.family_id, path, data, m.email);
    if (isReq) {
      // Calendar and phone notification happen here, on the server, so nobody has to open the app first.
      try { await pushToCalendars(m.family_id, path, data); } catch (e) { console.error("sync", e); }
      try { await tellOtherParent(m, whatHappened(prev, data, m.role), { ...data, id: path.slice(9) }); } catch (e) { console.error("notify", e); }
    }
    return send(res, 200, { ok: true });
  }
  throw httpError(405, "Method not allowed");
});
