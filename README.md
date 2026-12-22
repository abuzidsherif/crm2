# CRM

A small CRM for a sales team of about 10 people. It tracks the sales pipeline and each client's purchase history.

- **Backend:** PHP 8.1+ with MySQL or MariaDB, as a JSON API (`public_html/api`).
- **Frontend:** React 18, HTML and CSS, built with Vite (`frontend/`).

## What it does

**Two roles**
- **Super admin:** sees and edits everything, and is the only role that can create accounts, change roles, reset passwords, deactivate people, reassign clients and delete clients.
- **Sales:** each salesperson has their own login, which the super admin creates (nobody can sign themselves up). They see and edit only the clients assigned to them, with those clients' deals and purchases.

**Pipeline**
- A board with six stages: New lead, Contacted, Quote sent, Negotiation, Won, Lost.
- Move a deal by dragging it to another column, or with the stage menu on its card (on phones, use the menu).
- Won and Lost columns show the last 90 days.

**Purchase history**
- When a deal is marked **Won**, it's added to the client's purchase history automatically, once only.
- Other purchases can be recorded by hand, with date, amount and invoice number.
- Each client page shows total spent, average purchase and their full history.

**Dashboard**
- Open pipeline value, deals won this month, 90-day win rate, purchases per month for the last 12 months, deals closing in the next 14 days, and top clients.
- The super admin also sees a per-salesperson table and can filter the dashboard to one person.

**Security**
- Passwords are stored as bcrypt hashes.
- Every database query uses prepared statements.
- Sessions use HttpOnly cookies, and every change needs a CSRF token.
- After 8 failed sign-ins, that IP address or email is locked out for 15 minutes.
- Idle sessions end after 8 hours.
- A deactivated person's open session stops working immediately.

## Install on xCloud from GitHub

The repository already contains the built React app, so the server needs only PHP and MySQL, with no Node.js and no build step.

1. **Create the site.** In xCloud, add a new site of the plain PHP (not WordPress) type, using PHP 8.1 or newer, and let xCloud create a MySQL/MariaDB database for it. Note the database name, user and password.
2. **Connect GitHub.** Connect the site to this repository and its `main` branch. Turn on automatic deploy on push if xCloud offers it.
3. **Set the web root** (sometimes called document root or public folder) to `public_html`. This keeps the React source, this README and the config file outside what the web can reach.
4. **Run setup.** Open `https://yourdomain.com/setup.php`. Enter the database details, company name, currency and the super admin login. Setup saves the settings to `crm-config.php` **one folder above `public_html`**, which is never reachable from the web and isn't tracked by git, so future deploys don't touch it.
5. **Turn on HTTPS** (xCloud offers free SSL certificates), then sign in and add your team under **Team → Add salesperson**.

Setup refuses to run a second time once a config file exists, so `setup.php` can stay in the repository.

### Other PHP hosts (cPanel and similar)

Upload the **contents** of `public_html` (or unzip `crm-upload.zip`) into your site's public folder, then open `setup.php`. If the folder above the public folder is writable, as it usually is, the config goes there; otherwise it falls back to `public_html/api/config.php`, which Apache's `.htaccess` blocks from the web.

### Nginx

Nginx ignores `.htaccess` files. The CRM doesn't rely on them: private PHP files return 404 when opened directly, and the config normally sits outside the web root. To also hide the SQL migration files, add:

```nginx
location ~ ^/api/(lib|migrations)/ { deny all; }
```

## Updating

1. Change the code, rebuild the interface if it changed, and push to `main`.
2. xCloud deploys the new version.
3. **Database changes apply themselves.** Each change is a numbered file in `public_html/api/migrations/` (`002_add_website.sql`, `003_…`). On the next API request after a deploy, the CRM runs every file it hasn't run before, in order, and records it in the `schema_migrations` table. Existing data is kept.

Never edit a migration file that has already run; add a new numbered file instead. Back up the database before big updates.

## Changing the interface

The React source is in `frontend/src`. After editing it:

```bash
cd frontend
npm install
npm run build
```

The build writes `index.html` and `assets/` into `public_html` and leaves `api/` and `setup.php` alone. Commit the rebuilt `public_html/index.html` and `public_html/assets/` together with the source.

To work on it on your own computer, run the PHP API and the Vite dev server side by side:

```bash
php -S localhost:8080 -t public_html
```

```bash
cd frontend && npm run dev
```

## Files

```
public_html/            ← upload this folder's contents
  index.html, assets/   built React app
  setup.php             one-time installer (locks itself after use)
  api/index.php         API router
  api/lib/*.php         endpoints: auth, users, clients, deals, purchases, dashboard; bootstrap.php: config + migrations
  api/migrations/       numbered database changes, applied automatically
crm-config.php          created by setup, outside the web folder (private, not in git)
frontend/src/           React source: App.jsx, pages/, forms.jsx, ui.jsx, styles.css
```

## Backups

All data lives in the MySQL database. Use your host's backup tool, or export it from phpMyAdmin regularly.

## Reminders (scheduled job)

The CRM sends reminders (tasks and projects due or overdue, follow-ups due, quotes about to
expire, overdue client invoices) under the bell and, through Amazon SES, by email. It checks
while people use it, at most every 10 minutes. For reminders on time at night and weekends,
add a scheduled job (cron) on the server that runs every 15 minutes:

    */15 * * * * php /path/to/your/site/cron.php

The exact path is shown under Settings → Reminders. `cron.php` sits outside `public_html`, so it
can't be opened from the web.
