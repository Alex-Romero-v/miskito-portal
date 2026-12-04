"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

const NAV_ITEMS = [
  { href: "/admin", label: "Tablero" },
  { href: "/admin/revisar", label: "Revisar" },
  { href: "/admin/frases", label: "Frases" },
  { href: "/admin/enlaces", label: "Enlaces" },
  { href: "/admin/exportar", label: "Exportar" },
  { href: "/admin/privacidad", label: "Privacidad" },
];

export default function AdminNav({ email }: { email: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  if (pathname === "/admin/login") return null;

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  return (
    <header className="top-bar admin-bar">
      <div className="admin-bar-left">
        <span className="top-bar-title">Voz Miskito · Admin</span>
        <span className="admin-email-chip">{email}</span>
      </div>

      <div className="admin-bar-right">
        <button
          type="button"
          className="btn-secondary btn-compact"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          Secciones
        </button>
        <button
          type="button"
          className="btn-primary btn-compact"
          onClick={handleLogout}
        >
          Salir
        </button>
      </div>

      {menuOpen && (
        <nav className="admin-drawer" aria-label="Secciones de administración">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`drawer-link ${active ? "drawer-link-active" : ""}`}
                onClick={() => setMenuOpen(false)}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}
