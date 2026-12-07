import { useEffect, useRef, useState } from "react"
import type { LabelCutMode, LabelCutShape, LabelField } from "@intercom/shared"

export function toBrowserPreviewImageUrl(rawUrl?: string | null): string | null {
  if (!rawUrl?.trim()) return null
  const trimmed = rawUrl.trim()
  const fileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/)
  if (fileMatch?.[1]) {
    return `https://drive.google.com/thumbnail?id=${fileMatch[1]}&sz=w1200`
  }
  const idMatch = trimmed.match(/drive\.google\.com\/(?:open|uc)\?.*[?&]id=([a-zA-Z0-9_-]+)/)
  if (idMatch?.[1]) {
    return `https://drive.google.com/thumbnail?id=${idMatch[1]}&sz=w1200`
  }
  return trimmed
}

export function interpolatePreviewText(
  field: LabelField,
  variables: Record<string, string>
): string {
  const directValue = variables[field.key] ?? field.defaultValue ?? ""
  if (!field.template || !field.template.trim()) {
    return directValue
  }
  return field.template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, key: string) => {
    if (key in variables) return variables[key] ?? ""
    if (key === field.key) return directValue
    return ""
  })
}

interface LabelPreviewCanvasProps {
  widthMm: number
  heightMm: number
  cutMode: LabelCutMode
  cutShape: LabelCutShape
  cutCornerRadiusMm: number
  backgroundDataUrl?: string | null
  backgroundUrl?: string | null
  fields: LabelField[]
  variables: Record<string, string>
  selectedFieldId?: string | null
  onSelectField?: (fieldId: string) => void
  onMoveField?: (fieldId: string, xMm: number, yMm: number) => void
  maxWidthPx?: number
  maxHeightPx?: number
}

export function LabelPreviewCanvas({
  widthMm,
  heightMm,
  cutMode,
  cutShape,
  cutCornerRadiusMm,
  backgroundDataUrl,
  backgroundUrl,
  fields,
  variables,
  selectedFieldId,
  onSelectField,
  onMoveField,
  maxWidthPx = 460,
  maxHeightPx = 360,
}: LabelPreviewCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [dragging, setDragging] = useState<{
    fieldId: string
    startClientX: number
    startClientY: number
    origXMm: number
    origYMm: number
  } | null>(null)

  const safeW = Math.max(10, widthMm || 70)
  const safeH = Math.max(10, heightMm || 45)
  const scale = Math.min(maxWidthPx / safeW, maxHeightPx / safeH)
  const pixelW = Math.round(safeW * scale)
  const pixelH = Math.round(safeH * scale)
  const pxPerMm = pixelW / safeW

  const bgSrc = backgroundDataUrl || toBrowserPreviewImageUrl(backgroundUrl)

  useEffect(() => {
    if (!dragging || !onMoveField) return
    const handleMove = (e: PointerEvent) => {
      const dxMm = (e.clientX - dragging.startClientX) / pxPerMm
      const dyMm = (e.clientY - dragging.startClientY) / pxPerMm
      const nextX = Math.max(0, Math.min(safeW - 2, Math.round((dragging.origXMm + dxMm) * 2) / 2))
      const nextY = Math.max(0, Math.min(safeH - 2, Math.round((dragging.origYMm + dyMm) * 2) / 2))
      onMoveField(dragging.fieldId, nextX, nextY)
    }
    const handleUp = () => setDragging(null)
    window.addEventListener("pointermove", handleMove)
    window.addEventListener("pointerup", handleUp)
    return () => {
      window.removeEventListener("pointermove", handleMove)
      window.removeEventListener("pointerup", handleUp)
    }
  }, [dragging, onMoveField, pxPerMm, safeW, safeH])

  const cutBorderRadius =
    cutShape === "CIRCLE"
      ? "9999px"
      : cutShape === "ROUNDED"
      ? `${Math.max(0, Math.round(cutCornerRadiusMm * pxPerMm))}px`
      : "0px"

  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:14px_14px] p-5">
      <div
        ref={containerRef}
        style={{
          width: `${pixelW}px`,
          height: `${pixelH}px`,
          borderRadius: cutMode === "CONTINUOUS_CUT" ? cutBorderRadius : "6px",
        }}
        className="relative overflow-hidden bg-white shadow-lg ring-1 ring-slate-300 select-none"
      >
        {bgSrc ? (
          <img
            src={bgSrc}
            alt="Fond étiquette"
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-fill"
          />
        ) : (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-semibold text-slate-300">
            Fond blanc ({safeW} × {safeH} mm)
          </div>
        )}

        {/* Variable text fields */}
        {fields.map((field) => {
          const text = interpolatePreviewText(field, variables)
          const isSelected = selectedFieldId === field.id
          // 1 pt = 0.352778 mm
          const fontSizePx = Math.max(6, field.fontSizePt * 0.352778 * pxPerMm)
          return (
            <div
              key={field.id}
              onPointerDown={(e) => {
                onSelectField?.(field.id)
                if (onMoveField) {
                  e.preventDefault()
                  setDragging({
                    fieldId: field.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origXMm: field.xMm,
                    origYMm: field.yMm,
                  })
                }
              }}
              style={{
                left: `${(field.xMm / safeW) * 100}%`,
                top: `${(field.yMm / safeH) * 100}%`,
                width: `${(field.widthMm / safeW) * 100}%`,
                fontSize: `${fontSizePx}px`,
                lineHeight: 1.15,
                color: field.color,
                fontWeight: field.bold ? 700 : 400,
                textAlign: field.align,
              }}
              className={`absolute whitespace-pre-wrap break-words ${
                onMoveField ? "cursor-move" : "cursor-default"
              } ${
                isSelected
                  ? "rounded bg-sky-500/10 ring-1.5 ring-sky-500"
                  : onMoveField
                  ? "hover:ring-1 hover:ring-sky-400/70"
                  : ""
              }`}
            >
              {text || <span className="opacity-35 italic">[{field.label}]</span>}
            </div>
          )
        })}

        {/* CutContour visual indicator for Primera LX610e continuous blade */}
        {cutMode === "CONTINUOUS_CUT" && (
          <div
            style={{ borderRadius: cutBorderRadius }}
            className="pointer-events-none absolute inset-[2px] border-2 border-dashed border-fuchsia-500/85"
            title="Ligne de découpe vectorielle CutContour (Primera LX610e)"
          />
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold text-slate-500">
        <span className="rounded-md bg-white px-2 py-0.5 ring-1 ring-slate-200">
          {safeW} × {safeH} mm (1:1)
        </span>
        {cutMode === "CONTINUOUS_CUT" ? (
          <span className="rounded-md bg-fuchsia-50 px-2 py-0.5 text-fuchsia-700 ring-1 ring-fuchsia-200">
            Découpe CutContour ({cutShape === "CIRCLE" ? "Ronde" : cutShape === "ROUNDED" ? `Arrondie ${cutCornerRadiusMm}mm` : "Rectangle"})
          </span>
        ) : (
          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-emerald-700 ring-1 ring-emerald-200">
            Rouleau prédécoupé (Direct)
          </span>
        )}
        {onMoveField && (
          <span className="text-sky-600">Glissez les textes pour les déplacer</span>
        )}
      </div>
    </div>
  )
}
