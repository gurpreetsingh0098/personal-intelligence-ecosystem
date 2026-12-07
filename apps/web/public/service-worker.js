globalThis.addEventListener("install", (event) => {
  event.waitUntil(globalThis.skipWaiting());
});

globalThis.addEventListener("activate", (event) => {
  event.waitUntil(globalThis.clients.claim());
});

globalThis.addEventListener("fetch", (event) => {
  const requestUrl = new globalThis.URL(event.request.url);
  if (
    requestUrl.origin !== globalThis.location.origin ||
    requestUrl.pathname !== "/share-target" ||
    event.request.method !== "POST"
  ) {
    return;
  }

  event.respondWith(handleShare(event.request));
});

async function handleShare(request) {
  try {
    const form = await request.formData();
    const payload = {};
    for (const key of ["title", "text", "url"]) {
      const value = form.get(key);
      if (typeof value === "string" && value.trim()) {
        payload[key] = value;
      }
    }

    if (!Object.keys(payload).length) {
      throw new Error("The share did not contain text or a link.");
    }

    const response = await globalThis.fetch("/api/captures/share", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error("The capture API rejected the share.");
    }

    const result = await response.json();
    const captures = Array.isArray(result.captures) ? result.captures : [];
    if (captures.length === 0) {
      throw new Error("The capture API returned no saved items.");
    }

    const duplicates = captures.filter((capture) => capture.duplicate === true).length;
    const destination = new globalThis.URL("/", globalThis.location.origin);
    destination.searchParams.set("share", "success");
    destination.searchParams.set("count", String(captures.length));
    destination.searchParams.set("duplicates", String(duplicates));
    return globalThis.Response.redirect(destination.toString(), 303);
  } catch {
    return globalThis.Response.redirect(
      new globalThis.URL("/?share=failed", globalThis.location.origin).toString(),
      303,
    );
  }
}
