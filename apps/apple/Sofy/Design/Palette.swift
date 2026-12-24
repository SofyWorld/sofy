import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

/// 颜色只有三类：中性色、图表的一个强调色、事卡的五个任务色。
/// 中性色管字、线和底；强调色只给一张卡里的那一个主角；任务色只铺在事卡的色场上。别处不冒出第四种颜色。
extension Color {
    // MARK: 中性色

    /// 墨色：标题、正文、用户气泡、主按钮。
    static let ink = Color(light: 0x111114, dark: 0xF2F2F4)
    /// 第二级的字：卡片里的正文、树和流程里的条目。
    static let ink2 = Color(light: 0x4A4B52, dark: 0xB8B9C0)
    /// 灰字：眉、说明、注释、单位、比较。
    static let mute = Color(light: 0x8B8C94, dark: 0x7D7E86)
    /// 线：列表里的分隔、图里的轨道。不当卡片边框用。
    static let line = Color(light: 0xE5E5EA, dark: 0x2A2A30)
    /// 底：胶囊按钮、Sofy 的气泡、卡片里嵌的一块。
    static let panel = Color(light: 0xF5F5F7, dark: 0x18181B)
    /// 卡片和图里配角的底色。
    static let card = Color(light: 0xFFFFFF, dark: 0x1E1E22)
    /// 页面底色：比卡片低一档，卡片靠投影浮起来，不靠边框。
    static let canvas = Color(light: 0xFBFBFA, dark: 0x0C0C0E)
    /// 主控台抽屉里要铺实底的页面（推进去的卡片详情）：和抽屉的玻璃看着一样深浅，推进去不变色。
    /// 玻璃底下是对话的页面底，量出来浅色约 F5F5F6、深色约 222223（模拟器截图取的边上空白）。
    /// 推的一路上后面那页不能透出来，玻璃是透的，得用实的。
    static let drawer = Color(light: 0xF5F5F6, dark: 0x222223)
    /// 贴上去的小纸片：贴纸的模切白边、票根、照片的白边。浅色是白纸；深色模式下白纸跟着变成深色的卡，
    /// 纸片比卡亮一档，看得出是另一张纸，不在一片黑里亮出一圈白框（深色模式下白纸卡上的字看不见）。
    static let slip = Color(light: 0xFFFFFF, dark: 0x2C2C32)
    /// 开关打开时的颜色：浅色是墨色；深色下墨色是白的，白的圆钮压在白的底上看不出开没开，换成系统的中灰。
    static let switchOn = Color(light: 0x111114, dark: 0x8E8E93)
    /// 永远是白底上的字（队标的白圆片、二维码底下）：不跟着深色模式变浅。
    static let inkOnWhite = Color(rgb: 0x111114)

    // MARK: 填充（墨色的几档透明度）

    /// 浅底：卡里的次按钮、胶囊、凹进去的轨道。
    static var fillSubtle: Color { ink.opacity(Fill.subtle) }
    /// 中底：图里没亮的部分、色场上的胶囊。
    static var fillRegular: Color { ink.opacity(Fill.regular) }
    /// 行与行之间的 1 点线、贴上去的图片的细边。
    static var divider: Color { ink.opacity(Fill.hairline) }

    // MARK: 强调色

    /// 图表的强调色：一张图里只有主角用它。
    static let accent = Color(light: 0x2F44FF, dark: 0x7383FF)

    init(light: UInt32, dark: UInt32) {
        self.init(UIColor { traits in
            UIColor(rgb: traits.userInterfaceStyle == .dark ? dark : light)
        })
    }

    init(rgb: UInt32) {
        self.init(UIColor(rgb: rgb))
    }
}

/// 天气卡那块天空的颜色：上浅下深，跟着天气走（晴是蓝天，雨是灰蓝，雪是冰灰）。天空是实物，深浅模式同一个色，上面的字一律白。
enum Sky: CaseIterable {
    case clear, partly, cloudy, rain, thunder, snow, fog, wind

