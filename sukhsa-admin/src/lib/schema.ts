/**
 * Central database (sukhsa_central) schema: collection names, document types,
 * MongoDB validators and indexes. Every ERP module links to employees by employeeId.
 */
import type { CreateIndexesOptions, Db, Document, IndexSpecification } from "mongodb";
import type { DayResult } from "./payroll";

export const COLLECTIONS = {
  employees: "employees",
  attendance: "attendance",
  monthlyTheka: "monthly_theka",
  users: "users",
  authSalts: "auth_salts",
  settings: "settings",
  auditLog: "audit_log",
  payrollRuns: "payroll_runs",
  appSettings: "app_settings",
  notifications: "notifications",
  workTasks: "work_tasks",
  orders: "orders",
  productModels: "product_models",
  /** Product Master: order-form choices added on top of the built-in lists */
  orderOptions: "order_options",
  /** Photos of faulty parts on order replacements (small JPEGs, shrunk in the browser) */
  orderPhotos: "order_photos",
  thekaOperations: "theka_operations",
  thekaEntries: "theka_entries",
  teaExpenses: "tea_expenses",
  teaExpenseLog: "tea_expense_log",
  advancePayments: "advance_payments",
  advancePaymentLog: "advance_payment_log",
  advanceCuts: "advance_cuts",
  plDays: "pl_days",
  productCategories: "product_categories",
  products: "products",
  stockMovements: "stock_movements",
  productionCosts: "production_costs",
  workLogs: "work_logs",
  /** Daily Production (Sukhsa): standard time per piece / ton of each job, for efficiency */
  cycleTimes: "cycle_times",
  workOptions: "work_options",
  tools: "tools",
  toolIssues: "tool_issues",
  vendors: "vendors",
  rfqs: "rfqs",
  purchaseOrders: "purchase_orders",
  /** HR › Leaves: leave requests, their approval and the yearly PL / SL balance (src/lib/leave.ts) */
  leaves: "leave_requests",
  /** HR › Leaves & Letters: resignations and terminations, and the letters issued (src/lib/hr/letters.ts) */
  exits: "employee_exits",
  hrLetters: "hr_letters",
  boms: "boms",
  /** Each person's own arrangement of the overview dashboard (src/lib/dashboard.ts) */
  dashboardLayouts: "dashboard_layouts",
} as const;

export interface DashboardLayoutDoc {
  _id?: import("mongodb").ObjectId;
  userId: string;
  board: "overview";
  items: import("@/lib/dashboard").LayoutItem[];
  updatedBy: string;
  updatedAt: Date;
}

// ---------- Products & Inventory (rules and fixed lists: src/lib/inventory/catalog.ts) ----------

