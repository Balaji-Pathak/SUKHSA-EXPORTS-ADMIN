import { withAuth } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { currentMonthIST } from "@/lib/dates";
import { workbookToXlsx } from "@/lib/sheets/xlsx";
import type { Column, Workbook } from "@/lib/sheets/layout";
import { COMPANY } from "@/lib/company";

export const dynamic = "force-dynamic";

const COLUMNS: Column[] = [
  { header: "Employee ID", kind: "text", width: 14 },
  { header: "Date", kind: "text", width: 14 },
  { header: "In Time", kind: "text", width: 11 },
  { header: "Out Time", kind: "text", width: 11 },
  { header: "Away (mins)", kind: "int", width: 12 },
];

/** GET /api/v1/imports/template  -> an empty attendance import sheet with an example tab */
export const GET = withAuth(ADMIN_ROLES, async () => {
  const m = currentMonthIST();
  const wb: Workbook = {
    title: `${COMPANY.shortName} attendance import template`,
    tabs: [
      {
        name: "Attendance",
        title: [
          `${COMPANY.name} · Attendance import`,
          "One row per employee per day. Dates as YYYY-MM-DD (or DD/MM/YYYY). Times as 09:00 or 9:00 AM. Away = minutes paused.",
          "Leave In Time empty for absent days. Existing days are updated; nothing is deleted. See the Example tab.",
        ],
        columns: COLUMNS,
        rows: [],
        footer: [],
      },
      {
        name: "Example",
        title: ["Example only: this tab is ignored when importing"],
        columns: COLUMNS,
        rows: [
          ["EMP-001", `${m}-02`, "09:00", "17:30", 0],
          ["EMP-001", `${m}-03`, "9:00 AM", "4:30 PM", 15],
          ["EMP-002", `${m}-02`, "21:00", "05:30", 0],
        ],
        footer: [],
      },
    ],
  };
  return new Response(new Uint8Array(await workbookToXlsx(wb)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${COMPANY.shortName} attendance import template.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
});
