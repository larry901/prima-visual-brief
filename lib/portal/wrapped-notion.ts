import { loadClientEditSnapshots, notionConfigured, type NotionFetch } from './notion-edits'
import { parseNotionPageId } from './notion-id'
import {
  summarizeWrappedEdits,
  type WrappedNotionSummary,
} from './wrapped'

/**
 * Read this client's Edit rows and turn them into Wrapped prefill.
 * Read-only. A failure leaves the editor usable with manual counts.
 */
export async function loadWrappedNotionPrefill(
  notionClientId: string | null,
  year: number,
  options: { fetchImpl?: NotionFetch; fresh?: boolean } = {},
): Promise<WrappedNotionSummary> {
  const summary = summarizeWrappedEdits([], year, notionClientId)
  if (!parseNotionPageId(notionClientId)) return summary
  if (!notionConfigured()) {
    return {
      ...summary,
      linked: true,
      available: false,
      note: 'Notion is not connected, so video counts are not prefilled. You can type them. A few videos may be missing even when Notion is connected, so check the number before you publish.',
    }
  }
  try {
    const pages = await loadClientEditSnapshots(notionClientId ?? '', options)
    return summarizeWrappedEdits(pages, year, notionClientId)
  } catch (error) {
    console.error('Wrapped Notion prefill unavailable', error instanceof Error ? error.message : 'error')
    return {
      ...summary,
      linked: true,
      available: false,
      note: 'Notion could not be read just now. Your saved numbers are unchanged. A few videos may be missing from Notion, so check any count you enter.',
    }
  }
}
