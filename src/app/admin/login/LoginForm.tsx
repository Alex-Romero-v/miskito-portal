"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [needTotp, setNeedTotp] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          ...(totp.trim() ? { totp: totp.trim() } : {}),
        }),
      });

      if (res.status === 429) {
        setErrorMsg("Demasiados intentos. Prueba en 15 minutos.");
        return;
      }

      const data = (await res.json().catch(() => ({}))) as { error?: string };

      if (res.status === 503 || res.status >= 500) {
        setErrorMsg(
          data.error === "server_not_configured"
            ? "Falta configurar DATABASE_URL o los secretos de sesión en Vercel. Revisa /api/health e INFORME.md."
            : "No se pudo conectar con la base de datos. Verifica DATABASE_URL y que las migraciones estén aplicadas."
        );
        return;
      }

      if (!res.ok) {
        if (data.error === "totp_required") {
          setNeedTotp(true);
          setErrorMsg("Ingresa el código de 6 dígitos de tu autenticador.");
        } else {
          setErrorMsg("Correo o contraseña incorrectos");
        }
        return;
      }

      router.push("/admin");
      router.refresh();
    } catch {
      setErrorMsg("Error de red al intentar iniciar sesión. Intenta nuevamente.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="mt-4" onSubmit={handleSubmit}>
      <label className="field-label" htmlFor="admin-email">
        Correo electrónico
      </label>
      <input
        id="admin-email"
        type="email"
        autoComplete="username"
        required
        className="input-ctrl"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />

      <label className="field-label mt-4" htmlFor="admin-password">
        Contraseña
      </label>
      <input
        id="admin-password"
        type="password"
        autoComplete="current-password"
        required
        className="input-ctrl"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />

      {needTotp && (
        <>
          <label className="field-label mt-4" htmlFor="admin-totp">
            Código 2FA (6 dígitos)
          </label>
          <input
            id="admin-totp"
            type="text"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            className="input-ctrl"
            value={totp}
            onChange={(e) => setTotp(e.target.value)}
          />
        </>
      )}

      {errorMsg && (
        <p className="text-danger mt-3" role="alert">
          {errorMsg}
        </p>
      )}

      <button
        type="submit"
        className="btn-primary btn-full mt-6"
        disabled={submitting}
      >
        {submitting ? "Verificando…" : "Entrar"}
      </button>
    </form>
  );
}
