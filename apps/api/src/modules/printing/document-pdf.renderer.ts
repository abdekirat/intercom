import PDFDocument from "pdfkit"
import type { PickerOrderDTO, SenderAddress } from "@intercom/shared"

const PT_PER_MM = 72 / 25.4
const mm = (v: number) => v * PT_PER_MM

function formatMoney(amount: number, currencyCode: string): string {
  const code = currencyCode.toUpperCase()
  const formatted = amount.toFixed(2).replace(".", ",")
  if (code === "EUR") return `${formatted} €`
  if (code === "USD") return `$${formatted}`
  return `${formatted} ${code}`
}

/**
 * Generates an 80mm (or 58mm) thermal picking receipt PDF for the warehouse preparer.
 * STRICT ZERO-PRICE GUARANTEE: never outputs any price, currency, subtotal, or total.
 */
export async function renderPickingReceiptPdf(
  order: PickerOrderDTO,
  options?: { widthMm?: 80 | 58; isUrgent?: boolean }
): Promise<Buffer> {
  const widthMm = options?.widthMm === 58 ? 58 : 80
  const pageWidthPt = mm(widthMm)
  const marginPt = mm(3.5)
  const contentW = pageWidthPt - marginPt * 2

  // Compute dynamic receipt height so thermal cutter produces zero wasted paper
  const baseHeightMm = 76
  const notesExtraMm = order.deliveryNotes ? 20 : 0
  const urgentExtraMm = options?.isUrgent ? 10 : 0
  const itemsHeightMm = Math.max(1, order.items.length) * 19
  const totalHeightPt = mm(Math.max(105, baseHeightMm + notesExtraMm + urgentExtraMm + itemsHeightMm))

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: [pageWidthPt, totalHeightPt],
      margin: 0,
      info: {
        Title: `Ticket Préparation #${order.displayId}`,
        Author: "Intercom WMS",
      },
    })

    const chunks: Buffer[] = []
    doc.on("data", (c: Buffer) => chunks.push(c))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)

    let y = mm(4)

    // Store header
    doc
      .fillColor("#000000")
      .font("Helvetica-Bold")
      .fontSize(widthMm === 58 ? 10 : 12)
      .text(order.storeName.toUpperCase(), marginPt, y, {
        width: contentW,
        align: "center",
      })
    y = doc.y + 2

    doc
      .font("Helvetica")
      .fontSize(8)
      .text("TICKET DE PRÉPARATION — SANS PRIX", marginPt, y, {
        width: contentW,
        align: "center",
      })
    y = doc.y + 4

    // Giant Order Number box
    const boxH = 26
    doc.rect(marginPt, y, contentW, boxH).fill("#000000")
    doc
      .fillColor("#ffffff")
      .font("Helvetica-Bold")
      .fontSize(widthMm === 58 ? 15 : 18)
      .text(`#${order.displayId}`, marginPt, y + 5, {
        width: contentW,
        align: "center",
      })
    y += boxH + 4

    if (options?.isUrgent) {
      doc.rect(marginPt, y, contentW, 16).lineWidth(1.5).stroke("#000000")
      doc
        .fillColor("#000000")
        .font("Helvetica-Bold")
        .fontSize(9)
        .text("!!! URGENT (+4H) !!!", marginPt, y + 3.5, {
          width: contentW,
          align: "center",
        })
      y += 20
    }

    const createdStr = new Date(order.medusaCreatedAt).toLocaleString("fr-FR", {
      dateStyle: "short",
      timeStyle: "short",
    })
    doc
      .fillColor("#000000")
      .font("Helvetica")
      .fontSize(8)
      .text(`Commande du : ${createdStr}`, marginPt, y, { width: contentW })
    y = doc.y + 2

    if (order.shippingMethod) {
      doc
        .font("Helvetica-Bold")
        .fontSize(8.5)
        .text(`Livraison : ${order.shippingMethod}`, marginPt, y, { width: contentW })
      y = doc.y + 3
    }

    // Divider
    doc.moveTo(marginPt, y).lineTo(pageWidthPt - marginPt, y).lineWidth(0.8).stroke("#000000")
    y += 5

    // Recipient
    doc.font("Helvetica-Bold").fontSize(8.5).text("DESTINATAIRE :", marginPt, y, { width: contentW })
    y = doc.y + 1
    doc.font("Helvetica-Bold").fontSize(9.5).text(order.customerName, marginPt, y, { width: contentW })
    y = doc.y + 1
    if (order.shippingAddress.company) {
      doc.font("Helvetica").fontSize(8.5).text(order.shippingAddress.company, marginPt, y, { width: contentW })
      y = doc.y + 1
    }
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .text(order.shippingAddress.address1, marginPt, y, { width: contentW })
    y = doc.y + 1
    if (order.shippingAddress.address2) {
      doc.text(order.shippingAddress.address2, marginPt, y, { width: contentW })
      y = doc.y + 1
    }
    doc
      .font("Helvetica-Bold")
      .fontSize(9)
      .text(
        `${order.shippingAddress.postalCode} ${order.shippingAddress.city} (${order.shippingAddress.countryCode})`,
        marginPt,
        y,
        { width: contentW }
      )
    y = doc.y + 2

    if (order.shippingAddress.phone) {
      doc.font("Helvetica").fontSize(8).text(`Tél : ${order.shippingAddress.phone}`, marginPt, y, { width: contentW })
      y = doc.y + 3
    }

    if (order.deliveryNotes) {
      y += 2
      doc
        .font("Helvetica-Bold")
        .fontSize(8.5)
        .text(`NOTE : ${order.deliveryNotes}`, marginPt + 2, y, { width: contentW - 4 })
      y = doc.y + 4
    }

    // Divider before items
    doc.moveTo(marginPt, y).lineTo(pageWidthPt - marginPt, y).lineWidth(1).stroke("#000000")
    y += 5

    const totalUnits = order.items.reduce((sum, i) => sum + i.quantity, 0)
    doc
      .font("Helvetica-Bold")
      .fontSize(9.5)
      .text(`ARTICLES À PRÉPARER (${totalUnits} unité${totalUnits > 1 ? "s" : ""})`, marginPt, y, {
        width: contentW,
      })
    y = doc.y + 5

    for (const item of order.items) {
      // Checkbox + quantity + title
      const qtyBadge = item.quantity > 1 ? `[ ]  x${item.quantity} (!)` : `[ ]  x${item.quantity}`
      doc
        .font("Helvetica-Bold")
        .fontSize(widthMm === 58 ? 9.5 : 10.5)
        .text(`${qtyBadge}  ${item.title}`, marginPt, y, { width: contentW })
      y = doc.y + 1

      if (item.variantTitle) {
        doc
          .font("Helvetica")
          .fontSize(8.5)
          .text(`     ${item.variantTitle}`, marginPt, y, { width: contentW })
        y = doc.y + 1
      }

      const codes = [
        item.sku ? `SKU: ${item.sku}` : null,
        item.barcode ? `EAN: ${item.barcode}` : null,
      ]
        .filter(Boolean)
        .join("  |  ")

      if (codes) {
        doc
          .font("Helvetica")
          .fontSize(7.5)
          .text(`     ${codes}`, marginPt, y, { width: contentW })
        y = doc.y + 1
      }

      y += 4
      doc
        .moveTo(marginPt, y)
        .lineTo(pageWidthPt - marginPt, y)
        .dash(2, { space: 2 })
        .lineWidth(0.5)
        .stroke("#000000")
      doc.undash()
      y += 5
    }

    // Footer summary
    doc
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .text(
        `Total : ${totalUnits} unité(s)  ·  Poids est. : ${order.finalWeightGrams ?? order.estimatedWeightGrams} g`,
        marginPt,
        y,
        { width: contentW }
      )
    y = doc.y + 8

    doc
      .font("Helvetica")
      .fontSize(8.5)
      .text("Préparé par : ______________________", marginPt, y, { width: contentW })
    y = doc.y + 8

    doc
      .font("Helvetica")
      .fontSize(7)
      .text(`Imprimé via Intercom · ${new Date().toLocaleString("fr-FR")}`, marginPt, y, {
        width: contentW,
        align: "center",
      })

    doc.end()
  })
}

