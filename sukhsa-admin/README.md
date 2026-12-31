# Sukhsa – Central Admin & ERP

One Next.js app that runs two companies' admin panels and ERP, each with its own database:

| Company | Site | Database |
|---|---|---|
| Sukhsa Exports (chakki / flour mills) | admin.sukhsa.in | `sukhsa_central` |
| Sarvottam (stones) | ses-admin.sukhsa.in | `sarvottam_central` |

The company is chosen by `NEXT_PUBLIC_COMPANY_ID` (`sukhsa` or `sarvottam`). Features that only one company uses are
switched by flags in `src/lib/company.ts` (for example `stoneOrders`, `workManagement`, `productionCost`).
See [docs/MULTI-COMPANY.md](docs/MULTI-COMPANY.md).

**Stack:** Next.js 15 (App Router) · React 19 · MongoDB Atlas (official driver) · Auth.js v5 (Google for staff,
username + password for guards) · zod v4 · Tailwind CSS v4 · @dnd-kit (dashboard drag and drop) · hosted on Vercel.

## Run it locally

```powershell
npm install
copy .env.example .env.local     # then fill in the values
npm run dev                      # http://localhost:3000 (Google sign-in is set up for port 3000)
npm run dev:sarvottam            # the same app as Sarvottam
```

`/api/health` returns `{ "ok": true }` when the app and database are reachable.

> **Careful:** `.env.local` usually points at the **live** cluster. Anything saved on local is saved in the real data.
> Test risky changes on a throwaway database by setting `MONGODB_DB` to a new name (it must start with the company id).

### Environment
| Name | What |
|---|---|
| `MONGODB_URI` | Atlas connection string (company account) |
| `NEXT_PUBLIC_COMPANY_ID` | `sukhsa` (default) or `sarvottam` |
| `MONGODB_DB` | The company's central database. Must start with the company id, or the app refuses to start. |
| `SUPER_ADMIN_EMAILS` | Emails that get the CEO (`super_admin`) role |
| `MONGODB_MIRROR_DB`, `FIREBASE_*`, `MIGRATE_EXCLUDE` | Only for the old Firestore copy (see History) |

Never commit `.env.local`, `secrets/` or `migration-reports/`.

### Scripts
| Command | What |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | Rule tests: payroll, work progress, inventory, planning, dispatch, BOM |
| `npm run typecheck` | TypeScript check |
| `npm run central:schema` | Create or update collections, validators and indexes |
| `npm run company:setup` | Set up a new company's database |
| `npm run central:recalc` | Recalculate closed attendance with the current rules (skips submitted months) |
| `npm run payroll:month -- 2026-12` | Print one month's payroll summary |
| `npm run mongo:ping` | Check the database connection |

## Roles
| Role | Who | Home | Can do |
|---|---|---|---|
| `super_admin` | CEO | `/ceo` | Everything: approves payroll, Users & roles, **Page access** |
| `admin` | Accounts / office | `/admin` | HR, payroll (prepare and submit), orders, inventory, purchase, settings |
| `supervisor` | Floor lead (sub-admin) | `/supervisor` | Work allotment, attendance, orders, inventory, store; no pay data unless the CEO turns a page on |
| `guard` | Gate | `/gate` | Gate Desk only |

**Page access** (Settings › Page access, CEO only): every page can be switched on or off for Admin and Supervisor.
Rules are stored as differences from the defaults (`app_settings` › `page_access`) and checked in three places: the
menu, the middleware (`src/auth.config.ts`, Node.js runtime) and every API (`withAuth` in `src/lib/api/http.ts`).
A page turned on lifts the Supervisor to the Admin's level only, never to CEO-only data.

## What the app does

