const DEFAULT_STATE = {
  privacyMode: 'public', // 'public' | 'private'
  privateUsers: [], // ['handle1', 'handle2']
  privateLikes: [] // [{ tweetId, author, text, url, savedAt }]
};

async function ensureDefaults() {
  const current = await chrome.storage.local.get(Object.keys(DEFAULT_STATE));
  const next = { ...DEFAULT_STATE, ...current };
  await chrome.storage.local.set(next);
}

chrome.runtime.onInstalled.addListener(() => {
  ensureDefaults().catch((e) => console.warn('[LikePrivacy] ensureDefaults', e));
});

chrome.runtime.onStartup.addListener(() => {
  ensureDefaults().catch((e) => console.warn('[LikePrivacy] ensureDefaults', e));
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handler = {
    async getState() {
      try {
        const stored = await chrome.storage.local.get(Object.keys(DEFAULT_STATE));
        sendResponse({ ...DEFAULT_STATE, ...stored });
      } catch (e) {
        console.warn('[LikePrivacy] getState error', e);
        sendResponse({ ...DEFAULT_STATE });
      }
    },
    async setPreferences() {
      try {
        const { privacyMode, privateUsers } = message || {};
        const trimmedUsers = Array.isArray(privateUsers)
          ? privateUsers
              .map((u) => u.trim())
              .filter(Boolean)
              .map((u) => u.replace(/^@/, '').toLowerCase())
          : [];
        const next = {};
        if (privacyMode === 'public' || privacyMode === 'private') {
          next.privacyMode = privacyMode;
        }
        next.privateUsers = trimmedUsers;
        await chrome.storage.local.set(next);
        sendResponse({ ok: true });
      } catch (e) {
        console.warn('[LikePrivacy] setPreferences error', e);
        sendResponse({ ok: false, reason: 'set_preferences_error' });
      }
    },
    async savePrivateLike() {
      try {
        const { tweetId, author, text, url } = message || {};
        if (!tweetId) {
          sendResponse({ ok: false, reason: 'missing_tweet_id' });
          return;
        }
        const stored = await chrome.storage.local.get('privateLikes');
        const likes = Array.isArray(stored.privateLikes) ? stored.privateLikes : [];
        const existingIdx = likes.findIndex((l) => l.tweetId === tweetId);
        const entry = {
          tweetId,
          author: author || '',
          text: text || '',
          url: url || '',
          savedAt: Date.now()
        };
        if (existingIdx >= 0) {
          likes[existingIdx] = entry;
        } else {
          likes.unshift(entry);
        }
        const MAX_LIKES = 500;
        const trimmed = likes.slice(0, MAX_LIKES);
        await chrome.storage.local.set({ privateLikes: trimmed });
        sendResponse({ ok: true, saved: entry });
      } catch (e) {
        console.warn('[LikePrivacy] savePrivateLike error', e);
        sendResponse({ ok: false, reason: 'save_error' });
      }
    },
    async exportData() {
      try {
        const data = await chrome.storage.local.get(Object.keys(DEFAULT_STATE));
        const payload = { ...DEFAULT_STATE, ...data };
        const json = JSON.stringify(payload, null, 2);
        sendResponse({ ok: true, json });
      } catch (e) {
        console.warn('[LikePrivacy] exportData error', e);
        sendResponse({ ok: false, reason: 'export_error' });
      }
    },
    async importData() {
      try {
        const { json } = message || {};
        if (!json) {
          sendResponse({ ok: false, reason: 'missing_json' });
          return;
        }
        const imported = JSON.parse(json);
        const next = {};
        if (imported.privacyMode === 'public' || imported.privacyMode === 'private') {
          next.privacyMode = imported.privacyMode;
        }
        if (Array.isArray(imported.privateUsers)) {
          next.privateUsers = imported.privateUsers
            .map((u) => String(u).trim())
            .filter(Boolean)
            .map((u) => u.replace(/^@/, '').toLowerCase());
        }
        if (Array.isArray(imported.privateLikes)) {
          const MAX_LIKES = 500;
          next.privateLikes = imported.privateLikes
            .filter((l) => l && l.tweetId)
            .slice(0, MAX_LIKES)
            .map((l) => ({
              tweetId: String(l.tweetId),
              author: String(l.author || '').toLowerCase(),
              text: String(l.text || ''),
              url: String(l.url || ''),
              savedAt: Number(l.savedAt) || Date.now()
            }));
        }
        await chrome.storage.local.set(next);
        sendResponse({ ok: true, imported: Object.keys(next).length });
      } catch (e) {
        console.warn('[LikePrivacy] importData error', e);
        sendResponse({ ok: false, reason: 'import_error', error: String(e) });
      }
    },
    async deleteLike(payload) {
      try {
        const { tweetId } = payload || {};
        if (!tweetId) {
          sendResponse({ ok: false, reason: 'missing_tweet_id' });
          return;
        }
        const stored = await chrome.storage.local.get('privateLikes');
        const likes = Array.isArray(stored.privateLikes) ? stored.privateLikes : [];
        const filtered = likes.filter((l) => l.tweetId !== tweetId);
        await chrome.storage.local.set({ privateLikes: filtered });
        sendResponse({ ok: true });
      } catch (e) {
        console.warn('[LikePrivacy] deleteLike error', e);
        sendResponse({ ok: false, reason: 'delete_error' });
      }
    },
    async deleteAllLikes() {
      try {
        await chrome.storage.local.set({ privateLikes: [] });
        sendResponse({ ok: true });
      } catch (e) {
        console.warn('[LikePrivacy] deleteAllLikes error', e);
        sendResponse({ ok: false, reason: 'delete_all_error' });
      }
    }
  }[message?.type];

  if (handler) {
    handler();
    return true; // keep message channel open for async response
  }
  return undefined;
});