    var colors: [Color] {
        switch self {
        case .clear: [Color(rgb: 0x3F95E4), Color(rgb: 0x86C2F0)]
        case .partly: [Color(rgb: 0x5B92C9), Color(rgb: 0x9DBFDD)]
        case .cloudy: [Color(rgb: 0x6F7D8C), Color(rgb: 0xA2ADB9)]
        case .rain: [Color(rgb: 0x43536A), Color(rgb: 0x768698)]
        case .thunder: [Color(rgb: 0x2F3449), Color(rgb: 0x5F6480)]
        case .snow: [Color(rgb: 0x7F98B0), Color(rgb: 0xB6C8D8)]
        case .fog: [Color(rgb: 0x7E868F), Color(rgb: 0xAEB4BA)]
        case .wind: [Color(rgb: 0x5F849E), Color(rgb: 0x9BB6C8)]
        }
    }

    var symbol: String {
        switch self {
        case .clear: "sun.max.fill"
        case .partly: "cloud.sun.fill"
        case .cloudy: "cloud.fill"
        case .rain: "cloud.heavyrain.fill"
        case .thunder: "cloud.bolt.rain.fill"
        case .snow: "cloud.snow.fill"
        case .fog: "cloud.fog.fill"
        case .wind: "wind"
        }
    }

    /// 从一句话里认天气：六种语言的常见说法，先认雷、雪、雨这种要紧的（「雷阵雨」是雷，不是雨）。
    static func read(_ parts: String?...) -> Sky? {
        let text = KeywordText(parts)
        return words.first { _, keys in text.mentions(any: keys) }?.0
    }

    private static let words: [(Sky, [String])] = [
        (.thunder, ["雷", "thunder*", "storm*", "tormenta*", "雷雨", "천둥", "뇌우"]),
        (.snow, ["雪", "snow*", "nieve", "nevad*", "눈이", "눈 ", "大雪", "雪が"]),
        (.rain, ["雨", "rain*", "shower*", "drizzle", "lluvia*", "llover", "llueve", "비가", "비 ", "소나기"]),
        (.fog, ["雾", "霾", "霧", "fog*", "haze", "hazy", "niebla", "안개", "미세먼지"]),
        (.wind, ["大风", "风大", "台风", "颱風", "強風", "wind*", "gust*", "viento*", "바람", "태풍"]),
        (.partly, ["多云", "多雲", "晴时多云", "partly", "曇りのち晴れ", "晴れ時々曇り", "구름 조금", "parcialmente"]),
        (.cloudy, ["阴", "陰", "云", "雲", "曇", "cloud*", "overcast", "nublado", "흐림", "구름"]),
        (.clear, ["晴", "sunny", "sun", "clear", "soleado", "despejado", "맑", "快晴"]),
    ]
}

/// 墨色（或者纸上的字色）的几档透明度：界面里写 `ink.opacity(Fill.subtle)`，不写 0.06、0.07、0.09 这种零碎的数。
/// 白纸、色场、黑卡上同一档用这张纸自己的字色乘同样的透明度。
enum Fill {
    /// 浅底：次按钮、胶囊、轨道。
    static let subtle: Double = 0.06
    /// 细线、分隔：行与行之间、卡边、贴图的边。
    static let hairline: Double = 0.08
    /// 中底：图里没亮的部分、没做的格子、色场上的胶囊。
    static let regular: Double = 0.14
    /// 重一点的底：选中的胶囊底、图里的次要线。
    static let strong: Double = 0.3
    /// 弱化的字：划掉的原值、箭头、没赢的那一方。
    static let faded: Double = 0.55
    /// 色场、黑卡上的第二级字（说明、顶上那行）。
    static let soft: Double = 0.75
    /// 整页抽屉拉起来时压在首页上的那层黑（InstantDrawer），只是让首页退后一点。
    static let scrim: Double = 0.18

    // 从界面里收进来的几处专用透明度（数值照旧）：只在写着的地方用，别的地方还是上面六档。
    /// 对话加载骨架一呼一吸：从 0.22 起，再加上最多 0.5。
    static let skeletonLow: Double = 0.22
    static let skeletonSwing: Double = 0.5
    /// 小组件里 Sofy 头像外面那圈细线。
    static let widgetRing: Double = 0.28
    /// 拍照翻译里能点的词下面那排点。
    static let dottedUnderline: Double = 0.4
    /// 小组件空着时地上那块：渐变的下端、物件底下的影子。
    static let groundFade: Double = 0.025
    static let groundShadow: Double = 0.12
    /// 照片做底的事卡：
    /// 照片上压一层黑卡色（`ThingGround.photoPalette`）的竖向渐变，顶上 0.36、底下 0.72，白字在亮照片上也读得清。
    static let photoScrimTop: Double = 0.36
    static let photoScrimBottom: Double = 0.72
    /// 黑、蓝、红、照片这些深底事卡上第二级的字（说明、单位、左下角那句）：只比白字降一档，读得清。
    /// 深底上的字只有白和这一档，不再往下分（`thingInk(_:)`）。
    static let secondaryOnDark: Double = 0.88
}

