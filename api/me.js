// Who is signed in. The page uses role to tell Rafa's view from Elo's.
import { route, send, member, store } from "./_lib.js";

export default route(async (req, res) => {
  const m = await member(req);
  const fam = await store().familyMembers(m.family_id);
  send(res, 200, {
    email: m.email, name: m.name, role: m.role,
    family: fam.map(x => ({ email: x.email, role: x.role, name: x.name })),
  });
});