/** A product category, e.g. "Raw Material", "Paint". Its type is the default for new products in it. */
export interface ProductCategory {
  _id?: import("mongodb").ObjectId;
  name: string;
  /** Upper-case name with single spaces: unique */
  nameKey: string;
  /** Its products keep a stock quantity (goods). false = services, charges and other non-inventory lines. */
  tracksStock: boolean;
  description?: string | null;
  active: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * A product or item. stockQty is changed only together with a stock movement (the movements are the record);
 * products in a category that keeps no stock (services, non-inventory) always have stockQty 0.
 */
export interface Product {
  _id?: import("mongodb").ObjectId;
  /** "PRD-0001": short, unique, never reused */
  code: string;
  name: string;
  /** Duplicate check: productKey(name), unique */
  nameKey: string;
  categoryId: import("mongodb").ObjectId;
  /** Copy of the category name for lists and search (kept in step when a category is renamed) */
  categoryName: string;
  /** Copy of the category's tracksStock (kept in step when the category changes) */
  tracksStock: boolean;
  /** null = no unit (only where COMPANY.productSizeWeight: Sarvottam) */
  uom: import("@/lib/inventory/catalog").Uom | null;
  /** Sarvottam only (COMPANY.productSizeWeight): size as written, e.g. "2615*50*2.5", and weight as a plain number */
  size?: string | null;
  weight?: number | null;
  /** Sale price per unit in ₹ (0 = not set yet) */
  salePrice: number;
  /** Stock-keeping products only, all optional (see StockLevels in inventory/catalog.ts): critical ≤ minimum ≤ maximum */
  minStock?: number | null;
  maxStock?: number | null;
  criticalStock?: number | null;
  /** Average days from ordering this product to receiving it */
  leadTimeDays?: number | null;
  stockQty: number;
  description?: string | null;
  active: boolean;
  source: "import" | "manual";
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * One entry in a product's stock history: IN, OUT or REJECTED. qty is always positive; stockEffect() in
 * inventory/catalog.ts says what it does to the available stock.
 * Product.stockQty is the running total: it changes in the same transaction as every entry (create, edit, cancel),
 * so the two always agree. Entries are never deleted: a wrong one is cancelled (voided) and stays in the history.
 */
export interface StockMovement {
  _id?: import("mongodb").ObjectId;
  productId: import("mongodb").ObjectId;
  /** Copies for lists (the product can be renamed later) */
  productCode: string;
  productName: string;
  uom: string;
  kind: import("@/lib/inventory/catalog").MovementKind;
  qty: number;
  /** Rejected only: defect from the supplier ("in") or in factory ("out") */
  direction?: import("@/lib/inventory/catalog").StockDirection;
  reason?: string;
  remarks?: string | null;
  /** Rejected only: the day it was rejected, YYYY-MM-DD (`at` is when it was recorded) */
  date?: string;
  /** OUT only: the vehicle and driver that took the goods (entries made before Dec 2026 have none) */
  dispatch?: import("@/lib/inventory/dispatch").Dispatch;
  /** OUT made from an order: which order, product line and send it belongs to */
  order?: { id: string; orderNo: string; itemId: string; dispatchId: string };
  /** IN / Rejected made by receiving goods on a Purchase Order: cancelled only from the PO */
  po?: { id: string; poNo: string; receiptId: string; receiptNo: number; itemId: string };
  at: Date;
  by: { id: string; email: string; name?: string | null; role: string };
  /** What it said before each edit, oldest first */
  revisions?: { kind: import("@/lib/inventory/catalog").MovementKind; qty: number; at: Date; by: { id: string; email: string; name?: string | null } }[];
  /** Cancelled: no longer counts, kept for the record */
  voided?: { at: Date; by: { id: string; email: string; name?: string | null }; reason: string | null } | null;
  updatedAt?: Date | null;
  updatedBy?: { id: string; email: string; name?: string | null } | null;
}

/**
 * A reusable product model (template), e.g. "14JT 3MM E" = Size + Plate + Variant.
 * Each spec holds its allowed values: one value = fixed; several = picked per order (e.g. Pulley 8" 2-1 H or L).
 * Never holds Quantity, Color or Brand: those are chosen for every order item.
 */
/** Product Master: one choice added to an order-form list (Plate, Shaft, Pulley, Brand, Variant, …). */
/** Production Setup: a department, operation or Chakki part added to Daily Production's lists. */
export interface WorkOptionDoc {
  _id?: import("mongodb").ObjectId;
  /** "hide": a built-in Chakki part taken off the list (old entries keep it) */
  kind: "department" | "operation" | "part" | "hide";
  department: string;
  value: string;
  /** Upper-case value: "hopper fit" and "Hopper Fit" are the same */
  key: string;
  parts?: boolean;
  createdBy: string;
  createdAt: Date;
}

export interface OrderOption {
  _id?: import("mongodb").ObjectId;
  field: string;
  value: string;
  /** Upper-case value, unique per field ("3 mm" and "3 MM" are the same choice) */
  key: string;
  /** Variants only: the name */
  label?: string | null;
  /** spareOption only: the spare part it belongs to ("tapa" or an added part's name). Its key is "<PART>|<VALUE>". */
  part?: string | null;
  createdBy: string;
  createdAt: Date;
}

export interface ProductModel {
  _id?: import("mongodb").ObjectId;
  /** "14JT 3MM E" (unique) */
  code: string;
  size: string;
  plate: string;
  /** "E" | "L" | "H" | "R" | "" */
  variant: string;
  /** BT models only: 40MM / 60MM (fixed part of the model) */
  glass?: string | null;
  specs: Record<"angle" | "khuta" | "pulley" | "stone" | "belt" | "shaft" | "handi" | "hoper", string[]>;
  /** Tapa options for this model (optional; any Tapa can still be chosen in the order). Missing on older models. */
  tapa?: string[];
  /** 3 Leg Mill / Fix Stone / Runner Stone models: their size in MM ("600 MM"), or none */
  millSize?: string | null;
  /** The name was typed when saving (not made from Size, Plate, Variant…): it is never renamed by itself */
  named?: boolean;
  note?: string | null;
  /** "sheet" = from the product sheet, "order" = saved from the order form, "manual" = added on the Models page */
  source: "sheet" | "order" | "manual";
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * A product order (from the vendor order form). One document per order; its products are an array,
 * so an order can have any number of products without extra columns or collections.
 */
export interface OrderItem {
  /** Short id, unique within the order (used to mark one product delivered). */
  id: string;
  size: string;
  /** E / L / H / R (or "" / missing) */
  variant?: string;
  /** Set when the product was picked from a saved model: its code at the time of ordering */
  modelCode?: string | null;
  /** Changes asked for on a chosen model (e.g. "B46 FENNER instead of B41 TIGER") */
  specialRequirements?: string | null;
  /** BT products only: 40MM / 60MM */
  glass?: string | null;
  /** Optional Tapa (chakki products); missing on older orders */
  tapa?: string | null;
  /** 3 Leg Mill / Fix Stone / Runner Stone: optional size in MM. These products have no plate or specs (saved as ""). */
  millSize?: string | null;
  quantity: number;
  plate: string;
  angle: string;
  color: string;
  khuta: string;
  pulley: string;
  belt: string;
  handi: string;
  brand: string;
  hoper: string;
  shaft: string;
  stone: string;
  /** "YYYY-MM-DD" */
  expectedDelivery: string;
  note: string;
  /** Loose parts wanted with this product (see SPARE_PARTS in orders/fields.ts) */
  spares?: import("@/lib/orders/fields").Spare[];
  /** Parts sent to replace faulty ones, with an optional reason and photo (see Replacement in orders/fields.ts) */
  replacements?: import("@/lib/orders/fields").Replacement[];
  /** Stone orders (Sarvottam, see orders/stone.ts): the inventory product, its name and category at the time of ordering, and the packing */
  productId?: string | null;
  /** A Jaam + Runner pair: the Runner stone (productId is the Jaam one). Each piece ordered = one of each. */
  pairProductId?: string | null;
  productName?: string | null;
  stoneType?: string | null;
  packing?: string | null;
  /** Stone orders: weight of one piece (a pair: Jaam + Runner) in kg when the line was saved. Missing on lines saved before weights (the product's weight now is shown). */
  weightEach?: number | null;
  /** Pieces (or pairs) sent so far. Delivered with less than the quantity sent = the rest was closed. */
  sent?: number;
  delivered: boolean;
  deliveredAt: Date | null;
  deliveredBy?: string | null;
}
/** A photo on an order's replacement line (the faulty part). Kept small: shrunk in the browser before upload. */
export interface OrderPhoto {
  _id: import("mongodb").ObjectId;
  data: import("mongodb").Binary;
  /** image/jpeg, image/png or image/webp */
  type: string;
  size: number;
  createdBy: { id: string; email: string };
  createdAt: Date;
}
/** One send against an order: the vehicle, and how many of each product went. */
export interface OrderDispatch {
  id: string;
  at: Date;
  by: { id: string; email: string; name?: string | null };
  dispatch: import("@/lib/inventory/dispatch").Dispatch;
  lines: { itemId: string; name: string; qty: number; undone?: { at: Date; by: { id: string; email: string; name?: string | null } } }[];
}
/** A staff member on an order: their name (or email), email and role when they acted. */
export interface OrderPerson {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface Order {
  _id?: import("mongodb").ObjectId;
  /** "ORD-0001" */
  orderNo: string;
  address: string;
  /** Optional ("" when not given) */
  email: string;
  items: OrderItem[];
  /** Goods sent so far, oldest first */
  dispatches?: OrderDispatch[];
  /** Earliest expected delivery among products not yet delivered (null when all are delivered). For sorting. */
  nextDelivery: string | null;
  /** "form" = the public order link; "panel" = entered by staff. */
  source: "form" | "panel";
  submittedBy: string | null;
  /** Who entered it in the panel (null: the vendor link, or an old order: see submittedBy). Shown as "Prepared by" on the PDF. */
  preparedBy?: OrderPerson | null;
  /**
   * Orders an Admin or the CEO enter are approved at once. Orders a Supervisor (or a vendor, through the link) enters wait
   * for an Admin or the CEO to approve them; they still work as normal meanwhile. Old orders have none (nothing to approve).
   */
  approval?: { status: "pending" | "approved"; by: OrderPerson | null; at: Date | null } | null;
  /** Hashed IP of a public submission (spam limit), never the IP itself. */
  ipHash?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Work allotment: a production plan. Any supervisor gives any employee work (type + quantity/details)
 * for a date, today or ahead. No times. The supervisor marks it done with a remark.
 */
export interface WorkTask {
  _id?: import("mongodb").ObjectId;
  employeeId: string;
  empCode: string;
  employeeName: string;
  supervisorId: string;
  supervisorName: string;
  /** The work in the supervisor's words, e.g. "Cutting Loha – 10 Pieces" */
  description?: string;
  /** Older records (before Work description): work type and quantity, shown together as the description */
  task?: string;
  quantity?: string | null;
  /** "YYYY-MM-DD" (India time) */
  date: string;
  status: "planned" | "done";
  doneAt: Date | null;
  remark: string | null;
  /** Allotted quantity in pieces (optional; needed to track partly done work) */
  totalPieces?: number | null;
  /** Pieces finished so far (0 when not started; equals totalPieces when done) */
  completedPieces?: number;
  /** Completion: not started, partly done, done. "done" always matches status "done". Older records: worked out. */
  progress?: WorkProgress;
  /** Every completion change, oldest first (kept on the record, never expires) */
  progressHistory?: WorkProgressEvent[];
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy?: string | null;
}

export type { WorkProgress } from "./work-progress";
import type { WorkProgress } from "./work-progress";

export interface WorkProgressEvent {
  at: Date;
  by: string;
  byName: string;
  progress: WorkProgress;
  completedPieces: number;
  totalPieces: number | null;
  remark: string | null;
}

/** One notification for one person (bell in the top bar). Removed automatically after 90 days. */
export interface Notification {
  _id?: import("mongodb").ObjectId;
  userId: string; // users._id of the recipient
  kind: string; // e.g. "payroll.submitted"
  title: string;
  body?: string | null;
  /** Where clicking it goes, e.g. "/admin/payroll?month=2026-10#notes" */
  link: string;
  actor?: string | null;
  createdAt: Date;
  readAt: Date | null;
}

/** One entry per change made through the panel: who, what, when, before/after. Removed automatically after 90 days. */
export interface AuditEntry {
  _id?: import("mongodb").ObjectId;
  at: Date;
  actor: { id: string; email: string; role: string };
  action: string; // e.g. "employee.update"
  entity: "employee" | "attendance" | "theka" | "tea" | "advance" | "user" | "payroll" | "guard" | "work" | "order" | "model" | "product" | "category" | "stock" | "production" | "worklog" | "tool" | "vendor" | "rfq" | "po" | "option" | "cycle" | "workoption" | "bom" | "settings" | "exit" | "letter";
  entityId: string;
  reason?: string;
  changes?: Record<string, { from: unknown; to: unknown }>;
}

/** A locked month can no longer have its attendance or Theka changed. */
/**
 * Monthly payroll approval (one document per month).
 *   draft -> submitted (Admin) -> approved (Super Admin) -> paid (Admin / Super Admin)
 *   submitted -> rejected (Super Admin sends back with a note) -> submitted again
 *   approved / paid -> draft (Super Admin reopens)
 * While submitted, approved or paid, that month's attendance and Theka are frozen.
 */
export type PayrollRunStatus = "draft" | "submitted" | "rejected" | "approved" | "paid";
export interface PayrollRunStamp {
  by: string;
  at: Date;
  total: number;
  employees: number;
}
/** A change the CEO asks for while reviewing a month. Accounts marks it done; resubmitting needs all done. */
export interface PayrollRemark {
  id: string;
  employeeId: string | null;
  empCode: string | null;
  employeeName: string | null;
  date: string | null; // YYYY-MM-DD within the month
  text: string;
  by: string;
  at: Date;
  status: "open" | "done";
  doneBy?: string | null;
  doneAt?: Date | null;
  reply?: string | null;
}

export interface PayrollRun {
  _id: string; // "YYYY-MM"
  status: PayrollRunStatus;
  submitted?: PayrollRunStamp | null;
  approved?: PayrollRunStamp | null;
  paid?: PayrollRunStamp | null;
  /** Latest note from the CEO (e.g. why it was sent back). */
  note?: string | null;
  /** CEO review notes: on the whole month, or on one employee (and optionally one date). */
  remarks?: PayrollRemark[];
  /** employeeId -> hourly rate, frozen when the month is submitted or approved. */
  rates?: Record<string, number> | null;
  /** employeeId -> monthly basic pay (PF / ESI), frozen together with the rates. */
  basics?: Record<string, number> | null;
  /** employeeId -> advance cut of the month, frozen with the rates (missing on months frozen before monthly cuts). */
  advances?: Record<string, number> | null;
  /**
   * Minimum net minutes a day needed to count for PF / ESI, frozen with the rates (240 = 4 h, 330 = the older 5.5 h).
   * Missing on a month frozen before that rule existed: those months keep counting every completed shift (0).
   */
  pfEsiMinMinutes?: number | null;
  /** PF / ESI / PL switches the month was frozen with (Settings page). Missing on months frozen before them: PF and ESI on, PL as the company default. */
  switches?: { pf: boolean; esi: boolean; pl: boolean } | null;
  events: { action: string; by: string; role: string; at: Date; note?: string | null; total?: number }[];
  updatedAt: Date;
}

export type EmployeeCategory = "permanent" | "temporary";
export type UserRole = "super_admin" | "admin" | "supervisor" | "guard";

/** Where a record came from, so it can always be traced back to the old system. */
export interface SourceRef {
  system: "firestore";
  collection: string;
  id: string;
  importedAt: Date;
}

export interface Employee {
  /** employeeId, e.g. "emp-1795517932086" (kept from the attendance app). */
  _id: string;
  empCode: string;
  name: string;
  department: string;
  category: EmployeeCategory;
  /** Original label, e.g. "Sukhsa Export Permanent". */
  companyCategory: string;
  hourlyRate: number;
  breakMinutes: number;
  /** Monthly basic pay (minimum wages) for PF / ESI. Permanent staff only; 0 or missing = no PF / ESI. */
  basicPay?: number;
  /** Shown on the PF & ESI statement. */
  fatherName?: string;
  /** Salary slip details (permanent staff, all optional). Never sent to supervisors. */
  payslip?: PayslipDetails;
  active: boolean;
  sheets?: { individualSheetId?: string; individualSheetUrl?: string };
  /** No longer used (teams were removed); old records may still carry it. */
  supervisorId?: string | null;
  createdAt: Date;
  updatedAt: Date;
  source?: SourceRef;
}

/** What the salary slip shows besides the payroll figures; "" = not known (printed as "-"). */
export interface PayslipDetails {
  /** PF Universal Account Number */
  uan: string;
  /** PF member ID, e.g. "RJRAJ00169310000010100" */
  pfNo: string;
  /** ESI insurance (IP) number */
  esiNo: string;
  /** Date of joining, "YYYY-MM-DD" */
  doj: string;
  pan: string;
  bankName: string;
  bankAccount: string;
  /** Bank branch IFSC code, e.g. "HDFC0008011" (older records may not have it) */
  ifsc?: string;
}

export interface AttendanceRecord {
  /** "<date>_<employeeId>", same id format as the attendance app: one record per employee per day. */
  _id: string;
  employeeId: string;
  empCode: string;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  inTime: string; // HH:MM
  outTime: string | null;
  /** Total Away time (Pause -> Resume) in seconds. */
  pausedSeconds: number;
  /** Overtime typed apart from In / Out (Fill attendance OT field), in minutes. Missing = none. */
  otMinutes?: number;
  /** "on_duty" while inside, then "completed" / "short_shift" (payroll status). "open" = manual entry without Out. */
  status: string;
  /** Gate Desk live timer state (spec §4.5). */
  startedAtMs?: number | null;
  isPaused?: boolean;
  pausedAtMs?: number | null;
  /** Computed with src/lib/payroll.ts. Null while the shift is still open. */
  calc: Omit<DayResult, "date"> | null;
  /** Values the old app stored, kept for comparison only. */
  legacy?: Record<string, unknown>;
  syncedToSheet: boolean;
  createdAt: Date;
  updatedAt: Date;
  source?: SourceRef;
}

/** A Theka (contract) operation with its per-piece rate, e.g. "GLASS" at ₹4.50 a piece. */
export interface ThekaOperation {
  _id?: import("mongodb").ObjectId;
  /** As written on the contract sheet, e.g. "LOADING UNLOADING" */
  name: string;
  /** Upper-case name with single spaces: unique */
  nameKey: string;
  /** ₹ per piece */
  rate: number;
  active: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy?: string;
}

/** One worker on a production cost entry: hours on this production x their hourly rate when it was saved. */
export interface ProductionWorker {
  employeeId: string;
  empCode: string;
  name: string;
  /** Dhalae operation (Main Operator, Tagadi pe, …); optional, null = not chosen */
  operation?: string | null;
  /** ₹ per hour, from the employee when the entry was saved (a later pay change doesn't alter it) */
  hourlyRate: number;
  hours: number;
  /** hours x hourlyRate, rounded to paise */
  cost: number;
}

/** One product made on a production cost entry. */
export interface ProductionItem {
  /** Product category, e.g. "BT", "JANTA" */
  category: string;
  /** Short name without Jaam / Runner, e.g. "18 BT Red", "18 Marshal Red 5x4" */
  label: string;
  part: "fix" | "runner" | "pair" | "piece";
  /** The inventory products made: Jaam and / or Runner (a pair has both); "piece" products use fixProductId */
  fixProductId: string | null;
  runnerProductId: string | null;
  quantity: number;
  /** kg per piece (per pair = Jaam + Runner), saved with the entry */
  unitWeight: number;
  /** quantity x unitWeight */
  totalWeight: number;
}

/** Theka work (saved on the Theka work page) counted in a production entry's cost: its amount as saved then. */
export interface ProductionTheka {
  /** theka_entries _id */
  entryId: string;
  employeeId: string;
  empCode: string;
  name: string;
  operationName: string;
  pieces: number;
  rate: number;
  /** pieces x rate */
  amount: number;
}

/**
 * Production cost (Sarvottam): the stones made on a day (one or more products), their weight (from the products'
 * weights), and the cost of the workers' hours. Cost per kg = total cost / total kg of all the products.
 * Entries saved before several products were allowed hold one product in the old top-level fields instead of
 * `items`; read them with productionItems().
 */
/** Store › Tools & Equipment: one kind of tool the factory owns (e.g. "Grinder 4 inch", 3 pieces). */
export interface Tool {
  _id?: import("mongodb").ObjectId;
  name: string;
  /** Upper-case name with single spaces: unique */
  nameKey: string;
  /** Optional short code painted on the tool, e.g. "GR-01" ("" when none) */
  code: string;
  /** Pieces the factory has now (lost pieces are taken off when returned as lost) */
  totalQty: number;
  note: string | null;
  active: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

// ---------- Purchase (CEO and Admin): vendors and Requests for Quotation (rules: src/lib/purchase/rfq.ts) ----------

/** A supplier the factory buys from. Its WhatsApp number is where RFQs are shared. */
export interface Vendor {
  _id?: import("mongodb").ObjectId;
  /** "VEN-0001": short, unique, never reused */
  code: string;
  name: string;
  /** Upper-case name with single spaces: unique */
  nameKey: string;
  contactPerson: string | null;
  /** WhatsApp / mobile number with the country code, digits only: "919876543210" */
  phone: string;
  email: string | null;
  gstin: string | null;
  address: string | null;
  city: string | null;
  /** What they supply, e.g. "Paint, thinner" */
  supplies: string | null;
  note: string | null;
  active: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

/** One line of an RFQ: an inventory product, or an item typed in (productId null). */
export interface RfqItem {
  /** Short id, unique within the RFQ (quotes keep their rates by it) */
  id: string;
  productId: string | null;
  productCode: string | null;
  name: string;
  /** Unit, e.g. "PCS", "KGS" */
  uom: string;
  quantity: number;
  /** Specification / make / grade the vendor must quote for */
  spec: string | null;
}

/** A vendor's reply, entered by us from their WhatsApp message or PDF. Rates are ₹ per unit, before GST. */
export interface RfqQuote {
  /** item id -> rate (null = the vendor didn't quote that item) */
  rates: Record<string, number | null>;
  /** GST % added on the rates and freight (0 when the rates already include it) */
  gstPercent: number;
  /** Freight / delivery charges in ₹ (0 = free delivery) */
  freight: number;
  /** Days from our order to delivery */
  deliveryDays: number | null;
  /** "YYYY-MM-DD" the quote is valid till */
  validTill: string | null;
  paymentTerms: string | null;
  note: string | null;
  /** "YYYY-MM-DD" the quote came in */
  receivedOn: string;
  enteredBy: string;
  enteredAt: Date;
}

export interface RfqVendor {
  vendorId: string;
  /** Copies from the vendor when added (kept in step on rename) */
  name: string;
  phone: string;
  /** Last time the RFQ was shared with this vendor, and how many times */
  sentAt: Date | null;
  sentBy: string | null;
  sentCount: number;
  quote: RfqQuote | null;
}

/**
 * A Request for Quotation: the items wanted, the vendors asked, their quotes and the vendor chosen.
 *   open -> awarded (one vendor chosen; can be undone) or cancelled (with a reason).
 */
export interface Rfq {
  _id?: import("mongodb").ObjectId;
  /** "RFQ-0001": from a counter, never reused */
  rfqNo: string;
  subject: string | null;
  /** "YYYY-MM-DD" RFQ date, quotes wanted by, and the goods wanted by */
  date: string;
  dueDate: string;
  deliveryBy: string | null;
  deliveryPlace: string;
  /** Our payment terms, printed on the RFQ */
  paymentTerms: string | null;
  /** Extra terms / instructions to vendors */
  terms: string | null;
  items: RfqItem[];
  /** Vendors asked (none is fine: a plain copy is shared with anyone) */
  vendors: RfqVendor[];
  /** The plain copy (no vendor named) was shared: how many times, last when and by whom */
  shared?: { count: number; at: Date; by: string } | null;
  status: "open" | "awarded" | "cancelled";
  award: { vendorId: string; name: string; total: number; note: string | null; by: string; at: Date } | null;
  cancelled: { reason: string | null; by: string; at: Date } | null;
  preparedBy: { id: string; name: string; email: string; role: string };
  createdAt: Date;
  updatedAt: Date;
}

/** A line of a Purchase Order: the RFQ item with the agreed rate (₹ per unit, before GST). */
export interface PoItem {
  id: string;
  productId: string | null;
  productCode: string | null;
  name: string;
  uom: string;
  quantity: number;
  rate: number;
  spec: string | null;
}

/**
 * A Purchase Order to the vendor chosen on an RFQ (rules: src/lib/purchase/po.ts). One active (issued) PO per RFQ.
 *   issued -> cancelled (with a reason)
 */
export interface PurchaseOrder {
  _id?: import("mongodb").ObjectId;
  /** "PO-0001": from a counter, never reused */
  poNo: string;
  /** The RFQ it was made from; a direct PO (no RFQ) has "direct:<poNo>" here, so the one-PO-per-RFQ rule never blocks it */
  rfqId: string;
  /** null = a direct PO, made without an RFQ */
  rfqNo: string | null;
  /** The vendor's details when the PO was made (printed on the PO); null = a direct PO with no vendor chosen yet */
  vendor: { vendorId: string; code: string | null; name: string; contactPerson: string | null; phone: string; email: string | null; gstin: string | null; address: string | null; city: string | null } | null;
  /** "YYYY-MM-DD" PO date and the goods wanted by */
  date: string;
  deliveryBy: string | null;
  deliveryPlace: string;
  paymentTerms: string | null;
  terms: string | null;
  items: PoItem[];
  gstPercent: number;
  freight: number;
  subtotal: number;
  gst: number;
  total: number;
  status: "issued" | "cancelled";
  /** Goods received against the PO, one per delivery (lib/purchase/receipts.ts). Old POs have none. */
  receipts?: import("@/lib/purchase/receipts").PoReceipt[];
  /** Kept in step with the receipts, for the lists: missing = open */
  receiving?: import("@/lib/purchase/receipts").ReceiveState;
  /** Closed: the vendor won't send the rest (can be reopened) */
  closed?: { reason: string | null; by: string; at: Date } | null;
  /** Goes up on every receipt change, so two people saving at the same moment can't both pass */
  receiptRev?: number | null;
  sentAt: Date | null;
  sentBy: string | null;
  sentCount: number;
  cancelled: { reason: string | null; by: string; at: Date } | null;
  preparedBy: { id: string; name: string; email: string; role: string };
  createdAt: Date;
  updatedAt: Date;
}

/** A tool given to an employee, and its return. Open (out with the employee) while `returned` is null. */
export interface ToolIssue {
  _id?: import("mongodb").ObjectId;
  toolId: string;
  toolName: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  qty: number;
  /** "YYYY-MM-DD" (India time) */
  date: string;
  /** What work it is for, e.g. "Welding 16 JT frames" */
  purpose: string;
  note: string | null;
  issuedBy: string;
  returned: { date: string; condition: "ok" | "damaged" | "lost"; note: string | null; by: string; at: Date } | null;
  createdAt: Date;
  updatedAt: Date;
}

/** One row of work on a Work Management entry (Sukhsa): one employee, one operation. */
export interface WorkRow {
  employeeId: string;
  empCode: string;
  name: string;
  /** Welding / Fitting: the operation · Colour: the colour · Spares: the spare part (Pulley, Shaft, ..., Other) */
  operation: string;
  /** Spares only: the spare part's option, e.g. '8" 2-1 L' (typed in for "Other") */
  spareItem: string | null;
  /** Colour and Fitting only: Chakki, Hopper, Handle, ... */
  chakkiPart: string | null;
  /** "JT", "BT" (null for Spares Loading / Unloading) */
  category: string | null;
  /** "14", "30" (null for Spares Loading / Unloading) */
  size: string | null;
  /** Normal or Theka work (missing on old rows = normal) */
  workType: "normal" | "theka";
  quantity: number;
  hours: number;
  /** ₹ per hour when saved (a later pay change doesn't alter it) */
  hourlyRate: number;
  /** hours x hourlyRate, rounded off to whole rupees (missing on rows saved before cost was added) */
  cost?: number;
  /** Assistants who helped on this work: the same work, their own hours, rate and cost (missing on older rows) */
  helpers?: WorkHelper[];
}
export interface WorkHelper {
  employeeId: string;
  empCode: string;
  name: string;
  hours: number;
  hourlyRate: number;
  /** hours x hourlyRate, rounded off to whole rupees */
  cost: number;
}

/** Work Management (Sukhsa): work done in one department on one day. */
export interface WorkLog {
  _id?: import("mongodb").ObjectId;
  date: string;
  month: string;
  /** welding, colour, fitting, spares, or a department added in Production Setup */
  department: string;
  rows: WorkRow[];
  totalQty: number;
  totalHours: number;
  /** All rows' cost, whole rupees */
  totalCost?: number;
  note: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy?: string;
}

/** Daily Production (Sukhsa): the standard time of one piece (or one ton) of a job. See src/lib/cycle-times.ts. */
export interface CycleTime {
  _id?: import("mongodb").ObjectId;
  department: string;
  /** "" = any (Colour: any colour) */
  operation: string;
  /** Chakki part or Spares option; "" = any */
  part: string;
  /** Only for this employee; null = everyone */
  employeeId: string | null;
  employeeName: string | null;
  seconds: number;
  per: "piece" | "ton";
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy?: string;
}

export interface ProductionCost {
  _id?: import("mongodb").ObjectId;
  /** "YYYY-MM-DD" production date, and its "YYYY-MM" */
  date: string;
  month: string;
  items?: ProductionItem[];
  /** Old single-product entries only */
  category?: string;
  label?: string;
  part?: ProductionItem["part"];
  fixProductId?: string | null;
  runnerProductId?: string | null;
  quantity?: number;
  unitWeight?: number;
  /** Sum of the products' weights */
  totalWeight: number;
  workers: ProductionWorker[];
  /** Theka work of that day picked for this production (already paid through payroll; counted here only as cost) */
  theka?: ProductionTheka[];
  /** Sum of the Theka amounts */
  thekaCost?: number;
  totalHours: number;
  /** Workers' cost + Theka cost */
  totalCost: number;
  /** totalCost / totalWeight (null when the weight is 0) */
  costPerKg: number | null;
  note: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy?: string | null;
}

/** The products of an entry (old single-product entries give one). */
export function productionItems(c: ProductionCost): ProductionItem[] {
  if (c.items?.length) return c.items;
  return [{ category: c.category ?? "", label: c.label ?? "", part: c.part ?? "piece", fixProductId: c.fixProductId ?? null, runnerProductId: c.runnerProductId ?? null, quantity: c.quantity ?? 0, unitWeight: c.unitWeight ?? 0, totalWeight: c.totalWeight }];
}

/**
 * Theka (contract) work done by an employee: pieces of one operation, on one day ("day" entry) or for a
 * whole month at once ("month" entry, date null). Contract pay = pieces x the rate saved on the entry.
 * The entry's hours are Theka hours: payroll takes them out of the hourly-paid hours (once, for the month).
 */
export interface ThekaEntry {
  _id?: import("mongodb").ObjectId;
  employeeId: string;
  empCode: string;
  employeeName: string;
  /** "YYYY-MM" */
  month: string;
  /** "YYYY-MM-DD" for a day entry, null for a whole-month entry */
  date: string | null;
  operationId: string;
  operationName: string;
  /** ₹ per piece when the entry was saved (a later rate change doesn't alter it) */
  rate: number;
  pieces: number;
  /** pieces x rate, rounded to paise */
  amount: number;
  /** Theka hours, in minutes */
  thekaMinutes: number;
  note: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
  updatedBy?: string | null;
}

/**
 * Tea taken by an employee in a month (one record per employee per month, so it can never be deducted twice).
 * Tea expense = cups x the rate saved on the record (a later rate change never alters a past month).
 * Payroll deducts it from the in-hand salary, as its own line next to PF and ESI.
 */
export interface TeaExpense {
  _id: string; // "<employeeId>_<YYYY-MM>"
  employeeId: string;
  empCode: string;
  employeeName: string;
  month: string;
  cups: number;
  /** ₹ per cup when saved */
  rate: number;
  /** cups x rate, rounded off to whole rupees */
  amount: number;
  note: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  updatedBy: string;
  updatedByName: string;
  updatedAt: Date;
}

/** Permanent record of every tea change (added, edited, deleted) for proof; never expires, unlike the activity log. */
export interface TeaExpenseLog {
  _id?: import("mongodb").ObjectId;
  month: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  action: "add" | "edit" | "delete";
  fromCups: number | null;
  toCups: number | null;
  rate: number;
  fromAmount: number | null;
  toAmount: number | null;
  note: string | null;
  by: string;
  byName: string;
  at: Date;
}

/**
 * Advance given to an employee in a month, whole rupees (one record per employee per month; a second advance in the
 * same month is added to it). Payroll cuts `monthlyCut` a month from the in-hand salary until nothing is due.
 * Records saved before monthly cuts existed have no monthlyCut: the whole amount is cut in its own month, as before.
 */
export interface AdvancePayment {
  _id: string; // "<employeeId>_<YYYY-MM>"
  employeeId: string;
  empCode: string;
  employeeName: string;
  month: string;
  /** Advance given in this month */
  amount: number;
  /** Cut from each month's salary from this month on, until the advance is repaid (missing = the whole amount) */
  monthlyCut?: number;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  updatedBy: string;
  updatedByName: string;
  updatedAt: Date;
}

/** A month's advance cut chosen by Admin / Super Admin instead of the usual monthly cut (0 = skip this month). */
export interface AdvanceCut {
  _id: string; // "<employeeId>_<YYYY-MM>"
  employeeId: string;
  month: string;
  amount: number;
  updatedBy: string;
  updatedByName: string;
  updatedAt: Date;
}

/**
 * A leave request (HR › Leaves). Supervisor, Admin or the CEO enters it; Admin or the CEO approves or rejects it.
 * days = the working days it covers (no Sundays). paidDays come off the PL / SL balance of the year; unpaidDays are
 * absent days (not paid). Only pending and approved requests count against the balance.
 */
/** One part in a BOM's sub-BOM list (Channel Leg, Angle, Rivet…) */
export interface BomPart {
  /** Short id inside the BOM */
  id: string;
  name: string;
  size: string | null;
  /** Qty per piece (per chakki) */
  qty: number | null;
  /** Weight in kg, as written in the BOM sheet */
  weight: number | null;
  /** old = an earlier version (kept on record, not counted) */
  status: "active" | "old";
  note: string | null;
  /** Linked Inventory product (Raw Material / bought part), for stock and buying later */
  productId: string | null;
}

/** Bill of Materials: a main part of the chakki (Frame, Faba, Tapa, Hopper…) and the parts it is made of. */
export interface Bom {
  _id?: import("mongodb").ObjectId;
  /** "BOM-001": short, unique, never reused */
  code: string;
  /** Sr.No. in the BOM sheet: the order BOMs are listed in */
  no: number | null;
  name: string;
  /** bomKey(name): duplicate check, unique */
  nameKey: string;
  note: string | null;
  /** Linked Inventory product for the ready main part (Semi-Finished), e.g. a ready Hopper */
  productId: string | null;
  parts: BomPart[];
  source: "import" | "manual";
  createdBy: string;
  createdAt: Date;
  updatedBy: string;
  updatedAt: Date;
}

export interface LeaveRequest {
  _id?: import("mongodb").ObjectId;
  /** e.g. "LV-0001" */
  leaveNo: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  department: string;
  type: import("@/lib/leave").LeaveType;
  from: string;
  to: string;
  halfDay: boolean;
  /** Calendar year of the leave (from and to are in the same year) */
  year: number;
  /** Working days covered, "YYYY-MM-DD" */
  days: string[];
  /** Months the days fall in, "YYYY-MM" (for month filters) */
  months: string[];
  totalDays: number;
  paidDays: number;
  unpaidDays: number;
  reason: string;
  status: import("@/lib/leave").LeaveStatus;
  createdById: string;
  createdBy: string;
  createdByName: string;
  createdByRole: string;
  createdAt: Date;
  decidedBy?: string | null;
  decidedByName?: string | null;
  decidedAt?: Date | null;
  /** Why it was rejected or cancelled */
  decisionNote?: string | null;
  updatedAt: Date;
}

/** A paid leave (PL) or holiday day of a permanent employee (Sarvottam): paid one day of minimum wages, no hours. */
export interface PlDay {
  _id: string; // "<date>_<employeeId>"
  employeeId: string;
  empCode: string;
  date: string;
  month: string;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
}

/** Permanent record of every advance change (added, edited, deleted) for proof. */
export interface AdvancePaymentLog {
  _id?: import("mongodb").ObjectId;
  month: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  action: "add" | "edit" | "delete";
  fromAmount: number | null;
  toAmount: number | null;
  /** What changed: the advance given (default) or one month's cut chosen by an admin */
  kind?: "given" | "cut";
  /** Monthly cut before and after (advance given only) */
  fromCut?: number | null;
  toCut?: number | null;
  by: string;
  byName: string;
  at: Date;
}

export interface MonthlyTheka {
  _id: string; // "<employeeId>_<YYYY-MM>"
  employeeId: string;
  month: string;
  thekaMinutes: number;
  updatedAt: Date;
}

export interface User {
  _id: string; // "admin:<email>" or "guard:<username>"
  role: UserRole;
  displayName?: string;
  email?: string; // admins sign in with Google
  username?: string; // guards sign in with username + password
  passwordHash?: string; // PBKDF2-SHA256 (100k, salt "gatelog:<saltHex>"), same as the attendance app
  passwordSalt?: string; // hex; older guards keep theirs in auth_salts (_id = username)
  failedLogins?: number;
  lockedUntil?: Date | null;
  lastLoginAt?: Date;
  active: boolean;
  addedBy?: string;
  createdAt: Date;
  updatedAt: Date;
  source?: SourceRef;
}

const str = { bsonType: "string" };
const num = { bsonType: ["int", "long", "double", "decimal"] };
const date = { bsonType: "date" };

/** Validators reject malformed writes from any future API or script. */
export const VALIDATORS: Record<string, Document> = {
  [COLLECTIONS.employees]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["_id", "empCode", "name", "category", "hourlyRate", "breakMinutes", "active", "createdAt", "updatedAt"],
      properties: {
        _id: str,
        empCode: { bsonType: "string", minLength: 1 },
        name: { bsonType: "string", minLength: 1 },
        department: str,
        category: { enum: ["permanent", "temporary"] },
        hourlyRate: { ...num, minimum: 0 },
        breakMinutes: { ...num, minimum: 0 },
        basicPay: { ...num, minimum: 0 },
        fatherName: str,
        active: { bsonType: "bool" },
        createdAt: date,
        updatedAt: date,
      },
    },
  },
  [COLLECTIONS.attendance]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["_id", "employeeId", "date", "month", "inTime", "createdAt", "updatedAt"],
      properties: {
        employeeId: str,
        date: { bsonType: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        month: { bsonType: "string", pattern: "^\\d{4}-\\d{2}$" },
        inTime: { bsonType: "string", pattern: "^\\d{1,2}:\\d{2}$" },
        outTime: { bsonType: ["string", "null"] },
        pausedSeconds: { ...num, minimum: 0 },
      },
    },
  },
  [COLLECTIONS.monthlyTheka]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["employeeId", "month", "thekaMinutes"],
      properties: {
        employeeId: str,
        month: { bsonType: "string", pattern: "^\\d{4}-\\d{2}$" },
        thekaMinutes: { ...num, minimum: 0 },
      },
    },
  },
  [COLLECTIONS.users]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["_id", "role", "active", "createdAt", "updatedAt"],
      properties: {
        role: { enum: ["super_admin", "admin", "supervisor", "guard"] },
        email: str,
        username: str,
        active: { bsonType: "bool" },
      },
    },
  },
};