export interface A4InvoiceFinancials {
  currencyCode: string
  subtotal: number
  shippingTotal: number
  taxTotal: number
  discountTotal: number
  total: number
  items: Array<{
    id: string
    title: string
    variantTitle: string | null
    sku: string | null
    quantity: number
    unitPrice: number
    lineTotal: number
  }>
  billingAddress: {
    name: string
    company: string | null
    address1: string
    address2: string | null
    postalCode: string
    city: string
    countryCode: string
  } | null
}

/**
 * Renders an A4 document PDF (210 x 297 mm) for the Epson ET-2710:
 * - `DELIVERY_NOTE`: Bon de livraison A4 (zero prices — safe for everyone)
 * - `INVOICE`: Official Facture A4 with itemized prices & totals (Admin/Manager only)
 */
export async function renderOrderA4DocumentPdf(input: {
  mode: "DELIVERY_NOTE" | "INVOICE"
  order: PickerOrderDTO
  sender: SenderAddress
  invoice?: A4InvoiceFinancials
}): Promise<Buffer> {
  const { mode, order, sender, invoice } = input
  const isInvoice = mode === "INVOICE" && Boolean(invoice)

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 42,
      info: {
        Title: isInvoice
          ? `Facture Commande #${order.displayId}`
          : `Bon de livraison #${order.displayId}`,
        Author: sender.companyName || order.storeName,
      },
    })

    const chunks: Buffer[] = []
    doc.on("data", (c: Buffer) => chunks.push(c))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)

    const pageW = doc.page.width
    const margin = 42
    const contentW = pageW - margin * 2

    // Header band
    doc
      .fillColor("#0f172a")
      .font("Helvetica-Bold")
      .fontSize(20)
      .text(sender.companyName || order.storeName, margin, margin)

    doc
      .fillColor("#475569")
      .font("Helvetica")
      .fontSize(9.5)
      .text(
        [
          sender.line2,
          sender.line3,
          `${sender.postalCode} ${sender.city} (${sender.countryCode})`,
          sender.phoneNumber ? `Tél : ${sender.phoneNumber}` : "",
          sender.email || "",
        ]
          .filter(Boolean)
          .join("\n"),
        margin,
        margin + 26
      )

    // Right title block
    doc
      .fillColor("#0f172a")
      .font("Helvetica-Bold")
      .fontSize(18)
      .text(isInvoice ? "FACTURE" : "BON DE LIVRAISON", margin, margin, {
        width: contentW,
        align: "right",
      })

    const orderDateStr = new Date(order.medusaCreatedAt).toLocaleDateString("fr-FR", {
      dateStyle: "long",
    })
    doc
      .fillColor("#334155")
      .font("Helvetica-Bold")
      .fontSize(11)
      .text(`Commande #${order.displayId}`, margin, margin + 24, {
        width: contentW,
        align: "right",
      })
    doc
      .font("Helvetica")
      .fontSize(9.5)
      .text(`Date : ${orderDateStr}\nBoutique : ${order.storeName}`, margin, margin + 40, {
        width: contentW,
        align: "right",
      })
    if (order.trackingNumber) {
      doc.text(`Suivi : ${order.trackingNumber}`, margin, margin + 68, {
        width: contentW,
        align: "right",
      })
    }

    // Addresses block
    const addrTop = 148
    doc
      .roundedRect(margin, addrTop, contentW, 88, 6)
      .fillColor("#f8fafc")
      .fill()
      .strokeColor("#e2e8f0")
      .lineWidth(1)
      .stroke()

    const halfW = contentW / 2 - 16
    // Shipping address
    doc
      .fillColor("#64748b")
      .font("Helvetica-Bold")
      .fontSize(8)
      .text("ADRESSE DE LIVRAISON", margin + 12, addrTop + 10)
    doc
      .fillColor("#0f172a")
      .font("Helvetica-Bold")
      .fontSize(10.5)
      .text(order.customerName, margin + 12, addrTop + 23, { width: halfW })
    doc
      .fillColor("#334155")
      .font("Helvetica")
      .fontSize(9.5)
      .text(
        [
          order.shippingAddress.company,
          order.shippingAddress.address1,
          order.shippingAddress.address2,
          `${order.shippingAddress.postalCode} ${order.shippingAddress.city} (${order.shippingAddress.countryCode})`,
          order.shippingAddress.phone ? `Tél : ${order.shippingAddress.phone}` : null,
        ]
          .filter(Boolean)
          .join("\n"),
        margin + 12,
        addrTop + 37,
        { width: halfW }
      )

    // Billing address or Shipping Method
    const rightColX = margin + contentW / 2 + 8
    if (isInvoice && invoice?.billingAddress) {
      const b = invoice.billingAddress
      doc
        .fillColor("#64748b")
        .font("Helvetica-Bold")
        .fontSize(8)
        .text("ADRESSE DE FACTURATION", rightColX, addrTop + 10)
      doc
        .fillColor("#0f172a")
        .font("Helvetica-Bold")
        .fontSize(10.5)
        .text(b.name || order.customerName, rightColX, addrTop + 23, { width: halfW })
      doc
        .fillColor("#334155")
        .font("Helvetica")
        .fontSize(9.5)
        .text(
          [b.company, b.address1, b.address2, `${b.postalCode} ${b.city} (${b.countryCode})`]
            .filter(Boolean)
            .join("\n"),
          rightColX,
          addrTop + 37,
          { width: halfW }
        )
    } else {
      doc
        .fillColor("#64748b")
        .font("Helvetica-Bold")
        .fontSize(8)
        .text("EXPÉDITION & NOTES", rightColX, addrTop + 10)
      doc
        .fillColor("#0f172a")
        .font("Helvetica")
        .fontSize(9.5)
        .text(
          [
            order.shippingMethod ? `Mode : ${order.shippingMethod}` : "Livraison standard",
            `Poids : ${order.finalWeightGrams ?? order.estimatedWeightGrams} g`,
            order.deliveryNotes ? `Note : ${order.deliveryNotes}` : null,
          ]
            .filter(Boolean)
            .join("\n"),
          rightColX,
          addrTop + 25,
          { width: halfW }
        )
    }

    // Table Header
    let y = addrTop + 108
    doc.rect(margin, y, contentW, 24).fill("#0f172a")
    doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(9)

    if (isInvoice && invoice) {
      doc.text("DÉSIGNATION", margin + 8, y + 7, { width: 235 })
      doc.text("SKU", margin + 248, y + 7, { width: 80 })
      doc.text("QTÉ", margin + 330, y + 7, { width: 35, align: "center" })
      doc.text("P.U.", margin + 370, y + 7, { width: 65, align: "right" })
      doc.text("TOTAL", margin + 440, y + 7, { width: 65, align: "right" })
    } else {
      doc.text("ARTICLE / VARIANTE", margin + 8, y + 7, { width: 300 })
      doc.text("SKU / EAN", margin + 315, y + 7, { width: 120 })
      doc.text("QUANTITÉ", margin + 440, y + 7, { width: 65, align: "right" })
    }

    y += 28

    // Table Rows
    const rows =
      isInvoice && invoice
        ? invoice.items
        : order.items.map((it) => ({
            id: it.id,
            title: it.title,
            variantTitle: it.variantTitle,
            sku: it.sku || it.barcode,
            quantity: it.quantity,
            unitPrice: 0,
            lineTotal: 0,
          }))

    rows.forEach((row, idx) => {
      if (y > doc.page.height - 140) {
        doc.addPage()
        y = margin
      }
      const rowH = row.variantTitle ? 30 : 22
      if (idx % 2 === 1) {
        doc.rect(margin, y - 3, contentW, rowH).fill("#f8fafc")
      }
      doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(9.5)

      if (isInvoice && invoice) {
        doc.text(row.title, margin + 8, y, { width: 235 })
        if (row.variantTitle) {
          doc.fillColor("#64748b").font("Helvetica").fontSize(8.5).text(row.variantTitle, margin + 8, y + 12, { width: 235 })
        }
        doc.fillColor("#334155").font("Helvetica").fontSize(8.5).text(row.sku || "—", margin + 248, y, { width: 80 })
        doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(9.5).text(String(row.quantity), margin + 330, y, { width: 35, align: "center" })
        doc.font("Helvetica").text(formatMoney(row.unitPrice, invoice.currencyCode), margin + 370, y, { width: 65, align: "right" })
        doc.font("Helvetica-Bold").text(formatMoney(row.lineTotal, invoice.currencyCode), margin + 440, y, { width: 65, align: "right" })
      } else {
        doc.text(row.title, margin + 8, y, { width: 300 })
        if (row.variantTitle) {
          doc.fillColor("#64748b").font("Helvetica").fontSize(8.5).text(row.variantTitle, margin + 8, y + 12, { width: 300 })
        }
        doc.fillColor("#334155").font("Helvetica").fontSize(8.5).text(row.sku || "—", margin + 315, y, { width: 120 })
        doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(10).text(`×${row.quantity}`, margin + 440, y, { width: 65, align: "right" })
      }

      y += rowH
    })

    // Totals block
    y += 14
    doc.moveTo(margin, y).lineTo(pageW - margin, y).lineWidth(1).stroke("#cbd5e1")
    y += 12

    if (isInvoice && invoice) {
      const totalsX = pageW - margin - 210
      const printTotalLine = (label: string, val: string, bold = false) => {
        doc
          .fillColor(bold ? "#0f172a" : "#475569")
          .font(bold ? "Helvetica-Bold" : "Helvetica")
          .fontSize(bold ? 12 : 9.5)
          .text(label, totalsX, y, { width: 110 })
          .text(val, totalsX + 110, y, { width: 100, align: "right" })
        y += bold ? 20 : 16
      }

      printTotalLine("Sous-total :", formatMoney(invoice.subtotal, invoice.currencyCode))
      if (invoice.discountTotal > 0) {
        printTotalLine("Remise :", `- ${formatMoney(invoice.discountTotal, invoice.currencyCode)}`)
      }
      printTotalLine("Livraison :", formatMoney(invoice.shippingTotal, invoice.currencyCode))
      if (invoice.taxTotal > 0) {
        printTotalLine("TVA incluse :", formatMoney(invoice.taxTotal, invoice.currencyCode))
      }
      y += 4
      printTotalLine("TOTAL TTC :", formatMoney(invoice.total, invoice.currencyCode), true)
    } else {
      const totalUnits = rows.reduce((sum, r) => sum + r.quantity, 0)
      doc
        .fillColor("#0f172a")
        .font("Helvetica-Bold")
        .fontSize(11)
        .text(`Total articles : ${totalUnits} unité${totalUnits > 1 ? "s" : ""}`, margin, y, {
          width: contentW,
          align: "right",
        })
    }

    // Footer
    doc
      .fillColor("#94a3b8")
      .font("Helvetica")
      .fontSize(8)
      .text(
        `Document généré par Intercom WMS le ${new Date().toLocaleString("fr-FR")} — ${sender.companyName || order.storeName}`,
        margin,
        doc.page.height - 46,
        { width: contentW, align: "center" }
      )

    doc.end()
  })
}

