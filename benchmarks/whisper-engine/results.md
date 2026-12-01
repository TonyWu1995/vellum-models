### Chinese: AISHELL-1 (CER, lower is better)

| Model | Library | Device | short | 30s | 60s | 120s | RTF | Load | Peak memory |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| large-v3-turbo | whisper.cpp | gpu | 6.4 % | 1.8 % | 3.8 % | 4.9 % | 0.116 | 2.1 s | 557 MB |
| large-v3-turbo | transcribe.cpp | gpu | 6.3 % | 1.4 % | 3.4 % | 4.9 % | 0.073 | 2.0 s | 623 MB |
| small | whisper.cpp | gpu | 10.1 % | 2.9 % | 7.2 % | 7.8 % | 0.027 | 0.9 s | 406 MB |
| small | transcribe.cpp | gpu | 10.0 % | 2.5 % | 6.0 % | 8.6 % | 0.023 | 0.9 s | 458 MB |

### English: LibriSpeech test-clean (WER, lower is better)

| Model | Library | Device | short | 30s | 60s | 120s | RTF | Load | Peak memory |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| large-v3-turbo | whisper.cpp | gpu | 2.2 % | 0.0 % | 6.8 % | 3.1 % | 0.035 | 2.1 s | 513 MB |
| large-v3-turbo | transcribe.cpp | gpu | 2.0 % | 0.0 % | 4.6 % | 3.1 % | 0.033 | 2.0 s | 463 MB |
| small | whisper.cpp | gpu | 2.8 % | 0.0 % | 6.1 % | 4.2 % | 0.023 | 0.9 s | 407 MB |
| small | transcribe.cpp | gpu | 2.9 % | 0.0 % | 7.1 % | 4.4 % | 0.020 | 0.8 s | 439 MB |
