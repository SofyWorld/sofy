import Foundation

// 卡片样子。
// 一张卡挑一种样子（编号 form id），样子定了内容层怎么排、点一下做什么；字段是通用的（数、一串数、几条、几行），
// 不带场景词。App 按 body 选一种可复用的版式画，不是 167 个文件：几种样子共用一个版式，靠 id 微调。
// 数据从哪来见 CardFormMap：后端给了样子信封就照信封，没给就把现有的内容块（CardBody）映射到最接近的一种，映射不上走兜底版。

/// 一张卡的样子：编号和这种样子要的数据。
public struct CardForm: Equatable, Sendable {
    /// 样子库编号，比如 "1.1.1"。
    public let id: String
    public let body: Body
    /// 信封里右下角按钮上的字（「背一个」「取到了」）；nil 用这种样子的默认字。
    public var buttonText: String?

    public init(id: String, body: Body, buttonText: String? = nil) {
        self.id = id
        self.body = body
        self.buttonText = buttonText
    }

    /// 已经做好版式的样子。其余的样子先走兜底版（还没移植）。
    public static let built = Set<String>([
        "1.1.1", "1.1.2", "1.1.3", "1.2.1", "1.3.3", "1.4.1", "1.7.3", "1.7.6",
        "2.1.1", "2.1.2", "2.1.3", "2.1.4", "2.1.8", "2.2.1", "2.2.3", "2.2.5", "2.3.1", "2.3.2", "2.5.5",
        "3.1.1", "4.1.2", "5.1.2", "6.1.10",
        "1.2.2", "1.2.4", "1.2.5", "1.2.7", "1.3.1", "1.3.2", "1.3.4", "1.4.5", "1.4.7", "1.5.1", "1.7.1",
        "2.1.6", "2.2.2", "2.3.3", "2.3.5", "2.4.2", "2.5.4", "6.2.7", "3.1.3",
        "1.1.5", "1.1.7", "1.1.9", "1.1.10", "1.2.3", "1.2.6", "1.3.6", "1.3.8", "1.4.6", "1.5.3",
        "2.1.9", "2.1.12", "2.4.1", "2.5.1", "2.5.2", "2.5.3", "2.1.5",
    ]).union(More.built)

