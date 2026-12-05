import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** v3: la privacidad vive como bloque plegado dentro de Exportar. */
export default function PrivacyPage() {
  redirect("/admin/exportar#privacidad");
}
