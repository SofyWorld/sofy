/**
 * 事卡：提醒、打卡、预约这类「到点要做的一件事」（apps/apple/Sofy/Design/EventCard.swift 的 EventFace）。
 * 一张卡是不是事卡、色场上写什么，只读现有的卡片数据（日程、本机提醒、钟和日历贴纸、取件码），不改数据格式。
 * 任务色、黏土物件按名字猜（Palette.swift 的 TaskTone.guess、ClayObject.swift 的 ClayObject.guess），同一件事两边是同一种颜色、同一件物件。
 */
import type { Card } from "./model.ts";
import { countdownUntil, isoDay, sameLocalDay, validZone, type Countdown } from "./time.ts";

export type Tone = "study" | "sport" | "rest" | "life" | "done";

const TONE_WORDS: [Tone, string[]][] = [
  ["study", ["读", "书", "学", "练", "背", "课", "考", "雅思", "托福", "单词", "口语", "作业", "复习", "论文", "题", "测验", "数学", "算数", "reading", "study", "class",
    "lesson", "exam", "ielts", "toefl", "homework", "essay", "practice", "讀", "書", "學", "練", "課", "單字", "複習", "題", "數學", "勉強", "読", "単語", "宿題", "試験",
    "授業", "復習", "공부", "독서", "책", "수업", "시험", "단어", "숙제", "복습", "연습", "estudi", "leer", "lectura", "clase", "examen", "tarea", "repas", "practicar",
    "vocabulario"]],
  ["sport", ["跑", "健身", "运动", "游泳", "瑜伽", "球", "骑", "散步", "拉伸", "锻炼", "爬山", "running", "jog", "gym", "workout", "swim", "yoga", "ball", "bike",
    "walk", "stretch", "hike", "運動", "騎", "鍛鍊", "ランニング", "ジム", "筋トレ", "水泳", "ヨガ", "散歩", "ストレッチ", "登山", "달리기", "러닝", "헬스", "운동", "수영", "요가", "산책",
    "스트레칭", "등산", "correr", "gimnasio", "ejercicio", "nadar", "caminar", "estiramiento", "bici", "senderismo"]],
  ["rest", ["睡", "起床", "早起", "午休", "冥想", "作息", "休息", "喝水", "吃药", "sleep", "bedtime", "wake up", "nap", "meditat", "drink water", "medicine", "pill",
    "吃藥", "睡眠", "寝る", "起床", "早起き", "昼寝", "瞑想", "休憩", "水を飲", "薬", "수면", "기상", "낮잠", "명상", "휴식", "물 마시", "약 먹", "dormir", "siesta", "meditar",
    "descans", "tomar agua", "medicina", "pastilla"]],
];

/** 按事情的名字猜是哪一类，猜不出来就是生活。名字是 Sofy 按他的语言写的：简繁中、英、日、韩、西的常见词都认（和 iPhone 同一张表）。 */
export function guessTone(text: string): Tone {
  const lowered = text.toLowerCase();
  for (const [tone, words] of TONE_WORDS) if (words.some((word) => lowered.includes(word))) return tone;
  return "life";
}

