import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";
import PromptsClient from "./PromptsClient";

export const dynamic = "force-dynamic";

export default async function PromptsPage() {
  const session = await getAdminSession();
  if (!session) {
    redirect("/admin/login");
  }

  return <PromptsClient />;
}
