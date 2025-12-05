(() => {
  const modeInputs = Array.from(document.querySelectorAll('input[name="mode"]'));
  const userList = document.getElementById('userList');
  const saveBtn = document.getElementById('saveBtn');
  const exportBtn = document.getElementById('exportBtn');
  const importBtn = document.getElementById('importBtn');
  const importFile = document.getElementById('importFile');
  const filterUser = document.getElementById('filterUser');
  const clearFilterBtn = document.getElementById('clearFilterBtn');
  const deleteAllBtn = document.getElementById('deleteAllBtn');
  const selectAllCheckbox = document.getElementById('selectAllCheckbox');
  const deleteSelectedBtn = document.getElementById('deleteSelectedBtn');
  const likesList = document.getElementById('likesList');
  const likesCount = document.getElementById('likesCount');
  const status = document.getElementById('status');

  let allLikes = [];
  let filteredLikes = [];
  const selectedTweetIds = new Set();

  function showStatus(text, timeout = 1800) {
    status.textContent = text;
    if (timeout) {
      setTimeout(() => {
        status.textContent = '';
      }, timeout);
    }
  }

  function sendMessage(message) {
    return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve));
  }

  async function loadState() {
    const res = await sendMessage({ type: 'getState' });
    const mode = res?.privacyMode === 'private' ? 'private' : 'public';
    modeInputs.forEach((input) => {
      input.checked = input.value === mode;
    });
    const users = Array.isArray(res?.privateUsers) ? res.privateUsers : [];
    userList.value = users.join('\n');
    allLikes = Array.isArray(res?.privateLikes) ? res.privateLikes : [];
    selectedTweetIds.clear(); // 状態をリロードしたら選択をクリア
    applyFilter();
  }

  async function saveState() {
    const mode =
      modeInputs.find((input) => input.checked)?.value === 'private' ? 'private' : 'public';
    const users = userList.value
      .split('\n')
      .map((u) => u.trim())
      .filter(Boolean)
      .map((u) => u.replace(/^@/, '').toLowerCase());
    await sendMessage({ type: 'setPreferences', privacyMode: mode, privateUsers: users });
    showStatus('保存しました');
  }

  async function exportData() {
    const res = await sendMessage({ type: 'exportData' });
    if (!res?.ok) {
      showStatus('エクスポートに失敗しました', 2000);
      return;
    }
    const blob = new Blob([res.json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const date = new Date().toISOString().slice(0, 10);
    a.download = `like-privacy-export-${date}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showStatus('JSON を保存しました');
  }

  async function importData() {
    const file = importFile.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const res = await sendMessage({ type: 'importData', json: text });
      if (!res?.ok) {
        showStatus(`インポートに失敗しました: ${res?.reason || '不明なエラー'}`, 3000);
        return;
      }
      showStatus(`インポート成功: ${res.imported || 0}件のデータを読み込みました`, 3000);
      await loadState(); // 状態を再読み込み
    } catch (e) {
      showStatus(`インポートエラー: ${e.message}`, 3000);
    }
    importFile.value = ''; // リセット
  }

  function formatDate(timestamp) {
    if (!timestamp) return '日付不明';
    const date = new Date(timestamp);
    return date.toLocaleString('ja-JP', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function applyFilter() {
    const filter = filterUser.value.trim().toLowerCase();
    if (filter) {
      filteredLikes = allLikes.filter((like) =>
        like.author.toLowerCase().includes(filter)
      );
    } else {
      filteredLikes = [...allLikes];
    }
    renderLikesList();
  }

  async function deleteLike(tweetId) {
    if (!confirm('この非公開いいねを削除しますか？')) return;
    const res = await sendMessage({ type: 'deleteLike', tweetId });
    if (!res?.ok) {
      showStatus('削除に失敗しました', 2000);
      return;
    }
    showStatus('削除しました');
    await loadState();
  }

  async function deleteAllLikes() {
    if (!confirm('すべての非公開いいねを削除しますか？この操作は取り消せません。')) return;
    const res = await sendMessage({ type: 'deleteAllLikes' });
    if (!res?.ok) {
      showStatus('削除に失敗しました', 2000);
      return;
    }
    showStatus('すべて削除しました');
    selectedTweetIds.clear();
    await loadState();
  }

  async function deleteSelectedLikes() {
    const ids = Array.from(selectedTweetIds);
    if (ids.length === 0) return;
    if (!confirm(`${ids.length}件の非公開いいねを削除しますか？`)) return;
    
    try {
      // 個別に削除（background.jsで一括削除ハンドラーを追加しても良いが、シンプルに個別削除をループ）
      let successCount = 0;
      for (const tweetId of ids) {
        const res = await sendMessage({ type: 'deleteLike', tweetId });
        if (res?.ok) {
          successCount++;
        }
      }
      showStatus(`${successCount}件を削除しました`);
      selectedTweetIds.clear();
      await loadState();
    } catch (e) {
      showStatus('削除に失敗しました', 2000);
    }
  }

  function updateSelectionUI() {
    const checkedCount = selectedTweetIds.size;
    deleteSelectedBtn.disabled = checkedCount === 0;
    
    // 全選択チェックボックスの状態を更新
    if (filteredLikes.length === 0) {
      selectAllCheckbox.checked = false;
      selectAllCheckbox.indeterminate = false;
    } else {
      const filteredIds = new Set(filteredLikes.map(l => l.tweetId));
      const filteredSelectedCount = Array.from(selectedTweetIds).filter(id => filteredIds.has(id)).length;
      selectAllCheckbox.checked = filteredSelectedCount === filteredLikes.length && filteredLikes.length > 0;
      selectAllCheckbox.indeterminate = filteredSelectedCount > 0 && filteredSelectedCount < filteredLikes.length;
    }
  }

  function toggleSelectAll() {
    const isChecked = selectAllCheckbox.checked;
    const filteredIds = filteredLikes.map(l => l.tweetId);
    
    if (isChecked) {
      filteredIds.forEach(id => selectedTweetIds.add(id));
    } else {
      filteredIds.forEach(id => selectedTweetIds.delete(id));
    }
    updateSelectionUI();
    renderLikesList(); // チェックボックスの状態を更新するために再レンダリング
  }

  function toggleSelectLike(tweetId) {
    if (selectedTweetIds.has(tweetId)) {
      selectedTweetIds.delete(tweetId);
    } else {
      selectedTweetIds.add(tweetId);
    }
    updateSelectionUI();
  }

  function renderLikesList() {
    likesCount.textContent = `全${allLikes.length}件 / 表示${filteredLikes.length}件${selectedTweetIds.size > 0 ? ` / 選択${selectedTweetIds.size}件` : ''}`;

    if (filteredLikes.length === 0) {
      if (allLikes.length === 0) {
        likesList.innerHTML = '<div class="empty-state">非公開いいねはまだありません</div>';
      } else {
        likesList.innerHTML = '<div class="empty-state">フィルタに一致するいいねがありません</div>';
      }
      updateSelectionUI();
      return;
    }

    likesList.innerHTML = filteredLikes
      .map((like) => {
        const text = like.text || '(テキストなし)';
        const author = like.author || '(不明)';
        const url = like.url || '#';
        const date = formatDate(like.savedAt);
        const isSelected = selectedTweetIds.has(like.tweetId);
        return `
          <div class="like-item">
            <input type="checkbox" class="like-item-checkbox" data-tweet-id="${escapeHtml(like.tweetId)}" ${isSelected ? 'checked' : ''} />
            <div class="like-item-content">
              <div class="like-item-header">
                <span class="like-item-author">@${author}</span>
                <span class="like-item-date">${date}</span>
              </div>
              <div class="like-item-text">${escapeHtml(text)}</div>
              <a href="${escapeHtml(url)}" target="_blank" class="like-item-link">${escapeHtml(url)}</a>
              <div class="like-item-actions">
                <button class="delete-btn" data-tweet-id="${escapeHtml(like.tweetId)}">削除</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    // チェックボックスのイベントリスナーを追加
    likesList.querySelectorAll('.like-item-checkbox').forEach((checkbox) => {
      checkbox.addEventListener('change', (e) => {
        const tweetId = e.target.getAttribute('data-tweet-id');
        if (tweetId) {
          toggleSelectLike(tweetId);
        }
      });
    });

    // 削除ボタンのイベントリスナーを追加
    likesList.querySelectorAll('.delete-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const tweetId = e.target.getAttribute('data-tweet-id');
        if (tweetId) {
          deleteLike(tweetId);
        }
      });
    });

    updateSelectionUI();
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  saveBtn.addEventListener('click', () => {
    saveState().catch(() => showStatus('保存に失敗しました', 2000));
  });

  exportBtn.addEventListener('click', () => {
    exportData().catch(() => showStatus('エクスポートに失敗しました', 2000));
  });

  importBtn.addEventListener('click', () => {
    importFile.click();
  });

  importFile.addEventListener('change', () => {
    importData().catch(() => showStatus('インポートに失敗しました', 2000));
  });

  filterUser.addEventListener('input', () => {
    applyFilter();
  });

  clearFilterBtn.addEventListener('click', () => {
    filterUser.value = '';
    applyFilter();
  });

  deleteAllBtn.addEventListener('click', () => {
    deleteAllLikes().catch(() => showStatus('削除に失敗しました', 2000));
  });

  selectAllCheckbox.addEventListener('change', () => {
    toggleSelectAll();
  });

  deleteSelectedBtn.addEventListener('click', () => {
    deleteSelectedLikes().catch(() => showStatus('削除に失敗しました', 2000));
  });

  loadState();
})();
