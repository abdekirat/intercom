import PDFDocument from "pdfkit"
import type { LabelCutMode, LabelCutShape, LabelField } from "@intercom/shared"

const PT_PER_MM = 72 / 25.4

export function mmToPt(mm: number): number {
  return mm * PT_PER_MM
}

/**
 * Converts a Google Drive share URL (e.g. https://drive.google.com/file/d/<ID>/view)
 * into a direct download URL so Intercom can fetch the HD background image automatically.
 */
export function normalizeDriveImageUrl(url: string): string {
  const trimmed = url.trim()
  const fileMatch = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i.exec(trimmed)
  if (fileMatch?.[1]) {
    return `https://drive.google.com/uc?export=download&id=${fileMatch[1]}`
  }
  const openMatch = /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/i.exec(trimmed)
  if (openMatch?.[1]) {
    return `https://drive.google.com/uc?export=download&id=${openMatch[1]}`
  }
  return trimmed
}

/**
 * Resolves `{{variable}}` placeholders from a key/value map.
 * If the field has no template string, uses the variable matching `field.key` or `defaultValue`.
 */
export function interpolateFieldText(
  field: Pick<LabelField, "key" | "template" | "defaultValue">,
  variables: Record<string, string>
): string {
  const normalizedVars: Record<string, string> = {}
  for (const [k, v] of Object.entries(variables)) {
    normalizedVars[k.trim().toLowerCase()] = v
  }

  const fieldKey = field.key.trim().toLowerCase()
  const tpl = field.template.trim()
  if (!tpl) {
    return normalizedVars[fieldKey] ?? field.defaultValue ?? ""
  }

  return tpl.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawKey: string) => {
    const k = rawKey.trim().toLowerCase()
    if (k in normalizedVars) return normalizedVars[k] ?? ""
    if (k === fieldKey) return field.defaultValue ?? ""
    return ""
  })
}

async function resolveBackgroundBuffer(
  backgroundDataUrl: string | null,
  backgroundUrl: string | null
): Promise<Buffer | null> {
  if (backgroundDataUrl) {
    const match = /^data:image\/(png|jpeg|jpg);base64,(.+)$/i.exec(backgroundDataUrl.trim())
    if (match?.[2]) {
      return Buffer.from(match[2], "base64")
    }
  }

  if (backgroundUrl?.trim()) {
    const directUrl = normalizeDriveImageUrl(backgroundUrl)
    const response = await fetch(directUrl, {
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) {
      throw new Error(
        `Impossible de télécharger le visuel d'étiquette (${response.status}) depuis ${directUrl}`
      )
    }
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase()
    if (!contentType.includes("image/png") && !contentType.includes("image/jpeg") && !contentType.includes("octet-stream")) {
      throw new Error(
        `Le lien Drive/URL ne pointe pas vers une image PNG/JPG publique (Content-Type: ${contentType}). Vérifiez que le partage est en "Tous les utilisateurs disposant du lien".`
      )
    }
    return Buffer.from(await response.arrayBuffer())
  }

  return null
}

export interface RenderProductLabelInput {
  code: string
  name: string
  widthMm: number
  heightMm: number
  cutMode: LabelCutMode
  cutShape: LabelCutShape
  cutCornerRadiusMm: number
  backgroundDataUrl: string | null
  backgroundUrl: string | null
  fields: LabelField[]
  variables: Record<string, string>
}

/**
 * Generates an exact millimeter-scale color PDF for the Primera LX610e (or any label printer).
 * When `cutMode === "CONTINUOUS_CUT"`, embeds an industrial vector `CutContour` spot color
 * (100% Magenta CMYK) recognized by Primera PTCreate Pro for automatic blade die-cutting.
 */
export async function renderProductLabelPdf(input: RenderProductLabelInput): Promise<Buffer> {
  const widthPt = mmToPt(input.widthMm)
  const heightPt = mmToPt(input.heightMm)
  const bgBuffer = await resolveBackgroundBuffer(input.backgroundDataUrl, input.backgroundUrl)

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: [widthPt, heightPt],
      margin: 0,
      info: {
        Title: `Intercom Label ${input.code} - ${input.name}`,
        Author: "Intercom WMS (Primera LX610e)",
      },
    })

    const chunks: Buffer[] = []
    doc.on("data", (chunk: Buffer) => chunks.push(chunk))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)

    // 1. High-resolution background artwork (PNG/JPG)
    if (bgBuffer) {
      try {
        doc.image(bgBuffer, 0, 0, { width: widthPt, height: heightPt })
      } catch (err) {
        reject(new Error(`Image de fond invalide (utilisez PNG ou JPG) : ${(err as Error).message}`))
        return
      }
    } else {
      doc.rect(0, 0, widthPt, heightPt).fill("#ffffff")
    }

    // 2. Dynamic variable text fields
    for (const field of input.fields) {
      const value = interpolateFieldText(field, input.variables)
      if (!value) continue

      const xPt = mmToPt(field.xMm)
      const yPt = mmToPt(field.yMm)
      const wPt = mmToPt(field.widthMm)

      doc
        .fillColor(field.color || "#0f172a")
        .font(field.bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(field.fontSizePt || 10)
        .text(value, xPt, yPt, {
          width: wPt,
          height: Math.max(4, heightPt - yPt),
          align: field.align || "left",
          lineBreak: true,
        })
    }

    // 3. Vector CutContour spot color path for Primera LX610e continuous knife cutting
    if (input.cutMode === "CONTINUOUS_CUT") {
      // Standard CutContour spot color: 100% Magenta (0, 100, 0, 0) hairline 0.25 pt
      ;(doc as unknown as { addSpotColor: (name: string, c: number, m: number, y: number, k: number) => void }).addSpotColor(
        "CutContour",
        0,
        100,
        0,
        0
      )
      const inset = mmToPt(0.5)
      const cw = Math.max(4, widthPt - inset * 2)
      const ch = Math.max(4, heightPt - inset * 2)

      doc.save().lineWidth(0.25).strokeColor("CutContour" as unknown as string)

      if (input.cutShape === "CIRCLE") {
        doc.ellipse(widthPt / 2, heightPt / 2, cw / 2, ch / 2).stroke()
      } else if (input.cutShape === "ROUNDED") {
        const r = Math.min(mmToPt(input.cutCornerRadiusMm || 3), cw / 2, ch / 2)
        doc.roundedRect(inset, inset, cw, ch, r).stroke()
      } else {
        doc.rect(inset, inset, cw, ch).stroke()
      }

      doc.restore()
    }

    doc.end()
  })
}
