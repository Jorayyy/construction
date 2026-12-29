import type { Metadata } from "next";
import { KioskClient } from "./kiosk-client";

export const metadata: Metadata = { title: "Kiosk" };
export const instant = false;

export default function KioskPage() {
  return <KioskClient />;
}
