/**
 * Christmas Day forecast from Open-Meteo (free, no key, open to browsers).
 * One request returns the default "best match" forecast plus several separate
 * weather models. How far out the day is, and how much the models agree, give
 * the confidence rating.
 */

export const CHRISTMAS = '2026-12-25'

/** Where the party is: each event's host picks it, stored as "Name|latitude|longitude|Time/Zone". */
export type Place = { name: string; latitude: number; longitude: number; timezone: string }

export function parsePlace(s: string | undefined): Place | null {
  const p = (s ?? '').split('|')
  if (p.length !== 4 || !p[0].trim()) return null
  const latitude = Number(p[1]), longitude = Number(p[2])
  if (!p[1] || !p[2] || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  try {
    new Intl.DateTimeFormat('en-AU', { timeZone: p[3] })
  } catch {
    return null
  }
  return { name: p[0].trim(), latitude, longitude, timezone: p[3] }
}

/** Six decimal places at most, which is what the database accepts. */
const coord = (x: number) => String(Math.round(x * 1e6) / 1e6)
export const placeSetting = (p: Place) => [p.name.replace(/\|/g, ' ').trim().slice(0, 60), coord(p.latitude), coord(p.longitude), p.timezone].join('|')

/** Towns that match a name, from Open-Meteo's free geocoding (no key, open to browsers). */
export async function searchPlaces(name: string, signal?: AbortSignal): Promise<(Place & { area: string })[]> {
  const q = new URLSearchParams({ name: name.trim(), count: '6', language: 'en', format: 'json' })
  const res = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + q, { signal })
  if (!res.ok) throw new Error('Couldn’t search for places. Try again.')
  const body = await res.json().catch(() => null)
  type Hit = { name: string; latitude: number; longitude: number; timezone?: string; admin1?: string; country?: string }
  return ((body?.results ?? []) as Hit[])
    .filter((r) => r.timezone && Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
    .map((r) => ({ name: r.name, latitude: r.latitude, longitude: r.longitude, timezone: r.timezone!, area: [r.admin1, r.country].filter(Boolean).join(', ') }))
}

/** Independent models compared for agreement. Ones that can't see that far ahead come back empty. */
const MODELS = ['ecmwf_ifs025', 'gfs_seamless', 'bom_access_global', 'icon_seamless']
const VARS = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max', 'precipitation_sum', 'uv_index_max', 'wind_speed_10m_max']

export type Forecast = {
  code: number | null
  max: number | null
  min: number | null
  rainChance: number | null
  rainMm: number | null
  uv: number | null
  wind: number | null
  /** Top temperature from each model that has a value, for the agreement check. */
  modelMax: number[]
  modelRain: number[]
  daysOut: number
  fetchedAt: number
}

export type Confidence = { level: 'Low' | 'Medium' | 'High'; score: number; why: string }

/** Today's date where the party is, as YYYY-MM-DD. */
function localToday(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function daysUntil(timezone: string, date = CHRISTMAS, now = new Date()): number {
  return Math.round((Date.parse(date) - Date.parse(localToday(timezone, now))) / 86_400_000)
}

export async function fetchForecast(place: Place, signal?: AbortSignal): Promise<Forecast | null> {
  const daysOut = daysUntil(place.timezone)
  if (daysOut < 0) return null
  const q = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    timezone: place.timezone,
    start_date: CHRISTMAS,
    end_date: CHRISTMAS,
    daily: VARS.join(','),
    models: ['best_match', ...MODELS].join(','),
  })
  const res = await fetch('https://api.open-meteo.com/v1/forecast?' + q, { signal })
  const body = await res.json().catch(() => null)
  // Too far out: Open-Meteo only forecasts about 16 days ahead.
  if (!res.ok || !body || body.error) return null
  const d = body.daily ?? {}
  const pick = (v: string, m: string): number | null => {
    const x = d[`${v}_${m}`]?.[0]
    return typeof x === 'number' && Number.isFinite(x) ? x : null
  }
  // The headline comes from best match, falling back to the first model with a value.
  const best = (v: string) => [pick(v, 'best_match'), ...MODELS.map((m) => pick(v, m))].find((x) => x !== null) ?? null
  const all = (v: string) => MODELS.map((m) => pick(v, m)).filter((x): x is number => x !== null)
  const f: Forecast = {
    code: best('weather_code'),
    max: best('temperature_2m_max'),
    min: best('temperature_2m_min'),
    rainChance: best('precipitation_probability_max'),
    rainMm: best('precipitation_sum'),
    uv: best('uv_index_max'),
    wind: best('wind_speed_10m_max'),
    modelMax: all('temperature_2m_max'),
    modelRain: all('precipitation_probability_max'),
    daysOut,
    fetchedAt: Date.now(),
  }
  return f.max === null && f.code === null ? null : f
}

const spread = (xs: number[]) => (xs.length > 1 ? Math.max(...xs) - Math.min(...xs) : 0)

/**
 * Confidence starts from how far out the day is (forecasts beyond a week are
 * rough), then drops when the separate models disagree.
 */
export function confidence(f: Forecast): Confidence {
  const d = f.daysOut
  let score = d >= 11 ? 20 : d >= 8 ? 35 : d >= 5 ? 55 : d >= 3 ? 70 : d === 2 ? 80 : d === 1 ? 88 : 95
  const t = spread(f.modelMax)
  const r = spread(f.modelRain)
  if (t > 4) score -= 15
  else if (t > 2) score -= 7
  if (r > 30) score -= 10
  score = Math.max(5, Math.min(100, score))
  const level = score < 40 ? 'Low' : score < 70 ? 'Medium' : 'High'

  const when = d === 0 ? 'It’s today' : d === 1 ? 'It’s tomorrow' : `It’s ${d} days out`
  const agree =
    f.modelMax.length < 2
      ? ''
      : t > 2
        ? `, and the weather models differ by about ${Math.round(t)}° on the top temp`
        : ', and the weather models broadly agree'
  const tail = level === 'Low' ? '. Expect this to change.' : level === 'Medium' ? '. Still firming up.' : '.'
  return { level, score, why: when + agree + tail }
}

/** UV categories as used by ARPANSA and the Bureau. */
export function uvLabel(uv: number): string {
  const u = Math.round(uv)
  return u <= 2 ? 'Low' : u <= 5 ? 'Moderate' : u <= 7 ? 'High' : u <= 10 ? 'Very high' : 'Extreme'
}

/** WMO weather codes to a short description and emoji. */
export function describe(code: number | null): { label: string; emoji: string } {
  if (code === null) return { label: 'Forecast', emoji: '🌤️' }
  if (code === 0) return { label: 'Clear and sunny', emoji: '☀️' }
  if (code === 1) return { label: 'Mostly sunny', emoji: '🌤️' }
  if (code === 2) return { label: 'Partly cloudy', emoji: '⛅' }
  if (code === 3) return { label: 'Cloudy', emoji: '☁️' }
  if (code === 45 || code === 48) return { label: 'Foggy', emoji: '🌫️' }
  if (code >= 51 && code <= 57) return { label: 'Drizzle', emoji: '🌦️' }
  if (code >= 61 && code <= 67) return { label: 'Rain', emoji: '🌧️' }
  if (code >= 71 && code <= 77) return { label: 'Snow', emoji: '❄️' }
  if (code >= 80 && code <= 82) return { label: 'Showers', emoji: '🌦️' }
  if (code >= 95) return { label: 'Storms', emoji: '⛈️' }
  return { label: 'Mixed', emoji: '🌤️' }
}
