/** Pull the playlist ID out of an open.spotify.com link, including invite links with ?si= and &pt=. */
export function playlistId(link: string | undefined): string | null {
  const m = link?.match(/^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?playlist\/([A-Za-z0-9]{10,40})/)
  return m ? m[1] : null
}

export const isSpotifyLink = (link: string) => /^https:\/\/(open\.spotify\.com|spotify\.link)\/\S*$/.test(link.trim())

export const embedUrl = (id: string, dark: boolean) => `https://open.spotify.com/embed/playlist/${id}?utm_source=generator${dark ? '&theme=0' : ''}`
