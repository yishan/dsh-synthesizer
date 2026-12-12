import type { Project } from '../model.ts'
import { coverPainter, type CoverStyle } from './cover-art.ts'
import { renderProject } from './render.ts'

export function videoFormat() {
  if (typeof MediaRecorder === 'undefined' || typeof AudioContext === 'undefined'
    || typeof OfflineAudioContext === 'undefined' || typeof HTMLCanvasElement === 'undefined'
    || !HTMLCanvasElement.prototype.captureStream) return undefined
  return ['video/mp4;codecs=avc1.42E020,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/mp4'].find(type => MediaRecorder.isTypeSupported(type))
}

/** Only the isolated project mix reaches the recorder. Never request a mic or share the screen. */
export async function recordCover(project: Project, style: CoverStyle, seconds: 15 | 30,
  signal: AbortSignal, progress: (elapsed: number) => void): Promise<Blob> {
  signal.throwIfAborted()
  const format = videoFormat()
  if (!format) throw new Error('unsupported')
  const audio = new AudioContext()
  const stream = new MediaStream()
  let timer = 0
  let recorder: MediaRecorder | undefined
  try {
    await audio.resume()
    signal.throwIfAborted()
    const buffer = await renderProject(project, seconds)
    signal.throwIfAborted()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1080
    const paint = coverPainter(canvas, { ...project, loop: true }, style)
    const mix = audio.createMediaStreamDestination()
    const source = audio.createBufferSource()
    source.buffer = buffer
    source.connect(mix)
    stream.addTrack(mix.stream.getAudioTracks()[0])
    stream.addTrack(canvas.captureStream(30).getVideoTracks()[0])
    const capture = new MediaRecorder(stream, { mimeType: format, videoBitsPerSecond: 7_000_000 })
    recorder = capture
    const parts: Blob[] = []
    const result = await new Promise<Blob>((resolve, reject) => {
      const cancel = () => reject(new Error('cancelled'))
      signal.addEventListener('abort', cancel, { once: true })
      capture.ondataavailable = e => { if (e.data.size) parts.push(e.data) }
      capture.onerror = () => reject(new Error('encoder'))
      capture.onstop = () => {
        signal.removeEventListener('abort', cancel)
        if (parts.length === 0) reject(new Error('empty'))
        else resolve(new Blob(parts, { type: format.split(';')[0] }))
      }
      source.onended = () => {
        if (capture.state === 'recording') capture.stop()
      }
      paint(0, true)
      capture.start()
      const origin = audio.currentTime
      source.start(origin)
      const draw = () => {
        const elapsed = audio.currentTime - origin
        const beat = elapsed * project.bpm / 60 % (project.bars * project.beatsPerBar)
        paint(beat, true)
        progress(Math.min(seconds, Math.floor(elapsed)))
      }
      draw()
      timer = window.setInterval(draw, 1000 / 30)
    })
    return result
  } finally {
    clearInterval(timer)
    if (recorder?.state === 'recording') recorder.stop()
    stream.getTracks().forEach(track => track.stop())
    await audio.close()
  }
}
