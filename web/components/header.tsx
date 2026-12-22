"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenText, ShieldCheck } from "lucide-react";

function LogoMark() {
  return (
    <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-ink text-lime shadow-sm">
      <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" aria-hidden="true">
        <path d="M8 6c0 7 6 7 6 10s-6 3-6 10" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="23" cy="11" r="2.6" fill="#fff" />
        <circle cx="23" cy="21" r="2.6" fill="currentColor" />
        <path d="M19.5 11h-3M19.5 21h-3" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function Header() {
  const pathname = usePathname();
  const onSkill = pathname?.startsWith("/skill");

  const linkBase =
    "rounded-full px-3.5 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  const active = "bg-ink text-white";
  const idle = "text-ink-soft hover:bg-paper-deep hover:text-ink";

  return (
    <header className="sticky top-0 z-50 border-b border-line/70 bg-paper/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
          <LogoMark />
          <span className="flex flex-col leading-none">
            <span className="text-[17px] font-bold tracking-tight text-ink">SquatLens</span>
            <span className="mt-1 text-[10px] font-medium uppercase tracking-[0.16em] text-ink-soft">Squat analysis</span>
          </span>
        </Link>

        <nav className="flex items-center gap-1" aria-label="Primary">
          <Link href="/" className={`${linkBase} ${!onSkill ? active : idle}`}>
            Analyze
          </Link>
          <Link href="/skill" className={`${linkBase} ${onSkill ? active : idle} inline-flex items-center gap-1.5`}>
            <BookOpenText className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Standards</span>
            <span className="sm:hidden">Skill</span>
          </Link>
          <Link
            href="/#how-it-works"
            className={`${linkBase} ${idle} hidden items-center gap-1.5 md:inline-flex`}
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            How it works
          </Link>
        </nav>
      </div>
    </header>
  );
}
