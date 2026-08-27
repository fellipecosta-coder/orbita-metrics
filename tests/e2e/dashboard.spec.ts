import { test, expect } from "@playwright/test"

test("landing pública carrega sem erro", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (err) => errors.push(err.message))
  const response = await page.goto("/")
  expect(response?.status(), "GET / deve responder 2xx/3xx").toBeLessThan(400)
  expect(errors, `erros de JS no /: ${errors.join(" | ")}`).toHaveLength(0)
})

test("/comercial renderiza KPI de faturamento (requer auth/bypass)", async ({ page }) => {
  await page.goto("/comercial")

  // Em CI rodamos com DEV_BYPASS_AUTH=true; localmente, se estiver deslogado,
  // o proxy redireciona pra /login — nesse caso o teste é pulado.
  if (page.url().includes("/login")) {
    test.skip(true, "Rota protegida — defina DEV_BYPASS_AUTH=true para rodar este teste")
  }

  const card = page.getByTestId("kpi-faturamento")
  await expect(card).toBeVisible({ timeout: 15_000 })

  const value = page.getByTestId("kpi-faturamento-value")
  await expect(value).not.toHaveText("")
  await expect(value).not.toHaveText(/^R\$\s*0[,.]?0*\s*$/, {
    timeout: 5_000,
  }) // dia útil em horário comercial não deveria ficar zerado
})
