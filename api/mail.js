// Emails the other parent about a request. It only ever writes to the other parent of the same family.
import { route, send, body, member, store, httpError } from "./_lib.js";
import { sendMail } from "./_mail.js";

export default route(async (req, res) => {
  if (req.method !== "POST") throw httpError(405, "Method not allowed");
  const m = await member(req);
  const { to, subject, body: text } = await body(req);
  const fam = await store().familyMembers(m.family_id);
  const allowed = new Set(fam.filter(x => x.email !== m.email).map(x => x.email));
  const list = [].concat(to || []).map(x => String(x).toLowerCase());
  if (!list.length || !list.every(x => allowed.has(x))) throw httpError(403, "Can only email the other parent");
  await sendMail({ to: list, subject: String(subject || "").slice(0, 200), text: String(text || "").slice(0, 8000), replyTo: m.email });
  send(res, 200, { ok: true });
});
