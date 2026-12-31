import type { Metadata } from "next";
import { InventoryPlaceholder } from "@/components/inventory-placeholder";
import { requirePageUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Inventory items" };
export const instant = false;

export default async function InventoryItemsPage() {
  await requirePageUser("dashboard.read");
  return <InventoryPlaceholder title="Items" />;
}
