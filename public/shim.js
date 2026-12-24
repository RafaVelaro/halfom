// Lets the planner page run outside Claude: the same claude.use("db" | "user" | "mcp") calls,
// answered by this app's own server (Google sign-in, Supabase, the parent's own Google Calendar, email).
(() => {
  const api = async (path, opts = {}) => {
    const r = await fetch(path, { credentials: "same-origin", ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
    if (r.status === 401) { location.replace("/login.html"); throw new Error("Signed out"); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || `Error ${r.status}`); e.code = r.status; throw e; }
    return j;
  };
  const me = api("/api/me"); me.catch(() => {});

  // Collections are re-read every 20 s, when the tab comes back, and right after this parent saves.
  const watchers = new Map(); // collection -> Set of {cb, err}
  async function refresh(c) {
    const set = watchers.get(c); if (!set || !set.size) return;
    try {
      const { docs } = await api(`/api/db?c=${encodeURIComponent(c)}`);
      const snap = { docs: docs.map(d => ({ id: d.id, data: () => d.data, exists: true })), metadata: { fromCache: false } };
      for (const w of set) try { w.cb(snap); } catch (e) { console.error(e); }
    } catch (e) { for (const w of set) w.err && w.err(e); }
  }
  setInterval(() => { if (!document.hidden) for (const c of watchers.keys()) refresh(c); }, 20000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) for (const c of watchers.keys()) refresh(c); });

  const db = {
    doc(path) {
      return {
        async set(data) {
          await api("/api/db", { method: "POST", body: JSON.stringify({ path, data }) });
          refresh(path.split("/")[0]);
        },
      };
    },
    collection(c) {
      return {
        onSnapshot(cb, err) {
          if (!watchers.has(c)) watchers.set(c, new Set());
          const w = { cb, err }; watchers.get(c).add(w); refresh(c);
          return () => watchers.get(c).delete(w);
        },
      };
    },
  };
  const user = {
    async isOwner() { return (await me).role === "rafa"; },
    async id() { return (await me).email; },
    async name() { return (await me).name; },
  };
  const mcp = {
    async callTool(server, tool, input) {
      if (tool === "send_message") return { payload: await api("/api/mail", { method: "POST", body: JSON.stringify(input) }) };
      return { payload: await api("/api/cal", { method: "POST", body: JSON.stringify({ tool, input }) }) };
    },
  };
  const caps = { db, user, mcp };
  window.claude = { use: async (name) => { try { await me; } catch { return null; } return caps[name] || null; } };

  // A small sign-out link at the bottom of the page.
  addEventListener("DOMContentLoaded", () => {
    const a = document.createElement("a");
    a.href = "/api/auth/logout"; a.className = "signout";
    a.textContent = { nl: "Uitloggen", pt: "Sair" }[(localStorage.getItem("kp-lang") || navigator.language || "en").slice(0, 2)] || "Sign out";
    a.style.cssText = "display:block;text-align:center;margin:28px auto 36px;font-size:13px;color:var(--mut,#777);text-decoration:none";
    document.body.appendChild(a);
  });
})();
