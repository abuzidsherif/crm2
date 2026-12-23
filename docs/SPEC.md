# CRM specification (reference version `v1-reference`)

This document describes the CRM built in this repository (plain PHP API + React), so it can be
rebuilt in another stack (Laravel) with the same behaviour. The code is the final word on any
detail; this file is the map. Business: a medical translation company of about 10 people.

---

## 1. Users, roles and permissions

### Accounts
- One **Super admin** (`users.role = 'admin'`) has every right. Nobody can sign up; the admin (or
  anyone with the *team* right) creates accounts under **Team**, resets passwords, deactivates.
- Every other user has one **role** (`users.role_id`). The role picker shows the role name only.
- Sign-in: email + password (bcrypt). Lockout after 8 failed attempts in 15 minutes per IP or email.
  Session cookie HttpOnly, SameSite=Lax, 8 h idle timeout. CSRF token on every change.
- **Password reset** from the sign-in page: one-hour single-use link by email (needs email set up
  and the CRM address saved), same answer whether the email exists or not, rate limited
  (5 per IP per hour, 3 per email), older links cancelled, audited. Admins can still reset under Team.
- Each user can change their password and switch **email copies of notifications** on/off on the
  account page.

### Permission matrix (per role)
For each module, each action has a **scope**: `none`, `own`, `team`, `all` (view/edit/delete) or
on/off (create/export/extra rights).
- **own** means the module's own rule (below). **team** = own + records of the people they
  supervise (HR supervisors). **all** = everything.
- **Record sharing**: any record can be shared with a user at *view* or *edit* level (`record_shares`).
- Every sensitive change goes to the **audit log** (who, what, when, IP).

| Module | Actions | Extra rights | "Own" means |
|---|---|---|---|
| Clients & leads | view, create, edit, delete, export | – | they own |
| Quotes | view, create, edit, delete, export | – | for clients they own, or that they made |
| Projects | view, create, edit, delete, export | – | for their clients, that they manage or made, or where they have a task |
| Tasks | view, create, edit, delete, export | deliver (mark delivered/done) | assigned to them, on their projects, or that they made |
| Vendors | view, create, edit, delete, export | payment (see/edit bank details) | that they added |
| Client invoices | view, create, edit, delete, export | – | for their clients, or that they made |
| Vendor invoices | view, create, edit, delete, export | – | that they recorded |
| Cases | view, create, edit, delete, export | – | assigned to them, opened by them, or for their clients |
| Activities & follow-ups | view, create, edit, delete, export | – | logged by or assigned to them |
| Documents | create, delete | – | uploaded by them |
| Expenses | view, create, edit, delete, export | approve (approve, reject, pay) | their own |
| Employees & HR | view, create, edit, delete, export | attendance, payroll | their own record |
| Dashboard & reports | view, export | – | their own figures |

Global rights: **lists** (edit reference lists), **company_docs**, **team**, **settings**, **audit**.

Seeded roles (editable, copyable): **Sales**, **Project manager**, **Sales manager**,
**Accountant**, **HR**. Default for a user with no role = Sales:
clients/quotes/projects/tasks/invoices/cases/activities/expenses own; vendors view all, edit own;
employees view own; reports own.

Special access: a task's assignee and its project's manager may read the task and its project,
change the task status and comment, even when the client belongs to someone else.

---

## 2. Menu (grouped by department)

| Group | Pages |
|---|---|
| (top, no heading) | Dashboard |
| Sales | Leads, Clients, Follow-ups |
| Operations | Projects, Tasks, Cases |
| Vendor management | Vendors, Invoices (client and vendor) |
| People | HR |
| Admin | Reports, Expenses, Team, Lists, Settings |

Plus: a **bell** (notifications), **global search** (Ctrl/⌘+K or `/`), the account page. Groups and
items are hidden when the user has no right to them. On phones the menu is one scrolling row
without headings.

Design: clean modern UI, Inter font, plain CSS with light and dark mode, cards, KPI tiles, badges,
tables that stack on phones, modal forms, toasts. Printable A4 pages for quotes, invoices, POs and
payslips (Print / Save as PDF).

---

## 3. Sales

### Leads and Clients (two separate pages, same record type `clients`)
- A **lead** has `lead_status` ≠ `converted`; a **client** has `converted`.
- Lead statuses: In pipeline, In contact, Contracted, Not interested, Lost, Client (converted).
- Fields: name, company, client type (LSP / Direct client), owner, lead source, company type,
  industry, class, company size, country, region, websites (several), LinkedIn, Facebook, X,
  email, phone, address, billing address, billing currency, notes.
