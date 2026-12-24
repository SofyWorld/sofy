// 卡片样子的目录：每种样子什么时候用、要填哪些字段。
import type { CatalogForm } from "./catalog.ts";

export const FORM_CATALOG: readonly CatalogForm[] = [
 {
  "id": "1.1.1",
  "name": "大数加迷你走势",
  "tier": 2,
  "use": "一个今天还在涨的累计数，配它一天里怎么涨上来的。例：健康里今天走了多少步；学习里今天背了多少词；理财里今天记了多少笔支出；兴趣里今天练琴多少分钟。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "上面一行小字（lead，比如「今天走了」）+ 一个大数（text，就是 value 格式化后，最多 6 个字符）+ 单位（unit）"
  },
  "fields": [
   {
    "key": "value",
    "type": "number",
    "required": true,
    "note": "现在的累计数，大字显示",
    "example": 8200
   },
   {
    "key": "unit",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "大数后面的小字单位",
    "example": "步"
   },
   {
    "key": "series",
    "type": "list",
    "required": true,
    "max": 24,
    "min": 6,
    "note": "从起点到现在按固定间隔的累计值，最后一个等于 value；画走势、拖动看值",
    "example": [
     0,
     300,
     900,
     1800,
     2600,
     3900,
     5600,
     7400,
     8200
    ],
    "item": "number"
   },
   {
    "key": "seriesStart",
    "type": "time",
    "required": true,
    "note": "series 第一个点的钟点",
    "example": "07:00"
   },
   {
    "key": "seriesStep",
    "type": "duration",
    "required": true,
    "note": "series 相邻两点隔多久",
    "example": "1 小时"
   }
  ],
  "backgrounds": [
   "white",
   "photo"
  ],
  "defaultBackground": "white",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.1.2",
  "name": "环形进度",
  "tier": 2,
  "use": "今天有个固定份额，一下一下往上加，还差几个。例：学习里今天背 30 个词还差 6 个；健康里今天 10 组拉伸做了 7 组；兴趣里今天读 20 页读到 14 页；生活里本周打扫 5 个房间。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说还差几个，比如「单词 / 还差 6 个」，每行最多 7 字；点按钮后模板自己重写成「{itemName}还差 N 个」，到齐时用 doneText"
  },
  "fields": [
   {
    "key": "done",
    "type": "number",
    "required": true,
    "note": "已完成几个，整数",
    "example": 24
   },
   {
    "key": "total",
    "type": "number",
    "required": true,
    "note": "一共几个，整数，2 到 200",
    "example": 30
   },
   {
    "key": "itemName",
    "type": "text",
    "required": true,
    "max": 4,
    "note": "标题里用的名字",
    "example": "单词"
   },
   {
    "key": "doneText",
    "type": "text",
    "required": true,
    "max": 10,
    "note": "全部完成时标题换成的话",
    "example": "今天的词背完了"
   }
  ],
  "backgrounds": [
   "blue",
   "black"
  ],
  "defaultBackground": "blue",
  "photoBackground": false,
  "corner": {
   "none": false,
   "sticker": false,
   "buttons": [
    {
     "action": "record",
     "text": "背一个"
    }
   ]
  }
 },
 {
  "id": "1.1.3",
  "name": "进度条",
  "tier": 2,
  "use": "朝一个大目标慢慢攒，现在攒到几成、按现在的速度什么时候够。例：理财里首付攒到 64%；学习里课程 40 讲学到第 26 讲；健康里减重 10 公斤减了 6.4；兴趣里画册 200 页画了 120 页。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "lead 一行小字（「首付攒到」）+ 大数（百分比，text 只写数，单位 % 由模板加）"
  },
  "fields": [
   {
    "key": "current",
    "type": "number",
    "required": true,
    "note": "已经攒到的量",
    "example": 32000
   },
   {
    "key": "target",
    "type": "number",
    "required": true,
    "note": "目标量",
    "example": 50000
   },
   {
    "key": "format",
    "type": "enum",
    "required": true,
    "values": [
     "money",
     "integer",
     "1dp"
    ],
    "note": "两端小字怎么写数",
    "example": "money"
   },
   {
    "key": "unit",
    "type": "text",
    "required": false,
    "max": 2,
    "note": "format 不是 money 时两端小字的单位",
    "example": "讲"
   },
   {
    "key": "remainingLead",
    "type": "text",
    "required": true,
    "max": 8,
    "note": "点开后小字换成的话",
    "example": "首付还差"
   },
   {
    "key": "remainingText",
    "type": "text",
    "required": true,
    "max": 5,
    "note": "点开后大数换成的「还差多少」，短写",
    "example": "1.8万"
   },
   {
    "key": "paceText",
    "type": "text",
    "required": true,
    "max": 14,
    "note": "点开后左下角：每期加多少、还要多久",
    "example": "每月存 ¥4,500，再存 4 个月"
   },
   {
    "key": "photo",
    "type": "image",
    "required": false,
    "note": "和目标有关的真照片（用户拍的或来源给的），做底；没有就用黑底",
    "example": "https://…/house.jpg"
   }
  ],
  "backgrounds": [
   "photo",
   "black"
  ],
  "defaultBackground": "photo",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.1.4",
  "name": "仪表盘",
  "tier": 2,
  "use": "一个读数落在分档的刻度上，偏到了要处理的那档，最好还能一键处理。例：家里二氧化碳 1,240 超标；家里湿度 28% 太干；健康里血氧 93% 偏低；设备里电池温度偏高。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行短句说现在怎么样（「屋里 / 有点闷」），每行最多 7 字"
  },
  "fields": [
   {
    "key": "value",
    "type": "number",
    "required": true,
    "note": "现在的读数",
    "example": 1240
   },
   {
    "key": "readingName",
    "type": "text",
    "required": true,
    "max": 4,
    "note": "表盘下面读数前的名字",
    "example": "CO₂"
   },
   {
    "key": "min",
    "type": "number",
    "required": true,
    "note": "刻度左端",
    "example": 400
   },
   {
    "key": "max",
    "type": "number",
    "required": true,
    "note": "刻度右端",
    "example": 1500
   },
   {
    "key": "bands",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 3,
    "note": "三段刻度：正常（浅灰）、注意（灰）、超标（红），按 min 到 max 排",
    "example": [
     {
      "from": 400,
      "to": 860,
      "level": "ok"
     },
     {
      "from": 900,
      "to": 1130,
      "level": "mid"
     },
     {
      "from": 1170,
      "to": 1500,
      "level": "bad"
     }
    ],
    "item": [
     {
      "key": "from",
      "type": "number",
      "required": true
     },
     {
      "key": "to",
      "type": "number",
      "required": true
     },
     {
      "key": "level",
      "type": "enum",
      "required": false,
      "values": [
       "ok",
       "mid",
       "bad"
      ]
     }
    ]
   },
   {
    "key": "sentText",
    "type": "text",
    "required": false,
    "max": 8,
    "note": "按了按钮后左下角说的话",
    "example": "已发给客厅窗户"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": [
    {
     "action": "send_device",
     "text": "开窗"
    },
    {
     "action": "open",
     "text": "打开"
    },
    {
     "action": "remind",
     "text": "提醒我"
    }
   ]
  }
 },
 {
  "id": "1.1.5",
  "name": "象形图",
  "tier": 2,
  "use": "今天几小份，用户自己一格一格点着记。例：健康里今天 8 杯水喝了 6 杯；健康里一天 3 顿药吃了 2 顿；学习里今天 4 个番茄钟做了 3 个；生活里给花浇水 2 盆。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行「{itemName} / 还差 N {measure}」，每行最多 7 字，模板随点击重写；记满时用 doneText"
  },
  "fields": [
   {
    "key": "done",
    "type": "number",
    "required": true,
    "note": "已完成几份",
    "example": 6
   },
   {
    "key": "total",
    "type": "number",
    "required": true,
    "note": "一共几份，2 到 8（一排 4 个，最多两排）",
    "example": 8
   },
   {
    "key": "itemName",
    "type": "text",
    "required": true,
    "max": 3,
    "note": "标题里的东西",
    "example": "水"
   },
   {
    "key": "measure",
    "type": "text",
    "required": true,
    "max": 1,
    "note": "量词",
    "example": "杯"
   },
   {
    "key": "doneText",
    "type": "text",
    "required": true,
    "max": 10,
    "note": "记满时的标题",
    "example": "今天的水喝够了"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.1.7",
  "name": "渐变刻度",
  "tier": 2,
  "use": "一个公开指数落在从好到坏的渐变带上，看在哪一档、离下一档多远。例：空气质量 146 轻度污染；天气里紫外线 8 很强；健康里体脂率在偏高档；理财里恐慌指数 32。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "一行说哪一档，比如「空气轻度污染」；大数另在 value"
  },
  "fields": [
   {
    "key": "value",
    "type": "number",
    "required": true,
    "note": "指数，大字显示（最多 4 个字符）",
    "example": 146
   },
   {
    "key": "min",
    "type": "number",
    "required": true,
    "note": "色带左端",
    "example": 0
   },
   {
    "key": "max",
    "type": "number",
    "required": true,
    "note": "色带右端",
    "example": 250
   },
   {
    "key": "ticks",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 3,
    "note": "色带下三处小字：左端、中间一档、右端",
    "example": [
     {
      "at": 0,
      "text": "优"
     },
     {
      "at": 100,
      "text": "良"
     },
     {
      "at": 250,
      "text": "重度"
     }
    ],
    "item": [
     {
      "key": "at",
      "type": "number",
      "required": true
     },
     {
      "key": "text",
      "type": "text",
      "required": false,
      "max": 2
     }
    ]
   },
   {
    "key": "bandFrom",
    "type": "number",
    "required": true,
    "note": "当前这一档的下限",
    "example": 101
   },
   {
    "key": "bandTo",
    "type": "number",
    "required": true,
    "note": "当前这一档的上限",
    "example": 150
   },
   {
    "key": "bandText",
    "type": "text",
    "required": true,
    "max": 14,
    "note": "点开后左下角：这一档到多少、再高多少进下一档",
    "example": "轻度到 150，再高 5 是中度"
   }
  ],
  "backgrounds": [
   "white",
   "photo"
  ],
  "defaultBackground": "white",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.1.9",
  "name": "日出日落弧",
  "tier": 2,
  "use": "一段有起止的时间窗，现在走到哪、离结束还剩多久。例：天气里还有 1 小时天黑；生活里超市 22:00 关门还剩多久；学习里自习室开放时段；健康里断食窗口还剩几小时。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「还有 1 小时 / 天黑」"
  },
  "fields": [
   {
    "key": "start",
    "type": "time",
    "required": true,
    "note": "弧的左端",
    "example": "06:32"
   },
   {
    "key": "end",
    "type": "time",
    "required": true,
    "note": "弧的右端（加粗）",
    "example": "17:08"
   },
   {
    "key": "now",
    "type": "time",
    "required": true,
    "note": "现在，红点停的位置；须在 start 和 end 之间",
    "example": "16:08"
   },
   {
    "key": "endText",
    "type": "text",
    "required": true,
    "max": 6,
    "note": "拖到末尾时说的话",
    "example": "天黑了"
   }
  ],
  "backgrounds": [
   "white",
   "photo"
  ],
  "defaultBackground": "white",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.1.10",
  "name": "月相",
  "tier": 2,
  "use": "今晚的月亮什么样、几点从哪边升起，适合约看月、拍月。例：天文里今晚满月；兴趣里拍月亮；生活里中秋赏月；户外里夜爬有没有月光。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "一行，比如「今晚满月」"
  },
  "fields": [
   {
    "key": "tonight",
    "type": "object",
    "required": true,
    "note": "phase 0 到 1（0 新月，0.5 满月）；direction 月出方位，最多 4 字",
    "example": {
     "phase": 0.5,
     "rise": "17:21",
     "direction": "正东方向"
    },
    "fields": [
     {
      "key": "phase",
      "type": "number",
      "required": true
     },
     {
      "key": "rise",
      "type": "time",
      "required": true
     },
     {
      "key": "direction",
      "type": "text",
      "required": true
     }
    ]
   },
   {
    "key": "tomorrow",
    "type": "object",
    "required": true,
    "note": "明晚的同样数据；title 是点开后的标题（最多 7 字），note 是左下角（最多 14 字）",
    "example": {
     "phase": 0.53,
     "rise": "18:09",
     "direction": "东偏北",
     "title": "明晚少一点",
     "note": "比今晚晚 48 分钟"
    },
    "fields": [
     {
      "key": "phase",
      "type": "number",
      "required": true
     },
     {
      "key": "rise",
      "type": "time",
      "required": true
     },
     {
      "key": "direction",
      "type": "text",
      "required": true
     },
     {
      "key": "title",
      "type": "text",
      "required": true
     },
     {
      "key": "note",
      "type": "text",
      "required": true
     }
    ]
   }
  ],
  "backgrounds": [
   "black",
   "photo"
  ],
  "defaultBackground": "black",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.2.1",
  "name": "几个数并排",
  "tier": 2,
  "use": "两到四个同类的数并排比大小，其中一个变化最大。例：理财里水电燃气各多少；健康里三餐各吃了多少千卡；学习里三门课本周各学几小时；兴趣里三把吉他各练多久。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说这是哪一组（「这月 / 水电燃气」）"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "每一列：名字、数、和上期比的方向；detail 是点中时左下角（不给就拼「名字 数」）",
    "example": [
     {
      "label": "水",
      "value": 42
     },
     {
      "label": "电",
      "value": 186,
      "trend": "up",
      "detail": "电 ¥186，上月 ¥134"
     },
     {
      "label": "气",
      "value": 68
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3
     },
     {
      "key": "value",
      "type": "number",
      "required": true
     },
     {
      "key": "trend",
      "type": "enum",
      "required": false,
      "values": [
       "up",
       "down",
       "flat"
      ]
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   },
   {
    "key": "format",
    "type": "enum",
    "required": true,
    "values": [
     "money",
     "integer",
     "1dp"
    ],
    "note": "数怎么写；money 时前面加小号 ¥",
    "example": "money"
   },
   {
    "key": "highlight",
    "type": "number",
    "required": true,
    "note": "变化最大的那一列（items 的序号，从 0 起），标红",
    "example": 1
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.2.2",
  "name": "几个小环",
  "tier": 2,
  "use": "两三个各有目标的数，同时看各完成几成。例：健康里活动、锻炼、站立三环；学习里听力、单词、阅读今天的量；理财里三个储蓄罐；兴趣里本周三项练习。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "一行，比如「今天三环」"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "note": "从外环到内环；右边一行写「value / target unit」；detail 是点中时左下角，不给就写「还差 N u",
    "example": [
     {
      "value": 420,
      "target": 500,
      "unit": "千卡",
      "detail": "活动还差 80 千卡"
     },
     {
      "value": 28,
      "target": 30,
      "unit": "分钟"
     },
     {
      "value": 9,
      "target": 12,
      "unit": "小时"
     }
    ],
    "item": [
     {
      "key": "value",
      "type": "number",
      "required": true
     },
     {
      "key": "target",
      "type": "number",
      "required": true
     },
     {
      "key": "unit",
      "type": "text",
      "required": false,
      "max": 3
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   }
  ],
  "backgrounds": [
   "black"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.2.3",
  "name": "雷达图",
  "tier": 2,
  "use": "四项同一把尺子的分数，一眼看出哪项最弱。例：学习里听说读写各几分；健康里体测四项；兴趣里游戏角色四项属性；工作里四项能力自评。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说哪项最弱（「日语 / 口语最弱」）"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 4,
    "note": "顺序是上、右、下、左；label 只能一个字；detail 是点中时左下角",
    "example": [
     {
      "label": "听",
      "value": 88
     },
     {
      "label": "说",
      "value": 52,
      "detail": "口语 52 分，上次 48"
     },
     {
      "label": "读",
      "value": 80
     },
     {
      "label": "写",
      "value": 64
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 1
     },
     {
      "key": "value",
      "type": "number",
      "required": true
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   },
   {
    "key": "scaleMin",
    "type": "number",
    "required": true,
    "note": "圆心对应的分数",
    "example": 20
   },
   {
    "key": "scaleMax",
    "type": "number",
    "required": true,
    "note": "最外圈对应的分数",
    "example": 100
   },
   {
    "key": "highlight",
    "type": "number",
    "required": true,
    "note": "最弱（或最要紧）的那一项序号，标红（从 0 数）",
    "example": 1
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.2.4",
  "name": "小图并排",
  "tier": 2,
  "use": "两到三样东西各自这几天的走势，加上涨跌幅，看哪个掉队。例：理财里三只持仓这周；健康里体重、静息心率、睡眠时长这周；学习里三门课这几次测验；兴趣里三个账号的粉丝数。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「三只持仓 / 这周」"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "note": "label 最多 3 个汉字（或 6 个字母数字）；change 是右边的变化（「+4.2%」）；detail 是点中时",
    "example": [
     {
      "label": "茅台",
      "series": [
       1620,
       1641,
       1633,
       1662,
       1688
      ],
      "change": "+4.2%",
      "detail": "茅台周五收 1,688"
     },
     {
      "label": "腾讯",
      "series": [
       425.8,
       423.1,
       424,
       416,
       412.6
      ],
      "change": "−3.1%",
      "detail": "腾讯周五收 412.6"
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3
     },
     {
      "key": "series",
      "type": "list",
      "required": true,
      "max": 10,
      "min": 3,
      "item": "number"
     },
     {
      "key": "change",
      "type": "text",
      "required": false,
      "max": 6
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   },
   {
    "key": "highlight",
    "type": "number",
    "required": false,
    "note": "要提醒的那一行序号，线和变化标红；不给就不用红（从 0 数）",
    "example": 1
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.2.5",
  "name": "子弹图",
  "tier": 2,
  "use": "几项各有上限（预算、额度），看哪项用超了、哪项还有余量。例：理财里餐饮超了 12%；健康里糖、盐、脂肪今天的摄入上限；生活里手机流量、通话额度；学习里三门课的请假次数。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说最要紧的那项（「餐饮 / 超了 12%」）"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "label 只能两个字；条长按 value/limit 画，竖线是上限；超了的那条自动变红；detail 是点中时左下角",
    "example": [
     {
      "label": "餐饮",
      "value": 1680,
      "limit": 1500,
      "detail": "餐饮花 ¥1,680，超 ¥180"
     },
     {
      "label": "交通",
      "value": 380,
      "limit": 600,
      "detail": "交通 ¥380，还能花 ¥220"
     },
     {
      "label": "购物",
      "value": 900,
      "limit": 1200,
      "detail": "购物 ¥900，还能花 ¥300"
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 2
     },
     {
      "key": "value",
      "type": "number",
      "required": true
     },
     {
      "key": "limit",
      "type": "number",
      "required": true
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.2.6",
  "name": "世界时钟",
  "tier": 2,
  "use": "几个地方此刻各是几点，帮人挑合适的时间联系或看直播。例：家人里妈妈那边是早上；工作里和纽约同事开会；兴趣里欧冠直播当地几点；出行里落地时目的地几点。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说那边现在什么时候（「妈妈那边 / 是早上」）"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "note": "label 是地名或人名；timeZone 用 IANA 名（Asia/Shanghai），钟点和时差由模板按 card",
    "example": [
     {
      "label": "上海",
      "timeZone": "Asia/Shanghai",
      "isHome": true
     },
     {
      "label": "伦敦",
      "timeZone": "Europe/London",
      "isHome": false
     },
     {
      "label": "纽约",
      "timeZone": "America/New_York",
      "isHome": false
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 4
     },
     {
      "key": "timeZone",
      "type": "text",
      "required": true
     },
     {
      "key": "isHome",
      "type": "bool",
      "required": true
     }
    ]
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.2.7",
  "name": "行情列表",
  "tier": 2,
  "use": "几样有现价和涨跌的东西列成表，跟看盘软件一样。例：理财里自选股；理财里几种外汇或金价；生活里几样想买的东西今天的价；兴趣里几张球票的二手价。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「自选 / 今天大多在涨」，每行最多 7 字"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "label 最多 4 个汉字；price、changePct、changeAmt 都是已经格式化好的字（最多 8、6、6",
    "example": [
     {
      "label": "贵州茅台",
      "price": "1,688.00",
      "changePct": "+1.24%",
      "changeAmt": "+20.66"
     },
     {
      "label": "宁德时代",
      "price": "236.15",
      "changePct": "+3.06%",
      "changeAmt": "+7.01"
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 4
     },
     {
      "key": "price",
      "type": "text",
      "required": true
     },
     {
      "key": "changePct",
      "type": "text",
      "required": true
     },
     {
      "key": "changeAmt",
      "type": "text",
      "required": true
     }
    ]
   },
   {
    "key": "highlight",
    "type": "number",
    "required": false,
    "note": "变化最大或触发提醒的那一行，色块标红（从 0 数）",
    "example": 1
   },
   {
    "key": "amtText",
    "type": "text",
    "required": false,
    "max": 14,
    "note": "切到涨跌额时左下角说的话",
    "example": "宁德每股涨了 7.01"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.1",
  "name": "折线带参考线",
  "tier": 2,
  "use": "一个数这段时间的走势，和一条目标线比。例：健康里体重离目标还差 1.6；理财里账户余额对比安全线；学习里每天单词正确率对比 80%；兴趣里跑步配速对比目标配速。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "lead 一行小字（「体重，离目标还差 1.6」，最多 12 字）+ 大数（最新值）+ 单位"
  },
  "fields": [
   {
    "key": "value",
    "type": "number",
    "required": true,
    "note": "最新值，大字",
    "example": 62.4
   },
   {
    "key": "unit",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "大数后的单位",
    "example": "公斤"
   },
   {
    "key": "series",
    "type": "list",
    "required": true,
    "max": 31,
    "min": 7,
    "note": "按天的值，最后一个等于 value",
    "example": [
     64.5,
     64.1,
     63.8,
     63.5,
     63.2,
     62.9,
     62.7,
     62.4
    ],
    "item": "number"
   },
   {
    "key": "seriesEnd",
    "type": "date",
    "required": true,
    "note": "series 最后一个点的日期（通常是 card.date）",
    "example": "2026-11-07"
   },
   {
    "key": "target",
    "type": "number",
    "required": false,
    "note": "目标线，红虚线；不给就不画",
    "example": 60.8
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.2",
  "name": "累计曲线",
  "tier": 2,
  "use": "一年或一段时间里累计的量，和计划线比是超前还是落后。例：健康里今年跑了 812 公里；学习里今年读了 31 本书；理财里今年存了多少；兴趣里今年拍了多少卷胶片。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「今年 / 跑了 812 公里」"
  },
  "fields": [
   {
    "key": "series",
    "type": "list",
    "required": true,
    "max": 12,
    "min": 4,
    "note": "每期期末的累计值（从 0 起），最后一个是现在",
    "example": [
     0,
     60,
     130,
     190,
     262,
     340,
     410,
     480,
     560,
     640,
     730,
     812
    ],
    "item": "number"
   },
   {
    "key": "plan",
    "type": "list",
    "required": true,
    "max": 12,
    "min": 4,
    "note": "同样期数的计划累计值，和 series 一样长",
    "example": [
     0,
     75,
     150,
     225,
     300,
     375,
     450,
     525,
     600,
     675,
     750,
     772
    ],
    "item": "number"
   },
   {
    "key": "periodNames",
    "type": "list",
    "required": true,
    "max": 12,
    "min": 4,
    "note": "每期的名字，拖动时说「X 月底跑到 N」用；最后一期写「今天」",
    "example": [
     "1 月",
     "2 月",
     "…",
     "今天"
    ],
    "item": "text"
   },
   {
    "key": "photo",
    "type": "image",
    "required": false,
    "note": "和这件事有关的真照片做底；没有就用黑或蓝底",
    "example": "https://…/run.jpg"
   }
  ],
  "backgrounds": [
   "photo",
   "black",
   "blue"
  ],
  "defaultBackground": "photo",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.3",
  "name": "按天按月的柱",
  "tier": 2,
  "use": "这一期的量和前几期并排比，看是不是多了。例：理财里这个月花了 8,420；学习里这周学了几小时对比前几周；健康里这周运动几次；兴趣里这个月读了几页。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "lead 一行小字（「这个月花了」）+ 大数（本期值，最多 6 个字符；money 时前面有小号 ¥）"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 8,
    "min": 4,
    "note": "按时间排，最后一个是本期（标红）；label 是点中时 lead 用的名字（「6 月」）",
    "example": [
     {
      "label": "6 月",
      "value": 6100
     },
     {
      "label": "7 月",
      "value": 6800
     },
     {
      "label": "10 月",
      "value": 6400
     },
     {
      "label": "这个月",
      "value": 8420
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 4
     },
     {
      "key": "value",
      "type": "number",
      "required": true
     }
    ]
   },
   {
    "key": "format",
    "type": "enum",
    "required": true,
    "values": [
     "money",
     "integer",
     "1dp"
    ],
    "note": "大数怎么写",
    "example": "money"
   },
   {
    "key": "verb",
    "type": "text",
    "required": true,
    "max": 3,
    "note": "点中某期时 lead 写「{label}{verb}」",
    "example": "花了"
   }
  ],
  "backgrounds": [
   "black"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.4",
  "name": "正负柱",
  "tier": 2,
  "use": "每期有正有负，看大多数是正还是负、最近怎么样。例：理财里今年七个月赚；健康里每周体重增减；学习里每次模考比上次多几分少几分；兴趣里每月粉丝净增。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「今年 / 七个月赚」"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 12,
    "min": 4,
    "note": "按时间排；正的画黑往上，负的画浅灰往下；首尾两个 label 写在下方",
    "example": [
     {
      "label": "1 月",
      "value": 1500
     },
     {
      "label": "2 月",
      "value": -1100
     },
     {
      "label": "3 月",
      "value": 800
     },
     {
      "label": "4 月",
      "value": 1200
     },
     {
      "label": "5 月",
      "value": -300
     },
     {
      "label": "6 月",
      "value": 900
     },
     {
      "label": "7 月",
      "value": 1400
     },
     {
      "label": "8 月",
      "value": -600
     },
     {
      "label": "9 月",
      "value": 700
     },
     {
      "label": "10 月",
      "value": 1600
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 4
     },
     {
      "key": "value",
      "type": "number",
      "required": true
     }
    ]
   },
   {
    "key": "format",
    "type": "enum",
    "required": true,
    "values": [
     "money",
     "integer",
     "1dp"
    ],
    "note": "点中时左下角数怎么写",
    "example": "money"
   },
   {
    "key": "posWord",
    "type": "text",
    "required": true,
    "max": 3,
    "note": "正数时的动词",
    "example": "赚了"
   },
   {
    "key": "negWord",
    "type": "text",
    "required": true,
    "max": 3,
    "note": "负数时的动词",
    "example": "亏了"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.5",
  "name": "K 线",
  "tier": 2,
  "use": "一样有开高低收的东西这两周的走势，碰到了用户设的价位。例：理财里腾讯跌破 420；理财里比特币、黄金这两周；理财里汇率突破提醒线。只适合有开高低收的行情。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「腾讯 / 这两周」"
  },
  "fields": [
   {
    "key": "candles",
    "type": "list",
    "required": true,
    "max": 10,
    "min": 5,
    "note": "按天排，最后一根是最近的交易日",
    "example": [
     {
      "date": "2026-11-02",
      "open": 415,
      "high": 417,
      "low": 410.6,
      "close": 412.6
     },
     {
      "date": "2026-11-03",
      "open": 412.6,
      "high": 416.2,
      "low": 411,
      "close": 415.8
     },
     {
      "date": "2026-11-04",
      "open": 415.8,
      "high": 419.5,
      "low": 414.2,
      "close": 418.9
     },
     {
      "date": "2026-11-05",
      "open": 418.9,
      "high": 420.3,
      "low": 413.7,
      "close": 414.5
     },
     {
      "date": "2026-11-06",
      "open": 414.5,
      "high": 418,
      "low": 412.9,
      "close": 417.2
     }
    ],
    "item": [
     {
      "key": "date",
      "type": "date",
      "required": true
     },
     {
      "key": "open",
      "type": "number",
      "required": true
     },
     {
      "key": "high",
      "type": "number",
      "required": true
     },
     {
      "key": "low",
      "type": "number",
      "required": true
     },
     {
      "key": "close",
      "type": "number",
      "required": true
     }
    ]
   },
   {
    "key": "prevClose",
    "type": "number",
    "required": true,
    "note": "第一根之前那天的收盘，算第一根的涨跌",
    "example": 459
   },
   {
    "key": "alertLine",
    "type": "number",
    "required": false,
    "note": "用户设的价位，画虚线并标数",
    "example": 420
   }
  ],
  "backgrounds": [
   "black"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.6",
  "name": "瀑布图",
  "tier": 2,
  "use": "从起点经过几笔加减到终点，看每一笔贡献多少。例：理财里月初到月底剩多少；健康里一天摄入减消耗的热量；学习里总分是哪几科加减出来的；兴趣里粉丝涨掉的几个来源。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说终点（「月底 / 剩 ¥3,260」）"
  },
  "fields": [
   {
    "key": "start",
    "type": "object",
    "required": true,
    "note": "起点柱，label 最多 2 字",
    "example": {
     "label": "月初",
     "value": 2100
    },
    "fields": [
     {
      "key": "label",
      "type": "text",
      "required": true
     },
     {
      "key": "value",
      "type": "number",
      "required": true
     }
    ]
   },
   {
    "key": "steps",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "中间几笔，正加负减；label 只能两个字",
    "example": [
     {
      "label": "工资",
      "value": 12000
     },
     {
      "label": "房租",
      "value": -4500
     },
     {
      "label": "吃",
      "value": -2680
     },
     {
      "label": "其他",
      "value": -3660
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 2
     },
     {
      "key": "value",
      "type": "number",
      "required": true
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   },
   {
    "key": "endLabel",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "终点柱的名字，终点值由模板算",
    "example": "月底"
   },
   {
    "key": "format",
    "type": "enum",
    "required": true,
    "values": [
     "money",
     "integer",
     "1dp"
    ],
    "note": "点中时数怎么写",
    "example": "money"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.8",
  "name": "名次升降",
  "tier": 2,
  "use": "几个对象这几轮的名次怎么换，重点看一个。例：兴趣里主队升到第 2；学习里班上几次考试的排名；工作里几个项目每周的优先级；兴趣里榜单上几首歌的排位。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「主队 / 升到第 2」"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 3,
    "note": "每个对象的每轮名次（1 是第一），ranks 一样长；detail 是点中时左下角",
    "example": [
     {
      "label": "主队",
      "ranks": [
       4,
       3,
       3,
       2,
       2
      ],
      "detail": "主队从第 4 升到第 2"
     },
     {
      "label": "蓝月",
      "ranks": [
       1,
       1,
       2,
       1,
       1
      ],
      "detail": "蓝月一直在前两名"
     },
     {
      "label": "枪手",
      "ranks": [
       2,
       2,
       1,
       3,
       3
      ],
      "detail": "枪手掉到第 3"
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 4
     },
     {
      "key": "ranks",
      "type": "list",
      "required": true,
      "max": 6,
      "min": 3,
      "item": "number"
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   },
   {
    "key": "focus",
    "type": "number",
    "required": true,
    "note": "重点看的对象序号，默认加粗，最后一轮的点标红",
    "example": 0
   }
  ],
  "backgrounds": [
   "blue",
   "black"
  ],
  "defaultBackground": "blue",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.9",
  "name": "几条线对比",
  "tier": 2,
  "use": "自己的数和一条参照（平均、去年、对手）同期比，高了还是低了。例：学习里模考比平均高 42 分；健康里今年每月跑量对比去年；理财里收益对比大盘；兴趣里本赛季得分对比联盟平均。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「模考比平均 / 高 42 分」"
  },
  "fields": [
   {
    "key": "mine",
    "type": "list",
    "required": true,
    "max": 8,
    "min": 3,
    "note": "自己的值，按时间排",
    "example": [
     480,
     505,
     495,
     530,
     548
    ],
    "item": "number"
   },
   {
    "key": "reference",
    "type": "list",
    "required": true,
    "max": 8,
    "min": 3,
    "note": "参照的值，和 mine 一样长，灰虚线",
    "example": [
     490,
     496,
     500,
     503,
     506
    ],
    "item": "number"
   },
   {
    "key": "mineName",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "线尾标签",
    "example": "我"
   },
   {
    "key": "referenceName",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "参照线尾标签",
    "example": "平均"
   },
   {
    "key": "pointName",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "拖动时说「第 N {pointName}」",
    "example": "次"
   },
   {
    "key": "unit",
    "type": "text",
    "required": false,
    "max": 2,
    "note": "数的单位",
    "example": "分"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.11",
  "name": "甘特条",
  "tier": 2,
  "use": "几件事各自从哪天到哪天，今天落在哪。例：学习里考研这三个月的复习阶段；工作里项目几个阶段；生活里装修几道工序；健康里一个疗程的几段。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「考研 / 这三个月」"
  },
  "fields": [
   {
    "key": "rangeStart",
    "type": "date",
    "required": true,
    "note": "整条时间轴的起点",
    "example": "2026-09-01"
   },
   {
    "key": "rangeEnd",
    "type": "date",
    "required": true,
    "note": "整条时间轴的终点",
    "example": "2026-12-20"
   },
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "label 最多 3 字；detail 是点中时左下角，不给就写「{label} M 月 D 日到 M 月 D 日」",
    "example": [
     {
      "label": "数学",
      "start": "2026-09-01",
      "end": "2026-12-20"
     },
     {
      "label": "英语",
      "start": "2026-09-01",
      "end": "2026-11-09"
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3
     },
     {
      "key": "start",
      "type": "date",
      "required": true
     },
     {
      "key": "end",
      "type": "date",
      "required": true
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   },
   {
    "key": "focus",
    "type": "number",
    "required": false,
    "note": "默认变黑的那一行序号，默认 0",
    "example": 1
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.12",
  "name": "日程块",
  "tier": 2,
  "use": "今天几段占用的时间放在一根时间轴上，提醒最要紧的那段。例：工作里今天四个会；学习里今天的课表；健康里今天三次用药和一次复诊；兴趣里一天的音乐节演出时刻。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "一行，比如「今天四个会」，数字要和 items 个数对上"
  },
  "fields": [
   {
    "key": "dayStart",
    "type": "number",
    "required": true,
    "note": "时间轴最上面的整点（0 到 23）；时间轴固定 9 个小时",
    "example": 9
   },
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 5,
    "min": 1,
    "note": "都要落在 dayStart 起 9 小时内、互不重叠；label 最多 4 字；detail 是点中时左下角，比如要带什",
    "example": [
     {
      "label": "周会",
      "start": "09:00",
      "end": "10:00"
     },
     {
      "label": "客户",
      "start": "14:00",
      "end": "15:30",
      "detail": "客户 14:00，带上合同"
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 4
     },
     {
      "key": "start",
      "type": "time",
      "required": true
     },
     {
      "key": "end",
      "type": "time",
      "required": true
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   },
   {
    "key": "focus",
    "type": "number",
    "required": true,
    "note": "默认变黑的那一段序号（最要紧的）",
    "example": 1
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.13",
  "name": "堆叠柱",
  "tier": 2,
  "use": "每天的总量分成几类叠起来，看哪天最多、多在哪一类。例：生活里屏幕时间按短视频、聊天、其他分；学习里每天各科时长；健康里每天三类运动分钟；理财里每天几类支出。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说最突出那天（「周六刷了 / 6 个半小时」）"
  },
  "fields": [
   {
    "key": "categories",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "note": "从上往下的类名，第一类是黑色（最要紧的），下面两类浅灰；也是图例",
    "example": [
     "短视频",
     "聊天",
     "其他"
    ],
    "item": "text",
    "itemMax": 3
   },
   {
    "key": "days",
    "type": "list",
    "required": true,
    "max": 7,
    "min": 5,
    "note": "按时间排；label 是柱下小字（「六」），values 和 categories 一一对应",
    "example": [
     {
      "label": "一",
      "values": [
       2.1,
       0.8,
       0.6
      ]
     },
     {
      "label": "二",
      "values": [
       1.9,
       0.7,
       0.9
      ]
     },
     {
      "label": "三",
      "values": [
       2.4,
       0.5,
       0.7
      ]
     },
     {
      "label": "四",
      "values": [
       2,
       0.9,
       0.4
      ]
     },
     {
      "label": "五",
      "values": [
       2.6,
       0.6,
       0.5
      ]
     },
     {
      "label": "六",
      "values": [
       3.6,
       1.2,
       1.7
      ]
     },
     {
      "label": "日",
      "values": [
       3.1,
       1,
       1.2
      ]
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 2
     },
     {
      "key": "values",
      "type": "list",
      "required": true,
      "max": 3,
      "min": 2,
      "item": "number"
     }
    ]
   },
   {
    "key": "unit",
    "type": "enum",
    "required": true,
    "values": [
     "hours",
     "integer",
     "money"
    ],
    "note": "点中时左下角怎么写总量",
    "example": "hours"
   },
   {
    "key": "highlight",
    "type": "number",
    "required": true,
    "of": "days",
    "note": "默认把第一类顶端标红的那一天序号（从 0 数）",
    "example": 5
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.3.17",
  "name": "区间带",
  "tier": 2,
  "use": "接下来几天每天一个最低最高，看整体往哪走。例：天气里一周降了 9 度；理财里一周每天的价格高低；健康里一周每天血糖高低；生活里一周每天的通勤时长快慢。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "一行，比如「一周降了 9 度」"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 7,
    "min": 5,
    "note": "按天排，第一天必须是 card.date 那天；label 是下面小字（「六」）",
    "example": [
     {
      "label": "一",
      "low": 4,
      "high": 10
     },
     {
      "label": "二",
      "low": 5,
      "high": 12
     },
     {
      "label": "三",
      "low": 3,
      "high": 9
     },
     {
      "label": "四",
      "low": 2,
      "high": 8
     },
     {
      "label": "五",
      "low": 2,
      "high": 8
     },
     {
      "label": "六",
      "low": 11,
      "high": 17
     },
     {
      "label": "日",
      "low": 9,
      "high": 15
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 2
     },
     {
      "key": "low",
      "type": "number",
      "required": true
     },
     {
      "key": "high",
      "type": "number",
      "required": true
     }
    ]
   },
   {
    "key": "unit",
    "type": "text",
    "required": true,
    "max": 1,
    "note": "数后面的单位",
    "example": "°"
   },
   {
    "key": "endLabelText",
    "type": "text",
    "required": false,
    "max": 4,
    "note": "两头标的字由模板写首日中间值和末日中间值；需要别的写法时给"
   }
  ],
  "backgrounds": [
   "blue",
   "black",
   "photo"
  ],
  "defaultBackground": "blue",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.4.1",
  "name": "横条排行",
  "tier": 2,
  "use": "几项东西按大小排，想说哪一项最大、各差多少（行首用小图认出是哪项）。例：这月钱花在哪几类；这周学习时间花在哪几门；几个 App 用了多久；三个城市的房价。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行结论，每行最多 7 字，比如「钱多 / 花在吃上」"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "note": "按 value 从大到小排",
    "item": [
     {
      "key": "icon",
      "type": "image",
      "required": false,
      "note": "22pt 方图认这一项：这一项本身的真实图片（App 图标、商品图），不生成；找不到对得上这一项的就不写，App 画 l"
     },
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 4,
      "note": "这一项叫什么（吃饭、打车、微信）；没有图时 App 画它的头一个字",
      "example": "吃饭"
     },
     {
      "key": "value",
      "type": "number",
      "required": true,
      "note": "这一项的数，决定条长（最大的一项为满格）"
     },
     {
      "key": "valueText",
      "type": "text",
      "required": true,
      "max": 6,
      "note": "行尾显示的数，带单位或货币符号",
      "example": "¥2,680"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "note": "点这一行左下角换成的话",
      "example": "吃饭，比上月多 ¥600"
     }
    ]
   },
   {
    "key": "highlight",
    "type": "number",
    "required": false,
    "note": "默认亮的那一行（从 0 数），也是首屏左下角说的那一项；不给就是第 0 行",
    "example": 0
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.4.2",
  "name": "积分榜",
  "tier": 2,
  "use": "一张名次表里你关心的那一行排第几、和上下差多少。例：联赛积分榜里你支持的队；班级或跑团的打卡榜里你自己；基金同类排名；游戏赛季段位榜。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "一个词或短句（max 6），比如「积分榜」「打卡榜」"
  },
  "fields": [
   {
    "key": "image",
    "type": "image",
    "required": false,
    "note": "做底的真实照片（球场、活动现场），没有就用纯色底",
    "example": "https://…/stadium.jpg"
   },
   {
    "key": "rows",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 3,
    "note": "连续的几行，必须包含 isMe 那一行；离得远就截取它上下各一两行",
    "item": [
     {
      "key": "rank",
      "type": "number",
      "required": true,
      "note": "名次",
      "example": 2
     },
     {
      "key": "name",
      "type": "text",
      "required": true,
      "max": 5,
      "note": "名字",
      "example": "曼城"
     },
     {
      "key": "value",
      "type": "number",
      "required": true,
      "note": "积分/分数，最多 4 位",
      "example": 26
     },
     {
      "key": "isMe",
      "type": "bool",
      "required": true,
      "note": "你/你关心的那一行，全表恰好一行为 true，白底显示"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "note": "点这一行左下角换成的话，说和你那行差几分",
      "example": "利物浦比你多 2 分"
     }
    ]
   }
  ],
  "backgrounds": [
   "photo",
   "white",
   "black"
  ],
  "defaultBackground": "photo",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.4.3",
  "name": "直方图",
  "tier": 2,
  "use": "一群人/一批数的分布，以及你落在哪一段。例：考试成绩你在前 20%；跑半马的完赛用时分布；同岗位工资分布里你的位置；小区房价分布。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行结论，比如「我在 / 前 20%」"
  },
  "fields": [
   {
    "key": "bins",
    "type": "list",
    "required": true,
    "max": 8,
    "min": 5,
    "note": "等宽连续区间，从小到大",
    "item": [
     {
      "key": "low",
      "type": "number",
      "required": true,
      "example": 120
     },
     {
      "key": "high",
      "type": "number",
      "required": true,
      "example": 129
     },
     {
      "key": "count",
      "type": "number",
      "required": true,
      "example": 5
     }
    ]
   },
   {
    "key": "unit",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "区间数值的单位",
    "example": "分"
   },
   {
    "key": "countUnit",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "count 的量词",
    "example": "人"
   },
   {
    "key": "markerBin",
    "type": "number",
    "required": true,
    "note": "你所在的那一段（从 0 数）",
    "example": 6
   },
   {
    "key": "markerText",
    "type": "text",
    "required": true,
    "max": 6,
    "note": "标在那段上方的短字，你和你的数",
    "example": "你 128"
   },
   {
    "key": "markerDetail",
    "type": "text",
    "required": false,
    "max": 14,
    "note": "点你那一段时说的话；不给就用通用格式「低 到 高 单位，几人，有你」",
    "example": "120 到 129 分 5 人，有你"
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.4.4",
  "name": "区间条",
  "tier": 2,
  "use": "一个数现在落在它一段时间高低区间的哪里，可切换长短两个时段。例：股价在一年高低之间的位置；体重在这一年最轻最重之间；油价/机票价在近三月的高低；今天气温在本月区间里。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "第一行是东西的名字（max 6），第二行小字是 ranges[i].caption，随点击切换"
  },
  "fields": [
   {
    "key": "image",
    "type": "image",
    "required": false,
    "note": "做底的真实照片（东西本身），没有就用纯色底"
   },
   {
    "key": "name",
    "type": "text",
    "required": true,
    "max": 6,
    "note": "标题第一行，东西的名字",
    "example": "茅台"
   },
   {
    "key": "current",
    "type": "text",
    "required": true,
    "max": 7,
    "note": "当前值，格式化好的数（大号字），两种时段共用",
    "example": "1,362"
   },
   {
    "key": "ranges",
    "type": "list",
    "required": true,
    "max": 2,
    "min": 2,
    "note": "正好两个时段：先长后短（或先短后长），圆点位置按 (current-low)/(high-low) 算",
    "item": [
     {
      "key": "caption",
      "type": "text",
      "required": true,
      "max": 7,
      "note": "标题第二行",
      "example": "一年里的位置"
     },
     {
      "key": "low",
      "type": "number",
      "required": true,
      "example": 1250
     },
     {
      "key": "high",
      "type": "number",
      "required": true,
      "example": 2050
     },
     {
      "key": "lowText",
      "type": "text",
      "required": true,
      "max": 6,
      "note": "条下左边的字",
      "example": "低 1,250"
     },
     {
      "key": "highText",
      "type": "text",
      "required": true,
      "max": 6,
      "note": "条下右边的字",
      "example": "高 2,050"
     },
     {
      "key": "note",
      "type": "text",
      "required": true,
      "max": 14,
      "note": "这个时段的左下角；第一个的 note 就是首屏 label",
      "example": "离一年最低只差 112"
     }
    ]
   }
  ],
  "backgrounds": [
   "photo",
   "black",
   "blue"
  ],
  "defaultBackground": "photo",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.4.5",
  "name": "哑铃图",
  "tier": 2,
  "use": "几项指标各自从「之前」变到「现在」，一眼看都升了还是都降了。例：体检几项去年和今年；三门课期中和期末；几个账户上月和这月；三项体能测试前后。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行结论，比如「三项 / 都降了」"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "每行一项；两点间距按这一项的变化幅度（百分比）画，空心点是之前，实心点是现在",
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 2,
      "note": "行首名字，30pt 宽",
      "example": "血压"
     },
     {
      "key": "before",
      "type": "number",
      "required": true,
      "example": 138
     },
     {
      "key": "after",
      "type": "number",
      "required": true,
      "example": 121
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "example": "血压 138 降到 121"
     }
    ]
   },
   {
    "key": "beforeLabel",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "图例：之前那个点叫什么",
    "example": "去年"
   },
   {
    "key": "afterLabel",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "图例：现在那个点叫什么",
    "example": "今年"
   },
   {
    "key": "highlight",
    "type": "number",
    "required": false,
    "note": "变化最值得说的那一项（从 0 数），它的实心点用红",
    "example": 0
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.4.6",
  "name": "左右对称条",
  "tier": 2,
  "use": "两组同单位的数逐行对着比（左一组右一组），看哪一行哪边超了。例：每月花和赚；两支球队的几项数据；每周睡眠和屏幕时间（都按小时）；两人各月的跑量。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行结论，比如「十月 / 花超了」"
  },
  "fields": [
   {
    "key": "leftLabel",
    "type": "text",
    "required": true,
    "max": 3,
    "note": "左边一组叫什么（小字表头）",
    "example": "花"
   },
   {
    "key": "rightLabel",
    "type": "text",
    "required": true,
    "max": 3,
    "note": "右边一组叫什么",
    "example": "赚"
   },
   {
    "key": "rows",
    "type": "list",
    "required": true,
    "max": 5,
    "min": 3,
    "note": "条长都按全卡最大值算",
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3,
      "note": "中间的行名，28pt 宽",
      "example": "10月"
     },
     {
      "key": "left",
      "type": "number",
      "required": true,
      "example": 9800
     },
     {
      "key": "right",
      "type": "number",
      "required": true,
      "example": 8000
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "example": "10 月花 9,800，赚 8,000"
     }
    ]
   },
   {
    "key": "highlight",
    "type": "number",
    "required": false,
    "note": "最值得说的那一行（从 0 数），它的左/右条用红",
    "example": 3
   }
  ],
  "backgrounds": [
   "black",
   "white"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.4.7",
  "name": "漏斗",
  "tier": 2,
  "use": "一件事分几步，每一步剩下多少。例：投简历到拿 offer；报名到完赛；加购到下单；背单词从学过到真记住。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行结论，比如「40 份 / 换来 1 个」"
  },
  "fields": [
   {
    "key": "stages",
    "type": "list",
    "required": true,
    "max": 5,
    "min": 3,
    "note": "从第一步到最后一步，数一路不增；条宽按 value 比例，最窄也能放下数字",
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3,
      "note": "右边的步骤名，34pt 宽（英文最多 5 个字母）",
      "example": "面试"
     },
     {
      "key": "value",
      "type": "number",
      "required": true,
      "note": "这一步的数，最多 4 位，写在条里",
      "example": 6
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "example": "6 场面试，拿到 1 个"
     }
    ]
   },
   {
    "key": "highlight",
    "type": "number",
    "required": false,
    "note": "要强调的那一步（从 0 数），默认最后一步",
    "example": 3
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.5.1",
  "name": "环图",
  "tier": 2,
  "use": "一个总数分成几块各占多少，点哪块看哪块的数。例：资产放在基金股票存款；一天时间花在睡觉工作通勤；这月的热量来自哪几类；一个项目工时分在几个人。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说这是什么的总数，每行最多 7 字，比如「钱都 / 放在哪」；大数 totalText 在环里"
  },
  "fields": [
   {
    "key": "totalText",
    "type": "text",
    "required": true,
    "max": 7,
    "note": "大数（总数），可带货币符号和单位",
    "example": "¥18.6万"
   },
   {
    "key": "segments",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "从大到小；颜色按顺序固定：黑、蓝、灰、红；图例只列前 3 块，第 4 块一般是「其他」",
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3,
      "example": "基金"
     },
     {
      "key": "share",
      "type": "percent",
      "required": true,
      "note": "占比，加起来 100"
     },
     {
      "key": "valueText",
      "type": "text",
      "required": true,
      "max": 7,
      "note": "点它时大数换成的数",
      "example": "¥8.4万"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "example": "基金占得最多"
     }
    ]
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.5.2",
  "name": "堆叠条",
  "tier": 2,
  "use": "一段时间按先后分成几种状态（最多三档高低 + 一个特别的点），拖着看某一刻在哪种状态。例：昨晚的浅睡深睡和醒；一天里专注、一般、走神的时段；一场比赛的控球；一次长跑的心率区间。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「昨晚 / 深睡 1h40」"
  },
  "fields": [
   {
    "key": "start",
    "type": "time",
    "required": true,
    "note": "条最左边的时刻",
    "example": "23:10"
   },
   {
    "key": "end",
    "type": "time",
    "required": true,
    "note": "条最右边的时刻",
    "example": "7:05"
   },
   {
    "key": "segments",
    "type": "list",
    "required": true,
    "max": 40,
    "min": 5,
    "note": "按时间先后首尾相接，加起来等于 start 到 end",
    "item": [
     {
      "key": "level",
      "type": "enum",
      "required": true,
      "values": [
       "low",
       "mid",
       "high",
       "mark"
      ],
      "note": "low 最高最淡，high 最矮最亮；mark 是特别的那一刻，画成一根红竖线"
     },
     {
      "key": "minutes",
      "type": "duration",
      "required": true,
      "note": "这一段多长（分钟）"
     }
    ]
   },
   {
    "key": "levelNames",
    "type": "object",
    "required": true,
    "note": "low/mid/high 三档各叫什么，每个最多 4 字，拖到时显示",
    "example": {
     "low": "浅睡",
     "mid": "快速眼动",
     "high": "深睡"
    },
    "fields": [
     {
      "key": "low",
      "type": "text",
      "required": true
     },
     {
      "key": "mid",
      "type": "text",
      "required": true
     },
     {
      "key": "high",
      "type": "text",
      "required": true
     }
    ]
   },
   {
    "key": "markName",
    "type": "text",
    "required": false,
    "max": 8,
    "note": "拖到 mark 时显示的话（时刻后面）",
    "example": "醒了 6 分钟"
   }
  ],
  "backgrounds": [
   "blue",
   "black"
  ],
  "defaultBackground": "blue",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.5.3",
  "name": "百格图",
  "tier": 2,
  "use": "把一个整体换算成 100 份，说其中几份是什么。例：每 100 块收入存下几块；100 个人里几个会；这月 100 小时里几小时在学习；一百道题错了几道。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "第一行是整体（max 6，比如「一百块」），第二行小字是当前那组的 heading，点击会换"
  },
  "fields": [
   {
    "key": "whole",
    "type": "text",
    "required": true,
    "max": 6,
    "note": "标题第一行，整体是什么",
    "example": "一百块"
   },
   {
    "key": "groups",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "第 0 组是要说的那组，从第一格起连着填",
    "item": [
     {
      "key": "count",
      "type": "number",
      "required": true,
      "note": "占几格，所有组加起来正好 100"
     },
     {
      "key": "heading",
      "type": "text",
      "required": true,
      "max": 7,
      "note": "选中这组时标题第二行",
      "example": "存下 23 块"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "note": "选中这组时的左下角；第 0 组的就是首屏 label",
      "example": "比上月多存 5 块"
     }
    ]
   }
  ],
  "backgrounds": [
   "red",
   "black",
   "blue"
  ],
  "defaultBackground": "red",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.5.4",
  "name": "矩形树图",
  "tier": 2,
  "use": "几项各占多大（面积）、各自今天涨跌（颜色）。例：持仓各股今天涨跌；几个板块的行情；预算各项超支或省下；几个项目各自进度落后还是超前。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「持仓 / 今天」"
  },
  "fields": [
   {
    "key": "tiles",
    "type": "list",
    "required": true,
    "max": 6,
    "min": 3,
    "note": "从大到小；第 6 块起合并成「其他」。块的位置由程序按 share 排（样张里是写死的 6 块布局）",
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 2,
      "note": "块上的名字（小块里也要放得下）",
      "example": "腾讯"
     },
     {
      "key": "share",
      "type": "percent",
      "required": true,
      "note": "面积占比，加起来 100"
     },
     {
      "key": "change",
      "type": "percent",
      "required": true,
      "note": "涨跌或好坏，带正负；决定颜色深浅"
     },
     {
      "key": "changeText",
      "type": "text",
      "required": false,
      "max": 6,
      "note": "块上的小字，面积小于 15% 的块不显示",
      "example": "+2.1%"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "example": "腾讯占 34%，涨 2.1%"
     }
    ]
   }
  ],
  "backgrounds": [
   "black"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.5.5",
  "name": "树状图",
  "tier": 2,
  "use": "一个小的上下级结构，说你（或某一项）在哪、归谁。例：组织架构改了向谁汇报；家谱里你和某位长辈的关系；课程里一章下面的两节；一个文件夹里的几个子目录。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「设计组 / 归谁管」"
  },
  "fields": [
   {
    "key": "root",
    "type": "object",
    "required": true,
    "note": "最上面那个节点 {label max 4, detail max 14}",
    "example": {
     "label": "Lisa",
     "detail": "Lisa 管三个组，22 个人"
    },
    "fields": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 4
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14
     }
    ]
   },
   {
    "key": "children",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "note": "第二层，从左到右",
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3,
      "example": "设计"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "example": "设计组，就你和小周"
     }
    ]
   },
   {
    "key": "expand",
    "type": "number",
    "required": false,
    "note": "哪个第二层节点往下展开（从 0 数），默认中间那个",
    "example": 1
   },
   {
    "key": "grandchildren",
    "type": "list",
    "required": false,
    "max": 2,
    "min": 0,
    "note": "expand 那个节点下的第三层",
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3,
      "example": "你"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "example": "你还在设计组，上面换成 Lisa"
     },
     {
      "key": "highlight",
      "type": "bool",
      "required": false,
      "note": "要说的那个节点，最多一个"
     }
    ]
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.5.6",
  "name": "对阵图",
  "tier": 2,
  "use": "四方两两淘汰到最后一组对决，说现在打到哪、比分多少。例：季后赛半区；电竞淘汰赛；公司内部比赛；投票选出的两两 PK。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「西部决赛 / 湖人领先」"
  },
  "fields": [
   {
    "key": "semis",
    "type": "list",
    "required": true,
    "max": 2,
    "min": 2,
    "note": "第一轮两组",
    "item": [
     {
      "key": "top",
      "type": "text",
      "required": true,
      "max": 2,
      "note": "上面那一方（中文 2 字或英文缩写 3 字母）",
      "example": "湖人"
     },
     {
      "key": "bottom",
      "type": "text",
      "required": true,
      "max": 2,
      "example": "掘金"
     },
     {
      "key": "winner",
      "type": "enum",
      "required": true,
      "values": [
       "top",
       "bottom"
      ],
      "note": "赢的那方进下一轮，输的变淡"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "example": "湖人 4 比 1 淘汰掘金"
     }
    ]
   },
   {
    "key": "finalistDetails",
    "type": "list",
    "required": true,
    "max": 2,
    "min": 2,
    "note": "进决赛两方各自点开时说的话（max 14），顺序同 semis",
    "example": [
     "湖人赢了 1、3、5 场",
     "勇士赢了 2、4 场"
    ],
    "item": "text"
   },
   {
    "key": "score",
    "type": "text",
    "required": true,
    "max": 5,
    "note": "决赛/当前对决的比分，写在红胶囊里",
    "example": "3 : 2"
   },
   {
    "key": "scoreDetail",
    "type": "text",
    "required": true,
    "max": 14,
    "note": "点比分时说的话",
    "example": "再赢一场就进总决赛"
   }
  ],
  "backgrounds": [
   "black",
   "white"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.6.1",
  "name": "关系图",
  "tier": 2,
  "use": "一个中心人物/东西和周围几个之间的关系，说其中哪条关系有变化。例：剧集里主角和几个人；公司里你和几个合作方；一本书里的人物；几个朋友之间谁和谁熟。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「繁花 / 谁和谁」"
  },
  "fields": [
   {
    "key": "center",
    "type": "object",
    "required": true,
    "note": "中心节点 {name max 3, detail max 14}",
    "example": {
     "name": "阿宝",
     "detail": "阿宝和四个人都有往来"
    },
    "fields": [
     {
      "key": "name",
      "type": "text",
      "required": true,
      "max": 3
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14
     }
    ]
   },
   {
    "key": "nodes",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 3,
    "note": "围着中心的人，位置固定：左上、右上、左下、右下",
    "item": [
     {
      "key": "key",
      "type": "text",
      "required": true,
      "note": "短 id"
     },
     {
      "key": "name",
      "type": "text",
      "required": true,
      "max": 3,
      "example": "汪小姐"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "note": "点他时说他和中心什么关系",
      "example": "汪小姐跟阿宝做外贸"
     }
    ]
   },
   {
    "key": "links",
    "type": "list",
    "required": true,
    "max": 7,
    "min": 3,
    "note": "连线",
    "item": [
     {
      "key": "from",
      "type": "text",
      "required": true,
      "note": "节点 key，中心用 center"
     },
     {
      "key": "to",
      "type": "text",
      "required": true
     },
     {
      "key": "hot",
      "type": "bool",
      "required": false,
      "note": "要说的那条关系，最多一条，画红"
     }
    ]
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.6.2",
  "name": "因果链",
  "tier": 2,
  "use": "三步前因后果，常常还会绕回来成一个循环，说为什么现在要做/别做某事。例：下午咖啡→睡不着→白天困；熬夜刷手机→起晚→没吃早饭；加息→房贷涨→少花钱；不拉伸→小腿紧→跑步受伤。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行说起因，比如「下午那杯 / 咖啡」"
  },
  "fields": [
   {
    "key": "steps",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 3,
    "note": "正好三环，第 0 环是起因",
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 4,
      "note": "圈里的字（直径 42pt，最多两行各 4 字也不行，只一行）",
      "example": "睡不着"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "note": "点这一环时说为什么",
      "example": "昨晚一点半才睡着"
     }
    ]
   },
   {
    "key": "loop",
    "type": "bool",
    "required": false,
    "note": "是否画从最后一环回到第一环的虚线箭头（成循环）；默认 true",
    "example": true
   }
  ],
  "backgrounds": [
   "black",
   "blue"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.6.4",
  "name": "维恩图",
  "tier": 2,
  "use": "两组东西有几样相同，说共同的部分。例：你和朋友的共同爱好；两门课重叠的考点；两家店都有的菜；两个歌单重合的歌。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行说共同的部分，比如「你们都爱 / 爬山和咖啡」"
  },
  "fields": [
   {
    "key": "leftName",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "左圈名字",
    "example": "你"
   },
   {
    "key": "rightName",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "右圈名字",
    "example": "小周"
   },
   {
    "key": "bothCount",
    "type": "number",
    "required": true,
    "note": "中间重叠部分有几样（写在红块里，最多 2 位）",
    "example": 3
   },
   {
    "key": "leftDetail",
    "type": "text",
    "required": true,
    "max": 14,
    "note": "点左圈时说的话（只左边有的）",
    "example": "你还爱看展、跑步"
   },
   {
    "key": "rightDetail",
    "type": "text",
    "required": true,
    "max": 14,
    "note": "点右圈时说的话",
    "example": "小周还爱露营、做饭"
   },
   {
    "key": "bothDetail",
    "type": "text",
    "required": true,
    "max": 14,
    "note": "点中间时说的话（共同的）",
    "example": "爬山、咖啡、老电影"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.7.1",
  "name": "表格",
  "tier": 2,
  "use": "一个几列乘几行的小格表（每格一个字），说其中某一列/某几格。例：一周课表里某天的课；一周排班里哪天谁值班；健身计划一周练哪个部位；几天的值日表。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「周一 / 三节课」"
  },
  "fields": [
   {
    "key": "columns",
    "type": "list",
    "required": true,
    "max": 5,
    "min": 3,
    "note": "列头，每个 1 字（比如星期几）",
    "example": [
     "一",
     "二",
     "三",
     "四",
     "五"
    ],
    "item": "text"
   },
   {
    "key": "rows",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "note": "从上到下，比如第一、二、三节",
    "item": [
     {
      "key": "cells",
      "type": "list",
      "required": true,
      "note": "和 columns 一样长",
      "item": [
       {
        "key": "glyph",
        "type": "text",
        "required": false,
        "max": 1,
        "note": "格里的字，空格写空串"
       },
       {
        "key": "detail",
        "type": "text",
        "required": false,
        "max": 14,
        "note": "点这格时说的话",
        "example": "化学 8:00，302 教室"
       }
      ]
     }
    ]
   },
   {
    "key": "highlightColumn",
    "type": "number",
    "required": true,
    "note": "要说的那一列（从 0 数），列头标红、格子标深；必须和 date 对得上",
    "example": 0
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.7.2",
  "name": "日历热力图",
  "tier": 2,
  "use": "最近几个月每天做了多少（颜色深浅），说坚持了多少天或哪段断了。例：今年运动了多少天；每天背单词的数量；每天写代码的时长；每天喝水够不够。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「今年 / 运动了 142 天」"
  },
  "fields": [
   {
    "key": "days",
    "type": "list",
    "required": true,
    "max": 175,
    "min": 28,
    "note": "最近 25 周（含今天）每天一条，缺的天当 0；按 value 分四档深浅（0、低、中、高）",
    "item": [
     {
      "key": "date",
      "type": "date",
      "required": true
     },
     {
      "key": "value",
      "type": "number",
      "required": true,
      "note": "这天的量，0 是没做"
     }
    ]
   },
   {
    "key": "unit",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "value 的单位，拖时说「几月几日，做了 N 单位」",
    "example": "分钟"
   },
   {
    "key": "verb",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "拖时说的动词（「练了」「背了」）；0 时说「没」+ 动词第一个字",
    "example": "练了"
   },
   {
    "key": "caption",
    "type": "text",
    "required": false,
    "max": 12,
    "note": "图下一行说明颜色",
    "example": "颜色越亮，那天练得越久"
   }
  ],
  "backgrounds": [
   "black",
   "blue",
   "white"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.7.3",
  "name": "打卡格",
  "tier": 2,
  "use": "一个每天做不做的习惯，连着几天了、今天打没打，点一下就打卡。例：早起；吃药；背单词；不喝奶茶。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "上面一行小字（kicker）+ 一个大数（连续天数）+ 单位"
  },
  "fields": [
   {
    "key": "kicker",
    "type": "text",
    "required": true,
    "max": 5,
    "note": "大数上面的小字",
    "example": "早起连着"
   },
   {
    "key": "streak",
    "type": "number",
    "required": true,
    "note": "到昨天为止连着几天，打卡后 +1",
    "example": 21
   },
   {
    "key": "unit",
    "type": "text",
    "required": true,
    "max": 1,
    "note": "大数单位",
    "example": "天"
   },
   {
    "key": "history",
    "type": "list",
    "required": true,
    "max": 20,
    "min": 20,
    "note": "今天之前的 20 天，按时间从早到晚，true 做了、false 没做（灰掉）",
    "item": "bool"
   },
   {
    "key": "doneToday",
    "type": "bool",
    "required": true,
    "note": "今天是否已打卡",
    "example": false
   },
   {
    "key": "pendingLabel",
    "type": "text",
    "required": true,
    "max": 8,
    "note": "今天还没打时的左下角",
    "example": "今天还没打"
   },
   {
    "key": "doneLabel",
    "type": "text",
    "required": true,
    "max": 8,
    "note": "打卡后的左下角",
    "example": "今天打过了"
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "blue"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": true,
   "buttons": []
  }
 },
 {
  "id": "1.7.4",
  "name": "散点",
  "tier": 2,
  "use": "两个量之间有关系（一个多另一个就少/多），说你今天在关系的哪一边。例：喝几杯咖啡和睡几小时；每周跑量和体重；刷手机时长和入睡时间；学习时长和小测分数。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行说出关系，比如「喝三杯 / 就睡不好」"
  },
  "fields": [
   {
    "key": "points",
    "type": "list",
    "required": true,
    "max": 30,
    "min": 8,
    "note": "每个点是一天/一次；x 是整数时程序会左右错开避免重叠",
    "item": [
     {
      "key": "x",
      "type": "number",
      "required": true,
      "note": "横轴的量"
     },
     {
      "key": "y",
      "type": "number",
      "required": true,
      "note": "竖轴的量"
     },
     {
      "key": "highlight",
      "type": "bool",
      "required": false,
      "note": "落在要警惕那一侧的点，画红"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "note": "点它时说的话",
      "example": "3 杯，睡了 5.6 小时"
     }
    ]
   },
   {
    "key": "trend",
    "type": "bool",
    "required": false,
    "note": "是否画一条虚线趋势线；默认 true",
    "example": true
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.7.5",
  "name": "四象限",
  "tier": 2,
  "use": "几件事按两个维度打分放进四格，说该先做/先选哪个。例：这周待办的急和重要；几个想买的东西的价格和需要程度；几门课的难度和分值；几个副业的投入和回报。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「这周 / 先做哪件」"
  },
  "fields": [
   {
    "key": "cornerLabel",
    "type": "text",
    "required": true,
    "max": 4,
    "note": "右上角象限的名字（红字）",
    "example": "急又重要"
   },
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 7,
    "min": 3,
    "note": "点上不写字，靠点开看",
    "item": [
     {
      "key": "x",
      "type": "number",
      "required": true,
      "note": "横轴 0–1，越右越「急」（右上象限那一维）"
     },
     {
      "key": "y",
      "type": "number",
      "required": true,
      "note": "竖轴 0–1，越上越「重要」"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "note": "点上去才说是哪件事",
      "example": "季度报告，周一要交"
     },
     {
      "key": "highlight",
      "type": "bool",
      "required": false,
      "note": "要先做的那件，最多一个，画大红点"
     }
    ]
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.7.7",
  "name": "热力地图",
  "tier": 2,
  "use": "一座城（或一片地方）几个区各自的数，按大致方位排成小格，说哪个区最高/最低。例：各区一居房租；各区今天空气质量；各区的人流；各省的降雨。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「哪个区 / 房租最低」"
  },
  "fields": [
   {
    "key": "cells",
    "type": "list",
    "required": true,
    "max": 12,
    "min": 6,
    "note": "3 列 × 4 行网格里按大致方位摆，空位留空",
    "item": [
     {
      "key": "row",
      "type": "number",
      "required": true,
      "note": "0–3，北在上"
     },
     {
      "key": "col",
      "type": "number",
      "required": true,
      "note": "0–2，西在左"
     },
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3,
      "note": "格里的地名（格宽 42pt）",
      "example": "静安"
     },
     {
      "key": "value",
      "type": "number",
      "required": true,
      "note": "决定深浅，越大越深"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "example": "静安一居 7,800 一个月"
     },
     {
      "key": "highlight",
      "type": "bool",
      "required": false,
      "note": "要说的那一格（最高或最低），恰好一个，红底"
     }
    ]
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.7.9",
  "name": "24 小时钟面",
  "tier": 2,
  "use": "一天里一段从几点到几点（会跨过午夜），和一段时间的平均对比。例：昨晚几点睡几点醒；店铺营业时间和你常去的时段；每天屏幕时间最长的那段；轮班的上下班。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，随点击在两个视图之间切换，写在 views[i].title"
  },
  "fields": [
   {
    "key": "startLabel",
    "type": "text",
    "required": true,
    "max": 1,
    "note": "开始时刻后面的小字",
    "example": "睡"
   },
   {
    "key": "endLabel",
    "type": "text",
    "required": true,
    "max": 1,
    "note": "结束时刻后面的小字",
    "example": "醒"
   },
   {
    "key": "views",
    "type": "list",
    "required": true,
    "max": 2,
    "min": 2,
    "note": "正好两个：第 0 个是这一次，第 1 个是平均或对比",
    "item": [
     {
      "key": "title",
      "type": "text",
      "required": true,
      "max": 14,
      "note": "两行标题，用 \\n 分，每行 max 7",
      "example": "昨晚\n睡了 7.5 小时"
     },
     {
      "key": "start",
      "type": "time",
      "required": true,
      "example": "23:40"
     },
     {
      "key": "end",
      "type": "time",
      "required": true,
      "example": "7:10"
     },
     {
      "key": "note",
      "type": "text",
      "required": true,
      "max": 14,
      "note": "这个视图的左下角；第 0 个就是首屏 label",
      "example": "比平时早睡 45 分钟"
     }
    ]
   }
  ],
  "backgrounds": [
   "black",
   "blue"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "1.7.10",
  "name": "周期环",
  "tier": 2,
  "use": "一个会循环的周期，今天在第几天，下一个阶段还有几天。例：经期；轮班（几天白班几天夜班）；植物浇水/换滤芯周期；信用卡账单日到还款日。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "一行或两行，比如「还有 9 天」"
  },
  "fields": [
   {
    "key": "length",
    "type": "number",
    "required": true,
    "note": "一个周期几天",
    "example": 28
   },
   {
    "key": "today",
    "type": "number",
    "required": true,
    "note": "今天是第几天（从 1 数），黑点和环心大字",
    "example": 19
   },
   {
    "key": "todayDetail",
    "type": "text",
    "required": false,
    "max": 14,
    "note": "点黑点时说的话；不给就说「今天是第 N 天」",
    "example": "今天是第 19 天"
   },
   {
    "key": "phases",
    "type": "list",
    "required": true,
    "max": 2,
    "min": 1,
    "note": "环上着色的段，其余是灰；日期要和 date 推得上",
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3,
      "note": "图例名字",
      "example": "排卵期"
     },
     {
      "key": "startDay",
      "type": "number",
      "required": true,
      "note": "从第几天开始（从 1 数）"
     },
     {
      "key": "endDay",
      "type": "number",
      "required": true
     },
     {
      "key": "tone",
      "type": "enum",
      "required": true,
      "values": [
       "red",
       "blue"
      ],
      "note": "red 最多一段"
     },
     {
      "key": "detail",
      "type": "text",
      "required": true,
      "max": 14,
      "example": "排卵期 11 月 1 日到 4 日"
     }
    ]
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "2.1.1",
  "name": "一句大字",
  "tier": 2,
  "use": "一件要记住的事，用一句很短的话大字说出来，常带一个期限。比如：周五交方案（工作）、明早空腹抽血（健康）、周日给妈妈过生日（家人）、周三前还书（学习）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.text 就是这句话，1 到 2 行、每行最多 4 字（34pt 粗字，实测第二行 4 字到边）；不用 lead。"
  },
  "fields": [
   {
    "key": "dueAt",
    "type": "datetime",
    "required": false,
    "note": "这件事的截止或发生时间；有它才放提醒按钮",
    "example": "2026-11-13T18:00"
   },
   {
    "key": "remindAt",
    "type": "datetime",
    "required": false,
    "note": "点「提醒我」后哪一刻提醒；不给就是 dueAt 前一晚 20:00",
    "example": "2026-11-12T20:00"
   },
   {
    "key": "doneLabel",
    "type": "text",
    "required": false,
    "max": 12,
    "note": "点过右下角按钮后，左下角换成的这句；不给就用按钮的完成态文字",
    "example": "周四晚 8 点提醒你"
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "blue",
   "red",
   "photo"
  ],
  "defaultBackground": "red",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": true,
   "buttons": [
    {
     "action": "remind",
     "text": "提醒我"
    },
    {
     "action": "open",
     "text": "去办"
    }
   ]
  }
 },
 {
  "id": "2.1.2",
  "name": "一个大数",
  "tier": 2,
  "use": "一个数自己就是消息：一个分数、一个钟点或一个号码，下面一行小字说它意味着什么。比如：四级 562 分（学习）、明早 07:35 的航班（出行）、取件码 3-2-0918（生活）、今天静息心率 52（健康）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.lead 是上面一行小字（最多 8 字，比如「四级」「明早的航班」「快递到了」）；title.text 就是 data.value，原样写。"
  },
  "fields": [
   {
    "key": "kind",
    "type": "enum",
    "required": true,
    "values": [
     "score",
     "clock",
     "code"
    ],
    "note": "这个数是哪一类，决定字体和排法：score 普通大数（最多 4 位），clock 钟点 HH:MM，code 号码（数字",
    "example": "score"
   },
   {
    "key": "value",
    "type": "text",
    "required": true,
    "max": 8,
    "note": "那个数本身，和 title.text 一样",
    "example": "562"
   },
   {
    "key": "subline",
    "type": "text",
    "required": false,
    "max": 13,
    "note": "大数下面一行，说这个数的意思或在哪（过线多少、哪个航站楼、哪个驿站）",
    "example": "过线 137 分"
   },
   {
    "key": "breakdown",
    "type": "list",
    "required": false,
    "max": 4,
    "min": 2,
    "note": "只用于 kind=score：点卡片翻过去看的分项",
    "example": [
     {
      "label": "听力",
      "value": 186
     },
     {
      "label": "阅读",
      "value": 201
     }
    ],
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 5
     },
     {
      "key": "value",
      "type": "number",
      "required": true
     }
    ]
   },
   {
    "key": "doneLabel",
    "type": "text",
    "required": false,
    "max": 12,
    "note": "点过右下角按钮后，左下角换成的这句；不给就用按钮的完成态文字",
    "example": "在航司 App 里值机选座"
   },
   {
    "key": "openUrl",
    "type": "url",
    "required": false,
    "note": "kind=clock 放「值机」或「打开」按钮时交给哪个 App",
    "example": "ctrip://checkin?flight=MU5101"
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "blue",
   "red",
   "photo"
  ],
  "defaultBackground": "black",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": true,
   "buttons": [
    {
     "action": "checkin",
     "text": "值机"
    },
    {
     "action": "open",
     "text": "打开"
    },
    {
     "action": "record",
     "text": "取到了"
    },
    {
     "action": "remind",
     "text": "提醒我"
    }
   ]
  }
 },
 {
  "id": "2.1.4",
  "name": "一句引语",
  "tier": 2,
  "use": "一句别人说过、写过的话，句子本身就是内容，点开看出处。比如：他上周划的一句书摘（阅读）、一句歌词（音乐）、教练的一句话（运动）、一条投资格言（理财）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说这句话是谁的、为什么今天看，每行最多 7 字；那句话本身写在 data.quote"
  },
  "fields": [
   {
    "key": "quote",
    "type": "text",
    "required": true,
    "max": 24,
    "note": "那句话本身，用 \\n 分成 1 到 2 行，每行最多 8 字（含标点）",
    "example": "慢慢来\n比较快"
   },
   {
    "key": "source",
    "type": "text",
    "required": true,
    "max": 13,
    "note": "出处：谁、哪篇",
    "example": "苏轼《临江仙·送钱穆父》"
   },
   {
    "key": "sourceNote",
    "type": "text",
    "required": false,
    "max": 13,
    "note": "出处下面一行：哪年写的、什么背景",
    "example": "写于 1091 年，送老朋友远行"
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "blue",
   "red",
   "photo"
  ],
  "defaultBackground": "blue",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "2.1.6",
  "name": "分格数字",
  "tier": 2,
  "use": "离一个确定的日子还有多久，天数大字、时分秒在走，翻面看那天的安排。比如：离考研 43 天（学习）、离出发去东京（旅行）、离半马比赛（运动）、离房贷利率重定价（理财）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.lead 写「离××」（最多 8 字）；大数字是天数，App 按 targetAt 和卡片 date 算，title.text 写同一个数或留空。"
  },
  "fields": [
   {
    "key": "targetAt",
    "type": "datetime",
    "required": true,
    "note": "那一刻（日期加几点），倒数和翻面都用它",
    "example": "2026-12-20T08:30"
   },
   {
    "key": "startAt",
    "type": "datetime",
    "required": false,
    "note": "从哪天开始算，用来画进度条；不给就不画",
    "example": "2026-03-01"
   },
   {
    "key": "dateText",
    "type": "text",
    "required": false,
    "max": 8,
    "note": "天数下面左边那行，不给就由 targetAt 生成「12 月 20 日」",
    "example": "12 月 20 日"
   },
   {
    "key": "backTitle",
    "type": "text",
    "required": true,
    "max": 8,
    "note": "翻面的小标题",
    "example": "考试那天"
   },
   {
    "key": "backNote",
    "type": "text",
    "required": false,
    "max": 13,
    "note": "翻面最下一行：星期几、记在哪",
    "example": "周日上午，记在你的日历里"
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "blue",
   "red",
   "photo"
  ],
  "defaultBackground": "black",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "2.1.8",
  "name": "优惠券",
  "tier": 2,
  "use": "一张有面额、有门槛、会过期的券，倒数在走，点「去用」翻出码给人扫。比如：火锅店满 200 减 30（吃）、打车券（出行）、健身房体验课兑换码（运动）、书店 8 折券（阅读）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.lead 写「哪家的券，门槛」（这一张最多 12 字）；title.text 是面额，带货币符号，数字最多 3 位。"
  },
  "fields": [
   {
    "key": "amount",
    "type": "money",
    "required": true,
    "note": "面额，和 title.text 一样",
    "example": {
     "value": 30,
     "currency": "CNY"
    }
   },
   {
    "key": "expiresAt",
    "type": "datetime",
    "required": true,
    "note": "过期时刻，App 倒数「还剩 HH:MM:SS」",
    "example": "2026-11-07T23:59"
   },
   {
    "key": "code",
    "type": "text",
    "required": true,
    "note": "券码，翻面印成条码加数字",
    "example": "8264 1937"
   },
   {
    "key": "codeNote",
    "type": "text",
    "required": false,
    "max": 12,
    "note": "条码上面一行",
    "example": "给店员扫一下"
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "red",
   "photo"
  ],
  "defaultBackground": "white",
  "photoBackground": true,
  "corner": {
   "none": false,
   "sticker": false,
   "buttons": [
    {
     "action": "reveal",
     "text": "去用"
    }
   ]
  }
 },
 {
  "id": "2.2.1",
  "name": "要点",
  "tier": 2,
  "use": "一件事浓缩成 2 到 4 条并列的短句（每条前一个圆点，不编号），点一条看细节。比如：会议三个结论（工作）、一篇长文三点（阅读）、体检报告要注意的三项（健康）、新个税规定改了什么（理财）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.text 2 行、每行最多 7 字（「会议\\n三个结论」）。"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "并列的几条，没有先后",
    "example": [
     {
      "text": "定价改成年付",
      "detail": "下个月起只卖年付"
     },
     {
      "text": "老用户保留月付",
      "detail": "已经订的不变"
     }
    ],
    "item": [
     {
      "key": "text",
      "type": "text",
      "required": true,
      "max": 10
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14,
      "note": "点这条时左下角那句"
     }
    ]
   },
   {
    "key": "highlight",
    "type": "number",
    "required": false,
    "note": "哪一条跟他有关，圆点标红（从 0 起）",
    "example": 0
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "blue",
   "photo"
  ],
  "defaultBackground": "white",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "2.2.2",
  "name": "关键词标签",
  "tier": 2,
  "use": "一组并列的短词，点一个看一句解释。比如：一章书的关键概念（学习）、这周新闻里的热词（资讯）、一支基金的几个标签（理财）、一道菜的几味香料（做饭）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.text 2 行、每行最多 7 字（「第三章\\n关键词」）。"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "词胶囊，两两一行",
    "example": [
     {
      "word": "边际成本",
      "explain": "多做一个，成本多多少"
     },
     {
      "word": "沉没成本",
      "explain": "已经花掉、收不回的钱"
     }
    ],
    "item": [
     {
      "key": "word",
      "type": "text",
      "required": true,
      "max": 4
     },
     {
      "key": "explain",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   }
  ],
  "backgrounds": [
   "blue",
   "black",
   "white",
   "photo"
  ],
  "defaultBackground": "blue",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "2.4.1",
  "name": "缩进目录",
  "tier": 2,
  "use": "有层级的目录，小节缩进，标出读到哪。比如：一本书读到 3.2（阅读）、网课第几节（学习）、旅行攻略的几部分（旅行）、一份报告的章节（工作）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.text 2 行、每行最多 7 字（「第三章\\n成本」）。"
  },
  "fields": [
   {
    "key": "sections",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 1,
    "note": "一级条目，每个下面 0 到 1 条小节；总行数（一级加小节）最多 4 行",
    "example": [
     {
      "title": "3.2 边际",
      "children": [
       "边际成本"
      ],
      "current": true,
      "detail": "3.2 还剩 6 页"
     }
    ],
    "item": [
     {
      "key": "title",
      "type": "text",
      "required": true,
      "max": 11
     },
     {
      "key": "children",
      "type": "list",
      "required": true,
      "max": 2,
      "itemMax": 10,
      "item": "text"
     },
     {
      "key": "current",
      "type": "bool",
      "required": false,
      "note": "读到这里，小节前加红点"
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14
     }
    ]
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "blue",
   "photo"
  ],
  "defaultBackground": "white",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "2.5.3",
  "name": "优缺点两列",
  "tier": 2,
  "use": "一个要拿主意的事，左边好处右边坏处，点一条划掉看哪边占上风。比如：换不换工作（职业）、买不买房（理财）、要不要报这个班（学习）、养不养猫（生活）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.text 是那个问题，2 行、每行最多 7 字（「换不换\\n工作」）。"
  },
  "fields": [
   {
    "key": "pros",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 1,
    "itemMax": 5,
    "note": "好处",
    "example": [
     "涨 30%",
     "能带团队"
    ],
    "item": "text"
   },
   {
    "key": "cons",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 1,
    "itemMax": 5,
    "note": "坏处",
    "example": [
     "通勤翻倍",
     "刚落户"
    ],
    "item": "text"
   },
   {
    "key": "proWins",
    "type": "text",
    "required": false,
    "max": 7,
    "note": "好处多时左下角的结论",
    "example": "换的理由多"
   },
   {
    "key": "conWins",
    "type": "text",
    "required": false,
    "max": 7,
    "note": "坏处多时的结论",
    "example": "不换的理由多"
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "blue",
   "photo"
  ],
  "defaultBackground": "white",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "2.5.7",
  "name": "徽章墙",
  "tier": 2,
  "use": "一组成就，拿到的实心、没拿到的灰，刚拿到的那个描红。比如：跑步里程徽章（运动）、连续背单词天数（学习）、存钱小目标（理财）、读书打卡（阅读）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.text 1 到 2 行，每行最多 7 字（「拿到 4 个」）。"
  },
  "fields": [
   {
    "key": "badges",
    "type": "list",
    "required": true,
    "max": 6,
    "min": 3,
    "note": "徽章，三个一行",
    "example": [
     {
      "short": "10K",
      "got": true,
      "detail": "10K：3 月拿到"
     },
     {
      "short": "百",
      "got": true,
      "isNew": true,
      "detail": "百：昨天刚拿到"
     },
     {
      "short": "半马",
      "got": false,
      "detail": "半马：还差 6 公里"
     }
    ],
    "item": [
     {
      "key": "short",
      "type": "text",
      "required": true,
      "max": 2,
      "note": "圆里的字；拉丁字母或数字最多 3 个"
     },
     {
      "key": "got",
      "type": "bool",
      "required": false
     },
     {
      "key": "isNew",
      "type": "bool",
      "required": false,
      "note": "最多一个"
     },
     {
      "key": "detail",
      "type": "text",
      "required": false,
      "max": 14,
      "note": "拿到的写什么时候拿的，没拿的写还差多少"
     },
     {
      "key": "object",
      "type": "text",
      "required": false,
      "note": "这枚徽章用的黏土物件 id（App 里用代码画的物件）；没有就显示短字",
      "example": "shoe"
     }
    ]
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "3.1.1",
  "name": "铺满做底",
  "tier": 1,
  "use": "一张好看的真照片本身就是要说的事，标题压在照片上说一句结论。例：旅行（八坂塔 7 点前没人）、吃（今晚那家店的招牌菜）、户外（明早山顶能看日出）、展览（这周末闭展的那幅画）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行说是什么（地点、东西），下行说今天值得看的那一点。白字压在照片上，照片上下自带暗层。"
  },
  "fields": [
   {
    "key": "image",
    "type": "image",
    "required": true,
    "note": "铺满整张卡的照片，竖构图或主体在中间的最好",
    "example": "https://…/yasaka.jpg"
   },
   {
    "key": "imageFocus",
    "type": "enum",
    "required": false,
    "values": [
     "top",
     "center",
     "bottom"
    ],
    "note": "照片裁切时保留哪一段，默认 center",
    "example": "center"
   },
   {
    "key": "doneLabel",
    "type": "text",
    "required": false,
    "max": 6,
    "note": "按了角上按钮之后左下角换成的话，说交出去的结果",
    "example": "排在周一 6:40"
   }
  ],
  "backgrounds": [
   "photo"
  ],
  "defaultBackground": "photo",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": [
    {
     "action": "save",
     "text": "存到行程"
    },
    {
     "action": "remind",
     "text": "提醒我"
    },
    {
     "action": "navigate",
     "text": "导航"
    },
    {
     "action": "open",
     "text": "打开"
    }
   ]
  }
 },
 {
  "id": "3.1.2",
  "name": "配在一角",
  "tier": 1,
  "use": "一个要跟着做的数（几秒、几次、几组），配一张小图告诉怎么做，再加一句要点。例：健身（平板支撑 60 秒，腰别塌）、康复（踮脚 30 次，膝盖别过脚尖）、练习（憋气 20 秒，肩放松）、学习（专注 25 分钟，手机扣下）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行说做什么，下行说今天的量（几组 / 几次）。"
  },
  "fields": [
   {
    "key": "image",
    "type": "image",
    "required": true,
    "note": "左边小图，示范动作或物件，62×56 的圆角块",
    "example": "https://…/plank.jpg"
   },
   {
    "key": "seconds",
    "type": "duration",
    "required": true,
    "note": "一组的时长，单位秒，计时从它往下数，最大 999",
    "example": 60
   },
   {
    "key": "unit",
    "type": "text",
    "required": true,
    "max": 2,
    "note": "大数后面的小字单位",
    "example": "秒"
   },
   {
    "key": "rounds",
    "type": "number",
    "required": true,
    "note": "今天要做几组，做满后按钮变「做完了」，1-9",
    "example": 3
   },
   {
    "key": "cue",
    "type": "text",
    "required": true,
    "max": 6,
    "note": "做的时候最要紧的一句提醒，红字",
    "example": "腰别塌"
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": false,
   "sticker": false,
   "buttons": [
    {
     "action": "built_in:timer",
     "text": "开始"
    }
   ]
  }
 },
 {
  "id": "3.1.3",
  "name": "抠出来的物件",
  "tier": 1,
  "use": "一件具体的东西是主角（去了底的商品图），标题说它什么时候、发生了什么。例：购物（收藏的跑鞋周五发售）、降价（那台咖啡机降到 799）、到货（你买的耳机今天到）、收藏（关注的手办补货）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行是东西的名字，下行是今天的事（发售、降价、到货）。"
  },
  "fields": [
   {
    "key": "image",
    "type": "image",
    "required": true,
    "note": "去了底的透明 PNG，来自商品数据，宽 118 居中，带投影",
    "example": "https://…/shoe-cutout.png"
   },
   {
    "key": "doneLabel",
    "type": "text",
    "required": false,
    "max": 7,
    "note": "按了按钮之后左下角写的结果",
    "example": "周五 10 点叫你"
   }
  ],
  "backgrounds": [
   "blue",
   "black",
   "white"
  ],
  "defaultBackground": "blue",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": [
    {
     "action": "remind",
     "text": "提醒我"
    },
    {
     "action": "open",
     "text": "去买"
    }
   ]
  }
 },
 {
  "id": "3.1.4",
  "name": "头像",
  "tier": 1,
  "use": "跟一个具体的人有关的事，头像是主角，旁边一个红色倒数。例：家人（妈妈周二生日，3 天后）、朋友（小王下周回国）、同事（Lisa 明天休产假前最后一天）、纪念（和他认识 5 年）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行是人的称呼，下行是什么事、哪天（和 date 对得上）。"
  },
  "fields": [
   {
    "key": "avatar",
    "type": "avatar",
    "required": true,
    "note": "这个人的头像，来自通讯录，显示成灰度圆形",
    "example": "contact://mom"
   },
   {
    "key": "aside",
    "type": "text",
    "required": true,
    "max": 5,
    "note": "头像右边的红字，一般是倒数，必须和 date 算得上",
    "example": "3 天后"
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": [
    {
     "action": "open",
     "text": "挑礼物"
    },
    {
     "action": "remind",
     "text": "提醒我"
    },
    {
     "action": "open",
     "text": "打电话"
    }
   ]
  }
 },
 {
  "id": "3.2.1",
  "name": "宫格",
  "tier": 1,
  "use": "同一类的四样东西一起出现，封面就是信息，点开看每样的一句话。例：音乐（这周新出四张专辑）、书（书单里四本到馆了）、影视（这周上线四部）、播客（四档更新了）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行说时间范围，下行说几样什么。"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 4,
    "note": "正好四样，排成 2×2",
    "example": [
     {
      "image": "https://…/a.jpg",
      "note": "周五出的，12 首"
     }
    ],
    "item": [
     {
      "key": "image",
      "type": "image",
      "required": true,
      "note": "方形封面"
     },
     {
      "key": "note",
      "type": "text",
      "required": true,
      "max": 13,
      "note": "点开这张时左下角写的话，比如哪天出、几首"
     }
    ]
   }
  ],
  "backgrounds": [
   "black",
   "white",
   "blue"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": true,
   "buttons": []
  }
 },
 {
  "id": "3.2.2",
  "name": "一摞",
  "tier": 1,
  "use": "几样东西里先推一样，叠在最前面，后面的露个边。例：阅读（这个月先读这本）、课程（先上这门）、待看（先看这部）、衣服（明天先穿这件）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：说这一摞是什么、先做哪一样。"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 2,
    "note": "第一项放最前面，就是推的那一样",
    "example": [
     {
      "image": "https://…/book1.jpg",
      "note": "20 号要还"
     }
    ],
    "item": [
     {
      "key": "image",
      "type": "image",
      "required": true,
      "note": "竖的封面（48×70）"
     },
     {
      "key": "note",
      "type": "text",
      "required": false,
      "max": 7,
      "note": "这一样的一句话"
     }
    ]
   },
   {
    "key": "doneLabel",
    "type": "text",
    "required": false,
    "max": 7,
    "note": "按了按钮后左下角写的话",
    "example": "记进书单了"
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "blue"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": [
    {
     "action": "record",
     "text": "开始读"
    },
    {
     "action": "record",
     "text": "开始"
    },
    {
     "action": "open",
     "text": "打开"
    }
   ]
  }
 },
 {
  "id": "3.2.3",
  "name": "一排头像",
  "tier": 1,
  "use": "一群人各自的进度，只差某一个人，点头像看每人状态。例：工作（五个人只差 Lisa 的稿）、家庭（谁还没回群里的接龙）、聚会（谁还没确认来）、学习小组（谁今天还没打卡）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行说哪一群，下行说几个人。"
  },
  "fields": [
   {
    "key": "people",
    "type": "list",
    "required": true,
    "max": 5,
    "min": 3,
    "example": [
     {
      "avatar": "contact://wanglei",
      "status": "王磊交了预算"
     }
    ],
    "item": [
     {
      "key": "avatar",
      "type": "avatar",
      "required": true
     },
     {
      "key": "status",
      "type": "text",
      "required": true,
      "max": 12,
      "note": "这个人现在怎样，点头像时下面一行显示"
     }
    ]
   },
   {
    "key": "highlight",
    "type": "number",
    "required": true,
    "note": "那个关键的人在 people 里的序号（从 0 起），带红点，默认显示他的 status",
    "example": 3
   }
  ],
  "backgrounds": [
   "blue",
   "black"
  ],
  "defaultBackground": "blue",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "3.2.4",
  "name": "前后两张对照",
  "tier": 1,
  "use": "同一处前后两张照片，变化本身就是消息，拖中线对比。例：家里（客厅刷完了）、身体（练了三个月的背）、植物（发芽前后）、整理（衣柜收拾前后）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行说是哪，下行说变成什么样了。"
  },
  "fields": [
   {
    "key": "before",
    "type": "image",
    "required": true,
    "note": "之前的照片，和 after 同一个角度",
    "example": "https://…/before.jpg"
   },
   {
    "key": "after",
    "type": "image",
    "required": true,
    "note": "现在的照片",
    "example": "https://…/after.jpg"
   },
   {
    "key": "beforeTag",
    "type": "text",
    "required": false,
    "max": 4,
    "note": "左边小标签，默认「之前」",
    "example": "之前"
   },
   {
    "key": "afterTag",
    "type": "text",
    "required": false,
    "max": 4,
    "note": "右边小标签，默认「现在」",
    "example": "现在"
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "3.2.5",
  "name": "拼贴",
  "tier": 1,
  "use": "一段经历或一个计划用四张照片拼起来，点开一张看是哪天在哪。例：旅行（上海三天）、回顾（上个月吃过的四家）、活动（周末徒步）、孩子（这周四个瞬间）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "一行或两行：这段经历的名字。拼贴占的位置大，一行更好。"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 4,
    "min": 4,
    "note": "正好四张，第一列稍宽",
    "example": [
     {
      "image": "https://…/1.jpg",
      "note": "第一天晚上，外滩"
     }
    ],
    "item": [
     {
      "key": "image",
      "type": "image",
      "required": true
     },
     {
      "key": "note",
      "type": "text",
      "required": true,
      "max": 12,
      "note": "放大时角上写的哪天在哪"
     }
    ]
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "3.3.2",
  "name": "分步图",
  "tier": 1,
  "use": "两三步就能做完的事，每步一张小图，跟着按「下一步」走。例：做饭（番茄炒蛋三步）、收纳（叠 T 恤三步）、手机设置（开启备份三步）、急救（止血三步）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行是做什么，下行是几步。"
  },
  "fields": [
   {
    "key": "steps",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "example": [
     {
      "image": "https://…/s1.jpg",
      "tip": "先炒蛋，盛出"
     }
    ],
    "item": [
     {
      "key": "image",
      "type": "image",
      "required": true,
      "note": "这一步的小方图（44×44），左上角自动标序号"
     },
     {
      "key": "tip",
      "type": "text",
      "required": true,
      "max": 7,
      "note": "走到这一步时左下角写做什么"
     }
    ]
   },
   {
    "key": "doneLabel",
    "type": "text",
    "required": false,
    "max": 7,
    "note": "做完最后一步左下角写的话",
    "example": "趁热吃"
   }
  ],
  "backgrounds": [
   "white",
   "black"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": false,
   "sticker": false,
   "buttons": [
    {
     "action": "built_in:stepper",
     "text": "开始做"
    }
   ]
  }
 },
 {
  "id": "3.3.3",
  "name": "时间推移",
  "tier": 1,
  "use": "同一处在几个时间点的照片排成胶片，看它怎么变。例：自然（门口那棵树这一年）、孩子（每季度一张）、健身（每月一张体态）、工地（新楼每月进度）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行是哪个东西，下行是时间跨度。"
  },
  "fields": [
   {
    "key": "frames",
    "type": "list",
    "required": true,
    "max": 5,
    "min": 3,
    "note": "按时间先后排",
    "example": [
     {
      "image": "https://…/apr.jpg",
      "tag": "4月",
      "note": "4 月刚发芽"
     }
    ],
    "item": [
     {
      "key": "image",
      "type": "image",
      "required": true
     },
     {
      "key": "tag",
      "type": "text",
      "required": true,
      "max": 3,
      "note": "格子下面的时间，汉字 max 3（如 4月）；5 格时 max 2"
     },
     {
      "key": "note",
      "type": "text",
      "required": true,
      "max": 13,
      "note": "点这一格时左下角写那时候什么样"
     }
    ]
   }
  ],
  "backgrounds": [
   "black"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "3.4.1",
  "name": "一张图上标出局部",
  "tier": 1,
  "use": "一张图上指出一两个具体位置，要么说哪里有问题，要么跟着计时练到哪里。例：身体（脖子最酸在颈后，放松 5 分钟）、车（右后胎气压低）、房子（这面墙渗水的位置）、植物（叶子上的斑点）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：哪个部位，怎么了。旁边自动跟一个当前点的名字。"
  },
  "fields": [
   {
    "key": "image",
    "type": "image",
    "required": true,
    "note": "铺满卡的图，来自内容库",
    "example": "https://…/neck.jpg"
   },
   {
    "key": "points",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 1,
    "note": "第一个默认是红的",
    "example": [
     {
      "x": 57,
      "y": 37,
      "name": "颈后"
     }
    ],
    "item": [
     {
      "key": "x",
      "type": "percent",
      "required": true,
      "note": "在图上横向位置"
     },
     {
      "key": "y",
      "type": "percent",
      "required": true,
      "note": "纵向位置，避开上面标题区（大于 30%）和下面按钮区（小于 80%）"
     },
     {
      "key": "name",
      "type": "text",
      "required": true,
      "max": 6,
      "note": "点到这里时标题旁的小标签"
     }
    ]
   },
   {
    "key": "seconds",
    "type": "duration",
    "required": false,
    "note": "跟着做的总时长（秒），有它才有计时按钮",
    "example": 300
   },
   {
    "key": "cues",
    "type": "list",
    "required": false,
    "max": 6,
    "min": 2,
    "note": "有 seconds 时必填",
    "example": [
     {
      "at": 300,
      "point": 0,
      "text": "慢慢低头"
     }
    ],
    "item": [
     {
      "key": "at",
      "type": "duration",
      "required": true,
      "note": "剩多少秒时换到这一句"
     },
     {
      "key": "point",
      "type": "number",
      "required": true,
      "note": "这时红点在 points 第几个（从 0 起）"
     },
     {
      "key": "text",
      "type": "text",
      "required": true,
      "max": 5,
      "note": "左下角写这会儿做什么"
     }
    ]
   }
  ],
  "backgrounds": [
   "photo"
  ],
  "defaultBackground": "photo",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": [
    {
     "action": "built_in:timer",
     "text": "放松 5 分钟"
    },
    {
     "action": "remind",
     "text": "提醒我"
    }
   ]
  }
 },
 {
  "id": "3.4.2",
  "name": "大图加细节",
  "tier": 1,
  "use": "一件东西的整体加两三处细节，点细节放大到那一处，说那里有什么不同。例：购物（新款跑鞋三处改了什么）、数码（新手机背面三处变化）、家具（这把椅子三处做工）、车（新款外观三处改动）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "一到两行：东西的名字，每行最多 7 字"
  },
  "fields": [
   {
    "key": "image",
    "type": "image",
    "required": true,
    "note": "整件东西的大图，细节圆点也从这张图裁",
    "example": "https://…/shoe.jpg"
   },
   {
    "key": "details",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "example": [
     {
      "x": 22,
      "y": 30,
      "note": "鞋头加了网面"
     },
     {
      "x": 70,
      "y": 62,
      "note": "鞋跟加厚 3 毫米"
     }
    ],
    "item": [
     {
      "key": "x",
      "type": "percent",
      "required": true,
      "note": "这处在图上的横向位置"
     },
     {
      "key": "y",
      "type": "percent",
      "required": true,
      "note": "纵向位置"
     },
     {
      "key": "note",
      "type": "text",
      "required": true,
      "max": 13,
      "note": "点开时左下角写这处改了什么"
     }
    ]
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "4.1.2",
  "name": "一段短片",
  "tier": 1,
  "use": "一段几分钟的视频值得现在看，封面铺满，中间播放，右下角是时长。例：做饭（饺子这样捏不漏）、学习（3 分钟讲清复利）、修东西（水龙头漏水怎么换）、新闻（昨晚发布会 5 分钟）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行是什么，下行是看了能得到什么。"
  },
  "fields": [
   {
    "key": "media",
    "type": "media",
    "required": true,
    "note": "视频地址和总时长（秒），右下角显示 m:ss 并随播放往下减",
    "example": {
     "url": "https://…/dumpling.mp4",
     "duration": 372
    }
   },
   {
    "key": "poster",
    "type": "image",
    "required": false,
    "note": "封面，铺满整张卡；只用视频自己的封面。B站视频服务器取不到时不填，App 在手机上按 media.bvid 取，取不到画",
    "example": "https://…/dumpling.jpg"
   }
  ],
  "backgrounds": [
   "photo"
  ],
  "defaultBackground": "photo",
  "photoBackground": true,
  "playable": "video",
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "4.2.3",
  "name": "剧集",
  "tier": 2,
  "use": "一部分集的东西看到第几集，格子一格一集，当前那集是红的，接着看。例：追剧（繁花看到第 18 集）、动画（还剩 4 集完结）、有声书（第 12 章停在一半）、课程（30 节课上到第 9 节）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行是剧名，下行「看到第 N 集」，N 跟 current 一致。"
  },
  "fields": [
   {
    "key": "total",
    "type": "number",
    "required": true,
    "note": "一共几集，格子一行 10 个，最多显示 30 格",
    "example": 30
   },
   {
    "key": "current",
    "type": "number",
    "required": true,
    "note": "现在看到第几集（从 1 起），这格红色带数字，之前的变浅",
    "example": 18
   },
   {
    "key": "resumeUrl",
    "type": "url",
    "required": true,
    "note": "从停下的地方接着放的地址",
    "example": "https://…/ep18?t=1260"
   },
   {
    "key": "doneLabel",
    "type": "text",
    "required": false,
    "max": 7,
    "note": "点接着看后左下角写的话",
    "example": "第 18 集接着放"
   }
  ],
  "backgrounds": [
   "black",
   "blue",
   "photo"
  ],
  "defaultBackground": "black",
  "photoBackground": true,
  "corner": {
   "none": false,
   "sticker": false,
   "buttons": [
    {
     "action": "open",
     "text": "接着看"
    }
   ]
  }
 },
 {
  "id": "5.1.2",
  "name": "一段节目",
  "tier": 1,
  "use": "一段十几分钟以上的音频，接着上次听到的地方往下听，点波形能跳。比如：讲降息的财经播客（理财）、一节英语听力（学习）、睡前故事（生活）、一场讲座录音（工作）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.text 是这期在讲什么，2 行、每行最多 7 字（不写节目名，写内容）。"
  },
  "fields": [
   {
    "key": "audio",
    "type": "media",
    "required": true,
    "note": "节目音频和总时长",
    "example": {
     "url": "https://podcast.example/ep88.mp3",
     "durationSec": 1920
    }
   },
   {
    "key": "positionSec",
    "type": "number",
    "required": false,
    "note": "上次听到第几秒，不给就从头",
    "example": 720
   },
   {
    "key": "waveform",
    "type": "list",
    "required": false,
    "max": 40,
    "min": 24,
    "note": "波形，0 到 100；不给由 App 算",
    "example": [
     30,
     80,
     55
    ],
    "item": "number"
   }
  ],
  "backgrounds": [
   "blue",
   "black",
   "white"
  ],
  "defaultBackground": "blue",
  "photoBackground": false,
  "playable": "audio",
  "corner": {
   "none": false,
   "sticker": false,
   "buttons": [
    {
     "action": "play",
     "text": "接着听"
    }
   ]
  }
 },
 {
  "id": "5.2.1",
  "name": "歌单",
  "tier": 2,
  "use": "一串按顺序放的曲子，每首一根柱，柱高表示强度（节拍、能量），分成几段。比如：5 公里配速歌单（运动）、番茄钟专注歌单（学习）、睡前渐慢歌单（睡眠）、做饭时的歌（生活）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "title.text 2 行、每行最多 7 字（「5 公里\\n配好 9 首」）。"
  },
  "fields": [
   {
    "key": "tracks",
    "type": "list",
    "required": true,
    "max": 12,
    "min": 4,
    "note": "按顺序",
    "example": [
     {
      "title": "Run Boy Run",
      "bpm": 140,
      "level": 24
     },
     {
      "title": "Titanium",
      "bpm": 126,
      "level": 18
     },
     {
      "title": "Lose Yourself",
      "bpm": 171,
      "level": 30
     },
     {
      "title": "Eye of the Tiger",
      "bpm": 109,
      "level": 14
     }
    ],
    "item": [
     {
      "key": "title",
      "type": "text",
      "required": true,
      "note": "不显示，给系统播放"
     },
     {
      "key": "bpm",
      "type": "number",
      "required": true,
      "note": "放的时候左下角「第 N 首，X 拍」"
     },
     {
      "key": "level",
      "type": "number",
      "required": true,
      "note": "柱高 0 到 100"
     }
    ]
   },
   {
    "key": "phases",
    "type": "list",
    "required": false,
    "max": 3,
    "min": 2,
    "itemMax": 4,
    "note": "柱下面的分段名，平分宽度",
    "example": [
     "热身",
     "越跑越快",
     "冲刺"
    ],
    "item": "text"
   },
   {
    "key": "playlistUrl",
    "type": "url",
    "required": true,
    "note": "交给音乐 App 的歌单",
    "example": "music://playlist/abc"
   }
  ],
  "backgrounds": [
   "white",
   "black",
   "blue",
   "photo"
  ],
  "defaultBackground": "white",
  "photoBackground": true,
  "corner": {
   "none": false,
   "sticker": false,
   "buttons": [
    {
     "action": "play",
     "text": "开跑"
    }
   ]
  }
 },
 {
  "id": "6.1.1",
  "name": "人物卡",
  "tier": 1,
  "use": "一个人或一样东西，配一张图，列三条关键属性（每条一个小标签加一个短值），点一条看补充。例：课上要讲的历史人物；关注的球员（位置、年龄、本季进球）；一只基金（类型、成立、规模）；一种花（科、花期、怎么养）。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "标题就是对象的名字，一行最多 7 字，不放 lead"
  },
  "fields": [
   {
    "key": "image",
    "type": "image",
    "required": true,
    "note": "对象的照片或画像，左侧小方图",
    "example": "https://…/sushi.jpg"
   },
   {
    "key": "facts",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 3,
    "note": "三行属性",
    "item": [
     {
      "key": "label",
      "type": "text",
      "required": true,
      "max": 3,
      "example": "生卒"
     },
     {
      "key": "value",
      "type": "text",
      "required": false,
      "max": 5,
      "note": "数字和符号可到 9 个半角字符",
      "example": "1037–1101"
     },
     {
      "key": "more",
      "type": "text",
      "required": false,
      "max": 14,
      "note": "点这一行时左下角换成的补充",
      "example": "活了 64 岁"
     }
    ]
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.1.2",
  "name": "地点卡",
  "tier": 1,
  "use": "一个具体地方：照片、名字、评分和一两项短信息，再给一个当场能办的动作。例：收藏的餐厅今晚有位；周末想去的展馆；常去的健身房今天人少；附近的诊所。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行是地点的名字，下行说今天值得去的那一点，每行最多 7 字"
  },
  "fields": [
   {
    "key": "photo",
    "type": "image",
    "required": true,
    "note": "铺满上半张的实拍照片",
    "example": "https://…/banu.jpg"
   },
   {
    "key": "name",
    "type": "text",
    "required": true,
    "max": 10,
    "note": "一行放下",
    "example": "巴奴毛肚火锅"
   },
   {
    "key": "rating",
    "type": "number",
    "required": false,
    "note": "一位小数，前面自动加 ★",
    "example": 4.6
   },
   {
    "key": "facts",
    "type": "list",
    "required": true,
    "max": 2,
    "min": 1,
    "note": "每项最多 5 字，比如价钱、距离、营业到几点",
    "example": [
     "人均 ¥128",
     "800m"
    ],
    "item": "text"
   },
   {
    "key": "booking",
    "type": "list",
    "required": false,
    "max": 1,
    "min": 1,
    "note": "按 reserve 按钮时要提交的内容",
    "item": [
     {
      "key": "time",
      "type": "datetime",
      "required": true,
      "example": "2026-11-07T18:00"
     },
     {
      "key": "people",
      "type": "number",
      "required": true,
      "example": 4
     }
    ]
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": [
    {
     "action": "reserve",
     "text": "订位"
    },
    {
     "action": "navigate",
     "text": "导航"
    },
    {
     "action": "open",
     "text": "打开"
    }
   ]
  }
 },
 {
  "id": "6.1.4",
  "name": "图文对照",
  "tier": 1,
  "use": "两样东西并排比，各一张图加两行短参数，点一样说它好在哪。例：两副耳机怎么选；两套房子（面积、租金）；两门课（课时、学费）；两款跑鞋。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "一行说比的是什么，最多 7 字"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 2,
    "min": 2,
    "item": [
     {
      "key": "image",
      "type": "image",
      "required": true,
      "example": "https://…/a.jpg"
     },
     {
      "key": "tag",
      "type": "text",
      "required": false,
      "max": 1,
      "note": "左上角的字母",
      "example": "A"
     },
     {
      "key": "specs",
      "type": "list",
      "required": true,
      "max": 2,
      "min": 2,
      "note": "每行最多 6 字",
      "example": [
       "¥599",
       "6 小时"
      ],
      "item": "text"
     },
     {
      "key": "why",
      "type": "text",
      "required": false,
      "max": 14,
      "note": "点中时左下角说它好在哪",
      "example": "B 多撑 2 小时，还便宜"
     }
    ]
   },
   {
    "key": "highlight",
    "type": "number",
    "required": false,
    "note": "默认选中第几样（0 或 1），选更值得的那样（从 0 数）",
    "example": 1
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.1.5",
  "name": "认图题",
  "tier": 1,
  "use": "一张照片加一个问题、三个选项，让人猜一下。例：周末拍到的鸟是什么；这道菜是哪个菜系；这幅画是谁的；这个路标什么意思。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "标题就是问题，两行、每行最多 7 字"
  },
  "fields": [
   {
    "key": "photo",
    "type": "image",
    "required": true,
    "note": "铺满整张的实拍照片，题目的主体要在中间偏上",
    "example": "https://…/kingfisher.jpg"
   },
   {
    "key": "options",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 3,
    "item": [
     {
      "key": "text",
      "type": "text",
      "required": true,
      "max": 5,
      "example": "翠鸟"
     },
     {
      "key": "correct",
      "type": "bool",
      "required": false,
      "note": "只有一个 true",
      "example": true
     }
    ]
   },
   {
    "key": "rightTitle",
    "type": "text",
    "required": true,
    "max": 10,
    "note": "答对时标题换成的话",
    "example": "对，是普通翠鸟"
   },
   {
    "key": "rightLabel",
    "type": "text",
    "required": true,
    "max": 14,
    "note": "答对时左下角换成的话",
    "example": "你认出的第 13 种鸟"
   },
   {
    "key": "wrongHint",
    "type": "text",
    "required": true,
    "max": 14,
    "note": "答错时左下角给的提示；标题自动写「不是 + 选项」",
    "example": "再看看嘴和背上的颜色"
   }
  ],
  "backgrounds": [
   "photo"
  ],
  "defaultBackground": "photo",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.1.6",
  "name": "封面领奖台",
  "tier": 1,
  "use": "三样带封面的东西排前三名，点一样说第几名和一句理由。例：这月读的书前三；今年看的电影前三；常听的三张专辑；三家常去的店。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，每行最多 7 字，说这是什么的前三"
  },
  "fields": [
   {
    "key": "items",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 3,
    "note": "按名次 1、2、3 给",
    "item": [
     {
      "key": "image",
      "type": "image",
      "required": true,
      "note": "竖版封面",
      "example": "https://…/book1.jpg"
     },
     {
      "key": "why",
      "type": "text",
      "required": false,
      "max": 14,
      "note": "点中时左下角的话，写第几名和一个具体数",
      "example": "第 1 名，三天读完"
     }
    ]
   }
  ],
  "backgrounds": [
   "black",
   "blue"
  ],
  "defaultBackground": "black",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.1.7",
  "name": "图片时间线",
  "tier": 1,
  "use": "一天里按时间排的三站，每站一个时间、一张小图、一个短地名，点一站记成走过了。例：旅行第一天的行程；周末带娃的安排；一天的三节课；看展的三个展厅。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，每行最多 7 字，说是哪天的什么"
  },
  "fields": [
   {
    "key": "stops",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 3,
    "item": [
     {
      "key": "time",
      "type": "time",
      "required": true,
      "example": "12:30"
     },
     {
      "key": "image",
      "type": "image",
      "required": true,
      "note": "缩成 24×18 的小图",
      "example": "https://…/bund.jpg"
     },
     {
      "key": "text",
      "type": "text",
      "required": false,
      "max": 6,
      "example": "吃小笼"
     },
     {
      "key": "next",
      "type": "text",
      "required": false,
      "max": 14,
      "note": "轮到这站时左下角的话",
      "example": "12:30 该去吃小笼"
     },
     {
      "key": "done",
      "type": "bool",
      "required": false,
      "note": "已经过了的站",
      "example": false
     }
    ]
   },
   {
    "key": "allDone",
    "type": "text",
    "required": false,
    "max": 14,
    "note": "都走完时左下角的话",
    "example": "今天的都走完了"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.1.8",
  "name": "照片标数",
  "tier": 1,
  "use": "一张图上标两三个数，点一个数说它是什么。例：户型图上各个房间的面积；一张菜的照片标热量；体检报告图上几个指标；装修照片标尺寸。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「两室 / 78 平」，每行最多 7 字"
  },
  "fields": [
   {
    "key": "photo",
    "type": "image",
    "required": true,
    "note": "户型图或实拍照片",
    "example": "https://…/plan.jpg"
   },
   {
    "key": "pins",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "item": [
     {
      "key": "x",
      "type": "percent",
      "required": true,
      "note": "牌子在图上的横向位置，10–78",
      "example": 22
     },
     {
      "key": "y",
      "type": "percent",
      "required": true,
      "note": "纵向位置，10–75",
      "example": 30
     },
     {
      "key": "text",
      "type": "text",
      "required": false,
      "max": 4,
      "note": "一个数加单位，最多 6 个半角字符",
      "example": "18㎡"
     },
     {
      "key": "more",
      "type": "text",
      "required": false,
      "max": 14,
      "note": "点中时左下角的话",
      "example": "主卧 18 平，朝南"
     }
    ]
   },
   {
    "key": "highlight",
    "type": "number",
    "required": false,
    "note": "默认选中第几个牌子（从 0 数）",
    "example": 0
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.1.9",
  "name": "新闻卡",
  "tier": 1,
  "use": "一条外部消息：配图、来源、多久前、两行标题，点开看三句话说完。例：和持仓有关的政策新闻；学校发的通知；关注的球队的转会消息；常用 App 的更新公告。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，就是这条新闻说了什么，每行最多 7 字；配图、来源在下面"
  },
  "fields": [
   {
    "key": "photo",
    "type": "image",
    "required": true,
    "note": "来源自带的配图",
    "example": "https://…/pboc.jpg"
   },
   {
    "key": "source",
    "type": "text",
    "required": true,
    "max": 6,
    "example": "央行官网"
   },
   {
    "key": "ago",
    "type": "text",
    "required": true,
    "max": 6,
    "note": "多久前，按 date 算",
    "example": "20 分钟前"
   },
   {
    "key": "headline",
    "type": "text",
    "required": true,
    "max": 22,
    "note": "两行内",
    "example": "央行宣布降准 0.25 个百分点"
   },
   {
    "key": "summary",
    "type": "text",
    "required": true,
    "max": 36,
    "note": "点开后盖在配图上的三句话，三行内",
    "example": "11 月 15 日生效，银行能多放出一笔钱贷款，对银行股算好消息。"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.1.10",
  "name": "条目卡",
  "tier": 1,
  "use": "一部作品或一个条目：竖版封面、名字、评分、年份作者、一句话，翻过去看简介。例：今晚电视上放的电影；想读的书；要去看的展；一款游戏。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：上行是作品的名字，下行说为什么今天看它，每行最多 7 字"
  },
  "fields": [
   {
    "key": "cover",
    "type": "image",
    "required": true,
    "note": "竖版封面或海报",
    "example": "https://…/roman-holiday.jpg"
   },
   {
    "key": "name",
    "type": "text",
    "required": true,
    "max": 8,
    "note": "两行内，一行 4 字",
    "example": "罗马假日"
   },
   {
    "key": "score",
    "type": "number",
    "required": false,
    "note": "10 分制一位小数，星星按分数画",
    "example": 9.1
   },
   {
    "key": "meta",
    "type": "text",
    "required": true,
    "max": 7,
    "note": "年份加作者或导演",
    "example": "1953，惠勒"
   },
   {
    "key": "oneLine",
    "type": "text",
    "required": true,
    "max": 21,
    "note": "三行内",
    "example": "公主偷溜出来玩的一天"
   },
   {
    "key": "synopsis",
    "type": "text",
    "required": true,
    "max": 40,
    "note": "翻面后的简介",
    "example": "公主在罗马偷溜出来，碰上一个美国记者，两人玩了一整天。"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.1.11",
  "name": "商品卡",
  "tier": 1,
  "use": "一样东西现在的价钱比原来低（或到了某个价），配商品图，按钮去买。例：盯着的跑鞋降价；常买的猫粮打折；想换的手机到了心理价；机票降到某个数。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "lead 写盯着的是什么（最多 8 字），text 是现价数字，¥ 自动加"
  },
  "fields": [
   {
    "key": "price",
    "type": "money",
    "required": true,
    "note": "现价，就是大标题的数",
    "example": {
     "amount": 599,
     "currency": "CNY"
    }
   },
   {
    "key": "subline",
    "type": "text",
    "required": true,
    "max": 13,
    "note": "原价和比较，比如「原价 ¥899，这个月最低」",
    "example": "原价 ¥899，这个月最低"
   },
   {
    "key": "image",
    "type": "image",
    "required": true,
    "note": "商品白底图",
    "example": "https://…/shoe.png"
   },
   {
    "key": "url",
    "type": "url",
    "required": true,
    "note": "去买时打开的商品页",
    "example": "https://item.jd.com/…"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": false,
   "sticker": false,
   "buttons": [
    {
     "action": "open",
     "text": "去买"
    }
   ]
  }
 },
 {
  "id": "6.1.12",
  "name": "点评卡",
  "tier": 1,
  "use": "别人对一样东西的一句评价，带头像、星级和三张照片，点照片放大。例：收藏的餐厅新出的好评；想买的东西的买家秀；朋友去过的景点；一家理发店。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说评价的结论，每行最多 7 字（「这家面 / 值得排队」）"
  },
  "fields": [
   {
    "key": "avatar",
    "type": "avatar",
    "required": true,
    "example": "https://…/aqing.jpg"
   },
   {
    "key": "name",
    "type": "text",
    "required": true,
    "max": 5,
    "example": "阿青"
   },
   {
    "key": "stars",
    "type": "number",
    "required": true,
    "note": "1–5 的整数",
    "example": 5
   },
   {
    "key": "quote",
    "type": "text",
    "required": true,
    "max": 20,
    "note": "两行内，原话摘一句",
    "example": "毛肚很脆，排了四十分钟，值。"
   },
   {
    "key": "photos",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 3,
    "note": "评价人拍的照片",
    "example": [
     "https://…/1.jpg",
     "https://…/2.jpg",
     "https://…/3.jpg"
    ],
    "item": "image"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.1.13",
  "name": "链接预览",
  "tier": 1,
  "use": "一个值得点开的链接：标题、网站、缩略图，点卡片在浏览器里打开。例：同事发来的文章；收藏的教程；关注的博主新视频；一份报告的 PDF 链接。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说这个链接讲了什么、为什么值得点，每行最多 7 字"
  },
  "fields": [
   {
    "key": "headline",
    "type": "text",
    "required": true,
    "max": 18,
    "note": "文章标题，三行内",
    "example": "陆家嘴写字楼空置率升到两成"
   },
   {
    "key": "site",
    "type": "text",
    "required": true,
    "max": 20,
    "note": "域名，半角字符",
    "example": "caixin.com"
   },
   {
    "key": "thumb",
    "type": "image",
    "required": false,
    "note": "网页自带的配图",
    "example": "https://…/og.jpg"
   },
   {
    "key": "url",
    "type": "url",
    "required": true,
    "example": "https://www.caixin.com/…"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.2.1",
  "name": "航班卡",
  "tier": 2,
  "use": "一段有起降两头的行程：编号、两端代码和时间、用时状态和登机口，点一下看落地时当地和家里各几点。例：明早的航班；跨时区的高铁或轮渡；出差回程；家人要坐的那班。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "大标题就是航班号，数字字体，最多 8 个半角字符；不放 lead"
  },
  "fields": [
   {
    "key": "from",
    "type": "text",
    "required": true,
    "max": 4,
    "note": "出发地三字码，半角",
    "example": "PVG"
   },
   {
    "key": "to",
    "type": "text",
    "required": true,
    "max": 4,
    "example": "NRT"
   },
   {
    "key": "depart",
    "type": "time",
    "required": true,
    "note": "出发地当地时间",
    "example": "07:35"
   },
   {
    "key": "arrive",
    "type": "time",
    "required": true,
    "note": "到达地当地时间",
    "example": "11:50"
   },
   {
    "key": "status",
    "type": "text",
    "required": true,
    "max": 13,
    "note": "用时和状态",
    "example": "3 小时 15 分，准点"
   },
   {
    "key": "gate",
    "type": "text",
    "required": false,
    "max": 13,
    "example": "登机口 C42"
   },
   {
    "key": "arriveLines",
    "type": "text",
    "required": true,
    "max": 26,
    "note": "点开后的两行：落地当地时间和家里时间",
    "example": "落地东京时间 11:50 / 是北京时间 10:50"
   },
   {
    "key": "arriveLabel",
    "type": "text",
    "required": true,
    "max": 14,
    "note": "点开后左下角",
    "example": "东京快 1 小时"
   },
   {
    "key": "progress",
    "type": "percent",
    "required": false,
    "note": "飞机在弧线上的位置，没起飞为 0",
    "example": 0
   }
  ],
  "backgrounds": [
   "black",
   "blue",
   "photo"
  ],
  "defaultBackground": "blue",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.2.4",
  "name": "换算",
  "tier": 2,
  "use": "一个量按比率换成另一种单位，点上面那格在几个常用值之间换。例：人民币换日元；公里换英里配速；卡路里换几碗饭；美股价格换成人民币。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，每行最多 7 字，说为什么现在看"
  },
  "fields": [
   {
    "key": "fromName",
    "type": "text",
    "required": true,
    "max": 8,
    "note": "上格单位，带符号",
    "example": "¥ 人民币"
   },
   {
    "key": "toName",
    "type": "text",
    "required": true,
    "max": 8,
    "example": "円 日元"
   },
   {
    "key": "rate",
    "type": "number",
    "required": true,
    "note": "1 个上格单位换多少",
    "example": 21.38
   },
   {
    "key": "amounts",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 2,
    "note": "点上格时轮着换的几个值，第一个是默认；换算后最多 10 位",
    "example": [
     1000,
     5000,
     10000
    ],
    "item": "number"
   },
   {
    "key": "rateText",
    "type": "text",
    "required": true,
    "max": 14,
    "note": "换值后左下角写的比率",
    "example": "今天 1 元换 21.38 円"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.2.5",
  "name": "天气条",
  "tier": 2,
  "use": "接下来六个整点的一个量：一排图标、一条折线带数、整点刻度，标出要注意的那几个钟点。例：几点开始下雨；几点紫外线最强；空气质量几点变差；几点风最大。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，比如「四点 / 开始下雨」"
  },
  "fields": [
   {
    "key": "hours",
    "type": "list",
    "required": true,
    "max": 6,
    "min": 6,
    "item": [
     {
      "key": "hour",
      "type": "number",
      "required": true,
      "note": "0–23",
      "example": 16
     },
     {
      "key": "icon",
      "type": "enum",
      "required": false,
      "values": [
       "sun",
       "cloud",
       "rain",
       "snow",
       "wind",
       "fog",
       "moon"
      ],
      "example": "rain"
     },
     {
      "key": "value",
      "type": "number",
      "required": true,
      "note": "折线上的数，整数",
      "example": 14
     },
     {
      "key": "mark",
      "type": "bool",
      "required": false,
      "note": "要注意的钟点，图标变红",
      "example": true
     }
    ]
   },
   {
    "key": "valueUnit",
    "type": "text",
    "required": false,
    "max": 1,
    "note": "折线数的单位，默认 °",
    "example": "°"
   },
   {
    "key": "remindAt",
    "type": "time",
    "required": false,
    "note": "按钮设提醒的时间，左下角写「几点提醒你」",
    "example": "16:40"
   }
  ],
  "backgrounds": [
   "white",
   "photo"
  ],
  "defaultBackground": "white",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": [
    {
     "action": "remind",
     "text": "提醒带伞"
    }
   ]
  }
 },
 {
  "id": "6.2.7",
  "name": "当前天气",
  "tier": 2,
  "use": "一个地方现在的一个数、一个图标和两行说明，点一下切到明天。例：今天冷不冷穿什么；出差城市的天气；山上营地今晚的气温；空气质量今天和明天。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：地点和现在的天，每行最多 7 字（「上海 / 下午有雨」）"
  },
  "fields": [
   {
    "key": "today",
    "type": "list",
    "required": true,
    "max": 1,
    "min": 1,
    "item": [
     {
      "key": "value",
      "type": "text",
      "required": true,
      "max": 4,
      "note": "大数加单位，如 14°",
      "example": "14°"
     },
     {
      "key": "icon",
      "type": "enum",
      "required": false,
      "values": [
       "sun",
       "cloud",
       "rain",
       "snow",
       "wind",
       "fog",
       "moon"
      ],
      "example": "rain"
     },
     {
      "key": "lines",
      "type": "text",
      "required": false,
      "max": 26,
      "note": "两行：天气和高低温 / 一句建议",
      "example": "小雨转阴，最高 17° 最低 11° / 出门加一件外套"
     }
    ]
   },
   {
    "key": "tomorrow",
    "type": "list",
    "required": true,
    "max": 1,
    "min": 1,
    "item": [
     {
      "key": "value",
      "type": "text",
      "required": true,
      "max": 4,
      "example": "11°"
     },
     {
      "key": "icon",
      "type": "enum",
      "required": false,
      "values": [
       "sun",
       "cloud",
       "rain",
       "snow",
       "wind",
       "fog",
       "moon"
      ],
      "example": "sun"
     },
     {
      "key": "lines",
      "type": "text",
      "required": false,
      "max": 26,
      "example": "晴，最高 15° 最低 9° / 早上出门还是冷"
     },
     {
      "key": "label",
      "type": "text",
      "required": false,
      "max": 14,
      "note": "切到明天时左下角",
      "example": "明早比今天还冷"
     }
    ]
   }
  ],
  "backgrounds": [
   "black",
   "blue",
   "photo"
  ],
  "defaultBackground": "blue",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.4.1",
  "name": "图加走势",
  "tier": 1,
  "use": "一样东西的图加一条走势小线，最后一个点是今天，标题写今天的数。例：盯着的鞋降到新低；关注的股票到了某价；体重这个月的走势配体重秤照片；油价。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行：东西的名字 / 今天的数，每行最多 7 字"
  },
  "fields": [
   {
    "key": "image",
    "type": "image",
    "required": true,
    "example": "https://…/shoe.jpg"
   },
   {
    "key": "series",
    "type": "list",
    "required": true,
    "max": 12,
    "min": 4,
    "note": "按时间排，最后一个是今天",
    "example": [
     899,
     899,
     849,
     849,
     799,
     759,
     699
    ],
    "item": "number"
   },
   {
    "key": "url",
    "type": "url",
    "required": false,
    "note": "按钮打开的地址",
    "example": "https://…"
   },
   {
    "key": "doneLabel",
    "type": "text",
    "required": false,
    "max": 14,
    "note": "按按钮后左下角",
    "example": "¥699 下单"
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": [
    {
     "action": "open",
     "text": "去买"
    },
    {
     "action": "remind",
     "text": "提醒我"
    }
   ]
  }
 },
 {
  "id": "6.6.2",
  "name": "谁在说",
  "tier": 1,
  "use": "一段几个人的对话，三个头像，正在说的人带声波，下面一行是他的话，点别的头像看别人说了什么。例：播客里在聊降息；家长会上几位老师；会议录音；一档访谈节目。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说在聊什么"
  },
  "fields": [
   {
    "key": "speakers",
    "type": "list",
    "required": true,
    "max": 3,
    "min": 3,
    "item": [
     {
      "key": "avatar",
      "type": "avatar",
      "required": true,
      "example": "https://…/lin.jpg"
     },
     {
      "key": "name",
      "type": "text",
      "required": false,
      "max": 6,
      "note": "点中时左下角写「某某说的」",
      "example": "林老师"
     },
     {
      "key": "quote",
      "type": "text",
      "required": false,
      "max": 14,
      "note": "一行，「名字：话」，超出截断",
      "example": "林老师：这次降息主要是…"
     }
    ]
   },
   {
    "key": "speaking",
    "type": "number",
    "required": true,
    "note": "正在说的是第几个（0–2）",
    "example": 1
   }
  ],
  "backgrounds": [
   "white"
  ],
  "defaultBackground": "white",
  "photoBackground": false,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 },
 {
  "id": "6.6.3",
  "name": "翻译卡",
  "tier": 2,
  "use": "一句话的原文和译文，加读音，按钮用那门语言读出来。例：在东京问路；给外国同事回一句；点餐时说忌口；课上要背的一句英文。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说这句话要拿去做什么，每行最多 7 字；原文、译文在下面"
  },
  "fields": [
   {
    "key": "source",
    "type": "text",
    "required": true,
    "max": 12,
    "note": "一行",
    "example": "请问地铁站在哪里？"
   },
   {
    "key": "target",
    "type": "text",
    "required": true,
    "max": 8,
    "note": "一行，按全角字算；西文最多约 14 个字母",
    "example": "駅はどこですか？"
   },
   {
    "key": "reading",
    "type": "text",
    "required": false,
    "max": 24,
    "note": "读音，半角一行",
    "example": "eki wa doko desu ka"
   },
   {
    "key": "lang",
    "type": "text",
    "required": true,
    "note": "朗读用的语言代码，不显示",
    "example": "ja-JP"
   }
  ],
  "backgrounds": [
   "black",
   "blue",
   "photo"
  ],
  "defaultBackground": "blue",
  "photoBackground": true,
  "corner": {
   "none": false,
   "sticker": false,
   "buttons": [
    {
     "action": "speak",
     "text": "▶ 读给他听"
    }
   ]
  }
 },
 {
  "id": "6.6.4",
  "name": "词典卡",
  "tier": 2,
  "use": "一个词：词本身、读音、词性和释义，翻过去看上次在哪见过的那句。例：读文章遇到第三次的英文生词；一个专业术语；日语单词；一个成语。",
  "title": {
   "allowed": [
    "big"
   ],
   "default": "big",
   "note": "两行，说第几次见到这个词，每行最多 7 字（「第三次 / 见到它」）；词本身写在 data.word"
  },
  "fields": [
   {
    "key": "word",
    "type": "text",
    "required": true,
    "max": 12,
    "note": "词本身（西文最多 10 个字母）",
    "example": "serendipity"
   },
   {
    "key": "phonetic",
    "type": "text",
    "required": false,
    "max": 24,
    "note": "音标或拼音，半角",
    "example": "/ˌserənˈdɪpəti/"
   },
   {
    "key": "pos",
    "type": "text",
    "required": false,
    "max": 4,
    "note": "词性，半角",
    "example": "n."
   },
   {
    "key": "meaning",
    "type": "text",
    "required": true,
    "max": 20,
    "note": "两行内",
    "example": "意外遇到好事的运气"
   },
   {
    "key": "context",
    "type": "text",
    "required": true,
    "max": 60,
    "note": "背面：上次见到它的原句片段，半角算，三行内",
    "example": "…pure serendipity."
   },
   {
    "key": "contextSource",
    "type": "text",
    "required": true,
    "max": 26,
    "note": "背面：哪天在哪见的",
    "example": "11 月 3 日，一篇讲咖啡馆的文章"
   }
  ],
  "backgrounds": [
   "white",
   "photo"
  ],
  "defaultBackground": "white",
  "photoBackground": true,
  "corner": {
   "none": true,
   "sticker": false,
   "buttons": []
  }
 }
];