const OBJECT_WORDS: [string, string[]][] = [
  ["phone", ["电话", "打给", "视频通话", "call", "phone", "facetime", "電話", "視訊", "打電話", "通話", "전화", "영상통화", "llamar", "llamada", "videollamada"]],
  // 排在「睡」「运动」前面：「步数、睡眠、心率」是健康数据，不是睡觉。
  ["heart", ["健康", "心率", "体检", "血压", "health", "heart rate", "checkup", "blood pressure", "心拍", "健診", "血圧", "건강", "심박", "건강검진", "혈압", "salud",
    "ritmo cardiaco", "chequeo", "presión arterial"]],
  ["plane", ["机票", "航班", "飞", "出差", "旅行", "flight", "trip", "travel", "機票", "フライト", "飛行機", "出張", "항공", "비행기", "출장", "여행", "vuelo", "viaje", "avión",
    "寺", "景点", "庙", "temple", "sightseeing", "景點", "廟", "観光", "神社", "관광", "templo", "turismo"]],
  ["ticket", ["电影", "演出", "演唱会", "门票", "车票", "展", "movie", "concert", "ticket", "exhibition", "電影", "演唱會", "門票", "車票", "映画", "ライブ", "コンサート", "チケット",
    "展覧会", "영화", "공연", "콘서트", "티켓", "전시", "película", "cine", "concierto", "boleto", "entrada", "exposición"]],
  // 兴趣：排在「练」「跑」「拍」前面，「练吉他」「足球训练」认成兴趣那件（和 iPhone 的 ClayObject.guess 同一个顺序）。
  ["football", ["足球", "踢球", "soccer", "football", "fútbol", "サッカー", "축구"]],
  ["trophy", ["比赛", "冠军", "决赛", "联赛", "赛事", "奖杯", "tournament", "championship", "比賽", "冠軍", "決賽", "聯賽", "賽事", "獎盃", "試合", "優勝", "決勝", "경기",
    "결승", "우승", "torneo", "campeonato"]],
  ["gamepad", ["游戏", "打游戏", "手游", "gaming", "video game", "遊戲", "ゲーム", "게임", "videojuego"]],
  ["guitar", ["吉他", "尤克里里", "guitar", "ukulele", "ギター", "ウクレレ", "기타 연습", "우쿨렐레", "guitarra"]],
  ["clapper", ["追剧", "剧集", "美剧", "韩剧", "日剧", "综艺", "剪辑", "拍视频", "vlog", "tv show", "drama", "追劇", "劇集", "綜藝", "剪輯", "ドラマ", "動画編集", "드라마", "예능",
    "영상 편집"]],
  ["gift", ["快递", "取件", "包裹", "礼物", "生日", "package", "parcel", "delivery", "pickup", "gift", "birthday", "快遞", "禮物", "荷物", "宅配", "プレゼント", "誕生日",
    "택배", "소포", "선물", "생일", "paquete", "envío", "regalo", "cumpleaños"]],
  // 不收单个「面」：「面试」「见面」会被认成吃面。
  ["ramen", ["吃饭", "约饭", "午饭", "晚饭", "拉面", "面条", "吃面", "餐", "lunch", "dinner", "meal", "ramen", "noodle", "吃飯", "約飯", "午飯", "晚飯", "拉麵", "麵", "ランチ",
    "ディナー", "ごはん", "食事", "ラーメン", "점심", "저녁", "식사", "라면", "밥", "almuerzo", "comida", "cena", "fideos"]],
  ["cup", ["咖啡", "茶", "喝水", "coffee", "drink water", "コーヒー", "お茶", "水を飲", "커피", "차 마시", "물 마시", "café", "tomar agua"]],
  ["bottle", ["水壶", "补水", "water bottle", "hydrat", "水壺", "補水", "水筒", "물병", "botella", "hidrat"]],
  ["apple", ["饮食", "减肥", "减脂", "节食", "水果", "卡路里", "热量", "营养", "dieting", "calorie", "fruit", "nutrition", "飲食", "減肥", "減脂", "節食", "熱量", "營養",
    "ダイエット", "カロリー", "果物", "栄養", "다이어트", "칼로리", "과일", "영양", "dieta", "caloría", "fruta", "nutrición"]],
  ["headphones", ["听力", "播客", "音乐", "跟读", "口语", "listening", "podcast", "music", "speaking", "聽力", "音樂", "跟讀", "口說", "リスニング", "ポッドキャスト", "音楽",
    "シャドーイング", "スピーキング", "듣기", "팟캐스트", "음악", "말하기", "escuchar", "pódcast", "música", "conversación"]],
  ["cards", ["单词", "背", "复习", "vocab", "flashcard", "review", "單字", "複習", "単語", "暗記", "復習", "단어", "암기", "복습", "vocabulario", "repasar", "repaso",
    "tarjetas"]],
  ["envelope", ["邮件", "回信", "写信", "email", "mail", "letter", "郵件", "寫信", "メール", "手紙", "이메일", "메일", "편지", "correo", "carta"]],
  // 毕业、汇报排在「写」「报告」「学」前面。
  ["gradcap", ["毕业", "学位", "答辩", "graduat", "畢業", "學位", "答辯", "卒業", "졸업", "학위", "gradua", "titulación"]],
  ["easel", ["汇报", "演讲", "幻灯片", "述职", "路演", "ppt", "presentation", "slides", "keynote", "匯報", "演講", "簡報", "投影片", "述職", "プレゼン", "発表", "슬라이드",
    "발표", "프레젠테이션", "presentación", "diapositiva"]],
  ["pencil", ["作业", "论文", "写", "练", "题", "测验", "数学", "算数", "homework", "essay", "paper", "write", "practice", "作業", "論文", "寫", "練", "題", "測驗", "數學",
    "宿題", "レポート", "練習", "問題", "숙제", "과제", "논문", "연습", "문제", "수학", "tarea", "ensayo", "escribir", "ejercicio", "practicar", "matemáticas"]],
  // 面试配简历：日历物件上印着"24"，配给 26 号的面试像写错了日子。
  ["document", ["简历", "面试", "一面", "二面", "三面", "终面", "文档", "报告", "合同", "材料", "resume", "interview", "document", "report", "contract", "履歷", "面試",
    "文件", "報告", "合約", "資料", "履歴書", "面接", "書類", "報告書", "契約", "이력서", "면접", "문서", "보고서", "계약", "currículum", "entrevista", "documento", "informe",
    "contrato"]],
  ["book", ["读", "书", "学", "课", "考", "雅思", "托福", "read", "book", "study", "class", "exam", "ielts", "toefl", "讀", "書", "學", "課", "考試", "読", "勉強",
    "授業", "試験", "독서", "책", "공부", "수업", "시험", "leer", "libro", "estudiar", "clase", "examen"]],
  ["shoe", ["跑", "散步", "走", "步数", "run", "walk", "steps", "步數", "ランニング", "散歩", "歩数", "달리기", "러닝", "산책", "걸음", "correr", "caminar", "pasos"]],
  ["dumbbell", ["健身", "运动", "锻炼", "瑜伽", "游泳", "gym", "workout", "exercise", "yoga", "swim", "運動", "鍛鍊", "ジム", "筋トレ", "ヨガ", "水泳", "헬스", "운동", "요가",
    "수영", "gimnasio", "ejercicio", "nadar", "entrenar"]],
  ["moon", ["睡", "午休", "冥想", "sleep", "nap", "meditat", "睡眠", "寝る", "昼寝", "瞑想", "수면", "낮잠", "명상", "dormir", "siesta", "medita"]],
  // 拉伸：「瑜伽」原来就归 dumbbell，没挪过来。
  ["yogamat", ["拉伸", "伸展", "stretch", "ストレッチ", "스트레칭", "estira"]],
  ["camera", ["拍", "照片", "photo", "camera", "写真", "撮影", "사진", "촬영", "foto", "cámara"]],
  ["plant", ["浇花", "植物", "花", "plant", "flower", "garden", "澆花", "水やり", "식물", "꽃", "물 주기", "planta", "flor", "jardín", "regar"]],
  ["umbrella", ["雨", "伞", "rainy", "umbrella", "傘", "우산", "비 오", "lluvia", "paraguas"]],
  // 搬家、租房、家人：排在吃饭、跑步、睡觉后面（「回家吃饭」是拉面）。
  ["house", ["搬家", "租房", "房租", "看房", "装修", "回家", "家人", "move house", "apartment", "裝修", "租屋", "引っ越し", "家賃", "実家", "이사", "월세", "mudanza", "alquiler"]],
  ["clock", ["提醒", "闹钟", "截止", "remind", "alarm", "deadline", "鬧鐘", "リマインド", "アラーム", "締め切り", "알림", "알람", "마감", "recordatorio", "alarma",
    "fecha límite", "早起", "起床", "晨", "wake up", "morning", "早起き", "朝", "기상", "아침", "madrugar", "levantarme"]],
  // 理财几件排在 coins 前面：「钱包」比「钱」具体。只收 coins 没有的词。
  ["piggy", ["储蓄", "攒钱", "存钱罐", "savings", "piggy bank", "儲蓄", "攢錢", "貯金", "貯蓄", "저축", "적금", "hucha", "alcancía"]],
  ["wallet", ["钱包", "付款", "支付", "wallet", "payment", "錢包", "財布", "支払い", "지갑", "결제", "cartera", "billetera"]],
  ["calculator", ["计算", "报税", "个税", "退税", "纳税", "taxes", "tax return", "calculat", "計算", "報稅", "個稅", "退稅", "確定申告", "税金", "세금", "계산", "연말정산",
    "impuesto"]],
  ["barchart", ["股票", "基金", "投资", "收益", "涨幅", "上涨", "增长", "业绩", "stock", "invest", "portfolio", "投資", "漲幅", "上漲", "增長", "業績", "投資信託", "주식",
    "투자", "수익", "acciones", "inversi", "invertir"]],
  ["safe", ["保险", "密码", "保險", "密碼", "insurance", "password", "保険", "パスワード", "보험", "비밀번호", "póliza", "contraseña"]],
  ["coins", ["记账", "预算", "花销", "理财", "工资", "钱", "budget", "expense", "spend", "salary", "money", "記帳", "預算", "花銷", "理財", "薪水", "錢", "家計簿", "予算",
    "出費", "給料", "お金", "가계부", "예산", "지출", "월급", "돈", "presupuesto", "gasto", "sueldo", "dinero", "ahorro"]],
  ["calendar", ["日程", "日历", "会议", "schedule", "calendar", "meeting", "行事曆", "會議", "予定", "カレンダー", "会議", "일정", "캘린더", "회의", "agenda", "calendario",
    "reunión"]],
  ["checklist", ["清单", "待办", "计划", "打卡", "checklist", "to-do", "todo", "plan", "清單", "待辦", "計畫", "リスト", "やること", "計画", "목록", "할 일", "계획", "lista",
    "pendientes"]],
  ["pin", ["附近", "地图", "路线", "导航", "nearby", "map", "route", "direction", "地圖", "路線", "導航", "近く", "地図", "ルート", "근처", "지도", "경로", "cerca", "mapa",
    "ruta"]],
  ["globe", ["新闻", "上网", "搜索", "news", "search", "新聞", "搜尋", "ニュース", "検索", "뉴스", "검색", "noticias", "buscar"]],
  ["bulb", ["想法", "灵感", "点子", "创意", "idea", "inspiration", "靈感", "點子", "創意", "アイデア", "ひらめき", "아이디어", "영감", "inspiración"]],
  // 上班排最后：「工作会议」先归 calendar。
  ["briefcase", ["上班", "工作", "加班", "入职", "辞职", "跳槽", "通勤", "office", "career", "commut", "入職", "辭職", "仕事", "出勤", "残業", "転職", "출근", "업무", "직장",
    "이직", "야근", "trabajo", "oficina", "empleo"]],
];

