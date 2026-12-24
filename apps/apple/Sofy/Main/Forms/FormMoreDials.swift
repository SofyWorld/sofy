import SwiftUI
import SofyCore
import SofyWire

// 第四批（一）：仪表盘、实时进度、罗盘、前后两点、公式、小票。还有 more 的分发。

/// 第四批起的样子都装在 CardForm.Body.more 里：按种类交给各自的版式。
struct MoreFormView: View {
    let more: CardForm.More
    let state: FormState

    var body: some View {
        switch more {
        case .gauge(let gauge): GaugeForm(gauge: gauge, state: state)
        case .eta(let eta): EtaForm(eta: eta, state: state)
        case .compass(let compass): CompassForm(compass: compass, state: state)
        case .beforeAfter(let pair): BeforeAfterForm(pair: pair, state: state)
        case .formula(let formula): FormulaForm(formula: formula, state: state)
        case .receipt(let receipt): ReceiptForm(receipt: receipt, state: state)
        case .notice(let notice): NoticeForm(notice: notice, state: state)
        case .transfer(let transfer): TransferForm(transfer: transfer, state: state)
        case .storedCard(let card): StoredCardForm(card: card, state: state)
        case .mail(let mail): MailForm(mail: mail, state: state)
        case .devices(let devices): DevicesForm(devices: devices, state: state)
        case .badges(let badges): BadgesForm(badges: badges, state: state)
        case .link(let link): LinkForm(link: link, state: state)
        case .contact(let contact): ContactForm(contact: contact, state: state)
        case .flight(let flight): FlightForm(flight: flight, state: state)
        case .stops(let stops): StopsForm(stops: stops, state: state)
        case .convert(let convert): ConvertForm(convert: convert, state: state)
        case .dictionary(let entry): DictionaryForm(entry: entry, state: state)
        case .candles(let candles): CandlesForm(candles: candles, state: state)
        case .linePair(let pair): LinePairForm(pair: pair, state: state)
        case .layers(let layers): LayersForm(layers: layers, state: state)
        case .gantt(let gantt): GanttForm(gantt: gantt, state: state)
        case .agenda(let agenda): AgendaForm(agenda: agenda, state: state)
        case .stackDays(let stack): StackDaysForm(stack: stack, state: state)
        case .stairs(let stairs): StairsForm(stairs: stairs, state: state)
        case .ranges(let ranges): RangesForm(ranges: ranges, state: state)
        case .bands(let bands): BandsForm(bands: bands, state: state)
        case .dual(let dual): DualForm(dual: dual, state: state)
        case .histogram(let histogram): HistogramForm(histogram: histogram, state: state)
        case .sleepBar(let bar): SleepBarForm(bar: bar, state: state)
        case .treemap(let tiles): TreemapForm(tiles: tiles, state: state)
        case .venn(let venn): VennForm(venn: venn, state: state)
        case .heatmap(let heatmap): HeatmapForm(heatmap: heatmap, state: state)
        case .scatter(let scatter): ScatterForm(scatter: scatter, state: state)
        case .quadrant(let quadrant): QuadrantForm(quadrant: quadrant, state: state)
        case .cycle(let cycle): CycleForm(cycle: cycle, state: state)
        case .wave(let wave): WaveForm(wave: wave, state: state)
        case .standings(let rows): StandingsForm(rows: rows, state: state)
        case .rangeBar(let bar): RangeBarForm(bar: bar, state: state)
        case .tree(let tree): TreeForm(tree: tree, state: state)
        case .bracket(let bracket): BracketForm(bracket: bracket, state: state)
        case .sunburst(let sunburst): SunburstForm(sunburst: sunburst, state: state)
        case .network(let network): NetworkForm(network: network, state: state)
        case .chain(let chain): ChainForm(chain: chain, state: state)
        case .sankey(let sankey): SankeyForm(sankey: sankey, state: state)
        case .districts(let cells): DistrictsForm(cells: cells, state: state)
        case .route(let route): RouteForm(route: route, state: state)
        case .dayClock(let clock): DayClockForm(clock: clock, state: state)
        case .dialogue(let dialogue): DialogueForm(dialogue: dialogue, state: state)
        case .mindmap(let mindmap): MindmapForm(mindmap: mindmap, state: state)
        case .lineStrip(let strip): LineStripForm(strip: strip, state: state)
        case .weatherStrip(let strip): WeatherStripForm(strip: strip, state: state)
        case .score(let score): ScoreForm(score: score, state: state)
        case .breath(let breath): BreathForm(breath: breath, state: state)
        case .portrait(let portrait): PortraitForm(portrait: portrait, state: state)
        case .qrCode(let qr): QRCodeForm(qr: qr, state: state)
        case .albums(let items): AlbumsForm(items: items, state: state)
        case .pile(let pile): PileForm(pile: pile, state: state)
        case .faces(let faces): FacesForm(faces: faces, state: state)
        case .photoPair(let pair): PhotoPairForm(pair: pair, state: state)
        case .collage(let items): CollageForm(items: items, state: state)
        case .groupBuy(let group): GroupBuyForm(group: group, state: state)
        case .wallet(let wallet): WalletForm(wallet: wallet, state: state)
        case .swipe(let swipe): SwipeForm(swipe: swipe, state: state)
        case .stepper(let stepper): StepperForm(stepper: stepper, state: state)
        case .timelapse(let frames): TimelapseForm(frames: frames, state: state)
        case .person(let person): PersonForm(person: person, state: state)
        case .place(let place): PlaceForm(place: place, state: state)
        case .ticket(let ticket): TicketForm(ticket: ticket, state: state)
        case .news(let news): NewsForm(news: news, state: state)
        case .product(let product): ProductForm(product: product, state: state)
        case .review(let review): ReviewForm(review: review, state: state)
        case .cornerTimer(let timer): CornerTimerForm(timer: timer, state: state)
        case .hotspots(let spots): HotspotsForm(spots: spots, state: state)
        case .zoomDetails(let zoom): ZoomDetailsForm(zoom: zoom, state: state)
        case .versus(let versus): VersusForm(versus: versus, state: state)
        case .faceoff(let faceoff): FaceoffForm(faceoff: faceoff, state: state)
        case .placeMap(let place): PlaceMapForm(place: place, state: state)
        case .photoQuiz(let quiz): PhotoQuizForm(quiz: quiz, state: state)
        case .podium(let items): PodiumForm(items: items, state: state)
        case .itinerary(let itinerary): ItineraryForm(itinerary: itinerary, state: state)
        case .floorPlan(let plan): FloorPlanForm(plan: plan, state: state)
        case .post(let post): PostForm(post: post, state: state)
        case .order(let order): OrderForm(order: order, state: state)
        case .ride(let ride): RideForm(ride: ride, state: state)
        case .priceTrend(let trend): PriceTrendForm(trend: trend, state: state)
        case .nowPlaying(let playing): NowPlayingForm(playing: playing, state: state)
        case .speakers(let speakers): SpeakersForm(speakers: speakers, state: state)
        case .translation(let translation): TranslationForm(translation: translation, state: state)
        case .shortSound(let sound): ShortSoundForm(sound: sound, state: state)
        case .voiceMemo(let memo): VoiceMemoForm(memo: memo, state: state)
        case .karaoke(let karaoke): KaraokeForm(karaoke: karaoke, state: state)
        case .photoMap(let map): PhotoMapForm(map: map, state: state)
        case .loop(let loop): LoopForm(loop: loop, state: state)
        case .liveMatch(let match): LiveMatchForm(match: match, state: state)
        case .course(let course): CourseForm(course: course, state: state)
        case .clips(let clips): ClipsForm(clips: clips, state: state)
        case .series(let series): SeriesForm(series: series, state: state)
        case .dualVideo(let dual): DualVideoForm(dual: dual, state: state)
        case .liveAudio(let live): LiveAudioForm(live: live, state: state)
        case .ambient(let ambient): AmbientForm(ambient: ambient, state: state)
        case .playlist(let playlist): PlaylistForm(playlist: playlist, state: state)
        case .audiobook(let book): AudiobookForm(book: book, state: state)
        case .pronounce(let pronounce): PronounceForm(pronounce: pronounce, state: state)
        case .tracker(let tracker): MoverForm(tracker: tracker, state: state)
        case .appointment(let appointment): AppointmentForm(appointment: appointment, state: state)
        case .locate(let locate): LocateForm(locate: locate, state: state)
        case .workout(let workout): WorkoutForm(workout: workout, state: state)
        case .videoCurve(let curve): VideoCurveForm(curve: curve, state: state)
        case .videoSteps(let steps): VideoStepsForm(steps: steps, state: state)
        }
    }
}

