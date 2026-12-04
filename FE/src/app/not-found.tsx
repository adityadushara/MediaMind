import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Compass, Home, Library } from "lucide-react";
import { StatusPage, statusPrimary } from "@/components/landing/StatusPage";

const destinations = [
  { href: "/dashboard", title: "Dashboard", subtitle: "Return to your workspace", icon: Home },
  { href: "/library", title: "Media Library", subtitle: "Browse your saved media", icon: Library },
  { href: "/review", title: "Review Queue", subtitle: "Verify screenshot candidates", icon: Compass },
];

export default function NotFound() {
  return (
    <StatusPage
      label="404 / LOST IN THE LIBRARY"
      title="Page Not Found"
      description="We couldn’t find the page you were looking for. It may have moved, or its address might have changed."
    >
      <nav aria-label="Suggested destinations">
        <ul className="divide-y divide-[#e2e2ef]">
          {destinations.map(({ href, title, subtitle, icon: Icon }) => (
            <li key={href}>
              <Link href={href} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-[var(--background)]">
                <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[var(--primary-soft)] text-[var(--primary)]"><Icon className="size-4" aria-hidden="true" /></span>
                <span className="flex-1"><span className="block text-sm font-semibold">{title}</span><span className="block text-xs text-[#575970]">{subtitle}</span></span>
                <ArrowUpRight className="size-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Link href="/dashboard" className={statusPrimary}><ArrowLeft className="size-4" aria-hidden="true" /> Return to Dashboard</Link>
    </StatusPage>
  );
}