/** 按事情的名字挑一件黏土物件（/cards/obj/<名字>.webp），挑不出来就是 null。越具体的词排越前面。 */
export function guessObject(text: string): string | null {
  const lowered = text.toLowerCase();
  for (const [object, words] of OBJECT_WORDS) if (words.some((word) => lowered.includes(word))) return object;
  return null;
}

/** 这几种按钮的意思是「做完了」：做成按住完成的键帽。按钮上的字是 Sofy 写的，中文为主，常见的英文说法也认。 */
export function isCompletion(title: string): boolean {
  if (["完成", "做完", "好了", "打卡", "搞定", "交了", "到了", "读完", "练完"].some((word) => title.includes(word))) return true;
  const lowered = title.toLowerCase();
  return ["done", "finished", "complete", "check in", "checked in", "submitted", "arrived"].some((word) => lowered.includes(word));
}

/** 「连续 6 天」那条事实的标签。 */
export function isStreakLabel(label: string): boolean {
  return label.includes("连续") || label.includes("坚持") || label.toLowerCase().includes("streak");
}

/** 卡上写着的连续天数（事实里的「连续 6 天」「已坚持 12 天」「6 days」）。 */
export function streakOf(card: Card): number | null {
  for (const block of card.blocks) {
    if (block.type !== "facts") continue;
    for (const fact of block.rows) {
      if (!isStreakLabel(fact.label)) continue;
      const match = /(\d+)\s*(?:天|[Dd]ays?)/.exec(fact.value);
      if (match) return Number(match[1]);
    }
  }
  return null;
}

