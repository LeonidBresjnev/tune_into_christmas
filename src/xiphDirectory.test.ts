import { describe, expect, it, vi } from 'vitest'
import { fetchChristmasStations, parseChristmasDirectoryPage } from './xiphDirectory'

describe('Xiph Christmas directory', () => {
  it('extracts direct Play URLs and skips directory pages', () => {
    const html = `
      <h1>Christmas streams</h1>
      <article><h3>Station One</h3><a href="https://radio.example/stream.mp3" aria-label="Play station">Listen</a></article>
      <article><h3>Broken entry</h3><a href="https://dir.xiph.org/genres/christmas">Play</a></article>
      <a href="/genres/Christmas?cursor=next" rel="next" aria-label="Next page">›</a>
    `
    const page = parseChristmasDirectoryPage(html, 'https://dir.xiph.org/genres/Christmas')

    expect(page.stations).toEqual([{
      name: 'Station One', genre: 'Christmas', location: 'Icecast directory', streamUrl: 'https://radio.example/stream.mp3',
    }])
    expect(page.nextPage).toBe('/api/xiph/genres/Christmas?cursor=next')
  })

  it('loads all pages and deduplicates stream URLs', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => '<h3>Station One</h3><a href="https://radio.example/one">Play</a><a href="/genres/Christmas?cursor=next">Next</a>',
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () => '<h3>Station Two</h3><a href="https://radio.example/two">Play</a><h3>Station One duplicate</h3><a href="https://radio.example/one">Play</a>',
      })

    const stations = await fetchChristmasStations(fetcher as typeof fetch)

    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(stations.map((station) => station.name)).toEqual(['Station One', 'Station Two'])
  })
})