export const INDEXES: Record<string, [IndexSpecification, CreateIndexesOptions][]> = {
  // One open exit (serving notice or left) per employee
  [COLLECTIONS.exits]: [
    [{ exitNo: 1 }, { unique: true, name: "exit_no" }],
    [{ employeeId: 1 }, { unique: true, name: "one_open_exit", partialFilterExpression: { open: true } }],
    [{ status: 1, lastDay: 1 }, { name: "status_last_day" }],
  ],
  [COLLECTIONS.hrLetters]: [
    [{ letterNo: 1 }, { unique: true, name: "letter_no" }],
    [{ employeeId: 1, createdAt: -1 }, { name: "by_employee" }],
  ],
  [COLLECTIONS.notifications]: [
    [{ userId: 1, createdAt: -1 }, { name: "inbox" }],
    [{ userId: 1, readAt: 1 }, { name: "unread" }],
    [{ createdAt: 1 }, { name: "expire_90d", expireAfterSeconds: 60 * 60 * 24 * 90 }],
  ],
  [COLLECTIONS.productCategories]: [[{ nameKey: 1 }, { unique: true, name: "name_unique" }]],
  [COLLECTIONS.products]: [
    [{ nameKey: 1 }, { unique: true, name: "name_unique" }],
    [{ code: 1 }, { unique: true, name: "code_unique" }],
    [{ categoryId: 1, active: 1, name: 1 }, { name: "category_list" }],
    [{ tracksStock: 1, active: 1, name: 1 }, { name: "stock_list" }],
  ],
  [COLLECTIONS.stockMovements]: [
    [{ productId: 1, at: -1 }, { name: "product_history" }],
    [{ at: -1 }, { name: "recent" }],
    [{ kind: 1, at: -1 }, { name: "kind_recent" }],
    [{ "by.id": 1, at: -1 }, { name: "by_person" }],
  ],
  [COLLECTIONS.orderOptions]: [[{ field: 1, key: 1 }, { unique: true, name: "field_key_unique" }]],
  [COLLECTIONS.cycleTimes]: [[{ department: 1, operation: 1, part: 1, employeeId: 1 }, { unique: true, name: "job_unique" }]],
  [COLLECTIONS.workOptions]: [[{ kind: 1, department: 1, key: 1 }, { unique: true, name: "option_unique" }]],
  [COLLECTIONS.productModels]: [[{ code: 1 }, { unique: true, name: "code_unique" }], [{ size: 1, plate: 1 }, { name: "size_plate" }]],
  [COLLECTIONS.orders]: [
    [{ orderNo: 1 }, { unique: true, name: "orderNo_unique" }],
    [{ createdAt: -1 }, { name: "recent" }],
    [{ nextDelivery: 1 }, { name: "next_delivery" }],
    [{ ipHash: 1, createdAt: -1 }, { name: "spam_limit", partialFilterExpression: { ipHash: { $type: "string" } } }],
  ],
  [COLLECTIONS.workTasks]: [
    [{ date: 1, employeeId: 1 }, { name: "date_employee" }],
    [{ employeeId: 1, date: -1 }, { name: "employee_date" }],
    [{ supervisorId: 1, date: -1 }, { name: "supervisor_day" }],
  ],
  [COLLECTIONS.auditLog]: [
    [{ entity: 1, entityId: 1, at: -1 }, { name: "entity_history" }],
    [{ at: -1 }, { name: "recent" }],
    // Activity older than 90 days is removed automatically (AUDIT_RETENTION_DAYS in services/audit.ts).
    [{ at: 1 }, { name: "expire_90d", expireAfterSeconds: 60 * 60 * 24 * 90 }],
  ],
  [COLLECTIONS.employees]: [
    // Spec §4.2: a code may be reused only if its previous owner is inactive.
    [{ empCode: 1 }, { unique: true, name: "empCode_unique_active", partialFilterExpression: { active: true } }],
    [{ empCode: 1, active: 1 }, { name: "empCode_lookup" }],
    [{ active: 1, category: 1 }, { name: "active_category" }],
  ],
  [COLLECTIONS.attendance]: [
    [{ employeeId: 1, date: 1 }, { unique: true, name: "employee_date_unique" }],
    [{ month: 1, employeeId: 1 }, { name: "month_employee" }],
    [{ date: 1 }, { name: "date" }],
  ],
  [COLLECTIONS.monthlyTheka]: [[{ employeeId: 1, month: 1 }, { unique: true, name: "employee_month_unique" }]],
  [COLLECTIONS.thekaOperations]: [[{ nameKey: 1 }, { unique: true, name: "name_unique" }]],
  [COLLECTIONS.teaExpenses]: [
    [{ employeeId: 1, month: 1 }, { unique: true, name: "employee_month_unique" }],
    [{ month: 1 }, { name: "month" }],
  ],
  [COLLECTIONS.teaExpenseLog]: [[{ month: 1, at: 1 }, { name: "month_at" }]],
  [COLLECTIONS.advancePayments]: [
    [{ employeeId: 1, month: 1 }, { unique: true, name: "employee_month_unique" }],
    [{ month: 1 }, { name: "month" }],
  ],
  [COLLECTIONS.advancePaymentLog]: [[{ month: 1, at: 1 }, { name: "month_at" }]],
  [COLLECTIONS.advanceCuts]: [[{ month: 1 }, { name: "month" }]],
  [COLLECTIONS.plDays]: [
    [{ month: 1 }, { name: "month" }],
    [{ employeeId: 1, date: 1 }, { unique: true, name: "employee_date_unique" }],
  ],
  [COLLECTIONS.productionCosts]: [
    [{ month: 1, date: -1 }, { name: "month_date" }],
    [{ "workers.employeeId": 1 }, { name: "worker" }],
  ],
  [COLLECTIONS.tools]: [[{ nameKey: 1 }, { unique: true, name: "name_unique" }]],
  [COLLECTIONS.vendors]: [
    [{ nameKey: 1 }, { unique: true, name: "name_unique" }],
    [{ code: 1 }, { unique: true, name: "code_unique" }],
  ],
  [COLLECTIONS.rfqs]: [
    [{ rfqNo: 1 }, { unique: true, name: "rfqno_unique" }],
    [{ status: 1, date: -1 }, { name: "status_date" }],
    [{ "vendors.vendorId": 1 }, { name: "vendor" }],
  ],
  [COLLECTIONS.purchaseOrders]: [
    [{ poNo: 1 }, { unique: true, name: "pono_unique" }],
    // One issued PO per RFQ
    [{ rfqId: 1 }, { unique: true, name: "one_issued_per_rfq", partialFilterExpression: { status: "issued" } }],
    [{ status: 1, date: -1 }, { name: "status_date" }],
    [{ "vendor.vendorId": 1, date: -1 }, { name: "vendor" }],
  ],
  [COLLECTIONS.boms]: [
    [{ code: 1 }, { name: "bom_code", unique: true }],
    [{ nameKey: 1 }, { name: "bom_name", unique: true }],
    [{ no: 1, name: 1 }, { name: "bom_order" }],
    [{ "parts.productId": 1 }, { name: "bom_part_product" }],
  ],
  [COLLECTIONS.leaves]: [
    [{ leaveNo: 1 }, { name: "leave_no", unique: true }],
    [{ status: 1, from: -1 }, { name: "by_status" }],
    [{ employeeId: 1, year: 1, status: 1 }, { name: "balance" }],
    [{ employeeId: 1, days: 1 }, { name: "employee_days" }],
    [{ months: 1 }, { name: "by_month" }],
  ],
  [COLLECTIONS.toolIssues]: [
    [{ returned: 1, date: -1 }, { name: "open_first" }],
    [{ toolId: 1, date: -1 }, { name: "by_tool" }],
    [{ employeeId: 1, date: -1 }, { name: "by_employee" }],
  ],
  [COLLECTIONS.workLogs]: [
    [{ month: 1, date: -1 }, { name: "month_date" }],
    [{ "rows.employeeId": 1 }, { name: "employee" }],
  ],
  [COLLECTIONS.thekaEntries]: [
    [{ month: 1, employeeId: 1 }, { name: "month_employee" }],
    [{ employeeId: 1, date: 1 }, { name: "employee_date" }],
    [{ operationId: 1 }, { name: "operation" }],
  ],
  [COLLECTIONS.users]: [
    [{ email: 1 }, { unique: true, name: "email_unique", partialFilterExpression: { email: { $type: "string" } } }],
    [{ username: 1 }, { unique: true, name: "username_unique", partialFilterExpression: { username: { $type: "string" } } }],
    [{ role: 1 }, { name: "role" }],
  ],
};

