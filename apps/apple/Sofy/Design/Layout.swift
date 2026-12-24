import SwiftUI

/// 间距、圆角、控件高度只从这里取，不在各处临时写数。
/// 间距只有六级：4、8、12、20、32、52，每一级是前两级之和，越往外越松，一眼看得出谁和谁是一组。
/// 例外只有三种：贴得很紧的两行字之间 2、细线 0.5、贴纸和角色画里面的尺寸。
enum Space {
    /// 一对字：标题和下面那行详情、时间和它的地点。
    static let pair: CGFloat = 4
    /// 一行里并排的东西：图标和字、按钮和按钮、时间和条目。
    static let inline: CGFloat = 8
    /// 行与行、标题和内容、卡与卡、方块之间的缝。
    static let row: CGFloat = 12
    /// 卡片四边的内边距；iPhone 上的页边距也是这么多。
    static let card: CGFloat = 20
    /// 组与组之间（今天和明天）、页面标题和下面的内容。
    static let group: CGFloat = 32
    /// 页面最上面留的白、空状态。
    static let page: CGFloat = 52
}

/// 圆角是同心的：外面的圆角 = 里面的圆角 + 两者之间的距离，嵌套时弧线才平行。
enum Radius {
    /// 卡片骨架、主控台的列表卡、方块。
    static let card: CGFloat = 32
    /// 卡面的纸（对话、近期、详情里的每张卡面）。
    static let paper: CGFloat = 22
    /// 纸里面贴着边的主角图：纸 22 减模切白边 5。
    static let paperInner: CGFloat = 17
    /// 卡里的一段视频封面、两方并排的格子。
    static let media: CGFloat = 14
    /// 贴上去的小纸片：票根、照片的白边、二维码的底。
    static let slip: CGFloat = 8
    /// 小纸片里的照片、格子、印章、横条。
    static let mark: CGFloat = 5
    /// 图里的柱子。
    static let bar: CGFloat = 3
    /// 气泡：圆的那边。连着下一条的那边收成 bubbleJoin。
    static let bubble: CGFloat = 20
    static let bubbleJoin: CGFloat = 6
    /// 卡片里面嵌的一块（下一次、引用、照片），内边距 12：12 + 20 ≈ 32，和卡片的弧同心。
    static let inset: CGFloat = 12
    /// 小输入框、引导页的选项框。
    static let field: CGFloat = 20
    /// 卡片里的画布（图表的色场）：卡片 32 − 内边距 12。
    static let canvas: CGFloat = card - CardMetrics.padding
    /// 小方块：1x1 的 24、略大的 28。
    static let tile: CGFloat = 24
    static let tileLarge: CGFloat = 28
    /// 首页拉起的整页抽屉顶上两个角（InstantDrawer），和系统抽屉差不多圆。
    static let drawer: CGFloat = 38

    // 从界面里收进来的几处（数值照旧）。
    /// 引导页那排起手牌：牌 19，里面贴顶的画 = 19 − 牌的内边距 4。
    static let starter: CGFloat = 19
    static let starterArt: CGFloat = starter - Space.pair
    /// 世界页底下「出发」那条玻璃。
    static let worldBar: CGFloat = 25
    /// 开屏短片里的钟点牌。
    static let filmCaption: CGFloat = 16
    /// 对话里的文件条、故事里角色的数据条。
    static let attachment: CGFloat = 18
    /// 输入框上面待发的文件。
    static let draftAttachment: CGFloat = 16
    /// 书的封面：书脊那边 2.5，书口那边 5。
    static let bookSpine: CGFloat = 2.5
    static let bookEdge: CGFloat = 5
    /// 卡片缩略图里的柱子。
    static let thumbBar: CGFloat = 2
    /// Mac 菜单栏小窗里画的那块中号小组件（照系统小组件的圆角）。
    static let widgetPreview: CGFloat = 22
}

/// 卡片骨架的尺寸。卡片四边留 12，画布贴着这 12 铺满；字再往里缩到 20。
enum CardMetrics {
    /// 卡片四边到画布的距离。
    static let padding: CGFloat = Space.row
    /// 字离卡片边多远：和画布外的 12 叠起来是 20。
    static let textInset: CGFloat = Space.card
    /// 眉、标题、关键数字、画布、脚之间。
    static let zoneGap: CGFloat = Space.row
    /// 眉到标题。
    static let eyebrowGap: CGFloat = Space.inline
    /// 右上角全屏按钮。
    static let cornerButton: CGFloat = 28
    /// 卡面的纸外面那圈模切白边（近期陈列的贴纸）。
    static let dieCut: CGFloat = 5
    /// 卡面里字离纸的外沿：模切白边 + 卡片内边距，字离看得见的纸边 12（以前写死 16）。
    static let faceInset: CGFloat = dieCut + padding
    /// 卡面里块与块之间。
    static let faceGap: CGFloat = Space.inline
}

