// Runs on the server whenever a request is saved:
//  1. once both parents agree, adds it to each parent's own Google Calendar (if their "add to my calendar" is on),
//  2. tells the other parent on their phone what changed.
import { store } from "./_lib.js";
import { createEvent, deleteEvent } from "./_calendar.js";
import { status, NAME } from "./_rhythm.js";
import { notify } from "./_push.js";

// Same defaults as the page.
const DEF = { rafa: { autoCal: true, inviteMe: false, lang: "en" }, elo: { autoCal: false, inviteMe: true, lang: "nl" } };
const BSO_NL = { yes: "ja", no: "nee", some: "sommige dagen" };
const other = r => (r === "rafa" ? "elo" : "rafa");

async function settingsOf(familyId) {
  const rows = await store().listDocs(familyId, "settings");
  const s = Object.fromEntries(rows.map(r => [r.path.slice(9), r.data]));
  return (role, k) => (s[role] && s[role][k] !== undefined ? s[role][k] : DEF[role]?.[k]);
}

// Keeps fields that only the server writes, so a page saving an older copy cannot wipe them.
export function keepServerFields(prev, next) {
  if (prev && prev.pushed && typeof prev.pushed === "object") {
    const np = next.pushed && typeof next.pushed === "object" ? next.pushed : {};
    next.pushed = { ...prev.pushed, ...np };
  }
  return next;
}

export async function pushToCalendars(familyId, path, r) {
  if (status(r) !== "agreed") return r;
  const st = await settingsOf(familyId);
  const members = await store().familyTokens(familyId);
  const byRole = Object.fromEntries(members.map(m => [m.role, m]));
  let changed = false;
  r.pushed = r.pushed && typeof r.pushed === "object" ? r.pushed : {};
  for (const m of members) {
    if (!st(m.role, "autoCal") || !m.refresh_token_enc) continue;
    const done = r.pushed[m.role];
    if (done && done.rev === (r.rev || 0)) continue;
    try {
      for (const id of (done && done.ids) || []) await deleteEvent(m, id);
      const ids = [];
      const o = byRole[other(m.role)];
      const invite = o && st(o.role, "inviteMe") ? [o.email, m.email] : [];
      for (const s of r.segments || []) {
        ids.push(await createEvent(m, {
          summary: `${NAME[s.who]} heeft de kids · ${r.title}`,
          description: `Afgesproken via Halfom.${r.bso ? " BSO: " + (BSO_NL[r.bso] || r.bso) + "." : ""}`,
          start: s.start.length === 16 ? s.start + ":00" : s.start,
          end: s.end.length === 16 ? s.end + ":00" : s.end,
          colorId: s.who === "rafa" ? "2" : "9", attendees: invite,
        }) || "");
      }
      r.pushed[m.role] = { rev: r.rev || 0, ids };
      r.history = [...(r.history || []), { who: m.role, action: "pushed", at: new Date().toISOString(), by: "server" }];
      changed = true;
    } catch (e) { console.error("calendar sync", m.role, e.message); }
  }
  if (changed) await store().putDoc(familyId, path, r, "server");
  return r;
}

const MSG = {
  created: { en: (n, t) => [`New request from ${n}`, t], nl: (n, t) => [`Nieuw verzoek van ${n}`, t], pt: (n, t) => [`Novo pedido de ${n}`, t] },
  changed: { en: (n, t) => [`${n} changed the dates`, t], nl: (n, t) => [`${n} heeft de datums aangepast`, t], pt: (n, t) => [`${n} mudou as datas`, t] },
  approved: { en: (n, t) => [`${n} approved`, `${t} · agreed`], nl: (n, t) => [`${n} is akkoord`, `${t} · afgesproken`], pt: (n, t) => [`${n} aprovou`, `${t} · combinado`] },
  declined: { en: (n, t) => [`${n} declined`, t], nl: (n, t) => [`${n} heeft afgewezen`, t], pt: (n, t) => [`${n} recusou`, t] },
};
const KIND = { created: "created", edited: "changed", countered: "changed", approved: "approved", declinedA: "declined", declinedChange: "declined" };

// What the saving parent just did, from the newest history line they added.
export function whatHappened(prev, next, actor) {
  const before = (prev && prev.history ? prev.history.length : 0);
  const added = (next.history || []).slice(before).filter(h => h.who === actor && h.by !== "server");
  for (let i = added.length - 1; i >= 0; i--) if (KIND[added[i].action]) return KIND[added[i].action];
  return null;
}

export async function tellOtherParent(m, kind, r) {
  if (!kind) return;
  const st = await settingsOf(m.family_id);
  const fam = await store().familyMembers(m.family_id);
  const to = fam.find(x => x.role === other(m.role));
  if (!to) return;
  const L = st(to.role, "lang") || "en";
  const [title, body] = (MSG[kind][L] || MSG[kind].en)(NAME[m.role] || m.name, r.title || "");
  await notify(to.email, { title, body, url: "/", tag: `req-${r.id || ""}` });
}
