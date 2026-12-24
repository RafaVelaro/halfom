// Phone notifications (Web Push). Works on iPhone once Halfom is added to the Home Screen.
import { store } from "./_lib.js";

let wp;
async function webpush() {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return null;
  if (!wp) {
    wp = (await import("web-push")).default;
    wp.setVapidDetails(`mailto:${process.env.PUSH_CONTACT || "hallo@halfom.nl"}`, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  }
  return wp;
}
export const pushReady = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

export async function notify(email, payload) {
  const w = await webpush(); if (!w) return 0;
  let n = 0;
  for (const { endpoint, sub } of await store().subsFor(email)) {
    try { await w.sendNotification(sub, JSON.stringify(payload), { TTL: 60 * 60 * 24 }); n++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await store().removeSub(endpoint); else console.error("push", e.statusCode || e.message); }
  }
  return n;
}
