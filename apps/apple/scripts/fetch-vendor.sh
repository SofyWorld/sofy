#!/bin/bash
# 拉 App 用的第三方二进制库到 apps/apple/Vendor（不进 git）。xcodegen 生成工程前自动跑（project.yml 的 preGenCommand），
# 已经在了就直接退出，不联网。下载的压缩包按 sha256 缓存在 ~/Library/Caches/sofy-vendor。
#
# 现在只有一样：sherpa-onnx 的 iOS 动态库（带 onnxruntime），本机合成「更自然的声音」用（LocalNeuralVoice.swift）。
# 升级：改下面的版本和 sha256（shasum -a 256 压缩包），删掉 Vendor 再生成一次工程。
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
vendor="$here/Vendor"
cache="$HOME/Library/Caches/sofy-vendor"

SHERPA_VERSION="2.0.1"
SHERPA_ZIP="sherpa-onnx-v${SHERPA_VERSION}-ios-shared-onnxruntime-static.xcframework.zip"
SHERPA_URL="https://github.com/k2-fsa/sherpa-onnx/releases/download/xcframework/${SHERPA_ZIP}"
SHERPA_SHA256="fc4c665e694322ced5393aafafaae6bb3e0a7449d98d5db60bc220ac7ac4cbc9"
SHERPA_STAMP="$vendor/.sherpa-$SHERPA_SHA256"

if [[ -f "$SHERPA_STAMP" && -d "$vendor/SherpaOnnxC.xcframework" ]]; then
  exit 0
fi

mkdir -p "$vendor" "$cache"
zip="$cache/$SHERPA_SHA256.zip"

if [[ ! -f "$zip" ]] || [[ "$(shasum -a 256 "$zip" | cut -d' ' -f1)" != "$SHERPA_SHA256" ]]; then
  echo "fetch-vendor: 下载 sherpa-onnx $SHERPA_VERSION（约 32 MB）" >&2
  # GitHub 的下载有时会断（SSL 握手失败），多试几次、断点续传。
  curl -fL --retry 10 --retry-all-errors --connect-timeout 20 -C - -o "$zip.part" "$SHERPA_URL"
  actual="$(shasum -a 256 "$zip.part" | cut -d' ' -f1)"
  if [[ "$actual" != "$SHERPA_SHA256" ]]; then
    rm -f "$zip.part"
    echo "fetch-vendor: sherpa-onnx 压缩包的 sha256 对不上（$actual），不用它" >&2
    exit 1
  fi
  mv "$zip.part" "$zip"
fi

rm -rf "$vendor/SherpaOnnxC.xcframework" "$vendor"/.sherpa-*
unzip -q -o "$zip" -d "$vendor"
touch "$SHERPA_STAMP"
