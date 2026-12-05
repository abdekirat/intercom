import { SignJWT, jwtVerify } from "jose"
import { config } from "../config.js"
import type { GlobalRole } from "@intercom/shared"

export interface AuthTokenPayload {
  sub: string
  email: string
  name: string
  globalRole: GlobalRole
}

const secretKey = new TextEncoder().encode(config.JWT_SECRET)

export async function signAccessToken(payload: AuthTokenPayload): Promise<string> {
  return new SignJWT({
    email: payload.email,
    name: payload.name,
    globalRole: payload.globalRole,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(secretKey)
}

export async function verifyAccessToken(token: string): Promise<AuthTokenPayload> {
  const { payload } = await jwtVerify(token, secretKey)
  if (!payload.sub || typeof payload.email !== "string" || typeof payload.name !== "string") {
    throw new Error("Invalid JWT payload")
  }
  return {
    sub: payload.sub,
    email: payload.email,
    name: payload.name,
    globalRole: (payload.globalRole as GlobalRole) ?? "USER",
  }
}
