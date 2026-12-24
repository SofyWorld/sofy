import SwiftUI
import SofyWire

// MARK: 黏土物件

/// 物件库里的 3D 黏土物件（CardAssets/obj，和对话里卡片用的同一批）。只用来点出"这是件什么事"，删掉也读得懂；
/// 一屏最多三件。认不出是什么事就不放，不硬凑。
enum ClayObject: String, CaseIterable {
    case book, camera, cards, clock, cup, dumbbell, gift, headphones, moon, pencil, plane, plant, ramen, shoe, ticket, umbrella
    // 补的十件：插件各一件，技能认不出时也有物件可挑。
    case bulb, calendar, checklist, coins, document, envelope, globe, pin
    /// 上传托盘用的两件（照片、文件夹），不参与按名字挑。
    case folder, photos
    /// 打电话的事（给妈打电话）。
    case phone
    /// 健康数据插件一颗心。
    case heart
    /// 加量包，一节电池是多一个月的用量（三个月的包也是这一件，数字写在旁边）。原来用的杯子、礼物盒在主控台是喝水和快递，
    /// 礼物还像白送的。不参与按名字挑。
    case battery
    /// 设置里的通知开关、登录电脑。不参与按名字挑。
    case bell, laptop
    /// 按学习、兴趣、生活、健康、理财、工作六类补齐。
    /// 同一天删掉意思不明或重复的：sun（并进 clock）、pagoda、puzzle、bubble、paperplane（留 envelope）、batteries（留 battery）。
    case gradcap
    case gamepad, football, guitar, clapper, trophy
    case house
    case bottle, apple, yogamat
    case piggy, wallet, calculator, barchart, safe
    case briefcase, easel

    /// 按事情的名字挑一件，挑不出来就是 nil。越具体的词排越前面。标题、说明分开给，别拼成一串（KeywordText）。
    static func guess(_ parts: String?...) -> ClayObject? {
        // 名字是 Sofy 按他的语言写的：简繁中、英、日、韩、西的常见词都认，拉丁字母的词按整词认、带 * 的按词头认。
        let text = KeywordText(parts)
        return table.first { _, words in text.mentions(any: words) }?.0
    }

    /// 卡角画哪件：给了名字用名字，没给按标题猜。铃铛只是「这是个提醒」的通用记号，标题认得出是什么事就画那件事的
    static func corner(_ name: String?, title: String) -> String? {
        guard name == nil || name == ClayObject.bell.rawValue else { return name }
        return guess(title)?.rawValue ?? name
    }