    public enum Body: Equatable, Sendable {
        /// 1.1.1 大数加迷你走势：大数在标题，下面一条一天里怎么涨上来的线，拖着读几点到多少。
        case spark(Spark)
        /// 1.1.2 环形进度：做了几个、一共几个，点按钮记一个。
        case ring(Ring)
        /// 1.1.3 进度条：攒到多少、目标多少，点一下看还差多少。
        case progress(Progress)
        /// 1.2.1 几个数并排：两到四列，点一列看它和上期比。
        case columns(Columns)
        /// 1.3.3 按天按月的柱：最后一根是本期，点一根看那期。
        case bars(Bars)
        /// 1.4.1 横条排行：两到四行，点一行看它的说明。
        case ranking(Ranking)
        /// 1.7.3 打卡格：之前二十天做没做，点今天那格打卡。
        case checkin(Checkin)
        /// 1.7.6 地图上的点：你的位置和两到四个地方，点一个针看这一家。
        case places(Places)
        /// 2.1.1 一句大字：一两行大字，有时间就放「提醒我」。
        case headline(Headline)
        /// 2.1.2 一个大数：分数、钟点或号码，翻面看分项或交给 App。
        case figure(Figure)
        /// 2.1.3 一个词加注释：词、音标、一句意思，点「听一遍」。
        case word(Word)
        /// 2.1.4 一句引语：点一下看出处。
        case quote(Quote)
        /// 2.1.8 优惠券：面额、倒计时，点「去用」露出条码。
        case coupon(Coupon)
        /// 2.2.1 要点：编号的几条，点一条看它的说明。
        case points(Points)
        /// 2.2.3 键值信息：几行属性，有地点放「导航」。
        case pairs(Pairs)
        /// 2.2.5 待办：几件事，点一件勾掉。
        case todo(Todo)
        /// 2.3.1 步骤：三步以内，现在在第几步，「开始」交给 App。
        case steps(Steps)
        /// 2.3.2 时间线：几件事按钟点排，点一件看它的说明。
        case timeline(Timeline)
        /// 2.5.5 月历标记：一个月的格子按数据排，圈出几天。
        case month(Month)
        /// 3.1.1 铺满做底：一张真照片，角上按钮交出去。
        case photo(Photo)
        /// 4.1.2 一段短片：封面铺满，点中间播放。
        case clip(Clip)
        /// 5.1.2 一段节目：波形，从上次听到的地方接着听。
        case episode(Episode)
        /// 6.1.10 条目卡：封面、名字、评分，点一下翻到简介。
        case entry(Entry)
        /// 1.3.1 折线带参考线、1.3.2 累计曲线：一条线，可以带一条目标线或计划线，拖着读每一期。
        case line(Line)
        /// 1.2.2 几个小环：两三个环各自做了多少。
        case rings([Meter])
        /// 1.2.5 子弹图、1.4.5 哑铃图、1.4.7 漏斗：一行一项的量，按 id 画成条、前后两点或一层层收窄。
        case meters(Meters)
        /// 1.5.1 环图：一个总数分成几块。
        case donut(Donut)
        /// 2.2.2 关键词标签、2.3.3 排名：几个词或几项，点一个看说明。
        case tags(Tags)
        /// 2.3.5 状态追踪：几站，到哪一站了。
        case tracker([Stage])
        /// 2.4.2 分组清单：两组以内的小清单，点一项勾掉。
        case groups([ItemGroup])
        /// 2.5.4 选择题：几个选项，点一个看对不对。
        case choice(Choice)
        /// 2.1.6 分格数字：离那天还有几天，翻过来是那天几点。
        case countdown(Countdown)
        /// 6.2.7 当前天气：今天和明天，点一下切换。
        case weather(Weather)
        /// 1.7.1 表格：几列几行的小格子，点一格看说明。
        case table(Table)
        /// 1.2.4 小图并排：每行一条小走势加变化。1.2.7 行情列表：每行价钱加涨跌。
        case minis(Minis)
        /// 3.1.3 抠出来的物件：这件事的黏土物件当主角，铺在卡中间（没有关键数字、也没有图时）。
        case cutout(String?)
        // 第三批（数据在 CardFormKinds3.swift）：
        case scale(Scale) /// 1.1.7 渐变刻度
        case arc(Arc) /// 1.1.9 日出日落弧
        case moon(Moon) /// 1.1.10 月相
        case radar(Radar) /// 1.2.3 雷达图
        case clocks([WorldClock]) /// 1.2.6 世界时钟
        case waterfall(Waterfall) /// 1.3.6 瀑布图
        case ranks(Ranks) /// 1.3.8 名次升降
        case hundred(Hundred) /// 1.5.3 百格图
        case outline([Section]) /// 2.4.1 缩进目录
        case compare(Compare) /// 2.5.1 对照表
        case options(Options) /// 2.5.2 二选一两栏
        case proscons(ProsCons) /// 2.5.3 优缺点两列
        case file(FileItem) /// 2.1.9 文件卡
        case queue(Queue) /// 2.1.12 排队取号
        case vertical(Vertical) /// 2.1.5 竖排文字
        case more(More) /// 第四批起的样子（CardFormMore.swift）
    }

    // MARK: 数据

    public struct Spark: Equatable, Sendable {
        public var series: [Double]
        public var unit: String
        /// 第一个点的钟点（一天里第几分钟）和相邻两点隔几分钟。
        public var startMinute: Int
        public var stepMinutes: Int
        public init(series: [Double], unit: String, startMinute: Int, stepMinutes: Int) {
            self.series = series
            self.unit = unit
            self.startMinute = startMinute
            self.stepMinutes = stepMinutes
        }
    }

