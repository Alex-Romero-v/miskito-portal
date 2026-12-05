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

  test("muestra mensaje limpio en /grabar/[token] inválido en pantalla 320px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/grabar/tkn_INVALIDO0000");
    await expect(
      page.getByText("Este enlace ya no está activo. Pide uno nuevo.")
    ).toBeVisible();
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(hasOverflow).toBe(false);
  });

  test("flujo grabación offline -> online en teléfono 320px con cola IndexedDB", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/grabar/tkn_DEMO_VALIDO");

    // 1. Aceptar consentimiento y registrar sesión anónima
    await page.getByLabel("Entiendo y acepto").check();
    await page.getByRole("button", { name: "Empezar" }).click();

    // v3: la lista de frases aparece primero; se puede buscar y elegir
    await expect(page.getByRole("heading", { name: "Elige una frase" })).toBeVisible();
    await page.getByRole("button", { name: "Grabar la siguiente" }).click();
    await expect(page.getByRole("button", { name: "Grabar en miskito" })).toBeVisible();

    // 2. Cortar conexión (modo offline)
    await context.setOffline(true);

    // 3. Grabar ~1 segundo con dispositivo falso de Chromium
    await page.getByRole("button", { name: "Grabar en miskito" }).click();
    await page.waitForTimeout(1100);
    await page.getByRole("button", { name: "Detener" }).click();

    // 4. Escuchar / revisar y enviar sin señal
    await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
    await page.getByRole("button", { name: "Enviar" }).click();

    // Debe quedar en cola offline visible en la píldora flotante
    await expect(page.locator(".floating-pill")).toContainText(/Sin señal|pendiente/i);
    // v3: tras enviar, pasa sola a la siguiente frase pendiente
    await expect(page.getByText("Guardada ✓", { exact: false })).toBeVisible();

    // 5. Reconectar y verificar que la cola se sincroniza y desaparece
    let confirmCalled = false;
    await page.route("**/api/contribute/confirm", async (route) => {
      confirmCalled = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "rec-e2e-1",
          duplicate: false,
          status: "verified",
          sha256_verified: true,
        }),
      });
    });
    await page.route("**/api/contribute/upload-url", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          already_confirmed: false,
          upload_url: "/mock-r2-put",
          key: "raw_mi/2026/12/11111111-1111-4111-8111-111111111111.webm",
          provider: "r2",
        }),
      });
    });
    await page.route("**/mock-r2-put", async (route) => {
      await route.fulfill({ status: 200, body: "" });
    });

    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));

    await expect.poll(() => confirmCalled, { timeout: 10_000 }).toBe(true);
  });

  test("flujo de exportación en panel admin (filtros, CSV, JSON y ZIP en navegador)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/login");
    await page.getByLabel("Correo electrónico").fill("admin@test.local");
    await page.getByLabel("Contraseña").fill("test-password-1234567890");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await page.goto("/admin/exportar");
    await expect(page.getByRole("heading", { name: "Exportar" })).toBeVisible();
    await page.getByLabel("Qué grabaciones").selectOption("all");

    // Verificar descarga de manifiesto CSV con metadatos y SHA-256
    const csvRes = await page.request.get(
      "/api/admin/export/manifest?format=csv&status=all&limit=all"
    );
    expect(csvRes.status()).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain("raw_mi_sha256");
    expect(csvText).toContain("Naksa");

    // Interceptar descarga de audios firmados para probar ensamblado de ZIP en navegador
    await page.route("https://*.r2.cloudflarestorage.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "audio/webm",
        body: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04]),
      });
    });

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Descargar ZIP" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^voz_miskito_lote_01\.zip$/);
  });
});
