import type { Metadata } from "next";
import { InventoryPlaceholder } from "@/components/inventory-placeholder";
import { requirePageUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Inventory suppliers" };
export const instant = false;

export default async function InventorySuppliersPage() {
  await requirePageUser("dashboard.read");
  return <InventoryPlaceholder title="Suppliers" />;
}
