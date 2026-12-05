import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";
import ReviewClient from "./ReviewClient";

export const dynamic = "force-dynamic";

const ALLOWED = ["verified", "approved", "rejected", "anonymized", "received", "uploading", "all"];

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>;
}) {
  const session = await getAdminSession();
  if (!session) {
    redirect("/admin/login");
  }

  const sp = await searchParams;
  const raw = Array.isArray(sp.status) ? sp.status[0] : sp.status;
  const initialStatus = raw && ALLOWED.includes(raw) ? raw : "verified";

  return <ReviewClient initialStatus={initialStatus} />;
}
