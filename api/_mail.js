// Sends a plain-text email through Resend.
import { env, httpError } from "./_lib.js";

export async function sendMail({ to, subject, text, replyTo }) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env("MAIL_FROM"), to: [].concat(to), subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw httpError(502, j.message || `Email failed (${r.status})`);
  }
  return r.json();
}
