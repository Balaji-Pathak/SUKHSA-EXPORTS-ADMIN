/**
 * Dispatch details of an OUT entry: which vehicle took the goods and who drove it. The form and the server use the
 * same checks. Vehicle number and driver's mobile are required, the rest is optional.
 */
export const ID_PROOFS = ["Aadhaar", "Driving licence", "Voter ID", "Other"] as const;
export type IdProof = (typeof ID_PROOFS)[number];

export interface Dispatch {
  /** "RJ14GB1234": capitals, no spaces */
  vehicleNo: string;
  /** 10 digits */
  driverMobile: string;
  driverName: string | null;
  idType: IdProof | null;
  /** Aadhaar: only the last 4 digits are ever kept */
  idNumber: string | null;
  /** Party the goods went to */
  sentTo: string | null;
}
export type DispatchForm = Record<keyof Dispatch, string>;
export const EMPTY_DISPATCH: DispatchForm = { vehicleNo: "", driverMobile: "", driverName: "", idType: "", idNumber: "", sentTo: "" };

const text = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
export const cleanVehicle = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** "+91 98290-12345" and "098290 12345" -> "9829012345" */
export const cleanMobile = (s: string) => {
  const d = s.replace(/\D/g, "");
  return d.length === 12 && d.startsWith("91") ? d.slice(2) : d.length === 11 && d.startsWith("0") ? d.slice(1) : d;
};

/** Tidy what was typed and say what is wrong with it, field by field (no errors = ready to save). */
export function readDispatch(f: Partial<Record<keyof Dispatch, string | null>>): { value: Dispatch; errors: Partial<Record<keyof Dispatch, string>> } {
  const errors: Partial<Record<keyof Dispatch, string>> = {};
  const vehicleNo = cleanVehicle(f.vehicleNo ?? "");
  if (!vehicleNo) errors.vehicleNo = "Enter the vehicle number";
  else if (vehicleNo.length < 5 || vehicleNo.length > 13 || !/[A-Z]/.test(vehicleNo) || !/\d/.test(vehicleNo)) errors.vehicleNo = "Check the vehicle number, e.g. RJ14GB1234";

  const driverMobile = cleanMobile(f.driverMobile ?? "");
  if (!driverMobile) errors.driverMobile = "Enter the driver's mobile number";
  else if (!/^[6-9]\d{9}$/.test(driverMobile)) errors.driverMobile = "Enter a 10-digit mobile number";

  const idType = ID_PROOFS.find((t) => t === f.idType) ?? null;
  if (f.idType && !idType) errors.idType = "Choose an ID proof from the list";
  let idNumber: string | null = text(f.idNumber).toUpperCase() || null;
  if (idNumber && !idType) errors.idType = "Choose which ID proof this is";
  if (idType && !idNumber) errors.idNumber = "Enter the ID number";
  else if (idType === "Aadhaar" && idNumber) {
    const d = idNumber.replace(/[\s-]/g, "");
    if (/^(\d{4}|\d{12})$/.test(d)) idNumber = d.slice(-4);
    else errors.idNumber = "Enter the last 4 digits of the Aadhaar";
  } else if (idNumber && (idNumber.length < (idType === "Other" ? 3 : 5) || idNumber.length > (idType === "Other" ? 40 : 25))) errors.idNumber = "Check the ID number";

  const short = (k: "driverName" | "sentTo", max: number) => {
    const v = text(f[k]);
    if (v.length > max) errors[k] = `At most ${max} letters`;
    return v || null;
  };
  return { value: { vehicleNo, driverMobile, driverName: short("driverName", 60), idType, idNumber, sentTo: short("sentTo", 100) }, errors };
}

/** "Driving licence RJ14 2015…" / "Aadhaar ending 1234" */
export const idProofText = (d: Pick<Dispatch, "idType" | "idNumber">) => (d.idType && d.idNumber ? (d.idType === "Aadhaar" ? `Aadhaar ending ${d.idNumber}` : d.idType === "Other" ? `ID: ${d.idNumber}` : `${d.idType} ${d.idNumber}`) : null);
