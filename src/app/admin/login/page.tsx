import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  const session = await getAdminSession();
  if (session) {
    redirect("/admin");
  }

  return (
    <main className="page-shell login-shell">
      <section className="card login-card">
        <p className="eyebrow">Voz Miskito.</p>
        <h1 className="h2">Acceso de administrador</h1>
        <LoginForm />
      </section>
    </main>
  );
}
