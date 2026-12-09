import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test.use({ timezoneId: "Asia/Kolkata" });

interface InboxSnapshot {
  total: number;
  ids: string[];
}

async function readInboxSnapshot(page: import("@playwright/test").Page): Promise<InboxSnapshot> {
  return page.evaluate(async () => {
    const response = await fetch("/api/inbox", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Inbox request failed with HTTP ${response.status}`);
    const payload: unknown = await response.json();
    if (
      typeof payload !== "object" ||
      payload === null ||
      !("items" in payload) ||
      !Array.isArray(payload.items) ||
      !("total" in payload) ||
      typeof payload.total !== "number"
    ) {
      throw new Error("Inbox response did not match its expected shape.");
    }
    const ids = payload.items.flatMap((item: unknown) => {
      if (typeof item !== "object" || item === null || !("id" in item) || typeof item.id !== "string") {
        return [];
      }
      return [item.id];
    });
    return { total: payload.total, ids };
  });
}

test("WhatsApp export preview is read-only until explicit import and preserves its source-message context", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your inbox" })).toBeVisible();

  const beforePreview = await readInboxSnapshot(page);
  const conversationLabel = `PIE E2E ${randomUUID().slice(0, 8)}`;
  const exportBytes = await readFile(
    new URL("../../api/tests/fixtures/whatsapp-export/android-export.txt", import.meta.url),
  );

  await page.getByRole("button", { name: "Import WhatsApp" }).click();
  const dialog = page.getByRole("dialog", { name: "Import WhatsApp chat" });
  await expect(dialog).toBeVisible();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: `WhatsApp Chat with ${conversationLabel}.txt`,
    mimeType: "text/plain",
    buffer: exportBytes,
  });

  await expect(dialog.getByText(`WhatsApp Chat with ${conversationLabel}.txt`)).toBeVisible();

  const previewRequests: number[] = [];
  const commitRequests: number[] = [];
  page.on("request", (request) => {
    const requestUrl = new URL(request.url());
    if (request.method() !== "POST") return;
    if (requestUrl.pathname === "/api/imports/whatsapp/preview") previewRequests.push(1);
    if (requestUrl.pathname === "/api/imports/whatsapp/commit") commitRequests.push(1);
  });

  const previewResponsePromise = page.waitForResponse((response) => {
    const responseUrl = new URL(response.url());
    return response.request().method() === "POST" && responseUrl.pathname === "/api/imports/whatsapp/preview";
  });
  await dialog.getByRole("button", { name: "Preview export" }).click();
  const previewResponse = await previewResponsePromise;
  expect(previewResponse.status()).toBe(200);

  const previewPayload: unknown = await previewResponse.json();
  expect(previewPayload).toMatchObject({
    preview: { messageCount: 8, urlCount: 2, duplicateMessageCount: 0 },
  });
  const preview = dialog.getByRole("region", { name: "WhatsApp export preview" });
  await expect(preview).toBeVisible();
  await expect(preview.getByRole("heading", { name: conversationLabel })).toBeVisible();
  await expect(preview.getByText("Happy New Year 🎉")).toBeVisible();
  await expect(
    preview.getByText("Compare https://example.com/one, then https://example.com/two."),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Import 8 messages" })).toBeEnabled();

  // Preview must not write source messages, content items or assets.
  expect(previewRequests).toHaveLength(1);
  expect(commitRequests).toHaveLength(0);
  expect(await readInboxSnapshot(page)).toEqual(beforePreview);

  const commitResponsePromise = page.waitForResponse((response) => {
    const responseUrl = new URL(response.url());
    return response.request().method() === "POST" && responseUrl.pathname === "/api/imports/whatsapp/commit";
  });
  await dialog.getByRole("button", { name: "Import 8 messages" }).click();
  const commitResponse = await commitResponsePromise;
  expect(commitResponse.status()).toBe(201);
  await expect(dialog).toHaveCount(0);

  await expect(
    page.getByRole("status").filter({ hasText: "Imported 8 WhatsApp messages, 2 links and 0 attachments." }),
  ).toBeVisible();

  const recentCaptures = page.getByRole("region", { name: "Recent captures" });
  const importedMessage = recentCaptures.getByText("Happy New Year 🎉", { exact: true }).first();
  await expect(importedMessage).toBeVisible();
  await importedMessage.click();
  await expect(page.getByRole("heading", { name: "Source history" })).toBeVisible();
  await expect(page.getByText("From Asha")).toBeVisible();

  await page.getByRole("button", { name: /Timeline/ }).click();
  await expect(page.getByRole("heading", { name: "Timeline" })).toBeVisible();
  const messageGroup = page
    .locator(".timeline-group")
    .filter({ hasText: conversationLabel })
    .filter({ hasText: "Happy New Year 🎉" });
  await expect(messageGroup).toBeVisible();
  await expect(page.locator(".timeline-day-header").filter({ hasText: "December 31, 2025" })).toBeVisible();
  await expect(page.locator(".timeline-day-header").filter({ hasText: "January 1, 2026" })).toBeVisible();
  await expect(
    messageGroup.locator(".timeline-group-header").getByRole("heading", { name: "Asha" }),
  ).toBeVisible();
  await expect(messageGroup.locator(".timeline-message-text")).toContainText("Happy New Year 🎉");
  await expect(messageGroup.getByRole("button", { name: /WhatsApp message — Asha/ })).toBeVisible();

  const wallGroupCount = await page.locator(".timeline-wall .timeline-group").count();
  const wallCardCount = await page.locator(".timeline-wall .timeline-card").count();
  await page.getByRole("button", { name: /List/ }).click();
  await expect(page.locator(".timeline-list").first()).toBeVisible();
  await expect(page.locator(".timeline-list .timeline-group")).toHaveCount(wallGroupCount);
  await expect(page.locator(".timeline-list .timeline-card")).toHaveCount(wallCardCount);
  await page.getByRole("button", { name: /Wall/ }).click();
  await expect(page.locator(".timeline-wall").first()).toBeVisible();
  await expect(page.locator(".timeline-wall .timeline-group")).toHaveCount(wallGroupCount);
  await expect(page.locator(".timeline-wall .timeline-card")).toHaveCount(wallCardCount);

  await messageGroup.getByRole("button", { name: /WhatsApp message — Asha/ }).click();
  const timelineDetail = page.getByRole("dialog", { name: "WhatsApp message — Asha" });
  await expect(timelineDetail).toBeVisible();
  const sourceDate = timelineDetail.locator(".timeline-detail-header > div > p").last();
  await expect(sourceDate).toContainText("9:41 PM");
  await expect(sourceDate).toContainText("timezone not provided");
  const originalSourceMessage = timelineDetail.getByRole("region", { name: "Original source message" });
  await expect(originalSourceMessage.getByText("Happy New Year 🎉", { exact: true })).toBeVisible();
  await expect(timelineDetail.locator(".timeline-detail-text")).toHaveCount(0);
  const closeTimelineDetail = timelineDetail.getByRole("button", { name: "Close Timeline detail" });
  await expect(closeTimelineDetail).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(closeTimelineDetail).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(timelineDetail).toHaveCount(0);
  await expect(messageGroup.getByRole("button", { name: /WhatsApp message — Asha/ })).toBeFocused();

  const viewports = [
    { name: "desktop", width: 1440, height: 900 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "mobile", width: 390, height: 844 },
  ];
  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await expect(page.getByRole("button", { name: /Timeline/ })).toBeVisible();
    await expect(page.locator(".timeline-workspace")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `Timeline should not overflow horizontally at ${viewport.name} width (${viewport.width}px).`,
    ).toBe(true);
  }

  await page
    .locator(".timeline-wall .timeline-group")
    .filter({ hasText: conversationLabel })
    .locator(".timeline-card")
    .filter({ hasText: "Happy New Year 🎉" })
    .getByRole("button")
    .click();
  const mobileDetail = page.getByRole("dialog", { name: "WhatsApp message — Asha" });
  await expect(mobileDetail).toBeVisible();
  const mobileDialogBounds = await mobileDetail.boundingBox();
  if (!mobileDialogBounds) throw new Error("Timeline detail dialog has no visible bounds.");
  expect(mobileDialogBounds.x).toBeGreaterThanOrEqual(0);
  expect(mobileDialogBounds.x + mobileDialogBounds.width).toBeLessThanOrEqual(391);
  await page.keyboard.press("Escape");
  await expect(mobileDetail).toHaveCount(0);
});
