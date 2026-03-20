# Binance Square Subtitle Capture

Chrome extension scaffold for capturing Binance Square live subtitles, with a strong emphasis on debugging unknown WebSocket payloads.

## Included pieces

- `content.js`: hooks `window.WebSocket` at `document_start`, records Agora/Binance socket activity, decodes string/blob/arraybuffer messages, and recursively inspects nested JSON/base64 payloads for subtitle-like fields.
- `background.js`: stores subtitles + recent debug events in `chrome.storage.local` and broadcasts live updates to the side panel.
- `sidebar.html` / `sidebar.js` / `sidebar.css`: side panel UI for status, subtitles, raw event inspection, transcript copy, and TXT download.
- `manifest.json`: MV3 manifest configured for Binance + Agora permissions.

## How to load

1. Open Chrome and go to `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this repository folder.
4. Open a Binance Square live page.
5. Click the extension action to open the side panel.

## How to verify subtitle availability

1. Confirm the live actually has subtitles enabled in the player UI (look for a `CC` or subtitle toggle).
2. Open DevTools on the live page and filter Network by **WS**.
3. Look at Agora/Binance sockets and compare the frame traffic with the extension's **Recent Events** section.
4. If subtitles never appear but socket messages do, inspect the JSON preview/base64 samples in the panel to identify the real subtitle structure.

## Notes about extraction

The extractor intentionally does not assume a single schema like:

```json
{
  "_type": "on_data_stream",
  "_message": { "payload": "base64..." }
}
```

Instead, it:

- decodes plain strings, blobs, and array buffers,
- attempts UTF-8 / Latin-1 text decoding,
- attempts JSON parsing,
- attempts base64 decoding for long payload-looking strings,
- recursively searches for keys such as `subtitle`, `caption`, `transcript`, `text`, `content`, `utterance`, or `sentence`,
- prefers English locales such as `en`, `en-US`, and `english`.

## Known limitation

If the live stream does not publish subtitle/caption data at all, the extension can only prove that by showing socket traffic without any subtitle-like payloads. In that case, the blocker is upstream availability rather than the local capture flow.
