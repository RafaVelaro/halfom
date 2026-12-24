// Who has the boys when: the same rules as the page, for the monthly summary.
// Times are Amsterdam wall-clock times, kept as UTC numbers so the server's own time zone plays no part.
export const NAME = { rafa: "Rafa", elo: "Elo" };
const ANCHOR = Date.UTC(2027, 0, 2);
// Two-week cycle from Sat 2 Jan 2027: [day of cycle, minutes after midnight, who has them from then].
const BOUND = [[0, 780, "rafa"], [4, 735, "elo"], [8, 960, "rafa"], [11, 735, "elo"]];
const XMAS = [["2026-12-23T12:15", "2026-12-26T11:00", "elo"], ["2026-12-26T11:00", "2026-12-29T18:55", "rafa"], ["2026-12-29T18:55", "2027-01-02T13:00", "elo"]];
export const HOL = [
  { s: "2027-02-20", e: "2027-02-28", n: { en: "Spring holiday", nl: "Voorjaarsvakantie", pt: "Férias de primavera" } },
  { s: "2027-03-26", e: "2027-03-29", n: { en: "Easter", nl: "Pasen", pt: "Páscoa" } },
  { s: "2027-04-24", e: "2027-05-02", n: { en: "May holiday", nl: "Meivakantie", pt: "Férias de maio" } },
  { s: "2027-05-06", e: "2027-05-09", n: { en: "Ascension weekend", nl: "Hemelvaart", pt: "Ascensão" } },
  { s: "2027-05-16", e: "2027-05-17", n: { en: "Whitsun", nl: "Pinksteren", pt: "Pentecostes" } },
  { s: "2027-07-10", e: "2027-08-22", n: { en: "Summer holiday", nl: "Zomervakantie", pt: "Férias de verão" } },
  { s: "2027-10-16", e: "2027-10-24", n: { en: "Autumn holiday", nl: "Herfstvakantie", pt: "Férias de outono" } },
  { s: "2027-12-25", e: "2028-01-09", n: { en: "Christmas holiday", nl: "Kerstvakantie", pt: "Férias de Natal" } },
];

export const wall = s => { const [a, b] = String(s || "").split("T"); const [y, m, d] = a.split("-").map(Number); const [h, mi] = (b || "00:00").split(":").map(Number); return Date.UTC(y, m - 1, d, h || 0, mi || 0); };
export const ymd = t => new Date(t).toISOString().slice(0, 10);
export function status(r) {
  if (r.status === "declined") return "declined";
  if (!r.segments || !r.segments.length) return "open";
  const a = r.approvals || {}; return a.rafa && a.elo ? "agreed" : "pending";
}
function baseAt(t) {
  const n = Math.floor((t - ANCHOR) / 864e5), i = ((n % 14) + 14) % 14, d = new Date(t);
  const pos = i * 1440 + d.getUTCHours() * 60 + d.getUTCMinutes();
  let w = BOUND[BOUND.length - 1][2];
  for (const b of BOUND) if (b[0] * 1440 + b[1] <= pos) w = b[2];
  return w;
}
export function whoAt(t, reqs) {
  let w = baseAt(t);
  for (const x of XMAS) if (wall(x[0]) <= t && t < wall(x[1])) w = x[2];
  for (const r of reqs) {
    const st = status(r);
    const segs = st === "agreed" ? r.segments : st === "pending" && r.prev ? r.prev.segments : [];
    for (const s of segs || []) if (wall(s.start) <= t && t < wall(s.end)) w = s.who;
  }
  return w;
}
// Nights per parent in a month: whoever has the boys at 20:00.
export function nights(year, month, reqs) {
  const out = { rafa: 0, elo: 0 };
  for (let d = Date.UTC(year, month, 1); new Date(d).getUTCMonth() === month; d += 864e5) out[whoAt(d + 20 * 3600e3, reqs)]++;
  return out;
}
const overlaps = (r, h) => r.range && r.range[0] <= h.e && r.range[1] >= h.s;
export function summary(reqs, now = Date.now()) {
  const d = new Date(now), y = d.getUTCFullYear(), m = d.getUTCMonth();
  const ms = ymd(Date.UTC(y, m, 1)), me = ymd(Date.UTC(y, m + 1, 0)), horizon = ymd(Date.UTC(y, m + 6, 1));
  const live = reqs.filter(r => status(r) !== "declined");
  return {
    year: y, month: m,
    nights: nights(y, m, reqs),
    agreed: live.filter(r => status(r) === "agreed" && r.range && r.range[0] <= me && r.range[1] >= ms),
    waiting: live.filter(r => status(r) === "pending" || status(r) === "open"),
    unplanned: HOL.filter(h => h.e >= ms && h.s < horizon && !live.some(r => status(r) === "agreed" && overlaps(r, h))),
  };
}
