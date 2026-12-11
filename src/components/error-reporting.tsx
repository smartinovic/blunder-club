"use client";

import { useEffect } from "react";
import { installGlobalErrorReporting } from "@/lib/report-error";

/** Mounted once in the root layout; renders nothing. */
export default function ErrorReporting() {
  useEffect(() => {
    installGlobalErrorReporting();
  }, []);
  return null;
}
