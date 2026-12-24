#!/bin/bash
# 本地后端。同时开几个后端时，靠它保证互不踩数据。
#
#   scripts/dev.sh                    共享后端：8795 端口，数据在 .wrangler/state，模拟器里的调试版连它。
#                                     已经有一个在正常跑就直接退出，不起第二个；占着端口却没响应（卡死了）就结束它再起。
#   scripts/dev.sh --sandbox <名字>   自己测试用：从 8796 往上找空闲端口，数据在 .wrangler/state-<名字>，不碰共享后端。
#
# 其余参数原样交给 wrangler dev，比如 --var MEMORY_IDLE_SECONDS:20。
#
# 为什么要这样：两个 wrangler dev 默认读写同一个 .wrangler/state，代码一改两边同时热重载，
# 抢同一个 SQLite 文件，会报 SQLITE_READONLY / SQLITE_BUSY 然后退出。
set -euo pipefail
cd "$(dirname "$0")/.."

SHARED_PORT=8795
port=$SHARED_PORT
persist=.wrangler/state

listening() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

if [[ "${1:-}" == "--sandbox" ]]; then
  name="${2:-}"
  if [[ ! "$name" =~ ^[a-z0-9-]+$ ]]; then
    echo "用法：$0 --sandbox <名字>（小写字母、数字、横线）" >&2
    exit 2
  fi
  shift 2
  persist=".wrangler/state-$name"
  port=$((SHARED_PORT + 1))
  while listening "$port"; do port=$((port + 1)); done
elif listening "$SHARED_PORT"; then
  if curl -s -m 10 "http://127.0.0.1:$SHARED_PORT/health" >/dev/null; then
    echo "共享后端已经在 $SHARED_PORT 正常跑着，不再起第二个。自己测试用：$0 --sandbox <名字>"
    exit 0
  fi
  echo "$SHARED_PORT 被占着但 10 秒没响应，多半卡死了，结束它重新起。"
  lsof -t -nP -iTCP:"$SHARED_PORT" -sTCP:LISTEN | xargs kill
  for _ in $(seq 1 20); do listening "$SHARED_PORT" || break; sleep 0.5; done
fi

# 依赖和锁文件对不上时，热重载会因为找不到新包而卡死。启动前先装一遍，已经是最新时一秒内完成。
(cd ../.. && pnpm install --frozen-lockfile --prefer-offline --silent)

echo "本地后端：http://127.0.0.1:$port，数据在 apps/api/$persist"
exec npx wrangler dev --ip 127.0.0.1 --port "$port" --persist-to "$persist" "$@"
