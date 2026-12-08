import type { PrintScaleMode, PrinterRole } from "@intercom/shared"
import type { PrintAgentManager } from "./manager.js"
import { listSystemPrinters } from "./printer.js"

export interface DiscoveredPrinter {
  name: string
  suggestedLabel: string
  suggestedRole: PrinterRole
  suggestedScaleMode: PrintScaleMode
  isVirtual: boolean
  alreadyLinked: boolean
}

const VIRTUAL_PATTERNS = [
  /microsoft print to pdf/i,
  /microsoft xps/i,
  /onenote/i,
  /\bfax\b/i,
  /adobe pdf/i,
  /foxit/i,
  /cute ?pdf/i,
  /bullzip/i,
  /anydesk/i,
  /teamviewer/i,
]

/**
 * Classifies a detected Windows/CUPS printer name into an Intercom PrinterRole
 * and optimal default scale mode, while flagging virtual OS printers.
 */
export function classifySystemPrinter(name: string): Omit<DiscoveredPrinter, "alreadyLinked"> {
  const clean = name.trim()
  const isVirtual = VIRTUAL_PATTERNS.some((re) => re.test(clean))

  // 1. Shipping label printers (10x15 thermal)
  if (/dymo|4xl|zebra|gk420|zd420|zd421|zd620|rollo|brother ql/i.test(clean)) {
    return {
      name: clean,
      suggestedLabel: clean,
      suggestedRole: "SHIPPING",
      suggestedScaleMode: "FIT",
      isVirtual,
    }
  }

  // 2. Color product label printers (Primera LX series)
  if (/primera|lx ?610|lx ?500|lx ?910|lx ?2000|lx ?3000|colorworks|tm-c3500/i.test(clean)) {
    return {
      name: clean,
      suggestedLabel: clean,
      suggestedRole: "PRODUCT_LABEL",
      suggestedScaleMode: "FIT",
      isVirtual,
    }
  }

  // 3. Thermal POS / Receipt printers (80mm / 58mm)
  if (
    /aures|odp[-_ ]?\d{3}|pos[-_ ]?(58|80)|tm[-_ ]?t\d|tm[-_ ]?m\d|star tsp|bixolon|xprinter|munbyn|metapace|epson tm|receipt|ticket|thermal|caisse/i.test(
      clean
    )
  ) {
    return {
      name: clean,
      suggestedLabel: clean,
      suggestedRole: "RECEIPT",
      suggestedScaleMode: "FIT",
      isVirtual,
    }
  }

  // 4. Standard A4 office/inkjet/laser printers (Epson ET-2710, HP, Canon, Brother...)
  return {
    name: clean,
    suggestedLabel: clean,
    suggestedRole: "DOCUMENT_A4",
    suggestedScaleMode: "FIT",
    isVirtual,
  }
}

export async function discoverSystemPrinters(
  manager: PrintAgentManager
): Promise<DiscoveredPrinter[]> {
  const detected = await listSystemPrinters()
  const configuredNames = new Set(
    manager.getState().printers.map((p) => p.profile.printerName.trim().toLowerCase())
  )

  return detected
    .map((name) => ({
      ...classifySystemPrinter(name),
      alreadyLinked: configuredNames.has(name.trim().toLowerCase()),
    }))
    .sort((a, b) => {
      // Physical printers first, then unlinked first
      if (a.isVirtual !== b.isVirtual) return a.isVirtual ? 1 : -1
      if (a.alreadyLinked !== b.alreadyLinked) return a.alreadyLinked ? 1 : -1
      return a.name.localeCompare(b.name)
    })
}

export interface AutoPairRequestItem {
  printerName: string
  label: string
  role: PrinterRole
  scaleMode: PrintScaleMode
}

/**
 * Logs into the Intercom Hub using short-lived Admin credentials (never stored on disk),
 * creates or re-links each selected printer on Intercom, receives its `pa_...` agent token,
 * saves it locally in `intercom-agent.json`, and connects it immediately.
 */
