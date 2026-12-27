import { test } from "node:test";
import assert from "node:assert/strict";
const { server, sent, calls } = await import("./dev.mjs");
await new Promise(r => server.listen(8799, r));
const base = "http://localhost:8799";
const login = async who => { const r = await fetch(`${base}/dev/as?who=${who}`, { redirect: "manual" }); return r.headers.get("set-cookie").split(";")[0]; };
const j = (c, path, body) => fetch(base + path, { method: body ? "POST" : "GET", headers: { cookie: c, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });

test("signed out is refused", async () => { assert.equal((await fetch(base + "/api/me")).status, 401); });
test("me tells the roles apart", async () => {
  assert.equal((await (await j(await login("rafa"), "/api/me")).json()).role, "rafa");
  assert.equal((await (await j(await login("elo"), "/api/me")).json()).role, "elo");
});
test("db lists, saves, and guards settings", async () => {
  const c = await login("elo");
  const { docs } = await (await j(c, "/api/db?c=requests")).json();
  assert.equal(docs.length, 11);
  assert.equal((await j(c, "/api/db", { path: "settings/rafa", data: { lang: "nl" } })).status, 403);
  assert.equal((await j(c, "/api/db", { path: "../x", data: {} })).status, 400);
  assert.equal((await j(c, "/api/db", { path: "settings/elo", data: { lang: "pt" } })).status, 200);
});
test("calendar: list keeps the connector's shape, create sends Amsterdam times", async () => {
  const c = await login("rafa");
  const l = await (await j(c, "/api/cal", { tool: "list_events", input: { startTime: "2026-12-21T00:00:00", endTime: "2026-12-28T00:00:00" } })).json();
  assert.equal(l.events.length, 3);
  assert.match(calls.at(-1).url, /timeMin=2026-12-20T23%3A00%3A00.000Z/);
  const r = await (await j(c, "/api/cal", { tool: "create_event", input: { summary: "Rafa heeft de kids · Test", startTime: "2027-07-01T08:00:00", endTime: "2027-07-02T18:00:00", attendees: [{ email: "degraafelodie@gmail.com" }] } })).json();
  assert.ok(r.id);
  assert.equal(calls.at(-1).body.start.timeZone, "Europe/Amsterdam");
  assert.match(calls.at(-1).url, /sendUpdates=all/);
});
test("mail only reaches the other parent", async () => {
  const c = await login("rafa");
  assert.equal((await j(c, "/api/mail", { to: ["someone@else.com"], subject: "x", body: "y" })).status, 403);
  assert.equal((await j(c, "/api/mail", { to: ["degraafelodie@gmail.com"], subject: "Kids planner: Test", body: "Hoi" })).status, 200);
  assert.equal(sent.at(-1).reply_to, "rafalizi.77@gmail.com");
});
test("monthly summary needs the secret and writes in each parent's language", async () => {
  assert.equal((await fetch(base + "/api/cron/monthly")).status, 401);
  const n = sent.length;
  const r = await fetch(base + "/api/cron/monthly", { headers: { authorization: "Bearer cron" } });
  assert.equal(r.status, 200);
  const mails = sent.slice(n);
  assert.equal(mails.length, 2);
  const elo = mails.find(m => m.to[0] === "degraafelodie@gmail.com");
  assert.match(elo.text, /Oi Elo/); // Elo set Portuguese in the db test above
  console.log(mails.find(m => m.to[0] === "rafalizi.77@gmail.com").text);
});
test("Amsterdam times across clock changes", async () => {
  const { amsterdamToIso } = await import("../api/_lib.js");
  assert.equal(amsterdamToIso("2027-07-01T08:00:00"), "2027-07-01T06:00:00.000Z");
  assert.equal(amsterdamToIso("2027-01-15T08:00"), "2027-01-15T07:00:00.000Z");
});
test.after(() => server.close());

test("approving on the server adds it to calendars at once, and an old copy can't wipe that", async () => {
  const c = await login("elo");
  const { docs } = await (await j(c, "/api/db?c=requests")).json();
  const hw = docs.find(d => /HOT WHEELS/.test(d.data.title));
  const r = structuredClone(hw.data);
  r.approvals = { ...r.approvals, elo: true };
  r.history = [...r.history, { who: "elo", action: "approved", at: new Date().toISOString() }];
  const before = calls.filter(x => x.method === "POST").length;
  assert.equal((await j(c, "/api/db", { path: `requests/${hw.id}`, data: r })).status, 200);
  const made = calls.filter(x => x.method === "POST").slice(before);
  assert.equal(made.length, 1, "Rafa's calendar gets it (his default is on); Elo's is off by default");
  assert.match(made[0].body.summary, /Elo heeft de kids · HOT WHEELS/);
  const after = (await (await j(c, "/api/db?c=requests")).json()).docs.find(d => d.id === hw.id).data;
  assert.equal(after.pushed.rafa.rev, 1);
  // The page saves a stale copy without "pushed": the server keeps it and does not add the event twice.
  const stale = structuredClone(r); delete stale.pushed; stale.history.push({ who: "elo", action: "mailed", at: new Date().toISOString() });
  await j(c, "/api/db", { path: `requests/${hw.id}`, data: stale });
  assert.equal(calls.filter(x => x.method === "POST").length, before + 1);
  const kept = (await (await j(c, "/api/db?c=requests")).json()).docs.find(d => d.id === hw.id).data;
  assert.ok(kept.pushed.rafa.ids.length);
});
test("notifications name what the other parent did", async () => {
  const { whatHappened } = await import("../api/_sync.js");
  assert.equal(whatHappened(null, { history: [{ who: "rafa", action: "created" }] }, "rafa"), "created");
  assert.equal(whatHappened({ history: [1] }, { history: [1, { who: "elo", action: "countered" }] }, "elo"), "changed");
  assert.equal(whatHappened({ history: [1] }, { history: [1, { who: "elo", action: "mailed" }] }, "elo"), null);
  const r = await fetch(base + "/api/push", { headers: { cookie: await login("rafa") } });
  assert.deepEqual(await r.json(), { key: null }); // no keys set here: the switch says "not set up yet"
});

test("calendar: edit keeps the rest of the event, all-day ends the next day, and others' events stay theirs", async () => {
  const c = await login("rafa");
  let r = await j(c, "/api/cal", { tool: "update_event", input: { eventId: "shared1", summary: "Voetbal Denver", startTime: "2027-01-09T11:30:00", endTime: "2027-01-09T12:30:00" } });
  assert.equal(r.status, 200);
  const put = calls.at(-1);
  assert.equal(put.method, "PUT");
  assert.equal(put.body.description, "keep me");
  assert.equal(put.body.start.dateTime, "2027-01-09T11:30:00");
  assert.match(put.url, /sendUpdates=all/);
  r = await j(c, "/api/cal", { tool: "update_event", input: { eventId: "mine12", summary: "Studiedag", allDay: true, startDate: "2027-03-01", endDate: "2027-03-01" } });
  assert.equal(r.status, 200);
  assert.deepEqual(calls.at(-1).body.start, { date: "2027-03-01" });
  assert.deepEqual(calls.at(-1).body.end, { date: "2027-03-02" });
  assert.match(calls.at(-1).url, /sendUpdates=none/);
  assert.equal((await j(c, "/api/cal", { tool: "update_event", input: { eventId: "theirs1", summary: "x", startTime: "2027-01-09T11:30:00", endTime: "2027-01-09T12:30:00" } })).status, 403);
  assert.equal((await j(c, "/api/cal", { tool: "update_event", input: { eventId: "mine12", summary: "x", startTime: "2027-01-09T12:30:00", endTime: "2027-01-09T11:30:00" } })).status, 400);
  r = await (await j(c, "/api/cal", { tool: "create_event", input: { summary: "Tandarts", allDay: true, startDate: "2027-02-03", description: "Toegevoegd via Halfom." } })).json();
  assert.ok(r.id);
  assert.deepEqual(calls.at(-1).body.end, { date: "2027-02-04" });
});
