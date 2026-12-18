import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { stations } from './stations'
import App from './App'

vi.mock('./streamProbe', () => ({
  filterReachableStations: vi.fn(async (items: typeof stations) => items),
}))

type AudioNodeMock = { connections: unknown[]; connect: (destination: unknown) => void }
type ProcessorMock = AudioNodeMock & { onaudioprocess: ((event: AudioProcessingEvent) => void) | null }

const contexts: FakeAudioContext[] = []

function audioNode(): AudioNodeMock {
  return { connections: [], connect(destination) { this.connections.push(destination) } }
}

class FakeAudioContext {
  readonly destination = audioNode()
  readonly sampleRate = 48000
  readonly processor: ProcessorMock = { ...audioNode(), onaudioprocess: null }
  readonly dry = { ...audioNode(), gain: { value: 1, setTargetAtTime: vi.fn() } }
  readonly analyser = {
    ...audioNode(),
    fftSize: 2048,
    frequencyBinCount: 1024,
    smoothingTimeConstant: 0.78,
    getByteTimeDomainData(data: Uint8Array) { data.fill(128) },
    getByteFrequencyData(data: Uint8Array) { data.fill(0) },
  }
  readonly source = audioNode()
  constructor() { contexts.push(this) }
  resume = vi.fn(async () => undefined)
  createMediaElementSource() { return this.source }
  createScriptProcessor() { return this.processor }
  createAnalyser() { return this.analyser }
  createGain() { return this.dry }
}

afterEach(() => {
  cleanup()
  contexts.length = 0
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('reverb playback output', () => {
  it('sends non-zero processed samples to the audio destination after Play', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()

    render(<App />)
    await screen.findByText(/2 of 2 streams reachable/)
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    await waitFor(() => expect(screen.getByText('Live · streaming now')).toBeInTheDocument())

    const context = contexts[0]
    expect(context.source.connections).toContain(context.processor)
    expect(context.source.connections).toContain(context.dry)
    expect(context.processor.connections).toContain(context.analyser)
    expect(context.dry.connections).toContain(context.analyser)
    expect(context.analyser.connections).toContain(context.destination)

    const inputLeft = Float32Array.from({ length: 2048 }, (_, i) => Math.sin(i * 0.1) * 0.5)
    const inputRight = Float32Array.from({ length: 2048 }, (_, i) => Math.cos(i * 0.1) * 0.5)
    const outputLeft = new Float32Array(2048)
    const outputRight = new Float32Array(2048)
    const channels = [inputLeft, inputRight]
    const outputs = [outputLeft, outputRight]
    const buffer = (data: Float32Array[]) => ({
      numberOfChannels: data.length,
      getChannelData: (channel: number) => data[channel],
    })

    context.processor.onaudioprocess?.({
      inputBuffer: buffer(channels),
      outputBuffer: buffer(outputs),
    } as unknown as AudioProcessingEvent)

    expect(outputLeft.some((sample) => sample !== 0)).toBe(true)
    expect(outputRight.some((sample) => sample !== 0)).toBe(true)
  })
})