- **Services and rates** (`client_language_pairs`): source → target language, service, unit,
  rate (4 decimals), currency. Same pair may have several services.
- **Contacts**: name, job title, email, mobile, office phone, country, LinkedIn, Skype/Teams,
  main contact flag.
- **Notes** (author/date; only the author or an admin deletes).
- **Payment methods** ("How they pay"): method, details, default flag.
- **Convert to client** button; a quote accepted for a lead converts it automatically.
- List pages: search (name, contact, email, website, languages, services), filters (status for
  leads, source, type), columns with services, owner, open quotes, project value; CSV export.
- **Duplicate warning** when adding: same name, email or website → shows who owns it; can still save.
- Detail page: key figures, details, rates, contacts, quotes, projects, invoices, documents,
  activity timeline.

### Quotes (replaced the old "deals" pipeline)
- Number `Q-YYYY-0001` (or typed; unique). Statuses: Draft, Sent, Negotiation, Accepted, Rejected.
  Shown as Expired when Sent/Negotiation and past "valid until".
- Fields: client, contact, title, issue date, valid until (default from settings, 30 days),
  currency, exchange rate to USD, tax %, terms (default from settings), internal notes.
- **Lines**: language pair, service, unit, volume, rate, amount. One-click lines from the client's
  agreed rates, and a project-management line.
- Board view (columns by status, drag or menu) and list view; CSV export.
- **Accept** → creates one project with the same lines/currency/contact (never twice) and converts
  a lead. **Reject** asks for a reason (editable list) and note; dashboard shows reasons for the
  last 12 months. **Copy** makes a new draft. **Reopen**. Print / PDF. Email to client.

### Activities and follow-ups
- Kinds: call, email, meeting, note, follow-up, plus automatic events (status changes, creations).
- Logged on clients, quotes, projects, vendors and invoices (Activity card / tab).
- A follow-up has a due time and an assignee; **Follow-ups** page lists open ones (overdue, today,
  upcoming); tick to complete.

---

## 4. Operations

