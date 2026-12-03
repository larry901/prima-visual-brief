import { isPersonalToken, openPersonalToken, personalLinkSecret, sealPersonalToken } from './personal-link'
import { hashToken, newToken } from './tokens'
import type { ClientRecord, PortalStore } from './types'
import type { WrappedRecord } from './wrapped'

export async function issueWrappedShare(
  store: PortalStore,
  clientId: number,
  year: number,
  secret?: string,
): Promise<string> {
  const token = newToken()
  const cipher = sealPersonalToken(token, personalLinkSecret(secret))
  await store.setWrappedShareToken(clientId, year, hashToken(token), cipher)
  return token
}

export async function revokeWrappedShare(store: PortalStore, clientId: number, year: number): Promise<void> {
  await store.setWrappedShareToken(clientId, year, null, null)
}

/** Staff copy needs the dashboard password. A leaked row is not itself a URL. */
export function readWrappedShareToken(record: WrappedRecord, secret?: string): string | null {
  if (!record.shareTokenHash || !record.shareTokenCipher) return null
  try {
    const token = openPersonalToken(record.shareTokenCipher, personalLinkSecret(secret))
    if (!token || hashToken(token) !== record.shareTokenHash) return null
    return token
  } catch {
    return null
  }
}

export async function findWrappedShare(
  store: PortalStore,
  token: string,
): Promise<{ client: ClientRecord; wrapped: WrappedRecord } | null> {
  const trimmed = token.trim()
  if (!isPersonalToken(trimmed)) return null
  return store.findClientWrappedByShareHash(hashToken(trimmed))
}
