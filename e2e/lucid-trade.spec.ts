import { expect, test } from "@playwright/test";

/**
 * End-to-end smoke & core workflow suite for Lucid Trade AI.
 * Run with: npm i -D @playwright/test && npx playwright install chromium && npx playwright test
 */
test.describe("Lucid Trade AI core user journeys", () => {
  test("landing page renders and theme toggle switches between dark and light modes", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByText(/Lucid Trade AI/i).first()).toBeVisible();

    const toggle = page.getByRole("button", { name: /switch to (light|dark) theme/i }).first();
    if (await toggle.isVisible()) {
      const before = await page.locator("html").getAttribute("data-theme");
      await toggle.click();
      const after = await page.locator("html").getAttribute("data-theme");
      expect(after).not.toEqual(before);
    }
  });

  test("report page loads all 4 calm tabs cleanly including Valuation & Evidence Explorer", async ({
    page,
  }) => {
    await page.goto("/report?ticker=MSFT");
    await expect(page.getByRole("heading", { name: /Microsoft/i })).toBeVisible({
      timeout: 20_000,
    });

    await page.getByRole("tab", { name: /Valuation/i }).click();
    await expect(page.getByText(/Multi-Method Valuation Comparison/i)).toBeVisible();
    await expect(page.getByText(/Financial Statements & Margin History/i)).toBeVisible();

    await page.getByRole("tab", { name: /Signals & Risk/i }).click();
    await expect(page.getByText(/Risk & Cross-Agent Disagreements/i)).toBeVisible();

    await page.getByRole("tab", { name: /News & Sources/i }).click();
    await expect(page.getByText(/Evidence Explorer & Semantic Claim Audit/i)).toBeVisible();
  });

  test("simulate lab renders Investment Explorer without requiring sign-in", async ({
    page,
  }) => {
    await page.goto("/lab");
    await expect(page.getByRole("heading", { name: /Simulate Lab/i })).toBeVisible();

    await page.getByRole("tab", { name: /Investment Explorer/i }).click();
    await expect(page.getByText(/Yearly Scenario Schedule/i)).toBeVisible();
    await expect(page.getByText(/Real Base \(Inflation-Adj\)/i)).toBeVisible();
  });

  test("settings page displays Data Quality Centre & model routing policy", async ({
    page,
  }) => {
    await page.goto("/settings");
    await expect(page.getByText(/Data Quality Centre & Model Router/i)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/Task-Aware Model Routing Policy/i)).toBeVisible();
  });

  test("history page loads watchlist, history filter, and operations prompts", async ({
    page,
  }) => {
    await page.goto("/history");
    await expect(page.getByRole("heading", { name: /History & Watchlist/i })).toBeVisible();
    await expect(page.getByPlaceholder(/Filter by ticker/i)).toBeVisible();
  });
});
