// Runs on the 1st of each month (vercel.json): emails each parent a summary in their own language.
import { route, send, env, store, httpError, appUrl } from "../_lib.js";
import { sendMail } from "../_mail.js";
import { summary, NAME } from "../_rhythm.js";

const MONTHS = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  nl: ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"],
  pt: ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"],
};
const T = {
  en: { subj: (m) => `Halfom · ${m} summary`, hi: n => `Hi ${n},`, nights: m => `Nights in ${m}`, agreed: "Agreed changes this month", waiting: "Waiting for an answer", hol: "School holidays not planned yet", none: "None", open: "Open Halfom", bye: "Have a good month!" },
  nl: { subj: (m) => `Halfom · overzicht ${m}`, hi: n => `Hoi ${n},`, nights: m => `Nachten in ${m}`, agreed: "Afgesproken wijzigingen deze maand", waiting: "Wacht op antwoord", hol: "Schoolvakanties nog niet gepland", none: "Geen", open: "Open Halfom", bye: "Fijne maand!" },
  pt: { subj: (m) => `Halfom · resumo de ${m}`, hi: n => `Oi ${n},`, nights: m => `Noites em ${m}`, agreed: "Mudanças combinadas este mês", waiting: "Esperando resposta", hol: "Férias escolares ainda não planejadas", none: "Nenhuma", open: "Abrir o Halfom", bye: "Bom mês!" },
};
const fmt = (s, L) => new Date(s + "T12:00:00Z").toLocaleDateString(L === "nl" ? "nl-NL" : L === "pt" ? "pt-BR" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const span = (a, b, L) => a === b ? fmt(a, L) : `${fmt(a, L)} – ${fmt(b, L)}`;

export function compose(role, name, L, s) {
  const t = T[L] || T.en, month = (MONTHS[L] || MONTHS.en)[s.month];
  const list = (xs, f) => xs.length ? xs.map(x => `• ${f(x)}`).join("\n") : t.none;
  const text = [
    t.hi(name), "",
    `${t.nights(month)}: ${NAME.rafa} ${s.nights.rafa} · ${NAME.elo} ${s.nights.elo}`, "",
    `${t.agreed}:`, list(s.agreed, r => `${r.title} (${span(r.range[0], r.range[1], L)})`), "",
    `${t.waiting}:`, list(s.waiting, r => `${r.title} (${r.range ? span(r.range[0], r.range[1], L) : ""})`), "",
    `${t.hol}:`, list(s.unplanned, h => `${h.n[L] || h.n.en} (${span(h.s, h.e, L)})`), "",
    `${t.open}: ${appUrl()}`, "", t.bye,
  ].join("\n");
  return { subject: t.subj(month), text };
}

export default route(async (req, res) => {
  // Vercel sends this header on its own cron calls when CRON_SECRET is set.
  if (req.headers.authorization !== `Bearer ${env("CRON_SECRET")}`) throw httpError(401, "Not allowed");
  const sent = [];
  for (const f of await store().allFamilies()) {
    const reqs = (await store().listDocs(f.id, "requests")).map(r => ({ id: r.path.slice(9), ...r.data }));
    const settings = Object.fromEntries((await store().listDocs(f.id, "settings")).map(r => [r.path.slice(9), r.data]));
    const s = summary(reqs);
    for (const m of await store().familyMembers(f.id)) {
      const L = settings[m.role]?.lang || (m.role === "elo" ? "nl" : "en");
      await sendMail({ to: m.email, ...compose(m.role, m.name, L, s) });
      sent.push(m.role);
    }
  }
  send(res, 200, { ok: true, sent });
});
