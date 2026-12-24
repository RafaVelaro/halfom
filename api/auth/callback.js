// Google sends the parent back here. Only the emails in the members table get in.
import { route, appUrl, cookies, setCookie, redirect, googleToken, store, startSession } from "../_lib.js";

export default route(async (req, res) => {
  const url = new URL(req.url, appUrl());
  const back = (code) => redirect(res, `/login.html?e=${code}`);
  if (url.searchParams.get("error")) return back("cancelled");
  const state = url.searchParams.get("state");
  if (!state || state !== cookies(req).b27state) return back("expired");
  setCookie(res, "b27state", "", 0);

  const t = await googleToken({ grant_type: "authorization_code", code: url.searchParams.get("code") || "", redirect_uri: `${appUrl()}/api/auth/callback` });
  // The id_token comes straight from Google's token endpoint over TLS, so its claims can be read as they are.
  const claims = JSON.parse(Buffer.from(String(t.id_token || "").split(".")[1] || "", "base64url").toString("utf8") || "{}");
  const email = String(claims.email || "").toLowerCase();
  if (!email || !claims.email_verified) return back("noemail");
  const m = await store().getMember(email);
  if (!m) return back("notinvited");
  if (!String(t.scope || "").includes("calendar.events")) return back("nocalendar");

  await store().saveTokens(email, t);
  await startSession(res, email);
  redirect(res, "/");
});
