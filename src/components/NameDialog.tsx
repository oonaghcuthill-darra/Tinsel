import { useState } from 'react'
import { cleanName, lc } from '../lib/names'
import { Sheet } from './Sheet'

export function NameDialog(props: { crew: string[]; current: string; onDone: (name: string) => void; onClose?: () => void }) {
  const [name, setName] = useState(props.current)
  const go = (n: string) => props.onDone(cleanName(n))
  return (
    <Sheet label="Who’s helping out?" centred onClose={props.onClose}>
      <div style={{ fontSize: 52 }} aria-hidden="true">
        🎄
      </div>
      <h2>Who’s helping out?</h2>
      <p>Tap your name, or pop it in, and see which gig has your name on it.</p>
      <div className="chips" role="group" aria-label="The crew">
        {props.crew.map((c) => (
          <button key={c} className={lc(c, name) ? 'on' : ''} aria-pressed={lc(c, name)} onClick={() => go(c)}>
            {c}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          go(name)
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="Or type your name" autoComplete="given-name" aria-label="Your name" enterKeyHint="go" />
        <button className="go" type="submit">
          Let’s go
        </button>
      </form>
      {props.onClose && (
        <button className="x" onClick={props.onClose}>
          Cancel
        </button>
      )}
    </Sheet>
  )
}
