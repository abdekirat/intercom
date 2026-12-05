import { randomInt } from "node:crypto"
import PDFDocument from "pdfkit"
import type {
  GenerateLabelRequest,
  GeneratedLabelResult,
  ShippingLabelProvider,
} from "./shipping.interface.js"

/**
 * Generates a realistic 10x15 cm (4x6 inch = 288 x 432 pt) thermal PDF label
 * formatted for the Dymo LabelWriter 4XL so the complete picking & printing flow
 * can be validated end-to-end without live Colissimo credentials.
 */
export class MockLabelProvider implements ShippingLabelProvider {
  async generateLabel(request: GenerateLabelRequest): Promise<GeneratedLabelResult> {
    const trackingNumber = `6A${String(randomInt(10000000000, 99999999999))}`
    const trackingUrl = `https://www.laposte.fr/outils/suivre-vos-envois?code=${trackingNumber}`
    const pdfBuffer = await buildThermalLabelPdf({
      ...request,
      trackingNumber,
    })

    return {
      trackingNumber,
      trackingUrl,
      pdfBuffer,
      carrier: "colissimo",
    }
  }
}

export function buildThermalLabelPdf(
  input: GenerateLabelRequest & { trackingNumber: string }
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // 4 x 6 inches = 288 x 432 pt (~101.6 x 152.4 mm — exact fit for Dymo 4XL 104x159mm)
    const doc = new PDFDocument({
      size: [288, 432],
      margin: 14,
      info: {
        Title: `Colissimo ${input.trackingNumber} - #${input.orderDisplayId}`,
        Author: "Intercom WMS",
      },
    })

    const chunks: Buffer[] = []
    doc.on("data", (chunk: Buffer) => chunks.push(chunk))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)

    const weightKg = (input.weightGrams / 1000).toFixed(2)
    const dateStr = new Date().toLocaleDateString("fr-FR")

    // Outer border
    doc.lineWidth(1.5).rect(10, 10, 268, 412).stroke()

    // Header band
    doc.rect(10, 10, 268, 44).fill("#111827")
    doc
      .fillColor("#ffffff")
      .font("Helvetica-Bold")
      .fontSize(16)
      .text("COLISSIMO", 18, 18, { continued: true })
      .fontSize(10)
      .text(`   ${input.productCode || "DOM"}`, { baseline: "alphabetic" })
    doc
      .font("Helvetica")
      .fontSize(8)
      .text(`10x15 THERMIQUE · ${weightKg} kg · ${dateStr}`, 18, 38)

    // Store & Order reference
    doc.fillColor("#000000")
    doc.lineWidth(1).moveTo(10, 54).lineTo(278, 54).stroke()
    doc.font("Helvetica-Bold").fontSize(10).text(input.storeName.toUpperCase(), 18, 62, { width: 165 })
    doc.font("Helvetica-Bold").fontSize(11).text(`#${input.orderDisplayId}`, 185, 62, {
      width: 85,
      align: "right",
    })

    // Sender section
    doc.moveTo(10, 82).lineTo(278, 82).stroke()
    doc.font("Helvetica-Bold").fontSize(7).text("EXPÉDITEUR", 18, 88)
    doc.font("Helvetica").fontSize(8.5).text(
      [
        input.sender.companyName,
        input.sender.line2,
        input.sender.line3 || null,
        `${input.sender.postalCode} ${input.sender.city} (${input.sender.countryCode.toUpperCase()})`,
      ]
        .filter(Boolean)
        .join("\n"),
      18,
      98,
      { width: 252, lineGap: 1.5 }
    )

    // Recipient section (prominent)
    doc.moveTo(10, 148).lineTo(278, 148).stroke()
    doc.font("Helvetica-Bold").fontSize(8).text("DESTINATAIRE", 18, 155)
    const recipientFullName =
      `${input.recipient.firstName} ${input.recipient.lastName}`.trim() ||
      input.recipient.company ||
      "Destinataire"

    doc
      .font("Helvetica-Bold")
      .fontSize(13)
      .text(recipientFullName.toUpperCase(), 18, 168, { width: 252 })

    doc
      .font("Helvetica")
      .fontSize(11)
      .text(
        [
          input.recipient.company || null,
          input.recipient.address1,
          input.recipient.address2 || null,
        ]
          .filter(Boolean)
          .join("\n"),
        18,
        188,
        { width: 252, lineGap: 2 }
      )

    doc
      .font("Helvetica-Bold")
      .fontSize(14)
      .text(
        `${input.recipient.postalCode} ${input.recipient.city.toUpperCase()}`,
        18,
        242,
        { width: 252 }
      )
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .text(`PAYS : ${input.recipient.countryCode.toUpperCase()}`, 18, 262)

    if (input.recipient.phone) {
      doc.font("Helvetica").fontSize(8.5).text(`Tél : ${input.recipient.phone}`, 18, 278)
    }

    // Visual barcode block
    doc.moveTo(10, 300).lineTo(278, 300).stroke()
    let cursorX = 24
    for (let i = 0; i < input.trackingNumber.length * 4; i++) {
      const charCode = input.trackingNumber.charCodeAt(i % input.trackingNumber.length)
      const width = ((charCode + i) % 3) + 1
      const gap = ((charCode + i * 2) % 2) + 1.4
      if (cursorX + width > 264) break
      doc.rect(cursorX, 312, width, 62).fill("#000000")
      cursorX += width + gap
    }

    doc
      .fillColor("#000000")
      .font("Helvetica-Bold")
      .fontSize(12)
      .text(input.trackingNumber, 18, 380, { width: 252, align: "center", characterSpacing: 1.5 })

    doc
      .font("Helvetica")
      .fontSize(7)
      .fillColor("#4b5563")
      .text("INTERCOM WMS · ÉTIQUETTE TEST (SANS AFFRANCHISSEMENT RÉEL)", 14, 404, {
        width: 260,
        align: "center",
      })

    doc.end()
  })
}
