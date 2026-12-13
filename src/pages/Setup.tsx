import { useEffect, useState } from 'react'
import { Masthead } from '../components/Masthead'
import { canSetUp, setUp, setupStatus, type LinkStatus } from '../lib/setup'

const token = new URLSearchParams(location.search).get('t') ?? ''

/** /new?t=<setup link>: a host makes their own Christmas. */
export function Setup() {
  const [status, setStatus] = useState<LinkStatus | 'checking' | 'offline'>(token && canSetUp ? 'checking' : 'unknown')
  const [done, setDone] = useState<{ code: string; pin: string } | null>(null)

  useEffect(() => {
    if (status !== 'checking') return
    setupStatus(token).then(setStatus, () => setStatus('offline'))
  }, [status])

  return (
    <div id="app">
      <Masthead />
      <main className="page" aria-label="Set up your Christmas">
        {done ? (
          <Ready code={done.code} pin={done.pin} />
        ) : status === 'checking' ? (
          <p className="sum" role="status">
            Checking your setup link…
          </p>
        ) : status === 'offline' ? (
          <div role="alert">
            <h2 className="pt2">Couldn’t check your link</h2>
            <p className="sum">Check your connection, then try again.</p>
            <button className="go" onClick={() => setStatus('checking')}>
              Try again
            </button>
          </div>
        ) : status === 'unknown' ? (
          <div role="alert">
            <h2 className="pt2">That setup link doesn’t work</h2>
            <p className="sum">{canSetUp ? 'Check you opened the whole link from your email. It’s long, and some apps cut it short.' : 'Setup needs the live database, so it doesn’t work in the demo.'}</p>
          </div>
        ) : status === 'used' ? (
          <Recover onDone={(code, pin) => setDone({ code, pin })} />
        ) : (
          <Form onDone={(code, pin) => setDone({ code, pin })} />
        )}
      </main>
    </div>
  )
}

function Form({ onDone }: { onDone: (code: string, pin: string) => void }) {
  const [name, setName] = useState('')
  const [hostName, setHostName] = useState('')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [starter, setStarter] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const problem = !hostName.trim() ? 'Add your name.' : pin.length < 8 ? 'Use a host PIN of at least 8 characters.' : pin !== pin2 ? 'The two PINs don’t match.' : ''

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        if (problem) return setErr(problem)
        setBusy(true)
        setErr('')
        try {
          const code = await setUp(token, { name: name.trim(), hostName: hostName.trim(), pin, starter })
          // The host just told us their name, so don't ask again on this phone.
          try {
            localStorage.setItem(`tinsel.${code}.name`, hostName.trim())
            localStorage.setItem(`tinsel.${code}.seen`, '1')
          } catch {
            /* private mode: they'll be asked */
          }
          onDone(code, pin)
        } catch (x) {
          setErr(x instanceof Error ? x.message : 'Couldn’t set it up. Try again.')
          setBusy(false)
        }
      }}
    >
      <h2 className="pt2">Set up your Christmas</h2>
      <p className="sum">Takes a minute. You can change all of it later in Host tools.</p>

      <label className="field">
        <span>What’s it called?</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Christmas" />
      </label>
      <label className="field">
        <span>Your name</span>
        <input value={hostName} onChange={(e) => setHostName(e.target.value)} maxLength={20} autoComplete="given-name" required />
      </label>
      <p className="note">Guests see this as the host.</p>

      <label className="field">
        <span>Host PIN</span>
        <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="new-password" minLength={8} required aria-describedby="pin-note" />
      </label>
      <label className="field">
        <span>Host PIN again</span>
        <input type="password" value={pin2} onChange={(e) => setPin2(e.target.value)} autoComplete="new-password" minLength={8} required />
      </label>
      <p className="note" id="pin-note">
        8 characters or more. Only you need it, to edit gigs, times and owners. Guests never see it.
      </p>

      <h3 className="grp" id="start-h">Start with</h3>
      <div className="pick" role="radiogroup" aria-labelledby="start-h">
        <Option
          id="starter"
          on={starter}
          onPick={() => setStarter(true)}
          title="A starter plan"
          text="25 gigs ready to hand out, most with a shopping list. Think oysters, a tomahawk, roasty pots, Christmas cake and sausages for the kids, over six courses from nibbles to games. Nobody’s on them yet and every time is TBC."
        />
        <Option
          id="courses"
          on={!starter}
          onPick={() => setStarter(false)}
          title="Just the courses"
          text="A blank board with five courses: nibbles, starters, mains, dessert and a kids’ table. No gigs yet. You add your own."
        />
      </div>
      <p className="note">Either way, you can add, change or delete gigs later in Host tools.</p>

      <p className="note" role="alert" style={{ color: 'var(--accent-ink)', fontWeight: 700 }}>
        {err}
      </p>
      <button className="go green" type="submit" disabled={busy}>
        {busy ? 'Setting it up…' : 'Make my Christmas'}
      </button>
    </form>
  )
}

