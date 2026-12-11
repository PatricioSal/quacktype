import Link from "next/link";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface RelatedPageLink {
  href: string;
  title: string;
  description: string;
}

export function PageBreadcrumbs({ items }: { items: readonly BreadcrumbItem[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-xs text-[var(--muted)]">
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`} className="flex items-center gap-1.5">
              {index > 0 ? <span aria-hidden="true">/</span> : null}
              {item.href && !isLast ? (
                <Link
                  href={item.href}
                  className="transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  {item.label}
                </Link>
              ) : (
                <span className="font-medium text-[var(--text)]">
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function RelatedPages({
  heading = "Explore more on QuackType",
  links,
}: {
  heading?: string;
  links: readonly RelatedPageLink[];
}) {
  if (links.length === 0) {
    return null;
  }

  return (
    <section
      aria-label={heading}
      className="mt-4 w-full border-t border-[var(--border)] pt-6"
    >
      <h2 className="text-sm font-semibold text-[var(--text)]">{heading}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="group flex flex-col justify-between gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)]/80 p-3.5 text-xs transition-colors hover:border-[var(--accent)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span className="font-semibold text-[var(--text)] transition-colors group-hover:text-[var(--accent)]">
              {link.title} →
            </span>
            <span className="leading-relaxed text-[var(--muted)]">
              {link.description}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
