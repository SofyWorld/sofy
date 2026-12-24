import Foundation

// 第四批起的样子：CardForm.Body 里一个 more 装下（CardForm.swift 不再长），字段名照 forms.json。

extension CardForm {
    public enum More: Equatable, Sendable {
        case gauge(Gauge) /// 1.1.4 仪表盘
        case eta(Eta) /// 1.1.6 实时进度
        case compass(Compass) /// 1.1.8 罗盘
        case beforeAfter(BeforeAfter) /// 1.3.7 前后两点
        case formula(Formula) /// 2.1.7 公式
        case notice(Notice) /// 2.1.10 通知
        case transfer(Transfer) /// 2.1.11 转账
        case storedCard(StoredCard) /// 2.1.13 卡面
        case mail(Mail) /// 2.2.4 邮件预览
        case receipt(Receipt) /// 2.4.3 小票
        case devices([Device]) /// 2.5.6 设备开关格
        case badges([Badge]) /// 2.5.7 徽章墙
        case link(LinkPreview) /// 6.1.13 链接预览
        case contact(Contact) /// 6.1.14 名片
        case flight(Flight) /// 6.2.1 航班卡
        case stops(Stops) /// 6.2.3 站牌
        case convert(Convert) /// 6.2.4 换算
        case dictionary(Dictionary) /// 6.6.4 词典卡
        case candles(Candles) /// 1.3.5 K 线
        case linePair(LinePair) /// 1.3.9 几条线对比
        case layers(Layers) /// 1.3.10 堆叠面积
        case gantt(Gantt) /// 1.3.11 甘特条
        case agenda(Agenda) /// 1.3.12 日程块
        case stackDays(StackDays) /// 1.3.13 堆叠柱
        case stairs(Stairs) /// 1.3.14 阶梯线
        case ranges(Ranges) /// 1.3.15 区间柱
        case bands(Bands) /// 1.3.17 区间带
        case dual(Dual) /// 1.3.18 双轴图
        case histogram(Histogram) /// 1.4.3 直方图
        case sleepBar(SleepBar) /// 1.5.2 堆叠条
        case treemap([Tile]) /// 1.5.4 矩形树图
        case venn(Venn) /// 1.6.4 维恩图
        case heatmap(Heatmap) /// 1.7.2 日历热力图
        case scatter(Scatter) /// 1.7.4 散点
        case quadrant(Quadrant) /// 1.7.5 四象限
        case cycle(Cycle) /// 1.7.10 周期环
        case wave(Wave) /// 1.3.16 连续波形
        case standings([StandingRow]) /// 1.4.2 积分榜
        case rangeBar(RangeBar) /// 1.4.4 区间条
        case tree(Tree) /// 1.5.5 树状图
        case bracket(Bracket) /// 1.5.6 对阵图
        case sunburst(Sunburst) /// 1.5.7 旭日图
        case network(Network) /// 1.6.1 关系图
        case chain(Chain) /// 1.6.2 因果链
        case sankey(Sankey) /// 1.6.3 桑基图
        case districts([District]) /// 1.7.7 热力地图
        case route(Route) /// 1.7.8 路线图
        case dayClock(DayClock) /// 1.7.9 24 小时钟面
        case dialogue(Dialogue) /// 2.3.4 一段对话
        case mindmap(Mindmap) /// 2.6.1 思维导图
        case lineStrip(LineStrip) /// 6.2.2 线路条
        case weatherStrip(WeatherStrip) /// 6.2.5 天气条
        case score(Score) /// 6.2.6 比分
        case breath(Breath) /// 呼吸圈（forms.json 里编号是「新」）
        case portrait(Portrait) /// 3.1.4 头像
        case qrCode(QRCode) /// 3.1.5 二维码
        case albums([Snap]) /// 3.2.1 宫格
        case pile(Pile) /// 3.2.2 一摞
        case faces(Faces) /// 3.2.3 一排头像
        case photoPair(PhotoPair) /// 3.2.4 前后两张对照
        case collage([Snap]) /// 3.2.5 拼贴
        case groupBuy(GroupBuy) /// 3.2.6 拼团
        case wallet(Wallet) /// 3.2.7 卡包
        case swipe(Swipe) /// 3.3.1 左右滑
        case stepper(Stepper) /// 3.3.2 分步图
        case timelapse([Snap]) /// 3.3.3 时间推移
        case person(Person) /// 6.1.1 人物卡
        case place(Venue) /// 6.1.2 地点卡
        case ticket(Ticket) /// 6.1.3 票面
        case news(News) /// 6.1.9 新闻卡
        case product(Product) /// 6.1.11 商品卡
        case review(Review) /// 6.1.12 点评卡
        case cornerTimer(CornerTimer) /// 3.1.2 配在一角
        case hotspots(Hotspots) /// 3.4.1 一张图上标出局部
        case zoomDetails(ZoomDetails) /// 3.4.2 大图加细节
        case versus(Versus) /// 6.1.4 图文对照
        case faceoff(Faceoff) /// 卡面积木 faceoff：两方加中间一个钟点或比分（compose.layout）
        case placeMap(PlaceName) /// 卡面积木 map：只有地名，App 自己搜出位置画地图（compose.layout）
        case photoQuiz(PhotoQuiz) /// 6.1.5 认图题
        case podium([Snap]) /// 6.1.6 封面领奖台
        case itinerary(Itinerary) /// 6.1.7 图片时间线
        case floorPlan(FloorPlan) /// 6.1.8 照片标数
        case post(Post) /// 6.1.15 动态
        case order(Order) /// 6.1.16 订单卡
        case ride(Ride) /// 6.1.17 打车卡
        case priceTrend(PriceTrend) /// 6.4.1 图加走势
        case nowPlaying(NowPlaying) /// 6.6.1 正在播放
        case speakers(Speakers) /// 6.6.2 谁在说
        case translation(Translation) /// 6.6.3 翻译卡
        case shortSound(ShortSound) /// 5.1.1 几秒短音
        case voiceMemo(VoiceMemo) /// 5.1.5 语音留言
        case karaoke(Karaoke) /// 5.2.3 逐句同步
        case photoMap(PhotoMap) /// 3.5.1 照片地图
        case loop(Loop) /// 4.1.1 几秒循环
        case liveMatch(LiveMatch) /// 4.1.3 直播
        case course(Course) /// 4.2.1 带章节的长视频
        case clips([VideoClip]) /// 4.2.2 几段合集
        case series(Series) /// 4.2.3 剧集
        case dualVideo(DualVideo) /// 4.3.1 两段并排
        case liveAudio(LiveAudio) /// 5.1.3 直播
        case ambient(Ambient) /// 5.1.4 背景声
        case playlist(Playlist) /// 5.2.1 歌单
        case audiobook(Audiobook) /// 5.2.2 分章节的节目
        case pronounce(Pronounce) /// 5.3.1 两段对比
        case tracker(Tracker) /// 6.3.1 地图上走的点
        case appointment(Appointment) /// 6.3.2 日程加地点
        case locate(Locate) /// 6.3.3 位置卡
        case workout(Workout) /// 6.3.4 运动记录
        case videoCurve(VideoCurve) /// 6.5.1 视频加曲线
        case videoSteps(VideoSteps) /// 6.5.2 分段视频