/// 卡面（ComposedCard）里几样东西的尺寸：主角图、小图、物件位。横卡和方块卡各一档。
enum FaceMetrics {
    /// 顶上的主角图有多高：卡面横卡 150、方块 110，一期的主角卡 220（大图打头），详情里的图 210。
    static let hero = (wide: CGFloat(150), square: CGFloat(110), detail: CGFloat(210))
    /// 字左边的小图。
    static let thumb = CGSize(width: 88, height: 108)
    /// 黏土物件位：横卡 64、方块 52；行里 40。
    static let object = (wide: CGFloat(64), square: CGFloat(52), row: CGFloat(40))
    /// 清单里一条配的小图：卡面 34、详情 48。
    static let itemPicture = (face: CGFloat(34), detail: CGFloat(48))
    /// 能点的卡右下角那颗 › 胶囊。
    static let morePill = CGSize(width: 40, height: 28)
    /// 宽卡右上角的票根占多高：卡上第一块至少这么高，后面的东西从票根下面开始。
    static let ticketBand: CGFloat = 52
    /// 能点开的卡太长时在这个高度截住：横卡 340、方块 240。
    static let cap = (wide: CGFloat(340), square: CGFloat(240))
}

/// 模块栅格：393 宽的屏幕，页边 20，两列，缝 12，一列 170.5。
/// 每种东西占的地方都从这里取：字形高 40，1x1 方块 170，2x1 横条 353×170，2x2 大块 353，信息流 353 宽。
enum ModuleGrid {
    static let gutter: CGFloat = Space.row
    static let column: CGFloat = 170.5
    static let glyph: CGFloat = 40
    static let unit: CGFloat = 170
    static let wide: CGFloat = 353

    /// 给定可用宽度，两列时一列多宽。
    static func columnWidth(in width: CGFloat) -> CGFloat { (width - gutter) / 2 }
}

/// 能点的东西只有三种高度。按钮和胶囊一律是胶囊形。
enum Control {
    /// 小胶囊：标签、"就读这本""连接"。
    static let chip: CGFloat = 32
    /// 按钮、列表里的一行、搜索框：手指点得准的最小高度。
    static let button: CGFloat = 44
    /// 通栏大按钮、输入框、登录按钮。
    static let large: CGFloat = 52
}

/// 首页右上角的今天文件夹：
/// 外面就是左边那颗玻璃圆钮，同样大小、同一条中线；里面一只小夹子，插着今天最前面几张卡的缩略。
enum FolderGlyph {
    /// 点按区域：和顶栏左边的圆钮一样 44。
    static let hit: CGFloat = Control.button
    /// 夹子本身：没有外圈，视觉分量对着左边 44 的玻璃圆。
    /// 42 宽几乎撑满 44 的点按区，比左边的圆钮显得大一号，收到 36。
    static let folder = CGSize(width: 36, height: 30)
    /// 左上的耳朵：矮而宽，右边斜着收进身子。
    static let ear = CGSize(width: 17, height: 3.5)
    static let earSlant: CGFloat = 3.5
    /// 身子的圆角，前片同一个。
    static let radius: CGFloat = Radius.bar * 1.5
    /// 玻璃前片：上沿平直，盖住身子的下三分之二。
    static let frontHeight: CGFloat = ((folder.height - ear.height) * 2 / 3).rounded()
    /// 卡的缩略：同样大小，顶边在耳朵下面这么多，离左右边这么多。
    static let thumb = CGSize(width: 12, height: 12)
    static let thumbTop: CGFloat = 2.5
    static let thumbInset: CGFloat = 5
    /// 玻璃前片上沿那道弧的拱高（和长期的夹子同一种形）。
    static let arc: CGFloat = 2.5
    /// 后片和前片的线宽。
    static let line: CGFloat = 0.75
}