extension CardForm.Money {
    /// 「¥520.00」：人民币写 ¥，别的币种写代码在前。
    func text(fraction: Int = 2) -> String {
        let number = value.formatted(.number.precision(.fractionLength(fraction)))
        return currency == "CNY" ? "¥" + number : "\(currency) \(number)"
    }

    var symbol: String { currency == "CNY" ? "¥" : currency }
}

// MARK: 1.1.4 仪表盘

/// 半圆表盘分三段（正常浅灰、注意灰、超标红），指针指着读数，下面读数名和数。右下角是卡上原有的按钮（交给 Sofy 去办）。
struct GaugeForm: View {
    let gauge: CardForm.Gauge
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent

    var body: some View {
        VStack(spacing: 0) {
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                ZStack(alignment: .topLeading) {
                    ForEach(Array(gauge.bands.enumerated()), id: \.offset) { _, band in
                        arc(from: gauge.position(band.from), to: gauge.position(band.to), canvas: canvas)
                            .stroke(color(band.level), lineWidth: canvas.length(10))
                    }
                    Capsule().fill(ink)
                        .frame(width: canvas.length(3), height: canvas.length(33))
                        .offset(y: -canvas.length(33) / 2)
                        .rotationEffect(.degrees(-90 + gauge.position(gauge.value) * 180))
                        .position(canvas.point(73, 50))
                    Circle().fill(ink).frame(width: canvas.length(10), height: canvas.length(10)).position(canvas.point(73, 50))
                    PinnedText(text: "\(gauge.readingName) \(gauge.value.formatted(.number.precision(.fractionLength(0))))", at: canvas.point(73, 65),
                               font: .thingText(FormType.note, weight: .heavy), color: ink)
                }
            }
            .aspectRatio(FormMetrics.canvas / 70, contentMode: .fit)
            .padding(.top, 2)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func color(_ level: CardForm.Gauge.Level) -> Color {
        switch level {
        case .ok: ink.opacity(Fill.regular)
        case .mid: ink.opacity(Fill.strong)
        case .bad: accent
        }
    }

    /// 表盘上 from...to 那一段（圆心 73,50，半径 44；0 在左端、1 在右端）。
    private func arc(from: Double, to: Double, canvas: FormCanvas) -> Path {
        Path { path in
            path.addArc(center: canvas.point(73, 50), radius: canvas.length(44),
                        startAngle: .degrees(180 + from * 180), endAngle: .degrees(180 + to * 180), clockwise: false)
        }
    }
}

// MARK: 1.1.6 实时进度

/// 一根进度条，红点（带一个字）在走到的位置，两端小字是起点和终点。
struct EtaForm: View {
    let eta: CardForm.Eta
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingAccent) private var accent
    @Environment(\.thingPaper) private var paper

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            GeometryReader { proxy in
                let canvas = FormCanvas(width: proxy.size.width)
                let x = 8 + CGFloat(eta.progress) * 130
                ZStack(alignment: .topLeading) {
                    Capsule().fill(ink.opacity(Fill.regular))
                        .frame(width: canvas.length(130), height: canvas.length(6)).position(canvas.point(73, 18))
                    Capsule().fill(ink)
                        .frame(width: canvas.length(max(x - 8, 6)), height: canvas.length(6))
                        .position(canvas.point(8 + max(x - 8, 6) / 2, 18))
                    Circle().fill(ink).frame(width: canvas.length(10), height: canvas.length(10)).position(canvas.point(8, 18))
                    Circle().fill(paper).overlay(Circle().strokeBorder(ink, lineWidth: 2.4))
                        .frame(width: canvas.length(12), height: canvas.length(12)).position(canvas.point(138, 18))
                    Text(eta.marker)
                        .font(.thingText(FormType.tiny, weight: .heavy))
                        .foregroundStyle(Color.white)
                        .frame(width: canvas.length(21), height: canvas.length(21))
                        .background(Circle().fill(accent))
                        .position(canvas.point(x, 18))
                    PinnedText(text: eta.startText, at: canvas.point(8, 40), anchor: .leading, color: ink.opacity(Fill.faded))
                    PinnedText(text: eta.endText, at: canvas.point(138, 40), anchor: .trailing, font: .thingText(FormType.tiny, weight: .heavy), color: ink)
                }
            }
            .aspectRatio(FormMetrics.canvas / 48, contentMode: .fit)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: 1.1.8 罗盘

/// 左边罗盘（36 道刻度、东南西北、一根箭头指风向），右边级数和阵风。
struct CompassForm: View {
    let compass: CardForm.Compass
    let state: FormState
    @Environment(\.thingInk) private var ink

