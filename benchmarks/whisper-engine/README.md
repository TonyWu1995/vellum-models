# Whisper engine benchmark

Vellum runs Whisper on whisper.cpp and every other model on transcribe.cpp. This benchmark checks whether Whisper and speech detection can move to transcribe.cpp ([Vellum #334](https://github.com/TonyWu1995/Vellum/issues/334)).

**Result (2026-12-01):** they can.

- transcribe.cpp loads ggerganov's `.bin` Whisper files as they are, so the downloads stay.
- Accuracy is the same, and speed about the same on pieces of 30–120 s, the size Vellum gives a model.
- Speech detection finds the same speech about 8× faster.
- Whisper on transcribe.cpp gives segment times only ([its docs](https://github.com/handy-computer/transcribe.cpp/blob/main/docs/models/whisper.md): word-level timestamps are not exposed). Measured, these are about as good as the word times whisper.cpp gives Vellum today.

## Run it

Requirements: Windows, Node 24 or later, the transcription benchmark's data (`cd ../transcription && make download prepare`), and Vellum's `ggml-small` and `ggml-silero-v6.2.0` models downloaded in `%APPDATA%/vellum/models`.

```sh
npm install
node compare.mjs        # each engine transcribes every clip on the GPU
node score.mjs          # writes results.md
node wordTimes.mjs      # writes words.md
node vad.mjs <recording>  # converts a long recording of your own once (stays in data/)
node vad.mjs            # writes vad.md
```

| File | Does |
| --- | --- |
| `compare.mjs` | runs large-v3-turbo and small on whisper.cpp (`@fugood/whisper.node`) and transcribe.cpp (`transcribe-cpp`) with Vellum's settings, each run in a process of its own |
| `score.mjs` | scores them like the transcription benchmark: Chinese by characters (CER), English by words (WER) |
| `wordTimes.mjs` | where each sentence of the long pieces lands, as `../transcription/align.mjs` measures it, for every way of timing words |
| `vad.mjs` | Silero VAD over one long recording the way Vellum runs it, on both libraries, and how much speech they agree on |

`wordTimes.mjs` also runs whisper.cpp's own command line for DTW times, which `@fugood/whisper.node` does not expose: put the `whisper-bin-win-cuda-12.4.0-x64.zip` of release [b5907](https://github.com/ggml-org/whisper.cpp/releases/tag/b5907) in `data/whisper-cli/`.

## Results

Windows 11, AMD Ryzen 7 3800X, 32 GB of RAM, NVIDIA RTX 2070 SUPER (8 GB), Vulkan.

| Library | Package (version) |
| --- | --- |
| whisper.cpp | `@fugood/whisper.node` 1.2.0-rc.2 (Vellum's), command line b5907 for DTW |
| transcribe.cpp | `transcribe-cpp` 0.5.1 (Vellum's) |
| onnxruntime | Qwen3-ForcedAligner q4 on DirectML, from `../transcription` |

### Accuracy and speed

The CPU was left out: large-v3-turbo on the CPU took more than 25 minutes for one language. RTF is seconds spent per second of audio, over all clips; the short clips (a few seconds each) weigh on whisper.cpp, so on 30–120 s pieces both are about the same (large-v3-turbo Chinese: 0.055 on whisper.cpp, 0.059 on transcribe.cpp). The same run twice differed by up to 2×, so compare speeds loosely.

[`results.md`](results.md)

### Word times

How far each sentence's start and end are from where its speech starts and ends. DTW gives each token one point in time, so a token is taken to last until the next one, which counts the silence between sentences into the end error; compare DTW by its start error.

[`words.md`](words.md)

### Speech detection

A 59-minute meeting recording of the user's (not published), threshold 0.5, Vellum's other settings.

[`vad.md`](vad.md)
