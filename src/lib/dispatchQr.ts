/** Payload embedded in driver boarding QR codes (scanned by dispatchers). */
export type DispatchBoardingQrPayload = {
  v: 1
  app: 'kaagapay'
  token: string
}

export const QR_PAYLOAD_PREFIX = 'KAAGAPAY:BOARDING:'

export function buildBoardingQrPayload(token: string): DispatchBoardingQrPayload {
  return { v: 1, app: 'kaagapay', token }
}

export function encodeBoardingQrString(token: string): string {
  return JSON.stringify(buildBoardingQrPayload(token))
}

export function parseBoardingQrString(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  if (trimmed.startsWith(QR_PAYLOAD_PREFIX)) {
    return trimmed.slice(QR_PAYLOAD_PREFIX.length).trim() || null
  }

  try {
    const parsed = JSON.parse(trimmed) as Partial<DispatchBoardingQrPayload>
    if (parsed.app === 'kaagapay' && parsed.v === 1 && typeof parsed.token === 'string' && parsed.token.length > 0) {
      return parsed.token
    }
  } catch {
    /* fall through */
  }

  if (/^[a-f0-9]{64}$/i.test(trimmed)) {
    return trimmed
  }

  return null
}