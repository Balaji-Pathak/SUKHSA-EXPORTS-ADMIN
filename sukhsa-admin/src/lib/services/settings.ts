import "server-only";
import { COMPANY } from "@/lib/company";
import { cache } from "react";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS } from "@/lib/schema";
import type { Actor } from "@/lib/api/errors";
import { Binary } from "mongodb";
import { DEFAULT_CONFIG, DEFAULT_SETTINGS, LIST_INFO, LIST_KEYS, SETTING_INFO, SETTING_KEYS, type AppConfig, type AppSettings, type CompanyDetails } from "@/lib/settings";
import { ApiError } from "@/lib/api/errors";
import { TIME_RE } from "@/lib/dates";
import { logChange } from "./audit";

/** The Settings page switches: one document per company database. Missing values use the company defaults. */
interface SettingsDoc extends Partial<AppSettings>, Partial<Omit<AppConfig, "lists">> {
  _id: "app";
  lists?: Partial<AppConfig["lists"]>;
  updatedAt?: Date;
  updatedBy?: string;
}

async function col() {
  return (await getDb()).collection<SettingsDoc>(COLLECTIONS.appSettings);
}

const read = async (): Promise<AppSettings> => {
  const d = await (await col()).findOne({ _id: "app" });
  return Object.fromEntries(SETTING_KEYS.map((k) => [k, typeof d?.[k] === "boolean" ? d[k] : DEFAULT_SETTINGS[k]])) as unknown as AppSettings;
};

/** Current switches (read once per request). */
export const getSettings = cache(read);

export const settingsInput = z.object(Object.fromEntries(SETTING_KEYS.map((k) => [k, z.boolean().optional()])) as Record<keyof AppSettings, z.ZodOptional<z.ZodBoolean>>);

export async function saveSettings(input: z.infer<typeof settingsInput>, actor: Actor) {
  const before = await read();
  const set: Partial<AppSettings> = {};
  for (const k of SETTING_KEYS) if (typeof input[k] === "boolean" && input[k] !== before[k]) set[k] = input[k];
  if (!Object.keys(set).length) return before;
  await (await col()).updateOne({ _id: "app" }, { $set: { ...set, updatedAt: new Date(), updatedBy: actor.email } }, { upsert: true });
  const word = (v: boolean) => (v ? "On" : "Off");
  await logChange(actor, {
    action: "settings.update",
    entity: "settings",
    entityId: "app",
    changes: Object.fromEntries(Object.entries(set).map(([k, v]) => [SETTING_INFO[k as keyof AppSettings].label, { from: word(before[k as keyof AppSettings]), to: word(v as boolean) }])),
  });
  return { ...before, ...set };
}

// ---------- Lists, default times and company details ----------

const readConfig = async (): Promise<AppConfig> => {
  const d = await (await col()).findOne({ _id: "app" });
  const lists = Object.fromEntries(LIST_KEYS.map((k) => [k, Array.isArray(d?.lists?.[k]) ? d!.lists![k]! : DEFAULT_CONFIG.lists[k]])) as unknown as AppConfig["lists"];
  return {
    lists,
    defaultIn: d?.defaultIn ?? DEFAULT_CONFIG.defaultIn,
    defaultOut: d?.defaultOut ?? DEFAULT_CONFIG.defaultOut,
    company: { ...DEFAULT_CONFIG.company, ...(d?.company ?? {}) },
  };
};
/** Lists, Fill attendance default times and company details (read once per request). */
export const getConfig = cache(readConfig);

const listItems = (label: string) =>
  z
    .array(z.string().trim().min(1, `${label}: an empty item`).max(60, `${label}: at most 60 characters an item`))
    .max(60, `${label}: at most 60 items`)
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      for (const v of list) {
        const k = v.toLowerCase();
        if (seen.has(k)) ctx.addIssue({ code: "custom", message: `${label}: “${v}” is twice` });
        seen.add(k);
      }
    });
const line = (max: number) => z.string().trim().max(max).default("");
export const configInput = z.object({
  lists: z.object(Object.fromEntries(LIST_KEYS.map((k) => [k, listItems(LIST_INFO[k].label).optional()])) as Record<(typeof LIST_KEYS)[number], z.ZodOptional<ReturnType<typeof listItems>>>).optional(),
  defaultIn: z.string().regex(TIME_RE, "Default In: use HH:MM").optional(),
  defaultOut: z.string().regex(TIME_RE, "Default Out: use HH:MM").optional(),
  company: z
    .object({ address: z.array(z.string().trim().max(120, "An address line is too long")).max(4, "At most 4 address lines").transform((a) => a.filter(Boolean)), email: line(120), phone: line(40), cin: line(30), gst: line(20).transform((v) => v.toUpperCase()) })
    .optional(),
});

