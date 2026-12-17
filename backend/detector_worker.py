"""Bounded, offline inference. Only the local parent process calls this worker."""
import io
import json
import math
import re
import sys
from functools import lru_cache

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

from install_detectors import model_directory


Image.MAX_IMAGE_PIXELS = 16_000_000
SPEECH_RATE = 16_000
SPEECH_WINDOW = 64_600
MAX_DURATION = 3600
MAX_VIDEO_PIXELS = 4096 * 2160
TEXT_GATE = (0.50, 0.50)
IMAGE_GATE = (0.50, 0.50)
SPEECH_GATE = (0.50, 0.50)
MODEL_NAMES = {
    "text-v1": "Tamarillo/ai-text-forensics-guard-tiny-en",
    "image": "nakas/gpttrace-cf-vit-ft-v1",
    "audio": "Limitless-8/spectra-aasist3-int8-audio-deepfake",
}


class InsufficientEvidence(Exception):
    pass


def inconclusive(message):
    return {"code": "LOW_SIGNAL_UNVERIFIABLE", "headline": message}


def result(code, headline):
    return {"code": code, "headline": headline}


@lru_cache
def session(name):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    options.log_severity_level = 3
    return ort.InferenceSession(str(model_directory() / f"{name}.onnx"), sess_options=options,
                                providers=["CPUExecutionProvider"])


def sigmoid(logit):
    return 1 / (1 + math.exp(-max(-60.0, min(60.0, float(logit)))))


def binary_score(output, positive):
    values = np.asarray(output).reshape(-1)
    if len(values) != 2 or not np.isfinite(values).all():
        raise RuntimeError("Classifier returned invalid binary logits.")
    return sigmoid(values[positive] - values[1 - positive])


def evidence(wall, model, scores, gate, **extra):
    if not scores:
        status = "BLINDED"
    else:
        avg = sum(scores) / len(scores)
        status = "TRIGGERED" if avg >= gate[1] else "CLEARED"
    return {"wall": wall, "model": MODEL_NAMES[model], "status": status,
            "metrics": {"model_scores": [round(score, 4) for score in scores], "sample_count": len(scores), **extra}}


def language_is_english(text):
    from py3langid.langid import classify

    language, _ = classify(text[:6000])
    return language == "en"


