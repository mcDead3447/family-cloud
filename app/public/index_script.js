let isRegister = false;

    function toggleMode() {
      isRegister = !isRegister;
      document.getElementById('auth-title').innerText = isRegister ? 'Регистрация' : 'Вход в семейное облако';
      document.getElementById('auth-btn').innerText = isRegister ? 'Создать аккаунт' : 'Войти';
      document.getElementById('toggle-btn').innerText = isRegister ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Регистрация';
      document.getElementById('invite').classList.toggle('hidden', !isRegister);
      document.getElementById('auth-error').innerText = '';
    }

    async function submitAuth() {
      const username = document.getElementById('username').value;
      const password = document.getElementById('password').value;
      const inviteCode = document.getElementById('invite').value;
      const url = isRegister ? '/api/register' : '/api/login';

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, inviteCode })
      });
      const data = await res.json();

      if (!res.ok) {
        document.getElementById('auth-error').innerText = data.error || 'Ошибка';
        return;
      }

      if (isRegister) {
        toggleMode();
        document.getElementById('auth-error').style.color = 'green';
        document.getElementById('auth-error').innerText = 'Аккаунт создан! Теперь войдите.';
      } else {
        checkSession();
      }
    }

    async function checkSession() {
      const res = await fetch('/api/me');
      if (res.ok) {
        const user = await res.json();
        document.getElementById('auth-section').classList.add('hidden');
        document.getElementById('cloud-section').classList.remove('hidden');
        document.getElementById('user-display').innerText = user.username;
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
      if (!files.length) {
        list.innerHTML = '<p>Пока нет загруженных файлов</p>';
        return;
      }
      list.innerHTML = files.map(f => `
        <div class="file-row">
          <span>${f.original_name} (${(f.size / 1024 / 1024).toFixed(2)} МБ)</span>
          <a href="/api/files/${f.id}/download"><button>Скачать</button></a>
        </div>
      `).join('');
    }

    async function uploadFile() {
      const input = document.getElementById('file-input');
      if (!input.files.length) return;
      const formData = new FormData();
      formData.append('file', input.files[0]);

      document.getElementById('upload-status').innerText = 'Загрузка...';
      const res = await fetch('/api/files/upload', { method: 'POST', body: formData });
      if (res.ok) {
        document.getElementById('upload-status').innerText = 'Готово!';
        input.value = '';
        loadFiles();
      } else {
        document.getElementById('upload-status').innerText = 'Ошибка загрузки';
      }
    }

    async function logout() {
      await fetch('/api/logout', { method: 'POST' });
      checkSession();
    }

    checkSession();