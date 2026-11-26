"use client";
// Main navigation; the current section is highlighted.
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/join", label: "Join" },
  { href: "/issuer", label: "Issuer" },
  { href: "/host", label: "Host" },
  { href: "/sponsor", label: "Sponsor" },
];

export function MainNav() {
  const path = usePathname() ?? "/";
  return (
    <nav className="main" aria-label="Main">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} aria-current={path.startsWith(l.href) ? "page" : undefined}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/** The ticket glyph: a stub with a perforation. */
export function TicketGlyph({ size = 26 }: { size?: number }) {
  return (
    <svg className="brand-glyph" width={size} height={(size * 18) / 26} viewBox="0 0 26 18" fill="none" aria-hidden="true">
      <path
        d="M1 3a2 2 0 0 1 2-2h20a2 2 0 0 1 2 2v3a3 3 0 0 0 0 6v3a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2v-3a3 3 0 0 0 0-6V3Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path d="M17 2v14" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 2" />
    </svg>
  );
}