/** 色场上的大字写什么：钟点、几号，或者原样的字（钟贴纸、取件码）。 */
export type BigTime = { kind: "clock"; date: Date } | { kind: "day"; date: Date } | { kind: "text"; text: string };

/** 一张事卡的样子，字由界面层按语言写。 */
export interface EventCore {
  tone: Tone;
  time: BigTime;
  /** 大字写的是几号（全天的日程、日历贴纸），后面跟「日」。 */
  allDay: boolean;
  /** 大字写的是取件码。 */
  isTicket: boolean;
  /** 这件事的时刻：眉上哪天、还有多久都按它。 */
  date?: Date;
  /** 按哪个时区说「今晚」「几点」；undefined 是这台设备的。 */
  zone?: string;
}

/** 是不是事卡：带日程、本机提醒，或者贴纸是钟、日历、取件码；在追的事有自己的倒计时，是图卡。 */
export function eventCore(card: Card): EventCore | null {
  if (card.key?.startsWith("goal-") || card.blocks.some((block) => block.type === "goal")) return null;
  const sticker = card.sticker;
  const stickerIsEvent = sticker?.kind === "calendar" || sticker?.kind === "clock" || sticker?.kind === "ticket";
  if (!card.event && !card.remind && !stickerIsEvent) return null;
  const tone = guessTone(card.title + (card.detail ?? ""));
  if (card.event) {
    const zone = validZone(card.event.timezone);
    const date = card.event.start;
    return { tone, time: card.event.allDay ? { kind: "day", date } : { kind: "clock", date }, allDay: card.event.allDay, isTicket: false, date, ...(zone ? { zone } : {}) };
  }
  if (card.remind) {
    return { tone, time: { kind: "clock", date: card.remind.at }, allDay: false, isTicket: false, date: card.remind.at };
  }
  const at = card.at;
  switch (sticker?.kind) {
    case "clock":
      return { tone, time: { kind: "text", text: sticker.time }, allDay: false, isTicket: false, ...(at ? { date: at } : {}) };
    case "ticket":
      return { tone, time: { kind: "text", text: sticker.code }, allDay: false, isTicket: true, ...(at ? { date: at } : {}) };
    case "calendar": {
      const day = isoDay(sticker.date);
      // 卡的头一天（at）和贴纸那天不是同一天：这是一段日子（赛程、行程），不是到点的一件事，不当事卡。
      if (at && day && !sameLocalDay(at, day)) return null;
      const date = day ?? at;
      return { tone, time: day ? { kind: "day", date: day } : { kind: "text", text: sticker.date }, allDay: true, isTicket: false, ...(date ? { date } : {}) };
    }
    default:
      return { tone, time: at ? { kind: "clock", date: at } : { kind: "text", text: "" }, allDay: false, isTicket: false, ...(at ? { date: at } : {}) };
  }
}

export function isEventCard(card: Card): boolean {
  return eventCore(card) !== null;
}

/** 离这件事还有多久（过了一小时以上、没有日子的是 null）。 */
export function eventCountdown(core: EventCore, now: Date): Countdown | null {
  return core.date ? countdownUntil(core.date, now) : null;
}
