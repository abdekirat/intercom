import { execFile } from "node:child_process"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import {
  autoPairPrintersWithHub,
  discoverSystemPrinters,
  type AutoPairRequestItem,
} from "./discovery.js"
import type { PrintAgentManager } from "./manager.js"
import { listSystemPrinters } from "./printer.js"
import { AGENT_UI_HTML } from "./ui-html.js"

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  })
  res.end(payload)
}

async function readJsonBody<T = Record<string, unknown>>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk)
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim()
  if (!raw) return {} as T
  return JSON.parse(raw) as T
}

export function openInBrowser(url: string): void {
  try {
    if (process.platform === "win32") {
      execFile("cmd.exe", ["/c", "start", "", url], () => {})
    } else if (process.platform === "darwin") {
      execFile("open", [url], () => {})
    } else {
      execFile("xdg-open", [url], () => {})
    }
  } catch {
    // Ignore if headless
  }
}

export async function isExistingAgentRunning(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/ping`, {
      signal: AbortSignal.timeout(800),
    })
    if (!res.ok) return false
    const data = (await res.json()) as { app?: string }
    return data.app === "intercom-print-agent"
  } catch {
    return false
  }
}

export function startAgentUiServer(
  manager: PrintAgentManager,
  port: number,
  onShutdown: () => void
): Promise<{ server: Server; url: string }> {
  return new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      try {
        const urlObj = new URL(req.url || "/", `http://127.0.0.1:${port}`)
        const pathname = urlObj.pathname
        const method = (req.method || "GET").toUpperCase()

        if (method === "GET" && pathname === "/") {
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
          })
          res.end(AGENT_UI_HTML)
          return
        }

        if (method === "GET" && pathname === "/api/ping") {
          sendJson(res, 200, { ok: true, app: "intercom-print-agent" })
          return
        }

        if (method === "GET" && pathname === "/api/state") {
          sendJson(res, 200, manager.getState())
          return
        }

        if (method === "GET" && pathname === "/api/system-printers") {
          const printers = await listSystemPrinters()
          sendJson(res, 200, { printers })
          return
        }

        if (method === "GET" && pathname === "/api/discover") {
          const discovered = await discoverSystemPrinters(manager)
          sendJson(res, 200, { printers: discovered })
          return
        }

        if (method === "POST" && pathname === "/api/auto-pair") {
          const body = await readJsonBody<{
            hubUrl: string
            email: string
            password: string
            location?: string
            items: AutoPairRequestItem[]
          }>(req)
          const result = await autoPairPrintersWithHub({
            hubUrl: body.hubUrl,
            email: body.email,
            password: body.password,
            location: body.location,
            items: body.items ?? [],
            manager,
          })
          sendJson(res, 200, result)
          return
        }

        if (method === "POST" && pathname === "/api/printers") {
          const body = await readJsonBody<{
            label: string
            hubUrl: string
            token: string
            printerName: string
            scaleOverride?: "auto" | "fit" | "shrink" | "noscale"
            orientation?: "auto" | "portrait" | "landscape"
            paperName?: string
          }>(req)
          const created = manager.addProfile(body)
          sendJson(res, 201, { printer: created })
          return
        }

        const printerMatch = /^\/api\/printers\/([^/]+)(?:\/(start|stop|test))?$/.exec(pathname)
        if (printerMatch) {
          const id = decodeURIComponent(printerMatch[1]!)
          const action = printerMatch[2]

          if (!action && method === "PATCH") {
            const body = await readJsonBody<Record<string, unknown>>(req)
            const updated = manager.updateProfile(id, body)
            sendJson(res, 200, { printer: updated })
            return
          }

          if (!action && method === "DELETE") {
            manager.deleteProfile(id)
            sendJson(res, 200, { ok: true })
            return
          }

          if (action === "start" && method === "POST") {
            manager.startProfile(id)
            sendJson(res, 200, { ok: true })
            return
          }

          if (action === "stop" && method === "POST") {
            manager.stopProfile(id, true)
            sendJson(res, 200, { ok: true })
            return
          }

          if (action === "test" && method === "POST") {
            const body = await readJsonBody<{ widthMm?: number; heightMm?: number }>(req)
            const summary = await manager.testPrintLocal(
              id,
              Number(body.widthMm) || 70,
              Number(body.heightMm) || 45
            )
            sendJson(res, 200, { ok: true, summary })
            return
          }
        }

        if (method === "POST" && pathname === "/api/logs/clear") {
          manager.clearLogs()
          sendJson(res, 200, { ok: true })
          return
        }

        if (method === "POST" && pathname === "/api/shutdown") {
          sendJson(res, 200, { ok: true })
          setTimeout(() => {
            server.close()
            onShutdown()
          }, 150)
          return
        }

        sendJson(res, 404, { error: "Route introuvable" })
      } catch (err) {
        sendJson(res, 400, { error: (err as Error).message || "Erreur interne" })
      }
    })

    server.on("error", reject)
    server.listen(port, "127.0.0.1", () => {
      resolve({ server, url: `http://127.0.0.1:${port}` })
    })
  })
}
