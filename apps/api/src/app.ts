import Fastify, { type FastifyInstance } from "fastify"
import cookie from "@fastify/cookie"
import cors from "@fastify/cors"
import { ZodError } from "zod"
import { config } from "./config.js"
import { registerAuthRoutes } from "./modules/auth/auth.routes.js"
import { registerLabelRoutes } from "./modules/labels/label.routes.js"
import { registerOrderRoutes } from "./modules/orders/order.routes.js"
import { DomainError } from "./modules/orders/order.service.js"
import { registerDocumentRoutes } from "./modules/printing/document.routes.js"
import { registerPrinterRoutes } from "./modules/printing/printer.routes.js"
import { registerStoreRoutes } from "./modules/stores/store.routes.js"

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV !== "test",
    bodyLimit: 15 * 1024 * 1024, // Allow HD 300 DPI label artwork uploads
  })

  const origins = config.CORS_ORIGIN.split(",").map((s) => s.trim())
  await app.register(cors, {
    origin: origins.includes("*") ? true : origins,
    credentials: true,
  })
  await app.register(cookie)

  // Preserve raw body string for HMAC-SHA256 webhook signature verification
  app.addContentTypeParser(
    "application/json",
    { parseAs: "string" },
    (request, body, done) => {
      const raw = typeof body === "string" ? body : body.toString("utf8")
      ;(request as unknown as { rawBody?: string }).rawBody = raw
      if (!raw.trim()) {
        done(null, {})
        return
      }
      try {
        done(null, JSON.parse(raw))
      } catch (err) {
        done(err as Error, undefined)
      }
    }
  )

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError) {
      return reply.status(error.statusCode).send({
        error: error.message,
        ...(error.details ? { details: error.details } : {}),
      })
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: "Données invalides",
        issues: error.issues,
      })
    }
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500
    const errMessage = error instanceof Error ? error.message : "Erreur de requête"
    app.log.error(error)
    return reply.status(statusCode).send({
      error: statusCode >= 500 ? "Erreur interne du serveur" : errMessage,
    })
  })

  app.get("/health", async () => ({
    status: "ok",
    service: "intercom-hub",
    timestamp: new Date().toISOString(),
  }))

  await registerAuthRoutes(app)
  await registerStoreRoutes(app)
  await registerOrderRoutes(app)
  await registerPrinterRoutes(app)
  await registerDocumentRoutes(app)
  await registerLabelRoutes(app)

  return app
}
