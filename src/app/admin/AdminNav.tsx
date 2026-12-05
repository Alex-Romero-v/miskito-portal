"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";

const ico = {
  width: 22,
  height: 22,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true as const,
};

const NAV_ITEMS: Array<{ href: string; label: string; icon: ReactNode }> = [
  {
    href: "/admin",
    label: "Inicio",
    icon: (
      <svg {...ico}>
        <path d="M4 11l8-6.5 8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />
      </svg>
    ),
  },
  {
    href: "/admin/revisar",
    label: "Revisar",
    icon: (
      <svg {...ico}>
        <path d="M4 12.5l5 5L20 6.5" />
      </svg>
    ),
  },
  {
    href: "/admin/frases",
    label: "Frases",
    icon: (
      <svg {...ico}>
        <path d="M5 6h14M5 12h14M5 18h9" />
      </svg>
    ),
  },
  {
    href: "/admin/enlaces",
    label: "Enlaces",
    icon: (
      <svg {...ico}>
        <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
        <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
      </svg>
    ),
  },
  {
    href: "/admin/exportar",
    label: "Exportar",
    icon: (
      <svg {...ico}>
        <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14" />
      </svg>
    ),
  },
  {
    href: "/admin/privacidad",
    label: "Privacidad",
    icon: (
      <svg {...ico}>
        <path d="M12 3l7 3v5.5c0 4.4-3 8-7 9.5-4-1.5-7-5.1-7-9.5V6z" />
      </svg>
    ),
  },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AdminNav({ email, pendingReview }: { email: string; pendingReview: number }) {
  const pathname = usePathname();
  const router = useRouter();

  if (pathname === "/admin/login") return null;

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  const badge = (href: string) =>
    href === "/admin/revisar" && pendingReview > 0 ? (
      <span className="admin-tab-badge" aria-label={`${pendingReview} por revisar`}>
        {pendingReview > 99 ? "99+" : pendingReview}
      </span>
    ) : null;

  return (
    <>
      <header className="top-bar admin-bar">
        <Link href="/admin" className="admin-brand">
          <span className="admin-brand-mark" aria-hidden="true">
            VM
          </span>
          <span>Voz Miskito</span>
        </Link>

        <nav className="admin-tabs" aria-label="Administración">
          {NAV_ITEMS.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`admin-tab${active ? " is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                {item.label}
                {badge(item.href)}
              </Link>
            );
          })}
        </nav>

        <div className="admin-user">
          <button type="button" className="link-btn" title={email} onClick={() => void handleLogout()}>
            Salir
          </button>
        </div>
      </header>

      <nav className="admin-bottom" aria-label="Administración (móvil)">
        {NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={active ? "is-active" : undefined}
              aria-current={active ? "page" : undefined}
            >
              {item.icon}
              <span>{item.label}</span>
              {badge(item.href)}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
