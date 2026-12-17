import { quantityFor, videoInstanceLabel, videoTypeLabel, type VideoQuantityMap } from './video-quantities'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Parsed `video_details`. Values are one object, or an array of one object per video. */
export function videoDetailsRecord(raw: unknown): Record<string, unknown> {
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
  return value
}

function slotsFromStored(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.map((item) => (isRecord(item) ? item : {}))
  if (isRecord(value)) return [value]
  return []
}

/**
 * Form state for every type on the brief.
 * A legacy object becomes slot 1. Extra stored videos stay in memory when the count drops,
 * so raising the count again restores what the client already typed.
 */
export function initialDetailSlots(
  stored: unknown,
  types: readonly string[],
  quantities?: VideoQuantityMap | null,
): Record<string, unknown[]> {
  const map = videoDetailsRecord(stored)
  const keys = [...types]
  for (const key of Object.keys(map)) {
    if (!keys.includes(key)) keys.push(key)
  }
  const out: Record<string, unknown[]> = {}
  for (const type of keys) {
    const slots = slotsFromStored(map[type])
    const count = types.includes(type) ? quantityFor(type, quantities) : Math.max(slots.length, 1)
    while (slots.length < count) slots.push({})
    out[type] = slots
  }
  return out
}

/** Payload for save. Quantity 1 stays a single object. Above 1, one object per video, in order. */
export function videoDetailsForSave<T>(
  slotsByType: Record<string, T[]>,
  selected: readonly string[],
  quantities?: VideoQuantityMap | null,
): Record<string, T | T[]> {
  const out: Record<string, T | T[]> = {}
  const keys = [...selected]
  for (const key of Object.keys(slotsByType)) {
    if (!keys.includes(key)) keys.push(key)
  }
  for (const type of keys) {
    const slots = slotsByType[type] ?? []
    if (!selected.includes(type)) {
      if (slots.length > 1) out[type] = slots
      else if (slots.length === 1) out[type] = slots[0]
      continue
    }
    const count = quantityFor(type, quantities)
    if (count <= 1) {
      out[type] = slots[0] ?? ({} as T)
      continue
    }
    out[type] = Array.from({ length: count }, (_, index) => slots[index] ?? ({} as T))
  }
  return out
}

/**
 * Shape sanitized details for the quantities being saved.
 * An object stored beside a count above 1 is left as that object so an older brief is not rewritten
 * until the client saves separate videos. An array is the per-video shape and is fit to the count.
 * A count of 1 always stores one object.
 */
export function persistVideoDetails<T extends Record<string, unknown>>(
  details: Record<string, T | T[]>,
  selected: readonly string[],
  quantities?: VideoQuantityMap | null,
): Record<string, T | T[]> {
  const out: Record<string, T | T[]> = { ...details }
  for (const type of selected) {
    if (!(type in out)) continue
    const count = quantityFor(type, quantities)
    const value = out[type]
    if (count <= 1) {
      if (Array.isArray(value)) out[type] = value[0] ?? ({} as T)
      continue
    }
    if (!Array.isArray(value)) continue
    const items: T[] = []
    for (let index = 0; index < count; index += 1) {
      const item = value[index]
      items.push(isRecord(item) ? (item as T) : ({} as T))
    }
    out[type] = items
  }
  return out
}

export interface VideoSectionView {
  key: string
  type: string
  /** Set when this section is one video in a per-video list. Null on a legacy shared section. */
  index: number | null
  label: string
  detail: Record<string, unknown>
}

/**
 * Sections to show for one video type.
 * An array is one card per video (`Listing Tour #1`). A single object stays one card,
 * including older briefs that stored one shared detail for a count above 1 (`Listing Tour x2`).
 */
export function videoSectionsForType(
  type: string,
  stored: unknown,
  quantities?: VideoQuantityMap | null,
): VideoSectionView[] {
  if (Array.isArray(stored)) {
    const saved = Math.max(stored.length, 1)
    const total = quantityFor(type, quantities) <= 1 ? saved : Math.max(saved, quantityFor(type, quantities))
    if (total <= 1) {
      const only = stored[0]
      return [
        {
          key: type,
          type,
          index: null,
          label: type,
          detail: isRecord(only) ? only : {},
        },
      ]
    }
    return Array.from({ length: total }, (_, index) => {
      const item = stored[index]
      return {
        key: `${type}#${index + 1}`,
        type,
        index,
        label: videoInstanceLabel(type, index, total),
        detail: isRecord(item) ? item : {},
      }
    })
  }

  return [
    {
      key: type,
      type,
      index: null,
      label: videoTypeLabel(type, quantities),
      detail: isRecord(stored) ? stored : {},
    },
  ]
}

export function videoSectionsForBrief(
  types: readonly string[],
  stored: unknown,
  quantities?: VideoQuantityMap | null,
): VideoSectionView[] {
  const map = videoDetailsRecord(stored)
  return types.flatMap((type) => videoSectionsForType(type, map[type], quantities))
}
