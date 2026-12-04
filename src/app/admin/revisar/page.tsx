import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";
import ReviewClient from "./ReviewClient";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const session = await getAdminSession();
  if (!session) {
    redirect("/admin/login");
  }

  return <ReviewClient />;
}
