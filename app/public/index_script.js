let isRegister = false;
let currentPreviewUrl = null;
let lastFocusedElement = null;

// ================================
// ТЕМА
// ================================

function applyTheme(theme) {
  const selectedTheme = theme === 'dark' ? 'dark' : 'light';

  document.documentElement.dataset.theme = selectedTheme;

  const icon = selectedTheme === 'dark' ? '☀️' : '🌙';
  const label = selectedTheme === 'dark' ? 'Светлая тема' : 'Тёмная тема';

  document.querySelectorAll('.theme-toggle').forEach((button) => {
    const iconEl = button.querySelector('.theme-icon');
    const labelEl = button.querySelector('.theme-label');

    if (iconEl) iconEl.textContent = icon;
    if (labelEl) labelEl.textContent = label;
  });

  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) {
    themeColor.content = selectedTheme === 'dark' ? '#111522' : '#f3f6fc';
  }
}

function toggleTheme() {
  const currentTheme = document.documentElement.dataset.theme || 'light';
  const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';

  localStorage.setItem('family-cloud-theme', nextTheme);
  applyTheme(nextTheme);
}

function initTheme() {
  const savedTheme = localStorage.getItem('family-cloud-theme');

  const systemPrefersDark =
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;

  applyTheme(savedTheme || (systemPrefersDark ? 'dark' : 'light'));
}

// ================================
// АВТОРИЗАЦИЯ
// ================================

function toggleMode() {
  isRegister = !isRegister;

  document.getElementById('auth-title').innerText = isRegister
    ? 'Регистрация нового члена семьи'
    : 'Вход в семейное хранилище';

  document.getElementById('auth-btn').innerText = isRegister
    ? 'Создать аккаунт'
    : 'Войти';

  document.getElementById('toggle-btn').innerText = isRegister
    ? 'Уже есть аккаунт? Войти'
    : 'Нет аккаунта? Регистрация';

  document.getElementById('invite').classList.toggle('hidden', !isRegister);
  document.getElementById('auth-error').innerText = '';
  document.getElementById('auth-error').className = 'message-box';
}

async function submitAuth() {
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;
  const inviteCode = document.getElementById('invite').value;
  const url = isRegister ? '/api/register' : '/api/login';
  const msgEl = document.getElementById('auth-error');

  try {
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
      await checkSession();
    }
  } catch (err) {
    msgEl.className = 'message-box error';
    msgEl.innerText = 'Не удалось связаться с сервером';
  }
}

// ================================
// ФОРМАТИРОВАНИЕ
// ================================