### Projects
- Number (next number automatically, or typed), title, client, client contact (picked from the
  client's contacts or free text), project manager, status, PO number, industry, work type,
  start and due date + time + **time zone**, currency + exchange rate to USD, instructions.
- Statuses: New, In progress, On hold, Delivered, Completed, Cancelled. **Overdue** shown when the
  due moment has passed in the project's time zone and status is not delivered/completed/cancelled.
- Tabs: General, **Services** (lines: pair, service, unit, rate, volume, cost → totals in project
  currency and USD; vendor costs, **profit and margin**), **TM analysis**, **Tasks**,
  **Instructions**, **Notes**, **Activity**, Documents.
- Linked invoice number shows on the project.

### TM analysis
- A **TM scheme** is a list of match bands with the % paid for each (editable under Lists).
  Seeded "Standard": Context/101% 0, Repetitions 25, 100% 25, 95–99% 50, 85–94% 70, 75–84% 100,
  50–74% 100, No match 100; and "No discounts".
- Enter words per band → weighted words and total at a base rate, live. Several per project or task;
  option to add the result as a service line.

### Tasks
- Belong to a project. Fields: task type (Translation, Editing, MTPE, DTP…), title, language pair,
  work mode (**vendor/freelance** or **in-house**), assignee (team member) or vendor or free-text
  name, start and due date/time, status, work type, instructions, notes, rating (1–5 when done).
- Statuses: To do, In progress, On hold, Delivered (`done`), Cancelled. Overdue automatically.
- **Task lines** (`task_services`): kind vendor (rate × volume = cost), in-house (weighted to
  translation-equivalent words: words ÷ words-per-hour × 250; hours × 250), over quota (in-house
  paid on top of salary). Task cost = vendor + over-quota lines; feeds project profit.
- **Productivity** list (words per hour per service, editable): Translation 250, Back translation
  250, MTPE 500, Editing 750, Review 1000, Proofreading 1000, Translation + Editing 200,
  Transcription 150.
- Task page tabs: General, Services, TM analysis, Instructions, Comments (thread).
- **Tasks page** (all projects): quick filters overdue / due today, due filter (open, overdue,
  today, 7 days, done, all), assignee filter (anyone, mine, a member, external, unassigned),
  search, status menu and tick-to-deliver; CSV export.
- **Vendor PO** per task: printable, numbered `PO-<project_no>-<task id>`, can be emailed.

### Cases (quality / complaints)
- Number, title, category (editable list), priority (low, normal, high), status (open, completed),
  case date, due date, description, client action, internal action, reply, result; links to
  client, contacts, project, task, vendor; assignee. Notifications on assign / close / reopen.

---

## 5. Vendor management

### Vendors
- Freelancer or company. Statuses: Approved, Testing, Inactive.
- Fields: name, company, email, phones, country, native language, address, billing address,
  website, LinkedIn, currency, payment method, **payment details** (only with the payment right),
  notes.
- **Rates** per pair / service / unit (4 decimals). List filters by From/To language, service,
  status, type; shows pairs with rates, task count, average rating, last task.
- Vendor page: rating, tasks, total paid, contact details, rates, payment, task history, invoices.
- On a task, "A vendor from the vendor list": vendors with that pair listed first with their rate;
  picking one fills the rate and volume.

### Vendor offers and portal
- Offer a task to one or more vendors (rate, unit, volume, currency, message, reply-by time).
  Each vendor gets an email with a private **portal link** (no password; revocable).
- Offer statuses: pending, accepted, declined, approved, not selected, withdrawn.
- In the portal the vendor sees offers and jobs, accepts (optionally at another rate) or declines
  with a note, reads instructions, downloads source files and the PO, and **delivers files**.
- Staff are notified of replies and deliveries. **Confirm** one vendor → task assigned at the
  agreed rate, "Confirmed" email to that vendor, "Job filled" email to the others.

### Vendor accounts (new in the Laravel version; not in crm2)

Vendors get their **own login accounts**, separate from staff accounts. This replaces crm2's
password-free private links: in the rebuild, vendors reach the portal **only by signing in**.

**Two ways to create an account**
1. **Invitation.** On a vendor's page, staff click **Invite to portal**. The vendor gets an email
   with a one-time invitation link (valid 7 days). Opening it shows a short sign-up form: their
   name, the email (fixed, as invited), a password (twice), and acceptance of the portal terms /
   confidentiality notice. Submitting creates the account and signs them in.
   - Who can invite: the Super admin, and staff whose role has the new vendor right
     **portal** ("Invite vendors and manage their logins").
   - Staff can **resend** (a new link; older ones stop working) or **cancel** an invitation.
2. **Created by the Super admin.** On the vendor's page, **Create login**: name and email, then
   either "email them a link to set their password" (recommended) or a temporary password the
   vendor must change at first sign-in. Only the Super admin can create accounts directly.

**Rules**
- **Approved vendors only.** Invitations and logins created by the Super admin are only possible
  for vendors with status **Approved**. The buttons are disabled for Testing and Inactive vendors,
  with a note saying why.
- If a vendor's status changes from Approved to Testing or Inactive, their logins are
  **deactivated** and open invitations **cancelled** automatically (audited). Setting them back to
  Approved lets staff reactivate the logins; nothing is reactivated by itself.
- No self sign-up: the vendor sign-in page has no "create account" link. An account only exists
  through an invitation or the Super admin.
- Every login belongs to **one vendor record**. A company vendor (agency) may have several logins,
  one per person; a freelancer normally has one.
- An email address can't be both a staff account and a vendor account.
- Offering a task to an Approved vendor with no account sends an **invitation together with the
  offer**; the offer is waiting in the portal once they sign up.
- Testing vendors can't receive portal offers (they have no login). Test jobs for them are handled
  outside the portal, for example by email.

**Signing in and security**
- Separate sign-in page for vendors (for example `/vendor/login`), separate session guard: vendors
  can never open staff pages, and staff accounts can't sign in to the portal.
- Same protections as staff: hashed passwords, lockout after repeated failures, password reset
  by email, session timeout; optional two-factor authentication.
- Links in vendor emails (offers, confirmations, POs, reminders) open the sign-in page first if
  needed, then the right offer or job.

**What vendors can do in the portal**
- Offers: see, accept (optionally at another rate, with a note) or decline, before the reply-by time.
- Jobs: instructions, source files, PO (view and download), deliver files, see status.
- Their invoices and payment status.
- Profile: update their contact details; **payment/bank details** changes notify vendor managers
  and are recorded in the audit log. Languages, services and rates are read-only (staff manage them).
- Notifications under a bell in the portal, plus email copies (they can turn email copies off):
  new offer, confirmed / job filled, offer reply due soon, delivery due soon and overdue, files or
  instructions changed, PO issued, invoice paid.

**What staff see and do** (vendor page → Portal access)
- Status of each login: Invited (with expiry), Active, Deactivated; last sign-in.
- Resend or cancel invitations, send a password-reset email, deactivate or reactivate, delete a login.
- Every action is in the audit log; vendors' own actions (sign-in, accept, decline, deliver,
  profile changes) are logged too.