    private var wind: CardForm.Wind { compass.now }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Spacer(minLength: 0)
            HStack(spacing: Space.row) {
                dial.frame(width: FormMetrics.compass, height: FormMetrics.compass)
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(wind.level)").font(.thingDigits(FormType.gauge, weight: .heavy)).contentTransition(.numericText())
                    Text(compass.levelUnit).font(.thingText(FormType.lead, weight: .bold)).thingFade(.secondary)
                    if let gust = wind.gust {
                        Text(String(localized: "form.compass.gust", defaultValue: "阵风 \(gust) \(compass.levelUnit)", comment: "罗盘卡：阵风几级"))
                            .font(.thingText(FormType.tiny, weight: .bold)).thingFade(.tertiary).padding(.top, Space.pair)
                    }
                }
                .foregroundStyle(ink)
            }
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
        .accessibilityElement(children: .combine)
    }

    private var dial: some View {
        GeometryReader { proxy in
            let side = proxy.size.width
            ZStack {
                Circle().strokeBorder(ink.opacity(Fill.strong), lineWidth: 1.4)
                ForEach(0..<36, id: \.self) { tick in
                    Rectangle().fill(tick % 9 == 0 ? ink : ink.opacity(Fill.strong))
                        .frame(width: 1.1, height: side * (tick % 9 == 0 ? 0.08 : 0.045))
                        .offset(y: -side * (tick % 9 == 0 ? 0.41 : 0.43))
                        .rotationEffect(.degrees(Double(tick) * 10))
                }
                ForEach(Array(Self.cardinals.enumerated()), id: \.offset) { index, name in
                    let angle = Double(index) * .pi / 2
                    Text(name).font(.thingText(FormType.tiny, weight: .heavy)).thingInk(.secondary)
                        .position(x: side / 2 + side * 0.27 * CGFloat(sin(angle)), y: side / 2 - side * 0.27 * CGFloat(cos(angle)))
                }
                ZStack {
                    Capsule().fill(ink).frame(width: 2.8, height: side * 0.63).offset(y: side * 0.03)
                    Triangle().fill(ink).frame(width: side * 0.14, height: side * 0.14).offset(y: -side * 0.32)
                }
                // 风向是风从哪来，箭头指风往哪吹（样张：西南风箭头指东北）。
                .rotationEffect(.degrees(wind.direction + 180))
            }
        }
        .accessibilityHidden(true)
    }

    private static var cardinals: [String] {
        [String(localized: "北", comment: "罗盘上的方位"), String(localized: "东", comment: "罗盘上的方位"),
         String(localized: "南", comment: "罗盘上的方位"), String(localized: "西", comment: "罗盘上的方位")]
    }
}