function formatBytes(bytes) {
  const value = Number(bytes);

  if (!Number.isFinite(value) || value <= 0) return '0 Б';

  const k = 1024;
  const sizes = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  const i = Math.min(
    Math.floor(Math.log(value) / Math.log(k)),
    sizes.length - 1
  );

  return parseFloat((value / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function getFileExtension(filename) {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot + 1).toLowerCase() : '';
}

function getFileIcon(filename) {
  const ext = getFileExtension(filename);

  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic'].includes(ext)) return '🖼️';
  if (['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(ext)) return '🎬';
  if (['mp3', 'wav', 'flac', 'ogg', 'm4a'].includes(ext)) return '🎵';
  if (['pdf', 'doc', 'docx', 'txt', 'md', 'xls', 'xlsx', 'csv'].includes(ext)) return '📄';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return '📦';

  return '📁';
}

function canPreview(filename) {
  const ext = getFileExtension(filename);

  return [
    'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp',
    'pdf',
    'mp4', 'webm',
    'mp3', 'wav', 'ogg', 'm4a',
    'txt', 'md', 'json', 'xml', 'csv', 'log',
    'js', 'css', 'html', 'htm', 'svg'
  ].includes(ext);
}

// ================================
// СТАТИСТИКА ХРАНИЛИЩА
// ================================

function updateStorageUI(myUsed, othersUsed, freeSpace) {
  myUsed = Number(myUsed) || 0;
  othersUsed = Number(othersUsed) || 0;
  freeSpace = Number(freeSpace) || 0;

  const total = myUsed + othersUsed + freeSpace;
  if (total <= 0) return;

  document.getElementById('bar-my').style.width =
    (myUsed / total * 100).toFixed(2) + '%';

  document.getElementById('bar-others').style.width =
    (othersUsed / total * 100).toFixed(2) + '%';

  document.getElementById('stat-my').innerText = formatBytes(myUsed);
  document.getElementById('stat-others').innerText = formatBytes(othersUsed);
  document.getElementById('stat-free').innerText = formatBytes(freeSpace);
}

// ================================
// СЕССИЯ
// ================================

async function checkSession() {
  try {
    const res = await fetch('/api/me');

    if (res.ok) {
      const user = await res.json();

      document.getElementById('auth-section').classList.add('hidden');
      document.getElementById('cloud-section').classList.remove('hidden');

      document.getElementById('user-display').innerText = user.username;
      document.getElementById('user-avatar').innerText =
        (user.username || 'U').charAt(0).toUpperCase();

      updateStorageUI(user.myUsed, user.othersUsed, user.freeSpace);

      await loadFiles();
    } else {
      document.getElementById('auth-section').classList.remove('hidden');
      document.getElementById('cloud-section').classList.add('hidden');
    }
  } catch (err) {
    document.getElementById('auth-section').classList.remove('hidden');
    document.getElementById('cloud-section').classList.add('hidden');
    document.getElementById('auth-error').innerText =
      'Не удалось подключиться к серверу';
  }
}

// ================================
// СПИСОК ФАЙЛОВ
// ================================

async function loadFiles() {
  const list = document.getElementById('files-list');
  const clearBtn = document.getElementById('clear-btn');

  try {
    const res = await fetch('/api/files');

    if (!res.ok) throw new Error('Не удалось получить список файлов');

    const files = await res.json();

    list.replaceChildren();

    if (!Array.isArray(files) || files.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerText = 'Здесь пока пусто. Загрузите свой первый файл!';
      list.appendChild(empty);
      clearBtn.classList.add('hidden');
      return;
    }

    clearBtn.classList.remove('hidden');

    for (const file of files) {
      const row = document.createElement('div');
      row.className = 'file-row';

      const main = document.createElement('div');
      main.className = 'file-main';

      const icon = document.createElement('div');
      icon.className = 'file-icon';
      icon.innerText = getFileIcon(file.original_name);

      const meta = document.createElement('div');
      meta.className = 'file-meta';

      const name = document.createElement('div');
      name.className = 'file-name';
      name.textContent = file.original_name;
      name.title = file.original_name;

      const size = document.createElement('div');
      size.className = 'file-size';

      const dateStr = new Date(file.created_at).toLocaleDateString('ru-RU');
      size.textContent = `${formatBytes(file.size)} • ${dateStr}`;

      meta.append(name, size);
      main.append(icon, meta);

      const actions = document.createElement('div');
      actions.className = 'file-actions';

      if (canPreview(file.original_name)) {
        const previewBtn = document.createElement('button');
        previewBtn.type = 'button';
        previewBtn.className = 'preview-button';
        previewBtn.textContent = 'Просмотр';
        previewBtn.addEventListener('click', () => openPreview(file));
        actions.append(previewBtn);
      }

      const download = document.createElement('a');
      download.href = `/api/files/${encodeURIComponent(file.id)}/download`;
      download.className = 'download-link';
      download.textContent = 'Скачать';

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'danger-outline';
      deleteBtn.textContent = 'Удалить';
      deleteBtn.addEventListener('click', () =>
        deleteFile(file.id, file.original_name)
      );

      actions.append(download, deleteBtn);
      row.append(main, actions);
      list.appendChild(row);
    }
  } catch (err) {
    list.replaceChildren();

    const error = document.createElement('div');
    error.className = 'empty-state error';
    error.textContent = err.message || 'Ошибка загрузки списка файлов';

    list.appendChild(error);
  }
}

// ================================
// ПРЕДПРОСМОТР
// ================================

function showPreviewMessage(message) {
  const el = document.getElementById('preview-message');
  el.textContent = message;
  el.classList.remove('hidden');
}

async function openPreview(file) {
  closePreview(false);
  lastFocusedElement = document.activeElement;

  const modal = document.getElementById('preview-modal');
  const content = document.getElementById('preview-content');
  const title = document.getElementById('preview-title');
  const subtitle = document.getElementById('preview-subtitle');
  const message = document.getElementById('preview-message');
  const download = document.getElementById('preview-download');

  const url = `/api/files/${encodeURIComponent(file.id)}/preview`;

  title.textContent = file.original_name;
  subtitle.textContent =
    `${formatBytes(file.size)} • ${new Date(file.created_at).toLocaleDateString('ru-RU')}`;

  content.replaceChildren();
  message.textContent = '';
  message.classList.add('hidden');

  download.href = `/api/files/${encodeURIComponent(file.id)}/download`;
  download.setAttribute('download', file.original_name);

  modal.classList.remove('hidden');
  document.body.classList.add('modal-open');
  document.getElementById('preview-close').focus();

  const ext = getFileExtension(file.original_name);

  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) {
    const img = document.createElement('img');
    img.className = 'preview-image';
    img.alt = file.original_name;
    img.src = url;

    img.addEventListener('error', () =>
      showPreviewMessage('Не удалось загрузить изображение.')
    );

    content.appendChild(img);
    return;
  }

  if (ext === 'pdf') {
    const frame = document.createElement('iframe');
    frame.className = 'preview-frame';
    frame.title = `Предпросмотр: ${file.original_name}`;
    frame.src = url;

    content.appendChild(frame);
    return;
  }

  if (['mp4', 'webm'].includes(ext)) {
    const video = document.createElement('video');
    video.className = 'preview-media';
    video.controls = true;
    video.preload = 'metadata';
    video.src = url;

    video.addEventListener('error', () =>
      showPreviewMessage(
        'Браузер не смог воспроизвести это видео или формат кодека не поддерживается.'
      )
    );

    content.appendChild(video);
    return;
  }

  if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) {
    const audio = document.createElement('audio');
    audio.className = 'preview-audio';
    audio.controls = true;
    audio.preload = 'metadata';
    audio.src = url;

    audio.addEventListener('error', () =>
      showPreviewMessage(
        'Браузер не смог воспроизвести этот аудиофайл или формат кодека не поддерживается.'
      )
    );

    content.appendChild(audio);
    return;
  }

  const textExtensions = [
    'txt', 'md', 'json', 'xml', 'csv', 'log',
    'js', 'css', 'html', 'htm', 'svg'
  ];

  if (textExtensions.includes(ext)) {
    const pre = document.createElement('pre');
    pre.className = 'preview-text';
    pre.textContent = 'Загрузка текста...';
    content.appendChild(pre);

    try {
      const response = await fetch(url);

      if (!response.ok) {
        throw new Error('Сервер не смог подготовить предпросмотр');
      }

      const text = await response.text();

      if (modal.classList.contains('hidden')) return;

      pre.textContent = text;
    } catch (err) {
      pre.textContent = '';
      showPreviewMessage(
        err.message || 'Не удалось загрузить текстовый файл.'
      );
    }

    return;
  }

  showPreviewMessage('Предпросмотр этого формата пока не поддерживается.');
}

function closePreview(restoreFocus = true) {
  const modal = document.getElementById('preview-modal');
  const content = document.getElementById('preview-content');

  if (!modal || modal.classList.contains('hidden')) return;

  const media = content.querySelectorAll('video, audio');

  media.forEach((element) => {
    element.pause();
    element.removeAttribute('src');
    element.load();
  });

  content.replaceChildren();
  modal.classList.add('hidden');
  document.body.classList.remove('modal-open');

  if (currentPreviewUrl) {
    URL.revokeObjectURL(currentPreviewUrl);
    currentPreviewUrl = null;
  }

  if (
    restoreFocus &&
    lastFocusedElement &&
    typeof lastFocusedElement.focus === 'function'
  ) {
    lastFocusedElement.focus();
  }
}

// ================================
// ЗАГРУЗКА ФАЙЛОВ
// ================================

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

  xhr.onload = async () => {
    document.getElementById('file-input').value = '';

    if (xhr.status === 201) {
      statusEl.innerText = 'Файл успешно загружен и зашифрован!';
      await checkSession();

      setTimeout(() => {
        progressWrap.classList.add('hidden');
      }, 2500);
    } else {
      let errorMessage = 'Ошибка загрузки файла';

      try {
        const data = JSON.parse(xhr.responseText);
        if (data.error) errorMessage = data.error;
      } catch (_) {}

      statusEl.innerText = errorMessage;
    }
  };

  xhr.onerror = () => {
    statusEl.innerText = 'Ошибка соединения с сервером';
  };

  xhr.send(formData);
}

// ================================
// УДАЛЕНИЕ ФАЙЛОВ
// ================================

async function deleteFile(id, name) {
  if (!confirm(`Удалить файл «${name}»?`)) return;

  try {
    const res = await fetch(
      `/api/files/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );

    if (res.ok) {
      await checkSession();
    } else {
      alert('Не удалось удалить файл');
    }
  } catch (err) {
    alert('Ошибка соединения с сервером');
  }
}

async function clearStorage() {
  if (!confirm('Безвозвратно удалить ВСЕ ваши файлы из облака?')) return;

  try {
    const res = await fetch('/api/files', { method: 'DELETE' });

    if (res.ok) {
      await checkSession();
    } else {
      alert('Не удалось очистить хранилище');
    }
  } catch (err) {
    alert('Ошибка соединения с сервером');
  }
}

// ================================
// ВЫХОД
// ================================

async function logout() {
  closePreview(false);
  await fetch('/api/logout', { method: 'POST' });
  await checkSession();
}

// ================================
// ОБРАБОТЧИКИ СОБЫТИЙ
// ================================

// Выбор файла и Drag & Drop

const fileInput = document.getElementById('file-input');
const dropZone = document.getElementById('drop-zone');

fileInput.addEventListener('change', (e) => {
  if (e.target.files.length) {
    uploadFile(e.target.files[0]);
  }
});

dropZone.addEventListener('click', () => fileInput.click());

dropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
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

  if (e.dataTransfer.files.length) {
    uploadFile(e.dataTransfer.files[0]);
  }
});

// Закрытие предпросмотра

document.getElementById('preview-close').addEventListener('click', () => {
  closePreview();
});

document.getElementById('preview-modal').addEventListener('click', (e) => {
  if (e.target.id === 'preview-modal') {
    closePreview();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closePreview();
  }
});

// Вход по Enter

document.getElementById('auth-section').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    submitAuth();
  }
});

// ================================
// ЗАПУСК
// ================================

initTheme();
checkSession();