**Data (suggested)**
- `vendor_users`: id, vendor_id, name, email (unique), password, active, must_change_password,
  notify_email, last_login_at, created_by, timestamps.
- `vendor_invitations`: id, vendor_id, email, token_hash, expires_at, accepted_at, cancelled_at,
  invited_by, created_at.
- Laravel: a `vendor` auth guard with its own user provider; Laravel Notifications for vendor
  users (database + mail channels); password reset broker for vendors.

### Invoices (client and vendor, one page)
- Client invoice numbers `INV-YYYY-0001`, vendor `BILL-YYYY-0001` (or typed; unique).
- Build from un-invoiced **projects** (client) or **tasks** (vendor) of one currency; edit lines,
  add manual lines (negative rate = discount), tax %. A project/task can be on only one invoice.
- Statuses: Open, Overdue (automatic after due date), Paid (date + method), Cancelled (frees the
  lines). Reopen. Only admin deletes. A4 layout with company details and bank details; email.
- KPIs: outstanding, overdue, paid this year.

---

## 6. People and admin

### HR
- **Employees**: user link, name, job title, department, status (active, on leave, left),
  employment type (full time, part time, contractor, intern), work/personal email, phone, country,
  joining/leaving date, services, languages, bank details (payroll only), salary currency,
  supervisors (several).
- **Salaries** history (effective from, amount, currency, per month/hour).
- **Attendance**: present, remote, half day, absent, leave, sick, holiday; hours; month grid;
  "mark the rest present". Each person can check in themselves; "sick" notifies supervisors and HR.
- **Payroll**: generate draft payslips for a month (base + earnings − deductions lines = net),
  edit, print, mark paid; employee notified.
- Each user's account page shows their own attendance, payslips and expenses.

### Expenses
- Item, store, category (editable), date, amount, currency, exchange rate, employee, project,
  reimburse flag, receipts (documents). Statuses: Waiting for approval, Approved, Rejected, Paid.
  Approvers notified on submit; submitter notified on decision.

### Reports (date range, filters, totals, CSV, print)
Leads added, Leads converted, Quotes, Activities, Cases, Client invoices, Vendor invoices,
Expenses, PM production, Tasks, Vendor production.

### Dashboard
Open quotes, accepted this month, acceptance rate, quotes expiring in 14 days, rejection reasons,
project value by month (12 months, USD), top clients, per-salesperson table, sample-data banner.

### Lists (editable reference lists)
Lead sources, company types, industries, company classes, rejection reasons, case categories,
expense categories, languages, services (with default unit), price units, countries, currencies
(with code), regions, work types, payment methods, TM schemes, productivity, departments.

### Settings
- **Company details**: name, legal name, address, tax/VAT ID, email, phone, website, bank details,
  invoice payment terms (days), default tax %, invoice footer, quote validity days, quote terms.
- **Email (Amazon SES)**: region, access key, secret (stored encrypted), from address and name,
  send as the user, BCC the sender, signature, **Send test email**.
- **File storage**: local disk (outside the web root), Amazon S3 or Cloudflare R2 (bucket, region,
  endpoint, keys, prefix), max upload size, **Test storage**.
- **Vendor portal**: link lifetime; **CRM address** (used in all email links).
- **Roles** (matrix editor), **Audit log**, **Company documents**, **Reminders**.

### Documents
Upload to clients, projects, tasks, vendors, cases, expenses, employees or company documents.
Type, title; download checks permissions; storage driver as configured.

### Emails
Quotes, invoices and POs can be emailed (draft preview, to/cc, attachments as PDF HTML); every
email is logged (`emails`) with status and errors.

---

## 7. Notifications and reminders

**In-app notifications** (bell, with email copy if the user has it on): task assigned or changed,
made project manager, client/lead given to you, quote accepted, follow-up assigned, case
assigned/closed/reopened, vendor offer reply and delivery, expense added (approvers) and decided,
payslip ready, colleague off sick (supervisors + HR), record shared.

