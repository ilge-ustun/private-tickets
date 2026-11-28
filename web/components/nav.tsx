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
  // The Admit One mark: a ticket whose stub says 1 (one per member) and whose name line is blacked out.
  return (
    <svg className="brand-glyph" width={size} height={(size * 40) / 54} viewBox="5 12 54 40" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d={MARK} />
    </svg>
  );
}

export const MARK =
  "M9 12H55A4 4 0 0 1 59 16V26A6 6 0 0 0 59 38V48A4 4 0 0 1 55 52H9A4 4 0 0 1 5 48V38A6 6 0 0 0 5 26V16A4 4 0 0 1 9 12Z" +
  "M16 20H20.2V44H16V27.4L13.4 29.1V25Z" +
  "M25 18h2v3h-2zM25 24h2v3h-2zM25 30h2v3h-2zM25 36h2v3h-2zM25 42h2v3h-2z" +
  "M32 21H50V24H32ZM32 28H50V36H32ZM32 40H43V43H32Z";
