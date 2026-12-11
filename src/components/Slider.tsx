import { useRef, useState } from 'react'

/**
 * Slide to accept. Drag the thumb past 88% to fire, otherwise it springs back.
 * Enter or Space on the thumb also fires. Only the thumb blocks touch scrolling,
 * so the carousel still swipes.
 */
export function Slider(props: { emoji: string; title: string; busy: boolean; onAccept: (thumb: DOMRect) => void }) {
  const track = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLButtonElement>(null)
  const drag = useRef<{ start: number; on: boolean; moved: boolean }>({ start: 0, on: false, moved: false })
  const [x, setX] = useState(0)
  const [anim, setAnim] = useState(false)

  const max = () => (track.current && thumb.current ? track.current.clientWidth - thumb.current.offsetWidth - 8 : 0)
  const fire = () => {
    if (props.busy || !thumb.current) return
    setAnim(true)
    setX(max())
    props.onAccept(thumb.current.getBoundingClientRect())
  }
  const p = max() > 0 ? Math.min(1, x / max()) : 0

  return (
    <div className="track" ref={track} style={{ ['--p' as string]: p }}>
      <span className="lbl" aria-hidden="true">
        {props.busy ? 'Locking it in…' : 'Slide to take the gig'}
      </span>
      <button
        ref={thumb}
        className="thumb"
        aria-label={`Take the gig: ${props.title}. Drag right, or press Enter.`}
        style={{ transform: `translateX(${x}px)`, transition: anim ? 'transform .25s' : 'none' }}
        onPointerDown={(e) => {
          if (props.busy) return
          drag.current = { start: e.clientX - x, on: true, moved: false }
          setAnim(false)
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!drag.current.on) return
          drag.current.moved = true
          setX(Math.max(0, Math.min(max(), e.clientX - drag.current.start)))
        }}
        onPointerUp={() => {
          if (!drag.current.on) return
          drag.current.on = false
          setAnim(true)
          if (x >= max() * 0.88) fire()
          else setX(0)
        }}
        onPointerCancel={() => {
          drag.current.on = false
          setAnim(true)
          setX(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            fire()
          }
        }}
        onClick={(e) => e.preventDefault()}
      >
        {props.emoji}
      </button>
    </div>
  )
}
