import { test, expect, type Page } from "@playwright/test";

async function acceptConsent(page: Page) {
  await page.getByLabel("Entiendo y acepto").check();
  await page.getByRole("button", { name: "Empezar" }).click();
  await expect(page.getByRole("heading", { name: "Elige una frase" })).toBeVisible();
}

/** Colaborador que ya aceptó el consentimiento en este teléfono (evita el límite de registros). */
async function asReturning(page: Page) {
  await page.addInitScript(() => {
    for (const t of ["tkn_DEMO_VALIDO", "tkn_DEMO_GRANDE"]) {
      localStorage.setItem(
        `vm_contrib_v1_${t}`,
        JSON.stringify({ contributor_id: "33333333-3333-3333-3333-333333333333", anon_code: "VOZ-001" })
      );
    }
  });
}

async function recordTake(page: Page, ms = 1100) {
  await page.getByRole("button", { name: "Grabar en miskito" }).click();
  await page.waitForTimeout(ms);
  await page.getByRole("button", { name: "Detener" }).click();
  await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
}

async function adminLogin(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Correo electrónico").fill("admin@test.local");
  await page.getByLabel("Contraseña").fill("test-password-1234567890");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test.describe("v5 — arquitectura para gama baja y diseño nuevo", () => {
  test("lista virtualizada: 520 frases con el DOM acotado y búsqueda fluida (360×740)", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/grabar/tkn_DEMO_GRANDE");
    await acceptConsent(page);

    await expect(page.getByText("0 de 520", { exact: false })).toBeVisible();
    const rowsAtTop = await page.locator("[data-prompt-row]").count();
    expect(rowsAtTop).toBeGreaterThan(3);
    expect(rowsAtTop).toBeLessThanOrEqual(30);

    // Recorrer hasta el final: nunca más de ~30 filas montadas
    let maxRows = 0;
    for (let i = 0; i < 80; i++) {
      const atEnd = await page.evaluate(() => {
        window.scrollBy(0, 1200);
        return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      });
      await page.waitForTimeout(30);
      maxRows = Math.max(maxRows, await page.locator("[data-prompt-row]").count());
      if (atEnd) break;
    }
    expect(maxRows).toBeLessThanOrEqual(30);
    // La última frase (orden por tema) está montada al llegar al final
    await expect(page.locator("[data-prompt-row]").last()).toContainText("verbos");
    const nodes = await page.evaluate(() => document.getElementsByTagName("*").length);
    expect(nodes).toBeLessThan(600);

    // Búsqueda sobre datos (sin tildes ni mayúsculas)
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByPlaceholder("Buscar en miskito o español").fill("NÚMERO 77 PARA");
    // «77» también aparece dentro de 177, 277…: entre 1 y 5 resultados, uno es la 77
    await expect(page.locator("[data-prompt-row]", { hasText: "Miskitu bila 77 " })).toHaveCount(1);
    expect(await page.locator("[data-prompt-row]").count()).toBeLessThanOrEqual(5);

    // Abrir la frase desde la lista
    await page.locator("[data-prompt-row]", { hasText: "Miskitu bila 77 " }).click();
    await expect(page.getByRole("heading", { name: /Miskitu bila 77/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Saltar frase" })).toBeVisible();
  });

  test("chips de tema con el nombre completo (sin «Adjetivos y…») a 320, 360 y 412 px", async ({ page }) => {
    await asReturning(page);
    for (const width of [320, 360, 412]) {
      await page.setViewportSize({ width, height: 740 });
      await page.goto("/grabar/tkn_DEMO_GRANDE");
      await expect(page.getByRole("heading", { name: "Elige una frase" })).toBeVisible();
      const nav = page.getByRole("navigation", { name: "Temas de frases" });
      const chip = nav.getByRole("tab", { name: /Adjetivos y oraciones/ });
      await expect(chip).toHaveText(/Adjetivos y oraciones/);
      const truncated = await page.evaluate(() =>
        Array.from(document.querySelectorAll(".cat-chip-name")).some(
          (el) => (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1
        )
      );
      expect(truncated).toBe(false);
      const layout = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        small: Array.from(document.querySelectorAll(".cat-chip, .cat-all-btn, .btn-primary, .segmented-btn"))
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height < 40).length,
      }));
      expect(layout.overflow).toBe(false);
      expect(layout.small).toBe(0);
      // Hoja «Temas» con todos los nombres completos
      await page.getByRole("button", { name: "Ver todos los temas" }).click();
      const sheet = page.getByRole("dialog", { name: "Todos los temas" });
      await expect(sheet.getByRole("button", { name: /Pronombres átonos e irregulares/ })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
    }
  });

  test("respaldo de códec: sin MediaRecorder graba en WAV y se envía", async ({ page }) => {
    await page.addInitScript(() => {
      // Simula un WebView antiguo sin MediaRecorder
      Object.defineProperty(window, "MediaRecorder", { value: undefined, configurable: true });
    });
    let uploadMime = "";
    await page.route("**/api/contribute/upload-url", async (route) => {
      uploadMime = (route.request().postDataJSON() as { mime: string }).mime;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ upload_url: "/mock-r2-put", key: "raw_mi/2026/12/wav.wav", provider: "r2" }),
      });
    });
    await page.route("**/mock-r2-put", (route) => route.fulfill({ status: 200, body: "" }));
    let confirmed = false;
    await page.route("**/api/contribute/confirm", async (route) => {
      confirmed = true;
      await route.fulfill({ status: 200, contentType: "application/json", body: '{"id":"r","status":"verified"}' });
    });

    await page.setViewportSize({ width: 360, height: 740 });
    await asReturning(page);
    await page.goto("/grabar/tkn_DEMO_VALIDO");
    await page.getByRole("button", { name: "Grabar la siguiente" }).click();
    await recordTake(page, 2500);
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect.poll(() => confirmed, { timeout: 15_000 }).toBe(true);
    expect(uploadMime).toBe("audio/wav");
  });

  test("micrófono denegado: mensaje claro y alternativa de subir audio", async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(Object.assign(new Error("x"), { name: "NotAllowedError" }));
    });
    await page.setViewportSize({ width: 360, height: 740 });
    await asReturning(page);
    await page.goto("/grabar/tkn_DEMO_VALIDO");
    await page.getByRole("button", { name: "Grabar la siguiente" }).click();
    await page.getByRole("button", { name: "Grabar en miskito" }).click();
    await expect(page.locator(".notice[role=alert]")).toContainText("permiso para el micrófono");
    await expect(page.getByText("Subir audio desde el teléfono")).toBeVisible();
  });

  test("cola: error del servidor → reintento; la grabación sobrevive a recargar y se envía una sola vez", async ({
    page,
  }) => {
    let failUploads = true;
    let uploadCalls = 0;
    const confirmedUuids: string[] = [];
    await page.route("**/api/contribute/upload-url", async (route) => {
      uploadCalls++;
      if (failUploads) {
        await route.fulfill({ status: 503, body: "" });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ upload_url: "/mock-r2-put", key: "raw_mi/2026/12/q.webm", provider: "r2" }),
      });
    });
    await page.route("**/mock-r2-put", (route) => route.fulfill({ status: 200, body: "" }));
    await page.route("**/api/contribute/confirm", async (route) => {
      confirmedUuids.push((route.request().postDataJSON() as { client_uuid: string }).client_uuid);
      await route.fulfill({ status: 200, contentType: "application/json", body: '{"id":"r","status":"verified"}' });
    });

    await page.setViewportSize({ width: 360, height: 740 });
    await asReturning(page);
    await page.goto("/grabar/tkn_DEMO_VALIDO");
    await page.getByRole("button", { name: "Grabar la siguiente" }).click();
    await recordTake(page);
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByText("Guardada ✓", { exact: false })).toBeVisible();

    // El servidor falla: la grabación queda en el teléfono, visible en la píldora
    await expect.poll(() => uploadCalls, { timeout: 10_000 }).toBeGreaterThan(0);
    await expect(page.locator(".floating-pill")).toContainText(/por enviar|Enviando/);

    // Cerrar/recargar el navegador a mitad: la cola persiste en IndexedDB
    page.on("dialog", (d) => void d.accept());
    await page.reload();
    await expect(page.locator(".floating-pill")).toContainText(/por enviar|Enviando/, { timeout: 10_000 });

    // Estado de envíos en lenguaje sencillo
    await page.getByRole("button", { name: "Ver estado de envíos" }).click();
    const sheet = page.getByRole("dialog", { name: "Estado de envíos" });
    await expect(sheet).toContainText("Nada se borra de tu teléfono");
    await page.keyboard.press("Escape");

    // Vuelve el servidor: «Enviar ahora» sube y confirma exactamente una vez
    failUploads = false;
    await page.locator(".floating-pill").getByRole("button", { name: "Enviar ahora" }).click();
    await expect.poll(() => confirmedUuids.length, { timeout: 15_000 }).toBe(1);
    await expect(page.locator(".floating-pill")).toHaveCount(0, { timeout: 10_000 });
    expect(new Set(confirmedUuids).size).toBe(1);
  });

  test("colaborador que vuelve: sin destello de la bienvenida y con service worker activo", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await asReturning(page);
    await page.goto("/grabar/tkn_DEMO_VALIDO");
    await expect(page.getByRole("heading", { name: "Elige una frase" })).toBeVisible();
    await page.reload();
    // La bienvenida nunca se muestra a quien ya aceptó
    const welcomeVisible = await page.evaluate(() => {
      const el = document.querySelector(".welcome-only") as HTMLElement | null;
      return el ? el.offsetParent !== null : false;
    });
    expect(welcomeVisible).toBe(false);
    await expect(page.getByRole("heading", { name: "Elige una frase" })).toBeVisible();
    const sw = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return Boolean(reg);
    });
    expect(sw).toBe(true);
  });

  test("admin: navegación de 6 secciones, Privacidad propia y Revisar con un solo filtro y teclado", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await adminLogin(page);
    const nav = page.getByRole("navigation", { name: "Administración", exact: true });
    for (const label of ["Inicio", "Revisar", "Frases", "Enlaces", "Exportar", "Privacidad"]) {
      await expect(nav.getByRole("link", { name: new RegExp(`^${label}`) })).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: /^Inicio/ })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("link", { name: "Empezar a revisar" })).toBeVisible();

    await nav.getByRole("link", { name: /^Privacidad/ }).click();
    await expect(page.getByRole("heading", { name: "Privacidad" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "2. Borrar voces originales" })).toBeVisible();

    await page.goto("/admin/revisar");
    await expect(page.getByLabel("Mostrar")).toHaveValue("verified");
    await expect(page.getByRole("button", { name: "Aprobar" })).toBeVisible();
    const before = await page.getByText(/^\d+ de \d+\+?$/).first().textContent();
    // Atajo de teclado «A» = aprobar
    await page.keyboard.press("a");
    await expect(page.getByText(/^\d+ de \d+\+?$/).first()).not.toHaveText(before ?? "", { timeout: 5000 }).catch(
      async () => {
        await expect(page.getByText("No quedan grabaciones por revisar", { exact: false })).toBeVisible();
      }
    );

    // Móvil: barra inferior usable
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/admin");
    const bottom = page.getByRole("navigation", { name: "Administración (móvil)" });
    await expect(bottom).toBeVisible();
    await bottom.getByRole("link", { name: /Frases/ }).click();
    await expect(page.getByRole("heading", { name: "Frases" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
  });
});
