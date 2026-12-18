export type ReverbControls = { wet: number; decay: number; damping: number }
export type ReverbOutput = { analyser: AnalyserNode; setControls: (controls: ReverbControls) => void }

const delaySeconds = [0.031, 0.037, 0.041, 0.047, 0.053]

function nextPrime(value: number) {
  let candidate = Math.max(2, Math.round(value))
  const isPrime = (n: number) => {
    for (let d = 2; d * d <= n; d += 1) if (n % d === 0) return false
    return true
  }
  while (!isPrime(candidate)) candidate += 1
  return candidate
}

export function createReverbProcessor(sampleRate: number) {
  const delays = delaySeconds.map((seconds) => nextPrime(sampleRate * seconds))
  const buffers = delays.map((length) => [new Float32Array(length), new Float32Array(length)])
  const lowpassState = delays.map(() => [0, 0])
  const indices = delays.map(() => 0)
  let controls: ReverbControls = { wet: 0.25, decay: 0.45, damping: 0.55 }

  return {
    setControls(next: ReverbControls) { controls = next },
    process(inputLeft: Float32Array, inputRight: Float32Array, outputLeft: Float32Array, outputRight: Float32Array) {
      const feedback = 0.15 + controls.decay * 0.82
      const cutoff = 12000 - controls.damping * 11400
      const smoothing = 1 - Math.exp(-2 * Math.PI * cutoff / sampleRate)

      for (let frame = 0; frame < inputLeft.length; frame += 1) {
        const inputL = inputLeft[frame]
        const inputR = inputRight[frame]
        let echoesL = 0
        let echoesR = 0

        for (let line = 0; line < delays.length; line += 1) {
          const index = indices[line]
          const lineBuffer = buffers[line]
          const lineState = lowpassState[line]
          const delayedL = lineBuffer[0][index]
          const delayedR = lineBuffer[1][index]
          lineState[0] += smoothing * (delayedL - lineState[0])
          lineState[1] += smoothing * (delayedR - lineState[1])
          lineBuffer[0][index] = inputL + feedback * lineState[0]
          lineBuffer[1][index] = inputR + feedback * lineState[1]
          indices[line] = (index + 1) % delays[line]
          echoesL += delayedL
          echoesR += delayedR
        }

        outputLeft[frame] = echoesL * controls.wet / delays.length
        outputRight[frame] = echoesR * controls.wet / delays.length
      }
    },
  }
}

export function createReverb(context: AudioContext, source: MediaElementAudioSourceNode) {
  const processor = createReverbProcessor(context.sampleRate)
  const node = context.createScriptProcessor(1024, 2, 2)
  const analyser = context.createAnalyser()
  const dry = context.createGain()
  analyser.fftSize = 2048
  analyser.smoothingTimeConstant = 0.78
  dry.gain.value = 1
  node.onaudioprocess = (event) => {
    const input = event.inputBuffer
    const output = event.outputBuffer
    const inputLeft = input.getChannelData(0)
    const inputRight = input.numberOfChannels > 1 ? input.getChannelData(1) : inputLeft
    const outputLeft = output.getChannelData(0)
    const outputRight = output.numberOfChannels > 1 ? output.getChannelData(1) : outputLeft
    processor.process(inputLeft, inputRight, outputLeft, outputRight)
  }
  source.connect(dry)
  dry.connect(analyser)
  source.connect(node)
  node.connect(analyser)
  analyser.connect(context.destination)

  return {
    analyser,
    setControls: (controls: ReverbControls) => {
      processor.setControls(controls)
      dry.gain.setTargetAtTime(1 - controls.wet * 0.45, context.currentTime, 0.02)
    },
  }
}
