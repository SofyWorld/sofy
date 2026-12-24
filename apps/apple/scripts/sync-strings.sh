#!/bin/bash
# 把编译时抽出来的中文（.stringsdata）合进 Sofy/Shared/Localizable.xcstrings。
#
#   apps/apple/scripts/sync-strings.sh [DerivedData 目录...]
#
# xcodebuild 命令行编译不会改源文件里的字表（只有在 Xcode 里点编译才会），所以编译完跑这个。
# 不给目录就用 build/DerivedData。iPhone、小组件、Mac 三个 target 共用这一份字表：
# 只编了 iPhone 时，Mac 才有的句子找不到，这时不把找不到的标成 stale，免得 Mac 的句子被当成没用了。
# 调试用的样张页（*Lab.swift、MacSnapshot、FrameMeter）不进字表。
set -euo pipefail
cd "$(dirname "$0")/.."

catalog=Sofy/Shared/Localizable.xcstrings
dirs=("$@"); (( ${#dirs[@]} )) || dirs=(build/DerivedData)

files=()
while IFS= read -r -d '' file; do files+=("$file"); done < <(
  find "${dirs[@]}" -path '*Intermediates.noindex*' -name '*.stringsdata' \
    ! -name '*Lab.stringsdata' ! -name 'MacSnapshot.stringsdata' ! -name 'FrameMeter.stringsdata' -print0 2>/dev/null)
(( ${#files[@]} )) || { echo "没找到 .stringsdata，先编译（SWIFT_EMIT_LOC_STRINGS=YES）" >&2; exit 1; }

stale=(--skip-marking-strings-stale)
if printf '%s\n' "${files[@]}" | grep -q '/SofyMac.build/' && printf '%s\n' "${files[@]}" | grep -q '/Sofy.build/'; then stale=(); fi

xcrun xcstringstool sync "$catalog" --stringsdata "${files[@]}" ${stale[@]+"${stale[@]}"}
echo "字表：$(python3 -c "import json,sys;print(len(json.load(open(sys.argv[1]))['strings']))" "$catalog") 句"
