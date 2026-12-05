import type {
  GenerateLabelRequest,
  GeneratedLabelResult,
  ShippingLabelProvider,
} from "./shipping.interface.js"

const COLISSIMO_ENDPOINT =
  "https://ws.colissimo.fr/sls-ws/SlsServiceWSRest/2.0/generateLabel"

export interface ParsedColissimoMultipart {
  parcelNumber: string
  pdfBuffer: Buffer
  messages: Array<{ id?: string; type?: string; messageContent?: string }>
}

/**
 * Parses a Colissimo SLS `multipart/mixed` response containing a JSON metadata
 * part and a binary PDF 10x15 label part.
 */
export function parseColissimoMultipartResponse(
  rawBuffer: Buffer,
  contentType: string
): ParsedColissimoMultipart {
  const boundaryMatch = /boundary="?([^";\s]+)"?/i.exec(contentType)
  if (!boundaryMatch?.[1]) {
    throw new Error(`Colissimo response missing multipart boundary (Content-Type: ${contentType})`)
  }

  const boundary = `--${boundaryMatch[1]}`
  const boundaryBuf = Buffer.from(boundary, "utf8")

  const parts: Buffer[] = []
  let offset = rawBuffer.indexOf(boundaryBuf)
  while (offset !== -1) {
    const start = offset + boundaryBuf.length
    const nextOffset = rawBuffer.indexOf(boundaryBuf, start)
    if (nextOffset === -1) break
    parts.push(rawBuffer.subarray(start, nextOffset))
    offset = nextOffset
  }

  let jsonMeta: {
    messages?: Array<{ id?: string; type?: string; messageContent?: string }>
    labelV2Response?: { parcelNumber?: string }
  } | null = null
  let pdfBuffer: Buffer | null = null

  for (const part of parts) {
    const headerEndCrlf = part.indexOf(Buffer.from("\r\n\r\n"))
    const headerEndLf = part.indexOf(Buffer.from("\n\n"))
    const sepIndex = headerEndCrlf !== -1 ? headerEndCrlf : headerEndLf
    const sepLength = headerEndCrlf !== -1 ? 4 : 2

    if (sepIndex === -1) continue

    const headersText = part.subarray(0, sepIndex).toString("utf8").toLowerCase()
    let body = part.subarray(sepIndex + sepLength)

    // Strip trailing CRLF before next boundary
    if (body.length >= 2 && body[body.length - 2] === 0x0d && body[body.length - 1] === 0x0a) {
      body = body.subarray(0, body.length - 2)
    } else if (body.length >= 1 && body[body.length - 1] === 0x0a) {
      body = body.subarray(0, body.length - 1)
    }

    if (headersText.includes("application/json")) {
      jsonMeta = JSON.parse(body.toString("utf8"))
    } else if (
      headersText.includes("application/pdf") ||
      headersText.includes("application/octet-stream") ||
      body.subarray(0, 5).toString("ascii") === "%PDF-"
    ) {
      pdfBuffer = Buffer.from(body)
    }
  }

  const messages = jsonMeta?.messages ?? []
  const errorMsg = messages.find((m) => m.type === "ERROR")
  if (errorMsg) {
    throw new Error(
      `Colissimo API error [${errorMsg.id ?? "?"}]: ${errorMsg.messageContent ?? "Unknown error"}`
    )
  }

  const parcelNumber = jsonMeta?.labelV2Response?.parcelNumber
  if (!parcelNumber || !pdfBuffer) {
    throw new Error("Colissimo multipart response did not include both parcelNumber and PDF label")
  }

  return { parcelNumber, pdfBuffer, messages }
}

export class ColissimoDirectProvider implements ShippingLabelProvider {
  private readonly fetchFn: typeof fetch

  constructor(fetchFn: typeof fetch = fetch) {
    this.fetchFn = fetchFn
  }

  async generateLabel(request: GenerateLabelRequest): Promise<GeneratedLabelResult> {
    if (!request.contractNumber || !request.password) {
      throw new Error(
        `Les identifiants Colissimo (contractNumber / password) ne sont pas configurés pour ${request.storeName}`
      )
    }

    const depositDate = new Date().toISOString().slice(0, 10)
    const weightKg = Number(Math.max(0.05, request.weightGrams / 1000).toFixed(2))

    const payload = {
      contractNumber: request.contractNumber,
      password: request.password,
      outputFormat: {
        x: 0,
        y: 0,
        outputPrintingType: "PDF_10x15_300dpi",
      },
      letter: {
        service: {
          productCode: request.productCode || "DOM",
          depositDate,
          orderNumber: request.orderDisplayId,
          commercialName: request.storeName.slice(0, 35),
        },
        parcel: {
          weight: weightKg,
        },
        sender: {
          senderParcelRef: request.orderDisplayId,
          address: {
            companyName: request.sender.companyName,
            firstName: request.sender.firstName || undefined,
            lastName: request.sender.lastName || undefined,
            line2: request.sender.line2,
            line3: request.sender.line3 || undefined,
            countryCode: request.sender.countryCode.toUpperCase(),
            city: request.sender.city,
            zipCode: request.sender.postalCode,
            phoneNumber: request.sender.phoneNumber || undefined,
            email: request.sender.email || undefined,
          },
        },
        addressee: {
          addresseeParcelRef: request.orderDisplayId,
          address: {
            companyName: request.recipient.company || undefined,
            firstName: request.recipient.firstName,
            lastName: request.recipient.lastName,
            line2: request.recipient.address1,
            line3: request.recipient.address2 || undefined,
            countryCode: request.recipient.countryCode.toUpperCase(),
            city: request.recipient.city,
            zipCode: request.recipient.postalCode,
            phoneNumber: request.recipient.phone || undefined,
            email: request.recipientEmail || undefined,
          },
        },
      },
    }

    const response = await this.fetchFn(COLISSIMO_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "multipart/mixed, application/json",
      },
      body: JSON.stringify(payload),
    })

    const contentType = response.headers.get("content-type") ?? ""
    const rawBuffer = Buffer.from(await response.arrayBuffer())

    if (!response.ok) {
      const text = rawBuffer.toString("utf8").slice(0, 500)
      throw new Error(`Colissimo HTTP ${response.status}: ${text}`)
    }

    if (contentType.includes("application/json")) {
      const parsed = JSON.parse(rawBuffer.toString("utf8")) as {
        messages?: Array<{ id?: string; messageContent?: string }>
      }
      const err = parsed.messages?.[0]
      throw new Error(
        `Colissimo API rejected request [${err?.id ?? "?"}]: ${err?.messageContent ?? "Unknown error"}`
      )
    }

    const parsed = parseColissimoMultipartResponse(rawBuffer, contentType)

    return {
      trackingNumber: parsed.parcelNumber,
      trackingUrl: `https://www.laposte.fr/outils/suivre-vos-envois?code=${encodeURIComponent(parsed.parcelNumber)}`,
      pdfBuffer: parsed.pdfBuffer,
      carrier: "colissimo",
    }
  }
}
