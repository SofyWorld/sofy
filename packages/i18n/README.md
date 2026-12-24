# 多语言（@sofy/i18n）

开发时只写简体中文。英文、日文、韩文、西语、繁体中文照下面的流程翻：`pnpm i18n todo` 列出要翻的，填好以后 `pnpm i18n put` 过检查写回字表，`pnpm i18n check` 拦没翻的。

## 语言

| 代码 | 给谁 | App Store 语言 | 安卓目录 | 分单复数 |
|---|---|---|---|---|
| zh-Hans | 源语言 | 简体中文 | values-zh-rCN | 不分 |
| en | 美国英语；手机是这六种以外的语言时也显示英文 | English (U.S.)（主语言），英国、澳大利亚、加拿大同一份 | values（兜底） | 分 |
| ja | 日本 | 日本語 | values-ja | 不分 |
| ko | 韩国 | 한국어 | values-ko | 不分 |
| es | 拉美中性西语，用 tú | Español (México) | values-b+es+419 | 分 |
| zh-Hant | 台湾用词 | 繁體中文 | values-zh-rTW | 不分 |

代码里的定义在 `src/languages.ts`，加语言只改这一处，再补 `voice/<语言>.md` 和术语表里每个词的译法。

## 字表

### 苹果：`.xcstrings`

- `apps/` 下所有 `.xcstrings`（`.xcodeproj` 里的除外）都算。源语言 zh-Hans，key 就是中文原文，由 Xcode 编译时从代码里抽出来。
- Swift 里照常写中文：`Text("收起")`、`Button("先不用")`。不用手写说明：流程会在代码里找到用这句的地方，把文件名和前后几行交给模型，它看得出这是按钮、标题还是 Sofy 说的话。
- 一个字、两个字的短句，模型还是可能看错，就加注释：`Text("停", comment: "语音播放条上的停止按钮")`。
- 权限说明放各 target 的 `InfoPlist.xcstrings`，流程知道这是系统权限弹窗。
- 占位符照 Xcode 抽出来的样子：`%@`、`%lld`、`%1$@`，`%%` 是百分号。日文、韩文语序变了，流程自动改成带序号的 `%2$@`。
- 单复数：整句只有一个参数、是整数、后面不跟 `%` 时，英文和西语自动写成 plural 变体（one、other）。两个参数以上的不分，译文会用对任何数都通的说法（`Card %lld of %lld`）。
- 状态：过了自动检查的是 `translated`，没过的是 `needs_review`。Xcode 标成 `stale`（代码里已经没有了）的不翻，`--prune` 时删掉。

### 后端、网页：`messages` 目录

- 一个名叫 `messages`、里面有 `zh-Hans.json` 的目录算一套，`apps/` 和 `packages/` 下都会被找到。
- `zh-Hans.json`：id 用点分的英文，值是一句话，或者带说明的对象：

  ```json
  {
    "error.photo": "这张没看明白，再拍一次试试",
    "goal.daysLeft": { "text": "离「{goal}」还有 {count} 天", "context": "目标卡上，离截止还有几天" },
    "intro.example": { "text": "多运动，把身体练好", "context": "新用户填想在哪方面变好时的示例", "adapt": true },
    "wallet.trialUsedUp": { "text": "试用额度用完了，订阅 Sofy Plus 以后接着用", "maxLength": 60 }
  }
  ```

  `context` 写谁说的、出现在哪；`adapt` 表示这是个例子，各语言换成当地常见的说法；`maxLength` 是硬上限（按字符算）。
- 占位符一律 `{名字}`。数量叫 `count` 或 `xxxCount`（`days`、`minutes`、`total` 这类名字也算数）。原文里别写 `plural`、`select`，单复数由流程补。
- 译文 `en.json`、`ja.json`……由 `pnpm i18n put` 写，key 和原文一样；分单复数的写成 ICU：`{count, plural, one {{count} day left} other {{count} days left}}`。
- `_state.json` 记着每条翻的时候原文（连同 context）的哈希，原文一改这条就算没翻，`todo` 会再列出来。哈希由 `put` 写，不用手算。
- 显示时用 `formatMessage`，Worker 和浏览器里都能用：

  ```ts
  import { formatMessage } from "@sofy/i18n/format";
  formatMessage(messages["goal.daysLeft"], { goal: "雅思 7 分", count: 3 }, "en");
  ```

### 安卓（以后）

从 `messages` 导出 `strings.xml`：目录按上表；`{name}` 换成 `%1$s`，数量换成 `%1$d`，单复数换成 `<plurals>`。导出脚本等开始做安卓时写在这个包里，格式按这里的约定，不另起一套。

## 命令

在仓库根目录：

