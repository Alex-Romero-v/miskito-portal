import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";
import LinksClient from "./LinksClient";

export const dynamic = "force-dynamic";

export default async function LinksPage() {
  const session = await getAdminSession();
  if (!session) {
    redirect("/admin/login");
  }

  return <LinksClient />;
}
