import { test, expect } from "@playwright/test";

test.describe("Portal Voz Miskito", () => {
  test("bloquea acceso a /api/admin/recordings sin sesión", async ({ request }) => {
    const res = await request.get("/api/admin/recordings");
    expect(res.status()).toBe(401);
  });

  test("devuelve 404 uniforme para token inexistente", async ({ request }) => {
    const res = await request.get("/api/contribute/session?token=tkn_NOEXISTE99");
    expect(res.status()).toBe(404);
  });

  test("redirige /admin a /admin/login sin cookie", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login/);
    await expect(page.getByRole("button", { name: "Entrar" })).toBeVisible();
  });

  test("muestra mensaje limpio en /grabar/[token] inválido en 360x640", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/grabar/tkn_INVALIDO0000");
    await expect(
      page.getByText("Este enlace ya no está activo. Pide uno nuevo.")
    ).toBeVisible();
  });
});
