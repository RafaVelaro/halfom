// A parent's own Google Calendar, with their stored (encrypted) Google access.
import { accessToken, httpError, TZ } from "./_lib.js";

export const EVENTS = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export async function google(m, method, url, payload) {
  const tok = await accessToken(m);
  const r = await fetch(url, {
    method, headers: { Authorization: `Bearer ${tok}`, ...(payload ? { "Content-Type": "application/json" } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  if (r.status === 204 || r.status === 410) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw httpError(r.status === 401 || r.status === 403 ? 409 : 502, j.error?.message || `Google Calendar error ${r.status}`);
  return j;
}

export async function createEvent(m, { summary, description, start, end, colorId, attendees = [] }) {
  const ev = {
    summary: String(summary || "").slice(0, 300), description: String(description || "").slice(0, 2000),
    start: { dateTime: start, timeZone: TZ }, end: { dateTime: end, timeZone: TZ },
    ...(colorId ? { colorId: String(colorId) } : {}),
    ...(attendees.length ? { attendees: attendees.map(email => ({ email })) } : {}),
  };
  const j = await google(m, "POST", `${EVENTS}?sendUpdates=${attendees.length ? "all" : "none"}`, ev);
  return j.id;
}

export async function deleteEvent(m, id) {
  if (!/^[A-Za-z0-9_-]{5,1024}$/.test(String(id || ""))) return;
  try { await google(m, "DELETE", `${EVENTS}/${encodeURIComponent(id)}?sendUpdates=all`); } catch { /* already gone */ }
}