    static let table: [(ClayObject, [String])] = [
        (.phone, ["电话", "打给", "视频通话", "call", "calls", "calling", "phone*", "facetime", "電話", "視訊", "打電話", "通話", "전화", "영상통화",
                  "llamar*", "llamada*", "videollamada*"]),
        // 排在「睡」「运动」前面：「步数、睡眠、心率」是健康数据，不是睡觉。
        (.heart, ["健康", "心率", "体检", "血压", "health*", "heart rate", "checkup*", "check-up*", "blood pressure", "心拍", "健診", "血圧", "건강", "심박",
                  "건강검진", "혈압", "salud", "ritmo cardiaco", "ritmo cardíaco", "chequeo*", "presión arterial"]),
        // 景点、寺庙的词原来归 pagoda（逛景点也是出门玩）。
        (.plane, ["机票", "航班", "飞", "出差", "旅行", "flight*", "trip", "trips", "travel*", "機票", "フライト", "飛行機", "出張", "항공", "비행기", "출장", "여행",
                  "vuelo*", "viaje*", "avión", "寺", "景点", "庙", "temple*", "sightseeing", "景點", "廟", "観光", "神社", "관광", "templo*", "turismo"]),
        (.ticket, ["电影", "演出", "演唱会", "门票", "车票", "展", "movie*", "film", "films", "concert*", "ticket*", "exhibition*", "電影", "演唱會", "門票", "車票",
                   "映画", "ライブ", "コンサート", "チケット", "展覧会", "영화", "공연", "콘서트", "티켓", "전시", "película*", "cine", "concierto*", "boleto*",
                   // 单数的 entrada 多半是门口（「Casillero de la entrada」是门口的快递柜），只认复数。
                   "entradas", "exposición"]),
        // 兴趣：排在「练」（pencil）、「跑」（shoe）、「拍」（camera）前面，「练吉他」「足球训练」「拍视频剪辑」认成兴趣那件。
        (.football, ["足球", "踢球", "soccer", "football", "fútbol", "サッカー", "축구"]),
        (.trophy, ["比赛", "冠军", "决赛", "联赛", "赛事", "奖杯", "tournament*", "championship*", "champion*", "比賽", "冠軍", "決賽", "聯賽", "賽事", "獎盃",
                   "試合", "優勝", "決勝", "경기", "결승", "우승", "torneo*", "campeonato*"]),
        (.gamepad, ["游戏", "打游戏", "手游", "game", "games", "gaming", "videogame*", "video game*", "遊戲", "ゲーム", "게임", "videojuego*"]),
        (.guitar, ["吉他", "尤克里里", "guitar*", "ukulele*", "ギター", "ウクレレ", "기타 연습", "우쿨렐레", "guitarra*"]),
        (.clapper, ["追剧", "剧集", "美剧", "韩剧", "日剧", "综艺", "剪辑", "拍视频", "vlog*", "tv show*", "series", "drama*", "追劇", "劇集", "綜藝", "剪輯",
                    "ドラマ", "動画編集", "드라마", "예능", "영상 편집", "serie"]),
        (.gift, ["快递", "取件", "包裹", "礼物", "生日", "package*", "parcel*", "deliver*", "pickup", "gift*", "birthday*", "快遞", "禮物", "荷物", "宅配",
                 "プレゼント", "誕生日", "택배", "소포", "선물", "생일", "paquete*", "envío*", "regalo*", "cumpleaños"]),
        // 不收单个「面」：「面试」「见面」会被认成吃面（字节面试配了一碗拉面）。
        (.ramen, ["吃饭", "约饭", "午饭", "晚饭", "拉面", "面条", "吃面", "餐", "lunch*", "dinner*", "meal*", "ramen", "noodle*", "吃飯", "約飯", "午飯",
                  "晚飯", "拉麵", "麵", "ランチ", "ディナー", "ごはん", "食事", "ラーメン", "점심", "저녁", "식사", "라면", "밥", "almuerzo*", "comida*", "cena",
                  "cenar", "fideos"]),
        (.cup, ["咖啡", "茶", "喝水", "coffee*", "drink water", "コーヒー", "お茶", "水を飲", "커피", "차 마시", "물 마시", "café", "tomar agua"]),
        (.bottle, ["水壶", "补水", "water bottle*", "hydrat*", "水壺", "補水", "水筒", "물병", "botella*", "hidrat*"]),
        // 饮食：排在 ramen 后面，「吃饭」「餐」还是拉面。
        (.apple, ["饮食", "减肥", "减脂", "节食", "水果", "卡路里", "热量", "营养", "diet", "diets", "dieting", "calorie*", "fruit*", "nutrition*", "飲食",
                  "減肥", "減脂", "節食", "熱量", "營養", "ダイエット", "カロリー", "果物", "栄養", "다이어트", "칼로리", "과일", "영양", "dieta*", "caloría*",
                  "fruta*", "nutrición"]),
        (.headphones, ["听力", "播客", "音乐", "跟读", "口语", "listen*", "podcast*", "music", "speaking", "聽力", "音樂", "跟讀", "口說", "リスニング",
                       "ポッドキャスト", "音楽", "シャドーイング", "スピーキング", "会話", "듣기", "팟캐스트", "음악", "말하기", "스피킹", "회화", "escuchar", "pódcast",
                       "música", "conversación", "conversation*", "耳机", "耳機", "headphone*", "earbud*", "イヤホン", "ヘッドホン", "이어폰", "헤드폰",
                       "auricular*", "audífono*"]),
        // 不收 review：简历、绩效、代码都叫 review（「Résumé review」配了单词卡）。
        (.cards, ["单词", "背", "复习", "vocab*", "flashcard*", "words", "單字", "複習", "単語", "暗記", "復習", "단어", "암기", "복습",
                  "vocabulario", "palabras", "repas*", "tarjetas"]),
        (.envelope, ["邮件", "回信", "写信", "email*", "mail*", "letter*", "郵件", "寫信", "メール", "手紙", "이메일", "메일", "편지", "correo*", "carta",
                     "cartas"]),
        // 毕业、汇报排在「写」（pencil）、「报告」（document）、「学」（book）前面：「毕业论文」「写汇报 PPT」认成这两件。
        (.gradcap, ["毕业", "学位", "答辩", "graduat*", "畢業", "學位", "答辯", "卒業", "졸업", "학위", "gradua*", "titulación"]),
        (.easel, ["汇报", "演讲", "幻灯片", "述职", "路演", "ppt", "presentation*", "slides", "pitch", "keynote", "匯報", "演講", "簡報", "投影片", "述職",
                  "プレゼン", "発表", "슬라이드", "발표", "프레젠테이션", "presentación*", "diapositiva*"]),
        // 周报是每周要写的东西，配笔；简历、报告配 document，一张技能清单里两件不重样。
        (.pencil, ["作业", "论文", "写", "练", "题", "测验", "数学", "算数", "周报", "homework", "essay*", "paper*", "write", "writes", "writing",
                   "practic*", "practis*", "weekly update*", "weekly report*", "作業", "論文", "寫", "練", "題", "測驗", "數學", "週報", "宿題",
                   "レポート", "練習", "問題", "숙제", "과제", "논문", "연습", "문제", "수학", "주간 보고", "tarea*", "ensayo*", "escrib*", "ejercicio*",
                   "matemática*", "reporte semanal"]),
        // 面试配简历：日历物件上印着"24"，配给 26 号的面试像写错了日子。
        (.document, ["简历", "面试", "一面", "二面", "三面", "终面", "文档", "报告", "合同", "材料", "resume", "résumé", "interview*", "document*",
                     "report*", "contract*", "cv", "履歷", "面試", "文件", "報告", "合約", "資料", "履歴書", "経歴書", "面接", "書類", "報告書", "契約", "이력서", "면접",
                     "문서", "보고서", "계약", "currículum", "curriculum", "entrevista*", "informe*", "contrato*"]),
        (.book, ["读", "书", "学", "课", "考", "雅思", "托福", "read", "reads", "reading", "book", "books", "study", "studies", "studying", "class",
                 "classes", "exam", "exams", "ielts", "toefl", "toeic", "讀", "書", "學", "課", "考試", "読", "勉強", "授業", "試験", "독서", "책", "읽",
                 "토익", "공부", "수업", "시험", "leer", "lectura*", "libro*", "estudi*", "clase*", "examen*"]),
        (.shoe, ["跑", "散步", "走", "步数", "run", "runs", "running", "jog*", "marathon*", "walk", "walks", "walking", "steps", "步數", "朝ラン",
                 "夜ラン", "ランニング", "マラソン", "散歩", "歩数", "달리기", "러닝", "마라톤", "산책", "걸음", "correr", "trotar", "maratón", "caminar",
                 "caminata*", "pasos"]),
        (.dumbbell, ["健身", "运动", "锻炼", "瑜伽", "游泳", "gym", "workout*", "work out", "exercise*", "yoga", "pilates", "swim*", "運動", "鍛鍊",
                     "ジム", "筋トレ", "ヨガ", "水泳", "헬스", "운동", "요가", "수영", "gimnasio", "ejercicio*", "nadar", "entrena*"]),
        (.moon, ["睡", "午休", "冥想", "sleep*", "bedtime", "nap", "naps", "meditat*", "睡眠", "寝る", "昼寝", "瞑想", "수면", "낮잠", "명상", "dormir",
                 "siesta", "medita*"]),
        // 拉伸：「瑜伽」「普拉提」原来就归 dumbbell，没挪过来。
        (.yogamat, ["拉伸", "伸展", "stretch*", "ストレッチ", "스트레칭", "estira*"]),
        (.camera, ["拍", "照片", "photo*", "camera*", "写真", "撮影", "사진", "촬영", "foto*", "cámara*"]),
        (.plant, ["浇花", "植物", "花", "plant*", "flower*", "garden*", "澆花", "水やり", "식물", "꽃", "물 주기", "planta*", "flor", "flores", "jardín",
                  "regar"]),
        (.umbrella, ["雨", "伞", "rain", "rainy", "umbrella*", "傘", "우산", "비 오", "lluvia*", "paraguas"]),
        // 搬家、租房、家人：排在吃饭、跑步、睡觉后面（「回家吃饭」是拉面）；「回家」「家人」整词才认，单个「家」到处都是（家务、专家）。
        (.house, ["搬家", "租房", "房租", "看房", "装修", "回家", "家人", "move house", "moving house", "rent", "apartment*", "house*", "裝修", "租屋",
                  "引っ越し", "家賃", "実家", "이사", "월세", "이삿", "mudanza*", "alquiler*", "casa"]),
        // 早起的词原来归 sun（并进闹钟）。
        (.clock, ["提醒", "闹钟", "截止", "remind*", "alarm*", "deadline*", "鬧鐘", "リマインド", "アラーム", "締め切り", "알림", "알람", "마감",
                  "recordatorio*", "alarma*", "fecha límite", "早起", "起床", "晨", "wake up", "morning*", "早起き", "朝", "기상", "아침", "madrugar",
                  "levantar*"]),
        // 理财几件排在 coins 前面：「钱包」「存钱罐」比「钱」具体。只收 coins 没有的词。
        (.piggy, ["储蓄", "攒钱", "存钱罐", "saving", "savings", "piggy bank*", "儲蓄", "攢錢", "貯金", "貯蓄", "저축", "적금", "hucha*", "alcancía*"]),
        (.wallet, ["钱包", "付款", "支付", "wallet*", "payment*", "pay", "錢包", "財布", "支払い", "지갑", "결제", "cartera*", "billetera*", "pago*"]),
        (.calculator, ["计算", "报税", "个税", "退税", "纳税", "tax", "taxes", "calculat*", "計算", "報稅", "個稅", "退稅", "確定申告", "税金", "세금", "계산",
                       "연말정산", "impuesto*", "calcul*"]),
        (.barchart, ["股票", "基金", "投资", "收益", "涨幅", "上涨", "增长", "业绩", "stock*", "invest*", "growth", "fund", "funds", "portfolio*", "投資",
                     "漲幅", "上漲", "增長", "業績", "株", "投資信託", "주식", "투자", "수익", "acciones", "inversi*", "invertir"]),
        (.safe, ["保险", "密码", "保險", "密碼", "insurance", "password*", "保険", "パスワード", "보험", "비밀번호", "póliza*", "contraseña*"]),
        (.coins, ["记账", "预算", "花销", "理财", "工资", "钱", "budget*", "expense*", "spend*", "spent", "salary", "money", "記帳", "預算", "花銷", "理財",
                  "薪水", "錢", "家計簿", "予算", "出費", "給料", "お金", "가계부", "예산", "지출", "월급", "돈", "presupuesto*", "gasto*", "sueldo*",
                  "dinero", "ahorr*"]),
        (.calendar, ["日程", "日历", "会议", "schedul*", "calendar*", "meeting*", "行事曆", "會議", "予定", "カレンダー", "会議", "일정", "캘린더", "회의",
                     "agenda*", "calendario*", "reunión"]),
        (.checklist, ["清单", "待办", "计划", "打卡", "checklist*", "to-do", "todo", "plan", "plans", "planning", "清單", "待辦", "計畫", "リスト",
                      "やること", "計画", "목록", "할 일", "계획", "lista*", "pendientes"]),
        (.pin, ["附近", "地图", "路线", "导航", "nearby", "map", "maps", "route*", "direction*", "地圖", "路線", "導航", "近く", "地図", "ルート", "근처",
                "지도", "경로", "cerca", "mapa*", "ruta*"]),
        (.globe, ["新闻", "上网", "搜索", "news", "search*", "新聞", "搜尋", "ニュース", "検索", "뉴스", "검색", "noticia*", "buscar"]),
        (.bulb, ["想法", "灵感", "点子", "创意", "idea*", "inspiration*", "靈感", "點子", "創意", "アイデア", "ひらめき", "아이디어", "영감", "inspiración"]),
        // 上班排最后：「work out」先归 dumbbell，「工作会议」先归 calendar。
        (.briefcase, ["上班", "工作", "加班", "入职", "辞职", "跳槽", "通勤", "work", "job", "jobs", "office", "career*", "commut*", "入職", "辭職", "仕事",
                      "出勤", "残業", "転職", "출근", "업무", "직장", "이직", "야근", "trabajo*", "oficina*", "empleo*"]),
    ]

