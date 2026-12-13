import * as crypto from 'crypto';

export interface EncryptedChatPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export function redactSensitiveChatContent(content: string): string {
  return content
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL_REDACTED]')
    .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, '[PHONE_REDACTED]')
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[CARD_REDACTED]');
}

function getDataKey(): Buffer | undefined {
  const raw = process.env.CENTINELA_CHAT_DATA_KEY;
  if (!raw) return undefined;
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  try {
    const decoded = Buffer.from(raw, 'base64');
    return decoded.length === 32 ? decoded : undefined;
  } catch {
    return undefined;
  }
}

export function encryptChatContent(content: string): EncryptedChatPayload | undefined {
  const key = getDataKey();
  if (!key) return undefined;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(redactSensitiveChatContent(content), 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

export function encryptSecretContent(content: string): EncryptedChatPayload | undefined {
  const key = getDataKey();
  if (!key) return undefined;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(content, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}
