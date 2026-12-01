// Measures where each sentence of the long pieces lands, the way ../transcription/align.mjs does, for the word
// times Vellum gets from Whisper today (whisper.cpp tokens) and the ones it would get on transcribe.cpp
// (segments only, or its text given to Qwen3-ForcedAligner in pieces of up to 30 s as Vellum does)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { NORMALIZE } from '../transcription/normalize.mjs'
import { openOnnxAligner } from '../transcription/onnxAligner.mjs'
import { pieces } from '../transcription/recognizers.mjs'
import { MODELS } from './compare.mjs'

const CLIPS = '../transcription/data'
const ALIGNER = '../transcription/data/models/aligners/qwen3-forced-aligner-onnx'
const LANGUAGES = { chinese: 'zh', english: 'en' }
const MODEL = 'large-v3-turbo'
const METHODS = {
  'whisper.cpp-words': 'whisper.cpp, its own word times (Vellum today)',
  'whisper.cpp-dtw': 'whisper.cpp command line b5907 (CUDA), DTW token times',
  'transcribe.cpp-segments': 'transcribe.cpp, segment times only',
  'transcribe.cpp-aligner': 'transcribe.cpp + Qwen3-ForcedAligner q4 (DirectML), 30 s pieces'
}

const samplesOf = (wav) => Float32Array.from(new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length)), (value) => value / 32768)

async function openWhisperCppWords(language) {
  const { initWhisper } = await import('@fugood/whisper.node')
  const context = await initWhisper({ filePath: MODELS[MODEL], useGpu: true }, 'vulkan')
  return async (wav) => {
    const pcm = wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length)
    const { segments } = await context.transcribeData(pcm, { language, tokenTimestamps: true, maxLen: 1 }).promise
    return segments.map(({ text, t0, t1 }) => ({ word: text, start: t0 / 1000, end: t1 / 1000 }))
  }
}

// whisper.node does not expose DTW, so this runs whisper.cpp's own command line; DTW gives each token one
// point in time, so a token lasts until the next one starts
const CLI = 'data/whisper-cli/Release/whisper-cli.exe'
function openWhisperCppDtw(language) {
  return async (wav, clip, set) => {
    execFileSync(CLI, ['-m', MODELS[MODEL], '-f', `${CLIPS}/${set}/${clip.id}.wav`, '-l', language, '--dtw', 'large.v3.turbo', '-nfa', '-ojf', '-of', 'data/dtw', '-np'], { stdio: 'ignore' })
    const tokens = JSON.parse(readFileSync('data/dtw.json', 'utf8')).transcription.flatMap(({ tokens, offsets }) =>
      tokens.filter(({ text, t_dtw }) => t_dtw >= 0 && !text.startsWith('[_')).map(({ text, t_dtw }) => ({ word: text, at: t_dtw / 100, segmentEnd: offsets.to / 1000 }))
    )
    return tokens.map(({ word, at, segmentEnd }, i) => ({ word, start: at, end: Math.max(at, Math.min(tokens[i + 1]?.at ?? segmentEnd, segmentEnd)) }))
  }
}

async function openTranscribeCpp(language) {
  const { TranscribeModel } = await import('transcribe-cpp')
  const model = await TranscribeModel.load(MODELS[MODEL], { backend: 'vulkan' })
  const session = model.createSession({ nThreads: 4 })
  return async (samples) => (await session.run(samples, { language, timestamps: 'segment' })).segments
}

function sentencePieces(parts, maxSeconds) {
  const out = []
  for (const part of parts) {
    const last = out.at(-1)
    if (last && part.end - last.start <= maxSeconds) last.end = part.end
    else out.push({ start: part.start, end: part.end })
  }
  return out
}

async function openMethod(method, language) {
  if (method === 'whisper.cpp-words') return openWhisperCppWords(language)
  if (method === 'whisper.cpp-dtw') return openWhisperCppDtw(language)
  const transcribe = await openTranscribeCpp(language)
  if (method === 'transcribe.cpp-segments') {
    return async (wav) =>
      (await transcribe(samplesOf(wav))).map(({ text, t0Ms, t1Ms }) => ({ word: text, start: t0Ms / 1000, end: t1Ms / 1000 }))
  }
  const align = await openOnnxAligner(ALIGNER, 'model_q4.onnx', 'dml')
  return async (wav, clip) => {
    const samples = samplesOf(wav)
    const words = []
    for (const piece of sentencePieces(clip.parts, 30)) {
      const slice = samples.subarray(Math.round(piece.start * 16000), Math.round(piece.end * 16000))
      const text = (await transcribe(slice)).map(({ text }) => text).join('')
      const found = await align(slice, text)
      words.push(...found.map((word) => ({ ...word, start: word.start + piece.start, end: word.end + piece.start })))
    }
    return words
  }
}

