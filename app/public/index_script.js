let isRegister = false;

function toggleMode() {
  isRegister = !isRegister;
  document.getElementById('auth-title').innerText = isRegister
    ? 'Регистрация нового члена семьи'
    : 'Вход в семейное хранилище';
  document.getElementById('auth-btn').innerText = isRegister ? 'Создать аккаунт' : 'Войти';
  document.getElementById('toggle-btn').innerText = isRegister
    ? 'Уже есть аккаунт? Войти'
    : 'Нет аккаунта? Регистрация';
  document.getElementById('invite').classList.toggle('hidden', !isRegister);
  document.getElementById('auth-error').innerText = '';
}

async function submitAuth() {
  const username = document.getElementById('username').value;
  const password = document.getElementById('password').value;
  const inviteCode = document.getElementById('invite').value;
  const url = isRegister ? '/api/register' : '/api/login';
  const msgEl = document.getElementById('auth-error');

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, inviteCode })
  });
  const data = await res.json();

  if (!res.ok) {
    msgEl.className = 'message-box error';
    msgEl.innerText = data.error || 'Ошибка';
    return;
  }

  if (isRegister) {
    toggleMode();
    msgEl.className = 'message-box success';
    msgEl.innerText = 'Аккаунт создан! Теперь выполните вход.';
  } else {
    checkSession();
  }
}

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 Б';
  const k = 1024;
  const sizes = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function getFileIcon(filename) {
  const ext = filename.split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic'].includes(ext)) return '🖼️';
  if (['mp4', 'mov', 'avi', 'mkv'].includes(ext)) return '🎬';
  if (['mp3', 'wav', 'flac', 'ogg'].includes(ext)) return '🎵';
  if (['pdf', 'doc', 'docx', 'txt', 'xls', 'xlsx'].includes(ext)) return '📄';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return '📦';
  return '📁';
}

function updateStorageUI(myUsed, othersUsed, freeSpace) {
  const total = myUsed + othersUsed + freeSpace;
  if (total <= 0) return;

  const myPercent = (myUsed / total) * 100;
  const othersPercent = (othersUsed / total) * 100;

  document.getElementById('bar-my').style.width = myPercent.toFixed(2) + '%';
  document.getElementById('bar-others').style.width = othersPercent.toFixed(2) + '%';

  document.getElementById('stat-my').innerText = formatBytes(myUsed);
  document.getElementById('stat-others').innerText = formatBytes(othersUsed);
  document.getElementById('stat-free').innerText = formatBytes(freeSpace);
}

async function checkSession() {
  const res = await fetch('/api/me');
  if (res.ok) {
    const user = await res.json();
    document.getElementById('auth-section').classList.add('hidden');
    document.getElementById('cloud-section').classList.remove('hidden');
    document.getElementById('user-display').innerText = user.username;
    document.getElementById('user-avatar').innerText = user.username.charAt(0);
    updateStorageUI(user.myUsed, user.othersUsed, user.freeSpace);
    loadFiles();
  } else {
    document.getElementById('auth-section').classList.remove('hidden');
    document.getElementById('cloud-section').classList.add('hidden');
  }
}

async function loadFiles() {
  const res = await fetch('/api/files');
  const files = await res.json();
  const list = document.getElementById('files-list');
  const clearBtn = document.getElementById('clear-btn');

  if (!files.length) {
    list.innerHTML = '<div class="empty-state">Здесь пока пусто. Загрузите свой первый файл!</div>';
    clearBtn.classList.add('hidden');
    return;
  }

  clearBtn.classList.remove('hidden');
  list.innerHTML = files.map(f => {
    const safeName = f.original_name.replace(/'/g, "\\'").replace(/"/g, '&quot;');
    const dateStr = new Date(f.created_at).toLocaleDateString('ru-RU');
    return `
      <div class="file-row">
        <div class="file-main">
          <div class="file-icon">${getFileIcon(f.original_name)}</div>
          <div class="file-meta">
            <div class="file-name" title="${safeName}">${f.original_name}</div>
            <div class="file-size">${formatBytes(Number(f.size))} • ${dateStr}</div>
          </div>
        </div>
        <div class="file-actions">
          <a href="/api/files/${f.id}/download"><button class="secondary">Скачать</button></a>
          <button class="danger-outline" onclick="deleteFile('${f.id}', '${safeName}')">Удалить</button>
        </div>
      </div>
    `;
  }).join('');
}

function uploadFile(file) {
  if (!file) return;

  const progressWrap = document.getElementById('upload-progress-wrap');
  const statusEl = document.getElementById('upload-status');
  const percentEl = document.getElementById('upload-percent');
  const barFill = document.getElementById('upload-bar-fill');

  progressWrap.classList.remove('hidden');
  statusEl.innerText = `Загрузка: ${file.name}`;
  percentEl.innerText = '0%';
  barFill.style.width = '0%';

  const formData = new FormData();
  formData.append('file', file);

  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/files/upload', true);

  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const pct = Math.round((e.loaded / e.total) * 100);
      percentEl.innerText = pct + '%';
      barFill.style.width = pct + '%';
      if (pct === 100) {
        statusEl.innerText = 'Шифрование AES-256 на сервере...';
      }
    }
  };

  xhr.onload = () => {
    document.getElementById('file-input').value = '';
    if (xhr.status === 201) {
      statusEl.innerText = 'Файл успешно загружен и зашифрован!';
      checkSession();
      setTimeout(() => progressWrap.classList.add('hidden'), 2500);
    } else {
      statusEl.innerText = 'Ошибка загрузки файла';
    }
  };

  xhr.onerror = () => {
    statusEl.innerText = 'Ошибка соединения с сервером';
  };

  xhr.send(formData);
}

async function deleteFile(id, name) {
  if (!confirm(`Удалить файл «${name}»?`)) return;
  const res = await fetch(`/api/files/${id}`, { method: 'DELETE' });
  if (res.ok) checkSession();
}

async function clearStorage() {
  if (!confirm('Безвозвратно удалить ВСЕ ваши файлы из облака?')) return;
  const res = await fetch('/api/files', { method: 'DELETE' });
  if (res.ok) checkSession();
}

async function logout() {
  await fetch('/api/logout', { method: 'POST' });
  checkSession();
}

// Обработка выбора файла и Drag & Drop
const fileInput = document.getElementById('file-input');
const dropZone = document.getElementById('drop-zone');

fileInput.addEventListener('change', (e) => {
  if (e.target.files.length) uploadFile(e.target.files[0]);
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('dragover');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('dragover');
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  if (e.dataTransfer.files.length) uploadFile(e.dataTransfer.files[0]);
});

// Вход по нажатию Enter в форме авторизации
document.getElementById('auth-section').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') submitAuth();
});

checkSession();
