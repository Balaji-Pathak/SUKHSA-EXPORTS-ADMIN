"use client";

import { Truck } from "lucide-react";
import { field } from "@/components/ui/ui";
import { ID_PROOFS, readDispatch, type DispatchForm } from "@/lib/inventory/dispatch";

/**
 * Vehicle and driver of an OUT entry ("Dispatch details") or an IN entry ("Inward details": the same boxes, the party is
 * who it came from). `showErrors`: also point out empty required boxes (after Save was pressed).
 */
export function DispatchFields({ value, onChange, showErrors, inward = false }: { value: DispatchForm; onChange: (d: DispatchForm) => void; showErrors: boolean; inward?: boolean }) {
  const { errors } = readDispatch(value);
  const set = (k: keyof DispatchForm, v: string) => onChange({ ...value, [k]: v });

  const box = (k: keyof DispatchForm, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, required = false) => {
    const err = showErrors ? errors[k] : undefined;
    return (
      <label className="block">
        <span className={field.label}>
          {label} {required ? <span className="text-red-600">*</span> : <span className="font-normal text-ink-faint">(optional)</span>}
        </span>
        <input id={`dispatch-${k}`} value={value[k]} onChange={(e) => set(k, e.target.value)} autoComplete="off" aria-required={required} aria-invalid={!!err} className={`${field.input} ${err ? "border-red-500!" : ""}`} {...props} />
        {err && <span className="mt-1 block text-xs font-semibold text-red-600">{err}</span>}
      </label>
    );
  };
  const typeErr = showErrors ? errors.idType : undefined;
  const aadhaar = value.idType === "Aadhaar";

  return (
    <section className="rounded-2xl border border-line bg-surface-2/40 p-4" aria-label={inward ? "Inward details" : "Dispatch details"}>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-ink">
        <Truck className={`size-4 ${inward ? "-scale-x-100 text-brand" : "text-red-600"}`} /> {inward ? "Inward details" : "Dispatch details"}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {box("vehicleNo", "Vehicle number", { placeholder: "RJ14 GB 1234", maxLength: 20, autoCapitalize: "characters", className: `${field.input} uppercase placeholder:normal-case ${showErrors && errors.vehicleNo ? "border-red-500!" : ""}` }, true)}
        {box("driverMobile", "Driver mobile number", { placeholder: "10-digit number", type: "tel", inputMode: "tel", maxLength: 17 }, true)}
        {box("driverName", "Driver name", { maxLength: 60 })}
        <label className="block">
          <span className={field.label}>
            ID proof <span className="font-normal text-ink-faint">(optional)</span>
          </span>
          <select id="dispatch-idType" value={value.idType} onChange={(e) => onChange({ ...value, idType: e.target.value, idNumber: "" })} aria-invalid={!!typeErr} className={`${field.input} ${typeErr ? "border-red-500!" : ""}`}>
            <option value="">No ID proof</option>
            {ID_PROOFS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          {typeErr && <span className="mt-1 block text-xs font-semibold text-red-600">{typeErr}</span>}
        </label>
        {value.idType && box("idNumber", aadhaar ? "Last 4 digits of Aadhaar" : value.idType === "Other" ? "ID name and number" : `${value.idType} number`, aadhaar ? { placeholder: "1234", inputMode: "numeric", maxLength: 4 } : value.idType === "Other" ? { placeholder: "e.g. PAN ABCDE1234F", maxLength: 40 } : { maxLength: 25 }, true)}
        {box("sentTo", inward ? "Received from (Party name)" : "Sent to (Party name)", { maxLength: 100 })}
      </div>
    </section>
  );
}