/// 1.1.7 渐变刻度的色带：从淡蓝到镉朱（最右端就是这张卡的那处红，固定在刻度上）。
enum ScaleBand {
    static let stops: [Color] = [Color(rgb: 0xE9EEF8), Color(rgb: 0x9FB0D8), Color(rgb: 0xE7A08C), Color(rgb: 0xD63A16)]
    static let locations: [CGFloat] = [0, 0.45, 0.75, 1]
}

/// 2.1.13 卡面上那块芯片的金色。
enum CardChip {
    static let gold: [Color] = [Color(rgb: 0xE9C873), Color(rgb: 0xB8913A)]
}

/// 事卡的任务色：一件事是哪一类，色场就铺哪种颜色。深浅两种模式下同一个色（色场本身就是实物，不反相）。
enum TaskTone: String, CaseIterable, Sendable {
    case study, sport, rest, life, done

    var color: Color {
        switch self {
        // 和卡片 1.6 的五个类型色同一套：克莱因蓝、镉朱、群青紫、铬黄、翡翠。
        case .study: Color(rgb: 0x002FA7)
        case .sport: Color(rgb: 0xD63A16)
        case .rest: Color(rgb: 0x5B2BB5)
        case .life: Color(rgb: 0xF5B800)
        case .done: Color(rgb: 0x00875A)
        }
    }

    /// 色场上的字：铬黄只做底，上面的字一律墨色；其余是白字。
    var onField: Color {
        self == .life ? Color(rgb: 0x1A1917) : .white
    }

    /// 纸上用这一类颜色写的字（卡面的大字、时间线的日子）：浅色模式就是类型色；深色模式下纸是深的，
    /// 类型色提亮一档才看得清（克莱因蓝、群青紫直接写在深色卡上几乎看不见）。铬黄在白纸上看不清，浅色写墨色。
    var text: Color {
        switch self {
        case .study: Color(light: 0x002FA7, dark: 0x7B95FF)
        case .sport: Color(light: 0xD63A16, dark: 0xFF7A55)
        case .rest: Color(light: 0x5B2BB5, dark: 0xAB8BF5)
        case .life: Color(light: 0x111114, dark: 0xF5B800)
        case .done: Color(light: 0x00875A, dark: 0x3ED69C)
        }
    }

    /// 类型名，水印用它的第一个字。
    var name: String {
        switch self {
        case .study: String(localized: "tone.study", defaultValue: "学习", comment: "事卡的类型名，水印用它的第一个字")
        case .sport: String(localized: "tone.sport", defaultValue: "运动", comment: "事卡的类型名，水印用它的第一个字")
        case .rest: String(localized: "tone.rest", defaultValue: "作息", comment: "事卡的类型名（睡觉、起床这类），水印用它的第一个字")
        case .life: String(localized: "tone.life", defaultValue: "生活", comment: "事卡的类型名，水印用它的第一个字")
        case .done: String(localized: "tone.done", defaultValue: "完成", comment: "事卡做完以后的类型名，水印用它的第一个字")
        }
    }

    /// 按事情的名字猜是哪一类，猜不出来就是生活。名字是 Sofy 按他的语言写的，六种语言的常见词都认（怎么找词见 KeywordText）。
    /// 标题、说明分开给，别拼成一串。
    static func guess(_ parts: String?...) -> TaskTone {
        let text = KeywordText(parts)
        return keywords.first { _, words in text.mentions(any: words) }?.0 ?? .life
    }