        static let built: Set<String> = [
            "1.1.4", "1.1.6", "1.1.8", "1.3.7", "2.1.7", "2.1.10", "2.1.11", "2.1.13", "2.2.4",
            "2.4.3", "2.5.6", "2.5.7", "6.1.13", "6.1.14", "6.2.1", "6.2.3", "6.2.4", "6.6.4",
            "1.3.5", "1.3.9", "1.3.10", "1.3.11", "1.3.12", "1.3.13", "1.3.14", "1.3.15", "1.3.17",
            "1.3.18", "1.4.3", "1.5.2", "1.5.4", "1.6.4", "1.7.2", "1.7.4", "1.7.5", "1.7.10",
            "1.3.16", "1.4.2", "1.4.4", "1.5.5", "1.5.6", "1.5.7", "1.6.1", "1.6.2", "1.6.3",
            "1.7.7", "1.7.8", "1.7.9", "2.3.4", "2.6.1", "6.2.2", "6.2.5", "6.2.6", "新",
            "3.1.4", "3.1.5", "3.2.1", "3.2.2", "3.2.3", "3.2.4", "3.2.5", "3.2.6", "3.2.7",
            "3.3.1", "3.3.2", "3.3.3", "6.1.1", "6.1.2", "6.1.3", "6.1.9", "6.1.11", "6.1.12",
            "3.1.2", "3.4.1", "3.4.2", "6.1.4", "6.1.5", "6.1.6", "6.1.7", "6.1.8", "6.1.15",
            "6.1.16", "6.1.17", "6.4.1", "6.6.1", "6.6.2", "6.6.3", "5.1.1", "5.1.5", "5.2.3",
            "3.5.1", "4.1.1", "4.1.3", "4.2.1", "4.2.2", "4.2.3", "4.3.1", "5.1.3", "5.1.4",
            "5.2.1", "5.2.2", "5.3.1", "6.3.1", "6.3.2", "6.3.3", "6.3.4", "6.5.1", "6.5.2",
        ]
    }

