#!/usr/bin/env python3
"""Render the app's background loop from Ale's gentle-stream preset, and encode it for the web.

Deep Code Circuit is the prompt Ale saved in gentle-stream («8bit deep para coding»): chiptune in D minor at
110 BPM, pad chords, piano lead, lo-fi drums. This script asks gentle-stream's own engine and composer for that
piece — the same code that plays it live — and freezes a fixed window of it into a looping file:

* it renders a few warm-up bars first, so the master chain (reverb, room, compressor, saturation) is already in
  its steady state when the loop starts;
* it renders exactly `--bars` bars as the loop (default: the A and B sections of the first form, 16 bars);
* then it stops scheduling notes and keeps rendering `--tail-bars` bars, so only the tails of the loop's last
  notes (note releases, reverb, room) ring out;
* the tail is folded — added — onto the start of the loop, and the result is trimmed to exactly the loop's
  samples. That is what makes the join sample-seamless: the first sample of the file is already carrying the
  sound that would still be sounding if the last bar continued into the first one;
* finally it encodes Opus (WebM) and AAC (M4A) with ffmpeg, appending a short copy of the loop's own first
  samples as a guard: decoders trim different amounts off the ends of a lossy stream, and with that guard a
  decoder that lands a few samples off still plays audio that continues the loop. Both files are then decoded
  again, the sample step at the loop wrap is compared with the one inside the loop, and the decoded buffer has
  to still cover the whole loop.

What it reads: only the saved preset (`$XDG_CONFIG_HOME/gentle-stream/presets.json`). Chiptune plays its own
procedural chip voices by design — gentle-stream ignores the FluidR3_GM soundfont in this genre — so the output
contains no sampled material at all (and no network access).

Run it with gentle-stream's own interpreter (the package lives in its uv tool environment):

    /home/migthy/.local/share/uv/tools/gentle-stream/bin/python scripts/render-music.py

Re-running is reproducible: the same preset and `--seed` produce the same samples.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[1]
DEFAULT_OUT = REPO / "public" / "music"
DEFAULT_PRESET = "Deep Code Circuit"
SLUG = "deep-code-circuit"
SAMPLE_RATE = 44100  # gentle-stream's engine rate
# Lossy encoders overshoot on sharp chip attacks (the decoded AAC peaks ~1.3x the float mix): encode the same
# mix 3 dB down so no decoder ever clips. Both files share the gain, so the two formats stay level with each other.
ENCODER_HEADROOM = 0.7
# Guard after the loop: a copy of the loop's own first samples, long enough that the
# player's loop end always falls inside the decoded buffer (Chromium both trims 24
# samples off the front of an Opus stream and drops the last partial frame) and that
# a small decoder offset still lands on the audio that continues the loop. The player
# loops `bars` bars, so the guard itself is never heard.
GUARD_SECONDS = 0.25


def fail(message: str) -> None:
    """Stop with a message: a render we cannot trust must not reach public/music."""
    print(f"render-music: {message}", file=sys.stderr)
    raise SystemExit(1)


def load_engine(preset_name: str, seed: int):
    """gentle-stream's Engine for the saved preset, with bar scheduling we can switch off for the tail."""
    try:
        from gentle_stream.engine import Engine
        from gentle_stream.presets import PresetStore
    except ImportError as error:  # pragma: no cover - only when run with the wrong interpreter
        fail(f"gentle-stream is not importable here ({error}); run this with its uv tool python")

    preset = PresetStore().get(preset_name)
    if preset is None:
        fail(f"no saved preset named {preset_name!r} in {PresetStore().path}")

    class LoopEngine(Engine):
        """Engine that can stop scheduling notes, so the last bar's tails ring out alone."""

        silent = False

        def _schedule_bar(self) -> None:
            if self.silent:
                return
            super()._schedule_bar()

    # samples=False: chiptune ignores the soundfont, so nothing sampled ends up in the file.
    return LoopEngine(preset.style, seed=seed, sr=SAMPLE_RATE, samples=False)


