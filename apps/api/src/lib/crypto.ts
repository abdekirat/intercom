import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto"

const ALGO = "aes-256-gcm"
const IV_BYTES = 12
const AUTH_TAG_BYTES = 16

function getKeyBuffer(hexKey: string): Buffer {
  const buf = Buffer.from(hexKey, "hex")
  if (buf.length !== 32) {
    throw new Error("Encryption key must be 32 bytes (64 hex chars)")
  }
  return buf
}

export function encryptSecret(plaintext: string, hexKey: string): string {
  const key = getKeyBuffer(hexKey)
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGO, key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`
}

export function decryptSecret(ciphertext: string, hexKey: string): string {
  const parts = ciphertext.split(":")
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted secret format")
  }
  const [ivHex, tagHex, dataHex] = parts as [string, string, string]
  const key = getKeyBuffer(hexKey)
  const iv = Buffer.from(ivHex, "hex")
  const authTag = Buffer.from(tagHex, "hex")
  const encrypted = Buffer.from(dataHex, "hex")
  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error("Invalid IV or auth tag length")
  }
  const decipher = createDecipheriv(ALGO, key, iv)
  decipher.setAuthTag(authTag)
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
  return decrypted.toString("utf8")
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex")
  const derived = scryptSync(password, salt, 64).toString("hex")
  return `${salt}:${derived}`
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":")
  if (parts.length !== 2) return false
  const [salt, keyHex] = parts as [string, string]
  const derived = scryptSync(password, salt, 64)
  const stored = Buffer.from(keyHex, "hex")
  if (derived.length !== stored.length) return false
  return timingSafeEqual(derived, stored)
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

export function generateOpaqueToken(prefix: string): string {
  return `${prefix}_${randomBytes(24).toString("hex")}`
}

export function computeWebhookSignature(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")
}

export function verifyWebhookSignature(
  rawBody: string,
  secret: string,
  providedSignature: string | undefined
): boolean {
  if (!providedSignature) return false
  const cleaned = providedSignature.replace(/^sha256=/i, "").trim()
  const expected = computeWebhookSignature(rawBody, secret)
  const a = Buffer.from(cleaned, "hex")
  const b = Buffer.from(expected, "hex")
  if (a.length !== b.length || a.length === 0) return false
  return timingSafeEqual(a, b)
}