/**
 * Converts any uploaded file (PDF or PNG/JPG image) into a print-ready A4 PDF buffer
 * for remote silent printing on the Epson ET-2710.
 */
export async function normalizeUploadedDocumentToA4Pdf(input: {
  fileBase64: string
  mimeType: string
  fileName?: string
}): Promise<Buffer> {
  const cleanBase64 = input.fileBase64.replace(/^data:[^;]+;base64,/i, "").trim()
  const rawBuffer = Buffer.from(cleanBase64, "base64")
  if (rawBuffer.length < 16) {
    throw new Error("Fichier vide ou invalide")
  }

  const mime = input.mimeType.toLowerCase()
  const isPdfHeader = rawBuffer.subarray(0, 5).toString("ascii") === "%PDF-"

  if (mime.includes("pdf") || isPdfHeader) {
    if (!isPdfHeader) {
      throw new Error("Le fichier ne semble pas être un PDF valide (%PDF- manquant)")
    }
    return rawBuffer
  }

  if (mime.includes("png") || mime.includes("jpeg") || mime.includes("jpg")) {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: "A4",
        margin: 0,
        info: {
          Title: input.fileName || "Document A4 Intercom",
          Author: "Intercom WMS",
        },
      })
      const chunks: Buffer[] = []
      doc.on("data", (c: Buffer) => chunks.push(c))
      doc.on("end", () => resolve(Buffer.concat(chunks)))
      doc.on("error", reject)

      const marginPt = mm(10)
      const maxW = doc.page.width - marginPt * 2
      const maxH = doc.page.height - marginPt * 2
      try {
        doc.image(rawBuffer, marginPt, marginPt, {
          fit: [maxW, maxH],
          align: "center",
          valign: "center",
        })
      } catch (err) {
        reject(new Error(`Image invalide (utilisez PNG, JPG ou PDF) : ${(err as Error).message}`))
        return
      }
      doc.end()
    })
  }

  throw new Error(
    `Format non pris en charge (${input.mimeType}). Formats acceptés : PDF, PNG, JPG.`
  )
}
