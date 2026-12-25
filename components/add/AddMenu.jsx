import { useEffect, useRef } from 'react'
import Icon from '@/components/ui/Icons'
import { canTakePhoto } from '@/lib/capture'
import { speechSupported } from '@/lib/speech'
import { useEscape } from '@/hooks/layers'

// What the + button offers: scan a bill (camera on phones), upload a bill photo, say it (voice,
// where the browser can), add by hand, or save a place to try (Want to try, same form).
// The bill choices are real file inputs, so the photo is picked in the same tap (phones refuse to
// open the camera from code that runs later) and handed over with onPick({ file }).
export default function AddMenu({ onPick, onClose }) {
  const ref = useRef(null)
  const phone = canTakePhoto(window)
  useEscape(onClose)

  useEffect(() => {
    const out = e => { if (!ref.current?.contains(e.target) && !e.target.closest?.('[data-addbtn]')) onClose() }
    document.addEventListener('mousedown', out)
    return () => document.removeEventListener('mousedown', out)
  }, [onClose])

  const file = e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick({ file: f }) }
  const row = (icon, bg, fg, title, sub) => (
    <>
      <span className="qicon" style={{ background: bg, color: fg }}><Icon name={icon} size={20} /></span>
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
        <span className="block text-[13px]" style={{ color: 'var(--mute)' }}>{sub}</span>
      </span>
    </>
  )

  return (
    <>
      <div className="scrim mobile-only" onMouseDown={onClose} />
      <div ref={ref} className="actsheet" role="menu" aria-label="Add">
        {phone && (
          <label className="actrow" role="menuitem">
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={file} data-testid="add-camera" />
            {row('camera', 'var(--accent-soft)', 'var(--accent-ink)', 'Scan a bill', 'Take a photo — dishes and prices fill in')}
          </label>
        )}
        <label className="actrow" role="menuitem">
          <input type="file" accept="image/*" className="hidden" onChange={file} data-testid="add-upload" />
          {row('upload', 'var(--accent-soft)', 'var(--accent-ink)', phone ? 'Upload bill photo' : 'Scan a bill photo', 'From your gallery or files')}
        </label>
        {speechSupported(window) && (
          <button type="button" className="actrow" role="menuitem" onClick={() => onPick({ voice: true })}>
            {row('mic', 'var(--pri-soft)', 'var(--pri)', 'Say it', '“Sankalp, masala dosa, 180 rupees, 5 stars”')}
          </button>
        )}
        <button type="button" className="actrow" role="menuitem" onClick={() => onPick({})}>
          {row('pencil', 'var(--pri-soft)', 'var(--pri)', 'Add manually', 'Type in the place and dishes')}
        </button>
        <button type="button" className="actrow" role="menuitem" onClick={() => onPick({ wish: true })}>
          {row('bookmark', 'var(--soft)', 'var(--ink)', 'Save a place to try', 'Heard of a good place? Keep it for later')}
        </button>
      </div>
    </>
  )
}
