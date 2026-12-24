// Starts Google sign-in. It asks for the calendar too, so the app can add agreed changes to this parent's own calendar.
import { randomBytes } from "node:crypto";
import { route, env, appUrl, setCookie, redirect, SCOPES } from "../_lib.js";

export default route(async (req, res) => {
  // Anyone arriving on an old address (like the .vercel.app one) is sent to halfom.nl first, so the sign-in cookie matches.
  const home = new URL(appUrl());
  if (req.headers.host && req.headers.host !== home.host) return redirect(res, `${home.origin}/api/auth/login`);
  const state = randomBytes(18).toString("base64url");
  setCookie(res, "b27state", state, 600);
  const q = new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"),
    redirect_uri: `${appUrl()}/api/auth/callback`,
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  redirect(res, `https://accounts.google.com/o/oauth2/v2/auth?${q}`);
});