    public struct Ring: Equatable, Sendable {
        public var done: Int
        public var total: Int
        public var itemName: String
        public var doneText: String?
        /// 1.1.5 象形图一格叫什么（「杯」）；环形进度没有。
        public var measure: String?
        public init(done: Int, total: Int, itemName: String, doneText: String? = nil, measure: String? = nil) {
            self.done = done
            self.total = total
            self.itemName = itemName
            self.doneText = doneText
            self.measure = measure
        }
    }

    public struct Progress: Equatable, Sendable {
        public var current: Double
        public var target: Double
        public var format: NumberFormat
        public var unit: String?
        public var remainingLead: String
        public var remainingText: String
        public var paceText: String
        public var photo: String?
        public init(current: Double, target: Double, format: NumberFormat, unit: String? = nil, remainingLead: String,
                    remainingText: String, paceText: String, photo: String? = nil) {
            self.current = current
            self.target = target
            self.format = format
            self.unit = unit
            self.remainingLead = remainingLead
            self.remainingText = remainingText
            self.paceText = paceText
            self.photo = photo
        }
        /// 完成了几成（0...1）。
        public var fraction: Double { target > 0 ? min(max(current / target, 0), 1) : 0 }
    }

    public enum NumberFormat: String, Equatable, Sendable {
        case integer, decimal = "1dp", money, percent, time
    }

    public enum Trend: String, Equatable, Sendable { case up, down, flat }

    public struct Column: Equatable, Sendable {
        public var label: String
        public var value: Double
        public var trend: Trend?
        public var detail: String?
        public init(label: String, value: Double, trend: Trend? = nil, detail: String? = nil) {
            self.label = label
            self.value = value
            self.trend = trend
            self.detail = detail
        }
    }

    public struct Columns: Equatable, Sendable {
        public var items: [Column]
        public var format: NumberFormat
        /// 变化最大的那一列，标红。
        public var highlight: Int?
        public init(items: [Column], format: NumberFormat, highlight: Int? = nil) {
            self.items = items
            self.format = format
            self.highlight = highlight
        }
    }

    public struct Bars: Equatable, Sendable {
        /// 按时间排，最后一个是本期。
        public var items: [Column]
        public var format: NumberFormat
        /// 点中某期时大数上面写「{label}{verb}」。
        public var verb: String
        /// 1.3.4 正负柱：正的、负的各叫什么（「赚了」「亏了」）；有它就以零为界上下画。
        public var signed: (positive: String, negative: String)?
        public init(items: [Column], format: NumberFormat, verb: String, signed: (positive: String, negative: String)? = nil) {
            self.items = items
            self.format = format
            self.verb = verb
            self.signed = signed
        }

        public static func == (lhs: Bars, rhs: Bars) -> Bool {
            lhs.items == rhs.items && lhs.format == rhs.format && lhs.verb == rhs.verb
                && lhs.signed?.positive == rhs.signed?.positive && lhs.signed?.negative == rhs.signed?.negative
        }
    }

    public struct RankItem: Equatable, Sendable {
        public var icon: String?
        /// 这一项叫什么（吃饭、打车）：没有图时行首画它的头一个字。
        public var label: String?
        public var value: Double
        public var valueText: String
        public var detail: String
        public init(icon: String? = nil, label: String? = nil, value: Double, valueText: String, detail: String) {
            self.icon = icon
            self.label = label
            self.value = value
            self.valueText = valueText
            self.detail = detail
        }

        /// 行首没有图时画的那个字：名目的头一个字；名目是数字、日期开头（「11/5」）或者没有就不画字。
        public var initial: String? {
            guard let first = label?.trimmingCharacters(in: .whitespaces).first, !first.isNumber, !first.isPunctuation, !first.isSymbol else { return nil }
            return String(first)
        }
    }

    public struct Ranking: Equatable, Sendable {
        public var items: [RankItem]
        public var highlight: Int
        public init(items: [RankItem], highlight: Int = 0) {
            self.items = items
            self.highlight = highlight
        }
    }

