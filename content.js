(() => {
  const localeHints = new Set(['en', 'en-us', 'en_us', 'english']);
  const seenSubtitleKeys = new Set();
  const subtitleDedup = new Set();
  let connectedSockets = 0;

  const debug = (label, extra = {}) => {
    sendMessage('subtitle-capture:event', {
      level: 'debug',
      label,
      connectedSockets,
      pageUrl: location.href,
      createdAt: new Date().toISOString(),
      ...extra
    });
  };

  const sendMessage = (type, payload) => {
    try {
      chrome.runtime?.sendMessage?.({ type, payload }).catch?.(() => {});
    } catch (error) {
      console.debug('[subtitle-capture] runtime message failed', error);
    }
  };

  const toBase64 = (bytes) => {
    let binary = '';
    const chunkSize = 0x8000;
    for (let index = 0; index < bytes.length; index += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    }
    return btoa(binary);
  };

  const isLikelyJson = (text) => /^[\[{]/.test(text.trim());

  const decodeBytes = (bytes) => {
    const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const latin1 = new TextDecoder('iso-8859-1', { fatal: false }).decode(bytes);
    return [utf8, latin1].filter(Boolean);
  };

  const tryParseJson = (value) => {
    if (typeof value !== 'string' || !isLikelyJson(value)) {
      return null;
    }

    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  };

  const normalizeText = (value) =>
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim();

  const recordSubtitle = ({ text, locale, path, socketUrl, rawType }) => {
    const normalized = normalizeText(text);
    if (!normalized) {
      return;
    }

    const dedupKey = `${locale || 'unknown'}::${normalized}`;
    if (subtitleDedup.has(dedupKey)) {
      return;
    }

    subtitleDedup.add(dedupKey);
    if (subtitleDedup.size > 2000) {
      const first = subtitleDedup.values().next().value;
      subtitleDedup.delete(first);
    }

    sendMessage('subtitle-capture:subtitle', {
      text: normalized,
      locale: locale || 'unknown',
      path,
      socketUrl,
      rawType,
      createdAt: new Date().toISOString()
    });
  };

  const looksLikeEnglishLocale = (value) => {
    const normalized = normalizeText(value).toLowerCase();
    return localeHints.has(normalized);
  };

  const subtitleKeyPattern = /(subtitle|caption|transcript|text|content|utterance|sentence)/i;
  const localeKeyPattern = /(lang|locale|language)/i;

  const inspectNode = (node, context = {}) => {
    if (node == null) {
      return;
    }

    if (typeof node === 'string') {
      const trimmed = normalizeText(node);
      if (!trimmed) {
        return;
      }

      const parsedJson = tryParseJson(trimmed);
      if (parsedJson) {
        inspectNode(parsedJson, { ...context, path: `${context.path || 'root'}(json)` });
        return;
      }

      if (/^[A-Za-z0-9+/=]{24,}$/.test(trimmed) && trimmed.length % 4 === 0) {
        try {
          const decoded = atob(trimmed);
          inspectNode(decoded, { ...context, path: `${context.path || 'root'}(base64)` });
        } catch {
          // Ignore invalid base64.
        }
      }

      if (context.preferredText && (!context.locale || looksLikeEnglishLocale(context.locale))) {
        recordSubtitle({
          text: trimmed,
          locale: context.locale,
          path: context.path,
          socketUrl: context.socketUrl,
          rawType: context.rawType
        });
      }

      return;
    }

    if (Array.isArray(node)) {
      node.forEach((item, index) => inspectNode(item, { ...context, path: `${context.path || 'root'}[${index}]` }));
      return;
    }

    if (typeof node === 'object') {
      const entries = Object.entries(node);
      let locale = context.locale;

      for (const [key, value] of entries) {
        if (localeKeyPattern.test(key) && typeof value === 'string' && looksLikeEnglishLocale(value)) {
          locale = value;
        }
      }

      for (const [key, value] of entries) {
        const nextContext = {
          ...context,
          locale,
          path: context.path ? `${context.path}.${key}` : key,
          preferredText: subtitleKeyPattern.test(key)
        };

        if (subtitleKeyPattern.test(key)) {
          seenSubtitleKeys.add(key);
        }

        inspectNode(value, nextContext);
      }
    }
  };

  const decodeMessagePayload = async (data) => {
    if (typeof data === 'string') {
      return {
        preview: data.slice(0, 400),
        rawType: 'string',
        parsed: tryParseJson(data) ?? data
      };
    }

    if (data instanceof Blob) {
      const buffer = await data.arrayBuffer();
      return decodeMessagePayload(buffer);
    }

    if (data instanceof ArrayBuffer) {
      const bytes = new Uint8Array(data);
      const textVariants = decodeBytes(bytes);
      const parsed = textVariants.map((variant) => tryParseJson(variant)).find(Boolean) ?? textVariants[0] ?? toBase64(bytes);
      return {
        preview: textVariants[0]?.slice(0, 400) ?? `[binary ${bytes.byteLength} bytes]`,
        rawType: 'arraybuffer',
        parsed,
        base64: toBase64(bytes)
      };
    }

    if (ArrayBuffer.isView(data)) {
      return decodeMessagePayload(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    }

    return {
      preview: String(data).slice(0, 400),
      rawType: typeof data,
      parsed: data
    };
  };

  const shouldInspectSocket = (url) => /agora\.io|binance\.com/i.test(url);

  const hookSocket = (socket, url) => {
    if (!shouldInspectSocket(url)) {
      return socket;
    }

    connectedSockets += 1;
    debug('socket-opened', { socketUrl: url });

    socket.addEventListener('close', () => {
      connectedSockets = Math.max(0, connectedSockets - 1);
      debug('socket-closed', { socketUrl: url });
    });

    socket.addEventListener('error', () => {
      debug('socket-error', { socketUrl: url });
    });

    socket.addEventListener('message', async (event) => {
      const decoded = await decodeMessagePayload(event.data);
      debug('socket-message', {
        socketUrl: url,
        rawType: decoded.rawType,
        preview: decoded.preview,
        base64: decoded.base64,
        subtitleKeysSeen: Array.from(seenSubtitleKeys)
      });

      inspectNode(decoded.parsed, {
        socketUrl: url,
        rawType: decoded.rawType,
        path: 'root'
      });
    });

    return socket;
  };

  const NativeWebSocket = window.WebSocket;
  if (!NativeWebSocket || NativeWebSocket.__subtitleCaptureHooked) {
    return;
  }

  function WrappedWebSocket(url, protocols) {
    const socket = protocols ? new NativeWebSocket(url, protocols) : new NativeWebSocket(url);
    return hookSocket(socket, String(url));
  }

  WrappedWebSocket.prototype = NativeWebSocket.prototype;
  Object.setPrototypeOf(WrappedWebSocket, NativeWebSocket);
  WrappedWebSocket.__subtitleCaptureHooked = true;
  window.WebSocket = WrappedWebSocket;

  debug('hook-installed', { pageUrl: location.href });
})();
