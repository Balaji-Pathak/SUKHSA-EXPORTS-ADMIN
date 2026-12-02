# One codebase, one deployment per company

The same code runs as two sites. Every push to `main` builds and deploys **both**.

| | Sukhsa Exports | Sarvottam |
|---|---|---|
| Site | admin.sukhsa.in | sarvottam-admin.sukhsa.in |
| Vercel project | existing project | new project, same GitHub repo, same `main` branch |
| `NEXT_PUBLIC_COMPANY_ID` | `sukhsa` (or not set) | `sarvottam` |
| `MONGODB_DB` | `sukhsa_central` | `sarvottam_central` |
| Database | same Atlas cluster, own database | same Atlas cluster, own database |
| Users, employees, rates, Sheets | own | own |

Company names and wording live in `src/lib/company.ts`. Everything secret is in each Vercel project's settings.

## Safety locks in the code
- **Database lock:** a site only opens databases that start with its company id (`sarvottam_…`). If `MONGODB_DB` and `NEXT_PUBLIC_COMPANY_ID` don't match, the site shows an error instead of opening the other company's data.
- **Required settings check:** if `MONGODB_URI`, `AUTH_SECRET`, `AUTH_GOOGLE_ID` or `AUTH_GOOGLE_SECRET` is missing, the site reports which one.
- **Sukhsa-only scripts:** the Firestore migration scripts (`migrate`, `central:build`, `central:lock`, `migrate:verify`, `migrate:inspect`) stop if the company isn't Sukhsa.

## Setting up Sarvottam (one time)

### 1. Atlas: database user for Sarvottam only
Atlas → Database & Network Access → Database Users → Add New Database User.
- Password authentication, a new strong password.
- Database User Privileges → **Specific Privileges** → `readWrite` on database `sarvottam_central` (add `readWrite` on `sarvottam_test` too if you use a test database for previews).
- Build its connection string from the existing one with this new user and password. That is Sarvottam's `MONGODB_URI`.

This user can't read or change Sukhsa's database, even by mistake.

### 2. Create the database and the CEO's account
On your computer, in `sukhsa-admin` (PowerShell), using Sarvottam's connection string:

```powershell
$env:MONGODB_URI="<Sarvottam connection string>"; $env:NEXT_PUBLIC_COMPANY_ID="sarvottam"; $env:MONGODB_DB="sarvottam_central"; $env:SUPER_ADMIN_EMAILS="<CEO gmail>"; npm run company:setup
```

It creates the collections and indexes and adds the CEO as Super Admin. Safe to run again. The CEO then adds Sarvottam's Admins and Supervisors from **Users & roles**, as on Sukhsa.

### 3. Vercel: new project
Add New → Project → import the **same** GitHub repo. Root Directory: `sukhsa-admin` (same as the Sukhsa project).

Environment variables (Production):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_COMPANY_ID` | `sarvottam` |
| `MONGODB_URI` | Sarvottam's connection string (step 1) |
| `MONGODB_DB` | `sarvottam_central` |
| `AUTH_SECRET` | a **new** random value (`npx auth secret`). Never reuse Sukhsa's. |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | same as Sukhsa's |
| `AUTH_URL` | `https://sarvottam-admin.sukhsa.in` (if Sukhsa's project sets `AUTH_URL`, set this too) |

Copy any other variable the Sukhsa project has, except the database name, `AUTH_SECRET` and the Firebase or migration ones.

The region comes from `vercel.json` (Mumbai, `bom1`). Then Settings → Domains → add `sarvottam-admin.sukhsa.in` and create the DNS record Vercel shows.

### 4. Google Cloud: allow the new address
Google Cloud Console → APIs & Services → Credentials → the OAuth client Sukhsa uses:
- Authorized JavaScript origins: add `https://sarvottam-admin.sukhsa.in`
- Authorized redirect URIs: add
  - `https://sarvottam-admin.sukhsa.in/api/auth/callback/google` (sign-in)
  - `https://sarvottam-admin.sukhsa.in/api/google/callback` (Google Sheets connection)

Also check OAuth consent screen → Publishing status is **In production**. In "Testing", Sheets connections expire every 7 days.

### 5. Google Sheets for Sarvottam
Sign in to the Sarvottam site → Sheets & Export → Connect Google account. Use a Google account that should own Sarvottam's sheets, ideally one that belongs to Sarvottam rather than the CEO's personal one. Sarvottam's sheets are created there, completely apart from Sukhsa's.

## Day-to-day
- **One change, both companies:** push to `main` and both projects build and deploy.
- **Testing first:** open a pull request. Vercel builds a preview of both sites. Point each project's **Preview** `MONGODB_DB` at a test database (`sukhsa_test`, `sarvottam_test`) so testing never changes real data.
- **A new setting:** add it to **both** Vercel projects.
- **Rollback:** each project can roll back on its own (Deployments → Instant Rollback).
- **CEO:** signs in once on each site with the same Gmail. The "Switch to …" link at the bottom of the menu opens the other company.
