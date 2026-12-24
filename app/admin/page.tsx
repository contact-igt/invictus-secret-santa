import type { Metadata } from "next";
import { AdminClient } from "@/components/AdminClient";
import { adminView } from "@/lib/game";
import { getMaster } from "@/lib/organiser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Organiser" };

export default async function AdminPage() {
  const master = await getMaster();
  return <AdminClient initial={master && (await adminView(master))} />;
}
