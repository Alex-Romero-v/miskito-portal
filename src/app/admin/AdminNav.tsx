"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin", label: "Inicio" },
  { href: "/admin/revisar", label: "Revisar" },
  { href: "/admin/frases", label: "Frases" },
  { href: "/admin/enlaces", label: "Enlaces" },
  { href: "/admin/exportar", label: "Exportar" },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  if (href === "/admin/exportar" && pathname === "/admin/privacidad") return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AdminNav({ email }: { email: string }) {
  const pathname = usePathname();
  const router = useRouter();

  if (pathname === "/admin/login") return null;

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  return (
    <header className="top-bar admin-bar">
      <span className="top-bar-title">Voz Miskito</span>

      <nav className="admin-tabs" aria-label="Administración">
        {NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`admin-tab ${active ? "admin-tab-active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      <button
        type="button"
        className="link-btn"
        title={email}
        onClick={() => void handleLogout()}
      >
        Salir
      </button>
    </header>
  );
}
