import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("Inbox shell renders through the Docker-served web app", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Your inbox" })).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("button", { name: "Inbox" }),
  ).toBeVisible();
});

test("text capture is saved through the real API and survives reload", async ({ page }) => {
  const note = `PIE E2E note ${randomUUID()}`;
  await page.goto("/");

  await page.getByRole("button", { name: "New capture" }).click();
  const dialog = page.getByRole("dialog", { name: "New capture" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Text or note").fill(note);
  await dialog.getByRole("button", { name: "Save to inbox" }).click();

  await expect(
    page.getByRole("status").filter({ hasText: "Added to your inbox." }),
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);

  const recentCaptures = page.getByRole("region", { name: "Recent captures" });
  await expect(recentCaptures.getByText(note, { exact: true })).toBeVisible();

  await page.reload();
  await expect(
    page
      .getByRole("region", { name: "Recent captures" })
      .getByText(note, { exact: true }),
  ).toBeVisible();
});

test("capture dialog supports Escape, restores focus and rejects malformed URLs", async ({ page }) => {
  await page.goto("/");

  const trigger = page.getByRole("button", { name: "New capture" });
  await trigger.click();

  const dialog = page.getByRole("dialog", { name: "New capture" });
  const linkUrl = dialog.getByLabel("Link URL");
  await expect(linkUrl).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click();
  const reopenedDialog = page.getByRole("dialog", { name: "New capture" });
  const reopenedLinkUrl = reopenedDialog.getByLabel("Link URL");
  await reopenedLinkUrl.fill("not-a-valid-url");

  const captureRequests: string[] = [];
  page.on("request", (request) => {
    const requestUrl = new URL(request.url());
    if (request.method() === "POST" && requestUrl.pathname === "/api/captures") {
      captureRequests.push(request.url());
    }
  });

  expect(
    await reopenedLinkUrl.evaluate((input) => (input as HTMLInputElement).validity.typeMismatch),
  ).toBe(true);
  await reopenedDialog.getByRole("button", { name: "Save to inbox" }).click();
  expect(captureRequests).toHaveLength(0);
});

test("Inbox shows a recoverable error when its first request fails", async ({ page }) => {
  let failFirstRequest = true;

  await page.route("**/api/inbox**", async (route) => {
    const request = route.request();
    if (
      failFirstRequest &&
      request.method() === "GET" &&
      new URL(request.url()).pathname === "/api/inbox"
    ) {
      failFirstRequest = false;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "E2E_TEMPORARY_FAILURE",
            message: "Temporary E2E inbox failure.",
          },
        }),
      });
      return;
    }

    await route.continue();
  });

  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("We couldn’t load your inbox");

  const successfulRetry = page.waitForResponse((response) => {
    const responseUrl = new URL(response.url());
    return (
      response.request().method() === "GET" &&
      responseUrl.pathname === "/api/inbox" &&
      response.status() === 200
    );
  });

  await page.getByRole("button", { name: "Try again" }).click();
  await successfulRetry;
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("Inbox has no horizontal overflow on phone, tablet or desktop", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your inbox" })).toBeVisible();

  const viewports = [
    { name: "phone", width: 390, height: 844 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "desktop", width: 1440, height: 900 },
  ];

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const documentWidth = Math.max(
              document.documentElement.scrollWidth,
              document.body.scrollWidth,
            );
            return documentWidth <= window.innerWidth;
          }),
        { message: `Expected no horizontal overflow at the ${viewport.name} viewport` },
      )
      .toBe(true);
  }
});