/** Indexes replaced by newer rules; removed by ensureSchema. */
const OBSOLETE_INDEXES: Record<string, string[]> = {
  [COLLECTIONS.employees]: ["empCode_unique", "supervisor_team"],
  // work allotment used to have start times and timers
  [COLLECTIONS.workTasks]: ["one_running_task", "employee_history", "day"],
};

/** Create collections (with validators) and indexes. Safe to run repeatedly. */
export async function ensureSchema(db: Db): Promise<void> {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  for (const [name, idx] of Object.entries(OBSOLETE_INDEXES)) {
    if (!existing.has(name)) continue;
    const have = new Set((await db.collection(name).indexes()).map((i) => i.name));
    for (const n of idx) if (have.has(n)) await db.collection(name).dropIndex(n);
  }
  for (const name of Object.values(COLLECTIONS)) {
    const validator = VALIDATORS[name];
    if (!existing.has(name)) {
      await db.createCollection(name, validator ? { validator, validationLevel: "strict", validationAction: "error" } : {});
    } else if (validator) {
      await db.command({ collMod: name, validator, validationLevel: "strict", validationAction: "error" });
    }
    for (const [spec, opts] of INDEXES[name] ?? []) {
      await db.collection(name).createIndex(spec, opts);
    }
  }
}

