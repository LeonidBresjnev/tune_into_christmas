import { useEffect, useRef, useState } from 'react'
import { stations } from './stations'
import { fetchChristmasStations } from './xiphDirectory'
import { filterReachableStations } from './streamProbe'
import { createReverb, type ReverbControls } from './reverb'

export default function App() {
  const [selectedUrl, setSelectedUrl] = useState(stations[0].streamUrl)
  const [playing, setPlaying] = useState(false)
  const [status, setStatus] = useState('Ready to tune in')
  const [availableStations, setAvailableStations] = useState<typeof stations>([])
  const [directoryStatus, setDirectoryStatus] = useState('Loading Christmas stations…')
  const [directoryRetry, setDirectoryRetry] = useState(0)
  const [scanProgress, setScanProgress] = useState({ checked: 0, total: 0 })
  const audio = useRef<HTMLAudioElement>(null)
  const directFallback = useRef<HTMLAudioElement | null>(null)
  const audioContext = useRef<AudioContext | null>(null)
  const reverbSource = useRef<MediaElementAudioSourceNode | null>(null)
  const updateReverb = useRef<((controls: ReverbControls) => void) | null>(null)
  const outputAnalyser = useRef<AnalyserNode | null>(null)
  const [reverb, setReverb] = useState<ReverbControls>({ wet: 0.25, decay: 0.45, damping: 0.55 })
  const [outputLevel, setOutputLevel] = useState(0)
  const [frequencyLevels, setFrequencyLevels] = useState<number[]>(Array(32).fill(0))
  const selected = Math.max(0, availableStations.findIndex((item) => item.streamUrl === selectedUrl))
  const station = availableStations.find((item) => item.streamUrl === selectedUrl) ?? availableStations[0] ?? stations[0]

  useEffect(() => { updateReverb.current?.(reverb) }, [reverb])

  useEffect(() => {
    const analyser = outputAnalyser.current
    if (!playing || !analyser) {
      setOutputLevel(0)
      setFrequencyLevels(Array(32).fill(0))
      return
    }
    const timeData = new Uint8Array(analyser.fftSize)
    const frequencyData = new Uint8Array(analyser.frequencyBinCount)
    let frame = 0
    const updateMeters = () => {
      analyser.getByteTimeDomainData(timeData)
      analyser.getByteFrequencyData(frequencyData)
      let sum = 0
      for (const sample of timeData) {
        const normalized = (sample - 128) / 128
        sum += normalized * normalized
      }
      const rms = Math.sqrt(sum / timeData.length)
      const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity
      setOutputLevel(Math.max(0, Math.min(100, Math.round((db + 60) * (100 / 60)))))
      const bars = Array.from({ length: 32 }, (_, index) => {
        const start = Math.max(1, Math.floor(Math.pow(frequencyData.length, index / 32)))
        const end = Math.max(start + 1, Math.floor(Math.pow(frequencyData.length, (index + 1) / 32)))
        let peak = 0
        for (let bin = start; bin < Math.min(end, frequencyData.length); bin += 1) peak = Math.max(peak, frequencyData[bin])
        return Math.round(peak / 255 * 100)
      })
      setFrequencyLevels(bars)
      frame = requestAnimationFrame(updateMeters)
    }
    updateMeters()
    return () => cancelAnimationFrame(frame)
  }, [playing])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setDirectoryStatus('Loading Christmas stations…')
    setAvailableStations([])
    setScanProgress({ checked: 0, total: 0 })

    async function loadAndCheckStations() {
      let directoryStations: typeof stations = []
      let directoryError = ''
      try {
        directoryStations = await fetchChristmasStations()
      } catch (error) {
        directoryError = error instanceof Error ? error.message : 'unknown error'
      }

      if (!active) return
      const uniqueStations = new Map([...directoryStations, ...stations].map((item) => [item.streamUrl, item]))
      const candidates = [...uniqueStations.values()]
      if (candidates.length === 0) {
        setDirectoryStatus(`No stations to check${directoryError ? ` · ${directoryError}` : ''}`)
        return
      }

      setScanProgress({ checked: 0, total: candidates.length })
      setDirectoryStatus(`Checking 0/${candidates.length} streams…`)
      const reachable = await filterReachableStations(candidates, undefined, {
        signal: controller.signal,
        onProgress: (checked, total, playable) => {
          if (!active) return
          setAvailableStations(playable)
          setScanProgress({ checked, total })
          setSelectedUrl((current) => playable.some((item) => item.streamUrl === current)
            ? current
            : playable[0]?.streamUrl ?? current)
          setDirectoryStatus(`Checking ${checked}/${total} streams · ${playable.length} reachable`)
        },
      })

      if (!active) return
      setAvailableStations(reachable)
      setScanProgress({ checked: candidates.length, total: candidates.length })
      setSelectedUrl((current) => reachable.some((item) => item.streamUrl === current)
        ? current
        : reachable[0]?.streamUrl ?? current)
      const summary = `${reachable.length} of ${candidates.length} streams reachable`
      setDirectoryStatus(directoryError ? `${summary} · directory update failed` : summary)
    }

    void loadAndCheckStations()
    return () => {
      active = false
      controller.abort()
    }
  }, [directoryRetry])

  async function togglePlayback() {
    if (availableStations.length === 0) return
    if (!audio.current) return
    if (playing) {
      audio.current.pause()
      directFallback.current?.pause()
      setPlaying(false)
      setStatus('Playback paused')
      return
    }
    try {
      if (!audioContext.current) audioContext.current = new AudioContext()
      if (!reverbSource.current) {
        reverbSource.current = audioContext.current.createMediaElementSource(audio.current)
        const output = createReverb(audioContext.current, reverbSource.current)
        outputAnalyser.current = output.analyser
        updateReverb.current = output.setControls
        output.setControls(reverb)
      }
      await audioContext.current.resume()
    } catch {
      audio.current.src = station.streamUrl
      try {
        await audio.current.play()
        setPlaying(true)
        setStatus('Live · audio effects unavailable')
      } catch {
        setPlaying(false)
        setStatus('Could not start stream · check the connection')
      }
      return
    }
    audio.current.src = station.streamUrl
    try {
      await audio.current.play()
      setPlaying(true)
      setStatus('Live · streaming now')
    } catch (error) {
      setPlaying(false)
      const reason = error instanceof DOMException ? error.name : 'NetworkError'
      setStatus(reason === 'NotAllowedError'
        ? 'Browser blocked playback · press Play again'
        : reason === 'NotSupportedError'
          ? 'Stream format is unsupported by this browser'
          : `Could not start stream (${reason}) · check the connection`)
    }
  }

  function chooseStation(streamUrl: string) {
    if (playing) audio.current?.pause()
    directFallback.current?.pause()
    setPlaying(false)
    setSelectedUrl(streamUrl)
    setStatus('Ready to tune in')
  }

  function reportMediaError() {
    if (audio.current?.crossOrigin === 'anonymous' && audio.current.src) {
      const fallback = new Audio(audio.current.src)
      directFallback.current?.pause()
      directFallback.current = fallback
      void fallback.play().then(() => {
        setPlaying(true)
        setStatus('Live · reverb unavailable for this stream')
      }).catch(() => {
        setPlaying(false)
        setStatus('Stream request failed · try another station')
      })
      return
    }
    setPlaying(false)
    const code = audio.current?.error?.code
    const reason = code === 2
      ? 'network error'
      : code === 3
        ? 'audio decode error'
        : code === 4
          ? 'server returned an unsupported response'
          : 'stream request failed'
    setStatus(`${reason} · ${station.streamUrl}`)
  }

  return (
    <main className="app-shell">
      <header className="topbar"><a className="brand" href="#home"><span className="brand-mark">N</span> NORTHWAVE</a><span className="top-label">INDEPENDENT RADIO · EST. 2024</span><span className="live-indicator"><i /> ON AIR</span></header>
      <section className="hero" id="home">
        <div className="hero-copy"><p className="eyebrow">A LITTLE CHRISTMAS MAGIC</p><h1>Tune into<br /><em>Christmas.</em></h1><p className="intro">The season’s soundtrack, all in one place. Choose from the live Christmas stations in the Icecast directory.</p><div className="hero-meta"><span>ALL SEASON</span><span className="meta-rule" /><span>LIVE FROM THE XIPH DIRECTORY</span></div></div>
        <div className="record-stage" aria-hidden="true"><img className="christmas-tree" src="https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f9/Christmas_Tree.png/960px-Christmas_Tree.png" alt="" /><div className={`record ${playing ? 'spinning' : ''}`}><div className="record-label"><span>NOËL</span><small>ICECAST<br />RADIO</small></div></div><div className="arm"><div className="arm-head" /></div><div className="record-caption">LET IT <span>✳</span> PLAY</div></div>
      </section>
      <section className="player-layout" aria-label="Radio player">
        <div className="player-card"><div className="card-top"><span className="eyebrow">NOW PLAYING</span><span className="stream-state"><i className={playing ? 'active' : ''} />{playing ? 'LIVE' : 'STANDBY'}</span></div><div className="track-info"><div className="artwork"><span>NW</span><i>✳</i></div><div><p className="track-label">NORTHWAVE RADIO</p><h2>{station.name}</h2><p className="track-sub">{station.genre} <span>·</span> {station.location}</p></div></div><audio crossOrigin="anonymous" ref={audio} onEnded={() => { setPlaying(false); setStatus('Stream ended') }} onError={reportMediaError} /><div className="controls"><button className="skip" aria-label="Previous station" onClick={() => chooseStation(availableStations[(selected + availableStations.length - 1) % availableStations.length].streamUrl)}>◂</button><button className="play-button" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlayback}>{playing ? 'Ⅱ' : '▶'}</button><button className="skip" aria-label="Stop" onClick={() => { audio.current?.pause(); directFallback.current?.pause(); if (audio.current) audio.current.currentTime = 0; setPlaying(false); setStatus('Playback stopped') }}>■</button><div className="control-divider" /><span className="control-status">{status}</span><button className="volume" aria-label="Volume">◖<span>━━━</span></button></div><div className="progress"><span /><i /></div><div className="output-visuals" aria-label="Audio output meters"><div className="output-meter"><div className="output-meter-heading"><span>OUTPUT LEVEL</span><strong>{outputLevel}%</strong></div><div className="output-meter-track" role="meter" aria-label="Total output volume" aria-valuemin={0} aria-valuemax={100} aria-valuenow={outputLevel}><i style={{ width: `${outputLevel}%` }} /></div></div><div className="spectrum-panel"><span className="spectrum-label">VOLUME BY FREQUENCY</span><div className="frequency-spectrum" role="img" aria-label="Output frequency spectrum">{frequencyLevels.map((level, index) => <i key={index} style={{ height: `${Math.max(3, level)}%` }} />)}</div></div></div><div className="reverb-controls" aria-label="Reverb controls">{([ ["wet", "REVERB"], ["decay", "DECAY"], ["damping", "DAMPING"] ] as const).map(([key, label]) => <label key={key}>{label}<span>{Math.round(reverb[key] * 100)}%</span><input aria-label={label} type="range" min="0" max="1" step="0.01" value={reverb[key]} onChange={(event) => setReverb({ ...reverb, [key]: Number(event.target.value) })} /></label>)}</div><div className="player-footer"><span>ICECAST STREAM</span><span>NO TRACK DATA <b>·</b> LIVE RADIO</span></div></div>
        <aside className="station-list"><div className="list-heading"><div><p className="eyebrow">XIPH · CHRISTMAS</p><h2>Stations</h2></div><span className="station-count">{String(availableStations.length).padStart(2, '0')}</span></div><div className="station-items">{availableStations.map((item, index) => <button className={`station-item ${selectedUrl === item.streamUrl ? 'selected' : ''}`} key={item.streamUrl} onClick={() => chooseStation(item.streamUrl)}><span className="station-index">{String(index + 1).padStart(2, '0')}</span><span className="station-detail"><strong>{item.name}</strong><small>{item.genre} · {item.location.split(' · ')[0]}</small></span><span className="station-action">{selectedUrl === item.streamUrl && playing ? 'Ⅱ' : '↗'}</span></button>)}</div>{directoryStatus.startsWith('Checking') && <div className="station-scan"><div className="station-scan-bar" role="progressbar" aria-label="Checking station streams" aria-valuemin={0} aria-valuemax={scanProgress.total} aria-valuenow={scanProgress.checked}><span style={{ width: `${scanProgress.total ? (scanProgress.checked / scanProgress.total) * 100 : 0}%` }} /></div><span>{scanProgress.checked} / {scanProgress.total} checked · {availableStations.length} ready</span></div>}<p className="directory-status" role="status">{directoryStatus}</p>{(directoryStatus.includes('directory update failed') || directoryStatus.startsWith('0 of')) && <button className="directory-retry" onClick={() => setDirectoryRetry((count) => count + 1)}>RETRY STATION CHECK</button>}<a className="directory-link" href="https://dir.xiph.org/genres/christmas" target="_blank" rel="noreferrer">EXPLORE THE ICECAST DIRECTORY <span>↗</span></a></aside>
      </section>
      <footer className="footer"><span>GOOD MUSIC. GOOD COMPANY.</span><span>MADE FOR THE MOMENT <b>✳</b></span><span>© NORTHWAVE RADIO</span></footer>
    </main>
  )
}