    public struct Checkin: Equatable, Sendable {
        public var streak: Int
        /// 今天之前的天，从早到晚；最多 20 天，不足的按没做补。
        public var history: [Bool]
        public var doneToday: Bool
        public var pendingLabel: String
        public var doneLabel: String
        public init(streak: Int, history: [Bool], doneToday: Bool, pendingLabel: String, doneLabel: String) {
            self.streak = streak
            self.history = history
            self.doneToday = doneToday
            self.pendingLabel = pendingLabel
            self.doneLabel = doneLabel
        }

        /// 格子里画的二十天：最后二十天，不够在前面补没做。
        public var days: [Bool] {
            let tail = Array(history.suffix(Self.span))
            return Array(repeating: false, count: Self.span - tail.count) + tail
        }

        public static let span = 20
    }

    public struct Coordinate: Equatable, Sendable {
        public var lat: Double
        public var lng: Double
        public init(lat: Double, lng: Double) {
            self.lat = lat
            self.lng = lng
        }
    }

    public struct Place: Equatable, Sendable {
        public var location: Coordinate
        public var distanceText: String
        public var detail: String
        public var name: String?
        public init(location: Coordinate, distanceText: String, detail: String, name: String? = nil) {
            self.location = location
            self.distanceText = distanceText
            self.detail = detail
            self.name = name
        }
    }

    public struct Places: Equatable, Sendable {
        public var origin: Coordinate?
        public var places: [Place]
        /// 首屏亮的那一个（标红）。
        public var primary: Int
        public init(origin: Coordinate?, places: [Place], primary: Int = 0) {
            self.origin = origin
            self.places = places
            self.primary = primary
        }
    }

    /// 去办的按钮：交给谁、按钮上的字、交出去以后左下角说什么。
    public struct Handoff: Equatable, Sendable {
        public enum Kind: String, Equatable, Sendable { case remind, open, navigate, save, checkin, call, share }
        public var kind: Kind
        public var text: String
        /// 交给哪个 App 的链接（open、checkin、call）。
        public var url: String?
        /// 导航去哪。
        public var place: Coordinate?
        public var placeName: String?
        /// 提醒在哪一刻（remind）。
        public var at: Date?
        public var doneLabel: String?
        public init(kind: Kind, text: String, url: String? = nil, place: Coordinate? = nil, placeName: String? = nil,
                    at: Date? = nil, doneLabel: String? = nil) {
            self.kind = kind
            self.text = text
            self.url = url
            self.place = place
            self.placeName = placeName
            self.at = at
            self.doneLabel = doneLabel
        }
    }

    public struct Headline: Equatable, Sendable {
        public var text: String
        public var handoff: Handoff?
        public init(text: String, handoff: Handoff? = nil) {
            self.text = text
            self.handoff = handoff
        }
    }

    public struct Figure: Equatable, Sendable {
        public enum Kind: String, Equatable, Sendable { case score, clock, code }
        public var kind: Kind
        public var subline: String?
        public var breakdown: [Column]
        public var handoff: Handoff?
        public init(kind: Kind, subline: String? = nil, breakdown: [Column] = [], handoff: Handoff? = nil) {
            self.kind = kind
            self.subline = subline
            self.breakdown = breakdown
            self.handoff = handoff
        }
    }

    public struct Word: Equatable, Sendable {
        public var word: String
        public var phonetic: String?
        public var meaning: String
        public var audio: String?
        public var playingNote: String?
        public init(word: String, phonetic: String? = nil, meaning: String, audio: String? = nil, playingNote: String? = nil) {
            self.word = word
            self.phonetic = phonetic
            self.meaning = meaning
            self.audio = audio
            self.playingNote = playingNote
        }
    }

    public struct Quote: Equatable, Sendable {
        public var text: String
        public var source: String
        public var sourceNote: String?
        public init(text: String, source: String, sourceNote: String? = nil) {
            self.text = text
            self.source = source
            self.sourceNote = sourceNote
        }
    }