/** A resignation or termination (HR › Leaves & Letters › Exits). */
export interface EmployeeExit {
  _id?: import("mongodb").ObjectId;
  /** e.g. "EX-0001" */
  exitNo: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  department: string;
  type: import("@/lib/hr/letters").ExitType;
  /** Resignation given / termination notice, "YYYY-MM-DD" */
  noticeDate: string;
  noticeDays: number;
  lastDay: string;
  reason: string | null;
  status: import("@/lib/hr/letters").ExitStatus;
  /** true while serving or left (one per employee); false once withdrawn / undone */
  open: boolean;
  leftAt?: Date | null;
  /** Withdrawn (resignation taken back) or undone (a Left exit entered by mistake) */
  closed?: { how: "withdrawn" | "undone"; note: string | null; by: string; at: Date } | null;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

/** A letter issued to an employee (HR › Leaves & Letters › Letters). Its text is saved as issued. */
export interface HrLetter {
  _id?: import("mongodb").ObjectId;
  /** e.g. "HR-0001" */
  letterNo: string;
  type: import("@/lib/hr/letters").LetterType;
  employeeId: string;
  empCode: string;
  employeeName: string;
  /** Letter date, "YYYY-MM-DD" */
  date: string;
  exitId: string | null;
  /** What was typed in the form */
  inputs: Record<string, unknown>;
  text: import("@/lib/hr/letters").LetterText;
  cancelled?: { reason: string; by: string; at: Date } | null;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
}
