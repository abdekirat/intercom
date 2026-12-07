import { buildApp } from "./app.js"
import { config } from "./config.js"
import { prisma } from "./lib/prisma.js"
import { startMedusaFallbackSyncWorker } from "./workers/sync.worker.js"
import { startUrgentOrderWorker } from "./workers/urgent.worker.js"
import { realtimeHub } from "./ws/realtime.js"

async function main() {
  const app = await buildApp()

  await app.ready()
  realtimeHub.attach(app.server)

  const stopSyncWorker = startMedusaFallbackSyncWorker(app.log)
  const stopUrgentWorker = startUrgentOrderWorker(app.log)

  await app.listen({ port: config.PORT, host: config.HOST })
  app.log.info(`Intercom Hub running on http://${config.HOST}:${config.PORT}`)

  const shutdown = async () => {
    stopSyncWorker()
    stopUrgentWorker()
    await realtimeHub.close()
    await app.close()
    await prisma.$disconnect()
    process.exit(0)
  }

  process.on("SIGINT", shutdown)
  process.on("SIGTERM", shutdown)
}

main().catch((err) => {
  console.error("Failed to start Intercom Hub:", err)
  process.exit(1)
})
