(() => {
  const DEFAULT_STATE = {
    privacyMode: 'public',
    privateUsers: [],
    privateLikes: []
  };

  const state = { ...DEFAULT_STATE };
  let toggleButton = null; // トグルボタンの参照を保持

  const SELECTORS = {
    tweetArticle: 'article[data-testid="tweet"]',
    likeButton:
      '[data-testid="like"], [data-testid="unlike"], [data-testid="likeButton"], [data-testid="unlikeButton"], [data-testid$="-like"], [data-testid$="-unlike"], [aria-label*="いいね"], [aria-label*="Like"]',
    tweetText: 'div[data-testid="tweetText"]',
    tweetLink: 'a[href*="/status/"]'
  };

  function log(...args) {
    console.debug('[LikePrivacy]', ...args);
  }

  function sendMessage(message) {
    if (!(chrome?.runtime?.sendMessage)) {
      return Promise.reject(new Error('runtime.sendMessage unavailable'));
    }
    return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve));
  }

  async function loadStateFallback() {
    try {
      const data = await chrome.storage?.local?.get?.(Object.keys(DEFAULT_STATE));
      return { ...DEFAULT_STATE, ...(data || {}) };
    } catch {
      return { ...DEFAULT_STATE };
    }
  }

  async function bootstrapState() {
    // 先にローカルを読む（メッセージング失敗時に備える）
    const local = await loadStateFallback();
    log('bootstrapState: local storage', local);
    state.privacyMode = local.privacyMode || DEFAULT_STATE.privacyMode;
    state.privateUsers = Array.isArray(local.privateUsers) ? local.privateUsers : [];
    state.privateLikes = Array.isArray(local.privateLikes) ? local.privateLikes : [];
    log('bootstrapState: state after local', state);

    // バックグラウンドから取得できれば上書き
    try {
      const res = await sendMessage({ type: 'getState' });
      if (res) {
        log('bootstrapState: background response', res);
        state.privacyMode = res.privacyMode || DEFAULT_STATE.privacyMode;
        state.privateUsers = Array.isArray(res.privateUsers) ? res.privateUsers : [];
        state.privateLikes = Array.isArray(res.privateLikes) ? res.privateLikes : [];
        log('bootstrapState: state after background', state);
      }
    } catch (e) {
      log('getState fallback', e);
    }
    
    // 状態が読み込まれたらトグルを更新
    if (toggleButton) {
      renderToggle();
    }
  }

  function injectStyles() {
    if (document.getElementById('like-privacy-style')) return;
    const style = document.createElement('style');
    style.id = 'like-privacy-style';
    style.textContent = `
      .lpt-toggle {
        position: fixed;
        top: 96px;
        right: 16px;
        z-index: 9999;
        background: rgba(15, 20, 25, 0.9);
        color: #fff;
        padding: 10px 14px;
        border-radius: 999px;
        font-size: 13px;
        font-weight: 600;
        box-shadow: 0 4px 16px rgba(0,0,0,0.2);
        cursor: pointer;
        user-select: none;
      }
      .lpt-toggle.is-private {
        background: #d9304f;
      }
      .lpt-badge {
        display: inline-block;
        margin-left: 8px;
        padding: 2px 6px;
        border-radius: 6px;
        background: #ffd166;
        color: #4a2c00;
        font-size: 11px;
        font-weight: 700;
      }
      .lpt-card-private {
        outline: 2px solid #d9304f;
        outline-offset: -2px;
        position: relative;
      }
      .lpt-card-private::after {
        content: '非公開いいね';
        position: absolute;
        top: 8px;
        right: 12px;
        background: #d9304f;
        color: #fff;
        padding: 2px 8px;
        border-radius: 8px;
        font-size: 11px;
        font-weight: 700;
      }
    `;
    document.head.appendChild(style);
  }

  function renderToggle() {
    if (!toggleButton) return;
    const isPrivate = state.privacyMode === 'private';
    log('render toggle: isPrivate =', isPrivate, 'state.privacyMode =', state.privacyMode);
    toggleButton.textContent = isPrivate ? 'いいね: 非公開' : 'いいね: 公開';
    toggleButton.classList.toggle('is-private', isPrivate);
  }

  function createToggle() {
    if (document.querySelector('.lpt-toggle')) {
      toggleButton = document.querySelector('.lpt-toggle');
      renderToggle(); // 既存のトグルボタンの状態を更新
      return;
    }
    const btn = document.createElement('div');
    btn.className = 'lpt-toggle';
    btn.setAttribute('role', 'button');
    btn.setAttribute('aria-label', 'Like Privacy Toggle');
    toggleButton = btn;

    async function persistPreferencesLocal() {
      try {
        await chrome.storage?.local?.set?.({
          privacyMode: state.privacyMode,
          privateUsers: state.privateUsers
        });
      } catch (e) {
        log('persistPreferencesLocal error', e);
      }
    }

    btn.addEventListener('click', async () => {
      const oldMode = state.privacyMode;
      state.privacyMode = state.privacyMode === 'private' ? 'public' : 'private';
      log('toggle clicked: changing from', oldMode, 'to', state.privacyMode);
      renderToggle(); // 即座にUIを更新
      try {
        const res = await sendMessage({
          type: 'setPreferences',
          privacyMode: state.privacyMode,
          privateUsers: state.privateUsers
        });
        log('setPreferences response', res);
        if (!res?.ok) {
          log('setPreferences failed, fallback to local', res);
          await persistPreferencesLocal();
        } else {
          // 成功した場合もローカルに保存（念のため）
          await persistPreferencesLocal();
        }
        // 状態を再確認して同期
        const verify = await loadStateFallback();
        log('after toggle: verified storage', verify);
        if (verify.privacyMode !== state.privacyMode) {
          log('WARNING: state mismatch! local:', verify.privacyMode, 'state:', state.privacyMode);
          state.privacyMode = verify.privacyMode;
          renderToggle();
        }
      } catch (e) {
        log('setPreferences error, fallback to local', e);
        await persistPreferencesLocal();
        // エラー後も状態を再確認
        const verify = await loadStateFallback();
        if (verify.privacyMode !== state.privacyMode) {
          state.privacyMode = verify.privacyMode;
          renderToggle();
        }
      }
    });
    renderToggle();
    document.body.appendChild(btn);
  }

  function getTweetInfo(card) {
    if (!card) return null;
    const link = card.querySelector(SELECTORS.tweetLink);
    if (!link) return null;
    try {
      const href = link.getAttribute('href');
      const parts = href.split('/').filter(Boolean);
      const statusIndex = parts.indexOf('status');
      const tweetId = statusIndex >= 0 ? parts[statusIndex + 1] : null;
      const author = statusIndex > 0 ? parts[statusIndex - 1] : '';
      const textNode = card.querySelector(SELECTORS.tweetText);
      const text = textNode ? textNode.innerText.trim() : '';
      const url = new URL(href, location.origin).toString();
      if (!tweetId) return null;
      return { tweetId, author: author.toLowerCase(), text, url };
    } catch (err) {
      log('getTweetInfo error', err);
      return null;
    }
  }

  function shouldMakePrivate(info) {
    if (!info) return false;
    if (state.privacyMode === 'private') return true;
    return state.privateUsers.includes(info.author);
  }

  function markCardPrivate(card) {
    if (!card || card.classList.contains('lpt-card-private')) return;
    card.classList.add('lpt-card-private');
  }

  function upsertLocalLike(entry) {
    const idx = state.privateLikes.findIndex((l) => l.tweetId === entry.tweetId);
    if (idx >= 0) {
      state.privateLikes[idx] = entry;
    } else {
      state.privateLikes.unshift(entry);
    }
  }

  async function savePrivateLikeLocal(entry) {
    try {
      const data = await chrome.storage?.local?.get?.('privateLikes');
      const likes = Array.isArray(data?.privateLikes) ? data.privateLikes : [];
      const existingIdx = likes.findIndex((l) => l.tweetId === entry.tweetId);
      if (existingIdx >= 0) {
        likes[existingIdx] = entry;
      } else {
        likes.unshift(entry);
      }
      const MAX_LIKES = 500;
      const trimmed = likes.slice(0, MAX_LIKES);
      await chrome.storage?.local?.set?.({ privateLikes: trimmed });
      upsertLocalLike(entry);
    } catch (err) {
      log('savePrivateLikeLocal error', err);
    }
  }

  function hydrateBadges() {
    const idSet = new Set(state.privateLikes.map((l) => l.tweetId));
    document.querySelectorAll(SELECTORS.tweetArticle).forEach((card) => {
      const info = getTweetInfo(card);
      if (info && idSet.has(info.tweetId)) {
        markCardPrivate(card);
      }
    });
  }

  function findLikeButton(target) {
    if (!target) return null;
    if (typeof target.closest === 'function') {
      return target.closest(SELECTORS.likeButton);
    }
    return null;
  }

  async function handleLikeInteraction(event) {
    const likeButton = findLikeButton(event.target);
    if (!likeButton) return;
    const card = likeButton.closest(SELECTORS.tweetArticle);
    const info = getTweetInfo(card);
    if (!info) return;
    if (!shouldMakePrivate(info)) return;
    event.preventDefault();
    event.stopPropagation();
    markCardPrivate(card);
    try {
      const res = await sendMessage({ type: 'savePrivateLike', ...info });
      if (res?.ok && res.saved) {
        upsertLocalLike(res.saved);
      } else {
        log('savePrivateLike failed', res);
        await savePrivateLikeLocal(info);
      }
    } catch (e) {
      log('savePrivateLike error', e);
      await savePrivateLikeLocal(info);
    }
    hydrateBadges();
  }

  function observeTimeline() {
    const observer = new MutationObserver(() => {
      hydrateBadges();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function watchStorageChanges() {
    // ストレージの変更を監視して状態を同期
    chrome.storage?.onChanged?.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      log('storage changed', changes);
      if (changes.privacyMode) {
        state.privacyMode = changes.privacyMode.newValue || DEFAULT_STATE.privacyMode;
        renderToggle();
        log('privacyMode synced from storage:', state.privacyMode);
      }
      if (changes.privateUsers) {
        state.privateUsers = Array.isArray(changes.privateUsers.newValue) 
          ? changes.privateUsers.newValue 
          : [];
      }
      if (changes.privateLikes) {
        state.privateLikes = Array.isArray(changes.privateLikes.newValue) 
          ? changes.privateLikes.newValue 
          : [];
        hydrateBadges();
      }
    });
  }

  async function init() {
    log('init: starting');
    injectStyles();
    createToggle(); // トグルボタンを作成（状態は後で更新される）
    await bootstrapState(); // 状態を読み込んでトグルを更新
    log('init: state after bootstrap', state);
    hydrateBadges();
    observeTimeline();
    watchStorageChanges(); // ストレージ変更を監視
    document.addEventListener('click', handleLikeInteraction, true);
    document.addEventListener('pointerdown', handleLikeInteraction, true);
    log('init: completed');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();


