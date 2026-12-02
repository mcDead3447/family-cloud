const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Transform } = require('stream');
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

class EncryptedDiskStorage {
  constructor(opts) {
    this.getDestination = opts.destination;
    this.getFilename = opts.filename;
  }

  _handleFile(req, file, cb) {
    this.getDestination(req, file, (err, destination) => {
      if (err) return cb(err);

      this.getFilename(req, file, async (err, filename) => {
        if (err) return cb(err);

        const finalPath = path.join(destination, filename);
        let originalSize = 0;

        try {
          const key = getMasterKey();
          const iv = crypto.randomBytes(IV_LENGTH);
          const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
          const outStream = fs.createWriteStream(finalPath);

          outStream.write(iv);

          // Промежуточный поток для подсчета исходного размера файла
          const sizeCounter = new Transform({
            transform(chunk, encoding, callback) {
              originalSize += chunk.length;
              callback(null, chunk);
            }
          });

          await pipeline(file.stream, sizeCounter, cipher, outStream, { end: false });

          const authTag = cipher.getAuthTag();
          await new Promise((resolve, reject) => {
            outStream.end(authTag, (endErr) => (endErr ? reject(endErr) : resolve()));
          });

          cb(null, {
            destination,
            filename,
            path: finalPath,
            size: originalSize
          });
        } catch (streamErr) {
          console.error('Ошибка потокового шифрования:', streamErr);
          fs.unlink(finalPath, () => {});
          cb(streamErr);
        }
      });
    });
  }

  _removeFile(req, file, cb) {
    fs.unlink(file.path, cb);
  }
}

async function streamDecryptedFile(filePath, res) {
  const stat = await fs.promises.stat(filePath);
  if (stat.size < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Файл поврежден (слишком маленький размер)');
  }

  const key = getMasterKey();
  const fd = await fs.promises.open(filePath, 'r');
  const iv = Buffer.alloc(IV_LENGTH);
  const authTag = Buffer.alloc(AUTH_TAG_LENGTH);

  try {
    await fd.read(iv, 0, IV_LENGTH, 0);
    await fd.read(authTag, 0, AUTH_TAG_LENGTH, stat.size - AUTH_TAG_LENGTH);
  } finally {
    await fd.close();
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const encryptedStream = fs.createReadStream(filePath, {
    start: IV_LENGTH,
    end: stat.size - AUTH_TAG_LENGTH - 1
  });

  await pipeline(encryptedStream, decipher, res);
}

module.exports = { EncryptedDiskStorage, streamDecryptedFile };
