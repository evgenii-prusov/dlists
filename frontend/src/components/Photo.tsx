import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

/** Lucide "camera", 1.8 px stroke: the item has a photo (R13b). */
export function CameraIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  )
}

/** A product photo over the whole screen, with its name. Tap anywhere, × or Escape closes it. */
export function PhotoViewer({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const { t } = useTranslation()
  const close = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    close.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div role="dialog" aria-modal="true" aria-label={t('photo.viewer', { name })} className="photo-viewer" onClick={onClose}>
      <div className="photo-viewer-bar">
        <p className="min-w-0 flex-1 truncate font-semibold">{name}</p>
        <button ref={close} type="button" className="btn-icon" aria-label={t('photo.close')} onClick={onClose}>
          ×
        </button>
      </div>
      <img src={url} alt={t('photo.alt', { name })} className="photo-viewer-img" />
    </div>
  )
}