    /// 一笔钱：数和币种（CNY 写 ¥）。
    public struct Money: Equatable, Sendable {
        public var value: Double
        public var currency: String
        public init(value: Double, currency: String = "CNY") { self.value = value; self.currency = currency }
    }

    public struct Gauge: Equatable, Sendable {
        public enum Level: String, Equatable, Sendable { case ok, mid, bad }
        public struct Band: Equatable, Sendable {
            public var from: Double
            public var to: Double
            public var level: Level
            public init(from: Double, to: Double, level: Level) { self.from = from; self.to = to; self.level = level }
        }
        public var value: Double
        public var readingName: String
        public var min: Double
        public var max: Double
        public var bands: [Band]
        public var sentText: String?
        public init(value: Double, readingName: String, min: Double, max: Double, bands: [Band], sentText: String? = nil) {
            self.value = value; self.readingName = readingName; self.min = min; self.max = max; self.bands = bands; self.sentText = sentText
        }
        /// 一个数在表盘上的位置（0...1）。
        public func position(_ number: Double) -> Double { max > min ? Swift.min(Swift.max((number - min) / (max - min), 0), 1) : 0 }
    }

    public struct Eta: Equatable, Sendable {
        /// 0...1。
        public var progress: Double
        public var remainingText: String
        public var verb: String
        public var etaText: String
        public var marker: String
        public var startText: String
        public var endText: String
        public var tapLabel: String
        public init(progress: Double, remainingText: String, verb: String, etaText: String, marker: String, startText: String, endText: String, tapLabel: String) {
            self.progress = progress; self.remainingText = remainingText; self.verb = verb; self.etaText = etaText
            self.marker = marker; self.startText = startText; self.endText = endText; self.tapLabel = tapLabel
        }
    }

    public struct Wind: Equatable, Sendable {
        /// 箭头指的方向：0 指北，顺时针度数。
        public var direction: Double
        public var title: String
        public var level: Int
        public var gust: Int?
        /// 预报那个时刻（点开后左下角）。
        public var when: String?
        public init(direction: Double, title: String, level: Int, gust: Int? = nil, when: String? = nil) {
            self.direction = direction; self.title = title; self.level = level; self.gust = gust; self.when = when
        }
    }

    public struct Compass: Equatable, Sendable {
        public var now: Wind
        public var later: Wind
        public var levelUnit: String
        public init(now: Wind, later: Wind, levelUnit: String) { self.now = now; self.later = later; self.levelUnit = levelUnit }
    }