```
pnpm i18n status                      各字表、各语言翻好的、缺的、待复查的
pnpm i18n todo > 待翻.json            不联网：缺的、待复查的列成一个 JSON，每种语言留一格
    --only <路径片段>                  只列路径里带它的字表（比如 apps/api、packages/appstore）
    --lang ja,ko                      只列这几种
pnpm i18n put 待翻.json               不联网：填好的译文过一遍检查，全过了才写进字表（哈希、状态一起写）
    --dry-run                         只查不写
pnpm i18n translate                   走 API 让模型翻（花钱），每翻完一批就存盘
    --lang ja,ko                      只翻这几种
    --only <路径片段>                  只翻路径里带它的字表
    --limit N                         每种语言最多翻几句（先试效果）
    --dry-run                         只数要翻几句、估个价，不调模型
    --budget <人民币>                  这一次的上限，默认 ¥3
    --review                          待复查的也重翻
    --redo 片段,片段                   原文里带这几个字的，翻好的也重翻
    --prune                           删掉 Xcode 标成 stale 的
pnpm i18n check                       不联网：已有译文的占位符和原文对不上就不过（pnpm check 跑这个）
pnpm i18n check --strict              五种语言都齐、没有待复查才过（提审 App Store 前跑）
```

## 怎么翻、怎么查

- 平时人工翻：`pnpm i18n todo --only <字表> > 待翻.json`，每条给了原文、说明（`_context`）、字数上限、要不要按当地改写（`_adapt`）、原文里的术语和各语言的译法（`_terms`）。照 `voice/<语言>.md` 的口吻填每种语言那一格，再 `pnpm i18n put 待翻.json`。
- 苹果的占位符照原文写（`%@`、`%lld`），语序变了写带序号的（`%2$@`）；消息的照原文写 `{名字}`。分单复数的那格是 `{ "one": "…", "other": "…" }`，一种说法对任何数都通时也可以只写一句。
- `put` 的检查：占位符一个不能少、不能多，种类不能对错；术语表里 `check: true` 的词必须用给定译法；文字对不对（日文里不能有韩文、英文里不能有汉字）；不能混中文标点；禁用词（unlock、journey 这类）；不能多出原文没有的表情；不能超 `maxLength`。有一处不过就一条都不写，改好再 put。比原文长很多的只提醒，排版检查时看。写进去之前，三个点换成省略号，英文、西语的直引号换成弯引号。
- 不用翻的：没有中文的句子照抄，`todo` 不列；`glossary.json` 里 `fixed` 的整句用固定译法（保存、取消、好这些系统按钮照 iOS 各语言的叫法），`todo` 里已经填好。
- 演示数据：苹果字表里 `demo.` 开头的 key 是 App Store 截图用的离线演示（对话、卡片、提醒、记忆、人）。代码里写 `String(localized: "demo.…", defaultValue: "<中文>", comment: "…")`，简体中文的那个人就是 defaultValue 里写的（上海徐汇、猫年糕、考雅思、女儿小雨）。`todo` 给这些标上 `_adapt`：不直译，照 `voice/<语言>.md` 讲 `demo.` 的那节给那种语言的那个人另写，名字、地方、数字前后对得上。App 按字认的几样（「这周」那行、「连续 N 天」、读完这类按钮）照后端同一句的译法写。
- `translate`：默认 Claude Opus 5.5 走 Anthropic API，`--model flash` 换 DeepSeek flash（不用 v4-pro）。先翻一遍，再让模型当这种语言的资深文案改一遍；繁中先用 OpenCC 转成台湾用词再修。没过检查的带着问题回去修一次，还不过就标成待复查。

## 译文不对怎么办

先改源头，不然同一个问题在别的句子里还会再出：

| 问题 | 改哪里 |
|---|---|
| 这一句看错了意思 | 代码里给这句加 `comment`（苹果）或 `context`（消息） |
| 某个词全局都该换个译法 | `glossary.json` 的 `terms`；要硬查就设 `check: true` |
| 口气、标点、称呼不对 | `voice/<语言>.md` |
| 非要一字不差 | `glossary.json` 的 `fixed`（可以只写几种语言） |

再把这一句改对：照 `todo` 的格式写个 JSON（字表 → key → 语言 → 新译文），`pnpm i18n put`。翻好的也能这样覆盖，检查照样过一遍。改了 `context` 的，这条五种语言都算没翻，`todo` 会列出来。

## 花费

- 人工翻（`todo`、`put`）不花钱。下面说的是 `translate`。
- 一次默认最多 ¥3（`--budget` 改），到了自动停，最后一行写花了多少。
- 每次的译文、检查结果和母语编辑改了什么，写在 `eval/i18n/<时间>.json`（不进 git）。

## 什么时候跑

改了中文的人在同一个提交里把五种语言补齐，`pnpm check` 会拦没翻的。