    /// 认不出是什么事时轮着用的几件，都是不指向具体事情的东西。
    static let spare: [ClayObject] = [.bulb, .document, .checklist, .envelope, .coins, .globe, .pin]

    @MainActor fileprivate static var cache: [ClayObject: UIImage] = [:]

    @MainActor var image: UIImage? {
        if let cached = Self.cache[self] { return cached }
        guard let url = Bundle.main.url(forResource: rawValue, withExtension: "webp", subdirectory: "obj"),
              let image = UIImage(contentsOfFile: url.path) else { return nil }
        Self.cache[self] = image
        return image
    }
}

/// 一件黏土物件：压在卡角。用代码黏土渲染（Goop.metal），自带白边和投影。
/// 物件库原来的图只在调试页 `-clayLab` 里并排对照（GoopLab.swift）。
struct ClayObjectView: View {
    let object: ClayObject
    var size: CGFloat
    /// 不加白边和投影（事卡上，卡片规范不要模切的贴纸边）。
    var bare = false

    var body: some View {
        // 渲染出来的图四周留了白边和投影的地方，画大三成再收回原来的框，看上去和原来的图一样大。
        GoopObject(spec: object.goopSpec, size: (size * 1.3).rounded(), bare: bare)
            .frame(width: size, height: size)
    }
}
