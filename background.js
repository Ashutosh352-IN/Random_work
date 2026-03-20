const STORAGE_KEY = 'subtitleCaptureState';
const MAX_SUBTITLES = 500;
const MAX_EVENTS = 250;

const defaultState = () => ({
  subtitles: [],
  events: [],
  status: {
    connectedSockets: 0,
    lastAgoraSocketUrl: null,
    lastMessageAt: null,
    lastSubtitleAt: null,
    pageUrl: null
  }
});

async function getState() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return stored[STORAGE_KEY] ?? defaultState();
}

async function setState(nextState) {
  await chrome.storage.local.set({ [STORAGE_KEY]: nextState });
  return nextState;
}

function clamp(list, max) {
  return list.slice(-max);
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  await setState(defaultState());
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) {
    return false;
  }

  (async () => {
    const state = await getState();
    const now = new Date().toISOString();

    switch (message.type) {
      case 'subtitle-capture:event': {
        const nextState = {
          ...state,
          events: clamp(
            [
              ...state.events,
              {
                ...message.payload,
                senderTabId: sender.tab?.id ?? null,
                createdAt: message.payload?.createdAt ?? now
              }
            ],
            MAX_EVENTS
          ),
          status: {
            ...state.status,
            pageUrl: sender.tab?.url ?? state.status.pageUrl,
            lastMessageAt: now,
            lastAgoraSocketUrl:
              message.payload?.socketUrl ?? state.status.lastAgoraSocketUrl,
            connectedSockets:
              typeof message.payload?.connectedSockets === 'number'
                ? message.payload.connectedSockets
                : state.status.connectedSockets
          }
        };

        await setState(nextState);
        await chrome.runtime.sendMessage({ type: 'subtitle-capture:state', payload: nextState }).catch(() => {});
        sendResponse({ ok: true });
        break;
      }

      case 'subtitle-capture:subtitle': {
        const nextState = {
          ...state,
          subtitles: clamp(
            [
              ...state.subtitles,
              {
                ...message.payload,
                senderTabId: sender.tab?.id ?? null,
                createdAt: message.payload?.createdAt ?? now
              }
            ],
            MAX_SUBTITLES
          ),
          status: {
            ...state.status,
            pageUrl: sender.tab?.url ?? state.status.pageUrl,
            lastMessageAt: now,
            lastSubtitleAt: now,
            lastAgoraSocketUrl:
              message.payload?.socketUrl ?? state.status.lastAgoraSocketUrl
          }
        };

        await setState(nextState);
        await chrome.runtime.sendMessage({ type: 'subtitle-capture:state', payload: nextState }).catch(() => {});
        sendResponse({ ok: true });
        break;
      }

      case 'subtitle-capture:get-state': {
        sendResponse({ ok: true, payload: state });
        break;
      }

      case 'subtitle-capture:clear': {
        const nextState = defaultState();
        await setState(nextState);
        await chrome.runtime.sendMessage({ type: 'subtitle-capture:state', payload: nextState }).catch(() => {});
        sendResponse({ ok: true });
        break;
      }

      default:
        sendResponse({ ok: false, error: 'Unknown message type' });
    }
  })();

  return true;
});
