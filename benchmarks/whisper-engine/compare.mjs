// Runs one Whisper model on whisper.cpp or transcribe.cpp over the transcription benchmark's clips,
// each engine, device, model and language in a process of its own so its peak memory is its own
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const CLIPS = '../transcription/data'
const LANGUAGES = { chinese: 'zh', english: 'en' }
// Each engine gets the threads Vellum gives it: whisper.cpp its own default, transcribe.cpp 4
const THREADS = 4
export const MODELS = {
  'large-v3-turbo': '../transcription/data/models/whisper-large-v3-turbo.bin',
  small: `${process.env.APPDATA}/vellum/models/ggml-small/ggml-small.bin`
}
export const ENGINES = ['whisper.cpp', 'transcribe.cpp']
// CPU runs were left out: large-v3-turbo on the CPU took over 25 minutes for one language
export const DEVICES = ['gpu']

const pcmOf = (path) => {
  const wav = readFileSync(path)
  return wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length)
}
const floatsOf = (pcm) => Float32Array.from(new Int16Array(pcm), (value) => value / 32768)

async function openWhisperCpp(path, device, language) {
  const { initWhisper } = await import('@fugood/whisper.node')
  const context = await initWhisper({ filePath: path, useGpu: device === 'gpu' }, device === 'gpu' ? 'vulkan' : undefined)
  return async (pcm) => {
    const { segments } = await context.transcribeData(pcm, { language }).promise
    return segments.map(({ text }) => text).join('')
  }
}

async function openTranscribeCpp(path, device, language) {
  const { TranscribeModel } = await import('transcribe-cpp')
  const model = await TranscribeModel.load(path, { backend: device === 'gpu' ? 'vulkan' : 'cpu' })
  const session = model.createSession({ nThreads: THREADS })
  return async (pcm) => (await session.run(floatsOf(pcm), { language, timestamps: 'segment' })).text
}

async function run(engine, device, modelId, set) {
  const clips = JSON.parse(readFileSync(`${CLIPS}/${set}/clips.json`, 'utf8'))
  const open = engine === 'whisper.cpp' ? openWhisperCpp : openTranscribeCpp
  const loadStart = performance.now()
  const transcribe = await open(MODELS[modelId], device, LANGUAGES[set])
  const loadMs = Math.round(performance.now() - loadStart)
  const results = []
  for (const clip of clips) {
    const start = performance.now()
    let found
    try {
      found = { text: await transcribe(pcmOf(`${CLIPS}/${set}/${clip.id}.wav`)) }
    } catch (error) {
      found = { text: '', error: String(error?.message ?? error) }
    }
    results.push({ id: clip.id, ms: Math.round(performance.now() - start), ...found })
  }
  return { engine, device, model: modelId, set, loadMs, maxRssMb: Math.round(process.resourceUsage().maxRSS / 1024), results }
}

export const outputOf = (engine, device, modelId, set) => `data/transcripts/${engine}-${device}-${modelId}-${set}.json`

if (import.meta.main && process.argv[2]) {
  const [engine, device, modelId, set] = process.argv.slice(2)
  writeFileSync(outputOf(engine, device, modelId, set), JSON.stringify(await run(engine, device, modelId, set), null, 2))
  process.exit(0)
}

if (import.meta.main && !process.argv[2]) {
mkdirSync('data/transcripts', { recursive: true })
for (const modelId of Object.keys(MODELS)) {
  for (const device of DEVICES) {
    for (const engine of ENGINES) {
      for (const set of Object.keys(LANGUAGES)) {
        const output = outputOf(engine, device, modelId, set)
        if (existsSync(output)) continue
        console.log(engine, device, modelId, set)
        try {
          execFileSync(process.execPath, ['compare.mjs', engine, device, modelId, set], { stdio: 'inherit' })
        } catch {
          writeFileSync(output, JSON.stringify({ engine, device, model: modelId, set, crashed: true }))
          console.log('  crashed')
        }
      }
    }
  }
}
}