    public struct Coupon: Equatable, Sendable {
        public var code: String
        public var expiresAt: Date
        public var codeNote: String?
        public init(code: String, expiresAt: Date, codeNote: String? = nil) {
            self.code = code
            self.expiresAt = expiresAt
            self.codeNote = codeNote
        }
    }

    public struct Point: Equatable, Sendable {
        public var text: String
        public var detail: String?
        public init(text: String, detail: String? = nil) {
            self.text = text
            self.detail = detail
        }
    }

    public struct Points: Equatable, Sendable {
        public var items: [Point]
        public var highlight: Int?
        public init(items: [Point], highlight: Int? = nil) {
            self.items = items
            self.highlight = highlight
        }
    }

    public struct Pair: Equatable, Sendable {
        public var key: String
        public var value: String
        public init(key: String, value: String) {
            self.key = key
            self.value = value
        }
    }

    public struct Pairs: Equatable, Sendable {
        public var rows: [Pair]
        public var handoff: Handoff?
        public init(rows: [Pair], handoff: Handoff? = nil) {
            self.rows = rows
            self.handoff = handoff
        }
    }

    public struct TodoItem: Equatable, Sendable {
        public var text: String
        public var tag: String?
        public var tagRed: Bool
        public var done: Bool
        public init(text: String, tag: String? = nil, tagRed: Bool = false, done: Bool = false) {
            self.text = text
            self.tag = tag
            self.tagRed = tagRed
            self.done = done
        }
    }

    public struct Todo: Equatable, Sendable {
        public var items: [TodoItem]
        public var unit: String?
        public var allDoneText: String?
        public init(items: [TodoItem], unit: String? = nil, allDoneText: String? = nil) {
            self.items = items
            self.unit = unit
            self.allDoneText = allDoneText
        }
    }

    public struct Steps: Equatable, Sendable {
        public var steps: [String]
        /// 现在在第几步（从 0 起）；之前的是做完的。
        public var current: Int
        /// 第一行是第几步（步骤多于三步时只放现在这步附近的三步）。
        public var first: Int
        public var handoff: Handoff?
        public init(steps: [String], current: Int, first: Int = 0, handoff: Handoff? = nil) {
            self.steps = steps
            self.current = current
            self.first = first
            self.handoff = handoff
        }
    }

    public struct Event: Equatable, Sendable {
        public enum State: String, Equatable, Sendable { case past, now, next }
        public var time: String
        public var text: String
        public var state: State
        public var detail: String?
        public init(time: String, text: String, state: State, detail: String? = nil) {
            self.time = time
            self.text = text
            self.state = state
            self.detail = detail
        }
    }

    public struct Timeline: Equatable, Sendable {
        public var events: [Event]
        public init(events: [Event]) { self.events = events }
    }

    public struct Mark: Equatable, Sendable {
        public var day: Int
        public var note: String
        public var red: Bool
        public init(day: Int, note: String, red: Bool = false) {
            self.day = day
            self.note = note
            self.red = red
        }
    }

    public struct Month: Equatable, Sendable {
        public var year: Int
        public var month: Int
        public var marks: [Mark]
        /// 今天是这个月的第几天（不在这个月是 nil）。
        public var today: Int?
        public init(year: Int, month: Int, marks: [Mark], today: Int? = nil) {
            self.year = year
            self.month = month
            self.marks = marks
            self.today = today
        }
    }

    public struct Photo: Equatable, Sendable {
        public var image: String
        public var caption: String?
        public var handoff: Handoff?
        public init(image: String, caption: String? = nil, handoff: Handoff? = nil) {
            self.image = image
            self.caption = caption
            self.handoff = handoff
        }
    }

    public struct Entry: Equatable, Sendable {
        public var cover: String
        public var name: String
        public var score: Double?
        public var meta: String
        public var oneLine: String
        public var synopsis: String?
        public init(cover: String, name: String, score: Double? = nil, meta: String, oneLine: String, synopsis: String? = nil) {
            self.cover = cover
            self.name = name
            self.score = score
            self.meta = meta
            self.oneLine = oneLine
            self.synopsis = synopsis
        }
    }
}
