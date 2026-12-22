import Link from "next/link";

export function Footer() {
  return (
    <footer className="mt-16 border-t border-line/70 bg-paper">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-ink-soft sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="max-w-2xl leading-relaxed">
          <span className="font-semibold text-ink">SquatLens</span> gives feedback grounded in the supplied
          squat reference. Estimated points are labelled; when the evidence is not there, it says so.
        </p>
        <div className="flex items-center gap-4 text-xs font-semibold">
          <Link href="/" className="hover:text-ink">
            Analyze a squat
          </Link>
          <Link href="/skill" className="hover:text-ink">
            Standards used
          </Link>
        </div>
      </div>
    </footer>
  );
}