def render_loop(engine, warmup: int, bars: int, tail_bars: int) -> np.ndarray:
    """One loop, exactly `bars` bars of stereo float32, with the tail folded back onto its start."""
    for _ in range(warmup):
        engine.render_bar()
    body = np.concatenate([engine.render_bar() for _ in range(bars)])
    engine.silent = True
    tail = np.concatenate([engine.render_bar() for _ in range(tail_bars)])

    bar_samples = int(round(engine.bar_seconds * engine.sr))
    if len(body) != bars * bar_samples:
        fail(f"the engine rendered {len(body)} samples, expected {bars} bars of {bar_samples}")
    # Fold: the tail is what the last bar still sounds, so it belongs under the first bar.
    n = min(len(tail), len(body))
    loop = body.copy()
    loop[:n] += tail[:n]
    peak = float(np.abs(loop).max())
    if peak > 1.0:
        loop /= peak
        print(f"render-music: the fold pushed the peak to {peak:.3f}; scaled the loop down to fit")
    return loop.astype(np.float32)


def write_wav(path: Path, audio: np.ndarray, sample_rate: int) -> None:
    """16-bit PCM: the peak sits around -2.5 dBFS, so 16 bits leave plenty of headroom."""
    from scipy.io import wavfile

    wavfile.write(path, sample_rate, (np.clip(audio, -1, 1) * 32767).astype(np.int16))


def read_wav(path: Path) -> tuple[int, np.ndarray]:
    from scipy.io import wavfile

    rate, data = wavfile.read(path)
    if data.dtype != np.int16:
        fail(f"unexpected sample format in {path}: {data.dtype}")
    return rate, data.astype(np.float64) / 32768.0


def ffmpeg(args: list[str]) -> None:
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def encode(wav: Path, out_dir: Path) -> list[Path]:
    """Opus in WebM (the small one) and AAC in M4A (the fallback Safari always decodes)."""
    webm = out_dir / f"{SLUG}.webm"
    m4a = out_dir / f"{SLUG}.m4a"
    common = ["-map_metadata", "-1", "-metadata", "title=Deep Code Circuit",
              "-af", f"volume={ENCODER_HEADROOM}"]
    ffmpeg(["-i", str(wav), *common, "-c:a", "libopus", "-b:a", "80k", "-vbr", "on",
            "-application", "audio", "-ar", "48000", "-ac", "2", str(webm)])
    ffmpeg(["-i", str(wav), *common, "-c:a", "aac", "-b:a", "112k", "-ar", "44100", "-ac", "2",
            "-movflags", "+faststart", str(m4a)])
    return [webm, m4a]


