// GET: the public key a phone needs to subscribe. POST {sub}: this phone turns notifications on. DELETE {endpoint}: off.
import { route, send, body, member, store, httpError } from "./_lib.js";
import { pushReady, notify } from "./_push.js";

export default route(async (req, res) => {
  const m = await member(req);
  if (req.method === "GET") return send(res, 200, { key: pushReady() ? process.env.VAPID_PUBLIC_KEY : null });
  const b = await body(req);
  if (req.method === "POST") {
    const sub = b.sub;
    if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw httpError(400, "Bad subscription");
    await store().addSub(m, { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } });
    if (b.test) await notify(m.email, { title: "Halfom", body: b.test === "nl" ? "Meldingen staan aan." : b.test === "pt" ? "Notificações ativadas." : "Notifications are on.", url: "/" });
    return send(res, 200, { ok: true });
  }
  if (req.method === "DELETE") { await store().removeSub(String(b.endpoint || ""), m.email); return send(res, 200, { ok: true }); }
  throw httpError(405, "Method not allowed");
});
