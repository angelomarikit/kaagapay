import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { BrandLogo } from '@/components/branding/BrandLogo'
import { encodeDriverQrString } from '@/lib/dispatchQr'
import { cn } from '@/lib/utils'

export type DriverQrInfo = {
  driver_id: string
  full_name: string
  license_number: string | null
  qr_code: string
  contact_number?: string | null
  status?: string
  member_id?: string | null
}

/** Printed size of the QR itself: about half of an A4 sheet's height. */
export const PRINT_QR_MM = 145

export function useQrDataUrl(text: string | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    if (!text) {
      setUrl(null)
      return
    }
    // High error correction and a large bitmap so a worn or folded paper still scans, and so print stays sharp.
    QRCode.toDataURL(text, { width: 1400, margin: 1, errorCorrectionLevel: 'H' })
      .then((u) => {
        if (!cancelled) setUrl(u)
      })
      .catch(() => {
        if (!cancelled) setUrl(null)
      })
    return () => {
      cancelled = true
    }
  }, [text])
  return url
}

/**
 * One A4 page per driver. On screen it is a small preview; when printed the QR is about half an A4 sheet.
 * The same sheet is used by the encoder (print for any driver) and the driver (print their own).
 */
export function DriverQrSheet({ driver, lastOnPage = false, className }: { driver: DriverQrInfo; lastOnPage?: boolean; className?: string }) {
  const payload = encodeDriverQrString(driver.qr_code)
  const dataUrl = useQrDataUrl(payload)
  return (
    <section
      data-testid="driver-qr-sheet"
      className={cn(
        'flex flex-col items-center justify-between rounded-xl border border-slate-200 bg-white p-6 text-center',
        'print:h-[277mm] print:w-[190mm] print:rounded-none print:border-0 print:p-0',
        lastOnPage ? '' : 'print:break-after-page',
        className,
      )}
    >
      <header className="space-y-1">
        <BrandLogo variant="full" size="md" className="print:w-[110mm]" />
        <p className="text-xs font-semibold tracking-widest text-slate-500 uppercase print:text-base">Driver trip QR</p>
      </header>

      <div className="my-4 space-y-3">
        <h2 className="text-xl font-bold text-navy print:text-5xl">{driver.full_name}</h2>
        {driver.license_number ? <p className="text-sm text-slate-600 print:text-xl">License no. {driver.license_number}</p> : null}
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={`QR code for ${driver.full_name}`}
            className="mx-auto h-56 w-56 print:h-[145mm] print:w-[145mm]"
            style={{ imageRendering: 'pixelated' }}
          />
        ) : (
          <div className="mx-auto h-56 w-56 animate-pulse rounded bg-slate-100 print:h-[145mm] print:w-[145mm]" />
        )}
      </div>

      <footer className="space-y-1 text-xs text-slate-600 print:text-base">
        <p className="font-medium text-navy">Show this QR to the dispatcher before every trip.</p>
        <p>This code is yours alone. Do not share a photo of it.</p>
        <p className="font-mono break-all text-[9px] text-slate-400 print:text-[8pt]">{payload}</p>
      </footer>
    </section>
  )
}