    /// 按顺序认：先学习，再运动，再作息（「睡前读书」是学习）。拉丁字母的词按整词认，带 * 的按词头认。
    private static let keywords: [(TaskTone, [String])] = [
        (.study, ["读", "书", "学", "练", "背", "课", "考", "雅思", "托福", "单词", "口语", "作业", "复习", "论文", "题", "测验", "数学", "算数",
                  "read", "reads", "reading", "study", "studies", "studying", "learn*", "class", "classes", "lesson*", "exam", "exams", "quiz*",
                  "ielts", "toefl", "toeic", "homework", "essay*", "practic*", "practis*", "vocab*", "flashcard*", "math", "maths", "revision",
                  "讀", "書", "學", "練", "課", "單字", "複習", "題", "數學", "測驗", "算數", "口說", "勉強", "読", "単語", "宿題", "試験", "授業", "復習",
                  "공부", "독서", "책", "읽", "수업", "시험", "단어", "숙제", "복습", "연습", "토익", "토플", "아이엘츠", "강의", "과제",
                  "estudi*", "leer", "lectura*", "libro*", "aprend*", "clase*", "examen*", "tarea*", "repas*", "vocabulario", "matemática*"]),
        // 出行（航班、火车、登机）和比赛也走运动的镉朱：move 是「运动、比赛、出行」。
        (.sport, ["跑", "健身", "运动", "游泳", "瑜伽", "球", "骑", "散步", "拉伸", "锻炼", "爬山", "航班", "登机", "起飞", "高铁", "火车", "动车", "出发", "比赛", "对阵",
                  "flight", "boarding", "train",
                  "run", "runs", "running", "jog*", "gym", "workout*", "work out", "swim*", "yoga", "pilates", "bike", "biking", "cycling",
                  "walk", "walks", "walking", "stretch*", "hike", "hikes", "hiking", "exercise*", "marathon*", "maratón", "tennis", "basketball",
                  "football", "soccer", "badminton", "ball",
                  "運動", "騎", "鍛鍊", "走る", "走り", "朝ラン", "夜ラン", "ランニング", "ジョギング", "ウォーキング", "ジム", "筋トレ", "水泳", "ヨガ",
                  "散歩", "ストレッチ", "登山", "マラソン",
                  "달리기", "러닝", "조깅", "헬스", "운동", "수영", "요가", "필라테스", "산책", "걷기", "스트레칭", "등산", "자전거", "마라톤",
                  "correr", "trotar", "gimnasio", "ejercicio*", "entrena*", "nadar", "natación", "caminar", "caminata*", "estiramiento*", "bici*",
                  "senderismo", "fútbol", "futbol"]),
        (.rest, ["睡", "起床", "早起", "午休", "冥想", "作息", "休息", "喝水", "吃药",
                 "sleep*", "bedtime", "go to bed", "wake up", "nap", "naps", "meditat*", "drink water", "medicine*", "meds", "pill", "pills",
                 "wind down",
                 "吃藥", "寝る", "早起き", "昼寝", "瞑想", "休憩", "水を飲", "薬",
                 "수면", "기상", "낮잠", "명상", "휴식", "물 마시", "약 먹",
                 "dormir", "siesta", "medita*", "descans*", "tomar agua", "beber agua", "medicina*", "medicamento*", "pastilla*", "acostar*",
                 "despertar*"]),
    ]
}

/// 按名字猜类型（TaskTone）、挑物件（ClayObject）时找词。名字是 Sofy 按他的语言写的，六种语言的词混在一张表里认：
/// 中日韩的词按字面找；拉丁字母的词按整词认，read 不认 bread、already，walk 不认 walkthrough；词尾带 * 的按词头认，
/// estudi* 认 estudiar、estudio；几个词的说法按连着的几个词认（wake up）。
/// 商店截图：英文的 Read、run 认不出（表里只有 reading、running），walkthrough 被认成了散步。
struct KeywordText {
    private let lowered: String
    /// 只留拉丁字母的词，前后各补一个空格：标点、数字、汉字都算分隔，「Correr 3 km」是「 correr km 」。
    private let words: String

    /// 标题、说明这几段分开给：拼成一串时，前一段末尾的词会和后一段开头的词粘成一个词（「Go for a run」「Riverside loop」粘成 runriverside）。
    init(_ parts: [String?]) {
        lowered = parts.compactMap { $0 }.joined(separator: "\n").lowercased()
        words = Self.words(lowered)
    }

