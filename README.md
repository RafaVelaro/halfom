# Halfom

The co-parenting planner for Kayo and Denver, as its own web app: Google sign-in for Rafa and Elo, the year calendar, change requests, agreed changes added to each parent's own Google Calendar, emails to the other parent, and a monthly summary on the 1st.

**How it's built:** static pages in `public/` and small server functions in `api/`, on Vercel. Data is in Supabase (EU). Email goes through Resend. No build step.

## Setup (about 20 minutes, works from an iPhone in Safari)

### 1. Supabase
1. Create a new project. Pick an EU region, for example Frankfurt.
2. Open **SQL Editor**. Paste `supabase/schema.sql` and tap **Run**.
3. Paste `supabase/import.sql` and tap **Run**. This brings over the requests from the Claude version.
4. Open **Project Settings › API** and keep these for step 4:
   - **Project URL**
   - **service_role** key (secret: never share it)

### 2. Google Cloud
1. Create a project called "Halfom".
2. Go to **APIs & Services › Library**, find **Google Calendar API** and tap **Enable**.
3. Go to **OAuth consent screen** and set it up:
   - User type: **External**. App name: Halfom. Add your email.
   - Scopes: add `.../auth/calendar.events`.
   - Test users: add `rafalizi.77@gmail.com` and `degraafelodie@gmail.com`.
   - Then tap **Publish app** to put it **In production**. In *Testing* mode Google signs you out of the calendar every 7 days. In production it stays connected. Without Google's review, the sign-in screen shows "Google hasn't verified this app": tap **Advanced › Go to Halfom**. That's fine for the two of you.
4. Go to **Credentials › Create credentials › OAuth client ID**:
   - Type: **Web application**.
   - Authorized redirect URI: `https://<your-vercel-address>/api/auth/callback`
   - Keep the **Client ID** and **Client secret**.

### 3. Resend (email)
1. Add a domain you own, such as a Velaro domain, and add the DNS records it shows.
2. Create an API key.
3. `MAIL_FROM` becomes something like `Halfom <hallo@halfom.nl>`.

### 4. Vercel
1. **Add New › Project** and import this GitHub repo. Framework: **Other**. No build command.
2. Under **Settings › Environment Variables**, add each line of `.env.example` with your values:
   - `SESSION_SECRET` and `CRON_SECRET`: long random strings.
   - `APP_URL`: the Vercel address, with no slash at the end.
3. **Redeploy** so the variables take effect. Every later push to GitHub deploys by itself.
4. **Your domain:** in **Settings › Domains**, add `halfom.nl` and add the DNS records Vercel shows at the registrar where you bought it. Then set `APP_URL=https://halfom.nl`, put `https://halfom.nl/api/auth/callback` in Google's redirect URIs, and redeploy.
5. Open the address and sign in. On iPhone, tap **Share › Add to Home Screen** to get the app icon.

### 5. Switch over
- Send Elo the new address. She signs in with her Gmail.
- Turn off the old "Kids monthly summary" scheduled task in Claude, so you don't get two summaries.

## Good to know
- **Who can get in:** only emails in the `members` table. Each parent can only email the other parent of their family, and only saves their own settings.
- **Token storage:** Google tokens are stored encrypted, and the database is closed to everything except the server.
- **Calendars:** agreed changes go into each parent's own calendar when that parent next opens the app, if their "add to my calendar" setting is on. This is the same as the Claude version.
- **Tests:** `npm install && npm test` runs the server with an in-memory database and fake Google and Resend. `node test/dev.mjs` serves it on http://localhost:8787, with `/dev/as?who=rafa` or `?who=elo` to sign in.
- **More families later:** the tables already carry a `family_id`. Next steps are invite links, a rhythm setup screen and a holiday-region choice.
