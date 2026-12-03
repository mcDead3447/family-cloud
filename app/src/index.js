const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const argon2 = require('argon2');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { pool, initDB } = require('./db');
const { EncryptedDiskStorage, streamDecryptedFile } = require('./cryptoStream');

const app = express();
const PORT = process.env.PORT || 3000;
const STORAGE_DIR = process.env.STORAGE_DIR || '/storage';

function getPreviewContentType(filename) {
  const ext = path.extname(filename).toLowerCase();

  const types = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',

    '.pdf': 'application/pdf',

    '.mp4': 'video/mp4',
    '.webm': 'video/webm',

    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.m4a': 'audio/mp4',

    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/plain; charset=utf-8',
    '.json': 'text/plain; charset=utf-8',
    '.xml': 'text/plain; charset=utf-8',
    '.csv': 'text/plain; charset=utf-8',
    '.log': 'text/plain; charset=utf-8',
    '.js': 'text/plain; charset=utf-8',
    '.css': 'text/plain; charset=utf-8',
    '.html': 'text/plain; charset=utf-8',
    '.htm': 'text/plain; charset=utf-8',
    '.svg': 'text/plain; charset=utf-8'
  };

  return types[ext] || null;
}

app.set('trust proxy', 1);

// Заголовки безопасности
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, '../public')));

// Защита от перебора паролей (максимум 10 попыток за 15 минут)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Слишком много попыток входа. Попробуйте через 15 минут.' }
});

// Middleware проверки авторизации по HttpOnly Cookie
function requireAuth(req, res, next) {
  const token = req.cookies.auth_token;
  if (!token) return res.status(401).json({ error: 'Требуется авторизация' });

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.clearCookie('auth_token');
    return res.status(401).json({ error: 'Сессия истекла' });
  }
}

// Настройка Multer для потокового сохранения и шифровки файлов на диск
const storage = new EncryptedDiskStorage({
  destination: (req, file, cb) => {
    const userDir = path.join(STORAGE_DIR, `user_${req.user.id}`);
    fs.mkdirSync(userDir, { recursive: true });
    cb(null, userDir);
  },
  filename: (req, file, cb) => {
    const fileId = crypto.randomUUID();
    req.generatedFileId = fileId;
    cb(null, `${fileId}.enc`);
  }
});
const upload = multer({ storage });

