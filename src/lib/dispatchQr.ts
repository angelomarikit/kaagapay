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
/** Permanent driver QR (printed on paper). Identifies the driver; the dispatcher's scan finds the driver's current trip. */
export const DRIVER_QR_PREFIX = 'KAAGAPAY:DRIVER:'

export function encodeDriverQrString(code: string): string {
  return `${DRIVER_QR_PREFIX}${code}`
}

export function parseDriverQrString(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed.startsWith(DRIVER_QR_PREFIX)) return null
  const code = trimmed.slice(DRIVER_QR_PREFIX.length).trim()
  return /^[a-z0-9]{16,128}$/i.test(code) ? code : null
}

export type ScannedQr = { kind: 'driver'; code: string } | { kind: 'boarding'; token: string }

/** One entry point for the dispatcher scanner: a printed driver QR or a rotating boarding QR. */
export function classifyScannedQr(raw: string): ScannedQr | null {
  const driver = parseDriverQrString(raw)
  if (driver) return { kind: 'driver', code: driver }
  const token = parseBoardingQrString(raw)
  if (token) return { kind: 'boarding', token }
  return null
}
