# Phone-to-PIE sharing

This is the lightweight phone capture path. It does not connect to WhatsApp, monitor notifications, run a native phone app or require a WhatsApp Business account.

## Android: install PIE as a share target

1. Open PIE in Chrome on your phone using the private HTTPS address for your PIE server.
2. Install the website from Chrome's menu (for example, **Install app** or **Add to Home screen**, depending on the browser version).
3. Open WhatsApp, Instagram, YouTube or another app, choose **Share**, and select **PIE**.
4. PIE receives the shared title, text and URL, saves one content item per unique link (in the order received), then returns to the Inbox. A text-only share becomes a note.

Android share implementations do not always populate the URL field. PIE also looks for URLs in the shared title and text.

The initial share target deliberately does not accept files. The existing upload route requires a saved content ID and validated asset handling; file sharing will be added only when the canonical source-message and asset workflow can preserve the file safely.

## iPhone: make a Shortcuts share action

Create a Shortcut once:

1. In Apple's **Shortcuts** app, create a new Shortcut and enable **Show in Share Sheet** in its details.
2. Set the accepted input types to URLs and text (or broader input, then convert the input to text).
3. Add **Get Contents of URL**. Set its URL to `https://YOUR-PRIVATE-PIE-HOST/api/captures/share`.
4. Set the method to **POST** and the request body to **JSON**:
   - `text`: the Shortcut Input (or the text representation of it).
   - Optionally add `title` when you have a separate title.
   - For a single URL you can use `url`; a URL embedded in `text` is also detected.
5. Optionally show the response or a notification when the request completes.

Now use the iPhone Share button in WhatsApp or another app and select the Shortcut. The Shortcut sends the selected content to PIE; it does not alter or delete the original WhatsApp message.

## Private network and security

- The PIE server must be reachable from your phone. The default Docker Compose port binding is loopback-only, so it is not directly reachable from another device.
- Use a private HTTPS route into the machine (for example, a VPN such as Tailscale with its HTTPS proxy/Serve feature). Do not expose the unauthenticated local PIE web/API port directly to the public internet.
- The PWA and Shortcut send to the same-origin/private PIE host. No external content service or WhatsApp credentials are involved.
- This first slice stores shared URLs and text through the existing capture API. It does not automatically download protected Instagram/YouTube media, read group history, or delete messages from WhatsApp.
- Each share submission is idempotent. Re-sharing an identical payload is treated as a retry; distinct shares that normalize to the same URL are attached as additional source observations using the existing capture behavior.

## Current scope

Supported now: one or more HTTP(S) links, shared title/text and text-only notes.

Deferred: direct file/attachment share, archive import, message-level bundles from #53, optional official WhatsApp Business webhooks and eligible Groups API support. The share endpoint preserves the shared event identifier in the existing source-record provenance fields so that a later message-bundle implementation can map it without replacing the content/asset model.
