import GiftBox from "@/components/GiftBox";
import Hero, { Below } from "@/components/Hero";
import Info from "@/components/Info";
import RevealCountdown from "@/components/RevealCountdown";

export default function Home() {
  return (
    <>
      <Hero>
        <h1 className="mt-5 text-4xl"><span className="block">One name.</span> One thoughtful gift.</h1>
        <div className="mt-2 w-full max-w-80"><GiftBox open={false} /></div>
        <RevealCountdown />
        <p className="mt-3 text-lg">Your box is waiting behind your private link. Look for the message from the organiser.</p>
      </Hero>
      <Below><Info /></Below>
    </>
  );
}