// 1. Регистрация (только по секретному коду)
app.post('/api/register', authLimiter, async (req, res) => {
  const { username, password, inviteCode } = req.body;

  if (!username || !password || !inviteCode) {
    return res.status(400).json({ error: 'Заполните все поля' });
  }
  if (inviteCode !== process.env.FAMILY_INVITE_CODE) {
    return res.status(403).json({ error: 'Неверный семейный инвайт-код' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Пароль должен быть не менее 8 символов' });
  }

  try {
    const hash = await argon2.hash(password);
    const result = await pool.query(
      'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username',
      [username.trim(), hash]
    );
    res.status(201).json({ message: 'Аккаунт создан', user: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Такой логин уже занят' });
    }
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при регистрации' });
  }
});

// 2. Вход в систему
app.post('/api/login', authLimiter, async (req, res) => {
  const { username, password } = req.body;

  try {
    const result = await pool.query('SELECT * FROM users WHERE username = $1', [username?.trim()]);
    const user = result.rows[0];

    if (!user || !(await argon2.verify(user.password_hash, password))) {
      return res.status(401).json({ error: 'Неверный логин или пароль' });
    }

    const token = jwt.sign(
      { id: user.id, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.cookie('auth_token', token, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000
    });

    res.json({ message: 'Успешный вход', username: user.username });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера при входе' });
  }
});

// 3. Выход и проверка текущей сессии
app.post('/api/logout', (req, res) => {
  res.clearCookie('auth_token');
  res.json({ message: 'Вы вышли из системы' });
});

app.get('/api/me', requireAuth, async (req, res) => {
  try {
    // Считаем объем файлов текущего пользователя
    const myRes = await pool.query(
      'SELECT COALESCE(SUM(size), 0) AS used FROM files WHERE owner_id = $1',
      [req.user.id]
    );
    // Считаем объем файлов остальных пользователей
    const othersRes = await pool.query(
      'SELECT COALESCE(SUM(size), 0) AS used FROM files WHERE owner_id != $1',
      [req.user.id]
    );

    // Получаем реальное свободное место на разделе диска в Linux
    const diskStats = await fs.promises.statfs(STORAGE_DIR);
    const freeSpace = Number(diskStats.bavail) * Number(diskStats.bsize);

    res.json({
      id: req.user.id,
      username: req.user.username,
      myUsed: Number(myRes.rows[0].used),
      othersUsed: Number(othersRes.rows[0].used),
      freeSpace
    });
  } catch (err) {
    console.error('Ошибка получения статистики диска:', err);
    res.status(500).json({ error: 'Ошибка получения данных о хранилище' });
  }
});


// 4. Загрузка файла
app.post('/api/files/upload', requireAuth, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не выбран' });

  const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');

  try {
    await pool.query(
      `INSERT INTO files (id, owner_id, original_name, storage_path, mime_type, size)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [req.generatedFileId, req.user.id, originalName, req.file.path, req.file.mimetype, req.file.size]
    );
    res.status(201).json({ message: 'Файл загружен' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сохранения метаданных файла' });
  }
});

// 5. Список файлов текущего пользователя
app.get('/api/files', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, original_name, size, created_at FROM files WHERE owner_id = $1 ORDER BY created_at DESC',
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка получения списка файлов' });
  }
});

// 6. Предпросмотр файла
app.get('/api/files/:id/preview', requireAuth, async (req, res) => {
  try {
    if (req.headers.range) {
      return res
        .status(416)
        .set('Accept-Ranges', 'none')
        .end();
    }

    const result = await pool.query(
      'SELECT * FROM files WHERE id = $1 AND owner_id = $2',
      [req.params.id, req.user.id]
    );

    const file = result.rows[0];

    if (!file || !fs.existsSync(file.storage_path)) {
      return res.status(404).json({
        error: 'Файл не найден или нет доступа'
      });
    }

    const contentType = getPreviewContentType(file.original_name);

    if (!contentType) {
      return res.status(415).json({
        error: 'Предпросмотр этого формата пока не поддерживается'
      });
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', file.size);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Accept-Ranges', 'none');

    await streamDecryptedFile(file.storage_path, res);

  } catch (err) {
    console.error('Ошибка предпросмотра файла:', err);

    if (!res.headersSent) {
      res.status(500).json({
        error: 'Ошибка расшифровки файла'
      });
    } else {
      res.destroy(err);
    }
  }
});

// 7. Безопасное скачивание файла с проверкой владельца
app.get('/api/files/:id/download', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM files WHERE id = $1 AND owner_id = $2',
      [req.params.id, req.user.id]
    );
    const file = result.rows[0];

    if (!file || !fs.existsSync(file.storage_path)) {
      return res.status(404).json({ error: 'Файл не найден или нет доступа' });
    }

    const encodedName = encodeURIComponent(file.original_name);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedName}`);
    res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
    res.setHeader('Content-Length', file.size);

    await streamDecryptedFile(file.storage_path, res);
  } catch (err) {
    console.error('Ошибка при расшифровке/скачивании файла:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Ошибка целостности или расшифровки файла' });
    }
  }
});

// 8. Удаление одного конкретного файла
app.delete('/api/files/:id', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM files WHERE id = $1 AND owner_id = $2',
      [req.params.id, req.user.id]
    );
    const file = result.rows[0];

    if (!file) {
      return res.status(404).json({ error: 'Файл не найден или нет прав на удаление' });
    }

    if (fs.existsSync(file.storage_path)) {
      await fs.promises.unlink(file.storage_path);
    }

    await pool.query('DELETE FROM files WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);

    res.json({ message: 'Файл удален' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка при удалении файла' });
  }
});

// 9. Полная очистка хранилища текущего пользователя
app.delete('/api/files', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT storage_path FROM files WHERE owner_id = $1',
      [req.user.id]
    );

    for (const row of result.rows) {
      if (fs.existsSync(row.storage_path)) {
        await fs.promises.unlink(row.storage_path);
      }
    }

    await pool.query('DELETE FROM files WHERE owner_id = $1', [req.user.id]);

    res.json({ message: 'Хранилище полностью очищено' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка при очистке хранилища' });
  }
});

// Запуск сервера после инициализации БД
initDB().then(() => {
  app.listen(PORT, () => console.log(`Family Cloud running on port ${PORT}`));
}).catch(err => {
  console.error('Failed to initialize database:', err);
  process.exit(1);
});
