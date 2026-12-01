// Finds speech in one long recording the way Vellum does (Silero VAD, its settings, 30 s windows on contexts
// of one thread each, then spans joined into chunks of up to 120 s) on whisper.cpp and on transcribe.cpp,
// and says how far the chunks transcribe.cpp gives are from whisper.cpp's.
// Usage: node vad.mjs <recording> converts it once; node vad.mjs runs and compares
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const AUDIO = 'data/vad/recording.wav'
const MODEL = `${process.env.APPDATA}/vellum/models/ggml-silero-v6.2.0/ggml-silero-v6.2.0.bin`
const THRESHOLD = 0.5
const PARAMS = { minSpeechDurationMs: 250, minSilenceDurationMs: 300, maxSpeechDurationS: 120, speechPadMs: 200 }
const MAX_CHUNK_MS = 120000
const JOIN_GAP_MS = 1000
const WINDOW_MS = 30000
const OVERLAP_MS = 1000
const CONTEXTS = Math.max(1, Math.min(12, cpus().length - 2))
const METHODS = {
  'whisper.cpp-windows': `whisper.cpp, 30 s windows on ${CONTEXTS} contexts (Vellum today)`,
  'transcribe.cpp-whole': 'transcribe.cpp, the whole recording in one run',
  'transcribe.cpp-windows': `transcribe.cpp, 30 s windows on ${CONTEXTS} sessions`
}

function toSpeechSpans(segments) {
  const spans = []
  for (const { t0, t1 } of segments) {
    const last = spans.at(-1)
    const start = Math.max(Math.round(t0), last?.end ?? 0)
    const end = Math.round(t1)
    if (last && start === last.end && end - last.start <= MAX_CHUNK_MS) last.end = Math.max(last.end, end)
    else if (end > start) spans.push({ start, end })
  }
  return spans
}

function groupSpeechSpans(spans) {
  const chunks = []
  let chunkMs = 0
  for (const span of spans) {
    const spanMs = span.end - span.start
    if (chunks.length > 0 && chunkMs + JOIN_GAP_MS + spanMs <= MAX_CHUNK_MS) {
      chunks.at(-1).push(span)
      chunkMs += JOIN_GAP_MS + spanMs
    } else {
      chunks.push([span])
      chunkMs = spanMs
    }
  }
  return chunks
}

const windowsOf = (totalMs) => {
  const windows = []
  for (let start = 0; start < totalMs; start += WINDOW_MS) windows.push({ start, end: Math.min(start + WINDOW_MS + OVERLAP_MS, totalMs) })
  return windows
}

async function inWindows(samples, open) {
  const windows = windowsOf(Math.floor(samples.length / 16))
  const found = []
  let next = 0
  const worker = async () => {
    const detect = await open()
    while (next < windows.length) {
      const index = next++
      const { start, end } = windows[index]
      found[index] = (await detect(samples.subarray(start * 16, end * 16))).map(({ t0, t1 }) => ({ t0: t0 + start, t1: t1 + start }))
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONTEXTS, windows.length) }, worker))
  return found.flat()
}

const transcribeCppOptions = {
  threshold: THRESHOLD,
  minSpeechMs: PARAMS.minSpeechDurationMs,
  minSilenceMs: PARAMS.minSilenceDurationMs,
  maxSpeechMs: PARAMS.maxSpeechDurationS * 1000,
  speechPadMs: PARAMS.speechPadMs
}

async function openTranscribeCpp() {
  const { TranscribeModel } = await import('transcribe-cpp')
  const model = await TranscribeModel.load(MODEL, { backend: 'cpu' })
  const vad = model.createVadSession({ nThreads: 1 })
  return async (samples) =>
    (await vad.run(samples, transcribeCppOptions)).segments.map(({ startSample, endSample }) => ({ t0: startSample / 16, t1: endSample / 16 }))
}

const RUNS = {
  'whisper.cpp-windows': async (samples) => {
    const { initWhisperVad } = await import('@fugood/whisper.node')
    return inWindows(samples, async () => {
      const context = await initWhisperVad({ filePath: MODEL, nThreads: 1, useGpu: false })
      return async (window) => {
        const pcm = Int16Array.from(window, (value) => Math.max(-32768, Math.min(32767, Math.round(value * 32768))))
        const segments = await context.detectSpeechData(pcm.buffer, { ...PARAMS, threshold: THRESHOLD })
        return segments.map(({ t0, t1 }) => ({ t0: t0 * 10, t1: t1 * 10 }))
      }
    })
  },
  'transcribe.cpp-whole': async (samples) => (await openTranscribeCpp())(samples),
  'transcribe.cpp-windows': (samples) => inWindows(samples, openTranscribeCpp)
}

const samplesOf = () => {
  const wav = readFileSync(AUDIO)
  return Float32Array.from(new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length)), (value) => value / 32768)
}
const outputOf = (method) => `data/vad/${method}.json`

function overlapMs(a, b) {
  let total = 0
  let j = 0
  for (const span of a) {
    while (j < b.length && b[j].end <= span.start) j += 1
    for (let k = j; k < b.length && b[k].start < span.end; k += 1) total += Math.min(span.end, b[k].end) - Math.max(span.start, b[k].start)
  }
  return total
}

if (import.meta.main && process.argv[2] && !METHODS[process.argv[2]]) {
  mkdirSync('data/vad', { recursive: true })
  execFileSync(require('../transcription/node_modules/ffmpeg-static'), ['-v', 'error', '-y', '-i', process.argv[2], '-ac', '1', '-ar', '16000', AUDIO])
  process.exit(0)
}

if (import.meta.main && METHODS[process.argv[2]]) {
  const method = process.argv[2]
  const samples = samplesOf()
  const begin = performance.now()
  const segments = await RUNS[method](samples)
  const ms = Math.round(performance.now() - begin)
  const spans = toSpeechSpans(segments)
  writeFileSync(outputOf(method), JSON.stringify({ method, ms, audioMs: Math.floor(samples.length / 16), spans, chunks: groupSpeechSpans(spans) }))
  process.exit(0)
}

if (import.meta.main) {
  for (const method of Object.keys(METHODS)) {
    if (existsSync(outputOf(method))) continue
    console.log(method)
    execFileSync(process.execPath, ['vad.mjs', method], { stdio: 'inherit' })
  }
  const runs = Object.fromEntries(Object.keys(METHODS).map((method) => [method, JSON.parse(readFileSync(outputOf(method), 'utf8'))]))
  const base = runs['whisper.cpp-windows']
  const speech = (spans) => spans.reduce((sum, { start, end }) => sum + end - start, 0)
  const minutes = (ms) => `${(ms / 60000).toFixed(1)} min`
  const lines = [
    `Recording: ${minutes(base.audioMs)}, threshold ${THRESHOLD}`,
    '',
    '| Speech detection | Time | Speech found | Spans | Chunks | Speech whisper.cpp also found | Speech only this found |',
    '| --- | --- | --- | --- | --- | --- | --- |'
  ]
  for (const [method, run] of Object.entries(runs)) {
    const shared = overlapMs(run.spans, base.spans)
    lines.push(
      `| ${METHODS[method]} | ${(run.ms / 1000).toFixed(1)} s | ${minutes(speech(run.spans))} | ${run.spans.length} | ${run.chunks.length} | ${((100 * shared) / speech(base.spans)).toFixed(1)} % | ${minutes(speech(run.spans) - shared)} |`
    )
  }
  writeFileSync('vad.md', `${lines.join('\n')}\n`)
  console.log(lines.join('\n'))
}
