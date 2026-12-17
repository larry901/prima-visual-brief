/** How many of one video type a client can request on a single brief. */
export const MAX_VIDEO_QUANTITY = 10

export type VideoQuantityMap = Record<string, number>

const QUANTITY_ERROR = `Video quantity must be a whole number from 1 to ${MAX_VIDEO_QUANTITY}`

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A stored count is kept only when it is a whole number in range. Anything else reads as missing. */
export function acceptedVideoQuantity(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null
  if (value < 1 || value > MAX_VIDEO_QUANTITY) return null
  return value
}

/**
 * Parse a quantities map from a brief column, a request body, or nothing.
 * Missing, empty, and unreadable values are an empty map. Callers treat a missing type as 1.
 */
export function readVideoQuantities(raw: unknown): VideoQuantityMap {
  let value = raw
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return {}
    try {
      value = JSON.parse(trimmed) as unknown
    } catch {
      return {}
    }
  }
  if (!isRecord(value)) return {}
  const quantities: VideoQuantityMap = {}
  for (const [type, entry] of Object.entries(value)) {
    const qty = acceptedVideoQuantity(entry)
    if (qty == null) continue
    quantities[type] = qty
  }
  return quantities
}

/** Selected types with no stored count, and any unreadable count, are 1. */
export function quantityFor(type: string, quantities?: VideoQuantityMap | null): number {
  return acceptedVideoQuantity(quantities?.[type]) ?? 1
}

/** `Listing Tour` at 1, `Listing Tour x2` above that. Summary label for a type, not one video. */
export function videoTypeLabel(type: string, quantities?: VideoQuantityMap | null): string {
  const qty = quantityFor(type, quantities)
  return qty > 1 ? `${type} x${qty}` : type
}

/** `Listing Tour` when there is one video. `Listing Tour #2` when this card is one of several. */
export function videoInstanceLabel(type: string, index: number, count: number): string {
  if (!(count > 1)) return type
  const number = Number.isInteger(index) && index >= 0 ? index + 1 : 1
  return `${type} #${number}`
}

/** Two listing videos plus one intro is 3 deliverables. Types without a count add 1 each. */
export function countVideoDeliverables(types: readonly string[], quantities?: VideoQuantityMap | null): number {
  return types.reduce((sum, type) => sum + quantityFor(type, quantities), 0)
}

/**
 * Compare counts ignoring key order and entries of 1.
 * A brief saved before quantities existed matches a brief whose selected types are all 1.
 */
export function canonicalVideoQuantities(raw: unknown): string {
  const entries = Object.entries(readVideoQuantities(raw))
    .filter(([, qty]) => qty > 1)
    .sort(([a], [b]) => a.localeCompare(b))
  return JSON.stringify(Object.fromEntries(entries))
}

export interface ParsedVideoSelection {
  videoTypes: string[]
  videoQuantities: VideoQuantityMap
}

/**
 * Keep the video type list as strings. Quantities apply only to those types.
 * A missing map, or a missing key, is 1. A present key must be an integer from 1 to the max.
 * Counts for types that are not selected are ignored.
 */
export function parseVideoSelection(
  videoTypes: unknown,
  videoQuantities: unknown,
): { ok: true; value: ParsedVideoSelection } | { ok: false; error: string } {
  if (!Array.isArray(videoTypes)) return { ok: false, error: 'Select at least one video type' }
  const types: string[] = []
  for (const entry of videoTypes) {
    if (typeof entry !== 'string') continue
    const type = entry.trim()
    if (!type || types.includes(type)) continue
    types.push(type)
  }
  if (types.length === 0) return { ok: false, error: 'Select at least one video type' }

  if (videoQuantities == null) {
    return {
      ok: true,
      value: {
        videoTypes: types,
        videoQuantities: Object.fromEntries(types.map((type) => [type, 1])),
      },
    }
  }
  if (!isRecord(videoQuantities)) return { ok: false, error: QUANTITY_ERROR }

  const quantities: VideoQuantityMap = {}
  for (const type of types) {
    if (!(type in videoQuantities) || videoQuantities[type] == null) {
      quantities[type] = 1
      continue
    }
    const qty = acceptedVideoQuantity(videoQuantities[type])
    if (qty == null) return { ok: false, error: QUANTITY_ERROR }
    quantities[type] = qty
  }
  return { ok: true, value: { videoTypes: types, videoQuantities: quantities } }
}
