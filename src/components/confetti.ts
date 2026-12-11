import { reducedMotion } from '../lib/local'

const BITS = ['🎄', '✨', '🎁', '❄️', '⭐', '🍬']

/** A festive burst from the middle of a rectangle. Does nothing under reduced motion. */
export function burst(r: DOMRect) {
  if (reducedMotion()) return
  for (let k = 0; k < 22; k++) {
    const b = document.createElement('span')
    b.className = 'bit'
    b.textContent = BITS[k % BITS.length]
    b.setAttribute('aria-hidden', 'true')
    b.style.left = r.left + r.width / 2 + 'px'
    b.style.top = r.top + r.height / 2 + 'px'
    document.body.append(b)
    const a = Math.random() * Math.PI * 2
    const d = 70 + Math.random() * 130
    b.animate(
      [
        { transform: 'translate(0,0) scale(.6)', opacity: 1 },
        { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d - 60}px) rotate(${Math.random() * 360}deg) scale(1.2)`, opacity: 0 },
      ],
      { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.3,1)' },
    ).onfinish = () => b.remove()
  }
}