    func mentions(_ key: String) -> Bool {
        guard let first = key.first, Self.isLatin(first) else { return lowered.contains(key) }
        let prefix = key.hasSuffix("*")
        let phrase = Self.words(prefix ? String(key.dropLast()) : key)
        // 词头不要后面那个空格：「 estudi」认「 estudiar 」。
        return words.contains(prefix ? String(phrase.dropLast()) : phrase)
    }

    func mentions(any keys: [String]) -> Bool { keys.contains { mentions($0) } }

    private static func words(_ text: String) -> String {
        " " + text.split(whereSeparator: { !isLatin($0) }).joined(separator: " ") + " "
    }

    /// 拉丁字母（带不带重音都算，é 也可能是 e 加一个重音符号）。
    private static func isLatin(_ character: Character) -> Bool {
        character.isLetter && character.unicodeScalars.allSatisfy { $0.value < 0x0250 || (0x0300...0x036F).contains($0.value) }
    }
}

extension UIColor {
    convenience init(rgb: UInt32) {
        self.init(
            red: CGFloat((rgb >> 16) & 0xFF) / 255,
            green: CGFloat((rgb >> 8) & 0xFF) / 255,
            blue: CGFloat(rgb & 0xFF) / 255,
            alpha: 1
        )
    }
}

// MARK: 任务色的色场

extension TaskTone {
    /// 色场的底：灯在正上方，上面亮一档、下面暗一档。高光和影子在 ToneField 里加。
    var field: some ShapeStyle {
        LinearGradient(colors: [mixed(.white, 0.06), color, mixed(.black, 0.10)],
                       startPoint: .top, endPoint: .bottom)
    }

    func mixed(_ other: UIColor, _ amount: CGFloat) -> Color {
        Color(UIColor(color).blended(with: other, amount: amount))
    }
}

private extension UIColor {
    func blended(with other: UIColor, amount: CGFloat) -> UIColor {
        var (r1, g1, b1, a1): (CGFloat, CGFloat, CGFloat, CGFloat) = (0, 0, 0, 0)
        var (r2, g2, b2, a2): (CGFloat, CGFloat, CGFloat, CGFloat) = (0, 0, 0, 0)
        #if os(macOS)
        // Mac 的白、黑是灰度色彩空间，取 RGB 前要先换到 sRGB，不然直接抛异常。
        (usingColorSpace(.sRGB) ?? self).getRed(&r1, green: &g1, blue: &b1, alpha: &a1)
        (other.usingColorSpace(.sRGB) ?? other).getRed(&r2, green: &g2, blue: &b2, alpha: &a2)
        #else
        getRed(&r1, green: &g1, blue: &b1, alpha: &a1)
        other.getRed(&r2, green: &g2, blue: &b2, alpha: &a2)
        #endif
        return UIColor(red: r1 + (r2 - r1) * amount, green: g1 + (g2 - g1) * amount, blue: b1 + (b2 - b1) * amount, alpha: a1)
    }
}

// MARK: 文件夹的后片

/// 夹子后片的低饱和渐变：上亮下暗，饱和度比类型色明显低；浅色、深色各一套。
extension TaskTone {
    var folderTop: Color {
        switch self {
        case .study: Color(light: 0xC9D4F0, dark: 0x3A4A78)
        case .sport: Color(light: 0xF4CFC4, dark: 0x7A3F33)
        case .rest: Color(light: 0xDCD0F0, dark: 0x54417A)
        case .life: Color(light: 0xF8E9BC, dark: 0x7A6638)
        case .done: Color(light: 0xC6E6D9, dark: 0x2F6150)
        }
    }

    var folderBottom: Color {
        switch self {
        case .study: Color(light: 0x8EA2D6, dark: 0x1B2440)
        case .sport: Color(light: 0xDE9A86, dark: 0x3D201A)
        case .rest: Color(light: 0xA994D6, dark: 0x2A2040)
        case .life: Color(light: 0xE6C877, dark: 0x3D331C)
        case .done: Color(light: 0x85C2A9, dark: 0x173028)
        }
    }
}

extension Color {
    /// 首页右上角小文件夹的后片：不带话题色的中性渐变。
    static let folderNeutralTop = Color(light: 0xEDEDF2, dark: 0x45454C)
    static let folderNeutralBottom = Color(light: 0xCBCBD3, dark: 0x1E1E22)
}
