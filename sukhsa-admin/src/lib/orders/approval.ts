/**
 * Order approval (shared by the server, the order pages and the PDF).
 *   An order an Admin or the CEO enters is approved at once (they prepared and approved it).
 *   An order a Supervisor enters, or a vendor sends through the order link, waits for an Admin or the CEO to approve it.
 *   It still works as normal meanwhile (stock can go out against it); only the PDF's "Approved by" stays empty.
 *   Old orders (from before approval) have no approval at all: nothing to approve.
 */
export const APPROVER_ROLES: string[] = ["super_admin", "admin"];

export const ROLE_LABEL: Record<string, string> = { super_admin: "Super Admin", admin: "Admin", supervisor: "Supervisor" };

type Person = { name: string; role: string } | null | undefined;

/** "Ramesh (Supervisor)" */
export const personLabel = (p: Person) => (p ? `${p.name} (${ROLE_LABEL[p.role] ?? p.role})` : "");

/** Who prepared the order, for the PDF and the order page: the staff member, the vendor link, or the old "entered by" email. */
export const preparedLabel = (o: { preparedBy?: Person; source: "form" | "panel"; submittedBy: string | null }) =>
  o.preparedBy ? personLabel(o.preparedBy) : o.source === "form" ? "Vendor order form" : (o.submittedBy ?? "");

/** True while an Admin or the CEO still has to approve it. */
export const waitingApproval = (o: { approval?: { status: string } | null }) => o.approval?.status === "pending";
