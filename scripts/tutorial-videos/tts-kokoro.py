"""Speaks the narration with Kokoro, an Apache-2.0 text-to-speech model that
runs locally (https://huggingface.co/hexgrad/Kokoro-82M). record.js calls this
once per tutorial through `uv run`, which fetches the packages on first use.

usage: tts-kokoro.py <voice> <lines.json>
lines.json is a list of {"text": ..., "file": ...}; each text is written to
its file as a 24 kHz WAV.
"""
import json
import sys

import numpy as np
import soundfile as sf
from kokoro import KPipeline

voice, lines_path = sys.argv[1], sys.argv[2]
pipeline = KPipeline(lang_code=voice[0], repo_id='hexgrad/Kokoro-82M')
with open(lines_path) as f:
    lines = json.load(f)
for line in lines:
    audio = np.concatenate([chunk for _, _, chunk in pipeline(line['text'], voice=voice, speed=1.0)])
    sf.write(line['file'], audio, 24000)
