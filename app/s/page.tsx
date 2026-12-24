import type { Metadata } from "next";
import Info from "@/components/Info";
import Invite from "@/components/Invite";

export const metadata: Metadata = { title: "Your box" };

export default function PlayerPage() {
  return <Invite><Info /></Invite>;
}
