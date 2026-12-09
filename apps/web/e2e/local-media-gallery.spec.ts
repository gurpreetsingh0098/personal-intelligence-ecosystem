import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

function crc32(value: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of value) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) === 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, checksum]);
}

function createPng(color: [number, number, number]): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header[8] = 8;
  header[9] = 2;

  const row = Buffer.from([0, ...color, ...color]);
  const imageData = Buffer.concat([row, row]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(imageData)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function createImageCapture(request: APIRequestContext) {
  const id = randomUUID();
  const note = `PIE local-media E2E ${id}`;
  const firstFilename = `first-${id}.png`;
  const secondFilename = `second-${id}.png`;

  const captureResponse = await request.post("/api/captures", {
    data: { text: note },
    headers: { "Idempotency-Key": `media-e2e-${id}` },
  });
  expect(captureResponse.status()).toBe(201);
  const capture = (await captureResponse.json()) as { item?: { id?: string } };
  const contentId = capture.item?.id;
  if (typeof contentId !== "string") {
    throw new Error("The capture API did not return a content item ID.");
  }

  const uploads = [
    { filename: firstFilename, bytes: createPng([220, 40, 70]) },
    { filename: secondFilename, bytes: createPng([30, 130, 220]) },
  ];
  for (const upload of uploads) {
    const response = await request.post(`/api/inbox/${contentId}/assets`, {
      data: upload.bytes,
      headers: {
        "Content-Type": "image/png",
        "X-File-Name": encodeURIComponent(upload.filename),
      },
    });
    expect(response.status()).toBe(201);
  }

  return { note, firstFilename, secondFilename };
}

async function openImageGallery(page: Page, note: string) {
  await page.goto("/");
  const recentCaptures = page.getByRole("region", { name: "Recent captures" });
  const captureRow = recentCaptures.getByRole("button").filter({ hasText: note });
  await expect(captureRow).toBeVisible();
  await captureRow.click();

  const gallery = page.getByRole("region", { name: "Local media previews" });
  await expect(gallery.getByRole("heading", { name: "Previews and playback" })).toBeVisible();
  return page.getByRole("region", { name: "Image slideshow" });
}

test("local image slideshow preserves upload order and supports keyboard navigation after reload", async ({
  page,
  request,
}) => {
  const { note, firstFilename, secondFilename } = await createImageCapture(request);
  const viewer = await openImageGallery(page, note);
  const previous = viewer.getByRole("button", { name: "Previous image" });
  const next = viewer.getByRole("button", { name: "Next image" });

  await expect(viewer.getByRole("img", { name: firstFilename })).toBeVisible();
  await expect(viewer.getByText("1 / 2", { exact: true })).toBeVisible();
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();

  await next.focus();
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(viewer.getByRole("img", { name: secondFilename })).toBeVisible();
  await expect(viewer.getByText("2 / 2", { exact: true })).toBeVisible();
  await expect(next).toBeDisabled();

  await previous.focus();
  await page.keyboard.press("Enter");
  await expect(viewer.getByRole("img", { name: firstFilename })).toBeVisible();

  await page.reload();
  const reopenedViewer = await openImageGallery(page, note);
  await expect(reopenedViewer.getByRole("img", { name: firstFilename })).toBeVisible();
  await expect(reopenedViewer.getByText("1 / 2", { exact: true })).toBeVisible();
});

test("local image slideshow supports touch swipe and has no responsive overflow with reduced motion", async ({
  page,
  request,
}) => {
  const { note, secondFilename } = await createImageCapture(request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const viewer = await openImageGallery(page, note);

  expect(
    await page.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches),
  ).toBe(true);

  await viewer.evaluate((element) => {
    const dispatchTouch = (type: "touchstart" | "touchend", clientX: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "changedTouches", {
        value: [{ clientX }],
      });
      element.dispatchEvent(event);
    };
    dispatchTouch("touchstart", 260);
    dispatchTouch("touchend", 180);
  });

  await expect(viewer.getByRole("img", { name: secondFilename })).toBeVisible();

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
