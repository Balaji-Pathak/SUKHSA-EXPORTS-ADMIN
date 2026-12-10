import { cookies } from "next/headers";
import { CircleAlert } from "lucide-react";
import { SIGNED_IN_COOKIE } from "@/lib/session-marker";

/** Red notice for someone who was signed in and got signed out without pressing Sign out. Use only where nobody is signed in. */
export async function SessionExpired({ className = "" }: { className?: string }) {
  // Compare the value: right after Sign out the removed cookie can still be present, but empty.
  if ((await cookies()).get(SIGNED_IN_COOKIE)?.value !== "1") return null;
  return (
    <div role="alert" className={`flex items-center gap-2.5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-600 dark:text-red-400 ${className}`}>
      <CircleAlert className="size-5 shrink-0" />
      Your session has expired. Please sign in again.
    </div>
  );
}
