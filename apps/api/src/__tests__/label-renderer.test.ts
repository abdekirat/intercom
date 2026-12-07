import { describe, expect, it } from "vitest"
import {
  interpolateFieldText,
  mmToPt,
  normalizeDriveImageUrl,
  renderProductLabelPdf,
} from "../modules/labels/label-pdf.renderer.js"

describe("Primera LX610e product label PDF renderer", () => {
  it("converts millimeters to PDF points accurately", () => {
    expect(mmToPt(25.4)).toBeCloseTo(72, 4)
    expect(mmToPt(70)).toBeCloseTo(198.425, 2)
  })

  it("normalizes Google Drive share URLs into direct download links", () => {
    expect(
      normalizeDriveImageUrl("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing")
    ).toBe("https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz")

    expect(
      normalizeDriveImageUrl("https://drive.google.com/open?id=987654321_abc")
    ).toBe("https://drive.google.com/uc?export=download&id=987654321_abc")

    expect(normalizeDriveImageUrl("https://cdn.example.com/label.png")).toBe(
      "https://cdn.example.com/label.png"
    )
  })

  it("interpolates dynamic template variables with fallback defaults", () => {
    const field = {
      id: "f1",
      key: "lot",
      label: "Lot",
      template: "Lot : {{lot}} — DLUO {{dluo}}",
      defaultValue: "LOT-DEFAULT",
      xMm: 5,
      yMm: 5,
      widthMm: 50,
      fontSizePt: 9,
      bold: false,
      color: "#0f172a",
      align: "left" as const,
    }
    expect(interpolateFieldText(field, { lot: "L2026-42", dluo: "12/2027" })).toBe(
      "Lot : L2026-42 — DLUO 12/2027"
    )
    expect(interpolateFieldText(field, {})).toBe("Lot : LOT-DEFAULT — DLUO ")
  })

  it("renders a valid 1:1 millimeter PDF for PRE_DIECUT without CutContour spot color", async () => {
    const pdf = await renderProductLabelPdf({
      widthMm: 70,
      heightMm: 45,
      cutMode: "PRE_DIECUT",
      cutShape: "ROUNDED",
      cutCornerRadiusMm: 3,
      fields: [
        {
          id: "f-prod",
          key: "produit",
          label: "Produit",
          template: "{{produit}}",
          defaultValue: "Amnesia 5g",
          xMm: 4,
          yMm: 6,
          widthMm: 62,
          fontSizePt: 11,
          bold: true,
          color: "#0f172a",
          align: "center",
        },
      ],
      variables: { produit: "Amnesia Haze 5g" },
    })

    const raw = pdf.toString("latin1")
    expect(raw.startsWith("%PDF-")).toBe(true)
    expect(raw).not.toContain("/CutContour")
  })

  it("embeds CutContour Separation spot color when cutMode is CONTINUOUS_CUT", async () => {
    const pdf = await renderProductLabelPdf({
      widthMm: 60,
      heightMm: 60,
      cutMode: "CONTINUOUS_CUT",
      cutShape: "CIRCLE",
      cutCornerRadiusMm: 0,
      fields: [],
      variables: {},
    })

    const raw = pdf.toString("latin1")
    expect(raw.startsWith("%PDF-")).toBe(true)
    expect(raw).toContain("/CutContour")
    expect(raw).toContain("/Separation")
  })
})
