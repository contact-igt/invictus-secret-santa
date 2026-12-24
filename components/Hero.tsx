import type { ReactNode } from "react";
import Snow from "./Snow";

export default function Hero({ children }: { children: ReactNode }) {
  return (
    <header className="relative overflow-hidden bg-deep px-5 pb-12 pt-6 text-white">
      <Snow />
      <div className="relative mx-auto flex max-w-md flex-col items-center text-center">
        <p className="font-extrabold">Invictus Secret Santa</p>
        {children}
      </div>
    </header>
  );
}
export const Below = ({ children }: { children: ReactNode }) => (
  <main className="mx-auto max-w-xl space-y-4 px-4 pt-6 pb-24 sm:pt-10">{children}</main>
);
