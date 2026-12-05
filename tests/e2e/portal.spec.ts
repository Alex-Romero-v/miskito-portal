import { test, expect } from "@playwright/test";

test.describe("Portal Voz Miskito", () => {
  test("bloquea acceso a /api/admin/recordings y /api/admin/prompts/[id] sin sesión", async ({
    request,
  }) => {
    const res = await request.get("/api/admin/recordings");
    expect(res.status()).toBe(401);

    const patchRes = await request.patch("/api/admin/prompts/u01_001", {
      data: { text_mi: "Intento sin sesión" },
    });
    expect(patchRes.status()).toBe(401);

    const delRes = await request.delete("/api/admin/prompts/u01_001");
    expect(delRes.status()).toBe(401);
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

  test("v5: categorías visibles en lista y grabar, cambio desde grabar, Saltar y Grabar la siguiente respetando tema (360×740)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/grabar/tkn_DEMO_VALIDO");

    // 1. Consentimiento (sin barra de categorías antes de aceptar)
    await expect(page.getByRole("navigation", { name: "Temas de frases" })).toHaveCount(0);
    await page.getByLabel("Entiendo y acepto").check();
    await page.getByRole("button", { name: "Empezar" }).click();
    await expect(page.getByRole("heading", { name: "Elige una frase" })).toBeVisible();

    // 2. Barra de categorías visible en pick, sin scroll horizontal de página y targets >= 44px
    const catNav = page.getByRole("navigation", { name: "Temas de frases" });
    await expect(catNav).toBeVisible();
    await expect(catNav.getByRole("tab", { name: /Todos los temas/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );

    const layoutCheck = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      const targets = Array.from(
        document.querySelectorAll(".cat-chip, .cat-all-btn")
      ).map((el) => {
        const r = el.getBoundingClientRect();
        return { h: Math.round(r.height), w: Math.round(r.width) };
      });
      return { overflow, targets };
    });
    expect(layoutCheck.overflow).toBe(false);
    expect(layoutCheck.targets.length).toBeGreaterThan(1);
    for (const t of layoutCheck.targets) {
      expect(t.h).toBeGreaterThanOrEqual(44);
      expect(t.w).toBeGreaterThanOrEqual(44);
    }

    // 3. Abrir panel «Ver todos los temas», cerrar con Escape y reabrir para elegir «Unidad 02 familia»
    await page.getByRole("button", { name: "Ver todos los temas" }).click();
    const sheet = page.getByRole("dialog", { name: "Todos los temas" });
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);

    await page.getByRole("button", { name: "Ver todos los temas" }).click();
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: /Unidad 02 familia/i }).click();
    await expect(sheet).toHaveCount(0);

    // En la lista solo aparecen frases de Unidad 02 familia
    await expect(page.getByText("Yang mama nina Rosa.")).toBeVisible();
    await expect(page.getByText("Naksa, ¿nahki sa?")).toHaveCount(0);

    // 4. «Grabar la siguiente» abre la primera pendiente de Unidad 02 familia
    await page.getByRole("button", { name: "Grabar la siguiente" }).click();
    await expect(page.getByRole("button", { name: "Grabar en miskito" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Yang mama nina Rosa." })).toBeVisible();
    await expect(catNav).toBeVisible();

    // 5. Botón grande «Saltar frase» avanza dentro del mismo tema sin borrar progreso
    const skipBtn = page.getByRole("button", { name: "Saltar frase" });
    await expect(skipBtn).toBeVisible();
    const skipBox = await skipBtn.boundingBox();
    expect(skipBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    await skipBtn.click();
    await expect(page.getByText("Frase saltada.", { exact: false })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Yang papa awala ra warkka daukisa." })
    ).toBeVisible();

    // 6. Cambiar de categoría directamente desde la pantalla de grabar (sin volver a la lista)
    await catNav.getByRole("tab", { name: /Unidad 03 numeros/i }).click();
    await expect(page.getByRole("heading", { name: "Kumi, wal, yumhpa." })).toBeVisible();

    // 7. Mientras se graba, la navegación de categorías queda deshabilitada para no perder la toma
    await page.getByRole("button", { name: "Grabar en miskito" }).click();
    await expect(catNav.getByRole("tab", { name: /Todos los temas/i })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Ver todos los temas" })).toBeDisabled();
    await page.waitForTimeout(900);
    await page.getByRole("button", { name: "Detener" }).click();

    // 8. En la pantalla de revisión (review), la barra de categorías sigue visible
    await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
    await expect(catNav).toBeVisible();

    // Interceptar subida para completar Unidad 03 numeros (2 frases) y verificar que NO salta a otro tema
    await page.route("**/api/contribute/upload-url", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          already_confirmed: false,
          upload_url: "/mock-r2-put",
          key: "raw_mi/2026/12/22222222-2222-4222-8222-222222222222.webm",
          provider: "r2",
        }),
      });
    });
    await page.route("**/mock-r2-put", async (route) => {
      await route.fulfill({ status: 200, body: "" });
    });
    await page.route("**/api/contribute/confirm", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "rec-e2e-u03",
          duplicate: false,
          status: "verified",
          sha256_verified: true,
        }),
      });
    });

    // Enviar frase 1 de Unidad 03 -> avanza automáticamente a frase 2 de Unidad 03
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByText("Guardada ✓", { exact: false })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Walhwal, matsip." })).toBeVisible();
    // El progreso del chip se actualiza a 1/2
    await expect(
      catNav.getByRole("tab", { name: /Unidad 03 numeros, 1 de 2 grabadas/i })
    ).toBeVisible();

    // Grabar y enviar frase 2 (última de Unidad 03) -> NO salta a otro tema, vuelve a pick con aviso claro
    await page.getByRole("button", { name: "Grabar en miskito" }).click();
    await page.waitForTimeout(900);
    await page.getByRole("button", { name: "Detener" }).click();
    await page.getByRole("button", { name: "Enviar" }).click();

    await expect(page.getByRole("heading", { name: "Elige una frase" })).toBeVisible();
    await expect(page.getByText("¡Terminaste «Unidad 03 numeros»!", { exact: false })).toBeVisible();
    await expect(
      page.getByText("¡Ya grabaste todas estas! Elige otro tema o haz un aporte libre.")
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Grabar la siguiente" })).toBeDisabled();

    // 9. Verificar que la frase saltada de Unidad 02 sigue disponible en la lista
    await catNav.getByRole("tab", { name: /Unidad 02 familia/i }).click();
    await expect(page.getByText("Yang mama nina Rosa.")).toBeVisible();

    // 10. En aporte libre (free_form) también se ve la barra de categorías
    await page.getByRole("button", { name: "+ Aporte libre" }).click();
    await expect(catNav).toBeVisible();
    const freeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(freeOverflow).toBe(false);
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

    // Verificar descarga de manifiesto CSV con metadatos, SHA-256 y versión de texto
    const csvRes = await page.request.get(
      "/api/admin/export/manifest?format=csv&status=all&limit=all"
    );
    expect(csvRes.status()).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain("raw_mi_sha256");
    expect(csvText).toContain("prompt_text_version");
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

  test("admin edita vocabulario, conserva grabaciones con versión anterior, desactiva con grabaciones y elimina sin grabaciones", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/admin/login");
    await page.getByLabel("Correo electrónico").fill("admin@test.local");
    await page.getByLabel("Contraseña").fill("test-password-1234567890");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await page.goto("/admin/frases");
    await expect(page.getByRole("heading", { name: "Frases" })).toBeVisible();

    // 1. Editar frase con grabaciones (u01_001)
    const rowWithRec = page.locator("li.mini-row", { hasText: "Naksa, ¿nahki sa?" });
    await rowWithRec.getByRole("button", { name: "Editar" }).click();

    await page.locator("#edit-mi-u01_001").fill("Naksa, ¿nahki sma?");
    await page.locator("#edit-grammar-u01_001").fill("Saludo con 2a persona singular");
    await expect(
      page.getByText("se conservarán y se guardará el texto anterior")
    ).toBeVisible();
    await page.getByRole("button", { name: "Guardar" }).click();

    await expect(page.getByRole("status")).toContainText("Frase guardada");
    await expect(page.getByText("Naksa, ¿nahki sma?")).toBeVisible();

    // Verificar en exportación JSON que la grabación previa conserva su texto v1 y señala v2 + texto anterior
    const manifestRes = await page.request.get(
      "/api/admin/export/manifest?format=json&status=all"
    );
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      items: Array<Record<string, unknown>>;
    };
    const rec1 = manifest.items.find((i) => i.prompt_id === "u01_001");
    expect(rec1).toBeTruthy();
    expect(rec1?.text_mi).toBe("Naksa, ¿nahki sa?");
    expect(rec1?.prompt_text_version).toBe(1);
    expect(rec1?.prompt_current_text_version).toBe(2);
    expect(rec1?.prompt_text_matches_current).toBe(false);
    expect(rec1?.prompt_previous_text_mi).toBe("Naksa, ¿nahki sa?");
    expect(rec1?.prompt_text_changed_at).toBeTruthy();

    // 2. Intentar eliminar frase CON grabaciones -> solo se desactiva, no se borra
    page.once("dialog", (d) => d.accept());
    const editedRow = page.locator("li.mini-row", { hasText: "Naksa, ¿nahki sma?" });
    await editedRow.getByRole("button", { name: "Eliminar" }).click();
    await expect(page.getByRole("status")).toContainText("se desactivó sin borrarla");
    await expect(page.getByText("Naksa, ¿nahki sma?")).toBeVisible();

    // 3. Eliminar frase SIN grabaciones (u03_002) -> se elimina de la lista
    page.once("dialog", (d) => d.accept());
    const rowWithoutRec = page.locator("li.mini-row", { hasText: "Walhwal, matsip." });
    await rowWithoutRec.getByRole("button", { name: "Eliminar" }).click();
    await expect(page.getByRole("status")).toContainText("Frase eliminada");
    await expect(page.getByText("Walhwal, matsip.")).toHaveCount(0);
  });
});