/// 尖朝上的三角（罗盘箭头）。
struct Triangle: Shape {
    func path(in rect: CGRect) -> Path {
        Path { path in
            path.move(to: CGPoint(x: rect.midX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
            path.closeSubpath()
        }
    }
}

// MARK: 1.3.7 前后两点

/// 前后两个数，中间一个箭头，旧数淡一点。
struct BeforeAfterForm: View {
    let pair: CardForm.BeforeAfter
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: Space.pair + 2) {
                number(0, pair.before)
                Image(systemName: "arrow.right").font(.glyph(.mini, weight: .bold)).thingInk(.secondary).padding(.top, Space.row + 2)
                number(1, pair.after)
            }
            .padding(.top, Space.inline)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func number(_ index: Int, _ reading: CardForm.Reading) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            // 四位数（2,180）在半张卡宽里放不下 34 号：整行一起缩，不截成省略号。
            HStack(alignment: .firstTextBaseline, spacing: 1) {
                Text(reading.value.formatted(.number.precision(.fractionLength(0...1)))).font(.thingDigits(FormType.headline, weight: .heavy))
                if let unit = pair.unit { Text(unit).font(.thingText(FormType.strong, weight: .heavy)) }
            }
            .lineLimit(1)
            .minimumScaleFactor(ThingType.shrink(from: FormType.headline) * 1.6)
            Text(reading.when).font(.thingText(FormType.tiny, weight: .bold)).thingFade(.secondary)
        }
        .foregroundStyle(ink)
        .opacity(index == 1 ? 1 : Fill.faded)
    }
}

