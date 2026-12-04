import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";
import AdminNav from "./AdminNav";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getAdminSession();
  if (!session) {
    return <>{children}</>;
  }

  return (
    <div className="admin-root">
      <AdminNav email={session.email} />
      <main className="page-shell admin-main">{children}</main>
    </div>
  );
}
