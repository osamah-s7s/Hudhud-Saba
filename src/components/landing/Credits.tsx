import { credits } from "@/data/survey";

/** Author credit and copyright at the foot of the landing page. */
export function Credits() {
  return (
    <footer className="px-5 pb-14 text-center">
      <div
        aria-hidden="true"
        className="mx-auto h-px max-w-[27rem] bg-[linear-gradient(90deg,transparent,var(--color-gold),transparent)] opacity-50"
      />
      <p className="kicker mt-12">{credits.label}</p>
      <p className="mt-3 font-serif text-[1.375rem] leading-snug text-sand">{credits.name}</p>
      <p className="mt-2 text-sm text-muted">
        {credits.programme} · {credits.studentIdLabel} {credits.studentId}
      </p>
      <p className="mt-1 text-sm text-muted">
        {credits.university}, {credits.place}
      </p>
      <p className="mt-6 text-[0.8125rem] text-muted">{credits.copyright}</p>
    </footer>
  );
}
