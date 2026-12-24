// The signed-in parent's own Google Calendar: POST {tool, input} with list_events, create_event or delete_event.
// The page was written for Claude's calendar connector, so inputs and answers keep that shape.
import { route, send, body, member, accessToken, amsterdamToIso, httpError, TZ } from "./_lib.js";

const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

async function google(m, method, url, payload) {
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

export default route(async (req, res) => {
  if (req.method !== "POST") throw httpError(405, "Method not allowed");
  const m = await member(req);
  const { tool, input = {} } = await body(req);
  // Always this parent's own primary calendar, whatever calendarId the page names.

  if (tool === "list_events") {
    const q = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: String(Math.min(250, input.pageSize || 100)), timeZone: TZ });
    q.set("timeMin", amsterdamToIso(input.startTime));
    if (input.endTime) q.set("timeMax", amsterdamToIso(input.endTime));
    if (input.fullText) q.set("q", String(input.fullText).slice(0, 200));
    const j = await google(m, "GET", `${API}?${q}`);
    return send(res, 200, { timeZone: j.timeZone, events: j.items || [] });
  }
  if (tool === "create_event") {
    const ev = {
      summary: String(input.summary || "").slice(0, 300),
      description: String(input.description || "").slice(0, 2000),
      start: { dateTime: String(input.startTime || ""), timeZone: TZ },
      end: { dateTime: String(input.endTime || ""), timeZone: TZ },
    };
    amsterdamToIso(ev.start.dateTime); amsterdamToIso(ev.end.dateTime); // checks both times
    if (/^\d{1,2}$/.test(String(input.colorId || ""))) ev.colorId = String(input.colorId);
    const att = Array.isArray(input.attendees) ? input.attendees.map(a => String(a.email || "").toLowerCase()).filter(e => /^[^@\s]+@[^@\s]+$/.test(e)).slice(0, 4) : [];
    if (att.length) ev.attendees = att.map(email => ({ email }));
    const j = await google(m, "POST", `${API}?sendUpdates=${att.length ? "all" : "none"}`, ev);
    return send(res, 200, { id: j.id, htmlLink: j.htmlLink });
  }
  if (tool === "delete_event") {
    const id = String(input.eventId || "");
    if (!/^[A-Za-z0-9_-]{5,1024}$/.test(id)) throw httpError(400, "Bad event id");
    await google(m, "DELETE", `${API}/${encodeURIComponent(id)}?sendUpdates=all`);
    return send(res, 200, { ok: true });
  }
  throw httpError(400, "Unknown calendar action");
});
