const statusNode = document.querySelector('#status');
const subtitleList = document.querySelector('#subtitleList');
const eventList = document.querySelector('#eventList');
const subtitleCount = document.querySelector('#subtitleCount');
const eventCount = document.querySelector('#eventCount');
const subtitleTemplate = document.querySelector('#subtitleTemplate');
const eventTemplate = document.querySelector('#eventTemplate');

const formatTime = (value) => {
  if (!value) return '—';
  return new Date(value).toLocaleString();
};

const renderStatus = (status = {}) => {
  const entries = [
    ['Page', status.pageUrl || 'No active Binance tab detected'],
    ['Connected sockets', String(status.connectedSockets ?? 0)],
    ['Last Agora socket', status.lastAgoraSocketUrl || '—'],
    ['Last message', formatTime(status.lastMessageAt)],
    ['Last subtitle', formatTime(status.lastSubtitleAt)]
  ];

  statusNode.innerHTML = '';
  for (const [label, value] of entries) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `<div class="label">${label}</div><div class="value">${value}</div>`;
    statusNode.append(card);
  }
};

const renderSubtitles = (items = []) => {
  subtitleCount.textContent = String(items.length);
  subtitleList.innerHTML = '';

  for (const item of items.slice().reverse()) {
    const fragment = subtitleTemplate.content.cloneNode(true);
    fragment.querySelector('.meta').textContent = `${formatTime(item.createdAt)} • ${item.locale || 'unknown'} • ${item.path || 'n/a'}`;
    fragment.querySelector('.text').textContent = item.text || '';
    subtitleList.append(fragment);
  }
};

const renderEvents = (items = []) => {
  eventCount.textContent = String(items.length);
  eventList.innerHTML = '';

  for (const item of items.slice(-50).reverse()) {
    const fragment = eventTemplate.content.cloneNode(true);
    fragment.querySelector('.meta').textContent = `${formatTime(item.createdAt)} • ${item.label || item.level || 'event'}`;
    fragment.querySelector('.text').textContent = JSON.stringify(item, null, 2);
    eventList.append(fragment);
  }
};

const render = (state) => {
  renderStatus(state.status);
  renderSubtitles(state.subtitles);
  renderEvents(state.events);
};

const getState = async () => {
  const response = await chrome.runtime.sendMessage({ type: 'subtitle-capture:get-state' });
  return response?.payload ?? { status: {}, subtitles: [], events: [] };
};

const buildTranscript = (subtitles = []) =>
  subtitles
    .map((item) => `[${formatTime(item.createdAt)}] (${item.locale || 'unknown'}) ${item.text || ''}`)
    .join('\n');

const downloadTranscript = async () => {
  const state = await getState();
  const content = buildTranscript(state.subtitles);
  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  await chrome.downloads.download({
    url,
    filename: `binance-square-subtitles-${Date.now()}.txt`,
    saveAs: true
  });
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

const copyTranscript = async () => {
  const state = await getState();
  await navigator.clipboard.writeText(buildTranscript(state.subtitles));
};

document.querySelector('#downloadBtn').addEventListener('click', () => {
  downloadTranscript().catch(console.error);
});

document.querySelector('#copyBtn').addEventListener('click', () => {
  copyTranscript().catch(console.error);
});

document.querySelector('#clearBtn').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'subtitle-capture:clear' });
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'subtitle-capture:state') {
    render(message.payload);
  }
});

getState().then(render).catch(console.error);