### HR Management
- **Gate Desk:** In / break / Out for each employee; Out calculates the day.
- **Employees:** profiles, teams, private details hidden from Supervisors.
- **Attendance:** Fill attendance (with PL, and Sarvottam's separate OT hours field), sheets per employee and month.
- **Leaves & Letters:** leave requests and balances; HR letters (offer, warning, salary certificate, relieving,
  experience, termination) as numbered PDFs; exits (resign / terminate → serving notice → left, full & final summary).
- **Payroll:** monthly payroll with PF / ESI / PL (switched in Settings), tea, advances and Theka.
  Draft → submit (Admin) → approve or send back (CEO) → paid. A submitted month keeps its numbers.
- **Sheets & Export:** Excel / CSV exports and imports.

**Payroll rules** (`src/lib/payroll.ts`, tested): 30-min break after 4.5 h; Mon–Sat ≥ 8 h net = 1 Present plus the extra
as H, under 8 h = all H; Sunday all H; OT hours are paid but never make a day Present or a PF day; PF / ESI day minimum
5.5 h (4 h from Dec 2026); net payable = max(0, total − Theka) × rate.

### Production
- **Work allotment** and **Theka** (contract work).
- **Daily Production** (Sukhsa): entries per department / operation / part, cycle times and efficiency;
  **Production Setup** to add, rename or hide parts.
- **Production cost** (Sarvottam).

### Orders
- Public order form (`/order-form`) and the staff order form, with **spares** and **replacements** (reason + photo).
- **Product models** (Sukhsa): save a chakki's specs as a named model; a model that differs gets its own name.
- Sarvottam stone orders: Type → Size → Variant, Jaam + Runner pairs, and automatic **weights** (per piece and total).
- Order page, order PDF and dispatch linked to stock.

### Products & Inventory
- Products, categories, **Product Master** (all pick lists: order choices, spare parts, reject reasons).
- Record stock (IN / OUT / rejected), movements, reorder list, no-movement list, store and tools.
- **BOM** (Sukhsa): 28 BOMs with parts, importable from the BOM sheet, linkable to Inventory products.

### Purchase
- Vendors, **RFQ** with side-by-side quote comparison, **Purchase Orders**.
- **Receive goods against a PO:** good and rejected qty per line, partial deliveries, Open → Partly → Fully received,
  cancel a receipt, close a PO, and "Add to Inventory" for typed items. Good qty goes into stock automatically.

### Dashboards and Settings
- **Overview** for CEO, Admin and Supervisor (no pay blocks for Supervisor), with **Customize**: drag, resize and hide
  blocks, saved per person (`dashboard_layouts`).
- **Settings** in tabs: Payroll & attendance switches and default times · Company (logo, address, GST, CIN) ·
  Lists & setup · Page access.
- **Notifications** (bell, checked every 15 s), **Activity log** of every change (`audit_log`).

## Code layout
| Folder | Role |
|---|---|
| `src/app/` | Pages (`admin`, `ceo`, `supervisor`, `gate`, `orders`, `inventory`, `purchase`, `store`, `order-form`…) |
| `src/app/api/v1/` | REST API (JSON). Every route uses `withAuth` with the roles allowed. |
| `src/lib/services/` | Business rules and database work, shared by pages and APIs |
| `src/lib/` | Pure rules and types (`payroll.ts`, `dashboard.ts`, `page-access.ts`, `schema.ts`, `company.ts`…) |
| `src/components/` | UI, grouped by area (`admin`, `hr`, `orders`, `inventory`, `purchase`, `overview`, `shell`, `ui`) |
| `scripts/` | One-off and maintenance scripts (schema, recalc, company setup, migration) |

**Rules followed everywhere**
- Every write is checked with zod and recorded in `audit_log` (who, when, before → after).
- Saved records keep what they saved: renaming a part, changing a weight or a setting never rewrites old orders,
  attendance or submitted payroll.
- Stock changes save all-or-nothing (a failed save never leaves stock half-updated).

## History
1. **Nov 2026:** copied the old Firestore app (attendance.sukhsa.in) into MongoDB (`firestore_mirror` → `sukhsa_central`)
   with `npm run migrate` and `npm run central:build`.
2. **28 Nov 2026:** `sukhsa_central` locked (`npm run central:lock`). MongoDB is the source of truth; Firestore is a
   read-only backup, and `central:build` refuses to overwrite the central database.
3. **Dec 2026:** Sarvottam added as a second company; orders, inventory, purchase, BOM, HR letters and dashboards built.