function speechBounds(wav, part) {
  const from = 44 + Math.round(part.start * 16000) * 2
  const pcm = wav.buffer.slice(wav.byteOffset + from, wav.byteOffset + from + Math.round((part.end - part.start) * 16000) * 2)
  const found = pieces(pcm, 3600)
  if (!found.length) return null
  return { start: part.start + found[0].start / 16000, end: part.start + found.at(-1).end / 16000 }
}

function matchedPairs(reference, found) {
  const rows = reference.length + 1
  const cols = found.length + 1
  const cost = new Uint32Array(rows * cols)
  for (let i = 0; i < rows; i += 1) cost[i * cols] = i
  for (let j = 0; j < cols; j += 1) cost[j] = j
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const same = reference[i - 1].token === found[j - 1].token ? 0 : 1
      cost[i * cols + j] = Math.min(cost[(i - 1) * cols + j] + 1, cost[i * cols + j - 1] + 1, cost[(i - 1) * cols + j - 1] + same)
    }
  }
  const pairs = []
  for (let i = rows - 1, j = cols - 1; i > 0 && j > 0; ) {
    const same = reference[i - 1].token === found[j - 1].token
    if (same && cost[i * cols + j] === cost[(i - 1) * cols + j - 1]) {
      pairs.push([i - 1, j - 1])
      i -= 1
      j -= 1
    } else if (cost[i * cols + j] === cost[(i - 1) * cols + j - 1] + 1) {
      i -= 1
      j -= 1
    } else if (cost[i * cols + j] === cost[(i - 1) * cols + j] + 1) i -= 1
    else j -= 1
  }
  return pairs
}

function measure(set, wav, clip, words) {
  const reference = clip.parts.flatMap((part, sentence) => NORMALIZE[set](part.text).map((token) => ({ token, sentence })))
  const found = words.flatMap(({ word, start, end }) => NORMALIZE[set](word).map((token) => ({ token, start, end })))
  const spans = clip.parts.map(() => null)
  for (const [i, j] of matchedPairs(reference, found)) {
    const { sentence } = reference[i]
    const { start, end } = found[j]
    spans[sentence] = spans[sentence] ? { start: Math.min(spans[sentence].start, start), end: Math.max(spans[sentence].end, end) } : { start, end }
  }
  return clip.parts.map((part, sentence) => {
    const truth = speechBounds(wav, part)
    const span = spans[sentence]
    if (!truth) return { skipped: true }
    if (!span) return { missed: true }
    return { start: span.start - truth.start, end: span.end - truth.end }
  })
}

const outputOf = (method, set) => `data/words/${method}-${set}.json`

if (import.meta.main && process.argv[2]) {
  const [method, set] = process.argv.slice(2)
  const clips = JSON.parse(readFileSync(`${CLIPS}/${set}/clips.json`, 'utf8')).filter(({ parts }) => parts)
  const run = await openMethod(method, LANGUAGES[set])
  const results = []
  for (const clip of clips) {
    const wav = readFileSync(`${CLIPS}/${set}/${clip.id}.wav`)
    const begin = performance.now()
    const words = await run(wav, clip, set)
    results.push({ id: clip.id, ms: Math.round(performance.now() - begin), seconds: clip.seconds, words, sentences: measure(set, wav, clip, words) })
  }
  writeFileSync(outputOf(method, set), JSON.stringify({ method, set, results }, null, 2))
  process.exit(0)
}

if (import.meta.main) {
  mkdirSync('data/words', { recursive: true })
  for (const method of Object.keys(METHODS)) {
    for (const set of Object.keys(LANGUAGES)) {
      if (existsSync(outputOf(method, set))) continue
      console.log(method, set)
      execFileSync(process.execPath, ['wordTimes.mjs', method, set], { stdio: 'inherit' })
    }
  }
  const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
  const share = (values, limit) => `${Math.round((100 * values.filter((value) => value <= limit).length) / values.length)} %`
  const lines = [
    '| Word times | Language | Sentences | Missed | Median start error | Median end error | Within 0.2 s | Within 0.5 s | Within 1 s |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  ]
  for (const method of Object.keys(METHODS)) {
    for (const set of Object.keys(LANGUAGES)) {
      const { results } = JSON.parse(readFileSync(outputOf(method, set), 'utf8'))
      const sentences = results.flatMap(({ sentences }) => sentences).filter(({ skipped }) => !skipped)
      const timed = sentences.filter(({ missed }) => !missed)
      const starts = timed.map(({ start }) => Math.abs(start))
      const ends = timed.map(({ end }) => Math.abs(end))
      const all = [...starts, ...ends]
      lines.push(
        `| ${METHODS[method]} | ${set} | ${sentences.length} | ${sentences.length - timed.length} | ${median(starts).toFixed(2)} s | ${median(ends).toFixed(2)} s | ${share(all, 0.2)} | ${share(all, 0.5)} | ${share(all, 1)} |`
      )
    }
  }
  writeFileSync('words.md', `${lines.join('\n')}\n`)
  console.log(lines.join('\n'))
}
