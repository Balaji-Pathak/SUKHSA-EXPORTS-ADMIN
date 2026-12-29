"use client";
import { useEffect, useState } from "react";
import { appConfig } from "@/lib/client/app-config";
import { DEFAULT_CONFIG, rejectChoices } from "@/lib/settings";

/** Reject reasons from the Settings page, then "Other". */
export function useRejectReasons() {
  const [reasons, setReasons] = useState(() => rejectChoices(DEFAULT_CONFIG.lists));
  useEffect(() => {
    let live = true;
    appConfig().then((c) => live && setReasons(rejectChoices(c.lists)));
    return () => {
      live = false;
    };
  }, []);
  return reasons;
}
