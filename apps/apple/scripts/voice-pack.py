#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["onnx==1.19.1", "numpy>=2"]
# ///
"""打「更自然的声音」的声音包：设置里点下载时，App 从 api.example.com/voice/<包名>/ 一个个文件取（LocalNeuralVoice.swift）。

原料是 sherpa-onnx 发布的 kokoro-int8-multi-lang-v1_1（Kokoro v1.1-zh，Apache 2.0），解开后 361 MB。这里只留 App 用得上的：
- 模型（int8，114 MB）：把元数据里的说话人数改成 1，否则 sherpa 会按 103 个声音校验 voices.bin。
  元数据里的名字固定写 zf_008（第一版包里的声音）：模型一个字节都不变，装过第一版的人换包时直接挪过来，不用再下 114 MB。
- 每个声音一个 voices-<声音>.bin（各 0.5 MB，原来 103 个 52 MB 一个文件）。App 加载时选哪个就读哪个（设置里挑声音）。
- 中文、美式英文两份词典，中文的日期、电话、数字读法（三个 fst），加 Sofy 自己的词（lexicon-sofy.txt：
  她的名字、考试名这些词典里没有的词。sherpa-onnx 2.0 起不再带 espeak，词典里没有的英文词会被跳过不念）。
- espeak-ng-data、jieba 的 dict 2.0 起用不上，不要。

用法：
  apps/apple/scripts/voice-pack.py <解开的 kokoro-int8-multi-lang-v1_1 目录> --voices zf_xxx,zm_xxx,... [--out 目录]
  原料从 https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_1.tar.bz2 拉。
最后打印每个文件的大小和 sha256，原样贴进 LocalNeuralVoice.swift 的 VoicePack.current。
传上去：npx wrangler r2 object put sofy-voice/<包名>/<文件> --file <文件> --remote（在 apps/api 里跑）。
"""

import argparse
import hashlib
import shutil
import sys
from pathlib import Path

import numpy as np
import onnx

# 包名带版本：换声音、换模型就换名字，App 里的 VoicePack.current 跟着改，旧包不覆盖。
PACK = "kokoro-zh-2"
# 模型元数据里写的声音名：n_speakers=1 时 sherpa 不看它，固定下来让模型文件和第一版一模一样（见上）。
MODEL_VOICE = "zf_008"

# Sofy 自己的词。音标照 lexicon-us-en.txt 的写法（一个音一个记号，空格隔开）。
SOFY_LEXICON = {
    "sofy": "s ˈ O f i",
    "toefl": "t ˈ O f ə l",
    "toeic": "t ˈ O ɪ k",
    "gre": "ʤ ˈ i ˌ ɑ ɹ ˈ i",
    "gmat": "ʤ ˈ i m ˌ æ t",
}

KEEP = ["tokens.txt", "lexicon-zh.txt", "lexicon-us-en.txt", "date-zh.fst", "phone-zh.fst", "number-zh.fst"]


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("--voices", required=True, help="逗号隔开，顺序就是设置里的顺序")
    parser.add_argument("--out", type=Path, default=Path.home() / "Library/Caches/sofy-voice-pack")
    args = parser.parse_args()

    model = onnx.load(args.source / "model.int8.onnx")
    meta = {prop.key: prop for prop in model.metadata_props}
    names = meta["speaker_names"].value.split(",")
    wanted = [voice.strip() for voice in args.voices.split(",") if voice.strip()]
    unknown = [voice for voice in wanted if voice not in names]
    if unknown:
        sys.exit(f"没有这些声音：{', '.join(unknown)}（有 {', '.join(names)}）")
    style_dim = [int(part) for part in meta["style_dim"].value.split(",")]

    pack = PACK
    out = args.out / pack
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)

    meta["n_speakers"].value = "1"
    meta["speaker_names"].value = MODEL_VOICE
    meta["id2speaker"].value = f"0->{MODEL_VOICE}"
    meta["speaker2id"].value = f"{MODEL_VOICE}->0"
    onnx.save(model, out / "model.int8.onnx")

    voices = np.fromfile(args.source / "voices.bin", dtype=np.float32).reshape(len(names), *style_dim)
    for voice in wanted:
        speaker = names.index(voice)
        voices[speaker : speaker + 1].tofile(out / f"voices-{voice}.bin")

    for name in KEEP:
        shutil.copy(args.source / name, out / name)
    (out / "lexicon-sofy.txt").write_text("".join(f"{word} {phones}\n" for word, phones in SOFY_LEXICON.items()), encoding="utf-8")

    print(f"包名：{pack}，在 {out}")
    total = 0
    for path in sorted(out.iterdir()):
        size = path.stat().st_size
        total += size
        print(f'.init(name: "{path.name}", size: {size}, sha256: "{sha256(path)}"),')
    print(f"合计 {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