    public struct Reading: Equatable, Sendable {
        public var value: Double
        public var when: String
        public var detail: String
        public init(value: Double, when: String, detail: String) { self.value = value; self.when = when; self.detail = detail }
    }

    public struct BeforeAfter: Equatable, Sendable {
        public var before: Reading
        public var after: Reading
        public var unit: String?
        public init(before: Reading, after: Reading, unit: String? = nil) { self.before = before; self.after = after; self.unit = unit }
    }

    public struct Formula: Equatable, Sendable {
        public var resultLabel: String
        public var constant: Double
        public var variableLabel: String
        public var variableName: String
        public var variableUnit: String?
        public var resultUnit: String
        public var values: [Double]
        public init(resultLabel: String, constant: Double, variableLabel: String, variableName: String, variableUnit: String? = nil, resultUnit: String, values: [Double]) {
            self.resultLabel = resultLabel; self.constant = constant; self.variableLabel = variableLabel; self.variableName = variableName
            self.variableUnit = variableUnit; self.resultUnit = resultUnit; self.values = values
        }
        /// 结果 = 常数 ÷ 变量，四舍五入到整数。
        public func result(_ value: Double) -> Int? { value == 0 ? nil : Int((constant / value).rounded()) }
    }

    public struct Notice: Equatable, Sendable {
        public var appName: String
        public var appIcon: String?
        public var iconLetter: String?
        public var time: String
        public var headline: String
        public var body: String?
        public var stacked: Bool
        public var handoff: Handoff
        public init(appName: String, appIcon: String? = nil, iconLetter: String? = nil, time: String, headline: String, body: String? = nil, stacked: Bool = false, handoff: Handoff) {
            self.appName = appName; self.appIcon = appIcon; self.iconLetter = iconLetter; self.time = time
            self.headline = headline; self.body = body; self.stacked = stacked; self.handoff = handoff
        }
    }

    public struct Transfer: Equatable, Sendable {
        public var heading: String
        public var amount: Money
        public var message: String?
        public var expiresAt: Date?
        public var appName: String
        public var handoff: Handoff
        public init(heading: String, amount: Money, message: String? = nil, expiresAt: Date? = nil, appName: String, handoff: Handoff) {
            self.heading = heading; self.amount = amount; self.message = message; self.expiresAt = expiresAt; self.appName = appName; self.handoff = handoff
        }
    }

    public struct StoredCard: Equatable, Sendable {
        public var cardName: String
        public var region: String?
        public var maskedNumber: String
        public var balanceLabel: String?
        public var balance: Money
        public var lowThreshold: Money?
        public var appName: String
        public var handoff: Handoff
        public init(cardName: String, region: String? = nil, maskedNumber: String, balanceLabel: String? = nil, balance: Money, lowThreshold: Money? = nil, appName: String, handoff: Handoff) {
            self.cardName = cardName; self.region = region; self.maskedNumber = maskedNumber; self.balanceLabel = balanceLabel
            self.balance = balance; self.lowThreshold = lowThreshold; self.appName = appName; self.handoff = handoff
        }
        public var isLow: Bool { lowThreshold.map { balance.value < $0.value } ?? false }
    }

    public struct Mail: Equatable, Sendable {
        public var sender: String
        public var senderAvatar: String?
        public var senderInitial: String?
        public var time: String
        public var subject: String
        public var preview: String
        public var handoff: Handoff
        public init(sender: String, senderAvatar: String? = nil, senderInitial: String? = nil, time: String, subject: String, preview: String, handoff: Handoff) {
            self.sender = sender; self.senderAvatar = senderAvatar; self.senderInitial = senderInitial; self.time = time
            self.subject = subject; self.preview = preview; self.handoff = handoff
        }
    }

