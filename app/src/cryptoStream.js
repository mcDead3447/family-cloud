const crypto = require('crypto');
const fs = require('fs');
const { pipeline } = require('stream/promises');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function getMasterKey() {
  const hexKey = process.env.ENCRYPTION_KEY;
  if (!hexKey || hexKey.length !== 64) {
    throw new Error('ENCRYPTION_KEY должен быть задан в виде 64 hex-символов (32 байта)');
  }
  return Buffer.from(hexKey, 'hex');
}

// Кастомный движок для Multer: шифрует входящий поток при записи на диск
class EncryptedDiskStorage {
  constructor(opts) {
    this.getDestination = opts.destination;
    this.getFilename = opts.filename;
  }

  _handleFile(req, file, cb) {
    this.getDestination(req, file, (err, destination) => {
      if (err) return cb(err);

      this.getFilename(req, file, (err, filename) => {
        if (err) return cb(err);

        const finalPath = `${destination}/${filename}`;
        const key = getMasterKey();
        const iv = crypto.randomBytes(IV_LENGTH);
        const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
        const outStream = fs.createWriteStream(finalPath);

        let originalSize = 0;

        // 1. Записываем IV (12 байт) в самое начало файла
        outStream.write(iv);

        // Считаем реальный размер исходного файла
        file.stream.on('data', (chunk) => {
          originalSize += chunk.length;
        });

        // 2. Пропускаем поток данных через AES-256-GCM и пишем на диск
        file.stream.pipe(cipher).pipe(outStream, { end: false });

        cipher.on('end', () => {
          // 3. В самый конец файла дописываем Auth Tag (16 байт)
          const authTag = cipher.getAuthTag();
          outStream.end(authTag);
        });

        outStream.on('finish', () => {
          cb(null, {
            destination,
            filename,
            path: finalPath,
            size: originalSize
          });
        });

        const onError = (streamErr) => {
          outStream.destroy();
          fs.unlink(finalPath, () => {}); // Удаляем битый файл при обрыве загрузки
          cb(streamErr);
        };

        file.stream.on('error', onError);
        cipher.on('error', onError);
        outStream.on('error', onError);
      });
    });
  }

  _removeFile(req, file, cb) {
    fs.unlink(file.path, cb);
  }
}

// Потоковая расшифровка файла в HTTP-ответ Express
async function streamDecryptedFile(filePath, res) {
  const stat = await fs.promises.stat(filePath);
  if (stat.size < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Файл поврежден (слишком маленький размер)');
  }

  const key = getMasterKey();

  // 1. Читаем первые 12 байт (IV) и последние 16 байт (Auth Tag)
  const fd = await fs.promises.open(filePath, 'r');
  const iv = Buffer.alloc(IV_LENGTH);
  const authTag = Buffer.alloc(AUTH_TAG_LENGTH);

  try {
    await fd.read(iv, 0, IV_LENGTH, 0);
    await fd.read(authTag, 0, AUTH_TAG_LENGTH, stat.size - AUTH_TAG_LENGTH);
  } finally {
    await fd.close();
  }

  // 2. Настраиваем дешифратор
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  // 3. Читаем только зашифрованное тело файла (между IV и Auth Tag)
  const encryptedStream = fs.createReadStream(filePath, {
    start: IV_LENGTH,
    end: stat.size - AUTH_TAG_LENGTH - 1
  });

  // 4. Расшифровываем и отдаем
  await pipeline(encryptedStream, decipher, res);
}

module.exports = { EncryptedDiskStorage, streamDecryptedFile };
