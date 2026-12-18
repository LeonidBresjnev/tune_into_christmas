import { afterEach, describe, expect, it, vi } from 'vitest'
import { stations } from './stations'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from './App'

vi.mock('./streamProbe', () => ({
  filterReachableStations: vi.fn(async (items: typeof stations) => items),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Icecast stations', () => {
  it('keeps the requested HearMe Christmas stream available as a fallback', () => {
    const station = stations.find((item) => item.streamUrl === 'http://radio.hearme.fm:8160/stream')
    expect(station).toBeDefined()
    expect(station?.genre).toBe('Christmas')
    expect(new URL(station!.streamUrl).protocol).toBe('http:')
  })

  it('assigns the HearMe URL to the audio player and starts playback on Play', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    render(<App />)
    await screen.findByText(/2 of 2 streams reachable/)
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    await waitFor(() => expect(play).toHaveBeenCalled())
    expect(document.querySelector('audio')).toHaveAttribute('src', stations[0].streamUrl)
    expect(screen.getByText('Live · audio effects unavailable')).toBeInTheDocument()
    play.mockRestore()
  })

  it('uses a direct MP3 stream for the Christmas station, not the Xiph HTML page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      text: async () => '<h3>1000 Weihnachten</h3><a href="https://1000weihnachten.stream.laut.fm/1000weihnachten">Play</a>',
    }))
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /1000 Weihnachten/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    await waitFor(() => expect(play).toHaveBeenCalled())
    expect(document.querySelector('audio')).toHaveAttribute('src', 'https://1000weihnachten.stream.laut.fm/1000weihnachten')
    expect(screen.getByText('2 of 2 streams reachable')).toBeInTheDocument()
    play.mockRestore()
  })
})
