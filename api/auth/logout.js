import { route, endSession, redirect } from "../_lib.js";

export default route(async (req, res) => { endSession(res); redirect(res, "/login.html"); });
