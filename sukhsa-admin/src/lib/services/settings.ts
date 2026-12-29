import "server-only";
import { cache } from "react";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS } from "@/lib/schema";
import type { Actor } from "@/lib/api/errors";
import { DEFAULT_SETTINGS, SETTING_INFO, SETTING_KEYS, type AppSettings } from "@/lib/settings";
import { logChange } from "./audit";

/** The Settings page switches: one document per company database. Missing values use the company defaults. */
interface SettingsDoc extends Partial<AppSettings> {
  _id: "app";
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
