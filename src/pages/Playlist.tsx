import { useEffect, useState } from 'react'
import { useTinselCtx, hostName } from '../context'
import { navigate } from '../lib/router'
import { embedUrl, playlistId } from '../lib/spotify'

function useDark() {
  const q = () => window.matchMedia?.('(prefers-color-scheme: dark)')
  const [dark, setDark] = useState(() => q()?.matches ?? false)
  useEffect(() => {
    const m = q()
    if (!m) return
    const on = () => setDark(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return dark
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

export function Playlist() {
  const { snap, hostPin } = useTinselCtx()
  const dark = useDark()
  const link = snap.settings.spotify_playlist
  const id = playlistId(link)

  return (
    <main className="page" aria-label="Playlist">
      <h2 className="pt2">The Chrissy playlist</h2>
      {link ? (
        <>
          <p className="sum">Everyone can add songs in Spotify. Free and Premium accounts both work.</p>
          <a className="go green spot" href={link} target="_blank" rel="noopener noreferrer">
            🎵 Add songs in Spotify
          </a>
          <p className="note">The first time, Spotify asks you to join the playlist. Say yes and you can add, remove and reorder songs.</p>
          {id && (
            <iframe
              key={id + dark}
              className="spot-embed"
              src={embedUrl(id, dark)}
              title="Christmas playlist on Spotify"
              height={352}
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
            />
          )}
          {id && <p className="note">If you’re not logged in to Spotify here, the player may only play short previews.</p>}
        </>
      ) : (
        <div className="spot-empty">
          <span aria-hidden="true">🎶</span>
          <p>{cap(hostName(snap))} hasn’t added the playlist yet. Check back soon.</p>
          {hostPin && (
            <button className="mini" onClick={() => navigate('host')}>
              Add it in Host tools
            </button>
          )}
        </div>
      )}
    </main>
  )
}