const show = (v: unknown) => (Array.isArray(v) ? v.join(", ") || "(empty)" : String(v ?? "") || "(empty)");
const COMPANY_LABEL: Record<keyof CompanyDetails, string> = { address: "Address", email: "Email", phone: "Phone", cin: "CIN", gst: "GST no." };

export async function saveConfig(input: z.infer<typeof configInput>, actor: Actor) {
  const before = await readConfig();
  const set: Record<string, unknown> = {};
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of LIST_KEYS) {
    const v = input.lists?.[k];
    if (!v) continue;
    if (k !== "stoneBrands" && k !== "rejectReasons" && !v.length) throw new ApiError(400, `${LIST_INFO[k].label}: keep at least one item`);
    if (v.join("\n") === before.lists[k].join("\n")) continue;
    set[`lists.${k}`] = v;
    changes[LIST_INFO[k].label] = { from: show(before.lists[k]), to: show(v) };
  }
  for (const k of ["defaultIn", "defaultOut"] as const) {
    if (input[k] && input[k] !== before[k]) {
      set[k] = input[k];
      changes[k === "defaultIn" ? "Default In" : "Default Out"] = { from: before[k], to: input[k] };
    }
  }
  if (input.company) {
    for (const k of Object.keys(COMPANY_LABEL) as (keyof CompanyDetails)[]) {
      if (show(input.company[k]) === show(before.company[k])) continue;
      set[`company.${k}`] = input.company[k];
      changes[COMPANY_LABEL[k]] = { from: show(before.company[k]), to: show(input.company[k]) };
    }
  }
  if (!Object.keys(set).length) return before;
  await (await col()).updateOne({ _id: "app" }, { $set: { ...set, updatedAt: new Date(), updatedBy: actor.email } }, { upsert: true });
  await logChange(actor, { action: "settings.update", entity: "settings", entityId: "app", changes });
  return readConfig();
}

// ---------- Logo (PNG, shrunk in the browser before upload) ----------

interface LogoDoc {
  _id: "logo";
  data: Binary;
  width: number;
  height: number;
  updatedAt: Date;
  updatedBy: string;
}
const logoCol = async () => (await getDb()).collection<LogoDoc>(COLLECTIONS.appSettings);
export const LOGO_MAX_BYTES = 1024 * 1024;

/** The uploaded logo, or null (the built-in one is used). */
export async function getLogo() {
  const d = await (await logoCol()).findOne({ _id: "logo" });
  return d ? { data: Buffer.from(d.data.buffer), width: d.width, height: d.height, updatedAt: d.updatedAt } : null;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Width and height from a PNG's header. */
function pngSize(b: Buffer) {
  if (b.length < 24 || PNG.some((x, i) => b[i] !== x)) throw new ApiError(400, "The logo must be a PNG image");
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

export async function saveLogo(bytes: Buffer, actor: Actor) {
  if (!bytes.length) throw new ApiError(400, "Choose an image");
  if (bytes.length > LOGO_MAX_BYTES) throw new ApiError(400, "The logo is too big (at most 1 MB)");
  const { width, height } = pngSize(bytes);
  if (!width || !height || width > 4000 || height > 4000) throw new ApiError(400, "The logo's size looks wrong");
  await (await logoCol()).updateOne({ _id: "logo" }, { $set: { data: new Binary(bytes), width, height, updatedAt: new Date(), updatedBy: actor.email } }, { upsert: true });
  await logChange(actor, { action: "settings.logo", entity: "settings", entityId: "logo", changes: { Logo: { from: null, to: `${width} × ${height} px` } } });
  return { width, height };
}

export async function removeLogo(actor: Actor) {
  const r = await (await logoCol()).deleteOne({ _id: "logo" });
  if (r.deletedCount) await logChange(actor, { action: "settings.logo_remove", entity: "settings", entityId: "logo", changes: { Logo: { from: "Uploaded", to: "Built-in" } } });
  return { ok: true };
}

/** Company name and address lines for PO / RFQ PDFs and delivery places. GST / phone are added as address lines when set. */
export async function companyInfo() {
  const { company } = await getConfig();
  const extra = [company.phone && `Phone: ${company.phone}`, company.gst && `GST: ${company.gst}`].filter(Boolean) as string[];
  return { name: COMPANY.name, address: [...company.address, ...extra], deliveryPlace: [COMPANY.name, ...company.address].join(", ") };
}
