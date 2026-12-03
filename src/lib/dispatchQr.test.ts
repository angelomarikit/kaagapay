import { describe, expect, it } from 'vitest'
import {
  classifyScannedQr,
  DRIVER_QR_PREFIX,
  encodeBoardingQrString,
  encodeDriverQrString,
  parseBoardingQrString,
  parseDriverQrString,
  QR_PAYLOAD_PREFIX,
} from '@/lib/dispatchQr'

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

  it('round-trips a permanent driver code', () => {
    const code = 'ab12'.repeat(16)
    expect(encodeDriverQrString(code)).toBe(DRIVER_QR_PREFIX + code)
    expect(parseDriverQrString(encodeDriverQrString(code))).toBe(code)
  })

  it('rejects malformed driver codes', () => {
    expect(parseDriverQrString('KAAGAPAY:DRIVER:short')).toBeNull()
    expect(parseDriverQrString('KAAGAPAY:DRIVER:' + 'x y'.repeat(10))).toBeNull()
    expect(parseDriverQrString('f'.repeat(64))).toBeNull()
  })

  it('classifies driver and boarding scans without mixing them up', () => {
    const code = 'cd34'.repeat(16)
    expect(classifyScannedQr(encodeDriverQrString(code))).toEqual({ kind: 'driver', code })
    expect(classifyScannedQr(encodeBoardingQrString(code))).toEqual({ kind: 'boarding', token: code })
    expect(classifyScannedQr(code)).toEqual({ kind: 'boarding', token: code })
    expect(classifyScannedQr('hello')).toBeNull()
  })
})