**Reminders** (each sent once, `reminders_sent`):

| What | When | To |
|---|---|---|
| Tasks | N hours before due (default 24) and when overdue | assignee + project manager |
| Projects | N hours before due (default 24) and when overdue | manager (or client owner) |
| Follow-ups | when due | assignee (or creator) |
| Quotes | N days before expiry (default 3, 0 = off) | client owner |
| Client invoices | day after due date, unpaid | creator + client owner |

Deadlines use the project's time zone; done/cancelled work skipped; only deadlines from the last
3 days count as newly overdue. Settings → Reminders: on/off per kind, lead times, last run, run now.
Runs from a scheduled job every 15 minutes (`cron.php`) and as a backup after requests (at most every
10 minutes). Email copies: at most 60 per run, notifications older than 24 h never emailed.

Not built in crm2: reminders to vendors (offer not answered, delivery due) and a warning to the
project manager when an offer's reply time passes with no acceptance. In the Laravel version these
go to vendor accounts (see "Vendor accounts").

---

## 8. Other behaviour
- **Global search**: clients, contacts, emails, websites, quote/project/PO/invoice numbers,
  vendors — only what the user may see.
- **CSV export** on every list, respecting current filters (opens in Excel).
- **Sample data**: marked `is_sample`; "Remove sample data" button (admin) deletes all of it.
- **Currencies**: each quote/project/invoice has its own currency and an exchange rate to USD for
  totals.
- Old purchases were migrated into completed projects (`purchases_archive` kept).

---

## 9. Data model (tables)

activities, attendance, audit_log, cases, case_contacts, clients, client_contacts,
client_language_pairs, client_notes, client_payment_methods, departments, documents, emails,
employees, employee_supervisors, expenses, invoices, invoice_lines, login_attempts, lookups,
notifications, password_resets, payslips, payslip_lines, productivity, projects, project_notes,
project_services, project_tasks, project_tm_analyses, purchases_archive, quotes, quote_lines,
record_shares, reminders_sent, roles, salaries, settings (key/value), task_comments, task_offers,
task_services, tm_schemes, users, vendors, vendor_portal_tokens, vendor_rates.

Exact columns: see `public_html/api/migrations/001`–`023`.

## 10. Don't carry over (leftovers in this code base)

These exist in crm2 only for history or compatibility. The Laravel rebuild should not copy them.

| Leftover in crm2 | Why it exists | In the rebuild |
|---|---|---|
| `project_tasks.vendor_unit`, `vendor_rate`, `vendor_volume` | Task pricing before task lines (`task_services`); the task form still uses them to create the first line | Price tasks only through task lines. Keep a cached task cost total if useful |
| `purchases_archive` table, `projects.legacy_purchase_id` | Old "purchases" converted into completed projects | Leave out (no old data to migrate) |
| `projects.client_contact` (free text) next to `contact_id` | Older projects kept their typed name | One contact link, plus an optional "other contact" name |
| `LEGACY_PERMS`, list-style role permissions, `users.role = 'sales'`, config `sales_see_all_clients` / `salesSeeAll` | Compatibility with roles from before the permission matrix | Only the matrix: one Super admin flag plus roles with scopes |
| CSS classes `deal`, `deal-meta`, `deal-foot`…; "deals" in comments | Naming from the removed deals pipeline | Name them after quotes |
| `projectRef` in `frontend/src/format.js` | Unused helper | Leave out |
| Password-free vendor portal links (`vendor_portal_tokens`) | No vendor accounts existed | Vendor accounts with sign-in (see "Vendor accounts") |
| 23 incremental SQL migrations, sample data inside migrations, `schema_migrations` | Each change was added on top of the last | One clean migration per table; sample data as seeders; Laravel's own migration table |
| Hand-written SES signing, S3 code, `cron.php` with an after-request backup run, custom CSRF/session code | No framework | Laravel Mail (SES), Storage, Scheduler + queue, built-in auth, CSRF and rate limiting |
| No automated tests in the repo | Tests were run outside the repo | Feature tests in the repo for permissions, totals, reminders and status rules |

## 11. Where things are in this repo
- API routes: `public_html/api/index.php`; logic: `public_html/api/lib/*.php`
  (permissions in `roles.php`, reminders in `reminders.php`, vendor portal in `portal.php`).
- Screens: `frontend/src/pages/*.jsx`, forms in `frontend/src/forms.jsx`, menu in `App.jsx`,
  styles in `frontend/src/styles.css`.
