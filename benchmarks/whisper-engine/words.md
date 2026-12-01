| Word times | Language | Sentences | Missed | Median start error | Median end error | Within 0.2 s | Within 0.5 s | Within 1 s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| whisper.cpp, its own word times (Vellum today) | chinese | 118 | 0 | 1.03 s | 0.47 s | 20 % | 33 % | 71 % |
| whisper.cpp, its own word times (Vellum today) | english | 68 | 0 | 0.31 s | 0.54 s | 27 % | 56 % | 88 % |
| whisper.cpp command line b5907 (CUDA), DTW token times | chinese | 118 | 0 | 0.13 s | 0.14 s | 72 % | 83 % | 95 % |
| whisper.cpp command line b5907 (CUDA), DTW token times | english | 68 | 2 | 0.18 s | 0.50 s | 37 % | 67 % | 89 % |
| transcribe.cpp, segment times only | chinese | 118 | 0 | 1.08 s | 0.46 s | 23 % | 29 % | 61 % |
| transcribe.cpp, segment times only | english | 68 | 0 | 0.43 s | 0.45 s | 20 % | 60 % | 76 % |
| transcribe.cpp + Qwen3-ForcedAligner q4 (DirectML), 30 s pieces | chinese | 118 | 0 | 0.04 s | 0.05 s | 94 % | 97 % | 99 % |
| transcribe.cpp + Qwen3-ForcedAligner q4 (DirectML), 30 s pieces | english | 68 | 0 | 0.04 s | 0.35 s | 45 % | 79 % | 92 % |