/** The link's been used. Its PIN brings the links back, in case the first reply got lost. */
function Option(props: { id: string; on: boolean; onPick: () => void; title: string; text: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.on}
      aria-labelledby={`${props.id}-t`}
      aria-describedby={`${props.id}-d`}
      className={props.on ? 'on' : ''}
      onClick={props.onPick}
    >
      <i aria-hidden="true" />
      <span>
        <b id={`${props.id}-t`}>{props.title}</b>
        <small id={`${props.id}-d`}>{props.text}</small>
      </span>
    </button>
  )
}

function Recover({ onDone }: { onDone: (code: string, pin: string) => void }) {
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setErr('')
        try {
          onDone(await setUp(token, { name: '', hostName: '', pin, starter: false }), pin)
        } catch {
          setErr('That PIN didn’t match. After lots of wrong tries it pauses for 10 minutes.')
          setBusy(false)
        }
      }}
    >
      <h2 className="pt2">This link has made its Christmas</h2>
      <p className="sum">If that was you, type your host PIN to get your links again.</p>
      <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="Host PIN" aria-label="Host PIN" autoComplete="current-password" />
      <p className="note" role="alert">
        {err}
      </p>
      <button className="go" type="submit" disabled={busy || !pin}>
        {busy ? 'Checking…' : 'Get my links'}
      </button>
    </form>
  )
}

function Ready({ code, pin }: { code: string; pin: string }) {
  const guest = `${location.origin}/e/${code}`
  const host = `${guest}/host?host=${encodeURIComponent(pin)}`
  return (
    <div>
      <h2 className="pt2">Your Christmas is ready 🎄</h2>
      <p className="sum">Save both links now, somewhere you’ll find them again.</p>

      <h3 className="grp">For everyone</h3>
      <LinkBox link={guest} label="Guest link" share />
      <p className="note">Send this to the family. They tap their name and they’re in. No accounts.</p>

      <h3 className="grp">Just for you</h3>
      <LinkBox link={host} label="Your host link" />
      <p className="note">Opens Host tools, already unlocked, on any phone. Don’t forward it.</p>

      <a className="go green" href={host} style={{ display: 'block', textAlign: 'center', textDecoration: 'none', marginTop: 12 }}>
        Open my Christmas
      </a>
    </div>
  )
}

function LinkBox({ link, label, share }: { link: string; label: string; share?: boolean }) {
  const [copied, setCopied] = useState(false)
  const canShare = share && typeof navigator.share === 'function'
  return (
    <div className="addrow" style={{ marginTop: 0 }}>
      <input value={link} readOnly aria-label={label} onFocus={(e) => e.currentTarget.select()} />
      <button
        className="mini"
        type="button"
        onClick={async () => {
          if (canShare) return void navigator.share({ title: 'Our Christmas on Tinsel', url: link }).catch(() => {})
          try {
            await navigator.clipboard.writeText(link)
            setCopied(true)
            window.setTimeout(() => setCopied(false), 2000)
          } catch {
            /* the box is selectable instead */
          }
        }}
      >
        {canShare ? 'Share' : copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}
