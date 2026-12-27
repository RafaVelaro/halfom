// The signed-in parent's own Google Calendar: POST {tool, input} with list_events, create_event, update_event or delete_event.
// The page was written for Claude's calendar connector, so inputs and answers keep that shape.
import { route, send, body, member, amsterdamToIso, httpError, TZ } from "./_lib.js";
import { google, EVENTS as API } from "./_calendar.js";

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
      ...when(input),
    };
    if (/^\d{1,2}$/.test(String(input.colorId || ""))) ev.colorId = String(input.colorId);
    const att = Array.isArray(input.attendees) ? input.attendees.map(a => String(a.email || "").toLowerCase()).filter(e => /^[^@\s]+@[^@\s]+$/.test(e)).slice(0, 4) : [];
    if (att.length) ev.attendees = att.map(email => ({ email }));
    const j = await google(m, "POST", `${API}?sendUpdates=${att.length ? "all" : "none"}`, ev);
    return send(res, 200, { id: j.id, htmlLink: j.htmlLink });
  }
  if (tool === "update_event") {
    // Only an event this parent made can change: Google keeps an invitee's edits to their own copy.
    const id = eventId(input.eventId);
    const ev = await google(m, "GET", `${API}/${encodeURIComponent(id)}`);
    if (ev.organizer && ev.organizer.self === false) throw httpError(403, "Only the person who made this event can change it");
    const title = String(input.summary || "").trim().slice(0, 300);
    if (!title) throw httpError(400, "Title missing");
    Object.assign(ev, { summary: title }, when(input));
    const j = await google(m, "PUT", `${API}/${encodeURIComponent(id)}?sendUpdates=${(ev.attendees || []).length ? "all" : "none"}`, ev);
    return send(res, 200, { id: j.id, htmlLink: j.htmlLink });
  }
  if (tool === "delete_event") {
    const id = eventId(input.eventId);
    await google(m, "DELETE", `${API}/${encodeURIComponent(id)}?sendUpdates=all`);
    return send(res, 200, { ok: true });
  }
  throw httpError(400, "Unknown calendar action");
});

function eventId(v) {
  const id = String(v || "");
  if (!/^[A-Za-z0-9_-]{5,1024}$/.test(id)) throw httpError(400, "Bad event id");
  return id;
}

// Start and end in Google's shape: {allDay, startDate, endDate} (end date included) or {startTime, endTime} as Amsterdam wall time.
export function when(input) {
  if (input.allDay) {
    const d = /^\d{4}-\d{2}-\d{2}$/, a = String(input.startDate || ""), b = String(input.endDate || a);
    if (!d.test(a) || !d.test(b) || b < a) throw httpError(400, "Bad dates");
    const next = new Date(b + "T12:00:00Z"); next.setUTCDate(next.getUTCDate() + 1);
    return { start: { date: a }, end: { date: next.toISOString().slice(0, 10) } };
  }
  const a = String(input.startTime || ""), b = String(input.endTime || "");
  if (Date.parse(amsterdamToIso(b)) <= Date.parse(amsterdamToIso(a))) throw httpError(400, "End must be after start");
  return { start: { dateTime: a, timeZone: TZ }, end: { dateTime: b, timeZone: TZ } };
}
