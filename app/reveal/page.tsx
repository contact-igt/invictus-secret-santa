import type { Metadata } from "next";
import Link from "next/link";
import RevealClient from "@/components/RevealClient";
import RevealCountdown from "@/components/RevealCountdown";
import Snow from "@/components/Snow";
import { isRevealOpenNow, stageView } from "@/lib/game";
import { getMaster } from "@/lib/organiser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "The reveal" };

export default async function RevealPage() {
  const master = await getMaster();
  if (master) return <RevealClient initial={await stageView(master)} />;
  const open = await isRevealOpenNow();
  return (
    <main className="relative flex min-h-svh flex-col items-center justify-center overflow-hidden bg-deep px-6 py-12 text-center text-white">
      <Snow />
      <div className="relative max-w-2xl">
        <h1 className="text-balance text-3xl font-extrabold leading-tight sm:text-5xl">
          {open ? "The reveal is happening on Google Meet" : "The reveal opens on Saturday 26 December, 10:30 AM IST"}
        </h1>
        <p className="mt-5 text-lg text-mist">
          {open ? "Join the call to watch along." : "Join us on Google Meet to find out who your Santa is."}
        </p>
        <div className="mt-4 flex justify-center">
          <RevealCountdown />
        </div>
        <Link href="/admin" className="mt-10 inline-block p-3 text-sm text-mist underline underline-offset-4">
          Organiser sign-in
        </Link>
      </div>
    </main>
  );
}