def seam_report(audio: np.ndarray, label: str, rate: int, loop_samples: int | None = None) -> str:
    """Peak, RMS and the sample step at the loop wrap versus the steps inside the loop.

    The wrap step is the step from the last sample the player plays to the first one: the join the listener
    actually hears. Interior steps are the same measure everywhere else in the loop.
    """
    loop_samples = len(audio) if loop_samples is None else min(loop_samples, len(audio))
    steps = np.abs(np.diff(audio[:loop_samples], axis=0))
    step = steps.max(axis=0)
    wrap = np.abs(audio[loop_samples - 1] - audio[0])
    peak = np.abs(audio).max(axis=0)
    rms = np.sqrt((audio ** 2).mean(axis=0))
    return (
        f"{label}: {len(audio)} samples ({len(audio) / rate:.3f}s) · "
        f"peak {peak.max():.3f} ({20 * np.log10(peak.max()):.1f} dBFS) · "
        f"RMS {rms.mean():.4f} ({20 * np.log10(rms.mean()):.1f} dBFS) · "
        f"wrap step {wrap.max():.5f} ({(1 / wrap.max() if wrap.max() else float('inf')):.0f}x smaller than "
        f"the biggest interior step) · interior max step {step.max():.3f} · "
        f"interior p99.9 step {np.percentile(steps, 99.9):.3f}"
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--preset", default=DEFAULT_PRESET, help="saved gentle-stream preset name")
    parser.add_argument("--seed", type=int, default=8, help="engine seed: same seed, same samples")
    parser.add_argument("--bars", type=int, default=16, help="bars in the loop (A and B of the first form)")
    parser.add_argument("--from-bar", type=int, default=4,
                        help="first bar of the loop; the bars before it warm the master chain and are discarded")
    parser.add_argument("--tail-bars", type=int, default=2, help="bars rendered after the loop and folded back")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="directory for the encoded files")
    parser.add_argument("--listen-wav", type=Path, default=None,
                        help="also write two loops back to back here, decoded from the delivered file")
    args = parser.parse_args(argv)

    for binary in ("ffmpeg", "ffprobe"):
        if shutil.which(binary) is None:
            fail(f"{binary} is not installed, so the loop cannot be encoded for the web")

    engine = load_engine(args.preset, args.seed)
    if args.from_bar < 1:
        fail("--from-bar must leave at least one warm-up bar: the engine fades the stream in and its master "
             "chain starts empty, so a loop from bar 0 would open with a fade and a cold reverb")
    if args.bars <= 0 or args.tail_bars < 1:
        fail("--bars must be positive and --tail-bars at least 1")

    loop = render_loop(engine, args.from_bar, args.bars, args.tail_bars)
    bar_samples = int(round(engine.bar_seconds * engine.sr))
    print(f"render-music: {args.preset!r} → {args.bars} bars · {engine.style.bpm:g} BPM · "
          f"{bar_samples} samples/bar · seed {args.seed} · backend {engine.backend}")
    loop_end = (args.bars * bar_samples) / SAMPLE_RATE
    print(seam_report(loop, "source float mix", SAMPLE_RATE))
    print(f"render-music: loop is {args.bars * bar_samples} samples = {args.bars} whole bars = {loop_end:.6f}s")

    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="render-music-") as scratch:
        scratch = Path(scratch)
        wav = scratch / f"{SLUG}.wav"
        guard = loop[: int(GUARD_SECONDS * SAMPLE_RATE)]
        write_wav(wav, np.concatenate([loop, guard]), SAMPLE_RATE)
        files = encode(wav, args.out)

        for path in files:
            probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration,bit_rate", "-of", "default=nw=1",
                 str(path)], check=True, capture_output=True, text=True).stdout.strip().replace("\n", " · ")
            decoded_wav = scratch / f"{path.stem}-decoded.wav"
            ffmpeg(["-i", str(path), "-c:a", "pcm_s16le", str(decoded_wav)])
            decoded_rate, decoded = read_wav(decoded_wav)
            print(f"render-music: {path.name} · {path.stat().st_size / 1024:.0f} KB · {probe}")
            print("   " + seam_report(decoded, f"decoded at {decoded_rate} Hz", decoded_rate,
                                       int(round(loop_end * decoded_rate))))
            drift = len(decoded) - loop_end * decoded_rate
            print(f"   decoded length is {drift:+.1f} samples past the loop end at {decoded_rate} Hz")
            if drift < 1:
                fail(f"{path.name} decodes shorter than the loop: {drift:+.1f} samples at {decoded_rate} Hz")
            # The player loops [loopStart, loopEnd) in the decoded buffer, so concatenating the decoded file with
            # itself is exactly what the browser will play: the listen file proves the delivered artifact, not the
            # float mix it came from.
            if args.listen_wav and path.suffix == ".webm":
                # Trim the guard off and play the loop the way the browser will: exactly the loop, twice.
                n = min(len(decoded), int(round(loop_end * decoded_rate)))
                write_wav(args.listen_wav, np.concatenate([decoded[:n], decoded[:n]]), decoded_rate)
                print(f"render-music: two loops back to back written to {args.listen_wav}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
