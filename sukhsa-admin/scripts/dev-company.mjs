/**
 * Run the dev server as one company:  npm run dev:sukhsa  /  npm run dev:sarvottam
 * Sets the company and its database for this run only (they win over .env.local), then starts `next dev`.
 * Works the same in PowerShell, cmd and bash. Extra options pass through, e.g. npm run dev:sarvottam -- -p 3001
 * (Google sign-in is set up for localhost:3000, so keep that port when you need to sign in.)
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const COMPANIES = { sukhsa: "sukhsa_central", sarvottam: "sarvottam_central" };
const [company, ...rest] = process.argv.slice(2);
if (!(company in COMPANIES)) {
  console.error(`Usage: node scripts/dev-company.mjs <${Object.keys(COMPANIES).join("|")}> [next dev options]`);
  process.exit(1);
}

const env = { ...process.env, NEXT_PUBLIC_COMPANY_ID: company, MONGODB_DB: COMPANIES[company] };
console.log(`\n▶ ${company === "sukhsa" ? "Sukhsa Exports" : "Sarvottam"} · database ${env.MONGODB_DB}\n`);

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [next, "dev", "--turbopack", ...rest], { stdio: "inherit", env });
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
