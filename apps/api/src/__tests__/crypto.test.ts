import { describe, expect, it } from "vitest"
import {
  computeWebhookSignature,
  decryptSecret,
  encryptSecret,
  hashPassword,
  verifyPassword,
  verifyWebhookSignature,
} from "../lib/crypto.js"

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

describe("Crypto utilities", () => {
  it("encrypts and decrypts secrets using AES-256-GCM", () => {
    const secret = "sk_live_medusa_super_secret_123456"
    const encrypted = encryptSecret(secret, TEST_KEY)
    expect(encrypted).not.toContain(secret)
    expect(decryptSecret(encrypted, TEST_KEY)).toBe(secret)
  })

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptSecret("my-colissimo-password", TEST_KEY)
    const parts = encrypted.split(":")
    parts[2] = parts[2]!.slice(0, -2) + (parts[2]!.endsWith("aa") ? "bb" : "aa")
    expect(() => decryptSecret(parts.join(":"), TEST_KEY)).toThrow()
  })

  it("hashes and verifies passwords and PINs", () => {
    const hash = hashPassword("1234")
    expect(verifyPassword("1234", hash)).toBe(true)
    expect(verifyPassword("9999", hash)).toBe(false)
  })

  it("computes and verifies HMAC-SHA256 webhook signatures", () => {
    const body = JSON.stringify({ event: "order.placed", data: { id: "order_123" } })
    const secret = "whsec_test_secret_987"
    const sig = computeWebhookSignature(body, secret)

    expect(verifyWebhookSignature(body, secret, sig)).toBe(true)
    expect(verifyWebhookSignature(body, secret, `sha256=${sig}`)).toBe(true)
    expect(verifyWebhookSignature(body + " ", secret, sig)).toBe(false)
    expect(verifyWebhookSignature(body, "wrong-secret", sig)).toBe(false)
  })
})
