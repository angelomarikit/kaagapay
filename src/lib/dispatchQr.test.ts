import { describe, expect, it } from 'vitest'
import { encodeBoardingQrString, parseBoardingQrString, QR_PAYLOAD_PREFIX } from '@/lib/dispatchQr'

describe('dispatchQr', () => {
  it('round-trips JSON payload', () => {
    const token = 'a'.repeat(64)
    const raw = encodeBoardingQrString(token)
    expect(parseBoardingQrString(raw)).toBe(token)
  })

  it('parses prefixed token', () => {
    expect(parseBoardingQrString(`${QR_PAYLOAD_PREFIX}abc123`)).toBe('abc123')
  })

  it('parses bare hex token', () => {
    const token = 'f'.repeat(64)
    expect(parseBoardingQrString(token)).toBe(token)
  })
})