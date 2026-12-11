import { useEffect, useRef, type ReactNode } from 'react'

/** A modal: bottom sheet by default, centred dialog with `centred`. Escape and tapping outside close it. */
export function Sheet(props: { label: string; onClose?: () => void; centred?: boolean; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const { onClose } = props

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    // Focus a field only when asked, so phones don't throw the keyboard up over the sheet.
    const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current
    first?.focus({ preventScroll: true })
    return () => before?.focus?.({ preventScroll: true })
  }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onClose) onClose()
      if (e.key !== 'Tab' || !panel.current) return
      const f = [...panel.current.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href]')].filter((x) => !x.hasAttribute('disabled'))
      if (!f.length) return
      const a = f[0], z = f[f.length - 1]
      if (e.shiftKey && document.activeElement === a) (e.preventDefault(), z.focus())
      else if (!e.shiftKey && document.activeElement === z) (e.preventDefault(), a.focus())
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])

  return (
    <div className={'shade' + (props.centred ? ' mid' : '')} onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="panel" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={props.label}>
        {props.children}
      </div>
    </div>
  )
}
