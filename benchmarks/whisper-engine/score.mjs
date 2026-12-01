// Scores compare.mjs's transcripts the way the transcription benchmark does: Chinese by characters, English by words
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { NORMALIZE } from '../transcription/normalize.mjs'
import { DEVICES, ENGINES, MODELS, outputOf } from './compare.mjs'

const CLIPS = '../transcription/data'

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]
}

const seconds = (set, id) => (statSync(`${CLIPS}/${set}/${id}.wav`).size - 44) / 32000
const percent = (errors, total) => `${((100 * errors) / total).toFixed(1)} %`

const lines = []
for (const set of ['chinese', 'english']) {
  const clips = JSON.parse(readFileSync(`${CLIPS}/${set}/clips.json`, 'utf8'))
  const lengths = [...new Set(clips.map(({ length }) => length))]
  lines.push(
    `### ${set === 'chinese' ? 'Chinese: AISHELL-1 (CER' : 'English: LibriSpeech test-clean (WER'}, lower is better)`,
    '',
    `| Model | Library | Device | ${lengths.join(' | ')} | RTF | Load | Peak memory |`,
    `| --- | --- | --- | ${lengths.map(() => '---').join(' | ')} | --- | --- | --- |`
  )
  for (const model of Object.keys(MODELS)) {
    for (const device of DEVICES) {
      for (const engine of ENGINES) {
        const path = outputOf(engine, device, model, set)
        if (!existsSync(path)) continue
        const transcript = JSON.parse(readFileSync(path, 'utf8'))
        if (transcript.crashed) {
          lines.push(`| ${model} | ${engine} | ${device} | ${lengths.map(() => 'crashed').join(' | ')} | | | |`)
          continue
        }
        const groups = {}
        let audio = 0
        let busy = 0
        for (const clip of clips) {
          const found = transcript.results.find(({ id }) => id === clip.id)
          const reference = NORMALIZE[set](clip.text)
          const group = (groups[clip.length] ??= { errors: 0, total: 0, empty: 0 })
          group.errors += editDistance(reference, NORMALIZE[set](found.text))
          group.total += reference.length
          if (!found.text.trim()) group.empty += 1
          audio += seconds(set, clip.id)
          busy += found.ms
        }
        const cells = lengths.map((length) => {
          const { errors, total, empty } = groups[length]
          return `${percent(errors, total)}${empty ? ` (${empty} empty)` : ''}`
        })
        lines.push(
          `| ${model} | ${engine} | ${device} | ${cells.join(' | ')} | ${(busy / 1000 / audio).toFixed(3)} | ${(transcript.loadMs / 1000).toFixed(1)} s | ${transcript.maxRssMb} MB |`
        )
      }
    }
  }
  lines.push('')
}
writeFileSync('results.md', lines.join('\n'))
console.log(lines.join('\n'))