export async function autoPairPrintersWithHub(params: {
  hubUrl: string
  email: string
  password: string
  location?: string
  items: AutoPairRequestItem[]
  manager: PrintAgentManager
}): Promise<{
  linked: Array<{ printerName: string; intercomName: string; reused: boolean }>
}> {
  const baseUrl = params.hubUrl.trim().replace(/\/+$/, "")
  if (!params.items.length) {
    throw new Error("Sélectionnez au moins une imprimante à lier.")
  }

  // 1. Short-lived login against Intercom Hub
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      email: params.email.trim(),
      password: params.password,
    }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!loginRes.ok) {
    const errBody = (await loginRes.json().catch(() => ({}))) as { error?: string }
    throw new Error(errBody.error || `Connexion Intercom refusée (${loginRes.status})`)
  }
  const loginData = (await loginRes.json()) as { token: string }
  const authHeaders = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${loginData.token}`,
  }

  // 2. Fetch existing Hub printers to reuse instead of duplicating
  const existingRes = await fetch(`${baseUrl}/api/printers`, {
    headers: authHeaders,
    signal: AbortSignal.timeout(15_000),
  })
  const existingData = existingRes.ok
    ? ((await existingRes.json()) as {
        printers: Array<{
          id: string
          name: string
          driver: string
          cupsPrinterName: string | null
        }>
      })
    : { printers: [] }

  const linked: Array<{ printerName: string; intercomName: string; reused: boolean }> = []
  const localState = params.manager.getState()

  for (const item of params.items) {
    const targetLower = item.printerName.trim().toLowerCase()
    const matchOnHub = existingData.printers.find(
      (p) =>
        p.driver === "AGENT_CUPS" &&
        (p.cupsPrinterName?.trim().toLowerCase() === targetLower ||
          p.name.trim().toLowerCase() === item.label.trim().toLowerCase())
    )

    let agentToken: string | undefined
    let intercomName = (item.label.trim() || item.printerName.trim()).slice(0, 100)
    if (intercomName.length < 2) intercomName = `${intercomName} Printer`
    let reused = false

    if (matchOnHub) {
      // Update role/scale + rotate token to pair cleanly without creating a duplicate
      await fetch(`${baseUrl}/api/printers/${matchOnHub.id}`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({
          role: item.role,
          scaleMode: item.scaleMode,
          cupsPrinterName: item.printerName.trim(),
        }),
        signal: AbortSignal.timeout(15_000),
      }).catch(() => {})

      const rotateRes = await fetch(`${baseUrl}/api/printers/${matchOnHub.id}/rotate-token`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(15_000),
      })
      if (!rotateRes.ok) {
        const errBody = (await rotateRes.json().catch(() => ({}))) as { error?: string }
        throw new Error(
          `Impossible de ré-associer "${matchOnHub.name}" : ${errBody.error || rotateRes.status}`
        )
      }
      const rotData = (await rotateRes.json()) as { agentToken: string; printer: { name: string } }
      agentToken = rotData.agentToken
      intercomName = rotData.printer.name
      reused = true
    } else {
      const createRes = await fetch(`${baseUrl}/api/printers`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          name: intercomName,
          location: params.location?.trim() || "Poste principal",
          role: item.role,
          driver: "AGENT_CUPS",
          scaleMode: item.scaleMode,
          cupsPrinterName: item.printerName.trim(),
        }),
        signal: AbortSignal.timeout(15_000),
      })
      if (!createRes.ok) {
        const errBody = (await createRes.json().catch(() => ({}))) as {
          error?: string
          issues?: Array<{ path?: Array<string | number>; message?: string }>
        }
        const issueText = errBody.issues
          ?.map((i) => `${(i.path ?? []).join(".")}: ${i.message ?? ""}`)
          .join(" ; ")
        const roleHint =
          issueText && /\brole\b/i.test(issueText)
            ? " — Pensez à faire un Redeploy d'Intercom dans Coolify pour activer les nouveaux rôles (Ticket 80mm / Documents A4)."
            : ""
        throw new Error(
          `Impossible de créer "${intercomName}" sur Intercom : ${errBody.error || createRes.status}${issueText ? ` (${issueText})` : ""}${roleHint}`
        )
      }
      const created = (await createRes.json()) as { agentToken?: string; printer: { name: string } }
      agentToken = created.agentToken
      intercomName = created.printer.name
    }

    if (!agentToken) {
      throw new Error(`Aucun token retourné par Intercom pour "${intercomName}"`)
    }

    // Update existing local profile if present, else add new profile & connect
    const existingLocal = localState.printers.find(
      (p) => p.profile.printerName.trim().toLowerCase() === targetLower
    )
    if (existingLocal) {
      params.manager.updateProfile(existingLocal.profile.id, {
        label: intercomName,
        hubUrl: baseUrl,
        token: agentToken,
        printerName: item.printerName.trim(),
        enabled: true,
      })
    } else {
      params.manager.addProfile({
        label: intercomName,
        hubUrl: baseUrl,
        token: agentToken,
        printerName: item.printerName.trim(),
        enabled: true,
        scaleOverride: "auto",
        orientation: "auto",
      })
    }

    linked.push({ printerName: item.printerName, intercomName, reused })
  }

  return { linked }
}