def text_scan(data, deep=False):
    from tokenizers import Tokenizer

    text = data.decode("utf-8")
    if len(re.findall(r"\b[^\W\d_]+\b", text, flags=re.UNICODE)) < 80:
        raise InsufficientEvidence("Add at least 80 words of prose for a text verdict.")
    if not language_is_english(text):
        raise InsufficientEvidence("This detector supports English prose. The source language could not be verified as English.")

    tokenizer = Tokenizer.from_file(str(model_directory() / "text-v1-tokenizer.json"))
    tokenizer.no_truncation()
    tokenizer.no_padding()
    encoded_full = tokenizer.encode(text, add_special_tokens=False)
    tokens = encoded_full.ids
    token_offsets = encoded_full.offsets
    length = 384
    if len(tokens) <= length:
        offsets = [0]
    elif deep:
        step = 256
        offsets = list(range(0, max(1, len(tokens) - length + 1), step))[:7]
        tail = len(tokens) - length
        if tail not in offsets and len(offsets) < 8:
            offsets.append(tail)
    else:
        offsets = sorted({0, (len(tokens) - length) // 2, len(tokens) - length})
    model = session("text-v1")
    scores = []
    window_ranges = []
    for offset in offsets:
        sliced = tokenizer.decode(tokens[offset:offset + length])
        encoded = tokenizer.encode(sliced, add_special_tokens=True)
        ids = np.asarray([encoded.ids[:512]], dtype=np.int64)
        inputs = {"input_ids": ids, "attention_mask": np.ones_like(ids)}
        if any(item.name == "token_type_ids" for item in model.get_inputs()):
            inputs["token_type_ids"] = np.zeros_like(ids)
        scores.append(binary_score(model.run(None, inputs)[0], 1))
        end_idx = min(len(tokens) - 1, offset + length - 1)
        start_char = token_offsets[offset][0] if token_offsets else 0
        end_char = token_offsets[end_idx][1] if token_offsets else len(text)
        window_ranges.append({"start_char": int(start_char), "end_char": int(end_char)})

    item = evidence(1, "text-v1", scores, TEXT_GATE, sampled_tokens=min(len(tokens), length * len(offsets)),
                    window_ranges=window_ranges)
    if item["status"] == "TRIGGERED":
        verdict = result("AI_GENERATED", "The sampled English text shows strong patterns associated with AI-generated writing.")
    elif item["status"] == "CLEARED":
        verdict = result("NO_AI_SIGNALS", "The sampled English text did not show strong signs of AI generation.")
    else:
        verdict = inconclusive("The writing signals were weak or disagreed across the sampled text.")
    return verdict, [item]


def image_score(image, frac_x=0.5, frac_y=0.5):
    # The ONNX model card specifies a 440px shorter edge and 384px crop.
    rgb = ImageOps.exif_transpose(image).convert("RGB")
    width, height = rgb.size
    # Crop the source to the target region before resizing for bounded allocations on wide/tall images.
    side = 384 * min(width, height) / 440
    left, top = (width - side) * frac_x, (height - side) * frac_y
    cropped = rgb.resize((384, 384), Image.Resampling.BICUBIC, box=(left, top, left + side, top + side))
    mean = np.asarray((.4815, .4578, .4082), dtype=np.float32)
    std = np.asarray((.2686, .2613, .2758), dtype=np.float32)
    pixels = (np.asarray(cropped, dtype=np.float32) / 255 - mean) / std
    model = session("image")
    output = model.run(None, {model.get_inputs()[0].name: pixels.transpose(2, 0, 1)[None].copy()})[0]
    values = np.asarray(output).flatten()
    if values.size != 1 or not np.isfinite(values[0]):
        raise RuntimeError("Image classifier returned an invalid logit.")
    return sigmoid(values[0])


def image_scan(data, deep=False):
    with Image.open(io.BytesIO(data)) as image:
        if min(image.size) < 224:
            raise InsufficientEvidence("Use an image that is at least 224 pixels wide and tall.")
        if getattr(image, "n_frames", 1) != 1:
            raise InsufficientEvidence("Submit a still image for this check.")
        width, height = ImageOps.exif_transpose(image).size
        if deep:
            if height > width * 1.2:
                regions = [(0.5, 0.15), (0.5, 0.5), (0.5, 0.85)]
            elif width > height * 1.2:
                regions = [(0.15, 0.5), (0.5, 0.5), (0.85, 0.5)]
            else:
                regions = [(0.5, 0.5), (0.2, 0.2), (0.8, 0.8)]
            scores = [image_score(image, fx, fy) for fx, fy in regions]
        else:
            scores = [image_score(image)]
    item = evidence(19, "image", scores, IMAGE_GATE)
    if item["status"] == "TRIGGERED":
        verdict = result("AI_GENERATED", "The image shows strong visual signs associated with AI-generated imagery.")
    elif item["status"] == "CLEARED":
        verdict = result("NO_AI_SIGNALS", "The image did not show strong visual signs of AI generation.")
    else:
        verdict = inconclusive("The image did not provide a strong enough signal for either verdict.")
    return verdict, [item]


def open_media(data, format):
    import av

    return av.open(io.BytesIO(data), mode="r", format=format, options={"enable_drefs": "0"})


def audio_waveform(data, format):
    import av

    with open_media(data, format) as container:
        if not container.streams.audio:
            return np.empty(0, dtype=np.float32)
        stream = container.streams.audio[0]
        stream.codec_context.thread_count = 1
        if not 1 <= stream.codec_context.channels <= 8:
            raise InsufficientEvidence("The audio channel layout is unsupported.")
        if stream.codec_context.sample_rate < 8000:
            raise InsufficientEvidence("The source audio sample rate is too low to assess speech reliably.")
        if container.duration and container.duration / av.time_base > MAX_DURATION + 1:
            raise InsufficientEvidence("Use a recording no longer than three minutes.")
        converter = av.AudioResampler(format="fltp", layout="mono", rate=SPEECH_RATE)
        chunks = []
        samples = 0
        for frame in container.decode(stream):
            for normalized in converter.resample(frame):
                chunk = normalized.to_ndarray().reshape(-1)
                samples += len(chunk)
                if samples > SPEECH_RATE * (MAX_DURATION + 1):
                    raise InsufficientEvidence("Use a recording no longer than three minutes.")
                chunks.append(chunk)
        return np.concatenate(chunks) if chunks else np.empty(0, dtype=np.float32)


def speech_scores(waveform, limit):
    import webrtcvad

    if len(waveform) < int(2.5 * SPEECH_RATE):
        return [], []
    frame_size = SPEECH_RATE * 30 // 1000
    pcm = np.array(np.clip(waveform, -1, 1) * 32767, dtype="<i2")
    vad = webrtcvad.Vad(2)
    # Find usable speech first, then choose separated windows from across the clip.
    flags = np.array([vad.is_speech(pcm[start:start + frame_size].tobytes(), SPEECH_RATE)
                      for start in range(0, len(pcm) - frame_size + 1, frame_size)], dtype=np.int32)
    span = min(SPEECH_WINDOW // frame_size, len(flags))
    sums = np.concatenate(([0], np.cumsum(flags)))
    voiced = sums[span:] - sums[:-span]
    possible = np.flatnonzero(voiced >= math.ceil(span * .36))
    if not len(possible):
        return [], []
    selected = [int(possible[0])]
    for point in np.linspace(possible[0], possible[-1], num=limit)[1:]:
        nearest = int(possible[np.abs(possible - point).argmin()])
        if nearest - selected[-1] >= span // 2:
            selected.append(nearest)

    model = session("audio")
    scores = []
    segments = []
    for start in selected:
        sample_offset = start * frame_size
        start_sec = round(sample_offset / SPEECH_RATE, 2)
        end_sec = round(min(len(waveform), sample_offset + SPEECH_WINDOW) / SPEECH_RATE, 2)
        wave = waveform[sample_offset:sample_offset + SPEECH_WINDOW].copy()
        wave[1:] -= .97 * wave[:-1].copy()
        if len(wave) < SPEECH_WINDOW:
            wave = np.resize(wave, SPEECH_WINDOW)
        output = model.run(None, {model.get_inputs()[0].name: wave[None].astype(np.float32)})[0]
        scores.append(binary_score(output, 0))
        segments.append({"start_sec": start_sec, "end_sec": end_sec})
    return scores, segments


def audio_scan(data, deep=False):
    format = "wav" if data.startswith(b"RIFF") else "mp3"
    scores, segments = speech_scores(audio_waveform(data, format), limit=8 if deep else 4)
    if not scores:
        raise InsufficientEvidence("A verdict requires a clear sample of spoken voice.")
    item = evidence(31, "audio", scores, SPEECH_GATE, sample_segments_sec=segments)
    if item["status"] == "TRIGGERED":
        verdict = result("AI_GENERATED", "The sampled speech shows strong signs associated with synthetic or cloned voice.")
    elif item["status"] == "CLEARED":
        verdict = result("NO_AI_SIGNALS", "The sampled speech did not show strong signs of a synthetic voice.")
    else:
        verdict = inconclusive("The speech signals were weak or disagreed across the sampled audio.")
    return verdict, [item]


def video_samples(data, deep=False):
    import av

    with open_media(data, "mov") as container:
        if not container.streams.video:
            raise InsufficientEvidence("The file has no readable video track.")
        stream = container.streams.video[0]
        if not stream.time_base or stream.codec_context.width * stream.codec_context.height > MAX_VIDEO_PIXELS:
            raise InsufficientEvidence("Use a video no larger than 4096 × 2160 pixels with readable timing.")
        duration = float(stream.duration * stream.time_base) if stream.duration else (container.duration or 0) / av.time_base
        if not 1 <= duration <= MAX_DURATION:
            raise InsufficientEvidence("Use a video between one second and three minutes long.")
        stream.codec_context.thread_count = 1
        scaler = max(1, min(stream.codec_context.width, stream.codec_context.height) / 700)
        output_size = (round(stream.codec_context.width / scaler), round(stream.codec_context.height / scaler))
        start_time = stream.start_time or 0
        count = (8 if duration < 5 else 12) if deep else (4 if duration < 5 else 8)
        times = np.linspace(duration * .08, duration * .89, count)
        scores = []
        sample_timestamps = []
        observed = []
        for time in times:
            target = start_time + int(time / stream.time_base)
            container.seek(target, stream=stream, backward=True)
            for number, frame in enumerate(container.decode(stream)):
                if frame.pts is None or frame.pts < target:
                    if number >= 149:
                        break
                    continue
                if min(frame.width, frame.height) >= 224 and frame.pts not in observed:
                    observed.append(frame.pts)
                    scores.append(image_score(frame.reformat(width=output_size[0], height=output_size[1]).to_image()))
                    sample_timestamps.append(round(float(time), 2))
                break
        res = f"{stream.codec_context.width}x{stream.codec_context.height}"
        return scores, sample_timestamps, round(duration, 2), res, bool(container.streams.audio)


def video_scan(data, deep=False):
    frames, sample_timestamps, duration_sec, resolution, has_audio = video_samples(data, deep=deep)
    items = []
    if frames:
        items.append(evidence(29, "image", frames, IMAGE_GATE, sample_timestamps_sec=sample_timestamps,
                              duration_sec=duration_sec, resolution=resolution))
    try:
        voices, voice_segments = speech_scores(audio_waveform(data, "mov"), limit=4 if deep else 2) if has_audio else ([], [])
    except InsufficientEvidence:
        voices, voice_segments = [], []
    if voices:
        items.append(evidence(31, "audio", voices, SPEECH_GATE, sample_segments_sec=voice_segments))

    frame_avg = (sum(frames) / len(frames)) if frames else None
    voice_avg = (sum(voices) / len(voices)) if voices else None
    has_ai_frames = frame_avg is not None and frame_avg >= IMAGE_GATE[1]
    has_ai_voice = voice_avg is not None and voice_avg >= SPEECH_GATE[1]

    if has_ai_frames:
        verdict = result("AI_GENERATED", "Sampled video frames show visual signs associated with AI generation.")
    elif has_ai_voice:
        verdict = result("AI_GENERATED", "Speech sampled from this video shows signs of synthetic or cloned voice.")
    elif frames or voices:
        verdict = result("NO_AI_SIGNALS", "Sampled video content aligns with authentic, non-synthetic characteristics.")
    else:
        verdict = inconclusive("No readable video frames or speech tracks were available for verification.")
    return verdict, items


if __name__ == "__main__":
    detector = {"text": text_scan, "image": image_scan, "audio": audio_scan, "video": video_scan}[sys.argv[1]]
    deep_mode = (sys.argv[2] if len(sys.argv) > 2 else "standard") == "deep_swarm"
    try:
        verdict, items = detector(sys.stdin.buffer.read(), deep=deep_mode)
    except InsufficientEvidence as exc:
        verdict, items = inconclusive(str(exc)), []
    print(json.dumps({"verdict": verdict, "detections": items}, allow_nan=False))
