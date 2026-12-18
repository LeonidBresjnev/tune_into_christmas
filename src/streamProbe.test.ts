import { describe, expect, it, vi } from 'vitest'
import { filterReachableStations } from './streamProbe'
import type { Station } from './xiphDirectory'

const candidates: Station[] = [
  { name: 'Available', genre: 'Christmas', location: 'Icecast directory', streamUrl: 'https://radio.example/good' },
  { name: 'Missing', genre: 'Christmas', location: 'Icecast directory', streamUrl: 'https://radio.example/404' },
]

describe('Christmas station reachability filter', () => {
  it('keeps only streams that pass the browser audio probe', async () => {
    const probe = vi.fn(async (url: string) => url.endsWith('/good'))
    const onProgress = vi.fn()

    const reachable = await filterReachableStations(candidates, probe, { concurrency: 1, onProgress })

    expect(reachable).toEqual([candidates[0]])
    expect(probe).toHaveBeenCalledTimes(2)
    expect(onProgress).toHaveBeenLastCalledWith(2, 2, [candidates[0]])
  })
})