/// 事卡的五层骨架：按今天双列手机上约 174 宽做、按这个尺寸检查。
enum ThingCardMetrics {
    /// 双列卡的边长：卡一律是正方形（样子库全是 174×174），绝不让内容撑高。
    static let width: CGFloat = 174
    /// 一页一张的卡（回顾、详情头部、对话里）放大到这么大，照样是正方形。
    static let large: CGFloat = 280
    static let radius: CGFloat = 26
    static let padding: CGFloat = 14
    /// 格子里的字最小缩到这么大（页面上的最小字 14 管不到这个定死的格子）。
    static let minText: CGFloat = ThingType.floor
    /// 层与层、内容块与块之间。
    static let gap: CGFloat = Space.inline
    /// 行与行之间（清单、时间行、事实）。
    static let line: CGFloat = Space.pair
    /// 右下角的按钮高、贴纸大小；内容里当主角的黏土物件。
    static let button: CGFloat = 26
    static let sticker: CGFloat = 36
    static let object = (tile: CGFloat(64), large: CGFloat(88))
    /// 进度条粗细。
    static let meter: CGFloat = 6
    /// 置顶的红点。
    static let pin: CGFloat = Space.row
}

/// 卡片样子里的尺寸（卡片代码规范 library.html，174 方卡上）。只在 Sofy/Main/Forms 里用。
enum FormMetrics {
    /// 图上按住多久才开始看数（View.scrub）：短于这个算点一下，交给整张卡进详情。
    static let scrubHold: Double = 0.25
    /// 环形进度：直径、粗细。
    static let ring: CGFloat = 84
    static let ringStroke: CGFloat = 10
    /// 走势、柱子的高。
    static let spark: CGFloat = 46
    static let bars: CGFloat = 40
    /// 几列并排里最高的柱。
    static let column: CGFloat = 36
    static let columnWidth: CGFloat = 14
    /// 横条排行：图标、条的粗细、数的宽。
    static let rankIcon: CGFloat = 22
    static let rankBar: CGFloat = 7
    static let rankValue: CGFloat = 44
    /// 打卡格：一格、整片宽。
    static let checkCell: CGFloat = 11.5
    static let checkGap: CGFloat = 4
    /// 月历里圈出来的日子。
    static let calendarDot: CGFloat = 15
    /// 步骤的圆、待办的方框、时间线的点。
    static let stepDot: CGFloat = 18
    static let todoBox: CGFloat = 15
    static let timelineDot: CGFloat = 8
    static let timelineIndent: CGFloat = 16
    /// 节目的波形高、短片的播放钮、照片上的圆钮、地图上的距离胶囊、针。
    static let wave: CGFloat = 26
    static let play: CGFloat = 44
    static let round: CGFloat = 30
    static let chip: CGFloat = 22
    static let pin: CGFloat = 22
    /// 条码高、条目封面。
    static let barcode: CGFloat = 46
    static let poster = CGSize(width: 58, height: 88)
    /// 进度条粗细、短片的进度线。
    static let progress: CGFloat = 5
    static let clipBar: CGFloat = 3
    /// 券面左右两边咬掉的半圆。
    static let ticketNotch: CGFloat = 9
    /// 玻璃片的内边距。
    static let glassPadding: CGFloat = 9
    /// 第三批的图都画在样张那块 146 宽的格子里（174 卡扣掉两边 14），按实际宽度等比放大。
    static let canvas: CGFloat = 146
    /// 1.1.7 渐变刻度：色带的粗细、当前值那颗钮的直径。
    static let scaleBand: CGFloat = 9
    static let scaleKnob: CGFloat = 15
    /// 1.1.10 月亮的直径、1.2.6 一个钟的直径。
    static let moon: CGFloat = 66
    static let clock: CGFloat = 42
    /// 1.5.3 百格里一格、格缝。
    static let hundredDot: CGFloat = 6.6
    static let hundredGap: CGFloat = 1.8
    /// 1.1.5 象形图一格（一杯）的高、2.1.9 文件图标。
    static let cup: CGFloat = 30
    static let fileIcon = CGSize(width: 30, height: 40)
    /// 1.1.8 罗盘、1.3.7 那种贴纸、2.5.7 一枚徽章、6.1.14 名片头像。
    static let compass: CGFloat = 78
    static let badge: CGFloat = 36
    static let avatar: CGFloat = 44
    /// 2.1.13 卡面上的芯片。
    static let cardChip = CGSize(width: 25, height: 18)
    /// 第五批的图：一张图的高（样张 146 宽里约 60 高）、矩形树图的高、周期环的直径。
    static let chart: CGFloat = 60
    static let treemap: CGFloat = 64
    static let cycle: CGFloat = 76
    /// 第六批：旭日图直径、热力地图一格、24 小时钟面直径、呼吸圈直径。
    static let sunburst: CGFloat = 74
    static let district = CGSize(width: 42, height: 17)
    static let dayClock: CGFloat = 60
    static let breath: CGFloat = 104
    /// 圈里、小块里的名字放不下时最多缩到七成（关系图、因果链）。
    static let tightShrink: CGFloat = 0.7
    /// 第七批：头像、小码大码、宫格一格、一摞一本、一排头像、拼团一人、卡包一张和叠的间距、分步一格、胶片一格、
    /// 顶上铺满的照片高、商品图、点评小照片。
    static let portrait: CGFloat = 66
    static let qrSmall: CGFloat = 76
    static let qrLarge: CGFloat = 112
    static let album: CGFloat = 32
    static let pile = CGSize(width: 40, height: 58)
    static let face: CGFloat = 30
    static let joiner: CGFloat = 27
    static let walletCard: CGFloat = 54
    static let walletStep: CGFloat = 16
    static let stepImage: CGFloat = 44
    static let filmFrame: CGFloat = 36
    static let topPhoto: CGFloat = 84
    static let productImage = CGSize(width: 96, height: 60)
    static let reviewPhoto: CGFloat = 34
    /// 第八批：配在一角的小图、细节小圆、大图加细节的高、图文对照的图、领奖台封面、时间线小图、订单图、打车车图、走势图、
    /// 正在播放封面、短音波形宽。
    static let cornerImage = CGSize(width: 62, height: 56)
    static let detailDot: CGFloat = 24
    static let zoomHeight: CGFloat = 78
    static let versusImage: CGFloat = 34
    static let podiumCover = CGSize(width: 28, height: 39)
    static let stopThumb = CGSize(width: 24, height: 18)
    static let orderImage: CGFloat = 50
    static let rideImage: CGFloat = 38
    static let trendImage: CGFloat = 54
    static let nowCover: CGFloat = 52
    static let wordWave: CGFloat = 118
    /// 波形里一根竖条最粗多少（样点少时也不胖成药丸）。
    static let waveBar: CGFloat = 3
    /// 卡面积木 map：只有地名时那一小块地图（compose.layout）。
    static let placeMap: CGFloat = 66
    // 第九批：视频、直播、地图、长音频。
    static let mapPhoto: CGFloat = 28
    static let mapPhotoLit: CGFloat = 46
    static let loopVideo: CGFloat = 58
    static let courseVideo: CGFloat = 46
    static let clipThumb = CGSize(width: 62, height: 48)
    static let chapterBar: CGFloat = 4
    static let chapterHit: CGFloat = 12
    static let liveDot: CGFloat = 6
    static let smallPlay: CGFloat = 32
    static let markShift: CGFloat = 40
    static let playlistBars: CGFloat = 34
    static let bookCells: CGFloat = 24
    static let rowLabel: CGFloat = 24
    static let rowWave: CGFloat = 20
    static let miniMap: CGFloat = 54
    static let dayBlock: CGFloat = 38
    static let workoutMap: CGFloat = 87
    static let curve: CGFloat = 24
    static let stepTile: CGFloat = 50
    static let mover: CGFloat = 14
}

/// 页面的骨架。卡片外面的字（分组名、页面标题、页脚）和卡片里面的字对齐在同一条线上：
/// 页边距 20 + 卡片内边距 20 = 离屏幕边 40。所以卡片外面的字再往里缩 20。
enum PageLayout {
    /// iPhone 的页边距。
    static let margin: CGFloat = Space.card
    /// 字的对齐线：离屏幕边多远。
    static let keyline: CGFloat = margin + Space.card
    /// 卡片外面的字比页边再往里缩多少，才能和卡片里的字对齐。
    static let outsideInset: CGFloat = Space.card

    /// 按页面宽度取页边距：手机 20，600 起（小 iPad、分屏）32，1000 起 52。以后排两三列时缝是 12。
    static func margin(for width: CGFloat) -> CGFloat {
        if width >= 1000 { return Space.page }
        if width >= 600 { return Space.group }
        return margin
    }

    /// 按页面宽度排几列：手机 1 列，600 起 2 列，1000 起 3 列。
    static func columns(for width: CGFloat) -> Int {
        if width >= 1000 { return 3 }
        if width >= 600 { return 2 }
        return 1
    }
}