    public struct Receipt: Equatable, Sendable {
        public struct Line: Equatable, Sendable {
            public var name: String
            public var amount: Double
            public init(name: String, amount: Double) { self.name = name; self.amount = amount }
        }
        public struct Person: Equatable, Sendable {
            public var initial: String
            public var name: String
            public var paid: Bool
            public init(initial: String, name: String, paid: Bool) { self.initial = initial; self.name = name; self.paid = paid }
        }
        public var total: Money
        public var perPerson: Money
        public var lines: [Line]
        public var people: [Person]
        public init(total: Money, perPerson: Money, lines: [Line], people: [Person]) { self.total = total; self.perPerson = perPerson; self.lines = lines; self.people = people }
    }

    public struct Device: Equatable, Sendable {
        public var name: String
        public var state: String
        public var canTurnOff: Bool
        public var deviceId: String?
        public init(name: String, state: String, canTurnOff: Bool, deviceId: String? = nil) { self.name = name; self.state = state; self.canTurnOff = canTurnOff; self.deviceId = deviceId }
    }

    public struct Badge: Equatable, Sendable {
        public var short: String
        public var got: Bool
        public var isNew: Bool
        public var detail: String?
        public init(short: String, got: Bool, isNew: Bool = false, detail: String? = nil) { self.short = short; self.got = got; self.isNew = isNew; self.detail = detail }
    }

    public struct LinkPreview: Equatable, Sendable {
        public var headline: String
        public var site: String
        public var thumb: String?
        public var handoff: Handoff
        public init(headline: String, site: String, thumb: String? = nil, handoff: Handoff) { self.headline = headline; self.site = site; self.thumb = thumb; self.handoff = handoff }
    }

    public struct Contact: Equatable, Sendable {
        public var avatar: String
        public var name: String
        public var role: String
        public var org: String?
        public init(avatar: String, name: String, role: String, org: String? = nil) { self.avatar = avatar; self.name = name; self.role = role; self.org = org }
    }

    public struct Flight: Equatable, Sendable {
        public var from: String
        public var to: String
        public var depart: String
        public var arrive: String
        public var status: String
        public var gate: String?
        public var arriveLines: String
        public var arriveLabel: String
        /// 飞机在弧线上的位置（0...1），没起飞是 0。
        public var progress: Double
        public init(from: String, to: String, depart: String, arrive: String, status: String, gate: String? = nil, arriveLines: String, arriveLabel: String, progress: Double = 0) {
            self.from = from; self.to = to; self.depart = depart; self.arrive = arrive; self.status = status; self.gate = gate
            self.arriveLines = arriveLines; self.arriveLabel = arriveLabel; self.progress = progress
        }
    }

    public struct Stops: Equatable, Sendable {
        public struct Row: Equatable, Sendable {
            public var name: String
            /// 还差几站（1...5），条上的车按它摆。
            public var left: Int
            public var leftText: String
            public var more: String
            public init(name: String, left: Int, leftText: String, more: String) { self.name = name; self.left = left; self.leftText = leftText; self.more = more }
        }
        public var rows: [Row]
        public var highlight: Int
        public init(rows: [Row], highlight: Int = 0) { self.rows = rows; self.highlight = highlight }
    }

    public struct Convert: Equatable, Sendable {
        public var fromName: String
        public var toName: String
        public var rate: Double
        public var amounts: [Double]
        public var rateText: String
        public init(fromName: String, toName: String, rate: Double, amounts: [Double], rateText: String) {
            self.fromName = fromName; self.toName = toName; self.rate = rate; self.amounts = amounts; self.rateText = rateText
        }
    }

    public struct Dictionary: Equatable, Sendable {
        public var lead: String?
        public var word: String
        public var phonetic: String?
        public var pos: String?
        public var meaning: String
        public var context: String
        public var contextSource: String
        public init(lead: String? = nil, word: String, phonetic: String? = nil, pos: String? = nil, meaning: String, context: String, contextSource: String) {
            self.lead = lead; self.word = word; self.phonetic = phonetic; self.pos = pos; self.meaning = meaning; self.context = context; self.contextSource = contextSource
        }
    }
}
