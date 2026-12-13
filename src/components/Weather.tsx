import { useCallback, useEffect, useRef, useState } from 'react'
import { localKey } from '../lib/event'
import { confidence, daysUntil, describe, fetchForecast, uvLabel, type Forecast, type Place } from '../lib/weather'

const KEY = localKey('weather.v2')
const STALE_MS = 5 * 60 * 1000

type Cached = Forecast & { at?: string }
const where = (p: Place) => `${p.latitude},${p.longitude}`

function cached(place: Place): Forecast | null {
  try {
    const f = JSON.parse(localStorage.getItem(KEY) || 'null') as Cached | null
    // Only for the same place, and recount the days in case the copy is from an earlier day.
    return f && f.at === where(place) ? { ...f, daysOut: daysUntil(place.timezone) } : null
  } catch {
    return null
  }
}

/** Christmas Day forecast card for the event's town. Shows the last copy straight away, then fetches the latest. */
export function Weather({ place }: { place: Place }) {
  return <Forecaster key={where(place)} place={place} />
}

function Forecaster({ place }: { place: Place }) {
  const [f, setF] = useState<Forecast | null>(() => cached(place))
  const [state, setState] = useState<'loading' | 'ok' | 'none' | 'error'>(f ? 'ok' : 'loading')
  const last = useRef(0)

  const load = useCallback(async () => {
    if (Date.now() - last.current < STALE_MS) return
    last.current = Date.now()
    try {
      const next = await fetchForecast(place)
      if (next) {
        setF(next)
        setState('ok')
        try {
          localStorage.setItem(KEY, JSON.stringify({ ...next, at: where(place) }))
        } catch {
          /* private mode */
        }
      } else setState((s) => (s === 'ok' ? s : 'none'))
    } catch {
      last.current = 0
      setState((s) => (s === 'ok' ? s : 'error'))
    }
  }, [place])

  useEffect(() => {
    load()
    const wake = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', wake)
    return () => document.removeEventListener('visibilitychange', wake)
  }, [load])

  if (daysUntil(place.timezone) < 0) return null

  const head = (
    <span className="wx-k">
      Christmas Day · {place.name}
    </span>
  )

  if (!f || state !== 'ok')
    return (
      <section className="wx" aria-label="Christmas Day weather" aria-busy={state === 'loading'}>
        {head}
        <p className="wx-why">
          {state === 'loading' && 'Checking the forecast…'}
          {state === 'none' && 'The forecast for Christmas Day isn’t out yet. It appears about two weeks before.'}
          {state === 'error' && (
            <>
              Couldn’t get the forecast.{' '}
              <button className="mini" onClick={() => ((last.current = 0), setState('loading'), load())}>
                Try again
              </button>
            </>
          )}
        </p>
      </section>
    )

  const c = confidence(f)
  const w = describe(f.code)
  const round = (x: number | null) => (x === null ? '–' : Math.round(x))
  const time = new Date(f.fetchedAt).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: place.timezone })

  return (
    <section className="wx" aria-label="Christmas Day weather">
      <div className="wx-top">
        {head}
        <span className={'wx-conf ' + c.level.toLowerCase()} title={`Confidence ${c.score} out of 100`}>
          <span className="wx-bars" aria-hidden="true">
            <i className="on" />
            <i className={c.level !== 'Low' ? 'on' : ''} />
            <i className={c.level === 'High' ? 'on' : ''} />
          </span>
          {c.level} confidence
        </span>
      </div>
      <div className="wx-main">
        <span className="wx-emo" aria-hidden="true">
          {w.emoji}
        </span>
        <span className="wx-t">
          <b>{round(f.max)}°</b>
          <span className="sr"> top, </span>
          <small>
            {round(f.min)}°<span className="sr"> low</span>
          </small>
        </span>
        <span className="wx-desc">{w.label}</span>
      </div>
      <ul className="wx-facts">
        {f.rainChance !== null && (
          <li>
            <span aria-hidden="true">☔</span> {Math.round(f.rainChance)}% rain{f.rainMm !== null && f.rainMm >= 0.5 ? ` · ${Math.round(f.rainMm)} mm` : ''}
          </li>
        )}
        {f.uv !== null && (
          <li>
            <span aria-hidden="true">🕶️</span> UV {Math.round(f.uv)} {uvLabel(f.uv)}
          </li>
        )}
        {f.wind !== null && (
          <li>
            <span aria-hidden="true">💨</span> {Math.round(f.wind)} km/h
          </li>
        )}
      </ul>
      {f.uv !== null && Math.round(f.uv) >= 3 && <p className="wx-tip">Slip, slop, slap. Sunscreen and hats on.</p>}
      <p className="wx-why">{c.why}</p>
      <p className="wx-src">
        Updated {time} ·{' '}
        <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
          Weather by Open-Meteo
        </a>
      </p>
    </section>
  )
}