// MARK: 2.1.7 公式

/// 「结果 ≈ 常数 ÷ 变量」写成分数，下面一行「年化 6%，约 12 年」（第一个变量的值）。
struct FormulaForm: View {
    let formula: CardForm.Formula
    let state: FormState
    @Environment(\.thingInk) private var ink

    var body: some View {
        let value = formula.values[0]
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.pair + 1) {
                Text(formula.resultLabel).font(.thingSerif(FormType.strong))
                Text("≈").font(.thingDigits(FormType.value, weight: .bold)).thingFade(.secondary)
                VStack(spacing: 3) {
                    Text(formula.constant.formatted(.number.precision(.fractionLength(0...2)))).font(.thingDigits(FormType.middle, weight: .bold))
                        .padding(.horizontal, Space.inline)
                        .padding(.bottom, 3)
                        .overlay(alignment: .bottom) { Rectangle().fill(ink).frame(height: 1.6) }
                    Text(formula.variableLabel).font(.thingSerif(FormType.lead))
                }
            }
            .foregroundStyle(ink)
            .padding(.top, Space.pair)
            Text(line(value))
                .font(.thingText(FormType.lead, weight: .bold))
                .thingInk(.secondary)
                .lineLimit(1)
                .minimumScaleFactor(ThingType.shrink(from: FormType.lead))
                .padding(.top, Space.pair)
            Spacer(minLength: 0)
            FormFooter(label: state.label, state: state)
        }
    }

    private func line(_ value: Double) -> String {
        let variable = value.formatted(.number.precision(.fractionLength(0...2))) + (formula.variableUnit ?? "")
        let result = formula.result(value).map(String.init) ?? "–"
        return String(localized: "form.formula.line", defaultValue: "\(formula.variableName) \(variable)，约 \(result) \(formula.resultUnit)",
                      comment: "公式卡下面那行：变量取这个值时结果约是多少（年化 6%，约 12 年）")
    }

}

// MARK: 2.4.3 小票

/// 大数是每人多少（在标题里），下面一张锯齿边的小票写明细，最下面一排头像和「还差 N 人」。
/// 卡上不能标谁给了：标了哪儿都不存。
struct ReceiptForm: View {
    let receipt: CardForm.Receipt
    let state: FormState
    @Environment(\.thingInk) private var ink
    @Environment(\.thingPaper) private var paper

    var body: some View {
        let marks = receipt.people.map(\.paid)
        let owe = marks.filter { !$0 }.count
        VStack(alignment: .leading, spacing: 0) {
            if !receipt.lines.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(receipt.lines.enumerated()), id: \.offset) { _, line in
                        HStack {
                            Text(line.name)
                            Spacer(minLength: Space.pair)
                            Text(line.amount.formatted(.number.precision(.fractionLength(0...2))))
                        }
                    }
                }
                .font(.thingDigits(FormType.tiny, weight: .bold))
                .thingInk(.tertiary)
                .padding(.horizontal, Space.inline)
                .padding(.vertical, Space.pair)
                .background(ink.opacity(Fill.subtle))
                .padding(.top, Space.inline)
            }
            Spacer(minLength: 0)
            HStack(spacing: 0) {
                HStack(spacing: -3) {
                    ForEach(Array(receipt.people.enumerated()), id: \.offset) { index, person in
                        Text(person.initial)
                            .font(.thingText(FormType.tiny, weight: .heavy))
                            .foregroundStyle(marks[index] ? paper : ink.opacity(Fill.faded))
                            .frame(width: Space.row * 2 - 2, height: Space.row * 2 - 2)
                            .background(Circle().fill(marks[index] ? ink : ink.opacity(Fill.regular)))
                            .overlay(Circle().strokeBorder(paper, lineWidth: 2))
                            .accessibilityLabel(person.name)
                            .accessibilityAddTraits(marks[index] ? .isSelected : [])
                    }
                }
                Spacer(minLength: Space.pair)
                Text(owe == 0 ? String(localized: "都给了", comment: "小票：一起分的人都把钱给了")
                              : String(localized: "form.receipt.owe", defaultValue: "还差 \(owe) 人", comment: "小票右下角：还有几个人没给钱"))
                    .font(.thingText(FormType.lead, weight: .heavy))
                    .foregroundStyle(ink)
            }
            .frame(minHeight: ThingCardMetrics.button)
        }
    }
}
