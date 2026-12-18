import type { Station } from './xiphDirectory'

export type ProbeAudio = (streamUrl: string, signal?: AbortSignal) => Promise<boolean>
export type ProbeProgress = (checked: number, total: number, playable: Station[]) => void

export function probeAudioStream(streamUrl: string, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio')
    let finished = false
    const timeout = window.setTimeout(() => finish(false), 8000)

    function finish(playable: boolean) {
      if (finished) return
      finished = true
      window.clearTimeout(timeout)
      signal?.removeEventListener('abort', handleAbort)
      audio.onloadedmetadata = null
      audio.onloadeddata = null
      audio.oncanplay = null
      audio.onerror = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      resolve(playable)
    }

    function handleAbort() {
      finish(false)
    }

    if (signal?.aborted) {
      finish(false)
      return
    }

    signal?.addEventListener('abort', handleAbort, { once: true })
    audio.preload = 'metadata'
    audio.muted = true
    audio.onloadedmetadata = () => finish(true)
    audio.onloadeddata = () => finish(true)
    audio.oncanplay = () => finish(true)
    audio.onerror = () => finish(false)
    audio.src = streamUrl
    audio.load()
  })
}

export async function filterReachableStations(
  stations: Station[],
  probe: ProbeAudio = probeAudioStream,
  options: { concurrency?: number; signal?: AbortSignal; onProgress?: ProbeProgress } = {},
): Promise<Station[]> {
  const { concurrency = 6, signal, onProgress } = options
  const playableIndices = new Set<number>()
  let nextIndex = 0
  let checked = 0

  async function worker() {
    while (!signal?.aborted) {
      const index = nextIndex++
      if (index >= stations.length) return
      if (await probe(stations[index].streamUrl, signal)) playableIndices.add(index)
      checked += 1
      onProgress?.(checked, stations.length, stations.filter((_, itemIndex) => playableIndices.has(itemIndex)))
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, stations.length) }, worker))
  return stations.filter((_, index) => playableIndices.has(index))
}
